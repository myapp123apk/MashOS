// MashScript Runtime Services: Sandboxed FS, Permissions, Data Store, Collections, OS Integration & Networking
// Zero eval() / new Function(). Strict sandbox & permission enforcement.

import { filesystem } from '../filesystem.ts';
import { notifications } from '../notifications.ts';
import { osAlert, osConfirm, osPrompt } from '../osDialog.ts';
import { settings } from '../settings.ts';
import { soundSystem } from '../soundSystem.ts';

export const MASHSCRIPT_SANDBOX_DIR = 'Home/Documents/MashScript';

export type MashPermissionName =
  | 'files'
  | 'network'
  | 'wallpaper'
  | 'notifications'
  | 'media'
  | 'system'
  | 'clipboard'
  | 'storage'
  | string;

export interface MashAppMetadata {
  id: string;
  name: string;
  version: string;
  icon: string;
  description: string;
  author: string;
}

export interface MashFileInfo {
  name: string;
  path: string;
  size: number;
  type: 'file' | 'dir';
  modified: number;
}

const VALID_PERMISSIONS = new Set([
  'files',
  'network',
  'wallpaper',
  'notifications',
  'media',
  'system',
  'clipboard',
  'storage'
]);

const DEFAULT_GRANTED = new Set(['notifications', 'media', 'storage', 'clipboard', 'system', 'files']);

export function normalizeAppStorageId(name: string): string {
  const slug = String(name || 'mash_app')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return slug || 'mash_app';
}

export function sanitizeSandboxPath(rawName: string, baseDir: string = MASHSCRIPT_SANDBOX_DIR): string | null {
  let clean = String(rawName || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean) return null;
  if (clean.includes('\0')) return null;

  const baseNorm = baseDir.replace(/\/+$/, '');
  const baseLower = baseNorm.toLowerCase();
  if (clean.toLowerCase().startsWith('home/')) {
    if (!clean.toLowerCase().startsWith(baseLower)) {
      return null;
    }
    clean = clean.slice(baseNorm.length).replace(/^\/+/, '');
    if (!clean) return null;
  }

  const parts = clean.split('/').filter((p) => p && p !== '.');
  if (parts.some((p) => p === '..')) return null;
  const safeParts = parts.map((p) => p.replace(/[^a-zA-Z0-9._\- ]/g, '_').trim()).filter(Boolean);
  if (safeParts.length === 0) return null;
  return `${baseNorm}/${safeParts.join('/')}`;
}

