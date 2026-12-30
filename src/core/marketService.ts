// MashOS Market App Catalog & Install/Uninstall Service
import type { AppDefinition } from './types.ts';
import { CLOUD_APP_STATE_EVENT, userCloudSync } from './userCloudSync.ts';
import { windowManager } from './windowManager.ts';
import { notifications } from './notifications.ts';
import { isVmSandboxMode } from './vmSandbox.ts';
import { formatBytes } from './utils.ts';
import { filesystem } from './filesystem.ts';
import { appChangeTracker } from './appChangeTracker.ts';

import { createLazyApp } from './lazyApp.ts';

// Market-distributed apps loaded lazily when opened so main OS boot bundle remains tiny
const geminiApp = createLazyApp(
  { id: 'gemini', name: 'Gemini', icon: 'sparkles', width: '1100px', height: '720px' },
  () => import('../apps/ai/geminiApp.ts').then((m) => m.geminiApp)
);
const grokApp = createLazyApp(
  { id: 'grok', name: 'Grok', icon: 'zap', width: '1100px', height: '720px' },
  () => import('../apps/ai/grokApp.ts').then((m) => m.grokApp)
);
const deepseekApp = createLazyApp(
  { id: 'deepseek', name: 'DeepSeek', icon: 'brain', width: '1100px', height: '720px' },
  () => import('../apps/ai/deepseekApp.ts').then((m) => m.deepseekApp)
);
const metaAiApp = createLazyApp(
  { id: 'metaai', name: 'Meta AI', icon: 'circle-dot', width: '1100px', height: '720px' },
  () => import('../apps/ai/metaAiApp.ts').then((m) => m.metaAiApp)
);
const chatApp = createLazyApp(
  { id: 'chat', name: 'Chat', icon: 'message-square', width: '840px', height: '580px' },
  () => import('../apps/chatApp.ts').then((m) => m.chatApp)
);
const docsApp = createLazyApp(
  { id: 'docs', name: 'Docs', icon: 'file-text', width: '820px', height: '560px' },
  () => import('../apps/docsApp.ts').then((m) => m.docsApp)
);
const spreadsheetsApp = createLazyApp(
  { id: 'spreadsheets', name: 'Spreadsheets', icon: 'table', width: '840px', height: '560px' },
  () => import('../apps/spreadsheetsApp.ts').then((m) => m.spreadsheetsApp)
);
const slidesApp = createLazyApp(
  { id: 'slides', name: 'Slides', icon: 'presentation', width: '840px', height: '560px' },
  () => import('../apps/slidesApp.ts').then((m) => m.slidesApp)
);
const boardApp = createLazyApp(
  { id: 'board', name: 'Board', icon: 'pen-tool', width: '1040px', height: '680px' },
  () => import('../apps/boardApp.ts').then((m) => m.boardApp)
);
const imageEditorApp = createLazyApp(
  { id: 'imageeditor', name: 'Editor', icon: 'image-plus', width: '980px', height: '640px' },
  () => import('../apps/imageEditorApp.ts').then((m) => m.imageEditorApp)
);
const codeEditorApp = createLazyApp(
  { id: 'codeeditor', name: 'Code Studio', icon: 'code-xml', width: '840px', height: '580px' },
  () => import('../apps/codeEditorApp.ts').then((m) => m.codeEditorApp)
);
const virtualOsApp = createLazyApp(
  { id: 'virtualos', name: 'VirtualOS', icon: 'layers', width: '1040px', height: '660px' },
  () => import('../apps/virtualOsApp.ts').then((m) => m.virtualOsApp)
);
const converterApp = createLazyApp(
  { id: 'converter', name: 'Converter', icon: 'repeat', width: '860px', height: '580px' },
  () => import('../apps/converterApp.ts').then((m) => m.converterApp)
);
const widgetsStoreApp = createLazyApp(
  { id: 'widgets_store', name: 'Widgets Store', icon: 'layout-grid', width: '960px', height: '640px' },
  () => import('../apps/widgetsStoreApp.ts').then((m) => m.widgetsStoreApp)
);
const racer3DApp = createLazyApp(
  { id: 'racer', name: 'Speed Racer', icon: 'gauge', width: '840px', height: '620px' },
  () => import('../apps/games/racer3DApp.ts').then((m) => m.racer3DApp)
);
const pingpong3DApp = createLazyApp(
  { id: 'pingpong', name: 'Ping Pong', icon: 'activity', width: '820px', height: '600px' },
  () => import('../apps/games/pingpong3DApp.ts').then((m) => m.pingpong3DApp)
);
const chessApp = createLazyApp(
  { id: 'chess', name: 'Chess Master', icon: 'crown', width: '800px', height: '620px' },
  () => import('../apps/games/chessApp.ts').then((m) => m.chessApp)
);
const carromApp = createLazyApp(
  { id: 'carrom', name: 'Royal Carrom', icon: 'target', width: '740px', height: '680px' },
  () => import('../apps/games/carromApp.ts').then((m) => m.carromApp)
);
const minesweeperApp = createLazyApp(
  { id: 'minesweeper', name: 'Minesweeper', icon: 'bomb', width: '460px', height: '540px' },
  () => import('../apps/games/minesweeperApp.ts').then((m) => m.minesweeperApp)
);
const solitaireApp = createLazyApp(
  { id: 'solitaire', name: 'Solitaire', icon: 'layout-grid', width: '640px', height: '560px' },
  () => import('../apps/games/solitaireApp.ts').then((m) => m.solitaireApp)
);
const snakeApp = createLazyApp(
  { id: 'snake', name: 'Snake', icon: 'gamepad-2', width: '540px', height: '560px' },
  () => import('../apps/games/snakeApp.ts').then((m) => m.snakeApp)
);
const marvelCardForgeApp = createLazyApp(
  { id: 'marvelcardforge', name: 'Marvel Card Forge', icon: 'shield', width: '860px', height: '660px' },
  () => import('../apps/marvelCardForgeApp.ts').then((m) => m.marvelCardForgeApp)
);
const minecraftApp = createLazyApp(
  { id: 'minecraft', name: 'Minecraft', icon: 'box', width: '1040px', height: '660px' },
  () => import('../apps/games/minecraftApp.ts').then((m) => m.minecraftApp)
);

