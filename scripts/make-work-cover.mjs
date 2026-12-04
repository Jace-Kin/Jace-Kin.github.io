#!/usr/bin/env node
// 生成「产业数据平台」的作品封面（public/works/industry-data-platform/cover.webp）。
//
// 为什么单独一个脚本，而不是手画一张图放进去：
//   这张封面上的每个数字和文案都来自产品仓库的真实数据（行业数、论文数、
//   政策数、图谱关系数）。手画图会随产品演进而失真，重跑本脚本即可刷新。
//
// 设计依据（不在本仓库，取自姊妹项目 industry-data-platform）：
//   - 配色/网格/圆角等设计令牌 → src/styles/global.css（「情报终端」主题）
//   - 主标题写法（描边黑箱 + 渐变透视台 + 终端光标）→ src/pages/HomePage.tsx
//   - 四个模块名 → src/components/NavRail.tsx 与 src/i18n/locales/zh-CN.json
//   - 行业数 → server/src/config/industryTaxonomy.ts
//   - 论文/政策数 → SQLite（articles / policy_articles 表，需 better-sqlite3）
//   - 图谱节点/关系数 → data/knowledge_graph_snapshot.json
//
// 取不到真实数据时的策略：绝不编造数字。对应统计项显示 --，并在 stderr 说明，
// 让「数据是旧的/缺失的」这件事在命令行就能看见，不至于悄悄上线一个假数字。
//
// 渲染约束（重要，改样式前先读）：
//   首页主卡按 aspect-ratio 2/1 显示、实际宽度约 364px，源图 1280 宽会被
//   缩到约 0.284 倍。因此可读内容全部控制在中央 2:1 安全区，且字号按该
//   缩放比反推（源图 40px → 缩略图约 11px，是下限）。
//
// 用法：
//   node scripts/make-work-cover.mjs                    # 读数据 → 渲染 → 写 WebP
//   node scripts/make-work-cover.mjs --out /tmp/x.webp  # 换输出路径
//   node scripts/make-work-cover.mjs --data-dir <path>  # 指定产品仓库位置
//   node scripts/make-work-cover.mjs --keep-html        # 保留中间 HTML 供调试
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const DEFAULT_OUT = join(ROOT, 'public/works/industry-data-platform/cover.webp');
// 产品仓库默认位置：与本仓库同级。可用 --data-dir 覆盖。
const DEFAULT_DATA_DIR = join(ROOT, '..', 'industry-data-platform');

const argv = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const OUT = resolve(argOf('--out', DEFAULT_OUT));
const DATA_DIR = resolve(argOf('--data-dir', DEFAULT_DATA_DIR));
const KEEP_HTML = argv.includes('--keep-html');

// ---------- 依赖：playwright / sharp ----------
// 两者都不是本仓库的直接依赖（静态博客不需要浏览器和图像库）。
// 依次尝试：本仓库 → 产品仓库 → 报错并给出可操作的提示。
const loadDep = (name) => {
  const roots = [
    join(ROOT, 'package.json'),
    join(DATA_DIR, 'package.json'),
  ];
  for (const from of roots) {
    if (!existsSync(from)) continue;
    try {
      return createRequire(from)(name);
    } catch {
      /* 试下一个 */
    }
  }
  // 直接退出而不是抛异常：这里失败是环境问题，不是脚本 bug，
  // 打印一屏调用栈只会盖住真正该看的那两行安装提示。
  process.stderr.write(
    `\n无法加载依赖 ${name}。它是生成封面所需的运行时依赖，静态博客本身不需要它。\n` +
      `请任选其一安装后重跑：\n` +
      `  cd "${ROOT}" && npm i -D ${name}\n` +
      `  cd "${DATA_DIR}" && npm i -D ${name}\n` +
      `（若 ${name} 已装在别处，用 --data-dir 指向那个项目）\n`,
  );
  process.exit(1);
};

// ---------- 取真实数据 ----------
const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
};

// 行业数：taxonomy 里的 id 条数（这是「监测哪些行业」的唯一来源）
const readIndustryCount = () => {
  const p = join(DATA_DIR, 'server/src/config/industryTaxonomy.ts');
  if (!existsSync(p)) return null;
  const src = readFileSync(p, 'utf8');
  const ids = [...src.matchAll(/^\s+id:\s*'([^']+)'/gm)].map((m) => m[1]);
  return ids.length || null;
};

