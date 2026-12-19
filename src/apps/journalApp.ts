// MashOS Habit Tracker & Daily Journal App (synced via userCloudSync 'habit_journal')
import type { AppDefinition } from '../core/types.ts';
import { CLOUD_APP_STATE_EVENT, userCloudSync } from '../core/userCloudSync.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';
import { osConfirm } from '../core/osDialog.ts';

type MoodId = 'great' | 'good' | 'calm' | 'tired' | 'stressed';

interface HabitItem {
  id: string;
  name: string;
  color: string;
  createdAt: number;
}

interface JournalEntry {
  date: string; // YYYY-MM-DD
  mood: MoodId;
  text: string;
  updatedAt: number;
}

interface HabitJournalStore {
  habits: HabitItem[];
  checkins: Record<string, string[]>; // YYYY-MM-DD -> habit IDs completed
  entries: JournalEntry[];
}

const APP_ID = 'habit_journal';

const MOODS: Array<{ id: MoodId; label: string; icon: string; tone: string }> = [
  { id: 'great', label: 'Great', icon: 'sun', tone: 'text-amber-500 bg-amber-50 border-amber-200' },
  { id: 'good', label: 'Good', icon: 'smile', tone: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
  { id: 'calm', label: 'Calm', icon: 'cloud-sun', tone: 'text-sky-600 bg-sky-50 border-sky-200' },
  { id: 'tired', label: 'Tired', icon: 'moon', tone: 'text-indigo-600 bg-indigo-50 border-indigo-200' },
  { id: 'stressed', label: 'Stressed', icon: 'zap', tone: 'text-rose-600 bg-rose-50 border-rose-200' }
];

const HABIT_COLORS = ['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899', '#06b6d4'];

function getDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getLastNDays(n: number): Array<{ key: string; label: string; isToday: boolean }> {
  const days: Array<{ key: string; label: string; isToday: boolean }> = [];
  const letters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const today = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    days.push({
      key: getDateKey(dt),
      label: letters[dt.getDay()],
      isToday: i === 0
    });
  }
  return days;
}

function formatReadableDate(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  if (!y || !m || !d) return key;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

class JournalStore {
  public habits: HabitItem[] = [];
  public checkins: Record<string, string[]> = {};
  public entries: JournalEntry[] = [];
  public activeTab: 'habits' | 'journal' = 'habits';
  public selectedDate: string = getDateKey();
  public searchQuery: string = '';
  private saveTimer: any = null;
  private bound = false;

  public init() {
    this.loadFromCache();
    if (!this.bound && typeof window !== 'undefined') {
      this.bound = true;
      window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
        if ((ev as CustomEvent)?.detail?.appId === APP_ID) {
          this.loadFromCache();
          // Avoid disrupting active text entry while user types
          const root = document.getElementById('mash-journal-root');
          const active = document.activeElement;
          if (!root || (active && root.contains(active) && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT'))) {
            return;
          }
          renderJournalUI();
        }
      });
      window.addEventListener('mashos_user_changed', () => {
        this.loadFromCache();
        this.selectedDate = getDateKey();
        renderJournalUI();
      });
    }
  }

  public loadFromCache() {
    const raw = userCloudSync.getAppState<Partial<HabitJournalStore>>(APP_ID, {});
    this.habits = Array.isArray(raw?.habits) ? raw.habits.filter((h) => h && h.id && h.name) : [];
    this.checkins = raw?.checkins && typeof raw.checkins === 'object' ? { ...raw.checkins } : {};
    this.entries = Array.isArray(raw?.entries) ? raw.entries.filter((e) => e && e.date) : [];
  }

  public persist(immediate = true) {
    const payload: HabitJournalStore = {
      habits: this.habits.slice(0, 60),
      checkins: this.checkins,
      entries: this.entries.slice(0, 365)
    };
    userCloudSync.setAppState(APP_ID, payload, immediate);
  }

  public isDone(habitId: string, dateKey: string): boolean {
    const arr = this.checkins[dateKey];
    return Array.isArray(arr) && arr.includes(habitId);
  }

  public toggleDone(habitId: string, dateKey: string = getDateKey()) {
    const arr = Array.isArray(this.checkins[dateKey]) ? [...this.checkins[dateKey]] : [];
    const idx = arr.indexOf(habitId);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(habitId);
    this.checkins[dateKey] = arr;
    this.persist(true);
    renderJournalUI();
  }

  public getStreak(habitId: string): number {
    let streak = 0;
    const today = new Date();
    for (let i = 0; i < 365; i++) {
      const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const key = getDateKey(dt);
      if (this.isDone(habitId, key)) {
        streak++;
      } else if (i === 0) {
        // Still allow counting streak ending yesterday
        continue;
      } else {
        break;
      }
    }
    return streak;
  }

  public getEntry(dateKey: string): JournalEntry {
    const found = this.entries.find((e) => e.date === dateKey);
    return found || { date: dateKey, mood: 'good', text: '', updatedAt: 0 };
  }

  public upsertEntry(dateKey: string, patch: Partial<Pick<JournalEntry, 'mood' | 'text'>>, immediate = false) {
    const existing = this.entries.find((e) => e.date === dateKey);
    const now = Date.now();
    if (existing) {
      if (patch.mood !== undefined) existing.mood = patch.mood;
      if (patch.text !== undefined) existing.text = patch.text;
      existing.updatedAt = now;
    } else {
      this.entries.unshift({
        date: dateKey,
        mood: patch.mood || 'good',
        text: patch.text || '',
        updatedAt: now
      });
    }
    this.entries.sort((a, b) => b.date.localeCompare(a.date));

    if (immediate) {
      if (this.saveTimer) clearTimeout(this.saveTimer);
      this.persist(true);
      updateJournalSavedIndicator('Saved');
    } else {
      updateJournalSavedIndicator('Saving...');
      if (this.saveTimer) clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => {
        this.persist(false);
        updateJournalSavedIndicator('Saved');
      }, 450);
    }
  }
}

