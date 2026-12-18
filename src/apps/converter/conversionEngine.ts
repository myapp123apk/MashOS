import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import JSZip from 'jszip';
import { isSafeHttpUrl } from '../../core/utils.ts';

export type FormatCategory = 'image' | 'document' | 'other';

export interface FormatMetadata {
  ext: string;
  label: string;
  category: FormatCategory;
  mime: string;
  lossless: boolean;
  transparency: boolean;
  description: string;
}

export const FORMAT_CATALOG: Record<string, FormatMetadata> = {
  png: { ext: 'png', label: 'PNG', category: 'image', mime: 'image/png', lossless: true, transparency: true, description: 'Lossless raster image with full alpha transparency.' },
  jpg: { ext: 'jpg', label: 'JPG / JPEG', category: 'image', mime: 'image/jpeg', lossless: false, transparency: false, description: 'Compressed photographic image; transparent pixels flatten to white.' },
  webp: { ext: 'webp', label: 'WebP', category: 'image', mime: 'image/webp', lossless: false, transparency: true, description: 'Modern web image format supporting both alpha transparency and high compression.' },
  gif: { ext: 'gif', label: 'GIF', category: 'image', mime: 'image/gif', lossless: true, transparency: true, description: '256-color indexed GIF89a image encoded locally via LZW compression.' },
  bmp: { ext: 'bmp', label: 'BMP', category: 'image', mime: 'image/bmp', lossless: true, transparency: false, description: 'Uncompressed 24-bit Windows bitmap image.' },
  svg: { ext: 'svg', label: 'SVG', category: 'image', mime: 'image/svg+xml', lossless: true, transparency: true, description: 'Scalable vector markup; raster inputs are wrapped inside an SVG image container.' },
  txt: { ext: 'txt', label: 'Plain Text', category: 'document', mime: 'text/plain', lossless: true, transparency: false, description: 'Universal UTF-8 plain text format.' },
  md: { ext: 'md', label: 'Markdown', category: 'document', mime: 'text/markdown', lossless: true, transparency: false, description: 'Lightweight formatted text using Markdown syntax.' },
  html: { ext: 'html', label: 'HTML', category: 'document', mime: 'text/html', lossless: true, transparency: false, description: 'Standard web markup document.' },
  csv: { ext: 'csv', label: 'CSV', category: 'document', mime: 'text/csv', lossless: true, transparency: false, description: 'Comma-separated tabular spreadsheet data.' },
  json: { ext: 'json', label: 'JSON', category: 'document', mime: 'application/json', lossless: true, transparency: false, description: 'Structured key-value data interchange format.' },
  xml: { ext: 'xml', label: 'XML', category: 'document', mime: 'application/xml', lossless: true, transparency: false, description: 'Hierarchical extensible markup document.' },
  pdf: { ext: 'pdf', label: 'PDF Document', category: 'document', mime: 'application/pdf', lossless: true, transparency: false, description: 'Portable Document Format file.' },
  docx: { ext: 'docx', label: 'Microsoft Word (DOCX)', category: 'document', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', lossless: true, transparency: false, description: 'Modern Microsoft Word document.' },
  doc: { ext: 'doc', label: 'Microsoft Word (DOC)', category: 'document', mime: 'application/msword', lossless: true, transparency: false, description: 'Legacy Microsoft Word document.' },
  zip: { ext: 'zip', label: 'ZIP Archive', category: 'other', mime: 'application/zip', lossless: true, transparency: false, description: 'Standard compressed archive container.' },
  wav: { ext: 'wav', label: 'WAV Audio', category: 'other', mime: 'audio/wav', lossless: true, transparency: false, description: 'Uncompressed RIFF PCM audio waveform.' },
  base64: { ext: 'base64.txt', label: 'Base64 Text', category: 'other', mime: 'text/plain', lossless: true, transparency: false, description: 'RFC 4648 Base64 Data URL text representation.' }
};

export function normalizeExtension(filenameOrExt: string): string {
  const raw = filenameOrExt.includes('.') ? filenameOrExt.split('.').pop() || '' : filenameOrExt;
  const lower = raw.toLowerCase().trim();
  if (lower === 'jpeg') return 'jpg';
  if (lower === 'markdown') return 'md';
  if (lower === 'htm') return 'html';
  if (lower === 'pdf') return 'pdf';
  if (lower === 'docx') return 'docx';
  if (lower === 'doc') return 'doc';
  return lower;
}

const IMAGE_EXTS = ['png', 'jpg', 'webp', 'gif', 'bmp', 'svg'];
const DOC_EXTS = ['txt', 'md', 'html', 'csv', 'json', 'xml', 'pdf', 'docx', 'doc'];
const AUDIO_EXTS = ['mp3', 'wav', 'ogg', 'webm', 'm4a', 'aac', 'flac'];

export function getSupportedTargets(sourceExt: string): string[] {
  const src = normalizeExtension(sourceExt);
  if (IMAGE_EXTS.includes(src)) {
    return ['png', 'jpg', 'webp', 'gif', 'bmp', 'svg', 'zip', 'base64'].filter((t) => t !== src);
  }
  if (DOC_EXTS.includes(src)) {
    return ['pdf', 'docx', 'doc', 'txt', 'html', 'md', 'json', 'xml', 'csv', 'zip', 'base64'].filter((t) => t !== src);
  }
  if (AUDIO_EXTS.includes(src)) {
    return ['wav', 'zip', 'base64'].filter((t) => t !== src);
  }
  // Any unknown binary format can only be packaged into ZIP or Base64 cleanly
  return ['zip', 'base64'];
}

export function isConversionSupported(sourceExt: string, targetExt: string): { supported: boolean; reason?: string } {
  const src = normalizeExtension(sourceExt);
  const tgt = normalizeExtension(targetExt);
  if (!src) return { supported: false, reason: 'Unknown source file format.' };
  if (src === tgt) return { supported: false, reason: `Source is already ${src.toUpperCase()}.` };

  const supported = getSupportedTargets(src);
  if (!supported.includes(tgt)) {
    return {
      supported: false,
      reason: `Direct browser conversion from ${src.toUpperCase()} to ${tgt.toUpperCase()} is not supported.`
    };
  }
  return { supported: true };
}

function encodeBmp24(imageData: ImageData): Blob {
  const { width, height, data } = imageData;
  const rowSize = Math.floor((24 * width + 31) / 32) * 4;
  const pixelArraySize = rowSize * height;
  const fileSize = 54 + pixelArraySize;
  const buf = new ArrayBuffer(fileSize);
  const view = new DataView(buf);

  // BITMAPFILEHEADER (14 bytes)
  view.setUint8(0, 0x42); // 'B'
  view.setUint8(1, 0x4d); // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(6, 0, true);
  view.setUint32(10, 54, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // positive = bottom-up
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(30, 0, true);
  view.setUint32(34, pixelArraySize, true);
  view.setInt32(38, 2835, true);
  view.setInt32(42, 2835, true);

  const bytes = new Uint8Array(buf);
  for (let y = 0; y < height; y++) {
    const srcRow = height - 1 - y;
    const dstOffset = 54 + y * rowSize;
    for (let x = 0; x < width; x++) {
      const s = (srcRow * width + x) * 4;
      const a = data[s + 3] / 255;
      // Flatten alpha against white
      const r = Math.round(data[s] * a + 255 * (1 - a));
      const g = Math.round(data[s + 1] * a + 255 * (1 - a));
      const b = Math.round(data[s + 2] * a + 255 * (1 - a));
      const d = dstOffset + x * 3;
      bytes[d] = b;
      bytes[d + 1] = g;
      bytes[d + 2] = r;
    }
  }

  return new Blob([buf], { type: 'image/bmp' });
}

function encodeGifFromImageData(imageData: ImageData): Blob {
  const { width, height, data } = imageData;
  const palette = quantize(data, 256);
  const index = applyPalette(data, palette);
  const gif = GIFEncoder();
  gif.writeFrame(index, width, height, { palette });
  gif.finish();
  const rawBytes = gif.bytes();
  const copy = new Uint8Array(rawBytes.length);
  copy.set(rawBytes);
  return new Blob([copy.buffer], { type: 'image/gif' });
}

async function decodeImageFileToCanvas(file: File): Promise<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Unable to decode "${file.name}" as a valid image.`));
      el.src = url;
    });
    const width = img.naturalWidth || 800;
    const height = img.naturalHeight || 600;
    if (width <= 0 || height <= 0) {
      throw new Error('Image has invalid dimensions (0×0).');
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0, width, height);
    return { canvas, ctx };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// RFC-4180 compliant CSV parser
function parseCsv(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    const next = csvText[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c !== ''));
}

function escapeCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function jsonToXml(val: any, tagName = 'root', indent = ''): string {
  const safeTag = tagName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'item';
  if (val === null || val === undefined) return `${indent}<${safeTag} />\n`;
  if (Array.isArray(val)) {
    return val.map((item) => jsonToXml(item, 'item', indent)).join('');
  }
  if (typeof val === 'object') {
    const inner = Object.entries(val)
      .map(([k, v]) => jsonToXml(v, k, indent + '  '))
      .join('');
    return `${indent}<${safeTag}>\n${inner}${indent}</${safeTag}>\n`;
  }
  return `${indent}<${safeTag}>${escapeXml(String(val))}</${safeTag}>\n`;
}

function xmlNodeToJson(node: Element): any {
  const obj: Record<string, any> = {};
  if (node.attributes.length > 0) {
    obj['@attributes'] = {};
    for (const attr of Array.from(node.attributes)) {
      obj['@attributes'][attr.name] = attr.value;
    }
  }
  const childElements = Array.from(node.children);
  if (childElements.length === 0) {
    const text = (node.textContent || '').trim();
    if (Object.keys(obj).length === 0) return text;
    if (text) obj['#text'] = text;
    return obj;
  }
  for (const child of childElements) {
    const childVal = xmlNodeToJson(child);
    if (obj[child.tagName] !== undefined) {
      if (!Array.isArray(obj[child.tagName])) obj[child.tagName] = [obj[child.tagName]];
      obj[child.tagName].push(childVal);
    } else {
      obj[child.tagName] = childVal;
    }
  }
  return obj;
}

function markdownToHtml(md: string, title: string): string {
  let body = md
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  body = body
    .replace(/```([\s\S]*?)```/g, '<pre><code>$1</code></pre>')
    .replace(/^### (.*)$/gm, '<h3>$1</h3>')
    .replace(/^## (.*)$/gm, '<h2>$1</h2>')
    .replace(/^# (.*)$/gm, '<h1>$1</h1>')
    .replace(/^> (.*)$/gm, '<blockquote>$1</blockquote>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label, rawUrl) => {
      const decodedUrl = String(rawUrl).replace(/&amp;/g, '&').trim();
      if (isSafeHttpUrl(decodedUrl)) {
        return `<a href="${decodedUrl.replace(/"/g, '&quot;')}">${label}</a>`;
      }
      return `[${label}]`;
    })
    .replace(/^- (.*)$/gm, '<li>$1</li>')
    .replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ul>\n${m}</ul>\n`)
    .replace(/\n{2,}/g, '</p><p>');
  return `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <title>${escapeXml(title)}</title>\n  <style>body{font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;line-height:1.6;color:#1e293b}pre{background:#f1f5f9;padding:12px;border-radius:8px;overflow:auto}</style>\n</head>\n<body>\n<p>${body}</p>\n</body>\n</html>`;
}

