module.exports=function labels(q){
    if(!/rotul|entidad|entidades|ubic|termina|texto exacto|busca.*(?:tag|etiqueta)/.test(q)) return;
    if(/synology|trz|ejemplo[\s_-]*(?!0?2\b)\d+/.test(q)) return;
    const selected=q.match(/\b[\w-]+\.dwg\b/)?.[0];
    const cleaned=q.replace(/ejemplo[\s_-]*0?2\b/g,'').replace(/entrada-local/g,'');
    const sheet=cleaned.match(/(?:^|[\s,-])([a-z]{2}\d{4})(?=$|[\s,:?._-])/i)?.[1]
        || cleaned.match(/\b(?:en|plano|archivo|el|del)\s+(?:el\s+)?(\d{4})\b/)?.[1];
    if(!sheet) return;
    const body=cleaned.replace(selected||'\0','').replace(sheet,'');
    const tail=body.match(/\btermina(?:n)?\s+en\s+(.+)/)?.[1];
    const quoted=body.match(/["«“]([^"»”]+)["»”]/)?.[1];
    let terms,prefix='';
    if(tail){
        terms=tail.match(/\b(?:[a-z0-9]+[-_])*[a-z]*\d+[a-z0-9]*\b/g)||[];
        prefix=body.split(/termina/)[0].match(/\b[a-z]{2,}\d+\b/)?.[0]||'';
    }else if(quoted){
        terms=[quoted];
    }else if(/entrada/.test(body)&&/salida/.test(body)&&/\bslc\b/.test(body)){
        terms=['slc_in','slc_out','slc in','slc out'];
    }else{
        terms=body.match(/\b(?:[a-z0-9]+[-_])+[a-z0-9]+\b/g)||[];
    }
    if(!terms.length) return;
    return {sheet,selected,scope:/ejemplo[\s_-]*0?2\b/.test(q)?'Ejemplo-02':/entrada-local/.test(q)?'Entrada-local':'',
        terms,prefix,model:/\b(?:espacio\s+)?model\b/.test(body)};
};
