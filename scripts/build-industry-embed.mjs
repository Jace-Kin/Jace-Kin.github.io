#!/usr/bin/env node
// 生成「产业数据平台」首页的静态嵌入版。
//
// 为什么需要这一步：
//   作品页的封面规则是「直接展示作品首页源码」。产业平台还没有公网地址，
//   它的前端仓库又是私有的，没法像其它作品那样用 iframe 指向线上站点。
//   这里就用它自己的前端源码构建一份静态站，挂在博客的 /embed/industry/ 下，
//   作品页再 iframe 它 —— 跑起来的仍然是项目首页那套代码。
//
// 做的事：
//   1. 用相邻仓库的前端源码 vite build（base=/embed/industry/）
//   2. 首页要的统计接口烤成静态 JSON（node:sqlite 直接读它的 SQLite）
//   3. Google Fonts 自托管化（博客 CSP 只允许 'self'，外部字体会被拦）
//   4. 产物落到 public/embed/industry/
//
// 相邻仓库不在时安静跳过 —— 博客 CI 上没有那个仓库也要能构建。
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SIBLING = resolve(process.env.INDUSTRY_REPO ?? join(ROOT, '..', 'industry-data-platform'));
const BASE = '/embed/industry/';
const TMP = join(SIBLING, '.tmp-embed-build');
const OUT = join(ROOT, 'public', 'embed', 'industry');

const log = (message) => process.stdout.write(`${message}\n`);

if (!existsSync(join(SIBLING, 'package.json'))) {
  log('embed:industry 跳过（相邻仓库不存在）');
  process.exit(0);
}

// ---------- 1. 构建 ----------
const viteBin = join(SIBLING, 'node_modules', 'vite', 'bin', 'vite.js');
if (!existsSync(viteBin)) {
  log('embed:industry 跳过（相邻仓库没装依赖）');
  process.exit(0);
}

rmSync(TMP, { recursive: true, force: true });
const build = spawnSync(
  process.execPath,
  [viteBin, 'build', `--base=${BASE}`, `--outDir=${TMP}`, '--emptyOutDir'],
  { cwd: SIBLING, stdio: 'inherit' },
);
if (build.status !== 0) {
  log('embed:industry 跳过（构建失败）');
  process.exit(0);
}

