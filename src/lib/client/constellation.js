// 首屏星云：文章 / 作品 / 开源项目，各一颗星。
//
// 数据（data-field）只传分组类型和计数，坐标与配色由这里按固定种子生成：
//   · series：每个系列一团，团的大小随篇数增长；
//   · loose：未归类文章，一组散星；
//   · works：作品，金色小团；
//   · code：GitHub 开源项目，青蓝小团。
//
// 渲染分成两层，各取所长：
//   · 云层（.hero__clouds）：WebGL 片元着色器，域扭曲 FBM + 每团高斯密度，
//     半分辨率渲染再放大，得到真正有丝状结构和体积感的星云；
//   · 星点（.hero__stars）：Canvas 2D，一颗星对应一条内容，保留清晰星核、
//     星芒和指针交互。两层叠在同一画幅里，互不抢分辨率。
//
// 3D 与交互：
//   · 每颗星有景深 z，鼠标移动带动虚拟相机 yaw/pitch，近大远小、层间视差；
//   · 鼠标按住拖拽可旋转整片星云，松开后缓慢回正；
//   · 指针靠近时星星被轻引力吸过去并提亮；点击/轻触释放一圈冲击波；
//   · 云层同样接收相机参数，团心与噪声域一起位移，形成真视差。
//
// 性能与降级：
//   · 云层 0.5–0.6 倍分辨率，DPR 上限 1.5；星点全分辨率；
//   · IntersectionObserver 离屏暂停；document.hidden 暂停；
//   · prefers-reduced-motion 只画静态一帧；
//   · WebGL 不可用时自动回落到 Canvas 2D 云层（保留旧版径向渐变画法）。