// 论文/政策数：只读打开 SQLite。数据库可能有几个 GB，且可能被产品进程占用，
// 因此：readonly + fileMustExist，失败就返回 null（不阻塞封面生成）。
const readDbCounts = () => {
  const dbPath = join(DATA_DIR, 'data/industry_data.db');
  if (!existsSync(dbPath)) return null;
  let BetterSqlite3;
  try {
    BetterSqlite3 = createRequire(join(DATA_DIR, 'server/package.json'))('better-sqlite3');
  } catch {
    process.stderr.write('  提示：未找到 better-sqlite3，跳过论文/政策计数\n');
    return null;
  }
  try {
    const db = new BetterSqlite3(dbPath, { readonly: true, fileMustExist: true });
    const one = (sql) => {
      try {
        return db.prepare(sql).get()?.c ?? null;
      } catch {
        return null;
      }
    };
    const counts = {
      articles: one('select count(*) c from articles'),
      policies: one('select count(*) c from policy_articles'),
    };
    db.close();
    return counts;
  } catch (e) {
    process.stderr.write(`  提示：读取数据库失败（${e.message}），跳过论文/政策计数\n`);
    return null;
  }
};

// 图谱规模：节点数与边数
const readGraphStats = () => {
  const j = readJson(join(DATA_DIR, 'data/knowledge_graph_snapshot.json'));
  if (!j) return null;
  return {
    nodes: j.stats?.nodeCount ?? j.nodes?.length ?? null,
    edges: j.stats?.edgeCount ?? j.edges?.length ?? null,
  };
};

const fmt = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : '--');

const industryCount = readIndustryCount();
const dbCounts = readDbCounts();
const graph = readGraphStats();

const data = {
  industries: industryCount,
  articles: dbCounts?.articles ?? null,
  policies: dbCounts?.policies ?? null,
  nodes: graph?.nodes ?? null,
  edges: graph?.edges ?? null,
};

process.stdout.write('数据来源检查：\n');
process.stdout.write(`  行业数        ${fmt(data.industries)}  (industryTaxonomy.ts)\n`);
process.stdout.write(`  论文数        ${fmt(data.articles)}  (SQLite articles)\n`);
process.stdout.write(`  政策数        ${fmt(data.policies)}  (SQLite policy_articles)\n`);
process.stdout.write(`  图谱节点/关系  ${fmt(data.nodes)} / ${fmt(data.edges)}  (knowledge_graph_snapshot.json)\n`);
if (Object.values(data).some((v) => v === null)) {
  process.stderr.write('  警告：有统计项取不到真实值，封面将显示 -- 而不是编造数字\n');
}

// ---------- 构建封面 HTML ----------
// 说明：HTML 内联而不拆模板文件，是因为它只服务于这一个封面，
// 且需要与数据紧邻以便对照修改。设计令牌的注释标注了产品侧出处。
const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
/* 设计令牌逐条取自 industry-data-platform/src/styles/global.css（「情报终端」主题）
   缩略图约束：首页主卡实际约 364px 宽（1280 * 0.284），
   源图 <40px 的元素缩下去会糊，所以可读层只放 ≥40px 的内容。 */
:root{
  --brand:#00E5A0; --accent:#2CC9EE; --warn:#FFB224;
  --bg:#0A0E14; --panel:#10161F;
  --t1:#E2E8F0; --t2:#94A3B3; --t3:#5E6E7E;
  --bd:#1C2632; --bd2:#263442;
  --grid:rgba(0,229,160,.045);
  --aur1:rgba(0,229,160,.07); --aur2:rgba(44,201,238,.06);
  --mono:'JetBrains Mono','Cascadia Mono',Consolas,monospace;
  --sans:'IBM Plex Sans','Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;
}
*{box-sizing:border-box;margin:0;padding:0;}
html,body{width:1280px;height:800px;overflow:hidden;}
body{font-family:var(--sans);color:var(--t1);-webkit-font-smoothing:antialiased;}

/* .deck-root 背景：极光 + 28px 网格，原样搬运 */
.stage{
  position:relative;width:1280px;height:800px;display:flex;flex-direction:column;
  background-color:var(--bg);
  background-image:
    radial-gradient(52% 42% at 10% 0%, var(--aur1) 0%, transparent 62%),
    radial-gradient(46% 38% at 90% 100%, var(--aur2) 0%, transparent 62%),
    linear-gradient(var(--grid) 1px, transparent 1px),
    linear-gradient(90deg, var(--grid) 1px, transparent 1px);
  background-size:auto,auto,28px 28px,28px 28px;
}

/* 顶栏：纯氛围层，缩略图上看不清属预期 */
.statusbar{
  flex-shrink:0;height:54px;display:flex;align-items:center;gap:14px;padding:0 56px;
  border-bottom:1px solid var(--bd);
  font-family:var(--mono);font-size:19px;letter-spacing:.05em;color:var(--t3);
}
.dot{width:8px;height:8px;border-radius:50%;background:var(--brand);
  box-shadow:0 0 10px var(--brand);flex-shrink:0;}
