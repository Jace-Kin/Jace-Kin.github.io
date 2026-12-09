// 封面图的 WebP 映射。
//
// 背景：scripts/make-webp.mjs 为 public/wechat 下的每张图生成了同分辨率
// WebP（约原图 1/7 体积），scripts/gen-webp-manifest.mjs 把结果写成
// src/data/webp-manifest.json。
//
// 但 rehype-img-attrs 只能改 Markdown 正文里的 <img>，改不到 Astro 组件里
// 手写的那些 —— 封面图就是这么漏掉的：frontmatter 的 cover 是 .png 原图
// 路径，直接塞进 <img src>，导致首页卡片渲染尺寸只有 82×40px 却下载了
// 1242×1656 的 2.4MB 原图。实测首页一次加载 3.2MB 图片，全站 41 篇
// 封面原图合计 8.1MB，而 WebP 版本合计只有 2.8MB。
//
// 这里提供两个函数，和正文图片的策略保持一致（WebP 用于显示，原图供
// 查看大图）：
//   coverSrc(cover)  列表卡片用，有 WebP 就返回 WebP 路径
//   coverFull(cover) 详情页大图用，始终返回原图
//
// 之所以按「清单」判断而不是 existsSync：这些页面会被打进 prerender
// chunk，运行时 import.meta.url 指向产物目录，fs 探测 public/ 会失败
// （和 rehype-img-attrs 里踩过的坑一样）。
import webpManifest from '../data/webp-manifest.json' with { type: 'json' };
import imageSizes from '../data/image-sizes.json' with { type: 'json' };

const WEBP_SET = new Set(webpManifest);
const SIZE_MAP = imageSizes as Record<string, [number, number]>;

const toWebp = (path) => path.replace(/\.(png|jpe?g)$/i, '.webp');

/** 列表/卡片用的显示地址：有 WebP 副本就用它，否则原样返回。 */
export function coverSrc(cover?: string | null): string | undefined {
  if (!cover) return undefined;
  if (!/\.(png|jpe?g)$/i.test(cover)) return cover;
  const webp = toWebp(cover);
  return WEBP_SET.has(webp) ? webp : cover;
}

/** 详情页大图用的原图地址：始终返回未压缩的原始路径。 */
export function coverFull(cover?: string | null): string | undefined {
  return cover ?? undefined;
}

/** 是否有可用的 WebP 副本（模板里判断要不要加尺寸提示等）。 */
export function hasWebp(cover?: string | null): boolean {
  if (!cover) return false;
  return /\.(png|jpe?g)$/i.test(cover) && WEBP_SET.has(toWebp(cover));
}

/** 原图长宽（构建期从 WebP 文件头读到的真实值）。
 *  原图与 WebP 同分辨率，查不到时返回 null，由调用方决定是否省略属性。 */
export function imageSize(path?: string | null): [number, number] | null {
  if (!path) return null;
  return SIZE_MAP[path] ?? SIZE_MAP[toWebp(path)] ?? null;
}

/** 详情页封面用的 width/height 属性：有真实尺寸就写，保持原图比例。 */
export const coverAttrs = (cover?: string | null) => {
  const size = imageSize(cover);
  return size ? { width: size[0], height: size[1] } : {};
};
