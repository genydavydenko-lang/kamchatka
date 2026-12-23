@echo off
setlocal EnableExtensions
title Kamchatka 3D Terrain

cd /d "%~dp0"

echo.
echo  ============================================
echo       KAMCHATKA - 3D TERRAIN
echo  ============================================
echo.

where node.exe >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found.
  echo Install Node.js 20.19+ or 22.12+ from:
  echo https://nodejs.org/
  echo Then run this file again.
  echo.
  pause
  exit /b 1
)

where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm.cmd was not found. Reinstall Node.js with npm.
  echo.
  pause
  exit /b 1
)

node.exe -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>=22?(a===22&&b<12?1:0):(a===20&&b>=19?0:1))"
if errorlevel 1 (
  echo [ERROR] Node.js 20.19+ or 22.12+ is required.
  echo Installed version:
  node.exe --version
  echo.
  pause
  exit /b 1
)

set NEED_INSTALL=0
if not exist "node_modules\vite\bin\vite.js" set NEED_INSTALL=1
if not exist "node_modules\maplibre-gl\package.json" set NEED_INSTALL=1
if not exist "node_modules\geotiff\package.json" set NEED_INSTALL=1
if not exist "node_modules\@mapbox\vector-tile\package.json" set NEED_INSTALL=1
if not exist "node_modules\pbf\package.json" set NEED_INSTALL=1
if not exist "node_modules\pngjs\package.json" set NEED_INSTALL=1

if "%NEED_INSTALL%"=="1" (
  echo [1/2] Installing project dependencies. This is usually needed only once...
  call npm.cmd install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo [ERROR] Dependency installation failed.
    echo Check your internet connection and try again.
    echo.
    pause
    exit /b 1
  )
)

echo.
echo [2/2] Starting the map. Your browser will open automatically.
echo Keep this window open while using the map.
echo.
call npm.cmd run dev -- --open
if errorlevel 1 (
  echo.
  echo [ERROR] The server stopped with an error. See the message above.
  echo.
  pause
)

endlocal
