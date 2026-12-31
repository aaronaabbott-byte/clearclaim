// Pure helpers for the mileage ClassWallet zip: file names, which map to put
// first, and the short download message. No browser or Supabase here, so tests
// can check the packet layout without building PDFs.
import { splitRoundTrips } from "./mileage.js";

export function mileageFileBase(studentName, date) {
  return `Mileage-Log-${(studentName || "student").replace(/\W+/g, "-")}-${date || "draft"}`;
}

// First trip that has a stored route map, including maps ClearClaim generated.
export function firstRouteMap(trips) {
  for (const t of splitRoundTrips(trips || [])) {
    const ref = t?.attachments?.map;
    if (ref?.path) return ref;
  }
  return null;
}

export function claimHasRouteMap(trips) {
  return !!firstRouteMap(trips);
}

// Standalone map copies are png or jpg. Anything else (pdf, heic) is converted
// to jpg before it goes in the zip.
export function mapFileExt(ref) {
  const raw = `${ref?.name || ""} ${ref?.path || ""}`.toLowerCase();
  if (/\.png\b/.test(raw)) return "png";
  return "jpg";
}

export function mileagePacketFileNames({ base, mapExt = null, supportCount = 0 }) {
  const names = [];
  if (mapExt) names.push(`${base}-0-UPLOAD-FIRST-map.${mapExt === "png" ? "png" : "jpg"}`);
  names.push(`${base}-1-summary.pdf`);
  names.push(`${base}-2-mileage-sheet.pdf`);
  const n = Math.max(0, supportCount | 0);
  for (let k = 0; k < n; k++) {
    names.push(`${base}-3-support${n > 1 ? `-${k + 1}of${n}` : ""}.pdf`);
  }
  names.push(`${base}-alt-receipt.jpg`);
  names.push(`${base}-alt-receipt.pdf`);
  return names;
}

export function mileageDownloadCopy({ hasMap, fileCount, supportCount }) {
  const extras = supportCount ? "summary, mileage sheet, and supporting PDFs" : "summary and mileage sheet";
  if (hasMap) {
    return {
      needsMapScreenshot: false,
      message: `Your ${fileCount} files are in one .zip download. In ClassWallet, upload the map image (file 0) in the Receipt/Invoice slot. ClassWallet will not read the map and will offer manual entry. Enter the miles and dollar total, then attach the ${extras} as supporting documents.`,
    };
  }
  return {
    needsMapScreenshot: true,
    message: `Your ${fileCount} files are in one .zip download. This claim has no route map. Take a map screenshot and upload that in the Receipt/Invoice slot. ClassWallet will not read the map and will offer manual entry. Enter the miles and dollar total, then attach the ${extras} as supporting documents.`,
  };
}
