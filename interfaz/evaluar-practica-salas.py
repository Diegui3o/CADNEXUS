import importlib
import json
from pathlib import Path
import sys
import time
import urllib.request

here=Path("C:/IA-CAD/interfaz")
sys.path.insert(0,str(here))
cad=importlib.import_module("capas-ezdxf")
cases=[
    ("Crea una sala de práctica de 8 x 5 m con una celda y un variador, puerta a la izquierda",8000,5000,"izquierda",{"Celda","Variador"}),
    ("Genera una sala eléctrica de práctica de 5,5 x 4 m con un tablero de control y una celda, acceso a la derecha",5500,4000,"derecha",{"Tablero de control","Celda"}),
    ("Dibuja la sala de práctica de 7 x 6 m con un variador y un tablero de control, puerta a la izquierda",7000,6000,"izquierda",{"Variador","Tablero de control"}),
    ("Crea una sala de práctica de 3 x 2 m",0,0,"admite",set()),
    ("Dibuja una sala de práctica de 8 x 5 m con dos puertas",0,0,"dos equipos",set()),
]
def evaluate(case):
    question,w,h,side,equipment=case
    payload={"model":"qwen-iacad","messages":[{"role":"user","content":question}],"stream":False}
    auth="Bearer "+(here/"clave-local.txt").read_text().strip()
    req=urllib.request.Request("http://127.0.0.1:18422/v1/chat/completions",json.dumps(payload).encode(),{"Authorization":auth,"Content-Type":"application/json"})
    with urllib.request.urlopen(req,timeout=245) as response:
        answer=json.load(response)["choices"][0]["message"]["content"]
    if not w:
        assert side in answer and "DWG verificado" not in answer,answer
        return answer
    assert answer.startswith("DWG verificado: "),answer
    file=Path(answer.splitlines()[0].removeprefix("DWG verificado: "))
    doc=cad.read_drawing(file,cad.signature(file))
    model=doc.modelspace()
    walls=list(model.query('LINE[layer=="MUROS"]'))
    pts=[p for e in walls for p in (e.dxf.start,e.dxf.end)]
    assert (min(p.x for p in pts),max(p.x for p in pts),min(p.y for p in pts),max(p.y for p in pts))==(0,w,0,h)
    south=sorted(tuple(sorted([e.dxf.start.x,e.dxf.end.x])) for e in walls if e.dxf.start.y==e.dxf.end.y==0)
    assert len(south)==2 and south[0][0]==0 and south[1][1]==w and south[1][0]-south[0][1]==1000
    assert (sum([south[0][1],south[1][0]])/2<w/2)==(side=="izquierda")
    texts=set(e.dxf.text for e in model.query('TEXT[layer=="ROTULOS"]'))
    assert texts.intersection({"Celda","Variador","Tablero de control"})==equipment
    assert doc.units==4
    return str(file)
report=[]
for c in cases:
    start=time.monotonic()
    try:
        value=evaluate(c)
        ok=True
    except Exception as error:
        value=repr(error)
        ok=False
    report.append(dict(pedido=c[0],aprobado=ok,resultado=value,segundos=round(time.monotonic()-start,2)))
print(json.dumps(report,ensure_ascii=False,indent=2))
sys.exit(int(not all(r["aprobado"] for r in report)))
