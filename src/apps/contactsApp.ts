import type { AppDefinition, Contact } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, auth } from '../core/firebase.ts';
import { chatEngine } from '../core/chatEngine.ts';
import { authManager } from '../core/auth.ts';
import { notifications } from '../core/notifications.ts';

const contactsCacheByUser = new Map<string, Contact[]>();
const contactsLocalWriteByUser = new Map<string, number>();

if (typeof window !== 'undefined') {
  window.addEventListener('mashos_before_logout', () => {
    contactsCacheByUser.clear();
    contactsLocalWriteByUser.clear();
  });
}

export function getContactsUserKey(): string {
  const firebaseUid = auth?.currentUser?.uid;
  if (firebaseUid) return String(firebaseUid).replace(/[^a-zA-Z0-9_-]/g, '_');
  const u = authManager.getCurrentUser() || (window as any).currentUserAccount;
  if (u?.uid) return String(u.uid).replace(/[^a-zA-Z0-9_-]/g, '_');
  return 'local_guest';
}

function sanitizeContacts(list: Contact[]): Contact[] {
  return (Array.isArray(list) ? list : []).filter(
    (c: Contact) => c && c.id !== 'c1' && c.id !== 'c2' && c.name !== 'Sarah Connor' && c.name !== 'Alex Rivera'
  );
}

export function getSyncedContactsList(): Contact[] {
  const userKey = getContactsUserKey();
  return [...(contactsCacheByUser.get(userKey) || [])];
}

export async function syncContactsFromCloudNow(): Promise<Contact[]> {
  const userKey = getContactsUserKey();
  if (!db || !auth?.currentUser || userKey === 'local_guest') {
    return getSyncedContactsList();
  }
  try {
    const snap = await getDoc(doc(db, 'users', userKey, 'contacts', 'list'));
    let remoteData: any = snap.exists() ? snap.data() : null;
    if (!remoteData?.contacts) {
      const backupSnap = await getDoc(doc(db, 'mashos_cloud', `contacts_${userKey}`));
      if (backupSnap.exists() && backupSnap.data()?.contacts) {
        remoteData = backupSnap.data();
      }
    }
    if (remoteData && Array.isArray(remoteData.contacts)) {
      const remoteUpdatedAt = Number(remoteData.updatedAt || 0);
      const localUpdatedAt = contactsLocalWriteByUser.get(userKey) || 0;
      const cleanRemote = sanitizeContacts(remoteData.contacts);
      if (localUpdatedAt === 0 || remoteUpdatedAt >= localUpdatedAt) {
        contactsCacheByUser.set(userKey, cleanRemote);
      } else {
        void persistSyncedContactsList(getSyncedContactsList());
      }
      chatEngine.syncFromContactsApp(getSyncedContactsList());
      if ((window as any).MashContactsCtrl) {
        (window as any).MashContactsCtrl.contacts = getSyncedContactsList();
        (window as any).MashContactsCtrl.renderList?.();
      }
    }
  } catch { /* ignore */ }
  return getSyncedContactsList();
}

