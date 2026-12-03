// 评论管理页的密码管理与登录。
//
// Twikoo 2.0.19 服务端的真实规则（读源码确认）：
//   login(config, 明文)        → config.ADMIN_PASS === md5(明文)
//   isAdmin(config, accessToken) → config.ADMIN_PASS === md5(accessToken)
//   setPassword → saveConfig({ ADMIN_PASS: md5(传入值) })
//
// 因此 accessToken 必须是**明文密码本身**。官方前端把 md5(明文) 当 token
// 存进 localStorage，导致登录后 isAdmin 仍为 false —— 这是官方 UI 在我们
// 这套后端上无法进入管理面板的根因。
//
// 本模块自己处理登录与改密码，token 存明文，兼容官方 UI 的键名
// （twikoo-access-token），但写入的是服务端期望的值。
(() => {
  const root = document.querySelector('[data-twikoo-admin]');
  if (!root) return;

  const envId = root.dataset.envId;
  if (!envId) return;

  const TOKEN_KEY = 'twikoo-access-token';

  const call = async (body) => {
    const res = await fetch(envId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.json();
  };

  const getToken = () => {
    try {
      return localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  };

  const setToken = (t) => {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* 忽略 */
    }
  };

  // ---------- 检查是否已登录 ----------
  const checkAdmin = async () => {
    const token = getToken();
    if (!token) return false;
    try {
      const cfg = await call({ event: 'GET_CONFIG', accessToken: token });
      return cfg?.config?.IS_ADMIN === true;
    } catch {
      return false;
    }
  };

  // ---------- UI ----------
  const panel = document.createElement('div');
  panel.className = 'pwd-panel';
  panel.innerHTML = `
    <div class="pwd-panel__head">
      <h2 class="pwd-panel__title">管理员</h2>
      <span class="pwd-panel__badge" data-pwd-badge hidden>已登录</span>
    </div>

    <div data-pwd-view="login">
      <p class="pwd-panel__hint">输入管理员密码登录，登录后可在此页直接修改密码。</p>
      <div class="pwd-panel__row">
        <input class="pwd-panel__input" type="password" data-pwd-old placeholder="管理员密码" autocomplete="current-password" />
        <button class="pwd-panel__btn" type="button" data-pwd-login>登录</button>
      </div>
      <button class="pwd-panel__link" type="button" data-pwd-forgot>忘记密码？</button>
    </div>

    <div data-pwd-view="change" hidden>
      <p class="pwd-panel__hint">修改管理员密码。</p>
      <div class="pwd-panel__row">
        <input class="pwd-panel__input" type="password" data-pwd-new placeholder="新密码" autocomplete="new-password" />
        <input class="pwd-panel__input" type="password" data-pwd-confirm placeholder="确认新密码" autocomplete="new-password" />
      </div>
      <div class="pwd-panel__actions">
        <button class="pwd-panel__btn" type="button" data-pwd-save>保存新密码</button>
        <button class="pwd-panel__btn pwd-panel__btn--ghost" type="button" data-pwd-logout>退出登录</button>
      </div>
    </div>

    <div data-pwd-view="reset" hidden>
      <p class="pwd-panel__hint">
        忘记密码时，用部署密钥重置。密钥在 Vercel 项目的环境变量
        <code>TWIKOO_RESET_KEY</code> 里配置。
      </p>
      <div class="pwd-panel__row">
        <input class="pwd-panel__input" type="password" data-reset-key placeholder="部署密钥" />
        <input class="pwd-panel__input" type="password" data-reset-new placeholder="新的管理员密码" autocomplete="new-password" />
      </div>
      <div class="pwd-panel__actions">
        <button class="pwd-panel__btn" type="button" data-reset-go>重置密码</button>
        <button class="pwd-panel__btn pwd-panel__btn--ghost" type="button" data-reset-back>返回登录</button>
      </div>
    </div>

    <p class="pwd-panel__status" data-pwd-status hidden></p>
  `;

  root.before(panel);

  const $ = (s) => panel.querySelector(s);
  const badge = $('[data-pwd-badge]');
  const statusEl = $('[data-pwd-status]');

  const views = {
    login: $('[data-pwd-view="login"]'),
    change: $('[data-pwd-view="change"]'),
    reset: $('[data-pwd-view="reset"]'),
  };

  const showView = (name) => {
    for (const [k, el] of Object.entries(views)) el.hidden = k !== name;
    statusEl.hidden = true;
  };

  const setStatus = (msg, ok = true) => {
    statusEl.hidden = !msg;
    statusEl.textContent = msg || '';
    statusEl.classList.toggle('is-error', !ok);
  };

  let adminPassword = ''; // 登录后持有明文，用于改密码时的 token

  const refresh = async () => {
    const isAdmin = await checkAdmin();
    badge.hidden = !isAdmin;
    if (isAdmin) {
      adminPassword = getToken();
      showView('change');
    } else {
      showView('login');
    }
  };

  // ---------- 登录 ----------
  $('[data-pwd-login]').addEventListener('click', async () => {
    const pwd = $('[data-pwd-old]').value;
    if (!pwd) return setStatus('请输入密码', false);
    setStatus('登录中…');
    try {
      const res = await call({ event: 'LOGIN', password: pwd });
      if (res.code === 0) {
        // token 必须是明文（服务端 isAdmin 用 md5(token) 比对）
        setToken(pwd);
        adminPassword = pwd;
        $('[data-pwd-old]').value = '';
        setStatus('登录成功');
        await refresh();
      } else {
        setStatus(res.message || '密码错误', false);
      }
    } catch (e) {
      setStatus('登录失败：' + e.message, false);
    }
  });

  // ---------- 改密码 ----------
  $('[data-pwd-save]').addEventListener('click', async () => {
    const next = $('[data-pwd-new]').value;
    const confirm = $('[data-pwd-confirm]').value;
    if (!next) return setStatus('请输入新密码', false);
    if (next !== confirm) return setStatus('两次输入不一致', false);

    setStatus('保存中…');
    try {
      const res = await call({
        event: 'SET_PASSWORD',
        password: next,
        accessToken: adminPassword,
      });
      if (res.code === 0) {
        setToken(next);
        adminPassword = next;
        $('[data-pwd-new]').value = '';
        $('[data-pwd-confirm]').value = '';
        setStatus('密码已更新');
      } else {
        setStatus(res.message || '修改失败', false);
      }
    } catch (e) {
      setStatus('修改失败：' + e.message, false);
    }
  });

  // ---------- 退出 ----------
  $('[data-pwd-logout]').addEventListener('click', async () => {
    setToken('');
    adminPassword = '';
    setStatus('已退出登录');
    await refresh();
  });

  // ---------- 忘记密码 ----------
  $('[data-pwd-forgot]').addEventListener('click', () => {
    showView('reset');
  });

  $('[data-reset-back]').addEventListener('click', () => {
    showView('login');
  });

  // 重置流程：本地无法验证密钥，交给云函数（需服务端支持）。
  // 若未部署重置接口，提示用户走手动方式。
  $('[data-reset-go]').addEventListener('click', async () => {
    const key = $('[data-reset-key]').value;
    const next = $('[data-reset-new]').value;
    if (!key) return setStatus('请输入部署密钥', false);
    if (!next) return setStatus('请输入新密码', false);

    setStatus('重置中…');
    try {
      // 走自定义重置事件（由 api/index.js 拦截处理），
      // 校验部署密钥 TWIKOO_RESET_KEY 后直接写数据库。
      const res = await call({
        event: 'RESET_PASSWORD',
        newPassword: next,
        resetKey: key,
      });
      if (res.code === 0) {
        setToken(next);
        adminPassword = next;
        $('[data-reset-key]').value = '';
        $('[data-reset-new]').value = '';
        setStatus('密码已重置并自动登录');
        await refresh();
      } else {
        setStatus(res.message || '重置失败', false);
      }
    } catch (e) {
      setStatus('重置失败：' + e.message, false);
    }
  });

  // ---------- 初始化 ----------
  refresh();

  // ---------- 加载官方 Twikoo（带 token） ----------
  const loadScript = (src) =>
    new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = resolve;
      s.onerror = () => reject(new Error('加载 ' + src + ' 失败'));
      document.head.append(s);
    });

  loadScript('/twikoo/twikoo.min.js')
    .then(() => {
      if (!window.twikoo?.init) throw new Error('Twikoo 未正确加载');
      root.innerHTML = '';
      window.twikoo.init({ envId, el: root, path: location.pathname });
    })
    .catch((err) => {
      root.innerHTML = '';
      const p = document.createElement('p');
      p.className = 'cbox__empty';
      p.textContent = '评论区加载失败：' + err.message;
      root.append(p);
    });
})();
