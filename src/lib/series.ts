// 系列（专栏）：同主题、有阅读顺序的一组文章。
//
// 为什么不复用 categories/tags：那两个是横切标签，随机生长、没有顺序；
// 系列是纵向的，读者应该从头读到尾。文章 frontmatter 写 series 和
// series_order，系列本身的标题/导语放在 src/data/series.json。
import seriesData from '../data/series.json';
import type { BlogPost } from './posts';
import { sortPostsByDate } from './posts';

export type SeriesMeta = {
  slug: string;
  title: string;
  description: string;
};

export type SeriesEntry = SeriesMeta & { posts: BlogPost[] };

const ALL = seriesData as SeriesMeta[];

export const getSeriesMeta = (slug?: string): SeriesMeta | undefined =>
  slug ? ALL.find((item) => item.slug === slug) : undefined;

/** 系列内按 series_order 排序（没写序号就退回日期），序号相同按日期。 */
export const getSeriesPosts = (posts: BlogPost[], slug: string): BlogPost[] =>
  posts
    .filter((post) => post.data.series === slug)
    .sort((a, b) => {
      const order = (a.data.series_order ?? 99) - (b.data.series_order ?? 99);
      if (order !== 0) return order;
      return (a.data.date?.getTime() ?? 0) - (b.data.date?.getTime() ?? 0);
    });

/** 所有有内容的系列，按系列内最新一篇文章倒序。 */
export const getSeriesIndex = (posts: BlogPost[]): SeriesEntry[] =>
  ALL.map((meta) => ({ ...meta, posts: getSeriesPosts(posts, meta.slug) }))
    .filter((entry) => entry.posts.length > 0)
    .sort((a, b) => {
      const latest = (entry: SeriesEntry) =>
        sortPostsByDate(entry.posts)[0]?.data.date?.getTime() ?? 0;
      return latest(b) - latest(a);
    });

/** 系列内的上一篇 / 下一篇（顺序来自 series_order，不是发布时间）。 */
export const getSeriesNeighbors = (posts: BlogPost[], post: BlogPost) => {
  const slug = post.data.series;
  if (!slug) return { prev: undefined, next: undefined };

  const ordered = getSeriesPosts(posts, slug);
  const index = ordered.findIndex((item) => item.id === post.id);
  return {
    prev: index > 0 ? ordered[index - 1] : undefined,
    next: index >= 0 && index < ordered.length - 1 ? ordered[index + 1] : undefined,
  };
};