export async function persistSyncedContactsList(nextList: Contact[]): Promise<boolean> {
  const userKey = getContactsUserKey();
  const clean = sanitizeContacts(nextList);
  contactsCacheByUser.set(userKey, clean);
  contactsLocalWriteByUser.set(userKey, Date.now());
  chatEngine.syncFromContactsApp(clean);
  if ((window as any).MashContactsCtrl) {
    (window as any).MashContactsCtrl.contacts = clean;
    (window as any).MashContactsCtrl.renderList?.();
    (window as any).MashContactsCtrl.updateBadge?.();
  }
  (window as any).DesktopWidgetMgr?.refreshTypeWidgets?.('contact');

  if (db && auth?.currentUser && userKey !== 'local_guest') {
    try {
      const payload = {
        contacts: clean,
        ownerId: userKey,
        ownerUid: auth.currentUser.uid,
        updatedAt: Date.now()
      };
      await setDoc(doc(db, 'users', userKey, 'contacts', 'list'), payload, { merge: true });
      await setDoc(doc(db, 'mashos_cloud', `contacts_${userKey}`), payload, { merge: true });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function addSyncedContact(input: { name: string; moId?: string; email?: string; phone?: string; company?: string; notes?: string }): Contact {
  const colors = [
    'from-blue-500 to-indigo-600',
    'from-emerald-500 to-teal-600',
    'from-amber-500 to-orange-600',
    'from-purple-500 to-pink-600',
    'from-rose-500 to-red-600'
  ];
  const existing = getSyncedContactsList();
  const cleanName = (input.name || 'Unnamed').trim();
  const duplicate = existing.find(c => c.name.toLowerCase() === cleanName.toLowerCase());
  if (duplicate) {
    if (input.moId) duplicate.moId = input.moId;
    if (input.email) duplicate.email = input.email;
    if (input.phone) duplicate.phone = input.phone;
    if (input.company) duplicate.company = input.company;
    if (input.notes) duplicate.notes = input.notes;
    void persistSyncedContactsList(existing);
    return duplicate;
  }
  const newContact: Contact = {
    id: 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
    name: cleanName,
    moId: input.moId || undefined,
    email: input.email || '',
    phone: input.phone || '',
    company: input.company || '',
    notes: input.notes || '',
    color: colors[Math.floor(Math.random() * colors.length)]
  };
  const next = [newContact, ...existing];
  void persistSyncedContactsList(next);
  return newContact;
}

export function deleteSyncedContactByName(name: string): number {
  const target = (name || '').toLowerCase().trim();
  if (!target) return 0;
  const current = getSyncedContactsList();
  const filtered = current.filter(c => !c.name.toLowerCase().includes(target));
  const removed = current.length - filtered.length;
  if (removed > 0) {
    void persistSyncedContactsList(filtered);
  }
  return removed;
}

if (typeof window !== 'undefined') {
  window.addEventListener('mashos_before_logout', () => {
    contactsCacheByUser.clear();
    contactsLocalWriteByUser.clear();
  });
}

export const contactsApp: AppDefinition = {
  id: 'contacts',
  name: 'Contacts',
  icon: 'users',
  width: '720px',
  height: '520px',
  render() {
    return `
      <div class="flex h-full bg-white text-gray-800" id="mash-contacts-main">
        <!-- Contacts Sidebar -->
        <div class="w-[272px] border-r border-gray-200 flex flex-col bg-gray-50">
          <div class="p-3 border-b flex items-center justify-between bg-white">
            <div class="flex items-center space-x-1.5">
              <h3 class="font-bold text-xs text-gray-800">All Contacts</h3>
              <span id="contacts-cloud-badge" class="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <i data-lucide="cloud" class="w-2.5 h-2.5 text-emerald-600"></i>
                <span>Cloud</span>
              </span>
            </div>
            <div class="flex items-center space-x-1">
              <button onclick="window.MashContactsCtrl.forceCloudSync()" title="Synchronize with Cloud Storage"
                class="p-1 hover:bg-gray-100 rounded-lg text-emerald-600 transition cursor-pointer">
                <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>
              </button>
              <button onclick="window.MashContactsCtrl.openNewContactModal()" title="Add New Contact"
                class="p-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition cursor-pointer">
                <i data-lucide="plus" class="w-4 h-4"></i>
              </button>
            </div>
          </div>
          <div class="p-2 border-b bg-gray-50">
            <div class="relative flex items-center">
              <i data-lucide="search" class="w-3.5 h-3.5 text-gray-400 absolute left-2.5 pointer-events-none"></i>
              <input type="text" id="contacts-search-input" oninput="window.MashContactsCtrl.search(this.value)" placeholder="Search contacts..."
                class="w-full pl-8 pr-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-xs outline-none focus:ring-1 focus:ring-blue-500" />
            </div>
          </div>
          <div class="flex-1 overflow-y-auto divide-y divide-gray-100" id="contacts-list-container">
            <!-- Rendered dynamically -->
          </div>
          <div class="p-2 border-t bg-gray-100/70 text-[10px] text-gray-500 flex items-center justify-between">
            <span id="contacts-count-label">2 contacts</span>
            <span class="flex items-center space-x-1 text-emerald-700">
              <i data-lucide="message-square" class="w-3 h-3 text-amber-600"></i>
              <span>Synced with Chat</span>
            </span>
          </div>
        </div>

        <!-- Detail / Form Pane -->
        <div class="flex-1 flex flex-col p-6 overflow-y-auto" id="contacts-detail-pane">
          <div class="flex flex-col items-center justify-center h-full text-gray-400 space-y-2">
            <i data-lucide="user" class="w-12 h-12 text-gray-300"></i>
            <p class="text-xs">Select a contact to view details or add a new one.</p>
          </div>
        </div>

        <!-- New / Edit Contact Modal -->
        <div id="contact-edit-modal" class="hidden fixed inset-0 z-[1000] bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div class="bg-white rounded-2xl p-6 shadow-2xl max-w-sm w-full space-y-3 text-xs border border-gray-200 animate-pop">
            <h4 class="font-bold text-sm text-gray-900" id="contact-modal-title">New Contact</h4>
            <div id="contact-form-error" class="hidden text-xs text-red-600 font-semibold bg-red-50 p-2 rounded-lg"></div>
            <div>
              <label class="block text-[10px] font-semibold text-gray-500 uppercase mb-1">Full Name</label>
              <input type="text" id="contact-form-name" placeholder="Full Name" class="w-full px-3 py-2 border rounded-xl outline-none focus:ring-1 focus:ring-blue-500" />
            </div>
            <div>
              <label class="block text-[10px] font-semibold text-gray-500 uppercase mb-1">MO ID / User ID</label>
              <input type="text" id="contact-form-moid" placeholder="e.g. MO123456" class="w-full px-3 py-2 border rounded-xl outline-none focus:ring-1 focus:ring-blue-500 font-mono uppercase" />
            </div>
            <div>
              <label class="block text-[10px] font-semibold text-gray-500 uppercase mb-1">Email Address</label>
              <input type="email" id="contact-form-email" placeholder="name@domain.com" class="w-full px-3 py-2 border rounded-xl outline-none focus:ring-1 focus:ring-blue-500" />
            </div>
            <div>
              <label class="block text-[10px] font-semibold text-gray-500 uppercase mb-1">Phone Number</label>
              <input type="tel" id="contact-form-phone" placeholder="+1 (555) 000-0000" class="w-full px-3 py-2 border rounded-xl outline-none focus:ring-1 focus:ring-blue-500" />
            </div>
            <div>
              <label class="block text-[10px] font-semibold text-gray-500 uppercase mb-1">Company / Role</label>
              <input type="text" id="contact-form-company" placeholder="e.g. Systems Architecture" class="w-full px-3 py-2 border rounded-xl outline-none focus:ring-1 focus:ring-blue-500" />
            </div>
            <div>
              <label class="block text-[10px] font-semibold text-gray-500 uppercase mb-1">Notes</label>
              <textarea id="contact-form-notes" placeholder="Notes..." rows="3" class="w-full px-3 py-2 border rounded-xl outline-none resize-none focus:ring-1 focus:ring-blue-500"></textarea>
            </div>

            <div class="flex justify-end space-x-2 pt-2">
              <button onclick="document.getElementById('contact-edit-modal').classList.add('hidden')" class="px-3.5 py-1.5 rounded-xl border hover:bg-gray-100 cursor-pointer">Cancel</button>
              <button onclick="window.MashContactsCtrl.saveContactForm()" class="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl cursor-pointer">Save & Sync</button>
            </div>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashContactsCtrl = {
      contacts: [] as Contact[],
      activeId: null as string | null,
      editingId: null as string | null,

      getUserKey(): string {
        return getContactsUserKey();
      },

      async init() {
        this.contacts = getSyncedContactsList();

        // Fetch from Firestore Cloud Storage when authenticated
        await this.loadFromCloud();

        this.contacts = sanitizeContacts(this.contacts);

        this.renderList();
        if (this.contacts.length > 0) {
          this.selectContact(this.contacts[0].id);
        } else {
          const pane = document.getElementById('contacts-detail-pane');
          if (pane) {
            pane.innerHTML = `
              <div class="flex flex-col items-center justify-center h-full text-gray-400 space-y-2">
                <i data-lucide="user-plus" class="w-12 h-12 text-gray-300"></i>
                <p class="text-xs">No contacts added yet. Click + to add your first contact.</p>
              </div>
            `;
            refreshIcons(pane);
          }
        }
        // Auto-sync into MashChat engine
        chatEngine.syncFromContactsApp(this.contacts);
      },

      async loadFromCloud(): Promise<boolean> {
        if (!db || !auth?.currentUser) return false;
        const userKey = this.getUserKey();
        if (userKey === 'local_guest') return false;
        try {
          const snap = await getDoc(doc(db, 'users', userKey, 'contacts', 'list'));
          let remoteData: any = null;
          if (snap.exists() && snap.data()?.contacts) {
            remoteData = snap.data();
          } else {
            const backupSnap = await getDoc(doc(db, 'mashos_cloud', `contacts_${userKey}`));
            if (backupSnap.exists() && backupSnap.data()?.contacts) {
              remoteData = backupSnap.data();
            }
          }

          if (remoteData && Array.isArray(remoteData.contacts)) {
            const remoteUpdatedAt = Number(remoteData.updatedAt || 0);
            const localUpdatedAt = contactsLocalWriteByUser.get(userKey) || 0;
            const cleanRemote = sanitizeContacts(remoteData.contacts);
            if (localUpdatedAt === 0 || remoteUpdatedAt >= localUpdatedAt) {
              this.contacts = cleanRemote;
            } else {
              const map = new Map<string, Contact>();
              for (const rc of cleanRemote) map.set(rc.id, rc);
              for (const c of this.contacts) map.set(c.id, c);
              this.contacts = sanitizeContacts(Array.from(map.values()));
            }
            contactsCacheByUser.set(userKey, [...this.contacts]);
          }
          return true;
        } catch (e) {
          console.warn("Failed to load contacts from cloud storage:", e);
          return false;
        }
      },

      async save(): Promise<boolean> {
        const userKey = this.getUserKey();
        this.contacts = sanitizeContacts(this.contacts);
        contactsCacheByUser.set(userKey, [...this.contacts]);
        contactsLocalWriteByUser.set(userKey, Date.now());

        // Sync to MashChat
        chatEngine.syncFromContactsApp(this.contacts);
        (window as any).DesktopWidgetMgr?.refreshTypeWidgets?.('contact');

        // Persist to Firestore Cloud Storage when signed in
        let cloudSaved = false;
        if (db && auth?.currentUser && userKey !== 'local_guest') {
          try {
            const payload = {
              contacts: this.contacts,
              ownerId: userKey,
              ownerUid: auth.currentUser.uid,
              updatedAt: Date.now()
            };
            await setDoc(doc(db, 'users', userKey, 'contacts', 'list'), payload, { merge: true });
            await setDoc(doc(db, 'mashos_cloud', `contacts_${userKey}`), payload, { merge: true });
            cloudSaved = true;
          } catch (e) {
            console.warn("Error saving contacts to cloud storage:", e);
          }
        }

        this.updateBadge();
        return cloudSaved;
      },

      async forceCloudSync() {
        if (!db || !auth?.currentUser || this.getUserKey() === 'local_guest') {
          notifications.add("Cloud Sync Unavailable", "Sign in with a cloud account to sync Contacts to Firestore.", "warning");
          return;
        }
        const loaded = await this.loadFromCloud();
        const saved = await this.save();
        this.renderList();
        if (this.activeId) this.selectContact(this.activeId);
        if (!(loaded && saved)) {
          notifications.add("Sync Incomplete", "Could not reach Cloud Storage. Changes remain saved locally.", "error");
        }
      },

      async refreshCloudSilent() {
        if (!db || !auth?.currentUser || this.getUserKey() === 'local_guest') return false;
        const modal = document.getElementById('contact-edit-modal');
        if (modal && !modal.classList.contains('hidden')) return false;
        const beforeSnapshot = JSON.stringify(this.contacts);
        const ok = await this.loadFromCloud();
        if (!ok) return false;
        this.contacts = this.contacts.filter(
          (c: Contact) => c.id !== 'c1' && c.id !== 'c2' && c.name !== 'Sarah Connor' && c.name !== 'Alex Rivera'
        );
        if (JSON.stringify(this.contacts) !== beforeSnapshot) {
          const searchEl = document.getElementById('contacts-search-input') as HTMLInputElement | null;
          if (!searchEl || document.activeElement !== searchEl) {
            this.renderList();
            if (this.activeId) this.selectContact(this.activeId);
          }
          this.updateBadge();
        }
        return true;
      },

      updateBadge() {
        const countEl = document.getElementById('contacts-count-label');
        if (countEl) countEl.innerText = `${this.contacts.length} contact${this.contacts.length === 1 ? '' : 's'}`;
        const badgeEl = document.getElementById('contacts-cloud-badge');
        if (badgeEl) {
          const isCloud = !!(db && auth?.currentUser && this.getUserKey() !== 'local_guest');
          badgeEl.className = isCloud
            ? 'inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200'
            : 'inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-amber-50 text-amber-700 border border-amber-200';
          const span = badgeEl.querySelector('span');
          if (span) span.textContent = isCloud ? 'Cloud' : 'Local';
        }
      },

      renderList(items?: Contact[]) {
        const container = document.getElementById('contacts-list-container');
        if (!container) return;

        const list = items || this.contacts;
        this.updateBadge();

        if (list.length === 0) {
          container.innerHTML = `<div class="p-6 text-center text-xs text-gray-400">No contacts</div>`;
          return;
        }

        container.innerHTML = list.map((c: Contact) => `
          <div data-contact-id="${escapeHTML(c.id)}" onclick="window.MashContactsCtrl.selectContact(this.dataset.contactId)"
            class="p-3 flex items-center space-x-3 hover:bg-blue-50/60 cursor-pointer transition ${c.id === this.activeId ? 'bg-blue-50 border-l-3 border-blue-600' : ''}">
            <div class="w-8 h-8 rounded-full bg-gradient-to-tr ${escapeHTML(c.color || 'from-blue-500 to-indigo-600')} text-white font-bold flex items-center justify-center text-xs shrink-0 shadow-xs">
              ${escapeHTML((c.name || '?').charAt(0).toUpperCase())}
            </div>
            <div class="min-w-0 flex-1">
              <div class="font-semibold text-xs text-gray-800 truncate flex items-center space-x-1.5">
                <span class="truncate">${escapeHTML(c.name)}</span>
                ${c.moId ? `<span class="px-1.5 py-0.2 rounded bg-blue-100 text-blue-700 font-mono text-[9px] font-bold shrink-0">${escapeHTML(c.moId)}</span>` : ''}
              </div>
              <div class="text-[11px] text-gray-400 truncate">${escapeHTML(c.email || c.phone || (c.moId ? `ID: ${c.moId}` : 'No address'))}</div>
            </div>
          </div>
        `).join('');

        refreshIcons(container);
      },

      selectContact(id: string) {
        this.activeId = id;
        const c = this.contacts.find((x: Contact) => x.id === id);
        const pane = document.getElementById('contacts-detail-pane');
        if (!c || !pane) return;

        pane.innerHTML = `
          <div class="max-w-md w-full space-y-6">
            <div class="flex items-center space-x-4 border-b pb-6">
              <div class="w-16 h-16 rounded-2xl bg-gradient-to-tr ${escapeHTML(c.color || 'from-blue-500 to-indigo-600')} text-white font-bold text-2xl flex items-center justify-center shadow-lg">
                ${escapeHTML((c.name || '?').charAt(0).toUpperCase())}
              </div>
              <div class="flex-1 min-w-0">
                <h3 class="text-xl font-bold text-gray-900 truncate">${escapeHTML(c.name)}</h3>
                <p class="text-xs text-gray-500">${escapeHTML(c.company || 'Personal Contact')}</p>
                <div class="flex items-center space-x-2 mt-1">
                  ${c.moId ? `
                    <span class="inline-flex items-center space-x-1 text-[10px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200 font-mono font-semibold">
                      <i data-lucide="hash" class="w-3 h-3 text-blue-600"></i>
                      <span>${escapeHTML(c.moId)}</span>
                    </span>
                  ` : ''}
                  <span class="inline-flex items-center space-x-1 text-[10px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    <i data-lucide="cloud-check" class="w-3 h-3 text-emerald-600"></i>
                    <span>Cloud Backed</span>
                  </span>
                  <span class="inline-flex items-center space-x-1 text-[10px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                    <i data-lucide="message-square" class="w-3 h-3 text-amber-600"></i>
                    <span>Chat Synced</span>
                  </span>
                </div>
              </div>
              <div class="flex space-x-2">
                <button data-contact-id="${escapeHTML(c.id)}" onclick="window.MashContactsCtrl.openEditContactModal(this.dataset.contactId)" class="p-2 border rounded-xl hover:bg-gray-100 text-gray-600 transition cursor-pointer" title="Edit Contact">
                  <i data-lucide="edit-3" class="w-4 h-4"></i>
                </button>
                <button data-contact-id="${escapeHTML(c.id)}" onclick="window.MashContactsCtrl.deleteContact(this.dataset.contactId)" class="p-2 border rounded-xl hover:bg-red-50 text-red-500 transition cursor-pointer" title="Delete Contact">
                  <i data-lucide="trash-2" class="w-4 h-4"></i>
                </button>
              </div>
            </div>

            <div class="space-y-4 text-xs">
              ${c.moId ? `
                <div class="p-3 bg-blue-50/70 rounded-xl border border-blue-200/60 space-y-1">
                  <span class="text-[10px] text-blue-600 font-bold uppercase tracking-wider flex items-center space-x-1">
                    <i data-lucide="hash" class="w-3 h-3 text-blue-500"></i>
                    <span>MashOS User ID (MO ID)</span>
                  </span>
                  <div class="font-mono font-bold text-sm text-blue-800 select-all">${escapeHTML(c.moId)}</div>
                </div>
              ` : ''}
              <div class="p-3 bg-gray-50 rounded-xl border border-gray-100 space-y-1">
                <span class="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">Email Address</span>
                <div class="font-medium text-gray-800 select-all">${escapeHTML(c.email || 'No email recorded')}</div>
              </div>
              <div class="p-3 bg-gray-50 rounded-xl border border-gray-100 space-y-1">
                <span class="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">Phone Number</span>
                <div class="font-medium text-gray-800 select-all">${escapeHTML(c.phone || 'No phone recorded')}</div>
              </div>
              ${c.notes ? `
                <div class="p-3 bg-gray-50 rounded-xl border border-gray-100 space-y-1">
                  <span class="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">Notes</span>
                  <div class="text-gray-700 leading-relaxed">${escapeHTML(c.notes)}</div>
                </div>
              ` : ''}
            </div>

            <div class="pt-4 flex flex-wrap gap-2.5">
              <button data-contact-id="${escapeHTML(c.id)}" onclick="window.MashContactsCtrl.messageInMashChat(this.dataset.contactId)"
                class="px-4 py-2 bg-amber-400 hover:bg-amber-500 text-amber-950 rounded-xl text-xs font-bold shadow-xs transition flex items-center space-x-2 cursor-pointer active:scale-95">
                <i data-lucide="message-square" class="w-4 h-4 text-amber-950"></i>
                <span>Message in Chat</span>
              </button>
              ${c.email ? `
                <a href="mailto:${escapeHTML(c.email)}"
                  class="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-xs transition flex items-center space-x-2 cursor-pointer no-underline">
                  <i data-lucide="mail" class="w-3.5 h-3.5"></i>
                  <span>Send Email</span>
                </a>
              ` : ''}
            </div>
          </div>
        `;

        this.renderList();
        refreshIcons(pane);
      },

      messageInMashChat(id: string) {
        const c = this.contacts.find((x: Contact) => x.id === id);
        if (!c) return;
        chatEngine.syncFromContactsApp(this.contacts);
        chatEngine.startChatWithContact(c);
        (window as any).MashCore?.wm?.open('chat');
      },

      openNewContactModal() {
        this.editingId = null;
        const modal = document.getElementById('contact-edit-modal');
        const title = document.getElementById('contact-modal-title');
        const errEl = document.getElementById('contact-form-error');
        if (title) title.innerText = "New Contact";
        if (errEl) errEl.classList.add('hidden');

        (document.getElementById('contact-form-name') as HTMLInputElement).value = '';
        const moidEl = document.getElementById('contact-form-moid') as HTMLInputElement | null;
        if (moidEl) moidEl.value = '';
        (document.getElementById('contact-form-email') as HTMLInputElement).value = '';
        (document.getElementById('contact-form-phone') as HTMLInputElement).value = '';
        (document.getElementById('contact-form-company') as HTMLInputElement).value = '';
        (document.getElementById('contact-form-notes') as HTMLTextAreaElement).value = '';

        if (modal) modal.classList.remove('hidden');
      },

      openEditContactModal(id: string) {
        const c = this.contacts.find((x: Contact) => x.id === id);
        if (!c) return;
        this.editingId = id;

        const modal = document.getElementById('contact-edit-modal');
        const title = document.getElementById('contact-modal-title');
        const errEl = document.getElementById('contact-form-error');
        if (title) title.innerText = "Edit Contact";
        if (errEl) errEl.classList.add('hidden');

        (document.getElementById('contact-form-name') as HTMLInputElement).value = c.name;
        const moidEl = document.getElementById('contact-form-moid') as HTMLInputElement | null;
        if (moidEl) moidEl.value = c.moId || '';
        (document.getElementById('contact-form-email') as HTMLInputElement).value = c.email || '';
        (document.getElementById('contact-form-phone') as HTMLInputElement).value = c.phone || '';
        (document.getElementById('contact-form-company') as HTMLInputElement).value = c.company || '';
        (document.getElementById('contact-form-notes') as HTMLTextAreaElement).value = c.notes || '';

        if (modal) modal.classList.remove('hidden');
      },

      saveContactForm() {
        const nameInput = document.getElementById('contact-form-name') as HTMLInputElement;
        const name = nameInput.value.trim();
        const moIdInput = document.getElementById('contact-form-moid') as HTMLInputElement | null;
        const moId = moIdInput ? moIdInput.value.trim().toUpperCase() : '';
        const email = (document.getElementById('contact-form-email') as HTMLInputElement).value.trim();
        const phone = (document.getElementById('contact-form-phone') as HTMLInputElement).value.trim();
        const company = (document.getElementById('contact-form-company') as HTMLInputElement).value.trim();
        const notes = (document.getElementById('contact-form-notes') as HTMLTextAreaElement).value.trim();
        const errEl = document.getElementById('contact-form-error');

        if (!name) {
          if (errEl) {
            errEl.innerText = "Please enter contact name.";
            errEl.classList.remove('hidden');
          }
          nameInput.focus();
          return;
        }

        if (this.editingId) {
          const c = this.contacts.find((x: Contact) => x.id === this.editingId);
          if (c) {
            c.name = name;
            c.moId = moId || undefined;
            c.email = email;
            c.phone = phone;
            c.company = company;
            c.notes = notes;
          }
        } else {
          const colors = [
            'from-blue-500 to-indigo-600',
            'from-emerald-500 to-teal-600',
            'from-amber-500 to-orange-600',
            'from-purple-500 to-pink-600',
            'from-rose-500 to-red-600'
          ];
          const newC: Contact = {
            id: 'c_' + Date.now(),
            name,
            moId: moId || undefined,
            email,
            phone,
            company,
            notes,
            color: colors[Math.floor(Math.random() * colors.length)]
          };
          this.contacts.unshift(newC);
          this.activeId = newC.id;
        }

        this.save();
        document.getElementById('contact-edit-modal')?.classList.add('hidden');
        if (this.activeId) this.selectContact(this.activeId);
      },

      deleteContact(id: string) {
        this.contacts = this.contacts.filter((c: Contact) => c.id !== id);
        this.save();
        if (this.contacts.length > 0) {
          this.selectContact(this.contacts[0].id);
        } else {
          const pane = document.getElementById('contacts-detail-pane');
          if (pane) pane.innerHTML = `<div class="p-8 text-center text-xs text-gray-400">No contact selected</div>`;
          this.renderList();
        }
      },

      search(q: string) {
        if (!q.trim()) {
          this.renderList();
          return;
        }
        const filtered = this.contacts.filter((c: Contact) =>
          c.name.toLowerCase().includes(q.toLowerCase()) ||
          (c.moId && c.moId.toLowerCase().includes(q.toLowerCase())) ||
          (c.email && c.email.toLowerCase().includes(q.toLowerCase())) ||
          (c.company && c.company.toLowerCase().includes(q.toLowerCase())) ||
          (c.phone && c.phone.includes(q))
        );
        this.renderList(filtered);
      }
    };

    window.MashContactsCtrl.init();
  }
};
