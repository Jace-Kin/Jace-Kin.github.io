// 图集文章的图片展示：小红书/微信贴图号式轮播容器。
//
// 展示标准（调研自小红书图文详情页与微信图集文章）：
//   图片不按列排布，而是收进一个轮播容器（slider）：容器内单张
//   全尺寸展示，在容器内左右切换，带页码。
//
// 只作用于带 gallery-img 类的图片（图集文章）。普通文章图片不受影响。
// 轮播容器：左右按钮切换、键盘方向键、触摸滑动、页码显示；
// 容器内单张展示，不排列多张。
// 路由切换（ClientRouter 导航）时通过 AbortController 自动清理。
window.__blogGalleryController?.abort();
window.__blogGalleryController = new AbortController();

(() => {
  const signal = window.__blogGalleryController.signal;

  const sourceImgs = [...document.querySelectorAll('.post-content .gallery-img')];
  if (!sourceImgs.length) {
    return;
  }

  // 移除原文里的图片节点，收集图片地址，统一交给轮播容器展示
  const items = sourceImgs.map((img) => ({
    src: img.currentSrc || img.src,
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
  // CSS 里 .js .post-content img 默认隐藏，卡片/轮播图需补 is-loaded 标记
  const markLoaded = () => img.classList.add('is-loaded');
  if (img.complete) markLoaded();
  else {
    img.addEventListener('load', markLoaded, { once: true, signal });
    img.addEventListener('error', markLoaded, { once: true, signal });
  }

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

  // 插入到正文图片原有位置（保留上下文，移除原图节点）
  const content = document.querySelector('.post-content');
  const firstImg = sourceImgs[0];
  if (firstImg.parentElement) {
    firstImg.parentElement.replaceChild(slider, firstImg);
    // 移除其余原图节点
    sourceImgs.slice(1).forEach((img2) => img2.remove());
    // 清理因移除图片产生的空段落
    document.querySelectorAll('.post-content > p:empty').forEach((p) => p.remove());
  } else if (content) {
    content.prepend(slider);
  }
})();
