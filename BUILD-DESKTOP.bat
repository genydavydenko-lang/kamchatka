@echo off
setlocal
title Kamchatka Desktop Builder
cd /d "%~dp0"

echo.
echo KAMCHATKA DESKTOP
echo =================
echo.
echo This local PowerShell builder has been removed because its
echo downloaded installer script triggered antivirus detection.
echo No antivirus protection should be disabled.
echo.
echo The Windows application is built by the repository's
echo GitHub Actions workflow on a clean Windows build runner.
echo.
echo Open this page to check the build:
echo https://github.com/genydavydenko-lang/kamchatka/actions/workflows/desktop.yml
echo.
echo When the build succeeds, download the artifact:
echo Kamchatka-Desktop-win-x64
echo.
pause
exit /b 0
