# FCP POS - Setup & Deployment Guide

Complete guide to setting up the FCP Pharmacy POS system on new machines from scratch.

---

## Overview

The system has two parts:

| Component | Runs on | What it does |
|---|---|---|
| **FCP Server** | Manager's office PC (1 machine) | Runs the database, API, and serves the web interface |
| **FCP Client** | Till PCs, Dispensary PCs (any number) | Opens a browser pointing to the server — no install needed |

All machines must be on the **same local network (LAN/WiFi)**.

---

## PART 1: Server Setup (Manager's PC)

### Option A: Quick Setup (Packaged .exe — no coding required)

This is the recommended method for production deployment.

#### What you need

- Windows 10 or 11
- The `FCP-Server` folder (89 MB)
- The `FCP-POS-Client.bat` file

#### Step 1: Copy the server folder

Copy the entire `FCP-Server` folder to a permanent location on the manager's PC. Example:

```
C:\FCP-Server\
```

The folder contains:

```
FCP-Server/
  fcp-server.exe           <- The server application
  start-server.bat         <- Double-click to start
  .env                     <- Configuration file (edit this)
  prisma/
    query_engine-windows.dll.node
    schema.prisma
    migrations/
  public/                  <- Web interface files
    index.html
    assets/
  data/
    pharmacy.db            <- Pre-built database with default users & products
```

#### Step 2: Edit the configuration

Open `C:\FCP-Server\.env` in Notepad and update these values:

```ini
# IMPORTANT: Change this to a random string for security
JWT_SECRET=your-unique-secret-phrase-here

# Your pharmacy name (shown on receipts and UI)
RECEIPT_STORE_NAME=Your Pharmacy Name
RECEIPT_STORE_ADDRESS=Your Street Address
RECEIPT_STORE_PHONE=+265-xxx-xxx-xxx

# Currency (MWK for Malawi Kwacha)
DEFAULT_CURRENCY=MWK
DEFAULT_CURRENCY_SYMBOL=MK

# Tax rate (0.165 = 16.5%)
DEFAULT_TAX_RATE=0.165

# Server port (3000 is default, only change if needed)
PORT=3000
```

Save the file.

#### Step 3: Allow through Windows Firewall

When you first run the server, Windows may ask about firewall access. **Click "Allow access"** for both Private and Public networks. This lets other PCs on your LAN connect to it.

If you miss the popup, manually allow it:

1. Open **Windows Defender Firewall** (search in Start menu)
2. Click **Allow an app or feature through Windows Defender Firewall**
3. Click **Change settings**, then **Allow another app**
4. Browse to `C:\FCP-Server\fcp-server.exe`
5. Check both **Private** and **Public**
6. Click **OK**

#### Step 4: Start the server

Double-click `start-server.bat` (or `fcp-server.exe` directly).

You should see:

```
==================================================
  Pharmacy POS Server
  Running on http://0.0.0.0:3000
  Environment: production
==================================================
```

**Leave this window open.** Closing it stops the server.

#### Step 5: Find the server's IP address

Open a **Command Prompt** on the server PC and type:

```
ipconfig
```

Look for your network adapter (usually "Ethernet adapter" or "Wi-Fi adapter") and find the **IPv4 Address**. It will look like:

```
IPv4 Address. . . . . . . . . . . : 192.168.1.50
```

Write down this IP — you'll need it for client PCs.

#### Step 6: Test it

On the server PC, open a browser and go to:

```
http://localhost:3000
```

You should see the FCP POS login page.

#### Step 7: Log in

The database comes **pre-built and seeded** with default data. No extra setup needed.

Log in with the default admin account:

| Username | Password | Role |
|---|---|---|
| `admin` | `password123` | ADMIN — Full access |
| `manager` | `password123` | MANAGER — Reports, inventory |
| `pharmacist` | `password123` | PHARMACIST — Dispensing |
| `cashier` | `password123` | OTC_CASHIER — Till sales only |

**IMPORTANT:** Change all passwords immediately after first login (Admin > Users).

The database also includes:
- 1 branch ("Main Branch")
- 9 product categories
- 18 sample products with stock (OTC and prescription)
- 1 supplier
- Reorder rules for all products

---

### Option B: Development Setup (with Node.js — for developers)

Use this method if you want to modify the code, run in development mode, or seed the database for the first time.

#### What you need

