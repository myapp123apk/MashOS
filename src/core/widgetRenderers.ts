// MashOS Widget Engine — Interactive Widget Content Renderers
// Covers ATLAS AI Quick Chat system widget + all 14 MashOS Widget Collection widgets

import { escapeHTML } from './utils.ts';
import type { DesktopWidget, WidgetPermissions } from './widgetCatalog.ts';
import { convertUnitValue, UNIT_DOMAINS, type UnitDomain } from './widgetMath.ts';

export interface WidgetThemeTokens {
  isLight: boolean;
  textPrimary: string;
  textMuted: string;
  surfaceSubtle: string;
  surfaceInput: string;
  surfaceBtn: string;
  borderSubtle: string;
}

export function getWidgetThemeTokens(effectiveTheme: string): WidgetThemeTokens {
  const isLight = effectiveTheme === 'light';
  return {
    isLight,
    textPrimary: isLight ? 'text-slate-900' : 'text-white',
    textMuted: isLight ? 'text-slate-500' : 'text-slate-400',
    surfaceSubtle: isLight ? 'bg-slate-900/[0.05]' : 'bg-white/[0.07]',
    surfaceInput: isLight
      ? 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
      : 'bg-white/10 border-white/15 text-white placeholder-slate-400',
    surfaceBtn: isLight
      ? 'bg-slate-200/80 hover:bg-slate-300/80 text-slate-900'
      : 'bg-white/10 hover:bg-white/20 text-white',
    borderSubtle: isLight ? 'border-slate-900/10' : 'border-white/10'
  };
}

