param([ValidatePattern('^\d{3}$')][string]$Modulo)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$raiz=Split-Path $PSScriptRoot
$reporte=& node (Join-Path $raiz 'anomalias-trz.cjs') --decision $Modulo
if($LASTEXITCODE){throw 'Referencia no disponible'}
$p=@($reporte | Where-Object {$_ -cmatch '^Proponer \['})
if(!$p.Count){Write-Output 'Sin correcciones para aprobar';return}
Add-Type -AssemblyName PresentationFramework
if([Windows.MessageBox]::Show(("Crear copia local corregida del 2001 TRZ?`n"+($p -join "`n")),'IA-CAD','YesNo','Question','No') -ne 'Yes'){Write-Output 'Propuesta descartada';return}
. (Join-Path $raiz 'aplicar-siglas.ps1')
Aplicar-SiglasTrz $p $raiz
