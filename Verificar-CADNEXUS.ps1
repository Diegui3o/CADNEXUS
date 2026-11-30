<#
.SYNOPSIS
    Verifica que CADNEXUS está correctamente instalado y operativo.

.DESCRIPTION
    Ejecuta 8 comprobaciones sobre la instalación actual:
      1. Archivos críticos presentes
      2. Runtimes portables responden
      3. Dependencias Python cargan
      4. runtime.json y mcp-cherry.json son válidos
      5. clave-local.txt es válido (32 hex)
      6. Modelo Qwen3 presente
      7. llama-server.exe presente
      8. Test de aceptación: revisión PD6005 produce 3 líneas

    Devuelve exit code 0 si todo OK, 1 si algo falla.

.EXAMPLE
    .\Verificar-CADNEXUS.ps1
#>

$ErrorActionPreference = 'Continue'
$raiz = Split-Path -Parent $MyInvocation.MyCommand.Path
$interfaz = Join-Path $raiz 'interfaz'
$work = Join-Path $raiz 'work'

# ─── Estado global ────────────────────────────────────────────────
$fallos = New-Object System.Collections.Generic.List[string]
$pasados = 0

function Test-Check {
    param(
        [string]$Nombre,
        [scriptblock]$Test
    )
    try {
        $resultado = & $Test
        if ($resultado -eq $true) {
            Write-Host "  [OK]   $Nombre" -ForegroundColor Green
            $script:pasados++
            return $true
        } else {
            Write-Host "  [FAIL] $Nombre" -ForegroundColor Red
            $script:fallos.Add($Nombre)
            return $false
        }
    } catch {
        Write-Host "  [FAIL] $Nombre  ($($_.Exception.Message))" -ForegroundColor Red
        $script:fallos.Add("$Nombre ($($_.Exception.Message))")
        return $false
    }
}

function Log-Seccion { param([string]$m) Write-Host "`n--- $m ---" -ForegroundColor Cyan }

# ══════════════════════════════════════════════════════════════════
Write-Host "`n========================================" -ForegroundColor Magenta
Write-Host " VERIFICACION DE CADNEXUS" -ForegroundColor Magenta
Write-Host " Raiz: $raiz" -ForegroundColor Magenta
Write-Host "========================================" -ForegroundColor Magenta

# ══════════════════════════════════════════════════════════════════
Log-Seccion "1. Archivos criticos"
# ══════════════════════════════════════════════════════════════════
Test-Check "interfaz/servidor-cad.py existe"      { Test-Path -LiteralPath (Join-Path $interfaz 'servidor-cad.py') }
Test-Check "interfaz/runtime.json existe"         { Test-Path -LiteralPath (Join-Path $interfaz 'runtime.json') }
Test-Check "interfaz/mcp-cherry.json existe"      { Test-Path -LiteralPath (Join-Path $interfaz 'mcp-cherry.json') }
Test-Check "interfaz/clave-local.txt existe"      { Test-Path -LiteralPath (Join-Path $interfaz 'clave-local.txt') }
Test-Check "interfaz/lib existe"                  { Test-Path -LiteralPath (Join-Path $interfaz 'lib') }
Test-Check "interfaz/chat-cad.cjs existe"         { Test-Path -LiteralPath (Join-Path $interfaz 'chat-cad.cjs') }

# ══════════════════════════════════════════════════════════════════
Log-Seccion "2. Runtimes portables"
# ══════════════════════════════════════════════════════════════════
$pythonExe = Join-Path $work 'python\python.exe'
$nodeExe   = Join-Path $work 'node\node.exe'

Test-Check "Python portable existe"               { Test-Path -LiteralPath $pythonExe }
Test-Check "Node portable existe"                 { Test-Path -LiteralPath $nodeExe }

Test-Check "Python responde (--version)"          {
    $v = & $pythonExe --version 2>&1
    $v -match '3\.12\.'
}
Test-Check "Node responde (--version)"            {
    $v = & $nodeExe --version 2>&1
    $v -match '^v24\.'
}

# ══════════════════════════════════════════════════════════════════
Log-Seccion "3. Dependencias Python"
# ══════════════════════════════════════════════════════════════════
$scriptPy = @"
import sys, site
sys.path.insert(0, r'$($interfaz -replace '\\','\\')\lib')
site.addsitedir(r'$($interfaz -replace '\\','\\')\lib')
mods = ['mcp', 'httpx', 'pydantic', 'pydantic_core', 'cryptography', 'win32api', 'pythoncom', 'uvicorn']
for m in mods:
    try:
        __import__(m)
        print(f'  {m}: OK')
    except Exception as e:
        print(f'  {m}: FAIL {e}')
