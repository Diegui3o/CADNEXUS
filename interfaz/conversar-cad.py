"""Consultas conversacionales de lectura sobre la copia de trabajo local."""
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import subprocess
import sys
import tempfile
import time
import unicodedata
import uuid

here=Path(__file__).resolve().parent
sys.path[:0]=[str(here/'lib-intenciones'),str(here/'lib-dxf')]
from hassil import Intents, recognize
from rapidfuzz.distance import DamerauLevenshtein

root=Path.home()/'Documents/IA-CAD/Copias-locales'
verbs={
    'Examinar':['[en el {id:sheet}] (revisa|inspecciona|identifica|consulta) [el] bloque {id:block} [del [plano] {id:sheet}]'],
    'Mostrar':['[en el {id:sheet}] (muestrame|ubicame|ensename|llevame a) [el] bloque {id:block} [del [plano] {id:sheet}]'],
    'Cables':['[y] que (cable|cables|trazos) (le llega|le llegan|llegan|tocan el bloque|lo tocan)','[y] el otro cable'],
    'Bornes':['[y] a que (bornes|borne|terminales|terminal) (llega|va|se conecta) [ese cable]','[y] cuales son (sus|los) bornes'],
    'Extremo':['[y] [ahora] [dime] [donde queda] el otro extremo','[y] donde (llega|termina) el otro extremo'],
    'VerExtremo':['[ahora] (muestrame|ensename|ubicame) el otro extremo'],
    'Evidencia':['[y] [eso] esta comprobado [o solo esta cerca]','[y] (como lo sabes|que evidencia hay|es solo cercania)'],
    'Elegir':['[el] [cable] {id:choice}','[la] (opcion|copia) {id:choice}'],
    'Ambiguo':['[y] [ahora] el otro'],
}
words=set(re.findall('[a-z]+',' '.join(s for group in verbs.values() for s in group)))-{'id','sheet','block','choice'}

def parse(text):
    clean=''.join(c for c in unicodedata.normalize('NFD',text.lower()) if not unicodedata.combining(c))
    tokens=re.findall(r'[a-z0-9]+',clean)
    if not tokens or len(tokens)>32:return None,{}
    ids=[]
    for i,w in enumerate(tokens):
        if re.fullmatch('[0-9a-f]+',w) and (any(c.isdigit() for c in w) or len(w)>=4):
            ids.append(w)
        elif w not in words and len(w)>=4:
            close=[v for v in words if len(v)>=4 and DamerauLevenshtein.distance(v,w)<=1]
            if len(close)==1:tokens[i]=close[0]
    intents=Intents.from_dict({'language':'es','lists':{'id':{'values':ids or ['identificador']}},'intents':{
        k:{'data':[{'sentences':v}]} for k,v in verbs.items()}})
    r=recognize(' '.join(tokens),intents)
    return (r.intent.name,{k:str(e.value).upper() for k,e in r.entities.items()}) if r else (None,{})

def local(p):
    p=Path(p)
    if not p.is_relative_to(root) or '..' in p.parts:raise ValueError('Se necesita una copia local.')
    for part in [*reversed(p.parents),p]:
        if part.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:raise ValueError('Ruta redirigida.')
    return p

def copies(sheet):
    hits=[]
    for directory,dirs,files in os.walk(local(root)):
        dirs[:]=[s for s in dirs if s!='Respaldo' and not (Path(directory)/s).lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT]
        for name in files:
            if name.lower().endswith('_lc.dwg') and re.search(r'(?<!\d)'+re.escape(sheet)+r'(?!\d)',name):
                hits.append(str(local(Path(directory)/name)))
    return sorted(hits)

