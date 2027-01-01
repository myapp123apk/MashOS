// MashOS Isolated Client-Side Python Sandbox Runner
// Executes Python scripts & unit tests inside a reusable browser Web Worker
// using Pyodide (WebAssembly) with strict execution timeout termination — zero host OS execution.
import { inspectScriptPayload } from './kernelFirewall.ts';
import { osPrompt } from './osDialog.ts';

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
  needsInput?: boolean;
  inputPrompt?: string;
  inputsConsumed?: number;
}

export interface PythonExecResult {
  success: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut?: boolean;
  needsInput?: boolean;
  inputPrompt?: string;
  inputsConsumed?: number;
}

export interface PythonRunOptions {
  /** Custom async input handler invoked when Python calls input() with no remaining stdin lines. Return null to send EOF. */
  onInput?: (prompt: string, partialStdout: string) => Promise<string | null>;
  /** Set false to disable interactive prompting and raise EOFError immediately when stdin is empty. */
  interactive?: boolean;
  /** Maximum number of interactive input() prompts allowed per run (default 50). */
  maxInputs?: number;
}

const PYODIDE_CDN_SOURCES = [
  'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/',
  'https://unpkg.com/pyodide@0.26.4/full/',
  'https://cdn.jsdelivr.net/pyodide/v0.25.1/full/'
];

