@echo off
title TVS Dealer Workspace - KEEP THIS WINDOW OPEN
cd /d "%~dp0"
if not exist ".next\BUILD_ID" (
  echo First-time preparation, please wait 1-2 minutes...
  call npm run build
)
start "" cmd /c "timeout /t 10 >nul & start http://localhost:3000"
call npm run start
