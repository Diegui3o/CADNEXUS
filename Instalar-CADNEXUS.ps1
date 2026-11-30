<#
.SYNOPSIS
    Instalador reproducible de CADNEXUS.

.DESCRIPTION
    Prepara un PC Windows limpio para ejecutar CADNEXUS:
      1. Descarga (o copia) runtimes portables: Python 3.12.10 + Node 24.22.3
      2. Descomprime (o copia) el paquete de datos: modelo Qwen3, llama.cpp,
         Cherry Studio, librerías Python.
      3. Genera clave-local.txt aleatoria (32 hex).
      4. Reescribe runtime.json y mcp-cherry.json con rutas absolutas.
      5. Detecta AutoCAD LT 2024-2027 y actualiza autocad_exe.
      6. Ejecuta Verificar-CADNEXUS.ps1 si está presente.

.PARAMETER Origen
    Local    = usa work/ y interfaz/lib/ ya existentes (reparar in-place).
    DatosZip = descarga runtimes + lee CADNEXUS-datos-*.zip desde el directorio.
    Offline  = lee runtimes y datos desde una carpeta offline indicada por -RutaOffline.

.PARAMETER RutaOffline
    Ruta a la carpeta con python-3.12.10-embed-amd64.zip, node-v24.22.3-win-x64.exe
    y CADNEXUS-datos-*.zip (solo para -Origen Offline).

.EXAMPLE
    .\Instalar-CADNEXUS.ps1 -Origen Local
    .\Instalar-CADNEXUS.ps1 -Origen DatosZip
    .\Instalar-CADNEXUS.ps1 -Origen Offline -RutaOffline D:\CADNEXUS-offline
#>

param(
    [ValidateSet('Local','DatosZip','Offline')]
    [string]$Origen = 'Local',

    [string]$RutaOffline = ''
)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $MyInvocation.MyCommand.Path
$interfaz = Join-Path $raiz 'interfaz'
$work = Join-Path $raiz 'work'

# ─── Constantes verificadas ───────────────────────────────────────
$PYTHON_URL    = 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip'
$PYTHON_SHA256 = '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3'
$NODE_URL      = 'https://nodejs.org/dist/v24.22.3/win-x64/node.exe'
$NODE_SHA256   = '86fc4785327db5f5c7558dc6156c543b433c313e813a222e088086222ab4afa6'
$NODE_VERSION  = 'v24.22.3'

# ─── Utilidades de log ────────────────────────────────────────────
function Log-Info  ($m) { Write-Host "[INFO]  $m" -ForegroundColor Cyan }
function Log-Ok    ($m) { Write-Host "[ OK ]  $m" -ForegroundColor Green }
function Log-Warn  ($m) { Write-Host "[WARN]  $m" -ForegroundColor Yellow }
function Log-Error ($m) { Write-Host "[FAIL]  $m" -ForegroundColor Red }
function Log-Paso  ($m) { Write-Host "`n=== $m ===" -ForegroundColor Magenta }

