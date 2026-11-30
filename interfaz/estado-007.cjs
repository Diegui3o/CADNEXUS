const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {local}=require('../solo-local.cjs');
const base=path.join(require('node:os').homedir(),'Documents','IA-CAD','Copias-locales','D');
const labels={'9792EF':'007-IDC1','9792EE':'007-IDC2'};

module.exports=async function status(q,channel){
    const requested=q.match(/\b[0-9a-f]{8}\b/i)?.[0].toUpperCase();
    const entries=await fs.readdir(local(base),{withFileTypes:true});
    const candidates=[];
    for(const entry of entries){
        const id=entry.name.match(/^Trabajo-TRZ007-([0-9A-F]{8})$/)?.[1];
        if(!id || !entry.isDirectory() || entry.isSymbolicLink() || requested && requested!==id) continue;
        const dir=path.join(base,entry.name);
        try{
            const proof=JSON.parse(await fs.readFile(local(path.join(dir,'verificacion.json')),'utf8'));
            const file=path.join(dir,'TRZ-J-2001_AB_ACTUALIZADO_lc.dwg');
            if(proof.propuesta!==id || proof.archivo!==file || !Object.entries(labels).every(([h,s])=>proof.entidades?.[h]===s)) continue;
            const hash=crypto.createHash('sha256').update(await fs.readFile(local(file))).digest('hex');
            candidates.push({id,file,valid:hash===proof.sha256});
        }catch(e){if(e.code!=='ENOENT') throw e;}
    }
    if(!candidates.length) return 'Sin comprobante local para esta selección del módulo 007.';
    if(candidates.length>1) return 'Indica el código de propuesta: '+candidates.map(c=>c.id).join(', ')+'.';
    const {id,file,valid}=candidates[0];
    if(!valid) return 'La copia de '+id+' cambió desde la verificación. Hace falta releerla.';
    const rows=Object.entries(labels).filter(([,s])=>!channel || s==='007-'+channel);
    return ['2001, copia _lc verificada ('+id+'):',
        ...rows.map(([h,s])=>'SE031-AIM2-'+s+' ['+h+']'),file].join('\n');
};
