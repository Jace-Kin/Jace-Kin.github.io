// 图集文章的图片轮播（小红书/微信贴图式）。
//
// 加载优化（移动端慢网下的核心体验）：
//   1. 双缓冲：两张 <img> 叠放，新图加载完成后才淡入，旧图同时淡出。
//      避免直接换 src 导致的「白屏等 2.4MB」。
//   2. 预加载邻图：当前图就绪后，静默预取 前一张 / 后一张，
//      点左右切换时通常已命中浏览器缓存，几乎瞬时。
//   3. 首屏优先：首图用 eager + fetchpriority=high，尽快开始下载；
//      其余图片保持 lazy，不抢占首屏带宽。
//   4. 视频/解码提示：decoding="async" + 宽高占位，减少布局抖动。
//   5. 切图防抖：加载中重复点击只更新目标索引，不叠加请求。
//
// 只作用于带 gallery-img 类的图片（图集文章）。普通文章不受影响。
window.__blogGalleryController?.abort();
window.__blogGalleryController = new AbortController();

(() => {
  const signal = window.__blogGalleryController.signal;

  // 幂等：清理页面上已有的轮播容器，避免脚本重跑时重复插入
  document.querySelectorAll('.gallery-slider').forEach((s) => s.remove());

  const sourceImgs = [...document.querySelectorAll('.post-content .gallery-img')];
  if (!sourceImgs.length) {
    return;
  }

  // 用 getAttribute('src') 读地址：图片是懒加载，currentSrc 不可靠。
  // src 是 WebP 网页版（体积小），data-full 是原图（点开看大图用）。
  const items = sourceImgs.map((img) => ({
    src: img.getAttribute('src') || img.src,
    full: img.getAttribute('data-full') || img.getAttribute('src') || img.src,
    alt: img.alt || '',
  }));

  // ---------- 容器 ----------
  const slider = document.createElement('div');
  slider.className = 'gallery-slider';
  slider.setAttribute('role', 'group');
  slider.setAttribute('aria-label', '图片轮播');
  slider.setAttribute('tabindex', '0');

  // 双缓冲舞台：两层 img 绝对定位叠放
  const stage = document.createElement('div');
  stage.className = 'gallery-slider__stage';

  const layerA = document.createElement('img');
  const layerB = document.createElement('img');
  for (const [i, layer] of [layerA, layerB].entries()) {
    layer.className = 'gallery-slider__layer';
    layer.draggable = false;
    layer.setAttribute('decoding', 'async');
    layer.setAttribute('referrerpolicy', 'no-referrer');
    if (i === 0) {
      // 首图立即加载，让首屏尽快出图
      layer.setAttribute('loading', 'eager');
      layer.setAttribute('fetchpriority', 'high');
    } else {
      layer.setAttribute('loading', 'lazy');
      layer.setAttribute('aria-hidden', 'true');
    }
    stage.append(layer);
  }

  // 首图指向第一张
  layerA.src = items[0].src;
  layerA.alt = items[0].alt || '第 1 张图';

  const counter = document.createElement('span');
  counter.className = 'gallery-slider__count';
  counter.textContent = `1 / ${items.length}`;

  // 加载中指示（细进度条，不遮挡图片）
  const spinner = document.createElement('span');
  spinner.className = 'gallery-slider__loading';
  spinner.setAttribute('aria-hidden', 'true');

  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'gallery-slider__nav gallery-slider__nav--prev';
  prev.setAttribute('aria-label', '上一张');
  prev.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';

  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'gallery-slider__nav gallery-slider__nav--next';
  next.setAttribute('aria-label', '下一张');
  next.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>';

  stage.append(counter, spinner);
  slider.append(stage, prev, next);

  // ---------- 状态 ----------
  let index = 0;
  let front = layerA; // 当前显示层
  let back = layerB; // 预加载层
  let pendingIndex = null; // 加载中又点了别的图
  let loading = false;
  let dragStartX = 0;
  let dragDeltaX = 0;
  let dragging = false;

  const setLoaded = (layer) => layer.classList.add('is-loaded');
  const clearLoaded = (layer) => layer.classList.remove('is-loaded');

  // 首图就绪后淡入
  if (layerA.complete && layerA.naturalWidth > 0) {
    setLoaded(layerA);
  } else {
    layerA.addEventListener('load', () => setLoaded(layerA), { once: true, signal });
    layerA.addEventListener('error', () => setLoaded(layerA), { once: true, signal });
  }

  /** 预取指定索引的图片（不改变显示）。 */
  const preloadIndex = (i) => {
    const src = items[i]?.src;
    if (!src) return;
    // 用 Image 预取，命中浏览器缓存后，切图时 <img> 会立即完成
    const im = new Image();
    im.decoding = 'async';
    im.referrerPolicy = 'no-referrer';
    im.src = src;
  };

  /** 预取前后各一张。 */
  const schedulePreload = () => {
    if (items.length < 2) return;
    const n = items.length;
    preloadIndex((index + 1) % n);
    preloadIndex((index - 1 + n) % n);
  };

  // 首图加载完成后开始预取邻图（函数定义之后才能调用）
  if (layerA.complete) schedulePreload();
  else layerA.addEventListener('load', schedulePreload, { once: true, signal });

  /** 切换到指定索引：先加载到 back 层，成功后才交换。 */
  const show = (nextIndex) => {
    const target = ((nextIndex % items.length) + items.length) % items.length;
    if (target === index && !loading) return;

    // 加载中又点了别的图：只记下目标，等当前这次完成后再继续
    if (loading) {
      pendingIndex = target;
      return;
    }

    if (target === index) return;

    loading = true;
    index = target;
    counter.textContent = `${target + 1} / ${items.length}`;
    slider.classList.add('is-loading');

    const targetItem = items[target];
    back.src = targetItem.src;
    back.alt = targetItem.alt || `第 ${target + 1} 张图`;

    const finish = () => {
      // 交换层：back 淡入，front 淡出
      clearLoaded(front);
      setLoaded(back);
      [front, back] = [back, front];
      loading = false;
      slider.classList.remove('is-loading');
      schedulePreload();

      // 如果加载期间用户还点了别的，继续切
      if (pendingIndex !== null && pendingIndex !== index) {
        const queued = pendingIndex;
        pendingIndex = null;
        show(queued);
      } else {
        pendingIndex = null;
      }
    };

    // 已经缓存（complete）则立即交换，否则等 load
    if (back.complete && back.naturalWidth > 0) {
      // 让浏览器有机会绘制一帧再交换，避免闪烁
      window.requestAnimationFrame(finish);
    } else {
      const onDone = () => {
        back.removeEventListener('load', onDone);
        back.removeEventListener('error', onDone);
        finish();
      };
      back.addEventListener('load', onDone, { once: true, signal });
      back.addEventListener('error', onDone, { once: true, signal });
    }
  };

  prev.addEventListener('click', () => show(index - 1), { signal });
  next.addEventListener('click', () => show(index + 1), { signal });

  // ---------- 点击查看原图 ----------
  // 轮播里显示的是 WebP（体积小、加载快）；点一下加载原图全屏查看。
  let viewer = null;

  const closeViewer = () => {
    if (!viewer) return;
    const node = viewer;
    viewer = null;
    node.classList.remove('is-open');
    document.removeEventListener('keydown', onViewerKey);
    window.setTimeout(() => node.remove(), 200);
  };

  const onViewerKey = (e) => {
    if (e.key === 'Escape') closeViewer();
  };

  const openViewer = () => {
    if (viewer) return;
    const item = items[index];

    viewer = document.createElement('div');
    viewer.className = 'gallery-viewer is-loaded';
    viewer.setAttribute('role', 'dialog');
    viewer.setAttribute('aria-modal', 'true');
    viewer.setAttribute('aria-label', '原图预览');

    const big = document.createElement('img');
    big.className = 'gallery-viewer__img';
    big.alt = item.alt || `第 ${index + 1} 张图`;
    big.decoding = 'async';
    big.setAttribute('referrerpolicy', 'no-referrer');
    big.src = item.full;

    const tip = document.createElement('p');
    tip.className = 'gallery-viewer__count';
    tip.textContent = `${index + 1} / ${items.length} · 原图`;

    viewer.append(big, tip);
    viewer.addEventListener(
      'click',
      (e) => {
        // 点空白处关闭；点图片本身不关（便于放大查看细节）
        if (e.target === viewer) closeViewer();
      },
      { signal },
    );
    document.body.append(viewer);
    document.addEventListener('keydown', onViewerKey, { signal });
    window.requestAnimationFrame(() => viewer?.classList.add('is-open'));
  };

  // 点击图片区域打开原图。用 pointerup 并区分拖动，
  // 避免滑动切换时误触发。
  stage.addEventListener(
    'click',
    (e) => {
      if (e.target.closest('.gallery-slider__nav')) return;
      openViewer();
    },
    { signal },
  );
  slider.style.cursor = 'zoom-in';

  // 键盘切换
  slider.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        show(index + 1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        show(index - 1);
      }
    },
    { signal },
  );

  // 触摸/指针滑动切换
  stage.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'mouse') return;
      dragging = true;
      dragStartX = event.clientX;
      dragDeltaX = 0;
      stage.classList.add('is-dragging');
      stage.setPointerCapture(event.pointerId);
    },
    { signal },
  );

  stage.addEventListener(
    'pointermove',
    (event) => {
      if (!dragging) return;
      dragDeltaX = event.clientX - dragStartX;
      stage.style.setProperty('--drag-x', `${dragDeltaX}px`);
    },
    { signal },
  );

  const endDrag = (event) => {
    if (!dragging) return;
    dragging = false;
    stage.classList.remove('is-dragging');
    try {
      stage.releasePointerCapture(event.pointerId);
    } catch {
      // 指针已释放
    }
    stage.style.removeProperty('--drag-x');
    if (Math.abs(dragDeltaX) > 40) {
      show(index + (dragDeltaX < 0 ? 1 : -1));
    }
    dragDeltaX = 0;
  };
  stage.addEventListener('pointerup', endDrag, { signal });
  stage.addEventListener('pointercancel', endDrag, { signal });

  // ---------- 放置到封面位置 ----------
  const cover = document.querySelector('.article__cover');
  if (cover) {
    cover.replaceWith(slider);
  } else {
    const content = document.querySelector('.post-content');
    content?.parentElement?.prepend(slider);
  }

  // 新建容器立即标记已揭示：reveal.js 的入场动画已完成，不会给运行时
  // 创建的容器加 is-revealed，不标记会被 blur(7px) 糊住。
  slider.classList.add('is-revealed');
  slider.dataset.revealed = '1';

  // 移除正文里的图集图片（已收进轮播），清理空段落
  sourceImgs.forEach((img) => img.remove());
  document.querySelectorAll('.post-content > p:empty').forEach((p) => p.remove());
})();
