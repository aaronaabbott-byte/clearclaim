"use client";
import { useState } from "react";

const money = (n) => (Number(n) || 0).toFixed(2);

export default function ClassWalletMileageSteps({ totalMiles = 0, total = 0, hasMap = false }) {
  const [copied, setCopied] = useState("");
  const qty = String(totalMiles || 0);
  const amount = money(total);

  async function copy(label, value) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(""), 1600);
    } catch {}
  }

  const copyBtn = {
    fontSize: 12, padding: "3px 8px", borderRadius: 6, border: "1px solid var(--line)",
    background: "#fff", cursor: "pointer", marginLeft: 6,
  };

  return (
    <div style={{ marginTop: 12, border: "1px solid var(--line)", borderRadius: 10, padding: "12px 14px", background: "#f7faf8" }}>
      <div className="sans" style={{ fontWeight: 700, fontSize: 13, color: "var(--navy)", marginBottom: 6 }}>
        ClassWallet steps
      </div>
      <ol className="sans" style={{ fontSize: 13, color: "#3c4048", lineHeight: 1.55, margin: 0, paddingLeft: 18 }}>
        <li style={{ marginBottom: 6 }}>
          {hasMap
            ? "Upload the map image in the Receipt/Invoice slot. ClassWallet will not read it and will offer manual entry."
            : "This claim has no route map. Take a map screenshot and upload it in the Receipt/Invoice slot. ClassWallet will not read it and will offer manual entry."}
        </li>
        <li style={{ marginBottom: 6 }}>
          Enter Qty = <b>{qty}</b>
          <button type="button" style={copyBtn} onClick={() => copy("qty", qty)}>{copied === "qty" ? "Copied" : "Copy"}</button>
          {" "}and Amount = <b>${amount}</b>
          <button type="button" style={copyBtn} onClick={() => copy("amount", amount)}>{copied === "amount" ? "Copied" : "Copy"}</button>
        </li>
        <li>Attach the summary, mileage sheet, and supporting PDFs as supporting documents.</li>
      </ol>
      <p className="finenote" style={{ marginTop: 8, marginBottom: 0 }}>
        The zip also includes an alt-receipt file. Try that only if you want ClassWallet to attempt automatic reading.
      </p>
    </div>
  );
}
