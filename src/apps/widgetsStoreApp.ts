// MashOS Widgets Store & Widget Engine Control Center App
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';
import { MARKET_CHANGED_EVENT, marketService } from '../core/marketService.ts';
import {
  ALL_WIDGET_CATALOG,
  STORE_WIDGET_CATALOG,
  SYSTEM_WIDGET_CATALOG,
  getWidgetCatalogEntry,
  type StoreWidgetType,
  type WidgetCatalogEntry,
  type WidgetPermissionKey,
  type WidgetSize,
  type WidgetTheme
} from '../core/widgetCatalog.ts';
import { WIDGET_ENGINE_CHANGED_EVENT, desktopWidgetManager } from '../core/widgetManager.ts';

type StoreTab = 'store' | 'system' | 'layout' | 'engine' | 'permissions';

class WidgetsStoreController {
  private activeTab: StoreTab = 'store';
  private searchQuery = '';
  private selectedCategory = 'All';
  private listenersBound = false;
  private syncTimer: ReturnType<typeof setInterval> | null = null;

  public init() {
    this.bindListeners();
    this.render();
  }

  public setTab(tab: StoreTab) {
    this.activeTab = tab;
    this.render();
  }

  public setSearch(q: string) {
    this.searchQuery = q;
    this.renderBody();
  }

  public setCategory(cat: string) {
    this.selectedCategory = cat;
    this.render();
  }

  private bindListeners() {
    if (this.listenersBound) return;
    this.listenersBound = true;

    const refreshIfOpen = () => {
      if (document.getElementById('widgets-store-root')) {
        this.render();
      }
    };
    window.addEventListener(WIDGET_ENGINE_CHANGED_EVENT, refreshIfOpen);
    window.addEventListener(MARKET_CHANGED_EVENT, refreshIfOpen);

    if (this.syncTimer) clearInterval(this.syncTimer);
    this.syncTimer = setInterval(refreshIfOpen, 60000);
  }

  public handleCreateMonitor(e: Event) {
    e.preventDefault();
    const nameEl = document.getElementById('ws-new-mon-name') as HTMLInputElement | null;
    const labelEl = document.getElementById('ws-new-mon-res') as HTMLInputElement | null;
    const name = nameEl?.value.trim() || '';
    if (!name) return;
    const res = labelEl?.value.trim() || '1920 x 1080 Workspace';
    const created = desktopWidgetManager.addMonitor(name, res);
    desktopWidgetManager.switchMonitor(created.id);
    if (nameEl) nameEl.value = '';
    if (labelEl) labelEl.value = '';
    this.render();
  }

