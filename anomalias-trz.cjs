const fs=require('fs'),path=require('path'),crypto=require('crypto');
const ref=JSON.parse(fs.readFileSync(path.join(__dirname,'fuente-anomalias-trz.json'),'utf8').replace(/^\uFEFF/,''));
const decision=process.argv.includes('--decision');
if(decision && process.argv.includes('--lc')){
 const lc=JSON.parse(fs.readFileSync(path.join(__dirname,'fuente-tag-lc.json'),'utf8').replace(/^\uFEFF/,''));
 ref.archivos=ref.archivos.map(f=>path.basename(f.original).includes('-2001_')?lc:f);
}
const docs=[];
for(const f of ref.archivos){
 for(const [file,expected] of [[f.original,f.hash],[f.dxf,f.exportHash]]){
  if(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==expected)throw Error('Fuente modificada. Actualizar la exportacion: '+file);
 }
 const lines=fs.readFileSync(f.dxf,'utf8').split(/\r?\n/),tags=[];
 let e={},section='';
 function finish(){
  if(e.t==='SECTION')section=e[2];else if(e.t==='ENDSEC')section='';
  else if(section==='ENTITIES'&&['ATTRIB','TEXT','MTEXT','ATTDEF'].includes(e.t)){
   const text=(e[1]||'').replace(/\\[CHFW][^;{}]*;/gi,'').replace(/[{}]/g,'');
   for(const m of text.matchAll(/\b(SE031)-([A-Z]+\d*)-(\d{3})(?:-(IDC\d+))?\b/g))tags.push({type:e.t,field:e[2],family:m[2],num:m[3],channel:m[4]||'',id:e[5],owner:e[330],x:+e[10],y:+e[20]});
  }
 }
 for(let i=0;i+1<lines.length;i+=2){const k=lines[i].trim(),v=lines[i+1].trim();if(k==='0'){finish();e={t:v}}else e[k]=v}
 docs.push({file:path.basename(f.original),tags});
}
function swapped(a,b){if(a===b||a.length!==b.length)return false;for(let i=0;i<a.length-1;i++)if(a.slice(0,i)+a[i+1]+a[i]+a.slice(i+2)===b)return true;return false}
if(decision){
 const num=process.argv.find(x=>/^\d{3}$/.test(x));
 const main=docs.find(d=>d.file.includes('-2001_')), others=docs.filter(d=>d!==main);
 const modules=main.tags.filter(t=>t.num===num&&!t.channel&&t.type==='ATTRIB'&&t.field?.toUpperCase()==='TAG');
 if(modules.length!==1){console.log('Revisar: no se identifica un atributo TAG unico para ese modulo.');process.exit(0);}
 const m=modules[0], label='SE031-'+m.family+'-'+num;
 console.log(main.file+': '+label+' ['+m.id+']');
 const evidence=others.filter(d=>d.tags.some(t=>t.num===num&&t.family===m.family&&!t.channel));
 for(const t of main.tags.filter(t=>t.num===num&&t.channel&&(t.family===m.family||swapped(t.family,m.family)))){
 const supported=evidence.some(d=>d.tags.some(v=>v.num===num&&v.family===t.family&&!v.channel));
 const action=t.family===m.family?'Conservar':evidence.length&&!supported?'Proponer':'Revisar';
 console.log(action+' ['+t.id+']: SE031-'+t.family+'-'+num+'-'+t.channel+(action==='Proponer'?' -> '+label+'-'+t.channel:''));
 }
 for(const d of evidence){
 const counts=new Map();
 for(const t of d.tags.filter(t=>t.num===num&&t.family===m.family&&t.channel)){
 const ids=counts.get(t.channel)||new Set();ids.add(t.id);counts.set(t.channel,ids);}
 console.log('Referencia: '+d.file);
 for(const [ch,ids] of counts)if(ids.size>1)console.log('Revisar '+ch+' repetido ['+[...ids].join(', ')+']. Sin propuesta de renumeracion.');
 }
 process.exit(0);
}
const alerts=[];
for(const doc of docs){
 const modules=doc.tags.filter(t=>!t.channel);
 for(const t of doc.tags.filter(t=>t.channel)){
 const m=modules.find(m=>m.num===t.num&&swapped(m.family,t.family));
 if(m)alerts.push({tipo:'posible transposicion',plano:doc.file,detalle:m.family+'-'+m.num+' ['+m.id+'] frente a '+t.family+'-'+t.num+'-'+t.channel+' ['+t.id+']'});
 }
 const groups=new Map();
 for(const t of doc.tags.filter(t=>t.channel)){const key=[t.family,t.num,t.channel,t.owner].join('/');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(t)}
 for(const list of groups.values()){
 const t=list[0],others=list.filter(o=>o.id!==t.id);if(!others.length)continue;
 const alternate=docs.find(d=>d!==doc&&d.tags.some(o=>o.num===t.num&&(o.family===t.family||swapped(o.family,t.family))&&o.channel&&o.channel!==t.channel));
 if(!alternate)continue;
 alerts.push({tipo:'rotulo repetido para revisar',plano:doc.file,detalle:t.family+'-'+t.num+'-'+t.channel+' ['+[...new Set(list.map(o=>o.id))].join(', ')+']; otra hoja contiene otro canal: '+alternate.file});
 }
}
console.log(JSON.stringify(alerts,null,2));
