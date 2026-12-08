// 评论管理页：完全自建的界面（不再使用 Twikoo 官方 UI）。
//
// Twikoo 2.0.19 服务端的鉴权规则（读 @twikoojs/common 源码确认）：
//   login(config, 明文)          → ADMIN_PASS === md5(明文)
//   isAdmin(config, accessToken) → ADMIN_PASS === md5(accessToken)
//   setPassword                  → ADMIN_PASS = md5(传入值)
// 所以 accessToken 必须是**明文密码本身**。
//
// 管理接口（从 twikoo.min.js 反查得到）：
//   COMMENT_GET_FOR_ADMIN    { per, page, keyword, type }
//   COMMENT_SET_FOR_ADMIN    { id, set: { isSpam?, top? } }
//   COMMENT_DELETE_FOR_ADMIN { id }
(() => {
  const root = document.querySelector('[data-admin]');
  if (!root) return;

  const envId = root.dataset.envId;
  if (!envId) return;

  // token 就是明文密码本身（见文件头），所以只存 sessionStorage：关标签页
  // 即失效，避免任何同源 XSS 从 localStorage 长期拿到管理员凭据。
  // 也顺手清掉早期版本留在 localStorage 的旧值。
  const TOKEN_KEY = 'twikoo-access-token';
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* 忽略 */
  }

  // ---------- API ----------
  const call = async (body) => {
    const res = await fetch(envId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.json();
  };

  const api = (event, params = {}) =>
    call({ event, accessToken: getToken(), ...params });

  const getToken = () => {
    try {
      return sessionStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  };

  const setToken = (t) => {
    try {
      if (t) sessionStorage.setItem(TOKEN_KEY, t);
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* 忽略 */
    }
  };

  // ---------- 工具 ----------
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (m) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m],
    );

  const avatar = (md5) =>
    `https://cravatar.cn/avatar/${encodeURIComponent(md5 || '')}?d=mp&s=64`;

  const fmtTime = (ts) => {
    if (!ts) return '';
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  // 评论内容消毒：只保留常见排版标签
  // 注意：comments.js 里有一份完全相同的实现，改动时必须同步。
  const SAFE = new Set([
    'A', 'B', 'BLOCKQUOTE', 'BR', 'CODE', 'DEL', 'EM', 'I', 'IMG',
    'LI', 'OL', 'P', 'PRE', 'S', 'SPAN', 'STRONG', 'UL',
  ]);
  const safeUrl = (v, protocols) => {
    try {
      return protocols.includes(new URL(v, location.origin).protocol);
    } catch {
      return false;
    }
  };
  const sanitize = (html) => {
    const tpl = document.createElement('template');
    tpl.innerHTML = String(html ?? '');
    const walk = (node) => {
      for (const child of [...node.children]) {
        if (!SAFE.has(child.tagName)) {
          // 先清洗子树再解包。若直接 replaceWith，解包出来的子节点
          // 不会再被访问，其 on* 事件属性与 javascript: 链接会原样
          // 进入页面（实测 <div><img onerror=…> 解包后 onerror 保留）。
          walk(child);
          child.replaceWith(...child.childNodes);
          continue;
        }
        for (const attr of [...child.attributes]) {
          const n = attr.name;
          const isLink = child.tagName === 'A' && ['href', 'title'].includes(n);
          const isImg = child.tagName === 'IMG' && ['src', 'alt', 'title'].includes(n);
          const isCode = child.tagName === 'CODE' && n === 'class';
          if (
            n.startsWith('on') ||
            (!isLink && !isImg && !isCode) ||
            (n === 'href' && !safeUrl(attr.value, ['http:', 'https:', 'mailto:'])) ||
            (n === 'src' && !safeUrl(attr.value, ['http:', 'https:']))
          ) {
            child.removeAttribute(n);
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
    walk(tpl.content);
    return tpl.innerHTML;
  };

  // ---------- 状态 ----------
  let page = 1;
  let keyword = '';
  let type = '';
  let total = 0;
  let loading = false;

  // ---------- 渲染骨架 ----------
  root.innerHTML = `
    <section class="adm__card" data-auth>
      <div class="adm__head">
        <h2 class="adm__title">管理员</h2>
        <span class="adm__badge" data-badge hidden>已登录</span>
        <button class="adm__logout" type="button" data-logout hidden>退出登录</button>
      </div>

      <!-- 未登录：登录表单 -->
      <div data-pane="login">
        <p class="adm__hint">输入管理员密码后即可管理评论。</p>
        <div class="adm__row">
          <input class="adm__input" type="password" data-pwd placeholder="管理员密码" autocomplete="current-password" />
          <button class="adm__btn" type="button" data-login>登录</button>
        </div>
        <button class="adm__link" type="button" data-forgot>忘记密码？</button>
      </div>

      <!-- 登录后：改密码 -->
      <div data-pane="panel" hidden>
        <details class="adm__details">
          <summary>修改密码</summary>
          <div class="adm__row adm__row--mt">
            <input class="adm__input" type="password" data-new placeholder="新密码（至少 8 位）" autocomplete="new-password" />
            <input class="adm__input" type="password" data-confirm placeholder="确认新密码" autocomplete="new-password" />
            <button class="adm__btn" type="button" data-save>保存</button>
          </div>
        </details>
      </div>

      <!-- 忘记密码 -->
      <div data-pane="reset" hidden>
        <p class="adm__hint">
          用部署密钥重置。密钥在 Vercel 项目的环境变量
          <code>TWIKOO_RESET_KEY</code> 中配置。
        </p>
        <div class="adm__row">
          <input class="adm__input" type="password" data-reset-key placeholder="部署密钥" />
          <input class="adm__input" type="password" data-reset-new placeholder="新密码（至少 8 位）" autocomplete="new-password" />
          <button class="adm__btn" type="button" data-reset-go>重置</button>
        </div>
        <button class="adm__link" type="button" data-reset-back>返回登录</button>
      </div>

      <p class="adm__status" data-status hidden></p>
    </section>

    <section class="adm__card adm__card--list" data-list-card hidden>
      <div class="adm__head adm__head--list">
        <h2 class="adm__title">评论<span class="adm__count" data-count></span></h2>
      </div>

      <div class="adm__filters">
        <input class="adm__input adm__input--grow" type="search" data-keyword placeholder="搜索昵称、邮箱、网址、内容、IP、文章地址" />
        <select class="adm__select" data-type>
          <option value="">全部</option>
          <option value="VISIBLE">正常</option>
          <option value="HIDDEN">待审核</option>
          <option value="SPAM">垃圾</option>
          <option value="TOP">置顶</option>
          <option value="ADMIN">博主</option>
        </select>
        <button class="adm__btn" type="button" data-search>搜索</button>
      </div>

      <ol class="adm__list" data-items></ol>
      <p class="adm__empty" data-empty hidden>没有评论</p>

      <div class="adm__pager" data-pager hidden>
        <button class="adm__btn adm__btn--ghost" type="button" data-prev>上一页</button>
        <span class="adm__pager-info" data-page-info></span>
        <button class="adm__btn adm__btn--ghost" type="button" data-next>下一页</button>
      </div>
    </section>
  `;

  const $ = (s) => root.querySelector(s);
  const panes = {
    login: $('[data-pane="login"]'),
    panel: $('[data-pane="panel"]'),
    reset: $('[data-pane="reset"]'),
  };
  const badge = $('[data-badge]');
  const logoutBtn = $('[data-logout]');
  const listCard = $('[data-list-card]');
  const statusEl = $('[data-status]');

  const setStatus = (msg, ok = true) => {
    statusEl.hidden = !msg;
    statusEl.textContent = msg || '';
    statusEl.classList.toggle('is-error', !ok);
  };

  const showPane = (name) => {
    for (const [k, el] of Object.entries(panes)) el.hidden = k !== name;
    statusEl.hidden = true;
  };

  // ---------- 登录态 ----------
  const isAdmin = async () => {
    const token = getToken();
    if (!token) return false;
    try {
      const res = await call({ event: 'GET_CONFIG', accessToken: token });
      return res?.config?.IS_ADMIN === true;
    } catch {
      return false;
    }
  };

  const applyAuthState = (loggedIn) => {
    badge.hidden = !loggedIn;
    logoutBtn.hidden = !loggedIn;
    listCard.hidden = !loggedIn;
    showPane(loggedIn ? 'panel' : 'login');
    if (loggedIn) loadList(true);
  };

  // ---------- 评论列表 ----------
  const renderItem = (c) => `
    <li class="adm__item" data-id="${esc(c.id)}">
      <img class="adm__avatar" src="${avatar(c.mailMd5)}" alt="" loading="lazy" referrerpolicy="no-referrer" />
      <div class="adm__body">
        <div class="adm__meta">
          <span class="adm__nick">${esc(c.nick)}</span>
          ${c.master ? '<span class="adm__tag adm__tag--master">博主</span>' : ''}
          ${c.isSpam ? '<span class="adm__tag adm__tag--spam">垃圾</span>' : ''}
          ${c.top ? '<span class="adm__tag adm__tag--top">置顶</span>' : ''}
          <span class="adm__time">${fmtTime(c.created)}</span>
          ${c.ip ? `<span class="adm__ip">${esc(c.ip)}</span>` : ''}
        </div>
        <div class="adm__content">${sanitize(c.comment)}</div>
        <div class="adm__url">${esc(c.url || '')}</div>
        <div class="adm__ops">
          <button type="button" class="adm__op" data-op="spam">${c.isSpam ? '取消垃圾' : '标为垃圾'}</button>
          <button type="button" class="adm__op" data-op="top">${c.top ? '取消置顶' : '置顶'}</button>
          <button type="button" class="adm__op adm__op--danger" data-op="delete">删除</button>
        </div>
      </div>
    </li>
  `;

  const loadList = async (reset = false) => {
    if (loading) return;
    loading = true;
    if (reset) page = 1;
    const itemsEl = $('[data-items]');
    const emptyEl = $('[data-empty]');
    try {
      const res = await api('COMMENT_GET_FOR_ADMIN', {
        per: 20,
        page,
        keyword,
        type,
      });
      if (res.code && res.code !== 0) {
        setStatus(res.message || '加载失败', false);
        loading = false;
        return;
      }
      const data = res.data || [];
      total = Number(res.count ?? data.length) || 0;
      if (reset) itemsEl.innerHTML = '';
      itemsEl.insertAdjacentHTML('beforeend', data.map(renderItem).join(''));
      emptyEl.hidden = total > 0;
      $('[data-count]').textContent = total ? ` · ${total}` : '';
      const pageSize = 20;
      const pages = Math.max(1, Math.ceil(total / pageSize));
      const pager = $('[data-pager]');
      pager.hidden = pages <= 1;
      $('[data-page-info]').textContent = `${page} / ${pages}`;
      $('[data-prev]').disabled = page <= 1;
      $('[data-next]').disabled = page >= pages;
    } catch (e) {
      setStatus('加载失败：' + e.message, false);
    }
    loading = false;
  };

  // ---------- 事件 ----------
  $('[data-login]').addEventListener('click', async () => {
    const pwd = $('[data-pwd]').value;
    if (!pwd) return setStatus('请输入密码', false);
    setStatus('登录中…');
    try {
      const res = await call({ event: 'LOGIN', password: pwd });
      if (res.code === 0) {
        setToken(pwd); // token = 明文密码
        $('[data-pwd]').value = '';
        setStatus('');
        applyAuthState(true);
      } else {
        setStatus(res.message || '密码错误', false);
      }
    } catch (e) {
      setStatus('登录失败：' + e.message, false);
    }
  });

  $('[data-pwd]').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('[data-login]').click();
  });

  $('[data-logout]').addEventListener('click', () => {
    setToken('');
    applyAuthState(false);
    setStatus('已退出登录');
  });

  $('[data-forgot]').addEventListener('click', () => showPane('reset'));
  $('[data-reset-back]').addEventListener('click', () => showPane('login'));

  $('[data-save]').addEventListener('click', async () => {
    const next = $('[data-new]').value;
    const confirm = $('[data-confirm]').value;
    if (!next) return setStatus('请输入新密码', false);
    if (next.length < 8) return setStatus('新密码至少 8 位', false);
    if (next !== confirm) return setStatus('两次输入不一致', false);
    setStatus('保存中…');
    try {
      const res = await api('SET_PASSWORD', { password: next });
      if (res.code === 0) {
        setToken(next);
        $('[data-new]').value = '';
        $('[data-confirm]').value = '';
        setStatus('密码已更新');
      } else {
        setStatus(res.message || '修改失败', false);
      }
    } catch (e) {
      setStatus('修改失败：' + e.message, false);
    }
  });

  $('[data-reset-go]').addEventListener('click', async () => {
    const key = $('[data-reset-key]').value;
    const next = $('[data-reset-new]').value;
    if (!key) return setStatus('请输入部署密钥', false);
    if (next.length < 8) return setStatus('新密码至少 8 位', false);
    setStatus('重置中…');
    try {
      const res = await call({
        event: 'RESET_PASSWORD',
        resetKey: key,
        newPassword: next,
      });
      if (res.code === 0) {
        setToken(next);
        $('[data-reset-key]').value = '';
        $('[data-reset-new]').value = '';
        setStatus('密码已重置并自动登录');
        applyAuthState(true);
      } else {
        setStatus(res.message || '重置失败', false);
      }
    } catch (e) {
      setStatus('重置失败：' + e.message, false);
    }
  });

  $('[data-search]').addEventListener('click', () => {
    keyword = $('[data-keyword]').value.trim();
    type = $('[data-type]').value;
    $('[data-items]').innerHTML = '';
    loadList(true);
  });

  $('[data-keyword]').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('[data-search]').click();
  });

  $('[data-type]').addEventListener('change', () => {
    keyword = $('[data-keyword]').value.trim();
    type = $('[data-type]').value;
    $('[data-items]').innerHTML = '';
    loadList(true);
  });

  $('[data-prev]').addEventListener('click', () => {
    if (page > 1) {
      page -= 1;
      $('[data-items]').innerHTML = '';
      loadList(false);
    }
  });

  $('[data-next]').addEventListener('click', () => {
    page += 1;
    $('[data-items]').innerHTML = '';
    loadList(false);
  });

  // 评论操作：垃圾标记 / 置顶 / 删除
  $('[data-items]').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-op]');
    if (!btn) return;
    const li = btn.closest('.adm__item');
    const id = li?.dataset.id;
    if (!id) return;
    const op = btn.dataset.op;

    if (op === 'delete') {
      if (!confirm('确定删除这条评论？此操作不可撤销。')) return;
      btn.disabled = true;
      try {
        const res = await api('COMMENT_DELETE_FOR_ADMIN', { id });
        if (!res.code) {
          li.remove();
          total = Math.max(0, total - 1);
          $('[data-count]').textContent = total ? ` · ${total}` : '';
          if (!total) $('[data-empty]').hidden = false;
          setStatus('已删除');
        } else {
          setStatus(res.message || '删除失败', false);
          btn.disabled = false;
        }
      } catch (err) {
        setStatus('删除失败：' + err.message, false);
        btn.disabled = false;
      }
      return;
    }

    // spam / top 是切换
    const isSpamNow = btn.textContent.includes('取消垃圾');
    const isTopNow = btn.textContent.includes('取消置顶');
    const set = op === 'spam' ? { isSpam: !isSpamNow } : { top: !isTopNow };
    btn.disabled = true;
    try {
      const res = await api('COMMENT_SET_FOR_ADMIN', { id, set });
      if (!res.code) {
        setStatus('已更新');
        // 局部更新按钮文字与标签
        loadList(true);
      } else {
        setStatus(res.message || '操作失败', false);
      }
    } catch (err) {
      setStatus('操作失败：' + err.message, false);
    }
    btn.disabled = false;
  });

  // ---------- 初始化 ----------
  (async () => {
    if (await isAdmin()) {
      applyAuthState(true);
    } else {
      setToken('');
      applyAuthState(false);
    }
  })();
})();