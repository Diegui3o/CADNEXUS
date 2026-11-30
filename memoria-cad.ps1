param([ValidateSet('consultar','ensenar')][string]$Accion='consultar',
      [string]$Ambito='TRZ-J-5001', [string]$Termino)
$ErrorActionPreference='Stop'
$dir=Join-Path $PSScriptRoot 'memoria'
[IO.Directory]::CreateDirectory($dir) | Out-Null
function Leer-Memoria {
    foreach ($archivo in Get-ChildItem -LiteralPath $dir -Filter '*.json' -File) {
        Get-Content -LiteralPath $archivo.FullName -Encoding UTF8 -Raw | ConvertFrom-Json
    }
}
if ($Accion -eq 'ensenar') {
    $entrada=Read-Host "Plano o proyecto [Enter para $Ambito]"
    if ($entrada.Trim()) { $Ambito=$entrada.Trim() }
    if (!$Termino) { $Termino=Read-Host 'Que termino o campo quieres explicar?' }
    $nota=Read-Host 'Que debe recordar en este plano o proyecto?'
    if (!$Termino.Trim() -or !$nota.Trim()) { throw 'Falta el termino o la explicacion.' }
    Write-Host "Guardar en [$Ambito] $Termino = $nota"
    if ((Read-Host 'Confirmas? [S/N]') -ne 'S') { Write-Host 'Cancelado.'; return }
    $id=[guid]::NewGuid().ToString()
    $archivo=Join-Path $dir "$id.json"
    $dato=[ordered]@{ambito=$Ambito.Trim();termino=$Termino.Trim();nota=$nota.Trim();fuente='Explicacion confirmada por el usuario';fechaUtc=[DateTime]::UtcNow.ToString('o')}
    $dato | ConvertTo-Json | Set-Content -LiteralPath "$archivo.tmp" -Encoding utf8
    [IO.File]::Move("$archivo.tmp",$archivo)
    Write-Host 'Guardado.'
} else {
    $coinciden=@(Leer-Memoria | Where-Object { $_.ambito -eq $Ambito -and (!$Termino -or $_.termino -eq $Termino) } | Sort-Object fechaUtc -Descending)
    if (!$coinciden.Count) { Write-Host "Sin registros para [$Ambito] $Termino"; return }
    $coinciden | Format-List ambito,termino,nota,fuente,fechaUtc
}
