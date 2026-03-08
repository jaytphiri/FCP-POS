/**
 * ESC/POS Print Agent
 *
 * Runs on each POS terminal that has a thermal printer attached.
 * Listens on http://127.0.0.1:9100 for print requests from the POS app.
 *
 * Supports:
 * - POST /print   — print a receipt
 * - POST /drawer  — open cash drawer (kick pulse)
 * - GET  /status  — check if agent is running
 *
 * SETUP:
 * 1. Connect thermal printer via USB
 * 2. On Windows, share the printer or note the port (e.g., USB001, COM3)
 * 3. Set PRINTER_NAME environment variable or edit the config below
 * 4. Run: node src/index.js
 */

const express = require('express');
const cors = require('cors');
const { execSync } = require('child_process');
const net = require('net');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = parseInt(process.env.PRINT_AGENT_PORT || '9100');

// ESC/POS Commands
const ESC = '\x1B';
const GS = '\x1D';
const COMMANDS = {
  INIT: `${ESC}@`,                    // Initialize printer
  BOLD_ON: `${ESC}E\x01`,            // Bold on
  BOLD_OFF: `${ESC}E\x00`,           // Bold off
  ALIGN_CENTER: `${ESC}a\x01`,       // Center align
  ALIGN_LEFT: `${ESC}a\x00`,         // Left align
  ALIGN_RIGHT: `${ESC}a\x02`,        // Right align
  DOUBLE_HEIGHT: `${GS}!\x10`,       // Double height
  NORMAL_SIZE: `${GS}!\x00`,         // Normal size
  CUT: `${GS}V\x00`,                 // Full cut
  PARTIAL_CUT: `${GS}V\x01`,         // Partial cut
  FEED_3: `${ESC}d\x03`,             // Feed 3 lines
  LINE: '-'.repeat(42),              // Line separator (42 chars for 80mm paper)
  DRAWER_KICK: `${ESC}p\x00\x19\xFA`, // Cash drawer kick pin 2
};

function buildReceiptBuffer(receipt) {
  const lines = [];

  lines.push(COMMANDS.INIT);
  lines.push(COMMANDS.ALIGN_CENTER);
  lines.push(COMMANDS.BOLD_ON);
  lines.push(COMMANDS.DOUBLE_HEIGHT);
  lines.push(receipt.storeName || 'FCP POS');
  lines.push(COMMANDS.NORMAL_SIZE);
  lines.push(COMMANDS.BOLD_OFF);

  if (receipt.storeAddress) lines.push(receipt.storeAddress);
  if (receipt.storePhone) lines.push(receipt.storePhone);
  if (receipt.branchName) lines.push(receipt.branchName);

  lines.push(COMMANDS.LINE);
  lines.push(COMMANDS.ALIGN_LEFT);

  lines.push(`Receipt: ${receipt.saleNumber}`);
  lines.push(`Date: ${new Date(receipt.date).toLocaleString()}`);
  lines.push(`Cashier: ${receipt.cashierName}`);

  lines.push(COMMANDS.LINE);

  // Column headers
  const currency = receipt.currency || '$';
  lines.push(padRight('Item', 22) + padLeft('Qty', 4) + padLeft('Price', 8) + padLeft('Total', 8));
  lines.push(COMMANDS.LINE);

  // Items
  for (const item of receipt.items) {
    const name = item.name.length > 22 ? item.name.substring(0, 22) : item.name;
    lines.push(
      padRight(name, 22) +
      padLeft(String(item.qty), 4) +
      padLeft(item.price.toFixed(2), 8) +
      padLeft(item.total.toFixed(2), 8)
    );
    if (item.discount > 0) {
      lines.push(padRight('  Discount', 26) + padLeft(`-${item.discount.toFixed(2)}`, 16));
    }
  }

  lines.push(COMMANDS.LINE);

  // Totals
  lines.push(padRight('Subtotal', 26) + padLeft(`${currency}${receipt.subtotal.toFixed(2)}`, 16));
  if (receipt.discountTotal > 0) {
    lines.push(padRight('Discount', 26) + padLeft(`-${currency}${receipt.discountTotal.toFixed(2)}`, 16));
  }
  lines.push(padRight('Tax', 26) + padLeft(`${currency}${receipt.taxAmount.toFixed(2)}`, 16));

  lines.push(COMMANDS.BOLD_ON);
  lines.push(COMMANDS.DOUBLE_HEIGHT);
  lines.push(padRight('TOTAL', 20) + padLeft(`${currency}${receipt.total.toFixed(2)}`, 22));
  lines.push(COMMANDS.NORMAL_SIZE);
  lines.push(COMMANDS.BOLD_OFF);

  lines.push(padRight('Payment', 26) + padLeft(receipt.paymentMethod, 16));

  lines.push(COMMANDS.LINE);
  lines.push(COMMANDS.ALIGN_CENTER);
  lines.push(receipt.footer || 'Thank you!');
  lines.push('');
  lines.push(COMMANDS.FEED_3);
  lines.push(COMMANDS.PARTIAL_CUT);

  return lines.join('\n');
}

