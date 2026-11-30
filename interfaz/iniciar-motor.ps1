$ErrorActionPreference='Stop'
$r=Split-Path $PSScriptRoot
$key=([IO.File]::ReadAllText("$PSScriptRoot\clave-local.txt")).Trim()
try{$null=Invoke-RestMethod 'http://127.0.0.1:18421/v1/models' -Headers @{Authorization="Bearer $key"} -TimeoutSec 2}
catch{Start-Process "$r\work\llama\llama-server.exe" -WindowStyle Hidden -ArgumentList "--model `"$r\work\Qwen3-1.7B-Q4_K_M.gguf`" --alias qwen-iacad --host 127.0.0.1 --port 18421 --api-key-file `"$PSScriptRoot\clave-local.txt`" --n-gpu-layers 0 --ctx-size 4096 --reasoning off --jinja" -RedirectStandardError "$PSScriptRoot\motor.log" -RedirectStandardOutput "$PSScriptRoot\motor-out.log"}
try {
    $null=Invoke-RestMethod 'http://127.0.0.1:18422/v1/models' -Headers @{Authorization="Bearer $key"} -TimeoutSec 3
} catch {
    $nodeCad=(Get-Content "$PSScriptRoot\runtime.json" -Raw | ConvertFrom-Json).node
    Start-Process $nodeCad -WindowStyle Hidden -ArgumentList ('"'+$PSScriptRoot+'\chat-cad.cjs"')
}