  public render() {
    const root = document.getElementById('widgets-store-root');
    if (!root) return;

    const cfg = desktopWidgetManager.getEngineConfig();
    const activeWidgets = desktopWidgetManager.getWidgets();
    const installedStoreCount = desktopWidgetManager.getInstalledStoreWidgets().length;
    const activeMon = cfg.monitors.find((m) => m.id === cfg.activeMonitorId) || cfg.monitors[0];

    const navItems: Array<{ id: StoreTab; label: string; icon: string; count?: string }> = [
      { id: 'store', label: 'Widget Store', icon: 'store', count: `${installedStoreCount}/${STORE_WIDGET_CATALOG.length}` },
      { id: 'system', label: 'System Widgets', icon: 'cpu', count: `${SYSTEM_WIDGET_CATALOG.length}` },
      { id: 'layout', label: 'Active Desktop', icon: 'layers', count: `${activeWidgets.length}` },
      { id: 'engine', label: 'Widget Engine', icon: 'sliders' },
      { id: 'permissions', label: 'Permissions', icon: 'shield' }
    ];

    root.innerHTML = `
      <div class="h-full flex flex-col md:flex-row bg-slate-950 text-slate-100 select-none overflow-hidden">
        <!-- Sidebar Navigation -->
        <aside class="w-full md:w-56 shrink-0 border-b md:border-b-0 md:border-r border-white/10 bg-slate-900/70 p-3 flex flex-col justify-between gap-3">
          <div class="space-y-3">
            <div class="px-2 py-1.5 flex items-center gap-2.5">
              <div class="w-8 h-8 rounded-xl bg-violet-600/25 border border-violet-400/30 flex items-center justify-center text-violet-300 shrink-0">
                <i data-lucide="layout-grid" class="w-4 h-4"></i>
              </div>
              <div class="min-w-0">
                <div class="font-bold text-xs text-white truncate">Widgets Store</div>
                <div class="text-[10px] text-slate-400 font-mono truncate">MashOS Engine v2.0</div>
              </div>
            </div>

            <nav class="flex md:flex-col gap-1 overflow-x-auto pb-1 md:pb-0">
              ${navItems
                .map((nav) => {
                  const active = this.activeTab === nav.id;
                  return `
                  <button type="button" onclick="window.MashWidgetsStoreCtrl.setTab('${nav.id}')"
                    class="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-medium transition cursor-pointer shrink-0 ${
                      active
                        ? 'bg-violet-600 text-white shadow-sm'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }">
                    <span class="flex items-center gap-2 min-w-0">
                      <i data-lucide="${nav.icon}" class="w-3.5 h-3.5 shrink-0"></i>
                      <span class="truncate">${escapeHTML(nav.label)}</span>
                    </span>
                    ${
                      nav.count !== undefined
                        ? `<span class="text-[10px] font-mono tabular-nums ${active ? 'text-violet-100' : 'text-slate-400'}">${escapeHTML(nav.count)}</span>`
                        : ''
                    }
                  </button>
                `;
                })
                .join('')}
            </nav>
          </div>

          <div class="hidden md:block pt-3 border-t border-white/10 space-y-2 text-[11px]">
            <div class="px-2 flex items-center justify-between text-slate-400">
              <span>Display</span>
              <span class="text-white font-medium truncate max-w-[115px]">${escapeHTML(activeMon?.name || 'Primary')}</span>
            </div>
            <div class="px-2 flex items-center justify-between text-slate-400">
              <span>Performance Mode</span>
              <span class="font-mono font-semibold ${cfg.performanceMode ? 'text-amber-400' : 'text-emerald-400'}">${cfg.performanceMode ? 'ON' : 'OFF'}</span>
            </div>
            <div class="px-2 flex items-center justify-between text-slate-400">
              <span>Startup Restore</span>
              <span class="font-mono font-semibold ${cfg.startupRestore ? 'text-sky-400' : 'text-slate-500'}">${cfg.startupRestore ? 'ON' : 'OFF'}</span>
            </div>
          </div>
        </aside>

        <!-- Main Workspace -->
        <section id="widgets-store-main-body" class="flex-1 overflow-y-auto p-4 md:p-5 space-y-4">
          ${this.getTabHtml()}
        </section>
      </div>
    `;

