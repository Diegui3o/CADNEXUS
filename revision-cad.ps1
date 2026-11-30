function Publicar-ConsultaVisible($cola, $sesion, $respuestaBase) {
    $destino = Join-Path $cola "visible-$sesion.txt"
    $tmp = "$destino.$([guid]::NewGuid()).tmp"
    [IO.File]::WriteAllText($tmp,$respuestaBase)
    try { [IO.File]::Move($tmp,$destino) }
    catch [IO.IOException] { [IO.File]::Replace($tmp,$destino,[System.Management.Automation.Language.NullString]::Value) }
}

function Guardar-RevisionCad($cola, $sesion, $proyecto, $mensaje) {
    $estado = 'aprobada'
    $nota = ''
    if ($mensaje -ne 'correcto') {
        if ($mensaje -notmatch '^correcci[oó]n\s*:\s*(.+)$' -or !$Matches[1].Trim()) {
            return 'Escribe la correccion despues de los dos puntos.'
        }
        $estado = 'corregida'
        $nota = $Matches[1].Trim()
    }
    $visible = Join-Path $cola "visible-$sesion.txt"
    if (!(Test-Path -LiteralPath $visible)) { return 'Primero consulta una seleccion en esta ventana.' }
    $base = [IO.File]::ReadAllText($visible)
    $respuesta = [IO.File]::ReadAllText("$base.respuesta")
    $refs = [regex]::Matches($respuesta,'(?m)^Guardado: (.+?\.json)\s*$')
    if ($refs.Count -ne 1) { return 'La ultima respuesta debe contener una sola consulta guardada para revisarla.' }
    $ruta = [IO.Path]::GetFullPath($refs[0].Groups[1].Value)
    if ([IO.Path]::GetDirectoryName($ruta) -ne (Join-Path $proyecto 'Historial-consultas')) { throw 'Referencia fuera del historial.' }
    $consulta = Get-Content -LiteralPath $ruta -Encoding utf8 -Raw | ConvertFrom-Json
    $objeto = [regex]::Match($respuesta,'(?m)^Ultima seleccion enviada \([^\r\n]*?\): (.+?) \| (\w+) \[([0-9A-Fa-f]+)\]')
    $dir = Join-Path $proyecto 'Revisiones'
    [IO.Directory]::CreateDirectory($dir) | Out-Null
    $registro = [ordered]@{fechaUtc=[datetime]::UtcNow.ToString('o'); consulta=[IO.Path]::GetFileName($ruta); tag=$consulta.tag; dibujo=$objeto.Groups[1].Value; objeto=$objeto.Groups[3].Value; estado=$estado; correccion=$nota}
    $destino = Join-Path $dir ("revision-"+[guid]::NewGuid()+".json")
    $registro | ConvertTo-Json | Set-Content -LiteralPath "$destino.tmp" -Encoding utf8
    [IO.File]::Move("$destino.tmp",$destino)
    return "Revision $estado para $($consulta.tag). Guardada en $destino"
}
