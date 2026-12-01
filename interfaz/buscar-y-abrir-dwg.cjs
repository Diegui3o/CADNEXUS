const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const execute = require('node:util').promisify(require('node:child_process').execFile);
const { spawn } = require('node:child_process');
const { roots, local } = require('../solo-local.cjs');

const HEADER = 'Coincidencias DWG encontradas:\n';

function norm(s = '') {
    return String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function tokenize(s = '') {
    const stop = new Set([
        'busca', 'buscar', 'buscame', 'encuentra', 'encontrar', 'muestra', 'muestrame',
        'abre', 'abrir', 'abreme', 'abrelo', 'abrela', 'dime', 'donde', 'esta', 'estan',
        'queda', 'quedan', 'carpeta', 'ruta', 'archivo', 'archivos', 'plano', 'planos',
        'dwg', 'mas', 'menos', 'algo', 'como', 'el', 'la', 'los', 'las', 'un', 'una',
        'unos', 'unas', 'de', 'del', 'en', 'por', 'para', 'con', 'al', 'y', 'o', 'que',
        'cual', 'cuales', 'su', 'sus', 'mi', 'mis', 'ese', 'esa', 'esos', 'esas',
        'copia', 'copias', 'local', 'locales', 'autocad', 'lt', 'cualquiera', 'uno'
    ]);
    const rawTokens = norm(s).match(/[a-z0-9_.-]+/g) || [];
    const expanded = [];
    for (const tok of rawTokens) {
        if (tok.length >= 2 && !stop.has(tok)) expanded.push(tok);
        for (const part of tok.split(/[-_.]+/)) {
            if (part.length >= 2 && !stop.has(part) && !expanded.includes(part)) {
                expanded.push(part);
            }
        }
    }
    return expanded;
}

function collectDwgs() {
    const results = [];
    const seen = new Set();

    for (const rootDir of roots) {
        let safeRoot;
        try {
            safeRoot = local(rootDir, roots);
        } catch {
            continue;
        }
        if (!fs.existsSync(safeRoot)) continue;

        const stack = [safeRoot];
        while (stack.length) {
            const currentDir = stack.pop();
            let entries;
            try {
                entries = fs.readdirSync(currentDir, { withFileTypes: true });
            } catch {
                continue;
            }
            for (const entry of entries) {
                if (entry.isSymbolicLink()) continue;
                const fullPath = path.join(currentDir, entry.name);
                if (entry.isDirectory()) {
                    stack.push(fullPath);
                } else if (entry.isFile() && /\.dwg$/i.test(entry.name)) {
                    const key = fullPath.toLowerCase();
                    if (seen.has(key)) continue;
                    seen.add(key);
                    const relDir = path.relative(safeRoot, currentDir);
                    const folderLabel = relDir ? path.join(path.basename(safeRoot), relDir) : path.basename(safeRoot);
                    results.push({
                        fullPath,
                        fileName: entry.name,
                        folderLabel,
                        normPath: norm(fullPath),
                        normFolder: norm(folderLabel),
                        normName: norm(entry.name)
                    });
                }
            }
        }
    }
    return results;
}

function scoreCandidates(query, allFiles) {
    const nq = norm(query);
    const tokens = tokenize(query);
    if (!tokens.length) return [];

    // Permitir separar pista de carpeta y pista de archivo si el usuario usa "carpeta ... archivo/plano ..." o "/" o "\"
    const splitMatch = nq.match(/carpeta\s+(.+?)\s+(?:archivo|plano|dwg)\s+(.+)/);
    const folderHints = splitMatch ? tokenize(splitMatch[1]) : [];
    const fileHints = splitMatch ? tokenize(splitMatch[2]) : [];

    const scored = [];
    for (const item of allFiles) {
        let score = 0;
        let matchedTokens = 0;

        for (const t of tokens) {
            const inFolder = item.normFolder.includes(t);
            const inName = item.normName.includes(t);
            if (inFolder || inName) {
                matchedTokens += 1;
                if (inName) score += 4;
                if (inFolder) score += 3;
            }
        }

        if (folderHints.length) {
            for (const fh of folderHints) {
                if (item.normFolder.includes(fh)) score += 5;
            }
        }
        if (fileHints.length) {
            for (const fhint of fileHints) {
                if (item.normName.includes(fhint)) score += 6;
            }
        }

        // Bonificar si todos los tokens aparecen en la ruta
        if (matchedTokens === tokens.length && tokens.length > 1) {
            score += 6;
        }

        if (matchedTokens > 0) {
            scored.push({ item, score, matchedTokens });
        }
    }

    scored.sort((a, b) => b.score - a.score || b.matchedTokens - a.matchedTokens || a.item.fullPath.localeCompare(b.item.fullPath));
    if (!scored.length) return [];

    const maxMatched = Math.max(...scored.map(s => s.matchedTokens));
    const filtered = scored.filter(s => s.matchedTokens >= Math.max(1, maxMatched - 1) && s.score >= scored[0].score * 0.55);
    return filtered.slice(0, 12).map(s => s.item);
}

async function openInAcad(fullPath, acadPath) {
    const safeFile = local(fullPath, roots);
    let targetToOpen = safeFile;
    let copyNote = '';

    const copiesDir = path.join(require('node:os').homedir(), 'Documents', 'IA-CAD', 'Copias-locales');
    const isAlreadyInCopies = (() => {
        const rel = path.relative(copiesDir, safeFile);
        return !rel || (!rel.startsWith('..') && !path.isAbsolute(rel));
    })();

    if (!/_lc\.dwg$/i.test(path.basename(safeFile)) && !isAlreadyInCopies) {
        try {
            const copyScript = path.resolve(__dirname, '../copia-local.cjs');
            const { stdout } = await execute(process.execPath, [copyScript, safeFile], {
                windowsHide: true,
                timeout: 60000,
                encoding: 'utf8'
            });
            const copyPath = stdout.trim();
            if (copyPath && fs.existsSync(copyPath)) {
                targetToOpen = copyPath;
                copyNote = '\nCopia de trabajo (_lc): ' + copyPath;
            }
        } catch {
            targetToOpen = safeFile;
        }
    }

    if (acadPath && fs.existsSync(acadPath)) {
        const child = spawn(acadPath, [targetToOpen], { detached: true, stdio: 'ignore' });
        await new Promise((resolve, reject) => {
            child.once('spawn', resolve);
            child.once('error', reject);
        });
        child.unref();
        return 'Abriendo en AutoCAD LT:\n' + path.basename(targetToOpen) + '\nRuta abierta: ' + targetToOpen + copyNote + '\nOrigen: ' + safeFile;
    }

    return 'Archivo localizado (AutoCAD LT no disponible en la ruta configurada):\n' + safeFile + copyNote;
}

function kindTag(item) {
    if (/_lc\.dwg$/i.test(item.fileName)) return '[Copia de trabajo _lc]';
    if (/(?:^|[\\/])respaldo(?:[\\/]|$)/i.test(item.fullPath)) return '[Respaldo]';
    return '[Original]';
}

function formatList(matches) {
    const lines = [HEADER];
    matches.forEach((m, idx) => {
        lines.push((idx + 1) + '. ' + kindTag(m) + ' ' + m.fileName + '  |  Carpeta: ' + m.folderLabel + '\n   Ruta: ' + m.fullPath);
    });
    lines.push('\nResponde con el número (ej. "abre el 2") o dime cuál abrir.');
    return lines.join('\n');
}

function parseListedMatches(previousText) {
    const lines = String(previousText || '').split(/\r?\n/);
    const items = [];
    for (const line of lines) {
        const m = line.match(/^\s*\d+\.\s+(.+?)\s+\|\s+Carpeta:\s+(.+?)\s*$/);
        if (m) {
            items.push({ fileName: m[1].trim(), folderLabel: m[2].trim() });
        }
    }
    const routeLines = lines.map(l => l.match(/^\s*Ruta:\s+(.+?)\s*$/)?.[1]?.trim()).filter(Boolean);
    return items.map((it, i) => ({ ...it, fullPath: routeLines[i] || '' }));
}

async function handleDwgSelection(messages, acadPath) {
    if (!Array.isArray(messages) || messages.at(-1)?.role !== 'user') return null;
    const prev = messages.at(-2);
    if (prev?.role !== 'assistant') return null;

    const prevText = Array.isArray(prev.content)
        ? prev.content.filter(p => p.type === 'text').map(p => p.text).join(' ')
        : String(prev.content ?? '');

    if (!prevText.startsWith(HEADER.trim())) return null;

    const matches = parseListedMatches(prevText);
    if (!matches.length) return null;

    const userText = Array.isArray(messages.at(-1).content)
        ? messages.at(-1).content.filter(p => p.type === 'text').map(p => p.text).join(' ')
        : String(messages.at(-1).content ?? '');

    const q = norm(userText).replace(/[.!?¿¡]+/g, '').trim();

    // 1. Selección numérica explícita o ordinal ("el 2", "abre el 1", "primero", "segundo")
    let chosenIndex = -1;
    const numMatch = q.match(/^(?:(?:abre(?:me|lo|la)?|abrir|elige|selecciona|pon)\s+)?(?:el\s+|la\s+|opcion\s+|archivo\s+|plano\s+)?(\d+)(?:\s+en\s+autocad(?:\s+lt)?)?$/);
    if (numMatch) {
        chosenIndex = Number(numMatch[1]) - 1;
    } else if (/\b(?:primer[oa]?|1er)\b/.test(q)) {
        chosenIndex = 0;
    } else if (/\b(?:segund[oa]?|2do)\b/.test(q)) {
        chosenIndex = 1;
    } else if (/\b(?:tercer[oa]?|3er)\b/.test(q)) {
        chosenIndex = 2;
    }

    if (chosenIndex >= 0) {
        if (!matches[chosenIndex]) {
            return 'Ese número no está en la lista (hay ' + matches.length + ' opciones).\n\n' + formatList(matches);
        }
        return await openInAcad(matches[chosenIndex].fullPath, acadPath);
    }

    // 2. Selección por nombre o pista escrita por el usuario ("abre el de molibdeno", "el 5002", etc.)
    const tokens = tokenize(q);
    if (tokens.length) {
        const ranked = matches
            .map(m => {
                const hay = norm(m.fileName + ' ' + m.folderLabel + ' ' + m.fullPath);
                const hits = tokens.filter(t => hay.includes(t)).length;
                return { m, hits };
            })
            .filter(x => x.hits > 0)
            .sort((a, b) => b.hits - a.hits);

        if (ranked.length === 1 || (ranked.length > 1 && ranked[0].hits > ranked[1].hits)) {
            return await openInAcad(ranked[0].m.fullPath, acadPath);
        }
        if (ranked.length > 1) {
            return 'Hay varias coincidencias para esa indicación. Elige una:\n\n' + formatList(ranked.map(r => r.m));
        }
    }

    return null;
}

async function handleDwgSearch(text, acadPath) {
    const q = norm(text);
    const hasActionOrSearch = /\b(?:busca\w*|encuentr\w*|ubica\w*|localiz\w*|muestr\w*|abre\w*|abrir|dime\s+donde|donde\s+(?:esta|estan|queda|quedan))\b/.test(q);
    const hasDwgsig = /\b(?:dwg|plano|planos|archivo|archivos|carpeta|molibdeno|ejemplo|trz|5001|2001|7001|in\d{4}|pd\d{4}|me\d{4}|fs\d{4})\b/.test(q) || /\.dwg\b/i.test(text);

    if (!hasActionOrSearch || !hasDwgsig) return null;

    const allFiles = collectDwgs();
    const matches = scoreCandidates(text, allFiles);

    if (!matches.length) {
        return 'No encontré ningún archivo .dwg que coincida con esa descripción en las carpetas locales permitidas.';
    }

    if (matches.length === 1) {
        return await openInAcad(matches[0].fullPath, acadPath);
    }

    const wantsOpenNow = /\b(?:abre\w*|abrir|abreme|abrelo|abrela)\b/.test(q);
    if (wantsOpenNow) {
        const lcOnly = matches.filter(m => /_lc\.dwg$/i.test(m.fileName));
        if (lcOnly.length === 1) {
            return await openInAcad(lcOnly[0].fullPath, acadPath);
        }
    }

    return formatList(matches);
}

module.exports = { handleDwgSearch, handleDwgSelection };