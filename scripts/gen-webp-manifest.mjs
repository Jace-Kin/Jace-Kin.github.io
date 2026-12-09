#!/usr/bin/env node
// 生成 WebP 清单与图片尺寸表（构建期由插件和模板读取）。
//
// 为什么需要清单：
// rehype 插件会被打包进 dist/.prerender/chunks，运行时 import.meta.url
// 指向产物目录，用 existsSync 探测 public/ 会全部失败。所以这里在构建
// 前扫一遍 public/wechat，把「哪些图片有 WebP 副本」写成 JSON，插件
// 直接 import 这个 JSON 判断，不依赖运行时文件系统。
//
// 为什么还要尺寸：
// 文章封面和正文图片此前没有 width/height —— 封面只能靠一个猜出来的
// 16/10 比例占位，原图是 2.3:1 的横图就会被压变形；正文图则在加载完成
// 前一瞬间把内容顶下去。这里只读文件头（不解码像素）拿到真实宽高，
// 模板和插件据此写 width/height，CSS 只要 height: auto 就能保持原比例。
//
// 用法（构建前跑）：
//   node scripts/make-webp.mjs && node scripts/gen-webp-manifest.mjs
// 或直接：
//   node scripts/gen-webp-manifest.mjs
import { closeSync, openSync, readSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const PUBLIC = join(ROOT, 'public');
// 与 make-webp.mjs 保持一致：处理 wechat（公众号正文图与封面）和
// works（作品集封面）。
const SCAN_DIRS = ['wechat', 'works'].map((d) => join(PUBLIC, d));
const OUT = join(ROOT, 'src', 'data', 'webp-manifest.json');
const SIZE_OUT = join(ROOT, 'src', 'data', 'image-sizes.json');

// 只读文件头，够判断 WebP 的三种封装：有损 VP8 / 无损 VP8L / 扩展 VP8X
const webpSize = (file) => {
  const fd = openSync(file, 'r');
  const buf = Buffer.alloc(40);
  try {
    readSync(fd, buf, 0, 40, 0);
  } finally {
    closeSync(fd);
  }
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    return null;
  }
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8 ') {
    return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  }
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  if (chunk === 'VP8X') {
    return [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1];
  }
  return null;
};

const webpFiles = [];
const sizes = {};
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      walk(p);
      continue;
    }
    if (extname(p).toLowerCase() !== '.webp') {
      continue;
    }
    // 记录 public 内的 URL 路径（正斜杠）
    const url = '/' + relative(PUBLIC, p).split('\\').join('/');
    webpFiles.push(url);
    const size = webpSize(p);
    if (size) {
      sizes[url] = size;
    }
  }
};

for (const dir of SCAN_DIRS) {
  try {
    walk(dir);
  } catch {
    // 目录不存在就跳过（新项目还没放图时不该让构建失败）
  }
}

if (webpFiles.length === 0) {
  console.log('没有找到 WebP 文件，清单为空');
}

// 用 URL 集合表示，插件里 O(1) 判断
writeFileSync(OUT, JSON.stringify(webpFiles.sort(), null, 0) + '\n', 'utf8');
writeFileSync(SIZE_OUT, JSON.stringify(sizes) + '\n', 'utf8');
console.log(`WebP 清单已生成：${webpFiles.length} 项 → ${relative(ROOT, OUT)}`);
console.log(`图片尺寸：${Object.keys(sizes).length} 项 → ${relative(ROOT, SIZE_OUT)}`);
