# jace-blog

基于 [Astro](https://astro.build) 的个人博客，内容用 Markdown 管理，包含文章、随笔、归档、分类、标签、搜索、RSS、站点地图和网易云音乐播放器。部署在 GitHub Pages，推送到 `main` 分支后自动发布。

本项目基于 [laogou717/clay-blog](https://github.com/laogou717/clay-blog)（MIT License）改造：去掉了评论系统，并把个人信息集中到一个配置文件。

## 本地开发

环境要求：Node.js 20.3+ 或 22+（自带 npm）。

```bash
npm install     # 安装依赖（含 Astro，不需要全局安装）
npm run dev     # 启动本地预览，默认 http://localhost:4321
```

修改 `src/content/` 下的 Markdown 后保存，页面会热更新。

生产构建：

```bash
npm run build     # 输出到 dist/
npm run preview   # 本地预览构建结果
```

> 项目如果放在 USB 外接硬盘上，`npm install` 会明显变慢（要写入上万个文件），属正常现象。

## 个性化：只改一个文件

所有个人信息都在 [`src/data/site.config.json`](src/data/site.config.json)：

| 要改的内容 | 字段 |
| --- | --- |
| 站点名称 / 简介 / 作者 | `siteName` / `siteDescription` / `siteAuthor` |
| 首页标题、简介、口号 | `hero.title` / `hero.bio` / `hero.tagline` |
| 关于页文案 | `about.lead` / `about.sub` |
| GitHub 用户名 | `githubUser`（关于页据此自动拉取公开仓库） |
| 导航栏的 GitHub 按钮 | `githubRepo`（留空则隐藏按钮） |
| 社交链接（首页、关于页、页脚） | `social` 数组，每项含 `name` / `icon` / `href` |
| 页脚分组 | `footerGroups` |
| 项目卡片图标 | `projectOverrides` |
| 手动添加的项目组 | `projectGroups` |
| 音乐播放器 | `music.playlistId` / `music.apiBase` |

`icon` 的可选值见 [`src/components/Icon.astro`](src/components/Icon.astro) 里的图标名（如 `github`、`bilibili`、`youtube`、`x-platform`、`wechat`、`rss`、`globe`）。

改完配置后重新 `npm run dev` 即可生效。

其他需要单独替换的：

| 内容 | 位置 |
| --- | --- |
| 头像与网站图标 | `public/avatars/avatar.png`（建议正方形 512×512） |
| 分享卡片图 | `public/share/og-default.jpg`（1200×630） |
| 站点地址 | `astro.config.mjs` 里的 `SITE_URL` |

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

- `categories` / `tags` 可以写单个值或列表
- `sticky`：大于 0 时在首页置顶，数字越大越靠前
- `cover`：封面图地址，可选
- `updated`：更新日期，可选

完整字段定义见 [`src/content.config.ts`](src/content.config.ts)。

## 写随笔

在 `src/content/notes/` 下新建 `.md` 文件：

```markdown
---
date: 2026-11-30
mood: 晴
---

随手写点什么。
```

`mood` 可选，支持中文或英文（如 晴 / 阴 / 雨 / 雪 / 开心 / 平静 / 思考），会显示对应图标。

## 音乐播放器

全站右下角有一个悬浮的网易云音乐播放器，不会自动播放。

**默认没有配置歌单**，播放器会显示「尚未配置歌单」。要启用，从网易云歌单链接里复制 `id=` 后面的数字，填到 `site.config.json`：

```json
"music": {
  "playlistId": "你的歌单ID",
  "apiBase": "https://meting.mikus.ink/api"
}
```

因为线上构建读不到 `.env`，歌单 ID 要写在这个配置文件里才会生效（`.env` 里的 `PUBLIC_NETEASE_PLAYLIST_ID` 只对本地开发有效，且优先级更高）。

播放器通过 Meting 兼容的 API 读取歌单，这是非官方接入方式，受网易云版权、VIP 与地区限制影响，个别歌曲可能无法播放。默认使用公共服务 `https://meting.mikus.ink/api`，不稳定时可以把 `music.apiBase` 换成自建服务。

## 部署

仓库推送到 `main` 分支后，[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) 会自动构建并发布到 GitHub Pages。

第一次启用需要在 GitHub 上做两件事：

1. 仓库 **Settings → Pages**，把 **Source** 设为 **GitHub Actions**
2. 推送代码到 `main`，在 **Actions** 页面等待工作流跑完

默认站点地址是 `https://jace-kin.github.io`（用户站点，要求仓库名为 `Jace-Kin.github.io`，且仓库必须属于 `Jace-Kin` 账号）。换域名时改 `astro.config.mjs` 里的 `SITE_URL`，在 `public/` 下添加 `CNAME` 文件，并到域名服务商添加 DNS 解析。

## 关于页的开源项目

关于页的「开源项目」在构建时从 GitHub API 自动拉取（自动排除 fork，按 Star 数排序）。API 不可达时回退到本地缓存 [`src/data/github-projects.json`](src/data/github-projects.json)。刷新缓存（把 `<用户名>` 换成你的 GitHub 用户名）：

```bash
curl -s "https://api.github.com/users/<用户名>/repos?per_page=100" -o src/data/github-projects.json
```

## 目录结构

```
├── public/                # 静态资源（头像、分享图）
├── src/
│   ├── components/        # 组件（导航、页脚、播放器等）
│   ├── content/
│   │   ├── posts/         # 文章
│   │   └── notes/         # 随笔
│   ├── data/
│   │   ├── site.config.json      # 所有个人信息
│   │   └── github-projects.json  # GitHub 项目缓存
│   ├── layouts/           # 页面布局
│   ├── lib/               # 工具函数与 Markdown 插件
│   ├── pages/             # 路由页面
│   └── styles/            # 全局样式
├── .github/workflows/     # GitHub Pages 自动部署
└── astro.config.mjs
```

## 许可证

MIT License。原始项目 clay-blog © laogou717，本仓库的修改部分 © Jace-Kin，见 [LICENSE](LICENSE)。
