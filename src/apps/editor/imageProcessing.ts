export interface ImageAdjustments {
  brightness: number; // -100 to 100
  contrast: number;   // -100 to 100
  saturation: number; // -100 to 100
  exposure: number;   // -100 to 100
  blur: number;       // 0 to 20
  sharpen: number;    // 0 to 100
  grayscale: number;  // 0 to 100
  preset: FilterPreset;
}

export type FilterPreset =
  | 'none'
  | 'vivid'
  | 'noir'
  | 'warm'
  | 'cool'
  | 'dramatic'
  | 'fade'
  | 'sepia'
  | 'invert';

export const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  exposure: 0,
  blur: 0,
  sharpen: 0,
  grayscale: 0,
  preset: 'none'
};

export const FILTER_PRESETS: Array<{ id: FilterPreset; label: string }> = [
  { id: 'none', label: 'Original' },
  { id: 'vivid', label: 'Vivid' },
  { id: 'noir', label: 'Noir' },
  { id: 'warm', label: 'Warm' },
  { id: 'cool', label: 'Cool' },
  { id: 'dramatic', label: 'Dramatic' },
  { id: 'fade', label: 'Fade' },
  { id: 'sepia', label: 'Sepia' },
  { id: 'invert', label: 'Invert' }
];

export function buildCssFilterString(adj: ImageAdjustments): string {
  const b = Math.max(0, 100 + adj.brightness + adj.exposure * 0.75);
  const c = Math.max(0, 100 + adj.contrast);
  const s = Math.max(0, 100 + adj.saturation);
  const g = Math.max(0, Math.min(100, adj.grayscale));
  const blur = Math.max(0, adj.blur);

  let presetFilter = '';
  switch (adj.preset) {
    case 'vivid':
      presetFilter = 'saturate(145%) contrast(112%)';
      break;
    case 'noir':
      presetFilter = 'grayscale(100%) contrast(135%) brightness(95%)';
      break;
    case 'warm':
      presetFilter = 'sepia(28%) saturate(125%) brightness(103%)';
      break;
    case 'cool':
      presetFilter = 'hue-rotate(12deg) saturate(110%) contrast(106%)';
      break;
    case 'dramatic':
      presetFilter = 'contrast(140%) brightness(90%) saturate(85%)';
      break;
    case 'fade':
      presetFilter = 'contrast(82%) brightness(110%) saturate(75%)';
      break;
    case 'sepia':
      presetFilter = 'sepia(90%)';
      break;
    case 'invert':
      presetFilter = 'invert(100%)';
      break;
    default:
      presetFilter = '';
  }

  return `brightness(${b}%) contrast(${c}%) saturate(${s}%) grayscale(${g}%) blur(${blur}px) ${presetFilter}`.trim();
}

export function applySharpenConvolution(ctx: CanvasRenderingContext2D, width: number, height: number, amount: number) {
  if (amount <= 0 || width <= 2 || height <= 2) return;
  const strength = Math.min(1, amount / 100) * 1.4;
  const src = ctx.getImageData(0, 0, width, height);
  const dst = ctx.createImageData(width, height);
  const s = src.data;
  const d = dst.data;

  // Unsharp-style 3x3 sharpening kernel blended by strength
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        d[idx] = s[idx];
        d[idx + 1] = s[idx + 1];
        d[idx + 2] = s[idx + 2];
        d[idx + 3] = s[idx + 3];
        continue;
      }

      const up = ((y - 1) * width + x) * 4;
      const dn = ((y + 1) * width + x) * 4;
      const lt = (y * width + (x - 1)) * 4;
      const rt = (y * width + (x + 1)) * 4;

      for (let c = 0; c < 3; c++) {
        const laplacian = 4 * s[idx + c] - s[up + c] - s[dn + c] - s[lt + c] - s[rt + c];
        const val = s[idx + c] + laplacian * strength;
        d[idx + c] = val < 0 ? 0 : val > 255 ? 255 : val;
      }
      d[idx + 3] = s[idx + 3];
    }
  }

  ctx.putImageData(dst, 0, 0);
}