export function sanitizeSafeHttpUrl(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizePlainText(input: string): string {
  return String(input ?? '')
    .replace(/[<>]/g, '')
    .replace(/javascript:/gi, '')
    .replace(/on\w+\s*=/gi, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim();
}

export function validateMashInput(value: any, rule: string): boolean {
  const str = String(value ?? '');
  const r = String(rule || 'required').trim().toLowerCase();
  switch (r) {
    case 'required':
    case 'notempty':
    case 'nonempty':
      return str.trim().length > 0;
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str.trim());
    case 'url':
      return sanitizeSafeHttpUrl(str) !== null;
    case 'number':
    case 'numeric':
      return str.trim() !== '' && Number.isFinite(Number(str));
    case 'integer':
    case 'int':
      return /^-?\d+$/.test(str.trim());
    case 'alpha':
      return /^[a-zA-Z\s]+$/.test(str);
    case 'alphanumeric':
      return /^[a-zA-Z0-9\s_-]+$/.test(str);
    case 'phone':
      return /^[+]?[\d\s\-()]{7,20}$/.test(str.trim());
    case 'color':
      return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(str.trim());
    default: {
      if (r.startsWith('min:')) {
        const minLen = Number(r.slice(4));
        return Number.isFinite(minLen) ? str.length >= minLen : false;
      }
      if (r.startsWith('max:')) {
        const maxLen = Number(r.slice(4));
        return Number.isFinite(maxLen) ? str.length <= maxLen : false;
      }
      return str.trim().length > 0;
    }
  }
}

export class MashPermissionManager {
  private declared = new Set<string>();
  private granted = new Set<string>();
  private denied = new Set<string>();
  private appMeta: MashAppMetadata;

  constructor(appMeta: MashAppMetadata) {
    this.appMeta = appMeta;
    DEFAULT_GRANTED.forEach((p) => this.granted.add(p));
  }

  define(perm: string): void {
    const p = this.normalize(perm);
    if (!p) return;
    this.declared.add(p);
  }

  private normalize(perm: string): string {
    return String(perm || '').trim().toLowerCase();
  }

  check(perm: string): boolean {
    const p = this.normalize(perm);
    if (this.denied.has(p)) return false;
    return this.granted.has(p);
  }

  revoke(perm: string): void {
    const p = this.normalize(perm);
    this.granted.delete(p);
    this.denied.add(p);
  }

  grantSilently(perm: string): void {
    const p = this.normalize(perm);
    if (!p) return;
    this.declared.add(p);
    this.denied.delete(p);
    this.granted.add(p);
  }

  async request(perm: string): Promise<boolean> {
    const p = this.normalize(perm);
    if (!p) return false;
    this.declared.add(p);
    if (this.granted.has(p)) return true;

    const label = VALID_PERMISSIONS.has(p) ? p : `"${p}"`;
    const descriptions: Record<string, string> = {
      network: 'make web requests to external URLs',
      wallpaper: 'change your MashOS desktop wallpaper',
      files: `read and write files inside ${MASHSCRIPT_SANDBOX_DIR}`,
      notifications: 'show MashOS notifications',
      media: 'play audio and video media',
      system: 'access basic system info and open apps',
      clipboard: 'copy text to your clipboard',
      storage: 'save app data locally'
    };
    const reason = descriptions[p] || `use the ${label} permission`;
    const allowed = await osConfirm({
      title: `Permission Request · ${this.appMeta.name}`,
      message: `"${this.appMeta.name}" would like permission to ${reason}.`,
      confirmText: 'Allow',
      cancelText: 'Deny'
    });
    if (allowed) {
      this.denied.delete(p);
      this.granted.add(p);
    } else {
      this.granted.delete(p);
      this.denied.add(p);
    }
    return allowed;
  }

  list(): string[] {
    return Array.from(this.granted);
  }

  declaredList(): string[] {
    return Array.from(this.declared);
  }
}

export class MashSandboxFS {
  private baseDir: string;
  private perms: MashPermissionManager;

  constructor(perms: MashPermissionManager, baseDir: string = MASHSCRIPT_SANDBOX_DIR) {
    this.perms = perms;
    this.baseDir = baseDir;
  }

  getSandboxRoot(): string {
    return this.baseDir;
  }

  private ensurePermission(): void {
    if (!this.perms.check('files')) {
      throw new Error('PERMISSION_DENIED: files');
    }
  }

  private ensureFolderChain(folderPath: string): void {
    const parts = folderPath.split('/').filter(Boolean);
    let current = parts[0] || 'Home';
    for (let i = 1; i < parts.length; i++) {
      current = `${current}/${parts[i]}`;
      if (!filesystem.getNode(current)) {
        filesystem.createFolder(current);
      }
    }
  }

  private resolve(rawPath: string): string {
    const safe = sanitizeSandboxPath(rawPath, this.baseDir);
    if (!safe) {
      throw new Error(`SECURITY_ERROR: Path "${rawPath}" escapes sandbox ${this.baseDir}`);
    }
    return safe;
  }

  private resolveDirOrRoot(rawPath?: string): string {
    const trimmed = String(rawPath || '').trim();
    if (!trimmed || trimmed === '.' || trimmed === '/') {
      this.ensureFolderChain(this.baseDir);
      return this.baseDir;
    }
    return this.resolve(trimmed);
  }

  saveFile(rawPath: string, content: string): string {
    this.ensurePermission();
    const safePath = this.resolve(rawPath);
    const parent = safePath.split('/').slice(0, -1).join('/');
    this.ensureFolderChain(parent);
    const existing = filesystem.getNode(safePath);
    if (existing && existing.type === 'file') {
      filesystem.writeFile(safePath, String(content ?? ''), 'text/plain');
    } else {
      filesystem.createFile(safePath, String(content ?? ''), 'text/plain');
    }
    return safePath;
  }

  readFileSync(rawPath: string): string {
    this.ensurePermission();
    const safePath = this.resolve(rawPath);
    const node = filesystem.getNode(safePath);
    if (!node || node.type !== 'file') return '';
    return node.content || '';
  }

  async readFile(rawPath: string): Promise<string> {
    this.ensurePermission();
    const safePath = this.resolve(rawPath);
    const node = filesystem.getNode(safePath);
    if (!node || node.type !== 'file') return '';
    const full = await filesystem.ensureFileContent(safePath);
    return typeof full === 'string' ? full : node.content || '';
  }

  deleteFile(rawPath: string): boolean {
    this.ensurePermission();
    const safePath = this.resolve(rawPath);
    const node = filesystem.getNode(safePath);
    if (!node || node.type !== 'file') return false;
    return filesystem.deleteItem(safePath, true);
  }

  rename(rawPath: string, newName: string): boolean {
    this.ensurePermission();
    const safePath = this.resolve(rawPath);
    const cleanNew = String(newName || '').trim().replace(/[/\\]/g, '_').replace(/[^a-zA-Z0-9._\- ]/g, '_');
    if (!cleanNew || cleanNew === '..' || cleanNew === '.') {
      throw new Error(`SECURITY_ERROR: Invalid target name "${newName}"`);
    }
    return filesystem.rename(safePath, cleanNew);
  }

  copyFile(sourceRaw: string, destRaw: string): string {
    this.ensurePermission();
    const srcPath = this.resolve(sourceRaw);
    const node = filesystem.getNode(srcPath);
    if (!node || node.type !== 'file') {
      throw new Error(`File not found: ${sourceRaw}`);
    }
    let targetPath = this.resolve(destRaw);
    const targetNode = filesystem.getNode(targetPath);
    if (targetNode && targetNode.type === 'dir') {
      targetPath = `${targetPath}/${node.name}`;
    }
    return this.saveFile(targetPath, node.content || '');
  }

  moveFile(sourceRaw: string, destFolderRaw: string): boolean {
    this.ensurePermission();
    const srcPath = this.resolve(sourceRaw);
    const destFolder = this.resolveDirOrRoot(destFolderRaw);
    this.ensureFolderChain(destFolder);
    return filesystem.move(srcPath, destFolder);
  }

  exists(rawPath: string): boolean {
    this.ensurePermission();
    const safePath = this.resolve(rawPath);
    return filesystem.getNode(safePath) !== null;
  }

  createFolder(rawPath: string): string {
    this.ensurePermission();
    const safePath = this.resolve(rawPath);
    this.ensureFolderChain(safePath);
    return safePath;
  }

  deleteFolder(rawPath: string): boolean {
    this.ensurePermission();
    const safePath = this.resolve(rawPath);
    const node = filesystem.getNode(safePath);
    if (!node || node.type !== 'dir') return false;
    return filesystem.deleteItem(safePath, true);
  }

  listFiles(rawFolder?: string): string[] {
    this.ensurePermission();
    const dirPath = this.resolveDirOrRoot(rawFolder);
    const node = filesystem.getNode(dirPath);
    if (!node || node.type !== 'dir' || !node.children) return [];
    return Object.entries(node.children)
      .filter(([, child]) => (child as any)?.type === 'file')
      .map(([name]) => name)
      .sort();
  }

  listFolders(rawFolder?: string): string[] {
    this.ensurePermission();
    const dirPath = this.resolveDirOrRoot(rawFolder);
    const node = filesystem.getNode(dirPath);
    if (!node || node.type !== 'dir' || !node.children) return [];
    return Object.entries(node.children)
      .filter(([, child]) => (child as any)?.type === 'dir')
      .map(([name]) => name)
      .sort();
  }

  getInfo(rawPath: string): MashFileInfo | null {
    this.ensurePermission();
    const safePath = this.resolve(rawPath);
    const node = filesystem.getNode(safePath);
    if (!node) return null;
    const size = node.type === 'file' ? new Blob([node.content || '']).size : Object.keys(node.children || {}).length;
    return {
      name: node.name,
      path: safePath,
      size,
      type: node.type,
      modified: node.modified || Date.now()
    };
  }

  getSize(rawPath: string): number {
    return this.getInfo(rawPath)?.size ?? 0;
  }

  getName(rawPath: string): string {
    const clean = String(rawPath || '').replace(/\\/g, '/').trim();
    const parts = clean.split('/').filter(Boolean);
    return parts[parts.length - 1] || '';
  }

  exportFile(rawPath: string): boolean {
    this.ensurePermission();
    const safePath = this.resolve(rawPath);
    const node = filesystem.getNode(safePath);
    if (!node || node.type !== 'file') return false;
    const blob = new Blob([node.content || ''], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = node.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  importFile(): Promise<{ name: string; content: string; path: string } | null> {
    this.ensurePermission();
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.txt,.json,.csv,.md,.msh';
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) {
          resolve(null);
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const content = String(reader.result ?? '');
          try {
            const path = this.saveFile(file.name, content);
            resolve({ name: file.name, content, path });
          } catch {
            resolve({ name: file.name, content, path: '' });
          }
        };
        reader.onerror = () => resolve(null);
        reader.readAsText(file);
      };
      input.oncancel = () => resolve(null);
      input.click();
    });
  }
}

