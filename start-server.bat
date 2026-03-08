@echo off
echo ==========================================
echo   FCP POS - Starting Server
echo ==========================================
echo.
cd /d "%~dp0server"
echo Running database migrations...
call npx prisma migrate deploy
echo.
echo Starting server on port 3000...
echo Clients can connect at: http://YOUR_IP:3000
echo.
call npx tsx src/index.ts
pause
