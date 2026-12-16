(() => {
  window.__blogRevealController?.abort();
  const controller = new AbortController();
  window.__blogRevealController = controller;
  const signal = controller.signal;
  // 首页 hero 不在这里：它有自己的入场编排（逐字上浮 + 分段落位），
  // 由 global.css 的 keyframes 驱动，无需 JS 参与。
  const sel =
    '.section__header, .section__more, .post-row, .card-shelf, .archive-month__head, .related-posts, .post-nav, .article__header > *, .article__main > .article__cover, .proj-section__head, .proj, .page-header, .archive-summary, .archive-year__head, .about__intro > *, .note';

  // This fires inside ClientRouter's DOM-swap callback, before the browser
  // captures the incoming frame. It prevents the page-level fade from
  // snapshotting above-the-fold content in its hidden reveal state.
  const revealIncomingFrame = () => {
    // Route content already has one page-level entrance. Reveal every
    // incoming child before capture so the swap callback performs no
    // geometry reads and cannot extend the transition's blank interval.
    const visible = [...document.querySelectorAll(sel)];

    visible.forEach((el) => {
      el.style.transition = 'none';
      el.classList.add('is-revealed');
      el.dataset.revealed = '1';
    });

    window.requestAnimationFrame(() => {
      visible.forEach((el) => {
        el.style.transition = '';
      });
    });
  };
  document.addEventListener('astro:after-swap', revealIncomingFrame, { signal });

  const targets = [...document.querySelectorAll(sel)];

  if (!targets.length) {
    return;
  }

  // 错峰只跨 4 档（0.055 × 0–3）：一屏内同时进入的元素最多差 0.165s。
  // 原来跨 7 档（×0.06 = 0.36s），最后一行的感觉是「怎么还没出来」，
  // 而不是「依次落位」。
  const revealDelay = (index) => 0.055 * Math.min(index, 3);

  // 揭示完成后把 --reveal-delay 清掉。它写在行内，会被之后所有 transition
  // 继承 —— 悬停变色也要等 0.165s 才开始，看起来像卡住了。
  const releaseDelay = (el) => {
    const done = (event) => {
      if (event.target !== el) return;
      el.removeEventListener('transitionend', done);
      el.style.removeProperty('--reveal-delay');
    };
    el.addEventListener('transitionend', done);
    // 兜底：降级动效下过渡被关掉，transitionend 不会来
    window.setTimeout(() => {
      el.removeEventListener('transitionend', done);
      el.style.removeProperty('--reveal-delay');
    }, 1500);
  };

  // Position-based reveal: robust to fast scroll jumps, anchor links and
  // restored scroll (anything at/above the viewport reveals; off-screen
  // content that was jumped past simply appears without re-animating).
  let ticking = false;
  // 92%：元素顶部越过视口下沿的 8% 才开始 —— 刚露头不算，露到能看清了才算。
  const routeSwap = document.documentElement.hasAttribute('data-astro-transition');
  const reveal = () => {
    ticking = false;
    const line = window.innerHeight * 0.92;
    const batch = [];
    for (const el of targets) {
      if (el.dataset.revealed) {
        continue;
      }
      if (el.getBoundingClientRect().top < line) {
        batch.push(el);
      }
    }
    // Stagger only the items that cross in together (e.g. the on-load batch).
    batch.forEach((el, index) => {
      if (routeSwap) {
        el.style.transition = 'none';
        window.requestAnimationFrame(() => {
          el.style.transition = '';
        });
      } else {
        el.style.setProperty('--reveal-delay', revealDelay(index) + 's');
        releaseDelay(el);
      }
      el.classList.add('is-revealed');
      el.dataset.revealed = '1';
    });
  };
  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(reveal);
    }
  };

  // 键盘用户 Tab 进未揭示的内容时直接给终态：
  // 焦点落在 opacity:0 的元素上，是「看不见但能操作」。
  document.addEventListener(
    'focusin',
    (event) => {
      const target = event.target instanceof Element ? event.target.closest(sel) : null;
      if (!target || target.dataset.revealed) {
        return;
      }
      target.style.setProperty('--reveal-delay', '0s');
      target.classList.add('is-revealed');
      target.dataset.revealed = '1';
      releaseDelay(target);
    },
    { signal },
  );

  window.addEventListener('scroll', onScroll, { passive: true, signal });
  window.addEventListener('resize', onScroll, { passive: true, signal });
  window.addEventListener('load', reveal, { signal });
  window.requestAnimationFrame(reveal);
})();