.statusbar b{color:var(--t1);font-weight:600;}
.statusbar .sep{color:var(--bd2);}
.statusbar .ok b{color:var(--brand);}
.statusbar .warn b{color:var(--warn);}

.main{flex:1;display:flex;flex-direction:column;justify-content:center;padding:0 56px;}

.eyebrow{
  display:inline-flex;align-items:center;gap:12px;width:fit-content;
  font-family:var(--mono);font-size:22px;letter-spacing:.18em;
  text-transform:uppercase;color:var(--brand);margin-bottom:24px;
}
.eyebrow::before{content:'';width:10px;height:10px;border-radius:50%;
  background:var(--brand);box-shadow:0 0 16px var(--brand);}

/* 主标题：复刻 HomePage.tsx 的写法（描边「黑箱」+ 渐变「透视台」+ 终端光标） */
.title{
  font-size:126px;font-weight:700;line-height:1;letter-spacing:-.045em;
  color:var(--t1);margin-bottom:38px;
}
.title .outline{color:transparent;-webkit-text-stroke:3px var(--brand);
  position:relative;margin:0 .04em;}
.title .outline::before,.title .outline::after{
  content:'';position:absolute;width:.26em;height:.26em;
  border-style:solid;border-color:var(--accent);opacity:.95;}
.title .outline::before{top:-.1em;left:-.12em;border-width:3.5px 0 0 3.5px;}
.title .outline::after{bottom:-.08em;right:-.12em;border-width:0 3.5px 3.5px 0;}
.title .grad{
  background:linear-gradient(115deg,var(--brand) 15%,var(--accent) 90%);
  -webkit-background-clip:text;background-clip:text;
  -webkit-text-fill-color:transparent;}
/* 产品里光标是闪动实心块；静态图里实心块会被误读成遮挡/色块瑕疵，
   故收窄成插入符竖线，保留终端语义。 */
.title .cursor{
  display:inline-block;width:.07em;height:.74em;margin-left:.09em;
  background:var(--brand);box-shadow:0 0 22px rgba(0,229,160,.75);
  transform:translateY(.05em);}

/* 四模块：真实模块名，52px → 缩略图约 14.8px */
.modules{display:flex;gap:16px;margin-bottom:38px;}
.mod{
  flex:1;display:flex;flex-direction:column;gap:8px;
  padding:22px 24px 24px;
  background:var(--panel);border:1px solid var(--bd);
  border-radius:8px;position:relative;overflow:hidden;
}
.mod::before{content:'';position:absolute;top:0;left:0;right:0;height:4px;background:var(--c);}
.mod__top{display:flex;align-items:center;margin-bottom:4px;}
.mod__idx{font-family:var(--mono);font-size:22px;letter-spacing:.1em;color:var(--t3);}
.mod__icon{color:var(--c);display:flex;margin-left:auto;}
.mod__name{font-size:52px;font-weight:700;letter-spacing:-.025em;color:var(--t1);line-height:1.08;}

/* 底部数据：数字与单位同字号同基线，单位用 --t2，
   避免「白数字 + 灰小字」的割裂，缩略图上能整句连读。 */
