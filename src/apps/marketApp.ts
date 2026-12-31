// MashOS Market — App Store Interface
import type { AppDefinition } from '../core/types.ts';
import {
  marketService,
  MARKET_CHANGED_EVENT,
  type BannerMotif,
  type MarketAppEntry,
  type MarketCategory
} from '../core/marketService.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';
import { osConfirm } from '../core/osDialog.ts';

type FilterTab = 'All' | 'Installed' | MarketCategory;

const FILTER_TABS: FilterTab[] = [
  'All',
  'Installed',
  'AI',
  'Productivity',
  'Creative',
  'Developer',
  'System',
  'Games'
];

function renderBannerMotif(motif: BannerMotif, accent: string): string {
  switch (motif) {
    case 'waves':
      return `
        <svg class="w-full h-full opacity-35" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
          <path d="M-20 110 C 80 40, 180 155, 290 90 C 390 30, 500 140, 620 75" stroke="${accent}" stroke-width="2" />
          <path d="M-20 130 C 90 65, 200 170, 310 105 C 420 45, 510 155, 620 95" stroke="${accent}" stroke-width="1.25" stroke-opacity="0.55" />
          <path d="M-20 90 C 95 20, 185 130, 295 70 C 405 10, 495 120, 620 55" stroke="#ffffff" stroke-width="1" stroke-opacity="0.25" />
        </svg>
      `;
    case 'orbit':
      return `
        <svg class="w-full h-full opacity-30" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
          <circle cx="480" cy="90" r="115" stroke="${accent}" stroke-width="1.25" />
          <circle cx="480" cy="90" r="78" stroke="${accent}" stroke-width="1.25" stroke-opacity="0.65" />
          <circle cx="480" cy="90" r="42" stroke="#ffffff" stroke-width="1" stroke-opacity="0.3" />
          <circle cx="410" cy="52" r="5" fill="${accent}" />
        </svg>
      `;
    case 'grid':
      return `
        <svg class="w-full h-full opacity-20" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
          <defs>
            <pattern id="mkt-grid-${accent.replace('#', '')}" width="32" height="32" patternUnits="userSpaceOnUse">
              <path d="M 32 0 L 0 0 0 32" fill="none" stroke="${accent}" stroke-width="1"/>
            </pattern>
          </defs>
          <rect width="600" height="180" fill="url(#mkt-grid-${accent.replace('#', '')})" />
        </svg>
      `;
    case 'circuit':
      return `
        <svg class="w-full h-full opacity-30" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
          <path d="M320 0 V58 H410 V115 H520 V180" stroke="${accent}" stroke-width="1.5" />
          <path d="M390 0 V35 H490 V80 H600" stroke="#ffffff" stroke-width="1" stroke-opacity="0.3" />
          <circle cx="410" cy="58" r="4" fill="${accent}" />
          <circle cx="520" cy="115" r="4" fill="${accent}" />
        </svg>
      `;
    case 'prism':
      return `
        <svg class="w-full h-full opacity-30" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
          <polygon points="460,15 570,155 350,155" stroke="${accent}" stroke-width="1.5" />
          <polygon points="495,38 595,165 395,165" stroke="#ffffff" stroke-width="1" stroke-opacity="0.28" />
        </svg>
      `;
    case 'arena':
      return `
        <svg class="w-full h-full opacity-28" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
          <line x1="360" y1="180" x2="480" y2="0" stroke="${accent}" stroke-width="1.5" />
          <line x1="420" y1="180" x2="505" y2="0" stroke="${accent}" stroke-width="1" stroke-opacity="0.55" />
          <line x1="480" y1="180" x2="530" y2="0" stroke="#ffffff" stroke-width="1" stroke-opacity="0.3" />
          <line x1="540" y1="180" x2="555" y2="0" stroke="${accent}" stroke-width="1" stroke-opacity="0.4" />
        </svg>
      `;
    case 'cards':
      return `
        <svg class="w-full h-full opacity-28" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
          <rect x="425" y="28" width="76" height="114" rx="10" transform="rotate(-12 463 85)" stroke="${accent}" stroke-width="1.5" />
          <rect x="462" y="26" width="76" height="114" rx="10" transform="rotate(6 500 83)" stroke="#ffffff" stroke-width="1" stroke-opacity="0.32" />
        </svg>
      `;
    case 'layers':
    default:
      return `
        <svg class="w-full h-full opacity-28" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
          <polygon points="480,30 565,70 480,110 395,70" stroke="${accent}" stroke-width="1.5" />
          <polyline points="395,95 480,135 565,95" stroke="#ffffff" stroke-width="1.2" stroke-opacity="0.32" />
          <polyline points="395,120 480,160 565,120" stroke="${accent}" stroke-width="1.2" stroke-opacity="0.55" />
        </svg>
      `;
  }
}

