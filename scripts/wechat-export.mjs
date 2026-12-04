#!/usr/bin/env node
// 公众号文章 → 站点 Markdown 导入工具（一次性使用，不随站点发布）。
//
// 用法：
//   node scripts/wechat-export.mjs --urls <文件> --out <目录> [--dry-run]
//
// 干跑：抓取全部文章，打印「链接 / 标题 / 发表时间 / 摘要 / 图片数 / 字数」核对表，
//       不下载图片、不写文件。确认无误后去掉 --dry-run 正式导入。
//
// 安全（SSRF 防护）：
//   - 仅允许 http/https
//   - 域名经 DoH（1.1.1.1 / 8.8.8.8）解析，解析结果逐个校验，
//     拒绝 localhost、环回、私有、保留、组播地址
//   - 连接固定到解析出的公网 IP（本机 DNS 被 fake-ip 代理劫持，
//     系统 DNS 拿到的 198.18.x.x 无法用于校验），TLS 证书仍按域名校验
//   - 重定向手动跟随并逐跳重新校验
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import tls from 'node:tls';
import https from 'node:https';
import http from 'node:http';
import { fromHtml } from 'hast-util-from-html';
import { toHtml } from 'hast-util-to-html';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------- SSRF 防护

const isPrivateIpv4 = (ip) => {
  const [a, b, c, d] = ip.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && (b === 51 || b === 52)) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a === 240) return true;
  if (a >= 224) return true; // 组播 / 保留 / 广播
  if (a >= 251) return true;
  return false;
};

