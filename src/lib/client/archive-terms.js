(() => {
  const btn = document.querySelector('[data-term-toggle]');
  const more = document.querySelector('[data-term-more]');
  if (!btn || !more) return;
  const label = btn.querySelector('.term-toggle__text');
  const rest = more.querySelectorAll('a').length;
  btn.addEventListener('click', () => {
    const open = !more.classList.contains('is-open');
    more.classList.toggle('is-open', open);
    btn.classList.toggle('is-open', open);
    btn.setAttribute('aria-expanded', String(open));
    if (label) label.textContent = open ? '收起标签' : `展开其余 ${rest} 个`;
  });
})();
