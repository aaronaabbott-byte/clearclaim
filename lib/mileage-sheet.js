// Reads a family's mileage log from a spreadsheet: the state's Travel
// Reimbursement Request Form, or any sheet with similar headings, as .xlsx or
// .csv. Columns are found by their headings, on any row and any tab, so an
// extra title row or a different column order doesn't matter.
//
// If no headings are found, falls back to the state template's fixed layout:
//   B3 = Student Name, B4 = Current Date, row 6 = header, rows 7+ = trips,
//   A date, B/C start name + address, D/E end name + address, F round trip, G miles.
import { readSheets, serialToDate } from "./xlsx-lite.js";
import { normalizeDate } from "./mileage-pdf-import.js";

const MAX_ROWS = 2000, MAX_BLANK_RUN = 25, HEADER_SCAN_ROWS = 60;
const TEMPLATE = { date: "A", startName: "B", startAddr: "C", endName: "D", endAddr: "E", roundTrip: "F", miles: "G" };

const truthy = (v) => /^(y|yes|true|x|1|✓|round)/i.test(String(v).trim());
const milesOf = (v) => {
  const n = Number((String(v ?? "").replace(/,/g, "").match(/\d*\.?\d+/) || [])[0]);
  return Number.isFinite(n) && n < 100000 ? n : 0;
};

// Which trip field a heading names, or null.
export function headingField(raw) {
  const h = String(raw || "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
  if (!h || h.length > 60 || /\b(total|current|request|rate|reimbursement|odometer)\b/.test(h)) return null;
  if (/round ?trip/.test(h)) return "roundTrip";
  if (/\b(miles?|mileage|distance)\b/.test(h)) return "miles";
  const start = /\b(start|starting|from|origin|departure|departing)\b/.test(h);
  const end = /\b(end|ending|to|destination|arrival|arriving)\b/.test(h);
  if (start !== end) return (start ? "start" : "end") + (/\baddress\b/.test(h) ? "Addr" : "Name");
  if (!start && /\bdate\b/.test(h)) return "date";
  return null;
}

function toGrid(cells) {
  const rows = new Map();
  for (const [ref, v] of Object.entries(cells)) {
    if (v === "") continue;
    const [, col, r] = ref.match(/^([A-Z]+)(\d+)$/);
    if (!rows.has(+r)) rows.set(+r, {});
    rows.get(+r)[col] = v;
  }
  return rows;
}

function findHeader(rows) {
  for (const r of [...rows.keys()].sort((a, b) => a - b)) {
    if (r > HEADER_SCAN_ROWS) break;
    const cols = {};
    for (const [col, v] of Object.entries(rows.get(r))) {
      const f = headingField(v);
      if (f && !cols[f]) cols[f] = col;
    }
    const place = cols.startName || cols.startAddr || cols.endName || cols.endAddr;
    if (place && (cols.date || cols.miles) && Object.keys(cols).length >= 3) return { row: r, cols };
  }
  return null;
}

function readGrid(rows, header, toDate) {
  const cols = header ? header.cols : TEMPLATE;
  const last = Math.min(MAX_ROWS, Math.max(0, ...rows.keys()));
  const trips = [];
  let blankRun = 0;
  for (let r = header ? header.row + 1 : 7; r <= last; r++) {
    const row = rows.get(r) || {};
    const get = (f) => String((cols[f] && row[cols[f]]) || "").trim();
    const date = toDate(get("date"));
    const start = get("startName") || get("startAddr"), end = get("endName") || get("endAddr");
    const miles = milesOf(get("miles"));
    // Totals and the form's printed reminders sit under the trips.
    const footer = Object.values(row).some(v => /^(total|reimbursement total|travel reimbursement)/i.test(v));
    const repeatHeader = headingField(get("miles")) === "miles" && headingField(get("date")) === "date";
    const real = !footer && !repeatHeader && ((start && end) || ((date || miles > 0) && (start || end)));
    if (!real) { if (++blankRun >= MAX_BLANK_RUN) break; continue; }
    blankRun = 0;
    trips.push({
      date, startName: get("startName"), startAddr: get("startAddr"), endName: get("endName"), endAddr: get("endAddr"),
      roundTrip: truthy(get("roundTrip")), miles,
    });
  }
  return trips;
}

// The value in the cell to the right of a label such as "Student Name".
function labeled(rows, before, re) {
  for (const [r, row] of rows) {
    if (r >= before) continue;
    for (const [col, v] of Object.entries(row)) {
      if (!re.test(v)) continue;
      const next = Object.keys(row).filter(c => c.length > col.length || (c.length === col.length && c > col))
        .sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0];
      if (next) return row[next];
    }
  }
  return "";
}