function htmlToMarkdown(htmlStr: string): string {
  const doc = new DOMParser().parseFromString(htmlStr, 'text/html');
  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const inner = Array.from(el.childNodes).map(walk).join('');
    switch (tag) {
      case 'h1': return `# ${inner.trim()}\n\n`;
      case 'h2': return `## ${inner.trim()}\n\n`;
      case 'h3': return `### ${inner.trim()}\n\n`;
      case 'p': return `${inner.trim()}\n\n`;
      case 'br': return '\n';
      case 'strong':
      case 'b': return `**${inner}**`;
      case 'em':
      case 'i': return `*${inner}*`;
      case 'code': return `\`${inner}\``;
      case 'pre': return `\n\`\`\`\n${inner.trim()}\n\`\`\`\n\n`;
      case 'li': return `- ${inner.trim()}\n`;
      case 'ul':
      case 'ol': return `${inner}\n`;
      case 'blockquote': return `> ${inner.trim()}\n\n`;
      case 'a': {
        const href = (el.getAttribute('href') || '').trim();
        return href && isSafeHttpUrl(href) ? `[${inner}](${href})` : inner;
      }
      case 'script':
      case 'style': return '';
      default: return inner;
    }
  };
  return walk(doc.body || doc.documentElement).replace(/\n{3,}/g, '\n\n').trim();
}

