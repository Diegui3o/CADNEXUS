const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = 'C:/IA-CAD';
const sources = [
  ['TRZ-J-5001_AB_ANTIGUO','comparacion-06e05cc9/ANTIGUO'],
  ['TRZ-J-5001_AB_ACTUALIZADO','comparacion-06e05cc9/ACTUALIZADO'],
  ['TRZ-J-2001_AB','referencias-actuales/TRZ-J-2001_AB'],
  ['160-25327-SE031','referencias-actuales/160-25327-SE031']
];
const tags = Object.create(null);
const docs = [];
const changes = [];
let old = new Map();
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
for (const [doc, snapshot] of sources) {
  const base = path.join(root,'work',snapshot);
  const digest = hash(base+'.dwg');
  if (digest !== hash(path.join(root,'PROEYCTOS',doc+'.dwg'))) throw Error('Actualizar copia DXF: '+doc);
  docs.push({archivo:doc+'.dwg',sha256:digest});
  const rows = fs.readFileSync(base+'.dxf','utf8').split(/\r?\n/);
  let rec = {}, parts = [], section = '';
  function finish() {
    if (rec[0]==='SECTION') section=rec[2];
    if (rec[0]==='ENDSEC') section='';
    if (!['ENTITIES','BLOCKS'].includes(section) || !['TEXT','MTEXT','ATTRIB'].includes(rec[0])) return;
    const text = parts.join('').replace(/\\[CHFWTAQ][^;{}]*;/gi,'').replace(/\\P/g,' ').replace(/[{}]/g,'').trim();
    const item={archivo:doc,id:rec[5],capa:rec[8],texto:text};
    const keys = new Set(text.toUpperCase().match(/\b[A-Z0-9]+(?:-[A-Z0-9]+)+\b/g)||[]);
    for (const key of keys) (tags[key] ||= []).push(item);
    if (doc.endsWith('_ANTIGUO')) old.set(rec[5],item);
    if (doc.endsWith('_ACTUALIZADO') && old.has(rec[5]) && old.get(rec[5]).texto !== text)
      changes.push({id:rec[5],antes:old.get(rec[5]).texto,despues:text});
  }
  for(let i=0;i+1<rows.length;i+=2){
    const code=rows[i].trim();
    if(code==='0'){finish();rec={};parts=[];}
    rec[code]=rows[i+1];
    if(code==='1'||code==='3') parts.push(rows[i+1]);
  }
}
fs.writeFileSync(path.join(root,'PROEYCTOS','Indice-textos-CAD.json'),JSON.stringify({docs,tags,changes}));
console.log(docs.length+' DWG; '+Object.keys(tags).length+' claves; '+changes.length+' cambios de texto en entidades compartidas.');
console.log(changes.filter(c=>c.despues.includes('SE031-AIM2-006-IDC1')).slice(0,3));
