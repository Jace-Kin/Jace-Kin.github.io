import { getCollection } from 'astro:content';
import {
  absoluteUrl,
  getPostDescription,
  getPostPath,
  site,
  sortPostsByDate,
} from '../lib/posts';
import { getSeriesIndex } from '../lib/series';

// llms.txt：给大模型和检索工具看的站点摘要。
// 约定见 https://llmstxt.org —— 纯文本、Markdown 结构、链接带说明。
export async function GET() {
  const posts = sortPostsByDate(await getCollection('posts'));
  const series = getSeriesIndex(posts);

  const lines = [
    `# ${site.name}`,
    '',
    `> ${site.description}`,
    '',
    `- 站点：${absoluteUrl('/')}`,
    `- 订阅：${absoluteUrl('/rss.xml')} · ${absoluteUrl('/feed.json')}`,
    `- 归档：${absoluteUrl('/archive/')}`,
    `- 关于：${absoluteUrl('/about/')}`,
    '',
  ];

  if (series.length > 0) {
    lines.push('## 系列', '');
    for (const entry of series) {
      lines.push(
        `- [${entry.title}](${absoluteUrl(`/series/${entry.slug}/`)})：${entry.description}（${entry.posts.length} 篇）`,
      );
    }
    lines.push('');
  }

  lines.push('## 文章', '');
  for (const post of posts) {
    const desc = getPostDescription(post);
    lines.push(`- [${post.data.title}](${absoluteUrl(getPostPath(post))})${desc ? `：${desc}` : ''}`);
  }
  lines.push('');

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
}