function parseSheets(sheets, date1904 = false) {
  const toDate = (v) => {
    const s = String(v ?? "").trim();
    if (/^\d{4,5}(\.\d+)?$/.test(s)) return serialToDate(+s + (date1904 ? 1462 : 0)) || "";
    return normalizeDate(s.replace(/^[a-z]+day,?\s+/i, "").replace(/[T\s]+\d{1,2}:\d{2}.*$/, ""));
  };
  const grids = sheets.map(toGrid);
  let found = grids.map(rows => ({ rows, header: findHeader(rows) })).filter(g => g.header);
  if (!found.length) found = [{ rows: grids[0] || new Map(), header: null }];

  const out = { studentName: "", date: "", trips: [], tabs: 0 };
  const seen = new Set();
  for (const { rows, header } of found) {
    const trips = readGrid(rows, header, toDate);
    if (!trips.length) continue;
    // The same trip on two tabs (a backup copy) counts once; repeats within one
    // tab are left for the family to review.
    const keys = trips.map(t => JSON.stringify(t));
    const fresh = trips.filter((t, i) => !seen.has(keys[i]));
    keys.forEach(k => seen.add(k));
    if (!fresh.length) continue;
    out.tabs++;
    out.trips.push(...fresh);
    const top = header ? header.row : 7;
    out.studentName ||= labeled(rows, top, /^student('s)? name|^student:?$/i);
    out.date ||= toDate(labeled(rows, top, /^(current |request )?date( of request)?:?$/i));
    // The state template's own cells, if its labels were edited or removed.
    if (top >= 6) {
      const name = rows.get(3)?.B || "";
      if (!headingField(name)) out.studentName ||= name;
      out.date ||= toDate(rows.get(4)?.B);
    }
  }
  return out;
}

export function parseMileageWorkbook(buf) {
  const { sheets, date1904 } = readSheets(buf);
  return parseSheets(sheets, date1904);
}

const colName = (i) => (i >= 26 ? colName(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));

export function parseMileageCsv(buf) {
  const text = buf.toString("utf8").replace(/^\uFEFF/, "");
  const head = text.split(/\r?\n/).slice(0, 20).join("\n");
  const count = (d) => head.split(d).length;
  const sep = [",", "\t", ";"].sort((a, b) => count(b) - count(a))[0];
  const cells = {};
  let r = 1, c = 0, val = "", quoted = false;
  const put = () => { if (val.trim()) cells[colName(c) + r] = val.trim(); val = ""; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') val += ch;
      else if (text[i + 1] === '"') { val += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && !val.trim()) { quoted = true; val = ""; }
    else if (ch === sep) { put(); c++; }
    else if (ch === "\n") { put(); r++; c = 0; }
    else if (ch !== "\r") val += ch;
  }
  put();
  return parseSheets([cells]);
}

// "xlsx", "xls" (the pre-2007 format, which we can't read), "csv", or "unknown".
export function sheetKind(buf) {
  if (buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50) return "xlsx";
  if (buf.length > 4 && buf.readUInt32BE(0) === 0xd0cf11e0) return "xls";
  return buf.subarray(0, 4096).includes(0) ? "unknown" : "csv";
}
