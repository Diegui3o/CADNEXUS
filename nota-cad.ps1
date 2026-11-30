function Preparar-NotaLocal($orden,$actual,$raiz,[switch]$Margen) {
    $ubicacion = [regex]::Match($orden,'(?i)[A-Z]:[\\/][^"<>|\r\n]*?\.dwg\b')
    $ruta = if ($ubicacion.Success) { $ubicacion.Value } else { $actual }
    if (!$ruta) { return 'Indica la ruta de la copia _lc o elige primero un plano en el chat.' }
    & node (Join-Path $raiz 'solo-local.cjs') $ruta
    if ($LASTEXITCODE) { return 'Copia el DWG manualmente a C:\IA-CAD\Entrada-local e indica su nombre.' }
    $item = Get-Item -LiteralPath $ruta -ErrorAction SilentlyContinue
    $local = Join-Path $raiz 'Copias-locales'
    if (!$item -or !$item.Directory -or ($item.Directory.Parent.FullName -ne $local -and !$item.FullName.StartsWith("C:\Users\Rafael\Documents\IA-CAD\Copias-locales\",[StringComparison]::OrdinalIgnoreCase)) -or
        $item.Directory.Name -notlike 'Trabajo-*' -or $item.Name -notlike '*_lc.dwg' -or
        @($item,$item.Directory,$item.Directory.Parent | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }).Count) {
        return 'Original protegido. Elige una copia _lc creada por el buscador.'
    }
    $m = [regex]::Match($orden,'(?i)(?:que\s+diga|con\s+el\s+texto|texto\s*:)\s*(?:"([^"]+)"|«([^»]+)»|(.+?)(?=\s+(?:por un|en un|donde|al lado)|[,.!?]*$))')
    if (!$m.Success) { return 'Indica el contenido, por ejemplo: pon una nota que diga "PRUEBA".' }
    $contenido = (@($m.Groups[1],$m.Groups[2],$m.Groups[3]) | Where-Object Success | Select-Object -First 1).Value.Trim()
    if (!$contenido -or $contenido.Length -gt 240 -or $contenido -match '[\x00-\x1f]') { return 'Usa una nota de una línea de hasta 240 caracteres.' }
    $codigos = ([int[]][char[]]$contenido) -join ' '
    $destino = ([int[]][char[]]($item.FullName.Replace('\','/').ToUpperInvariant())) -join ' '
    $accion = @'
(if (= (strcase (vl-string-translate "\\" "/" (strcat (getvar "DWGPREFIX") (getvar "DWGNAME")))) (vl-list->string '(DESTINO))) (progn (setq ia-p (getpoint "\nPunto para la nota (Esc cancela): ")) (if ia-p (if (entmake (list '(0 . "TEXT") (cons 8 (getvar "CLAYER")) (cons 10 (trans ia-p 1 0)) (cons 40 (getvar "TEXTSIZE")) (cons 7 (getvar "TEXTSTYLE")) (cons 1 (vl-list->string '(CONTENIDO))))) (prompt "\nNota insertada. Revisa y guarda la copia.") (prompt "\nNo se pudo insertar.")))) (prompt "\nAbre la copia local indicada."))
'@
    $script = Join-Path $item.Directory.FullName ("nota-"+[guid]::NewGuid().ToString('N')+".scr")
    if ($Margen) {
        $core=Join-Path $env:ProgramFiles 'Autodesk\AutoCAD LT 2027\accoreconsole.exe'
        if (!(Test-Path -LiteralPath $core)) { return 'Motor de AutoCAD LT no disponible.' }
        $accion=$accion.Replace('(getpoint "\nPunto para la nota (Esc cancela): ")','(trans (list (+ (car (getvar "EXTMAX")) (* 3 (getvar "TEXTSIZE"))) (cadr (getvar "EXTMAX")) 0.0) 0 1)')
        $token=[guid]::NewGuid().ToString('N')
        $marca=Join-Path $item.Directory.FullName ("verificacion-"+$token+".txt")
        $captura='(if (and (/= anterior (entlast)) (= (cdr (assoc 1 (entget (entlast)))) (vl-list->string ''(CONTENIDO)))) (progn (setq fp (open "MARCA" "w")) (write-line (cdr (assoc 5 (entget (entlast)))) fp) (close fp) (command "_.QSAVE")))'
        $captura=$captura.Replace('MARCA',$marca.Replace('\','/')).Replace('CONTENIDO',$codigos)
        [IO.File]::WriteAllLines($script,@('(setq anterior (entlast))',$accion.Replace('DESTINO',$destino).Replace('CONTENIDO',$codigos),$captura,'_.QUIT'),[Text.Encoding]::ASCII)
        & $core /i $item.FullName /s $script | Out-Null
        if (!(Test-Path -LiteralPath $marca)) { return 'Inserción sin verificar.' }
        $id=[IO.File]::ReadAllText($marca).Trim()
        if ($id -notmatch '^[A-Fa-f0-9]+$') { return 'Identificador sin verificar.' }
        $lectura='(if (= (cdr (assoc 1 (entget (handent "IDOBJ")))) (vl-list->string ''(CONTENIDO))) (progn (setq fp (open "MARCA" "a")) (write-line "OK" fp) (close fp)))'
        $lectura=$lectura.Replace('IDOBJ',$id).Replace('CONTENIDO',$codigos).Replace('MARCA',$marca.Replace('\','/'))
        $releer=Join-Path $item.Directory.FullName ("releer-"+$token+".scr")
        [IO.File]::WriteAllLines($releer,@($lectura,'_.QUIT'),[Text.Encoding]::ASCII)
        & $core /i $item.FullName /s $releer | Out-Null
        if ((Get-Content -LiteralPath $marca -Tail 1) -ne 'OK') { return 'No se verificó la nota al reabrir.' }
        return "Guardado y verificado al reabrir: $contenido [$id] en $($item.FullName)"
    }
    [IO.File]::WriteAllText($script,$accion.Replace('DESTINO',$destino).Replace('CONTENIDO',$codigos)+[Environment]::NewLine,[Text.Encoding]::ASCII)
    return "Nota preparada: $contenido. Abre $($item.FullName), ejecuta SCRIPT, elige $script y señala el punto."
}
