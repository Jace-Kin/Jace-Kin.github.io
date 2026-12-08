// 首屏大标题「按容器取字」：把标题缩放到刚好填满一行的宽度。
//
// 为什么不用 clamp 写死上限：标题是两行硬折行 + 第二行 1em 缩进，
// 能放多大取决于列宽、字体度量、标题本身的字数。任何一项变了（换标题、
// 换字体子集、窄屏），写死的上限就会让第二行折成三行。
//
// 做法：把基础字号写成 calc(var(--fs-display) * var(--fit, 1))，
// 这里量出「文本实际占宽 / 容器可用宽」，把比值写进 --fit。
//   · 上下界都由 CSS 的 --fit-max 决定：两栏布局写 1.3（可以补到刚好填满列），
//     单栏写 1（列太宽，补上去会比桌面端还大）；
//   · 缩放下限 0.4：到了下限就不再缩，宁可让标题溢出，也不把它压到读不清。
// 缩进（padding-left）会跟着字号一起缩放，所以量「文本右沿 − 边框盒左沿」
// 作为占宽，而不是只量文本宽度 —— 否则第二行会超出列宽。
(() => {
  window.__blogFitLine?.abort();
  const controller = new AbortController();
  window.__blogFitLine = controller;
  const { signal } = controller;

  const scopes = [...document.querySelectorAll('[data-fit]')];
  if (!scopes.length) {
    return;
  }

  const TARGET = 0.99;
  const MIN = 0.4;

  const range = document.createRange();

  const fit = (scope) => {
    const lines = [...scope.querySelectorAll('[data-fit-line]')];
    if (!lines.length) {
      return;
    }

    // 向上补足的幅度由 CSS 决定：两栏布局允许补到 1.3，
    // 单栏布局保持 1（列太宽，补上去会比桌面端还大）。
    const max = parseFloat(getComputedStyle(scope).getPropertyValue('--fit-max')) || 1;

    // 可用的宽度必须取「容器」的，不能取标题自己的：
    // .hero__intro 是 align-items: flex-start，h1 会被 shrink-wrap 成内容宽度，
    // 用 h1 的宽度等于自己跟自己比，永远算出 1.0。
    const room = scope.closest('[data-fit-room]') ?? scope.parentElement;
    const roomWidth = room?.clientWidth ?? 0;

    // 先回到 1 再量：上一次的 --fit 会缩放字体，直接量会越缩越小。
    scope.style.setProperty('--fit', '1');

    let factor = Infinity;
    for (const line of lines) {
      const box = line.getBoundingClientRect();
      const available = roomWidth || line.clientWidth || box.width;
      if (!available) {
        continue;
      }

      range.selectNodeContents(line);
      // 以边框盒左沿为基准：缩进（padding-left）会跟着字号一起缩放，
      // 所以它也算占宽，只量文本宽度会让第二行超出列宽。
      const used = range.getBoundingClientRect().right - box.left;
      if (used > 0) {
        factor = Math.min(factor, (available * TARGET) / used);
      }
    }
    // 兼容旧 Safari：新规范里 Range.detach 已移除
    range.detach?.();

    if (!Number.isFinite(factor)) {
      factor = 1;
    }
    scope.style.setProperty('--fit', Math.min(max, Math.max(MIN, factor)).toFixed(4));
  };

  const fitAll = () => scopes.forEach(fit);

  // 同步跑一次：尽量赶在首屏逐字入场动画之前定下字号，
  // 否则动画进行中改 font-size 会整行重排。
  fitAll();

  let frame = 0;
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fitAll);
  };

  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(schedule);
    scopes.forEach((scope) => ro.observe(scope));
    signal.addEventListener('abort', () => ro.disconnect(), { once: true });
  }

  window.addEventListener('resize', schedule, { passive: true, signal });

  // 字体换上来之后度量会变（子集字体 vs 系统衬线），必须重算一次
  document.fonts?.ready.then(schedule).catch(() => {});
  document.fonts?.addEventListener('loadingdone', schedule, { signal });
})();
