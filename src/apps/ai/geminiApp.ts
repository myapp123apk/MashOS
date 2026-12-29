import { createAIApp } from './aiAppFactory.ts';

const GEMINI_MARK = `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
  <path d="M12 2c.4 5.2 4.8 9.6 10 10-5.2.4-9.6 4.8-10 10-.4-5.2-4.8-9.6-10-10 5.2-.4 9.6-4.8 10-10z"></path>
</svg>`;

export const geminiApp = createAIApp({
  id: 'gemini',
  name: 'Gemini',
  providerLabel: 'Google',
  apiRoute: 'gemini',
  modelSourceLabel: 'Gemini Model (Direct API)',
  icon: 'sparkles',
  brandSvg: GEMINI_MARK,
  defaultTheme: 'dark',
  defaultModel: 'gemini-3.5-flash-lite',
  fallbackModels: [
    { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash Lite', contextLength: 1000000, description: 'Ultra-fast lightweight Gemini model' },
    { id: 'gemini-helium', name: 'Gemini Helium', contextLength: 1000000, description: 'Fast flagship Gemini Flash / Helium model' },
    { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', contextLength: 1000000, description: 'Balanced reasoning and coding Gemini model' }
  ],
  greeting: 'Hello! How can I help today?',
  greetingSub: 'Google Gemini models connected directly via the Gemini Interactions API with Canvas and memory.',
  inputPlaceholder: 'Ask Gemini...',
  disclaimer: 'Powered directly by Gemini API · Uses dedicated server-side GEMINI_APP_API_KEY',
  canvasLabel: 'Canvas',
  memoryLabel: 'Memory',
  reasoningLabel: 'Reasoning',
  promptStarters: [
    { title: 'Build in Canvas', prompt: 'Create a single-file interactive HTML color palette generator with copy buttons.' },
    { title: 'Fast summary', prompt: 'Summarize the key differences between REST, GraphQL, and WebSockets in a crisp table.' },
    { title: 'Code walkthrough', prompt: 'Explain how AbortController cancels fetch streams in TypeScript with a short snippet.' },
    { title: 'Brainstorm ideas', prompt: 'Suggest 5 creative micro-app ideas I could build inside MashOS.' }
  ],
  composerModeChips: [
    { id: 'canvas', label: 'Canvas', icon: 'code-2', action: 'canvas' },
    { id: 'reason', label: 'Think', icon: 'lightbulb', action: 'reasoning_hint' },
    { id: 'memory', label: 'Memory', icon: 'brain', action: 'memory' }
  ],
  desktopBgClass: 'bg-gradient-to-tr from-blue-600 via-indigo-500 to-sky-400',
  windowWidth: '1100px',
  windowHeight: '720px'
});