export type MarketCategory =
  | 'AI'
  | 'Communication'
  | 'Productivity'
  | 'Creative'
  | 'Developer'
  | 'System'
  | 'Games';

export type BannerMotif =
  | 'waves'
  | 'grid'
  | 'orbit'
  | 'prism'
  | 'circuit'
  | 'arena'
  | 'cards'
  | 'layers';

export interface MarketAppEntry {
  id: string;
  name: string;
  category: MarketCategory;
  icon: string;
  iconBg: string;
  bannerGradient: string;
  bannerAccent: string;
  motif: BannerMotif;
  version: string;
  sizeBytes: number;
  sizeLabel: string;
  tagline: string;
  details: string[];
  appDef: AppDefinition;
}

export const MARKET_CHANGED_EVENT = 'mashos_market_changed';
const MARKET_CLOUD_APP_ID = 'market_installed';
const MARKET_RATINGS_CLOUD_APP_ID = 'market_ratings';
const MARKET_LOCAL_KEY_PREFIX = 'mashos_market_installed_v1_';

interface LocalMarketBackup {
  installedIds: string[];
  removedIds: string[];
  updatedAt: number;
  dirty: boolean;
}

export const MARKET_CATALOG: MarketAppEntry[] = [
  {
    id: 'gemini',
    name: 'Gemini',
    category: 'AI',
    icon: 'sparkles',
    iconBg: 'bg-gradient-to-tr from-blue-600 via-indigo-500 to-sky-400',
    bannerGradient: 'linear-gradient(135deg, #0b1530 0%, #1d4ed8 55%, #38bdf8 100%)',
    bannerAccent: '#93c5fd',
    motif: 'prism',
    version: '1.0',
    sizeBytes: 53800,
    sizeLabel: '52.5 KB',
    tagline: 'Google Gemini powered directly by a dedicated GEMINI_APP_API_KEY.',
    details: [
      'Uses its own isolated server-side GEMINI_APP_API_KEY (separate from Atlas AI).',
      'Built on the Gemini Interactions API with streaming responses.',
      'Includes Gemini Helium, Gemini 3.5 Flash Lite, and Gemini 4 Hydrogen.',
      'Canvas split coding editor with live sandboxed HTML/SVG preview and memory.',
      'Independent chat history, settings, and light/dark themes.'
    ],
    appDef: geminiApp
  },
  {
    id: 'grok',
    name: 'Grok',
    category: 'AI',
    icon: 'zap',
    iconBg: 'bg-neutral-900/95',
    bannerGradient: 'linear-gradient(135deg, #000000 0%, #141414 55%, #262626 100%)',
    bannerAccent: '#f5f5f5',
    motif: 'circuit',
    version: '1.0',
    sizeBytes: 52900,
    sizeLabel: '51.7 KB',
    tagline: 'xAI Grok models via OpenRouter with Studio and persistent memory.',
    details: [
      'Powered via OpenRouter using xAI (x-ai/*) models only — not an official xAI app.',
      'High-contrast monochrome interface with independent chat history and settings.',
      'Includes Studio split coding pane with sandboxed live preview for HTML and SVG.',
      'Supports streaming responses, reasoning traces, and text/code file attachments.',
      'Uses the shared server-side OpenRouter integration with no API key exposed in the browser.'
    ],
    appDef: grokApp
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    category: 'AI',
    icon: 'brain',
    iconBg: 'bg-blue-700/95',
    bannerGradient: 'linear-gradient(135deg, #171923 0%, #1e293b 50%, #1e3a8a 100%)',
    bannerAccent: '#4d6bfe',
    motif: 'orbit',
    version: '1.0',
    sizeBytes: 53600,
    sizeLabel: '52.3 KB',
    tagline: 'DeepSeek chat and R1 reasoning via OpenRouter with Canvas.',
    details: [
      'Powered via OpenRouter using DeepSeek (deepseek/*) models only — not an official DeepSeek app.',
      'Separate chat history, memory store, model picker, and light/dark themes.',
      'Collapsible DeepThink reasoning display for step-by-step responses.',
      'Includes Canvas editor with sandboxed HTML/SVG preview and export.',
      'Uses the shared server-side OpenRouter integration with no API key exposed in the browser.'
    ],
    appDef: deepseekApp
  },
  {
    id: 'metaai',
    name: 'Meta AI',
    category: 'AI',
    icon: 'circle-dot',
    iconBg: 'bg-gradient-to-tr from-blue-600 via-sky-500 to-purple-600',
    bannerGradient: 'linear-gradient(135deg, #0b1630 0%, #0064e0 55%, #6d28d9 100%)',
    bannerAccent: '#60a5fa',
    motif: 'orbit',
    version: '1.0',
    sizeBytes: 53400,
    sizeLabel: '52.1 KB',
    tagline: 'Meta Muse models via OpenRouter with Canvas, memory, and streaming chat.',
    details: [
      'Powered via OpenRouter using Meta (meta/*) Muse models — not an official Meta app.',
      'Clean meta.ai-inspired light and dark themes with isolated chat history and settings.',
      'Defaults to Muse Spark 1.3 and lets you switch across available Meta Muse models.',
      'Includes Canvas split coding editor with live sandboxed HTML/SVG preview and memory.',
      'Uses the shared server-side OpenRouter integration with no API key exposed in the browser.'
    ],
    appDef: metaAiApp
  },
  {
    id: 'chat',
    name: 'Chat',
    category: 'Communication',
    icon: 'message-square',
    iconBg: 'bg-gradient-to-tr from-amber-500 to-orange-600',
    bannerGradient: 'linear-gradient(135deg, #1c1917 0%, #451a03 55%, #78350f 100%)',
    bannerAccent: '#fbbf24',
    motif: 'orbit',
    version: '1.9',
    sizeBytes: 136093,
    sizeLabel: '132.9 KB',
    tagline: 'Real-time cloud messaging with MashOS user sync.',
    details: [
      'Instant conversations synced securely across all your signed-in sessions.',
      'Direct messaging using permanent MashOS IDs and live presence indicators.',
      'Share quick updates, notes, and project links without leaving the desktop.',
      'Integrates automatically into your Start Menu, Dock, and Spotlight once installed.'
    ],
    appDef: chatApp
  },
  {
    id: 'docs',
    name: 'Docs',
    category: 'Productivity',
    icon: 'file-text',
    iconBg: 'bg-gradient-to-tr from-sky-500 to-blue-700',
    bannerGradient: 'linear-gradient(135deg, #0f172a 0%, #172554 55%, #075985 100%)',
    bannerAccent: '#60a5fa',
    motif: 'grid',
    version: '2.1',
    sizeBytes: 17426,
    sizeLabel: '17.0 KB',
    tagline: 'Rich text writing studio with cloud save and share links.',
    details: [
      'Full rich-text formatting for essays, specifications, reports, and notes.',
      'Creates and edits native .mdoc documents stored directly in your Home folder.',
      'Supports live share links so collaborators can open documents right away.',
      'Documents and live share links stay synced while the app is installed.'
    ],
    appDef: docsApp
  },
  {
    id: 'spreadsheets',
    name: 'Spreadsheets',
    category: 'Productivity',
    icon: 'table',
    iconBg: 'bg-gradient-to-tr from-emerald-500 to-teal-700',
    bannerGradient: 'linear-gradient(135deg, #052e16 0%, #064e3b 55%, #115e59 100%)',
    bannerAccent: '#34d399',
    motif: 'grid',
    version: '1.8',
    sizeBytes: 16166,
    sizeLabel: '15.8 KB',
    tagline: 'Formula-ready grid sheets and CSV workspace.',
    details: [
      'Interactive row-and-column grid built for budgets, schedules, and tracking.',
      'Opens and saves both .msheet workbooks and standard .csv data files.',
      'Fast inline editing with instant totals, sorting, and tabular alignment.',
      'Syncs seamlessly with your MashOS file system and cloud backups.'
    ],
    appDef: spreadsheetsApp
  },
  {
    id: 'slides',
    name: 'Slides',
    category: 'Productivity',
    icon: 'presentation',
    iconBg: 'bg-gradient-to-tr from-rose-500 to-amber-600',
    bannerGradient: 'linear-gradient(135deg, #1f1118 0%, #4c0519 52%, #7c2d12 100%)',
    bannerAccent: '#fb7185',
    motif: 'layers',
    version: '1.6',
    sizeBytes: 16633,
    sizeLabel: '16.2 KB',
    tagline: 'Slide decks and visual presentation builder.',
    details: [
      'Create multi-slide decks with clean layouts, headings, and visual blocks.',
      'Present smoothly inside MashOS with full-screen playback support.',
      'Stores presentations as native .mslide files inside your personal workspace.',
      'Fast reordering and live slide preview thumbnail strip.'
    ],
    appDef: slidesApp
  },
  {
    id: 'board',
    name: 'Board',
    category: 'Creative',
    icon: 'pen-tool',
    iconBg: 'bg-gradient-to-tr from-amber-500 to-yellow-600',
    bannerGradient: 'linear-gradient(135deg, #18181b 0%, #3f2b0d 55%, #1e293b 100%)',
    bannerAccent: '#f59e0b',
    motif: 'prism',
    version: '2.0',
    sizeBytes: 193685,
    sizeLabel: '189.1 KB',
    tagline: 'Infinite whiteboard for diagrams, sticky notes, and sketches.',
    details: [
      'Freeform infinite canvas for architecture sketches, mind maps, and flowcharts.',
      'Drop sticky notes, connectors, shapes, and freehand strokes with smooth pan and zoom.',
      'Saves .mboard canvases directly to MashOS Files with share link support.',
      'Pairs naturally with Docs and Notes for brainstorming workflows.'
    ],
    appDef: boardApp
  },
  {
    id: 'imageeditor',
    name: 'Editor',
    category: 'Creative',
    icon: 'image-plus',
    iconBg: 'bg-gradient-to-tr from-pink-500 to-fuchsia-700',
    bannerGradient: 'linear-gradient(135deg, #1f1024 0%, #500724 52%, #4a044e 100%)',
    bannerAccent: '#f472b6',
    motif: 'prism',
    version: '2.2',
    sizeBytes: 80501,
    sizeLabel: '78.6 KB',
    tagline: 'Layer-ready photo editing, cropping, and color filters.',
    details: [
      'Adjust brightness, contrast, saturation, blur, and creative presets in real time.',
      'Crop, resize, annotate, and export PNG, JPEG, or WebP graphics cleanly.',
      'Opens image assets directly from Files and saves .medit studio projects.',
      'Hardware-accelerated canvas rendering for responsive slider previews.'
    ],
    appDef: imageEditorApp
  },
  {
    id: 'codeeditor',
    name: 'Code Studio',
    category: 'Developer',
    icon: 'code',
    iconBg: 'bg-gradient-to-tr from-cyan-500 to-blue-700',
    bannerGradient: 'linear-gradient(135deg, #0c1220 0%, #083344 55%, #1e3a8a 100%)',
    bannerAccent: '#22d3ee',
    motif: 'circuit',
    version: '3.0',
    sizeBytes: 63727,
    sizeLabel: '62.2 KB',
    tagline: 'Multi-tab source editor with live preview and Markdown.',
    details: [
      'Edit HTML, CSS, JavaScript, TypeScript, JSON, Python, and Markdown files.',
      'Multi-tab workspace with integrated file opening and instant syntax coloring.',
      'Includes side-by-side preview tools for web pages and documentation.',
      'Seamlessly hooks into MashOS Files so double-clicking source files opens Code Studio.'
    ],
    appDef: codeEditorApp
  },
  {
    id: 'virtualos',
    name: 'VirtualOS',
    category: 'System',
    icon: 'layers',
    iconBg: 'bg-gradient-to-tr from-indigo-500 to-blue-700',
    bannerGradient: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 55%, #1e3a8a 100%)',
    bannerAccent: '#818cf8',
    motif: 'layers',
    version: '2.5',
    sizeBytes: 29405,
    sizeLabel: '28.7 KB',
    tagline: 'Sandboxed virtual desktop sessions inside MashOS.',
    details: [
      'Run isolated guest operating environment instances directly in a desktop window.',
      'Switch launcher skins and test workflows safely without touching your main desktop.',
      'Instant boot sequence with zero impact on your primary files or settings.',
      'Useful for sandboxing experiments, demos, and multi-environment work.'
    ],
    appDef: virtualOsApp
  },
  {
    id: 'converter',
    name: 'Converter',
    category: 'System',
    icon: 'repeat',
    iconBg: 'bg-gradient-to-tr from-emerald-500 to-cyan-700',
    bannerGradient: 'linear-gradient(135deg, #062121 0%, #064e3b 50%, #155e75 100%)',
    bannerAccent: '#2dd4bf',
    motif: 'circuit',
    version: '1.7',
    sizeBytes: 58169,
    sizeLabel: '56.8 KB',
    tagline: 'Universal converter for images, structured data, and text.',
    details: [
      'Convert images between PNG, JPEG, WebP, and other browser-ready formats.',
      'Transform CSV to JSON, JSON to CSV, Markdown, and formatted plain text.',
      'Runs completely client-side with instant previews and direct save to Files.',
      'Lightweight utility built to handle quick format swaps in seconds.'
    ],
    appDef: converterApp
  },
  {
    id: 'widgets_store',
    name: 'Widgets Store',
    category: 'System',
    icon: 'layout-grid',
    iconBg: 'bg-gradient-to-tr from-violet-500 to-indigo-700',
    bannerGradient: 'linear-gradient(135deg, #140f2d 0%, #2e1065 55%, #1e1b4b 100%)',
    bannerAccent: '#a78bfa',
    motif: 'grid',
    version: '2.0',
    sizeBytes: 148420,
    sizeLabel: '145.0 KB',
    tagline: 'Discover, install, theme, and manage MashOS desktop widgets.',
    details: [
      'Includes the 14-widget MashOS Collection: calculators, timers, focus tools, study boards, and QR generator.',
      'Full Widget Engine controls for Always on Top, Lock, Themes, Transparency, and Multi-monitor layouts.',
      'Auto-refresh intervals, startup layout restore, permissions, and Performance Mode.',
      'Works seamlessly alongside built-in system widgets and ATLAS AI Quick Chat.'
    ],
    appDef: widgetsStoreApp
  },
  {
    id: 'racer',
    name: 'Speed Racer',
    category: 'Games',
    icon: 'gauge',
    iconBg: 'bg-gradient-to-tr from-red-500 to-orange-600',
    bannerGradient: 'linear-gradient(135deg, #1f0d0d 0%, #7f1d1d 52%, #9a3412 100%)',
    bannerAccent: '#fb923c',
    motif: 'arena',
    version: '2.0',
    sizeBytes: 37325,
    sizeLabel: '48.0 KB',
    tagline: 'Bright daytime highway racing with realistic shaders and traffic.',
    details: [
      'Daytime Three.js lighting, shadows, and clearcoat vehicle shaders.',
      'Get.. Set.. Go! race start countdown with persistent high score tracking.',
      'Dodge highway traffic, chain overtakes, and unleash Nitro boost.',
      'Runs locally inside a resizable MashOS window with zero external loading.'
    ],
    appDef: racer3DApp
  },
  {
    id: 'pingpong',
    name: 'Ping Pong',
    category: 'Games',
    icon: 'activity',
    iconBg: 'bg-gradient-to-tr from-sky-500 to-teal-600',
    bannerGradient: 'linear-gradient(135deg, #082f49 0%, #115e59 55%, #0f172a 100%)',
    bannerAccent: '#38bdf8',
    motif: 'arena',
    version: '1.3',
    sizeBytes: 34069,
    sizeLabel: '33.3 KB',
    tagline: 'Fast-paced table tennis against adaptive AI.',
    details: [
      'Responsive paddle tracking with realistic bounce angles and spin physics.',
      'Multiple match pacing options for casual rallies or intense sets.',
      'Clean scoreboard display and crisp synthesized ball-hit feedback.',
      'Instant pick-up-and-play arcade matches right on your desktop.'
    ],
    appDef: pingpong3DApp
  },
  {
    id: 'chess',
    name: 'Chess Master',
    category: 'Games',
    icon: 'crown',
    iconBg: 'bg-gradient-to-tr from-amber-600 to-stone-800',
    bannerGradient: 'linear-gradient(135deg, #1c1917 0%, #44403c 55%, #78350f 100%)',
    bannerAccent: '#fcd34d',
    motif: 'grid',
    version: '2.0',
    sizeBytes: 33442,
    sizeLabel: '32.7 KB',
    tagline: 'Full-rules chess with legal move guides and AI play.',
    details: [
      'Complete legal move validation including castling, promotion, and en passant.',
      'Challenge an adjustable computer opponent or play local two-player games.',
      'Clear move highlights, captured pieces tray, and checkmate detection.',
      'Clean classic board styling built for distraction-free matches.'
    ],
    appDef: chessApp
  },
  {
    id: 'carrom',
    name: 'Royal Carrom',
    category: 'Games',
    icon: 'target',
    iconBg: 'bg-gradient-to-tr from-amber-700 to-orange-900',
    bannerGradient: 'linear-gradient(135deg, #27150a 0%, #713f12 52%, #431407 100%)',
    bannerAccent: '#fbbf24',
    motif: 'orbit',
    version: '1.5',
    sizeBytes: 27071,
    sizeLabel: '26.4 KB',
    tagline: 'Classic tabletop striker physics on a polished wooden board.',
    details: [
      'Aim, charge, and flick your striker with smooth 2D collision and friction physics.',
      'Pocket black, white, and red queen coins with authentic tabletop rules.',
      'Clear turn indicator, power guide, and match score tracking.',
      'Play solo or pass-and-play directly inside MashOS.'
    ],
    appDef: carromApp
  },
  {
    id: 'minesweeper',
    name: 'Minesweeper',
    category: 'Games',
    icon: 'bomb',
    iconBg: 'bg-gradient-to-tr from-slate-600 to-rose-700',
    bannerGradient: 'linear-gradient(135deg, #0f172a 0%, #334155 55%, #4c0519 100%)',
    bannerAccent: '#fda4af',
    motif: 'grid',
    version: '1.2',
    sizeBytes: 11436,
    sizeLabel: '11.2 KB',
    tagline: 'Classic logic puzzle with crisp tiles and flag controls.',
    details: [
      'Left-click to reveal tiles and right-click to flag suspected mines.',
      'First-click safety guarantees you never hit a mine on your opening move.',
      'Flood-fill auto-clearing for empty regions and accurate mine counter.',
      'Fast restart button and compact window footprint for quick breaks.'
    ],
    appDef: minesweeperApp
  },
  {
    id: 'solitaire',
    name: 'Solitaire',
    category: 'Games',
    icon: 'layout-grid',
    iconBg: 'bg-gradient-to-tr from-emerald-600 to-green-900',
    bannerGradient: 'linear-gradient(135deg, #052e16 0%, #14532d 55%, #0f172a 100%)',
    bannerAccent: '#4ade80',
    motif: 'cards',
    version: '1.2',
    sizeBytes: 16963,
    sizeLabel: '16.6 KB',
    tagline: 'Relaxing Klondike card table with crisp suit visuals.',
    details: [
      'Standard 52-card Klondike deck with draw pile, tableau, and foundation stacks.',
      'Smooth click-and-move card interactions with automatic legal placement.',
      'Classic emerald felt palette tuned for comfortable long sessions.',
      'Tracks moves and lets you start a fresh shuffle any time.'
    ],
    appDef: solitaireApp
  },
  {
    id: 'snake',
    name: 'Snake',
    category: 'Games',
    icon: 'gamepad-2',
    iconBg: 'bg-gradient-to-tr from-lime-500 to-emerald-700',
    bannerGradient: 'linear-gradient(135deg, #0f172a 0%, #1a2e05 55%, #064e3b 100%)',
    bannerAccent: '#a3e635',
    motif: 'circuit',
    version: '1.3',
    sizeBytes: 15169,
    sizeLabel: '14.8 KB',
    tagline: 'Arcade snake with crisp controls and high-score tracking.',
    details: [
      'Responsive arrow-key and WASD directional steering with zero input lag.',
      'Progressive speed scaling as you collect targets and grow your trail.',
      'Saves your personal best score to your MashOS cloud account.',
      'Instant restart and lightweight performance on any device.'
    ],
    appDef: snakeApp
  },
  {
    id: 'marvelcardforge',
    name: 'Marvel Card Forge',
    category: 'Games',
    icon: 'shield',
    iconBg: 'bg-gradient-to-tr from-emerald-600 to-sky-700',
    bannerGradient: 'linear-gradient(135deg, #0f172a 0%, #064e3b 48%, #7f1d1d 100%)',
    bannerAccent: '#34d399',
    motif: 'cards',
    version: '1.9',
    sizeBytes: 7779824,
    sizeLabel: '7.42 MB',
    tagline: 'Design, collect, and battle custom hero cards.',
    details: [
      'Build custom collectible cards with tailored stats, artwork styles, and abilities.',
      'Save decks and manage your roster directly inside the card studio.',
      'Crisp visual card templates designed for quick comparison and sharing.',
      'Instant desktop access from Start Menu or Desktop Shortcuts once installed.'
    ],
    appDef: marvelCardForgeApp
  },
  {
    id: 'minecraft',
    name: 'Minecraft',
    category: 'Games',
    icon: 'box',
    iconBg: 'bg-gradient-to-tr from-amber-900 via-lime-700 to-emerald-500',
    bannerGradient: 'linear-gradient(135deg, #052e16 0%, #14532d 48%, #451a03 100%)',
    bannerAccent: '#4ade80',
    motif: 'grid',
    version: '1.8',
    sizeBytes: 6420,
    sizeLabel: '6.3 KB',
    tagline: 'Play Minecraft directly inside MashOS. Owned by Eaglercraft.com.',
    details: [
      'This game is owned by Eaglercraft.com.',
      'Streams Minecraft directly inside MashOS via iframe (minecraftdarsh.edgeone.app).',
      'Supports keyboard & mouse controls, pointer lock, audio, and fullscreen play.',
      'Includes quick Reload and Fullscreen controls in the window toolbar.',
      'Releases memory and stops game audio automatically when you close the window.'
    ],
    appDef: minecraftApp
  }
];

