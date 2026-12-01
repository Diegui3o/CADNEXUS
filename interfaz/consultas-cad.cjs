const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const execute = require('node:util').promisify(require('node:child_process').execFile);
const root = path.resolve(__dirname,'..');
const projects = path.join(root,'PROEYCTOS');
const example = path.join(projects,'Ejemplo-02');
async function json(dir,name) {
    return JSON.parse((await fs.readFile(path.join(dir,name),'utf8')).replace(/^\uFEFF/,''));
}
async function verified(file,expected) {
    try { return createHash('sha256').update(await fs.readFile(require('../solo-local.cjs').local(file))).digest('hex') === expected.toLowerCase(); }
    catch { return false; }
}
async function run(script,...args) {
    const {stdout} = await execute(process.execPath,[path.join(root,script),...args],{cwd:root,timeout:120000,windowsHide:true,maxBuffer:4194304});
    return stdout.trim();
}
async function references(code) {
    const inventory = await json(example,'Inventario-cajetines.json');
    const lines = [];
    for (const doc of inventory.planos) {
        const boxes = doc.cajetines.filter(c=>c.datos.codigo?.valor?.split('-').at(-1) === code);
        if (!boxes.length) continue;
        lines.push(doc.archivo);
        if (!await verified(path.join(example,doc.archivo),doc.sha256)) {lines.push('Pendiente de relectura.');continue;}
        for (const box of boxes) {
            if (!box.referencias.length) lines.push('Sin referencias indexadas en este cajetín.');
            for (const ref of box.referencias) lines.push('['+ref.entidad+'] '+ref.codigo+' | coincidencias en el inventario: '+ref.archivosConCodigo.length);
        }
    }
    return lines.join('\n') || 'Sin cajetín indexado para '+code+' en Ejemplo-02.';
}
async function notes(q) {
    const docs = await json(projects,'Notas-NFPA.json');
    const matches = docs.filter(doc=>q.includes(doc.archivo.toLowerCase()));
    if (matches.length !== 1) return 'Indica el nombre de un solo DWG para consultar sus notas indexadas.';
    const doc = matches[0];
    if (!await verified(path.join(projects,doc.archivo),doc.sha256)) return 'El DWG requiere una nueva lectura.';
    const rows = doc.notas.map(n=>doc.archivo+' | capa '+n.capa+' | entidad '+n.id+' | '+n.normas.join(', ')+'\n'+n.texto);
    if (!rows.length) return 'Sin menciones NFPA indexadas en '+doc.archivo+'.';
    if (/edicion/.test(q) && doc.notas.every(n=>!/\b(?:19|20)\d{2}\b/.test(n.texto))) rows.push('La nota no indica la edición.');
    if (/cumpl|conformidad/.test(q)) rows.push('La mención documental no demuestra cumplimiento.');
    return rows.join('\n');
}
async function layerChoices(code) {
    const inventory = await json(example,'Inventario-cajetines.json');
    const files = inventory.planos.filter(doc => doc.cajetines.some(box =>
        box.datos.codigo?.valor?.split('-').at(-1) === code)).map(doc=>doc.archivo);
    const menu = 'Capas de '+code+' en Ejemplo-02. Elige el archivo por número:\n\n'+
        files.map((name,i)=>(i+1)+'. '+name).join('\n\n');
    return {files,menu};
}
async function loadTrzIndex() {
    try {
        return { index: await json(path.join(root,'outputs'),'textos-trz.json'), usedLcFallback: false };
    } catch (err) {
        if (err?.code !== 'ENOENT') throw err;
        try {
            return { index: await json(path.join(root,'outputs'),'textos-trz-lc.json'), usedLcFallback: true };
        } catch (err2) {
            if (err2?.code === 'ENOENT') return null;
            throw err2;
        }
    }
}
module.exports = async function consult(text,previous='') {
    const q = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').trim();
    const single=q.match(/^apruebo 008 (idc[12]) ([a-f0-9]{12})[.!]?$/);
    const new008=/\b008\b/.test(q) && /revis|audit|comprueb|verific|quedo|pendiente|estado/.test(q)
        && /nueva|reciente|actual|corregid|trabajo-trz008-/.test(q) && !/otro proyecto|synology|ejemplo/.test(q);
    if(new008){
        const current=await pythonQuery('estado-copia-008.py',q.match(/\b[a-f0-9]{12}\b/)?.[0] || '');
        if(!current.startsWith('2001,')) return current;
        const index=await json(path.join(root,'outputs'),'textos-trz-lc.json');
        for(const page of ['5001/1','5001/2']){
            if(!await verified(index[page].source,index[page].sha256)) return current+'\nHace falta releer '+page+' para verificar la bornera.';
        }
        return current+'\n'+require('./seguir-canal.cjs').reviewTerminals('008',index);
    }
    const review008=/\b008\b/.test(q) && /revis|audit|comprueb/.test(q) && /todo|completo|aprobar/.test(q) && !/otro proyecto|synology|ejemplo|original/.test(q);
    if(single || review008){
        const index=await json(path.join(root,'outputs'),'textos-trz-lc.json');
        for(const [page,doc] of Object.entries(index)){
            if(!await verified(doc.source,doc.sha256)) return 'Hace falta releer la copia local de '+page+'.';
        }
        const board=index['2001'].rows;
        const module=board.find(r=>r.text==='SE031-AIM2-008');
        if(!module) return 'Falta el rótulo del módulo 008 en el plano 2001.';
        const trace=require('./seguir-canal.cjs');
        const lines=['Revisión del módulo 008 en copias LC.','2001, '+module.space+': '+module.text+' ['+module.id+'].',trace.reviewTerminals('008',index)];
        if(!index['7001'].rows.some(r=>/SE031-(?:AMI2|AIM2)-008\b/.test(r.text))) lines.push('7001: sin rótulo textual del módulo 008 en el índice.');
        const edits=board.filter(r=>/^SE031-AMI2-008-IDC[12]$/.test(r.text));
        for(const row of edits){
            const after=row.text.replace('AMI2','AIM2');
            const channel=after.split('-').at(-1);
            const code=createHash('sha256').update(JSON.stringify([Object.values(index).map(d=>d.sha256),row.id,row.text,after])).digest('hex').slice(0,12);
            const command='APRUEBO 008 '+channel+' '+code;
            if(single && single[1].toUpperCase()===channel && single[2]===code && previous.split('\n').includes(command)){
                return pythonQuery('aplicar-rotulo-008.py',JSON.stringify({channel,handle:row.id,code}));
            }
            lines.push('Propuesta individual, 2001 / '+row.space+' ['+row.id+']: '+row.text+' → '+after+' (sigla del módulo ['+module.id+']).',command);
        }
        if(single) return 'Aprobación sin propuesta vigente en este chat. Repite la revisión.';
        lines.push('Cada opción crea una nueva copia del 2001 de referencia. IDC2 queda pendiente de confirmar en el listado de bornes si falta su fila.');
        return lines.join('\n');
    }
    const approval=q.match(/^apruebo\s+([a-f0-9]{8})[.!]?$/);
    if(approval) return pythonQuery('propuesta-007.py',approval[1].toUpperCase());
    const about007=/\b007\b/.test(q) && !/\b(?:ejemplo|synology)\b/.test(q);
    const stateQuery=about007 && /quedo|quedaron|estado|ya se corrigio|como esta|verifica/.test(q) && !/born|destino|recorrido|cable/.test(q);
    if(stateQuery) return require('./estado-007.cjs')(q,q.match(/\bidc[12]\b/i)?.[0].toUpperCase());
    if(/\b007\b/.test(q) && /propon|propuesta|corrige|corrij|corregir|correccion/.test(q) && /\b(?:ami2|siglas?)\b/.test(q))
        return pythonQuery('propuesta-007.py','proponer');
    if(previous.startsWith('Propuesta ') && /^(si|s|ok|apruebo|aplica)[.!]?$/.test(q))
        return 'Confirma con APRUEBO seguido del código de ocho caracteres de la propuesta.';
    const route=require('./entender-recorrido.cjs')(q,previous);
    const labelRequest=require('./consulta-rotulos.cjs')(q);
    const localTrace=route?.num && (/\b_?lc\b|copias? locales?/.test(q) || /^se031-aim2-\d{3}-(?:idc|do)\d+$/.test(q));
    if(labelRequest && !localTrace) return pythonQuery('rotulos-locales.py',JSON.stringify(labelRequest));
    if(route?.reply) return route.reply;
    if(route){
        if(localTrace){
            const index=await json(path.join(root,'outputs'),'textos-trz-lc.json');
            for(const [page,doc] of Object.entries(index)){
                if(!await verified(doc.source,doc.sha256)) return 'La copia local de '+page+' requiere relectura antes de informar el recorrido.';
            }
            return require('./seguir-canal.cjs')(route,index)+'\nFuente: copias _lc TRZ verificadas.';
        }
        const loadedTrz=await loadTrzIndex();
        if(!loadedTrz) return 'No existe textos-trz.json ni textos-trz-lc.json en outputs.';
        const response=require('./seguir-canal.cjs')(route,loadedTrz.index)+(loadedTrz.usedLcFallback?'\nNota: se utilizó el índice de copias _lc al no existir textos-trz.json.':'');
        if(response){
            const channel=response.match(/^Recorrido documental de SE031-AIM2-007-(IDC[12])\./)?.[1];
            if(!channel || /\b(?:origen|original)\b/.test(q)) return response;
            const status=await require('./estado-007.cjs')(q,channel);
            return response.replace('2001: módulo','2001, exportación de origen: módulo')+'\n'+status;
        }
    }
    const imported=q.match(/^(?:ya (?:copie|puse)|indexa|cataloga)\s+["“]?([^"”\\/:\r\n]+\.dwg)["”]?[.!]?$/);
    if(imported){
        const policy=require('../solo-local.cjs');
        try {policy.local(path.join(policy.inbox,imported[1]),[policy.inbox]);}
        catch {return policy.requestFile(imported[1]);}
        await pythonQuery('ampliar-catalogo.py',imported[1]);
        return 'Archivo disponible en el catálogo local: '+imported[1];
    }
    const loadCatalog = () => json(path.join(root,'outputs'),'catalogo-synology.json');
    const history = await require('./historial-referencias.cjs')(q,previous,loadCatalog,verified);
    if (history) return history;
    const related = await require('./relaciones-cad.cjs')(q,previous,loadCatalog,verified);
    if (related) return related;
    const tag=q.match(/\b(?:[a-z0-9]+-){2,}[a-z0-9]+\b/i);
    if (tag && /rastre[ae]|sigue (?:el |al )?(?:tag|equipo)|en que planos aparece/.test(q)) {
        if (!/ejemplo[\s_-]*0?2\b/.test(q)) return 'Indica el proyecto. El rastreo por entidad está disponible en Ejemplo-02.';
        return pythonQuery('rastrear-tag.py',tag[0].toUpperCase());
    }
    if (/\b(?:avisame|avisa|recuerda|agrupa)\b/.test(q)) {
        const learned = require('./criterios-cad.cjs').teach(q,previous,await json(path.join(root,'outputs'),'catalogo-synology.json'),text);
        if (learned) return learned;
    }
    const comparison = await require('./comparacion-chat.cjs')(q);
    if (comparison) return comparison;
    const searchText = require('./memoria-consultas.cjs').expand(q);
    const lookup = await require('./buscar-cajetin.cjs')(searchText,previous,loadCatalog);
    if (lookup?.reply) return lookup.reply;
    if (lookup || /\bsynology\b/.test(q) && /contiene|cajetin|que dice|que plano|referencias/.test(q)) {
        const code = q.match(/\b([a-z]{2}\d{4})\b/i)?.[1]?.toUpperCase();
        if (!lookup && !code) return 'Indica un código del catálogo de Synology, por ejemplo CE3001.';
        const catalog = lookup ? Object.fromEntries(lookup.boxes.map(b=>[b.source,b.doc])) : await loadCatalog();
        const rows = [];
        for (const [source,doc] of Object.entries(catalog)) {
            if (!lookup && !path.basename(source).toUpperCase().split(/[-_.]/).includes(code)) continue;
            if (!await verified(doc.copia,doc.sha256)) {rows.push(source+' | copia pendiente de relectura.');continue;}
            rows.push('Origen: '+source,'Copia analizada: '+doc.copia);
            if (!doc.cajetines.length) rows.push('Sin cajetín identificado con el atributo de código esperado.');
            for (const box of doc.cajetines) {
                if (lookup && !lookup.boxes.some(b=>b.box===box)) continue;
                const fields = new Map(box.campos.map(f=>[f.campo.toUpperCase(),f]));
                for (const key of ['COD_ENTREGADO_POR_ANGLO','CONTENIDO','DISCIPLINA','SECTOR_AREA','REVISION']) {
                    const f = fields.get(key);
                    if (f) rows.push(key+' ['+f.entidad+']: '+f.texto);
                }
                const sheet = box.espacio.match(/(?:^|-)([A-Z]{2}\d{4})(?:$|[_-])/i)?.[1];
                const id = fields.get('COD_ENTREGADO_POR_ANGLO')?.texto;
                if (sheet && id && id.split('-').at(-1).toUpperCase()!==sheet.toUpperCase())
                    rows.push('Para revisar: pestaña '+box.espacio+' y código del cajetín '+id+'.');
                for (const f of box.campos.filter(f=>/^N_PLANO_REF/i.test(f.campo) && !/^[-.\s]*$/.test(f.texto)))
                    rows.push('Referencia ['+f.entidad+']: '+f.texto);
            }
            rows.push('Entidades directas por espacio: '+Object.entries(doc.espacios).map(([k,v])=>k+' '+v).join(', '));
        }
        return rows.join('\n') || 'Sin muestra de '+code+' en el catálogo analizado de Synology.';
    }
    const pending = previous.match(/^Capas de ((?:IN|PD)\d{4}) en Ejemplo-02\./);
    const selection = q.match(/^(?:(?:el|la|opcion|archivo)\s+)*(\d+)[.!]?$/);
    if (pending && selection) {
        const {files,menu} = await layerChoices(pending[1]);
        const file = files[Number(selection[1])-1];
        if (!file || previous.trim().replace(/\r\n/g,'\n')!==menu) return menu;
        const config = await json(__dirname,'mcp-cherry.json');
        const python = config.mcpServers['IA-CAD'].command;
        const {stdout} = await execute(python,['-B',path.join(__dirname,'capas-ezdxf.py'),file],
            {windowsHide:true,timeout:120000,encoding:'utf8',maxBuffer:4194304});
        return stdout.trim();
    }
    if (/\b(?:modifica|corrige|aplica|borra|elimina|abre|dibuja)\b/.test(q)) return;
    if (/norma|nfpa|edicion/.test(q) && q.includes('.dwg')) return notes(q);
    if (/\bse031-aim2-006(?![-\w])/.test(q) && /destino|lleg|yegan|borne|recorrido/.test(q)) {
        const trace = await json(projects,'Traza-03-destinos-U12.json');
        if (!await verified(trace.archivo,trace.sha256)) return 'El recorrido requiere una nueva lectura.';
        return [trace.archivo,...trace.destinos.map(d=>'Trazo '+d.trazo+' | símbolo '+d.rotulo+' | TAG cercano '+d.tagCercano),trace.criterio].join('\n');
    }
    const moduleId = q.match(/\bmodulo\s+(\d{3})\b/);
    if (moduleId && /revisa|compara|verifica|anomalia/.test(q)) {
        const args = ['--decision',moduleId[1]];
        if (/\b_?lc\b|copia local/.test(q)) args.push('--lc');
        const report=await run('anomalias-trz.cjs',...args);
        if(args.includes('--lc') || !report.includes('Referencia:')) return report;
        const loadedTrz=await loadTrzIndex();
        const tables=loadedTrz?require('./seguir-canal.cjs').reviewTerminals(moduleId[1],loadedTrz.index):'';
        return tables?report+'\n'+tables:report;
    }
    const codes = [...q.matchAll(/\b(?:in|pd)\d{4}\b/g)];
    const otherProject = [...q.matchAll(/ejemplo[\s_-]*(\d+)/g)].some(m=>Number(m[1])!==2);
    if (!otherProject && /separacion|huecos?|extremos (?:sueltos|cercanos)/.test(q)) {
        const localCopy = text.match(/"([a-z]:\\[^"\r\n]+_lc\.dwg)"/i)?.[1];
        const code = q.match(/\b((?:in|pd)\d{4})(?:_[a-z0-9]+)?(?:\.dwg)?\b/)?.[1]?.toUpperCase();
        const layer = text.match(/\bcapa\s+(?:"([^"]+)"|([\w-]+))/i);
        const tolerance = q.match(/\btolerancia\s+(\d+(?:[.,]\d+)?)(?=\s|[?!.,]?$)/);
        if ((!code && !localCopy) || !layer || !tolerance || !(Number(tolerance[1].replace(',','.'))>0))
            return 'Indica plano, capa y tolerancia en unidades del dibujo. Ejemplo: revisa separaciones en IN5002 capa FD-WIRE-SLC tolerancia 0.1. Para capas con espacios usa comillas.';
        if (!localCopy && /_lc\b|copia local/.test(q)) return 'Indica la ruta completa de la copia _lc.dwg entre comillas.';
        const files = localCopy ? [localCopy] : (await layerChoices(code)).files;
        const named = files.filter(name=>q.includes(name.toLowerCase()));
        const choices = named.length ? named : files;
        if (choices.length!==1) return choices.length ? 'Incluye el nombre completo de un archivo en la consulta:\n'+choices.join('\n') : 'Sin plano indexado para '+code+'.';
        const config = await json(__dirname,'mcp-cherry.json');
        const {stdout} = await execute(config.mcpServers['IA-CAD'].command,
            ['-B',path.join(__dirname,'separaciones.py'),choices[0],layer[1]||layer[2],tolerance[1].replace(',','.')],
            {windowsHide:true,timeout:120000,encoding:'utf8'});
        return stdout.trim();
    }
    if (!otherProject && codes.length === 1) {
        const code = codes[0][0].toUpperCase();
        if (/referencia|plano[s]? citad/.test(q)) return references(code);
        const wire = q.match(/\b(?:cable|trazo|entidad)\s+\[?([a-f0-9]{3,16})\b/);
        if (wire) return run('capas-plano.cjs',code,'--trazo='+wire[1].toUpperCase());
        const tag = q.match(/\b\d{4}-[a-z0-9]+(?:-[a-z0-9]+){2,}\b/);
        if (tag && /cable|contacto|conexion/.test(q)) return run('capas-plano.cjs',code,'--tag='+tag[0].toUpperCase());
        if (/\bcapas?\b/.test(q)) {
            const {files,menu} = await layerChoices(code);
            if (files.length>1) return menu;
            return run('capas-plano.cjs',code);
        }
    }
    const search = q.match(/^(?:busca(?:me)?|buscar|encuentra)\s+(?:los?\s+)?(?:planos?|archivos?)\s+(.{1,240})$/);
    if (search) {
        const {hits,warnings} = JSON.parse(await run('buscar-palabras.cjs',search[1]));
        const matches=hits.length?hits:[await pythonQuery('buscar-aproximado.py',search[1])];
        return [...matches,...warnings.map(w=>'Fuente pendiente: '+w)].join('\n');
    }
};

async function pythonQuery(script,argument) {
    const cfg=await json(__dirname,'mcp-cherry.json');
    const {stdout}=await execute(cfg.mcpServers['IA-CAD'].command,['-B',path.join(__dirname,script),argument],
        {windowsHide:true,encoding:'utf8',timeout:300000,maxBuffer:4194304});
    return stdout.trim();
}
