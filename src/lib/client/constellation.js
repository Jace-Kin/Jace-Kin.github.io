// 首屏星座：每篇文章一个点，按系列聚成簇。
//
// 取材自 openrouter.ai 首屏的做法 —— 背景不是装饰性的粒子，而是站点的
// 真实数据（他们每个点是一个模型）。这里每个点对应一篇文章，簇对应系列。
// 与参考站的差别：
//   · 不画连线。连线会立刻变成「科技感网格」，和纸墨质感冲突；
//   · 对比度再压一档（约 8%），只在余光里存在，不与标题抢注意力；
//   · 只在桌面显示；手机上点阵会被挤成一团，静态反而干净。
//
// 性能与降级：
//   · DPR 上限 1.5，超过不放大位图；
//   · IntersectionObserver 离屏即暂停 rAF；document.hidden 同样暂停；
//   · prefers-reduced-motion 下只画一帧静态图；
//   · 指针 120px 内的点提亮并轻微避让，离开后回落。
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
  const desktop = window.matchMedia('(min-width: 1025px)');

  // 固定种子：每次加载生成的星图完全一致，不会「每次刷新换一张脸」。
  let seed = 0x2f6e2b1;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const makePoints = () => {
    const total = groups.reduce((sum, n) => sum + n, 0);
    const points = [];
    // 尘点：纯纹理，不携带数据。43 个真实点撑不起星图的密度，
    // 加一层极淡的底噪才读得出"星空"。亮度只有真实点的三分之一。
    const dustCount = Math.min(260, Math.round((host.clientWidth * host.clientHeight) / 700));
    for (let g = 0; g < groups.length; g += 1) {
      const count = groups[g];
      // 簇心沿一条缓慢的竖向弧线排开，不是等距网格。
      const t = groups.length === 1 ? 0.5 : g / (groups.length - 1);
      const cx = 0.28 + t * 0.44;
      const cy = 0.5 + Math.sin(t * Math.PI * 1.4 + 0.6) * 0.2;
      const spread = 0.055 + Math.sqrt(count) * 0.022;
      for (let i = 0; i < count; i += 1) {
        // 簇内用极坐标撒点，半径带平方根偏差，避免中心过密
        const angle = rand() * Math.PI * 2;
        const radius = Math.sqrt(rand()) * spread;
        points.push({
          // 归一化坐标，绘制时再乘画布尺寸
          x: cx + Math.cos(angle) * radius,
          y: cy + Math.sin(angle) * radius * 1.15,
          // 每个点自己的呼吸相位与速度
          phase: rand() * Math.PI * 2,
          speed: 0.18 + rand() * 0.26,
          amp: 0.55 + rand() * 0.9,
          r: 0.7 + rand() * 0.7,
          alpha: 0.1 + rand() * 0.12,
        });
      }
    }

    for (let i = 0; i < dustCount; i += 1) {
      points.push({
        x: rand(),
        y: rand(),
        phase: rand() * Math.PI * 2,
        speed: 0.12 + rand() * 0.2,
        amp: 0.4 + rand() * 0.7,
        r: 0.45 + rand() * 0.5,
        alpha: 0.03 + rand() * 0.035,
        dust: true,
      });
    }

    return { points, total };
  };

  const { points } = makePoints();
  const count = points.length;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let ink = '23, 24, 27';

  const readInk = () => {
    const value = getComputedStyle(document.documentElement)
      .getPropertyValue('--ink')
      .trim();
    const hex = value.replace('#', '');
    if (/^[0-9a-f]{6}$/i.test(hex)) {
      ink = [0, 2, 4]
        .map((i) => parseInt(hex.slice(i, i + 2), 16))
        .join(', ');
    }
  };

  const resize = () => {
    const rect = host.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  // 指针位置（相对画布中心，用于避让），以及当前强度 0→1
  const pointer = { x: -9999, y: -9999, force: 0 };
  let targetForce = 0;

  const draw = (time) => {
    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
    const t = time / 1000;

    for (let i = 0; i < count; i += 1) {
      const p = points[i];
      const drift = Math.sin(t * p.speed + p.phase) * p.amp;
      const driftY = Math.cos(t * p.speed * 0.8 + p.phase) * p.amp * 0.8;
      let x = p.x * width + drift;
      let y = p.y * height + driftY;
      let alpha = p.alpha;

      if (pointer.force > 0.01 && !p.dust) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 120 && dist > 0.001) {
          const near = 1 - dist / 120;
          const push = near * near * 6 * pointer.force;
          x += (dx / dist) * push;
          y += (dy / dist) * push;
          alpha += near * 0.22 * pointer.force;
        }
      }

      ctx.beginPath();
      ctx.arc(x, y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${ink}, ${alpha})`;
      ctx.fill();
    }
  };

  let raf = 0;
  let running = false;
  let visible = false;

  const frame = (time) => {
    // 指针强度缓动到目标，避免移入移出时闪烁
    pointer.force += (targetForce - pointer.force) * 0.08;
    draw(time);
    if (running) raf = requestAnimationFrame(frame);
  };

  const start = () => {
    if (running || reduce || !desktop.matches) return;
    running = true;
    raf = requestAnimationFrame(frame);
  };

  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };

  const sync = () => {
    if (!desktop.matches) {
      stop();
      ctx.clearRect(0, 0, width, height);
      return;
    }
    if (visible && !document.hidden && !reduce) start();
    else stop();
    if (reduce) draw(0);
  };

  readInk();
  resize();
  draw(0);

  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => {
      resize();
      draw(performance.now());
    });
    ro.observe(host);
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

  // 主题切换后 ink 变了要跟；同时重画一帧静态图
  new MutationObserver(() => {
    readInk();
    if (!running) draw(performance.now());
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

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

  // 初始状态：桌面且在视口内才启动
  visible = host.getBoundingClientRect().top < window.innerHeight;
  sync();
})();
