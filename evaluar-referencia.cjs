const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {spawnSync} = require('child_process');
const root = __dirname;
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const suiteFile = path.join(root,'referencia-chat-v1.json');
const suite = JSON.parse(fs.readFileSync(suiteFile,'utf8').replace(/^\uFEFF/,''));
const out = path.join(root,'outputs','evaluaciones');
fs.mkdirSync(out,{recursive:true});
for(const [file, expected] of Object.entries(suite.firmas)){
 if(hash(path.join(root,file))!==expected) throw Error('Referencia modificada: '+file);
}
const suiteHash = hash(suiteFile);
const anteriores = fs.readdirSync(out).filter(x=>/^referencia-chat-v1-.*\.json$/.test(x)).sort().reverse();
const anterior = anteriores.map(x=>JSON.parse(fs.readFileSync(path.join(out,x),'utf8'))).find(x=>x.suiteHash===suiteHash);
const resultados=[];
for(const caso of suite.casos){
 const inicio=Date.now();
 const p=spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','RemoteSigned','-Command',"[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); & .\\chat-cad.ps1 -Prueba $env:IACAD_PREGUNTA"],{cwd:root,env:{...process.env,IACAD_PREGUNTA:caso.pregunta},encoding:'utf8',timeout:135000});
 const ms=Date.now()-inicio;
 const salida=(p.stdout||'').split('Qwen> ').slice(1).join('Qwen> ').trim();
 const falta=caso.exige.filter(x=>!new RegExp(x,'iu').test(salida));
 const contradice=caso.prohibe.filter(x=>new RegExp(x,'iu').test(salida));
 const error=p.status!==0||!salida?p.error?.message||p.stderr||'Sin respuesta':null;
 const estado=error?'error':falta.length||contradice.length?'revisar':'pasa';
 resultados.push({id:caso.id,pregunta:caso.pregunta,estado,ms,falta,contradice,error,salida});
 console.log(estado,caso.id,ms+' ms');
}
const tiempos=resultados.filter(x=>!x.error).map(x=>x.ms).sort((a,b)=>a-b);
const cambios=resultados.flatMap(r=>{const a=anterior?.resultados.find(x=>x.id===r.id);return a&&a.estado!==r.estado?[{id:r.id,antes:a.estado,ahora:r.estado}]:[]});
const fecha=new Date().toISOString();
const informe={fecha,suiteHash,firmas:suite.firmas,chatHash:hash(path.join(root,'chat-cad.ps1')),motorEnDiscoHash:hash(path.join(root,'outputs/probar-ia-local.ps1')),anterior:anterior?.fecha||null,cambios,resultados,p50ms:tiempos[Math.ceil(tiempos.length*.5)-1],p95ms:tiempos[Math.ceil(tiempos.length*.95)-1]};
const destino=path.join(out,'referencia-chat-v1-'+fecha.replace(/:/g,'-')+'.json');
fs.writeFileSync(destino,JSON.stringify(informe,null,2)); console.log(destino);
