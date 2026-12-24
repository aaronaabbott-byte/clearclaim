// Builds a mileage claim's upload files and hands them over as ONE download.
// Used by the mileage log and by saved mileage claims ("Download again").
// Separate downloads fired in a row get all but the first blocked by most
// browsers, so the files always travel in a single .zip.
import { splitRoundTrips } from "@/lib/mileage";
import { buildMileagePdf, buildMileageCoverPdf, buildSupportingPdfs } from "@/lib/mileage-pdf";
import { deliverPacketFiles } from "@/lib/packet";

// The supporting-doc slots on every trip, in the order they appear in the PDF.
export const SLOTS = [
  { key: "map", label: "Route map", auto: true },
  { key: "attendance", label: "Attendance / enrollment", auto: false },
  { key: "receipt", label: "Receipt", auto: false },
];

// Returns { message, warning } to show the family.
export async function downloadMileageFiles(supabase, { studentName, date, trips: rawTrips }) {
  const trips = splitRoundTrips(rawTrips);
  const base = `Mileage-Log-${(studentName || "student").replace(/\W+/g, "-")}-${date || "draft"}`;
  const data = { studentName, date, trips };
  const files = [
    { name: `${base}-1-UPLOAD-FIRST-summary.pdf`, doc: await buildMileageCoverPdf(data) },
    { name: `${base}-2-mileage-sheet.pdf`, doc: buildMileagePdf(data) },
  ];

  const items = [], missing = [];
  for (let i = 0; i < trips.length; i++) {
    const t = trips[i];
    for (const s of SLOTS) {
      const ref = t.attachments?.[s.key];
      if (!ref?.path) continue;
      const kind = `Trip ${i + 1} — ${s.label}`;
      let blob = null;
      try { blob = (await supabase.storage.from("documents").download(ref.path)).data; } catch {}
      if (blob) items.push({ kind, name: s.key === "map" ? [t.startName, t.endName].filter(Boolean).join(" → ") : ref.name, blob });
      else missing.push(kind);
    }
  }
  const docs = items.length ? await buildSupportingPdfs(items, { studentName }) : [];
  docs.forEach((doc, k) => files.push({ doc, name: `${base}-3-support${docs.length > 1 ? `-${k + 1}of${docs.length}` : ""}.pdf` }));

  deliverPacketFiles(files, `${base}.zip`);
  return {
    message: `Your ${files.length} files are in one .zip download. Open it, then in ClassWallet upload the summary (file 1) as the receipt and add the ${docs.length ? "other files" : "mileage sheet"} as extra documents.`,
    warning: missing.length
      ? `Couldn't include ${missing.length} attached file${missing.length > 1 ? "s" : ""}: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ", and more" : ""}. Upload ${missing.length > 1 ? "them" : "it"} to ClassWallet separately.`
      : "",
  };
}