function Descargar-Verificado {
    param(
        [string]$Url,
        [string]$Destino,
        [string]$Sha256Esperado
    )
    if (Test-Path -LiteralPath $Destino) {
        $hashActual = (Get-FileHash -LiteralPath $Destino -Algorithm SHA256).Hash.ToLower()
        if ($hashActual -eq $Sha256Esperado) {
            Log-Ok "Ya existe y coincide: $Destino"
            return
        }
        Log-Warn "Existe pero el hash no coincide, redescargando: $Destino"
        Remove-Item -LiteralPath $Destino -Force
    }
    Log-Info "Descargando $Url"
    $tmp = "$Destino.part"
    Invoke-WebRequest -Uri $Url -OutFile $tmp -UseBasicParsing
    $hash = (Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash.ToLower()
    if ($hash -ne $Sha256Esperado) {
        Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
        throw "SHA256 no coincide para $Url`n  esperado: $Sha256Esperado`n  obtenido: $hash"
    }
    Move-Item -LiteralPath $tmp -Destination $Destino -Force
    Log-Ok "Descargado y verificado: $Destino"
}

function Generar-ClaveLocal {
    param([string]$Destino)
    $bytes = New-Object byte[] 16
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $clave = [BitConverter]::ToString($bytes).Replace('-','').ToLower()
    [IO.File]::WriteAllText($Destino, $clave, [Text.UTF8Encoding]::new($false))
    Log-Ok "Generada clave local: $Destino"
}

function Detectar-AutoCAD {
    $versiones = @('2027','2026','2025','2024')
    foreach ($v in $versiones) {
        $ruta = "C:\Program Files\Autodesk\AutoCAD LT $v\acadlt.exe"
        if (Test-Path -LiteralPath $ruta) {
            Log-Ok "AutoCAD LT $v encontrado en: $ruta"
            return $ruta
        }
    }
    Log-Warn "No se detectó AutoCAD LT 2024-2027. Se usará la ruta esperada de LT 2027 como fallback."
    return 'C:\Program Files\Autodesk\AutoCAD LT 2027\acadlt.exe'
}

function Escribir-RuntimeJson {
    param(
        [string]$PythonExe,
        [string]$NodeExe,
        [string]$AutoCADExe
    )
    $obj = [ordered]@{
        node        = $NodeExe
        python      = $PythonExe
        autocad_exe = $AutoCADExe
    }
    $json = $obj | ConvertTo-Json -Depth 3
    $destino = Join-Path $interfaz 'runtime.json'
    [IO.File]::WriteAllText($destino, $json, [Text.UTF8Encoding]::new($false))
    Log-Ok "runtime.json reescrito"
}

function Escribir-McpCherryJson {
    param(
        [string]$PythonExe,
        [string]$ServidorPy
    )
    $obj = @{
        mcpServers = @{
            'IA-CAD' = @{
                command = $PythonExe
                args    = @($ServidorPy)
                type    = 'stdio'
            }
        }
    }
    $json = $obj | ConvertTo-Json -Depth 5
    $destino = Join-Path $interfaz 'mcp-cherry.json'
    [IO.File]::WriteAllText($destino, $json, [Text.UTF8Encoding]::new($false))
    Log-Ok "mcp-cherry.json reescrito"
}

# ══════════════════════════════════════════════════════════════════
# 0. Comprobaciones iniciales
# ══════════════════════════════════════════════════════════════════
Log-Paso "0. Comprobaciones iniciales"
if (-not (Test-Path -LiteralPath $raiz))              { throw "Raíz no encontrada: $raiz" }
if (-not (Test-Path -LiteralPath $interfaz))          { throw "No existe $interfaz" }
if (-not (Test-Path -LiteralPath (Join-Path $interfaz 'servidor-cad.py'))) {
    throw "Falta interfaz\servidor-cad.py — ¿estás ejecutando desde el repo clonado?"
}
New-Item -ItemType Directory -Force -Path $work | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $work 'python') | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $work 'node')   | Out-Null
Log-Ok "Directorios base preparados"

# ══════════════════════════════════════════════════════════════════
# 1. Runtimes portables
# ══════════════════════════════════════════════════════════════════
Log-Paso "1. Runtimes portables (Python + Node)"
$pythonExe = Join-Path $work 'python\python.exe'
$nodeExe   = Join-Path $work 'node\node.exe'

