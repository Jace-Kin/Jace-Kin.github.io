// 主题恢复脚本 —— 必须在首帧绘制前同步执行，否则深色模式会闪一帧白色。
//
// 由 BaseLayout.astro 通过 <script is:inline set:html={...}> 原样嵌入 <head>，
// 哈希在 astro.config.mjs 里对源文件计算，保证内容改动后 CSP 自动跟上。
//
// ClientRouter 换页时会重写 <html> 的属性（包括 data-theme），
// 因此还要在 astro:after-swap 里同步恢复一次，早于新帧绘制。
(() => {
  const storageKey = 'blog-theme';
  const lightColor = '#f8f7f4';
  const darkColor = '#0e1116';
  const getTheme = () => {
    try {
      const stored = localStorage.getItem(storageKey);
      // 只认合法值，存储被改写时不要让它进入未知的 data-theme 状态。
      if (stored === 'dark' || stored === 'light') return stored;
    } catch {
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  };
  const restoreTheme = () => {
    const theme = getTheme();
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.add('js');
    document.querySelector('#theme-color')?.setAttribute(
      'content',
      theme === 'dark' ? darkColor : lightColor,
    );
  };

  restoreTheme();
  // ClientRouter swaps the <html> attributes. Restore the chosen theme
  // synchronously inside the swap callback, before the new frame paints.
  document.addEventListener('astro:after-swap', restoreTheme);
})();
