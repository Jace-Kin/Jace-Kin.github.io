import { absoluteUrl } from '../lib/posts';

export function GET() {
  const body = [
    'User-agent: *',
    'Allow: /',
    // 管理后台是静态页，没有服务端鉴权，靠前端登录态 + Twikoo 接口校验。
    // 这条只是降低被搜索引擎收录的概率，不构成访问控制，也不应被当作
    // 安全边界依赖。
    'Disallow: /admin/',
    '',
    `Sitemap: ${absoluteUrl('/sitemap.xml')}`,
  ].join('\n');

  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
}
