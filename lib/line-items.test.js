import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanOrders, orderTotals, summarize, orderFromScan, lineTotal } from "./line-items.js";

test("totals include tax, shipping and discount", () => {
  const o = { items: [{ name: "A", qty: 2, price: "7.49" }, { name: "B", qty: 1, price: 39.95 }], tax: "4.36", shipping: 0, discount: "5" };
  assert.deepEqual(orderTotals(o), { subtotal: 54.93, total: 54.29 });
  assert.equal(lineTotal({ qty: "", price: "3.10" }), 3.1);
});

test("blank rows and empty orders are dropped, numbers coerced", () => {
  const out = cleanOrders([{ label: "", items: [{ name: " ", price: 1 }, { name: "Heidi", qty: "1", price: "$5.49" }] }, { items: [{ name: "" }] }]);
  assert.equal(out.length, 1);
  assert.equal(out[0].label, "Order 1");
  assert.deepEqual(out[0].items, [{ name: "Heidi", qty: 1, price: 5.49 }]);
});

test("two invoices summarize across every item", () => {
  const a = { label: "Order 1", items: Array.from({ length: 4 }, (_, i) => ({ name: `Book ${i}`, qty: 1, price: 10 })), tax: 3.9 };
  const b = { label: "Order 2", items: Array.from({ length: 28 }, (_, i) => ({ name: `Reader ${i}`, qty: 1, price: 5 })), tax: 13.65 };
  const s = summarize([a, b]);
  assert.equal(s.itemCount, 32);
  assert.equal(s.total, 197.55);
});

test("AI output is sanitized into an order", () => {
  const o = orderFromScan({ order_label: "Amazon order 113-1", date: "2026-11-21", items: [{ name: "Farmer Boy", qty: "2", price: "7.99" }, { name: "" }], tax: "1.56" }, "Order 1");
  assert.equal(o.label, "Amazon order 113-1");
  assert.deepEqual(o.items, [{ name: "Farmer Boy", qty: 2, price: 7.99 }]);
  assert.equal(o.tax, 1.56);
  assert.equal(orderFromScan({ items: [] }, "Order 3").items.length, 1); // one blank row to type into
});
