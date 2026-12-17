// Works reel: one full-screen live cover per project, sticky-stacked.
// - active index / mobile progress / fixed action set
// - index click / keyboard stepping / hash restore
// - lazy-load the next iframe cover
// - fixed chrome hides when the reel ends
(() => {
  window.__blogWorksReelController?.abort();
  const controller = new AbortController();
  const { signal } = controller;
  window.__blogWorksReelController = controller;

  const reel = document.querySelector('[data-work-reel]');
  if (!reel) return;

  const slides = [...reel.querySelectorAll('[data-work-slide]')];
  if (!slides.length) return;

  const stack = reel.querySelector('.work-reel__stack');
  const jumps = [...reel.querySelectorAll('[data-work-jump]')];
  const segments = [...reel.querySelectorAll('[data-work-progress-seg]')];
  const actionSets = [...reel.querySelectorAll('[data-work-action-set]')];
  const frames = slides.map((slide) => slide.querySelector('iframe'));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let frame = 0;
  let active = -1;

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
      offset += slide.offsetHeight;
    }
    return result;
  };

  let tops = measureTops();

  const loadCover = (index) => {
    const iframe = frames[index];
    if (!iframe) return;
    const src = iframe.dataset.coverSrc;
    if (src && !iframe.getAttribute('src')) iframe.src = src;
  };

  // 当前屏 + 下一屏即可；上一屏保留在内存里，回滚时不用重新加载。
  const loadAround = (index) => {
    loadCover(index);
    loadCover(index + 1);
  };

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
    loadAround(index);
  };

  const update = () => {
    frame = 0;
    const vh = window.innerHeight;
    const y = window.scrollY;

    let nextActive = 0;
    for (let i = 0; i < tops.length; i += 1) {
      if (y + vh * 0.5 >= tops[i]) nextActive = i;
    }
    setActive(nextActive);

    const lastTop = tops[tops.length - 1];
    document.body.classList.toggle('works-reel-past', y > lastTop + 2);
  };

  const requestUpdate = () => {
    if (!frame) frame = window.requestAnimationFrame(update);
  };

  const goTo = (index) => {
    const target = clamp(index, 0, slides.length - 1);
    window.scrollTo({
      top: tops[target],
      behavior: reduce ? 'auto' : 'smooth',
    });
  };

  // 详情页「返回作品集」带 #work-<id> 回来时，sticky 布局下浏览器
  // 的原生锚点会算错位置，这里按 tops 自己定位。
  const scrollToHash = () => {
    const id = location.hash.replace(/^#/, '');
    if (!id) return;
    const index = slides.findIndex((slide) => slide.id === id);
    if (index < 0) return;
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
  });

  const KEY_DOWN = 'Arrow' + 'Down';

  window.addEventListener('keydown', (event) => {
    const target = event.target;
    if (
      target instanceof Element &&
      (target.closest('input, textarea, select, [contenteditable="true"]') ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey)
    ) {
      return;
    }

    let destination = null;
    if (event.key === KEY_DOWN || event.key === 'PageDown') {
      destination = active + 1;
    } else if (event.key === 'ArrowUp' || event.key === 'PageUp') {
      destination = active - 1;
    } else if (event.key === 'Home') {
      destination = 0;
    } else if (event.key === 'End') {
      destination = slides.length - 1;
    }
    if (destination === null) return;
    event.preventDefault();
    goTo(destination);
  }, { signal });

  const remeasure = () => {
    tops = measureTops();
    requestUpdate();
  };

  window.addEventListener('scroll', requestUpdate, { passive: true, signal });
  window.addEventListener('resize', remeasure, { passive: true, signal });
  window.addEventListener('load', remeasure, { signal });
  document.fonts?.ready.then(remeasure).catch(() => {
  });

  update();
  scrollToHash();
  window.addEventListener('hashchange', scrollToHash, { signal });
})();
