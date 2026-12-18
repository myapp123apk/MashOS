import { jsPDF } from 'jspdf';
import { BoardDocument, BoardObject, BoardPage, resolveConnectorEndpoints } from './types.ts';
import { isSafeImageUrl } from '../../core/utils.ts';

function escXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function getPageBounds(objects: BoardObject[]): { minX: number; minY: number; maxX: number; maxY: number } {
  const visible = objects.filter((o) => !o.hidden);
  if (visible.length === 0) {
    return { minX: 0, minY: 0, maxX: 960, maxY: 600 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const obj of visible) {
    if (obj.type === 'line' || obj.type === 'arrow' || obj.type === 'curved-arrow') {
      const { x1, y1, x2, y2, cx, cy } = resolveConnectorEndpoints(obj, objects);
      minX = Math.min(minX, x1, x2, obj.type === 'curved-arrow' ? cx : x1);
      minY = Math.min(minY, y1, y2, obj.type === 'curved-arrow' ? cy : y1);
      maxX = Math.max(maxX, x1, x2, obj.type === 'curved-arrow' ? cx : x2);
      maxY = Math.max(maxY, y1, y2, obj.type === 'curved-arrow' ? cy : y2);
    } else if ((obj.type === 'pen' || obj.type === 'highlighter') && obj.points && obj.points.length > 0) {
      for (const p of obj.points) {
        minX = Math.min(minX, obj.x + p.x);
        minY = Math.min(minY, obj.y + p.y);
        maxX = Math.max(maxX, obj.x + p.x);
        maxY = Math.max(maxY, obj.y + p.y);
      }
    } else {
      minX = Math.min(minX, obj.x);
      minY = Math.min(minY, obj.y);
      maxX = Math.max(maxX, obj.x + Math.max(20, obj.width));
      maxY = Math.max(maxY, obj.y + Math.max(20, obj.height));
    }
  }

  const pad = 48;
  return {
    minX: Math.floor(minX - pad),
    minY: Math.floor(minY - pad),
    maxX: Math.ceil(maxX + pad),
    maxY: Math.ceil(maxY + pad)
  };
}

function polygonPointsStr(obj: BoardObject, sides = 6): string {
  const cx = obj.x + obj.width / 2;
  const cy = obj.y + obj.height / 2;
  const rx = obj.width / 2;
  const ry = obj.height / 2;
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const angle = (Math.PI * 2 * i) / sides - Math.PI / 2;
    pts.push(`${(cx + rx * Math.cos(angle)).toFixed(1)},${(cy + ry * Math.sin(angle)).toFixed(1)}`);
  }
  return pts.join(' ');
}

function renderTextSvg(
  x: number,
  y: number,
  w: number,
  h: number,
  text: string | undefined,
  obj: BoardObject
): string {
  if (!text) return '';
  const fontSize = obj.fontSize || 14;
  const lines = text.split('\n');
  const align = obj.textAlign || 'center';
  const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
  const tx = align === 'left' ? x + 12 : align === 'right' ? x + w - 12 : x + w / 2;
  const lineH = fontSize * 1.35;
  const startY = y + h / 2 - ((lines.length - 1) * lineH) / 2 + fontSize * 0.35;
  const color = obj.textColor || '#0f172a';
  const weight = obj.fontWeight || 'normal';
  const style = obj.fontStyle || 'normal';
  const deco = obj.textDecoration === 'underline' ? 'underline' : 'none';
  const fam = escXml(obj.fontFamily || 'Inter, system-ui, sans-serif');

  return lines
    .map(
      (line, idx) =>
        `<text x="${tx}" y="${(startY + idx * lineH).toFixed(1)}" text-anchor="${anchor}" fill="${escXml(color)}" font-family="${fam}" font-size="${fontSize}" font-weight="${weight}" font-style="${style}" text-decoration="${deco}">${escXml(line)}</text>`
    )
    .join('');
}

