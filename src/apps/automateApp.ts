import { automateEngine } from '../core/automateEngine.ts';
import type {
  AutomationAction,
  AutomationActionType,
  AutomationCondition,
  AutomationConditionType,
  AutomationRoutine,
  AutomationTrigger,
  AutomationTriggerType
} from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';

type AutomateTab = 'dashboard' | 'builder' | 'templates' | 'history';

const TRIGGER_LABELS: Record<AutomationTriggerType, string> = {
  time_daily: 'Scheduled Time (Daily / Weekly)',
  interval: 'Repeating Interval (Minutes)',
  'os:startup': 'MashOS Startup',
  'auth:login': 'Account Sign-In / Unlock',
  'app:launch': 'Application Launched',
  'network:online': 'Internet Reconnected',
  'network:offline': 'Network Offline',
  'launcher:change': 'Desktop Launcher Changed',
  'focus:complete': 'Focus Timer Completed',
  'file:saved': 'File Created or Saved',
  'battery:low': 'Low Battery (≤ 20%, Supported Browsers)'
};

const CONDITION_LABELS: Record<AutomationConditionType, string> = {
  time_range: 'Time Window',
  network_status: 'Network Connectivity',
  active_launcher: 'Active Desktop Launcher',
  active_theme: 'Current Color Theme',
  signed_in: 'Cloud Account Status',
  active_workspace: 'Active Virtual Workspace'
};

const ACTION_LABELS: Record<AutomationActionType, string> = {
  open_app: 'Open Application',
  apply_theme: 'Change System Theme',
  switch_launcher: 'Switch Desktop Launcher',
  toggle_night_light: 'Set Night Light Mode',
  set_dnd: 'Set Do Not Disturb',
  send_notification: 'Send Desktop Notification',
  minimize_all: 'Minimize All Windows',
  switch_workspace: 'Switch Virtual Workspace',
  sync_cloud: 'Sync Cloud Storage Now',
  create_file: 'Create / Update Note File',
  audio_control: 'Control Audio Playback'
};

const TEMPLATES: Array<{
  title: string;
  subtitle: string;
  routine: Omit<AutomationRoutine, 'id' | 'createdAt' | 'updatedAt' | 'runCount' | 'lastRunAt'>;
}> = [
  {
    title: 'Deep Focus Mode',
    subtitle: 'When Focus Timer is launched -> Enable Do Not Disturb & switch to Dark theme.',
    routine: {
      name: 'Deep Focus Mode',
      description: 'Automatically quiet notifications and switch to Dark theme when launching Focus Timer.',
      enabled: true,
      trigger: { type: 'app:launch', appId: 'focustimer' },
      conditions: [],
      actions: [
        { id: 'a1', type: 'set_dnd', dndEnabled: true },
        { id: 'a2', type: 'apply_theme', theme: 'dark' }
      ],
      lastStatus: 'never'
    }
  },
  {
    title: 'Evening Wind-Down',
    subtitle: 'Daily at 21:00 -> Enable Night Light and turn on Do Not Disturb.',
    routine: {
      name: 'Evening Wind-Down',
      description: 'Reduces screen warmth and pauses alerts at 21:00 every evening.',
      enabled: true,
      trigger: { type: 'time_daily', time: '21:00', days: [0, 1, 2, 3, 4, 5, 6] },
      conditions: [],
      actions: [
        { id: 'a1', type: 'toggle_night_light', nightLightEnabled: true },
        { id: 'a2', type: 'set_dnd', dndEnabled: true },
        { id: 'a3', type: 'send_notification', title: 'Evening Wind-Down Active', message: 'Night Light and Do Not Disturb enabled.' }
      ],
      lastStatus: 'never'
    }
  },
  {
    title: 'Morning Workspace Brief',
    subtitle: 'On Login (07:00–12:00) -> Open Calendar and Notes.',
    routine: {
      name: 'Morning Workspace Brief',
      description: 'Opens Calendar & Notes automatically when unlocking MashOS in the morning.',
      enabled: true,
      trigger: { type: 'auth:login' },
      conditions: [{ id: 'c1', type: 'time_range', startTime: '07:00', endTime: '12:00' }],
      actions: [
        { id: 'a1', type: 'open_app', appId: 'calendar' },
        { id: 'a2', type: 'open_app', appId: 'notes' }
      ],
      lastStatus: 'never'
    }
  },
  {
    title: 'Break Completion Alert',
    subtitle: 'When Focus Timer finishes -> Disable DND and send summary notification.',
    routine: {
      name: 'Break Completion Alert',
      description: 'Restores notifications when a focus block finishes.',
      enabled: true,
      trigger: { type: 'focus:complete' },
      conditions: [],
      actions: [
        { id: 'a1', type: 'set_dnd', dndEnabled: false },
        { id: 'a2', type: 'send_notification', title: 'Routine Complete', message: 'Do Not Disturb restored after focus session.' }
      ],
      lastStatus: 'never'
    }
  }
];

