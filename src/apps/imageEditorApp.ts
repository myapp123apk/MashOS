import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { AppDefinition } from '../core/types.ts';
import { ImageEditorView } from './editor/ImageEditorView.tsx';

let activeRoot: Root | null = null;

export const imageEditorApp: AppDefinition = {
  id: 'imageeditor',
  name: 'Editor',
  icon: 'image-plus',
  width: '980px',
  height: '640px',
  render() {
    return `<div id="mash-image-editor-root" class="w-full h-full overflow-hidden"></div>`;
  },
  onMount() {
    const container = document.getElementById('mash-image-editor-root');
    if (!container) return;
    if (activeRoot) {
      activeRoot.unmount();
      activeRoot = null;
    }
    activeRoot = createRoot(container);
    activeRoot.render(React.createElement(ImageEditorView));
  },
  onClose() {
    if (activeRoot) {
      activeRoot.unmount();
      activeRoot = null;
    }
  }
};
