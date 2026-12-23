// MashOS Widget Engine Catalog, Types & Display Metadata

export type SystemWidgetType =
  | 'analog_clock'
  | 'digital_clock'
  | 'weather'
  | 'sticky_note'
  | 'contact'
  | 'calendar'
  | 'system_status'
  | 'atlas_quick_chat'
  | 'battery';

export type StoreWidgetType =
  | 'calculator'
  | 'scientific_calculator'
  | 'unit_converter'
  | 'stopwatch'
  | 'countdown_timer'
  | 'pomodoro_timer'
  | 'todo_list'
  | 'habit_tracker'
  | 'daily_goals'
  | 'study_tracker'
  | 'flashcards'
  | 'budget_planner'
  | 'word_counter'
  | 'qr_generator';

export type WidgetType = SystemWidgetType | StoreWidgetType;

export type WidgetSize = 'small' | 'medium' | 'large';

export type WidgetTheme = 'inherit' | 'dark' | 'light' | 'amoled' | 'glass' | 'nord';

export type WidgetPermissionKey =
  | 'location'
  | 'systemMetrics'
  | 'storageFiles'
  | 'notifications'
  | 'aiAccess';

export type WidgetPermissions = Record<WidgetPermissionKey, boolean>;

export interface WidgetMonitorProfile {
  id: string;
  name: string;
  resolutionLabel: string;
}

export interface DesktopWidget {
  id: string;
  type: WidgetType;
  x: number;
  y: number;
  gridCol?: number;
  gridRow?: number;
  savedLayerW?: number;
  savedLayerH?: number;
  anchorX?: 'left' | 'right';
  rightOffset?: number;
  anchorY?: 'top' | 'bottom';
  bottomOffset?: number;
  size?: WidgetSize;
  locked?: boolean;
  alwaysOnTop?: boolean;
  opacity?: number; // 0.30 .. 1.0
  theme?: WidgetTheme;
  monitorId?: string;
  data?: any;
}

export interface WidgetEngineConfig {
  defaultTheme: Exclude<WidgetTheme, 'inherit'>;
  defaultOpacity: number;
  autoRefreshSec: number; // 0 = manual, 15, 30, 60, 300
  startupRestore: boolean;
  performanceMode: boolean;
  lockAll: boolean;
  activeMonitorId: string;
  monitors: WidgetMonitorProfile[];
  monitorLayouts: Record<string, DesktopWidget[]>;
  permissions: WidgetPermissions;
}

export interface WidgetCatalogEntry {
  type: WidgetType;
  name: string;
  category: 'System' | 'Math & Tools' | 'Time & Focus' | 'Productivity' | 'Study & Finance' | 'Utilities';
  icon: string;
  accentColor: string;
  description: string;
  highlights: string[];
  isSystem: boolean;
  requiresAppInstalled?: string;
  requiredPermission?: WidgetPermissionKey;
  defaultWidth: number;
  defaultHeight: number;
}