const PYTHON_HARNESS_CODE = `
import ast
import asyncio
import builtins
import collections
import heapq
import inspect
import io
import json
import sys
import time
import traceback
import types
import unittest

class _MashNeedsInput(BaseException):
    pass

class _MashTimerHandle:
    __slots__ = ('_when', '_callback', '_args', '_cancelled', '_loop', '_context')

    def __init__(self, when, callback, args, loop):
        self._when = when
        self._callback = callback
        self._args = args
        self._cancelled = False
        self._loop = loop
        self._context = None

    def cancel(self):
        self._cancelled = True

    def cancelled(self):
        return self._cancelled

    def when(self):
        return self._when

    def __lt__(self, other):
        return self._when < other._when

    def _run(self):
        if not self._cancelled:
            self._callback(*self._args)

class _MashHandle:
    __slots__ = ('_callback', '_args', '_cancelled')

    def __init__(self, callback, args):
        self._callback = callback
        self._args = args
        self._cancelled = False

    def cancel(self):
        self._cancelled = True

    def cancelled(self):
        return self._cancelled

    def _run(self):
        if not self._cancelled:
            self._callback(*self._args)

class _MashInlineLoop(asyncio.AbstractEventLoop):
    """Lightweight pure-Python event loop so asyncio.run() works inside Pyodide's active event loop."""

    def __init__(self):
        self._ready = collections.deque()
        self._scheduled = []
        self._running = False
        self._closed = False
        self._stopping = False
        self._debug = False
        self._task_factory = None
        self._exception_handler = None
        self._pending_input = None

    def get_debug(self):
        return self._debug

    def set_debug(self, enabled):
        self._debug = bool(enabled)

    def is_running(self):
        return self._running

    def is_closed(self):
        return self._closed

    def time(self):
        return time.monotonic()

    def stop(self):
        self._stopping = True

    def close(self):
        self._closed = True
        self._ready.clear()
        self._scheduled.clear()

    def set_task_factory(self, factory):
        self._task_factory = factory

    def get_task_factory(self):
        return self._task_factory

    def set_exception_handler(self, handler):
        self._exception_handler = handler

    def get_exception_handler(self):
        return self._exception_handler

    def default_exception_handler(self, context):
        exc = context.get('exception')
        if isinstance(exc, _MashNeedsInput):
            self._pending_input = exc
            self._stopping = True
            return
        msg = context.get('message', '')
        if exc is not None:
            traceback.print_exception(type(exc), exc, exc.__traceback__)
        elif msg:
            print(msg, file=sys.stderr)

    def call_exception_handler(self, context):
        exc = context.get('exception')
        if isinstance(exc, _MashNeedsInput):
            self._pending_input = exc
            self._stopping = True
            return
        if self._exception_handler is None:
            self.default_exception_handler(context)
        else:
            self._exception_handler(self, context)

    def call_soon(self, callback, *args, context=None):
        h = _MashHandle(callback, args)
        self._ready.append(h)
        return h

    def call_soon_threadsafe(self, callback, *args, context=None):
        return self.call_soon(callback, *args, context=context)

    def call_later(self, delay, callback, *args, context=None):
        return self.call_at(self.time() + max(0.0, float(delay or 0)), callback, *args, context=context)

    def call_at(self, when, callback, *args, context=None):
        h = _MashTimerHandle(when, callback, args, self)
        heapq.heappush(self._scheduled, h)
        return h

    def create_future(self):
        return asyncio.Future(loop=self)

    def create_task(self, coro, *, name=None, context=None):
        if self._task_factory is not None:
            return self._task_factory(self, coro)
        kwargs = {'loop': self}
        if name is not None:
            kwargs['name'] = name
        return asyncio.Task(coro, **kwargs)

    def _run_once(self):
        while self._scheduled and self._scheduled[0]._cancelled:
            heapq.heappop(self._scheduled)
        if not self._ready and self._scheduled:
            delay = self._scheduled[0]._when - self.time()
            if delay > 0:
                time.sleep(min(delay, 0.25))
        now = self.time()
        while self._scheduled and self._scheduled[0]._when <= now:
            handle = heapq.heappop(self._scheduled)
            if not handle._cancelled:
                self._ready.append(handle)
        ntodo = len(self._ready)
        for _ in range(ntodo):
            if not self._ready or self._stopping:
                break
            handle = self._ready.popleft()
            if not handle._cancelled:
                try:
                    handle._run()
                except _MashNeedsInput as mi:
                    self._pending_input = mi
                    self._stopping = True
                    return

    def run_until_complete(self, future):
        if self._running:
            raise RuntimeError('This event loop is already running')
        if not asyncio.isfuture(future):
            future = self.create_task(future)
        prev_running = asyncio.events._get_running_loop()
        asyncio.events._set_running_loop(self)
        self._running = True
        self._stopping = False
        self._pending_input = None
        try:
            while not future.done() and not self._stopping:
                self._run_once()
            if self._pending_input is not None:
                raise self._pending_input
            if not future.done():
                raise RuntimeError('Event loop stopped before Future completed.')
            return future.result()
        finally:
            self._running = False
            asyncio.events._set_running_loop(prev_running)

    def run_forever(self):
        prev_running = asyncio.events._get_running_loop()
        asyncio.events._set_running_loop(self)
        self._running = True
        self._stopping = False
        self._pending_input = None
        try:
            while not self._stopping:
                if not self._ready and not self._scheduled:
                    break
                self._run_once()
            if self._pending_input is not None:
                raise self._pending_input
        finally:
            self._running = False
            asyncio.events._set_running_loop(prev_running)

    async def shutdown_asyncgens(self):
        return None

    async def shutdown_default_executor(self, timeout=None):
        return None

def _make_mash_asyncio_run(orig_run):
    def _mash_asyncio_run(main, *, debug=None, loop_factory=None):
        try:
            asyncio.get_running_loop()
            in_running_loop = True
        except RuntimeError:
            in_running_loop = False
        if not in_running_loop:
            if loop_factory is not None:
                return orig_run(main, debug=debug, loop_factory=loop_factory)
            return orig_run(main, debug=debug)
        if not asyncio.iscoroutine(main):
            raise ValueError(f'a coroutine was expected, got {main!r}')
        loop = _MashInlineLoop()
        if debug is not None:
            loop.set_debug(debug)
        prev_loop = None
        try:
            try:
                prev_loop = asyncio.get_event_loop_policy().get_event_loop()
            except Exception:
                prev_loop = None
            asyncio.set_event_loop(loop)
            return loop.run_until_complete(main)
        finally:
            try:
                pending = asyncio.all_tasks(loop)
                for task in pending:
                    task.cancel()
                if pending:
                    loop.run_until_complete(asyncio.gather(*pending, return_exceptions=True))
            except _MashNeedsInput:
                pass
            except Exception:
                pass
            loop.close()
            try:
                asyncio.set_event_loop(prev_loop)
            except Exception:
                pass
    return _mash_asyncio_run

def __mash_run(code_str, mode, stdin_str='', stdin_lines_json='', interactive_mode=False, eof_on_empty=False, rand_seed=None):
    start_total = time.perf_counter()
    stdout_buf = io.StringIO()
    stderr_buf = io.StringIO()
    if isinstance(stdin_lines_json, str) and stdin_lines_json:
        try:
            parsed_lines = json.loads(stdin_lines_json)
            stdin_lines = [str(x) for x in parsed_lines] if isinstance(parsed_lines, list) else []
        except Exception:
            stdin_lines = stdin_str.splitlines() if isinstance(stdin_str, str) and stdin_str else []
    else:
        stdin_lines = stdin_str.splitlines() if isinstance(stdin_str, str) and stdin_str else []
    stdin_idx = [0]
    in_test_case = [False]

    def __mash_input(prompt=''):
        if prompt:
            stdout_buf.write(str(prompt))
        if stdin_idx[0] < len(stdin_lines):
            val = stdin_lines[stdin_idx[0]]
            stdin_idx[0] += 1
            stdout_buf.write(val + '\\n')
            return val
        if interactive_mode and not eof_on_empty and not in_test_case[0]:
            raise _MashNeedsInput(str(prompt))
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
    old_asyncio_run = asyncio.run

    user_mod = types.ModuleType('__main__')
    user_mod.__file__ = 'user_script.py'
    user_mod.__builtins__ = builtins

    sys.stdout = stdout_buf
    sys.stderr = stderr_buf
    sys.modules['__main__'] = user_mod
    sys.argv = ['user_script.py']
    builtins.input = __mash_input
    asyncio.run = _make_mash_asyncio_run(old_asyncio_run)

    try:
        if mode == 'test':
            def _noop_unittest_main(*args, **kwargs):
                return None
            unittest.main = _noop_unittest_main

        try:
            if rand_seed is not None:
                import random as _mash_random
                _mash_random.seed(rand_seed)
            compiled = compile(code_str, 'user_script.py', 'exec')
            exec(compiled, user_mod.__dict__)
        except _MashNeedsInput as _mi:
            dur = round((time.perf_counter() - start_total) * 1000, 2)
            if mode == 'run':
                return json.dumps({
                    'success': False,
                    'needsInput': True,
                    'inputPrompt': str(_mi),
                    'inputsConsumed': stdin_idx[0],
                    'exitCode': 0,
                    'stdout': stdout_buf.getvalue(),
                    'stderr': stderr_buf.getvalue(),
                    'durationMs': dur
                })
            return json.dumps({
                'success': False,
                'needsInput': True,
                'inputPrompt': str(_mi),
                'inputsConsumed': stdin_idx[0],
                'testsRun': 0,
                'passed': 0,
                'failed': 0,
                'errors': 0,
                'durationMs': dur,
                'results': [],
                'stdout': stdout_buf.getvalue(),
                'stderr': stderr_buf.getvalue()
            })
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

        in_test_case[0] = True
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
        asyncio.run = old_asyncio_run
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
  var stdinLinesJson = typeof payload.stdinLinesJson === 'string' ? payload.stdinLinesJson : '';
  var interactiveMode = Boolean(payload.interactiveMode);
  var eofOnEmpty = Boolean(payload.eofOnEmpty);
  var randSeed = (typeof payload.randSeed === 'number' && isFinite(payload.randSeed)) ? Math.floor(payload.randSeed) : null;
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
    pyodide.globals.set('__mash_user_stdin_lines__', stdinLinesJson);
    pyodide.globals.set('__mash_interactive__', interactiveMode);
    pyodide.globals.set('__mash_eof_on_empty__', eofOnEmpty);
    pyodide.globals.set('__mash_rand_seed__', randSeed);

    var jsonResult = await pyodide.runPythonAsync('__mash_run(__mash_user_code__, __mash_run_mode__, __mash_user_stdin__, __mash_user_stdin_lines__, __mash_interactive__, __mash_eof_on_empty__, __mash_rand_seed__)');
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

interface WorkerExecExtras {
  stdinLinesJson?: string;
  interactiveMode?: boolean;
  eofOnEmpty?: boolean;
  randSeed?: number | null;
}

function executeInWorker<T>(
  code: string,
  mode: 'run' | 'test',
  timeoutMs: number,
  stdin?: string,
  onReady?: () => void,
  extras?: WorkerExecExtras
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
        worker.postMessage({
          id: reqId,
          code,
          mode,
          stdin: stdin || '',
          stdinLinesJson: extras?.stdinLinesJson || '',
          interactiveMode: Boolean(extras?.interactiveMode),
          eofOnEmpty: Boolean(extras?.eofOnEmpty),
          randSeed: typeof extras?.randSeed === 'number' ? extras.randSeed : null
        });
      })
  );

  executionQueue = task.then(
    () => undefined,
    () => undefined
  );

  return task;
}

function parseInitialStdinLines(stdin?: string): string[] {
  if (!stdin) return [];
  const normalized = stdin.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const trimmed = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
  return trimmed.length > 0 ? trimmed.split('\n') : [];
}

function defaultInteractivePrompt(prompt: string, partialStdout: string): Promise<string | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  const tailLines = (partialStdout || '').trimEnd().split('\n').slice(-4).join('\n').trim();
  const message = prompt
    ? (tailLines && tailLines !== prompt.trim() ? `${tailLines}\n\n${prompt}` : prompt)
    : (tailLines ? `${tailLines}\n\nEnter input for your Python script:` : 'Enter input for your Python script:');
  return osPrompt({
    title: 'Python input()',
    message,
    placeholder: 'Type value and press Enter...',
    confirmText: 'Submit',
    cancelText: 'Cancel (EOF)'
  });
}

export async function runPythonScript(
  code: string,
  timeoutMs = 30000,
  stdin?: string,
  onReady?: () => void,
  options?: PythonRunOptions
): Promise<PythonExecResult> {
  const fwVerdict = inspectScriptPayload(code, 'python');
  if (!fwVerdict.allowed) {
    return {
      success: false,
      exitCode: 1,
      stdout: '',
      stderr: `Kernel Firewall [${fwVerdict.ruleId || 'KFW-SCR'}]: ${fwVerdict.reason || 'Script payload blocked.'}`,
      durationMs: 0
    };
  }

  const canPrompt = options?.interactive !== false && (typeof options?.onInput === 'function' || typeof document !== 'undefined');
  const promptFn = options?.onInput || defaultInteractivePrompt;
  const maxInputs = Math.min(Math.max(Number(options?.maxInputs) || 50, 1), 200);
  const stdinLines = parseInitialStdinLines(stdin);
  const randSeed = canPrompt ? Math.floor(Math.random() * 0x7fffffff) : null;
  let eofOnEmpty = false;
  let readyFired = false;

  const notifyReady = () => {
    if (readyFired) return;
    readyFired = true;
    onReady?.();
  };

  for (let turn = 0; turn <= maxInputs; turn++) {
    const res = await executeInWorker<PythonExecResult>(
      code,
      'run',
      timeoutMs,
      stdin,
      notifyReady,
      {
        stdinLinesJson: stdinLines.length > 0 || turn > 0 ? JSON.stringify(stdinLines) : '',
        interactiveMode: canPrompt && !eofOnEmpty && turn < maxInputs,
        eofOnEmpty,
        randSeed
      }
    );

    if (!res.needsInput || !canPrompt) {
      return res;
    }

    if (turn >= maxInputs) {
      return {
        ...res,
        needsInput: false,
        exitCode: 1,
        stderr: `${res.stderr || ''}EOFError: Stopped after ${maxInputs} interactive input() prompts.\n`
      };
    }

    const answer = await promptFn(res.inputPrompt || '', res.stdout || '');
    if (answer === null) {
      eofOnEmpty = true;
    } else {
      stdinLines.push(answer);
    }
  }

  return executeInWorker<PythonExecResult>(code, 'run', timeoutMs, stdin, notifyReady, {
    stdinLinesJson: JSON.stringify(stdinLines),
    interactiveMode: false,
    eofOnEmpty: true,
    randSeed
  });
}

export async function runPythonTests(
  code: string,
  timeoutMs = 30000,
  stdin?: string,
  onReady?: () => void,
  options?: PythonRunOptions
): Promise<PythonTestRunResult> {
  const fwVerdict = inspectScriptPayload(code, 'python');
  if (!fwVerdict.allowed) {
    const errText = `Kernel Firewall [${fwVerdict.ruleId || 'KFW-SCR'}]: ${fwVerdict.reason || 'Script payload blocked.'}`;
    return {
      success: false,
      testsRun: 1,
      passed: 0,
      failed: 0,
      errors: 1,
      durationMs: 0,
      results: [{
        name: 'Kernel Firewall Check',
        type: 'security_error',
        status: 'error',
        error: errText,
        durationMs: 0
      }],
      stdout: '',
      stderr: errText
    };
  }

  const canPrompt = options?.interactive !== false && (typeof options?.onInput === 'function' || typeof document !== 'undefined');
  const promptFn = options?.onInput || defaultInteractivePrompt;
  const maxInputs = Math.min(Math.max(Number(options?.maxInputs) || 50, 1), 200);
  const stdinLines = parseInitialStdinLines(stdin);
  const randSeed = canPrompt ? Math.floor(Math.random() * 0x7fffffff) : null;
  let eofOnEmpty = false;
  let readyFired = false;

  const notifyReady = () => {
    if (readyFired) return;
    readyFired = true;
    onReady?.();
  };

  for (let turn = 0; turn <= maxInputs; turn++) {
    const res = await executeInWorker<PythonTestRunResult>(
      code,
      'test',
      timeoutMs,
      stdin,
      notifyReady,
      {
        stdinLinesJson: stdinLines.length > 0 || turn > 0 ? JSON.stringify(stdinLines) : '',
        interactiveMode: canPrompt && !eofOnEmpty && turn < maxInputs,
        eofOnEmpty,
        randSeed
      }
    );

    if (!res.needsInput || !canPrompt) {
      return res;
    }

    if (turn >= maxInputs) {
      return {
        ...res,
        needsInput: false,
        testsRun: 1,
        errors: 1,
        stderr: `${res.stderr || ''}EOFError: Stopped after ${maxInputs} interactive input() prompts.\n`
      };
    }

    const answer = await promptFn(res.inputPrompt || '', res.stdout || '');
    if (answer === null) {
      eofOnEmpty = true;
    } else {
      stdinLines.push(answer);
    }
  }

  return executeInWorker<PythonTestRunResult>(code, 'test', timeoutMs, stdin, notifyReady, {
    stdinLinesJson: JSON.stringify(stdinLines),
    interactiveMode: false,
    eofOnEmpty: true,
    randSeed
  });
}
