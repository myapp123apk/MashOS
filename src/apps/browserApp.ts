import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, isSafeHttpUrl, refreshIcons } from '../core/utils.ts';

interface WikiTab {
  id: string;
  title: string;
  url: string;
  loading: boolean;
  navSeq: number;
}

const WIKIPEDIA_HOME_URL = 'https://www.wikipedia.org/';

function deriveTabTitle(rawUrl: string, explicitTitle?: string): string {
  const custom = (explicitTitle || '').trim();
  if (custom) return custom.slice(0, 120);
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'wikipedia.org' && (u.pathname === '/' || !u.pathname)) {
      return 'Wikipedia';
    }
    if (host.endsWith('wikipedia.org')) {
      const wikiMatch = u.pathname.match(/^\/wiki\/(.+)$/);
      if (wikiMatch?.[1]) {
        const pageName = decodeURIComponent(wikiMatch[1]).replace(/_/g, ' ');
        return `${pageName} — Wikipedia`.slice(0, 120);
      }
      const q = u.searchParams.get('search') || u.searchParams.get('q');
      if (q) {
        return `${q} — Wikipedia`.slice(0, 120);
      }
      return 'Wikipedia';
    }
    return host || 'Wikipedia';
  } catch {
    return 'Wikipedia';
  }
}

function resolveTargetUrl(rawInput: string): string {
  const s = (rawInput || '').trim();
  if (!s || s === 'mash://home') return WIKIPEDIA_HOME_URL;
  if (/^https?:\/\//i.test(s) && isSafeHttpUrl(s)) {
    return s;
  }
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}(:\d+)?([/?#].*)?$/i.test(s)) {
    const withProto = `https://${s}`;
    if (isSafeHttpUrl(withProto)) return withProto;
  }
  return `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(s)}`;
}

