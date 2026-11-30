const norm = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
const menuTitle = '¿Cuál de estos planos de Synology quieres consultar?';

// Distancia entre palabras del usuario y del cajetín. Los identificadores
// numéricos se comparan exactamente para no confundir planos vecinos.
function similar(a,b) {
    if (a===b) return true;
    if (a.length<5 || b.length<5 || Math.abs(a.length-b.length)>2) return false;
    let row=Array.from({length:b.length+1},(_,i)=>i);
    for (let i=0;i<a.length;i++) {
        const next=[i+1];
        for(let j=0;j<b.length;j++)
            next.push(Math.min(next[j]+1,row[j+1]+1,row[j]+Number(a[i]!==b[j])));
        row=next;
    }
    return row[b.length] <= (Math.min(a.length,b.length)>=7 ? 2 : 1);
}

module.exports = async function find(q,previous,load) {
    if (/ejemplo[\s_-]*\d|\/tag\b|nfpa|normativa/.test(q)) return;
    const pending=previous.startsWith(menuTitle);
    const words=q.match(/[a-z]+/g)||[];
    const asks=words.some(w=>['referencias','referencia','cita','citan','cajetin','codigo','contiene','plano','planos'].some(k=>similar(w,k)));
    const area=q.match(/\barea\s+(\d{4})\b/)?.[1];
    const shipment=q.match(/\btrz-[a-z0-9]+-\d+\b/)?.[0];
    const equipment=q.replace(shipment||'\0','').match(/\b([a-z]{2,5})[\s-]+(\d{3})\b/);
    const project=words.some(w=>['transf','trafo','trafos','transformadores'].some(k=>similar(w,k)));
    const synology=words.some(w=>similar(w,'synology'));
    const selection=pending && /^(?:(?:el|la|de|del|area|opcion|numero)\s+)*(\d{1,4})\b/.exec(q);
    const scope=project || synology || shipment || area;
    if (!selection && !(asks && scope)) return;
    const catalog=await load();
    let boxes=[];
    for(const [source,doc] of Object.entries(catalog)) for(const box of doc.cajetines){
        const fields=Object.fromEntries(box.campos.map(f=>[f.campo.toUpperCase(),f.texto]));
        const id=fields.COD_ENTREGADO_POR_ANGLO;
        if(id) boxes.push({source,doc,box,id,content:fields.CONTENIDO||'',area:id.split('-').at(-2)});
    }
    const distinct=()=>[...new Set(boxes.map(b=>b.id))];
    if(selection){
        const options=[...previous.matchAll(/^\d+\) ([A-Z0-9-]+) \|/gm)].map(m=>m[1]);
        boxes=boxes.filter(b=>options.includes(b.id) && (selection[1].length===4 ? b.area===selection[1] : b.id===options[Number(selection[1])-1]));
    } else {
        const token=[...q.matchAll(/\b([a-z]{2})[\s-]*(\d{4})\b(?!-\w)/g)].find(m=>!['el','la','de','en','al'].includes(m[1]));
        const digits=(q.replace(/\barea\s+\d{4}\b/g,'').match(/\b\d{4}\b/g)||[]).at(-1);
        if (!token && !digits && !equipment) return;
        const full=q.match(/\bqll-(?:[a-z0-9]+-)+[a-z]{2}\d{4}\b/)?.[0];
        boxes=boxes.filter(b=>{
            const code=b.id.split('-').at(-1).toLowerCase();
            if(full && b.id.toLowerCase()!==full) return false;
            if(token && code!==token[1]+token[2]) return false;
            if(!token && digits && !code.endsWith(digits)) return false;
            if(area && b.area!==area || shipment && !norm(b.source).split(/[\\/]/).includes(shipment)) return false;
            if(project && !norm(b.source).includes('transformador')) return false;
            if(equipment && !norm(b.content).includes(equipment[1]+'-'+equipment[2])) return false;
            return true;
        });
        const disciplines=['cimentaciones','estructuras'];
        for(const term of disciplines.filter(t=>words.some(w=>similar(w,t))))
            boxes=boxes.filter(b=>norm(b.content).includes(term));
    }
    const ids=distinct();
    if(!ids.length) return {reply:'Sin coincidencia en los cajetines locales. '+require('../solo-local.cjs').requestFile(q)};
    if(ids.length>1) return {reply:[menuTitle,...ids.map((id,i)=>{
        const b=boxes.find(item=>item.id===id);
        return (i+1)+') '+id+' | área '+b.area+' | '+b.content;
    }),'Responde con el área o el número de opción.'].join('\n')};
    return {boxes};
};
module.exports.similar=similar;
