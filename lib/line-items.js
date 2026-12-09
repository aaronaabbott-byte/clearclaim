// Itemized line items for a claim: one "order" per receipt, each with item rows.
//   [{ label, date, items: [{ name, qty, price }], tax, shipping, discount }]
// Pure helpers so the builder, the packet and tests share the same math.

const num = (v) => {
  const n = parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n) => Math.round(n * 100) / 100;

export const emptyItem = () => ({ name: "", qty: 1, price: "" });
export const emptyOrder = (n = 1) => ({ label: `Order ${n}`, date: "", items: [emptyItem()], tax: "", shipping: "", discount: "" });

export function lineTotal(it) {
  return round2((num(it.qty) || 1) * num(it.price));
}

// Drop blank rows and orders with no named items; coerce numbers.
export function cleanOrders(orders) {
  return (Array.isArray(orders) ? orders : [])
    .map((o, i) => ({
      label: String(o?.label || `Order ${i + 1}`).slice(0, 80),
      date: String(o?.date || "").slice(0, 20),
      items: (Array.isArray(o?.items) ? o.items : [])
        .filter(it => String(it?.name || "").trim())
        .map(it => ({ name: String(it.name).trim().slice(0, 200), qty: num(it.qty) || 1, price: round2(num(it.price)) })),
      tax: round2(num(o?.tax)), shipping: round2(num(o?.shipping)), discount: round2(Math.abs(num(o?.discount))),
    }))
    .filter(o => o.items.length);
}

export function orderTotals(o) {
  const subtotal = round2((o.items || []).reduce((s, it) => s + lineTotal(it), 0));
  const total = round2(subtotal + num(o.tax) + num(o.shipping) - Math.abs(num(o.discount)));
  return { subtotal, total };
}

export function summarize(orders) {
  const clean = cleanOrders(orders);
  const itemCount = clean.reduce((s, o) => s + o.items.length, 0);
  const total = round2(clean.reduce((s, o) => s + orderTotals(o).total, 0));
  return { orders: clean, itemCount, total };
}

// Turn the AI's JSON for one receipt into an order (defensive: model output).
export function orderFromScan(scan, label) {
  const items = (Array.isArray(scan?.items) ? scan.items : [])
    .map(it => ({ name: String(it?.name || "").trim().slice(0, 200), qty: num(it?.qty) || 1, price: round2(num(it?.price)) }))
    .filter(it => it.name);
  return {
    label: String(scan?.order_label || label || "Order").slice(0, 80),
    date: /^\d{4}-\d{2}-\d{2}$/.test(scan?.date || "") ? scan.date : "",
    items: items.length ? items : [emptyItem()],
    tax: scan?.tax ? round2(num(scan.tax)) : "",
    shipping: scan?.shipping ? round2(num(scan.shipping)) : "",
    discount: scan?.discount ? round2(Math.abs(num(scan.discount))) : "",
  };
}