export class MashDataStore {
  private storageKey: string;
  private settingsKey: string;
  private collectionsKey: string;
  private stateKey: string;
  private memoryFallback = new Map<string, string>();

  constructor(appId: string) {
    const slug = normalizeAppStorageId(appId);
    this.storageKey = `mashscript_data_${slug}`;
    this.settingsKey = `mashscript_settings_${slug}`;
    this.collectionsKey = `mashscript_collections_${slug}`;
    this.stateKey = `mashscript_state_${slug}`;
  }

  private readRaw(key: string): Record<string, any> {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : this.memoryFallback.get(key) || null;
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private writeRaw(key: string, data: Record<string, any>): void {
    try {
      const serialized = JSON.stringify(data);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, serialized);
      } else {
        this.memoryFallback.set(key, serialized);
      }
    } catch {
      // Ignore quota errors cleanly
    }
  }

  save(key: string, value: any): void {
    const all = this.readRaw(this.storageKey);
    all[key] = value;
    this.writeRaw(this.storageKey, all);
  }

  load(key: string, fallback: any = ''): any {
    const all = this.readRaw(this.storageKey);
    return Object.prototype.hasOwnProperty.call(all, key) ? all[key] : fallback;
  }

  delete(key: string): void {
    const all = this.readRaw(this.storageKey);
    delete all[key];
    this.writeRaw(this.storageKey, all);
  }

  update(key: string, value: any): void {
    const all = this.readRaw(this.storageKey);
    const existing = all[key];
    if (existing && typeof existing === 'object' && !Array.isArray(existing) && value && typeof value === 'object' && !Array.isArray(value)) {
      all[key] = { ...existing, ...value };
    } else {
      all[key] = value;
    }
    this.writeRaw(this.storageKey, all);
  }

  clear(): void {
    this.writeRaw(this.storageKey, {});
  }

  exportAll(): string {
    return JSON.stringify({
      data: this.readRaw(this.storageKey),
      settings: this.readRaw(this.settingsKey),
      collections: this.readRaw(this.collectionsKey)
    }, null, 2);
  }

  importAll(jsonStr: string): boolean {
    try {
      const parsed = JSON.parse(String(jsonStr || '{}'));
      if (!parsed || typeof parsed !== 'object') return false;
      if (parsed.data && typeof parsed.data === 'object') this.writeRaw(this.storageKey, parsed.data);
      if (parsed.settings && typeof parsed.settings === 'object') this.writeRaw(this.settingsKey, parsed.settings);
      if (parsed.collections && typeof parsed.collections === 'object') this.writeRaw(this.collectionsKey, parsed.collections);
      return true;
    } catch {
      return false;
    }
  }

  // Collections
  createCollection(name: string): any[] {
    const all = this.readRaw(this.collectionsKey);
    if (!Array.isArray(all[name])) all[name] = [];
    this.writeRaw(this.collectionsKey, all);
    return all[name];
  }

  getCollection(name: string): any[] {
    const all = this.readRaw(this.collectionsKey);
    return Array.isArray(all[name]) ? all[name] : [];
  }

  addItem(name: string, item: any): any[] {
    const all = this.readRaw(this.collectionsKey);
    const list = Array.isArray(all[name]) ? all[name] : [];
    list.push(item);
    all[name] = list;
    this.writeRaw(this.collectionsKey, all);
    return list;
  }

  removeItem(name: string, match: any): any[] {
    const all = this.readRaw(this.collectionsKey);
    const list = Array.isArray(all[name]) ? all[name] : [];
    const targetStr = String(match ?? '');
    const filtered = list.filter((entry: any) => {
      if (entry === match) return false;
      if (typeof entry === 'object' && entry !== null) {
        return JSON.stringify(entry) !== targetStr && String(entry.id ?? entry.name ?? '') !== targetStr;
      }
      return String(entry) !== targetStr;
    });
    all[name] = filtered;
    this.writeRaw(this.collectionsKey, all);
    return filtered;
  }

  findItem(name: string, query: string): any {
    const list = this.getCollection(name);
    const q = String(query ?? '').toLowerCase();
    return list.find((item: any) => {
      const str = typeof item === 'object' ? JSON.stringify(item) : String(item);
      return str.toLowerCase().includes(q);
    }) ?? '';
  }

  sortItems(name: string, order: 'asc' | 'desc' = 'asc'): any[] {
    const all = this.readRaw(this.collectionsKey);
    const list = Array.isArray(all[name]) ? [...all[name]] : [];
    list.sort((a: any, b: any) => {
      const an = Number(a);
      const bn = Number(b);
      if (!Number.isNaN(an) && !Number.isNaN(bn)) return order === 'desc' ? bn - an : an - bn;
      const cmp = String(a ?? '').localeCompare(String(b ?? ''));
      return order === 'desc' ? -cmp : cmp;
    });
    all[name] = list;
    this.writeRaw(this.collectionsKey, all);
    return list;
  }

  filterItems(name: string, query: string): any[] {
    const list = this.getCollection(name);
    const q = String(query ?? '').toLowerCase();
    return list.filter((item: any) => {
      const str = typeof item === 'object' ? JSON.stringify(item) : String(item);
      return str.toLowerCase().includes(q);
    });
  }

  countItems(name: string): number {
    return this.getCollection(name).length;
  }

  // App Settings
  storeSetting(key: string, value: any): void {
    const all = this.readRaw(this.settingsKey);
    all[key] = value;
    this.writeRaw(this.settingsKey, all);
  }

  loadSetting(key: string, fallback: any = ''): any {
    const all = this.readRaw(this.settingsKey);
    return Object.prototype.hasOwnProperty.call(all, key) ? all[key] : fallback;
  }

  // Lifecycle state
  saveState(vars: Record<string, any>): void {
    const safeVars: Record<string, any> = {};
    for (const [k, v] of Object.entries(vars)) {
      try {
        safeVars[k] = JSON.parse(JSON.stringify(v));
      } catch {
        safeVars[k] = String(v ?? '');
      }
    }
    this.writeRaw(this.stateKey, safeVars);
  }

  restoreState(): Record<string, any> {
    return this.readRaw(this.stateKey);
  }
}

