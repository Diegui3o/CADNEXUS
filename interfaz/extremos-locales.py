import json
import sys
from pathlib import Path
from separaciones import cad
from ezdxf.path import make_path
from shapely.geometry import LineString, Point

TOL = 0.0001
TYPES = {'LINE','LWPOLYLINE','POLYLINE','ARC','CIRCLE','ELLIPSE','SPLINE'}

def strokes(entity, depth=0):
    if entity.dxftype()=='INSERT' and depth<12:
        for item in entity.virtual_entities():
            yield from strokes(item,depth+1)
    elif entity.dxftype() in TYPES:
        pts=list(make_path(entity).flattening(TOL/10))
        if len(pts)>1 and max(p.z for p in pts)-min(p.z for p in pts)<TOL:
            yield pts[0].z,LineString([(p.x,p.y) for p in pts])

def trace(req):
    file=Path(req['file'])
    if not file.is_relative_to(Path.home()/'Documents/IA-CAD/Copias-locales') or not file.name.lower().endswith('_lc.dwg'):
        return 'Selecciona una copia _lc local.'
    doc=cad.read_drawing(file,cad.signature(file))
    src=doc.entitydb.get(req['src'])
    dst=doc.entitydb.get(req['dst'])
    if src is None or dst is None or src.dxftype() not in TYPES or dst.dxftype() not in TYPES:
        return 'Una de las entidades falta o no es un trazo compatible en esta copia.'
    layout=src.get_layout()
    if layout is None or layout!=dst.get_layout():
        return 'Los dos trazos no pertenecen al mismo espacio.'
    a=list(strokes(src)); b=list(strokes(dst))
    if not a or not b or abs(a[0][0]-b[0][0])>TOL:
        return 'Los trazos no son coplanares en XY.'
    z,line=a[0]; target=b[0][1]
    if line.is_ring: return 'El trazo es cerrado: no tiene dos extremos libres.'
    ends=[Point(line.coords[0]),Point(line.coords[-1])]
    neighbors=[[],[]]
    for e in layout:
        if e.dxf.handle==src.dxf.handle: continue
        shape=[g for level,g in strokes(e) if abs(level-z)<=TOL]
        if not shape: continue
        name=f'[{e.dxf.handle}] {e.dxftype()} en {e.dxf.layer}'
        if e.dxftype()=='INSERT':
            tags=[attr.dxf.text for attr in e.attribs if attr.dxf.tag.upper()=='TAG' and attr.dxf.text.strip()]
            name+=' '+e.dxf.name+' '+' '.join(tags)
        for p,candidates in zip(ends,neighbors):
            candidates.append((min(p.distance(g) for g in shape),name))
    rows=[file.name+' | '+layout.name+' | '+src.dxf.handle+' ('+src.dxf.layer+')']
    for k,(p,candidates) in enumerate(zip(ends,neighbors),1):
        hits=[name for distance,name in candidates if distance<=TOL]
        dist,closest=min(candidates)
        detail=('contacto con '+', '.join(hits)) if hits else f'sin contacto; más próximo {closest} a {dist:.6f}'
        rows.append(f'Extremo {k} ({p.x:.6f}, {p.y:.6f}): {detail}.')
    gap=line.distance(target)
    rows.append(f'Distancia mínima entre los trazos completos {src.dxf.handle} y {dst.dxf.handle}: {gap:.6f} unidades. '+
                ('Hay contacto geométrico.' if gap<=TOL else 'Sin contacto ni cruce directo.'))
    rows.append('Tolerancia geométrica 0.0001 unidades. Medición en planta, incluidos trazos dentro de bloques. Continuidad eléctrica indirecta no evaluada.')
    return '\n'.join(rows)

if __name__=='__main__':
    sys.stdout.reconfigure(encoding='utf8')
    print(trace(json.loads(sys.argv[1])))