// ---------- 2. 首页统计：读它的 SQLite，烤成静态 JSON ----------
const writeStats = async () => {
  const dbPath = join(SIBLING, 'data', 'industry_data.db');
  if (!existsSync(dbPath)) return;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const row = db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM articles WHERE is_retired = 0 AND source IN (
             'nature','quanta','sciadv','neurips','cvpr','computerSociety',
             'ccj','cssci','tsinghua','naturechina','crossrefPub','openalexPapers','topConferences'
           )) AS articleCount,
           (SELECT COUNT(*) FROM (
             SELECT source AS key FROM articles WHERE is_retired = 0
             UNION SELECT source_key FROM frontier_articles
             UNION SELECT sourceKey FROM policy_articles
             UNION SELECT source FROM cached_data WHERE substr(source, 1, 2) != '__'
           )) AS sourceCount,
           (SELECT COUNT(*) FROM frontier_articles) AS frontierCount,
           (SELECT COUNT(*) FROM policy_articles) AS policyCount,
           (SELECT MAX(syncTime) FROM sync_log WHERE status IN ('success','partial') AND recordCount > 0) AS lastUpdatedAt`,
      )
      .get();
    db.close();

    const stats = {
      academicArticles: row.articleCount,
      dataSources: row.sourceCount,
      dimensions: 5,
      frontierArticles: row.frontierCount,
      policyArticles: row.policyCount,
      updatedAt: row.lastUpdatedAt,
    };
    const dir = join(TMP, 'api', 'insight');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'homepage-stats'), JSON.stringify({ success: true, data: stats }));
    log(`embed:industry 统计已烤入（${stats.academicArticles} 篇学术论文）`);

    // 监控总览在服务端是跨十几张表的聚合，静态版给空数组：
    // 前端自己会退回内置占位（41 个行业 / 0 条预警），不会编造数字。
    const monitoring = join(TMP, 'api', 'monitoring');
    mkdirSync(monitoring, { recursive: true });
    writeFileSync(
      join(monitoring, 'overview'),
      JSON.stringify({ success: true, data: { industries: [], alerts: [] } }),
    );

    // 首页挂载的 AI 组件会 GET /api/chat/models；给个空列表，
    // 避免静态嵌入版在控制台刷 404（AI 面板本身在封面里不可点）。
    const chat = join(TMP, 'api', 'chat');
    mkdirSync(chat, { recursive: true });
    writeFileSync(join(chat, 'models'), JSON.stringify({ models: [] }));
  } catch (error) {
    log(`embed:industry 统计跳过：${error.message}`);
  }
};
await writeStats();

// ---------- 3. 字体自托管 ----------
const FONT_CSS =
  'https://fonts.googleapis.com/css2?family=Inter:wght@100..900&family=JetBrains+Mono:wght@400;500;600&display=swap';

const selfHostFonts = async () => {
  const indexPath = join(TMP, 'index.html');
  let html = readFileSync(indexPath, 'utf8');
  if (!html.includes('fonts.googleapis.com')) return;

  const ua =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
  const cssRes = await fetch(FONT_CSS, { headers: { 'user-agent': ua } });
  if (!cssRes.ok) throw new Error(`字体 CSS ${cssRes.status}`);
  let css = await cssRes.text();

  const fontDir = join(TMP, 'fonts');
  mkdirSync(fontDir, { recursive: true });
  const urls = [...new Set([...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map((m) => m[1]))];
  let count = 0;
  for (const url of urls) {
    const name = url.split('/').slice(-2).join('-');
    const res = await fetch(url, { headers: { 'user-agent': ua } });
    if (!res.ok) continue;
    writeFileSync(join(fontDir, name), Buffer.from(await res.arrayBuffer()));
    css = css.replaceAll(url, `./fonts/${name}`);
    count += 1;
  }
  writeFileSync(join(TMP, 'fonts.css'), css);

  html = html
    .replace(/<link rel="preconnect" href="https:\/\/fonts\.[^>]*>/g, '')
    .replace(/<link[^>]*fonts\.googleapis\.com[^>]*>/g, '<link rel="stylesheet" href="./fonts.css" />');
  writeFileSync(indexPath, html);
  log(`embed:industry 字体已自托管（${count} 个文件）`);
};

await selfHostFonts().catch((error) => {
  log(`embed:industry 字体跳过：${error.message}`);
});

// ---------- 3.5 作品封面专用样式 ----------
// 这份嵌入只给博客作品页封面用：只展示首页主内容，隐藏应用自己的左侧导航栏，
// 避免封面里出现第二套导航。直接写进构建后的 index.html，不动项目源码。
const EMBED_COVER_STYLE = `
    <style id="embed-cover">
      /* 作品页封面只展示首页主内容：隐藏左侧应用导航栏 */
      .deck-rail { display: none !important; }
    </style>
`;

const injectEmbedCoverStyle = () => {
  const indexPath = join(TMP, 'index.html');
  let html = readFileSync(indexPath, 'utf8');
  if (html.includes('id="embed-cover"')) return;
  html = html.replace('</head>', `${EMBED_COVER_STYLE}  </head>`);
  writeFileSync(indexPath, html);
  log('embed:industry 已注入封面样式（隐藏左侧导航栏）');
};
injectEmbedCoverStyle();

// ---------- 4. 落到 public ----------
rmSync(OUT, { recursive: true, force: true });
mkdirSync(dirname(OUT), { recursive: true });
cpSync(TMP, OUT, { recursive: true });
rmSync(TMP, { recursive: true, force: true });
log('embed:industry 已生成 public/embed/industry');
