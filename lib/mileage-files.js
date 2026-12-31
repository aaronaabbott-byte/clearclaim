// Builds a mileage claim's upload files and hands them over as ONE download.
// Used by the mileage log and by saved mileage claims ("Download again").
// Separate downloads fired in a row get all but the first blocked by most
// browsers, so the files always travel in a single .zip.
import { splitRoundTrips } from "@/lib/mileage";
import { buildMileagePdf, buildMileageCoverPdf, buildSupportingPdfs, buildAltReceiptPdf } from "@/lib/mileage-pdf";
import { deliverPacketFiles } from "@/lib/packet";
import { fileToPages } from "@/lib/rasterize";
import {
  mileageFileBase,
  firstRouteMap,
  mileageDownloadCopy,
} from "@/lib/mileage-packet";
import { buildReceiptSvg, RECEIPT_W, RECEIPT_H } from "@/lib/mileage-receipt";

// The supporting-doc slots on every trip, in the order they appear in the PDF.
export const SLOTS = [
  { key: "map", label: "Route map", auto: true },
  { key: "attendance", label: "Attendance / enrollment", auto: false },
  { key: "receipt", label: "Receipt", auto: false },
];

export { claimHasRouteMap } from "@/lib/mileage-packet";

function bytesToJpegDataUrl(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return "data:image/jpeg;base64," + btoa(bin);
}

function svgToJpegBytes(svg, w, h) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      c.toBlob(async (blob) => {
        if (!blob) { reject(new Error("Couldn't build the receipt image.")); return; }
        resolve(new Uint8Array(await blob.arrayBuffer()));
      }, "image/jpeg", 0.92);
    };
    img.onerror = () => reject(new Error("Couldn't draw the receipt image."));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}

async function standaloneMap(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { ext: "png", data: bytes };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    return { ext: "jpg", data: bytes };
  }
  const pages = await fileToPages(blob);
  const dataUrl = pages[0]?.dataUrl;
  if (!dataUrl) throw new Error("map");
  const raw = dataUrl.split(",")[1] || "";
  const bin = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
  return { ext: "jpg", data: bin };
}

// Returns { message, warning, needsMapScreenshot } to show the family.
export async function downloadMileageFiles(supabase, { studentName, parentName, date, trips: rawTrips }) {
  const trips = splitRoundTrips(rawTrips);
  const base = mileageFileBase(studentName, date);
  const data = { studentName, parentName, date, trips };
  const files = [];

  let hasMap = false;
  const mapRef = firstRouteMap(trips);
  if (mapRef?.path) {
    try {
      const blob = (await supabase.storage.from("documents").download(mapRef.path)).data;
      if (blob) {
        const map = await standaloneMap(blob);
        files.push({ name: `${base}-0-UPLOAD-FIRST-map.${map.ext}`, data: map.data });
        hasMap = true;
      }
    } catch {}
  }

  files.push({ name: `${base}-1-summary.pdf`, doc: await buildMileageCoverPdf(data) });
  files.push({ name: `${base}-2-mileage-sheet.pdf`, doc: buildMileagePdf(data) });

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

  const svg = buildReceiptSvg(data);
  const receiptJpg = await svgToJpegBytes(svg, RECEIPT_W, RECEIPT_H);
  files.push({ name: `${base}-alt-receipt.jpg`, data: receiptJpg });
  files.push({ name: `${base}-alt-receipt.pdf`, doc: buildAltReceiptPdf(bytesToJpegDataUrl(receiptJpg), RECEIPT_W, RECEIPT_H, data) });

  deliverPacketFiles(files, `${base}.zip`);
  const copy = mileageDownloadCopy({ hasMap, fileCount: files.length, supportCount: docs.length });
  return {
    message: copy.message,
    needsMapScreenshot: copy.needsMapScreenshot,
    warning: missing.length
      ? `Couldn't include ${missing.length} attached file${missing.length > 1 ? "s" : ""}: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ", and more" : ""}. Upload ${missing.length > 1 ? "them" : "it"} to ClassWallet separately.`
      : "",
  };
}
