"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { MILEAGE_RATE, mileageTotals, buildMileageSvg, splitRoundTrips, wholeMiles, addMissingReturns, routesMissingMiles, routeKey } from "@/lib/mileage";
import { buildMileageCoverJpeg } from "@/lib/mileage-pdf";
import { SLOTS, downloadMileageFiles, claimHasRouteMap } from "@/lib/mileage-files";
import ClassWalletMileageSteps from "@/app/dashboard/claims/classwallet-mileage-steps";
import { categoryCap, efaBudgetYear, priorCapSpend } from "@/lib/rules";

const money = (n) => `$${(Number(n) || 0).toFixed(2)}`;
const DRAFT_KEY = "cc_mileage_draft_v1";
const CAT_TRANSPORT = "Transportation";
const CAT_FIELDTRIP = "Extra-Curricular, Physical Education, and Field Trips";
const uuid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const blankTrip = () => ({ id: uuid(), date: "", startName: "", startAddr: "", endName: "", endAddr: "", roundTrip: false, miles: "", attachments: {} });

// Render an SVG string to a JPEG data URL (for the JPEG export fallback).
function svgToJpeg(svg, scale = 2) {
  return new Promise((resolve, reject) => {
    const m = svg.match(/width="(\d+)"\s+height="(\d+)"/);
    const w = m ? +m[1] : 1500, h = m ? +m[2] : 1000;
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = Math.round(w * scale); c.height = Math.round(h * scale);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      resolve({ url: c.toDataURL("image/jpeg", 0.92), w, h });
    };
    img.onerror = () => reject(new Error("render"));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}

export default function MileageBuilder({ kids = [], claims = [], userId = null }) {
  const router = useRouter();
  const supabase = createClient();
  const [kidId, setKidId] = useState(kids[0]?.id || "");
  const [studentName, setStudentName] = useState(
    kids[0] ? [kids[0].first_name, kids[0].last_name].filter(Boolean).join(" ") : "");
  const [tripKind, setTripKind] = useState("transportation");
  const [date, setDate] = useState("");
  const [trips, setTrips] = useState([blankTrip()]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [calc, setCalc] = useState({});     // { [tripIndex]: { busy, msg, ok } }
  const [attBusy, setAttBusy] = useState({}); // { [tripId+slot]: bool }
  const [bulk, setBulk] = useState("");     // progress text while filling in every trip's miles
  const loaded = useRef(false);

  const kid = kids.find(k => k.id === kidId) || null;
  function pickKid(id) {
    setKidId(id);
    const k = kids.find(x => x.id === id);
    if (k) setStudentName([k.first_name, k.last_name].filter(Boolean).join(" "));
  }

  // Load the draft: prefer the cloud copy (survives across devices), fall back to
  // this device's localStorage.
  useEffect(() => {
    (async () => {
      let hydrated = false;
      if (userId) {
        try {
          const { data } = await supabase.from("mileage_logs").select("*").eq("user_id", userId).maybeSingle();
          if (data) {
            if (data.student_name) setStudentName(data.student_name);
            if (data.date) setDate(data.date);
            if (data.trip_kind) setTripKind(data.trip_kind);
            if (data.kid_id && kids.some(k => k.id === data.kid_id)) setKidId(data.kid_id);
            if (Array.isArray(data.trips) && data.trips.length) setTrips(splitRoundTrips(data.trips.map(t => ({ ...blankTrip(), ...t, attachments: t.attachments || {} })), uuid));
            hydrated = true;
          }
        } catch {}
      }
      if (!hydrated) {
        try {
          const raw = localStorage.getItem(DRAFT_KEY);
          if (raw) {
            const d = JSON.parse(raw);
            if (d.studentName) setStudentName(d.studentName);
            if (d.date) setDate(d.date);
            if (d.tripKind) setTripKind(d.tripKind);
            if (d.kidId && kids.some(k => k.id === d.kidId)) setKidId(d.kidId);
            if (Array.isArray(d.trips) && d.trips.length) setTrips(splitRoundTrips(d.trips.map(t => ({ ...blankTrip(), ...t, attachments: t.attachments || {} })), uuid));
          }
        } catch {}
      }
      loaded.current = true;
    })();
  }, []);

  // Persist (debounced) to localStorage + the cloud draft. Only trip text and
  // file references are stored here; the files themselves live in storage.
  useEffect(() => {
    if (!loaded.current) return;
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ studentName, date, trips, kidId, tripKind })); } catch {}
    if (!userId) return;
    const h = setTimeout(() => {
      supabase.from("mileage_logs").upsert({
        user_id: userId, kid_id: kidId || null, trip_kind: tripKind,
        date: date || null, student_name: studentName || null, trips, updated_at: new Date().toISOString(),
      }).then(() => {}, () => {});
    }, 900);
    return () => clearTimeout(h);
  }, [studentName, date, trips, kidId, tripKind]);

  const cleanTrips = useMemo(
    () => trips.map(t => ({ ...t, miles: wholeMiles(t.miles) }))
      .filter(t => t.date || t.startName || t.endName || t.miles || (t.attachments && Object.values(t.attachments).some(Boolean))),
    [trips]);
  const { totalMiles, total } = mileageTotals(cleanTrips);

  const category = tripKind === "fieldtrip" ? CAT_FIELDTRIP : CAT_TRANSPORT;
  const cap = kid ? categoryCap(category, kid.funding_tier) : null;
  const by = efaBudgetYear(date);
  const prior = cap ? priorCapSpend(claims, kidId, cap.key, by) : 0;
  const projected = prior + total;
  const overBy = cap ? projected - cap.amount : 0;

  const setTrip = (i, key, val) => setTrips(prev => prev.map((t, idx) => idx === i ? { ...t, [key]: val } : t));
  const setAttach = (i, slot, val) => setTrips(prev => prev.map((t, idx) => idx === i ? { ...t, attachments: { ...(t.attachments || {}), [slot]: val } } : t));
  const addRow = () => setTrips(prev => [...prev, blankTrip()]);
  const removeRow = (i) => setTrips(prev => prev.length > 1 ? prev.filter((_, idx) => idx !== i) : [blankTrip()]);
  // Copy a repeated trip (same route) but drop the date and the trip-specific
  // files (receipt/attendance), keeping the route map since the location repeats.
  const duplicateRow = (i) => setTrips(prev => {
    const src = prev[i];
    const copy = { ...src, id: uuid(), date: "", attachments: { ...(src.attachments?.map ? { map: src.attachments.map } : {}) } };
    return [...prev.slice(0, i + 1), copy, ...prev.slice(i + 1)];
  });
  // Round trip = add the return leg as its own row right below, with start and
  // end swapped and the same one-way miles. ClassWallet's AI reads each
  // direction as its own line instead of guessing at a "Round trip" flag.
  const addReturnTrip = (i) => setTrips(prev => {
    const t = prev[i];
    const back = {
      ...t, id: uuid(), roundTrip: false,
      startName: t.endName, startAddr: t.endAddr, endName: t.startName, endAddr: t.startAddr,
      attachments: {},
    };
    return [...prev.slice(0, i + 1), back, ...prev.slice(i + 1)];
  });

  function svg() { return buildMileageSvg({ studentName, date, trips: cleanTrips }); }

  async function calcMiles(i) {
    const t = trips[i];
    const start = (t.startAddr || "").trim(), end = (t.endAddr || "").trim();
    if (!start || !end) { setCalc(c => ({ ...c, [i]: { busy: false, msg: "Add both addresses first.", ok: false } })); return; }
    setCalc(c => ({ ...c, [i]: { busy: true, msg: "Looking up the distance…", ok: false } }));
    try {
      const res = await fetch("/api/trip-distance", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ start, end }) });
      const d = await res.json();
      if (!res.ok) { setCalc(c => ({ ...c, [i]: { busy: false, msg: d.error || "Couldn't look that up — type the miles in.", ok: false } })); return; }
      const oneWay = wholeMiles(d.miles);
      setTrip(i, "miles", String(oneWay));
      setCalc(c => ({ ...c, [i]: { busy: false, ok: true, msg: `${oneWay} mi one way. Double-check it.` } }));
    } catch { setCalc(c => ({ ...c, [i]: { busy: false, msg: "Lookup failed — type the miles in.", ok: false } })); }
  }

  function addAllReturns() {
    const { rows, added } = addMissingReturns(trips, uuid);
    setErr(""); setMsg("");
    if (!added) { setMsg("No return trips to add. This works on trips that start at \"Home\" and don't have a trip back yet."); return; }
    if (!window.confirm(`Add ${added} return trip${added === 1 ? "" : "s"}? Only drives with your child in the car count, so remove any where they weren't.`)) return;
    setCalc({}); // messages are stored by row number, and the rows just moved
    setTrips(rows);
    setMsg(`Added ${added} return trip${added === 1 ? "" : "s"}. Remove any where your child wasn't in the car.`);
  }

  // Fills in blank miles only; anything already typed is left alone.
  async function calcAllMiles() {
    const routes = [...routesMissingMiles(trips)];
    setErr(""); setMsg("");
    if (!routes.length) { setMsg("Nothing to look up. This fills in trips that have both addresses and no miles yet."); return; }
    let done = 0, next = 0, failed = 0, lastError = "";
    setBulk(`Looking up 0 of ${routes.length}…`);
    const worker = async () => {
      while (next < routes.length) {
        const [key, { start, end }] = routes[next++];
        try {
          const res = await fetch("/api/trip-distance", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ start, end }) });
          const d = await res.json();
          if (!res.ok) throw new Error(d.error);
          const miles = String(wholeMiles(d.miles));
          setTrips(prev => prev.map(t => !String(t.miles ?? "").trim() && routeKey(t) === key ? { ...t, miles } : t));
        } catch (e) { failed++; lastError = e?.message || ""; }
        setBulk(`Looking up ${++done} of ${routes.length}…`);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setBulk("");
    const ok = routes.length - failed;
    if (ok) setMsg(`Filled in miles for ${ok} route${ok === 1 ? "" : "s"}. Double-check them before you submit.`);
    if (failed) setErr(`Couldn't look up ${failed} route${failed === 1 ? "" : "s"}. Check those addresses or type the miles in. ${lastError}`);
  }

  // --- attachments ----------------------------------------------------------
  const bk = (t, slot) => `${t.id}:${slot}`;
  async function uploadBlob(tripId, slot, blob, name, source) {
    const base = (name && name.includes(".")) ? name.split(".").pop() : (blob.type.split("/")[1] || "dat");
    const ext = base.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "dat";
    const path = `${userId}/mileage/${tripId}/${slot}-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("documents").upload(path, blob, { upsert: true, contentType: blob.type || undefined });
    if (error) throw error;
    return { path, name: name || `${slot}.${ext}`, ...(source ? { source } : {}) };
  }

  async function autoMap(i) {
    const t = trips[i];
    if (!userId) { setErr("Please sign in again to attach files."); return; }
    const start = (t.startAddr || "").trim(), end = (t.endAddr || "").trim();
    if (!start || !end) { setErr("Add both addresses on this trip first."); return; }
    setErr(""); setAttBusy(b => ({ ...b, [bk(t, "map")]: true }));
    try {
      const res = await fetch("/api/mileage-map", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ start, end }) });
      const d = await res.json();
      if (!res.ok || !d.dataUrl) { setErr(d.error || "Couldn't make the map — upload a screenshot instead."); setAttBusy(b => ({ ...b, [bk(t, "map")]: false })); return; }
      const blob = await (await fetch(d.dataUrl)).blob();
      const ref = await uploadBlob(t.id, "map", blob, "route-map.png", "auto");
      setAttach(i, "map", ref);
      if (!String(t.miles).trim() && d.miles) {
        setTrip(i, "miles", String(wholeMiles(d.miles)));
      }
      setMsg("Route map attached to this trip.");
    } catch (e) { setErr("Couldn't attach the map — try uploading a screenshot. " + (e.message || "")); }
    setAttBusy(b => ({ ...b, [bk(t, "map")]: false }));
  }

  async function uploadAttachment(i, slot, file) {
    const t = trips[i];
    if (!file) return;
    if (!userId) { setErr("Please sign in again to attach files."); return; }
    if (file.size > 25 * 1024 * 1024) { setErr("That file is too large (max 25MB)."); return; }
    setErr(""); setAttBusy(b => ({ ...b, [bk(t, slot)]: true }));
    try {
      const ref = await uploadBlob(t.id, slot, file, file.name, "upload");
      setAttach(i, slot, ref);
    } catch (e) { setErr("Couldn't upload that file. " + (e.message || "")); }
    setAttBusy(b => ({ ...b, [bk(t, slot)]: false }));
  }

  async function removeAttachment(i, slot) {
    const ref = trips[i]?.attachments?.[slot];
    if (ref?.path) { try { await supabase.storage.from("documents").remove([ref.path]); } catch {} }
    setAttach(i, slot, null);
  }

  async function viewAttachment(path) {
    try { const { data } = await supabase.storage.from("documents").createSignedUrl(path, 3600); if (data?.signedUrl) window.open(data.signedUrl, "_blank"); } catch {}
  }

  // --- export ---------------------------------------------------------------
  const fileBase = () => `Mileage-Log-${(studentName || "student").replace(/\W+/g, "-")}-${date || "draft"}`;

  function logEvent(kind) {
    try {
      fetch("/api/mileage-event", {
        method: "POST", headers: { "content-type": "application/json" }, keepalive: true,
        body: JSON.stringify({ kind, kidId: kidId || null, miles: totalMiles, reimbursement: Math.round(total * 100) / 100, trips: cleanTrips.length }),
      }).catch(() => {});
    } catch {}
  }

  // References to every attached supporting file, labelled by trip (for the claim
  // record and the supporting-docs PDF).
  function attachmentRefs() {
    const refs = [];
    cleanTrips.forEach((t, idx) => {
      const a = t.attachments || {};
      for (const s of SLOTS) if (a[s.key]?.path) refs.push({ path: a[s.key].path, kind: `Trip ${idx + 1} — ${s.label}`, name: a[s.key].name || s.label });
    });
    return refs;
  }
  async function downloadPdf() {
    setErr(""); setMsg("");
    if (!cleanTrips.length) { setErr("Add at least one trip first."); return; }
    setBusy(true);
    try {
      const { message, warning } = await downloadMileageFiles(supabase, { studentName, date, trips: cleanTrips });
      logEvent("pdf");
      setMsg(message); setErr(warning);
    } catch (e) { setErr(e?.message || "Couldn't build the PDF. Try again."); }
    setBusy(false);
  }

  // Fallback: the same summary page as a plain JPEG, if ClassWallet won't take the PDF.
  async function downloadSummaryJpeg() {
    setErr(""); setMsg("");
    if (!cleanTrips.length) { setErr("Add at least one trip first."); return; }
    try {
      const a = document.createElement("a");
      a.href = (await buildMileageCoverJpeg({ studentName, date, trips: cleanTrips })).url;
      a.download = `${fileBase()}-1-summary.jpg`;
      document.body.appendChild(a); a.click(); a.remove();
      logEvent("jpeg");
      setMsg("Downloaded the summary page as a JPEG. Attach it as a supporting document. For the Receipt/Invoice slot, use the map image.");
    } catch (e) { setErr(e?.message || "Couldn't build the image. Try again."); }
  }

  async function downloadJpeg() {
    setErr(""); setMsg("");
    if (!cleanTrips.length) { setErr("Add at least one trip first."); return; }
    setBusy(true);
    try {
      const { url } = await svgToJpeg(svg(), 2);
      const a = document.createElement("a"); a.href = url; a.download = `${fileBase()}.jpg`; a.click();
      logEvent("jpeg");
      setMsg("Downloaded the mileage sheet as a JPEG. (Supporting docs come as a separate PDF — use a Download above for those.)");
    } catch { setErr("Couldn't build the image — try again."); }
    setBusy(false);
  }

  async function saveAndDownload() {
    setErr(""); setMsg("");
    if (!userId) { setErr("Please sign in again to save."); return; }
    if (!kidId) { setErr("Pick a student so this counts toward their travel cap."); return; }
    if (!cleanTrips.length) { setErr("Add at least one trip first."); return; }
    setBusy(true);
    try {
      const dests = Array.from(new Set(cleanTrips.map(t => t.endName).filter(Boolean))).slice(0, 6).join(", ");
      const items = `Mileage log: ${cleanTrips.length} trip${cleanTrips.length === 1 ? "" : "s"}, ${totalMiles} miles @ ${money(MILEAGE_RATE)}/mile${dests ? ` (to ${dests})` : ""}`;
      const purpose = tripKind === "fieldtrip"
        ? "Travel to educational field trips."
        : "Travel to and from this student's approved classes, tutoring, therapy, or activities.";
      const files = attachmentRefs();
      const { data: saved, error } = await supabase.from("claims").insert({
        user_id: userId, kid_id: kidId, vendor: "Mileage", pathway: "reimbursement",
        amount: Math.round(total * 100) / 100, date: date || new Date().toISOString().slice(0, 10),
        category, items, purpose, reasoning: purpose, status: "ready",
        miles: totalMiles, mileage_trips: cleanTrips, files: files.length ? files : null,
      }).select("id").single();
      if (error) { setErr("Couldn't save the claim: " + error.message); setBusy(false); return; }
      logEvent("save");
      // The trips now live on the claim, so clear the draft before building the
      // files. If the build fails, retrying from the claim can't save it twice.
      try { await supabase.from("mileage_logs").delete().eq("user_id", userId); } catch {}
      try { localStorage.removeItem(DRAFT_KEY); } catch {}
      let failed = false;
      try {
        const { message, warning } = await downloadMileageFiles(supabase, { studentName, date, trips: cleanTrips });
        setMsg("Saved to this student's claims. " + message); setErr(warning);
      } catch { failed = true; }
      // Land on the saved claim, where the files can be downloaded again.
      setTimeout(() => { router.push(`/dashboard/claims/${saved.id}${failed ? "?files=retry" : ""}`); router.refresh(); }, failed ? 0 : 1800);
      return; // stay busy until the claim opens, so it can't be saved twice
    } catch (e) { setErr(e.message || "Something went wrong."); }
    setBusy(false);
  }

  async function importSheet(file) {
    if (!file) return;
    const name = (file.name || "").toLowerCase();
    const isPdf = file.type === "application/pdf" || name.endsWith(".pdf");
    if (isPdf && file.size > 4.5 * 1024 * 1024) {
      setErr("That PDF is too large to read here. Save the mileage log as an Excel file (.xlsx) and upload that instead.");
      return;
    }
    setErr(""); setMsg(""); setImportBusy(true);
    try {
      const buf = await file.arrayBuffer();
      let bin = ""; const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const b64 = btoa(bin);
      const res = await fetch("/api/parse-mileage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fileBase64: b64 }) });
      const d = await res.json();
      if (!res.ok) { setErr(d.error || "Couldn't read that sheet."); setImportBusy(false); return; }
      if (d.studentName) setStudentName(d.studentName);
      if (d.date) setDate(d.date);
      if (Array.isArray(d.trips) && d.trips.length) {
        const rows = splitRoundTrips(d.trips.map(t => ({ ...blankTrip(), ...t, miles: t.miles ? String(t.miles) : "" })), uuid);
        setCalc({});
        setTrips(rows);
        const split = rows.length - d.trips.length;
        const undated = d.trips.filter(t => !t.date).length;
        if (undated) setErr(`${undated} trip${undated > 1 ? "s" : ""} came in without a date we could read. Add ${undated > 1 ? "those" : "it"} below.`);
        setMsg(`Imported ${d.trips.length} trip${d.trips.length > 1 ? "s" : ""}${d.tabs > 1 ? ` from ${d.tabs} tabs` : ""}${split ? ` (round trips split into a separate row for each direction, ${rows.length} rows total)` : ""} — review them and add any maps or records below, then download.`);
      } else { setErr("That sheet didn't have any trips I could read."); }
    } catch { setErr("Couldn't read that file — enter the trips by hand."); }
    setImportBusy(false);
  }

  async function clearAll() {
    if (!window.confirm("Clear this mileage log and start over? Attached files will be removed.")) return;
    // best-effort remove uploaded files
    for (const t of trips) for (const s of SLOTS) { const p = t.attachments?.[s.key]?.path; if (p) { try { await supabase.storage.from("documents").remove([p]); } catch {} } }
    if (userId) { try { await supabase.from("mileage_logs").delete().eq("user_id", userId); } catch {} }
    setStudentName(kid ? [kid.first_name, kid.last_name].filter(Boolean).join(" ") : "");
    setDate(""); setTrips([blankTrip()]); setMsg(""); setErr("");
    try { localStorage.removeItem(DRAFT_KEY); } catch {}
  }

  const fl = { display: "block", fontSize: 11.5, fontWeight: 700, color: "var(--muted)", marginBottom: 3 };
  const inp = { width: "100%", boxSizing: "border-box" };
  const slotBox = { border: "1px dashed var(--line)", borderRadius: 10, padding: "8px 10px", background: "#fff" };
  const miniBtn = { fontSize: 12, padding: "5px 9px", borderRadius: 8, border: "1px solid var(--line)", background: "#fff", cursor: "pointer", display: "inline-block" };

  // One supporting-doc slot (map / attendance / receipt) on a trip.
  function renderSlot(i, t, s) {
    const a = t.attachments || {};
    const ref = a[s.key];
    const loading = attBusy[bk(t, s.key)];
    return (
      <div key={s.key} style={slotBox}>
        <div style={{ ...fl, marginBottom: 6 }}>{s.label}</div>
        {ref ? (
          <div className="sans" style={{ fontSize: 12.5 }}>
            <div style={{ color: "var(--teal)", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              ✓ {s.key === "map" && ref.source === "auto" ? "Route map (auto)" : (ref.name || "Attached")}
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
              <button type="button" onClick={() => viewAttachment(ref.path)} style={{ ...miniBtn, border: "none", color: "var(--navy2)", padding: 0 }}>View</button>
              <button type="button" onClick={() => removeAttachment(i, s.key)} style={{ ...miniBtn, border: "none", color: "var(--red)", padding: 0 }}>Remove</button>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {s.auto && (
              <button type="button" disabled={loading || !t.startAddr || !t.endAddr} onClick={() => autoMap(i)}
                style={{ ...miniBtn, borderColor: "var(--navy2)", color: "var(--navy2)" }}>
                {loading ? "Working…" : "📍 Generate"}
              </button>
            )}
            <label style={miniBtn}>
              {loading && !s.auto ? "Uploading…" : "Upload"}
              <input type="file" accept="image/*,.heic,.heif,application/pdf" style={{ display: "none" }}
                disabled={loading} onChange={e => { uploadAttachment(i, s.key, e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="card">
      <h2>Mileage log</h2>
      <p className="finenote" style={{ marginTop: -6, marginBottom: 12, background: "#f4f7fb", border: "1px solid var(--line)", borderRadius: 8, padding: "9px 11px" }}>
        Track your EFA travel here, attach each trip's proof as you go (a route map, plus attendance/enrollment or a receipt when
        the destination isn't a ClassWallet vendor), and download everything ClassWallet needs in one .zip. Tap <b>Calculate miles</b> or <b>Generate</b> map to pull the driving route automatically. Reimbursed at <b>{money(MILEAGE_RATE)}/mile</b>.
        Your log and files save as you go, so you can build it all month and finish later.
      </p>

      {/* Import the state's filled-out sheet */}
      <div style={{ border: "1px dashed var(--navy2)", borderRadius: 12, padding: "11px 14px", marginBottom: 14, background: "#f7faf8" }}>
        <div className="sans" style={{ fontWeight: 700, fontSize: 13, color: "var(--navy)" }}>Already filled out the state's sheet?</div>
        <p className="finenote" style={{ marginTop: 3, marginBottom: 8 }}>
          Upload the state's <b>Travel Reimbursement Request Form</b>, or your own sheet with similar headings, as Excel (.xlsx), .csv,
          or a PDF saved from Google Sheets or Excel. We'll pull your trips in. If a PDF won't read, save the sheet as .xlsx and try that.
        </p>
        <label className="sans" style={{ fontSize: 13, padding: "8px 12px", borderRadius: 10, border: "1px solid var(--navy2)", color: "var(--navy2)", background: "#fff", cursor: "pointer", display: "inline-block" }}>
          {importBusy ? "Reading…" : "⬆ Import a sheet or PDF"}
          <input type="file" accept=".xlsx,.xls,.csv,.pdf,text/csv,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" style={{ display: "none" }}
            disabled={importBusy} onChange={e => { importSheet(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      </div>

      <div className="row">
        <div><label>Student</label>
          {kids.length > 0 ? (
            <select value={kidId} onChange={e => pickKid(e.target.value)}>
              {kids.map(k => <option key={k.id} value={k.id}>{[k.first_name, k.last_name].filter(Boolean).join(" ")}</option>)}
            </select>
          ) : <input value={studentName} onChange={e => setStudentName(e.target.value)} placeholder="Student's full name" />}
          {kids.length > 0
            ? <p className="finenote" style={{ marginTop: 4 }}>Saving this log files it as a travel claim for this student, so it counts toward their 25% travel cap.</p>
            : <p className="finenote" style={{ marginTop: 4 }}>Add a student in Settings to track mileage against their travel cap. You can still build and download here.</p>}
        </div>
        <div><label>Date of request</label><input type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
      </div>

      <div style={{ marginTop: 10 }}>
        <label>What were these trips for?</label>
        <div className="sans" style={{ display: "flex", gap: 18, fontSize: 13, marginTop: 4, flexWrap: "wrap" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
            <input type="radio" name="tripkind" checked={tripKind === "transportation"} onChange={() => setTripKind("transportation")} />
            Classes, tutoring, therapy, or activities <span className="muted">· transportation cap</span>
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
            <input type="radio" name="tripkind" checked={tripKind === "fieldtrip"} onChange={() => setTripKind("fieldtrip")} />
            Field trips <span className="muted">· extracurricular cap</span>
          </label>
        </div>
      </div>

      <div style={{ marginTop: 14, display: "grid", gap: 12 }}>
        {trips.map((t, i) => (
          <div key={t.id} style={{ border: "1px solid var(--line)", borderRadius: 12, padding: "12px 14px", background: "#fcfcfb" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
              <span className="sans" style={{ fontWeight: 700, fontSize: 13, color: "var(--navy)" }}>Trip {i + 1}</span>
              <span className="spacer" style={{ flex: 1 }} />
              <button type="button" className="sans" onClick={() => addReturnTrip(i)} title="Round trip: adds the drive back as its own row, with start and end swapped"
                style={{ borderColor: "var(--teal)", color: "var(--teal)", padding: "3px 10px", fontSize: 12 }}>⇄ Round trip</button>
              <button type="button" className="sans" onClick={() => duplicateRow(i)} title="Copy this trip — then just change the date"
                style={{ borderColor: "var(--navy2)", color: "var(--navy2)", padding: "3px 10px", fontSize: 12 }}>Duplicate</button>
              <button type="button" onClick={() => removeRow(i)} title="Remove trip" style={{ color: "var(--red)", borderColor: "#e3b7b3", padding: "3px 10px", fontSize: 12 }}>Remove</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
              <div><label style={fl}>Date of trip</label><input type="date" value={t.date} onChange={e => setTrip(i, "date", e.target.value)} style={inp} /></div>
              <div><label style={fl}>Miles (one way, whole miles)</label><input value={t.miles} onChange={e => setTrip(i, "miles", e.target.value.replace(/\.\d*$/, "").replace(/[^0-9]/g, ""))} inputMode="numeric" placeholder="0" style={inp} /></div>
              <div><label style={fl}>Start — name</label><input value={t.startName} onChange={e => setTrip(i, "startName", e.target.value)} placeholder="Home" style={inp} /></div>
              <div><label style={fl}>Start — address</label><input value={t.startAddr} onChange={e => setTrip(i, "startAddr", e.target.value)} placeholder="123 Main St" style={inp} /></div>
              <div><label style={fl}>End — name</label><input value={t.endName} onChange={e => setTrip(i, "endName", e.target.value)} placeholder="Co-op" style={inp} /></div>
              <div><label style={fl}>End — address</label><input value={t.endAddr} onChange={e => setTrip(i, "endAddr", e.target.value)} placeholder="456 Oak Ave" style={inp} /></div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
              <button type="button" className="sans" style={{ fontSize: 13, borderColor: "var(--navy2)", color: "var(--navy2)" }}
                disabled={!t.startAddr || !t.endAddr || calc[i]?.busy} onClick={() => calcMiles(i)}>
                {calc[i]?.busy ? "Calculating…" : "📍 Calculate miles from addresses"}
              </button>
              {calc[i]?.msg && <span className="finenote" style={{ color: calc[i]?.ok ? "var(--teal)" : "var(--muted)" }}>{calc[i].msg}</span>}
            </div>
            {/* Per-trip supporting docs */}
            <div style={{ marginTop: 10 }}>
              <div className="sans" style={{ fontSize: 11.5, fontWeight: 700, color: "var(--muted)", marginBottom: 6 }}>
                Proof for this trip <span style={{ fontWeight: 400 }}>— attach now so you don't forget. Maps prove distance; attendance/enrollment and receipts prove the trip (needed when the destination isn't a ClassWallet vendor).</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 8 }}>
                {SLOTS.map(s => renderSlot(i, t, s))}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
        <button type="button" onClick={addRow} className="sans">+ Add trip</button>
        <button type="button" onClick={addAllReturns} disabled={!!bulk} className="sans">⇄ Add all return trips</button>
        <button type="button" onClick={calcAllMiles} disabled={!!bulk} className="sans">{bulk || "📍 Fill in all miles"}</button>
        <span className="spacer" style={{ flex: 1 }} />
        <div className="sans" style={{ fontSize: 14 }}>
          <span className="muted">Total miles</span> <b>{totalMiles}</b>
          <span style={{ margin: "0 8px", color: "var(--line)" }}>·</span>
          <span className="muted">Reimbursement</span> <b style={{ color: "var(--navy)" }}>{money(total)}</b>
        </div>
      </div>

      {cap && (
        <div style={{ marginTop: 14, border: "1px solid var(--line)", borderRadius: 12, padding: "12px 14px", background: overBy > 0 ? "#fbeeee" : "#f4f8f6" }}>
          <div className="sans" style={{ display: "flex", alignItems: "baseline", gap: 8, fontSize: 13, flexWrap: "wrap" }}>
            <b style={{ color: "var(--navy)" }}>{cap.label} cap</b>
            <span className="muted">{kid?.first_name} · {by.label}</span>
            <span className="spacer" style={{ flex: 1 }} />
            <span style={{ fontWeight: 700, color: overBy > 0 ? "var(--red)" : "var(--teal)" }}>{money(projected)} / {money(cap.amount)}</span>
          </div>
          <div style={{ height: 10, background: "#e7ecf1", borderRadius: 6, overflow: "hidden", margin: "8px 0 6px" }}>
            <div style={{ width: `${Math.min(100, (prior / cap.amount) * 100)}%`, height: "100%", background: "var(--navy2)", float: "left" }} />
            <div style={{ width: `${Math.min(Math.max(0, 100 - (prior / cap.amount) * 100), (total / cap.amount) * 100)}%`, height: "100%", background: overBy > 0 ? "var(--red)" : "var(--gold)", float: "left" }} />
          </div>
          <div className="muted sans" style={{ fontSize: 12.5 }}>
            {money(prior)} already used this year · this log {money(total)}
            {overBy > 0 ? ` · over the cap by ${money(overBy)} — the Department may deny the overage, so trim trips or split across the year.` : ` · ${money(cap.amount - projected)} left.`}
          </div>
        </div>
      )}

      <div style={{ marginTop: 14, border: "1px solid var(--line)", borderRadius: 12, padding: "12px 14px", background: "#fbfaf7" }}>
        <div className="sans" style={{ fontWeight: 700, fontSize: 13, color: "var(--navy)", marginBottom: 6 }}>Before you submit — the state's reminders</div>
        <ul className="sans" style={{ fontSize: 12.5, color: "#3c4048", lineHeight: 1.55, margin: 0, paddingLeft: 18 }}>
          <li>Start and end locations must be <b>"Home"</b> or a participating EFA service provider.</li>
          <li>Only trips where the child is in the car count — a return trip without the child doesn't.</li>
          <li>One reimbursement per trip, even if more than one of your kids rode along.</li>
          <li>Travel is capped at <b>25% of the student's annual disbursement</b> per year.</li>
        </ul>
      </div>

      {err && <p style={{ color: "var(--red)", fontSize: 13 }}>{err}</p>}
      {msg && <p style={{ color: "var(--teal)", fontSize: 13.5 }}>{msg}</p>}

      <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
        {kidId ? (
          <>
            <button className="primary" disabled={busy || !!bulk} onClick={saveAndDownload}>
              {busy ? "Working…" : "Save to ClearClaim & download files"}
            </button>
            <button type="button" disabled={busy} onClick={downloadPdf}>Download files only</button>
          </>
        ) : (
          <button className="primary" disabled={busy} onClick={downloadPdf}>
            {busy ? "Building…" : "Download upload-ready files"}
          </button>
        )}
        <button type="button" disabled={busy} onClick={downloadSummaryJpeg} title="JPEG copy of the summary page">Summary as JPEG</button>
        <button type="button" disabled={busy} onClick={downloadJpeg}>Sheet as JPEG</button>
        <button type="button" onClick={clearAll} style={{ marginLeft: "auto", color: "var(--muted)" }}>Clear</button>
      </div>
      <ClassWalletMileageSteps totalMiles={totalMiles} total={total} hasMap={claimHasRouteMap(cleanTrips)} />
      <p className="finenote" style={{ marginTop: 10 }}>
        You'll get one .zip with the <b>map image</b> (when a route map is attached), a one-page <b>summary</b>, the <b>mileage sheet</b>,
        a <b>supporting-docs PDF</b> (maps, attendance, and receipts, labeled by trip), and an <b>alt-receipt</b> file.
        Follow the ClassWallet steps above. If no map is attached, take a map screenshot for the Receipt/Invoice slot.
      </p>
    </div>
  );
}
