import importlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile

cad = importlib.import_module("capas-ezdxf")
core = importlib.import_module("propuesta-007")

def snapshot(file):
    doc = cad.read_drawing(file, cad.signature(file))
    return {e.dxf.handle:e.plain_text() for layout in doc.layouts for ent in layout
            for e in (ent,*getattr(ent,"attribs",[])) if e.dxftype() in ("TEXT","MTEXT","ATTRIB")}

def apply(arg, test=False):
    index=json.loads((Path(__file__).resolve().parent.parent/"outputs/textos-trz-lc.json").read_text(encoding="utf8"))
    def check_sources():
        for doc in index.values():
            if cad.signature(Path(doc["source"])).hex()!=doc["sha256"]:
                raise ValueError("La fuente cambió. Solicita una revisión nueva.")
    check_sources()
    source=Path(index["2001"]["source"])
    channel=arg["channel"]
    handle=arg["handle"]
    code=arg["code"]
    assert channel in ("IDC1","IDC2") and re.fullmatch("[A-F0-9]+",handle) and re.fullmatch("[a-f0-9]{12}",code)
    before="SE031-AMI2-008-"+channel
    after=before.replace("AMI2","AIM2")
    expected=snapshot(source)
    assert expected[handle]==before
    expected[handle]=after
    base=cad.local_path(source.parent.parent)
    with tempfile.TemporaryDirectory(dir=base) as tmp:
        stage=Path(tmp)/source.name
        shutil.copyfile(source,stage)
        assert cad.signature(stage).hex()==index["2001"]["sha256"]
        cmd='(setq d (entget (handent "'+handle+'"))) (if (and (= (cdr (assoc 0 d)) "MTEXT") (= (cdr (assoc 1 d)) "'+before+'") (entmod (subst (cons 1 "'+after+'") (assoc 1 d) d))) (command "_.QSAVE"))'
        core.run_core(stage,[cmd,"_.QUIT","_N"])
        assert snapshot(stage)==expected
        check_sources()
        if test: return "Ensayo temporal verificado: "+channel+"; los demás textos coinciden y las fuentes conservan sus firmas."
        folder=base/("Trabajo-TRZ008-"+code)
        folder.mkdir(exist_ok=True)
        cad.local_path(folder)
        target=folder/source.name
        try: os.link(stage,target)
        except FileExistsError: pass
        assert snapshot(target)==expected
        return "Copia reabierta y verificada: "+str(target)+"\n["+handle+"] "+before+" → "+after+". Los demás textos del 2001 coinciden. Listados 5001 verificados por firma."

if __name__=="__main__":
    sys.stdout.reconfigure(encoding="utf8")
    print(apply(json.loads(sys.argv[1]),test=sys.argv[2:]==["--test"]))
