// 剪贴板写入 —— 全站唯一的实现。
//
// 为什么单独成文件：这段逻辑原先有三份逐行相同的副本
// （文章页复制链接、文章页分享回退、正文代码块的「复制」按钮），
// 合并后改一处即可，也不会出现「某个入口忘了回退 execCommand」这种漂移。
//
// 为什么挂到 window 而不是 ES 模块：本站的客户端脚本全部用 ?raw 内联注入
// （CSP 只允许内联 + 已知哈希），没有模块加载器。所以沿用本项目已有的
// 全局挂载约定（window.__blogPageController / __blogNavMotion / __blogRevealController）。
//
// 顺序要求：本脚本必须排在 page-controller.js 与 article-actions.js 之前。
// 幂等：换页重跑时复用已有实例，不覆盖。
(() => {
  if (window.__blogClipboard) return;

  // 优先 Clipboard API；不可用时回退 execCommand（旧浏览器/非安全上下文）。
  const write = async (text) => {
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

  window.__blogClipboard = { write };
})();
