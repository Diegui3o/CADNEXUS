@echo off
cd /d "%~dp0"
start "" "%ProgramFiles%\Autodesk\AutoCAD LT 2027\acadlt.exe" "%~dp0Ensayo.dxf"
call "%~dp0puente-lt.cmd"