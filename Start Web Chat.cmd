@echo off
cd /d "%~dp0"
chcp 65001 >nul
node src\web-chat.mjs
if errorlevel 1 pause
