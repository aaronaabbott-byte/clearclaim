"use client";
// Editable line items, one card per receipt/order. Printed on page 1 of the
// packet as the Itemized Purchase Summary so ClassWallet reads every item.
import { emptyItem, emptyOrder, lineTotal, orderTotals, summarize } from "@/lib/line-items";

const money = (n) => `$${(Number(n) || 0).toFixed(2)}`;
const cell = { padding: "6px 8px", fontSize: 14 };

export default function LineItems({ orders, setOrders, onReadAll, readBusy, readMsg, amount, splitOn }) {
  const { itemCount, total } = summarize(orders);
  const update = (oi, patch) => setOrders(orders.map((o, i) => i === oi ? { ...o, ...patch } : o));
  const updateItem = (oi, ii, patch) => update(oi, { items: orders[oi].items.map((it, j) => j === ii ? { ...it, ...patch } : it) });
  const removeItem = (oi, ii) => {
    const items = orders[oi].items.filter((_, j) => j !== ii);
    if (items.length) update(oi, { items }); else setOrders(orders.filter((_, i) => i !== oi));
  };
  const mismatch = !splitOn && itemCount > 0 && +amount > 0 && Math.abs(+amount - total) > 0.009;

  return (
    <div style={{ marginTop: 14, border: "1px solid var(--line)", borderRadius: 12, padding: "12px 14px" }}>
      <div className="sans" style={{ fontWeight: 700, fontSize: 13, color: "var(--navy)" }}>Line items (recommended)</div>
      <p className="finenote" style={{ marginTop: 2, marginBottom: 10 }}>
        Every item and price goes on page 1 of your packet, so ClassWallet picks up items from <b>all</b> your receipts, not just the first one.
        Put each invoice in the Receipt slot above, then read them all at once or type the items in.
      </p>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <button type="button" className="sans" style={{ fontSize: 13 }} onClick={onReadAll} disabled={readBusy}>
          {readBusy ? "Reading receipts…" : "✨ Read items from all receipts"}
        </button>
        <button type="button" className="sans" style={{ fontSize: 13 }} onClick={() => setOrders([...orders, emptyOrder(orders.length + 1)])}>
          + Add receipt by hand
        </button>
      </div>
      {readMsg && <p className="finenote" style={{ marginTop: 0, marginBottom: 10 }}>{readMsg}</p>}

      {orders.map((o, oi) => {
        const t = orderTotals({ ...o, items: o.items.filter(it => String(it.name || "").trim()) });
        return (
          <div key={oi} className="sans" style={{ border: "1px solid var(--line)", borderRadius: 8, padding: 10, marginBottom: 10 }}>
            <div style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
              <input aria-label="Receipt label" value={o.label} onChange={e => update(oi, { label: e.target.value })} placeholder="e.g. Amazon order 113-…" style={{ flex: "2 1 200px" }} />
              <input aria-label="Order date" type="date" value={o.date || ""} onChange={e => update(oi, { date: e.target.value })} style={{ flex: "1 1 140px" }} />
              <button type="button" className="sans" style={{ fontSize: 12, color: "var(--red)", borderColor: "#e3b7b3" }} onClick={() => setOrders(orders.filter((_, i) => i !== oi))}>Remove receipt</button>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr className="muted sans" style={{ fontSize: 12, textAlign: "left" }}>
                  <th style={cell}>Item</th><th style={{ ...cell, width: 64 }}>Qty</th><th style={{ ...cell, width: 96 }}>Unit price</th><th style={{ ...cell, width: 84, textAlign: "right" }}>Total</th><th style={{ width: 32 }} />
                </tr></thead>
                <tbody>
                  {o.items.map((it, ii) => (
                    <tr key={ii}>
                      <td style={cell}><input aria-label="Item" value={it.name} onChange={e => updateItem(oi, ii, { name: e.target.value })} placeholder="Item name" style={{ width: "100%" }} /></td>
                      <td style={cell}><input aria-label="Quantity" inputMode="numeric" value={it.qty} onChange={e => updateItem(oi, ii, { qty: e.target.value })} style={{ width: "100%" }} /></td>
                      <td style={cell}><input aria-label="Unit price" inputMode="decimal" value={it.price} onChange={e => updateItem(oi, ii, { price: e.target.value })} placeholder="0.00" style={{ width: "100%" }} /></td>
                      <td style={{ ...cell, textAlign: "right" }}>{money(lineTotal(it))}</td>
                      <td><button type="button" aria-label="Remove item" style={{ color: "var(--red)", borderColor: "#e3b7b3", padding: "1px 7px", fontSize: 12 }} onClick={() => removeItem(oi, ii)}>×</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 8 }}>
              <button type="button" className="sans" style={{ fontSize: 13 }} onClick={() => update(oi, { items: [...o.items, emptyItem()] })}>+ Add item</button>
              <input aria-label="Tax" inputMode="decimal" value={o.tax} onChange={e => update(oi, { tax: e.target.value })} placeholder="Tax" style={{ width: 90 }} />
              <input aria-label="Shipping" inputMode="decimal" value={o.shipping} onChange={e => update(oi, { shipping: e.target.value })} placeholder="Shipping" style={{ width: 90 }} />
              <input aria-label="Discount" inputMode="decimal" value={o.discount} onChange={e => update(oi, { discount: e.target.value })} placeholder="Discount" style={{ width: 90 }} />
              <span style={{ marginLeft: "auto", fontWeight: 600 }}>Receipt total {money(t.total)}</span>
            </div>
          </div>
        );
      })}

      {itemCount > 0 && (
        <div className="sans" style={{ fontWeight: 700, fontSize: 14, color: "var(--navy)" }}>
          {itemCount} item{itemCount === 1 ? "" : "s"} · all receipts {money(total)}
          {mismatch && <div className="finenote" style={{ fontWeight: 400, marginTop: 4 }}>
            Heads up: your line items add up to {money(total)}, but the claim amount is {money(amount)}. Double-check before you submit.
          </div>}
        </div>
      )}
    </div>
  );
}
