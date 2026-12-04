# TVS Dealer Workspace — Accounts, Stock & GST Filing

Desktop-first accounting and GST workspace for a TVS two-wheeler dealership, spares counter and workshop, with a phone companion you pair by QR code. The phone scans purchase bills and takes Hinglish voice questions, and the results show up on the desktop as they happen.


## Install on Windows (no technical knowledge needed)

You need about 30 minutes and an internet connection. Everything runs on your own laptop, and your data never leaves it.

1. **Install Node.js:** go to [nodejs.org](https://nodejs.org), download the **LTS** version, and click Next through the installer.
2. **Install PostgreSQL (the database):** go to [postgresql.org/download/windows](https://www.postgresql.org/download/windows/) and download the installer. Click Next through it. When it asks for a password, choose one and **write it down**. Keep the port as 5432, and untick "Stack Builder" at the end.
3. **Download this app:** on this GitHub page, click the green **Code** button, then **Download ZIP**. Right-click the downloaded file, choose **Extract All**, and extract it to your **Documents** folder.
4. **Run the installer:** open the extracted folder and double-click **`setup.bat`**. It downloads what the app needs, then asks for:
   - your PostgreSQL password from step 2
   - a new password for the app's **Owner** login
   - whether to load demo data, so you can try the app before using real data
5. **Start the app:** double-click **`start.bat`**. The first start takes 1–2 minutes. Chrome then opens `http://localhost:3000`. Sign in with username **owner** and your Owner password.
6. **Before using real data:** close the start window, open a command window in the folder (type `cmd` in the folder's address bar), and run `npm run fresh-start`. Type **YES** when asked. Then enter your showroom's name, address and GSTIN in **Settings**.

**Tips**
- Keep the black **start.bat** window open while you use the app. Closing it stops the app.
- To start the app automatically: right-click `start.bat`, choose **Send to → Desktop (create shortcut)**, then copy that shortcut into the folder that opens when you press **Win+R** and type `shell:startup`.
- **Never run `npm run db:seed` after you've entered real data.** It replaces everything with demo data.
- Reading bill photos with AI needs your own Anthropic API key in the `.env` file. Without one, use **Upload Excel** or **Enter bill by hand**. Blank templates are on the Purchase Bills and Sales Register pages.
- On macOS or Linux, run `npm install` and then `npm run setup` instead of `setup.bat`, and `npm run build && npm run start` instead of `start.bat`.

> **Independent project. Not affiliated with, endorsed by or sponsored by TVS Motor Company.** "TVS" and the model names belong to their owners and are used only to describe the vehicles a dealer sells.
>
> This software prepares accounting and GST data to help you. It doesn't replace your CA. Always check returns on the GST portal before filing.

## Quick start (developers)

```bash
cp .env.example .env              # set DATABASE_URL, APP_PASSWORD, ANTHROPIC_API_KEY, PUBLIC_BASE_URL (your LAN IP)
docker compose up -d              # PostgreSQL 16 on :5432 (or use your own)
npm install
npx prisma db push                # create tables (use `prisma migrate dev` for versioned migrations)
npm run db:seed                   # fictional Lucknow dealership: ~45 vehicles, 19 SKUs, ~80 invoices Sep–Dec 2026
npm run dev                       # http://localhost:3000  (first sign-in: APP_USER / APP_PASSWORD becomes the Owner account)
npm run fresh-start               # wipe ALL data (keeps users) before going live, then fill Settings → Showroom
npm test                          # 18 unit tests: GST engine, GSTR-1/3B, Hinglish parser, SKU matcher
```

For phone pairing, `PUBLIC_BASE_URL` must be an address the phone can reach (for example `http://192.168.1.20:3000` on shop Wi-Fi). Mobile browsers only allow camera and microphone on HTTPS or `localhost`, so in production put the app behind HTTPS. A Caddy or nginx reverse proxy, or a tunnel, works.

## Folder structure

```
prisma/
  schema.prisma          13 models · every money field DECIMAL(12,2)
  seed.ts                realistic demo data, created through the real billing service
src/lib/                 pure, framework-free, unit-tested
  money.ts               decimal.js helpers (no float maths anywhere)
  dates.ts               IST business dates, GST date formats, MMYYYY periods
  gst/gstin.ts           GSTIN regex + mod-36 checksum
  gst/rates.ts           GST 2.0 slab defaults (seed for the editable HSN master)
  gst/invoiceMath.ts     line/invoice calculator, pure-agent handling, B2B/B2CL/B2CS, 269ST, TCS 206C(1F)
  gst/gstExportEngine.ts health check, GSTR-1 JSON, Offline-Tool Excel, GSTR-3B + Rule 88A set-off
  ocr/schemas.ts         zod schemas for both OCR streams
  ocr/claudeVision.ts    Claude Vision call with forced tool output + zod re-validation + one repair retry
  ocr/tvsOemParser.ts    TVS_OEM_PARSER prompt + VIN/engine/reconciliation checks
  ocr/localSupplierParser.ts  LOCAL_SUPPLIER_PARSER prompt (multi-bill batches, handwriting)
  ocr/matching.ts        fuzzy SKU matching (containment + Jaccard + trigram Dice)
  voice/normalize.ts     Hinglish/Devanagari normaliser + rule-based intent parser (works offline)
  voice/intents.ts       zod VoiceIntent schema (the only thing the LLM may produce)
src/server/              server-only services (Prisma)
  purchases.ts           OCR ingest → PENDING_REVIEW; verify → vehicles + stock-in at weighted-average cost
  sales.ts               authoritative billing in a SERIALIZABLE transaction, gap-free numbering, stock guards
  gst.ts                 period loaders, health check, 3B, lock-as-filed with SHA-256 snapshot
  bridge.ts              QR sessions (30-min sliding expiry) + SSE pub/sub
  voice.ts               LLM intent router → read-only Prisma aggregations → Hinglish answer + card
  stt.ts                 Whisper-compatible server transcription
src/app/
  page.tsx               Executive dashboard
  purchases/             Uploader, bill list, side-by-side verification workbench
  billing/               Vehicle deal / spares counter / workshop job card desk
  inventory/             Vehicles by chassis + ageing, SKUs at WAC, stock ledger
  gst/                   Health check, JSON/Excel export, 3B calculator, lock period
  settings/              Showroom identity, invoice prefixes, editable HSN/SAC rate master
  invoices/[id]/print    Rule 46 tax invoice, A4 or 80 mm thermal (browser "Save as PDF")
  mobile/[sessionId]     Phone companion (camera multi-page capture + mic)
  api/…                  auth, bridge, ocr, purchases, sales, voice, gst, search, files
tests/                   vitest
```

## How the main flows work

**Phone → desktop bridge.** The desktop calls `POST /api/bridge` and shows a QR code for `/mobile/<token>`, then opens an EventSource on `/api/bridge/<token>`. The phone compresses each page to about 2000 px JPEG and posts it to `/api/bridge/<token>/upload`. The server stores the images and runs the matching Vision parser. It creates `PENDING_REVIEW` purchase bills and pushes `PURCHASE_PARSED` to the desktop, which opens the verification workbench. Voice questions asked on the phone go through the same channel, and the answer card appears in the desktop's floating assistant. Mobile routes need no login. Each one is scoped to an unguessable token that expires after 30 minutes.

**Verification.** On the left you can zoom, rotate and page through the bill image. On the right is an editable grid. VINs are checked against ISO 3779 (no I/O/Q, 17 characters) and against existing stock for duplicates. Local-supplier lines come auto-matched to SKUs with a confidence badge, or you can create a new SKU inline. Verifying a bill creates `VehicleInventory` rows with OEM freight spread across the vehicles, and posts `PURCHASE_IN` stock movements that update the weighted-average cost. Only verified bills count toward ITC.

**Billing.** The desk sends a draft to `/api/sales/preview`, which prices it with server-side costs and rates. Profit figures are returned only to Owner accounts. Saving re-runs the same calculation in a serializable transaction. It blocks on payment mismatches and invalid GSTINs. A Section 269ST cash breach needs an explicit owner override. Saving also stamps TCS, takes the next invoice number for the financial year, and marks vehicles `SOLD` or deducts parts with guarded updates, so two counters can't sell the same item.

**Voice.** Speech is captured by the browser's recogniser (`hi-IN`/`en-IN`). If that isn't available, the audio is recorded and sent to `/api/voice/transcribe`. The transcript goes through the rule-based Hinglish parser and then the Claude intent router. The router can only return a zod-validated `VoiceIntent` (intent, period, models, items). It never writes SQL. Each intent maps to a fixed, parameterised, read-only Prisma query. Answers come back as spoken text, a KPI/table/bar card, and a calculation pill showing what was counted.

## Accounts and permissions

The first sign-in with `APP_USER` / `APP_PASSWORD` from `.env` creates the **Owner** account. The owner then adds staff in **Settings → User accounts**.

- **Owner:** everything.
- **Staff:** the Billing Desk, Invoices & Reprint (last 30 days) and printing. Staff never see profit, purchases, stock value, GST, settings or the voice assistant, and they can't override the Section 269ST cash warning or cancel invoices. The server enforces this through `src/middleware.ts` plus `staffAllowed()` in `src/lib/session.ts`, not just by hiding the screens.
- Every invoice records which user made it. Sessions last 12 hours, and 5 wrong passwords lock that username for 5 minutes.
- On a phone, the app shows a top bar instead of the sidebar. A phone on the same Wi-Fi can open `http://<server-ip>:3000`, sign in as staff and print through Android or iOS printing.

## Excel upload (no AI key needed)

**Purchase Bills** and **Sales Register Import** both accept an Excel file, and each page has a blank template to download. The file can come from a Claude chat (send bill or register photos and ask for "the TVS workspace Excel format"), or you can type it yourself. Excel rows always go to the same check screens as photos, so nothing is saved without a look first. Purchase Bills also has **Enter bill by hand**.

- Register columns: Date · Bill No · Customer Name · Mobile · Address · Chassis No · Model · Total Paid · RTO · Insurance · Cash · UPI · Finance · Financier
- Purchase columns (one row per line): Bill No · Bill Date · Supplier Name · Supplier GSTIN · Bill Type (TVS_OEM/LOCAL) · Item Type (VEHICLE/PART/FREIGHT) · Description · HSN · Qty · Taxable Value · GST % · CGST · SGST · IGST · Model · Variant · Color · Chassis No · Engine No · Engine CC · Fuel (PETROL/EV)

## Sales register import (past paper-bill-book sales)

The **Sales Register Import** page is owner-only. You can upload photos of the register, which the AI reads into rows, or type rows by hand. Each row is matched to a bike in stock by chassis number, either the full number or a unique last 5–8 characters. Saved rows keep their **bill book number and date**, mark the bike sold, and go into GSTR-1 for their month. A bill number that already exists in the same financial year is refused, so the same sale can't be imported twice.

The register's total paid is split like this: bike price including GST = total − RTO − insurance. Enter RTO and insurance for each row to keep them out of GST and profit. Bikes have to be in stock first, so verify their TVS purchase bills before importing.

## GST rules implemented (checked December 2026)

| Rule | Implementation |
|---|---|
| Slabs (GST 2.0, from 22-Sep-2025) | 8711 petrol ≤350cc 18%, >350cc 40%, EV 5%; 8714/6506/4202/8507/2710 and SAC 998729 at 18%. All editable in Settings |
| B2CL threshold | **₹1,00,000** inter-state B2C, per Notification 12/2024-CT, effective 1-Aug-2024. The spec said ₹2.5L, which is the old limit. It's editable in Settings |
| Table 12 HSN | JSON `hsn.hsn_b2b` / `hsn.hsn_b2c`, Excel sheets `hsn(b2b)` / `hsn(b2c)` (Phase-III split, from May-2025) |
| SAC UQC | Services are reported with UQC `NA` and quantity 0 in Table 12. The spec said `OTH`; goods use `NOS`/`LTR` |
| Pure agent (Rule 33) | RTO and insurance lines carry 0 GST and are left out of GSTR-1 value, revenue and profit. They're shown separately on the invoice and included in the amount collected |
| GSTR-1 invoice `val` | Taxable value + GST only (pure-agent recoveries excluded) |
| 269ST | Warns when cash from the same customer (same phone, same day) reaches ₹2,00,000 or more. Saving then needs an owner override |
| TCS 206C(1F) | 1% when a single vehicle's value is above ₹10 lakh, added to the amount collected |
| GSTIN | Regex + mod-36 checksum + state code. A valid buyer GSTIN sets the place of supply |
| Invoice numbers | `VS/2627/00001` format: at most 16 characters, `[A-Za-z0-9/-]`, a separate series per category per financial year |
| 3B set-off | IGST credit is used first, and any leftover goes to whichever CGST/SGST liability can't be covered by its own credit. CGST and SGST credit then pay their own head, then IGST. CGST and SGST never cross |

## Notes and limits

- **Check one return before relying on it.** Upload one month's JSON to the portal's offline tool, or import the Excel, and compare it with your CA's figures. GSTN changes the schema from time to time, and the Excel headers follow the current Offline Tool template.
- **Credit and debit notes** (`cdnr`/`cdnur`) aren't generated. The `cdnr` sheet only has headers. Cancelling an invoice in an open period puts the stock back, and filed periods are locked.
- **Bridge scaling:** the SSE pub/sub runs inside one process, which suits one showroom server. To run several instances, swap `publish`/`subscribe` in `src/server/bridge.ts` for Redis or Postgres `LISTEN/NOTIFY`.
- **File storage** is local disk (`UPLOAD_DIR`). Point `src/server/storage.ts` at S3 or R2 if you need that.
- **SheetJS:** this uses `xlsx@0.18.5` from npm. SheetJS publishes newer builds on its own CDN (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`), and switching is a one-line change in `package.json`. The app only writes workbooks, so the parser advisories against 0.18.5 don't apply.
- **Models:** `OCR_MODEL` defaults to `claude-sonnet-5-5` and `INTENT_MODEL` to `claude-haiku-5-5`. Without `ANTHROPIC_API_KEY`, the voice assistant uses the rule-based parser and OCR is turned off.
- All seed GSTINs and the dealership are fictional, with valid checksums. They aren't real registrations.
- This tool prepares filing data. Responsibility for the return stays with the taxpayer.
