import { createAIApp } from './aiAppFactory.ts';

const CLAUDE_MARK = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
  <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"></path>
</svg>`;

export const claudeApp = createAIApp({
  id: 'claude',
  name: 'Claude',
  providerLabel: 'Anthropic',
  icon: 'feather',
  brandSvg: CLAUDE_MARK,
  defaultTheme: 'light',
  defaultModel: 'anthropic/claude-sonnet-4.5',
  fallbackModels: [
    { id: 'anthropic/claude-sonnet-4.5', name: 'Claude Sonnet 4.5', contextLength: 200000 },
    { id: 'anthropic/claude-haiku-4.5', name: 'Claude Haiku 4.5', contextLength: 200000 },
    { id: 'anthropic/claude-opus-4', name: 'Claude Opus 4', contextLength: 200000 },
    { id: 'anthropic/claude-3.5-sonnet', name: 'Claude 3.5 Sonnet', contextLength: 200000 }
  ],
  greeting: 'How can I help you today?',
  greetingSub: 'Anthropic Claude models routed through OpenRouter with Artifacts and memory.',
  inputPlaceholder: 'How can I help you today?',
  disclaimer: 'Powered via OpenRouter · Not an official Anthropic app',
  canvasLabel: 'Artifacts',
  memoryLabel: 'Memory',
  reasoningLabel: 'Extended thinking',
  promptStarters: [
    { title: 'Create an Artifact', prompt: 'Create a clean, warm-toned HTML markdown note-taker artifact with live preview.' },
    { title: 'Refine writing', prompt: 'Rewrite this idea into a crisp, thoughtful product announcement.' },
    { title: 'Code architecture', prompt: 'Design a clean folder structure for a modular TypeScript web application.' },
    { title: 'Deep analysis', prompt: 'Break down the pros and cons of server-side rendering vs single-page apps.' }
  ],
  composerModeChips: [
    { id: 'artifacts', label: 'Artifacts', icon: 'layers', action: 'canvas' },
    { id: 'memory', label: 'Memory', icon: 'brain', action: 'memory' }
  ],
  desktopBgClass: 'bg-orange-700/95',
  windowWidth: '1120px',
  windowHeight: '720px'
});
