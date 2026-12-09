// Markdown 内容的 HTML 消毒白名单。
//
// 目的：写进 .md 的原始 HTML 不再被原样输出。<script>、on* 事件属性、
// <iframe>/<object>/<embed>/<form>、style/script 标签、javascript: 链接
// 都不会进入最终页面。
//
// 设计原则：默认拒绝。只放行"本站现有内容确实依赖"的东西，且每个属性
// 的值都用枚举或正则限制。修改前请确认：新增的每一项都是"没有它页面就不正常"的。
//
// 本站实际依赖的三类 HTML（见 2026-11-30 的基线清点）：
//   1. Shiki 代码高亮：<pre class="astro-code github-dark" tabindex="0"
//      data-language="md"> 与 <span class="line" style="color:#…">
//   2. 短代码插件生成的卡片：<a class="legacy-button" target="_blank" rel="…">
//   3. 标题锚点/目录：<h2 id="…">、<h3 id="…">
//
// 值限制的写法（见 hast-util-sanitize 文档）：属性名后面跟允许的值或正则，
// 例如 ['className', 'line', 'token'] 或 ['className', /^legacy-/]。
// className 是数组时每个值单独校验。

import { defaultSchema } from 'rehype-sanitize';

// ---------- 允许的 class 名 ----------
// 注意两种属性形态都要覆盖（实测）：
//   - remark-rehype 生成的节点（li、ol、ul、a…）用驼峰 className，值是数组
//   - Shiki 生成的节点（pre、code、span）用小写 class，值是空格分隔的字符串
const CLASSES = [
  // Shiki 输出
  'astro-code', 'github-dark', 'github-light', 'line', 'token',
  // 短代码插件输出
  'legacy-button', 'legacy-link-card', 'legacy-site-card', 'legacy-inline-image',
  'legacy-folding', 'legacy-secret',
  // 图集文章（公众号导入）的图片卡片
  'gallery-img',
  // GFM 任务列表
  'task-list-item', 'contains-task-list',
];

// 小写 class 的值是 "a b" 这样的字符串；逐个名字校验，每个都要在白名单里
const classPattern = new RegExp(
  '^(?:' + CLASSES.map((c) => c.replace(/[-]/g, '\\-')).join('|') + ')(?:\\s+(?:' + CLASSES.map((c) => c.replace(/[-]/g, '\\-')).join('|') + '))*$',
);
const lowercaseClassRule = ['class', classPattern];
const camelClassRule = ['className', ...CLASSES];

// ---------- 允许的 style 声明 ----------
// Shiki 用行内 style 标记 token 颜色和代码块横向滚动。任意 CSS 声明可以做
// 资源外带（background:url）、定位欺骗和页面破坏，所以只认下面这几种
// 固定写法。整条 style 必须完全由一条或多条允许的声明组成。
const SAFE_DECLARATIONS = [
  'color:\\s*#[0-9a-fA-F]{3,8}',
  'background-color:\\s*#[0-9a-fA-F]{3,8}',
  'font-weight:\\s*(?:normal|bold|[1-9]00)',
  'font-style:\\s*(?:normal|italic)',
  'overflow-x:\\s*auto',
];

const styleRule = [
  'style',
  new RegExp(`^(?:\\s*(?:${SAFE_DECLARATIONS.join('|')})\\s*;?\\s*)+$`),
];

// 行内图片的高度样式：只认短代码插件生成的那一种固定写法
const imgStyleRule = ['style', /^(?:\s*height:\s*[0-9]+(?:px|%)\s*;\s*width:\s*auto\s*;?\s*)$/];

const aria = ['ariaDescribedBy', 'ariaLabel', 'ariaLabelledBy'];

// 标题 id：Astro 的 slug，允许中文、字母、数字、空格、下划线、连字符
const idRule = ['id', /^[\p{L}\p{N}\s_-]+$/u];

