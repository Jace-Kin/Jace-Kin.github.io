// 生成首页大标题用的中文衬线子集（Noto Serif SC 700）。
//
// 衬线只用于首屏主标题这一处 —— 这是全站唯一的 display 层，其余全是系统
// 黑体。所以子集只需要 hero.title 里的字形，体积压到 4KB 以内。
// 如果以后要把衬线用到别的固定标题上，把那些文案加进 EXTRA_GLYPHS 再重跑。
//
// Google Fonts 的 text= 参数会返回仅含这些字形的 woff2，不需要引入
// fonttools / subset-font 之类的构建依赖。
//
// 产物 public/fonts/display-subset.woff2 已提交进仓库，构建不依赖网络。
// 改了 site.config.json 的 hero.title 后，手动跑一次：
//
//   npm run font
//
// 子集缺字时 CSS 会回落到 Songti SC / SimSun，不会出现豆腐块。

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// 标题以外的额外字形。留空即只收 hero.title。
const EXTRA_GLYPHS = '';
const SYMBOLS = '0123456789·—、。，！？：（）…';

const config = JSON.parse(
  await readFile(resolve(root, 'src/data/site.config.json'), 'utf8'),
);
const glyphs = [
  ...new Set([...config.hero.title, ...EXTRA_GLYPHS, ...SYMBOLS]),
].join('');

const cssUrl =
  'https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@700&display=swap&text=' +
  encodeURIComponent(glyphs);

// 带桌面 UA 才会返回 woff2；默认 UA 拿到的是 ttf，体积大 4 倍。
const css = await fetch(cssUrl, {
  headers: {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  },
}).then((response) => response.text());

const fontUrl = css.match(/url\((https:\/\/[^)]+)\)/)?.[1];
if (!fontUrl) {
  throw new Error(`Google Fonts 没有返回 woff2 地址：\n${css}`);
}

const buffer = Buffer.from(await fetch(fontUrl).then((r) => r.arrayBuffer()));
const outFile = resolve(root, 'public/fonts/display-subset.woff2');
await mkdir(dirname(outFile), { recursive: true });
await writeFile(outFile, buffer);

console.log(
  `display-subset.woff2  ${(buffer.length / 1024).toFixed(1)} KB  ${glyphs.length} 字形`,
);
