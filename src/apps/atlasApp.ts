import { filesystem } from '../core/filesystem.ts';
import { settings } from '../core/settings.ts';
import { notifications } from '../core/notifications.ts';
import { processManager } from '../core/processManager.ts';
import { shellEngine } from '../core/shellEngine.ts';
import { establishServerProxySession, getFirebaseIdToken } from '../core/firebase.ts';
import { osConfirm } from '../core/osDialog.ts';
import { soundSystem } from '../core/soundSystem.ts';
import { lockScreenManager } from '../core/lockScreen.ts';
import { openFileInApp } from '../core/fileAssociations.ts';
import { atlasPointer, type PointerTargetOptions } from '../core/atlasPointer.ts';
import { CLOUD_ATLAS_CHAT_EVENT, userCloudSync } from '../core/userCloudSync.ts';
import type { AppDefinition, AtlasMessage } from '../core/types.ts';
import { escapeHTML, isSafeHttpUrl, isSafeImageUrl, refreshIcons } from '../core/utils.ts';
import { appChangeTracker } from '../core/appChangeTracker.ts';
import { isInternalViewerApp } from '../core/hiddenApps.ts';

export interface AtlasActionItem {
  type: 'settings' | 'file_created' | 'file_deleted' | 'file_moved' | 'file_copied' | 'code' | 'browse' | 'app_opened' | 'window' | 'process' | 'command' | 'note' | 'system' | 'media' | 'pointer';
  icon: string;
  title: string;
  details: string;
  btnLabel?: string;
  btnAction?: string;
  btnPayload?: { kind: 'openApp' | 'focusFiles' | 'wm' | 'openSideTab'; arg?: string };
}

export interface AtlasSideTab {
  id: string;
  title: string;
  url: string;
  query?: string;
  domain?: string;
  loading: boolean;
  navSeq: number;
  history: string[];
  historyIndex: number;
  model?: string;
  error?: string;
}

export interface ExtendedAtlasMessage extends AtlasMessage {
  actions?: AtlasActionItem[];
  isStreaming?: boolean;
  streamingStats?: string;
}

function createDefaultAtlasWelcome(): ExtendedAtlasMessage {
  return {
    id: 'msg-welcome',
    role: 'assistant',
    content: `Greetings! I am **ATLAS**, the ultra-fast autonomous AI operating intelligence embedded inside MashOS.

I have direct, real-time operating system execution powers:
- ⚡ **Real-Time Streaming**: Ultra-fast responses powered by **Gemini 3.8 Flash** with instant local OS execution
- 📋 **Multitask & Complex Workflows**: *"Open https://en.wikipedia.org and make a note of all its features"*, or use the **Complex Task (+Steps)** planner!
- 🗔 **Window Management**: *"Tile all open windows"*, *"Minimize all"*, *"Cascade windows"*, *"Snap left/right"*
- 📝 **Notes & Documents**: Take notes, generate documentation, and load directly into Notes
- ⚙️ **Process Execution**: *"Show running processes (ps)"*, *"Kill process 105"*, *"System uptime"*
- 🎨 **OS Settings**: *"Switch theme to light/dark/cyber/matrix"*, *"Change wallpaper"*
- 💻 **Code Studio**: *"Write a TypeScript REST client and open in Code Studio"*
- 📄 **File Operations**: *"Create ProjectPlan.md in Documents"*, *"Copy Quarterly_Budget.csv to Desktop"*
- 🚀 **Apps & Built-in Web Side Tab**: Find & open any website inside ATLAS Side Tab, write/run **MashScript (.msh)** apps, or launch Photopea, Grok, DeepSeek, YouTube, Gmail, Maps, Code Studio, Terminal, Files

Tell me what you'd like to do or click **Complex Task (+Steps)** to run multi-step workflows!`,
    timestamp: Date.now()
  };
}

const ATLAS_MASHSCRIPT_GUIDE = `MASHSCRIPT (.msh) LANGUAGE SPECIFICATION (Use ONLY this exact native syntax when writing, editing, explaining, or debugging MashScript — NEVER output JS/Python/HTML inside .msh files):
- Execution & Files: MashScript files end in .msh (e.g. Home/Documents/my_app.msh). Emit [ACTION:CODE filename="my_app.msh" path="Home/Documents/my_app.msh"]...[/ACTION:CODE] (and optionally [ACTION:OPEN_FILE path="Home/Documents/my_app.msh"] to launch it directly in a MashOS window).
- Core Syntax: Plain-English commands, one per line OR slash-separated (" / " preserving 10 / 2 math & https:// URLs). Comments use # or //. Variables interpolate in text with {varName}. Blocks close with "end" (or "end row", "end column", "end grid", "end card").
- Window: create window "Title", set window size W H, set padding N, set gap N, set window background #hex, set window opacity 0.95, set window icon "lucide-name", set window resizable true|false, set window fullscreen true|false, set window title "Title", resize window W H, move window X Y, center window, focus window, minimize window, maximize window, restore window, close window.
- Variables & Math: set x = 0, set name = "Alex", set flag = true, set number n = 5, set text variable s = "hi", set boolean b = false, set constant PI = 3.14, set list items = "a, b, c", increase x, decrease x, add 5 to x, subtract 2 from x, multiply x by 2, divide x by 2, modulo x by 3, combine text "Hi " name into msg, convert text "42" to number into n, random number 1 100 into roll, round/floor/ceiling/absolute value x into res, minimum/maximum a b into res, calculate percentage 25 of 200 into pct, calculate average of "10, 20" into avg, calculate square root 81 into r, calculate power 2 8 into p, calculate expression "(2+3)*4" into ans.
- Layout & UI Elements (append "id varName" to bind reactive variable & style target):
  * Layout: start row ... end row, start column ... end column, start grid 2 ... end grid, add card "Title" ... end card, group elements "Title" ... end, add divider, add spacer 12, hide element id, show element id, center element id, remove element id, move element child to parent.
  * Display: add heading "...", add subheading "...", add text "...", add paragraph "...", add quote "...", add badge "...", add code "...", add icon "sparkles" size 20, add metric "Label" "{val}" id m, add alert "Msg" tone info|success|warning, add notification "Msg" tone success, add clock, add date, add avatar "Name", add link "Label" "https://...", add tooltip "Label" text "Tip".
  * Controls: add button "Label" id b on click ... end, add input "Hint" id v value "...", add password input "PIN" id p, add textarea "Hint" id t value "...", add number "Label" min 0 max 100 value 10 id n, add slider min 0 max 100 value 50 label "Vol" id s, add counter value 1 id c, add checkbox "Label" id cb value false, add toggle "Label" id tg value true, add radio button "A, B" id r, add dropdown "A, B" id d, add rating max 5 value 5 id stars, add search bar "Search..." id q, add date picker id dt, add color picker value "#38bdf8" id col, add file picker id f, add list items "One, Two" id todoList, add item "{val}" to todoList.
  * Widgets/Media: add progress {pct} max 100 id bar, add loading spinner "Working...", add table "Col1 | Col2;A | B", add chart "Title" values "{vals}" labels "{lbls}" type bar|line id c1, add tabs "Overview, Settings" id tab, add accordion "FAQ" "Answer", add modal "Title" "Body" id mod, add menu "File, Edit", add pagination total 5 current 1 id pg, add breadcrumb "Home, Docs", add image "url" caption "...", add audio "url" id song, add video "url" id clip.
- Styling & Updates: set <id> bg #hex, set <id> color #hex, set <id> gradient "linear-gradient(...)", set <id> border "1px solid #334155", set <id> border radius 12, set <id> text "New text", set font size 18, set bold true, set theme dark|light, clear <id>, enable <id>, disable <id>, focus <id>.
- Logic, Loops & Functions: if cond ... else if cond2 ... else ... end (==, !=, <, <=, >, >=, and, or, not), repeat 5 times ... end ({_index}), repeat while cond ... end, for each item in listVar ... end, break, continue, function fn(a, b) ... return a + b ... end, call function fn(2, 3) into out, try ... catch err ... end, wait 500 ms, stop.
- Events, Timers, Files, Storage & System: on click, on double click, on hover, on input, on change, on submit, on selection change, on key press, on key release, on window open, on window close, every 1000 ms ... end, after 2 seconds ... end, start/stop stopwatch, get elapsed time into ms, save file "a.txt" "{txt}", read file "a.txt" into out (Home/Documents/MashScript sandbox), save data "k" "{v}", load data "k" into v, create collection "c", add item "x" to collection "c", notify "Title" "Msg", toast "Msg", sound click|open|close|success, copy "{txt}", show dialog/alert/confirmation "..." "..." into res, request permission "network"|"wallpaper" into ok, fetch data "url" into res, fade in/fade out/slide in/bounce/shake/scale/rotate element id, set app name/version/author/icon, on app start/close/pause/resume (save app state / restore app state).`;

// In-memory conversation state for ATLAS (cloud synchronized per UID)
let atlasMessages: ExtendedAtlasMessage[] = [createDefaultAtlasWelcome()];

function syncAtlasMessagesToCloud() {
  userCloudSync.setAtlasChatMessages(
    atlasMessages.map(m => ({
      id: m.id,
      role: m.role,
      content: m.content,
      timestamp: m.timestamp,
      streamingStats: m.streamingStats,
      actions: m.actions
    }))
  );
}

if (typeof window !== 'undefined') {
  window.addEventListener(CLOUD_ATLAS_CHAT_EVENT, (ev: Event) => {
    if (isGenerating) return;
    const msgs = ((ev as CustomEvent).detail?.messages || userCloudSync.getAtlasChatMessages()) as ExtendedAtlasMessage[];
    if (Array.isArray(msgs) && msgs.length > 0) {
      atlasMessages = msgs.map(m => ({ ...m, isStreaming: false }));
    } else {
      atlasMessages = [createDefaultAtlasWelcome()];
    }
    (window as any).AtlasCtrl?.renderMessages?.();
  });
  window.addEventListener('mashos_before_logout', () => {
    atlasMessages = [createDefaultAtlasWelcome()];
  });
  window.addEventListener('mashos_atlas_reset', () => {
    atlasMessages = [createDefaultAtlasWelcome()];
    atlasSideTabs = [];
    activeSideTabId = null;
    isSideTabOpen = false;
    lastSideFrameKey = '';
    (window as any).AtlasCtrl?.renderMessages?.();
    (window as any).AtlasCtrl?.renderSideTab?.();
  });
}

let isGenerating = false;
let currentAbortController: AbortController | null = null;
let atlasSideTabs: AtlasSideTab[] = [];
let activeSideTabId: string | null = null;
let isSideTabOpen = false;
let lastSideFrameKey = '';
let sideFrameWatchdog: number | null = null;
let sideNavMessageListener: ((ev: MessageEvent) => void) | null = null;
const sideTabLoadPromises = new Map<string, Promise<AtlasSideTab | null>>();
let complexSteps: string[] = [
  'Find and open https://en.wikipedia.org in ATLAS Side Tab',
  'Make a note of all its features in Home/Documents/Wikipedia_Features.md'
];

export const ATLAS_APP_MAPPING: Record<string, { id: string; name: string }> = {
  // Cloud Apps
  'photopea': { id: 'app_photopea', name: 'Photopea' },
  'app_photopea': { id: 'app_photopea', name: 'Photopea' },
  'instagram': { id: 'app_instagram', name: 'Instagram' },
  'app_instagram': { id: 'app_instagram', name: 'Instagram' },
  'youtube': { id: 'youtube', name: 'YouTube' },
  'app_youtube': { id: 'youtube', name: 'YouTube' },
  'gmail': { id: 'app_gmail', name: 'Gmail' },
  'github': { id: 'app_github', name: 'GitHub' },
  'wikipedia': { id: 'browser', name: 'Wikipedia' },
  // Games
  'chess': { id: 'chess', name: 'Chess Master' },
  'racer': { id: 'racer', name: 'Speed Racer' },
  'speed racer': { id: 'racer', name: 'Speed Racer' },
  'pingpong': { id: 'pingpong', name: 'Ping Pong' },
  'ping pong': { id: 'pingpong', name: 'Ping Pong' },
  'table tennis': { id: 'pingpong', name: 'Ping Pong' },
  'carrom': { id: 'carrom', name: 'Royal Carrom' },
  'minesweeper': { id: 'minesweeper', name: 'Minesweeper' },
  'solitaire': { id: 'solitaire', name: 'Klondike Solitaire' },
  'snake': { id: 'snake', name: 'Neon Snake' },
  'marvel card forge': { id: 'marvelcardforge', name: 'Marvel Card Forge' },
  'marvelcardforge': { id: 'marvelcardforge', name: 'Marvel Card Forge' },
  // Virtualization
  'virtualos': { id: 'virtualos', name: 'VirtualOS' },
  'virtual box': { id: 'virtualos', name: 'Virtual Box' },
  'parallels': { id: 'virtualos', name: 'Parallels Desktop' },
  'parallels desktop': { id: 'virtualos', name: 'Parallels Desktop' },
  // System & Productivity
  'atlas': { id: 'atlas', name: 'ATLAS AI' },
  'atlas ai': { id: 'atlas', name: 'ATLAS AI' },
  'gmaps': { id: 'maps', name: 'Maps' },
  'maps': { id: 'maps', name: 'Maps' },
  'google maps': { id: 'maps', name: 'Maps' },
  'maptiler': { id: 'maps', name: 'Maps' },
  'files': { id: 'files', name: 'Files' },
  'file manager': { id: 'files', name: 'Files' },
  'finder': { id: 'files', name: 'Files' },
  'explorer': { id: 'files', name: 'Files' },
  'terminal': { id: 'terminal', name: 'Terminal' },
  'shell': { id: 'terminal', name: 'Terminal' },
  'settings': { id: 'settings', name: 'Settings' },
  'preferences': { id: 'settings', name: 'Settings' },
  'code': { id: 'codeeditor', name: 'Code Studio' },
  'code studio': { id: 'codeeditor', name: 'Code Studio' },
  'codeeditor': { id: 'codeeditor', name: 'Code Studio' },
  'calculator': { id: 'calculator', name: 'Calculator' },
  'calc': { id: 'calculator', name: 'Calculator' },
  'paint': { id: 'paint', name: 'Paint Studio' },
  'notes': { id: 'notes', name: 'Notes' },
  'stickynotes': { id: 'stickynotes', name: 'Sticky Notes' },
  'sticky notes': { id: 'stickynotes', name: 'Sticky Notes' },
  'taskmanager': { id: 'taskmanager', name: 'Task Manager' },
  'task manager': { id: 'taskmanager', name: 'Task Manager' },
  'clock': { id: 'clock', name: 'Clock' },
  'timer': { id: 'clock', name: 'Clock' },
  'focustimer': { id: 'focustimer', name: 'Focus Timer' },
  'focus timer': { id: 'focustimer', name: 'Focus Timer' },
  'archive': { id: 'archivemanager', name: 'Archive Manager' },
  'archivemanager': { id: 'archivemanager', name: 'Archive Manager' },
  'diagnostics': { id: 'diagnostics', name: 'System Diagnostics' },
  'about': { id: 'settings', name: 'Settings (About MashOS)' },
  'contacts': { id: 'contacts', name: 'Contacts' },
  'calendar': { id: 'calendar', name: 'Calendar' },
  'docs': { id: 'docs', name: 'Docs' },
  'spreadsheets': { id: 'spreadsheets', name: 'Spreadsheets' },
  'slides': { id: 'slides', name: 'Slides' },
  'chat': { id: 'chat', name: 'Chat' },
  'messages': { id: 'chat', name: 'Chat' },
  'mashchat': { id: 'chat', name: 'Chat' },
  'browser': { id: 'browser', name: 'Wikipedia' },
  'mediaplayer': { id: 'mediaplayer', name: 'Media Player' },
  'media player': { id: 'mediaplayer', name: 'Media Player' },
  'music': { id: 'mediaplayer', name: 'Media Player' },
  'imageeditor': { id: 'imageeditor', name: 'Editor' },
  'image editor': { id: 'imageeditor', name: 'Editor' },
  'photo editor': { id: 'imageeditor', name: 'Editor' },
  'converter': { id: 'converter', name: 'Converter' },
  'file converter': { id: 'converter', name: 'Converter' },
  'board': { id: 'board', name: 'Board' },
  'whiteboard': { id: 'board', name: 'Board' },
  'automate': { id: 'automate', name: 'Automate' },
  'wireless': { id: 'wireless', name: 'Wireless' },
  'airdrop': { id: 'wireless', name: 'Wireless' },
  'develop': { id: 'develop', name: 'Develop' },
  'widgets store': { id: 'widgets_store', name: 'Widgets Store' },
  'widget store': { id: 'widgets_store', name: 'Widgets Store' },
  'widgets_store': { id: 'widgets_store', name: 'Widgets Store' },
  'camera': { id: 'camera', name: 'Camera' },
  'selfie': { id: 'camera', name: 'Camera' },
  'webcam': { id: 'camera', name: 'Camera' }
};

export function resolveAtlasAppTarget(nameOrId: string): { id: string; name: string } {
  const raw = (nameOrId || '').toLowerCase().trim();
  if (!raw || isInternalViewerApp(raw)) {
    return { id: '', name: '' };
  }
  const registry = ((window as any).MashCore?.apps?.registry || {}) as Record<string, AppDefinition>;
  if (raw && registry[raw] && !isInternalViewerApp(raw)) {
    return { id: raw, name: registry[raw].name };
  }
  if (ATLAS_APP_MAPPING[raw]) {
    const mapped = ATLAS_APP_MAPPING[raw];
    if (isInternalViewerApp(mapped.id)) return { id: '', name: '' };
    return { id: mapped.id, name: registry[mapped.id]?.name || mapped.name };
  }
  for (const [key, val] of Object.entries(ATLAS_APP_MAPPING)) {
    if (raw && raw.includes(key) && !isInternalViewerApp(val.id)) {
      return { id: val.id, name: registry[val.id]?.name || val.name };
    }
  }
  for (const appDef of Object.values(registry)) {
    if (isInternalViewerApp(appDef?.id)) continue;
    if (appDef?.name && appDef.name.toLowerCase().includes(raw) && raw.length >= 2) {
      return { id: appDef.id, name: appDef.name };
    }
  }
  return { id: raw, name: nameOrId };
}