export const SYSTEM_WIDGET_CATALOG: WidgetCatalogEntry[] = [
  {
    type: 'analog_clock',
    name: 'Analog Clock',
    category: 'System',
    icon: 'clock',
    accentColor: '#38bdf8',
    description: 'Classic circular clock face with smooth ticking hour, minute, and second hands.',
    highlights: ['Live hands', 'Date readout', 'Compact dial'],
    isSystem: true,
    defaultWidth: 236,
    defaultHeight: 256
  },
  {
    type: 'digital_clock',
    name: 'Digital Clock',
    category: 'System',
    icon: 'clock-3',
    accentColor: '#818cf8',
    description: 'Crisp digital time display with seconds, weekday, and calendar date.',
    highlights: ['12h readout', 'Live seconds', 'Minimal footprint'],
    isSystem: true,
    defaultWidth: 260,
    defaultHeight: 168
  },
  {
    type: 'weather',
    name: 'Live Weather',
    category: 'System',
    icon: 'cloud-sun',
    accentColor: '#fbbf24',
    description: 'Local weather conditions with temperature, humidity, and wind speed.',
    highlights: ['Geo weather', 'Manual refresh', 'Wind & humidity'],
    isSystem: true,
    requiredPermission: 'location',
    defaultWidth: 292,
    defaultHeight: 192
  },
  {
    type: 'sticky_note',
    name: 'Sticky Note',
    category: 'System',
    icon: 'sticky-note',
    accentColor: '#facc15',
    description: 'Quick auto-saving desktop scratchpad with five color themes.',
    highlights: ['Auto-save', '5 paper tints', 'Instant edit'],
    isSystem: true,
    defaultWidth: 264,
    defaultHeight: 216
  },
  {
    type: 'contact',
    name: 'Quick Contact',
    category: 'System',
    icon: 'user-plus',
    accentColor: '#34d399',
    description: 'Add contacts directly from desktop and view recent MashOS directory entries.',
    highlights: ['Quick add', 'MO ID support', '1-click email'],
    isSystem: true,
    requiredPermission: 'storageFiles',
    defaultWidth: 292,
    defaultHeight: 248
  },
  {
    type: 'calendar',
    name: 'Calendar',
    category: 'System',
    icon: 'calendar',
    accentColor: '#fb7185',
    description: 'Monthly interactive calendar with month navigation and today highlight.',
    highlights: ['Month browse', 'Today marker', 'Clean grid'],
    isSystem: true,
    defaultWidth: 276,
    defaultHeight: 290
  },
  {
    type: 'system_status',
    name: 'System Status',
    category: 'System',
    icon: 'activity',
    accentColor: '#22d3ee',
    description: 'Real-time CPU load, runtime memory footprint, and network link monitor.',
    highlights: ['CPU telemetry', 'Memory usage', 'Network link'],
    isSystem: true,
    requiredPermission: 'systemMetrics',
    defaultWidth: 292,
    defaultHeight: 228
  },
  {
    type: 'atlas_quick_chat',
    name: 'ATLAS AI Quick Chat',
    category: 'System',
    icon: 'sparkles',
    accentColor: '#a78bfa',
    description: 'Compact desktop assistant synced with ATLAS AI for fast answers and OS commands.',
    highlights: ['Instant prompt', 'Executes OS actions', 'Requires ATLAS AI app'],
    isSystem: true,
    requiresAppInstalled: 'atlas',
    requiredPermission: 'aiAccess',
    defaultWidth: 320,
    defaultHeight: 330
  },
  {
    type: 'battery',
    name: 'Battery Monitor',
    category: 'System',
    icon: 'battery-charging',
    accentColor: '#10b981',
    description: 'Real-time battery level, charging telemetry, time remaining, and power saving status.',
    highlights: ['Live charge %', 'Charge rate telemetry', 'Power health'],
    isSystem: true,
    requiredPermission: 'systemMetrics',
    defaultWidth: 280,
    defaultHeight: 184
  }
];

