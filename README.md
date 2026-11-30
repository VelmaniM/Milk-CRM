# Milk-CRM

**MILKFLOW** is a dairy distribution CRM & ERP built with Next.js App Router, TypeScript, Tailwind CSS, and SQLite (WAL mode) with multi-user concurrency, batched sync, and multi-sheet Excel backup exports.

## Features

- **Daily Operations**: Purchases, Sales (`CASH` / `GPAY` / `CREDIT`), Stock & Categories (`IN` / `HOME` / `LESS` / `HAND`), Expenses, Returns & Damages
- **Route & Customer Distribution**: 4-route delivery tracking, customer subscriptions & pauses, monthly invoice generation & finalization
- **Accounts & Reporting**: Daily Cash reconciliation & carry-forward, P&L (weighted-average COGS), Timeline ledger, and 12-sheet `.xlsx` Backup Export
- **Multi-User Concurrency**: Single-request `/api/crm/sync`, versioned singleflight read cache, serialized write queue with `SQLITE_BUSY` retry, and rate limiting
- **Public Port Forwarding**: One-command Cloudflare quick tunnel launcher (`npm run start:public`)

## Quick Start

```bash
npm install
cp .env.example .env.local   # optional for local SQLite defaults
npm run build
npm start
```

Or start with a public HTTPS link + Wi-Fi LAN access:

```bash
npm run start:public
```

## Useful Scripts

- `npm run dev` — Start development server (`0.0.0.0:3000`)
- `npm run build` — Build production Next.js app
- `npm start` — Start production server (`0.0.0.0:3000`)
- `npm run start:public` — Start server + Cloudflare public tunnel
- `npm run lint` — Run ESLint
- `npm run type-check` — Run TypeScript type check
- `npm test` — Run Vitest unit, 20-day E2E, and concurrency test suites