const MARKET_ID_SET = new Set(MARKET_CATALOG.map((a) => a.id));

export class MarketService {
  private installedIds: Set<string> = new Set();
  private removedIds: Set<string> = new Set();
  private localUpdatedAt = 0;
  private localDirty = false;
  private activeScopeKey = 'guest';
  private ratings: Map<string, number> = new Map();
  private initialized = false;
  private listenersBound = false;
  private pendingSelectedId: string | null = null;
  private installingIds: Set<string> = new Set();

  public getCatalog(): MarketAppEntry[] {
    return MARKET_CATALOG;
  }

  public getEntry(id: string): MarketAppEntry | undefined {
    return MARKET_CATALOG.find((e) => e.id === id);
  }

  public isMarketApp(id: string): boolean {
    return MARKET_ID_SET.has(id);
  }

  public isInstalled(id: string): boolean {
    if (!MARKET_ID_SET.has(id)) return true;
    return this.installedIds.has(id);
  }

  public isInstalling(id: string): boolean {
    return this.installingIds.has(id);
  }

  public getInstalledIds(): string[] {
    return Array.from(this.installedIds);
  }

  public getInstalledAppsStorage(): { bytes: number; count: number; sizeFormatted: string } {
    let bytes = 0;
    let count = 0;
    for (const id of this.installedIds) {
      const entry = this.getEntry(id);
      if (entry) {
        bytes += entry.sizeBytes;
        count++;
      }
    }
    return { bytes, count, sizeFormatted: formatBytes(bytes) };
  }

