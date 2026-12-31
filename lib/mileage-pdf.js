// Builds the Travel Reimbursement Request Form as a VECTOR PDF with jsPDF.
// Why vector (real text), not an image: ClassWallet's OCR rejects PDF 1.5+ files
// (the "imageType: undefined" error — its parser can't read the object/xref
// streams those versions use) but accepts older ones. jsPDF emits PDF 1.3 with a
// classic xref table and no object streams, which we confirmed ClassWallet
// accepts (a 1.4 build of this same form uploaded cleanly; the state's Excel/
// Word 1.7 exports did not). Runs entirely in the browser — no server, no extra
// dependency (jsPDF is already bundled for claim packets).
import { jsPDF } from "jspdf";
import { MILEAGE_RATE, mileageTotals, splitRoundTrips, wholeMiles } from "@/lib/mileage";
import { supportingPages } from "@/lib/packet";
import cw from "@/lib/classwallet.json";

const NAVY = [22, 50, 78], GREEN = [47, 107, 78], GRID = [201, 201, 201], ZEBRA = [247, 247, 244];

export function buildMileagePdf(data, rate = MILEAGE_RATE) {
  const trips = splitRoundTrips(data?.trips).filter(t => t && (t.date || t.miles || t.startName || t.endName));
  const { totalMiles, total } = mileageTotals(trips, rate);
  const doc = new jsPDF({ unit: "pt", format: "letter", orientation: "portrait" });
  const M = 40, W = 612, CW = W - 2 * M;
  let y = 56;

  doc.setFont("helvetica", "bold"); doc.setTextColor(...NAVY); doc.setFontSize(18);
  doc.text("Travel Reimbursement Request Form", W / 2, y, { align: "center" }); y += 20;

  const labW = 110, valW = 240, rH = 22;
  [["Student Name", data?.studentName || ""], ["Current Date", data?.date || ""]].forEach((r, i) => {
    const ry = y + i * rH;
    doc.setFillColor(...NAVY); doc.rect(M, ry, labW, rH, "F");
    doc.setDrawColor(...NAVY); doc.rect(M + labW, ry, valW, rH);
    doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(255, 255, 255);
    doc.text(r[0], M + 6, ry + 14);
    doc.setFont("helvetica", "normal"); doc.setTextColor(30, 30, 30);
    doc.text(String(r[1] || "").slice(0, 44), M + labW + 6, ry + 14);
  });
  y += 2 * rH + 16;

  const cols = [
    ["Date of Trip", 70], ["Name of Starting Location", 80], ["Address of Starting Location", 124],
    ["Name of Ending Location", 80], ["Address of Ending Location", 124], ["Mileage (per GPS)", 54],
  ];
  const xs = []; { let x = M; cols.forEach(c => { xs.push(x); x += c[1]; }); }

  const headH = 30;
  doc.setFillColor(...GREEN); doc.rect(M, y, CW, headH, "F");
  doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.setTextColor(255, 255, 255);
  cols.forEach((c, i) => doc.text(doc.splitTextToSize(c[0], c[1] - 6), xs[i] + 3, y + 11));

  let ry = y + headH;
  doc.setFont("helvetica", "normal"); doc.setTextColor(30, 30, 30); doc.setFontSize(7.5);
  const pageBottom = 792 - 40;
  const drawRow = (vals, zebra) => {
    const cl = vals.map((v, i) => doc.splitTextToSize(String(v || ""), cols[i][1] - 6));
    const h = Math.max(22, Math.max(1, ...cl.map(l => l.length)) * 9 + 8);
    if (ry + h > pageBottom) { doc.addPage(); ry = 48; }
    if (zebra) { doc.setFillColor(...ZEBRA); doc.rect(M, ry, CW, h, "F"); }
    doc.setDrawColor(...GRID);
    cols.forEach((c, i) => { doc.rect(xs[i], ry, c[1], h); doc.text(cl[i], xs[i] + 3, ry + 11); });
    ry += h;
  };
  trips.forEach((t, i) => drawRow(
    [t.date, t.startName, t.startAddr, t.endName, t.endAddr, (t.miles || t.miles === 0) ? String(wholeMiles(t.miles)) : ""],
    i % 2 === 1));
  const blanks = Math.max(0, 3 - 0);
  for (let i = 0; i < blanks; i++) drawRow(["", "", "", "", "", ""], (trips.length + i) % 2 === 1);

  ry += 20;
  doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(30, 30, 30);
  doc.text("Total Miles", xs[cols.length - 1] - 10, ry, { align: "right" });
  doc.text(String(totalMiles), M + CW, ry, { align: "right" }); ry += 18;
  doc.text(`Reimbursement Total ($${rate.toFixed(2)} per mile)`, xs[cols.length - 1] - 10, ry, { align: "right" });
  doc.setTextColor(...NAVY); doc.text(`$${total.toFixed(2)}`, M + CW, ry, { align: "right" }); ry += 28;

  doc.setTextColor(...NAVY); doc.setFontSize(9); doc.setFont("helvetica", "bold");
  doc.text("Travel Reimbursement Reminders:", M, ry); ry += 14;
  doc.setFont("helvetica", "normal"); doc.setTextColor(69, 80, 106); doc.setFontSize(8);
  [
    "1. Acceptable entries for the starting and ending location names are \"Home\" or participating EFA service providers.",
    "2. Only trips where the child is present can be requested. A return trip without the child is not eligible.",
    "3. You can only be reimbursed once per trip, even if multiple kids are in the car.",
    "4. Travel reimbursement is limited to 25% of annual disbursement per year.",
  ].forEach(line => { const l = doc.splitTextToSize(line, CW); doc.text(l, M, ry); ry += l.length * 10 + 2; });

  return doc;
}