    refreshIcons(root);
  }

  private renderBody() {
    const body = document.getElementById('widgets-store-main-body');
    if (!body) return;
    body.innerHTML = this.getTabHtml();
    refreshIcons(body);
  }

  private getTabHtml(): string {
    switch (this.activeTab) {
      case 'store':
        return this.renderStoreTab();
      case 'system':
        return this.renderSystemTab();
      case 'layout':
        return this.renderActiveLayoutTab();
      case 'engine':
        return this.renderEngineTab();
      case 'permissions':
        return this.renderPermissionsTab();
    }
  }

  private renderStoreTab(): string {
    const q = this.searchQuery.trim().toLowerCase();
    const categories = ['All', 'Math & Tools', 'Time & Focus', 'Productivity', 'Study & Finance', 'Utilities'];

    const filtered = STORE_WIDGET_CATALOG.filter((w) => {
      if (this.selectedCategory !== 'All' && w.category !== this.selectedCategory) return false;
      if (!q) return true;
      return (
        w.name.toLowerCase().includes(q) ||
        w.description.toLowerCase().includes(q) ||
        w.category.toLowerCase().includes(q) ||
        w.highlights.some((h) => h.toLowerCase().includes(q))
      );
    });

    const installedCount = desktopWidgetManager.getInstalledStoreWidgets().length;

    return `
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/10">
        <div>
          <h2 class="text-base font-bold text-white">MashOS Widget Collection</h2>
          <p class="text-xs text-slate-400">Discover and install interactive desktop widgets (${installedCount} of ${STORE_WIDGET_CATALOG.length} installed).</p>
        </div>
        <div class="relative w-full sm:w-64">
          <i data-lucide="search" class="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"></i>
          <input type="text" value="${escapeHTML(this.searchQuery)}" placeholder="Search widgets..."
            oninput="window.MashWidgetsStoreCtrl.setSearch(this.value)"
            class="w-full h-8 pl-8 pr-3 rounded-xl bg-white/5 border border-white/15 text-xs text-white placeholder-slate-400 outline-none focus:border-violet-400" />
        </div>
      </div>

      <div class="flex items-center gap-1.5 flex-wrap">
        ${categories
          .map(
            (cat) => `
          <button type="button" onclick="window.MashWidgetsStoreCtrl.setCategory('${escapeHTML(cat)}')"
            class="px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
              this.selectedCategory === cat
                ? 'bg-violet-600 text-white'
                : 'bg-white/5 hover:bg-white/10 text-slate-300'
            }">
            ${escapeHTML(cat)}
          </button>
        `
          )
          .join('')}
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
        ${
          filtered.length === 0
            ? `<div class="col-span-full py-10 text-center text-xs text-slate-400">No widgets matched "${escapeHTML(this.searchQuery)}".</div>`
            : filtered.map((item) => this.renderStoreWidgetCard(item)).join('')
        }
      </div>
    `;
  }

  private renderStoreWidgetCard(item: WidgetCatalogEntry): string {
    const installed = desktopWidgetManager.isStoreWidgetInstalled(item.type);
    const activeCount = desktopWidgetManager.getWidgets().filter((w) => w.type === item.type).length;
    const safeType = escapeHTML(item.type) as StoreWidgetType;

    return `
      <div class="p-4 rounded-2xl bg-white/[0.04] border border-white/10 flex flex-col justify-between gap-3">
        <div class="space-y-2.5">
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                <i data-lucide="${escapeHTML(item.icon)}" class="w-5 h-5" style="color:${escapeHTML(item.accentColor)}"></i>
              </div>
              <div class="min-w-0">
                <h3 class="text-sm font-semibold text-white truncate">${escapeHTML(item.name)}</h3>
                <div class="text-[11px] text-slate-400 flex items-center gap-2">
                  <span>${escapeHTML(item.category)}</span>
                  ${activeCount > 0 ? `<span class="text-emerald-400 font-mono tabular-nums">${activeCount} on screen</span>` : ''}
                </div>
              </div>
            </div>
            <span class="text-[11px] font-mono ${installed ? 'text-emerald-400' : 'text-slate-400'} shrink-0">
              ${installed ? 'Installed' : 'Available'}
            </span>
          </div>

          <p class="text-xs text-slate-300 leading-relaxed">${escapeHTML(item.description)}</p>

          <ul class="space-y-1 text-[11px] text-slate-400">
            ${item.highlights
              .map(
                (h) => `
              <li class="flex items-center gap-1.5">
                <i data-lucide="check" class="w-3 h-3 text-violet-400 shrink-0"></i>
                <span>${escapeHTML(h)}</span>
              </li>
            `
              )
              .join('')}
          </ul>
        </div>

        <div class="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
          ${
            installed
              ? `
            <button type="button" onclick="window.DesktopWidgetMgr.addWidget('${safeType}')"
              class="flex-1 py-1.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1.5">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i>
              <span>Add to Desktop</span>
            </button>
            <button type="button" onclick="window.DesktopWidgetMgr.uninstallStoreWidget('${safeType}')"
              class="py-1.5 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 text-xs font-semibold transition cursor-pointer">
              Uninstall
            </button>
          `
              : `
            <button type="button" onclick="window.DesktopWidgetMgr.installStoreWidget('${safeType}', false)"
              class="flex-1 py-1.5 px-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition cursor-pointer">
              Install Widget
            </button>
            <button type="button" onclick="window.DesktopWidgetMgr.installStoreWidget('${safeType}', true)"
              class="py-1.5 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition cursor-pointer">
              Install &amp; Add
            </button>
          `
          }
        </div>
      </div>
    `;
  }

  private renderSystemTab(): string {
    const atlasInstalled = marketService.isInstalled('atlas');
    const activeWidgets = desktopWidgetManager.getWidgets();

    return `
      <div class="pb-3 border-b border-white/10">
        <h2 class="text-base font-bold text-white">MashOS System Widgets</h2>
        <p class="text-xs text-slate-400">Built-in desktop widgets. ATLAS AI Quick Chat appears automatically when ATLAS AI is installed.</p>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
        ${SYSTEM_WIDGET_CATALOG.map((item) => {
          const isAtlas = item.type === 'atlas_quick_chat';
          const unlocked = !isAtlas || atlasInstalled;
          const activeCount = activeWidgets.filter((w) => w.type === item.type).length;
          return `
            <div class="p-4 rounded-2xl bg-white/[0.04] border border-white/10 flex flex-col justify-between gap-3">
              <div class="space-y-2">
                <div class="flex items-start justify-between gap-3">
                  <div class="flex items-center gap-3 min-w-0">
                    <div class="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                      <i data-lucide="${escapeHTML(item.icon)}" class="w-5 h-5" style="color:${escapeHTML(item.accentColor)}"></i>
                    </div>
                    <div class="min-w-0">
                      <h3 class="text-sm font-semibold text-white truncate">${escapeHTML(item.name)}</h3>
                      <div class="text-[11px] text-slate-400 tabular-nums">
                        ${isAtlas ? 'Dynamic System Widget · ATLAS AI' : 'Core System Widget'}
                        ${activeCount > 0 ? ` · <span class="text-emerald-400">${activeCount} active</span>` : ''}
                      </div>
                    </div>
                  </div>
                </div>
                <p class="text-xs text-slate-300 leading-relaxed">${escapeHTML(item.description)}</p>
              </div>

              <div class="pt-2 border-t border-white/10 flex items-center gap-2">
                ${
                  unlocked
                    ? `
                  <button type="button" onclick="window.DesktopWidgetMgr.addWidget('${escapeHTML(item.type)}')"
                    class="flex-1 py-1.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1.5">
                    <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                    <span>Add to Desktop</span>
                  </button>
                `
                    : `
                  <button type="button" onclick="window.MarketService.openInMarket('atlas')"
                    class="flex-1 py-1.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1.5">
                    <i data-lucide="download" class="w-3.5 h-3.5"></i>
                    <span>Install ATLAS AI in Market</span>
                  </button>
                `
                }
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  private renderActiveLayoutTab(): string {
    const cfg = desktopWidgetManager.getEngineConfig();
    const widgets = desktopWidgetManager.getWidgets();
    const activeMon = cfg.monitors.find((m) => m.id === cfg.activeMonitorId) || cfg.monitors[0];

    return `
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/10">
        <div>
          <h2 class="text-base font-bold text-white">Active Display Widgets</h2>
          <p class="text-xs text-slate-400">Managing ${widgets.length} widgets on ${escapeHTML(activeMon?.name || 'Primary Display')}.</p>
        </div>
        <div class="flex items-center gap-2">
          <button type="button" onclick="window.DesktopWidgetMgr.openWidgetGallery()"
            class="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer">
            + Add Widget
          </button>
          ${
            widgets.length > 0
              ? `<button type="button" onclick="window.DesktopWidgetMgr.resetAllLayouts()"
                  class="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 text-xs font-semibold cursor-pointer">
                  Clear Display
                </button>`
              : ''
          }
        </div>
      </div>

      ${
        widgets.length === 0
          ? `<div class="py-12 text-center space-y-2">
              <div class="text-sm font-semibold text-white">No widgets on this display</div>
              <p class="text-xs text-slate-400">Add a widget from the Store Collection or System Widgets tab.</p>
            </div>`
          : `<div class="space-y-2.5">
              ${widgets
                .map((w) => {
                  const entry = getWidgetCatalogEntry(w.type) || ALL_WIDGET_CATALOG[0];
                  const safeId = escapeHTML(w.id);
                  const curSize: WidgetSize = w.size || 'medium';
                  const curTheme: WidgetTheme = w.theme || 'inherit';
                  const opacityPct = Math.round((typeof w.opacity === 'number' ? w.opacity : cfg.defaultOpacity) * 100);

                  return `
                  <div class="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div class="flex items-center gap-2.5 min-w-0">
                        <div class="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                          <i data-lucide="${escapeHTML(entry.icon)}" class="w-4 h-4" style="color:${escapeHTML(entry.accentColor)}"></i>
                        </div>
                        <div class="min-w-0">
                          <div class="text-xs font-semibold text-white truncate">${escapeHTML(entry.name)}</div>
                          <div class="text-[10px] text-slate-400 font-mono tabular-nums">
                            Pos (${w.x}, ${w.y}) · Anchor: ${w.anchorX === 'right' ? 'Right' : 'Left'}/${w.anchorY === 'bottom' ? 'Bottom' : 'Top'}
                          </div>
                        </div>
                      </div>

                      <div class="flex items-center gap-1.5 flex-wrap">
                        <button type="button" onclick="window.DesktopWidgetMgr.toggleWidgetLock('${safeId}')"
                          class="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${w.locked ? 'bg-amber-500/25 text-amber-300' : 'bg-white/10 hover:bg-white/20 text-slate-200'}">
                          ${w.locked ? 'Locked' : 'Lock'}
                        </button>
                        <button type="button" onclick="window.DesktopWidgetMgr.toggleWidgetAlwaysOnTop('${safeId}')"
                          class="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${w.alwaysOnTop ? 'bg-sky-500/25 text-sky-300' : 'bg-white/10 hover:bg-white/20 text-slate-200'}">
                          ${w.alwaysOnTop ? 'Always on Top' : 'Pin on Top'}
                        </button>
                        <button type="button" onclick="window.DesktopWidgetMgr.refreshSingleWidget('${safeId}')"
                          class="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer" title="Refresh Widget">
                          <i data-lucide="rotate-cw" class="w-3.5 h-3.5"></i>
                        </button>
                        <button type="button" onclick="window.DesktopWidgetMgr.removeWidget('${safeId}')"
                          class="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 text-[11px] font-semibold cursor-pointer">
                          Remove
                        </button>
                      </div>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-2 border-t border-white/10 text-xs">
                      <label class="space-y-1">
                        <span class="text-[10px] text-slate-400 block">Size</span>
                        <select onchange="window.DesktopWidgetMgr.setWidgetSize('${safeId}', this.value)"
                          class="w-full h-7 px-2 rounded-lg bg-slate-900 border border-white/15 text-xs text-white outline-none">
                          <option value="small" ${curSize === 'small' ? 'selected' : ''}>Small</option>
                          <option value="medium" ${curSize === 'medium' ? 'selected' : ''}>Medium</option>
                          <option value="large" ${curSize === 'large' ? 'selected' : ''}>Large</option>
                        </select>
                      </label>

                      <label class="space-y-1">
                        <span class="text-[10px] text-slate-400 block">Theme</span>
                        <select onchange="window.DesktopWidgetMgr.setWidgetTheme('${safeId}', this.value)"
                          class="w-full h-7 px-2 rounded-lg bg-slate-900 border border-white/15 text-xs text-white outline-none">
                          <option value="inherit" ${curTheme === 'inherit' ? 'selected' : ''}>Engine Default</option>
                          <option value="dark" ${curTheme === 'dark' ? 'selected' : ''}>Dark</option>
                          <option value="light" ${curTheme === 'light' ? 'selected' : ''}>Light</option>
                          <option value="amoled" ${curTheme === 'amoled' ? 'selected' : ''}>AMOLED</option>
                          <option value="glass" ${curTheme === 'glass' ? 'selected' : ''}>Frosted Glass</option>
                          <option value="nord" ${curTheme === 'nord' ? 'selected' : ''}>Nord</option>
                        </select>
                      </label>

                      <label class="space-y-1">
                        <span class="text-[10px] text-slate-400 flex justify-between">
                          <span>Transparency</span>
                          <span class="font-mono text-white tabular-nums">${opacityPct}%</span>
                        </span>
                        <input type="range" min="30" max="100" value="${opacityPct}"
                          oninput="window.DesktopWidgetMgr.setWidgetOpacity('${safeId}', Number(this.value)/100)"
                          class="w-full accent-violet-500 cursor-pointer" />
                      </label>

                      <label class="space-y-1">
                        <span class="text-[10px] text-slate-400 block">Display Monitor</span>
                        <select onchange="window.DesktopWidgetMgr.setWidgetMonitor('${safeId}', this.value)"
                          class="w-full h-7 px-2 rounded-lg bg-slate-900 border border-white/15 text-xs text-white outline-none">
                          ${cfg.monitors
                            .map(
                              (m) => `
                            <option value="${escapeHTML(m.id)}" ${m.id === cfg.activeMonitorId ? 'selected' : ''}>
                              ${escapeHTML(m.name)}
                            </option>
                          `
                            )
                            .join('')}
                        </select>
                      </label>
                    </div>
                  </div>
                `;
                })
                .join('')}
            </div>`
      }
    `;
  }

  private renderEngineTab(): string {
    const cfg = desktopWidgetManager.getEngineConfig();
    const opacityPct = Math.round(cfg.defaultOpacity * 100);

    return `
      <div class="pb-3 border-b border-white/10">
        <h2 class="text-base font-bold text-white">MashOS Widget Engine</h2>
        <p class="text-xs text-slate-400">Configure global appearance, multi-monitor layouts, auto-refresh timing, startup restore, and performance mode.</p>
      </div>

      <!-- Multi-Monitor Display Layouts -->
      <div class="p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
        <div>
          <h3 class="text-xs font-bold text-white uppercase tracking-wider">Multi-Monitor Layouts</h3>
          <p class="text-[11px] text-slate-400 mt-0.5">Maintain separate widget layouts for each virtual monitor or workspace display.</p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          ${cfg.monitors
            .map((m) => {
              const isActive = m.id === cfg.activeMonitorId;
              const count = isActive
                ? desktopWidgetManager.getWidgets().length
                : (cfg.monitorLayouts[m.id] || []).length;
              return `
              <div class="p-3 rounded-xl border ${isActive ? 'bg-violet-600/20 border-violet-400/50' : 'bg-white/5 border-white/10'} flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-xs font-semibold text-white truncate">${escapeHTML(m.name)}</div>
                  <div class="text-[10px] text-slate-400 tabular-nums">${escapeHTML(m.resolutionLabel)} · ${count} widgets</div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button type="button" onclick="window.DesktopWidgetMgr.switchMonitor('${escapeHTML(m.id)}')"
                    class="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${isActive ? 'bg-violet-600 text-white' : 'bg-white/10 hover:bg-white/20 text-white'}">
                    ${isActive ? 'Active' : 'Switch'}
                  </button>
                  ${
                    m.id !== 'display-1'
                      ? `<button type="button" onclick="window.DesktopWidgetMgr.removeMonitor('${escapeHTML(m.id)}')"
                          class="p-1 rounded-lg hover:bg-rose-500/25 text-rose-400 cursor-pointer" title="Remove Display">
                          <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                        </button>`
                      : ''
                  }
                </div>
              </div>
            `;
            })
            .join('')}
        </div>

        <form onsubmit="window.MashWidgetsStoreCtrl.handleCreateMonitor(event)" class="flex flex-wrap items-center gap-2 pt-1">
          <input id="ws-new-mon-name" type="text" placeholder="New display name (e.g. Studio 4K)" required
            class="flex-1 min-w-[160px] h-8 px-3 rounded-xl bg-white/5 border border-white/15 text-xs text-white placeholder-slate-400 outline-none focus:border-violet-400" />
          <input id="ws-new-mon-res" type="text" placeholder="Tag (e.g. Secondary Monitor)"
            class="w-44 h-8 px-3 rounded-xl bg-white/5 border border-white/15 text-xs text-white placeholder-slate-400 outline-none focus:border-violet-400" />
          <button type="submit" class="h-8 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer">
            + Add Display
          </button>
        </form>
      </div>

      <!-- Core Engine Controls -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div class="p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
          <h3 class="text-xs font-bold text-white uppercase tracking-wider">Themes &amp; Transparency</h3>
          <div class="grid grid-cols-5 gap-1.5">
            ${(['dark', 'light', 'amoled', 'glass', 'nord'] as Array<Exclude<WidgetTheme, 'inherit'>>)
              .map(
                (th) => `
              <button type="button" onclick="window.DesktopWidgetMgr.updateEngineConfig({ defaultTheme: '${th}' })"
                class="py-1.5 rounded-xl text-[11px] font-semibold capitalize cursor-pointer border ${
                  cfg.defaultTheme === th
                    ? 'bg-violet-600 border-violet-400 text-white'
                    : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
                }">
                ${th === 'amoled' ? 'AMOLED' : th}
              </button>
            `
              )
              .join('')}
          </div>
          <label class="block space-y-1.5 pt-1">
            <div class="flex items-center justify-between text-xs">
              <span class="text-slate-300">Default Widget Opacity</span>
              <span class="font-mono font-bold text-white tabular-nums">${opacityPct}%</span>
            </div>
            <input type="range" min="30" max="100" value="${opacityPct}"
              onchange="window.DesktopWidgetMgr.updateEngineConfig({ defaultOpacity: Number(this.value)/100 })"
              class="w-full accent-violet-500 cursor-pointer" />
          </label>
        </div>

        <div class="p-4 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
          <h3 class="text-xs font-bold text-white uppercase tracking-wider">Auto Refresh &amp; Runtime</h3>
          <div class="space-y-1.5">
            <span class="text-xs text-slate-300 block">Auto-Refresh Interval</span>
            <div class="grid grid-cols-5 gap-1.5">
              ${[
                { sec: 0, label: 'Off' },
                { sec: 15, label: '15s' },
                { sec: 30, label: '30s' },
                { sec: 60, label: '60s' },
                { sec: 300, label: '5m' }
              ]
                .map(
                  (opt) => `
                <button type="button" onclick="window.DesktopWidgetMgr.updateEngineConfig({ autoRefreshSec: ${opt.sec} })"
                  class="py-1.5 rounded-xl text-[11px] font-mono font-semibold cursor-pointer border ${
                    cfg.autoRefreshSec === opt.sec
                      ? 'bg-sky-600 border-sky-400 text-white'
                      : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
                  }">
                  ${opt.label}
                </button>
              `
                )
                .join('')}
            </div>
          </div>

          <div class="space-y-2 pt-1 text-xs">
            <label class="flex items-center justify-between cursor-pointer">
              <span>Startup Restore (preserve layout on boot)</span>
              <input type="checkbox" ${cfg.startupRestore ? 'checked' : ''}
                onchange="window.DesktopWidgetMgr.updateEngineConfig({ startupRestore: this.checked })"
                class="w-4 h-4 accent-violet-500 cursor-pointer" />
            </label>
            <label class="flex items-center justify-between cursor-pointer">
              <span>Lock All Widgets (disable drag across desktop)</span>
              <input type="checkbox" ${cfg.lockAll ? 'checked' : ''}
                onchange="window.DesktopWidgetMgr.updateEngineConfig({ lockAll: this.checked })"
                class="w-4 h-4 accent-amber-500 cursor-pointer" />
            </label>
            <label class="flex items-center justify-between cursor-pointer">
              <span>Performance Mode (pause telemetry &amp; polling)</span>
              <input type="checkbox" ${cfg.performanceMode ? 'checked' : ''}
                onchange="window.DesktopWidgetMgr.updateEngineConfig({ performanceMode: this.checked })"
                class="w-4 h-4 accent-emerald-500 cursor-pointer" />
            </label>
          </div>
        </div>
      </div>
    `;
  }

  private renderPermissionsTab(): string {
    const cfg = desktopWidgetManager.getEngineConfig();
    const specs: Array<{
      key: WidgetPermissionKey;
      title: string;
      desc: string;
      widgets: string;
      icon: string;
    }> = [
      {
        key: 'location',
        title: 'Location & Weather Data',
        desc: 'Allows widgets to access geolocation coordinates and fetch live regional forecasts.',
        widgets: 'Live Weather',
        icon: 'map-pin'
      },
      {
        key: 'systemMetrics',
        title: 'System Telemetry & Process Stats',
        desc: 'Allows widgets to read CPU frame load, runtime heap memory usage, and network link status.',
        widgets: 'System Status',
        icon: 'activity'
      },
      {
        key: 'storageFiles',
        title: 'Files, Documents & Contacts Storage',
        desc: 'Allows widgets to save notes, text exports, QR PNG files, and synced directory contacts.',
        widgets: 'Quick Contact, Word Counter, QR Code Generator',
        icon: 'folder'
      },
      {
        key: 'notifications',
        title: 'Desktop Alerts & Chimes',
        desc: 'Allows timer and productivity widgets to post desktop notifications upon completion.',
        widgets: 'Countdown Timer, Pomodoro Focus Timer',
        icon: 'bell'
      },
      {
        key: 'aiAccess',
        title: 'ATLAS AI Assistant Access',
        desc: 'Allows the ATLAS Quick Chat system widget to send prompts and invoke MashOS app actions.',
        widgets: 'ATLAS AI Quick Chat',
        icon: 'sparkles'
      }
    ];

    return `
      <div class="pb-3 border-b border-white/10">
        <h2 class="text-base font-bold text-white">Widget Permissions</h2>
        <p class="text-xs text-slate-400">Control what system data and OS capabilities installed widgets can access.</p>
      </div>

      <div class="space-y-2.5">
        ${specs
          .map((s) => {
            const enabled = Boolean(cfg.permissions[s.key]);
            return `
            <div class="p-4 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-4">
              <div class="flex items-start gap-3 min-w-0">
                <div class="w-9 h-9 rounded-xl ${enabled ? 'bg-violet-600/25 text-violet-300' : 'bg-white/5 text-slate-400'} flex items-center justify-center shrink-0">
                  <i data-lucide="${escapeHTML(s.icon)}" class="w-4 h-4"></i>
                </div>
                <div class="min-w-0 space-y-0.5">
                  <div class="text-xs font-semibold text-white">${escapeHTML(s.title)}</div>
                  <p class="text-[11px] text-slate-400 leading-relaxed">${escapeHTML(s.desc)}</p>
                  <div class="text-[10px] text-slate-500">Applies to: <span class="text-slate-300">${escapeHTML(s.widgets)}</span></div>
                </div>
              </div>
              <label class="inline-flex items-center gap-2 shrink-0 cursor-pointer">
                <span class="text-[11px] font-mono ${enabled ? 'text-emerald-400' : 'text-slate-400'}">${enabled ? 'Allowed' : 'Blocked'}</span>
                <input type="checkbox" ${enabled ? 'checked' : ''}
                  onchange="window.DesktopWidgetMgr.setPermission('${s.key}', this.checked)"
                  class="w-4 h-4 accent-violet-500 cursor-pointer" />
              </label>
            </div>
          `;
          })
          .join('')}
      </div>
    `;
  }
}

export const widgetsStoreCtrl = new WidgetsStoreController();
(window as any).MashWidgetsStoreCtrl = widgetsStoreCtrl;

export const widgetsStoreApp: AppDefinition = {
  id: 'widgets_store',
  name: 'Widgets Store',
  icon: 'layout-grid',
  width: '960px',
  height: '640px',
  render: () => `<div id="widgets-store-root" class="h-full w-full"></div>`,
  onMount: () => {
    widgetsStoreCtrl.init();
  }
};
