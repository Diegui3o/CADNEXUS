from pathlib import Path
from collections import Counter, defaultdict
import json
import sys
import re
from tempfile import NamedTemporaryFile
from importlib import import_module

cad = import_module("capas-ezdxf")
from ezdxf.lldxf.tagwriter import TagCollector

root = cad.here.parent
catalog = json.loads((root/"outputs/catalogo-synology.json").read_text(encoding="utf8"))

def snap(doc):
    rows = {}
    def add(e, space, category):
        tags = defaultdict(list)
        for code,value in TagCollector.dxftags(e):
            if code == 0 and tags:
                break
            if isinstance(value, bytes):
                value = value.hex()
            elif not isinstance(value,(str,int,float)):
                value = list(value)
            tags[str(code)].append(value)
        rows[e.dxf.handle] = dict(espacio=space,grupo=category,tipo=e.dxftype(),capa=e.dxf.get("layer","0"),tags=dict(tags))
    def scan(items, space, category):
        for e in items:
            add(e,space,category)
            for child in getattr(e,"attribs",[]) if e.dxftype()=="INSERT" else []:
                add(child,space,"atributo")
            if e.dxftype()=="POLYLINE":
                for v in e.vertices:
                    add(v,space,"vertice")
    layouts=set()
    for layout in doc.layouts:
        layouts.add(layout.block_record_handle)
        scan(layout,layout.name,"directa")
    for block in doc.blocks:
        if block.block_record_handle not in layouts:
            scan(block,block.name,"bloque")
    return rows

def fields(old,new):
    return {k:[old.get(k),new.get(k)] for k in sorted(old.keys()|new.keys()) if old.get(k)!=new.get(k)}

def main():
    code,rev1,rev2 = sys.argv[1:4]
    if not all(re.fullmatch(r'[A-Z0-9-]+',v) for v in (code,rev1,rev2)) or rev1==rev2:
        raise ValueError("Código o revisiones incorrectos")
    docs=[];sources=[]
    for rev in (rev1,rev2):
        choices=[(src,d) for src,d in catalog.items() if any(
            (identifier:={f['campo']:f['texto'] for f in box['campos']}.get('COD_ENTREGADO_POR_ANGLO','')) and code in (identifier,identifier.split('-')[-1]) and
            any(f['campo']=='REVISION' and f['texto']==rev for f in box['campos']) for box in d['cajetines'])]
        if len(choices)!=1: raise ValueError("Revisión ambigua o ausente")
        src,d=choices[0]; file=Path(d['copia']); sig=cad.signature(file)
        if sig.hex()!=d['sha256']:raise ValueError("Copia modificada")
        sources.append(dict(origen=src,copia=str(file),revision=rev,sha256=sig.hex()))
        docs.append(snap(cad.read_drawing(file,sig)))
    a,b=docs;changes=[]
    for h in sorted(a.keys()|b.keys(),key=lambda h:int(h,16)):
        x,y=a.get(h),b.get(h)
        if x==y:continue
        row=y or x
        changes.append(dict(entidad=h,espacio=row['espacio'],grupo=row['grupo'],tipo=row['tipo'],capa=row['capa'],
            clase='alta' if not x else 'baja' if not y else 'cambio',
            campo=(row['tags'].get('2') or [''])[0] if row['tipo']=='ATTRIB' else '',
            propiedades=fields(x['tags'] if x else {},y['tags'] if y else {}),
            espacio_anterior=x['espacio'] if x else None, grupo_anterior=x['grupo'] if x else None))
    counts=[Counter(e['espacio'] for e in snapshot.values() if e['grupo']=='directa') for snapshot in docs]
    report=dict(version=2,codigo=code,fuentes=sources,conteos=counts,cambios=changes)
    file=root/'outputs'/f'comparacion-{code}-{rev1}-{rev2}.json'
    with NamedTemporaryFile(dir=file.parent, mode="w", encoding="utf8", delete=False) as temp:
        json.dump(report,temp,ensure_ascii=False,indent=2)
    Path(temp.name).replace(file)
    if '--solo-informe' in sys.argv:
        return
    print(Counter((r['espacio'],r['grupo'],r['clase']) for r in changes).most_common(30))
    for r in changes:
        if r['grupo'] in ('directa','atributo') and r['espacio']!='Model':
            print(r['entidad'],r['clase'],r['tipo'],r['campo'],str(r['propiedades'].get('1',''))[:120],list(r['propiedades'])[:10])
if __name__=='__main__':main()
