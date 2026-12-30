// MashOS Isolated Client-Side Python Sandbox Runner
// Executes Python scripts & unit tests inside a reusable browser Web Worker
// using Pyodide (WebAssembly) with strict execution timeout termination — zero host OS execution.

export interface PythonTestCaseResult {
  name: string;
  type: 'function' | 'unittest' | 'assert' | 'syntax_error' | 'security_error' | 'runtime_error' | 'timeout' | 'general';
  status: 'passed' | 'failed' | 'error';
  error?: string;
  durationMs: number;
}

export interface PythonTestRunResult {
  success: boolean;
  testsRun: number;
  passed: number;
  failed: number;
  errors: number;
  durationMs: number;
  results: PythonTestCaseResult[];
  stdout: string;
  stderr: string;
  timedOut?: boolean;
}

export interface PythonExecResult {
  success: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut?: boolean;
}

const PYODIDE_CDN_SOURCES = [
  'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/',
  'https://unpkg.com/pyodide@0.26.4/full/',
  'https://cdn.jsdelivr.net/pyodide/v0.25.1/full/'
];

const PYTHON_HARNESS_CODE = `
import ast
import builtins
import inspect
import io
import json
import sys
import time
import traceback
import types
import unittest

def __mash_run(code_str, mode, stdin_str=''):
    start_total = time.perf_counter()
    stdout_buf = io.StringIO()
    stderr_buf = io.StringIO()
    stdin_lines = stdin_str.splitlines() if isinstance(stdin_str, str) and stdin_str else []
    stdin_idx = [0]

    def __mash_input(prompt=''):
        if prompt:
            stdout_buf.write(str(prompt))
        if stdin_idx[0] < len(stdin_lines):
            val = stdin_lines[stdin_idx[0]]
            stdin_idx[0] += 1
            stdout_buf.write(val + '\\n')
            return val
        raise EOFError('input() called with no remaining stdin lines. Enter values in the stdin box (one per line) and run again.')

    try:
        ast.parse(code_str, filename='script.py', mode='exec')
    except SyntaxError:
        tb = traceback.format_exc()
        dur = round((time.perf_counter() - start_total) * 1000, 2)
        if mode == 'run':
            return json.dumps({
                'success': False,
                'exitCode': 1,
                'stdout': '',
                'stderr': tb,
                'durationMs': dur
            })
        return json.dumps({
            'success': False,
            'testsRun': 1,
            'passed': 0,
            'failed': 0,
            'errors': 1,
            'durationMs': dur,
            'results': [{
                'name': 'Syntax Check',
                'type': 'syntax_error',
                'status': 'error',
                'error': tb,
                'durationMs': dur
            }],
            'stdout': '',
            'stderr': tb
        })

    old_stdout = sys.stdout
    old_stderr = sys.stderr
    old_main = sys.modules.get('__main__')
    old_argv = list(sys.argv)
    old_input = builtins.input
    old_unittest_main = unittest.main

    user_mod = types.ModuleType('__main__')
    user_mod.__file__ = 'user_script.py'
    user_mod.__builtins__ = builtins

    sys.stdout = stdout_buf
    sys.stderr = stderr_buf
    sys.modules['__main__'] = user_mod
    sys.argv = ['user_script.py']
    builtins.input = __mash_input

    try:
        if mode == 'test':
            def _noop_unittest_main(*args, **kwargs):
                return None
            unittest.main = _noop_unittest_main

        try:
            compiled = compile(code_str, 'user_script.py', 'exec')
            exec(compiled, user_mod.__dict__)
        except AssertionError:
            tb = traceback.format_exc()
            dur = round((time.perf_counter() - start_total) * 1000, 2)
            if mode == 'run':
                return json.dumps({
                    'success': False,
                    'exitCode': 1,
                    'stdout': stdout_buf.getvalue(),
                    'stderr': stderr_buf.getvalue() + tb,
                    'durationMs': dur
                })
            return json.dumps({
                'success': False,
                'testsRun': 1,
                'passed': 0,
                'failed': 1,
                'errors': 0,
                'durationMs': dur,
                'results': [{
                    'name': 'Module Assertions',
                    'type': 'assert',
                    'status': 'failed',
                    'error': tb,
                    'durationMs': dur
                }],
                'stdout': stdout_buf.getvalue(),
                'stderr': stderr_buf.getvalue()
            })
        except SystemExit as se:
            if isinstance(se.code, bool):
                code_val = 1 if se.code else 0
            elif isinstance(se.code, int):
                code_val = se.code
            elif se.code is None:
                code_val = 0
            else:
                code_val = 1
                stderr_buf.write(str(se.code) + '\\n')
            dur = round((time.perf_counter() - start_total) * 1000, 2)
            if mode == 'run':
                return json.dumps({
                    'success': code_val == 0,
                    'exitCode': code_val,
                    'stdout': stdout_buf.getvalue(),
                    'stderr': stderr_buf.getvalue(),
                    'durationMs': dur
                })
            if code_val != 0:
                return json.dumps({
                    'success': False,
                    'testsRun': 1,
                    'passed': 0,
                    'failed': 1,
                    'errors': 0,
                    'durationMs': dur,
                    'results': [{
                        'name': 'Script Exit Status',
                        'type': 'runtime_error',
                        'status': 'failed',
                        'error': f'Script exited with non-zero status code {code_val}',
                        'durationMs': dur
                    }],
                    'stdout': stdout_buf.getvalue(),
                    'stderr': stderr_buf.getvalue()
                })
        except Exception:
            tb = traceback.format_exc()
            dur = round((time.perf_counter() - start_total) * 1000, 2)
            if mode == 'run':
                return json.dumps({
                    'success': False,
                    'exitCode': 1,
                    'stdout': stdout_buf.getvalue(),
                    'stderr': stderr_buf.getvalue() + tb,
                    'durationMs': dur
                })
            return json.dumps({
                'success': False,
                'testsRun': 1,
                'passed': 0,
                'failed': 0,
                'errors': 1,
                'durationMs': dur,
                'results': [{
                    'name': 'Script Execution',
                    'type': 'runtime_error',
                    'status': 'error',
                    'error': tb,
                    'durationMs': dur
                }],
                'stdout': stdout_buf.getvalue(),
                'stderr': stderr_buf.getvalue()
            })
        finally:
            unittest.main = old_unittest_main

        if mode == 'run':
            return json.dumps({
                'success': True,
                'exitCode': 0,
                'stdout': stdout_buf.getvalue(),
                'stderr': stderr_buf.getvalue(),
                'durationMs': round((time.perf_counter() - start_total) * 1000, 2)
            })

        results = []
        tests_run = 0
        passed = 0
        failed = 0
        errors = 0

        unittest_classes = []
        for k, v in list(user_mod.__dict__.items()):
            if (
                isinstance(v, type)
                and issubclass(v, unittest.TestCase)
                and v is not unittest.TestCase
                and getattr(v, '__module__', None) == user_mod.__name__
            ):
                unittest_classes.append(v)

        test_functions = []
        for k, v in list(user_mod.__dict__.items()):
            if (
                callable(v)
                and k.startswith('test')
                and not isinstance(v, type)
                and getattr(v, '__module__', None) == user_mod.__name__
            ):
                try:
                    sig = inspect.signature(v)
                    has_required = any(
                        p.default is inspect.Parameter.empty
                        and p.kind in (
                            inspect.Parameter.POSITIONAL_ONLY,
                            inspect.Parameter.POSITIONAL_OR_KEYWORD,
                            inspect.Parameter.KEYWORD_ONLY
                        )
                        for p in sig.parameters.values()
                    )
                    if has_required:
                        continue
                except (TypeError, ValueError):
                    pass
                test_functions.append((k, v))

        for name, func in test_functions:
            t0 = time.perf_counter()
            tests_run += 1
            try:
                func()
                dur = round((time.perf_counter() - t0) * 1000, 2)
                passed += 1
                results.append({'name': name, 'type': 'function', 'status': 'passed', 'durationMs': dur})
            except AssertionError:
                dur = round((time.perf_counter() - t0) * 1000, 2)
                failed += 1
                results.append({'name': name, 'type': 'function', 'status': 'failed', 'error': traceback.format_exc(), 'durationMs': dur})
            except Exception:
                dur = round((time.perf_counter() - t0) * 1000, 2)
                errors += 1
                results.append({'name': name, 'type': 'function', 'status': 'error', 'error': traceback.format_exc(), 'durationMs': dur})

        for cls in unittest_classes:
            suite = unittest.TestLoader().loadTestsFromTestCase(cls)
            for test in suite:
                tests_run += 1
                t0 = time.perf_counter()
                test_res = unittest.TestResult()
                test.run(test_res)
                dur = round((time.perf_counter() - t0) * 1000, 2)
                test_name = f'{cls.__name__}.{test._testMethodName}'
                if test_res.wasSuccessful():
                    passed += 1
                    results.append({'name': test_name, 'type': 'unittest', 'status': 'passed', 'durationMs': dur})
                elif test_res.failures:
                    failed += 1
                    results.append({'name': test_name, 'type': 'unittest', 'status': 'failed', 'error': test_res.failures[0][1], 'durationMs': dur})
                else:
                    errors += 1
                    results.append({'name': test_name, 'type': 'unittest', 'status': 'error', 'error': test_res.errors[0][1] if test_res.errors else 'Unknown error', 'durationMs': dur})

        total_dur = round((time.perf_counter() - start_total) * 1000, 2)

        if tests_run == 0:
            results.append({
                'name': 'Python Script Execution',
                'type': 'general',
                'status': 'passed',
                'durationMs': total_dur
            })
            tests_run = 1
            passed = 1

        return json.dumps({
            'success': (failed == 0 and errors == 0),
            'testsRun': tests_run,
            'passed': passed,
            'failed': failed,
            'errors': errors,
            'durationMs': total_dur,
            'results': results,
            'stdout': stdout_buf.getvalue(),
            'stderr': stderr_buf.getvalue()
        })
    finally:
        sys.stdout = old_stdout
        sys.stderr = old_stderr
        if old_main is not None:
            sys.modules['__main__'] = old_main
        sys.argv = old_argv
        builtins.input = old_input
        unittest.main = old_unittest_main
`;

