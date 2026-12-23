@echo off
setlocal EnableExtensions
chcp 65001 >nul
title КАМЧАТКА — запуск 3D-рельефа

cd /d "%~dp0"
echo.
echo  ============================================
echo      КАМЧАТКА — ЦИФРОВОЙ РЕЛЬЕФ
echo  ============================================
echo.

where node.exe >nul 2>nul
if errorlevel 1 (
  echo [ОШИБКА] Node.js не найден.
  echo Установи Node.js 20.19+ или 22.12+:
  echo https://nodejs.org/
  echo Затем снова запусти этот файл.
  echo.
  pause
  exit /b 1
)

where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo [ОШИБКА] npm.cmd не найден. Переустанови Node.js вместе с npm.
  echo.
  pause
  exit /b 1
)

node.exe -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>=22?(a===22&&b<12?1:0):(a===20&&b>=19?0:1))"
if errorlevel 1 (
  echo [ОШИБКА] Нужен Node.js 20.19+ или 22.12+.
  echo Установлена версия:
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
  echo [1/2] Устанавливаю библиотеки проекта. Обычно это нужно только при первом запуске...
  call npm.cmd install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo [ОШИБКА] Не удалось установить библиотеки.
    echo Проверь подключение к интернету и попробуй снова.
    echo.
    pause
    exit /b 1
  )
)

echo.
echo [2/2] Запускаю карту. Браузер откроется автоматически.
echo Не закрывай это окно, пока пользуешься картой.
echo.
call npm.cmd run dev -- --open
if errorlevel 1 (
  echo.
  echo [ОШИБКА] Сервер завершился с ошибкой. Смотри сообщение выше.
  echo.
  pause
)

endlocal