switch ($Origen) {
    'Local' {
        if (-not (Test-Path -LiteralPath $pythonExe)) {
            throw "Modo Local requiere $pythonExe ya existente"
        }
        if (-not (Test-Path -LiteralPath $nodeExe)) {
            throw "Modo Local requiere $nodeExe ya existente"
        }
        Log-Ok "Modo Local: usando runtimes existentes"
    }
    'DatosZip' {
        $tmp = Join-Path $work '_tmp'
        New-Item -ItemType Directory -Force -Path $tmp | Out-Null
        $pyZip  = Join-Path $tmp 'python-3.12.10-embed-amd64.zip'
        $nodeBin = Join-Path $tmp 'node-v24.22.3-win-x64.exe'
        Descargar-Verificado -Url $PYTHON_URL -Destino $pyZip  -Sha256Esperado $PYTHON_SHA256
        Descargar-Verificado -Url $NODE_URL   -Destino $nodeBin -Sha256Esperado $NODE_SHA256
        Log-Info "Descomprimiendo Python embeddable..."
        Expand-Archive -LiteralPath $pyZip -DestinationPath (Join-Path $work 'python') -Force
        Copy-Item -LiteralPath $nodeBin -Destination $nodeExe -Force
        Remove-Item -LiteralPath $tmp -Recurse -Force
        Log-Ok "Runtimes instalados"
    }
    'Offline' {
        if (-not $RutaOffline) { throw "Modo Offline requiere -RutaOffline <carpeta>" }
        if (-not (Test-Path -LiteralPath $RutaOffline)) { throw "No existe $RutaOffline" }
        $pyZip   = Join-Path $RutaOffline 'python-3.12.10-embed-amd64.zip'
        $nodeBin = Join-Path $RutaOffline 'node-v24.22.3-win-x64.exe'
        if (-not (Test-Path -LiteralPath $pyZip))   { throw "Falta $pyZip" }
        if (-not (Test-Path -LiteralPath $nodeBin)) { throw "Falta $nodeBin" }
        $hPy = (Get-FileHash -LiteralPath $pyZip   -Algorithm SHA256).Hash.ToLower()
        $hNo = (Get-FileHash -LiteralPath $nodeBin -Algorithm SHA256).Hash.ToLower()
        if ($hPy -ne $PYTHON_SHA256) { throw "SHA256 de $pyZip no coincide" }
        if ($hNo -ne $NODE_SHA256)   { throw "SHA256 de $nodeBin no coincide" }
        Log-Info "Descomprimiendo Python embeddable..."
        Expand-Archive -LiteralPath $pyZip -DestinationPath (Join-Path $work 'python') -Force
        Copy-Item -LiteralPath $nodeBin -Destination $nodeExe -Force
        Log-Ok "Runtimes instalados desde offline"
    }
}

# Verificar que ambos ejecutables funcionan
$pyv = & $pythonExe --version 2>&1
$nov = & $nodeExe --version 2>&1
Log-Ok "Python: $pyv"
Log-Ok "Node:   $nov"

# ══════════════════════════════════════════════════════════════════
# 2. Datos (modelo, llama.cpp, Cherry Studio, librerías Python)
# ══════════════════════════════════════════════════════════════════
Log-Paso "2. Paquete de datos (modelo, llama.cpp, Cherry Studio, libs)"
$necesitaDatos = $true
if ($Origen -eq 'Local') {
    # En modo Local, comprobar que ya están
    $ok = (Test-Path (Join-Path $work 'llama\llama-server.exe')) -and
          (Test-Path (Join-Path $work 'Qwen3-1.7B-Q4_K_M.gguf')) -and
          (Test-Path (Join-Path $interfaz 'lib'))
    if ($ok) {
        Log-Ok "Modo Local: datos ya presentes, no se toca nada"
        $necesitaDatos = $false
    } else {
        throw "Modo Local pero faltan datos. Usa -Origen DatosZip u Offline."
    }
}

