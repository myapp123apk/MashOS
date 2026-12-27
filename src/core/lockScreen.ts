// MashOS Operating System Lock Screen Engine
// Features large clock, date, live weather with detected place location permissions,
// current user profile badge, direct secure password verification, Switch User,
// Account Selection, power options (Sleep, Restart, Shut Down),
// and window/session state preservation.

import { weatherService, type WeatherData } from './weatherService.ts';
import { DEFAULT_MASHOS_WALLPAPER, settings } from './settings.ts';
import { escapeHTML, isSafeImageUrl, refreshIcons } from './utils.ts';
import { renderLockClockHtml } from './lockClockFont.ts';

import { isVmSandboxMode } from './vmSandbox.ts';

export class LockScreenManager {
  private el: HTMLElement | null = null;
  private isLocked: boolean = true;
  private isDragging: boolean = false;
  private startY: number = 0;
  private currentDeltaY: number = 0;
  private clockInterval: any = null;
  private slideUnlockTimer: any = null;

  public init() {
    if (isVmSandboxMode()) {
      this.isLocked = false;
      this.el?.classList.add('hidden');
      document.getElementById('lock-screen')?.classList.add('hidden');
      return;
    }
    this.createLockScreenElement();
    this.bindEvents();
    this.startClock();
    this.initWeather();

    // Check if session was already unlocked in this browser tab session
    const isUnlocked = sessionStorage.getItem('mashos_session_unlocked') === 'true';
    if (!isUnlocked) {
      this.lock(false);
    } else {
      this.isLocked = false;
      this.el?.classList.add('hidden');
    }
  }

