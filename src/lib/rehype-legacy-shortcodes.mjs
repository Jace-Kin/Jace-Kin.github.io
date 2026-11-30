// 短代码：rehype 阶段。
//
// remark 阶段（remark-legacy-shortcodes.mjs）已经把短代码解析成结构化节点
// 存进 file.data.__shortcodes，正文里留了 "\u0000SC{n}\u0000" 占位标记。
// 本插件做三件事：
//   1. 把标记换成存储的节点（结构化 hast 节点，消毒层可以逐属性检查）
//   2. 把折叠面板的边界标记配对成 <details class="legacy-folding">
//   3. 兜底：把任何漏网的 \u0000 标记清成空文本，不让控制字符进页面
//
// 折叠面板的 open/close 各自在一个 <p> 里，中间隔着其他块级元素，
// 所以配对前先把"整段只有一个标记"的 <p> 拆开提升，让边界成为兄弟节点。

import { FOLDING_CLOSE, FOLDING_OPEN, markerPattern } from './remark-legacy-shortcodes.mjs';

const isMarker = (node) => node?.type === 'text' && node.value.includes('\u0000');

// 1. 标记 → 存储的节点
const expandMarkers = (node, store) => {
  if (!node || !Array.isArray(node.children)) return;

  for (const child of node.children) expandMarkers(child, store);

  if (node.children.some(isMarker)) {
    node.children = node.children.flatMap((child) => (isMarker(child) ? expandMarkerText(child.value, store) : [child]));
  }
};

// 一个文本节点里可能混有多个标记和普通文本："前文\u0000SC0\u0000中\u0000SC1\u0000后文"
const expandMarkerText = (value, store) => {
  const result = [];
  let lastIndex = 0;
  markerPattern.lastIndex = 0;
  let match;
  while ((match = markerPattern.exec(value)) !== null) {
    if (match.index > lastIndex) result.push({ type: 'text', value: value.slice(lastIndex, match.index) });
    const nodes = store[Number(match[1])];
    if (nodes?.length) result.push(...nodes);
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < value.length) result.push({ type: 'text', value: value.slice(lastIndex) });
  return result;
};

// 2. 折叠配对：同一父节点下，FOLDING_OPEN … FOLDING_CLOSE 之间的兄弟节点
//    包进 <details>。不支持嵌套。
//    未配对的标记必须原样保留（不能转文本/丢弃）：标记此时可能还包在 <p>
//    里，要等提升到上层之后才有机会配对。残留清理在全部配对结束后统一做。
const pairFoldings = (children) => {
  const result = [];
  let open = null;

  for (const child of children) {
    if (child?.type === FOLDING_OPEN) {
      // 又一个 open：把上一个未配对的连内容一起放回，再开始新的
      if (open) result.push({ type: FOLDING_OPEN, summary: open.summary }, ...open.body);
      open = { summary: child.summary, body: [] };
      continue;
    }
    if (child?.type === FOLDING_CLOSE) {
      if (!open) {
        result.push(child); // 多余的 close，留给清理阶段
        continue;
      }
      result.push({
        type: 'element',
        tagName: 'details',
        properties: { className: ['legacy-folding'] },
        children: [
          { type: 'element', tagName: 'summary', properties: {}, children: [{ type: 'text', value: open.summary }] },
          ...open.body,
        ],
      });
      open = null;
      continue;
    }
    if (open) open.body.push(child);
    else result.push(child);
  }
  if (open) result.push({ type: FOLDING_OPEN, summary: open.summary }, ...open.body);
  return result;
};

const isFoldingMarker = (node) => node && (node.type === FOLDING_OPEN || node.type === FOLDING_CLOSE);

// 递归处理：先深入子级（行内配对在段落里完成），再在本层提升与配对。
const processNode = (node) => {
  if (!node || !Array.isArray(node.children)) return;

  for (const child of node.children) processNode(child);

  // 提升：整段只有一个折叠标记、或配对后只剩一个 <details> 的 <p>，
  // 把它拆开提到父级（<details> 不该嵌在 <p> 里，浏览器会隐式断开段落）。
  node.children = node.children.flatMap((child) => {
    if (child.type === 'element' && child.tagName === 'p') {
      const meaningful = child.children.filter((c) => !(c.type === 'text' && c.value.trim() === ''));
      if (meaningful.length === 1 && (isFoldingMarker(meaningful[0]) || (meaningful[0].type === 'element' && meaningful[0].tagName === 'details'))) {
        return meaningful;
      }
    }
    return [child];
  });

  // 本层配对：覆盖同一段落内的 {% folding %}…{% endfolding %}
  if (node.children.some(isFoldingMarker)) {
    node.children = pairFoldings(node.children);
  }
};

// 3. 兜底：清掉任何残留的 \u0000 和没有配对成功的折叠标记。
//    落单的 open 把标题降级成普通文本（和原版行为一致，标题不消失）；
//    落单的 close 没有内容，直接丢弃。
const stripLeftovers = (node) => {
  if (!node || !Array.isArray(node.children)) return;

  node.children = node.children.flatMap((child) => {
    if (child?.type === FOLDING_OPEN) return [{ type: 'text', value: child.summary }];
    if (child?.type === FOLDING_CLOSE) return [];
    return [child];
  });

  for (const child of node.children) {
    if (child.type === 'text' && child.value.includes('\u0000')) {
      child.value = child.value.replaceAll('\u0000', '');
    }
    stripLeftovers(child);
  }
};

export default function rehypeLegacyShortcodes() {
  return (tree, file) => {
    const store = file?.data?.__shortcodes ?? [];
    expandMarkers(tree, store);
    processNode(tree);
    stripLeftovers(tree);
  };
}
