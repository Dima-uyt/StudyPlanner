@echo off
chcp 65001 >nul
cd /d "%~dp0"

set "NODE_EXE=node"
where node >nul 2>nul
if errorlevel 1 (
  if exist "C:\Program Files\nodejs\node.exe" (
    set "NODE_EXE=C:\Program Files\nodejs\node.exe"
  ) else (
    echo [StudyPlanner] Node.js не найден. Установите Node.js с https://nodejs.org/
    pause
    exit /b 1
  )
)

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:3456/api/health' -UseBasicParsing -TimeoutSec 1; exit 0 } catch { exit 1 }" >nul 2>nul
if errorlevel 1 (
  start "StudyPlanner Server" /MIN "%NODE_EXE%" "%~dp0server.js"
  timeout /t 1 /nobreak >nul
)

start "" "http://localhost:3456"
