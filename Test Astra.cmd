@echo off
setlocal
node "%~dp0src\check-astra.mjs"
set "result=%errorlevel%"
pause
exit /b %result%
