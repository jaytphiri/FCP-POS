#!/usr/bin/env node
/**
 * FCP POS — Build & Package Script
 *
 * What this creates:
 *   build/FCP-Deploy/
 *     fcp-server-image.tar.gz   — pre-built Docker image (server + client)
 *     docker-compose.yml         — deployment compose (no build step)
 *     .env                       — pre-filled pharmacy config
 *     START.bat                  — double-click to launch (Windows)
 *     STOP.bat                   — double-click to stop
 *     START.sh                   — launch for Linux/Mac
 *     README.txt                 — plain-English instructions
 *
 * Requirements on THIS (build) machine:
 *   - Node.js, Docker Desktop running
 *
 * Requirements on the TARGET (pharmacy) machine:
 *   - Docker Desktop installed (one-time, free from docker.com)
 *   - Nothing else — no Node.js, no PostgreSQL, no Redis
 *
 * Usage:  node build.js
 */

const { execSync, spawnSync } = require('child_process');
const fs   = require('fs');
const path = require('path');

const ROOT       = __dirname;
const DEPLOY_DIR = path.join(ROOT, 'build', 'FCP-Deploy');
const IMAGE_NAME = 'fcp-pos';
const IMAGE_TAG  = 'latest';
const IMAGE_FULL = `${IMAGE_NAME}:${IMAGE_TAG}`;

// ── helpers ──────────────────────────────────────────────────────────────────

function run(cmd, cwd = ROOT, opts = {}) {
  console.log(`  > ${cmd}`);
  execSync(cmd, { cwd, stdio: 'inherit', ...opts });
}

function step(n, total, msg) {
  console.log(`\n[${n}/${total}] ${msg}`);
}

function checkDocker() {
  const r = spawnSync('docker', ['info'], { stdio: 'pipe' });
  if (r.status !== 0) {
    console.error('\nERROR: Docker is not running. Start Docker Desktop and try again.');
    process.exit(1);
  }
}

// ── main ─────────────────────────────────────────────────────────────────────

console.log('\n╔══════════════════════════════════════╗');
console.log('║     FCP POS — Building Package       ║');
console.log('╚══════════════════════════════════════╝\n');

const STEPS = 5;

// 1. Check Docker
step(1, STEPS, 'Checking Docker...');
checkDocker();
console.log('  Docker is running ✓');

// 2. Clean previous build
step(2, STEPS, 'Cleaning previous build...');
if (fs.existsSync(path.join(ROOT, 'build'))) {
  fs.rmSync(path.join(ROOT, 'build'), { recursive: true, force: true });
}
fs.mkdirSync(DEPLOY_DIR, { recursive: true });
console.log(`  Output folder: build/FCP-Deploy/`);

// 3. Build Docker image (linux/amd64 — runs on any x86 Windows/Linux PC)
step(3, STEPS, 'Building Docker image (this takes a few minutes)...');
run(
  `docker build --platform linux/amd64 -t ${IMAGE_FULL} -f server/Dockerfile .`,
  ROOT
);
console.log(`  Image built: ${IMAGE_FULL} ✓`);

// 4. Export image to compressed tar
step(4, STEPS, 'Exporting image to file...');
const imageTar = path.join(DEPLOY_DIR, 'fcp-server-image.tar.gz');
run(`docker save ${IMAGE_FULL} | gzip > "${imageTar}"`, ROOT, { shell: true });
const sizeMB = (fs.statSync(imageTar).size / 1024 / 1024).toFixed(0);
console.log(`  Exported: fcp-server-image.tar.gz (${sizeMB} MB) ✓`);

// 5. Create all deployment files
step(5, STEPS, 'Creating deployment files...');

