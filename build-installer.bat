@echo off
setlocal
cd /d "%~dp0"

echo Building the Windows MSI and NSIS installers...
call npm run tauri -- build
set "BUILD_EXIT_CODE=%ERRORLEVEL%"
if not "%BUILD_EXIT_CODE%"=="0" goto build_failed

echo.
echo Installer build completed.
echo MSI:  src-tauri\target\release\bundle\msi
echo NSIS: src-tauri\target\release\bundle\nsis
pause
exit /b 0

:build_failed
echo.
echo Installer build failed with exit code %BUILD_EXIT_CODE%.
pause
exit /b %BUILD_EXIT_CODE%
