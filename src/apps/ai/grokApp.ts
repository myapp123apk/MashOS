import { createAIApp } from './aiAppFactory.ts';

const GROK_MARK = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
  <path d="M5 19L19 5"></path>
  <circle cx="12" cy="12" r="8.5"></circle>
</svg>`;

export const grokApp = createAIApp({
  id: 'grok',
  name: 'Grok',
  providerLabel: 'xAI',
  icon: 'zap',
  brandSvg: GROK_MARK,
  defaultTheme: 'dark',
  defaultModel: 'x-ai/grok-3',
  fallbackModels: [
    { id: 'x-ai/grok-3', name: 'Grok 3', contextLength: 131072 },
    { id: 'x-ai/grok-3-mini', name: 'Grok 3 Mini', contextLength: 131072 },
    { id: 'x-ai/grok-code-fast-1', name: 'Grok Code Fast 1', contextLength: 131072 },
    { id: 'x-ai/grok-2-1212', name: 'Grok 2', contextLength: 131072 }
  ],
  greeting: 'What do you want to know?',
  greetingSub: 'xAI Grok models routed through OpenRouter with Studio coding and memory.',
  inputPlaceholder: 'Ask anything...',
  disclaimer: 'Powered via OpenRouter · Not an official xAI app',
  canvasLabel: 'Studio',
  memoryLabel: 'Memory',
  reasoningLabel: 'Think trace',
  promptStarters: [
    { title: 'Build in Studio', prompt: 'Create a sleek monochrome HTML dashboard widget with live digital clock and stopwatch.' },
    { title: 'Think it through', prompt: 'Solve this step by step: what are the bottlenecks in real-time browser games?' },
    { title: 'Fast code fix', prompt: 'Show common React state bugs and concise ways to eliminate them.' },
    { title: 'Sharp summary', prompt: 'Give me a blunt, no-fluff overview of how WebSockets differ from SSE.' }
  ],
  composerModeChips: [
    { id: 'canvas', label: 'Studio', icon: 'terminal', action: 'canvas' },
    { id: 'think', label: 'Think', icon: 'lightbulb', action: 'reasoning_hint' },
    { id: 'memory', label: 'Memory', icon: 'brain', action: 'memory' }
  ],
  desktopBgClass: 'bg-neutral-900',
  windowWidth: '1100px',
  windowHeight: '720px'
});
