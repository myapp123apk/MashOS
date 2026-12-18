// MashOS Native Gesture Manager
// Implements standard native multi-touch and trackpad OS gestures:
// - 3-finger horizontal swipe: Switch virtual desktops (Workspaces 1-4)
// - 3-finger swipe down: Show Desktop (minimize workspace windows)
// - 3-finger swipe up: Restore minimized windows or open Task View / Mission Control
// - Desktop trackpad horizontal swipe: Switch virtual desktops without interfering with app scrolling

import { settings } from './settings.ts';
import { windowManager } from './windowManager.ts';
import { isScreenLockedOrLogin } from './auth.ts';

class NativeGestureManager {
  private initialized = false;

  // 3-finger touch tracking
  private threeFingerActive = false;
  private threeFingerHandled = false;
  private startAvgX = 0;
  private startAvgY = 0;
  private lastAvgX = 0;
  private lastAvgY = 0;

  // Desktop horizontal trackpad swipe tracking
  private wheelAccumX = 0;
  private wheelResetTimer: ReturnType<typeof setTimeout> | null = null;
  private lastWheelSwitchAt = 0;
  private hudHideTimer: ReturnType<typeof setTimeout> | null = null;

  public init() {
    if (this.initialized) return;
    this.initialized = true;

    this.bindTouchGestures();
    this.bindDesktopTrackpadGestures();
  }

  private isGestureBlockedByUI(): boolean {
    if (!settings.nativeGesturesEnabled) return true;
    if (isScreenLockedOrLogin()) return true;
    return false;
  }

  private getTouchAverage(touches: TouchList): { x: number; y: number } {
    let x = 0;
    let y = 0;
    const count = touches.length;
    for (let i = 0; i < count; i++) {
      x += touches[i].clientX;
      y += touches[i].clientY;
    }
    return { x: x / count, y: y / count };
  }

  private bindTouchGestures() {
    window.addEventListener(
      'touchstart',
      (e: TouchEvent) => {
        if (this.isGestureBlockedByUI()) return;
        if (e.touches.length === 3) {
          const avg = this.getTouchAverage(e.touches);
          this.threeFingerActive = true;
          this.threeFingerHandled = false;
          this.startAvgX = avg.x;
          this.startAvgY = avg.y;
          this.lastAvgX = avg.x;
          this.lastAvgY = avg.y;
        } else if (e.touches.length !== 3) {
          this.threeFingerActive = false;
        }
      },
      { passive: true }
    );

    window.addEventListener(
      'touchmove',
      (e: TouchEvent) => {
        if (!this.threeFingerActive || this.threeFingerHandled) return;
        if (e.touches.length !== 3) {
          this.threeFingerActive = false;
          return;
        }
        const avg = this.getTouchAverage(e.touches);
        this.lastAvgX = avg.x;
        this.lastAvgY = avg.y;

        const dx = this.lastAvgX - this.startAvgX;
        const dy = this.lastAvgY - this.startAvgY;

        if (Math.abs(dx) > Math.abs(dy) * 1.3 && Math.abs(dx) >= 72) {
          this.threeFingerHandled = true;
          this.stepWorkspace(dx < 0 ? 1 : -1);
        } else if (Math.abs(dy) > Math.abs(dx) * 1.3 && Math.abs(dy) >= 68) {
          this.threeFingerHandled = true;
          if (dy > 0) {
            this.handleShowDesktopGesture();
          } else {
            this.handleSwipeUpGesture();
          }
        }
      },
      { passive: true }
    );

    const endTouch = () => {
      this.threeFingerActive = false;
      this.threeFingerHandled = false;
    };
    window.addEventListener('touchend', endTouch, { passive: true });
    window.addEventListener('touchcancel', endTouch, { passive: true });
  }

