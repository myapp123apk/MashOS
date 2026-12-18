// MashOS Modular Desktop Widgets System
// Supports freely movable Analog Clock, Digital Clock, Live Weather (Geo),
// Quick Sticky Notes, Quick Add Contact, and Calendar widgets.
// Position and contents sync with Firebase Cloud via userCloudSync.

import { weatherService } from './weatherService.ts';
import { escapeHTML, refreshIcons } from './utils.ts';
import { CLOUD_APP_STATE_EVENT, CLOUD_DESKTOP_EVENT, userCloudSync } from './userCloudSync.ts';
import { desktopManager } from './desktopManager.ts';
import { DESKTOP_GRID } from './desktopGrid.ts';
import { addSyncedContact, getSyncedContactsList, syncContactsFromCloudNow } from '../apps/contactsApp.ts';
import { isVmSandboxMode } from './vmSandbox.ts';
import { processManager } from './processManager.ts';

export type WidgetType =
  | 'analog_clock'
  | 'digital_clock'
  | 'weather'
  | 'sticky_note'
  | 'contact'
  | 'calendar'
  | 'system_status';

export interface DesktopWidget {
  id: string;
  type: WidgetType;
  x: number;
  y: number;
  data?: any;
}

export class DesktopWidgetManager {
  private widgets: DesktopWidget[] = [];
  private container: HTMLElement | null = null;
  private tickInterval: any = null;
  private listenersBound = false;
  private weatherUnsub: (() => void) | null = null;
  private cpuSampleRaf: number | null = null;
  private lastRafTs = 0;
  private smoothedCpuPct = 12;
  private lastNetBytes = 0;
  private netRateKbps = 0;
  private localSysWidgetSeededGuest = false;

