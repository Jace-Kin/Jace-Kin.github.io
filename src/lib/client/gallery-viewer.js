// 图集文章的图片展示：小红书式卡片 + 全屏轮播查看器。
//
// 只作用于带 gallery-img 类的图片（图集文章，从公众号导入的贴图文章）。
// 普通文章的图片不受影响，仍走原来的单击灯箱。
//
// 卡片：图片按 2 列网格排列，每张卡片是可聚焦的按钮，带序号徽标，
// 点击进入全屏轮播。
// 查看器：左右切换、键盘方向键、Esc 关闭、触摸左右滑动、页码显示，
// 点击背景关闭，点击图片本身不关闭（避免误触）。
// 路由切换（ClientRouter 导航）时通过 AbortController 自动清理。
window.__blogGalleryController?.abort();
window.__blogGalleryController = new AbortController();

(() => {
  const signal = window.__blogGalleryController.signal;
  const motionOK = window.matchMedia('(prefers-reduced-motion: no-preference)').matches;

  const cards = [...document.querySelectorAll('.post-content .gallery-img')];
  if (!cards.length) {
    return;
  }

  // ---------- 卡片网格 ----------
  const grid = document.createElement('div');
  grid.className = 'gallery-grid';
  grid.setAttribute('role', 'list');
  grid.setAttribute('aria-label', '图片图集');

  cards.forEach((img, i) => {
    img.remove();

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'gallery-card';
    card.dataset.galleryIndex = String(i);
    card.setAttribute('role', 'listitem');
    card.setAttribute('aria-label', `查看第 ${i + 1} 张图片，共 ${cards.length} 张`);

    const cardImg = document.createElement('img');
    cardImg.className = 'gallery-card__img';
    cardImg.src = img.currentSrc || img.src;
    cardImg.alt = img.alt || `第 ${i + 1} 张图`;
    cardImg.loading = 'lazy';
    cardImg.decoding = 'async';
    cardImg.referrerPolicy = 'no-referrer';
    cardImg.draggable = false;
    // CSS 里 .js .post-content img 默认隐藏（等 is-loaded 才显示），
    // 卡片图片是脚本动态创建的，绕开了 image-mark.js 的标记，这里补上。
    if (cardImg.complete) {
      cardImg.classList.add('is-loaded');
    } else {
      const mark = () => cardImg.classList.add('is-loaded');
      cardImg.addEventListener('load', mark, { once: true, signal });
      cardImg.addEventListener('error', mark, { once: true, signal });
    }

    const badge = document.createElement('span');
    badge.className = 'gallery-card__index';
    badge.textContent = String(i + 1);

    card.append(cardImg, badge);
    card.addEventListener('click', () => open(i), { signal });
    grid.append(card);
  });

  // 插入到正文第一个图片占位的位置（图片原在正文中，保留其上下文）
  // 图片移入卡片后，原所在段落会变成空段落，一并清理。
  document.querySelectorAll('.post-content > p:empty').forEach((p) => p.remove());
  const content = document.querySelector('.post-content');
  content?.prepend(grid);

  // ---------- 全屏轮播查看器 ----------
  let viewer = null;
  let index = 0;
  let dragStartX = 0;
  let dragDeltaX = 0;
  let dragging = false;

  const onKey = (event) => {
    if (event.key === 'Escape') {
      close();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      show(index + 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      show(index - 1);
    }
  };

  function show(next) {
    if (!viewer) return;
    index = (next + cards.length) % cards.length;
    const img = viewer.querySelector('img');
    img.src = cards[index].currentSrc || cards[index].src;
    img.alt = cards[index].alt || `第 ${index + 1} 张图`;
    viewer.querySelector('.gallery-viewer__count').textContent = `${index + 1} / ${cards.length}`;
    viewer.classList.add('is-changing');
    window.setTimeout(() => viewer?.classList.remove('is-changing'), 160);
    // 触摸滑动中不聚焦图片，避免弹起键盘
    viewer.querySelector('img').setAttribute('tabindex', '-1');
  }

  function close() {
    if (!viewer) return;
    const node = viewer;
    viewer = null;
    node.classList.remove('is-open');
    document.removeEventListener('keydown', onKey);
    window.setTimeout(() => node.remove(), 200);
  }

  function open(start) {
    index = start;
    viewer = document.createElement('div');
    viewer.className = 'gallery-viewer';
    viewer.setAttribute('role', 'dialog');
    viewer.setAttribute('aria-modal', 'true');
    viewer.setAttribute('aria-label', '图片轮播查看器');

    const stage = document.createElement('div');
    stage.className = 'gallery-viewer__stage';

    const img = document.createElement('img');
    img.className = 'gallery-viewer__img';
    img.src = cards[index].currentSrc || cards[index].src;
    img.alt = cards[index].alt || `第 ${index + 1} 张图`;
    img.draggable = false;

    const count = document.createElement('span');
    count.className = 'gallery-viewer__count';
    count.textContent = `${index + 1} / ${cards.length}`;

    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'gallery-viewer__nav gallery-viewer__nav--prev';
    prev.setAttribute('aria-label', '上一张');
    prev.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
    prev.addEventListener('click', () => show(index - 1), { signal });

    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'gallery-viewer__nav gallery-viewer__nav--next';
    next.setAttribute('aria-label', '下一张');
    next.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>';
    next.addEventListener('click', () => show(index + 1), { signal });

    stage.append(img, count);
    viewer.append(stage, prev, next);

    // 背景点击关闭；点击图片或按钮不关闭
    viewer.addEventListener('click', (event) => {
      if (event.target === viewer) close();
    }, { signal });

    // 触摸滑动切换
    stage.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse') return;
      dragging = true;
      dragStartX = event.clientX;
      dragDeltaX = 0;
      stage.classList.add('is-dragging');
      stage.setPointerCapture(event.pointerId);
    }, { signal });

    stage.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      dragDeltaX = event.clientX - dragStartX;
      stage.style.setProperty('--drag-x', `${dragDeltaX}px`);
    }, { signal });

    const endDrag = (event) => {
      if (!dragging) return;
      dragging = false;
      stage.classList.remove('is-dragging');
      try {
        stage.releasePointerCapture(event.pointerId);
      } catch {
        // 指针已释放
      }
      if (Math.abs(dragDeltaX) > 50) {
        show(index + (dragDeltaX < 0 ? 1 : -1));
      }
      dragDeltaX = 0;
    };
    stage.addEventListener('pointerup', endDrag, { signal });
    stage.addEventListener('pointercancel', endDrag, { signal });

    document.body.append(viewer);
    document.addEventListener('keydown', onKey, { signal });
    viewer.classList.add('is-open');
    prev.focus({ preventScroll: true });
  }
})();
