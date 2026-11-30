// 原始 HTML 重解析。
//
// 背景：Markdown 里手写的 HTML（<details>、<br>、<kbd>…）经 remark-rehype
// 转换后是 {type:'raw'} 节点。rehype-sanitize 对 raw 节点的处理是整体丢弃
// （它不解析 HTML 字符串），标签白名单对这些内容形同虚设。
//
// 做法：消毒前把 raw 节点解析成结构化元素节点。之后消毒层的标签白名单、
// 属性白名单、协议白名单就能逐个检查它们——<script> 照旧被整树丢弃，
// on* 属性照旧被剥掉，只是合法的 HTML 不再被误杀。
//
// 解析用 hast-util-from-html（parse5 封装），fragment 模式：不包装出
// <html>/<body>，只解析片段本身。

import { fromHtml } from 'hast-util-from-html';

const expandRaw = (node) => {
  if (!node || !Array.isArray(node.children)) return;

  node.children = node.children.flatMap((child) => {
    expandRaw(child);
    return child.type === 'raw' ? (fromHtml(String(child.value ?? ''), { fragment: true }).children ?? []) : [child];
  });
};

export default function rehypeRawReparse() {
  return (tree) => {
    expandRaw(tree);
  };
}
