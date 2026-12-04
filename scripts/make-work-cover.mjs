#!/usr/bin/env node
// 生成作品封面（public/works/<slug>/cover.webp）。
//
// 设计定位（改之前先读这段）：
//   封面是「站点设计语言的一个切片」，不是产品截图，也不是抽象插画。
//   它要同时满足两件事：
//     1) 放回博客的暖色纸感界面里不突兀（复用站点的 --bg / --brand / 圆角 / 玻璃材质）
//     2) 一眼能认出这是个产业数据平台（知识图谱 + 四模块 + 真实数字）
//
// 为什么不用 Playwright 渲染 HTML：
//   早先版本用浏览器截图，是为了中文排版。但 sharp 的 librsvg 直接栅格化
//   SVG 时系统字体可用（已实测中文字形正常），换成 SVG 可以去掉对
//   playwright 的依赖 —— 静态博客不该为了生成一张图装一个浏览器。
//
// 为什么用 SVG 而不是 PNG 画布：
//   知识图谱的节点/边由脚本按真实拓扑算出来再写进 SVG，改数据即可重跑，
//   不用手摆坐标。
//
// 缩略图约束（关键）：
//   首页主卡 aspect-ratio 2/1、实际宽度约 364px → 源图 1280 宽被缩到 0.284 倍。
//   因此：所有需要读懂的内容必须落在中央 2:1 安全区（y 80..720），
//   且源图字号 ≥ 40px（缩略图上约 11px）。装饰性元素可以铺满画布。
//
// 用法：
//   node scripts/make-work-cover.mjs                     # 生成产业数据平台封面
//   node scripts/make-work-cover.mjs --out <path>        # 换输出路径（先试跑）
//   node scripts/make-work-cover.mjs --data-dir <path>   # 指定产品仓库位置
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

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

// ---------- 读取真实数据（缺失则用 -- 占位，绝不编造） ----------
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
    process.stderr.write('  提示：未找到 better-sqlite3，跳过论文/政策计数\n');
    return null;
  }
  try {
    const db = new Database(dbPath, { readonly: true, fileMustExist: true });
    const one = (sql) => {
      try {
        return db.prepare(sql).get()?.c ?? null;
      } catch {
        return null;
      }
    };
    const out = {
      articles: one('select count(*) c from articles'),
      policies: one('select count(*) c from policy_articles'),
    };
    db.close();
    return out;
  } catch (e) {
    process.stderr.write(`  提示：读取数据库失败（${e.message}）\n`);
    return null;
  }
};

const graphSnapshot = readJson(join(DATA_DIR, 'data/knowledge_graph_snapshot.json'));
const dbCounts = readDbCounts();

const data = {
  industries: readIndustryCount(),
  articles: dbCounts?.articles ?? null,
  policies: dbCounts?.policies ?? null,
  nodes: graphSnapshot?.stats?.nodeCount ?? graphSnapshot?.nodes?.length ?? null,
  edges: graphSnapshot?.stats?.edgeCount ?? graphSnapshot?.edges?.length ?? null,
};
const fmt = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : '--');

process.stdout.write('数据来源检查：\n');
process.stdout.write(`  行业数        ${fmt(data.industries)}\n`);
process.stdout.write(`  论文数        ${fmt(data.articles)}\n`);
process.stdout.write(`  政策数        ${fmt(data.policies)}\n`);
process.stdout.write(`  图谱节点/关系  ${fmt(data.nodes)} / ${fmt(data.edges)}\n`);
if (Object.values(data).some((v) => v === null)) {
  process.stderr.write('  警告：有统计项取不到真实值，封面显示 -- 而不是编造数字\n');
}