export async function getBatteryStatusInfo(): Promise<{ level: number; charging: boolean; summary: string }> {
  try {
    const nav = navigator as any;
    if (typeof nav.getBattery === 'function') {
      const battery = await nav.getBattery();
      const level = Math.round((battery.level ?? 1) * 100);
      const charging = Boolean(battery.charging);
      return { level, charging, summary: `${level}%${charging ? ' (Charging)' : ''}` };
    }
  } catch {
    // Fallback below
  }
  return { level: 100, charging: true, summary: '100% (AC)' };
}

export function getMashSystemInfo(): Record<string, any> {
  return {
    os: 'MashOS',
    theme: document.documentElement.dataset.theme || (settings as any).theme || 'dark',
    screenWidth: typeof window !== 'undefined' ? window.innerWidth : 1280,
    screenHeight: typeof window !== 'undefined' ? window.innerHeight : 720,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    language: typeof navigator !== 'undefined' ? navigator.language : 'en-US',
    platform: typeof navigator !== 'undefined' ? navigator.platform : 'Web',
    time: new Date().toLocaleTimeString(),
    date: new Date().toLocaleDateString()
  };
}

export function getMashSystemTheme(): string {
  return String((settings as any).theme || document.documentElement.dataset.theme || 'dark');
}

export function setMashWallpaper(url: string, perms: MashPermissionManager): boolean {
  if (!perms.check('wallpaper')) {
    throw new Error('PERMISSION_DENIED: wallpaper');
  }
  const safe = sanitizeSafeHttpUrl(url);
  if (!safe) {
    throw new Error('SECURITY_ERROR: Wallpaper URL must start with http:// or https://');
  }
  settings.applyWallpaper(safe);
  return true;
}

