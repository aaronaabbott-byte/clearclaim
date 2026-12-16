// Re-encodes the mileage summary the way ClassWallet wants it. Node only.
//
// 1. Like Ann's Photoshop export: grayscale (1 channel), progressive, 72 ppi.
// 2. Between 2 and 10 MB. ClassWallet support confirmed (Dec 2026) that files
//    under 2 MB "would have trouble reading" and over 10 MB are rejected. A
//    four-line text page is ~0.1 MB, which is why mileage claims failed at
//    submit with "ocrOutput.imageType: 'undefined'" while photo-heavy receipt
//    packets went through. So the page is upscaled and given a faint, even
//    grain (like a scanned page; invisible at normal size and no effect on
//    the text) until the file is safely inside that range.
import sharp from "sharp";

const MIN_BYTES = 2.4 * 1024 * 1024;   // margin above 2 MB
// ClassWallet allows up to 10 MB, but Vercel caps a response at 4.5 MB.
const MAX_BYTES = 4 * 1024 * 1024;

// JFIF APP0 segment: version 1.01, units = dots per inch, 72 x 72.
const JFIF_72DPI = Buffer.from([
  0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00,
]);

function addJfif(out) {
  if (out[0] === 0xff && out[1] === 0xd8 && !(out[2] === 0xff && out[3] === 0xe0)) {
    return Buffer.concat([out.subarray(0, 2), JFIF_72DPI, out.subarray(2)]);
  }
  return out;
}

// Faint Gaussian grain, same pattern every time (seeded), so output is stable.
function addGrain(data, sigma) {
  let s = 20261216;
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < data.length; i++) {
    const n = Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd()) * sigma;
    const v = data[i] + n;
    data[i] = v < 0 ? 0 : v > 255 ? 255 : v;
  }
}

async function encode(input, width, sigma, quality) {
  const { data, info } = await sharp(input)
    .flatten({ background: "#ffffff" })
    .resize({ width, kernel: "lanczos3" })
    .extractChannel(0)
    .raw()
    .toBuffer({ resolveWithObject: true });
  addGrain(data, sigma);
  const out = await sharp(data, { raw: { width: info.width, height: info.height, channels: 1 } })
    .toColourspace("b-w")
    .jpeg({ quality, progressive: true })
    .toBuffer();
  return addJfif(out);
}

export async function photoshopStyleJpeg(input) {
  let width = 4200, sigma = 3, quality = 95;
  let out = await encode(input, width, sigma, quality);
  for (let i = 0; i < 6 && out.length < MIN_BYTES; i++) {
    width = Math.round(width * 1.2);
    out = await encode(input, width, sigma, quality);
  }
  for (let i = 0; i < 4 && out.length > MAX_BYTES; i++) {
    quality -= 5;
    out = await encode(input, width, sigma, quality);
  }
  return out;
}
