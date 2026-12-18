---
title: 溪溪成长影集
summary: 宝宝成长照片与视频影集：时间线、标签筛选、AI 描述、音乐与分享，支持导出 HTML 相册、PDF 成长册和幻灯片视频；附可在线浏览的静态 Demo。
status: 已开源
year: 2026
date: 2026-12-16
tags:
  - 相册
  - Next.js
  - 全栈
  - 开源
cover: /works/photo-album-next/cover.webp
cover_live: https://jace-kin.github.io/photo-album-next/
cover_poster: /works/photo-album-next/cover.webp
highlights:
  - 时间线浏览、标签/日期筛选、AI 描述、音乐播放与分享链接
  - 一键导出 HTML 相册、PDF 成长册、幻灯片视频和全量备份
  - Next.js 16 + Prisma 7 + SQLite，Web / Electron 桌面端双形态
  - 在线 Demo 使用 100 张 CC0 示例图，真实照片与数据库不入库
links:
  - label: 在线 Demo
    href: https://jace-kin.github.io/photo-album-next/
    icon: globe
  - label: GitHub
    href: https://github.com/Jace-Kin/photo-album-next
    icon: github
---

## 为什么做这个

孩子的照片和视频散在手机、硬盘和聊天记录里。想按时间翻一遍，或者找某个阶段的片段，得在几个设备之间来回找。这个影集把照片、视频、标签、描述和分享放在一处，数据留在本地。

## 能做什么

**浏览**：欢迎页加时间线影集，支持标签和日期筛选、瀑布流、大图模态与流式加载。

**整理**：上传时用 sharp 压缩（默认最大宽度 2400、质量 80），可以给照片打标签、写描述。AI 描述接 Agnes 视觉模型，默认关闭，在编辑面板首次确认后单次触发。

**分享与导出**：生成 HMAC 签名的分享链接；导出单文件 HTML 相册（图片内嵌、视频自包含）、PDF 成长册（pdfkit）、幻灯片视频（ffmpeg 合成，素材 4 并发约 10 秒）、JSON 元数据和全量备份包。

## 鉴权

本机或内网来源的写操作直接放行；公网与内网穿透来源的所有写接口都要求有效的 `admin_token`（HMAC-SHA256 签名、过期校验、常量时间比较）。角色分 admin 和 visitor，visitor 只能浏览。

## Demo 与数据边界

GitHub Pages 上的 Demo 是 Next.js 静态导出，复用主站的欢迎页、影集、header、模态和 Tailwind 样式，只把数据换成 100 张 CC0 示例图和脱敏元数据，服务端 action 用 no-op 替身。真实照片、SQLite 数据库和真实元数据都在 `.gitignore` 里，不会进仓库。每次 push 到 master 会自动重建 Demo，主站前端更新后 Demo 不会掉队。

## 技术栈与形态

Next.js 16.3（App Router + Turbopack）/ React 19.2 / Tailwind 4 / framer-motion 12；数据层 Prisma 7 + SQLite；图像与视频处理用 sharp 和 ffmpeg；桌面端 Electron 41，内嵌 Next server，照片和视频作为 extraResources 外置，不塞进 asar。

## 一键启动

`start-site.cmd` 会判断磁盘速度选择 dev 或 prod 模式、避让占用端口、自动安装依赖、生成 Prisma Client、补 `.env`、预热图片缓存并打开浏览器。运行中按 `R` 重启、`S` 停止、`Q` 关窗留服。

## 边界

这是家庭自用工具，在线 Demo 为静态只读；真实相册需要本地运行。项目在慢盘上提供了零填充损坏自检脚本，启动器也会预检 `node_modules` 完整性。
