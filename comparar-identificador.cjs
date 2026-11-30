const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const folder = path.join(__dirname,'PROEYCTOS','Ejemplo-02');
const question = process.argv.slice(2).join(' ').normalize('NFD').replace(/\p{M}/gu,'').toUpperCase();
function review(reason){return {accion:'revisar',valor:'',evidencia:reason};}
function compare(){
 if(/INDEPENDIENTES|SE DESCONOCE|SIN CA[RJ]|NO HAY CARATULA|DISTINTOS PLANOS/.test(question))return review('Falta confirmar que los textos correspondan al mismo plano.');
 const catalog=JSON.parse(fs.readFileSync(path.join(folder,'Inventario-cajetines.json'),'utf8')).planos;
 const target=question.split(/TRANSCRI(?:PCI[ÓO]N|BI|TO)/)[0];
 const docs=catalog.filter(d=>{
  const basename=d.archivo.toUpperCase().replace(/\.DWG$/,'');
  return target.includes(basename) || basename.split(/[-_]/).some(w=>/^(IN|PD)\d{4}$/.test(w)&&new RegExp('\\b'+w+'\\b').test(target));
 });
 const exact=docs.filter(d=>target.includes(d.archivo.toUpperCase()));
 const matches=exact.length?exact:docs;
 if(matches.length!==1)return review('Indica el archivo y su revisión para identificar un cajetín único.');
 const d=matches[0];
 if(crypto.createHash('sha256').update(fs.readFileSync(path.join(folder,d.archivo))).digest('hex')!==d.sha256)return review('La versión del DWG cambió. Actualiza la lectura del cajetín.');
 const codes=d.cajetines.map(c=>c.datos?.codigo?.valor?.trim().toUpperCase());
 if(!codes[0]||codes.some(v=>v!==codes[0]))return review('Los cajetines carecen de un código único.');
 const code=codes[0],base=d.archivo.toUpperCase().replace(/\.DWG$/,'').replace(/_R(?:_?\d+|[A-Z]+)$/,'');
 if(base!==code)return review('El nombre del archivo y el cajetín discrepan.');
 const parts=question.split(/TRANSCRIPCION|TRANSCRIBI|TRANSCRITO/);
 const tokens=parts.length===2?parts[1].match(/[A-Z0-9]+(?:-[A-Z0-9]+)+|\b[A-Z]{2}\d{4}\b/g):null;
 if(tokens?.length!==1)return review('Indica una sola transcripción del código de este plano.');
 const value=tokens[0], expected=/^[A-Z]{2}\d{4}$/.test(value)?code.split('-').at(-1):code;
 const evidence=d.archivo+' | cajetín ['+d.cajetines[0].datos.codigo.entidad+']: '+code+' | transcripción: '+value;
 if(value===expected)return {accion:'conservar',valor:'',evidencia:evidence};
 const diff=[...value].map((c,i)=>c===expected[i]?-1:i).filter(i=>i>=0);
 if(value.length===expected.length && diff.length===2 && diff[1]===diff[0]+1 && /^[A-Z]{2}$/.test(value.slice(diff[0],diff[1]+1)) && value[diff[0]]===expected[diff[1]] && value[diff[1]]===expected[diff[0]])return {accion:'corregir',valor:code,evidencia:evidence};
 return review(evidence+'. Diferencia pendiente de revisión.');
}
try{console.log(JSON.stringify(compare()));}catch{console.log(JSON.stringify(review('No se pudo verificar el DWG o su inventario.')));}
