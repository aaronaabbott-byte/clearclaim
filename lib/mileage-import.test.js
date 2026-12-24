import test from "node:test";
import assert from "node:assert/strict";
import { crc32 } from "node:zlib";
import { jsPDF } from "jspdf";
import { extractPdfTextItems } from "./pdf-text.js";
import { parseMileageWorkbook, parseMileageCsv, sheetKind } from "./mileage-sheet.js";
import { addMissingReturns, routesMissingMiles } from "./mileage.js";
import { zipStore as zipStoreLib } from "./zip.js";
import {
  mileageFileKind, tripsFromPdfItems, parseMileageModelJson, normalizeDate, PDF_READ_ERROR,
} from "./mileage-pdf-import.js";

// A letter-size PDF laid out like a Google Sheets / Excel "download as PDF"
// of the state's travel form: a title, student + date, a two-line wrapped
// header, and trip rows. One address wraps onto a second visual line.
function sheetsStylePdf() {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(14);
  doc.text("Travel Reimbursement Request Form", 306, 48, { align: "center" });
  doc.setFontSize(10);
  doc.text("Student Name", 40, 78);
  doc.text("Jordan Hale", 150, 78);
  doc.text("Current Date", 40, 96);
  doc.text("12/4/2026", 150, 96);

  // Two-line header, same x per column, the way Sheets wraps a narrow cell.
  const cols = [40, 108, 190, 320, 400, 520, 558];
  const head1 = ["Date of", "Name of", "Address of", "Name of", "Address of", "Round", "Mileage"];
  const head2 = ["Trip", "Starting Location", "Starting Location", "Ending Location", "Ending Location", "Trip?", "(per GPS)"];
  doc.setFontSize(7.5);
  head1.forEach((h, i) => doc.text(h, cols[i], 124));
  head2.forEach((h, i) => doc.text(h, cols[i], 136));

  doc.setFontSize(9);
  const rows = [
    ["9/3/2026", "Home", "123 Main St,", "Co-op", "456 Oak Ave", "Yes", "24.6"],
    ["9/10/2026", "Home", "123 Main St", "Piano lesson", "89 Music Ln", "No", "8.2"],
    ["Sep 17, 2026", "Home", "10 Center St", "Library", "200 W 2nd St", "Y", "5"],
  ];
  rows.forEach((r, ri) => r.forEach((c, i) => doc.text(String(c), cols[i], 160 + ri * 28)));
  // Wrapped city line under the first trip's start address only.
  doc.text("Little Rock, AR", cols[2], 172);

  // A second page with the header repeated and one more trip, like a long sheet.
  doc.addPage();
  doc.setFontSize(7.5);
  head1.forEach((h, i) => doc.text(h, cols[i], 64));
  head2.forEach((h, i) => doc.text(h, cols[i], 76));
  doc.setFontSize(9);
  ["10/1/2026", "Home", "123 Main St", "Tutor", "15 School Rd", "Yes", "12"].forEach((c, i) => doc.text(c, cols[i], 100));

  return Buffer.from(doc.output("arraybuffer"));
}

// Each cell is its own positioned text run, which is how Google Sheets writes a PDF.
function rawPositionedPdf(cells) {
  const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const ops = cells.map(c => `1 0 0 1 ${c.x} ${c.y} Tm (${esc(c.text)}) Tj`).join("\n");
  const stream = `BT\n/F1 10 Tf\n${ops}\nET\n`;
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
    "2 0 obj << /Type /Pages /Count 1 /Kids [3 0 R] >> endobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
    `4 0 obj << /Length ${stream.length} >> stream\n${stream}endstream\nendobj\n`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

function zipStore(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name);
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc >>> 0, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const chunk = Buffer.concat([local, name, data]);
    locals.push(chunk);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc >>> 0, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, name]));
    offset += chunk.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

test("reads a Sheets-style mileage PDF into trips", async () => {
  const pdf = sheetsStylePdf();
  assert.equal(mileageFileKind(pdf), "pdf");
  const { items, numPages } = await extractPdfTextItems(pdf);
  assert.equal(numPages, 2);
  const parsed = tripsFromPdfItems(items);
  assert.equal(parsed.studentName, "Jordan Hale");
  assert.equal(parsed.date, "2026-12-04");
  assert.deepEqual(parsed.trips.map(t => ({
    date: t.date, startName: t.startName, endName: t.endName, roundTrip: t.roundTrip, miles: t.miles,
  })), [
    { date: "2026-09-03", startName: "Home", endName: "Co-op", roundTrip: true, miles: 24.6 },
    { date: "2026-09-10", startName: "Home", endName: "Piano lesson", roundTrip: false, miles: 8.2 },
    { date: "2026-09-17", startName: "Home", endName: "Library", roundTrip: true, miles: 5 },
    { date: "2026-10-01", startName: "Home", endName: "Tutor", roundTrip: true, miles: 12 },
  ]);
  assert.match(parsed.trips[0].startAddr, /123 Main St/);
  assert.match(parsed.trips[0].startAddr, /Little Rock, AR/);
  assert.equal(parsed.trips[0].endAddr, "456 Oak Ave");
});