// AUTO-GENERATED from src/lib/client/nebula/*.js — edit the fragments, then run
// npm run nebula (or npm run build).
(() => {
  // ---- 00-state.js ----
  const host = document.querySelector('[data-field]');
  if (!host) return;

  const introEl = document.querySelector('.hero__intro');
  const cloudCanvas = host.querySelector('canvas.hero__clouds') || host.querySelector('canvas');
  const starCanvas = host.querySelector('canvas.hero__stars') || cloudCanvas;
  if (!cloudCanvas || !starCanvas) return;

  let groups;
  try {
    groups = JSON.parse(host.dataset.field || '[]');
  } catch {
    groups = [];
  }
  // 兼容旧版纯数字 payload（HTML 与脚本同一版本部署，仅作兜底）。
  groups = (Array.isArray(groups) ? groups : [])
    .map((group) => (typeof group === 'number' ? { kind: 'series', count: group } : group))
    .filter((group) => group && group.count > 0);
  if (!groups.length) return;

  const ctx = starCanvas.getContext('2d');
  if (!ctx) return;

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 固定种子：每次加载星图一致，不会刷新换脸。
  let seed = 0x2f6e2b1;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // 近似高斯（三次均匀分布相加）：避免簇内出现硬边圆盘
  const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5;

  let width = 0;
  let hostRect = host.getBoundingClientRect();
  // 3D 旋转中心：由星团加权中心决定（手机/桌面都不再固定偏右）
  let pivotX = 0.62;
  let pivotY = 0.46;
  let height = 0;
  let dpr = 1;
  let isDark = false;
  let palette = [
    [238, 210, 168],
    [246, 204, 118],
    [247, 178, 160],
    [158, 208, 180],
    [200, 174, 234],
    [156, 198, 242],
  ];
  let cloudAlpha = 0.16;
  let starTint = [255, 251, 239];

  // 星色没走 CSS token：不同主题的「星温」是绘制语义，放在这里更直观。
  const STAR_LIGHT = ['255, 255, 255', '255, 244, 224', '228, 240, 255', '255, 231, 236'];
  const STAR_DARK = ['236, 242, 253', '214, 232, 255', '255, 238, 205', '255, 216, 229'];

  const parseRgb = (raw, fallback) => {
    const list = String(raw).trim().split(/\s+/).map(Number);
    return list.length === 3 && list.every((n) => Number.isFinite(n)) ? list : fallback;
  };

  const readTheme = () => {
    const root = getComputedStyle(document.documentElement);
    isDark = document.documentElement.dataset.theme === 'dark';
    const token = (name, fallback) => parseRgb(root.getPropertyValue(name), fallback);
    palette = [
      token('--nebula-base', [238, 210, 168]),
      token('--nebula-a', [246, 204, 118]),
      token('--nebula-b', [247, 178, 160]),
      token('--nebula-c', [158, 208, 180]),
      token('--nebula-d', [200, 174, 234]),
      token('--nebula-e', [156, 198, 242]),
    ];
    const alphaRaw = parseFloat(root.getPropertyValue('--nebula-cloud-alpha'));
    if (Number.isFinite(alphaRaw) && alphaRaw > 0) cloudAlpha = alphaRaw;
    starTint = token('--nebula-star', [255, 251, 239]);
    if (gl) uploadGlColors();
  };

  const smoothstep = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  const layoutProgress = () => smoothstep(864, 1184, window.innerWidth);

  // 星团布局：桌面上云团落在标题右侧，手机铺满整屏；
  // 两套布局按视口宽度连续插值，不设突变断点。
  const layout = () => {
    const n = clusters.length;
    // desk: 0 = 手机铺满布局，1 = 桌面右侧布局；中间连续过渡
    const desk = layoutProgress();
    const byCount = clusters.map((_, i) => i).sort((a, b) => clusters[b].count - clusters[a].count);
    const rank = new Map(byCount.map((idx, r) => [idx, r]));
    const cl = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const portrait = window.innerHeight >= window.innerWidth;
    const mx = portrait ? 0.28 : 0.32;
    const my = portrait ? 0.32 : 0.22;

    // 手机：固定随机极坐标 + 最小间距松弛，避免挤团/空洞
    const mobile = [];
    for (let i = 0; i < n; i += 1) {
      const cluster = clusters[i];
      const r = rank.get(i) ?? i;
      let x;
      let y;
      if (r === 0) {
        x = 0.5 + cluster.jx;
        y = 0.16 + cluster.jy;
      } else {
        x = 0.5 + Math.cos(cluster.mAngle) * cluster.mRad * mx + cluster.jx;
        y = 0.42 + Math.sin(cluster.mAngle) * cluster.mRad * my + cluster.jy;
      }
      mobile.push({ x: cl(x, 0.14, 0.86), y: cl(y, 0.08, 0.78) });
    }
    for (let iter = 0; iter < 2; iter += 1) {
      for (let i = 0; i < n; i += 1) {
        for (let j = i + 1; j < n; j += 1) {
          const dx = mobile[j].x - mobile[i].x;
          const dy = mobile[j].y - mobile[i].y;
          const d = Math.hypot(dx, dy);
          if (d > 0.0001 && d < 0.14) {
            const push = (0.14 - d) * 0.5;
            mobile[i].x -= (dx / d) * push;
            mobile[i].y -= (dy / d) * push;
            mobile[j].x += (dx / d) * push;
            mobile[j].y += (dy / d) * push;
            mobile[i].x = cl(mobile[i].x, 0.14, 0.86);
            mobile[i].y = cl(mobile[i].y, 0.08, 0.78);
            mobile[j].x = cl(mobile[j].x, 0.14, 0.86);
            mobile[j].y = cl(mobile[j].y, 0.08, 0.78);
          }
        }
      }
    }

    for (let i = 0; i < n; i += 1) {
      const cluster = clusters[i];
      const r = rank.get(i) ?? i;
      // 桌面：围绕标题右侧的 C 形双云臂。
      // 主核贴在标题右缘外，其余团沿两条贝塞尔臂向右上/右下展开，
      // 让星云和标题产生明确的左右构图关系，而不是一条随机横弧。
      const introRect = introEl ? introEl.getBoundingClientRect() : null;
      const introLeft = introRect ? (introRect.left - hostRect.left) / Math.max(1, width) : 0.18;
      const introRight = introRect ? (introRect.right - hostRect.left) / Math.max(1, width) : 0.5;
      const safeLeft = cl(introRight + 0.02, 0.5, 0.68);
      const safeRight = Math.min(0.94, safeLeft + 0.38);
      const coreX = safeLeft + (safeRight - safeLeft) * 0.12;
      const coreY = 0.48;
      let dcx;
      let dcy;
      if (r === 0 || n === 1) {
        dcx = coreX + cluster.jx * 0.4;
        dcy = coreY + cluster.jy * 0.4;
      } else {
        // 三臂扇形：左臂穿到标题背后，右上/右下两臂向外展开，
        // 标题在星云内部，而不是星云全挤在右半边。
        const arm = (r - 1) % 3;
        const step = Math.floor((r - 1) / 3);
        const u = Math.min(1, 0.34 + step * 0.28);
        let endX;
        let endY;
        let ctlX;
        let ctlY;
        if (arm === 0) {
          endX = Math.max(0.08, introLeft - 0.06);
          endY = 0.52;
          ctlX = introLeft + 0.2;
          ctlY = 0.38;
        } else if (arm === 1) {
          endX = safeRight;
          endY = 0.22;
          ctlX = safeLeft + (safeRight - safeLeft) * 0.6;
          ctlY = 0.32;
        } else {
          endX = safeRight;
          endY = 0.76;
          ctlX = safeLeft + (safeRight - safeLeft) * 0.6;
          ctlY = 0.64;
        }
        const w = 1 - u;
        dcx = w * w * coreX + 2 * w * u * ctlX + u * u * endX;
        dcy = w * w * coreY + 2 * w * u * ctlY + u * u * endY;
        dcx += cluster.jx * 0.5;
        dcy += cluster.jy * 0.5;
      }
      cluster.cx = mobile[i].x + (dcx - mobile[i].x) * desk;
      cluster.cy = mobile[i].y + (dcy - mobile[i].y) * desk;
      // 手机端云团铺开程度略小，随宽度连续放大
      cluster.spread = cluster.baseSpread * (0.7 + 0.3 * desk);
    }

    // 旋转中心 = 星团按篇数加权的中心
    let sx = 0;
    let sy = 0;
    let sw = 0;
    for (const cluster of clusters) {
      const w = Math.max(1, cluster.count);
      sx += cluster.cx * w;
      sy += cluster.cy * w;
      sw += w;
    }
    if (sw > 0) {
      pivotX = sx / sw;
      pivotY = sy / sw;
    }
  };

  // 手机端：把超过 10 篇的大组拆成多个亚团，沿纵向带铺开。
  // 每篇文章仍然只对应一颗星，只是不再让一个超大团压过其他团。
  const renderGroups = [];
  for (const group of groups) {
    if (group.count > 10) {
      const parts = Math.min(3, Math.ceil(group.count / 8));
      let remaining = group.count;
      for (let part = 0; part < parts; part += 1) {
        const size = part === parts - 1 ? remaining : Math.ceil(group.count / parts);
        remaining -= size;
        renderGroups.push({ ...group, count: size });
      }
    } else {
      renderGroups.push(group);
    }
  }

  const clusters = [];
  for (let g = 0; g < renderGroups.length; g += 1) {
    const group = renderGroups[g];
    const count = group.count;
    const cluster = {
      kind: group.kind,
      count,
      cx: 0.5,
      cy: 0.5,
      // 团越大铺得越开（单位：画幅短边的比例）
      baseSpread: 0.1 + Math.sqrt(count) * 0.032,
      spread: 0.1 + Math.sqrt(count) * 0.032,
      z: (rand() - 0.5) * 140,

      // 固定的随机极坐标：形成有疏密的团簇，而不是等距螺旋
      mAngle: rand() * Math.PI * 2,
      mRad: Math.pow(rand(), 0.72),
      // 极慢的呼吸：每团绕基准位置漂移，并让浓度轻微起伏
      breath: rand() * Math.PI * 2,
      driftSpeed: 0.05 + rand() * 0.04,
      driftAmp: 0.008 + rand() * 0.008,
      jx: (rand() - 0.5) * 0.03,
      jy: (rand() - 0.5) * 0.03,
      dir: g % 2 === 0 ? 1 : -1,
      rot: rand() * Math.PI * 2,
      stars: [],
      lobes: [],
      dust: [],
      lanes: [],
    };

    // 云瓣：只在 WebGL 不可用时作为 2D 回落的近似形状。
    for (let l = 0; l < 3; l += 1) {
      cluster.lobes.push({
        angle: rand() * Math.PI * 2,
        dist: 0.18 + rand() * 0.42,
        size: 1.35 + rand() * 0.55,
        tilt: rand() * Math.PI,
        phase: rand() * Math.PI * 2,
        hue: l,
        dir: rand() > 0.5 ? 1 : -1,
      });
    }

    // 尘埃纹理：围绕簇心的高斯散布小颗粒，给云团颗粒感。
    const dustCount = count >= 8 ? 46 : 22;
    for (let d = 0; d < dustCount; d += 1) {
      const angle = rand() * Math.PI * 2;
      const radius = Math.sqrt(rand()) * (0.45 + rand() * 0.75);
      cluster.dust.push({
        ox: Math.cos(angle) * radius,
        oy: Math.sin(angle) * radius * 0.9,
        size: 0.5 + Math.pow(rand(), 2) * 1.8,
        alpha: 0.05 + rand() * 0.1,
        hue: 1 + Math.floor(rand() * 5),
        phase: rand() * Math.PI * 2,
      });
    }

    // 暗色主题的暗尘带：只给大团一条，压在云上做吸收感。
    if (count >= 8) {
      cluster.lanes.push({
        a0: rand() * Math.PI * 2,
        arc: 0.8 + rand() * 1.0,
        r0: 0.2 + rand() * 0.3,
        r1: 0.25 + rand() * 0.35,
        bulge: 0.7 + rand() * 0.4,
        width: 12 + rand() * 10,
      });
    }

    for (let i = 0; i < count; i += 1) {
      const angle = rand() * Math.PI * 2;
      const radius = Math.abs(gauss());
      // 星色以白/冰蓝为主，金色与玫瑰色少量点缀（权重固定，刷新不变）
      const roll = rand();
      const hue = roll < 0.45 ? 0 : roll < 0.75 ? 1 : roll < 0.9 ? 2 : 3;
      cluster.stars.push({
        // 相对簇心的偏移（单位是 spread），布局变了位置自动跟着走
        ox: Math.cos(angle) * radius,
        oy: Math.sin(angle) * radius * 0.92,
        // 景深：团内再分前后，相机摆动时同一团里也有层次
        z: cluster.z + (rand() - 0.5) * 90,
        // 少数亮星 + 多数小星
        r: 1.05 + Math.pow(rand(), 2) * 1.9,
        phase: rand() * Math.PI * 2,
        speed: 0.16 + rand() * 0.22,
        amp: 0.5 + rand() * 0.8,
        flash: 0.68 + Math.pow(rand(), 2) * 0.32,
        hue,
      });
    }

    clusters.push(cluster);
  }

  const clusterDrift = (cluster, t) => ({
    x: Math.cos(t * cluster.driftSpeed + cluster.breath) * cluster.driftAmp,
    y: Math.sin(t * cluster.driftSpeed * 0.82 + cluster.breath) * cluster.driftAmp * 0.8,
  });

  // 相机：指针悬停给一个小角度，拖拽给大角度；松手后缓慢回正。
  // 相机可旋转范围：比原来更大，3D 摆动更明显
  const MAX_YAW = 0.85;
  const MAX_PITCH = 0.55;

  const camera = {
    yaw: 0,
    pitch: 0,
    targetYaw: 0,
    targetPitch: 0,
    dragging: false,
    vYaw: 0,
    vPitch: 0,
  };
  const pointer = { x: -9999, y: -9999, inside: false };
  let lastInteraction = 0;
  const ripples = [];
  let touchGlow = null;
  let motionOff = false;
  try {
    motionOff = localStorage.getItem('blog-motion') === 'off';
  } catch {
  }
  const FOCAL = 720;

  const pivot = () => ({ x: width * pivotX, y: height * pivotY });

  const project = (x, y, z) => {
    const p = pivot();
    const dx = x - p.x;
    const dy = y - p.y;
    const cy = Math.cos(camera.yaw);
    const sy = Math.sin(camera.yaw);
    const x1 = dx * cy + z * sy;
    const z1 = -dx * sy + z * cy;
    const cp = Math.cos(camera.pitch);
    const sp = Math.sin(camera.pitch);
    const y1 = dy * cp - z1 * sp;
    const z2 = dy * sp + z1 * cp;
    const scale = FOCAL / Math.max(160, FOCAL - z2);
    return { x: p.x + x1 * scale, y: p.y + y1 * scale, scale };
  };

  // ---- 10-cloud.js ----
  // ---------- WebGL 云层 ----------
  let gl = null;
  let glProgram = null;
  let glBuffer = null;
  let glClusterTex = null;
  let glColorTex = null;
  let glStarTex = null;
  let glRippleTex = null;
  let starLightCanvas = null;
  let starLightCtx = null;
  let glUniforms = null;
  let glScale = 0.5;
  let glChecked = false;
  // 自适应画质：0 高 / 1 中 / 2 低，按帧时间升降
  let quality = 0;
  const qualityScale = [1, 0.85, 0.7];
  document.documentElement.dataset.nebulaQuality = '0';

  const VERT = `attribute vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

  const FRAG = `precision mediump float;

uniform vec2 uRes;
uniform float uTime;
uniform float uTheme;
uniform vec2 uShift;
uniform float uRot;
uniform float uCount;
uniform float uAlpha;
uniform float uSat;
uniform float uBright;
uniform float uNarrow;
uniform vec3 uPointer;
uniform sampler2D uRipples;
uniform sampler2D uClusters;
uniform sampler2D uColors;
uniform sampler2D uStarLight;

float hash21(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + vec2(1.7, -2.3);
    a *= 0.5;
  }
  return v;
}

vec2 rot2(vec2 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  uv.y = 1.0 - uv.y;
  float aspect = uRes.x / uRes.y;
  // 指针附近的气体轻微吸附/旋涡
  vec2 pd = (uv - uPointer.xy) * vec2(aspect, 1.0);
  float pdist = length(pd);
  float pforce = exp(-pdist * pdist / 0.015) * uPointer.z;
  vec2 uvW = uv + (pd / max(pdist, 0.0001)) * pforce * 0.025;

  vec2 p = (uvW - 0.5) * vec2(aspect, 1.0);
  p = rot2(p, uRot) + uShift;

  vec2 q = p * 3.1 + vec2(uTime * 0.012, -uTime * 0.009);
  float warp = fbm(q * 0.75);
  float n1 = fbm(q + warp * 0.75);
  float n2 = fbm(q * 2.0 + vec2(uTime * 0.006, -uTime * 0.011));
  // 高频细节：让云团内部出现丝状纹理，而不是一块均匀的雾
  float detail = fbm(q * 6.0 + warp * 0.6);

  float dens = 0.0;
  float core = 0.0;
  // 只有最大的团产生主亮核（第 14 槽存核心索引）
  float coreIdx = texture2D(uClusters, vec2(14.5 / 16.0, 0.5)).r * 255.0;

  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    float active = step(fi, uCount - 0.5);
    vec4 data = texture2D(uClusters, vec2((fi + 0.5) / 16.0, 0.5));
    vec2 d = (uvW - data.xy) * vec2(aspect, 1.0);
    float r = max(0.02, data.z * (1.0 + sin(uTime * 0.09 + fi * 1.7) * 0.035));
    // 每团拉成不同方向的椭圆，再叠一个偏心子团：像被潮汐/星风拉开的云
    // 每个团的椭圆方向做固定哈希抖动，避免 fi*2.1 的规律序列
    float tilt = fi * 1.7 + fract(fi * 0.6180339) * 4.2;
    vec2 rd = rot2(d, tilt + uTime * 0.008);
    rd.y *= 0.62;
    float g = exp(-dot(rd, rd) / (r * r));
    g *= g;
    vec2 off = vec2(cos(fi * 3.3), sin(fi * 3.3)) * r * 0.5;
    vec2 d2 = d - off;
    float g2 = exp(-dot(d2, d2) / (r * r * 0.35)) * 0.55;
    // 远层：随相机偏移更多的第二层云，形成体积视差
    vec2 dFar = d - uShift * 0.4;
    float gFar = exp(-dot(dFar, dFar) / (r * r * 1.25)) * 0.3;
    g += g2 + gFar;
    float shape = smoothstep(0.34, 0.62, n1 + g * 0.5);
    shape *= 0.38 + detail * 0.96;
    shape *= 1.0 - smoothstep(0.6, 0.8, n2) * 0.35;
    float w = g * shape * data.w * active;
    dens += w;
    float isCore = 1.0 - step(0.5, abs(fi - coreIdx));
    core += exp(-dot(d, d) / (r * r * 0.04)) * data.w * active * isCore;
  }

  // 团与团之间的稀薄介质，避免星云只像几个孤立的圆
  float mist = smoothstep(0.4, 0.82, n1) * 0.05;
  dens += mist;

  // 全局包络：把多个团连成一整片星云（body 存在 cluster 纹理第 15 槽）
  vec4 body = texture2D(uClusters, vec2(15.5 / 16.0, 0.5));
  vec2 bd = (uv - body.xy) * vec2(aspect, 1.0) / max(0.001, body.z * (1.0 + sin(uTime * 0.11) * 0.05));
  dens += exp(-dot(bd, bd)) * smoothstep(0.3, 0.68, n1) * body.w;

  // 四色相由不同频率的噪声分别控制，各占一小片、互相穿插：
  // 蓝/青打底，玫瑰在中频噪声里成片，金色只在高频细节的尖峰里出现。
  // 没有任何一个色相能铺满整片，也不会按到中心的距离形成色带。
  vec3 cBlue = texture2D(uColors, vec2(0.03125, 0.5)).rgb;
  vec3 cGold = texture2D(uColors, vec2(0.09375, 0.5)).rgb;
  vec3 cTeal = texture2D(uColors, vec2(0.15625, 0.5)).rgb;
  vec3 cRose = texture2D(uColors, vec2(0.21875, 0.5)).rgb;
  vec3 cCore = texture2D(uColors, vec2(0.28125, 0.5)).rgb;

  // 一条连续的色相梯度穿过整片星云：蓝 → 青 → 玫瑰。
  // 空间位置给一个很缓的偏移，低频噪声只做轻微扰动，
  // 所以相邻像素的色相总是接近的，不会出现独立色块或碎块拼接。
  // 色相场挂在「星云空间」：p 已经过相机旋转/平移，颜色会跟着星云一起转。
  // 同时让高密度/核心更冷，低密度外缘更暖，颜色不再是屏幕上的固定色带。
  float hot = smoothstep(0.35, 1.5, core);
  float edge = 1.0 - smoothstep(0.05, 0.55, dens);
  float hueT = clamp(
    0.5 +
    p.x * 0.55 +
    p.y * 0.3 +
    (n1 - 0.5) * 0.45 +
    (detail - 0.5) * 0.12 -
    hot * 0.3 +
    edge * 0.14,
    0.0, 1.0
  );
  vec3 col;
  if (hueT < 0.5) {
    col = mix(cBlue, cTeal, smoothstep(0.0, 0.5, hueT));
  } else {
    col = mix(cTeal, cRose, smoothstep(0.5, 1.0, hueT));
  }

  // 金色尘埃：只在高频尖峰出现，面积很小
  col = mix(col, cGold, smoothstep(0.82, 0.94, detail) * 0.16);

  // 中心冷白核：只做很轻的一层，不形成明显的球
  float coreZone = smoothstep(0.6, 1.6, core);
  col = mix(col, cCore, coreZone * (0.3 + 0.12 * uTheme));
  col *= 0.78 + detail * 0.44;
  float alpha = smoothstep(0.03, 0.82, dens);
  // 亮色放缓高频起伏，避免纸上出现粉尘颗粒；暗色保留强对比
  alpha *= mix(0.72 + detail * 0.5, 0.42 + detail * 1.05, uTheme);
  alpha = clamp(alpha + coreZone * 0.03, 0.0, 1.0);

  float lane = smoothstep(0.5, 0.8, n2) * clamp(dens * 3.0, 0.0, 1.0);
  float laneCol = mix(0.1, 0.52, uTheme);
  float laneAlpha = mix(0.4, 0.34, uTheme);
  col *= 1.0 - lane * laneCol;
  alpha *= 1.0 - lane * laneAlpha;
  // 细纤维：用高频细节刻出细丝，避免只剩一大团雾
  float threads = smoothstep(0.52, 0.78, detail);
  col *= 1.0 - threads * 0.24;
  alpha *= 1.0 - threads * 0.1;

  // 星光照亮周围气体：星不是浮在云上的贴片，而是嵌在云里
  vec4 slTex = texture2D(uStarLight, uv);
  float slA = clamp(slTex.a, 0.0, 1.0);
  col += slTex.rgb * slA * (0.2 + uTheme * 0.4) * (0.55 + dens * 0.9);
  alpha += slA * 0.16;

  // 冲击波经过云层时，气体也亮起一圈；最多同时 3 圈
  for (int k = 0; k < 3; k++) {
    vec4 rip = texture2D(uRipples, vec2((float(k) + 0.5) / 4.0, 0.5));
    float ripAge = clamp(rip.z, 0.0, 1.0);
    vec2 rd = (uv - rip.xy) * vec2(aspect, 1.0);
    float ripR = 0.02 + ripAge * 0.55;
    float ring = exp(-pow((length(rd) - ripR) / 0.04, 2.0)) * (1.0 - ripAge) * rip.w;
    col += cCore * ring * 0.35;
    alpha += ring * 0.1;
  }

  // 恒星照亮的那团气体：核心向暖白提亮
  vec3 warm = vec3(1.0, 0.95, 0.88);
  col = mix(col, warm, clamp(core * (uTheme * 0.3 + 0.18), 0.0, 0.65));
  alpha = clamp(alpha + core * 0.1, 0.0, 1.0);

  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, uSat);
  col = clamp(col * uBright, 0.0, 1.0);
  // 细节同时作用在透明度上：纸上的云才有厚薄，不是一层均匀色膜
  alpha *= 0.68 + detail * 0.62;
  // 手机竖屏：标题区云气柔化，保证文字对比；下半屏保持完整
  alpha *= mix(1.0, 0.94 + 0.06 * smoothstep(0.12, 0.3, uv.y), uNarrow);

  // 画布边缘淡出，避免云被裁出一条直边
  float edgeFade =
    smoothstep(0.0, 0.06, uv.x) * smoothstep(0.0, 0.06, 1.0 - uv.x) *
    smoothstep(0.0, 0.06, uv.y) * smoothstep(0.0, 0.06, 1.0 - uv.y);
  alpha *= edgeFade * uAlpha;

  gl_FragColor = vec4(col, alpha);
}`;

  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      // 着色器失败时回落 2D；把编译错误留在控制台，便于定位
      console.warn('[nebula] shader compile failed:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  };

  const initGl = () => {
    if (cloudCanvas === starCanvas) return false;
    try {
      gl = cloudCanvas.getContext('webgl', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      gl = null;
    }
    if (!gl) return false;

    const vs = compile(gl.VERTEX_SHADER, VERT);
    // 手机端少一层 FBM octave：首帧更快，纹理依旧够用
    const fragmentSource = window.innerWidth <= 1024 ? FRAG.replace('i < 4', 'i < 3') : FRAG;
    const fs = compile(gl.FRAGMENT_SHADER, fragmentSource);
    if (!vs || !fs) {
      gl = null;
      return false;
    }
    glProgram = gl.createProgram();
    gl.attachShader(glProgram, vs);
    gl.attachShader(glProgram, fs);
    gl.linkProgram(glProgram);
    if (!gl.getProgramParameter(glProgram, gl.LINK_STATUS)) {
      console.warn('[nebula] program link failed:', gl.getProgramInfoLog(glProgram));
      gl = null;
      return false;
    }
    gl.useProgram(glProgram);

    glBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, glBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(glProgram, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    glClusterTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, glClusterTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 16, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(16 * 4));

    glColorTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, glColorTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 16, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(16 * 4));

    // 星光纹理：把星点画成一张小图，云层着色器采样它，让星照亮周围气体
    starLightCanvas = document.createElement('canvas');
    starLightCanvas.width = 256;
    starLightCanvas.height = 256;
    starLightCtx = starLightCanvas.getContext('2d');
    glStarTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, glStarTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

    // 冲击波纹理：4×1，最多同时 3 圈
    glRippleTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, glRippleTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 4, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(16));

    glUniforms = {
      res: gl.getUniformLocation(glProgram, 'uRes'),
      time: gl.getUniformLocation(glProgram, 'uTime'),
      theme: gl.getUniformLocation(glProgram, 'uTheme'),
      shift: gl.getUniformLocation(glProgram, 'uShift'),
      rot: gl.getUniformLocation(glProgram, 'uRot'),
      count: gl.getUniformLocation(glProgram, 'uCount'),
      alpha: gl.getUniformLocation(glProgram, 'uAlpha'),
      sat: gl.getUniformLocation(glProgram, 'uSat'),
      bright: gl.getUniformLocation(glProgram, 'uBright'),
      narrow: gl.getUniformLocation(glProgram, 'uNarrow'),
      pointer: gl.getUniformLocation(glProgram, 'uPointer'),
      ripples: gl.getUniformLocation(glProgram, 'uRipples'),
      clusters: gl.getUniformLocation(glProgram, 'uClusters'),
      colors: gl.getUniformLocation(glProgram, 'uColors'),
      starLight: gl.getUniformLocation(glProgram, 'uStarLight'),
    };

    gl.disable(gl.DEPTH_TEST);
    // 单次全屏三角形，直接写 straight alpha；开混合会把颜色预乘一次
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    uploadGlColors();
    return true;
  };

  const uploadGlColors = () => {
    if (!gl || !glColorTex) return;
    const data = new Uint8Array(16 * 4);
    // 槽位 0-3：核心蓝白 / 青 / 金 / 橙红外缘 —— 着色器按距离采样
    const roles = [palette[1], palette[2], palette[3], palette[4], palette[5]];
    for (let i = 0; i < 16; i += 1) {
      const color = roles[i] || [0, 0, 0];
      data[i * 4] = color[0];
      data[i * 4 + 1] = color[1];
      data[i * 4 + 2] = color[2];
      data[i * 4 + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, glColorTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 16, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  };

  const drawGl = (t) => {
    if (!gl) return;
    drawStarLight(t);
    const active = Math.min(clusters.length, 12);
    const data = new Uint8Array(16 * 4);
    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    // 半径/权重也随宽度连续插值，不再在 1024 处跳变
    const desk = smoothstep(864, 1184, window.innerWidth);
    const mobile = 1 - desk;
    const mobileRadius = isDark ? 0.68 : 0.8;
    const radiusFactor = mobileRadius + (1.3 - mobileRadius) * desk;
    for (let i = 0; i < active; i += 1) {
      const cluster = clusters[i];
      const drift = clusterDrift(cluster, t);
      const p = project((cluster.cx + drift.x) * width, (cluster.cy + drift.y) * height, cluster.z);
      const radius = Math.min(0.62, Math.max(0.03, cluster.spread * radiusFactor * p.scale));
      const mobileWeight = isDark
        ? 0.5 + Math.min(0.5, cluster.count * 0.012)
        : 0.68 + Math.min(0.08, cluster.count * 0.004);
      const desktopWeight = 0.35 + Math.min(0.65, cluster.count * 0.02);
      let weight = desktopWeight + (mobileWeight - desktopWeight) * mobile;
      weight *= 1 + Math.sin(t * 0.08 + cluster.breath) * 0.12;
      // 手机端上半屏的团轻一点，避免压住头像/标题
      const upper = Math.min(1, Math.max(0, (cluster.cy - 0.12) / 0.45));
      weight *= 1 - mobile * 0.08 * (1 - upper);
      data[i * 4] = Math.round((p.x / width) * 255);
      data[i * 4 + 1] = Math.round((p.y / height) * 255);
      data[i * 4 + 2] = Math.round(radius * 255);
      data[i * 4 + 3] = Math.round(Math.min(1, weight) * 255);
      const px = p.x / width;
      const py = p.y / height;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    // 第 14 槽：主亮核索引（按篇数最大的团）
    let coreIndex = 0;
    let coreScore = -1;
    for (let i = 0; i < active; i += 1) {
      const cluster = clusters[i];
      const dist = Math.hypot(cluster.cx - pivotX, cluster.cy - pivotY);
      // 大团优先，但离中心越远分数越低，主亮核不会落在边缘
      const score = cluster.count / (0.18 + dist * 2.5);
      if (score > coreScore) {
        coreScore = score;
        coreIndex = i;
      }
    }
    data[14 * 4] = coreIndex;
    data[14 * 4 + 1] = 0;
    data[14 * 4 + 2] = 0;
    data[14 * 4 + 3] = 255;

    // 第 15 槽：全局包络中心/半径/强度
    const bodyX = (minX + maxX) / 2;
    const bodyY = (minY + maxY) / 2;
    const bodyR = Math.max(0.18, Math.max(maxX - minX, maxY - minY) * 0.62);
    data[15 * 4] = Math.round(bodyX * 255);
    data[15 * 4 + 1] = Math.round(bodyY * 255);
    data[15 * 4 + 2] = Math.round(Math.min(1, bodyR) * 255);
    data[15 * 4 + 3] = Math.round(0.22 * 255);
    gl.bindTexture(gl.TEXTURE_2D, glClusterTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 16, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);

    gl.useProgram(glProgram);
    gl.viewport(0, 0, cloudCanvas.width, cloudCanvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(glUniforms.res, cloudCanvas.width, cloudCanvas.height);
    gl.uniform1f(glUniforms.time, t);
    gl.uniform1f(glUniforms.theme, isDark ? 1 : 0);
    gl.uniform2f(glUniforms.shift, camera.yaw * 0.12, -camera.pitch * 0.12);
    gl.uniform1f(glUniforms.rot, camera.yaw * 0.18);
    gl.uniform1f(glUniforms.count, active);
    // 浓度/饱和/顶部柔化都随宽度连续插值
    gl.uniform1f(glUniforms.alpha, isDark ? 0.88 + 0.12 * mobile : 0.62 + 0.33 * mobile);
    gl.uniform1f(glUniforms.sat, isDark ? 1.2 : 1.3 + 0.25 * mobile);
    gl.uniform1f(glUniforms.bright, 1.0);
    gl.uniform1f(glUniforms.narrow, mobile);
    const pointerForce = pointer.inside && !camera.dragging ? 0.65 : 0;
    gl.uniform3f(
      glUniforms.pointer,
      width > 0 ? pointer.x / width : 0.5,
      height > 0 ? pointer.y / height : 0.5,
      pointerForce,
    );
    const rippleData = new Uint8Array(16);
    const latest = ripples.slice(-3);
    for (let k = 0; k < 3; k += 1) {
      const rip = latest[k];
      if (!rip) continue;
      const age = Math.min(1, Math.max(0, (performance.now() - rip.t0) / 1100));
      rippleData[k * 4] = Math.round((rip.x / width) * 255);
      rippleData[k * 4 + 1] = Math.round((rip.y / height) * 255);
      rippleData[k * 4 + 2] = Math.round(age * 255);
      rippleData[k * 4 + 3] = Math.round((1 - age) * 255);
    }
    gl.bindTexture(gl.TEXTURE_2D, glRippleTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 4, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rippleData);


    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, glClusterTex);
    gl.uniform1i(glUniforms.clusters, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, glColorTex);
    gl.uniform1i(glUniforms.colors, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, glStarTex);
    gl.uniform1i(glUniforms.starLight, 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, glRippleTex);
    gl.uniform1i(glUniforms.ripples, 3);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  // ---------- 2D 云层回落 ----------
  const drawEnvelope2D = (t) => {
    const cx = pivotX * width;
    const cy = pivotY * height;
    const radius = Math.min(width, height) * (0.42 + Math.sin(t * 0.08) * 0.02);
    if (radius <= 4) return;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
    grad.addColorStop(0, `rgba(${palette[1].join(', ')}, ${isDark ? 0.1 : 0.06})`);
    grad.addColorStop(0.55, `rgba(${palette[3].join(', ')}, ${isDark ? 0.045 : 0.03})`);
    grad.addColorStop(1, `rgba(${palette[3].join(', ')}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  };

  // 与 GL 的连续色场对齐：蓝 → 青 → 玫瑰，按团在布局中的位置取色。
  const mixColor = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const colorOf = (cluster, lobeHue) => {
    const t = Math.min(1, Math.max(0, 0.5 +
      (cluster.cx - 0.5) * 0.55 +
      (cluster.cy - 0.5) * 0.3 +
      (lobeHue - 1) * 0.05));
    const col = t < 0.5
      ? mixColor(palette[1], palette[3], t * 2)
      : mixColor(palette[3], palette[4], (t - 0.5) * 2);
    return col.join(', ');
  };

  const drawClouds2D = (t) => {
    ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
    for (const cluster of clusters) {
      const drift = clusterDrift(cluster, t);
      const spreadPx = cluster.spread * Math.min(width, height);
      const strength = Math.min(
        isDark ? 0.38 : 0.24,
        cloudAlpha * (0.72 + Math.min(1.1, cluster.count * 0.03)),
      );
      const lobeCount = window.innerWidth <= 1024 ? 2 : 3;
      for (let l = 0; l < lobeCount; l += 1) {
        const lobe = cluster.lobes[l];
        const ang = lobe.angle + t * 0.014 * lobe.dir + Math.sin(t * 0.11 + lobe.phase) * 0.06;
        const cx = (cluster.cx + drift.x) * width + Math.cos(ang) * spreadPx * lobe.dist;
        const cy = (cluster.cy + drift.y) * height + Math.sin(ang) * spreadPx * lobe.dist * 0.85;
        const edge = Math.min(cx, width - cx, cy, height - cy);
        const radius = Math.min(spreadPx * lobe.size, edge / 1.45);
        if (radius <= 8) continue;
        const breathe = 1 + Math.sin(t * 0.16 + lobe.phase) * 0.08;
        const color = colorOf(cluster, lobe.hue);
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * breathe);
        grad.addColorStop(0, `rgba(${color}, ${strength})`);
        grad.addColorStop(0.32, `rgba(${color}, ${strength * 0.62})`);
        grad.addColorStop(0.62, `rgba(${color}, ${strength * 0.26})`);
        grad.addColorStop(0.85, `rgba(${color}, ${strength * 0.06})`);
        grad.addColorStop(1, `rgba(${color}, 0)`);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(lobe.tilt + ang * 0.35);
        ctx.scale(1.38, 0.82);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, radius * breathe, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  };

  const drawCores2D = (t) => {
    // 与 GL 一致：只画一个靠近中心的主核
    let coreIndex = 0;
    let coreScore = -1;
    for (let i = 0; i < clusters.length; i += 1) {
      const cluster = clusters[i];
      const dist = Math.hypot(cluster.cx - pivotX, cluster.cy - pivotY);
      const score = cluster.count / (0.18 + dist * 2.5);
      if (score > coreScore) {
        coreScore = score;
        coreIndex = i;
      }
    }
    for (let i = 0; i < clusters.length; i += 1) {
      const cluster = clusters[i];
      if (i !== coreIndex) continue;
      const drift = clusterDrift(cluster, t);
      const spreadPx = cluster.spread * Math.min(width, height);
      const cx = (cluster.cx + drift.x) * width;
      const cy = (cluster.cy + drift.y) * height;
      const edge = Math.min(cx, width - cx, cy, height - cy);
      const radius = Math.min(spreadPx * 0.5, edge / 1.3);
      if (radius <= 12) continue;
      const breathe = 1 + Math.sin(t * 0.12 + cluster.rot) * 0.06;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * breathe);
      if (isDark) {
        ctx.globalCompositeOperation = 'lighter';
        grad.addColorStop(0, 'rgba(255, 242, 226, 0.18)');
        grad.addColorStop(0.32, 'rgba(255, 228, 206, 0.07)');
        grad.addColorStop(0.7, 'rgba(255, 220, 198, 0.02)');
        grad.addColorStop(1, 'rgba(255, 220, 198, 0)');
      } else {
        ctx.globalCompositeOperation = 'destination-out';
        grad.addColorStop(0, 'rgba(0, 0, 0, 0.16)');
        grad.addColorStop(0.4, 'rgba(0, 0, 0, 0.07)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * breathe, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  };

  const drawDust2D = (t) => {
    ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
    for (const cluster of clusters) {
      const drift = clusterDrift(cluster, t);
      const spreadPx = cluster.spread * Math.min(width, height);
      const cx = (cluster.cx + drift.x) * width;
      const cy = (cluster.cy + drift.y) * height;
      const rot = t * 0.01 * cluster.dir + cluster.rot;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      for (const dust of cluster.dust) {
        const dx = dust.ox * spreadPx;
        const dy = dust.oy * spreadPx;
        const x = cx + dx * cos - dy * sin;
        const y = cy + dx * sin + dy * cos;
        const twinkle = 0.7 + Math.sin(t * 0.5 + dust.phase) * 0.3;
        const color = colorOf(cluster, dust.hue);
        ctx.fillStyle = `rgba(${color}, ${dust.alpha * twinkle * (isDark ? 0.8 : 0.7)})`;
        ctx.beginPath();
        ctx.arc(x, y, dust.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  };

  // ---- 20-stars.js ----
  // ---------- 星点 ----------
  const starColorOf = (hue) => (isDark ? STAR_DARK : STAR_LIGHT)[hue % 4] ?? starTint.join(', ');

  // 星点/星光都用预渲染 sprite，避免每帧创建上百个径向渐变
  const starSpriteCache = new Map();
  const starSprite = (color, kind) => {
    const key = `${kind}|${color}`;
    const cached = starSpriteCache.get(key);
    if (cached) return cached;
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, `rgba(${color}, 1)`);
    if (kind === 'light') {
      grad.addColorStop(0.45, `rgba(${color}, 0.45)`);
    } else {
      grad.addColorStop(0.28, `rgba(${color}, 0.45)`);
      grad.addColorStop(0.62, `rgba(${color}, 0.14)`);
    }
    grad.addColorStop(1, `rgba(${color}, 0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    starSpriteCache.set(key, canvas);
    return canvas;
  };

  const shockBoost = (x, y) => {
    let boost = 0;
    for (const ripple of ripples) {
      const age = (performance.now() - ripple.t0) / 1000;
      if (age < 0 || age > 1.1) continue;
      const radius = 24 + Math.pow(age, 0.7) * 230;
      const dist = Math.hypot(x - ripple.x, y - ripple.y);
      const band = Math.abs(dist - radius);
      if (band < 34) {
        boost += (1 - age / 1.1) * (1 - band / 34) * 0.9;
      }
    }
    return boost;
  };

  // 同一套星点状态给两张画布共用：星点层画星核，星光层画它照亮的气体。
  const starState = (cluster, star, t) => {
    const unit = Math.min(width, height);
    const drift = Math.sin(t * star.speed + star.phase) * star.amp;
    const driftY = Math.cos(t * star.speed * 0.85 + star.phase) * star.amp * 0.8;
    const wobble = clusterDrift(cluster, t);
    const worldX = (cluster.cx + wobble.x) * width + star.ox * cluster.spread * unit + drift;
    const worldY = (cluster.cy + wobble.y) * height + star.oy * cluster.spread * unit + driftY;
    const p = project(worldX, worldY, star.z);
    let x = p.x;
    let y = p.y;
    let boost = 0;

    // 指针引力：星星被轻轻吸向指针，并绕出一个很小的切线位移
    if (pointer.inside && !camera.dragging) {
      const dx = x - pointer.x;
      const dy = y - pointer.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 170 && dist > 0.001) {
        const near = 1 - dist / 170;
        const pull = near * near * 7;
        x -= (dx / dist) * pull;
        y -= (dy / dist) * pull;
        x += (-dy / dist) * pull * 0.55;
        y += (dx / dist) * pull * 0.55;
        boost = near * 0.55;
      }
    }

    boost += shockBoost(x, y);

    // 景深：团后方的星被气体衰减，前方的星更亮更大
    const depth = Math.min(1, Math.max(-1, (star.z - cluster.z) / 50));
    const depthNorm = (depth + 1) / 2;
    const twinkle = 0.86 + Math.sin(t * 0.7 + star.phase * 2.3) * 0.14;
    const alpha =
      Math.min(0.99, (star.flash * 0.9 + boost * 0.45) * twinkle) * (0.55 + 0.45 * depthNorm);
    const baseScale =
      Math.max(1, Math.min(1.9, unit / 420)) * (isDark ? 1 : 1.06) * (0.88 + 0.24 * depthNorm);

    return {
      x,
      y,
      boost,
      alpha,
      color: starColorOf(star.hue),
      core: star.r * baseScale * p.scale,
      depthNorm,
    };
  };

  // 星光层：把每颗星画成柔光，上传给云层着色器，让星照亮周围气体。
  // 这样星不是「浮在云上的贴片」，而是嵌在云里。
  let lastStarLight = 0;
  const drawStarLight = (t) => {
    if (!starLightCtx || !gl) return;
    // 星光变化很慢：按时间降频（质量档越低越少更新）
    const now = performance.now();
    const interval = quality === 2 ? 66 : quality === 1 ? 50 : 33;
    if (now - lastStarLight < interval) return;
    lastStarLight = now;
    const cw = starLightCanvas.width;
    const ch = starLightCanvas.height;
    starLightCtx.clearRect(0, 0, cw, ch);
    starLightCtx.globalCompositeOperation = 'lighter';

    for (const cluster of clusters) {
      for (const star of cluster.stars) {
        const state = starState(cluster, star, t);
        const radius = Math.max(1.5, ((state.core * 5.5) / width) * cw);
        const x = (state.x / width) * cw;
        const y = (state.y / height) * ch;
        const sprite = starSprite(state.color, 'light');
        starLightCtx.globalAlpha = state.alpha * (camera.dragging ? 0.22 : 0.28);
        starLightCtx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
      }
    }

    gl.bindTexture(gl.TEXTURE_2D, glStarTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, starLightCanvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  };

  const drawStars = (t, clear = true) => {
    if (clear) ctx.clearRect(0, 0, width, height);
    for (const cluster of clusters) {
      for (const star of cluster.stars) {
        const state = starState(cluster, star, t);
        const { x, y, boost, alpha, color, core } = state;

        const halo = core * 5.4;
        const sprite = starSprite(color, 'star');
        ctx.globalAlpha = alpha * (isDark ? 0.45 : 0.55);
        ctx.drawImage(sprite, x - halo, y - halo, halo * 2, halo * 2);
        ctx.globalAlpha = 1;

        if (quality < 2 && !(camera.dragging && frameEma > 20) && star.flash > 0.9 && boost < 0.15 && state.depthNorm > 0.45) {
          const spike = core * 8;
          ctx.strokeStyle = `rgba(${color}, ${alpha * 0.3})`;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(x - spike, y);
          ctx.lineTo(x + spike, y);
          ctx.moveTo(x, y - spike);
          ctx.lineTo(x, y + spike);
          ctx.moveTo(x - spike * 0.5, y - spike * 0.5);
          ctx.lineTo(x + spike * 0.5, y + spike * 0.5);
          ctx.moveTo(x - spike * 0.5, y + spike * 0.5);
          ctx.lineTo(x + spike * 0.5, y - spike * 0.5);
          ctx.stroke();
        }

        ctx.fillStyle = `rgba(${color}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(x, y, core, 0, Math.PI * 2);
        ctx.fill();

        if (boost > 0.02) {
          ctx.fillStyle = `rgba(${color}, ${boost * 0.55})`;
          ctx.beginPath();
          ctx.arc(x, y, core * 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 触摸点光晕：手指按下/拖动时有一个可感知的反馈
    if (touchGlow) {
      const age = (performance.now() - touchGlow.t0) / 650;
      if (age >= 1) {
        touchGlow = null;
      } else {
        const r = 16 + age * 34;
        const sprite = starSprite(starTint.join(', '), 'light');
        ctx.globalAlpha = (1 - age) * 0.32;
        ctx.drawImage(sprite, touchGlow.x - r, touchGlow.y - r, r * 2, r * 2);
        ctx.globalAlpha = 1;
      }
    }

    // 冲击波环：画在星点之后，让星点从环上「亮起来」
    const now = performance.now();
    for (const ripple of ripples) {
      const age = (now - ripple.t0) / 1000;
      if (age < 0 || age > 1.1) continue;
      const radius = 24 + Math.pow(age, 0.7) * 230;
      const alpha = (1 - age / 1.1) * 0.4;
      ctx.strokeStyle = `rgba(${starTint.join(', ')}, ${alpha})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(ripple.x, ripple.y, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
  };

  // 首帧后检查 WebGL 是否真的画出了东西：部分手机 GPU 会「编译通过但输出全透明」。
  // 空白就切回 2D 回落；正常则标记 ready，隐藏 CSS 静态星云兜底。
  const checkGlOutput = () => {
    if (!gl || glChecked) return;
    glChecked = true;
    try {
      const w = cloudCanvas.width;
      const h = cloudCanvas.height;
      gl.finish();
      const pixels = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let maxAlpha = 0;
      for (let i = 3; i < pixels.length; i += 16) {
        if (pixels[i] > maxAlpha) maxAlpha = pixels[i];
      }
      if (maxAlpha < 8) {
        // 输出空白：停用 WebGL，改走 Canvas 2D 画法
        gl = null;
        resize();
        draw(performance.now());
      }
    } catch {
      gl = null;
      resize();
      draw(performance.now());
    }
    document.documentElement.dataset.nebulaReady = 'true';
    document.documentElement.dataset.nebulaMode = gl ? 'gl' : '2d';
  };

  const draw = (time) => {
    const t = time / 1000;
    // 相机缓动与闲置呼吸；拖拽中直接跟手，不被缓动拉回
    if (camera.dragging) {
      camera.targetYaw = camera.yaw;
      camera.targetPitch = camera.pitch;
    } else if (Math.abs(camera.vYaw) > 0.0005 || Math.abs(camera.vPitch) > 0.0005) {
      // 松手后的惯性滑行
      camera.yaw += camera.vYaw;
      camera.pitch += camera.vPitch;
      camera.vYaw *= 0.92;
      camera.vPitch *= 0.92;
      camera.yaw = Math.max(-MAX_YAW, Math.min(MAX_YAW, camera.yaw));
      camera.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, camera.pitch));
    } else {
      camera.vYaw = 0;
      camera.vPitch = 0;
      camera.yaw += (camera.targetYaw + Math.sin(t * 0.08) * 0.012 - camera.yaw) * 0.07;
      camera.pitch += (camera.targetPitch - camera.pitch) * 0.07;
    }

    for (let i = ripples.length - 1; i >= 0; i -= 1) {
      if (performance.now() - ripples[i].t0 > 1200) ripples.splice(i, 1);
    }

    if (!gl) {
      document.documentElement.dataset.nebulaMode = '2d';
      ctx.clearRect(0, 0, width, height);
      drawEnvelope2D(t);
      drawClouds2D(t);
      drawCores2D(t);
      drawDust2D(t);
      drawStars(t, false);
    } else {
      drawGl(t);
      drawStars(t);
      checkGlOutput();
    }
  };

  // ---- 30-runtime.js ----
  // ---------- 尺寸 ----------
  const resize = () => {
    const rect = host.getBoundingClientRect();
    hostRect = rect;
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    starCanvas.width = Math.round(width * dpr);
    starCanvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (gl) {
      // 窄屏用更高的云层分辨率，否则丝状结构会被放大糊掉
      const mobileAmt = 1 - smoothstep(864, 1184, width);
      glScale = Math.min(0.78, 0.55 + 0.2 * mobileAmt + (dpr >= 1.5 ? 0.03 : 0)) * qualityScale[quality];
      cloudCanvas.width = Math.max(1, Math.round(width * glScale));
      cloudCanvas.height = Math.max(1, Math.round(height * glScale));
      if (starLightCanvas) {
        starLightCanvas.width = Math.max(96, Math.round(width * 0.3));
        starLightCanvas.height = Math.max(96, Math.round(height * 0.3));
      }
    }
    layout();
  };

  // ---------- 主循环 ----------
  let raf = 0;
  let running = false;
  let visible = false;
  let lastFrameTime = 0;
  let frameEma = 16;
  let frameSamples = 0;
  let lastQualityChange = 0;
  let pendingQuality = 0;
  let lastDebugPaint = 0;

  const frame = (time) => {
    if (lastFrameTime) {
      const dt = Math.min(120, time - lastFrameTime);
      frameEma = frameEma * 0.9 + dt * 0.1;
      frameSamples += 1;
    }
    lastFrameTime = time;

    // 每 90 帧评估一次；降档快、升档慢，避免来回抖
    if (frameSamples >= 90) {
      frameSamples = 0;
      const now = performance.now();
      if (now - lastQualityChange > 2500) {
        if (frameEma > 23 && quality < 2) pendingQuality = quality + 1;
        else if (frameEma < 17.5 && quality > 0) pendingQuality = quality - 1;
        // 画质档只在空闲/松手后切换，避免交互中分辨率突然变化
        if (pendingQuality !== quality && !camera.dragging && now - lastInteraction > 1200) {
          quality = pendingQuality;
          document.documentElement.dataset.nebulaQuality = String(quality);
          lastQualityChange = now;
          resize();
        }
      }
    }

    if (window.__paintNebulaDebug && time - lastDebugPaint > 500) {
      lastDebugPaint = time;
      window.__paintNebulaDebug();
    }
    if (perfPanel && time - lastPerfPaint > 400) {
      lastPerfPaint = time;
      perfPanel.textContent = `nebula ${Math.round(1000 / Math.max(1, frameEma))}fps · q${quality} · ${document.documentElement.dataset.nebulaMode || '—'}`;
    }

    draw(time);
    if (running) raf = requestAnimationFrame(frame);
  };

  const start = () => {
    if (running || reduce || motionOff) return;
    running = true;
    lastFrameTime = 0;
    raf = requestAnimationFrame(frame);
  };

  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };

  const sync = () => {
    if (!ready) return;
    if (visible && !document.hidden && !reduce && !motionOff) start();
    else stop();
    if (reduce || motionOff) draw(performance.now());
  };

  // ---- 40-interactions.js ----
  // ---------- 交互 ----------
  const isInteractive = (target) =>
    target instanceof Element &&
    !!target.closest('a, button, input, textarea, select, summary, [role="button"], [data-no-nebula]');

  const inHero = (x, y) =>
    x >= hostRect.left && x <= hostRect.right && y >= hostRect.top && y <= hostRect.bottom;

  let down = null;

  // 拖动星云时锁住文本选中：否则鼠标划过标题区会留下蓝色选区。
  const setDragLock = (on) => {
    document.body.classList.toggle('nebula-dragging', on);
    if (on) window.getSelection()?.removeAllRanges();
  };

  window.addEventListener(
    'pointermove',
    (event) => {
      pointer.x = event.clientX - hostRect.left;
      pointer.y = event.clientY - hostRect.top;
      pointer.inside =
        event.clientX >= hostRect.left &&
        event.clientX <= hostRect.right &&
        event.clientY >= hostRect.top &&
        event.clientY <= hostRect.bottom;

      if (down) {
        const dx = event.clientX - down.x;
        const dy = event.clientY - down.y;
        // 鼠标：移动 10px 即旋转；触屏：横向意图明确时才旋转，
        // 纵向手势交给浏览器滚动，避免抢走页面滚动。
        const horizontal = Math.abs(dx) > Math.abs(dy) * 1.15;
        if (!down.dragging && Math.hypot(dx, dy) > 10 &&
            (event.pointerType === 'mouse' || horizontal)) {
          down.dragging = true;
          camera.dragging = true;
          setDragLock(true);
        }
        if (down.dragging) {
          if (event.pointerType !== 'mouse') {
            touchGlow = { x: pointer.x, y: pointer.y, t0: performance.now() };
          }
          const mdx = event.clientX - down.lastX;
          const mdy = event.clientY - down.lastY;
          camera.yaw += mdx * 0.0022;
          camera.pitch += mdy * 0.0017;
          camera.yaw = Math.max(-MAX_YAW, Math.min(MAX_YAW, camera.yaw));
          camera.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, camera.pitch));
          camera.vYaw = mdx * 0.0022;
          camera.vPitch = mdy * 0.0017;
        }
        down.lastX = event.clientX;
        down.lastY = event.clientY;
      } else if (width > 0 && pointer.inside) {
        camera.targetYaw = (pointer.x / width - 0.5) * 0.24;
        camera.targetPitch = (pointer.y / height - 0.5) * 0.16;
      }
    },
    { passive: true },
  );

  window.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      if (isInteractive(event.target) || !inHero(event.clientX, event.clientY)) return;
      lastInteraction = performance.now();
      if (event.pointerType !== 'mouse') {
        touchGlow = { x: pointer.x, y: pointer.y, t0: performance.now() };
      }
      // 鼠标在星云画幅上按下时，不要开始选文字；
      // 触屏不 preventDefault，纵向滚动仍由浏览器处理。
      if (event.pointerType === 'mouse') event.preventDefault();
      down = {
        x: event.clientX,
        y: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        t0: performance.now(),
        dragging: false,
        type: event.pointerType,
      };
    },
    { passive: false },
  );

  window.addEventListener(
    'pointerup',
    (event) => {
      if (!down) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      const elapsed = performance.now() - down.t0;
      const wasDragging = down.dragging;
      down = null;
      camera.dragging = false;
      lastInteraction = performance.now();
      setDragLock(false);

      if (wasDragging) return;
      // 轻点/短按：在指针位置放一圈冲击波（触屏同样可用，不阻止滚动）
      if (moved < 12 && elapsed < 500 && inHero(event.clientX, event.clientY)) {
        ripples.push({
          x: event.clientX - hostRect.left,
          y: event.clientY - hostRect.top,
          t0: performance.now(),
        });
        if (ripples.length > 3) ripples.shift();
      }
    },
    { passive: true },
  );

  const cancelDrag = () => {
    down = null;
    camera.dragging = false;
    setDragLock(false);
  };
  window.addEventListener('pointercancel', cancelDrag, { passive: true });
  window.addEventListener('blur', cancelDrag);

  // 双指在星云区域按住后旋转：阻止该区域缩放/滚动，用两指夹角 + 中心位移驱动相机。
  let twoFinger = null;
  const touchPos = (touch) => ({
    x: touch.clientX - hostRect.left,
    y: touch.clientY - hostRect.top,
  });
  window.addEventListener(
    'touchstart',
    (event) => {
      if (event.touches.length !== 2) return;
      const a = touchPos(event.touches[0]);
      const b = touchPos(event.touches[1]);
      if (!inHero(event.touches[0].clientX, event.touches[0].clientY) ||
          !inHero(event.touches[1].clientX, event.touches[1].clientY)) return;
      event.preventDefault();
      twoFinger = {
        angle: Math.atan2(b.y - a.y, b.x - a.x),
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
        yaw: camera.yaw,
        pitch: camera.pitch,
      };
      down = null;
      camera.dragging = true;
      lastInteraction = performance.now();
      camera.vYaw = 0;
      camera.vPitch = 0;
      touchGlow = { x: twoFinger.cx, y: twoFinger.cy, t0: performance.now() };
    },
    { passive: false },
  );
  window.addEventListener(
    'touchmove',
    (event) => {
      if (!twoFinger || event.touches.length < 2) return;
      event.preventDefault();
      const a = touchPos(event.touches[0]);
      const b = touchPos(event.touches[1]);
      let da = Math.atan2(b.y - a.y, b.x - a.x) - twoFinger.angle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      camera.yaw = Math.max(
        -MAX_YAW,
        Math.min(MAX_YAW, twoFinger.yaw + da * 1.15 + (cx - twoFinger.cx) * 0.0022),
      );
      camera.pitch = Math.max(
        -MAX_PITCH,
        Math.min(MAX_PITCH, twoFinger.pitch + (cy - twoFinger.cy) * 0.0022),
      );
      touchGlow = { x: cx, y: cy, t0: performance.now() };
      lastInteraction = performance.now();
    },
    { passive: false },
  );
  const endTwoFinger = (event) => {
    if (!twoFinger || event.touches.length >= 2) return;
    twoFinger = null;
    camera.dragging = false;
    lastInteraction = performance.now();
    camera.vYaw = 0;
    camera.vPitch = 0;
    camera.targetYaw = camera.yaw;
    camera.targetPitch = camera.pitch;
  };
  window.addEventListener('touchend', endTwoFinger, { passive: true });
  window.addEventListener('touchcancel', endTwoFinger, { passive: true });

  const resetCamera = () => {
    camera.targetYaw = 0;
    camera.targetPitch = 0;
    camera.vYaw = 0;
    camera.vPitch = 0;
  };
  window.addEventListener('dblclick', (event) => {
    if (isInteractive(event.target) || !inHero(event.clientX, event.clientY)) return;
    resetCamera();
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !(event.target instanceof HTMLInputElement)) resetCamera();
  });

  window.addEventListener(
    'pointerleave',
    () => {
      pointer.inside = false;
      camera.targetYaw = 0;
      camera.targetPitch = 0;
    },
    { passive: true },
  );

  // ---- 50-boot.js ----
  // ---------- 启动 ----------
  readTheme();
  resize();
  // 先用 2D 近似画首帧，避免 WebGL 着色器编译阻塞首屏
  draw(0);

  const motionBtn = document.querySelector('[data-motion-toggle]');
  const paintMotionBtn = () => {
    if (!motionBtn) return;
    const paused = motionOff || reduce;
    motionBtn.setAttribute('aria-pressed', String(paused));
    motionBtn.setAttribute('aria-label', paused ? '播放星云动效' : '暂停星云动效');
    motionBtn.title = paused ? '播放星云动效' : '暂停星云动效';
    motionBtn.hidden = reduce;
  };
  if (motionBtn) {
    motionBtn.addEventListener('click', () => {
      motionOff = !motionOff;
      try {
        localStorage.setItem('blog-motion', motionOff ? 'off' : 'on');
      } catch {
      }
      paintMotionBtn();
      if (motionOff) {
        stop();
        draw(performance.now());
      } else {
        sync();
      }
    });
  }
  paintMotionBtn();

  const debugPanel = new URLSearchParams(location.search).has('nebula-debug')
    ? (() => {
        const el = document.createElement('div');
        el.style.cssText = 'position:fixed;left:10px;bottom:52px;z-index:9999;font:11px/1.5 ui-monospace,monospace;padding:4px 7px;border-radius:6px;background:rgba(0,0,0,.62);color:#cfe8ff;pointer-events:none';
        document.body.appendChild(el);
        return el;
      })()
    : null;
  const paintDebug = () => {
    if (!debugPanel) return;
    debugPanel.textContent =
      `nebula w${width} · desk ${(layoutProgress() * 100).toFixed(0)}% · ` +
      `pivot ${pivotX.toFixed(2)},${pivotY.toFixed(2)} · ${clusters.length}cl · ` +
      `q${quality} · ${document.documentElement.dataset.nebulaMode || '—'}`;
  };
  if (debugPanel) {
    window.__paintNebulaDebug = paintDebug;
    window.__nebulaSnapshot = () => ({
      width,
      height,
      desk: layoutProgress(),
      pivot: [pivotX, pivotY],
      quality,
      mode: document.documentElement.dataset.nebulaMode,
      clusters: clusters.map((c) => ({ x: c.cx, y: c.cy, count: c.count, spread: c.spread })),
      drift: clusters.map((c) => {
        const d = clusterDrift(c, performance.now() / 1000);
        return { x: +d.x.toFixed(4), y: +d.y.toFixed(4) };
      }),
    });
    paintDebug();
  }

  const perfPanel = new URLSearchParams(location.search).has('nebula-perf')
    ? (() => {
        const el = document.createElement('div');
        el.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:9999;font:11px/1.5 ui-monospace,monospace;padding:4px 7px;border-radius:6px;background:rgba(0,0,0,.62);color:#b8f5d8;pointer-events:none';
        document.body.appendChild(el);
        return el;
      })()
    : null;
  let lastPerfPaint = 0;

  let ready = false;
  requestAnimationFrame(() => {
    initGl();
    resize();
    draw(performance.now());
    ready = true;
    visible = hostRect.top < window.innerHeight;
    sync();
  });

  cloudCanvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    gl = null;
    glChecked = true;
    ready = true;
    document.documentElement.dataset.nebulaMode = '2d';
    document.documentElement.dataset.nebulaReady = 'true';
    resize();
    draw(performance.now());
  });
  cloudCanvas.addEventListener('webglcontextrestored', () => {
    initGl();
    glChecked = false;
    resize();
    draw(performance.now());
    document.documentElement.dataset.nebulaReady = 'true';
    visible = hostRect.top < window.innerHeight;
    sync();
  });

  // 滚动时 hero 的视口位置会变，缓存 rect，避免 pointermove 高频读布局
  let rectTick = false;
  window.addEventListener(
    'scroll',
    () => {
      if (rectTick) return;
      rectTick = true;
      requestAnimationFrame(() => {
        rectTick = false;
        hostRect = host.getBoundingClientRect();
      });
    },
    { passive: true },
  );

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      resize();
      draw(performance.now());
    }).observe(host);
  } else {
    window.addEventListener('resize', () => {
      resize();
      draw(performance.now());
    });
  }

  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver(
      (entries) => {
        visible = entries.some((e) => e.isIntersecting);
        sync();
      },
      { threshold: 0 },
    ).observe(host);
  } else {
    visible = true;
  }

  document.addEventListener('visibilitychange', sync);

  // 主题切换后配色变了要跟
  new MutationObserver(() => {
    readTheme();
    if (!running) draw(performance.now());
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
})();
