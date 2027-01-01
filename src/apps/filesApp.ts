import { filesystem } from '../core/filesystem.ts';
import { openFileInApp, getFileAssociation } from '../core/fileAssociations.ts';
import { osConfirm, osPrompt } from '../core/osDialog.ts';
import { isInternalViewerApp } from '../core/hiddenApps.ts';
import type { AppDefinition, VNode } from '../core/types.ts';
import { escapeHTML, formatBytes, refreshIcons } from '../core/utils.ts';
import {
  fileTagsService,
  FILE_TAG_DEFS,
  FILE_TAGS_CHANGED_EVENT,
  type FileTagColor
} from '../core/fileTagsService.ts';
import {
  DRIVE_CHANGED_EVENT,
  driveService,
  getDriveItemIcon,
  getDriveItemTypeLabel,
  type DriveBreadcrumb,
  type DriveFileItem
} from '../core/driveService.ts';

type SmartFolderMode = 'browse' | 'drive' | 'recent' | 'favorites' | 'large' | 'media' | 'tagged';

type FilesNavEntry =
  | { kind: 'local'; path: string }
  | { kind: 'drive'; stack: DriveBreadcrumb[] };

const DRIVE_VIRTUAL_PATH = 'Home/Drive';
const GOOGLE_G_ICON_SVG = `<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"/></svg>`;

let filesOutsideClickBound = false;
let fileTagsListenerBound = false;
let driveListenerBound = false;
let activeSmartFolder: SmartFolderMode = 'browse';
let activeTagColor: FileTagColor | null = null;
let filesSearchOpen = false;
let driveSearchTimer: ReturnType<typeof setTimeout> | null = null;
let navHistory: FilesNavEntry[] = [{ kind: 'local', path: filesystem.currentPath || 'Home' }];
let navIndex = 0;

interface TransferPickerState {
  direction: 'local_to_drive' | 'drive_to_local';
  mode: 'copy' | 'move';
  localPaths: string[];
  driveItems: DriveFileItem[];
  driveStack: DriveBreadcrumb[];
  driveFolders: DriveFileItem[];
  driveLoading: boolean;
  driveError: string | null;
  localPath: string;
  submitting: boolean;
}
let transferPicker: TransferPickerState | null = null;

function pushNavEntry(entry: FilesNavEntry) {
  const current = navHistory[navIndex];
  const isSame =
    current &&
    current.kind === entry.kind &&
    (entry.kind === 'local'
      ? current.kind === 'local' && current.path === entry.path
      : current.kind === 'drive' &&
        JSON.stringify(current.stack) === JSON.stringify(entry.stack));
  if (isSame) return;
  navHistory = navHistory.slice(0, navIndex + 1);
  navHistory.push(entry);
  navIndex = navHistory.length - 1;
}

function getSortedDriveItems(): DriveFileItem[] {
  const items = [...driveService.items];
  const dir = filesystem.sortOrder === 'asc' ? 1 : -1;
  items.sort((a, b) => {
    if (a.isFolder !== b.isFolder) {
      return a.isFolder ? -1 : 1;
    }
    if (filesystem.sortBy === 'date') {
      return (a.modifiedMs - b.modifiedMs) * dir;
    }
    if (filesystem.sortBy === 'size') {
      return (a.size - b.size) * dir;
    }
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) * dir;
  });
  return items;
}