export function formatStopwatchMs(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const cs = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function formatCountdownSec(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function computeHabitStreak(dates: string[]): number {
  if (!Array.isArray(dates) || dates.length === 0) return 0;
  const set = new Set(dates);
  let streak = 0;
  const cur = new Date();
  const today = todayIsoDate();
  if (!set.has(today)) {
    cur.setDate(cur.getDate() - 1);
  }
  for (let i = 0; i < 365; i++) {
    const key = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
    if (set.has(key)) {
      streak++;
      cur.setDate(cur.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

function renderPermissionBlocked(wid: string, permName: string, reason: string, t: WidgetThemeTokens): string {
  return `
    <div class="py-5 px-2 text-center space-y-2.5">
      <div class="w-9 h-9 mx-auto rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
        <i data-lucide="shield-alert" class="w-4 h-4"></i>
      </div>
      <div class="text-xs font-semibold ${t.textPrimary}">${escapeHTML(permName)} Disabled</div>
      <p class="text-[11px] ${t.textMuted} leading-relaxed">${escapeHTML(reason)}</p>
      <button type="button" data-widget-id="${escapeHTML(wid)}" onclick="window.DesktopWidgetMgr.openEnginePermissions()"
        class="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold transition cursor-pointer">
        Manage Permissions
      </button>
    </div>
  `;
}

// --- ATLAS AI Quick Chat System Widget ---
export function renderAtlasQuickChatHtml(w: DesktopWidget, t: WidgetThemeTokens, perms: WidgetPermissions): string {
  if (!perms.aiAccess) {
    return renderPermissionBlocked(w.id, 'AI Assistant Access', 'Allow ATLAS AI access in Widget Engine Permissions to chat from your desktop.', t);
  }
  const safeId = escapeHTML(w.id);
  const history: Array<{ role: 'user' | 'assistant'; text: string }> = Array.isArray(w.data?.messages) ? w.data.messages : [];
  const busy = Boolean(w.data?.loading);

  return `
    <div class="space-y-2.5">
      <div id="atlas-qw-feed-${safeId}" class="max-h-44 overflow-y-auto space-y-2 pr-1 text-xs">
        ${history.length === 0 ? `
          <div class="p-2.5 rounded-2xl ${t.surfaceSubtle} border ${t.borderSubtle} space-y-1">
            <div class="font-semibold ${t.textPrimary} flex items-center gap-1.5">
              <i data-lucide="sparkles" class="w-3.5 h-3.5 text-violet-400"></i>
              <span>ATLAS Quick Chat</span>
            </div>
            <p class="text-[11px] ${t.textMuted} leading-relaxed">Ask questions, summarize files, or run quick MashOS commands right from the desktop.</p>
          </div>
        ` : history.slice(-6).map((msg) => `
          <div class="p-2 rounded-xl ${
            msg.role === 'user'
              ? 'bg-indigo-600/25 border border-indigo-400/25 ml-4'
              : `${t.surfaceSubtle} border ${t.borderSubtle} mr-2`
          }">
            <div class="text-[9px] font-semibold uppercase tracking-wider ${msg.role === 'user' ? 'text-indigo-300' : 'text-violet-400'} mb-0.5">
              ${msg.role === 'user' ? 'You' : 'ATLAS'}
            </div>
            <div class="text-[11px] leading-relaxed whitespace-pre-wrap break-words ${t.textPrimary}">${escapeHTML(msg.text)}</div>
          </div>
        `).join('')}
        ${busy ? `
          <div class="p-2 rounded-xl ${t.surfaceSubtle} border ${t.borderSubtle} flex items-center gap-2 text-[11px] ${t.textMuted}">
            <span class="w-3 h-3 rounded-full border-2 border-violet-400 border-t-transparent animate-spin"></span>
            <span>Thinking...</span>
          </div>
        ` : ''}
      </div>

      <form onsubmit="window.DesktopWidgetMgr.submitAtlasQuickChat(event, '${safeId}')" class="flex items-center gap-1.5">
        <input id="atlas-qw-input-${safeId}" type="text" placeholder="Ask ATLAS anything..." ${busy ? 'disabled' : ''}
          class="flex-1 h-8 px-2.5 rounded-xl border text-xs outline-none focus:border-violet-400 ${t.surfaceInput}" />
        <button type="submit" ${busy ? 'disabled' : ''}
          class="h-8 px-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer flex items-center justify-center shrink-0"
          title="Send to ATLAS">
          <i data-lucide="send" class="w-3.5 h-3.5"></i>
        </button>
      </form>

      <div class="flex items-center justify-between pt-1 border-t ${t.borderSubtle} text-[10px]">
        <button type="button" onclick="window.MashCore.apps.open('atlas')"
          class="text-violet-400 hover:underline font-semibold cursor-pointer flex items-center gap-1">
          <i data-lucide="external-link" class="w-3 h-3"></i>
          <span>Open Full ATLAS</span>
        </button>
        ${history.length > 0 ? `
          <button type="button" onclick="window.DesktopWidgetMgr.clearAtlasQuickChat('${safeId}')"
            class="${t.textMuted} hover:${t.textPrimary} cursor-pointer">
            Clear Chat
          </button>
        ` : `<span class="${t.textMuted}">System AI Widget</span>`}
      </div>
    </div>
  `;
}

// --- 1. Calculator Widget ---
export function renderCalculatorWidgetHtml(w: DesktopWidget, t: WidgetThemeTokens): string {
  const safeId = escapeHTML(w.id);
  const expr = String(w.data?.expr ?? '');
  const result = String(w.data?.result ?? '0');
  const history: Array<{ expr: string; res: string }> = Array.isArray(w.data?.history) ? w.data.history : [];
  const showHistory = Boolean(w.data?.showHistory);

  const keys = [
    ['C', 'clear', 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/35'],
    ['⌫', 'back', t.surfaceBtn],
    ['%', '%', t.surfaceBtn],
    ['÷', '/', 'bg-sky-500/25 text-sky-300 hover:bg-sky-500/40'],
    ['7', '7', t.surfaceBtn],
    ['8', '8', t.surfaceBtn],
    ['9', '9', t.surfaceBtn],
    ['×', '*', 'bg-sky-500/25 text-sky-300 hover:bg-sky-500/40'],
    ['4', '4', t.surfaceBtn],
    ['5', '5', t.surfaceBtn],
    ['6', '6', t.surfaceBtn],
    ['−', '-', 'bg-sky-500/25 text-sky-300 hover:bg-sky-500/40'],
    ['1', '1', t.surfaceBtn],
    ['2', '2', t.surfaceBtn],
    ['3', '3', t.surfaceBtn],
    ['+', '+', 'bg-sky-500/25 text-sky-300 hover:bg-sky-500/40'],
    ['(', '(', t.surfaceBtn],
    ['0', '0', t.surfaceBtn],
    ['.', '.', t.surfaceBtn],
    ['=', 'eval', 'bg-sky-600 hover:bg-sky-500 text-white font-bold']
  ];

  return `
    <div class="space-y-2">
      <div class="p-2.5 rounded-2xl ${t.surfaceSubtle} border ${t.borderSubtle} text-right">
        <div class="flex items-center justify-between text-[10px] ${t.textMuted} mb-1">
          <button type="button" onclick="window.DesktopWidgetMgr.toggleCalcHistory('${safeId}')"
            class="px-1.5 py-0.5 rounded-md ${t.surfaceBtn} text-[10px] cursor-pointer flex items-center gap-1">
            <i data-lucide="history" class="w-3 h-3"></i>
            <span>${showHistory ? 'Keypad' : `History (${history.length})`}</span>
          </button>
          <span class="font-mono truncate max-w-[140px]">${escapeHTML(expr || 'Ready')}</span>
        </div>
        <div class="text-2xl font-bold font-mono tabular-nums truncate ${t.textPrimary}">${escapeHTML(result)}</div>
      </div>

      ${showHistory ? `
        <div class="max-h-48 overflow-y-auto space-y-1.5 pr-0.5">
          ${history.length === 0 ? `<div class="py-6 text-center text-[11px] ${t.textMuted}">No calculations yet</div>` : history.slice(0, 10).map((h, i) => `
            <button type="button" onclick="window.DesktopWidgetMgr.reuseCalcHistory('${safeId}', ${i})"
              class="w-full text-left px-2.5 py-1.5 rounded-xl ${t.surfaceSubtle} hover:bg-sky-500/15 border ${t.borderSubtle} transition cursor-pointer flex items-center justify-between gap-2 text-xs">
              <span class="font-mono ${t.textMuted} truncate">${escapeHTML(h.expr)}</span>
              <span class="font-mono font-bold ${t.textPrimary} tabular-nums shrink-0">= ${escapeHTML(h.res)}</span>
            </button>
          `).join('')}
        </div>
      ` : `
        <div class="grid grid-cols-4 gap-1.5">
          ${keys.map(([label, val, cls]) => `
            <button type="button" onclick="window.DesktopWidgetMgr.pressCalcKey('${safeId}', '${escapeHTML(val)}', false)"
              class="h-8 rounded-xl text-xs font-semibold transition active:scale-95 cursor-pointer ${cls}">
              ${escapeHTML(label)}
            </button>
          `).join('')}
        </div>
      `}
    </div>
  `;
}

// --- 2. Scientific Calculator Widget ---
export function renderScientificCalculatorWidgetHtml(w: DesktopWidget, t: WidgetThemeTokens): string {
  const safeId = escapeHTML(w.id);
  const expr = String(w.data?.expr ?? '');
  const result = String(w.data?.result ?? '0');
  const angleMode: 'DEG' | 'RAD' = w.data?.angleMode === 'RAD' ? 'RAD' : 'DEG';
  const history: Array<{ expr: string; res: string }> = Array.isArray(w.data?.history) ? w.data.history : [];

  const sciButtons: Array<[string, string, string]> = [
    ['sin', 'sin(', t.surfaceSubtle],
    ['cos', 'cos(', t.surfaceSubtle],
    ['tan', 'tan(', t.surfaceSubtle],
    ['ln', 'ln(', t.surfaceSubtle],
    ['log', 'log(', t.surfaceSubtle],
    ['√', 'sqrt(', t.surfaceSubtle],
    ['x²', '^2', t.surfaceSubtle],
    ['xʸ', '^', t.surfaceSubtle],
    ['π', 'pi', t.surfaceSubtle],
    ['e', 'e', t.surfaceSubtle],
    ['(', '(', t.surfaceBtn],
    [')', ')', t.surfaceBtn],
    ['Ans', 'Ans', t.surfaceBtn],
    ['⌫', 'back', t.surfaceBtn],
    ['C', 'clear', 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/35'],
    ['7', '7', t.surfaceBtn],
    ['8', '8', t.surfaceBtn],
    ['9', '9', t.surfaceBtn],
    ['÷', '/', 'bg-indigo-500/25 text-indigo-300 hover:bg-indigo-500/40'],
    ['!', '!', t.surfaceSubtle],
    ['4', '4', t.surfaceBtn],
    ['5', '5', t.surfaceBtn],
    ['6', '6', t.surfaceBtn],
    ['×', '*', 'bg-indigo-500/25 text-indigo-300 hover:bg-indigo-500/40'],
    ['abs', 'abs(', t.surfaceSubtle],
    ['1', '1', t.surfaceBtn],
    ['2', '2', t.surfaceBtn],
    ['3', '3', t.surfaceBtn],
    ['−', '-', 'bg-indigo-500/25 text-indigo-300 hover:bg-indigo-500/40'],
    ['1/x', '1/(', t.surfaceSubtle],
    ['0', '0', t.surfaceBtn],
    ['.', '.', t.surfaceBtn],
    ['%', '%', t.surfaceBtn],
    ['+', '+', 'bg-indigo-500/25 text-indigo-300 hover:bg-indigo-500/40'],
    ['=', 'eval', 'bg-indigo-600 hover:bg-indigo-500 text-white font-bold']
  ];

  return `
    <div class="space-y-2">
      <div class="p-2.5 rounded-2xl ${t.surfaceSubtle} border ${t.borderSubtle}">
        <div class="flex items-center justify-between text-[10px] mb-1">
          <button type="button" onclick="window.DesktopWidgetMgr.toggleSciAngleMode('${safeId}')"
            class="px-2 py-0.5 rounded-md bg-indigo-600/30 text-indigo-300 font-mono font-bold cursor-pointer">
            ${angleMode}
          </button>
          <span class="font-mono ${t.textMuted} truncate max-w-[190px]">${escapeHTML(expr || (history[0] ? `Prev: ${history[0].res}` : 'Scientific'))}</span>
        </div>
        <div class="text-2xl font-bold font-mono tabular-nums text-right truncate ${t.textPrimary}">${escapeHTML(result)}</div>
      </div>

      <div class="grid grid-cols-5 gap-1">
        ${sciButtons.map(([label, val, cls]) => `
          <button type="button" onclick="window.DesktopWidgetMgr.pressCalcKey('${safeId}', '${escapeHTML(val)}', true)"
            class="h-7 rounded-lg text-[11px] font-semibold transition active:scale-95 cursor-pointer border ${t.borderSubtle} ${cls}">
            ${escapeHTML(label)}
          </button>
        `).join('')}
      </div>
    </div>
  `;
}

// --- 3. Unit Converter Widget ---
export function renderUnitConverterWidgetHtml(w: DesktopWidget, t: WidgetThemeTokens): string {
  const safeId = escapeHTML(w.id);
  const domain: UnitDomain = (w.data?.domain && UNIT_DOMAINS[w.data.domain as UnitDomain]) ? w.data.domain : 'length';
  const units = UNIT_DOMAINS[domain].units;
  const fromUnit = units.some((u) => u.id === w.data?.from) ? String(w.data.from) : units[0].id;
  const toUnit = units.some((u) => u.id === w.data?.to) ? String(w.data.to) : (units[1]?.id || units[0].id);
  const rawVal = w.data?.value ?? '1';
  const numVal = Number(rawVal);
  const converted = Number.isFinite(numVal) ? convertUnitValue(domain, numVal, fromUnit, toUnit) : 0;
  const formattedOut = Number.isFinite(converted)
    ? (Math.abs(converted) < 1e-6 && converted !== 0 ? converted.toExponential(4) : String(Number(converted.toPrecision(8))))
    : '0';

  const domains: UnitDomain[] = ['length', 'weight', 'temperature', 'speed', 'volume'];

  return `
    <div class="space-y-2.5 text-xs">
      <div class="grid grid-cols-5 gap-1">
        ${domains.map((d) => `
          <button type="button" onclick="window.DesktopWidgetMgr.setUnitDomain('${safeId}', '${d}')"
            class="py-1 rounded-lg text-[10px] font-semibold transition cursor-pointer ${
              domain === d ? 'bg-teal-600 text-white' : `${t.surfaceBtn}`
            }">
            ${UNIT_DOMAINS[d].label}
          </button>
        `).join('')}
      </div>

      <div class="space-y-1.5">
        <div class="flex items-center gap-1.5">
          <input type="number" step="any" value="${escapeHTML(String(rawVal))}"
            oninput="window.DesktopWidgetMgr.updateUnitField('${safeId}', 'value', this.value)"
            class="w-24 h-8 px-2 rounded-xl border text-xs font-mono tabular-nums outline-none focus:border-teal-400 ${t.surfaceInput}" />
          <select onchange="window.DesktopWidgetMgr.updateUnitField('${safeId}', 'from', this.value)"
            class="flex-1 h-8 px-2 rounded-xl border text-xs outline-none ${t.surfaceInput}">
            ${units.map((u) => `<option value="${escapeHTML(u.id)}" class="bg-slate-900 text-white" ${u.id === fromUnit ? 'selected' : ''}>${escapeHTML(u.label)}</option>`).join('')}
          </select>
        </div>

        <div class="flex items-center justify-center">
          <button type="button" onclick="window.DesktopWidgetMgr.swapUnits('${safeId}')"
            class="px-2.5 py-0.5 rounded-lg ${t.surfaceBtn} text-[10px] font-medium flex items-center gap-1 cursor-pointer">
            <i data-lucide="arrow-up-down" class="w-3 h-3 text-teal-400"></i>
            <span>Swap Units</span>
          </button>
        </div>

        <div class="flex items-center gap-1.5">
          <div id="unit-out-${safeId}" class="w-24 h-8 px-2 rounded-xl ${t.surfaceSubtle} border ${t.borderSubtle} flex items-center font-mono font-bold tabular-nums text-teal-400 truncate">
            ${escapeHTML(formattedOut)}
          </div>
          <select onchange="window.DesktopWidgetMgr.updateUnitField('${safeId}', 'to', this.value)"
            class="flex-1 h-8 px-2 rounded-xl border text-xs outline-none ${t.surfaceInput}">
            ${units.map((u) => `<option value="${escapeHTML(u.id)}" class="bg-slate-900 text-white" ${u.id === toUnit ? 'selected' : ''}>${escapeHTML(u.label)}</option>`).join('')}
          </select>
        </div>
      </div>
    </div>
  `;
}

// --- 4. Stopwatch Widget ---
export function renderStopwatchWidgetHtml(w: DesktopWidget, t: WidgetThemeTokens): string {
  const safeId = escapeHTML(w.id);
  const running = Boolean(w.data?.running);
  const baseMs = Number(w.data?.elapsedMs || 0);
  const startedAt = Number(w.data?.startedAt || 0);
  const liveMs = running && startedAt > 0 ? baseMs + Math.max(0, Date.now() - startedAt) : baseMs;
  const laps: number[] = Array.isArray(w.data?.laps) ? w.data.laps : [];

  return `
    <div class="space-y-2.5">
      <div class="p-3 rounded-2xl ${t.surfaceSubtle} border ${t.borderSubtle} text-center">
        <div id="stopwatch-val-${safeId}" class="text-3xl font-extrabold font-mono tabular-nums tracking-tight ${t.textPrimary}">
          ${formatStopwatchMs(liveMs)}
        </div>
        <div class="text-[10px] ${t.textMuted} mt-0.5">${running ? 'Running' : liveMs > 0 ? 'Paused' : 'Ready'}</div>
      </div>

      <div class="grid grid-cols-3 gap-1.5">
        <button type="button" onclick="window.DesktopWidgetMgr.toggleStopwatch('${safeId}')"
          class="py-1.5 rounded-xl text-xs font-semibold text-white transition cursor-pointer ${running ? 'bg-amber-600 hover:bg-amber-500' : 'bg-cyan-600 hover:bg-cyan-500'}">
          ${running ? 'Pause' : 'Start'}
        </button>
        <button type="button" onclick="window.DesktopWidgetMgr.lapStopwatch('${safeId}')"
          class="py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${t.surfaceBtn}">
          Lap
        </button>
        <button type="button" onclick="window.DesktopWidgetMgr.resetStopwatch('${safeId}')"
          class="py-1.5 rounded-xl text-xs font-semibold bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 transition cursor-pointer">
          Reset
        </button>
      </div>

      <div class="max-h-24 overflow-y-auto space-y-1 pr-0.5 text-[11px]">
        ${laps.length === 0 ? `<div class="text-center ${t.textMuted} py-1">No laps recorded</div>` : laps.map((lapMs, idx) => {
          const lapNum = laps.length - idx;
          return `
            <div class="px-2 py-1 rounded-lg ${t.surfaceSubtle} flex items-center justify-between font-mono tabular-nums">
              <span class="${t.textMuted}">Lap ${lapNum}</span>
              <span class="${t.textPrimary} font-semibold">${formatStopwatchMs(lapMs)}</span>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

// --- 5. Countdown Timer Widget ---
export function renderCountdownWidgetHtml(w: DesktopWidget, t: WidgetThemeTokens): string {
  const safeId = escapeHTML(w.id);
  const running = Boolean(w.data?.running);
  const totalSec = Math.max(1, Number(w.data?.totalSec || 300));
  const remSec = running && w.data?.endAt
    ? Math.max(0, Math.ceil((Number(w.data.endAt) - Date.now()) / 1000))
    : Math.max(0, Number(w.data?.remainingSec ?? totalSec));
  const pct = Math.max(0, Math.min(100, Math.round((remSec / totalSec) * 100)));

  return `
    <div class="space-y-2.5">
      <div class="p-3 rounded-2xl ${t.surfaceSubtle} border ${t.borderSubtle} text-center space-y-2">
        <div id="countdown-val-${safeId}" class="text-3xl font-extrabold font-mono tabular-nums ${remSec === 0 ? 'text-rose-400' : t.textPrimary}">
          ${formatCountdownSec(remSec)}
        </div>
        <div class="h-1.5 w-full rounded-full ${t.isLight ? 'bg-slate-200' : 'bg-white/10'} overflow-hidden">
          <div id="countdown-bar-${safeId}" class="h-full bg-amber-400 transition-all duration-300" style="width:${pct}%"></div>
        </div>
      </div>

      <div class="grid grid-cols-4 gap-1">
        ${[60, 300, 600, 1500].map((sec) => `
          <button type="button" onclick="window.DesktopWidgetMgr.setCountdownPreset('${safeId}', ${sec})"
            class="py-1 rounded-lg text-[10px] font-semibold transition cursor-pointer ${t.surfaceBtn}">
            ${Math.round(sec / 60)}m
          </button>
        `).join('')}
      </div>

      <div class="flex items-center gap-1.5">
        <input id="cd-min-${safeId}" type="number" min="0" max="999" placeholder="Min" value="${Math.floor(totalSec / 60)}"
          class="w-16 h-7 px-2 rounded-lg border text-xs font-mono text-center outline-none ${t.surfaceInput}" />
        <span class="${t.textMuted} text-xs">:</span>
        <input id="cd-sec-${safeId}" type="number" min="0" max="59" placeholder="Sec" value="${totalSec % 60}"
          class="w-16 h-7 px-2 rounded-lg border text-xs font-mono text-center outline-none ${t.surfaceInput}" />
        <button type="button" onclick="window.DesktopWidgetMgr.applyCustomCountdown('${safeId}')"
          class="flex-1 h-7 rounded-lg text-[11px] font-semibold ${t.surfaceBtn} cursor-pointer">
          Set
        </button>
      </div>

      <div class="grid grid-cols-2 gap-1.5">
        <button type="button" onclick="window.DesktopWidgetMgr.toggleCountdown('${safeId}')"
          class="py-1.5 rounded-xl text-xs font-semibold text-white transition cursor-pointer ${running ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-600 hover:bg-emerald-500'}">
          ${running ? 'Pause' : 'Start'}
        </button>
        <button type="button" onclick="window.DesktopWidgetMgr.resetCountdown('${safeId}')"
          class="py-1.5 rounded-xl text-xs font-semibold ${t.surfaceBtn} cursor-pointer">
          Reset
        </button>
      </div>
    </div>
  `;
}

// --- 6. Pomodoro Focus Timer Widget ---
export function renderPomodoroWidgetHtml(w: DesktopWidget, t: WidgetThemeTokens): string {
  const safeId = escapeHTML(w.id);
  const mode: 'work' | 'short' | 'long' = w.data?.mode === 'short' || w.data?.mode === 'long' ? w.data.mode : 'work';
  const running = Boolean(w.data?.running);
  const cycles = Number(w.data?.cycles || 0);
  const durationMap = { work: 1500, short: 300, long: 900 };
  const totalSec = durationMap[mode];
  const remSec = running && w.data?.endAt
    ? Math.max(0, Math.ceil((Number(w.data.endAt) - Date.now()) / 1000))
    : Math.max(0, Number(w.data?.remainingSec ?? totalSec));
  const pct = Math.max(0, Math.min(100, Math.round((remSec / totalSec) * 100)));

  return `
    <div class="space-y-2.5">
      <div class="grid grid-cols-3 gap-1">
        <button type="button" onclick="window.DesktopWidgetMgr.setPomodoroMode('${safeId}', 'work')"
          class="py-1 rounded-lg text-[10px] font-semibold transition cursor-pointer ${mode === 'work' ? 'bg-rose-600 text-white' : t.surfaceBtn}">
          Focus 25m
        </button>
        <button type="button" onclick="window.DesktopWidgetMgr.setPomodoroMode('${safeId}', 'short')"
          class="py-1 rounded-lg text-[10px] font-semibold transition cursor-pointer ${mode === 'short' ? 'bg-emerald-600 text-white' : t.surfaceBtn}">
          Short 5m
        </button>
        <button type="button" onclick="window.DesktopWidgetMgr.setPomodoroMode('${safeId}', 'long')"
          class="py-1 rounded-lg text-[10px] font-semibold transition cursor-pointer ${mode === 'long' ? 'bg-sky-600 text-white' : t.surfaceBtn}">
          Long 15m
        </button>
      </div>

      <div class="p-3 rounded-2xl ${t.surfaceSubtle} border ${t.borderSubtle} text-center space-y-2">
        <div id="pomodoro-val-${safeId}" class="text-3xl font-extrabold font-mono tabular-nums ${t.textPrimary}">
          ${formatCountdownSec(remSec)}
        </div>
        <div class="h-1.5 w-full rounded-full ${t.isLight ? 'bg-slate-200' : 'bg-white/10'} overflow-hidden">
          <div id="pomodoro-bar-${safeId}" class="h-full ${mode === 'work' ? 'bg-rose-500' : mode === 'short' ? 'bg-emerald-400' : 'bg-sky-400'} transition-all duration-300" style="width:${pct}%"></div>
        </div>
        <div class="text-[10px] ${t.textMuted} tabular-nums">Completed Focus Cycles: <strong class="${t.textPrimary}">${cycles}</strong></div>
      </div>

      <div class="grid grid-cols-2 gap-1.5">
        <button type="button" onclick="window.DesktopWidgetMgr.togglePomodoro('${safeId}')"
          class="py-1.5 rounded-xl text-xs font-semibold text-white transition cursor-pointer ${running ? 'bg-amber-600 hover:bg-amber-500' : 'bg-rose-600 hover:bg-rose-500'}">
          ${running ? 'Pause' : 'Start Session'}
        </button>
        <button type="button" onclick="window.DesktopWidgetMgr.resetPomodoro('${safeId}')"
          class="py-1.5 rounded-xl text-xs font-semibold ${t.surfaceBtn} cursor-pointer">
          Reset
        </button>
      </div>
    </div>
  `;
}

// --- 7. To-Do List Widget ---
export function renderTodoListWidgetHtml(w: DesktopWidget, t: WidgetThemeTokens): string {
  const safeId = escapeHTML(w.id);
  const items: Array<{ id: string; text: string; priority: 'high' | 'medium' | 'low'; done: boolean }> =
    Array.isArray(w.data?.items) ? w.data.items : [];
  const editingId = w.data?.editingId || null;

  const priorityBadge: Record<string, string> = {
    high: 'text-rose-400',
    medium: 'text-amber-400',
    low: 'text-sky-400'
  };

  return `
    <div class="space-y-2.5 text-xs">
      <form onsubmit="window.DesktopWidgetMgr.addTodoItem(event, '${safeId}')" class="flex items-center gap-1.5">
        <input id="todo-input-${safeId}" type="text" placeholder="Add task..." required
          class="flex-1 h-7 px-2.5 rounded-xl border text-xs outline-none focus:border-sky-400 ${t.surfaceInput}" />
        <select id="todo-prio-${safeId}" class="h-7 px-1.5 rounded-xl border text-[10px] outline-none ${t.surfaceInput}">
          <option value="high" class="bg-slate-900 text-white">High</option>
          <option value="medium" class="bg-slate-900 text-white" selected>Med</option>
          <option value="low" class="bg-slate-900 text-white">Low</option>
        </select>
        <button type="submit" class="h-7 px-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer">Add</button>
      </form>

      <div class="max-h-48 overflow-y-auto space-y-1.5 pr-0.5">
        ${items.length === 0 ? `<div class="py-5 text-center text-[11px] ${t.textMuted}">No tasks yet. Add your first task above.</div>` : items.map((item) => `
          <div class="p-2 rounded-xl ${t.surfaceSubtle} border ${t.borderSubtle} flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <button type="button" onclick="window.DesktopWidgetMgr.toggleTodoItem('${safeId}', '${escapeHTML(item.id)}')"
                class="w-4 h-4 rounded-md border flex items-center justify-center shrink-0 cursor-pointer ${item.done ? 'bg-emerald-500 border-emerald-400 text-white' : `border-white/30 ${t.textMuted}`}">
                ${item.done ? '<i data-lucide="check" class="w-3 h-3"></i>' : ''}
              </button>
              ${editingId === item.id ? `
                <input id="todo-edit-${safeId}-${escapeHTML(item.id)}" type="text" value="${escapeHTML(item.text)}"
                  onkeydown="if(event.key==='Enter'){window.DesktopWidgetMgr.saveTodoEdit('${safeId}','${escapeHTML(item.id)}',this.value);}"
                  class="flex-1 h-6 px-1.5 rounded-lg border text-xs outline-none ${t.surfaceInput}" />
              ` : `
                <span class="truncate ${item.done ? `line-through ${t.textMuted}` : t.textPrimary}">${escapeHTML(item.text)}</span>
              `}
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <span class="text-[10px] font-semibold uppercase ${priorityBadge[item.priority] || priorityBadge.medium}">${escapeHTML(item.priority)}</span>
              ${editingId === item.id ? `
                <button type="button" onclick="window.DesktopWidgetMgr.saveTodoEdit('${safeId}', '${escapeHTML(item.id)}', document.getElementById('todo-edit-${safeId}-${escapeHTML(item.id)}')?.value || '')"
                  class="p-1 rounded-md hover:bg-emerald-500/20 text-emerald-400 cursor-pointer" title="Save">
                  <i data-lucide="check" class="w-3 h-3"></i>
                </button>
              ` : `
                <button type="button" onclick="window.DesktopWidgetMgr.startTodoEdit('${safeId}', '${escapeHTML(item.id)}')"
                  class="p-1 rounded-md hover:bg-white/10 ${t.textMuted} cursor-pointer" title="Edit">
                  <i data-lucide="pencil" class="w-3 h-3"></i>
                </button>
              `}
              <button type="button" onclick="window.DesktopWidgetMgr.deleteTodoItem('${safeId}', '${escapeHTML(item.id)}')"
                class="p-1 rounded-md hover:bg-rose-500/20 text-rose-400 cursor-pointer" title="Delete">
                <i data-lucide="trash-2" class="w-3 h-3"></i>
              </button>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

// --- 8. Habit Tracker Widget ---
export function renderHabitTrackerWidgetHtml(w: DesktopWidget, t: WidgetThemeTokens): string {
  const safeId = escapeHTML(w.id);
  const today = todayIsoDate();
  const habits: Array<{ id: string; name: string; dates: string[] }> = Array.isArray(w.data?.habits) ? w.data.habits : [];

  return `
    <div class="space-y-2.5 text-xs">
      <form onsubmit="window.DesktopWidgetMgr.addHabitItem(event, '${safeId}')" class="flex items-center gap-1.5">
        <input id="habit-input-${safeId}" type="text" placeholder="New daily habit..." required
          class="flex-1 h-7 px-2.5 rounded-xl border text-xs outline-none focus:border-emerald-400 ${t.surfaceInput}" />
        <button type="submit" class="h-7 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer">Add</button>
      </form>

      <div class="max-h-48 overflow-y-auto space-y-1.5 pr-0.5">
        ${habits.length === 0 ? `<div class="py-5 text-center text-[11px] ${t.textMuted}">Track daily habits and build streaks.</div>` : habits.map((h) => {
          const doneToday = Array.isArray(h.dates) && h.dates.includes(today);
          const streak = computeHabitStreak(h.dates || []);
          return `
            <div class="p-2 rounded-xl ${t.surfaceSubtle} border ${t.borderSubtle} flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <button type="button" onclick="window.DesktopWidgetMgr.toggleHabitToday('${safeId}', '${escapeHTML(h.id)}')"
                  class="w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 cursor-pointer ${doneToday ? 'bg-emerald-500 border-emerald-400 text-white' : `border-white/25 ${t.textMuted}`}">
                  ${doneToday ? '<i data-lucide="check" class="w-3.5 h-3.5"></i>' : ''}
                </button>
                <div class="min-w-0">
                  <div class="font-medium truncate ${t.textPrimary}">${escapeHTML(h.name)}</div>
                  <div class="text-[10px] ${t.textMuted} tabular-nums">${streak} day streak · ${h.dates?.length || 0} total</div>
                </div>
              </div>
              <button type="button" onclick="window.DesktopWidgetMgr.deleteHabitItem('${safeId}', '${escapeHTML(h.id)}')"
                class="p-1 rounded-md hover:bg-rose-500/20 text-rose-400 cursor-pointer shrink-0" title="Remove habit">
                <i data-lucide="x" class="w-3.5 h-3.5"></i>
              </button>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

// --- 9. Daily Goals Tracker Widget ---
export function renderDailyGoalsWidgetHtml(w: DesktopWidget, t: WidgetThemeTokens): string {
  const safeId = escapeHTML(w.id);
  const goals: Array<{ id: string; title: string; done: boolean }> = Array.isArray(w.data?.goals) ? w.data.goals : [];
  const completedCount = goals.filter((g) => g.done).length;
  const pct = goals.length > 0 ? Math.round((completedCount / goals.length) * 100) : 0;

  return `
    <div class="space-y-2.5 text-xs">
      <div class="p-2.5 rounded-2xl ${t.surfaceSubtle} border ${t.borderSubtle} space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="font-semibold ${t.textPrimary}">Today's Progress</span>
          <span class="font-mono font-bold text-pink-400 tabular-nums">${pct}% (${completedCount}/${goals.length})</span>
        </div>
        <div class="h-2 w-full rounded-full ${t.isLight ? 'bg-slate-200' : 'bg-white/10'} overflow-hidden">
          <div class="h-full bg-pink-500 transition-all duration-300" style="width:${pct}%"></div>
        </div>
      </div>

      <form onsubmit="window.DesktopWidgetMgr.addDailyGoal(event, '${safeId}')" class="flex items-center gap-1.5">
        <input id="goal-input-${safeId}" type="text" placeholder="Set a daily goal..." required
          class="flex-1 h-7 px-2.5 rounded-xl border text-xs outline-none focus:border-pink-400 ${t.surfaceInput}" />
        <button type="submit" class="h-7 px-2.5 rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-semibold cursor-pointer">Add</button>
      </form>

      <div class="max-h-36 overflow-y-auto space-y-1.5 pr-0.5">
        ${goals.length === 0 ? `<div class="py-4 text-center text-[11px] ${t.textMuted}">No daily goals set yet</div>` : goals.map((g) => `
          <div class="p-2 rounded-xl ${t.surfaceSubtle} border ${t.borderSubtle} flex items-center justify-between gap-2">
            <button type="button" onclick="window.DesktopWidgetMgr.toggleDailyGoal('${safeId}', '${escapeHTML(g.id)}')"
              class="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer">
              <span class="w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${g.done ? 'bg-pink-500 border-pink-400 text-white' : `border-white/30 ${t.textMuted}`}">
                ${g.done ? '<i data-lucide="check" class="w-3 h-3"></i>' : ''}
              </span>
              <span class="truncate ${g.done ? `line-through ${t.textMuted}` : t.textPrimary}">${escapeHTML(g.title)}</span>
            </button>
            <button type="button" onclick="window.DesktopWidgetMgr.deleteDailyGoal('${safeId}', '${escapeHTML(g.id)}')"
              class="p-1 rounded-md hover:bg-rose-500/20 text-rose-400 cursor-pointer shrink-0">
              <i data-lucide="trash-2" class="w-3 h-3"></i>
            </button>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

// --- 10. Study Tracker Widget ---
export function renderStudyTrackerWidgetHtml(w: DesktopWidget, t: WidgetThemeTokens): string {
  const safeId = escapeHTML(w.id);
  const subjects: Array<{ id: string; name: string; targetMins: number; studiedSecs: number }> =
    Array.isArray(w.data?.subjects) ? w.data.subjects : [];
  const activeId: string | null = w.data?.activeSubjectId || null;
  const activeStart = Number(w.data?.activeStartedAt || 0);
  const liveBonusSecs = activeId && activeStart > 0 ? Math.max(0, Math.floor((Date.now() - activeStart) / 1000)) : 0;

  const totalMins = subjects.reduce((sum, s) => {
    const extra = s.id === activeId ? liveBonusSecs : 0;
    return sum + Math.floor((s.studiedSecs + extra) / 60);
  }, 0);

  return `
    <div class="space-y-2.5 text-xs">
      <div class="flex items-center justify-between text-[11px] ${t.textMuted}">
        <span>Total Focused Study</span>
        <span class="font-mono font-bold text-violet-400 tabular-nums">${totalMins} mins</span>
      </div>

      <form onsubmit="window.DesktopWidgetMgr.addStudySubject(event, '${safeId}')" class="flex items-center gap-1.5">
        <input id="study-subj-${safeId}" type="text" placeholder="Subject..." required
          class="flex-1 h-7 px-2.5 rounded-xl border text-xs outline-none focus:border-violet-400 ${t.surfaceInput}" />
        <input id="study-target-${safeId}" type="number" min="10" max="600" value="60" title="Target minutes"
          class="w-14 h-7 px-1.5 rounded-xl border text-xs font-mono text-center outline-none ${t.surfaceInput}" />
        <button type="submit" class="h-7 px-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer">Add</button>
      </form>

      <div class="max-h-44 overflow-y-auto space-y-1.5 pr-0.5">
        ${subjects.length === 0 ? `<div class="py-5 text-center text-[11px] ${t.textMuted}">Add a subject to begin tracking study sessions.</div>` : subjects.map((s) => {
          const isStudying = s.id === activeId;
          const totalSecs = s.studiedSecs + (isStudying ? liveBonusSecs : 0);
          const mins = Math.floor(totalSecs / 60);
          const pct = Math.min(100, Math.round((mins / Math.max(1, s.targetMins)) * 100));
          return `
            <div class="p-2 rounded-xl ${t.surfaceSubtle} border ${t.borderSubtle} space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="font-semibold truncate ${t.textPrimary}">${escapeHTML(s.name)}</div>
                  <div id="study-time-${safeId}-${escapeHTML(s.id)}" class="text-[10px] ${t.textMuted} font-mono tabular-nums">
                    ${formatCountdownSec(totalSecs)} / ${s.targetMins}m (${pct}%)
                  </div>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button type="button" onclick="window.DesktopWidgetMgr.toggleStudySession('${safeId}', '${escapeHTML(s.id)}')"
                    class="px-2 py-1 rounded-lg text-[10px] font-semibold text-white cursor-pointer ${isStudying ? 'bg-amber-600 hover:bg-amber-500' : 'bg-violet-600 hover:bg-violet-500'}">
                    ${isStudying ? 'Stop' : 'Study'}
                  </button>
                  <button type="button" onclick="window.DesktopWidgetMgr.logStudyMinutes('${safeId}', '${escapeHTML(s.id)}', 15)"
                    class="px-1.5 py-1 rounded-lg text-[10px] font-mono ${t.surfaceBtn} cursor-pointer" title="Log 15 mins">+15m</button>
                  <button type="button" onclick="window.DesktopWidgetMgr.deleteStudySubject('${safeId}', '${escapeHTML(s.id)}')"
                    class="p-1 rounded-md hover:bg-rose-500/20 text-rose-400 cursor-pointer" title="Remove">
                    <i data-lucide="x" class="w-3 h-3"></i>
                  </button>
                </div>
              </div>
              <div class="h-1 w-full rounded-full ${t.isLight ? 'bg-slate-200' : 'bg-white/10'} overflow-hidden">
                <div class="h-full bg-violet-500 transition-all duration-300" style="width:${pct}%"></div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

// --- 11. Flashcard Widget ---
export function renderFlashcardsWidgetHtml(w: DesktopWidget, t: WidgetThemeTokens): string {
  const safeId = escapeHTML(w.id);
  const cards: Array<{ id: string; q: string; a: string; mastered: boolean }> =
    Array.isArray(w.data?.cards) ? w.data.cards : [];
  const idx = cards.length > 0 ? Math.max(0, Math.min(cards.length - 1, Number(w.data?.index || 0))) : 0;
  const flipped = Boolean(w.data?.flipped);
  const addMode = Boolean(w.data?.addMode);
  const cur = cards[idx];
  const masteredCount = cards.filter((c) => c.mastered).length;

  return `
    <div class="space-y-2.5 text-xs">
      <div class="flex items-center justify-between text-[11px]">
        <span class="${t.textMuted} tabular-nums">${cards.length > 0 ? `Card ${idx + 1}/${cards.length} · ${masteredCount} mastered` : 'Deck Empty'}</span>
        <button type="button" onclick="window.DesktopWidgetMgr.toggleFlashcardAddMode('${safeId}')"
          class="px-2 py-0.5 rounded-lg bg-purple-600/30 text-purple-300 hover:bg-purple-600/45 text-[10px] font-semibold cursor-pointer">
          ${addMode ? 'Study Mode' : '+ New Card'}
        </button>
      </div>

      ${addMode ? `
        <form onsubmit="window.DesktopWidgetMgr.addFlashcard(event, '${safeId}')" class="space-y-2">
          <input id="fc-q-${safeId}" type="text" placeholder="Question (Front)" required
            class="w-full h-8 px-2.5 rounded-xl border text-xs outline-none focus:border-purple-400 ${t.surfaceInput}" />
          <textarea id="fc-a-${safeId}" placeholder="Answer (Back)" required
            class="w-full h-16 p-2 rounded-xl border text-xs outline-none resize-none focus:border-purple-400 ${t.surfaceInput}"></textarea>
          <button type="submit" class="w-full py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold cursor-pointer">
            Save Flashcard
          </button>
        </form>
      ` : cur ? `
        <button type="button" onclick="window.DesktopWidgetMgr.flipFlashcard('${safeId}')"
          class="w-full min-h-[116px] p-3.5 rounded-2xl ${flipped ? 'bg-purple-600/20 border-purple-400/40' : `${t.surfaceSubtle} ${t.borderSubtle}`} border flex flex-col items-center justify-center text-center space-y-1.5 transition cursor-pointer">
          <span class="text-[9px] font-bold uppercase tracking-wider ${flipped ? 'text-purple-300' : t.textMuted}">
            ${flipped ? 'Answer — Click to flip' : 'Question — Click to reveal'}
          </span>
          <div class="text-sm font-semibold leading-snug ${t.textPrimary} break-words max-w-full">
            ${escapeHTML(flipped ? cur.a : cur.q)}
          </div>
        </button>

        <div class="flex items-center justify-between gap-1.5">
          <button type="button" onclick="window.DesktopWidgetMgr.navFlashcard('${safeId}', -1)"
            class="px-2.5 py-1.5 rounded-xl ${t.surfaceBtn} cursor-pointer">Prev</button>
          <button type="button" onclick="window.DesktopWidgetMgr.toggleFlashcardMastered('${safeId}', '${escapeHTML(cur.id)}')"
            class="flex-1 py-1.5 rounded-xl font-semibold transition cursor-pointer ${cur.mastered ? 'bg-emerald-600 text-white' : t.surfaceBtn}">
            ${cur.mastered ? 'Mastered' : 'Mark Revised'}
          </button>
          <button type="button" onclick="window.DesktopWidgetMgr.navFlashcard('${safeId}', 1)"
            class="px-2.5 py-1.5 rounded-xl ${t.surfaceBtn} cursor-pointer">Next</button>
          <button type="button" onclick="window.DesktopWidgetMgr.deleteFlashcard('${safeId}', '${escapeHTML(cur.id)}')"
            class="p-1.5 rounded-xl hover:bg-rose-500/20 text-rose-400 cursor-pointer" title="Delete Card">
            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      ` : `
        <div class="py-7 text-center space-y-2">
          <p class="text-[11px] ${t.textMuted}">Create Q&amp;A cards to start revising.</p>
          <button type="button" onclick="window.DesktopWidgetMgr.toggleFlashcardAddMode('${safeId}')"
            class="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold cursor-pointer">
            Create First Card
          </button>
        </div>
      `}
    </div>
  `;
}

// --- 12 (13). Budget Planner Widget ---
export function renderBudgetPlannerWidgetHtml(w: DesktopWidget, t: WidgetThemeTokens): string {
  const safeId = escapeHTML(w.id);
  const limit = Math.max(1, Number(w.data?.limit ?? 500));
  const expenses: Array<{ id: string; title: string; amount: number }> =
    Array.isArray(w.data?.expenses) ? w.data.expenses : [];
  const spent = expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const remaining = limit - spent;
  const pct = Math.min(100, Math.round((spent / limit) * 100));
  const barColor = remaining < 0 ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-400' : 'bg-emerald-500';

  return `
    <div class="space-y-2.5 text-xs">
      <div class="p-2.5 rounded-2xl ${t.surfaceSubtle} border ${t.borderSubtle} space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="${t.textMuted}">Remaining</span>
          <span class="font-mono font-bold tabular-nums ${remaining < 0 ? 'text-rose-400' : 'text-emerald-400'}">
            $${remaining.toFixed(2)}
          </span>
        </div>
        <div class="h-1.5 w-full rounded-full ${t.isLight ? 'bg-slate-200' : 'bg-white/10'} overflow-hidden">
          <div class="h-full ${barColor} transition-all duration-300" style="width:${pct}%"></div>
        </div>
        <div class="flex items-center justify-between text-[10px] ${t.textMuted} tabular-nums">
          <span>Spent: $${spent.toFixed(2)}</span>
          <label class="flex items-center gap-1">
            <span>Limit: $</span>
            <input type="number" min="1" step="10" value="${limit}"
              onchange="window.DesktopWidgetMgr.setBudgetLimit('${safeId}', this.value)"
              class="w-14 px-1 py-0.2 rounded border text-[10px] font-mono text-right outline-none ${t.surfaceInput}" />
          </label>
        </div>
      </div>

      <form onsubmit="window.DesktopWidgetMgr.addBudgetExpense(event, '${safeId}')" class="flex items-center gap-1.5">
        <input id="bud-title-${safeId}" type="text" placeholder="Expense item..." required
          class="flex-1 h-7 px-2 rounded-xl border text-xs outline-none focus:border-emerald-400 ${t.surfaceInput}" />
        <input id="bud-amt-${safeId}" type="number" min="0.01" step="0.01" placeholder="$" required
          class="w-16 h-7 px-2 rounded-xl border text-xs font-mono outline-none ${t.surfaceInput}" />
        <button type="submit" class="h-7 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer">Log</button>
      </form>

      <div class="max-h-32 overflow-y-auto space-y-1 pr-0.5">
        ${expenses.length === 0 ? `<div class="py-3 text-center text-[11px] ${t.textMuted}">No expenses logged yet</div>` : expenses.map((ex) => `
          <div class="px-2 py-1 rounded-lg ${t.surfaceSubtle} flex items-center justify-between gap-2">
            <span class="truncate ${t.textPrimary}">${escapeHTML(ex.title)}</span>
            <div class="flex items-center gap-1.5 shrink-0 font-mono tabular-nums">
              <span class="text-rose-400">-$${Number(ex.amount).toFixed(2)}</span>
              <button type="button" onclick="window.DesktopWidgetMgr.deleteBudgetExpense('${safeId}', '${escapeHTML(ex.id)}')"
                class="text-slate-400 hover:text-rose-400 cursor-pointer">&times;</button>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

// --- 13 (14). Word Counter Widget ---
export function computeTextStats(raw: string): { words: number; chars: number; charsNoSpaces: number; sentences: number } {
  const trimmed = (raw || '').trim();
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
  const chars = (raw || '').length;
  const charsNoSpaces = (raw || '').replace(/\s/g, '').length;
  const sentences = trimmed ? trimmed.split(/[.!?]+/).filter((s) => s.trim().length > 0).length : 0;
  return { words, chars, charsNoSpaces, sentences };
}

export function renderWordCounterWidgetHtml(w: DesktopWidget, t: WidgetThemeTokens, perms: WidgetPermissions): string {
  const safeId = escapeHTML(w.id);
  const text = String(w.data?.text ?? '');
  const s = computeTextStats(text);

  return `
    <div class="space-y-2.5 text-xs">
      <div class="grid grid-cols-3 gap-1.5 text-center">
        <div class="p-2 rounded-xl ${t.surfaceSubtle} border ${t.borderSubtle}">
          <div id="wc-words-${safeId}" class="text-base font-bold font-mono tabular-nums text-sky-400">${s.words}</div>
          <div class="text-[9px] uppercase tracking-wider ${t.textMuted}">Words</div>
        </div>
        <div class="p-2 rounded-xl ${t.surfaceSubtle} border ${t.borderSubtle}">
          <div id="wc-chars-${safeId}" class="text-base font-bold font-mono tabular-nums ${t.textPrimary}">${s.chars}</div>
          <div class="text-[9px] uppercase tracking-wider ${t.textMuted}">Chars</div>
        </div>
        <div class="p-2 rounded-xl ${t.surfaceSubtle} border ${t.borderSubtle}">
          <div id="wc-sents-${safeId}" class="text-base font-bold font-mono tabular-nums text-emerald-400">${s.sentences}</div>
          <div class="text-[9px] uppercase tracking-wider ${t.textMuted}">Sentences</div>
        </div>
      </div>

      <textarea id="wc-text-${safeId}" placeholder="Paste or type text to analyze..."
        oninput="window.DesktopWidgetMgr.onWordCounterInput('${safeId}', this.value)"
        class="w-full h-28 p-2.5 rounded-xl border text-xs leading-relaxed outline-none resize-none focus:border-sky-400 ${t.surfaceInput}">${escapeHTML(text)}</textarea>

      <div class="flex items-center justify-between gap-2 text-[10px]">
        <button type="button" onclick="window.DesktopWidgetMgr.clearWordCounter('${safeId}')"
          class="px-2.5 py-1 rounded-lg ${t.surfaceBtn} cursor-pointer">Clear</button>
        ${perms.storageFiles ? `
          <button type="button" onclick="window.DesktopWidgetMgr.saveWordCounterToFile('${safeId}')"
            class="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer">
            Save to Documents
          </button>
        ` : `<span class="${t.textMuted}">File save disabled</span>`}
      </div>
    </div>
  `;
}

// --- 14 (17). QR Code Generator Widget ---
export function renderQrGeneratorWidgetHtml(w: DesktopWidget, t: WidgetThemeTokens, perms: WidgetPermissions): string {
  const safeId = escapeHTML(w.id);
  const mode: 'text' | 'url' | 'phone' = w.data?.mode === 'url' || w.data?.mode === 'phone' ? w.data.mode : 'text';
  const inputVal = String(w.data?.input ?? 'https://mashos.local');
  const qrDataUrl = typeof w.data?.qrDataUrl === 'string' && w.data.qrDataUrl.startsWith('data:image/')
    ? w.data.qrDataUrl
    : '';

  return `
    <div class="space-y-2.5 text-xs">
      <div class="grid grid-cols-3 gap-1">
        <button type="button" onclick="window.DesktopWidgetMgr.setQrMode('${safeId}', 'text')"
          class="py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${mode === 'text' ? 'bg-sky-600 text-white' : t.surfaceBtn}">Text</button>
        <button type="button" onclick="window.DesktopWidgetMgr.setQrMode('${safeId}', 'url')"
          class="py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${mode === 'url' ? 'bg-sky-600 text-white' : t.surfaceBtn}">URL</button>
        <button type="button" onclick="window.DesktopWidgetMgr.setQrMode('${safeId}', 'phone')"
          class="py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${mode === 'phone' ? 'bg-sky-600 text-white' : t.surfaceBtn}">Phone</button>
      </div>

      <div class="flex items-center gap-1.5">
        <input id="qr-input-${safeId}" type="text" value="${escapeHTML(inputVal)}"
          placeholder="${mode === 'phone' ? '+1 555 0123' : mode === 'url' ? 'https://example.com' : 'Enter text...'}"
          oninput="window.DesktopWidgetMgr.scheduleQrRender('${safeId}', this.value)"
          class="flex-1 h-8 px-2.5 rounded-xl border text-xs outline-none focus:border-sky-400 ${t.surfaceInput}" />
      </div>

      <div class="p-3 rounded-2xl bg-white flex items-center justify-center min-h-[152px] border border-slate-200">
        ${qrDataUrl
          ? `<img id="qr-img-${safeId}" src="${escapeHTML(qrDataUrl)}" alt="Generated QR code" class="w-36 h-36 object-contain" />`
          : `<div id="qr-placeholder-${safeId}" class="text-[11px] text-slate-500 text-center">Enter text, URL, or phone to generate QR code</div>`
        }
      </div>

      <div class="grid grid-cols-2 gap-1.5">
        <button type="button" onclick="window.DesktopWidgetMgr.downloadQrImage('${safeId}')"
          class="py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer flex items-center justify-center gap-1">
          <i data-lucide="download" class="w-3.5 h-3.5"></i>
          <span>Download PNG</span>
        </button>
        ${perms.storageFiles ? `
          <button type="button" onclick="window.DesktopWidgetMgr.saveQrToFiles('${safeId}')"
            class="py-1.5 rounded-xl font-semibold cursor-pointer flex items-center justify-center gap-1 ${t.surfaceBtn}">
            <i data-lucide="folder-down" class="w-3.5 h-3.5"></i>
            <span>Save to Files</span>
          </button>
        ` : `
          <button type="button" onclick="window.DesktopWidgetMgr.openEnginePermissions()"
            class="py-1.5 rounded-xl font-semibold cursor-pointer ${t.surfaceBtn}">
            Files Locked
          </button>
        `}
      </div>
    </div>
  `;
}

// --- Battery Status Monitor Widget ---
export interface BatteryTelemetry {
  supported: boolean;
  level: number; // 0 - 100
  charging: boolean;
  chargingTime: number; // sec
  dischargingTime: number; // sec
  powerSaver?: boolean;
}

export function renderBatteryWidgetHtml(
  w: DesktopWidget,
  t: WidgetThemeTokens,
  perms: WidgetPermissions,
  telemetry?: BatteryTelemetry
): string {
  if (!perms.systemMetrics) {
    return renderPermissionBlocked(w.id, 'System Metrics Access', 'Enable System Metrics in Widget Engine Permissions to monitor real-time battery status.', t);
  }

  const safeId = escapeHTML(w.id);
  const size = w.size || 'medium';
  const data = telemetry || {
    supported: true,
    level: 84,
    charging: false,
    chargingTime: Infinity,
    dischargingTime: 14400,
    powerSaver: false
  };

  const level = Math.max(0, Math.min(100, Math.round(data.level)));
  const isCharging = Boolean(data.charging);
  const isPowerSaver = Boolean(w.data?.powerSaver || data.powerSaver);

  let accentColorClass = 'text-emerald-400';
  let barGradient = 'from-emerald-500 to-teal-400';
  let badgeBg = 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
  if (isCharging) {
    accentColorClass = 'text-sky-400';
    barGradient = 'from-sky-500 to-emerald-400';
    badgeBg = 'bg-sky-500/20 text-sky-300 border-sky-500/30';
  } else if (level <= 15) {
    accentColorClass = 'text-rose-400';
    barGradient = 'from-rose-600 to-rose-400';
    badgeBg = 'bg-rose-500/20 text-rose-300 border-rose-500/30';
  } else if (level <= 35) {
    accentColorClass = 'text-amber-400';
    barGradient = 'from-amber-500 to-yellow-400';
    badgeBg = 'bg-amber-500/20 text-amber-300 border-amber-500/30';
  }

  let timeStr = '';
  if (isCharging) {
    if (data.chargingTime && data.chargingTime > 0 && data.chargingTime < 86400) {
      const mins = Math.round(data.chargingTime / 60);
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      timeStr = h > 0 ? `${h}h ${m}m to full` : `${m}m to full`;
    } else {
      timeStr = level >= 99 ? 'Fully Charged' : 'Fast Charging (AC)';
    }
  } else {
    if (data.dischargingTime && data.dischargingTime > 0 && data.dischargingTime < 86400) {
      const mins = Math.round(data.dischargingTime / 60);
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      timeStr = h > 0 ? `${h}h ${m}m remaining` : `${m}m remaining`;
    } else {
      const approxHours = ((level / 100) * 8).toFixed(1);
      timeStr = `~${approxHours}h remaining`;
    }
  }

  if (size === 'small') {
    return `
      <div class="p-1 space-y-2 text-xs select-none">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <div class="relative flex items-center justify-center">
              <i data-lucide="${isCharging ? 'battery-charging' : level > 20 ? 'battery-full' : 'battery-low'}" class="w-6 h-6 ${accentColorClass}"></i>
            </div>
            <div>
              <div class="text-base font-bold leading-none ${t.textPrimary}">${level}%</div>
              <div class="text-[9px] ${t.textMuted} truncate mt-0.5">${escapeHTML(timeStr)}</div>
            </div>
          </div>
          <span class="px-1.5 py-0.5 text-[8px] font-bold uppercase rounded-full border ${badgeBg}">
            ${isCharging ? 'AC' : 'BAT'}
          </span>
        </div>
        <div class="w-full bg-black/25 rounded-full h-2 p-0.5 border ${t.borderSubtle} overflow-hidden">
          <div class="bg-gradient-to-r ${barGradient} h-full rounded-full transition-all duration-500" style="width: ${level}%"></div>
        </div>
      </div>
    `;
  }

  return `
    <div class="space-y-2.5 text-xs select-none">
      <!-- Main Stat Row -->
      <div class="flex items-center justify-between p-2 rounded-xl ${t.surfaceSubtle} border ${t.borderSubtle}">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-black/30 border ${t.borderSubtle} flex items-center justify-center relative shrink-0">
            <i data-lucide="${isCharging ? 'battery-charging' : level > 20 ? 'battery-full' : 'battery-warning'}" class="w-5 h-5 ${accentColorClass}"></i>
            ${isCharging ? `<span class="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-400 rounded-full animate-ping"></span>` : ''}
          </div>
          <div>
            <div class="flex items-baseline gap-1.5">
              <span class="text-2xl font-black tracking-tight ${t.textPrimary}">${level}%</span>
              <span class="text-[10px] font-mono font-semibold ${accentColorClass}">${isCharging ? 'CHARGING' : 'DISCHARGING'}</span>
            </div>
            <div class="text-[11px] ${t.textMuted} flex items-center gap-1">
              <i data-lucide="clock" class="w-3 h-3"></i>
              <span>${escapeHTML(timeStr)}</span>
            </div>
          </div>
        </div>
        <span class="px-2.5 py-1 text-[10px] font-bold rounded-lg border ${badgeBg}">
          ${isCharging ? 'AC Connected' : level <= 15 ? 'Critical' : 'Good Health'}
        </span>
      </div>

      <!-- Battery Level Visual Progress Bar -->
      <div class="space-y-1">
        <div class="flex justify-between text-[10px] font-mono ${t.textMuted}">
          <span>0%</span>
          <span>50%</span>
          <span>100%</span>
        </div>
        <div class="w-full bg-black/35 rounded-full h-2.5 p-0.5 border ${t.borderSubtle} overflow-hidden">
          <div class="bg-gradient-to-r ${barGradient} h-full rounded-full transition-all duration-500 shadow-sm" style="width: ${level}%"></div>
        </div>
      </div>

      <!-- Quick Controls / Saver Toggle -->
      <div class="grid grid-cols-2 gap-2 pt-1">
        <button type="button" onclick="window.DesktopWidgetMgr.toggleBatterySaver('${safeId}')"
          class="py-1.5 px-2 rounded-xl border flex items-center justify-center gap-1.5 font-semibold text-[11px] transition cursor-pointer ${
            isPowerSaver
              ? 'bg-amber-500/25 border-amber-400/40 text-amber-300'
              : `${t.surfaceBtn} ${t.borderSubtle}`
          }">
          <i data-lucide="zap-off" class="w-3.5 h-3.5 ${isPowerSaver ? 'text-amber-400' : t.textMuted}"></i>
          <span>${isPowerSaver ? 'Saver On' : 'Battery Saver'}</span>
        </button>

        <button type="button" onclick="window.DesktopWidgetMgr.refreshSingleWidget('${safeId}')"
          class="py-1.5 px-2 rounded-xl border ${t.borderSubtle} ${t.surfaceBtn} flex items-center justify-center gap-1.5 font-semibold text-[11px] transition cursor-pointer">
          <i data-lucide="rotate-cw" class="w-3.5 h-3.5 text-emerald-400"></i>
          <span>Check Status</span>
        </button>
      </div>

      ${size === 'large' ? `
        <!-- Extended Battery Health Analytics (Large Size) -->
        <div class="grid grid-cols-3 gap-1.5 pt-1 border-t ${t.borderSubtle} text-center">
          <div class="p-1.5 rounded-lg bg-black/20">
            <span class="text-[9px] block ${t.textMuted} uppercase">Condition</span>
            <span class="text-xs font-bold text-emerald-400">Normal (99%)</span>
          </div>
          <div class="p-1.5 rounded-lg bg-black/20">
            <span class="text-[9px] block ${t.textMuted} uppercase">Cycles</span>
            <span class="text-xs font-bold ${t.textPrimary}">142</span>
          </div>
          <div class="p-1.5 rounded-lg bg-black/20">
            <span class="text-[9px] block ${t.textMuted} uppercase">Temp</span>
            <span class="text-xs font-bold text-sky-400">29°C</span>
          </div>
        </div>
      ` : ''}
    </div>
  `;
}
