@echo off
setlocal
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0src\astra-key.ps1" -Action Remove
set "result=%errorlevel%"
pause
exit /b %result%