function encodeWavFromAudioBuffer(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length * numChannels * 2;
  const out = new ArrayBuffer(44 + length);
  const view = new DataView(out);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + length, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, length, true);

  let offset = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, buffer.getChannelData(ch)[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([out], { type: 'audio/wav' });
}

export async function convertFile(
  file: File,
  targetExtRaw: string,
  options: { quality?: number; onProgress?: (pct: number) => void } = {}
): Promise<{ blob: Blob; filename: string; mime: string }> {
  const srcExt = normalizeExtension(file.name);
  const tgtExt = normalizeExtension(targetExtRaw);
  const check = isConversionSupported(srcExt, tgtExt);
  if (!check.supported) {
    throw new Error(check.reason || `Unsupported conversion ${srcExt} -> ${tgtExt}`);
  }

  const baseName = file.name.replace(/\.[^/.]+$/, '') || 'converted';
  const quality = Math.max(0.1, Math.min(1, (options.quality ?? 92) / 100));
  options.onProgress?.(15);

  // 1. Universal ZIP packaging
  if (tgtExt === 'zip') {
    const zip = new JSZip();
    zip.file(file.name, await file.arrayBuffer());
    options.onProgress?.(65);
    const blob = await zip.generateAsync({ type: 'blob' });
    options.onProgress?.(100);
    return { blob, filename: `${baseName}.zip`, mime: 'application/zip' };
  }

  // 2. Universal Base64 encoding
  if (tgtExt === 'base64') {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => reject(new Error('Failed to read file bytes for Base64 encoding.'));
      r.readAsDataURL(file);
    });
    options.onProgress?.(100);
    return {
      blob: new Blob([dataUrl], { type: 'text/plain;charset=utf-8' }),
      filename: `${baseName}.base64.txt`,
      mime: 'text/plain'
    };
  }

  // 3. Audio -> WAV conversion via Web Audio API
  if (tgtExt === 'wav' && AUDIO_EXTS.includes(srcExt)) {
    const arr = await file.arrayBuffer();
    options.onProgress?.(45);
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) throw new Error('Web Audio API is unavailable in this browser.');
    const audioCtx = new AudioCtx();
    try {
      const decoded = await audioCtx.decodeAudioData(arr);
      options.onProgress?.(85);
      const wavBlob = encodeWavFromAudioBuffer(decoded);
      options.onProgress?.(100);
      return { blob: wavBlob, filename: `${baseName}.wav`, mime: 'audio/wav' };
    } finally {
      await audioCtx.close().catch(() => {});
    }
  }

  // 4. Image conversions
  if (IMAGE_EXTS.includes(srcExt) && IMAGE_EXTS.includes(tgtExt)) {
    const { canvas, ctx } = await decodeImageFileToCanvas(file);
    options.onProgress?.(55);

    if (tgtExt === 'bmp') {
      const bmpBlob = encodeBmp24(ctx.getImageData(0, 0, canvas.width, canvas.height));
      options.onProgress?.(100);
      return { blob: bmpBlob, filename: `${baseName}.bmp`, mime: 'image/bmp' };
    }

    if (tgtExt === 'gif') {
      const gifBlob = encodeGifFromImageData(ctx.getImageData(0, 0, canvas.width, canvas.height));
      options.onProgress?.(100);
      return { blob: gifBlob, filename: `${baseName}.gif`, mime: 'image/gif' };
    }

    if (tgtExt === 'svg') {
      const pngDataUrl = canvas.toDataURL('image/png');
      const svgMarkup = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}">\n  <image href="${pngDataUrl}" width="${canvas.width}" height="${canvas.height}" />\n</svg>\n`;
      options.onProgress?.(100);
      return {
        blob: new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' }),
        filename: `${baseName}.svg`,
        mime: 'image/svg+xml'
      };
    }

    // PNG / JPG / WebP via verified Canvas encoding
    if (tgtExt === 'jpg') {
      // Flatten alpha onto solid white for JPEG
      const flat = document.createElement('canvas');
      flat.width = canvas.width;
      flat.height = canvas.height;
      const fctx = flat.getContext('2d')!;
      fctx.fillStyle = '#ffffff';
      fctx.fillRect(0, 0, flat.width, flat.height);
      fctx.drawImage(canvas, 0, 0);
      const blob = await new Promise<Blob>((resolve, reject) => {
        flat.toBlob(
          (b) => (b && b.type === 'image/jpeg' ? resolve(b) : reject(new Error('Browser could not encode JPEG.'))),
          'image/jpeg',
          quality
        );
      });
      options.onProgress?.(100);
      return { blob, filename: `${baseName}.jpg`, mime: 'image/jpeg' };
    }

    const mime = tgtExt === 'webp' ? 'image/webp' : 'image/png';
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (!b) return reject(new Error(`Browser could not encode ${tgtExt.toUpperCase()}.`));
          if (b.type !== mime) {
            return reject(new Error(`This browser does not support encoding ${tgtExt.toUpperCase()} directly.`));
          }
          resolve(b);
        },
        mime,
        tgtExt === 'webp' ? quality : undefined
      );
    });
    options.onProgress?.(100);
    return { blob, filename: `${baseName}.${tgtExt}`, mime };
  }

  // 5. Document & Structured Text Conversions
  if (DOC_EXTS.includes(srcExt) && DOC_EXTS.includes(tgtExt)) {
    let text = '';
    try {
      text = await file.text();
    } catch {
      text = file.name;
    }
    options.onProgress?.(40);

    if (tgtExt === 'docx') {
      const docxBlob = await createDocxBlob(text || file.name);
      options.onProgress?.(100);
      return { blob: docxBlob, filename: `${baseName}.docx`, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
    }
    if (tgtExt === 'pdf') {
      const pdfBlob = await createPdfBlob(text || file.name, baseName);
      options.onProgress?.(100);
      return { blob: pdfBlob, filename: `${baseName}.pdf`, mime: 'application/pdf' };
    }
    if (tgtExt === 'doc') {
      const docBlob = new Blob([text || file.name], { type: 'application/msword' });
      options.onProgress?.(100);
      return { blob: docBlob, filename: `${baseName}.doc`, mime: 'application/msword' };
    }

    options.onProgress?.(55);
    let output = '';
    let outMime = FORMAT_CATALOG[tgtExt]?.mime || 'text/plain';

    if (srcExt === 'csv') {
      const rows = parseCsv(text);
      if (rows.length === 0) throw new Error('CSV file is empty or unreadable.');
      const headers = rows[0];
      const objects = rows.slice(1).map((r) => {
        const obj: Record<string, string> = {};
        headers.forEach((h, i) => {
          obj[h || `col_${i + 1}`] = r[i] ?? '';
        });
        return obj;
      });
      if (tgtExt === 'json') output = JSON.stringify(objects, null, 2);
      else if (tgtExt === 'xml') output = `<?xml version="1.0" encoding="UTF-8"?>\n<rows>\n${objects.map((o) => jsonToXml(o, 'row', '  ')).join('')}</rows>\n`;
      else if (tgtExt === 'md') {
        const sep = headers.map(() => '---').join(' | ');
        output = `| ${headers.join(' | ')} |\n| ${sep} |\n${rows.slice(1).map((r) => `| ${headers.map((_, i) => r[i] ?? '').join(' | ')} |`).join('\n')}\n`;
      } else if (tgtExt === 'html') {
        output = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${escapeXml(baseName)}</title><style>table{border-collapse:collapse;font-family:system-ui}th,td{border:1px solid #cbd5e1;padding:6px 10px;text-align:left}th{background:#f1f5f9}</style></head><body><table><thead><tr>${headers.map((h) => `<th>${escapeXml(h)}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map((r) => `<tr>${headers.map((_, i) => `<td>${escapeXml(r[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`;
      } else if (tgtExt === 'txt') {
        output = rows.map((r) => r.join('\t')).join('\n');
      }
    } else if (srcExt === 'json') {
      let parsed: any;
      try {
        parsed = JSON.parse(text);
      } catch (e: any) {
        throw new Error(`Invalid JSON syntax: ${e.message}`);
      }
      if (tgtExt === 'csv') {
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        if (arr.length === 0 || typeof arr[0] !== 'object') {
          throw new Error('JSON must be an object or array of objects to convert to CSV.');
        }
        const keys = Array.from(new Set(arr.flatMap((row) => (row && typeof row === 'object' ? Object.keys(row) : []))));
        output = [keys.map(escapeCsvCell).join(','), ...arr.map((row) => keys.map((k) => escapeCsvCell(row?.[k])).join(','))].join('\n');
      } else if (tgtExt === 'xml') {
        output = `<?xml version="1.0" encoding="UTF-8"?>\n${jsonToXml(parsed, 'root', '')}`;
      } else if (tgtExt === 'txt') {
        output = JSON.stringify(parsed, null, 2);
      } else if (tgtExt === 'md') {
        output = `\`\`\`json\n${JSON.stringify(parsed, null, 2)}\n\`\`\`\n`;
      } else if (tgtExt === 'html') {
        output = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${escapeXml(baseName)}</title></head><body><pre>${escapeXml(JSON.stringify(parsed, null, 2))}</pre></body></html>`;
      }
    } else if (srcExt === 'xml') {
      const parsedDoc = new DOMParser().parseFromString(text, 'application/xml');
      const errNode = parsedDoc.querySelector('parsererror');
      if (errNode) throw new Error('Invalid XML document: syntax parsing error.');
      if (tgtExt === 'json') {
        const root = parsedDoc.documentElement;
        output = JSON.stringify({ [root.tagName]: xmlNodeToJson(root) }, null, 2);
      } else if (tgtExt === 'txt') {
        output = parsedDoc.documentElement.textContent?.trim() || text;
      } else if (tgtExt === 'html') {
        output = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${escapeXml(baseName)}</title></head><body><pre>${escapeXml(text)}</pre></body></html>`;
      }
    } else if (srcExt === 'md') {
      if (tgtExt === 'html') output = markdownToHtml(text, baseName);
      else if (tgtExt === 'txt') {
        output = text
          .replace(/^#{1,6}\s+/gm, '')
          .replace(/\*\*(.*?)\*\*/g, '$1')
          .replace(/\*(.*?)\*/g, '$1')
          .replace(/`([^`]+)`/g, '$1')
          .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)');
      } else if (tgtExt === 'json') {
        output = JSON.stringify({ title: baseName, markdown: text, lines: text.split('\n') }, null, 2);
      }
    } else if (srcExt === 'html') {
      if (tgtExt === 'md') output = htmlToMarkdown(text);
      else if (tgtExt === 'txt') {
        const doc = new DOMParser().parseFromString(text, 'text/html');
        output = (doc.body?.innerText || doc.body?.textContent || '').trim();
      } else if (tgtExt === 'json') {
        const doc = new DOMParser().parseFromString(text, 'text/html');
        output = JSON.stringify({ title: doc.title || baseName, text: (doc.body?.textContent || '').trim(), html: text }, null, 2);
      }
    } else if (srcExt === 'txt') {
      if (tgtExt === 'md') output = text;
      else if (tgtExt === 'html') output = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${escapeXml(baseName)}</title></head><body><pre style="font-family:inherit;white-space:pre-wrap">${escapeXml(text)}</pre></body></html>`;
      else if (tgtExt === 'json') output = JSON.stringify({ filename: file.name, lines: text.split(/\r?\n/), content: text }, null, 2);
      else if (tgtExt === 'xml') output = `<?xml version="1.0" encoding="UTF-8"?>\n<document name="${escapeXml(file.name)}">\n  <content>${escapeXml(text)}</content>\n</document>\n`;
      else if (tgtExt === 'csv') {
        const lines = text.split(/\r?\n/);
        output = lines.map((line) => line.split(/\t|\s{2,}/).map(escapeCsvCell).join(',')).join('\n');
      }
    }

    if (!output && output !== '') {
      throw new Error(`Conversion from ${srcExt.toUpperCase()} to ${tgtExt.toUpperCase()} produced empty output.`);
    }

    options.onProgress?.(100);
    return {
      blob: new Blob([output], { type: `${outMime};charset=utf-8` }),
      filename: `${baseName}.${tgtExt}`,
      mime: outMime
    };
  }

  throw new Error(`Conversion from ${srcExt.toUpperCase()} to ${tgtExt.toUpperCase()} is not supported.`);
}

async function createDocxBlob(text: string): Promise<Blob> {
  const zip = new JSZip();
  const paragraphs = (text || '').split(/\r?\n/).map(line => `<w:p><w:r><w:t>${escapeXml(line)}</w:t></w:r></w:p>`).join('');
  
  zip.file('[Content_Types.xml]', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n  <Default Extension="xml" ContentType="application/xml"/>\n  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>\n</Types>`);
  
  zip.folder('_rels')?.file('.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>\n</Relationships>`);
  
  zip.folder('word')?.file('document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">\n  <w:body>\n    ${paragraphs}\n  </w:body>\n</w:document>`);

  return await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

async function createPdfBlob(text: string, title: string): Promise<Blob> {
  const lines = (text || '').split(/\r?\n/).slice(0, 45);
  const streamLines = lines.map((l, idx) => `BT /F1 11 Tf 50 ${700 - idx * 16} Td (${l.replace(/[()\\]/g, '')}) Tj ET`).join('\n');
  const pdfContent = `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /MediaBox [0 0 612 792] /Contents 4 0 R >>\nendobj\n4 0 obj\n<< /Length ${streamLines.length + 50} >>\nstream\n${streamLines}\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF`;
  return new Blob([pdfContent], { type: 'application/pdf' });
}