const WORKER_BOOTSTRAP_JS = `
var CDN_URLS = ${JSON.stringify(PYODIDE_CDN_SOURCES)};
var HARNESS_CODE = ${JSON.stringify(PYTHON_HARNESS_CODE)};
var cachedPyodide = null;
var initPromise = null;

async function fetchWithTimeout(url, ms) {
  var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var timer = controller ? setTimeout(function () { controller.abort(); }, ms) : null;
  try {
    return await fetch(url, controller ? { signal: controller.signal } : undefined);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function ensurePyodide() {
  if (cachedPyodide) return cachedPyodide;
  if (initPromise) return initPromise;

  initPromise = (async function () {
    var lastErr = null;
    for (var i = 0; i < CDN_URLS.length; i++) {
      var indexUrl = CDN_URLS[i];
      var scriptBlobUrl = null;
      try {
        if (typeof self.loadPyodide !== 'function') {
          var resp = await fetchWithTimeout(indexUrl + 'pyodide.js', 12000);
          if (!resp.ok) {
            throw new Error('HTTP ' + resp.status + ' from ' + indexUrl);
          }
          var jsSource = await resp.text();
          scriptBlobUrl = URL.createObjectURL(new Blob([jsSource], { type: 'application/javascript' }));
          importScripts(scriptBlobUrl);
        }
        var instance = await self.loadPyodide({ indexURL: indexUrl });
        await instance.runPythonAsync(HARNESS_CODE);
        cachedPyodide = instance;
        return cachedPyodide;
      } catch (err) {
        lastErr = err;
        try { delete self.loadPyodide; } catch (_e) {}
      } finally {
        if (scriptBlobUrl) {
          try { URL.revokeObjectURL(scriptBlobUrl); } catch (_e2) {}
        }
      }
    }
    initPromise = null;
    throw lastErr || new Error('Could not load Python WebAssembly runtime from CDN.');
  })();

  return initPromise;
}

self.onmessage = async function (event) {
  var payload = event.data || {};
  var id = payload.id || '';
  var code = typeof payload.code === 'string' ? payload.code : '';
  var mode = payload.mode === 'run' ? 'run' : 'test';
  var stdinStr = typeof payload.stdin === 'string' ? payload.stdin : '';
  var tStart = performance.now();

  if (payload.warmupOnly) {
    try {
      await ensurePyodide();
      self.postMessage({ id: id, ok: true, warmed: true });
    } catch (_err) {
      self.postMessage({ id: id, ok: false });
    }
    return;
  }

  try {
    var pyodide = null;
    try {
      pyodide = await ensurePyodide();
    } catch (netErr) {
      var msg = netErr && netErr.message ? netErr.message : 'offline';
      self.postMessage({
        id: id,
        ok: true,
        result: mode === 'run'
          ? {
              success: false,
              exitCode: 1,
              stdout: '',
              stderr: 'Python WebAssembly runtime could not load from CDN (' + msg + '). Check network connectivity.',
              durationMs: Math.round(performance.now() - tStart)
            }
          : {
              success: false,
              testsRun: 1,
              passed: 0,
              failed: 0,
              errors: 1,
              durationMs: Math.round(performance.now() - tStart),
              results: [{
                name: 'Python WebAssembly Runtime',
                type: 'runtime_error',
                status: 'error',
                error: 'Could not load Pyodide WebAssembly runtime: ' + msg,
                durationMs: 0
              }],
              stdout: '',
              stderr: ''
            }
      });
      return;
    }

    self.postMessage({ id: id, kind: 'ready' });
    pyodide.globals.set('__mash_user_code__', code);
    pyodide.globals.set('__mash_run_mode__', mode);
    pyodide.globals.set('__mash_user_stdin__', stdinStr);

    var jsonResult = await pyodide.runPythonAsync('__mash_run(__mash_user_code__, __mash_run_mode__, __mash_user_stdin__)');
    self.postMessage({ id: id, ok: true, result: JSON.parse(String(jsonResult)) });
  } catch (err) {
    self.postMessage({
      id: id,
      ok: false,
      error: (err && err.message) ? err.message : String(err)
    });
  }
};
`;

