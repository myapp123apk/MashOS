/**
 * VM Sandbox & Host Launcher Persistence Helpers
 * Shared across core boot, auth, filesystem, cloud sync, launcher theme, and VirtualOS.
 */

export type OsLauncherMode = 'default' | 'win11' | 'macos';

export const HOST_LAUNCHER_STORAGE_KEY = 'mashos_host_launcher_mode';

export function isVmSandboxMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('vmSandbox') === '1';
  } catch {
    return false;
  }
}

export function getVmSandboxOs(): OsLauncherMode {
  if (typeof window === 'undefined') return 'win11';
  try {
    const params = new URLSearchParams(window.location.search);
    const os = (params.get('vmOs') || '').toLowerCase().trim();
    if (os === 'macos' || os === 'sonoma' || os === 'sequoia') return 'macos';
    if (os === 'default' || os === 'mashos') return 'default';
    return 'win11';
  } catch {
    return 'win11';
  }
}

export function readHostLauncherMode(): OsLauncherMode | null {
  if (typeof window === 'undefined' || isVmSandboxMode()) return null;
  try {
    const raw = window.localStorage.getItem(HOST_LAUNCHER_STORAGE_KEY);
    if (raw === 'default' || raw === 'win11' || raw === 'macos') return raw;
  } catch {
    // ignore storage errors
  }
  return null;
}

export function saveHostLauncherMode(mode: OsLauncherMode): void {
  if (typeof window === 'undefined' || isVmSandboxMode()) return;
  try {
    window.localStorage.setItem(HOST_LAUNCHER_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}
