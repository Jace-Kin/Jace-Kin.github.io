// Card shelves + archive filter.
//
// Shelf: native horizontal scroll-snap, arrows, progress, mouse drag.
// Filter: one dialog over the archive; filters cards in place and syncs URL.
(() => {
  window.__blogCardsController?.abort();
  const controller = new AbortController();
  const { signal } = controller;
  window.__blogCardsController = controller;

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const shelves = [];

  const initShelf = (shelf) => {
    const track = shelf.querySelector('[data-shelf-track]');
    const prev = shelf.querySelector('[data-shelf-prev]');
    const next = shelf.querySelector('[data-shelf-next]');
    const bar = shelf.querySelector('[data-shelf-progress]');
    const positionEl = shelf.querySelector('[data-shelf-position]');
    if (!track) return;

    let frame = 0;

    const update = () => {
      frame = 0;
      const cards = [...track.querySelectorAll('.post-card')].filter(
        (card) => !card.hidden,
      );
      const max = track.scrollWidth - track.clientWidth;
      const scrollable = max > 4 && cards.length > 0;
      shelf.dataset.scrollable = scrollable ? 'true' : 'false';
      if (bar) {
        const progress = max > 0 ? Math.min(1, Math.max(0, track.scrollLeft / max)) : 1;
        bar.style.transform = `scaleX(${progress})`;
      }
      if (positionEl) {
        positionEl.hidden = !scrollable;
        if (scrollable) {
          const trackLeft = track.getBoundingClientRect().left;
          let current = 0;
          cards.forEach((card, index) => {
            if (card.getBoundingClientRect().left - trackLeft <= 8) current = index;
          });
          positionEl.textContent = `${String(current + 1).padStart(2, '0')} / ${String(cards.length).padStart(2, '0')}`;
        }
      }
      if (prev) prev.disabled = !scrollable || track.scrollLeft <= 1;
      if (next) next.disabled = !scrollable || track.scrollLeft >= max - 1;
    };

    const requestUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    const step = (direction) => {
      const card = track.querySelector('.post-card');
      const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      const amount = card
        ? card.getBoundingClientRect().width + gap
        : track.clientWidth * 0.8;
      track.scrollBy({
        left: direction * amount,
        behavior: reduce ? 'auto' : 'smooth',
      });
    };

    prev?.addEventListener('click', () => step(-1), { signal });
    next?.addEventListener('click', () => step(1), { signal });
    track.addEventListener('scroll', requestUpdate, { passive: true, signal });
    track.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          step(-1);
        } else if (event.key === 'ArrowRight') {
          event.preventDefault();
          step(1);
        }
      },
      { signal },
    );

    // Drag: mouse + touch share one snap controller. Touch keeps the native
    // vertical page scroll; only a horizontal gesture is captured.
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let startScroll = 0;
    let suppressClick = false;
    let samples = [];

    const scrollable = () => track.scrollWidth - track.clientWidth > 4;

    const cardOffset = (card) => {
      const trackRect = track.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      return cardRect.left - trackRect.left + track.scrollLeft;
    };

    const snapToCard = (velocity) => {
      const cards = [...track.querySelectorAll('.post-card')].filter(
        (card) => !card.hidden,
      );
      if (!cards.length) return;
      const max = track.scrollWidth - track.clientWidth;
      const projected = Math.min(
        max,
        Math.max(0, track.scrollLeft - velocity * 180),
      );
      let target = 0;
      let best = Infinity;
      for (const card of cards) {
        const offset = cardOffset(card);
        const distance = Math.abs(offset - projected);
        if (distance < best) {
          best = distance;
          target = offset;
        }
      }
      track.scrollTo({
        left: target,
        behavior: reduce ? 'auto' : 'smooth',
      });
    };

    track.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0 || !scrollable()) return;
        dragging = true;
        moved = false;
        startX = event.clientX;
        startY = event.clientY;
        startScroll = track.scrollLeft;
        samples = [{ x: event.clientX, t: performance.now() }];
        // Mouse captures immediately; touch waits for a horizontal gesture so
        // the page can still be scrolled vertically over the shelf.
        if (event.pointerType === 'mouse') {
          try {
            track.setPointerCapture(event.pointerId);
          } catch {
          }
        }
      },
      { signal },
    );

    track.addEventListener(
      'pointermove',
      (event) => {
        if (!dragging) return;
        const dx = event.clientX - startX;
        const dy = event.clientY - startY;
        if (!moved) {
          if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
          if (event.pointerType !== 'mouse' && Math.abs(dy) > Math.abs(dx)) {
            // Vertical gesture belongs to the page, not the shelf.
            dragging = false;
            return;
          }
          moved = true;
          track.classList.add('is-dragging');
          if (event.pointerType !== 'mouse') {
            try {
              track.setPointerCapture(event.pointerId);
            } catch {
            }
          }
        }
        track.scrollLeft = startScroll - dx;
        const now = performance.now();
        samples.push({ x: event.clientX, t: now });
        while (samples.length > 2 && now - samples[0].t > 120) {
          samples.shift();
        }
        if (event.cancelable) event.preventDefault();
      },
      { signal },
    );

    const finishDrag = () => {
      if (!dragging) return;
      dragging = false;
      track.classList.remove('is-dragging');
      requestUpdate();
      if (moved) {
        suppressClick = true;
        // 触摸端的合成 click 可能晚于 pointerup 几十到几百毫秒
        window.setTimeout(() => {
          suppressClick = false;
        }, 300);
        let velocity = 0;
        if (samples.length >= 2) {
          const first = samples[0];
          const last = samples[samples.length - 1];
          const dt = last.t - first.t;
          if (dt > 0) velocity = (last.x - first.x) / dt;
        }
        snapToCard(velocity);
      }
      samples = [];
      moved = false;
    };

    const cancelDrag = () => {
      if (!dragging) return;
      dragging = false;
      moved = false;
      track.classList.remove('is-dragging');
      samples = [];
      requestUpdate();
    };

    track.addEventListener('pointerup', finishDrag, { signal });
    track.addEventListener('pointercancel', cancelDrag, { signal });
    track.addEventListener('dragstart', (event) => event.preventDefault(), { signal });

    track.addEventListener(
      'click',
      (event) => {
        if (!suppressClick) return;
        event.preventDefault();
        event.stopPropagation();
        suppressClick = false;
      },
      { capture: true, signal },
    );

    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(requestUpdate).observe(track);
    } else {
      window.addEventListener('resize', requestUpdate, { passive: true, signal });
    }

    shelf.classList.add('is-shelf-ready');
    shelves.push({ shelf, track, update });
    requestUpdate();
  };

  document.querySelectorAll('[data-shelf]').forEach(initShelf);

  const refreshShelves = () => {
    for (const { update } of shelves) update();
  };

  // ---------- CJK title wrapping ----------
  // 两行 clamp 的标题如果交给浏览器自动断行，容易出现「末行只剩 1–2 个字」，
  // 或者把「别丢在…」这类短语从中间劈开。这里在拿到真实卡片宽度后：
  //   1. 有标点且标点处的两段都放得下 → 断在标点后；
  //   2. 没有合适标点 → 用 Intl.Segmenter 的词语边界，取最均衡的位置；
  //   3. 都放不下 → 退回字符级均衡断行；再不行交给 CSS clamp。
  // 只在客户端做，不改写原文；resize / 字体加载后重算。
  const TITLE_PUNCT = new Set([
    '，', '。', '！', '？', '；', '：', '、', '…', '—', '）', '】', '》', '”', '’',
    ',', '.', '!', '?', ';', ':',
  ]);
  const titleCanvas = document.createElement('canvas').getContext('2d');
  const titleState = new WeakMap();
  const titleEls = [...document.querySelectorAll('.post-card__title')];
  for (const el of titleEls) {
    titleState.set(el, { text: el.textContent ?? '', manual: false });
  }
  let titleSegmenter = null;
  try {
    titleSegmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
  } catch {
  }
  let titleFrame = 0;

  const chooseTitleSplit = (el, text, width) => {
    if (!text) return null;
    const cs = getComputedStyle(el);
    const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    titleCanvas.font = font;
    const measure = (value) => titleCanvas.measureText(value).width;
    if (measure(text) <= width - 2) return { one: true };

    const candidates = [];
    const consider = (index, kind) => {
      if (index <= 0 || index >= text.length) return;
      const left = text.slice(0, index).trimEnd();
      const right = text.slice(index).trimStart();
      if (!left || !right) return;
      // 不留 1–2 字的尾行；3 字起可以接受。
      if ([...right].length <= 2) return;
      const leftWidth = measure(left);
      const rightWidth = measure(right);
      if (leftWidth > width - 2 || rightWidth > width - 2) return;
      candidates.push({
        left,
        right,
        kind,
        score: Math.min(leftWidth, rightWidth),
      });
    };

    for (let i = 0; i < text.length - 1; i += 1) {
      if (TITLE_PUNCT.has(text[i])) consider(i + 1, 'punct');
    }
    if (titleSegmenter) {
      for (const part of titleSegmenter.segment(text)) {
        consider(part.index + part.segment.length, 'word');
      }
    }
    if (!candidates.length) {
      for (let i = 1; i < text.length; i += 1) consider(i, 'char');
    }
    if (!candidates.length) return { tooLong: true };

    const best = (kind) =>
      candidates
        .filter((candidate) => candidate.kind === kind)
        .sort((a, b) => b.score - a.score)[0];
    return best('punct') || best('word') || best('char');
  };

  const applyTitleSplit = (el, split) => {
    const state = titleState.get(el);
    if (!state) return;
    if (state.manual) {
      el.textContent = state.text;
      el.classList.remove('is-manual');
      state.manual = false;
    }
    if (!split || split.one || split.tooLong) return;

    el.textContent = '';
    const first = document.createElement('span');
    first.className = 'post-card__title-line';
    first.textContent = split.left;
    const second = document.createElement('span');
    second.className = 'post-card__title-line';
    second.textContent = split.right;
    el.append(first, second);
    el.classList.add('is-manual');
    state.manual = true;
  };

  const balanceTitles = () => {
    titleFrame = 0;
    for (const el of titleEls) {
      const state = titleState.get(el);
      if (!state) continue;
      const width = el.clientWidth;
      // 被筛选隐藏 / 尚未布局的卡片先跳过；重新显示后会再算。
      if (width < 60) continue;
      applyTitleSplit(el, chooseTitleSplit(el, state.text, width));
    }
  };

  const requestTitleBalance = () => {
    if (!titleFrame) titleFrame = window.requestAnimationFrame(balanceTitles);
  };

  requestTitleBalance();
  document.fonts?.ready.then(requestTitleBalance).catch(() => {
  });
  window.addEventListener('resize', requestTitleBalance, { passive: true, signal });

  // ---------- Archive filter ----------
  const dialog = document.querySelector('[data-archive-filter]');
  if (!dialog) return;

  const form = dialog.querySelector('[data-filter-form]');
  const openBtn = document.querySelector('[data-filter-open]');
  const closeBtn = dialog.querySelector('[data-filter-close]');
  const applyBtn = dialog.querySelector('[data-filter-apply]');
  const resetBtn = dialog.querySelector('[data-filter-reset]');
  const badge = document.querySelector('[data-filter-badge]');
  const visibleCount = document.querySelector('[data-visible-count]');
  const emptyState = document.querySelector('[data-archive-empty]');
  const seriesLink = document.querySelector('[data-series-link]');
  if (!form) return;

  const cardEntries = [...document.querySelectorAll('[data-post-card]')].map((card) => {
    let categories = [];
    let tags = [];
    try {
      categories = JSON.parse(card.dataset.categories || '[]');
      tags = JSON.parse(card.dataset.tags || '[]');
    } catch {
    }
    return { card, categories, tags, series: card.dataset.series || '' };
  });

  const monthSections = [...document.querySelectorAll('[data-month]')];
  let applied = { category: '', series: '', tags: [] };

  const readForm = () => ({
    category: form.querySelector('input[name="category"]:checked')?.value ?? '',
    series: form.querySelector('input[name="series"]:checked')?.value ?? '',
    tags: [...form.querySelectorAll('input[name="tags"]:checked')].map(
      (input) => input.value,
    ),
  });

  const stateFromUrl = () => {
    const params = new URLSearchParams(window.location.search);
    return {
      category: params.get('category') ?? '',
      series: params.get('series') ?? '',
      tags: (params.get('tags') ?? '').split(',').filter(Boolean),
    };
  };

  const writeForm = (state) => {
    form.querySelectorAll('input[name="category"]').forEach((input) => {
      input.checked = input.value === state.category;
    });
    form.querySelectorAll('input[name="series"]').forEach((input) => {
      input.checked = input.value === state.series;
    });
    form.querySelectorAll('input[name="tags"]').forEach((input) => {
      input.checked = state.tags.includes(input.value);
    });
  };

  const updateUrl = (state, mode) => {
    const params = new URLSearchParams();
    if (state.category) params.set('category', state.category);
    if (state.series) params.set('series', state.series);
    if (state.tags.length) params.set('tags', state.tags.join(','));
    const url = `${window.location.pathname}${params.toString() ? `?${params}` : ''}`;
    if (mode === 'push') {
      window.history.pushState(null, '', url);
    } else if (mode === 'replace') {
      window.history.replaceState(null, '', url);
    }
  };

  const applyState = (state, { urlMode = '', close = false } = {}) => {
    applied = state;
    let total = 0;

    for (const entry of cardEntries) {
      const matchesCategory =
        !state.category || entry.categories.includes(state.category);
      const matchesSeries = !state.series || entry.series === state.series;
      const matchesTags =
        state.tags.length === 0 ||
        state.tags.some((tag) => entry.tags.includes(tag));
      const visible = matchesCategory && matchesSeries && matchesTags;
      entry.card.hidden = !visible;
      if (visible) total += 1;
    }

    for (const section of monthSections) {
      const count = section.querySelectorAll('[data-post-card]:not([hidden])').length;
      const countEl = section.querySelector('[data-month-count]');
      if (countEl) countEl.textContent = `${count} 篇`;
      section.hidden = count === 0;
    }

    if (visibleCount) visibleCount.textContent = String(total);
    if (emptyState) emptyState.hidden = total !== 0;

    const activeCount =
      (state.category ? 1 : 0) + (state.series ? 1 : 0) + state.tags.length;
    if (badge) {
      badge.hidden = activeCount === 0;
      badge.textContent = String(activeCount);
    }

    if (seriesLink) {
      seriesLink.hidden = !state.series;
      if (state.series) {
        seriesLink.href = `/series/${encodeURIComponent(state.series)}/`;
      }
    }

    for (const { track, update } of shelves) {
      track.scrollLeft = 0;
      update();
    }

    if (urlMode) updateUrl(state, urlMode);

    requestTitleBalance();

    if (close) closeDialog();
  };

  const openDialog = () => {
    writeForm(applied);
    document.documentElement.classList.add('is-filter-open');
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    closeBtn?.focus();
  };

  const closeDialog = () => {
    if (typeof dialog.close === 'function') {
      dialog.close();
    } else {
      dialog.removeAttribute('open');
      document.documentElement.classList.remove('is-filter-open');
    }
    openBtn?.focus();
  };

  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('is-filter-open');
  }, { signal });
  document.addEventListener(
    'astro:before-swap',
    () => document.documentElement.classList.remove('is-filter-open'),
    { signal },
  );
  dialog.addEventListener(
    'click',
    (event) => {
      if (event.target === dialog) closeDialog();
    },
    { signal },
  );
  openBtn?.addEventListener('click', openDialog, { signal });
  closeBtn?.addEventListener('click', closeDialog, { signal });

  applyBtn?.addEventListener(
    'click',
    () => applyState(readForm(), { urlMode: 'push', close: true }),
    { signal },
  );

  resetBtn?.addEventListener(
    'click',
    () => {
      const empty = { category: '', series: '', tags: [] };
      writeForm(empty);
      applyState(empty, { urlMode: 'push' });
    },
    { signal },
  );

  window.addEventListener(
    'popstate',
    () => {
      const state = stateFromUrl();
      writeForm(state);
      applyState(state);
    },
    { signal },
  );

  // Initial state: deep links like /archive/?category=... apply immediately.
  const initial = stateFromUrl();
  writeForm(initial);
  applyState(initial, { urlMode: 'replace' });
})();
