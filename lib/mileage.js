// Arkansas EFA travel/mileage reimbursement. The state's rate is $0.52/mile.
// Families must submit a travel log; the state's Excel template breaks
// ClassWallet's uploader ("OcrReceiptItem ... imageType undefined"), so
// ClearClaim renders the same log as a clean JPEG image that uploads fine.
export const MILEAGE_RATE = 0.52;

// Miles are whole numbers everywhere (Google's distance and adding decimals
// produced totals like 1789.1999999999987, which the EFA office asked us to
// drop). Rounded to the nearest whole mile.
export const wholeMiles = (v) => {
  const n = Number(String(v ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? Math.round(n) : 0;
};

// ClassWallet's AI misreads a "Round Trip? Yes" column (it invents its own
// mileage). So ClearClaim never puts a round-trip flag on the sheet: every
// round trip becomes two one-way rows, the return leg with start and end
// swapped. A legacy row's miles are the round-trip total, so they split in
// half in whole miles (the second leg takes the odd mile so the total holds).
// Safe to run more than once: rows it returns are all one-way.
export function splitRoundTrips(trips, newId) {
  const out = [];
  for (const t of trips || []) {
    if (!t || !t.roundTrip) { if (t) out.push(t); continue; }
    const raw = String(t.miles ?? "").trim();
    const has = raw !== "" && Number.isFinite(Number(raw.replace(/[^0-9.]/g, "")));
    const total = wholeMiles(raw);
    const half = has ? Math.floor(total / 2) : "";
    const rest = has ? total - half : "";
    const asStr = typeof t.miles === "string";
    const fmt = (n) => (n === "" ? "" : asStr ? String(n) : n);
    out.push({ ...t, roundTrip: false, miles: fmt(half) });
    out.push({
      ...t,
      ...(newId ? { id: newId() } : {}),
      roundTrip: false,
      startName: t.endName, startAddr: t.endAddr,
      endName: t.startName, endAddr: t.startAddr,
      miles: fmt(rest),
      attachments: {},
    });
  }
  return out;
}

const norm = (v) => String(v ?? "").trim().toLowerCase().replace(/[\s,.]+/g, " ");
const startKey = (t) => norm(t.startAddr) || norm(t.startName);
const endKey = (t) => norm(t.endAddr) || norm(t.endName);

// Adds the drive home under every simple "Home to somewhere" trip that doesn't
// have one. Left alone: trips that don't start at Home, and trips where another
// row on the same date already leaves from that destination (a return that's
// already there, or a multi-stop day). Safe to run twice.
export function addMissingReturns(trips, newId) {
  const isHome = (v) => /^(home|house|my house|our house|residence)$/.test(norm(v));
  const left = new Map(); // date|place -> rows leaving that place that day
  const key = (t, place) => `${t.date || ""}|${place}`;
  for (const t of trips) if (startKey(t)) left.set(key(t, startKey(t)), (left.get(key(t, startKey(t))) || 0) + 1);
  const rows = [];
  let added = 0;
  for (const t of trips) {
    rows.push(t);
    const from = startKey(t), to = endKey(t);
    if (!isHome(t.startName) || !to || from === to || isHome(t.endName)) continue;
    const n = left.get(key(t, to)) || 0;
    if (n > 0) { left.set(key(t, to), n - 1); continue; } // that departure covers this trip
    rows.push({
      ...t, id: newId(), roundTrip: false,
      startName: t.endName, startAddr: t.endAddr, endName: t.startName, endAddr: t.startAddr,
      attachments: {},
    });
    added++;
  }
  return { rows, added };
}

// Groups the rows that still need miles by route, so each route is looked up
// once. There and back count as one route, the same as the Round trip button.
export const routeKey = (t) => [norm(t.startAddr), norm(t.endAddr)].sort().join("|");
export function routesMissingMiles(trips) {
  const routes = new Map();
  for (const t of trips || []) {
    if (String(t.miles ?? "").trim() || !norm(t.startAddr) || !norm(t.endAddr)) continue;
    if (!routes.has(routeKey(t))) routes.set(routeKey(t), { start: t.startAddr.trim(), end: t.endAddr.trim() });
  }
  return routes;
}

export function mileageTotals(trips, rate = MILEAGE_RATE) {
  const totalMiles = (trips || []).reduce((s, t) => s + wholeMiles(t.miles), 0);
  return { totalMiles, total: Math.round(totalMiles * rate * 100) / 100 };
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (s, n) => { s = String(s ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const money = (n) => `$${(Number(n) || 0).toFixed(2)}`;

// Columns mirror the state's "Travel Reimbursement Request Form".
const COLS = [
  { key: "date", label: ["Date of Trip"], w: 150, max: 16, align: "middle" },
  { key: "startName", label: ["Name of", "Starting Location"], w: 185, max: 24 },
  { key: "startAddr", label: ["Address of", "Starting Location"], w: 350, max: 46 },
  { key: "endName", label: ["Name of", "Ending Location"], w: 185, max: 24 },
  { key: "endAddr", label: ["Address of", "Ending Location"], w: 350, max: 46 },
  { key: "miles", label: ["Mileage", "(per GPS)"], w: 232, max: 10, align: "end" },
];

// Build the mileage log as an SVG string (pure — safe anywhere). A client helper
// rasterizes it to a JPEG for upload.
export function buildMileageSvg(data, rate = MILEAGE_RATE) {
  const trips = splitRoundTrips(data?.trips).filter(t => t && (t.date || t.miles));
  const { totalMiles, total } = mileageTotals(trips, rate);
  const W = 1500, M = 24, TW = W - M * 2;
  const xs = []; let x = M; for (const c of COLS) { xs.push(x); x += c.w; }
  const tipX = (i) => xs[i] + 10;

  const parts = [];
  const push = (s) => parts.push(s);
  const text = (xx, yy, str, { size = 15, weight = "normal", fill = "#1f2530", anchor = "start" } = {}) =>
    push(`<text x="${xx}" y="${yy}" font-family="Arial, Helvetica, sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(str)}</text>`);
  const rect = (xx, yy, w, h, fill, stroke) =>
    push(`<rect x="${xx}" y="${yy}" width="${w}" height="${h}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="1"` : ""}/>`);

  // Title + student box
  text(W / 2, 46, "Travel Reimbursement Request Form", { size: 30, weight: "bold", fill: "#16324e", anchor: "middle" });
  const sbY = 76, sbRowH = 30, sbLabelW = 150, sbValW = 280;
  const sbRows = [["Student Name", data?.studentName || ""], ["Current Date", data?.date || ""]];
  sbRows.forEach((r, i) => {
    const y = sbY + i * sbRowH;
    rect(M, y, sbLabelW, sbRowH, "#16324e", "#16324e");
    rect(M + sbLabelW, y, sbValW, sbRowH, "#fff", "#16324e");
    text(M + 8, y + 20, r[0], { size: 13, weight: "bold", fill: "#fff" });
    text(M + sbLabelW + 8, y + 20, clip(r[1], 34), { size: 14 });
  });

  // Header
  const headY = sbY + sbRowH * 2 + 16, headH = 52;
  rect(M, headY, TW, headH, "#2f6b4e", "#2f6b4e");
  COLS.forEach((c, i) => {
    const cx = c.align === "middle" ? xs[i] + c.w / 2 : c.align === "end" ? xs[i] + c.w - 10 : tipX(i);
    const anchor = c.align === "middle" ? "middle" : c.align === "end" ? "end" : "start";
    c.label.forEach((ln, li) => text(cx, headY + (c.label.length === 2 ? 22 + li * 18 : 31), ln, { size: 13.5, weight: "bold", fill: "#fff", anchor }));
  });
  // column separators in header
  xs.slice(1).forEach(sx => push(`<line x1="${sx}" y1="${headY}" x2="${sx}" y2="${headY + headH}" stroke="#ffffff55" stroke-width="1"/>`));

  // Rows
  const rowH = 42;
  const bodyRows = Math.max(trips.length, 3); // a few blank rows look like the form
  let y = headY + headH;
  for (let r = 0; r < bodyRows; r++) {
    const t = trips[r];
    rect(M, y, TW, rowH, r % 2 ? "#f7f7f4" : "#ffffff", "#d9d9d9");
    if (t) {
      COLS.forEach((c, i) => {
        let v = t[c.key];
        if (c.key === "miles") v = (t.miles === 0 || t.miles) ? String(wholeMiles(t.miles)) : "";
        const str = clip(v, c.max);
        const cx = c.align === "middle" ? xs[i] + c.w / 2 : c.align === "end" ? xs[i] + c.w - 10 : tipX(i);
        const anchor = c.align === "middle" ? "middle" : c.align === "end" ? "end" : "start";
        text(cx, y + 27, str, { size: 14.5, anchor });
      });
    }
    y += rowH;
  }
  // vertical grid lines over the body
  xs.slice(1).forEach(sx => push(`<line x1="${sx}" y1="${headY + headH}" x2="${sx}" y2="${y}" stroke="#d9d9d9" stroke-width="1"/>`));
  push(`<line x1="${M}" y1="${headY + headH}" x2="${M}" y2="${y}" stroke="#d9d9d9" stroke-width="1"/>`);
  push(`<line x1="${W - M}" y1="${headY + headH}" x2="${W - M}" y2="${y}" stroke="#d9d9d9" stroke-width="1"/>`);

  // Totals
  const milesRight = W - M - 10, labelRight = xs[COLS.length - 1] - 14;
  text(labelRight, y + 28, "Total Miles", { size: 15, weight: "bold", anchor: "end" });
  text(milesRight, y + 28, String(totalMiles), { size: 15, weight: "bold", anchor: "end" });
  text(labelRight, y + 54, `Reimbursement Total (${money(rate)} per mile)`, { size: 15, weight: "bold", anchor: "end" });
  text(milesRight, y + 54, money(total), { size: 16, weight: "bold", fill: "#16324e", anchor: "end" });

  // Reminders
  let ry = y + 90;
  text(M, ry, "Travel Reimbursement Reminders:", { size: 14, weight: "bold", fill: "#16324e" });
  const reminders = [
    "1. Acceptable entries for \"Name of Starting Location\" and \"Name of Ending Location\" are \"Home\" or names of participating EFA service providers.",
    "2. Only trips where the child is present can be requested. If dropping a child off, the return trip without the child is not eligible.",
    "3. You can only be reimbursed once per trip, even if multiple kids are in the car.",
    "4. Travel reimbursement is limited to 25% of annual disbursement per year.",
  ];
  reminders.forEach((rm, i) => text(M, ry + 24 + i * 22, rm, { size: 12.5, fill: "#45506a" }));
  const H = ry + 24 + reminders.length * 22 + 20;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/>${parts.join("")}</svg>`;
}
