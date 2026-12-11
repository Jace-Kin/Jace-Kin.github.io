import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const stringList = z.preprocess((value) => {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (Array.isArray(value)) {
    return value.map(String);
  }

  return [String(value)];
}, z.array(z.string()).optional());

const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),
  schema: z
    .object({
      title: z.string(),
      description: z.string().optional(),
      date: z.coerce.date().optional(),
      updated: z.coerce.date().optional(),
      cover: z.string().optional(),
      categories: stringList,
      tags: stringList,
      keywords: stringList,
      ai: stringList,
      sticky: z.coerce.number().optional(),
      // 系列：同主题、有阅读顺序的一组文章（见 src/data/series.json）
      series: z.string().optional(),
      series_order: z.coerce.number().optional(),
      main_color: z.string().optional(),
      author: z.string().optional(),
    })
    .passthrough(),
});

const notes = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/notes' }),
  schema: z
    .object({
      date: z.coerce.date(),
      title: z.string().optional(),
      mood: z.string().optional(),
      tags: stringList,
    })
    .passthrough(),
});

// 作品集。定位见 src/pages/works.astro 顶部注释：人工筛选的项目，
// 不要求开源。走内容集合而不是 JSON，是为了让详情页正文直接复用文章
// 那套 Markdown 管线（消毒、Shiki 高亮、图片属性、标题锚点、TOC），
// 不必在页面里重拼一遍插件链，也不会随文章管线升级而漂移。
//
// 卡片需要的字段（title/summary/status/year/tags/cover/links/highlights）
// 与详情页需要的字段（video/gallery）都在 frontmatter 里，一份数据两处用。
const works = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/works' }),
  schema: z
    .object({
      title: z.string(),
      summary: z.string(),
      status: z.string().optional(),
      year: z.union([z.string(), z.number()]).optional(),
      date: z.coerce.date().optional(),
      cover: z.string().optional(),
      tags: stringList,
      // 卡片上的要点列表
      highlights: stringList,
      // 外链按钮：[{ label, href, icon }]
      links: z
        .array(
          z.object({
            label: z.string(),
            href: z.string(),
            icon: z.string().optional(),
          }),
        )
        .optional(),
      // 封面是否叠加「知识图谱构建」动画。动画坐标绑定产业数据平台的
      // 封面（src/data/work-cover-graph.json），只对那张图开启；
      // 其他封面保持静态，避免无关的节点与连线画在画面上。
      cover_animated: z.boolean().optional(),
      // 详情页：演示视频地址（页面里只放行 http/https）
      video: z.string().optional(),
      // 详情页：图集，复用文章页的全屏查看
      gallery: z.array(z.string()).optional(),
      // 卡片排序权重，大的在前；不填按 year 倒序
      order: z.coerce.number().optional(),
      // 首页「精选」权重：填正数就会出现在首页 hero 右侧的精选区，
      // 数值越大越靠前（和文章的 sticky 同一套排序思路）。
      // 不填 = 不上首页，只在 /works 列表里。
      featured: z.coerce.number().optional(),
      draft: z.boolean().optional(),
    })
    .passthrough(),
});

export const collections = { posts, notes, works };
