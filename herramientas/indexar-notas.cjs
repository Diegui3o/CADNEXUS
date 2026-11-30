const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.resolve(__dirname, '..');
const project = path.join(root,'PROEYCTOS');
const docs = JSON.parse(fs.readFileSync(path.join(project,'Indice-textos-CAD.json'),'utf8').replace(/^\uFEFF/, '')).docs;
const index = [];
for (const doc of docs) {
  const name = path.basename(doc.archivo,'.dwg');
  const revision = name.match(/^TRZ-J-5001_AB_(ANTIGUO|ACTUALIZADO)$/);
  const base = path.join(root,'work',revision?'comparacion-06e05cc9':'referencias-actuales',revision?revision[1]:name);
  for (const file of [base+'.dwg',path.join(project,doc.archivo)]) {
    if (crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== doc.sha256.toLowerCase()) throw Error('Reexportar '+file);
  }
  const lines = fs.readFileSync(base+'.dxf','utf8').split(/\r?\n/);
  let entity = {}, parts = [];
  const notas = [];
  function finish() {
    if (!['MTEXT','TEXT','ATTRIB'].includes(entity[0])) return;
    const text = parts.join('').replace(/\\[CHFWTAQ][^;{}]*;/gi,'').replace(/\\P/g,' ').replace(/[{}]/g,'');
    const mentions = [...new Set([...text.matchAll(/\bNFPA\s*[- ]?\s*(\d+[A-Z]?)/gi)].map(m=>'NFPA '+m[1]))];
    if (mentions.length) notas.push({id:entity[5],capa:entity[8],texto:text,normas:mentions});
  }
  for(let i=0;i+1<lines.length;i+=2){
    const code=lines[i].trim();
    if(code==='0'){finish(); entity={};parts=[];}
    entity[code]=lines[i+1];
    if(code==='1'||code==='3')parts.push(lines[i+1]);
  }
  index.push({...doc,notas});
}
fs.writeFileSync(path.join(project,'Notas-NFPA.json'),JSON.stringify(index,null,2));
