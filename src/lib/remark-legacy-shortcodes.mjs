// 短代码解析器 + remark 插件。
//
// 管线时序（@astrojs/markdown-remark 源码确认）：
//   remarkParse → remarkGfm（自动链接！）→ remarkSmartypants → 本插件 → … → rehype
//
// 自动链接会把短代码里的 URL 提前变成 <a> 节点，把 "{% cell 点我, https://a.com %}"
// 拆成三段。本插件在它之后运行：把散落的片段按原始顺序拼回完整短代码，解析成
// 结构化 hast 节点存进 vfile.data，正文位置只留一个 "\u0000SC{n}\u0000" 占位标记。
// rehype 阶段（rehype-legacy-shortcodes.mjs）再把标记换回真实节点。
//
// 为什么用占位标记而不是直接往树里塞节点：remark 阶段产出的是 mdast，混入
// hast 节点会被 remark-rehype 二次处理；标记是纯文本，能安全穿过整条管线。
// 为什么不输出 HTML 字符串：消毒层会剥掉所有 {type:'html'} 原始节点，只有
// 结构化节点的每个属性才能被逐个白名单检查。
//
// 参与重建的只有三种节点：文本、原始 HTML、自动链接（文本===地址的 <a>）。
// 行内代码、真链接、加粗等不参与——它们内部的短代码保持原样字面输出，
// 和"代码块不处理"是同一条原则。
//
// 可用的短代码：
//   {% cell 标签, https://地址 %}                          按钮
//   {% link 标签, 描述, https://地址 %}                    链接卡片
//   {% site 标题, url=https://地址, description=描述 %}    站点卡片
//   {% inlineimg https://地址 [height=120px] %}            行内图片
//   {% folding 标题 %} … {% endfolding %}                 折叠面板
//   {% psw 文本 %}                                        行内密码
//   {% sitegroup %}{% btns %}{% gallery %} 等             空容器，忽略

const splitArgs = (value = '') =>
  value
    .split(',')
    .map((item) => item.trim());
  // 注意：不 filter(Boolean)。{% cell , https://a.com %} 的第一个参数是空串，
  // 过滤会让 URL 错位到标签位（原版的 bug）。

const parseKeyValues = (args) =>
  args.reduce((acc, arg) => {
    const index = arg.indexOf('=');
    if (index === -1) return acc;
    acc[arg.slice(0, index).trim()] = arg.slice(index + 1).trim();
    return acc;
  }, {});

// 只放行 http/https 与站内相对地址，并返回解析器规范化后的 URL。
// 必须返回 parsed.toString() 而不是原始字符串：浏览器解析 href 时会忽略
// 制表符/换行，"java\tscript:" 会被当成 javascript: 执行；URL 解析器做了
// 同样的规范化，输出规范化结果才能和协议检查保持一致。
export const safeUrl = (value = '') => {
  // 含控制字符或空白的一律拒绝。HTML 实体（如 &colon;）也拒绝，
  // 但普通的 & 要放行，否则带多个查询参数的链接会被误伤。
  if (/[\u0000-\u0020\u007f]/.test(value) || /&(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);/.test(value)) {
    return '';
  }

  // 站内相对地址：只允许以单个 / 开头的路径，原样输出。
  // "//evil.example" 是协议相对地址，会指向别的站点，拒绝。
  if (value.startsWith('/')) {
    return value.startsWith('//') ? '' : value;
  }

  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
};

// 行内图片高度：只接受 "数字" 或 "数字+px/%"，其余一律忽略。
export const safeHeight = (value = '') => {
  const match =
    value.match(/height\s*=\s*([0-9]+(?:px|%)?)(?![^\s,])/i) ??
    value.match(/\s([0-9]+(?:px|%)?)\s*$/i);
  return match ? match[1] : '';
};

// ---------- 节点构造 ----------

