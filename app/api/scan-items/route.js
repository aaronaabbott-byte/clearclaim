import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { planFrom } from "@/lib/plan";
import { logError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const MAX_PAGES = 10;

// Reads a batch of receipt/invoice images (up to 10, already downscaled by the
// browser) and returns every order in them with every line item, for the
// packet's page-1 Itemized Purchase Summary. Families often upload one Amazon
// invoice as several phone screenshots, so the images are read TOGETHER: a
// screenshot that continues an invoice is merged into that order instead of
// being read alone (reading them one at a time dropped items and totals).
// Family-plan feature, like scan-receipt.
export async function POST(request) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data: ent } = await supabase.from("entitlements").select("*").eq("user_id", user.id).single();
  if (!planFrom(ent).family) return NextResponse.json({ premium: true }, { status: 402 });

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return NextResponse.json({ error: "Reading receipts isn't set up on this server." }, { status: 503 });

  const body = await request.json().catch(() => ({}));
  const pages = (Array.isArray(body?.pages) ? body.pages : []).map(String).filter(p => p.length > 100).slice(0, MAX_PAGES);
  if (!pages.length) return NextResponse.json({ error: "No receipt image received." }, { status: 400 });
  if (pages.reduce((s, p) => s + p.length, 0) > 16_000_000) return NextResponse.json({ error: "That receipt is too large to read." }, { status: 413 });

  const model = process.env.ANTHROPIC_MODEL || "claude-haiku-4-5-20251001";
  const system = `You read purchase receipts and online-order invoices for a reimbursement claim. The images may hold ONE order or SEVERAL. One order is often split across several screenshots or pages (for example an Amazon invoice captured in 4 phone screenshots): merge those into one order, list each item once even if it appears in two overlapping screenshots, and do not start a new order for a continuation screenshot. Start a new order only for a different order/receipt number or store. Ignore images that are only proof of payment (a card or bank statement, a payment confirmation) unless they are the only record of an item. Return ONLY minified JSON: {"orders":[ORDER,...]} where each ORDER has keys:
order_label (a short label such as "Amazon order 113-1234567" using the order or receipt number if visible, else the store name),
date (purchase/order date as YYYY-MM-DD, or ""),
items (array of {name, qty, price} — one entry per line item exactly as listed; name is the product title shortened to at most 80 characters; qty is the quantity number; price is the UNIT price as a number with no currency symbol),
tax (number or ""), shipping (number or ""), discount (positive number or ""), total (the order's grand total as a number, or "").
List EVERY item in every order, even if there are dozens. Do NOT invent anything that isn't visible; if a price is unreadable use "". No markdown, no extra keys.`;

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model, max_tokens: 12000, system,
        messages: [{ role: "user", content: [
          ...pages.map(data => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } })),
          { type: "text", text: `These ${pages.length} image(s) are in upload order. List every order and every line item as JSON.` },
        ] }],
      }),
    });
    if (!r.ok) return NextResponse.json({ error: `scan_${r.status}` }, { status: 502 });
    const j = await r.json();
    const text = (j?.content?.[0]?.text || "").trim().replace(/^```[a-z]*\n?|```$/g, "").trim();
    let out;
    try { out = JSON.parse(text); } catch { return NextResponse.json({ error: "Couldn't read the items on that receipt — type them in instead." }, { status: 422 }); }
    const raw = Array.isArray(out?.orders) ? out.orders : [out]; // tolerate the old single-order shape
    const orders = raw.filter(o => o && typeof o === "object").slice(0, 20).map(o => ({
      order_label: String(o.order_label || "").slice(0, 80),
      date: /^\d{4}-\d{2}-\d{2}$/.test(o.date || "") ? o.date : "",
      items: (Array.isArray(o.items) ? o.items : []).slice(0, 200).map(it => ({
        name: String(it?.name || "").slice(0, 200),
        qty: Number(it?.qty) || 1,
        price: (it?.price === 0 || it?.price) ? String(it.price).replace(/[^0-9.]/g, "") : "",
      })),
      tax: o.tax ?? "", shipping: o.shipping ?? "", discount: o.discount ?? "", total: o.total ?? "",
    }));
    return NextResponse.json({ orders, truncated: j?.stop_reason === "max_tokens" });
  } catch (e) {
    await logError("api/scan-items", e);
    return NextResponse.json({ error: "Reading the receipt failed — type the items in instead." }, { status: 500 });
  }
}