  private bindDesktopTrackpadGestures() {
    window.addEventListener(
      'wheel',
      (e: WheelEvent) => {
        if (this.isGestureBlockedByUI()) return;
        if (e.ctrlKey || e.metaKey) return; // Never intercept native browser pinch/zoom

        const target = e.target as HTMLElement | null;
        if (!target) return;

        // Only handle trackpad horizontal swipe on bare desktop / overview backdrop
        if (
          target.closest(
            '.draggable-window, #start-menu, #win11-start-menu, #win11-widgets-board, #win11-action-center, #win11-calendar-flyout, #notification-panel, #quick-settings-panel, #macos-control-center, #macos-launchpad-overlay, #mash-shortcuts-helper-modal, #command-palette, #spotlight-overlay, header, aside'
          )
        ) {
          return;
        }

        if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.5 || Math.abs(e.deltaX) < 4) {
          return;
        }

        const now = Date.now();
        if (now - this.lastWheelSwitchAt < 480) return;

        this.wheelAccumX += e.deltaX;
        if (this.wheelResetTimer) clearTimeout(this.wheelResetTimer);
        this.wheelResetTimer = setTimeout(() => {
          this.wheelAccumX = 0;
        }, 180);

        if (Math.abs(this.wheelAccumX) >= 90) {
          const dir = this.wheelAccumX > 0 ? 1 : -1;
          this.wheelAccumX = 0;
          this.lastWheelSwitchAt = now;
          this.stepWorkspace(dir);
        }
      },
      { passive: true }
    );
  }

  public stepWorkspace(delta: 1 | -1) {
    const current = windowManager.currentWorkspace;
    const next = Math.max(1, Math.min(4, current + delta));
    if (next !== current) {
      windowManager.switchWorkspace(next);
    }
    this.showWorkspaceHud(next);
  }

  public handleShowDesktopGesture() {
    if (windowManager.isOverviewOpen()) {
      windowManager.closeOverview();
      return;
    }
    if (windowManager.hasVisibleWindowsInCurrentWorkspace()) {
      windowManager.minimizeAll();
      this.showHudMessage('Show Desktop');
    }
  }

  public handleSwipeUpGesture() {
    if (
      !windowManager.hasVisibleWindowsInCurrentWorkspace() &&
      windowManager.hasAnyWindowsInCurrentWorkspace()
    ) {
      windowManager.restoreAll();
      this.showHudMessage('Restore Windows');
      return;
    }
    windowManager.toggleOverview();
  }

  public showWorkspaceHud(activeWs: number) {
    const dots = [1, 2, 3, 4]
      .map(
        (n) =>
          `<span class="w-2 h-2 rounded-full transition ${
            n === activeWs ? 'bg-blue-400 scale-125' : 'bg-white/30'
          }"></span>`
      )
      .join('');
    this.renderHud(`Desktop ${activeWs}`, dots);
  }

  public showHudMessage(label: string) {
    this.renderHud(label, '');
  }

  private renderHud(label: string, extraHtml: string) {
    let hud = document.getElementById('mash-gesture-hud');
    if (!hud) {
      hud = document.createElement('div');
      hud.id = 'mash-gesture-hud';
      hud.className =
        'fixed top-14 left-1/2 -translate-x-1/2 z-[3500] px-4 py-2 rounded-2xl bg-slate-950/85 text-white border border-white/15 backdrop-blur-xl shadow-2xl flex items-center gap-3 text-xs font-semibold pointer-events-none transition-opacity duration-200';
      document.body.appendChild(hud);
    }
    hud.innerHTML = `<span>${label}</span>${extraHtml ? `<div class="flex items-center gap-1.5">${extraHtml}</div>` : ''}`;
    hud.classList.remove('hidden', 'opacity-0');
    hud.style.opacity = '1';

    if (this.hudHideTimer) clearTimeout(this.hudHideTimer);
    this.hudHideTimer = setTimeout(() => {
      if (hud) {
        hud.style.opacity = '0';
        setTimeout(() => hud?.classList.add('hidden'), 200);
      }
    }, 1050);
  }
}

export const gestureManager = new NativeGestureManager();
(window as any).MashGestureMgr = gestureManager;
