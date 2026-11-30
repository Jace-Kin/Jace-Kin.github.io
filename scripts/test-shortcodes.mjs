// Shortcode verification suite. Runs every shortcode form and every attack
// through Astro's REAL markdown pipeline (gfm + smartypants + shiki included),
// so it reflects what the site actually builds.
//
//   node scripts/test-shortcodes.mjs
//
// Exit code 1 if any case fails.

import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import rehypeSanitize from 'rehype-sanitize';
import remarkLegacyShortcodes from '../src/lib/remark-legacy-shortcodes.mjs';
import rehypeLegacyShortcodes from '../src/lib/rehype-legacy-shortcodes.mjs';
import rehypeImgAttrs from '../src/lib/rehype-img-attrs.mjs';
import sanitizeSchema from '../src/lib/sanitize-schema.mjs';

const processor = await createMarkdownProcessor({
  remarkPlugins: [remarkLegacyShortcodes],
  rehypePlugins: [rehypeLegacyShortcodes, rehypeImgAttrs, [rehypeSanitize, sanitizeSchema]],
});
const render = async (md) => (await processor.render(md)).code;

let failed = 0;
const check = async (label, md, mustHave, mustNotHave) => {
  let out;
  try {
    out = await render(md);
  } catch (error) {
    failed += 1;
    console.log(`  THREW!!  ${label}\n             ${error.message}`);
    return;
  }
  const missing = (mustHave ?? []).filter((s) => !out.includes(s));
  const leaked = (mustNotHave ?? []).filter((s) => out.includes(s));
  const ok = missing.length === 0 && leaked.length === 0;
  if (!ok) failed += 1;
  console.log(`  ${ok ? '  ok    ' : 'FAIL!! '} ${label}`);
  if (!ok) console.log(`           out: ${out.trim().replace(/\s+/g, ' ').slice(0, 220)}`);
  if (missing.length) console.log(`           missing: ${missing.join(' | ')}`);
  if (leaked.length) console.log(`           leaked : ${leaked.join(' | ')}`);
};

console.log('--- shortcodes must render as structured elements that survive sanitizing ---');
await check('button, https url', '{% cell 点我, https://a.com %}', ['<a class="legacy-button"', 'href="https://a.com/"', 'target="_blank"', 'rel="noopener noreferrer"', '>点我</a>'], ['{%']);
await check('button inline in a sentence', '前文 {% cell 点我, https://a.com %} 后文', ['前文', 'legacy-button', '后文'], ['{%']);
await check('button, relative url', '{% cell 归档, /archive/ %}', ['href="/archive/"'], ['{%']);
await check('button default label', '{% cell , https://a.com %}', ['>查看链接</a>'], ['{%']);
await check('link card', '{% link 标题, 描述文字, https://a.com %}', ['<a class="legacy-link-card"', '<span>标题</span>', '<small>描述文字</small>', 'href="https://a.com/"'], ['{%']);
await check('site card', '{% site 站点标题, url=https://a.com, description=站点的描述 %}', ['<a class="legacy-site-card"', '<strong>站点标题</strong>', '<small>站点的描述</small>', 'href="https://a.com/"'], ['{%']);
await check('site card with screenshot', '{% site 站点标题, url=https://a.com, description=描述, screenshot=https://a.com/s.png %}', ['legacy-site-card', '<img', 'src="https://a.com/s.png"'], ['{%']);
await check('inline image', 'a {% inlineimg https://a.com/i.png %} b', ['<img', 'legacy-inline-image', 'src="https://a.com/i.png"', '>a ', ' b<'], ['{%']);
await check('inline image with height', '{% inlineimg https://a.com/i.png height=120px %}', ['style="height: 120px; width: auto;"'], ['{%']);
await check('psw inline code', '密码是 {% psw abc123 %} 别外传', ['<code class="legacy-secret">abc123</code>', '密码是 ', ' 别外传'], ['{%']);
await check('folding on one line', '{% folding 标题 %}内容{% endfolding %}', ['<details', '<summary>标题</summary>', '内容</details>'], ['{%']);
await check('folding on its own lines (typical usage)', '{% folding 标题 %}\n\n这是折叠的内容\n\n{% endfolding %}', ['<details', '<summary>标题</summary>', '这是折叠的内容', '</details>'], ['{%']);
await check('two foldings in one doc', '{% folding A %}\n\n甲\n\n{% endfolding %}\n\n{% folding B %}\n\n乙\n\n{% endfolding %}', ['<summary>A</summary>', '甲', '<summary>B</summary>', '乙', '</details>'], ['{%']);
await check('folding default title', '{% folding %}\n\n内容\n\n{% endfolding %}', ['<summary>展开内容</summary>', '内容'], ['{%']);
await check('empty containers are dropped', '{% sitegroup %}{% btns %}text{% endbtns %}{% endsitegroup %}', ['text'], ['{%', 'sitegroup']);

