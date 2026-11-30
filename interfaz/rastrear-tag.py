from importlib import import_module
import json
import os
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile

cad = import_module("capas-ezdxf")
project = cad.here.parent/"PROEYCTOS/Ejemplo-02"
pattern = re.compile(r"(?<![\w-])(?:[A-Z0-9]+-){2,}[A-Z0-9]+(?![\w-])", re.I)


def evidence(file, digest):
    cache = cad.here.parent/"work"/"tags-por-firma"
    cache.mkdir(exist_ok=True)
    entry = cache/(digest+".v1.json")
    if entry.is_file():
        return json.loads(entry.read_text(encoding="utf8"))
    drawing = cad.read_drawing(file,bytes.fromhex(digest))
    tags = {}
    for layout in drawing.layouts:
        for entity in layout:
            if entity.dxftype()=="INSERT":
                fields = [(a,a.dxf.text,"atributo "+a.dxf.tag,entity.dxf.handle) for a in entity.attribs]
            elif entity.dxftype() in ("TEXT","MTEXT"):
                value = entity.plain_text() if entity.dxftype()=="MTEXT" else entity.dxf.text
                fields = [(entity,value,entity.dxftype(),None)]
            else:
                continue
            for field,value,kind,owner in fields:
                for tag in set(pattern.findall(value.upper())):
                    tags.setdefault(tag,[]).append([layout.name,field.dxf.handle,field.dxf.layer,kind,owner])
    with NamedTemporaryFile(dir=cache,delete=False,mode="w",encoding="utf8") as temp:
        json.dump(tags,temp,ensure_ascii=False)
    os.replace(temp.name,entry)
    return tags


def track(tag):
    inventory=json.loads((project/"Inventario-cajetines.json").read_text(encoding="utf-8-sig"))["planos"]
    files=[doc for doc in inventory if re.search(r"-IN\d{4}(?:_|\.)",doc["archivo"],re.I)]
    rows=[]; found=[]; pending=[]
    for doc in files:
        file=project/doc["archivo"]
        if not file.exists() or cad.signature(file).hex()!=doc["sha256"].lower():
            pending.append(file.name)
            continue
        hits=evidence(file,doc["sha256"].lower()).get(tag,[])
        if hits:
            found.append(doc)
            rows.append(file.name)
            for space,handle,layer,kind,owner in hits:
                rows.append(f"  {space} | {kind} [{handle}] | capa {layer}"+(f" | bloque [{owner}]" if owner else ""))
    result=[f"{tag} | Ejemplo-02 | {len(files)-len(pending)} de {len(files)} planos IN consultados | {len(found)} archivos con coincidencia exacta."]
    codes={box["datos"]["codigo"]["valor"] for doc in found for box in doc["cajetines"] if box["datos"].get("codigo")}
    for doc in found:
        for box in doc["cajetines"]:
            own=box["datos"].get("codigo",{}).get("valor")
            for ref in box["referencias"]:
                if ref["codigo"] in codes and ref["codigo"]!=own:
                    rows.append(f"Referencia documental: {own} apunta a {ref['codigo']} [{ref['entidad']}].")
    if found:rows.append("La coincidencia identifica una mención del TAG. La continuidad física requiere evidencia del trazo.")
    if pending:rows.append("Pendientes de relectura: "+", ".join(pending))
    return "\n".join(result+rows)

if __name__=="__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    print(track(sys.argv[1].upper()))