  public getRating(id: string): number {
    const val = this.ratings.get(id);
    return typeof val === 'number' && val >= 1 && val <= 5 ? Math.round(val) : 0;
  }

  public setRating(id: string, stars: number): number {
    if (!MARKET_ID_SET.has(id)) return 0;
    const clamped = Math.max(0, Math.min(5, Math.round(stars)));
    if (clamped === 0 || this.ratings.get(id) === clamped) {
      this.ratings.delete(id);
    } else {
      this.ratings.set(id, clamped);
    }
    this.persistRatings();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(MARKET_CHANGED_EVENT, {
        detail: { installedIds: Array.from(this.installedIds), ratedId: id, rating: this.getRating(id) }
      }));
    }
    return this.getRating(id);
  }

  public consumePendingSelectedId(): string | null {
    const id = this.pendingSelectedId;
    this.pendingSelectedId = null;
    return id;
  }

  private getScopeKey(): string {
    const uid = userCloudSync.getUid();
    return uid ? `u_${uid}` : 'guest';
  }

  private readLocalBackup(scopeKey: string): LocalMarketBackup | null {
    if (isVmSandboxMode() || typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem(`${MARKET_LOCAL_KEY_PREFIX}${scopeKey}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      const installedIds = Array.isArray(parsed.installedIds)
        ? parsed.installedIds.filter((id: any) => typeof id === 'string' && MARKET_ID_SET.has(id))
        : [];
      const removedIds = Array.isArray(parsed.removedIds)
        ? parsed.removedIds.filter((id: any) => typeof id === 'string' && MARKET_ID_SET.has(id))
        : [];
      return {
        installedIds,
        removedIds,
        updatedAt: Number(parsed.updatedAt || 0),
        dirty: Boolean(parsed.dirty)
      };
    } catch {
      return null;
    }
  }

  private writeLocalBackup(scopeKey = this.activeScopeKey) {
    if (isVmSandboxMode() || typeof window === 'undefined') return;
    try {
      const payload: LocalMarketBackup = {
        installedIds: Array.from(this.installedIds),
        removedIds: Array.from(this.removedIds),
        updatedAt: this.localUpdatedAt,
        dirty: this.localDirty
      };
      localStorage.setItem(`${MARKET_LOCAL_KEY_PREFIX}${scopeKey}`, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }

  private mergeRemoteInstalled(remoteIdsRaw: any[], remoteUpdatedAt: number): boolean {
    const remoteSet = new Set(
      remoteIdsRaw.filter((id: any) => typeof id === 'string' && MARKET_ID_SET.has(id))
    );
    const localIds = new Set(this.installedIds);
    let needsCloudPush = false;

    if (this.localDirty || this.localUpdatedAt > remoteUpdatedAt) {
      // Keep local installs/uninstalls and also absorb any remote app not explicitly removed locally
      const merged = new Set(localIds);
      for (const id of remoteSet) {
        if (!this.removedIds.has(id)) {
          merged.add(id);
        }
      }
      this.installedIds = merged;
      needsCloudPush = true;
    } else if (remoteSet.size === 0 && localIds.size > 0 && remoteUpdatedAt === 0) {
      // Guard against an empty/uninitialized cloud response wiping existing local downloads
      needsCloudPush = true;
    } else {
      // Remote is genuinely newer or equal — adopt it, keeping nothing explicitly removed locally
      const merged = new Set(remoteSet);
      for (const id of this.removedIds) {
        if (merged.has(id) && remoteUpdatedAt <= this.localUpdatedAt) {
          merged.delete(id);
          needsCloudPush = true;
        }
      }
      this.installedIds = merged;
      if (remoteUpdatedAt > this.localUpdatedAt) {
        this.localUpdatedAt = remoteUpdatedAt;
        this.removedIds.clear();
      }
      this.localDirty = needsCloudPush;
    }

    this.writeLocalBackup(this.activeScopeKey);
    return needsCloudPush;
  }

  public init() {
    appChangeTracker.init();
    this.loadFromCache();
    this.syncSystemVisibility();
    if (!this.listenersBound && typeof window !== 'undefined') {
      this.listenersBound = true;
      window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
        const detail = (ev as CustomEvent)?.detail;
        if (detail?.appId === MARKET_CLOUD_APP_ID) {
          const scopeKey = this.getScopeKey();
          if (scopeKey !== this.activeScopeKey) {
            this.loadFromCache();
          }
          const ids = Array.isArray(detail?.data?.installedIds) ? detail.data.installedIds : [];
          const remoteUpdatedAt = userCloudSync.getAppStateUpdatedAt(MARKET_CLOUD_APP_ID);
          const needsPush = this.mergeRemoteInstalled(ids, remoteUpdatedAt);
          if (needsPush && userCloudSync.getUid()) {
            this.pushToCloudOnly();
          }
          this.syncSystemVisibility();
        } else if (detail?.appId === MARKET_RATINGS_CLOUD_APP_ID) {
          this.loadRatingsFromCache();
          window.dispatchEvent(new CustomEvent(MARKET_CHANGED_EVENT, {
            detail: { installedIds: Array.from(this.installedIds) }
          }));
        }
      });
      window.addEventListener('mashos_user_changed', () => {
        const prevScope = this.activeScopeKey;
        const prevIds = new Set(this.installedIds);
        const nextScope = this.getScopeKey();
        this.loadFromCache();
        // If user just signed in from guest after installing apps, carry those installs into their account
        if (prevScope === 'guest' && nextScope !== 'guest' && prevIds.size > 0) {
          let added = false;
          for (const id of prevIds) {
            if (!this.installedIds.has(id) && !this.removedIds.has(id)) {
              this.installedIds.add(id);
              added = true;
            }
          }
          if (added) {
            this.localUpdatedAt = Date.now();
            this.localDirty = true;
            this.writeLocalBackup(nextScope);
            this.pushToCloudOnly();
          }
        }
        // If this UID has pending local installs, push them immediately now that auth is active
        if (nextScope !== 'guest' && this.localDirty) {
          this.pushToCloudOnly();
        }
        this.syncSystemVisibility();
      });
    }
    this.initialized = true;
  }

  private loadFromCache() {
    if (isVmSandboxMode()) {
      this.installedIds = new Set();
      this.removedIds = new Set();
      this.localUpdatedAt = 0;
      this.localDirty = false;
      this.ratings.clear();
      return;
    }
    const nextScope = this.getScopeKey();
    const isScopeSwitch = nextScope !== this.activeScopeKey;
    const prevInstalled = new Set(this.installedIds);
    this.activeScopeKey = nextScope;

    const backup = this.readLocalBackup(nextScope);
    if (backup) {
      this.installedIds = new Set(backup.installedIds);
      this.removedIds = new Set(backup.removedIds);
      this.localUpdatedAt = backup.updatedAt;
      this.localDirty = backup.dirty;
    } else if (!isScopeSwitch && prevInstalled.size > 0) {
      // Keep current in-memory installed apps until cloud confirms otherwise
      this.installedIds = prevInstalled;
    } else {
      this.installedIds = new Set();
      this.removedIds = new Set();
      this.localUpdatedAt = 0;
      this.localDirty = false;
    }

    // Only apply cloud cache once it has actually been loaded for this session
    if (userCloudSync.hasLoadedApp(MARKET_CLOUD_APP_ID)) {
      const state = userCloudSync.getAppState<{ installedIds?: string[] }>(MARKET_CLOUD_APP_ID, {
        installedIds: []
      });
      const list = Array.isArray(state?.installedIds) ? state.installedIds : [];
      const remoteUpdatedAt = userCloudSync.getAppStateUpdatedAt(MARKET_CLOUD_APP_ID);
      const needsPush = this.mergeRemoteInstalled(list, remoteUpdatedAt);
      if (needsPush && userCloudSync.getUid()) {
        this.pushToCloudOnly();
      }
    }
    this.loadRatingsFromCache();
  }

  private loadRatingsFromCache() {
    this.ratings.clear();
    if (isVmSandboxMode()) return;
    const raw = userCloudSync.getAppState<{ ratings?: Record<string, number> }>(MARKET_RATINGS_CLOUD_APP_ID, {
      ratings: {}
    });
    if (raw?.ratings && typeof raw.ratings === 'object') {
      for (const [id, stars] of Object.entries(raw.ratings)) {
        if (!MARKET_ID_SET.has(id)) continue;
        const n = Math.round(Number(stars));
        if (n >= 1 && n <= 5) this.ratings.set(id, n);
      }
    }
  }

  private pushToCloudOnly() {
    if (isVmSandboxMode() || !userCloudSync.getUid()) return;
    userCloudSync.setAppState(
      MARKET_CLOUD_APP_ID,
      { installedIds: Array.from(this.installedIds) },
      true
    );
    this.localDirty = false;
    this.writeLocalBackup(this.activeScopeKey);
  }

  private persist() {
    if (isVmSandboxMode()) return;
    this.activeScopeKey = this.getScopeKey();
    this.localUpdatedAt = Date.now();
    this.localDirty = !userCloudSync.getUid();
    this.writeLocalBackup(this.activeScopeKey);
    userCloudSync.setAppState(
      MARKET_CLOUD_APP_ID,
      { installedIds: Array.from(this.installedIds) },
      true
    );
  }

  private persistRatings() {
    if (isVmSandboxMode()) return;
    const ratingsObj: Record<string, number> = {};
    for (const [id, stars] of this.ratings.entries()) {
      ratingsObj[id] = stars;
    }
    userCloudSync.setAppState(
      MARKET_RATINGS_CLOUD_APP_ID,
      { ratings: ratingsObj },
      true
    );
  }

  public syncSystemVisibility() {
    const core = (window as any).MashCore;
    if (core?.apps) {
      for (const entry of MARKET_CATALOG) {
        if (this.installedIds.has(entry.id)) {
          core.apps.register(entry.appDef);
        } else {
          core.apps.unregister(entry.id);
          // Close any open window for an uninstalled app
          const openWin = windowManager.windows.find((w) => w.id === entry.id);
          if (openWin) {
            windowManager.close(entry.id);
          }
        }
      }
    }

    // Gate Atlas Voice across every launcher and settings panel
    (window as any).AtlasVoice?.syncInstalledState?.();

    // Refresh OS UI surfaces so installed/uninstalled apps appear or disappear cleanly
    const ui = (window as any).MashUI;
    if (ui) {
      ui.renderStartMenu?.();
      ui.renderDock?.();
      ui.renderDesktopShortcuts?.();
    }

    const launcher = (window as any).MashLauncherTheme;
    if (launcher) {
      if (launcher.currentMode === 'win11') {
        launcher.renderWin11Taskbar?.();
        launcher.renderWin11StartMenu?.();
      } else if (launcher.currentMode === 'macos') {
        launcher.renderMacOSDock?.();
      }
      launcher.onWindowsChanged?.();
    }

    // Refresh storage quota indicators and breakdown meters with installed app space
    filesystem.refreshStorageAlertUI();

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(MARKET_CHANGED_EVENT, {
        detail: { installedIds: Array.from(this.installedIds) }
      }));
    }
  }

  public async install(id: string): Promise<boolean> {
    const entry = this.getEntry(id);
    if (!entry) return false;
    if (this.installedIds.has(id) || this.installingIds.has(id)) return true;

    if (!filesystem.canStoreAdditionalBytes(entry.sizeBytes)) {
      filesystem.notifyStorageQuotaExceeded(entry.sizeBytes);
      return false;
    }

    this.installingIds.add(id);
    window.dispatchEvent(new CustomEvent(MARKET_CHANGED_EVENT, {
      detail: { installedIds: Array.from(this.installedIds), installingId: id }
    }));

    // Brief tactile install transition
    await new Promise((resolve) => setTimeout(resolve, 650));

    this.installingIds.delete(id);
    this.removedIds.delete(id);
    this.installedIds.add(id);
    appChangeTracker.onInstall(id);
    this.persist();
    this.syncSystemVisibility();

    notifications.add(
      `${entry.name} Installed`,
      `${entry.name} (${entry.sizeLabel}) is ready to launch.`,
      'success',
      { appId: id }
    );
    return true;
  }

  public async uninstall(id: string): Promise<boolean> {
    const entry = this.getEntry(id);
    if (!entry || !this.installedIds.has(id)) return false;

    this.installedIds.delete(id);
    this.removedIds.add(id);
    this.persist();
    this.syncSystemVisibility();

    await appChangeTracker.revertAllForApp(id);
    this.syncSystemVisibility();

    notifications.add(
      `${entry.name} Uninstalled`,
      `Removed from your apps and reverted its changes and files.`,
      'info'
    );
    return true;
  }

  public openInMarket(appId?: string) {
    if (appId && MARKET_ID_SET.has(appId)) {
      this.pendingSelectedId = appId;
    }
    const core = (window as any).MashCore;
    if (!core?.apps?.registry?.['market']) return;
    core.apps.open('market');
    windowManager.focus('market');
    if (appId && MARKET_ID_SET.has(appId)) {
      setTimeout(() => {
        (window as any).MashMarketCtrl?.selectApp?.(appId);
      }, 40);
    }
  }

  public isInitialized(): boolean {
    return this.initialized;
  }
}

export const marketService = new MarketService();
if (typeof window !== 'undefined') {
  (window as any).MarketService = marketService;
}