const WORKER_INIT_TIMEOUT_MS = 60000;

let warmWorker: Worker | null = null;
let warmWorkerBlobUrl: string | null = null;
let activeWorkers = new Set<Worker>();
let executionQueue: Promise<void> = Promise.resolve();
let workerTerminators = new Set<() => void>();

function destroyWarmWorker(): void {
  if (warmWorker) {
    activeWorkers.delete(warmWorker);
    try { warmWorker.terminate(); } catch { /* ignore */ }
    warmWorker = null;
  }
  if (warmWorkerBlobUrl) {
    try { URL.revokeObjectURL(warmWorkerBlobUrl); } catch { /* ignore */ }
    warmWorkerBlobUrl = null;
  }
}

function getOrCreateWarmWorker(): Worker {
  if (warmWorker) return warmWorker;
  const blob = new Blob([WORKER_BOOTSTRAP_JS], { type: 'application/javascript' });
  const blobUrl = URL.createObjectURL(blob);
  const worker = new Worker(blobUrl);
  warmWorker = worker;
  warmWorkerBlobUrl = blobUrl;
  activeWorkers.add(worker);
  return worker;
}

export function warmupPythonRuntime(): void {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return;
  try {
    const worker = getOrCreateWarmWorker();
    worker.postMessage({ id: 'warmup_' + Date.now(), warmupOnly: true });
  } catch { /* ignore */ }
}

