import { createAIApp } from './aiAppFactory.ts';

const CHATGPT_MARK = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="12" r="9"></circle>
  <path d="M12 3v9l6.5 3.8"></path>
  <path d="M12 12L5.5 15.8"></path>
</svg>`;

export const chatgptApp = createAIApp({
  id: 'chatgpt',
  name: 'ChatGPT',
  providerLabel: 'OpenAI',
  icon: 'message-circle',
  brandSvg: CHATGPT_MARK,
  defaultTheme: 'dark',
  defaultModel: 'openai/gpt-4.1',
  fallbackModels: [
    { id: 'openai/gpt-4.1', name: 'GPT-4.1', contextLength: 1047576 },
    { id: 'openai/gpt-4.1-mini', name: 'GPT-4.1 mini', contextLength: 1047576 },
    { id: 'openai/gpt-4.1-nano', name: 'GPT-4.1 nano', contextLength: 1047576 },
    { id: 'openai/gpt-4o', name: 'GPT-4o', contextLength: 128000 },
    { id: 'openai/o4-mini', name: 'o4-mini', contextLength: 200000 }
  ],
  greeting: 'What can I help with?',
  greetingSub: 'GPT models routed through OpenRouter with Canvas coding and isolated memory.',
  inputPlaceholder: 'Ask anything',
  disclaimer: 'Powered via OpenRouter · Not an official OpenAI app',
  canvasLabel: 'Canvas',
  memoryLabel: 'Memory',
  reasoningLabel: 'Thought process',
  promptStarters: [
    { title: 'Build a web app', prompt: 'Create a single-file interactive HTML Pomodoro timer with dark mode and audio chime.' },
    { title: 'Explain a concept', prompt: 'Explain how transformers and attention mechanisms work with a clear analogy.' },
    { title: 'Write Python', prompt: 'Write a clean Python CLI script that organizes downloads into folders by file type.' },
    { title: 'Draft an email', prompt: 'Help me write a concise, polite follow-up email after a product demo.' }
  ],
  composerModeChips: [
    { id: 'canvas', label: 'Canvas', icon: 'code-2', action: 'canvas' },
    { id: 'memory', label: 'Memory', icon: 'brain', action: 'memory' },
    { id: 'reason', label: 'Reason', icon: 'lightbulb', action: 'reasoning_hint' }
  ],
  desktopBgClass: 'bg-emerald-700/95',
  windowWidth: '1100px',
  windowHeight: '720px'
});
