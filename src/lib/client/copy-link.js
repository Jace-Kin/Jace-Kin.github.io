// 文章页「复制链接」按钮。
//
// 复制的内容是「标题 + 链接」的可读分享文本，而不是裸 URL：
// 中文文章的文件名是拼音 slug，裸 URL 已经可读，但配上标题更友好。
// 用 Clipboard API 的 writeText，失败时回退到 execCommand。
//
// 注意：这里绝不能 abort window.__blogPageController —— 那是 page-controller.js
// 的控制器，abort 会让主题切换、灯箱、阅读进度、目录高亮全部失效。
// 本脚本用 dataset.bound 做幂等即可。
(() => {
  const button = document.querySelector('[data-copy-link]');
  if (!button || button.dataset.bound === '1') {
    return;
  }
  button.dataset.bound = '1';

  const label = button.querySelector('[data-copy-link-label]');
  const defaultLabel = label?.textContent || '复制链接';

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
    const text = `${title}\n${url}`;
    try {
      const copied = await writeClipboard(text);
      flash(copied ? '已复制' : '复制失败', copied);
    } catch {
      flash('复制失败', false);
    }
  });
})();
