import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import { auth, db } from '../core/firebase.ts';
import { filesystem } from '../core/filesystem.ts';
import { MASHSCRIPT_TEMPLATES, parseMashScript } from '../core/mashScriptEngine.ts';
import { launchMashScriptWindow } from './mashScriptApp.ts';
import type { AcceptedIdea, DevelopSubmission } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';

const DEVELOP_ADMIN_EMAIL = 'dmdash@admin.mos';
const MAX_MASHSCRIPT_CHARS = 32000;
const SUGGESTED_EMOJIS = ['🚀', '💡', '🎨', '⚡', '🎵', '📁', '🛡️', '📊', '🧠', '🎮', '🧭', '🔧'];

type DevelopTab = 'submit' | 'mine' | 'accepted' | 'admin';
type AdminSubTab = 'pending' | 'accepted';

export const developApp = {
  id: 'develop',
  name: 'Develop',
  icon: 'lightbulb',
  width: '900px',
  height: '620px',

  render(): string {
    return `
      <div id="develop-app-root" class="flex h-full bg-slate-950 text-slate-100 select-none overflow-hidden text-sm">
        <!-- Sidebar -->
        <aside class="w-56 shrink-0 border-r border-white/10 bg-slate-900/75 liquid-sidebar flex flex-col justify-between p-3">
          <div class="space-y-4">
            <div class="px-2 pt-1">
              <div class="flex items-center gap-2 font-semibold text-base text-white tracking-tight">
                <i data-lucide="lightbulb" class="w-5 h-5 text-amber-400 shrink-0"></i>
                <span>Develop</span>
              </div>
              <p class="text-[11px] text-slate-400 mt-0.5">Private App Suggestions</p>
            </div>

            <nav id="develop-nav-list" class="space-y-1">
              <button data-dev-tab="submit" class="dev-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium bg-amber-500/15 text-amber-200 border border-amber-500/25 cursor-pointer whitespace-nowrap shrink-0">
                <i data-lucide="send" class="w-4 h-4 shrink-0"></i>
                <span>Submit Idea</span>
              </button>
              <button data-dev-tab="mine" class="dev-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer whitespace-nowrap shrink-0">
                <i data-lucide="file-clock" class="w-4 h-4 shrink-0"></i>
                <span>My Submissions</span>
              </button>
              <button data-dev-tab="accepted" class="dev-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer whitespace-nowrap shrink-0">
                <i data-lucide="award" class="w-4 h-4 shrink-0"></i>
                <span>Accepted Ideas</span>
              </button>
              <button id="dev-admin-nav-btn" data-dev-tab="admin" class="hidden dev-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer whitespace-nowrap shrink-0">
                <i data-lucide="shield-check" class="w-4 h-4 text-emerald-400 shrink-0"></i>
                <span>Admin Review</span>
              </button>
            </nav>
          </div>

          <div class="p-3 rounded-xl border border-white/10 bg-white/[0.03] text-[11px] text-slate-400 space-y-1">
            <div class="font-medium text-slate-200">Privacy Protected</div>
            <div>Submissions are encrypted in transit and visible only to you and the MashOS reviewer.</div>
          </div>
        </aside>

        <!-- Main Pane -->
        <main id="develop-main-pane" class="flex-1 overflow-y-auto p-5 bg-slate-950/90"></main>
      </div>
    `;
  },

  onMount(winEl: HTMLElement) {
    let activeTab: DevelopTab = 'submit';
    let adminSubTab: AdminSubTab = 'pending';
    let mySubmissions: DevelopSubmission[] = [];
    let acceptedIdeas: AcceptedIdea[] = [];
    let adminPending: DevelopSubmission[] = [];
    let adminAccepted: AcceptedIdea[] = [];
    let loading = false;
    let feedback: { tone: 'success' | 'error' | 'info'; text: string } | null = null;

    let draftRealName = '';
    let draftAppName = '';
    let draftEmoji = '🚀';
    let draftDescription = '';
    let draftKind: 'idea' | 'mashscript' = 'idea';
    let draftFileName = '';
    let draftMashScript = '';

    const listMshFilesInVfs = (): Array<{ path: string; name: string }> => {
      const files: Array<{ path: string; name: string }> = [];
      const scan = (node: any, cur: string) => {
        if (!node || node.type !== 'dir' || !node.children) return;
        for (const [name, child] of Object.entries(node.children)) {
          const full = `${cur}/${name}`;
          if ((child as any).type === 'file' && name.toLowerCase().endsWith('.msh')) {
            files.push({ path: full, name });
          } else if ((child as any).type === 'dir') {
            scan(child, full);
          }
        }
      };
      scan(filesystem.getNode('Home'), 'Home');
      return files;
    };

    const currentUser = () => auth?.currentUser || null;
    const isAdminUser = () => currentUser()?.email?.toLowerCase() === DEVELOP_ADMIN_EMAIL;

    const syncAdminNavVisibility = () => {
      const btn = winEl.querySelector('#dev-admin-nav-btn');
      if (!btn) return;
      if (isAdminUser()) btn.classList.remove('hidden');
      else {
        btn.classList.add('hidden');
        if (activeTab === 'admin') activeTab = 'submit';
      }
    };

    const setTab = (tab: DevelopTab) => {
      if (tab === 'admin' && !isAdminUser()) return;
      activeTab = tab;
      winEl.querySelectorAll('.dev-nav-btn').forEach((btn) => {
        const isCurrent = (btn as HTMLElement).dataset.devTab === tab;
        btn.className = isCurrent
          ? 'dev-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium bg-amber-500/15 text-amber-200 border border-amber-500/25 cursor-pointer whitespace-nowrap shrink-0'
          : 'dev-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer whitespace-nowrap shrink-0';
        if ((btn as HTMLElement).id === 'dev-admin-nav-btn' && !isAdminUser()) {
          btn.classList.add('hidden');
        }
      });
      void loadTabDataAndRender();
    };

    const loadTabDataAndRender = async () => {
      syncAdminNavVisibility();
      const user = currentUser();

      if (user && db) {
        const fsDb = db;
        loading = true;
        renderPane();
        try {
          if (activeTab === 'mine') {
            const q = query(
              collection(fsDb, 'develop_submissions'),
              where('authorUid', '==', user.uid),
              orderBy('createdAt', 'desc')
            );
            const snap = await getDocs(q).catch(async () => {
              // Fallback without composite index requirement
              return await getDocs(query(collection(fsDb, 'develop_submissions'), where('authorUid', '==', user.uid)));
            });
            mySubmissions = snap.docs
              .map((d) => d.data() as DevelopSubmission)
              .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
          } else if (activeTab === 'accepted') {
            const q = query(collection(db, 'accepted_ideas'), where('isPublic', '==', true));
            const snap = await getDocs(q);
            acceptedIdeas = snap.docs
              .map((d) => d.data() as AcceptedIdea)
              .sort((a, b) => (b.acceptedAt || 0) - (a.acceptedAt || 0));
          } else if (activeTab === 'admin' && isAdminUser()) {
            const pendingQ = query(collection(db, 'develop_submissions'), where('status', '==', 'pending'));
            const pendingSnap = await getDocs(pendingQ);
            adminPending = pendingSnap.docs
              .map((d) => d.data() as DevelopSubmission)
              .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

            const accQ = query(collection(db, 'accepted_ideas'), where('isPublic', '==', true));
            const accSnap = await getDocs(accQ);
            adminAccepted = accSnap.docs
              .map((d) => d.data() as AcceptedIdea)
              .sort((a, b) => (b.acceptedAt || 0) - (a.acceptedAt || 0));
          }
        } catch (err: any) {
          feedback = { tone: 'error', text: err?.message || 'Could not load submissions from Firestore.' };
        } finally {
          loading = false;
        }
      }
      renderPane();
    };

    const handleSubmitIdea = async () => {
      const user = currentUser();
      if (!user || !db) {
        feedback = { tone: 'error', text: 'Sign in with a MashOS Cloud account before submitting an idea.' };
        renderPane();
        return;
      }

      const realName = draftRealName.trim();
      const appName = draftAppName.trim();
      const emoji = draftEmoji.trim() || '🚀';
      const description = draftDescription.trim();
      const isMsh = draftKind === 'mashscript';
      const cleanFileName = draftFileName.trim();
      const cleanScript = draftMashScript.trim();

      if (realName.length < 2 || realName.length > 120) {
        feedback = { tone: 'error', text: 'Please enter your real name (2–120 characters) for contributor credit.' };
        renderPane();
        return;
      }
      if (appName.length < 2 || appName.length > 120) {
        feedback = { tone: 'error', text: 'Please enter an application name (2–120 characters).' };
        renderPane();
        return;
      }
      if (emoji.length < 1 || emoji.length > 32) {
        feedback = { tone: 'error', text: 'Please choose an emoji logo for your application.' };
        renderPane();
        return;
      }
      if (description.length < 10 || description.length > 4000) {
        feedback = { tone: 'error', text: 'Please provide a detailed application description (at least 10 characters).' };
        renderPane();
        return;
      }
      if (isMsh) {
        if (!cleanFileName || !cleanFileName.toLowerCase().endsWith('.msh') || cleanFileName.length > 120) {
          feedback = { tone: 'error', text: 'Please provide a valid .msh file name (e.g. my_app.msh).' };
          renderPane();
          return;
        }
        if (cleanScript.length < 10 || cleanScript.length > MAX_MASHSCRIPT_CHARS) {
          feedback = { tone: 'error', text: `MashScript source must be between 10 and ${MAX_MASHSCRIPT_CHARS.toLocaleString()} characters.` };
          renderPane();
          return;
        }
        const parsed = parseMashScript(cleanScript);
        const firstErr = parsed.diagnostics.find((d) => d.level === 'error');
        if (firstErr) {
          feedback = { tone: 'error', text: `Fix MashScript error before submitting — Line ${firstErr.line}: ${firstErr.message}` };
          renderPane();
          return;
        }
      }

      const now = Date.now();
      const id = `sub_${now}_${Math.random().toString(36).slice(2, 8)}`;
      const payload: DevelopSubmission = {
        id,
        authorUid: user.uid,
        realName,
        appName,
        emoji,
        description,
        submissionKind: draftKind,
        ...(isMsh ? { fileName: cleanFileName, mashScript: cleanScript } : {}),
        status: 'pending',
        createdAt: now,
        updatedAt: now
      };

      try {
        await setDoc(doc(db, 'develop_submissions', id), payload);
        draftRealName = '';
        draftAppName = '';
        draftEmoji = '🚀';
        draftDescription = '';
        draftFileName = '';
        draftMashScript = '';
        draftKind = 'idea';
        feedback = { tone: 'success', text: `Submitted "${appName}" privately for review.` };
        setTab('mine');
      } catch (err: any) {
        feedback = { tone: 'error', text: err?.message || 'Submission failed. Verify your connection and permissions.' };
        renderPane();
      }
    };

    const handleAdminDecision = async (sub: DevelopSubmission, decision: 'accepted' | 'rejected') => {
      const user = currentUser();
      if (!user || !db || !isAdminUser()) {
        feedback = { tone: 'error', text: 'Exclusive administrator credentials required.' };
        renderPane();
        return;
      }

      const now = Date.now();
      try {
        if (decision === 'accepted') {
          const batch = writeBatch(db);
          batch.update(doc(db, 'develop_submissions', sub.id), {
            status: 'accepted',
            reviewedAt: now,
            reviewedBy: user.uid,
            updatedAt: now
          });
          batch.set(doc(db, 'accepted_ideas', sub.id), {
            id: sub.id,
            submissionId: sub.id,
            contributorName: sub.realName,
            appName: sub.appName,
            emoji: sub.emoji,
            description: sub.description,
            submissionKind: sub.submissionKind === 'mashscript' ? 'mashscript' : 'idea',
            ...(sub.submissionKind === 'mashscript' && sub.fileName && sub.mashScript
              ? { fileName: sub.fileName, mashScript: sub.mashScript }
              : {}),
            isPublic: true,
            acceptedAt: now,
            updatedAt: now
          });
          await batch.commit();
          feedback = { tone: 'success', text: `Accepted "${sub.appName}" and published contributor credit to ${sub.realName}.` };
        } else {
          await updateDoc(doc(db, 'develop_submissions', sub.id), {
            status: 'rejected',
            reviewedAt: now,
            reviewedBy: user.uid,
            updatedAt: now
          });
          feedback = { tone: 'info', text: `Rejected "${sub.appName}". It remains private to the submitter.` };
        }
        await loadTabDataAndRender();
      } catch (err: any) {
        feedback = { tone: 'error', text: err?.message || 'Review update rejected by security rules.' };
        renderPane();
      }
    };

    const handleWithdrawPending = async (subId: string) => {
      if (!db || !currentUser()) return;
      try {
        await deleteDoc(doc(db, 'develop_submissions', subId));
        feedback = { tone: 'info', text: 'Withdrew pending submission.' };
        await loadTabDataAndRender();
      } catch (err: any) {
        feedback = { tone: 'error', text: err?.message || 'Could not withdraw submission.' };
        renderPane();
      }
    };

    const handleAdminDeletePending = async (sub: DevelopSubmission) => {
      if (!db || !isAdminUser()) {
        feedback = { tone: 'error', text: 'Exclusive administrator credentials required.' };
        renderPane();
        return;
      }
      try {
        await deleteDoc(doc(db, 'develop_submissions', sub.id));
        feedback = { tone: 'info', text: `Deleted pending submission "${sub.appName}".` };
        await loadTabDataAndRender();
      } catch (err: any) {
        feedback = { tone: 'error', text: err?.message || 'Could not delete submission.' };
        renderPane();
      }
    };

    const handleAdminDeleteAccepted = async (idea: AcceptedIdea) => {
      if (!db || !isAdminUser()) {
        feedback = { tone: 'error', text: 'Exclusive administrator credentials required.' };
        renderPane();
        return;
      }
      try {
        await deleteDoc(doc(db, 'accepted_ideas', idea.id));
        if (idea.submissionId) {
          await deleteDoc(doc(db, 'develop_submissions', idea.submissionId)).catch(() => {});
        }
        feedback = { tone: 'info', text: `Removed "${idea.appName}" from Accepted Ideas.` };
        await loadTabDataAndRender();
      } catch (err: any) {
        feedback = { tone: 'error', text: err?.message || 'Could not delete accepted idea.' };
        renderPane();
      }
    };

    const renderPane = () => {
      syncAdminNavVisibility();
      const main = winEl.querySelector('#develop-main-pane') as HTMLElement | null;
      if (!main) return;
      const user = currentUser();

      const bannerHtml = feedback
        ? `<div class="mb-4 px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between ${
            feedback.tone === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : feedback.tone === 'error'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                : 'bg-sky-500/10 border-sky-500/30 text-sky-200'
          }"><span>${escapeHTML(feedback.text)}</span><button type="button" id="dev-dismiss-feedback" class="text-slate-400 hover:text-white cursor-pointer ml-3">Dismiss</button></div>`
        : '';

      if (!user) {
        main.innerHTML = `
          ${bannerHtml}
          <div class="p-8 rounded-2xl border border-white/10 bg-slate-900/60 text-center space-y-3 max-w-lg mx-auto mt-6">
            <div class="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-300 flex items-center justify-center mx-auto">
              <i data-lucide="lock" class="w-5 h-5"></i>
            </div>
            <h2 class="text-base font-semibold text-white">Cloud Sign-In Required</h2>
            <p class="text-xs text-slate-400 leading-relaxed">
              Develop enforces per-user private submissions and contributor attribution via Firebase Authentication. Sign in to your MashOS Cloud account to submit ideas or view your submissions.
            </p>
          </div>
        `;
        refreshIcons(main);
        return;
      }

      if (activeTab === 'submit') {
        const mshFiles = listMshFilesInVfs();
        const mshParsed = draftKind === 'mashscript' && draftMashScript.trim() ? parseMashScript(draftMashScript) : null;
        const mshErrors = mshParsed ? mshParsed.diagnostics.filter((d) => d.level === 'error').length : 0;

        main.innerHTML = `
          ${bannerHtml}
          <div class="max-w-2xl space-y-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 class="text-lg font-semibold text-white">Submit to MashOS</h1>
                <p class="text-xs text-slate-400">Share an app idea or attach a runnable MashScript (.msh) application.</p>
              </div>
              <div class="flex items-center gap-1 p-1 bg-slate-900 border border-white/10 rounded-lg shrink-0">
                <button type="button" data-draft-kind="idea"
                  class="px-3 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${draftKind === 'idea' ? 'bg-amber-400 text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'}">
                  App Idea
                </button>
                <button type="button" data-draft-kind="mashscript"
                  class="px-3 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${draftKind === 'mashscript' ? 'bg-emerald-500 text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'}">
                  MashScript (.msh)
                </button>
              </div>
            </div>

            <div class="p-5 rounded-2xl border border-white/10 bg-slate-900/60 space-y-4">
              <div>
                <label class="block text-xs font-medium text-slate-300 mb-1">1. Real Name * <span class="text-slate-400 font-normal">(used for public contributor credit if accepted)</span></label>
                <input id="dev-real-name" type="text" maxlength="120" value="${escapeHTML(draftRealName)}" placeholder="Enter your full real name" class="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:border-amber-400 outline-none" />
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div class="sm:col-span-2">
                  <label class="block text-xs font-medium text-slate-300 mb-1">2. Application Name *</label>
                  <input id="dev-app-name" type="text" maxlength="120" value="${escapeHTML(draftAppName)}" placeholder="e.g. Budget Tracker" class="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:border-amber-400 outline-none" />
                </div>
                <div>
                  <label class="block text-xs font-medium text-slate-300 mb-1">3. Emoji Logo *</label>
                  <input id="dev-emoji-input" type="text" maxlength="32" value="${escapeHTML(draftEmoji)}" class="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-center text-base text-white focus:border-amber-400 outline-none" />
                </div>
              </div>

              <div class="flex flex-wrap gap-1.5">
                ${SUGGESTED_EMOJIS.map((em) => `
                  <button type="button" data-pick-emoji="${escapeHTML(em)}" class="dev-emoji-pick w-8 h-8 rounded-lg border text-base flex items-center justify-center cursor-pointer ${draftEmoji === em ? 'bg-amber-500/20 border-amber-400/50' : 'bg-slate-950 border-white/10 hover:bg-white/5'}">${escapeHTML(em)}</button>
                `).join('')}
              </div>

              <div>
                <label class="block text-xs font-medium text-slate-300 mb-1">4. Detailed Application Description *</label>
                <textarea id="dev-description" rows="${draftKind === 'mashscript' ? 3 : 6}" maxlength="4000" placeholder="Describe what your app does and why MashOS users would enjoy it..." class="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2.5 text-xs text-white focus:border-amber-400 outline-none resize-y leading-relaxed">${escapeHTML(draftDescription)}</textarea>
              </div>

              ${draftKind === 'mashscript' ? `
                <div class="pt-2 border-t border-white/10 space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <label class="text-xs font-medium text-emerald-300">5. Attach MashScript (.msh) App *</label>
                    <div class="flex items-center gap-2">
                      ${mshFiles.length > 0 ? `
                        <select id="dev-msh-picker" class="bg-slate-950 border border-white/15 rounded-lg px-2 py-1 text-[11px] text-slate-200 outline-none cursor-pointer">
                          <option value="">Pick from Files...</option>
                          ${mshFiles.map((f) => `<option value="${escapeHTML(f.path)}">${escapeHTML(f.name)} (${escapeHTML(f.path)})</option>`).join('')}
                        </select>
                      ` : ''}
                      <button type="button" id="dev-msh-sample-btn" class="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-slate-200 cursor-pointer whitespace-nowrap">Load Sample</button>
                      <button type="button" id="dev-msh-test-btn" class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white cursor-pointer whitespace-nowrap">Test Run</button>
                    </div>
                  </div>
                  <input id="dev-msh-filename" type="text" maxlength="120" value="${escapeHTML(draftFileName)}" placeholder="e.g. hello_world.msh" class="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white focus:border-emerald-400 outline-none" />
                  <textarea id="dev-msh-code" rows="8" maxlength="${MAX_MASHSCRIPT_CHARS}" spellcheck="false" placeholder='create window "My App"&#10;set window size 460 320&#10;add text "Hello MashOS!"&#10;add button "Save"' class="w-full bg-slate-950 border border-white/15 rounded-xl px-3 py-2.5 text-[11px] font-mono text-emerald-200 focus:border-emerald-400 outline-none resize-y leading-relaxed">${escapeHTML(draftMashScript)}</textarea>
                  <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
                    <span id="dev-msh-status">${mshParsed ? `${mshParsed.commandCount} commands · ${mshErrors} errors` : 'No code attached yet'}</span>
                    <span>${draftMashScript.length.toLocaleString()} / ${MAX_MASHSCRIPT_CHARS.toLocaleString()} chars</span>
                  </div>
                </div>
              ` : ''}

              <div class="flex items-center justify-between pt-1">
                <span class="text-[11px] text-slate-400">Private submission · Only you &amp; admin can view pending/rejected items</span>
                <button type="button" id="dev-submit-btn" class="px-5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap">
                  ${draftKind === 'mashscript' ? 'Submit MashScript App' : 'Submit Suggestion'}
                </button>
              </div>
            </div>
          </div>
        `;
      } else if (activeTab === 'mine') {
        main.innerHTML = `
          ${bannerHtml}
          <div class="flex items-center justify-between mb-4">
            <div>
              <h1 class="text-lg font-semibold text-white">My Submissions</h1>
              <p class="text-xs text-slate-400">Only your own submitted application suggestions are visible here.</p>
            </div>
            <button type="button" id="dev-refresh-btn" class="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 cursor-pointer">Refresh</button>
          </div>

          ${loading ? `<div class="text-xs text-slate-400 py-8 text-center">Loading your submissions...</div>` : mySubmissions.length === 0 ? `
            <div class="p-8 rounded-2xl border border-white/10 bg-slate-900/50 text-center space-y-2">
              <div class="text-sm font-medium text-white">You have not submitted any ideas yet</div>
              <button type="button" id="dev-go-submit" class="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold cursor-pointer">Submit Your First Idea</button>
            </div>
          ` : `
            <div class="space-y-3">
              ${mySubmissions.map((s) => {
                const statusColor = s.status === 'accepted' ? 'text-emerald-400' : s.status === 'rejected' ? 'text-rose-400' : 'text-amber-300';
                const statusText = s.status === 'accepted' ? 'Accepted' : s.status === 'rejected' ? 'Rejected' : 'Pending Review';
                return `
                  <div class="p-4 rounded-2xl border border-white/10 bg-slate-900/60 space-y-2">
                    <div class="flex items-start justify-between gap-3">
                      <div class="flex items-center gap-3 min-w-0">
                        <div class="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-xl shrink-0">${escapeHTML(s.emoji)}</div>
                        <div class="min-w-0">
                          <div class="font-semibold text-sm text-white truncate">${escapeHTML(s.appName)}</div>
                          <div class="text-[11px] text-slate-400 tabular-nums">Submitted by ${escapeHTML(s.realName)} · ${new Date(s.createdAt).toLocaleDateString()}${s.submissionKind === 'mashscript' && s.fileName ? ` · ${escapeHTML(s.fileName)}` : ''}</div>
                        </div>
                      </div>
                      <div class="flex items-center gap-2 shrink-0">
                        ${s.submissionKind === 'mashscript' && s.mashScript ? `<button type="button" data-run-mine-idx="${mySubmissions.indexOf(s)}" class="dev-run-mine-btn px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer">Run</button>` : ''}
                        <span class="text-xs font-semibold ${statusColor}">${statusText}</span>
                        ${s.status === 'pending' ? `<button type="button" data-withdraw-id="${escapeHTML(s.id)}" class="dev-withdraw-btn px-2.5 py-1 rounded-lg bg-white/5 hover:bg-rose-500/15 border border-white/10 text-[11px] text-slate-300 hover:text-rose-300 cursor-pointer">Withdraw</button>` : ''}
                      </div>
                    </div>
                    <p class="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">${escapeHTML(s.description)}</p>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        `;
      } else if (activeTab === 'accepted') {
        main.innerHTML = `
          ${bannerHtml}
          <div class="flex items-center justify-between mb-4">
            <div>
              <h1 class="text-lg font-semibold text-white">Accepted Apps &amp; Ideas</h1>
              <p class="text-xs text-slate-400">Community-submitted MashScript apps and ideas approved with contributor credit.</p>
            </div>
            <button type="button" id="dev-refresh-btn" class="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 cursor-pointer">Refresh</button>
          </div>

          ${loading ? `<div class="text-xs text-slate-400 py-8 text-center">Loading accepted ideas...</div>` : acceptedIdeas.length === 0 ? `
            <div class="p-8 rounded-2xl border border-white/10 bg-slate-900/50 text-center text-xs text-slate-400">
              No accepted ideas have been published yet.
            </div>
          ` : `
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              ${acceptedIdeas.map((idea, idx) => `
                <article class="p-4 rounded-2xl border border-emerald-500/20 bg-slate-900/60 space-y-2.5">
                  <div class="flex items-center justify-between gap-3">
                    <div class="flex items-center gap-3 min-w-0">
                      <div class="w-11 h-11 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-2xl shrink-0">${escapeHTML(idea.emoji)}</div>
                      <div class="min-w-0">
                        <h3 class="font-semibold text-sm text-white truncate">${escapeHTML(idea.appName)}</h3>
                        <div class="text-[11px] text-emerald-300">Credited to ${escapeHTML(idea.contributorName)}${idea.submissionKind === 'mashscript' && idea.fileName ? ` · ${escapeHTML(idea.fileName)}` : ''}</div>
                      </div>
                    </div>
                    ${idea.submissionKind === 'mashscript' && idea.mashScript ? `
                      <button type="button" data-run-accepted-idx="${idx}" class="dev-run-accepted-btn px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap">
                        Run App
                      </button>
                    ` : ''}
                  </div>
                  <p class="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">${escapeHTML(idea.description)}</p>
                  <div class="text-[11px] text-slate-500 tabular-nums">Accepted ${new Date(idea.acceptedAt).toLocaleDateString()}</div>
                </article>
              `).join('')}
            </div>
          `}
        `;
      } else if (activeTab === 'admin' && isAdminUser()) {
        main.innerHTML = `
          ${bannerHtml}
          <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h1 class="text-lg font-semibold text-white">Develop Admin Dashboard</h1>
              <p class="text-xs text-emerald-300">Signed in as exclusive administrator (${escapeHTML(DEVELOP_ADMIN_EMAIL)})</p>
            </div>
            <button type="button" id="dev-refresh-btn" class="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 cursor-pointer">Refresh Queue</button>
          </div>

          <div class="flex items-center gap-2 border-b border-white/10 pb-3 mb-4">
            <button type="button" data-admin-sub="pending" class="dev-admin-sub-btn px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${adminSubTab === 'pending' ? 'bg-amber-500/20 text-amber-200 border border-amber-500/35' : 'bg-white/5 text-slate-300 hover:bg-white/10'}">
              Pending Apps (${adminPending.length})
            </button>
            <button type="button" data-admin-sub="accepted" class="dev-admin-sub-btn px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${adminSubTab === 'accepted' ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/35' : 'bg-white/5 text-slate-300 hover:bg-white/10'}">
              Accepted Ideas (${adminAccepted.length})
            </button>
          </div>

          ${loading ? `<div class="text-xs text-slate-400 py-8 text-center">Loading review queue...</div>` : adminSubTab === 'pending' ? (
            adminPending.length === 0 ? `
              <div class="p-8 rounded-2xl border border-white/10 bg-slate-900/50 text-center text-xs text-slate-400">
                Pending review queue is empty.
              </div>
            ` : `
              <div class="space-y-3">
                ${adminPending.map((s, idx) => `
                  <div class="p-4 rounded-2xl border border-white/10 bg-slate-900/60 space-y-3">
                    <div class="flex flex-wrap items-start justify-between gap-3">
                      <div class="flex items-center gap-3 min-w-0">
                        <div class="w-11 h-11 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-2xl shrink-0">${escapeHTML(s.emoji)}</div>
                        <div class="min-w-0">
                          <div class="font-semibold text-sm text-white truncate">${escapeHTML(s.appName)}</div>
                          <div class="text-xs text-amber-300">Creator Real Name: ${escapeHTML(s.realName)}${s.submissionKind === 'mashscript' && s.fileName ? ` · MashScript: ${escapeHTML(s.fileName)}` : ''}</div>
                          <div class="text-[11px] text-slate-400 tabular-nums">Submitted: ${new Date(s.createdAt).toLocaleString()}</div>
                        </div>
                      </div>
                      <div class="flex items-center gap-2 shrink-0">
                        ${s.submissionKind === 'mashscript' && s.mashScript ? `<button type="button" data-admin-run-pending="${idx}" class="dev-run-pending-btn px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer">Run Preview</button>` : ''}
                        <button type="button" data-admin-accept="${idx}" class="dev-accept-btn px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer">Accept</button>
                        <button type="button" data-admin-reject="${idx}" class="dev-reject-btn px-3.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-semibold cursor-pointer">Reject</button>
                        <button type="button" data-admin-del-pending="${idx}" class="dev-del-pending-btn px-3 py-1.5 rounded-lg bg-white/5 hover:bg-rose-500/15 border border-white/10 text-slate-300 hover:text-rose-300 text-xs cursor-pointer">Delete</button>
                      </div>
                    </div>
                    <p class="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap p-3 rounded-xl bg-slate-950/70 border border-white/5">${escapeHTML(s.description)}</p>
                  </div>
                `).join('')}
              </div>
            `
          ) : (
            adminAccepted.length === 0 ? `
              <div class="p-8 rounded-2xl border border-white/10 bg-slate-900/50 text-center text-xs text-slate-400">
                No accepted ideas yet.
              </div>
            ` : `
              <div class="space-y-3">
                ${adminAccepted.map((idea, idx) => `
                  <div class="p-4 rounded-2xl border border-emerald-500/25 bg-slate-900/60 space-y-2">
                    <div class="flex items-center justify-between gap-3">
                      <div class="flex items-center gap-3 min-w-0">
                        <div class="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-xl shrink-0">${escapeHTML(idea.emoji)}</div>
                        <div class="min-w-0">
                          <div class="font-semibold text-sm text-white truncate">${escapeHTML(idea.appName)}</div>
                          <div class="text-xs text-emerald-300">Contributor: ${escapeHTML(idea.contributorName)}</div>
                        </div>
                      </div>
                      <div class="flex items-center gap-3 shrink-0">
                        <span class="text-[11px] text-slate-400 tabular-nums">${new Date(idea.acceptedAt).toLocaleDateString()}</span>
                        <button type="button" data-admin-del-accepted="${idx}" class="dev-del-accepted-btn px-2.5 py-1 rounded-lg bg-white/5 hover:bg-rose-500/15 border border-white/10 text-[11px] text-slate-300 hover:text-rose-300 cursor-pointer">Delete</button>
                      </div>
                    </div>
                    <p class="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">${escapeHTML(idea.description)}</p>
                  </div>
                `).join('')}
              </div>
            `
          )}
        `;
      }

      refreshIcons(main);
      bindPaneEvents();
    };

    const bindPaneEvents = () => {
      winEl.querySelector('#dev-dismiss-feedback')?.addEventListener('click', () => {
        feedback = null;
        renderPane();
      });

      winEl.querySelector('#dev-real-name')?.addEventListener('input', (e) => {
        draftRealName = (e.target as HTMLInputElement).value;
      });
      winEl.querySelector('#dev-app-name')?.addEventListener('input', (e) => {
        draftAppName = (e.target as HTMLInputElement).value;
      });
      winEl.querySelector('#dev-emoji-input')?.addEventListener('input', (e) => {
        draftEmoji = (e.target as HTMLInputElement).value;
      });
      winEl.querySelector('#dev-description')?.addEventListener('input', (e) => {
        draftDescription = (e.target as HTMLTextAreaElement).value;
      });

      winEl.querySelectorAll('.dev-emoji-pick').forEach((btn) => {
        btn.addEventListener('click', () => {
          draftEmoji = (btn as HTMLElement).dataset.pickEmoji || '🚀';
          renderPane();
        });
      });

      winEl.querySelectorAll('[data-draft-kind]').forEach((btn) => {
        btn.addEventListener('click', () => {
          draftKind = (btn as HTMLElement).dataset.draftKind === 'mashscript' ? 'mashscript' : 'idea';
          renderPane();
        });
      });

      winEl.querySelector('#dev-msh-filename')?.addEventListener('input', (e) => {
        draftFileName = (e.target as HTMLInputElement).value;
      });
      winEl.querySelector('#dev-msh-code')?.addEventListener('input', (e) => {
        draftMashScript = (e.target as HTMLTextAreaElement).value;
        const st = winEl.querySelector('#dev-msh-status');
        if (st) {
          if (!draftMashScript.trim()) st.textContent = 'No code attached yet';
          else {
            const p = parseMashScript(draftMashScript);
            const errs = p.diagnostics.filter((d) => d.level === 'error').length;
            st.textContent = `${p.commandCount} commands · ${errs} errors`;
          }
        }
      });
      winEl.querySelector('#dev-msh-picker')?.addEventListener('change', async (e) => {
        const path = (e.target as HTMLSelectElement).value;
        if (!path) return;
        const content = await filesystem.ensureFileContent(path);
        draftFileName = path.split('/').pop() || 'app.msh';
        draftMashScript = (content || '').slice(0, MAX_MASHSCRIPT_CHARS);
        renderPane();
      });
      winEl.querySelector('#dev-msh-sample-btn')?.addEventListener('click', () => {
        const tpl = MASHSCRIPT_TEMPLATES.hello;
        draftFileName = tpl.name;
        draftMashScript = tpl.code;
        if (!draftAppName.trim()) draftAppName = tpl.title;
        renderPane();
      });
      winEl.querySelector('#dev-msh-test-btn')?.addEventListener('click', () => {
        if (!draftMashScript.trim()) {
          feedback = { tone: 'error', text: 'Attach or write some MashScript code before running a test.' };
          renderPane();
          return;
        }
        launchMashScriptWindow(draftMashScript, {
          title: draftAppName.trim() || draftFileName.trim() || 'MashScript Preview',
          fileName: draftFileName.trim() || 'preview.msh'
        });
      });

      winEl.querySelector('#dev-submit-btn')?.addEventListener('click', () => {
        void handleSubmitIdea();
      });

      winEl.querySelector('#dev-refresh-btn')?.addEventListener('click', () => {
        void loadTabDataAndRender();
      });

      winEl.querySelector('#dev-go-submit')?.addEventListener('click', () => setTab('submit'));

      winEl.querySelectorAll('.dev-run-mine-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.runMineIdx);
          const s = mySubmissions[idx];
          if (s?.mashScript) {
            launchMashScriptWindow(s.mashScript, { title: s.appName, fileName: s.fileName, author: s.realName });
          }
        });
      });

      winEl.querySelectorAll('.dev-run-accepted-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.runAcceptedIdx);
          const idea = acceptedIdeas[idx];
          if (idea?.mashScript) {
            launchMashScriptWindow(idea.mashScript, { title: idea.appName, fileName: idea.fileName, author: idea.contributorName });
          }
        });
      });

      winEl.querySelectorAll('.dev-run-pending-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.adminRunPending);
          const s = adminPending[idx];
          if (s?.mashScript) {
            launchMashScriptWindow(s.mashScript, { title: s.appName, fileName: s.fileName, author: s.realName });
          }
        });
      });

      winEl.querySelectorAll('.dev-withdraw-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = (btn as HTMLElement).dataset.withdrawId || '';
          void handleWithdrawPending(id);
        });
      });

      winEl.querySelectorAll('.dev-admin-sub-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          adminSubTab = (btn as HTMLElement).dataset.adminSub as AdminSubTab;
          renderPane();
        });
      });

      winEl.querySelectorAll('.dev-accept-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.adminAccept);
          if (adminPending[idx]) void handleAdminDecision(adminPending[idx], 'accepted');
        });
      });

      winEl.querySelectorAll('.dev-reject-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.adminReject);
          if (adminPending[idx]) void handleAdminDecision(adminPending[idx], 'rejected');
        });
      });

      winEl.querySelectorAll('.dev-del-pending-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.adminDelPending);
          if (adminPending[idx]) void handleAdminDeletePending(adminPending[idx]);
        });
      });

      winEl.querySelectorAll('.dev-del-accepted-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.adminDelAccepted);
          if (adminAccepted[idx]) void handleAdminDeleteAccepted(adminAccepted[idx]);
        });
      });
    };

    winEl.querySelectorAll('.dev-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        feedback = null;
        setTab((btn as HTMLElement).dataset.devTab as DevelopTab);
      });
    });

    const onUserChange = () => {
      feedback = null;
      void loadTabDataAndRender();
    };
    window.addEventListener('mashos_user_changed', onUserChange);

    renderPane();
  }
};