- Windows 10 or 11
- **Node.js v18 or higher** — download from https://nodejs.org (LTS recommended)
- **Git** (optional) — download from https://git-scm.com
- The FCP project source code folder

#### Step 1: Install Node.js

1. Download Node.js LTS from https://nodejs.org
2. Run the installer, accept all defaults
3. **Restart your PC** after installation
4. Verify it works — open Command Prompt and type:

```
node --version
npm --version
```

Both should show version numbers.

#### Step 2: Get the project files

Copy the entire `FCP` project folder to your PC. Example:

```
C:\Users\YourName\Documents\FCP\
```

#### Step 3: Install dependencies

Open a **terminal** (Command Prompt, PowerShell, or Git Bash) and run:

```bash
cd C:\Users\YourName\Documents\FCP
npm run install:all
```

This installs dependencies for the server, client, and print agent. It may take 2-5 minutes.

#### Step 4: Set up the database

```bash
cd server
npx prisma migrate deploy
```

This creates the SQLite database file at `server/prisma/pharmacy.db` and sets up all tables.

#### Step 5: Seed the database (first time only)

```bash
cd server
npx prisma db seed
```

This creates:
- Default branch ("Main Branch")
- 4 user accounts
- Product categories
- 18 sample products with stock
- A supplier

**Default login accounts:**

| Username | Password | Role |
|---|---|---|
| `admin` | `password123` | ADMIN — Full access to everything |
| `manager` | `password123` | MANAGER — Reports, inventory, users |
| `pharmacist` | `password123` | PHARMACIST — Dispensing, inventory |
| `cashier` | `password123` | OTC_CASHIER — OTC sales only |

**IMPORTANT:** Change these passwords immediately after first login! Go to Admin > Users.

#### Step 6: Configure environment

Edit `server/.env`:

```bash
# Open in Notepad:
notepad server\.env
```

Update `JWT_SECRET`, `RECEIPT_STORE_NAME`, currency, and other settings as needed (same fields described in Option A, Step 2).

#### Step 7: Start the system

**For development (with hot-reload):**

```bash
npm run dev
```

This starts:
- Server on port **3000** (API + static files)
- Vite dev server on port **5173** (hot-reload for development)

Use `http://localhost:5173` for development (instant updates when you edit code).
Use `http://localhost:3000` for the production-like experience.

**For production:**

```bash
npm run build
npm start
```

This builds the client, then starts only the server on port 3000.

#### Step 8: Build the packaged exe (optional)

To create the standalone exe for deployment:

```bash
node build.js
```

Output goes to `build/FCP-Server/` and `build/FCP-POS-Client.bat`.

---

## PART 2: Client Setup (Till & Dispensary PCs)

Client PCs don't need any software installed — they just open a browser.

### Option A: Using the shortcut file (recommended)

1. Copy `FCP-POS-Client.bat` to the Desktop of each client PC
2. Right-click the file and choose **Edit**
3. Change the `SERVER_IP` line to match the server's IP address:

```bat
set SERVER_IP=192.168.1.50
```

4. Save and close
5. Double-click `FCP-POS-Client.bat` to open the POS

This opens Chrome (or Edge) in fullscreen app mode — no address bar, no tabs, looks like a native app.

### Option B: Manual browser setup

1. Open Chrome or Edge on the client PC
2. Navigate to `http://SERVER-IP:3000` (replace SERVER-IP with the actual IP)
   - Example: `http://192.168.1.50:3000`
3. To make it fullscreen: press **F11**
4. Bookmark it or pin the tab for quick access

### Making it auto-start

To have the POS open automatically when the PC turns on:

1. Press **Win + R**, type `shell:startup`, press Enter
2. Copy `FCP-POS-Client.bat` into the folder that opens
3. Now it will auto-launch at every login

---

## PART 3: First-Time Use Walkthrough

### 1. Login as Admin

- Open the POS in a browser
- Username: `admin`, Password: `password123`

### 2. Change default passwords

- Go to **Admin > Users**
- Click each user and change their password
- Use strong passwords (8+ characters, mix of letters and numbers)

### 3. Configure your branch

- Go to **Admin > Users** tab, then click **Branch Settings**
- Set the **Default Float** amount (the cash amount the register starts with each day)
- This float is used automatically every time someone opens the day

### 4. Add your real products