  private createLockScreenElement() {
    if (document.getElementById('lock-screen')) {
      this.el = document.getElementById('lock-screen');
      this.syncWallpaper();
      return;
    }

    const storedWp = settings.wallpaper || '';
    const currentWallpaper = isSafeImageUrl(storedWp) ? storedWp : DEFAULT_MASHOS_WALLPAPER;
    const safeCssWallpaper = currentWallpaper.replace(/['"\\()\n\r]/g, '');

    const lock = document.createElement('div');
    lock.id = 'lock-screen';
    lock.className = 'fixed inset-0 z-[250] text-white flex flex-col justify-between items-center p-6 select-none touch-none overflow-hidden';
    lock.style.willChange = 'transform, opacity';
    lock.style.transform = 'translateY(0)';
    lock.style.fontFamily = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", sans-serif';
    lock.style.backgroundImage = `linear-gradient(rgba(0, 0, 0, 0.28), rgba(0, 0, 0, 0.45)), url('${safeCssWallpaper}')`;
    lock.style.backgroundSize = 'cover';
    lock.style.backgroundPosition = 'center';
    lock.style.backgroundRepeat = 'no-repeat';
    lock.oncontextmenu = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      return false;
    };

    lock.innerHTML = `
      <!-- Top Status Bar: MashOS Shield, Status & Power Options -->
      <div class="w-full max-w-4xl flex items-center justify-between text-xs text-white/90 pt-2" style="font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif;">
        <div class="flex items-center space-x-2">
          <i data-lucide="shield-check" class="w-4 h-4 text-emerald-400"></i>
          <span class="font-semibold tracking-wider text-[11px] uppercase drop-shadow">MashOS Protected</span>
        </div>

        <div class="flex items-center space-x-2 bg-black/35 px-3.5 py-1 rounded-full border border-white/20 backdrop-blur-md shadow-lg">
          <i data-lucide="lock" class="w-3.5 h-3.5 text-white/95"></i>
          <span class="text-[11px] font-medium tracking-wide" id="lock-status-badge">Locked Session</span>
        </div>

        <!-- Top Right: Location & Power Options -->
        <div class="flex items-center space-x-2">
          <button onclick="window.LockScreenMgr?.triggerLocationPrompt()" title="Location Permission & Weather Status" class="p-1.5 rounded-full bg-black/30 hover:bg-black/50 border border-white/15 transition cursor-pointer">
            <i data-lucide="map-pin" class="w-4 h-4 text-sky-400"></i>
          </button>

          <!-- Power Menu Dropdown Container -->
          <div class="relative">
            <button onclick="window.LockScreenMgr?.togglePowerMenu()" title="Power Options" class="p-1.5 rounded-full bg-black/30 hover:bg-black/50 border border-white/15 transition cursor-pointer">
              <i data-lucide="power" class="w-4 h-4 text-rose-400"></i>
            </button>
            <div id="lock-power-menu" class="hidden absolute right-0 top-10 w-48 bg-slate-950/90 border border-white/20 rounded-2xl p-2 shadow-2xl backdrop-blur-3xl z-50 text-left text-xs space-y-1 ring-1 ring-white/10 animate-pop">
              <button onclick="window.LockScreenMgr?.sleepScreen()" class="w-full px-3 py-2 hover:bg-white/10 rounded-xl flex items-center space-x-2.5 text-white/90 hover:text-white transition cursor-pointer">
                <i data-lucide="moon" class="w-4 h-4 text-indigo-400"></i>
                <div class="text-left">
                  <div class="font-medium">Sleep Display</div>
                  <div class="text-[10px] text-gray-400">Turn display off</div>
                </div>
              </button>
              <button onclick="window.MashCore?.recovery?.restart()" class="w-full px-3 py-2 hover:bg-white/10 rounded-xl flex items-center space-x-2.5 text-white/90 hover:text-white transition cursor-pointer">
                <i data-lucide="rotate-cw" class="w-4 h-4 text-sky-400"></i>
                <div class="text-left">
                  <div class="font-medium">Restart MashOS</div>
                  <div class="text-[10px] text-gray-400">Restart &amp; Boot Menu</div>
                </div>
              </button>
              <button onclick="window.MashCore?.recovery?.shutdown()" class="w-full px-3 py-2 hover:bg-rose-950/50 rounded-xl flex items-center space-x-2.5 text-rose-300 hover:text-rose-200 transition cursor-pointer">
                <i data-lucide="power" class="w-4 h-4 text-rose-400"></i>
                <div class="text-left">
                  <div class="font-medium text-rose-300">Shut Down</div>
                  <div class="text-[10px] text-rose-400/80">Turn off system</div>
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Center Hero: Clock, Date, Weather & Interactive Unlock Area -->
      <div class="flex flex-col items-center text-center my-auto space-y-3 pointer-events-auto max-w-md w-full">
        <!-- Custom Poster Number Clock -->
        <div id="lock-display-time" role="timer" aria-live="polite" data-time="12:00"
             class="relative text-[clamp(3.4rem,10.5vw,6.75rem)] leading-none font-black text-white drop-shadow-2xl whitespace-nowrap max-w-none flex items-center justify-center">
          ${renderLockClockHtml('12:00')}
        </div>

        <!-- Full Formatted Date -->
        <div id="lock-display-date" class="text-sm sm:text-base font-medium text-white/90 drop-shadow-lg"
             style="font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', sans-serif; letter-spacing: -0.01em;">
          Thursday, October 15, 2026
        </div>

        <!-- Weather Pill -->
        <div id="lock-weather-container" class="pt-0.5">
          <button onclick="window.LockScreenMgr?.triggerLocationPrompt()"
            id="lock-weather-pill"
            class="group inline-flex items-center space-x-2.5 px-3.5 py-1.5 rounded-2xl bg-black/35 hover:bg-black/50 active:scale-95 border border-white/20 text-white shadow-xl backdrop-blur-xl transition-all cursor-pointer">
            <span id="lock-weather-icon" class="text-xl drop-shadow">⛅</span>
            <div class="text-left">
              <div class="flex items-center space-x-1.5 text-xs font-semibold leading-tight">
                <span id="lock-weather-temp">--°C</span>
                <span class="text-white/60">•</span>
                <span id="lock-weather-cond" class="font-normal text-white/85">Detecting Weather...</span>
              </div>
              <div class="flex items-center space-x-1 text-[10px] text-sky-200 group-hover:text-white transition leading-tight mt-0.5">
                <i data-lucide="map-pin" class="w-2.5 h-2.5"></i>
                <span id="lock-weather-city" class="truncate max-w-[150px]">Detecting Location</span>
                <span id="lock-weather-perm-hint" class="text-[9px] px-1 py-0.2 bg-white/20 rounded font-semibold text-white/90 ml-1">📍 Auto</span>
              </div>
            </div>
          </button>
        </div>

        <!-- Current User Profile Badge -->
        <div id="lock-user-badge" class="pt-2 flex flex-col items-center space-y-2 w-full">
          <div class="relative w-16 h-16 rounded-full bg-gradient-to-tr from-blue-600 via-indigo-600 to-purple-600 text-white font-bold flex items-center justify-center text-2xl shadow-xl border-2 border-white/30 ring-4 ring-blue-500/20 overflow-hidden" id="lock-user-avatar">
            🧬
          </div>
          <div>
            <div id="lock-user-name" class="text-sm sm:text-base font-bold text-white drop-shadow leading-tight">MashOS User</div>
            <div id="lock-user-id" class="text-[11px] text-blue-300 font-mono leading-tight">MO----</div>
          </div>
        </div>

        <!-- DIRECT SECURE PASSWORD VERIFICATION INPUT -->
        <form id="lock-password-form" onsubmit="event.preventDefault(); window.LockScreenMgr?.handleLockUnlock(event);" class="w-full max-w-xs space-y-2 pt-1">
          <div class="relative flex items-center">
            <input type="password" id="lock-screen-password" placeholder="Enter password to unlock" autocomplete="current-password"
              class="w-full h-10 pl-3.5 pr-10 rounded-xl bg-black/45 hover:bg-black/55 border border-white/20 focus:border-blue-400 text-white placeholder-white/50 text-xs backdrop-blur-md focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all shadow-inner" />
            <button type="submit" id="lock-screen-unlock-btn" title="Unlock Session"
              class="absolute right-1.5 w-7 h-7 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 active:scale-95 text-white rounded-lg flex items-center justify-center transition cursor-pointer shadow">
              <i data-lucide="arrow-right" class="w-4 h-4"></i>
            </button>
          </div>
          <div class="flex items-center justify-end px-0.5">
            <button type="button" onclick="window.LockScreenMgr?.handleForgotPassword()"
              class="text-[11px] text-sky-300 hover:text-sky-200 transition cursor-pointer whitespace-nowrap shrink-0 drop-shadow">
              Forgot Password?
            </button>
          </div>
          <div id="lock-password-error" class="text-[11px] text-rose-300 font-medium hidden"></div>
        </form>

        <!-- SWITCH USER & RETURN TO ACCOUNT SELECTION BUTTONS -->
        <div class="flex items-center space-x-2 pt-1">
          <button type="button" onclick="window.LockScreenMgr?.switchUser()"
            class="text-xs text-white/85 hover:text-white transition flex items-center space-x-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 cursor-pointer backdrop-blur-md active:scale-95">
            <i data-lucide="users" class="w-3.5 h-3.5 text-blue-300"></i>
            <span>Switch User</span>
          </button>
          <button type="button" onclick="window.LockScreenMgr?.returnToAccountSelection()"
            class="text-xs text-white/85 hover:text-white transition flex items-center space-x-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 cursor-pointer backdrop-blur-md active:scale-95">
            <i data-lucide="arrow-left" class="w-3.5 h-3.5 text-amber-300"></i>
            <span>Account Selection</span>
          </button>
        </div>
      </div>

      <!-- Bottom Hint: Space or Swipe Up to Unlock -->
      <div id="lock-swipe-indicator" class="flex flex-col items-center cursor-pointer select-none pb-2 text-center group"
           style="font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif;">
        <div class="animate-bounce mb-1 text-white/90 group-hover:text-white transition drop-shadow">
          <i data-lucide="chevron-up" class="w-6 h-6 stroke-[2.5]"></i>
        </div>
        <div class="text-[11px] sm:text-xs font-semibold tracking-wider text-white/90 uppercase drop-shadow flex items-center space-x-1.5">
          <span>Press</span>
          <kbd class="px-2 py-0.5 bg-black/40 text-white rounded font-mono text-[11px] border border-white/30 shadow-sm backdrop-blur-sm">Space</kbd>
          <span>or Swipe Up to Unlock</span>
        </div>
      </div>
    `;

    document.body.appendChild(lock);
    this.el = lock;

    this.updateUserBadge();

    refreshIcons(lock);
  }

  public syncWallpaper(url?: string) {
    const rawWp = url || settings.wallpaper || '';
    const wp = isSafeImageUrl(rawWp) ? rawWp : DEFAULT_MASHOS_WALLPAPER;
    const safeCssWp = wp.replace(/['"\\()\n\r]/g, '');
    if (this.el) {
      this.el.style.backgroundImage = `linear-gradient(rgba(0, 0, 0, 0.28), rgba(0, 0, 0, 0.45)), url('${safeCssWp}')`;
      this.el.style.backgroundSize = 'cover';
      this.el.style.backgroundPosition = 'center';
      this.el.style.backgroundRepeat = 'no-repeat';
    }
  }

  public updateUserBadge() {
    const authMgr = (window as any).MashCore?.auth;
    const user = (window as any).currentUserAccount || authMgr?.getCurrentUser?.() || authMgr?.getLastUser?.();
    const isVerifying = Boolean(authMgr?.isVerifyingCloudIdentity?.());
    const avatarEl = document.getElementById('lock-user-avatar');
    const nameEl = document.getElementById('lock-user-name');
    const idEl = document.getElementById('lock-user-id');

    if (avatarEl) {
      if (user?.photoURL && isSafeImageUrl(user.photoURL)) {
        avatarEl.innerHTML = `<img src="${escapeHTML(user.photoURL)}" class="w-full h-full object-cover rounded-full" alt="avatar" />`;
      } else if (user?.emoji) {
        avatarEl.innerHTML = `<span class="text-2xl">${escapeHTML(String(user.emoji))}</span>`;
      } else if (user?.fullname) {
        avatarEl.innerText = String(user.fullname).substring(0, 2).toUpperCase();
      } else {
        avatarEl.innerText = '🧬';
      }
    }

    if (nameEl) {
      nameEl.innerText = user ? (user.fullname || user.username || 'MashOS User') : (isVerifying ? 'Verifying Account...' : 'Welcome to MashOS');
    }
    if (idEl) {
      const validMoId = user && typeof user.userId === 'string' && /^MO\d{4}$/.test(user.userId.trim().toUpperCase())
        ? user.userId.trim().toUpperCase()
        : '';
      idEl.innerText = user
        ? (validMoId || (isVerifying ? 'Verifying cloud ID...' : 'MO----'))
        : (isVerifying ? 'Checking cloud MO ID...' : 'Click to Get Started');
    }
  }

  private startClock() {
    this.updateClock();
    if (this.clockInterval) clearInterval(this.clockInterval);
    this.clockInterval = setInterval(() => this.updateClock(), 1000);
  }

  private updateClock() {
    const timeEl = document.getElementById('lock-display-time');
    const dateEl = document.getElementById('lock-display-date');
    if (!timeEl || !dateEl) return;

    const now = new Date();
    const hours = now.getHours();
    const minutes = now.getMinutes().toString().padStart(2, '0');
    const formatted = `${hours % 12 || 12}:${minutes}`;
    if (timeEl.dataset.time !== formatted) {
      timeEl.dataset.time = formatted;
      timeEl.innerHTML = renderLockClockHtml(formatted);
    }

    const dateOptions: Intl.DateTimeFormatOptions = {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric'
    };
    dateEl.innerText = now.toLocaleDateString(undefined, dateOptions);
  }

  private initWeather() {
    weatherService.subscribe(data => this.updateWeatherUI(data));
    weatherService.init();
  }

  public updateWeatherUI(data: WeatherData) {
    const iconEl = document.getElementById('lock-weather-icon');
    const tempEl = document.getElementById('lock-weather-temp');
    const condEl = document.getElementById('lock-weather-cond');
    const cityEl = document.getElementById('lock-weather-city');
    const permHint = document.getElementById('lock-weather-perm-hint');

    if (iconEl) iconEl.innerText = data.conditionIcon || '☀️';
    if (tempEl) tempEl.innerText = `${data.temperatureC}°C`;
    if (condEl) condEl.innerText = data.conditionText || 'Clear';
    if (cityEl) cityEl.innerText = data.cityName + (data.countryName ? `, ${data.countryName}` : '');

    if (permHint) {
      if (data.permissionGranted) {
        permHint.innerText = 'GPS Live';
        permHint.className = 'text-[9px] px-1.5 py-0.2 bg-emerald-500/30 text-emerald-200 border border-emerald-400/30 rounded font-semibold ml-1';
      } else {
        permHint.innerText = 'Tap for GPS';
        permHint.className = 'text-[9px] px-1.5 py-0.2 bg-sky-500/30 text-sky-200 border border-sky-400/30 rounded font-semibold ml-1';
      }
    }
  }

  public async triggerLocationPrompt() {
    const hint = document.getElementById('lock-weather-perm-hint');
    if (hint) hint.innerText = 'Requesting GPS...';
    const res = await weatherService.requestLocationPermission();
    if (res) {
      this.updateWeatherUI(res);
    }
  }

  // Direct lock screen password submission
  public async handleLockUnlock(e: Event) {
    e.preventDefault();
    const passInput = document.getElementById('lock-screen-password') as HTMLInputElement | null;
    const errorEl = document.getElementById('lock-password-error');
    const submitBtn = document.getElementById('lock-screen-unlock-btn') as HTMLButtonElement | null;
    const pass = passInput?.value || '';

    if (errorEl) {
      errorEl.className = 'text-[11px] text-rose-300 font-medium hidden';
      errorEl.innerText = '';
    }

    if (!pass) {
      if (errorEl) {
        errorEl.innerText = "Please enter your password.";
        errorEl.classList.remove('hidden');
      }
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      if (!submitBtn.dataset.origHtml) submitBtn.dataset.origHtml = submitBtn.innerHTML;
      submitBtn.innerHTML = `<span class="inline-block w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin"></span>`;
    }

    try {
      const auth = (window as any).MashCore?.auth;
      if (!auth) throw new Error("Authentication system unavailable");

      const account = await auth.unlockFromLockScreen(pass);

      // Session unlocked!
      if (this.slideUnlockTimer) {
        clearTimeout(this.slideUnlockTimer);
        this.slideUnlockTimer = null;
      }
      this.onSessionUnlocked();
      if (passInput) passInput.value = '';

      if (typeof auth.showDesktopUI === 'function') {
        auth.showDesktopUI(account);
      } else {
        document.getElementById('os-container')?.classList.remove('hidden');
        document.getElementById('auth-screen')?.classList.add('hidden');
      }

      if (this.el) {
        this.el.style.transition = 'transform 0.35s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.35s ease-out';
        this.el.style.transform = 'translateY(-100%)';
        this.el.style.opacity = '0';
        this.slideUnlockTimer = setTimeout(() => {
          this.slideUnlockTimer = null;
          if (!this.isLocked && this.el) {
            this.el.classList.add('hidden');
            this.el.style.transform = '';
            this.el.style.opacity = '';
          }
        }, 360);
      }
    } catch (err: any) {
      if (errorEl) {
        if (err?.message === 'WRONG_PASSWORD') {
          errorEl.innerText = "Incorrect password. Please try again.";
        } else if (err?.message === 'ACCOUNT_NOT_FOUND') {
          errorEl.innerText = "Account not found. Click 'Switch User' below.";
        } else {
          errorEl.innerText = err?.message || "Failed to unlock session.";
        }
        errorEl.classList.remove('hidden');
      }
      if (passInput) {
        passInput.classList.add('ring-2', 'ring-rose-500');
        setTimeout(() => passInput.classList.remove('ring-2', 'ring-rose-500'), 1200);
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        if (submitBtn.dataset.origHtml) {
          submitBtn.innerHTML = submitBtn.dataset.origHtml;
          delete submitBtn.dataset.origHtml;
        }
      }
    }
  }

  public async handleForgotPassword() {
    const auth = (window as any).MashCore?.auth;
    if (!auth || typeof auth.requestPasswordResetUI !== 'function') {
      const errorEl = document.getElementById('lock-password-error');
      if (errorEl) {
        errorEl.className = 'text-[11px] text-rose-300 font-medium text-center px-1';
        errorEl.innerText = 'Authentication system unavailable.';
      }
      return;
    }
    const currentEmail = auth.getCurrentUser?.()?.email || '';
    const prefill = typeof currentEmail === 'string' && !currentEmail.endsWith('@mashos.cloud') ? currentEmail : '';
    await auth.requestPasswordResetUI(prefill, 'lock-password-error');
  }

  // Switch User / Return to Account Selection
  public switchUser() {
    this.unlockSlideUp('choice');
  }

  public returnToAccountSelection() {
    this.switchUser();
  }

  // Power Options Controls
  public togglePowerMenu() {
    const menu = document.getElementById('lock-power-menu');
    if (menu) menu.classList.toggle('hidden');
  }

  public sleepScreen() {
    this.togglePowerMenu();
    const overlay = document.createElement('div');
    overlay.id = 'lock-sleep-overlay';
    overlay.className = 'fixed inset-0 bg-black z-[300] cursor-pointer flex flex-col items-center justify-center transition-opacity duration-500';
    overlay.innerHTML = `
      <div class="text-3xl mb-3 animate-pulse">🌙</div>
      <div class="text-white/60 text-xs font-mono tracking-widest uppercase">Display Sleeping</div>
      <div class="text-gray-500 text-[11px] mt-2">Press any key or click to wake up</div>
    `;
    document.body.appendChild(overlay);

    const wake = () => {
      overlay.style.opacity = '0';
      setTimeout(() => overlay.remove(), 400);
      window.removeEventListener('keydown', wake);
      overlay.removeEventListener('click', wake);
    };
    setTimeout(() => {
      window.addEventListener('keydown', wake);
      overlay.addEventListener('click', wake);
    }, 200);
  }

  private eventsBound = false;

  private bindEvents() {
    if (!this.el || this.eventsBound) return;
    this.eventsBound = true;

    // Close power menu on outside click
    window.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (!target.closest('#lock-power-menu') && !target.closest('button[title="Power Options"]')) {
        const menu = document.getElementById('lock-power-menu');
        if (menu && !menu.classList.contains('hidden')) menu.classList.add('hidden');
      }
    });

    // 1. Keyboard Space / Enter / ArrowUp (only if not typing in password input)
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (!this.isLocked || this.el?.classList.contains('hidden')) return;

      const active = document.activeElement;
      if (active && active.id === 'lock-screen-password') return;

      if (e.code === 'Space' || e.key === ' ' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.unlockSlideUp();
      }
    });

