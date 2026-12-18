import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from '../core/firebase.ts';
import { filesystem } from '../core/filesystem.ts';
import { osAlert } from '../core/osDialog.ts';
import type { AppDefinition, CalendarEvent } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';

function defaultCalendarEvents(): CalendarEvent[] {
  const todayStr = new Date().toISOString().split('T')[0];
  return [
    {
      id: 'ev1',
      title: 'MashOS v1.8.0 Release',
      date: todayStr,
      time: '09:00 AM',
      description: 'Release cloud filesystem and window manager.',
      color: 'bg-blue-500'
    },
    {
      id: 'ev2',
      title: 'Productivity Suite Demo',
      date: todayStr,
      time: '02:00 PM',
      description: 'Testing Docs, Slides, and Spreadsheets.',
      color: 'bg-emerald-500'
    }
  ];
}

const calendarEventsByUser = new Map<string, CalendarEvent[]>();
const calendarDeletedByUser = new Map<string, Set<string>>();

if (typeof window !== 'undefined') {
  window.addEventListener('mashos_before_logout', () => {
    calendarEventsByUser.clear();
    calendarDeletedByUser.clear();
  });
}

export function getSyncedCalendarEvents(): CalendarEvent[] {
  const key = filesystem.getUserKey();
  if (!calendarEventsByUser.has(key)) {
    calendarEventsByUser.set(key, defaultCalendarEvents());
  }
  return [...(calendarEventsByUser.get(key) || [])];
}

export async function syncCalendarCloudNow(): Promise<CalendarEvent[]> {
  const userKey = filesystem.getUserKey();
  const uid = auth?.currentUser?.uid;
  if (!calendarEventsByUser.has(userKey)) {
    calendarEventsByUser.set(userKey, defaultCalendarEvents());
  }
  if (!db || !uid) return getSyncedCalendarEvents();
  try {
    const docRef = doc(db, 'users', uid, 'app_calendar', 'main');
    const snap = await getDoc(docRef);
    const deletedSet = calendarDeletedByUser.get(userKey) || new Set<string>();
    const currentList = calendarEventsByUser.get(userKey) || [];
    if (snap.exists()) {
      const data = snap.data();
      if (Array.isArray(data.deletedIds)) {
        data.deletedIds.forEach((id: string) => deletedSet.add(id));
        calendarDeletedByUser.set(userKey, deletedSet);
      }
      if (Array.isArray(data.events)) {
        const merged = new Map<string, CalendarEvent>();
        for (const ev of currentList) {
          if (!deletedSet.has(ev.id)) merged.set(ev.id, ev);
        }
        for (const re of data.events as CalendarEvent[]) {
          if (re && !deletedSet.has(re.id)) merged.set(re.id, re);
        }
        calendarEventsByUser.set(userKey, Array.from(merged.values()));
      }
    }
  } catch { /* ignore */ }
  return getSyncedCalendarEvents();
}

export async function persistCalendarCloudNow(events: CalendarEvent[], deletedIds?: string[]): Promise<void> {
  const userKey = filesystem.getUserKey();
  const deletedSet = calendarDeletedByUser.get(userKey) || new Set<string>();
  if (deletedIds) deletedIds.forEach(id => deletedSet.add(id));
  calendarDeletedByUser.set(userKey, deletedSet);
  const clean = events.filter(ev => !deletedSet.has(ev.id));
  calendarEventsByUser.set(userKey, clean);
  const uid = auth?.currentUser?.uid;
  if (db && uid) {
    try {
      await setDoc(doc(db, 'users', uid, 'app_calendar', 'main'), {
        ownerUid: uid,
        events: clean.slice(0, 300),
        deletedIds: Array.from(deletedSet).slice(-300),
        updatedAt: Date.now()
      }, { merge: true });
    } catch { /* ignore */ }
  }
  if ((window as any).MashCalendarCtrl) {
    (window as any).MashCalendarCtrl.events = [...clean];
    (window as any).MashCalendarCtrl.renderCalendar?.();
    (window as any).MashCalendarCtrl.renderSelectedDayEvents?.();
  }
}

