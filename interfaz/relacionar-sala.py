"""Revisión del ensayo E-01. Una fila por equipo alimenta las tres vistas."""
import importlib
import json
import re
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path
from pypdf import PdfReader, PdfWriter

here = Path(__file__).resolve().parent
cad = importlib.import_module("capas-ezdxf")
base = Path.home() / "Documents/IA-CAD/Copias-locales/Ensayos"
source = base / "Practica-Sala-wg3qnxs1/Sala-conceptual_lc.dwg"
digest = cad.signature(source)
assert digest.hex()=="999b1cdd3fb660e808f08b673e7d8b3ed28bf9d01f3c494e858c09bcff50da7e"
doc = cad.read_drawing(source,digest)
model = doc.modelspace()
registry = {}
for outline in model.query('LWPOLYLINE[layer=="EQUIPOS"]'):
    xs,ys=zip(*outline.get_points("xy"))
    inside=[e.dxf.text for e in model.query('TEXT[layer=="ROTULOS"]') if min(xs)<e.dxf.insert.x<max(xs) and min(ys)<e.dxf.insert.y<max(ys)]
    tag,=filter(lambda s:re.fullmatch(r"[A-Z]+-\d+",s),inside)
    registry[tag]=next(s for s in inside if s!=tag)
assert registry=={"CM-01":"Celda","VF-02":"Variador"}
question=sys.argv[1]
prompt=f"Equipos existentes: {registry}. Pedido: {question}. Propón el tag nuevo. Usa VF y el siguiente correlativo global de dos cifras. Devuelve JSON con el campo tag."
next_tag=f"VF-{1+max(int(k.split('-')[1]) for k in registry):02d}"
schema={"type":"object","properties":{"tag":{"type":"string","enum":[next_tag]}},"required":["tag"],"additionalProperties":False}
payload={"model":"qwen-iacad","messages":[{"role":"user","content":prompt}],"temperature":0,"max_tokens":70,"response_format":{"type":"json_schema","json_schema":{"name":"alta","schema":schema}}}
headers={"Content-Type":"application/json","Authorization":"Bearer "+(here/"clave-local.txt").read_text().strip()}
with urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:18421/v1/chat/completions",json.dumps(payload).encode(),headers),timeout=60) as response:
    new=json.loads(json.load(response)["choices"][0]["message"]["content"])["tag"]
assert new==f"VF-{1+max(int(k.split('-')[1]) for k in registry):02d}" and new not in registry
registry[new]="Variador"
doc.styles.new("IA_IMPRESION",dxfattribs={"font":"arial.ttf"})
def text(value,x,y,h,layer):
    model.add_text(value,dxfattribs={"insert":(x,y),"height":h,"layer":layer,"style":"IA_IMPRESION"})
def line(x,y,X,Y,layer):
    model.add_line((x,y),(X,Y),dxfattribs={"layer":layer})
def rect(x,y,w,h,layer):
    model.add_lwpolyline([(x,y),(x+w,y),(x+w,y+h),(x,y+h)],close=True,dxfattribs={"layer":layer})
rect(3500,1250,1400,750,"EQUIPOS")
text(new,3590,1670,150,"ROTULOS")
text(registry[new],3590,1410,91,"ROTULOS")
first=doc.layouts.get("E-01")
title,=first.query('INSERT[name=="IA_CAD_CAJETIN"]')
values={a.dxf.tag:a.dxf.text for a in title.attribs}
title.get_attrib("REVISION").dxf.text="1"
title.get_attrib("HOJA").dxf.text="1 / 3"
def sheet(code,caption,page,offset):
    p=doc.layouts.new(code)
    p.page_setup(size=(841,594),margins=(5,5,5,5),name="ISO_expand_A1",scale=(1,1))
    p.set_plot_type(5)
    p.set_plot_style("monochrome.ctb")
    p.add_lwpolyline([(10,10),(821,10),(821,574),(10,574)],close=True,dxfattribs={"layer":"HOJA"})
    p.add_blockref("IA_CAD_CAJETIN",(10,10),dxfattribs={"layer":"HOJA"}).add_auto_attribs(dict(values,CODIGO=code,CONTENIDO=caption,REVISION="1",HOJA=f"{page} / 3",ESCALA="S/E"))
    vp=p.add_viewport(center=(415,318),size=(766,470),view_center_point=(offset+380,235),view_height=470,dxfattribs={"layer":"VENTANA"})
    vp.dxf.flags |= 16384
    doc.layers.new(code,dxfattribs={"color":7})
