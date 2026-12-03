#!/usr/bin/env node
// 把中文文章文件名转成拼音 slug，让 URL 变成可读的英文。
//
// 例：2026-11-18-汐汐夜哭记录-怕黑的那几天2026年11月.md
//   → 2026-11-18-xixi-yeku-jilu-pahei-de-na-jitian-2026nian-11yue.md
//
// 同时同步图片目录名（public/wechat/<slug>）和 frontmatter 里的图片路径。
// 干跑会输出对照表，确认后再加 --apply 执行。
import { readdirSync, renameSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pinyin } from 'pinyin-pro';

const POSTS = 'src/content/posts';
const WECHAT = 'public/wechat';
const apply = process.argv.includes('--apply');

const toSlug = (name) =>
  pinyin(name, { toneType: 'none', type: 'array', nonZh: 'consecutive' })
    .map((s) =>
      s
        .toLowerCase()
        // 拼音里的 ü 系字符（lü/nü/üe 等）转成 v，避免被下面的正则整段丢弃
        .replace(/[üǖǘǚǜ]/g, 'v')
        .replace(/[^a-z0-9]+/g, '-'),
    )
    .filter(Boolean)
    .join('-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '');

const files = readdirSync(POSTS).filter((f) => f.endsWith('.md') && /[\u4e00-\u9fff]/.test(f));
console.log(`待转换: ${files.length} 篇\n`);

const plan = [];
for (const file of files) {
  const base = file.slice(0, -3);
  // 保留日期前缀 2026-11-18-
  const m = base.match(/^(\d{4}-\d{2}-\d{2})-(.+)$/);
  if (!m) { console.log(`跳过（无日期前缀）: ${file}`); continue; }
  const [, date, rest] = m;
  const newBase = `${date}-${toSlug(rest)}`;
  plan.push({ file, base, newBase });
}

for (const p of plan) {
  console.log(`${p.base}\n  → ${p.newBase}`);
}

// 检查重名
const names = new Set();
const dup = [];
for (const p of plan) {
  if (names.has(p.newBase)) dup.push(p.newBase);
  names.add(p.newBase);
}
if (dup.length) {
  console.log(`\n⚠ 重名: ${dup.join(', ')}`);
}

if (!apply) {
  console.log('\n（干跑。确认无误后加 --apply 执行）');
  process.exit(0);
}

console.log('\n=== 执行 ===');
for (const p of plan) {
  const oldMd = join(POSTS, p.file);
  const newMd = join(POSTS, `${p.newBase}.md`);

  // 读内容，替换图片路径里的旧 slug
  let text = readFileSync(oldMd, 'utf8');
  if (text.includes(p.base)) {
    text = text.split(p.base).join(p.newBase);
    writeFileSync(oldMd, text, 'utf8');
  }

  // 重命名文章文件
  if (existsSync(oldMd)) {
    renameSync(oldMd, newMd);
    console.log(`✓ ${p.file} → ${p.newBase}.md`);
  }

  // 重命名图片目录
  const oldDir = join(WECHAT, p.base);
  const newDir = join(WECHAT, p.newBase);
  if (existsSync(oldDir)) {
    renameSync(oldDir, newDir);
    console.log(`  图片目录 → ${p.newBase}`);
  }
}
console.log('\n完成');
