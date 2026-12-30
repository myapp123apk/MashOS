import { settings } from '../core/settings.ts';
import { filesystem } from '../core/filesystem.ts';
import { authManager, isStrictEmailAddress } from '../core/auth.ts';
import { auth } from '../core/firebase.ts';
import { desktopManager } from '../core/desktopManager.ts';
import { notifications } from '../core/notifications.ts';
import { backgroundRuntime } from '../core/backgroundRuntime.ts';
import { tauriBridge } from '../core/tauriBridge.ts';
import { soundSystem } from '../core/soundSystem.ts';
import { userCloudSync } from '../core/userCloudSync.ts';
import { syncContactsFromCloudNow } from './contactsApp.ts';
import { syncCalendarCloudNow } from './calendarApp.ts';
import { syncStickyNotesCloudNow } from './stickyNotesApp.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, isSafeImageUrl, refreshIcons } from '../core/utils.ts';
import { getVmSandboxOs, isVmSandboxMode } from '../core/vmSandbox.ts';
import { osAlert, osConfirm } from '../core/osDialog.ts';
import { marketService } from '../core/marketService.ts';
import { MASHOS_MAIL_CHANGED_EVENT, mailService } from '../core/mail/mailService.ts';

const GOOGLE_G_ICON_SVG = `<svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"/></svg>`;

function buildGoogleAccountInlineHTML(): string {
  const active = mailService.getActiveAccount();
  const isConnecting = mailService.connecting;
  const isRestoring = mailService.hydrating || mailService.restoringSession;
  const isConfigured = mailService.isOAuthConfigured();

  if (active && active.connectedInSession) {
    return `
      <span class="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-semibold">
        <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
        <span>Google Connected: ${escapeHTML(active.email)}</span>
      </span>
      <button type="button" onclick="window.MashSettingsAppCtrl.openMailApp()"
        class="px-2 py-0.5 rounded-lg bg-white hover:bg-gray-100 border border-gray-300 text-gray-700 text-[10px] font-semibold transition cursor-pointer">
        Open Mail
      </button>
      <button type="button" onclick="window.MashSettingsAppCtrl.disconnectGoogleAccount()"
        class="px-2 py-0.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[10px] font-semibold transition cursor-pointer">
        Disconnect
      </button>
    `;
  }

  if (isRestoring) {
    return `
      <span class="inline-flex items-center space-x-1.5 px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-200 text-[10px] font-semibold">
        <span class="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse"></span>
        <span>Restoring Google Session…</span>
      </span>
    `;
  }

  if (active && !active.connectedInSession) {
    return `
      <span class="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-semibold" title="Linked to your MashOS account across devices until you click Disconnect">
        <span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
        <span>Linked: ${escapeHTML(active.email)}</span>
      </span>
      <button id="settings-connect-google-btn" type="button" onclick="window.MashSettingsAppCtrl.reconnectGoogleAccount()"
        ${isConnecting ? 'disabled' : ''}
        class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-[10px] font-semibold transition cursor-pointer">
        <span>${isConnecting ? 'Connecting…' : 'Refresh Here'}</span>
      </button>
      <button type="button" onclick="window.MashSettingsAppCtrl.disconnectGoogleAccount()"
        class="px-2 py-0.5 rounded-lg bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-700 text-[10px] font-semibold transition cursor-pointer">
        Disconnect
      </button>
    `;
  }

  return `
    <button id="settings-connect-google-btn" type="button" onclick="window.MashSettingsAppCtrl.connectGoogleAccount()"
      ${isConnecting || !isConfigured ? 'disabled' : ''}
      class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-white hover:bg-gray-50 disabled:opacity-60 text-gray-800 border border-gray-300 shadow-xs text-[10px] font-semibold transition cursor-pointer">
      ${GOOGLE_G_ICON_SVG}
      <span>${isConnecting ? 'Connecting…' : isConfigured ? 'Connect Google Account' : 'Google OAuth Unavailable'}</span>
    </button>
  `;
}

function buildGoogleAccountCloudCardHTML(): string {
  const active = mailService.getActiveAccount();
  const isConnecting = mailService.connecting;
  const isRestoring = mailService.hydrating || mailService.restoringSession;
  const isConfigured = mailService.isOAuthConfigured();
  const isConnected = Boolean(active && active.connectedInSession);
  const needsReconnect = Boolean(active && !active.connectedInSession && !isRestoring);

  const statusPill = isConnected
    ? `<span class="inline-flex items-center space-x-1.5 text-emerald-600 text-[11px] font-semibold"><span class="w-2 h-2 rounded-full bg-emerald-500"></span><span>Connected</span></span>`
    : isRestoring
      ? `<span class="inline-flex items-center space-x-1.5 text-sky-600 text-[11px] font-semibold"><span class="w-2 h-2 rounded-full bg-sky-500 animate-pulse"></span><span>Restoring…</span></span>`
      : needsReconnect
        ? `<span class="inline-flex items-center space-x-1.5 text-amber-600 text-[11px] font-semibold"><span class="w-2 h-2 rounded-full bg-amber-500"></span><span>Reconnect Needed</span></span>`
        : `<span class="inline-flex items-center space-x-1.5 text-gray-500 text-[11px] font-semibold"><span class="w-2 h-2 rounded-full bg-gray-400"></span><span>Not Connected</span></span>`;

  const actionButtons = isConnected
    ? `
      <button type="button" onclick="window.MashSettingsAppCtrl.openMailApp()"
        class="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer">
        Open Mail
      </button>
      <button type="button" onclick="window.MashSettingsAppCtrl.openDriveFolder()"
        class="px-3 py-1.5 bg-white hover:bg-gray-50 border border-gray-300 text-gray-800 rounded-lg text-xs font-semibold transition cursor-pointer">
        Open Drive
      </button>
      <button type="button" onclick="window.MashSettingsAppCtrl.openMapsApp()"
        class="px-3 py-1.5 bg-white hover:bg-gray-50 border border-gray-300 text-gray-800 rounded-lg text-xs font-semibold transition cursor-pointer">
        Open Maps
      </button>
      <button type="button" onclick="window.MashSettingsAppCtrl.disconnectGoogleAccount()"
        class="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-lg text-xs font-semibold transition cursor-pointer">
        Disconnect
      </button>
    `
    : isRestoring
      ? `
        <span class="text-xs text-sky-700 font-medium">Restoring your encrypted Google session…</span>
      `
      : needsReconnect
        ? `
          <button type="button" onclick="window.MashSettingsAppCtrl.reconnectGoogleAccount()" ${isConnecting ? 'disabled' : ''}
            class="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white rounded-lg text-xs font-semibold transition cursor-pointer">
            <span>${isConnecting ? 'Connecting…' : 'Reconnect Google Account'}</span>
          </button>
          <button type="button" onclick="window.MashSettingsAppCtrl.disconnectGoogleAccount()"
            class="px-3 py-1.5 bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 rounded-lg text-xs font-semibold transition cursor-pointer">
            Disconnect
          </button>
        `
        : `
          <button type="button" onclick="window.MashSettingsAppCtrl.connectGoogleAccount()" ${isConnecting || !isConfigured ? 'disabled' : ''}
            class="inline-flex items-center gap-2 px-3.5 py-1.5 bg-white hover:bg-gray-50 disabled:opacity-60 text-gray-800 border border-gray-300 shadow-xs rounded-lg text-xs font-semibold transition cursor-pointer">
            ${GOOGLE_G_ICON_SVG}
            <span>${isConnecting ? 'Connecting…' : isConfigured ? 'Connect Google Account' : 'Google OAuth Unavailable'}</span>
          </button>
          <button type="button" onclick="window.MashSettingsAppCtrl.openMapsApp()"
            class="px-3 py-1.5 bg-white hover:bg-gray-50 border border-gray-300 text-gray-800 rounded-lg text-xs font-semibold transition cursor-pointer">
            Open Maps
          </button>
        `;

  return `
    <div class="font-semibold text-gray-800 flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        ${GOOGLE_G_ICON_SVG}
        <span>Connected Google Account</span>
      </div>
      ${statusPill}
    </div>
    ${active ? `
      <div class="flex items-center gap-2.5 p-2.5 bg-white border border-gray-200 rounded-lg">
        <div class="w-8 h-8 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center shrink-0 overflow-hidden">
          ${active.picture && isSafeImageUrl(active.picture)
            ? `<img src="${escapeHTML(active.picture)}" class="w-full h-full object-cover" alt="" />`
            : escapeHTML((active.displayName || active.email).slice(0, 1).toUpperCase())}
        </div>
        <div class="min-w-0 flex-1">
          <div class="font-semibold text-gray-900 text-xs truncate">${escapeHTML(active.displayName || active.email)}</div>
          <div class="text-[11px] text-gray-500 truncate">${escapeHTML(active.email)}</div>
        </div>
      </div>
    ` : ''}
    <p class="text-gray-600 text-xs leading-relaxed">
      Connecting your Google account unlocks your real Gmail inbox and sending in <strong>Mail</strong>, plus your <strong>Drive</strong> folder in <strong>Files</strong>.
      <strong>Maps</strong> works automatically with Google Maps Platform and does not require signing in to Google.
      Your Google link stays encrypted in your MashOS cloud account across all your devices until you click <strong>Disconnect</strong>, and refreshed tokens sync live automatically. On a new browser or after Google's short-lived token expires, click <strong>Refresh Here</strong> / <strong>Reconnect Google Account</strong> if prompted.
    </p>
    <div class="pt-1 flex flex-wrap items-center gap-2">
      ${actionButtons}
    </div>
    <div id="settings-google-cloud-feedback" class="hidden mt-1 text-[11px] font-medium px-2.5 py-1.5 rounded-lg border"></div>
  `;
}

let activeCleanupTab: 'files' | 'apps' = 'files';

function buildCleanupPanelHTML(): string {
  const autoDays = filesystem.getTrashAutoEmptyDays();
  const largestFiles = filesystem.getLargestFiles(10);
  const installedApps = marketService
    .getInstalledIds()
    .map((id) => marketService.getEntry(id))
    .filter((e): e is NonNullable<typeof e> => Boolean(e))
    .sort((a, b) => b.sizeBytes - a.sizeBytes);

  const daysOptions: Array<{ value: 0 | 7 | 30; label: string }> = [
    { value: 0, label: 'Off' },
    { value: 7, label: '7 Days' },
    { value: 30, label: '30 Days' }
  ];

  const rowsHtml = activeCleanupTab === 'files'
    ? (largestFiles.length === 0
      ? `<div class="py-5 text-center text-[11px] text-gray-400">No files saved yet.</div>`
      : largestFiles.map((f) => `
          <div class="flex items-center justify-between gap-2 px-2.5 py-2 bg-white border border-gray-200/80 rounded-lg text-xs">
            <div class="min-w-0 flex-1">
              <div class="font-medium text-gray-800 truncate flex items-center gap-1.5">
                <span class="truncate">${escapeHTML(f.name)}</span>
                ${f.isTrash ? `<span class="text-[10px] text-rose-600 font-semibold shrink-0">Trash</span>` : ''}
              </div>
              <div class="text-[10px] text-gray-400 truncate">${escapeHTML(f.path)}</div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <span class="text-[11px] font-semibold text-gray-700 tabular-nums">${escapeHTML(f.sizeFormatted)}</span>
              <button type="button" data-path="${escapeHTML(f.path)}"
                onclick="window.MashSettingsAppCtrl.deleteLargestFile(this.dataset.path, ${f.isTrash ? 'true' : 'false'})"
                class="px-2 py-1 text-[10px] font-semibold rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 transition cursor-pointer whitespace-nowrap">
                ${f.isTrash ? 'Purge' : 'Delete'}
              </button>
            </div>
          </div>
        `).join(''))
    : (installedApps.length === 0
      ? `<div class="py-5 text-center text-[11px] text-gray-400">No Market apps installed.</div>`
      : installedApps.map((app) => `
          <div class="flex items-center justify-between gap-2 px-2.5 py-2 bg-white border border-gray-200/80 rounded-lg text-xs">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <div class="w-7 h-7 ${escapeHTML(app.iconBg)} rounded-lg flex items-center justify-center text-white shrink-0">
                <i data-lucide="${escapeHTML(app.icon)}" class="w-3.5 h-3.5"></i>
              </div>
              <div class="min-w-0">
                <div class="font-medium text-gray-800 truncate">${escapeHTML(app.name)}</div>
                <div class="text-[10px] text-gray-400">${escapeHTML(app.category)}</div>
              </div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <span class="text-[11px] font-semibold text-gray-700 tabular-nums">${escapeHTML(app.sizeLabel)}</span>
              <button type="button" onclick="window.MashSettingsAppCtrl.uninstallMarketAppFromSettings('${escapeHTML(app.id)}')"
                class="px-2 py-1 text-[10px] font-semibold rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 transition cursor-pointer whitespace-nowrap">
                Uninstall
              </button>
            </div>
          </div>
        `).join(''));

  return `
    <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-gray-200">
      <div>
        <div class="text-xs font-bold text-gray-800 flex items-center gap-1.5">
          <i data-lucide="sparkles" class="w-3.5 h-3.5 text-amber-600"></i>
          <span>Storage Cleanup &amp; Auto-Empty</span>
        </div>
        <div class="text-[11px] text-gray-500">Quickly remove large files or apps and automatically purge old Trash items.</div>
      </div>
      <div class="flex items-center gap-1.5 text-[11px]">
        <span class="text-gray-600 font-medium whitespace-nowrap">Trash auto-empty:</span>
        <div class="inline-flex rounded-lg border border-gray-200 bg-white overflow-hidden">
          ${daysOptions.map((opt) => `
            <button type="button" onclick="window.MashSettingsAppCtrl.setTrashAutoEmpty(${opt.value})"
              class="px-2 py-1 text-[10px] font-semibold transition cursor-pointer whitespace-nowrap ${
                autoDays === opt.value
                  ? 'bg-blue-600 text-white'
                  : 'text-gray-600 hover:bg-gray-100'
              }">
              ${opt.label}
            </button>
          `).join('')}
        </div>
      </div>
    </div>

    <div class="flex items-center justify-between gap-2">
      <div class="inline-flex rounded-lg border border-gray-200 bg-white overflow-hidden">
        <button type="button" onclick="window.MashSettingsAppCtrl.setCleanupTab('files')"
          class="px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${activeCleanupTab === 'files' ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}">
          Largest Files (${largestFiles.length})
        </button>
        <button type="button" onclick="window.MashSettingsAppCtrl.setCleanupTab('apps')"
          class="px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${activeCleanupTab === 'apps' ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}">
          Installed Apps (${installedApps.length})
        </button>
      </div>
      <button type="button" onclick="window.MashSettingsAppCtrl.emptyTrashFromSettings()"
        class="px-2.5 py-1 bg-white hover:bg-rose-50 border border-gray-200 hover:border-rose-300 text-gray-700 hover:text-rose-700 rounded-lg text-[11px] font-semibold transition cursor-pointer">
        Empty Trash Now
      </button>
    </div>

    <div class="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
      ${rowsHtml}
    </div>
  `;
}

function buildStorageWidgetHTML(): string {
  const b = filesystem.getStorageBreakdown();
  const minDisplayPct = b.totalSizeBytes > 0 && b.percentUsed < 1.5 ? 1.5 : b.percentUsed;
  const nonZeroCats = b.categories.filter(c => c.bytes > 0);
  const segmentsHtml = nonZeroCats.map(c => {
    const share = b.totalSizeBytes > 0 ? (c.bytes / b.totalSizeBytes) * minDisplayPct : 0;
    return `<div class="h-full ${c.colorClass} transition-all" style="width:${share.toFixed(2)}%" title="${escapeHTML(c.label)}: ${escapeHTML(c.sizeFormatted)} (${c.count} files)"></div>`;
  }).join('');

  const alertHtml = (b.isWarning || b.isFull)
    ? `
      <div class="flex items-center justify-between gap-3 p-2.5 rounded-lg border text-xs ${b.isFull ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-amber-50 border-amber-200 text-amber-900'}">
        <div class="flex items-center gap-2 min-w-0">
          <i data-lucide="alert-triangle" class="w-4 h-4 shrink-0 ${b.isFull ? 'text-rose-600' : 'text-amber-600'}"></i>
          <span><strong>${b.isFull ? 'Storage limit reached' : `Approaching ${escapeHTML(b.maxFormatted)} limit`}</strong> — ${escapeHTML(b.sizeFormatted)} used (${escapeHTML(b.remainingFormatted)} free).</span>
        </div>
        ${b.trash.bytes > 0 ? `
          <button type="button" onclick="window.MashSettingsAppCtrl.emptyTrashFromSettings()"
            class="px-2.5 py-1 bg-white border rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer transition ${b.isFull ? 'border-rose-300 text-rose-800 hover:bg-rose-100' : 'border-amber-300 text-amber-800 hover:bg-amber-100'}">
            Empty Trash (${escapeHTML(b.trash.sizeFormatted)})
          </button>
        ` : ''}
      </div>
    `
    : '';

  return `
    ${alertHtml}
    <div class="flex items-center justify-between text-xs gap-2">
      <div class="font-semibold text-gray-800">Account Storage Quota</div>
      <div class="tabular-nums font-semibold ${b.isFull ? 'text-rose-600' : b.isWarning ? 'text-amber-700' : 'text-gray-700'}">
        ${escapeHTML(b.sizeFormatted)} of ${escapeHTML(b.maxFormatted)} used
      </div>
    </div>
    <div class="relative w-full h-3 bg-gray-200 rounded-full overflow-hidden flex" title="${b.percentUsed.toFixed(1)}% of ${escapeHTML(b.maxFormatted)} used">
      ${segmentsHtml}
      <span class="absolute top-0 bottom-0 w-px bg-gray-500/50" style="left:90%" title="4.5 GB warning threshold"></span>
    </div>
    <div class="flex items-center justify-between text-[11px] text-gray-500 tabular-nums">
      <span>${b.percentUsed.toFixed(1)}% used · 4.5 GB warning threshold</span>
      <span>${escapeHTML(b.remainingFormatted)} free of ${escapeHTML(b.maxFormatted)}</span>
    </div>
    <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 pt-1">
      ${b.categories.map(c => {
        const unit = c.key === 'apps'
          ? (c.count === 1 ? 'app' : 'apps')
          : (c.count === 1 ? 'file' : 'files');
        return `
        <div class="p-2 bg-white border border-gray-200/80 rounded-lg">
          <div class="flex items-center gap-1.5 text-[11px] text-gray-600">
            <span class="w-2 h-2 rounded-full shrink-0 ${c.dotClass}"></span>
            <span class="truncate font-medium">${escapeHTML(c.label)}</span>
          </div>
          <div class="mt-1 text-xs font-bold text-gray-900 tabular-nums">${escapeHTML(c.sizeFormatted)}</div>
          <div class="text-[10px] text-gray-400 tabular-nums">${c.count} ${unit}</div>
        </div>
        `;
      }).join('')}
    </div>
  `;
}

