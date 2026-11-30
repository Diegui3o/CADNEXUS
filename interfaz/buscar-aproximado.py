from pathlib import Path
import re
import sqlite3
import sys
import unicodedata

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here / "lib-dxf"))
from rapidfuzz import fuzz, process

def tokens(text):
    flat = unicodedata.normalize("NFKD", text.casefold())
    return re.findall(r"[a-z0-9]+", "".join(c for c in flat if not unicodedata.combining(c)))

def search(query):
    stop = {"de","del","en","la","el","los","las","por","para","con","proyecto","planos","plano","archivo","archivos"}
    words = list(dict.fromkeys(t for t in tokens(query) if t not in stop))
    if not words:
        return "Indica una palabra o código de plano."
    if len(words)>16:
        return "Usa hasta 16 palabras de búsqueda."
    db = here.parent / "work/busqueda-solo-local.sqlite"
    results = []
    with sqlite3.connect(db.as_uri()+"?mode=ro", uri=True) as conn:
        for file,folder,metadata in conn.execute("SELECT ruta,carpeta,datos FROM planos"):
            name = Path(file).stem
            candidates = set(tokens(name+" "+folder+" "+(metadata or "")))
            matches = []
            for word in words:
                pool = candidates
                if any(c.isdigit() for c in word):
                    # Do not match a sheet code against a word or a different identifier family.
                    shape = re.sub(r"\d", "#", word)
                    pool = [t for t in candidates if re.sub(r"\d", "#", t)==shape]
                best = process.extractOne(word, sorted(pool), scorer=fuzz.ratio, score_cutoff=72)
                if not best:
                    break
                matches.append(best)
            if len(matches)==len(words):
                score = sum(m[1] for m in matches)/len(words)
                results.append((-score, name, file, [m[0] for m in matches]))
    if not results:
        return "Sin candidatos aproximados en el índice para "+query+"."
    results.sort()
    rows = ["Sugerencias por similitud de texto. Comprueba el código y la ruta antes de elegir."]
    # Show distinct matches before repeated transmittals for the same code.
    seen = set()
    for _,name,file,matched in results:
        key = tuple(matched),name
        if key in seen:
            continue
        seen.add(key)
        rows.append("Coincide con "+", ".join(matched)+" | "+file)
        if len(rows)==9:
            break
    return "\n".join(rows)

if __name__=="__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    print(search(sys.argv[1]))
