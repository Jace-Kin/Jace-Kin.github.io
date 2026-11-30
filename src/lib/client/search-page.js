const form = document.querySelector('.search-box');
const input = document.querySelector('#search-input');
const status = document.querySelector('[data-search-status]');
const results = document.querySelector('[data-search-results]');
const params = new URLSearchParams(window.location.search);
const initialQuery = params.get('q') ?? '';
let posts = [];

const normalize = (value) => value.trim().toLowerCase();

const renderIdle = () => {
  status.textContent = `已索引 ${posts.length} 篇文章。`;
  results.replaceChildren();
};

const renderResults = (query) => {
  const normalizedQuery = normalize(query);

  if (!normalizedQuery) {
    renderIdle();
    return;
  }

  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  const matches = posts
    .map((post) => ({
      post,
      score: terms.reduce((score, term) => {
        if (post.title.toLowerCase().includes(term)) return score + 4;
        if (post.category.toLowerCase().includes(term)) return score + 3;
        if (post.tags.join(' ').toLowerCase().includes(term)) return score + 2;
        if (post.text.includes(term)) return score + 1;
        return score;
      }, 0),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.post.title.localeCompare(b.post.title, 'zh-CN'));

  status.textContent = matches.length
    ? `找到 ${matches.length} 篇相关文章。`
    : '没有找到匹配文章。';

  // Build result rows with DOM APIs so every field is inserted as text.
  // (No HTML string concatenation: a forgotten escape can no longer become XSS.)
  results.replaceChildren();
  matches.forEach(({ post }) => {
    const article = document.createElement('article');
    article.className = 'post-row post-row--plain is-revealed';

    const link = document.createElement('a');
    link.href = post.url;

    const main = document.createElement('div');
    main.className = 'post-row__main';

    const meta = document.createElement('div');
    meta.className = 'post-meta';
    [post.category, post.date].filter(Boolean).forEach((value) => {
      const span = document.createElement('span');
      span.textContent = value;
      meta.append(span);
    });
    main.append(meta);

    const heading = document.createElement('h3');
    heading.textContent = post.title;
    main.append(heading);

    if (post.description) {
      const paragraph = document.createElement('p');
      paragraph.textContent = post.description;
      main.append(paragraph);
    }

    const tags = post.tags ?? [];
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
  .then((items) => {
    posts = items;
    renderResults(input.value);
  })
  .catch(() => {
    status.textContent = '搜索索引加载失败。';
  });