.stats{
  display:flex;align-items:baseline;flex-wrap:nowrap;gap:0;
  border-top:1px solid var(--bd);padding-top:24px;
  font-family:var(--mono);
}
.stat{display:flex;align-items:baseline;gap:6px;white-space:nowrap;font-size:40px;}
/* 显式竖线分隔：比空格稳，缩略图上不会连成一串 */
.stat + .stat{padding-left:30px;margin-left:30px;border-left:1px solid var(--bd2);}
.stat__val{font-weight:700;color:var(--t1);font-variant-numeric:tabular-nums;line-height:1;}
.stat__val--brand{color:var(--brand);}
.stat__unit{color:var(--t2);font-weight:400;}
</style>
</head>
<body>
<div class="stage">

  <div class="statusbar">
    <span class="dot"></span>
    <span class="ok"><b>SYS.ONLINE</b></span>
    <span class="sep">///</span>
    <span>行业监测 <b>${fmt(data.industries)}</b></span>
    <span class="sep">///</span>
    <span>七维模型 <b>POL·IND·TEC·CAP·POP·GEO·CST</b></span>
    <span class="sep">///</span>
    <span class="warn">内测中</span>
  </div>

  <div class="main">
    <span class="eyebrow">Industry Intelligence // 2026</span>

    <h1 class="title">行业<span class="outline">黑箱</span><span class="grad">透视台</span><span class="cursor"></span></h1>

    <div class="modules">
      <div class="mod" style="--c:#00E5A0">
        <div class="mod__top">
          <span class="mod__idx">01</span>
          <span class="mod__icon">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M2 12.5h4l2.5-6 3.5 12 2.5-7 2 4h5.5"/>
            </svg>
          </span>
        </div>
        <div class="mod__name">实时监测</div>
      </div>

      <div class="mod" style="--c:#2CC9EE">
        <div class="mod__top">
          <span class="mod__idx">02</span>
          <span class="mod__icon">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <circle cx="12" cy="5" r="2.4"/><circle cx="5" cy="17" r="2.4"/><circle cx="19" cy="17" r="2.4"/>
              <path d="M10.6 7L6.4 14.9M13.4 7l4.2 7.9M7.4 17h9.2"/>
            </svg>
          </span>
        </div>
        <div class="mod__name">知识图谱</div>
      </div>

      <div class="mod" style="--c:#7C8FFF">
        <div class="mod__top">
          <span class="mod__idx">03</span>
          <span class="mod__icon">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5 5-2z"/>
            </svg>
          </span>
        </div>
        <div class="mod__name">产业洞察</div>
      </div>

      <div class="mod" style="--c:#4DEBB8">
        <div class="mod__top">
          <span class="mod__idx">04</span>
          <span class="mod__icon">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 3l1.7 4.6L18 9.3l-4.3 1.7L12 15.6l-1.7-4.6L6 9.3l4.3-1.7L12 3z"/>
              <path d="M17.5 15l.9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9.9-2.4z"/>
            </svg>
          </span>
        </div>
        <div class="mod__name">小易 AI</div>
      </div>
    </div>

    <div class="stats">
      <div class="stat"><span class="stat__val">${fmt(data.industries)}</span><span class="stat__unit">个行业</span></div>
      <div class="stat"><span class="stat__val">${fmt(data.articles)}</span><span class="stat__unit">篇论文</span></div>
      <div class="stat"><span class="stat__val">${fmt(data.policies)}</span><span class="stat__unit">条政策</span></div>
      <div class="stat"><span class="stat__val stat__val--brand">${fmt(data.edges)}</span><span class="stat__unit">条图谱关系</span></div>
    </div>
  </div>

</div>
</body>
</html>
`;

// ---------- 渲染 ----------
const { chromium } = loadDep('playwright');
const sharp = loadDep('sharp');

// 中间产物（HTML、PNG）一律落临时目录：
// 早先的写法在 --keep-html 时把工作目录设成仓库根，结果中间 PNG 也漏到
// 仓库根，被 git 当成未跟踪文件。渲染产物只该有一个落点，就是 OUT。
const work = mkdtempSync(join(tmpdir(), 'work-cover-'));
// --keep-html 时文件名带 preview，方便在文件管理器里认出来
const htmlPath = join(work, KEEP_HTML ? 'cover.preview.html' : 'cover.html');
writeFileSync(htmlPath, html, 'utf8');

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  await page.goto('file:///' + htmlPath.replace(/\\/g, '/'));

  // 布局自检：任何元素溢出画布就报错，避免悄悄产出一张被裁切的图
  const overflow = await page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.right > 1281 || r.bottom > 801 || r.left < -1 || r.top < -1) {
        bad.push((el.className || el.tagName) + ' @' + [r.left, r.top, r.right, r.bottom].map(Math.round).join(','));
      }
    }
    const clipped = [];
    for (const el of document.querySelectorAll('.title,.mod__name,.stat')) {
      if (el.scrollWidth > Math.ceil(el.clientWidth) + 1) clipped.push(el.className);
    }
    return { bad, clipped };
  });
  if (overflow.bad.length || overflow.clipped.length) {
    throw new Error(
      '布局溢出，已中止（封面会被裁切）：\n' +
        [...overflow.bad, ...overflow.clipped].map((s) => '  ' + s).join('\n'),
    );
  }

  const png = join(work, 'cover.png');
  await page.screenshot({ path: png });
  await sharp(png).resize(1280, 800).webp({ quality: 90, effort: 6 }).toFile(OUT);
} finally {
  await browser.close();
  // --keep-html 时保留 HTML 供调样式，中间 PNG 始终清掉
  if (!KEEP_HTML) rmSync(work, { recursive: true, force: true });
  else rmSync(join(work, 'cover.png'), { force: true });
}

const meta = await sharp(OUT).metadata();
process.stdout.write(`\n已写入 ${OUT.replace(ROOT, '.')} (${meta.width}x${meta.height}, ${meta.format})\n`);
if (KEEP_HTML) process.stdout.write(`调试用 HTML 保留在 ${htmlPath}\n`);
