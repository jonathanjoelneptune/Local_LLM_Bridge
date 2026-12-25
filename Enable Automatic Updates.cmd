@echo off
setlocal
title Hello Me - local services
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22.13 or newer, then open this launcher again.
  pause
  exit /b 1
)
node.exe src\supervisor.mjs --enable
if errorlevel 1 pause
