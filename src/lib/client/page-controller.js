window.__blogPageController?.abort();
window.__blogPageController = new AbortController();

(() => {
  const signal = window.__blogPageController.signal;
  const storageKey = 'blog-theme';
  const lightColor = '#f8f7f4';
  const darkColor = '#0e1116';
  const button = document.querySelector('[data-theme-toggle]');
  const themeColor = document.querySelector('#theme-color');
  const getStoredTheme = () => {
    try {
      const stored = localStorage.getItem(storageKey);
      // 与 theme-bootstrap.js 保持一致：只认合法值。
      return stored === 'dark' || stored === 'light' ? stored : null;
    } catch {
      return null;
    }
  };
  const setStoredTheme = (theme) => {
    try {
      localStorage.setItem(storageKey, theme);
    } catch {
    }
  };

  const getSystemTheme = () =>
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

  const applyTheme = (theme, persist = true) => {
    document.documentElement.dataset.theme = theme;
    themeColor?.setAttribute('content', theme === 'dark' ? darkColor : lightColor);

    if (button) {
      button.dataset.themeIcon = theme;
      button.setAttribute(
        'aria-label',
        theme === 'dark' ? '切换到浅色模式' : '切换到深色模式',
      );
      button.setAttribute('aria-pressed', String(theme === 'dark'));
    }

    if (persist) {
      setStoredTheme(theme);
    }
  };

  const currentTheme = () =>
    document.documentElement.dataset.theme || getStoredTheme() || getSystemTheme();

  // Inject literal percentages instead of px values or dynamic vars.
  // Chrome rasterizes view-transition snapshots at device-pixel density;
  // px clip coordinates can therefore render at half-size on a 2x screen,
  // leaving part of the viewport uncovered until the snapshot disappears.
  // Exact percentages stay in the snapshot's own coordinate space.
  const themeRevealStyle =
    document.getElementById('theme-reveal-style') ??
    (() => {
      const styleEl = document.createElement('style');
      styleEl.id = 'theme-reveal-style';
      document.head.append(styleEl);
      return styleEl;
    })();

  applyTheme(currentTheme(), false);

  const motionOK = window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
  let themeAnimTimer;
  let themeSwitching = false;
  button?.addEventListener('click', () => {
    if (themeSwitching) return;
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    const root = document.documentElement;

    // New theme sweeps out of the toggle as an expanding circle.
    if (
      motionOK &&
      document.startViewTransition &&
      !root.hasAttribute('data-astro-transition')
    ) {
      const rect = button.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const radius =
        Math.hypot(
          Math.max(x, window.innerWidth - x),
          Math.max(y, window.innerHeight - y),
        ) + 20;
      const xPercent = (x / window.innerWidth) * 100;
      const yPercent = (y / window.innerHeight) * 100;
      // CSS resolves a circle's percentage radius against the normalized
      // diagonal: hypot(width, height) / sqrt(2).
      const radiusReference =
        Math.hypot(window.innerWidth, window.innerHeight) / Math.SQRT2;
      const radiusPercent = (radius / radiusReference) * 100;

      themeSwitching = true;
      button.classList.add('is-switching');
      themeRevealStyle.textContent = `@keyframes theme-reveal { from { clip-path: circle(0 at ${xPercent.toFixed(4)}% ${yPercent.toFixed(4)}%); } to { clip-path: circle(${radiusPercent.toFixed(4)}% at ${xPercent.toFixed(4)}% ${yPercent.toFixed(4)}%); } }`;
      root.classList.add('theme-vt');
      const vt = document.startViewTransition(() => applyTheme(next));
      vt.finished
        .catch(() => {})
        .finally(() => {
          themeSwitching = false;
          button.classList.remove('is-switching');
          root.classList.remove('theme-vt');
        });
      return;
    }

    applyTheme(next);
    if (motionOK) {
      root.classList.remove('theme-anim');
      void root.offsetWidth;
      root.classList.add('theme-anim');
      window.clearTimeout(themeAnimTimer);
      themeAnimTimer = window.setTimeout(() => root.classList.remove('theme-anim'), 380);
    }
  }, { signal });

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!getStoredTheme()) {
      applyTheme(getSystemTheme(), false);
    }
  }, { signal });
})();

