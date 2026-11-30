param([switch]$UnaVez)
$ErrorActionPreference = 'Stop'
$cola = Join-Path (Split-Path $PSScriptRoot -Parent) 'work\puente-lt'
[IO.Directory]::CreateDirectory($cola) | Out-Null
Add-Type -Path (Join-Path $PSScriptRoot 'herramientas\Lineas.cs')
$culture = [Globalization.CultureInfo]::InvariantCulture
Write-Host 'Puente LT listo. Para terminar, pulsa Ctrl+C.'
do {
    foreach ($file in @(Get-ChildItem -LiteralPath $cola -Filter '*.req' -File)) {
        $base = [IO.Path]::ChangeExtension($file.FullName, $null).TrimEnd('.')
        $dest = "$base.out"
        if ([IO.File]::Exists($dest)) { continue }
        try {
            $rows = [IO.File]::ReadAllLines($file.FullName)
            if ($rows.Length -ne 5) { throw 'Solicitud incompleta.' }
            $n = @(foreach ($row in $rows) { [double]::Parse($row, [Globalization.NumberStyles]::Float, $culture) })
            $p = [IaCad.Lineas]::CambiarLongitud([double[]]$n[0..3], $n[4])
            $reply = @('OK', $p[2].ToString('R',$culture), $p[3].ToString('R',$culture))
        } catch { $reply = @('ERROR', $_.Exception.Message) }
        $tmp = "$dest.$PID.tmp"
        [IO.File]::WriteAllLines($tmp, [string[]]$reply)
        try { [IO.File]::Move($tmp, $dest) } catch [IO.IOException] { if (![IO.File]::Exists($dest)) { throw } }
        Write-Host "$($file.Name) $($reply -join ' ')"
    }
    if (!$UnaVez) { Start-Sleep -Milliseconds 250 }
} until ($UnaVez)
