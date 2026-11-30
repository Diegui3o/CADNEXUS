function Aplicar-SiglasTrz($propuestas,$raiz) {
    $ref=Get-Content (Join-Path $raiz 'fuente-anomalias-trz.json') -Raw -Encoding utf8 | ConvertFrom-Json
    $fuente=@($ref.archivos | Where-Object { [IO.Path]::GetFileName($_.original) -eq 'TRZ-J-2001_AB_ACTUALIZADO.dwg' })
    if ($fuente.Count -ne 1) { throw 'Referencia ambigua.' }
    $pares=@(foreach($linea in $propuestas){
        if ($linea -cnotmatch '^Proponer \[([A-F0-9]+)\]: SE031-AMI2-(\d{3}-IDC\d+) -> SE031-AIM2-(\d{3}-IDC\d+)$' -or $Matches[2] -ne $Matches[3]) {throw 'La propuesta excede el cambio de sigla.'}
        '(list "'+$Matches[1]+'" "'+$Matches[2]+'")'
    })
    if(!$pares.Count){throw 'Sin cambios aprobados.'}
    $origen=Join-Path 'D:\TEMPORAL' ([IO.Path]::GetFileName($fuente[0].original))
    $dwg=& node (Join-Path $raiz 'copia-local.cjs') $origen
    if($LASTEXITCODE){throw 'No se pudo preparar la copia.'}
    $firma=& node -e "console.log(require('crypto').createHash('sha256').update(require('fs').readFileSync(process.argv[1])).digest('hex'))" $dwg
    if($firma -ne $fuente[0].hash){throw 'Cambió el DWG desde la comparación. Se requiere una propuesta nueva.'}
    $dir=Split-Path $dwg
    $core=Join-Path $env:ProgramFiles 'Autodesk\AutoCAD LT 2027\accoreconsole.exe'
    $scr=Join-Path $dir 'aplicar-siglas.scr'
    $inicio='(setq pares (list '+($pares -join ' ')+') ok T)'
    $previo='(foreach p pares (setq e (handent (car p)) d (if e (entget e))) (if (not (and (= (cdr (assoc 0 d)) "MTEXT") (= (cdr (assoc 1 d)) (strcat "SE031-AMI2-" (cadr p))))) (setq ok nil)))'
    $editar='(if ok (foreach p pares (setq e (handent (car p)) d (entget e)) (if (not (entmod (subst (cons 1 (strcat "SE031-AIM2-" (cadr p))) (assoc 1 d) d))) (setq ok nil))))'
    [IO.File]::WriteAllLines($scr,@($inicio,$previo,$editar,'(if ok (command "_.QSAVE"))','_.QUIT','_N'),[Text.Encoding]::ASCII)
    & $core /i $dwg /s $scr | Out-Null
    $check=Join-Path $dir 'releer-siglas.scr'
    $log=Join-Path $dir 'siglas-verificadas.txt'
    $leer='(foreach p pares (setq v (cdr (assoc 1 (entget (handent (car p)))))) (if (= v (strcat "SE031-AIM2-" (cadr p))) (write-line (strcat (car p) " " v) f)))'
    [IO.File]::WriteAllLines($check,@($inicio,('(setq f (open "'+$log.Replace('\','/')+'" "w"))'),$leer,'(close f)','_.QUIT'),[Text.Encoding]::ASCII)
    & $core /i $dwg /s $check | Out-Null
    $confirmadas=@(Get-Content -LiteralPath $log)
    if($confirmadas.Count -ne $pares.Count){throw "No se verificaron todos los cambios en $dwg"}
    "Guardado y verificado al reabrir: $dwg"
    $confirmadas
}
