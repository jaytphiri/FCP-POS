@echo off
echo ==========================================
echo   FCP POS - Print Agent
echo ==========================================
echo.
echo Set PRINTER_TYPE, PRINTER_PATH env vars for your printer.
echo Default: PRINTER_TYPE=none (console output)
echo.
cd /d "%~dp0print-agent"
set PRINTER_TYPE=none
node src/index.js
pause
