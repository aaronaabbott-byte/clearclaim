// Reads the state's Travel Reimbursement Request Form workbook (.xlsx).
// Layout (confirmed from the state template):
//   B3 = Student Name, B4 = Current Date, row 6 = header, rows 7+ = trips
//   A = Date of Trip, B = Name of Starting Location, C = Address of Starting Location,
//   D = Name of Ending Location, E = Address of Ending Location,
//   F = Round Trip?, G = Mileage (per GPS).
import { readFirstSheet } from "./xlsx-lite.js";

const truthy = (v) => /^(y|yes|true|x|1|✓)/i.test(String(v).trim());

export function parseMileageWorkbook(buf) {
  // Column A (trip dates) and B4 (current date) hold Excel date serials; tell
  // the reader to convert those positions to YYYY-MM-DD.
  const cells = readFirstSheet(buf, { dateCols: ["A"], dateCells: ["B4"] });
  const cell = (addr) => {
    const v = cells[addr];
    return v == null ? "" : String(v).trim();
  };

  const studentName = cell("B3");
  const date = cell("B4");

  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));
  // Scan the whole trip area rather than stopping at the first blank row, and
  // keep only rows that look like a real trip — so stray zeros, gaps, or a
  // lone leftover value don't become junk rows. Stop after a long blank run.
  const trips = [];
  let blankRun = 0;
  for (let r = 7; r <= 500; r++) {
    const d = cell(`A${r}`);
    const startName = cell(`B${r}`);
    const endName = cell(`D${r}`);
    const miles = Number(String(cell(`G${r}`)).replace(/[^0-9.]/g, "")) || 0;
    const real = (isDate(d) || startName || endName) && (miles > 0 || startName || endName);
    if (!real) { if (++blankRun >= 15) break; continue; }
    blankRun = 0;
    trips.push({
      date: isDate(d) ? d : "",
      startName,
      startAddr: cell(`C${r}`),
      endName,
      endAddr: cell(`E${r}`),
      roundTrip: truthy(cell(`F${r}`)),
      miles,
    });
  }

  return { studentName, date, trips };
}
