// 磁吸指针：桌面精确指针设备上，链接/图标朝指针方向轻微偏移。
//
// 用事件委托而不是逐个绑定 —— ClientRouter 换页后 DOM 会重建，
// 委托在 document 上，不需要重新查询元素。
// 只改 `translate`，不动 `transform`，这样不会和组件自带的 hover 位移打架。
// 触屏与 prefers-reduced-motion 下完全不启用。
(() => {
  window.__blogMagneticController?.abort();
  const controller = new AbortController();
  window.__blogMagneticController = controller;
  const { signal } = controller;

  if (!window.matchMedia('(pointer: fine)').matches) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const TARGET = '[data-magnetic], .hero__social .icon-button';
  const PULL = 0.26; // 指针偏移的 26% 传给元素
  const MAX = 7; // 上限 7px，避免按钮飘离原位

  let active = null;

  const release = (element) => {
    if (!element) return;
    element.style.translate = '';
  };

  const clamp = (value) => Math.max(-MAX, Math.min(MAX, value));

  const onPointerMove = (event) => {
    const target =
      event.target instanceof Element ? event.target.closest(TARGET) : null;

    if (active && active !== target) release(active);
    active = target;
    if (!target) return;

    const rect = target.getBoundingClientRect();
    const dx = (event.clientX - (rect.left + rect.width / 2)) * PULL;
    const dy = (event.clientY - (rect.top + rect.height / 2)) * PULL;
    target.style.translate = `${clamp(dx)}px ${clamp(dy)}px`;
  };

  const reset = () => {
    release(active);
    active = null;
  };

  document.addEventListener('pointermove', onPointerMove, { passive: true, signal });
  document.addEventListener('pointerleave', reset, { signal });
  window.addEventListener('blur', reset, { signal });
  document.addEventListener('astro:before-swap', reset, { signal });
})();
