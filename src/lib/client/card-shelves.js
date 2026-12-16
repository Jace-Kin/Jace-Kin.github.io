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

    // Mouse drag: touch and trackpads already have native horizontal scroll.
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startScroll = 0;
    let suppressClick = false;

    track.addEventListener(
      'pointerdown',
      (event) => {
        if (event.pointerType !== 'mouse' || event.button !== 0) return;
        dragging = true;
        moved = false;
        startX = event.clientX;
        startScroll = track.scrollLeft;
        track.classList.add('is-dragging');
        try {
          track.setPointerCapture(event.pointerId);
        } catch {
        }
      },
      { signal },
    );

    track.addEventListener(
      'pointermove',
      (event) => {
        if (!dragging) return;
        const dx = event.clientX - startX;
        if (Math.abs(dx) > 5) moved = true;
        if (!moved) return;
        track.scrollLeft = startScroll - dx;
        if (event.cancelable) event.preventDefault();
      },
      { signal },
    );

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      track.classList.remove('is-dragging');
      requestUpdate();
      if (moved) {
        suppressClick = true;
        window.setTimeout(() => {
          suppressClick = false;
        }, 0);
      }
    };

    track.addEventListener('pointerup', endDrag, { signal });
    track.addEventListener('pointercancel', endDrag, { signal });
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

    shelves.push({ shelf, track, update });
    requestUpdate();
  };

  document.querySelectorAll('[data-shelf]').forEach(initShelf);

  const refreshShelves = () => {
    for (const { update } of shelves) update();
  };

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
