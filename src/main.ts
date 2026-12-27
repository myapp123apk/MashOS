/**
 * MashOS v1.8.0 Main Entrypoint
 */
import './index.css';
import { mashCore, mashUI } from './core/mashcore.ts';
import { filesystem } from './core/filesystem.ts';
import { settings } from './core/settings.ts';
import { openFileInApp } from './core/fileAssociations.ts';

import { soundSystem } from './core/soundSystem.ts';
import { processManager } from './core/processManager.ts';
import { shellEngine } from './core/shellEngine.ts';
import { desktopManager } from './core/desktopManager.ts';
import { lockScreenManager } from './core/lockScreen.ts';
import { desktopWidgetManager } from './core/widgetManager.ts';
import { weatherService } from './core/weatherService.ts';
import { shortcutManager } from './core/shortcutManager.ts';
import { gestureManager } from './core/gestureManager.ts';
import { chatEngine } from './core/chatEngine.ts';
import { backgroundRuntime } from './core/backgroundRuntime.ts';
import { automateEngine } from './core/automateEngine.ts';
import { wirelessService } from './core/wirelessService.ts';
import { atlasVoice } from './core/atlasVoice.ts';
import { clipboardManager } from './core/clipboardManager.ts';
import { macroManager } from './core/macroManager.ts';
import { workspaceLayouts } from './core/workspaceLayouts.ts';
import { versionHistory } from './core/versionHistory.ts';
import { collabManager } from './core/collabManager.ts';
import { quickControls } from './core/quickControls.ts';
import { marketService } from './core/marketService.ts';
import { mailService } from './core/mail/mailService.ts';
import { isVmSandboxMode } from './core/vmSandbox.ts';
import { toast } from './core/toast.ts';

// Attach to window for backwards compatibility with HTML inline handlers
(window as any).MarketSvc = marketService;
(window as any).AtlasVoice = atlasVoice;
(window as any).MashCore = mashCore;
(window as any).MashUI = mashUI;
(window as any).MashToast = toast;
(window as any).filesystem = filesystem;
(window as any).soundSystem = soundSystem;
(window as any).processManager = processManager;
(window as any).shellEngine = shellEngine;
(window as any).DesktopMgr = desktopManager;
(window as any).LockScreenMgr = lockScreenManager;
(window as any).DesktopWidgetMgr = desktopWidgetManager;
(window as any).WeatherService = weatherService;
(window as any).ShortcutMgr = shortcutManager;
(window as any).MashGestureMgr = gestureManager;
(window as any).MashChatEngine = chatEngine;
(window as any).MashChatCtrl = chatEngine.getController();
(window as any).MashWireless = wirelessService;
(window as any).ClipboardMgr = clipboardManager;
(window as any).MacroMgr = macroManager;
(window as any).WorkspaceLayouts = workspaceLayouts;
(window as any).VersionHistory = versionHistory;
(window as any).CollabMgr = collabManager;
(window as any).QuickControls = quickControls;
(window as any).MashSettings = {
  apply(size: 'small' | 'medium' | 'large') {
    settings.applyIconSize(size);
  },
  set(size: 'small' | 'medium' | 'large') {
    settings.applyIconSize(size);
  },
  load() {
    settings.load();
  }
};

(window as any).setMashIconSize = (size: 'small' | 'medium' | 'large') => {
  (window as any).MashSettings.set(size);
};

// Global open helper
(window as any).openFileInMashOS = openFileInApp;

// Auto-boot once DOM is ready
function bootMashOS() {
  // Apply saved theme and icon scale
  settings.load();

  // Initialize Market install state before UI & Atlas Voice so uninstalled apps/voice stay hidden
  marketService.init();

  // Initialize UI & background components
  mashUI.init();
  gestureManager.init();
  lockScreenManager.init();
  backgroundRuntime.init();
  automateEngine.init();
  wirelessService.init();
  atlasVoice.init();
  workspaceLayouts.init();
  clipboardManager.init();
  macroManager.init();
  quickControls.init();
  mailService.init();
  window.addEventListener('mashos_user_changed', () => {
    void collabManager.checkUrlShareParam();
  });
  setTimeout(() => { void collabManager.checkUrlShareParam(); }, 1800);

  // Boot immediately inside VirtualOS VM sandbox frame without 5-second splash delay
  const startupScreen = document.getElementById('startup-screen');
  if (isVmSandboxMode()) {
    startupScreen?.classList.add('hidden');
    document.getElementById('lock-screen')?.classList.add('hidden');
    document.getElementById('auth-screen')?.classList.add('hidden');
    document.getElementById('os-container')?.classList.remove('hidden');
    return;
  }

  // 5-second Starting Splash Screen with DNA animation
  if (startupScreen) {
    setTimeout(() => {
      startupScreen.style.transition = 'opacity 0.6s ease-out, transform 0.6s ease-out';
      startupScreen.style.opacity = '0';
      startupScreen.style.transform = 'scale(1.04)';
      setTimeout(() => {
        startupScreen.classList.add('hidden');
      }, 600);
    }, 5000);
  }
}

// Tier-1 Google Maps Platform quota & auth failure detection
function installGoogleMapsQuotaListener() {
  if (typeof window === 'undefined' || (window as any).__gmpQuotaListenerInstalled) return;
  (window as any).__gmpQuotaListenerInstalled = true;

  let bannerShown = false;
  let bannerDismissed = false;

  const showQuotaBanner = () => {
    if (bannerShown || bannerDismissed || !document.body) return;
    bannerShown = true;
    const banner = document.createElement('div');
    banner.id = 'gmp-quota-banner';
    banner.setAttribute('role', 'alert');
    banner.className = 'fixed top-0 left-0 right-0 z-[9999] bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2 text-xs md:text-sm text-center shadow-sm flex items-center justify-center gap-3';
    banner.innerHTML = `
      <span>
        Google Maps Platform quota reached. If you are the app owner, visit
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          class="underline font-semibold text-amber-950 hover:text-amber-800"
        >maps developer site</a>
        for instructions to update your account.
      </span>
      <button type="button" id="gmp-quota-banner-dismiss" aria-label="Dismiss notice"
        class="px-2 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 font-semibold text-[11px] cursor-pointer shrink-0">
        Dismiss
      </button>
    `;
    document.body.appendChild(banner);
    banner.querySelector('#gmp-quota-banner-dismiss')?.addEventListener('click', () => {
      bannerDismissed = true;
      banner.remove();
    });
  };

  window.addEventListener('gmp-quota-exceeded', showQuotaBanner);

  const prevAuthFailure = (window as any).gm_authFailure;
  (window as any).gm_authFailure = () => {
    if (typeof prevAuthFailure === 'function') {
      try { prevAuthFailure(); } catch { /* ignore */ }
    }
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };

  const origError = console.error;
  console.error = (...args: unknown[]) => {
    origError.apply(console, args);
    const msg = args.map((a) => String(a)).join(' ');
    if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  };
}

installGoogleMapsQuotaListener();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootMashOS);
} else {
  bootMashOS();
}
