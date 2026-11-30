@echo off
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0interfaz\iniciar-motor.ps1"
if errorlevel 1 exit /b 1
start "" "%~dp0interfaz\Cherry-Studio-2.2.3-win-x64-portable.exe"
