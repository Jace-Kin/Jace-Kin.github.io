// 生成纸张噪点贴图 public/grain.png。
//
// 为什么不用 CSS 里的 data: SVG：站点的 CSP 是 img-src 'self' https:，
// data: 图片会被拦截；为一张装饰贴图放宽 CSP 不值得。
// 为什么不用内联 <svg filter>：feTurbulence 会按元素尺寸（整屏）栅格化，
// 每次路由切换都要重算；64×64 的位图贴图只栅格化一次然后平铺。
//
// 灰度值围绕 128 生成，配合 mix-blend-mode: overlay —— 128 是中性灰，
// 不改变底色明度，只在两侧制造明暗颗粒，亮暗主题都能用。
//
//   node scripts/make-grain.mjs

import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const SIZE = 64;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = (buffer) => {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
};

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 0; // color type: grayscale
ihdr[10] = 0; // compression
ihdr[11] = 0; // filter
ihdr[12] = 0; // interlace

// xorshift32：确定性噪声，重跑脚本得到同一张贴图。
let seed = 0x9e3779b9;
const random = () => {
  seed ^= seed << 13;
  seed >>>= 0;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  seed >>>= 0;
  return seed / 0xffffffff;
};

const raw = Buffer.alloc(SIZE * (SIZE + 1));
for (let y = 0; y < SIZE; y += 1) {
  const row = y * (SIZE + 1);
  raw[row] = 0; // filter: none
  for (let x = 0; x < SIZE; x += 1) {
    raw[row + 1 + x] = Math.round(128 + (random() - 0.5) * 96);
  }
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

writeFileSync(resolve(root, 'public/grain.png'), png);
console.log(`grain.png  ${(png.length / 1024).toFixed(1)} KB  ${SIZE}×${SIZE}`);
