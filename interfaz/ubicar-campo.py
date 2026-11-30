"""Localiza un atributo de cajetín en una copia DWG ya catalogada."""
import argparse
from importlib import import_module
import json
from pathlib import Path
import sys

cad = import_module("capas-ezdxf")


def locate(file, digest, field, code):
    signature = cad.signature(file)
    if signature.hex() != digest:
        return f"{file.name}: la copia ha cambiado; actualiza su lectura."
    drawing = cad.read_drawing(file, signature)
    results = []
    for layout in drawing.layouts:
        for block in layout.query("INSERT"):
            if block.get_attrib_text("COD_ENTREGADO_POR_ANGLO", "").strip().upper() != code:
                continue
            for attribute in block.attribs:
                if attribute.dxf.tag.upper() != field:
                    continue
                alignment, p1, p2 = attribute.get_placement()
                point = (p1 + p2) * 0.5 if p2 is not None else p1
                pos = attribute.ocs().to_wcs(point)
                results.append(f"{layout.name} | {field} [{attribute.dxf.handle}] = {attribute.dxf.text!r}"
                               f" | X {pos.x:.6f}, Y {pos.y:.6f} | cajetín [{block.dxf.handle}]")
    return "\n".join(results) or f"{field}: campo sin localizar en los cajetines de {code}."


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("codigo")
    parser.add_argument("campo")
    parser.add_argument("revisiones", nargs="+")
    args = parser.parse_args()
    code, field = args.codigo.upper(), args.campo.upper()
    catalog = json.loads((cad.here.parent/"outputs/catalogo-synology.json").read_text(encoding="utf8"))
    for rev in args.revisiones:
        choices = []
        for doc in catalog.values():
            fields = [dict((v["campo"],v["texto"]) for v in box["campos"]) for box in doc["cajetines"]]
            if any(f.get("COD_ENTREGADO_POR_ANGLO")==code and f.get("REVISION")==rev for f in fields):
                choices.append(doc)
        if len(choices)!=1:
            print(f"Revisión {rev}: copia ausente o ambigua.")
            continue
        doc = choices[0]
        print(f"Revisión {rev} | {doc['copia']}")
        print(locate(Path(doc["copia"]),doc["sha256"],field,code))


if __name__=="__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
