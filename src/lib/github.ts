// GitHub 开源项目数据 —— 构建时拉取，失败回退到本地缓存。
//
// 关于页和首页星云都要这份数据，抽到这里避免两处各写一份请求逻辑：
//   · about：渲染「开源项目」列表
//   · index：星云里为每个开源项目画一颗星
// 请求超时 5 秒，GitHub API 不可达时用 src/data/github-projects.json。
//
// 未认证请求的限额只有 60 次/小时，共享出口 IP（CI runner、公司网络）很容易
// 撞满，然后静默回退到缓存 —— 缓存旧了页面就会缺项目。CI 里注入了
// GITHUB_TOKEN，限额提到 5000 次/小时；本地没有 token 时以缓存为准。
// 注意：本模块只在构建期运行，不要 import 到客户端脚本，避免凭据进入产物。
//
// 刷新缓存（用户名取自 site.config.json 的 githubUser，需要已登录的 gh）：
//   gh api "users/<用户名>/repos?per_page=100&sort=pushed&type=source" \
//     --jq '[.[] | {name, description, html_url, stargazers_count, language, topics, fork}]' \
//     > src/data/github-projects.json
import cachedRepos from '../data/github-projects.json';
import siteConfig from '../data/site.config.json';

export interface GhRepo {
  name: string;
  description: string | null;
  html_url: string;
  stargazers_count: number;
  language: string | null;
  topics: string[];
  fork: boolean;
}

export const githubUser = String(siteConfig.githubUser ?? '').trim();

// GitHub 用户名只允许字母数字和连字符，且不能以连字符开头/结尾（最长 39）。
// 校验通不过就不发请求，直接用本地缓存，避免拼出畸形 URL。
const hasValidGithubUser = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(githubUser);

// 构建期凭据只从环境变量读；不要在这里写死任何 token。
const githubToken = String(process.env.GITHUB_TOKEN ?? '').trim();

function fallback(reason: string): GhRepo[] {
  // 回退必须留痕：否则缓存过期时页面会静默缺项目，很难发现。
  console.warn(
    `[github] 拉取失败（${reason}），回退到本地缓存（${cachedRepos.length} 个仓库）`,
  );
  return cachedRepos as GhRepo[];
}

export async function fetchGithubRepos(): Promise<GhRepo[]> {
  if (!hasValidGithubUser) return fallback('githubUser 无效');

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const headers: Record<string, string> = {
      'User-Agent': 'personal-blog/astro',
      Accept: 'application/vnd.github+json',
    };
    if (githubToken) headers.Authorization = `Bearer ${githubToken}`;
    const res = await fetch(
      `https://api.github.com/users/${encodeURIComponent(githubUser)}/repos?per_page=100&sort=pushed&type=source`,
      {
        headers,
        signal: controller.signal,
      },
    );
    clearTimeout(timer);
    if (!res.ok) return fallback(`HTTP ${res.status}`);
    const repos = (await res.json()) as GhRepo[];
    return repos.length ? repos : fallback('返回空列表');
  } catch (e) {
    return fallback(e instanceof Error ? e.message : '请求异常');
  }
}

// 关于页和星云用同一套口径：不含 fork，按 star 降序。
export async function getOpenSourceRepos(): Promise<GhRepo[]> {
  return (await fetchGithubRepos())
    .filter((repo) => !repo.fork)
    .sort((a, b) => b.stargazers_count - a.stargazers_count);
}
