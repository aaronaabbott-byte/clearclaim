// Minimal, dependency-free .xlsx reader. An .xlsx is a ZIP of XML parts; we
// inflate the parts we need with Node's built-in zlib and pull cell values out
// by reference (A1, B4, …). This exists so the mileage importer doesn't pull in
// the heavy `xlsx` npm package (which kept not installing on deploy). It handles
// shared strings, inline strings, numbers, and — by column position — Excel date
// serials, which is all the state's Travel Reimbursement Request Form needs.
import zlib from "zlib";

// --- tiny ZIP reader (central-directory based) -----------------------------
function readZip(buf) {
  // Locate the End of Central Directory record (scan back for signature).
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 22 - 65536; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("not a zip");
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString("utf8", off + 46, off + 46 + nameLen);
    files[name] = { method, compSize, localOff };
    off += 46 + nameLen + extraLen + commentLen;
  }
  const extract = (name) => {
    const f = files[name];
    if (!f) return null;
    // Local header: data begins after its own (possibly different) name/extra lens.
    const lo = f.localOff;
    if (buf.readUInt32LE(lo) !== 0x04034b50) return null;
    const nameLen = buf.readUInt16LE(lo + 26);
    const extraLen = buf.readUInt16LE(lo + 28);
    const start = lo + 30 + nameLen + extraLen;
    const data = buf.subarray(start, start + f.compSize);
    return f.method === 0 ? data : zlib.inflateRawSync(data);
  };
  return { names: Object.keys(files), extract };
}

const decode = (s) => String(s)
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
  .replace(/&amp;/g, "&");

// Excel 1900 date-serial → YYYY-MM-DD (accounts for the 1900 leap-year bug).
export function serialToDate(n) {
  const serial = Math.floor(n);
  if (serial < 1 || serial > 2958465) return null; // outside 1900-9999
  const ms = Date.UTC(1899, 11, 30) + serial * 86400000;
  const d = new Date(ms);
  if (isNaN(d)) return null;
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

// Some writers prefix every tag (<x:c>, <x:v>). Drop the prefix so one set of
// patterns reads them all.
const plainTags = (xml) => xml.replace(/<(\/?)[A-Za-z][\w.-]*:([A-Za-z])/g, "<$1$2");

// Joins every <t> inside a string (handles rich-text runs).
const textOf = (xml) => decode([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(""));

function readCells(xml, shared) {
  const cells = {};
  // A cell is <c r="A7" t="s"><v>3</v></c>, inline <c t="inlineStr"><is><t>..,
  // or an empty formatted cell, <c r="F7" s="4"/>. The self-closing form has to
  // be matched on its own: treating it as an opening tag swallows the next cell.
  const reCell = /<c(\s(?:[^>"]|"[^"]*")*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let c;
  while ((c = reCell.exec(xml))) {
    const ref = (c[1].match(/\sr="([A-Z]+\d+)"/) || [])[1];
    if (!ref) continue;
    const inner = c[2] || "";
    const t = (c[1].match(/\st="([^"]+)"/) || [])[1] || "n";
    let val = "";
    if (t === "inlineStr") val = textOf(inner);
    else {
      const v = (inner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/) || [])[1];
      if (v != null && t !== "e") val = t === "s" ? (shared[+v] ?? "") : decode(v);
    }
    cells[ref] = String(val).trim();
  }
  return cells;
}

// Reads every worksheet: { sheets: [{ "A1": "text" }], date1904 }. Numbers come
// back as text, dates as Excel serials (see serialToDate). date1904 is the older
// Mac Excel calendar, whose serials are 1462 days behind.
export function readSheets(buffer) {
  const zip = readZip(buffer);
  const xmlOf = (name) => { const b = zip.extract(name); return b ? plainTags(b.toString("utf8")) : ""; };

  const shared = [...xmlOf("xl/sharedStrings.xml").matchAll(/<si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/si>)/g)]
    .map(m => textOf(m[1] || ""));

  const names = zip.names.filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => (+a.match(/(\d+)\.xml/)[1]) - (+b.match(/(\d+)\.xml/)[1]));
  if (!names.length) throw new Error("no worksheet");
  return {
    sheets: names.map(n => readCells(xmlOf(n), shared)),
    date1904: /<workbookPr\b[^>]*\bdate1904="(?:1|true)"/.test(xmlOf("xl/workbook.xml")),
  };
}
