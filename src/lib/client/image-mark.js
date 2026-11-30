(() => {
  // Mark article images once their bytes arrive so CSS can fade them in.
  document.querySelectorAll('.post-content img').forEach((img) => {
    const mark = () => img.classList.add('is-loaded');
    if (img.complete) {
      mark();
      return;
    }
    img.addEventListener('load', mark, { once: true });
    img.addEventListener('error', mark, { once: true });
  });
})();
