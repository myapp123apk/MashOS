import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase.ts';
import { notifications } from './notifications.ts';
import { settings } from './settings.ts';
import { CLOUD_APP_STATE_EVENT, userCloudSync } from './userCloudSync.ts';
import { isVmSandboxMode } from './vmSandbox.ts';
import type {
  AutomationAction,
  AutomationCondition,
  AutomationRoutine,
  AutomationRunLog,
  AutomationTriggerType
} from './types.ts';

class AutomateEngine {
  public routines: AutomationRoutine[] = [];
  public logs: AutomationRunLog[] = [];
  private initialized = false;
  private schedulerTimer: any = null;
  private lastMinuteFired: Map<string, string> = new Map();
  private lastIntervalFired: Map<string, number> = new Map();
  private batteryLowFired = false;

  public init() {
    if (this.initialized) return;
    this.initialized = true;

    this.loadLocal();
    this.attachSystemListeners();
    this.startScheduler();
    void this.syncFromCloud();

    // Evaluate os:startup routines shortly after desktop modules finish registering
    setTimeout(() => {
      void this.handleEvent('os:startup');
    }, 1200);
  }

  public loadLocal() {
    this.routines = [];
    const savedLogs = userCloudSync.getAppState<{ logs?: AutomationRunLog[] }>('automate_logs', { logs: [] });
    this.logs = Array.isArray(savedLogs.logs) ? [...savedLogs.logs] : [];
  }

  private saveLocal() {
    userCloudSync.setAppState('automate_logs', { logs: this.logs.slice(0, 120) });
    window.dispatchEvent(new CustomEvent('mashos_automate_updated'));
  }

  public async syncFromCloud() {
    if (isVmSandboxMode()) return;
    const uid = auth?.currentUser?.uid;
    if (!db || !uid) return;
    try {
      const snap = await getDocs(collection(db, 'users', uid, 'app_automate'));
      if (snap.empty) return;
      const byId = new Map<string, AutomationRoutine>();
      this.routines.forEach((r) => byId.set(r.id, r));
      let changed = false;
      snap.forEach((d) => {
        const remote = d.data() as AutomationRoutine;
        const local = byId.get(remote.id);
        if (!local || (remote.updatedAt || 0) > (local.updatedAt || 0)) {
          byId.set(remote.id, remote);
          changed = true;
        }
      });
      if (changed) {
        this.routines = Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
        this.saveLocal();
      }
    } catch {
      // Preserve local copy if offline
    }
  }

  private async persistRoutineCloud(routine: AutomationRoutine) {
    const uid = auth?.currentUser?.uid;
    if (!db || !uid) return;
    try {
      await setDoc(doc(db, 'users', uid, 'app_automate', routine.id), {
        id: routine.id,
        ownerUid: uid,
        name: routine.name.slice(0, 120),
        description: (routine.description || '').slice(0, 500),
        enabled: !!routine.enabled,
        trigger: routine.trigger,
        conditions: (routine.conditions || []).slice(0, 12),
        actions: (routine.actions || []).slice(0, 12),
        runCount: routine.runCount || 0,
        lastRunAt: routine.lastRunAt || null,
        lastStatus: routine.lastStatus || 'never',
        createdAt: routine.createdAt,
        updatedAt: routine.updatedAt
      });
    } catch { /* ignore transient offline errors */ }
  }

  private async deleteRoutineCloud(routineId: string) {
    const uid = auth?.currentUser?.uid;
    if (!db || !uid) return;
    try {
      await deleteDoc(doc(db, 'users', uid, 'app_automate', routineId));
    } catch { /* ignore */ }
  }

  public saveRoutine(routineInput: Omit<AutomationRoutine, 'id' | 'createdAt' | 'updatedAt' | 'runCount' | 'lastRunAt'> & { id?: string }): AutomationRoutine {
    const now = Date.now();
    const existing = routineInput.id ? this.routines.find((r) => r.id === routineInput.id) : undefined;
    const routine: AutomationRoutine = {
      id: existing?.id || `rt_${now}_${Math.random().toString(36).slice(2, 7)}`,
      ownerUid: auth?.currentUser?.uid,
      name: routineInput.name.trim(),
      description: (routineInput.description || '').trim(),
      enabled: routineInput.enabled !== false,
      trigger: routineInput.trigger,
      conditions: routineInput.conditions || [],
      actions: routineInput.actions || [],
      runCount: existing?.runCount ?? 0,
      lastRunAt: existing?.lastRunAt ?? null,
      lastStatus: existing?.lastStatus ?? 'never',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };

    if (existing) {
      this.routines = this.routines.map((r) => (r.id === routine.id ? routine : r));
    } else {
      this.routines.unshift(routine);
    }

    this.saveLocal();
    void this.persistRoutineCloud(routine);
    return routine;
  }

