// 首屏星云：文章 / 作品 / 开源项目，各一颗星。
//
// 数据（data-field）只传分组类型和计数，坐标与配色由这里按固定种子生成：
//   · series：每个系列一团，团的大小随篇数增长；
//   · loose：未归类文章，一组散星；
//   · works：作品，金色小团；
//   · code：GitHub 开源项目，青蓝小团。
//
// 视觉目标不是「底噪」，而是天文望远镜照片式的星云：
//   1. 云：每团 3 个偏心椭圆云瓣，颜色取自主题五色相；暗色用 lighter
//      叠加混出第三种颜色（像发射线），亮色用 multiply 做水彩晕染；
//   2. 丝：每团 4 条弧状丝带，宽→窄三遍描边伪造柔光，绕团心缓慢公转；
//   3. 星：每颗星有独立色温（暖白/冰蓝/金/玫瑰白），最亮的带 4 芒星芒；
//   4. 流动：云瓣与丝带以约 0.012 rad/s 公转，肉眼可见但不干扰阅读。
//
// 性能与降级：
//   · DPR 上限 1.5；窄屏云瓣 3→2、丝带 4→3；
//   · IntersectionObserver 离屏暂停；document.hidden 暂停；
//   · prefers-reduced-motion 只画静态一帧；
//   · 指针 130px 内的星提亮并轻微避让。
(() => {
  const host = document.querySelector('[data-field]');
  if (!host) return;

  const canvas = host.querySelector('canvas');
  if (!canvas) return;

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

  const ctx = canvas.getContext('2d');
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
  let height = 0;
  let dpr = 1;
  let isDark = false;
  let palette = [
    '205, 178, 140',
    '214, 178, 118',
    '214, 146, 132',
    '132, 170, 154',
    '158, 142, 180',
    '138, 166, 196',
  ];
  let cloudAlpha = 0.16;
  let starTint = '255, 251, 239';

  // 星色没走 CSS token：不同主题的「星温」是绘制语义，放在这里更直观。
  const STAR_LIGHT = ['255, 255, 255', '255, 244, 224', '228, 240, 255', '255, 231, 236'];
  const STAR_DARK = ['236, 242, 253', '214, 232, 255', '255, 238, 205', '255, 216, 229'];

  const readTheme = () => {
    const root = getComputedStyle(document.documentElement);
    isDark = document.documentElement.dataset.theme === 'dark';
    const token = (name, fallback) => {
      const raw = root.getPropertyValue(name).trim();
      return /^\d+\s+\d+\s+\d+$/.test(raw) ? raw.split(/\s+/).join(', ') : fallback;
    };
    palette = [
      token('--nebula-base', '205, 178, 140'),
      token('--nebula-a', '214, 178, 118'),
      token('--nebula-b', '214, 146, 132'),
      token('--nebula-c', '132, 170, 154'),
      token('--nebula-d', '158, 142, 180'),
      token('--nebula-e', '138, 166, 196'),
    ];
    const alphaRaw = parseFloat(root.getPropertyValue('--nebula-cloud-alpha'));
    if (Number.isFinite(alphaRaw) && alphaRaw > 0) cloudAlpha = alphaRaw;
    starTint = token('--nebula-star', '255, 251, 239');
  };

  // 星团布局：桌面上云团落在标题右侧（x 0.54–0.84），手机落到标题下方；
  // 相邻团上下错开，避免挤成一条线。
  const layout = () => {
    const n = clusters.length;
    // 断点按视口判断：画布宽度受 main 的 63rem 上限约束，永远不到 1024。
    const narrow = window.innerWidth <= 1024;
    for (let i = 0; i < n; i += 1) {
      const cluster = clusters[i];
      const t = n === 1 ? 0.5 : i / (n - 1);
      if (narrow) {
        cluster.cx = 0.2 + t * 0.6 + Math.sin(i * 1.7) * 0.02;
        cluster.cy = 0.6 + (i % 2) * 0.12 + Math.sin(t * Math.PI) * 0.03;
      } else {
        cluster.cx = 0.54 + t * 0.3;
        cluster.cy = 0.46 + (i % 2 ? 0.15 : -0.13) + Math.sin(t * Math.PI * 1.4 - 0.4) * 0.05;
      }
    }
  };

  const clusters = [];
  for (let g = 0; g < groups.length; g += 1) {
    const group = groups[g];
    const count = group.count;
    const cluster = {
      kind: group.kind,
      count,
      cx: 0.5,
      cy: 0.5,
      // 团越大铺得越开（单位：画幅短边的比例）
      spread: 0.1 + Math.sqrt(count) * 0.032,
      hueShift: g,
      dir: g % 2 === 0 ? 1 : -1,
      rot: rand() * Math.PI * 2,
      stars: [],
      lobes: [],
      dust: [],
      lanes: [],
    };

    // 云瓣：偏心椭圆，三瓣错开角度与色相；公转时整团像在缓慢翻涌。
    // 这里固定生成 3 个，窄屏绘制时只用前 2 个（见 drawClouds）。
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
    // 不再画任何弧线 —— 上版的丝带会被看成「圆弧线」，像手绘线条而不是星云。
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
    // 太宽太浓会看成「波纹/网格」，所以后面绘制时分三层柔边、低不透明度。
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

  const resize = () => {
    const rect = host.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layout();
  };

  const pointer = { x: -9999, y: -9999, force: 0 };
  let targetForce = 0;

  const colorOf = (cluster, lobeHue) => {
    // 系列团用五色相轮转（不含底色），保证五个系列各不相同
    let local = palette.slice(1);
    let shift = cluster.hueShift;
    if (cluster.kind === 'works') {
      // 作品：同一暖色系（金 / 珊瑚 / 沙），不和冷色混成灰褐
      local = [palette[1], palette[2], palette[0]];
      shift = 0;
    } else if (cluster.kind === 'code') {
      // 开源：同一冷色系（青 / 雾蓝 / 淡紫）
      local = [palette[3], palette[5], palette[4]];
      shift = 0;
    } else if (cluster.kind === 'loose') {
      // 未归类大团：统一冷调（雾蓝 / 淡紫 / 青绿），
      // 暖冷混叠在纸上会变成土褐，看起来发脏
      local = [palette[5], palette[4], palette[3]];
      shift = 0;
    }
    return local[(lobeHue + shift) % local.length];
  };

  const starColorOf = (hue) => (isDark ? STAR_DARK : STAR_LIGHT)[hue % 4] ?? starTint;

  const drawClouds = (t) => {
    ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
    for (const cluster of clusters) {
      const spreadPx = cluster.spread * Math.min(width, height);
      // 团越大雾越厚；上限防止大团糊成一块
      const strength = Math.min(
        isDark ? 0.38 : 0.24,
        cloudAlpha * (0.72 + Math.min(1.1, cluster.count * 0.03)),
      );
      const lobeCount = window.innerWidth <= 1024 ? 2 : 3;

      for (let l = 0; l < lobeCount; l += 1) {
        const lobe = cluster.lobes[l];
        const ang = lobe.angle + t * 0.014 * lobe.dir + Math.sin(t * 0.11 + lobe.phase) * 0.06;
        const cx = cluster.cx * width + Math.cos(ang) * spreadPx * lobe.dist;
        const cy = cluster.cy * height + Math.sin(ang) * spreadPx * lobe.dist * 0.85;
        const edge = Math.min(cx, width - cx, cy, height - cy);
        // 椭圆最远伸到 1.4r；半径夹在边界内，避免画布把云裁出直边。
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

  const drawLanes = (t) => {
    if (!isDark) return;
    ctx.globalCompositeOperation = 'source-over';
    for (const cluster of clusters) {
      const spreadPx = cluster.spread * Math.min(width, height);
      const cx = cluster.cx * width;
      const cy = cluster.cy * height;
      const rot = t * 0.012 * cluster.dir + cluster.rot;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.lineCap = 'round';
      for (const lane of cluster.lanes) {
        const a1 = lane.a0 + lane.arc;
        const mid = (lane.a0 + a1) / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(lane.a0) * lane.r0 * spreadPx, Math.sin(lane.a0) * lane.r0 * spreadPx * 0.9);
        ctx.quadraticCurveTo(
          Math.cos(mid) * lane.bulge * spreadPx,
          Math.sin(mid) * lane.bulge * spreadPx * 0.9,
          Math.cos(a1) * lane.r1 * spreadPx,
          Math.sin(a1) * lane.r1 * spreadPx * 0.9,
        );
        for (const pass of [
          { w: 2.4, a: 0.018 },
          { w: 1.4, a: 0.024 },
          { w: 1, a: 0.028 },
        ]) {
          ctx.lineWidth = lane.width * pass.w;
          ctx.strokeStyle = `rgba(8, 10, 16, ${pass.a})`;
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  };

  // 亮核：大团中心提亮，像照片里恒星照亮的那团气体。
  // 暗色用 additive 的白热光；亮色用 destination-out 把纸白提出来，
  // 不是压深，所以不会给画面添脏。
  const drawCores = (t) => {
    for (const cluster of clusters) {
      if (cluster.count < 4) continue;
      const spreadPx = cluster.spread * Math.min(width, height);
      const cx = cluster.cx * width;
      const cy = cluster.cy * height;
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

  // 尘埃纹理：散点颗粒随云团一起缓慢公转，填补大团内部的层次。
  // 没有描边路径，不会出现「圆弧线」。
  const drawDust = (t) => {
    ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
    for (const cluster of clusters) {
      const spreadPx = cluster.spread * Math.min(width, height);
      const cx = cluster.cx * width;
      const cy = cluster.cy * height;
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

  const drawStars = (t) => {
    const starAlphaScale = isDark ? 1 : 0.95;
    for (const cluster of clusters) {
      for (const star of cluster.stars) {
        const drift = Math.sin(t * star.speed + star.phase) * star.amp;
        const driftY = Math.cos(t * star.speed * 0.85 + star.phase) * star.amp * 0.8;
        // 簇内偏移按「画幅短边」缩放：手机和桌面看到的团大小比例一致。
        let x = cluster.cx * width + star.ox * cluster.spread * Math.min(width, height) + drift;
        let y = cluster.cy * height + star.oy * cluster.spread * Math.min(width, height) + driftY;
        let boost = 0;

        if (pointer.force > 0.01) {
          const dx = x - pointer.x;
          const dy = y - pointer.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 130 && dist > 0.001) {
            const near = 1 - dist / 130;
            const push = near * near * 5 * pointer.force;
            x += (dx / dist) * push;
            y += (dy / dist) * push;
            boost = near * pointer.force;
          }
        }

        const twinkle = 0.86 + Math.sin(t * 0.7 + star.phase * 2.3) * 0.14;
        const alpha = Math.min(0.98, (star.flash * 0.9 + boost * 0.4) * twinkle) * starAlphaScale;
        const color = starColorOf(star.hue);

        // 小屏像素少，星点按画幅短边放大，保证 1px 的星不会缩成亚像素
        const scale = Math.max(1, Math.min(1.9, Math.min(width, height) / 420));
        const core = star.r * scale;

        // 星核周围轻擦掉一层云：星点不会被雾糊成一团。
        // 亮色下擦出的是纸白（像提亮的光晕），暗色下露出深空底。
        const clearR = core * 3.6;
        ctx.globalCompositeOperation = 'destination-out';
        const clear = ctx.createRadialGradient(x, y, 0, x, y, clearR);
        clear.addColorStop(0, `rgba(0, 0, 0, ${isDark ? 0.26 : 0.4})`);
        clear.addColorStop(0.45, `rgba(0, 0, 0, ${isDark ? 0.12 : 0.2})`);
        clear.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = clear;
        ctx.beginPath();
        ctx.arc(x, y, clearR, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';

        // 亮星加 4 芒星芒：先画芒，再压星核，避免芒穿过核心显脏
        if (star.flash > 0.93 && boost < 0.1) {
          const spike = core * 9;
          ctx.strokeStyle = `rgba(${color}, ${alpha * 0.28})`;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(x - spike, y);
          ctx.lineTo(x + spike, y);
          ctx.moveTo(x, y - spike);
          ctx.lineTo(x, y + spike);
          ctx.moveTo(x - spike * 0.55, y - spike * 0.55);
          ctx.lineTo(x + spike * 0.55, y + spike * 0.55);
          ctx.moveTo(x - spike * 0.55, y + spike * 0.55);
          ctx.lineTo(x + spike * 0.55, y - spike * 0.55);
          ctx.stroke();
        }

        // 光晕 6 倍：再大核心就被糊成一团雾，星点失去"点"的形状
        const halo = core * 6;
        const glow = ctx.createRadialGradient(x, y, 0, x, y, halo);
        glow.addColorStop(0, `rgba(${color}, ${alpha * 0.5})`);
        glow.addColorStop(0.3, `rgba(${color}, ${alpha * 0.16})`);
        glow.addColorStop(0.65, `rgba(${color}, ${alpha * 0.05})`);
        glow.addColorStop(1, `rgba(${color}, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, halo, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(${color}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(x, y, core, 0, Math.PI * 2);
        ctx.fill();

        if (boost > 0.02) {
          ctx.fillStyle = `rgba(${color}, ${boost * 0.6})`;
          ctx.beginPath();
          ctx.arc(x, y, core * 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  };

  const draw = (time) => {
    ctx.clearRect(0, 0, width, height);
    const t = time / 1000;
    drawClouds(t);
    drawCores(t);
    drawLanes(t);
    drawDust(t);
    drawStars(t);
  };

  let raf = 0;
  let running = false;
  let visible = false;

  const frame = (time) => {
    pointer.force += (targetForce - pointer.force) * 0.08;
    draw(time);
    if (running) raf = requestAnimationFrame(frame);
  };

  const start = () => {
    if (running || reduce) return;
    running = true;
    raf = requestAnimationFrame(frame);
  };

  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };

  const sync = () => {
    if (visible && !document.hidden && !reduce) start();
    else stop();
    if (reduce) draw(0);
  };

  readTheme();
  resize();
  draw(0);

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

  window.addEventListener(
    'pointermove',
    (event) => {
      const rect = host.getBoundingClientRect();
      pointer.x = event.clientX - rect.left;
      pointer.y = event.clientY - rect.top;
      targetForce = 1;
    },
    { passive: true },
  );

  window.addEventListener(
    'pointerleave',
    () => {
      targetForce = 0;
    },
    { passive: true },
  );

  visible = host.getBoundingClientRect().top < window.innerHeight;
  sync();
})();
