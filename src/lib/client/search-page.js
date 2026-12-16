const form = document.querySelector('.search-box');
const input = document.querySelector('#search-input');
const status = document.querySelector('[data-search-status]');
const results = document.querySelector('[data-search-results]');
const params = new URLSearchParams(window.location.search);
const initialQuery = params.get('q') ?? '';
let items = [];

// 三类内容的展示差异集中在这里，渲染时只查表，不再散落 if。
const TYPE_META = {
  post: { label: '', external: false },
  work: { label: '作品', external: false },
  repo: { label: '开源项目', external: true },
};

const normalize = (value) => value.trim().toLowerCase();

const renderIdle = () => {
  const counts = items.reduce((acc, item) => {
    acc[item.type] = (acc[item.type] ?? 0) + 1;
    return acc;
  }, {});
  const parts = [];
  if (counts.post) parts.push(`${counts.post} 篇文章`);
  if (counts.work) parts.push(`${counts.work} 个作品`);
  if (counts.repo) parts.push(`${counts.repo} 个开源项目`);
  status.textContent = parts.length
    ? `已索引 ${parts.join(' · ')}（含文章正文）。`
    : '索引为空。';
  results.replaceChildren();
};

const renderResults = (query) => {
  const normalizedQuery = normalize(query);

  if (!normalizedQuery) {
    renderIdle();
    return;
  }

  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  const matches = items
    .map((item) => ({
      item,
      score: terms.reduce((score, term) => {
        // 标题命中权重最高；分类次之；标签再次；正文全文兜底。
        if (item.title.toLowerCase().includes(term)) return score + 4;
        if ((item.category ?? '').toLowerCase().includes(term)) return score + 3;
        if ((item.tags ?? []).join(' ').toLowerCase().includes(term)) return score + 2;
        if (item.text.includes(term)) return score + 1;
        return score;
      }, 0),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title, 'zh-CN'));

  status.textContent = matches.length
    ? `找到 ${matches.length} 条相关内容。`
    : '没有找到匹配内容。';

  // Build result rows with DOM APIs so every field is inserted as text.
  // (No HTML string concatenation: a forgotten escape can no longer become XSS.)
  results.replaceChildren();
  matches.forEach(({ item }) => {
    const meta = TYPE_META[item.type] ?? TYPE_META.post;

    const article = document.createElement('article');
    article.className = 'post-row post-row--plain is-revealed';

    const link = document.createElement('a');
    link.href = item.url;
    if (meta.external) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }

    const main = document.createElement('div');
    main.className = 'post-row__main';

    const metaRow = document.createElement('div');
    metaRow.className = 'post-meta';
    if (meta.label) {
      const badge = document.createElement('span');
      badge.className = 'search-type';
      badge.textContent = meta.label;
      metaRow.append(badge);
    }
    [item.category, item.date].filter(Boolean).forEach((value) => {
      const span = document.createElement('span');
      span.textContent = value;
      metaRow.append(span);
    });
    main.append(metaRow);

    const heading = document.createElement('h3');
    heading.textContent = item.title;
    main.append(heading);

    if (item.description) {
      const paragraph = document.createElement('p');
      paragraph.textContent = item.description;
      main.append(paragraph);
    }

    const tags = item.tags ?? [];
    if (tags.length > 0) {
      const tagList = document.createElement('div');
      tagList.className = 'tag-list';
      tagList.setAttribute('aria-label', '标签');
      tags.slice(0, 4).forEach((tag) => {
        const span = document.createElement('span');
        span.textContent = tag;
        tagList.append(span);
      });
      main.append(tagList);
    }

    link.append(main);
    article.append(link);
    results.append(article);
  });
};

const syncUrl = (query) => {
  const nextUrl = new URL(window.location.href);

  if (query) {
    nextUrl.searchParams.set('q', query);
  } else {
    nextUrl.searchParams.delete('q');
  }

  window.history.replaceState({}, '', nextUrl);
};

const runSearch = () => {
  const query = input.value.trim();
  syncUrl(query);
  renderResults(query);
};

form.addEventListener('submit', (event) => {
  event.preventDefault();
  runSearch();
});

input.addEventListener('input', runSearch);

input.value = initialQuery;

fetch('/search.json')
  .then((response) => response.json())
  .then((data) => {
    items = data;
    renderResults(input.value);
  })
  .catch(() => {
    status.textContent = '搜索索引加载失败。';
  });