const isPrivateIpv6 = (ip) => {
  const v6 = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (v6 === '::' || v6 === '::1') return true;
  if (v6.startsWith('fe80') || v6.startsWith('fc') || v6.startsWith('fd')) return true;
  if (/^f[cd]/.test(v6)) return true;
  // IPv4-mapped（::ffff:127.0.0.1 / ::ffff:7f00:1）与 IPv4-compatible（::127.0.0.1）
  // 会绕过上面的前缀判断，但连接时会落到对应的 IPv4 地址。这里还原成
  // 点分格式再走一遍 IPv4 规则，否则 ::ffff:127.0.0.1 这类地址可直接
  // 访问 127.0.0.1 / 10.x / 192.168.x（实测旧实现返回 ALLOWED）。
  const mapped = v6.match(/^::(?:ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mapped) return isPrivateIpv4(mapped[1]);
  // 十六进制写法的 IPv4-mapped：::ffff:7f00:1
  const hexMapped = v6.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMapped) {
    const hi = parseInt(hexMapped[1], 16);
    const lo = parseInt(hexMapped[2], 16);
    const ipv4 = `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
    return isPrivateIpv4(ipv4);
  }
  return false;
};

// 通过 DoH 解析（本机系统 DNS 被劫持，直连不可信）
const resolveViaDoh = async (hostname) => {
  const servers = [
    'https://1.1.1.1/dns-query?name=',
    'https://8.8.8.8/resolve?name=',
  ];
  const enc = encodeURIComponent(hostname);
  for (const base of servers) {
    try {
      const res = await fetch(base + enc + '&type=A', {
        headers: { accept: 'application/dns-json' },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const answers = (data.Answer || []).filter((a) => a.type === 1 || a.type === 28);
      const ips = answers.map((a) => a.data).filter((ip) => !ip.includes(':'));
      if (ips.length) return ips;
      const v6 = answers.map((a) => a.data).filter((ip) => ip.includes(':'));
      if (v6.length) return v6;
    } catch {
      continue;
    }
  }
  return null;
};

// 校验域名：返回 null（通过）或拒绝原因
const checkHost = async (hostname) => {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) {
    return '拒绝：本机/内部域名';
  }
  let ips = await resolveViaDoh(h);
  if (!ips) {
    // DoH 不可用时退回系统 DNS（此时环境本身已可信）
    try {
      const { lookup } = await import('node:dns/promises');
      ips = [...(await lookup(h, { all: true })).map((r) => r.address)];
    } catch {
      return '拒绝：无法解析';
    }
  }
  for (const addr of ips) {
    if (addr.includes(':')) {
      if (isPrivateIpv6(addr)) return `拒绝：解析到私有 IPv6 ${addr}`;
    } else if (isPrivateIpv4(addr)) {
      return `拒绝：解析到内网 IP ${addr}`;
    }
  }
  return null;
};

// 把连接固定到已校验的公网 IP，TLS 证书仍按域名校验
const pinnedRequest = (url, { ip, headers = {}, timeoutMs = 45000 } = {}) => {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const isHttp = u.protocol === 'http:';
    const req = (isHttp ? http : https).request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || (isHttp ? 80 : 443),
        path: u.pathname + u.search,
        headers: { host: u.host, ...headers },
        timeout: timeoutMs,
      },
      (res) => resolve(res),
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.createConnection = () => {
      const port = u.port || (isHttp ? 80 : 443);
      if (isHttp) {
        return net.connect({ host: ip, port, timeout: timeoutMs });
      }
      const socket = net.connect({ host: ip, port, timeout: timeoutMs });
      return tls.connect({
        socket,
        servername: u.hostname,
        rejectUnauthorized: true,
      });
    };
    req.end();
  });
};

const MAX_HOPS = 10;

const fetchWithGuard = async (url, { headers = {}, timeoutMs = 45000 } = {}) => {
  let current = url;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    const u = new URL(current);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      throw new Error(`拒绝：协议 ${u.protocol}`);
    }
    const why = await checkHost(u.hostname);
    if (why) throw new Error(`${why}（${u.hostname}）`);
    const ips = await resolveViaDoh(u.hostname);
    if (!ips || ips.length === 0) throw new Error('无法解析域名');

    const res = await pinnedRequest(current, {
      ip: ips[0],
      headers,
      timeoutMs,
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.location;
      if (!loc) throw new Error('重定向缺少 Location');
      current = new URL(loc, current).toString();
      continue;
    }
    return res;
  }
  throw new Error('重定向次数超过上限');
};

const readBody = (res) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    res.on('error', reject);
  });

const readBuffer = (res) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve(Buffer.concat(chunks)));
    res.on('error', reject);
  });

// ---------------------------------------------------------------- HTML → Markdown

const INLINE_TAGS = new Set([
  'a', 'abbr', 'b', 'bdi', 'bdo', 'br', 'code', 'em', 'font', 'i', 'img', 'ins',
  'kbd', 'label', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub',
  'sup', 'tt', 'u', 'var',
]);

const BLOCK_TAGS = new Set([
  'p', 'div', 'section', 'main', 'article', 'header', 'footer', 'aside', 'center',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'table',
  'thead', 'tbody', 'tfoot', 'tr', 'pre', 'hr', 'details', 'figure', 'figcaption',
]);

// 公众号正文里出现、但博客不需要的节点：整棵子树丢弃
const DROP_TAGS = new Set([
  'script', 'style', 'svg', 'iframe', 'object', 'embed', 'video', 'audio',
  'source', 'track', 'canvas', 'noscript', 'template', 'form', 'input',
  'button', 'select', 'textarea', 'link', 'meta', 'base', 'mpvoice', 'mpvideo',
  'qqmusic', 'weapp', 'mpcommon',
]);

const decodeEntities = (s) =>
  String(s)
    .replace(/&#x([0-9a-fA-F]+);?/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');

// 解码 JS 单引号字符串里的转义（\x22、\n、\'、\\ 等）。
// 新版分享页的正文字段 content_noencode 用这套转义，与 HTML 实体无关。
const decodeJsString = (s) =>
  String(s)
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, ' ')
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, '\\');

const isHttp = (u) => /^https?:\/\//i.test(u);

// 在已解析树中按 id 查找节点（深度优先）
const findById = (nodes, id) => {
  for (const node of nodes ?? []) {
    if (node.type === 'element' && node.properties?.id === id) return node;
    if (node.type === 'element' && node.children) {
      const found = findById(node.children, id);
      if (found) return found;
    }
  }
  return null;
};

class Converter {
  constructor() {
    this.images = [];
    this.seen = new Map();
  }

  registerImage(node) {
    const src = node.properties?.dataSrc || node.properties?.src || '';
    if (!src) return '';
    if (this.seen.has(src)) return `![${node.properties?.alt || ''}](${src})`;
    const alt = node.properties?.alt || '';
    const index = this.images.push({ src, alt }) - 1;
    this.seen.set(src, index);
    return `![${alt}](${src})`;
  }

  inline(node) {
    if (!node) return '';
    if (node.type === 'text') return decodeEntities(node.value ?? '');
    if (node.type !== 'element') return '';
    const tag = node.tagName;
    if (DROP_TAGS.has(tag)) return '';
    if (tag === 'img') return this.registerImage(node);
    if (tag === 'br') return ' ';

    const inner = (node.children ?? []).map((c) => this.inline(c)).join('');

    switch (tag) {
      case 'strong':
      case 'b':
        return inner ? `**${inner}**` : '';
      case 'em':
      case 'i':
        return inner ? `*${inner}*` : '';
      case 'code':
        return inner ? `\`${inner}\`` : '';
      case 'a': {
        const href = node.properties?.href ?? '';
        if (inner && isHttp(href)) return `[${inner}](${href})`;
        return inner;
      }
      default:
        return inner;
    }
  }

  inlineChildren(node) {
    return (node.children ?? []).map((c) => this.inline(c)).join('');
  }

  blocks(node, ctx = { depth: 0 }) {
    if (!node) return '';
    if (node.type === 'text') {
      return decodeEntities(node.value ?? '').replace(/\s+/g, ' ').trim();
    }
    if (node.type !== 'element') return '';
    const tag = node.tagName;
    if (DROP_TAGS.has(tag)) return '';
    const cls = node.properties?.className;
    const classes = Array.isArray(cls) ? cls.join(' ') : String(cls ?? '');
    if (/rich_media_tool|js_main_msg|page_scroll|js_content_media/i.test(classes)) return '';

    const children = node.children ?? [];
    const hasBlockChild = children.some(
      (c) => c.type === 'element' && BLOCK_TAGS.has(c.tagName),
    );

    switch (tag) {
      case 'p':
        if (hasBlockChild) return this.blocksChildren(children, ctx) + '\n\n';
        const text = this.inlineChildren(node).trim();
        return text ? `${text}\n\n` : '';
      case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': {
        const text = this.inlineChildren(node).trim();
        return text ? `${'#'.repeat(Number(tag[1]))} ${text}\n\n` : '';
      }
      case 'hr':
        return '---\n\n';
      case 'blockquote': {
        const inner = this.blocksChildren(children, ctx).trimEnd();
        return inner ? inner.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n') + '\n\n' : '';
      }
      case 'ul':
      case 'ol':
        return this.list(node, tag, ctx);
      case 'table':
        return this.table(node);
      case 'pre': {
        const code = this.plainText(node).trim();
        return code ? `\`\`\`\n${code}\n\`\`\`\n\n` : '';
      }
      case 'li':
        return this.blocksChildren(children, ctx) + '\n\n';
      case 'details': {
        const summary = children.find((c) => c.type === 'element' && c.tagName === 'summary');
        const rest = children.filter((c) => c !== summary);
        const head = summary ? `**${this.inlineChildren(summary).trim()}**\n\n` : '';
        const body = this.blocks({ type: 'element', tagName: 'div', children: rest }, ctx);
        const out = head + body;
        return out.trim() ? out : '';
      }
      case 'img':
        return (this.registerImage(node) || '') + '\n\n';
      case 'br':
        return '\n\n';
      default:
        // section/div 等容器：子节点按块处理
        return this.blocksChildren(children, ctx);
    }
  }

  blocksChildren(children, ctx) {
    return (
      children
        .map((c) => this.blocks(c, ctx))
        .filter((s) => s && s.trim())
        .join('\n\n') + '\n\n'
    );
  }

  list(node, tag, ctx) {
    const items = (node.children ?? []).filter((c) => c.type === 'element' && c.tagName === 'li');
    const indent = '  '.repeat(ctx.depth);
    const lines = items.map((li, i) => {
      const marker = tag === 'ol' ? `${i + 1}. ` : '- ';
      const hasBlockChild = (li.children ?? []).some(
        (c) => c.type === 'element' && BLOCK_TAGS.has(c.tagName),
      );
      let content;
      if (hasBlockChild) {
        const inner = this.blocks(li, { depth: ctx.depth + 1 }).trimEnd();
        content = inner.replace(/\n/g, `\n${indent}  `);
      } else {
        content = this.inlineChildren(li).trim();
      }
      return `${indent}${marker}${content}`;
    });
    return lines.length ? lines.join('\n') + '\n\n' : '';
  }

  table(node) {
    const rows = (node.children ?? [])
      .filter((c) => c.type === 'element' && c.tagName === 'tr')
      .map((tr) =>
        (tr.children ?? [])
          .filter((c) => c.type === 'element' && (c.tagName === 'td' || c.tagName === 'th'))
          .map((c) => this.inlineChildren(c).replace(/\|/g, '\\|').trim()),
      );
    if (rows.length < 1) return '';
    const widths = rows.map((r) => r.length);
    const uniform = widths.every((w) => w === widths[0]);
    if (!uniform) {
      return rows.map((r) => r.join('  ')).join('\n\n') + '\n\n';
    }
    const head = rows[0];
    const sep = head.map(() => '---');
    const body = rows.slice(1);
    const fmt = (r) => `| ${r.join(' | ')} |`;
    return `${fmt(head)}\n| ${sep.join(' | ')} |\n${body.map(fmt).join('\n')}\n\n`;
  }

  plainText(node) {
    if (node.type === 'text') return decodeEntities(node.value ?? '');
    if (node.type !== 'element') return '';
    return (node.children ?? []).map((c) => this.plainText(c)).join('');
  }

  // 对已解析节点：js_content 是容器 div，处理它的子节点
  runFromNode(node) {
    const body = this.blocksChildren((node.children ?? []), { depth: 0 });
    return body.replace(/\n{3,}/g, '\n\n').trim();
  }

  run(html) {
    const tree = fromHtml(html, { fragment: true });
    const body = this.blocksChildren(tree.children ?? [], { depth: 0 });
    return body.replace(/\n{3,}/g, '\n\n').trim();
  }
}

