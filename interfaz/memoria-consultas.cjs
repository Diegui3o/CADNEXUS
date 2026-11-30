const {DatabaseSync}=require('node:sqlite');
const {existsSync}=require('node:fs');
const path=require('node:path');
const file=path.resolve(__dirname,'../outputs/memoria-consultas.sqlite');
const normalize=text=>text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').trim();
const terms=new Map(Object.entries({
    cajetin:'cajetin',cajetines:'cajetin',referencia:'referencias',referencias:'referencias',
    transformadores:'transformadores',synology:'synology'
}));

function record(text,question,answer,dest=file){
    const q=normalize(text);
    const lesson=q.match(/^cuando digo ["“]?([a-z]+(?: [a-z]+){0,2})["”]?,? (?:me refiero a|quiero decir) (?:el |la |los |las |al )?([a-z]+)[.!]?$/);
    const correction=/^(?:guarda (?:este|el) error|correccion)\s*[:,]\s*(\S[\s\S]*)$/i.exec(q);
    if(!lesson && !correction) return;
    if(correction && (!question || !answer)) return 'Escribe la corrección después de la respuesta que quieres corregir.';
    if(lesson && (!terms.has(lesson[2]) || lesson[1].length<3))
        return 'Puedes enseñarme una expresión de búsqueda para cajetín, referencias, transformadores o Synology.';
    const db=new DatabaseSync(dest);
    try {
        db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS alias (palabra TEXT PRIMARY KEY, termino TEXT NOT NULL); CREATE TABLE IF NOT EXISTS errores (pregunta TEXT, respuesta TEXT, correccion TEXT, estado TEXT DEFAULT \'pendiente\', UNIQUE(pregunta,respuesta,correccion));');
        if(lesson){
            db.prepare('INSERT OR REPLACE INTO alias VALUES(?,?)').run(lesson[1],terms.get(lesson[2]));
            return 'Vocabulario guardado para consultar el catálogo: '+lesson[1]+' → '+terms.get(lesson[2])+'.';
        }
        db.prepare('INSERT OR IGNORE INTO errores(pregunta,respuesta,correccion) VALUES(?,?,?)').run(question,answer,text);
        let result;
        try {result=require('./comprobar-correccion.cjs')(text,answer);} catch {result={note:'La evidencia local no está disponible para comprobarla.'};}
        if(result){
            db.exec('CREATE TABLE IF NOT EXISTS pruebas_error (caso INTEGER PRIMARY KEY, evidencia TEXT, sha256 TEXT)');
            db.exec('BEGIN IMMEDIATE');
            try {
                const id=db.prepare('UPDATE errores SET estado=? WHERE pregunta=? AND respuesta=? AND correccion=? RETURNING rowid AS id').get(result.state||'pendiente',question,answer,text).id;
                db.prepare('INSERT OR REPLACE INTO pruebas_error VALUES(?,?,?)').run(id,result.note,result.sha||null);
                db.exec('COMMIT');
            } catch(error){db.exec('ROLLBACK');throw error;}
        }
        if(result) return 'Corrección guardada. '+result.note;
        return 'Guardé tu pregunta, mi respuesta y tu corrección como caso pendiente de comprobar con el plano.';
    } finally {db.close();}
}

function expand(q,dest=file){
    if(!existsSync(dest)) return q;
    const db=new DatabaseSync(dest,{readOnly:true});
    try {
        const aliases=new Map(db.prepare('SELECT palabra,termino FROM alias ORDER BY length(palabra) DESC').all().map(r=>[r.palabra,r.termino]));
        if(!aliases.size) return q;
        return q.replace(new RegExp('\\b(?:'+[...aliases.keys()].join('|')+')\\b','g'),s=>aliases.get(s));
    } finally {db.close();}
}
module.exports={record,expand};
