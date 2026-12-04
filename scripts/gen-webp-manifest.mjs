#!/usr/bin/env node
// 生成 WebP 清单（构建期由插件读取）。
//
// 为什么需要清单：
// rehype 插件会被打包进 dist/.prerender/chunks，运行时 import.meta.url
// 指向产物目录，用 existsSync 探测 public/ 会全部失败。所以这里在构建
// 前扫一遍 public/wechat，把「哪些图片有 WebP 副本」写成 JSON，插件
// 直接 import 这个 JSON 判断，不依赖运行时文件系统。
//
// 用法（构建前跑）：
//   node scripts/make-webp.mjs && node scripts/gen-webp-manifest.mjs
// 或直接：
//   node scripts/gen-webp-manifest.mjs
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, extname, basename, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const PUBLIC = join(ROOT, 'public');
// 与 make-webp.mjs 保持一致：处理 wechat（公众号正文图与封面）和
// works（作品集封面）。
const SCAN_DIRS = ['wechat', 'works'].map((d) => join(PUBLIC, d));
const OUT = join(ROOT, 'src', 'data', 'webp-manifest.json');

const webpFiles = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (extname(p).toLowerCase() === '.webp') {
      // 记录 public 内的 URL 路径（正斜杠）
      webpFiles.push('/' + relative(PUBLIC, p).split('\\').join('/'));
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
console.log(`WebP 清单已生成：${webpFiles.length} 项 → ${relative(ROOT, OUT)}`);