function createWikiTab(url = WIKIPEDIA_HOME_URL, explicitTitle?: string): WikiTab {
  const safeUrl = isSafeHttpUrl(url) ? url : WIKIPEDIA_HOME_URL;
  return {
    id: `wikitab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: deriveTabTitle(safeUrl, explicitTitle),
    url: safeUrl,
    loading: true,
    navSeq: 0
  };
}

let browserTabs: WikiTab[] = [createWikiTab()];
let closedTabsStack: WikiTab[] = [];
let activeBrowserTabId: string = browserTabs[0].id;
let frameLoadWatchdog: number | null = null;
let browserShortcutListenerAttached = false;

export const browserApp: AppDefinition = {
  id: 'browser',
  name: 'Wikipedia Browser',
  icon: 'globe',
  width: '1040px',
  height: '680px',

  render() {
    if (browserTabs.length === 0) {
      const t = createWikiTab();
      browserTabs = [t];
      activeBrowserTabId = t.id;
    }
    return `
      <div id="mash-wiki-browser-root" class="flex flex-col h-full bg-[#17181b] text-slate-100 select-none overflow-hidden font-sans relative">
        <!-- Minimal Tab Strip & Wikipedia Controls (No MashOS Search Bars) -->
        <div ondblclick="if(event.target === this) window.MashBrowserCtrl.newTab()"
          class="flex items-end bg-[#17181b] border-b border-slate-800/90 px-2 pt-1.5 gap-1 shrink-0 overflow-x-auto">
          <div id="browser-tabs-strip" class="flex items-end gap-1 min-w-0 flex-1 overflow-x-auto"></div>
          <div class="flex items-center gap-0.5 pb-1 pl-1 shrink-0">
            <button type="button" onclick="window.MashBrowserCtrl.goHome()"
              class="w-7 h-7 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition cursor-pointer"
              title="Wikipedia Home">
              <i data-lucide="home" class="w-3.5 h-3.5"></i>
            </button>
            <button type="button" onclick="window.MashBrowserCtrl.reload()"
              class="w-7 h-7 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition cursor-pointer"
              title="Reload Tab (Ctrl+R)">
              <i data-lucide="rotate-cw" class="w-3.5 h-3.5"></i>
            </button>
            <button id="browser-reopen-tab-btn" type="button" onclick="window.MashBrowserCtrl.reopenClosedTab()"
              class="hidden w-7 h-7 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition cursor-pointer"
              title="Reopen closed tab (Ctrl+Shift+T)">
              <i data-lucide="undo-2" class="w-3.5 h-3.5"></i>
            </button>
            <button type="button" onclick="window.MashBrowserCtrl.newTab()"
              class="w-7 h-7 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition cursor-pointer"
              title="New Wikipedia Tab">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i>
            </button>
            <a id="browser-external-link" href="${escapeHTML(WIKIPEDIA_HOME_URL)}" target="_blank" rel="noopener noreferrer"
              class="w-7 h-7 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-[#8ab4f8] flex items-center justify-center transition cursor-pointer"
              title="Open in New Window">
              <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
            </a>
          </div>
        </div>

        <!-- Subtle Loading Progress Bar -->
        <div id="browser-loading-bar" class="hidden h-[2px] w-full bg-slate-800 overflow-hidden shrink-0">
          <div class="h-full w-1/2 bg-[#8ab4f8] animate-pulse"></div>
        </div>

        <!-- Full Native Wikipedia Viewport -->
        <div id="browser-viewport" class="flex-1 relative overflow-hidden bg-white"></div>
      </div>
    `;
  },

  onMount() {
    let lastRenderedIframeKey = '';

    const getActiveTab = (): WikiTab => {
      let tab = browserTabs.find(t => t.id === activeBrowserTabId);
      if (!tab) {
        if (browserTabs.length === 0) browserTabs = [createWikiTab()];
        tab = browserTabs[0];
        activeBrowserTabId = tab.id;
      }
      return tab;
    };

    const updateToolbarStateOnly = () => {
      const tab = getActiveTab();
      const loadingBar = document.getElementById('browser-loading-bar');
      const reopenBtn = document.getElementById('browser-reopen-tab-btn');
      const extLink = document.getElementById('browser-external-link') as HTMLAnchorElement | null;

      if (loadingBar) loadingBar.classList.toggle('hidden', !tab.loading);
      if (reopenBtn) reopenBtn.classList.toggle('hidden', closedTabsStack.length === 0);
      if (extLink) {
        extLink.href = isSafeHttpUrl(tab.url) ? tab.url : WIKIPEDIA_HOME_URL;
      }
    };

    const renderTabsStrip = () => {
      const strip = document.getElementById('browser-tabs-strip');
      if (!strip) return;
      strip.innerHTML = browserTabs.map(tab => {
        const isActive = tab.id === activeBrowserTabId;
        return `
          <div data-tab-id="${escapeHTML(tab.id)}"
            onclick="window.MashBrowserCtrl.switchTab(this.dataset.tabId)"
            class="group flex items-center gap-2 px-3 py-1.5 rounded-t-xl max-w-[220px] min-w-[125px] cursor-pointer transition text-xs ${
              isActive
                ? 'bg-[#25272b] text-white border-t border-x border-slate-700/70 font-medium'
                : 'bg-transparent text-slate-400 hover:bg-[#222327] hover:text-slate-200'
            }">
            ${tab.loading
              ? `<span class="w-3.5 h-3.5 rounded-full border-2 border-[#8ab4f8] border-t-transparent animate-spin shrink-0"></span>`
              : `<img src="https://www.wikipedia.org/static/favicon/wikipedia.ico" alt="" class="w-3.5 h-3.5 rounded-sm shrink-0" onerror="this.style.display='none'" />`
            }
            <span class="truncate flex-1 text-[11px]">${escapeHTML(tab.title)}</span>
            <button type="button" data-tab-id="${escapeHTML(tab.id)}"
              onclick="event.stopPropagation(); window.MashBrowserCtrl.closeTab(this.dataset.tabId)"
              class="w-4 h-4 rounded-full hover:bg-slate-600/80 text-slate-400 hover:text-white flex items-center justify-center text-[11px] shrink-0">
              &times;
            </button>
          </div>
        `;
      }).join('');
      refreshIcons(strip);
    };

    const renderViewport = () => {
      const tab = getActiveTab();
      updateToolbarStateOnly();

      const viewport = document.getElementById('browser-viewport');
      if (!viewport) return;

      const iframeKey = `${tab.id}::${tab.url}::${tab.navSeq}`;
      if (iframeKey === lastRenderedIframeKey) {
        const existingIframe = document.getElementById('browser-live-frame') as HTMLIFrameElement | null;
        if (existingIframe) return;
      }

      lastRenderedIframeKey = iframeKey;
      const safeSrc = isSafeHttpUrl(tab.url) ? tab.url : WIKIPEDIA_HOME_URL;

      viewport.innerHTML = `
        <iframe id="browser-live-frame"
          src="${escapeHTML(safeSrc)}"
          referrerpolicy="strict-origin-when-cross-origin"
          allow="fullscreen"
          onload="window.MashBrowserCtrl.onFrameLoad()"
          onerror="window.MashBrowserCtrl.onFrameLoad()"
          class="w-full h-full border-0 bg-white block">
        </iframe>
      `;

      if (frameLoadWatchdog) {
        window.clearTimeout(frameLoadWatchdog);
      }
      if (tab.loading) {
        const mySeq = tab.navSeq;
        const myTabId = tab.id;
        frameLoadWatchdog = window.setTimeout(() => {
          const targetTab = browserTabs.find(t => t.id === myTabId);
          if (targetTab && targetTab.navSeq === mySeq && targetTab.loading) {
            targetTab.loading = false;
            renderTabsStrip();
            updateToolbarStateOnly();
          }
        }, 6000);
      }
    };

    const renderAll = () => {
      renderTabsStrip();
      renderViewport();
    };

    const loadUrlInActiveTab = (rawInput: string, explicitTitle?: string) => {
      const tab = getActiveTab();
      const targetUrl = resolveTargetUrl(rawInput);
      tab.url = isSafeHttpUrl(targetUrl) ? targetUrl : WIKIPEDIA_HOME_URL;
      tab.title = deriveTabTitle(tab.url, explicitTitle);
      tab.loading = true;
      tab.navSeq += 1;
      lastRenderedIframeKey = '';
      renderAll();
    };

    const ctrl = {
      init() {
        renderAll();
      },
      navigate(input: string) {
        loadUrlInActiveTab(input);
      },
      navigateTo(input: string) {
        loadUrlInActiveTab(input);
      },
      onFrameLoad() {
        if (frameLoadWatchdog) {
          window.clearTimeout(frameLoadWatchdog);
          frameLoadWatchdog = null;
        }
        const tab = getActiveTab();
        if (tab.loading) {
          tab.loading = false;
          renderTabsStrip();
          updateToolbarStateOnly();
        }
      },
      getTabs() {
        return browserTabs.map(t => ({
          id: t.id,
          title: t.title,
          url: t.url,
          active: t.id === activeBrowserTabId
        }));
      },
      getActiveTabId() {
        return activeBrowserTabId;
      },
      openTab(url: string, title?: string, _icon?: string) {
        const targetUrl = resolveTargetUrl(url || WIKIPEDIA_HOME_URL);
        const newTab = createWikiTab(targetUrl, title);
        browserTabs.push(newTab);
        activeBrowserTabId = newTab.id;
        lastRenderedIframeKey = '';
        renderAll();
      },
      newTab() {
        const newTab = createWikiTab(WIKIPEDIA_HOME_URL);
        browserTabs.push(newTab);
        activeBrowserTabId = newTab.id;
        lastRenderedIframeKey = '';
        renderAll();
      },
      switchTab(tabId: string) {
        if (browserTabs.some(t => t.id === tabId)) {
          activeBrowserTabId = tabId;
          lastRenderedIframeKey = '';
          renderAll();
        }
      },
      closeActiveTab() {
        this.closeTab(activeBrowserTabId);
      },
      closeTab(tabId: string) {
        const closing = browserTabs.find(t => t.id === tabId);
        if (closing && closing.url !== WIKIPEDIA_HOME_URL) {
          closedTabsStack.push(closing);
          if (closedTabsStack.length > 12) closedTabsStack.shift();
        }
        if (browserTabs.length === 1) {
          const fresh = createWikiTab(WIKIPEDIA_HOME_URL);
          browserTabs = [fresh];
          activeBrowserTabId = fresh.id;
          lastRenderedIframeKey = '';
          renderAll();
          return;
        }
        const idx = browserTabs.findIndex(t => t.id === tabId);
        browserTabs = browserTabs.filter(t => t.id !== tabId);
        if (activeBrowserTabId === tabId) {
          const next = browserTabs[Math.max(0, idx - 1)] || browserTabs[0];
          activeBrowserTabId = next.id;
        }
        lastRenderedIframeKey = '';
        renderAll();
      },
      reopenClosedTab() {
        const last = closedTabsStack.pop();
        if (!last) return;
        last.loading = true;
        last.navSeq += 1;
        browserTabs.push(last);
        activeBrowserTabId = last.id;
        lastRenderedIframeKey = '';
        renderAll();
      },
      closeAllTabs() {
        const fresh = createWikiTab(WIKIPEDIA_HOME_URL);
        browserTabs = [fresh];
        activeBrowserTabId = fresh.id;
        lastRenderedIframeKey = '';
        renderAll();
      },
      reload() {
        const tab = getActiveTab();
        tab.loading = true;
        tab.navSeq += 1;
        lastRenderedIframeKey = '';
        renderAll();
      },
      goHome() {
        loadUrlInActiveTab(WIKIPEDIA_HOME_URL, 'Wikipedia');
      }
    };

    if (!browserShortcutListenerAttached) {
      browserShortcutListenerAttached = true;
      window.addEventListener('keydown', (e: KeyboardEvent) => {
        const root = document.getElementById('mash-wiki-browser-root');
        const winEl = root?.closest('.app-window');
        const activeCtrl = (window as any).MashBrowserCtrl;
        if (!root || !winEl || !activeCtrl) return;
        const isBrowserFocused = winEl.classList.contains('active') || root.contains(document.activeElement);
        if (!isBrowserFocused) return;

        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 't') {
          e.preventDefault();
          activeCtrl.reopenClosedTab();
        } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'r') {
          e.preventDefault();
          activeCtrl.reload();
        }
      });
    }

    (window as any).MashBrowserCtrl = ctrl;
    ctrl.init();
  }
};