    // 2. Click on bottom indicator
    const indicator = document.getElementById('lock-swipe-indicator');
    if (indicator) {
      indicator.addEventListener('click', () => {
        this.unlockSlideUp();
      });
    }

    // 3. Pointer & Touch Drag with Spring-back Physics
    const handleStart = (clientY: number) => {
      if (!this.isLocked) return;
      this.isDragging = true;
      this.startY = clientY;
      this.currentDeltaY = 0;
      if (this.el) {
        this.el.style.transition = 'none';
      }
    };

    const handleMove = (clientY: number) => {
      if (!this.isDragging || !this.el) return;
      const delta = this.startY - clientY;
      this.currentDeltaY = delta;

      if (delta > 0) {
        // Dragging upward
        this.el.style.transform = `translateY(-${delta}px)`;
        const progress = Math.min(1, delta / (window.innerHeight * 0.6));
        this.el.style.opacity = `${1 - progress * 0.6}`;
      } else {
        // Downward resistance
        const dampened = delta * 0.2;
        this.el.style.transform = `translateY(-${dampened}px)`;
      }
    };

    const handleEnd = () => {
      if (!this.isDragging || !this.el) return;
      this.isDragging = false;

      const threshold = Math.min(130, window.innerHeight * 0.16);

      if (this.currentDeltaY >= threshold) {
        this.unlockSlideUp();
      } else {
        this.springBack();
      }
    };

