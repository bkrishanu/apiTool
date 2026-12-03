/**
 * Rasterise src/app/icon.svg into favicon.ico (16/32/48) and apple-icon.png (180).
 *   npm run icons
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(__dirname, "..");
const svg = fs.readFileSync(path.join(ROOT, "src/app/icon.svg"));

async function png(size: number, opts: { padding?: number; background?: string } = {}) {
  const pad = opts.padding ?? 0;
  const inner = await sharp(svg, { density: 1024 })
    .resize(size - pad * 2, size - pad * 2)
    .png()
    .toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: opts.background ?? { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: inner, left: pad, top: pad }])
    .png()
    .toBuffer();
}

/** ICO container with embedded PNGs (supported by all modern browsers). */
function ico(images: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const dir = Buffer.alloc(16 * images.length);
  let offset = 6 + dir.length;
  images.forEach((img, i) => {
    const o = i * 16;
    dir.writeUInt8(img.size >= 256 ? 0 : img.size, o);
    dir.writeUInt8(img.size >= 256 ? 0 : img.size, o + 1);
    dir.writeUInt8(0, o + 2);
    dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(img.data.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += img.data.length;
  });
  return Buffer.concat([header, dir, ...images.map((i) => i.data)]);
}

async function main() {
  const sizes = [16, 32, 48];
  const images = await Promise.all(sizes.map(async (size) => ({ size, data: await png(size) })));
  fs.writeFileSync(path.join(ROOT, "src/app/favicon.ico"), ico(images));
  // Apple touch icons should be opaque
  const apple = await sharp(svg, { density: 1024 }).resize(180, 180).flatten({ background: "#0f766e" }).png().toBuffer();
  fs.writeFileSync(path.join(ROOT, "src/app/apple-icon.png"), apple);
  fs.mkdirSync(path.join(ROOT, "public/icons"), { recursive: true });
  for (const size of [192, 512]) fs.writeFileSync(path.join(ROOT, `public/icons/icon-${size}.png`), await png(size));
  fs.writeFileSync(path.join(ROOT, "public/icons/icon-maskable-512.png"), await png(512, { padding: 56, background: "#0f766e" }));
  console.log("Icons written: src/app/favicon.ico, src/app/apple-icon.png, public/icons/*");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
