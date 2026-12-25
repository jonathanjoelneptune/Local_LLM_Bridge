@echo off
setlocal
title Hello Me - model comparison
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22.13 or newer, then open this launcher again.
  pause
  exit /b 1
)
node.exe src\desktop.mjs --compare
if errorlevel 1 pause
