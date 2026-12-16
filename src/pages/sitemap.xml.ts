import { getCollection } from 'astro:content';
import {
  absoluteUrl,
  getPostPath,
  getPostUpdatedDate,
  sortPosts,
} from '../lib/posts';
import { getSeriesIndex } from '../lib/series';

const escapeXml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

const urlEntry = (path: string, lastmod?: Date) => `
  <url>
    <loc>${escapeXml(absoluteUrl(path))}</loc>
    ${lastmod ? `<lastmod>${lastmod.toISOString()}</lastmod>` : ''}
  </url>`;

export async function GET() {
  const posts = sortPosts(await getCollection('posts'));
  const series = getSeriesIndex(posts);

  // 固定页面。/admin/ 是管理后台，故意不列入。
  const staticPaths = ['/', '/search/', '/archive/', '/about/', '/works/', '/games/'];
  const paths = [
    ...staticPaths.map((path) => urlEntry(path)),
    ...posts.map((post) => urlEntry(getPostPath(post), getPostUpdatedDate(post))),
    ...series.map((entry) => urlEntry(`/series/${entry.slug}/`)),
  ];

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.join('')}
</urlset>`;

  return new Response(body.trim(), {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
    },
  });
}
