// MashOS Modular Desktop Widget Engine & Collection
// Supports 8 System Widgets (including ATLAS AI Quick Chat) + 14 Store Widgets,
// Dual-layer Always-on-Top stacking over app windows, edge-anchored fullscreen-safe
// positioning, multi-monitor layouts, per-widget size/lock/theme/opacity, auto-refresh,
// startup restore, permissions, performance mode, and Firebase Cloud sync.

import QRCode from 'qrcode';
import { weatherService } from './weatherService.ts';
import { escapeHTML, refreshIcons } from './utils.ts';
import { CLOUD_APP_STATE_EVENT, CLOUD_CRITICAL_SYNC_EVENT, CLOUD_DESKTOP_EVENT, userCloudSync } from './userCloudSync.ts';
import { desktopManager } from './desktopManager.ts';
import { addSyncedContact, getSyncedContactsList, syncContactsFromCloudNow } from '../apps/contactsApp.ts';
import { isVmSandboxMode } from './vmSandbox.ts';
import { processManager } from './processManager.ts';
import { MARKET_CHANGED_EVENT, marketService } from './marketService.ts';
import { filesystem } from './filesystem.ts';
import { notifications } from './notifications.ts';
import { soundSystem } from './soundSystem.ts';
import { establishServerProxySession, getFirebaseIdToken } from './firebase.ts';
import { appChangeTracker } from './appChangeTracker.ts';
import {
  ALL_WIDGET_CATALOG,
  DEFAULT_ENGINE_CONFIG,
  STORE_WIDGET_CATALOG,
  SYSTEM_WIDGET_CATALOG,
  getWidgetCatalogEntry,
  getWidgetDimensions,
  type DesktopWidget,
  type StoreWidgetType,
  type SystemWidgetType,
  type WidgetCatalogEntry,
  type WidgetEngineConfig,
  type WidgetMonitorProfile,
  type WidgetPermissionKey,
  type WidgetPermissions,
  type WidgetSize,
  type WidgetTheme,
  type WidgetType
} from './widgetCatalog.ts';
import { evaluateMathExpression, UNIT_DOMAINS, type UnitDomain } from './widgetMath.ts';
import {
  computeTextStats,
  formatCountdownSec,
  formatStopwatchMs,
  getWidgetThemeTokens,
  renderBatteryWidgetHtml,
  type BatteryTelemetry,
  renderAtlasQuickChatHtml,
  renderBudgetPlannerWidgetHtml,
  renderCalculatorWidgetHtml,
  renderCountdownWidgetHtml,
  renderDailyGoalsWidgetHtml,
  renderFlashcardsWidgetHtml,
  renderHabitTrackerWidgetHtml,
  renderPomodoroWidgetHtml,
  renderQrGeneratorWidgetHtml,
  renderScientificCalculatorWidgetHtml,
  renderStopwatchWidgetHtml,
  renderStudyTrackerWidgetHtml,
  renderTodoListWidgetHtml,
  renderUnitConverterWidgetHtml,
  renderWordCounterWidgetHtml,
  todayIsoDate
} from './widgetRenderers.ts';

export type {
  DesktopWidget,
  StoreWidgetType,
  SystemWidgetType,
  WidgetCatalogEntry,
  WidgetEngineConfig,
  WidgetMonitorProfile,
  WidgetPermissionKey,
  WidgetPermissions,
  WidgetSize,
  WidgetTheme,
  WidgetType
};

export const WIDGET_ENGINE_CHANGED_EVENT = 'mashos_widgets_changed';

const VALID_TYPES = new Set<string>(ALL_WIDGET_CATALOG.map((w) => w.type));
const STORE_TYPE_SET = new Set<string>(STORE_WIDGET_CATALOG.map((w) => w.type));
const ENGINE_CLOUD_APP_ID = 'widget_engine';
const STORE_CLOUD_APP_ID = 'widget_store';
const DEFAULTS_CLOUD_APP_ID = 'widget_defaults';
const MAX_DELETED_TOMBSTONES = 100;

interface LocalWidgetSnapshot {
  layoutUpdatedAt: number;
  widgets: DesktopWidget[];
  deletedIds: string[];
  dismissedDefaults: {
    system_status?: boolean;
    atlas_quick_chat?: boolean;
  };
  monitorLayouts?: Record<string, DesktopWidget[]>;
}

function cloneDefaultConfig(): WidgetEngineConfig {
  return {
    defaultTheme: DEFAULT_ENGINE_CONFIG.defaultTheme,
    defaultOpacity: DEFAULT_ENGINE_CONFIG.defaultOpacity,
    autoRefreshSec: DEFAULT_ENGINE_CONFIG.autoRefreshSec,
    startupRestore: DEFAULT_ENGINE_CONFIG.startupRestore,
    performanceMode: DEFAULT_ENGINE_CONFIG.performanceMode,
    lockAll: DEFAULT_ENGINE_CONFIG.lockAll,
    activeMonitorId: DEFAULT_ENGINE_CONFIG.activeMonitorId,
    monitors: DEFAULT_ENGINE_CONFIG.monitors.map((m) => ({ ...m })),
    monitorLayouts: {},
    permissions: { ...DEFAULT_ENGINE_CONFIG.permissions }
  };
}

export class DesktopWidgetManager {
  private widgets: DesktopWidget[] = [];
  private engineConfig: WidgetEngineConfig = cloneDefaultConfig();
  private installedStoreWidgets: Set<string> = new Set();

  private container: HTMLElement | null = null;
  private topContainer: HTMLElement | null = null;
  private tickInterval: ReturnType<typeof setInterval> | null = null;
  private autoRefreshTimer: ReturnType<typeof setInterval> | null = null;
  private listenersBound = false;
  private workspaceObserver: ResizeObserver | null = null;
  private weatherUnsub: (() => void) | null = null;
  private cpuSampleRaf: number | null = null;
  private lastRafTs = 0;
  private smoothedCpuPct = 12;
  private lastNetBytes = 0;
  private netRateKbps = 0;
  private localSysWidgetSeededGuest = false;
  private resizeRaf: number | null = null;
  private resizeSettleTimer: ReturnType<typeof setTimeout> | null = null;
  private qrDebounceTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();
  private atlasWidgetDismissed = false;
  private systemWidgetDismissed = false;
  private deletedWidgetIds: string[] = [];
  private layoutUpdatedAt = 0;
  private startupClearApplied = false;
  private initialized = false;
  private cachedBattery: BatteryTelemetry | undefined;

  public isInitialized(): boolean {
    return this.initialized;
  }

  private getLocalCacheKey(): string {
    const uid = userCloudSync.getUid();
    return `mashos_widgets_v2_${uid || 'guest'}`;
  }

  private readLocalSnapshot(): LocalWidgetSnapshot | null {
    if (typeof localStorage === 'undefined' || isVmSandboxMode()) return null;
    try {
      const raw = localStorage.getItem(this.getLocalCacheKey());
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      return {
        layoutUpdatedAt: Number(parsed.layoutUpdatedAt || 0),
        widgets: Array.isArray(parsed.widgets)
          ? parsed.widgets.filter((w: any) => w && VALID_TYPES.has(w.type)).map((w: any) => ({ ...w }))
          : [],
        deletedIds: Array.isArray(parsed.deletedIds)
          ? parsed.deletedIds.filter((id: any) => typeof id === 'string').slice(-MAX_DELETED_TOMBSTONES)
          : [],
        dismissedDefaults: {
          system_status: Boolean(parsed.dismissedDefaults?.system_status),
          atlas_quick_chat: Boolean(parsed.dismissedDefaults?.atlas_quick_chat)
        },
        monitorLayouts: parsed.monitorLayouts && typeof parsed.monitorLayouts === 'object' ? parsed.monitorLayouts : undefined
      };
    } catch {
      return null;
    }
  }

  private writeLocalSnapshot() {
    if (typeof localStorage === 'undefined' || isVmSandboxMode()) return;
    try {
      const snap: LocalWidgetSnapshot = {
        layoutUpdatedAt: this.layoutUpdatedAt,
        widgets: this.widgets.map((w) => ({ ...w })),
        deletedIds: this.deletedWidgetIds.slice(-MAX_DELETED_TOMBSTONES),
        dismissedDefaults: {
          system_status: this.systemWidgetDismissed,
          atlas_quick_chat: this.atlasWidgetDismissed
        },
        monitorLayouts: this.engineConfig.monitorLayouts
      };
      localStorage.setItem(this.getLocalCacheKey(), JSON.stringify(snap));
    } catch {
      /* ignore quota errors */
    }
  }

  private hydrateMetaFromStorage() {
    const snap = this.readLocalSnapshot();
    const desktopState = userCloudSync.getDesktopState();
    const defaultsState = userCloudSync.getAppState<{
      systemStatusSeeded?: boolean;
      systemStatusDismissed?: boolean;
      atlasQuickChatSeeded?: boolean;
      atlasQuickChatDismissed?: boolean;
      deletedIds?: string[];
      layoutUpdatedAt?: number;
    }>(DEFAULTS_CLOUD_APP_ID, {});

    const mergedDeleted = new Set<string>([
      ...(snap?.deletedIds || []),
      ...(Array.isArray(desktopState?.deletedWidgetIds) ? desktopState.deletedWidgetIds : []),
      ...(Array.isArray(defaultsState?.deletedIds) ? defaultsState.deletedIds : [])
    ]);
    this.deletedWidgetIds = Array.from(mergedDeleted).slice(-MAX_DELETED_TOMBSTONES);

    const snapTime = Number(snap?.layoutUpdatedAt || 0);
    const cloudMetaTime = Math.max(
      Number(desktopState?.widgetLayoutUpdatedAt || 0),
      Number(defaultsState?.layoutUpdatedAt || 0)
    );
    const cloudSystemDismissed = Boolean(
      desktopState?.dismissedDefaultWidgets?.system_status || defaultsState?.systemStatusDismissed
    );
    const cloudAtlasDismissed = Boolean(
      desktopState?.dismissedDefaultWidgets?.atlas_quick_chat || defaultsState?.atlasQuickChatDismissed
    );

    if (snap && snapTime > cloudMetaTime) {
      this.systemWidgetDismissed = Boolean(snap.dismissedDefaults?.system_status);
      this.atlasWidgetDismissed = Boolean(snap.dismissedDefaults?.atlas_quick_chat);
    } else if (cloudMetaTime > 0) {
      this.systemWidgetDismissed = cloudSystemDismissed;
      this.atlasWidgetDismissed = cloudAtlasDismissed;
    } else {
      this.systemWidgetDismissed = Boolean(snap?.dismissedDefaults?.system_status || cloudSystemDismissed);
      this.atlasWidgetDismissed = Boolean(snap?.dismissedDefaults?.atlas_quick_chat || cloudAtlasDismissed);
    }

    this.layoutUpdatedAt = Math.max(
      this.layoutUpdatedAt || 0,
      snapTime,
      cloudMetaTime
    );
    if (this.systemWidgetDismissed || defaultsState?.systemStatusSeeded) {
      this.localSysWidgetSeededGuest = true;
    }
  }

  private getAtomicDesktopWidgetPatch(widgetsList: DesktopWidget[]) {
    return {
      widgets: widgetsList,
      widgetLayoutUpdatedAt: this.layoutUpdatedAt,
      deletedWidgetIds: this.deletedWidgetIds.slice(-MAX_DELETED_TOMBSTONES),
      dismissedDefaultWidgets: {
        system_status: this.systemWidgetDismissed,
        atlas_quick_chat: this.atlasWidgetDismissed
      }
    };
  }

  private persistDefaultsMeta(extra: Record<string, any> = {}) {
    if (isVmSandboxMode()) return;
    const prev = userCloudSync.getAppState<Record<string, any>>(DEFAULTS_CLOUD_APP_ID, {});
    userCloudSync.setAppState(
      DEFAULTS_CLOUD_APP_ID,
      {
        ...prev,
        ...extra,
        systemStatusDismissed: this.systemWidgetDismissed,
        atlasQuickChatDismissed: this.atlasWidgetDismissed,
        deletedIds: this.deletedWidgetIds.slice(-MAX_DELETED_TOMBSTONES),
        layoutUpdatedAt: this.layoutUpdatedAt
      },
      true
    );
  }

  private isWorkspaceReadyForLayout(): boolean {
    const ws = document.getElementById('workspace');
    if (!ws) return false;
    return ws.clientWidth >= 360 && ws.clientHeight >= 260;
  }

  public init() {
    this.ensureContainers();
    this.hydrateMetaFromStorage();
    this.loadEngineConfig();
    this.loadInstalledStoreWidgets();
    this.loadWidgetsForActiveMonitor();
    this.initialized = true;

    if (!this.engineConfig.startupRestore && !this.startupClearApplied) {
      this.startupClearApplied = true;
      this.widgets = [];
    }

    this.syncWidgetsStoreLifecycle();
    this.ensureDefaultSystemStatusWidget();
    this.syncAtlasWidgetLifecycle(false);
    this.syncTopLayerBounds();
    this.renderAll();
    this.startTicking();
    this.setupAutoRefreshTimer();
    this.startCpuJitterSampler();
    this.initBatteryMonitor();

    if (this.weatherUnsub) {
      this.weatherUnsub();
      this.weatherUnsub = null;
    }
    this.weatherUnsub = weatherService.subscribe(() => {
      if (this.engineConfig.permissions.location) {
        this.refreshTypeWidgets('weather');
      }
    });

    if (!this.listenersBound) {
      this.listenersBound = true;

      const scheduleReposition = () => {
        if (this.resizeRaf !== null) cancelAnimationFrame(this.resizeRaf);
        this.resizeRaf = requestAnimationFrame(() => {
          this.resizeRaf = null;
          this.syncTopLayerBounds();
          this.repositionAllWidgets();
        });
        if (this.resizeSettleTimer) clearTimeout(this.resizeSettleTimer);
        this.resizeSettleTimer = setTimeout(() => {
          this.syncTopLayerBounds();
          this.repositionAllWidgets();
        }, 90);
      };

      window.addEventListener('resize', scheduleReposition);
      document.addEventListener('fullscreenchange', scheduleReposition);
      document.addEventListener('webkitfullscreenchange', scheduleReposition);
      window.addEventListener('mashos_launcher_changed', () => {
        setTimeout(scheduleReposition, 90);
      });

      // Observe #workspace directly so widgets re-align cleanly once the desktop becomes visible
      if (typeof ResizeObserver !== 'undefined') {
        const wsEl = document.getElementById('workspace');
        if (wsEl) {
          this.workspaceObserver?.disconnect();
          this.workspaceObserver = new ResizeObserver(() => {
            if (this.isWorkspaceReadyForLayout()) {
              scheduleReposition();
            }
          });
          this.workspaceObserver.observe(wsEl);
        }
      }

      window.addEventListener('mashos_user_unlocked', () => {
        setTimeout(() => {
          this.syncWidgetsStoreLifecycle();
          this.ensureDefaultSystemStatusWidget();
          this.syncAtlasWidgetLifecycle(false);
          this.syncTopLayerBounds();
          this.repositionAllWidgets();
        }, 60);
      });

      window.addEventListener('mashos_user_changed', () => {
        this.localSysWidgetSeededGuest = false;
        this.startupClearApplied = false;
        this.layoutUpdatedAt = 0;
        this.deletedWidgetIds = [];
        this.systemWidgetDismissed = false;
        this.atlasWidgetDismissed = false;
        this.hydrateMetaFromStorage();
        this.loadEngineConfig();
        this.loadInstalledStoreWidgets();
        this.loadWidgetsForActiveMonitor();
        if (!this.engineConfig.startupRestore) {
          this.widgets = [];
        }
        this.syncWidgetsStoreLifecycle();
        this.ensureDefaultSystemStatusWidget();
        this.syncAtlasWidgetLifecycle(false);
        this.renderAll();
        this.setupAutoRefreshTimer();
        this.startCpuJitterSampler();
        this.emitChanged();
      });

      window.addEventListener(CLOUD_DESKTOP_EVENT, () => {
        this.hydrateMetaFromStorage();
        this.loadWidgetsForActiveMonitor();
        this.syncWidgetsStoreLifecycle();
        this.ensureDefaultSystemStatusWidget();
        this.syncAtlasWidgetLifecycle(false);
        this.renderAll();
        this.emitChanged();
      });

      window.addEventListener(CLOUD_CRITICAL_SYNC_EVENT, () => {
        this.hydrateMetaFromStorage();
        this.loadEngineConfig();
        this.loadInstalledStoreWidgets();
        this.loadWidgetsForActiveMonitor();
        this.syncWidgetsStoreLifecycle();
        this.ensureDefaultSystemStatusWidget();
        this.syncAtlasWidgetLifecycle(false);
        this.renderAll();
        this.setupAutoRefreshTimer();
        this.startCpuJitterSampler();
        this.emitChanged();
      });

      window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
        const appId = (ev as CustomEvent)?.detail?.appId;
        if (appId === DEFAULTS_CLOUD_APP_ID) {
          this.hydrateMetaFromStorage();
          this.loadWidgetsForActiveMonitor();
          this.ensureDefaultSystemStatusWidget();
          this.syncAtlasWidgetLifecycle(false);
          this.renderAll();
        } else if (appId === ENGINE_CLOUD_APP_ID) {
          this.hydrateMetaFromStorage();
          this.loadEngineConfig();
          this.loadWidgetsForActiveMonitor();
          this.syncWidgetsStoreLifecycle();
          this.renderAll();
          this.setupAutoRefreshTimer();
          this.startCpuJitterSampler();
          this.emitChanged();
        } else if (appId === STORE_CLOUD_APP_ID) {
          this.loadInstalledStoreWidgets();
          this.syncWidgetsStoreLifecycle();
          this.emitChanged();
        } else if (appId === 'market_installed') {
          this.syncWidgetsStoreLifecycle();
          this.syncAtlasWidgetLifecycle(false);
        }
      });

      window.addEventListener(MARKET_CHANGED_EVENT, () => {
        this.syncWidgetsStoreLifecycle();
        this.syncAtlasWidgetLifecycle(false);
      });

      window.addEventListener('online', () => this.tickAllLiveWidgets());
      window.addEventListener('offline', () => this.tickAllLiveWidgets());