type MarketSortMode = 'default' | 'size' | 'rating' | 'name';

let activeCategory: FilterTab = 'All';
let searchQuery = '';
let sortMode: MarketSortMode = 'default';
let selectedAppId: string = marketService.getCatalog()[0]?.id || 'grok';
let marketEventHandler: (() => void) | null = null;

function getFilteredApps(): MarketAppEntry[] {
  const q = searchQuery.trim().toLowerCase();
  const list = marketService.getCatalog().filter((entry) => {
    if (activeCategory === 'Installed' && !marketService.isInstalled(entry.id)) {
      return false;
    }
    if (activeCategory !== 'All' && activeCategory !== 'Installed' && entry.category !== activeCategory) {
      return false;
    }
    if (!q) return true;
    return (
      entry.name.toLowerCase().includes(q) ||
      entry.category.toLowerCase().includes(q) ||
      entry.tagline.toLowerCase().includes(q) ||
      entry.id.toLowerCase().includes(q)
    );
  });

  if (sortMode === 'size') {
    list.sort((a, b) => b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name));
  } else if (sortMode === 'rating') {
    list.sort((a, b) => marketService.getRating(b.id) - marketService.getRating(a.id) || a.name.localeCompare(b.name));
  } else if (sortMode === 'name') {
    list.sort((a, b) => a.name.localeCompare(b.name));
  }
  return list;
}

function renderFilterBar() {
  const bar = document.getElementById('market-filter-tabs');
  if (!bar) return;
  bar.innerHTML = FILTER_TABS.map((tab) => {
    const active = activeCategory === tab;
    return `
      <button type="button" data-category="${escapeHTML(tab)}" onclick="window.MashMarketCtrl.setCategory(this.dataset.category)"
        class="px-2.5 py-1 text-xs font-medium rounded-md transition whitespace-nowrap shrink-0 cursor-pointer ${
          active
            ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
            : 'text-slate-400 hover:text-slate-100 hover:bg-white/5 border border-transparent'
        }">
        ${escapeHTML(tab)}
      </button>
    `;
  }).join('');
}

function renderAppList() {
  const listEl = document.getElementById('market-app-list');
  if (!listEl) return;

  const items = getFilteredApps();
  if (items.length === 0) {
    listEl.innerHTML = `
      <div class="px-4 py-10 text-center text-xs text-slate-400">
        No apps match your current filter.
      </div>
    `;
    return;
  }

  if (!items.some((e) => e.id === selectedAppId)) {
    selectedAppId = items[0].id;
  }

  listEl.innerHTML = items.map((entry) => {
    const isSelected = entry.id === selectedAppId;
    const installed = marketService.isInstalled(entry.id);
    const installing = marketService.isInstalling(entry.id);
    const rating = marketService.getRating(entry.id);
    return `
      <button type="button" data-app-id="${escapeHTML(entry.id)}" onclick="window.MashMarketCtrl.selectApp(this.dataset.appId)"
        class="w-full px-3 py-2.5 flex items-center justify-between gap-2.5 text-left rounded-xl transition cursor-pointer ${
          isSelected
            ? 'bg-white/10 text-white shadow-sm'
            : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
        }">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-9 h-9 ${escapeHTML(entry.iconBg)} rounded-xl flex items-center justify-center text-white shrink-0 shadow-sm">
            <i data-lucide="${escapeHTML(entry.icon)}" class="w-4 h-4"></i>
          </div>
          <div class="min-w-0">
            <div class="text-sm font-medium truncate leading-tight">${escapeHTML(entry.name)}</div>
            <div class="text-[11px] text-slate-400 tabular-nums mt-0.5 flex items-center gap-1.5">
              <span>${escapeHTML(entry.sizeLabel)}</span>
              ${rating > 0 ? `<span class="text-amber-400 font-medium">★ ${rating}</span>` : ''}
            </div>
          </div>
        </div>
        ${
          installing
            ? `<i data-lucide="loader-2" class="w-4 h-4 text-sky-400 animate-spin shrink-0"></i>`
            : installed
              ? `<i data-lucide="check" class="w-4 h-4 text-emerald-400 shrink-0" aria-label="Installed"></i>`
              : ''
        }
      </button>
    `;
  }).join('');

  refreshIcons(listEl);
}

