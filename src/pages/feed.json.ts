import { getCollection } from 'astro:content';
import {
  absoluteUrl,
  getPostDescription,
  getPostUpdatedDate,
  getPostUrl,
  getPostCover,
  site,
  sortPosts,
  sortPostsByDate,
} from '../lib/posts';

// JSON Feed 1.1：给阅读器和工具用的结构化订阅。
// RSS 面向传统阅读器，JSON Feed 更适合脚本/AI 客户端解析。
export async function GET() {
  const posts = sortPostsByDate(sortPosts(await getCollection('posts')));

  const feed = {
    version: 'https://jsonfeed.org/version/1.1',
    title: site.name,
    home_page_url: absoluteUrl('/'),
    feed_url: absoluteUrl('/feed.json'),
    description: site.description,
    language: 'zh-CN',
    authors: [{ name: site.author, url: absoluteUrl('/about/') }],
    items: posts.map((post) => {
      const date = getPostUpdatedDate(post);
      const cover = getPostCover(post);
      return {
        id: getPostUrl(post),
        url: getPostUrl(post),
        title: post.data.title,
        summary: getPostDescription(post),
        date_published: post.data.date?.toISOString(),
        date_modified: date?.toISOString(),
        ...(cover ? { image: absoluteUrl(cover) } : {}),
        ...(post.data.tags?.length ? { tags: post.data.tags } : {}),
      };
    }),
  };

  return new Response(JSON.stringify(feed, null, 2), {
    headers: {
      'Content-Type': 'application/feed+json; charset=utf-8',
    },
  });
}
