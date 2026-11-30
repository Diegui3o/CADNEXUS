"""Ensayo conceptual acotado. Qwen elige dos equipos y la posición del acceso."""
import importlib
import json
import re
from pathlib import Path
import subprocess
import sys
import tempfile
import unicodedata
import urllib.request

here = Path(__file__).resolve().parent
cad = importlib.import_module("capas-ezdxf")
catalog = json.loads((here / "base-salas.json").read_text(encoding="utf-8-sig"))
names = {"control": "Tablero de control", "variador": "Variador", "celda": "Celda"}
fields = {"equipo_1": list(names), "equipo_2": list(names), "acceso": ["izquierda", "derecha"]}
schema = {"type": "object", "properties": {k: {"type": "string", "enum": v} for k,v in fields.items()},
          "required": list(fields), "additionalProperties": False}
request = json.load(sys.stdin)
normalized = "".join(c for c in unicodedata.normalize("NFD", request.lower()) if not unicodedata.combining(c))
dimensions = re.search(r"(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)",normalized)
width, depth = (tuple(round(float(v.replace(",","."))*1000) for v in dimensions.groups()) if dimensions else (6000,4000))
if not (5000 <= width <= 12000 and 3500 <= depth <= 9000):
    print("La plantilla conceptual admite de 5 a 12 m de ancho y de 3,5 a 9 m de fondo. Revisa las dimensiones.")
    sys.exit(0)
prompt = (f"Para un boceto de sala de {width} x {depth} mm, selecciona dos familias distintas entre las permitidas "
          "y decide a qué lado de la pared sur va el acceso. Petición: "+request+
          "\nFichas locales: "+" ".join(c["evidencia"] for c in catalog if c["tema"]=="sala"))
def propose(prompt):
    payload = {"model":"qwen-iacad", "messages":[{"role":"user","content":prompt}],
               "temperature":0, "max_tokens":110, "stream":False,
               "response_format":{"type":"json_schema","json_schema":{"name":"sala","schema":schema}}}
    headers = {"Content-Type":"application/json","Authorization":"Bearer "+(here/"clave-local.txt").read_text().strip()}
    req = urllib.request.Request("http://127.0.0.1:18421/v1/chat/completions", json.dumps(payload).encode(), headers)
    with urllib.request.urlopen(req,timeout=60) as result:
        return json.loads(json.load(result)["choices"][0]["message"]["content"])
specified = [key for key,name in names.items() for _ in re.finditer(r"\b"+name.lower()+r"\b",normalized)]
side = re.search(r"\b(izquierda|derecha)\b",normalized)
if len(set(specified)) < len(specified):
    print("Esta práctica necesita dos familias distintas de equipos.")
    sys.exit(0)
for attempt in range(2):
    plan = propose(prompt)
    chosen = {plan.get("equipo_1"),plan.get("equipo_2")}
    if (all(plan.get(k) in v for k,v in fields.items()) and len(chosen)==2
            and set(specified)<=chosen and (not side or plan["acceso"]==side[1])):
        break
    prompt += "\nCorrige la selección anterior: "+json.dumps(plan)+". Familias requeridas: "+str(specified)+". Lado solicitado: "+(side[1] if side else "libre")
else:
    sys.exit("Qwen no entregó dos equipos distintos en los dos intentos.")

doc = cad.ezdxf.new("R2013")
doc.units = 4
m = doc.modelspace()
for layer,color in {"MUROS":7,"ACCESO":3,"EQUIPOS":4,"ROTULOS":7,"COTAS":2,"HOJA":8}.items():
    doc.layers.new(layer,dxfattribs={"color":color})
def line(layer,a,b):
    m.add_line(a,b,dxfattribs={"layer":layer})
def label(text,x,y,height,layer="ROTULOS"):
    m.add_text(text,dxfattribs={"insert":(x,y),"height":height,"layer":layer})
def box(layer,x,y,w,h):
    m.add_lwpolyline([(x,y),(x+w,y),(x+w,y+h),(x,y+h)],close=True,dxfattribs={"layer":layer})
gap = 650 if plan["acceso"]=="izquierda" else width-1650
walls = [((0,0),(gap,0)),((gap+1000,0),(width,0)),((width,0),(width,depth)),((width,depth),(0,depth)),((0,depth),(0,0))]
for a,b in walls: line("MUROS",a,b)
line("ACCESO",(gap,0),(gap,1000))
m.add_arc((gap,0),1000,0,90,dxfattribs={"layer":"ACCESO"})
label("Acceso",gap+60,1150,110)
tags = []
for i,key in enumerate(["equipo_1","equipo_2"]):
    x = 900 if i==0 else width-2500
    box("EQUIPOS",x,depth-1150,1400,750)
    tag = {"control":"TC","celda":"CM","variador":"VF"}[plan[key]]+"-0"+str(i+1)
    tags.append(tag)
    label(tag,x+90,depth-730,150)
    label(names[plan[key]],x+90,depth-990,91)
for a,b in [((0,0),(0,-450)),((width,0),(width,-450)),((0,-330),(width,-330)),
            ((0,0),(-450,0)),((0,depth),(-450,depth)),((-330,0),(-330,depth))]: line("COTAS",a,b)
for x,y in [(0,-330),(width,-330),(-330,0),(-330,depth)]:
    line("COTAS",(x-60,y-60),(x+60,y+60))
