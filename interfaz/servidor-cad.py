from pathlib import Path
import sys,subprocess,re,json
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here/'lib'))
import site; site.addsitedir(str(here/'lib'))
from mcp.server.fastmcp import FastMCP
mcp=FastMCP("IA-CAD")
node=json.loads((here/'runtime.json').read_text(encoding='utf-8-sig'))['node']
def run(args):
    p=subprocess.run(args,cwd=here.parent,capture_output=True,encoding='utf8',errors='replace',timeout=600,creationflags=subprocess.CREATE_NO_WINDOW)
    if p.returncode: raise ValueError("Herramienta local no disponible")
    return p.stdout.strip()
def ident(s,pat):
    if not re.fullmatch(pat,s.upper()):raise ValueError("Identificador incorrecto")
    return s.upper()
@mcp.tool()
def seguir_trazo(plano:str,entidad:str)->str:
    """Sigue un cable con su identificador en un plano IN o PD de Ejemplo-02. Devuelve equipo y contactos."""
    return run([node,'capas-plano.cjs',ident(plano,r'(IN|PD)\d{4}'),'--trazo='+ident(entidad,r'[A-F0-9]{1,16}')])
@mcp.tool()
def consultar_revisiones_cajetin(plano:str)->str:
    """Consulta las revisiones de un plano en los cajetines de Ejemplo-02. Por ejemplo, plano='PD6005'."""
    import hashlib
    codigo = ident(plano.strip(), r'(IN|PD)\d{4}')
    carpeta = here.parent / 'PROEYCTOS' / 'Ejemplo-02'
    inventario = json.loads((carpeta / 'Inventario-cajetines.json').read_text(encoding='utf-8-sig'))
    filas = []
    for documento in inventario['planos']:
        cajetines = [c for c in documento['cajetines']
                     if (c['datos'].get('codigo', {}).get('valor') or '').upper().split('-')[-1] == codigo]
        if not cajetines:
            continue
        archivo = documento['archivo']
        with (carpeta / archivo).open('rb') as fuente:
            if hashlib.file_digest(fuente, 'sha256').hexdigest() != documento['sha256']:
                filas.append(f'{archivo}: pendiente de relectura.')
                continue
        for cajetin in cajetines:
            revision = cajetin['datos'].get('revision', {}).get('valor')
            filas.append(f"{archivo} | cajetin {cajetin['insercion']} | revision {revision or 'sin identificar'}")
    return '\n'.join(filas) or f'Sin coincidencias para {codigo} en el inventario de Ejemplo-02.'

@mcp.tool()
def buscar_planos(palabras:str)->str:
    """Busca planos solo en las carpetas locales autorizadas. Si faltan, solicita una copia manual."""
    if not 0<len(palabras.strip())<=240:raise ValueError("Indica palabras clave")
    return run([node,'buscar-palabras.cjs',palabras])
@mcp.tool()
def revisar_modulo(modulo:str)->str:
    """Revisa las siglas y canales del módulo TRZ indicado por tres dígitos."""
    return run([node,'anomalias-trz.cjs','--decision',ident(modulo,r'\d{3}')])
@mcp.tool()
def solicitar_correccion_siglas(modulo:str)->str:
    """Solicita aprobación humana en Windows para corregir siglas en una copia _lc."""
    return run(['powershell.exe','-NoProfile','-ExecutionPolicy','RemoteSigned','-File',str(here/'aprobar.ps1'),ident(modulo,r'\d{3}')])

@mcp.tool()
def buscar_archivo(patron: str) -> str:
    """Busca archivos por nombre o patron en C:\\IA-CAD, Documentos\\IA-CAD y SynologyDrive."""
    import glob, os
    bases = [
        r"C:\IA-CAD",
        r"C:\Users\Rafael\Documents\IA-CAD",
        r"C:\Users\Rafael\SynologyDrive1",
    ]
    resultados = []
    for base in bases:
        if not os.path.isdir(base):
            continue
        for ruta in glob.glob(os.path.join(base, "**", f"*{patron}*"), recursive=True):
            if os.path.isfile(ruta):
                resultados.append(ruta)
    if not resultados:
        return f"Sin coincidencias para '{patron}'"
    return "\n".join(resultados[:100])
if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--revisiones':
        sys.stdout.reconfigure(encoding='utf-8')
        print(consultar_revisiones_cajetin(sys.argv[2]))
    else:
        mcp.run(transport='stdio')
