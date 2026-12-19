import { doc, getDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import { CLOUD_PREFS_EVENT, userCloudSync, type CloudPreferencesPayload } from './userCloudSync.ts';
import { isSafeImageUrl, safeGetItem, safeSetItem } from './utils.ts';
import { getVmSandboxOs, isVmSandboxMode, readHostLauncherMode, type OsLauncherMode } from './vmSandbox.ts';
import { appChangeTracker } from './appChangeTracker.ts';

export const DEFAULT_MASHOS_WALLPAPER = "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=80&w=2560&auto=format&fit=crop";
const WIN11_OS_WALLPAPER = "/assets/aistudio/image_dc6b9faf.png";
const MACOS_OS_WALLPAPER = "/assets/aistudio/enhanced_b4934eff-8825-43a3-98f6-fbc0399a2f9e-image_2026-12-09_175508090_f4e13aec.png";
const PRESERVED_WALLPAPER_KEY = 'mashos_preserved_wallpaper';
export const DEFAULT_ACCENT_COLOR = '#3b82f6';
export const DEFAULT_BLUR_INTENSITY = 24;
export const DEFAULT_GLASS_OPACITY = 0.78;

const THEME_DARK_BASE_RGB: Record<string, [number, number, number]> = {
  dark: [20, 22, 30],
  light: [240, 243, 250],
  matrix: [5, 20, 10],
  cyber: [20, 10, 35],
  ocean: [10, 25, 45],
  amoled: [0, 0, 0]
};

const THEME_BORDER_COLOR: Record<string, string> = {
  dark: 'rgba(255, 255, 255, 0.14)',
  light: 'rgba(15, 23, 42, 0.12)',
  matrix: 'rgba(34, 197, 94, 0.30)',
  cyber: 'rgba(236, 72, 153, 0.30)',
  ocean: 'rgba(14, 165, 233, 0.30)',
  amoled: 'rgba(255, 255, 255, 0.16)'
};

function hexToRgbTuple(hex: string): [number, number, number] {
  const normalized = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : DEFAULT_ACCENT_COLOR;
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  return [r, g, b];
}

export class SettingsManager {
  public theme: string = 'dark';
  public accentColor: string = DEFAULT_ACCENT_COLOR;
  public blurIntensity: number = DEFAULT_BLUR_INTENSITY;
  public glassOpacity: number = DEFAULT_GLASS_OPACITY;
  public iconSize: 'small' | 'medium' | 'large' = 'medium';
  public wallpaper: string = DEFAULT_MASHOS_WALLPAPER;
  public windowBehavior: 'native' = 'native';
  public nativeGesturesEnabled: boolean = true;
  public windowControlStyle: 'macos' | 'windows11' = 'macos';
  private userListenerBound = false;
  private loadedForUid: string | null = null;
  private hasSessionOverride = false;

  constructor() {
    this.load();
    this.bindUserListener();
  }

  private getActiveOsMode(): OsLauncherMode {
    if (isVmSandboxMode()) return getVmSandboxOs();
    return readHostLauncherMode() || 'default';
  }

  public getDefaultWallpaperForMode(mode: OsLauncherMode): string {
    if (mode === 'win11') return WIN11_OS_WALLPAPER;
    if (mode === 'macos') return MACOS_OS_WALLPAPER;
    return DEFAULT_MASHOS_WALLPAPER;
  }

  public getPreservedMashosWallpaper(): string {
    const prefs = userCloudSync.getPreferences();
    const cloudPref = prefs.preservedMashosWallpaper;
    if (typeof cloudPref === 'string' && isSafeImageUrl(cloudPref) && cloudPref !== WIN11_OS_WALLPAPER && cloudPref !== MACOS_OS_WALLPAPER) {
      return cloudPref;
    }
    const cloudActive = prefs.wallpaper;
    if (typeof cloudActive === 'string' && isSafeImageUrl(cloudActive) && cloudActive !== WIN11_OS_WALLPAPER && cloudActive !== MACOS_OS_WALLPAPER) {
      return cloudActive;
    }
    const localSaved = safeGetItem(PRESERVED_WALLPAPER_KEY);
    if (localSaved && isSafeImageUrl(localSaved) && localSaved !== WIN11_OS_WALLPAPER && localSaved !== MACOS_OS_WALLPAPER) {
      return localSaved;
    }
    return DEFAULT_MASHOS_WALLPAPER;
  }

  public savePreservedMashosWallpaper(url: string) {
    if (isVmSandboxMode() || !isSafeImageUrl(url)) return;
    if (url === WIN11_OS_WALLPAPER || url === MACOS_OS_WALLPAPER) return;
    if (appChangeTracker.getActiveApp()) {
      appChangeTracker.recordPrefMutation('preservedMashosWallpaper', this.getPreservedMashosWallpaper());
    } else {
      appChangeTracker.clearPrefKeyAcrossApps('preservedMashosWallpaper');
    }
    safeSetItem(PRESERVED_WALLPAPER_KEY, url);
    userCloudSync.updatePreferences({ preservedMashosWallpaper: url }, true);
  }

  private bindUserListener() {
    if (isVmSandboxMode() || this.userListenerBound || typeof window === 'undefined') return;
    this.userListenerBound = true;

    window.addEventListener('mashos_user_changed', () => {
      const uid = auth?.currentUser?.uid || null;
      const activeMode = this.getActiveOsMode();
      if (!uid) {
        this.loadedForUid = null;
        this.hasSessionOverride = false;
        this.applyTheme('dark', false);
        this.applyAccentColor(DEFAULT_ACCENT_COLOR, false);
        this.applyBlurIntensity(DEFAULT_BLUR_INTENSITY, false);
        this.applyGlassOpacity(DEFAULT_GLASS_OPACITY, false);
        this.applyIconSize('medium', false);
        this.applyNativeGestures(true, false);
        this.applyWindowControlStyle('macos', false);
        this.applyWallpaper(this.getDefaultWallpaperForMode(activeMode), { syncCloud: false, markOverride: false, updatePreservedMashos: false });
        return;
      }
      if (this.loadedForUid !== uid) {
        this.hasSessionOverride = false;
      }
      void this.loadCloudPreferences();
    });

    window.addEventListener(CLOUD_PREFS_EVENT, (ev: Event) => {
      const prefs = (ev as CustomEvent)?.detail?.prefs as CloudPreferencesPayload | undefined;
      if (prefs) {
        this.applyPreferencesPayload(prefs);
      }
    });
  }

  public load() {
    const activeMode = this.getActiveOsMode();
    if (isVmSandboxMode()) {
      this.theme = 'dark';
      this.accentColor = DEFAULT_ACCENT_COLOR;
      this.blurIntensity = DEFAULT_BLUR_INTENSITY;
      this.glassOpacity = DEFAULT_GLASS_OPACITY;
      this.iconSize = 'medium';
      this.nativeGesturesEnabled = true;
      this.windowControlStyle = activeMode === 'win11' ? 'windows11' : 'macos';
      this.applyTheme('dark', false);
      this.applyAccentColor(DEFAULT_ACCENT_COLOR, false);
      this.applyBlurIntensity(DEFAULT_BLUR_INTENSITY, false);
      this.applyGlassOpacity(DEFAULT_GLASS_OPACITY, false);
      this.applyIconSize('medium', false);
      this.applyWallpaper(this.getDefaultWallpaperForMode(activeMode), { syncCloud: false, markOverride: false, updatePreservedMashos: false });
      this.applyWindowBehavior('native');
      this.applyNativeGestures(true, false);
      this.applyWindowControlStyle(this.windowControlStyle, false);
      return;
    }

    const initial = userCloudSync.getPreferences();
    this.theme = initial.theme || 'dark';
    this.accentColor = /^#[0-9a-fA-F]{6}$/.test(String(initial.accentColor || '')) ? String(initial.accentColor) : DEFAULT_ACCENT_COLOR;
    this.blurIntensity = Number.isFinite(Number(initial.blurIntensity)) ? Number(initial.blurIntensity) : DEFAULT_BLUR_INTENSITY;
    this.glassOpacity = Number.isFinite(Number(initial.glassOpacity)) ? Number(initial.glassOpacity) : DEFAULT_GLASS_OPACITY;
    this.iconSize = (['small', 'medium', 'large'].includes(String(initial.iconSize)) ? initial.iconSize : 'medium') as 'small' | 'medium' | 'large';
    this.nativeGesturesEnabled = initial.nativeGesturesEnabled !== false;
    this.windowControlStyle = initial.windowControlStyle === 'windows11' ? 'windows11' : 'macos';

    this.applyTheme(this.theme, false);
    this.applyAccentColor(this.accentColor, false);
    this.applyBlurIntensity(this.blurIntensity, false);
    this.applyGlassOpacity(this.glassOpacity, false);
    this.applyIconSize(this.iconSize, false);
    const initialWallpaper = activeMode === 'default'
      ? this.getPreservedMashosWallpaper()
      : this.getDefaultWallpaperForMode(activeMode);
    this.applyWallpaper(initialWallpaper, { syncCloud: false, markOverride: false, updatePreservedMashos: false });
    this.applyWindowBehavior('native');
    this.applyNativeGestures(this.nativeGesturesEnabled, false);
    this.applyWindowControlStyle(this.windowControlStyle, false);

    if (auth?.currentUser?.uid) {
      void this.loadCloudPreferences();
    }
  }

  private applyPreferencesPayload(data: CloudPreferencesPayload) {
    if (isVmSandboxMode()) return;
    if (!userCloudSync.hasPendingPrefsKey('theme') && typeof data.theme === 'string' && data.theme) {
      this.applyTheme(data.theme, false);
    }
    if (!userCloudSync.hasPendingPrefsKey('accentColor') && typeof data.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(data.accentColor)) {
      this.applyAccentColor(data.accentColor, false);
    }
    if (!userCloudSync.hasPendingPrefsKey('blurIntensity') && typeof data.blurIntensity === 'number' && Number.isFinite(data.blurIntensity)) {
      this.applyBlurIntensity(data.blurIntensity, false);
    }
    if (!userCloudSync.hasPendingPrefsKey('glassOpacity') && typeof data.glassOpacity === 'number' && Number.isFinite(data.glassOpacity)) {
      this.applyGlassOpacity(data.glassOpacity, false);
    }
    if (!userCloudSync.hasPendingPrefsKey('iconSize') && typeof data.iconSize === 'string' && ['small', 'medium', 'large'].includes(data.iconSize)) {
      this.applyIconSize(data.iconSize as 'small' | 'medium' | 'large', false);
    }
    if (!userCloudSync.hasPendingPrefsKey('nativeGesturesEnabled') && typeof data.nativeGesturesEnabled === 'boolean') {
      this.applyNativeGestures(data.nativeGesturesEnabled, false);
    }
    if (!userCloudSync.hasPendingPrefsKey('windowControlStyle') && typeof data.windowControlStyle === 'string' && (data.windowControlStyle === 'macos' || data.windowControlStyle === 'windows11')) {
      this.applyWindowControlStyle(data.windowControlStyle, false);
    }

    const wallpaperPending = userCloudSync.hasPendingPrefsKey('wallpaper');
    const preservedPending = userCloudSync.hasPendingPrefsKey('preservedMashosWallpaper');
    const preservedCandidate = (!preservedPending && typeof data.preservedMashosWallpaper === 'string' && isSafeImageUrl(data.preservedMashosWallpaper))
      ? data.preservedMashosWallpaper
      : (!wallpaperPending && typeof data.wallpaper === 'string' && isSafeImageUrl(data.wallpaper) && data.wallpaper !== WIN11_OS_WALLPAPER && data.wallpaper !== MACOS_OS_WALLPAPER
        ? data.wallpaper
        : '');
    if (preservedCandidate) {
      safeSetItem(PRESERVED_WALLPAPER_KEY, preservedCandidate);
    }

    const activeMode = this.getActiveOsMode();
    if (!this.hasSessionOverride && !wallpaperPending && !preservedPending) {
      if (activeMode === 'default') {
        const target = preservedCandidate || (typeof data.wallpaper === 'string' && isSafeImageUrl(data.wallpaper) ? data.wallpaper : '');
        if (target) {
          this.applyWallpaper(target, { syncCloud: false, markOverride: false, updatePreservedMashos: false });
        }
      } else {
        this.applyWallpaper(this.getDefaultWallpaperForMode(activeMode), { syncCloud: false, markOverride: false, updatePreservedMashos: false });
      }
    }
  }

  public async loadCloudPreferences(): Promise<void> {
    if (isVmSandboxMode()) return;
    const uid = auth?.currentUser?.uid;
    if (!db || !uid) return;
    const requestedUid = uid;
    this.loadedForUid = requestedUid;

    let foundWallpaper = '';
    let foundPreservedWallpaper = '';
    const settingsPath = `users/${requestedUid}/settings/preferences`;
    try {
      const prefSnap = await getDoc(doc(db, 'users', requestedUid, 'settings', 'preferences'));
      if (prefSnap.exists()) {
        const data = prefSnap.data() as CloudPreferencesPayload;
        if (auth?.currentUser?.uid !== requestedUid) return;
        this.applyPreferencesPayload(data);
        if (typeof data.preservedMashosWallpaper === 'string' && isSafeImageUrl(data.preservedMashosWallpaper)) {
          foundPreservedWallpaper = data.preservedMashosWallpaper;
        }
        if (typeof data.wallpaper === 'string' && isSafeImageUrl(data.wallpaper)) {
          foundWallpaper = data.wallpaper;
        }
      }
    } catch (err: any) {
      if (String(err?.message || '').toLowerCase().includes('permission')) {
        try {
          handleFirestoreError(err, OperationType.GET, settingsPath);
        } catch { /* logged for diagnostics */ }
      }
    }

    if (!foundWallpaper && !foundPreservedWallpaper) {
      const profilePath = `users/${requestedUid}/profile/info`;
      try {
        const profSnap = await getDoc(doc(db, 'users', requestedUid, 'profile', 'info'));
        if (profSnap.exists()) {
          const wp = profSnap.data()?.wallpaper;
          if (typeof wp === 'string' && isSafeImageUrl(wp)) {
            foundWallpaper = wp;
          }
        }
      } catch (err: any) {
        if (String(err?.message || '').toLowerCase().includes('permission')) {
          try {
            handleFirestoreError(err, OperationType.GET, profilePath);
          } catch { /* logged for diagnostics */ }
        }
      }
    }

    if (auth?.currentUser?.uid !== requestedUid) return;

    const wallpaperPending = userCloudSync.hasPendingPrefsKey('wallpaper');
    const preservedPending = userCloudSync.hasPendingPrefsKey('preservedMashosWallpaper');
    if (this.hasSessionOverride || wallpaperPending || preservedPending) return;

    const preserved = foundPreservedWallpaper || (
      foundWallpaper && foundWallpaper !== WIN11_OS_WALLPAPER && foundWallpaper !== MACOS_OS_WALLPAPER ? foundWallpaper : ''
    );
    if (preserved) {
      safeSetItem(PRESERVED_WALLPAPER_KEY, preserved);
    }

    const activeMode = this.getActiveOsMode();
    if (activeMode === 'default') {
      const target = preserved || foundWallpaper;
      if (target) {
        this.applyWallpaper(target, { syncCloud: false, markOverride: false, updatePreservedMashos: false });
      }
    } else {
      this.applyWallpaper(this.getDefaultWallpaperForMode(activeMode), { syncCloud: false, markOverride: false, updatePreservedMashos: false });
    }
  }

  public async loadCloudWallpaper(): Promise<void> {
    return this.loadCloudPreferences();
  }

  private saveWallpaperToCloud(url: string, updatePreservedMashos = true): void {
    if (isVmSandboxMode()) return;
    const shouldPreserve = updatePreservedMashos && this.getActiveOsMode() === 'default' && url !== WIN11_OS_WALLPAPER && url !== MACOS_OS_WALLPAPER;
    userCloudSync.updatePreferences({
      wallpaper: url,
      ...(shouldPreserve ? { preservedMashosWallpaper: url } : {})
    }, true);
  }

  public syncCssThemeTokens() {
    if (typeof document === 'undefined') return;
    const root = document.documentElement.style;
    const [r, g, b] = hexToRgbTuple(this.accentColor);
    const clampedBlur = Math.max(0, Math.min(36, Math.round(this.blurIntensity)));
    const clampedOpacity = Math.max(0.35, Math.min(0.98, Number(this.glassOpacity)));
    const darkRgb = THEME_DARK_BASE_RGB[this.theme] || THEME_DARK_BASE_RGB.dark;
    const borderDark = THEME_BORDER_COLOR[this.theme] || THEME_BORDER_COLOR.dark;
    const windowOpacity = this.theme === 'light'
      ? Math.max(0.45, Math.min(0.98, clampedOpacity + 0.04))
      : clampedOpacity;

    root.setProperty('--accent-color', this.accentColor);
    root.setProperty('--mash-accent', this.accentColor);
    root.setProperty('--mash-accent-rgb', `${r}, ${g}, ${b}`);
    root.setProperty('--mash-accent-soft', `rgba(${r}, ${g}, ${b}, 0.16)`);
    root.setProperty('--mash-blur', `${clampedBlur}px`);
    root.setProperty('--lg-blur', `blur(${clampedBlur}px) saturate(185%)`);
    root.setProperty('--mash-glass-opacity', clampedOpacity.toFixed(2));
    root.setProperty('--bg-glass-light', `rgba(255, 255, 255, ${clampedOpacity.toFixed(2)})`);
    root.setProperty('--bg-glass-dark', `rgba(${darkRgb[0]}, ${darkRgb[1]}, ${darkRgb[2]}, ${clampedOpacity.toFixed(2)})`);
    root.setProperty('--border-glass-dark', borderDark);
    root.setProperty(
      '--mash-window-bg',
      this.theme === 'light'
        ? `rgba(248, 250, 255, ${windowOpacity.toFixed(2)})`
        : `rgba(${darkRgb[0]}, ${darkRgb[1]}, ${darkRgb[2]}, ${windowOpacity.toFixed(2)})`
    );
  }

  public getUserWallpaper(): string {
    return isSafeImageUrl(this.wallpaper) ? this.wallpaper : DEFAULT_MASHOS_WALLPAPER;
  }

  public applyWindowBehavior(_behavior: 'native' = 'native') {
    this.windowBehavior = 'native';
  }

  public applyNativeGestures(enabled: boolean, syncCloud = true) {
    this.nativeGesturesEnabled = !!enabled;
    if (syncCloud) {
      userCloudSync.updatePreferences({ nativeGesturesEnabled: this.nativeGesturesEnabled }, true);
    }
  }

  public applyWindowControlStyle(style: 'macos' | 'windows11', syncCloud = true) {
    if (syncCloud) {
      if (appChangeTracker.getActiveApp()) {
        appChangeTracker.recordPrefMutation('windowControlStyle', this.windowControlStyle);
      } else {
        appChangeTracker.clearPrefKeyAcrossApps('windowControlStyle');
      }
    }
    this.windowControlStyle = style;
    if (syncCloud) {
      userCloudSync.updatePreferences({ windowControlStyle: style }, true);
    }
    (window as any).MashCore?.wm?.refreshAllWindowControls?.();
  }

  public applyTheme(themeName: string, syncCloud = true) {
    const allowed = ['dark', 'light', 'matrix', 'cyber', 'ocean', 'amoled'];
    const cleanTheme = allowed.includes(themeName) ? themeName : 'dark';
    if (syncCloud) {
      if (appChangeTracker.getActiveApp()) {
        appChangeTracker.recordPrefMutation('theme', this.theme);
      } else {
        appChangeTracker.clearPrefKeyAcrossApps('theme');
      }
    }
    this.theme = cleanTheme;

    document.body.classList.remove('theme-dark', 'theme-light', 'theme-matrix', 'theme-cyber', 'theme-ocean', 'theme-amoled');
    document.body.classList.add(`theme-${cleanTheme}`);
    document.body.classList.remove('icon-small', 'icon-medium', 'icon-large');
    document.body.classList.add(`icon-${this.iconSize}`);

    this.syncCssThemeTokens();
    if (syncCloud) {
      userCloudSync.updatePreferences({ theme: cleanTheme }, true);
    }
    window.dispatchEvent(new CustomEvent('mashos_theme_builder_changed'));
  }

  public applyAccentColor(hexColor: string, syncCloud = true) {
    const cleanHex = /^#[0-9a-fA-F]{6}$/.test(hexColor.trim()) ? hexColor.trim().toLowerCase() : DEFAULT_ACCENT_COLOR;
    if (syncCloud) {
      if (appChangeTracker.getActiveApp()) {
        appChangeTracker.recordPrefMutation('accentColor', this.accentColor);
      } else {
        appChangeTracker.clearPrefKeyAcrossApps('accentColor');
      }
    }
    this.accentColor = cleanHex;
    this.syncCssThemeTokens();
    if (syncCloud) {
      userCloudSync.updatePreferences({ accentColor: cleanHex }, true);
    }
    window.dispatchEvent(new CustomEvent('mashos_theme_builder_changed'));
  }

  public applyBlurIntensity(px: number, syncCloud = true) {
    const clamped = Math.max(0, Math.min(36, Math.round(Number(px) || 0)));
    if (syncCloud) {
      if (appChangeTracker.getActiveApp()) {
        appChangeTracker.recordPrefMutation('blurIntensity', this.blurIntensity);
      } else {
        appChangeTracker.clearPrefKeyAcrossApps('blurIntensity');
      }
    }
    this.blurIntensity = clamped;
    this.syncCssThemeTokens();
    if (syncCloud) {
      userCloudSync.updatePreferences({ blurIntensity: clamped }, true);
    }
    window.dispatchEvent(new CustomEvent('mashos_theme_builder_changed'));
  }

  public applyGlassOpacity(opacityOrPct: number, syncCloud = true) {
    const normalized = opacityOrPct > 1 ? opacityOrPct / 100 : opacityOrPct;
    const clamped = Math.max(0.35, Math.min(0.98, Number(normalized.toFixed(2))));
    if (syncCloud) {
      if (appChangeTracker.getActiveApp()) {
        appChangeTracker.recordPrefMutation('glassOpacity', this.glassOpacity);
      } else {
        appChangeTracker.clearPrefKeyAcrossApps('glassOpacity');
      }
    }
    this.glassOpacity = clamped;
    this.syncCssThemeTokens();
    if (syncCloud) {
      userCloudSync.updatePreferences({ glassOpacity: clamped }, true);
    }
    window.dispatchEvent(new CustomEvent('mashos_theme_builder_changed'));
  }

  public resetThemeBuilder(syncCloud = true) {
    this.accentColor = DEFAULT_ACCENT_COLOR;
    this.blurIntensity = DEFAULT_BLUR_INTENSITY;
    this.glassOpacity = DEFAULT_GLASS_OPACITY;
    this.syncCssThemeTokens();
    if (syncCloud && !isVmSandboxMode()) {
      userCloudSync.updatePreferences({
        accentColor: this.accentColor,
        blurIntensity: this.blurIntensity,
        glassOpacity: this.glassOpacity
      }, true);
    }
    window.dispatchEvent(new CustomEvent('mashos_theme_builder_changed'));
  }

  public applyIconSize(size: 'small' | 'medium' | 'large', syncCloud = true) {
    if (syncCloud) {
      if (appChangeTracker.getActiveApp()) {
        appChangeTracker.recordPrefMutation('iconSize', this.iconSize);
      } else {
        appChangeTracker.clearPrefKeyAcrossApps('iconSize');
      }
    }
    this.iconSize = size;
    document.body.classList.remove('icon-small', 'icon-medium', 'icon-large');
    document.body.classList.add(`icon-${size}`);
    if (syncCloud) {
      userCloudSync.updatePreferences({ iconSize: size }, true);
    }
  }

  public applyWallpaper(
    url: string,
    options?: {
      scope?: 'default' | 'win11' | 'macos' | 'active';
      syncCloud?: boolean;
      markOverride?: boolean;
      updatePreservedMashos?: boolean;
    }
  ) {
    if (!isSafeImageUrl(url)) return;
    if (options?.syncCloud !== false) {
      if (appChangeTracker.getActiveApp()) {
        appChangeTracker.recordPrefMutation('wallpaper', this.wallpaper);
      } else {
        appChangeTracker.clearPrefKeyAcrossApps('wallpaper');
      }
    }
    this.wallpaper = url;
    if (options?.markOverride !== false) {
      this.hasSessionOverride = true;
    }

    const shouldPreserve = options?.updatePreservedMashos !== false
      && !isVmSandboxMode()
      && (options?.scope === 'default' || this.getActiveOsMode() === 'default')
      && url !== WIN11_OS_WALLPAPER
      && url !== MACOS_OS_WALLPAPER;

    if (shouldPreserve) {
      if (appChangeTracker.getActiveApp()) {
        appChangeTracker.recordPrefMutation('preservedMashosWallpaper', this.getPreservedMashosWallpaper());
      }
      safeSetItem(PRESERVED_WALLPAPER_KEY, url);
    }

    const body = document.getElementById('mash-body');
    if (body) {
      const safeCssUrl = url.replace(/['"\\()]/g, '\\$&');
      body.style.backgroundImage = `url('${safeCssUrl}')`;
    }

    if (options?.syncCloud !== false && !isVmSandboxMode()) {
      void this.saveWallpaperToCloud(url, options?.updatePreservedMashos !== false);
    }

    (window as any).LockScreenMgr?.syncWallpaper(url);
  }
}

export const settings = new SettingsManager();
