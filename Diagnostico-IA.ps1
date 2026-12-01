<#
.SYNOPSIS
    Diagnostico rapido de CADNEXUS (IA local).
#>

$raiz = Split-Path -Parent $PSScriptRoot
Write-Host "`n========================================" -ForegroundColor Magenta
Write-Host " DIAGNOSTICO CADNEXUS - IA LOCAL" -ForegroundColor Magenta
Write-Host "========================================" -ForegroundColor Magenta

Write-Host "`n[1] Procesos activos:" -ForegroundColor Cyan
foreach ($p in @("llama-server", "node", "python")) {
    $procs = Get-Process -Name $p -ErrorAction SilentlyContinue
    if ($procs) { Write-Host ("  [OK] {0} ({1})" -f $p, $procs.Count) -ForegroundColor Green }
    else        { Write-Host ("  [!!] {0} DETENIDO" -f $p) -ForegroundColor Red }
}

Write-Host "`n[2] Puertos:" -ForegroundColor Cyan
foreach ($puerto in @(18421, 18422)) {
    $conn = Get-NetTCPConnection -LocalPort $puerto -ErrorAction SilentlyContinue
    if ($conn) { Write-Host ("  [OK] {0}" -f $puerto) -ForegroundColor Green }
    else        { Write-Host ("  [!!] {0} LIBRE" -f $puerto) -ForegroundColor Red }
}

Write-Host "`n[3] Prueba de motor Qwen3 (18421):" -ForegroundColor Cyan
$clave = [IO.File]::ReadAllText((Join-Path $raiz "interfaz\clave-local.txt")).Trim()
$body = @{ model="qwen-iacad"; messages=@(@{role="user";content="ping"}); max_tokens=10 } | ConvertTo-Json -Depth 5
try {
    $r = Invoke-RestMethod "http://127.0.0.1:18421/v1/chat/completions" -Method POST `
        -Headers @{Authorization="Bearer $clave";"Content-Type"="application/json"} `
        -Body $body -TimeoutSec 15
    $txt = $r.choices[0].message.content
    if ($txt.Length -gt 50) { $txt = $txt.Substring(0,50) + "..." }
    Write-Host ("  [OK] " + $txt) -ForegroundColor Green
} catch {
    Write-Host ("  [!!] $($_.Exception.Message)") -ForegroundColor Red
}

Write-Host "`n[4] Prueba de chat-cad (18422):" -ForegroundColor Cyan
try {
    $r2 = Invoke-RestMethod "http://127.0.0.1:18422/v1/chat/completions" -Method POST `
        -Headers @{Authorization="Bearer $clave";"Content-Type"="application/json"} `
        -Body $body -TimeoutSec 15
    $txt = $r2.choices[0].message.content
    if ($txt.Length -gt 50) { $txt = $txt.Substring(0,50) + "..." }
    Write-Host ("  [OK] " + $txt) -ForegroundColor Green
} catch {
    Write-Host ("  [!!] $($_.Exception.Message)") -ForegroundColor Red
}

Write-Host "`n[5] Ultimas 5 lineas de motor.log:" -ForegroundColor Cyan
$log = Join-Path $raiz "interfaz\motor.log"
if (Test-Path $log) {
    Get-Content $log -Tail 5 | ForEach-Object { "  $_" }
}

Write-Host "`n========================================" -ForegroundColor Magenta
Write-Host " Si todo [OK], reinicia Cherry Studio." -ForegroundColor Magenta
Write-Host " Si algo [!!], reinicia motor:" -ForegroundColor Magenta
Write-Host "   Get-Process llama-server,node,python -EA SilentlyContinue | Stop-Process -Force" -ForegroundColor Yellow
Write-Host "   .\interfaz\iniciar-motor.ps1" -ForegroundColor Yellow
Write-Host "========================================" -ForegroundColor Magenta