// MashOS Workspace Layouts & Snap Presets Manager
// Provides named Virtual Desktops, saved cloud layouts, and rich Snap Layout presets
import { userCloudSync, CLOUD_APP_STATE_EVENT } from './userCloudSync.ts';
import { notifications } from './notifications.ts';
import type { WindowSnapMode } from './types.ts';

export interface SavedWindowPlacement {
  appId: string;
  snapMode: WindowSnapMode;
  isMaximized: boolean;
  top?: string;
  left?: string;
  width?: string;
  height?: string;
}

export interface WorkspaceLayoutPreset {
  id: string;
  name: string;
  workspaceId: number;
  windows: SavedWindowPlacement[];
  updatedAt: number;
}

export interface WorkspaceLayoutsStore {
  names: Record<number, string>;
  presets: WorkspaceLayoutPreset[];
}

export type SnapPresetId = 'split-50' | 'focus-70-30' | 'focus-30-70' | 'triple-col' | 'grid-2x2' | 'top-bottom';

const DEFAULT_NAMES: Record<number, string> = {
  1: 'Main',
  2: 'Work',
  3: 'Creative',
  4: 'Focus'
};

class WorkspaceLayoutsManager {
  private names: Record<number, string> = { ...DEFAULT_NAMES };
  private presets: WorkspaceLayoutPreset[] = [];
  private loaded = false;

