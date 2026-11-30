const catalogo = require('./base-conexionado.json');

module.exports = function buscarConexionado(pregunta) {
    const texto = pregunta.replace(/[^a-z0-9]+/g, ' ').trim();
    if (/\.dwg\b|\b(?:plano|proyecto|seleccion|synology|trazo|tag|handle)\s+(?:[0-9]|actual|abierto|seleccionado)|\b(?:mi plano|mi proyecto|este plano|este cable|mi dibujo)\b|\b[a-z]+\d*-[a-z\d]+-\d+/i.test(pregunta)) return;
    const palabras = ' ' + texto + ' ';
    const resultados = catalogo.map(ficha => ({
        ficha,
        puntos: ficha.claves.reduce((total, clave) => total + (palabras.includes(' '+clave+' ') ? clave.length : 0), 0)
    })).filter(r => r.puntos).sort((a,b) => b.puntos-a.puntos);
    const listado = /\b(?:catalogo|biblioteca|ejemplos|tipos)\b/.test(texto) && /\b(?:conexionado|cableado|conexiones)\b/.test(texto);
    if (!resultados.length) {
        if (listado) return {respuesta: 'Ejemplos de conexionado disponibles:\n'+catalogo.map(f => '• '+f.titulo).join('\n')};
        return;
    }
    const referencias = resultados.slice(0,3).map(({ficha}) =>
        ficha.titulo+' — '+ficha.fuente+'\n'+ficha.evidencia+'\n'+ficha.url).join('\n\n');
    if (/\b(?:dibuja|bosqueja|propone|propon|genera|disena|crea)\b/.test(texto)) return {contexto: referencias};
    if (listado || /\b(?:ejemplos?|fuentes?|manual|biblioteca|conexionado|cableado|referencias?|funciona|conecta|bornes?|terminales?|diferencia)\b/.test(texto)) return {respuesta: referencias};
};
