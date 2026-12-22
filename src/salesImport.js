// Parser for MyBillBook sales-report Excel/CSV exports.
//
// MyBillBook exports vary (bill-wise summary vs item-wise lines, different
// column names, title rows above the header), so this detects the header row
// and maps columns by name instead of assuming a fixed layout. It takes the
// sheet as an array-of-arrays (XLSX.utils.sheet_to_json(ws,{header:1})) and
// returns one bill per invoice, with items grouped when the report is
// item-wise. Pure function — no Supabase/React — so it can be unit-tested.

const norm = h => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Column candidates in priority order (normalised header names).
const COLS = {
  date: ['invoicedate', 'billdate', 'transactiondate', 'voucherdate', 'date'],
  invoice: ['invoiceno', 'invoicenumber', 'billno', 'billnumber', 'voucherno', 'receiptno', 'invoiceid', 'billid', 'invoice', 'bill'],
  party: ['partyname', 'customername', 'party', 'customer', 'clientname', 'client', 'name'],
  item: ['itemname', 'productname', 'item', 'product', 'description', 'particulars'],
  qty: ['quantity', 'qty', 'units', 'pcs'],
  rate: ['unitprice', 'sellingprice', 'rateperunit', 'rate', 'price'],
  total: ['grandtotal', 'netamount', 'totalamount', 'billamount', 'invoicetotal', 'nettotal', 'payableamount', 'total', 'amount'],
  profit: ['grossprofit', 'profitamount', 'profit'],
};
const EXCLUDE = {
  party: ['item', 'product'],
  rate: ['purchase', 'cost', 'mrp', 'total', 'amount'],
  total: ['paid', 'balance', 'due', 'tax', 'gst', 'discount', 'received', 'pending'],
  profit: ['pct', 'percent', 'marginpct'],
};

export function parseNumber(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  let s = String(v).trim().replace(/[₹,\s]/g, '');
  if (/^\(.*\)$/.test(s)) s = '-' + s.slice(1, -1); // (1,234) = -1234
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

const pad = n => String(n).padStart(2, '0');
const ymd = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
};
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

export function parseDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date && !isNaN(v)) return ymd(v.getFullYear(), v.getMonth() + 1, v.getDate());
  if (typeof v === 'number' && v > 20000 && v < 80000) { // Excel serial
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
    return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/); // yyyy-mm-dd
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/); // dd/mm/yyyy (Indian)
  if (m) return ymd(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3,9})[\s,-]+(\d{4})/); // 22 Dec 2026
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) return ymd(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]);
  m = s.match(/^([A-Za-z]{3,9})[\s-](\d{1,2}),?\s+(\d{4})/); // Dec 22, 2026
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) return ymd(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]);
  return null;
}

function mapColumns(headerRow) {
  const headers = headerRow.map(norm);
  const map = {};
  for (const [field, candidates] of Object.entries(COLS)) {
    const excl = EXCLUDE[field] || [];
    let idx = -1;
    for (const cand of candidates) { // exact match first, in priority order
      idx = headers.findIndex((h, i) => h === cand && !Object.values(map).includes(i));
      if (idx >= 0) break;
    }
    if (idx < 0) { // then substring match
      for (const cand of candidates) {
        idx = headers.findIndex((h, i) => h && h.includes(cand) && !excl.some(x => h.includes(x)) && !Object.values(map).includes(i));
        if (idx >= 0) break;
      }
    }
    if (idx >= 0) map[field] = idx;
  }
  return map;
}

const cleanText = v => String(v ?? '').trim().replace(/\s+/g, ' ');
const cleanInvoiceNo = v => {
  const s = cleanText(v);
  return /^\d+\.0+$/.test(s) ? s.replace(/\.0+$/, '') : s;
};
const isFooter = s => /^(grand\s*)?total\b/i.test(s) || /^sub\s*total\b/i.test(s);

// Dedupe key for a bill: invoice number + date when available, else
// date + party + total. Used against existing invoices and within the file.
export function billKey(b) {
  const no = cleanInvoiceNo(b.invoice_no).toLowerCase();
  if (no) return `inv|${no}|${b.date || ''}`;
  return `row|${b.date || ''}|${cleanText(b.party_name).toLowerCase()}|${Math.round((+b.total || 0) * 100)}`;
}