// ---------------------------------------------------------------- 元数据提取

const pickVar = (html, names) => {
  for (const name of names) {
    const m = html.match(new RegExp(`var\\s+${name}\\s*=\\s*"([^"]*)"`));
    if (m && m[1]) return decodeEntities(m[1]);
  }
  return '';
};

const pickMeta = (html, attr) => {
  const m = html.match(new RegExp(`property="${attr}"\\s+content="([^"]*)"`));
  return m ? decodeEntities(m[1]) : '';
};

// 规范化 CDN 图片地址：
// - 还原 JS 字符串里的 \x26amp; / \x26 / &amp; 等转义
// - 统一协议为 https（部分字段是 http，浏览器在 https 页面会拦截）
// - 去掉首尾空白
const normalizeCdnUrl = (raw) => {
  if (!raw) return '';
  let u = String(raw)
    .replace(/\\x26amp;/g, '&')
    .replace(/\\x26/g, '&')
    .replace(/&amp;/g, '&')
    .trim();
  if (u.startsWith('http://')) u = 'https://' + u.slice(7);
  return u;
};

// ---------- 新版分享页结构（图集文章） ----------
// 正文不在 DOM 里（容器是脚本动态渲染），而是在页面内嵌的 JS 数据块中：
//   desc              文章摘要
//   content_noencode  正文纯文本（\x22 等转义，无 HTML）
//   create_time       '2026-07-09 18:14'（日期字符串，非时间戳）
//   picture_page_info_list  图集图片数组（正文图片的权威来源）
//
// 关键：不能直接用 /cdn_url:\s*'...'/ 全页正则抓图 —— 每张图片对象里
// 除主图外还有 watermark_info.cdn_url（水印素材图，多张且同构）、
// share_cover.cdn_url（分享封面）等。全页正则会把水印素材当成正文图，
// 造成「数量虚高 + 大量重复」（水印素材长得一样）。
// 正确做法：只解析 picture_page_info_list 数组里每个顶层对象的第一个
// cdn_url（主图），并排除 is_qr_code=1 的二维码图。