  public init() {
    this.loadFromCloud();
    if (typeof window !== 'undefined' && !this.loaded) {
      this.loaded = true;
      window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
        const appId = (ev as CustomEvent)?.detail?.appId;
        if (!appId || appId === 'workspace_layouts') {
          this.loadFromCloud();
          (window as any).MashCore?.wm?.updateWorkspaceIndicators?.();
        }
      });
    }
  }

  private loadFromCloud() {
    const raw = userCloudSync.getAppState<Partial<WorkspaceLayoutsStore>>('workspace_layouts', {});
    this.names = {
      ...DEFAULT_NAMES,
      ...(raw?.names && typeof raw.names === 'object' ? raw.names : {})
    };
    this.presets = Array.isArray(raw?.presets) ? raw.presets.slice(0, 20) : [];
  }

  private persist() {
    userCloudSync.setAppState('workspace_layouts', {
      names: this.names,
      presets: this.presets.slice(0, 20)
    });
  }

  public getName(ws: number): string {
    return this.names[ws] || DEFAULT_NAMES[ws] || `Desktop ${ws}`;
  }

  public getAllNames(): Record<number, string> {
    return { ...this.names };
  }

  public setName(ws: number, label: string) {
    if (ws < 1 || ws > 4) return;
    const clean = label.trim().slice(0, 20) || DEFAULT_NAMES[ws] || `Desktop ${ws}`;
    this.names[ws] = clean;
    this.persist();
    (window as any).MashCore?.wm?.updateWorkspaceIndicators?.();
  }

  public listPresets(): WorkspaceLayoutPreset[] {
    return [...this.presets].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  public saveCurrentLayout(name?: string, workspaceId?: number): WorkspaceLayoutPreset | null {
    const wm = (window as any).MashCore?.wm;
    if (!wm) return null;
    const ws = workspaceId ?? wm.currentWorkspace ?? 1;
    const open = (wm.windows || []).filter((w: any) => w.workspaceId === ws);
    if (open.length === 0) {
      notifications.add('Workspace Layout', `No open windows on ${this.getName(ws)} to save.`, 'info');
      return null;
    }

    const placements: SavedWindowPlacement[] = open.map((w: any) => ({
      appId: w.id,
      snapMode: w.snapMode || null,
      isMaximized: !!w.isMaximized,
      top: w.el?.style?.top || undefined,
      left: w.el?.style?.left || undefined,
      width: w.el?.style?.width || undefined,
      height: w.el?.style?.height || undefined
    }));

    const cleanName = (name?.trim() || `${this.getName(ws)} Layout`).slice(0, 40);
    const id = `layout_${ws}_${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24)}`;
    const existingIdx = this.presets.findIndex((p) => p.id === id);
    const preset: WorkspaceLayoutPreset = {
      id,
      name: cleanName,
      workspaceId: ws,
      windows: placements,
      updatedAt: Date.now()
    };

    if (existingIdx >= 0) this.presets[existingIdx] = preset;
    else this.presets.unshift(preset);

    this.presets = this.presets.slice(0, 20);
    this.persist();
    notifications.add('Layout Saved', `Saved "${cleanName}" (${placements.length} windows) to cloud.`, 'success');
    return preset;
  }

  public restorePreset(presetId: string): boolean {
    const preset = this.presets.find((p) => p.id === presetId);
    const core = (window as any).MashCore;
    const wm = core?.wm;
    if (!preset || !wm) return false;

    wm.switchWorkspace(preset.workspaceId);
    preset.windows.forEach((p, idx) => {
      const app = core.apps.registry[p.appId];
      if (!app) return;
      wm.createWindow(app);
      const win = wm.windows.find((w: any) => w.id === p.appId);
      if (!win) return;
      win.workspaceId = preset.workspaceId;
      win.el.classList.remove('hidden');
      setTimeout(() => {
        if (p.snapMode) {
          wm.applySnap(win.id, p.snapMode);
        } else if (p.width && p.height) {
          win.isMaximized = !!p.isMaximized;
          win.el.style.top = p.top || `${60 + idx * 24}px`;
          win.el.style.left = p.left || `${80 + idx * 24}px`;
          win.el.style.width = p.width;
          win.el.style.height = p.height;
        }
      }, 40);
    });
    wm.updateWorkspaceIndicators();
    notifications.add('Layout Restored', `Opened "${preset.name}".`, 'success');
    return true;
  }

  public deletePreset(presetId: string) {
    this.presets = this.presets.filter((p) => p.id !== presetId);
    this.persist();
  }

  public applySnapPreset(preset: SnapPresetId, appIds?: string[]) {
    const core = (window as any).MashCore;
    const wm = core?.wm;
    if (!wm) return;

    if (appIds && appIds.length > 0) {
      appIds.forEach((id) => {
        if (core.apps.registry[id]) {
          core.apps.open(id);
        }
      });
    }

    const targets = (appIds && appIds.length > 0
      ? appIds.map((id) => wm.windows.find((w: any) => w.id === id)).filter(Boolean)
      : wm.windows.filter((w: any) => w.workspaceId === wm.currentWorkspace && !w.el.classList.contains('hidden'))
    );

    if (targets.length === 0) {
      notifications.add('Snap Layouts', 'Open at least one window to snap.', 'info');
      return;
    }

    const wa = wm.getWorkArea();
    const move = (win: any, top: number, left: number, width: number, height: number, snap: WindowSnapMode = null) => {
      win.el.classList.remove('hidden');
      win.isMaximized = snap === 'maximized';
      win.snapMode = snap;
      win.el.style.transition = 'all 0.24s cubic-bezier(0.16, 1, 0.3, 1)';
      win.el.style.top = `${Math.round(top)}px`;
      win.el.style.left = `${Math.round(left)}px`;
      win.el.style.width = `${Math.round(width)}px`;
      win.el.style.height = `${Math.round(height)}px`;
      win.el.style.zIndex = `${++wm.activeZIndex}`;
      setTimeout(() => { win.el.style.transition = ''; }, 280);
    };

    if (preset === 'split-50') {
      if (targets[0]) wm.applySnap(targets[0].id, 'left');
      if (targets[1]) wm.applySnap(targets[1].id, 'right');
      return;
    }
    if (preset === 'focus-70-30') {
      const w0 = Math.floor(wa.widthNum * 0.68);
      if (targets[0]) move(targets[0], wa.topNum, wa.leftNum, w0, wa.heightNum);
      if (targets[1]) move(targets[1], wa.topNum, wa.leftNum + w0, wa.widthNum - w0, wa.heightNum);
      return;
    }
    if (preset === 'focus-30-70') {
      const w0 = Math.floor(wa.widthNum * 0.32);
      if (targets[0]) move(targets[0], wa.topNum, wa.leftNum, w0, wa.heightNum);
      if (targets[1]) move(targets[1], wa.topNum, wa.leftNum + w0, wa.widthNum - w0, wa.heightNum);
      return;
    }
    if (preset === 'top-bottom') {
      const h0 = Math.floor(wa.heightNum / 2);
      if (targets[0]) move(targets[0], wa.topNum, wa.leftNum, wa.widthNum, h0);
      if (targets[1]) move(targets[1], wa.topNum + h0, wa.leftNum, wa.widthNum, wa.heightNum - h0);
      return;
    }
    if (preset === 'triple-col') {
      const count = Math.min(3, targets.length);
      const colW = Math.floor(wa.widthNum / count);
      for (let i = 0; i < count; i++) {
        const w = i === count - 1 ? wa.widthNum - colW * i : colW;
        move(targets[i], wa.topNum, wa.leftNum + i * colW, w, wa.heightNum);
      }
      return;
    }
    if (preset === 'grid-2x2') {
      const snaps: WindowSnapMode[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
      targets.slice(0, 4).forEach((w: any, i: number) => wm.applySnap(w.id, snaps[i]));
    }
  }

  public removeAppFromPresets(appId: string) {
    if (!appId) return;
    let changed = false;
    const nextPresets = this.presets
      .map((preset) => {
        const filtered = (preset.windows || []).filter((w) => w.appId !== appId);
        if (filtered.length !== (preset.windows || []).length) {
          changed = true;
          return { ...preset, windows: filtered };
        }
        return preset;
      })
      .filter((preset) => preset.windows.length > 0);
    if (changed) {
      this.presets = nextPresets;
      this.persist();
    }
  }
}

export const workspaceLayouts = new WorkspaceLayoutsManager();
