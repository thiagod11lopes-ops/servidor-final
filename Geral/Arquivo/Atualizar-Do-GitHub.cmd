@echo off
setlocal
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Atualizar-Do-GitHub.ps1"
echo.
pause