sheet("E-02","Unifilar conceptual",2,30000)
sheet("E-03","Lista de equipos",3,60000)
def note(tag): return "Agregado en Rev. 1" if tag==new else "Existente en Rev. 0"
u="E-02"
x=30000
text("DISTRIBUCION DE POTENCIA",x+24,416,10,u)
text("Topologia propuesta para el ensayo",x+24,393,5,u)
rect(x+310,298,140,48,u)
text("CM-01",x+321,326,7,u)
text(registry["CM-01"],x+321,306,5,u)
line(x+380,298,x+380,260,u)
line(x+190,260,x+570,260,u)
for i,(tag,name) in enumerate((item for item in registry.items() if item[1]=="Variador")):
    cx=x+190+i*380
    line(cx,260,cx,197,u)
    rect(cx-70,149,140,48,u)
    text(tag,cx-59,177,7,u)
    text(name,cx-59,157,5,u)
    text(note(tag),cx-70,132,4,u)
text("Pendientes de ingenieria: alimentacion real, protecciones, cargas y calibres.",x+24,45,5,u)
t="E-03"
x=60000
text("LISTA DE EQUIPOS",x+24,416,10,t)
text("Sala electrica   /   Revision 1",x+24,393,5,t)
for col,label in zip((24,154,360,530),("TAG","DESCRIPCION","PLANOS","ESTADO")): text(label,x+col,307,5,t)
for i,(tag,name) in enumerate(registry.items()):
    y=263-48*i
    for col,label in zip((24,154,360,530),(tag,name,"E-01 / E-02",note(tag))): text(label,x+col,y,6,t)
for y in (327,293,245,197,149): line(x+18,y,x+744,y,t)
out=Path(tempfile.mkdtemp(prefix="Sala-relacionada-",dir=base))
dwg=out/"Sala-Rev1_lc.dwg"
pdf=dwg.with_suffix(".pdf")
engine=r"C:\Program Files\Autodesk\AutoCAD LT 2027\accoreconsole.exe"
with tempfile.TemporaryDirectory() as tmp:
    tmp=Path(tmp)
    draft=tmp/"proyecto.dxf"
    doc.saveas(draft)
    script=tmp/"exportar.scr"
    codes=["E-01","E-02","E-03"]
    commands=["_.LAYOUT","_Set",codes[0],"_.SAVEAS","",f'"{dwg.as_posix()}"']
    for code in codes:
        commands+=["_.-PLOT","_No",code,"","",f'"{(tmp/(code+".pdf")).as_posix()}"',"_No","_Yes"]
    script.write_bytes(("\r\n".join(commands)+"\r\n").encode("ascii"))
    subprocess.run([engine,"/i",str(draft),"/s",str(script)],cwd=tmp,timeout=120,check=True,stdout=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW)
    writer=PdfWriter()
    for code in codes:
        page,=PdfReader(tmp/(code+".pdf")).pages
        assert new in page.extract_text(),(code,page.extract_text())
        assert abs(float(page.mediabox.width)*25.4/72-841)<1
        writer.add_page(page)
    writer.write(pdf)
saved=cad.read_drawing(dwg,cad.signature(dwg))
for code,layer in zip(codes,["ROTULOS","E-02","E-03"]):
    tags=[e.dxf.text for e in saved.modelspace().query(f'TEXT[layer=="{layer}"]') if e.dxf.text in registry]
    assert sorted(tags)==sorted(registry)
    block,=saved.layouts.get(code).query('INSERT[name=="IA_CAD_CAJETIN"]')
    assert block.get_attrib("CODIGO").dxf.text==code and block.get_attrib("REVISION").dxf.text=="1"
assert cad.signature(source)==digest
print(f"Alta de {new} verificada. E-01 planta, E-02 unifilar conceptual, E-03 lista.\n{dwg}\n{pdf}")
