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
    defaultAppId: 'textviewer',
    compatibleAppIds: ['textviewer', 'codeeditor', 'notes'],
    icon: 'code-xml',
    label: 'HTML Document'
  },
  htm: {
    extension: 'htm',
    defaultAppId: 'textviewer',
    compatibleAppIds: ['textviewer', 'codeeditor', 'notes'],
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
  ts: {
    extension: 'ts',
    defaultAppId: 'codeeditor',
    compatibleAppIds: ['codeeditor', 'textviewer', 'notes'],
    icon: 'file-code',
    label: 'TypeScript Source'
  },
  tsx: {
    extension: 'tsx',
    defaultAppId: 'codeeditor',
    compatibleAppIds: ['codeeditor', 'textviewer', 'notes'],
    icon: 'file-code',
    label: 'TSX Component'
  },
  py: {
    extension: 'py',
    defaultAppId: 'codeeditor',
    compatibleAppIds: ['codeeditor', 'textviewer', 'notes'],
    icon: 'file-code',
    label: 'Python Source & Test Suite'
  },
  sql: {
    extension: 'sql',
    defaultAppId: 'codeeditor',
    compatibleAppIds: ['codeeditor', 'textviewer', 'notes'],
    icon: 'file-code',
    label: 'SQL Script'
  },
  xml: {
    extension: 'xml',
    defaultAppId: 'textviewer',
    compatibleAppIds: ['textviewer', 'codeeditor', 'notes'],
    icon: 'file-code',
    label: 'XML Document'
  },
  yaml: {
    extension: 'yaml',
    defaultAppId: 'textviewer',
    compatibleAppIds: ['textviewer', 'codeeditor', 'notes'],
    icon: 'file-code',
    label: 'YAML Config'
  },
  yml: {
    extension: 'yml',
    defaultAppId: 'textviewer',
    compatibleAppIds: ['textviewer', 'codeeditor', 'notes'],
    icon: 'file-code',
    label: 'YAML Config'
  },
  log: {
    extension: 'log',
    defaultAppId: 'textviewer',
    compatibleAppIds: ['textviewer', 'notes', 'codeeditor'],
    icon: 'file-text',
    label: 'Log File'
  },
  ini: {
    extension: 'ini',
    defaultAppId: 'textviewer',
    compatibleAppIds: ['textviewer', 'notes', 'codeeditor'],
    icon: 'file-text',
    label: 'Configuration File'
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
    compatibleAppIds: ['archivemanager', 'unknownviewer'],
    icon: 'archive',
    label: 'ZIP Archive Container'
  },
  png: {
    extension: 'png',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer', 'imageeditor', 'converter', 'paint'],
    icon: 'image',
    label: 'PNG Image'
  },
  jpg: {
    extension: 'jpg',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer', 'imageeditor', 'converter', 'paint'],
    icon: 'image',
    label: 'JPEG Image'
  },
  jpeg: {
    extension: 'jpeg',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer', 'imageeditor', 'converter'],
    icon: 'image',
    label: 'JPEG Image'
  },
  webp: {
    extension: 'webp',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer', 'imageeditor', 'converter'],
    icon: 'image',
    label: 'WebP Image'
  },
  gif: {
    extension: 'gif',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer', 'imageeditor', 'converter'],
    icon: 'image',
    label: 'GIF Image'
  },
  bmp: {
    extension: 'bmp',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer', 'imageeditor', 'converter'],
    icon: 'image',
    label: 'BMP Bitmap Image'
  },
  avif: {
    extension: 'avif',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer', 'converter'],
    icon: 'image',
    label: 'AVIF Image'
  },
  ico: {
    extension: 'ico',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer'],
    icon: 'image',
    label: 'Icon Image'
  },
  svg: {
    extension: 'svg',
    defaultAppId: 'imageviewer',
    compatibleAppIds: ['imageviewer', 'textviewer', 'codeeditor', 'imageeditor', 'converter'],
    icon: 'file-image',
    label: 'SVG Vector Graphic'
  },
  pdf: {
    extension: 'pdf',
    defaultAppId: 'pdfviewer',
    compatibleAppIds: ['pdfviewer', 'unknownviewer'],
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
  ogg: {
    extension: 'ogg',
    defaultAppId: 'audioplayer',
    compatibleAppIds: ['audioplayer'],
    icon: 'music',
    label: 'OGG Audio'
  },
  m4a: {
    extension: 'm4a',
    defaultAppId: 'audioplayer',
    compatibleAppIds: ['audioplayer'],
    icon: 'music',
    label: 'M4A Audio'
  },
  aac: {
    extension: 'aac',
    defaultAppId: 'audioplayer',
    compatibleAppIds: ['audioplayer'],
    icon: 'music',
    label: 'AAC Audio'
  },
  flac: {
    extension: 'flac',
    defaultAppId: 'audioplayer',
    compatibleAppIds: ['audioplayer'],
    icon: 'music',
    label: 'FLAC Audio'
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
  mov: {
    extension: 'mov',
    defaultAppId: 'videoplayer',
    compatibleAppIds: ['videoplayer'],
    icon: 'video',
    label: 'QuickTime Video'
  },
  mkv: {
    extension: 'mkv',
    defaultAppId: 'videoplayer',
    compatibleAppIds: ['videoplayer'],
    icon: 'video',
    label: 'Matroska Video'
  },
  mdoc: {
    extension: 'mdoc',
    defaultAppId: 'docs',
    compatibleAppIds: ['docs', 'notes', 'textviewer'],
    icon: 'file-text',
    label: 'Docs Document'
  },
  msheet: {
    extension: 'msheet',
    defaultAppId: 'spreadsheets',
    compatibleAppIds: ['spreadsheets', 'textviewer'],
    icon: 'table',
    label: 'Spreadsheet'
  },
  mslide: {
    extension: 'mslide',
    defaultAppId: 'slides',
    compatibleAppIds: ['slides', 'textviewer'],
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

const KNOWN_BINARY_EXTS = new Set([
  'bin', 'exe', 'dmg', 'iso', 'tar', 'gz', '7z', 'rar', 'docx', 'xlsx', 'pptx',
  'wasm', 'dll', 'so', 'dylib', 'class', 'pyc', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'db', 'sqlite'
]);

const KNOWN_TEXT_EXTS = new Set([
  'txt', 'md', 'markdown', 'json', 'csv', 'tsv', 'html', 'htm', 'css', 'scss', 'less',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'py', 'rb', 'go', 'rs', 'java', 'c', 'cpp', 'h',
  'sh', 'bash', 'zsh', 'sql', 'xml', 'yaml', 'yml', 'toml', 'ini', 'env', 'conf', 'log', 'msh'
]);

export function getFileAssociation(filename: string): FileAssociation {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (FILE_ASSOCIATIONS[ext]) {
    return FILE_ASSOCIATIONS[ext];
  }
  if (KNOWN_BINARY_EXTS.has(ext)) {
    return {
      extension: ext,
      defaultAppId: 'unknownviewer',
      compatibleAppIds: ['unknownviewer', 'textviewer'],
      icon: 'file-question',
      label: `${ext.toUpperCase()} Binary File`
    };
  }
  if (KNOWN_TEXT_EXTS.has(ext)) {
    return {
      extension: ext,
      defaultAppId: 'textviewer',
      compatibleAppIds: ['textviewer', 'codeeditor', 'notes'],
      icon: 'file-text',
      label: `${ext.toUpperCase()} Text File`
    };
  }
  return {
    extension: ext,
    defaultAppId: 'unknownviewer',
    compatibleAppIds: ['unknownviewer', 'textviewer', 'notes'],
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
  const content = await filesystem.ensureFileContent(path);
  let appId = customAppId || assoc.defaultAppId;

  // If no explicit association matched, auto-detect readable plain text vs binary payload
  if (!customAppId && appId === 'unknownviewer' && typeof content === 'string') {
    const trimmed = content.trim();
    const looksBinaryDataUri = /^data:(?!text\/|image\/svg\+xml)/i.test(trimmed);
    const hasNullBytes = /\u0000/.test(content);
    if (!looksBinaryDataUri && !hasNullBytes) {
      appId = 'textviewer';
    }
  }

  const ext = node.name.split('.').pop()?.toLowerCase() || '';

  // Set file payload for the target app
  (window as any)._activeOpenFile = {
    path,
    name: node.name,
    content,
    mime: node.mime || 'text/plain',
    size: node.size,
    ext
  };

  if (appId === 'mashscript' && node.name.toLowerCase().endsWith('.msh')) {
    const rt = (window as any).MashScriptRuntime;
    if (rt?.launch) {
      rt.launch(content || '', { filePath: path, fileName: node.name });
      return;
    }
  }

  if (appId === 'codeeditor') {
    (window as any).MashCodePending = { path, test: false };
    (window as any).MashCore?.apps?.open('codeeditor');
    setTimeout(() => {
      (window as any).MashCodeCtrl?.loadFile(path, node.name);
    }, 60);
    return;
  }

  (window as any).MashCore?.apps?.open(appId, { reload: true });
}
