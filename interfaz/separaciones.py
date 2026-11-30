from importlib import import_module
from pathlib import Path
from math import cos, radians, hypot, isfinite
import sys

cad = import_module("capas-ezdxf")
from shapely import LineString, Point, STRtree

EPS = 1e-7
COS_ANGLE = cos(radians(15))


def find_gaps(paths, limit):
    if not isfinite(limit) or limit <= 0:
        raise ValueError("La tolerancia debe ser positiva y finita.")
    lines = [LineString(points) for _, points in paths]
    tree = STRtree(lines)
    ends = []
    for i, (_, coords) in enumerate(paths):
        for p, inner in ((coords[0], coords[1]), (coords[-1], coords[-2])):
            dx, dy = p[0]-inner[0], p[1]-inner[1]
            length = hypot(dx, dy)
            if length <= EPS:
                continue
            tip = Point(p)
            if any(other != i for other in tree.query(tip, predicate="dwithin", distance=EPS)):
                continue
            ends.append((i, tip, dx/length, dy/length))
    tips = STRtree([end[1] for end in ends])
    hits = []
    for index, (i, p, ux, uy) in enumerate(ends):
        for j in tips.query(p, predicate="dwithin", distance=limit):
            k, q, vx, vy = ends[j]
            if j <= index or i == k:
                continue
            dx, dy = q.x-p.x, q.y-p.y
            distance = hypot(dx, dy)
            if distance <= EPS or min(dx*ux+dy*uy, -dx*vx-dy*vy) < distance*COS_ANGLE:
                continue
            hits.append((distance, paths[i][0], paths[k][0], p, q))
    return sorted(hits, key=lambda h: h[:3])


def layout_paths(layout, layer):
    paths = []
    for e in layout:
        if e.dxf.get("layer", "").casefold() != layer.casefold():
            continue
        if e.dxftype() == "LINE":
            coords = [e.dxf.start, e.dxf.end]
        elif e.dxftype() == "LWPOLYLINE" and not e.closed and not e.has_arc:
            coords = list(e.vertices_in_wcs())
        else:
            continue
        if len(coords) >= 2 and all(abs(p.z) <= EPS for p in coords):
            paths.append((e.dxf.handle, [(p.x,p.y) for p in coords]))
    return paths


def scan(name, layer, limit):
    if Path(name).is_absolute():
        root = (Path.home() / "Documents/IA-CAD/Copias-locales").resolve()
        original = cad.local_path(Path(name))
        if (not original.is_relative_to(root) or not original.name.lower().endswith("_lc.dwg")
                or not original.parent.name.startswith("Trabajo-")):
            raise ValueError("Selecciona una copia de trabajo de IA-CAD.")
    else:
        original = cad.source_file(name)
    doc = cad.read_drawing(original, cad.signature(original))
    if layer not in doc.layers:
        return f"Capa desconocida en {name}: {layer}."
    rows = [f"{name} | {layer} | tolerancia {limit:g} unidades de cada espacio",
            "LINE y LWPOLYLINE abiertas rectas en Z=0. Extremos enfrentados dentro de 15 grados."]
    for layout in doc.layouts:
        paths = layout_paths(layout, layer)
        hits = find_gaps(paths, limit)
        rows.append(f"{layout.name}: {len(paths)} trazos analizados, {len(hits)} separaciones candidatas.")
        for d, a, b, p, q in hits[:20]:
            rows.append(f"[{a}] ({p.x:.6f}, {p.y:.6f}) a [{b}] ({q.x:.6f}, {q.y:.6f}) | distancia {d:.8g}")
        if len(hits)>20:
            rows.append("Se muestran las 20 separaciones más pequeñas del espacio.")
    return "\n".join(rows)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    print(scan(sys.argv[1], sys.argv[2], float(sys.argv[3])))
