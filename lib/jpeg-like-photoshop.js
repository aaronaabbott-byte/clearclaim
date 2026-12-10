// Re-encodes an image the way Ann's Photoshop export does (the only summary
// files ClassWallet accepts every time): grayscale (1 channel), progressive,
// 72 ppi, high quality. Browsers can only write baseline color JPEGs, so this
// runs on the server with sharp. Node only.
import sharp from "sharp";

// JFIF APP0 segment: version 1.01, units = dots per inch, 72 x 72.
const JFIF_72DPI = Buffer.from([
  0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00,
]);

export async function photoshopStyleJpeg(input) {
  const out = await sharp(input)
    .flatten({ background: "#ffffff" })
    .extractChannel(0)          // single gray channel (the page is black on white)
    .toColourspace("b-w")
    .jpeg({ quality: 92, progressive: true })
    .toBuffer();
  // sharp omits the JFIF header here; add one that says 72 ppi, like Photoshop.
  if (out[0] === 0xff && out[1] === 0xd8 && !(out[2] === 0xff && out[3] === 0xe0)) {
    return Buffer.concat([out.subarray(0, 2), JFIF_72DPI, out.subarray(2)]);
  }
  return out;
}