- Go to **Products**
- You can edit the sample products or delete them and add your own
- For each product, set:
  - Name, SKU, barcode (optional)
  - Category
  - Default sell price
  - Whether it's OTC visible (shows on the cashier POS screen)
  - Whether it requires a prescription

### 5. Add inventory

- Go to **Inventory**
- For each product, add batches with:
  - Batch number
  - Expiry date
  - Quantity received
  - Cost price (the system calculates margins for you)

### 6. Start a business day

- The red bar at the bottom of the screen says **"Day Closed"**
- Click **"Start of Day"** — this opens the register for the day
- The float amount (set by admin in Branch Settings) is automatically applied
- **Start Shift** to begin your personal shift

### 7. Make your first sale

- Go to **POS** (OTC Sales)
- Search for a product or click it from the grid
- Adjust quantity, apply discount if needed
- Click **Charge**, choose payment method (Cash/Card/Mobile)
- If cash: enter amount received, see change due
- Sale is recorded

### 8. End of day

- At close of business, click **"Close Shift"** on the bottom bar
- Enter the **actual cash in the drawer** — the system calculates variance (shortage/overage)
- View the **Shift Report** with revenue, profit, and payment breakdown
- Then click **"End of Day"** to close the register
- View the **Z-Report** with the full day's summary

---

## PART 4: Network & Troubleshooting

### Network Requirements

| Requirement | Details |
|---|---|
| Network type | LAN (ethernet) or WiFi — all PCs on same network |
| Server PC | Must stay on and running while POS is in use |
| Internet | **Not required** — everything runs locally |
| Speed | Standard 100Mbps LAN is more than enough |

### Common Issues

#### "Cannot connect" from client PC

1. Check the server PC is on and `fcp-server.exe` is running
2. Verify the IP address: on server PC, run `ipconfig`
3. Check firewall: make sure port 3000 is allowed (see Part 1, Step 3)
4. Test connectivity: on client PC, open Command Prompt and run `ping SERVER-IP`
5. Try `http://SERVER-IP:3000` directly in the browser

#### "Port 3000 is already in use"

Another program is using port 3000. Either:
- Close the other program
- Or change the port in `.env`: `PORT=3001` (then update client shortcuts too)

#### Login page appears but can't login

- Make sure the database has been seeded (see Part 1, Option B, Step 5)
- Check that the `data/pharmacy.db` file exists in the server folder
- Default credentials: `admin` / `password123`

#### Server closes when I close the terminal

The server runs inside the terminal window. Keep it open. To run it as a background service:
- Use **Task Scheduler** in Windows to start `fcp-server.exe` at login
- Or use a tool like **NSSM** (Non-Sucking Service Manager) to install it as a Windows service

#### Browser shows old/cached version

- Press **Ctrl + Shift + R** to hard-refresh
- Or clear browser cache: **Ctrl + Shift + Delete** > clear cached images and files

#### Closing the browser logs me out

This is by design. The system uses session storage — closing the browser tab clears your session for security. This prevents the next person from accessing someone else's account.

---

## PART 5: Backups

The entire database is a single file: `pharmacy.db` in the `data/` folder (or `server/prisma/` for dev setup).

### Manual backup

1. Stop the server
2. Copy `pharmacy.db` to a USB drive or network share
3. Restart the server

### Recommended backup schedule

- **Daily**: Copy `pharmacy.db` to a USB drive at end of day
- **Weekly**: Copy to a different USB or network location
- Keep at least 7 days of backups

### Restoring from backup

1. Stop the server
2. Replace `pharmacy.db` with your backup copy
3. Start the server

---

## PART 6: Moving to a New Server PC

1. Copy the entire `FCP-Server` folder to the new PC
2. The `data/pharmacy.db` file contains all your data — make sure it's included
3. Update the `.env` file if needed
4. Start the server on the new PC
5. Find the new PC's IP address (`ipconfig`)
6. Update `SERVER_IP` in all client shortcut files to the new IP

---

## Quick Reference

| Action | How |
|---|---|
| Start server | Double-click `start-server.bat` |
| Stop server | Close the terminal window (or Ctrl+C) |
| Open POS on server | Browse to `http://localhost:3000` |
| Open POS on client | Double-click `FCP-POS-Client.bat` |
| Find server IP | Run `ipconfig` in Command Prompt |
| Backup database | Copy `data/pharmacy.db` |
| Change settings | Edit `.env` and restart server |
| Default admin login | `admin` / `password123` |
