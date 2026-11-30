"""Consulta textos y atributos directos de una copia temporal de un DWG local."""
import json
import os
import re
import sys
import unicodedata
from importlib import import_module
from tempfile import NamedTemporaryFile

cad = import_module('capas-ezdxf')
base = cad.here.parent
folders = {'Ejemplo-02':base/'PROEYCTOS/Ejemplo-02','Entrada-local':base/'Entrada-local'}

def normalize(s):
    return ''.join(c for c in unicodedata.normalize('NFD',s.casefold()) if not unicodedata.combining(c))

def records(file):
    sig=cad.signature(file)
    cache=base/'work'/'rotulos-por-firma'
    cache.mkdir(exist_ok=True)
    entry=cache/(sig.hex()+'.v1.json')
    if entry.exists():
        return json.loads(entry.read_text(encoding='utf8'))
    rows=[]
    for layout in cad.read_drawing(file,sig).layouts:
        for e in layout:
            for a in (e,*getattr(e,'attribs',[])):
                kind=a.dxftype()
                if kind not in ('TEXT','MTEXT','ATTRIB','ATTDEF'):
                    continue
                value=a.plain_text() if kind=='MTEXT' else a.dxf.text
                if value.strip():
                    rows.append([layout.name,a.dxf.handle,value,kind])
    if cad.signature(file)!=sig:
        raise ValueError('El archivo cambió durante la lectura. Repite la búsqueda.')
    with NamedTemporaryFile(dir=cache,delete=False,mode='w',encoding='utf8') as f:
        json.dump(rows,f,ensure_ascii=False)
    os.replace(f.name,entry)
    return rows

def search(q):
    options=[]
    for scope,folder in folders.items():
        if q['scope'] and q['scope']!=scope:
            continue
        cad.local_path(folder)
        for file in sorted(folder.glob('*.dwg')):
            if re.search(r'(?<![a-z0-9])(?:[a-z]{2})?'+re.escape(q['sheet'])+r'(?=[_.-]|$)',file.stem,re.I):
                options.append((scope,file))
    if q.get('selected'):
        options=[pair for pair in options if pair[1].name.casefold()==q['selected'].casefold()]
    if not options:
        return 'Falta el plano '+q['sheet']+'. Copia manualmente el DWG a C:\\IA-CAD\\Entrada-local e indica su nombre.'
    if len(options)>1:
        return 'Elige el DWG indicando su nombre completo en la consulta:\n'+'\n'.join(f'{s} | {f.name}' for s,f in options)
    scope,file=options[0]
    rows=records(file)
    hits=[]
    for space,h,value,kind in rows:
        if q['model'] and space.casefold()!='model':
            continue
        v=normalize(value)
        if q['prefix'] and not re.search(r'(?<![a-z0-9])'+re.escape(q['prefix'])+r'(?![a-z0-9])',v):
            continue
        for term in q['terms']:
            pattern=r'(?<![a-z0-9])'+re.escape(term)+r'(?![a-z0-9])'
            if re.search(pattern,v):
                hits.append(f'{space} | {kind} [{h}] | {value}')
                break
    return '\n'.join([f'{scope} | {file.name} | {len(hits)} coincidencias',*hits[:40],
                      *(['Precisa el texto para ver las coincidencias restantes.'] if len(hits)>40 else [])])

if __name__=='__main__':
    sys.stdout.reconfigure(encoding='utf8')
    print(search(json.loads(sys.argv[1])))
