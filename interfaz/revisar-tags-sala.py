from collections import Counter
import importlib
from pathlib import Path
import re
import sys

cad = importlib.import_module("capas-ezdxf")
folder = Path.home() / "Documents/IA-CAD/Copias-locales/Ensayos/Sala-relacionada-54t8518s"
source = folder / "Sala-Rev1_lc.dwg"
sheets = {"E-01": "ROTULOS", "E-02": "E-02", "E-03": "E-03"}
tag_pattern = re.compile(r"[A-Z]{2,5}-[0-9]{2,4}")


def review(doc):
    counts = {}
    for sheet, layer in sheets.items():
        if sheet not in doc.layouts:
            return [f"Falta el layout {sheet}."]
        counts[sheet] = Counter(e.dxf.text for e in doc.modelspace().query(f'TEXT[layer=="{layer}"]')
                                if tag_pattern.fullmatch(e.dxf.text))
    tags = sorted(set().union(*counts.values()))
    issues = []
    for tag in tags:
        for sheet, counter in counts.items():
            if counter[tag] == 0:
                issues.append(f"{sheet}: falta {tag} respecto a las otras hojas.")
            elif counter[tag] > 1:
                issues.append(f"{sheet}: {tag} aparece {counter[tag]} veces.")
    if not tags:
        issues.append("Sin tags reconocibles para comparar.")
    return issues


def test(doc):
    assert not review(doc)
    print("OK ensayo original")
    entities = doc.modelspace().query('TEXT[layer=="E-02"]')
    vf, = (e for e in entities if e.dxf.text=="VF-03")
    for name, replacement, expected in [
        ("omisión", "", ["E-02: falta VF-03"]),
        ("duplicado", "VF-02", ["E-02: VF-02 aparece 2 veces", "E-02: falta VF-03"]),
        ("sustitución", "VF-30", ["E-02: falta VF-03", "E-01: falta VF-30", "E-03: falta VF-30"]),
    ]:
        vf.dxf.text = replacement
        issues = review(doc)
        assert len(issues)==len(expected) and all(any(s.startswith(p) for s in issues) for p in expected), issues
        print("OK", name, "|", " ".join(issues))
    vf.dxf.text = "VF-03"


if __name__ == "__main__":
    signature = cad.signature(source)
    drawing = cad.read_drawing(source, signature)
    if "--test" in sys.argv:
        test(drawing)
    else:
        findings = review(drawing)
        print("Revisión de tags de equipos en planta, unifilar y lista (ensayo E-01, Rev. 1).")
        print("\n".join(findings) if findings else "Todos los tags de equipos reconocidos coinciden y aparecen una vez en cada vista.")
        print(source)
    assert cad.signature(source)==signature