// ---------- 左右分栏与垂直预算（唯一事实来源）----------
// 画布 800 高，但首页主卡按 2:1 裁切，实际只露出 y 80..720 这 640px。
// 所以：所有要读懂的内容必须排在这 640px 里；超出部分只在详情页可见，
// 属装饰性留白。
//
// 早先没有这张预算表，卡片与统计行在 y 620..728 相撞（被视觉检查抓到），
// 且统计行基线 728 已在安全区外，首页会被裁掉 —— 靠估坐标必然出错。
//
// 左右必须硬隔离：图谱整体限定在右栏，统计行只走左栏宽度。
// 早先图谱半径过大，底部节点连同标签压到了「1,073 条政策」上，
// 右端节点也贴到画布边缘 —— 图谱不是「背景」，不许越界。
//
// 这组常量必须先于图谱布局声明（GX/GY 由它们推导）。
//
// 垂直居中（关键）：
//   首页主卡按 2:1 裁切，只露出 y 80..720 这 640px 带。内容若贴着带上沿、
//   底部空一大块，看图就会觉得「画面偏上」。实测上一版左栏内容占 88..611，
//   上留白仅 8px、下留白 109px，内容中心比带中心偏上 51px —— 正是那种怪感的来源。
//   所以这里把左栏内容区间定为 138..661（高 523），上下留白各 58px，
//   内容中心 400 与带中心重合。图谱中心同样对齐到带中心。
const SAFE_TOP = 80;
const SAFE_BOTTOM = 720;
const BAND_CENTER = (SAFE_TOP + SAFE_BOTTOM) / 2; // 400
const LEFT_X0 = 72;
const LEFT_X1 = 708; // 左栏右边界（统计行止于此）
const RIGHT_CX = 968; // 图谱中心
const RIGHT_HALF = 216; // 图谱允许的最大半径（含标签外沿）

// 左栏内容总高由实测决定，不是「基线到基线」：
//   眉标圆点顶端在基线上 10px；统计行 34px 字的墨迹下沿在基线下约 5px。
//   上一版按基线算，实际渲染出来内容中心仍偏上 17px（上 44 / 下 77），
//   差别来自字形墨迹范围与基线不一致 —— 所以这里用实测的墨迹边界。
// 高度由各段间距推导（10 + 92 + 50 + 46 + 88*2 + 14 + 54 + 68 + 5 = 515）。
// 整体再下移 11px：实测内容上沿比预期高（字形墨迹顶端高于基线约 18px），
// 导致上留白 42 / 下 31 略偏上。下移后两侧留白趋于相等。
// 整体上移 20px：实测左栏内容 150..689，在 2:1 带内是上 70 / 下 31，
// 中心偏下 20px。上移后上下留白趋于相等（图谱已由自动校准对齐到 -5）。
const CONTENT_H = 515;
const CONTENT_BIAS = -20;
const CONTENT_TOP = BAND_CENTER - CONTENT_H / 2 + CONTENT_BIAS;
const EYEBROW_Y = CONTENT_TOP + 10; // 圆点顶端 = EYEBROW_Y - 10
const TITLE_Y = EYEBROW_Y + 92;
const SUBTITLE_Y = TITLE_Y + 50;

const CARD_W = 302;
const CARD_H = 88;
const CARD_GAP = 14;
const CARD_X0 = LEFT_X0;
const CARD_Y0 = SUBTITLE_Y + 46;
const CARD_BOTTOM = CARD_Y0 + CARD_H * 2 + CARD_GAP;

const DIVIDER_Y = CARD_BOTTOM + 54;
const STAT_Y = DIVIDER_Y + 68;
const CONTENT_BOTTOM = STAT_Y + 5; // 34px 字的墨迹下沿

// 推导值必须与 CONTENT_H 一致，否则居中就是假的。
// 逐段累加验证（早先写成 derived = CONTENT_BOTTOM - top + top，是个恒真式，
// 等于没校验，已被自检自身抓到）。
{
  const span = 10 + 92 + 50 + 46 + CARD_H * 2 + CARD_GAP + 54 + 68 + 5;
  if (Math.abs(span - CONTENT_H) > 1) {
    throw new Error(`CONTENT_H=${CONTENT_H} 与各段之和 ${span} 不符，居中会偏`);
  }
}

// ---------- 图谱布局 ----------
// 用真实快照的节点与边：取度数最高的若干节点，中心放核心行业，
// 其余按环形分层。目的不是复刻产品里的力导向图（那在缩略图上是一团糊），
// 而是让「实体与关系」这件事一眼可辨。
const W = 1280;
const H = 800;

