import { signOut } from 'firebase/auth';
import { auth } from './firebase.ts';
import { saveHostLauncherMode, readHostLauncherMode, isVmSandboxMode, type OsLauncherMode } from './vmSandbox.ts';
import { launcherTheme } from './launcherThemeManager.ts';
import { settings } from './settings.ts';
import { userCloudSync } from './userCloudSync.ts';

interface BootMenuOption {
  id: OsLauncherMode;
  label: string;
}

const BOOT_OPTIONS: BootMenuOption[] = [
  { id: 'default', label: 'MashOS' },
  { id: 'macos', label: 'MacOS Sequoia' },
  { id: 'win11', label: 'Windows 11 Pro' }
];

class BootMenuManager {
  private isRestarting = false;
  private isBootMenuOpen = false;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private selectedIndex = 0;
  private listenersAttached = false;

  public startRestartSequence() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    // Inside a VirtualOS VM sandbox frame, reload only that VM cleanly with its own sandbox params
    if (isVmSandboxMode()) {
      window.location.reload();
      return;
    }

    this.clearCountdown();
    this.isRestarting = true;
    this.isBootMenuOpen = false;

    const currentMode = launcherTheme.currentMode || readHostLauncherMode() || 'default';
    const matchIdx = BOOT_OPTIONS.findIndex((opt) => opt.id === currentMode);
    this.selectedIndex = matchIdx >= 0 ? matchIdx : 0;

    // Close transient menus and hide overlays so only #restart-screen is visible
    launcherTheme.closeAllFlyouts();
    ['start-menu', 'win11-start-menu', 'notification-panel', 'quick-settings-panel', 'command-palette', 'mash-global-context-menu', 'recovery-mode', 'shutdown-screen', 'lock-power-menu', 'lock-sleep-overlay', 'mash-sleep-overlay'].forEach((id) => {
      document.getElementById(id)?.classList.add('hidden');
    });
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const restartEl = document.getElementById('restart-screen');
    const bootMenuEl = document.getElementById('msdos-boot-menu');
    const countdownEl = document.getElementById('restart-countdown');

    if (bootMenuEl) bootMenuEl.classList.add('hidden');
    if (restartEl) {
      restartEl.classList.remove('hidden');
      restartEl.style.opacity = '1';
    }

    this.attachGlobalKeyListener();

    let remaining = 5;
    if (countdownEl) {
      countdownEl.textContent = `Rebooting in ${remaining}s — Press SPACEBAR for Boot Menu`;
    }

    this.countdownTimer = setInterval(() => {
      remaining -= 1;
      if (countdownEl && !this.isBootMenuOpen) {
        countdownEl.textContent = remaining > 0
          ? `Rebooting in ${remaining}s — Press SPACEBAR for Boot Menu`
          : 'Restarting system...';
      }
      if (remaining <= 0) {
        this.clearCountdown();
        if (!this.isBootMenuOpen) {
          void this.completeReboot();
        }
      }
    }, 1000);
  }

  public openBootMenu() {
    if (typeof document === 'undefined') return;
    this.clearCountdown();
    this.isRestarting = false;
    this.isBootMenuOpen = true;

    const restartEl = document.getElementById('restart-screen');
    const bootMenuEl = document.getElementById('msdos-boot-menu');
    if (restartEl) restartEl.classList.add('hidden');
    if (bootMenuEl) bootMenuEl.classList.remove('hidden');

    this.attachGlobalKeyListener();
    this.renderBootMenuOptions();
  }

  public moveSelection(delta: number) {
    const count = BOOT_OPTIONS.length;
    this.selectedIndex = (this.selectedIndex + delta + count) % count;
    this.renderBootMenuOptions();
  }

  public selectByIndex(index: number) {
    if (index < 0 || index >= BOOT_OPTIONS.length) return;
    this.selectedIndex = index;
    this.renderBootMenuOptions();
    void this.confirmSelection();
  }

  public async confirmSelection() {
    if (!this.isBootMenuOpen) return;
    const chosen = BOOT_OPTIONS[this.selectedIndex] || BOOT_OPTIONS[0];
    const prevMode = launcherTheme.currentMode || readHostLauncherMode() || 'default';

    if (prevMode === 'default' && chosen.id !== 'default') {
      settings.savePreservedMashosWallpaper(settings.getUserWallpaper());
    }

    saveHostLauncherMode(chosen.id);
    if (auth?.currentUser) {
      try {
        userCloudSync.updatePreferences({ launcherMode: chosen.id }, true);
        await userCloudSync.syncAllUp(true);
      } catch {
        // Ignore cloud sync timing error during reboot
      }
    }

    await this.completeReboot(chosen.id);
  }

  private async completeReboot(explicitMode?: OsLauncherMode) {
    this.clearCountdown();
    this.isRestarting = false;
    this.isBootMenuOpen = false;

    const targetMode = explicitMode || launcherTheme.currentMode || readHostLauncherMode() || 'default';
    saveHostLauncherMode(targetMode);

    const statusEl = document.getElementById('msdos-boot-status');
    if (statusEl) {
      statusEl.textContent = `Loading ${BOOT_OPTIONS.find((o) => o.id === targetMode)?.label || 'MashOS'}...`;
    }

    // Whole host OS changes go back through Login / Sign Up flow as required
    try {
      sessionStorage.removeItem('mashos_session_unlocked');
      if (auth?.currentUser) {
        await signOut(auth);
      }
    } catch {
      // Ignore signout error
    }

    window.location.reload();
  }

  private renderBootMenuOptions() {
    BOOT_OPTIONS.forEach((opt, idx) => {
      const btn = document.getElementById(`msdos-boot-opt-${opt.id}`);
      if (!btn) return;
      const isSelected = idx === this.selectedIndex;
      if (isSelected) {
        btn.className = 'w-full text-center font-mono text-base sm:text-lg tracking-wide py-1.5 px-4 bg-white text-black font-bold cursor-pointer transition-none focus:outline-none';
        btn.textContent = `▶  ${opt.label}  ◀`;
      } else {
        btn.className = 'w-full text-center font-mono text-base sm:text-lg tracking-wide py-1.5 px-4 text-gray-200 hover:bg-white/15 cursor-pointer transition-none focus:outline-none';
        btn.textContent = opt.label;
      }
    });
  }

  private clearCountdown() {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
  }

  private attachGlobalKeyListener() {
    if (this.listenersAttached || typeof window === 'undefined') return;
    this.listenersAttached = true;

    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (this.isRestarting && (e.code === 'Space' || e.key === ' ')) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        this.openBootMenu();
        return;
      }

      if (this.isBootMenuOpen) {
        if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          this.moveSelection(-1);
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          this.moveSelection(1);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          void this.confirmSelection();
        }
      }
    }, true);
  }
}

export const bootMenuManager = new BootMenuManager();
(window as any).MashBootMenu = bootMenuManager;
