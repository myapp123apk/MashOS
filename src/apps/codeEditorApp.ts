// MashOS Multi-Tab Code & Markdown Studio Application with Integrated Live Code Test Runner
import { filesystem } from '../core/filesystem.ts';
import { appChangeTracker } from '../core/appChangeTracker.ts';
import { notifications } from '../core/notifications.ts';
import { osPrompt } from '../core/osDialog.ts';
import { runPythonScript, runPythonTests, terminateAllPythonWorkers, warmupPythonRuntime } from '../core/pythonRunner.ts';
import {
  MASHSCRIPT_TEMPLATES,
  compileMashScript,
  mountMashScriptInto,
  parseMashScript,
  type MashScriptSession
} from '../core/mashScriptEngine.ts';
import { launchMashScriptWindow } from './mashScriptApp.ts';
import { mountMashProfilerPanel } from '../core/mashscript/profilerUi.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';
import { buildSandboxedPreviewDoc, canPreviewLanguage, INTERACTIVE_PREVIEW_SANDBOX, isPythonLanguage } from './ai/aiShared.ts';
import { mountPythonPreviewPanel, type PythonPreviewHandle } from './ai/pythonPreviewPanel.ts';
import {
  detectLanguageFromFilename,
  getLanguageDef,
  getLanguagesGroupedByCategory,
  getPrimaryExtension,
  LANGUAGE_REGISTRY
} from '../core/languageRegistry.ts';
import {
  computeCodeStats,
  executeLocalSql,
  formatByteSize,
  formatCode,
  minifyCode,
  toggleCommentLines,
  validateCodeSyntax
} from '../core/languageTools.ts';

export interface EditorTab {
  id: string;
  name: string;
  path: string;
  content: string;
  isDirty: boolean;
  language: string;
}

export interface TestLog {
  type: 'log' | 'info' | 'warn' | 'error' | 'success' | 'result';
  text: string;
  time: string;
}

