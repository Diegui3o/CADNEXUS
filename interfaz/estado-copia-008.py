import importlib
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
cad = importlib.import_module("capas-ezdxf")
sys.stdout.reconfigure(encoding="utf8")
index = json.loads((Path(__file__).resolve().parent.parent/"outputs/textos-trz-lc.json").read_text(encoding="utf8"))
base = cad.local_path(Path(index["2001"]["source"]).parent.parent)
name = Path(index["2001"]["source"]).name
code = sys.argv[1]
copies = [p/name for p in base.glob("Trabajo-TRZ008-*")
          if re.fullmatch(r"Trabajo-TRZ008-[a-f0-9]{12}",p.name)
          and (not code or p.name.endswith("-"+code)) and (cad.local_path(p)/name).is_file()]
if len(copies)!=1:
    print("Indica el código de una copia del 008. Disponibles: "+
          (", ".join(p.parent.name for p in copies) or "ninguna para esta selección"))
    sys.exit()
file = copies[0]
digest = cad.signature(file)
doc = cad.read_drawing(file,digest)
entities = {e.dxf.handle:e.plain_text().strip() for entity in doc.layouts.get("R0")
            for e in (entity,*getattr(entity,"attribs",[])) if e.dxftype() in ("TEXT","MTEXT","ATTRIB")}
module = entities.get("97932B")
print("2001, copia revisada en R0:",file)
print("Módulo [97932B]:",module)
for channel,handle in [("IDC1","979319"),("IDC2","979318")]:
    value = entities.get(handle)
    expected = "SE031-AIM2-008-"+channel
    if module!="SE031-AIM2-008" or value not in (expected,expected.replace("AIM2","AMI2")):
        status="Requiere inspección de entidad."
    elif value==expected:
        status="Sigla correcta; sin corrección pendiente."
    else:
        status="Sigla pendiente: cambiar AMI2 por AIM2."
    print(f"{channel} [{handle}]: {value}. {status}")
if cad.signature(file)!=digest:
    raise ValueError("La copia cambió durante la revisión.")
