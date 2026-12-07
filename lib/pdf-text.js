// Positioned text from a digital PDF (Google Sheets / Excel export). Scanned
// pages come back with no items; the caller can fall back to the document model.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

function asUint8(buffer) {
  // pdfjs rejects Node Buffers even though they are Uint8Arrays.
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(buffer)) {
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  }
  return buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
}

export async function extractPdfTextItems(buffer, { maxPages = 15 } = {}) {
  const data = asUint8(buffer);
  const doc = await getDocument({
    data,
    disableWorker: true,
    isEvalSupported: false,
    useSystemFonts: true,
  }).promise;
  try {
    const items = [];
    const pagesRead = Math.min(doc.numPages, maxPages);
    for (let p = 1; p <= pagesRead; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      for (const it of content.items) {
        if (!it || typeof it.str !== "string" || !it.str.trim()) continue;
        items.push({
          str: it.str,
          x: it.transform[4],
          y: it.transform[5],
          width: it.width || 0,
          page: p,
        });
      }
    }
    return { items, numPages: doc.numPages, pagesRead };
  } finally {
    await doc.destroy().catch(() => {});
  }
}
