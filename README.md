# jace-blog

基于 [Astro](https://astro.build) 的个人博客，内容用 Markdown 管理。包含文章与系列、作品集、小游戏、归档筛选、站内全文搜索、RSS / JSON Feed、sitemap、llms.txt、Twikoo 评论和网易云音乐播放器。部署在 GitHub Pages，推送到 `main` 分支后自动发布，并每日定时重建一次。

- 首页星云：文章 / 作品 / 游戏 / 开源项目各一颗星，文章按系列聚簇，可暂停动效
- 首页与归档用横向卡片轨道；归档按月分段，支持分类 / 标签 / 系列组合筛选（筛选同步 URL）
- 搜索覆盖文章正文全文、作品与开源项目（快捷键 `/` 或 `⌘K` / `Ctrl+K`）
- 作品集是全屏作品 reel，封面可直接 iframe 嵌入作品真实页面；详情页按 case study 排版
- Twikoo 评论 + 自建的 `/admin/` 评论管理页（登录、审核、置顶、删除），评论支持点赞
- 深色模式、跨页转场、图集全屏轮播、Markdown 内容过滤与 CSP
- 图片 WebP 优化与尺寸表、RSS + JSON Feed + llms.txt + sitemap
- `public/robots.txt` 屏蔽训练类爬虫，保留搜索引擎与 AI 搜索收录

本项目派生自 [laogou717/clay-blog](https://github.com/laogou717/clay-blog)（上游原始代码为 MIT License），在其基础上重做了页面与交互，并加入了系列、作品集、小游戏、评论管理后台和公众号文章导入等能力。个人信息集中在一个配置文件里；当前授权范围为分层授权，详见 [LICENSE](LICENSE)。

## 页面与路由

| 路径 | 内容 |
| --- | --- |
| `/` | 首页：星云、精选、最新文章 |
| `/posts/<id>/` | 文章详情（系列位置、目录、评论、相关文章、上下篇） |
| `/archive/` | 文章归档：按月卡片轨道 + 分类 / 标签 / 系列筛选 |
| `/series/<slug>/` | 系列目录（按 `series_order` 排序） |
| `/works/`、`/works/<id>/` | 作品 reel / case study 详情 |
| `/games/`、`/games/<slug>/` | 小游戏 |
| `/categories/<分类>/`、`/tags/<标签>/` | 分类页 / 标签页 |
| `/search/` | 全文搜索 |
| `/about/` | 关于（开源项目自动同步） |
| `/admin/` | 评论管理（需配置 Twikoo） |
| `/rss.xml`、`/feed.json`、`/llms.txt` | RSS、JSON Feed、站点摘要 |
| `/sitemap.xml`、`/robots.txt`、`/search.json` | sitemap、爬虫策略、搜索索引 |

`/series/` 会跳转到 `/archive/`；`/projects` 会重定向到 `/about/`。

## 本地开发

环境要求：Node.js **22.23.4+**（Astro 7 的最低要求；GitHub Actions 里用 Node 24），自带 npm。

```bash
npm install     # 安装依赖（含 Astro，不需要全局安装）
npm run dev     # 启动本地预览，默认 http://localhost:4321
```

`predev` 会先拼接首页星云脚本；改动 `src/lib/client/nebula/` 下的片段后重新跑 `npm run dev`（或 `npm run nebula`）即可生效。

修改 `src/content/` 下的 Markdown 后保存，页面会热更新。

生产构建：

```bash
npm run build     # 先拼接星云脚本、更新 WebP 清单与尺寸表，再构建到 dist/
npm run preview   # 本地预览构建结果
```

> 项目如果放在 USB 外接硬盘上，`npm install` 会明显变慢（要写入上万个文件），属正常现象。

## 个性化：只改一个文件

所有站点信息与个人信息都在 [`src/data/site.config.json`](src/data/site.config.json)：

| 要改的内容 | 字段 |
| --- | --- |
| 站点名称 / 简介 / 作者 | `siteName` / `siteDescription` / `siteAuthor` |
| 首页眉标、标题、简介、口号 | `hero.eyebrow` / `hero.title` / `hero.bio` / `hero.tagline` |
| 关于页文案 | `about.description` / `about.lead` / `about.sub` |
| 归档页、搜索页、首页列表说明 | `archiveDescription` / `searchDescription` / `latestSectionDescription` |
| GitHub 用户名 | `githubUser`（关于页、首页星云和搜索索引据此拉取公开仓库） |
| 导航栏的 GitHub 按钮 | `githubRepo`（留空则隐藏按钮） |
| 社交链接（首页、关于页、页脚） | `social` 数组：有 `href` 是链接，只有 `qr` 是二维码按钮 |
| 页脚分组 | `footerGroups` |
| 项目卡片图标 / 关联文章 | `projectOverrides` |
| 手动添加的项目组 | `projectGroups` |
| 音乐播放器 | `music.playlistId` / `music.apiBase` |
| 歌单显示名 | `mediaAlbumName` |

`social` 每一项形如 `{ "name": "微信公众号", "icon": "wechat", "qr": "/share/wechat-qr.jpg" }` 或 `{ "name": "GitHub", "icon": "github", "href": "https://github.com/..." }`。

`icon` 的可选值见 [`src/components/Icon.astro`](src/components/Icon.astro) 里的图标名（如 `github`、`bilibili`、`youtube`、`xiaohongshu`、`wechat`、`rss`、`globe`、`mail`、`qq`、`douyin`）。

改完配置后重新 `npm run dev` 即可生效。

其他需要单独替换的：

| 内容 | 位置 |
| --- | --- |
| 头像与网站图标 | `public/avatars/avatar.png`（建议正方形 512×512） |
| 分享卡片图 | `public/share/og-default.jpg`（1200×630） |
| 微信二维码 | `public/share/wechat-qr.jpg`（社交链接里用 `qr` 字段引用） |
| 默认封面 | `public/covers/default-cover.svg` |
| 站点地址 | `astro.config.mjs` 里的 `SITE_URL` |

首页衬线标题只包含 `hero.title` 里的字形，改完文案要重跑一次 `npm run font`，否则缺字会回落到系统宋体（详见「常用脚本」）。

## 写文章

在 `src/content/posts/` 下新建 `.md` 文件。文件名就是网址的一部分（例如 `2026-11-30-hello.md` 对应 `/posts/2026-11-30-hello/`）。

```markdown
---
title: "文章标题"
description: "一句话摘要，显示在列表和搜索引擎里"
date: "2026-11-30"
categories: 分类名
tags:
  - 标签一
  - 标签二
sticky: 1
---

正文从这里开始。
```

- `categories` / `tags` / `keywords` 可以写单个值或列表；`keywords` 只进入搜索索引
- `sticky`：大于 0 时在首页置顶，数字越大越靠前
- `cover`：封面图地址，可选
- `updated`：更新日期，可选
- `gallery: true`：图集模式，正文图片以卡片展示并支持全屏轮播（公众号导入的贴图文章用这个）
- `series` / `series_order`：归入某个系列并指定阅读顺序（见下文「系列」）
- `ai`：备用摘要，`description` 为空时取第一条
- `author`：单独指定作者，可选

完整字段定义见 [`src/content.config.ts`](src/content.config.ts)。

## 系列

系列是同一主题、有阅读顺序的一组文章。标题与导语在 [`src/data/series.json`](src/data/series.json)（`slug` / `title` / `description`），文章在 frontmatter 里写 `series: <slug>` 和 `series_order`：

```yaml
series: xin-gao-yi-xuan-ke
series_order: 2
```

- 系列内按 `series_order` 升序排列，没写序号的按日期排
- `/series/<slug>/` 是系列目录；文章页会显示所在系列、第几篇，以及按系列顺序的上一篇 / 下一篇
- `/series/` 会跳到 `/archive/`，归档的筛选窗口里也可以按系列筛选
- 系列里没有文章时不会出现在系列列表和首页星云里

## 作品集

作品是人工筛选的项目（不要求开源），数据在 `src/content/works/*.md`，详情页为 `/works/<文件名>/`。`/works/` 是全屏作品 reel：每个作品占一屏、滚动时 sticky 堆叠，并带作品索引和滚动进度。

```markdown
---
title: 项目名
summary: 一句话说明
status: 已上线
year: 2026
cover: /works/<slug>/cover.webp
cover_live: https://jace-kin.github.io/your-project/
tags:
  - AI
  - 全栈
highlights:
  - 卡片上显示的要点
links:
  - label: 访问平台
    href: https://example.com
    icon: globe
featured: 100
---
```

- `draft: true` 的条目不渲染
- `order`：排序权重，大的在前；不填按 `year` 倒序、再按日期
- `featured`：大于 0 会出现在首页精选区，数字越大越靠前
- `cover`：静态封面，用于首页精选卡片和分享图
- `cover_live`：作品真实页面的 http(s) 地址，作为作品 reel 和详情页首屏的实时 iframe 封面（只放行 http/https）
- `cover_animated`：只对与 `src/data/work-cover-graph.json` 几何绑定的封面开启；其他封面保持静态
- `video` / `gallery`：详情页的演示视频与图集，可选

作品 reel 与详情页首屏共用同一个封面节点（`transition:persist`），从 `/works/` 点进详情页时封面不会重载。详情页首屏是 100svh 封面，往下才是标题、摘要、meta、要点和正文；正文复用文章那套 Markdown 管线。

> `cover_live` 的域名还要在 `astro.config.mjs` 的 CSP `frame-src` 里放行（目前只允许 `'self'` 和 `https://jace-kin.github.io`）。没有 `cover_live` 的作品会回落到内置的《产业数据平台》知识图谱封面，所以新增作品建议配 `cover_live`，或按需改 `WorkCoverStage.astro`。

封面建议放在 `public/works/<slug>/` 下；`npm run webp` 会自动为这个目录生成 WebP。

## 小游戏

小游戏只在 `src/data/games.json` 里登记目录，本体是独立静态页，放在 `public/play/<slug>/index.html`：

```json
{
  "slug": "example-memory",
  "title": "记忆翻牌",
  "summary": "一句话说明玩法",
  "type": "static",
  "entry": "/play/example-memory/",
  "tags": ["记忆"],
  "cover": "/games/example-memory/cover.png",
  "leaderboard": false,
  "draft": true
}
```

- `draft: true` 的不显示
- `entry` 必须是站内 `/play/<slug>/` 路径；`/games/<slug>/` 详情页会用沙箱 iframe 把它嵌进来
- `type`：卡片上的类型标签，`static` 会显示为「纯前端」
- `cover` 可选，路径相对 `public/`
- `links`：详情页的外链按钮，可选
- `leaderboard` 是排行榜占位，后端接口还没接（详情页里 `LEADERBOARD_API_READY = false`，不会发请求）

## 评论与后台

评论基于 [Twikoo](https://twikoo.js.org)，需要配置后端地址 `PUBLIC_TWIKOO_ENV_ID`；未配置时文章页的评论框隐藏，`/admin/` 只显示一条配置提示。

本地写在 `.env`（已被 `.gitignore` 忽略）：

```bash
PUBLIC_TWIKOO_ENV_ID=https://你的环境.vercel.app
```

配置后构建会把这个地址加入 CSP 的 `connect-src`，否则评论区请求会被浏览器拦截；换后端地址后要重新构建。

Twikoo 部署（免费，约 3 分钟）：

1. 打开 <https://twikoo.js.org/quick-start.html>，点「Vercel 部署」，用 GitHub 账号授权
2. 部署完成后拿到形如 `https://xxxx.vercel.app` 的地址
3. 填到 `.env`；线上构建还要在 GitHub 仓库 **Settings → Secrets and variables → Actions → Variables** 加一条同名变量（线上读不到 `.env`）
4. 首次打开该地址时设置管理员密码，之后可在后台管理评论

评论管理页在 `/admin/`（不在导航里，直接访问）：用 Twikoo 管理员密码登录，可查看、审核、置顶、删除全站评论。登录凭据只存在 `sessionStorage`，关闭标签页即失效。

> `/admin/` 是静态页面，没有服务端鉴权，靠 Twikoo 接口校验；它不在导航里，也不列入 sitemap。

管理员密码、MongoDB 连接串、API Key 等**不要**写进任何会被提交的文件；它们只应存在于 Twikoo / Vercel 控制台或本地 `.env`。

## 音乐播放器

全站右下角有一个悬浮的网易云音乐播放器，不会自动播放。

**默认没有配置歌单**，播放器会显示「尚未配置歌单」。要启用，从网易云歌单链接里复制 `id=` 后面的数字，填到 `site.config.json`：

```json
"music": {
  "playlistId": "你的歌单ID",
  "apiBase": "https://meting.mikus.ink/api"
}
```

因为线上构建读不到 `.env`，歌单 ID 要写在这个配置文件里才会生效（`.env` 里的 `PUBLIC_NETEASE_PLAYLIST_ID` 和 `PUBLIC_MUSIC_API` 只对本地开发有效，且优先级更高）。

播放器通过 Meting 兼容的 API 读取歌单，这是非官方接入方式，受网易云版权、VIP 与地区限制影响，个别歌曲可能无法播放。默认使用公共服务 `https://meting.mikus.ink/api`，不稳定时可以把 `music.apiBase` 换成自建服务——同时要改 `astro.config.mjs` 里 CSP 的 `connect-src`，否则浏览器会拦截新域名的请求。

## 搜索

站内搜索索引由 `src/pages/search.json.ts` 在构建时生成，覆盖三类内容：

- 文章：标题、摘要、分类、标签、关键词 + **正文全文**（先去掉 Markdown 标记）
- 作品：标题、摘要、标签、要点 + 正文
- 开源项目：仓库名、描述、语言、topics（构建时从 GitHub 拉取，带缓存回退）

搜索页自己请求 `/search.json`，其他页面不加载这份索引；匹配时按标题、分类、标签、正文的顺序加权。

## 订阅与爬虫

- `/rss.xml`：RSS 2.0（文章）
- `/feed.json`：JSON Feed 1.1（文章）
- `/llms.txt`：给大模型和检索工具看的站点摘要（系列 + 文章）
- `/sitemap.xml`：固定页面、文章与系列目录
- `/search.json`：搜索索引（见上）

`public/robots.txt` 只屏蔽训练类爬虫（GPTBot、ClaudeBot、CCBot、Google-Extended 等），保留 Googlebot / bingbot / Baiduspider 与 OAI-SearchBot / Claude-SearchBot / PerplexityBot。要改策略直接改这个文件；robots 是「请求遵守」，不是访问控制。

## 图片与 WebP

从公众号导入的正文图和封面放在 `public/wechat/<文章 slug>/`，作品封面放在 `public/works/<slug>/`。

网页优先加载同名 `.webp`，原图保留供查看大图：

```bash
npm run webp     # 为 public/wechat、public/works 生成 WebP，并更新清单与尺寸表
npm run build    # 构建前会重新生成清单与尺寸表，但不会生成新的 WebP
```

- `src/data/webp-manifest.json`：哪些图片有 WebP 副本
- `src/data/image-sizes.json`：真实宽高，模板和 rehype 插件据此写 `width` / `height`，避免加载时布局跳动
- 列表卡片和正文优先用 WebP；详情页封面与「查看原图」用原始文件

新增图片后要先跑 `npm run webp`，把 `.webp` 和两份 JSON 一起提交；否则页面会回退到原图（不会出错，只是体积更大）。`public/` 下其他目录（头像、分享图等）不参与处理。

## 从公众号导入文章

`scripts/wechat-export.mjs` 把公众号文章抓成站点 Markdown（一次性工具，不随站点发布）：

```bash
node scripts/wechat-export.mjs --urls <链接列表文件> --out <清单输出目录> --dry-run
node scripts/wechat-export.mjs --urls <链接列表文件> --out <清单输出目录>
```

- `--dry-run` 只打印「链接 / 标题 / 发表时间 / 摘要 / 图片数 / 字数」核对表，不写文件
- 正式导入会写 `src/content/posts/`，图片下载到 `public/wechat/<slug>/`，并在 `--out` 目录留下 `wechat-manifest.json` 等清单
- 中文文件名可用 `node scripts/slugify-posts.mjs`（干跑）/ `--apply`（执行）转成拼音 URL，同时同步图片目录与 frontmatter 路径

## 部署

仓库推送到 `main` 分支后，[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) 会自动构建并发布到 GitHub Pages。工作流每天还会定时重建一次（UTC 22:23，北京时间次日 06:23），用来刷新构建时从 GitHub API 拉取的开源项目列表。

第一次启用需要在 GitHub 上做两件事：

1. 仓库 **Settings → Pages**，把 **Source** 设为 **GitHub Actions**
2. 推送代码到 `main`，在 **Actions** 页面等待工作流跑完

如果用评论，还要在 **Settings → Secrets and variables → Actions → Variables** 配置 `PUBLIC_TWIKOO_ENV_ID`。

工作流会用自动提供的 `secrets.GITHUB_TOKEN` 拉取 GitHub 仓库列表（把未认证的 60 次/小时提高到 5000 次/小时），这个令牌只在构建环境使用，不会进入页面产物，不需要手动配置。

默认站点地址是 `https://jace-kin.github.io`（用户站点，要求仓库名为 `Jace-Kin.github.io`，且仓库必须属于 `Jace-Kin` 账号）。换域名时改 `astro.config.mjs` 里的 `SITE_URL`（或在 `.env` 里覆盖），在 `public/` 下添加 `CNAME` 文件，并到域名服务商添加 DNS 解析。

## 关于页的开源项目

关于页的「开源项目」、首页星云和搜索索引共用 [`src/lib/github.ts`](src/lib/github.ts)：构建时从 GitHub API 拉取（自动排除 fork，按 Star 数排序），5 秒超时；API 不可达时回退到本地缓存 [`src/data/github-projects.json`](src/data/github-projects.json)。CI 里注入了 `GITHUB_TOKEN`，限额从 60 次/小时提高到 5000 次/小时；本地没有 token 时以缓存为准。

刷新缓存（需要已登录的 `gh`，把 `<用户名>` 换成你的 GitHub 用户名）：

```bash
gh api "users/<用户名>/repos?per_page=100&sort=pushed&type=source" \
  --jq '[.[] | {name, description, html_url, stargazers_count, language, topics, fork}]' \
  > src/data/github-projects.json
```

## 常用脚本

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 本地开发服务器（热更新；`predev` 会自动拼接星云脚本） |
| `npm run build` | 拼接星云脚本、生成 WebP 清单与尺寸表后构建到 `dist/` |
| `npm run preview` | 预览构建结果 |
| `npm run nebula` | 把 `src/lib/client/nebula/*` 的片段拼成 `constellation.js` |
| `npm run webp` | 为公众号图片和作品封面生成 WebP，并更新清单与尺寸表 |
| `npm run font` | 重新生成首页衬线字体子集（改了 `hero.title` 后跑） |
| `npm run cover:work` | 重新生成「产业数据平台」静态封面（读取同级目录的 `industry-data-platform` 数据） |

`scripts/` 下还有几个不随站点发布的工具：

- `wechat-export.mjs`、`slugify-posts.mjs`：公众号导入与中文文件名转拼音
- `verify-live.mjs`：抓取线上页面与本地构建逐页比对，并检查 CSP 覆盖
- `check-csp-coverage.mjs`：检查构建产物里的脚本是否都被 CSP 哈希覆盖
- `diff-build.mjs`：对比两版构建产物的 HTML 结构

## 目录结构

```
├── public/
│   ├── avatars/           # 头像与站点图标
│   ├── covers/            # 默认封面
│   ├── fonts/             # 首页衬线字体子集
│   ├── share/             # 分享卡片、微信二维码
│   ├── wechat/            # 公众号导入的图片（按文章分目录）
│   ├── works/             # 作品静态封面
│   ├── play/              # 小游戏本体（新增游戏时创建）
│   └── robots.txt         # 爬虫策略（实际发布的就是这份）
├── scripts/               # 构建、导入与诊断脚本
├── src/
│   ├── components/        # 导航、卡片轨道、作品 reel / 封面、评论、播放器等
│   ├── content/
│   │   ├── posts/         # 文章
│   │   └── works/         # 作品
│   ├── data/
│   │   ├── site.config.json      # 站点与个人信息
│   │   ├── series.json           # 系列标题与导语
│   │   ├── games.json            # 小游戏目录
│   │   ├── github-projects.json  # GitHub 项目缓存
│   │   ├── webp-manifest.json    # WebP 清单（构建前自动生成）
│   │   ├── image-sizes.json      # 图片尺寸表（构建前自动生成）
│   │   └── work-cover-graph.json # 作品封面的图谱几何
│   ├── layouts/           # 页面布局
│   ├── lib/               # 工具函数、Markdown 插件
│   │   └── client/        # 内联客户端脚本（nebula/ 为星云片段）
│   ├── pages/             # 路由页面（含 feed.json、llms.txt、series）
│   └── styles/            # 全局样式与管理页样式
├── .github/workflows/     # GitHub Pages 自动部署
└── astro.config.mjs       # 站点地址、CSP、Markdown 管线、预取等
```

`public/sw.js` 和 `public/service-worker.js` 是「清扫器」：站点本身不使用 Service Worker，这两个文件只用来注销旧版本留下的注册并清空缓存。

## 许可证

本仓库**不是 MIT 项目**，采用分层授权：

- **文章内容与本人新增/修改的代码、设计**：© Jace-Kin，保留所有权利。未经书面许可不得转载、复制、改编或商用。
- **上游 clay-blog 的原始代码**：MIT License，© laogou717，其 MIT 条款原文完整保留在 [LICENSE](LICENSE) 中。

详见 [LICENSE](LICENSE)。此前已按 MIT 发布的版本仍按 MIT 授权，本次变更仅适用于此后发布的版本。
