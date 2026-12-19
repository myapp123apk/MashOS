import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Brush,
  Check,
  Cloud,
  Copy,
  Crop,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FlipHorizontal,
  FlipVertical,
  FolderOpen,
  History,
  Image as ImageIcon,
  Layers,
  Maximize,
  MousePointer,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Sliders,
  Smile,
  SplitSquareHorizontal,
  Square,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import { useMashTheme, useMashUserKey } from '../../core/useMashTheme.ts';
import { appChangeTracker } from '../../core/appChangeTracker.ts';
import {
  deleteUserCloudProject,
  listUserCloudProjects,
  saveUserCloudProject,
  type CloudProjectRecord
} from '../../core/appCloudStore.ts';
import { filesystem } from '../../core/filesystem.ts';
import { notifications } from '../../core/notifications.ts';
import {
  applySharpenConvolution,
  buildCssFilterString,
  DEFAULT_ADJUSTMENTS,
  FILTER_PRESETS,
  type ImageAdjustments
} from './imageProcessing.ts';

type EditorTool = 'move' | 'crop' | 'brush' | 'eraser' | 'text' | 'shape' | 'sticker';
type ShapeKind = 'rect' | 'circle' | 'triangle' | 'star' | 'line';

interface EditorLayer {
  id: string;
  name: string;
  type: 'image' | 'draw' | 'text' | 'shape' | 'sticker';
  visible: boolean;
  opacity: number; // 0..100
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  flipX?: boolean;
  flipY?: boolean;
  // Image / Draw data URL
  src?: string;
  // Text properties
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  // Shape properties
  shapeKind?: ShapeKind;
  fillColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  cornerRadius?: number;
  // Sticker
  sticker?: string;
}

interface EditorSnapshot {
  id: string;
  label: string;
  timestamp: number;
  canvasWidth: number;
  canvasHeight: number;
  backgroundColor: string;
  borderWidth: number;
  borderColor: string;
  adjustments: ImageAdjustments;
  layers: EditorLayer[];
}

interface EditorProjectData {
  canvasWidth: number;
  canvasHeight: number;
  backgroundColor: string;
  borderWidth: number;
  borderColor: string;
  adjustments: ImageAdjustments;
  layers: EditorLayer[];
}

const STICKER_PALETTE = ['⭐', '🔥', '❤️', '✨', '🎯', '🚀', '🎨', '💡', '✅', '⚡', '👑', '🎉', '📌', '🛡️', '🌈', '💎'];
const FONT_FAMILIES = ['Plus Jakarta Sans', 'Georgia', 'Impact', 'Courier New', 'Arial', 'Times New Roman'];

function cloneLayers(layers: EditorLayer[]): EditorLayer[] {
  return layers.map((l) => ({ ...l }));
}