const seedNodes = (() => {
  const nodes = graphSnapshot?.nodes ?? [];
  const edges = graphSnapshot?.edges ?? [];
  const deg = new Map();
  for (const e of edges) {
    deg.set(e.source, (deg.get(e.source) || 0) + 1);
    deg.set(e.target, (deg.get(e.target) || 0) + 1);
  }
  return nodes
    .filter((n) => n.type === 'industry')
    .map((n) => ({ id: n.id, label: n.label, deg: deg.get(n.id) || 0 }))
    .sort((a, b) => b.deg - a.deg)
    .slice(0, 9);
})();

const FALLBACK_LABELS = ['人工智能', '新能源', '高端装备', '半导体', '化工新材料', '软件IT服务', '医疗健康', '汽车', '建筑基建'];
const rawRing = seedNodes.length ? seedNodes.map((n) => n.label) : FALLBACK_LABELS;
// 去重：快照里 industry 类型含「其他领域」这类聚合项，且度数排序后可能出现
// 同名节点；标签重复在同一张图上会被读成冗余（视觉检查抓到「汽车」出现两次）。
const ring = [...new Set(rawRing)];
// 去重后不足内外圈所需数量（5 + 9 = 14）时，用快照里其余 industry 补足
const RING_NEED = 14;
if (ring.length < RING_NEED) {
  const extra = (graphSnapshot?.nodes ?? [])
    .filter((n) => n.type === 'industry' && !ring.includes(n.label))
    .map((n) => n.label);
  for (const label of extra) {
    if (ring.length >= RING_NEED) break;
    if (!ring.includes(label)) ring.push(label);
  }
}

// 图谱区域：右栏。中心与半径都由分栏常量推导，不单独硬编码，
// 保证「图谱不许侵入左栏、不许压到底部统计、不许贴画布边缘」这条约束
// 由算式保证而不是靠调参试出来。
const GX = RIGHT_CX;
// 中心 y 对齐 2:1 裁切带的中心：图谱上下留白对称，才不会和左栏一样显得偏上。
//
// 为什么需要补偿而不是直接用 BAND_CENTER：
//   图谱的墨迹上下不对称（顶部有节点光环，底部只有光晕），几何中心不等于
//   视觉中心。所以渲染后要按【实际墨迹】再校一次。
//
// 早先手填补偿值时方向搞反过：按「上留白 48 / 下留白 97」判定偏上并加 +51，
// 结果更偏 —— 因为那个 48 量到的是 y=127 的装饰散点（仅 3 像素），不是图谱。
// 现在改为渲染后自动测量并二次校正，不再手填。
const GY = BAND_CENTER;
// 外圈半径按标签外伸收窄：节点半径 + 标签水平外伸不得超过 RIGHT_HALF。
//
// LABEL_REACH 是标签的「水平外伸」上界：标签最长 5 个汉字（软件IT服务），
// 14px 字宽下约 70px，加上偏移 14px。左边最坏情况标签右对齐、文字向左伸，
// 所以要按文字宽度算进半径预算 —— 早先的自检只算了节点半径，漏了标签宽度，
// 导致图谱左侧节点实际侵入了左栏（被视觉检查抓到）。
const LABEL_REACH = 84;
const OUTER_R = 11;
// 内圈标签也外置，所以内圈半径同样要按标签外伸收窄，
// 否则内圈标签会伸到外圈节点上、或越过左栏。
const INNER_R = 22;
const R2 = RIGHT_HALF - LABEL_REACH;
const R1 = Math.max(INNER_R + 8, Math.round(R2 * 0.5));

