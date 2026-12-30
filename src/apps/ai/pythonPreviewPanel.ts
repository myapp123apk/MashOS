import {
  runPythonScript,
  runPythonTests,
  warmupPythonRuntime,
  type PythonExecResult,
  type PythonTestRunResult
} from '../../core/pythonRunner.ts';
import { escapeHTML } from '../../core/utils.ts';

export interface PythonPreviewHandle {
  run: (mode?: 'auto' | 'run' | 'test') => Promise<void>;
  dispose: () => void;
}

export interface PythonPreviewOptions {
  autoRun?: boolean;
  autoWarmup?: boolean;
  title?: string;
  onLog?: (level: 'log' | 'warn' | 'error' | 'success', text: string) => void;
}

export function looksLikePythonTestSuite(code: string): boolean {
  return /(?:^|\n)\s*def\s+test[a-zA-Z0-9_]*\s*\(\s*\)|unittest\.TestCase/m.test(code || '');
}

export function mountPythonPreviewPanel(
  host: HTMLElement,
  getCode: () => string,
  options: PythonPreviewOptions = {}
): PythonPreviewHandle {
  let disposed = false;
  let running = false;
  let runSeq = 0;

  if (options.autoWarmup !== false) {
    warmupPythonRuntime();
  }

  host.innerHTML = '';

  const wrapper = document.createElement('div');
  wrapper.className = 'flex flex-col h-full w-full min-h-0 bg-slate-950 text-slate-100 font-sans text-xs';

  const header = document.createElement('div');
  header.className = 'shrink-0 px-3 py-2 bg-slate-900/90 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2';

  const titleGroup = document.createElement('div');
  titleGroup.className = 'flex items-center gap-2 min-w-0';

  const titleEl = document.createElement('span');
  titleEl.className = 'font-semibold text-slate-100 text-[11px] truncate';
  titleEl.textContent = options.title || 'Python 3.12 Sandbox';

  const statusBadge = document.createElement('span');
  statusBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700 whitespace-nowrap';
  statusBadge.textContent = 'READY';

  const timeEl = document.createElement('span');
  timeEl.className = 'text-[10px] font-mono text-slate-400 tabular-nums whitespace-nowrap';

  titleGroup.appendChild(titleEl);
  titleGroup.appendChild(statusBadge);
  titleGroup.appendChild(timeEl);

  const btnGroup = document.createElement('div');
  btnGroup.className = 'flex items-center gap-1.5 shrink-0';

  const runBtn = document.createElement('button');
  runBtn.type = 'button';
  runBtn.className = 'px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[10px] font-semibold cursor-pointer transition whitespace-nowrap';
  runBtn.textContent = 'Run Script';

  const testBtn = document.createElement('button');
  testBtn.type = 'button';
  testBtn.className = 'px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-[10px] font-semibold cursor-pointer transition whitespace-nowrap';
  testBtn.textContent = 'Run Tests';

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[10px] font-medium cursor-pointer transition whitespace-nowrap';
  clearBtn.textContent = 'Clear';

  btnGroup.appendChild(runBtn);
  btnGroup.appendChild(testBtn);
  btnGroup.appendChild(clearBtn);

  header.appendChild(titleGroup);
  header.appendChild(btnGroup);

  // Collapsible / compact stdin section for interactive input()
  const stdinBar = document.createElement('div');
  stdinBar.className = 'shrink-0 px-3 py-1.5 bg-slate-900/50 border-b border-slate-800/90 flex flex-col gap-1';

  const stdinHead = document.createElement('div');
  stdinHead.className = 'flex items-center justify-between gap-2';

  const stdinLabel = document.createElement('label');
  stdinLabel.className = 'text-[10px] font-medium text-slate-400';
  stdinLabel.textContent = 'stdin (optional — one value per line for input())';

  const stdinTextarea = document.createElement('textarea');
  stdinTextarea.rows = 1;
  stdinTextarea.placeholder = 'Example: Alice\n42';
  stdinTextarea.spellcheck = false;
  stdinTextarea.className = 'w-full min-h-[28px] max-h-24 px-2 py-1 rounded bg-slate-950 border border-slate-700/80 text-slate-200 placeholder:text-slate-600 font-mono text-[11px] resize-y focus:outline-none focus:border-sky-500';

  stdinHead.appendChild(stdinLabel);
  stdinBar.appendChild(stdinHead);
  stdinBar.appendChild(stdinTextarea);

  // Main scrollable output / test results area
  const body = document.createElement('div');
  body.className = 'flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5 select-text';

  const setIdleMessage = () => {
    statusBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700 whitespace-nowrap';
    statusBadge.textContent = 'READY';
    timeEl.textContent = '';
    body.innerHTML = `
      <div class="p-4 rounded-xl border border-slate-800 bg-slate-900/50 text-slate-300 space-y-1.5">
        <div class="font-semibold text-xs text-slate-100">Interactive Python Sandbox Ready</div>
        <div class="text-[11px] text-slate-400 leading-relaxed">
          Click <strong class="text-emerald-300">Run Script</strong> to execute the code or <strong class="text-sky-300">Run Tests</strong> to discover and run <code class="text-amber-300">test_*</code> functions, <code class="text-amber-300">unittest.TestCase</code> suites, and assertions.
        </div>
        <div class="text-[10px] text-slate-500">
          Runs safely inside your browser via WebAssembly (first run downloads Pyodide and caches it).
        </div>
      </div>
    `;
  };

  setIdleMessage();

  wrapper.appendChild(header);
  wrapper.appendChild(stdinBar);
  wrapper.appendChild(body);
  host.appendChild(wrapper);

  const setButtonsDisabled = (val: boolean) => {
    runBtn.disabled = val;
    testBtn.disabled = val;
  };

  const renderLoading = (mode: 'run' | 'test', stage: 'loading' | 'running') => {
    statusBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-600 text-white animate-pulse whitespace-nowrap';
    statusBadge.textContent = stage === 'loading' ? 'LOADING...' : (mode === 'test' ? 'TESTING...' : 'RUNNING...');
    body.innerHTML = `
      <div class="p-3.5 rounded-xl border border-slate-700/80 bg-slate-900/80 flex items-center gap-3">
        <div class="w-4 h-4 rounded-full border-2 border-amber-400 border-t-transparent animate-spin shrink-0"></div>
        <div>
          <div class="font-semibold text-xs text-white">
            ${stage === 'loading' ? 'Loading Python 3.12 WebAssembly Runtime...' : (mode === 'test' ? 'Running Python Unit Tests...' : 'Executing Python Script...')}
          </div>
          <div class="text-[10px] text-slate-400 font-mono mt-0.5">
            ${stage === 'loading' ? 'First run downloads Pyodide (~cached for subsequent runs)' : 'Executing inside isolated browser Web Worker'}
          </div>
        </div>
      </div>
    `;
  };

  const renderScriptResult = (res: PythonExecResult, elapsedMs: number) => {
    const capturedOut = (res.stdout || '').trimEnd();
    const capturedErr = (res.stderr || '').trimEnd();
    timeEl.textContent = `${res.durationMs ?? elapsedMs}ms`;

    if (res.timedOut) {
      statusBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white whitespace-nowrap';
      statusBadge.textContent = 'TIMEOUT';
      options.onLog?.('error', res.stderr || 'Python execution timed out.');
    } else if (res.success) {
      statusBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white whitespace-nowrap';
      statusBadge.textContent = 'EXIT 0';
      options.onLog?.('success', `Python script finished cleanly (${res.durationMs ?? elapsedMs}ms).`);
    } else {
      statusBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white whitespace-nowrap';
      statusBadge.textContent = `EXIT ${res.exitCode ?? 1}`;
      options.onLog?.('error', `Python script exited with code ${res.exitCode ?? 1}.`);
    }

    if (capturedOut) options.onLog?.('log', capturedOut);
    if (capturedErr) options.onLog?.(res.success ? 'warn' : 'error', capturedErr);

    body.innerHTML = `
      <div class="p-3 rounded-xl border flex items-center justify-between gap-3 ${
        res.success ? 'bg-emerald-950/35 border-emerald-500/40' : 'bg-rose-950/35 border-rose-500/40'
      }">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-base shrink-0 ${
            res.success ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
          }">${res.success ? '✓' : '✗'}</div>
          <div class="min-w-0">
            <div class="font-bold text-xs text-white truncate">
              ${res.timedOut ? 'Python Execution Timed Out' : (res.success ? 'Python Script Succeeded' : 'Python Script Failed')}
            </div>
            <div class="text-[10px] text-slate-400 font-mono">
              Exit code ${res.exitCode ?? (res.success ? 0 : 1)} · ${res.durationMs ?? elapsedMs}ms
            </div>
          </div>
        </div>
      </div>

      <div class="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
        <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Standard Output (stdout)</div>
        ${capturedOut
          ? `<pre class="text-[11px] font-mono text-emerald-200 whitespace-pre-wrap break-words leading-relaxed">${escapeHTML(capturedOut)}</pre>`
          : `<div class="text-[11px] font-mono text-slate-500 italic">(No output printed. Use print(...) to display output.)</div>`}
        ${capturedErr ? `
          <div class="pt-2 border-t border-slate-800 text-[10px] font-bold uppercase tracking-wider text-rose-400">Standard Error / Traceback</div>
          <pre class="text-[11px] font-mono text-rose-300 whitespace-pre-wrap break-words leading-relaxed">${escapeHTML(capturedErr)}</pre>
        ` : ''}
      </div>
    `;
  };

  const renderTestResult = (res: PythonTestRunResult, elapsedMs: number) => {
    const results = res.results || [];
    const capturedOut = (res.stdout || '').trimEnd();
    const capturedErr = (res.stderr || '').trimEnd();
    timeEl.textContent = `${res.durationMs ?? elapsedMs}ms`;

    if (res.timedOut) {
      statusBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white whitespace-nowrap';
      statusBadge.textContent = 'TIMEOUT';
      options.onLog?.('error', res.stderr || 'Python tests timed out.');
    } else if (res.success) {
      statusBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white whitespace-nowrap';
      statusBadge.textContent = `PASS (${res.passed}/${res.testsRun})`;
      options.onLog?.('success', `Python tests passed: ${res.passed}/${res.testsRun}`);
    } else {
      statusBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white whitespace-nowrap';
      statusBadge.textContent = `FAIL (${(res.failed || 0) + (res.errors || 0)}/${res.testsRun})`;
      options.onLog?.('error', `Python tests failed: ${res.failed} failed, ${res.errors} errors.`);
    }

    if (capturedOut) options.onLog?.('log', capturedOut);
    if (capturedErr) options.onLog?.('warn', capturedErr);

    body.innerHTML = `
      <div class="p-3 rounded-xl border flex items-center justify-between gap-3 ${
        res.success ? 'bg-emerald-950/35 border-emerald-500/40' : 'bg-rose-950/35 border-rose-500/40'
      }">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-base shrink-0 ${
            res.success ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
          }">${res.success ? '✓' : '✗'}</div>
          <div class="min-w-0">
            <div class="font-bold text-xs text-white truncate">
              ${res.timedOut ? 'Python Test Runner Timed Out' : (res.success ? 'All Python Tests Passed' : 'Python Test Suite Failed')}
            </div>
            <div class="text-[10px] text-slate-400 font-mono">
              ${res.passed} passed, ${res.failed} failed, ${res.errors} errors · ${res.durationMs ?? elapsedMs}ms
            </div>
          </div>
        </div>
        <span class="text-xs font-mono font-bold shrink-0 ${res.success ? 'text-emerald-400' : 'text-rose-400'}">
          ${res.passed} / ${res.testsRun}
        </span>
      </div>

      <div class="space-y-1.5">
        ${results.map((r) => `
          <div class="p-2.5 rounded-xl bg-slate-900 border ${
            r.status === 'passed' ? 'border-emerald-500/25' : 'border-rose-500/40 bg-rose-950/15'
          }">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0 flex-1">
                <span class="w-2 h-2 rounded-full shrink-0 ${r.status === 'passed' ? 'bg-emerald-400' : 'bg-rose-400'}"></span>
                <span class="font-semibold text-white font-mono text-[11px] truncate">${escapeHTML(r.name)}</span>
                <span class="text-[9px] uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-mono shrink-0">${escapeHTML(r.type || 'test')}</span>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <span class="text-[10px] text-slate-400 font-mono tabular-nums">${r.durationMs}ms</span>
                <span class="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                  r.status === 'passed' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                }">${escapeHTML(r.status)}</span>
              </div>
            </div>
            ${r.error ? `
              <pre class="mt-2 p-2.5 bg-slate-950 rounded-lg border border-rose-500/30 text-rose-300 font-mono text-[10px] whitespace-pre-wrap overflow-x-auto leading-relaxed">${escapeHTML(r.error)}</pre>
            ` : ''}
          </div>
        `).join('')}
      </div>

      ${(capturedOut || capturedErr) ? `
        <div class="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
          <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Console Output</div>
          ${capturedOut ? `<pre class="text-[11px] font-mono text-emerald-200 whitespace-pre-wrap break-words leading-relaxed">${escapeHTML(capturedOut)}</pre>` : ''}
          ${capturedErr ? `<pre class="text-[11px] font-mono text-amber-300 whitespace-pre-wrap break-words leading-relaxed">${escapeHTML(capturedErr)}</pre>` : ''}
        </div>
      ` : ''}
    `;
  };

  const run = async (requestedMode: 'auto' | 'run' | 'test' = 'auto') => {
    if (disposed || running) return;
    const code = String(getCode() || '');
    const mode: 'run' | 'test' =
      requestedMode === 'auto'
        ? (looksLikePythonTestSuite(code) ? 'test' : 'run')
        : requestedMode;

    if (!code.trim()) {
      statusBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700 whitespace-nowrap';
      statusBadge.textContent = 'EMPTY';
      body.innerHTML = `<div class="p-3.5 rounded-xl border border-slate-800 bg-slate-900/60 text-slate-400 text-[11px]">Add some Python code first, then click Run Script or Run Tests.</div>`;
      return;
    }

    const seq = ++runSeq;
    running = true;
    setButtonsDisabled(true);
    renderLoading(mode, 'loading');
    const started = performance.now();

    const onReady = () => {
      if (disposed || seq !== runSeq) return;
      renderLoading(mode, 'running');
    };

    try {
      const stdinVal = stdinTextarea.value || '';
      if (mode === 'test') {
        const res = await runPythonTests(code, 35000, stdinVal, onReady);
        if (disposed || seq !== runSeq) return;
        renderTestResult(res, Math.round(performance.now() - started));
      } else {
        const res = await runPythonScript(code, 35000, stdinVal, onReady);
        if (disposed || seq !== runSeq) return;
        renderScriptResult(res, Math.round(performance.now() - started));
      }
    } catch (err: any) {
      if (disposed || seq !== runSeq) return;
      const msg = err?.message || 'Unexpected Python runner error.';
      timeEl.textContent = `${Math.round(performance.now() - started)}ms`;
      statusBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white whitespace-nowrap';
      statusBadge.textContent = 'ERROR';
      body.innerHTML = `
        <div class="p-3.5 rounded-xl border bg-rose-950/35 border-rose-500/40 space-y-1">
          <div class="font-bold text-xs text-white">Python Runner Error</div>
          <div class="text-[11px] font-mono text-rose-300 whitespace-pre-wrap break-words">${escapeHTML(msg)}</div>
        </div>
      `;
      options.onLog?.('error', msg);
    } finally {
      if (!disposed && seq === runSeq) {
        running = false;
        setButtonsDisabled(false);
      }
    }
  };

  runBtn.addEventListener('click', () => { void run('run'); });
  testBtn.addEventListener('click', () => { void run('test'); });
  clearBtn.addEventListener('click', () => {
    if (running) return;
    setIdleMessage();
  });

  if (options.autoRun) {
    void run('auto');
  }

  return {
    run,
    dispose() {
      disposed = true;
      runSeq++;
    }
  };
}
