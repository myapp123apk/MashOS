import { filesystem } from './filesystem.ts';

export interface FileAssociation {
  extension: string;
  defaultAppId: string;
  compatibleAppIds: string[];
  icon: string;
  label: string;
}

export const FILE_ASSOCIATIONS: Record<string, FileAssociation> = {
  txt: {
    extension: 'txt',
    defaultAppId: 'notes',
    compatibleAppIds: ['notes', 'codeeditor', 'docs', 'textviewer'],
    icon: 'file-text',
    label: 'Text Document'
  },
  md: {
    extension: 'md',
    defaultAppId: 'codeeditor',
    compatibleAppIds: ['codeeditor', 'notes', 'docs', 'textviewer'],
    icon: 'file-code',
    label: 'Markdown Document'
  },
  json: {
    extension: 'json',
    defaultAppId: 'codeeditor',
    compatibleAppIds: ['codeeditor', 'textviewer', 'notes'],
    icon: 'file-json',
    label: 'JSON Data File'
  },
  csv: {
    extension: 'csv',
    defaultAppId: 'spreadsheets',
    compatibleAppIds: ['spreadsheets', 'codeeditor', 'textviewer', 'notes'],
    icon: 'table',
    label: 'CSV Spreadsheet'
  },
  html: {
    extension: 'html',
    defaultAppId: 'browser',
    compatibleAppIds: ['browser', 'codeeditor', 'textviewer', 'notes'],
    icon: 'code-xml',
    label: 'HTML Document'
  },
  css: {
    extension: 'css',
    defaultAppId: 'codeeditor',
    compatibleAppIds: ['codeeditor', 'textviewer', 'notes'],
    icon: 'file-code',
    label: 'CSS Stylesheet'
  },
  js: {
    extension: 'js',
    defaultAppId: 'codeeditor',
    compatibleAppIds: ['codeeditor', 'textviewer', 'notes'],
    icon: 'file-code',
    label: 'JavaScript Source'
  },
  py: {
    extension: 'py',
    defaultAppId: 'codeeditor',
    compatibleAppIds: ['codeeditor', 'textviewer', 'notes'],
    icon: 'file-code',
    label: 'Python Source & Test Suite'
  },
  msh: {
    extension: 'msh',
    defaultAppId: 'mashscript',
    compatibleAppIds: ['mashscript', 'codeeditor', 'textviewer', 'notes'],
    icon: 'terminal-square',
    label: 'MashScript App'
  },
  zip: {
    extension: 'zip',
    defaultAppId: 'archivemanager',
    compatibleAppIds: ['archivemanager'],
    icon: 'archive',
    label: 'ZIP Archive Container'
  },
  png: {
    extension: 'png',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer', 'imageeditor', 'converter', 'paint', 'browser'],
    icon: 'image',
    label: 'PNG Image'
  },
  jpg: {
    extension: 'jpg',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer', 'imageeditor', 'converter', 'paint', 'browser'],
    icon: 'image',
    label: 'JPEG Image'
  },
  jpeg: {
    extension: 'jpeg',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer', 'imageeditor', 'converter', 'browser'],
    icon: 'image',
    label: 'JPEG Image'
  },
  webp: {
    extension: 'webp',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer', 'imageeditor', 'converter', 'browser'],
    icon: 'image',
    label: 'WebP Image'
  },
  gif: {
    extension: 'gif',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer', 'imageeditor', 'converter', 'browser'],
    icon: 'image',
    label: 'GIF Image'
  },
  bmp: {
    extension: 'bmp',
    defaultAppId: 'imageeditor',
    compatibleAppIds: ['imageeditor', 'converter', 'imageviewer'],
    icon: 'image',
    label: 'BMP Bitmap Image'
  },
  svg: {
    extension: 'svg',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer', 'imageeditor', 'converter', 'browser', 'textviewer'],
    icon: 'file-image',
    label: 'SVG Vector Graphic'
  },
  pdf: {
    extension: 'pdf',
    defaultAppId: 'pdfviewer',
    compatibleAppIds: ['pdfviewer', 'browser'],
    icon: 'file-text',
    label: 'PDF Document'
  },
  mp3: {
    extension: 'mp3',
    defaultAppId: 'audioplayer',
    compatibleAppIds: ['audioplayer'],
    icon: 'music',
    label: 'MP3 Audio'
  },
  wav: {
    extension: 'wav',
    defaultAppId: 'audioplayer',
    compatibleAppIds: ['audioplayer'],
    icon: 'music',
    label: 'WAV Audio'
  },
  mp4: {
    extension: 'mp4',
    defaultAppId: 'videoplayer',
    compatibleAppIds: ['videoplayer'],
    icon: 'video',
    label: 'MP4 Video'
  },
  webm: {
    extension: 'webm',
    defaultAppId: 'videoplayer',
    compatibleAppIds: ['videoplayer'],
    icon: 'video',
    label: 'WebM Video'
  },
  mdoc: {
    extension: 'mdoc',
    defaultAppId: 'docs',
    compatibleAppIds: ['docs', 'notes'],
    icon: 'file-text',
    label: 'Docs Document'
  },
  msheet: {
    extension: 'msheet',
    defaultAppId: 'spreadsheets',
    compatibleAppIds: ['spreadsheets'],
    icon: 'table',
    label: 'Spreadsheet'
  },
  mslide: {
    extension: 'mslide',
    defaultAppId: 'slides',
    compatibleAppIds: ['slides'],
    icon: 'presentation',
    label: 'Slides Presentation'
  },
  mboard: {
    extension: 'mboard',
    defaultAppId: 'board',
    compatibleAppIds: ['board', 'textviewer'],
    icon: 'pen-tool',
    label: 'MashOS Board Canvas'
  },
  medit: {
    extension: 'medit',
    defaultAppId: 'imageeditor',
    compatibleAppIds: ['imageeditor', 'textviewer'],
    icon: 'image-plus',
    label: 'Editor Studio Project'
  }
};

export function getFileAssociation(filename: string): FileAssociation {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (FILE_ASSOCIATIONS[ext]) {
    return FILE_ASSOCIATIONS[ext];
  }
  return {
    extension: ext,
    defaultAppId: 'textviewer',
    compatibleAppIds: ['textviewer', 'notes'],
    icon: 'file',
    label: ext ? `${ext.toUpperCase()} File` : 'Generic File'
  };
}

export async function openFileInApp(path: string, customAppId?: string) {
  const node = filesystem.getNode(path);
  if (!node) return;

  if (node.type === 'dir') {
    filesystem.currentPath = path;
    (window as any).MashCore?.apps?.open('files');
    (window as any).MashFilesUI?.refresh();
    return;
  }

  const assoc = getFileAssociation(node.name);
  const appId = customAppId || assoc.defaultAppId;
  const content = await filesystem.ensureFileContent(path);

  // Set file payload for the target app
  (window as any)._activeOpenFile = {
    path,
    name: node.name,
    content,
    mime: node.mime || 'text/plain',
    size: node.size
  };

  if (appId === 'mashscript' && node.name.toLowerCase().endsWith('.msh')) {
    const rt = (window as any).MashScriptRuntime;
    if (rt?.launch) {
      rt.launch(content || '', { filePath: path, fileName: node.name });
      return;
    }
  }

  (window as any).MashCore?.apps?.open(appId);
  if (appId === 'codeeditor') {
    setTimeout(() => {
      (window as any).MashCodeCtrl?.loadFile(path, node.name);
    }, 60);
  }
}
