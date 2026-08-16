import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const png = (w, h, rgba) => {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const i = y * (w * 4 + 1) + 1 + x * 4;
      const j = (y * w + x) * 4;
      raw[i] = rgba[j];
      raw[i + 1] = rgba[j + 1];
      raw[i + 2] = rgba[j + 2];
      raw[i + 3] = rgba[j + 3];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body) >>> 0, 0);
    return Buffer.concat([len, body, crc]);
  };
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

const S = 128;
const img = Buffer.alloc(S * S * 4);
const px = (x, y, r, g, b, a = 255) => {
  if (x < 0 || y < 0 || x >= S || y >= S) return;
  const i = (y * S + x) * 4;
  const m = Math.min(1, a);
  img[i] = Math.round(r * m + img[i] * (1 - m));
  img[i + 1] = Math.round(g * m + img[i + 1] * (1 - m));
  img[i + 2] = Math.round(b * m + img[i + 2] * (1 - m));
  img[i + 3] = Math.max(img[i + 3], a);
};
const inCircle = (x, y, cx, cy, r) => (x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r;

const INDIGO = [30, 27, 75];
const INDIGO2 = [46, 42, 110];
const GOLD = [253, 224, 71];

for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    if (inCircle(x + 0.5, y + 0.5, 64, 64, 58)) px(x, y, INDIGO[0], INDIGO[1], INDIGO[2]);
    if (inCircle(x + 0.5, y + 0.5, 64, 64, 58) && !inCircle(x + 0.5, y + 0.5, 74, 56, 40)) px(x, y, GOLD[0], GOLD[1], GOLD[2]);
  }
}
for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    if (inCircle(x + 0.5, y + 0.5, 64, 64, 14)) px(x, y, INDIGO[0], INDIGO[1], INDIGO[2]);
  }
}
const zStrokes = [
  [74, 40, 98, 40], [98, 40, 74, 56], [74, 56, 98, 56],
  [74, 66, 98, 66], [98, 66, 74, 82], [74, 82, 98, 82],
];
for (const [x1, y1, x2, y2] of zStrokes) {
  const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 4);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(x1 + ((x2 - x1) * i) / steps);
    const y = Math.round(y1 + ((y2 - y1) * i) / steps);
    px(x, y, GOLD[0], GOLD[1], GOLD[2], 240);
    px(x + 1, y, GOLD[0], GOLD[1], GOLD[2], 240);
  }
}

const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'icons');
fs.mkdirSync(outDir, { recursive: true });
for (const [size, name] of [[16, 'icon16.png'], [48, 'icon48.png'], [128, 'icon128.png']]) {
  const scaled = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = Math.min(S - 1, Math.floor((x * S) / size));
      const sy = Math.min(S - 1, Math.floor((y * S) / size));
      const si = (sy * S + sx) * 4;
      const di = (y * size + x) * 4;
      scaled[di] = img[si];
      scaled[di + 1] = img[si + 1];
      scaled[di + 2] = img[si + 2];
      scaled[di + 3] = img[si + 3];
    }
  }
  fs.writeFileSync(path.join(outDir, name), png(size, size, scaled));
  console.log('icon: ' + path.join(outDir, name));
}