import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
import time

from separaciones import cad, find_gaps, layout_paths

HERE = Path(__file__).resolve().parent
EPS = 1e-7


def literal(value):
    return "(vl-list->string '(" + " ".join(str(ord(c)) for c in str(value)) + "))"


def desktop(file, script=None):
    args = ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "RemoteSigned",
            "-File", str(HERE/"abrir-ubicacion-cad.ps1"), "-File", str(file)]
    if script:
        args.extend(["-Script", str(script)])
    result = subprocess.run(args, capture_output=True, timeout=30,
                            creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode:
        raise ValueError(result.stderr.decode("utf-8", "replace").splitlines()[0])
    return result.stdout.decode("ascii","replace").strip()


def geometry(file, layout, layer):
    doc = cad.read_drawing(file, cad.signature(file))
    return doc, dict(layout_paths(doc.layouts.get(layout), layer))


def repair(file, layout, layer, a, b, limit, fusion=False):
    root = (Path.home()/"Documents/IA-CAD/Copias-locales").resolve()
    file = cad.local_path(Path(file))
    if not (file.is_relative_to(root) and file.parent.name.startswith("Trabajo-")
            and file.name.lower().endswith("_lc.dwg")):
        raise ValueError("Elige una copia de trabajo de IA-CAD.")
    backup = (file.parent/"Respaldo"/(file.stem[:-3]+".dwg")).resolve(strict=True)
    if not backup.is_relative_to(file.parent):
        raise ValueError("Respaldo fuera de la carpeta de trabajo.")
    manifest = (file.parent/"Origen.txt").read_text(encoding="utf8")
    if "SHA-256: "+cad.signature(backup).hex() not in manifest:
        raise ValueError("La firma del respaldo requiere revisión.")
    doc, current = geometry(file,layout,layer)
    _, ref = geometry(backup,layout,layer)
    if fusion:
        from unir_tramos import merge
        return merge(file,layout,layer,a,b,doc,current,ref,geometry,desktop,literal)
    if not all(h in current and h in ref for h in (a,b)):
        raise ValueError("Las entidades ya no coinciden con el informe.")
    if any(len(current[h])!=len(ref[h]) for h in (a,b)):
        raise ValueError("Se modificó la geometría de referencia.")
    diffs = [(h,i) for h in (a,b) for i,p in enumerate(current[h])
             if math.dist(p,ref[h][i])>EPS]
    joined = [(i,j) for i in (0,len(ref[a])-1) for j in (0,len(ref[b])-1)
              if math.dist(ref[a][i],ref[b][j])<=EPS]
    if len(joined)!=1:
        raise ValueError("El respaldo no confirma una unión única. Revisión manual.")
    if not diffs:
        return desktop(file)+" La unión ya coincide con el respaldo."
    if len(diffs)!=1 or diffs[0] not in zip((a,b),joined[0]):
        raise ValueError("Hay cambios adicionales. Revisión manual.")
    h,i=diffs[0]
    start=current[h][i]
    end=ref[h][i]
    distance=math.dist(start,end)
    hits=find_gaps(list(current.items()),limit)
    candidates=[r for r in hits if {r[1],r[2]}.intersection((a,b))]
    if len(candidates)!=1 or set(candidates[0][1:3])!={a,b}:
        raise ValueError("El hallazgo ya cambió o tiene más de una continuación.")
    entity=doc.entitydb[h]
    line=entity.dxftype()=="LINE"
    if not line and tuple(entity.dxf.extrusion)!=(0,0,1):
        raise ValueError("Plano de la polilínea no compatible.")
    code=11 if line and i else 10
    zero=" 0.0" if line else ""
    def point(p):
        return "(list "+format(p[0],".16f")+" "+format(p[1],".16f")+zero+")"
    if current[h].count(start)!=1:
        raise ValueError("Vértice repetido.")
    with TemporaryDirectory(prefix="iacad-union-") as tmp:
        script=Path(tmp)/"corregir.scr"
        receipt=Path(tmp)/"estado.txt"
        mark='(defun iaMarca (msg / fp) (setq fp (open '+literal(receipt.as_posix())+' "w")) (write-line msg fp) (close fp))'
        guard='(and (= (strcase (vl-string-translate "\\\\" "/" (strcat (getvar "DWGPREFIX") (getvar "DWGNAME")))) (strcase '+literal(file.as_posix())+')) (= (logand (getvar "DBMOD") 1) 0) (= (getvar "WRITESTAT") 1))'
        # Check the live endpoint again in case the file was edited since export.
        expr='(progn (setq en (handent "'+h+'") ed (entget en) pt nil) (foreach item ed (if (and (= (car item) '+str(code)+') (equal (cdr item) '+point(start)+' 0.0000001)) (setq pt item))) (if (and pt (entmod (subst (cons '+str(code)+' '+point(end)+') pt ed))) (progn (entupd en) (command "_.QSAVE") (iaMarca "OK")) (iaMarca "CAMBIO")))'
        zoom='(progn (setvar "CTAB" '+literal(layout)+') (if (and (= (getvar "TILEMODE") 0) (> (getvar "CVPORT") 1)) (command "_.PSPACE")) (command "_.ZOOM" "_C" "_non" (trans '+point(end)+' 0 1) '+str(max(distance*12,.01))+'))'
        script.write_text(mark+'\n(if '+guard+' (progn '+zoom+' '+expr+') (iaMarca "ESTADO"))\n',encoding="ascii")
        status=desktop(file,script)
        for _ in range(120):
            if receipt.exists() and receipt.read_bytes().strip():
                break
            time.sleep(.5)
        if not receipt.exists():
            raise ValueError(status+" No se recibió confirmación de AutoCAD.")
        if receipt.read_bytes().strip()!=b"OK":
            raise ValueError(status+" Revisa si hay cambios sin guardar, otra copia activa o acceso de solo lectura.")
    _, saved=geometry(file,layout,layer)
    current[h][i]=end
    if (saved.keys()!=current.keys() or any(len(saved[k])!=len(v) or
            any(math.dist(x,y)>EPS for x,y in zip(saved[k],v)) for k,v in current.items())):
        raise ValueError("No se pudo confirmar la geometría después de guardar.")
    return f"{status} Unión verificada en {layout}: {a} y {b}. Extremo de {h} desplazado {distance:.6g} unidades; distancia final {math.dist(saved[a][joined[0][0]],saved[b][joined[0][1]]):.8g}. Copia: {file}"


if __name__=="__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        print(repair(*sys.argv[1:6],float(sys.argv[6]),'--unir' in sys.argv[7:]))
    except (ValueError,OSError,subprocess.SubprocessError,KeyError) as exc:
        print("Corrección sin confirmar: "+str(exc))
