import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipStore } from "./zip.js";
import {
  mileageFileBase,
  firstRouteMap,
  mapFileExt,
  mileagePacketFileNames,
  mileageDownloadCopy,
} from "./mileage-packet.js";
import { receiptFields, buildReceiptSvg, RECEIPT_W, RECEIPT_H } from "./mileage-receipt.js";
import { encodeReceiptJpeg } from "./mileage-receipt-node.js";
import sharp from "sharp";

function jpegSofMarker(buf) {
  for (let i = 0; i < buf.length - 1; i++) {
    if (buf[i] === 0xff && (buf[i + 1] === 0xc0 || buf[i + 1] === 0xc2)) return buf[i + 1];
  }
  return null;
}

const tripsWithMap = [
  {
    date: "2026-12-02",
    startName: "Home",
    endName: "Co-op",
    miles: 12,
    attachments: { map: { path: "u/mileage/t1/map.png", name: "route-map.png", source: "auto" } },
  },
  {
    date: "2026-12-04",
    startName: "Co-op",
    endName: "Home",
    miles: 12,
    attachments: {},
  },
];

const tripsNoMap = [
  { date: "2026-12-02", startName: "Home", endName: "Tutor", miles: 8, attachments: {} },
];

test("file prefix matches the existing Mileage-Log naming", () => {
  assert.equal(mileageFileBase("Sample Student", "2026-12-15"), "Mileage-Log-Sample-Student-2026-12-15");
  assert.equal(mileageFileBase("", ""), "Mileage-Log-student-draft");
});

test("first attached route map is used, including auto-generated maps", () => {
  const ref = firstRouteMap(tripsWithMap);
  assert.equal(ref.path, "u/mileage/t1/map.png");
  assert.equal(ref.source, "auto");
  assert.equal(firstRouteMap(tripsNoMap), null);
});

test("map extension stays png or jpg from the stored file", () => {
  assert.equal(mapFileExt({ name: "route-map.png", path: "a/map.png" }), "png");
  assert.equal(mapFileExt({ name: "gps.JPG", path: "a/gps.JPG" }), "jpg");
  assert.equal(mapFileExt({ name: "shot.jpeg" }), "jpg");
  assert.equal(mapFileExt({ name: "scan.pdf" }), "jpg");
});

test("with a map, zip starts with UPLOAD-FIRST map and summary is no longer UPLOAD-FIRST", () => {
  const base = mileageFileBase("Sample Student", "2026-12-15");
  const names = mileagePacketFileNames({ base, mapExt: "png", supportCount: 1 });
  assert.equal(names[0], "Mileage-Log-Sample-Student-2026-12-15-0-UPLOAD-FIRST-map.png");
  assert.equal(names[1], "Mileage-Log-Sample-Student-2026-12-15-1-summary.pdf");
  assert.equal(names[2], "Mileage-Log-Sample-Student-2026-12-15-2-mileage-sheet.pdf");
  assert.equal(names[3], "Mileage-Log-Sample-Student-2026-12-15-3-support.pdf");
  assert.ok(names.includes("Mileage-Log-Sample-Student-2026-12-15-alt-receipt.jpg"));
  assert.ok(names.includes("Mileage-Log-Sample-Student-2026-12-15-alt-receipt.pdf"));
  assert.equal(names.filter(n => n.includes("UPLOAD-FIRST")).length, 1);
  assert.ok(!names.some(n => n.includes("UPLOAD-FIRST-summary")));
});

test("jpg maps keep a .jpg upload-first name", () => {
  const names = mileagePacketFileNames({
    base: "Mileage-Log-Sam-2026-12-01",
    mapExt: "jpg",
    supportCount: 0,
  });
  assert.equal(names[0], "Mileage-Log-Sam-2026-12-01-0-UPLOAD-FIRST-map.jpg");
});