(() => {
  const signal = window.__blogPageController.signal;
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

  document.querySelectorAll('.post-content pre').forEach((pre) => {
    if (pre.querySelector('[data-copy-code]')) {
      return;
    }

    const code = pre.querySelector('code');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy-code-button';
    button.dataset.copyCode = '';
    button.textContent = '复制';
    button.setAttribute('aria-label', '复制代码');
    pre.append(button);

    button.addEventListener('click', async () => {
      const text = code?.innerText ?? pre.innerText.replace(button.innerText, '');

      try {
        const copied = await writeClipboard(text.trimEnd());

        if (!copied) {
          throw new Error('Copy command failed');
        }

        button.textContent = '已复制';
        button.classList.add('is-copied');
        window.setTimeout(() => {
          button.textContent = '复制';
          button.classList.remove('is-copied');
        }, 1800);
      } catch {
        button.textContent = '复制失败';
        window.setTimeout(() => {
          button.textContent = '复制';
        }, 1800);
      }
    }, { signal });
  });
})();

(() => {
  const signal = window.__blogPageController.signal;

  // 文章封面加载失败时回退到默认封面。
  // 不能用内联 onerror 属性：CSP 的 hash 对事件处理器无效，会被拦截并
  // 报违规。绑定在脚本里，走已登记哈希的脚本通道。
  document.querySelectorAll('.article__cover').forEach((img) => {
    img.addEventListener(
      'error',
      () => {
        img.onerror = null;
        img.src = '/covers/default-cover.svg';
      },
      { signal, once: true },
    );
  });
})();

(() => {
  const signal = window.__blogPageController.signal;
  const images = document.querySelectorAll(
    '.post-content img:not(.legacy-inline-image):not(.gallery-img)',
  );

  if (!images.length) {
    return;
  }

  let overlay = null;

  const onKey = (event) => {
    if (event.key === 'Escape') {
      close();
    }
  };

  function close() {
    if (!overlay) {
      return;
    }

    const node = overlay;
    overlay = null;
    node.classList.remove('is-open');
    document.removeEventListener('keydown', onKey);
    window.setTimeout(() => node.remove(), 200);
  }

  const open = (source, alt) => {
    overlay = document.createElement('div');
    overlay.className = 'lightbox';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', alt || '图片预览');

    const full = document.createElement('img');
    full.src = source;
    full.alt = alt || '';
    overlay.append(full);
    overlay.addEventListener('click', close, { signal });
    document.body.append(overlay);
    requestAnimationFrame(() => overlay?.classList.add('is-open'));
    document.addEventListener('keydown', onKey, { signal });
  };

  images.forEach((image) => {
    image.addEventListener('click', () => {
      open(image.currentSrc || image.src, image.alt);
    }, { signal });
  });
})();

(() => {
  const signal = window.__blogPageController.signal;
  const bar = document.querySelector('[data-reading-progress]');
  const article = document.querySelector('.article');
  const toTop = document.querySelector('[data-to-top]');
  let ticking = false;

  const update = () => {
    ticking = false;
    const scrollY = window.scrollY;

    if (bar && article) {
      const start = article.offsetTop;
      const total = article.offsetHeight - window.innerHeight;
      const progress = total > 0 ? (scrollY - start) / total : 0;
      bar.style.transform = `scaleX(${Math.min(1, Math.max(0, progress))})`;
    }

    if (toTop) {
      toTop.classList.toggle('is-visible', scrollY > 600);
    }
  };

  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(update);
    }
  };

  window.addEventListener('scroll', onScroll, { passive: true, signal });
  window.addEventListener('resize', onScroll, { passive: true, signal });
  update();

  toTop?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, { signal });
})();

(() => {
  const signal = window.__blogPageController.signal;
  const links = [...document.querySelectorAll('.toc a[href^="#"]')];

  if (!links.length) {
    return;
  }

  const items = links
    .map((link) => {
      const id = decodeURIComponent(link.getAttribute('href').slice(1));
      return { link, heading: document.getElementById(id) };
    })
    .filter((item) => item.heading);

  if (!items.length) {
    return;
  }

  let current = null;
  const setActive = (link) => {
    if (current === link) {
      return;
    }
    current?.classList.remove('is-active');
    link.classList.add('is-active');
    current = link;
  };

  let ticking = false;
  const sync = () => {
    ticking = false;
    const offset = 130;
    let active = items[0].link;
    for (const { link, heading } of items) {
      if (heading.getBoundingClientRect().top <= offset) {
        active = link;
      } else {
        break;
      }
    }
    // When scrolled to the bottom, the last headings may never pass the
    // offset threshold (page runs out of scroll). Force the last item active.
    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 60) {
      active = items[items.length - 1].link;
    }
    setActive(active);
  };

  window.addEventListener(
    'scroll',
    () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(sync);
      }
    },
    { passive: true, signal },
  );
  sync();
})();
