// Harden post-content images:
// - referrerpolicy="no-referrer" bypasses image-host hotlink protection (防盗链)
// - loading="lazy" / decoding="async" avoid eager-loading remote images and reduce jank
//
// 图集文章（frontmatter 带 gallery: true，如从公众号导入的贴图文章）：
// 给图片加 gallery-img 类。页面脚本据此把它们渲染成卡片，并提供
// 全屏轮播查看器（小红书式展示）。非图集文章不受影响。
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