export function parseSalesRows(rows) {
  if (!Array.isArray(rows) || !rows.length) return { bills: [], skipped: 0, error: 'The file is empty.' };
  // Find the header row: scan the first 15 rows, score by recognised columns.
  let best = null;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    if (!Array.isArray(rows[i])) continue;
    const map = mapColumns(rows[i]);
    const score = Object.keys(map).length + (map.total != null ? 2 : 0) + (map.date != null ? 2 : 0);
    if (!best || score > best.score) best = { i, map, score };
  }
  if (!best || best.map.total == null || (best.map.date == null && best.map.invoice == null)) {
    return { bills: [], skipped: 0, error: 'Could not find sales columns in that file. It needs at least Date, Invoice/Bill No and Total/Amount columns (Party and Item columns are used when present). Download the sample template to see the expected format.' };
  }
  const { map } = best;
  const get = (r, f) => (map[f] != null ? r[map[f]] : undefined);
  const groups = new Map(); // group key -> bill being built
  let skipped = 0;

  for (let i = best.i + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!Array.isArray(r) || r.every(c => c == null || String(c).trim() === '')) continue;
    const party = cleanText(get(r, 'party'));
    const itemName = cleanText(get(r, 'item'));
    const invoiceNo = cleanInvoiceNo(get(r, 'invoice'));
    if ((isFooter(party) || isFooter(itemName)) && !invoiceNo) { skipped++; continue; }
    const date = parseDate(get(r, 'date'));
    const totalVal = parseNumber(get(r, 'total'));
    const qty = parseNumber(get(r, 'qty'));
    const rate = parseNumber(get(r, 'rate'));
    if (!date && !invoiceNo) { skipped++; continue; }
    if (!totalVal && !itemName) { skipped++; continue; }

    const key = invoiceNo ? `inv|${invoiceNo.toLowerCase()}|${date || ''}` : `row|${i}`;
    let bill = groups.get(key);
    if (!bill) {
      bill = { date, invoice_no: invoiceNo, party_name: party || 'Cash / Walk-in', items: [], _totals: [], _profit: null };
      groups.set(key, bill);
    }
    if (!bill.date && date) bill.date = date;
    if (party && bill.party_name === 'Cash / Walk-in') bill.party_name = party;
    if (totalVal) bill._totals.push(totalVal);
    const profitVal = map.profit != null ? parseNumber(get(r, 'profit')) : 0;
    if (profitVal) bill._profit = (bill._profit || 0) + profitVal;
    if (itemName && !isFooter(itemName)) {
      const q = qty || 1;
      const amount = rate ? q * rate : totalVal;
      bill.items.push({ name: itemName, qty: q, rate: rate || (q ? amount / q : 0), amount });
    }
  }

  const bills = [];
  for (const bill of groups.values()) {
    const lineSum = bill.items.reduce((x, it) => x + it.amount, 0);
    let total;
    if (bill.items.length > 1 && bill._totals.length > 1 && bill._totals.every(t => t === bill._totals[0])) {
      total = bill._totals[0]; // bill grand total repeated on every item line
    } else if (bill.items.length && lineSum) {
      // Single-line bill: prefer the report total (includes tax/discount).
      total = bill.items.length === 1 && bill._totals[0] ? bill._totals[0] : lineSum;
    } else {
      total = bill._totals[0] || 0;
    }
    if (!total) { skipped++; continue; }
    bills.push({
      date: bill.date, invoice_no: bill.invoice_no, party_name: bill.party_name,
      total: Math.round(total * 100) / 100,
      profit: bill._profit == null ? null : Math.round(bill._profit * 100) / 100,
      items: bill.items.map(({ name, qty, rate }) => ({ name, qty, rate })),
    });
  }
  bills.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  if (!bills.length) return { bills, skipped, error: 'No sales bills found in that file. Check it is the MyBillBook sales report (not inventory) and has Date / Invoice No / Total rows.' };
  return { bills, skipped, error: null };
}

