import { createAIApp } from './aiAppFactory.ts';

const GEMINI_MARK = `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
  <path d="M12 2c.6 5.4 4.6 9.4 10 10-5.4.6-9.4 4.6-10 10-.6-5.4-4.6-9.4-10-10 5.4-.6 9.4-4.6 10-10z"></path>
</svg>`;

export const geminiApp = createAIApp({
  id: 'gemini',
  name: 'Gemini',
  providerLabel: 'Google',
  icon: 'sparkles',
  brandSvg: GEMINI_MARK,
  defaultTheme: 'dark',
  defaultModel: 'google/gemini-2.5-flash',
  fallbackModels: [
    { id: 'google/gemini-2.5-flash', name: 'Gemini 2.5 Flash', contextLength: 1048576 },
    { id: 'google/gemini-2.5-pro', name: 'Gemini 2.5 Pro', contextLength: 1048576 },
    { id: 'google/gemini-2.0-flash-001', name: 'Gemini 2.0 Flash', contextLength: 1048576 }
  ],
  greeting: 'Hello, there',
  greetingSub: 'Google Gemini models routed through OpenRouter with Canvas and saved info.',
  inputPlaceholder: 'Ask Gemini',
  disclaimer: 'Powered via OpenRouter · Not an official Google app',
  canvasLabel: 'Canvas',
  memoryLabel: 'Saved info',
  reasoningLabel: 'Show thinking',
  promptStarters: [
    { title: 'Interactive Canvas', prompt: 'Build an interactive HTML solar system orbit visualizer using Canvas 2D.' },
    { title: 'Study guide', prompt: 'Create a structured 7-day study plan to learn TypeScript from scratch.' },
    { title: 'Compare options', prompt: 'Compare SQLite, PostgreSQL, and Firestore for a small web app.' },
    { title: 'Brainstorm ideas', prompt: 'Suggest 6 creative weekend coding projects I can finish in two days.' }
  ],
  composerModeChips: [
    { id: 'canvas', label: 'Canvas', icon: 'layout-panel-left', action: 'canvas' },
    { id: 'memory', label: 'Saved info', icon: 'bookmark', action: 'memory' },
    { id: 'pro', label: 'Pro', icon: 'sparkles', action: 'reasoning_hint' }
  ],
  desktopBgClass: 'bg-gradient-to-tr from-blue-600 via-indigo-500 to-purple-500',
  windowWidth: '1100px',
  windowHeight: '720px'
});
