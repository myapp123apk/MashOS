import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, isSafeHttpUrl, refreshIcons } from '../core/utils.ts';

const SAVED_KEY = 'mash_wikipedia_saved_v1';
const HISTORY_KEY = 'mash_wikipedia_history_v1';
const LANG_KEY = 'mash_wikipedia_lang_v1';

const LANGUAGES: Array<{ code: string; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
  { code: 'pt', label: 'Português' },
  { code: 'ja', label: '日本語' },
  { code: 'hi', label: 'हिन्दी' }
];

const QUICK_TOPICS = [
  'Science',
  'History',
  'Space exploration',
  'Technology',
  'Geography',
  'Art',
  'Mathematics',
  'Philosophy'
];

type ViewMode = 'home' | 'article' | 'search' | 'saved';

interface NavEntry {
  mode: ViewMode;
  title?: string;
  query?: string;
  lang: string;
}

interface SavedArticle {
  title: string;
  lang: string;
  description?: string;
  thumbnail?: string;
  savedAt: number;
}

interface HistoryEntry {
  title: string;
  lang: string;
  description?: string;
  visitedAt: number;
}

interface SuggestionItem {
  title: string;
  description?: string;
  thumbnail?: string;
}

interface FeaturedData {
  tfa?: {
    title: string;
    displayTitle: string;
    extract: string;
    description?: string;
    thumbnail?: string;
  };
  mostread: Array<{
    title: string;
    displayTitle: string;
    description?: string;
    thumbnail?: string;
    views?: number;
  }>;
  onthisday: Array<{
    year?: number;
    text: string;
    pageTitle?: string;
  }>;
}

interface TocItem {
  index: string;
  level: number;
  line: string;
  anchor: string;
}

interface WikiState {
  lang: string;
  mode: ViewMode;
  currentTitle: string;
  currentDisplayTitle: string;
  currentDescription: string;
  currentThumbnail: string;
  currentArticleHtml: string;
  currentToc: TocItem[];
  currentQuery: string;
  searchResults: Array<{ title: string; snippet: string; wordcount?: number }>;
  featured: FeaturedData | null;
  featuredLang: string;
  featuredLoading: boolean;
  loading: boolean;
  error: string | null;
  navStack: NavEntry[];
  navIndex: number;
  saved: SavedArticle[];
  history: HistoryEntry[];
  suggestTimer: number | null;
  fetchToken: number;
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch { /* ignore quota errors */ }
}

const storedLang = (() => {
  try {
    const val = localStorage.getItem(LANG_KEY);
    if (val && LANGUAGES.some(l => l.code === val)) return val;
  } catch { /* ignore */ }
  return 'en';
})();

const state: WikiState = {
  lang: storedLang,
  mode: 'home',
  currentTitle: '',
  currentDisplayTitle: '',
  currentDescription: '',
  currentThumbnail: '',
  currentArticleHtml: '',
  currentToc: [],
  currentQuery: '',
  searchResults: [],
  featured: null,
  featuredLang: '',
  featuredLoading: false,
  loading: false,
  error: null,
  navStack: [{ mode: 'home', lang: storedLang }],
  navIndex: 0,
  saved: loadJson<SavedArticle[]>(SAVED_KEY, []),
  history: loadJson<HistoryEntry[]>(HISTORY_KEY, []),
  suggestTimer: null,
  fetchToken: 0
};

function sanitizeWikiUrl(raw: string | null): string | null {
  if (!raw) return null;
  let url = raw.trim();
  if (!url) return null;
  if (url.startsWith('//')) url = `https:${url}`;
  if (/^https?:\/\//i.test(url) && isSafeHttpUrl(url)) return url;
  return null;
}

function stripTags(html: string): string {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  return (doc.body.textContent || '').trim();
}

function extractWikiTitleFromInput(input: string): { lang?: string; title?: string; query?: string } {
  const trimmed = (input || '').trim();
  if (!trimmed) return {};
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      const match = parsed.hostname.match(/^([a-z-]+)\.(?:m\.)?wikipedia\.org$/i);
      if (match) {
        const lang = match[1].toLowerCase();
        const wikiPath = parsed.pathname.match(/^\/wiki\/(.+)$/);
        if (wikiPath) {
          return {
            lang: LANGUAGES.some(l => l.code === lang) ? lang : state.lang,
            title: decodeURIComponent(wikiPath[1].replace(/_/g, ' '))
          };
        }
        const searchQ = parsed.searchParams.get('search') || parsed.searchParams.get('q');
        if (searchQ) return { lang: LANGUAGES.some(l => l.code === lang) ? lang : state.lang, query: searchQ };
        return { lang: LANGUAGES.some(l => l.code === lang) ? lang : state.lang };
      }
      const q = parsed.searchParams.get('q') || parsed.searchParams.get('search');
      if (q) return { query: q };
      return { query: parsed.hostname.replace(/^www\./, '') };
    }
  } catch { /* fall through */ }
  return { query: trimmed };
}

