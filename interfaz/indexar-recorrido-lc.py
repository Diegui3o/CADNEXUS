"""Índice reproducible del juego local TRZ; nunca escribe en los DWG."""
import importlib
import json
from pathlib import Path
import tempfile

here = Path(__file__).resolve().parent
cad = importlib.import_module("capas-ezdxf")
base = Path.home() / "Documents/IA-CAD/Copias-locales/D"
split = base / "Trabajo-TRZ-1-pu2cepae"
files = {
    "2001": base / "Trabajo-TRZ007-643ACDF2/TRZ-J-2001_AB_ACTUALIZADO_lc.dwg",
    "5001/1": split / "TRZ-J-5001_AB_ACTUALIZADO1_lc.dwg",
    "5001/2": split / "TRZ-J-5001_AB_ACTUALIZADO2_lc.dwg",
    "7001": split / "TRZ-J-7001_AB_ACTUALIZADO_lc.dwg",
}
index = {}
for page, file in files.items():
    digest = cad.signature(file)
    drawing = cad.read_drawing(file, digest)
    rows = []
    for layout in drawing.layouts:
        for entity in layout:
            for e in (entity, *getattr(entity, "attribs", [])):
                if e.dxftype() not in ("TEXT", "MTEXT", "ATTRIB"):
                    continue
                p = e.dxf.insert
                rows.append(dict(id=e.dxf.handle, text=e.plain_text().strip(), space=layout.name, x=p.x, y=p.y))
    index[page] = dict(source=str(file), sha256=digest.hex(),rows=rows)
target = here.parent / "outputs" / "textos-trz-lc.json"
with tempfile.NamedTemporaryFile(mode="w", encoding="utf8", dir=target.parent, delete=False) as out:
    json.dump(index, out, ensure_ascii=False)
Path(out.name).replace(target)
