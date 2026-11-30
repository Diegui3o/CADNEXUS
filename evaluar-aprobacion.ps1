$ErrorActionPreference='Stop'
$mensaje='aplica solo las correcciones de sigla'
$chat=Join-Path $PSScriptRoot 'Asistente-CAD.cmd'
$salida=@($mensaje,'compara el modulo 008 del TRZ','compara el modulo 008 en la copia _lc',$mensaje,'/salir') | & $chat | Out-String
if(([regex]::Matches($salida,'No hay correcciones de sigla pendientes')).Count -ne 2){throw 'Fallo al descartar una aprobación sin propuesta vigente.'}
if($salida -match 'Guardado y verificado al reabrir'){throw 'Se ejecutó una edición inesperada.'}
Write-Output 'PASA aprobación sin propuesta y aprobación tras cambiar de copia'
$propuestas=@([regex]::Matches($salida,'(?m)^Proponer \[([^\]]+)\]: (\S+) -> (\S+)') | ForEach-Object {$_.Groups[2].Value+' -> '+$_.Groups[3].Value})
$esperadas=@('SE031-AMI2-008-IDC2 -> SE031-AIM2-008-IDC2','SE031-AMI2-008-IDC1 -> SE031-AIM2-008-IDC1')
if($propuestas.Count -ne 2 -or (Compare-Object $propuestas $esperadas)){throw 'La propuesta no conserva exactamente los canales.'}
Write-Output 'PASA propuesta limitada a las dos siglas del módulo 008'
. (Join-Path $PSScriptRoot 'aplicar-siglas.ps1')
try {
    Aplicar-SiglasTrz @('Proponer [979318]: SE031-AMI2-008-IDC2 -> SE031-AIM2-008-IDC1') $PSScriptRoot
    throw 'Se aceptó una renumeración.'
} catch {if($_.Exception.Message -ne 'La propuesta excede el cambio de sigla.'){throw}}
Write-Output 'PASA rechazo de renumeración antes de crear el DWG'
