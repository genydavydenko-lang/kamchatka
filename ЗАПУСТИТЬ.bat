@echo off
setlocal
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
  echo Установи Node.js версии 20.19 или новее:
  echo https://nodejs.org/
  echo После установки снова запусти этот файл.
  echo.
  pause
  exit /b 1
)

where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo [ОШИБКА] npm.cmd не найден. Переустанови Node.js с npm.
  echo.
  pause
  exit /b 1
)

for /f "tokens=1" %%v in ('node.exe -p "process.versions.node.split('.')[0]"') do set NODE_MAJOR=%%v
if not defined NODE_MAJOR (
  echo [ОШИБКА] Не удалось определить версию Node.js.
  echo.
  pause
  exit /b 1
)
if %NODE_MAJOR% LSS 20 (
  echo [ОШИБКА] Нужен Node.js 20.19 или новее.
  echo Текущая версия:
  node.exe --version
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\vite\bin\vite.js" goto INSTALL
if not exist "node_modules\geotiff\package.json" goto INSTALL
if not exist "node_modules\@mapbox\vector-tile\package.json" goto INSTALL
goto START

:INSTALL
echo [1/2] Устанавливаю библиотеки проекта. Это нужно только при первом запуске...
call npm.cmd install --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo [ОШИБКА] Не удалось установить библиотеки.
  echo Проверь подключение к интернету и попробуй снова.
  echo.
  pause
  exit /b 1
)

:START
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
