// 图集文章的图片展示：小红书/微信贴图号式轮播容器。
//
// 展示标准（调研自小红书图文详情页与微信图集文章）：
//   图片不按列排布，收进一个轮播容器：容器内单张全尺寸展示，
//   在容器内左右切换，带页码。
//
// 轮播容器放在文章封面图的位置（.article__cover 所在处），
// 不是正文里另起一个容器。封面与正文第一张图是同一张（img-1），
// 由封面位置的轮播统一展示，正文图片移除，避免重复。
//
// 只作用于带 gallery-img 类的图片（图集文章）。普通文章不受影响。
// 轮播容器：左右按钮切换、键盘方向键、触摸滑动、页码显示。
// 路由切换（ClientRouter 导航）时通过 AbortController 自动清理。
window.__blogGalleryController?.abort();
window.__blogGalleryController = new AbortController();

(() => {
  const signal = window.__blogGalleryController.signal;

  // 幂等保护：清理页面上已有的轮播容器，避免脚本重跑时重复插入
  // （直接访问、ClientRouter 导航、脚本重触发都可能产生多个实例）。
  document.querySelectorAll('.gallery-slider').forEach((s) => s.remove());

  // 收集正文里的图集图片
  const sourceImgs = [...document.querySelectorAll('.post-content .gallery-img')];
  if (!sourceImgs.length) {
    return;
  }

  // 收集正文里的图集图片。必须用 getAttribute('src') 直接读属性值：
  // 图片是懒加载（loading="lazy"），未加载时 currentSrc 返回不可靠
  // （实测全部返回同一张 img-1.jpg），会导致轮播切换时所有图片都
  // 显示同一张。src 属性值在 DOM 中始终是原始地址，稳定可靠。
  const items = sourceImgs.map((img) => ({
    src: img.getAttribute('src') || img.src,
    alt: img.alt || '',
  }));

  // ---------- 轮播容器 ----------
  const slider = document.createElement('div');
  slider.className = 'gallery-slider';
  slider.setAttribute('role', 'group');
  slider.setAttribute('aria-label', '图片轮播');

  const stage = document.createElement('div');
  stage.className = 'gallery-slider__stage';

  const img = document.createElement('img');
  img.className = 'gallery-slider__img';
  img.src = items[0].src;
  img.alt = items[0].alt || '第 1 张图';
  img.draggable = false;
  img.setAttribute('loading', 'eager');
  img.setAttribute('decoding', 'async');
  img.setAttribute('referrerpolicy', 'no-referrer');
  img.addEventListener('load', () => img.classList.add('is-loaded'), { once: true, signal });
  img.addEventListener('error', () => img.classList.add('is-loaded'), { once: true, signal });
  if (img.complete) img.classList.add('is-loaded');

  const counter = document.createElement('span');
  counter.className = 'gallery-slider__count';
  counter.textContent = `${1} / ${items.length}`;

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

  stage.append(img, counter);
  slider.append(stage, prev, next);

  let index = 0;
  let dragStartX = 0;
  let dragDeltaX = 0;
  let dragging = false;

  const show = (nextIndex) => {
    if (nextIndex === index) return;
    index = (nextIndex + items.length) % items.length;
    img.src = items[index].src;
    img.alt = items[index].alt || `第 ${index + 1} 张图`;
    counter.textContent = `${index + 1} / ${items.length}`;
    slider.classList.add('is-changing');
    window.setTimeout(() => slider?.classList.remove('is-changing'), 160);
  };

  prev.addEventListener('click', () => show(index - 1), { signal });
  next.addEventListener('click', () => show(index + 1), { signal });

  // 键盘切换
  const onKey = (event) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      show(index + 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      show(index - 1);
    }
  };
  slider.addEventListener('keydown', onKey, { signal });
  slider.setAttribute('tabindex', '0');

  // 触摸/指针滑动切换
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
    stage.style.removeProperty('--drag-x');
    if (Math.abs(dragDeltaX) > 40) {
      show(index + (dragDeltaX < 0 ? 1 : -1));
    }
    dragDeltaX = 0;
  };
  stage.addEventListener('pointerup', endDrag, { signal });
  stage.addEventListener('pointercancel', endDrag, { signal });

  // ---------- 放置到封面图的位置 ----------
  const cover = document.querySelector('.article__cover');
  if (cover) {
    cover.replaceWith(slider);
  } else {
    // 兜底：无封面图时，插到正文之前
    const content = document.querySelector('.post-content');
    content?.parentElement?.prepend(slider);
  }

  // 新建容器立即标记已揭示：reveal.js 的入场动画在页面加载时已跑完，
  // 不会给运行时创建的容器加 is-revealed。不标记的话
  // .article__header > *:not(.is-revealed) 的 blur(7px) 规则会把
  // 轮播图模糊掉，看上去像没有照片。
  slider.classList.add('is-revealed');
  slider.dataset.revealed = '1';

  // 移除正文里的图集图片（已收进封面位置的轮播），清理空段落
  sourceImgs.forEach((img2) => img2.remove());
  document.querySelectorAll('.post-content > p:empty').forEach((p) => p.remove());
})();
