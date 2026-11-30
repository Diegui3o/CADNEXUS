param([string]$Prueba, [switch]$SoloMotor)
. (Join-Path $PSScriptRoot 'revision-cad.ps1')
$ErrorActionPreference = 'Stop'
$cola = Join-Path $PSScriptRoot 'work\puente-lt'
[IO.Directory]::CreateDirectory($cola) | Out-Null
$nombre = 'Local\IA-CAD-Qwen-Agente'
function Motor-Activo {
    $mutex = $null
    try { $mutex = [Threading.Mutex]::OpenExisting($nombre); return $true }
    catch [Threading.WaitHandleCannotBeOpenedException] { return $false }
    finally { if ($mutex) { $mutex.Dispose() } }
}
if (!(Motor-Activo)) {
    $script = Join-Path $PSScriptRoot 'outputs\probar-ia-local.ps1'
    Start-Process "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -ArgumentList "-NoProfile -ExecutionPolicy RemoteSigned -File `"$script`" -Herramientas -OrdenesLT" -WindowStyle Hidden
}
$sesionRevision = [guid]::NewGuid().ToString()
if ($SoloMotor) { return }
if (!$Prueba -and [Environment]::UserInteractive -and ![Console]::IsInputRedirected) {
    $watch = Join-Path $PSScriptRoot 'avisar-seleccion.ps1'
    $notificador = Start-Process "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoNewWindow -PassThru -ArgumentList "-NoProfile -ExecutionPolicy RemoteSigned -File `"$watch`" -Padre $PID -Sesion $sesionRevision"
}
Write-Host 'Asistente local IA-CAD. Escribe /salir para cerrar el chat.'
. (Join-Path $PSScriptRoot 'outputs\ortografia-cad.ps1')
$opciones = @()
$historial = @()
do {
    $pregunta = if ($Prueba) { $Prueba } else { Read-Host 'Tu' }
    if ($pregunta -eq '/apagar') { [IO.File]::WriteAllText((Join-Path $cola 'cerrar-agente'),''); break }
    if ($pregunta -eq '/salir') { break }
    if ($pregunta -match '(?i)\\\\[^\\\s]+\\|synologydrive[\\/]|(?:descarg|conect|entra|acced|borra|mueve|abre|copia)\w*.{0,80}(?:synology|sinology|servidor)') {
        Write-Host 'Qwen> Copia el DWG manualmente a C:\IA-CAD\Entrada-local e indica su nombre.'
        continue
    }
    if ($pregunta.Trim() -match '^(correcto$|correcci[oó]n\s*:)') {
        try { Write-Host (Guardar-RevisionCad $cola $sesionRevision (Join-Path $PSScriptRoot 'PROEYCTOS') $pregunta.Trim()) }
        catch { Write-Host "No se guardo: $($_.Exception.Message)" }
        continue
    }
    if (!$pregunta.Trim()) { continue }
    if ($pregunta.Trim() -match '^aplica(?:r)? (?:solo |sólo )?(?:las )?correcciones de sigla[s]?[.!]?$') {
        if (!$pendientesSigla) { Write-Host 'Qwen> No hay correcciones de sigla pendientes. Compara primero el módulo.'; continue }
        $aprobadas=$pendientesSigla
        $pendientesSigla=$null
        try {
            . (Join-Path $PSScriptRoot 'aplicar-siglas.ps1')
            Write-Host ((Aplicar-SiglasTrz $aprobadas $PSScriptRoot) -join [Environment]::NewLine)
        } catch { Write-Host "Qwen> No se confirmó la edición: $($_.Exception.Message)" }
        continue
    }
    $pendientesSigla=$null
    $base = Join-Path $cola ([guid]::NewGuid().ToString())
    $historial += @{ role='user'; content=$pregunta }
    if ($pregunta -match '(?i)transcripci[oó]n|transcrib[ií]|transcrito|dos textos independientes') {
        $lectura = (& node (Join-Path $PSScriptRoot 'comparar-identificador.cjs') $pregunta) | ConvertFrom-Json
        $respuesta = "Decisión: $($lectura.accion). $($lectura.evidencia)"
        if ($lectura.valor) { $respuesta += " Propuesta para aprobar: $($lectura.valor)" }
        Write-Host "Qwen> $respuesta"
        $historial += @{role='assistant';content=$respuesta}
        continue
    }
    if ($pregunta -match '(?i)\b(?:m[oó]dulo|AIM2-|AMI2-)\s*(\d{3})\b' -and $pregunta -match '(?i)compara|verifica|revisa|contrasta') {
        $num=[regex]::Match($pregunta,'(?i)\b(?:m[oó]dulo|AIM2-|AMI2-)\s*(\d{3})\b').Groups[1].Value
        $paramsTag=@('--decision',$num)
        if($pregunta -match '(?i)_lc|\blc\b|copia local|corregid'){$paramsTag+='--lc'}
        $respuesta=(& node (Join-Path $PSScriptRoot 'anomalias-trz.cjs') @paramsTag) -join [Environment]::NewLine
        if($LASTEXITCODE){$respuesta='Fuente pendiente de relectura. No se emitió decisión.'}
        elseif($paramsTag -notcontains '--lc') {
            $pendientesSigla=@($respuesta -split '\r?\n' | Where-Object { $_ -cmatch '^Proponer \[' })
            if($pendientesSigla.Count){$respuesta+="`nPara crear la copia corregida escribe: aplica solo las correcciones de sigla"}
        }
        Write-Host "Qwen> $respuesta"
        $historial+=@{role='assistant';content=$respuesta}
        continue
    }
    $eleccion = $null
    if ($pregunta -match '(?i)\b(anomal[ií]as?|fallas?|discrepancias?)\b' -and $pregunta -match '(?i)\b(TRZ|2001|5001)\b') {
        $json=& node (Join-Path $PSScriptRoot 'anomalias-trz.cjs')
        if($LASTEXITCODE){Write-Host 'Qwen> No se pudo verificar la copia de referencia.';continue}
        $alertas=ConvertFrom-Json -InputObject ($json -join [Environment]::NewLine)
        $grupos=$alertas | Group-Object -Property {
            $_.tipo+' | '+($_.detalle -split ' ')[0]
        }
        $respuesta=@("Revisión TRZ: $($alertas.Count) alertas en $(@($grupos).Count) grupos. Copias de referencia del 2001 y las dos hojas 5001."
            foreach($g in $grupos){
                $g.Name
                foreach($a in $g.Group){"  $($a.plano) | $($a.detalle)"}
            }) -join [Environment]::NewLine
        Write-Host "Qwen> $respuesta"
        $historial+=@{role='assistant';content=$respuesta}
        continue
    }
    if ($pregunta -match '(?i)\b(TRZ|AIM2|AMI2)\b' -and $pregunta -match '(?i)ejemplo|aprend|correcci[oó]n guardada') {
        $caso=Get-Content (Join-Path $PSScriptRoot 'memoria\ejemplo-trz-rotulacion.json') -Encoding UTF8 -Raw | ConvertFrom-Json
        $respuesta=@("Ejemplo de $($caso.proyecto) en $($caso.plano). $($caso.estado)."
            $caso.evidencia
            foreach($c in $caso.cambios){"[$($c.entidad)] $($c.antes) -> $($c.despues)"}
            $caso.criterio
            $caso.limite) -join [Environment]::NewLine
        Write-Host "Qwen> $respuesta"
        $historial+=@{role='assistant';content=$respuesta}
        continue
    }
    $intencion = $pregunta -replace '(?i)[A-Z]:[\\/][^"<>|\r\n]*?\.dwg\b',' '
    if ($intencion -match '(?i)\b(pon(?:le|me)?|coloca(?:le)?|agrega(?:le)?|añade(?:le)?|inserta|escribe|mueve|borra|modifica)\b' -and $intencion -notmatch '(?i)\bno\s+(?:lo\s+)?(?:pon|colo|agreg|añad|insert|escrib|muev|borr|modific)') {
        if ($intencion -match '(?i)\b(nota|notita|texto|anotaci[oó]n)\b' -and $intencion -notmatch '(?i)\b(mueve|borra|modifica)\b') {
            . (Join-Path $PSScriptRoot 'nota-cad.ps1')
            if ($pregunta -match '(?i)\bplano\s+(.+?)\s+(?:ponle|agrega|coloca|inserta)\b' -and $pregunta -notmatch '(?i)[A-Z]:[\\/]') {
                $claves=[regex]::Match($pregunta,'(?i)\bplano\s+(.+?)\s+(?:ponle|agrega|coloca|inserta)\b').Groups[1].Value
                $hallados=(& node (Join-Path $PSScriptRoot 'buscar-palabras.cjs') $claves | ConvertFrom-Json)
                if ($hallados.hits.Count -ne 1) {
                    Write-Host ("Qwen> Precisa el plano. Coincidencias: " + ($hallados.hits -join ' | '))
                    continue
                }
                $trabajo=& node (Join-Path $PSScriptRoot 'copia-local.cjs') $hallados.hits[0]
                if ($LASTEXITCODE) { throw 'No se pudo verificar la copia.' }
                Write-Host "Encontrado: $($hallados.hits[0])"
                Write-Host "Copia: $trabajo"
                $respuesta = Preparar-NotaLocal $pregunta $trabajo $PSScriptRoot -Margen:($pregunta -match '\bal (?:lado|margen)\b')
            } else {
                $respuesta = Preparar-NotaLocal $pregunta $trabajo $PSScriptRoot
            }
        } else { $respuesta = 'Reconozco una edición. Para editar una línea, selecciónala en la copia local y usa IACAD. Para una nota, indica el texto.' }
        Write-Host "Qwen> $respuesta"
        $historial += @{role='assistant';content=$respuesta}
        continue
    }
    $consulta = Convertir-PreguntaCad $pregunta
    $equipo=[regex]::Match($consulta,'(?i)\b\d{4}-[a-z0-9]+(?:-[a-z0-9]+){2,}\b')
    if ($equipo.Success -and $consulta -match '\b(?:cables?|trazos?|conexiones)\b' -and $consulta -match 'lleg|conect|toc|equipo') {
        $pl=[regex]::Match($consulta,'(?i)\b(?:IN|PD)\d{4}\b')
        $argsEquipo=@()
        if($pl.Success){ $argsEquipo+=$pl.Value }
        elseif($planoElegido -and [IO.Path]::GetFileName($planoElegido) -match '(?i)-(IN\d{4}|PD\d{4})(?:_|\.)'){ $argsEquipo+=$Matches[1] }
        else { $argsEquipo+='IN5002'; Write-Host 'Consultando el plano de referencia IN5002 de Ejemplo-02.' }
        if ($planoElegido -and [IO.Path]::GetFileName($planoElegido) -match $argsEquipo[0]){$argsEquipo+=$planoElegido}
        $argsEquipo+='--tag='+$equipo.Value
        $respuesta=(& node (Join-Path $PSScriptRoot 'capas-plano.cjs') @argsEquipo) -join [Environment]::NewLine
        Write-Host "Qwen> $respuesta"
        $historial+=@{role='assistant';content=$respuesta}
        continue
    }
    $objetoTrazo=[regex]::Match($consulta,'(?i)\b(?:trazo|entidad|cable)\s+\[?([a-f0-9]{3,16})\]?\b')
    $codigoTrazo=[regex]::Match($consulta,'(?i)\b(?:IN|PD)\d{4}\b')
    if ($objetoTrazo.Success -and $codigoTrazo.Success) {
        $argumentos=@($codigoTrazo.Value)
        if ($planoElegido -and [IO.Path]::GetFileName($planoElegido) -match $codigoTrazo.Value) { $argumentos+=$planoElegido }
        $argumentos+='--trazo='+$objetoTrazo.Groups[1].Value
        $respuesta=(& node (Join-Path $PSScriptRoot 'capas-plano.cjs') @argumentos) -join [Environment]::NewLine
        Write-Host "Qwen> $respuesta"
        $historial+=@{role='assistant';content=$respuesta}
        continue
    }
    if ($consulta -match '\bcapas?\b' -and $consulta -match '\b((?:IN|PD)\d{4})\b' -and $consulta -notmatch '\b(?:cambia|borra|elimina|crea|mueve|apaga)\w*') {

        $codigoCapa=[regex]::Match($consulta,'(?i)\b(?:IN|PD)\d{4}\b').Value
        $seleccionCapa=if($planoElegido -and [IO.Path]::GetFileName($planoElegido) -match $codigoCapa){$planoElegido}else{''}
        $respuesta=(& node (Join-Path $PSScriptRoot 'capas-plano.cjs') $codigoCapa $seleccionCapa) -join [Environment]::NewLine
        Write-Host "Qwen> $respuesta"
        $historial+=@{role='assistant';content=$respuesta}
        continue
    }
    if ($opciones.Count) {
        $eleccion = $null
        if ($consulta.Trim() -match '^(?:la |el |opci[oó]n )?(\d{1,3})$') {
            $n = [int]$Matches[1]
            if ($n -ge 1 -and $n -le $opciones.Count) { $eleccion = $opciones[$n-1] }
            else { Write-Host "Qwen> Elige un número del 1 al $($opciones.Count)."; continue }
        } elseif ($opciones.Count -eq 1 -and $consulta.Trim() -match '^(s[ií]|ese|esa)$') {
            $eleccion = $opciones[0]
        } elseif ($consulta.Trim() -match '^(?:el |la )?(antigu[oa]|actualizad[oa])$') {
            $prefijo = $Matches[1].Substring(0,5)
            $coinciden = @($opciones | Where-Object { $_.BaseName -like "*$prefijo*" })
            if ($coinciden.Count -eq 1) { $eleccion = $coinciden[0] }
            else { Write-Host 'Qwen> Elige el número del archivo.'; continue }
        }
        $opciones = @()
        if ($eleccion) {
            if (!(Test-Path -LiteralPath $eleccion.FullName)) { Write-Host 'Qwen> El archivo cambió de ubicación. Busca el código otra vez.'; continue }
            $trabajo = & node (Join-Path $PSScriptRoot 'copia-local.cjs') $eleccion.FullName
            if ($LASTEXITCODE -ne 0) { Write-Host 'No se pudo preparar la copia local.'; continue }
            Write-Host "Copia para abrir y editar: $trabajo"
            $planoElegido = $eleccion.FullName
            $mensaje = "Plano elegido en este chat: $planoElegido"
            Write-Host "Qwen> $mensaje"
            $historial += @{role='assistant';content=$mensaje}
            if ($pedido -notmatch 'cables?|referencias?|normas?|cajet[ií]n|revisi[oó]n') { continue }
            $consulta = $pedido
        }
    }
    if (!$eleccion -and $consulta -notmatch '(?i)\.dwg|último|ultimo|utlimo|selecci[oó]n|este plano|ese plano|plano elegido|plano seleccionado' -and
        ($consulta -match '(?i)\b(?:proyecto|rpoeycto|plano|archivo)\s+\S|^(?:busca(?:me|r)?|encuentra)\s|^\s*(?:IN|PD)?\d{4}\s*$') -and $consulta -notmatch '(?i)^Ejemplo-02:') {
        $linea = & node (Join-Path $PSScriptRoot 'buscar-palabras.cjs') $consulta
        if ($LASTEXITCODE -ne 0) { Write-Host 'Qwen> No se pudo consultar el índice.'; continue }
        $busqueda = $linea | ConvertFrom-Json
        foreach ($aviso in $busqueda.warnings) { Write-Host "Fuente pendiente de actualizar: $aviso" }
        $opciones = @(foreach ($ruta in $busqueda.hits | Select-Object -First 20) { if ($ruta) { [IO.FileInfo]::new($ruta) } })
        $pedido = $consulta
        if (!$opciones.Count) { Write-Host 'Qwen> No encontré coincidencias. Prueba con menos palabras o con el sector.'; continue }
        Write-Host 'Qwen> ¿A cuál te refieres? Escribe el número.'
        for ($i=0; $i -lt $opciones.Count; $i++) { Write-Host ("{0}. {1}" -f ($i+1),$opciones[$i].FullName) }
        if ($busqueda.hits.Count -gt 20) { Write-Host 'Hay más resultados. Puedes precisar el sector o el código.' }
        continue
    }
    if ($planoElegido -and ($eleccion -or $consulta -match 'este plano|ese plano|plano elegido|plano seleccionado')) {
        $consulta = "$consulta (archivo $planoElegido)"
        $historial[-1].content = $consulta
        if ($consulta -match '\bcables?\b') {
            $registro = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'PROEYCTOS\Traza-03-destinos-U12.json') -Raw -Encoding utf8 | ConvertFrom-Json
            if ([IO.Path]::GetFullPath($registro.archivo) -ne $planoElegido) {
                Write-Host "Qwen> Aún no tengo un recorrido de cables verificado para $planoElegido."
                continue
            }
            $consulta = "destino $($registro.origen)"
        }
    }
    $contextoRuta = ''
    if ($consulta -match '\bcables?\b' -and $consulta -match '\b(?:[uú]ltimo|utlimo)\s+(?:proyecto|rpoeycto)\b' -and
        $consulta -match '\b(?:van|lleg\w*|destinos?|recorridos?)\b' -and $consulta -notmatch '\w+-\w+') {
        . (Join-Path $PSScriptRoot 'outputs\seleccion-chat.ps1')
        $sel = Leer-SeleccionCad $cola
        $archivoTraza = Join-Path $PSScriptRoot 'PROEYCTOS\Traza-03-destinos-U12.json'
        $doc = if (Test-Path -LiteralPath $archivoTraza) { Get-Content -Raw -Encoding utf8 -LiteralPath $archivoTraza | ConvertFrom-Json }
        if ($sel -and $doc -and ([IO.Path]::GetDirectoryName($sel.ruta) -eq [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($doc.archivo)))) {
            if ($opciones.Count) {
        $eleccion = $null
        if ($consulta.Trim() -match '^(?:la |el |opci[oó]n )?(\d{1,3})$') {
            $n = [int]$Matches[1]
            if ($n -ge 1 -and $n -le $opciones.Count) { $eleccion = $opciones[$n-1] }
            else { Write-Host "Qwen> Elige un número del 1 al $($opciones.Count)."; continue }
        } elseif ($opciones.Count -eq 1 -and $consulta.Trim() -match '^(s[ií]|ese|esa)$') {
            $eleccion = $opciones[0]
        } elseif ($consulta.Trim() -match '^(?:el |la )?(antigu[oa]|actualizad[oa])$') {
            $prefijo = $Matches[1].Substring(0,5)
            $coinciden = @($opciones | Where-Object { $_.BaseName -like "*$prefijo*" })
            if ($coinciden.Count -eq 1) { $eleccion = $coinciden[0] }
            else { Write-Host 'Qwen> Elige el número del archivo.'; continue }
        }
        $opciones = @()
        if ($eleccion) {
            if (!(Test-Path -LiteralPath $eleccion.FullName)) { Write-Host 'Qwen> El archivo cambió de ubicación. Busca el código otra vez.'; continue }
            $trabajo = & node (Join-Path $PSScriptRoot 'copia-local.cjs') $eleccion.FullName
            if ($LASTEXITCODE -ne 0) { Write-Host 'No se pudo preparar la copia local.'; continue }
            Write-Host "Copia para abrir y editar: $trabajo"
            $planoElegido = $eleccion.FullName
            $mensaje = "Plano elegido en este chat: $planoElegido"
            Write-Host "Qwen> $mensaje"
            $historial += @{role='assistant';content=$mensaje}
            if ($pedido -notmatch 'cables?|referencias?|normas?|cajet[ií]n|revisi[oó]n') { continue }
            $consulta = $pedido
        }
    }
    if (!$eleccion -and ($consulta -match '(?:\b(?:proyecto|rpoeycto|plano|archivo)\s*(?:n[°º.]?\s*)?|^\s*)((?:IN|PD)?\d{4})(?![\w-])')) {
        $codigo = $Matches[1]
        $folder = Join-Path $PSScriptRoot 'PROEYCTOS'
        $patron = if ($codigo -match '^\d') { "(?<!\d)$codigo(?!\d)" } else { "(?<![a-z0-9])$codigo(?![a-z0-9])" }
        $opciones = @(Get-ChildItem -LiteralPath $folder -Recurse -File -Filter '*.dwg' | Where-Object { $_.FullName.Substring($folder.Length+1) -match $patron } | Sort-Object FullName)
        $pedido = $consulta
        if (!$opciones.Count) { Write-Host "Qwen> Sin coincidencias para $codigo en $folder."; continue }
        Write-Host "Qwen> ¿A cuál te refieres? Escribe el número."
        for ($i=0; $i -lt $opciones.Count; $i++) { Write-Host ("{0}. {1}" -f ($i+1),$opciones[$i].FullName.Substring($folder.Length+1)) }
        continue
    }
    if ($planoElegido -and ($eleccion -or $consulta -match 'este plano|ese plano|plano elegido|plano seleccionado')) {
        $consulta = "$consulta (archivo $planoElegido)"
        $historial[-1].content = $consulta
        if ($consulta -match '\bcables?\b') {
            $registro = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'PROEYCTOS\Traza-03-destinos-U12.json') -Raw -Encoding utf8 | ConvertFrom-Json
            if ([IO.Path]::GetFullPath($registro.archivo) -ne $planoElegido) {
                Write-Host "Qwen> Aún no tengo un recorrido de cables verificado para $planoElegido."
                continue
            }
            $consulta = "destino $($registro.origen)"
        }
    }
    $contextoRuta = "Tomo como referencia la carpeta de tu última selección guardada ($($sel.fecha), $([IO.Path]::GetFileName($sel.ruta))). El recorrido documentado que puedo mostrar allí es el siguiente. Es una consulta parcial de la carpeta."
            $consulta = "destino $($doc.origen)"
        } else {
            $respuesta = if ($sel) { "La última selección guardada es $($sel.ruta). Indica qué plano o circuito quieres seguir para localizar su recorrido." } else { '¿Qué plano o carpeta tomamos como último proyecto? Aún no tengo una selección guardada.' }
            Write-Host "Qwen> $respuesta"
            $historial += @{role='assistant';content=$respuesta}
            continue
        }
    }
    if ($consulta -match '(?i)(?<![\w-])SE031-AIM2-006(?![\w-])' -and
        $consulta -match '(?i)\b(lleg\w*|destino\w*|conect\w*|conexi[oó]n\w*|recorrido\w*)\b' -and
        $consulta -notmatch '(?i)\b(cambi\w*|modific\w*|desconect\w*|dibuj\w*|borra\w*)\b') {
        try {
            $rutaTraza = Join-Path $PSScriptRoot 'PROEYCTOS\Traza-03-destinos-U12.json'
            $traza = Get-Content -LiteralPath $rutaTraza -Raw -Encoding utf8 | ConvertFrom-Json
            $sha = [Security.Cryptography.SHA256]::Create()
            try {
                $dwg = [IO.File]::OpenRead($traza.archivo)
                try { $firma = [BitConverter]::ToString($sha.ComputeHash($dwg)).Replace('-','') }
                finally { $dwg.Dispose() }
            } finally { $sha.Dispose() }
            if ($firma -ne $traza.sha256) {
                throw 'El dibujo ha cambiado. Hay que verificar el recorrido de nuevo.'
            }
            $lineas = @("Desde $($traza.origen) en $([IO.Path]::GetFileName($traza.archivo))")
            if ($contextoRuta) { $lineas = @($contextoRuta) + $lineas }
            foreach ($d in $traza.destinos) {
                $lineas += "Trazo [$($d.trazo)] llega al simbolo $($d.rotulo). TAG cercano: $($d.tagCercano)."
            }
            $respuesta = ($lineas + $traza.criterio) -join [Environment]::NewLine
        } catch { $respuesta = "No se pudo verificar el recorrido. $($_.Exception.Message)" }
        [IO.File]::WriteAllText("$base.respuesta",$respuesta)
        Publicar-ConsultaVisible $cola $sesionRevision $base
        Write-Host "Qwen> $respuesta"
        $historial += @{role='assistant';content=$respuesta}
        continue
    }
    ConvertTo-Json -InputObject @($historial | Select-Object -Last 9) -Depth 4 | Set-Content -Encoding utf8 -LiteralPath "$base.tmp"
    [IO.File]::Move("$base.tmp","$base.chat")
    $limite = [DateTime]::UtcNow.AddMinutes(2)
    while (![IO.File]::Exists("$base.respuesta") -and [DateTime]::UtcNow -lt $limite) { Start-Sleep -Milliseconds 250 }
    if (![IO.File]::Exists("$base.respuesta")) { throw 'El motor no respondio. Comprueba si sigue abierta una version anterior de Iniciar-Qwen.cmd.' }
    $respuesta = [IO.File]::ReadAllText("$base.respuesta")
    if ($consulta -match '\b(cumpl\w*|conformidad)\b' -and $respuesta -match '(?m)^.+\.dwg \| capa .+ \| entidad ') {
        $respuesta += [Environment]::NewLine + 'La mención en el plano no demuestra cumplimiento. Para verificarlo hay que identificar la edición aplicable, revisar el requisito concreto y contrastarlo con la evidencia del diseño.'
        [IO.File]::WriteAllText("$base.respuesta",$respuesta)
    }
    Publicar-ConsultaVisible $cola $sesionRevision $base
    Write-Host "Qwen> $respuesta"
    $historial += @{role='assistant';content=$respuesta}
} until ($Prueba)