def zoom(file,layout,xy,height):
    def lit(s):return "(vl-list->string '("+' '.join(str(ord(c)) for c in str(s))+'))'
    with tempfile.TemporaryDirectory(prefix='cad-vista-') as tmp:
        receipt=Path(tmp)/'vista.txt';script=Path(tmp)/'vista.scr'
        script.write_text('(if (= (strcase (vl-string-translate "\\\\" "/" (strcat (getvar "DWGPREFIX") (getvar "DWGNAME")))) (strcase '+lit(file.as_posix())+')) (progn (setvar "CTAB" '+lit(layout)+') '+
            ('(if (> (getvar "CVPORT") 1) (command "_.PSPACE")) ' if layout.lower()!='model' else '')+
            f'(setq iaP (list {xy[0]:.10f} {xy[1]:.10f} 0.0)) (command "_.ZOOM" "_C" "_non" (trans iaP 0 1) {height:.8f}) '+
            '(setq iaC (trans (getvar "VIEWCTR") 1 0)) (if (and (= (getvar "CTAB") '+lit(layout)+f') (< (distance (list (car iaC) (cadr iaC)) (list (car iaP) (cadr iaP))) {height*.05:.8f}) (< (abs (- (getvar "VIEWSIZE") {height:.8f})) {height*.1:.8f})) '+
            '(progn (setq iaF (open '+lit(receipt.as_posix())+' "w")) (write-line "OK" iaF) (close iaF)))))\n',encoding='ascii')
        for attempt in range(2):
            if file.with_suffix('.dwl').exists():
                proc=subprocess.run(['powershell.exe','-NoProfile','-ExecutionPolicy','RemoteSigned','-File',str(here/'abrir-ubicacion-cad.ps1'),'-File',str(file),'-Script',str(script),'-SoloVista'],capture_output=True,timeout=30)
                if proc.returncode:return 'Vista pendiente: '+proc.stderr.decode('cp1252',errors='replace').splitlines()[0]
            elif attempt==0:
                subprocess.Popen([str(Path(os.environ['ProgramFiles'])/'Autodesk/AutoCAD LT 2027/acadlt.exe'),str(file),'/b',str(script)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            for _ in range(60 if attempt==0 else 100):
                if receipt.exists() and receipt.read_text().strip()=='OK':return 'Vista verificada en AutoCAD LT.'
                time.sleep(.25)
        return 'Vista pendiente de confirmar en AutoCAD LT.'

def respond(req,db):
    intent,args=parse(req['text'])
    if not intent:return ''
    match=re.search(r'\nConsulta local ([0-9a-f]{12})$',req['previous'])
    row=db.execute('SELECT estado FROM consultas WHERE id=?',(match[1],)).fetchone() if match else None
    state=json.loads(row[0]) if row else {}
    if intent in ('Elegir','Ambiguo') and not state:return ''
    def save(answer):
        key=uuid.uuid4().hex[:12]
        db.execute('INSERT INTO consultas VALUES(?,?)',(key,json.dumps(state)))
        db.commit()
        return answer+'\nConsulta local '+key
    if intent in ('Examinar','Mostrar'):
        sheet=args.get('sheet','')
        handle=args['block']
        if not re.fullmatch('[0-9A-F]{3,16}',handle) or sheet and not re.fullmatch(r'\d{4}',sheet):return 'Indica el plano y la entidad del bloque.'
        active=state.get('file') or req.get('active')
        state={'block':handle}
        if active and (not sheet or re.search(r'(?<!\d)'+sheet+r'(?!\d)',Path(active).name)):
            state['file']=str(local(active))
        else:
            if not sheet:return '¿De qué plano es el bloque? Indica el número del plano junto al bloque.'
            files=copies(sheet)
            if not files:return 'Falta una copia _lc para el plano '+sheet+'.'
            if len(files)>1:
                state.update(files=files,next=intent)
                return save('¿Qué copia quieres usar?\n'+'\n'.join(f'{i}. {f}' for i,f in enumerate(files,1)))
            state['file']=files[0]
    elif intent=='Elegir' and 'files' in state:
        value=args['choice'];files=state['files']
        if not value.isdigit() or not 1<=int(value)<=len(files):return save('Elige el número de una copia de la lista anterior.')
        state['file']=files[int(value)-1];del state['files'];intent=state.pop('next')
    if not state.get('file'):
        return save('Primero elige el número de la copia.') if state.get('files') else 'Indica primero el bloque y el plano, por ejemplo «revisa el bloque 4214F del 5002».'
    if intent=='Ambiguo':return save('¿Te refieres a otro cable o al otro extremo del cable seleccionado?')
    geo=importlib.import_module('extremos-locales')
    file=local(state['file'])
    if not file.name.lower().endswith('_lc.dwg'):raise ValueError('Se necesita una copia _lc.')
    sig=geo.cad.signature(file)
    if state.get('sha') and state['sha']!=sig.hex():return 'La copia cambió. Selecciona el bloque nuevamente.'
    state['sha']=sig.hex()
    doc=geo.cad.read_drawing(file,sig);block=doc.entitydb.get(state['block'])
    if block is None or block.dxftype()!='INSERT':return 'La entidad indicada no es un bloque en esta copia.'
    layout=block.get_layout()
    tag=', '.join(a.dxf.text for a in block.attribs if a.dxf.text.strip())
    def visible(e,layer):
        l=doc.layers.get(layer)
        return not e.dxf.get('invisible',0) and not l.is_off() and not l.is_frozen()
    if not visible(block,block.dxf.layer):return 'El bloque está oculto.'
    internal=[]
    for v in block.virtual_entities():
        layer=v.dxf.layer if v.dxf.layer!='0' else block.dxf.layer
        if visible(v,layer) and re.search(r'(?:^|[-_ ])(?:WIRE|CABLE)(?:$|[-_ ])',layer,re.I):
            internal.extend(geo.strokes(v))
    if intent in ('Examinar','Mostrar'):
        msg=f'{file.name} | {layout.name} | bloque [{state["block"]}] {tag}.'
        if intent=='Mostrar':
            from ezdxf import bbox
            ext=bbox.extents([block])
            if ext.has_data:msg+=' '+zoom(file,layout.name,ext.center,max(ext.size.x,ext.size.y,1)*1.5)
        return save(msg)
    from shapely.geometry import Point
    hits={}
    for wire in layout:
        if not re.search(r'(?:^|[-_ ])(?:WIRE|CABLE)(?:$|[-_ ])',wire.dxf.layer,re.I) or not visible(wire,wire.dxf.layer):continue
        for z,line in geo.strokes(wire):
            if line.is_ring:continue
            ends=[Point(line.coords[0]),Point(line.coords[-1])]
            contact=[i for i,p in enumerate(ends) if any(abs(z-lz)<=geo.TOL and p.distance(g)<=geo.TOL for lz,g in internal)]
            if contact:hits[wire.dxf.handle]=(contact,ends)
    if intent=='Elegir':
        if args['choice'] not in hits:return save('Ese identificador no figura entre los cables con contacto medido.')
        state['wire']=args['choice']
        state.pop('bornes',None)
        state.pop('end',None)
        return save('Cable seleccionado ['+state['wire']+'] en el bloque ['+state['block']+'].')
    if intent=='Cables' or not state.get('wire'):
        state.pop('bornes',None)
        state.pop('end',None)
        if not hits:return save('Sin contactos de extremos en las capas WIRE/CABLE examinadas.')
        if len(hits)==1:state['wire']=next(iter(hits))
        if intent=='Cables' or not state.get('wire'):
            return save(f'Bloque [{state["block"]}] {tag}. Contactos medidos: '+', '.join(f'[{h}] extremo '+ '/'.join(str(i+1) for i in v[0]) for h,v in hits.items())+'.'+(' Elige por identificador.' if len(hits)>1 else ''))
    wire=state['wire'];contact,ends=hits[wire]
    if intent=='Bornes':
        state.pop('end',None)
        detail=importlib.import_module('terminales-bloque').inspect(dict(file=str(file),block=state['block'],wire=wire))
        state['bornes']=True
        return save(detail)
    if intent=='Evidencia':
        if state.get('bornes'):
            return save(f'Cable [{wire}], bloque [{state["block"]}]: el contacto se mide en el dibujo. Los números de borne indicados como candidatos se deducen de la alineación de los rótulos. La continuidad en campo queda pendiente.')
        if 'end' in state:
            return save(f'La posición del extremo {state["end"]} sale del vértice del cable [{wire}] en el DWG verificado. El equipo de destino en ese extremo queda por comprobar. El contacto con [{state["block"]}] se midió en el extremo opuesto.')
        return save(f'[{wire}] toca geometría interna visible WIRE/CABLE de [{state["block"]}] en el extremo '+ '/'.join(str(i+1) for i in contact)+'. Comparación en el mismo Z, tolerancia 0.0001 unidades. La medida confirma contacto dibujado; la continuidad eléctrica requiere comprobación independiente.')
    if len(contact)!=1:return save('Ambos extremos tocan este bloque. Indica cuál quieres revisar.')
    i=1-contact[0];p=ends[i]
    state.pop('bornes',None)
    state['end']=i+1
    msg=f'Cable [{wire}], extremo {i+1} opuesto al bloque [{state["block"]}]: ({p.x:.6f}, {p.y:.6f}) en {layout.name}.'
    if intent=='VerExtremo':msg+=' '+zoom(file,layout.name,(p.x,p.y),20)
    return save(msg)

if __name__=='__main__':
    sys.stdin.reconfigure(encoding='utf8')
    sys.stdout.reconfigure(encoding='utf8')
    with sqlite3.connect(here.parent/'outputs/conversacion-cad.sqlite') as db:
        db.execute('CREATE TABLE IF NOT EXISTS consultas(id TEXT PRIMARY KEY, estado TEXT NOT NULL)')
        print(respond(json.load(sys.stdin),db))
