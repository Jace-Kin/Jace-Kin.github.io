import { getCollection } from 'astro:content';
import {
  formatDate,
  getPostCategory,
  getPostExcerpt,
  getPostPath,
  getPostTags,
  sortPosts,
} from '../lib/posts';
import { getOpenSourceRepos, githubUser } from '../lib/github';

// 搜索索引 —— 覆盖三类内容：
//   1. 文章：标题/摘要/分类/标签/关键词 + **正文全文**
//   2. 作品：标题/摘要/标签/要点 + 正文
//   3. 开源项目：仓库名/描述/语言/topics（构建时从 GitHub 拉，带缓存回退）
//
// 正文为什么要全文索引：早先只索引标题与摘要，搜「知识图谱」「强基」
// 这类只在正文出现的词会全部落空，用户会以为站内没有相关内容。
//
// 体积权衡：43 篇正文约 106KB，去 Markdown 标记后约 90KB，加上作品与项目
// 单个 search.json 约 110KB（gzip 后约 30KB）。搜索页按需懒加载，
// 不影响其他页面首屏。

// Markdown → 纯文本。目标是「能被搜到」，不是可读摘要，所以：
//   - 去代码块围栏但保留代码内容（用户常搜函数名/命令）
//   - 图片只留 alt 文本；链接只留文字
//   - 去标题井号、强调符号、引用符号、列表符号、表格分隔线
//   - 去 HTML 注释与标签
export function toPlainText(markdown: string): string {
  let s = markdown;

  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/```[a-zA-Z0-9_+-]*\n?/g, ' ');
  s = s.replace(/~~~[a-zA-Z0-9_+-]*\n?/g, ' ');
  s = s.replace(/`([^`]+)`/g, '$1');
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, ' $1 ');
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, ' $1 ');
  s = s.replace(/^\s*\[[^\]]+\]:\s*\S+.*$/gm, ' ');
  s = s.replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, ' ');
  s = s.replace(/\|/g, ' ');
  s = s.replace(/^\s{0,3}#{1,6}\s+/gm, ' ');
  s = s.replace(/^\s{0,3}>\s?/gm, ' ');
  s = s.replace(/^\s{0,3}([-*+]|\d+\.)\s+/gm, ' ');
  s = s.replace(/(\*\*|__)(.*?)\1/g, '$2');
  s = s.replace(/(\*|_)(.*?)\1/g, '$2');
  s = s.replace(/~~(.*?)~~/g, '$1');
  s = s.replace(/<[^>\n]+>/g, ' ');
  s = s.replace(/^\s{0,3}([-*_])\s*(\1\s*){2,}$/gm, ' ');

  return s.replace(/\s+/g, ' ').trim();
}

export async function GET() {
  const posts = sortPosts(await getCollection('posts'));
  const works = await getCollection('works');
  const repos = await getOpenSourceRepos();

  const postItems = posts.map((post) => {
    const category = getPostCategory(post);
    const tags = getPostTags(post);
    const keywords = post.data.keywords ?? [];
    // Real excerpt only — the generic filler would both clutter result rows
    // and make every post match queries like "笔记".
    const description = getPostExcerpt(post) ?? '';
    const body = toPlainText(post.body ?? '');

    return {
      type: 'post' as const,
      title: post.data.title,
      description,
      url: getPostPath(post),
      date: post.data.date ? formatDate(post.data.date) : '',
      category: category ?? '',
      tags,
      text: [post.data.title, description, category, ...tags, ...keywords, body]
        .filter(Boolean)
        .join(' ')
        .toLowerCase(),
    };
  });

  const workItems = works
    .filter((entry) => !entry.data.draft)
    .map((entry) => {
      const tags = entry.data.tags ?? [];
      const highlights = entry.data.highlights ?? [];
      const body = toPlainText(entry.body ?? '');

      return {
        type: 'work' as const,
        title: entry.data.title,
        description: entry.data.summary ?? '',
        url: `/works/${entry.id}/`,
        date: entry.data.date ? formatDate(entry.data.date) : '',
        // 作品没有分类，用状态（内测中/已上线）占位，卡片同位置显示小字
        category: entry.data.status ?? '',
        tags,
        text: [entry.data.title, entry.data.summary, ...tags, ...highlights, body]
          .filter(Boolean)
          .join(' ')
          .toLowerCase(),
      };
    });

  const repoItems = repos
    .filter((repo) => !repo.fork)
    .map((repo) => {
      const tags = repo.topics?.length ? repo.topics : [repo.language ?? 'GitHub'];
      return {
        type: 'repo' as const,
        title: repo.name,
        description: repo.description ?? '',
        // 开源项目在站内没有详情页，直接外链仓库
        url: repo.html_url,
        date: '',
        category: repo.language ?? '',
        tags,
        text: [
          repo.name,
          repo.description ?? '',
          repo.language ?? '',
          ...tags,
          `${githubUser} 开源项目`,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase(),
      };
    });

  return new Response(JSON.stringify([...postItems, ...workItems, ...repoItems]), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}
