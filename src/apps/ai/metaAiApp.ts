import { createAIApp } from './aiAppFactory.ts';

const META_AI_RING = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="mai-meta-ring" x1="2" y1="22" x2="22" y2="2" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0064e0" />
      <stop offset="52%" stop-color="#0082fb" />
      <stop offset="100%" stop-color="#a033ff" />
    </linearGradient>
  </defs>
  <circle cx="12" cy="12" r="8.2" stroke="url(#mai-meta-ring)" stroke-width="3.2" />
</svg>`;

export const metaAiApp = createAIApp({
  id: 'metaai',
  name: 'Meta AI',
  providerLabel: 'Meta',
  icon: 'circle-dot',
  brandSvg: META_AI_RING,
  defaultTheme: 'light',
  defaultModel: 'meta/muse-spark-1.3',
  fallbackModels: [
    { id: 'meta/muse-spark-1.3', name: 'Muse Spark 1.3', contextLength: 131072 },
    { id: 'meta/muse-wonder', name: 'Muse Wonder', contextLength: 131072 },
    { id: 'meta/muse-ember-1.1', name: 'Muse Ember 1.1', contextLength: 131072 },
    { id: 'meta/muse-glimmer-30b', name: 'Muse Glimmer 30B', contextLength: 131072 },
    { id: 'meta/muse-spark-open', name: 'Muse Spark Open', contextLength: 131072 }
  ],
  greeting: 'Ask Meta AI anything',
  greetingSub: 'Meta Muse models routed through OpenRouter with Canvas and memory.',
  inputPlaceholder: 'Ask Meta AI anything...',
  disclaimer: 'Powered via OpenRouter · Not an official Meta app',
  canvasLabel: 'Canvas',
  memoryLabel: 'Memory',
  reasoningLabel: 'Reasoning',
  promptStarters: [
    { title: 'Interactive demo', prompt: 'Build a sleek HTML color palette generator with copy buttons and contrast ratios.' },
    { title: 'Write faster', prompt: 'Draft a clear product launch announcement for a new desktop productivity tool.' },
    { title: 'Think it through', prompt: 'Break down the tradeoffs between client-side state, IndexedDB, and cloud sync.' },
    { title: 'Plan a day', prompt: 'Create a realistic one-day itinerary for exploring Kyoto with food stops.' }
  ],
  composerModeChips: [
    { id: 'canvas', label: 'Canvas', icon: 'layout-panel-left', action: 'canvas' },
    { id: 'memory', label: 'Memory', icon: 'bookmark', action: 'memory' },
    { id: 'wonder', label: 'Wonder', icon: 'sparkles', action: 'reasoning_hint' }
  ],
  desktopBgClass: 'bg-gradient-to-tr from-blue-600 via-sky-500 to-purple-600',
  windowWidth: '1100px',
  windowHeight: '720px'
});
