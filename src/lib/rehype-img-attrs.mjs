// Harden post-content images:
// - referrerpolicy="no-referrer" bypasses image-host hotlink protection (防盗链)
// - loading="lazy" / decoding="async" avoid eager-loading remote images and reduce jank
//
// 图集文章（frontmatter 带 gallery: true，如从公众号导入的贴图文章）：
// 给图片加 gallery-img 类。页面脚本据此把它们渲染成卡片，并提供
// 全屏轮播（小红书式展示）。非图集文章不受影响。
//
// WebP 优化：公众号导入的原图是 PNG（单张可达 2.4MB），网页直接加载在
// 移动端很慢。scripts/make-webp.mjs 会为每张图生成同分辨率 WebP（约 1/7
// 体积），这里把 <img> 的 src 指向 WebP，原图地址存进 data-full 供
// 「点击查看原图」使用。
//
// 为什么不在这里用 fs 探测 WebP 是否存在：插件会被打包进
// dist/.prerender/chunks，import.meta.url 指向产物目录，existsSync
// 全部失效。所以改为读取 scripts/gen-webp-manifest.mjs 预先生成的
// 静态清单（src/data/webp-manifest.json）。
import webpManifest from '../data/webp-manifest.json' with { type: 'json' };
import imageSizes from '../data/image-sizes.json' with { type: 'json' };

const WEBP_SET = new Set(webpManifest);
// 真实宽高（构建期由 scripts/gen-webp-manifest.mjs 从文件头读出）。
// 写进 width/height 后，图片没下载完时浏览器也能按原比例占位。
const SIZES = imageSizes;

const visit = (node, fn) => {
  if (!node) {
    return;
  }

  if (node.type === 'element') {
    fn(node);
  }

  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      visit(child, fn);
    }
  }
};

export default function rehypeImgAttrs() {
  return (tree, file) => {
    // 图集标记只对正文图片生效；通过文件数据里的 frontmatter 判断，
    // 不依赖 class 白名单（frontmatter 不进入消毒器）。
    const isGallery =
      file?.data?.astro?.frontmatter?.gallery === true ||
      file?.data?.astro?.frontmatter?.gallery === 'true';

    visit(tree, (node) => {
      if (node.tagName !== 'img') {
        return;
      }

      node.properties = node.properties ?? {};
      node.properties.referrerPolicy = 'no-referrer';
      node.properties.loading ??= 'lazy';
      node.properties.decoding ??= 'async';

      // 有 WebP 副本就把它作为 src，原图存进 data-full
      const src = String(node.properties.src ?? '');
      if (src.startsWith('/wechat/') && /\.(png|jpe?g)$/i.test(src)) {
        const webpPath = src.replace(/\.(png|jpe?g)$/i, '.webp');
        if (WEBP_SET.has(webpPath)) {
          node.properties.dataFull = src;
          node.properties.src = webpPath;
        }
      }

      // 宽高：优先查改写后的 WebP，其次查原始路径。已有属性不覆盖
      // （作者手写过就尊重作者）。
      const finalSrc = String(node.properties.src ?? src);
      const size = SIZES[finalSrc] ?? SIZES[src];
      if (size) {
        node.properties.width ??= size[0];
        node.properties.height ??= size[1];
      }

      if (isGallery) {
        const classes = Array.isArray(node.properties.className)
          ? node.properties.className
          : node.properties.className
            ? String(node.properties.className).split(/\s+/).filter(Boolean)
            : [];
        if (!classes.includes('gallery-img')) {
          classes.push('gallery-img');
        }
        node.properties.className = classes;
      }
    });
  };
}