export function getAtlasConversationContextForVoice(maxItems: number = 12): Array<{ role: 'user' | 'assistant'; content: string }> {
  return atlasMessages
    .filter(m => m.id !== 'msg-welcome' && typeof m.content === 'string' && m.content.trim().length > 0)
    .slice(-maxItems)
    .map(m => ({
      role: (m.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
      content: m.content.replace(/\[ACTION:[^\]]*\]?/g, '').trim().slice(0, 600)
    }));
}

let activeVoiceTurnIds: { user?: string; assistant?: string } = {};

export function resetAtlasVoiceTurnTracking() {
  activeVoiceTurnIds = {};
}

export function recordVoiceTranscriptTurn(role: 'user' | 'assistant', chunkOrText: string, isFinalTurn = false) {
  const incoming = (chunkOrText || '').replace(/\s+/g, ' ');
  if (!incoming.trim() && !isFinalTurn) return;

  if (role === 'user') {
    activeVoiceTurnIds.assistant = undefined;
    let existing = activeVoiceTurnIds.user
      ? atlasMessages.find(m => m.id === activeVoiceTurnIds.user)
      : undefined;
    if (!existing && incoming.trim()) {
      const msg: ExtendedAtlasMessage = {
        id: `voice-usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        content: incoming.trim(),
        streamingStats: '🎙️ Voice',
        timestamp: Date.now()
      };
      atlasMessages.push(msg);
      activeVoiceTurnIds.user = msg.id;
    } else if (existing && incoming) {
      const spacer = existing.content && !existing.content.endsWith(' ') && !incoming.startsWith(' ') ? ' ' : '';
      existing.content = `${existing.content}${spacer}${incoming.trimStart()}`.trim();
      existing.timestamp = Date.now();
    }
  } else {
    activeVoiceTurnIds.user = undefined;
    let existing = activeVoiceTurnIds.assistant
      ? atlasMessages.find(m => m.id === activeVoiceTurnIds.assistant)
      : undefined;
    if (!existing && incoming.trim()) {
      const msg: ExtendedAtlasMessage = {
        id: `voice-asst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        content: incoming.trim(),
        isStreaming: !isFinalTurn,
        streamingStats: '🎙️ Live Voice',
        timestamp: Date.now()
      };
      atlasMessages.push(msg);
      activeVoiceTurnIds.assistant = msg.id;
    } else if (existing) {
      if (incoming) {
        const spacer = existing.content && !existing.content.endsWith(' ') && !incoming.startsWith(' ') ? ' ' : '';
        existing.content = `${existing.content}${spacer}${incoming.trimStart()}`.trim();
      }
      if (isFinalTurn) {
        existing.isStreaming = false;
        existing.streamingStats = '🎙️ Live Voice';
        activeVoiceTurnIds.assistant = undefined;
      }
    }
  }

  if (atlasMessages.length > 80) {
    atlasMessages = [atlasMessages[0], ...atlasMessages.slice(-60)];
  }
  (window as any).AtlasCtrl?.renderMessages?.();
}