      document.addEventListener('click', (e) => {
        const ctx = document.getElementById('widget-card-context-menu');
        if (ctx && !ctx.contains(e.target as Node)) {
          ctx.remove();
        }
      });
    }

    void syncContactsFromCloudNow().then(() => {
      if (this.widgets.some((w) => w.type === 'contact')) {
        this.refreshTypeWidgets('contact');
      }
    });
  }

  private emitChanged() {
    window.dispatchEvent(
      new CustomEvent(WIDGET_ENGINE_CHANGED_EVENT, {
        detail: {
          activeMonitorId: this.engineConfig.activeMonitorId,
          widgetCount: this.widgets.length,
          installedStoreCount: this.installedStoreWidgets.size
        }
      })
    );
  }

  // --- Containers & Stacking Layers ---
  // Normal widgets stay in #desktop-widgets-layer (inside #workspace).
  // Always-on-top widgets live in #desktop-widgets-top-layer (sibling above #windows-container z-30, below Dock z-40)
  // matched dynamically to #workspace's client bounding box so coordinates match 1:1.
  private ensureContainers() {
    let base = document.getElementById('desktop-widgets-layer');
    if (!base) {
      base = document.createElement('div');
      base.id = 'desktop-widgets-layer';
      base.className = 'absolute inset-0 pointer-events-none z-15 overflow-hidden';
      const workspace = document.getElementById('workspace');
      if (workspace) {
        workspace.appendChild(base);
      } else {
        document.body.appendChild(base);
      }
    }
    this.container = base;

    let top = document.getElementById('desktop-widgets-top-layer');
    if (!top) {
      top = document.createElement('div');
      top.id = 'desktop-widgets-top-layer';
      top.className = 'fixed pointer-events-none z-[35] overflow-hidden';
      const windowsEl = document.getElementById('windows-container');
      const desktopEnv = document.getElementById('desktop-env');
      if (windowsEl && windowsEl.parentElement) {
        windowsEl.parentElement.insertBefore(top, windowsEl.nextSibling);
      } else if (desktopEnv) {
        desktopEnv.appendChild(top);
      } else {
        document.body.appendChild(top);
      }
    }
    this.topContainer = top;
    this.syncTopLayerBounds();
  }

  private syncTopLayerBounds() {
    if (!this.topContainer) return;
    const ws = document.getElementById('workspace');
    if (ws) {
      const rect = ws.getBoundingClientRect();
      this.topContainer.style.left = `${Math.round(rect.left)}px`;
      this.topContainer.style.top = `${Math.round(rect.top)}px`;
      this.topContainer.style.width = `${Math.max(200, Math.round(rect.width))}px`;
      this.topContainer.style.height = `${Math.max(200, Math.round(rect.height))}px`;
    } else {
      this.topContainer.style.left = '0px';
      this.topContainer.style.top = '0px';
      this.topContainer.style.width = `${window.innerWidth}px`;
      this.topContainer.style.height = `${window.innerHeight}px`;
    }
  }

  private getLayerDimensions(): { layerW: number; layerH: number } {
    const ws = document.getElementById('workspace');
    const grid = desktopManager.getWorkspaceGridInfo();
    const layerW = Math.max(320, ws?.clientWidth || this.container?.clientWidth || grid.layerW || window.innerWidth);
    const layerH = Math.max(280, ws?.clientHeight || this.container?.clientHeight || grid.layerH || window.innerHeight);
    return { layerW, layerH };
  }

  // --- Persistence & Multi-Monitor State ---
  private loadEngineConfig() {
    const raw = userCloudSync.getAppState<Partial<WidgetEngineConfig>>(ENGINE_CLOUD_APP_ID, {});
    const def = cloneDefaultConfig();
    const monitors =
      Array.isArray(raw?.monitors) && raw.monitors.length > 0
        ? raw.monitors
            .filter((m) => m && typeof m.id === 'string' && typeof m.name === 'string')
            .map((m) => ({
              id: m.id,
              name: m.name,
              resolutionLabel: typeof m.resolutionLabel === 'string' ? m.resolutionLabel : 'Custom Display'
            }))
        : def.monitors;

    const activeMonitorId =
      typeof raw?.activeMonitorId === 'string' && monitors.some((m) => m.id === raw.activeMonitorId)
        ? raw.activeMonitorId
        : monitors[0].id;

    const localSnap = this.readLocalSnapshot();
    const localTime = Number(localSnap?.layoutUpdatedAt || 0);
    const engineCloudTime = userCloudSync.getAppStateUpdatedAt(ENGINE_CLOUD_APP_ID);
    const defaultsTime = Number(
      userCloudSync.getAppState<{ layoutUpdatedAt?: number }>(DEFAULTS_CLOUD_APP_ID, {})?.layoutUpdatedAt || 0
    );
    const desktopWidgetTime = Number(userCloudSync.getDesktopState()?.widgetLayoutUpdatedAt || 0);
    const deletedSet = new Set(this.deletedWidgetIds);
    const preferLocalLayouts =
      Boolean(localSnap?.monitorLayouts) &&
      localTime > Math.max(engineCloudTime, desktopWidgetTime, defaultsTime);

    const rawLayouts = preferLocalLayouts
      ? localSnap!.monitorLayouts!
      : (raw?.monitorLayouts && typeof raw.monitorLayouts === 'object' ? raw.monitorLayouts : {});
    const monitorLayouts: Record<string, DesktopWidget[]> = {};
    for (const [mId, list] of Object.entries(rawLayouts)) {
      if (Array.isArray(list)) {
        monitorLayouts[mId] = list
          .filter((w) => w && VALID_TYPES.has(w.type) && !deletedSet.has(w.id))
          .map((w) => ({ ...w }));
      }
    }

    const perms: WidgetPermissions = {
      location: raw?.permissions?.location !== undefined ? Boolean(raw.permissions.location) : true,
      systemMetrics: raw?.permissions?.systemMetrics !== undefined ? Boolean(raw.permissions.systemMetrics) : true,
      storageFiles: raw?.permissions?.storageFiles !== undefined ? Boolean(raw.permissions.storageFiles) : true,
      notifications: raw?.permissions?.notifications !== undefined ? Boolean(raw.permissions.notifications) : true,
      aiAccess: raw?.permissions?.aiAccess !== undefined ? Boolean(raw.permissions.aiAccess) : true
    };

    const validThemes: Array<Exclude<WidgetTheme, 'inherit'>> = ['dark', 'light', 'amoled', 'glass', 'nord'];
    const defaultTheme = validThemes.includes(raw?.defaultTheme as any)
      ? (raw!.defaultTheme as Exclude<WidgetTheme, 'inherit'>)
      : 'dark';

    const defaultOpacity =
      typeof raw?.defaultOpacity === 'number' && Number.isFinite(raw.defaultOpacity)
        ? Math.max(0.3, Math.min(1, raw.defaultOpacity))
        : 0.92;

    this.engineConfig = {
      defaultTheme,
      defaultOpacity,
      autoRefreshSec:
        typeof raw?.autoRefreshSec === 'number' && [0, 15, 30, 60, 300].includes(raw.autoRefreshSec)
          ? raw.autoRefreshSec
          : 60,
      startupRestore: raw?.startupRestore !== undefined ? Boolean(raw.startupRestore) : true,
      performanceMode: raw?.performanceMode !== undefined ? Boolean(raw.performanceMode) : false,
      lockAll: raw?.lockAll !== undefined ? Boolean(raw.lockAll) : false,
      activeMonitorId,
      monitors,
      monitorLayouts,
      permissions: perms
    };
  }

  private saveEngineConfig() {
    if (isVmSandboxMode()) return;
    userCloudSync.setAppState(ENGINE_CLOUD_APP_ID, this.engineConfig, true);
  }

  private loadInstalledStoreWidgets() {
    if (isVmSandboxMode()) {
      this.installedStoreWidgets = new Set();
      return;
    }
    const raw = userCloudSync.getAppState<{ installed?: string[] }>(STORE_CLOUD_APP_ID, { installed: [] });
    const list = Array.isArray(raw?.installed) ? raw.installed : [];
    this.installedStoreWidgets = new Set(list.filter((t) => typeof t === 'string' && STORE_TYPE_SET.has(t)));
  }

  private saveInstalledStoreWidgets() {
    if (isVmSandboxMode()) return;
    userCloudSync.setAppState(
      STORE_CLOUD_APP_ID,
      { installed: Array.from(this.installedStoreWidgets) },
      true
    );
  }

  private isMarketStateAuthoritative(): boolean {
    if (!marketService.isInitialized()) return false;
    const uid = userCloudSync.getUid();
    if (!uid || isVmSandboxMode()) return true;
    return userCloudSync.hasLoadedApp('market_installed');
  }

  private filterValidWidgets(list: DesktopWidget[]): DesktopWidget[] {
    const deletedSet = new Set(this.deletedWidgetIds);
    const blockStore = this.isMarketStateAuthoritative() && !marketService.isInstalled('widgets_store');
    return list
      .filter((w) => {
        if (!w || !VALID_TYPES.has(w.type)) return false;
        if (deletedSet.has(w.id)) return false;
        if (blockStore && STORE_TYPE_SET.has(w.type)) return false;
        if (w.type === 'system_status' && this.systemWidgetDismissed) return false;
        if (w.type === 'atlas_quick_chat' && this.atlasWidgetDismissed) return false;
        return true;
      })
      .map((w) => ({ ...w }));
  }

  private loadWidgetsForActiveMonitor() {
    const activeId = this.engineConfig.activeMonitorId;
    const localSnap = this.readLocalSnapshot();
    const savedMonitorList = this.engineConfig.monitorLayouts[activeId];
    const defaultsState = userCloudSync.getAppState<{ layoutUpdatedAt?: number }>(DEFAULTS_CLOUD_APP_ID, {});
    const defaultsTime = Number(defaultsState?.layoutUpdatedAt || 0);
    const engineTime = userCloudSync.getAppStateUpdatedAt(ENGINE_CLOUD_APP_ID);
    const localTime = Number(localSnap?.layoutUpdatedAt || 0);
    const isSignedIn = Boolean(userCloudSync.getUid()) && !isVmSandboxMode();
    const cloudReady =
      !isSignedIn ||
      (userCloudSync.hasLoadedDesktop() && userCloudSync.hasLoadedApp(DEFAULTS_CLOUD_APP_ID));

    if (activeId === 'display-1') {
      const desktopState = userCloudSync.getDesktopState();
      const hasDesktopWidgets = Array.isArray(desktopState.widgets);
      const desktopWidgetTime = Number(desktopState.widgetLayoutUpdatedAt || 0);
      const effectiveCloudWidgetTime = Math.max(desktopWidgetTime, defaultsTime);

      // Before cloud finishes loading, display the local snapshot immediately so nothing jumps or disappears
      if (!cloudReady && localSnap) {
        this.widgets = this.filterValidWidgets(localSnap.widgets);
        this.engineConfig.monitorLayouts['display-1'] = this.widgets.map((w) => ({ ...w }));
        this.layoutUpdatedAt = Math.max(this.layoutUpdatedAt, localTime);
        return;
      }

      // Compare local snapshot timestamp specifically against desktop_state's widget timestamp
      // so partial/aborted writes across desktop_state / widget_defaults / widget_engine always heal.
      if (cloudReady && localSnap && localTime > desktopWidgetTime) {
        this.widgets = this.filterValidWidgets(localSnap.widgets);
        this.engineConfig.monitorLayouts['display-1'] = this.widgets.map((w) => ({ ...w }));
        this.layoutUpdatedAt = Math.max(this.layoutUpdatedAt, localTime);
        if (isSignedIn) {
          userCloudSync.updateDesktopState(
            this.getAtomicDesktopWidgetPatch(this.widgets.map((w) => ({ ...w }))),
            true
          );
          if (localTime > defaultsTime) {
            this.persistDefaultsMeta();
          }
          if (localTime > engineTime) {
            this.saveEngineConfig();
          }
        }
        return;
      }

      if (hasDesktopWidgets) {
        const rawDesktopWidgets = desktopState.widgets as DesktopWidget[];
        const filtered = this.filterValidWidgets(rawDesktopWidgets);
        this.widgets = filtered;
        this.engineConfig.monitorLayouts['display-1'] = filtered.map((w) => ({ ...w }));
        this.layoutUpdatedAt = Math.max(this.layoutUpdatedAt, effectiveCloudWidgetTime, localTime);
        if (cloudReady) {
          this.writeLocalSnapshot();
          if (isSignedIn) {
            if (filtered.length < rawDesktopWidgets.length) {
              userCloudSync.updateDesktopState(
                this.getAtomicDesktopWidgetPatch(filtered.map((w) => ({ ...w }))),
                true
              );
              this.saveEngineConfig();
            } else if (localSnap && localTime > engineTime) {
              this.saveEngineConfig();
            }
            if (localSnap && localTime > defaultsTime) {
              this.persistDefaultsMeta();
            }
          }
        }
        return;
      }

      if (localSnap && Array.isArray(localSnap.widgets)) {
        this.widgets = this.filterValidWidgets(localSnap.widgets);
        this.engineConfig.monitorLayouts['display-1'] = this.widgets.map((w) => ({ ...w }));
        return;
      }
    }

    if (
      cloudReady &&
      localSnap?.monitorLayouts &&
      Array.isArray(localSnap.monitorLayouts[activeId]) &&
      localTime > engineTime
    ) {
      this.widgets = this.filterValidWidgets(localSnap.monitorLayouts[activeId]);
      this.engineConfig.monitorLayouts[activeId] = this.widgets.map((w) => ({ ...w }));
      this.layoutUpdatedAt = Math.max(this.layoutUpdatedAt, localTime);
      if (isSignedIn) {
        this.saveEngineConfig();
        if (localTime > defaultsTime) {
          this.persistDefaultsMeta();
        }
      }
    } else if (Array.isArray(savedMonitorList)) {
      this.widgets = this.filterValidWidgets(savedMonitorList);
    } else if (localSnap?.monitorLayouts && Array.isArray(localSnap.monitorLayouts[activeId])) {
      this.widgets = this.filterValidWidgets(localSnap.monitorLayouts[activeId]);
    } else {
      this.widgets = [];
    }
  }

  private saveWidgets() {
    const activeId = this.engineConfig.activeMonitorId;
    const cleanList = this.widgets.map((w) => ({ ...w }));
    this.layoutUpdatedAt = Date.now();
    this.engineConfig.monitorLayouts[activeId] = cleanList;
    this.writeLocalSnapshot();
    if (activeId === 'display-1') {
      userCloudSync.updateDesktopState(this.getAtomicDesktopWidgetPatch(cleanList), true);
    }
    this.saveEngineConfig();
    this.persistDefaultsMeta();
    this.emitChanged();
  }

  // Strip all Widgets Store app widgets whenever widgets_store is confirmed uninstalled
  public syncWidgetsStoreLifecycle() {
    if (!this.isMarketStateAuthoritative()) return;
    if (marketService.isInstalled('widgets_store')) return;

    let changed = false;
    const removedIds = new Set<string>();
    const remaining = this.widgets.filter((w) => {
      if (STORE_TYPE_SET.has(w.type)) {
        removedIds.add(w.id);
        return false;
      }
      return true;
    });

    if (remaining.length !== this.widgets.length) {
      this.widgets = remaining;
      changed = true;
    }

    removedIds.forEach((id) => {
      document.getElementById(`widget-card-${id}`)?.remove();
    });

    // Also remove any lingering store cards in DOM by data-widget-type
    if (this.container || this.topContainer) {
      [this.container, this.topContainer].forEach((root) => {
        root?.querySelectorAll<HTMLElement>('[id^="widget-card-"]').forEach((el) => {
          const id = el.id.replace('widget-card-', '');
          const wType = el.dataset.widgetType || '';
          if (removedIds.has(id) || (wType && STORE_TYPE_SET.has(wType))) {
            el.remove();
          }
        });
      });
    }

    let layoutsDirty = false;
    for (const mId of Object.keys(this.engineConfig.monitorLayouts)) {
      const list = this.engineConfig.monitorLayouts[mId] || [];
      const filtered = list.filter((w) => w && !STORE_TYPE_SET.has(w.type));
      if (filtered.length !== list.length) {
        this.engineConfig.monitorLayouts[mId] = filtered;
        layoutsDirty = true;
      }
    }

    const hadInstalledStore = this.installedStoreWidgets.size > 0;
    if (hadInstalledStore) {
      this.installedStoreWidgets.clear();
      this.saveInstalledStoreWidgets();
    }

    if (changed || layoutsDirty || hadInstalledStore) {
      this.layoutUpdatedAt = Date.now();
      this.writeLocalSnapshot();
      const display1Clean = (this.engineConfig.monitorLayouts['display-1'] || []).filter((w) => !STORE_TYPE_SET.has(w.type));
      userCloudSync.updateDesktopState(this.getAtomicDesktopWidgetPatch(display1Clean), true);
      this.saveEngineConfig();
      this.persistDefaultsMeta();
      this.emitChanged();
    }
  }

  // --- Default System Status Widget + ATLAS Quick Chat Lifecycle ---
  private ensureDefaultSystemStatusWidget() {
    if (this.engineConfig.activeMonitorId !== 'display-1') return;
    if (this.systemWidgetDismissed) return;
    if (this.deletedWidgetIds.includes('widget_sys_status_default')) return;
    if (this.widgets.some((w) => w.type === 'system_status')) return;
    if (!this.engineConfig.startupRestore && this.startupClearApplied) return;
    if (!this.isWorkspaceReadyForLayout()) return;

    const uid = userCloudSync.getUid();
    if (!uid || isVmSandboxMode()) {
      if (this.localSysWidgetSeededGuest) return;
      this.localSysWidgetSeededGuest = true;
    } else {
      if (!userCloudSync.hasLoadedDesktop() || !userCloudSync.hasLoadedApp(DEFAULTS_CLOUD_APP_ID)) return;
      const desktopState = userCloudSync.getDesktopState();
      const defaultsState = userCloudSync.getAppState<{ systemStatusSeeded?: boolean; systemStatusDismissed?: boolean }>(DEFAULTS_CLOUD_APP_ID, {});
      if (
        desktopState?.dismissedDefaultWidgets?.system_status ||
        defaultsState?.systemStatusSeeded ||
        defaultsState?.systemStatusDismissed
      ) {
        return;
      }
      const isUnlocked = sessionStorage.getItem('mashos_session_unlocked') === 'true';
      if (!isUnlocked) return;
      this.persistDefaultsMeta({ systemStatusSeeded: true });
    }

    const { layerW, layerH } = this.getLayerDimensions();
    const { w: cardW, h: cardH } = this.getDefaultWidgetSize('system_status', 'medium');
    const rightOffset = 18;
    const desiredX = Math.max(16, layerW - cardW - rightOffset);
    const desiredY = 16;
    const slot = this.findGridSlotForWidget(desiredX, desiredY, cardW, cardH);

    const widget: DesktopWidget = {
      id: 'widget_sys_status_default',
      type: 'system_status',
      x: slot.x,
      y: slot.y,
      size: 'medium',
      monitorId: 'display-1',
      data: {}
    };
    this.captureAnchorsForPosition(widget, slot.x, slot.y, cardW, cardH, layerW, layerH);
    this.widgets.push(widget);
    if (!isVmSandboxMode()) {
      this.saveWidgets();
    }
    this.renderWidget(widget);
  }

  public syncAtlasWidgetLifecycle(_isMarketEvent: boolean) {
    if (!this.isMarketStateAuthoritative()) return;
    const atlasInstalled = marketService.isInstalled('atlas');
    const existing = this.widgets.filter((w) => w.type === 'atlas_quick_chat');

    if (!atlasInstalled) {
      if (existing.length > 0) {
        this.widgets = this.widgets.filter((w) => w.type !== 'atlas_quick_chat');
        existing.forEach((w) => document.getElementById(`widget-card-${w.id}`)?.remove());
        this.saveWidgets();
      }
      // Also strip from inactive monitor layouts so it cannot linger when ATLAS is uninstalled
      let dirty = false;
      for (const mId of Object.keys(this.engineConfig.monitorLayouts)) {
        const list = this.engineConfig.monitorLayouts[mId] || [];
        const filtered = list.filter((w) => w.type !== 'atlas_quick_chat');
        if (filtered.length !== list.length) {
          this.engineConfig.monitorLayouts[mId] = filtered;
          dirty = true;
        }
      }
      if (dirty) this.saveEngineConfig();
      this.atlasWidgetDismissed = false;
      this.deletedWidgetIds = this.deletedWidgetIds.filter((id) => id !== 'widget_atlas_quick_chat');
      return;
    }

    // ATLAS AI is installed -> ensure ATLAS Quick Chat appears on desktop automatically if not previously seeded or dismissed
    if (existing.length === 0 && !this.atlasWidgetDismissed && !this.deletedWidgetIds.includes('widget_atlas_quick_chat')) {
      if (!this.isWorkspaceReadyForLayout()) return;
      const uid = userCloudSync.getUid();
      if (uid && !isVmSandboxMode()) {
        if (!userCloudSync.hasLoadedDesktop() || !userCloudSync.hasLoadedApp(DEFAULTS_CLOUD_APP_ID)) return;
        const desktopState = userCloudSync.getDesktopState();
        const defaultsState = userCloudSync.getAppState<{ atlasQuickChatSeeded?: boolean; atlasQuickChatDismissed?: boolean }>(DEFAULTS_CLOUD_APP_ID, {});
        if (
          desktopState?.dismissedDefaultWidgets?.atlas_quick_chat ||
          defaultsState?.atlasQuickChatSeeded ||
          defaultsState?.atlasQuickChatDismissed
        ) {
          return;
        }
        const isUnlocked = sessionStorage.getItem('mashos_session_unlocked') === 'true';
        if (!isUnlocked) return;
      }
      this.persistDefaultsMeta({ atlasQuickChatSeeded: true });

      const { layerW, layerH } = this.getLayerDimensions();
      const { w: cardW, h: cardH } = this.getDefaultWidgetSize('atlas_quick_chat', 'medium');
      const rightOffset = 18;
      const sysWidget = this.widgets.find((w) => w.type === 'system_status');
      const desiredX = Math.max(16, layerW - cardW - rightOffset);
      const desiredY = sysWidget ? sysWidget.y + this.getDefaultWidgetSize('system_status', sysWidget.size).h + 14 : 18;
      const slot = this.findGridSlotForWidget(desiredX, desiredY, cardW, cardH);

      const widget: DesktopWidget = {
        id: 'widget_atlas_quick_chat',
        type: 'atlas_quick_chat',
        x: slot.x,
        y: slot.y,
        size: 'medium',
        monitorId: this.engineConfig.activeMonitorId,
        data: { messages: [] }
      };
      this.captureAnchorsForPosition(widget, slot.x, slot.y, cardW, cardH, layerW, layerH);
      this.widgets.push(widget);
      this.saveWidgets();
      this.renderWidget(widget);
    }
  }

  // --- Engine Public API ---
  public getWidgets(): DesktopWidget[] {
    return this.widgets;
  }

  public getAllDisplayWidgetsCount(): number {
    return this.widgets.length;
  }

  public getEngineConfig(): WidgetEngineConfig {
    return {
      ...this.engineConfig,
      monitors: this.engineConfig.monitors.map((m) => ({ ...m })),
      permissions: { ...this.engineConfig.permissions },
      monitorLayouts: { ...this.engineConfig.monitorLayouts }
    };
  }

  public updateEngineConfig(partial: Partial<WidgetEngineConfig>) {
    appChangeTracker.captureWidgetEngineBaselineIfNeeded(this.engineConfig, 'widgets_store');
    const prevPerf = this.engineConfig.performanceMode;
    this.engineConfig = {
      ...this.engineConfig,
      ...partial,
      permissions: partial.permissions
        ? { ...this.engineConfig.permissions, ...partial.permissions }
        : this.engineConfig.permissions
    };
    this.saveEngineConfig();
    if (partial.autoRefreshSec !== undefined) {
      this.setupAutoRefreshTimer();
    }
    if (partial.performanceMode !== undefined && partial.performanceMode !== prevPerf) {
      this.startCpuJitterSampler();
    }
    this.renderAll();
    this.emitChanged();
  }

  public setPermission(key: WidgetPermissionKey, allowed: boolean) {
    appChangeTracker.captureWidgetEngineBaselineIfNeeded(this.engineConfig, 'widgets_store');
    this.engineConfig.permissions[key] = Boolean(allowed);
    this.saveEngineConfig();
    this.renderAll();
    this.emitChanged();
  }

  public openEnginePermissions() {
    if ((window as any).MashCore?.apps) {
      if (!marketService.isInstalled('widgets_store')) {
        void marketService.install('widgets_store').then((ok) => {
          if (ok) {
            (window as any).MashCore.apps.open('widgets_store');
            setTimeout(() => (window as any).MashWidgetsStoreCtrl?.setTab?.('permissions'), 80);
          }
        });
      } else {
        (window as any).MashCore.apps.open('widgets_store');
        setTimeout(() => (window as any).MashWidgetsStoreCtrl?.setTab?.('permissions'), 80);
      }
    }
  }

  public switchMonitor(monitorId: string) {
    if (!this.engineConfig.monitors.some((m) => m.id === monitorId)) return;
    if (this.engineConfig.activeMonitorId === monitorId) return;
    appChangeTracker.captureWidgetEngineBaselineIfNeeded(this.engineConfig, 'widgets_store');
    this.saveWidgets();
    this.engineConfig.activeMonitorId = monitorId;
    this.loadWidgetsForActiveMonitor();
    this.saveEngineConfig();
    this.renderAll();
    this.emitChanged();
  }

  public addMonitor(name: string, resolutionLabel: string = 'Custom Layout'): WidgetMonitorProfile {
    appChangeTracker.captureWidgetEngineBaselineIfNeeded(this.engineConfig, 'widgets_store');
    const cleanName = name.trim() || `Display ${this.engineConfig.monitors.length + 1}`;
    const id = `display-${Date.now().toString(36)}`;
    const profile: WidgetMonitorProfile = {
      id,
      name: cleanName,
      resolutionLabel: resolutionLabel.trim() || 'Custom Layout'
    };
    this.engineConfig.monitors.push(profile);
    this.engineConfig.monitorLayouts[id] = [];
    this.saveEngineConfig();
    this.emitChanged();
    return profile;
  }

  public removeMonitor(monitorId: string) {
    if (this.engineConfig.monitors.length <= 1 || monitorId === 'display-1') return;
    appChangeTracker.captureWidgetEngineBaselineIfNeeded(this.engineConfig, 'widgets_store');
    this.engineConfig.monitors = this.engineConfig.monitors.filter((m) => m.id !== monitorId);
    delete this.engineConfig.monitorLayouts[monitorId];
    if (this.engineConfig.activeMonitorId === monitorId) {
      this.engineConfig.activeMonitorId = this.engineConfig.monitors[0].id;
      this.loadWidgetsForActiveMonitor();
    }
    this.saveEngineConfig();
    this.renderAll();
    this.emitChanged();
  }

  public setWidgetMonitor(widgetId: string, targetMonitorId: string) {
    if (!this.engineConfig.monitors.some((m) => m.id === targetMonitorId)) return;
    if (targetMonitorId === this.engineConfig.activeMonitorId) return;
    const target = this.widgets.find((w) => w.id === widgetId);
    if (!target) return;
    this.widgets = this.widgets.filter((w) => w.id !== widgetId);
    document.getElementById(`widget-card-${widgetId}`)?.remove();

    const copy: DesktopWidget = { ...target, monitorId: targetMonitorId };
    const dest = Array.isArray(this.engineConfig.monitorLayouts[targetMonitorId])
      ? [...this.engineConfig.monitorLayouts[targetMonitorId]]
      : [];
    dest.push(copy);
    this.engineConfig.monitorLayouts[targetMonitorId] = dest;
    this.saveWidgets();
    this.emitChanged();
  }

  public resetAllLayouts() {
    const activeId = this.engineConfig.activeMonitorId;
    this.widgets.forEach((w) => {
      if (w.type === 'system_status') this.systemWidgetDismissed = true;
      if (w.type === 'atlas_quick_chat') this.atlasWidgetDismissed = true;
      if (!this.deletedWidgetIds.includes(w.id)) {
        this.deletedWidgetIds.push(w.id);
      }
    });
    if (activeId === 'display-1') {
      this.systemWidgetDismissed = true;
      this.atlasWidgetDismissed = true;
    }
    if (this.deletedWidgetIds.length > MAX_DELETED_TOMBSTONES) {
      this.deletedWidgetIds = this.deletedWidgetIds.slice(-MAX_DELETED_TOMBSTONES);
    }
    this.widgets = [];
    this.engineConfig.monitorLayouts[activeId] = [];
    this.saveWidgets();
    this.renderAll();
  }

  // --- Widget Store Install / Uninstall ---
  public isStoreWidgetInstalled(type: string): boolean {
    if (!STORE_TYPE_SET.has(type)) return true;
    return this.installedStoreWidgets.has(type);
  }

  public getInstalledStoreWidgets(): WidgetCatalogEntry[] {
    return STORE_WIDGET_CATALOG.filter((w) => this.installedStoreWidgets.has(w.type));
  }

  public installStoreWidget(type: StoreWidgetType, alsoAddToDesktop: boolean = false): boolean {
    if (!STORE_TYPE_SET.has(type)) return false;
    appChangeTracker.captureWidgetEngineBaselineIfNeeded(this.engineConfig, 'widgets_store');
    this.installedStoreWidgets.add(type);
    this.saveInstalledStoreWidgets();
    if (alsoAddToDesktop) {
      this.addWidget(type);
    } else {
      this.emitChanged();
    }
    const entry = getWidgetCatalogEntry(type);
    notifications.add(
      `${entry?.name || 'Widget'} Installed`,
      alsoAddToDesktop ? 'Added to desktop and Widget Store.' : 'Ready to add to desktop anytime.',
      'success'
    );
    return true;
  }

  public uninstallStoreWidget(type: StoreWidgetType) {
    if (!STORE_TYPE_SET.has(type)) return;
    this.installedStoreWidgets.delete(type);
    this.saveInstalledStoreWidgets();

    // Clean any active instances from current display & other monitors
    this.widgets.filter((w) => w.type === type).forEach((w) => {
      document.getElementById(`widget-card-${w.id}`)?.remove();
    });
    this.widgets = this.widgets.filter((w) => w.type !== type);
    for (const mId of Object.keys(this.engineConfig.monitorLayouts)) {
      this.engineConfig.monitorLayouts[mId] = (this.engineConfig.monitorLayouts[mId] || []).filter(
        (w) => w.type !== type
      );
    }
    this.saveWidgets();
    this.emitChanged();
  }

  public uninstallAllForStoreApp(baselineConfig: Partial<WidgetEngineConfig> | null = null) {
    this.installedStoreWidgets.clear();
    this.saveInstalledStoreWidgets();

    // Immediately remove any store widget DOM nodes
    this.widgets
      .filter((w) => STORE_TYPE_SET.has(w.type))
      .forEach((w) => {
        this.deletedWidgetIds.push(w.id);
        document.getElementById(`widget-card-${w.id}`)?.remove();
      });
    if (this.deletedWidgetIds.length > MAX_DELETED_TOMBSTONES) {
      this.deletedWidgetIds = this.deletedWidgetIds.slice(-MAX_DELETED_TOMBSTONES);
    }

    this.widgets = this.widgets.filter((w) => !STORE_TYPE_SET.has(w.type));
    const nextConfig: WidgetEngineConfig = baselineConfig
      ? {
          ...cloneDefaultConfig(),
          ...baselineConfig,
          monitors: Array.isArray(baselineConfig.monitors) && baselineConfig.monitors.length > 0
            ? baselineConfig.monitors.map((m) => ({ ...m }))
            : cloneDefaultConfig().monitors,
          permissions: {
            ...cloneDefaultConfig().permissions,
            ...(baselineConfig.permissions || {})
          },
          monitorLayouts: { ...(baselineConfig.monitorLayouts || {}) }
        }
      : cloneDefaultConfig();

    // Strip any Store widgets from restored monitor layouts too
    for (const mId of Object.keys(nextConfig.monitorLayouts)) {
      nextConfig.monitorLayouts[mId] = (nextConfig.monitorLayouts[mId] || []).filter(
        (w) => w && !STORE_TYPE_SET.has(w.type)
      );
    }
    // Preserve current non-store system widgets on active monitor
    const systemWidgetsOnActive = this.widgets.filter((w) => !STORE_TYPE_SET.has(w.type));
    nextConfig.monitorLayouts[nextConfig.activeMonitorId] = systemWidgetsOnActive;

    this.engineConfig = nextConfig;
    this.layoutUpdatedAt = Date.now();
    this.writeLocalSnapshot();
    const display1Clean = (this.engineConfig.monitorLayouts['display-1'] || []).filter((w) => !STORE_TYPE_SET.has(w.type));
    userCloudSync.updateDesktopState(this.getAtomicDesktopWidgetPatch(display1Clean), true);
    this.saveEngineConfig();
    this.persistDefaultsMeta();
    this.setupAutoRefreshTimer();
    this.startCpuJitterSampler();
    this.renderAll();
    this.emitChanged();
  }

  public getAvailableSystemWidgets(): WidgetCatalogEntry[] {
    const atlasInstalled = marketService.isInstalled('atlas');
    return SYSTEM_WIDGET_CATALOG.filter((w) => {
      if (w.requiresAppInstalled === 'atlas') return atlasInstalled;
      return true;
    });
  }

  public getAllDesktopReadyWidgets(): WidgetCatalogEntry[] {
    return [...this.getAvailableSystemWidgets(), ...this.getInstalledStoreWidgets()];
  }

  // --- Shared Desktop App Grid metrics + Edge-Anchored Grid Placement ---
  private getDefaultWidgetSize(type: WidgetType, size: WidgetSize = 'medium'): { w: number; h: number } {
    return getWidgetDimensions(type, size);
  }

  private rectsOverlap(
    ax1: number,
    ay1: number,
    ax2: number,
    ay2: number,
    bx1: number,
    by1: number,
    bx2: number,
    by2: number,
    pad: number = 2
  ): boolean {
    return ax1 < bx2 + pad && ax2 + pad > bx1 && ay1 < by2 + pad && ay2 + pad > by1;
  }

  private getWidgetFootprintCellsForRect(
    x: number,
    y: number,
    cardW: number,
    cardH: number,
    grid: ReturnType<typeof desktopManager.getWorkspaceGridInfo>
  ): Set<string> {
    const cells = new Set<string>();
    const wx1 = x;
    const wy1 = y;
    const wx2 = x + cardW;
    const wy2 = y + cardH;
    for (let c = 0; c < grid.colsCount; c++) {
      const cx1 = grid.originX + c * grid.colStep;
      const cx2 = cx1 + grid.boxW;
      if (wx1 >= cx2 + 2 || wx2 + 2 <= cx1) continue;
      for (let r = 0; r < grid.rowsCount; r++) {
        const cy1 = grid.originY + r * grid.rowStep;
        const cy2 = cy1 + grid.boxH;
        if (wy1 >= cy2 + 2 || wy2 + 2 <= cy1) continue;
        cells.add(`${c},${r}`);
      }
    }
    return cells;
  }

  public getOccupiedWidgetCells(excludeWidgetId?: string): Set<string> {
    const grid = desktopManager.getWorkspaceGridInfo();
    const { layerW, layerH } = this.getLayerDimensions();
    const list = this.initialized
      ? this.widgets
      : (userCloudSync.getDesktopState().widgets || []).filter((w) => w && VALID_TYPES.has(w.type));
    const cells = new Set<string>();
    for (const w of list) {
      if (!w || w.id === excludeWidgetId) continue;
      const el = document.getElementById(`widget-card-${w.id}`);
      const d = this.getDefaultWidgetSize(w.type, w.size || 'medium');
      const cardW = el?.offsetWidth || d.w;
      const cardH = el?.offsetHeight || d.h;
      const minX = 12;
      const minY = 12;
      const maxX = Math.max(minX, layerW - cardW - 8);
      const maxY = Math.max(minY, layerH - cardH - 8);
      let wx = Number.isFinite(w.x) ? w.x : minX;
      let wy = Number.isFinite(w.y) ? w.y : minY;
      if (w.anchorX === 'right' && typeof w.rightOffset === 'number' && Number.isFinite(w.rightOffset)) {
        wx = layerW - cardW - w.rightOffset;
      }
      if (w.anchorY === 'bottom' && typeof w.bottomOffset === 'number' && Number.isFinite(w.bottomOffset)) {
        wy = layerH - cardH - w.bottomOffset;
      }
      wx = Math.max(minX, Math.min(maxX, wx));
      wy = Math.max(minY, Math.min(maxY, wy));
      const maxCol = Math.max(0, Math.floor((layerW - 8 - cardW - grid.originX) / grid.colStep));
      const maxRow = Math.max(0, Math.floor((layerH - 8 - cardH - grid.originY) / grid.rowStep));
      const col = Math.max(0, Math.min(maxCol, Math.round((wx - grid.originX) / grid.colStep)));
      const row = Math.max(0, Math.min(maxRow, Math.round((wy - grid.originY) / grid.rowStep)));
      const sx = grid.originX + col * grid.colStep;
      const sy = grid.originY + row * grid.rowStep;
      for (const key of this.getWidgetFootprintCellsForRect(sx, sy, cardW, cardH, grid)) {
        cells.add(key);
      }
    }
    return cells;
  }

  private getOtherWidgetRects(excludeWidgetId?: string): Array<{ x1: number; y1: number; x2: number; y2: number }> {
    const { layerW, layerH } = this.getLayerDimensions();
    const rects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (const existing of this.widgets) {
      if (excludeWidgetId && existing.id === excludeWidgetId) continue;
      const ew = document.getElementById(`widget-card-${existing.id}`);
      const d = this.getDefaultWidgetSize(existing.type, existing.size || 'medium');
      const cardW = ew?.offsetWidth || d.w;
      const cardH = ew?.offsetHeight || d.h;
      const minX = 12;
      const minY = 12;
      const maxX = Math.max(minX, layerW - cardW - 8);
      const maxY = Math.max(minY, layerH - cardH - 8);
      let x = Number.isFinite(existing.x) ? existing.x : minX;
      let y = Number.isFinite(existing.y) ? existing.y : minY;
      if (existing.anchorX === 'right' && typeof existing.rightOffset === 'number' && Number.isFinite(existing.rightOffset)) {
        x = layerW - cardW - existing.rightOffset;
      }
      if (existing.anchorY === 'bottom' && typeof existing.bottomOffset === 'number' && Number.isFinite(existing.bottomOffset)) {
        y = layerH - cardH - existing.bottomOffset;
      }
      x = Math.round(Math.max(minX, Math.min(maxX, x)));
      y = Math.round(Math.max(minY, Math.min(maxY, y)));
      rects.push({ x1: x, y1: y, x2: x + cardW, y2: y + cardH });
    }
    return rects;
  }

  private findGridSlotForWidget(
    desiredX: number,
    desiredY: number,
    cardW: number,
    cardH: number,
    excludeWidgetId?: string,
    siblingRectsOverride?: Array<{ x1: number; y1: number; x2: number; y2: number }>
  ): {
    col: number;
    row: number;
    x: number;
    y: number;
    desiredHitsIcons: boolean;
    desiredHitsWidgets: boolean;
    snapped: boolean;
  } {
    const grid = desktopManager.getWorkspaceGridInfo();
    const { layerW, layerH } = this.getLayerDimensions();
    const iconRects = grid.occupiedIconRects || [];
    const widgetRects = siblingRectsOverride !== undefined ? siblingRectsOverride : this.getOtherWidgetRects(excludeWidgetId);

    const maxCol = Math.max(0, Math.floor((layerW - 8 - cardW - grid.originX) / grid.colStep));
    const maxRow = Math.max(0, Math.floor((layerH - 8 - cardH - grid.originY) / grid.rowStep));
    const targetCol = Math.max(0, Math.min(maxCol, Math.round((desiredX - grid.originX) / grid.colStep)));
    const targetRow = Math.max(0, Math.min(maxRow, Math.round((desiredY - grid.originY) / grid.rowStep)));

    const evalSlot = (c: number, r: number) => {
      const sx = Math.min(Math.max(8, layerW - cardW - 8), grid.originX + c * grid.colStep);
      const sy = Math.min(Math.max(8, layerH - cardH - 8), grid.originY + r * grid.rowStep);
      const iconOverlapCount = iconRects.reduce(
        (acc, ir) => acc + (this.rectsOverlap(sx, sy, sx + cardW, sy + cardH, ir.x1, ir.y1, ir.x2, ir.y2, 2) ? 1 : 0),
        0
      );
      const hitsWidgets = widgetRects.some((wr) =>
        this.rectsOverlap(sx, sy, sx + cardW, sy + cardH, wr.x1, wr.y1, wr.x2, wr.y2, 6)
      );
      return {
        col: c,
        row: r,
        x: Math.round(sx),
        y: Math.round(sy),
        hitsIcons: iconOverlapCount > 0,
        iconOverlapCount,
        hitsWidgets
      };
    };

    const desiredEval = evalSlot(targetCol, targetRow);
    if (!desiredEval.hitsIcons && !desiredEval.hitsWidgets) {
      return {
        col: desiredEval.col,
        row: desiredEval.row,
        x: desiredEval.x,
        y: desiredEval.y,
        desiredHitsIcons: false,
        desiredHitsWidgets: false,
        snapped: false
      };
    }

    let bestFree: ReturnType<typeof evalSlot> | null = null;
    let bestFreeDist = Infinity;
    let bestNoIcon: ReturnType<typeof evalSlot> | null = null;
    let bestNoIconDist = Infinity;
    let bestLeastIcons = desiredEval;
    let bestLeastIconsScore = desiredEval.iconOverlapCount * 1_000_000;

    for (let c = 0; c <= maxCol; c++) {
      for (let r = 0; r <= maxRow; r++) {
        const cand = evalSlot(c, r);
        const dist = (c - targetCol) * (c - targetCol) + (r - targetRow) * (r - targetRow);
        if (!cand.hitsIcons && !cand.hitsWidgets && dist < bestFreeDist) {
          bestFreeDist = dist;
          bestFree = cand;
        }
        if (!cand.hitsIcons && dist < bestNoIconDist) {
          bestNoIconDist = dist;
          bestNoIcon = cand;
        }
        const score = cand.iconOverlapCount * 1_000_000 + (cand.hitsWidgets ? 10_000 : 0) + dist;
        if (score < bestLeastIconsScore) {
          bestLeastIconsScore = score;
          bestLeastIcons = cand;
        }
      }
    }

    const chosen = bestFree || bestNoIcon || bestLeastIcons;
    return {
      col: chosen.col,
      row: chosen.row,
      x: chosen.x,
      y: chosen.y,
      desiredHitsIcons: desiredEval.hitsIcons,
      desiredHitsWidgets: desiredEval.hitsWidgets,
      snapped: true
    };
  }

  // Pure, non-mutating position resolver: never alters saved widget coordinates or anchors
  // during passive renders/resizes/hidden boot states.
  private resolveWidgetPosition(
    w: DesktopWidget,
    cardW: number,
    cardH: number,
    layerW: number,
    layerH: number,
    siblingRectsOverride?: Array<{ x1: number; y1: number; x2: number; y2: number }>,
    allowCollisionSnap: boolean = false
  ): { x: number; y: number } {
    const minX = 12;
    const minY = 12;
    const maxX = Math.max(minX, layerW - cardW - 8);
    const maxY = Math.max(minY, layerH - cardH - 8);

    const savedX = Number.isFinite(w.x) ? w.x : minX;
    const savedY = Number.isFinite(w.y) ? w.y : minY;

    // If workspace isn't ready yet (hidden login/boot), return raw saved coordinates untouched
    if (!this.isWorkspaceReadyForLayout()) {
      return { x: Math.round(savedX), y: Math.round(savedY) };
    }

    const hasSavedViewport =
      typeof w.savedLayerW === 'number' &&
      w.savedLayerW > 0 &&
      typeof w.savedLayerH === 'number' &&
      w.savedLayerH > 0;

    const sameViewport =
      hasSavedViewport &&
      Math.abs(layerW - (w.savedLayerW as number)) <= 24 &&
      Math.abs(layerH - (w.savedLayerH as number)) <= 24;

    let x = savedX;
    let y = savedY;

    if (!sameViewport) {
      // Shift using viewport delta (independent of rendered card height so dynamic widgets never jump)
      if (hasSavedViewport) {
        if (w.anchorX === 'right') {
          x = savedX + (layerW - (w.savedLayerW as number));
        }
        if (w.anchorY === 'bottom') {
          y = savedY + (layerH - (w.savedLayerH as number));
        }
      } else {
        if (w.anchorX === 'right' && typeof w.rightOffset === 'number' && Number.isFinite(w.rightOffset)) {
          x = layerW - cardW - w.rightOffset;
        }
        if (w.anchorY === 'bottom' && typeof w.bottomOffset === 'number' && Number.isFinite(w.bottomOffset)) {
          y = layerH - cardH - w.bottomOffset;
        }
      }
    }

    const clampedX = Math.round(Math.max(minX, Math.min(maxX, x)));
    const clampedY = Math.round(Math.max(minY, Math.min(maxY, y)));

    // Keep exact saved spot when on the same viewport (or when passive render shouldn't drift widgets)
    if (sameViewport || !allowCollisionSnap) {
      return { x: clampedX, y: clampedY };
    }

    const slot = this.findGridSlotForWidget(clampedX, clampedY, cardW, cardH, w.id, siblingRectsOverride);
    return { x: slot.x, y: slot.y };
  }

  private captureAnchorsForPosition(
    w: DesktopWidget,
    x: number,
    y: number,
    cardW: number,
    cardH: number,
    layerW: number,
    layerH: number
  ) {
    const grid = desktopManager.getWorkspaceGridInfo();
    const centerX = x + cardW / 2;
    const centerY = y + cardH / 2;
    if (centerX >= layerW * 0.55) {
      w.anchorX = 'right';
      w.rightOffset = Math.max(8, Math.round(layerW - cardW - x));
    } else {
      w.anchorX = 'left';
      delete w.rightOffset;
    }
    if (centerY >= layerH * 0.65) {
      w.anchorY = 'bottom';
      w.bottomOffset = Math.max(8, Math.round(layerH - cardH - y));
    } else {
      w.anchorY = 'top';
      delete w.bottomOffset;
    }
    w.x = Math.round(x);
    w.y = Math.round(y);
    w.gridCol = Math.max(0, Math.round((x - grid.originX) / Math.max(1, grid.colStep)));
    w.gridRow = Math.max(0, Math.round((y - grid.originY) / Math.max(1, grid.rowStep)));
    w.savedLayerW = Math.round(layerW);
    w.savedLayerH = Math.round(layerH);
  }

  private findFreeWidgetSlot(type: WidgetType, size: WidgetSize = 'medium'): { x: number; y: number } {
    const grid = desktopManager.getWorkspaceGridInfo();
    const { layerW, layerH } = this.getLayerDimensions();
    const { w: cardW, h: cardH } = this.getDefaultWidgetSize(type, size);

    // Prefer right/open side of workspace grid, never colliding with desktop apps or other widgets
    const preferredX = Math.max(grid.originX + grid.colStep * 2, layerW - cardW - 24);
    const preferredY = grid.originY;
    const slot = this.findGridSlotForWidget(preferredX, preferredY, cardW, cardH);
    if (!slot.desiredHitsIcons && !slot.desiredHitsWidgets) {
      return { x: slot.x, y: slot.y };
    }
    // Search column-by-column from column 2 (then fallback to any column) via findGridSlotForWidget
    const fallbackStartX = Math.min(Math.max(grid.originX, grid.originX + grid.colStep * 2), Math.max(grid.originX, layerW - cardW - 8));
    const fallbackSlot = this.findGridSlotForWidget(fallbackStartX, grid.originY, cardW, cardH);
    return { x: fallbackSlot.x, y: fallbackSlot.y };
  }

  private getDefaultDataForType(type: WidgetType): any {
    switch (type) {
      case 'sticky_note':
        return { color: 'yellow', text: 'Quick desktop note...\n- Click to edit\n- Auto-saved!' };
      case 'calendar': {
        const now = new Date();
        return { year: now.getFullYear(), month: now.getMonth() };
      }
      case 'atlas_quick_chat':
        return { messages: [] };
      case 'calculator':
        return { expr: '', result: '0', history: [], showHistory: false };
      case 'scientific_calculator':
        return { expr: '', result: '0', ans: 0, angleMode: 'DEG', history: [] };
      case 'unit_converter':
        return { domain: 'length', from: 'm', to: 'ft', value: '1' };
      case 'stopwatch':
        return { running: false, elapsedMs: 0, startedAt: 0, laps: [] };
      case 'countdown_timer':
        return { running: false, totalSec: 300, remainingSec: 300, endAt: 0 };
      case 'pomodoro_timer':
        return { mode: 'work', running: false, remainingSec: 1500, endAt: 0, cycles: 0 };
      case 'todo_list':
        return { items: [] };
      case 'habit_tracker':
        return { habits: [] };
      case 'daily_goals':
        return { goals: [] };
      case 'study_tracker':
        return { subjects: [], activeSubjectId: null, activeStartedAt: 0 };
      case 'flashcards':
        return { cards: [], index: 0, flipped: false, addMode: false };
      case 'budget_planner':
        return { limit: 500, expenses: [] };
      case 'word_counter':
        return { text: '' };
      case 'qr_generator':
        return { mode: 'url', input: 'https://mashos.local', qrDataUrl: '' };
      default:
        return {};
    }
  }

  public addWidget(type: WidgetType, initialX?: number, initialY?: number, options?: { alwaysOnTop?: boolean; size?: WidgetSize }) {
    if (!VALID_TYPES.has(type)) return;
    if (type === 'atlas_quick_chat' && !marketService.isInstalled('atlas')) {
      notifications.add('ATLAS AI Required', 'Install ATLAS AI from Market to unlock the ATLAS Quick Chat widget.', 'info');
      marketService.openInMarket('atlas');
      return;
    }
    if (STORE_TYPE_SET.has(type)) {
      if (marketService.isInitialized() && !marketService.isInstalled('widgets_store')) {
        notifications.add('Widgets Store Required', 'Install Widgets from Market to add store widgets.', 'info');
        marketService.openInMarket('widgets_store');
        return;
      }
      appChangeTracker.captureWidgetEngineBaselineIfNeeded(this.engineConfig, 'widgets_store');
      if (!this.isStoreWidgetInstalled(type)) {
        this.installedStoreWidgets.add(type);
        this.saveInstalledStoreWidgets();
      }
    }

    this.ensureContainers();
    const { layerW, layerH } = this.getLayerDimensions();
    const size: WidgetSize = options?.size || 'medium';
    const { w: defW, h: defH } = this.getDefaultWidgetSize(type, size);
    const maxX = Math.max(12, layerW - defW - 12);
    const maxY = Math.max(12, layerH - defH - 12);

    let pos: { x: number; y: number };
    if (initialX !== undefined && initialY !== undefined) {
      const rect = this.container?.getBoundingClientRect();
      const localX = rect ? initialX - rect.left : initialX;
      const localY = rect ? initialY - rect.top : initialY;
      const slot = this.findGridSlotForWidget(
        Math.max(12, Math.min(maxX, localX)),
        Math.max(12, Math.min(maxY, localY)),
        defW,
        defH
      );
      pos = { x: slot.x, y: slot.y };
    } else {
      pos = this.findFreeWidgetSlot(type, size);
    }

    const id = 'widget_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
    const widget: DesktopWidget = {
      id,
      type,
      x: pos.x,
      y: pos.y,
      size,
      locked: false,
      alwaysOnTop: Boolean(options?.alwaysOnTop),
      opacity: this.engineConfig.defaultOpacity,
      theme: 'inherit',
      monitorId: this.engineConfig.activeMonitorId,
      data: this.getDefaultDataForType(type)
    };
    this.captureAnchorsForPosition(widget, pos.x, pos.y, defW, defH, layerW, layerH);
    if (type === 'atlas_quick_chat') this.atlasWidgetDismissed = false;
    if (type === 'system_status') this.systemWidgetDismissed = false;

    this.widgets.push(widget);
    this.saveWidgets();
    this.renderWidget(widget);
    if (type === 'qr_generator') {
      this.generateQrNow(widget.id);
    }
  }

  public removeWidget(id: string) {
    const target = this.widgets.find((w) => w.id === id);
    if (target?.type === 'atlas_quick_chat') {
      this.atlasWidgetDismissed = true;
    }
    if (target?.type === 'system_status') {
      this.systemWidgetDismissed = true;
    }
    if (!this.deletedWidgetIds.includes(id)) {
      this.deletedWidgetIds.push(id);
      if (this.deletedWidgetIds.length > MAX_DELETED_TOMBSTONES) {
        this.deletedWidgetIds = this.deletedWidgetIds.slice(-MAX_DELETED_TOMBSTONES);
      }
    }
    this.widgets = this.widgets.filter((w) => w.id !== id);
    for (const mId of Object.keys(this.engineConfig.monitorLayouts)) {
      this.engineConfig.monitorLayouts[mId] = (this.engineConfig.monitorLayouts[mId] || []).filter(
        (w) => w.id !== id
      );
    }
    this.saveWidgets();
    const el = document.getElementById(`widget-card-${id}`);
    if (el) {
      el.style.transform += ' scale(0.85)';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 180);
    }
  }

  public updateWidgetData(id: string, partialData: any) {
    const w = this.widgets.find((item) => item.id === id);
    if (w) {
      w.data = { ...(w.data || {}), ...partialData };
      this.saveWidgets();
    }
  }

  // --- Per-Widget Engine Controls (Size, Lock, Always on Top, Opacity, Theme) ---
  public setWidgetSize(id: string, size: WidgetSize) {
    const w = this.widgets.find((item) => item.id === id);
    if (!w) return;
    w.size = size;
    const { w: newW, h: newH } = this.getDefaultWidgetSize(w.type, size);
    const { layerW, layerH } = this.getLayerDimensions();
    const pos = this.resolveWidgetPosition(w, newW, newH, layerW, layerH, undefined, true);
    this.captureAnchorsForPosition(w, pos.x, pos.y, newW, newH, layerW, layerH);
    this.saveWidgets();
    this.renderWidget(w);
  }

  public toggleWidgetLock(id: string) {
    const w = this.widgets.find((item) => item.id === id);
    if (!w) return;
    w.locked = !w.locked;
    this.saveWidgets();
    this.renderWidget(w);
  }

  public toggleWidgetAlwaysOnTop(id: string) {
    const w = this.widgets.find((item) => item.id === id);
    if (!w) return;
    w.alwaysOnTop = !w.alwaysOnTop;
    this.saveWidgets();
    this.renderWidget(w);
  }

  public setWidgetOpacity(id: string, opacity: number) {
    const w = this.widgets.find((item) => item.id === id);
    if (!w) return;
    w.opacity = Math.max(0.3, Math.min(1, Number(opacity) || 0.92));
    this.saveWidgets();
    const card = document.getElementById(`widget-card-${id}`);
    if (card) card.style.opacity = String(w.opacity);
  }

  public setWidgetTheme(id: string, theme: WidgetTheme) {
    const w = this.widgets.find((item) => item.id === id);
    if (!w) return;
    w.theme = theme;
    this.saveWidgets();
    this.renderWidget(w);
  }

  public refreshSingleWidget(id: string) {
    const w = this.widgets.find((item) => item.id === id);
    if (!w) return;
    if (w.type === 'weather' && this.engineConfig.permissions.location) {
      void weatherService.refreshWeather(true);
    }
    this.renderWidget(w);
  }

  // --- Rendering ---
  public renderAll() {
    this.ensureContainers();
    if (this.container) this.container.innerHTML = '';
    if (this.topContainer) this.topContainer.innerHTML = '';
    const blockStore = this.isMarketStateAuthoritative() && !marketService.isInstalled('widgets_store');
    this.widgets
      .filter((w) => !blockStore || !STORE_TYPE_SET.has(w.type))
      .forEach((w) => this.renderWidget(w));
  }

  private refreshTypeWidgets(type: WidgetType) {
    this.widgets
      .filter((w) => w.type === type)
      .forEach((w) => this.rerenderWidgetBody(w));
  }

  private rerenderWidgetBody(w: DesktopWidget) {
    const card = document.getElementById(`widget-card-${w.id}`);
    if (!card) return;
    const body = card.querySelector('.widget-body-content');
    if (body) {
      body.innerHTML = this.getWidgetContent(w);
      refreshIcons(body);
    }
  }

  private getEffectiveTheme(w: DesktopWidget): Exclude<WidgetTheme, 'inherit'> {
    if (w.theme && w.theme !== 'inherit') return w.theme;
    return this.engineConfig.defaultTheme;
  }

  private getCardThemeClasses(w: DesktopWidget, effectiveTheme: string): string {
    if (w.type === 'sticky_note') {
      const colors: Record<string, string> = {
        yellow: 'bg-amber-100 text-amber-950 border-amber-300',
        blue: 'bg-sky-100 text-sky-950 border-sky-300',
        green: 'bg-emerald-100 text-emerald-950 border-emerald-300',
        pink: 'bg-rose-100 text-rose-950 border-rose-300',
        purple: 'bg-purple-100 text-purple-950 border-purple-300'
      };
      return colors[w.data?.color || 'yellow'] || colors.yellow;
    }

    switch (effectiveTheme) {
      case 'light':
        return 'bg-white/90 text-slate-900 border-slate-200/90 backdrop-blur-2xl';
      case 'amoled':
        return 'bg-black/95 text-white border-white/15 backdrop-blur-2xl';
      case 'glass':
        return 'bg-slate-900/45 text-white border-white/25 backdrop-blur-3xl';
      case 'nord':
        return 'bg-[#2e3440]/92 text-[#eceff4] border-[#4c566a]/75 backdrop-blur-2xl';
      case 'dark':
      default:
        return 'glass-dark text-white border-white/20 backdrop-blur-2xl';
    }
  }

  private renderWidget(w: DesktopWidget, placedSiblingRects?: Array<{ x1: number; y1: number; x2: number; y2: number }>) {
    this.ensureContainers();
    const targetParent = w.alwaysOnTop ? this.topContainer : this.container;
    if (!targetParent) return;

    let card = document.getElementById(`widget-card-${w.id}`);
    const isNewCard = !card;
    if (!card) {
      card = document.createElement('div');
      card.id = `widget-card-${w.id}`;
      targetParent.appendChild(card);
    } else if (card.parentElement !== targetParent) {
      card.remove();
      targetParent.appendChild(card);
    }
    card.dataset.widgetType = w.type;

    const size: WidgetSize = w.size || 'medium';
    const { w: cardW, h: cardH } = this.getDefaultWidgetSize(w.type, size);
    const { layerW, layerH } = this.getLayerDimensions();
    // Never mutate saved w.x / w.y during passive render; compute visual position only
    const pos = this.resolveWidgetPosition(w, cardW, cardH, layerW, layerH, placedSiblingRects, false);
    if (placedSiblingRects) {
      placedSiblingRects.push({ x1: pos.x, y1: pos.y, x2: pos.x + cardW, y2: pos.y + cardH });
    }

    const effectiveTheme = this.getEffectiveTheme(w);
    const isLightCard = w.type === 'sticky_note' || effectiveTheme === 'light';
    const padClass = size === 'small' ? 'p-3' : size === 'large' ? 'p-4.5' : 'p-3.5';
    const themeCls = this.getCardThemeClasses(w, effectiveTheme);
    const locked = Boolean(w.locked || this.engineConfig.lockAll);
    const opacity = typeof w.opacity === 'number' ? Math.max(0.3, Math.min(1, w.opacity)) : this.engineConfig.defaultOpacity;

    card.className = `absolute pointer-events-auto rounded-3xl window-shadow select-none border ${padClass} ${themeCls} transition-shadow duration-200${isNewCard ? ' animate-pop' : ''}`;
    card.style.width = `${cardW}px`;
    card.style.left = `${pos.x}px`;
    card.style.top = `${pos.y}px`;
    card.style.opacity = String(opacity);
    card.style.zIndex = w.alwaysOnTop ? '10' : '2';

    const entry = getWidgetCatalogEntry(w.type);
    const safeWid = escapeHTML(w.id);

    card.innerHTML = `
      <div class="widget-drag-handle flex items-center justify-between pb-2 mb-2 border-b ${isLightCard ? 'border-black/10' : 'border-white/10'} ${locked ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'}">
        <div class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${isLightCard ? 'text-black/65' : 'text-gray-300'} min-w-0">
          <i data-lucide="${escapeHTML(entry?.icon || 'box')}" class="w-3.5 h-3.5 shrink-0" style="color:${escapeHTML(entry?.accentColor || '#38bdf8')}"></i>
          <span class="truncate">${escapeHTML(entry?.name || w.type)}</span>
          ${locked ? `<i data-lucide="lock" class="w-3 h-3 text-amber-400 shrink-0" title="Widget Locked"></i>` : ''}
        </div>
        <div class="flex items-center gap-0.5 shrink-0">
          <button type="button" onclick="window.DesktopWidgetMgr.toggleWidgetAlwaysOnTop('${safeWid}')"
            class="w-5 h-5 rounded-md flex items-center justify-center transition cursor-pointer ${
              w.alwaysOnTop
                ? 'bg-sky-500/25 text-sky-400'
                : isLightCard
                  ? 'hover:bg-black/10 text-black/45 hover:text-black'
                  : 'hover:bg-white/15 text-gray-400 hover:text-white'
            }"
            title="${w.alwaysOnTop ? 'Always on Top (On)' : 'Pin Always on Top'}">
            <i data-lucide="pin" class="w-3 h-3"></i>
          </button>
          <button type="button" onclick="window.DesktopWidgetMgr.toggleWidgetLock('${safeWid}')"
            class="w-5 h-5 rounded-md flex items-center justify-center transition cursor-pointer ${
              w.locked
                ? 'bg-amber-500/25 text-amber-400'
                : isLightCard
                  ? 'hover:bg-black/10 text-black/45 hover:text-black'
                  : 'hover:bg-white/15 text-gray-400 hover:text-white'
            }"
            title="${w.locked ? 'Unlock Widget' : 'Lock Position'}">
            <i data-lucide="${w.locked ? 'lock' : 'unlock'}" class="w-3 h-3"></i>
          </button>
          <button type="button" onclick="window.DesktopWidgetMgr.openWidgetCardMenu(event, '${safeWid}')"
            class="w-5 h-5 rounded-md flex items-center justify-center transition cursor-pointer ${
              isLightCard ? 'hover:bg-black/10 text-black/45 hover:text-black' : 'hover:bg-white/15 text-gray-400 hover:text-white'
            }"
            title="Widget Options">
            <i data-lucide="ellipsis" class="w-3 h-3"></i>
          </button>
          <button type="button" data-widget-id="${safeWid}" onclick="window.DesktopWidgetMgr.removeWidget(this.dataset.widgetId)"
            class="w-5 h-5 rounded-md ${isLightCard ? 'hover:bg-black/10 text-black/50 hover:text-black' : 'hover:bg-white/20 text-gray-400 hover:text-white'} flex items-center justify-center transition cursor-pointer text-xs"
            title="Remove Widget">
            &times;
          </button>
        </div>
      </div>

      <div class="widget-body-content">
        ${this.getWidgetContent(w)}
      </div>
    `;

    card.oncontextmenu = (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.openWidgetCardMenu(ev, w.id);
    };

    this.attachDragBehavior(card, w);
    refreshIcons(card);

    if (w.type === 'qr_generator' && !w.data?.qrDataUrl) {
      this.generateQrNow(w.id);
    }
  }

  public openWidgetCardMenu(e: MouseEvent, widgetId: string) {
    e.preventDefault();
    e.stopPropagation();
    document.getElementById('widget-card-context-menu')?.remove();

    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const safeId = escapeHTML(w.id);
    const curSize: WidgetSize = w.size || 'medium';
    const curTheme: WidgetTheme = w.theme || 'inherit';
    const curOpacity = Math.round((typeof w.opacity === 'number' ? w.opacity : this.engineConfig.defaultOpacity) * 100);

    const menu = document.createElement('div');
    menu.id = 'widget-card-context-menu';
    menu.className = 'fixed z-[3500] w-60 glass-dark text-white rounded-2xl border border-white/20 shadow-2xl p-2 text-xs select-none animate-pop space-y-1.5';
    menu.style.left = `${Math.min(window.innerWidth - 252, Math.max(12, e.clientX))}px`;
    menu.style.top = `${Math.min(window.innerHeight - 360, Math.max(12, e.clientY))}px`;

    menu.innerHTML = `
      <div class="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-400 border-b border-white/10 flex items-center justify-between">
        <span>Widget Controls</span>
        <span class="font-mono text-sky-400">${curSize.toUpperCase()}</span>
      </div>

      <div class="px-1.5 py-0.5 space-y-1">
        <div class="text-[10px] text-gray-400">Size</div>
        <div class="grid grid-cols-3 gap-1">
          ${(['small', 'medium', 'large'] as WidgetSize[]).map((sz) => `
            <button type="button" onclick="window.DesktopWidgetMgr.setWidgetSize('${safeId}', '${sz}'); document.getElementById('widget-card-context-menu')?.remove();"
              class="py-1 rounded-lg text-[10px] font-semibold capitalize cursor-pointer ${curSize === sz ? 'bg-sky-600 text-white' : 'bg-white/10 hover:bg-white/20 text-gray-200'}">
              ${sz}
            </button>
          `).join('')}
        </div>
      </div>

      <div class="px-1.5 py-0.5 space-y-1">
        <div class="text-[10px] text-gray-400">Theme</div>
        <div class="grid grid-cols-3 gap-1">
          ${(['inherit', 'dark', 'light', 'amoled', 'glass', 'nord'] as WidgetTheme[]).map((th) => `
            <button type="button" onclick="window.DesktopWidgetMgr.setWidgetTheme('${safeId}', '${th}'); document.getElementById('widget-card-context-menu')?.remove();"
              class="py-1 rounded-lg text-[10px] font-semibold capitalize cursor-pointer ${curTheme === th ? 'bg-indigo-600 text-white' : 'bg-white/10 hover:bg-white/20 text-gray-200'}">
              ${th === 'inherit' ? 'Auto' : th === 'amoled' ? 'AMOLED' : th}
            </button>
          `).join('')}
        </div>
      </div>

      <div class="px-1.5 py-0.5 space-y-1">
        <div class="flex items-center justify-between text-[10px] text-gray-400">
          <span>Transparency</span>
          <span class="font-mono text-white tabular-nums">${curOpacity}%</span>
        </div>
        <input type="range" min="30" max="100" value="${curOpacity}"
          oninput="window.DesktopWidgetMgr.setWidgetOpacity('${safeId}', Number(this.value)/100)"
          class="w-full accent-sky-500 cursor-pointer" />
      </div>

      <div class="border-t border-white/10 pt-1 space-y-0.5">
        <button type="button" onclick="window.DesktopWidgetMgr.toggleWidgetLock('${safeId}'); document.getElementById('widget-card-context-menu')?.remove();"
          class="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-white/15 flex items-center justify-between cursor-pointer">
          <span>${w.locked ? 'Unlock Position' : 'Lock Position'}</span>
          <span class="text-[10px] text-amber-400 font-semibold">${w.locked ? 'Locked' : 'Free'}</span>
        </button>
        <button type="button" onclick="window.DesktopWidgetMgr.toggleWidgetAlwaysOnTop('${safeId}'); document.getElementById('widget-card-context-menu')?.remove();"
          class="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-white/15 flex items-center justify-between cursor-pointer">
          <span>Always on Top</span>
          <span class="text-[10px] text-sky-400 font-semibold">${w.alwaysOnTop ? 'Pinned' : 'Off'}</span>
        </button>
        <button type="button" onclick="window.DesktopWidgetMgr.refreshSingleWidget('${safeId}'); document.getElementById('widget-card-context-menu')?.remove();"
          class="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-white/15 flex items-center gap-2 cursor-pointer">
          <i data-lucide="rotate-cw" class="w-3.5 h-3.5 text-emerald-400"></i>
          <span>Refresh Widget</span>
        </button>
        <button type="button" onclick="${marketService.isInstalled('widgets_store') ? "window.MashCore.apps.open('widgets_store')" : "window.MarketService?.openInMarket?.('widgets_store')"}; document.getElementById('widget-card-context-menu')?.remove();"
          class="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-white/15 flex items-center gap-2 cursor-pointer text-violet-300">
          <i data-lucide="store" class="w-3.5 h-3.5 text-violet-400"></i>
          <span>${marketService.isInstalled('widgets_store') ? 'Open Widgets Store' : 'Get Widgets Store'}</span>
        </button>
        <button type="button" onclick="window.DesktopWidgetMgr.removeWidget('${safeId}'); document.getElementById('widget-card-context-menu')?.remove();"
          class="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-rose-500/20 text-rose-400 flex items-center gap-2 cursor-pointer">
          <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
          <span>Remove Widget</span>
        </button>
      </div>
    `;

    menu.onclick = (ev) => ev.stopPropagation();
    document.body.appendChild(menu);
    refreshIcons(menu);
  }

  public getWidgetContent(w: DesktopWidget): string {
    const t = getWidgetThemeTokens(this.getEffectiveTheme(w));
    const perms = this.engineConfig.permissions;

    switch (w.type) {
      case 'analog_clock':
        return this.renderAnalogClockHtml(w.id, t);
      case 'digital_clock':
        return this.renderDigitalClockHtml(w.id, t);
      case 'weather':
        return this.renderWeatherHtml(t, perms);
      case 'sticky_note':
        return this.renderStickyNoteHtml(w);
      case 'contact':
        return this.renderContactHtml(w.id, t, perms);
      case 'calendar':
        return this.renderCalendarHtml(w, t);
      case 'system_status':
        return this.renderSystemStatusHtml(w.id, t, perms);
      case 'atlas_quick_chat':
        return renderAtlasQuickChatHtml(w, t, perms);
      case 'calculator':
        return renderCalculatorWidgetHtml(w, t);
      case 'scientific_calculator':
        return renderScientificCalculatorWidgetHtml(w, t);
      case 'unit_converter':
        return renderUnitConverterWidgetHtml(w, t);
      case 'stopwatch':
        return renderStopwatchWidgetHtml(w, t);
      case 'countdown_timer':
        return renderCountdownWidgetHtml(w, t);
      case 'pomodoro_timer':
        return renderPomodoroWidgetHtml(w, t);
      case 'todo_list':
        return renderTodoListWidgetHtml(w, t);
      case 'habit_tracker':
        return renderHabitTrackerWidgetHtml(w, t);
      case 'daily_goals':
        return renderDailyGoalsWidgetHtml(w, t);
      case 'study_tracker':
        return renderStudyTrackerWidgetHtml(w, t);
      case 'flashcards':
        return renderFlashcardsWidgetHtml(w, t);
      case 'budget_planner':
        return renderBudgetPlannerWidgetHtml(w, t);
      case 'word_counter':
        return renderWordCounterWidgetHtml(w, t, perms);
      case 'qr_generator':
        return renderQrGeneratorWidgetHtml(w, t, perms);
      case 'battery':
        return renderBatteryWidgetHtml(w, t, perms, this.cachedBattery);
      default:
        return `<div class="text-xs ${t.textMuted} py-3 text-center">Widget ready</div>`;
    }
  }

  // --- System Widgets Renderers ---
  private renderAnalogClockHtml(id: string, t: ReturnType<typeof getWidgetThemeTokens>): string {
    const now = new Date();
    const dateStr = now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    const ringStroke = t.isLight ? 'rgba(15, 23, 42, 0.25)' : 'rgba(255, 255, 255, 0.25)';
    const textFill = t.isLight ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.85)';
    const handStroke = t.isLight ? '#0f172a' : '#ffffff';

    return `
      <div class="flex flex-col items-center">
        <div class="relative w-36 h-36 flex items-center justify-center my-1">
          <svg viewBox="0 0 100 100" class="w-full h-full drop-shadow-md">
            <circle cx="50" cy="50" r="46" fill="rgba(128, 128, 128, 0.06)" stroke="${ringStroke}" stroke-width="1.8" />
            <circle cx="50" cy="50" r="42" fill="none" stroke="rgba(128, 128, 128, 0.14)" stroke-width="1" />
            ${[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]
              .map((deg) => {
                const isMain = deg % 90 === 0;
                return `<line x1="50" y1="${isMain ? 8 : 10}" x2="50" y2="14" stroke="${isMain ? '#38bdf8' : ringStroke}" stroke-width="${isMain ? 2 : 1}" stroke-linecap="round" transform="rotate(${deg} 50 50)" />`;
              })
              .join('')}
            <text x="50" y="23" text-anchor="middle" fill="${textFill}" font-size="8" font-family="sans-serif" font-weight="bold">12</text>
            <text x="79" y="53" text-anchor="middle" fill="${textFill}" font-size="8" font-family="sans-serif" font-weight="bold">3</text>
            <text x="50" y="83" text-anchor="middle" fill="${textFill}" font-size="8" font-family="sans-serif" font-weight="bold">6</text>
            <text x="21" y="53" text-anchor="middle" fill="${textFill}" font-size="8" font-family="sans-serif" font-weight="bold">9</text>
            <line id="analog-hour-${escapeHTML(id)}" x1="50" y1="50" x2="50" y2="28" stroke="${handStroke}" stroke-width="3" stroke-linecap="round" transform="rotate(0 50 50)" />
            <line id="analog-min-${escapeHTML(id)}" x1="50" y1="50" x2="50" y2="18" stroke="#60a5fa" stroke-width="2" stroke-linecap="round" transform="rotate(0 50 50)" />
            <line id="analog-sec-${escapeHTML(id)}" x1="50" y1="56" x2="50" y2="14" stroke="#f97316" stroke-width="1.2" stroke-linecap="round" transform="rotate(0 50 50)" />
            <circle cx="50" cy="50" r="3" fill="#f97316" stroke="#ffffff" stroke-width="1" />
          </svg>
        </div>
        <div class="text-[11px] font-semibold ${t.textMuted} mt-1">${dateStr}</div>
      </div>
    `;
  }

  private renderDigitalClockHtml(id: string, t: ReturnType<typeof getWidgetThemeTokens>): string {
    const now = new Date();
    const hours = now.getHours();
    const minutes = now.getMinutes().toString().padStart(2, '0');
    const seconds = now.getSeconds().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const displayHours = (hours % 12 || 12).toString().padStart(2, '0');
    const dayName = now.toLocaleDateString(undefined, { weekday: 'long' });
    const fullDate = now.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
    const safeId = escapeHTML(id);

    return `
      <div class="space-y-1 text-center py-1">
        <div class="flex items-baseline justify-center space-x-1.5 font-mono tabular-nums">
          <span class="text-4xl font-extrabold tracking-tight ${t.textPrimary} drop-shadow" id="digital-time-${safeId}">
            ${displayHours}:${minutes}
          </span>
          <span class="text-sm font-semibold text-sky-400" id="digital-sec-${safeId}">:${seconds}</span>
          <span class="text-xs font-bold ${t.textMuted} ml-1" id="digital-ampm-${safeId}">${ampm}</span>
        </div>
        <div class="text-xs font-semibold text-sky-400 uppercase tracking-wider">${dayName}</div>
        <div class="text-[11px] ${t.textMuted}">${fullDate}</div>
      </div>
    `;
  }

  private renderWeatherHtml(t: ReturnType<typeof getWidgetThemeTokens>, perms: WidgetPermissions): string {
    if (!perms.location) {
      return `
        <div class="py-4 text-center space-y-2">
          <div class="text-xs font-semibold ${t.textPrimary}">Location Permission Disabled</div>
          <p class="text-[11px] ${t.textMuted}">Enable Location in Widget Engine Permissions to display weather.</p>
          <button type="button" onclick="window.DesktopWidgetMgr.openEnginePermissions()"
            class="px-3 py-1 bg-sky-600 text-white rounded-xl text-[10px] font-semibold cursor-pointer">
            Manage Permissions
          </button>
        </div>
      `;
    }

    const w = weatherService.getCached();
    if (!w) {
      return `
        <div class="py-4 text-center space-y-2">
          <div class="text-2xl animate-bounce">⛅</div>
          <div class="text-xs ${t.textMuted}">Fetching live weather...</div>
          <button onclick="window.WeatherService?.requestLocationPermission()"
            class="px-2.5 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-[10px] font-semibold transition cursor-pointer">
            Allow Location
          </button>
        </div>
      `;
    }

    return `
      <div class="space-y-2.5">
        <div class="flex items-center justify-between">
          <div class="flex items-center space-x-2">
            <span class="text-3xl">${escapeHTML(w.conditionIcon)}</span>
            <div>
              <div class="text-2xl font-bold font-mono leading-none ${t.textPrimary} tabular-nums">${Number(w.temperatureC)}°C <span class="text-xs font-normal ${t.textMuted}">/ ${Number(w.temperatureF)}°F</span></div>
              <div class="text-xs font-medium ${t.textPrimary} mt-0.5">${escapeHTML(w.conditionText)}</div>
            </div>
          </div>
          <button onclick="window.WeatherService?.refreshWeather(true)" title="Refresh Weather / GPS"
            class="p-1.5 rounded-xl ${t.surfaceBtn} transition cursor-pointer">
            <i data-lucide="rotate-cw" class="w-3.5 h-3.5"></i>
          </button>
        </div>

        <div class="pt-2 border-t ${t.borderSubtle} flex items-center justify-between text-[11px] ${t.textMuted}">
          <div class="flex items-center space-x-1 truncate max-w-[150px]">
            <i data-lucide="map-pin" class="w-3 h-3 text-sky-400 shrink-0"></i>
            <span class="truncate">${escapeHTML(w.cityName)}</span>
          </div>
          <div class="flex items-center space-x-2 text-[10px] tabular-nums">
            <span>💧 ${Number(w.humidity)}%</span>
            <span>💨 ${Number(w.windSpeedKm)}km/h</span>
          </div>
        </div>
      </div>
    `;
  }

  private renderStickyNoteHtml(w: DesktopWidget): string {
    const currentColor = w.data?.color || 'yellow';
    const noteText = w.data?.text || '';
    const safeWid = escapeHTML(w.id);

    return `
      <div class="space-y-2">
        <div class="flex items-center space-x-1.5 pb-1">
          ${['yellow', 'blue', 'green', 'pink', 'purple']
            .map(
              (col) => `
            <button data-widget-id="${safeWid}" data-color="${col}"
              onclick="window.DesktopWidgetMgr.setNoteColor(this.dataset.widgetId, this.dataset.color)"
              class="w-3.5 h-3.5 rounded-full border border-black/20 transition cursor-pointer ${
                col === 'yellow'
                  ? 'bg-amber-300'
                  : col === 'blue'
                    ? 'bg-sky-300'
                    : col === 'green'
                      ? 'bg-emerald-300'
                      : col === 'pink'
                        ? 'bg-rose-300'
                        : 'bg-purple-300'
              } ${currentColor === col ? 'ring-2 ring-black/40 scale-110' : 'hover:scale-105'}"
              title="${col} Note">
            </button>
          `
            )
            .join('')}
        </div>

        <textarea
          data-widget-id="${safeWid}"
          oninput="window.DesktopWidgetMgr.updateWidgetData(this.dataset.widgetId, { text: this.value })"
          placeholder="Jot down notes..."
          class="w-full h-24 bg-transparent outline-none resize-none text-xs leading-relaxed font-sans font-medium placeholder-black/40">${escapeHTML(noteText)}</textarea>
      </div>
    `;
  }

  public setNoteColor(id: string, color: string) {
    this.updateWidgetData(id, { color });
    const w = this.widgets.find((item) => item.id === id);
    if (w) this.renderWidget(w);
  }

  private renderContactHtml(
    widgetId: string,
    t: ReturnType<typeof getWidgetThemeTokens>,
    perms: WidgetPermissions
  ): string {
    if (!perms.storageFiles) {
      return `
        <div class="py-4 text-center space-y-2">
          <div class="text-xs font-semibold ${t.textPrimary}">Directory Access Disabled</div>
          <p class="text-[11px] ${t.textMuted}">Enable Storage & Contacts permission in Widget Engine Settings.</p>
          <button type="button" onclick="window.DesktopWidgetMgr.openEnginePermissions()"
            class="px-3 py-1 bg-sky-600 text-white rounded-xl text-[10px] font-semibold cursor-pointer">
            Manage Permissions
          </button>
        </div>
      `;
    }

    const contacts = getSyncedContactsList().filter(
      (c: any) => c.name !== 'Sarah Connor' && c.name !== 'Alex Rivera' && c.id !== 'c1' && c.id !== 'c2'
    );
    const recents = contacts.slice(0, 2);

    return `
      <div class="space-y-3">
        <form data-widget-id="${escapeHTML(widgetId)}" onsubmit="window.DesktopWidgetMgr.handleAddContact(event, this.dataset.widgetId)" class="space-y-2">
          <input type="text" id="w-contact-name-${escapeHTML(widgetId)}" placeholder="Contact Name" required
            class="w-full h-7 px-2.5 rounded-xl border text-xs outline-none focus:border-sky-400 ${t.surfaceInput}" />
          <div class="flex items-center space-x-1.5">
            <input type="text" id="w-contact-val-${escapeHTML(widgetId)}" placeholder="Email, Phone, or MO ID" required
              class="flex-1 h-7 px-2.5 rounded-xl border text-xs outline-none focus:border-sky-400 ${t.surfaceInput}" />
            <button type="submit"
              class="h-7 px-3 bg-sky-600 hover:bg-sky-500 active:scale-95 text-white rounded-xl text-xs font-semibold shadow-sm transition cursor-pointer">
              Add
            </button>
          </div>
        </form>

        <div class="pt-2 border-t ${t.borderSubtle} space-y-1.5">
          <div class="text-[10px] font-bold ${t.textMuted} uppercase tracking-wider">Quick Directory</div>
          ${
            recents.length > 0
              ? recents
                  .map((c) => {
                    const safeMail =
                      c.email && /^[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+$/.test(String(c.email)) ? escapeHTML(c.email) : '';
                    return `
            <div class="p-1.5 rounded-xl ${t.surfaceSubtle} border ${t.borderSubtle} flex items-center justify-between text-xs transition">
              <div class="min-w-0 pr-2">
                <div class="font-semibold ${t.textPrimary} truncate text-[11px] flex items-center space-x-1">
                  <span>${escapeHTML(c.name)}</span>
                  ${c.moId ? `<span class="px-1 py-0.2 rounded bg-sky-500/20 text-sky-400 text-[9px] font-mono">${escapeHTML(c.moId)}</span>` : ''}
                </div>
                <div class="text-[10px] ${t.textMuted} truncate">${escapeHTML(c.moId ? `MO: ${c.moId}` : c.email || c.phone || '')}</div>
              </div>
              ${
                safeMail
                  ? `<a href="mailto:${safeMail}" class="p-1 hover:bg-sky-500/15 rounded-lg text-sky-400 transition" title="Email Contact"><i data-lucide="mail" class="w-3.5 h-3.5"></i></a>`
                  : `<span class="p-1 ${t.textMuted}"><i data-lucide="user" class="w-3.5 h-3.5"></i></span>`
              }
            </div>`;
                  })
                  .join('')
              : `<div class="text-[11px] ${t.textMuted} py-1">No contacts added yet</div>`
          }
        </div>
      </div>
    `;
  }

  public handleAddContact(e: Event, widgetId: string) {
    e.preventDefault();
    const nameInput = document.getElementById(`w-contact-name-${widgetId}`) as HTMLInputElement | null;
    const valInput = document.getElementById(`w-contact-val-${widgetId}`) as HTMLInputElement | null;
    const name = nameInput?.value.trim() || '';
    const val = valInput?.value.trim() || '';
    if (!name || !val) return;

    const isEmail = val.includes('@');
    const isMoId = /^mo[a-zA-Z0-9_-]{2,12}$/i.test(val);
    addSyncedContact({
      name,
      moId: isMoId ? val.toUpperCase() : undefined,
      email: isEmail ? val : '',
      phone: !isEmail && !isMoId ? val : ''
    });

    if (nameInput) nameInput.value = '';
    if (valInput) valInput.value = '';
    this.refreshTypeWidgets('contact');
    (window as any).MashContactsCtrl?.init?.();
  }

  private renderCalendarHtml(w: DesktopWidget, t: ReturnType<typeof getWidgetThemeTokens>): string {
    const today = new Date();
    const currentYear = w.data?.year ?? today.getFullYear();
    const currentMonth = w.data?.month ?? today.getMonth();

    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];

    const firstDay = new Date(currentYear, currentMonth, 1).getDay();
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();

    let daysHtml = '';
    for (let i = 0; i < firstDay; i++) {
      daysHtml += `<div class="h-6"></div>`;
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const isToday = d === today.getDate() && currentMonth === today.getMonth() && currentYear === today.getFullYear();
      daysHtml += `
        <div class="h-6 flex items-center justify-center text-[10px] font-medium rounded-full tabular-nums ${
          isToday ? 'bg-sky-500 text-white font-bold shadow-sm' : `${t.textPrimary} hover:bg-sky-500/15`
        }">
          ${d}
        </div>
      `;
    }

    return `
      <div class="space-y-2">
        <div class="flex items-center justify-between pb-1 border-b ${t.borderSubtle} text-xs">
          <button data-widget-id="${escapeHTML(w.id)}" onclick="window.DesktopWidgetMgr.navMonth(this.dataset.widgetId, -1)"
            class="p-1 ${t.surfaceBtn} rounded-lg transition cursor-pointer">
            <i data-lucide="chevron-left" class="w-3.5 h-3.5"></i>
          </button>
          <span class="font-bold ${t.textPrimary} text-[11px]">${monthNames[currentMonth]} ${currentYear}</span>
          <button data-widget-id="${escapeHTML(w.id)}" onclick="window.DesktopWidgetMgr.navMonth(this.dataset.widgetId, 1)"
            class="p-1 ${t.surfaceBtn} rounded-lg transition cursor-pointer">
            <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
          </button>
        </div>
        <div class="grid grid-cols-7 gap-1 text-center text-[9px] font-bold ${t.textMuted} uppercase">
          <div>Su</div><div>Mo</div><div>Tu</div><div>We</div><div>Th</div><div>Fr</div><div>Sa</div>
        </div>
        <div class="grid grid-cols-7 gap-1 text-center">${daysHtml}</div>
      </div>
    `;
  }

  public navMonth(widgetId: string, delta: number) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    let year = w.data?.year ?? new Date().getFullYear();
    let month = (w.data?.month ?? new Date().getMonth()) + delta;
    if (month < 0) {
      month = 11;
      year--;
    } else if (month > 11) {
      month = 0;
      year++;
    }
    this.updateWidgetData(widgetId, { year, month });
    this.rerenderWidgetBody(w);
  }

  // --- System Metrics Sampler (Respects Performance Mode) ---
  private startCpuJitterSampler() {
    if (this.engineConfig.performanceMode) {
      if (this.cpuSampleRaf !== null) {
        cancelAnimationFrame(this.cpuSampleRaf);
        this.cpuSampleRaf = null;
      }
      return;
    }
    if (this.cpuSampleRaf !== null) return;
    const step = (ts: number) => {
      if (this.engineConfig.performanceMode) {
        this.cpuSampleRaf = null;
        return;
      }
      if (this.lastRafTs > 0) {
        const dt = ts - this.lastRafTs;
        const overrun = Math.max(0, dt - 18.5);
        const procCount = processManager.getProcesses().length;
        const winCount = ((window as any).MashCore?.wm?.windows || []).length;
        const instantLoad = Math.min(96, Math.max(4, Math.round(6 + procCount * 3.5 + winCount * 2.5 + overrun * 1.45)));
        this.smoothedCpuPct = Math.round(this.smoothedCpuPct * 0.82 + instantLoad * 0.18);
      }
      this.lastRafTs = ts;
      this.cpuSampleRaf = requestAnimationFrame(step);
    };
    this.cpuSampleRaf = requestAnimationFrame(step);
  }

  private collectSystemMetrics() {
    const cores = navigator.hardwareConcurrency || 4;
    const procCount = processManager.getProcesses().length;
    const cpuPct = Math.max(2, Math.min(99, this.smoothedCpuPct));
    const cpuMeta = this.engineConfig.performanceMode
      ? `${cores} cores · Perf Mode Paused`
      : `${cores} cores · ${procCount} active ${procCount === 1 ? 'task' : 'tasks'}`;

    const perfMem = (performance as any).memory;
    let memPct = 28;
    let memVal = '—';
    let memMeta = 'Runtime heap';
    if (perfMem && Number.isFinite(perfMem.usedJSHeapSize) && Number.isFinite(perfMem.jsHeapSizeLimit) && perfMem.jsHeapSizeLimit > 0) {
      const usedMB = Math.round(perfMem.usedJSHeapSize / (1024 * 1024));
      const totalMB = Math.round(perfMem.totalJSHeapSize / (1024 * 1024));
      const limitMB = Math.round(perfMem.jsHeapSizeLimit / (1024 * 1024));
      memPct = Math.max(4, Math.min(98, Math.round((perfMem.usedJSHeapSize / perfMem.totalJSHeapSize) * 100)));
      memVal = `${memPct}%`;
      memMeta = `${usedMB} / ${totalMB} MB (cap ${limitMB} MB)`;
    } else {
      const devMemGb = (navigator as any).deviceMemory || 8;
      const estUsedMb = Math.min(devMemGb * 1024, 140 + procCount * 42 + ((window as any).MashCore?.wm?.windows?.length || 0) * 28);
      memPct = Math.max(8, Math.min(92, Math.round((estUsedMb / (devMemGb * 1024)) * 100)));
      memVal = `${memPct}%`;
      memMeta = `${estUsedMb} MB est · ${devMemGb} GB RAM`;
    }

    const netOnline = navigator.onLine;
    const conn = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
    let totalResBytes = 0;
    try {
      const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      for (let i = Math.max(0, entries.length - 40); i < entries.length; i++) {
        totalResBytes += entries[i].transferSize || entries[i].encodedBodySize || 0;
      }
    } catch {
      /* ignore */
    }
    const deltaBytes = this.lastNetBytes > 0 ? Math.max(0, totalResBytes - this.lastNetBytes) : 0;
    this.lastNetBytes = totalResBytes;
    const instantKbps = Math.round((deltaBytes * 8) / 1024);
    this.netRateKbps = Math.round(this.netRateKbps * 0.5 + instantKbps * 0.5);

    let netVal = netOnline ? 'Online' : 'Offline';
    let netMeta = netOnline ? 'Connected' : 'Local cache mode';
    let netBarPct = netOnline ? 24 : 0;

    if (netOnline) {
      const downlink = conn && Number.isFinite(conn.downlink) ? conn.downlink : null;
      const eff = conn?.effectiveType ? String(conn.effectiveType).toUpperCase() : '';
      const rtt = conn && Number.isFinite(conn.rtt) ? `${conn.rtt} ms` : '';
      if (this.netRateKbps >= 1024) netVal = `${(this.netRateKbps / 1024).toFixed(1)} Mbps`;
      else if (this.netRateKbps > 0) netVal = `${this.netRateKbps} Kbps`;
      else if (downlink !== null) netVal = `${downlink} Mbps`;
      else netVal = 'Online';

      const metaParts = [eff || 'Link ready', downlink !== null ? `Cap ${downlink} Mbps` : '', rtt].filter(Boolean);
      netMeta = metaParts.join(' · ') || 'Connected';
      netBarPct = Math.max(
        12,
        Math.min(100, this.netRateKbps > 0 ? Math.min(100, Math.round(this.netRateKbps / 50)) : downlink ? Math.min(100, Math.round(downlink * 6)) : 28)
      );
    }

    return { cpuPct, cpuMeta, memPct, memVal, memMeta, netOnline, netVal, netBarPct, netMeta };
  }

  private renderSystemStatusHtml(
    id: string,
    t: ReturnType<typeof getWidgetThemeTokens>,
    perms: WidgetPermissions
  ): string {
    if (!perms.systemMetrics) {
      return `
        <div class="py-4 text-center space-y-2">
          <div class="text-xs font-semibold ${t.textPrimary}">Telemetry Permission Disabled</div>
          <p class="text-[11px] ${t.textMuted}">Enable System Metrics in Widget Engine Permissions to view live CPU and Memory stats.</p>
          <button type="button" onclick="window.DesktopWidgetMgr.openEnginePermissions()"
            class="px-3 py-1 bg-sky-600 text-white rounded-xl text-[10px] font-semibold cursor-pointer">
            Manage Permissions
          </button>
        </div>
      `;
    }
    const safeId = escapeHTML(id);
    const m = this.collectSystemMetrics();
    return `
      <div class="space-y-3 text-xs">
        <div class="space-y-1">
          <div class="flex items-center justify-between">
            <span class="font-medium ${t.textPrimary}">CPU Load</span>
            <span id="sys-cpu-val-${safeId}" class="font-mono font-semibold ${t.textPrimary} tabular-nums">${m.cpuPct}%</span>
          </div>
          <div class="h-1.5 w-full rounded-full ${t.isLight ? 'bg-slate-200' : 'bg-white/10'} overflow-hidden">
            <div id="sys-cpu-bar-${safeId}" class="h-full rounded-full transition-all duration-500" style="width:${m.cpuPct}%; background: var(--mash-accent, #3b82f6);"></div>
          </div>
          <div id="sys-cpu-meta-${safeId}" class="text-[10px] ${t.textMuted} tabular-nums">${escapeHTML(m.cpuMeta)}</div>
        </div>

        <div class="space-y-1 pt-2 border-t ${t.borderSubtle}">
          <div class="flex items-center justify-between">
            <span class="font-medium ${t.textPrimary}">Memory</span>
            <span id="sys-mem-val-${safeId}" class="font-mono font-semibold ${t.textPrimary} tabular-nums">${escapeHTML(m.memVal)}</span>
          </div>
          <div class="h-1.5 w-full rounded-full ${t.isLight ? 'bg-slate-200' : 'bg-white/10'} overflow-hidden">
            <div id="sys-mem-bar-${safeId}" class="h-full rounded-full bg-sky-400 transition-all duration-500" style="width:${m.memPct}%;"></div>
          </div>
          <div id="sys-mem-meta-${safeId}" class="text-[10px] ${t.textMuted} tabular-nums">${escapeHTML(m.memMeta)}</div>
        </div>

        <div class="space-y-1 pt-2 border-t ${t.borderSubtle}">
          <div class="flex items-center justify-between">
            <span class="font-medium ${t.textPrimary}">Network</span>
            <span id="sys-net-val-${safeId}" class="font-mono font-semibold ${m.netOnline ? 'text-emerald-400' : 'text-amber-400'} tabular-nums">${escapeHTML(m.netVal)}</span>
          </div>
          <div class="h-1.5 w-full rounded-full ${t.isLight ? 'bg-slate-200' : 'bg-white/10'} overflow-hidden">
            <div id="sys-net-bar-${safeId}" class="h-full rounded-full ${m.netOnline ? 'bg-emerald-400' : 'bg-amber-400'} transition-all duration-500" style="width:${m.netBarPct}%;"></div>
          </div>
          <div id="sys-net-meta-${safeId}" class="text-[10px] ${t.textMuted} tabular-nums truncate">${escapeHTML(m.netMeta)}</div>
        </div>
      </div>
    `;
  }

  // --- Interactive Actions: ATLAS AI Quick Chat ---
  public async submitAtlasQuickChat(e: Event, widgetId: string) {
    e.preventDefault();
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w || !this.engineConfig.permissions.aiAccess) return;
    const input = document.getElementById(`atlas-qw-input-${widgetId}`) as HTMLInputElement | null;
    const promptText = input?.value.trim() || '';
    if (!promptText) return;

    const history: Array<{ role: 'user' | 'assistant'; text: string }> = Array.isArray(w.data?.messages)
      ? [...w.data.messages]
      : [];
    history.push({ role: 'user', text: promptText });
    this.updateWidgetData(widgetId, { messages: history, loading: true });
    this.rerenderWidgetBody(w);

    try {
      let idToken = await getFirebaseIdToken(false);
      if (!idToken) {
        await establishServerProxySession().catch(() => {});
        idToken = await getFirebaseIdToken(true);
      }

      const recentContext = history
        .slice(-5)
        .map((m) => `${m.role === 'user' ? 'User' : 'ATLAS'}: ${m.text}`)
        .join('\n');

      const systemInstruction =
        'You are ATLAS AI Quick Chat inside the MashOS desktop widget. Keep answers concise, clear, and helpful (2-5 sentences max). To open an OS app when requested, you may include [ACTION:OPEN_APP:{"appId":"settings"}] etc.';

      const resp = await fetch('/api/atlas/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
        },
        body: JSON.stringify({
          message: recentContext ? `${recentContext}\nRespond to the latest user request cleanly.` : promptText,
          systemInstruction
        })
      });

      let replyText = 'Unable to reach ATLAS service right now.';
      if (resp.ok) {
        const payload = await resp.json().catch(() => ({}));
        const rawText = String(payload?.text || '').trim();
        if (rawText) {
          // Execute simple OPEN_APP tags if returned or strip tags nicely
          const ctrl = (window as any).AtlasCtrl;
          if (ctrl?.parseAndExecuteTags) {
            const parsed = await ctrl.parseAndExecuteTags(rawText);
            replyText = parsed.cleanContent || rawText;
          } else {
            replyText = rawText.replace(/\[ACTION:([A-Z0-9_]+):(\{[\s\S]*?\})\]/g, (_m, act, jsonStr) => {
              try {
                const args = JSON.parse(jsonStr);
                if (act === 'OPEN_APP' && args?.appId) {
                  (window as any).MashCore?.apps?.open?.(args.appId);
                }
              } catch {
                /* ignore */
              }
              return '';
            }).trim();
          }
        }
      } else {
        const errBody = await resp.json().catch(() => ({}));
        replyText = errBody?.error || `Request error (${resp.status})`;
      }

      const updatedHistory = [...history, { role: 'assistant' as const, text: replyText }];
      this.updateWidgetData(widgetId, { messages: updatedHistory.slice(-14), loading: false });
    } catch (err: any) {
      const updatedHistory = [...history, { role: 'assistant' as const, text: err?.message || 'Connection failed.' }];
      this.updateWidgetData(widgetId, { messages: updatedHistory.slice(-14), loading: false });
    }

    this.rerenderWidgetBody(w);
    const feed = document.getElementById(`atlas-qw-feed-${widgetId}`);
    if (feed) feed.scrollTop = feed.scrollHeight;
  }

  public clearAtlasQuickChat(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    this.updateWidgetData(widgetId, { messages: [], loading: false });
    this.rerenderWidgetBody(w);
  }

  // --- Interactive Actions: 1 & 2. Calculators ---
  public pressCalcKey(widgetId: string, key: string, isScientific: boolean) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    let expr = String(w.data?.expr ?? '');
    let result = String(w.data?.result ?? '0');
    const history: Array<{ expr: string; res: string }> = Array.isArray(w.data?.history) ? [...w.data.history] : [];
    const angleMode: 'DEG' | 'RAD' = w.data?.angleMode === 'RAD' ? 'RAD' : 'DEG';
    const ans = typeof w.data?.ans === 'number' ? w.data.ans : 0;

    if (key === 'clear') {
      expr = '';
      result = '0';
    } else if (key === 'back') {
      expr = expr.slice(0, -1);
      if (!expr) result = '0';
    } else if (key === 'eval') {
      const target = expr.trim() || result;
      const evaluated = evaluateMathExpression(target, { angleMode, ans });
      if (evaluated.ok) {
        result = evaluated.formatted;
        history.unshift({ expr: target, res: result });
        this.updateWidgetData(widgetId, {
          expr: '',
          result,
          ans: evaluated.value,
          history: history.slice(0, 20)
        });
        this.rerenderWidgetBody(w);
        return;
      } else {
        result = evaluated.error;
      }
    } else {
      if (!expr && '+-*/^%'.includes(key) && result !== '0' && !/[a-zA-Z]/.test(result)) {
        expr = result + key;
      } else {
        expr += key;
      }
    }

    this.updateWidgetData(widgetId, { expr, result, isScientific });
    this.rerenderWidgetBody(w);
  }

  public toggleCalcHistory(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    this.updateWidgetData(widgetId, { showHistory: !w.data?.showHistory });
    this.rerenderWidgetBody(w);
  }

  public reuseCalcHistory(widgetId: string, idx: number) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const item = w.data?.history?.[idx];
    if (!item) return;
    this.updateWidgetData(widgetId, { expr: item.expr, result: item.res, showHistory: false });
    this.rerenderWidgetBody(w);
  }

  public toggleSciAngleMode(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const next = w.data?.angleMode === 'RAD' ? 'DEG' : 'RAD';
    this.updateWidgetData(widgetId, { angleMode: next });
    this.rerenderWidgetBody(w);
  }

  // --- Interactive Actions: 3. Unit Converter ---
  public setUnitDomain(widgetId: string, domain: UnitDomain) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w || !UNIT_DOMAINS[domain]) return;
    const units = UNIT_DOMAINS[domain].units;
    this.updateWidgetData(widgetId, {
      domain,
      from: units[0].id,
      to: units[1]?.id || units[0].id
    });
    this.rerenderWidgetBody(w);
  }

  public updateUnitField(widgetId: string, field: 'value' | 'from' | 'to', val: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    this.updateWidgetData(widgetId, { [field]: val });
    if (field === 'value') {
      // Live update output node without destroying number input focus
      const outEl = document.getElementById(`unit-out-${widgetId}`);
      if (outEl) {
        const t = getWidgetThemeTokens(this.getEffectiveTheme(w));
        const tmpHtml = renderUnitConverterWidgetHtml(w, t);
        const doc = new DOMParser().parseFromString(tmpHtml, 'text/html');
        const nextOut = doc.getElementById(`unit-out-${widgetId}`);
        if (nextOut) outEl.textContent = nextOut.textContent;
        return;
      }
    }
    this.rerenderWidgetBody(w);
  }

  public swapUnits(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const curFrom = w.data?.from;
    const curTo = w.data?.to;
    this.updateWidgetData(widgetId, { from: curTo, to: curFrom });
    this.rerenderWidgetBody(w);
  }

  // --- Interactive Actions: 4. Stopwatch ---
  public toggleStopwatch(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const running = Boolean(w.data?.running);
    const elapsedMs = Number(w.data?.elapsedMs || 0);
    const startedAt = Number(w.data?.startedAt || 0);
    if (running) {
      const nextElapsed = elapsedMs + (startedAt > 0 ? Math.max(0, Date.now() - startedAt) : 0);
      this.updateWidgetData(widgetId, { running: false, elapsedMs: nextElapsed, startedAt: 0 });
    } else {
      this.updateWidgetData(widgetId, { running: true, startedAt: Date.now() });
    }
    this.rerenderWidgetBody(w);
  }

  public lapStopwatch(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const elapsedMs = Number(w.data?.elapsedMs || 0);
    const startedAt = Number(w.data?.startedAt || 0);
    const total = w.data?.running && startedAt > 0 ? elapsedMs + Math.max(0, Date.now() - startedAt) : elapsedMs;
    if (total <= 0) return;
    const laps: number[] = Array.isArray(w.data?.laps) ? [total, ...w.data.laps].slice(0, 20) : [total];
    this.updateWidgetData(widgetId, { laps });
    this.rerenderWidgetBody(w);
  }

  public resetStopwatch(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    this.updateWidgetData(widgetId, { running: false, elapsedMs: 0, startedAt: 0, laps: [] });
    this.rerenderWidgetBody(w);
  }

  // --- Interactive Actions: 5. Countdown Timer ---
  public setCountdownPreset(widgetId: string, sec: number) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    this.updateWidgetData(widgetId, { running: false, totalSec: sec, remainingSec: sec, endAt: 0 });
    this.rerenderWidgetBody(w);
  }

  public applyCustomCountdown(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const minEl = document.getElementById(`cd-min-${widgetId}`) as HTMLInputElement | null;
    const secEl = document.getElementById(`cd-sec-${widgetId}`) as HTMLInputElement | null;
    const mins = Math.max(0, Math.min(999, Number(minEl?.value || 0)));
    const secs = Math.max(0, Math.min(59, Number(secEl?.value || 0)));
    const total = Math.max(1, mins * 60 + secs);
    this.updateWidgetData(widgetId, { running: false, totalSec: total, remainingSec: total, endAt: 0 });
    this.rerenderWidgetBody(w);
  }

  public toggleCountdown(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const running = Boolean(w.data?.running);
    const totalSec = Math.max(1, Number(w.data?.totalSec || 300));
    if (running) {
      const rem = w.data?.endAt ? Math.max(0, Math.ceil((Number(w.data.endAt) - Date.now()) / 1000)) : Number(w.data?.remainingSec ?? totalSec);
      this.updateWidgetData(widgetId, { running: false, remainingSec: rem, endAt: 0 });
    } else {
      const rem = Math.max(1, Number(w.data?.remainingSec || totalSec));
      this.updateWidgetData(widgetId, { running: true, remainingSec: rem, endAt: Date.now() + rem * 1000 });
    }
    this.rerenderWidgetBody(w);
  }

  public resetCountdown(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const totalSec = Math.max(1, Number(w.data?.totalSec || 300));
    this.updateWidgetData(widgetId, { running: false, remainingSec: totalSec, endAt: 0 });
    this.rerenderWidgetBody(w);
  }

  // --- Interactive Actions: 6. Pomodoro Timer ---
  public setPomodoroMode(widgetId: string, mode: 'work' | 'short' | 'long') {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const map = { work: 1500, short: 300, long: 900 };
    this.updateWidgetData(widgetId, { mode, running: false, remainingSec: map[mode], endAt: 0 });
    this.rerenderWidgetBody(w);
  }

  public togglePomodoro(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const running = Boolean(w.data?.running);
    const mode: 'work' | 'short' | 'long' = w.data?.mode === 'short' || w.data?.mode === 'long' ? w.data.mode : 'work';
    const defaultSec = mode === 'work' ? 1500 : mode === 'short' ? 300 : 900;
    if (running) {
      const rem = w.data?.endAt ? Math.max(0, Math.ceil((Number(w.data.endAt) - Date.now()) / 1000)) : Number(w.data?.remainingSec ?? defaultSec);
      this.updateWidgetData(widgetId, { running: false, remainingSec: rem, endAt: 0 });
    } else {
      const rem = Math.max(1, Number(w.data?.remainingSec || defaultSec));
      this.updateWidgetData(widgetId, { running: true, remainingSec: rem, endAt: Date.now() + rem * 1000 });
    }
    this.rerenderWidgetBody(w);
  }

  public resetPomodoro(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const mode: 'work' | 'short' | 'long' = w.data?.mode === 'short' || w.data?.mode === 'long' ? w.data.mode : 'work';
    const defaultSec = mode === 'work' ? 1500 : mode === 'short' ? 300 : 900;
    this.updateWidgetData(widgetId, { running: false, remainingSec: defaultSec, endAt: 0 });
    this.rerenderWidgetBody(w);
  }

  // --- Interactive Actions: 7. To-Do List ---
  public addTodoItem(e: Event, widgetId: string) {
    e.preventDefault();
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const input = document.getElementById(`todo-input-${widgetId}`) as HTMLInputElement | null;
    const prio = document.getElementById(`todo-prio-${widgetId}`) as HTMLSelectElement | null;
    const text = input?.value.trim() || '';
    if (!text) return;
    const items = Array.isArray(w.data?.items) ? [...w.data.items] : [];
    items.unshift({
      id: 'td_' + Date.now().toString(36),
      text,
      priority: prio?.value === 'high' || prio?.value === 'low' ? prio.value : 'medium',
      done: false
    });
    this.updateWidgetData(widgetId, { items });
    this.rerenderWidgetBody(w);
  }

  public toggleTodoItem(widgetId: string, itemId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const items = (Array.isArray(w.data?.items) ? w.data.items : []).map((it: any) =>
      it.id === itemId ? { ...it, done: !it.done } : it
    );
    this.updateWidgetData(widgetId, { items });
    this.rerenderWidgetBody(w);
  }

  public startTodoEdit(widgetId: string, itemId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    this.updateWidgetData(widgetId, { editingId: itemId });
    this.rerenderWidgetBody(w);
    setTimeout(() => document.getElementById(`todo-edit-${widgetId}-${itemId}`)?.focus(), 20);
  }

  public saveTodoEdit(widgetId: string, itemId: string, newText: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const clean = String(newText || '').trim();
    const items = (Array.isArray(w.data?.items) ? w.data.items : []).map((it: any) =>
      it.id === itemId ? { ...it, text: clean || it.text } : it
    );
    this.updateWidgetData(widgetId, { items, editingId: null });
    this.rerenderWidgetBody(w);
  }

  public deleteTodoItem(widgetId: string, itemId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const items = (Array.isArray(w.data?.items) ? w.data.items : []).filter((it: any) => it.id !== itemId);
    this.updateWidgetData(widgetId, { items, editingId: null });
    this.rerenderWidgetBody(w);
  }

  // --- Interactive Actions: 8. Habit Tracker ---
  public addHabitItem(e: Event, widgetId: string) {
    e.preventDefault();
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const input = document.getElementById(`habit-input-${widgetId}`) as HTMLInputElement | null;
    const name = input?.value.trim() || '';
    if (!name) return;
    const habits = Array.isArray(w.data?.habits) ? [...w.data.habits] : [];
    habits.unshift({ id: 'hb_' + Date.now().toString(36), name, dates: [] });
    this.updateWidgetData(widgetId, { habits });
    this.rerenderWidgetBody(w);
  }

  public toggleHabitToday(widgetId: string, habitId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const today = todayIsoDate();
    const habits = (Array.isArray(w.data?.habits) ? w.data.habits : []).map((h: any) => {
      if (h.id !== habitId) return h;
      const dates: string[] = Array.isArray(h.dates) ? [...h.dates] : [];
      const idx = dates.indexOf(today);
      if (idx >= 0) dates.splice(idx, 1);
      else dates.push(today);
      return { ...h, dates };
    });
    this.updateWidgetData(widgetId, { habits });
    this.rerenderWidgetBody(w);
  }

  public deleteHabitItem(widgetId: string, habitId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const habits = (Array.isArray(w.data?.habits) ? w.data.habits : []).filter((h: any) => h.id !== habitId);
    this.updateWidgetData(widgetId, { habits });
    this.rerenderWidgetBody(w);
  }

  // --- Interactive Actions: 9. Daily Goals ---
  public addDailyGoal(e: Event, widgetId: string) {
    e.preventDefault();
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const input = document.getElementById(`goal-input-${widgetId}`) as HTMLInputElement | null;
    const title = input?.value.trim() || '';
    if (!title) return;
    const goals = Array.isArray(w.data?.goals) ? [...w.data.goals] : [];
    goals.push({ id: 'dg_' + Date.now().toString(36), title, done: false });
    this.updateWidgetData(widgetId, { goals });
    this.rerenderWidgetBody(w);
  }

  public toggleDailyGoal(widgetId: string, goalId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const goals = (Array.isArray(w.data?.goals) ? w.data.goals : []).map((g: any) =>
      g.id === goalId ? { ...g, done: !g.done } : g
    );
    this.updateWidgetData(widgetId, { goals });
    this.rerenderWidgetBody(w);
  }

  public deleteDailyGoal(widgetId: string, goalId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const goals = (Array.isArray(w.data?.goals) ? w.data.goals : []).filter((g: any) => g.id !== goalId);
    this.updateWidgetData(widgetId, { goals });
    this.rerenderWidgetBody(w);
  }

  // --- Interactive Actions: 10. Study Tracker ---
  public addStudySubject(e: Event, widgetId: string) {
    e.preventDefault();
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const nameEl = document.getElementById(`study-subj-${widgetId}`) as HTMLInputElement | null;
    const targetEl = document.getElementById(`study-target-${widgetId}`) as HTMLInputElement | null;
    const name = nameEl?.value.trim() || '';
    if (!name) return;
    const targetMins = Math.max(10, Math.min(600, Number(targetEl?.value || 60)));
    const subjects = Array.isArray(w.data?.subjects) ? [...w.data.subjects] : [];
    subjects.push({ id: 'st_' + Date.now().toString(36), name, targetMins, studiedSecs: 0 });
    this.updateWidgetData(widgetId, { subjects });
    this.rerenderWidgetBody(w);
  }

  public toggleStudySession(widgetId: string, subjectId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const curActive: string | null = w.data?.activeSubjectId || null;
    const startedAt = Number(w.data?.activeStartedAt || 0);
    let subjects = Array.isArray(w.data?.subjects) ? [...w.data.subjects] : [];

    if (curActive && startedAt > 0) {
      const elapsedSecs = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
      subjects = subjects.map((s: any) => (s.id === curActive ? { ...s, studiedSecs: s.studiedSecs + elapsedSecs } : s));
    }

    if (curActive === subjectId) {
      this.updateWidgetData(widgetId, { subjects, activeSubjectId: null, activeStartedAt: 0 });
    } else {
      this.updateWidgetData(widgetId, { subjects, activeSubjectId: subjectId, activeStartedAt: Date.now() });
    }
    this.rerenderWidgetBody(w);
  }

  public logStudyMinutes(widgetId: string, subjectId: string, mins: number) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const subjects = (Array.isArray(w.data?.subjects) ? w.data.subjects : []).map((s: any) =>
      s.id === subjectId ? { ...s, studiedSecs: Math.max(0, Number(s.studiedSecs || 0) + mins * 60) } : s
    );
    this.updateWidgetData(widgetId, { subjects });
    this.rerenderWidgetBody(w);
  }

  public deleteStudySubject(widgetId: string, subjectId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const subjects = (Array.isArray(w.data?.subjects) ? w.data.subjects : []).filter((s: any) => s.id !== subjectId);
    const activeSubjectId = w.data?.activeSubjectId === subjectId ? null : w.data?.activeSubjectId;
    this.updateWidgetData(widgetId, { subjects, activeSubjectId, activeStartedAt: activeSubjectId ? w.data?.activeStartedAt : 0 });
    this.rerenderWidgetBody(w);
  }

  // --- Interactive Actions: 11. Flashcards ---
  public toggleFlashcardAddMode(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    this.updateWidgetData(widgetId, { addMode: !w.data?.addMode });
    this.rerenderWidgetBody(w);
  }

  public addFlashcard(e: Event, widgetId: string) {
    e.preventDefault();
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const qEl = document.getElementById(`fc-q-${widgetId}`) as HTMLInputElement | null;
    const aEl = document.getElementById(`fc-a-${widgetId}`) as HTMLTextAreaElement | null;
    const q = qEl?.value.trim() || '';
    const a = aEl?.value.trim() || '';
    if (!q || !a) return;
    const cards = Array.isArray(w.data?.cards) ? [...w.data.cards] : [];
    cards.push({ id: 'fc_' + Date.now().toString(36), q, a, mastered: false });
    this.updateWidgetData(widgetId, { cards, index: cards.length - 1, flipped: false, addMode: false });
    this.rerenderWidgetBody(w);
  }

  public flipFlashcard(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    this.updateWidgetData(widgetId, { flipped: !w.data?.flipped });
    this.rerenderWidgetBody(w);
  }

  public navFlashcard(widgetId: string, delta: number) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const cards = Array.isArray(w.data?.cards) ? w.data.cards : [];
    if (cards.length === 0) return;
    const cur = Number(w.data?.index || 0);
    const next = (cur + delta + cards.length) % cards.length;
    this.updateWidgetData(widgetId, { index: next, flipped: false });
    this.rerenderWidgetBody(w);
  }

  public toggleFlashcardMastered(widgetId: string, cardId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const cards = (Array.isArray(w.data?.cards) ? w.data.cards : []).map((c: any) =>
      c.id === cardId ? { ...c, mastered: !c.mastered } : c
    );
    this.updateWidgetData(widgetId, { cards });
    this.rerenderWidgetBody(w);
  }

  public deleteFlashcard(widgetId: string, cardId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const cards = (Array.isArray(w.data?.cards) ? w.data.cards : []).filter((c: any) => c.id !== cardId);
    const idx = Math.max(0, Math.min(cards.length - 1, Number(w.data?.index || 0)));
    this.updateWidgetData(widgetId, { cards, index: idx, flipped: false });
    this.rerenderWidgetBody(w);
  }

  // --- Interactive Actions: 12 (13). Budget Planner ---
  public setBudgetLimit(widgetId: string, rawVal: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const limit = Math.max(1, Number(rawVal) || 500);
    this.updateWidgetData(widgetId, { limit });
    this.rerenderWidgetBody(w);
  }

  public addBudgetExpense(e: Event, widgetId: string) {
    e.preventDefault();
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const titleEl = document.getElementById(`bud-title-${widgetId}`) as HTMLInputElement | null;
    const amtEl = document.getElementById(`bud-amt-${widgetId}`) as HTMLInputElement | null;
    const title = titleEl?.value.trim() || '';
    const amount = Number(amtEl?.value || 0);
    if (!title || !Number.isFinite(amount) || amount <= 0) return;
    const expenses = Array.isArray(w.data?.expenses) ? [...w.data.expenses] : [];
    expenses.unshift({ id: 'ex_' + Date.now().toString(36), title, amount });
    this.updateWidgetData(widgetId, { expenses });
    this.rerenderWidgetBody(w);
  }

  public deleteBudgetExpense(widgetId: string, expenseId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const expenses = (Array.isArray(w.data?.expenses) ? w.data.expenses : []).filter((e: any) => e.id !== expenseId);
    this.updateWidgetData(widgetId, { expenses });
    this.rerenderWidgetBody(w);
  }

  // --- Interactive Actions: 13 (14). Word Counter ---
  public onWordCounterInput(widgetId: string, text: string) {
    this.updateWidgetData(widgetId, { text });
    const stats = computeTextStats(text);
    const wordsEl = document.getElementById(`wc-words-${widgetId}`);
    const charsEl = document.getElementById(`wc-chars-${widgetId}`);
    const sentsEl = document.getElementById(`wc-sents-${widgetId}`);
    if (wordsEl) wordsEl.textContent = String(stats.words);
    if (charsEl) charsEl.textContent = String(stats.chars);
    if (sentsEl) sentsEl.textContent = String(stats.sentences);
  }

  public clearWordCounter(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    this.updateWidgetData(widgetId, { text: '' });
    this.rerenderWidgetBody(w);
  }

  public saveWordCounterToFile(widgetId: string) {
    if (!this.engineConfig.permissions.storageFiles) return;
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const text = String(w.data?.text ?? '');
    if (!text.trim()) {
      notifications.add('Word Counter Empty', 'Enter some text before saving to Documents.', 'info');
      return;
    }
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const filename = `WordCount_${stamp}.txt`;
    const saved = appChangeTracker.runWithApp('widgets_store', () =>
      filesystem.saveFile('Home/Documents', filename, text, 'text/plain')
    );
    if (saved) {
      notifications.add('Saved to Documents', `Created Home/Documents/${saved}`, 'success');
      (window as any).MashFilesUI?.refresh?.();
    }
  }

  // --- Interactive Actions: 14 (17). QR Code Generator ---
  public setQrMode(widgetId: string, mode: 'text' | 'url' | 'phone') {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    this.updateWidgetData(widgetId, { mode });
    this.rerenderWidgetBody(w);
    this.generateQrNow(widgetId);
  }

  public scheduleQrRender(widgetId: string, rawVal: string) {
    this.updateWidgetData(widgetId, { input: rawVal });
    const prev = this.qrDebounceTimers.get(widgetId);
    if (prev) clearTimeout(prev);
    const t = setTimeout(() => {
      this.qrDebounceTimers.delete(widgetId);
      this.generateQrNow(widgetId);
    }, 180);
    this.qrDebounceTimers.set(widgetId, t);
  }

  private async generateQrNow(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const mode: 'text' | 'url' | 'phone' = w.data?.mode === 'url' || w.data?.mode === 'phone' ? w.data.mode : 'text';
    const raw = String(w.data?.input ?? '').trim();
    if (!raw) {
      this.updateWidgetData(widgetId, { qrDataUrl: '' });
      return;
    }
    let payload = raw;
    if (mode === 'phone' && !raw.toLowerCase().startsWith('tel:')) {
      payload = `tel:${raw.replace(/[^+\d]/g, '') || raw}`;
    }
    try {
      const dataUrl = await QRCode.toDataURL(payload, {
        width: 240,
        margin: 2,
        color: { dark: '#0f172a', light: '#ffffff' }
      });
      this.updateWidgetData(widgetId, { qrDataUrl: dataUrl });
      const img = document.getElementById(`qr-img-${widgetId}`) as HTMLImageElement | null;
      if (img) {
        img.src = dataUrl;
      } else {
        const placeholder = document.getElementById(`qr-placeholder-${widgetId}`);
        if (placeholder?.parentElement) {
          placeholder.parentElement.innerHTML = `<img id="qr-img-${escapeHTML(widgetId)}" src="${escapeHTML(dataUrl)}" alt="Generated QR code" class="w-36 h-36 object-contain" />`;
        }
      }
    } catch {
      /* ignore transient encoding errors */
    }
  }

  public async downloadQrImage(widgetId: string) {
    await this.generateQrNow(widgetId);
    const w = this.widgets.find((item) => item.id === widgetId);
    const dataUrl = w?.data?.qrDataUrl;
    if (!dataUrl || typeof dataUrl !== 'string') return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `mashos-qr-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  public async saveQrToFiles(widgetId: string) {
    if (!this.engineConfig.permissions.storageFiles) return;
    await this.generateQrNow(widgetId);
    const w = this.widgets.find((item) => item.id === widgetId);
    const dataUrl = w?.data?.qrDataUrl;
    if (!dataUrl || typeof dataUrl !== 'string') return;
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const filename = `QR_${stamp}.png`;
    const saved = appChangeTracker.runWithApp('widgets_store', () =>
      filesystem.saveFile('Home/Pictures', filename, dataUrl, 'image/png')
    );
    if (saved) {
      notifications.add('QR Code Saved', `Saved Home/Pictures/${saved}`, 'success');
      (window as any).MashFilesUI?.refresh?.();
    }
  }

  private initBatteryMonitor() {
    this.cachedBattery = {
      supported: false,
      level: 88,
      charging: false,
      chargingTime: Infinity,
      dischargingTime: 14400,
      powerSaver: false
    };

    if (typeof navigator !== 'undefined' && typeof (navigator as any).getBattery === 'function') {
      try {
        (navigator as any).getBattery().then((battery: any) => {
          if (!battery) return;
          const update = () => {
            this.cachedBattery = {
              supported: true,
              level: Math.round(Number(battery.level || 0) * 100),
              charging: Boolean(battery.charging),
              chargingTime: Number(battery.chargingTime || Infinity),
              dischargingTime: Number(battery.dischargingTime || Infinity),
              powerSaver: this.cachedBattery?.powerSaver || false
            };
            this.widgets
              .filter((w) => w.type === 'battery')
              .forEach((w) => this.rerenderWidgetBody(w));
          };
          update();
          battery.addEventListener('levelchange', update);
          battery.addEventListener('chargingchange', update);
          battery.addEventListener('chargingtimechange', update);
          battery.addEventListener('dischargingtimechange', update);
        }).catch(() => {});
      } catch {
        /* ignore */
      }
    }
  }

  public toggleBatterySaver(widgetId: string) {
    const w = this.widgets.find((item) => item.id === widgetId);
    if (!w) return;
    const nextState = !Boolean(w.data?.powerSaver);
    w.data = { ...w.data, powerSaver: nextState };
    if (this.cachedBattery) {
      this.cachedBattery.powerSaver = nextState;
    }
    const dimmer = document.getElementById('screen-dimmer');
    if (dimmer) {
      dimmer.style.opacity = nextState ? '0.2' : '0';
    }
    notifications.add(
      'Battery Saver',
      nextState ? 'Battery saver enabled (reduced animations, dimmed display).' : 'Battery saver turned off.',
      'info'
    );
    this.saveWidgets();
    this.rerenderWidgetBody(w);
  }

  // --- Drag & Drop (Snaps to Desktop Grid, Cannot Be Placed Upon Apps, Preserves Fullscreen Edge Anchors) ---
  private attachDragBehavior(card: HTMLElement, w: DesktopWidget) {
    const handle = card.querySelector('.widget-drag-handle') as HTMLElement | null;
    if (!handle) return;

    let isDragging = false;
    let startX = 0;
    let startY = 0;
    let origX = w.x;
    let origY = w.y;
    let previewEl: HTMLElement | null = null;

    const getLayerBounds = () => {
      const { layerW, layerH } = this.getLayerDimensions();
      const d = this.getDefaultWidgetSize(w.type, w.size || 'medium');
      const cardW = card.offsetWidth || d.w;
      const cardH = card.offsetHeight || d.h;
      return {
        layerW,
        layerH,
        minX: 12,
        minY: 12,
        maxX: Math.max(12, layerW - cardW - 8),
        maxY: Math.max(12, layerH - cardH - 8),
        cardW,
        cardH
      };
    };

    const ensurePreviewBox = (cardW: number, cardH: number, left: number, top: number) => {
      if (!previewEl) {
        previewEl = document.createElement('div');
        previewEl.id = 'desktop-widget-grid-preview';
        previewEl.className = 'pointer-events-none rounded-3xl border-2 border-dashed border-sky-400/80 bg-sky-400/12 backdrop-blur-xs transition-all duration-100 flex items-start justify-center p-2';
        previewEl.style.position = 'absolute';
        previewEl.style.zIndex = '1';
        (card.parentElement || this.container || document.body).appendChild(previewEl);
      }
      previewEl.style.width = `${cardW}px`;
      previewEl.style.height = `${cardH}px`;
      previewEl.style.left = `${left}px`;
      previewEl.style.top = `${top}px`;
      return previewEl;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (w.locked || this.engineConfig.lockAll) return;
      if ((e.target as HTMLElement).tagName === 'BUTTON' || (e.target as HTMLElement).closest('button')) return;

      isDragging = true;
      startX = e.clientX;
      startY = e.clientY;
      origX = parseFloat(card.style.left) || w.x;
      origY = parseFloat(card.style.top) || w.y;

      const { cardW, cardH } = getLayerBounds();
      const slot = this.findGridSlotForWidget(origX, origY, cardW, cardH, w.id);
      ensurePreviewBox(cardW, cardH, slot.x, slot.y);

      card.classList.add('shadow-2xl', 'scale-[1.01]');
      card.style.transition = 'none';
      card.style.zIndex = '50';
      handle.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const { minX, minY, maxX, maxY, cardW, cardH } = getLayerBounds();
      const newX = Math.max(minX, Math.min(maxX, origX + dx));
      const newY = Math.max(minY, Math.min(maxY, origY + dy));

      card.style.left = `${Math.round(newX)}px`;
      card.style.top = `${Math.round(newY)}px`;

      const target = this.findGridSlotForWidget(newX, newY, cardW, cardH, w.id);
      const box = ensurePreviewBox(cardW, cardH, target.x, target.y);
      card.classList.toggle('ring-2', target.desiredHitsIcons);
      card.classList.toggle('ring-rose-400/80', target.desiredHitsIcons);
      if (target.desiredHitsIcons) {
        box.innerHTML = `<span class="px-2.5 py-1 rounded-full bg-slate-950/85 border border-sky-400/50 text-[10px] font-semibold text-sky-200 shadow">Snaps off apps</span>`;
      } else {
        box.innerHTML = '';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      card.classList.remove('shadow-2xl', 'scale-[1.01]', 'ring-2', 'ring-rose-400/80');
      card.style.zIndex = w.alwaysOnTop ? '10' : '2';
      card.style.transition = '';
      if (previewEl) {
        previewEl.remove();
        previewEl = null;
      }
      try {
        handle.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }

      const rawLeft = parseFloat(card.style.left) || w.x;
      const rawTop = parseFloat(card.style.top) || w.y;
      const { minX, minY, maxX, maxY, cardW, cardH, layerW, layerH } = getLayerBounds();
      const clampedX = Math.max(minX, Math.min(maxX, rawLeft));
      const clampedY = Math.max(minY, Math.min(maxY, rawTop));
      const target = this.findGridSlotForWidget(clampedX, clampedY, cardW, cardH, w.id);

      card.style.left = `${target.x}px`;
      card.style.top = `${target.y}px`;
      const defSize = this.getDefaultWidgetSize(w.type, w.size || 'medium');
      this.captureAnchorsForPosition(w, target.x, target.y, defSize.w, defSize.h, layerW, layerH);
      this.saveWidgets();
    };

    handle.addEventListener('pointerdown', onPointerDown);
    handle.addEventListener('pointermove', onPointerMove);
    handle.addEventListener('pointerup', onPointerUp);
    handle.addEventListener('pointercancel', onPointerUp);
  }

  // Non-destructive resize/fullscreen reflow: preserves saved anchor offsets without mutating saved coords
  public repositionAllWidgets() {
    if (!this.isWorkspaceReadyForLayout()) return;
    const { layerW, layerH } = this.getLayerDimensions();
    this.widgets.forEach((w) => {
      const card = document.getElementById(`widget-card-${w.id}`);
      if (!card) return;
      const d = this.getDefaultWidgetSize(w.type, w.size || 'medium');
      const cardW = card.offsetWidth || d.w;
      const cardH = card.offsetHeight || d.h;
      const pos = this.resolveWidgetPosition(w, cardW, cardH, layerW, layerH, undefined, false);
      card.style.left = `${pos.x}px`;
      card.style.top = `${pos.y}px`;
    });
  }

  // --- Timers, Ticks & Auto Refresh ---
  private startTicking() {
    if (this.tickInterval) clearInterval(this.tickInterval);
    this.tickInterval = setInterval(() => {
      this.tickAllLiveWidgets();
    }, 200);
  }

  private setupAutoRefreshTimer() {
    if (this.autoRefreshTimer) {
      clearInterval(this.autoRefreshTimer);
      this.autoRefreshTimer = null;
    }
    const sec = this.engineConfig.autoRefreshSec;
    if (!sec || sec <= 0) return;

    this.autoRefreshTimer = setInterval(() => {
      if (this.engineConfig.performanceMode) return;
      if (this.widgets.some((w) => w.type === 'weather') && this.engineConfig.permissions.location) {
        void weatherService.refreshWeather(false);
      }
      this.widgets
        .filter((w) => w.type === 'calendar')
        .forEach((w) => this.rerenderWidgetBody(w));
    }, sec * 1000);
  }

  private tickAllLiveWidgets() {
    const now = new Date();
    const hours = now.getHours();
    const minutes = now.getMinutes();
    const seconds = now.getSeconds();

    // Analog clocks
    const hourAngle = (hours % 12 + minutes / 60) * 30;
    const minAngle = (minutes + seconds / 60) * 6;
    const secAngle = seconds * 6;

    this.widgets
      .filter((w) => w.type === 'analog_clock')
      .forEach((w) => {
        document.getElementById(`analog-hour-${w.id}`)?.setAttribute('transform', `rotate(${hourAngle} 50 50)`);
        document.getElementById(`analog-min-${w.id}`)?.setAttribute('transform', `rotate(${minAngle} 50 50)`);
        document.getElementById(`analog-sec-${w.id}`)?.setAttribute('transform', `rotate(${secAngle} 50 50)`);
      });

    // Digital clocks
    const displayHours = (hours % 12 || 12).toString().padStart(2, '0');
    const minStr = minutes.toString().padStart(2, '0');
    const secStr = seconds.toString().padStart(2, '0');
    const ampmStr = hours >= 12 ? 'PM' : 'AM';
    this.widgets
      .filter((w) => w.type === 'digital_clock')
      .forEach((w) => {
        const timeEl = document.getElementById(`digital-time-${w.id}`);
        const secEl = document.getElementById(`digital-sec-${w.id}`);
        const ampmEl = document.getElementById(`digital-ampm-${w.id}`);
        if (timeEl) timeEl.innerText = `${displayHours}:${minStr}`;
        if (secEl) secEl.innerText = `:${secStr}`;
        if (ampmEl) ampmEl.innerText = ampmStr;
      });

    // Stopwatches (high-precision tick)
    this.widgets
      .filter((w) => w.type === 'stopwatch' && w.data?.running && w.data?.startedAt)
      .forEach((w) => {
        const liveMs = Number(w.data.elapsedMs || 0) + Math.max(0, Date.now() - Number(w.data.startedAt));
        const el = document.getElementById(`stopwatch-val-${w.id}`);
        if (el) el.textContent = formatStopwatchMs(liveMs);
      });

    // Countdown Timers
    this.widgets
      .filter((w) => w.type === 'countdown_timer' && w.data?.running && w.data?.endAt)
      .forEach((w) => {
        const totalSec = Math.max(1, Number(w.data.totalSec || 300));
        const rem = Math.max(0, Math.ceil((Number(w.data.endAt) - Date.now()) / 1000));
        const valEl = document.getElementById(`countdown-val-${w.id}`);
        const barEl = document.getElementById(`countdown-bar-${w.id}`);
        if (valEl) valEl.textContent = formatCountdownSec(rem);
        if (barEl) barEl.style.width = `${Math.max(0, Math.min(100, Math.round((rem / totalSec) * 100)))}%`;

        if (rem <= 0) {
          this.updateWidgetData(w.id, { running: false, remainingSec: 0, endAt: 0 });
          this.rerenderWidgetBody(w);
          soundSystem.playNotificationSound();
          if (this.engineConfig.permissions.notifications) {
            notifications.add('Countdown Complete', 'Your desktop countdown timer has finished.', 'success');
          }
        }
      });

    // Pomodoro Focus Timers
    this.widgets
      .filter((w) => w.type === 'pomodoro_timer' && w.data?.running && w.data?.endAt)
      .forEach((w) => {
        const mode: 'work' | 'short' | 'long' = w.data.mode === 'short' || w.data.mode === 'long' ? w.data.mode : 'work';
        const totalSec = mode === 'work' ? 1500 : mode === 'short' ? 300 : 900;
        const rem = Math.max(0, Math.ceil((Number(w.data.endAt) - Date.now()) / 1000));
        const valEl = document.getElementById(`pomodoro-val-${w.id}`);
        const barEl = document.getElementById(`pomodoro-bar-${w.id}`);
        if (valEl) valEl.textContent = formatCountdownSec(rem);
        if (barEl) barEl.style.width = `${Math.max(0, Math.min(100, Math.round((rem / totalSec) * 100)))}%`;

        if (rem <= 0) {
          const cycles = Number(w.data.cycles || 0) + (mode === 'work' ? 1 : 0);
          const nextMode = mode === 'work' ? (cycles % 4 === 0 ? 'long' : 'short') : 'work';
          const nextSec = nextMode === 'work' ? 1500 : nextMode === 'short' ? 300 : 900;
          this.updateWidgetData(w.id, { running: false, mode: nextMode, remainingSec: nextSec, endAt: 0, cycles });
          this.rerenderWidgetBody(w);
          soundSystem.playNotificationSound();
          if (this.engineConfig.permissions.notifications) {
            notifications.add(
              mode === 'work' ? 'Focus Session Complete' : 'Break Finished',
              mode === 'work' ? 'Time for a break.' : 'Ready for your next focus session.',
              'success'
            );
          }
        }
      });

    // Live Study Tracker active timer readout
    this.widgets
      .filter((w) => w.type === 'study_tracker' && w.data?.activeSubjectId && w.data?.activeStartedAt)
      .forEach((w) => {
        const subId = String(w.data.activeSubjectId);
        const subj = (w.data.subjects || []).find((s: any) => s.id === subId);
        if (!subj) return;
        const extraSecs = Math.max(0, Math.floor((Date.now() - Number(w.data.activeStartedAt)) / 1000));
        const totalSecs = Number(subj.studiedSecs || 0) + extraSecs;
        const pct = Math.min(100, Math.round((Math.floor(totalSecs / 60) / Math.max(1, subj.targetMins)) * 100));
        const el = document.getElementById(`study-time-${w.id}-${subId}`);
        if (el) el.textContent = `${formatCountdownSec(totalSecs)} / ${subj.targetMins}m (${pct}%)`;
      });

    // Live System Status (throttled ~1s & paused in Performance Mode)
    const nowMs = Date.now();
    if (!this.engineConfig.performanceMode && this.engineConfig.permissions.systemMetrics && nowMs % 1000 < 240) {
      const sysWidgets = this.widgets.filter((w) => w.type === 'system_status');
      if (sysWidgets.length > 0) {
        const m = this.collectSystemMetrics();
        sysWidgets.forEach((w) => {
          const cpuVal = document.getElementById(`sys-cpu-val-${w.id}`);
          const cpuBar = document.getElementById(`sys-cpu-bar-${w.id}`);
          const cpuMeta = document.getElementById(`sys-cpu-meta-${w.id}`);
          const memVal = document.getElementById(`sys-mem-val-${w.id}`);
          const memBar = document.getElementById(`sys-mem-bar-${w.id}`);
          const memMeta = document.getElementById(`sys-mem-meta-${w.id}`);
          const netVal = document.getElementById(`sys-net-val-${w.id}`);
          const netBar = document.getElementById(`sys-net-bar-${w.id}`);
          const netMeta = document.getElementById(`sys-net-meta-${w.id}`);

          if (cpuVal) cpuVal.textContent = `${m.cpuPct}%`;
          if (cpuBar) cpuBar.style.width = `${m.cpuPct}%`;
          if (cpuMeta) cpuMeta.textContent = m.cpuMeta;
          if (memVal) memVal.textContent = m.memVal;
          if (memBar) memBar.style.width = `${m.memPct}%`;
          if (memMeta) memMeta.textContent = m.memMeta;
          if (netVal) {
            netVal.textContent = m.netVal;
            netVal.className = `font-mono font-semibold ${m.netOnline ? 'text-emerald-400' : 'text-amber-400'} tabular-nums`;
          }
          if (netBar) {
            netBar.style.width = `${m.netBarPct}%`;
            netBar.className = `h-full rounded-full ${m.netOnline ? 'bg-emerald-400' : 'bg-amber-400'} transition-all duration-500`;
          }
          if (netMeta) netMeta.textContent = m.netMeta;
        });
      }
    }
  }

  // --- Desktop Widget Gallery Modal (All System + Installed Store Widgets) ---
  public openWidgetGallery(clickX: number = 200, clickY: number = 150) {
    const safeX = Number.isFinite(Number(clickX)) ? Math.round(Number(clickX)) : 200;
    const safeY = Number.isFinite(Number(clickY)) ? Math.round(Number(clickY)) : 150;
    let modal = document.getElementById('mash-widget-gallery-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'mash-widget-gallery-modal';
      modal.className = 'fixed inset-0 z-[4000] bg-black/60 backdrop-blur-md flex items-center justify-center p-4 select-none animate-pop';
      document.body.appendChild(modal);
    }

    const available = this.getAllDesktopReadyWidgets();

    modal.innerHTML = `
      <div class="w-full max-w-2xl glass-dark text-white rounded-3xl p-6 shadow-2xl border border-white/20 space-y-4">
        <div class="flex items-center justify-between pb-3 border-b border-white/10">
          <div class="flex items-center space-x-2.5">
            <div class="w-8 h-8 rounded-xl bg-purple-600/30 border border-purple-400/30 flex items-center justify-center text-purple-300">
              <i data-lucide="layout-grid" class="w-4 h-4"></i>
            </div>
            <div>
              <h3 class="font-bold text-sm text-white">Desktop Widgets Gallery</h3>
              <p class="text-[11px] text-gray-400">${available.length} ready widgets · System + Installed Store Widgets</p>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" onclick="${marketService.isInstalled('widgets_store') ? "window.MashCore.apps.open('widgets_store')" : "window.MarketService?.openInMarket?.('widgets_store')"}; document.getElementById('mash-widget-gallery-modal')?.remove();"
              class="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition cursor-pointer flex items-center gap-1.5">
              <i data-lucide="store" class="w-3.5 h-3.5"></i>
              <span>${marketService.isInstalled('widgets_store') ? 'Widgets Store' : 'Get Widgets Store'}</span>
            </button>
            <button type="button" onclick="document.getElementById('mash-widget-gallery-modal')?.remove()"
              class="w-7 h-7 rounded-xl bg-white/10 hover:bg-white/20 text-gray-400 hover:text-white flex items-center justify-center transition cursor-pointer text-sm">
              &times;
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[400px] overflow-y-auto pr-1">
          ${available
            .map(
              (item) => `
            <div class="p-3.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 transition flex flex-col justify-between space-y-3">
              <div class="flex items-start space-x-3">
                <div class="p-2.5 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                  <i data-lucide="${escapeHTML(item.icon)}" class="w-5 h-5" style="color:${escapeHTML(item.accentColor)}"></i>
                </div>
                <div class="min-w-0">
                  <div class="flex items-center gap-2">
                    <h4 class="font-bold text-xs text-white truncate">${escapeHTML(item.name)}</h4>
                    <span class="text-[10px] font-mono text-gray-400">${item.isSystem ? 'System' : 'Store'}</span>
                  </div>
                  <p class="text-[10px] text-gray-400 mt-0.5 line-clamp-2">${escapeHTML(item.description)}</p>
                </div>
              </div>
              <button type="button" onclick="window.DesktopWidgetMgr.addWidget('${escapeHTML(item.type)}', ${safeX}, ${safeY}); document.getElementById('mash-widget-gallery-modal')?.remove();"
                class="w-full py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-semibold shadow-sm transition cursor-pointer flex items-center justify-center space-x-1.5">
                <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                <span>Add to Desktop</span>
              </button>
            </div>
          `
            )
            .join('')}
        </div>

        <div class="pt-1 flex items-center justify-between text-[11px] text-gray-400">
          <span>Tip: Right-click any widget card for size, lock, Always on Top, theme, and opacity controls.</span>
          <button type="button" onclick="document.getElementById('mash-widget-gallery-modal')?.remove()"
            class="px-4 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold transition cursor-pointer">
            Close
          </button>
        </div>
      </div>
    `;

    refreshIcons(modal);
  }
}

export const desktopWidgetManager = new DesktopWidgetManager();
(window as any).DesktopWidgetMgr = desktopWidgetManager;