test("reads a PDF made of one text run per cell", async () => {
  const pdf = rawPositionedPdf([
    { x: 40, y: 740, text: "Student Name" },
    { x: 150, y: 740, text: "Sam Lee" },
    { x: 40, y: 720, text: "Current Date" },
    { x: 150, y: 720, text: "2026-12-01" },
    { x: 36, y: 680, text: "Date of Trip" },
    { x: 110, y: 680, text: "Name of Starting Location" },
    { x: 250, y: 680, text: "Address of Starting Location" },
    { x: 390, y: 680, text: "Name of Ending Location" },
    { x: 36, y: 640, text: "11/2/2026" },
    { x: 110, y: 640, text: "Home" },
    { x: 250, y: 640, text: "1 First Ave" },
    { x: 390, y: 640, text: "Museum" },
    { x: 520, y: 680, text: "Round Trip?" },
    { x: 520, y: 640, text: "Yes" },
    { x: 575, y: 680, text: "Mileage (per GPS)" },
    { x: 575, y: 640, text: "15.5" },
  ]);
  const { items } = await extractPdfTextItems(pdf);
  const parsed = tripsFromPdfItems(items);
  assert.equal(parsed.studentName, "Sam Lee");
  assert.equal(parsed.date, "2026-12-01");
  assert.equal(parsed.trips.length, 1);
  assert.equal(parsed.trips[0].date, "2026-11-02");
  assert.equal(parsed.trips[0].startName, "Home");
  assert.equal(parsed.trips[0].startAddr, "1 First Ave");
  assert.equal(parsed.trips[0].endName, "Museum");
  assert.equal(parsed.trips[0].roundTrip, true);
  assert.equal(parsed.trips[0].miles, 15.5);
});

test("a PDF with no trip table does not invent trips", async () => {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  doc.text("This page has no mileage table.", 72, 720);
  const pdf = Buffer.from(doc.output("arraybuffer"));
  const { items } = await extractPdfTextItems(pdf);
  const parsed = tripsFromPdfItems(items);
  assert.deepEqual(parsed.trips, []);
  assert.equal(typeof PDF_READ_ERROR, "string");
  assert.match(PDF_READ_ERROR, /\.xlsx/);
});

test("spreadsheet import still reads the state form", () => {
  const sheet = `<?xml version="1.0"?>
<worksheet><sheetData>
<c r="B3" t="inlineStr"><is><t>Jordan Hale</t></is></c>
<c r="B4" t="inlineStr"><is><t>2026-12-04</t></is></c>
<c r="A7" t="inlineStr"><is><t>2026-09-03</t></is></c>
<c r="B7" t="inlineStr"><is><t>Home</t></is></c>
<c r="C7" t="inlineStr"><is><t>123 Main St</t></is></c>
<c r="D7" t="inlineStr"><is><t>Co-op</t></is></c>
<c r="E7" t="inlineStr"><is><t>456 Oak Ave</t></is></c>
<c r="F7" t="inlineStr"><is><t>Yes</t></is></c>
<c r="G7" t="inlineStr"><is><t>24.6</t></is></c>
<c r="A8" t="inlineStr"><is><t>2026-09-10</t></is></c>
<c r="B8" t="inlineStr"><is><t>Home</t></is></c>
<c r="D8" t="inlineStr"><is><t>Piano</t></is></c>
<c r="F8" t="inlineStr"><is><t>No</t></is></c>
<c r="G8" t="inlineStr"><is><t>8.2</t></is></c>
</sheetData></worksheet>`;
  const xlsx = zipStore([{ name: "xl/worksheets/sheet1.xml", data: sheet }]);
  assert.equal(mileageFileKind(xlsx), "sheet");
  const parsed = parseMileageWorkbook(xlsx);
  assert.equal(parsed.studentName, "Jordan Hale");
  assert.equal(parsed.date, "2026-12-04");
  assert.equal(parsed.trips.length, 2);
  assert.equal(parsed.trips[0].roundTrip, true);
  assert.equal(parsed.trips[0].miles, 24.6);
  assert.equal(parsed.trips[0].startAddr, "123 Main St");
  assert.equal(parsed.trips[1].roundTrip, false);
  assert.equal(parsed.trips[1].endName, "Piano");
});

