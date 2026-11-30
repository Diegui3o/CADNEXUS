function terminalRows(num,index){
    const rows=[];
    for(const page of ['5001/1','5001/2']){
        const all=index[page].rows;
        for(const row of all){
            const m=row.text.match(/^(\d{3})\s+(IDC\d+|DO\d+)\s*:\s*(.+)$/i);
            if(!m || m[1]!==num) continue;
            const headers=all.filter(h=>h.space===row.space && h.text==='BORNERA' && h.y>row.y && h.x<row.x);
            if(headers.length!==1) continue;
            const pins=all.filter(p=>p.space===row.space && Math.abs(p.y-row.y)<0.01 && Math.abs(p.x-headers[0].x)<2 && p.x<row.x && /^\d+,\s*\d+$/.test(p.text));
            rows.push({page,channel:m[2].toUpperCase(),dest:m[3],row,pins});
        }
    }
    return rows;
}
function describe(m){
    return m.page+': '+m.row.text+' ['+m.row.id+']; '+(m.pins.length===1?'bornes '+m.pins[0].text+' ['+m.pins[0].id+']':'numeración ambigua o ausente')+'.';
}
module.exports=function trace(request,index){
    const num=request.num;
    let channel=request.channel;
    const rows=terminalRows(num,index);
    const channels=[...new Set(rows.map(r=>r.channel))];
    if(/^\d+$/.test(channel)){
        const same=channels.filter(c=>c.replace(/^\D+/,'')===channel);
        channel=same.length===1?same[0]:'';
    }
    if(!channels.length) return 'Módulo '+num+' sin filas identificadas en los listados locales de 5001.';
    if(!channel) return 'TRZ actualizado, módulo '+num+'. Elige un canal: '+channels.join(' o ')+'.';
    const matches=rows.filter(r=>r.channel===channel);
    if(!matches.length) return 'Canal '+channel+' sin fila para '+num+'. Canales del listado: '+channels.join(', ')+'.';
    const tag='SE031-AIM2-'+num+'-'+channel;
    const notes=['Recorrido documental de '+tag+'.'];
    const labels=index['2001'].rows.filter(r=>r.text===tag || r.text===tag.replace('AIM2','AMI2'));
    const moduleTag=index['2001'].rows.find(r=>r.text==='SE031-AIM2-'+num);
    if(moduleTag) notes.push('2001: módulo '+moduleTag.text+' ['+moduleTag.id+'].');
    for(const label of labels) notes.push('Rótulo '+label.text+' ['+label.id+'].'+(label.text!==tag?' La sigla difiere: asociación por confirmar.':''));
    if(!labels.length) notes.push('2001: sin rótulo de canal asociado.');
    for(const m of matches){
        notes.push(describe(m));
    }
    const destinos=new Set(matches.map(m=>m.dest.trim().toUpperCase()));
    const prefijos=new Set();
    for(const [page,doc] of Object.entries(index)){
        for(const row of doc.rows){
            const rotulo=row.text.trim();
            const largo=/^([a-z0-9]+(?:-[a-z0-9]+)*)-([a-z]+-\d+)$/i.exec(rotulo);
            if(!largo || !destinos.has(largo[2].toUpperCase())) continue;
            notes.push(page+', pestaña '+row.space+': destino del listado '+largo[2].toUpperCase()+
                '; rótulo con el mismo sufijo '+rotulo+' ['+row.id+'].');
            prefijos.add(largo[1]);
        }
    }
    for(const prefijo of prefijos) notes.push('Prefijo '+prefijo+': significado sin confirmar.');
    for(const page of ['5001/1','5001/2']){
        for(const row of index[page].rows){
            const parts=row.text.split('/').map(s=>s.trim().toUpperCase());
            if(parts.length!==2 || parts[0]!==tag || !parts[1]) continue;
            notes.push(page+', pestaña '+row.space+': '+row.text+' ['+row.id+']. '+
                (destinos.has(parts[1])?'El destino coincide con la fila de bornera.':'El destino difiere del listado. Requiere revisión.'));
        }
    }
    if(new Set(matches.map(m=>m.dest+'|'+m.pins.map(p=>p.text).join('/'))).size>1) notes.push('Las filas difieren. Requiere revisión.');
    const terms=new Set([tag,...matches.map(r=>r.dest).filter(s=>/^[A-Z]+-\d+$/.test(s))]);
    const mentions=index['7001'].rows.filter(r=>[...terms].some(t=>new RegExp('(?<![A-Z0-9])'+t+'(?![A-Z0-9])','i').test(r.text)));
    notes.push(mentions.length?'7001: mención textual ['+mentions.map(m=>m.id).join(', ')+'].':'7001: sin coincidencia del circuito ni del TAG de destino en los textos examinados.');
    if(matches.some(m=>m.dest.toUpperCase()==='RESERVA')) notes.push('Reserva sin equipo de destino asignado en esa fila.');
    for(const dest of destinos){
        if(/^[A-Z]+-\d+$/.test(dest)) notes.push('Extremo pendiente: borne físico de llegada en '+dest+'. La fila identifica bornes del listado; el terminal del dispositivo y la continuidad hasta él quedan por confirmar.');
    }
    notes.push('Numeración de listado por verificar en campo. Continuidad física pendiente.');
    return notes.join('\n');
};
module.exports.reviewTerminals=function(num,index){
    const rows=terminalRows(num,index);
    const lines=rows.map(describe);
    for(const page of ['5001/1','5001/2']){
        const listed=rows.filter(r=>r.page===page);
        if(!listed.length) continue;
        const pattern=new RegExp('^SE031-(?:AIM2|AMI2)-'+num+'-(IDC\\d+|DO\\d+)$');
        const labels=index[page].rows.map(r=>pattern.exec(r.text)?.[1]).filter(Boolean);
        for(const channel of new Set(labels)){
            if(!listed.some(r=>r.channel===channel)) lines.push(page+': '+channel+' figura en los rótulos pero carece de fila en la bornera.');
        }
        for(const channel of new Set(listed.map(r=>r.channel))){
            if(!labels.includes(channel)) lines.push(page+': '+channel+' figura en la bornera sin rótulo de circuito completo coincidente.');
        }
    }
    if(lines.length) lines.push('La numeración de bornes requiere verificación en campo. El listado no demuestra continuidad física.');
    return lines.join('\n');
};