function sanitizeArticleHtml(rawHtml: string, lang: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  const root = doc.body.querySelector('.mw-parser-output') || doc.body;

  // Strip executable, embedded, or noisy Wikipedia UI nodes
  const removeSelectors = [
    'script',
    'style',
    'iframe',
    'object',
    'embed',
    'form',
    'input',
    'button',
    'meta',
    'link',
    'noscript',
    '.mw-editsection',
    '.mw-empty-elt',
    '.navbox',
    '.vertical-navbox',
    '.sistersitebox',
    '.metadata',
    '.ambox',
    '.shortdescription',
    '.hatnote .noprint',
    '.mw-jump-link',
    '#toc',
    '.toc',
    '.mw-authority-control',
    '.portal-bar'
  ];
  for (const sel of removeSelectors) {
    root.querySelectorAll(sel).forEach(el => el.remove());
  }

  // Strip inline event handlers and risky attributes
  root.querySelectorAll('*').forEach(el => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || name === 'srcset' || name === 'style') {
        el.removeAttribute(attr.name);
      }
    }
  });

  // Normalize image sources safely
  root.querySelectorAll('img').forEach(img => {
    const cleanSrc = sanitizeWikiUrl(img.getAttribute('src'));
    if (!cleanSrc) {
      img.remove();
      return;
    }
    img.setAttribute('src', cleanSrc);
    img.setAttribute('loading', 'lazy');
    img.setAttribute('decoding', 'async');
    img.setAttribute('referrerpolicy', 'no-referrer');
  });

  // Rewire links: /wiki/* opens internally inside MashOS Wikipedia
  root.querySelectorAll('a').forEach(a => {
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#')) {
      a.setAttribute('data-wiki-anchor', href.slice(1));
      a.setAttribute('href', '#');
      return;
    }
    const wikiMatch = href.match(/^\/wiki\/([^#?]+)(?:#(.+))?$/);
    if (wikiMatch) {
      const target = decodeURIComponent(wikiMatch[1]);
      if (/^(File|Special|Help|Wikipedia|Category|Template|Talk|Portal):/i.test(target)) {
        a.setAttribute('href', `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(target)}`);
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      } else {
        a.setAttribute('data-wiki-title', target.replace(/_/g, ' '));
        a.setAttribute('href', '#');
      }
      return;
    }
    const cleanHref = sanitizeWikiUrl(href);
    if (cleanHref) {
      a.setAttribute('href', cleanHref);
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    } else {
      a.removeAttribute('href');
    }
  });

  // Wrap wide tables for clean horizontal scrolling
  root.querySelectorAll('table').forEach(table => {
    if (table.parentElement?.classList.contains('mw-table-scroll')) return;
    const wrapper = doc.createElement('div');
    wrapper.className = 'mw-table-scroll';
    table.replaceWith(wrapper);
    wrapper.appendChild(table);
  });

  return root.innerHTML;
}

function getArticleWebUrl(lang: string, title: string): string {
  if (!title) return `https://${lang}.wikipedia.org/`;
  return `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
}

function isSaved(lang: string, title: string): boolean {
  return state.saved.some(s => s.lang === lang && s.title.toLowerCase() === title.toLowerCase());
}

function syncWindowTitle(): void {
  const winEl = document.getElementById('win-browser');
  const titleSpan = winEl?.querySelector('.window-header > span > span:first-of-type');
  if (titleSpan) {
    const label =
      state.mode === 'article' && state.currentDisplayTitle
        ? `${state.currentDisplayTitle} — Wikipedia`
        : state.mode === 'search' && state.currentQuery
          ? `Search: ${state.currentQuery} — Wikipedia`
          : state.mode === 'saved'
            ? 'Saved — Wikipedia'
            : 'Wikipedia';
    titleSpan.textContent = label.slice(0, 56);
  }
}

export const browserApp: AppDefinition = {
  id: 'browser',
  name: 'Wikipedia',
  icon: 'book-open',
  width: '1080px',
  height: '720px',

  render() {
    return `
      <div id="mash-wiki-root" class="mash-wiki">
        <header class="mwiki-header">
          <div class="mwiki-brand-group">
            <button type="button" class="mwiki-brand" onclick="window.MashWikiCtrl.goHome()" title="Wikipedia Home">
              <span class="mwiki-glyph">W</span>
              <span class="mwiki-wordmark">Wikipedia</span>
            </button>
            <div class="mwiki-nav-btns">
              <button id="mwiki-btn-back" type="button" class="mwiki-icon-btn" onclick="window.MashWikiCtrl.back()" title="Back">
                <i data-lucide="arrow-left" class="w-4 h-4"></i>
              </button>
              <button id="mwiki-btn-forward" type="button" class="mwiki-icon-btn" onclick="window.MashWikiCtrl.forward()" title="Forward">
                <i data-lucide="arrow-right" class="w-4 h-4"></i>
              </button>
            </div>
          </div>

          <div class="mwiki-search-wrap">
            <form class="mwiki-search-form" onsubmit="event.preventDefault(); window.MashWikiCtrl.submitSearch(document.getElementById('mwiki-search-input')?.value || '');">
              <i data-lucide="search" class="w-4 h-4 mwiki-search-icon"></i>
              <input
                id="mwiki-search-input"
                type="text"
                autocomplete="off"
                spellcheck="false"
                placeholder="Search Wikipedia articles..."
                class="mwiki-search-input"
              />
              <button type="submit" class="mwiki-search-btn">Search</button>
            </form>
            <div id="mwiki-suggest-box" class="mwiki-suggest-box hidden"></div>
          </div>

          <div class="mwiki-actions">
            <select id="mwiki-lang-select" class="mwiki-lang-select" aria-label="Language" onchange="window.MashWikiCtrl.setLang(this.value)">
              ${LANGUAGES.map(l => `<option value="${l.code}"${l.code === state.lang ? ' selected' : ''}>${escapeHTML(l.label)}</option>`).join('')}
            </select>
            <button type="button" class="mwiki-icon-btn" onclick="window.MashWikiCtrl.random()" title="Random article">
              <i data-lucide="shuffle" class="w-4 h-4"></i>
            </button>
            <button id="mwiki-btn-saved" type="button" class="mwiki-icon-btn" onclick="window.MashWikiCtrl.openSaved()" title="Saved & History">
              <i data-lucide="bookmark" class="w-4 h-4"></i>
            </button>
            <button type="button" class="mwiki-icon-btn" onclick="window.MashWikiCtrl.openExternal()" title="Open on wikipedia.org">
              <i data-lucide="external-link" class="w-4 h-4"></i>
            </button>
          </div>
        </header>

        <main id="mwiki-body" class="mwiki-body"></main>
      </div>
    `;
  },

  onMount() {
    const bodyEl = () => document.getElementById('mwiki-body');
    const searchInput = () => document.getElementById('mwiki-search-input') as HTMLInputElement | null;
    const suggestBox = () => document.getElementById('mwiki-suggest-box');

    const hideSuggestions = () => {
      const box = suggestBox();
      if (box) {
        box.classList.add('hidden');
        box.innerHTML = '';
      }
    };

    const updateNavButtons = () => {
      const backBtn = document.getElementById('mwiki-btn-back') as HTMLButtonElement | null;
      const fwdBtn = document.getElementById('mwiki-btn-forward') as HTMLButtonElement | null;
      const savedBtn = document.getElementById('mwiki-btn-saved');
      if (backBtn) backBtn.disabled = state.navIndex <= 0;
      if (fwdBtn) fwdBtn.disabled = state.navIndex >= state.navStack.length - 1;
      savedBtn?.classList.toggle('is-active', state.mode === 'saved');
      syncWindowTitle();
    };

    const pushHistory = (entry: NavEntry) => {
      const cur = state.navStack[state.navIndex];
      if (
        cur &&
        cur.mode === entry.mode &&
        cur.lang === entry.lang &&
        (cur.title || '') === (entry.title || '') &&
        (cur.query || '') === (entry.query || '')
      ) {
        return;
      }
      state.navStack = state.navStack.slice(0, state.navIndex + 1);
      state.navStack.push(entry);
      if (state.navStack.length > 50) state.navStack.shift();
      state.navIndex = state.navStack.length - 1;
    };

    const recordReadHistory = (title: string, lang: string, description?: string) => {
      const clean = title.trim();
      if (!clean) return;
      state.history = [
        { title: clean, lang, description, visitedAt: Date.now() },
        ...state.history.filter(h => !(h.lang === lang && h.title.toLowerCase() === clean.toLowerCase()))
      ].slice(0, 40);
      saveJson(HISTORY_KEY, state.history);
    };

    const renderView = () => {
      const container = bodyEl();
      if (!container) return;
      updateNavButtons();

      if (state.loading) {
        container.innerHTML = `
          <div class="mwiki-center-state">
            <div class="mwiki-spinner"></div>
            <p>Loading from Wikipedia...</p>
          </div>
        `;
        return;
      }

      if (state.error) {
        container.innerHTML = `
          <div class="mwiki-center-state">
            <div class="mwiki-error-card">
              <i data-lucide="alert-circle" class="w-6 h-6 text-amber-400"></i>
              <h3>Could not load Wikipedia content</h3>
              <p>${escapeHTML(state.error)}</p>
              <button type="button" class="mwiki-btn-primary" onclick="window.MashWikiCtrl.goHome()">Back to Home</button>
            </div>
          </div>
        `;
        refreshIcons(container);
        return;
      }

      if (state.mode === 'home') {
        const f = state.featured;
        const langLabel = LANGUAGES.find(l => l.code === state.lang)?.label || state.lang;
        container.innerHTML = `
          <div class="mwiki-container">
            <section class="mwiki-hero">
              <div class="mwiki-hero-mark">W</div>
              <div>
                <h1>Wikipedia</h1>
                <p>The free encyclopedia — ${escapeHTML(langLabel)}</p>
              </div>
              <div class="mwiki-topics">
                ${QUICK_TOPICS.map(t => `<button type="button" class="mwiki-chip" onclick="window.MashWikiCtrl.openArticle(${escapeHTML(JSON.stringify(t))})">${escapeHTML(t)}</button>`).join('')}
              </div>
            </section>

            ${state.featuredLoading ? `
              <div class="mwiki-inline-loading"><div class="mwiki-spinner"></div><span>Loading today's featured articles...</span></div>
            ` : ''}

            ${f?.tfa ? `
              <section class="mwiki-section">
                <h2 class="mwiki-section-title"><i data-lucide="sparkles" class="w-4 h-4"></i> Today's Featured Article</h2>
                <article class="mwiki-featured-card" onclick="window.MashWikiCtrl.openArticle(${escapeHTML(JSON.stringify(f.tfa.title))})">
                  ${f.tfa.thumbnail ? `<img src="${escapeHTML(f.tfa.thumbnail)}" alt="${escapeHTML(f.tfa.displayTitle)}" class="mwiki-featured-img" loading="lazy" />` : ''}
                  <div class="mwiki-featured-copy">
                    <h3>${escapeHTML(f.tfa.displayTitle)}</h3>
                    ${f.tfa.description ? `<span class="mwiki-subtitle">${escapeHTML(f.tfa.description)}</span>` : ''}
                    <p>${escapeHTML(f.tfa.extract)}</p>
                    <span class="mwiki-read-link">Read article →</span>
                  </div>
                </article>
              </section>
            ` : ''}

            ${f?.mostread?.length ? `
              <section class="mwiki-section">
                <h2 class="mwiki-section-title"><i data-lucide="trending-up" class="w-4 h-4"></i> Trending Today</h2>
                <div class="mwiki-grid">
                  ${f.mostread.slice(0, 6).map(item => `
                    <article class="mwiki-card" onclick="window.MashWikiCtrl.openArticle(${escapeHTML(JSON.stringify(item.title))})">
                      ${item.thumbnail ? `<img src="${escapeHTML(item.thumbnail)}" alt="${escapeHTML(item.displayTitle)}" class="mwiki-card-img" loading="lazy" />` : `<div class="mwiki-card-img mwiki-card-placeholder">W</div>`}
                      <div class="mwiki-card-body">
                        <h4>${escapeHTML(item.displayTitle)}</h4>
                        ${item.description ? `<p>${escapeHTML(item.description)}</p>` : ''}
                      </div>
                    </article>
                  `).join('')}
                </div>
              </section>
            ` : ''}

            ${f?.onthisday?.length ? `
              <section class="mwiki-section">
                <h2 class="mwiki-section-title"><i data-lucide="calendar" class="w-4 h-4"></i> On This Day</h2>
                <div class="mwiki-otd-list">
                  ${f.onthisday.slice(0, 5).map(ev => `
                    <div class="mwiki-otd-item"${ev.pageTitle ? ` onclick="window.MashWikiCtrl.openArticle(${escapeHTML(JSON.stringify(ev.pageTitle))})"` : ''}>
                      ${ev.year ? `<span class="mwiki-otd-year">${escapeHTML(String(ev.year))}</span>` : ''}
                      <span class="mwiki-otd-text">${escapeHTML(ev.text)}</span>
                    </div>
                  `).join('')}
                </div>
              </section>
            ` : ''}
          </div>
        `;
        refreshIcons(container);
        return;
      }

      if (state.mode === 'search') {
        container.innerHTML = `
          <div class="mwiki-container">
            <div class="mwiki-page-head">
              <h1>Search results for “${escapeHTML(state.currentQuery)}”</h1>
              <span class="mwiki-meta">${state.searchResults.length} results</span>
            </div>
            ${state.searchResults.length === 0 ? `
              <p class="mwiki-empty">No matching Wikipedia articles found. Try a different spelling or topic.</p>
            ` : `
              <div class="mwiki-results-list">
                ${state.searchResults.map(r => `
                  <article class="mwiki-result-item" onclick="window.MashWikiCtrl.openArticle(${escapeHTML(JSON.stringify(r.title))})">
                    <h3>${escapeHTML(r.title)}</h3>
                    <p>${escapeHTML(r.snippet)}…</p>
                  </article>
                `).join('')}
              </div>
            `}
          </div>
        `;
        return;
      }

      if (state.mode === 'saved') {
        container.innerHTML = `
          <div class="mwiki-container">
            <div class="mwiki-page-head">
              <h1>Saved Articles &amp; History</h1>
              ${state.history.length ? `<button type="button" class="mwiki-btn-ghost" onclick="window.MashWikiCtrl.clearHistory()">Clear history</button>` : ''}
            </div>

            <section class="mwiki-section">
              <h2 class="mwiki-section-title"><i data-lucide="bookmark" class="w-4 h-4"></i> Saved (${state.saved.length})</h2>
              ${state.saved.length === 0 ? `<p class="mwiki-empty">Bookmark any article to keep it here for quick access.</p>` : `
                <div class="mwiki-results-list">
                  ${state.saved.map(s => `
                    <article class="mwiki-result-item mwiki-saved-row">
                      <div class="mwiki-saved-main" onclick="window.MashWikiCtrl.openArticle(${escapeHTML(JSON.stringify(s.title))}, ${escapeHTML(JSON.stringify(s.lang))})">
                        <h3>${escapeHTML(s.title)} <span class="mwiki-lang-tag">${escapeHTML(s.lang.toUpperCase())}</span></h3>
                        ${s.description ? `<p>${escapeHTML(s.description)}</p>` : ''}
                      </div>
                      <button type="button" class="mwiki-icon-btn" title="Remove saved" onclick="window.MashWikiCtrl.toggleSave(${escapeHTML(JSON.stringify(s.title))}, ${escapeHTML(JSON.stringify(s.lang))})">
                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                      </button>
                    </article>
                  `).join('')}
                </div>
              `}
            </section>

            <section class="mwiki-section">
              <h2 class="mwiki-section-title"><i data-lucide="clock" class="w-4 h-4"></i> Recently Read</h2>
              ${state.history.length === 0 ? `<p class="mwiki-empty">Articles you open will appear here.</p>` : `
                <div class="mwiki-results-list">
                  ${state.history.map(h => `
                    <article class="mwiki-result-item" onclick="window.MashWikiCtrl.openArticle(${escapeHTML(JSON.stringify(h.title))}, ${escapeHTML(JSON.stringify(h.lang))})">
                      <h3>${escapeHTML(h.title)} <span class="mwiki-lang-tag">${escapeHTML(h.lang.toUpperCase())}</span></h3>
                      ${h.description ? `<p>${escapeHTML(h.description)}</p>` : ''}
                    </article>
                  `).join('')}
                </div>
              `}
            </section>
          </div>
        `;
        refreshIcons(container);
        return;
      }

      // Article Reader mode
      const saved = isSaved(state.lang, state.currentTitle);
      container.innerHTML = `
        <div class="mwiki-article-layout">
          ${state.currentToc.length > 1 ? `
            <aside class="mwiki-toc">
              <div class="mwiki-toc-title">Contents</div>
              <nav>
                <a href="#" data-wiki-anchor="__top">Introduction</a>
                ${state.currentToc
                  .filter(t => t.level <= 3)
                  .map(t => `<a href="#" class="level-${Math.min(3, Math.max(1, t.level))}" data-wiki-anchor="${escapeHTML(t.anchor)}">${escapeHTML(t.line)}</a>`)
                  .join('')}
              </nav>
            </aside>
          ` : ''}

          <article id="mwiki-article-top" class="mwiki-article-main">
            <div class="mwiki-article-header">
              <div class="mwiki-article-heading">
                <h1>${escapeHTML(state.currentDisplayTitle || state.currentTitle)}</h1>
                ${state.currentDescription ? `<p class="mwiki-article-desc">${escapeHTML(state.currentDescription)}</p>` : ''}
              </div>
              <div class="mwiki-article-tools">
                <button type="button" class="mwiki-btn-ghost${saved ? ' is-saved' : ''}" onclick="window.MashWikiCtrl.toggleSave()">
                  <i data-lucide="bookmark" class="w-4 h-4"></i>
                  <span>${saved ? 'Saved' : 'Save'}</span>
                </button>
                <button type="button" class="mwiki-btn-ghost" onclick="window.MashWikiCtrl.openExternal()">
                  <i data-lucide="external-link" class="w-4 h-4"></i>
                  <span>Web</span>
                </button>
              </div>
            </div>

            <div class="mwiki-prose" id="mwiki-prose">${state.currentArticleHtml}</div>
          </article>
        </div>
      `;

      // Bind internal Wikipedia links & TOC anchor jumps inside the sanitized article
      container.querySelectorAll('[data-wiki-title]').forEach(el => {
        el.addEventListener('click', ev => {
          ev.preventDefault();
          const title = el.getAttribute('data-wiki-title');
          if (title) void ctrl.openArticle(title);
        });
      });
      container.querySelectorAll('[data-wiki-anchor]').forEach(el => {
        el.addEventListener('click', ev => {
          ev.preventDefault();
          const anchor = el.getAttribute('data-wiki-anchor');
          if (!anchor || anchor === '__top') {
            bodyEl()?.scrollTo({ top: 0, behavior: 'smooth' });
            return;
          }
          const target = document.getElementById(anchor) || container.querySelector(`[id="${CSS.escape(anchor)}"]`);
          target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      });

      refreshIcons(container);
      container.scrollTop = 0;
    };

    const loadFeatured = async () => {
      if (state.featured && state.featuredLang === state.lang) return;
      state.featuredLoading = true;
      if (state.mode === 'home') renderView();

      const now = new Date();
      const yyyy = now.getUTCFullYear();
      const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(now.getUTCDate()).padStart(2, '0');
      const token = state.fetchToken;

      try {
        const res = await fetch(`https://${state.lang}.wikipedia.org/api/rest_v1/feed/featured/${yyyy}/${mm}/${dd}`);
        if (!res.ok) throw new Error('Featured feed unavailable');
        const data = await res.json();
        if (token !== state.fetchToken) return;

        const tfa = data?.tfa
          ? {
              title: String(data.tfa.titles?.canonical || data.tfa.title || '').replace(/_/g, ' '),
              displayTitle: String(data.tfa.titles?.normalized || data.tfa.title || ''),
              extract: String(data.tfa.extract || ''),
              description: typeof data.tfa.description === 'string' ? data.tfa.description : undefined,
              thumbnail: sanitizeWikiUrl(data.tfa.thumbnail?.source || null) || undefined
            }
          : undefined;

        const mostread = Array.isArray(data?.mostread?.articles)
          ? data.mostread.articles.slice(0, 8).map((a: any) => ({
              title: String(a.titles?.canonical || a.title || '').replace(/_/g, ' '),
              displayTitle: String(a.titles?.normalized || a.title || ''),
              description: typeof a.description === 'string' ? a.description : undefined,
              thumbnail: sanitizeWikiUrl(a.thumbnail?.source || null) || undefined,
              views: typeof a.views === 'number' ? a.views : undefined
            }))
          : [];

        const onthisday = Array.isArray(data?.onthisday)
          ? data.onthisday.slice(0, 6).map((e: any) => ({
              year: typeof e.year === 'number' ? e.year : undefined,
              text: String(e.text || ''),
              pageTitle: e.pages?.[0]?.titles?.canonical
                ? String(e.pages[0].titles.canonical).replace(/_/g, ' ')
                : undefined
            }))
          : [];

        state.featured = { tfa, mostread, onthisday };
        state.featuredLang = state.lang;
      } catch {
        // Keep home clean even if a language has no featured feed endpoint
        state.featured = { mostread: [], onthisday: [] };
        state.featuredLang = state.lang;
      } finally {
        state.featuredLoading = false;
        if (state.mode === 'home') renderView();
      }
    };

    const fetchSuggestions = async (query: string) => {
      const q = query.trim();
      const box = suggestBox();
      if (!box) return;
      if (q.length < 2) {
        hideSuggestions();
        return;
      }
      try {
        const url = `https://${state.lang}.wikipedia.org/w/api.php?action=query&generator=prefixsearch&gpssearch=${encodeURIComponent(q)}&gpslimit=7&prop=pageimages|description&piprop=thumbnail&pithumbsize=80&format=json&origin=*`;
        const res = await fetch(url);
        if (!res.ok) return;
        const data = await res.json();
        const pages = Object.values(data?.query?.pages || {}) as any[];
        pages.sort((a, b) => (a.index || 0) - (b.index || 0));
        const items: SuggestionItem[] = pages.map(p => ({
          title: String(p.title || ''),
          description: typeof p.description === 'string' ? p.description : undefined,
          thumbnail: sanitizeWikiUrl(p.thumbnail?.source || null) || undefined
        }));
        if (items.length === 0) {
          hideSuggestions();
          return;
        }
        box.innerHTML = items
          .map(
            it => `
              <button type="button" class="mwiki-suggest-item" data-title="${escapeHTML(it.title)}">
                ${it.thumbnail ? `<img src="${escapeHTML(it.thumbnail)}" alt="" />` : `<span class="mwiki-suggest-ph">W</span>`}
                <span class="mwiki-suggest-text">
                  <strong>${escapeHTML(it.title)}</strong>
                  ${it.description ? `<small>${escapeHTML(it.description)}</small>` : ''}
                </span>
              </button>
            `
          )
          .join('');
        box.classList.remove('hidden');
        box.querySelectorAll('.mwiki-suggest-item').forEach(btn => {
          btn.addEventListener('mousedown', ev => {
            ev.preventDefault();
            const title = btn.getAttribute('data-title');
            if (title) {
              hideSuggestions();
              void ctrl.openArticle(title);
            }
          });
        });
      } catch {
        hideSuggestions();
      }
    };

    const ctrl = {
      goHome(recordHistory = true) {
        hideSuggestions();
        state.mode = 'home';
        state.error = null;
        state.loading = false;
        if (recordHistory) pushHistory({ mode: 'home', lang: state.lang });
        const input = searchInput();
        if (input) input.value = '';
        renderView();
        void loadFeatured();
      },

      setLang(nextLang: string) {
        if (!LANGUAGES.some(l => l.code === nextLang)) return;
        state.lang = nextLang;
        try { localStorage.setItem(LANG_KEY, nextLang); } catch { /* ignore */ }
        const sel = document.getElementById('mwiki-lang-select') as HTMLSelectElement | null;
        if (sel && sel.value !== nextLang) sel.value = nextLang;
        state.featured = null;
        state.featuredLang = '';
        if (state.mode === 'search' && state.currentQuery) {
          void this.submitSearch(state.currentQuery);
        } else {
          this.goHome();
        }
      },

      async openArticle(title: string, langOverride?: string, recordHistory = true) {
        const cleanTitle = (title || '').trim();
        if (!cleanTitle) {
          this.goHome();
          return;
        }
        hideSuggestions();
        if (langOverride && LANGUAGES.some(l => l.code === langOverride)) {
          state.lang = langOverride;
          const sel = document.getElementById('mwiki-lang-select') as HTMLSelectElement | null;
          if (sel) sel.value = langOverride;
        }

        const myToken = ++state.fetchToken;
        state.mode = 'article';
        state.currentTitle = cleanTitle;
        state.loading = true;
        state.error = null;
        const input = searchInput();
        if (input) input.value = cleanTitle;
        if (recordHistory) pushHistory({ mode: 'article', title: cleanTitle, lang: state.lang });
        renderView();

        try {
          const lang = state.lang;
          const [summaryResp, parseResp] = await Promise.all([
            fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(cleanTitle.replace(/ /g, '_'))}`).then(r => (r.ok ? r.json() : null)).catch(() => null),
            fetch(`https://${lang}.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(cleanTitle)}&prop=text|sections|displaytitle&format=json&origin=*&redirects=1`).then(r => {
              if (!r.ok) throw new Error(`Wikipedia returned ${r.status}`);
              return r.json();
            })
          ]);

          if (myToken !== state.fetchToken) return;

          if (parseResp?.error) {
            // Fall back to search if exact article title doesn't exist
            await this.submitSearch(cleanTitle, false);
            return;
          }

          const parse = parseResp?.parse;
          const resolvedTitle = String(parse?.title || summaryResp?.titles?.normalized || cleanTitle);
          const displayTitle = stripTags(String(parse?.displaytitle || resolvedTitle)) || resolvedTitle;
          const rawHtml = String(parse?.text?.['*'] || '');
          const sections: TocItem[] = Array.isArray(parse?.sections)
            ? parse.sections.map((s: any) => ({
                index: String(s.index || ''),
                level: Number(s.toclevel || 1),
                line: stripTags(String(s.line || '')),
                anchor: String(s.anchor || '')
              }))
            : [];

          state.currentTitle = resolvedTitle;
          state.currentDisplayTitle = displayTitle;
          state.currentDescription = typeof summaryResp?.description === 'string' ? summaryResp.description : '';
          state.currentThumbnail = sanitizeWikiUrl(summaryResp?.thumbnail?.source || null) || '';
          state.currentArticleHtml = sanitizeArticleHtml(rawHtml, lang);
          state.currentToc = sections;
          state.loading = false;
          recordReadHistory(resolvedTitle, lang, state.currentDescription);
          renderView();
        } catch (err: any) {
          if (myToken !== state.fetchToken) return;
          state.loading = false;
          state.error = err?.message || 'Unable to load article from Wikipedia.';
          renderView();
        }
      },

      async submitSearch(rawQuery: string, recordHistory = true) {
        const q = (rawQuery || '').trim();
        if (!q) {
          this.goHome();
          return;
        }
        hideSuggestions();

        const myToken = ++state.fetchToken;
        state.mode = 'search';
        state.currentQuery = q;
        state.loading = true;
        state.error = null;
        const input = searchInput();
        if (input) input.value = q;
        if (recordHistory) pushHistory({ mode: 'search', query: q, lang: state.lang });
        renderView();

        try {
          const res = await fetch(
            `https://${state.lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=12&format=json&origin=*`
          );
          if (!res.ok) throw new Error(`Wikipedia search returned ${res.status}`);
          const data = await res.json();
          if (myToken !== state.fetchToken) return;
          const items = Array.isArray(data?.query?.search) ? data.query.search : [];
          state.searchResults = items.map((it: any) => ({
            title: String(it.title || ''),
            snippet: stripTags(String(it.snippet || '')),
            wordcount: typeof it.wordcount === 'number' ? it.wordcount : undefined
          }));
          state.loading = false;
          renderView();
        } catch (err: any) {
          if (myToken !== state.fetchToken) return;
          state.loading = false;
          state.error = err?.message || 'Search failed.';
          renderView();
        }
      },

      async random() {
        hideSuggestions();
        state.loading = true;
        state.error = null;
        renderView();
        try {
          const res = await fetch(`https://${state.lang}.wikipedia.org/api/rest_v1/page/random/summary`);
          if (!res.ok) throw new Error('Could not fetch random article.');
          const data = await res.json();
          const title = String(data?.title || '');
          if (title) {
            await this.openArticle(title);
          } else {
            this.goHome();
          }
        } catch (err: any) {
          state.loading = false;
          state.error = err?.message || 'Random article unavailable.';
          renderView();
        }
      },

      openSaved(recordHistory = true) {
        hideSuggestions();
        state.mode = 'saved';
        state.error = null;
        state.loading = false;
        if (recordHistory) pushHistory({ mode: 'saved', lang: state.lang });
        renderView();
      },

      toggleSave(titleArg?: string, langArg?: string) {
        const title = titleArg || state.currentTitle;
        const lang = langArg || state.lang;
        if (!title) return;
        if (isSaved(lang, title)) {
          state.saved = state.saved.filter(s => !(s.lang === lang && s.title.toLowerCase() === title.toLowerCase()));
        } else {
          state.saved = [
            {
              title,
              lang,
              description: title === state.currentTitle ? state.currentDescription : undefined,
              thumbnail: title === state.currentTitle ? state.currentThumbnail : undefined,
              savedAt: Date.now()
            },
            ...state.saved
          ].slice(0, 100);
        }
        saveJson(SAVED_KEY, state.saved);
        renderView();
      },

      clearHistory() {
        state.history = [];
        saveJson(HISTORY_KEY, []);
        renderView();
      },

      back() {
        if (state.navIndex <= 0) return;
        state.navIndex -= 1;
        const entry = state.navStack[state.navIndex];
        state.lang = entry.lang;
        if (entry.mode === 'home') this.goHome(false);
        else if (entry.mode === 'saved') this.openSaved(false);
        else if (entry.mode === 'search' && entry.query) void this.submitSearch(entry.query, false);
        else if (entry.mode === 'article' && entry.title) void this.openArticle(entry.title, entry.lang, false);
      },

      forward() {
        if (state.navIndex >= state.navStack.length - 1) return;
        state.navIndex += 1;
        const entry = state.navStack[state.navIndex];
        state.lang = entry.lang;
        if (entry.mode === 'home') this.goHome(false);
        else if (entry.mode === 'saved') this.openSaved(false);
        else if (entry.mode === 'search' && entry.query) void this.submitSearch(entry.query, false);
        else if (entry.mode === 'article' && entry.title) void this.openArticle(entry.title, entry.lang, false);
      },

      openExternal() {
        const url =
          state.mode === 'article' && state.currentTitle
            ? getArticleWebUrl(state.lang, state.currentTitle)
            : `https://${state.lang}.wikipedia.org/`;
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    };

    // Wire live search suggestions
    const input = searchInput();
    if (input) {
      input.addEventListener('input', () => {
        if (state.suggestTimer) window.clearTimeout(state.suggestTimer);
        state.suggestTimer = window.setTimeout(() => {
          void fetchSuggestions(input.value);
        }, 160);
      });
      input.addEventListener('blur', () => {
        window.setTimeout(hideSuggestions, 120);
      });
    }

    (window as any).MashWikiCtrl = ctrl;

    // Backwards-compatible MashOS controller hooks for Atlas / mashcore / shortcuts
    (window as any).MashBrowserCtrl = {
      navigate(inputStr: string) {
        const parsed = extractWikiTitleFromInput(inputStr);
        if (parsed.title) void ctrl.openArticle(parsed.title, parsed.lang);
        else if (parsed.query) void ctrl.submitSearch(parsed.query);
        else ctrl.goHome();
      },
      navigateTo(inputStr: string) {
        this.navigate(inputStr);
      },
      openTab(url: string) {
        this.navigate(url);
      },
      newTab() {
        ctrl.goHome();
      },
      getTabs() {
        return [{
          id: 'wikipedia',
          title: state.currentDisplayTitle || 'Wikipedia',
          url: state.mode === 'article' ? getArticleWebUrl(state.lang, state.currentTitle) : `https://${state.lang}.wikipedia.org/`,
          active: true
        }];
      },
      getActiveTabId() {
        return 'wikipedia';
      },
      switchTab() {},
      closeActiveTab() {
        ctrl.goHome();
      },
      closeTab() {
        ctrl.goHome();
      },
      reopenClosedTab() {
        ctrl.back();
      },
      closeAllTabs() {
        ctrl.goHome();
      },
      reload() {
        if (state.mode === 'article' && state.currentTitle) void ctrl.openArticle(state.currentTitle, state.lang, false);
        else if (state.mode === 'search' && state.currentQuery) void ctrl.submitSearch(state.currentQuery, false);
        else {
          state.featured = null;
          ctrl.goHome(false);
        }
      },
      goHome() {
        ctrl.goHome();
      }
    };

    // Initial render
    refreshIcons(document.getElementById('mash-wiki-root'));
    if (state.mode === 'article' && state.currentTitle) {
      renderView();
    } else if (state.mode === 'search' && state.currentQuery) {
      renderView();
    } else if (state.mode === 'saved') {
      renderView();
    } else {
      ctrl.goHome(false);
    }
  }
};
