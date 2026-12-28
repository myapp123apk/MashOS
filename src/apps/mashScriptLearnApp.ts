// MashScript Learn — Dedicated MashOS System App for learning MashScript (.msh)
import {
  MASHSCRIPT_HELLO_WORLD_EXAMPLE,
  MASHSCRIPT_LESSONS,
  MASHSCRIPT_TEMPLATES,
  MASHSCRIPT_WORDLET_CATEGORIES,
  MASHSCRIPT_WORDLETS,
  compileMashScript,
  mountMashScriptInto,
  type MashScriptSession,
  type MashScriptWordlet
} from '../core/mashScriptEngine.ts';
import { notifications } from '../core/notifications.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';
import { launchMashScriptWindow } from './mashScriptApp.ts';
import { mountMashProfilerPanel } from '../core/mashscript/profilerUi.ts';

type LearnTab = 'lessons' | 'wordlets' | 'templates' | 'lab';
type LabViewMode = 'compiled' | 'ast' | 'preview' | 'profiler';

const WORDLET_CATEGORIES: Array<'All' | MashScriptWordlet['category']> = [
  'All',
  ...MASHSCRIPT_WORDLET_CATEGORIES
];

export const mashScriptLearnApp: AppDefinition = {
  id: 'mashscriptlearn',
  name: 'MashScript Learn',
  icon: 'book-open',
  width: '920px',
  height: '620px',
  render() {
    return `
      <div id="msh-learn-app" class="flex h-full bg-[#0a0f18] text-slate-100 select-none overflow-hidden font-sans text-xs">
        <!-- Left Sidebar -->
        <aside class="w-52 shrink-0 bg-[#0d1320] border-r border-white/10 flex flex-col">
          <div class="px-4 py-4 border-b border-white/10">
            <div class="flex items-center gap-2.5">
              <div class="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-300 shrink-0">
                <i data-lucide="book-open" class="w-4 h-4"></i>
              </div>
              <div class="min-w-0">
                <div class="text-sm font-semibold text-white tracking-tight truncate">MashScript Learn</div>
                <div class="text-[11px] text-slate-400 tabular-nums">${MASHSCRIPT_WORDLETS.length} wordlets · ${MASHSCRIPT_LESSONS.length} lessons</div>
              </div>
            </div>
          </div>

          <nav class="p-2 space-y-0.5 flex-1 overflow-y-auto" id="msh-learn-nav">
            <button type="button" data-learn-tab="lessons" class="msh-learn-nav-btn w-full px-3 py-2 rounded-lg flex items-center gap-2.5 text-left transition cursor-pointer">
              <i data-lucide="compass" class="w-4 h-4 shrink-0"></i>
              <span class="font-medium">Start Here</span>
            </button>
            <button type="button" data-learn-tab="wordlets" class="msh-learn-nav-btn w-full px-3 py-2 rounded-lg flex items-center gap-2.5 text-left transition cursor-pointer">
              <i data-lucide="blocks" class="w-4 h-4 shrink-0"></i>
              <span class="font-medium">Wordlets</span>
            </button>
            <button type="button" data-learn-tab="templates" class="msh-learn-nav-btn w-full px-3 py-2 rounded-lg flex items-center gap-2.5 text-left transition cursor-pointer">
              <i data-lucide="layout-template" class="w-4 h-4 shrink-0"></i>
              <span class="font-medium">Templates</span>
            </button>
            <button type="button" data-learn-tab="lab" class="msh-learn-nav-btn w-full px-3 py-2 rounded-lg flex items-center gap-2.5 text-left transition cursor-pointer">
              <i data-lucide="cpu" class="w-4 h-4 shrink-0"></i>
              <span class="font-medium">Compiler Lab</span>
            </button>
          </nav>

          <div class="p-3 border-t border-white/10 space-y-2">
            <div class="text-[11px] text-slate-400 leading-relaxed">
              Use one command per line or chain commands with " / ". Math like 10 / 2 works safely.
            </div>
            <button type="button" id="msh-learn-open-studio"
              class="w-full px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 font-medium flex items-center justify-center gap-1.5 cursor-pointer transition">
              <i data-lucide="code-xml" class="w-3.5 h-3.5 text-sky-400"></i>
              <span>Open Code Studio</span>
            </button>
          </div>
        </aside>

        <!-- Main Workspace -->
        <main class="flex-1 flex flex-col min-w-0 overflow-hidden">
          <div id="msh-learn-body" class="flex-1 flex flex-col min-h-0 overflow-hidden"></div>
        </main>
      </div>
    `;
  },
  onMount(winEl: HTMLElement) {
    const bodyEl = winEl.querySelector('#msh-learn-body') as HTMLElement | null;
    const navButtons = Array.from(winEl.querySelectorAll('.msh-learn-nav-btn')) as HTMLButtonElement[];
    if (!bodyEl) return;

    let activeTab: LearnTab = 'lessons';
    let activeLessonId = MASHSCRIPT_LESSONS[0]?.id || '';
    let activeCategory: 'All' | MashScriptWordlet['category'] = 'All';
    let searchQuery = '';
    let labCode = MASHSCRIPT_HELLO_WORLD_EXAMPLE;
    let labViewMode: LabViewMode = 'compiled';
    let previewSession: MashScriptSession | null = null;
    let previewCanvasHost: HTMLElement | null = null;
    let previewCodeKey = '';
    let profilerCleanup: (() => void) | null = null;

    const cleanupProfilerUi = () => {
      if (profilerCleanup) {
        profilerCleanup();
        profilerCleanup = null;
      }
    };

    const disposePreview = () => {
      cleanupProfilerUi();
      if (previewSession) {
        previewSession.dispose();
        previewSession = null;
      }
      previewCanvasHost = null;
      previewCodeKey = '';
    };

    const copyText = (text: string, label: string) => {
      navigator.clipboard?.writeText(text).then(
        () => notifications.add('Copied', `${label} copied to clipboard.`, 'success'),
        () => notifications.add('Copy Ready', 'Select the snippet text to copy it manually.', 'info')
      );
    };

    const sendToStudio = (fileName: string, code: string) => {
      (window as any).MashCore?.apps?.open('codeeditor');
      setTimeout(() => {
        (window as any).MashCodeCtrl?.addTab?.(fileName, '', code, 'mashscript');
      }, 90);
    };

    const openInLab = (code: string, mode: LabViewMode = 'compiled') => {
      labCode = code;
      labViewMode = mode;
      activeTab = 'lab';
      render();
    };

    const updateNavStyles = () => {
      navButtons.forEach((btn) => {
        const isCurrent = btn.dataset.learnTab === activeTab;
        btn.className = isCurrent
          ? 'msh-learn-nav-btn w-full px-3 py-2 rounded-lg flex items-center gap-2.5 text-left transition cursor-pointer bg-emerald-500/15 text-emerald-300 border border-emerald-400/20'
          : 'msh-learn-nav-btn w-full px-3 py-2 rounded-lg flex items-center gap-2.5 text-left transition cursor-pointer text-slate-400 hover:text-slate-100 hover:bg-white/5 border border-transparent';
      });
    };

    const renderLessons = () => {
      disposePreview();
      const current = MASHSCRIPT_LESSONS.find((l) => l.id === activeLessonId) || MASHSCRIPT_LESSONS[0];
      if (!current) {
        bodyEl.innerHTML = '<div class="p-6 text-slate-400">No lessons available.</div>';
        return;
      }

      const compiled = compileMashScript(current.code);

      bodyEl.innerHTML = `
        <div class="flex-1 flex min-h-0 overflow-hidden">
          <!-- Lesson List -->
          <div class="w-60 shrink-0 border-r border-white/10 overflow-y-auto bg-[#0b111c] p-3 space-y-1.5">
            <div class="px-2 pb-1 text-[11px] font-medium text-slate-400">Guided Path</div>
            ${MASHSCRIPT_LESSONS.map((lesson, idx) => {
              const selected = lesson.id === current.id;
              return `
                <button type="button" data-lesson-id="${escapeHTML(lesson.id)}"
                  class="w-full p-3 rounded-lg text-left transition cursor-pointer border ${
                    selected
                      ? 'bg-slate-800/80 border-emerald-400/30 text-white'
                      : 'bg-transparent border-transparent hover:bg-white/5 text-slate-300'
                  }">
                  <div class="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums ${selected ? 'text-emerald-300' : 'text-slate-500'}">
                    <span>0${idx + 1} · ${escapeHTML(lesson.level)}</span>
                    <span>${escapeHTML(lesson.minutes)}</span>
                  </div>
                  <div class="text-xs font-semibold mt-1 truncate">${escapeHTML(lesson.title)}</div>
                  <div class="text-[11px] text-slate-400 mt-0.5 line-clamp-2 leading-snug">${escapeHTML(lesson.subtitle)}</div>
                </button>
              `;
            }).join('')}
          </div>

          <!-- Active Lesson Content -->
          <div class="flex-1 overflow-y-auto p-6 space-y-5 select-text">
            <div class="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-white/10">
              <div class="space-y-1 min-w-0">
                <div class="text-[11px] font-mono text-emerald-300 tabular-nums">${escapeHTML(current.level)} · ${escapeHTML(current.minutes)} read</div>
                <h1 class="text-lg font-semibold text-white tracking-tight">${escapeHTML(current.title)}</h1>
                <p class="text-xs text-slate-300 max-w-xl leading-relaxed">${escapeHTML(current.summary)}</p>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button type="button" id="msh-lesson-run"
                  class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer whitespace-nowrap">
                  Run Live
                </button>
                <button type="button" id="msh-lesson-lab"
                  class="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 cursor-pointer whitespace-nowrap">
                  Try in Lab
                </button>
                <button type="button" id="msh-lesson-studio"
                  class="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 cursor-pointer whitespace-nowrap">
                  Edit in Studio
                </button>
              </div>
            </div>

            <!-- Source + Compiled Side-by-Side -->
            <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div class="rounded-xl border border-white/10 bg-[#0d1422] overflow-hidden flex flex-col">
                <div class="px-3.5 py-2 border-b border-white/10 flex items-center justify-between text-[11px]">
                  <span class="font-medium text-slate-200">MashScript Source</span>
                  <button type="button" id="msh-lesson-copy" class="text-slate-400 hover:text-white cursor-pointer">Copy</button>
                </div>
                <pre class="p-3.5 text-[11px] font-mono text-emerald-200 whitespace-pre-wrap leading-relaxed overflow-x-auto flex-1">${escapeHTML(current.code)}</pre>
              </div>

              <div class="rounded-xl border border-white/10 bg-[#0d1422] overflow-hidden flex flex-col">
                <div class="px-3.5 py-2 border-b border-white/10 flex items-center justify-between text-[11px]">
                  <span class="font-medium text-slate-200">Compiles To</span>
                  <span class="font-mono text-slate-400 tabular-nums">${compiled.summary.commands} cmds · ${compiled.summary.elements} ui</span>
                </div>
                <pre class="p-3.5 text-[11px] font-mono text-sky-200 whitespace-pre-wrap leading-relaxed overflow-x-auto flex-1">${escapeHTML(compiled.pseudoCode)}</pre>
              </div>
            </div>

            <!-- Key Takeaways -->
            <div class="rounded-xl border border-white/10 bg-[#0d1422] p-4 space-y-2">
              <div class="text-xs font-semibold text-white">Key takeaways</div>
              <ul class="space-y-1.5 text-xs text-slate-300 leading-relaxed">
                ${current.tips.map((tip) => `
                  <li class="flex items-start gap-2">
                    <span class="text-emerald-400 font-mono mt-0.5">—</span>
                    <span>${escapeHTML(tip)}</span>
                  </li>
                `).join('')}
              </ul>
            </div>
          </div>
        </div>
      `;

      bodyEl.querySelectorAll('[data-lesson-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeLessonId = (btn as HTMLElement).dataset.lessonId || activeLessonId;
          renderLessons();
        });
      });

      bodyEl.querySelector('#msh-lesson-run')?.addEventListener('click', () => {
        launchMashScriptWindow(current.code, { title: current.title });
      });
      bodyEl.querySelector('#msh-lesson-lab')?.addEventListener('click', () => {
        openInLab(current.code, 'compiled');
      });
      bodyEl.querySelector('#msh-lesson-studio')?.addEventListener('click', () => {
        sendToStudio(`${current.id}.msh`, current.code);
      });
      bodyEl.querySelector('#msh-lesson-copy')?.addEventListener('click', () => {
        copyText(current.code, current.title);
      });
    };

    const renderWordlets = () => {
      disposePreview();
      const q = searchQuery.trim().toLowerCase();
      const filtered = MASHSCRIPT_WORDLETS.filter((w) => {
        if (activeCategory !== 'All' && w.category !== activeCategory) return false;
        if (!q) return true;
        return (
          w.label.toLowerCase().includes(q) ||
          w.syntax.toLowerCase().includes(q) ||
          w.description.toLowerCase().includes(q) ||
          w.category.toLowerCase().includes(q) ||
          w.code.toLowerCase().includes(q)
        );
      });

      bodyEl.innerHTML = `
        <div class="px-5 py-4 border-b border-white/10 bg-[#0c121e] space-y-3 shrink-0">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 class="text-base font-semibold text-white tracking-tight">MashScript Wordlets</h1>
              <p class="text-[11px] text-slate-400">Browse every building block, copy it, or test it straight inside Compiler Lab.</p>
            </div>
            <div class="relative w-60 max-w-full">
              <i data-lucide="search" class="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"></i>
              <input id="msh-wordlet-search" type="text" value="${escapeHTML(searchQuery)}" placeholder="Search wordlets..."
                class="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-950 border border-white/10 focus:border-emerald-400/60 outline-none text-xs text-white placeholder:text-slate-500" />
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            ${WORDLET_CATEGORIES.map((cat) => {
              const selected = activeCategory === cat;
              const count = cat === 'All'
                ? MASHSCRIPT_WORDLETS.length
                : MASHSCRIPT_WORDLETS.filter((w) => w.category === cat).length;
              return `
                <button type="button" data-wordlet-cat="${escapeHTML(cat)}"
                  class="px-2.5 py-1 rounded-md text-[11px] cursor-pointer transition whitespace-nowrap border ${
                    selected
                      ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300 font-medium'
                      : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white hover:bg-white/[0.07]'
                  }">
                  ${escapeHTML(cat)} <span class="font-mono text-[10px] opacity-70 tabular-nums">${count}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <div class="flex-1 overflow-y-auto p-5 select-text">
          ${filtered.length === 0 ? `
            <div class="py-12 text-center text-slate-400 text-xs">No wordlets match "${escapeHTML(searchQuery)}".</div>
          ` : `
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              ${filtered.map((w) => {
                const origIdx = MASHSCRIPT_WORDLETS.indexOf(w);
                return `
                  <div class="p-4 rounded-xl border border-white/10 bg-[#0d1422] flex flex-col justify-between gap-3 hover:border-white/20 transition">
                    <div class="space-y-1.5 min-w-0">
                      <div class="flex items-center justify-between gap-2">
                        <span class="text-xs font-semibold text-white truncate">${escapeHTML(w.label)}</span>
                        <span class="text-[10px] font-mono text-slate-500 shrink-0">${escapeHTML(w.category)}</span>
                      </div>
                      <div class="text-[11px] text-slate-400 leading-snug">${escapeHTML(w.description)}</div>
                      <div class="text-[10px] font-mono text-sky-300/90 pt-0.5 truncate">${escapeHTML(w.syntax)}</div>
                      <pre class="mt-1.5 p-2.5 rounded-lg bg-slate-950/90 border border-white/5 text-[11px] font-mono text-emerald-200 whitespace-pre-wrap leading-relaxed overflow-x-auto">${escapeHTML(w.code)}</pre>
                    </div>
                    <div class="flex items-center gap-1.5 pt-1 border-t border-white/5">
                      <button type="button" data-w-copy="${origIdx}" class="px-2.5 py-1 rounded-md bg-white/5 hover:bg-white/10 text-slate-200 text-[11px] cursor-pointer">Copy</button>
                      <button type="button" data-w-lab="${origIdx}" class="px-2.5 py-1 rounded-md bg-white/5 hover:bg-white/10 text-slate-200 text-[11px] cursor-pointer">Open in Lab</button>
                      <button type="button" data-w-run="${origIdx}" class="px-2.5 py-1 rounded-md bg-emerald-600/90 hover:bg-emerald-500 text-white text-[11px] font-medium cursor-pointer ml-auto">Run Demo</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      `;

      const searchInput = bodyEl.querySelector('#msh-wordlet-search') as HTMLInputElement | null;
      searchInput?.addEventListener('input', () => {
        const pos = searchInput.selectionStart ?? searchInput.value.length;
        searchQuery = searchInput.value;
        renderWordlets();
        const nextInput = bodyEl.querySelector('#msh-wordlet-search') as HTMLInputElement | null;
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      });

      bodyEl.querySelectorAll('[data-wordlet-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeCategory = ((btn as HTMLElement).dataset.wordletCat || 'All') as 'All' | MashScriptWordlet['category'];
          renderWordlets();
        });
      });

      bodyEl.querySelectorAll('[data-w-copy]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = MASHSCRIPT_WORDLETS[Number((btn as HTMLElement).dataset.wCopy)];
          if (item) copyText(item.code, item.label);
        });
      });

      bodyEl.querySelectorAll('[data-w-lab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = MASHSCRIPT_WORDLETS[Number((btn as HTMLElement).dataset.wLab)];
          if (!item) return;
          const wrapped = item.category === 'Window Management' || item.code.includes('create window')
            ? item.code
            : `create window "${item.label} Demo"\nset window size 460 320\nset padding 20\n\n${item.code}\n`;
          openInLab(wrapped, 'compiled');
        });
      });

      bodyEl.querySelectorAll('[data-w-run]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = MASHSCRIPT_WORDLETS[Number((btn as HTMLElement).dataset.wRun)];
          if (!item) return;
          const wrapped = item.code.includes('create window')
            ? item.code
            : `create window "${item.label} Demo"\nset window size 460 320\nset padding 20\n\n${item.code}\n`;
          launchMashScriptWindow(wrapped, { title: `${item.label} Demo` });
        });
      });

      refreshIcons(bodyEl);
    };

    const renderTemplates = () => {
      disposePreview();
      const entries = Object.entries(MASHSCRIPT_TEMPLATES);

      bodyEl.innerHTML = `
        <div class="px-5 py-4 border-b border-white/10 bg-[#0c121e] shrink-0">
          <h1 class="text-base font-semibold text-white tracking-tight">Starter Templates</h1>
          <p class="text-[11px] text-slate-400">Complete multi-line MashScript apps ready to run, inspect, or customize in Code Studio.</p>
        </div>

        <div class="flex-1 overflow-y-auto p-5 select-text">
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            ${entries.map(([key, tpl]) => {
              const compiled = compileMashScript(tpl.code);
              return `
                <div class="p-4 rounded-xl border border-white/10 bg-[#0d1422] flex flex-col justify-between gap-3">
                  <div class="space-y-1.5">
                    <div class="flex items-start justify-between gap-2">
                      <div>
                        <div class="text-sm font-semibold text-white">${escapeHTML(tpl.title)}</div>
                        <div class="text-[11px] font-mono text-slate-400">${escapeHTML(tpl.name)}</div>
                      </div>
                      <span class="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">${compiled.summary.commands} cmds</span>
                    </div>
                    <p class="text-xs text-slate-300 leading-relaxed">${escapeHTML(tpl.description)}</p>
                    <pre class="p-2.5 rounded-lg bg-slate-950/90 border border-white/5 text-[10px] font-mono text-slate-300 max-h-28 overflow-hidden whitespace-pre-wrap leading-relaxed">${escapeHTML(tpl.code.split('\n').slice(0, 7).join('\n'))}</pre>
                  </div>

                  <div class="flex items-center gap-2 pt-2 border-t border-white/5">
                    <button type="button" data-tpl-run="${escapeHTML(key)}" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer">Run</button>
                    <button type="button" data-tpl-compile="${escapeHTML(key)}" class="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs cursor-pointer">Inspect Compiled</button>
                    <button type="button" data-tpl-edit="${escapeHTML(key)}" class="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs cursor-pointer ml-auto">Edit in Studio</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;

      bodyEl.querySelectorAll('[data-tpl-run]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tpl = MASHSCRIPT_TEMPLATES[(btn as HTMLElement).dataset.tplRun || 'hello'];
          if (tpl) launchMashScriptWindow(tpl.code, { title: tpl.title, fileName: tpl.name });
        });
      });

      bodyEl.querySelectorAll('[data-tpl-compile]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tpl = MASHSCRIPT_TEMPLATES[(btn as HTMLElement).dataset.tplCompile || 'hello'];
          if (tpl) openInLab(tpl.code, 'compiled');
        });
      });

      bodyEl.querySelectorAll('[data-tpl-edit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tpl = MASHSCRIPT_TEMPLATES[(btn as HTMLElement).dataset.tplEdit || 'hello'];
          if (tpl) sendToStudio(tpl.name, tpl.code);
        });
      });
    };

    const renderLabOutput = () => {
      cleanupProfilerUi();
      const outEl = bodyEl.querySelector('#msh-lab-output') as HTMLElement | null;
      const statsEl = bodyEl.querySelector('#msh-lab-stats') as HTMLElement | null;
      if (!outEl) return;

      const compiled = compileMashScript(labCode);
      const s = compiled.summary;
      if (statsEl) {
        statsEl.textContent = `${s.commands} commands · ${s.elements} elements · ${s.variables.length} vars · ${s.events} events · ${s.errors} errors`;
        statsEl.className = s.errors > 0
          ? 'text-[11px] font-mono tabular-nums text-rose-300'
          : 'text-[11px] font-mono tabular-nums text-slate-400';
      }

      if (previewSession && previewCodeKey !== labCode) {
        disposePreview();
      }

      const ensureLabRuntime = () => {
        if (!previewSession || !previewCanvasHost || previewCodeKey !== labCode) {
          disposePreview();
          const host = document.createElement('div');
          host.className = 'w-full h-full overflow-hidden';
          const { session } = mountMashScriptInto(host, labCode);
          previewCanvasHost = host;
          previewSession = session;
          previewCodeKey = labCode;
        }
      };

      if (labViewMode === 'preview') {
        ensureLabRuntime();
        outEl.className = 'flex-1 overflow-hidden bg-slate-950 flex flex-col';
        outEl.innerHTML = '';
        if (previewCanvasHost) {
          previewCanvasHost.className = 'flex-1 overflow-hidden';
          outEl.appendChild(previewCanvasHost);
        }
      } else if (labViewMode === 'profiler') {
        ensureLabRuntime();
        outEl.className = 'flex-1 overflow-hidden bg-[#070b12] flex flex-col';
        outEl.innerHTML = '';
        if (previewCanvasHost) {
          previewCanvasHost.className = 'hidden';
          outEl.appendChild(previewCanvasHost);
        }
        const profHost = document.createElement('div');
        outEl.appendChild(profHost);
        profilerCleanup = mountMashProfilerPanel(
          profHost,
          () => previewSession,
          {
            onOpenPreview: () => {
              labViewMode = 'preview';
              renderLabOutput();
            }
          }
        );
      } else if (labViewMode === 'ast') {
        outEl.className = 'flex-1 overflow-auto p-4 bg-[#070b12] select-text';
        outEl.innerHTML = `<pre class="text-[11px] font-mono text-amber-200 whitespace-pre leading-relaxed">${escapeHTML(compiled.astJson)}</pre>`;
        if (previewCanvasHost) {
          previewCanvasHost.className = 'hidden';
          outEl.appendChild(previewCanvasHost);
        }
      } else {
        outEl.className = 'flex-1 overflow-auto p-4 bg-[#070b12] select-text space-y-3';
        const diagHtml = compiled.parse.diagnostics.length > 0
          ? `<div class="space-y-1.5 pb-3 border-b border-white/10">
              ${compiled.parse.diagnostics.map((d) => `
                <div class="p-2.5 rounded-lg border text-[11px] ${
                  d.level === 'error'
                    ? 'bg-rose-950/30 border-rose-500/30 text-rose-200'
                    : 'bg-amber-950/25 border-amber-500/30 text-amber-200'
                }">
                  <span class="font-mono font-semibold">Line ${d.line}:</span> ${escapeHTML(d.message)}
                  ${d.hint ? `<div class="text-[10px] opacity-80 mt-0.5">${escapeHTML(d.hint)}</div>` : ''}
                </div>
              `).join('')}
            </div>`
          : '';
        outEl.innerHTML = `${diagHtml}<pre class="text-[11px] font-mono text-sky-200 whitespace-pre-wrap leading-relaxed">${escapeHTML(compiled.pseudoCode)}</pre>`;
        if (previewCanvasHost) {
          previewCanvasHost.className = 'hidden';
          outEl.appendChild(previewCanvasHost);
        }
      }

      bodyEl.querySelectorAll('[data-lab-mode]').forEach((btn) => {
        const isCurrent = (btn as HTMLElement).dataset.labMode === labViewMode;
        btn.className = isCurrent
          ? 'px-2.5 py-1 rounded-md text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 cursor-pointer whitespace-nowrap'
          : 'px-2.5 py-1 rounded-md text-[11px] text-slate-400 hover:text-white border border-transparent cursor-pointer whitespace-nowrap';
      });
    };

    const renderLab = () => {
      bodyEl.innerHTML = `
        <div class="px-5 py-3 border-b border-white/10 bg-[#0c121e] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div>
            <h1 class="text-sm font-semibold text-white">Compiler Lab</h1>
            <div id="msh-lab-stats" class="text-[11px] font-mono tabular-nums text-slate-400"></div>
          </div>
          <div class="flex items-center gap-2">
            <div class="flex items-center gap-1 p-0.5 rounded-lg bg-slate-950 border border-white/10">
              <button type="button" data-lab-mode="compiled">Compiled Code</button>
              <button type="button" data-lab-mode="ast">AST JSON</button>
              <button type="button" data-lab-mode="preview">Live Preview</button>
              <button type="button" data-lab-mode="profiler">Profiler</button>
            </div>
            <button type="button" id="msh-lab-run" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap">Pop Out</button>
            <button type="button" id="msh-lab-studio" class="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs cursor-pointer whitespace-nowrap">Edit in Studio</button>
          </div>
        </div>

        <div class="flex-1 flex min-h-0 overflow-hidden">
          <div class="w-1/2 border-r border-white/10 flex flex-col bg-[#0a0f18]">
            <div class="px-3.5 py-2 border-b border-white/5 text-[11px] text-slate-400 flex items-center justify-between">
              <span>MashScript Input</span>
              <span class="font-mono text-[10px]">Newlines or /</span>
            </div>
            <textarea id="msh-lab-editor" spellcheck="false"
              class="flex-1 p-4 bg-transparent text-emerald-100 font-mono text-[11px] leading-relaxed outline-none resize-none whitespace-pre"></textarea>
          </div>
          <div class="w-1/2 flex flex-col min-w-0">
            <div id="msh-lab-output" class="flex-1 overflow-auto p-4 bg-[#070b12]"></div>
          </div>
        </div>
      `;

      const editor = bodyEl.querySelector('#msh-lab-editor') as HTMLTextAreaElement | null;
      if (editor) {
        editor.value = labCode;
        editor.addEventListener('input', () => {
          labCode = editor.value;
          renderLabOutput();
        });
        editor.addEventListener('keydown', (e) => {
          if (e.key === 'Tab') {
            e.preventDefault();
            const start = editor.selectionStart;
            const end = editor.selectionEnd;
            editor.value = editor.value.slice(0, start) + '  ' + editor.value.slice(end);
            editor.selectionStart = editor.selectionEnd = start + 2;
            labCode = editor.value;
            renderLabOutput();
          }
        });
      }

      bodyEl.querySelectorAll('[data-lab-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          labViewMode = ((btn as HTMLElement).dataset.labMode || 'compiled') as LabViewMode;
          renderLabOutput();
        });
      });

      bodyEl.querySelector('#msh-lab-run')?.addEventListener('click', () => {
        launchMashScriptWindow(labCode, { title: 'Compiler Lab Preview' });
      });

      bodyEl.querySelector('#msh-lab-studio')?.addEventListener('click', () => {
        sendToStudio('lab_app.msh', labCode);
      });

      renderLabOutput();
    };

    const render = () => {
      updateNavStyles();
      if (activeTab === 'lessons') renderLessons();
      else if (activeTab === 'wordlets') renderWordlets();
      else if (activeTab === 'templates') renderTemplates();
      else renderLab();
    };

    navButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = (btn.dataset.learnTab || 'lessons') as LearnTab;
        render();
      });
    });

    winEl.querySelector('#msh-learn-open-studio')?.addEventListener('click', () => {
      (window as any).MashCore?.apps?.open('codeeditor');
    });

    // Store disposer on element for clean close
    (winEl as any).__disposeMshLearn = disposePreview;

    render();
    refreshIcons(winEl);
  },
  onClose() {
    const appEl = document.getElementById('msh-learn-app');
    const winEl = appEl?.closest('.os-window') as any;
    if (typeof winEl?.__disposeMshLearn === 'function') {
      winEl.__disposeMshLearn();
    }
  }
};
