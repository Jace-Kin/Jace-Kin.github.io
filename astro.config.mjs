import { createHash } from 'node:crypto';
import { unified } from '@astrojs/markdown-remark';
import { defineConfig } from 'astro/config';
import rehypeSanitize from 'rehype-sanitize';
import { loadEnv } from 'vite';
import {
  inlineScriptSources,
  themeBootstrapSource,
} from './src/lib/client-scripts.mjs';
import rehypeImgAttrs from './src/lib/rehype-img-attrs.mjs';
import rehypeFigures from './src/lib/rehype-figures.mjs';
import rehypeLegacyShortcodes from './src/lib/rehype-legacy-shortcodes.mjs';
import rehypeRawReparse from './src/lib/rehype-raw-reparse.mjs';
import rehypeFixBlankTargets from './src/lib/rehype-fix-blank-targets.mjs';
import remarkLegacyShortcodes from './src/lib/remark-legacy-shortcodes.mjs';
import sanitizeSchema from './src/lib/sanitize-schema.mjs';

// 读 .env 文件。Astro 加载 astro.config 时 Vite 还没注入 .env，此时
// process.env 里只有 shell / CI 传入的变量，本地 .env 的内容读不到。
// 不用这行的话，本地构建的 CSP 会漏掉 Twikoo 域名（评论区请求被浏览器
// 拦截），.env 里的 SITE_URL 覆盖也不会生效。
// 第三个参数传 '' 表示不按前缀过滤；process.env 的优先级仍高于 .env 文件，
// 所以 CI 由 workflow env 注入的值不会被本地文件覆盖。
const env = loadEnv(process.env.NODE_ENV, process.cwd(), '');

// 站点正式地址。默认是 GitHub Pages 的用户站点地址；
// 以后换成自己的域名时，只改这里（或在 .env 里设置 SITE_URL 覆盖）。
const SITE_URL = env.SITE_URL ?? 'https://jace-kin.github.io';

// 把主题引导脚本注入每个页面的 <head>。
//
// 为什么不用组件里的 <script>：这段代码必须在首帧绘制前同步执行，否则深色
// 模式会闪一帧白色。Astro 的打包脚本是 module（默认延迟执行），来不及。
//
// 为什么用 head-inline 而不是手写 <script is:inline>：head-inline 注入的
// 脚本由 Astro 自动计算哈希并写进 CSP（core/csp/common.js 的
// trackScriptHashes），注入位置也在 CSP <meta> 之后，真正受策略约束。
function themeBootstrap() {
  return {
    name: 'blog:theme-bootstrap',
    hooks: {
      'astro:config:setup': ({ injectScript }) => {
        injectScript('head-inline', themeBootstrapSource);
      },
    },
  };
}

// 其余内联脚本由布局原样输出到页面，这里给它们登记哈希。
// 哈希对源码字符串计算，与内联进 HTML 的字节完全一致。
const cspScriptHashes = inlineScriptSources.map(
  (source) => `sha256-${createHash('sha256').update(source, 'utf8').digest('base64')}`,
);

// 评论后端（Twikoo）地址。配置后需要放进 CSP 的 connect-src，
// 否则浏览器会拦截评论区对它的请求。
const TWIKOO_ENV_ID = env.PUBLIC_TWIKOO_ENV_ID ?? '';

export default defineConfig({
  site: SITE_URL,
  integrations: [themeBootstrap()],
  redirects: {
    '/projects': '/about',
  },
  // 预取：ClientRouter 让站内跳转走客户端路由，但如果不预取，点击后
  // 才开始请求下一页（实测 /works/ 的 TTFB 约 550ms，用户先白等半秒
  // 才看到转场）。hover 时预取 HTML，点击时直接换页。
  //
  // 用 hover 而不是 viewport：viewport 会在移动端首屏就把所有导航目标
  // 都请求一遍，流量代价大；hover 在触屏上退化为 pointerdown 前触发，
  // 成本可控。defaultStrategy 只对站内 link 生效，站外链接不受影响。
  prefetch: {
    prefetchAll: false,
    defaultStrategy: 'hover',
  },
  // 内容安全策略：限制页面能加载哪些来源的资源、能执行哪些脚本。
  // 以 <meta> 标签输出（GitHub Pages 不支持自定义响应头）。
  // - script-src：'self' + Astro 为每个内联脚本生成的哈希，不含 unsafe-inline
  // - style-src：'self' + unsafe-inline。Shiki 代码高亮与 Astro 的
  //   view-transition 样式都依赖行内 style；这些内容已由 Markdown 消毒层
  //   过滤，且 CSS 本身不能执行脚本。这是一个有意的权衡，不是无风险的。
  security: {
    csp: {
      algorithm: 'SHA-256',
      directives: [
        "default-src 'self'",
        "img-src 'self' https:",
        // 音乐播放器在浏览器中请求的 Meting 兼容 API（网易云歌单封面是 https 图片）；
        // 评论区请求 Twikoo 后端（envId 由 PUBLIC_TWIKOO_ENV_ID 提供）
        `connect-src 'self' https://meting.mikus.ink${TWIKOO_ENV_ID ? ` ${TWIKOO_ENV_ID}` : ''}`,
        "media-src 'self' https:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        // 作品页的 live cover 用 iframe 直接渲染作品页面。
        // 线上与站点同源（jace-kin.github.io）；本地预览是跨源，所以显式列出。
        "frame-src 'self' https://jace-kin.github.io",
      ],
      styleDirective: {
        resources: ["'self'", "'unsafe-inline'"],
      },
      scriptDirective: {
        hashes: cspScriptHashes,
      },
    },
  },
  markdown: {
    // 插件挂在 unified 处理器上（Astro 7 的新写法）。顶层的
    // markdown.remarkPlugins / rehypePlugins 已废弃，会被自动折叠进
    // unified()，这里显式写出来，避免弃用警告、也让管线一目了然。
    //
    // 顺序很重要：短代码先重建成结构化节点，原始 HTML 先重解析成结构化节点，
    // 图片属性补齐，消毒器逐属性检查所有输出，最后给 target="_blank" 补 noopener。
    processor: unified({
      remarkPlugins: [remarkLegacyShortcodes],
      rehypePlugins: [
        rehypeLegacyShortcodes,
        rehypeRawReparse,
        rehypeImgAttrs,
        rehypeFigures,
        [rehypeSanitize, sanitizeSchema],
        rehypeFixBlankTargets,
      ],
    }),
  },
});
