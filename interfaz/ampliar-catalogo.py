"""Lee una tanda de DWG de la carpeta sincronizada y conserva las evidencias locales."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import NamedTemporaryFile

root = Path("C:/IA-CAD")
sys.path.insert(0, str(root/"interfaz"))
from separaciones import cad

source = root/"Entrada-local"
catalog = root/"outputs/catalogo-synology.json"
node = json.loads((cad.here/"runtime.json").read_text(encoding="utf-8-sig"))["node"]
code_pattern = re.compile(r"QLL-[A-Z0-9]+-[A-Z0-9]+-[A-Z0-9]+-\d+-[A-Z]+-\d+-[A-Z]{2}\d{4}",re.I)

def inspect(copy):
    doc=cad.read_drawing(copy,cad.signature(copy))
    layers=Counter()
    layouts={}
    boxes=[]
    refs=[]
    for layout in doc.layouts:
        layouts[layout.name]=len(layout)
        for ent in layout:
            layers[ent.dxf.layer]+=1
            entries=[]
            if ent.dxftype()=="INSERT":
                entries=[(a.dxf.tag,str(a.dxf.text),a.dxf.handle) for a in ent.attribs]
                if any(tag.upper()=="COD_ENTREGADO_POR_ANGLO" for tag,_,_ in entries):
                    boxes.append(dict(espacio=layout.name,entidad=ent.dxf.handle,
                        campos=[dict(campo=t,texto=v,entidad=h) for t,v,h in entries if v.strip()]))
            elif ent.dxftype() in ("TEXT","MTEXT"):
                entries=[(ent.dxftype(),ent.dxf.text if ent.dxftype()=="TEXT" else ent.plain_text(),ent.dxf.handle)]
            for tag,value,handle in entries:
                for code in code_pattern.findall(value):
                    refs.append(dict(codigo=code.upper(),campo=tag,entidad=handle,espacio=layout.name))
    return dict(espacios=layouts,capas_definidas=len(doc.layers),entidades_por_capa=layers,cajetines=boxes,menciones=refs)

def save(data):
    with NamedTemporaryFile(dir=catalog.parent,mode='w',encoding='utf8',delete=False) as f:
        json.dump(data,f,indent=2,ensure_ascii=False)
    Path(f.name).replace(catalog)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('patrones',nargs='+')
    args=parser.parse_args()
    data=json.loads(catalog.read_text(encoding='utf8')) if catalog.exists() else {}
    for pattern in args.patrones:
        if Path(pattern).name!=pattern or Path(pattern).suffix.lower()!='.dwg' or any(c in pattern for c in '*?:'):
            raise ValueError('Indica el nombre exacto del DWG copiado manualmente a '+str(source))
        src=source/pattern
        cad.local_path(src)
        sig=cad.signature(src)
        prev=data.get(str(src),{})
        if prev.get('sha256')==sig.hex() and Path(prev['copia']).is_file() and cad.signature(Path(prev['copia']))==sig:
            continue
        copy=Path(subprocess.check_output([node,str(root/'copia-local.cjs'),str(src)],encoding='utf8').strip())
        record=inspect(copy)
        if not sig==cad.signature(src)==cad.signature(copy)==cad.signature(copy.parent/'Respaldo'/src.name):
            raise ValueError('Cambió el contenido durante la lectura: '+str(src))
        data[str(src)]=dict(sha256=sig.hex(),copia=str(copy),**record)
        save(data)
        print(src.name,record['espacios'],len(record['cajetines']),len(record['menciones']),flush=True)

if __name__=='__main__':main()
