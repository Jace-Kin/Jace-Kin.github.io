// 文章评论框（Twikoo 后端 + 自定义 UI，移植自上游 clay-blog）。
//
// 为什么不用 Twikoo 官方前端包：官方包体积大、样式与本站设计系统冲突。
// 这里直接调用 Twikoo 的 HTTP 接口（COMMENT_GET / COMMENT_SUBMIT /
// COMMENT_LIKE），自己渲染 UI，只保留必要的 HTML 消毒。
//
// 环境变量 PUBLIC_TWIKOO_ENV_ID 由 CommentsBox.astro 渲染到
// [data-cbox][data-env-id] 上，未配置时组件不渲染。
window.__blogCommentsController?.abort();
window.__blogCommentsController = new AbortController();

(() => {
  const signal = window.__blogCommentsController.signal;
  const root = document.querySelector('[data-cbox]');
  if (!root) return;

  const envId = root.dataset.envId;
  if (!envId) return;

  // ---------- 工具 ----------
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (m) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m],
    );

  const avatar = (md5) =>
    `https://cravatar.cn/avatar/${encodeURIComponent(md5 || '')}?d=mp&s=80`;

  // 评论内容消毒：只允许常见排版标签，去掉事件属性与危险协议
  // 注意：admin-comments.js 里有一份完全相同的实现，改动时必须同步。
  const SAFE_TAGS = new Set([
    'A', 'B', 'BLOCKQUOTE', 'BR', 'CODE', 'DEL', 'EM', 'I', 'IMG',
    'LI', 'OL', 'P', 'PRE', 'S', 'SPAN', 'STRONG', 'UL',
  ]);

  const safeUrl = (value, protocols) => {
    try {
      return protocols.includes(new URL(value, location.origin).protocol);
    } catch {
      return false;
    }
  };

  const sanitizeComment = (html) => {
    const template = document.createElement('template');
    template.innerHTML = String(html ?? '');

    const walk = (node) => {
      for (const child of [...node.children]) {
        if (!SAFE_TAGS.has(child.tagName)) {
          // 不认识的标签：保留内容，丢弃标签本身。
          // 必须先递归清洗它的子树再解包 —— 否则被解包出来的子节点
          // 会被直接插入结果，永远走不到下面的属性过滤，其 onerror /
          // javascript: 等危险属性原样留存（实测 <div><img onerror=…>
          // 解包后 onerror 保留）。
          walk(child);
          child.replaceWith(...child.childNodes);
          continue;
        }
        for (const attr of [...child.attributes]) {
          const name = attr.name;
          const isLink = child.tagName === 'A' && (name === 'href' || name === 'title');
          const isImage = child.tagName === 'IMG' && (name === 'src' || name === 'alt' || name === 'title');
          const isCode = child.tagName === 'CODE' && name === 'class';
          if (
            name.startsWith('on') ||
            (!isLink && !isImage && !isCode) ||
            (name === 'href' && !safeUrl(attr.value, ['http:', 'https:', 'mailto:'])) ||
            (name === 'src' && !safeUrl(attr.value, ['http:', 'https:']))
          ) {
            child.removeAttribute(name);
          }
        }
        if (child.tagName === 'A' && child.getAttribute('href')) {
          child.setAttribute('target', '_blank');
          child.setAttribute('rel', 'noopener noreferrer');
        }
        if (child.tagName === 'IMG') {
          child.setAttribute('loading', 'lazy');
          child.setAttribute('referrerpolicy', 'no-referrer');
        }
        walk(child);
      }
    };
    walk(template.content);
    return template.innerHTML;
  };

  const rel = (ts) => {
    const d = (Date.now() - ts) / 1000;
    if (d < 60) return '刚刚';
    if (d < 3600) return `${Math.floor(d / 60)} 分钟前`;
    if (d < 86400) return `${Math.floor(d / 3600)} 小时前`;
    if (d < 2592000) return `${Math.floor(d / 86400)} 天前`;
    return new Date(ts).toLocaleDateString('zh-CN');
  };

  const callTwikoo = (event, params = {}) =>
    fetch(envId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event, ...params }),
      signal,
    }).then((r) => r.json());

  const itemHTML = (c) => {
    const replies = (c.replies || []).map(itemHTML).join('');
    const id = esc(c.id);
    return `<li class="citem" data-id="${id}">
      <img class="citem__avatar" src="${avatar(c.mailMd5)}" alt="" loading="lazy" referrerpolicy="no-referrer" />
      <div class="citem__body">
        <div class="citem__meta">
          <span class="citem__nick">${esc(c.nick)}</span>
          ${c.master ? '<span class="citem__badge">博主</span>' : ''}
          ${c.ruser ? `<span class="citem__re">回复 ${esc(c.ruser)}</span>` : ''}
          <time class="citem__time">${rel(c.created)}</time>
        </div>
        <div class="citem__content">${sanitizeComment(c.comment)}</div>
        <div class="citem__actions">
          <button type="button" class="citem__act" data-like="${id}">♥ <span>${Number(c.like) || 0}</span></button>
          <button type="button" class="citem__act" data-reply="${id}" data-nick="${esc(c.nick)}">回复</button>
        </div>
        ${replies ? `<ol class="citem__replies">${replies}</ol>` : ''}
      </div>
    </li>`;
  };

  // ---------- 渲染骨架 ----------
  const mount = root.querySelector('[data-c-mount]');
  const countEl = root.querySelector('[data-c-count]');
  if (!mount) return;

  mount.innerHTML = `
    <form class="cform" data-form>
      <textarea class="cform__text" data-text rows="2" maxlength="500" placeholder="写下你的看法…"></textarea>
      <div class="cform__meta">
        <input type="text" data-nick placeholder="昵称" autocomplete="nickname" maxlength="30" />
        <input type="email" data-mail placeholder="邮箱（选填，不公开）" autocomplete="email" maxlength="80" />
        <input type="url" data-link placeholder="网址（选填）" autocomplete="url" maxlength="120" />
      </div>
      <div class="cform__foot">
        <span class="cform__hint" data-hint>支持 Markdown</span>
        <button type="submit" class="cform__send" data-send>发送</button>
      </div>
    </form>
    <p class="cform__status" data-status hidden></p>
    <ol class="clist" data-list></ol>
    <p class="cbox__empty" data-empty hidden>还没有评论，来说两句吧。</p>
    <button type="button" class="cbox__more" data-more hidden>加载更多</button>
  `;

  const $ = (s) => mount.querySelector(s);
  const listEl = $('[data-list]');
  const form = $('[data-form]');
  const textEl = $('[data-text]');
  const hintEl = $('[data-hint]');
  const statusEl = $('[data-status]');
  const emptyEl = $('[data-empty]');
  const moreEl = $('[data-more]');

  let page = 1;
  let loading = false;
  let replyTo = null;

  const setStatus = (m, ok = true) => {
    statusEl.hidden = !m;
    statusEl.textContent = m || '';
    statusEl.classList.toggle('is-error', !ok);
  };

  const cancelReply = () => {
    replyTo = null;
    hintEl.textContent = '支持 Markdown';
  };

  const load = async (reset = false) => {
    if (loading) return;
    loading = true;
    if (reset) page = 1;
    try {
      const res = await callTwikoo('COMMENT_GET', {
        url: location.pathname,
        page,
        pageSize: 20,
        sortBy: 'created',
      });
      const data = res.data || [];
      const total = Number(res.count ?? data.length) || 0;
      if (reset) listEl.innerHTML = '';
      listEl.insertAdjacentHTML('beforeend', data.map(itemHTML).join(''));
      emptyEl.hidden = total > 0;
      const shown = listEl.querySelectorAll(':scope > .citem').length;
      moreEl.hidden = total === 0 || shown >= total;
      page += 1;
      if (countEl) countEl.textContent = total ? `· ${total}` : '';
    } catch {
      moreEl.hidden = true;
      setStatus('评论加载失败，请稍后刷新。', false);
    }
    loading = false;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const comment = textEl.value.trim();
    const nick = $('[data-nick]').value.trim();
    const mail = $('[data-mail]').value.trim();
    const link = $('[data-link]').value.trim();

    if (!comment) return setStatus('写点什么再发吧。', false);
    if (!nick) {
      $('[data-nick]').focus();
      return setStatus('留个昵称吧。', false);
    }

    setStatus('发送中…');
    try {
      const params = { url: location.pathname, nick, mail, link, comment, ua: navigator.userAgent };
      if (replyTo) {
        params.pid = replyTo.pid;
        params.rid = replyTo.rid;
      }
      const res = await callTwikoo('COMMENT_SUBMIT', params);
      const submitted = Boolean(res?.id || res?.data?.id || res?.code === 0);
      if (submitted) {
        textEl.value = '';
        cancelReply();
        setStatus('');
        load(true);
      } else {
        setStatus('发送失败，请稍后再试。', false);
      }
    } catch {
      setStatus('发送失败，请稍后再试。', false);
    }
  });

  listEl.addEventListener('click', async (e) => {
    const likeBtn = e.target.closest('[data-like]');
    const replyBtn = e.target.closest('[data-reply]');

    if (likeBtn) {
      const key = `twikoo-like-${likeBtn.dataset.like}`;
      try {
        if (localStorage.getItem(key)) return;
        await callTwikoo('COMMENT_LIKE', { id: likeBtn.dataset.like });
        const span = likeBtn.querySelector('span');
        span.textContent = (Number(span.textContent) || 0) + 1;
        likeBtn.classList.add('is-liked');
        localStorage.setItem(key, '1');
      } catch {
        /* 忽略 */
      }
    }

    if (replyBtn) {
      const item = replyBtn.closest('.citem');
      const top = replyBtn.closest('.clist > .citem') || item;
      replyTo = { pid: top.dataset.id, rid: item.dataset.id };
      hintEl.innerHTML = `正在回复 ${esc(replyBtn.dataset.nick)} <button type="button" class="cform__cancel" data-cancel>取消</button>`;
      form.classList.add('is-open');
      textEl.focus();
    }
  });

  hintEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-cancel]')) cancelReply();
  });

  moreEl.addEventListener('click', () => load(false));

  load(true);
})();