const text = (value) => ({ type: 'text', value: String(value ?? '') });
const cleanText = (value, max = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

const element = (tagName, properties, children = []) => ({
  type: 'element',
  tagName,
  properties: properties ?? {},
  children,
});

// 链接类卡片的公共属性。href 已经是校验过的值。
const linkProps = (className, href) => ({
  className: [className],
  href: href || '#',
  target: '_blank',
  rel: ['noopener', 'noreferrer'],
});

// 折叠面板的边界标记。它们不是真实节点，是给 rehype 阶段的占位类型，
// 由它配对成 <details>。
export const FOLDING_OPEN = 'shortcode:folding-open';
export const FOLDING_CLOSE = 'shortcode:folding-close';

// 占位标记：remark 阶段放进正文，rehype 阶段换回真实节点。
// 用 \u0000（NUL）做边界，正常内容里不可能出现。
export const markerPattern = /\u0000SC(\d+)\u0000/g;
const markerText = (index) => `\u0000SC${index}\u0000`;

// 把 {% ... %} 里的内容解析成节点数组。
// 返回空数组表示"这个短代码不产生输出"。
export const shortcodeToNodes = (raw) => {
  const [command = '', ...restParts] = raw.trim().split(/\s+/);
  const rest = restParts.join(' ');
  const normalized = command.toLowerCase();

  // 空容器：原主题里是成对出现的布局标签，这里直接忽略
  if (['sitegroup', 'endsitegroup', 'btns', 'endbtns', 'gallery', 'endgallery'].includes(normalized)) {
    return [];
  }

  if (normalized === 'inlineimg' || normalized === 'inlineimage') {
    // 地址必须是 http(s) 开头的完整 URL
    const url = safeUrl(rest.match(/https?:\/\/[^\s,]+/)?.[0] ?? '');
    if (!url) return [];

    const height = safeHeight(rest);
    const properties = { className: ['legacy-inline-image'], src: url, alt: '' };
    if (height) properties.style = `height: ${height}; width: auto;`;

    return [element('img', properties)];
  }

  if (normalized === 'folding') {
    const args = splitArgs(rest);
    return [{ type: FOLDING_OPEN, summary: cleanText(args[1] ?? args[0]) || '展开内容' }];
  }

  if (normalized === 'endfolding') {
    return [{ type: FOLDING_CLOSE }];
  }

  if (normalized === 'psw') {
    return [element('code', { className: ['legacy-secret'] }, [text(cleanText(rest))])];
  }

  if (normalized === 'cell') {
    const [label = '', url = ''] = splitArgs(rest);
    return [element('a', linkProps('legacy-button', safeUrl(url)), [text(cleanText(label) || '查看链接')])];
  }

  if (normalized === 'link') {
    const [label = '', description = '', url = ''] = splitArgs(rest);
    return [
      element('a', linkProps('legacy-link-card', safeUrl(url)), [
        element('span', {}, [text(cleanText(label) || '查看链接')]),
        element('small', {}, [text(cleanText(description))]),
      ]),
    ];
  }

  if (normalized === 'site') {
    const args = splitArgs(rest);
    const title = cleanText(args[0]) || '查看链接';
    const values = parseKeyValues(args.slice(1));
    const screenshot = safeUrl(values.screenshot ?? values.avatar ?? '');

    const children = [];
    if (screenshot) children.push(element('img', { src: screenshot, alt: '', loading: 'lazy' }));
    children.push(
      element('span', {}, [
        element('strong', {}, [text(title)]),
        element('small', {}, [text(cleanText(values.description ?? ''))]),
      ]),
    );

    return [element('a', linkProps('legacy-site-card', safeUrl(values.url)), children)];
  }

  // 未知短代码：整个丢弃（原主题的行为）
  return [];
};

// ---------- remark 插件：重建被自动链接拆散的短代码 ----------

const shortcodePattern = /{%\s*([\s\S]*?)\s*%}/g;

// 一个节点为"重建视图"贡献的文本。返回 null = 不参与（也不出现在视图里）。
const contributionOf = (node) => {
  if (node.type === 'text' || node.type === 'html') return String(node.value ?? '');
  // 自动链接（GFM 把裸 URL 变成的 <a>）：文本和地址相同，用地址参与重建。
  // 不用文本是因为 smartypants 可能把链接文本里的引号变成弯引号，地址不会变。
  if (node.type === 'link') {
    const flat = (node.children ?? [])
      .map((child) => (child.type === 'text' ? String(child.value ?? '') : ''))
      .join('');
    return flat === String(node.url ?? '') ? String(node.url ?? '') : null;
  }
  // 行内代码、真链接、图片、加粗等：不参与，内部短代码保持字面。
  return null;
};

// 视图：所有参与节点的贡献文本拼成的字符串。
// map[k] = 第 k 个字符属于哪个孩子；childStart = 每个孩子的贡献在视图里的起点。
const buildView = (children) => {
  const map = [];
  const childStart = new Map();
  let view = '';
  children.forEach((child, index) => {
    const contribution = contributionOf(child);
    if (!contribution) return;
    childStart.set(index, view.length);
    view += contribution;
    for (let i = 0; i < contribution.length; i += 1) map.push(index);
  });
  return { view, map, childStart };
};

// 被匹配吃掉一部分之后，孩子的剩余部分。
// html 节点切成 text（半个标签没有意义，交给消毒层当文本处理更安全）；
// 自动链接切成纯文本（自动链接不会重跑，它是 remark-gfm 的事）。
const sliceContribution = (node, start, end) => {
  if (node.type === 'link') {
    return { type: 'text', value: String(node.url ?? '').slice(start, end) };
  }
  return { type: 'text', value: String(node.value ?? '').slice(start, end) };
};

const replaceFirst = (children, view, match, store) => {
  // 每个被匹配波及的孩子：记录它被吃掉的偏移区间
  const ranges = new Map();
  for (let k = match.index; k < match.index + match[0].length; k += 1) {
    const index = view.map[k];
    const offset = k - view.childStart.get(index);
    const range = ranges.get(index);
    if (range) {
      range.min = Math.min(range.min, offset);
      range.max = Math.max(range.max, offset + 1);
    } else {
      ranges.set(index, { min: offset, max: offset + 1 });
    }
  }

  store.push(shortcodeToNodes(match[1]));
  const marker = text(markerText(store.length - 1));

  const result = [];
  let placed = false;
  children.forEach((child, index) => {
    const range = ranges.get(index);
    if (!range) {
      result.push(child);
      return;
    }
    const contribution = contributionOf(child) ?? '';
    if (range.min > 0) result.push(sliceContribution(child, 0, range.min));
    if (!placed) {
      result.push(marker);
      placed = true;
    }
    if (range.max < contribution.length) result.push(sliceContribution(child, range.max, contribution.length));
  });
  return result;
};

// 反复"找第一个匹配 → 替换成标记"，直到没有完整短代码。
// 每次替换后标记插在被吃掉的位置中间，不会和两侧文本拼出新的 {% %}，
// 所以循环必然收敛；轮数上限只是防御性保险。
const extractFrom = (children, store) => {
  let current = children;
  for (let round = 0; round < 100; round += 1) {
    const view = buildView(current);
    if (!view.view.includes('{%') || !view.view.includes('%}')) break;
    shortcodePattern.lastIndex = 0;
    const match = shortcodePattern.exec(view.view);
    if (!match) break;
    current = replaceFirst(current, view, match, store);
  }
  return current;
};

// 行内上下文才做重建；代码块等块级节点不碰。
const INLINE_CONTEXTS = new Set(['paragraph', 'heading', 'tableCell', 'delete', 'strong', 'emphasis']);

const visitMdast = (node, store) => {
  if (!node || !Array.isArray(node.children)) return;
  if (INLINE_CONTEXTS.has(node.type)) {
    node.children = extractFrom(node.children, store);
  }
  // 不进 link：真链接内部的短代码保持字面（和行内代码同一原则）
  if (node.type !== 'link') {
    for (const child of node.children) visitMdast(child, store);
  }
};

export default function remarkLegacyShortcodes() {
  return (tree, file) => {
    file.data ??= {};
    file.data.__shortcodes = [];
    visitMdast(tree, file.data.__shortcodes);
  };
}