if ($necesitaDatos) {
    $datosZip = $null
    if ($Origen -eq 'DatosZip') {
        $candidatos = Get-ChildItem -LiteralPath $raiz -Filter 'CADNEXUS-datos-*.zip' -File -ErrorAction SilentlyContinue
        if ($candidatos.Count -eq 0) {
            throw "No se encuentra CADNEXUS-datos-*.zip en $raiz. Descárgalo desde GitHub Releases."
        }
        if ($candidatos.Count -gt 1) {
            throw "Hay más de un CADNEXUS-datos-*.zip. Deja solo uno."
        }
        $datosZip = $candidatos[0].FullName
    } elseif ($Origen -eq 'Offline') {
        $candidatos = Get-ChildItem -LiteralPath $RutaOffline -Filter 'CADNEXUS-datos-*.zip' -File -ErrorAction SilentlyContinue
        if ($candidatos.Count -eq 0) { throw "No se encuentra CADNEXUS-datos-*.zip en $RutaOffline" }
        $datosZip = $candidatos[0].FullName
    }

    Log-Info "Descomprimiendo $datosZip ..."
    # El zip contiene work/ e interfaz/lib/ (con rutas relativas)
    Expand-Archive -LiteralPath $datosZip -DestinationPath $raiz -Force
    Log-Ok "Datos descomprimidos en $raiz"

    # Comprobación post-descompresión
    if (-not (Test-Path (Join-Path $work 'llama\llama-server.exe'))) { throw "Falta work\llama\llama-server.exe tras descomprimir" }
    if (-not (Test-Path (Join-Path $work 'Qwen3-1.7B-Q4_K_M.gguf'))) { throw "Falta work\Qwen3-1.7B-Q4_K_M.gguf tras descomprimir" }
    if (-not (Test-Path (Join-Path $interfaz 'lib')))                  { throw "Falta interfaz\lib tras descomprimir" }
    Log-Ok "Datos verificados"
}

# ══════════════════════════════════════════════════════════════════
# 3. Clave local
# ══════════════════════════════════════════════════════════════════
Log-Paso "3. Clave local"
$clavePath = Join-Path $interfaz 'clave-local.txt'
if (Test-Path -LiteralPath $clavePath) {
    $actual = [IO.File]::ReadAllText($clavePath).Trim()
    if ($actual.Length -eq 32 -and $actual -match '^[0-9a-f]{32}$') {
        Log-Ok "clave-local.txt ya existe y es válida (32 hex)"
    } else {
        Log-Warn "clave-local.txt existe pero no es válida, regenerando"
        Generar-ClaveLocal -Destino $clavePath
    }
} else {
    Generar-ClaveLocal -Destino $clavePath
}

# ══════════════════════════════════════════════════════════════════
# 4. Configuraciones (runtime.json, mcp-cherry.json)
# ══════════════════════════════════════════════════════════════════
Log-Paso "4. Configuraciones"
$autoCadExe = Detectar-AutoCAD
Escribir-RuntimeJson -PythonExe $pythonExe -NodeExe $nodeExe -AutoCADExe $autoCadExe
Escribir-McpCherryJson -PythonExe $pythonExe -ServidorPy (Join-Path $interfaz 'servidor-cad.py')

# ══════════════════════════════════════════════════════════════════
# 5. Verificación
# ══════════════════════════════════════════════════════════════════
Log-Paso "5. Verificación automática"
$verif = Join-Path $raiz 'Verificar-CADNEXUS.ps1'
if (Test-Path -LiteralPath $verif) {
    Log-Info "Ejecutando Verificar-CADNEXUS.ps1..."
    & $verif
} else {
    Log-Warn "No se encontró Verificar-CADNEXUS.ps1. Prueba manual rápida:"
    & $pythonExe (Join-Path $interfaz 'servidor-cad.py') --revisiones PD6005
}

Log-Paso "Instalación finalizada"
Log-Ok "CADNEXUS listo en: $raiz"
Log-Info "Siguientes pasos:"
Log-Info "  1. Abre Proyecto-Puente-LT\PASOS.txt para el puente AutoCAD"
Log-Info "  2. Ejecuta interfaz\iniciar-motor.ps1 para arrancar la IA"
Log-Info "  3. Abre interfaz\Cherry-Studio-2.2.3-win-x64-portable.exe"