label(str(width),width/2-250,-280,130,"COTAS")
m.add_text(str(depth),dxfattribs={"insert":(-390,depth/2-200),"height":130,"rotation":90,"layer":"COTAS"})
sheet_name = "E-01"
doc.layouts.rename("Layout1",sheet_name)
sheet = doc.layouts.get(sheet_name)
sheet.page_setup(size=(841,594),margins=(5,5,5,5),name="ISO_expand_A1",scale=(1,1))
sheet.set_plot_type(5)
sheet.set_plot_style("monochrome.ctb")
denominator = next(n for n in (10,15,20,25,50) if width+800<=760*n and depth+800<=455*n)
doc.layers.new("VENTANA",dxfattribs={"plot":0})
vp=sheet.add_viewport(center=(415,320),size=(766,466),view_center_point=((width-450)/2,(depth-450)/2),
                      view_height=466*denominator,dxfattribs={"layer":"VENTANA"})
vp.dxf.flags |= 16384
sheet.add_lwpolyline([(10,10),(821,10),(821,574),(10,574)],close=True,dxfattribs={"layer":"HOJA"})
block=doc.blocks.new("IA_CAD_CAJETIN")
def rule(x1,y1,x2,y2):
    block.add_line((x1,y1),(x2,y2))
def field(key,caption,x,y,value,height):
    block.add_text(caption,dxfattribs={"insert":(x,y+height+2),"height":2.6})
    block.add_attdef(key,(x,y),dxfattribs={"height":height})
    return key,value
rule(0,55,811,55)
rule(495,0,495,55)
rule(645,0,645,55)
rule(730,0,730,55)
values=dict([field("TITULO","PLANO",7,31,"SALA ELECTRICA",8),
             field("CONTENIDO","VISTA",7,7,"Distribucion conceptual en planta",5),
             field("CODIGO","CODIGO DE PLANO",505,32,"E-01",7),
             field("ESTADO","ESTADO",505,7,"Ensayo conceptual",4),
             field("ESCALA","ESCALA",655,32,f"1:{denominator}",6),
             field("UNIDADES","MODELO",655,7,"Milimetros",4),
             field("REVISION","REVISION",740,32,"0",6),
             field("HOJA","HOJA",740,7,"1 / 1",4)])
sheet.add_blockref(block.name,(10,10),dxfattribs={"layer":"HOJA"}).add_auto_attribs(values)

def check(saved):
    space = saved.modelspace()
    assert not space.query('*[layer=="HOJA"]')
    paper=saved.layouts.get(sheet_name)
    title,=paper.query('INSERT[name=="IA_CAD_CAJETIN"]')
    assert {a.dxf.tag:a.dxf.text for a in title.attribs}==values
    window,=paper.query('VIEWPORT[layer=="VENTANA"]')
    assert window.dxf.flags & 16384 and abs(window.dxf.view_height/window.dxf.height-denominator)<1e-6
    assert saved.layers.get("VENTANA").dxf.plot==0
    assert (paper.dxf_layout.dxf.paper_width,paper.dxf_layout.dxf.paper_height)==(841,594)
    def xy(point): return tuple(point)[:2]
    actual = [(xy(e.dxf.start),xy(e.dxf.end)) for e in space.query('LINE[layer=="MUROS"]')]
    assert sorted(actual)==sorted(walls) and saved.units==4
    arcs=list(space.query('ARC[layer=="ACCESO"]'))
    assert len(arcs)==1 and xy(arcs[0].dxf.center)==(gap,0) and arcs[0].dxf.radius==1000
    footprints=list(space.query('LWPOLYLINE[layer=="EQUIPOS"]'))
    assert len(footprints)==2
    texts=list(space.query('TEXT[layer=="ROTULOS"]'))
    for i,p in enumerate(footprints):
        pts=p.get_points("xy")
        x,y=pts[0]
        assert p.closed and list(pts)==[(x,y),(x+1400,y),(x+1400,y+750),(x,y+750)]
        assert (x,y)==(900 if i==0 else width-2500,depth-1150)
        inside={e.dxf.text for e in texts if x<e.dxf.insert.x<x+1400 and y<e.dxf.insert.y<y+750}
        assert {tags[i],names[plan["equipo_"+str(i+1)]]}==inside
    assert {e.dxf.text for e in space.query('TEXT[layer=="COTAS"]')}=={str(width),str(depth)}
base=Path.home()/"Documents/IA-CAD/Copias-locales/Ensayos"
cad.local_path(base)
destination=Path(tempfile.mkdtemp(prefix="Practica-Sala-",dir=base))
target=destination/"Sala-conceptual_lc.dwg"
pdf=target.with_suffix(".pdf")
with tempfile.TemporaryDirectory() as tmp:
    tmp=Path(tmp)
    dxf=tmp/"sala.dxf"
    doc.saveas(dxf)
    check(cad.ezdxf.readfile(dxf))
    scr=tmp/"guardar.scr"
    commands=['_.ZOOM','_E','_.LAYOUT','_Set',sheet_name,'_.SAVEAS','','"'+target.as_posix()+'"',
              '_.-PLOT','_No',sheet_name,'','','"'+pdf.as_posix()+'"','_No','_Yes']
    scr.write_bytes(('\r\n'.join(commands)+'\r\n').encode("ascii"))
    subprocess.run([r"C:\Program Files\Autodesk\AutoCAD LT 2027\accoreconsole.exe","/i",str(dxf),"/s",str(scr)],
                   cwd=tmp,timeout=90,check=True,stdout=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW)
check(cad.read_drawing(target,cad.signature(target)))
assert pdf.read_bytes().startswith(b"%PDF-")
print("DWG verificado: "+str(target))
print(f"Presentacion {sheet_name}, A1 horizontal, escala 1:{denominator}. PDF: "+str(pdf))
print(f"Sala {width} x {depth} mm; abertura sur de 1000 mm a la "+plan["acceso"]+".")
print("Equipos conceptuales: "+", ".join(tags[i]+" "+names[plan[k]] for i,k in enumerate(["equipo_1","equipo_2"]))+".")
