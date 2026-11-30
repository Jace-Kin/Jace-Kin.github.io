// 诊断脚本（不随站点发布）：对比两版构建产物，剥掉内联脚本与 CSP meta 后
// 逐页比较剩余 HTML，确认脚本重构没有改动页面内容与结构。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const [before, after] = process.argv.slice(2);
if (!before || !after) {
  console.error('usage: node scripts/diff-build.mjs <beforeDir> <afterDir>');
  process.exit(2);
}

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};

// 剥离：CSP meta、所有 <script>…</script>、script 标签本身、astro transition scope id
const normalize = (html) =>
  html
    .replace(/<meta http-equiv="content-security-policy"[^>]*>/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '<script/>')
    .replace(/<script\b[^>]*\/>/g, '<script/>')
    .replace(/data-astro-transition-scope="[^"]*"/g, '')
    // 脚本块整体剔除：本次重构只动了脚本的承载方式与位置，
    // 脚本清单另由 check-csp-coverage.mjs 与 dist 内联脚本审计核对。
    .replace(/<script\/>/g, '')
    // CSS 文件名带内容哈希，风格重构后必然变化
    .replace(/_astro\/BaseLayout\.[A-Za-z0-9_-]+\.css/g, '_astro/BaseLayout.CSS')
    // 基线是用旧版 Astro 构建的，版本号差异不是内容差异
    .replace(/Astro v[\d.]+/g, 'Astro vX')
    .replace(/\s+/g, ' ');

const filesBefore = new Map();
for (const f of walk(before)) filesBefore.set(relative(before, f).replace(/\\/g, '/'), f);
const filesAfter = new Map();
for (const f of walk(after)) filesAfter.set(relative(after, f).replace(/\\/g, '/'), f);

const onlyBefore = [...filesBefore.keys()].filter((k) => !filesAfter.has(k));
const onlyAfter = [...filesAfter.keys()].filter((k) => !filesBefore.has(k));

console.log('files only in BEFORE:', onlyBefore.length ? onlyBefore.join(', ') : '(none)');
console.log('files only in AFTER :', onlyAfter.length ? onlyAfter.join(', ') : '(none)');

let changed = 0;
for (const [rel, beforePath] of filesBefore) {
  const afterPath = filesAfter.get(rel);
  if (!afterPath) continue;
  if (!rel.endsWith('.html')) continue;
  const a = normalize(readFileSync(beforePath, 'utf8'));
  const b = normalize(readFileSync(afterPath, 'utf8'));
  if (a !== b) {
    changed++;
    console.log(`\nDIFF ${rel}`);
    // 找第一处差异的上下文，便于定位
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    console.log('  before: …' + a.slice(Math.max(0, i - 90), i + 140).replace(/\s+/g, ' ') + '…');
    console.log('  after : …' + b.slice(Math.max(0, i - 90), i + 140).replace(/\s+/g, ' ') + '…');
  }
}
console.log('\n' + (changed ? `HTML pages differing: ${changed}` : 'HTML pages identical after stripping scripts'));
