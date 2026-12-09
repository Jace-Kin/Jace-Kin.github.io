// 图片 → figure + figcaption。
//
// 为什么按 title 而不是 alt 触发：alt 是给读屏和 SEO 的替代文本，
// 公众号导入的图大多为空；title 在 Markdown 里是显式写出来的说明
// （![alt](src "说明")），拿它当图注是作者的明确意图，不会给 43 篇
// 存量文章凭空造出一堆图注。
//
// 只处理「段落里只有一张图」的情况：行内小图标、图集图片（gallery-img，
// 会被轮播脚本接管）都跳过，避免把行文结构打散。
const textIsBlank = (node) => node.type === 'text' && !node.value.trim();

const onlyImage = (children) => {
  const meaningful = (children ?? []).filter((child) => !textIsBlank(child));
  if (meaningful.length !== 1) {
    return null;
  }
  const [child] = meaningful;
  return child.type === 'element' && child.tagName === 'img' ? child : null;
};

const hasGalleryClass = (img) => {
  const cls = img.properties?.className;
  const list = Array.isArray(cls) ? cls : cls ? String(cls).split(/\s+/) : [];
  return list.includes('gallery-img');
};

export default function rehypeFigures() {
  return (tree) => {
    const walk = (node) => {
      if (!Array.isArray(node.children)) {
        return;
      }

      for (let i = 0; i < node.children.length; i += 1) {
        const child = node.children[i];

        if (child.type === 'element' && child.tagName === 'p') {
          const img = onlyImage(child.children);
          const caption = img?.properties?.title;

          if (img && caption && !hasGalleryClass(img)) {
            // title 已经变成图注，留在 img 上会多一个重复的浏览器提示
            delete img.properties.title;
            child.tagName = 'figure';
            child.children = [
              img,
              {
                type: 'element',
                tagName: 'figcaption',
                properties: {},
                children: [{ type: 'text', value: String(caption) }],
              },
            ];
            continue;
          }
        }

        walk(child);
      }
    };

    walk(tree);
  };
}
