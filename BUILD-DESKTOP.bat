@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0desktop\build-windows.ps1"
if errorlevel 1 (
  echo.
  echo BUILD FAILED. Read the error message above.
  pause
  exit /b 1
)
echo.
echo BUILD COMPLETED.
pause
