import { createAIApp } from './aiAppFactory.ts';

const DEEPSEEK_MARK = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M4 13c2-5 7-8 12-6 3 1 4 4 4 6-3 3-8 5-13 3-2-1-3-2-3-3z"></path>
  <circle cx="15" cy="10.5" r="1" fill="currentColor"></circle>
</svg>`;

export const deepseekApp = createAIApp({
  id: 'deepseek',
  name: 'DeepSeek',
  providerLabel: 'DeepSeek',
  icon: 'brain',
  brandSvg: DEEPSEEK_MARK,
  defaultTheme: 'light',
  defaultModel: 'deepseek/deepseek-chat',
  fallbackModels: [
    { id: 'deepseek/deepseek-chat', name: 'DeepSeek V3', contextLength: 128000 },
    { id: 'deepseek/deepseek-r1', name: 'DeepSeek R1', contextLength: 128000 },
    { id: 'deepseek/deepseek-chat-v3-0324', name: 'DeepSeek V3 (0324)', contextLength: 128000 }
  ],
  greeting: "Hi, I'm DeepSeek.",
  greetingSub: 'DeepSeek V3 & R1 models routed through OpenRouter with DeepThink and Code Canvas.',
  inputPlaceholder: 'Message DeepSeek',
  disclaimer: 'Powered via OpenRouter · Not an official DeepSeek app',
  canvasLabel: 'Code Canvas',
  memoryLabel: 'Memory',
  reasoningLabel: 'DeepThink',
  promptStarters: [
    { title: 'DeepThink math', prompt: 'Prove why there are infinitely many prime numbers and explain every step clearly.' },
    { title: 'Build algorithm viz', prompt: 'Create an interactive HTML/Canvas sorting algorithm visualizer (QuickSort & MergeSort).' },
    { title: 'Write clean SQL', prompt: 'Write efficient PostgreSQL queries for monthly retention cohort analysis.' },
    { title: 'System design', prompt: 'Design a rate limiter supporting per-user sliding windows in TypeScript.' }
  ],
  composerModeChips: [
    { id: 'deepthink', label: 'DeepThink (R1)', icon: 'brain', action: 'reasoning_hint' },
    { id: 'canvas', label: 'Code Canvas', icon: 'code-2', action: 'canvas' },
    { id: 'memory', label: 'Memory', icon: 'bookmark', action: 'memory' }
  ],
  desktopBgClass: 'bg-blue-700/95',
  windowWidth: '1100px',
  windowHeight: '720px'
});