function renderDetailPane() {
  const pane = document.getElementById('market-detail-pane');
  if (!pane) return;

  const entry = marketService.getEntry(selectedAppId) || marketService.getCatalog()[0];
  if (!entry) {
    pane.innerHTML = `<div class="p-8 text-sm text-slate-400">Select an app to view details.</div>`;
    return;
  }

  const installed = marketService.isInstalled(entry.id);
  const installing = marketService.isInstalling(entry.id);

  pane.innerHTML = `
    <div class="max-w-3xl mx-auto p-6 space-y-6">
      <!-- Selected App Header -->
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div class="flex items-center gap-4 min-w-0">
          <div class="w-14 h-14 ${escapeHTML(entry.iconBg)} rounded-2xl flex items-center justify-center text-white shrink-0 shadow-lg">
            <i data-lucide="${escapeHTML(entry.icon)}" class="w-7 h-7"></i>
          </div>
          <div class="min-w-0">
            <h2 class="text-2xl font-semibold tracking-tight text-slate-50 truncate">${escapeHTML(entry.name)}</h2>
            <div class="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400 tabular-nums">
              <span>${escapeHTML(entry.category)}</span>
              <span aria-hidden="true">·</span>
              <span>Version ${escapeHTML(entry.version)}</span>
              <span aria-hidden="true">·</span>
              <span>${escapeHTML(entry.sizeLabel)}</span>
              <span aria-hidden="true">·</span>
              <span class="${installed ? 'text-emerald-400 font-medium' : 'text-slate-400'}">
                ${installing ? 'Installing' : installed ? 'Installed' : 'Available'}
              </span>
            </div>
          </div>
        </div>

        <!-- Primary Action Buttons -->
        <div class="flex items-center gap-2.5 shrink-0">
          ${
            installing
              ? `
                <button type="button" disabled
                  class="px-5 py-2.5 rounded-xl bg-sky-600/70 text-white text-sm font-semibold flex items-center gap-2 cursor-wait whitespace-nowrap shrink-0">
                  <i data-lucide="loader-2" class="w-4 h-4 animate-spin"></i>
                  <span>Installing...</span>
                </button>
              `
              : installed
                ? `
                  <button type="button" data-app-id="${escapeHTML(entry.id)}" onclick="window.MashMarketCtrl.openApp(this.dataset.appId)"
                    class="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold flex items-center gap-2 transition active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0 shadow-sm">
                    <i data-lucide="external-link" class="w-4 h-4"></i>
                    <span>Open</span>
                  </button>
                  <button type="button" data-app-id="${escapeHTML(entry.id)}" onclick="window.MashMarketCtrl.uninstallApp(this.dataset.appId)"
                    class="px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-rose-500/15 border border-white/15 hover:border-rose-400/40 text-slate-200 hover:text-rose-200 text-sm font-medium flex items-center gap-2 transition cursor-pointer whitespace-nowrap shrink-0">
                    <i data-lucide="trash-2" class="w-4 h-4"></i>
                    <span>Uninstall</span>
                  </button>
                `
                : `
                  <button type="button" data-app-id="${escapeHTML(entry.id)}" onclick="window.MashMarketCtrl.installApp(this.dataset.appId)"
                    class="px-6 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold flex items-center gap-2 transition active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0 shadow-md shadow-sky-900/40">
                    <i data-lucide="download" class="w-4 h-4"></i>
                    <span>Install</span>
                  </button>
                `
          }
        </div>
      </div>

      <!-- Visual Banner -->
      <div class="relative w-full h-44 rounded-2xl overflow-hidden border border-white/10"
        style="background: ${entry.bannerGradient};">
        <div class="absolute inset-0 pointer-events-none">
          ${renderBannerMotif(entry.motif, entry.bannerAccent)}
        </div>
        <div class="absolute inset-0 bg-gradient-to-t from-[#0b1120]/80 via-[#0b1120]/25 to-transparent"></div>
        <div class="relative h-full p-6 flex flex-col justify-end">
          <div class="text-xs font-medium text-slate-300 mb-1">${escapeHTML(entry.category)}</div>
          <p class="text-lg font-semibold text-white max-w-lg leading-snug">
            ${escapeHTML(entry.tagline)}
          </p>
        </div>
      </div>

      <!-- Interactive Rating Row -->
      <div class="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-white/10">
        <div>
          <div class="text-xs font-semibold text-slate-200">Your Rating</div>
          <div class="text-[11px] text-slate-400">
            ${marketService.getRating(entry.id) > 0
              ? `Rated ${marketService.getRating(entry.id)} of 5 · Click selected star to clear`
              : 'Rate this app to track favorites and sort by rating'}
          </div>
        </div>
        <div class="flex items-center gap-1" role="radiogroup" aria-label="Rate ${escapeHTML(entry.name)}">
          ${[1, 2, 3, 4, 5].map((star) => {
            const current = marketService.getRating(entry.id);
            const filled = star <= current;
            return `
              <button type="button"
                data-app-id="${escapeHTML(entry.id)}"
                onclick="window.MashMarketCtrl.rateApp(this.dataset.appId, ${star})"
                title="Rate ${star} star${star === 1 ? '' : 's'}"
                aria-label="Rate ${star} star${star === 1 ? '' : 's'}"
                class="w-8 h-8 rounded-lg flex items-center justify-center transition cursor-pointer hover:bg-white/10 ${filled ? 'text-amber-400' : 'text-slate-600 hover:text-amber-300'}">
                <i data-lucide="star" class="w-4 h-4 ${filled ? 'fill-amber-400' : ''}"></i>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <!-- App Details in Bullet Points -->
      <div class="space-y-3 pt-1">
        <h3 class="text-sm font-semibold text-slate-200">About this app</h3>
        <ul class="space-y-2.5 text-sm text-slate-300 leading-relaxed list-disc pl-5 marker:text-sky-400">
          ${entry.details.map((point) => `<li>${escapeHTML(point)}</li>`).join('')}
        </ul>
      </div>

      ${
        installing
          ? `
            <div class="pt-2 space-y-1.5">
              <div class="flex items-center justify-between text-xs text-slate-400">
                <span>Downloading and registering package</span>
                <span>Please wait</span>
              </div>
              <div class="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                <div class="h-full w-2/3 bg-sky-500 rounded-full animate-pulse"></div>
              </div>
            </div>
          `
          : ''
      }
    </div>
  `;

  refreshIcons(pane);
}

function renderAll() {
  renderFilterBar();
  renderAppList();
  renderDetailPane();
}

const marketCtrl = {
  setCategory(cat: FilterTab) {
    activeCategory = cat;
    renderAll();
  },
  setSearch(val: string) {
    searchQuery = val;
    renderAppList();
    renderDetailPane();
  },
  setSort(mode: MarketSortMode) {
    sortMode = mode;
    renderAppList();
    renderDetailPane();
  },
  rateApp(id: string, stars: number) {
    marketService.setRating(id, stars);
    renderAppList();
    renderDetailPane();
  },
  selectApp(id: string) {
    if (!marketService.getEntry(id)) return;
    selectedAppId = id;
    renderAppList();
    renderDetailPane();
  },
  async installApp(id: string) {
    await marketService.install(id);
    renderAll();
  },
  async uninstallApp(id: string) {
    const entry = marketService.getEntry(id);
    if (!entry) return;
    const confirmed = await osConfirm({
      title: `Uninstall ${entry.name}?`,
      message: `Uninstall ${entry.name} and free ${entry.sizeLabel}? Any system changes, app data, and files created by ${entry.name} will be reverted and removed.`,
      confirmText: 'Uninstall',
      danger: true
    });
    if (!confirmed) return;
    await marketService.uninstall(id);
    renderAll();
  },
  openApp(id: string) {
    (window as any).MashCore?.apps?.open(id);
  }
};

(window as any).MashMarketCtrl = marketCtrl;

export const marketApp: AppDefinition = {
  id: 'market',
  name: 'Market',
  icon: 'shopping-bag',
  width: '940px',
  height: '620px',
  render: () => `
    <div id="mash-market-root" class="flex flex-col h-full bg-[#0b1120] text-slate-100 select-none overflow-hidden">
      <!-- Top Header Bar -->
      <header class="shrink-0 border-b border-white/10 bg-[#0d1425] px-5 py-3 flex flex-col gap-2.5">
        <div class="flex items-center justify-between gap-4">
          <div class="flex items-center gap-2.5 shrink-0">
            <div class="w-8 h-8 rounded-xl bg-sky-600 flex items-center justify-center text-white shadow-sm">
              <i data-lucide="shopping-bag" class="w-4 h-4"></i>
            </div>
            <span class="text-base font-semibold tracking-tight text-white whitespace-nowrap">Market</span>
          </div>

          <div class="relative flex-1 max-w-sm">
            <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
            <input id="market-search-input" type="search" placeholder="Search apps and games"
              oninput="window.MashMarketCtrl.setSearch(this.value)"
              class="w-full h-9 pl-9 pr-3 rounded-lg bg-white/[0.06] border border-white/10 focus:border-sky-400/60 focus:bg-white/[0.09] text-xs text-white placeholder-slate-400 outline-none transition" />
          </div>

          <span id="market-installed-count" class="text-xs text-slate-400 whitespace-nowrap shrink-0 tabular-nums hidden sm:inline">
            ${marketService.getInstalledIds().length} of ${marketService.getCatalog().length} installed${marketService.getInstalledAppsStorage().bytes > 0 ? ` · ${marketService.getInstalledAppsStorage().sizeFormatted}` : ''}
          </span>
        </div>

        <div class="flex items-center justify-between gap-3">
          <nav id="market-filter-tabs" class="flex items-center gap-1 overflow-x-auto pb-0.5 min-w-0"></nav>
          <select id="market-sort-select" aria-label="Sort apps"
            onchange="window.MashMarketCtrl.setSort(this.value)"
            class="h-7 px-2 rounded-lg bg-white/[0.06] border border-white/10 text-[11px] text-slate-200 outline-none focus:border-sky-400/60 cursor-pointer shrink-0">
            <option value="default" class="bg-slate-900 text-slate-100"${sortMode === 'default' ? ' selected' : ''}>Sort: Default</option>
            <option value="size" class="bg-slate-900 text-slate-100"${sortMode === 'size' ? ' selected' : ''}>Sort: Largest Size</option>
            <option value="rating" class="bg-slate-900 text-slate-100"${sortMode === 'rating' ? ' selected' : ''}>Sort: Highest Rated</option>
            <option value="name" class="bg-slate-900 text-slate-100"${sortMode === 'name' ? ' selected' : ''}>Sort: Name</option>
          </select>
        </div>
      </header>

      <!-- Main Split Content (Crisp Vertical Divider) -->
      <div class="flex-1 min-h-0 flex flex-row overflow-hidden">
        <!-- Left Pane: Scrollable App List (Icon + Name) -->
        <aside class="w-60 sm:w-72 shrink-0 border-r border-white/10 bg-[#0e1528] overflow-y-auto p-2.5 space-y-1">
          <div id="market-app-list" class="space-y-1"></div>
        </aside>

        <!-- Right Pane: Selected App Details -->
        <section id="market-detail-pane" class="flex-1 min-w-0 overflow-y-auto bg-[#0b1120]"></section>
      </div>
    </div>
  `,
  onMount: () => {
    const pending = marketService.consumePendingSelectedId();
    if (pending && marketService.getEntry(pending)) {
      selectedAppId = pending;
      activeCategory = 'All';
    }
    searchQuery = '';
    const root = document.getElementById('mash-market-root');
    if (root) refreshIcons(root);
    renderAll();

    const updateCount = () => {
      const countEl = document.getElementById('market-installed-count');
      if (countEl) {
        const info = marketService.getInstalledAppsStorage();
        countEl.textContent = `${info.count} of ${marketService.getCatalog().length} installed${info.bytes > 0 ? ` · ${info.sizeFormatted}` : ''}`;
      }
    };
    updateCount();

    if (marketEventHandler) {
      window.removeEventListener(MARKET_CHANGED_EVENT, marketEventHandler);
    }
    marketEventHandler = () => {
      updateCount();
      renderAppList();
      renderDetailPane();
    };
    window.addEventListener(MARKET_CHANGED_EVENT, marketEventHandler);
  },
  onClose: () => {
    if (marketEventHandler) {
      window.removeEventListener(MARKET_CHANGED_EVENT, marketEventHandler);
      marketEventHandler = null;
    }
  }
};