// The page ClassWallet scans. ClassWallet's AI tries to work out mileage on its
// own from the full sheet and gets it wrong, but it reads this plain one-page
// summary correctly (Ann tested it, and the EFA office said it's fine). The
// family uploads THIS as the receipt, and the mileage sheet plus the
// supporting-docs file as extra documents. Kept deliberately plain: four
// labeled lines, nothing else for the AI to misread.
//
// Drawn as a tightly cropped, landscape image with large text, matching the
// summary Ann made in Photoshop that ClassWallet accepts every time (829x531,
// four lines). Full letter-size pages of the same four lines, mostly blank,
// failed at ClassWallet's submit step with "OcrReceiptItem validation failed:
// ocrOutput.imageType: 'undefined'" whether PDF or JPEG, and re-saving our
// full-page JPEG in Photoshop still failed, so the page shape (not file
// settings) is what matters. Drawn at 2x Ann's size. Browser only.
const COVER_W = 1658, COVER_H = 1062;
function drawCover(data, rate) {
  const trips = splitRoundTrips(data?.trips).filter(t => t && (t.date || t.miles || t.startName || t.endName));
  const { totalMiles, total } = mileageTotals(trips, rate);
  const rows = [
    ["Student", data?.studentName || ""],
    ["Miles traveled", String(totalMiles)],
    ["Reimbursement per mile", rate.toFixed(2)],
    ["Total reimbursement", `$${total.toFixed(2)}`],
  ];
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d");
  const x = 110, size = 84, gap = 230;
  // Widen the canvas for a long student name so nothing is cut off.
  ctx.font = `bold ${size}px Arial, Helvetica, sans-serif`;
  let need = 0;
  for (const [label, value] of rows) {
    ctx.font = `${size}px Arial, Helvetica, sans-serif`;
    const lw = ctx.measureText(label + " ").width;
    ctx.font = `bold ${size}px Arial, Helvetica, sans-serif`;
    need = Math.max(need, x + lw + ctx.measureText(String(value)).width + 110);
  }
  c.width = Math.max(COVER_W, Math.ceil(need)); c.height = COVER_H;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#2b2b2b"; ctx.textBaseline = "alphabetic";
  let y = 120;
  for (const [label, value] of rows) {
    ctx.font = `${size}px Arial, Helvetica, sans-serif`;
    ctx.fillText(label, x, y);
    const w = ctx.measureText(label + " ").width;
    ctx.font = `bold ${size}px Arial, Helvetica, sans-serif`;
    ctx.fillText(String(value), x + w, y);
    y += gap;
  }
  return c;
}

