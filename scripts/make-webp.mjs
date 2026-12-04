#!/usr/bin/env node
// 为站点图片生成 WebP 网页版，原图保留。
//
// 为什么这么做（对比小红书实测数据）：
//   小红书 网页用 WebP / 640px / 平均 57KB；本站原先发 PNG
//   原图（1242×1656，平均 2.4MB），体积差 40 倍，移动端加载慢的主因。
//
// 策略：
//   - 原图（png/jpg）原样保留在原路径，供点击「查看大图」使用
//   - 额外生成同名的 .webp（同分辨率，quality 82），网页用 <picture> 优先加载它
//   - WebP 不存在时回退原图，图片永远不会挂
//
// 扫描范围：public/wechat（公众号导入的正文图与封面）+ public/works
// （作品集封面）。public 下其他目录（头像、分享图等）体积本来就小，
// 不做处理以免无谓地翻倍文件数。
//
// 用法：
//   node scripts/make-webp.mjs            # 全量处理，跳过已存在的
//   node scripts/make-webp.mjs --force    # 强制重新生成
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const PUBLIC = join(ROOT, 'public');
const SCAN_DIRS = ['wechat', 'works'].map((d) => join(PUBLIC, d));
const FORCE = process.argv.includes('--force');
const QUALITY = 82;

const collect = (dir) => {
  const out = [];
  if (!existsSync(dir)) return out;
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(png|jpe?g)$/i.test(p)) out.push(p);
    }
  };
  walk(dir);
  return out;
};

const files = SCAN_DIRS.flatMap(collect);
console.log(`待处理 ${files.length} 张（已存在的 WebP 会跳过，除非 --force）\n`);

let done = 0;
let skipped = 0;
let failed = 0;
let origTotal = 0;
let webpTotal = 0;

for (const file of files) {
  const out = join(dirname(file), `${basename(file, extname(file))}.webp`);
  const origSize = statSync(file).size;
  origTotal += origSize;

  if (!FORCE && existsSync(out)) {
    webpTotal += statSync(out).size;
    skipped++;
    continue;
  }

  try {
    const buf = await sharp(file)
      .webp({ quality: QUALITY, effort: 4 })
      .toBuffer();
    const { writeFileSync } = await import('node:fs');
    writeFileSync(out, buf);
    webpTotal += buf.length;
    done++;
    if (done % 20 === 0) {
      console.log(`  已生成 ${done} 张…`);
    }
  } catch (err) {
    failed++;
    console.log(`  ✗ ${basename(file)}: ${err.message}`);
  }
}

const mb = (n) => (n / 1048576).toFixed(1);
console.log(`\n完成：新生成 ${done}，跳过 ${skipped}，失败 ${failed}`);
console.log(`体积：${mb(origTotal)} MB（原图）→ ${mb(webpTotal)} MB（WebP）`);
if (origTotal > 0) {
  console.log(`压缩率：${((webpTotal / origTotal) * 100).toFixed(1)}%`);
}
process.exit(failed ? 1 : 0);
