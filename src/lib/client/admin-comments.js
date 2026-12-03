// 评论管理页：动态加载官方 Twikoo 前端，渲染带管理面板的评论区。
//
// 官方 twikoo.init() 渲染的 UI 内置管理入口（小齿轮），可以设置管理员
// 密码、删除/审核/封禁评论。文章页用的是自定义 UI（无管理面板），
// 所以管理功能集中在这个独立页面。
//
// envId 从 [data-twikoo-admin] 的 data-env-id 读取（由页面渲染注入），
// 未配置时页面不渲染该元素，本脚本直接返回。
(() => {
  const root = document.querySelector('[data-twikoo-admin]');
  if (!root) return;

  const envId = root.dataset.envId;
  if (!envId) return;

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