export const ImageEditorView: React.FC = () => {
  const { isLight } = useMashTheme();
  const userKey = useMashUserKey();

  const [projectId, setProjectId] = useState<string>(() => `img_${Date.now()}`);
  const [projectName, setProjectName] = useState<string>('Untitled Artwork');
  const [canvasWidth, setCanvasWidth] = useState<number>(900);
  const [canvasHeight, setCanvasHeight] = useState<number>(600);
  const [backgroundColor, setBackgroundColor] = useState<string>('#ffffff');
  const [borderWidth, setBorderWidth] = useState<number>(0);
  const [borderColor, setBorderColor] = useState<string>('#0ea5e9');
  const [adjustments, setAdjustments] = useState<ImageAdjustments>({ ...DEFAULT_ADJUSTMENTS });
  const [layers, setLayers] = useState<EditorLayer[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);

  const [tool, setTool] = useState<EditorTool>('move');
  const [rightPanelTab, setRightPanelTab] = useState<'adjust' | 'design' | 'layers' | 'history'>('adjust');
  const [zoom, setZoom] = useState<number>(0.75);
  const [compareBeforeAfter, setCompareBeforeAfter] = useState<boolean>(false);
  const [compareSplit, setCompareSplit] = useState<number>(50);

  // Drawing brush state
  const [brushColor, setBrushColor] = useState<string>('#0ea5e9');
  const [brushSize, setBrushSize] = useState<number>(8);

  // Shape defaults
  const [shapeKind, setShapeKind] = useState<ShapeKind>('rect');
  const [shapeFill, setShapeFill] = useState<string>('#3b82f6');
  const [shapeStroke, setShapeStroke] = useState<string>('#1e40af');
  const [shapeStrokeWidth, setShapeStrokeWidth] = useState<number>(3);

  // Resize modal state
  const [resizeModalOpen, setResizeModalOpen] = useState<boolean>(false);
  const [resizeW, setResizeW] = useState<number>(900);
  const [resizeH, setResizeH] = useState<number>(600);
  const [keepAspect, setKeepAspect] = useState<boolean>(true);

  // Crop overlay state
  const [cropRect, setCropRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [cropAspect, setCropAspect] = useState<'free' | '1:1' | '16:9' | '4:3'>('free');

  // Export modal state
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);
  const [exportFormat, setExportFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [exportQuality, setExportQuality] = useState<number>(92);

  // Cloud projects modal
  const [cloudModalOpen, setCloudModalOpen] = useState<boolean>(false);
  const [cloudProjects, setCloudProjects] = useState<CloudProjectRecord<EditorProjectData>[]>([]);
  const [loadingCloud, setLoadingCloud] = useState<boolean>(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Undo / Redo + History
  const [history, setHistory] = useState<EditorSnapshot[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const originalBaseRef = useRef<string | null>(null);
  const dragStateRef = useRef<{
    mode: 'layer' | 'brush' | 'eraser' | 'crop' | null;
    layerId?: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    drawCanvas?: HTMLCanvasElement;
    drawCtx?: CanvasRenderingContext2D;
    lastX?: number;
    lastY?: number;
  }>({ mode: null, startX: 0, startY: 0, origX: 0, origY: 0 });

  useEffect(() => {
    return () => {
      imageCacheRef.current.clear();
    };
  }, []);

  const selectedLayer = useMemo(
    () => layers.find((l) => l.id === selectedLayerId) || null,
    [layers, selectedLayerId]
  );

  // Push snapshot to Undo/Redo History
  const pushHistory = useCallback(
    (
      label: string,
      nextState?: Partial<{
        canvasWidth: number;
        canvasHeight: number;
        backgroundColor: string;
        borderWidth: number;
        borderColor: string;
        adjustments: ImageAdjustments;
        layers: EditorLayer[];
      }>
    ) => {
      const snap: EditorSnapshot = {
        id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        label,
        timestamp: Date.now(),
        canvasWidth: nextState?.canvasWidth ?? canvasWidth,
        canvasHeight: nextState?.canvasHeight ?? canvasHeight,
        backgroundColor: nextState?.backgroundColor ?? backgroundColor,
        borderWidth: nextState?.borderWidth ?? borderWidth,
        borderColor: nextState?.borderColor ?? borderColor,
        adjustments: { ...(nextState?.adjustments ?? adjustments) },
        layers: cloneLayers(nextState?.layers ?? layers)
      };
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIndex + 1);
        const next = [...sliced, snap].slice(-30);
        setHistoryIndex(next.length - 1);
        return next;
      });
    },
    [canvasWidth, canvasHeight, backgroundColor, borderWidth, borderColor, adjustments, layers, historyIndex]
  );

  const restoreSnapshot = useCallback((snap: EditorSnapshot, idx: number) => {
    setCanvasWidth(snap.canvasWidth);
    setCanvasHeight(snap.canvasHeight);
    setBackgroundColor(snap.backgroundColor);
    setBorderWidth(snap.borderWidth);
    setBorderColor(snap.borderColor);
    setAdjustments({ ...snap.adjustments });
    setLayers(cloneLayers(snap.layers));
    setHistoryIndex(idx);
  }, []);

  const handleUndo = useCallback(() => {
    if (historyIndex > 0) {
      const targetIdx = historyIndex - 1;
      restoreSnapshot(history[targetIdx], targetIdx);
    }
  }, [historyIndex, history, restoreSnapshot]);

  const handleRedo = useCallback(() => {
    if (historyIndex < history.length - 1) {
      const targetIdx = historyIndex + 1;
      restoreSnapshot(history[targetIdx], targetIdx);
    }
  }, [historyIndex, history, restoreSnapshot]);

  // Reset if user switches account
  useEffect(() => {
    setLayers([]);
    setHistory([]);
    setHistoryIndex(-1);
    setSelectedLayerId(null);
  }, [userKey]);

  // Load cached HTMLImageElement safely
  const getLoadedImage = useCallback((src: string, onLoadTrigger?: () => void): HTMLImageElement | null => {
    const existing = imageCacheRef.current.get(src);
    if (existing) return existing.complete ? existing : null;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      onLoadTrigger?.();
    };
    img.src = src;
    imageCacheRef.current.set(src, img);
    return img.complete ? img : null;
  }, []);

  // Load opened file if launched via Files app
  useEffect(() => {
    const activeFile = (window as any)._activeOpenFile;
    if (activeFile && typeof activeFile.content === 'string') {
      const name: string = activeFile.name || 'image.png';
      if (name.endsWith('.medit.json')) {
        try {
          const parsed = JSON.parse(activeFile.content) as EditorProjectData;
          if (parsed.layers) {
            setCanvasWidth(parsed.canvasWidth || 900);
            setCanvasHeight(parsed.canvasHeight || 600);
            setBackgroundColor(parsed.backgroundColor || '#ffffff');
            setBorderWidth(parsed.borderWidth || 0);
            setBorderColor(parsed.borderColor || '#0ea5e9');
            setAdjustments(parsed.adjustments || { ...DEFAULT_ADJUSTMENTS });
            setLayers(parsed.layers);
            setProjectName(name.replace(/\.medit\.json$/i, ''));
            (window as any)._activeOpenFile = null;
          }
        } catch { /* ignore */ }
      } else if (activeFile.content.startsWith('data:image') || name.endsWith('.svg')) {
        const src = name.endsWith('.svg') && !activeFile.content.startsWith('data:')
          ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(activeFile.content)}`
          : activeFile.content;
        loadImageDataUrl(src, name);
        (window as any)._activeOpenFile = null;
      }
    }
  }, []);

  const loadImageDataUrl = useCallback(
    (src: string, name: string) => {
      const img = new Image();
      img.onload = () => {
        const w = Math.max(100, Math.min(2400, img.naturalWidth || 900));
        const h = Math.max(100, Math.min(2400, img.naturalHeight || 600));
        imageCacheRef.current.set(src, img);
        originalBaseRef.current = src;
        const baseLayer: EditorLayer = {
          id: `layer_${Date.now()}`,
          name: name || 'Base Image',
          type: 'image',
          visible: true,
          opacity: 100,
          x: 0,
          y: 0,
          width: w,
          height: h,
          rotation: 0,
          src
        };
        const isFirst = layers.length === 0;
        const nextLayers = isFirst ? [baseLayer] : [...layers, { ...baseLayer, x: 40, y: 40, width: Math.min(w, canvasWidth * 0.7), height: Math.min(h, canvasHeight * 0.7) }];
        if (isFirst) {
          setCanvasWidth(w);
          setCanvasHeight(h);
          setResizeW(w);
          setResizeH(h);
          setProjectName(name.replace(/\.[^.]+$/, '') || 'Edited Image');
          // Fit zoom nicely
          const fit = Math.min(0.9, Math.min(620 / w, 440 / h));
          setZoom(Math.max(0.2, Number(fit.toFixed(2))));
        }
        setLayers(nextLayers);
        setSelectedLayerId(baseLayer.id);
        pushHistory(`Loaded "${name}"`, {
          canvasWidth: isFirst ? w : canvasWidth,
          canvasHeight: isFirst ? h : canvasHeight,
          layers: nextLayers
        });
      };
      img.onerror = () => {
        notifications.add('Editor Error', `Could not decode image "${name}"`, 'error');
      };
      img.src = src;
    },
    [layers, canvasWidth, canvasHeight, pushHistory]
  );

  const handleFileUpload = (files: FileList | null) => {
    if (!files || !files.length) return;
    Array.from(files).forEach((file) => {
      if (!file.type.startsWith('image/') && !file.name.toLowerCase().endsWith('.svg')) {
        notifications.add('Unsupported File', `"${file.name}" is not a supported image format.`, 'warning');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          loadImageDataUrl(reader.result, file.name);
        }
      };
      reader.readAsDataURL(file);
    });
  };

  // Draw composite onto any target 2D canvas
  const renderCompositeToCanvas = useCallback(
    (targetCanvas: HTMLCanvasElement, skipEffects = false) => {
      const ctx = targetCanvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      targetCanvas.width = canvasWidth;
      targetCanvas.height = canvasHeight;

      ctx.clearRect(0, 0, canvasWidth, canvasHeight);

      if (backgroundColor !== 'transparent') {
        ctx.fillStyle = backgroundColor;
        ctx.fillRect(0, 0, canvasWidth, canvasHeight);
      }

      const cssFilter = skipEffects ? 'none' : buildCssFilterString(adjustments);

      for (const layer of layers) {
        if (!layer.visible) continue;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity / 100));

        const cx = layer.x + layer.width / 2;
        const cy = layer.y + layer.height / 2;
        ctx.translate(cx, cy);
        if (layer.rotation) ctx.rotate((layer.rotation * Math.PI) / 180);
        ctx.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1);
        ctx.translate(-layer.width / 2, -layer.height / 2);

        if ((layer.type === 'image' || layer.type === 'draw') && layer.src) {
          ctx.filter = layer.type === 'image' ? cssFilter : 'none';
          const img = getLoadedImage(layer.src, () => {
            renderDisplayCanvas();
          });
          if (img) {
            ctx.drawImage(img, 0, 0, layer.width, layer.height);
          }
          ctx.filter = 'none';
        } else if (layer.type === 'text') {
          ctx.fillStyle = layer.color || '#0f172a';
          const weight = layer.bold ? 'bold' : 'normal';
          const style = layer.italic ? 'italic' : 'normal';
          const size = layer.fontSize || 36;
          ctx.font = `${style} ${weight} ${size}px "${layer.fontFamily || 'Plus Jakarta Sans'}", sans-serif`;
          ctx.textBaseline = 'top';
          const lines = (layer.text || 'Text').split('\n');
          lines.forEach((line, idx) => {
            ctx.fillText(line, 4, 4 + idx * (size * 1.25));
          });
        } else if (layer.type === 'shape') {
          ctx.fillStyle = layer.fillColor || '#3b82f6';
          ctx.strokeStyle = layer.strokeColor || '#1e40af';
          ctx.lineWidth = layer.strokeWidth ?? 2;
          const w = layer.width;
          const h = layer.height;
          const r = Math.min(layer.cornerRadius || 0, w / 2, h / 2);

          ctx.beginPath();
          if (layer.shapeKind === 'circle') {
            ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
          } else if (layer.shapeKind === 'triangle') {
            ctx.moveTo(w / 2, 0);
            ctx.lineTo(w, h);
            ctx.lineTo(0, h);
            ctx.closePath();
          } else if (layer.shapeKind === 'star') {
            const spikes = 5;
            const outerR = Math.min(w, h) / 2;
            const innerR = outerR * 0.45;
            for (let i = 0; i < spikes * 2; i++) {
              const rad = i % 2 === 0 ? outerR : innerR;
              const ang = (i * Math.PI) / spikes - Math.PI / 2;
              const px = w / 2 + Math.cos(ang) * rad;
              const py = h / 2 + Math.sin(ang) * rad;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
          } else if (layer.shapeKind === 'line') {
            ctx.moveTo(0, h / 2);
            ctx.lineTo(w, h / 2);
          } else {
            ctx.roundRect(0, 0, w, h, r);
          }

          if (layer.shapeKind !== 'line' && layer.fillColor !== 'transparent') ctx.fill();
          if ((layer.strokeWidth ?? 0) > 0) ctx.stroke();
        } else if (layer.type === 'sticker') {
          const size = Math.min(layer.width, layer.height) * 0.85;
          ctx.font = `${size}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(layer.sticker || '⭐', layer.width / 2, layer.height / 2);
        }

        ctx.restore();
      }

      if (!skipEffects && adjustments.sharpen > 0) {
        applySharpenConvolution(ctx, canvasWidth, canvasHeight, adjustments.sharpen);
      }

      if (borderWidth > 0) {
        ctx.save();
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = borderWidth * 2;
        ctx.strokeRect(0, 0, canvasWidth, canvasHeight);
        ctx.restore();
      }
    },
    [canvasWidth, canvasHeight, backgroundColor, adjustments, layers, borderWidth, borderColor, getLoadedImage]
  );

  const renderDisplayCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderCompositeToCanvas(canvas, false);
  }, [renderCompositeToCanvas]);

  useEffect(() => {
    renderDisplayCanvas();
  }, [renderDisplayCanvas]);

  // Add Design Tools
  const addTextLayer = () => {
    const layer: EditorLayer = {
      id: `txt_${Date.now()}`,
      name: 'Text Layer',
      type: 'text',
      visible: true,
      opacity: 100,
      x: Math.round(canvasWidth / 2 - 120),
      y: Math.round(canvasHeight / 2 - 30),
      width: 260,
      height: 64,
      rotation: 0,
      text: 'Double-click or edit text',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 32,
      color: '#0f172a',
      bold: true,
      italic: false
    };
    const next = [...layers, layer];
    setLayers(next);
    setSelectedLayerId(layer.id);
    setTool('move');
    setRightPanelTab('design');
    pushHistory('Added Text', { layers: next });
  };

  const addShapeLayer = (kind: ShapeKind = shapeKind) => {
    const layer: EditorLayer = {
      id: `shp_${Date.now()}`,
      name: `${kind[0].toUpperCase() + kind.slice(1)} Shape`,
      type: 'shape',
      visible: true,
      opacity: 100,
      x: Math.round(canvasWidth / 2 - 80),
      y: Math.round(canvasHeight / 2 - 80),
      width: 160,
      height: kind === 'line' ? 24 : 160,
      rotation: 0,
      shapeKind: kind,
      fillColor: shapeFill,
      strokeColor: shapeStroke,
      strokeWidth: shapeStrokeWidth,
      cornerRadius: kind === 'rect' ? 12 : 0
    };
    const next = [...layers, layer];
    setLayers(next);
    setSelectedLayerId(layer.id);
    setTool('move');
    pushHistory(`Added ${kind}`, { layers: next });
  };

  const addStickerLayer = (sticker: string) => {
    const layer: EditorLayer = {
      id: `stk_${Date.now()}`,
      name: `Sticker ${sticker}`,
      type: 'sticker',
      visible: true,
      opacity: 100,
      x: Math.round(canvasWidth / 2 - 50),
      y: Math.round(canvasHeight / 2 - 50),
      width: 100,
      height: 100,
      rotation: 0,
      sticker
    };
    const next = [...layers, layer];
    setLayers(next);
    setSelectedLayerId(layer.id);
    setTool('move');
    pushHistory(`Added Sticker ${sticker}`, { layers: next });
  };

  const ensureDrawLayer = useCallback((): EditorLayer => {
    const existing = layers.find((l) => l.id === selectedLayerId && l.type === 'draw') || layers.find((l) => l.type === 'draw');
    if (existing) return existing;
    const blank = document.createElement('canvas');
    blank.width = canvasWidth;
    blank.height = canvasHeight;
    const newDraw: EditorLayer = {
      id: `draw_${Date.now()}`,
      name: 'Brush Layer',
      type: 'draw',
      visible: true,
      opacity: 100,
      x: 0,
      y: 0,
      width: canvasWidth,
      height: canvasHeight,
      rotation: 0,
      src: blank.toDataURL('image/png')
    };
    setLayers((prev) => [...prev, newDraw]);
    setSelectedLayerId(newDraw.id);
    return newDraw;
  }, [layers, selectedLayerId, canvasWidth, canvasHeight]);

  // Pointer interaction on canvas
  const toCanvasCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * canvasWidth,
      y: ((clientY - rect.top) / rect.height) * canvasHeight
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toCanvasCoords(e.clientX, e.clientY);

    if (tool === 'crop') {
      dragStateRef.current = { mode: 'crop', startX: pt.x, startY: pt.y, origX: pt.x, origY: pt.y };
      setCropRect({ x: pt.x, y: pt.y, w: 1, h: 1 });
      return;
    }

    if (tool === 'brush' || tool === 'eraser') {
      const targetLayer = ensureDrawLayer();
      const off = document.createElement('canvas');
      off.width = canvasWidth;
      off.height = canvasHeight;
      const octx = off.getContext('2d')!;
      if (targetLayer.src) {
        const cached = imageCacheRef.current.get(targetLayer.src);
        if (cached && cached.complete) octx.drawImage(cached, 0, 0, canvasWidth, canvasHeight);
      }
      octx.lineCap = 'round';
      octx.lineJoin = 'round';
      octx.lineWidth = brushSize;
      if (tool === 'eraser') {
        octx.globalCompositeOperation = 'destination-out';
      } else {
        octx.strokeStyle = brushColor;
      }
      octx.beginPath();
      octx.moveTo(pt.x, pt.y);
      octx.lineTo(pt.x + 0.01, pt.y + 0.01);
      octx.stroke();

      const liveUrl = off.toDataURL('image/png');
      const liveImg = new Image();
      liveImg.src = liveUrl;
      imageCacheRef.current.set(liveUrl, liveImg);

      setLayers((prev) => prev.map((l) => (l.id === targetLayer.id ? { ...l, src: liveUrl } : l)));

      dragStateRef.current = {
        mode: tool,
        layerId: targetLayer.id,
        startX: pt.x,
        startY: pt.y,
        origX: 0,
        origY: 0,
        drawCanvas: off,
        drawCtx: octx,
        lastX: pt.x,
        lastY: pt.y
      };
      return;
    }

    if (tool === 'move') {
      // Find topmost hit layer
      for (let i = layers.length - 1; i >= 0; i--) {
        const l = layers[i];
        if (!l.visible) continue;
        if (pt.x >= l.x && pt.x <= l.x + l.width && pt.y >= l.y && pt.y <= l.y + l.height) {
          setSelectedLayerId(l.id);
          dragStateRef.current = {
            mode: 'layer',
            layerId: l.id,
            startX: pt.x,
            startY: pt.y,
            origX: l.x,
            origY: l.y
          };
          return;
        }
      }
      setSelectedLayerId(null);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const st = dragStateRef.current;
    if (!st.mode) return;
    const pt = toCanvasCoords(e.clientX, e.clientY);

    if (st.mode === 'crop') {
      let w = pt.x - st.startX;
      let h = pt.y - st.startY;
      if (cropAspect !== 'free') {
        const ratio = cropAspect === '1:1' ? 1 : cropAspect === '16:9' ? 16 / 9 : 4 / 3;
        h = (Math.abs(w) / ratio) * (h >= 0 ? 1 : -1);
      }
      setCropRect({
        x: Math.max(0, Math.min(st.startX, st.startX + w)),
        y: Math.max(0, Math.min(st.startY, st.startY + h)),
        w: Math.max(10, Math.abs(w)),
        h: Math.max(10, Math.abs(h))
      });
      return;
    }

    if ((st.mode === 'brush' || st.mode === 'eraser') && st.drawCtx && st.drawCanvas && st.layerId) {
      st.drawCtx.beginPath();
      st.drawCtx.moveTo(st.lastX!, st.lastY!);
      st.drawCtx.lineTo(pt.x, pt.y);
      st.drawCtx.stroke();
      st.lastX = pt.x;
      st.lastY = pt.y;
      const url = st.drawCanvas.toDataURL('image/png');
      const im = new Image();
      im.src = url;
      imageCacheRef.current.set(url, im);
      setLayers((prev) => prev.map((l) => (l.id === st.layerId ? { ...l, src: url } : l)));
      return;
    }

    if (st.mode === 'layer' && st.layerId) {
      const dx = pt.x - st.startX;
      const dy = pt.y - st.startY;
      setLayers((prev) =>
        prev.map((l) => (l.id === st.layerId ? { ...l, x: Math.round(st.origX + dx), y: Math.round(st.origY + dy) } : l))
      );
    }
  };

  const handleCanvasPointerUp = () => {
    const st = dragStateRef.current;
    if (st.mode === 'brush' || st.mode === 'eraser') {
      pushHistory(st.mode === 'brush' ? 'Brush Stroke' : 'Eraser Stroke');
    } else if (st.mode === 'layer') {
      pushHistory('Moved Layer');
    }
    dragStateRef.current = { mode: null, startX: 0, startY: 0, origX: 0, origY: 0 };
  };

  // Apply interactive crop
  const handleApplyCrop = () => {
    if (!cropRect || cropRect.w < 10 || cropRect.h < 10) return;
    const cx = Math.max(0, Math.round(cropRect.x));
    const cy = Math.max(0, Math.round(cropRect.y));
    const cw = Math.min(canvasWidth - cx, Math.round(cropRect.w));
    const ch = Math.min(canvasHeight - cy, Math.round(cropRect.h));
    if (cw < 10 || ch < 10) return;

    const full = document.createElement('canvas');
    renderCompositeToCanvas(full, false);
    const cropped = document.createElement('canvas');
    cropped.width = cw;
    cropped.height = ch;
    cropped.getContext('2d')!.drawImage(full, cx, cy, cw, ch, 0, 0, cw, ch);
    const dataUrl = cropped.toDataURL('image/png');
    const im = new Image();
    im.src = dataUrl;
    imageCacheRef.current.set(dataUrl, im);

    const newLayer: EditorLayer = {
      id: `crop_${Date.now()}`,
      name: 'Cropped Image',
      type: 'image',
      visible: true,
      opacity: 100,
      x: 0,
      y: 0,
      width: cw,
      height: ch,
      rotation: 0,
      src: dataUrl
    };
    setCanvasWidth(cw);
    setCanvasHeight(ch);
    setResizeW(cw);
    setResizeH(ch);
    setAdjustments({ ...DEFAULT_ADJUSTMENTS });
    setLayers([newLayer]);
    setSelectedLayerId(newLayer.id);
    setCropRect(null);
    setTool('move');
    pushHistory(`Crop ${cw}×${ch}`, { canvasWidth: cw, canvasHeight: ch, adjustments: { ...DEFAULT_ADJUSTMENTS }, layers: [newLayer] });
  };

  // Rotate canvas or active layer
  const handleRotate90 = (dir: 1 | -1) => {
    if (selectedLayer && layers.length > 1) {
      const next = layers.map((l) =>
        l.id === selectedLayer.id ? { ...l, rotation: (l.rotation + dir * 90 + 360) % 360 } : l
      );
      setLayers(next);
      pushHistory(`Rotated Layer ${dir > 0 ? '+90°' : '-90°'}`, { layers: next });
      return;
    }

    const nextW = canvasHeight;
    const nextH = canvasWidth;
    const srcCanvas = document.createElement('canvas');
    renderCompositeToCanvas(srcCanvas, true);
    const rotCanvas = document.createElement('canvas');
    rotCanvas.width = nextW;
    rotCanvas.height = nextH;
    const rctx = rotCanvas.getContext('2d')!;
    rctx.translate(nextW / 2, nextH / 2);
    rctx.rotate((dir * 90 * Math.PI) / 180);
    rctx.drawImage(srcCanvas, -canvasWidth / 2, -canvasHeight / 2);
    const url = rotCanvas.toDataURL('image/png');
    const im = new Image();
    im.src = url;
    imageCacheRef.current.set(url, im);

    const layer: EditorLayer = {
      id: `rot_${Date.now()}`,
      name: 'Rotated Canvas',
      type: 'image',
      visible: true,
      opacity: 100,
      x: 0,
      y: 0,
      width: nextW,
      height: nextH,
      rotation: 0,
      src: url
    };
    setCanvasWidth(nextW);
    setCanvasHeight(nextH);
    setLayers([layer]);
    setSelectedLayerId(layer.id);
    pushHistory(`Rotate Canvas ${dir > 0 ? '+90°' : '-90°'}`, { canvasWidth: nextW, canvasHeight: nextH, layers: [layer] });
  };

  const handleFlip = (axis: 'x' | 'y') => {
    if (selectedLayer) {
      const next = layers.map((l) =>
        l.id === selectedLayer.id ? { ...l, flipX: axis === 'x' ? !l.flipX : l.flipX, flipY: axis === 'y' ? !l.flipY : l.flipY } : l
      );
      setLayers(next);
      pushHistory(`Flipped ${axis === 'x' ? 'Horizontal' : 'Vertical'}`, { layers: next });
    } else if (layers.length > 0) {
      const next = layers.map((l) => ({
        ...l,
        flipX: axis === 'x' ? !l.flipX : l.flipX,
        flipY: axis === 'y' ? !l.flipY : l.flipY
      }));
      setLayers(next);
      pushHistory(`Flipped Canvas ${axis === 'x' ? 'H' : 'V'}`, { layers: next });
    }
  };

  const handleResizeCanvas = (e: React.FormEvent) => {
    e.preventDefault();
    const w = Math.max(50, Math.min(4000, Math.round(resizeW)));
    const h = Math.max(50, Math.min(4000, Math.round(resizeH)));
    const scaleX = w / canvasWidth;
    const scaleY = h / canvasHeight;
    const nextLayers = layers.map((l) => ({
      ...l,
      x: Math.round(l.x * scaleX),
      y: Math.round(l.y * scaleY),
      width: Math.round(l.width * scaleX),
      height: Math.round(l.height * scaleY)
    }));
    setCanvasWidth(w);
    setCanvasHeight(h);
    setLayers(nextLayers);
    setResizeModalOpen(false);
    pushHistory(`Resize to ${w}×${h}`, { canvasWidth: w, canvasHeight: h, layers: nextLayers });
  };

  // Layer ordering & actions
  const moveLayerOrder = (id: string, delta: 1 | -1) => {
    const idx = layers.findIndex((l) => l.id === id);
    if (idx < 0) return;
    const target = idx + delta;
    if (target < 0 || target >= layers.length) return;
    const next = [...layers];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    setLayers(next);
    pushHistory('Reordered Layer', { layers: next });
  };

  const duplicateLayer = (layer: EditorLayer) => {
    const copy: EditorLayer = { ...layer, id: `dup_${Date.now()}`, name: `${layer.name} Copy`, x: layer.x + 20, y: layer.y + 20 };
    const next = [...layers, copy];
    setLayers(next);
    setSelectedLayerId(copy.id);
    pushHistory(`Duplicated ${layer.name}`, { layers: next });
  };

  const deleteLayer = (id: string) => {
    const next = layers.filter((l) => l.id !== id);
    setLayers(next);
    if (selectedLayerId === id) setSelectedLayerId(next[next.length - 1]?.id || null);
    pushHistory('Deleted Layer', { layers: next });
  };

  // Save Project to MashOS Cloud
  const handleSaveCloud = async () => {
    const cleanName = projectName.trim() || 'Untitled Artwork';
    const data: EditorProjectData = {
      canvasWidth,
      canvasHeight,
      backgroundColor,
      borderWidth,
      borderColor,
      adjustments,
      layers
    };
    const fileSlug = cleanName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'artwork';
    await saveUserCloudProject<EditorProjectData>(
      {
        id: projectId,
        name: cleanName,
        appId: 'imageeditor',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        data
      },
      {
        folder: 'Home/Pictures',
        filename: `${fileSlug}.medit.json`,
        content: JSON.stringify(data),
        mime: 'application/json'
      }
    );
  };

  const handleOpenCloudModal = async () => {
    setCloudModalOpen(true);
    setLoadingCloud(true);
    const list = await listUserCloudProjects<EditorProjectData>('imageeditor');
    setCloudProjects(list);
    setLoadingCloud(false);
  };

  // Export PNG / JPG / WebP
  const handleExportImage = (saveToMashPictures = false) => {
    const out = document.createElement('canvas');
    renderCompositeToCanvas(out, false);
    const mime = exportFormat === 'png' ? 'image/png' : exportFormat === 'jpeg' ? 'image/jpeg' : 'image/webp';
    const ext = exportFormat === 'jpeg' ? 'jpg' : exportFormat;
    const quality = exportFormat === 'png' ? undefined : Math.max(0.1, Math.min(1, exportQuality / 100));

    if (saveToMashPictures) {
      const dataUrl = out.toDataURL(mime, quality);
      const filename = `${projectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'artwork'}.${ext}`;
      appChangeTracker.runWithApp('imageeditor', () => {
        filesystem.saveFile('Home/Pictures', filename, dataUrl, mime);
      });
      setExportModalOpen(false);
      return;
    }

    out.toBlob(
      (blob) => {
        if (!blob) {
          notifications.add('Export Failed', `Browser could not encode ${exportFormat.toUpperCase()}`, 'error');
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${projectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'artwork'}.${ext}`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          a.remove();
          URL.revokeObjectURL(url);
        }, 800);
        setExportModalOpen(false);
      },
      mime,
      quality
    );
  };

  const shellBg = isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-950 text-slate-100';
  const panelBg = isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800';
  const btnGhost = isLight
    ? 'hover:bg-slate-100 text-slate-700 border-slate-200'
    : 'hover:bg-slate-800 text-slate-300 border-slate-700/80';

  return (
    <div
      className={`flex flex-col h-full w-full select-none overflow-hidden ${shellBg}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        handleFileUpload(e.dataTransfer.files);
      }}
    >
      {/* Top Toolbar */}
      <div className={`min-h-11 px-2.5 py-1.5 border-b flex flex-wrap items-center justify-between gap-2 ${panelBg}`}>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Image</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => handleFileUpload(e.target.files)}
          />
          <input
            type="text"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            className={`text-xs font-semibold px-2 py-1 rounded-md border outline-none w-28 sm:w-40 ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950 border-slate-800 text-white'
            }`}
          />
        </div>

        <div className="flex items-center flex-wrap gap-1 text-xs">
          <button type="button" onClick={handleUndo} disabled={historyIndex <= 0} className={`p-1.5 rounded-lg border cursor-pointer disabled:opacity-35 ${btnGhost}`} title="Undo">
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={handleRedo} disabled={historyIndex >= history.length - 1} className={`p-1.5 rounded-lg border cursor-pointer disabled:opacity-35 ${btnGhost}`} title="Redo">
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <div className="w-[1px] h-4 bg-slate-500/30 mx-1" />
          <button type="button" onClick={() => handleRotate90(-1)} className={`p-1.5 rounded-lg border cursor-pointer ${btnGhost}`} title="Rotate Left 90°">
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => handleRotate90(1)} className={`p-1.5 rounded-lg border cursor-pointer ${btnGhost}`} title="Rotate Right 90°">
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => handleFlip('x')} className={`p-1.5 rounded-lg border cursor-pointer ${btnGhost}`} title="Flip Horizontal">
            <FlipHorizontal className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => handleFlip('y')} className={`p-1.5 rounded-lg border cursor-pointer ${btnGhost}`} title="Flip Vertical">
            <FlipVertical className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => { setResizeW(canvasWidth); setResizeH(canvasHeight); setResizeModalOpen(true); }} className={`px-2 py-1 rounded-lg border cursor-pointer flex items-center gap-1 ${btnGhost}`} title="Resize Canvas">
            <Maximize className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{canvasWidth}×{canvasHeight}</span>
          </button>
          <button
            type="button"
            onClick={() => setCompareBeforeAfter((v) => !v)}
            className={`px-2 py-1 rounded-lg border cursor-pointer flex items-center gap-1 ${
              compareBeforeAfter ? 'bg-sky-600 text-white border-sky-500' : btnGhost
            }`}
            title="Before/After Comparison"
          >
            <SplitSquareHorizontal className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Compare</span>
          </button>
          <div className="w-[1px] h-4 bg-slate-500/30 mx-1" />
          <button type="button" onClick={handleSaveCloud} className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium flex items-center gap-1 cursor-pointer">
            <Cloud className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Save Cloud</span>
          </button>
          <button type="button" onClick={handleOpenCloudModal} className={`p-1.5 rounded-lg border cursor-pointer ${btnGhost}`} title="Open Saved Cloud Projects">
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => setExportModalOpen(true)} className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium flex items-center gap-1 cursor-pointer">
            <Download className="w-3.5 h-3.5" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {/* Main Editor Body */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
        {/* Left Tools Strip */}
        <div className={`md:w-12 border-b md:border-b-0 md:border-r p-1.5 flex md:flex-col items-center gap-1 overflow-x-auto ${panelBg}`}>
          {[
            { id: 'move', icon: MousePointer, label: 'Move / Select' },
            { id: 'crop', icon: Crop, label: 'Crop Image' },
            { id: 'brush', icon: Brush, label: 'Draw Brush' },
            { id: 'eraser', icon: Eraser, label: 'Eraser' },
            { id: 'text', icon: Type, label: 'Add Text' },
            { id: 'shape', icon: Square, label: 'Add Shape' },
            { id: 'sticker', icon: Smile, label: 'Add Sticker' }
          ].map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTool(item.id as EditorTool);
                  if (item.id === 'text') addTextLayer();
                  else if (item.id === 'shape') {
                    setRightPanelTab('design');
                  } else if (item.id === 'sticker') {
                    setRightPanelTab('design');
                  } else if (item.id === 'crop') {
                    setCropRect({ x: Math.round(canvasWidth * 0.1), y: Math.round(canvasHeight * 0.1), w: Math.round(canvasWidth * 0.8), h: Math.round(canvasHeight * 0.8) });
                  }
                }}
                title={item.label}
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 cursor-pointer transition ${
                  active ? 'bg-sky-600 text-white' : 'opacity-75 hover:opacity-100 hover:bg-slate-500/15'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
        </div>

        {/* Center Canvas Viewport */}
        <div className={`flex-1 relative overflow-auto flex flex-col items-center justify-center p-4 min-h-0 ${isLight ? 'bg-slate-200/80' : 'bg-slate-950'}`}>
          {tool === 'crop' && cropRect && (
            <div className={`mb-3 px-3 py-1.5 rounded-xl border flex flex-wrap items-center gap-2 text-xs z-20 shadow-lg ${panelBg}`}>
              <span className="font-semibold">Crop Area</span>
              <select
                value={cropAspect}
                onChange={(e) => setCropAspect(e.target.value as any)}
                className={`px-2 py-0.5 rounded border text-xs ${isLight ? 'bg-white border-slate-300' : 'bg-slate-800 border-slate-700'}`}
              >
                <option value="free">Free</option>
                <option value="1:1">1:1 Square</option>
                <option value="16:9">16:9 Wide</option>
                <option value="4:3">4:3 Classic</option>
              </select>
              <button type="button" onClick={handleApplyCrop} className="px-2.5 py-1 rounded bg-emerald-600 text-white font-medium flex items-center gap-1 cursor-pointer">
                <Check className="w-3.5 h-3.5" /> Apply Crop
              </button>
              <button type="button" onClick={() => { setCropRect(null); setTool('move'); }} className={`px-2 py-1 rounded border cursor-pointer ${btnGhost}`}>
                Cancel
              </button>
            </div>
          )}

          {layers.length === 0 ? (
            <div className={`max-w-md w-full border-2 border-dashed rounded-2xl p-8 text-center space-y-3 ${isLight ? 'border-slate-300 bg-white/80' : 'border-slate-800 bg-slate-900/70'}`}>
              <div className="w-12 h-12 rounded-xl bg-sky-600/15 text-sky-500 flex items-center justify-center mx-auto">
                <ImageIcon className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-semibold">Drop an image here or start editing</h3>
              <p className="text-xs opacity-65">Supports PNG, JPG, WebP, GIF, BMP, and SVG. Or start drawing on a blank canvas.</p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button type="button" onClick={() => fileInputRef.current?.click()} className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer">
                  Choose Image
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const blank = document.createElement('canvas');
                    blank.width = 900;
                    blank.height = 600;
                    const drawLayer: EditorLayer = {
                      id: `draw_${Date.now()}`,
                      name: 'Drawing Layer',
                      type: 'draw',
                      visible: true,
                      opacity: 100,
                      x: 0,
                      y: 0,
                      width: 900,
                      height: 600,
                      rotation: 0,
                      src: blank.toDataURL('image/png')
                    };
                    setLayers([drawLayer]);
                    setSelectedLayerId(drawLayer.id);
                    pushHistory('Blank Canvas', { layers: [drawLayer] });
                  }}
                  className={`px-3.5 py-2 rounded-lg border text-xs font-medium cursor-pointer ${btnGhost}`}
                >
                  New Blank Canvas
                </button>
              </div>
            </div>
          ) : (
            <div
              className="relative shadow-2xl shrink-0"
              style={{
                width: `${Math.round(canvasWidth * zoom)}px`,
                height: `${Math.round(canvasHeight * zoom)}px`,
                backgroundImage:
                  backgroundColor === 'transparent'
                    ? 'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)'
                    : undefined,
                backgroundSize: '16px 16px',
                backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px'
              }}
            >
              <canvas
                ref={canvasRef}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
                style={{ width: '100%', height: '100%', touchAction: 'none' }}
                className={`block rounded-sm ${tool === 'crop' || tool === 'brush' || tool === 'eraser' ? 'cursor-crosshair' : 'cursor-move'}`}
              />

              {/* Interactive Before/After Original Overlay */}
              {compareBeforeAfter && originalBaseRef.current && (
                <>
                  <div
                    className="absolute inset-y-0 left-0 overflow-hidden pointer-events-none border-r-2 border-sky-400"
                    style={{ width: `${compareSplit}%` }}
                  >
                    <img
                      src={originalBaseRef.current}
                      alt="Before"
                      style={{ width: `${Math.round(canvasWidth * zoom)}px`, height: `${Math.round(canvasHeight * zoom)}px`, maxWidth: 'none' }}
                      className="block"
                    />
                    <span className="absolute top-2 left-2 bg-black/70 text-white text-[10px] px-2 py-0.5 rounded">Before</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={compareSplit}
                    onChange={(e) => setCompareSplit(Number(e.target.value))}
                    className="absolute bottom-3 left-1/2 -translate-x-1/2 w-48 z-20 accent-sky-500 cursor-pointer"
                  />
                </>
              )}

              {/* Crop Visual Box */}
              {tool === 'crop' && cropRect && (
                <div
                  className="absolute border-2 border-dashed border-sky-400 bg-sky-500/15 pointer-events-none"
                  style={{
                    left: `${cropRect.x * zoom}px`,
                    top: `${cropRect.y * zoom}px`,
                    width: `${cropRect.w * zoom}px`,
                    height: `${cropRect.h * zoom}px`
                  }}
                />
              )}

              {/* Selected Layer Bounding Outline */}
              {tool === 'move' && selectedLayer && (
                <div
                  className="absolute border border-sky-500 pointer-events-none"
                  style={{
                    left: `${selectedLayer.x * zoom}px`,
                    top: `${selectedLayer.y * zoom}px`,
                    width: `${selectedLayer.width * zoom}px`,
                    height: `${selectedLayer.height * zoom}px`,
                    transform: `rotate(${selectedLayer.rotation}deg)`
                  }}
                />
              )}
            </div>
          )}

          {/* Bottom Floating Zoom Bar */}
          <div className={`mt-3 px-2.5 py-1 rounded-full border flex items-center gap-2 text-xs shadow-md ${panelBg}`}>
            <button type="button" onClick={() => setZoom((z) => Math.max(0.15, Number((z - 0.1).toFixed(2))))} className="p-1 hover:text-sky-500 cursor-pointer" title="Zoom Out">
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-[11px] w-11 text-center">{Math.round(zoom * 100)}%</span>
            <button type="button" onClick={() => setZoom((z) => Math.min(3, Number((z + 0.1).toFixed(2))))} className="p-1 hover:text-sky-500 cursor-pointer" title="Zoom In">
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => setZoom(1)} className="px-1.5 py-0.5 rounded text-[10px] hover:bg-slate-500/15 cursor-pointer">
              100%
            </button>
          </div>
        </div>

        {/* Right Contextual Inspector Panel */}
        <div className={`w-full md:w-72 border-t md:border-t-0 md:border-l flex flex-col shrink-0 max-h-64 md:max-h-none ${panelBg}`}>
          {/* Panel Tabs */}
          <div className="grid grid-cols-4 border-b border-slate-500/20 text-[11px] font-medium">
            {[
              { id: 'adjust', label: 'Adjust', icon: Sliders },
              { id: 'design', label: 'Design', icon: Brush },
              { id: 'layers', label: 'Layers', icon: Layers },
              { id: 'history', label: 'History', icon: History }
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setRightPanelTab(t.id as any)}
                  className={`py-2 flex flex-col items-center gap-0.5 cursor-pointer border-b-2 transition ${
                    rightPanelTab === t.id ? 'border-sky-500 text-sky-500' : 'border-transparent opacity-65 hover:opacity-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
            {/* TAB 1: ADJUSTMENTS & FILTERS */}
            {rightPanelTab === 'adjust' && (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Color & Tone</span>
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustments({ ...DEFAULT_ADJUSTMENTS });
                      pushHistory('Reset Adjustments', { adjustments: { ...DEFAULT_ADJUSTMENTS } });
                    }}
                    className="text-[11px] text-sky-500 hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                </div>

                {[
                  { key: 'brightness', label: 'Brightness', min: -100, max: 100 },
                  { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
                  { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
                  { key: 'exposure', label: 'Exposure', min: -100, max: 100 },
                  { key: 'blur', label: 'Blur (px)', min: 0, max: 20 },
                  { key: 'sharpen', label: 'Sharpen', min: 0, max: 100 },
                  { key: 'grayscale', label: 'Grayscale', min: 0, max: 100 }
                ].map((s) => (
                  <div key={s.key} className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span>{s.label}</span>
                      <span className="font-mono opacity-70">{(adjustments as any)[s.key]}</span>
                    </div>
                    <input
                      type="range"
                      min={s.min}
                      max={s.max}
                      value={(adjustments as any)[s.key]}
                      onChange={(e) => setAdjustments((prev) => ({ ...prev, [s.key]: Number(e.target.value) }))}
                      onMouseUp={() => pushHistory(`Adjusted ${s.label}`)}
                      className="w-full accent-sky-500 cursor-pointer"
                    />
                  </div>
                ))}

                <div className="pt-2 border-t border-slate-500/20 space-y-2">
                  <span className="font-semibold block">Filter Presets</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {FILTER_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          const next = { ...adjustments, preset: p.id };
                          setAdjustments(next);
                          pushHistory(`Filter: ${p.label}`, { adjustments: next });
                        }}
                        className={`py-1.5 px-2 rounded-lg border text-[11px] cursor-pointer transition ${
                          adjustments.preset === p.id ? 'bg-sky-600 text-white border-sky-500' : btnGhost
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* TAB 2: DESIGN TOOLS (Brush, Text, Shapes, Stickers, Canvas BG & Border) */}
            {rightPanelTab === 'design' && (
              <>
                {/* Selected Text / Shape Layer Properties */}
                {selectedLayer && selectedLayer.type === 'text' && (
                  <div className="space-y-2 pb-3 border-b border-slate-500/20">
                    <span className="font-semibold text-sky-500 block">Edit Text Layer</span>
                    <textarea
                      rows={2}
                      value={selectedLayer.text || ''}
                      onChange={(e) =>
                        setLayers((prev) => prev.map((l) => (l.id === selectedLayer.id ? { ...l, text: e.target.value } : l)))
                      }
                      className={`w-full p-2 rounded-lg border text-xs outline-none ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-slate-700'}`}
                    />
                    <select
                      value={selectedLayer.fontFamily}
                      onChange={(e) =>
                        setLayers((prev) => prev.map((l) => (l.id === selectedLayer.id ? { ...l, fontFamily: e.target.value } : l)))
                      }
                      className={`w-full p-1.5 rounded border text-xs ${isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'}`}
                    >
                      {FONT_FAMILIES.map((f) => (
                        <option key={f} value={f}>{f}</option>
                      ))}
                    </select>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={10}
                        max={200}
                        value={selectedLayer.fontSize || 32}
                        onChange={(e) =>
                          setLayers((prev) => prev.map((l) => (l.id === selectedLayer.id ? { ...l, fontSize: Number(e.target.value) } : l)))
                        }
                        className={`w-16 p-1 rounded border text-xs ${isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'}`}
                      />
                      <input
                        type="color"
                        value={selectedLayer.color || '#0f172a'}
                        onChange={(e) =>
                          setLayers((prev) => prev.map((l) => (l.id === selectedLayer.id ? { ...l, color: e.target.value } : l)))
                        }
                        className="w-8 h-7 rounded cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => setLayers((prev) => prev.map((l) => (l.id === selectedLayer.id ? { ...l, bold: !l.bold } : l)))}
                        className={`px-2 py-1 rounded border font-bold cursor-pointer ${selectedLayer.bold ? 'bg-sky-600 text-white' : btnGhost}`}
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() => setLayers((prev) => prev.map((l) => (l.id === selectedLayer.id ? { ...l, italic: !l.italic } : l)))}
                        className={`px-2 py-1 rounded border italic cursor-pointer ${selectedLayer.italic ? 'bg-sky-600 text-white' : btnGhost}`}
                      >
                        I
                      </button>
                    </div>
                  </div>
                )}

                {/* Brush & Eraser Controls */}
                <div className="space-y-2 pb-3 border-b border-slate-500/20">
                  <span className="font-semibold block">Brush &amp; Eraser</span>
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px]">Color</label>
                    <input type="color" value={brushColor} onChange={(e) => setBrushColor(e.target.value)} className="w-8 h-7 rounded cursor-pointer" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span>Stroke Size</span>
                      <span>{brushSize}px</span>
                    </div>
                    <input type="range" min={1} max={64} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} className="w-full accent-sky-500" />
                  </div>
                </div>

                {/* Insert Shapes */}
                <div className="space-y-2 pb-3 border-b border-slate-500/20">
                  <span className="font-semibold block">Insert Shape</span>
                  <div className="grid grid-cols-5 gap-1">
                    {(['rect', 'circle', 'triangle', 'star', 'line'] as ShapeKind[]).map((sk) => (
                      <button
                        key={sk}
                        type="button"
                        onClick={() => { setShapeKind(sk); addShapeLayer(sk); }}
                        className={`py-1.5 rounded border text-[10px] capitalize cursor-pointer ${btnGhost}`}
                      >
                        {sk}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <label className="text-[11px]">Fill / Border</label>
                    <div className="flex items-center gap-1.5">
                      <input type="color" value={shapeFill} onChange={(e) => setShapeFill(e.target.value)} className="w-7 h-6 rounded cursor-pointer" title="Fill Color" />
                      <input type="color" value={shapeStroke} onChange={(e) => setShapeStroke(e.target.value)} className="w-7 h-6 rounded cursor-pointer" title="Border Color" />
                      <input type="number" min={0} max={24} value={shapeStrokeWidth} onChange={(e) => setShapeStrokeWidth(Number(e.target.value))} className={`w-12 p-1 rounded border text-[11px] ${isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'}`} />
                    </div>
                  </div>
                </div>

                {/* Stickers */}
                <div className="space-y-2 pb-3 border-b border-slate-500/20">
                  <span className="font-semibold block">Stickers</span>
                  <div className="grid grid-cols-8 gap-1">
                    {STICKER_PALETTE.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => addStickerLayer(s)}
                        className="p-1 rounded hover:bg-sky-500/15 text-base cursor-pointer text-center"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Background & Canvas Border */}
                <div className="space-y-2">
                  <span className="font-semibold block">Canvas Background &amp; Border</span>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px]">Background</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setBackgroundColor('transparent')}
                        className={`px-2 py-0.5 rounded border text-[10px] cursor-pointer ${backgroundColor === 'transparent' ? 'bg-sky-600 text-white' : btnGhost}`}
                      >
                        Transparent
                      </button>
                      <input
                        type="color"
                        value={backgroundColor === 'transparent' ? '#ffffff' : backgroundColor}
                        onChange={(e) => setBackgroundColor(e.target.value)}
                        className="w-7 h-6 rounded cursor-pointer"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px]">Frame Border</span>
                    <div className="flex items-center gap-1.5">
                      <input type="range" min={0} max={40} value={borderWidth} onChange={(e) => setBorderWidth(Number(e.target.value))} className="w-20 accent-sky-500" />
                      <input type="color" value={borderColor} onChange={(e) => setBorderColor(e.target.value)} className="w-7 h-6 rounded cursor-pointer" />
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* TAB 3: LAYERS & TRANSPARENCY */}
            {rightPanelTab === 'layers' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Layers ({layers.length})</span>
                  <button
                    type="button"
                    onClick={addTextLayer}
                    className="text-[11px] text-sky-500 hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Text
                  </button>
                </div>

                {selectedLayer && (
                  <div className={`p-2 rounded-lg border space-y-2 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950 border-slate-800'}`}>
                    <div className="flex justify-between text-[11px]">
                      <span>Transparency (Opacity)</span>
                      <span>{selectedLayer.opacity}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={selectedLayer.opacity}
                      onChange={(e) =>
                        setLayers((prev) => prev.map((l) => (l.id === selectedLayer.id ? { ...l, opacity: Number(e.target.value) } : l)))
                      }
                      className="w-full accent-sky-500 cursor-pointer"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  {[...layers].reverse().map((layer) => {
                    const isSel = layer.id === selectedLayerId;
                    return (
                      <div
                        key={layer.id}
                        onClick={() => setSelectedLayerId(layer.id)}
                        className={`p-2 rounded-lg border flex items-center justify-between gap-1.5 cursor-pointer ${
                          isSel ? 'border-sky-500 bg-sky-500/10' : isLight ? 'border-slate-200' : 'border-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setLayers((prev) => prev.map((l) => (l.id === layer.id ? { ...l, visible: !l.visible } : l)));
                            }}
                            className="opacity-75 hover:opacity-100 cursor-pointer"
                          >
                            {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-rose-400" />}
                          </button>
                          <span className="truncate font-medium">{layer.name}</span>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button type="button" onClick={(e) => { e.stopPropagation(); moveLayerOrder(layer.id, 1); }} className="p-1 hover:bg-slate-500/20 rounded cursor-pointer" title="Bring Forward">
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button type="button" onClick={(e) => { e.stopPropagation(); moveLayerOrder(layer.id, -1); }} className="p-1 hover:bg-slate-500/20 rounded cursor-pointer" title="Send Backward">
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button type="button" onClick={(e) => { e.stopPropagation(); duplicateLayer(layer); }} className="p-1 hover:bg-slate-500/20 rounded cursor-pointer" title="Duplicate">
                            <Copy className="w-3 h-3" />
                          </button>
                          <button type="button" onClick={(e) => { e.stopPropagation(); deleteLayer(layer.id); }} className="p-1 hover:bg-rose-500/20 text-rose-500 rounded cursor-pointer" title="Delete Layer">
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 4: IMAGE HISTORY */}
            {rightPanelTab === 'history' && (
              <div className="space-y-1.5">
                <span className="font-semibold block pb-1">Edit History ({history.length})</span>
                {history.length === 0 ? (
                  <div className="text-xs opacity-60">No actions recorded yet.</div>
                ) : (
                  [...history].reverse().map((snap, revIdx) => {
                    const actualIdx = history.length - 1 - revIdx;
                    const active = actualIdx === historyIndex;
                    return (
                      <button
                        key={snap.id}
                        type="button"
                        onClick={() => restoreSnapshot(snap, actualIdx)}
                        className={`w-full text-left p-2 rounded-lg border text-xs cursor-pointer transition ${
                          active ? 'border-sky-500 bg-sky-500/15 font-semibold' : btnGhost
                        }`}
                      >
                        <div className="truncate">{snap.label}</div>
                        <div className="text-[10px] opacity-60">{new Date(snap.timestamp).toLocaleTimeString()}</div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Resize Modal */}
      {resizeModalOpen && (
        <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleResizeCanvas} className={`w-full max-w-xs rounded-xl border p-4 space-y-3 shadow-2xl ${panelBg}`}>
            <h3 className="text-sm font-semibold">Resize Image Canvas</h3>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="opacity-70 block mb-1">Width (px)</label>
                <input
                  type="number"
                  min={50}
                  max={4000}
                  value={resizeW}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setResizeW(val);
                    if (keepAspect && canvasWidth > 0) setResizeH(Math.round((val * canvasHeight) / canvasWidth));
                  }}
                  className={`w-full px-2.5 py-1.5 rounded border ${isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'}`}
                />
              </div>
              <div>
                <label className="opacity-70 block mb-1">Height (px)</label>
                <input
                  type="number"
                  min={50}
                  max={4000}
                  value={resizeH}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setResizeH(val);
                    if (keepAspect && canvasHeight > 0) setResizeW(Math.round((val * canvasWidth) / canvasHeight));
                  }}
                  className={`w-full px-2.5 py-1.5 rounded border ${isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'}`}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={keepAspect} onChange={(e) => setKeepAspect(e.target.checked)} />
              <span>Maintain aspect ratio</span>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setResizeModalOpen(false)} className={`px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${btnGhost}`}>Cancel</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-medium cursor-pointer">Apply Resize</button>
            </div>
          </form>
        </div>
      )}

      {/* Export Modal */}
      {exportModalOpen && (
        <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-xl border p-4 space-y-3 shadow-2xl ${panelBg}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Export Image</h3>
              <button type="button" onClick={() => setExportModalOpen(false)} className="cursor-pointer opacity-70 hover:opacity-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {(['png', 'jpeg', 'webp'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setExportFormat(fmt)}
                  className={`py-2 rounded-lg border font-semibold uppercase cursor-pointer ${
                    exportFormat === fmt ? 'bg-sky-600 text-white border-sky-500' : btnGhost
                  }`}
                >
                  {fmt === 'jpeg' ? 'JPG' : fmt}
                </button>
              ))}
            </div>
            {exportFormat !== 'png' && (
              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span>Quality</span>
                  <span>{exportQuality}%</span>
                </div>
                <input type="range" min={10} max={100} value={exportQuality} onChange={(e) => setExportQuality(Number(e.target.value))} className="w-full accent-sky-500" />
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button type="button" onClick={() => handleExportImage(true)} className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${btnGhost}`}>
                Save to Pictures
              </button>
              <button type="button" onClick={() => handleExportImage(false)} className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer">
                Download File
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MashOS Cloud Projects Modal */}
      {cloudModalOpen && (
        <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-xl border p-4 space-y-3 shadow-2xl max-h-[80vh] flex flex-col ${panelBg}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Saved Editor Projects</h3>
              <button type="button" onClick={() => setCloudModalOpen(false)} className="cursor-pointer opacity-70 hover:opacity-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2">
              {loadingCloud ? (
                <div className="py-8 text-center text-xs opacity-60">Loading cloud projects...</div>
              ) : cloudProjects.length === 0 ? (
                <div className="py-8 text-center text-xs opacity-60">No saved Editor projects yet.</div>
              ) : (
                cloudProjects.map((proj) => (
                  <div key={proj.id} className={`p-3 rounded-lg border flex items-center justify-between gap-2 ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{proj.name}</div>
                      <div className="text-[10px] opacity-60">
                        {proj.data.canvasWidth}×{proj.data.canvasHeight} · {proj.data.layers.length} layers
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setProjectId(proj.id);
                          setProjectName(proj.name);
                          setCanvasWidth(proj.data.canvasWidth);
                          setCanvasHeight(proj.data.canvasHeight);
                          setBackgroundColor(proj.data.backgroundColor);
                          setBorderWidth(proj.data.borderWidth);
                          setBorderColor(proj.data.borderColor);
                          setAdjustments(proj.data.adjustments);
                          setLayers(proj.data.layers);
                          setCloudModalOpen(false);
                        }}
                        className="px-2.5 py-1 rounded bg-sky-600 text-white text-xs cursor-pointer"
                      >
                        Open
                      </button>
                      {confirmDeleteId === proj.id ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteUserCloudProject('imageeditor', proj.id);
                            setCloudProjects((prev) => prev.filter((p) => p.id !== proj.id));
                            setConfirmDeleteId(null);
                          }}
                          className="px-2 py-1 rounded bg-rose-600 text-white text-xs cursor-pointer"
                        >
                          Confirm
                        </button>
                      ) : (
                        <button type="button" onClick={() => setConfirmDeleteId(proj.id)} className="p-1.5 text-rose-500 cursor-pointer">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
