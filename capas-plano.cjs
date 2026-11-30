const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const base = __dirname;
const code = process.argv[2].toUpperCase();
const folder = path.join(base,'work','ejemplo02-lectura');
const selected = process.argv[3]?.startsWith('--') ? '' : process.argv[3];
const matches = fs.readdirSync(folder).filter(name => name.toLowerCase().endsWith('.dxf') && name.toUpperCase().split(/[-_.]/).includes(code));
const source = path.join(base,'PROEYCTOS','Ejemplo-02');
const choices = selected ? matches.filter(name => path.join(source,name.slice(0,-4)+'.dwg').toLowerCase() === path.resolve(selected).toLowerCase()) : matches;
if (choices.length !== 1) {
 console.log(choices.length ? 'Elige primero una revision en el buscador: '+choices.join(', ') : 'Sin DXF de referencia para ese plano en Ejemplo-02.'); process.exit(0);
}
const file = choices[0], dwg = file.slice(0,-4)+'.dwg';
function digest(f){return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');}
if(digest(path.join(source,dwg))!==digest(path.join(folder,dwg))){console.log('El plano ha cambiado. Actualiza su DXF.');process.exit(0);}
const lines=fs.readFileSync(path.join(folder,file),'utf8').split(/\r?\n/);
const handle=process.argv.find(a=>a.startsWith('--trazo='))?.slice(8);
const tag=process.argv.find(a=>a.startsWith('--tag='))?.slice(6).toUpperCase();
if(handle||tag){
 const objects=[], blocks=new Map(); let def;
 let section='', e={};
 for(let i=0;i+1<lines.length;i+=2){
  const k=lines[i].trim(), v=lines[i+1].trim();
  if(k==='0'){
   if(e.type==='SECTION') section=e[2];
   else if(e.type==='ENDSEC') section='';
   else if(section==='ENTITIES') objects.push(e);
   else if(section==='BLOCKS'){
    if(e.type==='BLOCK'){def={x:+e[10],y:+e[20],items:[]};blocks.set(e[2],def);}
    else if(e.type==='ENDBLK')def=null;
    else if(def && e[60]!=='1' && ['LINE','LWPOLYLINE'].includes(e.type) && !e.curved)def.items.push(e);
   }
   e={type:v,x:[],y:[]};
  }else{
   e[k]=v;
   if(k==='10') e.x.push(+v);
   if(k==='20') e.y.push(+v);
   if(k==='42' && +v) e.curved=true;
  }
 }
 function blockContacts(x,y,inserts){
  const hits=[];
  for(const ins of inserts){
   const def=blocks.get(ins[2]);
   if(!def || +(ins[210]||0)||+(ins[220]||0)||+(ins[230]||1)!==1)continue;
   const angle=Number(ins[50]||0)*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
   for(const seg of def.items){
    const pts=seg.x.map((v,i)=>[v,seg.y[i]]);
    if(seg.type==='LINE')pts.push([+seg[11],+seg[21]]);
    else if(+seg[70]&1)pts.push(pts[0]);
    const world=pts.map(([u,v])=>{
     u=(u-def.x)*Number(ins[41]||1);v=(v-def.y)*Number(ins[42]||1);
     return [+ins[10]+u*cos-v*sin,+ins[20]+u*sin+v*cos];
    });
    for(let i=1;i<world.length;i++){
     const [a,b]=world[i-1],dx=world[i][0]-a,dy=world[i][1]-b;
     const t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy)||0));
     if(Math.hypot(x-a-t*dx,y-b-t*dy)>1e-7)continue;
     const attrs=[];
     for(let k=objects.indexOf(ins)+1; objects[k]?.type==='ATTRIB';k++){
      const a=objects[k];attrs.push(a[2]+'='+a[1]);
     }
     hits.push('bloque '+ins[2]+' ['+ins[5]+'], elemento ['+seg[5]+'] capa '+seg[8]+(attrs.length?', atributos: '+attrs.join(', '):''));
     break;
    }
   }
  }
  if(tag)return hits;
  return hits.length?' Contacto geometrico con '+hits.join(' | ')+'.':' Sin contacto con segmentos rectos de bloques inspeccionados.';
 }
 if(tag){
  console.log(dwg+' | equipo '+tag);
  const targets=objects.filter((ins,i)=>{
   if(ins.type!=='INSERT'||ins[60]==='1')return false;
   for(let k=i+1;objects[k]?.type==='ATTRIB';k++){
    const a=objects[k];
    if(a[2]?.toUpperCase()==='TAG' && a[1]?.trim().toUpperCase()===tag)return true;
   }
   return false;
  });
  if(!targets.length){console.log('Sin bloque con ese atributo TAG en este plano.');process.exit(0);}
  let count=0;
  for(const w of objects){
   if(!['LINE','LWPOLYLINE'].includes(w.type)||!/^FD-WIRE-/i.test(w[8])||w[60]==='1'||(+w[70]&1))continue;
   const pair=[[w.x[0],w.y[0]],w.type==='LINE'?[+w[11],+w[21]]:[w.x.at(-1),w.y.at(-1)]];
   for(const [i,[x,y]] of pair.entries()){
    const hits=blockContacts(x,y,targets.filter(t=>t[330]===w[330]));
    if(hits.length){count++;console.log(w[5]+' '+w[8]+' ('+(i?'fin':'inicio')+'): '+hits.join(' | '));}
   }
  }
  console.log(count+' extremos con contacto geometrico en segmentos rectos del bloque.');process.exit(0);
 }
 const c=objects.find(e=>e[5]===handle.toUpperCase());
 console.log(dwg+' | trazo '+handle);
 if(!c || !['LINE','LWPOLYLINE'].includes(c.type)||!/^FD-WIRE-/i.test(c[8])){
  console.log('Sin cable compatible con ese identificador.');process.exit(0);
 }
 const peers=objects.filter(e=>e[330]===c[330] && e[60]!=='1');
 const boxes=peers.filter(e=>e.type==='LWPOLYLINE' && (+e[70]&1) && !e.curved && e.x.length===4 && e.x.every((x,i)=>Math.min(Math.abs(x-e.x[(i+1)%4]),Math.abs(e.y[i]-e.y[(i+1)%4]))<1e-8));
 const texts=peers.filter(e=>e.type==='TEXT');
 console.log('Capa '+c[8]);
 const ends=[[c.x[0],c.y[0]],c.type==='LINE'?[+c[11],+c[21]]:[c.x.at(-1),c.y.at(-1)]];
 for(const [i,[x,y]] of ends.entries()){
  const vertices=c.x.map((v,k)=>[v,c.y[k]]);
  if(c.type==='LINE') vertices.push(ends[1]);
  const other=i?vertices.at(-2):vertices[1];
  const length=Math.hypot(x-other[0],y-other[1]);
  const dx=(x-other[0])/length,dy=(y-other[1])/length;
  const contacts=[], descriptions=[], gaps=[];
  for(const b of boxes){
   const left=Math.min(...b.x),right=Math.max(...b.x),low=Math.min(...b.y),high=Math.max(...b.y);
   const size=Math.min(right-left,high-low), eps=size*1e-8;
   if(size<=0)continue;
   for(const [side,offset,velocity,parallel,start,end,along] of [
    ['superior',high-y,dy,x,left,right,dx],['inferior',low-y,dy,x,left,right,dx],
    ['izquierdo',left-x,dx,y,low,high,dy],['derecho',right-x,dx,y,low,high,dy]]){
    if(Math.abs(offset)<=eps && parallel>=start-eps && parallel<=end+eps){
     descriptions.push(side+' ['+b[5]+']'); if(side==='superior')contacts.push(b);
    }else if(length && !c.curved && Math.abs(velocity)>1e-10){
     const gap=offset/velocity, at=parallel+gap*along;
     const outside=side==='superior'?y>high:side==='inferior'?y<low:side==='izquierdo'?x<left:x>right;
     if(outside && gap>eps && gap<=size*.1 && at>=start && at<=end)gaps.push(side+' ['+b[5]+'] hueco '+gap.toPrecision(3));
    }
   }
  }
  console.log((i?'Fin':'Inicio')+' ('+x.toFixed(4)+', '+y.toFixed(4)+'): '+(descriptions.length?'contacto geometrico: '+descriptions.join(', '):gaps.length?'posible contacto: '+gaps.join(', '):'sin contacto rectangular identificado.'));
  const adjacent=peers.filter(w=>w!==c && w[8]===c[8] && ['LINE','LWPOLYLINE'].includes(w.type) && !(+w[70]&1)).filter(w=>{
   const endpoints=[[w.x[0],w.y[0]],w.type==='LINE'?[+w[11],+w[21]]:[w.x.at(-1),w.y.at(-1)]];
   return endpoints.some(([a,b])=>Math.hypot(a-x,b-y)<1e-7);
  });
  if(adjacent.length)console.log('Extremo compartido en la misma capa: '+adjacent.map(w=>'['+w[5]+']').join(', '));
  if(!contacts.length)continue;
  const w=Math.max(...contacts.map(b=>Math.max(...b.x)-Math.min(...b.x)));
  const column=texts.filter(t=>Math.abs(t.x[0]-x)<w/2 && t.y[0]<y && y-t.y[0]<4*w);
  const nums=column.filter(t=>/^\d{1,3}$/.test(t[1])), signs=column.filter(t=>/^[+-]$/.test(t[1]));
  if(nums.length===1 && signs.length===1){
   const group=texts.filter(t=>/^(SLC|IDC|NAC)[ _-](IN|OUT)$/i.test(t[1])&&Math.abs(t.x[0]-x)<2*w&&Math.abs(t.y[0]-y)<5*w);
   console.log('Borne probable por alineacion: '+nums[0][1]+' / '+signs[0][1]+' (textos '+nums[0][5]+', '+signs[0][5]+').'+(group.length===1?' Rotulo cercano: '+group[0][1]+' ['+group[0][5]+'].':''));
  }else console.log('Borne pendiente: rotulos insuficientes o ambiguos.');
 }
 // Index only open cable ends in the same owner and layer. Interior crossings do not join.
 const wires=peers.filter(w=>w[8]===c[8] && ['LINE','LWPOLYLINE'].includes(w.type) && !(+w[70]&1));
 const eps=1e-7, grid=new Map(), points=new Map();
 function cell(x,y){return Math.floor(x/eps)+','+Math.floor(y/eps);}
 for(const w of wires){
  const pair=[[w.x[0],w.y[0]],w.type==='LINE'?[+w[11],+w[21]]:[w.x.at(-1),w.y.at(-1)]];
  points.set(w[5],pair);
  pair.forEach(([x,y],end)=>{
   const key=cell(x,y);
   if(!grid.has(key))grid.set(key,[]);
   grid.get(key).push({id:w[5],end,x,y});
  });
 }
 function follow(start){
  const seen=new Set([c[5]]), route=[c[5]];
  let id=c[5],end=start;
  while(points.has(id)){
   const [x,y]=points.get(id)[end], nearby=[];
   for(const ax of [-1,0,1])for(const ay of [-1,0,1]){
    const key=(Math.floor(x/eps)+ax)+','+(Math.floor(y/eps)+ay);
    for(const n of grid.get(key)||[]){
     if(n.id!==id && Math.hypot(n.x-x,n.y-y)<eps) nearby.push(n);
    }
   }
   const position=' en ('+x.toFixed(4)+', '+y.toFixed(4)+')';
   if(!nearby.length)return route.join(' -> ')+position+'; sin otro extremo coincidente en esta capa.'+blockContacts(x,y,peers.filter(e=>e.type==='INSERT'));
   if(nearby.length>1)return route.join(' -> ')+position+'; varias continuaciones: '+nearby.map(n=>n.id).join(', ')+'.';
   const next=nearby[0];route.push(next.id);
   if(seen.has(next.id))return route.join(' -> ')+'; circuito cerrado por geometria.';
   seen.add(next.id);id=next.id;end=1-next.end;
  }
  return 'Trazo sin extremos abiertos.';
 }
 console.log('Recorrido por inicio: '+follow(0));
 console.log('Recorrido por fin: '+follow(1));
 process.exit(0);
}
const layers=new Map(), counts=new Map();
let section='', entity={};
function finish(){
 if(entity.type==='SECTION')section=entity[2];
 else if(entity.type==='ENDSEC')section='';
 else if(section==='TABLES' && entity.type==='LAYER')layers.set(entity[2],entity);
 else if(section==='ENTITIES' && entity[8])counts.set(entity[8],(counts.get(entity[8])||0)+1);
}
for(let i=0;i+1<lines.length;i+=2){
 const key=lines[i].trim(), value=lines[i+1].trim();
 if(key==='0'){finish();entity={type:value};}else entity[key]=value;
}
console.log(dwg+' | '+layers.size+' capas. Conteo de entidades directas:');
for(const [name,e] of layers)console.log(name+' | '+(counts.get(name)||0)+' | '+e[6]+' | '+(e[420]?'RGB '+Number(e[420]).toString(16).padStart(6,'0'):'color ACI '+Math.abs(Number(e[62])))+(Number(e[62])<0?' | apagada':'')+(e[290]==='0'?' | no imprime':''));