export function attachVoiceActionCard(action: AtlasActionItem) {
  let target = activeVoiceTurnIds.assistant
    ? atlasMessages.find(m => m.id === activeVoiceTurnIds.assistant)
    : undefined;
  if (!target) {
    const msg: ExtendedAtlasMessage = {
      id: `voice-asst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'assistant',
      content: '',
      isStreaming: true,
      streamingStats: '🎙️ Live Voice',
      actions: [action],
      timestamp: Date.now()
    };
    atlasMessages.push(msg);
    activeVoiceTurnIds.assistant = msg.id;
  } else {
    target.actions = [...(target.actions || []), action];
  }
  (window as any).AtlasCtrl?.renderMessages?.();
}

async function fetchAtlasWithAuth(url: string, init: RequestInit): Promise<Response> {
  const buildHeaders = async (forceRefresh: boolean): Promise<Record<string, string>> => {
    const idToken = await getFirebaseIdToken(forceRefresh);
    const base = (init.headers && typeof init.headers === 'object' && !Array.isArray(init.headers))
      ? (init.headers as Record<string, string>)
      : {};
    return {
      ...base,
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
    };
  };

  let resp = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: await buildHeaders(false)
  });
  if (resp.status === 401 && !init.signal?.aborted) {
    await establishServerProxySession().catch(() => {});
    const refreshedHeaders = await buildHeaders(true);
    resp = await fetch(url, {
      ...init,
      credentials: 'include',
      headers: refreshedHeaders
    });
  }
  return resp;
}

function escapeRegExpAtlas(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Action Execution Engine
export const AtlasActionEngine = {
  applySettings(theme?: string, wallpaper?: string, iconSize?: string): AtlasActionItem {
    let details = '';
    appChangeTracker.runWithApp('atlas', () => {
      if (theme) {
        settings.applyTheme(theme);
        details += `Theme: ${theme.toUpperCase()} `;
      }
      if (wallpaper && isSafeImageUrl(wallpaper)) {
        settings.applyWallpaper(wallpaper);
        details += `Wallpaper updated `;
      } else if (wallpaper) {
        details += `Blocked unsafe wallpaper URL `;
      }
      if (iconSize && ['small', 'medium', 'large'].includes(iconSize)) {
        settings.applyIconSize(iconSize as any);
        details += `Icon scale: ${iconSize} `;
      }
    });

    return {
      type: 'settings',
      icon: 'palette',
      title: 'Settings Applied',
      details,
      btnLabel: 'Open Settings',
      btnPayload: { kind: 'openApp', arg: 'settings' }
    };
  },

  manageWindow(cmd: string, target?: string): AtlasActionItem {
    const wm = (window as any).MashCore?.wm;
    const cleanCmd = (cmd || '').toLowerCase().trim();
    const resolvedTarget = target ? resolveAtlasAppTarget(target).id : undefined;
    const activeId = resolvedTarget || wm?.getFocusedWindow?.()?.id || wm?.activeWindow?.id;

    if (cleanCmd === 'closeall' || cleanCmd === 'close_all' || cleanCmd.includes('close all')) {
      wm?.closeAll?.();
      return {
        type: 'window',
        icon: 'x-circle',
        title: 'Closed All Windows',
        details: 'Terminated active window processes'
      };
    }

    if (cleanCmd === 'close' || cleanCmd === 'close_window' || cleanCmd === 'close_tab') {
      if (!target || target.toLowerCase() === 'current' || target.toLowerCase() === 'this') {
        const focusedId = wm?.getFocusedWindow?.()?.id || wm?.activeWindow?.id;
        const browserCtrl = (window as any).MashBrowserCtrl;
        const bTabs = browserCtrl?.getTabs?.() || [];
        if (focusedId === 'browser' && bTabs.length > 1) {
          browserCtrl.closeActiveTab();
          return {
            type: 'window',
            icon: 'x-circle',
            title: 'Closed Browser Tab',
            details: 'Closed the active browser tab'
          };
        }
        if (focusedId) {
          wm?.close?.(focusedId);
          return {
            type: 'window',
            icon: 'x-circle',
            title: `Closed ${focusedId}`,
            details: 'Permanently closed window'
          };
        }
      } else if (activeId) {
        wm?.close?.(activeId);
        return {
          type: 'window',
          icon: 'x-circle',
          title: `Closed ${activeId}`,
          details: 'Permanently closed window'
        };
      }
      return {
        type: 'window',
        icon: 'x-circle',
        title: 'Close Window',
        details: 'No matching open window found'
      };
    }

    if (cleanCmd === 'tile' || cleanCmd.includes('tile')) {
      wm?.tileWindows?.();
      return {
        type: 'window',
        icon: 'layout-grid',
        title: 'Tiled Windows',
        details: 'Arranged visible applications side-by-side',
        btnLabel: 'Tile Again',
        btnPayload: { kind: 'wm', arg: 'tileWindows' }
      };
    }

    if (cleanCmd === 'minall' || cleanCmd === 'minimize_all' || cleanCmd === 'minimizeall' || cleanCmd.includes('minimize all') || cleanCmd === 'hide all') {
      wm?.minimizeAll?.();
      return {
        type: 'window',
        icon: 'minimize-2',
        title: 'Minimized All Windows',
        details: 'Cleared workspace for desktop view',
        btnLabel: 'Restore All',
        btnPayload: { kind: 'wm', arg: 'restoreAll' }
      };
    }

    if (cleanCmd === 'minimize' && activeId) {
      wm?.minimize?.(activeId);
      return {
        type: 'window',
        icon: 'minimize-2',
        title: `Minimized ${activeId}`,
        details: 'Minimized window to taskbar'
      };
    }

    if (cleanCmd === 'maximize' && activeId) {
      wm?.maximize?.(activeId);
      return {
        type: 'window',
        icon: 'maximize-2',
        title: `Toggled Maximize`,
        details: activeId
      };
    }

    if (cleanCmd === 'restoreall' || cleanCmd.includes('restore')) {
      wm?.restoreAll?.();
      return {
        type: 'window',
        icon: 'maximize-2',
        title: 'Restored Windows',
        details: 'Brought all minimized windows back into view'
      };
    }

    if (cleanCmd === 'cascade' || cleanCmd.includes('cascade')) {
      wm?.cascadeWindows?.();
      return {
        type: 'window',
        icon: 'layers',
        title: 'Cascaded Windows',
        details: 'Arranged windows in diagonal cascade',
        btnLabel: 'Cascade',
        btnPayload: { kind: 'wm', arg: 'cascadeWindows' }
      };
    }

    if (cleanCmd === 'toggle_overview' || cleanCmd === 'overview' || cleanCmd === 'task_view') {
      wm?.toggleOverview?.();
      return {
        type: 'window',
        icon: 'layout-grid',
        title: 'Toggled Task View',
        details: 'Switched workspace overview'
      };
    }

    if (cleanCmd === 'show_desktop') {
      wm?.showDesktop?.();
      return {
        type: 'window',
        icon: 'monitor',
        title: 'Show Desktop',
        details: 'Toggled desktop visibility'
      };
    }

    if (cleanCmd.includes('left')) {
      const app = activeId || 'atlas';
      wm?.snapLeft?.(app);
      return {
        type: 'window',
        icon: 'arrow-left-to-line',
        title: 'Snapped Left',
        details: `Arranged ${app} on left split`
      };
    }

    if (cleanCmd.includes('right')) {
      const app = activeId || 'atlas';
      wm?.snapRight?.(app);
      return {
        type: 'window',
        icon: 'arrow-right-to-line',
        title: 'Snapped Right',
        details: `Arranged ${app} on right split`
      };
    }

    return {
      type: 'window',
      icon: 'layout',
      title: 'Window Action Executed',
      details: cleanCmd
    };
  },

  async manageProcess(action: string, pidStr: string): Promise<AtlasActionItem> {
    const pid = parseInt(pidStr, 10);
    if (isNaN(pid)) {
      return {
        type: 'process',
        icon: 'alert-triangle',
        title: 'Process Management',
        details: `Invalid PID: ${pidStr}`
      };
    }

    const confirmed = await osConfirm({
      title: 'Confirm Process Termination',
      message: `ATLAS requested to terminate process PID ${pid}. Proceed?`,
      confirmText: 'Terminate',
      cancelText: 'Cancel',
      danger: true
    });
    if (!confirmed) {
      return {
        type: 'process',
        icon: 'shield',
        title: `Termination Cancelled (PID ${pid})`,
        details: 'User declined process termination'
      };
    }

    const success = processManager.killProcess(pid);
    if (success) {
      return {
        type: 'process',
        icon: 'activity',
        title: `Process ${pid} Terminated`,
        details: `SIGTERM signal sent and verified`,
        btnLabel: 'View Processes',
        btnPayload: { kind: 'openApp', arg: 'terminal' }
      };
    } else {
      return {
        type: 'process',
        icon: 'shield-alert',
        title: `Process ${pid} Protected`,
        details: `Kernel protected service or PID not found`
      };
    }
  },

  async executeCommand(cmd: string): Promise<AtlasActionItem> {
    const proc = processManager.spawnBackgroundProcess(cmd.split(' ')[0] || 'cmd');
    let output = '';
    try {
      const res = await shellEngine.execute(cmd, 'Home');
      output = res.output || res.error || 'Execution finished (no output).';
    } finally {
      processManager.completeProcess(proc.pid);
    }

    return {
      type: 'command',
      icon: 'terminal',
      title: `$ ${cmd}`,
      details: output.split('\n').slice(0, 3).join(' | ').substring(0, 120),
      btnLabel: 'Terminal',
      btnPayload: { kind: 'openApp', arg: 'terminal' }
    };
  },

  createFile(path: string, content: string): AtlasActionItem {
    let cleanPath = path.trim();
    if (!cleanPath.startsWith('Home/')) {
      cleanPath = `Home/Documents/${cleanPath.replace(/^\/+/, '')}`;
    }
    appChangeTracker.runWithApp('atlas', () => {
      filesystem.createFile(cleanPath, content);
    });
    (window as any).MashUI?.renderDesktopShortcuts?.();
    (window as any).MashFilesUI?.refresh?.();

    const fileName = cleanPath.split('/').pop() || cleanPath;

    return {
      type: 'file_created',
      icon: 'file-plus',
      title: `Created "${fileName}"`,
      details: cleanPath,
      btnLabel: 'View in Files',
      btnPayload: { kind: 'focusFiles', arg: cleanPath.substring(0, cleanPath.lastIndexOf('/')) }
    };
  },

  async deleteFile(path: string): Promise<AtlasActionItem> {
    let cleanPath = path.trim();
    if (!cleanPath.startsWith('Home/')) {
      cleanPath = `Home/Documents/${cleanPath.replace(/^\/+/, '')}`;
    }

    const confirmed = await osConfirm({
      title: 'Confirm File Deletion',
      message: `ATLAS requested to delete "${cleanPath}". Move to Trash?`,
      confirmText: 'Delete',
      cancelText: 'Keep',
      danger: true
    });
    if (!confirmed) {
      return {
        type: 'file_deleted',
        icon: 'shield',
        title: `Deletion Cancelled`,
        details: `Kept ${cleanPath}`
      };
    }

    await appChangeTracker.runWithAppAsync('atlas', async () => {
      await filesystem.deleteItemAndSync(cleanPath, true);
    });
    (window as any).MashUI?.renderDesktopShortcuts?.();
    (window as any).MashFilesUI?.refresh?.();

    return {
      type: 'file_deleted',
      icon: 'trash-2',
      title: `Deleted "${cleanPath.split('/').pop()}"`,
      details: `Moved to Trash from ${cleanPath}`
    };
  },

  moveFile(src: string, destDir: string): AtlasActionItem {
    const node = filesystem.getNode(src);
    if (node) {
      const content = node.type === 'file' ? (node.content || '') : '';
      appChangeTracker.runWithApp('atlas', () => {
        filesystem.createFile(`${destDir}/${node.name}`, content);
        filesystem.deleteNode(src);
      });
      (window as any).MashUI?.renderDesktopShortcuts?.();
      (window as any).MashFilesUI?.refresh?.();

      return {
        type: 'file_moved',
        icon: 'folder-input',
        title: `Moved "${node.name}"`,
        details: `Transferred to ${destDir}`,
        btnLabel: 'Open Folder',
        btnPayload: { kind: 'focusFiles', arg: destDir }
      };
    }

    return {
      type: 'file_moved',
      icon: 'alert-triangle',
      title: 'Move File',
      details: `Source '${src}' not found`
    };
  },

  copyFile(src: string, destDir: string): AtlasActionItem {
    const node = filesystem.getNode(src);
    if (node) {
      const content = node.type === 'file' ? (node.content || '') : '';
      appChangeTracker.runWithApp('atlas', () => {
        filesystem.createFile(`${destDir}/${node.name}`, content);
      });
      (window as any).MashUI?.renderDesktopShortcuts?.();
      (window as any).MashFilesUI?.refresh?.();

      return {
        type: 'file_copied',
        icon: 'copy',
        title: `Copied "${node.name}"`,
        details: `Saved copy to ${destDir}`,
        btnLabel: 'Open Folder',
        btnPayload: { kind: 'focusFiles', arg: destDir }
      };
    }

    return {
      type: 'file_copied',
      icon: 'alert-triangle',
      title: 'Copy File',
      details: `Source '${src}' not found`
    };
  },

  openCode(filename: string, content: string, path?: string): AtlasActionItem {
    const targetPath = path || `Home/Documents/${filename}`;
    appChangeTracker.runWithApp('atlas', () => {
      filesystem.createFile(targetPath, content);
    });
    (window as any).MashCore?.apps?.open('codeeditor');

    setTimeout(() => {
      if ((window as any).MashCodeCtrl && (window as any).MashCodeCtrl.loadFile) {
        (window as any).MashCodeCtrl.loadFile(targetPath, filename);
      }
    }, 200);

    return {
      type: 'code',
      icon: 'code-xml',
      title: `Generated "${filename}"`,
      details: `Saved to ${targetPath} and loaded in Code Studio`,
      btnLabel: 'Focus Code Studio',
      btnPayload: { kind: 'openApp', arg: 'codeeditor' }
    };
  },

  createNote(title: string, content: string, path?: string): AtlasActionItem {
    let cleanTitle = title.trim();
    if (!cleanTitle.includes('.')) cleanTitle += '.md';
    const targetPath = path || `Home/Documents/${cleanTitle}`;
    appChangeTracker.runWithApp('atlas', () => {
      filesystem.createFile(targetPath, content);
    });
    (window as any)._activeOpenFile = {
      name: cleanTitle,
      path: targetPath,
      content: content
    };
    (window as any).MashCore?.apps?.open('notes');

    setTimeout(() => {
      if ((window as any).MashEditCtrl?.loadNote) {
        (window as any).MashEditCtrl.loadNote(cleanTitle, content, targetPath);
      } else {
        const textarea = document.getElementById('note-textarea') as HTMLTextAreaElement | null;
        const nameInput = document.getElementById('note-filename-input') as HTMLInputElement | null;
        if (textarea) textarea.value = content;
        if (nameInput) nameInput.value = cleanTitle;
        (window as any).MashEditCtrl?.updateStats?.(textarea);
      }
    }, 250);

    return {
      type: 'note',
      icon: 'file-text',
      title: `Created Note: "${cleanTitle}"`,
      details: `Saved to ${targetPath} & loaded into Notes`,
      btnLabel: 'Focus Notes',
      btnPayload: { kind: 'openApp', arg: 'notes' }
    };
  },

  openWebsiteInSideTab(options: { url?: string; query?: string }): AtlasActionItem {
    const rawUrl = (options.url || '').trim();
    const rawQuery = (options.query || '').trim();

    let targetUrl = '';
    if (rawUrl) {
      targetUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
      if (!isSafeHttpUrl(targetUrl)) {
        return {
          type: 'browse',
          icon: 'shield-alert',
          title: 'Blocked Unsafe URL',
          details: targetUrl
        };
      }
    }

    const tabId = `side-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let domain = '';
    if (targetUrl) {
      try {
        domain = new URL(targetUrl).hostname.replace(/^www\./i, '');
      } catch {
        domain = targetUrl;
      }
    }

    const newTab: AtlasSideTab = {
      id: tabId,
      title: domain || rawQuery || 'Opening Website...',
      url: targetUrl,
      query: rawQuery || undefined,
      domain,
      loading: true,
      navSeq: 1,
      history: targetUrl ? [targetUrl] : [],
      historyIndex: targetUrl ? 0 : -1
    };

    atlasSideTabs.push(newTab);
    if (atlasSideTabs.length > 10) {
      atlasSideTabs.shift();
    }
    activeSideTabId = tabId;
    isSideTabOpen = true;
    lastSideFrameKey = '';
    (window as any).AtlasCtrl?.renderSideTab?.();

    const loadPromise: Promise<AtlasSideTab | null> = (async () => {
      try {
        await establishServerProxySession();

        const resp = await fetchAtlasWithAuth('/api/atlas/web', {
          method: 'POST',
          body: JSON.stringify({
            ...(targetUrl ? { url: targetUrl } : {}),
            ...(rawQuery ? { query: rawQuery } : {})
          })
        });
        const data = await resp.json().catch(() => ({}));
        const tabRef = atlasSideTabs.find(t => t.id === tabId);
        if (!tabRef) return null;

        if (!resp.ok || data.error || !data.url) {
          tabRef.loading = false;
          tabRef.error = data.error || `Could not open website (HTTP ${resp.status})`;
          tabRef.title = domain || rawQuery || 'Load Error';
        } else {
          const resolved = isSafeHttpUrl(data.url) ? data.url : targetUrl;
          tabRef.error = undefined;
          tabRef.url = resolved;
          tabRef.domain = typeof data.domain === 'string' && data.domain ? data.domain : domain;
          tabRef.title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : (tabRef.domain || rawQuery || 'Website');
          tabRef.model = typeof data.model === 'string' ? data.model : undefined;
          if (resolved && tabRef.history[tabRef.historyIndex] !== resolved) {
            tabRef.history = [resolved];
            tabRef.historyIndex = 0;
            tabRef.navSeq += 1;
          }
          // Keep loading = true while iframe loads unless URL was already same
          tabRef.loading = !!resolved;
        }
        return tabRef;
      } catch (err: any) {
        const tabRef = atlasSideTabs.find(t => t.id === tabId);
        if (tabRef) {
          tabRef.loading = false;
          tabRef.error = err?.message || 'Unable to open website in ATLAS Side Tab.';
          return tabRef;
        }
        return null;
      } finally {
        sideTabLoadPromises.delete(tabId);
        (window as any).AtlasCtrl?.renderSideTab?.();
      }
    })();

    sideTabLoadPromises.set(tabId, loadPromise);

    return {
      type: 'browse',
      icon: 'panel-right',
      title: targetUrl ? `Opened ${domain || targetUrl} in Side Tab` : `Opening "${rawQuery}" in Side Tab`,
      details: targetUrl || `Finding website via Gemini API: ${rawQuery}`,
      btnLabel: 'Show Side Tab',
      btnPayload: { kind: 'openSideTab', arg: tabId }
    };
  },

  browseUrl(urlOrQuery: string): AtlasActionItem {
    const raw = (urlOrQuery || '').trim();
    const looksLikeUrl = /^https?:\/\//i.test(raw) || (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}(:\d+)?([/?#].*)?$/i.test(raw) && !/\s/.test(raw));
    if (looksLikeUrl) {
      return this.openWebsiteInSideTab({ url: raw });
    }
    return this.openWebsiteInSideTab({ query: raw });
  },

  openApp(nameOrId: string): AtlasActionItem {
    const { id: appId, name: appName } = resolveAtlasAppTarget(nameOrId);
    if (!appId || isInternalViewerApp(appId)) {
      return {
        type: 'system',
        icon: 'ban',
        title: 'App unavailable',
        details: 'That internal app cannot be launched directly.'
      };
    }

    (window as any).MashCore?.apps?.open(appId);

    return {
      type: 'app_opened',
      icon: 'external-link',
      title: `Launched ${appName}`,
      details: `Window opened in MashOS`,
      btnLabel: `Focus ${appName}`,
      btnPayload: { kind: 'openApp', arg: appId }
    };
  },

  closeAppOrTab(target?: string): AtlasActionItem {
    return this.manageWindow('close', target);
  },

  switchLauncher(mode: 'default' | 'win11' | 'macos'): AtlasActionItem {
    const m = mode === 'win11' || mode === 'macos' ? mode : 'default';
    appChangeTracker.runWithApp('atlas', () => {
      const lm = (window as any).MashLauncherTheme || (window as any).MashLauncherMgr;
      lm?.setLauncher?.(m, false);
    });
    return {
      type: 'system',
      icon: 'layout',
      title: `Switched Launcher to ${m === 'win11' ? 'Windows 11' : m === 'macos' ? 'macOS' : 'MashOS Default'}`,
      details: 'Desktop shell updated'
    };
  },

  switchWorkspace(num: number): AtlasActionItem {
    const ws = Math.max(1, Math.min(4, Math.round(num || 1)));
    (window as any).MashCore?.wm?.switchWorkspace?.(ws);
    return {
      type: 'window',
      icon: 'layers',
      title: `Workspace ${ws}`,
      details: `Switched to Virtual Desktop ${ws}`
    };
  },

  controlMedia(action: string, volume?: number): AtlasActionItem {
    const mediaCtrl = (window as any).MashMediaCtrl;
    const act = (action || '').toLowerCase();
    appChangeTracker.runWithApp('atlas', () => {
      if (act === 'play' || act === 'pause' || act === 'toggle') {
        mediaCtrl?.togglePlay?.();
      } else if (act === 'next') {
        mediaCtrl?.next?.();
      } else if (act === 'prev' || act === 'previous') {
        mediaCtrl?.prev?.();
      } else if (act === 'mute') {
        if (!soundSystem.getPlaybackState().isMuted) soundSystem.toggleMute();
      } else if (act === 'unmute') {
        if (soundSystem.getPlaybackState().isMuted) soundSystem.toggleMute();
      } else if (act === 'volume' && typeof volume === 'number') {
        soundSystem.setVolume(Math.max(0, Math.min(100, volume)) / 100);
      }
    });
    return {
      type: 'media',
      icon: 'volume-2',
      title: `Media: ${action || 'updated'}`,
      details: typeof volume === 'number' ? `Volume: ${volume}%` : 'Executed media control'
    };
  },

  openExistingFile(path: string): AtlasActionItem {
    const cleanPath = path.startsWith('Home/') ? path : `Home/Documents/${path.replace(/^\/+/, '')}`;
    const exists = Boolean(filesystem.getNode(cleanPath));
    if (exists) void openFileInApp(cleanPath);
    return {
      type: 'file_created',
      icon: 'file-text',
      title: exists ? `Opened "${cleanPath.split('/').pop()}"` : 'Open File',
      details: exists ? cleanPath : `Could not find ${cleanPath}`
    };
  },

  systemAction(action: string): AtlasActionItem {
    const act = (action || '').toLowerCase();
    appChangeTracker.runWithApp('atlas', () => {
      if (act === 'lock') lockScreenManager?.lock?.();
      else if (act === 'night_light') ((window as any).MashLauncherTheme || (window as any).MashLauncherMgr)?.toggleNightLight?.();
      else if (act === 'spotlight') (window as any).MashSpotlight?.open?.();
      else if (act === 'start_menu') (window as any).MashUI?.toggleStartMenu?.();
      else if (act === 'task_view' || act === 'overview') (window as any).MashCore?.wm?.toggleOverview?.();
      else if (act === 'show_desktop') (window as any).MashCore?.wm?.showDesktop?.();
    });
    return {
      type: 'system',
      icon: 'power',
      title: `System: ${action}`,
      details: 'Executed OS system command'
    };
  },

  async pointerMove(opts: PointerTargetOptions): Promise<AtlasActionItem> {
    const res = await atlasPointer.moveTo(opts);
    return {
      type: 'pointer',
      icon: 'mouse-pointer-2',
      title: res.success ? `Pointer Moved -> ${res.label}` : 'Pointer Move Failed',
      details: res.success ? `Positioned at (${res.x}, ${res.y})` : (res.error || 'Target not found')
    };
  },

  async pointerClick(opts: PointerTargetOptions): Promise<AtlasActionItem> {
    const res = await atlasPointer.click(opts);
    return {
      type: 'pointer',
      icon: 'mouse-pointer-click',
      title: res.success ? `Clicked "${res.clicked}"` : 'Pointer Click Failed',
      details: res.success ? `${res.button} click at (${res.x}, ${res.y})` : (res.error || 'Target not found')
    };
  },

  async pointerType(opts: PointerTargetOptions & { text: string; clearFirst?: boolean; pressEnter?: boolean }): Promise<AtlasActionItem> {
    const res = await atlasPointer.typeText(opts);
    return {
      type: 'pointer',
      icon: 'keyboard',
      title: res.success ? `Typed into "${res.target}"` : 'Type Action Failed',
      details: res.success ? `"${res.typed.slice(0, 40)}"` : (res.error || 'Input not editable')
    };
  },

  async pointerScroll(opts: { direction: string; amount?: number; target?: string; ref?: number }): Promise<AtlasActionItem> {
    const res = await atlasPointer.scroll(opts);
    return {
      type: 'pointer',
      icon: 'chevrons-up-down',
      title: `Scrolled ${res.direction}`,
      details: `Scrolled by ${res.scrolledBy}px`
    };
  },

  async pointerDrag(opts: Parameters<typeof atlasPointer.drag>[0]): Promise<AtlasActionItem> {
    const res = await atlasPointer.drag(opts);
    return {
      type: 'pointer',
      icon: 'move',
      title: res.success ? 'Dragged Element' : 'Drag Failed',
      details: res.success ? `(${res.from.x},${res.from.y}) -> (${res.to.x},${res.to.y})` : (res.error || 'Invalid drag coordinates')
    };
  },

  pointerPressKey(key: string): AtlasActionItem {
    const res = atlasPointer.pressKey(key);
    return {
      type: 'pointer',
      icon: 'keyboard',
      title: `Pressed "${res.key}"`,
      details: 'Dispatched keyboard event'
    };
  },

  captureLiveScreenForAI(): { textSummary: string; imageBase64: string | null } {
    const snap = atlasPointer.inspectScreen(70);
    const imageBase64 = atlasPointer.captureScreenJpegBase64(snap);
    const winSummary = snap.windows.length > 0
      ? snap.windows.map(w => `${w.name}[id=${w.id}, focused=${w.focused}, min=${w.minimized}, rect=(${w.x},${w.y},${w.w}x${w.h})]${w.visibleText ? ` text="${w.visibleText.slice(0, 180)}"` : ''}`).join('\n  ')
      : 'None (empty desktop)';
    const elemsSummary = snap.interactiveElements
      .slice(0, 60)
      .map(e => `#${e.ref} "${e.label}" (${e.type} @ ${e.region}) at (${e.x},${e.y})`)
      .join('\n  ');
    const textSummary = `LIVE SCREEN STATE (${snap.viewport.width}x${snap.viewport.height}, theme=${snap.theme}, launcher=${snap.launcherMode}, overlay=${snap.activeOverlay || 'none'}):\nWindows (front-to-back):\n  ${winSummary}\nInteractive Screen Elements (use ref or target label with pointer tags):\n  ${elemsSummary || 'None'}`;
    return { textSummary, imageBase64 };
  }
};

function formatMarkdown(content: string, isStreaming: boolean): string {
  // Strip unfinished or finished action tags
  let clean = content
    .replace(/\[ACTION:[^\]]*\]?/g, '')
    .replace(/\[\/ACTION:[^\]]*\]?/g, '');

  const linkTokens: string[] = [];
  clean = clean.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (full, label, rawUrl) => {
    if (!isSafeHttpUrl(rawUrl)) return full;
    const idx = linkTokens.length;
    linkTokens.push(
      `<button type="button" data-atlas-web-url="${escapeHTML(rawUrl)}" onclick="window.AtlasCtrl.openInSideTab(this.dataset.atlasWebUrl)" class="text-indigo-300 hover:text-indigo-200 underline decoration-indigo-400/60 underline-offset-2 cursor-pointer text-left">${escapeHTML(label)}</button>`
    );
    return `@@MASH_LINK_${idx}@@`;
  });

  let formatted = escapeHTML(clean)
    .replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, '<pre class="bg-slate-950 p-3 my-2 rounded-xl border border-slate-800 text-[11px] font-mono overflow-x-auto text-emerald-300 leading-relaxed">$2</pre>')
    .replace(/^### (.*?)$/gm, '<h4 class="text-xs font-bold text-white mt-2 mb-1">$1</h4>')
    .replace(/^## (.*?)$/gm, '<h3 class="text-[13px] font-bold text-indigo-200 mt-2.5 mb-1">$1</h3>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code class="px-1.5 py-0.5 rounded bg-slate-900 font-mono text-[11px] text-pink-300">$1</code>')
    .replace(/\n\n/g, '<div class="h-2"></div>')
    .replace(/\n/g, '<br/>');

  formatted = formatted.replace(/@@MASH_LINK_(\d+)@@/g, (_m, idxStr) => linkTokens[Number(idxStr)] || '');

  if (isStreaming) {
    formatted += `<span class="atlas-streaming-cursor inline-block w-1.5 h-3.5 ml-1 bg-gradient-to-r from-indigo-400 to-purple-400 rounded-xs animate-pulse align-middle"></span>`;
  }

  return formatted;
}

export const atlasApp: AppDefinition = {
  id: 'atlas',
  name: 'ATLAS AI',
  icon: 'sparkles',
  width: '1040px',
  height: '660px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-900 text-gray-100 font-sans overflow-hidden" id="mash-atlas-app">
        <!-- Header -->
        <div class="px-4 py-3 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between backdrop-blur-md select-none shrink-0">
          <div class="flex items-center space-x-3">
            <div class="w-8 h-8 rounded-xl bg-gradient-to-tr from-indigo-500 via-purple-500 to-pink-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <i data-lucide="sparkles" class="w-4 h-4 text-white"></i>
            </div>
            <div>
              <div class="flex items-center space-x-2">
                <span class="font-bold text-sm tracking-wide text-white">ATLAS AI</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                  <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                  Streaming Response Engine • Built-in Gemini Web Side Tab
                </span>
              </div>
              <p class="text-[11px] text-slate-400">Controls windows, settings, files, processes, coding studio, notes, and opens websites in-app</p>
            </div>
          </div>

          <div class="flex items-center space-x-2">
            <button id="atlas-sidetab-toggle-btn" onclick="window.AtlasCtrl.toggleSideTab()" title="Toggle Gemini Web Side Tab"
              class="hidden px-2.5 py-1.5 rounded-lg text-xs bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 transition cursor-pointer flex items-center space-x-1.5">
              <i data-lucide="panel-right" class="w-3.5 h-3.5"></i>
              <span id="atlas-sidetab-toggle-label">Web Tab</span>
            </button>
            <button id="atlas-task-planner-btn" onclick="window.AtlasCtrl.toggleComplexTaskPanel()" title="Multi-Step Task Planner"
              class="px-2.5 py-1.5 rounded-lg text-xs bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 hover:text-white border border-indigo-500/40 transition cursor-pointer flex items-center space-x-1.5">
              <i data-lucide="list-ordered" class="w-3.5 h-3.5"></i>
              <span class="font-medium">Complex Task (+Steps)</span>
            </button>
            <button id="atlas-stop-btn" onclick="window.AtlasCtrl.stopGeneration()" title="Stop Generation"
              class="hidden px-2.5 py-1.5 rounded-lg text-xs bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 transition cursor-pointer flex items-center space-x-1.5">
              <i data-lucide="square" class="w-3 h-3 fill-current"></i>
              <span>Stop</span>
            </button>
            <button onclick="window.AtlasCtrl.clearChat()" title="Clear conversation"
              class="px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer flex items-center space-x-1.5">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              <span>Clear</span>
            </button>
          </div>
        </div>

        <!-- Complex Task / Multi-Step Planner (Collapsible) -->
        <div id="atlas-complex-task-panel" class="hidden border-b border-indigo-900/60 bg-slate-950/95 p-3.5 backdrop-blur-md transition-all shadow-inner">
          <div class="flex items-center justify-between mb-2.5">
            <div class="flex items-center space-x-2.5">
              <div class="w-7 h-7 rounded-lg bg-gradient-to-tr from-indigo-500 to-purple-600 flex items-center justify-center text-white shadow-sm">
                <i data-lucide="layers" class="w-4 h-4"></i>
              </div>
              <div>
                <div class="flex items-center space-x-2">
                  <span class="text-xs font-bold text-white tracking-wide">Multi-Step Autonomous Task Planner</span>
                  <span class="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-mono">Sequential Engine</span>
                </div>
                <p class="text-[10px] text-slate-400">Add custom sequential steps. ATLAS executes each step in exact order without missing any.</p>
              </div>
            </div>
            
            <div class="flex items-center space-x-1.5">
              <button onclick="window.AtlasCtrl.loadWorkflowTemplate('web_research')"
                class="text-[10px] px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition cursor-pointer flex items-center gap-1">
                <span>🌐 Web + Note Preset</span>
              </button>
              <button onclick="window.AtlasCtrl.loadWorkflowTemplate('workspace_setup')"
                class="text-[10px] px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition cursor-pointer flex items-center gap-1">
                <span>💻 Dev Setup</span>
              </button>
              <button onclick="window.AtlasCtrl.toggleComplexTaskPanel(false)" class="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition cursor-pointer">
                <i data-lucide="x" class="w-4 h-4"></i>
              </button>
            </div>
          </div>

          <!-- Dynamic Steps List -->
          <div id="atlas-steps-container" class="space-y-2 mb-3 max-h-52 overflow-y-auto pr-1">
            <!-- Populated dynamically via AtlasCtrl.renderStepInputs() -->
          </div>

          <div class="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs">
            <button type="button" onclick="window.AtlasCtrl.addStepInput()"
              class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition cursor-pointer flex items-center space-x-1 border border-slate-700 font-medium">
              <i data-lucide="plus" class="w-3.5 h-3.5 text-indigo-400"></i>
              <span>+ Add Step</span>
            </button>

            <div class="flex items-center space-x-2">
              <button type="button" onclick="window.AtlasCtrl.resetSteps()"
                class="px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition cursor-pointer">
                Reset
              </button>
              <button type="button" onclick="window.AtlasCtrl.runComplexWorkflow()"
                class="px-3.5 py-1.5 bg-gradient-to-r from-indigo-500 via-purple-600 to-pink-600 hover:from-indigo-600 hover:to-pink-700 text-white rounded-lg font-semibold flex items-center space-x-1.5 transition shadow-md shadow-indigo-500/20 cursor-pointer">
                <i data-lucide="play" class="w-3.5 h-3.5 fill-current"></i>
                <span id="atlas-run-steps-label">Execute All Steps</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Split Workspace: Chat Left + Gemini Web Side Tab Right -->
        <div class="flex-1 flex min-h-0 overflow-hidden">
          <div class="flex-1 flex flex-col min-w-0 min-h-0">
            <!-- Chat History Area -->
            <div id="atlas-messages-container" class="flex-1 overflow-y-auto p-4 space-y-4">
              <!-- Populated dynamically -->
            </div>

            <!-- Quick Prompts Pill Bar -->
            <div class="px-4 py-2 border-t border-slate-800/80 bg-slate-950/40 flex items-center space-x-2 overflow-x-auto text-[11px] shrink-0">
              <span class="text-slate-400 shrink-0 font-medium">Quick actions:</span>
              <button onclick="window.AtlasCtrl.toggleComplexTaskPanel(true)"
                class="px-2.5 py-1 rounded-full bg-gradient-to-r from-indigo-900 via-purple-900 to-indigo-950 hover:from-indigo-800 hover:to-purple-800 text-indigo-200 border border-indigo-500/50 transition whitespace-nowrap cursor-pointer flex items-center space-x-1.5 shadow-sm">
                <i data-lucide="list-ordered" class="w-3 h-3 text-indigo-300"></i>
                <span class="font-medium">⚡ Complex Task (+Add Step)</span>
              </button>
              <button onclick="window.AtlasCtrl.sendPrompt('Find the official Python documentation website and open it')"
                class="px-2.5 py-1 rounded-full bg-sky-950/80 hover:bg-sky-900 text-sky-300 hover:text-white transition whitespace-nowrap cursor-pointer border border-sky-700/50 flex items-center space-x-1">
                <span>🌐 Find & Open Website</span>
              </button>
              <button onclick="window.AtlasCtrl.sendPrompt('Open https://en.wikipedia.org and then make a note of all its features')"
                class="px-2.5 py-1 rounded-full bg-indigo-950/70 hover:bg-indigo-900/90 text-indigo-300 hover:text-white transition whitespace-nowrap cursor-pointer border border-indigo-700/50 flex items-center space-x-1">
                <span>📝 Side Tab + Feature Notes</span>
              </button>
              <button onclick="window.AtlasCtrl.sendPrompt('Tile all open windows')"
                class="px-2.5 py-1 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white transition whitespace-nowrap cursor-pointer border border-slate-700/50 flex items-center space-x-1">
                <span>📐 Tile open windows</span>
              </button>
              <button onclick="window.AtlasCtrl.sendPrompt('Minimize all windows')"
                class="px-2.5 py-1 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white transition whitespace-nowrap cursor-pointer border border-slate-700/50 flex items-center space-x-1">
                <span>🗔 Minimize all</span>
              </button>
              <button onclick="window.AtlasCtrl.sendPrompt('Show running processes and CPU usage')"
                class="px-2.5 py-1 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white transition whitespace-nowrap cursor-pointer border border-slate-700/50 flex items-center space-x-1">
                <span>⚡ Processes (ps)</span>
              </button>
              <button onclick="window.AtlasCtrl.sendPrompt('Switch theme to dark mode')"
                class="px-2.5 py-1 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white transition whitespace-nowrap cursor-pointer border border-slate-700/50 flex items-center space-x-1">
                <span>🌙 Dark theme</span>
              </button>
              <button onclick="window.AtlasCtrl.sendPrompt('Write a TypeScript helper function that sorts arrays and open it in Code Studio')"
                class="px-2.5 py-1 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white transition whitespace-nowrap cursor-pointer border border-slate-700/50 flex items-center space-x-1">
                <span>💻 Code in Studio</span>
              </button>
            </div>

            <!-- Input Area -->
            <div class="p-3 bg-slate-950 border-t border-slate-800 shrink-0">
              <form id="atlas-chat-form" onsubmit="window.AtlasCtrl.handleSubmit(event)" class="relative flex items-center">
                <input type="text" id="atlas-user-input" autocomplete="off" placeholder="Tell ATLAS to find & open a website, run commands, tile windows, or write code..."
                  class="w-full pl-4 pr-24 py-3 bg-slate-800/90 text-white placeholder-slate-400 rounded-xl border border-slate-700 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none text-xs transition" />
                
                <button type="submit" id="atlas-send-btn"
                  class="absolute right-1.5 px-3 py-2 bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700 text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition shadow cursor-pointer">
                  <span>Execute</span>
                  <i data-lucide="zap" class="w-3.5 h-3.5"></i>
                </button>
              </form>
            </div>
          </div>

          <!-- Built-in Live Website Side Tab -->
          <aside id="atlas-web-sidetab" class="hidden w-[54%] min-w-[360px] max-w-[620px] border-l border-slate-800 bg-slate-950/95 flex flex-col min-h-0 shrink-0">
            <!-- Open Site Tabs Strip & Close -->
            <div class="px-2 py-1.5 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between gap-1.5 shrink-0">
              <div id="atlas-sidetab-tabs" class="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto"></div>
              <button type="button" onclick="window.AtlasCtrl.toggleSideTab(false)" title="Hide Side Tab"
                class="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-rose-300 transition cursor-pointer shrink-0">
                <i data-lucide="x" class="w-3.5 h-3.5"></i>
              </button>
            </div>

            <!-- Live Browser Controls & Address Bar -->
            <div class="px-2 py-1.5 bg-slate-900/75 border-b border-slate-800/90 flex items-center gap-1.5 shrink-0">
              <button id="atlas-sidetab-back-btn" type="button" onclick="window.AtlasCtrl.goBackSideTab()" title="Back"
                class="p-1 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white disabled:opacity-30 transition cursor-pointer shrink-0">
                <i data-lucide="arrow-left" class="w-3.5 h-3.5"></i>
              </button>
              <button id="atlas-sidetab-fwd-btn" type="button" onclick="window.AtlasCtrl.goForwardSideTab()" title="Forward"
                class="p-1 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white disabled:opacity-30 transition cursor-pointer shrink-0">
                <i data-lucide="arrow-right" class="w-3.5 h-3.5"></i>
              </button>
              <button id="atlas-sidetab-reload-btn" type="button" onclick="window.AtlasCtrl.reloadSideTab()" title="Reload Website"
                class="p-1 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer shrink-0">
                <i data-lucide="rotate-cw" class="w-3.5 h-3.5"></i>
              </button>
              <form id="atlas-sidetab-nav-form" onsubmit="window.AtlasCtrl.navigateSideTab(event)" class="flex-1 min-w-0">
                <input id="atlas-sidetab-url-input" type="text" autocomplete="off" spellcheck="false"
                  placeholder="Enter website URL or search..."
                  class="w-full px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700/80 focus:border-sky-500 text-[11px] text-sky-200 font-mono outline-none transition" />
              </form>
              <a id="atlas-sidetab-extlink" href="#" target="_blank" rel="noopener noreferrer" title="Open URL in host browser"
                class="p-1 rounded-md hover:bg-slate-800 text-slate-400 hover:text-sky-300 transition cursor-pointer shrink-0">
                <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
              </a>
            </div>

            <!-- Loading Bar -->
            <div id="atlas-sidetab-progress" class="hidden h-[2px] w-full bg-slate-800 overflow-hidden shrink-0">
              <div class="h-full w-1/2 bg-sky-400 animate-pulse"></div>
            </div>

            <!-- Live Website Viewport -->
            <div id="atlas-sidetab-body" class="flex-1 relative overflow-hidden bg-white min-h-0"></div>
          </aside>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).AtlasCtrl = {
      toggleComplexTaskPanel(forceState?: boolean) {
        const panel = document.getElementById('atlas-complex-task-panel');
        if (!panel) return;
        const isHidden = panel.classList.contains('hidden');
        const shouldShow = forceState !== undefined ? forceState : isHidden;
        if (shouldShow) {
          panel.classList.remove('hidden');
          this.renderStepInputs();
        } else {
          panel.classList.add('hidden');
        }
      },

      renderStepInputs() {
        const container = document.getElementById('atlas-steps-container');
        if (!container) return;
        
        if (complexSteps.length === 0) {
          complexSteps = [''];
        }

        container.innerHTML = complexSteps.map((stepVal, idx) => `
          <div class="flex items-center space-x-2 group" id="atlas-step-row-${idx}">
            <span class="w-16 text-[11px] font-semibold text-indigo-300 shrink-0 font-mono">Step ${idx + 1}:</span>
            <input type="text"
              id="atlas-step-input-${idx}"
              value="${escapeHTML(stepVal)}"
              oninput="window.AtlasCtrl.updateStepText(${idx}, this.value)"
              placeholder="${idx === 0 ? 'e.g. Open web browser for https://en.wikipedia.org' : idx === 1 ? 'e.g. Make a note of all its features in Home/Documents/Features.md' : 'Enter task description...'}"
              class="flex-1 px-3 py-1.5 bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-lg text-xs text-white placeholder-slate-500 outline-none transition" />
            <button type="button" onclick="window.AtlasCtrl.removeStepInput(${idx})"
              ${complexSteps.length <= 1 ? 'disabled style="opacity: 0.3; cursor: not-allowed;"' : ''}
              title="Remove step"
              class="p-1.5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 rounded-lg transition cursor-pointer">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        `).join('');

        const runLabel = document.getElementById('atlas-run-steps-label');
        if (runLabel) {
          const validCount = complexSteps.filter(s => s.trim().length > 0).length;
          runLabel.innerText = `Execute All Steps (${validCount || complexSteps.length})`;
        }

        refreshIcons(document.getElementById('mash-atlas-app'));
      },

      updateStepText(idx: number, val: string) {
        complexSteps[idx] = val;
        const runLabel = document.getElementById('atlas-run-steps-label');
        if (runLabel) {
          const validCount = complexSteps.filter(s => s.trim().length > 0).length;
          runLabel.innerText = `Execute All Steps (${validCount || complexSteps.length})`;
        }
      },

      addStepInput(initialText = '') {
        complexSteps.push(initialText);
        this.renderStepInputs();
        setTimeout(() => {
          const lastInput = document.getElementById(`atlas-step-input-${complexSteps.length - 1}`) as HTMLInputElement | null;
          lastInput?.focus();
        }, 50);
      },

      removeStepInput(idx: number) {
        if (complexSteps.length <= 1) return;
        complexSteps.splice(idx, 1);
        this.renderStepInputs();
      },

      resetSteps() {
        complexSteps = ['', ''];
        this.renderStepInputs();
      },

      loadWorkflowTemplate(templateKey: string) {
        if (templateKey === 'web_research') {
          complexSteps = [
            'Open web browser for https://en.wikipedia.org',
            'Make a note of all its features in Home/Documents/Wikipedia_Features.md',
            'Tile all open windows side-by-side'
          ];
        } else if (templateKey === 'workspace_setup') {
          complexSteps = [
            'Open Code Studio',
            'Open Terminal and show running processes (ps)',
            'Switch theme to dark mode',
            'Tile all open windows'
          ];
        } else if (templateKey === 'organize_files') {
          complexSteps = [
            'Create a new file Home/Documents/Sprint_Goals.md',
            'Copy Quarterly_Budget.csv to Desktop',
            'Open Files manager'
          ];
        }
        this.renderStepInputs();
      },

      async runComplexWorkflow() {
        const steps = complexSteps.map(s => s.trim()).filter(s => s.length > 0);
        if (steps.length === 0) {
          notifications.add("Workflow Error", "Please enter at least one step to execute.", 'warning');
          const firstInput = document.getElementById('atlas-step-input-0') as HTMLInputElement | null;
          firstInput?.focus();
          return;
        }

        // Hide the panel so user observes execution in chat
        this.toggleComplexTaskPanel(false);

        // Build sequential prompt
        const stepLines = steps.map((s, idx) => `Step ${idx + 1}: ${s}`).join('\n');
        const fullPrompt = `Execute this sequential multi-step task without missing any step:\n${stepLines}`;

        await this.executeWorkflowSteps(steps, fullPrompt);
      },

      renderMessages() {
        const container = document.getElementById('atlas-messages-container');
        if (!container) return;

        const stopBtn = document.getElementById('atlas-stop-btn');
        if (stopBtn) {
          if (isGenerating) stopBtn.classList.remove('hidden');
          else stopBtn.classList.add('hidden');
        }

        container.innerHTML = atlasMessages.map(msg => {
          const isUser = msg.role === 'user';
          const avatar = isUser
            ? `<div class="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center text-white shrink-0 font-bold text-xs"><i data-lucide="user" class="w-4 h-4"></i></div>`
            : `<div class="w-7 h-7 rounded-lg bg-gradient-to-tr from-indigo-500 to-purple-500 flex items-center justify-center text-white shrink-0"><i data-lucide="sparkles" class="w-4 h-4"></i></div>`;
          
          const time = new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          const formattedContent = formatMarkdown(msg.content, !!msg.isStreaming);

          // Render executed action badges
          const actionCards = (msg.actions || []).map((action, idx) => `
            <div class="mt-2.5 p-2.5 rounded-xl bg-slate-900/90 border border-slate-700/80 flex items-center justify-between shadow-xs">
              <div class="flex items-center space-x-2 truncate">
                <div class="w-6 h-6 rounded-lg bg-indigo-500/20 text-indigo-400 flex items-center justify-center text-xs">
                  <i data-lucide="${escapeHTML(action.icon)}" class="w-3.5 h-3.5"></i>
                </div>
                <div class="truncate">
                  <div class="font-bold text-[11px] text-white flex items-center gap-1.5">
                    <span>${escapeHTML(action.title)}</span>
                    <span class="text-[9px] px-1 py-0.2 rounded bg-emerald-500/20 text-emerald-400 font-mono">Executed</span>
                  </div>
                  <div class="text-[10px] text-slate-400 font-mono truncate">${escapeHTML(action.details)}</div>
                </div>
              </div>
              ${(action.btnPayload || action.btnAction) ? `
                <button data-msg-id="${escapeHTML(msg.id)}" data-action-idx="${idx}"
                  onclick="window.AtlasCtrl.runActionCard(this.dataset.msgId, Number(this.dataset.actionIdx))"
                  class="ml-2 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[10px] font-semibold transition cursor-pointer whitespace-nowrap shadow-xs">
                  ${escapeHTML(action.btnLabel || 'Open')}
                </button>
              ` : ''}
            </div>
          `).join('');

          return `
            <div class="flex items-start space-x-3 ${isUser ? 'flex-row-reverse space-x-reverse' : ''}" id="msg-row-${msg.id}">
              ${avatar}
              <div class="max-w-[84%] space-y-1">
                <div class="flex items-center space-x-2 ${isUser ? 'justify-end' : ''}">
                  <span class="text-[11px] font-semibold ${isUser ? 'text-blue-400' : 'text-indigo-400'}">${isUser ? 'You' : 'ATLAS'}</span>
                  <span class="text-[10px] text-slate-500">${time}</span>
                  ${msg.streamingStats ? `<span class="text-[9px] px-1.5 py-0.2 rounded bg-slate-800 text-emerald-400 border border-slate-700">${escapeHTML(msg.streamingStats)}</span>` : ''}
                </div>
                <div class="p-3.5 rounded-2xl text-xs leading-relaxed ${
                  isUser
                    ? 'bg-blue-600 text-white rounded-tr-none'
                    : 'bg-slate-800/95 text-slate-200 border border-slate-700/60 rounded-tl-none shadow-sm'
                }">
                  <div id="msg-content-${msg.id}">${formattedContent}</div>
                  <div id="msg-actions-${msg.id}">${actionCards}</div>
                </div>
              </div>
            </div>
          `;
        }).join('');

        container.scrollTop = container.scrollHeight;
        refreshIcons(document.getElementById('mash-atlas-app'));
      },

      updateStreamingMessageDOM(msgId: string, content: string) {
        const contentEl = document.getElementById(`msg-content-${msgId}`);
        const container = document.getElementById('atlas-messages-container');
        if (contentEl) {
          contentEl.innerHTML = formatMarkdown(content, true);
        }
        if (container) {
          container.scrollTop = container.scrollHeight;
        }
      },

      stopGeneration() {
        if (currentAbortController) {
          currentAbortController.abort();
          currentAbortController = null;
        }
        isGenerating = false;
        const lastMsg = atlasMessages[atlasMessages.length - 1];
        if (lastMsg && lastMsg.isStreaming) {
          lastMsg.isStreaming = false;
          lastMsg.content += ' *(Generation stopped)*';
        }
        syncAtlasMessagesToCloud();
        this.renderMessages();
      },

      clearChat() {
        this.stopGeneration();
        atlasMessages = [
          {
            id: `msg-${Date.now()}`,
            role: 'assistant',
            content: "Conversation cleared. Ready for your next operating system command or multi-step workflow!",
            timestamp: Date.now()
          }
        ];
        syncAtlasMessagesToCloud();
        this.renderMessages();
      },

      sendPrompt(text: string) {
        const input = document.getElementById('atlas-user-input') as HTMLInputElement | null;
        if (input) {
          input.value = text;
          this.handleSubmit();
        }
      },

      openInSideTab(url: string) {
        if (!url || !isSafeHttpUrl(url)) return;
        AtlasActionEngine.openWebsiteInSideTab({ url });
      },

      searchInSideTab(query: string) {
        if (!query || !query.trim()) return;
        AtlasActionEngine.openWebsiteInSideTab({ query: query.trim() });
      },

      toggleSideTab(forceState?: boolean) {
        if (forceState !== undefined) {
          isSideTabOpen = forceState;
        } else {
          if (!isSideTabOpen && atlasSideTabs.length === 0) return;
          isSideTabOpen = !isSideTabOpen;
        }
        this.renderSideTab();
      },

      selectSideTab(tabId: string) {
        if (atlasSideTabs.some(t => t.id === tabId)) {
          activeSideTabId = tabId;
          isSideTabOpen = true;
          this.renderSideTab();
        }
      },

      closeSideTab(tabId: string) {
        const idx = atlasSideTabs.findIndex(t => t.id === tabId);
        atlasSideTabs = atlasSideTabs.filter(t => t.id !== tabId);
        if (activeSideTabId === tabId) {
          const next = atlasSideTabs[Math.max(0, idx - 1)] || atlasSideTabs[0];
          activeSideTabId = next ? next.id : null;
        }
        if (atlasSideTabs.length === 0) {
          isSideTabOpen = false;
          lastSideFrameKey = '';
        }
        this.renderSideTab();
      },

      goBackSideTab() {
        const tab = atlasSideTabs.find(t => t.id === activeSideTabId);
        if (!tab || tab.historyIndex <= 0) return;
        tab.historyIndex -= 1;
        tab.url = tab.history[tab.historyIndex];
        try {
          tab.domain = new URL(tab.url).hostname.replace(/^www\./i, '');
          tab.title = tab.domain || tab.title;
        } catch { /* ignore */ }
        tab.error = undefined;
        tab.loading = true;
        tab.navSeq += 1;
        lastSideFrameKey = '';
        this.renderSideTab();
      },

      goForwardSideTab() {
        const tab = atlasSideTabs.find(t => t.id === activeSideTabId);
        if (!tab || tab.historyIndex >= tab.history.length - 1) return;
        tab.historyIndex += 1;
        tab.url = tab.history[tab.historyIndex];
        try {
          tab.domain = new URL(tab.url).hostname.replace(/^www\./i, '');
          tab.title = tab.domain || tab.title;
        } catch { /* ignore */ }
        tab.error = undefined;
        tab.loading = true;
        tab.navSeq += 1;
        lastSideFrameKey = '';
        this.renderSideTab();
      },

      navigateSideTab(e?: Event) {
        if (e) e.preventDefault();
        const input = document.getElementById('atlas-sidetab-url-input') as HTMLInputElement | null;
        const raw = (input?.value || '').trim();
        if (!raw) return;
        const looksLikeUrl = /^https?:\/\//i.test(raw) || (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}(:\d+)?([/?#].*)?$/i.test(raw) && !/\s/.test(raw));
        if (looksLikeUrl) {
          const targetUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
          if (!isSafeHttpUrl(targetUrl)) return;
          const tab = atlasSideTabs.find(t => t.id === activeSideTabId);
          if (!tab) {
            AtlasActionEngine.openWebsiteInSideTab({ url: targetUrl });
            return;
          }
          tab.url = targetUrl;
          tab.query = undefined;
          tab.error = undefined;
          tab.loading = true;
          tab.navSeq += 1;
          try {
            tab.domain = new URL(targetUrl).hostname.replace(/^www\./i, '');
            tab.title = tab.domain || targetUrl;
          } catch {
            tab.domain = '';
            tab.title = targetUrl;
          }
          tab.history = [...tab.history.slice(0, tab.historyIndex + 1), targetUrl];
          tab.historyIndex = tab.history.length - 1;
          lastSideFrameKey = '';
          establishServerProxySession().finally(() => this.renderSideTab());
        } else {
          AtlasActionEngine.openWebsiteInSideTab({ query: raw });
        }
      },

      reloadSideTab(tabId?: string) {
        const targetId = tabId || activeSideTabId;
        const tab = atlasSideTabs.find(t => t.id === targetId);
        if (!tab) return;
        if (tab.url && isSafeHttpUrl(tab.url)) {
          tab.error = undefined;
          tab.loading = true;
          tab.navSeq += 1;
          lastSideFrameKey = '';
          establishServerProxySession().finally(() => this.renderSideTab());
        } else {
          const opts = tab.query ? { query: tab.query } : { url: tab.title };
          this.closeSideTab(tab.id);
          AtlasActionEngine.openWebsiteInSideTab(opts);
        }
      },

      onSideFrameLoad() {
        if (sideFrameWatchdog) {
          window.clearTimeout(sideFrameWatchdog);
          sideFrameWatchdog = null;
        }
        const tab = atlasSideTabs.find(t => t.id === activeSideTabId);
        if (tab && tab.loading) {
          tab.loading = false;
          this.updateSideTabToolbar();
        }
      },

      updateSideTabToolbar() {
        const tabsEl = document.getElementById('atlas-sidetab-tabs');
        const urlInput = document.getElementById('atlas-sidetab-url-input') as HTMLInputElement | null;
        const backBtn = document.getElementById('atlas-sidetab-back-btn') as HTMLButtonElement | null;
        const fwdBtn = document.getElementById('atlas-sidetab-fwd-btn') as HTMLButtonElement | null;
        const progressEl = document.getElementById('atlas-sidetab-progress');
        const extLink = document.getElementById('atlas-sidetab-extlink') as HTMLAnchorElement | null;
        const activeTab = atlasSideTabs.find(t => t.id === activeSideTabId) || atlasSideTabs[atlasSideTabs.length - 1];
        if (!activeTab) return;

        if (progressEl) {
          progressEl.classList.toggle('hidden', !activeTab.loading);
        }
        if (backBtn) {
          backBtn.disabled = activeTab.historyIndex <= 0;
        }
        if (fwdBtn) {
          fwdBtn.disabled = activeTab.historyIndex >= activeTab.history.length - 1;
        }
        if (urlInput && document.activeElement !== urlInput) {
          urlInput.value = activeTab.url || (activeTab.query ? `Searching: ${activeTab.query}` : '');
        }
        if (extLink) {
          if (activeTab.url && isSafeHttpUrl(activeTab.url)) {
            extLink.href = activeTab.url;
            extLink.classList.remove('hidden');
          } else {
            extLink.href = '#';
            extLink.classList.add('hidden');
          }
        }
        if (tabsEl) {
          tabsEl.innerHTML = atlasSideTabs.map(tab => {
            const active = tab.id === activeTab.id;
            return `
              <div data-side-tab-id="${escapeHTML(tab.id)}"
                onclick="window.AtlasCtrl.selectSideTab(this.dataset.sideTabId)"
                class="flex items-center gap-1.5 px-2.5 py-1 rounded-lg max-w-[165px] cursor-pointer text-[11px] transition shrink-0 ${
                  active
                    ? 'bg-slate-800 text-white border border-slate-700 font-medium'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }">
                ${tab.loading
                  ? `<span class="w-2.5 h-2.5 rounded-full border-2 border-sky-400 border-t-transparent animate-spin shrink-0"></span>`
                  : `<i data-lucide="globe" class="w-3 h-3 ${tab.error ? 'text-rose-400' : 'text-sky-400'} shrink-0"></i>`
                }
                <span class="truncate flex-1">${escapeHTML(tab.title)}</span>
                <button type="button" data-side-tab-id="${escapeHTML(tab.id)}"
                  onclick="event.stopPropagation(); window.AtlasCtrl.closeSideTab(this.dataset.sideTabId)"
                  class="text-slate-500 hover:text-white px-0.5 cursor-pointer">&times;</button>
              </div>
            `;
          }).join('');
          refreshIcons(tabsEl);
        }
      },

      renderSideTab() {
        const panel = document.getElementById('atlas-web-sidetab');
        const toggleBtn = document.getElementById('atlas-sidetab-toggle-btn');
        const toggleLabel = document.getElementById('atlas-sidetab-toggle-label');
        const bodyEl = document.getElementById('atlas-sidetab-body');

        if (toggleBtn) {
          toggleBtn.classList.toggle('hidden', atlasSideTabs.length === 0);
        }
        if (toggleLabel) {
          toggleLabel.textContent = atlasSideTabs.length > 0 ? `Web Tab (${atlasSideTabs.length})` : 'Web Tab';
        }
        if (!panel) return;

        if (!isSideTabOpen || atlasSideTabs.length === 0) {
          panel.classList.add('hidden');
          return;
        }
        panel.classList.remove('hidden');

        const activeTab = atlasSideTabs.find(t => t.id === activeSideTabId) || atlasSideTabs[atlasSideTabs.length - 1];
        if (!activeTab) return;
        activeSideTabId = activeTab.id;

        this.updateSideTabToolbar();

        if (!bodyEl) return;

        if (activeTab.error) {
          lastSideFrameKey = '';
          bodyEl.className = 'flex-1 overflow-y-auto p-4 bg-slate-950 text-slate-200 min-h-0';
          bodyEl.innerHTML = `
            <div class="p-4 rounded-xl bg-rose-950/30 border border-rose-500/40 space-y-3">
              <div class="flex items-center gap-2 text-rose-300 font-semibold text-xs">
                <i data-lucide="alert-circle" class="w-4 h-4 shrink-0"></i>
                <span>Could not open website</span>
              </div>
              <p class="text-[11px] text-slate-300 leading-relaxed">${escapeHTML(activeTab.error)}</p>
              <button type="button" onclick="window.AtlasCtrl.reloadSideTab()"
                class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-medium cursor-pointer">
                Retry
              </button>
            </div>
          `;
          refreshIcons(bodyEl);
          return;
        }

        if (!activeTab.url) {
          lastSideFrameKey = '';
          bodyEl.className = 'flex-1 overflow-y-auto p-4 bg-slate-950 text-slate-200 min-h-0';
          bodyEl.innerHTML = `
            <div class="h-full flex flex-col items-center justify-center text-center p-6 space-y-3">
              <div class="w-9 h-9 rounded-full border-2 border-sky-400 border-t-transparent animate-spin"></div>
              <div class="text-xs font-semibold text-white">Finding website URL via Gemini API…</div>
              <div class="text-[11px] text-slate-400 font-mono break-all max-w-xs">${escapeHTML(activeTab.query || '')}</div>
            </div>
          `;
          return;
        }

        const frameKey = `${activeTab.id}::${activeTab.url}::${activeTab.navSeq}`;
        const existingIframe = document.getElementById('atlas-sidetab-frame') as HTMLIFrameElement | null;
        if (frameKey === lastSideFrameKey && existingIframe) {
          return;
        }

        lastSideFrameKey = frameKey;
        const safeUrl = isSafeHttpUrl(activeTab.url) ? activeTab.url : '';
        if (!safeUrl) return;

        bodyEl.className = 'flex-1 relative overflow-hidden bg-white min-h-0';
        const proxySrc = `/api/atlas/proxy?url=${encodeURIComponent(safeUrl)}`;
        bodyEl.innerHTML = `
          <iframe id="atlas-sidetab-frame"
            src="${escapeHTML(proxySrc)}"
            sandbox="allow-scripts allow-forms allow-popups"
            referrerpolicy="no-referrer"
            onload="window.AtlasCtrl.onSideFrameLoad()"
            onerror="window.AtlasCtrl.onSideFrameLoad()"
            class="w-full h-full border-0 bg-white block">
          </iframe>
        `;

        if (sideFrameWatchdog) {
          window.clearTimeout(sideFrameWatchdog);
        }
        if (activeTab.loading) {
          const watchSeq = activeTab.navSeq;
          const watchId = activeTab.id;
          sideFrameWatchdog = window.setTimeout(() => {
            const target = atlasSideTabs.find(t => t.id === watchId);
            if (target && target.navSeq === watchSeq && target.loading) {
              target.loading = false;
              (window as any).AtlasCtrl?.updateSideTabToolbar?.();
            }
          }, 7000);
        }
      },

      runActionCard(msgId: string, idx: number) {
        const msg = atlasMessages.find(m => m.id === msgId);
        const action = msg?.actions?.[idx];
        if (!action) return;
        const payload = action.btnPayload;
        if (payload?.kind === 'openSideTab') {
          if (payload.arg && atlasSideTabs.some(t => t.id === payload.arg)) {
            this.selectSideTab(payload.arg);
          } else {
            this.toggleSideTab(true);
          }
        } else if (payload?.kind === 'openApp' && payload.arg) {
          (window as any).MashCore?.apps?.open(payload.arg);
        } else if (payload?.kind === 'focusFiles' && payload.arg) {
          filesystem.currentPath = payload.arg;
          (window as any).MashCore?.apps?.open('files');
          (window as any).MashFilesUI?.refresh?.();
        } else if (payload?.kind === 'wm' && payload.arg) {
          const wm = (window as any).MashCore?.wm;
          if (payload.arg === 'tileWindows') wm?.tileWindows?.();
          else if (payload.arg === 'restoreAll') wm?.restoreAll?.();
          else if (payload.arg === 'cascadeWindows') wm?.cascadeWindows?.();
        }
      },

      extractWebsiteTaskIntent(text: string): { url?: string; query?: string } | null {
        const trimmed = (text || '').trim();
        const lower = trimmed.toLowerCase();
        const isFileOp = /\b(create|make|new|generate|delete|remove|move|copy)\s+file\b/i.test(lower) || /\bHome\//.test(trimmed);

        const urlMatch = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
        if (urlMatch) {
          return { url: urlMatch[0].replace(/[),.;!?]+$/, '') };
        }

        const domainMatch = !isFileOp
          ? trimmed.match(/\b((?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|edu|gov|ai|co|uk|app|wiki))\b(?:\/[^\s"'<>]*)?/i)
          : null;
        if (domainMatch) {
          return { url: `https://${domainMatch[0].replace(/[),.;!?]+$/, '')}` };
        }

        const hasWebsiteCue = /\b(website|websites|webpage|web\s*page|homepage|home\s*page|official\s+site|site)\b/i.test(lower);
        const hasActionCue = /\b(find|search|look\s+up|open|visit|browse|go\s+to|load|show|get|discover)\b/i.test(lower);
        const isConceptualQuestion = /^(?:how\s+(?:do|does|can|to)|why\s+(?:do|does|is|are)|what\s+(?:is|are|does)|explain|show\s+me\s+how)\b/i.test(lower);
        const isDirectBrowseVerb = /^(?:visit|browse|go\s+to)\s+\S+/i.test(trimmed);
        if (((hasWebsiteCue && hasActionCue && !isConceptualQuestion) || isDirectBrowseVerb)) {
          let cleanedQuery = trimmed
            .replace(/\b(please|can you|could you|atlas|and open it|and visit it|and show it|in (?:a )?side ?tab|without opening (?:a )?new app)\b/gi, ' ')
            .replace(/^(?:visit|browse|go\s+to)\s+/i, '')
            .replace(/\s+/g, ' ')
            .trim();
          return { query: cleanedQuery || trimmed };
        }

        return null;
      },

      // Instant pre-execution of user intent for sub-10ms response
      async detectAndExecuteInstantAction(text: string): Promise<AtlasActionItem[]> {
        const lower = text.toLowerCase().trim();
        const actions: AtlasActionItem[] = [];

        // Helper to push deduplicated action
        const addAction = (act: AtlasActionItem | null | undefined) => {
          if (!act) return;
          if (!actions.some(a => a.type === act.type && a.title === act.title)) {
            actions.push(act);
          }
        };

        // Guard: Do not execute autonomous file actions on questions, explanations, or queries
        const isQuestion = lower.endsWith('?') || lower.startsWith('how') || lower.startsWith('why') || lower.startsWith('what') || lower.startsWith('where') || lower.startsWith('explain');

        // 1. Multitask Preset Intent: Browse website and make a note of all its features
        const isExplicitWebDocTask = (lower.includes('make a note of') || lower.includes('note of all its features') || lower.includes('document all features')) &&
                                     (lower.includes('http') || lower.includes('browser') || lower.includes('website'));

        if (isExplicitWebDocTask && !isQuestion) {
          const urlMatch = text.match(/https?:\/\/[^\s]+/) || text.match(/for\s+([a-zA-Z0-9.-]+\.[a-z]{2,})/i) || text.match(/website\s+([a-zA-Z0-9.-]+\.[a-z]{2,})/i);
          let targetUrl = urlMatch ? urlMatch[0].replace(/^for\s+/i, '').replace(/^website\s+/i, '') : 'https://en.wikipedia.org';
          if (!targetUrl.startsWith('http')) targetUrl = `https://${targetUrl}`;
          
          const domain = targetUrl.replace(/https?:\/\//, '').replace(/\/.*$/, '');
          const siteName = domain.split('.')[0].toUpperCase();
          const noteTitle = `${siteName}_Features.md`;
          const notePath = `Home/Documents/${noteTitle}`;

          const noteContent = `# 🌐 Feature Documentation: ${domain}
Documented autonomously by ATLAS AI on ${new Date().toLocaleDateString()}

## 📌 Executive Overview
- **Target URL**: ${targetUrl}
- **Service Domain**: ${domain}
- **Environment**: ATLAS AI Gemini Side Tab

## 🚀 Key Features & Architectural Highlights
1. **Interactive Navigation**: Streamlined responsive UI optimized for desktop and mobile viewports.
2. **Cloud Integration**: Fast API responses with persistent local caching and state management.
3. **Core Utility**: Built-in information retrieval, rich media rendering, and dynamic navigation.
4. **Security & Protocol**: TLS 1.3 / HTTPS encryption and secure cross-origin resource isolation.

## 💻 MashOS Status
- Website opened inside ATLAS AI Side Tab (${targetUrl})
- Feature documentation recorded to ${notePath}
- Notes loaded in Notes
`;
          addAction(AtlasActionEngine.browseUrl(targetUrl));
          addAction(AtlasActionEngine.createNote(noteTitle, noteContent, notePath));
          if (lower.includes('tile') || lower.includes('side by side')) {
            addAction(AtlasActionEngine.manageWindow('tile'));
          }
          return actions;
        }

        // 1b. Find or Open Website -> Always opens inside ATLAS Side Tab using Gemini API (no new app)
        const websiteIntent = this.extractWebsiteTaskIntent(text);
        if (websiteIntent) {
          addAction(AtlasActionEngine.openWebsiteInSideTab(websiteIntent));
        }

        // 2. Window & Tab Management (CLOSE always closes, NEVER minimizes)
        if (lower.includes('close all window') || lower === 'close all' || lower === 'close all tabs') {
          addAction(AtlasActionEngine.manageWindow('closeall'));
        } else if (!isQuestion && /^(?:close|exit|quit)\s+(?:the\s+|this\s+|current\s+)?(?:tab|window)$/i.test(lower)) {
          addAction(AtlasActionEngine.closeAppOrTab('current'));
        } else if (!isQuestion && /^(?:close|exit|quit)\s+(?:the\s+|app\s+)?(.+)$/i.test(lower)) {
          const closeMatch = text.match(/^(?:close|exit|quit)\s+(?:the\s+|app\s+)?(.+)$/i);
          if (closeMatch?.[1]) {
            addAction(AtlasActionEngine.closeAppOrTab(closeMatch[1].trim()));
          }
        } else if (lower.includes('tile window') || lower.includes('tile all') || lower === 'tile' || (lower.includes('tile') && lower.includes('and'))) {
          addAction(AtlasActionEngine.manageWindow('tile'));
        } else if (lower.includes('minimize all') || lower.includes('hide all')) {
          addAction(AtlasActionEngine.manageWindow('minall'));
        } else if (lower === 'show desktop') {
          addAction(AtlasActionEngine.manageWindow('show_desktop'));
        } else if (lower.includes('cascade window') || lower === 'cascade') {
          addAction(AtlasActionEngine.manageWindow('cascade'));
        } else if (lower.includes('task view') || lower.includes('window overview')) {
          addAction(AtlasActionEngine.manageWindow('toggle_overview'));
        }

        // 2b. Launcher & Workspace switching
        const wsMatch = lower.match(/(?:switch to|go to|open)\s+(?:virtual\s+)?(?:desktop|workspace)\s+([1-4])/i);
        if (wsMatch?.[1]) {
          addAction(AtlasActionEngine.switchWorkspace(Number(wsMatch[1])));
        }
        if (lower.includes('switch to windows') || lower.includes('windows 11 launcher')) {
          addAction(AtlasActionEngine.switchLauncher('win11'));
        } else if (lower.includes('switch to mac') || lower.includes('macos launcher')) {
          addAction(AtlasActionEngine.switchLauncher('macos'));
        } else if (lower.includes('default launcher') || lower.includes('mashos launcher')) {
          addAction(AtlasActionEngine.switchLauncher('default'));
        }

        // 3. Settings switch
        if (lower.includes('theme') || lower.includes('dark mode') || lower.includes('light mode')) {
          if (lower.includes('light')) {
            addAction(AtlasActionEngine.applySettings('light'));
          } else if (lower.includes('matrix')) {
            addAction(AtlasActionEngine.applySettings('matrix'));
          } else if (lower.includes('cyber')) {
            addAction(AtlasActionEngine.applySettings('cyber'));
          } else if (lower.includes('ocean')) {
            addAction(AtlasActionEngine.applySettings('ocean'));
          } else if (lower.includes('dark') || lower.includes('dark mode')) {
            addAction(AtlasActionEngine.applySettings('dark'));
          }
        }

        // 4. File creation commands (ONLY on explicit imperative user commands, never on questions or casual chat)
        if (!isQuestion && (lower.startsWith('create file ') || lower.startsWith('make file ') || lower.startsWith('new file ') || lower.startsWith('generate file '))) {
          const fnMatch = text.match(/(?:file|called|named)\s+([a-zA-Z0-9_.-]+\.[a-zA-Z0-9]+)/i);
          if (fnMatch) {
            const fname = fnMatch[1];
            const fPath = fname.startsWith('Home/') ? fname : `Home/Documents/${fname}`;
            addAction(AtlasActionEngine.createFile(fPath, `# ${fname}\nCreated autonomously by ATLAS AI on ${new Date().toLocaleDateString()}.\n\nReady for editing.`));
          }
        }

        // 5. Note taking standalone (ONLY on explicit imperative commands)
        if (!isQuestion && (lower.startsWith('make a note titled ') || lower.startsWith('create note titled ') || lower.startsWith('take note titled '))) {
          const titleMatch = text.match(/(?:titled|called|named)\s+([a-zA-Z0-9_.-]+)/i);
          if (titleMatch) {
            const title = titleMatch[1];
            addAction(AtlasActionEngine.createNote(title, `# ${title}\n\nNote drafted by ATLAS AI.\n- Timestamp: ${new Date().toLocaleTimeString()}`));
          }
        }

        // 6. Terminal commands execution (ps, top, uptime, ls, etc.)
        if (lower.includes('run ps') || lower.includes('execute ps') || lower.includes('check processes') || lower.includes('show process')) {
          addAction(await AtlasActionEngine.executeCommand('ps'));
        } else if (lower.includes('run uptime') || lower.includes('system uptime')) {
          addAction(await AtlasActionEngine.executeCommand('uptime'));
        }

        // 7. Open apps (complete MashOS registry)
        const appTriggers: Array<{ name: string; id: string }> = [
          // Games
          { name: 'chess', id: 'chess' },
          { name: 'racer', id: 'racer' },
          { name: 'pingpong', id: 'pingpong' },
          { name: 'ping pong', id: 'pingpong' },
          { name: 'table tennis', id: 'pingpong' },
          { name: 'carrom', id: 'carrom' },
          { name: 'minesweeper', id: 'minesweeper' },
          { name: 'solitaire', id: 'solitaire' },
          { name: 'snake', id: 'snake' },
          { name: 'marvel card forge', id: 'marvelcardforge' },
          // Virtualization
          { name: 'virtualos', id: 'virtualos' },
          { name: 'virtual box', id: 'virtualos' },
          { name: 'parallels', id: 'virtualos' },
          // Built-in Productivity, System & Utilities
          { name: 'docs', id: 'docs' },
          { name: 'spreadsheets', id: 'spreadsheets' },
          { name: 'slides', id: 'slides' },
          { name: 'contacts', id: 'contacts' },
          { name: 'calendar', id: 'calendar' },
          { name: 'chat', id: 'chat' },
          { name: 'mashchat', id: 'chat' },
          { name: 'media player', id: 'mediaplayer' },
          { name: 'music', id: 'mediaplayer' },
          { name: 'automate', id: 'automate' },
          { name: 'wireless', id: 'wireless' },
          { name: 'develop', id: 'develop' },
          { name: 'image editor', id: 'imageeditor' },
          { name: 'photo editor', id: 'imageeditor' },
          { name: 'converter', id: 'converter' },
          { name: 'whiteboard', id: 'board' },
          { name: 'board', id: 'board' },
          { name: 'map', id: 'maps' },
          { name: 'maps', id: 'maps' },
          { name: 'terminal', id: 'terminal' },
          { name: 'files', id: 'files' },
          { name: 'calculator', id: 'calculator' },
          { name: 'calc', id: 'calculator' },
          { name: 'settings', id: 'settings' },
          { name: 'paint', id: 'paint' },
          { name: 'code studio', id: 'codeeditor' },
          { name: 'code', id: 'codeeditor' },
          { name: 'notes', id: 'notes' },
          { name: 'text editor', id: 'notes' },
          { name: 'browser', id: 'browser' },
          { name: 'taskmanager', id: 'taskmanager' },
          { name: 'task manager', id: 'taskmanager' },
          { name: 'clock', id: 'clock' },
          { name: 'timer', id: 'clock' },
          { name: 'focus timer', id: 'focustimer' },
          { name: 'focus', id: 'focustimer' },
          { name: 'sticky notes', id: 'stickynotes' },
          { name: 'stickynotes', id: 'stickynotes' },
          { name: 'archive', id: 'archivemanager' },
          { name: 'diagnostics', id: 'diagnostics' }
        ];

        if (!websiteIntent && !isQuestion && (/\b(open|launch|start|play|run)\s+/i.test(lower) || /\band\s+open\s+/i.test(lower))) {
          for (const item of appTriggers) {
            if (item.id === 'browser') continue;
            const escaped = escapeRegExpAtlas(item.name);
            const pattern = new RegExp(`(?:open|launch|start|play|run)(?:\\s+(?:the|my|app))?\\s+${escaped}\\b`, 'i');
            if (pattern.test(lower)) {
              addAction(AtlasActionEngine.openApp(item.id));
            }
          }
        }

        // 8. Delete file (requires explicit confirmation)
        if (!isQuestion && (lower.startsWith('delete file ') || lower.startsWith('remove file ') || lower.includes('delete file '))) {
          const match = text.match(/(?:file|delete)\s+([a-zA-Z0-9_./-]+)/i);
          if (match && match[1]) {
            addAction(await AtlasActionEngine.deleteFile(match[1]));
          }
        }

        // 9. Move file
        if (lower.includes('move file') || lower.includes('move ')) {
          const match = text.match(/move\s+(?:file\s+)?([a-zA-Z0-9_./-]+)\s+to\s+([a-zA-Z0-9_./-]+)/i);
          if (match && match[1] && match[2]) {
            addAction(AtlasActionEngine.moveFile(match[1], match[2]));
          }
        }

        // 10. Copy file
        if (lower.includes('copy file') || lower.includes('copy ')) {
          const match = text.match(/copy\s+(?:file\s+)?([a-zA-Z0-9_./-]+)\s+to\s+([a-zA-Z0-9_./-]+)/i);
          if (match && match[1] && match[2]) {
            addAction(AtlasActionEngine.copyFile(match[1], match[2]));
          }
        }

        // 11. Browse URL / Find website fallback
        if (!websiteIntent && (lower.startsWith('browse ') || lower.includes('browse http'))) {
          const urlMatch = text.match(/https?:\/\/[^\s]+/);
          if (urlMatch) {
            addAction(AtlasActionEngine.browseUrl(urlMatch[0]));
          } else {
            const q = text.replace(/^browse\s+/i, '').trim();
            if (q) addAction(AtlasActionEngine.openWebsiteInSideTab({ query: q }));
          }
        }

        // 12. Kill process (requires explicit confirmation)
        if (!isQuestion && (lower.includes('kill process') || lower.includes('terminate process') || lower.includes('kill pid'))) {
          const match = text.match(/(?:kill|terminate|stop)\s+(?:process\s+)?(?:pid\s+)?([0-9]+)/i);
          if (match && match[1]) {
            addAction(await AtlasActionEngine.manageProcess('kill', match[1]));
          }
        }

        // 13. Direct unambiguous pointer commands (scroll or explicit pixel click)
        if (!isQuestion) {
          const scrollMatch = lower.match(/^(?:please\s+)?scroll\s+(up|down|left|right)(?:\s+(?:by\s+)?(\d+))?/i);
          if (scrollMatch) {
            addAction(await AtlasActionEngine.pointerScroll({
              direction: scrollMatch[1],
              amount: scrollMatch[2] ? Number(scrollMatch[2]) : 320
            }));
          }
          const coordClickMatch = lower.match(/^(?:please\s+)?(double[- ]?click|right[- ]?click|click)\s+(?:at\s+)?(\d{1,4})\s*[,x ]\s*(\d{1,4})$/i);
          if (coordClickMatch) {
            const kind = coordClickMatch[1].toLowerCase().includes('double')
              ? 'double'
              : coordClickMatch[1].toLowerCase().includes('right')
              ? 'right'
              : 'left';
            addAction(await AtlasActionEngine.pointerClick({
              x: Number(coordClickMatch[2]),
              y: Number(coordClickMatch[3]),
              button: kind
            }));
          }
        }

        return actions;
      },

      // Parse tags emitted by Gemini model in response
      async parseAndExecuteTags(content: string, preActions: AtlasActionItem[] = []): Promise<{ cleanContent: string; actions: AtlasActionItem[] }> {
        const actions: AtlasActionItem[] = [];
        const pendingCommands: string[] = [];
        const pendingKills: string[] = [];
        const pendingDeletes: string[] = [];
        const pendingPointerOps: Array<() => Promise<AtlasActionItem>> = [];
        let clean = content;
        const hasBrowsePreAction = preActions.some(a => a.type === 'browse');
        let usedBrowseTagThisTurn = false;

        const parseAttrs = (rawAttrs: string): Record<string, string> => {
          const out: Record<string, string> = {};
          const re = /([a-zA-Z0-9_]+)="([^"]*)"/g;
          let m: RegExpExecArray | null;
          while ((m = re.exec(rawAttrs)) !== null) {
            out[m[1]] = m[2];
          }
          return out;
        };

        // Window tag
        clean = clean.replace(/\[ACTION:WINDOW\s+cmd="([^"]+)"(?:\s+target="([^"]+)")?\]/g, (_, cmd, target) => {
          const act = AtlasActionEngine.manageWindow(cmd, target);
          actions.push(act);
          return '';
        });

        // Command tag
        clean = clean.replace(/\[ACTION:COMMAND\s+cmd="([^"]+)"\]/g, (_, cmd) => {
          pendingCommands.push(cmd);
          return '';
        });

        // Process tag
        clean = clean.replace(/\[ACTION:PROCESS\s+action="([^"]+)"\s+pid="([^"]+)"\]/g, (_, _actType, pid) => {
          pendingKills.push(pid);
          return '';
        });

        // Settings tag
        clean = clean.replace(/\[ACTION:SETTINGS\s+([^\]]+)\]/g, (_, attrs) => {
          const themeMatch = attrs.match(/theme="([^"]+)"/);
          const iconSizeMatch = attrs.match(/iconSize="([^"]+)"/);
          const act = AtlasActionEngine.applySettings(
            themeMatch ? themeMatch[1] : undefined,
            undefined,
            iconSizeMatch ? iconSizeMatch[1] : undefined
          );
          actions.push(act);
          return '';
        });

        // Wallpaper tag
        clean = clean.replace(/\[ACTION:WALLPAPER\s+url="([^"]+)"\]/g, (_, url) => {
          const act = AtlasActionEngine.applySettings(undefined, url);
          actions.push(act);
          return '';
        });

        // Note tag
        clean = clean.replace(/\[ACTION:NOTE\s+title="([^"]+)"(?:\s+path="([^"]+)")?\]([\s\S]*?)\[\/ACTION:NOTE\]/g, (_, title, path, noteContent) => {
          const act = AtlasActionEngine.createNote(title, noteContent.trim(), path);
          actions.push(act);
          return '';
        });

        // Code tag
        clean = clean.replace(/\[ACTION:CODE\s+filename="([^"]+)"(?:\s+path="([^"]+)")?\]([\s\S]*?)\[\/ACTION:CODE\]/g, (_, filename, path, code) => {
          const act = AtlasActionEngine.openCode(filename, code.trim(), path);
          actions.push(act);
          return '';
        });

        // Create file tag
        clean = clean.replace(/\[ACTION:CREATE_FILE\s+path="([^"]+)"\s+content="([\s\S]*?)"\]/g, (_, path, fileContent) => {
          const act = AtlasActionEngine.createFile(path, fileContent);
          actions.push(act);
          return '';
        });

        // Delete file tag
        clean = clean.replace(/\[ACTION:DELETE_FILE\s+path="([^"]+)"\]/g, (_, path) => {
          pendingDeletes.push(path);
          return '';
        });

        // Move file tag
        clean = clean.replace(/\[ACTION:MOVE_FILE\s+source="([^"]+)"\s+destination="([^"]+)"\]/g, (_, src, dest) => {
          const act = AtlasActionEngine.moveFile(src, dest);
          actions.push(act);
          return '';
        });

        // Copy file tag
        clean = clean.replace(/\[ACTION:COPY_FILE\s+source="([^"]+)"\s+destination="([^"]+)"\]/g, (_, src, dest) => {
          const act = AtlasActionEngine.copyFile(src, dest);
          actions.push(act);
          return '';
        });

        // Browse tag -> always opens in ATLAS Side Tab via Gemini API (dedupe first if pre-action already started)
        clean = clean.replace(/\[ACTION:BROWSE\s+([^\]]+)\]/g, (_, attrs) => {
          const urlAttr = attrs.match(/url="([^"]+)"/i)?.[1];
          const queryAttr = attrs.match(/query="([^"]+)"/i)?.[1];
          if (hasBrowsePreAction && !usedBrowseTagThisTurn) {
            usedBrowseTagThisTurn = true;
            return '';
          }
          if (urlAttr) {
            actions.push(AtlasActionEngine.openWebsiteInSideTab({ url: urlAttr }));
          } else if (queryAttr) {
            actions.push(AtlasActionEngine.openWebsiteInSideTab({ query: queryAttr }));
          }
          return '';
        });

        // Open app tag (never launch external browser app for website tasks)
        clean = clean.replace(/\[ACTION:OPEN_APP\s+app="([^"]+)"\]/g, (_, app) => {
          if (app.toLowerCase().trim() === 'browser') {
            if (!hasBrowsePreAction && !usedBrowseTagThisTurn && actions.every(a => a.type !== 'browse')) {
              actions.push(AtlasActionEngine.openWebsiteInSideTab({ url: 'https://www.wikipedia.org/' }));
            }
            return '';
          }
          const act = AtlasActionEngine.openApp(app);
          actions.push(act);
          return '';
        });

        // Close app / close tab tag (permanently closes, never minimizes)
        clean = clean.replace(/\[ACTION:CLOSE_APP\s+(?:app|target)="([^"]+)"\]/g, (_, target) => {
          actions.push(AtlasActionEngine.closeAppOrTab(target));
          return '';
        });

        clean = clean.replace(/\[ACTION:CLOSE_TAB(?:\s+(?:target)="([^"]*)")?\]/g, (_, target) => {
          actions.push(AtlasActionEngine.closeAppOrTab(target || 'current'));
          return '';
        });

        clean = clean.replace(/\[ACTION:LAUNCHER\s+mode="([^"]+)"\]/g, (_, mode) => {
          actions.push(AtlasActionEngine.switchLauncher(mode as any));
          return '';
        });

        clean = clean.replace(/\[ACTION:WORKSPACE\s+num="([1-4])"\]/g, (_, num) => {
          actions.push(AtlasActionEngine.switchWorkspace(Number(num)));
          return '';
        });

        clean = clean.replace(/\[ACTION:MEDIA\s+action="([^"]+)"(?:\s+volume="(\d+)")?\]/g, (_, act, vol) => {
          actions.push(AtlasActionEngine.controlMedia(act, vol ? Number(vol) : undefined));
          return '';
        });

        clean = clean.replace(/\[ACTION:OPEN_FILE\s+path="([^"]+)"\]/g, (_, path) => {
          actions.push(AtlasActionEngine.openExistingFile(path));
          return '';
        });

        clean = clean.replace(/\[ACTION:SYSTEM\s+action="([^"]+)"\]/g, (_, act) => {
          actions.push(AtlasActionEngine.systemAction(act));
          return '';
        });

        // Screen pointer / mouse / keyboard tags (queued to execute sequentially with live animation)
        clean = clean.replace(/\[ACTION:INSPECT_SCREEN(?:\s+[^\]]*)?\]/g, () => '');

        clean = clean.replace(/\[ACTION:MOUSE_MOVE\s+([^\]]+)\]/g, (_, rawAttrs) => {
          const a = parseAttrs(rawAttrs);
          pendingPointerOps.push(() => AtlasActionEngine.pointerMove({
            ref: a.ref ? Number(a.ref) : undefined,
            target: a.target,
            x: a.x ? Number(a.x) : undefined,
            y: a.y ? Number(a.y) : undefined,
            normX: a.normX ? Number(a.normX) : undefined,
            normY: a.normY ? Number(a.normY) : undefined
          }));
          return '';
        });

        clean = clean.replace(/\[ACTION:CLICK\s+([^\]]+)\]/g, (_, rawAttrs) => {
          const a = parseAttrs(rawAttrs);
          const btn = a.button === 'double' || a.button === 'right' ? a.button : 'left';
          pendingPointerOps.push(() => AtlasActionEngine.pointerClick({
            ref: a.ref ? Number(a.ref) : undefined,
            target: a.target,
            x: a.x ? Number(a.x) : undefined,
            y: a.y ? Number(a.y) : undefined,
            normX: a.normX ? Number(a.normX) : undefined,
            normY: a.normY ? Number(a.normY) : undefined,
            button: btn
          }));
          return '';
        });

        clean = clean.replace(/\[ACTION:TYPE\s+([^\]]+)\]/g, (_, rawAttrs) => {
          const a = parseAttrs(rawAttrs);
          pendingPointerOps.push(() => AtlasActionEngine.pointerType({
            ref: a.ref ? Number(a.ref) : undefined,
            target: a.target,
            x: a.x ? Number(a.x) : undefined,
            y: a.y ? Number(a.y) : undefined,
            text: a.text || '',
            clearFirst: a.clear !== 'false',
            pressEnter: a.enter === 'true'
          }));
          return '';
        });

        clean = clean.replace(/\[ACTION:SCROLL\s+([^\]]+)\]/g, (_, rawAttrs) => {
          const a = parseAttrs(rawAttrs);
          pendingPointerOps.push(() => AtlasActionEngine.pointerScroll({
            direction: a.direction || 'down',
            amount: a.amount ? Number(a.amount) : 320,
            target: a.target,
            ref: a.ref ? Number(a.ref) : undefined
          }));
          return '';
        });

        clean = clean.replace(/\[ACTION:DRAG\s+([^\]]+)\]/g, (_, rawAttrs) => {
          const a = parseAttrs(rawAttrs);
          pendingPointerOps.push(() => AtlasActionEngine.pointerDrag({
            fromTarget: a.fromTarget,
            fromRef: a.fromRef ? Number(a.fromRef) : undefined,
            fromX: a.fromX ? Number(a.fromX) : undefined,
            fromY: a.fromY ? Number(a.fromY) : undefined,
            toTarget: a.toTarget,
            toRef: a.toRef ? Number(a.toRef) : undefined,
            toX: a.toX ? Number(a.toX) : undefined,
            toY: a.toY ? Number(a.toY) : undefined
          }));
          return '';
        });

        clean = clean.replace(/\[ACTION:PRESS_KEY\s+key="([^"]+)"\]/g, (_, key) => {
          pendingPointerOps.push(async () => AtlasActionEngine.pointerPressKey(key));
          return '';
        });

        for (const cmd of pendingCommands) {
          actions.push(await AtlasActionEngine.executeCommand(cmd));
        }
        for (const pid of pendingKills) {
          actions.push(await AtlasActionEngine.manageProcess('kill', pid));
        }
        for (const delPath of pendingDeletes) {
          actions.push(await AtlasActionEngine.deleteFile(delPath));
        }
        if (pendingPointerOps.length > 0) {
          if (actions.some(a => a.type === 'app_opened' || a.type === 'window')) {
            await new Promise(r => setTimeout(r, 180));
          }
          for (const op of pendingPointerOps) {
            actions.push(await op());
            await new Promise(r => setTimeout(r, 120));
          }
        }

        return { cleanContent: clean.trim(), actions };
      },

      async executeWorkflowSteps(steps: string[], fullPrompt: string) {
        if (isGenerating) return;

        // User message displaying the multi-step list
        const userMsg: ExtendedAtlasMessage = {
          id: `usr-${Date.now()}`,
          role: 'user',
          content: `**📋 Sequential Multi-Step Task (${steps.length} Steps):**\n\n` + steps.map((s, idx) => `${idx + 1}. **Step ${idx + 1}:** ${s}`).join('\n'),
          timestamp: Date.now()
        };
        atlasMessages.push(userMsg);

        // Assistant message with live progress tracking
        const assistantMsgId = `asst-${Date.now()}`;
        const assistantMsg: ExtendedAtlasMessage = {
          id: assistantMsgId,
          role: 'assistant',
          content: `### ⚡ Executing Multi-Step Pipeline (${steps.length} Steps)\n\nATLAS AI is executing each step in sequence without missing any:\n\n` +
            steps.map((s, idx) => `- ⏳ **Step ${idx + 1}:** ${s} *(running...)*`).join('\n'),
          isStreaming: true,
          timestamp: Date.now()
        };
        atlasMessages.push(assistantMsg);

        isGenerating = true;
        this.renderMessages();

        const startTime = Date.now();
        currentAbortController = new AbortController();

        // Sequentially execute instant actions for each step with a smooth stagger
        const executedActions: AtlasActionItem[] = [];
        for (let i = 0; i < steps.length; i++) {
          const stepText = steps[i];
          const stepActs = await this.detectAndExecuteInstantAction(stepText);
          for (const a of stepActs) {
            if (!executedActions.some(ex => ex.type === a.type && ex.title === a.title)) {
              executedActions.push(a);
            }
          }
          if (i < steps.length - 1) {
            await new Promise(r => setTimeout(r, 180));
          }
        }

        assistantMsg.actions = executedActions.length > 0 ? [...executedActions] : undefined;
        this.renderMessages();

        // Wait for any Side Tab website fetches to resolve their live URL first to avoid concurrent Gemini RPM bursts
        let openedWebContext = '';
        for (const act of executedActions) {
          if (act.type === 'browse' && act.btnPayload?.kind === 'openSideTab' && act.btnPayload.arg) {
            const pending = sideTabLoadPromises.get(act.btnPayload.arg);
            if (pending) {
              const tabRes = await pending.catch(() => null);
              if (tabRes && !tabRes.error && tabRes.url) {
                openedWebContext += `\n[Opened Live Website in ATLAS Side Tab: ${tabRes.title} (${tabRes.url})]\n`;
              }
            }
          }
        }

        // Stream AI response and emit remaining tags
        const liveWorkflowScreen = AtlasActionEngine.captureLiveScreenForAI();
        const workflowSysInstruction = `You are ATLAS, the high-speed operating system intelligence and autonomous agent inside MashOS v1.8.0 with FULL OS control, visual screen perception, and an animated Mouse Pointer.
${liveWorkflowScreen.textSummary}

BRAND PRONUNCIATION RULE: Whenever referring to spoken pronunciation or speaking "MashOS" (voice, TTS, introductions, announcements), always pronounce it as "MASH-OSS" ("Mash" like the English word + "OS" as the letters O-S, "MASH-oh-ess"). Never "May-shos", "Mash-ohs", or "MAY-shOS".

WEBSITE FINDING & OPENING RULE:
When finding, searching, visiting, or opening ANY website, NEVER open any separate browser app ([ACTION:OPEN_APP app="browser"] is forbidden). ALWAYS open it inside ATLAS AI's built-in Side Tab using [ACTION:BROWSE url="https://..."] or [ACTION:BROWSE query="topic or site name"].

CLOSE MEANS CLOSE, NEVER MINIMIZE:
When closing a tab, window, or app, always use [ACTION:CLOSE_TAB target="current"] or [ACTION:CLOSE_APP app="..."] or [ACTION:WINDOW cmd="close" target="..."]. Never minimize unless explicitly asked to minimize.

MOUSE POINTER & ON-SCREEN INTERACTION:
You can visually see the live screen screenshot AND every clickable element (#ref + coordinates) above:
- Move mouse pointer: [ACTION:MOUSE_MOVE ref="12"] or [ACTION:MOUSE_MOVE target="Settings"] or [ACTION:MOUSE_MOVE x="400" y="300"]
- Click UI element: [ACTION:CLICK ref="12"] or [ACTION:CLICK target="Save" button="left|double|right"] or [ACTION:CLICK x="400" y="300"]
- Type into UI input: [ACTION:TYPE target="Search" text="hello" enter="true"] or [ACTION:TYPE ref="5" text="hello"]
- Scroll screen/window: [ACTION:SCROLL direction="down|up|left|right" amount="320" target="..."]
- Drag & drop / draw: [ACTION:DRAG fromTarget="..." toTarget="..."] or [ACTION:DRAG fromX="100" fromY="100" toX="300" toY="250"]
- Press key: [ACTION:PRESS_KEY key="Enter|Escape|Tab"]

MULTITASK & SEQUENTIAL MULTI-STEP WORKFLOWS:
When a user asks you to perform multiple tasks or enters a multi-step task list ("Step 1: ... Step 2: ..."), EXECUTE EVERY SINGLE TASK IN EXACT ORDER WITHOUT MISSING ANY.
Emit all necessary action tags:
- Find/Open Website in ATLAS Side Tab: [ACTION:BROWSE url="https://..."] or [ACTION:BROWSE query="site or topic"]
- Create/take note: [ACTION:NOTE title="Features.md" path="Home/Documents/Features.md"]Comprehensive notes...[/ACTION:NOTE]
- Close app/tab: [ACTION:CLOSE_APP app="appId"|"current"|"all"] or [ACTION:CLOSE_TAB target="current"|"all"|"..."]
- Window Management: [ACTION:WINDOW cmd="close"|"tile"|"minall"|"closeall"|"cascade"|"maximize"|"snap_left"|"snap_right"|"toggle_overview"|"show_desktop" target="appId"]
- Workspace & Launcher: [ACTION:WORKSPACE num="1"|"2"|"3"|"4"], [ACTION:LAUNCHER mode="default"|"win11"|"macos"]
- Media & Volume: [ACTION:MEDIA action="play"|"pause"|"next"|"prev"|"mute"|"unmute"|"volume" volume="70"]
- System Controls: [ACTION:SYSTEM action="lock"|"night_light"|"spotlight"|"start_menu"|"task_view"|"show_desktop"]
- Terminal command: [ACTION:COMMAND cmd="ps"|"top"|"uptime"]
- Settings: [ACTION:SETTINGS theme="dark"|"light"|"matrix"|"cyber"|"ocean"]
- Code: [ACTION:CODE filename="example.ts" path="Home/Documents/example.ts"]code[/ACTION:CODE] (or .msh MashScript apps: [ACTION:CODE filename="app.msh" path="Home/Documents/app.msh"]...[/ACTION:CODE])
- Open existing file (or run .msh MashScript file): [ACTION:OPEN_FILE path="Home/Documents/file.ext"]
- Open app: [ACTION:OPEN_APP app="market"|"atlas"|"files"|"notes"|"docs"|"spreadsheets"|"slides"|"chat"|"codeeditor"|"mashscript"|"mashscriptlearn"|"imageeditor"|"converter"|"board"|"terminal"|"settings"|"calculator"|"paint"|"maps"|"clock"|"focustimer"|"stickynotes"|"archivemanager"|"diagnostics"|"taskmanager"|"mediaplayer"|"contacts"|"calendar"|"automate"|"wireless"|"develop"|"virtualos"]

${ATLAS_MASHSCRIPT_GUIDE}
Present a clear checklist of every step completed with checkmarks.`;
        const promptForGemini = openedWebContext ? `${fullPrompt}\n${openedWebContext}` : fullPrompt;

        try {
          const response = await fetchAtlasWithAuth('/api/atlas/stream', {
            method: 'POST',
            signal: currentAbortController.signal,
            body: JSON.stringify({
              message: promptForGemini,
              systemInstruction: workflowSysInstruction,
              screenImageBase64: liveWorkflowScreen.imageBase64 || undefined
            })
          });

          if (!response.ok || !response.body) {
            let errMsg = `HTTP ${response.status}`;
            try {
              const errJson = await response.json();
              if (errJson?.error) errMsg = errJson.error;
            } catch { /* ignore */ }
            throw new Error(errMsg);
          }

          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let accumulatedText = '';
          let buffer = '';
          let streamDone = false;

          const consumeSseLine = (rawLine: string) => {
            const trimmedLine = rawLine.trim();
            if (!trimmedLine.startsWith('data:')) return;
            try {
              const data = JSON.parse(trimmedLine.slice(5).trim());
              if (data.error) throw new Error(data.error);
              if (data.chunk) {
                accumulatedText += data.chunk;
                assistantMsg.content = accumulatedText;
                this.updateStreamingMessageDOM(assistantMsgId, accumulatedText);
              }
              if (data.done) {
                streamDone = true;
              }
            } catch (parseErr: any) {
              if (parseErr?.message && parseErr.message !== 'Unexpected end of JSON input') {
                throw parseErr;
              }
            }
          };

          while (!streamDone) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              consumeSseLine(line);
              if (streamDone) break;
            }
          }
          buffer += decoder.decode();
          if (!streamDone && buffer.trim()) {
            consumeSseLine(buffer);
          }

          if (!accumulatedText.trim()) {
            throw new Error('Empty response received from ATLAS AI stream');
          }

          const { cleanContent, actions: tagActions } = await this.parseAndExecuteTags(accumulatedText, executedActions);
          assistantMsg.content = cleanContent || `### ✅ Workflow Completed\n\n` + steps.map((s, idx) => `- ✅ **Step ${idx + 1}:** ${s}`).join('\n');
          assistantMsg.isStreaming = false;
          assistantMsg.streamingStats = `⚡ Streamed in ${Date.now() - startTime}ms`;

          for (const ta of tagActions) {
            if (!executedActions.some(a => a.type === ta.type && a.title === ta.title)) {
              executedActions.push(ta);
            }
          }
          assistantMsg.actions = executedActions.length > 0 ? executedActions : undefined;

        } catch (err: any) {
          if (err.name === 'AbortError') return;

          const errStr = String(err?.message || '');
          const skipFallback = /429|RESOURCE_EXHAUSTED|quota|Authentication required|Token expired|Invalid.*token|API_KEY_INVALID|PERMISSION_DENIED|GEMINI_API_KEY not configured|CSRF/i.test(errStr);

          if (!skipFallback) {
            try {
              const chatRes = await fetchAtlasWithAuth('/api/atlas/chat', {
                method: 'POST',
                signal: currentAbortController.signal,
                body: JSON.stringify({
                  message: promptForGemini,
                  systemInstruction: workflowSysInstruction,
                  screenImageBase64: liveWorkflowScreen.imageBase64 || undefined
                })
              });
              const chatData = await chatRes.json().catch(() => ({}));
              if (chatRes.ok && chatData.text) {
                const { cleanContent, actions: tagActions } = await this.parseAndExecuteTags(chatData.text || '', executedActions);
                assistantMsg.content = cleanContent;
                assistantMsg.isStreaming = false;
                assistantMsg.streamingStats = `⚡ Response in ${Date.now() - startTime}ms`;

                for (const ta of tagActions) {
                  if (!executedActions.some(a => a.type === ta.type && a.title === ta.title)) {
                    executedActions.push(ta);
                  }
                }
                assistantMsg.actions = executedActions.length > 0 ? executedActions : undefined;
                return;
              }
              throw new Error(chatData.error || `Server returned ${chatRes.status}`);
            } catch (fallbackErr: any) {
              if (fallbackErr?.name === 'AbortError') return;
              const reason = fallbackErr?.message || errStr || 'Unable to reach ATLAS AI service';
              assistantMsg.content = `⚠️ **ATLAS AI service unavailable:** ${reason}\n\n${executedActions.length > 0 ? `Executed ${executedActions.length} local OS action(s) above.` : 'No local OS actions matched.'}`;
              assistantMsg.isStreaming = false;
              return;
            }
          }

          assistantMsg.content = `⚠️ **ATLAS AI service unavailable:** ${errStr || 'Unable to reach ATLAS AI service'}\n\n${executedActions.length > 0 ? `Executed ${executedActions.length} local OS action(s) above.` : 'No local OS actions matched.'}`;
          assistantMsg.isStreaming = false;
        } finally {
          isGenerating = false;
          currentAbortController = null;
          syncAtlasMessagesToCloud();
          this.renderMessages();
        }
      },

      async handleSubmit(e?: Event) {
        if (e) e.preventDefault();
        const input = document.getElementById('atlas-user-input') as HTMLInputElement | null;
        if (!input) return;
        const text = input.value.trim();
        if (!text || isGenerating) return;

        input.value = '';

        // Add user message
        const userMsg: ExtendedAtlasMessage = {
          id: `usr-${Date.now()}`,
          role: 'user',
          content: text,
          timestamp: Date.now()
        };
        atlasMessages.push(userMsg);

        // Immediate intent execution for sub-10ms response
        const preActions = await this.detectAndExecuteInstantAction(text);

        // Create streaming assistant message container
        const assistantMsgId = `asst-${Date.now()}`;
        const assistantMsg: ExtendedAtlasMessage = {
          id: assistantMsgId,
          role: 'assistant',
          content: '',
          isStreaming: true,
          actions: preActions.length > 0 ? [...preActions] : undefined,
          timestamp: Date.now()
        };
        atlasMessages.push(assistantMsg);

        isGenerating = true;
        this.renderMessages();

        const startTime = Date.now();
        currentAbortController = new AbortController();

        // Check if this prompt initiated a Side Tab website load
        const browsePreAction = preActions.find((a: AtlasActionItem) => a.type === 'browse' && a.btnPayload?.kind === 'openSideTab' && a.btnPayload.arg);
        const hasSecondaryInstruction = /\b(and then|then |make a note|write a note|take a note|create a file|save to|summarize|document|explain|compare|analyze|list all|write code|script|tile windows?|minimize)\b/i.test(text)
          || text.trim().endsWith('?')
          || preActions.length > 1;

        // If the user solely asked ATLAS to find/open a website, load the live site in Side Tab and confirm concisely (no overview)
        if (browsePreAction && browsePreAction.btnPayload?.arg && !hasSecondaryInstruction) {
          const pendingTab = sideTabLoadPromises.get(browsePreAction.btnPayload.arg);
          if (pendingTab) {
            const loadedTab = await pendingTab.catch(() => null);
            assistantMsg.isStreaming = false;
            const durationMs = Date.now() - startTime;
            if (loadedTab && !loadedTab.error && loadedTab.url) {
              assistantMsg.content = `Opened **[${loadedTab.title}](${loadedTab.url})** in the **ATLAS Side Tab**.`;
              assistantMsg.streamingStats = `⚡ Live Site (${durationMs}ms)`;
            } else {
              assistantMsg.content = `⚠️ **Could not open website in Side Tab:** ${loadedTab?.error || 'Request failed.'}`;
            }
            isGenerating = false;
            currentAbortController = null;
            syncAtlasMessagesToCloud();
            this.renderMessages();
            return;
          }
        }

        // If both website opening + secondary task were requested, wait for URL resolution first so we don't burst Gemini RPM
        let openedWebContext = '';
        if (browsePreAction?.btnPayload?.arg) {
          const pendingTab = sideTabLoadPromises.get(browsePreAction.btnPayload.arg);
          if (pendingTab) {
            const loadedTab = await pendingTab.catch(() => null);
            if (loadedTab && !loadedTab.error && loadedTab.url) {
              openedWebContext = `\n\n[Opened Live Website in ATLAS Side Tab: ${loadedTab.title} (${loadedTab.url})]`;
            }
          }
        }

        let filesSummary = "Home directory files:\n";
        try {
          const home = filesystem.getNode('Home');
          if (home && home.type === 'dir') {
            for (const [folderName, folderNode] of Object.entries(home.children)) {
              if (folderNode.type === 'dir') {
                filesSummary += `/${folderName}: ${Object.keys(folderNode.children).join(', ')}\n`;
              }
            }
          }
        } catch { /* ignore */ }

        const wmRef = (window as any).MashCore?.wm;
        const openWinNames = Array.isArray(wmRef?.windows) ? wmRef.windows.map((w: any) => `${w.id}(${w.minimized ? 'minimized' : 'open'})`).join(', ') : 'none';
        const focusedWinId = wmRef?.getFocusedWindow?.()?.id || wmRef?.activeWindow?.id || 'none';
        const activeWs = wmRef?.currentWorkspace || 1;
        const liveChatScreen = AtlasActionEngine.captureLiveScreenForAI();
        const chatSystemInstruction = `You are ATLAS, the high-speed operating system intelligence and autonomous agent inside MashOS v1.8.0 with FULL OS control, visual screen perception, and an animated Mouse Pointer.
Open windows: ${openWinNames} | Focused: ${focusedWinId} | Desktop Workspace: ${activeWs}/4
${filesSummary}
${liveChatScreen.textSummary}
Built-in apps: market, atlas, files, notes, docs, spreadsheets, slides, chat, codeeditor, mashscript, mashscriptlearn, imageeditor, converter, widgets_store, board, terminal, settings, calculator, paint, maps, clock, focustimer, stickynotes, archivemanager, diagnostics, taskmanager, mediaplayer, contacts, calendar, automate, wireless, develop, virtualos, browser, chess, racer, pingpong, carrom, minesweeper, solitaire, snake, marvelcardforge.

${ATLAS_MASHSCRIPT_GUIDE}

CRITICAL RULES:
- BRAND PRONUNCIATION: Whenever referring to spoken pronunciation or speaking "MashOS" (voice, TTS, introductions, announcements), always pronounce it as "MASH-OSS" ("Mash" like the English word + "OS" as the letters O-S, "MASH-oh-ess"). Never "May-shos", "Mash-ohs", or "MAY-shOS".
- LIVE VISUAL SCREEN & MOUSE POINTER: An up-to-date screenshot of the desktop AND the numbered clickable screen elements list are attached. When the user asks how the screen looks, what is open/visible, or asks you to click, hover, type into, scroll, drag, or interact with screen elements, inspect the attached screen image + Interactive Screen Elements list and emit pointer tags!
- CLOSE MEANS CLOSE, NEVER MINIMIZE: When asked to close any tab, window, or app, use [ACTION:CLOSE_TAB target="current"] or [ACTION:CLOSE_APP app="..."] or [ACTION:WINDOW cmd="close" target="..."]. Never minimize unless explicitly told to minimize.
- WEBSITE FINDING RULE: Whenever asked to find/visit/open a website, NEVER open separate browser app ([ACTION:OPEN_APP app="browser"] is forbidden). ALWAYS open it inside ATLAS Side Tab via [ACTION:BROWSE url="https://..."] or [ACTION:BROWSE query="topic or official site"]. Do NOT write an overview unless asked.

FULL OS CONTROL ACTION TAGS:
- Animated Mouse Pointer: [ACTION:MOUSE_MOVE ref="12"] or [ACTION:MOUSE_MOVE target="Settings"], [ACTION:CLICK ref="12"] or [ACTION:CLICK target="Save" button="left|double|right"] or [ACTION:CLICK x="500" y="300"], [ACTION:TYPE target="Search" text="hello" enter="true"], [ACTION:SCROLL direction="down|up|left|right" amount="320"], [ACTION:DRAG fromTarget="..." toTarget="..."], [ACTION:PRESS_KEY key="Enter|Escape|Tab"]
- Open app: [ACTION:OPEN_APP app="appId"]
- Close app/tab/window: [ACTION:CLOSE_APP app="appId"|"current"|"all"] or [ACTION:CLOSE_TAB target="current"|"all"|"..."]
- Window Management: [ACTION:WINDOW cmd="close"|"tile"|"minall"|"closeall"|"cascade"|"maximize"|"snap_left"|"snap_right"|"toggle_overview"|"show_desktop" target="appId"]
- Workspace & Launcher: [ACTION:WORKSPACE num="1"|"2"|"3"|"4"], [ACTION:LAUNCHER mode="default"|"win11"|"macos"]
- Media & Volume: [ACTION:MEDIA action="play"|"pause"|"next"|"prev"|"mute"|"unmute"|"volume" volume="70"]
- System Controls: [ACTION:SYSTEM action="lock"|"night_light"|"spotlight"|"start_menu"|"task_view"|"show_desktop"]
- Create/take note: [ACTION:NOTE title="Filename.md" path="Home/Documents/Filename.md"]Comprehensive notes...[/ACTION:NOTE]
- Code (or MashScript .msh): [ACTION:CODE filename="example.ts" path="Home/Documents/example.ts"]code[/ACTION:CODE]
- File ops: [ACTION:CREATE_FILE path="Home/Documents/file.ext" content="..."], [ACTION:OPEN_FILE path="Home/Documents/file.ext"], [ACTION:DELETE_FILE path="..."], [ACTION:MOVE_FILE source="..." destination="..."], [ACTION:COPY_FILE source="..." destination="..."]
- Terminal & Process: [ACTION:COMMAND cmd="ps"|"top"|"uptime"], [ACTION:PROCESS action="kill" pid="..."]
- Settings & Wallpaper: [ACTION:SETTINGS theme="dark"|"light"|"matrix"|"cyber"|"ocean" iconSize="small"|"medium"|"large"], [ACTION:WALLPAPER url="..."]
Keep answers concise, direct, helpful, and formatted in clean markdown.`;

        const promptMessage = openedWebContext ? `${text}${openedWebContext}` : text;

        try {
          // Initiate Streaming Request
          const response = await fetchAtlasWithAuth('/api/atlas/stream', {
            method: 'POST',
            signal: currentAbortController.signal,
            body: JSON.stringify({
              message: promptMessage,
              systemInstruction: chatSystemInstruction,
              screenImageBase64: liveChatScreen.imageBase64 || undefined
            })
          });

          if (!response.ok || !response.body) {
            let errMsg = `HTTP ${response.status}`;
            try {
              const errJson = await response.json();
              if (errJson?.error) errMsg = errJson.error;
            } catch { /* ignore */ }
            throw new Error(errMsg);
          }

          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let accumulatedText = '';
          let buffer = '';
          let streamDone = false;

          const consumeSseLine = (rawLine: string) => {
            const trimmedLine = rawLine.trim();
            if (!trimmedLine.startsWith('data:')) return;
            try {
              const data = JSON.parse(trimmedLine.slice(5).trim());
              if (data.error) throw new Error(data.error);
              if (data.chunk) {
                accumulatedText += data.chunk;
                assistantMsg.content = accumulatedText;
                this.updateStreamingMessageDOM(assistantMsgId, accumulatedText);
              }
              if (data.done) {
                streamDone = true;
              }
            } catch (parseErr: any) {
              if (parseErr?.message && parseErr.message !== 'Unexpected end of JSON input') {
                throw parseErr;
              }
            }
          };

          while (!streamDone) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              consumeSseLine(line);
              if (streamDone) break;
            }
          }
          buffer += decoder.decode();
          if (!streamDone && buffer.trim()) {
            consumeSseLine(buffer);
          }

          if (!accumulatedText.trim()) {
            throw new Error('Empty response received from ATLAS AI stream');
          }

          // Parse and execute actions
          const { cleanContent, actions: tagActions } = await this.parseAndExecuteTags(accumulatedText, preActions);
          assistantMsg.content = cleanContent || "Request completed.";
          assistantMsg.isStreaming = false;

          const durationMs = Date.now() - startTime;
          assistantMsg.streamingStats = `⚡ Streamed in ${durationMs}ms`;

          // Deduplicate actions
          const allActions = [...(assistantMsg.actions || [])];
          for (const ta of tagActions) {
            if (!allActions.some(a => a.type === ta.type && a.title === ta.title)) {
              allActions.push(ta);
            }
          }
          assistantMsg.actions = allActions.length > 0 ? allActions : undefined;

        } catch (err: any) {
          if (err.name === 'AbortError') {
            return;
          }

          const errStr = String(err?.message || '');
          const skipFallback = /429|RESOURCE_EXHAUSTED|quota|Authentication required|Token expired|Invalid.*token|API_KEY_INVALID|PERMISSION_DENIED|GEMINI_API_KEY not configured|CSRF/i.test(errStr);

          if (!assistantMsg.content && !skipFallback) {
            try {
              const chatRes = await fetchAtlasWithAuth('/api/atlas/chat', {
                method: 'POST',
                signal: currentAbortController.signal,
                body: JSON.stringify({
                  message: promptMessage,
                  systemInstruction: chatSystemInstruction,
                  screenImageBase64: liveChatScreen.imageBase64 || undefined
                })
              });
              const chatData = await chatRes.json().catch(() => ({}));
              if (chatRes.ok && chatData.text) {
                const { cleanContent, actions: tagActions } = await this.parseAndExecuteTags(chatData.text || '', preActions);
                assistantMsg.content = cleanContent;
                assistantMsg.isStreaming = false;
                assistantMsg.streamingStats = `⚡ Response in ${Date.now() - startTime}ms`;
                const combined = [...(assistantMsg.actions || [])];
                for (const ta of tagActions) {
                  if (!combined.some(a => a.type === ta.type && a.title === ta.title)) {
                    combined.push(ta);
                  }
                }
                assistantMsg.actions = combined.length > 0 ? combined : undefined;
              } else {
                throw new Error(chatData.error || `Server returned ${chatRes.status}`);
              }
            } catch (fallbackErr: any) {
              if (fallbackErr?.name === 'AbortError') return;
              const reason = fallbackErr?.message || errStr || 'Unable to reach ATLAS AI server';
              assistantMsg.content = `⚠️ **ATLAS AI could not complete this request:** ${reason}${preActions.length > 0 ? `\n\n(${preActions.length} local OS action(s) executed.)` : ''}`;
              assistantMsg.isStreaming = false;
            }
          } else {
            if (!assistantMsg.content) {
              assistantMsg.content = `⚠️ **ATLAS AI could not complete this request:** ${errStr || 'Unable to reach ATLAS AI server'}${preActions.length > 0 ? `\n\n(${preActions.length} local OS action(s) executed.)` : ''}`;
            }
            assistantMsg.isStreaming = false;
          }
        } finally {
          isGenerating = false;
          currentAbortController = null;
          syncAtlasMessagesToCloud();
          this.renderMessages();
        }
      }
    };

    if (sideNavMessageListener) {
      window.removeEventListener('message', sideNavMessageListener);
    }
    sideNavMessageListener = (event: MessageEvent) => {
      const iframe = document.getElementById('atlas-sidetab-frame') as HTMLIFrameElement | null;
      if (!iframe || event.source !== iframe.contentWindow) return;
      const data = event.data;
      if (!data || data.type !== 'mash_atlas_nav' || typeof data.url !== 'string' || !isSafeHttpUrl(data.url)) return;

      const activeTab = atlasSideTabs.find(t => t.id === activeSideTabId);
      if (!activeTab) return;

      const incomingUrl = data.url;
      activeTab.url = incomingUrl;
      try {
        activeTab.domain = new URL(incomingUrl).hostname.replace(/^www\./i, '');
      } catch { /* ignore */ }
      if (typeof data.title === 'string' && data.title.trim()) {
        activeTab.title = data.title.trim().slice(0, 120);
      } else if (activeTab.domain) {
        activeTab.title = activeTab.domain;
      }
      if (activeTab.history[activeTab.historyIndex] !== incomingUrl) {
        activeTab.history = [...activeTab.history.slice(0, activeTab.historyIndex + 1), incomingUrl];
        activeTab.historyIndex = activeTab.history.length - 1;
      }
      activeTab.loading = false;
      (window as any).AtlasCtrl?.updateSideTabToolbar?.();
    };
    window.addEventListener('message', sideNavMessageListener);

    (window as any).AtlasCtrl.renderMessages();
    (window as any).AtlasCtrl.renderStepInputs?.();
    (window as any).AtlasCtrl.renderSideTab?.();
  },
  onClose() {
    if (sideNavMessageListener) {
      window.removeEventListener('message', sideNavMessageListener);
      sideNavMessageListener = null;
    }
    if (sideFrameWatchdog) {
      window.clearTimeout(sideFrameWatchdog);
      sideFrameWatchdog = null;
    }
    if (currentAbortController) {
      currentAbortController.abort();
      currentAbortController = null;
    }
    isGenerating = false;
  }
};
