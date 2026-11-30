const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const root=__dirname;
const db=new DatabaseSync(path.join(root,'work','busqueda-solo-local.sqlite'));
db.exec("PRAGMA busy_timeout=5000; CREATE VIRTUAL TABLE IF NOT EXISTS planos USING fts5(ruta UNINDEXED, nombre, carpeta, datos, tokenize='unicode61 remove_diacritics 2'); CREATE TABLE IF NOT EXISTS fuentes(ruta TEXT PRIMARY KEY, fecha INTEGER)");
const {roots,local,requestFile}=require('./solo-local.cjs');
const warnings=[];
const insert=db.prepare('INSERT INTO planos VALUES(?,?,?,?)');
for(const source of roots){
 const last=db.prepare('SELECT fecha FROM fuentes WHERE ruta=?').get(source);
 if(last && Date.now()-last.fecha<300000)continue;
 const stack=[source], rows=[];
 try{
 local(source);
 while(stack.length){
 const dir=stack.pop(), files=fs.readdirSync(dir,{withFileTypes:true});
 let meta=new Map();
 if(dir===path.join(root,'PROEYCTOS','Ejemplo-02')){
 const items=JSON.parse(fs.readFileSync(path.join(dir,'Inventario-cajetines.json'),'utf8')).planos;
 meta=new Map(items.map(p=>[p.archivo,p.cajetines.flatMap(c=>Object.values(c.datos).map(d=>d?.valor||'')).join(' ')]));
 }
 for(const f of files){
 const full=path.join(dir,f.name);
 if(f.isSymbolicLink()) continue;
 if(f.isDirectory()&&!f.isSymbolicLink()) stack.push(full);
 else if(/\.dwg$/i.test(f.name)){
 const name=f.name+' '+f.name.replace(/([a-z])([0-9])/ig,'$1$2 $2');
 rows.push([full,name,path.relative(source,dir)+' '+path.basename(source),meta.get(f.name)||'']);
 }
 }
 }
 db.exec('BEGIN IMMEDIATE');
 try{
 db.prepare('DELETE FROM planos WHERE substr(ruta,1,?)=?').run(source.length+1,source+path.sep);
 for(const row of rows)insert.run(...row);
 db.prepare('INSERT OR REPLACE INTO fuentes VALUES(?,?)').run(source,Date.now());db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e}
 }catch(e){warnings.push(source+' ('+(e.code||e.message)+')')}
}
const stop=new Set('busca buscar buscame encuentra encontrar muestra muestrame proyecto proyectos rpoeycto plano planos archivo archivos del los las por para una uno con que donde puedes quiero favor sobre hay algun cual era necesito dame tiene tienen cables referencias normas cajetin revision llegan ver'.split(' '));
const words=(process.argv.slice(2).join(' ').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().match(/[a-z0-9]+/g)||[]).filter(w=>w.length>1&&!stop.has(w)&&!['de','en','el','la','me','al','se','un','lo'].includes(w));
const expr=[...new Set(words)].map(w=>'"'+w+'"'+(/^[a-z]{4,}$/.test(w)?'*':'')).join(' AND ');
const hits=expr?db.prepare('SELECT ruta FROM planos WHERE planos MATCH ? ORDER BY bm25(planos,0,5,2,3),ruta LIMIT 21').all(expr):[];
console.log(JSON.stringify({hits:[...new Set(hits.map(r=>r.ruta))],warnings: hits.length?warnings:[...warnings,requestFile(process.argv.slice(2).join(' '))]}));
