@echo off
cd /d "%~dp0"
choice /M "Disconnect all paired phones"
if errorlevel 2 exit /b
node src\pair-phone.mjs --stop
pause
