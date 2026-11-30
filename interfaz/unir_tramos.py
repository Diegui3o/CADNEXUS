import math
from pathlib import Path
from tempfile import TemporaryDirectory
import time


def same(points, other):
    return len(points)==len(other) and all(math.dist(p,q)<1e-7 for p,q in zip(points,other))


def merge(file, layout, layer, a, b, doc, current, ref, geometry, desktop, literal):
    def props(entity):
        attrs = entity.dxf.all_existing_dxf_attribs()
        return {k:v for k,v in attrs.items() if k not in ('handle','count')}

    if not all(h in ref for h in (a,b)):
        raise ValueError("Falta la referencia para unir los dos tramos.")
    ends = [(i,j) for i in (0,-1) for j in (0,-1) if math.dist(ref[a][i],ref[b][j])<1e-7]
    if len(ends)!=1:
        raise ValueError("La referencia no tiene una unión única.")
    i,j=ends[0]
    expected=(ref[a] if i==-1 else ref[a][::-1])+(ref[b] if j==0 else ref[b][::-1])[1:]
    if a in current and b not in current and (same(current[a],expected) or same(current[a],expected[::-1])):
        return "Ya existe una sola polilínea con el recorrido completo: "+a
    if not all(h in current and same(current[h],ref[h]) for h in (a,b)):
        raise ValueError("Primero corrige el hueco y verifica los dos extremos.")
    first,second=doc.entitydb[a],doc.entitydb[b]
    for ent in (first,second):
        if ent.dxftype()!='LWPOLYLINE' or ent.closed or ent.has_arc or ent.xdata or ent.has_extension_dict or ent.get_reactors() or any(w or v for w,v in ent.get_points('se')):
            raise ValueError("Se requieren dos polilíneas abiertas simples, sin datos asociados ni anchos variables.")
    if props(first)!=props(second):
        raise ValueError("Los dos tramos tienen propiedades diferentes.")
    def lpoints(points):
        return "'("+" ".join(f"({x:.16f} {y:.16f})" for x,y in points)+")"
    with TemporaryDirectory(prefix='iacad-unir-') as tmp:
        receipt=Path(tmp)/'estado.txt'
        script=Path(tmp)/'unir.scr'
        # Keep the source handle by using the first entity as the JOIN source.
        program=[
            '(defun iaPts (e / out) (foreach p (entget e) (if (= (car p) 10) (setq out (cons (cdr p) out)))) (reverse out))',
            '(defun iaFin (s / fp) (setq fp (open '+literal(receipt.as_posix())+' "w")) (write-line s fp) (close fp))',
            '(setq iaA (handent "'+a+'") iaB (handent "'+b+'"))',
            '(if (and (= (strcase (vl-string-translate "\\\\" "/" (strcat (getvar "DWGPREFIX") (getvar "DWGNAME")))) (strcase '+literal(file.as_posix())+')) (= (logand (getvar "DBMOD") 1) 0) (= (getvar "WRITESTAT") 1) iaA iaB (equal (iaPts iaA) '+lpoints(current[a])+' 1e-7) (equal (iaPts iaB) '+lpoints(current[b])+' 1e-7)) (progn (setvar "CTAB" '+literal(layout)+') (if (and (= (getvar "TILEMODE") 0) (> (getvar "CVPORT") 1)) (command "_.PSPACE")) (command "_.UNDO" "_Begin") (command "_.JOIN" iaA iaB "") (command "_.UNDO" "_End") (cond ((and (not (entget iaB)) (or (equal (iaPts iaA) '+lpoints(expected)+' 1e-7) (equal (reverse (iaPts iaA)) '+lpoints(expected)+' 1e-7))) (command "_.QSAVE") (iaFin "OK")) ((and (entget iaB) (equal (iaPts iaA) '+lpoints(current[a])+' 1e-7)) (iaFin "SIN UNION")) (T (command "_.U") (iaFin "REVERTIDO")))) (iaFin "ESTADO"))'
        ]
        script.write_text('\n'.join(program)+'\n',encoding='ascii')
        status=desktop(file,script)
        for _ in range(120):
            if receipt.exists() and receipt.read_bytes().strip():break
            time.sleep(.5)
        if not receipt.exists() or receipt.read_bytes().strip()!=b'OK':
            raise ValueError("AutoCAD no confirmó la fusión: "+(receipt.read_text().strip() if receipt.exists() else status))
    saved_doc,saved=geometry(file,layout,layer)
    if (set(saved)!=set(current)-{b} or not (same(saved[a],expected) or same(saved[a],expected[::-1])) or
            any(not same(saved[h],current[h]) for h in saved if h!=a) or props(saved_doc.entitydb[a])!=props(first)):
        raise ValueError("La relectura no confirma todos los controles.")
    length=sum(math.dist(p,q) for p,q in zip(saved[a],saved[a][1:]))
    return f"Una sola polilínea verificada: [{a}], {len(saved[a])} vértices, longitud {length:.8f}, capa {layer}. Trazos analizados: {len(current)} a {len(saved)}. Copia: {file}"
