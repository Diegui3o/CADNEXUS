const http = require('node:http');
const consult = require('./consultas-cad.cjs');
const showGap = require('./mostrar-hueco.cjs');
const { buildManualContext } = require('./consultar-manual.cjs');
const { handleDwgSearch, handleDwgSelection } = require('./buscar-y-abrir-dwg.cjs');
const fs = require('node:fs');
const path = require('node:path');
const execute = require('node:util').promisify(require('node:child_process').execFile);
const read = name => fs.readFileSync(path.join(__dirname,name),'utf8').replace(/^\uFEFF/,'').trim();
const auth = 'Bearer ' + read('clave-local.txt');
const mcp = JSON.parse(read('mcp-cherry.json')).mcpServers['IA-CAD'];
const folder = path.resolve(__dirname,'../PROEYCTOS/Ejemplo-02');
const acad = 'C:\\Program Files\\Autodesk\\AutoCAD LT 2027\\acadlt.exe';
function messageText(message) {
    return Array.isArray(message?.content)
        ? message.content.filter(p=>p.type==='text').map(p=>p.text).join(' ')
        : String(message?.content ?? '');
}
async function revisions(code) {
    const {stdout} = await execute(mcp.command,['-B',...mcp.args,'--revisiones',code],{windowsHide:true,timeout:30000,encoding:'utf8'});
    const raw = stdout.trim();
    const lines = raw.split(/\r?\n/);
    const files = lines.map(line => line.split(' | cajetin ')[0]);
    const valid = files.every(file => path.basename(file) === file && /\.dwg$/i.test(file));
    const header = 'Consulta local de cajetines en Ejemplo-02\n\n';
    if (!valid) return {menu:header+raw,files:[]};
    const list = lines.map((line,i)=> (i+1)+'. '+line).join('\n\n');
    return {legacy:header+raw,files,menu:header+'Carpeta de origen: '+folder+'\n\n'+list+
        '\n\n¿Qué archivo te abro en AutoCAD LT? Responde, por ejemplo, «abre el 2». Abriré una copia de trabajo _lc.'};
}
async function followup(body) {
    const messages = body.messages || [];
    if (messages.at(-1)?.role !== 'user') return;
    const q = messageText(messages.at(-1)).normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase().replace(/[.!?¿¡]+/g,'');
    const number = /^(?:(?:abre(?:me)?|abrir)\s+)?(?:el\s+|la\s+)?(?:archivo\s+|opcion\s+)?(\d+)(?:\s+en\s+autocad(?: lt)?)?$/.exec(q);
    const location = /^(?:y |dime )?(?:donde (?:esta|estan|queda|quedan)|como (?:lo|los) (?:ubico|encuentro)|(?:cual es )?(?:su |la )?(?:ruta|direccion|ubicacion))(?: el plano| el archivo| los archivos)?$/.test(q);
    const wantsOpen = /^(?:abre(?:lo|la|me)?|abrir)\b/.test(q);
    if (!number && !location && !wantsOpen) return;
    const previous = messages.at(-2);
    if (previous?.role !== 'assistant') return;
    const normalize = s => s.replace(/\r\n/g,'\n').trim();
    const shown = normalize(messageText(previous));
    if (!shown.startsWith('Consulta local de cajetines en Ejemplo-02')) return;
    const code = shown.match(/-((?:PD|IN)\d{4})(?=[_.])/i)?.[1];
    if (!code) return;
    const current = await revisions(code);
    if (shown !== normalize(current.menu) || !number) return current.menu;
    const selected = current.files[Number(number[1])-1];
    if (!selected) return current.menu;
    await fs.promises.access(acad);
    const {stdout} = await execute(process.execPath,[path.resolve(__dirname,'../copia-local.cjs'),path.join(folder,selected)],
        {windowsHide:true,timeout:60000,encoding:'utf8'});
    const copy = stdout.trim();
    if (!path.isAbsolute(copy) || path.basename(copy)!==path.parse(selected).name+'_lc.dwg') throw Error('Copia inesperada');
    const child = require('node:child_process').spawn(acad,[copy],{detached:true,stdio:'ignore'});
    await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
    child.unref();
    return 'Envié esta copia a AutoCAD LT:\n\n'+copy+'\n\nOriginal:\n\n'+path.join(folder,selected);
}
function revisionCode(body) {
    const last = body.messages?.at(-1);
    if (last?.role !== 'user') return;
    const content = Array.isArray(last.content) ? last.content.filter(p=>p.type==='text').map(p=>p.text).join(' ') : last.content;
    if (typeof content !== 'string') return;
    const q = content.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
    const codes = [...q.matchAll(/\b(?:in|pd)[ -]?\d{4}\b/g)];
    const projects = [...q.matchAll(/\bejemplo[\s_-]*(\d+)\b/g)];
    if (codes.length !== 1 || projects.length !== 1 || Number(projects[0][1]) !== 2) return;
    if (!/\brevis(?:ion|on)(?:es)?\b/.test(q) || !/^[¿\s]*(?:que|q|cual|cuales|dime|muestrame|lista)\b/.test(q)) return;
    return codes[0][0].replace(/[ -]/g,'').toUpperCase();
}
function answer(res,body,content) {
    const base = {id:'chatcmpl-'+require('node:crypto').randomUUID(),created:Math.floor(Date.now()/1000),model:body.model};
    if (body.stream) {
        res.writeHead(200,{'Content-Type':'text/event-stream'});
        const chunk = (delta,finish_reason) => 'data: '+JSON.stringify({...base,object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason}]})+'\n\n';
        res.end(chunk({role:'assistant',content},null)+chunk({},'stop')+'data: [DONE]\n\n');
    } else {
        res.writeHead(200,{'Content-Type':'application/json'});
        res.end(JSON.stringify({...base,object:'chat.completion',choices:[{index:0,message:{role:'assistant',content},finish_reason:'stop'}]}));
    }
}
http.createServer(async (req,res) => {
    if (req.headers.authorization !== auth) {res.writeHead(401).end();return;}
    console.log('[chat-cad] ' + req.method + ' ' + req.url);
                if (!['/v1/chat/completions','/v1/models'].includes(req.url)) {res.writeHead(404).end();return;}
    try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        let data = Buffer.concat(chunks);
        if (req.url === '/v1/chat/completions') {
            let body = JSON.parse(data);
            const latest=messageText(body.messages?.at(-1));
            if(/\\\\[^\\\s]+\\|synologydrive[\\/]|(?:descarg|conect|entra|acced|borra|mueve|abre|copia|sincroniz)\w*.{0,80}\b(?:s[yi][gn]+[a-z]*ology|nas|servidor)\b/i.test(latest)){
                answer(res,body,require('../solo-local.cjs').requestFile(latest));return;
            }
            const code = revisionCode(body);
            if (code) {
                answer(res,body,(await revisions(code)).menu);
                return;
            }
            const selection = await followup(body);
            if (selection) {answer(res,body,selection);return;}
            const dwgPicked = await handleDwgSelection(body.messages || [], acad);
            if (dwgPicked) {answer(res,body,dwgPicked);return;}
            const last = body.messages?.at(-1);
            routing: if (last?.role === 'user') {
                const previous = body.messages.at(-2);
                const priorQuestion=body.messages.at(-3);
                const feedback=require('./memoria-consultas.cjs').record(messageText(last),
                    priorQuestion?.role==='user'?messageText(priorQuestion):'',
                    previous?.role==='assistant'?messageText(previous):'');
                if(feedback){answer(res,body,feedback);return;}
                let report = previous?.role==='assistant'?messageText(previous):'';
                const corrected = report.match(/Unión verificada en [^\r\n]+?: ([0-9A-F]+) y ([0-9A-F]+)\..*?Copia: ([^\r\n]+_lc\.dwg)$/i);
                if (corrected && /una sola (?:poli)?l[ií]nea/i.test(messageText(last))) {
                    const source = body.messages.slice(0,-2).reverse().find(m=>m.role==='assistant' &&
                        messageText(m).startsWith(corrected[3]+' | ') &&
                        messageText(m).includes('['+corrected[1]+']') && messageText(m).includes('['+corrected[2]+']'));
                    if (source) report=messageText(source).split('\n').filter(line=>!line.startsWith('[') ||
                        (line.includes('['+corrected[1]+']') && line.includes('['+corrected[2]+']'))).join('\n');
                }
                if (report.startsWith('Vista verificada en AutoCAD LT:') && body.messages.at(-4)?.role==='assistant') {
                    const earlier = messageText(body.messages.at(-4));
                    const pair = report.match(/entidades ([0-9A-F]+) y ([0-9A-F]+) \|/i);
                    if (pair && earlier.includes('['+pair[1]+']') && earlier.includes('['+pair[2]+']')) {
                        report = earlier;
                    }
                }
                const near=messageText(last).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
                if (/\b(?:revisa|comprueba|verifica|compara)\b/.test(near) && /\btags?\b/.test(near) && /\bsala de ensayo e-01\b/.test(near) && !/\.dwg\b/.test(near)) {
                    const {stdout}=await execute(mcp.command,['-B','-X','utf8',path.join(__dirname,'revisar-tags-sala.py')],{windowsHide:true,timeout:95000,encoding:'utf8'});
                    answer(res,body,stdout.trim());return;
                }
                if (/\b(?:anade|agrega|incorpora) (?:un |otro )?variador\b/.test(near) && /\bsala de ensayo e-01\b/.test(near) && /unifilar/.test(near) && /lista de equipos/.test(near)) {
                    const {stdout}=await execute(mcp.command,['-B','-X','utf8',path.join(__dirname,'relacionar-sala.py'),messageText(last)],{windowsHide:true,timeout:225000,encoding:'utf8'});
                    answer(res,body,stdout.trim());return;
                }
                if (/^(?:dibuja|crea|genera) (?:la |una )?sala (?:electrica )?de practica\b/.test(near.trim())) {
                    const practice=/^(?:dibuja|crea|genera) (?:la |una )?sala (?:electrica )?de practica(?: de \d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?\s*m?)?(?:[,;:]? (?:con )?(?:un |una )?(?:celda|variador|tablero de control) y (?:un |una )?(?:celda|variador|tablero de control))?(?:[,;:]? (?:con )?(?:puerta|acceso)(?: al sur)? (?:a la |al lado )?(?:izquierda|derecha))?[.!]?$/;
                    if(!practice.test(near.trim())){
                        answer(res,body,'Esta práctica admite dos equipos y una puerta al sur. Ejemplo: «Crea una sala de práctica de 8 x 5 m con una celda y un variador, puerta a la izquierda». Para otras condiciones hace falta ampliar la herramienta.');return;
                    }
                    const task=require('node:child_process').spawn(mcp.command,['-B','-X','utf8',path.join(__dirname,'practica-sala.py')],{windowsHide:true,stdio:['pipe','pipe','pipe'],timeout:240000});
                    const result=await new Promise((resolve,reject)=>{
                        let output='';
                        task.stdout.setEncoding('utf8').on('data',part=>{output+=part;});
                        task.stderr.resume();
                        task.on('error',reject);
                        task.on('close',code=>resolve(code===0?output.trim():'La práctica no pasó la generación o la verificación del DWG.'));
                        task.stdin.on('error',()=>{});
                        task.stdin.end(JSON.stringify(latest));
                    });
                    answer(res,body,result);return;
                }
                const sheets=(/\b(?:planos?|laminas?|esquemas?|entrega|presentacion|pdf|expediente|61082|60617|81346|em[. ]010)\b/.test(near)) ? require('./consultar-planos.cjs')(near) : undefined;
                if(sheets?.respuesta){answer(res,body,sheets.respuesta);return;}
                const wiring=require('./buscar-conexionado.cjs')(near);
                if(wiring?.respuesta){answer(res,body,wiring.respuesta);return;}
                const topics=[];
                if (/\b(?:salas? (?:electricas?|elctricas?)|e-?house)\b/.test(near)) topics.push('sala');
                if (/\b(?:tableros?|masterclad|celdas? de media tension)\b/.test(near)) topics.push('tablero');
                if (/\b(?:reles?|sel-751)\b/.test(near)) topics.push('rele');
                const dimensions=/\b(?:medidas?|mide|medir|dimensiones?|pasillos?|distancias?|espacios?|despejes?|metros?|cotas?|ancho|largo|franja)\b/.test(near);
                const normative=/\b(?:normas?|normativas?|reglas?|minimo|obligatori\w*|cne)\b|020-308|articulo 360/.test(near);
                const peru=/\bperu(?:an[ao]s?)?\b|020-308|\bcne\b/.test(near);
                if (peru && (topics.length || /020-308|articulo 360|mineria/.test(near)) && (dimensions || normative || /\bmina\b/.test(near))) topics.push('norma-pe');
                if (/\bmasterclad\b/.test(near) && (dimensions || normative || /montaje|instalacion/.test(near))) topics.push('montaje-masterclad');
                if ((topics.length || wiring?.contexto || sheets?.contexto) && !/\.dwg\b|\b(?:tag|seleccion|cajetin|synology)\b/.test(near)) {
                    const cards=require('./base-salas.json').filter(card=>topics.includes(card.tema));
                    const references=[sheets?.contexto,wiring?.contexto,...cards.map(card=>card.fuente+'\n'+card.evidencia+'\n'+card.url)].filter(Boolean).join('\n\n');
                    const drafting=/\b(?:dibuj\w*|crea\w*|disen\w*|propon\w*|genera\w*|bosquej\w*)\b/.test(near);
                    if ((dimensions || normative || /\b(?:bases?|fuentes?|biblioteca|ejemplos?|referencias?)\b/.test(near)) && !drafting) {
                        const scope=dimensions || normative ? 'Para dimensionar el proyecto hacen falta las huellas de los equipos, sus caras de acceso y las maniobras previstas. '+
                            (peru?'Contrastar las condiciones del proyecto con las reglas aplicables.':'Indica la jurisdicción si necesitas una exigencia normativa.')+'\n\n' : '';
                        answer(res,body,scope+references);return;
                    }
                    if (drafting || wiring?.contexto || sheets?.contexto) {
                        const grounding='Referencias locales para esta propuesta:\n'+references+
                            '\nDistingue datos del proyecto y supuestos. Indica la vista, las unidades y la función de cada símbolo. Si faltan equipos o dimensiones, identifica lo pendiente. Solo afirma haber dibujado si una herramienta lo confirma.';
                        if (typeof last.content === 'string') last.content += '\n\n'+grounding;
                        else if (Array.isArray(last.content)) last.content.push({type:'text',text:grounding});
                        data=Buffer.from(JSON.stringify(body));
                        break routing;
                    }
                }
                if(near.length<240 && (/\b(?:blo\w{1,5}|otro|extremo|comprobado)\b/.test(near) || /Consulta local [a-f0-9]{12}$/.test(report) || /(?:le llega|lo tocan)/.test(near))){
                    const active=report.startsWith('Vista verificada en AutoCAD LT:') ? report.match(/\nCopia: ([^\r\n]+_lc\.dwg)$/i)?.[1] : undefined;
                    const task=require('node:child_process').execFile(mcp.command,['-B',path.join(__dirname,'conversar-cad.py')],{timeout:120000,windowsHide:true,encoding:'utf8'});
                    const reply=await new Promise((resolve,reject)=>{
                        let output='';
                        task.stdout.on('data',s=>{output+=s;});
                        task.on('error',reject);
                        task.on('close',code=>code===0?resolve(output.trim()):reject(Error('Fallo del intérprete de conversación')));
                        task.stdin.on('error',()=>{});
                        task.stdin.end(JSON.stringify({text:near,previous:report.slice(-160),active}),'utf8');
                    });
                    if(reply){answer(res,body,reply);return;}
                }
                const blockId=near.match(/\bbloque\s+\[?([0-9a-f]{3,16})\b/);
                const wireId=near.match(/\b(?:cable|trazo)\s+\[?([0-9a-f]{3,16})\b/);
                if(blockId && wireId && /born|terminal|toca|contact|llega|conect/.test(near)){
                    const explicit=messageText(last).match(/"([a-z]:\\[^"\r\n]+_lc\.dwg)"/i)?.[1];
                    const lastView=body.messages.slice(0,-1).reverse().find(m=>m.role==='assistant' && messageText(m).startsWith('Vista verificada en AutoCAD LT:') && messageText(m).includes('\nCopia: '));
                    const file=explicit || messageText(lastView).match(/\nCopia: ([^\r\n]+_lc\.dwg)$/i)?.[1];
                    const sheet=near.match(/\b(?:del|plano)\s+(?:in)?(\d{4})\b/)?.[1];
                    if(!file || sheet && !path.basename(file).toLowerCase().includes(sheet)){
                        answer(res,body,'Indica entre comillas la ruta de la copia _lc o muestra primero el rótulo del plano.');return;
                    }
                    const arg={file,block:blockId[1].toUpperCase(),wire:wireId[1].toUpperCase()};
                    const {stdout}=await execute(mcp.command,['-B',path.join(__dirname,'terminales-bloque.py'),JSON.stringify(arg)],{windowsHide:true,timeout:120000,encoding:'utf8'});
                    answer(res,body,stdout.trim());return;
                }
                const from=near.match(/\btrazo\s+\[?([0-9a-f]{3,16})\b/);
                const to=near.match(/\bcable\s+\[?([0-9a-f]{3,16})\b/);
                if(from && to && /extremo|toca|llega|cruza|sigue|seguir|siga/.test(near)){
                    const explicit=messageText(last).match(/"([a-z]:\\[^"\r\n]+_lc\.dwg)"/i)?.[1];
                    const lastView=body.messages.slice(0,-1).reverse().find(m=>m.role==='assistant' && messageText(m).startsWith('Vista verificada en AutoCAD LT:') && messageText(m).includes('\nCopia: '));
                    const file=explicit || messageText(lastView).match(/\nCopia: ([^\r\n]+_lc\.dwg)$/i)?.[1];
                    const sheet=near.match(/\b(?:del|plano)\s+(?:in)?(\d{4})\b/)?.[1];
                    if(!file || sheet && !path.basename(file).toLowerCase().includes(sheet)){
                        answer(res,body,'Indica entre comillas la ruta de la copia _lc o muéstrame primero el rótulo de ese plano.');return;
                    }
                    const arg={file,src:from[1].toUpperCase(),dst:to[1].toUpperCase()};
                    const {stdout}=await execute(mcp.command,['-B',path.join(__dirname,'extremos-locales.py'),JSON.stringify(arg)],{windowsHide:true,timeout:120000,encoding:'utf8'});
                    answer(res,body,stdout.trim());return;
                }
                if(/(?:trazo|linea|cable)/.test(near) && /cerca|cercan|al lado/.test(near)){
                    const shown=report.match(/^Vista verificada en AutoCAD LT: ([^\r\n]+) \[([A-F0-9]+)\]\r?\nPestaña: ([^\r\n]+)\r?\nCentro: [^\r\n]+\r?\nCopia: ([^\r\n]+_lc\.dwg)$/i);
                    if(shown){
                        const request={text:shown[1],handle:shown[2],layout:shown[3],file:shown[4]};
                        const {stdout}=await execute(mcp.command,['-B',path.join(__dirname,'trazos-del-rotulo.py'),JSON.stringify(request)],{windowsHide:true,timeout:120000,encoding:'utf8'});
                        answer(res,body,stdout.trim());return;
                    }
                }
                const manualPrompt = buildManualContext(messageText(last));
                if (manualPrompt) { 
                    body = {
                        ...body,
                        messages: body.messages.map((m, idx) => idx === body.messages.length - 1 ? { ...m, content: manualPrompt } : m)
                    };
                    data = Buffer.from(JSON.stringify(body));
                }

                const labelView=await require('./mostrar-rotulo.cjs')(messageText(last),report,
                    priorQuestion?.role==='user'?messageText(priorQuestion):'',acad,mcp.command);
                if(labelView){answer(res,body,labelView);return;}
                const view = await showGap(messageText(last),report,acad);
                if (view) {answer(res,body,view);return;}
                const result = manualPrompt ? null : await consult(messageText(last),previous?.role==='assistant'?messageText(previous):'');
                if (result) {answer(res,body,result);return;}
                const dwgFound = await handleDwgSearch(messageText(last), acad);
                if (dwgFound) {answer(res,body,dwgFound);return;}

            }
            const rawPrompt = messageText(last);
            const normPrompt = rawPrompt.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
            const wantsSearch = /\b(busca|buscar|encuentra|encontrar|localiza|localizar|ubica|ubicar|muestra|mostrar)\b/.test(normPrompt);
            const wantsOpen = /\b(abre|abrir|abrel[oa]|abran|lanza|lanzar|autocad)\b/.test(normPrompt);
            if (wantsSearch || wantsOpen) {
                const fileMatch = rawPrompt.match(/([A-Za-z0-9._-]+\.dwg)\b/i);
                const codeMatch = rawPrompt.match(/\b(\d{4,6}(?:-[A-Za-z0-9]+)*)\b/);
                const folderMatch = normPrompt.match(/\ben\s+(?:la\s+|el\s+|las\s+|los\s+)?(?:carpeta|ruta|directorio|folder)\s+([a-z0-9_.-]+?)(?=\s+(?:y\s+|para\s+|donde\s+|que\s+|por\s+favor|$)|$)/i);
                const folderHint = folderMatch ? folderMatch[1].trim() : '';
                const pattern = (fileMatch ? fileMatch[1] : (codeMatch ? `*${codeMatch[1]}*` : '*.dwg')).toLowerCase();
                const home = require('node:os').homedir();
                const roots = [
                    'C:\\IA-CAD',
                    path.join(home, 'Documents'),
                    path.join(home, 'Desktop'),
                    path.join(home, 'Downloads'),
                    'D:\\',
                    'E:\\'
                ];
                const skipDirs = new Set(['windows', 'program files', 'program files (x86)', 'programdata', '$recycle.bin', 'system volume information', 'node_modules', '.git']);
                const matchedFiles = [];
                const walk = (dirPath, depth = 0) => {
                    if (depth > 6) return;
                    let entries = [];
                    try { entries = fs.readdirSync(dirPath, { withFileTypes: true }); } catch (err) { console.error("[chat-cad] catch:", err); return; }
                    for (const entry of entries) {
                        const nameLc = entry.name.toLowerCase();
                        if (entry.isDirectory()) {
                            if (!skipDirs.has(nameLc) && !nameLc.startsWith('appdata')) {
                                walk(path.join(dirPath, entry.name), depth + 1);
                            }
                        } else if (entry.isFile() && nameLc.endsWith('.dwg')) {
                            const full = path.join(dirPath, entry.name);
                            const cleanPat = pattern.replace(/^\*+|\*+$/g, '');
                            const nameOk = !cleanPat || nameLc.includes(cleanPat);
                            const dirOk = !folderHint || full.toLowerCase().includes(folderHint);
                            if (nameOk && dirOk) {
                                let stat = null;
                                try { stat = fs.statSync(full); } catch (err) { console.error("[chat-cad] catch:", err);}
                                matchedFiles.push({ full, mtime: stat ? stat.mtimeMs : 0, size: stat ? stat.size : 0 });
                            }
                        }
                    }
                };
                for (const r of roots) { if (fs.existsSync(r)) walk(r, 0); }
                matchedFiles.sort((a, b) => b.mtime - a.mtime);
                if (!matchedFiles.length) {
                    answer(res, body, folderHint
                        ? `No encontré archivos .dwg que coincidan con "${pattern}" en carpetas que contengan "${folderHint}".`
                        : `No encontré archivos .dwg que coincidan con "${pattern}".`);
                    return;
                }
                const lines = matchedFiles.slice(0, 10).map((f, idx) => `${idx + 1}. ${f.full} (${f.size} bytes)`);
                let extra = '';
                if (wantsOpen) {
                    const target = matchedFiles[0].full;
                    try {
                        const child = require('node:child_process').spawn(acad, [target], { detached: true, stdio: 'ignore', windowsHide: false });
                        child.unref();
                        extra = `\n\nAbriendo en AutoCAD LT 2027:\n${target}`;
                    } catch (err) {
                        extra = `\n\nNo se pudo abrir en AutoCAD LT 2027: ${err.message}`;
                    }
                }
                answer(res, body, `Archivos encontrados:\n${lines.join('\n')}${extra}`);
                return;
            }
            // Only registered IA-CAD tools may be requested by the local model.
            const allowed=new Set(['seguir_trazo','consultar_revisiones_cajetin','buscar_planos','revisar_modulo','solicitar_correccion_siglas','buscar_archivo']);
            if(body.tools || body.functions){
                body.tools=(body.tools||[]).filter(t=>t.type==='function' && allowed.has(t.function?.name));
                if(!body.tools.length) delete body.tools;
                if(manualPrompt){ delete body.tools; body.tool_choice='none'; }
                delete body.tool_choice; delete body.functions; delete body.function_call;
                data=Buffer.from(JSON.stringify(body));
            }
        }
        
        // ─── Inyectar prompt de sistema con herramientas disponibles ───
        try {
            const bodyObj = JSON.parse(data.toString());
            if (bodyObj.messages && bodyObj.messages.length > 0) {
                const systemPrompt = manualPrompt
                    ? {
                        role: 'system',
                        content: 'Eres un ingeniero especialista en sistemas AFEX (A100000 y A100006). Entiende, sintetiza y relaciona los conceptos del contexto con tus propias palabras y criterio técnico. No copies ni pegues texto del PDF, no uses comillas para transcribir frases del manual ni uses bloques de cita (>) salvo que el usuario lo pida expresamente. Indica entre paréntesis el manual y bloque de origen (ej. A100000, bloque 342), no inventes ni asignes frecuencias que no figuren en los extractos, aclara qué queda incompleto y no llames a herramientas de planos ni cajetines.'
                    }
                    : {
                        role: 'system',
                        content: 'Eres un asistente CAD. Tienes estas herramientas MCP disponibles:\n' +
                            '1. buscar_archivo(patron): busca archivos por nombre en el disco. Usala cuando el usuario pida \'busca el archivo X\' o \'encuentra X\'.\n' +
                            '2. consultar_revisiones_cajetin(plano): consulta revisiones de un plano (ej: PD6005).\n' +
                            '3. buscar_planos(palabras): busca planos por palabras clave.\n' +
                            '4. seguir_trazo(plano, entidad): sigue un cable en un plano.\n' +
                            '5. revisar_modulo(modulo): revisa modulos TRZ.\n\n' +
                            'Cuando el usuario pida buscar un archivo, llama a buscar_archivo con el patron (ej: \'90049\'). ' +
                            'NO respondas con preguntas aclaratorias si el patron es claro. ' +
                            'NO generes JSON de tool_search. Usa directamente la herramienta buscar_archivo.'
                    };
                if (manualPrompt) { 
                    if (typeof bodyObj.frequency_penalty !== 'number') bodyObj.frequency_penalty = 0.3; bodyObj.messages = bodyObj.messages.filter(m => m.role !== 'system');
                    bodyObj.messages.unshift(systemPrompt);
                    data = Buffer.from(JSON.stringify(bodyObj));
                } else if (!bodyObj.messages.some(m => m.role === 'system')) {
                    bodyObj.messages.unshift(systemPrompt);
                    data = Buffer.from(JSON.stringify(bodyObj));
                }
            }
        } catch (e) {
            // Si falla, ignorar y seguir con el body original
            console.error('[chat-cad] Error inyectando system prompt:', e.message);
        }
const headers={...req.headers};delete headers['transfer-encoding'];headers['content-length']=data.length;
        const upstream = http.request({hostname:'127.0.0.1',port:18421,method:req.method,path:req.url,headers},reply=>{
            res.writeHead(reply.statusCode,reply.headers);reply.pipe(res);
        });
        upstream.on('error',(err)=>{console.error('[chat-cad] upstream error:',err.message);res.writeHead(502,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'Motor LLM no responde. Verifica que llama-server esta activo en 18421.'}}));});
upstream.setTimeout(120000,()=>{console.error('[chat-cad] upstream timeout (120s)');upstream.destroy();res.writeHead(504,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'Motor LLM timeout tras 120s.'}}));});
        res.on('close',()=>upstream.destroy());
        upstream.end(data);
    } catch (err) { console.error("[chat-cad] catch:", err);
        res.writeHead(500,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'No se pudo completar la consulta local.'}}));
    }
}).listen(18422,'127.0.0.1');
