// MashOS Encrypted Vault (Client-Side AES-GCM-256 + PBKDF2 Password & Secrets Manager)
// Zero-knowledge: only ciphertext, IV, salt, title, and category are ever stored in Firestore
import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../core/firebase.ts';
import { notifications } from '../core/notifications.ts';
import { osConfirm } from '../core/osDialog.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';

type VaultCategory = 'login' | 'apikey' | 'card' | 'note' | 'wifi';

interface EncryptedVaultRecord {
  id: string;
  ownerUid: string;
  title: string;
  category: VaultCategory;
  ciphertext: string;
  iv: string;
  salt: string;
  createdAt: number;
  updatedAt: number;
}

interface DecryptedVaultSecret {
  username?: string;
  secret: string;
  url?: string;
  notes?: string;
}

const SESSION_MEMORY_FALLBACK = new Map<string, EncryptedVaultRecord>();

function b64Encode(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64Decode(str: string): Uint8Array {
  const bin = atob(str);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function deriveAesKey(passphrase: string, saltBytes: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes as Uint8Array<ArrayBuffer>, iterations: 100000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptPayload(passphrase: string, payload: DecryptedVaultSecret) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return {
    ciphertext: b64Encode(cipherBuf),
    iv: b64Encode(iv),
    salt: b64Encode(salt)
  };
}

async function decryptPayload(passphrase: string, rec: EncryptedVaultRecord): Promise<DecryptedVaultSecret | null> {
  try {
    const salt = b64Decode(rec.salt);
    const iv = b64Decode(rec.iv);
    const cipher = b64Decode(rec.ciphertext);
    const key = await deriveAesKey(passphrase, salt);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as Uint8Array<ArrayBuffer> }, key, cipher as Uint8Array<ArrayBuffer>);
    return JSON.parse(new TextDecoder().decode(plainBuf)) as DecryptedVaultSecret;
  } catch {
    return null;
  }
}

function generateStrongPassword(len = 20): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%^&*-_+=';
  const arr = crypto.getRandomValues(new Uint32Array(len));
  return Array.from(arr, (n) => chars[n % chars.length]).join('');
}

let vaultPassphrase: string | null = null;
let records: EncryptedVaultRecord[] = [];
let revealed = new Map<string, DecryptedVaultSecret>();
let searchFilter = '';
let catFilter: 'all' | VaultCategory = 'all';
let autoLockTimer: any = null;
let editingId: string | null = null;
let addingNew = false;

function resetAutoLock() {
  if (autoLockTimer) clearTimeout(autoLockTimer);
  if (!vaultPassphrase) return;
  autoLockTimer = setTimeout(() => {
    lockVault();
    notifications.add('Vault Auto-Locked', 'Vault locked after 5 minutes of inactivity.', 'info');
  }, 5 * 60 * 1000);
}

function lockVault() {
  vaultPassphrase = null;
  revealed.clear();
  editingId = null;
  addingNew = false;
  if (autoLockTimer) {
    clearTimeout(autoLockTimer);
    autoLockTimer = null;
  }
  renderVault();
}