export function openMashNotificationCenter(): void {
  const core = (window as any).MashCore;
  if (typeof core?.toggleNotifications === 'function') {
    core.toggleNotifications();
  }
}

export function openMashSettings(): void {
  (window as any).MashCore?.apps?.open?.('settings');
}

export function closeMashApp(appId: string): void {
  const wm = (window as any).MashCore?.wm;
  if (wm && typeof wm.close === 'function') {
    wm.close(appId);
  }
}

export function openMashFileInViewer(path: string): void {
  void import('../fileAssociations.ts')
    .then(({ openFileInApp }) => openFileInApp(path))
    .catch(() => {
      const node = filesystem.getNode(path);
      if (!node || node.type !== 'file') return;
      const ext = node.name.split('.').pop()?.toLowerCase() || 'txt';
      (window as any)._activeOpenFile = {
        path,
        name: node.name,
        content: node.content || '',
        mime: node.mime || 'text/plain',
        size: node.size,
        ext
      };
      (window as any).MashCore?.apps?.open?.(ext === 'msh' ? 'mashscript' : 'textviewer', { reload: true });
    });
}

export async function showMashDialog(title: string, message: string, defaultValue = ''): Promise<string | null> {
  return osPrompt({ title: title || 'MashScript', message: message || '' }, defaultValue);
}

