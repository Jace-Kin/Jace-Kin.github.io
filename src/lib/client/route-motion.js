// Works 板块与其它板块之间的整页转场标记。
//
// 普通页面之间仍走 #main（page-content）的 70/130ms 淡入淡出；
// 但只要路由的一侧属于 /works/...，就给 <html> 写入 data-route-motion。
// 配合 global.css：
//   1. 把 main 的 view-transition-name 收回，让整张视口进入 root 快照
//      （root 快照永远是视口大小，不会因为两页 main 宽高不同而被拉伸）；
//   2. old(root) 用 worksRouteOut 淡出旧页，新文档的 main 通过
//      data-route-in 延迟淡入（离开作品时带一点上浮），过渡更柔和。
//
// Astro 的 astro:before-preparation 在 startViewTransition 之前触发，
// 旧文档能在旧快照捕获前拿到标记；astro:before-swap 再写到新文档，
// swapRootAttributes 会在换页时把它同步到当前 <html>。
(() => {
  if (window.__blogRouteMotion) return;
  window.__blogRouteMotion = true;

  const isWorks = (pathname) => /^\/works(\/|$)/.test(pathname || '');
  const modeFor = (from, to) => {
    const fromWorks = isWorks(from?.pathname);
    const toWorks = isWorks(to?.pathname);
    if (fromWorks === toWorks) return '';
    return toWorks ? 'works-enter' : 'works-leave';
  };
  const apply = (root, mode) => {
    if (!root) return;
    if (mode) root.dataset.routeMotion = mode;
    else delete root.dataset.routeMotion;
  };

  let cleanupTimer = 0;
  const scheduleCleanup = () => {
    window.clearTimeout(cleanupTimer);
    // 转场动画最长约 600ms，留足余量后清掉标记，避免影响后续主题切换的
    // root 快照动画。期间若再次导航，before-preparation 会清掉这个定时器。
    cleanupTimer = window.setTimeout(() => {
      delete document.documentElement.dataset.routeMotion;
      delete document.documentElement.dataset.routeIn;
    }, 1400);
  };

  document.addEventListener('astro:before-preparation', (event) => {
    window.clearTimeout(cleanupTimer);
    const mode = modeFor(event.from, event.to);
    apply(document.documentElement, mode);
    delete document.documentElement.dataset.routeIn;
    if (mode) {
      event.signal?.addEventListener(
        'abort',
        () => {
          if (document.documentElement.dataset.routeMotion === mode) {
            delete document.documentElement.dataset.routeMotion;
          }
        },
        { once: true },
      );
    }
  });

  document.addEventListener('astro:before-swap', (event) => {
    window.clearTimeout(cleanupTimer);
    const mode = modeFor(event.from, event.to);
    const root = event.newDocument?.documentElement;
    apply(root, mode);
    if (root) {
      // 只给新文档：main 的入场淡入必须在换页之后才开始，旧文档不能提前变透明。
      if (mode) root.dataset.routeIn = mode;
      else delete root.dataset.routeIn;
    }
    if (mode) scheduleCleanup();
  });
})();
