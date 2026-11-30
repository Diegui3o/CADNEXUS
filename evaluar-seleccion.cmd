@echo off
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0outputs\probar-ia-local.ps1" -Evaluar -Herramientas -CasosNuevos %*
exit /b %errorlevel%