function getRegisteredApps(): Array<{ id: string; name: string }> {
  const reg = (window as any).MashCore?.apps?.registry || {};
  return Object.values(reg)
    .map((a: any) => ({ id: String(a.id), name: String(a.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function summarizeTrigger(t: AutomationTrigger): string {
  switch (t.type) {
    case 'time_daily':
      return `At ${t.time || '09:00'}`;
    case 'interval':
      return `Every ${t.intervalMinutes || 30} min`;
    case 'app:launch': {
      const appName = getRegisteredApps().find((a) => a.id === t.appId)?.name || t.appId || 'App';
      return `${appName} opens`;
    }
    case 'launcher:change':
      return `Launcher -> ${t.launcherMode || 'any'}`;
    default:
      return TRIGGER_LABELS[t.type] || t.type;
  }
}

function summarizeActions(actions: AutomationAction[]): string {
  return actions.map((a) => ACTION_LABELS[a.type] || a.type).join(', ') || 'None';
}

export const automateApp = {
  id: 'automate',
  name: 'Automate',
  icon: 'workflow',
  width: '900px',
  height: '620px',

  render(): string {
    return `
      <div id="automate-app-root" class="flex h-full bg-slate-950 text-slate-100 select-none overflow-hidden text-sm">
        <!-- Left Sidebar -->
        <aside class="w-52 shrink-0 border-r border-white/10 bg-slate-900/75 liquid-sidebar flex flex-col justify-between p-3">
          <div class="space-y-4">
            <div class="px-2 pt-1">
              <div class="flex items-center gap-2 text-slate-100 font-semibold text-base tracking-tight">
                <i data-lucide="workflow" class="w-5 h-5 text-sky-400 shrink-0"></i>
                <span>Automate</span>
              </div>
              <p class="text-[11px] text-slate-400 mt-0.5">Modes &amp; Routines</p>
            </div>

            <nav class="space-y-1">
              <button data-auto-tab="dashboard" class="auto-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium bg-sky-500/15 text-sky-300 border border-sky-500/25 cursor-pointer whitespace-nowrap shrink-0">
                <i data-lucide="layout-grid" class="w-4 h-4 shrink-0"></i>
                <span>My Routines</span>
              </button>
              <button data-auto-tab="builder" class="auto-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer whitespace-nowrap shrink-0">
                <i data-lucide="plus-circle" class="w-4 h-4 shrink-0"></i>
                <span>Routine Builder</span>
              </button>
              <button data-auto-tab="templates" class="auto-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer whitespace-nowrap shrink-0">
                <i data-lucide="sparkles" class="w-4 h-4 shrink-0"></i>
                <span>Templates</span>
              </button>
              <button data-auto-tab="history" class="auto-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer whitespace-nowrap shrink-0">
                <i data-lucide="history" class="w-4 h-4 shrink-0"></i>
                <span>Execution Log</span>
              </button>
            </nav>
          </div>

          <div class="p-2.5 rounded-xl border border-white/10 bg-white/[0.03] text-[11px] text-slate-400 space-y-1">
            <div class="font-medium text-slate-300">Routine Engine</div>
            <div id="automate-sidebar-stats" class="tabular-nums text-slate-400">0 active · 0 runs</div>
          </div>
        </aside>

        <!-- Main Workspace -->
        <main id="automate-main-pane" class="flex-1 overflow-y-auto p-5 bg-slate-950/90"></main>
      </div>
    `;
  },

  onMount(winEl: HTMLElement) {
    let activeTab: AutomateTab = 'dashboard';
    let draft: AutomationRoutine = createBlankDraft();
    let feedbackBanner: { tone: 'success' | 'error' | 'info'; text: string } | null = null;

    function createBlankDraft(): AutomationRoutine {
      const now = Date.now();
      return {
        id: '',
        name: '',
        description: '',
        enabled: true,
        trigger: { type: 'app:launch', appId: 'focustimer', time: '09:00', days: [1, 2, 3, 4, 5], intervalMinutes: 30, launcherMode: 'macos' },
        conditions: [],
        actions: [{ id: `act_${now}`, type: 'send_notification', title: 'Routine Triggered', message: 'MashOS executed your routine.' }],
        runCount: 0,
        lastRunAt: null,
        lastStatus: 'never',
        createdAt: now,
        updatedAt: now
      };
    }

    const updateSidebarStats = () => {
      const statsEl = winEl.querySelector('#automate-sidebar-stats');
      if (!statsEl) return;
      const activeCount = automateEngine.routines.filter((r) => r.enabled).length;
      const totalRuns = automateEngine.routines.reduce((acc, r) => acc + (r.runCount || 0), 0);
      statsEl.textContent = `${activeCount} active · ${totalRuns} runs`;
    };

    const setTab = (tab: AutomateTab) => {
      activeTab = tab;
      winEl.querySelectorAll('.auto-nav-btn').forEach((btn) => {
        const isCurrent = (btn as HTMLElement).dataset.autoTab === tab;
        btn.className = isCurrent
          ? 'auto-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium bg-sky-500/15 text-sky-300 border border-sky-500/25 cursor-pointer whitespace-nowrap shrink-0'
          : 'auto-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer whitespace-nowrap shrink-0';
      });
      renderPane();
    };

    const renderConditionRow = (cond: AutomationCondition, idx: number): string => {
      const condOpts = (Object.keys(CONDITION_LABELS) as AutomationConditionType[])
        .map((k) => `<option value="${k}" ${cond.type === k ? 'selected' : ''}>${escapeHTML(CONDITION_LABELS[k])}</option>`)
        .join('');

      let valueHtml = '';
      if (cond.type === 'time_range') {
        valueHtml = `
          <div class="flex items-center gap-2">
            <input type="time" data-cond-idx="${idx}" data-field="startTime" value="${escapeHTML(cond.startTime || '08:00')}" class="cond-field bg-slate-900 border border-white/15 rounded-lg px-2 py-1 text-xs text-slate-100" />
            <span class="text-slate-400 text-xs">to</span>
            <input type="time" data-cond-idx="${idx}" data-field="endTime" value="${escapeHTML(cond.endTime || '18:00')}" class="cond-field bg-slate-900 border border-white/15 rounded-lg px-2 py-1 text-xs text-slate-100" />
          </div>
        `;
      } else if (cond.type === 'network_status') {
        valueHtml = `
          <select data-cond-idx="${idx}" data-field="networkStatus" class="cond-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
            <option value="online" ${cond.networkStatus !== 'offline' ? 'selected' : ''}>Device is Online</option>
            <option value="offline" ${cond.networkStatus === 'offline' ? 'selected' : ''}>Device is Offline</option>
          </select>
        `;
      } else if (cond.type === 'active_launcher') {
        valueHtml = `
          <select data-cond-idx="${idx}" data-field="launcher" class="cond-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
            <option value="default" ${cond.launcher === 'default' ? 'selected' : ''}>MashOS Default</option>
            <option value="win11" ${cond.launcher === 'win11' ? 'selected' : ''}>Windows 11</option>
            <option value="macos" ${cond.launcher === 'macos' ? 'selected' : ''}>macOS Liquid Glass</option>
          </select>
        `;
      } else if (cond.type === 'active_theme') {
        valueHtml = `
          <select data-cond-idx="${idx}" data-field="theme" class="cond-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
            ${['dark', 'light', 'cyber', 'matrix', 'ocean'].map((t) => `<option value="${t}" ${cond.theme === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        `;
      } else if (cond.type === 'signed_in') {
        valueHtml = `
          <select data-cond-idx="${idx}" data-field="signedIn" class="cond-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
            <option value="true" ${cond.signedIn !== false ? 'selected' : ''}>Signed into Cloud Account</option>
            <option value="false" ${cond.signedIn === false ? 'selected' : ''}>Local Guest Session</option>
          </select>
        `;
      } else if (cond.type === 'active_workspace') {
        valueHtml = `
          <select data-cond-idx="${idx}" data-field="workspace" class="cond-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
            ${[1, 2, 3, 4].map((w) => `<option value="${w}" ${Number(cond.workspace || 1) === w ? 'selected' : ''}>Workspace ${w}</option>`).join('')}
          </select>
        `;
      }

      return `
        <div class="flex flex-wrap items-center gap-2 p-2.5 rounded-xl border border-white/10 bg-slate-950/60">
          <span class="text-[11px] font-semibold text-indigo-300 uppercase tracking-wider w-10 shrink-0">${idx === 0 ? 'AND' : 'AND'}</span>
          <select data-cond-idx="${idx}" class="cond-type-select bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
            ${condOpts}
          </select>
          <div class="flex-1 min-w-[160px]">${valueHtml}</div>
          <button type="button" data-remove-cond="${idx}" class="remove-cond-btn p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer" title="Remove Condition">
            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      `;
    };

    const renderActionRow = (act: AutomationAction, idx: number): string => {
      const actOpts = (Object.keys(ACTION_LABELS) as AutomationActionType[])
        .map((k) => `<option value="${k}" ${act.type === k ? 'selected' : ''}>${escapeHTML(ACTION_LABELS[k])}</option>`)
        .join('');
      const apps = getRegisteredApps();

      let paramsHtml = '';
      if (act.type === 'open_app') {
        paramsHtml = `
          <select data-act-idx="${idx}" data-field="appId" class="act-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 w-full max-w-xs">
            ${apps.map((a) => `<option value="${escapeHTML(a.id)}" ${act.appId === a.id ? 'selected' : ''}>${escapeHTML(a.name)}</option>`).join('')}
          </select>
        `;
      } else if (act.type === 'apply_theme') {
        paramsHtml = `
          <select data-act-idx="${idx}" data-field="theme" class="act-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
            ${['dark', 'light', 'cyber', 'matrix', 'ocean'].map((t) => `<option value="${t}" ${act.theme === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        `;
      } else if (act.type === 'switch_launcher') {
        paramsHtml = `
          <select data-act-idx="${idx}" data-field="launcher" class="act-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
            <option value="default" ${act.launcher === 'default' ? 'selected' : ''}>MashOS Default</option>
            <option value="win11" ${act.launcher === 'win11' ? 'selected' : ''}>Windows 11</option>
            <option value="macos" ${act.launcher === 'macos' ? 'selected' : ''}>macOS Liquid Glass</option>
          </select>
        `;
      } else if (act.type === 'toggle_night_light') {
        paramsHtml = `
          <select data-act-idx="${idx}" data-field="nightLightEnabled" class="act-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
            <option value="true" ${act.nightLightEnabled !== false ? 'selected' : ''}>Enable Night Light</option>
            <option value="false" ${act.nightLightEnabled === false ? 'selected' : ''}>Disable Night Light</option>
          </select>
        `;
      } else if (act.type === 'set_dnd') {
        paramsHtml = `
          <select data-act-idx="${idx}" data-field="dndEnabled" class="act-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
            <option value="true" ${act.dndEnabled !== false ? 'selected' : ''}>Turn On Do Not Disturb</option>
            <option value="false" ${act.dndEnabled === false ? 'selected' : ''}>Turn Off Do Not Disturb</option>
          </select>
        `;
      } else if (act.type === 'send_notification') {
        paramsHtml = `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input type="text" data-act-idx="${idx}" data-field="title" value="${escapeHTML(act.title || 'Routine Alert')}" placeholder="Notification title" class="act-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100" />
            <input type="text" data-act-idx="${idx}" data-field="message" value="${escapeHTML(act.message || 'Executed by Automate')}" placeholder="Notification message" class="act-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100" />
          </div>
        `;
      } else if (act.type === 'switch_workspace') {
        paramsHtml = `
          <select data-act-idx="${idx}" data-field="workspace" class="act-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
            ${[1, 2, 3, 4].map((w) => `<option value="${w}" ${Number(act.workspace || 1) === w ? 'selected' : ''}>Workspace ${w}</option>`).join('')}
          </select>
        `;
      } else if (act.type === 'create_file') {
        paramsHtml = `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input type="text" data-act-idx="${idx}" data-field="filePath" value="${escapeHTML(act.filePath || 'Home/Documents/routine_note.txt')}" placeholder="Home/Documents/note.txt" class="act-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 font-mono" />
            <input type="text" data-act-idx="${idx}" data-field="fileContent" value="${escapeHTML(act.fileContent || '')}" placeholder="File content" class="act-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100" />
          </div>
        `;
      } else if (act.type === 'audio_control') {
        paramsHtml = `
          <select data-act-idx="${idx}" data-field="audioAction" class="act-field bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
            <option value="toggle" ${act.audioAction === 'toggle' || !act.audioAction ? 'selected' : ''}>Toggle Play / Pause</option>
            <option value="play" ${act.audioAction === 'play' ? 'selected' : ''}>Play Audio</option>
            <option value="pause" ${act.audioAction === 'pause' ? 'selected' : ''}>Pause Audio</option>
          </select>
        `;
      } else {
        paramsHtml = `<span class="text-xs text-slate-400">No extra parameters required.</span>`;
      }

      return `
        <div class="p-3 rounded-xl border border-white/10 bg-slate-950/60 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 flex-1 min-w-0">
              <span class="text-[11px] font-semibold text-emerald-400 uppercase tracking-wider shrink-0">Step ${idx + 1}</span>
              <select data-act-idx="${idx}" class="act-type-select bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
                ${actOpts}
              </select>
            </div>
            <button type="button" data-remove-act="${idx}" class="remove-act-btn p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer" title="Remove Action">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
          <div>${paramsHtml}</div>
        </div>
      `;
    };

    const renderTriggerParams = (): string => {
      const t = draft.trigger;
      const apps = getRegisteredApps();
      if (t.type === 'time_daily') {
        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const activeDays = Array.isArray(t.days) ? t.days : [0, 1, 2, 3, 4, 5, 6];
        return `
          <div class="flex flex-wrap items-center gap-3 pt-2">
            <label class="flex items-center gap-2 text-xs text-slate-300">
              <span>Time</span>
              <input id="trig-time-input" type="time" value="${escapeHTML(t.time || '09:00')}" class="bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100" />
            </label>
            <div class="flex items-center gap-1">
              ${dayNames.map((d, i) => `
                <button type="button" data-day-idx="${i}" class="trig-day-btn px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${activeDays.includes(i) ? 'bg-sky-500/20 border-sky-400/50 text-sky-200' : 'bg-slate-900 border-white/10 text-slate-400'}">${d}</button>
              `).join('')}
            </div>
          </div>
        `;
      }
      if (t.type === 'interval') {
        return `
          <div class="pt-2 flex items-center gap-2 text-xs text-slate-300">
            <span>Repeat every</span>
            <input id="trig-interval-input" type="number" min="1" max="1440" value="${Number(t.intervalMinutes || 30)}" class="w-20 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 tabular-nums" />
            <span>minutes</span>
          </div>
        `;
      }
      if (t.type === 'app:launch') {
        return `
          <div class="pt-2 flex items-center gap-2 text-xs text-slate-300">
            <span>Application</span>
            <select id="trig-app-select" class="bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
              ${apps.map((a) => `<option value="${escapeHTML(a.id)}" ${t.appId === a.id ? 'selected' : ''}>${escapeHTML(a.name)}</option>`).join('')}
            </select>
          </div>
        `;
      }
      if (t.type === 'launcher:change') {
        return `
          <div class="pt-2 flex items-center gap-2 text-xs text-slate-300">
            <span>Target Launcher</span>
            <select id="trig-launcher-select" class="bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100">
              <option value="" ${!t.launcherMode ? 'selected' : ''}>Any Launcher</option>
              <option value="default" ${t.launcherMode === 'default' ? 'selected' : ''}>MashOS Default</option>
              <option value="win11" ${t.launcherMode === 'win11' ? 'selected' : ''}>Windows 11</option>
              <option value="macos" ${t.launcherMode === 'macos' ? 'selected' : ''}>macOS Liquid Glass</option>
            </select>
          </div>
        `;
      }
      return '';
    };

    const renderPane = () => {
      updateSidebarStats();
      const main = winEl.querySelector('#automate-main-pane') as HTMLElement | null;
      if (!main) return;

      const bannerHtml = feedbackBanner
        ? `<div class="mb-4 px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between ${
            feedbackBanner.tone === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : feedbackBanner.tone === 'error'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                : 'bg-sky-500/10 border-sky-500/30 text-sky-200'
          }"><span>${escapeHTML(feedbackBanner.text)}</span><button type="button" id="auto-dismiss-banner" class="text-slate-400 hover:text-white cursor-pointer ml-3">Dismiss</button></div>`
        : '';

      if (activeTab === 'dashboard') {
        const routines = automateEngine.routines;
        main.innerHTML = `
          ${bannerHtml}
          <div class="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h1 class="text-lg font-semibold text-white">Routines</h1>
              <p class="text-xs text-slate-400">Automate MashOS workflows with real IF → THEN system triggers.</p>
            </div>
            <button type="button" id="auto-new-btn" class="px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
              <i data-lucide="plus" class="w-4 h-4"></i>
              <span>Create Routine</span>
            </button>
          </div>

          ${routines.length === 0 ? `
            <div class="p-8 rounded-2xl border border-white/10 bg-slate-900/50 text-center space-y-3">
              <div class="w-11 h-11 rounded-2xl bg-sky-500/15 text-sky-300 flex items-center justify-center mx-auto">
                <i data-lucide="workflow" class="w-5 h-5"></i>
              </div>
              <div class="text-sm font-medium text-white">No routines configured yet</div>
              <p class="text-xs text-slate-400 max-w-md mx-auto">Build your first IF → THEN routine or pick a ready-made Mode from Templates.</p>
              <div class="flex items-center justify-center gap-2 pt-1">
                <button type="button" id="auto-empty-build" class="px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer">Open Builder</button>
                <button type="button" id="auto-empty-templates" class="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 cursor-pointer">Browse Templates</button>
              </div>
            </div>
          ` : `
            <div class="space-y-2.5">
              ${routines.map((r) => {
                const lastRunStr = r.lastRunAt ? new Date(r.lastRunAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Never';
                const statusColor = r.lastStatus === 'success' ? 'text-emerald-400' : r.lastStatus === 'failed' ? 'text-rose-400' : 'text-slate-400';
                return `
                  <div class="p-4 rounded-2xl border border-white/10 bg-slate-900/60 hover:bg-slate-900/90 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div class="min-w-0 space-y-1">
                      <div class="flex items-center gap-2.5">
                        <span class="font-semibold text-sm text-white truncate">${escapeHTML(r.name)}</span>
                        <span class="text-[11px] text-slate-400 tabular-nums">${r.enabled ? 'Enabled' : 'Paused'} · ${r.runCount || 0} runs</span>
                      </div>
                      <div class="text-xs text-slate-300 truncate">
                        <span class="text-sky-400 font-medium">IF</span> ${escapeHTML(summarizeTrigger(r.trigger))}
                        ${r.conditions.length ? `<span class="text-slate-400"> (+${r.conditions.length} cond)</span>` : ''}
                        <span class="text-emerald-400 font-medium ml-1">THEN</span> ${escapeHTML(summarizeActions(r.actions))}
                      </div>
                      <div class="text-[11px] ${statusColor} tabular-nums">
                        Last run: ${escapeHTML(lastRunStr)}${r.lastStatus && r.lastStatus !== 'never' ? ` (${escapeHTML(r.lastStatus)})` : ''}
                      </div>
                    </div>

                    <div class="flex items-center gap-1.5 shrink-0">
                      <button type="button" data-toggle-id="${escapeHTML(r.id)}" class="auto-toggle-btn px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap ${r.enabled ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300' : 'bg-white/5 border-white/10 text-slate-400'}">
                        ${r.enabled ? 'On' : 'Off'}
                      </button>
                      <button type="button" data-test-id="${escapeHTML(r.id)}" class="auto-test-btn px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 cursor-pointer whitespace-nowrap">
                        Test
                      </button>
                      <button type="button" data-edit-id="${escapeHTML(r.id)}" class="auto-edit-btn px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 cursor-pointer whitespace-nowrap">
                        Edit
                      </button>
                      <button type="button" data-del-id="${escapeHTML(r.id)}" class="auto-del-btn p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer" title="Delete Routine">
                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                      </button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        `;
      } else if (activeTab === 'builder') {
        const triggerOpts = (Object.keys(TRIGGER_LABELS) as AutomationTriggerType[])
          .map((k) => `<option value="${k}" ${draft.trigger.type === k ? 'selected' : ''}>${escapeHTML(TRIGGER_LABELS[k])}</option>`)
          .join('');

        main.innerHTML = `
          ${bannerHtml}
          <div class="flex items-center justify-between mb-4">
            <div>
              <h1 class="text-lg font-semibold text-white">${draft.id ? 'Edit Routine' : 'Create Routine'}</h1>
              <p class="text-xs text-slate-400">Configure real triggers, optional conditions, and supported MashOS actions.</p>
            </div>
            <label class="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input id="auto-draft-enabled" type="checkbox" ${draft.enabled ? 'checked' : ''} class="accent-sky-500" />
              <span>Enabled</span>
            </label>
          </div>

          <div class="space-y-4">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl border border-white/10 bg-slate-900/60">
              <div>
                <label class="block text-[11px] font-medium text-slate-400 mb-1">Routine Name *</label>
                <input id="auto-draft-name" type="text" maxlength="120" value="${escapeHTML(draft.name)}" placeholder="e.g. Deep Focus Mode" class="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:border-sky-500 outline-none" />
              </div>
              <div>
                <label class="block text-[11px] font-medium text-slate-400 mb-1">Description</label>
                <input id="auto-draft-desc" type="text" maxlength="300" value="${escapeHTML(draft.description || '')}" placeholder="Optional summary of what this routine does" class="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:border-sky-500 outline-none" />
              </div>
            </div>

            <!-- IF Section -->
            <section class="p-4 rounded-2xl border border-sky-500/25 bg-slate-900/60 space-y-3">
              <div class="flex items-center justify-between">
                <div class="flex items-center gap-2">
                  <span class="px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-300 text-xs font-bold">IF</span>
                  <span class="text-xs font-semibold text-white">Trigger &amp; Conditions</span>
                </div>
                <button type="button" id="auto-add-cond-btn" class="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-sky-300 cursor-pointer">+ Add Condition</button>
              </div>

              <div class="p-3 rounded-xl border border-white/10 bg-slate-950/60">
                <label class="block text-[11px] font-medium text-slate-400 mb-1">When this happens</label>
                <select id="auto-trigger-type" class="w-full bg-slate-900 border border-white/15 rounded-xl px-3 py-2 text-xs text-white">
                  ${triggerOpts}
                </select>
                ${renderTriggerParams()}
              </div>

              ${draft.conditions.length > 0 ? `
                <div class="space-y-2">
                  ${draft.conditions.map((c, idx) => renderConditionRow(c, idx)).join('')}
                </div>
              ` : `<div class="text-[11px] text-slate-400">No extra conditions (runs whenever trigger fires).</div>`}
            </section>

            <!-- THEN Section -->
            <section class="p-4 rounded-2xl border border-emerald-500/25 bg-slate-900/60 space-y-3">
              <div class="flex items-center justify-between">
                <div class="flex items-center gap-2">
                  <span class="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-xs font-bold">THEN</span>
                  <span class="text-xs font-semibold text-white">Actions</span>
                </div>
                <button type="button" id="auto-add-act-btn" class="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-emerald-300 cursor-pointer">+ Add Action</button>
              </div>

              <div class="space-y-2">
                ${draft.actions.map((a, idx) => renderActionRow(a, idx)).join('')}
              </div>
            </section>

            <div class="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button type="button" id="auto-cancel-btn" class="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 cursor-pointer">Cancel</button>
              <button type="button" id="auto-test-draft-btn" class="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-medium text-white cursor-pointer">Test Actions</button>
              <button type="button" id="auto-save-btn" class="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer">Save Routine</button>
            </div>
          </div>
        `;
      } else if (activeTab === 'templates') {
        main.innerHTML = `
          ${bannerHtml}
          <div class="mb-4">
            <h1 class="text-lg font-semibold text-white">Routine Templates</h1>
            <p class="text-xs text-slate-400">Pre-configured MashOS Modes &amp; Routines powered by real system triggers.</p>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            ${TEMPLATES.map((tpl, i) => `
              <div class="p-4 rounded-2xl border border-white/10 bg-slate-900/60 flex flex-col justify-between gap-3">
                <div class="space-y-1">
                  <div class="font-semibold text-sm text-white">${escapeHTML(tpl.title)}</div>
                  <p class="text-xs text-slate-400 leading-relaxed">${escapeHTML(tpl.subtitle)}</p>
                </div>
                <button type="button" data-tpl-idx="${i}" class="auto-use-tpl-btn self-start px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-xs font-medium cursor-pointer">
                  Use Template
                </button>
              </div>
            `).join('')}
          </div>
        `;
      } else {
        const logs = automateEngine.logs;
        main.innerHTML = `
          ${bannerHtml}
          <div class="flex items-center justify-between mb-4">
            <div>
              <h1 class="text-lg font-semibold text-white">Execution Log</h1>
              <p class="text-xs text-slate-400">Verified history of routine triggers, skipped conditions, and executed steps.</p>
            </div>
            ${logs.length ? `<button type="button" id="auto-clear-logs-btn" class="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 cursor-pointer">Clear History</button>` : ''}
          </div>
          ${logs.length === 0 ? `
            <div class="p-8 rounded-2xl border border-white/10 bg-slate-900/50 text-center text-xs text-slate-400">
              No routine executions recorded yet.
            </div>
          ` : `
            <div class="space-y-2">
              ${logs.map((log) => {
                const statusColor = log.status === 'success' ? 'text-emerald-400' : log.status === 'failed' ? 'text-rose-400' : 'text-amber-300';
                return `
                  <div class="p-3 rounded-xl border border-white/10 bg-slate-900/60 flex items-start justify-between gap-3">
                    <div class="min-w-0 space-y-0.5">
                      <div class="flex items-center gap-2 text-xs">
                        <span class="font-semibold text-white truncate">${escapeHTML(log.routineName)}</span>
                        <span class="${statusColor} font-medium uppercase text-[10px]">${escapeHTML(log.status)}</span>
                        <span class="text-slate-500">·</span>
                        <span class="text-slate-400 text-[11px]">${escapeHTML(log.triggerType)}</span>
                      </div>
                      <p class="text-[11px] text-slate-300 break-words">${escapeHTML(log.details)}</p>
                    </div>
                    <span class="text-[11px] text-slate-400 tabular-nums shrink-0">${new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        `;
      }

      refreshIcons(main);
      bindPaneEvents();
    };

    const bindPaneEvents = () => {
      winEl.querySelector('#auto-dismiss-banner')?.addEventListener('click', () => {
        feedbackBanner = null;
        renderPane();
      });

      winEl.querySelector('#auto-new-btn')?.addEventListener('click', () => {
        draft = createBlankDraft();
        setTab('builder');
      });
      winEl.querySelector('#auto-empty-build')?.addEventListener('click', () => {
        draft = createBlankDraft();
        setTab('builder');
      });
      winEl.querySelector('#auto-empty-templates')?.addEventListener('click', () => setTab('templates'));

      winEl.querySelectorAll('.auto-toggle-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = (btn as HTMLElement).dataset.toggleId || '';
          automateEngine.toggleRoutine(id);
          renderPane();
        });
      });

      winEl.querySelectorAll('.auto-edit-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = (btn as HTMLElement).dataset.editId || '';
          const found = automateEngine.routines.find((r) => r.id === id);
          if (!found) return;
          draft = structuredClone(found);
          setTab('builder');
        });
      });

      winEl.querySelectorAll('.auto-del-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = (btn as HTMLElement).dataset.delId || '';
          automateEngine.deleteRoutine(id);
          feedbackBanner = { tone: 'info', text: 'Routine deleted.' };
          renderPane();
        });
      });

      winEl.querySelectorAll('.auto-test-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = (btn as HTMLElement).dataset.testId || '';
          const log = await automateEngine.testRoutine(id);
          if (log) {
            feedbackBanner = {
              tone: log.status === 'success' ? 'success' : 'error',
              text: `${log.routineName}: ${log.details}`
            };
          }
          renderPane();
        });
      });

      // Builder bindings
      winEl.querySelector('#auto-draft-name')?.addEventListener('input', (e) => {
        draft.name = (e.target as HTMLInputElement).value;
      });
      winEl.querySelector('#auto-draft-desc')?.addEventListener('input', (e) => {
        draft.description = (e.target as HTMLInputElement).value;
      });
      winEl.querySelector('#auto-draft-enabled')?.addEventListener('change', (e) => {
        draft.enabled = (e.target as HTMLInputElement).checked;
      });

      winEl.querySelector('#auto-trigger-type')?.addEventListener('change', (e) => {
        draft.trigger.type = (e.target as HTMLSelectElement).value as AutomationTriggerType;
        renderPane();
      });

      winEl.querySelector('#trig-time-input')?.addEventListener('change', (e) => {
        draft.trigger.time = (e.target as HTMLInputElement).value;
      });
      winEl.querySelectorAll('.trig-day-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.dayIdx);
          const days = new Set(draft.trigger.days || []);
          if (days.has(idx)) days.delete(idx);
          else days.add(idx);
          draft.trigger.days = Array.from(days).sort((a, b) => a - b);
          renderPane();
        });
      });
      winEl.querySelector('#trig-interval-input')?.addEventListener('change', (e) => {
        draft.trigger.intervalMinutes = Math.max(1, Number((e.target as HTMLInputElement).value) || 30);
      });
      winEl.querySelector('#trig-app-select')?.addEventListener('change', (e) => {
        draft.trigger.appId = (e.target as HTMLSelectElement).value;
      });
      winEl.querySelector('#trig-launcher-select')?.addEventListener('change', (e) => {
        draft.trigger.launcherMode = (e.target as HTMLSelectElement).value;
      });

      winEl.querySelector('#auto-add-cond-btn')?.addEventListener('click', () => {
        if (draft.conditions.length >= 8) return;
        draft.conditions.push({
          id: `cond_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          type: 'time_range',
          startTime: '08:00',
          endTime: '18:00',
          networkStatus: 'online',
          launcher: 'default',
          theme: 'dark',
          signedIn: true,
          workspace: 1
        });
        renderPane();
      });

      winEl.querySelectorAll('.cond-type-select').forEach((sel) => {
        sel.addEventListener('change', (e) => {
          const idx = Number((sel as HTMLElement).dataset.condIdx);
          draft.conditions[idx].type = (e.target as HTMLSelectElement).value as AutomationConditionType;
          renderPane();
        });
      });

      winEl.querySelectorAll('.cond-field').forEach((el) => {
        el.addEventListener('change', (e) => {
          const idx = Number((el as HTMLElement).dataset.condIdx);
          const field = (el as HTMLElement).dataset.field || '';
          const val = (e.target as HTMLInputElement | HTMLSelectElement).value;
          if (field === 'signedIn') (draft.conditions[idx] as any)[field] = val === 'true';
          else if (field === 'workspace') (draft.conditions[idx] as any)[field] = Number(val);
          else (draft.conditions[idx] as any)[field] = val;
        });
      });

      winEl.querySelectorAll('.remove-cond-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.removeCond);
          draft.conditions.splice(idx, 1);
          renderPane();
        });
      });

      winEl.querySelector('#auto-add-act-btn')?.addEventListener('click', () => {
        if (draft.actions.length >= 10) return;
        draft.actions.push({
          id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          type: 'open_app',
          appId: 'notes',
          theme: 'dark',
          launcher: 'macos',
          nightLightEnabled: true,
          dndEnabled: true,
          title: 'Routine Alert',
          message: 'MashOS executed your routine.',
          workspace: 1
        });
        renderPane();
      });

      winEl.querySelectorAll('.act-type-select').forEach((sel) => {
        sel.addEventListener('change', (e) => {
          const idx = Number((sel as HTMLElement).dataset.actIdx);
          draft.actions[idx].type = (e.target as HTMLSelectElement).value as AutomationActionType;
          renderPane();
        });
      });

      winEl.querySelectorAll('.act-field').forEach((el) => {
        const handler = (e: Event) => {
          const idx = Number((el as HTMLElement).dataset.actIdx);
          const field = (el as HTMLElement).dataset.field || '';
          const val = (e.target as HTMLInputElement | HTMLSelectElement).value;
          if (field === 'nightLightEnabled' || field === 'dndEnabled') {
            (draft.actions[idx] as any)[field] = val === 'true';
          } else if (field === 'workspace') {
            (draft.actions[idx] as any)[field] = Number(val);
          } else {
            (draft.actions[idx] as any)[field] = val;
          }
        };
        el.addEventListener('change', handler);
        el.addEventListener('input', handler);
      });

      winEl.querySelectorAll('.remove-act-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (draft.actions.length <= 1) {
            feedbackBanner = { tone: 'error', text: 'A routine must include at least one action.' };
            renderPane();
            return;
          }
          const idx = Number((btn as HTMLElement).dataset.removeAct);
          draft.actions.splice(idx, 1);
          renderPane();
        });
      });

      winEl.querySelector('#auto-cancel-btn')?.addEventListener('click', () => {
        feedbackBanner = null;
        setTab('dashboard');
      });

      winEl.querySelector('#auto-test-draft-btn')?.addEventListener('click', async () => {
        if (!draft.actions.length) {
          feedbackBanner = { tone: 'error', text: 'Add at least one action before testing.' };
          renderPane();
          return;
        }
        const tempRoutine: AutomationRoutine = {
          ...draft,
          id: draft.id || `preview_${Date.now()}`,
          name: draft.name.trim() || 'Draft Preview'
        };
        const log = await automateEngine.executeRoutine(tempRoutine, 'draft_test', true);
        feedbackBanner = {
          tone: log.status === 'success' ? 'success' : 'error',
          text: `${log.status.toUpperCase()}: ${log.details}`
        };
        renderPane();
      });

      winEl.querySelector('#auto-save-btn')?.addEventListener('click', () => {
        if (!draft.name.trim()) {
          feedbackBanner = { tone: 'error', text: 'Please enter a routine name.' };
          renderPane();
          return;
        }
        if (!draft.actions.length) {
          feedbackBanner = { tone: 'error', text: 'Add at least one action.' };
          renderPane();
          return;
        }
        automateEngine.saveRoutine({
          id: draft.id || undefined,
          name: draft.name.trim(),
          description: draft.description?.trim(),
          enabled: draft.enabled,
          trigger: draft.trigger,
          conditions: draft.conditions,
          actions: draft.actions,
          lastStatus: draft.lastStatus
        });
        feedbackBanner = { tone: 'success', text: `Saved routine "${draft.name.trim()}".` };
        draft = createBlankDraft();
        setTab('dashboard');
      });

      winEl.querySelectorAll('.auto-use-tpl-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.tplIdx);
          const tpl = TEMPLATES[idx];
          if (!tpl) return;
          draft = {
            ...structuredClone(tpl.routine),
            id: '',
            runCount: 0,
            lastRunAt: null,
            createdAt: Date.now(),
            updatedAt: Date.now()
          };
          feedbackBanner = { tone: 'info', text: `Loaded "${tpl.title}". Review and save to activate.` };
          setTab('builder');
        });
      });

      winEl.querySelector('#auto-clear-logs-btn')?.addEventListener('click', () => {
        automateEngine.clearLogs();
        renderPane();
      });
    };

    winEl.querySelectorAll('.auto-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        feedbackBanner = null;
        setTab((btn as HTMLElement).dataset.autoTab as AutomateTab);
      });
    });

    const onUpdated = () => {
      if (activeTab === 'dashboard' || activeTab === 'history') renderPane();
      else updateSidebarStats();
    };
    window.addEventListener('mashos_automate_updated', onUpdated);

    renderPane();
  }
};
