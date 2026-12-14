// 文章页的「复制链接」与「分享」两个按钮。
//
// 为什么合成一个文件：两者的幂等绑定、剪贴板写入（含 execCommand 回退）、
// 按钮文案闪回逻辑此前是两份几乎逐行相同的副本（实测 26 行重复，
// 两个文件分别 52% / 48% 是重复代码）。按钮在同一 header、同一条件下渲染，
// 合并后共用一份实现，差异只剩「点击后做什么」。
//
// 注意：绝不能 abort window.__blogPageController —— 那是 page-controller.js
// 的控制器，abort 会让主题切换、灯箱、阅读进度、目录高亮全部失效。
// 这里用 dataset.bound 做幂等即可。
(() => {
  // 剪贴板写入统一走 clipboard.js（必须在本文之前注入）。
  const writeClipboard = (text) => window.__blogClipboard.write(text);

  // 按钮文案临时改写 + is-copied 类，1.8s 后恢复。
  // 每个按钮一份 timer：两个按钮各自闪回，互不打断。
  const makeFlash = (button, label, defaultLabel) => {
    let timer;
    return (text, ok) => {
      if (label) label.textContent = text;
      button.classList.toggle('is-copied', ok);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (label) label.textContent = defaultLabel;
        button.classList.remove('is-copied');
      }, 1800);
    };
  };

  const readShareTarget = () => ({
    title:
      document.querySelector('.article__header h1')?.textContent?.trim() ||
      document.title,
    url: location.href,
  });

  // ---- 复制链接 ----
  const copyButton = document.querySelector('[data-copy-link]');
  if (copyButton && copyButton.dataset.bound !== '1') {
    copyButton.dataset.bound = '1';

    const label = copyButton.querySelector('[data-copy-link-label]');
    const flash = makeFlash(copyButton, label, label?.textContent || '复制链接');

    copyButton.addEventListener('click', async () => {
      const { title, url } = readShareTarget();
      try {
        const copied = await writeClipboard(`${title}\n${url}`);
        flash(copied ? '已复制' : '复制失败', copied);
      } catch {
        flash('复制失败', false);
      }
    });
  }

  // ---- 分享：优先系统面板，不支持时回退复制 ----
  // 手机端（Chrome/Safari/微信内置浏览器）多数支持 navigator.share，
  // 会唤起系统分享面板（可直接发到微信、QQ 等）；桌面端通常不支持。
  const shareButton = document.querySelector('[data-share-post]');
  if (shareButton && shareButton.dataset.bound !== '1') {
    shareButton.dataset.bound = '1';

    const label = shareButton.querySelector('[data-share-label]');
    const flash = makeFlash(shareButton, label, label?.textContent || '分享');

    shareButton.addEventListener('click', async () => {
      const { title, url } = readShareTarget();

      if (navigator.share) {
        try {
          await navigator.share({ title, url });
          return;
        } catch (err) {
          // 用户取消（AbortError）就不做任何提示
          if (err?.name === 'AbortError') return;
          // 其他错误回退到复制
        }
      }

      try {
        const copied = await writeClipboard(`${title}\n${url}`);
        flash(copied ? '已复制链接' : '复制失败', copied);
      } catch {
        flash('复制失败', false);
      }
    });
  }
})();
