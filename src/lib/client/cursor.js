// 指针光标：6px 实心点 + 26px 描边环。
//
// 参考 kaushikportfolio.com 的 cursor system（案例页第 06 条）：
//   - 点跟手，逐帧直接落位，没有延迟
//   - 环 lerp 0.13/帧，形成拖尾；停住后把 rAF 停掉，不空转
//   - 悬停在可交互元素上时环张开、点变色（他们 CSS 里有这套状态但没接线，
//     这里补上）
//
// 与参考站的差别：他们用 elementFromPoint 判断是否在 .dark-zone 上再切
// cursor-invert 类；本站是整站主题切换，--ink 在暗色主题下本身就会变浅，
// 所以不需要每帧做一次命中测试。原生光标只在链接/按钮上隐藏，正文里的
// I-beam 和输入框的光标保持不动 —— 文字站里那是必须的。
(() => {
  window.__blogCursorController?.abort();
  const controller = new AbortController();
  window.__blogCursorController = controller;
  const { signal } = controller;

  if (!window.matchMedia('(pointer: fine)').matches) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const root = document.documentElement;
  root.classList.add('has-cursor');

  const dot = document.createElement('span');
  dot.className = 'cursor-dot';
  dot.setAttribute('aria-hidden', 'true');
  const ring = document.createElement('span');
  ring.className = 'cursor-ring';
  ring.setAttribute('aria-hidden', 'true');
  // 页面级白色柔光：只做亮度，z-index: -1 垫在内容下方。
  const light = document.createElement('span');
  light.className = 'cursor-light';
  light.setAttribute('aria-hidden', 'true');
  // 动作词（阅读 / 查看）：只在带 data-cursor-label 的入口上出现。
  // 放在环里面，由 CSS 决定什么时候显示 —— 环自己负责尺寸与底色。
  const label = document.createElement('span');
  label.className = 'cursor-label';
  ring.append(label);
  document.body.append(light, dot, ring);

  // 悬停时“变热”的目标：链接、按钮、可点区域。输入框不算 —— 那里要
  // 保留系统光标和插入符。
  const HOT = 'a, button, [role="button"], summary, [data-cursor-hot]';

  let mx = -100;
  let my = -100;
  let rx = -100;
  let ry = -100;
  // 柔光比描边环更慢，移动时像一层被带着走的纸面反光。
  let lx = -100;
  let ly = -100;
  let frame = 0;

  const place = (x, y) => {
    mx = x;
    my = y;
    rx = x;
    ry = y;
    lx = x;
    ly = y;
    dot.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
    ring.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
    light.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
    window.__blogCursorPos = { x, y };
  };

  // ClientRouter 换页会重建 body，脚本会重跑。恢复上一次的位置，
  // 否则光标会在换页后消失，直到用户再动一下鼠标。
  const saved = window.__blogCursorPos;
  if (saved) {
    place(saved.x, saved.y);
    root.classList.add('is-pointer-in');
  }

  const lerp = () => {
    rx += (mx - rx) * 0.13;
    ry += (my - ry) * 0.13;
    lx += (mx - lx) * 0.08;
    ly += (my - ly) * 0.08;
    ring.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%)`;
    light.style.transform = `translate3d(${lx}px, ${ly}px, 0) translate(-50%, -50%)`;
    // 点/环/柔光都收敛到半像素以内再停，等下一次 pointermove 再启动
    const settled =
      Math.abs(mx - rx) < 0.5 &&
      Math.abs(my - ry) < 0.5 &&
      Math.abs(mx - lx) < 0.5 &&
      Math.abs(my - ly) < 0.5;
    frame = settled ? 0 : window.requestAnimationFrame(lerp);
  };

  const onPointerMove = (event) => {
    const wasIdle = !root.classList.contains('is-pointer-in');
    mx = event.clientX;
    my = event.clientY;
    window.__blogCursorPos = { x: mx, y: my };
    dot.style.transform = `translate3d(${mx}px, ${my}px, 0) translate(-50%, -50%)`;

    if (wasIdle) {
      root.classList.add('is-pointer-in');
      rx = mx;
      ry = my;
      lx = mx;
      ly = my;
      light.style.transform = `translate3d(${mx}px, ${my}px, 0) translate(-50%, -50%)`;
    }

    const target =
      event.target instanceof Element ? event.target.closest(HOT) : null;
    document.body.classList.toggle('is-cursor-hot', Boolean(target));

    // 动作词：从最近的宿主读一次，变了才写 DOM。
    // 类挂在 <html> 上，和 has-cursor / is-pointer-in 同层 ——
    // 这样「带标签时把点隐掉」才能用一条复合选择器压过显示规则。
    const labelHost =
      event.target instanceof Element
        ? event.target.closest('[data-cursor-label]')
        : null;
    const nextLabel = labelHost?.dataset.cursorLabel ?? '';
    if (nextLabel !== label.textContent) {
      label.textContent = nextLabel;
    }
    root.classList.toggle('is-cursor-label', Boolean(nextLabel));

    if (!frame) frame = window.requestAnimationFrame(lerp);
  };

  document.addEventListener('pointermove', onPointerMove, { passive: true, signal });
  document.addEventListener(
    'pointerdown',
    () => dot.classList.add('is-pressed'),
    { signal },
  );
  document.addEventListener(
    'pointerup',
    () => dot.classList.remove('is-pressed'),
    { signal },
  );
  document.documentElement.addEventListener(
    'pointerleave',
    () => root.classList.remove('is-pointer-in'),
    { signal },
  );
  document.addEventListener('astro:before-swap', () => {
    document.body.classList.remove('is-cursor-hot');
    root.classList.remove('is-cursor-label');
  }, { signal });

})();
