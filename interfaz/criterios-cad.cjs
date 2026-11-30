const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const root = path.resolve(__dirname,'../outputs');
const base = 'C:\\AAQ-GRC\\SynologyDrive\\10.0 Transmittal';
const rules = {fecha:'Avisar cuando desaparezca la fecha del cliente',formato:'Agrupar cambios de formato de fecha'};
const empty = s => /^[-—.\s]*$/.test(s);
const values = r => r.propiedades['1'].map(v => v?.join(' ') || '—');
function sameDate(a,b) {
    const parts = s => /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s);
    const x=parts(a), y=parts(b);
    return x && y && +x[1]===+y[1] && +x[2]===+y[2] &&
        (x[3].length===2 || y[3].length===2) && x[3].slice(-2)===y[3].slice(-2) &&
        [x[3],y[3]].every(v=>v.length===2 || v.startsWith('20'));
}
function project(source) {
    const relative=path.relative(base,source);
    return relative.startsWith('..') || path.isAbsolute(relative) ? null : relative.split(path.sep)[0];
}
function withMemory(action,dbPath=path.join(root,'criterios-revision.sqlite')) {
    const db=new DatabaseSync(dbPath);
    try {
        db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS criterios (alcance TEXT, regla TEXT, ejemplo TEXT, instruccion TEXT, PRIMARY KEY(alcance,regla))');
        return action(db);
    } finally {db.close();}
}
function teach(q,previous,catalog,instruction=q,dbPath) {
    const type=/fecha del cliente|fecha_cli/.test(q) && /desapare|vaci|falt/.test(q) && /avisa|recuerda/.test(q)?'fecha':
        /agrup/.test(q) && /formato/.test(q) && /fecha/.test(q)?'formato':null;
    if (!type) return;
    const match=/^(QLL-[A-Z0-9-]+) \| revisión ([A-Z0-9]+) → ([A-Z0-9]+)/.exec(previous);
    if (!match) return 'Primero pide la revisión priorizada del plano para asociar la regla con el ejemplo.';
    const sources=Object.entries(catalog).filter(([,d])=>d.cajetines.some(box=>box.campos.some(f=>f.campo==='COD_ENTREGADO_POR_ANGLO' && f.texto===match[1])));
    const projects=new Set(sources.map(([src])=>project(src)));
    const scope=/todos (?:los|mis) proyectos|global/.test(q)?'*':projects.size===1?[...projects][0]:null;
    if (!scope) return 'No se identificó un único proyecto para guardar la regla.';
    const example=match[0]+'\n'+(previous.split('\n').find(line=>type==='fecha'?/FECHA_CLI/.test(line):/formato de fecha/i.test(line))||'Contexto de la revisión');
    withMemory(db=>db.prepare('INSERT OR REPLACE INTO criterios VALUES(?,?,?,?)').run(scope,type,example,instruction),dbPath);
    return 'Criterio guardado: '+rules[type]+'. Alcance: '+(scope==='*'?'todos los proyectos':scope)+'. Ejemplo: '+example;
}
function prioritize(report,docs,dest,dbPath) {
    const scope=project(report.fuentes[1].origen);
    const taught=withMemory(db=>db.prepare('SELECT regla FROM criterios WHERE alcance IN (?,?)').all('*',scope).map(v=>v.regla),dbPath);
    const box=new Set(docs.flatMap(d=>d.cajetines.flatMap(b=>b.campos.map(f=>f.entidad))));
    const notes=[],emission=[],format=[],binary=[],model=[];
    for (const r of report.cambios) {
        if (box.has(r.entidad) && r.grupo==='atributo' && r.propiedades['1']) {
            const [a,b]=values(r), detail=r.campo+' ['+r.entidad+'] '+a+' → '+b;
            if (/FECHA/.test(r.campo) && sameDate(a,b)) format.push(detail);
            else if (r.campo==='REVISION' || /^(?:N|FECHA|DESCR)_R\d+$/.test(r.campo) ||
                (/^FECHA_/.test(r.campo) && !empty(b) && b!=='—')) emission.push(detail);
            else notes.push(detail+(r.campo==='FECHA_CLI' && empty(b)?' (fecha del cliente retirada)':''));
        }
        if(r.espacio==='Model' && r.grupo==='directa') {
            if(r.clase==='cambio' && Object.keys(r.propiedades).join(',')==='310') binary.push(r);
            else model.push(r);
        }
    }
    if(taught.includes('fecha')) notes.sort((a,b)=>Number(b.startsWith('FECHA_CLI'))-Number(a.startsWith('FECHA_CLI')));
    const rows=[report.codigo+' | revisión '+report.fuentes.map(f=>f.revision).join(' → ')];
    rows.push('Revisar primero:',...(notes.length?notes.slice(0,8):['Sin otros cambios de valor en campos del cajetín fuera de emisión o formato.']));
    if(model.length) rows.push('Modelo: '+model.length+' diferencias para inspeccionar. '+model.slice(0,5).map(r=>r.clase+' '+r.tipo+' ['+r.entidad+'] DXF '+Object.keys(r.propiedades).slice(0,8).join(',')).join('; '));
    if(binary.length) rows.push('Modelo: '+binary.length+' entidades con cambios únicamente en datos binarios DXF 310 ('+[...new Set(binary.map(r=>r.tipo))].join(', ')+', por ejemplo ['+binary[0].entidad+']). Interpretación visual pendiente.');
    if(!model.length&&!binary.length) rows.push('Modelo: sin diferencias detectadas en entidades directas.');
    if(emission.length) rows.push('Emisión: '+emission.length+' campos. '+emission.sort((a,b)=>Number(/^(REVISION|DESCR_R)/.test(b))-Number(/^(REVISION|DESCR_R)/.test(a))).slice(0,4).join('; '));
    if(format.length) rows.push('Solo formato de fecha: '+format.length+' campo(s). '+(taught.includes('formato')?format.map(s=>s.split(' ')[0]).join(', '):format.slice(0,3).join('; ')));
    const paper=report.cambios.filter(r=>r.grupo==='directa' && r.espacio!=='Model');
    if(paper.length) {
        const groups=new Map();
        for(const r of paper) {
            const key=r.clase+' '+r.tipo+' en '+r.capa;
            const group=groups.get(key)||{n:0,handle:r.entidad};
            group.n++;
            groups.set(key,group);
        }
        const top=[...groups].sort((a,b)=>b[1].n-a[1].n).slice(0,3);
        rows.splice(notes.length?Math.min(8,notes.length)+2:3,0,'Presentación: '+paper.length+' registros con diferencias. Grupos más frecuentes: '+top.map(([k,v])=>k+' ×'+v.n+' ['+v.handle+']').join('; ')+'.');
    }
    if(taught.length) rows.push('Criterios guardados aplicables: '+[...new Set(taught)].map(t=>rules[t]).join('; '));
    rows.push('Informe: '+dest);
    return rows.join('\n');
}
module.exports={teach,prioritize};
