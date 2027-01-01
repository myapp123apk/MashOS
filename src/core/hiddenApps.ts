// Single source of truth for internal viewer app IDs that stay hidden
// from user-facing launchers/search and from AI app lists/tools.
// They remain registered internally so double-clicking files in Files still works.

export const INTERNAL_VIEWER_APP_IDS = [
  'imageviewer',
  'audioplayer',
  'videoplayer',
  'pdfviewer',
  'textviewer',
  'unknownviewer'
] as const;

const INTERNAL_VIEWER_SET = new Set<string>(INTERNAL_VIEWER_APP_IDS);

export function isInternalViewerApp(appId: string | null | undefined): boolean {
  if (!appId) return false;
  return INTERNAL_VIEWER_SET.has(String(appId).trim().toLowerCase());
}