test("date formats and model JSON", () => {
  assert.equal(normalizeDate("9/3/2026"), "2026-09-03");
  assert.equal(normalizeDate("Sep 17, 2026"), "2026-09-17");
  assert.equal(normalizeDate("2026-12-04"), "2026-12-04");
  const parsed = parseMileageModelJson("```json\n{\"studentName\":\"Ava\",\"date\":\"1/5/2026\",\"trips\":[{\"date\":\"2/1/2026\",\"startName\":\"Home\",\"endName\":\"Co-op\",\"roundTrip\":true,\"miles\":\"3.5\"}]}\n```");
  assert.equal(parsed.studentName, "Ava");
  assert.equal(parsed.date, "2026-01-05");
  assert.equal(parsed.trips[0].date, "2026-02-01");
  assert.equal(parsed.trips[0].miles, 3.5);
  assert.equal(parsed.trips[0].roundTrip, true);
  assert.equal(parseMileageModelJson("not json"), null);
});

test("round trips become two one-way rows with start/end swapped (no round-trip column)", async () => {
  const { splitRoundTrips, mileageTotals, buildMileageSvg } = await import("./mileage.js");
  const rows = splitRoundTrips([
    { date: "2026-09-03", startName: "Home", startAddr: "1 A St", endName: "Co-op", endAddr: "2 B St", roundTrip: true, miles: 24.5, attachments: { map: { path: "x" } } },
    { date: "2026-09-10", startName: "Home", endName: "Piano", roundTrip: false, miles: 8.2 },
    { date: "2026-09-11", startName: "Home", endName: "Tutor", roundTrip: true, miles: "" },
  ], () => "new-id");
  assert.equal(rows.length, 5);
  assert.deepEqual([rows[0].startName, rows[0].endName, rows[0].miles, rows[0].roundTrip], ["Home", "Co-op", 12, false]);
  assert.deepEqual([rows[1].startName, rows[1].startAddr, rows[1].endName, rows[1].endAddr, rows[1].miles], ["Co-op", "2 B St", "Home", "1 A St", 13]);
  assert.equal(rows[1].id, "new-id");
  assert.deepEqual(rows[1].attachments, {});
  assert.equal(rows[0].attachments.map.path, "x");
  assert.deepEqual([rows[3].miles, rows[4].miles, rows[4].startName], ["", "", "Tutor"]);
  assert.equal(mileageTotals(rows).totalMiles, 25 + 8);
  assert.equal(splitRoundTrips(rows).length, 5); // idempotent
  const svg = buildMileageSvg({ trips: [{ date: "2026-09-03", startName: "Home", endName: "Co-op", roundTrip: true, miles: 10 }] });
  assert.ok(!/Round/.test(svg));
  assert.equal((svg.match(/>Co-op</g) || []).length, 2);
});

test("miles are whole numbers and totals have no floating-point noise", async () => {
  const { mileageTotals, wholeMiles } = await import("./mileage.js");
  const trips = Array.from({ length: 42 }, () => ({ miles: 42.6 }));
  const { totalMiles, total } = mileageTotals(trips);
  assert.equal(totalMiles, 43 * 42);
  assert.ok(Number.isInteger(totalMiles));
  assert.equal(total, Math.round(43 * 42 * 0.52 * 100) / 100);
  assert.equal(String(total).split(".")[1]?.length <= 2 || !String(total).includes("."), true);
  assert.equal(wholeMiles("12.4 mi"), 12);
  assert.equal(wholeMiles(""), 0);
});

