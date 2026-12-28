import type { MashScriptProfilerSnapshot, MashScriptSession } from '../mashScriptEngine.ts';
import { escapeHTML } from '../utils.ts';

function formatMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0.00ms';
  if (ms < 0.01) return '<0.01ms';
  if (ms < 10) return `${ms.toFixed(2)}ms`;
  if (ms < 100) return `${ms.toFixed(1)}ms`;
  return `${Math.round(ms)}ms`;
}

function formatNum(n: number): string {
  return Math.round(n || 0).toLocaleString();
}

export interface MashProfilerMountOptions {
  onOpenPreview?: () => void;
}

export function mountMashProfilerPanel(
  container: HTMLElement,
  getSession: () => MashScriptSession | null,
  options?: MashProfilerMountOptions
): () => void {
  container.innerHTML = '';
  container.className = 'flex-1 flex flex-col min-h-0 overflow-hidden bg-[#070b12] text-slate-100 select-text';

  const header = document.createElement('div');
  header.className = 'px-3.5 py-2.5 border-b border-white/10 bg-[#0b111c] flex items-center justify-between gap-2 shrink-0';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'min-w-0';
  const titleEl = document.createElement('div');
  titleEl.className = 'text-xs font-semibold text-white truncate';
  titleEl.textContent = 'Real-Time Execution Profiler';
  const subEl = document.createElement('div');
  subEl.className = 'text-[10px] font-mono text-slate-400 tabular-nums truncate';
  subEl.textContent = 'Waiting for session...';
  titleWrap.appendChild(titleEl);
  titleWrap.appendChild(subEl);

  const actions = document.createElement('div');
  actions.className = 'flex items-center gap-1.5 shrink-0';

  if (options?.onOpenPreview) {
    const previewBtn = document.createElement('button');
    previewBtn.type = 'button';
    previewBtn.className = 'px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-medium text-slate-200 cursor-pointer whitespace-nowrap';
    previewBtn.textContent = 'Live View';
    previewBtn.addEventListener('click', () => options.onOpenPreview?.());
    actions.appendChild(previewBtn);
  }

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-medium text-slate-300 cursor-pointer whitespace-nowrap';
  refreshBtn.textContent = 'Snapshot';
  actions.appendChild(refreshBtn);

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-medium text-amber-300 cursor-pointer whitespace-nowrap';
  resetBtn.textContent = 'Reset Counters';
  actions.appendChild(resetBtn);

  header.appendChild(titleWrap);
  header.appendChild(actions);

  const body = document.createElement('div');
  body.className = 'flex-1 overflow-y-auto p-3.5 space-y-3.5';

  container.appendChild(header);
  container.appendChild(body);

  const renderSnapshot = (snap: MashScriptProfilerSnapshot | null) => {
    if (!snap) {
      subEl.textContent = 'No active codelet runtime';
      body.innerHTML = `
        <div class="p-4 rounded-lg border border-white/10 bg-slate-950/60 text-[11px] text-slate-400">
          Fix syntax errors or switch to Live Preview to mount and profile this MashScript codelet.
        </div>
      `;
      return;
    }

    const totalExprLookups = snap.exprCacheHits + snap.exprCacheMisses;
    const hitRate = totalExprLookups > 0
      ? `${Math.round((snap.exprCacheHits / totalExprLookups) * 100)}%`
      : '—';
    const totalBindingsWork = snap.domUpdatesApplied + snap.domUpdatesSaved;
    const batchSavingsPct = totalBindingsWork > 0
      ? `${Math.round((snap.domUpdatesSaved / totalBindingsWork) * 100)}%`
      : '0%';

    subEl.textContent = `${snap.title} · ${snap.sampleCount} sample${snap.sampleCount === 1 ? '' : 's'} · ${snap.activeTimers} active timer${snap.activeTimers === 1 ? '' : 's'} · ${snap.disposed ? 'Stopped' : 'Live'}`;

    const maxHotMs = snap.hotLines.reduce((m, h) => Math.max(m, h.totalMs), 0.001);
    const varEntries = Object.entries(snap.variables);

    body.innerHTML = `
      <!-- KPI Row -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div class="p-2.5 rounded-lg border border-white/10 bg-[#0b111c]">
          <div class="text-[10px] uppercase tracking-wider text-slate-400">Total Exec</div>
          <div class="text-sm font-mono font-bold text-white tabular-nums mt-0.5">${formatMs(snap.totalExecutionMs)}</div>
          <div class="text-[10px] font-mono text-slate-400 tabular-nums mt-0.5">Parse ${formatMs(snap.compileTimeMs)} · Init ${formatMs(snap.initTimeMs)}</div>
        </div>
        <div class="p-2.5 rounded-lg border border-white/10 bg-[#0b111c]">
          <div class="text-[10px] uppercase tracking-wider text-slate-400">Last / Peak Tick</div>
          <div class="text-sm font-mono font-bold text-sky-300 tabular-nums mt-0.5">${formatMs(snap.lastExecutionMs)}</div>
          <div class="text-[10px] font-mono text-slate-400 tabular-nums mt-0.5">Peak ${formatMs(snap.peakExecutionMs)} · ${formatNum(snap.totalStatements)} stmts</div>
        </div>
        <div class="p-2.5 rounded-lg border border-white/10 bg-[#0b111c]">
          <div class="text-[10px] uppercase tracking-wider text-slate-400">Expr AST Cache</div>
          <div class="text-sm font-mono font-bold text-emerald-300 tabular-nums mt-0.5">${hitRate}</div>
          <div class="text-[10px] font-mono text-slate-400 tabular-nums mt-0.5">${formatNum(snap.exprCacheHits)} hits · ${formatNum(snap.interpolationFastPaths)} fast-str</div>
        </div>
        <div class="p-2.5 rounded-lg border border-white/10 bg-[#0b111c]">
          <div class="text-[10px] uppercase tracking-wider text-slate-400">DOM Bindings</div>
          <div class="text-sm font-mono font-bold text-amber-300 tabular-nums mt-0.5">${formatNum(snap.domUpdatesSaved)} saved</div>
          <div class="text-[10px] font-mono text-slate-400 tabular-nums mt-0.5">${formatNum(snap.domUpdatesApplied)} writes · ${batchSavingsPct} pruned</div>
        </div>
      </div>

      <!-- Execution Summary Strip -->
      <div class="px-3 py-2 rounded-lg border border-white/10 bg-slate-950/70 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-slate-300">
        <span>Reactive Bindings: <strong class="text-white">${snap.domBindingsTotal}</strong></span>
        <span>Flushes: <strong class="text-white">${snap.bindingFlushCount}</strong> (${formatMs(snap.bindingFlushMs)})</span>
        <span>Event Handlers: <strong class="text-white">${snap.activeEventHandlers}</strong></span>
        <span>Variables: <strong class="text-white">${snap.variableCount}</strong></span>
      </div>

      <!-- Hotspot Statements -->
      <div class="rounded-lg border border-white/10 bg-[#0b111c] overflow-hidden">
        <div class="px-3 py-2 border-b border-white/10 flex items-center justify-between">
          <span class="text-[11px] font-semibold text-white">Statement Self-Time Hotspots</span>
          <span class="text-[10px] font-mono text-slate-400 tabular-nums">${snap.hotLines.length} active lines</span>
        </div>
        ${snap.hotLines.length === 0 ? `
          <div class="p-3 text-[11px] text-slate-500">No statement samples collected yet.</div>
        ` : `
          <div class="divide-y divide-white/5">
            ${snap.hotLines.slice(0, 12).map((h) => {
              const pct = Math.max(2, Math.min(100, (h.totalMs / maxHotMs) * 100));
              return `
                <div class="px-3 py-1.5 text-[11px] font-mono">
                  <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2 min-w-0">
                      <span class="text-slate-400 tabular-nums w-12 shrink-0">Ln ${h.line}</span>
                      <span class="text-sky-200 truncate">${escapeHTML(h.kind)}</span>
                    </div>
                    <div class="flex items-center gap-3 shrink-0 tabular-nums text-[10px]">
                      <span class="text-slate-400">×${formatNum(h.calls)}</span>
                      <span class="text-slate-400">avg ${formatMs(h.avgMs)}</span>
                      <span class="text-white font-semibold w-16 text-right">${formatMs(h.totalMs)}</span>
                    </div>
                  </div>
                  <div class="mt-1 h-1 rounded-full bg-slate-900 overflow-hidden">
                    <div class="h-full bg-emerald-500/80" style="width:${pct.toFixed(1)}%"></div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>

      <!-- Handlers & Timers -->
      <div class="rounded-lg border border-white/10 bg-[#0b111c] overflow-hidden">
        <div class="px-3 py-2 border-b border-white/10 flex items-center justify-between">
          <span class="text-[11px] font-semibold text-white">Event, Lifecycle &amp; Timer Handlers</span>
          <span class="text-[10px] font-mono text-slate-400 tabular-nums">${snap.handlers.length} recorded</span>
        </div>
        ${snap.handlers.length === 0 ? `
          <div class="p-3 text-[11px] text-slate-500">Interact with controls or timers to inspect handler timings.</div>
        ` : `
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse text-[10px] font-mono tabular-nums">
              <thead>
                <tr class="border-b border-white/10 text-slate-400">
                  <th class="py-1.5 px-3 font-medium">Handler</th>
                  <th class="py-1.5 px-2 font-medium">Kind</th>
                  <th class="py-1.5 px-2 font-medium text-right">Calls</th>
                  <th class="py-1.5 px-2 font-medium text-right">Last</th>
                  <th class="py-1.5 px-2 font-medium text-right">Peak</th>
                  <th class="py-1.5 px-3 font-medium text-right">Total</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-white/5">
                ${snap.handlers.slice(0, 12).map((h) => `
                  <tr>
                    <td class="py-1.5 px-3 text-slate-100 truncate max-w-[180px]">${escapeHTML(h.label)}</td>
                    <td class="py-1.5 px-2 text-slate-400">${escapeHTML(h.kind)}</td>
                    <td class="py-1.5 px-2 text-right text-slate-300">${formatNum(h.calls)}</td>
                    <td class="py-1.5 px-2 text-right text-sky-300">${formatMs(h.lastMs)}</td>
                    <td class="py-1.5 px-2 text-right text-amber-300">${formatMs(h.maxMs)}</td>
                    <td class="py-1.5 px-3 text-right text-white font-semibold">${formatMs(h.totalMs)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>

      <!-- Variable Inspector -->
      <div class="rounded-lg border border-white/10 bg-[#0b111c] overflow-hidden">
        <div class="px-3 py-2 border-b border-white/10 flex items-center justify-between">
          <span class="text-[11px] font-semibold text-white">Runtime State Snapshot</span>
          <span class="text-[10px] font-mono text-slate-400 tabular-nums">${varEntries.length}${snap.variableCount > varEntries.length ? ` of ${snap.variableCount}` : ''} vars</span>
        </div>
        ${varEntries.length === 0 ? `
          <div class="p-3 text-[11px] text-slate-500">No runtime variables assigned.</div>
        ` : `
          <div class="divide-y divide-white/5 max-h-48 overflow-y-auto">
            ${varEntries.map(([k, v]) => `
              <div class="px-3 py-1.5 flex items-baseline justify-between gap-3 text-[10px] font-mono">
                <span class="text-sky-300 shrink-0">${escapeHTML(k)}</span>
                <span class="text-slate-300 truncate">${escapeHTML(v)}</span>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    `;
  };

  let unsubscribe: (() => void) | null = null;
  const attach = () => {
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    const sess = getSession();
    if (!sess) {
      renderSnapshot(null);
      return;
    }
    unsubscribe = sess.subscribeProfiler((snap) => renderSnapshot(snap));
  };

  refreshBtn.addEventListener('click', () => {
    const sess = getSession();
    renderSnapshot(sess ? sess.getProfile() : null);
  });

  resetBtn.addEventListener('click', () => {
    const sess = getSession();
    if (sess) {
      sess.resetProfiler();
      renderSnapshot(sess.getProfile());
    }
  });

  attach();

  return () => {
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
  };
}
