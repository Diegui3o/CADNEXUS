from collections import Counter
from pathlib import Path
import hashlib
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory, NamedTemporaryFile

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here / "lib-dxf"))
import ezdxf

def local_path(file):
    from stat import FILE_ATTRIBUTE_REPARSE_POINT
    p=Path(file)
    roots=(here.parent/'Entrada-local',here.parent/'PROEYCTOS',here.parent/'work',
           Path.home()/'Documents/IA-CAD/Copias-locales',Path('D:/TEMPORAL/VER_DCS'))
    if '..' in p.parts or not any(p.is_relative_to(r) for r in roots):
        raise ValueError('Copia manualmente el DWG a C:/IA-CAD/Entrada-local.')
    for part in [*reversed(p.parents),p]:
        if part.lstat().st_file_attributes & FILE_ATTRIBUTE_REPARSE_POINT:
            raise ValueError('Se necesita una copia local ordinaria.')
    return p


def signature(file):
    local_path(file)
    with file.open("rb") as source:
        return hashlib.file_digest(source, "sha256").digest()


def source_file(name):
    if Path(name).name != name or not name.lower().endswith(".dwg"):
        raise ValueError("Nombre de plano incorrecto")
    original = here.parent / "PROEYCTOS" / "Ejemplo-02" / name
    return original


def read_drawing(original, digest):
    local_path(original)
    cache = here.parent / "work" / "capas-verificadas"
    cache.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=cache) as work:
        source = Path(work) / "consulta_lc.dwg"
        shutil.copyfile(original, source)
        if signature(source) != digest:
            raise ValueError("El DWG cambió durante la lectura. Repite la consulta.")
        dxf = source.with_suffix(".dxf")
        script = source.with_suffix(".scr")
        script.write_text(f'_.DXFOUT\n"{dxf.as_posix()}"\n\n_.QUIT\n_Y\n', encoding="ascii")
        engine = Path(r"C:\Program Files\Autodesk\AutoCAD LT 2027\accoreconsole.exe")
        subprocess.run([str(engine), "/i", str(source), "/s", str(script)], cwd=work,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=80,
                       creationflags=subprocess.CREATE_NO_WINDOW, check=True)
        return ezdxf.readfile(dxf)


def layers(name):
    original = source_file(name)
    digest = signature(original)
    cache = here.parent / "work" / "capas-verificadas"
    result = cache / (name + "." + digest.hex() + ".v1.txt")
    if result.exists():
        return result.read_text(encoding="utf-8")
    drawing = read_drawing(original, digest)
    counts = Counter(entity.dxf.layer.casefold() for layout in drawing.layouts
                     for entity in layout if entity.dxf.is_supported("layer"))
    rows = [f"{name} | {len(drawing.layers)} capas | ezdxf {ezdxf.__version__}"]
    for layer in drawing.layers:
        d = layer.dxf
        color = f"RGB #{d.true_color:06X}" if d.hasattr("true_color") else f"ACI {layer.color}"
        rows.append(f"{d.name} | {counts[d.name.casefold()]} entidades | {d.linetype} | {color}"
                    + (" | apagada" if layer.is_off() else "")
                    + (" | congelada" if layer.is_frozen() else "")
                    + (" | no imprime" if not d.plot else ""))
    output = "\n".join(rows)
    with NamedTemporaryFile(mode="w", dir=cache, delete=False, encoding="utf-8") as tmp:
        tmp.write(output)
    Path(tmp.name).replace(result)
    return output


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    print(layers(sys.argv[1]))
