// 内联脚本的哈希来源（仅供 astro.config.mjs 使用）。
//
// 布局用 Vite 的 ?raw 导入把同一批文件原样内联进 HTML；配置在 Node 里
// 用 fs 读同一批文件算 sha256。两边读的是同一份字节，所以脚本一改动，
// 哈希必然跟着变，不会出现“内容更新、哈希过期、脚本被浏览器拦截”。
//
// 注意：本模块只在配置文件里用。组件不能 import 它 —— 组件代码会被打进
// prerender chunk，届时 import.meta.url 指向产物目录，fs 读不到源码。

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (name) =>
  readFileSync(fileURLToPath(new URL(`./client/${name}`, import.meta.url)), 'utf8');

// 主题引导：走 head-inline 注入，Astro 自动登记哈希，不在这里重复计算。
export const themeBootstrapSource = read('theme-bootstrap.js');

// 以下脚本由布局原样内联在页面里，需要手工登记哈希。
export const inlineScriptSources = [
  read('reveal.js'),
  read('route-motion.js'),
  read('fit-line.js'),
  read('constellation.js'),
  read('magnetic.js'),
  read('cursor.js'),
  read('card-shelves.js'),
  read('works-reel.js'),
  read('image-mark.js'),
  read('clipboard.js'),
  read('page-controller.js'),
  read('gallery-viewer.js'),
  read('article-actions.js'),
  read('comments.js'),
  read('social-qr.js'),
  read('admin-comments.js'),
  read('sw-sweep.js'),
  read('search-hotkeys.js'),
  read('search-page.js'),
  read('archive-terms.js'),
];