export const settingsApp: AppDefinition = {
  id: 'settings',
  name: 'Settings',
  icon: 'settings',
  width: '760px',
  height: '540px',
  render() {
    const inVm = isVmSandboxMode();
    const vmOs = inVm ? getVmSandboxOs() : 'default';
    const vmName = vmOs === 'win11' ? 'Windows 11 Guest' : vmOs === 'macos' ? 'macOS Guest' : 'Guest User';
    const user: import('../core/types.ts').UserAccount = inVm
      ? {
          uid: 'vm-sandbox-guest',
          username: 'guest',
          cleanUsername: 'guest',
          fullname: vmName,
          email: 'Isolated Guest VM (No Host Account Data)',
          userId: 'GUEST-VM',
          createdAt: Date.now(),
          photoURL: undefined,
          emoji: vmOs === 'win11' ? '🪟' : vmOs === 'macos' ? '🍎' : '🖥️'
        }
      : (authManager.getDisplayUser() || {
          uid: 'guest',
          username: 'guest',
          cleanUsername: 'guest',
          fullname: 'Guest User',
          email: 'guest@mashos.local',
          userId: 'MO----',
          createdAt: Date.now(),
          photoURL: undefined,
          emoji: '🧬'
        });
    const isCloudActive = !inVm && Boolean(auth?.currentUser && user.uid !== 'guest');
    const authEmail = inVm ? '' : (auth?.currentUser?.email || user.email || '').trim().toLowerCase();
    const isRealEmail = !inVm && Boolean(authEmail && isStrictEmailAddress(authEmail));
    const safePhoto = !inVm && user.photoURL && isSafeImageUrl(user.photoURL) ? user.photoURL : '';
    const metrics = filesystem.getTotalStorageMetrics();

    return `
      <div class="flex h-full bg-white text-gray-800" id="mash-settings-main">
        <!-- Settings Sidebar -->
        <div class="w-56 bg-gray-50 border-r border-gray-200 p-3 space-y-1 select-none overflow-y-auto">
          <div class="text-[10px] font-bold text-gray-400 uppercase tracking-wider px-2 py-1">Preferences</div>
          <button onclick="window.MashSettingsAppCtrl.switchTab('account')" id="set-tab-account" data-set-active="true"
            class="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold flex items-center space-x-2.5 transition cursor-pointer">
            <i data-lucide="user" class="w-4 h-4"></i>
            <span>Account</span>
          </button>
          <button onclick="window.MashSettingsAppCtrl.switchTab('appearance')" id="set-tab-appearance"
            class="w-full text-left px-3 py-2 rounded-xl text-xs text-gray-700 hover:bg-gray-100 transition cursor-pointer flex items-center space-x-2.5">
            <i data-lucide="palette" class="w-4 h-4"></i>
            <span>Appearance & Themes</span>
          </button>
          <button onclick="window.MashSettingsAppCtrl.switchTab('wallpaper')" id="set-tab-wallpaper"
            class="w-full text-left px-3 py-2 rounded-xl text-xs text-gray-700 hover:bg-gray-100 transition cursor-pointer flex items-center space-x-2.5">
            <i data-lucide="image" class="w-4 h-4"></i>
            <span>Wallpaper</span>
          </button>
          <button onclick="window.MashSettingsAppCtrl.switchTab('icons')" id="set-tab-icons"
            class="w-full text-left px-3 py-2 rounded-xl text-xs text-gray-700 hover:bg-gray-100 transition cursor-pointer flex items-center space-x-2.5">
            <i data-lucide="grid" class="w-4 h-4"></i>
            <span>Icon Sizing</span>
          </button>
          <button onclick="window.MashSettingsAppCtrl.switchTab('windows')" id="set-tab-windows"
            class="w-full text-left px-3 py-2 rounded-xl text-xs text-gray-700 hover:bg-gray-100 transition cursor-pointer flex items-center space-x-2.5">
            <i data-lucide="app-window" class="w-4 h-4 text-sky-600"></i>
            <span class="font-semibold text-gray-900">Window Controls</span>
          </button>
          <button onclick="window.MashSettingsAppCtrl.switchTab('shortcuts')" id="set-tab-shortcuts"
            class="w-full text-left px-3 py-2 rounded-xl text-xs text-gray-700 hover:bg-gray-100 transition cursor-pointer flex items-center justify-between">
            <div class="flex items-center space-x-2.5">
              <i data-lucide="keyboard" class="w-4 h-4 text-indigo-600"></i>
              <span class="font-semibold text-gray-900">Shortcuts</span>
            </div>
            <span class="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded font-mono font-bold">Ctrl+/</span>
          </button>
          <button onclick="window.MashSettingsAppCtrl.switchTab('cloud')" id="set-tab-cloud"
            class="w-full text-left px-3 py-2 rounded-xl text-xs text-gray-700 hover:bg-gray-100 transition cursor-pointer flex items-center space-x-2.5">
            <i data-lucide="cloud" class="w-4 h-4"></i>
            <span>Cloud Storage</span>
          </button>
          <button onclick="window.MashSettingsAppCtrl.switchTab('notifications')" id="set-tab-notifications"
            class="w-full text-left px-3 py-2 rounded-xl text-xs text-gray-700 hover:bg-gray-100 transition cursor-pointer flex items-center space-x-2.5">
            <i data-lucide="bell" class="w-4 h-4 text-sky-600"></i>
            <span>Notifications &amp; Background</span>
          </button>

          <button onclick="window.MashSettingsAppCtrl.switchTab('google')" id="set-tab-google"
            class="w-full text-left px-3 py-2 rounded-xl text-xs text-gray-700 hover:bg-gray-100 transition cursor-pointer flex items-center space-x-2.5">
            <i data-lucide="cloud" class="w-4 h-4"></i>
            <span>Cloud Account</span>
          </button>
          <button onclick="window.MashSettingsAppCtrl.switchTab('recovery')" id="set-tab-recovery"
            class="w-full text-left px-3 py-2 rounded-xl text-xs text-gray-700 hover:bg-gray-100 transition cursor-pointer flex items-center space-x-2.5">
            <i data-lucide="shield-alert" class="w-4 h-4"></i>
            <span>Recovery & Reset</span>
          </button>
          <button onclick="window.MashSettingsAppCtrl.switchTab('about')" id="set-tab-about"
            class="w-full text-left px-3 py-2 rounded-xl text-xs text-gray-700 hover:bg-gray-100 transition cursor-pointer flex items-center space-x-2.5">
            <i data-lucide="info" class="w-4 h-4"></i>
            <span>About MashOS</span>
          </button>

          <div id="set-sidebar-pwa-wrap" class="pt-3 mt-3 border-t border-gray-200">
            <button id="set-sidebar-pwa-btn" type="button" onclick="window.MashSettingsAppCtrl.triggerPwaInstall()"
              class="w-full px-3 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition cursor-pointer flex items-center justify-center space-x-2">
              <i data-lucide="download" class="w-3.5 h-3.5 shrink-0"></i>
              <span>Install MashOS Desktop</span>
            </button>
            <div id="set-sidebar-pwa-installed" class="hidden px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold flex items-center justify-center space-x-1.5">
              <i data-lucide="check-circle-2" class="w-3.5 h-3.5 shrink-0"></i>
              <span>Desktop App Installed</span>
            </div>
          </div>
        </div>

        <!-- Settings Content Pane -->
        <div class="flex-1 overflow-y-auto p-6" id="settings-pane-container">
          <!-- Account & Profile Section -->
          <div id="set-pane-account" class="space-y-6">
            <div class="flex items-center justify-between border-b pb-2">
              <div>
                <h3 class="text-base font-bold text-gray-900">User Profile & Account</h3>
                <p class="text-xs text-gray-500">Edit your display avatar, emoji, name, email, and view your MO ID</p>
              </div>
              <button onclick="window.MashCore.auth.logout()" class="px-3.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center space-x-1.5">
                <i data-lucide="log-out" class="w-3.5 h-3.5"></i>
                <span>Sign Out</span>
              </button>
            </div>

            <!-- Current Profile Preview Card -->
            <div class="flex items-center space-x-4 p-4 bg-gradient-to-r from-gray-50 to-amber-50/40 rounded-2xl border border-gray-200">
              <div id="settings-profile-preview-avatar" class="w-16 h-16 rounded-full bg-gradient-to-tr from-amber-400 to-amber-600 text-white font-bold text-2xl flex items-center justify-center shadow-md overflow-hidden relative group">
                ${safePhoto ? `<img src="${escapeHTML(safePhoto)}" class="w-full h-full object-cover" alt="avatar" />` : escapeHTML(user.emoji || user.fullname.substring(0, 2).toUpperCase())}
              </div>
              <div class="flex-1 min-w-0">
                <div class="flex items-center space-x-2">
                  <h4 class="font-bold text-sm text-gray-900 truncate" id="settings-profile-preview-name">${escapeHTML(user.fullname)}</h4>
                  <span class="px-2 py-0.5 bg-amber-100 text-amber-800 text-[10px] font-mono font-bold rounded-md border border-amber-300/80 shadow-xs" id="settings-profile-preview-id">
                    ${escapeHTML(user.userId || 'MO----')}
                  </span>
                </div>
                <p class="text-xs text-gray-500 mt-0.5" id="settings-profile-preview-email">${escapeHTML(user.email || user.username)}</p>
                <div class="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                  <span id="settings-auth-status-badge" class="flex items-center space-x-1 ${isCloudActive ? 'text-emerald-600' : 'text-amber-600'} font-medium">
                    <i data-lucide="${isCloudActive ? 'shield-check' : 'hard-drive'}" class="w-3.5 h-3.5"></i>
                    <span>${isCloudActive ? 'Firebase Cloud Auth Active' : 'Local Guest Mode'}</span>
                  </span>
                  ${!inVm ? `
                    <span id="settings-google-account-controls" class="inline-flex flex-wrap items-center gap-1.5">
                      ${buildGoogleAccountInlineHTML()}
                    </span>
                    <button type="button" id="settings-reset-pw-btn" onclick="window.MashSettingsAppCtrl.sendPasswordReset()" class="${isRealEmail ? '' : 'hidden '}text-[10px] text-indigo-600 hover:underline font-semibold cursor-pointer">Reset Password</button>
                  ` : ''}
                </div>
                <div id="settings-google-account-feedback" class="hidden mt-2 text-[11px] font-medium px-2.5 py-1.5 rounded-lg border"></div>
              </div>
            </div>

            <!-- Edit Form -->
            <div class="p-5 bg-white border border-gray-200 rounded-2xl shadow-xs space-y-4">
              <h4 class="text-xs font-bold uppercase tracking-wider text-gray-500">Edit Profile Information</h4>

              <!-- Emoji Avatar Picker -->
              <div>
                <label class="block text-xs font-semibold text-gray-700 mb-1.5">Choose Avatar Emoji</label>
                <div class="flex flex-wrap gap-2 pt-1" id="profile-emoji-selector">
                  ${['👨‍💻', '🚀', '⚡', '🧬', '👑', '🎯', '🔥', '🌟', '🎨', '🤖', '🐱', '🦊', '🧙‍♂️', '👾', '🦄', '🏄‍♂️', '💡', '🛡️'].map(emoji => `
                    <button type="button" onclick="window.MashSettingsAppCtrl.selectEmoji('${emoji}')"
                      class="w-9 h-9 rounded-xl bg-gray-50 hover:bg-amber-100 border border-gray-200 hover:border-amber-400 flex items-center justify-center text-lg transition cursor-pointer active:scale-95">
                      ${emoji}
                    </button>
                  `).join('')}
                </div>
              </div>

              <!-- Or Custom Picture URL / Upload -->
              <div>
                <label class="block text-xs font-semibold text-gray-700 mb-1">Or Profile Picture URL / Upload</label>
                <div class="flex items-center space-x-2">
                  <input type="url" id="profile-input-photourl" value="${escapeHTML(user.photoURL || '')}" placeholder="https://... or upload below"
                    class="flex-1 px-3 py-2 border border-gray-200 rounded-xl text-xs outline-none focus:ring-1 focus:ring-amber-500 bg-gray-50/50" />
                  <label class="px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center space-x-1">
                    <i data-lucide="upload" class="w-3.5 h-3.5"></i>
                    <span>Upload</span>
                    <input type="file" accept="image/*" class="hidden" onchange="window.MashSettingsAppCtrl.handlePhotoUpload(this)" />
                  </label>
                </div>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <!-- Full Name -->
                <div>
                  <label class="block text-xs font-semibold text-gray-700 mb-1">Display Name</label>
                  <input type="text" id="profile-input-fullname" value="${escapeHTML(user.fullname)}" placeholder="Your full name"
                    class="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs outline-none focus:ring-1 focus:ring-amber-500 bg-gray-50/50" />
                </div>

                <!-- Email Address -->
                <div>
                  <label class="block text-xs font-semibold text-gray-700 mb-1">Email Address</label>
                  <input type="email" id="profile-input-email" value="${escapeHTML(user.email || '')}" placeholder="email@example.com"
                    class="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs outline-none focus:ring-1 focus:ring-amber-500 bg-gray-50/50" />
                </div>
              </div>

              <!-- Permanent MashOS ID (MOxxxx) - Once randomized, it's done -->
              <div>
                <div class="flex items-center justify-between mb-1">
                  <label class="block text-xs font-semibold text-gray-700">Permanent MashOS ID</label>
                  <span class="text-[10px] text-emerald-700 font-semibold flex items-center space-x-1">
                    <i data-lucide="lock" class="w-3 h-3"></i>
                    <span>Immutable</span>
                  </span>
                </div>
                <div class="flex items-center space-x-2">
                  <div class="px-3.5 py-2 border border-amber-300 rounded-xl text-xs font-mono font-bold tracking-wider text-amber-950 bg-amber-50/80 select-all shadow-xs flex items-center space-x-2">
                    <i data-lucide="shield-check" class="w-4 h-4 text-emerald-600"></i>
                    <span id="profile-display-userid">${escapeHTML(user.userId || 'MO----')}</span>
                  </div>
                  <input type="hidden" id="profile-input-userid" value="${escapeHTML(user.userId || 'MO----')}" />
                  <button type="button" onclick="window.MashSettingsAppCtrl.copyUserId()"
                    class="px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center space-x-1">
                    <i data-lucide="copy" class="w-3.5 h-3.5"></i>
                    <span>Copy</span>
                  </button>
                </div>
                <p class="text-[11px] text-gray-400 mt-1">Your MashOS ID is assigned once upon account creation and is permanent across all your devices.</p>
              </div>

              <div id="profile-save-status" class="hidden text-xs py-1.5 px-3 rounded-lg font-medium"></div>

              <!-- Save Action -->
              <div class="pt-2 flex justify-end">
                <button type="button" onclick="window.MashSettingsAppCtrl.saveProfile()"
                  id="profile-save-btn"
                  class="px-5 py-2.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl text-xs shadow-md transition cursor-pointer flex items-center space-x-2 active:scale-95">
                  <i data-lucide="check" class="w-4 h-4"></i>
                  <span>Save Profile</span>
                </button>
              </div>
            </div>
          </div>

          <!-- Appearance & Advanced Theme Builder Section -->
          <div id="set-pane-appearance" class="hidden space-y-6">
            <div class="flex items-center justify-between border-b border-gray-200 pb-2">
              <div>
                <h3 class="text-base font-bold text-gray-900">Appearance &amp; Theme Builder</h3>
                <p class="text-xs text-gray-500">Customize system theme, accent color, glass blur intensity, window opacity, and UI audio</p>
              </div>
              <button type="button" onclick="window.MashSettingsAppCtrl.resetThemeBuilder()"
                class="px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-gray-700 transition cursor-pointer flex items-center space-x-1.5">
                <i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i>
                <span>Reset Defaults</span>
              </button>
            </div>

            <!-- Base System Theme -->
            <div class="space-y-2">
              <label class="text-xs font-semibold text-gray-700">System Base Theme</label>
              <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
                ${['dark', 'light', 'matrix', 'cyber', 'ocean', 'amoled'].map(t => `
                  <div onclick="window.MashSettingsAppCtrl.changeTheme('${t}')"
                    class="p-3 rounded-xl border cursor-pointer transition flex items-center justify-between ${settings.theme === t ? 'bg-blue-50/70 shadow-xs' : 'border-gray-200 bg-gray-50 hover:bg-gray-100'}"
                    style="${settings.theme === t ? `border-color: ${escapeHTML(settings.accentColor)};` : ''}">
                    <span class="text-xs font-semibold text-gray-800 capitalize">${t}</span>
                    <span class="w-4 h-4 rounded-full ${t === 'matrix' ? 'bg-green-500' : t === 'cyber' ? 'bg-pink-500' : t === 'ocean' ? 'bg-sky-500' : t === 'amoled' ? 'bg-black' : t === 'light' ? 'bg-white border' : 'bg-gray-800'}"></span>
                  </div>
                `).join('')}
              </div>
            </div>

            <!-- Advanced Theme Builder Card -->
            <div class="p-4 bg-white border border-gray-200 rounded-2xl space-y-4">
              <div class="flex items-center justify-between">
                <div class="text-xs font-bold text-gray-900 flex items-center space-x-1.5">
                  <i data-lucide="sliders" class="w-4 h-4 text-blue-600"></i>
                  <span>Advanced Glass &amp; Accent Studio</span>
                </div>
                <span class="text-[10px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">Cloud Synced</span>
              </div>

              <!-- Live Miniature Window Preview -->
              <div class="relative rounded-xl overflow-hidden border border-gray-200 p-4 flex items-center justify-center min-h-[126px]"
                style="background-image: linear-gradient(135deg, #1e293b 0%, #312e81 45%, #0f172a 100%); background-size: cover;">
                <div class="absolute inset-0 opacity-60 pointer-events-none"
                  style="background: radial-gradient(circle at 22% 30%, ${escapeHTML(settings.accentColor)}, transparent 55%), radial-gradient(circle at 82% 72%, #38bdf8, transparent 50%);"
                  id="tb-preview-ambient"></div>
                <div id="tb-preview-window"
                  class="relative w-full max-w-sm rounded-xl border border-white/30 overflow-hidden shadow-lg"
                  style="background: rgba(${settings.theme === 'light' ? '248, 250, 255' : '20, 22, 30'}, ${settings.glassOpacity.toFixed(2)}); backdrop-filter: blur(${Math.round(settings.blurIntensity)}px); -webkit-backdrop-filter: blur(${Math.round(settings.blurIntensity)}px);">
                  <div class="px-3 py-2 border-b border-white/15 flex items-center justify-between">
                    <div class="flex items-center space-x-1.5">
                      <span class="w-2.5 h-2.5 rounded-full bg-red-400"></span>
                      <span class="w-2.5 h-2.5 rounded-full bg-amber-400"></span>
                      <span class="w-2.5 h-2.5 rounded-full bg-emerald-400"></span>
                    </div>
                    <span class="text-[10px] font-semibold ${settings.theme === 'light' ? 'text-slate-800' : 'text-white/90'}">Glass Window Preview</span>
                    <span class="text-[10px] font-mono tabular-nums ${settings.theme === 'light' ? 'text-slate-500' : 'text-white/60'}" id="tb-preview-meta">${Math.round(settings.blurIntensity)}px · ${Math.round(settings.glassOpacity * 100)}%</span>
                  </div>
                  <div class="p-3 space-y-2.5">
                    <div class="flex items-center justify-between gap-3">
                      <div class="text-[11px] ${settings.theme === 'light' ? 'text-slate-700' : 'text-slate-200'}">
                        Live window surface &amp; accent tint
                      </div>
                      <button id="tb-preview-cta" type="button"
                        class="px-2.5 py-1 rounded-lg text-[10px] font-semibold text-white shrink-0 shadow-xs"
                        style="background-color: ${escapeHTML(settings.accentColor)};">
                        Active Accent
                      </button>
                    </div>
                    <div class="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                      <div id="tb-preview-bar" class="h-full w-2/3 rounded-full transition-colors" style="background-color: ${escapeHTML(settings.accentColor)};"></div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Interactive Theme Accent Color Picker -->
              <div class="space-y-3 pt-1">
                <div class="flex items-center justify-between text-xs gap-2">
                  <div>
                    <span class="font-semibold text-gray-700">Theme Accent Color</span>
                    <p class="text-[11px] text-gray-400">Applies across window focus rings, Start filters, Spotlight selection, and active controls</p>
                  </div>
                  <span id="tb-accent-hex-label" class="font-mono text-[11px] font-bold text-gray-700 uppercase tabular-nums shrink-0">${escapeHTML(settings.accentColor)}</span>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  ${[
                    { hex: '#3b82f6', label: 'Cobalt Blue' },
                    { hex: '#6366f1', label: 'Indigo' },
                    { hex: '#8b5cf6', label: 'Violet' },
                    { hex: '#ec4899', label: 'Rose Pink' },
                    { hex: '#ef4444', label: 'Crimson' },
                    { hex: '#f97316', label: 'Sunset Orange' },
                    { hex: '#f59e0b', label: 'Amber Gold' },
                    { hex: '#10b981', label: 'Emerald' },
                    { hex: '#14b8a6', label: 'Teal' },
                    { hex: '#0ea5e9', label: 'Sky Cyan' },
                    { hex: '#84cc16', label: 'Lime Green' },
                    { hex: '#64748b', label: 'Graphite Slate' }
                  ].map(swatch => `
                    <button type="button" data-accent-swatch="${swatch.hex}" onclick="window.MashSettingsAppCtrl.setAccentColor('${swatch.hex}')"
                      title="${swatch.label} (${swatch.hex})"
                      class="w-7 h-7 rounded-lg border-2 transition cursor-pointer active:scale-95 flex items-center justify-center ${settings.accentColor.toLowerCase() === swatch.hex ? 'border-gray-900 scale-110 ring-2 ring-offset-1 ring-gray-400' : 'border-white shadow-xs hover:scale-105'}"
                      style="background-color: ${swatch.hex};">
                      ${settings.accentColor.toLowerCase() === swatch.hex ? '<span class="w-1.5 h-1.5 rounded-full bg-white shadow"></span>' : ''}
                    </button>
                  `).join('')}
                </div>
                <div class="flex flex-wrap items-center gap-2 pt-1">
                  <label class="flex items-center space-x-2 px-2.5 py-1.5 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 cursor-pointer text-[11px] font-semibold text-gray-700">
                    <input type="color" id="tb-accent-color-input" value="${escapeHTML(settings.accentColor)}"
                      oninput="window.MashSettingsAppCtrl.previewAccentColor(this.value)"
                      onchange="window.MashSettingsAppCtrl.setAccentColor(this.value)"
                      class="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0" />
                    <span>Color Wheel</span>
                  </label>
                  <div class="flex items-center space-x-1.5">
                    <input type="text" id="tb-accent-hex-input" value="${escapeHTML(settings.accentColor.toUpperCase())}" maxlength="7" placeholder="#3B82F6"
                      oninput="window.MashSettingsAppCtrl.onHexAccentInput(this.value)"
                      onkeydown="if(event.key==='Enter'){ event.preventDefault(); window.MashSettingsAppCtrl.commitHexAccentInput(); }"
                      class="w-24 px-2.5 py-1.5 rounded-xl border border-gray-200 bg-gray-50 font-mono text-xs font-semibold text-gray-800 uppercase outline-none focus:border-gray-400" />
                    <button type="button" onclick="window.MashSettingsAppCtrl.commitHexAccentInput()"
                      class="px-3 py-1.5 rounded-xl text-[11px] font-semibold text-white transition cursor-pointer shadow-xs"
                      style="background-color: ${escapeHTML(settings.accentColor)};" id="tb-accent-apply-btn">
                      Apply
                    </button>
                  </div>
                </div>
              </div>

              <!-- Blur Intensity Slider -->
              <div class="space-y-1.5 pt-2 border-t border-gray-100">
                <div class="flex items-center justify-between text-xs">
                  <label for="tb-blur-slider" class="font-semibold text-gray-700">Glass Blur Intensity</label>
                  <span id="tb-blur-value-label" class="font-mono text-[11px] font-bold text-gray-800 tabular-nums">${Math.round(settings.blurIntensity)}px</span>
                </div>
                <input id="tb-blur-slider" type="range" min="0" max="36" step="1" value="${Math.round(settings.blurIntensity)}"
                  oninput="window.MashSettingsAppCtrl.previewBlurIntensity(Number(this.value))"
                  onchange="window.MashSettingsAppCtrl.commitBlurIntensity(Number(this.value))"
                  class="w-full h-1.5 bg-gray-200 rounded-lg cursor-pointer"
                  style="accent-color: ${escapeHTML(settings.accentColor)};" />
                <div class="flex justify-between text-[10px] text-gray-400">
                  <span>0px (Crisp)</span>
                  <span>18px (Balanced)</span>
                  <span>36px (Deep Frost)</span>
                </div>
              </div>

              <!-- Window Glass Opacity Slider -->
              <div class="space-y-1.5 pt-2 border-t border-gray-100">
                <div class="flex items-center justify-between text-xs">
                  <label for="tb-opacity-slider" class="font-semibold text-gray-700">Window Glass Opacity</label>
                  <span id="tb-opacity-value-label" class="font-mono text-[11px] font-bold text-gray-800 tabular-nums">${Math.round(settings.glassOpacity * 100)}%</span>
                </div>
                <input id="tb-opacity-slider" type="range" min="35" max="98" step="1" value="${Math.round(settings.glassOpacity * 100)}"
                  oninput="window.MashSettingsAppCtrl.previewGlassOpacity(Number(this.value))"
                  onchange="window.MashSettingsAppCtrl.commitGlassOpacity(Number(this.value))"
                  class="w-full h-1.5 bg-gray-200 rounded-lg cursor-pointer"
                  style="accent-color: ${escapeHTML(settings.accentColor)};" />
                <div class="flex justify-between text-[10px] text-gray-400">
                  <span>35% (Sheer)</span>
                  <span>75% (Standard)</span>
                  <span>98% (Opaque)</span>
                </div>
              </div>
            </div>

            <!-- System Audio & Sound Effects Card -->
            <div class="p-4 bg-white border border-gray-200 rounded-2xl space-y-3.5">
              <div class="flex items-center justify-between">
                <div class="text-xs font-bold text-gray-900 flex items-center space-x-1.5">
                  <i data-lucide="volume-2" class="w-4 h-4 text-indigo-600"></i>
                  <span>System Audio &amp; Window Sound Effects</span>
                </div>
                <button type="button" id="set-audio-mute-btn" onclick="window.MashSettingsAppCtrl.toggleAudioMute()"
                  class="px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition ${soundSystem.isMutedState() ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100'}">
                  ${soundSystem.isMutedState() ? 'Unmute Audio' : 'Mute Audio'}
                </button>
              </div>

              <label class="flex items-center justify-between text-xs text-gray-700 cursor-pointer pt-1">
                <span>Play Web Audio sound effects (window clicks, minimize, restore &amp; errors)</span>
                <input id="set-sfx-enabled-toggle" type="checkbox" ${soundSystem.isSoundEffectsEnabled() ? 'checked' : ''}
                  onchange="window.MashSettingsAppCtrl.toggleSfxEnabled(this.checked)"
                  class="w-4 h-4 rounded cursor-pointer"
                  style="accent-color: ${escapeHTML(settings.accentColor)};" />
              </label>

              <div class="space-y-1.5 pt-2 border-t border-gray-100">
                <div class="flex items-center justify-between text-xs">
                  <label for="set-master-volume-slider" class="font-semibold text-gray-700">Master Volume</label>
                  <span id="set-master-volume-label" class="font-mono text-[11px] font-bold text-gray-800 tabular-nums">${Math.round(soundSystem.getRawVolume() * 100)}%</span>
                </div>
                <input id="set-master-volume-slider" type="range" min="0" max="100" step="1" value="${Math.round(soundSystem.getRawVolume() * 100)}"
                  oninput="window.MashSettingsAppCtrl.previewMasterVolume(Number(this.value))"
                  onchange="window.MashSettingsAppCtrl.commitMasterVolume(Number(this.value))"
                  class="w-full h-1.5 bg-gray-200 rounded-lg cursor-pointer"
                  style="accent-color: ${escapeHTML(settings.accentColor)};" />
              </div>

              <div class="flex flex-wrap items-center gap-2 pt-1">
                <span class="text-[11px] font-medium text-gray-500 mr-1">Preview SFX:</span>
                <button type="button" onclick="window.MashSettingsAppCtrl.testSfx('click')"
                  class="px-2.5 py-1 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 text-[11px] font-semibold text-gray-700 transition cursor-pointer">
                  Test Click
                </button>
                <button type="button" onclick="window.MashSettingsAppCtrl.testSfx('minimize')"
                  class="px-2.5 py-1 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 text-[11px] font-semibold text-gray-700 transition cursor-pointer">
                  Test Minimize
                </button>
                <button type="button" onclick="window.MashSettingsAppCtrl.testSfx('error')"
                  class="px-2.5 py-1 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 text-[11px] font-semibold text-gray-700 transition cursor-pointer">
                  Test Error
                </button>
              </div>
            </div>
          </div>

          <!-- Wallpaper Section -->
          <div id="set-pane-wallpaper" class="hidden space-y-6">
            <div class="flex items-center justify-between border-b pb-2">
              <div>
                <h3 class="text-base font-bold text-gray-900">Desktop Wallpaper</h3>
                <p class="text-xs text-gray-500">Choose from ${desktopManager.wallpaperPresets.length} high-resolution curated presets</p>
              </div>
              <button onclick="window.DesktopMgr.openWallpaperModal()" class="px-3 py-1 bg-sky-50 text-sky-600 hover:bg-sky-100 border border-sky-200 rounded-xl text-xs font-semibold cursor-pointer">
                Personalize Modal
              </button>
            </div>
            <div class="space-y-4">
              <label class="text-xs font-semibold text-gray-700">Preset Wallpapers</label>
              <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-h-[300px] overflow-y-auto pr-1">
                ${desktopManager.wallpaperPresets.map(preset => {
                  const isCurrent = settings.wallpaper === preset.fullUrl;
                  return `
                    <div data-wallpaper-url="${escapeHTML(preset.fullUrl)}" onclick="window.MashSettingsAppCtrl.changeWallpaper(this.dataset.wallpaperUrl)"
                      class="relative rounded-xl overflow-hidden border-2 cursor-pointer group shadow-2xs ${isCurrent ? 'border-sky-500 ring-2 ring-sky-500/40' : 'border-gray-200 hover:border-gray-400'}">
                      <img src="${escapeHTML(preset.thumbUrl)}" class="object-cover h-20 w-full group-hover:scale-105 transition duration-200" alt="${escapeHTML(preset.name)}" loading="lazy" />
                      <div class="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent flex flex-col justify-end p-1.5 text-white">
                        <span class="text-[10px] font-bold truncate">${escapeHTML(preset.name)}</span>
                      </div>
                      ${isCurrent ? `<span class="absolute top-1 right-1 w-4 h-4 rounded-full bg-sky-500 text-white flex items-center justify-center text-[9px] font-bold">✓</span>` : ''}
                    </div>
                  `;
                }).join('')}
              </div>

              <div>
                <label class="text-xs font-semibold text-gray-700 block mb-1">Custom Wallpaper URL</label>
                <div class="flex space-x-2">
                  <input type="url" id="custom-wallpaper-input" placeholder="https://..." class="flex-1 px-3 py-1.5 border rounded-xl text-xs outline-none focus:ring-1 focus:ring-blue-500" />
                  <button onclick="window.MashSettingsAppCtrl.applyCustomWallpaper()" class="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer">Apply</button>
                </div>
              </div>
            </div>
          </div>

          <!-- Icon Sizing Section -->
          <div id="set-pane-icons" class="hidden space-y-6">
            <h3 class="text-base font-bold text-gray-900 border-b pb-2">Desktop & System Icon Scale</h3>
            <p class="text-xs text-gray-500">Choose your preferred scale for desktop shortcuts and system icons.</p>
            <div class="grid grid-cols-3 gap-3">
              <div onclick="window.MashSettingsAppCtrl.changeIconSize('small')"
                class="p-4 rounded-xl border text-center cursor-pointer hover:bg-gray-50 transition ${settings.iconSize === 'small' ? 'border-blue-500 bg-blue-50' : 'border-gray-200'}">
                <i data-lucide="grid" class="w-5 h-5 mx-auto text-gray-600 mb-2"></i>
                <div class="font-bold text-xs">Small (85%)</div>
              </div>
              <div onclick="window.MashSettingsAppCtrl.changeIconSize('medium')"
                class="p-4 rounded-xl border text-center cursor-pointer hover:bg-gray-50 transition ${settings.iconSize === 'medium' ? 'border-blue-500 bg-blue-50' : 'border-gray-200'}">
                <i data-lucide="grid" class="w-6 h-6 mx-auto text-blue-600 mb-2"></i>
                <div class="font-bold text-xs">Medium (100% Default)</div>
              </div>
              <div onclick="window.MashSettingsAppCtrl.changeIconSize('large')"
                class="p-4 rounded-xl border text-center cursor-pointer hover:bg-gray-50 transition ${settings.iconSize === 'large' ? 'border-blue-500 bg-blue-50' : 'border-gray-200'}">
                <i data-lucide="grid" class="w-8 h-8 mx-auto text-purple-600 mb-2"></i>
                <div class="font-bold text-xs">Large (120%)</div>
              </div>
            </div>
          </div>

          <!-- Window Controls & Interaction Section -->
          <div id="set-pane-windows" class="hidden space-y-6">
            <div class="border-b pb-2">
              <h3 class="text-base font-bold text-gray-900">Window Controls & Interaction</h3>
              <p class="text-xs text-gray-500">Configure window titlebar buttons and click/maximize behaviors</p>
            </div>

            <!-- Option Section 1: Window Control Buttons Style -->
            <div class="space-y-3">
              <label class="text-xs font-bold uppercase tracking-wider text-gray-600 block">Window Control Buttons Style</label>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <!-- Option 1A: macOS Style 🔴🟡🟢 -->
                <div onclick="window.MashSettingsAppCtrl.changeWindowControlStyle('macos')"
                  id="winstyle-card-macos"
                  class="p-4 rounded-2xl border-2 cursor-pointer transition hover:shadow-md ${settings.windowControlStyle === 'macos' ? 'border-sky-500 bg-sky-50/50 shadow-xs' : 'border-gray-200 bg-white hover:bg-gray-50'}">
                  <div class="flex items-center justify-between mb-3">
                    <span class="font-bold text-xs text-gray-900 flex items-center space-x-1.5">
                      <span>macOS Traffic Lights</span>
                      <span class="text-[10px] px-1.5 py-0.2 bg-sky-100 text-sky-800 rounded font-semibold">🔴🟡🟢</span>
                    </span>
                    <span id="winstyle-check-macos" class="${settings.windowControlStyle === 'macos' ? 'text-sky-600 font-bold' : 'hidden'} text-xs">✓ Active</span>
                  </div>
                  <!-- Visual preview of macOS titlebar -->
                  <div class="h-9 bg-gray-200/80 rounded-xl px-3 flex items-center justify-between border border-gray-300 shadow-inner">
                    <div class="flex items-center space-x-2">
                      <span class="w-3 h-3 rounded-full bg-red-500 inline-block shadow-xs"></span>
                      <span class="w-3 h-3 rounded-full bg-yellow-500 inline-block shadow-xs"></span>
                      <span class="w-3 h-3 rounded-full bg-green-500 inline-block shadow-xs"></span>
                    </div>
                    <span class="text-[10px] text-gray-600 font-medium">Terminal Shell</span>
                    <span class="text-[10px] text-gray-400">⊞</span>
                  </div>
                  <p class="text-[11px] text-gray-500 mt-2.5">
                    Left-aligned 🔴 close, 🟡 minimize, and 🟢 maximize circular traffic light buttons with hover glyphs.
                  </p>
                </div>

                <!-- Option 1B: Windows 11 Style - 🔳 x -->
                <div onclick="window.MashSettingsAppCtrl.changeWindowControlStyle('windows11')"
                  id="winstyle-card-windows11"
                  class="p-4 rounded-2xl border-2 cursor-pointer transition hover:shadow-md ${settings.windowControlStyle === 'windows11' ? 'border-sky-500 bg-sky-50/50 shadow-xs' : 'border-gray-200 bg-white hover:bg-gray-50'}">
                  <div class="flex items-center justify-between mb-3">
                    <span class="font-bold text-xs text-gray-900 flex items-center space-x-1.5">
                      <span>Windows 11 Controls</span>
                      <span class="text-[10px] px-1.5 py-0.2 bg-blue-100 text-blue-800 rounded font-mono font-bold">− 🔳 ✕</span>
                    </span>
                    <span id="winstyle-check-windows11" class="${settings.windowControlStyle === 'windows11' ? 'text-sky-600 font-bold' : 'hidden'} text-xs">✓ Active</span>
                  </div>
                  <!-- Visual preview of Windows 11 titlebar -->
                  <div class="h-9 bg-gray-200/80 rounded-xl px-3 flex items-center justify-between border border-gray-300 shadow-inner">
                    <span class="text-[10px] text-gray-700 font-medium">Terminal Shell</span>
                    <div class="flex items-center border border-gray-300 rounded-lg overflow-hidden bg-white/70 shadow-xs">
                      <span class="w-6 h-5 flex items-center justify-center text-gray-700 text-[10px] font-mono">−</span>
                      <span class="w-6 h-5 flex items-center justify-center text-gray-700 text-[9px]">▢</span>
                      <span class="w-6 h-5 flex items-center justify-center text-gray-700 text-[10px] font-bold">✕</span>
                    </div>
                  </div>
                  <p class="text-[11px] text-gray-500 mt-2.5">
                    Right-aligned modern Windows 11 control cluster: Minimize (−), Maximize (🔳), Close (✕).
                  </p>
                </div>
              </div>
            </div>

            <!-- Option Section 2: Native OS Window & Multi-Touch / Trackpad Gestures -->
            <div class="space-y-4 pt-2">
              <div class="flex items-center justify-between">
                <div>
                  <label class="text-xs font-bold uppercase tracking-wider text-gray-600 block">Native OS Gestures &amp; Window Behavior</label>
                  <p class="text-[11px] text-gray-500 mt-0.5">Standard desktop pointer, multi-touch, and trackpad gestures</p>
                </div>
                <label class="inline-flex items-center space-x-2 cursor-pointer select-none bg-gray-100 hover:bg-gray-200/70 px-3 py-1.5 rounded-xl border border-gray-200 transition">
                  <input type="checkbox" id="set-native-gestures-toggle"
                    ${settings.nativeGesturesEnabled ? 'checked' : ''}
                    onchange="window.MashSettingsAppCtrl.toggleNativeGestures(this.checked)"
                    class="w-4 h-4 accent-indigo-600 rounded cursor-pointer" />
                  <span class="text-xs font-semibold text-gray-800">Multi-Touch &amp; Trackpad</span>
                </label>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <!-- Native Window Pointer & Snap Gestures -->
                <div class="p-4 rounded-2xl border border-gray-200 bg-gray-50/70 space-y-2">
                  <div class="flex items-center justify-between">
                    <span class="font-bold text-xs text-gray-900 flex items-center space-x-1.5">
                      <i data-lucide="mouse-pointer" class="w-3.5 h-3.5 text-sky-600"></i>
                      <span>Native Window Pointer</span>
                    </span>
                    <span class="text-[10px] font-semibold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md">Always On</span>
                  </div>
                  <ul class="text-[11px] text-gray-600 space-y-1.5 bg-white p-3 rounded-xl border border-gray-200/80">
                    <li><strong>Drag titlebar:</strong> Move window (auto-restores maximized windows)</li>
                    <li><strong>Double-click titlebar:</strong> Maximize / Restore</li>
                    <li><strong>Drag to edges / corners:</strong> Aero half &amp; quadrant snap</li>
                    <li><strong>Drag window borders:</strong> Resize from side &amp; bottom edges</li>
                  </ul>
                </div>

                <!-- Native Touchpad & Multi-Touch Gestures -->
                <div class="p-4 rounded-2xl border border-indigo-200 bg-indigo-50/40 space-y-2">
                  <div class="flex items-center justify-between">
                    <span class="font-bold text-xs text-gray-900 flex items-center space-x-1.5">
                      <i data-lucide="hand" class="w-3.5 h-3.5 text-indigo-600"></i>
                      <span>Trackpad &amp; Touch Gestures</span>
                    </span>
                    <button type="button" onclick="window.MashCore?.wm?.toggleOverview?.()"
                      class="text-[10px] font-semibold text-indigo-700 bg-indigo-100 hover:bg-indigo-200 px-2 py-0.5 rounded-md cursor-pointer transition">
                      Open Task View
                    </button>
                  </div>
                  <ul class="text-[11px] text-gray-600 space-y-1.5 bg-white p-3 rounded-xl border border-indigo-100">
                    <li><strong>3-finger swipe ← / →:</strong> Switch Virtual Desktops (1–4)</li>
                    <li><strong>3-finger swipe ↓:</strong> Show Desktop (minimize open windows)</li>
                    <li><strong>3-finger swipe ↑:</strong> Task View / Mission Control or Restore</li>
                    <li><strong>Desktop trackpad swipe:</strong> Horizontal swipe on desktop switches workspace</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>

          <!-- Cloud Storage Section -->
          <div id="set-pane-cloud" class="hidden space-y-6">
            <div class="flex items-center justify-between border-b pb-2">
              <div>
                <h3 class="text-base font-bold text-gray-900">Cloud Storage & Synchronization</h3>
                <p class="text-[11px] text-gray-500">Persistent Firestore cloud backup for Files, Chat conversations, and Contacts</p>
              </div>
              <button onclick="window.MashSettingsAppCtrl.syncEverythingNow()"
                class="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold text-xs transition cursor-pointer flex items-center space-x-1.5 shadow-xs">
                <i data-lucide="cloud" class="w-3.5 h-3.5"></i>
                <span>Sync Everything Now</span>
              </button>
            </div>

            <!-- Virtual Filesystem Cloud Metrics -->
            <div class="space-y-2">
              <div class="text-xs font-bold text-gray-700 flex items-center space-x-1.5">
                <i data-lucide="folder" class="w-4 h-4 text-blue-500"></i>
                <span>Virtual Filesystem</span>
              </div>
              <div class="grid grid-cols-3 gap-3">
                <div class="p-3 bg-gray-50 border rounded-xl text-center">
                  <div class="text-[10px] text-gray-500 font-semibold uppercase">Total Files</div>
                  <div id="set-storage-total-files" class="text-xl font-bold text-blue-600 tabular-nums">${metrics.totalFiles}</div>
                </div>
                <div class="p-3 bg-gray-50 border rounded-xl text-center">
                  <div class="text-[10px] text-gray-500 font-semibold uppercase">Folders</div>
                  <div id="set-storage-total-folders" class="text-xl font-bold text-emerald-600 tabular-nums">${metrics.totalFolders}</div>
                </div>
                <div class="p-3 bg-gray-50 border rounded-xl text-center">
                  <div class="text-[10px] text-gray-500 font-semibold uppercase">Used Space</div>
                  <div id="set-storage-used-space" class="text-xl font-bold text-purple-600 tabular-nums">${metrics.sizeFormatted}</div>
                </div>
              </div>
              <div id="set-storage-widget" class="p-3.5 bg-gray-50 border rounded-xl space-y-2.5">
                ${buildStorageWidgetHTML()}
              </div>
              <div id="set-storage-cleanup" class="p-3.5 bg-gray-50 border rounded-xl space-y-3">
                ${buildCleanupPanelHTML()}
              </div>
              <div class="flex space-x-2 pt-1">
                <button onclick="window.MashSettingsAppCtrl.syncFilesToCloud()"
                  class="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold text-xs transition cursor-pointer flex items-center space-x-1">
                  <i data-lucide="refresh-cw" class="w-3 h-3"></i>
                  <span>Sync Files to Cloud</span>
                </button>
                <button onclick="window.MashSettingsAppCtrl.restoreFilesFromCloud()"
                  class="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 border rounded-lg font-semibold text-xs transition cursor-pointer flex items-center space-x-1">
                  <i data-lucide="download-cloud" class="w-3 h-3"></i>
                  <span>Restore from Cloud</span>
                </button>
              </div>
            </div>

            <!-- Chat & Contacts Cloud Storage -->
            <div class="space-y-2 border-t pt-4">
              <div class="text-xs font-bold text-gray-700 flex items-center space-x-1.5">
                <i data-lucide="message-square" class="w-4 h-4 text-amber-500"></i>
                <span>Chat & Contacts Cloud Storage</span>
              </div>
              <div class="p-4 bg-amber-50/50 rounded-xl border border-amber-200/80 space-y-2 text-xs">
                <div class="flex items-center justify-between">
                  <span class="font-semibold text-gray-800">Chat & Contacts Synchronization:</span>
                  <span class="${isCloudActive ? 'text-emerald-700' : 'text-amber-700'} font-bold flex items-center space-x-1.5">
                    <span class="w-2 h-2 rounded-full ${isCloudActive ? 'bg-emerald-500' : 'bg-amber-500'}"></span>
                    <span>${isCloudActive ? 'Firestore Cloud Active' : 'Local Only (Sign In Required)'}</span>
                  </span>
                </div>
                <p class="text-[11px] text-gray-600 leading-relaxed">
                  Contacts created or edited in the Contacts App are automatically synchronized with Chat and backed up to Firestore. All chat messages, stories, and conversations are safely preserved across logins and devices.
                </p>
                <div class="pt-2 flex flex-wrap gap-2">
                  <button onclick="window.MashChatCtrl?.forceCloudResync?.();"
                    class="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-amber-950 font-bold rounded-lg text-xs transition cursor-pointer flex items-center space-x-1">
                    <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>
                    <span>Backup Chat to Cloud</span>
                  </button>
                  <button onclick="window.MashContactsCtrl?.forceCloudSync?.();"
                    class="px-3.5 py-1.5 bg-white hover:bg-gray-50 text-gray-800 border rounded-lg font-semibold text-xs transition cursor-pointer flex items-center space-x-1">
                    <i data-lucide="users" class="w-3.5 h-3.5 text-blue-500"></i>
                    <span>Sync Contacts App</span>
                  </button>
                </div>
              </div>
            </div>
          </div>



          <!-- Cloud & Account Sync Section -->
          <div id="set-pane-google" class="hidden space-y-6">
            <h3 class="text-base font-bold text-gray-900 border-b pb-2">MashOS Cloud Account & Sync</h3>
            <div class="space-y-4 text-xs">
              <div class="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-[11px] space-y-1">
                <div class="font-semibold flex items-center space-x-1.5">
                  <i data-lucide="shield-check" class="w-3.5 h-3.5 text-emerald-600"></i>
                  <span>Managed Cloud Authentication & Server AI Proxy</span>
                </div>
                <p>Account sign-in uses Firebase Authentication and AI requests route securely through the server endpoint using server-side environment configuration.</p>
              </div>

              <div class="p-4 bg-gray-50 border rounded-xl space-y-3">
                <div class="font-semibold text-gray-800 flex items-center justify-between">
                  <span>Cloud Session Status</span>
                  <span id="settings-cloud-status-badge" class="inline-flex items-center space-x-1.5 ${isCloudActive ? 'text-emerald-600' : 'text-amber-600'} text-[11px] font-semibold">
                    <span class="w-2 h-2 rounded-full ${isCloudActive ? 'bg-emerald-500' : 'bg-amber-500'}"></span>
                    <span>${isCloudActive ? 'Synchronized' : 'Local Guest Mode'}</span>
                  </span>
                </div>
                <p class="text-gray-600 text-xs">
                  Your MashOS account profile and virtual files synchronize automatically across sessions using Firebase Authentication and Firestore cloud storage.
                </p>
                <div class="pt-2 border-t border-gray-200 flex items-center justify-between">
                  <span class="text-gray-500">Cloud Storage Engine:</span>
                  <span class="font-mono font-medium text-gray-800">Firebase Auth & Firestore</span>
                </div>
              </div>

              ${!inVm ? `
                <div id="settings-google-cloud-card" class="p-4 bg-gray-50 border rounded-xl space-y-3">
                  ${buildGoogleAccountCloudCardHTML()}
                </div>
              ` : ''}
            </div>
          </div>

          <!-- Recovery Section -->
          <div id="set-pane-recovery" class="hidden space-y-6">
            <h3 class="text-base font-bold text-gray-900 border-b pb-2">System Recovery & Cache Management</h3>
            <div class="space-y-3">
              <div class="p-3 bg-gray-50 border rounded-xl flex items-center justify-between">
                <div>
                  <h4 class="font-bold text-xs text-gray-800">Reset Window Positions</h4>
                  <p class="text-[11px] text-gray-500">Restores default layout for all open windows</p>
                </div>
                <button onclick="window.MashCore.recovery.resetUI()" class="px-3 py-1.5 bg-white border hover:bg-gray-100 rounded-lg text-xs font-semibold cursor-pointer">Reset UI</button>
              </div>

              <div class="p-3 bg-amber-50/60 border border-amber-200 rounded-xl flex items-center justify-between">
                <div>
                  <h4 class="font-bold text-xs text-amber-900">Rebuild Local Cache from Cloud</h4>
                  <p class="text-[11px] text-amber-700">Pulls authoritative cloud records without losing cloud data</p>
                </div>
                <button onclick="window.MashSettingsAppCtrl.rebuildCacheFromCloud()" class="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold cursor-pointer">Rebuild</button>
              </div>

              <div class="p-3 bg-red-50/60 border border-red-200 rounded-xl flex items-center justify-between">
                <div>
                  <h4 class="font-bold text-xs text-red-900">Factory Reset Local Storage</h4>
                  <p class="text-[11px] text-red-700">Clears offline cache and resets MashOS preferences</p>
                </div>
                <button onclick="window.MashCore.recovery.factoryReset()" class="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-semibold cursor-pointer">Factory Reset</button>
              </div>
            </div>
          </div>

          <!-- About Section -->
          <div id="set-pane-about" class="hidden space-y-6">
            <div class="flex items-center justify-between border-b pb-2">
              <h3 class="text-base font-bold text-gray-900">About MashOS</h3>
              <span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">v1.8.0 (2026)</span>
            </div>

            <!-- OS Header Card -->
            <div class="p-5 bg-gradient-to-br from-slate-900 to-indigo-950 text-white rounded-2xl shadow-md space-y-4">
              <div class="flex items-center space-x-4">
                <div class="relative w-16 h-16 rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 flex items-center justify-center text-3xl shadow-inner shrink-0">
                  <span class="animate-pulse">🧬</span>
                  <div class="absolute -bottom-1 -right-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-blue-500 text-white shadow-sm border border-slate-900">
                    v1.8.0
                  </div>
                </div>
                <div>
                  <h4 class="font-extrabold text-xl text-white tracking-tight">MashOS v1.8.0</h4>
                  <p class="text-xs text-indigo-200">Cloud Web Operating Environment</p>
                  <div class="flex items-center space-x-2 mt-1.5 flex-wrap">
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 border border-white/15 text-gray-200">Edition 2026</span>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">Stable Release</span>
                  </div>
                  <p class="text-[11px] text-gray-400 mt-1 font-mono">Kernel v1.8.0-virtual • Year 2026</p>
                </div>
              </div>
              <p class="text-xs text-gray-300 leading-relaxed">
                MashOS is an operating environment running inside your browser with authentic cloud filesystem operations, Google Workspace integrations, 3D gaming engines, and a full productivity suite.
              </p>
            </div>

            <!-- Creator & Developer Profile Card -->
            <div class="p-5 bg-white border border-gray-200 rounded-2xl shadow-sm space-y-4">
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-bold uppercase tracking-wider text-gray-500 flex items-center space-x-1.5">
                  <i data-lucide="user-check" class="w-3.5 h-3.5 text-blue-600"></i>
                  <span>Creator & Lead Developer</span>
                </span>
                <span class="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-100 text-emerald-800">Verified Author</span>
              </div>

              <div class="flex items-start space-x-4 pt-1">
                <div class="w-14 h-14 rounded-2xl bg-gradient-to-tr from-purple-600 to-blue-600 flex items-center justify-center text-white font-bold text-xl shadow-md shrink-0">
                  DM
                </div>
                <div class="flex-1 min-w-0">
                  <div class="flex items-center space-x-2 flex-wrap">
                    <h4 class="font-bold text-base text-gray-900">Darsh Mulgaonkar</h4>
                    <span class="text-[11px] text-gray-400">(Creator)</span>
                    <span class="px-2 py-0.5 rounded-full text-[11px] font-medium bg-purple-100 text-purple-700">13 year old (2026)</span>
                  </div>
                  
                  <div class="mt-2 flex items-center space-x-2 text-xs text-gray-600">
                    <i data-lucide="mail" class="w-3.5 h-3.5 text-gray-400 shrink-0"></i>
                    <a href="mailto:mashosweb@gmail.com" class="text-blue-600 hover:underline truncate select-text">
                      mashosweb@gmail.com
                    </a>
                    <button onclick="navigator.clipboard?.writeText('mashosweb@gmail.com');"
                      title="Copy Email" class="p-1 hover:bg-gray-100 rounded text-gray-500 hover:text-gray-800 transition cursor-pointer">
                      <i data-lucide="copy" class="w-3 h-3"></i>
                    </button>
                  </div>

                  <p class="text-xs text-gray-500 mt-2 leading-relaxed">
                    Creator and visionary of MashOS. Designed as an authentic, high-performance web operating environment combining desktop multitasking, real cloud storage, and interactive 3D computing with modern TypeScript and WebGL 3D.
                  </p>
                </div>
              </div>
            </div>

            <!-- System Specifications Grid -->
            <div class="p-4 bg-gray-50 border border-gray-200 rounded-2xl space-y-3 text-xs">
              <h5 class="font-bold text-gray-800 text-xs uppercase tracking-wider">Environment & System Specifications</h5>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px] text-gray-600">
                <div class="flex items-center justify-between p-2 bg-white rounded-xl border border-gray-100">
                  <span class="text-gray-500">Edition:</span>
                  <span class="font-semibold text-gray-800">MashOS 2026 Edition</span>
                </div>
                <div class="flex items-center justify-between p-2 bg-white rounded-xl border border-gray-100">
                  <span class="text-gray-500">Kernel:</span>
                  <span class="font-mono font-semibold text-gray-800">MashOS Sandbox v1.8.0</span>
                </div>
                <div class="flex items-center justify-between p-2 bg-white rounded-xl border border-gray-100">
                  <span class="text-gray-500">Cloud Storage:</span>
                  <span class="font-semibold text-emerald-600">Firebase Firestore</span>
                </div>
                <div class="flex items-center justify-between p-2 bg-white rounded-xl border border-gray-100">
                  <span class="text-gray-500">Developer:</span>
                  <span class="font-semibold text-gray-900">Darsh Mulgaonkar</span>
                </div>
                <div class="flex items-center justify-between p-2 bg-white rounded-xl border border-gray-100">
                  <span class="text-gray-500">AI Engine:</span>
                  <span class="font-semibold text-indigo-600">ATLAS AI & Gemini</span>
                </div>
                <div class="flex items-center justify-between p-2 bg-white rounded-xl border border-gray-100">
                  <span class="text-gray-500">3D Physics & Graphics:</span>
                  <span class="font-semibold text-gray-800">Three.js WebGL & Canvas 2D</span>
                </div>
              </div>
            </div>

            <!-- Quick Action Buttons -->
            <div class="flex items-center justify-end gap-2.5 pt-1 flex-wrap">
              <button type="button" onclick="window.MashCore?.apps?.open('diagnostics');" class="px-3.5 py-2 bg-gray-100 hover:bg-gray-200 border border-gray-200 rounded-xl text-xs font-semibold text-gray-800 transition cursor-pointer flex items-center space-x-1.5">
                <i data-lucide="activity" class="w-3.5 h-3.5 text-emerald-600"></i>
                <span>Diagnostics</span>
              </button>
              <a href="mailto:mashosweb@gmail.com?subject=MashOS%20Feedback" class="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 rounded-xl text-xs font-semibold text-white transition cursor-pointer flex items-center space-x-1.5 shadow-sm">
                <i data-lucide="send" class="w-3.5 h-3.5"></i>
                <span>Contact MashOS</span>
              </a>
            </div>
          </div>

          <!-- Notifications & Background Section -->
          <div id="set-pane-notifications" class="hidden space-y-5">
            <div class="flex items-center justify-between border-b pb-2">
              <div>
                <h3 class="text-base font-bold text-gray-900">Notifications &amp; Background Runtime</h3>
                <p class="text-xs text-gray-500">Configure desktop alerts, Do Not Disturb, workspace restoration, PWA installation, and desktop tray mode.</p>
              </div>
            </div>

            <div class="p-4 bg-gray-50 border border-gray-200 rounded-2xl space-y-3">
              <div class="flex items-center justify-between gap-3">
                <div>
                  <div class="text-xs font-bold text-gray-900">Real-Time Desktop Notifications</div>
                  <div id="set-notif-perm-label" class="text-[11px] text-gray-500 mt-0.5">Checking permission status...</div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <button onclick="window.MashSettingsAppCtrl.enableDesktopNotifications()" class="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer">
                    Enable / Subscribe
                  </button>
                  <button onclick="window.MashSettingsAppCtrl.sendTestNotification()" class="px-3 py-1.5 bg-white hover:bg-gray-100 border border-gray-200 text-gray-700 rounded-xl text-xs font-semibold cursor-pointer">
                    Test Alert
                  </button>
                </div>
              </div>
              <div id="set-notif-status-msg" class="hidden text-xs px-3 py-2 rounded-xl border"></div>
              <div class="flex items-center justify-between pt-2 border-t border-gray-200">
                <div>
                  <div class="text-xs font-semibold text-gray-800">Do Not Disturb</div>
                  <div class="text-[11px] text-gray-500">Silence desktop popups while still logging notifications in Notification Center.</div>
                </div>
                <input id="set-notif-dnd-toggle" type="checkbox" onchange="window.MashSettingsAppCtrl.toggleDndFromSettings(this.checked)" class="w-4 h-4 accent-blue-600 cursor-pointer" />
              </div>
              <div class="flex items-center justify-between pt-2 border-t border-gray-200 text-[11px]">
                <span id="set-push-status-label" class="text-gray-500">Web Push: Checking...</span>
                <button id="set-push-unsub-btn" onclick="window.MashSettingsAppCtrl.disableWebPush()" class="hidden text-rose-600 hover:underline cursor-pointer font-medium">Unsubscribe Web Push</button>
              </div>
            </div>

            <div class="p-4 bg-white border border-gray-200 rounded-2xl space-y-2.5">
              <div class="text-xs font-bold text-gray-900">Per-Application Notification Preferences</div>
              <div id="set-notif-app-prefs" class="grid grid-cols-1 sm:grid-cols-2 gap-2"></div>
            </div>

            <div class="p-4 bg-gray-50 border border-gray-200 rounded-2xl space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div class="flex items-center gap-2">
                    <div class="text-xs font-bold text-gray-900">Background Work Permission</div>
                    <span id="set-bg-perm-badge" class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">Permission Needed</span>
                  </div>
                  <div id="set-bg-perm-details" class="text-[11px] text-gray-500 mt-0.5">Checking browser background work permissions...</div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <button id="set-bg-perm-btn" onclick="window.MashSettingsAppCtrl.requestBackgroundWorkPermission()"
                    class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0">
                    Allow Background Work
                  </button>
                </div>
              </div>
              <div id="set-bg-perm-feedback" class="hidden text-xs px-3 py-2 rounded-xl border"></div>

              <div class="text-xs font-bold text-gray-900 pt-2 border-t border-gray-200">Background &amp; Session Continuity</div>
              <label class="flex items-center justify-between text-xs text-gray-700 cursor-pointer">
                <span>Restore open windows &amp; workspace layout on startup</span>
                <input id="set-bg-restore-toggle" type="checkbox" onchange="window.MashSettingsAppCtrl.toggleRestoreWorkspace(this.checked)" class="w-4 h-4 accent-blue-600 cursor-pointer" />
              </label>
              <label class="flex items-center justify-between text-xs text-gray-700 cursor-pointer pt-2 border-t border-gray-200">
                <div>
                  <div>Background Cloud Sync (auto-refresh every 1 minute silently)</div>
                  <div id="set-bg-sync-last" class="text-[10px] text-gray-500">Runs quietly without interrupting your work</div>
                </div>
                <input id="set-bg-sync-toggle" type="checkbox" onchange="window.MashSettingsAppCtrl.toggleBackgroundSync(this.checked)" class="w-4 h-4 accent-blue-600 cursor-pointer" />
              </label>
              <label id="set-atlas-voice-row" class="flex items-center justify-between text-xs text-gray-700 cursor-pointer pt-2 border-t border-gray-200">
                <div>
                  <div class="font-semibold text-gray-900">Atlas AI Voice System (All OS Launchers)</div>
                  <div class="text-[10px] text-gray-500">Enable or disable the Atlas AI Voice waves bar &amp; live voice assistant across MashOS, Windows 11, and macOS</div>
                </div>
                <input id="set-atlas-voice-toggle" type="checkbox" onchange="window.MashSettingsAppCtrl.toggleAtlasVoiceSystem(this.checked)" class="w-4 h-4 accent-blue-600 cursor-pointer" />
              </label>
              <div id="set-pwa-install-box" class="pt-2 border-t border-gray-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span id="set-pwa-status-text" class="text-gray-600">Checking PWA installability...</span>
                <button id="set-pwa-install-btn" type="button" onclick="window.MashSettingsAppCtrl.triggerPwaInstall()" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition">
                  <i data-lucide="download" class="w-3.5 h-3.5"></i>
                  <span>Install MashOS Desktop</span>
                </button>
              </div>
            </div>

            <div class="p-4 bg-white border border-gray-200 rounded-2xl space-y-3">
              <div class="flex items-center justify-between">
                <div class="text-xs font-bold text-gray-900">Desktop Wrapper (Tauri Shell)</div>
                <span id="set-tauri-env-badge" class="text-[11px] font-medium text-gray-500">Web Browser Mode</span>
              </div>
              <label class="flex items-center justify-between text-xs text-gray-700">
                <span>Keep running in system tray when closing window</span>
                <input id="set-tauri-bg-toggle" type="checkbox" onchange="window.MashSettingsAppCtrl.toggleTauriBackground(this.checked)" class="w-4 h-4 accent-blue-600" />
              </label>
              <label class="flex items-center justify-between text-xs text-gray-700 pt-2 border-t border-gray-200">
                <span>Launch MashOS automatically on OS startup</span>
                <input id="set-tauri-autostart-toggle" type="checkbox" onchange="window.MashSettingsAppCtrl.toggleTauriAutostart(this.checked)" class="w-4 h-4 accent-blue-600" />
              </label>
              <p id="set-tauri-note" class="text-[11px] text-gray-500"></p>
            </div>
          </div>

          <!-- Shortcuts Helper Section -->
          <div id="set-pane-shortcuts" class="space-y-6 hidden">
            <div class="flex items-center justify-between border-b pb-2">
              <div>
                <h3 class="text-base font-bold text-gray-900">Keyboard Shortcuts Guide</h3>
                <p class="text-xs text-gray-500">Global shortcuts for app launching, quadrant snapping, and system actions</p>
              </div>
              <button onclick="window.MashSettingsAppCtrl.openShortcutsModal()"
                class="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold transition cursor-pointer flex items-center space-x-1.5 shadow-sm">
                <i data-lucide="keyboard" class="w-3.5 h-3.5"></i>
                <span>Open Shortcuts Modal</span>
              </button>
            </div>

            <!-- Quadrant Snapping Quick Visual -->
            <div class="p-4 bg-gradient-to-r from-blue-50 to-indigo-50/50 rounded-2xl border border-blue-200/80 space-y-2">
              <div class="flex items-center space-x-2 text-xs font-bold text-blue-900">
                <i data-lucide="layout" class="w-4 h-4 text-blue-600"></i>
                <span>Screen Quadrant Snapping (Smooth Transitions)</span>
              </div>
              <p class="text-xs text-blue-800/80">Snap any active window with smooth CSS animations by dragging to screen corners or using Alt keys:</p>
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-[11px]">
                <div class="p-2 bg-white rounded-xl border border-blue-200 shadow-xs flex flex-col items-center text-center">
                  <span class="text-base mb-0.5">◰</span>
                  <span class="font-bold text-gray-800">Top-Left</span>
                  <span class="text-[10px] text-blue-600 font-semibold mt-0.5">Alt + 1</span>
                </div>
                <div class="p-2 bg-white rounded-xl border border-blue-200 shadow-xs flex flex-col items-center text-center">
                  <span class="text-base mb-0.5">◳</span>
                  <span class="font-bold text-gray-800">Top-Right</span>
                  <span class="text-[10px] text-blue-600 font-semibold mt-0.5">Alt + 2</span>
                </div>
                <div class="p-2 bg-white rounded-xl border border-blue-200 shadow-xs flex flex-col items-center text-center">
                  <span class="text-base mb-0.5">◱</span>
                  <span class="font-bold text-gray-800">Bottom-Left</span>
                  <span class="text-[10px] text-blue-600 font-semibold mt-0.5">Alt + 3</span>
                </div>
                <div class="p-2 bg-white rounded-xl border border-blue-200 shadow-xs flex flex-col items-center text-center">
                  <span class="text-base mb-0.5">◲</span>
                  <span class="font-bold text-gray-800">Bottom-Right</span>
                  <span class="text-[10px] text-blue-600 font-semibold mt-0.5">Alt + 4</span>
                </div>
              </div>
            </div>

            <!-- App Launcher Shortcuts -->
            <div class="space-y-3">
              <h4 class="text-xs font-bold uppercase tracking-wider text-gray-500">Quick App Launchers</h4>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div class="flex items-center justify-between p-2.5 bg-gray-50 border rounded-xl">
                  <span class="text-xs font-medium text-gray-700">Launch Notes</span>
                  <kbd class="px-2 py-0.5 bg-white border border-gray-200 rounded font-mono text-[11px] font-bold text-gray-800 shadow-xs">Ctrl + N</kbd>
                </div>
                <div class="flex items-center justify-between p-2.5 bg-gray-50 border rounded-xl">
                  <span class="text-xs font-medium text-gray-700">Launch Terminal</span>
                  <kbd class="px-2 py-0.5 bg-white border border-gray-200 rounded font-mono text-[11px] font-bold text-gray-800 shadow-xs">Ctrl + T</kbd>
                </div>
                <div class="flex items-center justify-between p-2.5 bg-gray-50 border rounded-xl">
                  <span class="text-xs font-medium text-gray-700">Open Files Explorer</span>
                  <kbd class="px-2 py-0.5 bg-white border border-gray-200 rounded font-mono text-[11px] font-bold text-gray-800 shadow-xs">Ctrl + E</kbd>
                </div>
                <div class="flex items-center justify-between p-2.5 bg-gray-50 border rounded-xl">
                  <span class="text-xs font-medium text-gray-700">Launch Web Browser</span>
                  <kbd class="px-2 py-0.5 bg-white border border-gray-200 rounded font-mono text-[11px] font-bold text-gray-800 shadow-xs">Ctrl + B</kbd>
                </div>
                <div class="flex items-center justify-between p-2.5 bg-gray-50 border rounded-xl">
                  <span class="text-xs font-medium text-gray-700">Open Code Studio</span>
                  <kbd class="px-2 py-0.5 bg-white border border-gray-200 rounded font-mono text-[11px] font-bold text-gray-800 shadow-xs">Ctrl + K</kbd>
                </div>
                <div class="flex items-center justify-between p-2.5 bg-gray-50 border rounded-xl">
                  <span class="text-xs font-medium text-gray-700">Open Chat (Messaging)</span>
                  <kbd class="px-2 py-0.5 bg-white border border-gray-200 rounded font-mono text-[11px] font-bold text-gray-800 shadow-xs">Ctrl + Shift + M</kbd>
                </div>
                <div class="flex items-center justify-between p-2.5 bg-gray-50 border rounded-xl">
                  <span class="text-xs font-medium text-gray-700">Documents Studio</span>
                  <kbd class="px-2 py-0.5 bg-white border border-gray-200 rounded font-mono text-[11px] font-bold text-gray-800 shadow-xs">Ctrl + D</kbd>
                </div>
                <div class="flex items-center justify-between p-2.5 bg-gray-50 border rounded-xl">
                  <span class="text-xs font-medium text-gray-700">Spreadsheets</span>
                  <kbd class="px-2 py-0.5 bg-white border border-gray-200 rounded font-mono text-[11px] font-bold text-gray-800 shadow-xs">Ctrl + S</kbd>
                </div>
              </div>
            </div>

            <!-- Window & Navigation Actions -->
            <div class="space-y-3">
              <h4 class="text-xs font-bold uppercase tracking-wider text-gray-500">Window & System Keys</h4>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div class="flex items-center justify-between p-2.5 bg-gray-50 border rounded-xl">
                  <span class="text-xs font-medium text-gray-700">Snap Left Half / Right Half</span>
                  <span class="space-x-1 font-mono text-[11px]">
                    <kbd class="px-1.5 py-0.5 bg-white border rounded font-bold">Alt + ←</kbd>
                    <kbd class="px-1.5 py-0.5 bg-white border rounded font-bold">Alt + →</kbd>
                  </span>
                </div>
                <div class="flex items-center justify-between p-2.5 bg-gray-50 border rounded-xl">
                  <span class="text-xs font-medium text-gray-700">Maximize / Restore</span>
                  <kbd class="px-2 py-0.5 bg-white border border-gray-200 rounded font-mono text-[11px] font-bold text-gray-800 shadow-xs">Alt + ↑</kbd>
                </div>
                <div class="flex items-center justify-between p-2.5 bg-gray-50 border rounded-xl">
                  <span class="text-xs font-medium text-gray-700">Spotlight Universal Search</span>
                  <kbd class="px-2 py-0.5 bg-white border border-gray-200 rounded font-mono text-[11px] font-bold text-gray-800 shadow-xs">Ctrl + Space</kbd>
                </div>
                <div class="flex items-center justify-between p-2.5 bg-gray-50 border rounded-xl">
                  <span class="text-xs font-medium text-gray-700">Lock Session (macOS UI)</span>
                  <kbd class="px-2 py-0.5 bg-white border border-gray-200 rounded font-mono text-[11px] font-bold text-gray-800 shadow-xs">Ctrl + L</kbd>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashSettingsAppCtrl = {
      openShortcutsModal() {
        (window as any).ShortcutMgr?.openModal();
      },

      switchTab(tab: string) {
        document.querySelectorAll('#mash-settings-main [id^="set-tab-"]').forEach(btn => {
          btn.removeAttribute('data-set-active');
          btn.className = "w-full text-left px-3 py-2 rounded-xl text-xs text-gray-700 hover:bg-gray-100 transition cursor-pointer flex items-center space-x-2.5";
        });
        document.querySelectorAll('#mash-settings-main [id^="set-pane-"]').forEach(pane => {
          pane.classList.add('hidden');
        });

        const activeBtn = document.getElementById(`set-tab-${tab}`);
        const activePane = document.getElementById(`set-pane-${tab}`);
        if (activeBtn) {
          activeBtn.setAttribute('data-set-active', 'true');
          activeBtn.className = "w-full text-left px-3 py-2 rounded-xl text-xs font-semibold flex items-center space-x-2.5 transition cursor-pointer";
        }
        if (activePane) activePane.classList.remove('hidden');
        if (tab === 'notifications') {
          void this.refreshNotificationsPane();
        } else if (tab === 'cloud') {
          this.refreshStorageQuotaUI();
        }
        refreshIcons(document.getElementById('mash-settings-main'));
      },

      refreshStorageQuotaUI() {
        const m = filesystem.getTotalStorageMetrics();
        const filesEl = document.getElementById('set-storage-total-files');
        const foldersEl = document.getElementById('set-storage-total-folders');
        const usedEl = document.getElementById('set-storage-used-space');
        const widgetEl = document.getElementById('set-storage-widget');
        const cleanupEl = document.getElementById('set-storage-cleanup');
        if (filesEl) filesEl.textContent = String(m.totalFiles);
        if (foldersEl) foldersEl.textContent = String(m.totalFolders);
        if (usedEl) usedEl.textContent = m.sizeFormatted;
        if (widgetEl) {
          widgetEl.innerHTML = buildStorageWidgetHTML();
          refreshIcons(widgetEl);
        }
        if (cleanupEl) {
          cleanupEl.innerHTML = buildCleanupPanelHTML();
          refreshIcons(cleanupEl);
        }
      },

      setTrashAutoEmpty(days: 0 | 7 | 30) {
        filesystem.setTrashAutoEmptyDays(days);
        this.refreshStorageQuotaUI();
        notifications.add(
          'Trash Auto-Empty Updated',
          days === 0 ? 'Automatic Trash cleanup is turned off.' : `Items in Trash older than ${days} days will be emptied automatically.`,
          'info',
          { appId: 'settings' }
        );
      },

      setCleanupTab(tab: 'files' | 'apps') {
        activeCleanupTab = tab;
        const cleanupEl = document.getElementById('set-storage-cleanup');
        if (cleanupEl) {
          cleanupEl.innerHTML = buildCleanupPanelHTML();
          refreshIcons(cleanupEl);
        }
      },

      async deleteLargestFile(path: string, isTrash: boolean) {
        const confirmed = await osConfirm({
          title: isTrash ? 'Delete Permanently?' : 'Move File to Trash?',
          message: isTrash
            ? `Permanently delete "${path}" to free space immediately?`
            : `Move "${path}" to Trash? You can empty Trash afterward to reclaim its space immediately.`,
          confirmText: isTrash ? 'Delete Permanently' : 'Move to Trash',
          danger: true
        });
        if (!confirmed) return;
        await filesystem.deleteItemAndSync(path, !isTrash);
        this.refreshStorageQuotaUI();
        (window as any).MashFilesUI?.refresh?.();
      },

      async uninstallMarketAppFromSettings(appId: string) {
        const entry = marketService.getEntry(appId);
        if (!entry) return;
        const confirmed = await osConfirm({
          title: `Uninstall ${entry.name}?`,
          message: `Remove ${entry.name}, free ${entry.sizeLabel} from your account quota, and revert all changes and files created by this app?`,
          confirmText: 'Uninstall',
          danger: true
        });
        if (!confirmed) return;
        await marketService.uninstall(appId);
        this.refreshStorageQuotaUI();
      },

      async emptyTrashFromSettings() {
        const confirmed = await osConfirm({
          title: 'Empty Trash?',
          message: 'Permanently delete all items in Trash to free up storage space?',
          confirmText: 'Empty Trash',
          danger: true
        });
        if (!confirmed) return;
        await filesystem.emptyTrash();
        this.refreshStorageQuotaUI();
        notifications.add('Trash Emptied', 'Freed space is now available in your 5 GB account quota.', 'success', { appId: 'settings' });
      },

      async refreshNotificationsPane() {
        const permEl = document.getElementById('set-notif-perm-label');
        const perm = await notifications.getDesktopPermissionAsync();
        const isTauriEnv = tauriBridge.isTauri();
        if (permEl) {
          permEl.textContent = isTauriEnv
            ? perm === 'granted'
              ? 'Native Desktop App notifications granted & active'
              : perm === 'denied'
                ? 'Blocked by OS — allow notifications for MashOS in System Settings'
                : 'Desktop app notification permission not yet requested'
            : perm === 'granted'
              ? 'Browser desktop permission granted'
              : perm === 'denied'
                ? 'Blocked in browser site settings — enable notifications in browser address bar'
                : perm === 'unsupported'
                  ? 'Browser Notification API unavailable in this context'
                  : 'Permission not yet requested';
        }

        const dndEl = document.getElementById('set-notif-dnd-toggle') as HTMLInputElement | null;
        if (dndEl) dndEl.checked = notifications.isDnd();

        const prefsContainer = document.getElementById('set-notif-app-prefs');
        if (prefsContainer) {
          prefsContainer.innerHTML = notifications.getManagedAppPrefs().map((a) => `
            <label class="flex items-center justify-between p-2.5 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-800 cursor-pointer">
              <span>${escapeHTML(a.label)}</span>
              <input type="checkbox" ${a.enabled ? 'checked' : ''} onchange="window.MashSettingsAppCtrl.toggleAppNotificationPref('${escapeHTML(a.id)}', this.checked)" class="w-4 h-4 accent-blue-600 cursor-pointer" />
            </label>
          `).join('');
        }

        const pushLabel = document.getElementById('set-push-status-label');
        const unsubBtn = document.getElementById('set-push-unsub-btn');
        const subscribed = await notifications.isWebPushSubscribed();
        if (pushLabel) {
          pushLabel.textContent = tauriBridge.isTauri()
            ? 'Push Transport: Tauri Native IPC'
            : subscribed
              ? 'Web Push: Subscribed (VAPID active)'
              : 'Web Push: Not subscribed';
        }
        if (unsubBtn) unsubBtn.classList.toggle('hidden', !subscribed);

        const bgDetails = await backgroundRuntime.getBackgroundPermissionDetails();
        const bgBadge = document.getElementById('set-bg-perm-badge');
        const bgDetailsEl = document.getElementById('set-bg-perm-details');
        const bgBtn = document.getElementById('set-bg-perm-btn') as HTMLButtonElement | null;
        if (bgBadge) {
          bgBadge.textContent = bgDetails.granted ? 'Granted' : 'Permission Needed';
          bgBadge.className = bgDetails.granted
            ? 'inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200'
            : 'inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200';
        }
        if (bgDetailsEl) {
          const notifText = `Notifications: ${bgDetails.notificationPermission}`;
          const persistText = `Persistent Storage: ${bgDetails.storagePersisted ? 'Granted' : 'Standard'}`;
          const syncText = `Background Sync: ${bgDetails.swActive ? (bgDetails.backgroundSyncState === 'granted' ? 'Active' : 'Service Worker Ready') : bgDetails.backgroundSyncState}`;
          bgDetailsEl.textContent = `${notifText} · ${persistText} · ${syncText}`;
        }
        if (bgBtn) {
          bgBtn.textContent = bgDetails.granted ? 'Re-verify Permission' : 'Allow Background Work';
        }

        const restoreEl = document.getElementById('set-bg-restore-toggle') as HTMLInputElement | null;
        if (restoreEl) restoreEl.checked = backgroundRuntime.isRestoreWorkspaceEnabled();
        const syncEl = document.getElementById('set-bg-sync-toggle') as HTMLInputElement | null;
        if (syncEl) syncEl.checked = backgroundRuntime.isBackgroundSyncEnabled();
        const voiceRow = document.getElementById('set-atlas-voice-row');
        if (voiceRow) voiceRow.classList.remove('hidden');
        const voiceEl = document.getElementById('set-atlas-voice-toggle') as HTMLInputElement | null;
        if (voiceEl) voiceEl.checked = (window as any).AtlasVoice?.isSystemEnabled?.() !== false;
        const syncLastEl = document.getElementById('set-bg-sync-last');
        if (syncLastEl) {
          const lastAt = backgroundRuntime.getLastBackgroundRefreshAt();
          syncLastEl.textContent = lastAt > 0
            ? `Runs quietly every 1 min · Last refreshed at ${new Date(lastAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
            : 'Runs quietly every 1 min without interrupting your work';
        }

        this.refreshPwaInstallUI();

        const tauriBadge = document.getElementById('set-tauri-env-badge');
        const tauriBg = document.getElementById('set-tauri-bg-toggle') as HTMLInputElement | null;
        const tauriAuto = document.getElementById('set-tauri-autostart-toggle') as HTMLInputElement | null;
        const tauriNote = document.getElementById('set-tauri-note');
        const isTauri = tauriBridge.isTauri();
        if (tauriBadge) tauriBadge.textContent = isTauri ? 'Tauri Desktop Active' : 'Web Browser Mode';
        if (tauriBg) {
          tauriBg.disabled = !isTauri;
          tauriBg.checked = isTauri ? ((await tauriBridge.getBackgroundMode()) ?? true) : backgroundRuntime.isTauriBackgroundEnabled();
        }
        if (tauriAuto) {
          tauriAuto.disabled = !isTauri;
          tauriAuto.checked = isTauri ? ((await tauriBridge.getAutostart()) ?? false) : false;
        }
        if (tauriNote) {
          tauriNote.textContent = isTauri
            ? 'Tray minimize-on-close and OS startup launch are connected via native Tauri commands.'
            : 'Tray hiding and OS login autostart only take effect when packaged in the Tauri desktop shell (src-tauri/).';
        }
      },

      setNotifStatusMsg(tone: 'success' | 'error' | 'info', msg: string) {
        const el = document.getElementById('set-notif-status-msg');
        if (!el) return;
        el.className = `text-xs px-3 py-2 rounded-xl border ${
          tone === 'success'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
            : tone === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-blue-50 border-blue-200 text-blue-800'
        }`;
        el.textContent = msg;
        el.classList.remove('hidden');
      },

      async enableDesktopNotifications() {
        const res = await notifications.subscribeWebPush();
        this.setNotifStatusMsg(res.ok ? 'success' : 'error', res.message);
        await this.refreshNotificationsPane();
      },

      async disableWebPush() {
        await notifications.unsubscribeWebPush();
        this.setNotifStatusMsg('info', 'Unsubscribed from server Web Push alerts.');
        await this.refreshNotificationsPane();
      },

      async sendTestNotification() {
        const res = await notifications.sendTestNotification();
        this.setNotifStatusMsg('info', res.message);
      },

      toggleDndFromSettings(checked: boolean) {
        notifications.setDnd(checked);
      },

      toggleAppNotificationPref(appId: string, checked: boolean) {
        notifications.setAppPref(appId, checked);
      },

      toggleRestoreWorkspace(checked: boolean) {
        backgroundRuntime.setRestoreWorkspaceEnabled(checked);
      },

      toggleBackgroundSync(checked: boolean) {
        backgroundRuntime.setBackgroundSyncEnabled(checked);
      },

      toggleAtlasVoiceSystem(checked: boolean) {
        (window as any).AtlasVoice?.setSystemEnabled?.(checked, { notify: true, syncCloud: true });
      },

      async requestBackgroundWorkPermission() {
        const btn = document.getElementById('set-bg-perm-btn') as HTMLButtonElement | null;
        const feedback = document.getElementById('set-bg-perm-feedback');
        if (btn) btn.disabled = true;
        try {
          const res = await backgroundRuntime.requestBackgroundWorkPermission();
          if (feedback) {
            feedback.className = 'text-xs px-3 py-2 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-800';
            feedback.textContent = `Background work enabled · Notifications: ${res.notificationPermission} · Persistent Storage: ${res.storagePersisted ? 'Granted' : 'Requested'}`;
            feedback.classList.remove('hidden');
          }
          (window as any).MashCore?.notifications?.add(
            'Background Work Allowed',
            'MashOS background sync, storage persistence, and task continuity are now active.',
            'success'
          );
          await this.refreshNotificationsPane();
        } catch (err: any) {
          if (feedback) {
            feedback.className = 'text-xs px-3 py-2 rounded-xl border bg-rose-50 border-rose-200 text-rose-800';
            feedback.textContent = err?.message || 'Unable to grant background work permission in this browser context.';
            feedback.classList.remove('hidden');
          }
        } finally {
          if (btn) btn.disabled = false;
        }
      },

      refreshPwaInstallUI() {
        const installState = backgroundRuntime.getInstallState();
        const pwaText = document.getElementById('set-pwa-status-text');
        const pwaBtn = document.getElementById('set-pwa-install-btn');
        const sidebarBtn = document.getElementById('set-sidebar-pwa-btn');
        const sidebarInstalled = document.getElementById('set-sidebar-pwa-installed');

        if (pwaText) {
          if (installState.isStandalone) {
            pwaText.textContent = `Running as installed app · ${installState.online ? 'Online' : 'Offline Mode'}`;
          } else if (installState.canPromptInstall) {
            pwaText.textContent = `Ready to install MashOS Desktop · One-click install popup available`;
          } else if (installState.isIOS) {
            pwaText.textContent = 'iOS Safari: Tap Share → Add to Home Screen to install MashOS.';
          } else if (installState.isOpera) {
            pwaText.textContent = `Opera${installState.isOperaGX ? ' GX' : ''} detected · Use address-bar Install icon if popup is blocked`;
          } else {
            pwaText.textContent = `Web Mode (${installState.online ? 'Online' : 'Offline'}) · Service Worker ${installState.swReady ? 'Active' : 'Registering...'}`;
          }
        }

        if (pwaBtn) {
          pwaBtn.classList.toggle('hidden', installState.isStandalone);
        }
        if (sidebarBtn) {
          sidebarBtn.classList.toggle('hidden', installState.isStandalone);
          sidebarBtn.title = installState.canPromptInstall
            ? 'Click to open the native MashOS Desktop install popup'
            : 'Install MashOS Desktop as a standalone app';
        }
        if (sidebarInstalled) {
          sidebarInstalled.classList.toggle('hidden', !installState.isStandalone);
        }
      },

      async triggerPwaInstall() {
        const installState = backgroundRuntime.getInstallState();
        if (installState.isStandalone) {
          this.setNotifStatusMsg('success', 'MashOS Desktop is already installed and running as an app.');
          await osAlert({
            title: 'Install MashOS Desktop',
            message: 'MashOS Desktop is already installed on this device and running as a standalone app.',
            buttonText: 'OK'
          });
          this.refreshPwaInstallUI();
          return;
        }

        if (installState.canPromptInstall) {
          const outcome = await backgroundRuntime.promptInstall();
          if (outcome === 'accepted') {
            this.setNotifStatusMsg('success', 'MashOS Desktop installation started.');
          } else if (outcome === 'dismissed') {
            this.setNotifStatusMsg('info', 'Installation prompt dismissed. Reload the page or click again once your browser allows it.');
          }
          this.refreshPwaInstallUI();
          return;
        }

        // Ensure service worker is registered and give Chromium a moment to emit beforeinstallprompt
        const sidebarBtn = document.getElementById('set-sidebar-pwa-btn') as HTMLButtonElement | null;
        const pwaBtn = document.getElementById('set-pwa-install-btn') as HTMLButtonElement | null;
        if (sidebarBtn) sidebarBtn.disabled = true;
        if (pwaBtn) pwaBtn.disabled = true;
        try {
          await backgroundRuntime.ensureServiceWorkerRegistered();
          const becameAvailable = await backgroundRuntime.waitForInstallPrompt(2500);
          if (becameAvailable) {
            const outcome = await backgroundRuntime.promptInstall();
            if (outcome === 'accepted') {
              this.setNotifStatusMsg('success', 'MashOS Desktop installation started.');
            } else if (outcome === 'dismissed') {
              this.setNotifStatusMsg('info', 'Installation prompt dismissed. You can install MashOS Desktop anytime from Settings.');
            }
            this.refreshPwaInstallUI();
            return;
          }
        } finally {
          if (sidebarBtn) sidebarBtn.disabled = false;
          if (pwaBtn) pwaBtn.disabled = false;
        }

        if (installState.isIOS) {
          await osAlert({
            title: 'Install MashOS on iPhone / iPad',
            message: '1. Tap the Share button in Safari.\n2. Scroll down and tap "Add to Home Screen".\n3. Tap "Add" to install MashOS Desktop.',
            buttonText: 'Got it'
          });
          this.refreshPwaInstallUI();
          return;
        }

        const inIframe = (() => {
          try { return window.self !== window.top; } catch { return true; }
        })();

        const message = inIframe
          ? 'Your browser only fires the native install popup in a top-level tab.\n\n1. Open MashOS directly in its own browser tab (outside any preview frame).\n2. Wait 2–3 seconds and click "Install MashOS Desktop" again.'
          : installState.isOpera
            ? 'Opera / Opera GX often blocks the JavaScript install popup (beforeinstallprompt).\n\nTo install MashOS Desktop in Opera GX:\n• Click the "Install" / monitor icon in the right side of the address bar, OR\n• Open the Opera menu → Page → Install MashOS.\n\nIf you want the one-click popup button, open MashOS in Google Chrome or Microsoft Edge on a fresh non-installed tab.'
            : 'The browser has not fired its one-click install popup yet for this tab.\n\nCommon reasons in Chrome:\n• MashOS is already installed on this Chrome profile.\n• A previous install popup was dismissed (Chrome waits before allowing it again).\n• Incognito / Guest mode disables PWA install.\n\nYou can still install immediately via the Install icon on the right side of the Chrome address bar, or Menu (⋮) → Cast, save, and share → Install MashOS.';
        await osAlert({
          title: 'Install MashOS Desktop',
          message,
          buttonText: 'Close'
        });
        this.refreshPwaInstallUI();
      },

      async toggleTauriBackground(checked: boolean) {
        await backgroundRuntime.setTauriBackgroundEnabled(checked);
      },

      async toggleTauriAutostart(checked: boolean) {
        await tauriBridge.setAutostart(checked);
      },

      async syncEverythingNow() {
        const notifs = (window as any).MashCore?.notifications;
        if (isVmSandboxMode()) {
          notifs?.add('Isolated VM Sandbox', 'Host cloud sync is disabled inside virtual machine frames.', 'info');
          return;
        }
        if (!auth?.currentUser || !navigator.onLine) {
          notifs?.add('Cloud Sync Unavailable', !navigator.onLine ? 'You are currently offline.' : 'Sign in with a cloud account to sync.', 'warning');
          return;
        }
        const [fsOk, stateOk] = await Promise.all([
          filesystem.syncToCloud(true),
          userCloudSync.syncAllUp(true)
        ]);
        const stickyCtrl = (window as any).MashStickyCtrl || (window as any).MashStickyNotesCtrl;
        await Promise.allSettled([
          (window as any).MashChatCtrl?.forceCloudResync?.(),
          (window as any).MashContactsCtrl?.forceCloudSync
            ? (window as any).MashContactsCtrl.forceCloudSync()
            : syncContactsFromCloudNow(),
          (window as any).MashCalendarCtrl?.syncCloud
            ? (window as any).MashCalendarCtrl.syncCloud()
            : syncCalendarCloudNow(),
          stickyCtrl?.syncCloud
            ? stickyCtrl.syncCloud()
            : syncStickyNotesCloudNow(),
          notifications.syncFromCloud()
        ]);
        if (!fsOk || !stateOk) {
          notifs?.add('Cloud Sync Incomplete', 'Some cloud records could not upload. Please verify your connection.', 'error');
        } else {
          notifs?.add('Cloud Sync Complete', 'All settings, widgets, desktop layout, files, and app data are synced to Firestore.', 'success');
        }
      },

      async syncFilesToCloud() {
        const notifs = (window as any).MashCore?.notifications;
        if (isVmSandboxMode()) {
          notifs?.add('Isolated VM Sandbox', 'Host cloud sync is disabled inside virtual machine frames.', 'info');
          return;
        }
        if (!auth?.currentUser || !navigator.onLine) {
          notifs?.add('Cloud Filesystem', !navigator.onLine ? 'Cannot sync while offline.' : 'Sign in with a cloud account to sync files.', 'warning');
          return;
        }
        const ok = await filesystem.syncToCloud(true);
        if (!ok) {
          notifs?.add('Cloud Filesystem', 'Sync failed or another sync is in progress.', 'error');
        }
      },

      async restoreFilesFromCloud() {
        const notifs = (window as any).MashCore?.notifications;
        if (isVmSandboxMode()) {
          notifs?.add('Isolated VM Sandbox', 'Host cloud restore is disabled inside virtual machine frames.', 'info');
          return;
        }
        if (!auth?.currentUser || !navigator.onLine) {
          notifs?.add('Cloud Restore', !navigator.onLine ? 'Cannot restore while offline.' : 'Sign in with a cloud account to restore from cloud.', 'warning');
          return;
        }
        const ok = await filesystem.loadFromCloud();
        notifs?.add('Cloud Filesystem', ok ? 'Restored files from Firestore Cloud.' : 'Unable to restore files from cloud.', ok ? 'info' : 'error');
      },

      async rebuildCacheFromCloud() {
        const notifs = (window as any).MashCore?.notifications;
        if (isVmSandboxMode()) {
          notifs?.add('Isolated VM Sandbox', 'Cloud cache rebuild is disabled inside virtual machine frames.', 'info');
          return;
        }
        if (!auth?.currentUser || !navigator.onLine) {
          notifs?.add('Cache Rebuild', !navigator.onLine ? 'Cannot refresh cache while offline.' : 'Sign in with a cloud account to pull cloud records.', 'warning');
          return;
        }
        const [fsOk, stateOk] = await Promise.all([
          filesystem.loadFromCloud(),
          userCloudSync.syncAllDown()
        ]);
        const winBody = document.getElementById('win-body-settings');
        if (winBody) {
          const activePane = document.querySelector('#mash-settings-main [id^="set-pane-"]:not(.hidden)')?.id?.replace('set-pane-', '') || 'recovery';
          winBody.innerHTML = settingsApp.render();
          refreshIcons(winBody);
          this.switchTab(activePane);
        }
        notifs?.add('Cloud Sync Refreshed', fsOk || stateOk ? 'Pulled latest settings, widgets, files, and app state from Firestore.' : 'Cloud refresh failed.', fsOk || stateOk ? 'success' : 'error');
      },

      selectedEmoji: null as string | null,
      selectedPhotoUrl: null as string | null,

      selectEmoji(emoji: string) {
        this.selectedEmoji = emoji;
        this.selectedPhotoUrl = null;
        const avatarEl = document.getElementById('settings-profile-preview-avatar');
        if (avatarEl) {
          avatarEl.innerHTML = `<span class="text-3xl">${escapeHTML(emoji)}</span>`;
        }
        const photoInput = document.getElementById('profile-input-photourl') as HTMLInputElement | null;
        if (photoInput) photoInput.value = '';
      },

      handlePhotoUpload(fileInput: HTMLInputElement) {
        const file = fileInput.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (e) => {
          const res = e.target?.result as string;
          if (res && isSafeImageUrl(res)) {
            this.selectedPhotoUrl = res;
            this.selectedEmoji = null;
            const photoInput = document.getElementById('profile-input-photourl') as HTMLInputElement | null;
            if (photoInput) photoInput.value = res.substring(0, 40) + '... (data URL)';
            const avatarEl = document.getElementById('settings-profile-preview-avatar');
            if (avatarEl) {
              avatarEl.innerHTML = `<img src="${escapeHTML(res)}" class="w-full h-full object-cover" alt="avatar" />`;
            }
          } else {
            (window as any).MashCore?.notifications?.add('Invalid Image', 'Please upload a PNG, JPG, GIF, or WebP raster image.', 'warning');
          }
        };
        reader.readAsDataURL(file);
      },

      setGoogleAccountFeedback(tone: 'success' | 'info' | 'error', msg: string) {
        const cls = `mt-2 text-[11px] font-medium px-2.5 py-1.5 rounded-lg border ${
          tone === 'success'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
            : tone === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-sky-50 border-sky-200 text-sky-800'
        }`;
        for (const id of ['settings-google-account-feedback', 'settings-google-cloud-feedback']) {
          const el = document.getElementById(id);
          if (!el) continue;
          if (!msg) {
            el.textContent = '';
            el.classList.add('hidden');
          } else {
            el.className = cls;
            el.textContent = msg;
            el.classList.remove('hidden');
          }
        }
      },

      refreshGoogleAccountUI() {
        const inlineEl = document.getElementById('settings-google-account-controls');
        if (inlineEl) {
          inlineEl.innerHTML = buildGoogleAccountInlineHTML();
          refreshIcons(inlineEl);
        }
        const cardEl = document.getElementById('settings-google-cloud-card');
        if (cardEl) {
          cardEl.innerHTML = buildGoogleAccountCloudCardHTML();
          refreshIcons(cardEl);
        }
      },

      refreshAccountProfileUI() {
        if (isVmSandboxMode()) return;
        const resolved = authManager.getDisplayUser();
        const user = resolved || {
          uid: 'guest',
          username: 'guest',
          cleanUsername: 'guest',
          fullname: 'Guest User',
          email: 'guest@mashos.local',
          userId: 'MO----',
          createdAt: Date.now(),
          photoURL: undefined,
          emoji: '🧬'
        };
        const isCloudActive = Boolean(auth?.currentUser && user.uid !== 'guest');
        const authEmail = (auth?.currentUser?.email || user.email || '').trim().toLowerCase();
        const isRealEmail = Boolean(authEmail && isStrictEmailAddress(authEmail));
        const moId = user.userId || 'MO----';
        const safePhoto = user.photoURL && isSafeImageUrl(user.photoURL) ? user.photoURL : '';

        const avatarEl = document.getElementById('settings-profile-preview-avatar');
        if (avatarEl && !this.selectedPhotoUrl && !this.selectedEmoji) {
          avatarEl.innerHTML = safePhoto
            ? `<img src="${escapeHTML(safePhoto)}" class="w-full h-full object-cover" alt="avatar" />`
            : escapeHTML(user.emoji || user.fullname.substring(0, 2).toUpperCase());
        }
        const nameEl = document.getElementById('settings-profile-preview-name');
        if (nameEl) nameEl.innerText = user.fullname;
        const emailEl = document.getElementById('settings-profile-preview-email');
        if (emailEl) emailEl.innerText = user.email || user.username;
        const idEl = document.getElementById('settings-profile-preview-id');
        if (idEl) idEl.innerText = moId;
        const displayIdEl = document.getElementById('profile-display-userid');
        if (displayIdEl) displayIdEl.innerText = moId;
        const inputIdEl = document.getElementById('profile-input-userid') as HTMLInputElement | null;
        if (inputIdEl) inputIdEl.value = moId;

        const authBadge = document.getElementById('settings-auth-status-badge');
        if (authBadge) {
          authBadge.className = `flex items-center space-x-1 ${isCloudActive ? 'text-emerald-600' : 'text-amber-600'} font-medium`;
          authBadge.innerHTML = `<i data-lucide="${isCloudActive ? 'shield-check' : 'hard-drive'}" class="w-3.5 h-3.5"></i><span>${isCloudActive ? 'Firebase Cloud Auth Active' : 'Local Guest Mode'}</span>`;
          refreshIcons(authBadge);
        }

        const cloudBadge = document.getElementById('settings-cloud-status-badge');
        if (cloudBadge) {
          cloudBadge.className = `inline-flex items-center space-x-1.5 ${isCloudActive ? 'text-emerald-600' : 'text-amber-600'} text-[11px] font-semibold`;
          cloudBadge.innerHTML = `<span class="w-2 h-2 rounded-full ${isCloudActive ? 'bg-emerald-500' : 'bg-amber-500'}"></span><span>${isCloudActive ? 'Synchronized' : 'Local Guest Mode'}</span>`;
        }

        const resetBtn = document.getElementById('settings-reset-pw-btn');
        if (resetBtn) {
          resetBtn.classList.toggle('hidden', !isRealEmail);
        }

        const fullnameInput = document.getElementById('profile-input-fullname') as HTMLInputElement | null;
        if (fullnameInput && document.activeElement !== fullnameInput && user.uid !== 'guest') {
          fullnameInput.value = user.fullname;
        }
        const emailInput = document.getElementById('profile-input-email') as HTMLInputElement | null;
        if (emailInput && document.activeElement !== emailInput && user.uid !== 'guest') {
          emailInput.value = user.email || '';
        }
        const photoInput = document.getElementById('profile-input-photourl') as HTMLInputElement | null;
        if (photoInput && document.activeElement !== photoInput && !this.selectedPhotoUrl && user.uid !== 'guest') {
          photoInput.value = user.photoURL || '';
        }
      },

      async connectGoogleAccount() {
        if (isVmSandboxMode()) {
          this.setGoogleAccountFeedback('error', 'Google Account connection is disabled inside isolated Guest VM frames.');
          return;
        }
        if (!mailService.isOAuthConfigured()) {
          this.setGoogleAccountFeedback('error', 'Google OAuth is not configured for this workspace.');
          return;
        }
        this.setGoogleAccountFeedback('info', 'Opening Google sign-in…');
        const loginHint = (auth?.currentUser?.email || authManager.getDisplayUser()?.email || '').trim();
        const ok = await mailService.connectGmailAccount(isStrictEmailAddress(loginHint) ? loginHint : undefined);
        this.refreshGoogleAccountUI();
        if (ok) {
          const acc = mailService.getActiveAccount();
          this.setGoogleAccountFeedback('success', `Connected ${acc?.email || 'Google account'}. Mail is ready to use.`);
        } else if (mailService.error) {
          this.setGoogleAccountFeedback('error', mailService.error);
        } else {
          this.setGoogleAccountFeedback('info', 'Google connection was canceled.');
        }
      },

      async reconnectGoogleAccount() {
        if (isVmSandboxMode()) return;
        this.setGoogleAccountFeedback('info', 'Reconnecting your Google account…');
        const ok = await mailService.reconnectActiveAccount();
        this.refreshGoogleAccountUI();
        if (ok) {
          const acc = mailService.getActiveAccount();
          this.setGoogleAccountFeedback('success', `Reconnected ${acc?.email || 'Google account'}.`);
        } else if (mailService.error) {
          this.setGoogleAccountFeedback('error', mailService.error);
        }
      },

      async disconnectGoogleAccount() {
        const active = mailService.getActiveAccount();
        if (!active) return;
        const confirmed = await osConfirm({
          title: 'Disconnect Google Account',
          message: `Disconnect ${active.email} from MashOS? You can reconnect it anytime in Settings or Mail.`,
          confirmText: 'Disconnect',
          danger: true
        });
        if (!confirmed) return;
        await mailService.disconnectAccount(active.id);
        this.refreshGoogleAccountUI();
        this.setGoogleAccountFeedback('info', `Disconnected ${active.email}.`);
      },

      openMailApp() {
        (window as any).MashCore?.apps?.open?.('mail');
      },

      openDriveFolder() {
        (window as any).MashCore?.apps?.open?.('files');
        setTimeout(() => (window as any).MashFilesUI?.openDriveRoot?.(), 60);
      },

      openMapsApp() {
        (window as any).MashCore?.apps?.open?.('maps');
      },

      async sendPasswordReset() {
        const email = auth?.currentUser?.email || authManager.getDisplayUser()?.email || '';
        if (!email || !isStrictEmailAddress(email)) {
          (window as any).MashCore?.notifications?.add('Password Reset', 'Add a valid personal email address to reset your password via Firebase.', 'warning');
          return;
        }
        try {
          await authManager.sendFirebasePasswordReset(email);
          (window as any).MashCore?.notifications?.add('Password Reset Sent', `Firebase sent a password reset link to ${email}.`, 'success');
        } catch (err: any) {
          (window as any).MashCore?.notifications?.add('Password Reset Error', err?.message || 'Could not send Firebase password reset email.', 'error');
        }
      },

      copyUserId() {
        const val = (document.getElementById('profile-display-userid')?.innerText || (document.getElementById('profile-input-userid') as HTMLInputElement)?.value || '').trim();
        if (val) {
          navigator.clipboard?.writeText(val);
        }
      },

      async saveProfile() {
        const statusEl = document.getElementById('profile-save-status');
        if (isVmSandboxMode()) {
          if (statusEl) {
            statusEl.innerText = "Profile edits are disabled inside isolated Guest VM frames.";
            statusEl.className = "text-xs py-1.5 px-3 rounded-lg font-medium bg-amber-100 text-amber-800";
            statusEl.classList.remove('hidden');
          }
          return;
        }
        const fullname = (document.getElementById('profile-input-fullname') as HTMLInputElement)?.value.trim();
        const email = (document.getElementById('profile-input-email') as HTMLInputElement)?.value.trim();
        const customUrl = (document.getElementById('profile-input-photourl') as HTMLInputElement)?.value.trim();

        if (!fullname) {
          if (statusEl) {
            statusEl.innerText = "Please enter a valid display name.";
            statusEl.className = "text-xs py-1.5 px-3 rounded-lg font-medium bg-red-100 text-red-800";
            statusEl.classList.remove('hidden');
          }
          return;
        }

        if (email && !isStrictEmailAddress(email)) {
          if (statusEl) {
            statusEl.innerText = "Please enter a valid email address (e.g. name@example.com), not plain text or words.";
            statusEl.className = "text-xs py-1.5 px-3 rounded-lg font-medium bg-red-100 text-red-800";
            statusEl.classList.remove('hidden');
          }
          return;
        }

        try {
          const updates: any = {
            fullname,
            email: email || undefined
          };

          if (this.selectedPhotoUrl) {
            updates.photoURL = this.selectedPhotoUrl;
            updates.emoji = undefined;
          } else if (customUrl && !customUrl.startsWith('data:') && !customUrl.includes('... (data URL)')) {
            updates.photoURL = customUrl;
            updates.emoji = undefined;
          } else if (this.selectedEmoji) {
            updates.emoji = this.selectedEmoji;
            updates.photoURL = undefined;
          }

          const currentUserId = (window as any).MashCore?.auth?.getCurrentUser()?.userId || authManager.getCurrentUser()?.userId || '';
          if (!currentUserId || !/^MO\d{4}$/.test(currentUserId)) {
            throw new Error('Sign in with a verified cloud account before updating your profile.');
          }
          await (window as any).MashCore?.auth?.updateProfile(updates);

          if (statusEl) {
            statusEl.innerText = "✓ Profile updated successfully! MashOS ID: " + currentUserId + " (Permanent)";
            statusEl.className = "text-xs py-1.5 px-3 rounded-lg font-medium bg-emerald-100 text-emerald-800";
            statusEl.classList.remove('hidden');
          }

          // Update preview card
          const nameEl = document.getElementById('settings-profile-preview-name');
          const emailEl = document.getElementById('settings-profile-preview-email');
          const idEl = document.getElementById('settings-profile-preview-id');
          if (nameEl) nameEl.innerText = fullname;
          if (emailEl) emailEl.innerText = email;
          if (idEl) idEl.innerText = currentUserId;
        } catch (err: any) {
          if (statusEl) {
            statusEl.innerText = err.message || "Failed to update profile";
            statusEl.className = "text-xs py-1.5 px-3 rounded-lg font-medium bg-red-100 text-red-800";
            statusEl.classList.remove('hidden');
          }
        }
      },

      changeTheme(t: string) {
        settings.applyTheme(t);
        const winBody = document.getElementById('win-body-settings');
        if (winBody) {
          winBody.innerHTML = settingsApp.render();
          refreshIcons(winBody);
          this.switchTab('appearance');
        }
      },

      updateThemeBuilderPreviewDom() {
        const previewWin = document.getElementById('tb-preview-window');
        const previewCta = document.getElementById('tb-preview-cta');
        const previewBar = document.getElementById('tb-preview-bar');
        const previewAmbient = document.getElementById('tb-preview-ambient');
        const previewMeta = document.getElementById('tb-preview-meta');
        const accentLabel = document.getElementById('tb-accent-hex-label');
        const colorInput = document.getElementById('tb-accent-color-input') as HTMLInputElement | null;
        const hexInput = document.getElementById('tb-accent-hex-input') as HTMLInputElement | null;
        const applyBtn = document.getElementById('tb-accent-apply-btn');
        const blurLabel = document.getElementById('tb-blur-value-label');
        const opacityLabel = document.getElementById('tb-opacity-value-label');
        const blurPx = Math.round(settings.blurIntensity);
        const opacityPct = Math.round(settings.glassOpacity * 100);
        const rgb = settings.theme === 'light' ? '248, 250, 255' : '20, 22, 30';

        if (previewWin) {
          previewWin.style.background = `rgba(${rgb}, ${settings.glassOpacity.toFixed(2)})`;
          previewWin.style.backdropFilter = `blur(${blurPx}px)`;
          (previewWin.style as any).webkitBackdropFilter = `blur(${blurPx}px)`;
        }
        if (previewCta) {
          previewCta.style.backgroundColor = settings.accentColor;
        }
        if (previewBar) {
          previewBar.style.backgroundColor = settings.accentColor;
        }
        if (applyBtn) {
          applyBtn.style.backgroundColor = settings.accentColor;
        }
        if (colorInput && colorInput.value.toLowerCase() !== settings.accentColor.toLowerCase()) {
          colorInput.value = settings.accentColor;
        }
        if (hexInput && document.activeElement !== hexInput) {
          hexInput.value = settings.accentColor.toUpperCase();
        }
        if (previewAmbient) {
          previewAmbient.style.background = `radial-gradient(circle at 22% 30%, ${settings.accentColor}, transparent 55%), radial-gradient(circle at 82% 72%, #38bdf8, transparent 50%)`;
        }
        if (previewMeta) {
          previewMeta.textContent = `${blurPx}px · ${opacityPct}%`;
        }
        if (accentLabel) {
          accentLabel.textContent = settings.accentColor.toUpperCase();
        }
        if (blurLabel) {
          blurLabel.textContent = `${blurPx}px`;
        }
        if (opacityLabel) {
          opacityLabel.textContent = `${opacityPct}%`;
        }
      },

      previewAccentColor(hex: string) {
        settings.applyAccentColor(hex, false);
        this.updateThemeBuilderPreviewDom();
      },

      onHexAccentInput(raw: string) {
        const cleaned = raw.trim().startsWith('#') ? raw.trim() : `#${raw.trim()}`;
        if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
          this.previewAccentColor(cleaned);
        }
      },

      commitHexAccentInput() {
        const hexInput = document.getElementById('tb-accent-hex-input') as HTMLInputElement | null;
        if (!hexInput) return;
        let val = hexInput.value.trim();
        if (!val.startsWith('#')) val = `#${val}`;
        if (/^#[0-9a-fA-F]{3}$/.test(val)) {
          val = `#${val[1]}${val[1]}${val[2]}${val[2]}${val[3]}${val[3]}`;
        }
        if (/^#[0-9a-fA-F]{6}$/.test(val)) {
          this.setAccentColor(val.toLowerCase());
        } else {
          hexInput.value = settings.accentColor.toUpperCase();
        }
      },

      setAccentColor(hex: string) {
        settings.applyAccentColor(hex, true);
        const winBody = document.getElementById('win-body-settings');
        if (winBody) {
          const paneContainer = document.getElementById('settings-pane-container');
          const scrollTop = paneContainer?.scrollTop || 0;
          winBody.innerHTML = settingsApp.render();
          refreshIcons(winBody);
          this.switchTab('appearance');
          const nextPane = document.getElementById('settings-pane-container');
          if (nextPane) nextPane.scrollTop = scrollTop;
        }
      },

      previewBlurIntensity(px: number) {
        settings.applyBlurIntensity(px, false);
        this.updateThemeBuilderPreviewDom();
      },

      commitBlurIntensity(px: number) {
        settings.applyBlurIntensity(px, true);
        this.updateThemeBuilderPreviewDom();
      },

      previewGlassOpacity(pct: number) {
        settings.applyGlassOpacity(pct, false);
        this.updateThemeBuilderPreviewDom();
      },

      commitGlassOpacity(pct: number) {
        settings.applyGlassOpacity(pct, true);
        this.updateThemeBuilderPreviewDom();
      },

      resetThemeBuilder() {
        settings.resetThemeBuilder();
        const winBody = document.getElementById('win-body-settings');
        if (winBody) {
          winBody.innerHTML = settingsApp.render();
          refreshIcons(winBody);
          this.switchTab('appearance');
        }
      },

      toggleSfxEnabled(checked: boolean) {
        soundSystem.setSoundEffectsEnabled(checked);
        if (checked) soundSystem.playClickSound();
      },

      toggleAudioMute() {
        soundSystem.toggleMute();
        const btn = document.getElementById('set-audio-mute-btn');
        if (btn) {
          const muted = soundSystem.isMutedState();
          btn.textContent = muted ? 'Unmute Audio' : 'Mute Audio';
          btn.className = `px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition ${
            muted ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100'
          }`;
        }
      },

      previewMasterVolume(pct: number) {
        soundSystem.setVolume(pct / 100, true);
        const lbl = document.getElementById('set-master-volume-label');
        if (lbl) lbl.textContent = `${Math.round(soundSystem.getRawVolume() * 100)}%`;
      },

      commitMasterVolume(pct: number) {
        soundSystem.setVolume(pct / 100, false);
        const lbl = document.getElementById('set-master-volume-label');
        if (lbl) lbl.textContent = `${Math.round(soundSystem.getRawVolume() * 100)}%`;
        const muteBtn = document.getElementById('set-audio-mute-btn');
        if (muteBtn) {
          const muted = soundSystem.isMutedState();
          muteBtn.textContent = muted ? 'Unmute Audio' : 'Mute Audio';
          muteBtn.className = `px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition ${
            muted ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100'
          }`;
        }
      },

      testSfx(kind: 'click' | 'minimize' | 'error') {
        if (kind === 'click') soundSystem.playClickSound();
        else if (kind === 'minimize') soundSystem.playMinimizeSound();
        else soundSystem.playErrorSound();
      },

      changeWallpaper(url: string) {
        settings.applyWallpaper(url);
        const winBody = document.getElementById('win-body-settings');
        if (winBody) {
          winBody.innerHTML = settingsApp.render();
          refreshIcons(winBody);
          this.switchTab('wallpaper');
        }
      },

      applyCustomWallpaper() {
        const input = document.getElementById('custom-wallpaper-input') as HTMLInputElement | null;
        const url = input?.value.trim() || '';
        if (!url) return;
        if (!isSafeImageUrl(url)) {
          (window as any).MashCore?.notifications?.add("Invalid URL", "Wallpaper URL must be a valid https://, http://, or raster image data URL.", 'error');
          return;
        }
        settings.applyWallpaper(url);
        const winBody = document.getElementById('win-body-settings');
        if (winBody) {
          winBody.innerHTML = settingsApp.render();
          refreshIcons(winBody);
          this.switchTab('wallpaper');
        }
      },

      changeIconSize(size: 'small' | 'medium' | 'large') {
        settings.applyIconSize(size);
        (window as any).MashSettings?.apply(size);
      },

      changeWindowControlStyle(style: 'macos' | 'windows11') {
        settings.applyWindowControlStyle(style);

        // Update cards in settings UI
        const macosCard = document.getElementById('winstyle-card-macos');
        const win11Card = document.getElementById('winstyle-card-windows11');
        const macosCheck = document.getElementById('winstyle-check-macos');
        const win11Check = document.getElementById('winstyle-check-windows11');

        if (macosCard && win11Card) {
          if (style === 'macos') {
            macosCard.className = "p-4 rounded-2xl border-2 cursor-pointer transition hover:shadow-md border-sky-500 bg-sky-50/50 shadow-xs";
            win11Card.className = "p-4 rounded-2xl border-2 cursor-pointer transition hover:shadow-md border-gray-200 bg-white hover:bg-gray-50";
            macosCheck?.classList.remove('hidden');
            win11Check?.classList.add('hidden');
          } else {
            win11Card.className = "p-4 rounded-2xl border-2 cursor-pointer transition hover:shadow-md border-sky-500 bg-sky-50/50 shadow-xs";
            macosCard.className = "p-4 rounded-2xl border-2 cursor-pointer transition hover:shadow-md border-gray-200 bg-white hover:bg-gray-50";
            win11Check?.classList.remove('hidden');
            macosCheck?.classList.add('hidden');
          }
        }
      },

      toggleNativeGestures(enabled: boolean) {
        settings.applyNativeGestures(enabled);
      }
    };

    const existingMailHandler = (window as any).__mashSettingsMailChangedHandler;
    if (existingMailHandler) {
      window.removeEventListener(MASHOS_MAIL_CHANGED_EVENT, existingMailHandler);
    }
    const mailHandler = () => {
      if (
        document.getElementById('settings-google-account-controls') ||
        document.getElementById('settings-google-cloud-card')
      ) {
        (window as any).MashSettingsAppCtrl?.refreshGoogleAccountUI?.();
      }
    };
    (window as any).__mashSettingsMailChangedHandler = mailHandler;
    window.addEventListener(MASHOS_MAIL_CHANGED_EVENT, mailHandler);

    const existingStorageHandler = (window as any).__mashSettingsStorageHandler;
    if (existingStorageHandler) {
      window.removeEventListener('mashos_storage_changed', existingStorageHandler);
      window.removeEventListener('mashos_cloud_synced', existingStorageHandler);
      window.removeEventListener('mashos_bg_cloud_refreshed', existingStorageHandler);
      window.removeEventListener('mashos_user_changed', existingStorageHandler);
    }
    const existingUserHandler = (window as any).__mashSettingsUserHandler;
    if (existingUserHandler) {
      window.removeEventListener('mashos_user_changed', existingUserHandler);
    }
    const storageHandler = () => {
      if (document.getElementById('set-storage-widget')) {
        (window as any).MashSettingsAppCtrl?.refreshStorageQuotaUI?.();
      }
    };
    const userHandler = () => {
      storageHandler();
      (window as any).MashSettingsAppCtrl?.refreshAccountProfileUI?.();
      (window as any).MashSettingsAppCtrl?.refreshGoogleAccountUI?.();
    };
    (window as any).__mashSettingsStorageHandler = storageHandler;
    (window as any).__mashSettingsUserHandler = userHandler;
    window.addEventListener('mashos_storage_changed', storageHandler);
    window.addEventListener('mashos_cloud_synced', storageHandler);
    window.addEventListener('mashos_bg_cloud_refreshed', storageHandler);
    window.addEventListener('mashos_user_changed', userHandler);
    const existingPwaHandler = (window as any).__mashSettingsPwaHandler;
    if (existingPwaHandler) {
      window.removeEventListener('mashos_pwa_install_available', existingPwaHandler);
      window.removeEventListener('mashos_pwa_installed', existingPwaHandler);
    }
    const pwaHandler = () => {
      (window as any).MashSettingsAppCtrl?.refreshPwaInstallUI?.();
    };
    (window as any).__mashSettingsPwaHandler = pwaHandler;
    window.addEventListener('mashos_pwa_install_available', pwaHandler);
    window.addEventListener('mashos_pwa_installed', pwaHandler);

    (window as any).MashSettingsAppCtrl?.refreshPwaInstallUI?.();
  }
};
