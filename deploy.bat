@echo off
REM ============================================================
REM FCP POS — One-Command Deploy (Windows)
REM Requirements: Docker Desktop installed and running
REM ============================================================

echo.
echo ============================================
echo   FCP POS - Deploying...
echo ============================================
echo.

REM Check Docker is available
docker info >/dev/null 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo ERROR: Docker is not running. Start Docker Desktop and try again.
    pause
    exit /b 1
)

REM Create .env from example if missing
if not exist .env (
    echo No .env found - creating from .env.example
    copy .env.example .env
    echo.
    echo IMPORTANT: Edit .env now and set POSTGRES_PASSWORD and JWT_SECRET
    echo Then run this script again.
    echo.
    notepad .env
    pause
    exit /b 1
)

REM Check for placeholder values
findstr /C:"CHANGE_ME" .env >/dev/null 2>&1
if %ERRORLEVEL% EQU 0 (
    echo ERROR: .env still has placeholder values. Set real passwords first.
    notepad .env
    pause
    exit /b 1
)

echo [1/2] Building and starting FCP POS...
docker compose up -d --build

echo.
echo [2/2] Waiting for server...
timeout /t 10 /nobreak >/dev/null

echo.
echo ============================================
echo   FCP POS is running!
echo ============================================
echo.
echo   Open in browser: http://localhost:3001
echo   Default login:   admin / admin123
echo.
echo   To stop:    docker compose down
echo   To restart: docker compose restart
echo.
pause
