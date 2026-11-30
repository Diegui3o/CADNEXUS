import hashlib
import json
import msvcrt
import os
from pathlib import Path
import re
import secrets
import shutil
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory

base = Path.home()/'Documents/IA-CAD/Copias-locales/D'
name = 'TRZ-J-2001_AB_ACTUALIZADO'
backup = base/'Trabajo-TEMPORAL-P2nRcS/Respaldo'/(name+'.dwg')
signature = '956d06a4deed6e866b1566f39c101fb6643319f8b9ce005594a65473858123ea'
labels = {'9792EE':'007-IDC2','9792EF':'007-IDC1'}
core = Path(os.environ['ProgramFiles'])/'Autodesk/AutoCAD LT 2027/accoreconsole.exe'

def local(p):
    for part in [*reversed(p.parents),p]:
        if part.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise ValueError('Ruta redirigida. Se requiere una copia local.')
    return p

def digest(p):
    with local(p).open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()

def run_core(file,lines):
    script=file.parent/'orden.scr'
    script.write_text('\n'.join(lines)+'\n',encoding='ascii')
    subprocess.run([str(core),'/i',str(file),'/s',str(script)],cwd=file.parent,
                   stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True,timeout=75,
                   creationflags=subprocess.CREATE_NO_WINDOW)

def inspect(file,family):
    receipt=file.parent/'lectura.txt'
    receipt.unlink(missing_ok=True)
    lines=['(setq f (open "'+receipt.as_posix()+'" "w"))']
    for handle in labels:
        lines.append('(setq d (entget (handent "'+handle+'"))) (if (= (cdr (assoc 0 d)) "MTEXT") (write-line (cdr (assoc 1 d)) f))')
    run_core(file,[*lines,'(close f)','_.QUIT','_N'])
    if receipt.read_text(encoding='ascii').splitlines()!=['SE031-'+family+'-'+s for s in labels.values()]:
        raise ValueError('Los dos rótulos no coinciden con los valores esperados.')

def prepare():
    if digest(backup)!=signature: raise ValueError('El respaldo local cambió.')
    code=secrets.token_hex(4).upper()
    folder=base/('Trabajo-TRZ007-'+code)
    folder.mkdir()
    target=folder/(name+'_lc.dwg')
    shutil.copyfile(backup,target)
    with TemporaryDirectory(dir=folder) as tmp:
        stage=Path(tmp)/target.name
        shutil.copyfile(target,stage)
        inspect(stage,'AMI2')
    if digest(target)!=signature: raise ValueError('La copia cambió durante la lectura.')
    return ('Propuesta '+code+' para '+str(target)+'\n'+
            '\n'.join(h+' | SE031-AMI2-'+s+' → SE031-AIM2-'+s for h,s in labels.items())+
            '\nSi estás de acuerdo, escribe: APRUEBO '+code)

def apply(code):
    if not re.fullmatch('[0-9A-F]{8}',code): raise ValueError('Código de propuesta inválido.')
    folder=local(base/('Trabajo-TRZ007-'+code))
    target=folder/(name+'_lc.dwg')
    with (folder/'aprobacion.lock').open('a+b') as lock:
        lock.seek(0)
        msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
        receipt=folder/'verificacion.json'
        initial=digest(target)
        if receipt.exists() and json.loads(local(receipt).read_text())['sha256']==initial:
            return 'Ya aplicada y verificada: '+str(target)
        if initial!=signature or digest(backup)!=signature:
            raise ValueError('Cambió la copia o el respaldo. Solicita una propuesta nueva.')
        with TemporaryDirectory(dir=folder) as tmp:
            stage=Path(tmp)/target.name
            shutil.copyfile(target,stage)
            inspect(stage,'AMI2')
            lines=['(setq ok T)']
            for h,s in labels.items():
                lines.append('(setq d (entget (handent "'+h+'"))) (if (not (entmod (subst (cons 1 "SE031-AIM2-'+s+'") (assoc 1 d) d))) (setq ok nil))')
            run_core(stage,[*lines,'(if ok (command "_.QSAVE"))','_.QUIT','_N'])
            inspect(stage,'AIM2')
            if digest(target)!=signature or digest(backup)!=signature:
                raise ValueError('Cambió el destino durante la verificación.')
            verified=digest(stage)
            proof=Path(tmp)/'verificacion.json'
            proof.write_text(json.dumps(dict(propuesta=code,archivo=str(target),sha256=verified,
                                             antes=signature,entidades=labels),indent=2))
            os.replace(proof,receipt)
            os.replace(stage,target)
        if digest(target)!=verified: raise ValueError('La firma final requiere revisión.')
        return 'Guardado y verificado al reabrir: '+str(target)+'\n'+'\n'.join(h+' SE031-AIM2-'+s for h,s in labels.items())

if __name__=='__main__':
    sys.stdout.reconfigure(encoding='utf8')
    try:
        print(prepare() if sys.argv[1]=='proponer' else apply(sys.argv[1]))
    except (OSError,ValueError,subprocess.SubprocessError) as e:
        print('Operación detenida: '+str(e))