  public init() {
    this.ensureContainer();
    this.loadWidgets();
    this.ensureDefaultSystemStatusWidget();
    this.renderAll();
    this.startTicking();
    this.startCpuJitterSampler();

    if (this.weatherUnsub) {
      this.weatherUnsub();
      this.weatherUnsub = null;
    }
    this.weatherUnsub = weatherService.subscribe(() => {
      this.refreshTypeWidgets('weather');
    });

    if (!this.listenersBound) {
      this.listenersBound = true;
      window.addEventListener('resize', () => {
        this.clampAllWidgetsToScreen();
      });
      window.addEventListener('mashos_launcher_changed', () => {
        setTimeout(() => this.clampAllWidgetsToScreen(), 90);
      });
      window.addEventListener('mashos_user_unlocked', () => {
        setTimeout(() => {
          this.ensureDefaultSystemStatusWidget();
          this.clampAllWidgetsToScreen();
        }, 50);
      });
      window.addEventListener('mashos_user_changed', () => {
        this.localSysWidgetSeededGuest = false;
        this.loadWidgets();
        this.ensureDefaultSystemStatusWidget();
        this.renderAll();
      });
      window.addEventListener(CLOUD_DESKTOP_EVENT, () => {
        this.loadWidgets();
        this.ensureDefaultSystemStatusWidget();
        this.renderAll();
      });
      window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
        const appId = (ev as CustomEvent)?.detail?.appId;
        if (appId === 'widget_defaults') {
          this.ensureDefaultSystemStatusWidget();
        }
      });
      window.addEventListener('online', () => this.tickClocks());
      window.addEventListener('offline', () => this.tickClocks());
    }
    void syncContactsFromCloudNow().then(() => {
      if (this.widgets.some(w => w.type === 'contact')) {
        this.refreshTypeWidgets('contact');
      }
    });
  }

  private ensureContainer() {
    let el = document.getElementById('desktop-widgets-layer');
    if (!el) {
      el = document.createElement('div');
      el.id = 'desktop-widgets-layer';
      el.className = 'absolute inset-0 pointer-events-none z-15 overflow-hidden';
      const workspace = document.getElementById('workspace');
      if (workspace) {
        workspace.appendChild(el);
      } else {
        document.body.appendChild(el);
      }
    }
    this.container = el;
  }

  private loadWidgets() {
    const d = userCloudSync.getDesktopState();
    this.widgets = Array.isArray(d.widgets) ? [...d.widgets] : [];
  }

  private saveWidgets() {
    userCloudSync.updateDesktopState({ widgets: [...this.widgets] });
  }

  private ensureDefaultSystemStatusWidget() {
    if (this.widgets.some(w => w.type === 'system_status')) return;

    const uid = userCloudSync.getUid();
    if (!uid || isVmSandboxMode()) {
      if (this.localSysWidgetSeededGuest) return;
      this.localSysWidgetSeededGuest = true;
    } else {
      const defaultsState = userCloudSync.getAppState<{ systemStatusSeeded?: boolean }>('widget_defaults', {});
      if (defaultsState?.systemStatusSeeded) return;
      // Avoid writing before cloud state arrives unless desktop already had no widgets and unlocked
      const isUnlocked = sessionStorage.getItem('mashos_session_unlocked') === 'true';
      if (!isUnlocked) return;
      userCloudSync.setAppState('widget_defaults', { systemStatusSeeded: true }, true);
    }

    const grid = desktopManager.getWorkspaceGridInfo();
    const { w: cardW, h: cardH } = this.getDefaultWidgetSize('system_status');
    const maxCol = Math.max(0, Math.floor((grid.layerW - cardW - 12 - grid.originX) / grid.colStep));
    const slot = maxCol >= 2
      ? { x: grid.originX + maxCol * grid.colStep, y: grid.originY }
      : this.findFreeWidgetSlot('system_status');

    const maxX = Math.max(grid.originX, (this.container?.clientWidth || grid.layerW) - cardW - 4);
    const maxY = Math.max(grid.originY, (this.container?.clientHeight || grid.layerH) - cardH - 4);
    const snapped = DesktopWidgetManager.snapCoordsToGrid(slot.x, slot.y, maxX, maxY);

    const widget: DesktopWidget = {
      id: 'widget_sys_status_default',
      type: 'system_status',
      x: snapped.x,
      y: snapped.y,
      data: {}
    };
    this.widgets.push(widget);
    if (!isVmSandboxMode()) {
      this.saveWidgets();
    }
    this.renderWidget(widget);
  }

  public getWidgets(): DesktopWidget[] {
    return this.widgets;
  }

  // Shared Desktop App Grid metrics (94x100 cell step anchored to #desktop-shortcuts)
  public static readonly GRID_STEP_X = DESKTOP_GRID.COL_STEP;
  public static readonly GRID_STEP_Y = DESKTOP_GRID.ROW_STEP;
  public static readonly GRID_OFFSET_X = DESKTOP_GRID.ORIGIN_X;
  public static readonly GRID_OFFSET_Y = DESKTOP_GRID.ORIGIN_Y;

  private getDefaultWidgetSize(type: WidgetType): { w: number; h: number } {
    switch (type) {
      case 'analog_clock': return { w: 224, h: 256 };
      case 'digital_clock': return { w: 256, h: 170 };
      case 'weather': return { w: 288, h: 196 };
      case 'sticky_note': return { w: 256, h: 220 };
      case 'contact': return { w: 288, h: 240 };
      case 'calendar': return { w: 272, h: 288 };
      case 'system_status': return { w: 288, h: 224 };
      default: return { w: 260, h: 220 };
    }
  }

  public static snapCoordsToGrid(
    rawX: number,
    rawY: number,
    maxX?: number,
    maxY?: number
  ): { x: number; y: number } {
    const grid = desktopManager.getWorkspaceGridInfo();
    const limitX = maxX !== undefined ? maxX : Math.max(grid.originX, grid.layerW - 280);
    const limitY = maxY !== undefined ? maxY : Math.max(grid.originY, grid.layerH - 260);
    const maxCol = Math.max(0, Math.floor((limitX - grid.originX) / grid.colStep));
    const maxRow = Math.max(0, Math.floor((limitY - grid.originY) / grid.rowStep));
    const col = Math.max(0, Math.min(maxCol, Math.round((rawX - grid.originX) / grid.colStep)));
    const row = Math.max(0, Math.min(maxRow, Math.round((rawY - grid.originY) / grid.rowStep)));
    return {
      x: grid.originX + col * grid.colStep,
      y: grid.originY + row * grid.rowStep
    };
  }

  private findFreeWidgetSlot(type: WidgetType): { x: number; y: number } {
    const grid = desktopManager.getWorkspaceGridInfo();
    const { w: cardW, h: cardH } = this.getDefaultWidgetSize(type);
    const maxCol = Math.max(0, Math.floor((grid.layerW - cardW - 4 - grid.originX) / grid.colStep));
    const maxRow = Math.max(0, Math.floor((grid.layerH - cardH - 4 - grid.originY) / grid.rowStep));
    const colsSpan = Math.max(1, Math.ceil(cardW / grid.colStep));
    const rowsSpan = Math.max(1, Math.ceil(cardH / grid.rowStep));

    const occupied = new Set<string>(grid.occupiedIconCells);
    for (const existing of this.widgets) {
      const ew = document.getElementById(`widget-card-${existing.id}`);
      const size = this.getDefaultWidgetSize(existing.type);
      const exW = ew?.offsetWidth || size.w;
      const exH = ew?.offsetHeight || size.h;
      const startC = Math.max(0, Math.round((existing.x - grid.originX) / grid.colStep));
      const startR = Math.max(0, Math.round((existing.y - grid.originY) / grid.rowStep));
      const spanC = Math.max(1, Math.ceil(exW / grid.colStep));
      const spanR = Math.max(1, Math.ceil(exH / grid.rowStep));
      for (let c = startC; c < startC + spanC; c++) {
        for (let r = startR; r < startR + spanR; r++) {
          occupied.add(`${c},${r}`);
        }
      }
    }

    for (let c = 0; c <= maxCol; c++) {
      for (let r = 0; r <= maxRow; r++) {
        let free = true;
        for (let dc = 0; dc < colsSpan && free; dc++) {
          for (let dr = 0; dr < rowsSpan; dr++) {
            if (occupied.has(`${c + dc},${r + dr}`)) {
              free = false;
              break;
            }
          }
        }
        if (free) {
          return {
            x: grid.originX + c * grid.colStep,
            y: grid.originY + r * grid.rowStep
          };
        }
      }
    }

    const fallbackCol = Math.min(maxCol, 1 + (this.widgets.length % Math.max(1, maxCol)));
    const fallbackRow = Math.min(maxRow, this.widgets.length % Math.max(1, maxRow));
    return {
      x: grid.originX + fallbackCol * grid.colStep,
      y: grid.originY + fallbackRow * grid.rowStep
    };
  }

  public addWidget(type: WidgetType, initialX?: number, initialY?: number) {
    this.ensureContainer();

    const grid = desktopManager.getWorkspaceGridInfo();
    const { w: defW, h: defH } = this.getDefaultWidgetSize(type);
    const maxX = Math.max(grid.originX, (this.container?.clientWidth || grid.layerW) - defW - 4);
    const maxY = Math.max(grid.originY, (this.container?.clientHeight || grid.layerH) - defH - 4);

    let snapped: { x: number; y: number };
    if (initialX !== undefined && initialY !== undefined) {
      const rect = this.container?.getBoundingClientRect();
      const localX = rect ? initialX - rect.left : initialX;
      const localY = rect ? initialY - rect.top : initialY;
      snapped = DesktopWidgetManager.snapCoordsToGrid(localX, localY, maxX, maxY);
    } else {
      snapped = this.findFreeWidgetSlot(type);
    }

    const id = 'widget_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);

    let defaultData: any = {};
    if (type === 'sticky_note') {
      defaultData = {
        color: 'yellow',
        text: 'Quick desktop note...\n- Click to edit\n- Auto-saved!'
      };
    } else if (type === 'calendar') {
      const now = new Date();
      defaultData = {
        year: now.getFullYear(),
        month: now.getMonth()
      };
    }

    const widget: DesktopWidget = {
      id,
      type,
      x: snapped.x,
      y: snapped.y,
      data: defaultData
    };

    this.widgets.push(widget);
    this.saveWidgets();
    this.renderWidget(widget);
  }

  public removeWidget(id: string) {
    this.widgets = this.widgets.filter(w => w.id !== id);
    this.saveWidgets();
    const el = document.getElementById(`widget-card-${id}`);
    if (el) {
      el.style.transform += ' scale(0.85)';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 200);
    }
  }

  public updateWidgetData(id: string, partialData: any) {
    const w = this.widgets.find(item => item.id === id);
    if (w) {
      w.data = { ...(w.data || {}), ...partialData };
      this.saveWidgets();
    }
  }

  public renderAll() {
    if (!this.container) return;
    this.container.innerHTML = '';
    this.widgets.forEach(w => this.renderWidget(w));
  }

  private refreshTypeWidgets(type: WidgetType) {
    this.widgets.filter(w => w.type === type).forEach(w => {
      const card = document.getElementById(`widget-card-${w.id}`);
      if (card) {
        const body = card.querySelector('.widget-body-content');
        if (body) {
          body.innerHTML = this.getWidgetContent(w);
          refreshIcons(body);
        }
      }
    });
  }

  private renderWidget(w: DesktopWidget) {
    if (!this.container) return;

    let card = document.getElementById(`widget-card-${w.id}`);
    if (!card) {
      card = document.createElement('div');
      card.id = `widget-card-${w.id}`;
      card.className = 'absolute pointer-events-auto rounded-3xl window-shadow select-none border border-white/20 transition-shadow duration-200 animate-pop';
      this.container.appendChild(card);
    }

    const grid = desktopManager.getWorkspaceGridInfo();
    const { w: defW, h: defH } = this.getDefaultWidgetSize(w.type);
    const maxX = Math.max(grid.originX, (this.container?.clientWidth || grid.layerW) - defW - 4);
    const maxY = Math.max(grid.originY, (this.container?.clientHeight || grid.layerH) - defH - 4);
    const snapped = DesktopWidgetManager.snapCoordsToGrid(w.x, w.y, maxX, maxY);
    w.x = snapped.x;
    w.y = snapped.y;
    card.style.left = `${w.x}px`;
    card.style.top = `${w.y}px`;

    // Widget specific width / styling
    if (w.type === 'analog_clock') {
      card.className = 'absolute pointer-events-auto rounded-3xl window-shadow select-none border border-white/20 p-3 glass-dark text-white backdrop-blur-2xl transition-shadow duration-200 animate-pop w-56';
    } else if (w.type === 'digital_clock') {
      card.className = 'absolute pointer-events-auto rounded-3xl window-shadow select-none border border-white/20 p-4 glass-dark text-white backdrop-blur-2xl transition-shadow duration-200 animate-pop w-64';
    } else if (w.type === 'weather') {
      card.className = 'absolute pointer-events-auto rounded-3xl window-shadow select-none border border-white/20 p-4 glass-dark text-white backdrop-blur-2xl transition-shadow duration-200 animate-pop w-72';
    } else if (w.type === 'sticky_note') {
      const colors: Record<string, string> = {
        yellow: 'bg-amber-100 text-amber-950 border-amber-300',
        blue: 'bg-sky-100 text-sky-950 border-sky-300',
        green: 'bg-emerald-100 text-emerald-950 border-emerald-300',
        pink: 'bg-rose-100 text-rose-950 border-rose-300',
        purple: 'bg-purple-100 text-purple-950 border-purple-300'
      };
      const noteTheme = colors[w.data?.color || 'yellow'] || colors.yellow;
      card.className = `absolute pointer-events-auto rounded-3xl window-shadow select-none border p-3.5 backdrop-blur-xl transition-shadow duration-200 animate-pop w-64 ${noteTheme}`;
    } else if (w.type === 'contact') {
      card.className = 'absolute pointer-events-auto rounded-3xl window-shadow select-none border border-white/20 p-4 glass-dark text-white backdrop-blur-2xl transition-shadow duration-200 animate-pop w-72';
    } else if (w.type === 'calendar') {
      card.className = 'absolute pointer-events-auto rounded-3xl window-shadow select-none border border-white/20 p-4 glass-dark text-white backdrop-blur-2xl transition-shadow duration-200 animate-pop w-[272px]';
    } else if (w.type === 'system_status') {
      card.className = 'absolute pointer-events-auto rounded-3xl window-shadow select-none border border-white/20 p-4 glass-dark text-white backdrop-blur-2xl transition-shadow duration-200 animate-pop w-72';
    }

    const safeWid = escapeHTML(w.id);

    card.innerHTML = `
      <!-- Header / Drag Handle -->
      <div class="widget-drag-handle flex items-center justify-between pb-2 mb-2 border-b ${w.type === 'sticky_note' ? 'border-black/10' : 'border-white/10'} cursor-grab active:cursor-grabbing">
        <div class="flex items-center space-x-1.5 text-[10px] font-bold uppercase tracking-wider ${w.type === 'sticky_note' ? 'text-black/60' : 'text-gray-400'}">
          <i data-lucide="${this.getWidgetIcon(w.type)}" class="w-3.5 h-3.5"></i>
          <span>${this.getWidgetTitle(w.type)}</span>
        </div>
        <button data-widget-id="${safeWid}" onclick="window.DesktopWidgetMgr.removeWidget(this.dataset.widgetId)"
          class="w-5 h-5 rounded-full ${w.type === 'sticky_note' ? 'hover:bg-black/10 text-black/50 hover:text-black' : 'hover:bg-white/20 text-gray-400 hover:text-white'} flex items-center justify-center transition cursor-pointer text-xs"
          title="Remove Widget">
          &times;
        </button>
      </div>

      <!-- Widget Content -->
      <div class="widget-body-content">
        ${this.getWidgetContent(w)}
      </div>
    `;

    this.attachDragBehavior(card, w);

    refreshIcons(card);
  }

  private getWidgetIcon(type: WidgetType): string {
    switch (type) {
      case 'analog_clock': return 'clock';
      case 'digital_clock': return 'clock-3';
      case 'weather': return 'cloud-sun';
      case 'sticky_note': return 'sticky-note';
      case 'contact': return 'user-plus';
      case 'calendar': return 'calendar';
      case 'system_status': return 'activity';
    }
  }

  private getWidgetTitle(type: WidgetType): string {
    switch (type) {
      case 'analog_clock': return 'Analog Clock';
      case 'digital_clock': return 'Digital Clock';
      case 'weather': return 'Live Weather';
      case 'sticky_note': return 'Sticky Note';
      case 'contact': return 'Quick Contact';
      case 'calendar': return 'Calendar';
      case 'system_status': return 'System Status';
    }
  }

  public getWidgetContent(w: DesktopWidget): string {
    switch (w.type) {
      case 'analog_clock':
        return this.renderAnalogClockHtml(w.id);
      case 'digital_clock':
        return this.renderDigitalClockHtml(w.id);
      case 'weather':
        return this.renderWeatherHtml();
      case 'sticky_note':
        return this.renderStickyNoteHtml(w);
      case 'contact':
        return this.renderContactHtml(w.id);
      case 'calendar':
        return this.renderCalendarHtml(w);
      case 'system_status':
        return this.renderSystemStatusHtml(w.id);
    }
  }

  // --- 1. Analog Clock Widget ---
  private renderAnalogClockHtml(id: string): string {
    const now = new Date();
    const dateStr = now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

    return `
      <div class="flex flex-col items-center">
        <!-- SVG Analog Clock Face -->
        <div class="relative w-36 h-36 flex items-center justify-center my-1">
          <svg viewBox="0 0 100 100" class="w-full h-full drop-shadow-md">
            <!-- Dial Circle -->
            <circle cx="50" cy="50" r="46" fill="rgba(255, 255, 255, 0.04)" stroke="rgba(255, 255, 255, 0.25)" stroke-width="1.8" />
            <circle cx="50" cy="50" r="42" fill="none" stroke="rgba(255, 255, 255, 0.08)" stroke-width="1" />

            <!-- Hour markers -->
            ${[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map(deg => {
              const isMain = deg % 90 === 0;
              return `<line x1="50" y1="${isMain ? 8 : 10}" x2="50" y2="14" stroke="${isMain ? '#38bdf8' : 'rgba(255,255,255,0.4)'}" stroke-width="${isMain ? 2 : 1}" stroke-linecap="round" transform="rotate(${deg} 50 50)" />`;
            }).join('')}

            <!-- 12, 3, 6, 9 Numbers -->
            <text x="50" y="23" text-anchor="middle" fill="rgba(255,255,255,0.85)" font-size="8" font-family="sans-serif" font-weight="bold">12</text>
            <text x="79" y="53" text-anchor="middle" fill="rgba(255,255,255,0.85)" font-size="8" font-family="sans-serif" font-weight="bold">3</text>
            <text x="50" y="83" text-anchor="middle" fill="rgba(255,255,255,0.85)" font-size="8" font-family="sans-serif" font-weight="bold">6</text>
            <text x="21" y="53" text-anchor="middle" fill="rgba(255,255,255,0.85)" font-size="8" font-family="sans-serif" font-weight="bold">9</text>

            <!-- Hour Hand -->
            <line id="analog-hour-${id}" x1="50" y1="50" x2="50" y2="28" stroke="#ffffff" stroke-width="3" stroke-linecap="round" transform="rotate(0 50 50)" />

            <!-- Minute Hand -->
            <line id="analog-min-${id}" x1="50" y1="50" x2="50" y2="18" stroke="#93c5fd" stroke-width="2" stroke-linecap="round" transform="rotate(0 50 50)" />

            <!-- Second Hand -->
            <line id="analog-sec-${id}" x1="50" y1="56" x2="50" y2="14" stroke="#f97316" stroke-width="1.2" stroke-linecap="round" transform="rotate(0 50 50)" />

            <!-- Center Pin -->
            <circle cx="50" cy="50" r="3" fill="#f97316" stroke="#ffffff" stroke-width="1" />
          </svg>
        </div>

        <div class="text-[11px] font-semibold text-gray-300 mt-1">${dateStr}</div>
      </div>
    `;
  }

  // --- 2. Digital Clock Widget ---
  private renderDigitalClockHtml(id: string): string {
    const now = new Date();
    const hours = now.getHours();
    const minutes = now.getMinutes().toString().padStart(2, '0');
    const seconds = now.getSeconds().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const displayHours = (hours % 12 || 12).toString().padStart(2, '0');
    const dayName = now.toLocaleDateString(undefined, { weekday: 'long' });
    const fullDate = now.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });

    return `
      <div class="space-y-1 text-center py-1">
        <div class="flex items-baseline justify-center space-x-1.5 font-mono">
          <span class="text-4xl font-extrabold tracking-tight text-white drop-shadow" id="digital-time-${id}">
            ${displayHours}:${minutes}
          </span>
          <span class="text-sm font-semibold text-sky-400" id="digital-sec-${id}">:${seconds}</span>
          <span class="text-xs font-bold text-gray-400 ml-1" id="digital-ampm-${id}">${ampm}</span>
        </div>
        <div class="text-xs font-semibold text-sky-300 uppercase tracking-wider">${dayName}</div>
        <div class="text-[11px] text-gray-300">${fullDate}</div>
      </div>
    `;
  }

  // --- 3. Live Weather Widget ---
  private renderWeatherHtml(): string {
    const w = weatherService.getCached();

    if (!w) {
      return `
        <div class="py-4 text-center space-y-2">
          <div class="text-2xl animate-bounce">⛅</div>
          <div class="text-xs text-gray-300">Fetching live weather...</div>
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
              <div class="text-2xl font-bold font-mono leading-none">${Number(w.temperatureC)}°C <span class="text-xs font-normal text-gray-400">/ ${Number(w.temperatureF)}°F</span></div>
              <div class="text-xs font-medium text-gray-200 mt-0.5">${escapeHTML(w.conditionText)}</div>
            </div>
          </div>
          <button onclick="window.WeatherService?.refreshWeather(true)" title="Refresh Weather / GPS"
            class="p-1.5 hover:bg-white/15 rounded-xl text-gray-400 hover:text-white transition cursor-pointer">
            <i data-lucide="rotate-cw" class="w-3.5 h-3.5"></i>
          </button>
        </div>

        <div class="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-gray-300">
          <div class="flex items-center space-x-1 truncate max-w-[150px]">
            <i data-lucide="map-pin" class="w-3 h-3 text-sky-400 shrink-0"></i>
            <span class="truncate">${escapeHTML(w.cityName)}</span>
          </div>
          <div class="flex items-center space-x-2 text-[10px] text-gray-400">
            <span>💧 ${Number(w.humidity)}%</span>
            <span>💨 ${Number(w.windSpeedKm)}km/h</span>
          </div>
        </div>
      </div>
    `;
  }

  // --- 4. Sticky Note Widget ---
  private renderStickyNoteHtml(w: DesktopWidget): string {
    const currentColor = w.data?.color || 'yellow';
    const noteText = w.data?.text || '';
    const safeWid = escapeHTML(w.id);

    return `
      <div class="space-y-2">
        <!-- Color Selector Buttons -->
        <div class="flex items-center space-x-1.5 pb-1">
          ${['yellow', 'blue', 'green', 'pink', 'purple'].map(col => `
            <button data-widget-id="${safeWid}" data-color="${col}"
              onclick="window.DesktopWidgetMgr.setNoteColor(this.dataset.widgetId, this.dataset.color)"
              class="w-3.5 h-3.5 rounded-full border border-black/20 transition cursor-pointer ${col === 'yellow' ? 'bg-amber-300' : col === 'blue' ? 'bg-sky-300' : col === 'green' ? 'bg-emerald-300' : col === 'pink' ? 'bg-rose-300' : 'bg-purple-300'} ${currentColor === col ? 'ring-2 ring-black/40 scale-110' : 'hover:scale-105'}"
              title="${col} Note">
            </button>
          `).join('')}
        </div>

        <!-- Editable Area -->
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
    const w = this.widgets.find(item => item.id === id);
    if (w) this.renderWidget(w);
  }

  // --- 5. Quick Add Contact Widget ---
  private renderContactHtml(widgetId: string): string {
    const contacts = getSyncedContactsList().filter(
      (c: any) => c.name !== 'Sarah Connor' && c.name !== 'Alex Rivera' && c.id !== 'c1' && c.id !== 'c2'
    );
    const recents = contacts.slice(0, 2);

    return `
      <div class="space-y-3">
        <!-- Quick Form -->
        <form data-widget-id="${escapeHTML(widgetId)}" onsubmit="window.DesktopWidgetMgr.handleAddContact(event, this.dataset.widgetId)" class="space-y-2">
          <input type="text" id="w-contact-name-${escapeHTML(widgetId)}" placeholder="Contact Name" required
            class="w-full h-7 px-2.5 rounded-xl bg-white/10 border border-white/15 text-xs text-white placeholder-gray-400 outline-none focus:border-sky-400" />
          <div class="flex items-center space-x-1.5">
            <input type="text" id="w-contact-val-${escapeHTML(widgetId)}" placeholder="Email, Phone, or MO ID" required
              class="flex-1 h-7 px-2.5 rounded-xl bg-white/10 border border-white/15 text-xs text-white placeholder-gray-400 outline-none focus:border-sky-400" />
            <button type="submit"
              class="h-7 px-3 bg-sky-600 hover:bg-sky-500 active:scale-95 text-white rounded-xl text-xs font-semibold shadow-sm transition cursor-pointer">
              Add
            </button>
          </div>
        </form>

        <!-- Recent Contacts -->
        <div class="pt-2 border-t border-white/10 space-y-1.5">
          <div class="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Quick Directory</div>
          ${recents.length > 0 ? recents.map(c => {
            const safeMail = c.email && /^[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+$/.test(String(c.email)) ? escapeHTML(c.email) : '';
            return `
            <div class="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/5 flex items-center justify-between text-xs transition">
              <div class="min-w-0 pr-2">
                <div class="font-semibold text-white truncate text-[11px] flex items-center space-x-1">
                  <span>${escapeHTML(c.name)}</span>
                  ${c.moId ? `<span class="px-1 py-0.2 rounded bg-sky-500/20 text-sky-300 text-[9px] font-mono">${escapeHTML(c.moId)}</span>` : ''}
                </div>
                <div class="text-[10px] text-gray-400 truncate">${escapeHTML(c.moId ? `MO: ${c.moId}` : (c.email || c.phone || ''))}</div>
              </div>
              ${safeMail ? `
                <a href="mailto:${safeMail}"
                  class="p-1 hover:bg-white/15 rounded-lg text-sky-400 transition" title="Email Contact">
                  <i data-lucide="mail" class="w-3.5 h-3.5"></i>
                </a>
              ` : `
                <span class="p-1 text-gray-400"><i data-lucide="user" class="w-3.5 h-3.5"></i></span>
              `}
            </div>`;
          }).join('') : `<div class="text-[11px] text-gray-400 py-1">No contacts added yet</div>`}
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
      phone: (!isEmail && !isMoId) ? val : ''
    });

    if (nameInput) nameInput.value = '';
    if (valInput) valInput.value = '';

    this.refreshTypeWidgets('contact');
    (window as any).MashContactsCtrl?.init?.();
  }

  // --- 6. Calendar Widget ---
  private renderCalendarHtml(w: DesktopWidget): string {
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
      const isToday =
        d === today.getDate() &&
        currentMonth === today.getMonth() &&
        currentYear === today.getFullYear();

      daysHtml += `
        <div class="h-6 flex items-center justify-center text-[10px] font-medium rounded-full ${isToday ? 'bg-sky-500 text-white font-bold shadow-sm' : 'text-gray-300 hover:bg-white/10'}">
          ${d}
        </div>
      `;
    }

    return `
      <div class="space-y-2">
        <!-- Month Navigation -->
        <div class="flex items-center justify-between pb-1 border-b border-white/10 text-xs">
          <button data-widget-id="${escapeHTML(w.id)}" onclick="window.DesktopWidgetMgr.navMonth(this.dataset.widgetId, -1)"
            class="p-1 hover:bg-white/15 rounded-lg text-gray-400 hover:text-white transition cursor-pointer">
            <i data-lucide="chevron-left" class="w-3.5 h-3.5"></i>
          </button>
          <span class="font-bold text-white text-[11px]">${monthNames[currentMonth]} ${currentYear}</span>
          <button data-widget-id="${escapeHTML(w.id)}" onclick="window.DesktopWidgetMgr.navMonth(this.dataset.widgetId, 1)"
            class="p-1 hover:bg-white/15 rounded-lg text-gray-400 hover:text-white transition cursor-pointer">
            <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
          </button>
        </div>

        <!-- Weekdays -->
        <div class="grid grid-cols-7 gap-1 text-center text-[9px] font-bold text-gray-400 uppercase">
          <div>Su</div><div>Mo</div><div>Tu</div><div>We</div><div>Th</div><div>Fr</div><div>Sa</div>
        </div>

        <!-- Days Grid -->
        <div class="grid grid-cols-7 gap-1 text-center">
          ${daysHtml}
        </div>
      </div>
    `;
  }

  // --- 7. Live System Status Widget (CPU, Memory, Network) ---
  private startCpuJitterSampler() {
    if (this.cpuSampleRaf !== null) return;
    const step = (ts: number) => {
      if (this.lastRafTs > 0) {
        const dt = ts - this.lastRafTs;
        // Measure main-thread frame contention relative to 16.7ms budget + active processes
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

  private collectSystemMetrics(): {
    cpuPct: number;
    cpuMeta: string;
    memPct: number;
    memVal: string;
    memMeta: string;
    netOnline: boolean;
    netVal: string;
    netBarPct: number;
    netMeta: string;
  } {
    const cores = navigator.hardwareConcurrency || 4;
    const procCount = processManager.getProcesses().length;
    const cpuPct = Math.max(2, Math.min(99, this.smoothedCpuPct));
    const cpuMeta = `${cores} cores · ${procCount} active ${procCount === 1 ? 'task' : 'tasks'}`;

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
    } catch { /* ignore */ }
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
      if (this.netRateKbps >= 1024) {
        netVal = `${(this.netRateKbps / 1024).toFixed(1)} Mbps`;
      } else if (this.netRateKbps > 0) {
        netVal = `${this.netRateKbps} Kbps`;
      } else if (downlink !== null) {
        netVal = `${downlink} Mbps`;
      } else {
        netVal = 'Online';
      }
      const metaParts = [eff || 'Link ready', downlink !== null ? `Cap ${downlink} Mbps` : '', rtt].filter(Boolean);
      netMeta = metaParts.join(' · ') || 'Connected';
      netBarPct = Math.max(12, Math.min(100, this.netRateKbps > 0 ? Math.min(100, Math.round(this.netRateKbps / 50)) : (downlink ? Math.min(100, Math.round(downlink * 6)) : 28)));
    }

    return { cpuPct, cpuMeta, memPct, memVal, memMeta, netOnline, netVal, netBarPct, netMeta };
  }

  private renderSystemStatusHtml(id: string): string {
    const safeId = escapeHTML(id);
    const m = this.collectSystemMetrics();
    return `
      <div class="space-y-3 text-xs">
        <div class="space-y-1">
          <div class="flex items-center justify-between">
            <span class="font-medium text-gray-200">CPU Load</span>
            <span id="sys-cpu-val-${safeId}" class="font-mono font-semibold text-white tabular-nums">${m.cpuPct}%</span>
          </div>
          <div class="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div id="sys-cpu-bar-${safeId}" class="h-full rounded-full transition-all duration-500" style="width:${m.cpuPct}%; background: var(--mash-accent, #3b82f6);"></div>
          </div>
          <div id="sys-cpu-meta-${safeId}" class="text-[10px] text-gray-400 tabular-nums">${escapeHTML(m.cpuMeta)}</div>
        </div>

        <div class="space-y-1 pt-2 border-t border-white/10">
          <div class="flex items-center justify-between">
            <span class="font-medium text-gray-200">Memory</span>
            <span id="sys-mem-val-${safeId}" class="font-mono font-semibold text-white tabular-nums">${escapeHTML(m.memVal)}</span>
          </div>
          <div class="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div id="sys-mem-bar-${safeId}" class="h-full rounded-full bg-sky-400 transition-all duration-500" style="width:${m.memPct}%;"></div>
          </div>
          <div id="sys-mem-meta-${safeId}" class="text-[10px] text-gray-400 tabular-nums">${escapeHTML(m.memMeta)}</div>
        </div>

        <div class="space-y-1 pt-2 border-t border-white/10">
          <div class="flex items-center justify-between">
            <span class="font-medium text-gray-200">Network</span>
            <span id="sys-net-val-${safeId}" class="font-mono font-semibold ${m.netOnline ? 'text-emerald-300' : 'text-amber-300'} tabular-nums">${escapeHTML(m.netVal)}</span>
          </div>
          <div class="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div id="sys-net-bar-${safeId}" class="h-full rounded-full ${m.netOnline ? 'bg-emerald-400' : 'bg-amber-400'} transition-all duration-500" style="width:${m.netBarPct}%;"></div>
          </div>
          <div id="sys-net-meta-${safeId}" class="text-[10px] text-gray-400 tabular-nums truncate">${escapeHTML(m.netMeta)}</div>
        </div>
      </div>
    `;
  }

  public navMonth(widgetId: string, delta: number) {
    const w = this.widgets.find(item => item.id === widgetId);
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
    const card = document.getElementById(`widget-card-${widgetId}`);
    if (card) {
      const body = card.querySelector('.widget-body-content');
      if (body) {
        body.innerHTML = this.renderCalendarHtml(w);
        refreshIcons(body);
      }
    }
  }

  // --- Drag & Drop for Widgets ---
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
      const grid = desktopManager.getWorkspaceGridInfo();
      const layerW = this.container?.clientWidth || grid.layerW;
      const layerH = this.container?.clientHeight || grid.layerH;
      const cardW = card.offsetWidth || this.getDefaultWidgetSize(w.type).w;
      const cardH = card.offsetHeight || this.getDefaultWidgetSize(w.type).h;
      return {
        grid,
        minX: grid.originX,
        minY: grid.originY,
        maxX: Math.max(grid.originX, layerW - cardW - 4),
        maxY: Math.max(grid.originY, layerH - cardH - 4),
        cardW,
        cardH
      };
    };

    const ensurePreviewBox = (snapX: number, snapY: number, cardW: number, cardH: number) => {
      if (!this.container) return null;
      if (!previewEl) {
        previewEl = document.createElement('div');
        previewEl.id = 'desktop-widget-grid-snap-preview';
        previewEl.className = 'pointer-events-none rounded-3xl border-2 border-white/45 bg-white/15 backdrop-blur-xs shadow-lg z-20 transition-all duration-100';
        previewEl.style.position = 'absolute';
        this.container.appendChild(previewEl);
      }
      previewEl.style.left = `${snapX}px`;
      previewEl.style.top = `${snapY}px`;
      previewEl.style.width = `${cardW}px`;
      previewEl.style.height = `${cardH}px`;
      return previewEl;
    };

    const onPointerDown = (e: PointerEvent) => {
      // Don't drag if clicking buttons
      if ((e.target as HTMLElement).tagName === 'BUTTON' || (e.target as HTMLElement).closest('button')) return;

      isDragging = true;
      startX = e.clientX;
      startY = e.clientY;
      origX = w.x;
      origY = w.y;

      card.classList.add('shadow-2xl', 'scale-[1.02]', 'z-30');
      card.style.transition = 'none';

      const { maxX, maxY, cardW, cardH } = getLayerBounds();
      const initSnap = DesktopWidgetManager.snapCoordsToGrid(origX, origY, maxX, maxY);
      ensurePreviewBox(initSnap.x, initSnap.y, cardW, cardH);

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

      const snap = DesktopWidgetManager.snapCoordsToGrid(newX, newY, maxX, maxY);
      ensurePreviewBox(snap.x, snap.y, cardW, cardH);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      card.classList.remove('shadow-2xl', 'scale-[1.02]', 'z-30');
      if (previewEl) {
        previewEl.remove();
        previewEl = null;
      }
      try {
        handle.releasePointerCapture(e.pointerId);
      } catch { /* ignore */ }

      const rawLeft = parseFloat(card.style.left) || w.x;
      const rawTop = parseFloat(card.style.top) || w.y;
      const { maxX, maxY } = getLayerBounds();

      // Strictly snap to desktop app grid slot
      const snapped = DesktopWidgetManager.snapCoordsToGrid(rawLeft, rawTop, maxX, maxY);
      card.style.transition = 'left 0.16s cubic-bezier(0.16, 1, 0.3, 1), top 0.16s cubic-bezier(0.16, 1, 0.3, 1)';
      card.style.left = `${snapped.x}px`;
      card.style.top = `${snapped.y}px`;
      w.x = snapped.x;
      w.y = snapped.y;

      setTimeout(() => {
        if (card) card.style.transition = '';
      }, 170);

      this.saveWidgets();
    };

    handle.addEventListener('pointerdown', onPointerDown);
    handle.addEventListener('pointermove', onPointerMove);
    handle.addEventListener('pointerup', onPointerUp);
    handle.addEventListener('pointercancel', onPointerUp);
  }

  private clampAllWidgetsToScreen() {
    const grid = desktopManager.getWorkspaceGridInfo();
    const layerW = this.container?.clientWidth || grid.layerW;
    const layerH = this.container?.clientHeight || grid.layerH;
    this.widgets.forEach(w => {
      const card = document.getElementById(`widget-card-${w.id}`);
      if (card) {
        const cardW = card.offsetWidth || this.getDefaultWidgetSize(w.type).w;
        const cardH = card.offsetHeight || this.getDefaultWidgetSize(w.type).h;
        const maxX = Math.max(grid.originX, layerW - cardW - 4);
        const maxY = Math.max(grid.originY, layerH - cardH - 4);
        const snapped = DesktopWidgetManager.snapCoordsToGrid(w.x, w.y, maxX, maxY);
        w.x = snapped.x;
        w.y = snapped.y;
        card.style.left = `${w.x}px`;
        card.style.top = `${w.y}px`;
      }
    });
    this.saveWidgets();
  }

  // --- Clock Ticking Interval (Every Second) ---
  private startTicking() {
    if (this.tickInterval) clearInterval(this.tickInterval);
    this.tickInterval = setInterval(() => {
      this.tickClocks();
    }, 1000);
  }

  private tickClocks() {
    const now = new Date();
    const hours = now.getHours();
    const minutes = now.getMinutes();
    const seconds = now.getSeconds();

    // 1. Analog Hands
    const hourAngle = (hours % 12 + minutes / 60) * 30;
    const minAngle = (minutes + seconds / 60) * 6;
    const secAngle = seconds * 6;

    this.widgets.filter(w => w.type === 'analog_clock').forEach(w => {
      const hourEl = document.getElementById(`analog-hour-${w.id}`);
      const minEl = document.getElementById(`analog-min-${w.id}`);
      const secEl = document.getElementById(`analog-sec-${w.id}`);

      if (hourEl) hourEl.setAttribute('transform', `rotate(${hourAngle} 50 50)`);
      if (minEl) minEl.setAttribute('transform', `rotate(${minAngle} 50 50)`);
      if (secEl) secEl.setAttribute('transform', `rotate(${secAngle} 50 50)`);
    });

    // 2. Digital Clocks
    const displayHours = (hours % 12 || 12).toString().padStart(2, '0');
    const minStr = minutes.toString().padStart(2, '0');
    const secStr = seconds.toString().padStart(2, '0');
    const ampmStr = hours >= 12 ? 'PM' : 'AM';

    this.widgets.filter(w => w.type === 'digital_clock').forEach(w => {
      const timeEl = document.getElementById(`digital-time-${w.id}`);
      const secEl = document.getElementById(`digital-sec-${w.id}`);
      const ampmEl = document.getElementById(`digital-ampm-${w.id}`);

      if (timeEl) timeEl.innerText = `${displayHours}:${minStr}`;
      if (secEl) secEl.innerText = `:${secStr}`;
      if (ampmEl) ampmEl.innerText = ampmStr;
    });

    // 3. Live System Status Widgets
    const sysWidgets = this.widgets.filter(w => w.type === 'system_status');
    if (sysWidgets.length > 0) {
      const m = this.collectSystemMetrics();
      sysWidgets.forEach(w => {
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
          netVal.className = `font-mono font-semibold ${m.netOnline ? 'text-emerald-300' : 'text-amber-300'} tabular-nums`;
        }
        if (netBar) {
          netBar.style.width = `${m.netBarPct}%`;
          netBar.className = `h-full rounded-full ${m.netOnline ? 'bg-emerald-400' : 'bg-amber-400'} transition-all duration-500`;
        }
        if (netMeta) netMeta.textContent = m.netMeta;
      });
    }
  }

  // --- Widget Gallery Modal (For Interactive Browsing & Adding) ---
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

    modal.innerHTML = `
      <div class="w-full max-w-xl glass-dark text-white rounded-3xl p-6 shadow-2xl border border-white/20 space-y-5">
        <div class="flex items-center justify-between pb-3 border-b border-white/10">
          <div class="flex items-center space-x-2.5">
            <div class="w-8 h-8 rounded-xl bg-purple-600/30 border border-purple-400/30 flex items-center justify-center text-purple-300">
              <i data-lucide="layout-grid" class="w-4 h-4"></i>
            </div>
            <div>
              <h3 class="font-bold text-sm text-white">Desktop Widgets Gallery</h3>
              <p class="text-[11px] text-gray-400">Choose widgets to customize and position anywhere on your desktop</p>
            </div>
          </div>
          <button onclick="document.getElementById('mash-widget-gallery-modal')?.remove()"
            class="w-7 h-7 rounded-xl bg-white/10 hover:bg-white/20 text-gray-400 hover:text-white flex items-center justify-center transition cursor-pointer text-sm">
            &times;
          </button>
        </div>

        <!-- Widgets Selection Grid -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-96 overflow-y-auto pr-1">
          <!-- 1. Analog Clock -->
          <div class="p-3.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 transition flex flex-col justify-between space-y-3">
            <div class="flex items-start space-x-3">
              <div class="text-2xl p-2 bg-sky-500/20 text-sky-300 rounded-xl">🕒</div>
              <div>
                <h4 class="font-bold text-xs text-white">Analog Clock</h4>
                <p class="text-[10px] text-gray-400 mt-0.5">Classic circular face with smooth ticking hands and complications.</p>
              </div>
            </div>
            <button onclick="window.DesktopWidgetMgr.addWidget('analog_clock', ${safeX}, ${safeY}); document.getElementById('mash-widget-gallery-modal')?.remove();"
              class="w-full py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-semibold shadow-sm transition cursor-pointer flex items-center justify-center space-x-1.5">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i>
              <span>Add to Desktop</span>
            </button>
          </div>

          <!-- 2. Digital Clock -->
          <div class="p-3.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 transition flex flex-col justify-between space-y-3">
            <div class="flex items-start space-x-3">
              <div class="text-2xl p-2 bg-indigo-500/20 text-indigo-300 rounded-xl">⏰</div>
              <div>
                <h4 class="font-bold text-xs text-white">Digital Clock & Date</h4>
                <p class="text-[10px] text-gray-400 mt-0.5">Large digital typography with seconds, day of week, and full date.</p>
              </div>
            </div>
            <button onclick="window.DesktopWidgetMgr.addWidget('digital_clock', ${safeX}, ${safeY}); document.getElementById('mash-widget-gallery-modal')?.remove();"
              class="w-full py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold shadow-sm transition cursor-pointer flex items-center justify-center space-x-1.5">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i>
              <span>Add to Desktop</span>
            </button>
          </div>

          <!-- 3. Live Weather -->
          <div class="p-3.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 transition flex flex-col justify-between space-y-3">
            <div class="flex items-start space-x-3">
              <div class="text-2xl p-2 bg-amber-500/20 text-amber-300 rounded-xl">☀️</div>
              <div>
                <h4 class="font-bold text-xs text-white">Live Weather (Geo)</h4>
                <p class="text-[10px] text-gray-400 mt-0.5">Detected place weather with temperature, condition, humidity and wind.</p>
              </div>
            </div>
            <button onclick="window.DesktopWidgetMgr.addWidget('weather', ${safeX}, ${safeY}); document.getElementById('mash-widget-gallery-modal')?.remove();"
              class="w-full py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-semibold shadow-sm transition cursor-pointer flex items-center justify-center space-x-1.5">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i>
              <span>Add to Desktop</span>
            </button>
          </div>

          <!-- 4. Quick Sticky Note -->
          <div class="p-3.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 transition flex flex-col justify-between space-y-3">
            <div class="flex items-start space-x-3">
              <div class="text-2xl p-2 bg-yellow-500/20 text-yellow-300 rounded-xl">📝</div>
              <div>
                <h4 class="font-bold text-xs text-white">Quick Sticky Note</h4>
                <p class="text-[10px] text-gray-400 mt-0.5">Instant scratchpad on desktop with color choices and auto-save.</p>
              </div>
            </div>
            <button onclick="window.DesktopWidgetMgr.addWidget('sticky_note', ${safeX}, ${safeY}); document.getElementById('mash-widget-gallery-modal')?.remove();"
              class="w-full py-1.5 bg-yellow-600 hover:bg-yellow-500 text-white rounded-xl text-xs font-semibold shadow-sm transition cursor-pointer flex items-center justify-center space-x-1.5">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i>
              <span>Add to Desktop</span>
            </button>
          </div>

          <!-- 5. Quick Add Contact -->
          <div class="p-3.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 transition flex flex-col justify-between space-y-3">
            <div class="flex items-start space-x-3">
              <div class="text-2xl p-2 bg-emerald-500/20 text-emerald-300 rounded-xl">👤</div>
              <div>
                <h4 class="font-bold text-xs text-white">Quick Contact</h4>
                <p class="text-[10px] text-gray-400 mt-0.5">Quick form to add contacts directly on desktop and reach out in 1 click.</p>
              </div>
            </div>
            <button onclick="window.DesktopWidgetMgr.addWidget('contact', ${safeX}, ${safeY}); document.getElementById('mash-widget-gallery-modal')?.remove();"
              class="w-full py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-sm transition cursor-pointer flex items-center justify-center space-x-1.5">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i>
              <span>Add to Desktop</span>
            </button>
          </div>

          <!-- 6. Monthly Calendar -->
          <div class="p-3.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 transition flex flex-col justify-between space-y-3">
            <div class="flex items-start space-x-3">
              <div class="text-2xl p-2 bg-rose-500/20 text-rose-300 rounded-xl">📅</div>
              <div>
                <h4 class="font-bold text-xs text-white">Monthly Calendar</h4>
                <p class="text-[10px] text-gray-400 mt-0.5">Interactive monthly view with month navigation and today highlight.</p>
              </div>
            </div>
            <button onclick="window.DesktopWidgetMgr.addWidget('calendar', ${safeX}, ${safeY}); document.getElementById('mash-widget-gallery-modal')?.remove();"
              class="w-full py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-semibold shadow-sm transition cursor-pointer flex items-center justify-center space-x-1.5">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i>
              <span>Add to Desktop</span>
            </button>
          </div>

          <!-- 7. Live System Status -->
          <div class="p-3.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 transition flex flex-col justify-between space-y-3">
            <div class="flex items-start space-x-3">
              <div class="p-2 bg-cyan-500/20 text-cyan-300 rounded-xl flex items-center justify-center">
                <i data-lucide="activity" class="w-6 h-6"></i>
              </div>
              <div>
                <h4 class="font-bold text-xs text-white">Live System Status</h4>
                <p class="text-[10px] text-gray-400 mt-0.5">Real-time CPU load, memory heap footprint, and network link monitor.</p>
              </div>
            </div>
            <button onclick="window.DesktopWidgetMgr.addWidget('system_status', ${safeX}, ${safeY}); document.getElementById('mash-widget-gallery-modal')?.remove();"
              class="w-full py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-semibold shadow-sm transition cursor-pointer flex items-center justify-center space-x-1.5">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i>
              <span>Add to Desktop</span>
            </button>
          </div>
        </div>

        <div class="pt-2 text-right">
          <button onclick="document.getElementById('mash-widget-gallery-modal')?.remove()"
            class="px-4 py-1.5 bg-white/10 hover:bg-white/20 rounded-xl text-xs font-semibold transition cursor-pointer">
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