export function terminateAllPythonWorkers(): void {
  for (const abort of Array.from(workerTerminators)) {
    try { abort(); } catch { /* ignore */ }
  }
  workerTerminators.clear();
  for (const w of activeWorkers) {
    try { w.terminate(); } catch { /* ignore */ }
  }
  activeWorkers.clear();
  destroyWarmWorker();
}

function buildTimeoutResult<T>(mode: 'run' | 'test', timeoutMs: number, message?: string): T {
  const errMsg = message || `Python worker execution timed out after ${timeoutMs}ms`;
  if (mode === 'run') {
    return {
      success: false,
      exitCode: 137,
      stdout: '',
      stderr: errMsg,
      durationMs: timeoutMs,
      timedOut: true
    } as unknown as T;
  }
  return {
    success: false,
    testsRun: 1,
    passed: 0,
    failed: 1,
    errors: 1,
    durationMs: timeoutMs,
    timedOut: true,
    results: [{
      name: 'Execution Timeout',
      type: 'timeout',
      status: 'error',
      error: errMsg,
      durationMs: timeoutMs
    }],
    stdout: '',
    stderr: errMsg
  } as unknown as T;
}

function executeInWorker<T>(
  code: string,
  mode: 'run' | 'test',
  timeoutMs: number,
  stdin?: string,
  onReady?: () => void
): Promise<T> {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return Promise.reject(new Error('Web Workers are not supported in this environment.'));
  }

  const safeTimeout = Math.min(Math.max(Number(timeoutMs) || 30000, 2000), 60000);

  const task = executionQueue.then(
    () =>
      new Promise<T>((resolve, reject) => {
        const worker = getOrCreateWarmWorker();
        const reqId = `py_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        let settled = false;
        let initTimer: ReturnType<typeof setTimeout> | null = null;
        let execTimer: ReturnType<typeof setTimeout> | null = null;

        const clearTimers = () => {
          if (initTimer) { clearTimeout(initTimer); initTimer = null; }
          if (execTimer) { clearTimeout(execTimer); execTimer = null; }
        };

        const detachHandlers = () => {
          clearTimers();
          workerTerminators.delete(abortHandler);
          if (worker.onmessage === onMessage) worker.onmessage = null;
          if (worker.onerror === onError) worker.onerror = null;
        };

        const abortHandler = () => {
          if (settled) return;
          settled = true;
          detachHandlers();
          resolve(buildTimeoutResult<T>(mode, safeTimeout, 'Python worker was terminated.'));
        };
        workerTerminators.add(abortHandler);

        const startExecTimer = () => {
          if (execTimer || settled) return;
          execTimer = setTimeout(() => {
            if (settled) return;
            settled = true;
            detachHandlers();
            destroyWarmWorker();
            resolve(buildTimeoutResult<T>(mode, safeTimeout));
          }, safeTimeout);
        };

        initTimer = setTimeout(() => {
          if (settled) return;
          settled = true;
          detachHandlers();
          destroyWarmWorker();
          resolve(
            buildTimeoutResult<T>(
              mode,
              WORKER_INIT_TIMEOUT_MS,
              `Python WebAssembly runtime initialization timed out after ${WORKER_INIT_TIMEOUT_MS}ms. Check network connectivity.`
            )
          );
        }, WORKER_INIT_TIMEOUT_MS);

        const onMessage = (ev: MessageEvent) => {
          const msg = ev.data || {};
          if (msg.id !== reqId) return;

          if (msg.kind === 'ready') {
            if (initTimer) {
              clearTimeout(initTimer);
              initTimer = null;
            }
            try { onReady?.(); } catch { /* ignore */ }
            startExecTimer();
            return;
          }

          if (settled) return;
          settled = true;
          detachHandlers();

          if (msg.ok && msg.result) {
            resolve(msg.result as T);
          } else {
            reject(new Error(msg.error || 'Python Web Worker execution error'));
          }
        };

        const onError = (err: ErrorEvent) => {
          if (settled) return;
          settled = true;
          detachHandlers();
          destroyWarmWorker();
          reject(new Error(err.message || 'Python Web Worker crashed'));
        };

        worker.onmessage = onMessage;
        worker.onerror = onError;
        worker.postMessage({ id: reqId, code, mode, stdin: stdin || '' });
      })
  );

  executionQueue = task.then(
    () => undefined,
    () => undefined
  );

  return task;
}

export async function runPythonScript(
  code: string,
  timeoutMs = 30000,
  stdin?: string,
  onReady?: () => void
): Promise<PythonExecResult> {
  if (typeof code !== 'string' || code.length > 100_000) {
    return {
      success: false,
      exitCode: 1,
      stdout: '',
      stderr: 'Valid Python code string (max 100KB) is required.',
      durationMs: 0
    };
  }
  return executeInWorker<PythonExecResult>(code, 'run', timeoutMs, stdin, onReady);
}

export async function runPythonTests(
  code: string,
  timeoutMs = 30000,
  stdin?: string,
  onReady?: () => void
): Promise<PythonTestRunResult> {
  if (typeof code !== 'string' || code.length > 100_000) {
    return {
      success: false,
      testsRun: 1,
      passed: 0,
      failed: 0,
      errors: 1,
      durationMs: 0,
      results: [{
        name: 'Input Validation',
        type: 'runtime_error',
        status: 'error',
        error: 'Valid Python code string (max 100KB) is required.',
        durationMs: 0
      }],
      stdout: '',
      stderr: 'Valid Python code string (max 100KB) is required.'
    };
  }
  return executeInWorker<PythonTestRunResult>(code, 'test', timeoutMs, stdin, onReady);
}
