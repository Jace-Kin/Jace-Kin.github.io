// 诊断脚本（不随站点发布）：抓取线上页面，与本地 dist 归一化后逐页比对，
// 并对每一页跑 CSP 覆盖检查，确认部署产物与本地构建一致。
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const BASE = 'https://jace-kin.github.io';
const OUT = process.argv[2];
if (!OUT) {
  console.error('usage: node scripts/verify-live.mjs <outDir>');
  process.exit(2);
}
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const pages = [
  ['/', 'index.html'],
  ['/about/', 'about/index.html'],
  ['/notes/', 'notes/index.html'],
  ['/archive/', 'archive/index.html'],
  ['/search/', 'search/index.html'],
  ['/posts/2026-11-30-hello/', 'posts/2026-11-30-hello/index.html'],
  ['/tags/博客/', 'tags/博客/index.html'],
  ['/categories/随笔/', 'categories/随笔/index.html'],
  ['/404.html', '404.html'],
];

const normalize = (html) =>
  html
    .replace(/<meta http-equiv="content-security-policy"[^>]*>/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '<script/>')
    .replace(/<script\b[^>]*\/>/g, '<script/>')
    .replace(/data-astro-transition-scope="[^"]*"/g, '')
    .replace(/<script\/>/g, '')
    .replace(/_astro\/BaseLayout\.[A-Za-z0-9_-]+\.css/g, '_astro/BaseLayout.CSS')
    .replace(/Astro v[\d.]+/g, 'Astro vX')
    .replace(/\s+/g, ' ');

let same = 0;
let diff = 0;
const problems = [];

for (const [urlPath, localRel] of pages) {
  const res = await fetch(BASE + encodeURI(urlPath), { headers: { 'cache-control': 'no-cache' } });
  const body = await res.text();
  const saved = join(OUT, localRel.replace(/\//g, '_') + '.html');
  writeFileSync(saved, body);

  const title = (body.match(/<title>([^<]*)<\/title>/) || [, '?'])[1];
  const is404Page = /页面不存在/.test(title);
  if (res.status !== 200 || (is404Page && urlPath !== '/404.html')) {
    problems.push(`${urlPath} → HTTP ${res.status} title="${title}"`);
  }

  // CSP 覆盖
  let cov = '';
  try {
    cov = execFileSync('node', ['scripts/check-csp-coverage.mjs', saved], { encoding: 'utf8' });
  } catch (e) {
    cov = String(e.stdout || e.message);
  }
  const uncovered = (cov.match(/UNCOVERED/g) || []).length;

  // 与本地产物比对
  let verdict;
  try {
    const local = normalize(readFileSync(join('dist', localRel), 'utf8'));
    const live = normalize(body);
    if (local === live) {
      verdict = 'SAME';
      same++;
    } else {
      verdict = 'DIFF';
      diff++;
      let i = 0;
      while (i < local.length && i < live.length && local[i] === live[i]) i++;
      problems.push(
        `${urlPath} DIFF\n    live : ...${live.slice(Math.max(0, i - 80), i + 160)}...\n    local: ...${local.slice(Math.max(0, i - 80), i + 160)}...`,
      );
    }
  } catch (e) {
    verdict = 'NO_LOCAL';
    problems.push(`${urlPath} local missing: ${e.message}`);
  }

  console.log(
    `${String(res.status).padEnd(4)} UNCOVERED=${uncovered}  ${verdict.padEnd(8)} ${urlPath}  "${title}"`,
  );
}

console.log(`\nsame=${same} diff=${diff}`);
if (problems.length) {
  console.log('\nPROBLEMS:');
  for (const p of problems) console.log('  - ' + p);
  process.exitCode = 1;
} else {
  console.log('ALL LIVE PAGES MATCH LOCAL BUILD');
}
