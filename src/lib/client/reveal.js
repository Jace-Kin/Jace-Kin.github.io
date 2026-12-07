(() => {
  window.__blogRevealController?.abort();
  const controller = new AbortController();
  window.__blogRevealController = controller;
  const signal = controller.signal;
  // 首页 hero 不在这里：它有自己的入场编排（逐字上浮 + 分段落位），
  // 由 global.css 的 keyframes 驱动，无需 JS 参与。
  const sel =
    '.section__header, .section__more, .post-row, .related-posts, .post-nav, .article__header > *, .article__main > .article__cover, .proj-section__head, .proj, .page-header, .archive-summary, .archive-year__head, .about__intro > *, .note';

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

  // Position-based reveal: robust to fast scroll jumps, anchor links and
  // restored scroll (anything at/above the viewport reveals; off-screen
  // content that was jumped past simply appears without re-animating).
  let ticking = false;
  const routeSwap = document.documentElement.hasAttribute('data-astro-transition');
  const reveal = () => {
    ticking = false;
    const line = window.innerHeight * 0.94;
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
        el.style.setProperty('--reveal-delay', Math.min(index, 6) * 0.06 + 's');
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

  window.addEventListener('scroll', onScroll, { passive: true, signal });
  window.addEventListener('resize', onScroll, { passive: true, signal });
  window.addEventListener('load', reveal, { signal });
  window.requestAnimationFrame(reveal);
})();