function padRight(str, len) {
  return str.padEnd(len).substring(0, len);
}

function padLeft(str, len) {
  return str.padStart(len).substring(0, len);
}

// Print via raw socket (for network printers)
function printRawSocket(host, port, data) {
  return new Promise((resolve, reject) => {
    const client = new net.Socket();
    client.connect(port, host, () => {
      client.write(data);
      client.end();
      resolve();
    });
    client.on('error', reject);
  });
}

// Print via file (for USB printers on Windows shared as port)
function printToFile(printerPath, data) {
  fs.writeFileSync(printerPath, data);
}

// Determine printer output
const PRINTER_TYPE = process.env.PRINTER_TYPE || 'file'; // 'file', 'socket', 'none'
const PRINTER_PATH = process.env.PRINTER_PATH || '\\\\.\\USB001'; // Windows USB printer port
const PRINTER_HOST = process.env.PRINTER_HOST || '127.0.0.1';
const PRINTER_PORT = parseInt(process.env.PRINTER_PORT || '9100');

async function sendToPrinter(data) {
  if (PRINTER_TYPE === 'socket') {
    await printRawSocket(PRINTER_HOST, PRINTER_PORT, data);
  } else if (PRINTER_TYPE === 'file') {
    printToFile(PRINTER_PATH, data);
  } else {
    console.log('PRINTER_TYPE=none — printing to console:');
    console.log(data);
  }
}

// Routes
app.get('/status', (_req, res) => {
  res.json({ status: 'running', printerType: PRINTER_TYPE });
});

app.post('/print', async (req, res) => {
  try {
    const { receipt } = req.body;
    if (!receipt) return res.status(400).json({ error: 'Receipt data required' });

    const buffer = buildReceiptBuffer(receipt);
    await sendToPrinter(buffer);

    res.json({ success: true });
  } catch (error) {
    console.error('Print error:', error);
    res.status(500).json({ error: 'Print failed', details: error.message });
  }
});

app.post('/drawer', async (_req, res) => {
  try {
    await sendToPrinter(COMMANDS.DRAWER_KICK);
    res.json({ success: true });
  } catch (error) {
    console.error('Drawer error:', error);
    res.status(500).json({ error: 'Drawer kick failed' });
  }
});

app.listen(PORT, '127.0.0.1', () => {
  console.log('='.repeat(40));
  console.log(`  Print Agent running on port ${PORT}`);
  console.log(`  Printer type: ${PRINTER_TYPE}`);
  console.log(`  Printer path: ${PRINTER_TYPE === 'file' ? PRINTER_PATH : `${PRINTER_HOST}:${PRINTER_PORT}`}`);
  console.log('='.repeat(40));
});