"@
$tmpPy = Join-Path $work '_check_imports.py'
[IO.File]::WriteAllText($tmpPy, $scriptPy, [Text.UTF8Encoding]::new($false))
Test-Check "Import de mcp + pydantic_core + win32api" {
    $out = & $pythonExe -B $tmpPy 2>&1
    Write-Host $out
    -not ($out -match 'FAIL')
}
Remove-Item -LiteralPath $tmpPy -Force -ErrorAction SilentlyContinue

# ══════════════════════════════════════════════════════════════════
Log-Seccion "4. Configuraciones validas"
# ══════════════════════════════════════════════════════════════════
$runtimeCfg = $null
Test-Check "runtime.json parsea y tiene node + python + autocad_exe" {
    $script:runtimeCfg = Get-Content (Join-Path $interfaz 'runtime.json') -Raw | ConvertFrom-Json
    $script:runtimeCfg.node -and $script:runtimeCfg.python -and $script:runtimeCfg.autocad_exe
}

$mcpCfg = $null
Test-Check "mcp-cherry.json parsea y tiene mcpServers.IA-CAD.command" {
    $script:mcpCfg = Get-Content (Join-Path $interfaz 'mcp-cherry.json') -Raw | ConvertFrom-Json
    $script:mcpCfg.mcpServers.'IA-CAD'.command -ne $null
}

Test-Check "runtime.json node existe en este PC" {
    Test-Path -LiteralPath $script:runtimeCfg.node
}
Test-Check "runtime.json python existe en este PC" {
    Test-Path -LiteralPath $script:runtimeCfg.python
}
Test-Check "mcp-cherry.json command existe en este PC" {
    Test-Path -LiteralPath $script:mcpCfg.mcpServers.'IA-CAD'.command
}

# ══════════════════════════════════════════════════════════════════
Log-Seccion "5. Clave local"
# ══════════════════════════════════════════════════════════════════
Test-Check "clave-local.txt es 32 hex" {
    $c = [IO.File]::ReadAllText((Join-Path $interfaz 'clave-local.txt')).Trim()
    $c.Length -eq 32 -and $c -match '^[0-9a-f]{32}$'
}

# ══════════════════════════════════════════════════════════════════
Log-Seccion "6. Modelo Qwen3"
# ══════════════════════════════════════════════════════════════════
$gguf = Join-Path $work 'Qwen3-1.7B-Q4_K_M.gguf'
Test-Check "Modelo Qwen3 existe" {
    Test-Path -LiteralPath $gguf
}
Test-Check "Modelo Qwen3 > 1 GB" {
    (Get-Item -LiteralPath $gguf).Length -gt 1000000000
}

# ══════════════════════════════════════════════════════════════════
Log-Seccion "7. Runtime llama.cpp"
# ══════════════════════════════════════════════════════════════════
Test-Check "llama-server.exe existe" {
    Test-Path -LiteralPath (Join-Path $work 'llama\llama-server.exe')
}

# ══════════════════════════════════════════════════════════════════
Log-Seccion "8. Test de aceptacion (PD6005)"
# ══════════════════════════════════════════════════════════════════
Test-Check "servidor-cad.py --revisiones PD6005 devuelve 3 lineas" {
    $out = & $pythonExe (Join-Path $interfaz 'servidor-cad.py') --revisiones PD6005 2>&1
    $lineas = @($out | Where-Object { $_ -match 'revision' })
    Write-Host ($out | Out-String).Trim()
    if ($lineas.Count -eq 3) {
        return $true
    }
    throw "Se esperaban 3 lineas de revision, se obtuvieron $($lineas.Count)"
}

# ══════════════════════════════════════════════════════════════════
# Resumen final
# ══════════════════════════════════════════════════════════════════
$total = $pasados + $fallos.Count
Write-Host "`n========================================" -ForegroundColor Magenta
if ($fallos.Count -eq 0) {
    Write-Host " RESULTADO: TODO OK ($pasados/$total)" -ForegroundColor Green
    Write-Host "========================================" -ForegroundColor Magenta
    exit 0
} else {
    Write-Host " RESULTADO: $($fallos.Count) FALLOS / $total comprobaciones" -ForegroundColor Red
    Write-Host "========================================" -ForegroundColor Magenta
    Write-Host "`nFallos:" -ForegroundColor Red
    $fallos | ForEach-Object { "  - $_" } | Write-Host
    exit 1
}