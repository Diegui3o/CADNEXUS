import json
from pathlib import Path
import re
import sys
from separaciones import cad
from ezdxf.path import make_path
from shapely.geometry import LineString, Point

def inspect(request):
    file=Path(request['file'])
    root=Path.home()/'Documents/IA-CAD/Copias-locales'
    if not file.is_relative_to(root) or not file.name.lower().endswith('_lc.dwg'):
        return 'Primero muestra el rótulo en una copia local.'
    drawing=cad.read_drawing(file,cad.signature(file))
    layout=drawing.layouts.get(request['layout'])
    label=drawing.entitydb.get(request['handle'])
    if label is None or label.dxftype() not in ('TEXT','MTEXT') or label.get_layout()!=layout:
        return 'El rótulo ya no coincide con el registrado en esa pestaña.'
    value=label.plain_text() if label.dxftype()=='MTEXT' else label.dxf.text
    if value.strip()!=request['text']:
        return 'Cambió el texto del rótulo. Vuelve a buscarlo.'
    pos=label.dxf.insert if label.dxftype()=='MTEXT' else label.ocs().to_wcs(label.dxf.insert)
    height=label.dxf.char_height if label.dxftype()=='MTEXT' else label.dxf.height
    tol=max(height*0.001,1e-7)
    point=Point(pos.x,pos.y)
    candidates=[]
    for ent in layout.query('LINE ARC LWPOLYLINE'):
        if ent.dxftype()=='LWPOLYLINE' and ent.closed:
            continue
        coords=list(make_path(ent).flattening(tol))
        if len(coords)<2 or any(abs(p.z-pos.z)>1e-7 for p in coords):
            continue
        geom=LineString([(p.x,p.y) for p in coords])
        candidates.append((geom.distance(point),ent.dxf.layer,ent.dxf.handle))
    def show(name,items):
        if not items: return name+': sin candidatos.'
        distance=min(c[0] for c in items)
        return name+': '+'; '.join(f'[{h}] {layer}, {d:.3f} unidades' for d,layer,h in sorted(items) if d<=distance+2*tol)+'.'
    wires=[c for c in candidates if re.search(r'(?:^|[-_ ])(?:WIRE|CABLE)(?:$|[-_ ])',c[1],re.I)]
    return '\n'.join([f'{file.name} | {layout.name} | {value} [{label.dxf.handle}]',
        show('Trazo más cercano',candidates),show('Trazo más cercano en capas WIRE/CABLE',wires),
        'Distancias desde la inserción del texto, en el mismo plano Z. Se midieron líneas, arcos y polilíneas abiertas directas. La proximidad no confirma un enlace eléctrico.'])

if __name__=='__main__':
    sys.stdout.reconfigure(encoding='utf8')
    print(inspect(json.loads(sys.argv[1])))
