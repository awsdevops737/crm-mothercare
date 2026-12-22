# Mother Care CRM

Net-profit-first CRM for Mother Care & Surgicals: distribution + retail counter
daily sales, inventory with MyBillBook Excel/CSV import, purchase/sales invoices
with photo/PDF attachment and per-bill profit, barcode scanner (USB + phone
camera), customers/suppliers, udhaar/dues, expenses (fixed + other), low-stock
alerts, and monthly reports. Admin has full access; employees are read-only
(writes enforced by Supabase RLS) and the UI hides cost prices, margins, net
profit, expenses, reports and purchase-invoice photos from them — see
"Honest limits" for what that hiding does and does not guarantee.

## Setup

1. Supabase project → SQL Editor → run `supabase/schema.sql`. This creates the
   tables, RLS policies, the preloaded fixed expenses, and the private
   `invoice-photos` Storage bucket with its policies (authenticated read via
   signed URL, admin-only upload/delete). Re-running the file is safe
   (idempotent) — do that if you set up an older version without the bucket.
2. Authentication → Users → create admin + employee users (email/password).
   Copy each UUID and run the two commented `insert into profiles...` lines at
   the end of `schema.sql` with role `admin` / `employee`.
3. Vercel: import this folder/repo (Vite preset, build `npm run build`, output
   `dist`). Env vars: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (anon key
   only, never the service_role key). Deploy. Let Vercel build from source —
   the `dist/` bundled in the zip was built with placeholder keys just to show
   the full app, so serving that folder directly will not log in.
4. Login on any browser/phone with the Supabase accounts from step 2.

## Daily use

- **Retail / Distribution tabs:** enter the day's total sales + margin % each
  night (retail default 15%, distribution 8%). Saving replaces that day's row
  for that channel — it does not add to it. Admin can delete a wrong row.
- **Scanner:** USB scanner into the box, or camera scan → selling price/MRP/
  stock shows → **Record retail sale** deducts stock and logs a sales bill.
  "Add to today's retail daily sales" is ticked by default: the sale total and
  its exact profit are added into today's retail daily-sales row (margin %
  re-blended), so dashboard net profit counts it exactly once. Untick only if
  you will include the sale in tonight's manually entered retail total —
  otherwise it would be counted twice, and if you untick and then forget, it
  won't be counted at all. Note the nightly manual save replaces the day's
  total, so enter the full day total (including scanner sales) or don't
  re-save a day the scanner already filled.
- **Invoices:** company invoice = Purchase (stock up, cost price updated, new
  products auto-added), manual/MyBillBook bill = Sales (stock down, exact
  profit from cost price). Attach the invoice/bill photo or PDF with the file
  picker; it uploads to the private `invoice-photos` bucket and the list shows
  a **View photo** link (signed URL). If the upload fails, the invoice is not
  saved and the error is shown. Items are typed (product auto-complete helps)
  — there is no OCR/auto-read. For a sales bill, "Add to that day's daily
  sales" (ticked by default, retail/distribution selectable) adds the bill
  total + exact profit into that date's daily-sales row; untick if the bill is
  already included in the day's total, to avoid double counting.
- **Inventory:** import a MyBillBook Excel/CSV export (name, barcode, stock,
  purchase, selling, MRP columns auto-matched). Re-importing is safe: a product
  with the same barcode (or, failing that, the exact same name) is updated with
  the file's stock/cost/selling price instead of duplicated; only genuinely
  new products are inserted. The result message reports added vs updated.
- **Expenses (admin only):** edit fixed monthly amounts (preloaded ₹43,600:
  rent 20k, employee 12k, transport 10k, electricity 1k, Wi-Fi 600) and add/
  delete other expenses (date, category, amount). Dashboard and reports deduct
  fixed + this month's other expenses automatically. Fixed amounts are a
  single monthly figure, so editing one changes every month shown in reports.
- **Dashboard net profit** = daily-sales margin − fixed − other expenses.
  Break-even at 8% margin on ₹43,600 fixed = ₹5,45,000 sales/month.
- **Dues:** add udhaar, mark paid. **Parties:** customers/suppliers list.

## Delete / undo

Admin can delete a daily-sales row (Retail/Distribution tab) and an other
expense (Expenses tab). Invoices cannot be deleted in the UI on purpose:
deleting one would also have to reverse stock and any daily-sales addition,
and getting that wrong silently corrupts profit — correct a wrong bill by
entering an offsetting bill / adjusting the daily-sales row, or delete the row
in Supabase and fix stock there.

## Honest limits

- **No MyBillBook auto-sync** (it has no public API): export from MyBillBook
  and import the file here. **No invoice OCR**: photos are stored for record;
  items are typed by hand.
- **Employee privacy is UI-level for reading.** Employees cannot write (RLS
  enforces that), and the UI hides cost/margin/net-profit/expenses/reports/
  purchase photos from them. But RLS still lets any authenticated account read
  the tables (and invoice photos) through the Supabase API directly, so a
  technical employee could still see cost prices. Treat employee logins as
  trusted, or ask for stricter RLS (separate cost table / column privileges)
  if that ever matters.
- Sales-bill profit uses the product's current cost price; a bill item whose
  product name doesn't match inventory is treated as zero cost (full profit),
  so use the auto-complete names.
- One shop, one stock pool; no GST/tax invoicing, no payment gateway, no
  offline mode.
