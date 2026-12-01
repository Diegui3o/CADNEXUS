const fs = require('node:fs');
const path = require('node:path');

const INDEX_PATH = path.resolve(__dirname, '../work/manual-afex.json');
let cachedIndex = null;

function loadIndex() {
    if (cachedIndex) return cachedIndex;
    if (!fs.existsSync(INDEX_PATH)) return [];
    const raw = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8'));
    cachedIndex = Array.isArray(raw.bloques) ? raw.bloques : [];
    return cachedIndex;
}

function cleanPdfNoise(text = '') {
    let s = String(text);
    s = s.replace(/\b(?:en-US|es-ES|es-MX)\b/gi, ' ');
    s = s.replace(/\b([A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{1,4})\s+([a-záéíóúüñ]{2,})\b/g, (m, a, b) => {
        const joined = a + b;
        const common = /^(?:inspeccion|instalacion|instalar|mantenimiento|manual|sistema|sistemas|supresion|incendios|actuadores|manuales|indicadores|sellados|boquillas|vehiculo|servicio|tecnico|semestral|mensual|anual|prueba|presion|valvula|cilindro|deteccion|alarma|descarga|cableado|advertencia|precaucion)$/i;
        return common.test(joined) ? joined : m;
    });
    s = s.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
    return s;
}

function norm(s = '') {
    return String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function tokenize(s = '') {
    const stop = new Set([
        'que', 'como', 'cual', 'cuales', 'donde', 'cuando', 'para', 'por', 'con', 'sin',
        'del', 'las', 'los', 'una', 'uno', 'unos', 'unas', 'este', 'esta', 'estos', 'estas',
        'hay', 'tiene', 'tienen', 'sobre', 'segun', 'dice', 'indica', 'explica', 'dime',
        'manual', 'afex', 'the', 'and', 'for', 'with', 'from', 'what', 'how', 'is', 'are'
    ]);
    return (norm(s).match(/[a-z0-9_-]{2,}/g) || []).filter(t => !stop.has(t));
}

function isAfexQuery(text = '') {
    const q = norm(text);
    if (/\b(?:afex|a100000|a100006)\b/.test(q)) return true;
    const domainTerms = /\b(?:instalacion|operacion|mantenimiento|servicio|inspeccion|descarga|cilindro|valvula|deteccion|alarma|supresion|presion|boquilla|agente|actuador|cableado|prueba|revision|installation|operation|maintenance|service|discharge|cylinder|valve|detection|alarm)\b/;
    const hasQuestionOrAction = /\b(?:como|que|cual|cuales|cuando|donde|pasos|procedimiento|intervalo|frecuencia|norma|requisito|advertencia|precaucion|how|what|when|where|step|procedure|interval)\b/;
    return domainTerms.test(q) && hasQuestionOrAction.test(q);
}

function buildManualContext(queryText, maxChunks = 4) {
    if (!isAfexQuery(queryText)) return null;
    const blocks = loadIndex();
    if (!blocks.length) return null;

    const qNorm = norm(queryText);
    const tokens = tokenize(queryText);
    const wantEn = /\b(?:en\s+ingles|english|in\s+english)\b/.test(qNorm);
    const want2025 = /\b2025\b/.test(qNorm);
    const want100006 = /\ba100006\b/.test(qNorm);
    const want100000 = /\ba100000\b/.test(qNorm);

    const byKey = new Map(blocks.map(b => [`${b.archivo}::${b.bloque}`, b]));

    const scored = blocks.map(b => {
        const cleaned = cleanPdfNoise(b.texto);
        const hay = norm(cleaned);
        let score = 0;
        let hits = 0;

        for (const t of tokens) {
            if (hay.includes(t)) {
                hits += 1;
                score += t.length >= 6 ? 4 : 2;
            }
        }

        if (hits === 0) return { b, cleaned, score: 0, hits: 0 };

        if (wantEn) {
            if (b.idioma === 'en') score += 5;
        } else {
            if (b.idioma === 'es') score += 5;
        }

        if (want2025) {
            if (b.edicion.includes('2025')) score += 4;
        } else if (b.edicion.includes('2026')) {
            score += 3;
        }

        if (want100006 && b.manual === 'A100006') score += 6;
        if (want100000 && b.manual === 'A100000') score += 4;
        if (hits === tokens.length && tokens.length > 1) score += 5;

        return { b, cleaned, score, hits };
    }).filter(x => x.score > 0);

    scored.sort((a, b) => b.score - a.score || b.hits - a.hits);
    const top = scored.slice(0, maxChunks);
    if (!top.length) return null;

    const excerpts = top.map(({ b, cleaned }) => {
        const nextBlock = byKey.get(`${b.archivo}::${b.bloque + 1}`);
        const nextClean = nextBlock ? cleanPdfNoise(nextBlock.texto).slice(0, 320) : '';
        const combined = nextClean ? `${cleaned}\n[Continuación bloque ${b.bloque + 1}]: ${nextClean}` : cleaned;
        return `[${b.manual} | ${b.edicion} | ${b.idioma} | bloque ${b.bloque}]\n${combined}`;
    }).join('\n\n---\n\n');

    return (
        'DATOS EXTRAÍDOS DE LOS MANUALES AFEX (única fuente válida para hechos y frecuencias; no copiar literal salvo pedido explícito):\n' +
        excerpts +
        '\n\nESTRUCTURA ESPERADA: 1) Qué indican los extractos con sus referencias; 2) Relación técnica entre los elementos; 3) Qué queda incompleto o no figura en estos extractos.\n\n' +
        'PREGUNTA DEL USUARIO:\n' +
        queryText
    );
}

module.exports = { isAfexQuery, buildManualContext, cleanPdfNoise };