(() => {
  const isTyping = (el) =>
    el &&
    (el.tagName === 'INPUT' ||
      el.tagName === 'TEXTAREA' ||
      el.tagName === 'SELECT' ||
      el.isContentEditable);

  document.addEventListener('keydown', (event) => {
    const slash =
      event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey;
    const cmdK =
      (event.metaKey || event.ctrlKey) && (event.key === 'k' || event.key === 'K');

    if (!slash && !cmdK) {
      return;
    }
    if (slash && isTyping(document.activeElement)) {
      return;
    }

    event.preventDefault();
    const input = document.querySelector('#search-input');

    if (input) {
      input.focus();
      input.select?.();
    } else {
      window.location.href = '/search/';
    }
  });
})();
