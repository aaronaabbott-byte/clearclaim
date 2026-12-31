// Experimental receipt-style mileage summary. Portrait, receipt cues, no noise
// and no file-size padding. Used as an alternative if a parent wants ClassWallet
// to try reading the document. The map-first manual-entry path is the main one.
import { MILEAGE_RATE, mileageTotals, splitRoundTrips } from "./mileage.js";

export const RECEIPT_W = 1700;
export const RECEIPT_H = 2200;

const money = (n) => `$${(Number(n) || 0).toFixed(2)}`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function tripDates(trips) {
  return (trips || []).map(t => String(t?.date || "").trim()).filter(Boolean).sort();
}

export function receiptDateRange(trips, fallbackDate) {
  const dates = tripDates(trips);
  if (!dates.length) return fallbackDate || "";
  if (dates[0] === dates[dates.length - 1]) return dates[0];
  return `${dates[0]} to ${dates[dates.length - 1]}`;
}

export function receiptFields(data, rate = MILEAGE_RATE) {
  const trips = splitRoundTrips(data?.trips).filter(t => t && (t.date || t.miles || t.startName || t.endName));
  const { totalMiles, total } = mileageTotals(trips, rate);
  return {
    heading: "RECEIPT: Travel Reimbursement",
    vendor: "Mileage",
    studentName: data?.studentName || "",
    parentName: data?.parentName || "",
    requestDate: data?.date || "",
    dateRange: receiptDateRange(trips, data?.date),
    totalMiles,
    rate,
    lineItem: `${totalMiles} miles @ ${money(rate)}/mile`,
    subtotal: total,
    total,
  };
}

export function buildReceiptSvg(data, rate = MILEAGE_RATE) {
  const f = receiptFields(data, rate);
  const W = RECEIPT_W, H = RECEIPT_H;
  const lines = [];
  const text = (x, y, str, { size = 42, weight = "normal", anchor = "start", fill = "#1a1a1a" } = {}) => {
    lines.push(`<text x="${x}" y="${y}" font-family="Arial, Helvetica, sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(str)}</text>`);
  };
  const rule = (y) => lines.push(`<line x1="140" y1="${y}" x2="${W - 140}" y2="${y}" stroke="#222" stroke-width="3"/>`);

  lines.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  lines.push(`<rect x="80" y="80" width="${W - 160}" height="${H - 160}" fill="none" stroke="#222" stroke-width="4"/>`);

  text(W / 2, 200, f.heading, { size: 64, weight: "bold", anchor: "middle" });
  text(W / 2, 270, f.vendor, { size: 40, anchor: "middle", fill: "#333" });
  rule(310);

  let y = 390;
  const row = (label, value) => {
    text(160, y, label, { size: 40, fill: "#444" });
    text(W - 160, y, value, { size: 40, weight: "bold", anchor: "end" });
    y += 78;
  };
  if (f.parentName) row("Parent", f.parentName);
  row("Student", f.studentName || "");
  row("Date", f.dateRange || f.requestDate || "");
  if (f.requestDate && f.dateRange && f.requestDate !== f.dateRange) row("Request date", f.requestDate);

  y += 20;
  rule(y);
  y += 80;
  text(160, y, "Item", { size: 36, weight: "bold" });
  text(W - 160, y, "Amount", { size: 36, weight: "bold", anchor: "end" });
  y += 70;
  text(160, y, f.lineItem, { size: 44, weight: "bold" });
  text(W - 160, y, money(f.subtotal), { size: 44, weight: "bold", anchor: "end" });

  y += 90;
  rule(y);
  y += 90;
  text(160, y, "Subtotal", { size: 44 });
  text(W - 160, y, money(f.subtotal), { size: 44, weight: "bold", anchor: "end" });
  y += 90;
  text(160, y, "Total", { size: 56, weight: "bold" });
  text(W - 160, y, money(f.total), { size: 56, weight: "bold", anchor: "end" });

  y += 140;
  text(W / 2, y, "Arkansas EFA travel reimbursement", { size: 32, anchor: "middle", fill: "#444" });
  text(W / 2, y + 56, `${f.totalMiles} miles at ${money(f.rate)} per mile`, { size: 32, anchor: "middle", fill: "#444" });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${lines.join("")}</svg>`;
}