// ── docker-compose.yml (deploy version — uses image, no build) ──────────────
const composeYml = `version: '3.9'

services:

  postgres:
    image: postgres:16-alpine
    container_name: fcp_postgres
    restart: unless-stopped
    environment:
      POSTGRES_DB:       \${POSTGRES_DB:-fcppos}
      POSTGRES_USER:     \${POSTGRES_USER:-fcpuser}
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U \${POSTGRES_USER:-fcpuser} -d \${POSTGRES_DB:-fcppos}"]
      interval: 10s
      timeout: 5s
      retries: 10

  redis:
    image: redis:7-alpine
    container_name: fcp_redis
    restart: unless-stopped
    command: redis-server --appendonly yes
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 5s
      retries: 10

  server:
    image: fcp-pos:latest
    container_name: fcp_server
    restart: unless-stopped
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_healthy
    environment:
      NODE_ENV:                production
      PORT:                    \${PORT:-3001}
      HOST:                    0.0.0.0
      DATABASE_URL:            postgresql://\${POSTGRES_USER:-fcpuser}:\${POSTGRES_PASSWORD}@postgres:5432/\${POSTGRES_DB:-fcppos}
      REDIS_URL:               redis://redis:6379
      JWT_SECRET:              \${JWT_SECRET}
      JWT_EXPIRES_IN:          \${JWT_EXPIRES_IN:-12h}
      DEFAULT_CURRENCY:        \${DEFAULT_CURRENCY:-MWK}
      DEFAULT_CURRENCY_SYMBOL: \${DEFAULT_CURRENCY_SYMBOL:-MK}
      DEFAULT_TAX_RATE:        \${DEFAULT_TAX_RATE:-0.16}
      DEFAULT_TIMEZONE:        \${DEFAULT_TIMEZONE:-Africa/Blantyre}
      RECEIPT_STORE_NAME:      \${RECEIPT_STORE_NAME:-FCP Pharmacy}
      RECEIPT_STORE_ADDRESS:   \${RECEIPT_STORE_ADDRESS:-}
      RECEIPT_STORE_PHONE:     \${RECEIPT_STORE_PHONE:-}
      RECEIPT_STORE_FOOTER:    \${RECEIPT_STORE_FOOTER:-Thank you!}
      EXPIRY_ALERT_DAYS:       \${EXPIRY_ALERT_DAYS:-90}
      MAX_CASHIER_DISCOUNT:    \${MAX_CASHIER_DISCOUNT:-5}
      BACKUP_DIR:              /app/backups
    volumes:
      - server_backups:/app/backups
    ports:
      - "\${PORT:-3001}:\${PORT:-3001}"

volumes:
  postgres_data:
  redis_data:
  server_backups:
`;
fs.writeFileSync(path.join(DEPLOY_DIR, 'docker-compose.yml'), composeYml);

// ── .env (pre-filled for FCP Pharmacy) ───────────────────────────────────────
const envContent = `# ================================================
# FCP POS — Configuration
# Edit store details below, then run START.bat
# ================================================

# ── Database ─────────────────────────────────────
POSTGRES_DB=fcppos
POSTGRES_USER=fcpuser
POSTGRES_PASSWORD=FcpPharmacy2024!

# ── Security (keep this secret) ──────────────────
JWT_SECRET=fcp-pharmacy-limbe-secure-jwt-secret-key-2024

# ── Server port ──────────────────────────────────
PORT=3001

# ── Store details ────────────────────────────────
RECEIPT_STORE_NAME=FAMILY CARE PHARMACY
RECEIPT_STORE_ADDRESS=OPPOSITE LMJ HOSPITAL, LIMBE
RECEIPT_STORE_PHONE=+265-998-733-592
RECEIPT_STORE_FOOTER=HEALING BEGINS HERE!

# ── Currency & Tax ───────────────────────────────
DEFAULT_CURRENCY=MWK
DEFAULT_CURRENCY_SYMBOL=MK
DEFAULT_TAX_RATE=0.16
DEFAULT_TIMEZONE=Africa/Blantyre

# ── Operations ───────────────────────────────────
EXPIRY_ALERT_DAYS=90
MAX_CASHIER_DISCOUNT=5
`;
fs.writeFileSync(path.join(DEPLOY_DIR, '.env'), envContent);

