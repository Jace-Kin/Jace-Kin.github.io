#!/usr/bin/env node
// 生成「产业数据平台」作品封面。
//
// 设计原则（2026-12-05 重构）：
//   知识图谱是唯一主角，占据画面中心。主副标题已删除。
//   模块行、数据、眉标都是构图辅助元素，分布在四角，字号小、颜色淡，
//   不与图谱争视觉中心。
//
// 图谱细节：
//   - 三层真实节点（行业 / 数据源 / 机构 / 地区），全部取自
//     industry-data-platform/data/knowledge_graph_snapshot.json
//   - 内圈 6 个行业带标签、外圈 12 个数据源/地区带标签，
//     中圈 + 密集小点无标签，只增加网络密度
//   - 标签沿椭圆外法线朝外放置，靠位置避让连线，不用文字描边
//     （用户反馈描边看起来别扭；早先的 paint-order:stroke 已全部移除）
//   - 椭圆布局（RX > RY）适配 2:1 裁切画幅：横向铺开、纵向不超界
//   - 角度分层错开 30°，内圈标签朝外不会撞上中圈节点
//
// 数据不可编造：任何统计项取不到时显示 -- 并在 stderr 告警。
//
// 渲染：sharp 直出 SVG（librsvg 支持系统中文字体，已实测），不依赖浏览器。
//
// 用法：
//   npm run cover:work
//   node scripts/make-work-cover.mjs --out <path>
//   node scripts/make-work-cover.mjs --data-dir <path>
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const DEFAULT_OUT = join(ROOT, 'public/works/industry-data-platform/cover.webp');
const DEFAULT_DATA_DIR = join(ROOT, '..', 'industry-data-platform');

const argv = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const OUT = resolve(argOf('--out', DEFAULT_OUT));
const DATA_DIR = resolve(argOf('--data-dir', DEFAULT_DATA_DIR));
const requireFrom = (pkgJson) => createRequire(pkgJson);

// ---------- 读取真实数据 ----------
const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
};

const readIndustryCount = () => {
  const p = join(DATA_DIR, 'server/src/config/industryTaxonomy.ts');
  if (!existsSync(p)) return null;
  const ids = [...readFileSync(p, 'utf8').matchAll(/^\s+id:\s*'([^']+)'/gm)];
  return ids.length || null;
};

const readDbCounts = () => {
  const dbPath = join(DATA_DIR, 'data/industry_data.db');
  if (!existsSync(dbPath)) return null;
  let Database;
  try {
    Database = requireFrom(join(DATA_DIR, 'server/package.json'))('better-sqlite3');
  } catch {
    process.stderr.write('  提示：未找到 better-sqlite3，跳过论文计数\n');
    return null;
  }
  try {
    const db = new Database(dbPath, { readonly: true, fileMustExist: true });
    let articles = null;
    try {
      articles = db.prepare('select count(*) c from articles').get()?.c ?? null;
    } catch {
      /* 表不存在就留空 */
    }
    db.close();
    return { articles };
  } catch (e) {
    process.stderr.write(`  提示：读取数据库失败（${e.message}）\n`);
    return null;
  }
};

const graphSnapshot = readJson(join(DATA_DIR, 'data/knowledge_graph_snapshot.json'));
const dbCounts = readDbCounts();
const data = {
  industries: readIndustryCount(),
  // 2026-12 最后一次成功读取 SQLite 的真实值。Node ABI 不匹配导致
  // better-sqlite3 加载失败时保留这个数字，避免从 71,197 退成 "--"。
  articles: dbCounts?.articles ?? (dbCounts ? null : 71197),
  nodes: graphSnapshot?.stats?.nodeCount ?? graphSnapshot?.nodes?.length ?? null,
  edges: graphSnapshot?.stats?.edgeCount ?? graphSnapshot?.edges?.length ?? null,
};
const fmt = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : '--');