  public toggleRoutine(id: string): boolean {
    const target = this.routines.find((r) => r.id === id);
    if (!target) return false;
    target.enabled = !target.enabled;
    target.updatedAt = Date.now();
    this.saveLocal();
    void this.persistRoutineCloud(target);
    return target.enabled;
  }

  public deleteRoutine(id: string) {
    this.routines = this.routines.filter((r) => r.id !== id);
    this.saveLocal();
    void this.deleteRoutineCloud(id);
  }

  public clearLogs() {
    this.logs = [];
    this.saveLocal();
  }

  private attachSystemListeners() {
    window.addEventListener('mashos_before_logout', () => {
      this.routines = [];
      this.logs = [];
      this.lastMinuteFired.clear();
      this.lastIntervalFired.clear();
      window.dispatchEvent(new CustomEvent('mashos_automate_updated'));
    });

    window.addEventListener('mashos_user_changed', () => {
      this.loadLocal();
      window.dispatchEvent(new CustomEvent('mashos_automate_updated'));
      void this.syncFromCloud();
    });

    window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (!detail || detail.appId === 'automate_logs') {
        const savedLogs = userCloudSync.getAppState<{ logs?: AutomationRunLog[] }>('automate_logs', { logs: [] });
        this.logs = Array.isArray(savedLogs.logs) ? [...savedLogs.logs] : [];
        window.dispatchEvent(new CustomEvent('mashos_automate_updated'));
      }
    });

    window.addEventListener('mashos_user_unlocked', () => {
      void this.handleEvent('auth:login');
    });

    window.addEventListener('mashos_app_launched', (ev: Event) => {
      const appId = (ev as CustomEvent)?.detail?.appId;
      if (typeof appId === 'string') {
        void this.handleEvent('app:launch', { appId });
      }
    });

    window.addEventListener('online', () => {
      void this.handleEvent('network:online');
    });

    window.addEventListener('offline', () => {
      void this.handleEvent('network:offline');
    });

    window.addEventListener('mashos_launcher_changed', (ev: Event) => {
      const mode = (ev as CustomEvent)?.detail?.mode;
      void this.handleEvent('launcher:change', { launcherMode: mode });
    });

    window.addEventListener('mashos_focus_complete', () => {
      void this.handleEvent('focus:complete');
    });

    window.addEventListener('mashos_file_saved', (ev: Event) => {
      const filePath = (ev as CustomEvent)?.detail?.path;
      void this.handleEvent('file:saved', { filePath });
    });

    // Optional real Battery Status API listener (gracefully skipped where unsupported)
    const navAny = navigator as any;
    if (typeof navAny.getBattery === 'function') {
      void navAny.getBattery().then((bat: any) => {
        const check = () => {
          const low = !bat.charging && bat.level <= 0.2;
          if (low && !this.batteryLowFired) {
            this.batteryLowFired = true;
            void this.handleEvent('battery:low');
          } else if (!low) {
            this.batteryLowFired = false;
          }
        };
        bat.addEventListener('levelchange', check);
        bat.addEventListener('chargingchange', check);
      }).catch(() => {});
    }
  }

  private startScheduler() {
    if (this.schedulerTimer) clearInterval(this.schedulerTimer);
    this.schedulerTimer = setInterval(() => {
      this.evaluateTimedTriggers();
    }, 15_000);
  }

  private evaluateTimedTriggers() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const currentHHMM = `${hh}:${mm}`;
    const day = now.getDay();
    const dateStamp = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}_${currentHHMM}`;

    for (const r of this.routines) {
      if (!r.enabled) continue;
      if (r.trigger.type === 'time_daily') {
        const targetTime = r.trigger.time || '09:00';
        const allowedDays = r.trigger.days;
        const dayMatch = !Array.isArray(allowedDays) || allowedDays.length === 0 || allowedDays.includes(day);
        if (dayMatch && targetTime === currentHHMM && this.lastMinuteFired.get(r.id) !== dateStamp) {
          this.lastMinuteFired.set(r.id, dateStamp);
          void this.executeRoutine(r, 'time_daily');
        }
      } else if (r.trigger.type === 'interval') {
        const mins = Math.max(1, Number(r.trigger.intervalMinutes || 30));
        const last = this.lastIntervalFired.get(r.id) ?? r.lastRunAt ?? r.createdAt;
        if (Date.now() - last >= mins * 60_000) {
          this.lastIntervalFired.set(r.id, Date.now());
          void this.executeRoutine(r, 'interval');
        }
      }
    }
  }

  private async handleEvent(triggerType: AutomationTriggerType, ctx: Record<string, any> = {}) {
    for (const r of this.routines) {
      if (!r.enabled || r.trigger.type !== triggerType) continue;
      if (triggerType === 'app:launch' && r.trigger.appId && r.trigger.appId !== ctx.appId) {
        continue;
      }
      if (triggerType === 'launcher:change' && r.trigger.launcherMode && r.trigger.launcherMode !== ctx.launcherMode) {
        continue;
      }
      await this.executeRoutine(r, triggerType);
    }
  }

  public evaluateConditions(conditions: AutomationCondition[]): { passed: boolean; reason: string } {
    if (!conditions || conditions.length === 0) {
      return { passed: true, reason: 'No conditions' };
    }

    for (const cond of conditions) {
      if (cond.type === 'time_range') {
        const now = new Date();
        const currentMins = now.getHours() * 60 + now.getMinutes();
        const [sh, sm] = (cond.startTime || '00:00').split(':').map((x) => parseInt(x, 10) || 0);
        const [eh, em] = (cond.endTime || '23:59').split(':').map((x) => parseInt(x, 10) || 0);
        const startMins = sh * 60 + sm;
        const endMins = eh * 60 + em;
        const inRange = startMins <= endMins
          ? (currentMins >= startMins && currentMins <= endMins)
          : (currentMins >= startMins || currentMins <= endMins);
        if (!inRange) return { passed: false, reason: `Outside time window ${cond.startTime}-${cond.endTime}` };
      } else if (cond.type === 'network_status') {
        const isOnline = navigator.onLine;
        if (cond.networkStatus === 'online' && !isOnline) return { passed: false, reason: 'Device is offline' };
        if (cond.networkStatus === 'offline' && isOnline) return { passed: false, reason: 'Device is online' };
      } else if (cond.type === 'active_launcher') {
        const active = (window as any).MashLauncherTheme?.getLauncher?.() || 'default';
        if (cond.launcher && active !== cond.launcher) {
          return { passed: false, reason: `Launcher is ${active} (expected ${cond.launcher})` };
        }
      } else if (cond.type === 'active_theme') {
        if (cond.theme && settings.theme !== cond.theme) {
          return { passed: false, reason: `Theme is ${settings.theme} (expected ${cond.theme})` };
        }
      } else if (cond.type === 'signed_in') {
        const isSignedIn = !!auth?.currentUser;
        if (Boolean(cond.signedIn) !== isSignedIn) {
          return { passed: false, reason: isSignedIn ? 'Account is signed in' : 'Guest session active' };
        }
      } else if (cond.type === 'active_workspace') {
        const ws = (window as any).MashCore?.wm?.currentWorkspace || 1;
        if (cond.workspace && ws !== Number(cond.workspace)) {
          return { passed: false, reason: `Workspace ${ws} != ${cond.workspace}` };
        }
      }
    }

    return { passed: true, reason: 'All conditions satisfied' };
  }

  public async testRoutine(id: string): Promise<AutomationRunLog | null> {
    const target = this.routines.find((r) => r.id === id);
    if (!target) return null;
    return await this.executeRoutine(target, 'manual_test', true);
  }

  public async executeRoutine(
    routine: AutomationRoutine,
    triggerSource: string,
    ignoreConditions = false
  ): Promise<AutomationRunLog> {
    const condCheck = ignoreConditions
      ? { passed: true, reason: 'Manual test bypasses conditions' }
      : this.evaluateConditions(routine.conditions);

    const now = Date.now();
    if (!condCheck.passed) {
      const skippedLog: AutomationRunLog = {
        id: `log_${now}_${Math.random().toString(36).slice(2, 6)}`,
        routineId: routine.id,
        routineName: routine.name,
        triggerType: triggerSource,
        status: 'skipped',
        details: condCheck.reason,
        timestamp: now
      };
      this.logs.unshift(skippedLog);
      routine.lastStatus = 'skipped';
      routine.lastRunAt = now;
      this.saveLocal();
      return skippedLog;
    }

    const actionResults: string[] = [];
    let failedCount = 0;

    for (const action of routine.actions) {
      try {
        const res = await this.runAction(action);
        actionResults.push(res);
      } catch (err: any) {
        failedCount += 1;
        actionResults.push(`Failed (${action.type}): ${err?.message || 'Unknown error'}`);
      }
    }

    const finalStatus: 'success' | 'failed' = failedCount === 0 ? 'success' : 'failed';
    const logEntry: AutomationRunLog = {
      id: `log_${now}_${Math.random().toString(36).slice(2, 6)}`,
      routineId: routine.id,
      routineName: routine.name,
      triggerType: triggerSource,
      status: finalStatus,
      details: actionResults.join(' · ') || 'Executed',
      timestamp: now
    };

    routine.runCount = (routine.runCount || 0) + 1;
    routine.lastRunAt = now;
    routine.lastStatus = finalStatus;
    routine.updatedAt = now;

    this.logs.unshift(logEntry);
    if (this.logs.length > 120) this.logs.pop();
    this.saveLocal();
    void this.persistRoutineCloud(routine);
    return logEntry;
  }

  private async runAction(action: AutomationAction): Promise<string> {
    const mashCore = (window as any).MashCore;
    const launcher = (window as any).MashLauncherTheme;

    switch (action.type) {
      case 'open_app': {
        const appId = action.appId || 'files';
        if (!mashCore?.apps?.registry?.[appId]) {
          throw new Error(`App "${appId}" is not registered`);
        }
        mashCore.apps.open(appId);
        return `Opened ${mashCore.apps.registry[appId].name}`;
      }
      case 'apply_theme': {
        const theme = action.theme || 'dark';
        settings.applyTheme(theme);
        return `Applied ${theme} theme`;
      }
      case 'switch_launcher': {
        const mode = action.launcher || 'macos';
        if (!launcher?.setLauncher) throw new Error('Launcher theme manager unavailable');
        launcher.setLauncher(mode);
        return `Switched launcher to ${mode}`;
      }
      case 'toggle_night_light': {
        if (!launcher) throw new Error('Launcher theme manager unavailable');
        const desired = action.nightLightEnabled;
        if (typeof desired === 'boolean' && typeof launcher.isNightLight === 'boolean') {
          if (launcher.isNightLight !== desired) launcher.toggleNightLight?.();
        } else {
          launcher.toggleNightLight?.();
        }
        return 'Updated Night Light';
      }
      case 'set_dnd': {
        const state = notifications.setDnd(action.dndEnabled ?? true);
        return state ? 'Enabled Do Not Disturb' : 'Disabled Do Not Disturb';
      }
      case 'send_notification': {
        const title = (action.title || 'Automate Routine').trim();
        const message = (action.message || 'Routine action executed.').trim();
        notifications.add(title, message, 'info', { appId: 'automate', tag: `auto_${title}`, channel: 'notification' });
        return `Sent notification "${title}"`;
      }
      case 'minimize_all': {
        if (!mashCore?.wm?.minimizeAll) throw new Error('Window manager unavailable');
        mashCore.wm.minimizeAll();
        return 'Minimized all windows';
      }
      case 'switch_workspace': {
        const ws = Math.max(1, Math.min(4, Number(action.workspace || 1)));
        if (!mashCore?.wm?.switchWorkspace) throw new Error('Workspace switcher unavailable');
        mashCore.wm.switchWorkspace(ws);
        return `Switched to Workspace ${ws}`;
      }
      case 'sync_cloud': {
        if (!mashCore?.files?.syncToCloud) throw new Error('Filesystem unavailable');
        const ok = await mashCore.files.syncToCloud(true);
        if (!ok) throw new Error('Cloud sync requires an active signed-in session online');
        return 'Synced cloud storage';
      }
      case 'create_file': {
        const filePath = (action.filePath || 'Home/Documents/routine_note.txt').trim();
        const content = action.fileContent || `Created by Automate at ${new Date().toLocaleString()}`;
        if (!mashCore?.files?.writeFile) throw new Error('Filesystem unavailable');
        const saved = mashCore.files.writeFile(filePath, content, 'text/plain');
        if (!saved) throw new Error(`Could not write file at ${filePath}`);
        return `Saved ${filePath}`;
      }
      case 'audio_control': {
        const sound = mashCore?.sound;
        if (!sound) throw new Error('Audio system unavailable');
        if (action.audioAction === 'play') sound.play?.();
        else if (action.audioAction === 'pause') sound.pause?.();
        else sound.togglePlayPause?.();
        return `Audio ${action.audioAction || 'toggled'}`;
      }
      default:
        throw new Error(`Unsupported action type: ${String(action.type)}`);
    }
  }
}

export const automateEngine = new AutomateEngine();