function renderDriveTrashHTML(): { contentHtml: string; count: number; pathLabel: string } {
  const pathLabel = 'Home/Drive/Trash';
  if (driveService.trashLoading) {
    return {
      count: 0,
      pathLabel,
      contentHtml: `
        <div class="p-6 flex flex-col items-center justify-center space-y-3 text-gray-500">
          <i data-lucide="loader-2" class="w-6 h-6 animate-spin text-sky-600"></i>
          <p class="text-xs font-medium">Loading Google Drive Trash...</p>
        </div>
      `
    };
  }

  if (driveService.trashError) {
    return {
      count: 0,
      pathLabel,
      contentHtml: `
        <div class="p-6 flex flex-col items-center justify-center space-y-3 text-center">
          <div class="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
            <i data-lucide="alert-circle" class="w-5 h-5"></i>
          </div>
          <p class="text-xs font-medium text-rose-700">${escapeHTML(driveService.trashError)}</p>
          <button onclick="window.MashFilesUI.openDriveTrash()" class="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-medium transition cursor-pointer">Retry</button>
        </div>
      `
    };
  }

  const trashItems = driveService.trashItems;
  if (trashItems.length === 0) {
    return {
      count: 0,
      pathLabel,
      contentHtml: `
        <div class="flex flex-col items-center justify-center min-h-full p-6 text-center text-gray-400 space-y-3 select-none">
          <div class="w-12 h-12 rounded-2xl bg-gray-100 flex items-center justify-center text-gray-400">
            <i data-lucide="trash-2" class="w-6 h-6"></i>
          </div>
          <div class="space-y-1">
            <h3 class="text-sm font-semibold text-gray-800">Drive Trash is Empty</h3>
            <p class="text-xs text-gray-500">Deleted files and folders from Google Drive appear here where you can restore them.</p>
          </div>
          <button onclick="window.MashFilesUI.exitDriveTrash()" class="px-3 py-1.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-lg text-xs font-medium transition cursor-pointer">
            Back to Drive
          </button>
        </div>
      `
    };
  }

  return {
    count: trashItems.length,
    pathLabel,
    contentHtml: `
      <div class="p-4 space-y-3 select-none">
        <div class="flex items-center justify-between pb-2 border-b border-gray-200">
          <div class="flex items-center space-x-2 text-xs text-gray-600 font-medium">
            <i data-lucide="trash-2" class="w-4 h-4 text-rose-500"></i>
            <span>Google Drive Trash (${trashItems.length} items)</span>
          </div>
          <button onclick="window.MashFilesUI.exitDriveTrash()" class="px-2.5 py-1 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-lg text-xs font-medium transition cursor-pointer">
            Back to Drive Files
          </button>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          ${trashItems.map((item) => {
            const safeId = escapeHTML(item.id);
            const safeName = escapeHTML(item.name);
            const iconName = getDriveItemIcon(item);
            const typeLabel = getDriveItemTypeLabel(item);
            return `
              <div class="p-3 bg-white border border-gray-200 rounded-xl shadow-xs flex flex-col justify-between space-y-3">
                <div class="flex items-start space-x-3">
                  <div class="w-10 h-10 rounded-lg bg-gray-100 text-gray-600 flex items-center justify-center shrink-0">
                    <i data-lucide="${iconName}" class="w-5 h-5"></i>
                  </div>
                  <div class="min-w-0 flex-1">
                    <h4 class="text-xs font-semibold text-gray-900 truncate" title="${safeName}">${safeName}</h4>
                    <p class="text-[10px] text-gray-400">${typeLabel} · ${item.size ? `${Math.round(item.size / 1024)} KB` : ''}</p>
                    <p class="text-[10px] text-gray-400 mt-0.5">Deleted: ${item.modifiedTime ? new Date(item.modifiedTime).toLocaleDateString() : 'Unknown'}</p>
                  </div>
                </div>
                <div class="flex items-center gap-1.5 pt-1 border-t border-gray-100">
                  <button data-drive-id="${safeId}" onclick="window.MashFilesUI.restoreDriveItem(this.dataset.driveId)"
                    class="flex-1 py-1 px-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-medium flex items-center justify-center gap-1 transition cursor-pointer">
                    <i data-lucide="rotate-ccw" class="w-3 h-3"></i>
                    <span>Restore</span>
                  </button>
                  <button data-drive-id="${safeId}" onclick="window.MashFilesUI.deleteDriveItemForever(this.dataset.driveId)"
                    class="py-1 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-medium flex items-center justify-center gap-1 transition cursor-pointer" title="Delete Forever">
                    <i data-lucide="trash-2" class="w-3 h-3"></i>
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `
  };
}

function renderDriveContentHTML(): { contentHtml: string; count: number; pathLabel: string } {
  const pathLabel = `Home/${driveService.breadcrumbs.map((b) => b.name).join('/')}`;
  const hasAccess = driveService.hasAccess();
  const isConnecting = driveService.isConnecting();
  const isConfigured = driveService.isOAuthConfigured();
  const connectedEmail = driveService.getConnectedEmail();

  if (!hasAccess) {
    if (driveService.isRestoring()) {
      return {
        count: 0,
        pathLabel,
        contentHtml: `
          <div class="flex flex-col items-center justify-center min-h-full p-6 text-center select-none">
            <div class="max-w-sm w-full bg-white rounded-2xl border border-gray-200/90 shadow-sm p-6 space-y-3">
              <div class="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-200/70 text-sky-600 flex items-center justify-center mx-auto">
                <i data-lucide="loader-2" class="w-6 h-6 animate-spin"></i>
              </div>
              <h3 class="text-sm font-bold text-gray-900">Restoring Google Drive…</h3>
              <p class="text-xs text-gray-500">Loading your saved Google session securely.</p>
            </div>
          </div>
        `
      };
    }

    return {
      count: 0,
      pathLabel,
      contentHtml: `
        <div class="flex flex-col items-center justify-center min-h-full p-6 text-center select-none">
          <div class="max-w-sm w-full bg-white rounded-2xl border border-gray-200/90 shadow-sm p-6 space-y-4">
            <div class="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-200/70 text-sky-600 flex items-center justify-center mx-auto">
              <i data-lucide="cloud" class="w-6 h-6"></i>
            </div>
            <div class="space-y-1.5">
              <h3 class="text-sm font-bold text-gray-900">
                ${connectedEmail ? 'Allow Google Drive Access' : 'Connect Google Drive'}
              </h3>
              <p class="text-xs text-gray-500 leading-relaxed">
                ${connectedEmail
                  ? `Sign in as <span class="font-medium text-gray-700">${escapeHTML(connectedEmail)}</span> to browse, organize, and manage your Google Drive files inside MashOS Files.`
                  : 'Sign in with Google to view your Drive folders and open your files directly inside MashOS Files.'}
              </p>
            </div>
            ${driveService.error ? `
              <div class="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 text-left">
                ${escapeHTML(driveService.error)}
              </div>
            ` : ''}
            <div class="flex justify-center pt-1">
              <button type="button"
                onclick="window.MashFilesUI.connectDrive()"
                ${isConnecting || !isConfigured ? 'disabled' : ''}
                class="inline-flex items-center justify-center gap-3 h-10 px-4 rounded-md bg-white hover:bg-slate-50 active:bg-slate-100 disabled:opacity-60 text-[#1f1f1f] border border-[#747775] shadow-xs text-[13px] font-medium transition cursor-pointer">
                ${GOOGLE_G_ICON_SVG}
                <span>${isConnecting ? 'Connecting…' : isConfigured ? 'Sign in with Google' : 'Google Sign-In Unavailable'}</span>
              </button>
            </div>
            <p class="text-[11px] text-gray-400">
              Encrypted Google Drive connection · Persists across sessions
            </p>
          </div>
        </div>
      `
    };
  }

  if (driveService.viewMode === 'trash') {
    return renderDriveTrashHTML();
  }

  if (driveService.loading) {
    return {
      count: 0,
      pathLabel,
      contentHtml: `
        <div class="p-4 space-y-4">
          <div class="flex items-center gap-2 text-xs text-gray-500">
            <i data-lucide="loader-2" class="w-4 h-4 animate-spin text-sky-600"></i>
            <span>${driveService.searchQuery.trim() ? 'Searching Google Drive…' : 'Loading Google Drive folder…'}</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            ${Array.from({ length: 10 }).map(() => `
              <div class="p-3 rounded-xl border border-gray-200/70 bg-white/70 animate-pulse flex flex-col items-center gap-2">
                <div class="w-12 h-12 rounded-xl bg-gray-200/80"></div>
                <div class="w-24 h-3 rounded bg-gray-200/80"></div>
                <div class="w-14 h-2.5 rounded bg-gray-100"></div>
              </div>
            `).join('')}
          </div>
        </div>
      `
    };
  }

  if (driveService.error && driveService.items.length === 0) {
    return {
      count: 0,
      pathLabel,
      contentHtml: `
        <div class="flex flex-col items-center justify-center min-h-full p-6 text-center select-none">
          <div class="max-w-sm w-full bg-white rounded-2xl border border-rose-200 shadow-sm p-5 space-y-3">
            <div class="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
              <i data-lucide="alert-circle" class="w-5 h-5"></i>
            </div>
            <div class="text-xs font-semibold text-gray-900">Unable to load Google Drive</div>
            <p class="text-[11px] text-rose-700 leading-relaxed">${escapeHTML(driveService.error)}</p>
            <div class="flex items-center justify-center gap-2 pt-1">
              <button type="button" onclick="window.MashFilesUI.refreshDrive()"
                class="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-medium transition cursor-pointer">
                Retry
              </button>
              <button type="button" onclick="window.MashFilesUI.connectDrive()"
                class="px-3 py-1.5 bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 rounded-lg text-xs font-medium transition cursor-pointer">
                Reconnect Google
              </button>
            </div>
          </div>
        </div>
      `
    };
  }

  const items = getSortedDriveItems();
  const errorBanner = driveService.error ? `
    <div class="mx-4 mt-3 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between gap-2">
      <span class="truncate">${escapeHTML(driveService.error)}</span>
      <button type="button" onclick="window.MashFilesUI.refreshDrive()" class="px-2 py-0.5 rounded bg-white border border-rose-200 text-[11px] font-medium hover:bg-rose-100 cursor-pointer shrink-0">Retry</button>
    </div>
  ` : '';

  const searchBanner = driveService.searchQuery.trim() ? `
    <div class="px-4 pt-3 flex items-center justify-between text-xs text-gray-500">
      <span>Drive search results for "<strong class="text-gray-800">${escapeHTML(driveService.searchQuery.trim())}</strong>"</span>
      <button type="button" onclick="window.MashFilesUI.clearDriveSearch()" class="text-blue-600 hover:underline cursor-pointer">Clear search</button>
    </div>
  ` : '';

  if (items.length === 0) {
    return {
      count: 0,
      pathLabel,
      contentHtml: `
        ${errorBanner}
        ${searchBanner}
        <div id="files-empty-state" class="flex flex-col items-center justify-center min-h-full p-6 text-gray-400 space-y-2 select-none">
          <i data-lucide="cloud" class="w-12 h-12 text-sky-300"></i>
          <p class="text-xs font-medium text-gray-500">
            ${driveService.searchQuery.trim() ? 'No matching files found in Google Drive' : 'This Drive folder is empty'}
          </p>
          <button type="button" onclick="window.MashFilesUI.refreshDrive()"
            class="text-xs bg-white border border-gray-200 text-gray-700 px-3 py-1.5 rounded-lg shadow-xs hover:bg-gray-50 transition cursor-pointer">
            Refresh
          </button>
        </div>
      `
    };
  }

  const loadMoreHtml = driveService.nextPageToken ? `
    <div class="px-4 pb-4 flex justify-center">
      <button type="button" onclick="window.MashFilesUI.loadMoreDrive()" ${driveService.loadingMore ? 'disabled' : ''}
        class="px-4 py-1.5 rounded-lg bg-white hover:bg-gray-50 border border-gray-200 text-xs font-medium text-gray-700 shadow-xs transition cursor-pointer disabled:opacity-60">
        ${driveService.loadingMore ? 'Loading more…' : 'Load more items'}
      </button>
    </div>
  ` : '';

  if (filesystem.viewMode === 'grid') {
    return {
      count: items.length,
      pathLabel,
      contentHtml: `
        ${errorBanner}
        ${searchBanner}
        <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 p-4">
          ${items.map((item) => {
            const isSelected = driveService.selectedId === item.id;
            const isBusy = driveService.busyFileId === item.id;
            const iconName = getDriveItemIcon(item);
            const subtitle = item.isFolder
              ? (item.shared ? 'Shared folder' : 'Drive folder')
              : item.size > 0
                ? formatBytes(item.size)
                : getDriveItemTypeLabel(item);
            return `
              <div class="mash-file-card p-3 rounded-xl border ${isSelected ? 'bg-blue-100/80 border-blue-400 shadow-sm' : 'bg-white/70 hover:bg-white border-black/5'} transition flex flex-col items-center text-center cursor-pointer select-none group relative"
                data-drive-id="${escapeHTML(item.id)}"
                onclick="window.MashFilesUI.selectDriveItem(this.dataset.driveId)"
                ondblclick="window.MashFilesUI.handleDriveDoubleClick(this.dataset.driveId)"
                oncontextmenu="window.MashFilesUI.showDriveContextMenu(event, this.dataset.driveId)">
                ${(item.shared || item.starred || isBusy) ? `
                  <div class="absolute top-2 right-2 flex items-center gap-1 pointer-events-none">
                    ${isBusy ? `<i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin text-blue-600"></i>` : ''}
                    ${item.shared ? `<i data-lucide="users" class="w-3 h-3 text-sky-500"></i>` : ''}
                    ${item.starred ? `<i data-lucide="star" class="w-3 h-3 text-amber-500 fill-amber-400"></i>` : ''}
                  </div>
                ` : ''}
                <div class="w-12 h-12 rounded-xl ${item.isFolder ? 'bg-amber-100 text-amber-600' : 'bg-sky-50 text-sky-600'} flex items-center justify-center mb-2 group-hover:scale-105 transition shadow-sm">
                  <i data-lucide="${iconName}" class="w-6 h-6"></i>
                </div>
                <div class="w-full text-xs font-semibold text-gray-800 truncate" title="${escapeHTML(item.name)}">${escapeHTML(item.name)}</div>
                <div class="text-[10px] text-gray-400 mt-0.5 truncate max-w-full">${escapeHTML(subtitle)}</div>
              </div>
            `;
          }).join('')}
        </div>
        ${loadMoreHtml}
      `
    };
  }

  return {
    count: items.length,
    pathLabel,
    contentHtml: `
      ${errorBanner}
      ${searchBanner}
      <div class="divide-y divide-gray-100 p-2 text-xs">
        <div class="grid grid-cols-12 px-3 py-1.5 text-gray-400 font-semibold uppercase text-[10px]">
          <span class="col-span-6">Name</span>
          <span class="col-span-3">Date Modified</span>
          <span class="col-span-3 text-right">Size</span>
        </div>
        ${items.map((item) => {
          const isSelected = driveService.selectedId === item.id;
          const isBusy = driveService.busyFileId === item.id;
          const iconName = getDriveItemIcon(item);
          const modDate = item.modifiedMs ? new Date(item.modifiedMs).toLocaleDateString() : '—';
          const sizeText = item.isFolder
            ? 'Folder'
            : item.size > 0
              ? formatBytes(item.size)
              : getDriveItemTypeLabel(item);
          return `
            <div class="mash-file-row grid grid-cols-12 px-3 py-2 rounded-lg items-center ${isSelected ? 'bg-blue-100/80 text-blue-900 font-medium' : 'hover:bg-black/5 text-gray-700'} transition cursor-pointer select-none"
              data-drive-id="${escapeHTML(item.id)}"
              onclick="window.MashFilesUI.selectDriveItem(this.dataset.driveId)"
              ondblclick="window.MashFilesUI.handleDriveDoubleClick(this.dataset.driveId)"
              oncontextmenu="window.MashFilesUI.showDriveContextMenu(event, this.dataset.driveId)">
              <div class="col-span-6 flex items-center space-x-2 truncate">
                <i data-lucide="${isBusy ? 'loader-2' : iconName}" class="w-4 h-4 ${isBusy ? 'animate-spin text-blue-600' : item.isFolder ? 'text-amber-500' : 'text-sky-600'} shrink-0"></i>
                <span class="truncate">${escapeHTML(item.name)}</span>
                ${item.shared ? `<i data-lucide="users" class="w-3 h-3 text-sky-500 shrink-0"></i>` : ''}
                ${item.starred ? `<i data-lucide="star" class="w-3 h-3 text-amber-500 fill-amber-400 shrink-0"></i>` : ''}
              </div>
              <div class="col-span-3 text-gray-400 text-[11px] truncate">${escapeHTML(modDate)}</div>
              <div class="col-span-3 text-right text-gray-400 text-[11px] tabular-nums truncate">${escapeHTML(sizeText)}</div>
            </div>
          `;
        }).join('')}
      </div>
      ${loadMoreHtml}
    `
  };
}

const MEDIA_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|ico|mp3|wav|ogg|m4a|flac|aac|mp4|webm|mov|mkv)$/i;

export const filesApp: AppDefinition = {
  id: 'files',
  name: 'Files',
  icon: 'folder-open',
  width: '840px',
  height: '540px',
  render() {
    const isDriveMode = activeSmartFolder === 'drive';
    const currentPath = filesystem.currentPath || 'Home';
    const currentNode = filesystem.getNode(currentPath);
    const isTrash = !isDriveMode && currentPath.endsWith('Trash');

    // Breadcrumb segments
    const breadcrumbHtml = isDriveMode
      ? `
        <span class="flex items-center space-x-1">
          <button data-path="Home" onclick="window.MashFilesUI.navigateTo(this.dataset.path)"
            class="px-1.5 py-0.5 rounded hover:bg-black/10 text-gray-600 transition cursor-pointer">
            Home
          </button>
          <span class="text-gray-400">/</span>
        </span>
        ${driveService.breadcrumbs.map((crumb, idx) => {
          const isLast = idx === driveService.breadcrumbs.length - 1;
          return `
            <span class="flex items-center space-x-1">
              <button type="button" onclick="window.MashFilesUI.jumpToDriveBreadcrumb(${idx})"
                class="px-1.5 py-0.5 rounded hover:bg-black/10 ${isLast ? 'font-bold text-gray-900' : 'text-gray-600'} transition cursor-pointer inline-flex items-center gap-1">
                ${idx === 0 ? '<i data-lucide="cloud" class="w-3.5 h-3.5 text-sky-600"></i>' : ''}
                <span>${escapeHTML(crumb.name)}</span>
              </button>
              ${!isLast ? '<span class="text-gray-400">/</span>' : ''}
            </span>
          `;
        }).join('')}
      `
      : currentPath.split('/').filter(Boolean).map((part, idx, pathParts) => {
          const fullSubPath = pathParts.slice(0, idx + 1).join('/');
          const isLast = idx === pathParts.length - 1;
          return `
            <span class="flex items-center space-x-1">
              <button data-path="${escapeHTML(fullSubPath)}" onclick="window.MashFilesUI.navigateTo(this.dataset.path)"
                ondragover="window.MashFilesUI.handleFolderDragOver(event, this, this.dataset.path)"
                ondragleave="window.MashFilesUI.handleFolderDragLeave(event, this)"
                ondrop="window.MashFilesUI.handleFolderDrop(event, this, this.dataset.path)"
                class="px-1.5 py-0.5 rounded hover:bg-black/10 ${isLast ? 'font-bold text-gray-900' : 'text-gray-600'} transition cursor-pointer">
                ${escapeHTML(part)}
              </button>
              ${!isLast ? '<span class="text-gray-400">/</span>' : ''}
            </span>
          `;
        }).join('');

    // Child items (or Smart Folder / Drive collection)
    let entries: Array<{ name: string; node: VNode; fullPath: string; isVirtualDrive?: boolean }> = [];
    let driveViewData: { contentHtml: string; count: number; pathLabel: string } | null = null;

    if (isDriveMode) {
      driveViewData = renderDriveContentHTML();
    } else if (activeSmartFolder === 'browse') {
      if (currentNode && currentNode.type === 'dir') {
        entries = Object.entries(currentNode.children).map(([name, node]) => ({
          name,
          node,
          fullPath: `${currentPath}/${name}`
        }));

        if (currentPath === 'Home') {
          entries.push({
            name: 'Drive',
            fullPath: DRIVE_VIRTUAL_PATH,
            isVirtualDrive: true,
            node: {
              name: 'Drive',
              type: 'dir',
              children: {},
              created: 0,
              modified: Date.now()
            } as VNode
          });
        }

        // Sort entries
        entries.sort((a, b) => {
          if (a.node.type !== b.node.type) {
            return a.node.type === 'dir' ? -1 : 1; // folders first
          }
          if (filesystem.sortBy === 'date') {
            return filesystem.sortOrder === 'asc' ? a.node.modified - b.node.modified : b.node.modified - a.node.modified;
          }
          if (filesystem.sortBy === 'size') {
            const sa = a.node.type === 'file' ? filesystem.getFileSize(a.node) : 0;
            const sb = b.node.type === 'file' ? filesystem.getFileSize(b.node) : 0;
            return filesystem.sortOrder === 'asc' ? sa - sb : sb - sa;
          }
          return filesystem.sortOrder === 'asc' ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name);
        });
      }
    } else {
      const all = filesystem.collectAllEntries().filter((e) => !e.isTrash);
      if (activeSmartFolder === 'recent') {
        const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
        entries = all
          .filter((e) => e.node.type === 'file' && (e.node.modified || 0) >= cutoff)
          .sort((a, b) => (b.node.modified || 0) - (a.node.modified || 0));
      } else if (activeSmartFolder === 'favorites') {
        const favSet = new Set(fileTagsService.getFavorites());
        entries = all.filter((e) => favSet.has(e.fullPath));
      } else if (activeSmartFolder === 'large') {
        entries = all
          .filter((e) => e.node.type === 'file')
          .sort((a, b) => filesystem.getFileSize(b.node as any) - filesystem.getFileSize(a.node as any))
          .slice(0, 30);
      } else if (activeSmartFolder === 'media') {
        entries = all
          .filter((e) => e.node.type === 'file' && MEDIA_EXT_RE.test(e.name))
          .sort((a, b) => (b.node.modified || 0) - (a.node.modified || 0));
      } else if (activeSmartFolder === 'tagged') {
        const taggedSet = new Set(fileTagsService.getTaggedPaths(activeTagColor));
        entries = all.filter((e) => taggedSet.has(e.fullPath));
      }
    }

    const emptyLabel = activeSmartFolder === 'favorites'
      ? 'No favorited files yet'
      : activeSmartFolder === 'tagged'
        ? 'No files with this tag'
        : activeSmartFolder === 'media'
          ? 'No media files found'
          : activeSmartFolder === 'recent'
            ? 'No files modified in the last 7 days'
            : activeSmartFolder === 'large'
              ? 'No files found'
              : isTrash
                ? 'Trash is empty'
                : 'This folder is empty';

    // Render items according to viewMode (grid or list)
    let contentHtml = '';
    if (driveViewData) {
      contentHtml = driveViewData.contentHtml;
    } else if (entries.length === 0) {
      contentHtml = `
        <div id="files-empty-state" class="flex flex-col items-center justify-center min-h-full p-6 text-gray-400 space-y-2 select-none">
          <i data-lucide="${activeSmartFolder === 'favorites' ? 'star' : activeSmartFolder === 'tagged' ? 'tag' : isTrash ? 'trash' : 'folder'}" class="w-12 h-12 text-gray-300"></i>
          <p class="text-xs font-medium text-gray-500">${emptyLabel}</p>
          ${activeSmartFolder === 'browse' && !isTrash ? `
            <p class="text-[11px] text-gray-400">Drag files here or right-click for folder options</p>
            <button onclick="window.MashFilesUI.newFile()" class="text-xs bg-blue-600 text-white px-3 py-1.5 rounded-lg shadow-sm hover:bg-blue-700 transition cursor-pointer">Create a File</button>
          ` : activeSmartFolder !== 'browse' ? `
            <p class="text-[11px] text-gray-400">Right-click any file to favorite or assign a color tag</p>
          ` : ''}
        </div>
      `;
    } else if (filesystem.viewMode === 'grid') {
      contentHtml = `
        <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 p-4">
          ${entries.map(item => {
            if (item.isVirtualDrive) {
              const isSelected = filesystem.selectedPaths.has(DRIVE_VIRTUAL_PATH);
              const driveEmail = driveService.getConnectedEmail();
              const driveSub = driveService.hasAccess() && driveEmail ? driveEmail : 'Google Drive';
              return `
                <div class="mash-file-card p-3 rounded-xl border ${isSelected ? 'bg-blue-100/80 border-blue-400 shadow-sm' : 'bg-white/75 hover:bg-white border-sky-200/70'} transition flex flex-col items-center text-center cursor-pointer select-none group relative"
                  data-path="${DRIVE_VIRTUAL_PATH}"
                  data-type="dir"
                  data-is-dir="true"
                  onclick="window.MashFilesUI.selectItem(event, this.dataset.path)"
                  ondblclick="window.MashFilesUI.handleDoubleClick(this.dataset.path)"
                  oncontextmenu="window.MashFilesUI.showContextMenu(event, this.dataset.path)">
                  <div class="w-12 h-12 rounded-xl bg-sky-100 text-sky-600 flex items-center justify-center mb-2 group-hover:scale-105 transition shadow-sm">
                    <i data-lucide="cloud" class="w-6 h-6"></i>
                  </div>
                  <div class="w-full text-xs font-semibold text-gray-800 truncate">Drive</div>
                  <div class="text-[10px] text-sky-600 mt-0.5 truncate max-w-full font-medium">${escapeHTML(driveSub)}</div>
                </div>
              `;
            }

            const isDir = item.node.type === 'dir';
            const assoc = isDir ? null : getFileAssociation(item.name);
            const iconName = isDir ? 'folder' : (assoc?.icon || 'file');
            const isSelected = filesystem.selectedPaths.has(item.fullPath);
            const isFav = fileTagsService.isFavorite(item.fullPath);
            const tags = fileTagsService.getTags(item.fullPath);
            const tagDotsHtml = tags.map((c) => {
              const def = fileTagsService.getTagDef(c);
              return def ? `<span class="w-2 h-2 rounded-full ${def.dotClass}" title="${escapeHTML(def.label)}"></span>` : '';
            }).join('');

            return `
              <div class="mash-file-card p-3 rounded-xl border ${isSelected ? 'bg-blue-100/80 border-blue-400 shadow-sm' : 'bg-white/60 hover:bg-white/90 border-black/5'} transition flex flex-col items-center text-center cursor-pointer select-none group relative"
                data-path="${escapeHTML(item.fullPath)}"
                data-type="${item.node.type}"
                data-is-dir="${isDir ? 'true' : 'false'}"
                draggable="true"
                ondragstart="window.MashFilesUI.handleItemDragStart(event, this.dataset.path)"
                ondragend="window.MashFilesUI.handleItemDragEnd()"
                ${isDir ? `
                ondragover="window.MashFilesUI.handleFolderDragOver(event, this, this.dataset.path)"
                ondragleave="window.MashFilesUI.handleFolderDragLeave(event, this)"
                ondrop="window.MashFilesUI.handleFolderDrop(event, this, this.dataset.path)"
                ` : ''}
                onclick="if(window.MashFilesUI.wasJustLongPressed()) return; window.MashFilesUI.selectItem(event, this.dataset.path)"
                ondblclick="if(window.MashFilesUI.wasJustLongPressed()) return; window.MashFilesUI.handleDoubleClick(this.dataset.path)"
                oncontextmenu="window.MashFilesUI.showContextMenu(event, this.dataset.path)"
                ontouchstart="window.MashFilesUI.handleTouchStart(event, this.dataset.path)"
                ontouchmove="window.MashFilesUI.handleTouchMove(event)"
                ontouchend="window.MashFilesUI.handleTouchEnd()">
                ${(isFav || tagDotsHtml) ? `
                  <div class="absolute top-2 right-2 flex items-center gap-1 pointer-events-none">
                    ${tagDotsHtml}
                    ${isFav ? `<i data-lucide="star" class="w-3 h-3 text-amber-500 fill-amber-400"></i>` : ''}
                  </div>
                ` : ''}
                <div class="w-12 h-12 rounded-xl ${isDir ? 'bg-amber-100 text-amber-600' : 'bg-blue-50 text-blue-600'} flex items-center justify-center mb-2 group-hover:scale-105 transition shadow-sm">
                  <i data-lucide="${iconName}" class="w-6 h-6"></i>
                </div>
                <div class="w-full text-xs font-semibold text-gray-800 truncate" title="${escapeHTML(item.name)}">${escapeHTML(item.name)}</div>
                <div class="text-[10px] text-gray-400 mt-0.5 tabular-nums">
                  ${isDir ? `${Object.keys((item.node as any).children || {}).length} items` : formatBytes(filesystem.getFileSize(item.node as any))}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else {
      // List view
      contentHtml = `
        <div class="divide-y divide-gray-100 p-2 text-xs">
          <div class="grid grid-cols-12 px-3 py-1.5 text-gray-400 font-semibold uppercase text-[10px]">
            <span class="col-span-6">Name</span>
            <span class="col-span-3">Date Modified</span>
            <span class="col-span-3 text-right">Size</span>
          </div>
          ${entries.map(item => {
            if (item.isVirtualDrive) {
              const isSelected = filesystem.selectedPaths.has(DRIVE_VIRTUAL_PATH);
              const driveEmail = driveService.getConnectedEmail();
              const driveSub = driveService.hasAccess() && driveEmail ? driveEmail : 'Google Drive';
              return `
                <div class="mash-file-row grid grid-cols-12 px-3 py-2 rounded-lg items-center ${isSelected ? 'bg-blue-100/80 text-blue-900 font-medium' : 'hover:bg-sky-50/80 text-gray-700'} transition cursor-pointer select-none"
                  data-path="${DRIVE_VIRTUAL_PATH}"
                  data-type="dir"
                  data-is-dir="true"
                  onclick="window.MashFilesUI.selectItem(event, this.dataset.path)"
                  ondblclick="window.MashFilesUI.handleDoubleClick(this.dataset.path)"
                  oncontextmenu="window.MashFilesUI.showContextMenu(event, this.dataset.path)">
                  <div class="col-span-6 flex items-center space-x-2 truncate">
                    <i data-lucide="cloud" class="w-4 h-4 text-sky-600 shrink-0"></i>
                    <span class="truncate font-medium">Drive</span>
                  </div>
                  <div class="col-span-3 text-sky-600 text-[11px] truncate">${escapeHTML(driveSub)}</div>
                  <div class="col-span-3 text-right text-gray-400 text-[11px]">Cloud Folder</div>
                </div>
              `;
            }

            const isDir = item.node.type === 'dir';
            const assoc = isDir ? null : getFileAssociation(item.name);
            const iconName = isDir ? 'folder' : (assoc?.icon || 'file');
            const isSelected = filesystem.selectedPaths.has(item.fullPath);
            const modDate = new Date(item.node.modified).toLocaleDateString();
            const isFav = fileTagsService.isFavorite(item.fullPath);
            const tags = fileTagsService.getTags(item.fullPath);
            const tagDotsHtml = tags.map((c) => {
              const def = fileTagsService.getTagDef(c);
              return def ? `<span class="w-2 h-2 rounded-full ${def.dotClass} shrink-0" title="${escapeHTML(def.label)}"></span>` : '';
            }).join('');

            return `
              <div class="mash-file-row grid grid-cols-12 px-3 py-2 rounded-lg items-center ${isSelected ? 'bg-blue-100/80 text-blue-900 font-medium' : 'hover:bg-black/5 text-gray-700'} transition cursor-pointer select-none"
                data-path="${escapeHTML(item.fullPath)}"
                data-type="${item.node.type}"
                data-is-dir="${isDir ? 'true' : 'false'}"
                draggable="true"
                ondragstart="window.MashFilesUI.handleItemDragStart(event, this.dataset.path)"
                ondragend="window.MashFilesUI.handleItemDragEnd()"
                ${isDir ? `
                ondragover="window.MashFilesUI.handleFolderDragOver(event, this, this.dataset.path)"
                ondragleave="window.MashFilesUI.handleFolderDragLeave(event, this)"
                ondrop="window.MashFilesUI.handleFolderDrop(event, this, this.dataset.path)"
                ` : ''}
                onclick="if(window.MashFilesUI.wasJustLongPressed()) return; window.MashFilesUI.selectItem(event, this.dataset.path)"
                ondblclick="if(window.MashFilesUI.wasJustLongPressed()) return; window.MashFilesUI.handleDoubleClick(this.dataset.path)"
                oncontextmenu="window.MashFilesUI.showContextMenu(event, this.dataset.path)"
                ontouchstart="window.MashFilesUI.handleTouchStart(event, this.dataset.path)"
                ontouchmove="window.MashFilesUI.handleTouchMove(event)"
                ontouchend="window.MashFilesUI.handleTouchEnd()">
                <div class="col-span-6 flex items-center space-x-2 truncate">
                  <i data-lucide="${iconName}" class="w-4 h-4 ${isDir ? 'text-amber-500' : 'text-blue-500'} shrink-0"></i>
                  <span class="truncate">${escapeHTML(item.name)}</span>
                  ${isFav ? `<i data-lucide="star" class="w-3 h-3 text-amber-500 fill-amber-400 shrink-0"></i>` : ''}
                  ${tagDotsHtml ? `<span class="flex items-center gap-1 shrink-0">${tagDotsHtml}</span>` : ''}
                </div>
                <div class="col-span-3 text-gray-400 text-[11px] truncate">${modDate}</div>
                <div class="col-span-3 text-right text-gray-400 text-[11px] tabular-nums">
                  ${isDir ? `${Object.keys((item.node as any).children || {}).length} items` : formatBytes(filesystem.getFileSize(item.node as any))}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    const selectedDriveItem = isDriveMode && driveService.selectedId
      ? driveService.getItemById(driveService.selectedId)
      : undefined;
    const showLocalQuickBar = !isDriveMode && Array.from(filesystem.selectedPaths).some(
      (p) => p !== DRIVE_VIRTUAL_PATH && !filesystem.isProtectedPath(p)
    );
    const displayItemCount = driveViewData ? driveViewData.count : entries.length;
    const displayPath = driveViewData ? driveViewData.pathLabel : currentPath;

    return `
      <div class="flex flex-col h-full bg-slate-50/90 text-gray-800" id="mash-files-main">
        <!-- Top Toolbar -->
        <div class="p-2.5 bg-white/70 border-b border-gray-200/80 flex flex-wrap items-center justify-between gap-2 shadow-sm">
          <!-- Navigation buttons & breadcrumbs -->
          <div class="flex items-center space-x-1.5 flex-1 min-w-[220px]">
            <button onclick="window.MashFilesUI.goBack()" title="Back" class="p-1 rounded-md hover:bg-black/5 text-gray-600 transition cursor-pointer"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
            <button onclick="window.MashFilesUI.goForward()" title="Forward" class="p-1 rounded-md hover:bg-black/5 text-gray-600 transition cursor-pointer"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
            <button onclick="window.MashFilesUI.goUp()" title="Up one level" class="p-1 rounded-md hover:bg-black/5 text-gray-600 transition cursor-pointer"><i data-lucide="arrow-up" class="w-4 h-4"></i></button>
            <div class="flex items-center bg-gray-100/80 px-2.5 py-1 rounded-lg text-xs flex-1 border border-gray-200/60 overflow-x-auto whitespace-nowrap">
              ${breadcrumbHtml}
            </div>
          </div>

          <!-- Action buttons -->
          <div class="flex items-center space-x-1.5 text-xs">
            ${isDriveMode ? `
              ${driveService.hasAccess() && driveService.getConnectedEmail() ? `
                <span class="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200/80 text-sky-800 text-[11px] font-medium">
                  <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                  <span class="max-w-[160px] truncate">${escapeHTML(driveService.getConnectedEmail() || '')}</span>
                </span>
              ` : ''}
              <span class="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border ${
                driveService.syncStatus === 'syncing' ? 'bg-amber-50 border-amber-200 text-amber-800' :
                driveService.syncStatus === 'failed' ? 'bg-rose-50 border-rose-200 text-rose-800' :
                'bg-emerald-50 border-emerald-200 text-emerald-800'
              }" title="${escapeHTML(driveService.syncError || driveService.syncStatus)}">
                <i data-lucide="${driveService.syncStatus === 'syncing' ? 'loader-2' : driveService.syncStatus === 'failed' ? 'alert-circle' : 'check-circle-2'}" class="w-3.5 h-3.5 ${driveService.syncStatus === 'syncing' ? 'animate-spin' : ''}"></i>
                <span class="hidden sm:inline">${driveService.syncStatus === 'syncing' ? 'Syncing...' : driveService.syncStatus === 'failed' ? 'Sync Failed' : 'Synced'}</span>
              </span>
              <button onclick="window.MashFilesUI.openDriveTrash()" title="Drive Trash & Restoration"
                class="px-2.5 py-1 bg-white hover:bg-gray-100 text-gray-700 border border-gray-200 rounded-lg flex items-center space-x-1 transition cursor-pointer shadow-sm ${driveService.viewMode === 'trash' ? 'bg-blue-50 border-blue-300 text-blue-700 font-semibold' : ''}">
                <i data-lucide="trash-2" class="w-3.5 h-3.5 text-rose-500"></i>
                <span class="hidden sm:inline">Drive Trash</span>
              </button>
              <button onclick="window.MashFilesUI.refreshDrive()" title="Refresh Google Drive"
                class="px-2.5 py-1 bg-white hover:bg-gray-100 text-gray-700 border border-gray-200 rounded-lg flex items-center space-x-1 transition cursor-pointer shadow-sm">
                <i data-lucide="refresh-cw" class="w-3.5 h-3.5 text-sky-600 ${driveService.loading ? 'animate-spin' : ''}"></i>
                <span class="hidden sm:inline">Refresh</span>
              </button>
            ` : isTrash ? `
              <button onclick="window.MashFilesUI.emptyTrash()" class="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white rounded-lg flex items-center space-x-1 transition cursor-pointer shadow-sm">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                <span>Empty Trash</span>
              </button>
            ` : `
              <button onclick="window.MashFilesUI.newFolder()" class="px-2.5 py-1 bg-white hover:bg-gray-100 text-gray-700 border border-gray-200 rounded-lg flex items-center space-x-1 transition cursor-pointer shadow-sm">
                <i data-lucide="folder-plus" class="w-3.5 h-3.5 text-amber-500"></i>
                <span class="hidden sm:inline">New Folder</span>
              </button>
              <button onclick="window.MashFilesUI.newFile()" class="px-2.5 py-1 bg-white hover:bg-gray-100 text-gray-700 border border-gray-200 rounded-lg flex items-center space-x-1 transition cursor-pointer shadow-sm">
                <i data-lucide="file-plus" class="w-3.5 h-3.5 text-blue-500"></i>
                <span class="hidden sm:inline">New File</span>
              </button>
              <label class="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg flex items-center space-x-1 transition cursor-pointer shadow-sm">
                <i data-lucide="upload" class="w-3.5 h-3.5"></i>
                <span class="hidden sm:inline">Upload</span>
                <input type="file" multiple hidden onchange="window.MashFilesUI.handleUpload(this.files)">
              </label>
              <button onclick="window.MashFilesUI.syncCloudNow()"
                title="Cloud Storage Status (Click to Force Cloud Sync)"
                class="px-2 py-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs flex items-center space-x-1 transition cursor-pointer">
                <i data-lucide="cloud" class="w-3.5 h-3.5 text-emerald-600"></i>
                <span class="hidden sm:inline font-medium">Sync Cloud</span>
              </button>
            `}

            <!-- Search recursive toggle -->
            <button onclick="window.MashFilesUI.toggleSearch()" title="Search Files" class="p-1.5 rounded-lg border ${filesSearchOpen ? 'bg-blue-50 border-blue-300 text-blue-600' : 'bg-white hover:bg-gray-100 text-gray-600'} transition cursor-pointer">
              <i data-lucide="search" class="w-4 h-4"></i>
            </button>

            <!-- View toggle (grid / list) -->
            <button onclick="window.MashFilesUI.toggleViewMode()" title="Toggle View" class="p-1.5 rounded-lg border bg-white hover:bg-gray-100 text-gray-600 transition cursor-pointer">
              <i data-lucide="${filesystem.viewMode === 'grid' ? 'list' : 'layout-grid'}" class="w-4 h-4"></i>
            </button>
          </div>
        </div>

        <!-- Smart Folders Strip -->
        <div class="px-3 py-1.5 bg-white/80 border-b border-gray-200/70 flex flex-wrap items-center justify-between gap-2 text-[11px] select-none">
          <div class="flex items-center gap-1 overflow-x-auto">
            ${([
              { id: 'browse', label: 'Browse', icon: 'folder' },
              { id: 'drive', label: 'Drive', icon: 'cloud' },
              { id: 'recent', label: 'Recent', icon: 'clock' },
              { id: 'favorites', label: 'Favorites', icon: 'star' },
              { id: 'large', label: 'Large Files', icon: 'hard-drive' },
              { id: 'media', label: 'Media', icon: 'image' },
              { id: 'tagged', label: 'Tagged', icon: 'tag' }
            ] as Array<{ id: SmartFolderMode; label: string; icon: string }>).map((sf) => `
              <button type="button" onclick="window.MashFilesUI.setSmartFolder('${sf.id}')"
                class="px-2 py-1 rounded-md flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0 font-medium ${
                  activeSmartFolder === sf.id
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-gray-600 hover:bg-gray-100'
                }">
                <i data-lucide="${sf.icon}" class="w-3 h-3"></i>
                <span>${sf.label}</span>
              </button>
            `).join('')}
          </div>
          ${activeSmartFolder === 'tagged' ? `
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="window.MashFilesUI.setTagFilter(null)"
                class="px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer border ${activeTagColor === null ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'}">
                All
              </button>
              ${FILE_TAG_DEFS.map((t) => `
                <button type="button" onclick="window.MashFilesUI.setTagFilter('${t.id}')" title="${escapeHTML(t.label)}"
                  class="w-4 h-4 rounded-full ${t.dotClass} cursor-pointer transition ${activeTagColor === t.id ? 'ring-2 ring-offset-1 ring-gray-800 scale-110' : 'opacity-70 hover:opacity-100'}"></button>
              `).join('')}
            </div>
          ` : ''}
        </div>

        <!-- Quick Action Toolbar for Selected Local Files -->
        <div id="files-quick-action-bar" class="px-3 py-1.5 bg-blue-50/90 border-b border-blue-200/80 flex items-center justify-between text-xs transition-all ${showLocalQuickBar ? 'flex' : 'hidden'}">
          <div class="flex items-center space-x-2 text-blue-900 font-medium truncate">
            <i data-lucide="check-circle-2" class="w-3.5 h-3.5 text-blue-600 shrink-0"></i>
            <span id="files-selected-count-label">${filesystem.selectedPaths.size} item(s) selected</span>
          </div>
          <div class="flex items-center space-x-1.5">
            <button onclick="window.MashFilesUI.quickActionFavorite()" title="Toggle Favorite" class="px-2 py-1 bg-white hover:bg-amber-50 text-amber-700 rounded-lg border border-amber-200 flex items-center space-x-1 transition cursor-pointer shadow-xs">
              <i data-lucide="star" class="w-3.5 h-3.5 text-amber-500"></i>
              <span class="hidden sm:inline">Favorite</span>
            </button>
            <button onclick="window.MashFilesUI.quickActionPreview()" title="Preview / Open" class="px-2.5 py-1 bg-white hover:bg-blue-100 text-blue-700 rounded-lg border border-blue-300 flex items-center space-x-1 transition cursor-pointer shadow-xs font-medium">
              <i data-lucide="eye" class="w-3.5 h-3.5 text-blue-600"></i>
              <span>Preview</span>
            </button>
            <button onclick="window.MashFilesUI.quickActionDuplicate()" title="Duplicate" class="px-2.5 py-1 bg-white hover:bg-gray-100 text-gray-700 rounded-lg border border-gray-300 flex items-center space-x-1 transition cursor-pointer shadow-xs">
              <i data-lucide="copy-plus" class="w-3.5 h-3.5 text-amber-600"></i>
              <span class="hidden sm:inline">Duplicate</span>
            </button>
            <button onclick="window.MashFilesUI.openLocalToDrivePicker('copy')" title="Copy or Move to Google Drive" class="px-2.5 py-1 bg-white hover:bg-sky-50 text-sky-700 rounded-lg border border-sky-200 flex items-center space-x-1 transition cursor-pointer shadow-xs">
              <i data-lucide="cloud-upload" class="w-3.5 h-3.5 text-sky-600"></i>
              <span class="hidden sm:inline">To Drive</span>
            </button>
            <button onclick="window.MashFilesUI.quickActionShare()" title="Share / Copy Link" class="px-2.5 py-1 bg-white hover:bg-gray-100 text-gray-700 rounded-lg border border-gray-300 flex items-center space-x-1 transition cursor-pointer shadow-xs">
              <i data-lucide="share-2" class="w-3.5 h-3.5 text-emerald-600"></i>
              <span class="hidden sm:inline">Share</span>
            </button>
            <button onclick="window.MashFilesUI.quickActionHistory()" title="Version History" class="px-2.5 py-1 bg-white hover:bg-gray-100 text-gray-700 rounded-lg border border-gray-300 flex items-center space-x-1 transition cursor-pointer shadow-xs">
              <i data-lucide="history" class="w-3.5 h-3.5 text-sky-600"></i>
              <span class="hidden sm:inline">History</span>
            </button>
            <button onclick="window.MashFilesUI.deleteSelected()" title="Delete" class="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg border border-rose-300 flex items-center space-x-1 transition cursor-pointer shadow-xs">
              <i data-lucide="trash-2" class="w-3.5 h-3.5 text-rose-600"></i>
              <span>Delete</span>
            </button>
          </div>
        </div>

        <!-- Quick Action Toolbar for Selected Drive Item -->
        ${selectedDriveItem ? `
          <div id="files-drive-quick-bar" class="px-3 py-1.5 bg-sky-50/90 border-b border-sky-200/80 flex items-center justify-between text-xs gap-2">
            <div class="flex items-center space-x-2 text-sky-900 font-medium truncate min-w-0">
              <i data-lucide="${getDriveItemIcon(selectedDriveItem)}" class="w-3.5 h-3.5 text-sky-600 shrink-0"></i>
              <span class="truncate">${escapeHTML(selectedDriveItem.name)}</span>
            </div>
            <div class="flex items-center space-x-1.5 shrink-0">
              <button data-drive-id="${escapeHTML(selectedDriveItem.id)}" onclick="window.MashFilesUI.handleDriveDoubleClick(this.dataset.driveId)"
                class="px-2.5 py-1 bg-white hover:bg-sky-100 text-sky-700 rounded-lg border border-sky-300 flex items-center space-x-1 transition cursor-pointer shadow-xs font-medium">
                <i data-lucide="${selectedDriveItem.isFolder ? 'folder-open' : 'eye'}" class="w-3.5 h-3.5 text-sky-600"></i>
                <span>${selectedDriveItem.isFolder ? 'Open Folder' : 'Open'}</span>
              </button>
              ${!selectedDriveItem.isFolder ? `
                <button data-drive-id="${escapeHTML(selectedDriveItem.id)}" onclick="window.MashFilesUI.downloadDriveItem(this.dataset.driveId)"
                  class="px-2.5 py-1 bg-white hover:bg-gray-100 text-gray-700 rounded-lg border border-gray-300 flex items-center space-x-1 transition cursor-pointer shadow-xs">
                  <i data-lucide="download" class="w-3.5 h-3.5 text-blue-600"></i>
                  <span class="hidden sm:inline">Download</span>
                </button>
              ` : ''}
              <button data-drive-id="${escapeHTML(selectedDriveItem.id)}" onclick="window.MashFilesUI.openDriveToLocalPicker(this.dataset.driveId, 'copy')"
                class="px-2.5 py-1 bg-white hover:bg-emerald-50 text-emerald-700 rounded-lg border border-emerald-200 flex items-center space-x-1 transition cursor-pointer shadow-xs">
                <i data-lucide="folder-down" class="w-3.5 h-3.5 text-emerald-600"></i>
                <span class="hidden sm:inline">Copy to MashOS</span>
              </button>
              <button data-drive-id="${escapeHTML(selectedDriveItem.id)}" onclick="window.MashFilesUI.openDriveToLocalPicker(this.dataset.driveId, 'move')"
                class="px-2.5 py-1 bg-white hover:bg-amber-50 text-amber-700 rounded-lg border border-amber-200 flex items-center space-x-1 transition cursor-pointer shadow-xs">
                <i data-lucide="folder-output" class="w-3.5 h-3.5 text-amber-600"></i>
                <span class="hidden sm:inline">Move to MashOS</span>
              </button>
              <button data-drive-id="${escapeHTML(selectedDriveItem.id)}" onclick="window.MashFilesUI.showDriveProperties(this.dataset.driveId)"
                class="px-2.5 py-1 bg-white hover:bg-gray-100 text-gray-700 rounded-lg border border-gray-300 flex items-center space-x-1 transition cursor-pointer shadow-xs">
                <i data-lucide="info" class="w-3.5 h-3.5 text-gray-600"></i>
                <span class="hidden sm:inline">Details</span>
              </button>
            </div>
          </div>
        ` : ''}

        <!-- Search Bar (Collapsible) -->
        <div id="files-search-bar" class="${filesSearchOpen ? '' : 'hidden '}px-3 py-2 bg-blue-50/80 border-b border-blue-200/60 flex items-center space-x-2">
          <i data-lucide="search" class="w-4 h-4 text-blue-500"></i>
          <input type="text" id="files-search-input"
            value="${isDriveMode ? escapeHTML(driveService.searchQuery) : ''}"
            onkeyup="window.MashFilesUI.handleSearch(this.value)"
            placeholder="${isDriveMode ? 'Search Google Drive...' : 'Search all files recursively...'}"
            class="flex-1 bg-transparent text-xs text-gray-800 outline-none">
          <button onclick="window.MashFilesUI.toggleSearch()" class="text-xs text-gray-500 hover:text-gray-800 cursor-pointer">Close</button>
        </div>

        <!-- Live Drive <-> MashOS Transfer Progress Banner -->
        ${driveService.transferState?.active ? (() => {
          const ts = driveService.transferState;
          const pct = Math.min(100, Math.round((ts.completed / Math.max(1, ts.total)) * 100));
          return `
        <div id="files-transfer-progress-banner" class="px-3 py-2 bg-sky-50 border-b border-sky-200 text-xs text-sky-900 space-y-1">
          <div class="flex items-center justify-between gap-2">
            <span class="flex items-center gap-1.5 font-medium truncate">
              <i data-lucide="refresh-cw" class="w-3.5 h-3.5 text-sky-600 animate-spin shrink-0"></i>
              <span class="truncate">${escapeHTML(ts.label)}</span>
            </span>
            <span class="font-mono text-[11px] tabular-nums text-sky-700 shrink-0">${ts.completed}/${ts.total} (${pct}%)</span>
          </div>
          <div class="h-1.5 bg-sky-100 rounded-full overflow-hidden">
            <div class="h-full bg-sky-500 rounded-full transition-all" style="width:${pct}%"></div>
          </div>
        </div>`;
        })() : ''}

        <!-- Storage Warning Banner (>= 4.5 GB or >= 5 GB) -->
        ${(() => {
          const b = filesystem.getStorageBreakdown();
          if (!b.isWarning && !b.isFull) return '';
          const bannerTone = b.isFull
            ? 'bg-rose-50 border-rose-200 text-rose-900'
            : 'bg-amber-50 border-amber-200 text-amber-900';
          const iconTone = b.isFull ? 'text-rose-600' : 'text-amber-600';
          const btnBorder = b.isFull
            ? 'border-rose-300 text-rose-800 hover:bg-rose-100'
            : 'border-amber-300 text-amber-800 hover:bg-amber-100';
          const title = b.isFull
            ? `Storage limit reached (${escapeHTML(b.maxFormatted)})`
            : `Approaching ${escapeHTML(b.maxFormatted)} storage limit`;
          const desc = b.isFull
            ? `Using ${escapeHTML(b.sizeFormatted)} of ${escapeHTML(b.maxFormatted)}. Delete files or empty Trash to save new items.`
            : `Using ${escapeHTML(b.sizeFormatted)} of ${escapeHTML(b.maxFormatted)} (${escapeHTML(b.remainingFormatted)} free).`;
          return `
        <div id="files-storage-warning-banner" class="px-3 py-2 border-b ${bannerTone} flex items-center justify-between gap-2 text-xs">
          <div class="flex items-center gap-2 min-w-0">
            <i data-lucide="alert-triangle" class="w-4 h-4 shrink-0 ${iconTone}"></i>
            <div class="min-w-0 leading-snug">
              <span class="font-semibold">${title}</span>
              <span class="hidden sm:inline opacity-90"> — ${desc}</span>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            ${b.trash.bytes > 0 ? `<button onclick="window.MashFilesUI.emptyTrash()" class="px-2 py-1 bg-white border ${btnBorder} rounded-lg font-medium text-[11px] transition cursor-pointer whitespace-nowrap">Empty Trash (${escapeHTML(b.trash.sizeFormatted)})</button>` : ''}
            <button onclick="window.MashCore.apps.open('settings'); setTimeout(() => window.MashSettingsAppCtrl?.switchTab('cloud'), 60);" class="px-2 py-1 bg-white border ${btnBorder} rounded-lg font-medium text-[11px] transition cursor-pointer whitespace-nowrap">Clean Up Storage</button>
          </div>
        </div>`;
        })()}

        <!-- Files list container -->
        <div class="flex-1 overflow-y-auto" id="files-content-area"
          onclick="window.MashFilesUI.handleBackgroundClick(event)"
          oncontextmenu="window.MashFilesUI.showBackgroundContextMenu(event)"
          ondragover="window.MashFilesUI.handleBackgroundDragOver(event, this)"
          ondragleave="this.classList.remove('bg-blue-50/50');"
          ondrop="window.MashFilesUI.handleDrop(event, this)">
          ${contentHtml}
        </div>

        <!-- Bottom Status Bar -->
        ${(() => {
          const m = filesystem.getTotalStorageMetrics();
          const barColor = m.isFull ? 'bg-rose-500' : m.isWarning ? 'bg-amber-500' : m.percentUsed >= 75 ? 'bg-amber-400' : 'bg-blue-500';
          const textColor = m.isFull ? 'text-rose-600 font-semibold' : m.isWarning ? 'text-amber-700 font-semibold' : '';
          const selectedCount = isDriveMode ? (driveService.selectedId ? 1 : 0) : filesystem.selectedPaths.size;
          return `
        <div class="px-3 py-1.5 bg-white/80 border-t border-gray-200/80 text-[11px] text-gray-500 flex justify-between items-center gap-3">
          <span class="whitespace-nowrap">${displayItemCount} items ${selectedCount > 0 ? `(${selectedCount} selected)` : ''}</span>
          <div class="flex items-center gap-2 min-w-0">
            ${isDriveMode ? `
              <span class="inline-flex items-center gap-1 text-sky-700 font-medium whitespace-nowrap">
                <i data-lucide="cloud" class="w-3 h-3"></i>
                <span>Google Drive</span>
              </span>
            ` : `
              <button type="button" onclick="window.MashCore.apps.open('settings'); setTimeout(() => window.MashSettingsAppCtrl?.switchTab('cloud'), 60);" class="flex items-center gap-2 hover:text-gray-800 transition cursor-pointer" title="${escapeHTML(m.sizeFormatted)} of ${escapeHTML(m.maxFormatted)} used (${escapeHTML(m.filesFormatted)} files · ${escapeHTML(m.appsFormatted)} apps) · Click to manage storage">
                <div class="w-20 h-1.5 bg-gray-200 rounded-full overflow-hidden shrink-0">
                  <div class="h-full ${barColor} rounded-full transition-all" style="width: ${Math.max(m.totalSizeBytes > 0 ? 1 : 0, Math.min(100, m.percentUsed)).toFixed(1)}%"></div>
                </div>
                <span class="tabular-nums whitespace-nowrap ${textColor}">${escapeHTML(m.sizeFormatted)} / ${escapeHTML(m.maxFormatted)}</span>
              </button>
            `}
            <span class="hidden sm:inline text-gray-300" aria-hidden="true">·</span>
            <span class="hidden sm:inline truncate">/${escapeHTML(displayPath)}</span>
          </div>
        </div>`;
        })()}

        <!-- Hidden upload input triggered from folder context menu -->
        <input type="file" multiple id="files-context-upload-input" class="hidden" onchange="window.MashFilesUI.handleUpload(this.files); this.value='';">

        <!-- Custom Context Menu Container -->
        <div id="files-context-menu" class="hidden fixed z-[999] bg-white text-gray-800 rounded-xl shadow-2xl border border-gray-200/80 py-1.5 w-52 text-xs select-none"></div>

        <!-- Properties Modal Container -->
        <div id="files-properties-modal" class="hidden fixed inset-0 z-[1000] bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"></div>

        <!-- Copy / Move Transfer Destination Picker Modal -->
        <div id="files-transfer-modal" class="hidden fixed inset-0 z-[1010] bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"></div>
      </div>
    `;
  },
  onMount(winEl) {
    // Bind keyboard shortcuts inside window
    winEl.addEventListener('keydown', (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        const first = Array.from(filesystem.selectedPaths)[0];
        if (first) filesystem.copy(first);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') {
        const first = Array.from(filesystem.selectedPaths)[0];
        if (first) filesystem.cut(first);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        filesystem.paste(filesystem.currentPath);
        (window as any).MashFilesUI?.refresh();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        window.MashFilesUI?.selectAll();
      } else if (e.key === 'Delete') {
        window.MashFilesUI?.deleteSelected();
      } else if (e.key === 'F2') {
        const first = Array.from(filesystem.selectedPaths)[0];
        if (first) window.MashFilesUI?.promptRename(first);
      }
    });

    // Initialize file tags, Drive listener & outside click listener
    fileTagsService.init();
    driveService.init();
    if (!fileTagsListenerBound) {
      fileTagsListenerBound = true;
      window.addEventListener(FILE_TAGS_CHANGED_EVENT, () => {
        if (document.getElementById('win-body-files')) {
          (window as any).MashFilesUI?.refresh();
        }
      });
    }
    if (!driveListenerBound) {
      driveListenerBound = true;
      let wasTransferActive = false;
      window.addEventListener(DRIVE_CHANGED_EVENT, () => {
        const isTransferActive = Boolean(driveService.transferState?.active);
        const shouldRefresh = activeSmartFolder === 'drive' || filesystem.currentPath === 'Home' || isTransferActive || wasTransferActive;
        wasTransferActive = isTransferActive;
        if (document.getElementById('win-body-files') && shouldRefresh) {
          (window as any).MashFilesUI?.refresh();
        }
      });
    }

    // Close context menu on outside click (bind once)
    if (!filesOutsideClickBound) {
      filesOutsideClickBound = true;
      document.addEventListener('click', () => {
        const menu = document.getElementById('files-context-menu');
        if (menu) menu.classList.add('hidden');
      });
    }
  }
};

// Global UI helper for Files operations
(window as any).MashFilesUI = {
  refresh() {
    const body = document.getElementById('win-body-files');
    if (body) {
      const activeSearch = document.activeElement as HTMLInputElement | null;
      const preserveSearchFocus = activeSearch?.id === 'files-search-input';
      const selStart = preserveSearchFocus ? activeSearch.selectionStart : null;
      const selEnd = preserveSearchFocus ? activeSearch.selectionEnd : null;

      body.innerHTML = filesApp.render();
      refreshIcons(body);

      if (preserveSearchFocus) {
        const nextInput = document.getElementById('files-search-input') as HTMLInputElement | null;
        if (nextInput) {
          nextInput.focus();
          if (selStart !== null && selEnd !== null) {
            try {
              nextInput.setSelectionRange(selStart, selEnd);
            } catch {
              // ignore
            }
          }
        }
      }
    }
    // Also re-render desktop shortcuts in case Desktop items changed
    (window as any).MashUI?.renderDesktopShortcuts();
  },

  navigateTo(path: string) {
    activeSmartFolder = 'browse';
    driveService.selectedId = null;
    filesystem.currentPath = path;
    filesystem.selectedPaths.clear();
    if (filesystem.history[filesystem.historyIndex] !== path) {
      filesystem.history = filesystem.history.slice(0, filesystem.historyIndex + 1);
      filesystem.history.push(path);
      filesystem.historyIndex++;
    }
    pushNavEntry({ kind: 'local', path });
    this.refresh();
  },

  openDriveRoot() {
    activeSmartFolder = 'drive';
    filesystem.selectedPaths.clear();
    driveService.selectedId = null;
    driveService.breadcrumbs = [{ id: 'root', name: 'Drive' }];
    driveService.searchQuery = '';
    pushNavEntry({ kind: 'drive', stack: [{ id: 'root', name: 'Drive' }] });
    this.refresh();
    if (driveService.hasAccess() || driveService.isRestoring()) {
      void driveService.openRoot(false);
    }
  },

  async connectDrive() {
    await driveService.connectGoogleDrive();
    this.refresh();
  },

  refreshDrive() {
    void driveService.refreshCurrent();
  },

  async openDriveTrash() {
    activeSmartFolder = 'drive';
    await driveService.openTrash();
    this.refresh();
  },

  exitDriveTrash() {
    driveService.exitTrash();
    this.refresh();
  },

  async trashDriveItem(id: string) {
    const item = driveService.getItemById(id);
    if (!item) return;
    await driveService.moveToTrash(item);
    this.refresh();
  },

  async restoreDriveItem(id: string) {
    const item = driveService.trashItems.find(i => i.id === id);
    if (!item) return;
    await driveService.restoreFromTrash(item);
    this.refresh();
  },

  async deleteDriveItemForever(id: string) {
    const item = driveService.trashItems.find(i => i.id === id);
    if (!item) return;
    await driveService.permanentlyDeleteFromTrash(item);
    this.refresh();
  },



  loadMoreDrive() {
    void driveService.loadMore();
  },

  clearDriveSearch() {
    driveService.searchQuery = '';
    const input = document.getElementById('files-search-input') as HTMLInputElement | null;
    if (input) input.value = '';
    void driveService.loadFolder(driveService.currentFolderId || 'root');
  },

  jumpToDriveBreadcrumb(index: number) {
    const target = driveService.breadcrumbs.slice(0, index + 1);
    pushNavEntry({ kind: 'drive', stack: target });
    void driveService.jumpToBreadcrumb(index);
  },

  selectDriveItem(id: string) {
    driveService.selectedId = driveService.selectedId === id ? id : id;
    this.refresh();
  },

  async handleDriveDoubleClick(id: string) {
    const item = driveService.getItemById(id);
    if (!item) return;
    if (item.isFolder) {
      const targetId =
        item.mimeType === 'application/vnd.google-apps.shortcut' && item.shortcutDetails?.targetId
          ? item.shortcutDetails.targetId
          : item.id;
      const nextStack = [...driveService.breadcrumbs, { id: targetId, name: item.name || 'Folder' }];
      pushNavEntry({ kind: 'drive', stack: nextStack });
    }
    await driveService.openItem(item);
  },

  downloadDriveItem(id: string) {
    const item = driveService.getItemById(id);
    if (item) void driveService.downloadItem(item);
  },

  saveDriveItemToMashOS(id: string) {
    const item = driveService.getItemById(id);
    if (item) void driveService.saveCopyToMashOS(item);
  },

  setSmartFolder(mode: SmartFolderMode) {
    if (mode === 'drive') {
      this.openDriveRoot();
      return;
    }
    activeSmartFolder = mode;
    driveService.selectedId = null;
    if (mode !== 'tagged') activeTagColor = null;
    filesystem.selectedPaths.clear();
    this.refresh();
  },

  setTagFilter(color: FileTagColor | null) {
    activeSmartFolder = 'tagged';
    activeTagColor = color;
    filesystem.selectedPaths.clear();
    this.refresh();
  },

  toggleFavorite(path: string) {
    fileTagsService.toggleFavorite(path);
    this.refresh();
  },

  toggleTag(path: string, color: FileTagColor) {
    fileTagsService.toggleTag(path, color);
    this.refresh();
  },

  quickActionFavorite() {
    const first = Array.from(filesystem.selectedPaths)[0];
    if (first) {
      fileTagsService.toggleFavorite(first);
      this.refresh();
    }
  },

  goBack() {
    if (navIndex > 0) {
      navIndex--;
      const entry = navHistory[navIndex];
      if (entry.kind === 'drive') {
        activeSmartFolder = 'drive';
        filesystem.selectedPaths.clear();
        void driveService.setStack(entry.stack);
      } else {
        activeSmartFolder = 'browse';
        driveService.selectedId = null;
        filesystem.currentPath = entry.path;
        filesystem.selectedPaths.clear();
      }
      this.refresh();
    }
  },

  goForward() {
    if (navIndex < navHistory.length - 1) {
      navIndex++;
      const entry = navHistory[navIndex];
      if (entry.kind === 'drive') {
        activeSmartFolder = 'drive';
        filesystem.selectedPaths.clear();
        void driveService.setStack(entry.stack);
      } else {
        activeSmartFolder = 'browse';
        driveService.selectedId = null;
        filesystem.currentPath = entry.path;
        filesystem.selectedPaths.clear();
      }
      this.refresh();
    }
  },

  goUp() {
    if (activeSmartFolder === 'drive') {
      if (driveService.breadcrumbs.length > 1) {
        this.jumpToDriveBreadcrumb(driveService.breadcrumbs.length - 2);
      } else {
        this.navigateTo('Home');
      }
      return;
    }
    const parts = filesystem.currentPath.split('/').filter(Boolean);
    if (parts.length > 1) {
      parts.pop();
      this.navigateTo(parts.join('/'));
    }
  },

  handleDoubleClick(path: string) {
    if (path === DRIVE_VIRTUAL_PATH) {
      this.openDriveRoot();
      return;
    }
    const node = filesystem.getNode(path);
    if (!node) return;
    if (node.type === 'dir') {
      this.navigateTo(path);
    } else {
      openFileInApp(path);
    }
  },

  selectItem(e: MouseEvent, path: string) {
    if (path === DRIVE_VIRTUAL_PATH) {
      filesystem.selectedPaths.clear();
      filesystem.selectedPaths.add(DRIVE_VIRTUAL_PATH);
      this.refresh();
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      if (filesystem.selectedPaths.has(path)) filesystem.selectedPaths.delete(path);
      else filesystem.selectedPaths.add(path);
    } else {
      filesystem.selectedPaths.clear();
      filesystem.selectedPaths.add(path);
    }
    this.refresh();
  },

  selectAll() {
    const current = filesystem.getNode(filesystem.currentPath);
    if (current && current.type === 'dir') {
      filesystem.selectedPaths.clear();
      for (const name of Object.keys(current.children)) {
        filesystem.selectedPaths.add(`${filesystem.currentPath}/${name}`);
      }
      this.refresh();
    }
  },

  async newFolder() {
    const name = await osPrompt({
      title: 'New Folder',
      message: 'Enter folder name:',
      defaultValue: 'New Folder',
      confirmText: 'Create'
    });
    if (name && name.trim()) {
      if (activeSmartFolder === 'drive') {
        await driveService.createFolder(name.trim());
        this.refresh();
      } else {
        filesystem.createFolder(`${filesystem.currentPath}/${name.trim()}`);
        this.refresh();
      }
    }
  },

  async newFile() {
    const name = await osPrompt({
      title: 'New File',
      message: 'Enter file name:',
      defaultValue: 'New Document.txt',
      confirmText: 'Create'
    });
    if (name && name.trim()) {
      if (activeSmartFolder === 'drive') {
        const dummyFile = new File([""], name.trim(), { type: "text/plain" });
        await driveService.uploadFile(dummyFile);
        this.refresh();
      } else {
        filesystem.createFile(`${filesystem.currentPath}/${name.trim()}`, "");
        this.refresh();
      }
    }
  },

  draggingPaths: [] as string[],

  isInternalDrag(e: DragEvent): boolean {
    if (this.draggingPaths.length > 0) return true;
    const types = e.dataTransfer?.types ? Array.from(e.dataTransfer.types) : [];
    return types.includes('application/x-mashos-paths');
  },

  getDraggedPaths(e: DragEvent): string[] {
    if (this.draggingPaths.length > 0) return [...this.draggingPaths];
    try {
      const raw = e.dataTransfer?.getData('application/x-mashos-paths');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((p) => typeof p === 'string');
      }
    } catch { /* ignore */ }
    return [];
  },

  canDropIntoFolder(dragPaths: string[], targetFolderPath: string): boolean {
    const target = targetFolderPath.replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
    if (!target) return false;
    return dragPaths.some((srcRaw) => {
      const src = srcRaw.replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
      if (!src || src === 'Home' || src === 'Home/Trash') return false;
      if (target === src || target.startsWith(`${src}/`)) return false;
      const lastSlash = src.lastIndexOf('/');
      const parent = lastSlash > 0 ? src.slice(0, lastSlash) : '';
      return parent !== target;
    });
  },

  handleItemDragStart(e: DragEvent, path: string) {
    const paths = filesystem.selectedPaths.has(path) && filesystem.selectedPaths.size > 0
      ? Array.from(filesystem.selectedPaths)
      : [path];
    this.draggingPaths = paths;
    (window as any).__mashosDraggedFilePath = path;
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'copyMove';
      e.dataTransfer.setData('application/x-mashos-paths', JSON.stringify(paths));
      e.dataTransfer.setData('application/x-mashos-path', path);
      e.dataTransfer.setData('text/plain', path);
    }
  },

  handleItemDragEnd() {
    this.draggingPaths = [];
    (window as any).__mashosDraggedFilePath = null;
    document.querySelectorAll('.mash-drop-target-active').forEach((el) => {
      el.classList.remove('mash-drop-target-active', 'ring-2', 'ring-blue-500', 'bg-blue-50/90', 'border-blue-400');
    });
  },

  handleFolderDragOver(e: DragEvent, el: HTMLElement, targetFolderPath: string) {
    e.preventDefault();
    e.stopPropagation();

    const dragPaths = this.getDraggedPaths(e);
    if (this.isInternalDrag(e)) {
      if (!this.canDropIntoFolder(dragPaths, targetFolderPath)) {
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
        return;
      }
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    } else if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }

    el.classList.add('mash-drop-target-active', 'ring-2', 'ring-blue-500', 'bg-blue-50/90', 'border-blue-400');
  },

  handleFolderDragLeave(e: DragEvent, el: HTMLElement) {
    const related = e.relatedTarget as Node | null;
    if (related && el.contains(related)) return;
    el.classList.remove('mash-drop-target-active', 'ring-2', 'ring-blue-500', 'bg-blue-50/90', 'border-blue-400');
  },

  async handleFolderDrop(e: DragEvent, el: HTMLElement, targetFolderPath: string) {
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove('mash-drop-target-active', 'ring-2', 'ring-blue-500', 'bg-blue-50/90', 'border-blue-400');

    const dragPaths = this.getDraggedPaths(e);
    this.draggingPaths = [];

    if (dragPaths.length > 0) {
      let movedCount = 0;
      for (const srcPath of dragPaths) {
        if (filesystem.move(srcPath, targetFolderPath)) {
          movedCount++;
        }
      }
      if (movedCount > 0) {
        this.refresh();
      }
      return;
    }

    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const count = await filesystem.importFiles(e.dataTransfer.files, targetFolderPath);
      if (count > 0) {
        this.refresh();
      }
    }
  },

  handleBackgroundDragOver(e: DragEvent, el: HTMLElement) {
    e.preventDefault();
    if (!this.isInternalDrag(e)) {
      el.classList.add('bg-blue-50/50');
    }
  },

  handleBackgroundClick(e: MouseEvent) {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('.mash-file-card, .mash-file-row, button, label, input, a')) return;
    if (activeSmartFolder === 'drive') {
      if (driveService.selectedId) {
        driveService.selectedId = null;
        this.refresh();
      }
      return;
    }
    if (filesystem.selectedPaths.size > 0) {
      filesystem.selectedPaths.clear();
      this.refresh();
    }
  },

  async handleUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    if (activeSmartFolder === 'drive') {
      for (let i = 0; i < files.length; i++) {
        await driveService.uploadFile(files[i]);
      }
      this.refresh();
      return;
    }
    await filesystem.importFiles(files, filesystem.currentPath);
    this.refresh();
  },

  handleDrop(e: DragEvent, el?: HTMLElement) {
    e.preventDefault();
    if (el) el.classList.remove('bg-blue-50/50');
    const wasInternal = this.isInternalDrag(e);
    this.draggingPaths = [];
    if (wasInternal) return;
    if (activeSmartFolder === 'drive') return;
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      this.handleUpload(e.dataTransfer.files);
    }
  },

  triggerUpload() {
    const input = document.getElementById('files-context-upload-input') as HTMLInputElement | null;
    if (input) input.click();
  },

  pasteHere() {
    if (filesystem.paste(filesystem.currentPath)) {
      this.refresh();
    }
  },

  setSortMode(mode: 'name' | 'date' | 'size') {
    if (filesystem.sortBy === mode) {
      filesystem.sortOrder = filesystem.sortOrder === 'asc' ? 'desc' : 'asc';
    } else {
      filesystem.sortBy = mode;
      filesystem.sortOrder = 'asc';
    }
    this.refresh();
  },

  toggleViewMode() {
    filesystem.viewMode = filesystem.viewMode === 'grid' ? 'list' : 'grid';
    this.refresh();
  },

  toggleSearch() {
    filesSearchOpen = !filesSearchOpen;
    if (!filesSearchOpen && activeSmartFolder === 'drive' && driveService.searchQuery.trim()) {
      driveService.searchQuery = '';
      void driveService.loadFolder(driveService.currentFolderId || 'root');
    }
    this.refresh();
    if (filesSearchOpen) {
      const input = document.getElementById('files-search-input') as HTMLInputElement | null;
      if (input) input.focus();
    }
  },

  handleSearch(query: string) {
    if (activeSmartFolder === 'drive') {
      if (driveSearchTimer) clearTimeout(driveSearchTimer);
      driveSearchTimer = setTimeout(() => {
        void driveService.search(query);
      }, 240);
      return;
    }

    if (!query.trim()) {
      this.refresh();
      return;
    }
    const results = filesystem.searchRecursive(query, filesystem.currentPath);
    const contentArea = document.getElementById('files-content-area');
    if (!contentArea) return;

    if (results.length === 0) {
      contentArea.innerHTML = `<div class="p-8 text-center text-xs text-gray-400">No matching files found.</div>`;
      return;
    }

    contentArea.innerHTML = `
      <div class="p-3">
        <div class="text-xs font-semibold text-gray-500 mb-2">Search results for "${escapeHTML(query)}":</div>
        <div class="space-y-1">
          ${results.map(r => `
            <div class="p-2.5 bg-white rounded-lg border border-gray-200/70 hover:bg-blue-50 transition cursor-pointer flex items-center justify-between text-xs"
              data-path="${escapeHTML(r.path)}"
              ondblclick="window.MashFilesUI.handleDoubleClick(this.dataset.path)">
              <div class="flex items-center space-x-2 truncate">
                <i data-lucide="${r.node.type === 'dir' ? 'folder' : 'file'}" class="w-4 h-4 text-blue-500 shrink-0"></i>
                <span class="font-medium text-gray-800">${escapeHTML(r.node.name)}</span>
                <span class="text-[10px] text-gray-400 truncate">(${escapeHTML(r.path)})</span>
              </div>
              <button data-path="${escapeHTML(r.path)}" onclick="window.MashFilesUI.handleDoubleClick(this.dataset.path)" class="text-xs text-blue-600 hover:underline">Open</button>
            </div>
          `).join('')}
        </div>
      </div>
    `;
    refreshIcons(contentArea);
  },

  showDriveContextMenu(e: MouseEvent, id: string) {
    e.preventDefault();
    e.stopPropagation();

    driveService.selectedId = id;
    const item = driveService.getItemById(id);
    const menu = document.getElementById('files-context-menu');
    if (!item || !menu) return;

    const safeId = escapeHTML(id);
    menu.innerHTML = `
      <button data-drive-id="${safeId}" onclick="window.MashFilesUI.handleDriveDoubleClick(this.dataset.driveId); document.getElementById('files-context-menu')?.classList.add('hidden');"
        class="w-full text-left px-3 py-1.5 hover:bg-blue-50 hover:text-blue-600 transition flex items-center space-x-2 font-medium cursor-pointer">
        <i data-lucide="${item.isFolder ? 'folder-open' : 'eye'}" class="w-3.5 h-3.5"></i>
        <span>${item.isFolder ? 'Open Folder' : 'Open'}</span>
      </button>
      ${!item.isFolder ? `
        <button data-drive-id="${safeId}" onclick="window.MashFilesUI.downloadDriveItem(this.dataset.driveId); document.getElementById('files-context-menu')?.classList.add('hidden');"
          class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="download" class="w-3.5 h-3.5 text-blue-600"></i>
          <span>Download</span>
        </button>
      ` : ''}
      <button data-drive-id="${safeId}" onclick="window.MashFilesUI.openDriveToLocalPicker(this.dataset.driveId, 'copy'); document.getElementById('files-context-menu')?.classList.add('hidden');"
        class="w-full text-left px-3 py-1.5 hover:bg-emerald-50 hover:text-emerald-700 transition flex items-center space-x-2 cursor-pointer">
        <i data-lucide="folder-down" class="w-3.5 h-3.5 text-emerald-600"></i>
        <span>Copy to MashOS...</span>
      </button>
      <button data-drive-id="${safeId}" onclick="window.MashFilesUI.openDriveToLocalPicker(this.dataset.driveId, 'move'); document.getElementById('files-context-menu')?.classList.add('hidden');"
        class="w-full text-left px-3 py-1.5 hover:bg-amber-50 hover:text-amber-700 transition flex items-center space-x-2 cursor-pointer">
        <i data-lucide="folder-output" class="w-3.5 h-3.5 text-amber-600"></i>
        <span>Move to MashOS...</span>
      </button>
      <div class="border-t border-gray-100 my-1"></div>
      <button onclick="window.MashFilesUI.refreshDrive(); document.getElementById('files-context-menu')?.classList.add('hidden');"
        class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
        <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>
        <span>Refresh Drive</span>
      </button>
      <button data-drive-id="${safeId}" onclick="window.MashFilesUI.showDriveProperties(this.dataset.driveId); document.getElementById('files-context-menu')?.classList.add('hidden');"
        class="w-full text-left px-3 py-1.5 hover:bg-gray-100 transition flex items-center space-x-2 cursor-pointer">
        <i data-lucide="info" class="w-3.5 h-3.5"></i>
        <span>Properties</span>
      </button>
      <div class="border-t border-gray-100 my-1"></div>
      <button data-drive-id="${safeId}" onclick="window.MashFilesUI.trashDriveItem(this.dataset.driveId); document.getElementById('files-context-menu')?.classList.add('hidden');"
        class="w-full text-left px-3 py-1.5 hover:bg-rose-50 hover:text-rose-700 text-rose-600 transition flex items-center space-x-2 cursor-pointer font-medium">
        <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
        <span>Move to Drive Trash</span>
      </button>
    `;

    this.positionContextMenu(menu, e.clientX, e.clientY);
  },

  showContextMenu(e: MouseEvent, path: string) {
    e.preventDefault();
    e.stopPropagation();

    filesystem.selectedPaths.clear();
    filesystem.selectedPaths.add(path);

    const menu = document.getElementById('files-context-menu');
    if (!menu) return;

    if (path === DRIVE_VIRTUAL_PATH) {
      menu.innerHTML = `
        <button onclick="window.MashFilesUI.openDriveRoot(); document.getElementById('files-context-menu')?.classList.add('hidden');"
          class="w-full text-left px-3 py-1.5 hover:bg-sky-50 hover:text-sky-700 transition flex items-center space-x-2 font-medium cursor-pointer">
          <i data-lucide="cloud" class="w-3.5 h-3.5 text-sky-600"></i>
          <span>Open Google Drive</span>
        </button>
        <button onclick="window.MashFilesUI.openDriveRoot(); window.MashFilesUI.refreshDrive(); document.getElementById('files-context-menu')?.classList.add('hidden');"
          class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>
          <span>Refresh Drive</span>
        </button>
      `;
      this.positionContextMenu(menu, e.clientX, e.clientY);
      return;
    }

    const node = filesystem.getNode(path);
    if (!node) return;

    const isDir = node.type === 'dir';
    const isTrash = path.includes('/Trash');
    const assoc = !isDir ? getFileAssociation(node.name) : null;
    const isCode = !isDir && /\.(js|ts|jsx|tsx|py|msh|html|htm|css|json|sh|bash|sql|c|cpp|java|php|rb|rs|go|md|txt)$/i.test(node.name);
    const safePath = escapeHTML(path);

    let openWithHtml = '';
    const visibleOpenWithIds = !isDir && assoc
      ? assoc.compatibleAppIds.filter(appId => !isInternalViewerApp(appId))
      : [];
    if (visibleOpenWithIds.length > 0) {
      openWithHtml = `
        <div class="border-t border-gray-100 my-1"></div>
        <div class="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">Open With</div>
        ${visibleOpenWithIds.map(appId => `
          <button data-path="${safePath}" data-app-id="${escapeHTML(appId)}"
            onclick="window.MashFilesUI.openWith(this.dataset.path, this.dataset.appId)"
            class="w-full text-left px-3 py-1.5 hover:bg-blue-50 hover:text-blue-600 transition flex items-center space-x-2 cursor-pointer">
            <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
            <span>${escapeHTML((window as any).MashCore?.apps?.registry[appId]?.name || appId)}</span>
          </button>
        `).join('')}
      `;
    }

    menu.innerHTML = `
      ${isTrash ? `
        <button data-path="${safePath}" onclick="window.MashFilesUI.restoreItem(this.dataset.path)"
          class="w-full text-left px-3 py-1.5 hover:bg-emerald-50 hover:text-emerald-700 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="rotate-ccw" class="w-3.5 h-3.5 text-emerald-600"></i>
          <span>Restore</span>
        </button>
        <button data-path="${safePath}" onclick="window.MashFilesUI.permanentDelete(this.dataset.path)"
          class="w-full text-left px-3 py-1.5 hover:bg-red-50 hover:text-red-700 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="trash-2" class="w-3.5 h-3.5 text-red-600"></i>
          <span>Delete Permanently</span>
        </button>
      ` : `
        <!-- 1. OPEN -->
        <button data-path="${safePath}" onclick="window.MashFilesUI.handleDoubleClick(this.dataset.path)"
          class="w-full text-left px-3 py-1.5 hover:bg-blue-50 hover:text-blue-600 transition flex items-center space-x-2 font-medium cursor-pointer">
          <i data-lucide="folder-open" class="w-3.5 h-3.5"></i>
          <span>Open</span>
        </button>

        <!-- 2. DELETE -->
        <button onclick="window.MashFilesUI.deleteSelected()"
          class="w-full text-left px-3 py-1.5 hover:bg-red-50 hover:text-red-600 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="trash-2" class="w-3.5 h-3.5 text-rose-500"></i>
          <span>Delete</span>
        </button>

        <!-- 3. RENAME -->
        <button data-path="${safePath}" onclick="window.MashFilesUI.promptRename(this.dataset.path)"
          class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="edit-3" class="w-3.5 h-3.5 text-amber-500"></i>
          <span>Rename</span>
        </button>

        <div class="border-t border-gray-100 my-1"></div>
        <!-- FAVORITE & TAGS -->
        <button data-path="${safePath}" onclick="window.MashFilesUI.toggleFavorite(this.dataset.path); document.getElementById('files-context-menu')?.classList.add('hidden');"
          class="w-full text-left px-3 py-1.5 hover:bg-amber-50 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="star" class="w-3.5 h-3.5 text-amber-500 ${fileTagsService.isFavorite(path) ? 'fill-amber-400' : ''}"></i>
          <span>${fileTagsService.isFavorite(path) ? 'Remove Favorite' : 'Add to Favorites'}</span>
        </button>
        <div class="px-3 py-1.5 flex items-center justify-between gap-2">
          <span class="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">Tag</span>
          <div class="flex items-center gap-1.5">
            ${FILE_TAG_DEFS.map((t) => {
              const active = fileTagsService.getTags(path).includes(t.id);
              return `<button type="button" data-path="${safePath}" title="${escapeHTML(t.label)}"
                onclick="window.MashFilesUI.toggleTag(this.dataset.path, '${t.id}'); document.getElementById('files-context-menu')?.classList.add('hidden');"
                class="w-4 h-4 rounded-full ${t.dotClass} cursor-pointer transition ${active ? 'ring-2 ring-offset-1 ring-gray-800 scale-110' : 'opacity-65 hover:opacity-100'}"></button>`;
            }).join('')}
          </div>
        </div>

        ${isCode ? `
          <div class="border-t border-gray-100 my-1"></div>

          <!-- 4. EDIT (Code Files) -->
          <button data-path="${safePath}" onclick="window.DesktopMgr.editCodeFile(this.dataset.path); document.getElementById('files-context-menu')?.classList.add('hidden');"
            class="w-full text-left px-3 py-1.5 hover:bg-sky-50 text-sky-700 transition flex items-center space-x-2 font-medium cursor-pointer">
            <i data-lucide="edit" class="w-3.5 h-3.5 text-sky-600"></i>
            <span>Edit</span>
          </button>

          <!-- 5. TEST (Code Files) -->
          <button data-path="${safePath}" onclick="window.DesktopMgr.testCodeFile(this.dataset.path); document.getElementById('files-context-menu')?.classList.add('hidden');"
            class="w-full text-left px-3 py-1.5 hover:bg-emerald-50 text-emerald-700 transition flex items-center space-x-2 font-bold cursor-pointer">
            <i data-lucide="play" class="w-3.5 h-3.5 fill-current text-emerald-600"></i>
            <span>Test</span>
          </button>
        ` : ''}

        ${openWithHtml}
        <div class="border-t border-gray-100 my-1"></div>
        <button data-path="${safePath}" onclick="window.MashFilesUI.copyItem(this.dataset.path)"
          class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="copy" class="w-3.5 h-3.5"></i>
          <span>Copy</span>
        </button>
        <button data-path="${safePath}" onclick="window.MashFilesUI.cutItem(this.dataset.path)"
          class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="scissors" class="w-3.5 h-3.5"></i>
          <span>Cut</span>
        </button>
        <button data-path="${safePath}" onclick="window.MashFilesUI.duplicateItem(this.dataset.path)"
          class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="copy-plus" class="w-3.5 h-3.5"></i>
          <span>Duplicate</span>
        </button>
        <div class="border-t border-gray-100 my-1"></div>
        <button data-path="${safePath}" onclick="window.MashFilesUI.openLocalToDrivePicker('copy', this.dataset.path); document.getElementById('files-context-menu')?.classList.add('hidden');"
          class="w-full text-left px-3 py-1.5 hover:bg-sky-50 hover:text-sky-700 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="cloud-upload" class="w-3.5 h-3.5 text-sky-600"></i>
          <span>Copy to Google Drive...</span>
        </button>
        ${!filesystem.isProtectedPath(path) ? `
          <button data-path="${safePath}" onclick="window.MashFilesUI.openLocalToDrivePicker('move', this.dataset.path); document.getElementById('files-context-menu')?.classList.add('hidden');"
            class="w-full text-left px-3 py-1.5 hover:bg-amber-50 hover:text-amber-700 transition flex items-center space-x-2 cursor-pointer">
            <i data-lucide="folder-input" class="w-3.5 h-3.5 text-amber-600"></i>
            <span>Move to Google Drive...</span>
          </button>
        ` : ''}
        ${!isDir ? `
          <button data-path="${safePath}" onclick="window.MashFilesUI.downloadFile(this.dataset.path)"
            class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
            <i data-lucide="download" class="w-3.5 h-3.5"></i>
            <span>Download</span>
          </button>
        ` : ''}
        <button data-path="${safePath}" onclick="window.MashFilesUI.compressToZip(this.dataset.path)"
          class="w-full text-left px-3 py-1.5 hover:bg-indigo-50 hover:text-indigo-600 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="archive" class="w-3.5 h-3.5 text-indigo-500"></i>
          <span>Compress to ZIP</span>
        </button>
        <div class="border-t border-gray-100 my-1"></div>
        <button data-path="${safePath}" onclick="window.MashFilesUI.showProperties(this.dataset.path)"
          class="w-full text-left px-3 py-1.5 hover:bg-gray-100 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="info" class="w-3.5 h-3.5"></i>
          <span>Properties</span>
        </button>
      `}
    `;

    this.positionContextMenu(menu, e.clientX, e.clientY);
  },

  showBackgroundContextMenu(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();

    const target = e.target as HTMLElement | null;
    if (target && target.closest('.mash-file-card, .mash-file-row')) return;

    const menu = document.getElementById('files-context-menu');
    if (!menu) return;

    if (activeSmartFolder === 'drive') {
      menu.innerHTML = `
        <div class="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">Sort By</div>
        <button onclick="window.MashFilesUI.setSortMode('name')"
          class="w-full text-left px-3 py-1 hover:bg-blue-50 transition flex items-center justify-between cursor-pointer ${filesystem.sortBy === 'name' ? 'text-blue-600 font-semibold' : ''}">
          <span class="flex items-center space-x-2"><i data-lucide="arrow-up-a-z" class="w-3.5 h-3.5"></i><span>Name</span></span>
          ${filesystem.sortBy === 'name' ? `<span class="text-[10px] uppercase">${filesystem.sortOrder}</span>` : ''}
        </button>
        <button onclick="window.MashFilesUI.setSortMode('date')"
          class="w-full text-left px-3 py-1 hover:bg-blue-50 transition flex items-center justify-between cursor-pointer ${filesystem.sortBy === 'date' ? 'text-blue-600 font-semibold' : ''}">
          <span class="flex items-center space-x-2"><i data-lucide="calendar" class="w-3.5 h-3.5"></i><span>Date Modified</span></span>
          ${filesystem.sortBy === 'date' ? `<span class="text-[10px] uppercase">${filesystem.sortOrder}</span>` : ''}
        </button>
        <button onclick="window.MashFilesUI.setSortMode('size')"
          class="w-full text-left px-3 py-1 hover:bg-blue-50 transition flex items-center justify-between cursor-pointer ${filesystem.sortBy === 'size' ? 'text-blue-600 font-semibold' : ''}">
          <span class="flex items-center space-x-2"><i data-lucide="hard-drive" class="w-3.5 h-3.5"></i><span>Size</span></span>
          ${filesystem.sortBy === 'size' ? `<span class="text-[10px] uppercase">${filesystem.sortOrder}</span>` : ''}
        </button>
        <div class="border-t border-gray-100 my-1"></div>
        <button onclick="window.MashFilesUI.toggleViewMode()"
          class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="${filesystem.viewMode === 'grid' ? 'list' : 'layout-grid'}" class="w-3.5 h-3.5"></i>
          <span>${filesystem.viewMode === 'grid' ? 'Switch to List View' : 'Switch to Grid View'}</span>
        </button>
        <button onclick="window.MashFilesUI.refreshDrive()"
          class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>
          <span>Refresh Drive</span>
        </button>
      `;
      this.positionContextMenu(menu, e.clientX, e.clientY);
      return;
    }

    const currentPath = filesystem.currentPath || 'Home';
    const currentNode = filesystem.getNode(currentPath);
    const isTrash = currentPath === 'Home/Trash' || currentPath.endsWith('/Trash');
    const itemCount = currentNode && currentNode.type === 'dir' ? Object.keys(currentNode.children).length : 0;
    const clipboard = filesystem.clipboard;
    const safeCurrentPath = escapeHTML(currentPath);

    menu.innerHTML = isTrash ? `
      <button onclick="window.MashFilesUI.emptyTrash()" ${itemCount === 0 ? 'disabled' : ''}
        class="w-full text-left px-3 py-1.5 ${itemCount === 0 ? 'text-gray-300 cursor-not-allowed' : 'hover:bg-red-50 hover:text-red-700 text-red-600 cursor-pointer'} transition flex items-center space-x-2 font-medium">
        <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
        <span>Empty Trash</span>
      </button>
      ${itemCount > 0 ? `
        <button onclick="window.MashFilesUI.selectAll()"
          class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="check-square" class="w-3.5 h-3.5"></i>
          <span>Select All</span>
        </button>
      ` : ''}
      <div class="border-t border-gray-100 my-1"></div>
      <button onclick="window.MashFilesUI.refresh()"
        class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
        <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>
        <span>Refresh</span>
      </button>
      <button data-path="${safeCurrentPath}" onclick="window.MashFilesUI.showProperties(this.dataset.path)"
        class="w-full text-left px-3 py-1.5 hover:bg-gray-100 transition flex items-center space-x-2 cursor-pointer">
        <i data-lucide="info" class="w-3.5 h-3.5"></i>
        <span>Properties</span>
      </button>
    ` : `
      <button onclick="window.MashFilesUI.newFolder()"
        class="w-full text-left px-3 py-1.5 hover:bg-amber-50 hover:text-amber-700 transition flex items-center space-x-2 font-medium cursor-pointer">
        <i data-lucide="folder-plus" class="w-3.5 h-3.5 text-amber-500"></i>
        <span>New Folder</span>
      </button>
      <button onclick="window.MashFilesUI.newFile()"
        class="w-full text-left px-3 py-1.5 hover:bg-blue-50 hover:text-blue-700 transition flex items-center space-x-2 font-medium cursor-pointer">
        <i data-lucide="file-plus" class="w-3.5 h-3.5 text-blue-500"></i>
        <span>New File</span>
      </button>
      <button onclick="window.MashFilesUI.pasteHere()" ${!clipboard ? 'disabled' : ''}
        class="w-full text-left px-3 py-1.5 ${clipboard ? 'hover:bg-blue-50 hover:text-blue-600 cursor-pointer' : 'text-gray-300 cursor-not-allowed'} transition flex items-center space-x-2">
        <i data-lucide="clipboard-paste" class="w-3.5 h-3.5"></i>
        <span class="truncate">${clipboard ? `Paste "${escapeHTML(clipboard.name)}"` : 'Paste'}</span>
      </button>
      <button onclick="window.MashFilesUI.triggerUpload()"
        class="w-full text-left px-3 py-1.5 hover:bg-blue-50 hover:text-blue-600 transition flex items-center space-x-2 cursor-pointer">
        <i data-lucide="upload" class="w-3.5 h-3.5 text-blue-600"></i>
        <span>Upload Files...</span>
      </button>
      <div class="border-t border-gray-100 my-1"></div>
      <div class="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">Sort By</div>
      <button onclick="window.MashFilesUI.setSortMode('name')"
        class="w-full text-left px-3 py-1 hover:bg-blue-50 transition flex items-center justify-between cursor-pointer ${filesystem.sortBy === 'name' ? 'text-blue-600 font-semibold' : ''}">
        <span class="flex items-center space-x-2"><i data-lucide="arrow-up-a-z" class="w-3.5 h-3.5"></i><span>Name</span></span>
        ${filesystem.sortBy === 'name' ? `<span class="text-[10px] uppercase">${filesystem.sortOrder}</span>` : ''}
      </button>
      <button onclick="window.MashFilesUI.setSortMode('date')"
        class="w-full text-left px-3 py-1 hover:bg-blue-50 transition flex items-center justify-between cursor-pointer ${filesystem.sortBy === 'date' ? 'text-blue-600 font-semibold' : ''}">
        <span class="flex items-center space-x-2"><i data-lucide="calendar" class="w-3.5 h-3.5"></i><span>Date Modified</span></span>
        ${filesystem.sortBy === 'date' ? `<span class="text-[10px] uppercase">${filesystem.sortOrder}</span>` : ''}
      </button>
      <button onclick="window.MashFilesUI.setSortMode('size')"
        class="w-full text-left px-3 py-1 hover:bg-blue-50 transition flex items-center justify-between cursor-pointer ${filesystem.sortBy === 'size' ? 'text-blue-600 font-semibold' : ''}">
        <span class="flex items-center space-x-2"><i data-lucide="hard-drive" class="w-3.5 h-3.5"></i><span>Size</span></span>
        ${filesystem.sortBy === 'size' ? `<span class="text-[10px] uppercase">${filesystem.sortOrder}</span>` : ''}
      </button>
      <div class="border-t border-gray-100 my-1"></div>
      <button onclick="window.MashFilesUI.toggleViewMode()"
        class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
        <i data-lucide="${filesystem.viewMode === 'grid' ? 'list' : 'layout-grid'}" class="w-3.5 h-3.5"></i>
        <span>${filesystem.viewMode === 'grid' ? 'Switch to List View' : 'Switch to Grid View'}</span>
      </button>
      ${itemCount > 0 ? `
        <button onclick="window.MashFilesUI.selectAll()"
          class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
          <i data-lucide="check-square" class="w-3.5 h-3.5"></i>
          <span>Select All</span>
        </button>
      ` : ''}
      <button onclick="window.MashFilesUI.refresh()"
        class="w-full text-left px-3 py-1.5 hover:bg-blue-50 transition flex items-center space-x-2 cursor-pointer">
        <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>
        <span>Refresh</span>
      </button>
      <div class="border-t border-gray-100 my-1"></div>
      <button data-path="${safeCurrentPath}" onclick="window.MashFilesUI.showProperties(this.dataset.path)"
        class="w-full text-left px-3 py-1.5 hover:bg-gray-100 transition flex items-center space-x-2 cursor-pointer">
        <i data-lucide="info" class="w-3.5 h-3.5"></i>
        <span>Folder Properties</span>
      </button>
    `;

    this.positionContextMenu(menu, e.clientX, e.clientY);
  },

  positionContextMenu(menu: HTMLElement, clientX: number, clientY: number) {
    menu.classList.remove('hidden');
    refreshIcons(menu);

    const menuWidth = menu.offsetWidth || 210;
    const menuHeight = menu.offsetHeight || 280;

    let posX = clientX;
    let posY = clientY;

    if (clientY + menuHeight > window.innerHeight - 15) {
      posY = Math.max(10, clientY - menuHeight);
    } else {
      posY = Math.max(10, Math.min(clientY, window.innerHeight - menuHeight - 15));
    }

    if (clientX + menuWidth > window.innerWidth - 15) {
      posX = Math.max(10, clientX - menuWidth);
    } else {
      posX = Math.max(10, Math.min(clientX, window.innerWidth - menuWidth - 15));
    }

    menu.style.left = `${posX}px`;
    menu.style.top = `${posY}px`;
  },

  touchTimer: null as any,
  touchStartX: 0,
  touchStartY: 0,
  isLongPressTriggered: false,
  lastLongPressTime: 0,

  handleTouchStart(e: TouchEvent, path: string) {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    this.touchStartX = touch.clientX;
    this.touchStartY = touch.clientY;
    this.isLongPressTriggered = false;

    if (this.touchTimer) clearTimeout(this.touchTimer);
    this.touchTimer = setTimeout(() => {
      this.isLongPressTriggered = true;
      this.lastLongPressTime = Date.now();
      if (navigator.vibrate) {
        try { navigator.vibrate(40); } catch {}
      }
      const fakeEvent = {
        preventDefault: () => {},
        stopPropagation: () => {},
        clientX: this.touchStartX,
        clientY: this.touchStartY
      } as any;
      this.showContextMenu(fakeEvent, path);
      this.touchTimer = null;
    }, 400);
  },

  handleTouchMove(e: TouchEvent) {
    if (!this.touchTimer) return;
    const touch = e.touches[0];
    const dist = Math.hypot(touch.clientX - this.touchStartX, touch.clientY - this.touchStartY);
    if (dist > 10) {
      clearTimeout(this.touchTimer);
      this.touchTimer = null;
    }
  },

  handleTouchEnd() {
    if (this.touchTimer) {
      clearTimeout(this.touchTimer);
      this.touchTimer = null;
    }
    setTimeout(() => {
      this.isLongPressTriggered = false;
    }, 350);
  },

  wasJustLongPressed(): boolean {
    return this.isLongPressTriggered || (Date.now() - this.lastLongPressTime < 450);
  },

  compressToZip(path: string) {
    (window as any).MashCore?.apps?.open('archivemanager');
    setTimeout(() => {
      (window as any).MashArchiveCtrl?.compressItem?.(path);
    }, 100);
  },

  openWith(path: string, appId: string) {
    openFileInApp(path, appId);
  },

  copyItem(path: string) {
    filesystem.copy(path);
  },

  cutItem(path: string) {
    filesystem.cut(path);
  },

  duplicateItem(path: string) {
    filesystem.duplicate(path);
    this.refresh();
  },

  async promptRename(path: string) {
    const node = filesystem.getNode(path);
    if (!node) return;
    const newName = await osPrompt({
      title: 'Rename Item',
      message: `Rename "${node.name}" to:`,
      defaultValue: node.name,
      confirmText: 'Rename'
    });
    if (newName && newName.trim() && newName.trim() !== node.name) {
      filesystem.rename(path, newName.trim());
      this.refresh();
    }
  },

  quickActionPreview() {
    const first = Array.from(filesystem.selectedPaths)[0];
    if (first) {
      openFileInApp(first);
    }
  },

  quickActionDuplicate() {
    const first = Array.from(filesystem.selectedPaths)[0];
    if (first) {
      this.duplicateItem(first);
    }
  },

  quickActionShare() {
    const first = Array.from(filesystem.selectedPaths)[0];
    if (first) {
      const node = filesystem.getNode(first);
      const url = `${window.location.origin}/?file=${encodeURIComponent(first)}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(() => {
          (window as any).MashCore?.notifications?.add('Link Copied', `Shareable link for "${node?.name || first}" copied to clipboard!`, 'success');
        }).catch(() => {
          (window as any).MashCore?.notifications?.add('Share Link', url, 'info');
        });
      } else {
        (window as any).MashCore?.notifications?.add('Share Link', url, 'info');
      }
    }
  },

  quickActionHistory() {
    const first = Array.from(filesystem.selectedPaths)[0];
    if (!first) return;
    const node = filesystem.getNode(first);
    if (!node || node.type !== 'file') {
      (window as any).MashCore?.notifications?.add('Version History', 'Select a file to inspect its revision history.', 'info');
      return;
    }
    void (window as any).VersionHistory?.openForFile(first);
  },

  async syncCloudNow() {
    const ok = await filesystem.syncToCloud(true);
    if (!ok) {
      (window as any).MashCore?.notifications?.add(
        'Cloud Sync Unavailable',
        'Sign in with a cloud account while online to sync files with Firestore and Cloud Storage.',
        'warning'
      );
    }
    this.refresh();
  },

  async downloadFile(path: string) {
    const node = filesystem.getNode(path);
    if (node && node.type === 'file') {
      const content = await filesystem.ensureFileContent(path);
      filesystem.triggerDownloadBlob(node.name, content, node.mime || 'text/plain');
    }
  },

  async deleteSelected() {
    if (filesystem.selectedPaths.size === 0) return;
    const paths = Array.from(filesystem.selectedPaths);
    filesystem.selectedPaths.clear();
    for (const p of paths) {
      await filesystem.deleteItemAndSync(p, true);
    }
    this.refresh();
  },

  restoreItem(path: string) {
    filesystem.restore(path);
    this.refresh();
  },

  async permanentDelete(path: string) {
    const confirmed = await osConfirm({
      title: 'Delete Permanently',
      message: 'Are you sure you want to permanently delete this item? This action cannot be undone.',
      confirmText: 'Delete Forever',
      cancelText: 'Cancel',
      danger: true
    });
    if (confirmed) {
      await filesystem.deleteItemAndSync(path, false);
      this.refresh();
    }
  },

  async emptyTrash() {
    const confirmed = await osConfirm({
      title: 'Empty Trash',
      message: 'Permanently empty all items in Trash? This cannot be undone.',
      confirmText: 'Empty Trash',
      cancelText: 'Cancel',
      danger: true
    });
    if (confirmed) {
      await filesystem.emptyTrash();
      this.refresh();
    }
  },

  showDriveProperties(id: string) {
    const item = driveService.getItemById(id);
    if (!item) return;

    const modal = document.getElementById('files-properties-modal');
    if (!modal) return;

    const typeLabel = getDriveItemTypeLabel(item);
    const modDate = item.modifiedMs ? new Date(item.modifiedMs).toLocaleString() : '—';
    const sizeText = item.isFolder ? 'Folder' : item.size > 0 ? formatBytes(item.size) : 'Workspace file';
    const locationText = `Home/${driveService.breadcrumbs.map((b) => b.name).join('/')}`;

    modal.innerHTML = `
      <div class="bg-white rounded-2xl p-5 shadow-2xl max-w-sm w-full text-xs space-y-4 border border-gray-200">
        <div class="flex items-center space-x-3 border-b pb-3">
          <div class="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
            <i data-lucide="${getDriveItemIcon(item)}" class="w-5 h-5"></i>
          </div>
          <div class="flex-1 min-w-0">
            <h4 class="font-bold text-sm text-gray-800 truncate">${escapeHTML(item.name)}</h4>
            <span class="text-gray-400 text-[10px]">${escapeHTML(typeLabel)}</span>
          </div>
        </div>

        <div class="space-y-2 text-gray-600">
          <div class="flex justify-between gap-3"><span>Location:</span><span class="font-medium text-gray-800 truncate max-w-[190px]">${escapeHTML(locationText)}</span></div>
          <div class="flex justify-between gap-3"><span>Size:</span><span class="font-medium text-gray-800">${escapeHTML(sizeText)}</span></div>
          <div class="flex justify-between gap-3"><span>Modified:</span><span class="font-medium text-gray-800">${escapeHTML(modDate)}</span></div>
          <div class="flex justify-between gap-3"><span>Sharing:</span><span class="font-medium text-gray-800">${item.shared ? 'Shared' : 'Private'}</span></div>
          <div class="flex justify-between gap-3"><span>Drive ID:</span><span class="font-mono text-[10px] text-gray-500 truncate max-w-[190px]">${escapeHTML(item.id)}</span></div>
        </div>

        <div class="pt-3 border-t flex justify-end gap-2">
          ${!item.isFolder ? `
            <button data-drive-id="${escapeHTML(item.id)}" onclick="window.MashFilesUI.downloadDriveItem(this.dataset.driveId); document.getElementById('files-properties-modal').classList.add('hidden')"
              class="px-3 py-1.5 bg-white border border-gray-300 text-gray-700 rounded-xl font-medium hover:bg-gray-50 transition cursor-pointer">
              Download
            </button>
          ` : ''}
          <button onclick="document.getElementById('files-properties-modal').classList.add('hidden')"
            class="px-4 py-1.5 bg-blue-600 text-white rounded-xl font-medium hover:bg-blue-700 transition cursor-pointer">
            Close
          </button>
        </div>
      </div>
    `;

    modal.classList.remove('hidden');
    refreshIcons(modal);
  },

  showProperties(path: string) {
    const props = filesystem.getProperties(path);
    if (!props) return;

    const modal = document.getElementById('files-properties-modal');
    if (!modal) return;

    modal.innerHTML = `
      <div class="bg-white rounded-2xl p-5 shadow-2xl max-w-sm w-full text-xs space-y-4 border border-gray-200">
        <div class="flex items-center space-x-3 border-b pb-3">
          <div class="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <i data-lucide="${props.type === 'dir' ? 'folder' : 'file'}" class="w-5 h-5"></i>
          </div>
          <div class="flex-1 min-w-0">
            <h4 class="font-bold text-sm text-gray-800 truncate">${escapeHTML(props.name)}</h4>
            <span class="text-gray-400 text-[10px]">${props.type === 'dir' ? 'Folder' : props.mime}</span>
          </div>
        </div>

        <div class="space-y-2 text-gray-600">
          <div class="flex justify-between"><span>Location:</span><span class="font-medium text-gray-800 truncate max-w-[180px]">${escapeHTML(props.path)}</span></div>
          <div class="flex justify-between"><span>Size:</span><span class="font-medium text-gray-800">${props.sizeFormatted}</span></div>
          ${props.itemCount !== undefined ? `<div class="flex justify-between"><span>Contents:</span><span class="font-medium text-gray-800">${props.itemCount} items</span></div>` : ''}
          <div class="flex justify-between"><span>Created:</span><span class="font-medium text-gray-800">${props.createdFormatted}</span></div>
          <div class="flex justify-between"><span>Modified:</span><span class="font-medium text-gray-800">${props.modifiedFormatted}</span></div>
        </div>

        <div class="pt-3 border-t flex justify-end">
          <button onclick="document.getElementById('files-properties-modal').classList.add('hidden')"
            class="px-4 py-1.5 bg-blue-600 text-white rounded-xl font-medium hover:bg-blue-700 transition cursor-pointer">
            Close
          </button>
        </div>
      </div>
    `;

    modal.classList.remove('hidden');
    refreshIcons(modal);
  },

  async openLocalToDrivePicker(mode: 'copy' | 'move' = 'copy', singlePath?: string) {
    const rawPaths = singlePath
      ? [singlePath]
      : Array.from(filesystem.selectedPaths).filter((p) => p !== DRIVE_VIRTUAL_PATH);
    if (rawPaths.length === 0) return;

    const hasProtected = rawPaths.some((p) => filesystem.isProtectedPath(p));
    const effectiveMode: 'copy' | 'move' = hasProtected ? 'copy' : mode;
    const startStack: DriveBreadcrumb[] = driveService.breadcrumbs?.length
      ? [...driveService.breadcrumbs]
      : [{ id: 'root', name: 'Drive' }];

    transferPicker = {
      direction: 'local_to_drive',
      mode: effectiveMode,
      localPaths: rawPaths,
      driveItems: [],
      driveStack: startStack,
      driveFolders: [],
      driveLoading: driveService.hasAccess(),
      driveError: null,
      localPath: 'Home',
      submitting: false
    };
    this.renderTransferModal();
    if (driveService.hasAccess()) {
      await this.loadTransferDriveFolders();
    }
  },

  openDriveToLocalPicker(driveId: string, mode: 'copy' | 'move' = 'copy') {
    const item = driveService.getItemById(driveId);
    if (!item) return;

    transferPicker = {
      direction: 'drive_to_local',
      mode,
      localPaths: [],
      driveItems: [item],
      driveStack: [{ id: 'root', name: 'Drive' }],
      driveFolders: [],
      driveLoading: false,
      driveError: null,
      localPath: filesystem.currentPath && activeSmartFolder === 'browse' && !filesystem.currentPath.startsWith('Home/Trash')
        ? filesystem.currentPath
        : 'Home/Downloads',
      submitting: false
    };
    this.renderTransferModal();
  },

  closeTransferModal() {
    transferPicker = null;
    const modal = document.getElementById('files-transfer-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.innerHTML = '';
    }
  },

  setTransferMode(mode: 'copy' | 'move') {
    if (!transferPicker) return;
    if (transferPicker.direction === 'local_to_drive' && mode === 'move') {
      if (transferPicker.localPaths.some((p) => filesystem.isProtectedPath(p))) return;
    }
    transferPicker.mode = mode;
    this.renderTransferModal();
  },

  async connectDriveInPicker() {
    if (!transferPicker) return;
    transferPicker.driveLoading = true;
    transferPicker.driveError = null;
    this.renderTransferModal();
    const ok = await driveService.connectGoogleDrive();
    if (!transferPicker) return;
    if (!ok) {
      transferPicker.driveLoading = false;
      transferPicker.driveError = driveService.error || 'Could not connect to Google Drive.';
      this.renderTransferModal();
      return;
    }
    await this.loadTransferDriveFolders();
  },

  async loadTransferDriveFolders() {
    if (!transferPicker || transferPicker.direction !== 'local_to_drive') return;
    const targetId = transferPicker.driveStack[transferPicker.driveStack.length - 1]?.id || 'root';
    transferPicker.driveLoading = true;
    transferPicker.driveError = null;
    this.renderTransferModal();
    try {
      const folders = await driveService.listFoldersForPicker(targetId);
      if (!transferPicker) return;
      transferPicker.driveFolders = folders;
      transferPicker.driveLoading = false;
    } catch (err: any) {
      if (!transferPicker) return;
      transferPicker.driveLoading = false;
      transferPicker.driveError = err?.message || 'Unable to load Drive folders.';
    }
    this.renderTransferModal();
  },

  enterTransferDriveFolder(id: string, name: string) {
    if (!transferPicker) return;
    transferPicker.driveStack.push({ id, name: name || 'Folder' });
    void this.loadTransferDriveFolders();
  },

  jumpTransferDriveBreadcrumb(idx: number) {
    if (!transferPicker || idx < 0 || idx >= transferPicker.driveStack.length) return;
    transferPicker.driveStack = transferPicker.driveStack.slice(0, idx + 1);
    void this.loadTransferDriveFolders();
  },

  enterTransferLocalFolder(path: string) {
    if (!transferPicker) return;
    if (path.startsWith('Home/Trash')) return;
    const node = filesystem.getNode(path);
    if (!node || node.type !== 'dir') return;
    transferPicker.localPath = path;
    this.renderTransferModal();
  },

  jumpTransferLocalUp() {
    if (!transferPicker) return;
    const parts = transferPicker.localPath.split('/').filter(Boolean);
    if (parts.length > 1) {
      parts.pop();
      transferPicker.localPath = parts.join('/');
      this.renderTransferModal();
    }
  },

  async createTransferNewFolder() {
    if (!transferPicker) return;
    const name = await osPrompt({
      title: 'New Destination Folder',
      message: 'Enter folder name:',
      defaultValue: 'New Folder',
      confirmText: 'Create'
    });
    if (!name || !name.trim() || !transferPicker) return;
    if (transferPicker.direction === 'local_to_drive') {
      const parentId = transferPicker.driveStack[transferPicker.driveStack.length - 1]?.id || 'root';
      try {
        const newId = await driveService.createDriveFolderIn(name.trim(), parentId);
        if (transferPicker) {
          transferPicker.driveStack.push({ id: newId, name: name.trim() });
          await this.loadTransferDriveFolders();
        }
      } catch (err: any) {
        if (transferPicker) {
          transferPicker.driveError = err?.message || 'Failed to create Drive folder.';
          this.renderTransferModal();
        }
      }
    } else {
      const createdName = filesystem.createFolder(`${transferPicker.localPath}/${name.trim()}`);
      if (createdName && transferPicker) {
        transferPicker.localPath = `${transferPicker.localPath}/${createdName}`;
        this.renderTransferModal();
      }
    }
  },

  async confirmTransferModal() {
    if (!transferPicker || transferPicker.submitting) return;
    const state = transferPicker;
    state.submitting = true;
    this.renderTransferModal();

    if (state.direction === 'local_to_drive') {
      const destId = state.driveStack[state.driveStack.length - 1]?.id || 'root';
      this.closeTransferModal();
      await driveService.transferLocalToDrive(state.localPaths, destId, state.mode);
    } else {
      const destPath = state.localPath || 'Home/Downloads';
      this.closeTransferModal();
      await driveService.transferDriveToMashOS(state.driveItems, destPath, state.mode);
    }
    this.refresh();
  },

  renderTransferModal() {
    const modal = document.getElementById('files-transfer-modal');
    if (!modal || !transferPicker) return;

    const tp = transferPicker;
    const isToDrive = tp.direction === 'local_to_drive';
    const hasProtectedSource = isToDrive && tp.localPaths.some((p) => filesystem.isProtectedPath(p));
    const itemCount = isToDrive ? tp.localPaths.length : tp.driveItems.length;
    const firstLabel = isToDrive
      ? (tp.localPaths[0]?.split('/').pop() || 'item')
      : (tp.driveItems[0]?.name || 'item');
    const sourceSummary = itemCount === 1 ? `"${firstLabel}"` : `${itemCount} items`;

    let browserHtml = '';
    let destLabel = '';
    let canConfirm = !tp.submitting;

    if (isToDrive) {
      destLabel = tp.driveStack.map((b) => b.name).join(' / ');
      if (!driveService.hasAccess()) {
        canConfirm = false;
        browserHtml = `
          <div class="py-8 px-4 text-center space-y-3">
            <div class="w-11 h-11 rounded-2xl bg-sky-100 text-sky-600 flex items-center justify-center mx-auto">
              <i data-lucide="cloud" class="w-5 h-5"></i>
            </div>
            <div class="space-y-1">
              <p class="text-xs font-semibold text-gray-800">Connect Google Drive</p>
              <p class="text-[11px] text-gray-500">Sign in to choose a destination folder in your Google Drive.</p>
            </div>
            <button type="button" onclick="window.MashFilesUI.connectDriveInPicker()"
              class="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-gray-50 text-gray-800 border border-gray-300 shadow-xs text-xs font-semibold cursor-pointer">
              ${GOOGLE_G_ICON_SVG}
              <span>Connect Google Drive</span>
            </button>
            ${tp.driveError ? `<p class="text-[11px] text-rose-600">${escapeHTML(tp.driveError)}</p>` : ''}
          </div>
        `;
      } else {
        const crumbsHtml = tp.driveStack.map((b, idx) => `
          <button type="button" onclick="window.MashFilesUI.jumpTransferDriveBreadcrumb(${idx})"
            class="px-1.5 py-0.5 rounded hover:bg-black/5 ${idx === tp.driveStack.length - 1 ? 'font-semibold text-gray-900' : 'text-gray-500'} cursor-pointer">
            ${escapeHTML(b.name)}
          </button>
          ${idx < tp.driveStack.length - 1 ? '<span class="text-gray-400">/</span>' : ''}
        `).join('');

        browserHtml = `
          <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-gray-50 border-b border-gray-200 text-[11px]">
            <div class="flex items-center gap-0.5 overflow-x-auto whitespace-nowrap">${crumbsHtml}</div>
            <button type="button" onclick="window.MashFilesUI.createTransferNewFolder()"
              class="px-2 py-1 rounded-lg bg-white hover:bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer">
              <i data-lucide="folder-plus" class="w-3 h-3"></i>
              <span>New</span>
            </button>
          </div>
          <div class="max-h-52 overflow-y-auto divide-y divide-gray-100">
            ${tp.driveLoading ? `
              <div class="py-8 text-center text-[11px] text-gray-500 flex items-center justify-center gap-2">
                <i data-lucide="loader-2" class="w-4 h-4 animate-spin text-sky-600"></i>
                <span>Loading Drive folders...</span>
              </div>
            ` : tp.driveError ? `
              <div class="py-6 px-3 text-center text-[11px] text-rose-600">${escapeHTML(tp.driveError)}</div>
            ` : tp.driveFolders.length === 0 ? `
              <div class="py-8 text-center text-[11px] text-gray-400">No subfolders here — items will be saved directly inside "${escapeHTML(tp.driveStack[tp.driveStack.length - 1]?.name || 'Drive')}".</div>
            ` : tp.driveFolders.map((f) => `
              <button type="button" data-drive-id="${escapeHTML(f.id)}" data-drive-name="${escapeHTML(f.name)}"
                onclick="window.MashFilesUI.enterTransferDriveFolder(this.dataset.driveId, this.dataset.driveName)"
                class="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-sky-50/70 transition text-left cursor-pointer">
                <span class="flex items-center gap-2 min-w-0">
                  <i data-lucide="folder" class="w-4 h-4 text-sky-600 shrink-0"></i>
                  <span class="truncate text-xs text-gray-800">${escapeHTML(f.name)}</span>
                </span>
                <i data-lucide="chevron-right" class="w-3.5 h-3.5 text-gray-400 shrink-0"></i>
              </button>
            `).join('')}
          </div>
        `;
      }
    } else {
      destLabel = tp.localPath;
      const curNode = filesystem.getNode(tp.localPath);
      const subFolders = curNode && curNode.type === 'dir'
        ? Object.entries(curNode.children)
            .filter(([name, node]) => node.type === 'dir' && !(tp.localPath === 'Home' && name === 'Trash'))
            .sort(([a], [b]) => a.localeCompare(b))
        : [];
      const parts = tp.localPath.split('/').filter(Boolean);
      const crumbsHtml = parts.map((part, idx) => {
        const subPath = parts.slice(0, idx + 1).join('/');
        return `
          <button type="button" data-path="${escapeHTML(subPath)}"
            onclick="window.MashFilesUI.enterTransferLocalFolder(this.dataset.path)"
            class="px-1.5 py-0.5 rounded hover:bg-black/5 ${idx === parts.length - 1 ? 'font-semibold text-gray-900' : 'text-gray-500'} cursor-pointer">
            ${escapeHTML(part)}
          </button>
          ${idx < parts.length - 1 ? '<span class="text-gray-400">/</span>' : ''}
        `;
      }).join('');

      browserHtml = `
        <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-gray-50 border-b border-gray-200 text-[11px]">
          <div class="flex items-center gap-0.5 overflow-x-auto whitespace-nowrap">
            ${parts.length > 1 ? `
              <button type="button" onclick="window.MashFilesUI.jumpTransferLocalUp()" title="Up"
                class="p-1 rounded hover:bg-black/5 text-gray-600 cursor-pointer mr-0.5">
                <i data-lucide="arrow-up" class="w-3 h-3"></i>
              </button>
            ` : ''}
            ${crumbsHtml}
          </div>
          <button type="button" onclick="window.MashFilesUI.createTransferNewFolder()"
            class="px-2 py-1 rounded-lg bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer">
            <i data-lucide="folder-plus" class="w-3 h-3"></i>
            <span>New</span>
          </button>
        </div>
        <div class="max-h-52 overflow-y-auto divide-y divide-gray-100">
          ${subFolders.length === 0 ? `
            <div class="py-8 text-center text-[11px] text-gray-400">No subfolders here — items will be saved directly inside "${escapeHTML(tp.localPath)}".</div>
          ` : subFolders.map(([name]) => {
            const fullPath = `${tp.localPath}/${name}`;
            return `
              <button type="button" data-path="${escapeHTML(fullPath)}"
                onclick="window.MashFilesUI.enterTransferLocalFolder(this.dataset.path)"
                class="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-emerald-50/60 transition text-left cursor-pointer">
                <span class="flex items-center gap-2 min-w-0">
                  <i data-lucide="folder" class="w-4 h-4 text-amber-500 shrink-0"></i>
                  <span class="truncate text-xs text-gray-800">${escapeHTML(name)}</span>
                </span>
                <i data-lucide="chevron-right" class="w-3.5 h-3.5 text-gray-400 shrink-0"></i>
              </button>
            `;
          }).join('')}
        </div>
      `;
    }

    const actionVerb = tp.mode === 'move' ? 'Move' : 'Copy';
    const destService = isToDrive ? 'Google Drive' : 'MashOS';

    modal.innerHTML = `
      <div class="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-md overflow-hidden text-xs">
        <div class="px-4 py-3 border-b border-gray-200 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <h4 class="text-sm font-bold text-gray-900 truncate">${actionVerb} to ${destService}</h4>
            <p class="text-[11px] text-gray-500 truncate">${escapeHTML(sourceSummary)} → ${escapeHTML(destLabel)}</p>
          </div>
          <button type="button" onclick="window.MashFilesUI.closeTransferModal()"
            class="p-1 rounded-lg hover:bg-gray-100 text-gray-500 cursor-pointer shrink-0">
            <i data-lucide="x" class="w-4 h-4"></i>
          </button>
        </div>

        <div class="px-4 pt-3 pb-2 flex items-center justify-between gap-2">
          <div class="inline-flex rounded-lg bg-gray-100 p-0.5 border border-gray-200">
            <button type="button" onclick="window.MashFilesUI.setTransferMode('copy')"
              class="px-3 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer ${tp.mode === 'copy' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500 hover:text-gray-800'}">
              Copy
            </button>
            <button type="button" ${hasProtectedSource ? 'disabled title="Default folders cannot be moved"' : ''} onclick="window.MashFilesUI.setTransferMode('move')"
              class="px-3 py-1 rounded-md text-[11px] font-semibold transition ${hasProtectedSource ? 'text-gray-300 cursor-not-allowed' : tp.mode === 'move' ? 'bg-white text-amber-700 shadow-xs cursor-pointer' : 'text-gray-500 hover:text-gray-800 cursor-pointer'}">
              Move
            </button>
          </div>
          <span class="text-[10px] text-gray-400">
            ${tp.mode === 'move'
              ? (isToDrive ? 'Moves original to MashOS Trash after upload' : 'Moves original to Drive Trash after download')
              : 'Keeps original intact'}
          </span>
        </div>

        ${hasProtectedSource ? `
          <div class="mx-4 mb-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[10px] text-amber-800">
            Default system folders can be copied to Drive, not moved.
          </div>
        ` : ''}

        <div class="mx-4 mb-3 rounded-xl border border-gray-200 overflow-hidden bg-white">
          ${browserHtml}
        </div>

        <div class="px-4 py-3 border-t border-gray-200 bg-gray-50 flex items-center justify-end gap-2">
          <button type="button" onclick="window.MashFilesUI.closeTransferModal()"
            class="px-3.5 py-1.5 rounded-xl bg-white border border-gray-300 text-gray-700 hover:bg-gray-100 font-medium transition cursor-pointer">
            Cancel
          </button>
          <button type="button" ${canConfirm ? '' : 'disabled'} onclick="window.MashFilesUI.confirmTransferModal()"
            class="px-4 py-1.5 rounded-xl font-semibold text-white transition ${canConfirm ? (tp.mode === 'move' ? 'bg-amber-600 hover:bg-amber-700 cursor-pointer' : 'bg-blue-600 hover:bg-blue-700 cursor-pointer') : 'bg-gray-300 cursor-not-allowed'}">
            ${actionVerb} Here
          </button>
        </div>
      </div>
    `;

    modal.classList.remove('hidden');
    refreshIcons(modal);
  }
};
