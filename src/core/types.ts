/**
 * MashOS v1.8.0 Core Type Definitions
 */

export type FileType = 'file' | 'dir';

export interface VFile {
  type: 'file';
  name: string;
  content: string;
  mime?: string;
  extension?: string;
  size?: number;
  created: number;
  modified: number;
  trashed?: boolean;
  trashedAt?: number;
  originalPath?: string;
  storagePath?: string;
  isOffloaded?: boolean;
  version?: number;
  appAssociation?: string;
}

export interface VDir {
  type: 'dir';
  name: string;
  children: Record<string, VNode>;
  created: number;
  modified: number;
  trashed?: boolean;
  trashedAt?: number;
  originalPath?: string;
  appAssociation?: string;
}

export type VNode = VFile | VDir;

export interface UserAccount {
  uid: string;
  userId?: string; // 6-digit code in format MOxxxx
  username: string;
  cleanUsername: string;
  fullname: string;
  email?: string;
  createdAt: number;
  photoURL?: string;
  emoji?: string;
  bio?: string;
  cloudMoVerified?: boolean;
}

export type WindowSnapMode =
  | 'maximized'
  | 'left'
  | 'right'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | null;

export interface WindowState {
  id: string;
  name: string;
  icon: string;
  el: HTMLElement;
  isMaximized: boolean;
  snapMode?: WindowSnapMode;
  workspaceId: number;
  prevTop?: string;
  prevLeft?: string;
  prevWidth?: string;
  prevHeight?: string;
}

export interface AppDefinition {
  id: string;
  name: string;
  icon: string;
  width?: string;
  height?: string;
  top?: string;
  left?: string;
  render: () => string;
  onMount?: (winEl: HTMLElement) => void;
  onReload?: (winEl: HTMLElement) => void;
  onClose?: () => void;
}

export interface SystemNotification {
  id: number;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  time: string;
  timestamp: number;
  appId?: string;
  read?: boolean;
}

export type AutomationTriggerType =
  | 'time_daily'
  | 'interval'
  | 'os:startup'
  | 'auth:login'
  | 'app:launch'
  | 'network:online'
  | 'network:offline'
  | 'launcher:change'
  | 'focus:complete'
  | 'file:saved'
  | 'battery:low';

export interface AutomationTrigger {
  type: AutomationTriggerType;
  time?: string;       // HH:MM for time_daily
  days?: number[];     // 0-6 Sun-Sat
  intervalMinutes?: number;
  appId?: string;      // target appId for app:launch
  launcherMode?: string; // target launcher for launcher:change
}

export type AutomationConditionType =
  | 'time_range'
  | 'network_status'
  | 'active_launcher'
  | 'active_theme'
  | 'signed_in'
  | 'active_workspace';

export interface AutomationCondition {
  id: string;
  type: AutomationConditionType;
  startTime?: string;
  endTime?: string;
  networkStatus?: 'online' | 'offline';
  launcher?: 'default' | 'win11' | 'macos';
  theme?: string;
  signedIn?: boolean;
  workspace?: number;
}

export type AutomationActionType =
  | 'open_app'
  | 'apply_theme'
  | 'switch_launcher'
  | 'toggle_night_light'
  | 'set_dnd'
  | 'send_notification'
  | 'minimize_all'
  | 'switch_workspace'
  | 'sync_cloud'
  | 'create_file'
  | 'audio_control';

export interface AutomationAction {
  id: string;
  type: AutomationActionType;
  appId?: string;
  theme?: 'light' | 'dark' | 'cyber' | 'matrix' | 'ocean';
  launcher?: 'default' | 'win11' | 'macos';
  nightLightEnabled?: boolean;
  dndEnabled?: boolean;
  title?: string;
  message?: string;
  workspace?: number;
  filePath?: string;
  fileContent?: string;
  audioAction?: 'play' | 'pause' | 'toggle';
}

export interface AutomationRoutine {
  id: string;
  ownerUid?: string;
  name: string;
  description?: string;
  enabled: boolean;
  trigger: AutomationTrigger;
  conditions: AutomationCondition[];
  actions: AutomationAction[];
  runCount: number;
  lastRunAt: number | null;
  lastStatus?: 'success' | 'failed' | 'skipped' | 'never';
  createdAt: number;
  updatedAt: number;
}

export interface AutomationRunLog {
  id: string;
  routineId: string;
  routineName: string;
  triggerType: string;
  status: 'success' | 'failed' | 'skipped';
  details: string;
  timestamp: number;
}

export interface DevelopSubmission {
  id: string;
  authorUid: string;
  realName: string;
  appName: string;
  emoji: string;
  description: string;
  submissionKind?: 'idea' | 'mashscript';
  fileName?: string;
  mashScript?: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: number;
  updatedAt: number;
  reviewedAt?: number | null;
  reviewedBy?: string | null;
}

export interface AcceptedIdea {
  id: string;
  submissionId: string;
  contributorName: string;
  appName: string;
  emoji: string;
  description: string;
  submissionKind?: 'idea' | 'mashscript';
  fileName?: string;
  mashScript?: string;
  isPublic: boolean;
  acceptedAt: number;
  updatedAt: number;
}

export interface Contact {
  id: string;
  name: string;
  email: string;
  phone: string;
  moId?: string;
  company?: string;
  notes?: string;
  color?: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  time?: string;
  description?: string;
  color?: string;
}

export interface AtlasMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  sources?: Array<{ title: string; uri: string }>;
  suggestedAction?: {
    type: 'createFile' | 'createDocument' | 'createSpreadsheet';
    filename: string;
    content: string;
  };
}

export interface AtlasConversation {
  id: string;
  title: string;
  messages: AtlasMessage[];
  createdAt: number;
  updatedAt: number;
}


export interface GmailMessage {
  id: string;
  sender: string;
  senderEmail: string;
  subject: string;
  snippet: string;
  body: string;
  date: string;
  unread: boolean;
  starred: boolean;
  folder: 'inbox' | 'sent' | 'drafts' | 'spam' | 'trash';
  attachments?: Array<{ name: string; size: string; type: string; content?: string }>;
}