export function addSyncedCalendarEvent(input: { title: string; date?: string; time?: string; description?: string; color?: string }): CalendarEvent {
  const events = getSyncedCalendarEvents();
  const ev: CalendarEvent = {
    id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    title: (input.title || 'Event').trim(),
    date: input.date || new Date().toISOString().split('T')[0],
    time: input.time || '09:00 AM',
    description: input.description || '',
    color: input.color || 'bg-blue-500'
  };
  events.push(ev);
  void persistCalendarCloudNow(events);
  return ev;
}

export function removeSyncedCalendarEventsByTitle(titleQuery: string): number {
  const q = (titleQuery || '').toLowerCase().trim();
  if (!q) return 0;
  const events = getSyncedCalendarEvents();
  const removedIds: string[] = [];
  const kept = events.filter(ev => {
    const match = ev.title.toLowerCase().includes(q);
    if (match) removedIds.push(ev.id);
    return !match;
  });
  if (removedIds.length > 0) {
    void persistCalendarCloudNow(kept, removedIds);
  }
  return removedIds.length;
}

if (typeof window !== 'undefined') {
  window.addEventListener('mashos_before_logout', () => {
    calendarEventsByUser.clear();
    calendarDeletedByUser.clear();
  });
}

export const calendarApp: AppDefinition = {
  id: 'calendar',
  name: 'Calendar',
  icon: 'calendar',
  width: '740px',
  height: '520px',
  render() {
    return `
      <div class="flex h-full bg-white text-gray-800" id="mash-calendar-main">
        <!-- Main Calendar Grid Area -->
        <div class="flex-1 flex flex-col p-4 border-r border-gray-200">
          <!-- Calendar Header -->
          <div class="flex items-center justify-between mb-4">
            <div class="flex items-center space-x-2">
              <h2 class="text-base font-bold text-gray-900" id="cal-month-year">October 2026</h2>
              <div class="flex items-center space-x-1">
                <button onclick="window.MashCalendarCtrl.prevMonth()" class="p-1 rounded hover:bg-gray-100 text-gray-600 cursor-pointer"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
                <button onclick="window.MashCalendarCtrl.today()" class="px-2 py-0.5 text-xs bg-gray-100 hover:bg-gray-200 rounded font-medium cursor-pointer">Today</button>
                <button onclick="window.MashCalendarCtrl.nextMonth()" class="p-1 rounded hover:bg-gray-100 text-gray-600 cursor-pointer"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
              </div>
            </div>
            <button onclick="window.MashCalendarCtrl.openAddEventModal()" class="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs transition flex items-center space-x-1 cursor-pointer">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i>
              <span>Add Event</span>
            </button>
          </div>

          <!-- Days of Week Header -->
          <div class="grid grid-cols-7 text-center font-bold text-gray-400 text-[11px] mb-2">
            <span>SUN</span><span>MON</span><span>TUE</span><span>WED</span><span>THU</span><span>FRI</span><span>SAT</span>
          </div>

          <!-- Calendar Days Grid -->
          <div class="flex-1 grid grid-cols-7 grid-rows-6 gap-1" id="cal-days-grid">
            <!-- Rendered dynamically -->
          </div>
        </div>

        <!-- Right Events Drawer -->
        <div class="w-64 bg-gray-50 p-4 flex flex-col justify-between">
          <div>
            <h4 class="font-bold text-xs text-gray-700 mb-1" id="cal-selected-date-label">Events for Today</h4>
            <div class="space-y-2 mt-3 overflow-y-auto max-h-96" id="cal-selected-events-list">
              <!-- Rendered dynamically -->
            </div>
          </div>
          <div class="text-[10px] text-gray-400 pt-3 border-t">
            Synced with MashOS cloud workspace
          </div>
        </div>

        <!-- Add / Edit Event Modal -->
        <div id="cal-event-modal" class="hidden fixed inset-0 z-[1000] bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div class="bg-white rounded-2xl p-5 shadow-2xl max-w-sm w-full space-y-3 text-xs border border-gray-200 animate-pop">
            <h4 class="font-bold text-sm text-gray-900">Add Calendar Event</h4>
            <input type="text" id="event-form-title" placeholder="Event Title (e.g. MashOS Sprint Planning)" class="w-full px-3 py-2 border rounded-xl outline-none" />
            <div class="flex space-x-2">
              <input type="date" id="event-form-date" class="w-1/2 px-3 py-2 border rounded-xl outline-none" />
              <input type="time" id="event-form-time" class="w-1/2 px-3 py-2 border rounded-xl outline-none" />
            </div>
            <textarea id="event-form-desc" placeholder="Description..." rows="2" class="w-full px-3 py-2 border rounded-xl outline-none resize-none"></textarea>

            <div class="flex justify-end space-x-2 pt-2">
              <button onclick="document.getElementById('cal-event-modal').classList.add('hidden')" class="px-3 py-1.5 rounded-xl border hover:bg-gray-100 cursor-pointer">Cancel</button>
              <button onclick="window.MashCalendarCtrl.saveEvent()" class="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl cursor-pointer">Save Event</button>
            </div>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashCalendarCtrl = {
      currentDate: new Date(),
      selectedDateStr: new Date().toISOString().split('T')[0],
      events: getSyncedCalendarEvents() as CalendarEvent[],

      init() {
        this.events = getSyncedCalendarEvents();
        this.renderCalendar();
        this.renderSelectedDayEvents();
        void this.syncCloud();
      },

      save(deletedId?: string) {
        const userKey = filesystem.getUserKey();
        const delSet = calendarDeletedByUser.get(userKey) || new Set<string>();
        if (deletedId) delSet.add(deletedId);
        calendarDeletedByUser.set(userKey, delSet);
        calendarEventsByUser.set(userKey, [...this.events]);
        void this.syncCloud();
      },

      async syncCloud() {
        const userKey = filesystem.getUserKey();
        const uid = auth?.currentUser?.uid;
        if (!db || !uid) return;
        try {
          const docRef = doc(db, 'users', uid, 'app_calendar', 'main');
          const snap = await getDoc(docRef);
          const delSet = calendarDeletedByUser.get(userKey) || new Set<string>();
          if (snap.exists()) {
            const data = snap.data();
            if (Array.isArray(data.deletedIds)) {
              data.deletedIds.forEach((id: string) => delSet.add(id));
              calendarDeletedByUser.set(userKey, delSet);
            }
            if (Array.isArray(data.events)) {
              const existingMap = new Map(
                this.events.filter((e: CalendarEvent) => !delSet.has(e.id)).map((e: CalendarEvent) => [e.id, e])
              );
              let changed = existingMap.size !== this.events.length;
              for (const re of data.events) {
                if (re && !delSet.has(re.id) && !existingMap.has(re.id)) {
                  existingMap.set(re.id, re);
                  changed = true;
                }
              }
              if (changed) {
                this.events = Array.from(existingMap.values());
                calendarEventsByUser.set(userKey, [...this.events]);
                this.renderCalendar();
                this.renderSelectedDayEvents();
              }
            }
          }
          await setDoc(docRef, {
            ownerUid: uid,
            events: this.events.filter((e: CalendarEvent) => !delSet.has(e.id)).slice(0, 300),
            deletedIds: Array.from(delSet).slice(-300),
            updatedAt: Date.now()
          }, { merge: true });
        } catch { /* ignore */ }
      },

      renderCalendar() {
        const grid = document.getElementById('cal-days-grid');
        const monthYear = document.getElementById('cal-month-year');
        if (!grid || !monthYear) return;

        const year = this.currentDate.getFullYear();
        const month = this.currentDate.getMonth();
        monthYear.innerText = this.currentDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

        const firstDayIdx = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();

        let cellsHtml = '';

        // Empty padding cells for previous month
        for (let i = 0; i < firstDayIdx; i++) {
          cellsHtml += `<div class="bg-gray-50/50 rounded-lg p-1 text-[10px] text-gray-300"></div>`;
        }

        // Current month day cells
        const todayStr = new Date().toISOString().split('T')[0];

        for (let d = 1; d <= daysInMonth; d++) {
          const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          const isSelected = dateStr === this.selectedDateStr;
          const isToday = dateStr === todayStr;
          const dayEvents = this.events.filter((e: CalendarEvent) => e.date === dateStr);

          cellsHtml += `
            <div data-date="${escapeHTML(dateStr)}" onclick="window.MashCalendarCtrl.selectDate(this.dataset.date)"
              class="p-1 rounded-lg border transition cursor-pointer flex flex-col justify-between overflow-hidden ${isSelected ? 'border-blue-500 bg-blue-50/60 font-bold' : 'border-gray-100 hover:bg-gray-50'}">
              <div class="flex items-center justify-between text-[11px]">
                <span class="${isToday ? 'w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-[10px]' : 'text-gray-700'}">${d}</span>
                ${dayEvents.length > 0 ? `<span class="w-1.5 h-1.5 rounded-full bg-blue-500"></span>` : ''}
              </div>
              <div class="space-y-0.5 mt-0.5 overflow-hidden">
                ${dayEvents.slice(0, 2).map((e: CalendarEvent) => `
                  <div class="text-[9px] bg-blue-100 text-blue-800 px-1 rounded truncate leading-tight">${escapeHTML(e.title)}</div>
                `).join('')}
              </div>
            </div>
          `;
        }

        grid.innerHTML = cellsHtml;
      },

      selectDate(dateStr: string) {
        this.selectedDateStr = dateStr;
        this.renderCalendar();
        this.renderSelectedDayEvents();
      },

      renderSelectedDayEvents() {
        const label = document.getElementById('cal-selected-date-label');
        const list = document.getElementById('cal-selected-events-list');
        if (!label || !list) return;

        const dateObj = new Date(this.selectedDateStr + 'T00:00:00');
        label.innerText = `Events for ${dateObj.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;

        const dayEvents = this.events.filter((e: CalendarEvent) => e.date === this.selectedDateStr);
        if (dayEvents.length === 0) {
          list.innerHTML = `<div class="p-4 text-center text-xs text-gray-400">No events on this day</div>`;
          return;
        }

        list.innerHTML = dayEvents.map((e: CalendarEvent) => `
          <div class="p-2.5 bg-white rounded-xl border border-gray-200/80 shadow-xs space-y-1 text-xs">
            <div class="flex items-center justify-between">
              <span class="font-bold text-gray-900">${escapeHTML(e.title)}</span>
              <button data-event-id="${escapeHTML(e.id)}" onclick="window.MashCalendarCtrl.deleteEvent(this.dataset.eventId)" class="text-gray-400 hover:text-red-500 transition cursor-pointer"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
            </div>
            ${e.time ? `<div class="text-[11px] text-blue-600 flex items-center space-x-1"><i data-lucide="clock" class="w-3 h-3"></i><span>${escapeHTML(e.time)}</span></div>` : ''}
            ${e.description ? `<p class="text-[11px] text-gray-500">${escapeHTML(e.description)}</p>` : ''}
          </div>
        `).join('');

        refreshIcons(list);
      },

      prevMonth() {
        this.currentDate.setMonth(this.currentDate.getMonth() - 1);
        this.renderCalendar();
      },

      nextMonth() {
        this.currentDate.setMonth(this.currentDate.getMonth() + 1);
        this.renderCalendar();
      },

      today() {
        this.currentDate = new Date();
        this.selectDate(new Date().toISOString().split('T')[0]);
      },

      openAddEventModal() {
        const modal = document.getElementById('cal-event-modal');
        const dateInput = document.getElementById('event-form-date') as HTMLInputElement | null;
        if (dateInput) dateInput.value = this.selectedDateStr;
        if (modal) modal.classList.remove('hidden');
      },

      saveEvent() {
        const titleInput = document.getElementById('event-form-title') as HTMLInputElement | null;
        const dateInput = document.getElementById('event-form-date') as HTMLInputElement | null;
        const timeInput = document.getElementById('event-form-time') as HTMLInputElement | null;
        const descInput = document.getElementById('event-form-desc') as HTMLTextAreaElement | null;

        const title = titleInput?.value.trim() || '';
        const date = dateInput?.value || this.selectedDateStr;
        const time = timeInput?.value || '';
        const desc = descInput?.value || '';

        if (!title) { osAlert({ title: 'Calendar', message: 'Please provide an event title.' }); return; }

        const newEv: CalendarEvent = {
          id: 'ev_' + Date.now(),
          title,
          date,
          time,
          description: desc,
          color: 'bg-blue-500'
        };

        this.events.push(newEv);
        this.save();
        document.getElementById('cal-event-modal')?.classList.add('hidden');
        this.selectDate(date);
      },

      deleteEvent(id: string) {
        this.events = this.events.filter((e: CalendarEvent) => e.id !== id);
        this.save(id);
        this.renderCalendar();
        this.renderSelectedDayEvents();
      }
    };

    window.MashCalendarCtrl.init();
  }
};
