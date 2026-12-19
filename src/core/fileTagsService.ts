// MashOS File Tagging & Favorites Service (synced via userCloudSync)
import { CLOUD_APP_STATE_EVENT, userCloudSync } from './userCloudSync.ts';

export type FileTagColor = 'red' | 'amber' | 'emerald' | 'blue' | 'violet';

export interface FileTagDef {
  id: FileTagColor;
  label: string;
  dotClass: string;
  ringClass: string;
}

export const FILE_TAG_DEFS: FileTagDef[] = [
  { id: 'red', label: 'Important', dotClass: 'bg-rose-500', ringClass: 'ring-rose-400' },
  { id: 'amber', label: 'Work', dotClass: 'bg-amber-500', ringClass: 'ring-amber-400' },
  { id: 'emerald', label: 'Personal', dotClass: 'bg-emerald-500', ringClass: 'ring-emerald-400' },
  { id: 'blue', label: 'Project', dotClass: 'bg-blue-500', ringClass: 'ring-blue-400' },
  { id: 'violet', label: 'Archive', dotClass: 'bg-violet-500', ringClass: 'ring-violet-400' }
];

const APP_ID = 'file_tags';
export const FILE_TAGS_CHANGED_EVENT = 'mashos_file_tags_changed';

interface FileTagsStore {
  favorites: string[];
  tags: Record<string, FileTagColor[]>;
}

const VALID_COLORS = new Set<FileTagColor>(['red', 'amber', 'emerald', 'blue', 'violet']);

function normalizePath(p: string): string {
  return (p || '').replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
}

class FileTagsService {
  private favorites = new Set<string>();
  private tags = new Map<string, Set<FileTagColor>>();
  private initialized = false;

  public init() {
    this.loadFromCache();
    if (!this.initialized && typeof window !== 'undefined') {
      this.initialized = true;
      window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
        const appId = (ev as CustomEvent)?.detail?.appId;
        if (appId === APP_ID) {
          this.loadFromCache();
          this.emit();
        }
      });
      window.addEventListener('mashos_user_changed', () => {
        this.loadFromCache();
        this.emit();
      });
    }
  }

  private ensureLoaded() {
    if (!this.initialized) this.init();
  }

  private loadFromCache() {
    const raw = userCloudSync.getAppState<Partial<FileTagsStore>>(APP_ID, {});
    const favs = Array.isArray(raw?.favorites) ? raw.favorites : [];
    this.favorites = new Set(favs.filter((p) => typeof p === 'string' && p.length > 0).map(normalizePath));

    this.tags.clear();
    if (raw?.tags && typeof raw.tags === 'object') {
      for (const [k, v] of Object.entries(raw.tags)) {
        if (!Array.isArray(v)) continue;
        const clean = v.filter((c): c is FileTagColor => VALID_COLORS.has(c as FileTagColor));
        if (clean.length > 0) this.tags.set(normalizePath(k), new Set(clean));
      }
    }
  }

  private persist() {
    const tagsObj: Record<string, FileTagColor[]> = {};
    for (const [path, set] of this.tags.entries()) {
      if (set.size > 0) tagsObj[path] = Array.from(set);
    }
    userCloudSync.setAppState(
      APP_ID,
      { favorites: Array.from(this.favorites).slice(0, 500), tags: tagsObj },
      true
    );
    this.emit();
  }

  private emit() {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(FILE_TAGS_CHANGED_EVENT));
    }
  }

  public isFavorite(path: string): boolean {
    this.ensureLoaded();
    return this.favorites.has(normalizePath(path));
  }

  public toggleFavorite(path: string): boolean {
    this.ensureLoaded();
    const key = normalizePath(path);
    if (!key) return false;
    let next = false;
    if (this.favorites.has(key)) {
      this.favorites.delete(key);
    } else {
      this.favorites.add(key);
      next = true;
    }
    this.persist();
    return next;
  }

  public getFavorites(): string[] {
    this.ensureLoaded();
    return Array.from(this.favorites);
  }

  public getTags(path: string): FileTagColor[] {
    this.ensureLoaded();
    const set = this.tags.get(normalizePath(path));
    return set ? Array.from(set) : [];
  }

  public toggleTag(path: string, color: FileTagColor): boolean {
    this.ensureLoaded();
    const key = normalizePath(path);
    if (!key || !VALID_COLORS.has(color)) return false;
    let set = this.tags.get(key);
    if (!set) {
      set = new Set();
      this.tags.set(key, set);
    }
    let added = false;
    if (set.has(color)) {
      set.delete(color);
      if (set.size === 0) this.tags.delete(key);
    } else {
      set.add(color);
      added = true;
    }
    this.persist();
    return added;
  }

  public getTaggedPaths(filterColor?: FileTagColor | null): string[] {
    this.ensureLoaded();
    const out: string[] = [];
    for (const [path, set] of this.tags.entries()) {
      if (set.size === 0) continue;
      if (!filterColor || set.has(filterColor)) out.push(path);
    }
    return out;
  }

  public hasAnyTag(path: string): boolean {
    this.ensureLoaded();
    const set = this.tags.get(normalizePath(path));
    return Boolean(set && set.size > 0);
  }

  public renamePath(oldPath: string, newPath: string) {
    this.ensureLoaded();
    const from = normalizePath(oldPath);
    const to = normalizePath(newPath);
    if (!from || !to || from === to) return;
    let changed = false;
    if (this.favorites.has(from)) {
      this.favorites.delete(from);
      this.favorites.add(to);
      changed = true;
    }
    const existingTags = this.tags.get(from);
    if (existingTags) {
      this.tags.delete(from);
      this.tags.set(to, existingTags);
      changed = true;
    }
    if (changed) this.persist();
  }

  public removePath(path: string) {
    this.ensureLoaded();
    const key = normalizePath(path);
    let changed = false;
    if (this.favorites.delete(key)) changed = true;
    if (this.tags.delete(key)) changed = true;
    if (changed) this.persist();
  }

  public getTagDef(color: FileTagColor): FileTagDef | undefined {
    return FILE_TAG_DEFS.find((t) => t.id === color);
  }
}

export const fileTagsService = new FileTagsService();
if (typeof window !== 'undefined') {
  (window as any).FileTagsService = fileTagsService;
}