// Returns { url, w, h }: a JPEG data: URL of the summary. The browser draws it;
// the server re-encodes it (grayscale, progressive, 72 ppi, 2-4 MB) because
// ClassWallet can't read files under 2 MB. No silent fallback to the small
// browser JPEG: that file would fail at ClassWallet, so an error is better.
export async function buildMileageCoverJpeg(data, rate = MILEAGE_RATE) {
  const c = drawCover(data, rate);
  const res = await fetch("/api/summary-image", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ png: c.toDataURL("image/png") }),
  });
  if (!res.ok || !(res.headers.get("content-type") || "").includes("image/jpeg")) {
    throw new Error("Couldn't build the summary page. Check your connection and try again.");
  }
  const blob = await res.blob();
  const url = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(blob); });
  return { url, w: c.width, h: c.height };
}

// The same summary as a PDF whose page is the size of the image (no blank
// letter-size page around it), holding that same Photoshop-style JPEG.
export async function buildMileageCoverPdf(data, rate = MILEAGE_RATE) {
  const { url, w: pw, h: ph } = await buildMileageCoverJpeg(data, rate);
  const w = pw / 2, h = ph / 2; // points
  const doc = new jsPDF({ unit: "pt", format: [w, h], orientation: w > h ? "landscape" : "portrait" });
  doc.addImage(url, "JPEG", 0, 0, w, h);
  doc.setProperties({ title: `Mileage summary${data?.studentName ? ` - ${data.studentName}` : ""}` });
  return doc;
}

// Experimental receipt-style page as a single-page PDF the size of the image.
export function buildAltReceiptPdf(jpegDataUrl, wPx, hPx, data) {
  const w = wPx / 2, h = hPx / 2;
  const doc = new jsPDF({ unit: "pt", format: [w, h], orientation: "portrait" });
  doc.addImage(jpegDataUrl, "JPEG", 0, 0, w, h);
  doc.setProperties({ title: `Travel reimbursement receipt${data?.studentName ? ` - ${data.studentName}` : ""}` });
  return doc;
}

// Builds the SECONDARY file(s): all the per-trip supporting docs (route maps,
// attendance/enrollment, receipts) flattened to image pages, each captioned with
// which trip and which kind it is. `items` = [{ kind, name, blob }] where kind is
// already the caption (e.g. "Trip 2 — Route map"). Split into multiple PDFs of at
// most maxPages each, because ClassWallet rejects oversized PDFs. Returns an array
// of jsPDF docs. Reuses supportingPages so phone HEIC photos and PDFs flatten the
// same way they do for claim packets.
export async function buildSupportingPdfs(items, { studentName = "", maxPages } = {}) {
  const limit = Math.max(1, maxPages || cw.maxPagesPerFile || 5);
  const pages = await supportingPages(items || []);
  if (!pages.length) return [];

  const chunks = [];
  for (let i = 0; i < pages.length; i += limit) chunks.push(pages.slice(i, i + limit));
  const total = chunks.length;

  return chunks.map((ch, ci) => {
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 40;
    ch.forEach((pg, idx) => {
      if (idx > 0) doc.addPage();
      doc.setFillColor(...NAVY); doc.rect(0, 0, W, 34, "F");
      doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(10.5);
      doc.text(pg.label || "Supporting document", M, 22);
      if (studentName) {
        doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(214, 224, 240);
        doc.text(`Mileage support — ${studentName}`, W - M, 22, { align: "right" });
      }
      if (pg.error) {
        doc.setTextColor(154, 43, 37); doc.setFontSize(11);
        doc.text("Could not embed this file — attach it separately.", M, 70);
        return;
      }
      const availW = W - M * 2, availH = H - 34 - M;
      let dw = availW, dh = availH;
      if (pg.w && pg.h) { const s = Math.min(availW / pg.w, availH / pg.h); dw = pg.w * s; dh = pg.h * s; }
      try { doc.addImage(pg.dataUrl, "JPEG", (W - dw) / 2, 48, dw, dh); }
      catch { doc.setTextColor(154, 43, 37); doc.setFontSize(11); doc.text("Could not embed this page.", M, 70); }
    });
    // footer
    const pc = doc.internal.getNumberOfPages();
    for (let p = 1; p <= pc; p++) {
      doc.setPage(p);
      doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(113, 118, 127);
      doc.text(total > 1 ? `ClearClaim · mileage support · file ${ci + 1} of ${total}` : "ClearClaim · mileage supporting documents", M, H - 20);
    }
    return doc;
  });
}