test("with no map, zip has no map file and still includes summary, sheet, and alt receipt", () => {
  const names = mileagePacketFileNames({
    base: "Mileage-Log-Sam-draft",
    mapExt: null,
    supportCount: 2,
  });
  assert.equal(names[0], "Mileage-Log-Sam-draft-1-summary.pdf");
  assert.ok(!names.some(n => n.includes("UPLOAD-FIRST-map")));
  assert.equal(names[1], "Mileage-Log-Sam-draft-2-mileage-sheet.pdf");
  assert.equal(names[2], "Mileage-Log-Sam-draft-3-support-1of2.pdf");
  assert.equal(names[3], "Mileage-Log-Sam-draft-3-support-2of2.pdf");
  assert.ok(names.includes("Mileage-Log-Sam-draft-alt-receipt.jpg"));
});

test("download copy tells the parent to upload the map, or to add a map screenshot", () => {
  const withMap = mileageDownloadCopy({ hasMap: true, fileCount: 6, supportCount: 1 });
  assert.match(withMap.message, /map/i);
  assert.match(withMap.message, /Receipt/i);
  assert.doesNotMatch(withMap.message, /summary \(file 1\) as the receipt/i);

  const noMap = mileageDownloadCopy({ hasMap: false, fileCount: 5, supportCount: 0 });
  assert.match(noMap.message, /map screenshot/i);
  assert.equal(noMap.needsMapScreenshot, true);
});

test("packet zip listing matches the planned filenames", () => {
  const names = mileagePacketFileNames({
    base: "Mileage-Log-Sample-Student-2026-12-15",
    mapExt: "png",
    supportCount: 1,
  });
  const files = names.map((name, i) => ({
    name,
    data: new Uint8Array([i + 1, i + 2, i + 3]),
  }));
  const dir = mkdtempSync(join(tmpdir(), "ccmile-"));
  writeFileSync(join(dir, "p.zip"), zipStore(files));
  execFileSync("unzip", ["-t", "-q", join(dir, "p.zip")]);
  execFileSync("unzip", ["-q", join(dir, "p.zip"), "-d", join(dir, "out")]);
  assert.deepEqual(readdirSync(join(dir, "out")).sort(), [...names].sort());
});

test("receipt fields include heading cues, date range, names, line item, subtotal and total", () => {
  const fields = receiptFields({
    studentName: "Sample Student",
    parentName: "Sample Parent",
    date: "2026-12-15",
    trips: tripsWithMap,
  });
  assert.equal(fields.heading, "RECEIPT: Travel Reimbursement");
  assert.equal(fields.vendor, "Mileage");
  assert.equal(fields.studentName, "Sample Student");
  assert.equal(fields.parentName, "Sample Parent");
  assert.equal(fields.dateRange, "2026-12-02 to 2026-12-04");
  assert.equal(fields.totalMiles, 24);
  assert.equal(fields.rate, 0.52);
  assert.equal(fields.lineItem, "24 miles @ $0.52/mile");
  assert.equal(fields.subtotal, 12.48);
  assert.equal(fields.total, 12.48);
});

test("receipt SVG is portrait receipt size and prints the receipt cues", () => {
  const svg = buildReceiptSvg({
    studentName: "Sample Student",
    parentName: "Sample Parent",
    date: "2026-12-15",
    trips: tripsWithMap,
  });
  assert.equal(RECEIPT_W, 1700);
  assert.equal(RECEIPT_H, 2200);
  assert.match(svg, /width="1700"/);
  assert.match(svg, /height="2200"/);
  assert.match(svg, /RECEIPT: Travel Reimbursement/);
  assert.match(svg, /Sample Student/);
  assert.match(svg, /Sample Parent/);
  assert.match(svg, /24 miles @ \$0\.52\/mile/);
  assert.match(svg, /Subtotal/);
  assert.match(svg, /Total/);
  assert.match(svg, /\$12\.48/);
});

test("receipt JPEG is baseline RGB at receipt size and is not padded to 2 MB", async () => {
  const svg = buildReceiptSvg({
    studentName: "Sample Student",
    parentName: "Sample Parent",
    date: "2026-12-15",
    trips: tripsWithMap,
  });
  const jpg = await encodeReceiptJpeg(svg);
  const meta = await sharp(jpg).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, 1700);
  assert.equal(meta.height, 2200);
  assert.equal(meta.space, "srgb");
  assert.equal(meta.channels, 3);
  assert.equal(jpegSofMarker(jpg), 0xc0);
  assert.ok(jpg.length < 1.5 * 1024 * 1024, `receipt jpeg should stay a normal size, got ${jpg.length}`);
});
