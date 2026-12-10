// 首屏星云：每篇文章一颗星，按系列聚成星团。
//
// 取材自 openrouter.ai 首屏 —— 他们的背景是有信息量的：每个点是一个模型，
// 按厂商聚簇。这里同样：每颗星对应一篇文章，簇对应系列（含未归类一组）。
// 所以整张图的密度、团数、每团的大小，都随文章更新自动变化。
//
// 为什么不是「尘点」：纯装饰的底噪没有信息，读者一眼就看出空洞。这里只画
// 真实星（每篇一颗），密度靠两件事撑起来：
//   · 每颗星带柔光晕（radial gradient），相邻星的光晕自然叠成云；
//   · 每个系列簇再叠一层很淡的星云底 —— 圆心就是该簇星团的中心，
//     团越大越亮，不是无意义噪点。
//
// 性能与降级：
//   · DPR 上限 1.5；
//   · IntersectionObserver 离屏暂停 rAF；document.hidden 同样暂停；
//   · prefers-reduced-motion 只画一帧静态；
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
  if (!Array.isArray(groups) || !groups.length) return;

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
  let ink = '23, 24, 27';
  // 星云配色：雾色 + 星色都由主题变量给出。
  // 星星永远是发光体 —— 亮色主题下星是暖白（在暖雾里亮起来），
  // 不是把暗色的白星反过来变成墨点。
  let haze = '178, 128, 76';
  let starColor = '255, 251, 239';
  // 雾的基础浓度由主题给出：亮色主题更厚，白星才透得出来
  let hazeAlpha = 0.2;

  const readInk = () => {
    const root = getComputedStyle(document.documentElement);
    const hex = root.getPropertyValue('--ink').trim().replace('#', '');
    if (/^[0-9a-f]{6}$/i.test(hex)) {
      ink = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ');
    }
    const hazeRaw = root.getPropertyValue('--nebula-haze').trim();
    if (/^\d+\s+\d+\s+\d+$/.test(hazeRaw)) {
      haze = hazeRaw.split(/\s+/).join(', ');
    }
    const starRaw = root.getPropertyValue('--nebula-star').trim();
    if (/^\d+\s+\d+\s+\d+$/.test(starRaw)) {
      starColor = starRaw.split(/\s+/).join(', ');
    }
    const alphaRaw = parseFloat(root.getPropertyValue('--nebula-haze-alpha'));
    if (Number.isFinite(alphaRaw) && alphaRaw > 0) {
      hazeAlpha = alphaRaw;
    }
  };

  // 星团布局：桌面上星团落在右半侧（标题之外），手机上落到下半屏
  // （标题与 NOW 条之间），两种断点都不压文字。
  const layout = () => {
    const narrow = width < 1024;
    for (let g = 0; g < groups.length; g += 1) {
      const cluster = clusters[g];
      const t = groups.length === 1 ? 0.5 : g / (groups.length - 1);
      if (narrow) {
        cluster.cx = 0.24 + t * 0.52;
        cluster.cy = 0.66 + Math.sin(t * Math.PI * 1.5) * 0.12;
      } else {
        cluster.cx = 0.56 + t * 0.34;
        cluster.cy = 0.46 + Math.sin(t * Math.PI * 1.55 - 0.5) * 0.2;
      }
    }
  };

  const clusters = [];
  for (let g = 0; g < groups.length; g += 1) {
    const count = groups[g];
    const cluster = {
      cx: 0.5,
      cy: 0.5,
      // 团越大铺得越开（单位：画幅短边的比例）
      spread: 0.1 + Math.sqrt(count) * 0.032,
      count,
      stars: [],
    };
    for (let i = 0; i < count; i += 1) {
      const angle = rand() * Math.PI * 2;
      const radius = Math.abs(gauss());
      cluster.stars.push({
        // 相对簇心的偏移（单位是 spread），布局变了位置自动跟着走
        ox: Math.cos(angle) * radius,
        oy: Math.sin(angle) * radius * 0.92,
        // 少数亮星 + 多数小星
        r: 1 + Math.pow(rand(), 2) * 1.8,
        phase: rand() * Math.PI * 2,
        speed: 0.16 + rand() * 0.22,
        amp: 0.5 + rand() * 0.8,
        flash: 0.68 + Math.pow(rand(), 2) * 0.32,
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

  const draw = (time) => {
    ctx.clearRect(0, 0, width, height);
    const t = time / 1000;
    const unit = Math.min(width, height);

    // 第一层：星云底。每个系列一团柔光，圆心就是该簇星团的中心，
    // 亮度随篇数增长。半径夹在「到画布边缘的距离」之内 —— 超过边界
    // 会被画布硬裁出一条直边，整块变成灰矩形（上一版就是这样翻车的）。
    for (const cluster of clusters) {
      const cx = cluster.cx * width;
      const cy = cluster.cy * height;
      const edge = Math.min(cx, width - cx, cy, height - cy);
      const radius = Math.min((cluster.spread * 2.0 + 0.1) * unit * 1.05, edge * 1.15);
      if (radius <= 4) continue;
      const breathe = 1 + Math.sin(t * 0.2 + cluster.cx * 6) * 0.06;
      // 浓度 = 主题基数 + 该簇篇数带来的增量（团越大越厚）
      const strength = Math.min(0.3, hazeAlpha + cluster.count * 0.011);
      const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * breathe);
      // 近高斯衰减：中段不要骤降，否则整团看起来像一块圆形光斑
      gradient.addColorStop(0, `rgba(${haze}, ${strength})`);
      gradient.addColorStop(0.28, `rgba(${haze}, ${strength * 0.72})`);
      gradient.addColorStop(0.55, `rgba(${haze}, ${strength * 0.38})`);
      gradient.addColorStop(0.8, `rgba(${haze}, ${strength * 0.1})`);
      gradient.addColorStop(1, `rgba(${haze}, 0)`);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * breathe, 0, Math.PI * 2);
      ctx.fill();
    }

    // 第二层：星。核心 + 光晕，相邻光晕重叠处自然更亮。
    for (const cluster of clusters) {
      for (const star of cluster.stars) {
        const drift = Math.sin(t * star.speed + star.phase) * star.amp;
        const driftY = Math.cos(t * star.speed * 0.85 + star.phase) * star.amp * 0.8;
        // 簇内偏移按「画幅短边」缩放：手机和桌面看到的团大小比例一致，
        // 不会因为画幅变窄把星团压成一点。
        let x = cluster.cx * width + star.ox * cluster.spread * unit + drift;
        let y = cluster.cy * height + star.oy * cluster.spread * unit + driftY;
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

        // 极慢的明暗呼吸，避免整片同时变亮变暗
        const twinkle = 0.86 + Math.sin(t * 0.7 + star.phase * 2.3) * 0.14;
        const alpha = Math.min(0.98, (star.flash * 0.9 + boost * 0.4) * twinkle);

        // 小屏像素少，星点按画幅短边放大，保证 1px 的星不会缩成亚像素
        const scale = Math.max(1, Math.min(1.9, Math.min(width, height) / 420));
        const core = star.r * scale;
        // 光晕 6 倍：再大核心就被糊成一团雾，星点失去"点"的形状；
        // 雾感靠相邻星的光晕自然叠出来，不铺整块渐变底。
        const halo = core * 6;
        const glow = ctx.createRadialGradient(x, y, 0, x, y, halo);
        glow.addColorStop(0, `rgba(${starColor}, ${alpha * 0.5})`);
        glow.addColorStop(0.3, `rgba(${starColor}, ${alpha * 0.16})`);
        glow.addColorStop(0.65, `rgba(${starColor}, ${alpha * 0.05})`);
        glow.addColorStop(1, `rgba(${starColor}, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, halo, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(${starColor}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(x, y, core, 0, Math.PI * 2);
        ctx.fill();

        // 指针附近的星轻微放大发亮（星色提亮，不描深色边）
        if (boost > 0.02) {
          ctx.fillStyle = `rgba(${starColor}, ${boost * 0.6})`;
          ctx.beginPath();
          ctx.arc(x, y, core * 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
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

  readInk();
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

  // 主题切换后 ink/brand 变了要跟
  new MutationObserver(() => {
    readInk();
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
