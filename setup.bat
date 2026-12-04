@echo off
title TVS Dealer Workspace - Setup
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)
echo Installing the apps building blocks. This takes 2-5 minutes...
call npm install
if errorlevel 1 (
  echo Install failed. Check your internet connection and run setup.bat again.
  pause
  exit /b 1
)
node scripts\setup.mjs
pause
