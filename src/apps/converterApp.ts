import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { AppDefinition } from '../core/types.ts';
import { ConverterView } from './converter/ConverterView.tsx';

let activeRoot: Root | null = null;

export const converterApp: AppDefinition = {
  id: 'converter',
  name: 'Converter',
  icon: 'repeat',
  width: '860px',
  height: '580px',
  render() {
    return `<div id="mash-converter-root" class="w-full h-full overflow-hidden"></div>`;
  },
  onMount() {
    const container = document.getElementById('mash-converter-root');
    if (!container) return;
    if (activeRoot) {
      activeRoot.unmount();
      activeRoot = null;
    }
    activeRoot = createRoot(container);
    activeRoot.render(React.createElement(ConverterView));
  },
  onClose() {
    if (activeRoot) {
      activeRoot.unmount();
      activeRoot = null;
    }
  }
};
