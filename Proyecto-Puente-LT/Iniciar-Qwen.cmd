@echo off
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0..\outputs\probar-ia-local.ps1" -Herramientas -OrdenesLT %*
exit /b %errorlevel%