export const codeEditorApp: AppDefinition = {
  id: 'codeeditor',
  name: 'Code Studio',
  icon: 'code-xml',
  width: '840px',
  height: '580px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-900 text-slate-100 font-sans text-xs select-none relative" id="mash-code-studio">
        <!-- Top Toolbar -->
        <div class="h-10 bg-slate-950 border-b border-slate-800 px-3 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
          <div class="flex items-center space-x-1.5 shrink-0">
            <span class="text-xs font-bold text-sky-400 flex items-center space-x-1.5 mr-1">
              <i data-lucide="code" class="w-4 h-4"></i>
              <span class="hidden sm:inline">Code Studio</span>
            </span>
            <div class="h-4 w-[1px] bg-slate-800 hidden sm:block"></div>
            <!-- File Actions -->
            <button onclick="window.MashCodeCtrl.newFile()" title="New File"
              class="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded flex items-center space-x-1 transition cursor-pointer">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i>
              <span>New</span>
            </button>
            <button onclick="window.MashCodeCtrl.newPythonFile()" title="New Python (.py) File"
              class="px-2 py-1 bg-sky-900/50 hover:bg-sky-800/70 text-sky-300 border border-sky-500/30 rounded flex items-center space-x-1 transition cursor-pointer font-semibold whitespace-nowrap shrink-0">
              <i data-lucide="file-code" class="w-3.5 h-3.5"></i>
              <span>+ .py</span>
            </button>
            <button onclick="window.MashCodeCtrl.newMashScriptFile()" title="New MashScript (.msh) App"
              class="px-2 py-1 bg-emerald-900/50 hover:bg-emerald-800/70 text-emerald-300 border border-emerald-500/30 rounded flex items-center space-x-1 transition cursor-pointer font-semibold whitespace-nowrap shrink-0">
              <i data-lucide="terminal-square" class="w-3.5 h-3.5"></i>
              <span>+ .msh</span>
            </button>
            <button onclick="window.MashCodeCtrl.openFileDialog()" title="Open from Filesystem"
              class="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded flex items-center space-x-1 transition cursor-pointer whitespace-nowrap shrink-0">
              <i data-lucide="folder-open" class="w-3.5 h-3.5"></i>
              <span>Open</span>
            </button>
            <button onclick="window.MashCodeCtrl.saveActiveTab()" title="Save (Ctrl+S)"
              class="px-2 py-1 bg-sky-600 hover:bg-sky-500 text-white font-medium rounded flex items-center space-x-1 transition cursor-pointer shadow-xs whitespace-nowrap shrink-0">
              <i data-lucide="save" class="w-3.5 h-3.5"></i>
              <span>Save</span>
            </button>

            <select id="code-lang-select" onchange="window.MashCodeCtrl.setActiveLanguage(this.value)" title="Active Language"
              class="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded text-[11px] font-mono outline-none cursor-pointer max-w-[140px]">
              ${getLanguagesGroupedByCategory()
                .map(
                  (g) =>
                    `<optgroup label="${escapeHTML(g.category)}">${g.languages
                      .map((l) => `<option value="${escapeHTML(l.id)}">${escapeHTML(l.name)}</option>`)
                      .join('')}</optgroup>`
                )
                .join('')}
            </select>

            <!-- Prominent Test & Run Button -->
            <button onclick="window.MashCodeCtrl.runTest()" id="code-btn-run" title="Run / Check Code (F5 / Ctrl+Enter)"
              class="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded flex items-center space-x-1.5 transition cursor-pointer shadow-md whitespace-nowrap shrink-0">
              <i data-lucide="play" class="w-3.5 h-3.5 fill-current"></i>
              <span>Run &amp; Check</span>
            </button>
            <button onclick="window.MashCodeCtrl.openTemplateModal()" id="code-btn-templates" title="Browse starter & unit test templates for any language"
              class="px-2 py-1 bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30 rounded flex items-center space-x-1 transition cursor-pointer whitespace-nowrap shrink-0">
              <i data-lucide="layout-template" class="w-3.5 h-3.5"></i>
              <span class="hidden md:inline">Templates</span>
            </button>
          </div>

          <!-- Right View Controls -->
          <div class="flex items-center space-x-1.5 shrink-0">
            <button onclick="window.MashCodeCtrl.toggleTestDrawer()" id="code-btn-test-drawer"
              class="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded flex items-center space-x-1 transition cursor-pointer whitespace-nowrap shrink-0">
              <i data-lucide="terminal" class="w-3.5 h-3.5 text-emerald-400"></i>
              <span>Console</span>
            </button>
            <button onclick="window.MashCodeCtrl.togglePreview()" id="code-btn-preview"
              class="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded flex items-center space-x-1 transition cursor-pointer whitespace-nowrap shrink-0">
              <i data-lucide="eye" class="w-3.5 h-3.5 text-sky-400"></i>
              <span>Preview</span>
            </button>
          </div>
        </div>

        <!-- Secondary Language & Editor Tools Bar -->
        <div class="h-8 bg-slate-900/90 border-b border-slate-800/80 px-3 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar text-[10px]">
          <div class="flex items-center space-x-1 shrink-0">
            <button type="button" onclick="window.MashCodeCtrl.formatActiveCode()" title="Format Code (Shift+Alt+F)"
              class="px-2 py-0.5 bg-slate-800/90 hover:bg-slate-700 text-slate-200 rounded border border-slate-700/80 cursor-pointer flex items-center space-x-1">
              <span>Format</span>
            </button>
            <button type="button" onclick="window.MashCodeCtrl.checkSyntaxOnly()" title="Validate Syntax & Structure"
              class="px-2 py-0.5 bg-slate-800/90 hover:bg-slate-700 text-sky-300 rounded border border-slate-700/80 cursor-pointer">
              Check
            </button>
            <button type="button" id="code-btn-minify" onclick="window.MashCodeCtrl.minifyActiveCode()" title="Minify (JSON/CSS/HTML/XML/SVG/SQL)"
              class="hidden px-2 py-0.5 bg-slate-800/90 hover:bg-slate-700 text-violet-300 rounded border border-slate-700/80 cursor-pointer">
              Minify
            </button>
            <button type="button" onclick="window.MashCodeCtrl.toggleCommentSelection()" title="Toggle Comment (Ctrl+/)"
              class="px-2 py-0.5 bg-slate-800/90 hover:bg-slate-700 text-slate-200 rounded border border-slate-700/80 cursor-pointer font-mono">
              //
            </button>
            <button type="button" onclick="window.MashCodeCtrl.toggleSnippetsPanel()" id="code-btn-snippets" title="Language Snippets & CLI Commands"
              class="px-2 py-0.5 bg-slate-800/90 hover:bg-slate-700 text-emerald-300 rounded border border-slate-700/80 cursor-pointer">
              Snippets
            </button>
            <button type="button" onclick="window.MashCodeCtrl.toggleFindBar()" id="code-btn-find" title="Find & Replace (Ctrl+F)"
              class="px-2 py-0.5 bg-slate-800/90 hover:bg-slate-700 text-slate-200 rounded border border-slate-700/80 cursor-pointer">
              Find
            </button>
            <button type="button" onclick="window.MashCodeCtrl.downloadActiveFile()" title="Download Active File"
              class="px-2 py-0.5 bg-slate-800/90 hover:bg-slate-700 text-slate-200 rounded border border-slate-700/80 cursor-pointer">
              Export
            </button>
          </div>
          <div class="flex items-center space-x-1.5 shrink-0 font-mono text-slate-400">
            <span id="code-runtime-badge" class="px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 border border-slate-700/60">Sandbox JS</span>
            <button type="button" id="code-btn-wrap" onclick="window.MashCodeCtrl.toggleWordWrap()" title="Toggle Word Wrap"
              class="px-1.5 py-0.5 bg-slate-800/90 hover:bg-slate-700 text-slate-300 rounded border border-slate-700/80 cursor-pointer">
              Wrap
            </button>
            <button type="button" id="code-btn-tabsize" onclick="window.MashCodeCtrl.toggleTabSize()" title="Switch indent size (2 / 4 spaces)"
              class="px-1.5 py-0.5 bg-slate-800/90 hover:bg-slate-700 text-slate-300 rounded border border-slate-700/80 cursor-pointer">
              Spaces: 2
            </button>
            <button type="button" onclick="window.MashCodeCtrl.adjustFontSize(-1)" title="Decrease Font Size"
              class="px-1.5 py-0.5 bg-slate-800/90 hover:bg-slate-700 text-slate-300 rounded border border-slate-700/80 cursor-pointer">
              A-
            </button>
            <button type="button" onclick="window.MashCodeCtrl.adjustFontSize(1)" title="Increase Font Size"
              class="px-1.5 py-0.5 bg-slate-800/90 hover:bg-slate-700 text-slate-300 rounded border border-slate-700/80 cursor-pointer">
              A+
            </button>
          </div>
        </div>

        <!-- Find & Replace Bar (Hidden by default) -->
        <div id="code-find-bar" class="hidden h-9 bg-slate-950 border-b border-slate-800 px-3 flex items-center gap-2 text-[11px]">
          <input id="code-find-input" type="text" placeholder="Find..."
            class="w-40 px-2 py-1 bg-slate-900 border border-slate-700 rounded text-slate-100 outline-none focus:border-sky-500 font-mono"
            onkeydown="if(event.key==='Enter'){event.preventDefault();window.MashCodeCtrl.findNext();}else if(event.key==='Escape'){window.MashCodeCtrl.toggleFindBar(false);}" />
          <input id="code-replace-input" type="text" placeholder="Replace with..."
            class="w-40 px-2 py-1 bg-slate-900 border border-slate-700 rounded text-slate-100 outline-none focus:border-sky-500 font-mono" />
          <button type="button" onclick="window.MashCodeCtrl.findNext()" class="px-2 py-1 bg-slate-800 hover:bg-slate-700 rounded text-slate-200 cursor-pointer">Next</button>
          <button type="button" onclick="window.MashCodeCtrl.replaceOne()" class="px-2 py-1 bg-slate-800 hover:bg-slate-700 rounded text-slate-200 cursor-pointer">Replace</button>
          <button type="button" onclick="window.MashCodeCtrl.replaceAll()" class="px-2 py-1 bg-sky-700 hover:bg-sky-600 rounded text-white cursor-pointer">All</button>
          <span id="code-find-count" class="text-[10px] text-slate-400 font-mono ml-auto"></span>
          <button type="button" onclick="window.MashCodeCtrl.toggleFindBar(false)" class="text-slate-400 hover:text-white cursor-pointer px-1">×</button>
        </div>

        <!-- Tab Bar -->
        <div class="h-8 bg-slate-950/80 border-b border-slate-800/80 flex items-center px-2 overflow-x-auto space-x-1" id="code-tab-bar">
          <!-- Populated dynamically -->
        </div>

        <!-- Main Workspace: Split Editor, Preview & Test Console -->
        <div class="flex-1 flex flex-col overflow-hidden relative">
          <!-- Upper Editor & Preview Area -->
          <div class="flex-1 flex overflow-hidden relative" id="code-main-split">
            <!-- Code Editor Pane -->
            <div class="flex-1 flex bg-slate-900 relative" id="code-editor-pane">
              <!-- Line Numbers Column -->
              <div class="w-11 py-3 bg-slate-950/50 text-slate-500 font-mono text-[11px] text-right pr-2 select-none border-r border-slate-800 overflow-hidden leading-5" id="code-line-numbers">
                1
              </div>
              <!-- Textarea -->
              <textarea id="code-editor-textarea" spellcheck="false"
                onscroll="window.MashCodeCtrl.syncScroll()"
                oninput="window.MashCodeCtrl.onTextChange()"
                onkeydown="window.MashCodeCtrl.onKeyDown(event)"
                onclick="window.MashCodeCtrl.updateCursorPos()"
                onkeyup="window.MashCodeCtrl.updateCursorPos()"
                class="flex-1 p-3 bg-transparent text-slate-100 font-mono text-[11px] outline-none resize-none leading-5 whitespace-pre overflow-auto"></textarea>

              <!-- Snippets & CLI Reference Popover -->
              <div id="code-snippets-panel" class="hidden absolute right-3 top-3 z-30 w-72 max-h-80 overflow-y-auto bg-slate-950/95 border border-slate-700 rounded-xl shadow-2xl p-3 space-y-2.5 text-[11px]">
                <!-- Populated dynamically -->
              </div>
            </div>

            <!-- Split Preview Pane (Hidden by default) -->
            <div class="hidden w-1/2 bg-slate-950 p-4 border-l border-slate-800 overflow-y-auto select-text prose prose-invert max-w-none text-xs" id="code-preview-pane">
              <!-- Rendered preview -->
            </div>
          </div>

          <!-- Bottom Test & Output Console Drawer -->
          <div class="hidden h-64 bg-slate-950 border-t border-slate-800 flex flex-col" id="code-test-drawer">
            <!-- Drawer Header -->
            <div class="h-8 bg-slate-900 px-3 flex items-center justify-between border-b border-slate-800 text-[11px]">
              <div class="flex items-center space-x-3">
                <span class="font-bold text-slate-200 flex items-center space-x-1.5">
                  <i data-lucide="flask-conical" class="w-3.5 h-3.5 text-emerald-400"></i>
                  <span>Test Runner</span>
                </span>
                <span id="code-test-status" class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-400">
                  Ready
                </span>
                <span id="code-test-time" class="text-[10px] text-slate-500 font-mono"></span>

                <!-- Drawer View Tabs -->
                <div class="flex items-center space-x-1 ml-2 bg-slate-950/60 p-0.5 rounded border border-slate-800">
                  <button id="code-tab-btn-suite" onclick="window.MashCodeCtrl.switchDrawerTab('suite')"
                    class="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 cursor-pointer whitespace-nowrap shrink-0">
                    Test Suite
                  </button>
                  <button id="code-tab-btn-logs" onclick="window.MashCodeCtrl.switchDrawerTab('logs')"
                    class="px-2 py-0.5 rounded text-[10px] font-medium text-slate-400 hover:text-white cursor-pointer whitespace-nowrap shrink-0">
                    Output Logs
                  </button>
                </div>
              </div>
              <div class="flex items-center space-x-2">
                <button onclick="window.MashCodeCtrl.runTest()" class="text-emerald-400 hover:text-emerald-300 font-semibold cursor-pointer flex items-center space-x-1 whitespace-nowrap shrink-0">
                  <i data-lucide="refresh-cw" class="w-3 h-3"></i>
                  <span>Re-run</span>
                </button>
                <button onclick="window.MashCodeCtrl.clearTestLogs()" class="text-slate-400 hover:text-white cursor-pointer">
                  Clear
                </button>
                <button onclick="window.MashCodeCtrl.toggleTestDrawer()" class="text-slate-400 hover:text-white cursor-pointer">
                  ×
                </button>
              </div>
            </div>

            <!-- Drawer Content: Split Logs, Suite View, MashScript Guide & Live Sandbox -->
            <div class="flex-1 flex overflow-hidden relative">
              <!-- Structured Test Suite Results Panel -->
              <div class="flex-1 overflow-y-auto p-3 space-y-2 select-text bg-[#090d16]" id="code-test-suite-view">
                <div class="text-slate-500 italic text-[11px] py-6 text-center space-y-2">
                  <div>Click <strong class="text-emerald-400 font-mono">Run &amp; Test</strong> (or press F5) to run MashScript (.msh) apps, Python scripts, or JS/HTML code.</div>
                  <div class="text-[10px] text-slate-500">Try <span class="text-emerald-400 font-mono">+ .msh</span> for a beginner-friendly Hello World app in one language.</div>
                </div>
              </div>

              <!-- Raw Console Logs Panel (Toggled via tab) -->
              <div class="hidden flex-1 overflow-y-auto p-3 font-mono text-[11px] space-y-1 select-text bg-[#090d16]" id="code-test-logs">
                <div class="text-slate-500 italic">No console logs yet.</div>
              </div>

              <!-- HTML Live Frame (Shown for HTML files) -->
              <div class="hidden w-1/2 border-l border-slate-800 bg-white" id="code-test-html-pane">
                <iframe id="code-test-iframe" class="w-full h-full border-none" sandbox="${INTERACTIVE_PREVIEW_SANDBOX}" allow="fullscreen; pointer-lock"></iframe>
              </div>
            </div>
          </div>
        </div>

        <!-- Status Footer -->
        <div class="h-6 bg-slate-950 border-t border-slate-800 px-3 flex items-center justify-between text-[10px] text-slate-400 font-mono">
          <div class="flex items-center space-x-3 truncate">
            <span id="code-status-path" class="truncate max-w-[200px]">Unsaved</span>
            <span id="code-status-dirty" class="hidden text-amber-400">• Unsaved</span>
          </div>
          <div class="flex items-center space-x-3 shrink-0">
            <span id="code-cursor-pos">Ln 1, Col 1</span>
            <span id="code-doc-stats" class="hidden sm:inline text-slate-500">1 ln · 0 B</span>
            <span id="code-status-lang" class="text-sky-300">JavaScript</span>
            <span>UTF-8</span>
          </div>
        </div>

        <!-- Open File Modal Dialog -->
        <div id="code-open-modal" class="hidden absolute inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div class="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-4 space-y-3">
            <div class="flex items-center justify-between border-b border-slate-800 pb-2">
              <h4 class="font-bold text-sm text-white">Open File from MashOS</h4>
              <button onclick="document.getElementById('code-open-modal')?.classList.add('hidden')" class="text-slate-400 hover:text-white cursor-pointer">×</button>
            </div>
            <div class="max-h-60 overflow-y-auto divide-y divide-slate-800/60" id="code-modal-file-list">
              <!-- Files listed here -->
            </div>
          </div>
        </div>

        <!-- Language Template Picker Modal -->
        <div id="code-template-modal" class="hidden absolute inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
          <div class="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-4 flex flex-col max-h-[85%] space-y-3">
            <div class="flex items-center justify-between border-b border-slate-800 pb-2 gap-3">
              <div>
                <h4 class="font-bold text-sm text-white">Language Templates &amp; Test Boilerplates</h4>
                <p class="text-[10px] text-slate-400">Pick any of ${LANGUAGE_REGISTRY.length} languages to open a Starter or Unit Test tab.</p>
              </div>
              <button type="button" onclick="document.getElementById('code-template-modal')?.classList.add('hidden')" class="text-slate-400 hover:text-white cursor-pointer text-lg leading-none px-1">×</button>
            </div>
            <input id="code-template-filter" type="text" placeholder="Filter languages (e.g. rust, python, sql, docker, swift)..."
              oninput="window.MashCodeCtrl.renderTemplateList(this.value)"
              class="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 text-xs outline-none focus:border-sky-500" />
            <div class="flex-1 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-1" id="code-template-list">
              <!-- Populated dynamically -->
            </div>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashCodeCtrl = {
      tabs: [] as EditorTab[],
      activeTabId: '',
      showPreview: false,
      mashPreviewMode: 'preview' as 'preview' | 'compiled' | 'ast' | 'profiler',
      showTestDrawer: false,
      wordWrap: false,
      tabSize: 2 as 2 | 4,
      fontSize: 11,
      testLogs: [] as TestLog[],
      _activeSandboxCleanup: null as (() => void) | null,
      _activeWorkerTimer: null as ReturnType<typeof setTimeout> | null,
      _activeMashPreviewSession: null as MashScriptSession | null,
      _activeMashCanvasHost: null as HTMLElement | null,
      _activeMashSourceKey: '' as string,
      _activeProfilerCleanup: null as (() => void) | null,
      _activePythonPreviewHandle: null as PythonPreviewHandle | null,

      async init() {
        if ((window as any).MashCodePending) {
          const { path, test } = (window as any).MashCodePending;
          (window as any).MashCodePending = null;
          await this.openFile(path);
          if (test) {
            this.openTestDrawer();
            this.runTest();
          }
          return;
        }

        if (this.tabs.length === 0) {
          this.addTab(
            'untitled.js',
            '',
            '// MashOS Code Studio\nconsole.log("Ready to code.");\n',
            'javascript'
          );
        }
        warmupPythonRuntime();
        this.renderTabs();
        this.syncEditorWithActiveTab();
      },

      addTab(name: string, path: string, content: string, language?: string) {
        const existing = this.tabs.find((t: EditorTab) => t.path === path && path !== '');
        if (existing) {
          this.activeTabId = existing.id;
          this.renderTabs();
          this.syncEditorWithActiveTab();
          return;
        }

        const detectedLang = language || detectLanguage(name);
        const id = `tab-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
        this.tabs.push({
          id,
          name,
          path,
          content,
          isDirty: false,
          language: detectedLang
        });
        this.activeTabId = id;
        this.renderTabs();
        this.syncEditorWithActiveTab();
      },

      async openFile(path: string) {
        const node = filesystem.getNode(path);
        if (node && node.type === 'file') {
          const name = path.includes('/') ? path.split('/').pop() || 'file' : path;
          const content = await filesystem.ensureFileContent(path);
          this.addTab(name, path, content || '');
        }
      },

      async openAndTest(path: string) {
        await this.openFile(path);
        this.openTestDrawer();
        this.runTest();
      },

      closeTab(id: string, e: Event) {
        e.stopPropagation();
        if (this.tabs.length <= 1) {
          return;
        }
        const idx = this.tabs.findIndex((t: EditorTab) => t.id === id);
        this.tabs = this.tabs.filter((t: EditorTab) => t.id !== id);
        if (this.activeTabId === id) {
          const next = this.tabs[Math.max(0, idx - 1)];
          this.activeTabId = next.id;
        }
        this.renderTabs();
        this.syncEditorWithActiveTab();
      },

      selectTab(id: string) {
        this.activeTabId = id;
        this.renderTabs();
        this.syncEditorWithActiveTab();
      },

      renderTabs() {
        const container = document.getElementById('code-tab-bar');
        if (!container) return;

        container.innerHTML = this.tabs.map((tab: EditorTab) => {
          const isActive = tab.id === this.activeTabId;
          const safeId = escapeHTML(tab.id);
          return `
            <div data-tab-id="${safeId}" onclick="window.MashCodeCtrl.selectTab(this.dataset.tabId || '')"
              class="px-3 py-1 rounded-t-lg flex items-center space-x-2 text-[11px] font-mono cursor-pointer border-t-2 transition ${
                isActive
                  ? 'bg-slate-900 text-sky-400 border-sky-500 font-semibold shadow-xs'
                  : 'bg-slate-950/60 text-slate-400 border-transparent hover:bg-slate-900/60 hover:text-slate-200'
              }">
              <span class="truncate max-w-[120px]">${escapeHTML(tab.name)}${tab.isDirty ? ' *' : ''}</span>
              <button data-tab-id="${safeId}" onclick="window.MashCodeCtrl.closeTab(this.dataset.tabId || '', event)" class="hover:text-rose-400 cursor-pointer p-0.5 rounded">×</button>
            </div>
          `;
        }).join('');
      },

      syncEditorWithActiveTab() {
        const tab = this.getActiveTab();
        const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
        const statusPath = document.getElementById('code-status-path');
        const statusDirty = document.getElementById('code-status-dirty');
        const statusLang = document.getElementById('code-status-lang');
        const runtimeBadge = document.getElementById('code-runtime-badge');
        const minifyBtn = document.getElementById('code-btn-minify');
        const tabSizeBtn = document.getElementById('code-btn-tabsize');
        const langSelect = document.getElementById('code-lang-select') as HTMLSelectElement | null;

        if (!tab || !textarea) return;

        const langDef = getLanguageDef(tab.language);
        textarea.value = tab.content;
        textarea.style.fontSize = `${this.fontSize}px`;
        const lineCol = document.getElementById('code-line-numbers');
        if (lineCol) lineCol.style.fontSize = `${this.fontSize}px`;

        if (statusPath) statusPath.innerText = tab.path || 'Untitled';
        if (statusDirty) statusDirty.classList.toggle('hidden', !tab.isDirty);
        if (statusLang) statusLang.innerText = langDef.name;
        if (runtimeBadge) runtimeBadge.innerText = langDef.runtimeBadge;
        if (minifyBtn) minifyBtn.classList.toggle('hidden', !langDef.canMinify);
        if (tabSizeBtn) tabSizeBtn.innerText = `Spaces: ${this.tabSize}`;
        if (langSelect) {
          langSelect.value = Array.from(langSelect.options).some((o) => o.value === langDef.id)
            ? langDef.id
            : 'text';
        }

        const snippetsPanel = document.getElementById('code-snippets-panel');
        if (snippetsPanel && !snippetsPanel.classList.contains('hidden')) {
          this.renderSnippetsPanel();
        }

        this.updateLineNumbers();
        this.updateDocStats();
        this.renderPreview();
        this.updateCursorPos();
      },

      setActiveLanguage(lang: string) {
        const tab = this.getActiveTab();
        if (!tab) return;
        const def = getLanguageDef(lang);
        tab.language = def.id;
        this.tabSize = def.indentWidth;
        if (!tab.path) {
          const ext = getPrimaryExtension(def.id);
          const base = tab.name.replace(/\.[^.]+$/, '') || 'script';
          tab.name = `${base}.${ext}`;
        }
        if (def.id === 'python') {
          warmupPythonRuntime();
        }
        this.renderTabs();
        this.syncEditorWithActiveTab();
      },

      getActiveTab(): EditorTab | undefined {
        return this.tabs.find((t: EditorTab) => t.id === this.activeTabId);
      },

      onTextChange() {
        const tab = this.getActiveTab();
        const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
        const statusDirty = document.getElementById('code-status-dirty');
        if (!tab || !textarea) return;

        tab.content = textarea.value;
        tab.isDirty = true;
        if (statusDirty) statusDirty.classList.remove('hidden');

        this.updateLineNumbers();
        this.updateDocStats();
        if (this.showPreview) {
          this.renderPreview();
        }
        this.renderTabs();
      },

      updateDocStats() {
        const tab = this.getActiveTab();
        const el = document.getElementById('code-doc-stats');
        if (!tab || !el) return;
        const s = computeCodeStats(tab.content);
        el.innerText = `${s.lines} ln · ${s.words} w · ${formatByteSize(s.bytes)}`;
      },

      updateLineNumbers() {
        const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
        const lineCol = document.getElementById('code-line-numbers');
        if (!textarea || !lineCol) return;

        const count = textarea.value.split('\n').length;
        let nums = '';
        for (let i = 1; i <= count; i++) {
          nums += `${i}\n`;
        }
        lineCol.textContent = nums;
      },

      syncScroll() {
        const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
        const lineCol = document.getElementById('code-line-numbers');
        if (textarea && lineCol) {
          lineCol.scrollTop = textarea.scrollTop;
        }
      },

      onKeyDown(e: KeyboardEvent) {
        const textarea = e.target as HTMLTextAreaElement;
        const tab = this.getActiveTab();
        const indentUnit = ' '.repeat(this.tabSize || 2);

        if (e.key === 'Tab') {
          e.preventDefault();
          const start = textarea.selectionStart;
          const end = textarea.selectionEnd;
          const val = textarea.value;

          if (start !== end || e.shiftKey) {
            const lineStart = val.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
            const lineEndIdx = val.indexOf('\n', end);
            const lineEnd = lineEndIdx === -1 ? val.length : lineEndIdx;
            const block = val.slice(lineStart, lineEnd);
            const lines = block.split('\n');
            const nextLines = lines.map((ln) => {
              if (e.shiftKey) {
                if (ln.startsWith(indentUnit)) return ln.slice(indentUnit.length);
                return ln.replace(/^\s{1,4}/, '');
              }
              return indentUnit + ln;
            });
            const replaced = nextLines.join('\n');
            textarea.value = val.slice(0, lineStart) + replaced + val.slice(lineEnd);
            textarea.selectionStart = lineStart;
            textarea.selectionEnd = lineStart + replaced.length;
          } else {
            textarea.value = val.substring(0, start) + indentUnit + val.substring(end);
            textarea.selectionStart = textarea.selectionEnd = start + indentUnit.length;
          }
          this.onTextChange();
          return;
        }

        if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const start = textarea.selectionStart;
          const end = textarea.selectionEnd;
          const val = textarea.value;
          const lineStart = val.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
          const currentLine = val.slice(lineStart, start);
          const indentMatch = currentLine.match(/^(\s*)/);
          const baseIndent = indentMatch ? indentMatch[1] : '';
          const trimmed = currentLine.trimEnd();
          const langId = tab ? tab.language : 'text';
          const shouldIndent =
            /[{[(]$/.test(trimmed) ||
            ((langId === 'python' || langId === 'yaml') && trimmed.endsWith(':'));
          const nextIndent = baseIndent + (shouldIndent ? indentUnit : '');
          const afterCursor = val[end];
          if (shouldIndent && ((trimmed.endsWith('{') && afterCursor === '}') || (trimmed.endsWith('[') && afterCursor === ']') || (trimmed.endsWith('(') && afterCursor === ')'))) {
            e.preventDefault();
            const insertion = `\n${nextIndent}\n${baseIndent}`;
            textarea.value = val.slice(0, start) + insertion + val.slice(end);
            textarea.selectionStart = textarea.selectionEnd = start + 1 + nextIndent.length;
            this.onTextChange();
            return;
          }
          if (nextIndent.length > 0) {
            e.preventDefault();
            textarea.value = val.slice(0, start) + '\n' + nextIndent + val.slice(end);
            textarea.selectionStart = textarea.selectionEnd = start + 1 + nextIndent.length;
            this.onTextChange();
            return;
          }
        }

        // Auto-close brackets & quotes
        const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
        if (!e.ctrlKey && !e.metaKey && !e.altKey && pairs[e.key]) {
          const start = textarea.selectionStart;
          const end = textarea.selectionEnd;
          const val = textarea.value;
          if (start !== end) {
            e.preventDefault();
            const selected = val.slice(start, end);
            textarea.value = val.slice(0, start) + e.key + selected + pairs[e.key] + val.slice(end);
            textarea.selectionStart = start + 1;
            textarea.selectionEnd = end + 1;
            this.onTextChange();
            return;
          }
        }

        if ((e.ctrlKey || e.metaKey) && e.key === '/') {
          e.preventDefault();
          this.toggleCommentSelection();
        } else if (e.shiftKey && e.altKey && (e.key === 'F' || e.key === 'f')) {
          e.preventDefault();
          this.formatActiveCode();
        } else if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'h')) {
          e.preventDefault();
          this.toggleFindBar(true);
        } else if ((e.ctrlKey || e.metaKey) && e.key === 's') {
          e.preventDefault();
          this.saveActiveTab();
        } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          this.runTest();
        } else if (e.key === 'F5') {
          e.preventDefault();
          this.runTest();
        }
      },

      toggleCommentSelection() {
        const tab = this.getActiveTab();
        const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
        if (!tab || !textarea) return;
        const res = toggleCommentLines(textarea.value, textarea.selectionStart, textarea.selectionEnd, tab.language);
        if (!res.supported) {
          notifications.add('No Comment Syntax', `${getLanguageDef(tab.language).shortName} does not support comment toggling.`, 'info');
          return;
        }
        textarea.value = res.code;
        textarea.selectionStart = res.start;
        textarea.selectionEnd = res.end;
        this.onTextChange();
      },

      formatActiveCode() {
        const tab = this.getActiveTab();
        const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
        if (!tab || !textarea) return;
        const res = formatCode(textarea.value, tab.language, this.tabSize);
        if (res.changed) {
          textarea.value = res.formatted;
          this.onTextChange();
        }
        notifications.add('Code Formatter', res.message, res.message.startsWith('Format failed') ? 'error' : 'success');
      },

      minifyActiveCode() {
        const tab = this.getActiveTab();
        const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
        if (!tab || !textarea) return;
        const res = minifyCode(textarea.value, tab.language);
        if (res.minified !== textarea.value) {
          textarea.value = res.minified;
          this.onTextChange();
        }
        notifications.add('Minify', res.message, res.message.startsWith('Minify failed') ? 'error' : 'info');
      },

      checkSyntaxOnly() {
        const tab = this.getActiveTab();
        if (!tab) return;
        this.openTestDrawer();
        this.clearTestLogs();
        this.switchDrawerTab('suite');
        const res = validateCodeSyntax(tab.content, tab.language);
        this.renderSyntaxReport(res, getLanguageDef(tab.language).cliHint);
        const statusEl = document.getElementById('code-test-status');
        if (statusEl) {
          statusEl.className = `px-2 py-0.5 rounded-full text-[10px] font-bold text-white ${res.valid ? 'bg-emerald-600' : 'bg-rose-600'}`;
          statusEl.innerText = res.valid ? 'SYNTAX OK' : 'SYNTAX ERROR';
        }
        this.addLog(res.valid ? 'success' : 'error', res.summary);
        res.issues.forEach((iss) => {
          this.addLog(iss.severity === 'error' ? 'error' : 'warn', `Line ${iss.line}:${iss.column} — ${iss.message}`);
        });
      },

      toggleWordWrap() {
        this.wordWrap = !this.wordWrap;
        const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
        const btn = document.getElementById('code-btn-wrap');
        if (textarea) {
          textarea.classList.toggle('whitespace-pre', !this.wordWrap);
          textarea.classList.toggle('whitespace-pre-wrap', this.wordWrap);
        }
        if (btn) {
          btn.classList.toggle('bg-sky-700', this.wordWrap);
          btn.classList.toggle('text-white', this.wordWrap);
        }
      },

      toggleTabSize() {
        this.tabSize = this.tabSize === 2 ? 4 : 2;
        const btn = document.getElementById('code-btn-tabsize');
        if (btn) btn.innerText = `Spaces: ${this.tabSize}`;
      },

      adjustFontSize(delta: number) {
        this.fontSize = Math.max(9, Math.min(20, this.fontSize + delta));
        const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
        const lineCol = document.getElementById('code-line-numbers');
        if (textarea) textarea.style.fontSize = `${this.fontSize}px`;
        if (lineCol) lineCol.style.fontSize = `${this.fontSize}px`;
      },

      downloadActiveFile() {
        const tab = this.getActiveTab();
        if (!tab) return;
        const blob = new Blob([tab.content], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = tab.name || `code.${getPrimaryExtension(tab.language)}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        notifications.add('Exported File', `Downloaded ${tab.name}`, 'success');
      },

      toggleFindBar(forceState?: boolean) {
        const bar = document.getElementById('code-find-bar');
        if (!bar) return;
        const show = forceState !== undefined ? forceState : bar.classList.contains('hidden');
        bar.classList.toggle('hidden', !show);
        if (show) {
          const inp = document.getElementById('code-find-input') as HTMLInputElement | null;
          inp?.focus();
          inp?.select();
        }
      },

      findNext() {
        const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
        const inp = document.getElementById('code-find-input') as HTMLInputElement | null;
        const countEl = document.getElementById('code-find-count');
        if (!textarea || !inp) return;
        const needle = inp.value;
        if (!needle) {
          if (countEl) countEl.innerText = '';
          return;
        }
        const haystack = textarea.value;
        const lowerHay = haystack.toLowerCase();
        const lowerNeedle = needle.toLowerCase();
        let total = 0;
        let idx = lowerHay.indexOf(lowerNeedle);
        while (idx !== -1) {
          total++;
          idx = lowerHay.indexOf(lowerNeedle, idx + Math.max(1, lowerNeedle.length));
        }
        const startPos = textarea.selectionEnd || 0;
        let nextIdx = lowerHay.indexOf(lowerNeedle, startPos);
        if (nextIdx === -1) nextIdx = lowerHay.indexOf(lowerNeedle, 0);
        if (nextIdx !== -1) {
          textarea.focus();
          textarea.setSelectionRange(nextIdx, nextIdx + needle.length);
          this.updateCursorPos();
          if (countEl) countEl.innerText = `${total} match${total === 1 ? '' : 'es'}`;
        } else {
          if (countEl) countEl.innerText = '0 matches';
        }
      },

      replaceOne() {
        const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
        const findInp = document.getElementById('code-find-input') as HTMLInputElement | null;
        const repInp = document.getElementById('code-replace-input') as HTMLInputElement | null;
        if (!textarea || !findInp || !repInp || !findInp.value) return;
        const selected = textarea.value.slice(textarea.selectionStart, textarea.selectionEnd);
        if (selected.toLowerCase() === findInp.value.toLowerCase()) {
          const s = textarea.selectionStart;
          textarea.value = textarea.value.slice(0, s) + repInp.value + textarea.value.slice(textarea.selectionEnd);
          textarea.setSelectionRange(s, s + repInp.value.length);
          this.onTextChange();
        }
        this.findNext();
      },

      replaceAll() {
        const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
        const findInp = document.getElementById('code-find-input') as HTMLInputElement | null;
        const repInp = document.getElementById('code-replace-input') as HTMLInputElement | null;
        const countEl = document.getElementById('code-find-count');
        if (!textarea || !findInp || !repInp || !findInp.value) return;
        const escaped = findInp.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(escaped, 'gi');
        const matches = textarea.value.match(re);
        if (!matches || matches.length === 0) {
          if (countEl) countEl.innerText = '0 replaced';
          return;
        }
        textarea.value = textarea.value.replace(re, repInp.value);
        this.onTextChange();
        if (countEl) countEl.innerText = `Replaced ${matches.length}`;
      },

      toggleSnippetsPanel() {
        const panel = document.getElementById('code-snippets-panel');
        if (!panel) return;
        const opening = panel.classList.contains('hidden');
        panel.classList.toggle('hidden', !opening);
        if (opening) this.renderSnippetsPanel();
      },

      renderSnippetsPanel() {
        const panel = document.getElementById('code-snippets-panel');
        const tab = this.getActiveTab();
        if (!panel || !tab) return;
        const def = getLanguageDef(tab.language);
        const cliEntries = [
          def.cliHint.compile ? ['Compile / Check', def.cliHint.compile] : null,
          def.cliHint.run ? ['Run', def.cliHint.run] : null,
          def.cliHint.test ? ['Test', def.cliHint.test] : null
        ].filter(Boolean) as Array<[string, string]>;

        panel.innerHTML = `
          <div class="flex items-center justify-between border-b border-slate-800 pb-1.5">
            <span class="font-bold text-white">${escapeHTML(def.name)} Reference</span>
            <button type="button" id="code-snippets-close" class="text-slate-400 hover:text-white cursor-pointer">×</button>
          </div>
          ${cliEntries.length > 0 ? `
            <div class="space-y-1">
              <div class="text-[9px] uppercase tracking-wider text-slate-500 font-semibold">Commands</div>
              ${cliEntries.map(([lbl, cmd]) => `
                <div class="bg-slate-900 border border-slate-800 rounded px-2 py-1">
                  <div class="text-[9px] text-slate-400">${escapeHTML(lbl)}</div>
                  <code class="text-[10px] text-emerald-300 font-mono break-all">${escapeHTML(cmd)}</code>
                </div>
              `).join('')}
            </div>
          ` : ''}
          <div class="space-y-1.5">
            <div class="text-[9px] uppercase tracking-wider text-slate-500 font-semibold">Insert Snippet</div>
            ${def.snippets.length > 0 ? def.snippets.map((sn, i) => `
              <button type="button" data-snip-idx="${i}" class="w-full text-left p-2 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 cursor-pointer transition">
                <div class="font-semibold text-sky-300">${escapeHTML(sn.label)}</div>
                <div class="text-[10px] text-slate-400">${escapeHTML(sn.description)}</div>
              </button>
            `).join('') : '<div class="text-slate-500 italic text-[10px]">No snippets for this format.</div>'}
          </div>
          <div class="pt-1 border-t border-slate-800 flex gap-1.5">
            <button type="button" id="code-insert-starter" class="flex-1 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-[10px] cursor-pointer">Starter</button>
            <button type="button" id="code-insert-test" class="flex-1 py-1 bg-amber-600/25 hover:bg-amber-600/40 text-amber-200 border border-amber-500/30 rounded text-[10px] cursor-pointer">Test Suite</button>
          </div>
        `;

        panel.querySelector('#code-snippets-close')?.addEventListener('click', () => panel.classList.add('hidden'));
        panel.querySelector('#code-insert-starter')?.addEventListener('click', () => {
          this.openTemplateForLanguage(def.id, 'starter');
          panel.classList.add('hidden');
        });
        panel.querySelector('#code-insert-test')?.addEventListener('click', () => {
          this.openTemplateForLanguage(def.id, 'test');
          panel.classList.add('hidden');
        });
        panel.querySelectorAll<HTMLButtonElement>('[data-snip-idx]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.dataset.snipIdx);
            const sn = def.snippets[idx];
            if (!sn) return;
            const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
            if (!textarea) return;
            const s = textarea.selectionStart;
            const e = textarea.selectionEnd;
            textarea.value = textarea.value.slice(0, s) + sn.code + textarea.value.slice(e);
            textarea.setSelectionRange(s + sn.code.length, s + sn.code.length);
            textarea.focus();
            this.onTextChange();
            panel.classList.add('hidden');
          });
        });
      },

      openTemplateModal() {
        const modal = document.getElementById('code-template-modal');
        const filter = document.getElementById('code-template-filter') as HTMLInputElement | null;
        if (!modal) return;
        modal.classList.remove('hidden');
        if (filter) {
          filter.value = '';
          filter.focus();
        }
        this.renderTemplateList('');
      },

      renderTemplateList(query: string) {
        const list = document.getElementById('code-template-list');
        if (!list) return;
        const q = (query || '').trim().toLowerCase();
        const matches = LANGUAGE_REGISTRY.filter((l) => {
          if (!q) return true;
          return (
            l.name.toLowerCase().includes(q) ||
            l.category.toLowerCase().includes(q) ||
            l.id.includes(q) ||
            l.extensions.some((ext) => ext.includes(q))
          );
        });

        list.innerHTML = matches
          .map(
            (l) => `
              <div class="p-2.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-xs font-semibold text-white truncate">${escapeHTML(l.name)} <span class="text-[10px] font-mono text-slate-500">.${escapeHTML(l.extensions[0] || 'txt')}</span></div>
                  <div class="text-[10px] text-slate-400 truncate">${escapeHTML(l.category)} · ${escapeHTML(l.runtimeBadge)}</div>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button type="button" data-tpl-lang="${escapeHTML(l.id)}" data-tpl-kind="starter"
                    class="px-2 py-1 bg-sky-600/25 hover:bg-sky-600/40 text-sky-200 border border-sky-500/30 rounded text-[10px] font-medium cursor-pointer">Starter</button>
                  <button type="button" data-tpl-lang="${escapeHTML(l.id)}" data-tpl-kind="test"
                    class="px-2 py-1 bg-amber-600/25 hover:bg-amber-600/40 text-amber-200 border border-amber-500/30 rounded text-[10px] font-medium cursor-pointer">Tests</button>
                </div>
              </div>
            `
          )
          .join('');

        list.querySelectorAll<HTMLButtonElement>('[data-tpl-lang]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const langId = btn.dataset.tplLang || 'text';
            const kind = btn.dataset.tplKind === 'test' ? 'test' : 'starter';
            this.openTemplateForLanguage(langId, kind);
            document.getElementById('code-template-modal')?.classList.add('hidden');
          });
        });
      },

      openTemplateForLanguage(langId: string, kind: 'starter' | 'test') {
        const def = getLanguageDef(langId);
        const ext = getPrimaryExtension(def.id);
        const prefix = kind === 'test' ? 'test_' : 'main_';
        const fileName = def.id === 'dockerfile' && kind === 'starter'
          ? 'Dockerfile'
          : `${prefix}${def.id}.${ext}`;
        const code = kind === 'test' ? def.testTemplate : def.starterTemplate;
        if (def.id === 'python') warmupPythonRuntime();
        this.tabSize = def.indentWidth;
        this.addTab(fileName, '', code, def.id);
        if (canPreviewLanguage(def.id) && (def.executionMode === 'mashscript' || def.executionMode === 'web-preview' || def.executionMode === 'data-preview')) {
          if (!this.showPreview) this.togglePreview();
        }
      },

      renderSyntaxReport(res: ReturnType<typeof validateCodeSyntax>, cliHint?: { run?: string; compile?: string; test?: string }) {
        const suiteView = document.getElementById('code-test-suite-view');
        if (!suiteView) return;
        const def = getLanguageDef(res.language);
        const cliRows = [
          cliHint?.compile ? ['Build / Lint', cliHint.compile] : null,
          cliHint?.run ? ['Run', cliHint.run] : null,
          cliHint?.test ? ['Test', cliHint.test] : null
        ].filter(Boolean) as Array<[string, string]>;

        suiteView.innerHTML = `
          <div class="p-3 rounded-xl border ${res.valid ? 'bg-emerald-950/30 border-emerald-500/35' : 'bg-rose-950/30 border-rose-500/35'} flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="text-xs font-bold text-white">${escapeHTML(def.name)} · ${res.valid ? 'Syntax Check Passed' : 'Syntax Issues Found'}</div>
              <div class="text-[11px] text-slate-300 font-mono">${escapeHTML(res.summary)}</div>
            </div>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-900 text-sky-300 border border-slate-700">${escapeHTML(def.runtimeBadge)}</span>
          </div>
          ${res.issues.length > 0 ? `
            <div class="space-y-1.5">
              ${res.issues.map((iss) => `
                <div class="p-2 rounded-lg border text-[11px] font-mono ${iss.severity === 'error' ? 'bg-rose-950/25 border-rose-500/35 text-rose-200' : 'bg-amber-950/25 border-amber-500/35 text-amber-200'}">
                  <strong>Line ${iss.line}:${iss.column}</strong> [${iss.severity.toUpperCase()}] ${escapeHTML(iss.message)}
                </div>
              `).join('')}
            </div>
          ` : `<div class="text-[11px] text-emerald-300 px-1">No unbalanced brackets, quotes, comments, or structural syntax errors detected.</div>`}
          ${cliRows.length > 0 ? `
            <div class="p-3 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1.5">
              <div class="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Local CLI Reference</div>
              <div class="text-[10px] text-slate-400">${def.executionMode === 'syntax-only' ? 'This language requires a local compiler or runtime and is syntax-checked in-browser rather than executed on the server.' : 'Run locally with:'}</div>
              ${cliRows.map(([k, v]) => `
                <div class="flex items-center gap-2 text-[11px] font-mono">
                  <span class="text-slate-500 w-20 shrink-0">${escapeHTML(k)}:</span>
                  <code class="text-emerald-300 break-all">${escapeHTML(v)}</code>
                </div>
              `).join('')}
            </div>
          ` : ''}
        `;
      },

      updateCursorPos() {
        const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
        const posEl = document.getElementById('code-cursor-pos');
        if (!textarea || !posEl) return;

        const val = textarea.value.substr(0, textarea.selectionStart);
        const lines = val.split('\n');
        const row = lines.length;
        const col = lines[lines.length - 1].length + 1;
        posEl.innerText = `Ln ${row}, Col ${col}`;
      },

      async saveActiveTab() {
        const tab = this.getActiveTab();
        if (!tab) return;

        if (!tab.path) {
          const name = await osPrompt({
            title: 'Save File',
            message: 'Enter file name (e.g. script.js, test.py, index.html):',
            defaultValue: tab.name,
            confirmText: 'Save'
          });
          if (!name || !name.trim()) return;
          const cleanName = name.trim().replace(/\//g, '_');
          tab.name = cleanName;
          tab.path = `Home/Desktop/${cleanName}`;
          tab.language = detectLanguage(cleanName);
        }

        appChangeTracker.runWithApp('codeeditor', () => {
          const existing = filesystem.getNode(tab.path);
          if (existing && existing.type === 'file') {
            filesystem.writeFile(tab.path, tab.content, existing.mime || 'text/plain');
          } else {
            filesystem.createFile(tab.path, tab.content);
          }
        });

        tab.isDirty = false;
        this.renderTabs();
        this.syncEditorWithActiveTab();
      },

      async newFile() {
        let draftName = '';
        while (true) {
          const input = await osPrompt({
            title: 'New File',
            message: 'Enter file name with extension (e.g. app.js, main.py, index.html, styles.css):',
            defaultValue: draftName,
            placeholder: 'e.g. script.js',
            confirmText: 'Create'
          });
          if (input === null) return;

          const cleanName = input.trim().replace(/[\\/]/g, '_');
          if (!cleanName) {
            notifications.add('File Name Required', 'Please enter a file name with an extension.', 'warning');
            continue;
          }

          const dotIdx = cleanName.lastIndexOf('.');
          const hasExtension = dotIdx > 0 && dotIdx < cleanName.length - 1;
          if (!hasExtension) {
            draftName = cleanName;
            notifications.add('Extension Required', 'Include a file extension such as .js, .py, .html, .ts, or .txt.', 'warning');
            continue;
          }

          const lang = detectLanguage(cleanName);
          if (lang === 'python') {
            warmupPythonRuntime();
          }

          this.addTab(cleanName, '', '', lang);
          setTimeout(() => {
            const editor = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
            editor?.focus();
          }, 20);
          return;
        }
      },

      newPythonFile() {
        warmupPythonRuntime();
        this.addTab(
          `script_${this.tabs.length + 1}.py`,
          '',
          '# Python 3.12 script\nprint("Hello from MashOS Python!")\n',
          'python'
        );
      },

      newMashScriptFile() {
        const tpl = MASHSCRIPT_TEMPLATES.hello;
        this.addTab(`app_${this.tabs.length + 1}.msh`, '', tpl.code, 'mashscript');
        if (!this.showPreview) {
          this.togglePreview();
        } else {
          this.renderPreview();
        }
      },

      setMashPreviewMode(mode: 'preview' | 'compiled' | 'ast' | 'profiler') {
        this.mashPreviewMode = mode;
        if (!this.showPreview) {
          this.togglePreview();
        } else {
          this.renderPreview();
        }
      },

      openMashScriptLearn() {
        (window as any).MashCore?.apps?.open('mashscriptlearn');
      },

      openFileDialog() {
        const modal = document.getElementById('code-open-modal');
        const list = document.getElementById('code-modal-file-list');
        if (!modal || !list) return;

        const files: Array<{ path: string; name: string }> = [];
        const scan = (node: any, currentPath: string) => {
          if (node.type === 'dir') {
            for (const [name, child] of Object.entries(node.children || {})) {
              const full = `${currentPath}/${name}`;
              if ((child as any).type === 'file') {
                files.push({ path: full, name });
              } else {
                scan(child, full);
              }
            }
          }
        };
        const root = filesystem.getNode('Home');
        if (root) scan(root, 'Home');

        list.innerHTML = files.map(f => `
          <div data-path="${escapeHTML(f.path)}" data-name="${escapeHTML(f.name)}"
            onclick="window.MashCodeCtrl.loadFile(this.dataset.path, this.dataset.name)"
            class="p-2.5 hover:bg-slate-800 rounded-lg flex items-center justify-between cursor-pointer transition">
            <div class="flex items-center space-x-2">
              <i data-lucide="file-code" class="w-4 h-4 text-sky-400"></i>
              <span class="text-white text-xs">${escapeHTML(f.name)}</span>
            </div>
            <span class="text-[10px] text-slate-500 font-mono">${escapeHTML(f.path)}</span>
          </div>
        `).join('');

        modal.classList.remove('hidden');
        refreshIcons(modal);
      },

      async loadFile(path: string, name: string) {
        const node = filesystem.getNode(path);
        if (node && node.type === 'file') {
          const content = await filesystem.ensureFileContent(path);
          this.addTab(name, path, content || '');
          document.getElementById('code-open-modal')?.classList.add('hidden');
        }
      },

      // --- LIVE CODE TEST RUNNER ENGINE ---
      openTestDrawer() {
        this.showTestDrawer = true;
        const drawer = document.getElementById('code-test-drawer');
        const btn = document.getElementById('code-btn-test-drawer');
        if (drawer) drawer.classList.remove('hidden');
        if (btn) {
          btn.classList.add('bg-emerald-700', 'text-white');
        }
      },

      toggleTestDrawer() {
        this.showTestDrawer = !this.showTestDrawer;
        const drawer = document.getElementById('code-test-drawer');
        const btn = document.getElementById('code-btn-test-drawer');
        if (drawer) drawer.classList.toggle('hidden', !this.showTestDrawer);
        if (btn) {
          btn.classList.toggle('bg-emerald-700', this.showTestDrawer);
          btn.classList.toggle('text-white', this.showTestDrawer);
        }
      },

      clearTestLogs() {
        this.testLogs = [];
        const logsEl = document.getElementById('code-test-logs');
        if (logsEl) logsEl.innerHTML = '<div class="text-slate-500 italic">Logs cleared. Ready to run test.</div>';
        const suiteEl = document.getElementById('code-test-suite-view');
        if (suiteEl) suiteEl.innerHTML = '<div class="text-slate-500 italic text-[11px] py-4 text-center">Test results cleared. Click "Run & Test" to execute.</div>';
      },

      switchDrawerTab(tab: 'suite' | 'logs') {
        const suiteView = document.getElementById('code-test-suite-view');
        const logsView = document.getElementById('code-test-logs');
        const suiteBtn = document.getElementById('code-tab-btn-suite');
        const logsBtn = document.getElementById('code-tab-btn-logs');

        const setActive = (btn: HTMLElement | null, active: boolean) => {
          if (!btn) return;
          if (active) {
            btn.className = 'px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 cursor-pointer whitespace-nowrap shrink-0';
          } else {
            btn.className = 'px-2 py-0.5 rounded text-[10px] font-medium text-slate-400 hover:text-white cursor-pointer whitespace-nowrap shrink-0';
          }
        };

        suiteView?.classList.toggle('hidden', tab !== 'suite');
        logsView?.classList.toggle('hidden', tab !== 'logs');

        setActive(suiteBtn, tab === 'suite');
        setActive(logsBtn, tab === 'logs');
      },

      insertPythonTestSuite() {
        const tab = this.getActiveTab();
        const testTemplate = `# ==============================================================
# Python Unit Test Suite (pytest & unittest)
# ==============================================================
import unittest

def calculate(x, y, op="+"):
    if op == "+": return x + y
    if op == "-": return x - y
    if op == "*": return x * y
    if op == "/": return x / y if y != 0 else None
    return None

# 1. Standalone pytest-style test functions:
def test_addition():
    assert calculate(10, 5, "+") == 15
    assert calculate(-2, 2, "+") == 0

def test_multiplication():
    assert calculate(4, 5, "*") == 20

def test_division_by_zero():
    assert calculate(10, 0, "/") is None

# 2. Standard unittest.TestCase test suite:
class MathTestSuite(unittest.TestCase):
    def test_subtraction(self):
        self.assertEqual(calculate(20, 8, "-"), 12)

    def test_types(self):
        self.assertIsInstance(calculate(3, 4, "+"), int)

if __name__ == '__main__':
    unittest.main()
`;
        if (tab && (tab.language === 'python' || tab.name.endsWith('.py'))) {
          const textarea = document.getElementById('code-editor-textarea') as HTMLTextAreaElement | null;
          if (textarea) {
            textarea.value = (textarea.value.trim() ? textarea.value.trim() + '\n\n' : '') + testTemplate;
            this.onTextChange();
          }
        } else {
          this.addTab('test_math.py', 'Home/Desktop/test_math.py', testTemplate.trim(), 'python');
        }
      },

      addLog(type: TestLog['type'], text: string) {
        const time = new Date().toLocaleTimeString();
        this.testLogs.push({ type, text, time });
        this.renderLogs();
      },

      renderLogs() {
        const logsEl = document.getElementById('code-test-logs');
        if (!logsEl) return;

        logsEl.innerHTML = this.testLogs.map((l: TestLog) => {
          let color = 'text-slate-300';
          let prefix = 'LOG';
          if (l.type === 'error') {
            color = 'text-rose-400 font-bold bg-rose-950/40 px-1 py-0.5 rounded';
            prefix = 'ERR';
          } else if (l.type === 'success') {
            color = 'text-emerald-400 font-semibold';
            prefix = 'PASS';
          } else if (l.type === 'warn') {
            color = 'text-amber-400';
            prefix = 'WARN';
          } else if (l.type === 'result') {
            color = 'text-sky-300 font-semibold';
            prefix = 'RETURN';
          }

          return `
            <div class="flex items-start space-x-2 leading-relaxed">
              <span class="text-[10px] text-slate-500 font-mono select-none">${l.time}</span>
              <span class="text-[9px] px-1 rounded uppercase font-bold select-none ${
                l.type === 'error' ? 'bg-rose-900 text-rose-200' : l.type === 'success' ? 'bg-emerald-900 text-emerald-200' : 'bg-slate-800 text-slate-400'
              }">${prefix}</span>
              <span class="${color} break-all whitespace-pre-wrap">${escapeHTML(l.text)}</span>
            </div>
          `;
        }).join('');

        logsEl.scrollTop = logsEl.scrollHeight;
      },

      runTest() {
        const tab = this.getActiveTab();
        if (!tab) return;

        this.openTestDrawer();
        this.clearTestLogs();

        const statusEl = document.getElementById('code-test-status');
        const timeEl = document.getElementById('code-test-time');
        const htmlPane = document.getElementById('code-test-html-pane');
        const iframe = document.getElementById('code-test-iframe') as HTMLIFrameElement | null;

        if (statusEl) {
          statusEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-600 text-white animate-pulse';
          statusEl.innerText = 'TESTING...';
        }

        const startTime = performance.now();
        const code = tab.content;
        const lang = tab.language.toLowerCase();

        this.addLog('info', `Starting execution test for "${tab.name}" [${lang.toUpperCase()}]`);

        // 0. MASHSCRIPT (.msh) INTERPRETER & LIVE WINDOW RUNNER
        if (lang === 'mashscript' || tab.name.toLowerCase().endsWith('.msh')) {
          if (htmlPane) htmlPane.classList.add('hidden');
          this.switchDrawerTab('suite');
          const parsed = parseMashScript(code);
          const dur = Math.round(performance.now() - startTime);
          if (timeEl) timeEl.innerText = `${dur}ms`;

          const errors = parsed.diagnostics.filter((d) => d.level === 'error');
          const warnings = parsed.diagnostics.filter((d) => d.level === 'warning');

          if (statusEl) {
            statusEl.className = `px-2 py-0.5 rounded-full text-[10px] font-bold text-white ${errors.length > 0 ? 'bg-rose-600' : warnings.length > 0 ? 'bg-amber-600' : 'bg-emerald-600'}`;
            statusEl.innerText = errors.length > 0 ? `${errors.length} ERROR${errors.length === 1 ? '' : 'S'}` : 'LAUNCHED';
          }

          const suiteView = document.getElementById('code-test-suite-view');
          if (suiteView) {
            suiteView.innerHTML = `
              <div class="p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                errors.length > 0 ? 'bg-rose-950/30 border-rose-500/35' : 'bg-emerald-950/30 border-emerald-500/35'
              }">
                <div>
                  <div class="text-xs font-semibold text-white">${escapeHTML(parsed.title)}</div>
                  <div class="text-[11px] text-slate-300 font-mono tabular-nums">${parsed.commandCount} commands · ${parsed.width}×${parsed.height} · ${errors.length} errors · ${warnings.length} warnings</div>
                </div>
                <div class="flex items-center gap-2">
                  <button type="button" onclick="window.MashCodeCtrl.setMashPreviewMode('profiler')" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-amber-300 cursor-pointer">Profiler</button>
                  <button type="button" onclick="window.MashCodeCtrl.setMashPreviewMode('compiled')" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-sky-300 cursor-pointer">View Compiled</button>
                  <button type="button" onclick="window.MashCodeCtrl.openMashScriptLearn()" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer">Learn MashScript</button>
                  <button type="button" onclick="window.MashCodeCtrl.launchActiveMashScript()" class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white cursor-pointer">Open Window</button>
                </div>
              </div>
              ${parsed.diagnostics.length > 0 ? `
                <div class="space-y-1.5">
                  ${parsed.diagnostics.map((d) => `
                    <div class="p-2.5 rounded-lg border text-[11px] ${
                      d.level === 'error' ? 'bg-rose-950/20 border-rose-500/30 text-rose-200' : 'bg-amber-950/20 border-amber-500/30 text-amber-200'
                    }">
                      <div class="font-semibold">Line ${d.line}: ${escapeHTML(d.message)}</div>
                      ${d.hint ? `<div class="text-[10px] opacity-80 mt-0.5">${escapeHTML(d.hint)}</div>` : ''}
                    </div>
                  `).join('')}
                </div>
              ` : `<div class="text-[11px] text-emerald-300 px-1">All commands parsed cleanly. Your MashScript window is open.</div>`}
            `;
          }

          parsed.diagnostics.forEach((d) => {
            this.addLog(d.level === 'error' ? 'error' : 'warn', `Line ${d.line}: ${d.message}`);
          });

          if (errors.length === 0) {
            this.launchActiveMashScript();
            if (this.showPreview) this.renderPreview();
          }
          return;
        }

        // 1. HTML / SVG / XML / CSS LIVE PREVIEW + VALIDATION
        if (['html', 'svg', 'xml', 'css'].includes(lang)) {
          const check = validateCodeSyntax(code, lang);
          if (htmlPane) htmlPane.classList.remove('hidden');
          if (iframe) {
            iframe.srcdoc = buildSandboxedPreviewDoc(code, lang);
          }
          const dur = Math.round(performance.now() - startTime);
          if (timeEl) timeEl.innerText = `${dur}ms`;
          if (statusEl) {
            statusEl.className = `px-2 py-0.5 rounded-full text-[10px] font-bold text-white ${check.valid ? 'bg-emerald-600' : 'bg-rose-600'}`;
            statusEl.innerText = check.valid ? `${lang.toUpperCase()} RENDERED` : 'SYNTAX ERROR';
          }
          this.switchDrawerTab('suite');
          this.renderSyntaxReport(check, getLanguageDef(lang).cliHint);
          this.addLog(check.valid ? 'success' : 'error', check.summary);
          check.issues.forEach((iss) => this.addLog(iss.severity === 'error' ? 'error' : 'warn', `Line ${iss.line}:${iss.column} — ${iss.message}`));
          return;
        } else {
          if (htmlPane) htmlPane.classList.add('hidden');
        }

        // 2. JSON / CSV / YAML / TOML / INI / MARKDOWN / TEXT
        if (['json', 'csv', 'yaml', 'toml', 'ini', 'markdown', 'text'].includes(lang)) {
          const check = validateCodeSyntax(code, lang);
          const dur = Math.round(performance.now() - startTime);
          if (timeEl) timeEl.innerText = `${dur}ms`;
          if (statusEl) {
            statusEl.className = `px-2 py-0.5 rounded-full text-[10px] font-bold text-white ${check.valid ? 'bg-emerald-600' : 'bg-rose-600'}`;
            statusEl.innerText = check.valid ? `${lang.toUpperCase()} VALID` : 'SYNTAX ERROR';
          }
          this.switchDrawerTab('suite');
          this.renderSyntaxReport(check, getLanguageDef(lang).cliHint);
          if (['json', 'csv', 'yaml', 'toml', 'ini', 'markdown'].includes(lang) && htmlPane && iframe) {
            htmlPane.classList.remove('hidden');
            iframe.srcdoc = buildSandboxedPreviewDoc(code, lang);
          }
          this.addLog(check.valid ? 'success' : 'error', check.summary);
          check.issues.forEach((iss) => this.addLog(iss.severity === 'error' ? 'error' : 'warn', `Line ${iss.line}:${iss.column} — ${iss.message}`));
          return;
        }

        // 3. PYTHON TEST SUITE RUNNER
        if (lang === 'python' || tab.name.endsWith('.py')) {
          this.runPythonTest(code, startTime);
          return;
        }

        // 4. SQL — REAL IN-MEMORY ENGINE EXECUTION + RESULT TABLE PREVIEW
        if (lang === 'sql' || tab.name.endsWith('.sql')) {
          const exec = executeLocalSql(code);
          const dur = Math.round(performance.now() - startTime);
          if (timeEl) timeEl.innerText = `${dur}ms`;
          if (statusEl) {
            statusEl.className = `px-2 py-0.5 rounded-full text-[10px] font-bold text-white ${exec.errorCount === 0 ? 'bg-emerald-600' : 'bg-rose-600'}`;
            statusEl.innerText = exec.errorCount === 0 ? 'SQL EXECUTED' : `${exec.errorCount} SQL ERROR`;
          }
          if (htmlPane && iframe) {
            htmlPane.classList.remove('hidden');
            iframe.srcdoc = buildSandboxedPreviewDoc(code, 'sql');
          }
          this.switchDrawerTab('suite');
          const suiteView = document.getElementById('code-test-suite-view');
          if (suiteView) {
            suiteView.innerHTML = exec.results
              .map(
                (r) => `
                <div class="p-2.5 rounded-lg border text-[11px] font-mono ${r.error ? 'bg-rose-950/25 border-rose-500/35 text-rose-200' : 'bg-slate-900/70 border-slate-800 text-slate-200'}">
                  <div class="flex items-center gap-2 mb-0.5">
                    <span class="px-1.5 py-0.5 rounded text-[9px] font-bold ${r.error ? 'bg-rose-900 text-rose-200' : r.kind === 'QUERY' ? 'bg-sky-900 text-sky-200' : 'bg-emerald-900 text-emerald-200'}">${escapeHTML(r.kind)}</span>
                    <span class="text-slate-400 truncate">${escapeHTML(r.statement)}</span>
                  </div>
                  <div class="${r.error ? 'text-rose-300' : 'text-emerald-300'}">${escapeHTML(r.message)}</div>
                </div>`
              )
              .join('') || '<div class="text-slate-500 italic text-[11px]">No SQL statements found.</div>';
          }
          exec.results.forEach((r) => {
            this.addLog(r.error ? 'error' : r.kind === 'QUERY' ? 'result' : 'success', `[${r.kind}] ${r.message}`);
          });
          return;
        }

        // 5. TYPESCRIPT / JSX / TSX — REAL BABEL SANDBOXED IFRAME RUNNER
        if (['typescript', 'jsx', 'tsx'].includes(lang)) {
          const check = validateCodeSyntax(code, lang);
          if (htmlPane && iframe) {
            htmlPane.classList.remove('hidden');
            iframe.srcdoc = buildSandboxedPreviewDoc(code, lang);
          }
          const dur = Math.round(performance.now() - startTime);
          if (timeEl) timeEl.innerText = `${dur}ms`;
          if (statusEl) {
            statusEl.className = `px-2 py-0.5 rounded-full text-[10px] font-bold text-white ${check.valid ? 'bg-emerald-600' : 'bg-amber-600'}`;
            statusEl.innerText = check.valid ? `${lang.toUpperCase()} RUNNING` : 'CHECK WARNINGS';
          }
          this.switchDrawerTab('suite');
          this.renderSyntaxReport(check, getLanguageDef(lang).cliHint);
          this.addLog(check.valid ? 'success' : 'warn', `${lang.toUpperCase()} launched in Babel opaque-origin sandbox.`);
          return;
        }

        // 6. ALL OTHER PROGRAMMING LANGUAGES (C, C++, Rust, Go, Java, Kotlin, Scala, C#,
        //    Ruby, PHP, Swift, Dart, Lua, R, Perl, Haskell, Elixir, Zig, ASM, GraphQL,
        //    SCSS, Shell, PowerShell, Dockerfile) — REAL SYNTAX CHECK + CLI HINTS
        const langDef = getLanguageDef(lang);
        if (langDef.executionMode === 'syntax-only') {
          const check = validateCodeSyntax(code, langDef.id);
          const dur = Math.round(performance.now() - startTime);
          if (timeEl) timeEl.innerText = `${dur}ms`;
          if (statusEl) {
            statusEl.className = `px-2 py-0.5 rounded-full text-[10px] font-bold text-white ${check.valid ? 'bg-emerald-600' : 'bg-rose-600'}`;
            statusEl.innerText = check.valid ? 'SYNTAX OK' : 'SYNTAX ERROR';
          }
          this.switchDrawerTab('suite');
          this.renderSyntaxReport(check, langDef.cliHint);
          this.addLog(check.valid ? 'success' : 'error', check.summary);
          if (langDef.cliHint.compile) this.addLog('info', `Compile: ${langDef.cliHint.compile}`);
          if (langDef.cliHint.run) this.addLog('info', `Run: ${langDef.cliHint.run}`);
          if (langDef.cliHint.test) this.addLog('info', `Test: ${langDef.cliHint.test}`);
          check.issues.forEach((iss) => this.addLog(iss.severity === 'error' ? 'error' : 'warn', `Line ${iss.line}:${iss.column} — ${iss.message}`));
          return;
        }

        // 7. JAVASCRIPT OPAQUE-ORIGIN SANDBOXED IFRAME RUNNER
        const executableCode = code;

        if (this._activeSandboxCleanup) {
          this._activeSandboxCleanup();
          this._activeSandboxCleanup = null;
        }
        if (this._activeWorkerTimer) {
          clearTimeout(this._activeWorkerTimer);
          this._activeWorkerTimer = null;
        }

        const runToken = (typeof crypto !== 'undefined' && crypto.randomUUID)
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

        const sandboxIframe = document.createElement('iframe');
        sandboxIframe.setAttribute('sandbox', 'allow-scripts');
        sandboxIframe.style.display = 'none';
        sandboxIframe.setAttribute('aria-hidden', 'true');

        let settled = false;
        const cleanupSandbox = () => {
          if (this._activeWorkerTimer) {
            clearTimeout(this._activeWorkerTimer);
            this._activeWorkerTimer = null;
          }
          window.removeEventListener('message', onMessage);
          try { sandboxIframe.remove(); } catch { /* ignore */ }
          if (this._activeSandboxCleanup === cleanupSandbox) {
            this._activeSandboxCleanup = null;
          }
        };
        this._activeSandboxCleanup = cleanupSandbox;

        const onMessage = (ev: MessageEvent) => {
          if (ev.source !== sandboxIframe.contentWindow) return;
          const msg = ev.data;
          if (!msg || msg.source !== 'mashos-code-sandbox' || msg.runToken !== runToken) return;

          if (msg.kind === 'log') {
            this.addLog(msg.level || 'log', msg.text || '');
            return;
          }
          if (settled) return;
          settled = true;
          cleanupSandbox();

          const dur = Math.round(performance.now() - startTime);
          if (timeEl) timeEl.innerText = `${dur}ms`;

          if (msg.kind === 'done') {
            if (msg.hasResult) {
              this.addLog('result', msg.resultText);
            }
            if (statusEl) {
              statusEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white';
              statusEl.innerText = 'PASS';
            }
            this.addLog('success', `Test execution completed in opaque-origin sandbox (${dur}ms).`);
          } else if (msg.kind === 'error') {
            if (statusEl) {
              statusEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white';
              statusEl.innerText = 'FAIL';
            }
            this.addLog('error', `${msg.name}: ${msg.message}`);
            if (msg.stack) this.addLog('error', msg.stack);
            notifications.add("Test Error", `${msg.message}`, 'error');
          }
        };

        window.addEventListener('message', onMessage);

        this._activeWorkerTimer = setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanupSandbox();
          const dur = Math.round(performance.now() - startTime);
          if (timeEl) timeEl.innerText = `${dur}ms`;
          if (statusEl) {
            statusEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white';
            statusEl.innerText = 'TIMEOUT';
          }
          this.addLog('error', 'Execution timed out after 3000ms (sandbox terminated).');
          notifications.add("Code Studio", "Script timed out (3s limit)", 'warning');
        }, 3000);

        const safeScriptBody = executableCode.replace(/<\/script/gi, '<\\/script');
        sandboxIframe.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><script>
