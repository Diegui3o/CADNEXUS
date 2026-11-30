const {similar}=require('./buscar-cajetin.cjs');
const menu=/^TRZ actualizado, módulo (\d{3})\. Elige un canal:/;
const priorTrace=/^Recorrido documental de SE031-AIM2-(\d{3})-/;
const pendingModule=/^¿De qué módulo TRZ es el canal (IDC\d+|DO\d+)\?/;
const distinct=values=>[...new Set(values)];

module.exports=function parse(q,previous){
    const prior=previous.match(menu)||previous.match(priorTrace);
    const pending=previous.match(pendingModule);
    if(pending && /^(?:el\s+)?\d{3}[.!]?$/.test(q))
        return {num:q.match(/\d{3}/)[0],channel:pending[1]};
    if(prior && /^(?:y\s+)?(?:el\s+)?(?:idc|do)?\s*\d+[.!?]?$/.test(q)){
        return {num:prior[1],channel:q.replace(/^(?:y\s+)?(?:el\s+)?/,'').replace(/[\s.!?]/g,'').toUpperCase()};
    }
    const channels=distinct([...q.matchAll(/(?:\b|(?<=\d))(idc|do)[\s_-]*(\d+)\b/g)].map(m=>m[1].toUpperCase()+m[2]));
    const words=q.match(/[a-z]+/g)||[];
    const hasModule=words.some(w=>w==='mod'||similar(w,'modulo')) || /\baim2\b/.test(q);
    const routing=words.some(w=>['borne','bornera','bornes','borneras','cable','cables','destino','terminal','recorrido','trazo','conecta','conectado','llega','llegan'].some(k=>similar(w,k)));
    if(!channels.length && !(routing && (hasModule || /(?<![\w-])\d{3}(?![\w-])/.test(q)))) return;
    if(/(?:revis|compar|anomali|corrig|correg|propon|aproba|escrib|borra|modific|norma|referenc|rastre|edita|capas)/.test(q) && !routing) return;
    const numbers=distinct([...q.matchAll(/(?:\baim2[- _]+|(?<![a-z0-9_-]))(\d{3})(?=\b|idc|do)/g)].map(m=>m[1]));
    const foreign=/\b(?:ejemplo|synology|sinology|otro proyecto)\b|\bse(?!031\b)\d{3}[- ]/i.test(q)
        || [...q.matchAll(/\bproyecto\s+([a-z0-9-]+)/g)].some(m=>!/^trz(?:-|$)/.test(m[1]));
    if(foreign){
        if(!routing && !/otro proyecto/.test(q)) return;
        return {reply:'La consulta de bornes disponible corresponde al proyecto TRZ. Indica el plano local del otro proyecto para verificar su listado.'};
    }
    if(numbers.length>1 || channels.length>1) return {reply:'Hay varios módulos o canales en la pregunta. Indica un solo módulo y canal para consultar su bornera.'};
    if(!numbers.length){
        if(channels.length && (routing||q.match(/^(?:el )?(?:idc|do)\s*\d+[?!]?$/))){
            if(prior) return {num:prior[1],channel:channels[0]};
            return {reply:'¿De qué módulo TRZ es el canal '+channels[0]+'? Responde con los tres dígitos del módulo.'};
        }
        return;
    }
    return {num:numbers[0],channel:channels[0]||''};
};
