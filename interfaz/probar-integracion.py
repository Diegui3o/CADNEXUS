"""Control reproducible del servicio local. El zoom visible se activa con --vista."""
from pathlib import Path
import json
import sys
import time
import urllib.request

root=Path('C:/IA-CAD')
out=root/'outputs/evaluaciones'
key=(root/'interfaz/clave-local.txt').read_text(encoding='utf-8-sig').strip()
results=[]
def turn(group,history,question,expected):
    history.append(dict(role='user',content=question))
    data=json.dumps(dict(model='qwen-iacad',messages=history,stream=False,temperature=0,max_tokens=320)).encode()
    request=urllib.request.Request('http://127.0.0.1:18422/v1/chat/completions',data,{'Authorization':'Bearer '+key,'Content-Type':'application/json'})
    start=time.monotonic()
    try:
        answer=json.load(urllib.request.urlopen(request,timeout=170))['choices'][0]['message']['content']
    except Exception as exc:
        answer=str(exc)
    missing=[s for s in expected if s.casefold() not in answer.casefold()]
    results.append(dict(grupo=group,pregunta=question,respuesta=answer,faltan=missing,pasa=not missing,segundos=round(time.monotonic()-start,2)))
    history.append(dict(role='assistant',content=answer))
    if missing:print(group,ascii(question),ascii(answer[:350]),flush=True)
    return answer

for group,filename in [('bornes','lenguaje-recorridos-20261127-170806.json'),('rotulos','rotulos-dwg-20261127-171408.json')]:
    history=[]
    for row in json.loads((out/filename).read_text(encoding='utf-8-sig')):
        if row['pregunta'] not in ('el 2','IDC 1','005'):history=[]
        turn(group,history,row['pregunta'],row['esperado'])
history=[]
for row,expected in zip(json.loads((out/'conversacion-cad-20261127-174500.json').read_text(encoding='utf-8-sig')),
                       ['Qué copia','3210-IO1-ER1-002','[42391]','Te refieres','Cable seleccionado','contacto dibujado','407.335942','vértice'],strict=True):
    turn('conversacion',history,row['pregunta'],[expected])
if '--vista' in sys.argv:
    turn('vista',history,'Ahora muéstrame el otro extremo',['407.335942','Vista verificada en AutoCAD LT'])
turn('conversacion a geometría',history,'¿Y a qué bornes llega ese cable?',['4214F','borne 1','borne 2','alineación'])
turn('alcance de evidencia',history,'¿Y eso está comprobado o solo está cerca?',['42391','4214F','alineación','campo'])
dest=out/('integracion-'+time.strftime('%Y%m%d-%H%M%S')+'.json')
dest.write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf8')
print(sum(r['pasa'] for r in results),'/',len(results),dest)
sys.exit(int(not all(r['pasa'] for r in results)))