// ---- MyBillBook sales-report PDF support ---------------------------------
// A PDF has no cells, only positioned text. groupPdfTextItems() rebuilds
// table rows from pdf.js text items (group by y, sort by x) so the rows can
// go through parseSalesRows() exactly like Excel rows. If that finds no
// bills, parseSalesPdfText() tries line-by-line regex parsing, and also
// extracts a report grand-total so the UI can prefill the manual-total
// fallback (store the PDF + type the total) instead of failing outright.

export function groupPdfTextItems(items) {
  const rows = [];
  const usable = (items || []).filter(i => i && String(i.str ?? '').trim() !== '');
  // pdf.js transform = [a,b,c,d,x,y]; y grows upwards, so sort y descending.
  const sorted = [...usable].sort((a, b) =>
    (b.transform?.[5] || 0) - (a.transform?.[5] || 0) ||
    (a.transform?.[4] || 0) - (b.transform?.[4] || 0));
  for (const item of sorted) {
    const y = item.transform?.[5] || 0;
    const x = item.transform?.[4] || 0;
    let row = rows.find(r => Math.abs(r.y - y) <= 2.5);
    if (!row) { row = { y, cells: [] }; rows.push(row); }
    row.cells.push({ x, str: String(item.str).trim() });
  }
  return rows
    .sort((a, b) => b.y - a.y)
    .map(r => r.cells.sort((a, b) => a.x - b.x).map(c => c.str))
    .filter(r => r.length);
}

const AMOUNT_RE = /(?:₹|Rs\.?)?\s*-?\(?\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?\)?|-?\d+(?:\.\d{1,2})?/g;
const DATE_RE = /\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[\s-][A-Za-z]{3,9}[\s,-]+\d{4}|[A-Za-z]{3,9}[\s-]\d{1,2},?\s+\d{4}/;

function amountsIn(s) {
  return [...String(s).matchAll(AMOUNT_RE)]
    .map(m => parseNumber(m[0]))
    .filter(n => n !== 0);
}

// Returns { bills, summaryTotal, skipped } — bills may be empty (scanned /
// image PDF, or a summary-only report), in which case summaryTotal (if the
// report printed one) prefills the manual entry in the UI.
export function parseSalesPdfText(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  let summaryTotal = null;
  for (const line of lines) {
    if (/(grand\s*total|total\s*sales|net\s*sales|total\s*amount|sales\s*total)/i.test(line)) {
      const amts = amountsIn(line.replace(DATE_RE, ' '));
      if (amts.length) summaryTotal = amts[amts.length - 1];
    }
  }
  const bills = [];
  let skipped = 0;
  for (const line of lines) {
    const dateMatch = line.match(DATE_RE);
    if (!dateMatch) continue;
    if (/(grand\s*total|total\s*sales|sub\s*total)/i.test(line)) { skipped++; continue; }
    const date = parseDate(dateMatch[0]);
    const rest = line.replace(dateMatch[0], ' ');
    const amts = amountsIn(rest);
    if (!date || !amts.length) { skipped++; continue; }
    // Total is normally the last money column on a bill line.
    const total = amts[amts.length - 1];
    if (!(total > 0)) { skipped++; continue; }
    const invMatch = rest.match(/\b(?:INV|BILL|INVOICE|VOUCHER|REC)[-\s/#]*([A-Za-z0-9][A-Za-z0-9/-]*)/i);
    const invoice_no = invMatch ? invMatch[0].replace(/\s+/g, '') : '';
    let party = rest
      .replace(invMatch ? invMatch[0] : '', ' ')
      .replace(AMOUNT_RE, ' ')
      .replace(/[₹|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[-–—:]+|[-–—:]+$/g, '')
      .trim();
    if (!party || /^(date|invoice|bill|party|customer|total|amount)$/i.test(party)) party = 'Cash / Walk-in';
    bills.push({
      date, invoice_no, party_name: party,
      total: Math.round(total * 100) / 100, profit: null, items: [],
    });
  }
  bills.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  return { bills, summaryTotal, skipped };
}