// 在文本中按括号配平提取以 startKey 引出的数组文本
const extractBalancedArray = (text, startKey) => {
  const kIdx = text.indexOf(startKey);
  if (kIdx < 0) return null;
  const arrStart = text.indexOf('[', kIdx);
  if (arrStart < 0) return null;

  let depth = 0;
  let inStr = false;
  let quote = '';
  for (let i = arrStart; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (c === '\\') { i++; continue; }
      if (c === quote) inStr = false;
      continue;
    }
    if (c === "'" || c === '"') { inStr = true; quote = c; continue; }
    if (c === '[') depth++;
    else if (c === ']') {
      depth--;
      if (depth === 0) return text.slice(arrStart, i + 1);
    }
  }
  return null;
};

// 从数组文本中切出顶层对象文本（以 `{` 深度 1 为界）
const splitTopLevelObjects = (arrText) => {
  const objects = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let quote = '';
  for (let i = 0; i < arrText.length; i++) {
    const c = arrText[i];
    if (inStr) {
      if (c === '\\') { i++; continue; }
      if (c === quote) inStr = false;
      continue;
    }
    if (c === "'" || c === '"') { inStr = true; quote = c; continue; }
    if (c === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0 && start > -1) {
        objects.push(arrText.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return objects;
};

const extractSharePageMeta = (html, url) => {
  const ct = html.match(/create_time:\s*'(\d{4}-\d{2}-\d{2}[^']*)'/);
  const content = html.match(/content_noencode:\s*'((?:[^'\\]|\\.)*)'/);
  const title = html.match(/title:\s*'((?:[^'\\]|\\.)*)'/g);
  const ogDesc = html.match(/property="og:description" content="([^"]*)"/);

  if (!ct || !content) return null;

  // 图集图片：只取 picture_page_info_list 每个顶层对象的主图 cdn_url
  const images = [];
  const arrText = extractBalancedArray(html, 'picture_page_info_list:');
  if (arrText) {
    const seen = new Set();
    for (const obj of splitTopLevelObjects(arrText)) {
      // 排除二维码图
      if (/is_qr_code:\s*'?1'?/.test(obj)) continue;
      // 顶层对象里第一个 cdn_url 即主图（watermark_info 在其内部，已嵌套）
      const mainUrl = obj.match(/cdn_url:\s*'([^']+)'/)?.[1];
      if (!mainUrl) continue;
      const clean = normalizeCdnUrl(mainUrl);
      if (!clean || seen.has(clean.split('?')[0])) continue;
      seen.add(clean.split('?')[0]);
      images.push(clean);
    }
  }

  // 摘要：优先 og:description（页面级元数据），其转义与正文一致
  //（\x26quot;、\x0a）；数据块里的 desc 字段在该结构里可能指向无关
  // 字面量，不采用。
  const descRaw = ogDesc?.[1];
  const desc = descRaw
    ? decodeJsString(decodeEntities(descRaw)).replace(/\s+/g, ' ').trim()
    : decodeJsString(content[1]).replace(/\s+/g, ' ').trim().slice(0, 120);

  // 标题：优先取 og:title，其次数据块里的 title（取第一个非空的）
  let titleText = pickMeta(html, 'og:title');
  if (!titleText && title) {
    for (const t of title) {
      const val = decodeJsString(t.slice(/title:\s*'/.test(t) ? t.indexOf("'") + 1 : 0, -1));
      if (val.trim() && !/^(action|js_)/.test(val)) {
        titleText = val.trim();
        break;
      }
    }
  }

  return {
    title: titleText || '(无标题)',
    nickname: '',
    author: '',
    desc,
    cover: images[0] ?? '',
    date: ct[1].slice(0, 10),
    url,
    contentText: decodeJsString(content[1]),
    images,
    isSharePage: true,
  };
};

const extractMeta = (html, url) => {
  const title = pickMeta(html, 'og:title') || pickVar(html, ['msg_title', 'title']);
  // 公众号名：新版结构里是 var title（var msg_title 是文章标题），
  // 旧版结构里也是 var title；var nickname 已废弃，保留作兜底。
  const nickname = pickVar(html, ['nickname']) || pickVar(html, ['title']);
  const author = pickMeta(html, 'og:article:author') || pickVar(html, ['msg_author', 'author']) || nickname;
  const desc = pickVar(html, ['msg_desc']) || pickMeta(html, 'og:description');
  const cover = pickMeta(html, 'og:image');
  const ts = pickVar(html, ['create_time', 'ct']) || '';
  let date = '';
  if (/^\d{10}$/.test(ts)) date = new Date(Number(ts) * 1000).toISOString().slice(0, 10);
  return { title: title.trim(), nickname, author, desc, cover, date, url };
};

const CAPTCHA_MARKERS = [
  '环境异常', 'wappoc_appmsgcaptcha', '该内容已被发布者删除', '此内容因违规无法查看',
  '参数错误', '该内容已被转移', '验证完成', '请在微信客户端打开',
];

// ---------------------------------------------------------------- 主流程

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};

