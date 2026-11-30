const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {spawn,execFile}=require('node:child_process');
const execute=require('node:util').promisify(execFile);
const delay=require('node:timers/promises').setTimeout;
const literal=s=>"(vl-list->string '("+Array.from(s,c=>c.codePointAt(0)).join(' ')+'))';

module.exports=async function show(text,previous,question,acad,python){
    const action=text.normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase()
        .match(/^(?:muestra(?:melo|mela|me)|enseña(?:melo|mela)|ver)(?:\s+(?:el\s+)?(\d+))?(?: en autocad(?: lt)?)?[.!]?$/);
    if(!action) return;
    const header=previous.split(/\r?\n/,1)[0].match(/^(Ejemplo-02|Entrada-local) \| ([^\\/:|]+\.dwg) \| (\d+) coincidencias?$/i);
    if(!header) return;
    const query=require('./consulta-rotulos.cjs')(question.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').trim());
    if(!query) return 'Repite la búsqueda del rótulo antes de abrirlo.';
    const run={cwd:__dirname,encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4194304};
    const {stdout}=await execute(python,['-B',path.join(__dirname,'rotulos-locales.py'),JSON.stringify(query)],run);
    if(stdout.trim().replace(/\r\n/g,'\n')!==previous.trim().replace(/\r\n/g,'\n')) return 'Cambió el resultado. Repite la búsqueda.';
    const hits=[...previous.matchAll(/^([^\r\n|]+) \| (MTEXT|TEXT|ATTDEF|ATTRIB) \[([A-F0-9]+)\] \| ([^\r\n]+)/gm)];
    if(!hits.length) return 'No hay rótulos para mostrar.';
    const hit=hits[Number(action[1] || (hits.length===1?1:0))-1];
    if(!hit) return 'Repite la búsqueda con un TAG más preciso o escribe «muéstrame 2» justo después de la lista para elegir el segundo resultado.';
    const [,layout,type,id,value]=hit;
    const root=path.resolve(__dirname,'..');
    const folder=header[1]==='Ejemplo-02'?path.join(root,'PROEYCTOS','Ejemplo-02'):path.join(root,'Entrada-local');
    const copy=(await execute(process.execPath,[path.join(root,'copia-local.cjs'),path.join(folder,header[2])],run)).stdout.trim();
    const dir=await fs.mkdtemp(path.join(os.tmpdir(),'iacad-rotulo-'));
    const script=path.join(dir,'vista.scr'),receipt=path.join(dir,'vista.txt');
    const drawing=literal(copy.replace(/\\/g,'/'));
    const commands=[
        '(setvar "CTAB" '+literal(layout)+')',
        ...(layout.toLowerCase()==='model'?[]:['(if (> (getvar "CVPORT") 1) (command "_.PSPACE"))']),
        '(setq iaD (entget (handent "'+id+'")))',
        '(if (and (= "'+type+'" (cdr (assoc 0 iaD))) (= (getvar "CTAB") '+literal(layout)+') (= (getvar "CTAB") (cdr (assoc 410 iaD)))) (progn '+
        '(setq iaP (trans (cdr (assoc 10 iaD)) (handent "'+id+'") 0) iaH (* (cdr (assoc 40 iaD)) '+Math.max(10,Math.min(160,value.length*2))+')) '+
        '(command "_.ZOOM" "_C" "_non" (trans iaP 0 1) iaH) '+
        '(setq iaC (trans (getvar "VIEWCTR") 1 0)) '+
        '(if (and (< (distance (list (car iaC) (cadr iaC)) (list (car iaP) (cadr iaP))) (* iaH 0.05)) (< (abs (- (getvar "VIEWSIZE") iaH)) (* iaH 0.10))) (progn '+
        '(redraw (handent "'+id+'") 3) (setq iaF (open '+literal(receipt.replace(/\\/g,'/'))+' "w")) '+
        '(write-line (strcat (rtos (car iaC) 2 4) ", " (rtos (cadr iaC) 2 4) " | altura " (rtos (getvar "VIEWSIZE") 2 4)) iaF) (close iaF)))))'
    ];
    const guard='(= (strcase (vl-string-translate "\\\\" "/" (strcat (getvar "DWGPREFIX") (getvar "DWGNAME")))) (strcase '+drawing+'))';
    await fs.writeFile(script,'(if '+guard+' (progn '+commands.join(' ')+'))\r\n','ascii');
    const child=spawn(acad,[copy,'/b',script],{detached:true,stdio:'ignore'});
    await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
    child.unref();
    for(let i=0;i<120;i++){
        await delay(500);
        const coords=(await fs.readFile(receipt,'ascii').catch(()=> '')).trim();
        if(coords) return 'Vista verificada en AutoCAD LT: '+value+' ['+id+']\nPestaña: '+layout+'\nCentro: '+coords+'\nCopia: '+copy;
    }
    return 'Copia enviada a AutoCAD LT. Falta confirmar la pestaña o el zoom: '+copy;
};
