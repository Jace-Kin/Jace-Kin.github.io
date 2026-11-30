// This site ships no service worker. Sweep out any registration left by
// a previous site generation (or another project on this localhost port)
// — a stale SW serves outdated CSS/JS and breaks page transitions.
(() => {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => {
      if (!regs.length) return;
      regs.forEach((reg) => reg.unregister());
      if (window.caches) {
        caches.keys().then((keys) => keys.forEach((key) => caches.delete(key)));
      }
    })
    .catch(() => {});
})();
