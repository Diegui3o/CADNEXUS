const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const root=path.join(require('node:os').homedir(),'Documents','IA-CAD','Copias-locales');
const catalog=path.resolve(__dirname,'../outputs/catalogo-synology.json');
const norm=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();

module.exports=function check(text,previous=''){
    const q=norm(text);
    const claim=q.match(/^correccion\s*[:,]\s*(?:el )?contenido de ([a-z]{2}\d{4})(?: (?:del )?area (\d{4}))? incluye (.+)$/);
    const link=q.match(/^correccion\s*[:,]\s*(?:el plano )?(ese plano|[a-z]{2}\s*\d{4})(?: (?:del )?area (\d{4}))?(?:,? (?:en (?:la )?)?rev(?:ision)?\.? ([a-z0-9]+))?,? (?:cita|hace referencia) (?:a |al plano )?((?:qll-(?:[a-z0-9]+-)+)?[a-z]{2}\s*\d{4})[.!]?$/);
    if(!claim && !link) return;
    const [,subject,area]=claim||link;
    const contextual=subject==='ese plano';
    const priorCopies=contextual?[...new Set([...previous.matchAll(/^(?:Copia analizada|Copia local): (.+?_lc\.dwg)\s*$/gmi)].map(m=>m[1].toLowerCase()))]:[];
    if(contextual && priorCopies.length!==1) return {note:'Indica el código del plano de origen y su revisión para comprobar la referencia.'};
    const code=subject.replace(/\s/g,'');
    const candidates=[];
    for(const doc of Object.values(JSON.parse(fs.readFileSync(catalog,'utf8').replace(/^\uFEFF/,'')))){
        for(const box of doc.cajetines){
            const fields=Object.fromEntries(box.campos.map(f=>[f.campo.toUpperCase(),f]));
            const parts=fields.COD_ENTREGADO_POR_ANGLO?.texto.toLowerCase().split('-');
            const origin=contextual?doc.copia.toLowerCase()===priorCopies[0]:parts?.at(-1)===code;
            if(origin && (!area || parts?.at(-2)===area) && (!link?.[3] || fields.REVISION?.texto.toLowerCase()===link[3])) candidates.push({doc,fields});
        }
    }
    if(!candidates.length) return {note:'Hay 0 cajetines candidatos. Si falta el plano o la revisión, copia el DWG a C:\\IA-CAD\\Entrada-local.'};
    if(candidates.length>1) return {note:'Hay '+candidates.length+' cajetines candidatos. Indica área y revisión: '+candidates.map(c=>c.fields.COD_ENTREGADO_POR_ANGLO?.texto+' rev. '+c.fields.REVISION?.texto).join(', ')+'.'};
    const {doc,fields}=candidates[0];
    const rel=path.relative(root,doc.copia);
    if(!/_lc\.dwg$/i.test(doc.copia) || rel.startsWith('..') || path.isAbsolute(rel)) return;
    const absolute=path.resolve(doc.copia);
    let local=path.parse(absolute).root;
    for(const segment of absolute.slice(local.length).split(path.sep)){
        local=path.join(local,segment);
        if(fs.lstatSync(local).isSymbolicLink()) return;
    }
    const sha=createHash('sha256').update(fs.readFileSync(doc.copia)).digest('hex');
    if(sha!==doc.sha256) return {note:'La copia cambió desde la lectura del cajetín. Queda pendiente.'};
    if(link){
        const target=link[4].replace(/\s/g,'').toUpperCase();
        const refs=Object.values(fields).filter(f=>/^N_PLANO_REF\d*$/i.test(f.campo) && /\d/.test(f.texto));
        const found=refs.filter(f=>{const id=f.texto.trim().toUpperCase();return id===target || (!target.includes('-') && id.endsWith('-'+target));});
        const source=fields.COD_ENTREGADO_POR_ANGLO?.texto+' rev. '+fields.REVISION?.texto;
        const evidence=(found.length?found:refs).map(f=>f.campo+' ['+f.entidad+']: '+f.texto);
        const note=[source,found.length?'Referencia confirmada.':'Sin coincidencia para '+target+' en las referencias catalogadas de este cajetín.',...evidence,'Copia local: '+doc.copia].join('\n');
        return {state:found.length?'confirmado en cajetín':'requiere revisión',note,sha};
    }
    const phrase=claim[3].replace(/^["“]|[.!]$|["”]$/g,'').replace(/["”]$/,'').trim();
    const field=fields.CONTENIDO;
    if(!field) return;
    const tokens=s=>norm(s).match(/[\p{L}\p{N}]+/gu)?.join(' ')||'';
    if(!tokens(phrase)) return;
    const agrees=(' '+tokens(field.texto)+' ').includes(' '+tokens(phrase)+' ');
    const note=(agrees?'Texto confirmado':'Texto sin coincidencia')+' en CONTENIDO ['+field.entidad+']: '+field.texto+'\nCopia local: '+doc.copia;
    return {state:agrees?'confirmado en cajetín':'requiere revisión',note,sha};
};
