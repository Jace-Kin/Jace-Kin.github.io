import { defineConfig } from 'astro/config';
import rehypeImgAttrs from './src/lib/rehype-img-attrs.mjs';
import rehypeLegacyShortcodes from './src/lib/rehype-legacy-shortcodes.mjs';
import remarkLegacyShortcodes from './src/lib/remark-legacy-shortcodes.mjs';

// 站点正式地址。默认是 GitHub Pages 的用户站点地址；
// 以后换成自己的域名时，只改这里（或在 .env 里设置 SITE_URL 覆盖）。
const SITE_URL = process.env.SITE_URL ?? 'https://archjasonchenz-design.github.io';

export default defineConfig({
  site: SITE_URL,
  redirects: {
    '/projects': '/about',
  },
  markdown: {
    remarkPlugins: [remarkLegacyShortcodes],
    rehypePlugins: [rehypeLegacyShortcodes, rehypeImgAttrs],
  },
});
