#!/usr/bin/env node
// 去除公众号文章图片的水印。
//
// 水印是公众号平台加的「公众号 · 易呈学业规划」半透明浅灰文字，
// 位置固定在图片右下角。用 sharp 将右下角水印区域替换为图片自身
// 左侧对应区域的像素（图片主体内容通常不延伸到最右下角），
// 实现无痕去除。
//
// 用法：
//   node scripts/strip-watermark.mjs <图片目录> [更多目录...]
//   不传目录时扫描 public/wechat 下全部图片。
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');

// 水印区域占图片的相对比例（右下角）。水印文字「公众号 · 易呈学业规划」
// 位于图片最右下角，且延伸到图片的底边与右边边缘。区域需覆盖到
// 实际边缘（right/bottom 为 0），否则边缘残留水印文字。
const REGION = { width: 0.48, height: 0.18, right: 0, bottom: 0 };

// 收集待处理图片
function collect(dirs) {
  const targets = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(jpe?g|png)$/i.test(extname(p))) targets.push(p);
    }
  };
  if (dirs.length) dirs.forEach(walk);
  else walk(join(ROOT, 'public', 'wechat'));
  return targets;
}

async function strip(file) {
  const image = sharp(file);
  const meta = await image.metadata();
  const w = meta.width;
  const h = meta.height;

  const rw = Math.round(w * REGION.width);
  const rh = Math.round(h * REGION.height);
  const left = w - Math.round(w * REGION.right) - rw;
  const top = h - Math.round(h * REGION.bottom) - rh;

  // 右侧水印区：用左侧镜像区域像素填充。
  // 水印在右下角，其镜像落在左下侧，通常没有水印、内容干净。
  const mirrorLeft = Math.max(0, w - left - rw);
  const mirrorWidth = rw;
  const mirrorTop = top;

  // 取镜像区域作为缓冲
  const mirrorBuffer = await sharp(file)
    .extract({ left: mirrorLeft, top: mirrorTop, width: mirrorWidth, height: rh })
    .png()
    .toBuffer();

  // 在完整图片上合成：将镜像区域覆盖到水印位置
  // 关键：composite 操作在完整图片上进行，结果保持原图尺寸
  const resultBuffer = await sharp(file)
    .composite([{ input: mirrorBuffer, left: left, top: top }])
    .toBuffer();

  // 写回前校验：结果尺寸必须等于原图，否则不写，避免损坏图片
  // （composite 若在裁剪图上进行会把整图写成缩略图）。
  const check = await sharp(resultBuffer).metadata();
  if (check.width !== w || check.height !== h) {
    throw new Error(`尺寸校验失败：结果 ${check.width}x${check.height}，预期 ${w}x${h}`);
  }

  // 写回原文件（保持原格式）。先写临时文件再覆盖，避免直接写
  // 原文件在部分 JPEG 上触发 Windows 写错误。
  const fmt = meta.format === 'jpeg' ? 'jpeg' : 'png';
  const tmp = file + '.tmp';
  await sharp(resultBuffer).toFormat(fmt).toFile(tmp);
  const { renameSync } = await import('node:fs');
  renameSync(tmp, file);
  return { w, h, region: `${left},${top} ${rw}x${rh}` };
}

const dirs = process.argv.slice(2);
const files = collect(dirs);

console.log(`共 ${files.length} 张图片待处理\n`);
let ok = 0;
let fail = 0;
for (const f of files) {
  try {
    const info = await strip(f);
    ok++;
    console.log(`✓ ${f.replace(ROOT + '\\', '')} (${info.w}x${info.h}, 区域 ${info.region})`);
  } catch (e) {
    fail++;
    console.log(`✗ ${f} → ${e.message}`);
  }
}
console.log(`\n完成：成功 ${ok}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
