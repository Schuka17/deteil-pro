@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -Command "Unblock-File -LiteralPath '.\start.ps1'; & '.\start.ps1'"
pause