export function buildBoardSVG(page: BoardPage, background = '#ffffff'): string {
  const objects = page.objects.filter((o) => !o.hidden);
  const b = getPageBounds(objects);
  const w = Math.max(400, b.maxX - b.minX);
  const h = Math.max(300, b.maxY - b.minY);

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${b.minX} ${b.minY} ${w} ${h}">`
  );
  parts.push(`<rect x="${b.minX}" y="${b.minY}" width="${w}" height="${h}" fill="${escXml(background)}" />`);

  // Arrowhead markers
  const strokeColors = new Set<string>(['#334155', '#475569']);
  objects.forEach((o) => {
    if (o.stroke) strokeColors.add(o.stroke);
  });
  parts.push('<defs>');
  strokeColors.forEach((color) => {
    const cid = color.replace(/[^a-zA-Z0-9]/g, '');
    parts.push(
      `<marker id="arrow-${cid}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="${escXml(color)}"/></marker>`
    );
    parts.push(
      `<marker id="dot-${cid}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5"><circle cx="5" cy="5" r="3.5" fill="${escXml(color)}"/></marker>`
    );
  });
  parts.push('</defs>');

  for (const obj of objects) {
    const op = obj.opacity ?? 1;
    const fill = obj.fill || 'transparent';
    const stroke = obj.stroke || '#334155';
    const sw = obj.strokeWidth ?? 2;

    if (obj.type === 'pen' || obj.type === 'highlighter') {
      const pts = (obj.points || []).map((p) => `${(obj.x + p.x).toFixed(1)},${(obj.y + p.y).toFixed(1)}`).join(' ');
      if (pts) {
        const effOp = obj.type === 'highlighter' ? Math.min(0.45, op * 0.45) : op;
        parts.push(
          `<polyline points="${pts}" fill="none" stroke="${escXml(stroke)}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" opacity="${effOp}" />`
        );
      }
      continue;
    }

    if (obj.type === 'line' || obj.type === 'arrow' || obj.type === 'curved-arrow') {
      const { x1, y1, x2, y2, cx, cy } = resolveConnectorEndpoints(obj, page.objects);
      const cid = stroke.replace(/[^a-zA-Z0-9]/g, '');
      const mStart = obj.startArrow === 'arrow' ? `url(#arrow-${cid})` : obj.startArrow === 'dot' ? `url(#dot-${cid})` : 'none';
      const mEnd = obj.endArrow === 'arrow' ? `url(#arrow-${cid})` : obj.endArrow === 'dot' ? `url(#dot-${cid})` : 'none';
      if (obj.type === 'curved-arrow') {
        parts.push(
          `<path d="M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}" fill="none" stroke="${escXml(stroke)}" stroke-width="${sw}" opacity="${op}" marker-start="${mStart}" marker-end="${mEnd}" />`
        );
      } else {
        parts.push(
          `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${escXml(stroke)}" stroke-width="${sw}" opacity="${op}" marker-start="${mStart}" marker-end="${mEnd}" />`
        );
      }
      continue;
    }

    if (obj.type === 'image' && obj.imageData && isSafeImageUrl(obj.imageData)) {
      parts.push(
        `<image href="${escXml(obj.imageData)}" x="${obj.x}" y="${obj.y}" width="${obj.width}" height="${obj.height}" opacity="${op}" preserveAspectRatio="xMidYMid meet" />`
      );
      continue;
    }

    if (obj.type === 'frame') {
      parts.push(`<g opacity="${op}">`);
      parts.push(
        `<rect x="${obj.x}" y="${obj.y}" width="${obj.width}" height="${obj.height}" rx="${obj.cornerRadius || 12}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${sw}" />`
      );
      parts.push(
        `<text x="${obj.x + 12}" y="${obj.y + 22}" fill="${escXml(obj.textColor || '#334155')}" font-family="Inter, sans-serif" font-size="13" font-weight="bold">${escXml(obj.frameTitle || 'Frame')}</text>`
      );
      parts.push('</g>');
      continue;
    }

    if (obj.type === 'circle') {
      parts.push(`<g opacity="${op}">`);
      parts.push(
        `<ellipse cx="${obj.x + obj.width / 2}" cy="${obj.y + obj.height / 2}" rx="${obj.width / 2}" ry="${obj.height / 2}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${sw}" />`
      );
      parts.push(renderTextSvg(obj.x, obj.y, obj.width, obj.height, obj.text, obj));
      parts.push('</g>');
      continue;
    }

    if (obj.type === 'triangle') {
      const p = `${obj.x + obj.width / 2},${obj.y} ${obj.x + obj.width},${obj.y + obj.height} ${obj.x},${obj.y + obj.height}`;
      parts.push(`<g opacity="${op}">`);
      parts.push(`<polygon points="${p}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${sw}" />`);
      parts.push(renderTextSvg(obj.x, obj.y + obj.height * 0.15, obj.width, obj.height * 0.85, obj.text, obj));
      parts.push('</g>');
      continue;
    }

    if (obj.type === 'diamond' || (obj.type === 'flowchart' && obj.flowchartVariant === 'decision')) {
      const mx = obj.x + obj.width / 2;
      const my = obj.y + obj.height / 2;
      const p = `${mx},${obj.y} ${obj.x + obj.width},${my} ${mx},${obj.y + obj.height} ${obj.x},${my}`;
      parts.push(`<g opacity="${op}">`);
      parts.push(`<polygon points="${p}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${sw}" />`);
      parts.push(renderTextSvg(obj.x, obj.y, obj.width, obj.height, obj.text, obj));
      parts.push('</g>');
      continue;
    }

    if (obj.type === 'polygon') {
      parts.push(`<g opacity="${op}">`);
      parts.push(
        `<polygon points="${polygonPointsStr(obj, obj.polygonSides || 6)}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${sw}" />`
      );
      parts.push(renderTextSvg(obj.x, obj.y, obj.width, obj.height, obj.text, obj));
      parts.push('</g>');
      continue;
    }

    if (obj.type === 'table' && obj.tableRows) {
      const rows = obj.tableRows.length;
      const cols = Math.max(1, obj.tableRows[0]?.length || 1);
      const cw = obj.width / cols;
      const rh = obj.height / Math.max(1, rows);
      parts.push(`<g opacity="${op}">`);
      parts.push(
        `<rect x="${obj.x}" y="${obj.y}" width="${obj.width}" height="${obj.height}" rx="6" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${sw}" />`
      );
      obj.tableRows.forEach((row, r) => {
        row.forEach((cell, c) => {
          const cx = obj.x + c * cw;
          const cy = obj.y + r * rh;
          parts.push(
            `<rect x="${cx}" y="${cy}" width="${cw}" height="${rh}" fill="${r === 0 ? '#f1f5f9' : 'transparent'}" stroke="${escXml(stroke)}" stroke-width="1" />`
          );
          parts.push(
            `<text x="${cx + 8}" y="${cy + rh / 2 + 4}" fill="#0f172a" font-family="Inter, sans-serif" font-size="${obj.fontSize || 12}" font-weight="${r === 0 ? 'bold' : 'normal'}">${escXml(cell)}</text>`
          );
        });
      });
      parts.push('</g>');
      continue;
    }

    if (obj.type === 'checklist' && obj.checklistItems) {
      parts.push(`<g opacity="${op}">`);
      parts.push(
        `<rect x="${obj.x}" y="${obj.y}" width="${obj.width}" height="${obj.height}" rx="10" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${sw}" />`
      );
      parts.push(
        `<text x="${obj.x + 14}" y="${obj.y + 24}" fill="#0f172a" font-family="Inter, sans-serif" font-size="14" font-weight="bold">${escXml(obj.checklistTitle || 'Checklist')}</text>`
      );
      obj.checklistItems.forEach((item, idx) => {
        const iy = obj.y + 46 + idx * 24;
        if (iy < obj.y + obj.height - 8) {
          parts.push(
            `<text x="${obj.x + 14}" y="${iy}" fill="${item.done ? '#64748b' : '#0f172a'}" font-family="Inter, sans-serif" font-size="12" text-decoration="${item.done ? 'line-through' : 'none'}">${item.done ? '☑' : '☐'} ${escXml(item.text)}</text>`
          );
        }
      });
      parts.push('</g>');
      continue;
    }

    // Default: rect, sticky, text, flowchart variants
    let rx = obj.cornerRadius || 0;
    if (obj.type === 'flowchart' && obj.flowchartVariant === 'terminator') {
      rx = obj.height / 2;
    }
    parts.push(`<g opacity="${op}">`);
    if (obj.type === 'flowchart' && obj.flowchartVariant === 'io') {
      const skew = Math.min(24, obj.width * 0.14);
      const pts = `${obj.x + skew},${obj.y} ${obj.x + obj.width},${obj.y} ${obj.x + obj.width - skew},${obj.y + obj.height} ${obj.x},${obj.y + obj.height}`;
      parts.push(`<polygon points="${pts}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${sw}" />`);
    } else if (sw > 0 || (fill && fill !== 'transparent')) {
      parts.push(
        `<rect x="${obj.x}" y="${obj.y}" width="${obj.width}" height="${obj.height}" rx="${rx}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${sw}" />`
      );
    }
    parts.push(renderTextSvg(obj.x, obj.y, obj.width, obj.height, obj.text, obj));
    parts.push('</g>');
  }

  parts.push('</svg>');
  return parts.join('\n');
}

