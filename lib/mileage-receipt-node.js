// Node-only receipt image encoding. Kept out of the browser bundle so sharp
// stays on the server and in tests.
import sharp from "sharp";
import { RECEIPT_W, RECEIPT_H } from "./mileage-receipt.js";

export async function encodeReceiptJpeg(svg) {
  return sharp(Buffer.from(svg))
    .flatten({ background: "#ffffff" })
    .resize(RECEIPT_W, RECEIPT_H)
    .jpeg({ quality: 90, progressive: false, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

export async function encodeReceiptPng(svg) {
  return sharp(Buffer.from(svg))
    .flatten({ background: "#ffffff" })
    .resize(RECEIPT_W, RECEIPT_H)
    .png()
    .toBuffer();
}
