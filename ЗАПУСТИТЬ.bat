@echo off
setlocal EnableExtensions
title Kamchatka Desktop
cd /d "%~dp0"

set "APP=%~dp0desktop\publish\Kamchatka.Desktop.exe"
if exist "%APP%" goto launch

set "APP=%~dp0Kamchatka.Desktop.exe"
if exist "%APP%" goto launch

echo.
echo KAMCHATKA DESKTOP IS NOT BUILT YET
echo.
echo This launcher will NOT open the website in a browser.
echo The standalone application file was not found:
echo   desktop\publish\Kamchatka.Desktop.exe
echo.
echo Download the ready Windows desktop package from the Releases page,
echo or build the desktop application first.
echo.
pause
exit /b 1

:launch
start "" "%APP%"
exit /b 0
