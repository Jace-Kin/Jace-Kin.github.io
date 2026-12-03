#!/usr/bin/env node
// 从后台「发表记录」的 share_imageinfo 数据导入已删除的贴图文章。
//
// 背景：这些文章的分享页已显示「该内容已被发布者删除」，无法用
// wechat-export.mjs 抓取。但后台发表记录接口仍保留完整数据：
//   - multi_item[0].content / digest：正文纯文本
//   - share_imageinfo[]：图片清单，含 cdn_url / width / height
//     / format_info.thumbnail[format=0].file_size（原图大小）
//
// 注意 URL 尺寸参数：share_imageinfo 里的 cdn_url 常带 /640（压缩版），
// 把末尾的 /640 替换成 /0 才能拿到原图（实测 640→662KB，0→1969KB）。
//
// 用法：node scripts/wechat-import-backend.mjs <数据JSON文件>
// 数据 JSON 格式：[{ appmsgid, title, date, content, images:[{url,w,h}] }]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import tls from 'node:tls';
import https from 'node:https';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

// ---------- SSRF 防护（与其他脚本一致） ----------
const isPrivateIpv4 = (ip) => {
  const [a, b, c] = ip.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
};
const isPrivateIpv6 = (ip) => {
  const v6 = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (v6 === '::' || v6 === '::1') return true;
  if (v6.startsWith('fe80') || v6.startsWith('fc') || v6.startsWith('fd')) return true;
  return false;
};

const resolveDoh = async (hostname) => {
  for (const base of ['https://1.1.1.1/dns-query?name=', 'https://8.8.8.8/resolve?name=']) {
    try {
      const res = await fetch(base + encodeURIComponent(hostname) + '&type=A', {
        headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const ips = (data.Answer || []).filter((a) => a.type === 1).map((a) => a.data);
      if (ips.length) return ips;
    } catch { continue; }
  }
  return null;
};

const checkHost = async (hostname) => {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) {
    return '拒绝：本机/内部域名';
  }
  const ips = await resolveDoh(h);
  if (!ips) return '拒绝：无法解析';
  for (const addr of ips) {
    if (addr.includes(':')) { if (isPrivateIpv6(addr)) return `拒绝：私有 IPv6 ${addr}`; }
    else if (isPrivateIpv4(addr)) return `拒绝：内网 IP ${addr}`;
  }
  return null;
};

const download = (url, ip) => new Promise((resolve, reject) => {
  const u = new URL(url);
  const req = https.request({
    hostname: u.hostname, port: 443, path: u.pathname + u.search,
    headers: { host: u.host, 'user-agent': UA, referer: 'https://mp.weixin.qq.com/' },
    timeout: 60000,
  }, (res) => {
    if (res.statusCode < 200 || res.statusCode >= 300) { reject(new Error('HTTP ' + res.statusCode)); return; }
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve(Buffer.concat(chunks)));
  });
  req.on('error', reject);
  req.on('timeout', () => req.destroy(new Error('timeout')));
  req.createConnection = () => {
    const s = net.connect({ host: ip, port: 443, timeout: 60000 });
    return tls.connect({ socket: s, servername: u.hostname, rejectUnauthorized: true });
  };
  req.end();
});

// 把 /640 之类的压缩尺寸换成 /0 原图
const toOriginalUrl = (url) => url.replace(/\/(\d+|wx_fmt)(\?|$)/, '/0$2').replace(/\/640\?/, '/0?');

const slugify = (title) =>
  title.toLowerCase().replace(/[\s　]+/g, '-').replace(/[^\p{L}\p{N}-]+/gu, '')
    .replace(/-{2,}/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'post';

const dataFile = process.argv[2];
if (!dataFile) { console.error('usage: node scripts/wechat-import-backend.mjs <data.json>'); process.exit(2); }

const posts = JSON.parse(readFileSync(dataFile, 'utf8'));
const postsDir = join(ROOT, 'src', 'content', 'posts');
mkdirSync(postsDir, { recursive: true });

for (const post of posts) {
  const slug = `${post.date}-${slugify(post.title)}`;
  const imgDir = join(ROOT, 'public', 'wechat', slug);
  mkdirSync(imgDir, { recursive: true });

  console.log(`\n【${post.title}】${post.date}  ${post.images.length} 图`);

  const lines = [];
  for (const [i, img] of post.images.entries()) {
    const origUrl = toOriginalUrl(img.url).replace(/&amp;/g, '&');
    const why = await checkHost(new URL(origUrl).hostname);
    if (why) { console.log(`  [${i + 1}] 跳过：${why}`); continue; }

    const ips = await resolveDoh(new URL(origUrl).hostname);
    if (!ips) { console.log(`  [${i + 1}] 无法解析`); continue; }

    try {
      const buf = await download(origUrl, ips[0]);
      const ext = (origUrl.match(/wx_fmt=(\w+)/) || [])[1] || 'jpg';
      const file = `img-${i + 1}.${ext === 'jpeg' ? 'jpg' : ext}`;
      writeFileSync(join(imgDir, file), buf);
      console.log(`  [${i + 1}] ${Math.round(buf.length / 1024)}KB → ${file}`);
      lines.push(`![](/wechat/${slug}/${file})`);
    } catch (e) {
      console.log(`  [${i + 1}] 失败：${e.message}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  // 正文：段落 + 图片
  const body = (post.content || '').split(/\n+/).map((p) => p.trim()).filter(Boolean).join('\n\n');
  const desc = (post.content || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const front = [
    '---',
    `title: ${JSON.stringify(post.title)}`,
    `description: ${JSON.stringify(desc)}`,
    `date: "${post.date}"`,
    ...(lines.length ? [`cover: ${JSON.stringify(lines[0].match(/\(([^)]+)\)/)[1])}`] : []),
    `source: ${JSON.stringify(post.link || '')}`,
    'gallery: true',
    '---',
  ].join('\n');

  writeFileSync(join(postsDir, `${slug}.md`), `${front}\n\n${body}\n\n${lines.join('\n\n')}\n`, 'utf8');
  console.log(`  → 已写入 ${slug}.md`);
}
console.log('\n完成');
