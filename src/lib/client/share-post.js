// 文章页「分享」按钮：调用系统原生分享面板，不支持时回退到复制链接。
//
// 手机端（Chrome/Safari/微信内置浏览器）多数支持 navigator.share，
// 会唤起系统分享面板（可直接发到微信、QQ 等）。
// 桌面端浏览器通常不支持，回退为复制「标题 + 链接」。
(() => {
  const button = document.querySelector('[data-share-post]');
  if (!button || button.dataset.bound === '1') {
    return;
  }
  button.dataset.bound = '1';

  const label = button.querySelector('[data-share-label]');
  const defaultLabel = label?.textContent || '分享';

  const writeClipboard = async (text) => {
    if (globalThis.navigator?.clipboard?.writeText) {
      await globalThis.navigator.clipboard.writeText(text);
      return true;
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.append(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    textarea.remove();
    return copied;
  };

  let timer;
  const flash = (text, ok) => {
    if (label) label.textContent = text;
    button.classList.toggle('is-copied', ok);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (label) label.textContent = defaultLabel;
      button.classList.remove('is-copied');
    }, 1800);
  };

  button.addEventListener('click', async () => {
    const title = document.querySelector('.article__header h1')?.textContent?.trim() || document.title;
    const url = location.href;

    // 优先用系统分享面板（移动端体验最好）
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
})();
