// Turn positioned text from a mileage-log PDF (Google Sheets / Excel "download
// as PDF") into the same trip objects the spreadsheet importer returns.
// Text items are { str, x, y, width, page } in PDF coordinates (y grows upward).

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const FIELDS = ["date", "startName", "startAddr", "endName", "endAddr", "roundTrip", "miles"];

export const PDF_BASE64_LIMIT = 6_500_000; // ~4.8 MB of PDF
export const PDF_PAGE_LIMIT = 15;
export const PDF_READ_ERROR = "We couldn't read the trips in that PDF. Save the mileage log as an Excel file (.xlsx) and upload that instead.";
export const PDF_TOO_BIG = "That PDF is too large to read here. Save the mileage log as an Excel file (.xlsx) and upload that instead.";
export const PDF_TOO_LONG = "That PDF has too many pages to read here. Save the mileage log as an Excel file (.xlsx) and upload that instead.";

export function mileageFileKind(buf) {
  if (buf && buf.length >= 5 && buf.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  return "sheet";
}

function ymd(y, mo, d) {
  const yy = Number(y), mm = Number(mo), dd = Number(d);
  if (!Number.isInteger(yy) || !Number.isInteger(mm) || !Number.isInteger(dd)) return "";
  if (yy < 1990 || yy > 2100 || mm < 1 || mm > 12 || dd < 1 || dd > 31) return "";
  return `${yy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

export function normalizeDate(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return ymd(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (m) {
    let yr = m[3];
    if (yr.length === 2) yr = String(2000 + Number(yr));
    return ymd(yr, m[1], m[2]);
  }
  m = s.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const mo = MONTHS[m[1].toLowerCase()] || MONTHS[m[1].slice(0, 3).toLowerCase()];
    if (mo) return ymd(m[3], mo, m[2]);
  }
  m = s.match(/^(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})$/);
  if (m) {
    const mo = MONTHS[m[2].toLowerCase()] || MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mo) return ymd(m[3], mo, m[1]);
  }
  return "";
}

export function parseMiles(v) {
  if (typeof v === "number") {
    return v > 0 && v < 100000 ? v : 0;
  }
  const n = Number(String(v ?? "").replace(/,/g, "").replace(/[^0-9.]/g, ""));
  return n > 0 && n < 100000 ? n : 0;
}

export function isRoundTrip(v) {
  if (v === true) return true;
  return /^(y|yes|true|x|1|✓|✔)/i.test(String(v ?? "").trim());
}

function clean(v, max = 200) {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function sanitizeTrips(raw) {
  const trips = [];
  for (const t of Array.isArray(raw) ? raw : []) {
    if (!t || typeof t !== "object") continue;
    const date = normalizeDate(t.date);
    const startName = clean(t.startName);
    const startAddr = clean(t.startAddr);
    const endName = clean(t.endName);
    const endAddr = clean(t.endAddr);
    const miles = parseMiles(t.miles);
    const roundTrip = isRoundTrip(t.roundTrip);
    const real = (date || startName || endName) && (miles > 0 || startName || endName);
    if (!real) continue;
    trips.push({ date, startName, startAddr, endName, endAddr, roundTrip, miles });
    if (trips.length >= 1000) break;
  }
  return trips;
}

// Model output is JSON, sometimes wrapped in a fence. Empty trips means "unreadable".
export function parseMileageModelJson(text) {
  let raw = String(text || "").trim().replace(/^```[a-z]*\n?|```$/gi, "").trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) raw = raw.slice(start, end + 1);
  let out;
  try { out = JSON.parse(raw); } catch { return null; }
  if (!out || typeof out !== "object") return null;
  return {
    studentName: clean(out.studentName, 120),
    date: normalizeDate(out.date),
    trips: sanitizeTrips(out.trips),
  };
}

function lineText(ln) {
  return ln.items.map(it => it.str.trim()).filter(Boolean).join(" ");
}

function clusterLines(items) {
  const sorted = items
    .filter(it => it && String(it.str || "").trim())
    .map(it => ({ ...it, str: String(it.str) }))
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - it.y) <= 3.5) last.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  for (const ln of lines) ln.items.sort((a, b) => a.x - b.x);
  return lines;
}

function isHeaderLine(ln) {
  const t = lineText(ln).toLowerCase();
  return /date/.test(t) && /mile|gps|starting|round/.test(t);
}

function isHeaderContinuation(ln) {
  const t = lineText(ln).toLowerCase();
  if (/\d{4}-\d{2}-\d{2}/.test(t) || /\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}/.test(t)) return false;
  return /starting|ending|location|mileage|\bgps\b|round|address/.test(t);
}

function labelColumn(text) {
  const t = text.toLowerCase().replace(/\s+/g, " ").trim();
  if (/mile|gps/.test(t)) return "miles";
  if (/round/.test(t)) return "roundTrip";
  if (/date/.test(t)) return "date";
  const start = /start/.test(t);
  const end = /end/.test(t);
  const addr = /address/.test(t);
  const name = /\bname\b/.test(t);
  if (start && addr) return "startAddr";
  if (end && addr) return "endAddr";
  if (start) return "startName";
  if (end && name) return "endName";
  if (end) return "endName";
  return null;
}

function headerColumns(lines) {
  let idx = lines.findIndex(isHeaderLine);
  if (idx < 0) return null;
  const band = [lines[idx]];
  if (lines[idx + 1] && isHeaderContinuation(lines[idx + 1])) band.push(lines[idx + 1]);

  // Group header fragments that share a cell. Compare start positions, not
  // glyph width — a long header can paint past the next column without belonging to it.
  const pieces = band.flatMap(ln => ln.items).sort((a, b) => a.x - b.x || b.y - a.y);
  const clusters = [];
  for (const it of pieces) {
    const last = clusters[clusters.length - 1];
    if (last && it.x - last.lastX <= 36) {
      last.items.push(it);
      last.lastX = it.x;
      last.x = Math.min(last.x, it.x);
    } else {
      clusters.push({ x: it.x, lastX: it.x, items: [it] });
    }
  }

  const columns = [];
  const seen = new Set();
  for (const c of clusters) {
    const text = c.items
      .slice()
      .sort((a, b) => b.y - a.y || a.x - b.x)
      .map(it => it.str.trim())
      .filter(Boolean)
      .join(" ");
    const key = labelColumn(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    columns.push({ key, x: c.x });
  }
  columns.sort((a, b) => a.x - b.x);
  if (columns.length < 3) return null;
  if (!columns.some(c => c.key === "date" || c.key === "miles")) return null;
  return { columns, lastHeader: band[band.length - 1] };
}

function columnFor(x, columns) {
  let best = null;
  for (const c of columns) {
    if (c.x <= x + 8) best = c;
    else break;
  }
  return best;
}

function rowFromLine(ln, columns) {
  // Some PDF printers put a whole row in one string, separated by wide gaps.
  if (ln.items.length === 1 && /\s{2,}/.test(ln.items[0].str)) {
    const parts = ln.items[0].str.split(/\s{2,}/).map(s => s.trim()).filter(Boolean);
    if (parts.length >= 5 && normalizeDate(parts[0])) {
      const obj = {};
      FIELDS.forEach((f, i) => { obj[f] = parts[i] || ""; });
      return obj;
    }
  }
  const obj = {};
  for (const it of ln.items) {
    const col = columnFor(it.x, columns);
    if (!col) continue;
    const bit = it.str.trim();
    if (!bit) continue;
    obj[col.key] = obj[col.key] ? `${obj[col.key]} ${bit}` : bit;
  }
  return obj;
}

function isChrome(ln) {
  const t = lineText(ln).toLowerCase();
  if (/travel reimbursement request form/.test(t)) return true;
  if (/^student\s*name\b/.test(t)) return true;
  if (/^current\s*date\b/.test(t)) return true;
  if (/^page\b/.test(t) || /^\d+\s*\/\s*\d+$/.test(t.trim())) return true;
  if (/^total\b/.test(t) || /reimbursement/.test(t)) return true;
  return false;
}

function fieldBeside(lines, labelRe) {
  for (const ln of lines) {
    const items = ln.items;
    for (let i = 0; i < items.length; i++) {
      const s = items[i].str.trim();
      if (!labelRe.test(s)) continue;
      const rest = s.replace(labelRe, "").replace(/^[:\s\-]+/, "").trim();
      if (rest) return rest;
      const next = items.slice(i + 1).find(it => {
        const n = it.str.trim();
        return n && !labelRe.test(n);
      });
      if (next) return next.str.trim();
    }
  }
  return "";
}

function tripFromObj(obj) {
  const date = normalizeDate(obj.date);
  const startName = clean(obj.startName);
  const startAddr = clean(obj.startAddr);
  const endName = clean(obj.endName);
  const endAddr = clean(obj.endAddr);
  const miles = parseMiles(obj.miles);
  const roundTrip = isRoundTrip(obj.roundTrip);
  const loc = startName || endName || startAddr || endAddr;
  if (!(date && (loc || miles)) && !(miles && loc)) return null;
  return { date, startName, startAddr, endName, endAddr, roundTrip, miles };
}

function appendWrap(trip, obj) {
  for (const key of ["startName", "startAddr", "endName", "endAddr"]) {
    const bit = clean(obj[key]);
    if (!bit) continue;
    trip[key] = trip[key] ? `${trip[key]} ${bit}` : bit;
  }
}

function pageTrips(lines, columns) {
  const trips = [];
  for (const ln of lines) {
    if (isChrome(ln)) {
      if (/^total\b/i.test(lineText(ln)) || /reimbursement/i.test(lineText(ln))) break;
      continue;
    }
    const obj = rowFromLine(ln, columns);
    const date = normalizeDate(obj.date);
    const miles = parseMiles(obj.miles);
    const loc = clean(obj.startName) || clean(obj.endName) || clean(obj.startAddr) || clean(obj.endAddr);
    const trip = tripFromObj(obj);
    if (trip && (date || miles)) {
      trips.push(trip);
      if (trips.length >= 1000) break;
      continue;
    }
    // A wrapped cell (street on the next visual line) continues the trip above.
    if (trips.length && loc && !date && !miles) appendWrap(trips[trips.length - 1], obj);
  }
  return trips;
}

function parsePage(items, carried) {
  const lines = clusterLines(items);
  const studentName = fieldBeside(lines, /^student\s*name\b[:\s\-]*/i);
  const date = normalizeDate(fieldBeside(lines, /^current\s*date\b[:\s\-]*/i));
  const found = headerColumns(lines);
  const columns = found?.columns || carried;
  if (!columns) return { studentName, date, trips: [], columns: null };
  const dataLines = found
    ? lines.slice(lines.indexOf(found.lastHeader) + 1)
    : lines;
  return { studentName, date, trips: pageTrips(dataLines, columns), columns };
}

export function tripsFromPdfItems(items) {
  const byPage = new Map();
  for (const it of items || []) {
    const p = it.page || 1;
    if (!byPage.has(p)) byPage.set(p, []);
    byPage.get(p).push(it);
  }
  let studentName = "";
  let date = "";
  const trips = [];
  let carried = null;
  for (const p of [...byPage.keys()].sort((a, b) => a - b)) {
    const parsed = parsePage(byPage.get(p), carried);
    if (parsed.columns) carried = parsed.columns;
    if (!studentName && parsed.studentName) studentName = clean(parsed.studentName, 120);
    if (!date && parsed.date) date = parsed.date;
    for (const t of parsed.trips) {
      trips.push(t);
      if (trips.length >= 1000) break;
    }
    if (trips.length >= 1000) break;
  }
  return { studentName, date, trips };
}
