const fs=require('node:fs');
const path=require('node:path');
const inbox='C:\\IA-CAD\\Entrada-local';
const projects='C:\\IA-CAD\\PROEYCTOS';
const copies=path.join(require('node:os').homedir(),'Documents','IA-CAD','Copias-locales');
const roots=[inbox,projects,copies,'D:\\TEMPORAL\\VER_DCS'];
function requestFile(query=''){
    const code=query.match(/\b(?:[a-z]{2}[\s-]?\d{4}|[a-z0-9_.-]+\.dwg)\b/i)?.[0];
    return 'Para trabajar con '+(code||'ese plano')+', copia manualmente el DWG a '+inbox+' e indícame el nombre del archivo.';
}
function local(file,allowed=roots){
    if(!/^[a-z]:[\\/]/i.test(file) || /[:]/.test(file.slice(2))) throw Error(requestFile(file));
    const absolute=path.resolve(file);
    if(!allowed.some(r=>{const rel=path.relative(r,absolute);return !rel || (!rel.startsWith('..')&&!path.isAbsolute(rel));})) throw Error(requestFile(file));
    let current=path.parse(absolute).root;
    for(const part of absolute.slice(current.length).split(path.sep)){
        current=path.join(current,part);
        if(fs.lstatSync(current).isSymbolicLink()) throw Error(requestFile(file));
    }
    return absolute;
}
module.exports={roots,inbox,local,requestFile};
if(require.main===module){
    try {local(process.argv[2]||'');} catch {process.exitCode=1;}
}
