@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Checking Firebase and Al-Muhtaseb connection...
"%~dp0node\node.exe" "%~dp0src\index.js" --test %1
echo.
pause
