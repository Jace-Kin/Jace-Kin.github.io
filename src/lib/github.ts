// GitHub 开源项目数据 —— 构建时拉取，失败回退到本地缓存。
//
// 关于页和首页星云都要这份数据，抽到这里避免两处各写一份请求逻辑：
//   · about：渲染「开源项目」列表
//   · index：星云里为每个开源项目画一颗星
// 请求超时 5 秒，GitHub API 不可达时用 src/data/github-projects.json。
// 刷新缓存（用户名取自 site.config.json 的 githubUser）：
//   curl -s "https://api.github.com/users/<用户名>/repos?per_page=100" \
//     -o src/data/github-projects.json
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

const fallback = () => cachedRepos as GhRepo[];

export async function fetchGithubRepos(): Promise<GhRepo[]> {
  if (!hasValidGithubUser) return fallback();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://api.github.com/users/${encodeURIComponent(githubUser)}/repos?per_page=100&sort=pushed&type=source`,
      {
        headers: {
          'User-Agent': 'personal-blog/astro',
          Accept: 'application/vnd.github+json',
        },
        signal: controller.signal,
      },
    );
    clearTimeout(timer);
    if (!res.ok) return fallback();
    const repos = (await res.json()) as GhRepo[];
    return repos.length ? repos : fallback();
  } catch {
    return fallback();
  }
}

// 关于页和星云用同一套口径：不含 fork，按 star 降序。
export async function getOpenSourceRepos(): Promise<GhRepo[]> {
  return (await fetchGithubRepos())
    .filter((repo) => !repo.fork)
    .sort((a, b) => b.stargazers_count - a.stargazers_count);
}