    this.el.addEventListener('pointerdown', (e: PointerEvent) => {
      // Don't intercept clicks inside forms, buttons, or inputs
      if ((e.target as HTMLElement).closest('#lock-password-form, #lock-weather-pill, button, input, #lock-power-menu')) return;
      handleStart(e.clientY);
    });

    window.addEventListener('pointermove', (e: PointerEvent) => {
      if (this.isDragging) handleMove(e.clientY);
    });

    window.addEventListener('pointerup', () => {
      if (this.isDragging) handleEnd();
    });

    window.addEventListener('pointercancel', () => {
      if (this.isDragging) handleEnd();
    });
  }

  // Springs back with realistic physics curve
  private springBack() {
    if (!this.el) return;
    this.el.style.transition = 'transform 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275), opacity 0.4s ease-out';
    this.el.style.transform = 'translateY(0)';
    this.el.style.opacity = '1';
    this.currentDeltaY = 0;
  }

  // Smooth slide-up transition to reveal signin/auth screen
  public unlockSlideUp(targetAuthView?: 'quick_unlock' | 'choice' | 'forgot_password') {
    if (!this.el) return;

    if (this.slideUnlockTimer) {
      clearTimeout(this.slideUnlockTimer);
      this.slideUnlockTimer = null;
    }

    this.el.style.transition = 'transform 0.45s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.45s ease-out';
    this.el.style.transform = 'translateY(-100%)';
    this.el.style.opacity = '0';

    this.slideUnlockTimer = setTimeout(() => {
      this.slideUnlockTimer = null;
      this.isLocked = false;
      this.el?.classList.add('hidden');

      // Reveal Auth Form underneath
      const authScreen = document.getElementById('auth-screen');
      if (authScreen) {
        authScreen.classList.remove('hidden');
        const auth = (window as any).MashCore?.auth;
        if (auth) {
          auth.setupAuthScreen?.();
          if (targetAuthView) {
            auth.showAuthView?.(targetAuthView);
          }
        }
      }
    }, 450);
  }

  public lock(animate: boolean = true) {
    if (this.slideUnlockTimer) {
      clearTimeout(this.slideUnlockTimer);
      this.slideUnlockTimer = null;
    }
    this.isLocked = true;
    sessionStorage.removeItem('mashos_session_unlocked');
    try {
      (window as any).AtlasVoice?.endSession?.();
    } catch { /* ignore */ }

    if (!this.el) this.createLockScreenElement();
    if (!this.el) return;

    this.syncWallpaper();
    this.updateUserBadge();

    // Clear password input & error
    const passInput = document.getElementById('lock-screen-password') as HTMLInputElement | null;
    if (passInput) passInput.value = '';
    const errEl = document.getElementById('lock-password-error');
    if (errEl) {
      errEl.className = 'text-[11px] text-rose-300 font-medium hidden';
      errEl.innerText = '';
    }

    this.el.classList.remove('hidden');

    if (animate) {
      this.el.style.transition = 'none';
      this.el.style.transform = 'translateY(-100%)';
      this.el.style.opacity = '0';

      requestAnimationFrame(() => {
        if (!this.el) return;
        this.el.style.transition = 'transform 0.45s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.45s ease-out';
        this.el.style.transform = 'translateY(0)';
        this.el.style.opacity = '1';
      });
    } else {
      this.el.style.transition = 'none';
      this.el.style.transform = 'translateY(0)';
      this.el.style.opacity = '1';
    }

    // Preserve the existing authenticated session & open windows in #os-container
    // We only hide #os-container, never close windows!
    document.getElementById('os-container')?.classList.add('hidden');

    this.updateClock();
  }

  public isSessionLocked(): boolean {
    if (this.isLocked) return true;
    if (this.el && !this.el.classList.contains('hidden')) return true;
    return false;
  }

  public onSessionUnlocked() {
    if (this.slideUnlockTimer) {
      clearTimeout(this.slideUnlockTimer);
      this.slideUnlockTimer = null;
    }
    this.isLocked = false;
    sessionStorage.setItem('mashos_session_unlocked', 'true');
    if (this.el) {
      this.el.classList.add('hidden');
      this.el.style.transform = '';
      this.el.style.opacity = '';
    }
  }
}

export const lockScreenManager = new LockScreenManager();
(window as any).LockScreenMgr = lockScreenManager;