const urlsFile = arg('--urls');
const outDir = arg('--out');
const dryRun = process.argv.includes('--dry-run');

if (!urlsFile || !outDir) {
  console.error('usage: node scripts/wechat-export.mjs --urls <文件> --out <目录> [--dry-run]');
  process.exit(2);
}

const rawUrls = readFileSync(urlsFile, 'utf8')
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter((s) => /^https?:\/\//.test(s));

if (rawUrls.length === 0) {
  console.error('链接文件里没有有效链接');
  process.exit(2);
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const rows = [];
const failures = [];

console.log(`共 ${rawUrls.length} 篇${dryRun ? '（干跑：只核对，不写文件）' : ''}\n`);

for (const [i, url] of rawUrls.entries()) {
  process.stdout.write(`[${i + 1}/${rawUrls.length}] ${url} … `);
  try {
    const res = await fetchWithGuard(url, {
      headers: { 'user-agent': UA, referer: 'https://mp.weixin.qq.com/', accept: 'text/html' },
    });
    const html = await readBody(res);
    if (CAPTCHA_MARKERS.some((m) => html.includes(m))) {
      throw new Error('命中验证码/失效页');
    }

    let meta = extractMeta(html, url);
    let markdown = '';
    let imagesList = [];
    let cover = meta.cover;
    let isSharePage = false;

    // 常规结构：正文在 DOM 的 id="js_content" 容器里
    const tree = fromHtml(html, { fragment: true });
    const contentNode = findById(tree.children ?? [], 'js_content');
    if (contentNode) {
      const converter = new Converter();
      markdown = converter.runFromNode(contentNode);
      imagesList = converter.images;
    } else {
      // 新版分享页结构（图集文章）：正文在页面内嵌 JS 数据块的
      // content_noencode 字段里，图片在 cdn_url 字段里
      const share = extractSharePageMeta(html, url);
      if (!share) throw new Error('未找到正文容器 js_content（也不支持此页面结构）');
      meta = { ...meta, ...share };
      // cdn_url 同一字段重复出现，按序去重
      imagesList = [...new Map(share.images.map((u) => [u, u])).values()].map((src) => ({
        src,
        alt: '',
      }));
      // 正文是纯文本，但末尾可能夹带话题标签的原始 HTML（wx_topic_link）。
      // 这些标签没有 href，渲染成不可点链接很丑：取出其中的文本，其余标签丢弃。
      const contentText = share.contentText
        .replace(/<a\s+class="wx_topic_link"[^>]*>([^<]*)<\/a>/g, '$1')
        .replace(/<[^>]+>/g, '');
      // 按段落切分，逐段输出；话题标签行（连续多个 #xxx）是平台元数据，
      // 且行首 # 会被 Markdown 解析成一级标题，直接丢弃。
      const textParts = contentText
        .split(/\n+/)
        .map((p) => p.replace(/\s+/g, ' ').trim())
        .filter((p) => p && !/^#[^\s#]+(?:\s+#[^\s#]+)*$/.test(p));
      markdown = textParts.join('\n\n');
      if (imagesList.length > 0) {
        markdown += '\n\n' + imagesList.map((img) => `![${img.alt || ''}](${img.src})`).join('\n\n');
      }
      cover = imagesList[0]?.src ?? cover;
      isSharePage = true;
    }

    const words = markdown.replace(/[#*>|\-\[\]()!]/g, '').length;
    rows.push({
      url,
      title: meta.title || '(无标题)',
      date: meta.date || '(无发表时间)',
      desc: (meta.desc || '').slice(0, 40),
      images: imagesList.length,
      words,
      markdown,
      cover,
      imagesList,
      meta,
      isSharePage,
    });
    console.log(
      `${rows[rows.length - 1].title.slice(0, 22)}｜${rows[rows.length - 1].date}｜${rows[rows.length - 1].images} 图｜${rows[rows.length - 1].words} 字`,
    );
  } catch (err) {
    failures.push({ url, error: err.message });
    console.log(`失败：${err.message}`);
  }
  await sleep(900);
}

console.log('\n========== 核对表 ==========');
console.log('| # | 发表时间 | 标题 | 图 | 字 | 链接 |');
console.log('|---|---------|------|---|----|------|');
rows.forEach((r, i) =>
  console.log(
    `| ${i + 1} | ${r.date || '—'} | ${r.title.replace(/\|/g, '／').slice(0, 30)} | ${r.images} | ${r.words} | ${r.url} |`,
  ),
);

if (failures.length) {
  console.log('\n========== 失败清单 ==========');
  for (const f of failures) console.log(`  ${f.url} → ${f.error}`);
}

if (dryRun) {
  // 输出账号名清单，供修正已写入文章的溯源块使用
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, 'wechat-nicknames.json'),
    JSON.stringify(
      rows.map((r) => ({ url: r.url, title: r.title, nickname: r.meta.nickname, date: r.date })),
      null,
      2,
    ),
    'utf8',
  );
  console.log(`\n干跑结束：成功 ${rows.length}，失败 ${failures.length}。去掉 --dry-run 正式导入。`);
  process.exit(failures.length ? 1 : 0);
}

// ------------------------------------------------- 正式导入：下载图片 + 写文章

const slugify = (title) =>
  title
    .toLowerCase()
    .replace(/[\s　]+/g, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'post';

const uniqueSlugs = new Set();
const reserveSlug = (base) => {
  let slug = base;
  let n = 2;
  while (uniqueSlugs.has(slug)) slug = `${base}-${n++}`;
  uniqueSlugs.add(slug);
  return slug;
};

const EXT_BY_TYPE = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/bmp': '.bmp',
};

const downloadImage = async (src) => {
  const u = new URL(src);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: `协议 ${u.protocol}` };
  const why = await checkHost(u.hostname);
  if (why) return { ok: false, error: why };
  const ips = await resolveViaDoh(u.hostname);
  if (!ips || !ips.length) return { ok: false, error: '无法解析' };

  const ext = (u.pathname.match(/\.(jpe?g|png|gif|webp|svg|bmp)$/i)?.[1]?.toLowerCase() &&
    `.${u.pathname.match(/\.(jpe?g|png|gif|webp|svg|bmp)$/i)[1].toLowerCase()}`) || '';
  try {
    const res = await pinnedRequest(src, {
      ip: ips[0],
      headers: { 'user-agent': UA, referer: 'https://mp.weixin.qq.com/' },
      timeoutMs: 60000,
    });
    if (res.status < 200 || res.status >= 300) return { ok: false, error: `HTTP ${res.status}` };
    const type = res.headers['content-type'] || '';
    const finalExt = ext || EXT_BY_TYPE[type] || '.jpg';
    const buffer = await readBuffer(res);
    return { ok: true, buffer, ext: finalExt };
  } catch (err) {
    return { ok: false, error: err.message };
  }
};

const withPool = async (items, size, worker) => {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (queue.length) {
      const item = queue.shift();
      await worker(item);
    }
  });
  await Promise.all(workers);
};