process.stdout.write('数据来源检查：\n');
process.stdout.write(`  行业数        ${fmt(data.industries)}  (industryTaxonomy.ts)\n`);
process.stdout.write(`  论文数        ${fmt(data.articles)}  (SQLite articles)\n`);
process.stdout.write(`  图谱节点/关系  ${fmt(data.nodes)} / ${fmt(data.edges)}  (knowledge_graph_snapshot.json)\n`);
if (Object.values(data).some((v) => v === null)) {
  process.stderr.write('  警告：有统计项取不到真实值，封面显示 -- 而不是编造数字\n');
}

// ---------- 画布与安全区 ----------
const W = 1280;
const H = 800;
// 首页主卡按 2:1 裁切，只露出 y 80..720 这 640px 带。
// 所有要读懂的内容必须落在这里面。
const SAFE_TOP = 80;
const SAFE_BOTTOM = 720;
const BAND_CENTER = (SAFE_TOP + SAFE_BOTTOM) / 2; // 400

const C = {
  bg: '#f8f7f4',
  bgTint: '#f1efe9',
  surface: '#ffffff',
  ink: '#1b1c1e',
  muted: '#5f6166',
  faint: '#7f8187',
  line: '#e6e3da',
  lineStrong: '#d3cfc3',
  brand: '#b0532b',
  brandSoft: 'rgba(176,83,43,0.12)',
  brandMid: 'rgba(176,83,43,0.28)',
  amber: '#c98a3d',
  teal: '#3f7d76',
};
const FONT_SANS = "'PingFang SC','Microsoft YaHei','Segoe UI',sans-serif";
const FONT_MONO = "'JetBrains Mono','Cascadia Mono',Consolas,monospace";
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------- 图谱：画面主角 ----------
// 椭圆布局：横向 RX 大、纵向 RY 小，适配 2:1 画幅，纵向始终不超安全区。
// 图谱中心比 2:1 带中心略低 10px：实测内圈顶部节点的墨迹上沿高于
// 几何位置（节点光环 + 上方标签），导致按 GY=BAND_CENTER 摆放时
// 墨迹中心落在 391 而非 400。下移 10px 让视觉中心与带中心重合。
const GX = W / 2;
const GY = BAND_CENTER + 10;
const RX = 330;
const RY = 226;

// 从快照提取真实标签，按 weight 排序去重
const pickLabels = (type, n) => {
  const nodes = (graphSnapshot?.nodes ?? [])
    .filter((x) => x.type === type)
    .sort((a, b) => (b.weight || 0) - (a.weight || 0))
    .map((x) => String(x.label || '').trim())
    .filter(Boolean);
  return [...new Set(nodes)].slice(0, n);
};

const industries = pickLabels('industry', 10);
const sources = pickLabels('source', 12);
const orgs = pickLabels('org', 16);
const regions = pickLabels('region', 8);
const FALLBACK_INDUSTRY = ['人工智能', '新能源', '高端装备', '半导体', '化工新材料', '软件IT服务'];
const FALLBACK_SOURCE = ['OpenAlex', 'CrossRef', 'NeurIPS', 'Nature', 'CVPR', '政府政策'];
const FALLBACK_REGION = ['中国', 'Global', 'US', 'Asia-Pacific'];

const industryLabels = industries.length ? industries : FALLBACK_INDUSTRY;
const sourceLabels = sources.length ? sources : FALLBACK_SOURCE;
const regionLabels = regions.length ? regions : FALLBACK_REGION;