(function(){
  var TOKEN = ${JSON.stringify(runToken)};
  window.__mashSerialize = function(args) {
    return args.map(function(a) {
      if (typeof a === 'object' && a !== null) {
        try { return JSON.stringify(a, null, 2); } catch (e) { return String(a); }
      }
      return String(a);
    }).join(' ');
  };
  window.__mashConsole = {
    log: function() { parent.postMessage({ source: 'mashos-code-sandbox', runToken: TOKEN, kind: 'log', level: 'log', text: window.__mashSerialize(Array.prototype.slice.call(arguments)) }, '*'); },
    info: function() { parent.postMessage({ source: 'mashos-code-sandbox', runToken: TOKEN, kind: 'log', level: 'info', text: window.__mashSerialize(Array.prototype.slice.call(arguments)) }, '*'); },
    warn: function() { parent.postMessage({ source: 'mashos-code-sandbox', runToken: TOKEN, kind: 'log', level: 'warn', text: window.__mashSerialize(Array.prototype.slice.call(arguments)) }, '*'); },
    error: function() { parent.postMessage({ source: 'mashos-code-sandbox', runToken: TOKEN, kind: 'log', level: 'error', text: window.__mashSerialize(Array.prototype.slice.call(arguments)) }, '*'); }
  };
  window.addEventListener('error', function(ev) {
    parent.postMessage({
      source: 'mashos-code-sandbox',
      runToken: TOKEN,
      kind: 'error',
      name: (ev.error && ev.error.name) || 'SyntaxError',
      message: ev.message || 'Script error',
      stack: (ev.error && ev.error.stack) ? String(ev.error.stack).split('\\n').slice(0, 3).join('\\n') : ''
    }, '*');
  });
})();
</script></head><body><script>
(function(){
  var TOKEN = ${JSON.stringify(runToken)};
  try {
    var result = (function(console) {
      "use strict";
      ${safeScriptBody}
    })(window.__mashConsole);
    parent.postMessage({
      source: 'mashos-code-sandbox',
      runToken: TOKEN,
      kind: 'done',
      hasResult: result !== undefined,
      resultText: result !== undefined ? window.__mashSerialize([result]) : ''
    }, '*');
  } catch (err) {
    parent.postMessage({
      source: 'mashos-code-sandbox',
      runToken: TOKEN,
      kind: 'error',
      name: (err && err.name) || 'Error',
      message: (err && err.message) || String(err),
      stack: (err && err.stack) ? String(err.stack).split('\\n').slice(0, 3).join('\\n') : ''
    }, '*');
  }
})();
</script></body></html>`;

        document.body.appendChild(sandboxIframe);
      },

      async runPythonTest(code: string, startTime: number) {
        const statusEl = document.getElementById('code-test-status');
        const timeEl = document.getElementById('code-test-time');
        const suiteView = document.getElementById('code-test-suite-view');

        this.switchDrawerTab('suite');

        const isTestSuite = /(?:^|\n)\s*def\s+test_[a-zA-Z0-9_]*\s*\(|unittest\.TestCase/m.test(code);

        if (statusEl) {
          statusEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-600 text-white animate-pulse';
          statusEl.innerText = isTestSuite ? 'TESTING...' : 'RUNNING...';
        }
        if (suiteView) {
          suiteView.innerHTML = `
            <div class="p-3.5 rounded-2xl border bg-slate-900/80 border-slate-700 flex items-center space-x-3">
              <div class="w-4 h-4 rounded-full border-2 border-amber-400 border-t-transparent animate-spin shrink-0"></div>
              <div>
                <div class="font-bold text-xs text-white" id="py-runner-stage-title">${isTestSuite ? 'Preparing Python Test Suite...' : 'Preparing Python Script...'}</div>
                <div class="text-[10px] text-slate-400 font-mono mt-0.5" id="py-runner-stage-sub">Loading Python 3.12 WebAssembly sandbox (cached after first run)</div>
              </div>
            </div>
          `;
        }

        const onRuntimeReady = () => {
          const title = document.getElementById('py-runner-stage-title');
          const sub = document.getElementById('py-runner-stage-sub');
          if (title) title.textContent = isTestSuite ? 'Running Python Tests...' : 'Executing Python Script...';
          if (sub) sub.textContent = 'Running code inside isolated WebAssembly worker';
        };

        const promptInlineTerminal = (promptText: string, partialStdout: string): Promise<string | null> => {
          if (!suiteView) return Promise.resolve(null);
          return new Promise((resolve) => {
            if (statusEl) {
              statusEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-600 text-white';
              statusEl.innerText = 'AWAITING INPUT';
            }

            suiteView.innerHTML = '';
            const term = document.createElement('div');
            term.className = 'p-3.5 rounded-2xl bg-black/85 border border-slate-700 font-mono text-[12px] leading-relaxed text-emerald-200 min-h-[160px] flex flex-col justify-between cursor-text';

            const screen = document.createElement('div');
            screen.className = 'whitespace-pre-wrap break-words';

            const historyText = partialStdout && promptText && partialStdout.endsWith(promptText)
              ? partialStdout.slice(0, partialStdout.length - promptText.length)
              : partialStdout;
            if (historyText) {
              const histSpan = document.createElement('span');
              histSpan.textContent = historyText;
              screen.appendChild(histSpan);
            }

            const form = document.createElement('form');
            form.className = 'inline-flex flex-wrap items-baseline gap-0 w-full';

            const promptSpan = document.createElement('span');
            promptSpan.className = 'text-sky-300 whitespace-pre-wrap';
            promptSpan.textContent = promptText || '>>> ';

            const input = document.createElement('input');
            input.type = 'text';
            input.autocomplete = 'off';
            input.spellcheck = false;
            input.placeholder = 'type here & press Enter';
            input.className = 'flex-1 min-w-[140px] bg-transparent border-0 outline-none text-white caret-emerald-400 font-mono text-[12px] placeholder:text-slate-600 p-0';

            form.appendChild(promptSpan);
            form.appendChild(input);
            screen.appendChild(form);
            term.appendChild(screen);

            const hint = document.createElement('div');
            hint.className = 'mt-4 pt-2 border-t border-slate-800/90 flex items-center justify-between gap-2 text-[10px] font-sans text-slate-400';
            const hintText = document.createElement('span');
            hintText.textContent = 'Press Enter to send · Ctrl+D to send EOF';
            const eofBtn = document.createElement('button');
            eofBtn.type = 'button';
            eofBtn.className = 'px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[10px] font-medium cursor-pointer transition whitespace-nowrap';
            eofBtn.textContent = 'Send EOF (Ctrl+D)';
            hint.appendChild(hintText);
            hint.appendChild(eofBtn);
            term.appendChild(hint);

            suiteView.appendChild(term);

            let settled = false;
            const finish = (val: string | null) => {
              if (settled) return;
              settled = true;
              if (statusEl) {
                statusEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-600 text-white animate-pulse';
                statusEl.innerText = isTestSuite ? 'TESTING...' : 'RUNNING...';
              }
              resolve(val);
            };

            term.addEventListener('click', (ev) => {
              if (ev.target !== eofBtn) {
                try { input.focus(); } catch { /* ignore */ }
              }
            });
            input.addEventListener('keydown', (ev) => {
              if (ev.ctrlKey && ev.key.toLowerCase() === 'd') {
                ev.preventDefault();
                finish(null);
              }
            });
            form.addEventListener('submit', (ev) => {
              ev.preventDefault();
              finish(input.value);
            });
            eofBtn.addEventListener('click', () => finish(null));

            setTimeout(() => {
              try { input.focus(); } catch { /* ignore */ }
            }, 0);
          });
        };

        try {
          if (!isTestSuite) {
            const execRes = await runPythonScript(code, 35000, '', onRuntimeReady, {
              onInput: promptInlineTerminal
            });
            const dur = Math.round(performance.now() - startTime);
            if (timeEl) timeEl.innerText = `${dur}ms`;

            if (execRes.timedOut) {
              const errMsg = execRes.stderr || 'Python execution timed out and the worker was terminated.';
              if (statusEl) {
                statusEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white';
                statusEl.innerText = 'TIMEOUT';
              }
              if (suiteView) {
                suiteView.innerHTML = `
                  <div class="p-3.5 rounded-2xl border bg-rose-950/40 border-rose-500/40">
                    <div class="font-bold text-xs text-white">Python Execution Timed Out</div>
                    <div class="text-[10px] text-rose-300 font-mono mt-1 whitespace-pre-wrap">${escapeHTML(errMsg)}</div>
                  </div>
                `;
              }
              this.addLog('error', errMsg);
              notifications.add("Python Timeout", errMsg, 'error');
              return;
            }

            const capturedOut = (execRes.stdout || '').trimEnd();
            const capturedErr = (execRes.stderr || '').trimEnd();

            if (capturedOut) {
              for (const line of capturedOut.split('\n')) {
                this.addLog('log', line);
              }
            }
            if (capturedErr) {
              for (const line of capturedErr.split('\n')) {
                this.addLog(execRes.success ? 'warn' : 'error', line);
              }
            }

            if (statusEl) {
              statusEl.className = `px-2 py-0.5 rounded-full text-[10px] font-bold text-white ${execRes.success ? 'bg-emerald-600' : 'bg-rose-600'}`;
              statusEl.innerText = execRes.success ? 'EXIT 0' : `EXIT ${execRes.exitCode ?? 1}`;
            }

            if (suiteView) {
              suiteView.innerHTML = `
                <div class="p-3.5 rounded-2xl border flex items-center justify-between shadow-sm ${
                  execRes.success ? 'bg-emerald-950/40 border-emerald-500/40' : 'bg-rose-950/40 border-rose-500/40'
                }">
                  <div class="flex items-center space-x-3">
                    <div class="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-lg ${
                      execRes.success ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                    }">
                      ${execRes.success ? '✓' : '✗'}
                    </div>
                    <div>
                      <div class="font-bold text-xs text-white flex items-center space-x-2">
                        <span>${execRes.success ? 'Python Execution Succeeded' : 'Python Execution Failed'}</span>
                        <span class="text-[9px] px-1.5 py-0.5 rounded font-mono ${execRes.success ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}">Python 3.12</span>
                      </div>
                      <div class="text-[10px] text-slate-400 font-mono mt-0.5">
                        Exit code ${execRes.exitCode ?? (execRes.success ? 0 : 1)} • ${execRes.durationMs ?? dur}ms
                      </div>
                    </div>
                  </div>
                </div>
                <div class="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
                  <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Standard Output (stdout)</div>
                  ${capturedOut
                    ? `<pre class="text-[11px] font-mono text-emerald-200 whitespace-pre-wrap break-all leading-relaxed">${escapeHTML(capturedOut)}</pre>`
                    : `<div class="text-[11px] font-mono text-slate-500 italic">(No output printed. Use print(...) to display output.)</div>`}
                  ${capturedErr ? `
                    <div class="pt-2 border-t border-slate-800 text-[10px] font-bold uppercase tracking-wider text-rose-400">Standard Error / Traceback</div>
                    <pre class="text-[11px] font-mono text-rose-300 whitespace-pre-wrap break-all leading-relaxed">${escapeHTML(capturedErr)}</pre>
                  ` : ''}
                </div>
              `;
            }

            if (execRes.success) {
              this.addLog('success', `Python script finished cleanly with exit code 0 (${dur}ms).`);
            } else {
              this.addLog('error', `Python script exited with code ${execRes.exitCode ?? 1}.`);
              notifications.add("Python Error", capturedErr.split('\n').pop() || "Execution failed", 'error');
            }
            return;
          }

          const data = await runPythonTests(code, 35000, '', onRuntimeReady, {
            onInput: promptInlineTerminal
          });
          const dur = Math.round(performance.now() - startTime);
          if (timeEl) timeEl.innerText = `${dur}ms`;

          if (data.timedOut) {
            const errMsg = data.stderr || 'Python execution timed out and the worker was terminated.';
            if (statusEl) {
              statusEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white';
              statusEl.innerText = 'TIMEOUT';
            }
            if (suiteView) {
              suiteView.innerHTML = `
                <div class="p-3.5 rounded-2xl border bg-rose-950/40 border-rose-500/40">
                  <div class="font-bold text-xs text-white">Python Test Runner Timed Out</div>
                  <div class="text-[10px] text-rose-300 font-mono mt-1">${escapeHTML(errMsg)}</div>
                </div>
              `;
            }
            this.addLog('error', errMsg);
            notifications.add("Python Test Timeout", errMsg, 'error');
            return;
          }

          if (data.stdout && data.stdout.trim()) {
            for (const line of data.stdout.trim().split('\n')) {
              if (line) this.addLog('log', line);
            }
          }
          if (data.stderr && data.stderr.trim()) {
            for (const line of data.stderr.trim().split('\n')) {
              if (line) this.addLog('warn', line);
            }
          }

          if (statusEl) {
            if (data.success) {
              statusEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white';
              statusEl.innerText = `PASS (${data.passed}/${data.testsRun})`;
            } else {
              statusEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white';
              statusEl.innerText = `FAIL (${(data.failed || 0) + (data.errors || 0)}/${data.testsRun})`;
            }
          }

          if (suiteView) {
            const results = data.results || [];
            const capturedOut = (data.stdout || '').trim();
            const capturedErr = (data.stderr || '').trim();
            suiteView.innerHTML = `
              <!-- Summary Card -->
              <div class="p-3.5 rounded-2xl border flex items-center justify-between shadow-sm ${
                data.success ? 'bg-emerald-950/40 border-emerald-500/40' : 'bg-rose-950/40 border-rose-500/40'
              }">
                <div class="flex items-center space-x-3">
                  <div class="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-lg ${
                    data.success ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                  }">
                    ${data.success ? '✓' : '✗'}
                  </div>
                  <div>
                    <div class="font-bold text-xs text-white flex items-center space-x-2">
                      <span>${data.success ? 'All Python Tests Passed' : 'Python Test Suite Failed'}</span>
                      <span class="text-[9px] px-1.5 py-0.5 rounded font-mono ${data.success ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}">Python 3.12</span>
                    </div>
                    <div class="text-[10px] text-slate-400 font-mono mt-0.5">
                      ${data.passed} passed, ${data.failed} failed, ${data.errors} errors in ${dur}ms
                    </div>
                  </div>
                </div>
                <div class="text-right">
                  <span class="text-xs font-mono font-bold ${data.success ? 'text-emerald-400' : 'text-rose-400'}">
                    ${data.passed} / ${data.testsRun} Tests
                  </span>
                </div>
              </div>

              <!-- Test Cases Grid/List -->
              <div class="space-y-1.5">
                ${results.map((r: any) => `
                  <div class="p-2.5 rounded-xl bg-slate-900 border transition ${
                    r.status === 'passed' ? 'border-emerald-500/20 hover:border-emerald-500/40' : 'border-rose-500/40 bg-rose-950/10'
                  }">
                    <div class="flex items-center justify-between">
                      <div class="flex items-center space-x-2 min-w-0 flex-1">
                        <span class="w-2.5 h-2.5 rounded-full shrink-0 ${r.status === 'passed' ? 'bg-emerald-400' : 'bg-rose-400 animate-pulse'}"></span>
                        <span class="font-bold text-white font-mono text-xs truncate">${escapeHTML(r.name)}</span>
                        <span class="text-[9px] uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-mono">${escapeHTML(r.type || 'test')}</span>
                      </div>
                      <div class="flex items-center space-x-2 shrink-0">
                        <span class="text-[10px] text-slate-400 font-mono">${r.durationMs}ms</span>
                        <span class="px-2 py-0.5 rounded text-[9px] font-bold uppercase ${
                          r.status === 'passed' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                        }">
                          ${escapeHTML(r.status)}
                        </span>
                      </div>
                    </div>
                    ${r.error ? `
                      <div class="mt-2 p-2.5 bg-slate-950 rounded-lg border border-rose-500/30 text-rose-300 font-mono text-[10px] whitespace-pre-wrap overflow-x-auto leading-relaxed">
                        ${escapeHTML(r.error)}
                      </div>
                    ` : ''}
                  </div>
                `).join('')}
              </div>

              ${(capturedOut || capturedErr) ? `
                <div class="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
                  <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Console Output</div>
                  ${capturedOut ? `<pre class="text-[11px] font-mono text-slate-200 whitespace-pre-wrap break-all leading-relaxed">${escapeHTML(capturedOut)}</pre>` : ''}
                  ${capturedErr ? `<pre class="text-[11px] font-mono text-amber-300 whitespace-pre-wrap break-all leading-relaxed">${escapeHTML(capturedErr)}</pre>` : ''}
                </div>
              ` : ''}
            `;
          }

          if (data.success) {
            this.addLog('success', `Python Test Suite: All ${data.passed} test(s) passed successfully!`);
          } else {
            this.addLog('error', `Python Test Suite: ${data.failed} test(s) failed, ${data.errors} error(s).`);
            notifications.add("Python Tests Failed", `${data.failed} test assertion(s) failed`, 'error');
          }
        } catch (err: any) {
          const dur = Math.round(performance.now() - startTime);
          if (timeEl) timeEl.innerText = `${dur}ms`;
          const msg = err?.message || 'Error while running Python code';
          if (statusEl) {
            statusEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white';
            statusEl.innerText = 'ERROR';
          }
          if (suiteView) {
            suiteView.innerHTML = `
              <div class="p-3.5 rounded-2xl border bg-rose-950/40 border-rose-500/40">
                <div class="font-bold text-xs text-white">Python Runner Error</div>
                <div class="text-[10px] text-rose-300 font-mono mt-1">${escapeHTML(msg)}</div>
              </div>
            `;
          }
          this.addLog('error', msg);
          notifications.add("Python Error", msg, 'error');
        }
      },

      togglePreview() {
        this.showPreview = !this.showPreview;
        const previewPane = document.getElementById('code-preview-pane');
        const editorPane = document.getElementById('code-editor-pane');
        const btn = document.getElementById('code-btn-preview');

        if (previewPane) previewPane.classList.toggle('hidden', !this.showPreview);
        if (editorPane) {
          editorPane.className = this.showPreview ? "w-1/2 flex bg-slate-900" : "flex-1 flex bg-slate-900";
        }
        if (btn) {
          btn.classList.toggle('bg-sky-700', this.showPreview);
          btn.classList.toggle('text-white', this.showPreview);
        }

        if (this.showPreview) {
          this.renderPreview();
        }
      },

      launchActiveMashScript() {
        const tab = this.getActiveTab();
        if (!tab) return;
        launchMashScriptWindow(tab.content, {
          filePath: tab.path || undefined,
          fileName: tab.name,
          onLog: (entry) => this.addLog(entry.level, entry.text)
        });
      },

      disposeMashRuntime() {
        if (this._activeProfilerCleanup) {
          this._activeProfilerCleanup();
          this._activeProfilerCleanup = null;
        }
        if (this._activeMashPreviewSession) {
          this._activeMashPreviewSession.dispose();
          this._activeMashPreviewSession = null;
        }
        this._activeMashCanvasHost = null;
        this._activeMashSourceKey = '';
      },

      renderPreview() {
        const tab = this.getActiveTab();
        const pane = document.getElementById('code-preview-pane');
        if (!pane || !tab) return;

        if (this._activeProfilerCleanup) {
          this._activeProfilerCleanup();
          this._activeProfilerCleanup = null;
        }
        if (this._activePythonPreviewHandle) {
          this._activePythonPreviewHandle.dispose();
          this._activePythonPreviewHandle = null;
        }

        const isMash = tab.language === 'mashscript' || tab.name.toLowerCase().endsWith('.msh');
        if (!isMash) {
          this.disposeMashRuntime();
        } else {
          const sourceKey = `${tab.id}\u0000${tab.content}`;
          if (this._activeMashSourceKey !== sourceKey && this._activeMashPreviewSession) {
            this.disposeMashRuntime();
          }
        }

        if (isMash) {
          pane.className = 'w-1/2 bg-slate-950 border-l border-slate-800 overflow-hidden flex flex-col';
          pane.innerHTML = '';

          const bar = document.createElement('div');
          bar.className = 'h-9 shrink-0 px-3 border-b border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-300';

          const modeGroup = document.createElement('div');
          modeGroup.className = 'flex items-center gap-1 p-0.5 rounded bg-slate-900 border border-slate-800';
          const modes: Array<{ key: 'preview' | 'profiler' | 'compiled' | 'ast'; label: string }> = [
            { key: 'preview', label: 'Live Preview' },
            { key: 'profiler', label: 'Profiler' },
            { key: 'compiled', label: 'Compiled' },
            { key: 'ast', label: 'AST' }
          ];
          modes.forEach((m) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = m.label;
            const active = this.mashPreviewMode === m.key;
            b.className = active
              ? 'px-2 py-0.5 rounded bg-emerald-600/25 text-emerald-300 border border-emerald-500/30 text-[10px] font-medium cursor-pointer whitespace-nowrap'
              : 'px-2 py-0.5 rounded text-slate-400 hover:text-white border border-transparent text-[10px] cursor-pointer whitespace-nowrap';
            b.addEventListener('click', () => this.setMashPreviewMode(m.key));
            modeGroup.appendChild(b);
          });

          const popBtn = document.createElement('button');
          popBtn.type = 'button';
          popBtn.className = 'px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold cursor-pointer whitespace-nowrap shrink-0';
          popBtn.textContent = 'Pop Out Window';
          popBtn.addEventListener('click', () => this.launchActiveMashScript());

          bar.appendChild(modeGroup);
          bar.appendChild(popBtn);
          pane.appendChild(bar);

          const sourceKey = `${tab.id}\u0000${tab.content}`;
          const ensureLiveRuntime = () => {
            if (!this._activeMashPreviewSession || !this._activeMashCanvasHost || this._activeMashSourceKey !== sourceKey) {
              if (this._activeMashPreviewSession) {
                this._activeMashPreviewSession.dispose();
              }
              const host = document.createElement('div');
              host.className = 'flex-1 overflow-hidden';
              const { session } = mountMashScriptInto(host, tab.content, {
                onLog: (entry) => this.addLog(entry.level, entry.text)
              });
              this._activeMashCanvasHost = host;
              this._activeMashPreviewSession = session;
              this._activeMashSourceKey = sourceKey;
            }
          };

          if (this.mashPreviewMode === 'compiled' || this.mashPreviewMode === 'ast') {
            if (this._activeMashCanvasHost) {
              this._activeMashCanvasHost.className = 'hidden';
              pane.appendChild(this._activeMashCanvasHost);
            }
            const compiled = compileMashScript(tab.content);
            const meta = document.createElement('div');
            meta.className = 'px-3 py-1.5 border-b border-slate-800/80 bg-slate-900/50 text-[10px] font-mono tabular-nums text-slate-400 flex items-center justify-between gap-2 shrink-0';
            meta.textContent = `${compiled.summary.commands} cmds · ${compiled.summary.elements} elements · ${compiled.summary.variables.length} vars · ${compiled.summary.events} events · ${compiled.summary.errors} errors`;
            pane.appendChild(meta);

            const scroll = document.createElement('div');
            scroll.className = 'flex-1 overflow-auto p-3 select-text space-y-2';

            if (compiled.parse.diagnostics.length > 0 && this.mashPreviewMode === 'compiled') {
              const diagWrap = document.createElement('div');
              diagWrap.className = 'space-y-1 pb-2 border-b border-slate-800';
              compiled.parse.diagnostics.forEach((d) => {
                const dEl = document.createElement('div');
                dEl.className = `px-2.5 py-1.5 rounded border text-[10px] ${
                  d.level === 'error'
                    ? 'bg-rose-950/30 border-rose-500/30 text-rose-200'
                    : 'bg-amber-950/25 border-amber-500/30 text-amber-200'
                }`;
                dEl.textContent = `Line ${d.line}: ${d.message}${d.hint ? ` (${d.hint})` : ''}`;
                diagWrap.appendChild(dEl);
              });
              scroll.appendChild(diagWrap);
            }

            const pre = document.createElement('pre');
            pre.className = `text-[11px] font-mono leading-relaxed whitespace-pre-wrap ${
              this.mashPreviewMode === 'ast' ? 'text-amber-200' : 'text-sky-200'
            }`;
            pre.textContent = this.mashPreviewMode === 'ast' ? compiled.astJson : compiled.pseudoCode;
            scroll.appendChild(pre);
            pane.appendChild(scroll);
            return;
          }

          ensureLiveRuntime();

          if (this.mashPreviewMode === 'profiler') {
            if (this._activeMashCanvasHost) {
              this._activeMashCanvasHost.className = 'hidden';
              pane.appendChild(this._activeMashCanvasHost);
            }
            const profilerHost = document.createElement('div');
            pane.appendChild(profilerHost);
            this._activeProfilerCleanup = mountMashProfilerPanel(
              profilerHost,
              () => this._activeMashPreviewSession,
              { onOpenPreview: () => this.setMashPreviewMode('preview') }
            );
            return;
          }

          if (this._activeMashCanvasHost) {
            this._activeMashCanvasHost.className = 'flex-1 overflow-hidden';
            pane.appendChild(this._activeMashCanvasHost);
          }
          return;
        }

        const lowerName = tab.name.toLowerCase();
        const extLang = lowerName.includes('.') ? lowerName.split('.').pop() || '' : '';
        const isPy = isPythonLanguage(tab.language) || isPythonLanguage(extLang);
        const previewLang = !isPy && (canPreviewLanguage(tab.language) ? tab.language : (canPreviewLanguage(extLang) ? extLang : ''));

        if (tab.language === 'markdown' || lowerName.endsWith('.md') || lowerName.endsWith('.txt')) {
          pane.className = 'w-1/2 bg-slate-950 p-4 border-l border-slate-800 overflow-y-auto select-text prose prose-invert max-w-none text-xs';
          pane.innerHTML = parseMarkdownToHTML(tab.content);
        } else if (isPy) {
          pane.className = 'w-1/2 bg-slate-950 border-l border-slate-800 overflow-hidden flex flex-col';
          this._activePythonPreviewHandle = mountPythonPreviewPanel(
            pane,
            () => this.getActiveTab()?.content || '',
            {
              title: `${tab.name} · Python 3.12`,
              autoWarmup: true,
              onLog: (level, text) => this.addLog(level, text)
            }
          );
        } else if (previewLang) {
          pane.className = 'w-1/2 bg-slate-950 border-l border-slate-800 overflow-hidden flex flex-col';
          pane.innerHTML = '';

          const bar = document.createElement('div');
          bar.className = 'h-9 shrink-0 px-3 border-b border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-300 bg-slate-900/70';
          const lbl = document.createElement('span');
          lbl.textContent = `Interactive ${previewLang.toUpperCase()} Preview`;
          const reloadBtn = document.createElement('button');
          reloadBtn.type = 'button';
          reloadBtn.className = 'px-2.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10px] font-medium cursor-pointer';
          reloadBtn.textContent = 'Reload';
          bar.appendChild(lbl);
          bar.appendChild(reloadBtn);

          const frame = document.createElement('iframe');
          frame.setAttribute('sandbox', INTERACTIVE_PREVIEW_SANDBOX);
          frame.setAttribute('allow', 'fullscreen; pointer-lock');
          frame.className = 'flex-1 w-full h-full bg-white border-0';
          frame.srcdoc = buildSandboxedPreviewDoc(tab.content, previewLang);
          reloadBtn.addEventListener('click', () => {
            frame.srcdoc = buildSandboxedPreviewDoc(tab.content, previewLang);
          });

          pane.appendChild(bar);
          pane.appendChild(frame);
        } else {
          pane.className = 'w-1/2 bg-slate-950 p-4 border-l border-slate-800 overflow-y-auto select-text prose prose-invert max-w-none text-xs';
          pane.innerHTML = `<pre class="text-emerald-300 font-mono text-[11px]">${escapeHTML(tab.content)}</pre>`;
        }
      }
    };

    (window as any).MashCodeCtrl.init();
    refreshIcons(document.getElementById('mash-code-studio'));
  },
  onClose() {
    terminateAllPythonWorkers();
    const ctrl = (window as any).MashCodeCtrl;
    ctrl?.disposeMashRuntime?.();
    if (ctrl?._activePythonPreviewHandle) {
      ctrl._activePythonPreviewHandle.dispose();
      ctrl._activePythonPreviewHandle = null;
    }
    if (ctrl?._activeWorkerTimer) {
      clearTimeout(ctrl._activeWorkerTimer);
      ctrl._activeWorkerTimer = null;
    }
    if (ctrl?._activeSandboxCleanup) {
      ctrl._activeSandboxCleanup();
      ctrl._activeSandboxCleanup = null;
    }
  }
};

function detectLanguage(filename: string): string {
  return detectLanguageFromFilename(filename);
}

function parseMarkdownToHTML(md: string): string {
  if (!md) return '<p class="text-slate-500 italic">No content to preview.</p>';

  let html = escapeHTML(md)
    .replace(/^### (.*$)/gim, '<h3 class="text-base font-bold text-sky-300 mt-3 mb-1.5">$1</h3>')
    .replace(/^## (.*$)/gim, '<h2 class="text-lg font-bold text-white border-b border-slate-800 pb-1 mt-4 mb-2">$1</h2>')
    .replace(/^# (.*$)/gim, '<h1 class="text-xl font-extrabold text-white mt-2 mb-3">$1</h1>')
    .replace(/\*\*(.*?)\*\*/gim, '<strong class="text-white font-semibold">$1</strong>')
    .replace(/\*(.*?)\*/gim, '<em class="italic text-slate-300">$1</em>')
    .replace(/```([\s\S]*?)```/gim, '<pre class="bg-slate-900 border border-slate-800 p-2.5 rounded-lg text-emerald-300 font-mono text-[11px] overflow-x-auto my-2">$1</pre>')
    .replace(/`([^`]+)`/gim, '<code class="bg-slate-800 text-amber-300 px-1 py-0.5 rounded text-[11px] font-mono">$1</code>')
    .replace(/^\> (.*$)/gim, '<blockquote class="border-l-2 border-sky-500 pl-3 italic text-slate-400 my-2">$1</blockquote>')
    .replace(/^- (.*$)/gim, '<li class="ml-4 list-disc text-slate-300">$1</li>')
    .replace(/\n\n/gim, '<div class="h-2"></div>')
    .replace(/\n/gim, '<br>');

  return `<div class="space-y-1">${html}</div>`;
}
