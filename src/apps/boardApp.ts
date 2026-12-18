import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { AppDefinition } from '../core/types.ts';
import { BoardView } from './board/BoardView.tsx';

let activeRoot: Root | null = null;

export const boardApp: AppDefinition = {
  id: 'board',
  name: 'Board',
  icon: 'pen-tool',
  width: '1040px',
  height: '680px',
  render() {
    return `<div id="mash-board-root" class="w-full h-full overflow-hidden"></div>`;
  },
  onMount() {
    const container = document.getElementById('mash-board-root');
    if (!container) return;
    if (activeRoot) {
      activeRoot.unmount();
      activeRoot = null;
    }
    activeRoot = createRoot(container);
    activeRoot.render(React.createElement(BoardView));
  },
  onClose() {
    if (activeRoot) {
      activeRoot.unmount();
      activeRoot = null;
    }
  }
};