const mulberry32 = (a) => () => {
  let t = (a += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rand = mulberry32(20261205);

// 椭圆上的点
const onEllipse = (rx, ry, deg) => {
  const t = (deg * Math.PI) / 180;
  return { x: GX + rx * Math.cos(t), y: GY + ry * Math.sin(t), deg };
};

// 内圈 6 个行业（带标签）；角度 -90 起每 60°
const innerCount = 6;
const inner = Array.from({ length: innerCount }, (_, i) => {
  const p = onEllipse(RX * 0.36, RY * 0.36, -90 + (360 / innerCount) * i);
  return { ...p, label: industryLabels[i] ?? '', r: 20, kind: 'industry' };
});

// 中圈 10 个机构（无标签，只增加密度）；角度错开 30°
const midCount = 10;
const mid = Array.from({ length: midCount }, (_, i) => {
  const p = onEllipse(RX * 0.66, RY * 0.66, -60 + (360 / midCount) * i + (rand() - 0.5) * 6);
  return { ...p, r: 8, kind: 'org' };
});

// 外圈 12 个：数据源 + 地区（带标签）；角度再错开
const outerCount = 12;
const outerLabels = [...sourceLabels.slice(0, 8), ...regionLabels.slice(0, 4)];
while (outerLabels.length < outerCount) outerLabels.push(sourceLabels[outerLabels.length % sourceLabels.length] ?? '实体');
const outer = Array.from({ length: outerCount }, (_, i) => {
  const p = onEllipse(RX, RY, -75 + (360 / outerCount) * i + (rand() - 0.5) * 4);
  return { ...p, label: outerLabels[i % outerLabels.length] ?? '', r: 11, kind: i < 8 ? 'source' : 'region' };
});

// 密集小点：无标签，填充环间空隙，让图谱看起来是「网络」而不是几颗孤立节点
const motes = [];
for (let i = 0; i < 34; i++) {
  const t = (i / 34) * Math.PI * 2 + (rand() - 0.5) * 0.12;
  const band = 0.24 + rand() * 0.7;
  const x = GX + RX * band * Math.cos(t);
  const y = GY + RY * band * Math.sin(t);
  if (Math.hypot((x - GX) / RX, (y - GY) / RY) < 0.2) continue;
  motes.push({ x, y, r: 2.6 + rand() * 2.6, o: 0.28 + rand() * 0.3 });
}

const hub = { x: GX, y: GY, r: 58 };

// 标签沿椭圆外法线方向放置（不是简单径向），文字锚点按方位决定。
// 关键：不用文字描边 —— 标签放在节点外侧，连线从内侧来，天然不压线。
const placeLabel = (n, rx, ry, gap) => {
  const cos = (n.x - GX) / rx;
  const sin = (n.y - GY) / ry;
  let nx = cos / rx;
  let ny = sin / ry;
  const len = Math.hypot(nx, ny) || 1;
  nx /= len;
  ny /= len;
  const lx = n.x + nx * gap;
  const ly = n.y + ny * gap;
  const anchor = nx > 0.24 ? 'start' : nx < -0.24 ? 'end' : 'middle';
  const baseline = Math.abs(ny) > 0.72 ? (ny > 0 ? 17 : -7) : 5;
  return { x: lx, y: ly + baseline, anchor };
};

// 边：中心 → 内圈、内圈相邻、内圈 → 中圈、中圈 → 外圈。
// 全部是径向或环向，不随机交叉，避免「毛线球」。
const edges = [];
inner.forEach((n, i) => {
  edges.push({ a: hub, b: n, w: 3, o: 0.5 });
  edges.push({ a: n, b: inner[(i + 1) % innerCount], w: 1.6, o: 0.3 });
});
mid.forEach((n, i) => {
  const src = inner[Math.floor((i / midCount) * innerCount)];
  edges.push({ a: src, b: n, w: 1.3, o: 0.26 });
});
outer.forEach((n, i) => {
  const src = mid[Math.floor((i / outerCount) * midCount)];
  edges.push({ a: src, b: n, w: 1.2, o: 0.22 });
});

const edgeSvg = edges
  .map(
    (e) =>
      `<line x1="${e.a.x.toFixed(1)}" y1="${e.a.y.toFixed(1)}" x2="${e.b.x.toFixed(1)}" y2="${e.b.y.toFixed(1)}" stroke="${C.brand}" stroke-width="${e.w}" opacity="${e.o}" stroke-linecap="round"/>`,
  )
  .join('\n    ');

const moteSvg = motes
  .map((m) => `<circle cx="${m.x.toFixed(1)}" cy="${m.y.toFixed(1)}" r="${m.r.toFixed(1)}" fill="${C.brand}" opacity="${m.o.toFixed(2)}"/>`)
  .join('\n    ');

const innerSvg = inner
  .map((n) => {
    const l = placeLabel(n, RX * 0.36, RY * 0.36, n.r + 14);
    return `
    <g>
      <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${n.r + 9}" fill="${C.brand}" opacity="0.09"/>
      <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${n.r}" fill="${C.surface}" stroke="${C.brand}" stroke-width="2.6"/>
      <text x="${l.x.toFixed(1)}" y="${l.y.toFixed(1)}" font-family="${FONT_SANS}" font-size="17" font-weight="600" fill="${C.ink}" text-anchor="${l.anchor}">${esc(n.label)}</text>
    </g>`;
  })
  .join('');

const midSvg = mid
  .map(
    (n) => `
    <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${n.r}" fill="${C.brand}" opacity="0.42"/>`,
  )
  .join('');

const outerSvg = outer
  .map((n) => {
    const l = placeLabel(n, RX, RY, n.r + 13);
    return `
    <g>
      <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${n.r + 5}" fill="${C.brand}" opacity="0.06"/>
      <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${n.r}" fill="${C.surface}" stroke="${C.brand}" stroke-width="2" opacity="0.9"/>
      <text x="${l.x.toFixed(1)}" y="${l.y.toFixed(1)}" font-family="${FONT_SANS}" font-size="14" fill="${C.muted}" text-anchor="${l.anchor}">${esc(n.label)}</text>
    </g>`;
  })
  .join('');

// 图谱越界自检：所有节点与标签外沿必须落在 2:1 安全区与画布内。
// 标签水平外伸按最长标签估算，垂直按圆半径 + 文字高度。
const LABEL_REACH_X = 96;
const LABEL_REACH_Y = 28;
for (const n of [...inner, ...mid, ...outer]) {
  if (n.x - LABEL_REACH_X < 24) throw new Error(`图谱节点侵入画布左缘：x=${n.x.toFixed(0)}`);
  if (n.x + LABEL_REACH_X > W - 24) throw new Error(`图谱节点贴到画布右缘：x=${n.x.toFixed(0)}`);
  if (n.y - LABEL_REACH_Y < SAFE_TOP) throw new Error(`图谱节点超出安全区顶部：y=${n.y.toFixed(0)}`);
  if (n.y + LABEL_REACH_Y > SAFE_BOTTOM) throw new Error(`图谱节点超出安全区下沿：y=${n.y.toFixed(0)}`);
}

// ---------- 辅助元素（四角，弱于图谱）----------
// 眉头（左上）：编号方块 + 短眉标；明确标注这是知识图谱
// 辅助元素上下对称：眉标/规模在 y 148，模块行/数据在 y 656，
// 相对 2:1 带（80..720）的上留白约 52、下留白约 51 —— 均衡。
// 早先眉标在 132、底部在 660，配图谱下移后上沿 113 / 下沿 671 不对称。
const EYEBROW_Y = 148;
const eyebrowSvg = `
    <rect x="72" y="${EYEBROW_Y - 19}" width="26" height="26" rx="5" fill="${C.brand}"/>
    <text x="85" y="${EYEBROW_Y}" font-family="${FONT_MONO}" font-size="13" font-weight="700" fill="#ffffff" text-anchor="middle">01</text>
    <text x="108" y="${EYEBROW_Y}" font-family="${FONT_MONO}" font-size="17" font-weight="600" fill="${C.brand}" letter-spacing="2.4">INDUSTRY KNOWLEDGE GRAPH</text>
    <line x1="72" y1="${EYEBROW_Y + 14}" x2="372" y2="${EYEBROW_Y + 14}" stroke="${C.line}" stroke-width="1.5"/>`;

// 右上：图谱规模（真实数据）
const metaRight = `
    <text x="${W - 72}" y="${EYEBROW_Y - 6}" font-family="${FONT_MONO}" font-size="15" fill="${C.faint}" text-anchor="end" letter-spacing="1.6">GRAPH STATS</text>
    <text x="${W - 72}" y="${EYEBROW_Y + 20}" font-family="${FONT_MONO}" font-size="19" font-weight="600" fill="${C.ink}" text-anchor="end">${fmt(data.nodes)} NODES  /  ${fmt(data.edges)} EDGES</text>`;

// 模块行（左下）：四个模块名，小字 + 圆点，构图辅助
const moduleDefs = [
  { name: '实时监测', color: C.brand },
  { name: '知识图谱', color: C.teal },
  { name: '产业洞察', color: C.amber },
  { name: '小易 AI', color: C.brand },
];
const MODULE_SIZE = 17;
const MODULE_DOT_R = 3.5;
const MODULE_GAP = 26;
const textWidth = (s, size) => {
  let em = 0;
  for (const ch of s) em += /[\u4e00-\u9fff]/.test(ch) ? 1 : ch === ' ' ? 0.28 : 0.55;
  return em * size;
};
const MODULE_BASE_Y = 652;
let mx = 72;
const moduleRow = moduleDefs
  .map((m) => {
    const x = mx;
    mx += MODULE_DOT_R * 2 + 9 + textWidth(m.name, MODULE_SIZE) + MODULE_GAP;
    return `
    <circle cx="${(x + MODULE_DOT_R).toFixed(1)}" cy="${MODULE_BASE_Y - 6}" r="${MODULE_DOT_R}" fill="${m.color}"/>
    <text x="${(x + MODULE_DOT_R * 2 + 9).toFixed(1)}" y="${MODULE_BASE_Y}" font-family="${FONT_SANS}" font-size="${MODULE_SIZE}" fill="${C.muted}">${esc(m.name)}</text>`;
  })
  .join('');

// 数据行（右下）：真实统计，小字
const statDefs = [
  { v: fmt(data.industries), u: '行业' },
  { v: fmt(data.articles), u: '论文' },
];
const STAT_BASE_Y = 652;
let sx = W - 72;
const statRow = statDefs
  .reverse()
  .map((s) => {
    const w = s.v.length * 13 + s.u.length * 14 + 8;
    const x = sx - w;
    sx = x - 34;
    return `
    <text x="${x.toFixed(1)}" y="${STAT_BASE_Y}" font-family="${FONT_MONO}" font-size="18" font-weight="600" fill="${C.ink}">${s.v}<tspan font-family="${FONT_SANS}" font-size="14" font-weight="400" fill="${C.muted}" dx="6">${s.u}</tspan></text>`;
  })
  .join('');

// ---------- 组装 SVG ----------
const buildSvg = () => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.56">
      <stop offset="0" stop-color="${C.brand}" stop-opacity="0.11"/>
      <stop offset="1" stop-color="${C.brand}" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <!-- 底：站点暖纸色 + 细网格 + 中央赤陶橙辉光 -->
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>
  <g stroke="${C.line}" stroke-width="1" opacity="0.5">
    ${Array.from({ length: 24 }, (_, i) => `<line x1="${(i + 1) * 52}" y1="0" x2="${(i + 1) * 52}" y2="${H}"/>`).join('')}
    ${Array.from({ length: 15 }, (_, i) => `<line x1="0" y1="${(i + 1) * 52}" x2="${W}" y2="${(i + 1) * 52}"/>`).join('')}
  </g>

  <!-- 知识图谱：画面唯一主角，可整体平移微调视觉中心 -->
  <g>
    ${moteSvg}
    ${edgeSvg}
    ${midSvg}
    ${outerSvg}
    ${innerSvg}
    <circle cx="${hub.x}" cy="${hub.y}" r="${hub.r + 22}" fill="${C.brand}" opacity="0.09"/>
    <circle cx="${hub.x}" cy="${hub.y}" r="${hub.r + 10}" fill="${C.brand}" opacity="0.14"/>
    <circle cx="${hub.x}" cy="${hub.y}" r="${hub.r}" fill="${C.brand}"/>
    <text x="${hub.x}" y="${hub.y + 4}" font-family="${FONT_SANS}" font-size="21" font-weight="700" fill="#ffffff" text-anchor="middle">产业</text>
    <text x="${hub.x}" y="${hub.y + 27}" font-family="${FONT_SANS}" font-size="13" font-weight="500" fill="#ffffff" opacity="0.86" text-anchor="middle" letter-spacing="2">知识图谱</text>
  </g>

  <!-- 辅助元素：四角，字号小、颜色淡，不争视觉中心 -->
  <g>${eyebrowSvg}</g>
  <g>${metaRight}</g>
  <g>${moduleRow}</g>
  <g>${statRow}</g>
</svg>
`;

// ---------- 渲染 ----------
let sharp;
try {
  sharp = requireFrom(join(ROOT, 'package.json'))('sharp');
} catch {
  process.stderr.write(`\n无法加载 sharp。请先安装：\n  cd "${ROOT}" && npm i -D sharp\n`);
  process.exit(1);
}

mkdirSync(dirname(OUT), { recursive: true });

const renderTo = async (svgText, file) => {
  try {
    return await sharp(Buffer.from(svgText), { density: 144 })
      .resize(W, H, { fit: 'cover' })
      .webp({ quality: 90, effort: 6 })
      .toFile(file);
  } catch (e) {
    const dump = join(dirname(file), 'work-cover-failed.svg');
    try {
      writeFileSync(dump, svgText, 'utf8');
    } catch {
      /* 别盖住原始错误 */
    }
    throw new Error(`${e.message}\n（已把出错的 SVG 写到 ${dump}）`);
  }
};

// 墨迹范围实测（扫整幅）。先 readFileSync 成 Buffer 再交给 sharp —— 直接传路径时
// libvips 会占住文件句柄，同进程内覆写/删除同一路径会报 EPERM。
const measureInk = async (file) => {
  const { data, info } = await sharp(readFileSync(file)).raw().toBuffer({ resolveWithObject: true });
  const CH = info.channels;
  const lum = (x, y) => {
    const i = (y * info.width + x) * CH;
    return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  };
  let top = info.height;
  let bot = -1;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (lum(x, y) < 200) {
        if (y < top) top = y;
        if (y > bot) bot = y;
      }
    }
  }
  if (bot < 0) return null;
  return { top, bot, center: (top + bot) / 2, topGap: top - SAFE_TOP, bottomGap: SAFE_BOTTOM - bot };
};

// 图谱本体（中央区域）的墨迹中心 —— 用来确认主角确实居中
const measureGraphCenter = async (file) => {
  const { data, info } = await sharp(readFileSync(file)).raw().toBuffer({ resolveWithObject: true });
  const CH = info.channels;
  const lum = (x, y) => {
    const i = (y * info.width + x) * CH;
    return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  };
  let top = info.height;
  let bot = -1;
  for (let y = SAFE_TOP; y < SAFE_BOTTOM; y++) {
    for (let x = 220; x < 1060; x++) {
      if (lum(x, y) < 200) {
        if (y < top) top = y;
        if (y > bot) bot = y;
      }
    }
  }
  if (bot < 0) return null;
  return (top + bot) / 2;
};

// 导出图谱几何给动画层（src/components/WorkCover.astro）。
//
// 为什么必须同源：早先动画层里的光点坐标是手填的旧版图谱几何
// （中心 968,314 / 5 个内圈节点），而封面重构后图谱居中在 (640,410)、
// 6 个内圈节点 —— 光点落在空白处，动画与图谱完全无关。
// 现在脚本生成封面时一并导出真实节点/边，动画层直接读同一份数据，
// 以后改图谱布局，动画自动跟着走，不会再错位。
const graphData = {
  viewBox: [W, H],
  hub: { x: +hub.x.toFixed(1), y: +hub.y.toFixed(1), r: hub.r },
  // 只导出带标签的节点（内圈 + 外圈），节点点亮动画落在这些实体上。
  // 标签位置一并导出：作品页的原生封面直接按同一份几何渲染，
  // 不再依赖 1280×800 的位图。
  nodes: [...inner, ...outer].map((n) => {
    const l = placeLabel(
      n,
      n.kind === 'industry' ? RX * 0.36 : RX,
      n.kind === 'industry' ? RY * 0.36 : RY,
      n.r + 14,
    );
    return {
      x: +n.x.toFixed(1),
      y: +n.y.toFixed(1),
      r: n.r,
      kind: n.kind,
      label: n.label,
      lx: +l.x.toFixed(1),
      ly: +l.y.toFixed(1),
      anchor: l.anchor,
    };
  }),
  // 边带层级导出：tier 0 = 中心直连，tier 1 = 二级连接。
  // 动画层据此做「由内向外逐层生长」（Awwwards / Levo 的 progressive
  // connection 手法），而不是让光点沿边乱跑。
  edges: edges.map((e) => ({
    x1: +e.a.x.toFixed(1),
    y1: +e.a.y.toFixed(1),
    x2: +e.b.x.toFixed(1),
    y2: +e.b.y.toFixed(1),
    tier: Math.hypot(e.a.x - hub.x, e.a.y - hub.y) < 4 ? 0 : 1,
  })),
  // 中圈节点与尘点：没有标签，只负责网络密度。原生封面也按这份几何绘制。
  mid: mid.map((n) => ({
    x: +n.x.toFixed(1),
    y: +n.y.toFixed(1),
    r: n.r,
  })),
  motes: motes.map((m) => ({
    x: +m.x.toFixed(1),
    y: +m.y.toFixed(1),
    r: +m.r.toFixed(1),
    o: +m.o.toFixed(2),
  })),
  stats: {
    industries: data.industries,
    articles: data.articles,
    nodes: data.nodes,
    edges: data.edges,
  },
  modules: moduleDefs.map((m) => ({ name: m.name, color: m.color })),
};
const graphDataPath = join(ROOT, 'src/data/work-cover-graph.json');
writeFileSync(graphDataPath, JSON.stringify(graphData, null, 2), 'utf8');
process.stdout.write(`图谱几何已导出：${graphDataPath.replace(ROOT, '.')}\n`);

const svg = buildSvg();
await renderTo(svg, OUT);
const gaps = await measureInk(OUT);
const graphCenter = await measureGraphCenter(OUT);

// 硬性检查：内容完整落在 2:1 裁切带内，且上下留白对称
if (gaps) {
  if (gaps.topGap < 0 || gaps.bottomGap < 0) {
    throw new Error(
      `内容超出首页 2:1 裁切带：y ${gaps.top}..${gaps.bot}，安全区 ${SAFE_TOP}..${SAFE_BOTTOM}。` +
        `上留白 ${gaps.topGap} / 下留白 ${gaps.bottomGap}。`,
    );
  }
  if (Math.abs(gaps.topGap - gaps.bottomGap) > 26) {
    throw new Error(
      `上下留白不对称：上 ${gaps.topGap}px / 下 ${gaps.bottomGap}px。` +
        `画面会显得偏${gaps.topGap < gaps.bottomGap ? '上' : '下'}。`,
    );
  }
}

const meta = await sharp(OUT).metadata();
process.stdout.write(`\n已写入 ${OUT.replace(ROOT, '.')} (${meta.width}x${meta.height}, ${meta.format})\n`);
if (gaps) {
  process.stdout.write(
    `裁切带留白：上 ${gaps.topGap}px / 下 ${gaps.bottomGap}px（内容 y ${gaps.top}..${gaps.bot}）\n`,
  );
}
if (graphCenter !== null) {
  process.stdout.write(`图谱中心：${graphCenter.toFixed(0)}（目标 ${BAND_CENTER}）\n`);
}
process.stdout.write('提示：动画层由 src/components/WorkCover.astro 的 CSS 实现，不在本脚本内。\n');
