# jace-blog

基于 [Astro](https://astro.build) 的个人博客，内容用 Markdown 管理。包含文章、随笔、作品集、小游戏、归档、分类、标签、站内搜索、RSS、站点地图、Twikoo 评论和网易云音乐播放器。部署在 GitHub Pages，推送到 `main` 分支后自动发布。

- 文章、随笔、作品集、小游戏四条内容线；文章、作品和小游戏有独立详情页
- 归档按年、分类、标签浏览；搜索覆盖标题、摘要、分类、标签和关键词（快捷键 `/` 或 `⌘K` / `Ctrl+K`）
- Twikoo 评论 + 自建的 `/admin/` 评论管理页（登录、审核、置顶、删除），评论支持点赞
- 深色模式、跨页转场、图集全屏轮播、Markdown 内容过滤与 CSP
- 图片 WebP 优化（原图保留）、RSS、sitemap、robots、JSON-LD

本项目派生自 [laogou717/clay-blog](https://github.com/laogou717/clay-blog)（MIT License），在其基础上重做了页面与交互，并加入了作品集、小游戏、评论管理后台和公众号文章导入等能力。个人信息集中在一个配置文件里。

## 页面与路由

| 路径 | 内容 |
| --- | --- |
| `/` | 首页：精选文章与作品、最新文章 |
| `/posts/<id>/` | 文章详情（目录、评论、相关文章、上下篇） |
| `/notes/` | 随笔 |
| `/works/`、`/works/<id>/` | 作品集 |
| `/games/`、`/games/<slug>/` | 小游戏 |
| `/archive/` | 归档（按年、分类、标签） |
| `/categories/<分类>/`、`/tags/<标签>/` | 分类页 / 标签页 |
| `/search/` | 站内搜索 |
| `/about/` | 关于（开源项目自动同步） |
| `/admin/` | 评论管理（需配置 Twikoo） |
| `/rss.xml`、`/sitemap.xml`、`/robots.txt`、`/search.json` | 订阅、SEO 与搜索索引 |

`/projects` 会重定向到 `/about/`。

## 本地开发

环境要求：Node.js **22.23.4+**（Astro 7 的最低要求；GitHub Actions 里用 Node 24），自带 npm。

```bash
npm install     # 安装依赖（含 Astro，不需要全局安装）
npm run dev     # 启动本地预览，默认 http://localhost:4321
```

修改 `src/content/` 下的 Markdown 后保存，页面会热更新。

生产构建：

```bash
npm run build     # 先生成 WebP 清单，再构建到 dist/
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
| GitHub 用户名 | `githubUser`（关于页据此自动拉取公开仓库） |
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
- `ai`：备用摘要，`description` 为空时取第一条
- `author`：单独指定作者，可选

完整字段定义见 [`src/content.config.ts`](src/content.config.ts)。

## 写随笔

在 `src/content/notes/` 下新建 `.md` 文件：

```markdown
---
date: 2026-11-30
mood: 晴
title: 可选标题
tags:
  - 日常
---

随手写点什么。
```

`mood` 可选，支持中文或英文（如 晴 / 阴 / 雨 / 雪 / 开心 / 平静 / 思考），会显示对应图标。

## 作品集

作品是人工筛选的项目（不要求开源），数据在 `src/content/works/*.md`，详情页为 `/works/<文件名>/`：

```markdown
---
title: 项目名
summary: 一句话说明
status: 内测中
year: 2026
cover: /works/<slug>/cover.webp
tags:
  - 知识图谱
  - 全栈
highlights:
  - 卡片上显示的要点
links:
  - label: 访问平台
    href: https://example.com
    icon: globe
featured: 100
---

正文复用文章那套 Markdown 管线（消毒、代码高亮、图片属性、目录）。
```

- `draft: true` 的条目不渲染
- `order`：卡片排序权重，大的在前；不填按 `year` 倒序、再按日期
- `featured`：大于 0 会出现在首页精选区，数字越大越靠前
- `video` / `gallery`：详情页的演示视频与图集，可选
- 封面建议放在 `public/works/<slug>/` 下；`npm run webp` 会自动为这个目录生成 WebP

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

Twikoo 部署（免费，约 3 分钟）：

1. 打开 <https://twikoo.js.org/quick-start.html>，点「Vercel 部署」，用 GitHub 账号授权
2. 部署完成后拿到形如 `https://xxxx.vercel.app` 的地址
3. 填到 `.env`；线上构建还要在 GitHub 仓库 **Settings → Secrets and variables → Actions → Variables** 加一条同名变量（线上读不到 `.env`）
4. 首次打开该地址时设置管理员密码，之后可在后台管理评论

评论管理页在 `/admin/`（不在导航里，直接访问）：用 Twikoo 管理员密码登录，可查看、审核、置顶、删除全站评论。登录凭据只存在 `sessionStorage`，关闭标签页即失效。

> `/admin/` 是静态页面，没有服务端鉴权，靠 Twikoo 接口校验；`robots.txt` 里的 `Disallow` 只降低被收录的概率，不是访问控制。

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

## 图片与 WebP

从公众号导入的正文图和封面放在 `public/wechat/<文章 slug>/`，作品封面放在 `public/works/<slug>/`。

网页优先加载同名 `.webp`，原图保留供查看大图：

```bash
npm run webp     # 为 public/wechat、public/works 生成 WebP，并更新 src/data/webp-manifest.json
npm run build    # 构建前会重新生成清单，但不会生成新的 WebP
```

新增图片后要先跑 `npm run webp`，把 `.webp` 和清单一起提交；否则页面会回退到原图（不会出错，只是体积更大）。`public/` 下其他目录（头像、分享图等）不参与处理。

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

仓库推送到 `main` 分支后，[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) 会自动构建并发布到 GitHub Pages。

第一次启用需要在 GitHub 上做两件事：

1. 仓库 **Settings → Pages**，把 **Source** 设为 **GitHub Actions**
2. 推送代码到 `main`，在 **Actions** 页面等待工作流跑完

如果用评论，还要在 **Settings → Secrets and variables → Actions → Variables** 配置 `PUBLIC_TWIKOO_ENV_ID`。

默认站点地址是 `https://jace-kin.github.io`（用户站点，要求仓库名为 `Jace-Kin.github.io`，且仓库必须属于 `Jace-Kin` 账号）。换域名时改 `astro.config.mjs` 里的 `SITE_URL`（或在 `.env` 里覆盖），在 `public/` 下添加 `CNAME` 文件，并到域名服务商添加 DNS 解析。

## 关于页的开源项目

关于页的「开源项目」在构建时从 GitHub API 自动拉取（自动排除 fork，按 Star 数排序），5 秒超时。API 不可达时回退到本地缓存 [`src/data/github-projects.json`](src/data/github-projects.json)。刷新缓存（把 `<用户名>` 换成你的 GitHub 用户名）：

```bash
curl -s "https://api.github.com/users/<用户名>/repos?per_page=100" -o src/data/github-projects.json
```

## 常用脚本

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 本地开发服务器（热更新） |
| `npm run build` | 生成 WebP 清单后构建到 `dist/` |
| `npm run preview` | 预览构建结果 |
| `npm run webp` | 为公众号图片和作品封面生成 WebP，并更新清单 |
| `npm run font` | 重新生成首页衬线字体子集（改了 `hero.title` 后跑） |
| `npm run cover:work` | 重新生成「产业数据平台」作品封面（读取同级目录的 `industry-data-platform` 数据） |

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
│   ├── works/             # 作品封面
│   └── play/              # 小游戏本体（新增游戏时创建）
├── scripts/               # 构建、导入与诊断脚本
├── src/
│   ├── components/        # 导航、页脚、评论、播放器、作品封面等
│   ├── content/
│   │   ├── posts/         # 文章
│   │   ├── notes/         # 随笔
│   │   └── works/         # 作品
│   ├── data/
│   │   ├── site.config.json      # 站点与个人信息
│   │   ├── games.json            # 小游戏目录
│   │   ├── github-projects.json  # GitHub 项目缓存
│   │   └── webp-manifest.json    # WebP 清单（构建前自动生成）
│   ├── layouts/           # 页面布局
│   ├── lib/               # 工具函数、Markdown 插件、内联客户端脚本
│   ├── pages/             # 路由页面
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