// ── START.bat (Windows) ───────────────────────────────────────────────────────
const startBat = `@echo off
title FCP POS - Starting...
color 0A

echo.
echo  =============================================
echo    FAMILY CARE PHARMACY - POS System
echo  =============================================
echo.

REM Check Docker is running
docker info >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    color 0C
    echo  ERROR: Docker Desktop is not running!
    echo.
    echo  Please start Docker Desktop from your taskbar
    echo  (look for the whale icon), wait for it to load,
    echo  then run this file again.
    echo.
    pause
    exit /b 1
)

echo  [1/3] Loading FCP POS image...
docker image inspect fcp-pos:latest >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo        First run: importing image (may take 1-2 minutes)...
    docker load -i fcp-server-image.tar.gz
    if %ERRORLEVEL% NEQ 0 (
        color 0C
        echo  ERROR: Could not load image. Make sure fcp-server-image.tar.gz is in this folder.
        pause
        exit /b 1
    )
)
echo        Image ready.

echo  [2/3] Starting services (database, server)...
docker compose up -d
if %ERRORLEVEL% NEQ 0 (
    color 0C
    echo  ERROR: Failed to start services.
    echo  Run STOP.bat first, then try START.bat again.
    pause
    exit /b 1
)

echo  [3/3] Waiting for server to be ready...
:WAIT
timeout /t 3 /nobreak >nul
curl -sf http://localhost:3001/api/health >nul 2>&1
if %ERRORLEVEL% NEQ 0 goto WAIT

echo.
echo  =============================================
echo    FCP POS is RUNNING!
echo  =============================================
echo.
echo  Open in browser:  http://localhost:3001
echo  From other PCs:   http://[THIS-PC-IP]:3001
echo.
echo  Default login:
echo    Username: admin
echo    Password: admin123
echo.
echo  To find this PC IP: open cmd and type ipconfig
echo.

REM Open browser automatically
start "" "http://localhost:3001"

echo  Press any key to close this window (server keeps running)
pause >nul
`;
fs.writeFileSync(path.join(DEPLOY_DIR, 'START.bat'), startBat);

// ── STOP.bat (Windows) ────────────────────────────────────────────────────────
const stopBat = `@echo off
title FCP POS - Stopping...
echo.
echo  Stopping FCP POS...
docker compose down
echo.
echo  All services stopped.
echo  Your data is saved and will be there next time you start.
echo.
pause
`;
fs.writeFileSync(path.join(DEPLOY_DIR, 'STOP.bat'), stopBat);

// ── RESTART.bat (Windows) ─────────────────────────────────────────────────────
const restartBat = `@echo off
title FCP POS - Restarting...
echo  Restarting FCP POS...
docker compose restart server
echo  Done. Refresh your browser.
pause
`;
fs.writeFileSync(path.join(DEPLOY_DIR, 'RESTART.bat'), restartBat);

// ── START.sh (Linux/Mac) ──────────────────────────────────────────────────────
const startSh = `#!/bin/bash
echo ""
echo " ============================================="
echo "   FAMILY CARE PHARMACY - POS System"
echo " ============================================="
echo ""

if ! docker info > /dev/null 2>&1; then
  echo " ERROR: Docker is not running. Start Docker Desktop first."
  exit 1
fi

echo " [1/3] Loading image..."
if ! docker image inspect fcp-pos:latest > /dev/null 2>&1; then
  docker load -i fcp-server-image.tar.gz
fi

echo " [2/3] Starting services..."
docker compose up -d

echo " [3/3] Waiting for server..."
until curl -sf http://localhost:3001/api/health > /dev/null 2>&1; do sleep 2; done

echo ""
echo " FCP POS is running at: http://localhost:3001"
echo " Login: admin / admin123"
echo ""
`;
fs.writeFileSync(path.join(DEPLOY_DIR, 'START.sh'), startSh);
try { fs.chmodSync(path.join(DEPLOY_DIR, 'START.sh'), '755'); } catch {}