const store = new JournalStore();

function updateJournalSavedIndicator(label: string) {
  const el = document.getElementById('journal-save-status');
  if (el) el.textContent = label;
}

function renderHabitsView(): string {
  const days = getLastNDays(7);
  const todayKey = getDateKey();
  const completedToday = store.habits.filter((h) => store.isDone(h.id, todayKey)).length;
  const totalHabits = store.habits.length;
  const pct = totalHabits > 0 ? Math.round((completedToday / totalHabits) * 100) : 0;

  return `
    <div class="max-w-3xl mx-auto p-5 space-y-5">
      <!-- Today Summary -->
      <div class="p-4 bg-white border border-slate-200 rounded-2xl flex flex-wrap items-center justify-between gap-4">
        <div>
          <div class="text-xs font-medium text-slate-500">${escapeHTML(formatReadableDate(todayKey))}</div>
          <div class="text-lg font-bold text-slate-900 mt-0.5 tabular-nums">
            ${totalHabits > 0 ? `${completedToday} of ${totalHabits} habits done` : 'Start tracking your daily habits'}
          </div>
        </div>
        <div class="w-36 space-y-1">
          <div class="flex justify-between text-[11px] font-semibold text-slate-600 tabular-nums">
            <span>Today</span>
            <span>${pct}%</span>
          </div>
          <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
            <div class="h-full bg-emerald-500 rounded-full transition-all" style="width:${pct}%"></div>
          </div>
        </div>
      </div>

      <!-- Add Habit Form -->
      <form onsubmit="window.MashJournalCtrl.addHabit(event)" class="flex items-center gap-2">
        <input id="journal-new-habit-input" type="text" maxlength="80"
          placeholder="Add a daily habit (e.g., Read 20 mins, Drink water, Walk)..."
          class="flex-1 h-10 px-3.5 bg-white border border-slate-200 focus:border-blue-500 rounded-xl text-xs text-slate-800 outline-none transition" />
        <button type="submit"
          class="h-10 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 shrink-0">
          <i data-lucide="plus" class="w-4 h-4"></i>
          <span>Add</span>
        </button>
      </form>

      <!-- Habit Rows -->
      ${
        store.habits.length === 0
          ? `
            <div class="p-10 text-center bg-white border border-dashed border-slate-200 rounded-2xl text-slate-400 space-y-2">
              <i data-lucide="check-square" class="w-8 h-8 mx-auto text-slate-300"></i>
              <p class="text-xs font-medium text-slate-500">No habits yet</p>
              <p class="text-[11px]">Add your first habit above to start building streaks.</p>
            </div>
          `
          : `
            <div class="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
              <div class="px-4 py-2 bg-slate-50 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <span>Habit</span>
                <div class="flex items-center gap-2">
                  <div class="hidden sm:flex items-center gap-1.5 mr-3">
                    ${days.map((d) => `<span class="w-6 text-center ${d.isToday ? 'text-blue-600 font-bold' : ''}">${d.label}</span>`).join('')}
                  </div>
                  <span class="w-16 text-right">Streak</span>
                  <span class="w-7"></span>
                </div>
              </div>
              ${store.habits.map((h) => {
                const doneToday = store.isDone(h.id, todayKey);
                const streak = store.getStreak(h.id);
                return `
                  <div class="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition">
                    <button type="button" onclick="window.MashJournalCtrl.toggleHabit('${escapeHTML(h.id)}', '${todayKey}')"
                      class="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer">
                      <span class="w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition ${doneToday ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-300 bg-white hover:border-blue-400'}">
                        ${doneToday ? '<i data-lucide="check" class="w-3.5 h-3.5"></i>' : ''}
                      </span>
                      <span class="w-2 h-2 rounded-full shrink-0" style="background:${escapeHTML(h.color)}"></span>
                      <span class="text-sm truncate ${doneToday ? 'line-through text-slate-400' : 'text-slate-800 font-medium'}">${escapeHTML(h.name)}</span>
                    </button>
                    <div class="flex items-center gap-2 shrink-0">
                      <div class="hidden sm:flex items-center gap-1.5 mr-3">
                        ${days.map((d) => {
                          const ok = store.isDone(h.id, d.key);
                          return `
                            <button type="button" onclick="window.MashJournalCtrl.toggleHabit('${escapeHTML(h.id)}', '${d.key}')"
                              title="${escapeHTML(formatReadableDate(d.key))}"
                              class="w-6 h-6 rounded-md border text-[10px] font-semibold flex items-center justify-center cursor-pointer transition ${
                                ok
                                  ? 'border-transparent text-white'
                                  : d.isToday
                                    ? 'border-blue-300 bg-blue-50/60 hover:bg-blue-100/60'
                                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                              }"
                              style="${ok ? `background:${escapeHTML(h.color)}` : ''}">
                              ${ok ? '✓' : ''}
                            </button>
                          `;
                        }).join('')}
                      </div>
                      <span class="w-16 text-right text-xs font-semibold tabular-nums ${streak > 0 ? 'text-amber-600' : 'text-slate-400'}">
                        ${streak} ${streak === 1 ? 'day' : 'days'}
                      </span>
                      <button type="button" onclick="window.MashJournalCtrl.deleteHabit('${escapeHTML(h.id)}')"
                        title="Delete habit"
                        class="w-7 h-7 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 flex items-center justify-center transition cursor-pointer">
                        <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                      </button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `
      }
    </div>
  `;
}

function renderJournalView(): string {
  const entry = store.getEntry(store.selectedDate);
  const q = store.searchQuery.trim().toLowerCase();
  const pastEntries = store.entries.filter((e) => {
    if (!e.text.trim() && e.date !== store.selectedDate) return false;
    if (!q) return true;
    return e.text.toLowerCase().includes(q) || e.date.includes(q);
  });

  return `
    <div class="flex flex-1 min-h-0 overflow-hidden">
      <!-- Entry History Sidebar -->
      <aside class="w-56 shrink-0 border-r border-slate-200 bg-slate-50/80 flex flex-col overflow-hidden">
        <div class="p-2.5 border-b border-slate-200 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Entries</span>
            <button type="button" onclick="window.MashJournalCtrl.selectDate('${getDateKey()}')"
              class="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer">Today</button>
          </div>
          <input type="search" value="${escapeHTML(store.searchQuery)}"
            oninput="window.MashJournalCtrl.setSearch(this.value)"
            placeholder="Search entries..."
            class="w-full h-8 px-2.5 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-blue-500" />
        </div>
        <div class="flex-1 overflow-y-auto p-2 space-y-1">
          <input type="date" value="${escapeHTML(store.selectedDate)}"
            onchange="window.MashJournalCtrl.selectDate(this.value)"
            class="w-full h-8 px-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 mb-1.5" />
          ${pastEntries.length === 0 ? `<div class="p-3 text-center text-[11px] text-slate-400">No entries yet</div>` : ''}
          ${pastEntries.map((e) => {
            const active = e.date === store.selectedDate;
            const moodDef = MOODS.find((m) => m.id === e.mood) || MOODS[1];
            const snippet = (e.text || '').trim().slice(0, 60) || 'Empty entry';
            return `
              <button type="button" onclick="window.MashJournalCtrl.selectDate('${escapeHTML(e.date)}')"
                class="w-full text-left p-2.5 rounded-xl border transition cursor-pointer ${active ? 'bg-blue-50 border-blue-200 text-blue-950' : 'bg-white border-transparent hover:border-slate-200 text-slate-700'}">
                <div class="flex items-center justify-between gap-1">
                  <span class="text-xs font-semibold tabular-nums">${escapeHTML(e.date)}</span>
                  <i data-lucide="${moodDef.icon}" class="w-3.5 h-3.5 ${moodDef.tone.split(' ')[0]}"></i>
                </div>
                <p class="text-[11px] text-slate-500 truncate mt-0.5">${escapeHTML(snippet)}</p>
              </button>
            `;
          }).join('')}
        </div>
      </aside>

      <!-- Active Entry Editor -->
      <section class="flex-1 min-w-0 flex flex-col bg-white p-5 gap-3 overflow-y-auto">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 class="text-base font-bold text-slate-900">${escapeHTML(formatReadableDate(store.selectedDate))}</h3>
            <p class="text-[11px] text-slate-400" id="journal-save-status">Synced automatically</p>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            ${MOODS.map((m) => {
              const selected = entry.mood === m.id;
              return `
                <button type="button" onclick="window.MashJournalCtrl.setMood('${m.id}')"
                  class="px-2.5 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1 cursor-pointer transition ${selected ? m.tone + ' font-semibold shadow-xs' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}">
                  <i data-lucide="${m.icon}" class="w-3.5 h-3.5"></i>
                  <span class="hidden md:inline">${m.label}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <textarea id="journal-entry-textarea"
          oninput="window.MashJournalCtrl.updateEntryText(this.value)"
          placeholder="Write your thoughts, wins, reflections, or plan for the day..."
          class="flex-1 w-full min-h-[260px] resize-none text-sm leading-relaxed text-slate-800 placeholder-slate-400 outline-none">${escapeHTML(entry.text)}</textarea>
      </section>
    </div>
  `;
}

function renderJournalUI() {
  const root = document.getElementById('mash-journal-root');
  if (!root) return;
  root.innerHTML = `
    <header class="shrink-0 px-4 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
      <div class="flex items-center gap-2.5">
        <div class="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
          <i data-lucide="book-open" class="w-4 h-4"></i>
        </div>
        <div>
          <div class="text-sm font-bold text-slate-900 leading-tight">Habit & Journal</div>
          <div class="text-[10px] text-slate-500">Cloud-synced streaks & daily entries</div>
        </div>
      </div>
      <div class="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
        <button type="button" onclick="window.MashJournalCtrl.setTab('habits')"
          class="px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${store.activeTab === 'habits' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}">
          Habits
        </button>
        <button type="button" onclick="window.MashJournalCtrl.setTab('journal')"
          class="px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${store.activeTab === 'journal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}">
          Daily Journal
        </button>
      </div>
    </header>
    <div class="flex-1 min-h-0 flex flex-col overflow-y-auto bg-slate-50/60">
      ${store.activeTab === 'habits' ? renderHabitsView() : renderJournalView()}
    </div>
  `;
  refreshIcons(root);
}

(window as any).MashJournalCtrl = {
  setTab(tab: 'habits' | 'journal') {
    store.activeTab = tab;
    renderJournalUI();
  },
  addHabit(e: Event) {
    e.preventDefault();
    const input = document.getElementById('journal-new-habit-input') as HTMLInputElement | null;
    const name = (input?.value || '').trim();
    if (!name) return;
    const color = HABIT_COLORS[store.habits.length % HABIT_COLORS.length];
    store.habits.push({
      id: `hab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      color,
      createdAt: Date.now()
    });
    store.persist(true);
    renderJournalUI();
  },
  toggleHabit(id: string, dateKey: string) {
    store.toggleDone(id, dateKey);
  },
  async deleteHabit(id: string) {
    const h = store.habits.find((x) => x.id === id);
    if (!h) return;
    const ok = await osConfirm({
      title: 'Delete Habit?',
      message: `Remove "${h.name}" and its streak tracking?`,
      confirmText: 'Delete',
      danger: true
    });
    if (!ok) return;
    store.habits = store.habits.filter((x) => x.id !== id);
    for (const key of Object.keys(store.checkins)) {
      store.checkins[key] = (store.checkins[key] || []).filter((cid) => cid !== id);
    }
    store.persist(true);
    renderJournalUI();
  },
  selectDate(dateKey: string) {
    if (!dateKey) return;
    store.selectedDate = dateKey;
    renderJournalUI();
  },
  setSearch(val: string) {
    store.searchQuery = val;
    renderJournalUI();
  },
  setMood(mood: MoodId) {
    store.upsertEntry(store.selectedDate, { mood }, true);
    renderJournalUI();
  },
  updateEntryText(val: string) {
    store.upsertEntry(store.selectedDate, { text: val }, false);
  }
};

export const journalApp: AppDefinition = {
  id: 'journal',
  name: 'Journal',
  icon: 'book-open',
  width: '820px',
  height: '580px',
  render: () => `<div id="mash-journal-root" class="flex flex-col h-full bg-slate-50 text-slate-900 overflow-hidden"></div>`,
  onMount: () => {
    store.init();
    renderJournalUI();
  }
};
