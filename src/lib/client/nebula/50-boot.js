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