export async function showMashAlert(title: string, message: string): Promise<void> {
  return osAlert({ title: title || 'MashScript', message: message || '' });
}

export async function showMashConfirm(title: string, message: string): Promise<boolean> {
  return osConfirm({ title: title || 'MashScript', message: message || '' });
}

export function notifyMashOS(title: string, message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info'): void {
  notifications.add(title || 'MashScript', message || '', type, {
    channel: type === 'error' || type === 'success' ? 'toast' : 'notification'
  });
}

export function stopMashSound(): void {
  try {
    soundSystem.pauseTrack();
  } catch {
    // Ignore
  }
}

export interface MashNetworkRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface MashNetworkResponse {
  ok: boolean;
  status: number;
  text: string;
  data: any;
  error?: string;
}

export async function mashNetworkRequest(
  url: string,
  perms: MashPermissionManager,
  opts: MashNetworkRequestOptions = {}
): Promise<MashNetworkResponse> {
  if (!perms.check('network')) {
    const allowed = await perms.request('network');
    if (!allowed) {
      throw new Error('PERMISSION_DENIED: network');
    }
  }
  const safeUrl = sanitizeSafeHttpUrl(url);
  if (!safeUrl) {
    throw new Error(`SECURITY_ERROR: Invalid or unsafe URL "${url}"`);
  }
  const timeoutMs = Math.max(500, Math.min(30000, opts.timeoutMs || 8000));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const method = opts.method || 'GET';
    const headers: Record<string, string> = { ...(opts.headers || {}) };
    if (opts.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const resp = await fetch(safeUrl, {
      method,
      headers,
      body: method === 'GET' || method === 'DELETE' ? undefined : opts.body,
      signal: controller.signal
    });
    const text = await resp.text();
    let data: any = text;
    try {
      data = JSON.parse(text);
    } catch {
      // Plain text response
    }
    return { ok: resp.ok, status: resp.status, text, data };
  } catch (err: any) {
    const msg = err?.name === 'AbortError' ? `Request timed out after ${timeoutMs}ms` : String(err?.message || 'Network error');
    return { ok: false, status: 0, text: '', data: null, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

export function checkConnectionStatus(): string {
  return typeof navigator !== 'undefined' && navigator.onLine ? 'online' : 'offline';
}
