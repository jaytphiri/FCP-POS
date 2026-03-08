# FCP Pharmacy POS System

A complete multi-branch pharmacy point-of-sale system with OTC sales, prescription dispensing, inventory management, financial reporting, and day session management.

**Currency:** MWK (MK) | **Database:** SQLite (Prisma ORM) | **Auth:** JWT + RBAC | **LAN Deployed**

---

## Table of Contents

1. [Quick Start](#quick-start)
2. [Architecture](#architecture)
3. [User Roles & Permissions](#user-roles--permissions)
4. [System Modules](#system-modules)
   - [Authentication & Security](#1-authentication--security)
   - [Day Session Management (SOD/EOD)](#2-day-session-management-sodeod)
   - [OTC Point of Sale](#3-otc-point-of-sale)
   - [Prescription Dispensing](#4-prescription-dispensing)
   - [Product Management](#5-product-management)
   - [Inventory Management](#6-inventory-management)
   - [Stock Take](#7-stock-take)
   - [Reports & Analytics](#8-reports--analytics)
   - [User & Branch Management](#9-user--branch-management)
   - [Audit Logging](#10-audit-logging)
   - [Print Agent](#11-print-agent-escpos)
5. [User Workflows by Role](#user-workflows-by-role)
6. [API Reference](#api-reference)
7. [Data Models](#data-models)
8. [Environment Configuration](#environment-configuration)
9. [Deployment & Operations](#deployment--operations)

---

## Quick Start

### Prerequisites
- **Node.js 18+** ([download](https://nodejs.org/))
- A modern browser (Chrome/Edge recommended)

### Installation

```bash
# 1. Install all dependencies
npm run install:all

# 2. Set up database (migrate + seed)
npm run db:migrate
npm run db:seed

# 3. Start development (server + client)
npm run dev
```

### Default Login Credentials (password: `password123`)

| Username | Role | Full Name | Default Screen |
|----------|------|-----------|----------------|
| admin | ADMIN | System Administrator | Dashboard |
| pharmacist | PHARMACIST | Dr. Jane Pharmacist | Dispense |
| cashier | OTC_CASHIER | John Cashier | OTC POS |
| manager | MANAGER | Mary Manager | Dashboard |

**Change passwords immediately in production!**

### Access Points

| Service | URL |
|---------|-----|
| Server API | `http://localhost:3000` |
| Client Dev | `http://localhost:5173` |
| LAN Access | `http://<SERVER_IP>:3000` |
| Print Agent | `http://localhost:9100` |

To find your LAN IP: `ipconfig` (Windows) or `hostname -I` (Linux)

---

## Architecture

```
┌──────────────┐     HTTP/WS      ┌──────────────┐
│ OTC Terminal │ <───────────────> │              │
│ (Browser)    │                   │   Express    │
├──────────────┤                   │   Server     │
│ Dispense     │ <───────────────> │   + Socket   │ <──> SQLite DB
│ Terminal     │                   │   .IO        │
├──────────────┤                   │              │
│ Admin        │ <───────────────> │  :3000       │
│ Terminal     │                   └──────────────┘
└──────────────┘

Each terminal is just a browser tab.
Print Agent (optional) runs on terminals with thermal printers.
```

### Project Structure

```
FCP/
├── server/               Express + TypeScript + Prisma + SQLite
│   ├── prisma/
│   │   ├── schema.prisma   18 models (User, Product, Sale, etc.)
│   │   ├── seed.ts         Default data (users, products, categories)
│   │   └── migrations/     Database migrations
│   └── src/
│       ├── index.ts        Server entry point (Express + Socket.IO)
│       ├── routes/          10 route files (auth, sales, dispense, etc.)
│       │   ├── auth.ts         Login, logout, change password
│       │   ├── sales.ts        Checkout, void, return
│       │   ├── dispense.ts     Prescription orders
│       │   ├── products.ts     Product CRUD + batches
│       │   ├── inventory.ts    Stock adjustments, GRN, movements
│       │   ├── stocktake.ts    Physical counts
│       │   ├── daySession.ts   SOD, EOD, shifts
│       │   ├── reports.ts      10 report endpoints
│       │   ├── branches.ts     Branch CRUD
│       │   └── users.ts        User management
│       ├── middleware/
│       │   ├── auth.ts              JWT + RBAC + permissions
│       │   ├── daySessionGuard.ts   Block sales when day is closed
│       │   └── validate.ts          Express-validator wrapper
│       └── utils/
│           ├── audit.ts       Audit log helper
│           ├── config.ts      Environment config
│           ├── db.ts          Prisma client
│           └── sequence.ts    Auto-incrementing number generator
├── client/               React + TypeScript + Vite + Tailwind
│   └── src/
│       ├── App.tsx           Router + protected routes
│       ├── pages/
│       │   ├── Login.tsx           Login form
│       │   ├── Dashboard.tsx       KPIs + alerts (Admin/Manager)
│       │   ├── OTCPos.tsx          Point of sale (Cashier)
│       │   ├── DispensePage.tsx    Dispense orders list (Pharmacist)
│       │   ├── DispenseForm.tsx    Create/edit dispense order
│       │   ├── AdminProducts.tsx   Product management (Admin)
│       │   ├── AdminUsers.tsx      Users + branch settings (Admin)
│       │   ├── AdminInventory.tsx  Stock management (Admin/Manager)
│       │   ├── AdminStockTake.tsx  Physical counts (Admin)
│       │   └── Reports.tsx         11 report tabs
│       ├── components/
│       │   ├── Layout.tsx         Nav header + page container + DayBar
│       │   ├── DayBar.tsx         Persistent SOD/EOD bottom bar
│       │   ├── PaymentModal.tsx   Payment method selector
│       │   └── ReceiptModal.tsx   Receipt display + print
│       ├── store/
│       │   ├── authStore.ts       Auth state (sessionStorage)
│       │   ├── cartStore.ts       Shopping cart state
│       │   └── daySessionStore.ts Day session state
│       └── services/
│           ├── api.ts             Axios instance + interceptors
│           └── socket.ts          Socket.IO client
└── print-agent/          ESC/POS thermal printer bridge
    └── src/index.js        HTTP server for print + cash drawer
```

### Key Technologies

| Layer | Technologies |
|-------|-------------|
| Backend | Node.js, Express, TypeScript, Prisma ORM, SQLite, Socket.IO, JWT, bcrypt |
| Frontend | React 18, TypeScript, React Router v6, Zustand, Axios, Tailwind CSS, Vite |
| Real-time | Socket.IO (dispense queue notifications between terminals) |
| Printing | ESC/POS commands via HTTP print agent |

---

## User Roles & Permissions

### Role Overview

| Role | Purpose | Default Screen | Key Capability |
|------|---------|---------------|----------------|
| **ADMIN** | Full system control | Dashboard | Everything |
| **MANAGER** | Operational oversight | Dashboard | Sales, inventory, reports |
| **OTC_CASHIER** | Retail sales at counter | OTC POS | Checkout, limited discount |
| **PHARMACIST** | Prescription dispensing | Dispense | Create Rx orders, send to OTC |

### Permission Matrix

| Permission | ADMIN | MANAGER | OTC_CASHIER | PHARMACIST |
|-----------|:-----:|:-------:|:-----------:|:----------:|
| **Products** | | | | |
| Create/Edit/Delete products | X | | | |
| View all products | X | X | X | X |
| **Sales** | | | | |
| Create sale (checkout) | X | X | X | |
| Void sale | X | X | | |
| Return items | X | X | | |
| View sales history | X | X | X | |
| Unlimited discounts | X | X | | |
| Limited discount (max 5%) | | | X | |
| **Dispensing** | | | | |
| Create/send dispense order | X | | | X |
| View dispense queue | X | X | X | X |
| **Inventory** | | | | |
| Adjust stock | X | | | |
| Receive stock (GRN) | X | | | |
| Transfer between branches | X | X | | |
| View stock levels | X | X | X | X |
| **Stock Take** | | | | |
| Initiate/close stock take | X | | | |
| Count items | X | X | X | X |
| **Reports** | | | | |
| Sales/Financial reports | X | X | | |
| Inventory/Expiry reports | X | X | | X |
| Dispense reports | X | X | | X |
| Audit log | X | | | |
| **Administration** | | | | |
| Manage users | X | | | |
| Manage branches + float | X | | | |
| Manage suppliers | X | | | |

---

## System Modules

### 1. Authentication & Security

**How it works:**
- JWT token-based authentication with 12-hour expiry
- Tokens stored in **sessionStorage** (not localStorage) -- closing the browser tab or window automatically logs the user out for security
- All API requests include the JWT via `Authorization: Bearer` header
- 401 responses auto-clear the session and redirect to login
- Every login and logout is recorded in the audit log with IP address

**Key behaviors:**
- User closes browser/tab -> session cleared -> must log in again
- User clicks Logout -> audit-logged -> redirected to login
- User can log out and another person can log in on the same machine
- Day session persists server-side regardless of who is logged in
- Failed login returns generic "Invalid credentials" (no user enumeration)

---

### 2. Day Session Management (SOD/EOD)

**Location:** Persistent bottom bar on every page (DayBar component)

**Purpose:** Controls when the shop is "open for business." Without an open day session, no sales or dispense orders can be processed (server enforces this with middleware).

#### Start of Day (SOD)

1. Any user can click "Start of Day" in the red bottom bar
2. System uses the **admin-set default float** from branch settings (cashier does not enter the float amount)
3. Yesterday's session must be closed first (otherwise "Force Close Previous Day" appears for admins)
4. A shift is automatically created for the person who opens the day
5. The opener's name is recorded and shown on all reports

#### During the Day

- Green bottom bar shows: business date, opener name, float, active shift status
- **Start My Shift**: When a new person takes over the register
- **Close My Shift**: For shift handover -- generates a shift report with:
  - Revenue and profit for the shift period
  - Payment breakdown (Cash, Card, Mobile)
  - **Cash variance** = Cash Counted - (Float + Cash Sales)
  - Displayed as SHORTAGE (red), OVERAGE (blue), or Balanced (green)
- Multiple shifts happen within the same day without closing the day's sales

#### End of Day (EOD)

1. Click "End of Day" in the bottom bar
2. All active shifts are auto-closed
3. **Z-Report** is generated and stored as JSON:
   - Revenue, tax, discounts, profit, gross margin
   - Average transaction value
   - Payment method breakdown
   - Cashier-level breakdown
   - Shift summary
4. Day session is marked CLOSED
5. Z-Reports accumulate day by day for monthly reconciliation

#### Float Management

- Admin sets the default float per branch in **Users > Branch Settings**
- The float stays the same unless the admin changes it
- Cashiers see the float amount but cannot modify it
- At shift close: if cash counted < (float + cash sales) = **SHORTAGE**
- At shift close: if cash counted > (float + cash sales) = **OVERAGE**

---

### 3. OTC Point of Sale

**Who uses it:** OTC_CASHIER, ADMIN, MANAGER

**Screen layout:**
- **Left panel:** Product search bar + product grid + dispense queue (yellow)
- **Right panel:** Cart with line items, qty controls, discounts, totals, Pay button

**Workflow:**
1. Search or scan barcode -> click product to add to cart
2. Adjust quantities (- / + or type), apply line-item discounts
3. If a dispense order is in the queue (yellow section), click to load into cart
4. Click **Pay** -> select payment method (Cash, Card, Mobile, Split)
5. For cash: enter amount tendered, system calculates change
6. Sale completes -> receipt generated -> stock deducted (FEFO)
7. Print receipt via browser or ESC/POS agent

**Key features:**
- **FEFO stock deduction:** Oldest expiring batch is sold first
- **Real-time dispense queue:** Pharmacist orders appear instantly via WebSocket
- **Discount limits:** Cashiers capped at MAX_CASHIER_DISCOUNT (default 5%)
- **Day guard:** Server returns 403 `DAY_NOT_OPEN` if day session isn't open
- **Payment methods:** CASH, CARD, MOBILE, SPLIT (split shows secondary amount entry)

---

### 4. Prescription Dispensing

**Who uses it:** PHARMACIST, ADMIN

**Workflow:**
1. Navigate to **Dispense** -> click **New Order**
2. Enter patient details: name, phone, age, national ID, prescriber name, notes
3. Add products with quantities and dosage instructions
4. Prices are **locked at creation time** (won't change if pricing updates later)
5. Save as **Draft** or **Send to OTC**
6. When sent to OTC -> order appears in cashier's dispense queue in real-time (Socket.IO)
7. Cashier loads order into cart -> processes payment -> order becomes **COMPLETED**
8. Pharmacist can cancel draft orders

**Order statuses:** DRAFT -> SENT_TO_OTC -> COMPLETED (or CANCELLED)

**Note:** Dispense creation also requires an open day session.

---

### 5. Product Management

**Who uses it:** ADMIN only

**Features:**
- **Create products** with: SKU (auto-generated or manual), barcode, name, generic name, category, unit (pcs/box/bottle/strip/tube)
- **Pricing:** Enter **cost price** + **markup percentage** -> sell price is auto-calculated
  - Display shows calculated sell price, profit per unit, and margin %
- **Inline batch creation:** When adding a product, optionally add initial stock (batch number, quantity, expiry date)
- **Add stock to existing products:** Click "+Stock" -> pick existing batch or create new
- **Per-product expiry alerts:** Override the global 90-day alert (e.g., 365 days for slow-moving items)
- **Product flags:**
  - `otcVisible` -- appears in OTC cashier's product search
  - `isRestricted` -- restricted product
  - `requiresPrescription` -- requires a dispense order
- **Categories:** Pain Relief, Antibiotics, Vitamins & Supplements, First Aid, Cold & Flu, Skincare, Prescription Medications, Baby Care, Medical Devices
- **Soft delete:** Products are deactivated (not removed) to preserve sales history

---

### 6. Inventory Management

**Who uses it:** ADMIN (full access), MANAGER (view + transfers)

**Features:**

| Feature | Description |
|---------|-------------|
| **Stock movements ledger** | Every change recorded: SALE, RETURN, RECEIVING, ADJUSTMENT, STOCK_TAKE_VARIANCE, TRANSFER_OUT, TRANSFER_IN |
| **Stock adjustment** | Manually adjust quantities with reason (damage, expired, found, etc.) |
| **Goods Received Notes (GRN)** | Record stock from suppliers: batch numbers, quantities, cost prices, expiry dates |
| **Batch-level tracking** | Each product can have multiple batches per branch, each with its own expiry and cost |
| **Near-expiry alerts** | Configurable alert period (default 90 days, per-product override) |
| **Reorder alerts** | When stock drops below reorder point (shown on dashboard) |
| **Supplier management** | Create/manage suppliers with contact details |
| **Branch transfers** | Request transfers: REQUESTED -> APPROVED -> SHIPPED -> RECEIVED |

---

### 7. Stock Take

**Who uses it:** ADMIN (initiate/close), all roles (count)

**Workflow:**
1. Admin initiates a stock take session -> count sheet generated with expected quantities
2. Staff physically count items and enter counted quantities
3. Admin closes the stock take -> variances calculated -> stock automatically adjusted
4. Stock movements of type `STOCK_TAKE_VARIANCE` created for discrepancies
5. Each session is timestamped for inter-stocktake reporting

**Inter-stocktake report:** Shows product flow between two stock take dates -- received, sold, adjusted, revenue, cost, and profit for the period.

---

### 8. Reports & Analytics

**Who uses it:** ADMIN (all), MANAGER (sales/financial/inventory), PHARMACIST (dispense/inventory)

**Available Reports:**

| Report | What it Shows | Access |
|--------|---------------|--------|
| **Sales Summary** | Revenue, profit, transactions by period with trend data | ADMIN, MANAGER |
| **Financial Overview** | Whole-shop P&L: revenue, COGS, gross profit, margin, inventory value, category/payment breakdown | ADMIN, MANAGER |
| **Financial by Product** | Per-product: buying price, markup%, sell price, qty sold, revenue, cost, profit, margin | ADMIN, MANAGER |
| **Sales by Category** | Category-level sales with profit and COGS | ADMIN, MANAGER |
| **Top Sellers** | Top N products by quantity or revenue | ADMIN, MANAGER |
| **Slow/Dormant** | Products with low/no sales in a period | ADMIN, MANAGER |
| **Expiry Report** | Products expiring soon (30d/60d/90d/6mo/1yr) with cost-at-risk values | ADMIN, MANAGER, PHARMACIST |
| **Stock Take Flow** | Inter-stocktake product movement and financial analysis | ADMIN, MANAGER |
| **Z-Report History** | Daily Z-reports + monthly accumulated totals for reconciliation | ADMIN, MANAGER |
| **Dispense Report** | Prescription order history by period and status | ADMIN, MANAGER, PHARMACIST |
| **Audit Log** | Full activity trail -- who, what, when, from where | ADMIN only |

**Monthly reconciliation:** Z-reports accumulate day by day. At month end, admin pulls full history with aggregated revenue, profit, and transaction counts per month.

---

### 9. User & Branch Management

**Who uses it:** ADMIN only

**Location:** Users page (two tabs)

**Users Tab:**
- Create users: username, password, full name, role, branch
- Edit users: change role, branch, reset password
- Activate/deactivate (soft disable, preserves history)

**Branch Settings Tab:**
- View all branches with name, city, address
- **Set default float per branch** -- click the float amount to edit inline
- Float persists until admin changes it
- This float is used automatically for all SOD and shift operations

---

### 10. Audit Logging

**Every significant action is logged** with: who (user ID + name), what (action + entity + details), when (timestamp), where (IP address).

| Action | When Logged |
|--------|------------|
| `LOGIN` | User logs in |
| `LOGOUT` | User clicks logout |
| `SALE` | Sale completed (checkout) |
| `VOID_SALE` | Sale voided |
| `CREATE` / `UPDATE` / `DELETE` | Product, User, Branch, Supplier created/modified/deleted |
| `ADD_STOCK` | Stock batch added to product |
| `STOCK_ADJUSTMENT` | Manual stock adjustment |
| `RECEIVE_STOCK` | GRN received from supplier |
| `CREATE` / `SEND_TO_OTC` / `CANCEL` (DispenseOrder) | Dispense order lifecycle |
| `START_OF_DAY` | Day session opened |
| `END_OF_DAY` | Day session closed |
| `START_SHIFT` / `CLOSE_SHIFT` | Shift started/ended |
| `FORCE_CLOSE_DAY` | Admin force-closed a previous day |
| `INITIATE_STOCKTAKE` / `CLOSE_STOCKTAKE` | Stock take lifecycle |
| `CHANGE_PASSWORD` | Password changed |

---

### 11. Print Agent (ESC/POS)

**Purpose:** Bridges the web app to thermal receipt printers and cash drawers.

**Setup:**
```bash
cd print-agent
npm install
npm start
```

**Endpoints:**
| Method | Path | Description |
|--------|------|-------------|
| GET | `/status` | Check printer connectivity |
| POST | `/print` | Print formatted receipt |
| POST | `/drawer` | Open cash drawer (kick pulse) |

**Printer Configuration:**

| Variable | Options | Default |
|----------|---------|---------|
| PRINTER_TYPE | `file` (USB), `socket` (network), `none` (console) | `none` |
| PRINTER_PATH | Windows USB port (e.g., `\\.\USB001`) | `\\.\USB001` |
| PRINTER_HOST | Network printer IP | `127.0.0.1` |
| PRINTER_PORT | Network printer port | `9100` |

---

## User Workflows by Role

### OTC Cashier -- Daily Workflow

```
1. Open browser -> Login
2. See OTC POS screen with bottom bar showing "DAY CLOSED" (red)
3. Click "Start of Day" -> day opens with admin-set float
4. Sell throughout the day:
   a. Search/scan products -> add to cart -> adjust quantities
   b. Check dispense queue for prescription orders from pharmacist
   c. Click Pay -> choose payment method -> complete sale
   d. Print receipt if needed
5. Going on break? -> Logout -> colleague logs in -> "Start My Shift"
6. End of shift -> "Close My Shift" -> count cash -> enter amount -> review variance
7. End of day -> "End of Day" -> review Z-Report
8. Close browser -> session auto-cleared (security)
```

### Pharmacist -- Daily Workflow

```
1. Login -> Dispense page
2. Bottom bar shows day status (someone else may have opened the day)
3. If day not open, can click "Start of Day" from the bottom bar
4. Create dispense orders:
   a. New Order -> enter patient details
   b. Add products with quantities and dosage instructions
   c. Send to OTC -> appears in cashier's queue instantly
5. Monitor order status (pending, completed, cancelled)
6. Check expiry alerts and dispense reports
7. Logout when done
```

### Manager -- Daily Workflow

```
1. Login -> Dashboard
2. Review KPIs: today's revenue, transactions, profit, avg transaction
3. Check alerts: near-expiry products, reorder alerts
4. Reports:
   a. Sales Summary -> compare periods, track trends
   b. Financial Overview -> whole-shop P&L
   c. By Product -> identify profitable/unprofitable items
   d. Z-Report History -> monthly reconciliation
5. Monitor inventory and approve transfers
6. Can process OTC sales if needed
7. Can close the day at end of business
```

### Admin -- Daily Workflow

```
1. Login -> Dashboard with full business overview

2. Setup tasks (one-time or periodic):
   a. Users -> create/edit staff accounts, assign roles/branches
   b. Branch Settings -> set default float per branch
   c. Products -> add new products (cost + markup pricing)
   d. Suppliers -> manage supplier contacts

3. Daily operations:
   a. Inventory -> receive stock (GRN), adjust quantities
   b. Stock Take -> initiate counts, close and reconcile

4. Monitoring:
   a. All reports available (sales, financial, inventory, dispense)
   b. Audit Log -> track all system activity
   c. Z-Report history -> month-end reconciliation

5. Troubleshooting:
   a. Force close previous day if someone forgot
   b. Void or return sales as needed
```

---

## API Reference

### Auth (`/api/auth`)
| Method | Path | Description |
|--------|------|-------------|
| POST | `/login` | Authenticate, returns JWT + user |
| GET | `/me` | Get current user details |
| POST | `/logout` | Logout (audit-logged) |
| POST | `/change-password` | Change own password |

### Day Session (`/api/day-session`)
| Method | Path | Description |
|--------|------|-------------|
| GET | `/current` | Day status, active shift, default float |
| POST | `/open` | Start of Day (uses branch default float) |
| POST | `/close` | End of Day (generates Z-Report) |
| POST | `/shift/start` | Start a shift (uses branch default float) |
| POST | `/shift/close` | Close shift (with cash count + variance) |
| POST | `/force-close-previous` | Admin force-close unclosed day |
| GET | `/history` | Day history with monthly totals |

### Sales (`/api/sales`)
| Method | Path | Description |
|--------|------|-------------|
| POST | `/checkout` | Complete sale (requires open day) |
| GET | `/` | List sales with filters |
| GET | `/:id` | Sale details |
| PUT | `/:id/void` | Void a sale |
| POST | `/:id/return` | Return items |

### Products (`/api/products`)
| Method | Path | Description |
|--------|------|-------------|
| GET | `/` | Search products (paginated, role-filtered) |
| GET | `/:id` | Product details with batches |
| POST | `/` | Create product (optional inline batch) |
| PUT | `/:id` | Update product |
| DELETE | `/:id` | Soft-delete product |
| POST | `/:id/batches` | Add stock batch |
| GET | `/meta/categories` | List categories |
| POST | `/meta/categories` | Create category |

### Dispense (`/api/dispense`)
| Method | Path | Description |
|--------|------|-------------|
| POST | `/` | Create order (requires open day) |
| GET | `/` | List orders |
| GET | `/queue` | OTC dispense queue (SENT_TO_OTC) |
| GET | `/:id` | Order details |
| PUT | `/:id` | Update order |
| POST | `/:id/send` | Send to OTC |
| POST | `/:id/cancel` | Cancel order |

### Inventory (`/api/inventory`)
| Method | Path | Description |
|--------|------|-------------|
| GET | `/batches/:productId` | Batches for product at branch |
| POST | `/adjust` | Adjust stock quantity |
| POST | `/receive` | Receive stock (GRN) |
| GET | `/movements` | Stock movement ledger |
| GET | `/near-expiry` | Near-expiry products |
| GET | `/reorder-alerts` | Reorder point alerts |
| GET | `/suppliers` | List suppliers |
| POST | `/suppliers` | Create supplier |
| PUT | `/suppliers/:id` | Update supplier |
| GET | `/purchase-receipts` | GRN history |

### Stock Take (`/api/stocktake`)
| Method | Path | Description |
|--------|------|-------------|
| POST | `/sessions` | Initiate stock take |
| GET | `/sessions` | List sessions |
| GET | `/sessions/:id/counts` | Get count sheet |
| PUT | `/counts/:id` | Record count |
| POST | `/sessions/:id/close` | Close and reconcile |
| GET | `/inter-report` | Inter-stocktake flow report |

### Reports (`/api/reports`)
| Method | Path | Description |
|--------|------|-------------|
| GET | `/sales-summary` | Sales by period |
| GET | `/top-sellers` | Top products |
| GET | `/slow-sellers` | Slow/dormant products |
| GET | `/sales-by-category` | Category breakdown |
| GET | `/financial-by-product` | Per-product financials |
| GET | `/financial-overview` | Whole-shop P&L |
| GET | `/expiry-report` | Expiry alerts |
| GET | `/dispense-report` | Dispense history |
| GET | `/audit-log` | Audit trail |
| GET | `/export/:type` | Export report data |

### Branches (`/api/branches`)
| Method | Path | Description |
|--------|------|-------------|
| GET | `/` | List branches |
| POST | `/` | Create branch |
| PUT | `/:id` | Update branch (including defaultFloat) |

### Users (`/api/users`)
| Method | Path | Description |
|--------|------|-------------|
| GET | `/` | List users |
| POST | `/` | Create user |
| PUT | `/:id` | Update user |

### System
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/health` | Server health check |
| GET | `/api/config` | Public system config (currency, tax, store info) |

---

## Data Models

### Entity Relationship Overview

```
User ──── Branch (each user belongs to one branch)
  │         │
  │         ├── DaySession (one open session per branch per day)
  │         │     └── ShiftSession (multiple shifts per day)
  │         │
  │         ├── Sale ──── SaleItem ──── ProductBatch
  │         │                   └── Product ──── Category
  │         │
  │         ├── DispenseOrder ──── DispenseItem ──── Product
  │         │
  │         ├── ProductBatch (stock per branch per product per batch)
  │         │     └── Supplier
  │         │
  │         ├── StockMovement (ledger of all stock changes)
  │         ├── StockTakeSession ──── StockTakeCount
  │         ├── Transfer ──── TransferItem
  │         └── ReorderRule
  │
  └── AuditLog (all user actions)
```

### Key Model Fields

| Model | Key Fields |
|-------|-----------|
| **User** | username, passwordHash, fullName, role (ADMIN/PHARMACIST/OTC_CASHIER/MANAGER), branchId, isActive |
| **Branch** | name, city, address, phone, **defaultFloat**, isActive |
| **Product** | sku, barcode, name, genericName, **costPrice**, **markupPercent**, defaultSellPrice, taxRate, expiryAlertDays, unit, otcVisible, isRestricted, requiresPrescription |
| **ProductBatch** | batchNo, expiryDate, qtyOnHand, costPrice, branchId, supplierId |
| **Category** | name, parentId (hierarchical) |
| **Supplier** | name, contact, phone, email, address |
| **Sale** | saleNumber, total, paymentMethod (CASH/CARD/MOBILE/SPLIT), status (COMPLETED/VOIDED/RETURNED) |
| **SaleItem** | qty, sellPrice, costPrice, discount, taxRate, lineTotal, isFromDispense |
| **DispenseOrder** | orderNumber, patientName/Phone/Age/Id, prescriberName, status (DRAFT/SENT_TO_OTC/COMPLETED/CANCELLED) |
| **DispenseItem** | qtyRequested, qtyFulfilled, dosageInstructions, lockedPrice |
| **StockMovement** | type (SALE/RETURN/RECEIVING/ADJUSTMENT/STOCK_TAKE_VARIANCE/TRANSFER_OUT/TRANSFER_IN), qtyChange, reason |
| **DaySession** | businessDate, status (OPEN/CLOSED), **openFloat**, openedBy, closedBy, **zReportData** (JSON) |
| **ShiftSession** | openFloat, closeFloat, status (ACTIVE/CLOSED), **shiftReportData** (JSON with cash variance) |
| **StockTakeSession** | status (OPEN/CLOSED), startedAt, closedAt |
| **StockTakeCount** | expectedQty, countedQty, countedBy |
| **AuditLog** | action, entity, entityId, metadata (JSON), ipAddress |

---

## Environment Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| DATABASE_URL | `file:./pharmacy.db` | SQLite database path |
| PORT | `3000` | Server port |
| HOST | `0.0.0.0` | Server host (LAN accessible) |
| NODE_ENV | `development` | Environment |
| JWT_SECRET | *(change in production!)* | JWT signing secret |
| JWT_EXPIRES_IN | `12h` | Token expiry duration |
| DEFAULT_CURRENCY | `MWK` | Currency code |
| DEFAULT_CURRENCY_SYMBOL | `MK` | Currency display symbol |
| DEFAULT_TAX_RATE | `0.16` | Tax rate (16%) |
| RECEIPT_STORE_NAME | `FCP Pharmacy` | Store name on receipts |
| RECEIPT_STORE_ADDRESS | | Store address on receipts |
| RECEIPT_STORE_PHONE | | Store phone on receipts |
| RECEIPT_STORE_FOOTER | `Thank you for shopping with us!` | Receipt footer text |
| EXPIRY_ALERT_DAYS | `90` | Default near-expiry alert (days) |
| MAX_CASHIER_DISCOUNT | `5` | Max discount % for OTC_CASHIER role |
| PRINT_AGENT_PORT | `9100` | Print agent port |
| BACKUP_DIR | `./backups` | Backup directory |

---

## Deployment & Operations

### NPM Scripts

| Script | Description |
|--------|-------------|
| `npm run install:all` | Install deps for server, client, print-agent |
| `npm run dev` | Start server + client in development (hot reload) |
| `npm run dev:server` | Start server only (tsx watch) |
| `npm run dev:client` | Start client only (vite) |
| `npm run build` | Build server + client for production |
| `npm run start` | Start production server |
| `npm run db:migrate` | Run Prisma migrations |
| `npm run db:seed` | Seed database with demo data |
| `npm run db:reset` | Reset database (development only) |
| `npm run print-agent` | Start ESC/POS print agent |
| `npm test` | Run server tests |

### Database Backup & Restore

The database is a single SQLite file: `server/pharmacy.db`

```bash
# Backup
copy server\pharmacy.db backups\pharmacy-backup-2026-02-17.db

# Restore (stop server first!)
copy backups\pharmacy-backup-2026-02-17.db server\pharmacy.db
```

### Windows Firewall

Allow LAN access to the server:
```bash
netsh advfirewall firewall add rule name="FCP POS" dir=in action=allow protocol=TCP localport=3000
```

### Troubleshooting

| Problem | Solution |
|---------|----------|
| Server won't start | Check port 3000 is free: `netstat -ano \| findstr :3000` |
| Database errors | Run `cd server && npx prisma migrate deploy` |
| Clients can't connect | Check Windows Firewall allows port 3000 |
| Printer not working | Check PRINTER_TYPE and PRINTER_PATH in print agent |
| Day session issues | Admin can "Force Close Previous Day" from the bottom bar |
| Forgot password | Admin resets via Users page (edit user -> new password) |

### Seed Data

Default seed creates:
- **2 branches:** Main Branch, Westlands Branch
- **4 users:** admin, pharmacist, cashier, manager (all at Main Branch)
- **1 supplier:** MedSupply Kenya Ltd
- **9 categories:** Pain Relief, Antibiotics, Vitamins, First Aid, etc.
- **20+ products:** OTC and prescription items with initial stock batches
- **Reorder rules:** min=10, reorder point=20, reorder qty=50 per product
