const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {setTimeout: delay} = require('node:timers/promises');
const consult = require('./consultas-cad.cjs');

function findings(report) {
    let layout;
    const hits = [];
    for (const line of report.replace(/\r/g,'').split('\n')) {
        const header = line.match(/^(.+): \d+ trazos analizados, \d+ separaciones candidatas\.$/);
        if (header) layout = header[1];
        const pair = line.match(/^\[([0-9A-F]+)\] \(([-\d.]+), ([-\d.]+)\) a \[([0-9A-F]+)\] \(([-\d.]+), ([-\d.]+)\) \| distancia ([0-9.e+-]+)$/i);
        if (layout && pair) hits.push({layout,a:pair[1],b:pair[4],x:(+pair[2]+ +pair[5])/2,y:(+pair[3]+ +pair[6])/2,d:+pair[7]});
    }
    return hits;
}
const literal = s => "(vl-list->string '("+Array.from(s,c=>c.codePointAt(0)).join(' ')+"))";

module.exports = async function showGap(question,report,acad) {
    const q = question.normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase();
    const fusion = /^(?:une(?:los)?|fusiona(?:los)?)(?: los (?:dos )?tramos)? en una sola (?:poli)?linea[.!?]*$/.test(q);
    const repair = fusion ? [q] : /^(?:corrige|arregla|soluciona)\s+(?:(?:ese|el|la)\s+)?(?:hueco|separacion)(?:\s+(\d+))?[.!?]*$/.exec(q);
    const command = q.match(/^(?:muestra(?:me)?|ubica(?:me)?|ver|acerca(?:me)?)\s+(?:(?:ese|el|la)\s+)?(?:hueco|separacion)(?:\s+(\d+))?(?:\s+en autocad(?: lt)?)?[.!?]*$/);
    if (!command && !repair) return;
    const header = report.replace(/\r/g,'').split('\n')[0].split(' | ');
    if (header.length!==3 || !header[2].startsWith('tolerancia ')) return 'Consulta primero las separaciones en una copia _lc y luego pide ver el hueco.';
    const [file,layer] = header;
    if (!path.isAbsolute(file) || !file.toLowerCase().endsWith('_lc.dwg')) return 'Para mostrarlo en AutoCAD, consulta las separaciones en una copia de trabajo _lc.';
    const hits = findings(report);
    if (!hits.length) return 'En ese informe no hay separaciones que mostrar.';
    const hit = hits[Number((repair||command)[1] || (hits.length===1?1:0))-1];
    if (!hit) return report+'\n\nIndica el número en orden de aparición, por ejemplo «muéstrame el hueco 2».';
    const tolerance = header[2].split(' ')[1];
    if (repair) {
        if (!Number.isFinite(Number(tolerance)) || Number(tolerance)<=0) return 'Repite la consulta de separaciones.';
        const config = JSON.parse((await fs.readFile(path.join(__dirname,'mcp-cherry.json'),'utf8')).replace(/^\uFEFF/,''));
        const execute = require('node:util').promisify(require('node:child_process').execFile);
        const {stdout} = await execute(config.mcpServers['IA-CAD'].command,
            ['-B',path.join(__dirname,'corregir-hueco.py'),file,hit.layout,layer,hit.a,hit.b,tolerance,...(fusion?['--unir']:[])],
            {timeout:160000,windowsHide:true,encoding:'utf8'});
        return stdout.trim();
    }
    const fresh = await consult('Revisa separaciones en "'+file+'" capa "'+layer+'" tolerancia '+tolerance);
    if (!fresh || !findings(fresh).some(h=>JSON.stringify(h)===JSON.stringify(hit))) return 'El hallazgo cambió. Actualiza la consulta de separaciones.';
    const temp = await fs.mkdtemp(path.join(os.tmpdir(),'iacad-vista-'));
    const script = path.join(temp,'vista.scr'), receipt = path.join(temp,'vista.txt');
    const height = Math.max(hit.d*10,0.00001);
    const model = hit.layout.toLowerCase()==='model';
    const actions = [
        '(setvar "CTAB" '+literal(hit.layout)+')',
        ...(model?[]:['(if (> (getvar "CVPORT") 1) (command "_.PSPACE"))']),
        '(setq iaP (list '+hit.x+' '+hit.y+' 0.0))',
        '(command "_.ZOOM" "_C" "_non" (trans iaP 0 1) '+height+')',
        '(setq iaC (trans (getvar "VIEWCTR") 1 0))',
        '(if (and (= (getvar "CTAB") '+literal(hit.layout)+') (< (distance (list (car iaC) (cadr iaC)) (list (car iaP) (cadr iaP))) '+height*0.1+') (< (getvar "VIEWSIZE") '+height*2+')) (progn (setq iaF (open '+literal(receipt.replace(/\\/g,'/'))+' "w")) (write-line "OK" iaF) (close iaF)))'
    ];
    const guard = '(= (strcase (vl-string-translate "\\\\" "/" (strcat (getvar "DWGPREFIX") (getvar "DWGNAME")))) (strcase '+literal(file.replace(/\\/g,'/'))+'))';
    await fs.writeFile(script,'(if '+guard+' (progn '+actions.join(' ')+'))\r\n','ascii');
    const child=spawn(acad,[file,'/b',script],{detached:true,stdio:'ignore'});
    await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
    child.unref();
    for (let i=0;i<90;i++) {
        await delay(500);
        if ((await fs.readFile(receipt,'utf8').catch(()=> '')).trim()==='OK') {
            return 'Vista verificada en AutoCAD LT: '+hit.layout+' | centro ('+hit.x.toFixed(6)+', '+hit.y.toFixed(6)+') | entidades '+hit.a+' y '+hit.b+' | distancia '+hit.d+'.';
        }
    }
    return 'Envié la vista a AutoCAD LT, pero todavía no pude verificar el zoom. Presentación '+hit.layout+', centro ('+hit.x+', '+hit.y+').';
};