export const STORE_WIDGET_CATALOG: WidgetCatalogEntry[] = [
  {
    type: 'calculator',
    name: 'Calculator',
    category: 'Math & Tools',
    icon: 'calculator',
    accentColor: '#38bdf8',
    description: 'Fast basic arithmetic calculator with clickable calculation history.',
    highlights: ['Basic arithmetic operations', 'Clickable calculation history'],
    isSystem: false,
    defaultWidth: 272,
    defaultHeight: 360
  },
  {
    type: 'scientific_calculator',
    name: 'Scientific Calculator',
    category: 'Math & Tools',
    icon: 'sigma',
    accentColor: '#6366f1',
    description: 'Full scientific keypad with trigonometry, powers, roots, constants, and logarithms.',
    highlights: ['Trig, powers, roots & logs', 'DEG / RAD mode & Ans memory'],
    isSystem: false,
    defaultWidth: 324,
    defaultHeight: 400
  },
  {
    type: 'unit_converter',
    name: 'Unit Converter',
    category: 'Math & Tools',
    icon: 'scale',
    accentColor: '#14b8a6',
    description: 'Instant conversion across length, weight, temperature, speed, and volume.',
    highlights: ['5 measurement domains', '1-click unit swap & precision output'],
    isSystem: false,
    defaultWidth: 300,
    defaultHeight: 278
  },
  {
    type: 'stopwatch',
    name: 'Stopwatch',
    category: 'Time & Focus',
    icon: 'timer',
    accentColor: '#06b6d4',
    description: 'High-precision stopwatch with start, pause, reset, and live lap splits.',
    highlights: ['Start, pause & reset', 'Lap recording with split times'],
    isSystem: false,
    defaultWidth: 280,
    defaultHeight: 295
  },
  {
    type: 'countdown_timer',
    name: 'Countdown Timer',
    category: 'Time & Focus',
    icon: 'hourglass',
    accentColor: '#f59e0b',
    description: 'Custom hours/minutes/seconds countdowns with sound chime and OS alert notifications.',
    highlights: ['Custom countdown presets', 'Audio chime & desktop alert'],
    isSystem: false,
    requiredPermission: 'notifications',
    defaultWidth: 286,
    defaultHeight: 266
  },
  {
    type: 'pomodoro_timer',
    name: 'Pomodoro Focus Timer',
    category: 'Time & Focus',
    icon: 'flame',
    accentColor: '#ef4444',
    description: 'Structured focus sessions, short breaks, and long breaks with session tracking.',
    highlights: ['Work, short & long breaks', 'Session cycle counter & alerts'],
    isSystem: false,
    requiredPermission: 'notifications',
    defaultWidth: 292,
    defaultHeight: 286
  },
  {
    type: 'todo_list',
    name: 'To-Do List',
    category: 'Productivity',
    icon: 'list-todo',
    accentColor: '#3b82f6',
    description: 'Organize tasks with priorities, inline editing, completion state, and quick filters.',
    highlights: ['Add, edit, delete & complete', 'High, Medium & Low priorities'],
    isSystem: false,
    defaultWidth: 304,
    defaultHeight: 336
  },
  {
    type: 'habit_tracker',
    name: 'Habit Tracker',
    category: 'Productivity',
    icon: 'check-square',
    accentColor: '#10b981',
    description: 'Build daily consistency with one-tap check-ins, 7-day history dots, and streaks.',
    highlights: ['Daily habit check-ins', 'Automatic completion streaks'],
    isSystem: false,
    defaultWidth: 304,
    defaultHeight: 316
  },
  {
    type: 'daily_goals',
    name: 'Daily Goals Tracker',
    category: 'Productivity',
    icon: 'target',
    accentColor: '#ec4899',
    description: 'Set daily targets and monitor your real-time completion percentage.',
    highlights: ['Set daily goals', 'Live completion percentage meter'],
    isSystem: false,
    defaultWidth: 296,
    defaultHeight: 306
  },
  {
    type: 'study_tracker',
    name: 'Study Tracker',
    category: 'Study & Finance',
    icon: 'graduation-cap',
    accentColor: '#8b5cf6',
    description: 'Track subjects, run live study session timers, and monitor target progress.',
    highlights: ['Subjects & live session timer', 'Cumulative study minutes'],
    isSystem: false,
    defaultWidth: 312,
    defaultHeight: 332
  },
  {
    type: 'flashcards',
    name: 'Flashcard Widget',
    category: 'Study & Finance',
    icon: 'book-open',
    accentColor: '#a855f7',
    description: 'Create question-and-answer decks, flip cards smoothly, and revise mastery.',
    highlights: ['Create Q&A cards', 'Flip cards & mark mastered'],
    isSystem: false,
    defaultWidth: 306,
    defaultHeight: 318
  },
  {
    type: 'budget_planner',
    name: 'Budget Planner',
    category: 'Study & Finance',
    icon: 'wallet',
    accentColor: '#22c55e',
    description: 'Set spending limits, log daily expenses, and track remaining budget headroom.',
    highlights: ['Configurable spending limit', 'Remaining budget indicator'],
    isSystem: false,
    defaultWidth: 308,
    defaultHeight: 344
  },
  {
    type: 'word_counter',
    name: 'Word Counter',
    category: 'Utilities',
    icon: 'notebook-pen',
    accentColor: '#0ea5e9',
    description: 'Count words, characters, sentences, and estimated reading time in real time.',
    highlights: ['Words, characters & sentences', 'Reading time & Save to Files'],
    isSystem: false,
    requiredPermission: 'storageFiles',
    defaultWidth: 304,
    defaultHeight: 300
  },
  {
    type: 'qr_generator',
    name: 'QR Code Generator',
    category: 'Utilities',
    icon: 'qr-code',
    accentColor: '#38bdf8',
    description: 'Generate crisp QR codes from text, URLs, or phone numbers and save as PNG.',
    highlights: ['Text, URLs & phone QR codes', 'Save QR as PNG or to Files'],
    isSystem: false,
    requiredPermission: 'storageFiles',
    defaultWidth: 300,
    defaultHeight: 368
  }
];

export const ALL_WIDGET_CATALOG: WidgetCatalogEntry[] = [
  ...SYSTEM_WIDGET_CATALOG,
  ...STORE_WIDGET_CATALOG
];

export function getWidgetCatalogEntry(type: string): WidgetCatalogEntry | undefined {
  return ALL_WIDGET_CATALOG.find((w) => w.type === type);
}

export function getWidgetDimensions(type: WidgetType, size: WidgetSize = 'medium'): { w: number; h: number } {
  const entry = getWidgetCatalogEntry(type);
  const baseW = entry?.defaultWidth || 280;
  const baseH = entry?.defaultHeight || 240;
  const scale = size === 'small' ? 0.86 : size === 'large' ? 1.2 : 1;
  return {
    w: Math.round(baseW * scale),
    h: Math.round(baseH * (size === 'small' ? 0.9 : size === 'large' ? 1.12 : 1))
  };
}

export const DEFAULT_ENGINE_CONFIG: WidgetEngineConfig = {
  defaultTheme: 'dark',
  defaultOpacity: 0.92,
  autoRefreshSec: 60,
  startupRestore: true,
  performanceMode: false,
  lockAll: false,
  activeMonitorId: 'display-1',
  monitors: [
    { id: 'display-1', name: 'Primary Display', resolutionLabel: 'Main Desktop' },
    { id: 'display-2', name: 'Workspace Display 2', resolutionLabel: 'Focus Layout' }
  ],
  monitorLayouts: {},
  permissions: {
    location: true,
    systemMetrics: true,
    storageFiles: true,
    notifications: true,
    aiAccess: true
  }
};