export async function renderBoardToCanvas(
  page: BoardPage,
  background = '#ffffff',
  scale = 2
): Promise<HTMLCanvasElement> {
  const b = getPageBounds(page.objects);
  const width = Math.max(400, b.maxX - b.minX);
  const height = Math.max(300, b.maxY - b.minY);
  const svgStr = buildBoardSVG(page, background);
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to rasterize board SVG'));
      el.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportBoardAsPNG(page: BoardPage, fileName: string, isLight: boolean): Promise<Blob> {
  const canvas = await renderBoardToCanvas(page, isLight ? '#ffffff' : '#0f172a', 2);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) throw new Error('Failed to encode PNG');
  triggerBlobDownload(blob, `${fileName}.png`);
  return blob;
}

export function exportBoardAsSVG(page: BoardPage, fileName: string, isLight: boolean): string {
  const svg = buildBoardSVG(page, isLight ? '#ffffff' : '#0f172a');
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  triggerBlobDownload(blob, `${fileName}.svg`);
  return svg;
}

export async function exportBoardAsPDF(page: BoardPage, fileName: string, isLight: boolean): Promise<void> {
  const canvas = await renderBoardToCanvas(page, isLight ? '#ffffff' : '#0f172a', 2);
  const orientation = canvas.width >= canvas.height ? 'landscape' : 'portrait';
  const pdf = new jsPDF({
    orientation,
    unit: 'px',
    format: [canvas.width / 2, canvas.height / 2]
  });
  const dataUrl = canvas.toDataURL('image/png');
  pdf.addImage(dataUrl, 'PNG', 0, 0, canvas.width / 2, canvas.height / 2);
  pdf.save(`${fileName}.pdf`);
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseImportedBoardFile(rawText: string, fallbackName = 'Imported Board'): BoardDocument {
  const parsed = JSON.parse(rawText);
  if (parsed && Array.isArray(parsed.pages) && parsed.pages.length > 0) {
    return {
      id: parsed.id || `board_${Date.now()}`,
      name: parsed.name || fallbackName,
      pages: parsed.pages,
      activePageId: parsed.activePageId || parsed.pages[0].id,
      gridMode: parsed.gridMode || 'dots',
      snapToGrid: Boolean(parsed.snapToGrid),
      createdAt: parsed.createdAt || Date.now(),
      updatedAt: Date.now()
    };
  }
  if (parsed && Array.isArray(parsed.objects)) {
    const pageId = `page_${Date.now()}`;
    return {
      id: `board_${Date.now()}`,
      name: parsed.name || fallbackName,
      pages: [{ id: pageId, name: 'Page 1', objects: parsed.objects, panX: 0, panY: 0, zoom: 1 }],
      activePageId: pageId,
      gridMode: 'dots',
      snapToGrid: false,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
  }
  throw new Error('Invalid board JSON format. Expected MashOS Board (.mboard.json) structure.');
}