// 固定伪随机，保证每次生成同一张图（可复现、可 diff）
const mulberry32 = (a) => () => {
  let t = (a += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rand = mulberry32(20261204);

const polar = (cx, cy, r, deg) => {
  const t = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
};

// 内圈 5 个节点（核心行业），外圈 9 个（其余行业 + 关联实体）
const innerCount = 5;
const outerCount = 9;
const inner = [];
const outer = [];

for (let i = 0; i < innerCount; i++) {
  const [x, y] = polar(GX, GY, R1, -90 + (360 / innerCount) * i);
  inner.push({ x, y, label: ring[i] ?? '', r: INNER_R });
}
for (let i = 0; i < outerCount; i++) {
  const jitter = (rand() - 0.5) * 8;
  const [x, y] = polar(GX, GY, R2 + jitter, -90 + (360 / outerCount) * i + 20);
  outer.push({ x, y, label: ring[(i + innerCount) % ring.length] ?? '', r: OUTER_R });
}
const hub = { x: GX, y: GY, r: 42 };

// 图谱越界自检：任何节点（含标签外伸）不得进入左栏、不得超出画布、
// 不得超出 2:1 安全区上下沿（否则首页裁切会切掉节点）。
// 水平按 LABEL_REACH 算（标签最坏情况朝左右伸），垂直按圆半径算。
//
// 早先有一条「不得压到统计行」用的是 DIVIDER_Y —— 但统计行只在左栏，
// 图谱在右栏，两者横向不重叠，用整行 y 去卡图谱是过严的误伤，
// 导致图谱无法下移到居中位置。改为按各自所属栏判断。
for (const n of [...inner, ...outer]) {
  const reachX = n.r + LABEL_REACH;
  if (n.x - reachX < LEFT_X1) throw new Error(`图谱节点（含标签）侵入左栏：x=${n.x.toFixed(0)} reach=${reachX}`);
  if (n.x + reachX > W - 24) throw new Error(`图谱节点（含标签）贴到画布右缘：x=${n.x.toFixed(0)}`);
  if (n.y + n.r + 20 > SAFE_BOTTOM) throw new Error(`图谱节点超出安全区下沿（首页会裁掉）：y=${n.y.toFixed(0)}`);
  if (n.y - n.r < SAFE_TOP) throw new Error(`图谱节点超出安全区顶部：y=${n.y.toFixed(0)}`);
}

// 边：中心→内圈，内圈相邻，内圈→外圈
const edges = [];
inner.forEach((n, i) => {
  edges.push({ a: hub, b: n, w: 2.6, o: 0.55 });
  edges.push({ a: n, b: inner[(i + 1) % inner.length], w: 1.8, o: 0.34 });
});
outer.forEach((n, i) => {
  const src = inner[i % inner.length];
  edges.push({ a: src, b: n, w: 1.6, o: 0.28 });
  if (i % 3 === 0) edges.push({ a: outer[(i + 1) % outer.length], b: n, w: 1.2, o: 0.2 });
});

// 装饰性小节点（无标签，仅作纹理）。
// 必须限制在 2:1 安全区内：早先散点铺满整个画布（含 y 40..760），
// 实测有散点落在 y 71 和 742，超出安全区 80..720，
// 首页裁切后上下边缘各露出半个点，看起来像被切掉的内容 —— 自检已拦下。
const dust = [];
for (let i = 0; i < 46; i++) {
  const x = 40 + rand() * (W - 80);
  const y = SAFE_TOP + 16 + rand() * (SAFE_BOTTOM - SAFE_TOP - 32);
  // 避开左侧文字区与图谱核心区
  if (x < 660 && y > 150 && y < 650) continue;
  if (Math.hypot(x - GX, y - GY) < R2 + 40) continue;
  dust.push({ x, y, r: 1.4 + rand() * 1.8, o: 0.16 + rand() * 0.22 });
}

// ---------- 组装 SVG ----------
// 配色取自站点 global.css：暖纸底 #f8f7f4、赤陶橙 #b0532b、
// 墨色 #1b1c1e、细线 #e6e3da。深浅两套都靠 CSS 变量适配。
const C = {
  bg: '#f8f7f4',
  bgTint: '#f1efe9',
  surface: '#ffffff',
  ink: '#1b1c1e',
  muted: '#5f6166',
  faint: '#7f8187',
  line: '#e6e3da',
  brand: '#b0532b',
  brandSoft: 'rgba(176,83,43,0.12)',
  brandMid: 'rgba(176,83,43,0.28)',
  amber: '#c98a3d',
  teal: '#3f7d76',
};

const FONT_SANS = "'PingFang SC','Microsoft YaHei','Segoe UI',sans-serif";
const FONT_MONO = "'JetBrains Mono','Cascadia Mono',Consolas,monospace";

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const modules = [
  { idx: '01', name: '实时监测', sub: '七维模型', color: C.brand },
  { idx: '02', name: '知识图谱', sub: `${fmt(data.nodes)} 节点`, color: C.teal },
  { idx: '03', name: '产业洞察', sub: '四维分析', color: C.amber },
  { idx: '04', name: '小易 AI', sub: '知识库问答', color: C.brand },
];

// 统计行单位用单字，早先「个行业/篇论文/条政策/条关系」四项加起来
// 实测溢出左栏 44px（自检拦下）。单字后数字仍自解释：
// 33 行业 / 70,349 论文 / 1,073 政策 / 1,384 关系。
const stats = [
  { v: fmt(data.industries), u: '行业' },
  { v: fmt(data.articles), u: '论文' },
  { v: fmt(data.policies), u: '政策' },
  { v: fmt(data.edges), u: '关系', brand: true },
];

// 预算自检：越界就中止，不产出会被裁掉或相撞的图
for (const [label, y] of [
  ['副标题', SUBTITLE_Y],
  ['卡片底边', CARD_BOTTOM],
  ['分隔线', DIVIDER_Y],
  ['统计基线', STAT_Y],
]) {
  if (y < SAFE_TOP || y > SAFE_BOTTOM) {
    throw new Error(`布局预算越界：${label} y=${y} 不在安全区 ${SAFE_TOP}..${SAFE_BOTTOM}`);
  }
}
if (CARD_X0 + CARD_W * 2 + CARD_GAP > LEFT_X1) {
  throw new Error(`卡片右边界越出左栏（${CARD_X0 + CARD_W * 2 + CARD_GAP} > ${LEFT_X1}）`);
}

// 垂直居中：不做基于基线的断言。
//
// 早先这里有一条按基线估算留白的断言，但它与渲染后的实测墨迹方向相反
// （估算说偏上、实测说偏下），在调参时不断把调整往错误方向推。
// 基线不等于墨迹（字形顶端高于基线十几像素），所以判断居中只能靠实测：
// 渲染后的 measureBandGaps 扫全宽量真实墨迹，那才是用户看到的画面。

const moduleCards = modules
  .map((m, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = CARD_X0 + col * (CARD_W + CARD_GAP);
    const y = CARD_Y0 + row * (CARD_H + CARD_GAP);
    return `
  <g transform="translate(${x},${y})">
    <rect width="${CARD_W}" height="${CARD_H}" rx="16" fill="${C.surface}" stroke="${C.line}" stroke-width="1.5"/>
    <rect x="0" y="0" width="${CARD_W}" height="4" rx="2" fill="${m.color}"/>
    <text x="22" y="36" font-family="${FONT_MONO}" font-size="18" font-weight="600" fill="${C.faint}" letter-spacing="1.5">${m.idx}</text>
    <text x="${CARD_W - 22}" y="36" font-family="${FONT_MONO}" font-size="17" fill="${C.faint}" text-anchor="end">${esc(m.sub)}</text>
    <text x="22" y="70" font-family="${FONT_SANS}" font-size="29" font-weight="700" fill="${C.ink}">${esc(m.name)}</text>
  </g>`;
  })
  .join('');

// 统计行：数字 34px（缩略图约 9.7px，仍可读）。
// 关键：按各项「估算宽度」累加排布，不固定步长。
// 早先用固定步长 159px，但实测「70,349 篇论文」实际宽 230px，
// 导致后两项 gap 只剩 10px、几乎贴在一起（渲染后像素测量证实）。
const STAT_NUM_SIZE = 34;
const STAT_UNIT_SIZE = 20;
const STAT_GAP_MIN = 26; // 项与项之间的最小留白

// 估算宽度：等宽数字每字约 0.6em，中文每字 1em，逗号 0.3em
const measureStat = (s) => {
  let w = 0;
  for (const ch of s.v) w += ch === ',' ? 0.3 : 0.6;
  w *= STAT_NUM_SIZE;
  w += 6; // dx
  w += s.u.length * STAT_UNIT_SIZE;
  return Math.ceil(w);
};

let statX = LEFT_X0;
const statItems = stats
  .map((s) => {
    const w = measureStat(s);
    const x = statX;
    statX += w + STAT_GAP_MIN;
    return `
  <text x="${x}" y="${STAT_Y}" font-family="${FONT_MONO}" font-size="${STAT_NUM_SIZE}" font-weight="700" fill="${s.brand ? C.brand : C.ink}">${s.v}<tspan font-family="${FONT_SANS}" font-size="${STAT_UNIT_SIZE}" font-weight="400" fill="${C.muted}" dx="6">${s.u}</tspan></text>`;
  })
  .join('');

// 统计行右端不得越过左栏（否则会与图谱相撞）
const statRight = statX - STAT_GAP_MIN;
if (statRight > LEFT_X1) {
  throw new Error(`统计行溢出左栏：右端 ${statRight} > ${LEFT_X1}（需缩小字号或减少项数）`);
}

const edgeSvg = edges
  .map(
    (e) =>
      `<line x1="${e.a.x.toFixed(1)}" y1="${e.a.y.toFixed(1)}" x2="${e.b.x.toFixed(1)}" y2="${e.b.y.toFixed(1)}" stroke="${C.brand}" stroke-width="${e.w}" opacity="${e.o}" stroke-linecap="round"/>`,
  )
  .join('\n    ');

const dustSvg = dust
  .map((d) => `<circle cx="${d.x.toFixed(1)}" cy="${d.y.toFixed(1)}" r="${d.r.toFixed(1)}" fill="${C.brand}" opacity="${d.o.toFixed(2)}"/>`)
  .join('\n    ');

// 外圈标签沿径向朝外放置（而不是一律在节点下方），
// 这样标签的外沿始终落在以中心为圆心、半径 R2+LABEL_REACH 的圆内，
// 不会在下方突破预算压到统计行。
// （LABEL_REACH 在上方半径计算处声明，半径已按它收窄。）
const outerSvg = outer
  .map((n) => {
    const dx = n.x - GX;
    const dy = n.y - GY;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const lx = n.x + ux * (n.r + 14);
    const ly = n.y + uy * (n.r + 14);
    // 文字锚点按方位决定：左半边右对齐、右半边左对齐，避免文字压到节点
    const anchor = ux > 0.3 ? 'start' : ux < -0.3 ? 'end' : 'middle';
    const dyText = Math.abs(uy) > 0.75 ? (uy > 0 ? 14 : -6) : 5;
    return `
    <g>
      <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${n.r + 6}" fill="${C.brand}" opacity="0.07"/>
      <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${n.r}" fill="${C.surface}" stroke="${C.brand}" stroke-width="2.5" opacity="0.92"/>
      <text x="${lx.toFixed(1)}" y="${(ly + dyText).toFixed(1)}" font-family="${FONT_SANS}" font-size="14" fill="${C.muted}" text-anchor="${anchor}" paint-order="stroke" stroke="${C.bg}" stroke-width="5" stroke-linejoin="round">${esc(n.label)}</text>
    </g>`;
  })
  .join('');

// 内圈标签：放在圆外（沿径向朝外），不写在圆内。
// 早先把标签写在圆心里，「其他领域」这类四字标签比圆直径还宽，
// 直接压在圆圈描边上（视觉检查抓到）。圆内只留一个短标记。
const innerSvg = inner
  .map((n, i) => {
    const dx = n.x - GX;
    const dy = n.y - GY;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    // 内圈标签偏移比外圈更大：内圈半径小，标签离圆太近会贴住描边
    // （视觉检查两次抓到「其他领域」「软件IT服务」压圆圈）。
    const lx = n.x + ux * (n.r + 20);
    const ly = n.y + uy * (n.r + 20);
    const anchor = ux > 0.3 ? 'start' : ux < -0.3 ? 'end' : 'middle';
    const dyText = Math.abs(uy) > 0.75 ? (uy > 0 ? 14 : -6) : 5;
    return `
    <g>
      <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${n.r + 11}" fill="${C.brand}" opacity="0.10"/>
      <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${n.r}" fill="${C.surface}" stroke="${C.brand}" stroke-width="3"/>
      <text x="${n.x.toFixed(1)}" y="${(n.y + 5).toFixed(1)}" font-family="${FONT_MONO}" font-size="13" font-weight="700" fill="${C.brand}" text-anchor="middle">0${i + 1}</text>
      <text x="${lx.toFixed(1)}" y="${(ly + dyText).toFixed(1)}" font-family="${FONT_SANS}" font-size="15" font-weight="600" fill="${C.ink}" text-anchor="${anchor}" paint-order="stroke" stroke="${C.bg}" stroke-width="5" stroke-linejoin="round">${esc(n.label)}</text>
    </g>`;
  })
  .join('');

const buildSvg = (graphShift) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="glow" cx="0.68" cy="0.5" r="0.55">
      <stop offset="0" stop-color="${C.brand}" stop-opacity="0.13"/>
      <stop offset="1" stop-color="${C.brand}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.72"/>
      <stop offset="0.5" stop-color="#ffffff" stop-opacity="0.22"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0.46"/>
    </linearGradient>
  </defs>

  <!-- 底：站点暖纸色 + 细网格 + 右侧赤陶橙辉光 -->
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>
  <g stroke="${C.line}" stroke-width="1" opacity="0.55">
    ${Array.from({ length: 24 }, (_, i) => `<line x1="${(i + 1) * 52}" y1="0" x2="${(i + 1) * 52}" y2="${H}"/>`).join('')}
    ${Array.from({ length: 15 }, (_, i) => `<line x1="0" y1="${(i + 1) * 52}" x2="${W}" y2="${(i + 1) * 52}"/>`).join('')}
  </g>

  <!-- 纹理层：散点（不承载信息） -->
  <g>
    ${dustSvg}
  </g>

  <!-- 知识图谱：真实拓扑关系。
       整组带平移：渲染后按实测墨迹中心自动校正（见下方校准段），
       不必为了一次校正重算全部几何。 -->
  <g transform="translate(0,${graphShift})">
    ${edgeSvg}
    ${outerSvg}
    ${innerSvg}
    <circle cx="${hub.x}" cy="${hub.y}" r="${hub.r + 22}" fill="${C.brand}" opacity="0.10"/>
    <circle cx="${hub.x}" cy="${hub.y}" r="${hub.r + 9}" fill="${C.brand}" opacity="0.16"/>
    <circle cx="${hub.x}" cy="${hub.y}" r="${hub.r}" fill="${C.brand}"/>
    <text x="${hub.x}" y="${hub.y + 9}" font-family="${FONT_SANS}" font-size="25" font-weight="700" fill="#ffffff" text-anchor="middle">产业</text>
  </g>

  <!-- 左上：标题区 -->
  <g>
    <rect x="72" y="${EYEBROW_Y - 13}" width="10" height="10" rx="5" fill="${C.brand}"/>
    <text x="94" y="${EYEBROW_Y}" font-family="${FONT_MONO}" font-size="21" font-weight="600" fill="${C.brand}" letter-spacing="3.2">INDUSTRY INTELLIGENCE</text>

    <text x="72" y="${TITLE_Y}" font-family="${FONT_SANS}" font-size="84" font-weight="700" fill="${C.ink}" letter-spacing="-2">产业数据平台</text>
    <text x="72" y="${SUBTITLE_Y}" font-family="${FONT_SANS}" font-size="29" fill="${C.muted}">洞察产业脉搏，预见未来趋势</text>
  </g>

  <!-- 中部：四模块卡片 -->
  <g>
    ${moduleCards}
  </g>

  <!-- 底部：真实数据（分隔线只画到图谱区左侧，不横穿节点） -->
  <g>
    <line x1="${LEFT_X0}" y1="${DIVIDER_Y}" x2="${LEFT_X1}" y2="${DIVIDER_Y}" stroke="${C.line}" stroke-width="1.5"/>
    ${statItems}
  </g>
</svg>
`;

// ---------- 渲染 ----------
let sharp;
try {
  sharp = requireFrom(join(ROOT, 'package.json'))('sharp');
} catch {
  process.stderr.write(
    `\n无法加载 sharp。请先安装：\n  cd "${ROOT}" && npm i -D sharp\n`,
  );
  process.exit(1);
}

mkdirSync(dirname(OUT), { recursive: true });

const renderTo = async (svgText, file) =>
  sharp(Buffer.from(svgText), { density: 144 })
    .resize(W, H, { fit: 'cover' })
    .webp({ quality: 90, effort: 6 })
    .toFile(file);

// 图谱墨迹中心的实测：只看右栏 x800..1200，按行找出连续的内容段，
// 取最长的一段作为图谱本体（排除装饰散点）。
const measureGraphCenter = async (file) => {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  const CH = info.channels;
  const lum = (x, y) => {
    const i = (y * info.width + x) * CH;
    return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  };
  const rows = [];
  for (let y = SAFE_TOP; y < SAFE_BOTTOM; y++) {
    let c = 0;
    for (let x = 800; x < 1200; x++) if (lum(x, y) < 200) c++;
    if (c > 0) rows.push(y);
  }
  if (!rows.length) return null;
  const segs = [];
  let s = null;
  let prev = null;
  for (const y of rows) {
    if (s === null) s = y;
    else if (y - prev > 6) {
      segs.push([s, prev]);
      s = y;
    }
    prev = y;
  }
  if (s !== null) segs.push([s, prev]);
  let main = segs[0];
  for (const g of segs) if (g[1] - g[0] > main[1] - main[0]) main = g;
  return (main[0] + main[1]) / 2;
};

// 首页 2:1 裁切带内的上下留白实测 —— 这是用户真正看到的画面。
// 必须扫【整幅宽度】：早先只扫 x60..708，漏掉了右侧的装饰散点，
// 于是量出来「上 59 / 下 58 完美居中」，实际整幅内容是 y 71..742，
// 上下都冲出裁切带（-9 / -22px），首页里底部贴边 —— 测量范围错了，
// 结论就反了。现在扫全宽，并在超界时直接中止。
const measureBandGaps = async (file) => {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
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
  return { top, bot, topGap: top - SAFE_TOP, bottomGap: SAFE_BOTTOM - bot };
};

// 第一次渲染：图谱放在几何中心，量出实际墨迹中心，算出差值后重渲。
// 之所以需要这一步：图谱墨迹上下不对称（顶部有节点光环、底部只有光晕），
// 几何中心 ≠ 视觉中心。手填补偿值曾把方向搞反（详见 GY 处注释），
// 自动测量可避免这类错误。
let shift = 0;
let center = null;
let gaps = null;
for (let pass = 0; pass < 3; pass++) {
  await renderTo(buildSvg(shift), OUT);
  center = await measureGraphCenter(OUT);
  gaps = await measureBandGaps(OUT);
  if (center === null) break;
  const drift = center - BAND_CENTER;
  if (Math.abs(drift) <= 4) break; // 已在 4px 容差内，停止迭代
  shift -= Math.round(drift);
}

// 硬性检查：内容必须完整落在 2:1 裁切带内，且上下留白对称。
// 留白为负 = 首页会把内容裁掉；不对称 = 画面偏上/偏下。
if (gaps) {
  if (gaps.topGap < 0 || gaps.bottomGap < 0) {
    throw new Error(
      `内容超出首页 2:1 裁切带：内容 y ${gaps.top}..${gaps.bot}，安全区 ${SAFE_TOP}..${SAFE_BOTTOM}。` +
        `上留白 ${gaps.topGap}px / 下留白 ${gaps.bottomGap}px。` +
        `首页会裁掉${gaps.topGap < 0 ? '顶部' : ''}${gaps.bottomGap < 0 ? '底部' : ''}内容 —— ` +
        `通常是装饰散点（dust）铺到了画布边缘，把它们限制在安全区内。`,
    );
  }
  if (Math.abs(gaps.topGap - gaps.bottomGap) > 24) {
    throw new Error(
      `首页 2:1 裁切后上下留白不对称：上 ${gaps.topGap}px / 下 ${gaps.bottomGap}px。` +
        `画面会显得偏${gaps.topGap < gaps.bottomGap ? '上' : '下'}。`,
    );
  }
}

const meta = await sharp(OUT).metadata();
process.stdout.write(`\n已写入 ${OUT.replace(ROOT, '.')} (${meta.width}x${meta.height}, ${meta.format})\n`);
if (center !== null) {
  process.stdout.write(
    `图谱校准：墨迹中心 ${center.toFixed(0)}（目标 ${BAND_CENTER}），最终平移 ${shift}px\n`,
  );
}
if (gaps) {
  process.stdout.write(
    `裁切带留白：上 ${gaps.topGap}px / 下 ${gaps.bottomGap}px（内容 y ${gaps.top}..${gaps.bot}）\n`,
  );
}
process.stdout.write('提示：封面动画层由 src/components/WorkCover.astro 的 CSS 实现，不在本脚本内。\n');
