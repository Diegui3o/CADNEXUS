param([int]$Padre, [switch]$UnaVez, [string]$Sesion=$Padre)
. (Join-Path $PSScriptRoot 'revision-cad.ps1')
$ErrorActionPreference='Stop'
$q=Join-Path $PSScriptRoot 'work\puente-lt'
$previa = Get-ChildItem -LiteralPath $q -Filter '*.seleccion' -File | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
$ultimo=$previa.Name
while(Get-Process -Id $Padre -ErrorAction SilentlyContinue) {
    $sel=Get-ChildItem -LiteralPath $q -Filter '*.seleccion' -File | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
    if ($sel -and $sel.Name -ne $ultimo) {
        $ultimo=$sel.Name
        $base=Join-Path $q ([guid]::NewGuid().ToString())
        ConvertTo-Json -InputObject @(@{role='user';content='Que cambio aqui?'}) | Set-Content -LiteralPath "$base.tmp" -Encoding utf8
        [IO.File]::Move("$base.tmp","$base.chat")
        $limite=[datetime]::UtcNow.AddMinutes(2)
        while (!(Test-Path -LiteralPath "$base.respuesta") -and [datetime]::UtcNow -lt $limite) {
            if (!(Get-Process -Id $Padre -ErrorAction SilentlyContinue)){return}
            Start-Sleep -Milliseconds 250
        }
        if (Test-Path -LiteralPath "$base.respuesta") {
            Write-Host "`nAutoCAD > Seleccion recibida"
            Publicar-ConsultaVisible $q $Sesion $base
            Write-Host ([IO.File]::ReadAllText("$base.respuesta"))
        } else { Write-Host 'La consulta de seleccion no respondio a tiempo.' }
    }
    if ($UnaVez){return}
    Start-Sleep -Milliseconds 750
}
