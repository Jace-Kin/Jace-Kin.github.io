---
# 作品 entry 示例。复制这个文件改个名字（文件名就是 URL 里的 slug）。
#
# 访问路径：/works/<文件名>/  例如 example-private-project.md → /works/example-private-project/
# draft: true 时不出现在列表、也不生成详情页。写完改成 false 即可发布。
#
# 下面这段注释不会进入正文；正文从第二行的 --- 之后开始写。
title: 示例：私有项目标题
summary: 一句话说明这个项目解决什么问题。列表卡片显示这一段。
status: 进行中
year: 2026
date: 2026-01-01
tags:
  - 示例
  - 可删除
# 封面放在 public/works/ 下，例如 public/works/example.jpg → /works/example.jpg
# 建议 16:10，尺寸 1280×800 以上。没有封面会显示占位图标。
cover: /works/example.jpg
# 卡片上的要点，3 条左右最整齐
highlights:
  - 做了什么
  - 解决了什么
  - 用了什么技术
# 外链按钮。icon 可选：globe / github / download / arrow-up-right
links:
  - label: 查看演示
    href: https://example.com
    icon: globe
# 可选：演示视频（只放行 http/https 的直链或嵌入地址）
# video: https://example.com/demo.mp4
# 可选：图集，配合正文里的截图
# gallery:
#   - /works/example-shot-1.jpg
#   - /works/example-shot-2.jpg
draft: true
---

## 背景

这个项目为什么存在、当时遇到什么问题。

## 做法

关键决策和技术选型。可以写代码：

```js
console.log('Markdown 正文复用文章那套渲染管线：消毒、高亮、标题锚点都在');
```

## 结果

上线后的实际效果、数据、或者踩到的坑。
