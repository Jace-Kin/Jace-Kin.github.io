// 诊断脚本（不随站点发布）：检查构建产物里每个脚本是否被 CSP 哈希覆盖。
// 用法：node scripts/check-csp-coverage.mjs dist/index.html
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? 'dist/index.html';
const html = readFileSync(file, 'utf8');

const meta = html.match(/http-equiv="content-security-policy" content="([^"]*)"/);
if (!meta) {
  console.log('NO CSP META FOUND');
  process.exit(0);
}
const hashes = [...meta[1].matchAll(/'sha256-([A-Za-z0-9+/=]+)'/g)].map((m) => m[1]);
const hashSet = new Set(hashes);
console.log('CSP script hashes:');
for (const h of hashes) console.log('  sha256-' + h);

const sha256b64 = (s) => createHash('sha256').update(s, 'utf8').digest('base64');

// 粗粒度提取 <script ...>...</script>（不含 src、不含 ld+json）
const re = /<script([^>]*)>([\s\S]*?)<\/script>/g;
let m;
let i = 0;
console.log('\nscripts in ' + file + ':');
while ((m = re.exec(html))) {
  const attrs = m[1];
  if (/\bsrc=/.test(attrs)) {
    console.log(`  #${i} SKIP (external src) attrs=${attrs.trim()}`);
    i++;
    continue;
  }
  if (/application\/ld\+json/.test(attrs)) {
    console.log(`  #${i} SKIP (ld+json)`);
    i++;
    continue;
  }
  const body = m[2];
  const h = sha256b64(body);
  const covered = hashSet.has(h);
  const preview = body.replace(/\s+/g, ' ').trim().slice(0, 70);
  console.log(`  #${i} ${covered ? 'COVERED ' : 'UNCOVERED'} sha256-${h} attrs="${attrs.trim()}" :: ${preview}`);
  i++;
}

// 同时检查内联 style 是否有 hash 覆盖（style-src 用了 unsafe-inline，通常不需要）
console.log('\nnote: style-src uses unsafe-inline; styles not checked.');
