"""Sigue contactos geométricos en una inserción de la copia local."""
import importlib
import json
from pathlib import Path
import re
import sys
from collections import deque

geo=importlib.import_module('extremos-locales')
from shapely.geometry import Point
cad=geo.cad
TOL=geo.TOL

def inspect(req):
    file=Path(req['file'])
    if not file.is_relative_to(Path.home()/'Documents/IA-CAD/Copias-locales') or not file.name.lower().endswith('_lc.dwg'):
        return 'Se necesita una copia _lc local.'
    doc=cad.read_drawing(file,cad.signature(file))
    block=doc.entitydb.get(req['block'])
    wire=doc.entitydb.get(req['wire'])
    if block is None or block.dxftype()!='INSERT' or wire is None or wire.dxftype() not in geo.TYPES:
        return 'Bloque o trazo no identificado en esta copia.'
    if block.get_layout()!=wire.get_layout():
        return 'Las entidades pertenecen a espacios distintos.'
    layer_on=lambda name: not (doc.layers.get(name).is_off() or doc.layers.get(name).is_frozen())
    if any(e.dxf.get('invisible',0) or not layer_on(e.dxf.layer) for e in (block,wire)):
        return 'El cable o el bloque está oculto.'
    shapes=list(geo.strokes(wire))
    if len(shapes)!=1 or shapes[0][1].is_ring:
        return 'Se necesita un trazo abierto y coplanar.'
    z,cable=shapes[0]
    tags=[f'{a.dxf.tag}={a.dxf.text} [{a.dxf.handle}]' for a in block.attribs if a.dxf.text.strip()]
    paths={}; circles={}; labels=[]; outlines={}
    for v in block.virtual_entities():
        if v.dxf.get('invisible',0): continue
        layer=v.dxf.layer if v.dxf.layer!='0' else block.dxf.layer
        if not layer_on(layer): continue
        h=v.origin_of_copy.dxf.handle
        if v.dxftype() in ('TEXT','MTEXT'):
            s=v.plain_text() if v.dxftype()=='MTEXT' else v.dxf.text
            if re.fullmatch(r'\d{1,3}',s.strip()) and abs(v.dxf.insert.z-z)<=TOL:
                labels.append((Point(v.dxf.insert.x,v.dxf.insert.y),s.strip(),h))
        elif v.dxftype() in geo.TYPES:
            for level,shape in geo.strokes(v):
                if abs(level-z)>TOL: continue
                if re.search(r'(?:^|[-_ ])(?:WIRE|CABLE)(?:$|[-_ ])',layer,re.I) and not shape.is_ring:
                    paths[h]=shape
                elif v.dxftype()=='CIRCLE':
                    circles[h]=(Point(v.dxf.center.x,v.dxf.center.y),v.dxf.radius)
                else: outlines[h]=shape
    rows=[f'{file.name} | {block.get_layout().name}',f'Bloque [{block.dxf.handle}] {block.dxf.name} | '+', '.join(tags)]
    for i,xy in enumerate((cable.coords[0],cable.coords[-1]),1):
        p=Point(xy)
        starts=[h for h,line in paths.items() if p.distance(line)<=TOL]
        rows.append(f'Extremo {i} ({p.x:.6f}, {p.y:.6f}): '+('contacto con trazos internos '+', '.join(starts) if starts else 'sin contacto con trazos internos de capa WIRE/CABLE')+'.')
        queue=deque((h,[h]) for h in starts)
        seen=set(starts); terminals={}
        def at_circle(point,center,radius):
            return abs(point.distance(center)-radius)<=TOL
        for h,(center,radius) in circles.items():
            if at_circle(p,center,radius): terminals[h]=[]
        while queue:
            h,route=queue.popleft()
            ends=[Point(paths[h].coords[j]) for j in (0,-1)]
            for circ,(center,radius) in circles.items():
                if circ not in terminals and any(at_circle(e,center,radius) for e in ends):
                    terminals[circ]=route
            for k,line in paths.items():
                if k not in seen and (any(e.distance(line)<=TOL for e in ends) or
                        any(Point(line.coords[j]).distance(paths[h])<=TOL for j in (0,-1))):
                    queue.append((k,route+[k])); seen.add(k)
        for circ,route in terminals.items():
            center,radius=circles[circ]
            ranked=sorted((center.distance(pt),s,t) for pt,s,t in labels if
                          abs(pt.y-center.y)<=radius and center.distance(pt)<=3*radius)
            evidence='numeración sin resolver'
            if len(ranked)==1:
                _,s,t=ranked[0]; evidence=f'candidato a borne {s}, rótulo [{t}] por alineación'
            rows.append(' → '.join(route+[circ])+': '+evidence+'.')
    contours=[h for h,shape in outlines.items() if cable.distance(shape)<=TOL]
    rows.append('Contacto del trazo completo con otras líneas o contornos visibles: '+(', '.join(contours) or 'ninguno')+'.')
    rows.append('Medición 2D en la variante del bloque, geometría directa, tolerancia 0.0001. Numeración documental; continuidad en campo pendiente.')
    return '\n'.join(rows)

if __name__=='__main__':
    sys.stdout.reconfigure(encoding='utf8')
    print(inspect(json.loads(sys.argv[1])))
