#!/bin/bash
# ============================================================
# FCP POS — One-Command Deploy
# Requirements: Docker Desktop installed and running
# ============================================================
set -e

GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'

echo ""
echo "============================================"
echo "  FCP POS — Deploying..."
echo "============================================"
echo ""

# Check Docker is running
if ! docker info > /dev/null 2>&1; then
  echo -e "${RED}ERROR: Docker is not running. Start Docker Desktop and try again.${NC}"
  exit 1
fi

# Create .env from example if it doesn't exist
if [ ! -f .env ]; then
  echo -e "${YELLOW}No .env found — creating from .env.example${NC}"
  cp .env.example .env
  echo -e "${RED}IMPORTANT: Edit .env now and set POSTGRES_PASSWORD and JWT_SECRET, then re-run this script.${NC}"
  exit 1
fi

# Validate critical secrets are set
if grep -q "CHANGE_ME" .env; then
  echo -e "${RED}ERROR: .env still has placeholder values. Edit .env and set real passwords first.${NC}"
  exit 1
fi

echo -e "${GREEN}[1/3] Building images (this takes a few minutes the first time)...${NC}"
docker compose build

echo -e "${GREEN}[2/3] Starting services...${NC}"
docker compose up -d

echo -e "${GREEN}[3/3] Waiting for server to be ready...${NC}"
for i in {1..30}; do
  if curl -sf http://localhost:${PORT:-3001}/api/health > /dev/null 2>&1; then
    break
  fi
  sleep 2
done

echo ""
echo -e "${GREEN}============================================${NC}"
echo -e "${GREEN}  FCP POS is running!${NC}"
echo -e "${GREEN}============================================${NC}"
echo ""
echo "  App:     http://localhost:${PORT:-3001}"
echo "  Default login:  admin / admin123"
echo ""
echo "  To stop:    docker compose down"
echo "  To view logs: docker compose logs -f server"
echo ""
