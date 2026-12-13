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