async function fetchRecords() {
  const uid = auth?.currentUser?.uid;
  if (db && uid) {
    const colPath = `users/${uid}/vault_items`;
    try {
      const snap = await getDocs(collection(db, 'users', uid, 'vault_items'));
      records = snap.docs
        .map((d) => d.data() as EncryptedVaultRecord)
        .filter((r) => r && r.id && r.ciphertext)
        .sort((a, b) => b.updatedAt - a.updatedAt);
      return;
    } catch (err: any) {
      if (String(err?.message || '').toLowerCase().includes('permission')) {
        try { handleFirestoreError(err, OperationType.LIST, colPath); } catch { /* ignore */ }
      }
    }
  }
  records = Array.from(SESSION_MEMORY_FALLBACK.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function syncVaultFromCloudSilent(): Promise<boolean> {
  if (!auth?.currentUser?.uid) return false;
  await fetchRecords();
  // Only re-render if Vault is open and unlocked and user isn't actively editing a form field
  const root = document.getElementById('vault-app-root');
  if (!root || !vaultPassphrase) return true;
  const active = document.activeElement;
  if (active && root.contains(active) && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) {
    return true;
  }
  renderVault();
  return true;
}

function renderVault() {
  const root = document.getElementById('vault-app-root');
  if (!root) return;

  if (!vaultPassphrase) {
    root.innerHTML = `
      <div class="h-full bg-slate-950 text-white flex flex-col items-center justify-center p-6">
        <div class="w-full max-w-sm p-6 rounded-3xl bg-white/5 border border-white/10 shadow-2xl space-y-4 text-center">
          <div class="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center">
            <i data-lucide="shield-check" class="w-7 h-7 text-emerald-400"></i>
          </div>
          <div>
            <h2 class="text-base font-bold">Encrypted Vault</h2>
            <p class="text-[11px] text-slate-400 mt-1">Zero-knowledge AES-256-GCM encryption. Your master passphrase never leaves this browser.</p>
          </div>
          <form onsubmit="window.MashVaultCtrl.unlock(event)" class="space-y-3 text-left">
            <input id="vault-master-input" type="password" minlength="4" required placeholder="Enter master passphrase"
              class="w-full h-11 px-4 rounded-xl bg-black/40 border border-white/15 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-400" />
            <div id="vault-unlock-error" class="hidden text-xs text-rose-400 text-center"></div>
            <button type="submit" class="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer transition">
              Unlock Vault
            </button>
          </form>
          <p class="text-[10px] text-slate-500">${records.length > 0 ? `${records.length} encrypted item${records.length === 1 ? '' : 's'} synced` : 'Enter any new passphrase to create your first encrypted entry.'}</p>
        </div>
      </div>
    `;
    refreshIcons(root);
    return;
  }

  const filtered = records.filter((r) => {
    if (catFilter !== 'all' && r.category !== catFilter) return false;
    if (searchFilter && !r.title.toLowerCase().includes(searchFilter)) return false;
    return true;
  });

  const catIcons: Record<VaultCategory, string> = {
    login: 'key-round',
    apikey: 'code-2',
    card: 'credit-card',
    note: 'sticky-note',
    wifi: 'wifi'
  };

  const formHtml = (addingNew || editingId) ? (() => {
    const existing = editingId ? records.find((r) => r.id === editingId) : null;
    const dec = existing ? revealed.get(existing.id) : null;
    return `
      <form onsubmit="window.MashVaultCtrl.saveEntry(event)" class="p-3.5 rounded-2xl bg-emerald-950/30 border border-emerald-500/30 space-y-2.5">
        <div class="flex items-center justify-between">
          <span class="text-xs font-bold text-emerald-300">${existing ? 'Edit Secret' : 'New Encrypted Secret'}</span>
          <button type="button" onclick="window.MashVaultCtrl.cancelForm()" class="text-xs text-slate-400 hover:text-white cursor-pointer">Cancel</button>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input id="vf-title" required maxlength="120" placeholder="Title (e.g. GitHub)" value="${escapeHTML(existing?.title || '')}"
            class="sm:col-span-2 h-9 px-3 rounded-xl bg-black/40 border border-white/15 text-xs outline-none focus:border-emerald-400" />
          <select id="vf-cat" class="h-9 px-2.5 rounded-xl bg-slate-900 border border-white/15 text-xs outline-none">
            <option value="login" ${existing?.category === 'login' ? 'selected' : ''}>Login</option>
            <option value="apikey" ${existing?.category === 'apikey' ? 'selected' : ''}>API Key</option>
            <option value="card" ${existing?.category === 'card' ? 'selected' : ''}>Card</option>
            <option value="note" ${existing?.category === 'note' ? 'selected' : ''}>Secure Note</option>
            <option value="wifi" ${existing?.category === 'wifi' ? 'selected' : ''}>Wi-Fi</option>
          </select>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input id="vf-user" placeholder="Username / Email / SSID (optional)" value="${escapeHTML(dec?.username || '')}"
            class="h-9 px-3 rounded-xl bg-black/40 border border-white/15 text-xs outline-none focus:border-emerald-400" />
          <input id="vf-url" placeholder="Website / Service URL (optional)" value="${escapeHTML(dec?.url || '')}"
            class="h-9 px-3 rounded-xl bg-black/40 border border-white/15 text-xs outline-none focus:border-emerald-400" />
        </div>
        <div class="flex gap-2">
          <input id="vf-secret" required placeholder="Password / Key / Secret value" value="${escapeHTML(dec?.secret || '')}"
            class="flex-1 h-9 px-3 rounded-xl bg-black/40 border border-white/15 text-xs font-mono outline-none focus:border-emerald-400" />
          <button type="button" onclick="document.getElementById('vf-secret').value = window.MashVaultCtrl.genPassword()"
            class="px-3 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] font-semibold cursor-pointer">Generate</button>
        </div>
        <textarea id="vf-notes" rows="2" placeholder="Encrypted notes (optional)"
          class="w-full p-2.5 rounded-xl bg-black/40 border border-white/15 text-xs outline-none focus:border-emerald-400 resize-none">${escapeHTML(dec?.notes || '')}</textarea>
        <div class="flex justify-end">
          <button type="submit" class="px-4 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold cursor-pointer">Encrypt &amp; Save</button>
        </div>
      </form>
    `;
  })() : '';

  root.innerHTML = `
    <div class="h-full bg-slate-950 text-white flex flex-col">
      <!-- Top Bar -->
      <div class="px-4 py-3 border-b border-white/10 bg-white/5 flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2.5">
          <div class="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center">
            <i data-lucide="shield-check" class="w-4 h-4 text-emerald-400"></i>
          </div>
          <div>
            <h2 class="text-sm font-bold leading-tight">Encrypted Vault</h2>
            <p class="text-[10px] text-emerald-400 font-mono">AES-256-GCM • Auto-locks in 5m</p>
          </div>
        </div>
        <div class="flex items-center gap-1.5">
          <button onclick="window.MashVaultCtrl.startAdd()" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold cursor-pointer flex items-center gap-1">
            <i data-lucide="plus" class="w-3.5 h-3.5"></i><span>Add</span>
          </button>
          <button onclick="window.MashVaultCtrl.lock()" class="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs cursor-pointer flex items-center gap-1">
            <i data-lucide="lock" class="w-3.5 h-3.5"></i><span>Lock</span>
          </button>
        </div>
      </div>

      <!-- Search & Filters -->
      <div class="px-4 py-2.5 border-b border-white/10 flex flex-wrap items-center gap-2">
        <input type="text" placeholder="Search titles..." value="${escapeHTML(searchFilter)}"
          oninput="window.MashVaultCtrl.setSearch(this.value)"
          class="flex-1 min-w-[140px] h-8 px-3 rounded-xl bg-white/10 border border-white/10 text-xs outline-none focus:border-emerald-400" />
        <select onchange="window.MashVaultCtrl.setCategory(this.value)" class="h-8 px-2.5 rounded-xl bg-slate-900 border border-white/15 text-xs outline-none">
          <option value="all" ${catFilter === 'all' ? 'selected' : ''}>All</option>
          <option value="login" ${catFilter === 'login' ? 'selected' : ''}>Logins</option>
          <option value="apikey" ${catFilter === 'apikey' ? 'selected' : ''}>API Keys</option>
          <option value="card" ${catFilter === 'card' ? 'selected' : ''}>Cards</option>
          <option value="note" ${catFilter === 'note' ? 'selected' : ''}>Notes</option>
          <option value="wifi" ${catFilter === 'wifi' ? 'selected' : ''}>Wi-Fi</option>
        </select>
      </div>

      <!-- Content -->
      <div class="flex-1 overflow-y-auto p-4 space-y-2.5">
        ${formHtml}
        ${filtered.length === 0
          ? `<div class="py-12 text-center text-xs text-slate-400">No secrets stored yet. Click <strong>+ Add</strong> to encrypt your first entry.</div>`
          : filtered.map((rec) => {
            const dec = revealed.get(rec.id);
            return `
              <div class="p-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 space-y-2 transition">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    <div class="w-8 h-8 rounded-xl bg-slate-800 border border-white/10 flex items-center justify-center shrink-0">
                      <i data-lucide="${catIcons[rec.category] || 'key'}" class="w-4 h-4 text-emerald-400"></i>
                    </div>
                    <div class="min-w-0">
                      <div class="text-xs font-bold text-white truncate">${escapeHTML(rec.title)}</div>
                      <div class="text-[10px] text-slate-400 uppercase font-mono">${escapeHTML(rec.category)}${dec?.username ? ` • ${escapeHTML(dec.username)}` : ''}</div>
                    </div>
                  </div>
                  <div class="flex items-center gap-1 shrink-0">
                    <button data-vault-id="${escapeHTML(rec.id)}" onclick="window.MashVaultCtrl.toggleReveal(this.dataset.vaultId)" class="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] cursor-pointer">${dec ? 'Hide' : 'Unlock'}</button>
                    <button data-vault-id="${escapeHTML(rec.id)}" onclick="window.MashVaultCtrl.copySecret(this.dataset.vaultId)" title="Copy secret (auto-clears in 25s)" class="p-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/45 text-emerald-300 cursor-pointer">
                      <i data-lucide="copy" class="w-3.5 h-3.5"></i>
                    </button>
                    <button data-vault-id="${escapeHTML(rec.id)}" onclick="window.MashVaultCtrl.startEdit(this.dataset.vaultId)" class="p-1.5 rounded-lg hover:bg-white/15 text-slate-300 cursor-pointer">
                      <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
                    </button>
                    <button data-vault-id="${escapeHTML(rec.id)}" onclick="window.MashVaultCtrl.deleteEntry(this.dataset.vaultId)" class="p-1.5 rounded-lg hover:bg-rose-500/25 text-slate-300 hover:text-rose-300 cursor-pointer">
                      <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                    </button>
                  </div>
                </div>
                ${dec ? `
                  <div class="p-2.5 rounded-xl bg-black/40 border border-white/10 text-[11px] font-mono text-emerald-200 break-all space-y-1">
                    <div>${escapeHTML(dec.secret)}</div>
                    ${dec.url ? `<div class="text-sky-300 text-[10px]">${escapeHTML(dec.url)}</div>` : ''}
                    ${dec.notes ? `<div class="text-slate-300 font-sans text-[11px]">${escapeHTML(dec.notes)}</div>` : ''}
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')
        }
      </div>
    </div>
  `;
  refreshIcons(root);
}

export const vaultApp: AppDefinition = {
  id: 'vault',
  name: 'Vault',
  icon: 'shield-check',
  width: '680px',
  height: '560px',
  render() {
    return `<div id="vault-app-root" class="w-full h-full"></div>`;
  },
  onMount() {
    (window as any).MashVaultCtrl = {
      async unlock(e: Event) {
        e.preventDefault();
        const inp = document.getElementById('vault-master-input') as HTMLInputElement | null;
        const errEl = document.getElementById('vault-unlock-error');
        const pass = inp?.value || '';
        if (pass.length < 4) return;
        await fetchRecords();
        if (records.length > 0) {
          const check = await decryptPayload(pass, records[0]);
          if (!check) {
            if (errEl) {
              errEl.innerText = 'Incorrect master passphrase for existing vault items.';
              errEl.classList.remove('hidden');
            }
            return;
          }
        }
        vaultPassphrase = pass;
        resetAutoLock();
        renderVault();
      },
      lock: lockVault,
      genPassword: () => generateStrongPassword(20),
      setSearch(v: string) {
        searchFilter = v.toLowerCase();
        resetAutoLock();
        renderVault();
      },
      setCategory(v: string) {
        catFilter = (v as any) || 'all';
        resetAutoLock();
        renderVault();
      },
      startAdd() {
        addingNew = true;
        editingId = null;
        resetAutoLock();
        renderVault();
      },
      async startEdit(id: string) {
        if (!vaultPassphrase) return;
        const rec = records.find((r) => r.id === id);
        if (!rec) return;
        if (!revealed.has(id)) {
          const dec = await decryptPayload(vaultPassphrase, rec);
          if (!dec) {
            notifications.add('Vault', 'Could not decrypt this entry with the current passphrase.', 'error');
            return;
          }
          revealed.set(id, dec);
        }
        editingId = id;
        addingNew = false;
        resetAutoLock();
        renderVault();
      },
      cancelForm() {
        addingNew = false;
        editingId = null;
        renderVault();
      },
      async toggleReveal(id: string) {
        if (!vaultPassphrase) return;
        resetAutoLock();
        if (revealed.has(id)) {
          revealed.delete(id);
          renderVault();
          return;
        }
        const rec = records.find((r) => r.id === id);
        if (!rec) return;
        const dec = await decryptPayload(vaultPassphrase, rec);
        if (!dec) {
          notifications.add('Vault', 'Passphrase mismatch for this entry.', 'error');
          return;
        }
        revealed.set(id, dec);
        renderVault();
      },
      async copySecret(id: string) {
        if (!vaultPassphrase) return;
        resetAutoLock();
        let dec = revealed.get(id) || null;
        if (!dec) {
          const rec = records.find((r) => r.id === id);
          if (rec) dec = await decryptPayload(vaultPassphrase, rec);
        }
        if (!dec) {
          notifications.add('Vault', 'Could not decrypt secret.', 'error');
          return;
        }
        try {
          await navigator.clipboard?.writeText(dec.secret);
          notifications.add('Vault', 'Secret copied (auto-clears in 25s).', 'success');
          const copied = dec.secret;
          setTimeout(() => {
            navigator.clipboard?.readText?.().then((cur) => {
              if (cur === copied) void navigator.clipboard?.writeText('');
            }).catch(() => {});
          }, 25000);
        } catch {
          notifications.add('Vault', 'Clipboard blocked. Reveal secret to copy manually.', 'warning');
        }
      },
      async saveEntry(e: Event) {
        e.preventDefault();
        if (!vaultPassphrase) return;
        resetAutoLock();
        const title = (document.getElementById('vf-title') as HTMLInputElement).value.trim().slice(0, 120);
        const category = (document.getElementById('vf-cat') as HTMLSelectElement).value as VaultCategory;
        const username = (document.getElementById('vf-user') as HTMLInputElement).value.trim();
        const url = (document.getElementById('vf-url') as HTMLInputElement).value.trim();
        const secret = (document.getElementById('vf-secret') as HTMLInputElement).value;
        const notes = (document.getElementById('vf-notes') as HTMLTextAreaElement).value.trim();
        if (!title || !secret) return;

        const payload: DecryptedVaultSecret = { username, url, secret, notes };
        const enc = await encryptPayload(vaultPassphrase, payload);
        const existing = editingId ? records.find((r) => r.id === editingId) : null;
        const id = existing?.id || `vault_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        const now = Date.now();
        const uid = auth?.currentUser?.uid || 'guest';

        const rec: EncryptedVaultRecord = {
          id,
          ownerUid: uid,
          title,
          category,
          ciphertext: enc.ciphertext,
          iv: enc.iv,
          salt: enc.salt,
          createdAt: existing?.createdAt || now,
          updatedAt: now
        };

        if (db && auth?.currentUser?.uid) {
          const path = `users/${auth.currentUser.uid}/vault_items/${id}`;
          try {
            await setDoc(doc(db, 'users', auth.currentUser.uid, 'vault_items', id), rec);
          } catch (err: any) {
            try { handleFirestoreError(err, OperationType.WRITE, path); } catch { /* ignore */ }
            notifications.add('Vault Error', 'Failed to sync encrypted entry to cloud.', 'error');
            return;
          }
        } else {
          SESSION_MEMORY_FALLBACK.set(id, rec);
        }

        const idx = records.findIndex((r) => r.id === id);
        if (idx >= 0) records[idx] = rec;
        else records.unshift(rec);
        revealed.set(id, payload);
        addingNew = false;
        editingId = null;
        notifications.add('Vault Saved', `Encrypted "${title}" successfully.`, 'success');
        renderVault();
      },
      async deleteEntry(id: string) {
        const ok = await osConfirm({ title: 'Delete Secret', message: 'Permanently delete this encrypted vault entry?', confirmText: 'Delete', danger: true });
        if (!ok) return;
        resetAutoLock();
        if (db && auth?.currentUser?.uid) {
          await deleteDoc(doc(db, 'users', auth.currentUser.uid, 'vault_items', id)).catch(() => {});
        } else {
          SESSION_MEMORY_FALLBACK.delete(id);
        }
        records = records.filter((r) => r.id !== id);
        revealed.delete(id);
        renderVault();
      }
    };

    void fetchRecords().then(() => renderVault());
  },
  onClose() {
    lockVault();
  }
};
