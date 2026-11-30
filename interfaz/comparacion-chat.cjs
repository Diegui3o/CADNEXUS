const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const execute = require('node:util').promisify(require('node:child_process').execFile);
const outputs = path.resolve(__dirname,'../outputs');
const json = async file => JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,''));
const order = (a,b) => (a==='AB')-(b==='AB') || a.localeCompare(b,'es',{numeric:true});

module.exports = async function compare(q) {
    const ids = [...new Set(q.toUpperCase().match(/(?:\bQLL-(?:[A-Z0-9]+-)+)?\b[A-Z]{2}\d{4}\b/g)||[])];
    const ranked=/priori|revisar primero|revis[ao] primero|que (?:tengo que )?mirar/.test(q);
    const locate=q.match(/\b(?:ubica(?:me)?|localiza(?:me)?)\s+(?:el\s+)?(?:campo\s+)?([a-z][a-z0-9_]{0,63})\b/);
    if (!ids.length || (!locate && !ranked && !/cambi[oóa]|compar|diferencia/.test(q)) || /ejemplo[\s_-]*\d/.test(q)) return;
    if (ids.length>1) return 'Indica un solo plano y sus dos revisiones para comparar.';
    const catalog = await json(path.join(outputs,'catalogo-synology.json'));
    const groups = new Map();
    for (const doc of Object.values(catalog)) for (const box of doc.cajetines) {
        const fields = Object.fromEntries(box.campos.map(f=>[f.campo,f.texto]));
        const id = fields.COD_ENTREGADO_POR_ANGLO;
        if (!id || ![id,id.split('-').at(-1)].includes(ids[0])) continue;
        const group = groups.get(id)||new Map();
        group.set(fields.REVISION,[...new Set([...(group.get(fields.REVISION)||[]),doc])]);
        groups.set(id,group);
    }
    if (!groups.size) return /\bsynology\b/.test(q)?'Plano sin comparación disponible en el catálogo de Synology.':undefined;
    if (groups.size>1) return 'Ese código corresponde a varios planos. Repite la consulta con el código completo:\n'+[...groups.keys()].join('\n');
    const [[id,group]]=groups;
    const available=[...group.keys()].sort(order);
    const explicit=q.match(/\b(?:rev(?:ision(?:es)?)?\.?\s+|de\s+)([a-z0-9]+)\s+(?:a|y|contra|con|vs\.?|→)\s+(?:la\s+)?(?:rev(?:ision)?\.?\s+)?([a-z0-9]+)\b/i);
    const rev=explicit?explicit.slice(1,3).map(v=>v.toUpperCase()):available;
    if (rev.length!==2 || rev[0]===rev[1] || !rev.every(v=>group.get(v)?.length===1 && /^[A-Z0-9]+$/.test(v)))
        return id+' | revisiones catalogadas: '+available.join(', ')+'. Para comparar hacen falta dos revisiones distintas identificadas de forma única.';
    const docs=rev.map(v=>group.get(v)[0]);
    if (locate) {
        const cfg=await json(path.join(__dirname,'mcp-cherry.json'));
        const {stdout}=await execute(cfg.mcpServers['IA-CAD'].command,['-B',path.join(__dirname,'ubicar-campo.py'),id,locate[1].toUpperCase(),...rev],{windowsHide:true,timeout:240000,encoding:'utf8'});
        return stdout.trim();
    }
    for (const doc of docs) if (createHash('sha256').update(await fs.readFile(require('../solo-local.cjs').local(doc.copia))).digest('hex')!==doc.sha256)
        return 'La copia cambió desde la lectura del cajetín. Actualiza su índice antes de compararla.';
    const dest=path.join(outputs,'comparacion-'+[id,...rev].join('-')+'.json');
    let report=await json(dest).catch(e=>{if(e.code!=='ENOENT')throw e;});
    if (report?.version!==2 || !docs.every((d,i)=>report.fuentes[i]?.sha256===d.sha256)) {
        const cfg=await json(path.join(__dirname,'mcp-cherry.json'));
        await execute(cfg.mcpServers['IA-CAD'].command,['-B',path.join(__dirname,'comparar-revisiones.py'),id,...rev,'--solo-informe'],{windowsHide:true,timeout:240000});
        report=await json(dest);
    }
    if (ranked) return require('./criterios-cad.cjs').prioritize(report,docs,dest);
    const rows=[id+' | revisión '+rev.join(' → ')];
    const changes=report.cambios;
    const direct=changes.filter(r=>r.grupo==='directa');
    const stats=(items)=>['alta','baja','cambio'].map(k=>k+' '+items.filter(r=>r.clase===k).length).join(', ');
    for (const space of new Set(docs.flatMap(doc=>Object.keys(doc.espacios)))) {
        const transitions=[];
        for (const r of changes) {
            const before=r.grupo_anterior==='directa' && r.espacio_anterior===space;
            const after=r.clase!=='baja' && r.grupo==='directa' && r.espacio===space;
            if (before || after) transitions.push({clase:before && after?'cambio':after?'alta':'baja'});
        }
        rows.push(space+': '+(report.conteos[0][space]??0)+' → '+(report.conteos[1][space]??0)+' entidades directas; '+stats(transitions)+'.');
    }
    const boxHandles=new Set(docs.flatMap(doc=>doc.cajetines.flatMap(box=>box.campos.map(f=>f.entidad))));
    const attrs=changes.filter(r=>r.grupo==='atributo' && boxHandles.has(r.entidad) && r.propiedades['1']);
    for(const r of attrs.slice(0,25)) rows.push(r.campo+' ['+r.entidad+']: '+r.propiedades['1'].map(v=>v?.join(' ')||'—').join(' → '));
    const selected=[...direct.filter(r=>r.clase!=='cambio'),...direct.filter(r=>r.clase==='cambio')];
    for(const r of selected.slice(0,12)) {
        const v=r.propiedades[r.tipo==='INSERT'?'2':'1'];
        rows.push(r.clase+' '+r.tipo+' ['+r.entidad+'] en '+r.espacio+(v?' | '+v.map(x=>x?.join(' ').slice(0,140)||'—').join(' → '):''));
    }
    rows.push('Cambios en entidades de definiciones de bloque: '+changes.filter(r=>r.grupo==='bloque').length+'. Revisa estas diferencias en contexto antes de atribuirlas a equipos o conexiones.','Detalle completo: '+dest);
    return rows.join('\n');
};
