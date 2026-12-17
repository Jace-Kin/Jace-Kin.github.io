// 作品排序：列表页与详情页共用，保证 prev/next 和 reel 的顺序一致。
//
// 先按 order（大的在前），再按 year 倒序，最后按日期倒序。
interface SortableWork {
  data: {
    order?: number;
    year?: string | number;
    date?: Date;
  };
}

export const sortWorks = <T extends SortableWork>(entries: T[]): T[] => {
  const yearOf = (entry: T) =>
    String(entry.data.year ?? entry.data.date?.getFullYear() ?? '其他');
  const timeOf = (entry: T) => entry.data.date?.getTime() ?? 0;

  return [...entries].sort((a, b) => {
    const orderDiff = (b.data.order ?? 0) - (a.data.order ?? 0);
    if (orderDiff !== 0) return orderDiff;
    const yearDiff =
      Number.parseInt(yearOf(b), 10) - Number.parseInt(yearOf(a), 10);
    if (!Number.isNaN(yearDiff) && yearDiff !== 0) return yearDiff;
    return timeOf(b) - timeOf(a);
  });
};