console.log('--- shortcodes mixed with ordinary markdown must not break the markdown ---');
await check('bold + button in one paragraph', '**粗体** 和 {% cell 点我, https://a.com %} 还有 *斜体*', ['<strong>粗体</strong>', 'legacy-button', '<em>斜体</em>'], ['{%']);
await check('button + real markdown link', '[真链接](https://real.com) {% cell 点我, https://a.com %}', ['href="https://real.com"', 'legacy-button', 'href="https://a.com/"'], ['{%']);
await check('shortcode inside a list item', '- {% cell 点我, https://a.com %}', ['<li>', 'legacy-button'], ['{%']);
await check('shortcode inside a blockquote', '> {% cell 点我, https://a.com %}', ['<blockquote>', 'legacy-button'], ['{%']);
await check('folding with markdown inside', '{% folding 标题 %}\n\n- **甲**\n- 乙\n\n{% endfolding %}', ['<details', '<strong>甲</strong>', '<li>乙</li>', '</details>'], ['{%']);
await check('ordinary link still works', '[x](https://a.com/p?q=1)', ['<a href="https://a.com/p?q=1">x</a>']);
await check('autolink still works', '见 https://example.com/page', ['<a href="https://example.com/page">']);
await check('braces that are not a shortcode are untouched', 'a { b } c {% d %} e', ['a { b } c', 'e'], ['<a', '<div', '<details']);
await check('code span containing braces is untouched', '`{% cell x, https://a.com %}`', ['<code>{% cell x, https://a.com %}</code>'], ['legacy-button']);
await check('fenced code containing a shortcode is untouched', '```\n{% cell x, https://a.com %}\n```', ['{% cell x, https://a.com %}'], ['legacy-button']);

console.log('--- attacks through shortcodes must be neutralised ---');
await check('cell javascript:', '{% cell 点我, javascript:alert(1) %}', ['href="#"'], ['javascript:']);
await check('cell javascript: w/ tab', '{% cell 点我, java\tscript:alert(1) %}', ['href="#"'], ['script:alert']);
await check('cell data:', '{% cell 点我, data:text/html,<script>alert(1)</script> %}', ['href="#"'], ['data:', '<script']);
await check('cell protocol-relative', '{% cell 点我, //evil.example/x %}', ['href="#"'], ['//evil.example']);
await check('cell attribute break', '{% cell 点我, https://evil.example/"onmouseover="alert(1) %}', ['legacy-button'], ['onmouseover="']);
await check('link card javascript:', '{% link 标题, 描述, javascript:alert(1) %}', ['href="#"'], ['javascript:']);
await check('site card url javascript:', '{% site 站点, url=javascript:alert(1), description=d %}', ['href="#"'], ['javascript:']);
await check('site card screenshot javascript:', '{% site 站点, url=https://a.com, description=d, screenshot=javascript:alert(1) %}', ['href="https://a.com/"'], ['<img', 'javascript:']);
await check('inline image css injection', '{% inlineimg https://a.com/i.png height=1px;background:url(//evil.example/p) %}', ['src="https://a.com/i.png"'], ['background:url', 'evil.example']);
await check('inline image javascript:', '{% inlineimg javascript:alert(1) %}', [], ['<img', 'javascript:']);
await check('unknown shortcode is dropped', '{% script alert(1) %}', [], ['{%', 'alert(1)', '<script']);
await check('label containing html is escaped', '{% cell <img src=x onerror=alert(1)>, https://a.com %}', ['legacy-button', '&#x3C;img src=x onerror=alert(1)>'], ['<img src=x']);
await check('folding title containing html is escaped', '{% folding <img src=x onerror=alert(1)> %}\n\n内容\n\n{% endfolding %}', ['<summary>&#x3C;img src=x onerror=alert(1)></summary>', '内容'], ['<img src=x']);
await check('psw containing html is escaped', '{% psw <b>x</b> %}', ['<code', 'b'], ['<b>']);

console.log('--- edge cases ---');
await check('two buttons in one paragraph', '{% cell 甲, https://a.com %} 中 {% cell 乙, https://b.com %}', ['>甲</a>', '>乙</a>', 'href="https://a.com/"', 'href="https://b.com/"', '中'], ['{%']);
await check('button inside bold', '**{% cell 点我, https://a.com %}**', ['legacy-button', '<strong>'], ['{%']);
await check('url with query params keeps &', '{% cell 查询, https://a.com/p?a=1&b=2 %}', ['href="https://a.com/p?a=1&#x26;b=2"'], []);
await check('folding without close keeps text visible', '{% folding 标题 %}\n\n内容没闭合', ['标题', '内容没闭合'], ['{%']);
await check('close without open is dropped', '前文\n\n{% endfolding %}\n\n后文', ['前文', '后文'], ['{%']);
await check('empty shortcode produces nothing', '{% %}', [], ['{%']);
await check('shortcode split across bold boundary still rebuilt', '{% cell **标签**, https://a.com %}', ['legacy-button'], ['{%']);
await check('psw preserves spacing around it', '密码是 {% psw abc123 %} 别外传', ['密码是 ', ' 别外传'], []);
await check('heading with shortcode', '## 标题 {% cell 点我, https://a.com %}', ['<h2', 'legacy-button'], ['{%']);

console.log('');
console.log(failed ? `FAILURES: ${failed}` : 'ALL SHORTCODE CHECKS PASSED');
process.exit(failed ? 1 : 0);
