// Works reel: one full-screen live cover per project, sticky-stacked.
// - active index / mobile progress / fixed action set
// - index click / keyboard stepping / hash restore
// - lazy-load the next iframe cover
// - fixed chrome hides when the reel ends
//
// 翻页交互（滚轮/触摸/方向键）只属于「作品页全屏封面」这一种展示模式：
// 只有 data-work-mode="fullscreen" 的 reel 才会启用，footer 结束页在全屏
// 模式下算最后一屏；其他页面、以后新增的其他作品展示形式都走原生滚动。
(() => {
  window.__blogWorksReelController?.abort();
  const controller = new AbortController();
  const { signal } = controller;
  window.__blogWorksReelController = controller;

  const reel = document.querySelector('[data-work-reel][data-work-mode="fullscreen"]');
  // 只在全屏作品 reel 存在时初始化；是否处于激活态在交互时实时判断，
  // 避免 ClientRouter 切换/过渡瞬间 offsetParent 尚未就绪导致整页翻页失效。
  if (!reel) return;

  const slides = [...reel.querySelectorAll('[data-work-slide]')];
  if (!slides.length) return;

  const stack = reel.querySelector('.work-reel__stack');
  const jumps = [...reel.querySelectorAll('[data-work-jump]')];
  const segments = [...reel.querySelectorAll('[data-work-progress-seg]')];
  const actionSets = [...reel.querySelectorAll('[data-work-action-set]')];
  const sidebar = reel.querySelector('[data-work-sidebar]');
  const sidebarEdge = reel.querySelector('[data-work-sidebar-edge]');
  const sidebarClose = reel.querySelector('[data-work-sidebar-close]');
  const sidebarItems = [...reel.querySelectorAll('[data-work-sidebar-jump]')];
  const frames = slides.map((slide) => slide.querySelector('iframe'));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let frame = 0;
  let active = -1;
  let alive = true;
  let sidebarOpen = false;
  let sidebarCloseTimer = 0;
  let sidebarSuppressUntil = 0;
  let edgeSwipe = null;
  let resizeObserver = null;

  // 必须是：脚本未销毁 + reel 还在 DOM + reel 当前可见 + 页面是作品全屏页。
  // 任何一条不成立，所有翻页/滑动/键盘入口都直接放行给浏览器。
  const isActivePage = () =>
    alive &&
    reel.isConnected &&
    reel.offsetParent !== null &&
    document.body.classList.contains('works-cinema');

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  // offsetTop 对 sticky 元素返回的是“当前贴住的位置”，不能用来做滚动目标。
  // stack 本身不 sticky，用它做基准，再按顺序累加每屏高度。
  const layoutTop = (element) => {
    let top = 0;
    let node = element;
    while (node) {
      top += node.offsetTop;
      node = node.offsetParent;
    }
    return top;
  };

  const measureTops = () => {
    const base = layoutTop(stack ?? reel);
    const result = [];
    let offset = 0;
    for (const slide of slides) {
      result.push(base + offset);
      offset += slide.offsetHeight || window.innerHeight;
    }
    return result;
  };

  let tops = measureTops();
  let paging = false;
  let pagingTimer = 0;

  const footerTop = () => document.documentElement.scrollHeight - window.innerHeight;

  // 全屏封面模式下 footer 结束页也算最后一屏：从 footer 往上滚同样是整屏翻页。
  // 其他展示形式不会命中 data-work-mode="fullscreen"，不会启用这套逻辑。
  //
  // 加载策略：
  //   - 首屏 iframe 由 HTML 直接 eager 加载；
  //   - 其余只在「将要翻到它」时加载（翻页 / 索引 / hash）；
  //   - 当前封面加载完成后，空闲时再预取下一屏，不抢首屏带宽；
  //   - saveData / 2G 下不预取，用户明确翻页时再加载；3G 等当前封面
  //     加载完成后再预取，不抢首屏。
  const connection = navigator.connection;
  const slowNetwork = Boolean(
    connection &&
      (connection.saveData || ['slow-2g', '2g'].includes(connection.effectiveType || '')),
  );
  const prefetched = new Set();
  const loaded = new Set();

  const loadCover = (index, urgent = false) => {
    if (!isActivePage()) return;
    const iframe = frames[index];
    if (!iframe) return;
    const src = iframe.dataset.coverSrc;
    if (!src) return;
    if (iframe.getAttribute('src')) {
      if (urgent) iframe.setAttribute('fetchpriority', 'high');
      return;
    }
    if (iframe.loading !== 'eager') iframe.loading = 'eager';
    iframe.setAttribute('fetchpriority', urgent ? 'high' : 'low');
    iframe.src = src;
    prefetched.add(index);
  };

  const scheduleNext = (index) => {
    if (!isActivePage() || slowNetwork) return;
    const next = index + 1;
    if (next >= slides.length || prefetched.has(next)) return;
    if (frames[next]?.getAttribute('src')) {
      prefetched.add(next);
      return;
    }
    prefetched.add(next);
    const run = () => loadCover(next, false);
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(run, { timeout: 2200 });
    } else {
      window.setTimeout(run, 900);
    }
  };

  // 当前屏加载完成后再预取下一屏；首屏 iframe 若在脚本挂监听前已经
  // load 过，由 window.load 兜底补一次。
  frames.forEach((iframe, index) => {
    if (!iframe) return;
    iframe.addEventListener(
      'load',
      () => {
        loaded.add(index);
        if (active === index) scheduleNext(index);
      },
      { once: true, signal },
    );
  });

  const setActive = (index) => {
    if (index === active) return;
    active = index;
    slides.forEach((slide, i) => slide.classList.toggle('is-active', i === index));
    jumps.forEach((link, i) => {
      link.classList.toggle('is-active', i === index);
      if (i === index) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
    segments.forEach((segment, i) => {
      segment.classList.toggle('is-active', i === index);
    });
    actionSets.forEach((set, i) => {
      set.classList.toggle('is-active', i === index);
    });
    sidebarItems.forEach((item, i) => {
      item.classList.toggle('is-active', i === index);
      if (i === index) item.setAttribute('aria-current', 'true');
      else item.removeAttribute('aria-current');
    });
    loadCover(index, true);
    if (loaded.has(index)) scheduleNext(index);
  };

  // 右侧索引侧栏：鼠标贴近右边界 / 触摸右边界向左滑出。
  const openSidebar = () => {
    if (!sidebar || sidebarOpen) return;
    window.clearTimeout(sidebarCloseTimer);
    sidebarOpen = true;
    sidebar.classList.add('is-open');
    sidebar.removeAttribute('inert');
    sidebar.setAttribute('aria-hidden', 'false');
    reel.classList.add('is-sidebar-open');

    const currentItem = sidebarItems[active];
    const list = currentItem?.closest('.work-sidebar__list');
    if (currentItem && list) {
      const itemTop =
        currentItem.getBoundingClientRect().top -
        list.getBoundingClientRect().top +
        list.scrollTop;
      list.scrollTop = Math.max(
        0,
        itemTop - (list.clientHeight - currentItem.offsetHeight) / 2,
      );
    }
  };

  const closeSidebar = () => {
    if (!sidebar || !sidebarOpen) return;
    sidebarOpen = false;
    sidebar.classList.remove('is-open');
    sidebar.setAttribute('inert', '');
    sidebar.setAttribute('aria-hidden', 'true');
    reel.classList.remove('is-sidebar-open');
    // 关闭按钮/条目正好在右边界附近；短时间内不要被 hover 重新打开
    sidebarSuppressUntil = performance.now() + 450;
  };

  const scheduleSidebarClose = () => {
    window.clearTimeout(sidebarCloseTimer);
    sidebarCloseTimer = window.setTimeout(() => {
      if (sidebar && sidebar.matches(':hover')) return;
      closeSidebar();
    }, 180);
  };

  const update = () => {
    frame = 0;
    if (!isActivePage()) return;
    const vh = window.innerHeight;
    const y = window.scrollY;

    let nextActive = 0;
    for (let i = 0; i < tops.length; i += 1) {
      if (y + vh * 0.5 >= tops[i]) nextActive = i;
    }
    setActive(nextActive);

    const lastTop = tops[tops.length - 1];
    const past = y > lastTop + 2;
    document.body.classList.toggle('works-reel-past', past);
    document.body.classList.toggle('works-reel-end', y >= footerTop() - 4);
    if (past && sidebarOpen) closeSidebar();
  };

  const requestUpdate = () => {
    if (!isActivePage() || frame) return;
    frame = window.requestAnimationFrame(update);
  };

  const scrollToTop = (top) => {
    paging = true;
    window.clearTimeout(pagingTimer);
    window.scrollTo({
      top,
      behavior: reduce ? 'auto' : 'smooth',
    });
    // scrollend 在旧浏览器上不一定触发；留一个兜底时长
    pagingTimer = window.setTimeout(() => {
      paging = false;
    }, reduce ? 120 : 1100);
  };

  const goTo = (index) => {
    tops = measureTops();
    const target = clamp(index, 0, slides.length - 1);
    loadCover(target, true);
    scrollToTop(tops[target]);
  };

  // 不依赖 rAF 里的 active：连续按键时 active 可能还没跟上滚动位置
  const currentIndex = () => {
    let index = 0;
    for (let i = 0; i < tops.length; i += 1) {
      if (window.scrollY + 2 >= tops[i]) index = i;
    }
    return index;
  };

  // 一屏一步：最后一张再往下是 footer，footer 再往上回最后一张。
  const step = (direction) => {
    if (paging || !isActivePage()) return;
    tops = measureTops();

    const y = window.scrollY;
    const max = footerTop();
    const lastTop = tops[tops.length - 1];
    const current = currentIndex();

    if (direction > 0) {
      if (y >= max - 4) return;
      if (y >= lastTop - 4) {
        scrollToTop(max);
        return;
      }
      goTo(current + 1);
      return;
    }

    if (y > lastTop + 4) {
      loadCover(slides.length - 1, true);
      scrollToTop(lastTop);
      return;
    }
    // 滚动条停在中途时，先回到当前屏顶部，而不是直接退一屏
    if (y > tops[current] + 6) {
      scrollToTop(tops[current]);
      return;
    }
    if (y <= 4) return;
    goTo(current - 1);
  };

  // 详情页「返回作品集」带 #work-<id> 回来时，sticky 布局下浏览器
  // 的原生锚点会算错位置，这里按 tops 自己定位。
  const scrollToHash = () => {
    const id = location.hash.replace(/^#/, '');
    if (!id) return;
    const index = slides.findIndex((slide) => slide.id === id);
    if (index < 0) return;
    tops = measureTops();
    loadCover(index, true);
    window.scrollTo({ top: tops[index], behavior: 'instant' });
    setActive(index);
  };

  jumps.forEach((link, index) => {
    link.addEventListener(
      'click',
      (event) => {
        event.preventDefault();
        goTo(index);
      },
      { signal },
    );
    // 悬停/聚焦索引就是明确的跳转意图：低优先级提前开始加载
    link.addEventListener('pointerenter', () => loadCover(index, false), { signal });
    link.addEventListener('focus', () => loadCover(index, false), { signal });
  });

  // ----- 右侧索引侧栏交互 -----
  const isHoverPointer = (event) =>
    event.pointerType === 'mouse' || event.pointerType === 'pen';

  const openFromEdge = (event) => {
    if (!isHoverPointer(event)) return;
    if (performance.now() < sidebarSuppressUntil) return;
    openSidebar();
  };

  sidebarEdge?.addEventListener('pointerenter', openFromEdge, { signal });
  sidebar?.addEventListener(
    'pointerenter',
    () => {
      window.clearTimeout(sidebarCloseTimer);
    },
    { signal },
  );
  sidebar?.addEventListener(
    'pointerleave',
    (event) => {
      if (isHoverPointer(event)) scheduleSidebarClose();
    },
    { signal },
  );
  sidebarClose?.addEventListener('click', closeSidebar, { signal });

  sidebarItems.forEach((item, index) => {
    item.addEventListener(
      'click',
      (event) => {
        event.preventDefault();
        closeSidebar();
        goTo(index);
      },
      { signal },
    );
  });

  // 点侧栏外部收起（触摸端没有 hover 关闭）
  window.addEventListener(
    'click',
    (event) => {
      if (!sidebarOpen) return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('[data-work-sidebar], [data-work-sidebar-edge]')
      ) {
        return;
      }
      closeSidebar();
    },
    { signal },
  );

  const KEY_DOWN = 'Arrow' + 'Down';

  window.addEventListener('keydown', (event) => {
    if (!isActivePage()) return;
    const target = event.target;
    if (
      target instanceof Element &&
      (target.closest('input, textarea, select, [contenteditable="true"], .qr-pop') ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey)
    ) {
      return;
    }

    if (sidebarOpen) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSidebar();
      }
      return;
    }

    if (event.key === 'Home') {
      event.preventDefault();
      goTo(0);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      goTo(slides.length - 1);
      return;
    }
    if (
      event.key === ' ' &&
      target instanceof Element &&
      target.closest('a, button')
    ) {
      return;
    }

    const next =
      event.key === KEY_DOWN ||
      event.key === 'ArrowRight' ||
      event.key === 'Page' + 'Down' ||
      (event.key === ' ' && !event.shiftKey);
    const previous =
      event.key === 'ArrowUp' ||
      event.key === 'ArrowLeft' ||
      event.key === 'PageUp' ||
      (event.key === ' ' && event.shiftKey);

    if (!next && !previous) return;
    event.preventDefault();
    step(next ? 1 : -1);
  }, { signal });

  // ----- 滚轮 / 触摸：一次手势翻一屏 -----
  let wheelDelta = 0;
  let wheelLocked = false;
  let wheelPauseTimer = 0;

  const unlockWheelSoon = () => {
    window.clearTimeout(wheelPauseTimer);
    wheelPauseTimer = window.setTimeout(() => {
      // 触控板惯性会持续发 wheel；动画没结束先别解锁
      if (paging) {
        unlockWheelSoon();
        return;
      }
      wheelLocked = false;
      wheelDelta = 0;
    }, 180);
  };

  const onWheel = (event) => {
    // 触控板捏合缩放不拦截
    if (event.ctrlKey) return;
    // 页面已离开 / reel 不可见或已从 DOM 移除时绝不拦截
    if (!isActivePage()) return;
    const target = event.target;
    // 侧栏里的滚轮留给侧栏列表自己滚动
    if (target instanceof Element && target.closest('[data-work-sidebar]')) {
      return;
    }
    // 侧栏打开时，封面区域不再翻页
    if (sidebarOpen) {
      event.preventDefault();
      return;
    }
    if (
      target instanceof Element &&
      target.closest('input, textarea, select, [contenteditable="true"], dialog, .qr-pop')
    ) {
      return;
    }

    event.preventDefault();

    if (wheelLocked) {
      unlockWheelSoon();
      return;
    }

    const axis =
      Math.abs(event.deltaY) >= Math.abs(event.deltaX)
        ? event.deltaY
        : event.deltaX;
    const unit =
      event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
    const delta = axis * unit;
    if (!delta) return;

    // 反向滚动先清掉上一段累计，避免方向切换时多翻一屏
    if (wheelDelta && Math.sign(delta) !== Math.sign(wheelDelta)) wheelDelta = 0;
    wheelDelta += delta;
    if (Math.abs(wheelDelta) < 40) return;

    const direction = wheelDelta > 0 ? 1 : -1;
    wheelDelta = 0;
    wheelLocked = true;
    step(direction);
    unlockWheelSoon();
  };

  window.addEventListener('wheel', onWheel, { passive: false, signal });

  let touchOrigin = null;
  let touchConsumed = false;
  let suppressClickUntil = 0;

  const onTouchStart = (event) => {
    if (!isActivePage()) return;
    if (event.touches.length !== 1) {
      touchOrigin = null;
      edgeSwipe = null;
      return;
    }
    const target = event.target;
    const inSidebar =
      target instanceof Element && target.closest('[data-work-sidebar]');
    if (inSidebar) {
      touchOrigin = null;
      edgeSwipe = null;
      return;
    }
    if (sidebarOpen) {
      // 点/划侧栏外部：收起，这次手势不再翻页
      closeSidebar();
      touchOrigin = null;
      edgeSwipe = null;
      return;
    }
    if (
      target instanceof Element &&
      target.closest('input, textarea, select, [contenteditable="true"], dialog, .qr-pop')
    ) {
      touchOrigin = null;
      edgeSwipe = null;
      return;
    }
    const touch = event.touches[0];
    // 右边界 28px 内起手：留给「边缘左滑打开侧栏」
    if (touch.clientX >= window.innerWidth - 28) {
      edgeSwipe = { x: touch.clientX, y: touch.clientY };
      touchOrigin = null;
      return;
    }
    edgeSwipe = null;
    touchOrigin = { x: touch.clientX, y: touch.clientY };
    touchConsumed = false;
  };

  const onTouchMove = (event) => {
    if (!isActivePage()) return;
    if (edgeSwipe) {
      if (event.touches.length !== 1) return;
      const touch = event.touches[0];
      const dx = touch.clientX - edgeSwipe.x;
      const dy = touch.clientY - edgeSwipe.y;
      if (dx < -28 && Math.abs(dx) > Math.abs(dy)) {
        event.preventDefault();
        edgeSwipe = null;
        suppressClickUntil = performance.now() + 400;
        openSidebar();
      }
      return;
    }
    if (!touchOrigin || touchConsumed || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - touchOrigin.x;
    const dy = touch.clientY - touchOrigin.y;
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    if (Math.max(ax, ay) < 46) return;

    event.preventDefault();
    touchConsumed = true;
    suppressClickUntil = performance.now() + 400;
    if (ay >= ax) step(dy < 0 ? 1 : -1);
    else step(dx < 0 ? 1 : -1);
  };

  const onTouchEnd = () => {
    touchOrigin = null;
    touchConsumed = false;
    edgeSwipe = null;
  };

  window.addEventListener('touchstart', onTouchStart, { passive: true, signal });
  window.addEventListener('touchmove', onTouchMove, { passive: false, signal });
  window.addEventListener('touchend', onTouchEnd, { passive: true, signal });

  // 滑动结束后的 click 不要误触按钮；轻点仍然正常跳转
  window.addEventListener(
    'click',
    (event) => {
      if (performance.now() >= suppressClickUntil) return;
      const target = event.target;
      if (target instanceof Element && target.closest('a, button')) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    { capture: true, signal },
  );

  const stopPaging = () => {
    if (!isActivePage()) return;
    const wasPaging = paging;
    paging = false;
    window.clearTimeout(pagingTimer);
    // 滚动条/浏览器原生滚动停在中途时，补一次吸附；
    // 全屏封面模式下 footer 结束页也算最后一屏。
    if (!wasPaging) {
      const y = window.scrollY;
      const candidates = [...tops, footerTop()];
      let nearest = candidates[0];
      for (const candidate of candidates) {
        if (Math.abs(candidate - y) < Math.abs(nearest - y)) nearest = candidate;
      }
      if (Math.abs(nearest - y) > 3) scrollToTop(nearest);
    }
  };
  window.addEventListener('scrollend', stopPaging, { passive: true, signal });

  const remeasure = () => {
    if (!isActivePage()) return;
    tops = measureTops();
    requestUpdate();
  };

  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => remeasure());
    resizeObserver.observe(stack ?? reel);
  }
  document.addEventListener('astro:page-load', remeasure, { signal });

  window.addEventListener('scroll', requestUpdate, { passive: true, signal });
  window.addEventListener('resize', remeasure, { passive: true, signal });
  window.addEventListener('load', () => {
    remeasure();
    // 首屏 iframe 可能在本脚本挂 load 监听前就加载完了；这里补一次预取下一屏
    if (active >= 0) {
      loaded.add(active);
      scheduleNext(active);
    }
  }, { signal });
  document.fonts?.ready.then(remeasure).catch(() => {
  });

  // ClientRouter 离开 works 页时不会再次执行本脚本；主动 abort，清掉
  // window 上的翻页/触摸/键盘监听与定时器，避免其它板块继承全屏封面逻辑。
  // before-swap 用 newDocument 预判，避免 after-swap 与新旧 DOM 的时序歧义；
  // after-swap 保留一次兜底检查。
  const docHasReel = (doc) =>
    !!doc?.querySelector?.('[data-work-reel][data-work-mode="fullscreen"]');
  document.addEventListener(
    'astro:before-swap',
    (event) => {
      if (event.newDocument && !docHasReel(event.newDocument)) controller.abort();
    },
    { signal },
  );
  document.addEventListener(
    'astro:after-swap',
    () => {
      if (!docHasReel(document)) controller.abort();
    },
    { signal },
  );

  signal.addEventListener(
    'abort',
    () => {
      alive = false;
      window.clearTimeout(pagingTimer);
      window.clearTimeout(sidebarCloseTimer);
      window.clearTimeout(wheelPauseTimer);
      resizeObserver?.disconnect();
      document.body.classList.remove('works-reel-past', 'works-reel-end');
      if (window.__blogWorksReelController === controller) {
        window.__blogWorksReelController = null;
      }
    },
    { once: true },
  );

  update();
  scrollToHash();
  window.addEventListener('hashchange', scrollToHash, { signal });
})();