export default {
  // 祖先约束：表格相关标签必须在 table 里
  ancestors: defaultSchema.ancestors,

  // 标签白名单：只列本站内容会用的。script/style/iframe/object/embed/form/
  // input/button/textarea/select/meta/link/base/video/audio/source/picture
  // 一律不在其中。
  tagNames: [
    'a', 'b', 'blockquote', 'br', 'code', 'dd', 'del', 'details', 'div', 'dl',
    'dt', 'em', 'figure', 'figcaption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins',
    'kbd', 'li', 'ol', 'p', 'pre', 'q', 'rp', 'rt', 'ruby', 's', 'samp',
    'small', 'span', 'strike', 'strong', 'sub', 'summary', 'sup', 'table',
    'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'tt', 'ul', 'var',
  ],

  // 不在 tagNames 里的标签：整棵子树丢弃，不保留其文本。
  // （默认只对 script 这样做；这里扩大到所有未列出的标签）
  strip: [
    'script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button',
    'textarea', 'select', 'option', 'meta', 'link', 'base', 'applet',
    'video', 'audio', 'source', 'picture', 'canvas', 'svg', 'math', 'noscript',
    'template', 'frame', 'frameset', 'title', 'head', 'html', 'body',
  ],

  attributes: {
    // 所有标签通用的少量安全属性
    '*': ['abbr', 'align', 'colSpan', 'rowSpan', 'dir', 'lang'],
    a: [...aria, 'href', camelClassRule, lowercaseClassRule, ['target', '_blank'], ['rel', 'noopener', 'noreferrer', 'noopener noreferrer'], 'title'],
    blockquote: [],
    code: [camelClassRule, lowercaseClassRule, ['dataLanguage', /^[a-z0-9+-]{1,30}$/i], ['data-language', /^[a-z0-9+-]{1,30}$/i]],
    del: [],
    h1: [idRule], h2: [idRule], h3: [idRule], h4: [idRule], h5: [idRule], h6: [idRule],
    img: ['src', 'alt', 'title', ['width', /^[0-9]{1,5}$/], ['height', /^[0-9]{1,5}$/], imgStyleRule, camelClassRule, lowercaseClassRule, ['loading', 'lazy', 'eager'], ['referrerPolicy', 'no-referrer'], ['decoding', 'async', 'sync'], ['data-full', /^\/wechat\/[\p{L}\p{N}\-_./%]+$/u], ['dataFull', /^\/wechat\/[\p{L}\p{N}\-_./%]+$/u]],
    figure: [camelClassRule, lowercaseClassRule],
    figcaption: [],
    ins: [],
    li: [camelClassRule, lowercaseClassRule],
    ol: [camelClassRule, lowercaseClassRule, ['start', /^[0-9]+$/]],
    // Shiki 代码块：class（主题）、style（颜色+横向滚动）、tabindex（键盘可聚焦）、data-language
    pre: [camelClassRule, lowercaseClassRule, styleRule, ['tabIndex', '0'], ['tabindex', '0'], ['dataLanguage', /^[a-z0-9+-]{1,30}$/i], ['data-language', /^[a-z0-9+-]{1,30}$/i]],
    span: [camelClassRule, lowercaseClassRule, styleRule],
    details: [camelClassRule, lowercaseClassRule],
    summary: [...aria],
    td: ['colSpan', 'rowSpan', 'align'],
    th: ['colSpan', 'rowSpan', 'align', 'scope'],
    ul: [camelClassRule, lowercaseClassRule],
  },

  // protocols：href/src 只允许 http/https。javascript:、data:、vbscript:、file:
  // 都不在其中。站内相对链接（/path、#anchor）不受此限制，始终允许。
  protocols: {
    href: ['http', 'https'],
    src: ['http', 'https'],
    cite: ['http', 'https'],
  },

  required: {},

  // 防 DOM clobbering：内容里的 id/name 不能冒充页面已有元素。
  // 标题 id 经实测不会被加前缀（目录锚点依赖这一点）。
  clobber: ['ariaDescribedBy', 'ariaLabelledBy', 'id', 'name'],
  clobberPrefix: 'user-content-',
};