const postsDir = join(ROOT, 'src', 'content', 'posts');
mkdirSync(postsDir, { recursive: true });

const manifest = [];

for (const [i, row] of rows.entries()) {
  const slug = reserveSlug(row.date ? `${row.date}-${slugify(row.title)}` : `untitled-${i + 1}`);
  const imgDir = join(ROOT, 'public', 'wechat', slug);
  mkdirSync(imgDir, { recursive: true });

  const localMap = new Map();
  // 按图片在列表中的固定索引分配文件名。此前用 localMap.size 计数，
  // 6 个并发 worker 会读到相同 size，不同图片被算出同名文件
  //（img-2.jpg 与 img-2.png 互相覆盖），导致照片丢失、同一张重复。
  await withPool(
    row.imagesList.map((img, idx) => ({ src: img.src, alt: img.alt, index: idx })),
    6,
    async ({ src, index }) => {
      if (localMap.has(src)) return;
      const result = await downloadImage(src);
      if (result.ok) {
        const file = `img-${index + 1}${result.ext}`;
        writeFileSync(join(imgDir, file), result.buffer);
        localMap.set(src, `/wechat/${slug}/${file}`);
      } else {
        console.warn(`    图片下载失败（保留远程）：${src} → ${result.error}`);
        localMap.set(src, src);
      }
    },
  );

  let body = row.markdown;
  for (const [src, local] of localMap) {
    body = body.split(`](${src})`).join(`](${local})`);
  }

  // 公众号原文用 <h1> 做正文分节标题，转换后是 # 开头；博客文章页本身
  // 已有 h1（文章标题），正文 h1 会造成一页多 h1 且不进目录（TOC 只收
  // h2/h3）。把正文里的 h1 降级为 h2。
  body = body
    .split(/\r?\n/)
    .map((line) => (/^#(?!#) /.test(line) ? `## ${line.slice(2)}` : line))
    .join('\n');

  let cover = '';
  if (row.cover) {
    if (localMap.has(row.cover)) {
      cover = localMap.get(row.cover);
    } else {
      const result = await downloadImage(row.cover);
      if (result.ok) {
        const file = `cover${result.ext}`;
        writeFileSync(join(imgDir, file), result.buffer);
        cover = `/wechat/${slug}/${file}`;
      }
    }
  }

  const desc = row.meta.desc.trim() ||
    row.markdown.replace(/[#*>\-\[\]()!]/g, '').replace(/\s+/g, ' ').slice(0, 120);
  const descLine = desc.length > 140 ? `${desc.slice(0, 139)}…` : desc;

  // 图集文章（贴图文章，新版分享页结构）打 gallery 标记，页面脚本据此
  // 把图片收进封面位置的轮播容器展示。只标记图集文章：普通文章（常规
  // js_content 结构）即使带图也保持原单击灯箱。导出时统一标记，
  // 不再依赖单独的修正脚本（此前重新导入会冲掉手工加的标记）。
  const isGallery = row.isSharePage === true;

  const front = [
    `---`,
    `title: ${JSON.stringify(row.title)}`,
    `description: ${JSON.stringify(descLine)}`,
    `date: "${row.date}"`,
    ...(cover ? [`cover: ${JSON.stringify(cover)}`] : []),
    `source: ${JSON.stringify(row.url)}`,
    ...(row.meta.nickname ? [`author: ${JSON.stringify(row.meta.nickname)}`] : []),
    ...(isGallery ? [`gallery: true`] : []),
    `---`,
  ].join('\n');

  const file = join(postsDir, `${slug}.md`);
  // 不在正文末尾追加公众号溯源块：个人博客是这些文章的原始发布位置，
  // 页面上不显示转载说明。原文链接仅作为 frontmatter 的 source 字段留存。
  writeFileSync(file, `${front}\n\n${body}\n`, 'utf8');

  manifest.push({
    slug,
    title: row.title,
    date: row.date,
    url: row.url,
    images: row.imagesList.length,
    localImages: localMap.size,
    file,
  });
  console.log(`已写入 ${slug}.md（${row.imagesList.length} 图，本地 ${localMap.size}）`);
}

writeFileSync(join(outDir, 'wechat-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

console.log(`\n完成：${rows.length - failures.length} 篇已导入，失败 ${failures.length}。清单见 wechat-manifest.json`);
process.exit(failures.length ? 1 : 0);
