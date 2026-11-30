@echo off
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0outputs\probar-ia-local.ps1" -ConsultarTag SE031-AIM2-006-IDC1
exit /b %errorlevel%

if /i not "%~1"=="auto" pause