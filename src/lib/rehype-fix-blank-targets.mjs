// 外链安全修补（消毒之后运行）。
//
// 消毒层允许 <a target="_blank"> 通过，但不强制 rel。缺少 noopener 的
// target="_blank" 链接存在 reverse tabnabbing 风险：新打开的页面可以用
// window.opener 把原页面导航到钓鱼站点。短代码生成的卡片自带
// rel="noopener noreferrer"，但 Markdown 里的手写 HTML 不带。
//
// 这里统一补齐：所有 target="_blank" 的链接，rel 里没有 noopener 的
// 追加 "noopener noreferrer"（已有的值保留）。

const visit = (node, fn) => {
  if (!node) return;
  if (node.type === 'element') fn(node);
  if (Array.isArray(node.children)) for (const child of node.children) visit(child, fn);
};

export default function rehypeFixBlankTargets() {
  return (tree) => {
    visit(tree, (node) => {
      if (node.tagName !== 'a' || node.properties?.target !== '_blank') return;

      const existing = Array.isArray(node.properties.rel)
        ? node.properties.rel
        : String(node.properties?.rel ?? '').split(/\s+/).filter(Boolean);

      if (existing.includes('noopener')) return;

      node.properties.rel = [...existing, 'noopener', 'noreferrer'];
    });
  };
}
