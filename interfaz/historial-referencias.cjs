const matches=(id,token)=>id===token || id.endsWith('-'+token);
const idsIn=text=>[...new Set(text.toUpperCase().match(/\b(?:QLL-(?:[A-Z0-9]+-)+)?[A-Z]{2}\d{4}\b/g)||[])];
const valid=s=>!!s && !/^[-.\s]+$/.test(s);

module.exports=async function revisionRefs(q,previous,load,verified){
    const time=/primera vez|por primera|primera (?:revision|emision)|(?:que|cual) (?:revision|emision).*(?:aparec|empez|cambi|paso)|desde (?:que|cuando)|historial de referencias/.test(q);
    const pair=q.match(/\b(?:de|entre|revision(?:es)?)\s+(?:la\s+)?(?:revision\s+)?([a-z0-9]+)\s+(?:a|y|contra)\s+(?:la\s+)?(?:revision\s+)?([a-z0-9]+)\b/i);
    const follow=previous.match(/^Referencias de (QLL-[A-Z0-9-]+)\b/);
    let tokens=idsIn(q);
    if(!(/referenc|cajetin|cita/.test(q) || time && (follow || tokens.length===2)) || !(time || pair && /cambi|compar|antes|diferenc/.test(q))) return;
    if(time && follow && !tokens.some(t=>matches(follow[1],t))) tokens=[follow[1],...tokens];
    if(!tokens.length) return;
    const catalog=await load();
    const docs=[];
    for(const doc of Object.values(catalog)) for(const box of doc.cajetines){
        const f=Object.fromEntries(box.campos.map(x=>[x.campo.toUpperCase(),x]));
        if(f.COD_ENTREGADO_POR_ANGLO && f.REVISION) docs.push({doc,f,id:f.COD_ENTREGADO_POR_ANGLO.texto.toUpperCase(),rev:f.REVISION.texto.toUpperCase()});
    }
    const area=q.match(/area\s+(\d{4})\b/)?.[1];
    let options=[...new Set(docs.filter(d=>(!area || d.id.split('-').at(-2)===area) && tokens.some(t=>matches(d.id,t))).map(d=>d.id))];
    if(options.length>1 && tokens.length===2){
        const owners=options.filter(id=>docs.some(d=>d.id===id && Object.entries(d.f).some(([k,v])=>/^N_PLANO_REF/.test(k)&&tokens.some(t=>!matches(id,t)&&matches(v.texto.toUpperCase(),t)))));
        if(owners.length===1) options=owners;
    }
    if(options.length!==1) return options.length?'Indica el plano de origen con su código completo: '+options.join(', '):'No se encontró el plano en el catálogo.';
    const id=options[0], copies=docs.filter(d=>d.id===id), byRev=new Map();
    for(const item of copies){
        if(byRev.has(item.rev)) return 'Hay varios cajetines o copias para la revisión '+item.rev+'. Indica el archivo.';
        byRev.set(item.rev,item);
    }
    let sequence=[];
    for(const item of copies){
        if(!await verified(item.doc.copia,item.doc.sha256)) return 'La copia requiere relectura: '+item.doc.copia;
        item.history=Object.keys(item.f).filter(k=>/^N_R\d+$/.test(k)&&valid(item.f[k].texto)).sort((a,b)=>+a.slice(3)- +b.slice(3)).map(k=>item.f[k].texto.toUpperCase());
        if(item.history.length>sequence.length) sequence=item.history;
    }
    const target=tokens.find(t=>!matches(id,t));
    let revs;
    if(time){
        const coherent=new Set(sequence).size===sequence.length && copies.every(c=>sequence.includes(c.rev) && c.history.every((r,i,h)=>sequence.includes(r)&&(!i||sequence.indexOf(r)>sequence.indexOf(h[i-1]))));
        if(!coherent) return 'Historial insuficiente o contradictorio para ordenar las revisiones de '+id+'.';
        revs=sequence;
        if(pair){
            const [start,end]=pair.slice(1).map(r=>sequence.indexOf(r.toUpperCase()));
            if(start<0 || end<start) return 'El rango solicitado no figura en ese orden en el historial del cajetín.';
            revs=sequence.slice(start,end+1);
        }
    }else{
        revs=pair.slice(1).map(s=>s.toUpperCase());
        if(revs.some(r=>!byRev.has(r))) return 'Falta una copia para el rango solicitado. Revisiones catalogadas: '+[...byRev.keys()].join(', ')+'.';
    }
    const available=revs.filter(r=>byRev.has(r));
    const keys=[...new Set(available.flatMap(r=>Object.keys(byRev.get(r).f).filter(k=>/^N_PLANO_REF/.test(k))))];
    const requested=q.match(/\bn_plano_ref\d+\b/i)?.[0]?.toUpperCase();
    const fields=keys.filter(k=>{
        if(requested) return k===requested;
        const values=available.map(r=>byRev.get(r).f[k]?.texto||'');
        return target?values.some(s=>matches(s.toUpperCase(),target)):new Set(values).size>1;
    });
    const rows=['Referencias de '+id+(time?' | historial documentado':' | revisión '+revs.join(' → '))];
    if(!fields.length) rows.push(target||requested?'Sin coincidencia del destino o campo en las copias examinadas.':'Sin cambios de número de referencia entre las revisiones examinadas.');
    for(const field of fields){
        rows.push(field);
        for(const r of available){
            const f=byRev.get(r).f[field];rows.push('Revisión '+r+': '+(f?f.texto+' ['+f.entidad+']':'campo ausente')+'.');
        }
        if(time){
            const wanted=target||byRev.get(available.at(-1)).f[field]?.texto.toUpperCase();
            const first=wanted && available.find(r=>matches((byRev.get(r).f[field]?.texto||'').toUpperCase(),wanted));
            if(first) rows.push('Primera aparición comprobada de '+wanted+': revisión '+first+'.');
        }
    }
    if(time && revs.some(r=>!byRev.has(r))) rows.push('Sin copia catalogada: '+revs.filter(r=>!byRev.has(r)).join(', ')+'. Esas emisiones quedan sin verificar.');
    return rows.join('\n');
};
