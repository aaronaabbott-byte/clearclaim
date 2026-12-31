"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { mileageTotals } from "@/lib/mileage";
import { downloadMileageFiles, claimHasRouteMap } from "@/lib/mileage-files";
import ClassWalletMileageSteps from "./classwallet-mileage-steps";

// Shown on a saved mileage claim: rebuilds the ClassWallet files from the trips
// stored on the claim, as many times as the family needs.
export default function MileageFilesCard({ claim, studentName, retry = false }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState(retry ? "Your claim is saved, but the files didn't build. Tap the button to try again." : "");
  const { totalMiles, total } = mileageTotals(claim.mileage_trips);

  async function download() {
    setErr(""); setMsg(""); setBusy(true);
    try {
      const { message, warning } = await downloadMileageFiles(createClient(), { studentName, date: claim.date || "", trips: claim.mileage_trips });
      setMsg(message); setErr(warning);
    } catch (e) { setErr(e?.message || "Couldn't build the files. Try again."); }
    setBusy(false);
  }

  return (
    <div className="card">
      <h2>Mileage files</h2>
      <p className="sans" style={{ fontSize: 14, marginTop: -4 }}>
        {claim.mileage_trips.length} trip{claim.mileage_trips.length === 1 ? "" : "s"} · {totalMiles} miles · ${total.toFixed(2)}
      </p>
      <button className="primary" disabled={busy} onClick={download}>{busy ? "Building…" : "Download mileage files"}</button>
      <ClassWalletMileageSteps totalMiles={totalMiles} total={total} hasMap={claimHasRouteMap(claim.mileage_trips)} />
      <p className="finenote" style={{ marginTop: 8 }}>
        One .zip with the map image (when a route map is attached), the summary, the mileage sheet, any maps or records you attached, and an alt-receipt file. Download it as often as you need.
      </p>
      {err && <p style={{ color: "var(--red)", fontSize: 13 }}>{err}</p>}
      {msg && <p style={{ color: "var(--teal)", fontSize: 13.5 }}>{msg}</p>}
    </div>
  );
}
