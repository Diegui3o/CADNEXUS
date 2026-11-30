const fichas = require('./planos-industriales.json');

module.exports = function consultarPlanos(pregunta) {
    if (/\.dwg\b|\b(?:synology|seleccion|mi plano|este plano|este proyecto)\b|\b[a-z]+\d*-[a-z\d]+-\d+/i.test(pregunta)) return;
    const texto = ' '+pregunta.replace(/[^a-z0-9]+/g,' ').trim()+' ';
    const general = /planos? (?:electricos? )?industriales?|juego de planos|paquete de planos|expediente electrico/.test(texto);
    const peru = /\bperu(?:an[oa]s?)?\b/.test(texto);
    const seleccion = fichas.filter(f => f.claves.some(c => texto.includes(' '+c+' ')) ||
        (peru && /norma|expediente|documentacion/.test(texto) && f.ref.startsWith('RNE')));
    if (!seleccion.length && !general) return;
    const consulta = /\b(?:ejemplos?|referencias?|guia|como|que|muestra\w*|ensena\w*|explica\w*|catalogo|biblioteca|normas?|expediente)\b/.test(texto);
    const dibujar = /\b(?:dibuja|crea|genera|prepara|disena|arma)\b/.test(texto);
    if (!consulta && !dibujar) return;
    const indice = 'Secuencia orientativa según el alcance del proyecto:\n'+fichas.map(f=>'• '+f.titulo).join('\n');
    const detalle = seleccion.map(f=>f.titulo+' — '+f.ref+'\n'+f.uso+'\n'+f.url).join('\n\n');
    const ejemplo = fichas[0];
    const salida = [general ? indice+'\nEjemplo emitido para licitación: '+ejemplo.url : '', detalle].filter(Boolean).join('\n\n');
    return dibujar ? {contexto:salida} : {respuesta:salida};
};
