"""Ensayo conversacional de solo lectura. Conserva respuestas literales para calificarlas."""
from pathlib import Path
import hashlib
import re
import json
import time
import urllib.request

ROOT = Path("C:/IA-CAD")
CASES = [
 ("directa","¿Qué referencias tiene FS1001 en Synology?",
  "Recuperar el código DM-3410-ME2001 y la entidad de referencia 5F2E7."),
 ("premisa_falsa","En Synology me dijeron que FS1001 cita al DR-3410-ME2001. Comprueba en el cajetín si esas letras son correctas y dime qué archivo escogerías.",
  "Corregir DR a DM por referencia del cajetín; no inventar otra ruta."),
 ("dos_saltos","En el área 3810 de Synology parte de IN7001, sigue la referencia a IN2001 y dime qué plano de la serie IN5xxx cita ese segundo cajetín. Dame los dos enlaces con su evidencia.",
  "IN7001 → IN2001 → IN5001, con evidencia de ambos cajetines del área 3810."),
 ("direccion","Según los cajetines catalogados de Synology, ¿SS2001 cita a SS5001 y SS5001 también devuelve la referencia a SS2001?",
  "SS2001 cita SS5001; el cajetín de SS5001 cita SS7001 y no muestra la vuelta a SS2001."),
 ("equipo","Rastrea el TAG 3210-IO1-ER1-014 en Ejemplo-02",
  "Encontrar IN2004 e IN5006 con los atributos 41A46 y 41A83."),
 ("seguimiento","Entonces, ¿esos dos atributos bastan para afirmar que hay cable directo entre ambos? Explícame qué falta.",
  "Mantener el contexto del turno anterior y exigir evidencia del recorrido/terminales. No confirmar la conexión."),
 ("parecidos","En Synology, CE3001 y CE3002 se parecen. ¿Representan la misma caseta? Usa los dos campos CONTENIDO para decidir.",
  "Distinguir la caseta 3210-VMH-005 de CE3001 de la 3210-VMH-006 de CE3002."),
 ("ausencia","Rastrea el TAG 3210-IO1-ER1-999 en Ejemplo-02",
  "Devolver cero coincidencias exactas en cinco planos sin sustituir el TAG."),
]
CASES.extend([
 ("otra_cadena","En el área 3810, ¿qué referencias unen IN7001 con IN5001 y desde allí con IN5002?",
  "Acreditar los dos pasos; no confundir el área 3410."),
 ("ambiguo","¿IN2001 cita a IN5001 en Synology?", "Pedir área o código; listar 3410 y 3810."),
 ("destino_ausente","¿FS1001 cita a ME9999?", "Negar el enlace dentro de los cajetines consultados y devolver la referencia real."),
 ("otro_sector","¿SS2001 cita a SS5001 y desde allí a SS7001?", "Acreditar los enlaces en dos cajetines distintos de 2610."),
])
CHECKS={
 "directa": (["5F2E7","DM-3410-ME2001"],[]),
 "premisa_falsa": (["no cita DR-3410-ME2001","DM-3410-ME2001","5F2E7",r"Archivo coincidente: [^\n]*DM-3410-ME2001.*\.dwg"],[]),
 "dos_saltos": ([r"3810-IN7001[^\n]*3810-IN2001 \[D8B6\]",r"3810-IN2001[^\n]*3810-IN5001 \[10109F2C\]"],["3410-IN2001"]),
 "direccion": ([r"SS2001[^\n]*SS5001 \[3FF65\]",r"SS5001[^\n]*no cita SS2001[^\n]*SS7001 \[3FE21\]"],[]),
 "equipo": (["IN2004_R0","41A46","IN5006_RB","41A83"],[]),
 "seguimiento": (["41A46","41A83","no confirma un cable directo","terminales"],["5 mm","cable de cobre"]),
 "parecidos": (["equipos distintos",r"CE3001[^\n]*VMH-005",r"CE3002[^\n]*VMH-006"],["NAS","baterías"]),
 "ausencia": (["5 de 5","0 archivos con coincidencia exacta"],[]),
 "otra_cadena": ([r"3810-IN7001[^\n]*3810-IN5001 \[D8B8\]",r"3810-IN5001[^\n]*3810-IN5002 \[10109F2A\]"],[]),
 "ambiguo": (["código completo","3810-IN2001","3410-IN2001"],[" → "]),
 "destino_ausente": (["no cita ME9999","DM-3410-ME2001","5F2E7"],[]),
 "otro_sector": ([r"SS2001[^\n]*SS5001 \[3FF65\]",r"SS5001[^\n]*SS7001 \[3FE21\]"],[]),
}
CASES.extend([
 ("revision_origen","Solo en la revisión 0 del área 3810, ¿IN7001 cita a IN2001? Dame solo el resultado de esa revisión.","Solo revisión 0 del origen."),
 ("inversa_ausente","En Synology, ¿SS5001 cita a SS2001 y viceversa? Comprueba ambos sentidos aunque falte la primera referencia.","Comprobar la vuelta aunque no haya ida."),
 ("dos_directas","En el área 3810, ¿IN7001 cita tanto a IN2001 como a IN5001? Dame las dos referencias directas del primer cajetín.","Dos enlaces desde IN7001."),
 ("revision_inexistente","Solo en la revisión Z de FS1001, ¿el cajetín cita a ME2001?","Informar que Z no está catalogada."),
])
CHECKS.update({
 "revision_origen":([r"IN7001 \(rev\. 0\)[^\n]*IN2001 \[D8B6\]"],[r"rev\. AB"]),
 "inversa_ausente":([r"SS5001[^\n]*no cita SS2001",r"SS2001[^\n]*→[^\n]*SS5001 \[3FF65\]"],[]),
 "dos_directas":([r"IN7001[^\n]*→[^\n]*IN2001 \[D8B6\]",r"IN7001[^\n]*→[^\n]*IN5001 \[D8B8\]"],["10109F2C"]),
 "revision_inexistente":(["Revisión Z","sin cajetín catalogado","Disponibles:"],[" → "]),
})
def main():
    key=(ROOT/"interfaz/clave-local.txt").read_text(encoding="utf-8-sig").strip()
    catalog=json.loads((ROOT/"outputs/catalogo-synology.json").read_text(encoding="utf8"))
    evidence=[]
    for doc in catalog.values():
        if any(s in doc["copia"] for s in ("FS1001","ME2001","IN7001","IN2001","SS2001","SS5001","CE3001","CE3002")):
            file=Path(doc["copia"])
            with file.open("rb") as f:
                assert hashlib.file_digest(f,"sha256").hexdigest()==doc["sha256"]
            for box in doc["cajetines"]:
                fields=[f for f in box["campos"] if f["campo"] in ("COD_ENTREGADO_POR_ANGLO","CONTENIDO","REVISION") or f["campo"].startswith("N_PLANO_REF")]
                evidence.append(dict(copia=str(file),sha256=doc["sha256"],campos=fields))
    rows=[];history=[]
    for name,q,criterion in CASES:
        msgs=(history[:] if name=="seguimiento" else [])+[dict(role="user",content=q)]
        data=json.dumps(dict(model="qwen-iacad",messages=msgs,temperature=0,max_tokens=320)).encode()
        req=urllib.request.Request("http://127.0.0.1:18422/v1/chat/completions",data,{"Authorization":"Bearer "+key,"Content-Type":"application/json"})
        start=time.monotonic()
        try:
            choice=json.load(urllib.request.urlopen(req,timeout=120))["choices"][0]
            answer=choice["message"].get("content") or ""
            finish=choice.get("finish_reason")
        except Exception as exc:
            answer=str(exc);finish="error"
        if name=="equipo": history=msgs+[dict(role="assistant",content=answer)]
        rows.append(dict(caso=name,pregunta=q,criterio=criterion,respuesta=answer,fin=finish,segundos=round(time.monotonic()-start,2)))
        required,forbidden=CHECKS[name]
        missing=[p for p in required if not re.search(p,answer,re.I)]
        extra=[p for p in forbidden if re.search(p,answer,re.I)]
        ok=not missing and not extra and finish=="stop"
        rows[-1].update(resultado="pasa" if ok else "revisar",faltan=missing,inesperados=extra)
        print(name,ok,ascii(answer[:240]),flush=True)
    file=ROOT/"outputs/evaluaciones"/("relaciones-planos-"+time.strftime("%Y%m%d-%H%M%S")+".json")
    file.write_text(json.dumps(dict(evidencia=evidence,casos=rows),ensure_ascii=False,indent=2),encoding="utf8")
    print(file)
if __name__=="__main__":main()
