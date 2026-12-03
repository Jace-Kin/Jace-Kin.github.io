// 社交链接的二维码弹层。
//
// 有些平台没有公开主页 URL（如微信公众号），只能扫码关注。
// 这类项在 site.config.json 的 social 里配置 qr 字段而非 href，
// 渲染成按钮，点击弹出二维码图片。
//
// 关闭方式：点遮罩、点关闭钮、按 Esc。
(() => {
  const pop = document.querySelector('[data-qr-pop]');
  if (!pop || pop.dataset.bound === '1') return;
  pop.dataset.bound = '1';

  const img = pop.querySelector('[data-qr-img]');
  const title = pop.querySelector('[data-qr-title]');

  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };

  const close = () => {
    pop.hidden = true;
    document.removeEventListener('keydown', onKey);
  };

  const buttons = document.querySelectorAll('[data-qr]');

  const open = (btn) => {
    if (img) {
      img.src = btn.dataset.qr || '';
      img.alt = (btn.dataset.qrName || '') + '二维码';
    }
    if (title) title.textContent = btn.dataset.qrName || '';
    pop.hidden = false;
    document.addEventListener('keydown', onKey);
  };

  buttons.forEach((btn) => {
    if (btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', () => open(btn));
  });

  pop.addEventListener('click', (e) => {
    if (e.target === pop || e.target.closest('[data-qr-close]')) close();
  });
})();