// 磁吸指针 + 卡片边缘光：只在桌面精确指针设备上运行。
//
// 用事件委托而不是逐个绑定 —— ClientRouter 换页后 DOM 会重建，
// 委托在 document 上，不需要重新查询元素。
// 磁吸只改 `translate`，不动 `transform`，这样不会和组件自带的 hover 位移打架。
// 触屏与 prefers-reduced-motion 下完全不启用。
(() => {
  window.__blogMagneticController?.abort();
  const controller = new AbortController();
  window.__blogMagneticController = controller;
  const { signal } = controller;

  if (!window.matchMedia('(pointer: fine)').matches) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const TARGET = '[data-magnetic], .hero__social .icon-button';
  const GLOW = '.work, .legacy-link-card, .legacy-site-card';
  const PULL = 0.26; // 指针偏移的 26% 传给元素
  const MAX = 7; // 上限 7px，避免按钮飘离原位

  let active = null;
  let glowCard = null;

  const release = (element) => {
    if (!element) return;
    element.style.translate = '';
  };

  const clamp = (value) => Math.max(-MAX, Math.min(MAX, value));

  const smoothstep = (min, max, value) => {
    const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
    return t * t * (3 - 2 * t);
  };

  const onPointerMove = (event) => {
    // ---- 磁吸 ----
    const target =
      event.target instanceof Element ? event.target.closest(TARGET) : null;

    if (active && active !== target) release(active);
    active = target;

    if (target) {
      const rect = target.getBoundingClientRect();
      const dx = (event.clientX - (rect.left + rect.width / 2)) * PULL;
      const dy = (event.clientY - (rect.top + rect.height / 2)) * PULL;
      target.style.translate = `${clamp(dx)}px ${clamp(dy)}px`;
    }

    // ---- 卡片边缘光 ----
    const card =
      event.target instanceof Element ? event.target.closest(GLOW) : null;

    if (glowCard && glowCard !== card) {
      glowCard.style.setProperty('--edge-glow', '0');
    }
    glowCard = card;
    if (!card) return;

    // 卡片 border 固定 1px；坐标换算到伪元素的 padding box。
    const rect = card.getBoundingClientRect();
    const x = event.clientX - rect.left - 1;
    const y = event.clientY - rect.top - 1;
    const edge = Math.min(
      x,
      y,
      rect.width - 2 - x,
      rect.height - 2 - y,
    );

    // 靠近边界才亮：16px 内满亮，96px 外完全熄灭，中间用平滑曲线。
    if (edge > 96) {
      card.style.setProperty('--edge-glow', '0');
      return;
    }

    card.style.setProperty('--edge-x', `${x.toFixed(1)}px`);
    card.style.setProperty('--edge-y', `${y.toFixed(1)}px`);
    card.style.setProperty('--edge-glow', (1 - smoothstep(16, 96, edge)).toFixed(3));
  };

  const reset = () => {
    release(active);
    active = null;
    if (glowCard) {
      glowCard.style.setProperty('--edge-glow', '0');
      glowCard = null;
    }
  };

  document.addEventListener('pointermove', onPointerMove, { passive: true, signal });
  document.addEventListener('pointerleave', reset, { signal });
  window.addEventListener('blur', reset, { signal });
  window.addEventListener(
    'scroll',
    () => {
      if (active || glowCard) reset();
    },
    { passive: true, signal },
  );
  document.addEventListener('astro:before-swap', reset, { signal });
})();