// ── README.txt ────────────────────────────────────────────────────────────────
const readme = `FAMILY CARE PHARMACY — POS System
==================================

FIRST-TIME SETUP (do this ONCE on the server PC):
--------------------------------------------------
1. Install Docker Desktop:
   → Download from: https://www.docker.com/products/docker-desktop/
   → Install and restart the PC when prompted
   → Start Docker Desktop from the Start menu
   → Wait for the whale icon in the taskbar to show "Docker Desktop is running"

2. Double-click START.bat
   → It will import the server image (takes 1-2 min on first run)
   → Then automatically open the pharmacy system in your browser

DAILY USE:
----------
• Start system:   Double-click START.bat
• Stop system:    Double-click STOP.bat
• Open in browser: http://localhost:3001

DEFAULT LOGIN:
--------------
  Username: admin
  Password: admin123
  (Change password after first login!)

OTHER PCs ON THE SAME NETWORK (tills, dispensary):
---------------------------------------------------
1. Find the server PC's IP address:
   → On the server PC: open Command Prompt, type: ipconfig
   → Look for "IPv4 Address" e.g. 192.168.1.50

2. On each till/dispensary PC, open a browser and go to:
   → http://192.168.1.50:3001  (replace with your server IP)

PRINT AGENT (for thermal receipt printer + cash drawer):
---------------------------------------------------------
• Run start-print-agent.bat on the PC connected to the printer
• Printer must be connected via USB to that PC

SUPPORT:
--------
• Your data is stored safely inside Docker volumes
• It persists across restarts — STOP.bat does NOT delete data
• To backup: docker exec fcp_postgres pg_dump -U fcpuser fcppos > backup.sql
`;
fs.writeFileSync(path.join(DEPLOY_DIR, 'README.txt'), readme);

// ── Done ─────────────────────────────────────────────────────────────────────

// Copy print agent scripts if they exist
const printAgentSrc = path.join(ROOT, 'print-agent');
if (fs.existsSync(printAgentSrc)) {
  const printAgentDest = path.join(DEPLOY_DIR, 'print-agent');
  copyDir(printAgentSrc, printAgentDest);
  // Copy the start-print-agent.bat
  const paBat = path.join(ROOT, 'start-print-agent.bat');
  if (fs.existsSync(paBat)) {
    fs.copyFileSync(paBat, path.join(DEPLOY_DIR, 'start-print-agent.bat'));
  }
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    entry.isDirectory() ? copyDir(s, d) : fs.copyFileSync(s, d);
  }
}

// Calculate total size
function folderSizeMB(dir) {
  let total = 0;
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) total += folderSizeMB(p);
    else total += fs.statSync(p).size;
  }
  return total;
}
const totalMB = (folderSizeMB(DEPLOY_DIR) / 1024 / 1024).toFixed(0);

console.log('\n╔══════════════════════════════════════╗');
console.log('║          BUILD COMPLETE ✓            ║');
console.log('╚══════════════════════════════════════╝');
console.log('');
console.log(`  Output folder:  build/FCP-Deploy/   (${totalMB} MB total)`);
console.log('');
console.log('  Contents:');
console.log('    fcp-server-image.tar.gz  ← the pre-built app');
console.log('    docker-compose.yml       ← service configuration');
console.log('    .env                     ← pharmacy settings');
console.log('    START.bat                ← launch on Windows');
console.log('    STOP.bat                 ← stop on Windows');
console.log('    README.txt               ← instructions');
console.log('');
console.log('  TO DEPLOY:');
console.log('  1. Copy the entire FCP-Deploy/ folder to a USB drive');
console.log('  2. On the pharmacy PC: install Docker Desktop (one-time)');
console.log('  3. Double-click START.bat');
console.log('  4. Done — browser opens automatically');
console.log('');