// Builds an .xlsx the way Excel writes it: null is an empty formatted cell.
function workbook(tabs, { date1904 = false } = {}) {
  const enc = new TextEncoder();
  const cell = (ref, v) => v === null ? `<c r="${ref}" s="4"/>`
    : typeof v === "number" ? `<c r="${ref}" s="4"><v>${v}</v></c>`
    : `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
  const files = tabs.map((rows, i) => ({
    name: `xl/worksheets/sheet${i + 1}.xml`,
    data: enc.encode(`<worksheet><sheetData>${Object.entries(rows).map(([r, vals]) => `<row r="${r}">${vals.map((v, c) => cell("ABCDEFGH"[c] + r, v)).join("")}</row>`).join("")}</sheetData></worksheet>`),
  }));
  if (date1904) files.push({ name: "xl/workbook.xml", data: enc.encode(`<workbook><workbookPr date1904="1"/></workbook>`) });
  return Buffer.from(zipStoreLib(files));
}
const HEAD = ["Date of Trip", "Name of Starting Location", "Address of Starting Location", "Name of Ending Location", "Address of Ending Location", "Round Trip?", "Mileage (per GPS)"];
const SEP3 = 46268; // 2026-09-03

test("an empty formatted cell doesn't swallow the cell after it", () => {
  const { trips, studentName, date } = parseMileageWorkbook(workbook([{
    3: ["Student Name", "Ava Hale", null], 4: ["Current Date", SEP3, null], 6: [...HEAD, null],
    7: [SEP3, "Home", "1 Main", "Co-op", "2 Oak", null, 24, null],
    8: [SEP3 + 1, "Home", "1 Main", "Co-op", "2 Oak", null, 12, null],
    9: [null, null, null, null, null, "Total Miles", 36],
  }]));
  assert.deepEqual([studentName, date], ["Ava Hale", "2026-09-03"]);
  assert.deepEqual(trips.map(t => [t.date, t.miles, t.roundTrip]), [["2026-09-03", 24, false], ["2026-09-04", 12, false]]);
});

test("headings are found on any row, tab, and column order", () => {
  const row1 = parseMileageWorkbook(workbook([{ 1: ["Instructions"] }, { 1: HEAD, 2: ["9/3/2026", "Home", "1 Main", "Co-op", "2 Oak", "Yes", 24] }]));
  assert.deepEqual([row1.trips.length, row1.trips[0].date, row1.trips[0].roundTrip, row1.trips[0].miles], [1, "2026-09-03", true, 24]);
  const mixed = parseMileageWorkbook(workbook([{ 2: ["Miles", "To", "Destination address", "From", "Starting address", "Date"], 3: [9, "Co-op", "2 Oak", "Home", "1 Main", SEP3] }])).trips[0];
  assert.deepEqual([mixed.date, mixed.startName, mixed.startAddr, mixed.endName, mixed.endAddr, mixed.miles], ["2026-09-03", "Home", "1 Main", "Co-op", "2 Oak", 9]);
});

test("a backup tab isn't counted twice; repeats on one tab are kept; 1904 dates", () => {
  const rows = { 1: HEAD, 2: [SEP3, "Home", "", "Co-op", "", "", 5], 3: [SEP3, "Home", "", "Co-op", "", "", 5] };
  assert.equal(parseMileageWorkbook(workbook([rows, rows])).trips.length, 2);
  assert.equal(parseMileageWorkbook(workbook([{ 1: HEAD, 2: [SEP3 - 1462, "Home", "", "Co-op", "", "", 5] }], { date1904: true })).trips[0].date, "2026-09-03");
});

test("CSV import, with quoted commas, and file kinds", () => {
  const csv = Buffer.from(`\uFEFFStudent Name,Ava\r\n${HEAD.join(",")}\r\n9/3/2026,Home,"1 Main St, Springdale",Co-op,"2 ""Oak"" Ave",Yes,24.6\r\n`);
  assert.equal(sheetKind(csv), "csv");
  const { studentName, trips } = parseMileageCsv(csv);
  assert.equal(studentName, "Ava");
  assert.deepEqual([trips.length, trips[0].startAddr, trips[0].endAddr, trips[0].miles], [1, "1 Main St, Springdale", '2 "Oak" Ave', 24.6]);
  assert.equal(sheetKind(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0])), "xls");
  assert.equal(sheetKind(workbook([{ 1: ["x"] }])), "xlsx");
  assert.equal(parseMileageCsv(Buffer.from("just some text\nnothing here")).trips.length, 0);
});

test("add all return trips: only simple trips from Home, and safe to run twice", () => {
  let n = 0;
  const t = (date, a, b) => ({ id: `t${n++}`, date, startName: a, startAddr: `${a} st`, endName: b, endAddr: `${b} st`, miles: "5", attachments: { map: { path: "x" } } });
  const trips = [t("d1", "Home", "Co-op"), t("d2", "Home", "Gym"), t("d2", "Gym", "Home"), t("d3", "Home", "A"), t("d3", "A", "B"), t("d3", "B", "Home"), t("d4", "Library", "Gym"), t("d5", "Home", "Co-op"), t("d5", "Home", "Co-op")];
  const { rows, added } = addMissingReturns(trips, () => `n${n++}`);
  assert.equal(added, 3);
  assert.deepEqual([rows[1].startName, rows[1].endName, rows[1].miles, rows[1].attachments], ["Co-op", "Home", "5", {}]);
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length);
  assert.equal(addMissingReturns(rows, () => "z").added, 0);
});

test("each route is looked up once, there and back, and typed miles are left alone", () => {
  const out = { startAddr: "1 Main St", endAddr: "2 Oak", miles: "" };
  const back = { startAddr: "2 Oak ", endAddr: "1 main st", miles: "" };
  assert.equal(routesMissingMiles([...Array(86).fill(out), ...Array(86).fill(back)]).size, 1);
  assert.equal(routesMissingMiles([{ ...out, miles: "7" }, { ...out, endAddr: "" }]).size, 0);
});
