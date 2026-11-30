const path = require('node:path');

const short = code => code.split('-').at(-1);
const norm = value => value.trim().toUpperCase();
const show = field => field.texto+' ['+field.entidad+']';
function codesIn(text) {
    return [...text.toUpperCase().matchAll(/\b(?:(?:[A-Z0-9]+-)+)?[A-Z]{2}\d{4}\b/g)].map(m=>m[0]);
}
function matches(id,query) {return id===query || id.endsWith('-'+query);}

module.exports = async function relations(q,previous,loadCatalog,verified) {
    const priorTag = previous.match(/^([A-Z0-9-]+) \| Ejemplo-02 \| \d+ de \d+ planos IN consultados/);
    if (priorTag && /cable|material|cobre|seccion|calibre|conect|conexion|continuidad|borne/.test(q) &&
        !codesIn(q).length && !/\b[A-Z0-9]+(?:-[A-Z0-9]+){2,}\b/i.test(q)) {
        const hits=previous.split(/\r?\n/).filter(s=>/\| (?:atributo |TEXT |MTEXT )/.test(s));
        return priorTag[1]+': '+hits.length+' menciones documentadas.'+
            (hits.length?'\n'+hits.join('\n'):'')+
            '\nLa evidencia disponible no confirma un cable directo, material ni calibre. Para confirmar la conexión hay que seguir el trazo hasta ambos terminales; para el material o el calibre hace falta una especificación asociada a ese cable.';
    }
    const mentions=codesIn(q).filter((code,i,all)=>i===0 || code!==all[i-1]);
    if(mentions.length<2 || /ejemplo[\s_-]*\d/.test(q)) return;
    const links=/referenc|cita|enlac|apunta|remite|vincul/.test(q);
    const contents=/contenido|caseta|mismo equipo|misma sala|mismo sector/.test(q);
    if(!links && !contents) return;

    const catalog=await loadCatalog();
    const boxes=[];
    for(const [source,doc] of Object.entries(catalog)) for(const box of doc.cajetines) {
        const fields=Object.fromEntries(box.campos.map(f=>[f.campo.toUpperCase(),f]));
        if(!fields.COD_ENTREGADO_POR_ANGLO) continue;
        boxes.push({source,doc,fields,id:norm(fields.COD_ENTREGADO_POR_ANGLO.texto),
            refs:box.campos.filter(f=>/^N_PLANO_REF/i.test(f.campo) && /\d/.test(f.texto))});
    }
    const area=q.match(/\barea\s+(\d{4})\b/)?.[1];
    const scoped=boxes.filter(b=>!area || b.id.split('-').at(-2)===area);
    const candidates=(query)=>scoped.filter(b=>matches(b.id,query));
    const ids=rows=>[...new Set(rows.map(b=>b.id))];
    const rows=[];
    const checked=new Map();
    async function trusted(b) {
        if(!checked.has(b.doc.copia)) checked.set(b.doc.copia,await verified(b.doc.copia,b.doc.sha256));
        if(!checked.get(b.doc.copia)) throw new Error('Se necesita releer la copia '+b.doc.copia);
    }
    function ambiguity(query,items) {
        return items.length ? 'Indica el código completo para '+query+':\n'+ids(items).join('\n') :
            'No hay cajetín catalogado para '+query+(area?' en el área '+area:'')+'.';
    }
    try {
        if(!links) {
            const equipment=[];
            for(const query of new Set(mentions)) {
                const items=candidates(query);
                if(ids(items).length!==1) return ambiguity(query,items);
                const tags=new Set();
                for(const b of items) {
                    await trusted(b);
                    const f=b.fields.CONTENIDO;
                    rows.push(b.id+' | rev. '+b.fields.REVISION?.texto+' | CONTENIDO: '+(f?show(f):'sin valor'));
                    for(const m of (f?.texto||'').matchAll(/\b\d{4}-[A-Z]+\d*-\d+\b/gi)) tags.add(norm(m[0]));
                }
                equipment.push(tags);
            }
            if(equipment.length===2 && equipment.every(s=>s.size===1)) {
                const [a,b]=equipment.map(s=>[...s][0]);
                rows.unshift(a===b?'Ambos contenidos mencionan el identificador '+a+'.':'Los contenidos identifican equipos distintos: '+a+' y '+b+'.');
            }
            return rows.join('\n');
        }

        let start=candidates(mentions[0]);
        if(ids(start).length!==1) return ambiguity(mentions[0],start);
        const requested=q.match(/\brev(?:ision)?\.?\s+([a-z]{1,2}\d*|\d+[a-z]?)\b/)?.[1]?.toUpperCase();
        if(requested) {
            const available=[...new Set(start.map(b=>b.fields.REVISION?.texto).filter(Boolean))];
            start=start.filter(b=>norm(b.fields.REVISION?.texto||'')===requested);
            if(!start.length) return 'Revisión '+requested+' de '+mentions[0]+' sin cajetín catalogado. Disponibles: '+available.join(', ')+'.';
        }
        let sources=start;
        const targets=mentions.slice(1);
        const back=/viceversa|reciproc|ambos sentidos|ida y vuelta|devuelve/.test(q);
        if(back && targets.at(-1)!==mentions[0]) targets.push(mentions[0]);
        const next=/segundo cajetin|segundo plano|despues|desde alli|a su vez/.test(q);
        const parallel=!back && !next && (/tanto .+ como |directas del (?:primer|mismo) cajetin|ambas referencias directas/.test(q) ||
            /\bcita(?: a)? [\w-]+ y (?:a )?[\w-]+\b/.test(q));
        if(next && targets.length===1) targets.push(null);
        for(const [index,target] of targets.entries()) {
            const destinations=new Set();
            for(const b of sources) {
                await trusted(b);
                const family=q.match(/\bserie\s+([a-z]{2}\d+)x+/)?.[1]?.toUpperCase();
                const refs=b.refs.filter(f=>target?matches(norm(f.texto),target):!family || short(norm(f.texto)).startsWith(family));
                const prefix=b.id+' (rev. '+(b.fields.REVISION?.texto||'?')+')';
                if(!refs.length) {
                    rows.push(prefix+' no cita '+(target||'otra referencia de la serie solicitada')+' en sus campos de referencia. Referencias leídas: '+(b.refs.map(show).join(', ')||'ninguna')+'.');
                    // Expose the actual full reference when only the qualifier was wrong.
                    const alternatives=target?b.refs.filter(f=>short(norm(f.texto))===short(target)):[];
                    for(const f of alternatives) {
                        rows.push('El código citado es '+show(f)+'.');
                        for(const found of candidates(norm(f.texto))) {await trusted(found);rows.push('Archivo coincidente: '+path.basename(found.source));}
                    }
                }
                for(const f of refs) {rows.push(prefix+' → '+show(f));destinations.add(norm(f.texto));}
            }
            if(index===targets.length-1) break;
            if(parallel) {sources=start;continue;}
            if(back && !destinations.size && index===0 && targets.length===2) {
                sources=candidates(target);
                if(ids(sources).length!==1) {rows.push(ambiguity(target,sources));break;}
                continue;
            }
            if(!destinations.size) break;
            if(destinations.size!==1) {rows.push('Hay varios destinos; elige el código completo para continuar.');break;}
            sources=scoped.filter(b=>b.id===[...destinations][0]);
            if(!sources.length) {rows.push('El destino citado carece de cajetín catalogado para comprobar el enlace siguiente.');break;}
        }
        return [...new Set(rows)].join('\n');
    } catch(err) {
        if(err.message.startsWith('Se necesita releer')) return err.message;
        throw err;
    }
};
