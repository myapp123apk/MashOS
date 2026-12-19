import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MousePointer2,
  Hand,
  Pen,
  Highlighter,
  Eraser,
  Type,
  StickyNote,
  Square,
  Circle,
  Triangle,
  Diamond,
  Hexagon,
  Minus,
  MoveUpRight,
  Spline,
  Image as ImageIcon,
  Table2,
  CheckSquare,
  Frame,
  Workflow,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Grid,
  Magnet,
  Layers,
  SlidersHorizontal,
  LayoutTemplate,
  Cloud,
  FolderOpen,
  Download,
  Upload,
  Plus,
  Trash2,
  Copy,
  Lock,
  Unlock,
  Group,
  Ungroup,
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  ChevronUp,
  ChevronDown,
  Eye,
  EyeOff,
  Edit3,
  X,
  Check,
  Sparkles,
  Users
} from 'lucide-react';
import {
  AnchorSide,
  ArrowHeadStyle,
  BoardDocument,
  BoardObject,
  BoardPage,
  BoardTool,
  ConnectorBind,
  FlowchartVariant,
  Point2D,
  createObjId,
  getShapeAnchorPoint,
  resolveConnectorEndpoints
} from './types.ts';
import { BOARD_TEMPLATES } from './templates.ts';
import {
  exportBoardAsPDF,
  exportBoardAsPNG,
  exportBoardAsSVG,
  getPageBounds,
  parseImportedBoardFile
} from './exportUtils.ts';
import {
  CloudProjectRecord,
  deleteUserCloudProject,
  listUserCloudProjects,
  loadLocalDraft,
  saveLocalDraft,
  saveUserCloudProject
} from '../../core/appCloudStore.ts';
import { useMashTheme, useMashUserKey } from '../../core/useMashTheme.ts';
import { isSafeImageUrl, isScreenLockedOrAuth } from '../../core/utils.ts';

function notify(title: string, msg: string, type: 'info' | 'success' | 'warning' | 'error' = 'info') {
  (window as any).MashCore?.notifications?.add?.(title, msg, type);
}

const STICKY_COLORS = [
  { fill: '#fef08a', stroke: '#eab308', name: 'Sun' },
  { fill: '#bbf7d0', stroke: '#22c55e', name: 'Mint' },
  { fill: '#bae6fd', stroke: '#0284c7', name: 'Sky' },
  { fill: '#fce7f3', stroke: '#ec4899', name: 'Rose' },
  { fill: '#ede9fe', stroke: '#8b5cf6', name: 'Lavender' },
  { fill: '#fed7aa', stroke: '#f97316', name: 'Peach' }
];

const COLOR_SWATCHES = [
  'transparent',
  '#ffffff',
  '#f8fafc',
  '#0f172a',
  '#334155',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#06b6d4',
  '#3b82f6',
  '#6366f1',
  '#a855f7',
  '#ec4899'
];

const FLOWCHART_VARIANTS: { id: FlowchartVariant; label: string }[] = [
  { id: 'process', label: 'Process' },
  { id: 'decision', label: 'Decision' },
  { id: 'terminator', label: 'Start / End' },
  { id: 'database', label: 'Database' },
  { id: 'io', label: 'Input / Output' },
  { id: 'document', label: 'Document' }
];

const GRID_STEP = 20;

function createDefaultDoc(): BoardDocument {
  const pageId = createObjId('page');
  return {
    id: createObjId('board'),
    name: 'Untitled Board',
    pages: [
      {
        id: pageId,
        name: 'Page 1',
        objects: BOARD_TEMPLATES[0].build(),
        panX: 40,
        panY: 40,
        zoom: 1
      }
    ],
    activePageId: pageId,
    gridMode: 'dots',
    snapToGrid: false,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
}

function getPolygonPoints(x: number, y: number, w: number, h: number, sides = 6): string {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const angle = (Math.PI * 2 * i) / sides - Math.PI / 2;
    pts.push(`${cx + rx * Math.cos(angle)},${cy + ry * Math.sin(angle)}`);
  }
  return pts.join(' ');
}

function isShapeBindable(obj: BoardObject): boolean {
  return ![
    'pen',
    'highlighter',
    'line',
    'arrow',
    'curved-arrow',
    'frame'
  ].includes(obj.type);
}

function findNearestAnchor(
  pt: Point2D,
  objects: BoardObject[],
  excludeIds: Set<string>
): { bind: ConnectorBind; point: Point2D } | null {
  let best: { bind: ConnectorBind; point: Point2D; dist: number } | null = null;
  const sides: AnchorSide[] = ['top', 'right', 'bottom', 'left'];
  for (const obj of objects) {
    if (obj.hidden || excludeIds.has(obj.id) || !isShapeBindable(obj)) continue;
    for (const side of sides) {
      const a = getShapeAnchorPoint(obj, side);
      const dist = Math.hypot(pt.x - a.x, pt.y - a.y);
      if (dist < 24 && (!best || dist < best.dist)) {
        best = { bind: { objectId: obj.id, anchor: side }, point: a, dist };
      }
    }
  }
  return best ? { bind: best.bind, point: best.point } : null;
}

function getObjectBBox(obj: BoardObject, allObjects: BoardObject[]): { x: number; y: number; w: number; h: number } {
  if (obj.type === 'line' || obj.type === 'arrow' || obj.type === 'curved-arrow') {
    const { x1, y1, x2, y2, cx, cy } = resolveConnectorEndpoints(obj, allObjects);
    const minX = Math.min(x1, x2, obj.type === 'curved-arrow' ? cx : x1);
    const minY = Math.min(y1, y2, obj.type === 'curved-arrow' ? cy : y1);
    const maxX = Math.max(x1, x2, obj.type === 'curved-arrow' ? cx : x2);
    const maxY = Math.max(y1, y2, obj.type === 'curved-arrow' ? cy : y2);
    return { x: minX, y: minY, w: Math.max(8, maxX - minX), h: Math.max(8, maxY - minY) };
  }
  return { x: obj.x, y: obj.y, w: Math.max(10, obj.width), h: Math.max(10, obj.height) };
}

type InteractionState =
  | { kind: 'idle' }
  | { kind: 'pan'; startClient: Point2D; startPan: Point2D }
  | { kind: 'marquee'; startWorld: Point2D; currWorld: Point2D }
  | {
      kind: 'move';
      startWorld: Point2D;
      startClient: Point2D;
      dragStarted: boolean;
      wasAlreadySelected: boolean;
      targetId: string;
      canEditTarget: boolean;
      snapshotObjects: BoardObject[];
      initialPositions: Record<string, { x: number; y: number; x2?: number; y2?: number; cx?: number; cy?: number }>;
    }
  | {
      kind: 'resize';
      handle: string;
      objId: string;
      startWorld: Point2D;
      initial: { x: number; y: number; width: number; height: number };
    }
  | {
      kind: 'conn-handle';
      objId: string;
      end: 'start' | 'end' | 'curve';
    }
  | {
      kind: 'draw-stroke';
      objId: string;
      rawPoints: Point2D[];
    }
  | {
      kind: 'draw-shape';
      objId: string;
      startWorld: Point2D;
      tool: BoardTool;
    };

export const BoardView: React.FC = () => {
  const { isLight } = useMashTheme();
  const userKey = useMashUserKey();

  const [doc, setDoc] = useState<BoardDocument>(() => {
    const draft = loadLocalDraft<BoardDocument>('board', 'active_doc');
    if (draft && Array.isArray(draft.pages) && draft.pages.length > 0) return draft;
    return createDefaultDoc();
  });

  // Reload draft on account switch & refresh cloud list
  useEffect(() => {
    const draft = loadLocalDraft<BoardDocument>('board', 'active_doc');
    if (draft && Array.isArray(draft.pages) && draft.pages.length > 0) {
      setDoc(draft);
    } else {
      setDoc(createDefaultDoc());
    }
    setSelectedIds([]);
    setUndoStack([]);
    setRedoStack([]);
  }, [userKey]);

  const activePage: BoardPage = useMemo(() => {
    return doc.pages.find((p) => p.id === doc.activePageId) || doc.pages[0];
  }, [doc]);

  // Tool & UI states
  const [tool, setTool] = useState<BoardTool>('select');
  const [flowchartVariant, setFlowchartVariant] = useState<FlowchartVariant>('process');
  const [showFlowchartMenu, setShowFlowchartMenu] = useState(false);
  const [penColor, setPenColor] = useState('#0f172a');
  const [penSize, setPenSize] = useState(3);
  const [stickyColorIdx, setStickyColorIdx] = useState(0);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<BoardObject[]>([]);
  const [undoStack, setUndoStack] = useState<BoardObject[][]>([]);
  const [redoStack, setRedoStack] = useState<BoardObject[][]>([]);
  const [guides, setGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
  const [snapPreviewPt, setSnapPreviewPt] = useState<Point2D | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{ start: Point2D; curr: Point2D } | null>(null);

  // Sidebars & Modals
  const [showPropsPanel, setShowPropsPanel] = useState(true);
  const [showLayersPanel, setShowLayersPanel] = useState(false);
  const [showTemplatesModal, setShowTemplatesModal] = useState(false);
  const [showCloudModal, setShowCloudModal] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [cloudBoards, setCloudBoards] = useState<CloudProjectRecord<BoardDocument>[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeletePageId, setConfirmDeletePageId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState(doc.name);
  const [renamingPageId, setRenamingPageId] = useState<string | null>(null);
  const [pageNameInput, setPageNameInput] = useState('');
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; worldPt: Point2D } | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const imageUploadRef = useRef<HTMLInputElement | null>(null);
  const boardImportRef = useRef<HTMLInputElement | null>(null);
  const interactionRef = useRef<InteractionState>({ kind: 'idle' });
  const pendingImagePosRef = useRef<Point2D | null>(null);
  const editStartTsRef = useRef<number>(0);
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const activePageRef = useRef<BoardPage>(activePage);
  activePageRef.current = activePage;

  useEffect(() => {
    if (!editingId) return;
    editStartTsRef.current = Date.now();
    const raf = requestAnimationFrame(() => {
      const el = editTextareaRef.current;
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [editingId]);

  useEffect(() => {
    setTitleInput(doc.name);
  }, [doc.name]);

  // Auto-save draft whenever doc changes
  useEffect(() => {
    const timer = setTimeout(() => {
      saveLocalDraft('board', 'active_doc', doc);
    }, 300);
    return () => clearTimeout(timer);
  }, [doc]);

  // Check if launched from MashFilesUI via _activeOpenFile (.mboard.json)
  useEffect(() => {
    const pending = (window as any)._activeOpenFile;
    if (pending && pending.name && (pending.name.endsWith('.mboard.json') || pending.name.endsWith('.mboard'))) {
      (window as any)._activeOpenFile = null;
      try {
        const imported = parseImportedBoardFile(pending.content, pending.name.replace(/\.mboard(\.json)?$/, ''));
        setDoc(imported);
      } catch (e: any) {
        notify('Open Failed', e.message || 'Could not parse board file.', 'error');
      }
    }
  }, []);

  const refreshCloudBoards = useCallback(async () => {
    const list = await listUserCloudProjects<BoardDocument>('board');
    setCloudBoards(list);
  }, []);

  useEffect(() => {
    refreshCloudBoards();
  }, [refreshCloudBoards, userKey]);

  const updateActivePage = useCallback(
    (updater: (page: BoardPage) => BoardPage, pushUndo = false) => {
      if (pushUndo) {
        const curSnap = JSON.parse(JSON.stringify(activePageRef.current.objects));
        setUndoStack((u) => [...u.slice(-39), curSnap]);
        setRedoStack([]);
      }
      setDoc((prev) => {
        const cur = prev.pages.find((p) => p.id === prev.activePageId) || prev.pages[0];
        const nextPage = updater(cur);
        return {
          ...prev,
          updatedAt: Date.now(),
          pages: prev.pages.map((p) => (p.id === cur.id ? nextPage : p))
        };
      });
    },
    []
  );

  // Expose MashBoardCtrl so Atlas AI / Voice can programmatically add notes, shapes, and diagrams
  useEffect(() => {
    const getVisibleSpawnOrigin = (countOffset: number) => {
      const page = activePageRef.current;
      const rect = canvasRef.current?.getBoundingClientRect();
      const zoom = page.zoom || 1;
      const cx = rect ? (rect.width / 2 - page.panX) / zoom : 240;
      const cy = rect ? (rect.height / 2 - page.panY) / zoom : 180;
      const ring = (countOffset % 6) * 28;
      return { x: Math.round(cx - 95 + ring), y: Math.round(cy - 80 + ring) };
    };

    const ctrl = {
      addSticky(text: string = 'Atlas Note', colorIdx?: number) {
        const page = activePageRef.current;
        const swatch = STICKY_COLORS[(typeof colorIdx === 'number' ? colorIdx : page.objects.length) % STICKY_COLORS.length];
        const pos = getVisibleSpawnOrigin(page.objects.length);
        const obj: BoardObject = {
          id: createObjId('stk'),
          type: 'sticky',
          x: pos.x,
          y: pos.y,
          width: 200,
          height: 165,
          fill: swatch.fill,
          stroke: swatch.stroke,
          strokeWidth: 1.5,
          opacity: 1,
          cornerRadius: 8,
          text: String(text || 'Atlas Note'),
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 14,
          fontWeight: 'normal',
          textAlign: 'left',
          textColor: '#0f172a'
        };
        updateActivePage((p) => ({ ...p, objects: [...p.objects, obj] }), true);
        setSelectedIds([obj.id]);
        return obj.id;
      },

      addText(text: string = 'Atlas Label') {
        const page = activePageRef.current;
        const pos = getVisibleSpawnOrigin(page.objects.length);
        const obj: BoardObject = {
          id: createObjId('txt'),
          type: 'text',
          x: pos.x,
          y: pos.y,
          width: 240,
          height: 60,
          fill: 'transparent',
          stroke: 'transparent',
          strokeWidth: 0,
          opacity: 1,
          cornerRadius: 6,
          text: String(text || 'Atlas Label'),
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 18,
          fontWeight: 'bold',
          textAlign: 'center',
          textColor: isLight ? '#0f172a' : '#f8fafc'
        };
        updateActivePage((p) => ({ ...p, objects: [...p.objects, obj] }), true);
        setSelectedIds([obj.id]);
        return obj.id;
      },

      addShape(shape: 'rect' | 'circle' | 'triangle' | 'diamond' | 'hexagon' = 'rect', label?: string) {
        const page = activePageRef.current;
        const pos = getVisibleSpawnOrigin(page.objects.length);
        const objType = shape === 'hexagon' ? 'polygon' : shape;
        const obj: BoardObject = {
          id: createObjId('shp'),
          type: objType as any,
          x: pos.x,
          y: pos.y,
          width: 170,
          height: shape === 'circle' ? 170 : 100,
          fill: '#e0f2fe',
          stroke: '#0284c7',
          strokeWidth: 2,
          opacity: 1,
          cornerRadius: 12,
          text: label ? String(label) : '',
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 14,
          fontWeight: 'bold',
          textAlign: 'center',
          textColor: '#0f172a'
        };
        updateActivePage((p) => ({ ...p, objects: [...p.objects, obj] }), true);
        setSelectedIds([obj.id]);
        return obj.id;
      },

      drawDiagram(prompt: string, shape?: string) {
        const kind = (shape || 'sticky').toLowerCase().trim();
        if (kind === 'text') return this.addText(prompt);
        if (kind === 'rect' || kind === 'circle' || kind === 'triangle' || kind === 'diamond' || kind === 'hexagon') {
          return this.addShape(kind as any, prompt);
        }
        if (kind === 'flowchart') {
          const steps = prompt
            .split(/->|=>|,|\n/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 5);
          const labels = steps.length > 0 ? steps : [prompt || 'Step 1'];
          const page = activePageRef.current;
          const base = getVisibleSpawnOrigin(page.objects.length);
          const created: BoardObject[] = [];
          labels.forEach((lbl, idx) => {
            const x = base.x + idx * 210 - ((labels.length - 1) * 105);
            const node: BoardObject = {
              id: createObjId('flow'),
              type: 'rect',
              x,
              y: base.y,
              width: 160,
              height: 80,
              fill: idx === 0 ? '#dcfce7' : '#e0e7ff',
              stroke: idx === 0 ? '#16a34a' : '#4f46e5',
              strokeWidth: 2,
              opacity: 1,
              cornerRadius: 12,
              text: lbl,
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: 13,
              fontWeight: 'bold',
              textAlign: 'center',
              textColor: '#0f172a'
            };
            created.push(node);
            if (idx > 0) {
              created.push({
                id: createObjId('arr'),
                type: 'arrow',
                x: x - 50,
                y: base.y + 40,
                x2: x,
                y2: base.y + 40,
                width: 50,
                height: 10,
                fill: 'transparent',
                stroke: '#4f46e5',
                strokeWidth: 2,
                opacity: 1,
                cornerRadius: 0
              });
            }
          });
          updateActivePage((p) => ({ ...p, objects: [...p.objects, ...created] }), true);
          setSelectedIds(created.map((c) => c.id));
          return created.map((c) => c.id);
        }
        return this.addSticky(prompt);
      }
    };

    (window as any).MashBoardCtrl = ctrl;

    const queued = (window as any).__pendingBoardDrawActions;
    if (Array.isArray(queued) && queued.length > 0) {
      const items = queued.splice(0, queued.length);
      for (const item of items) {
        try {
          ctrl.drawDiagram(item.prompt || 'Atlas Drawing', item.shape);
        } catch { /* ignore */ }
      }
    }

    return () => {
      if ((window as any).MashBoardCtrl === ctrl) {
        delete (window as any).MashBoardCtrl;
      }
    };
  }, [isLight, updateActivePage]);

  const commitUndoSnapshot = useCallback((snapshotObjects: BoardObject[]) => {
    setUndoStack((u) => [...u.slice(-39), snapshotObjects]);
    setRedoStack([]);
  }, []);

  const undo = useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    const currentSnapshot = JSON.parse(JSON.stringify(activePage.objects));
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, currentSnapshot]);
    setDoc((prev) => ({
      ...prev,
      updatedAt: Date.now(),
      pages: prev.pages.map((p) => (p.id === activePage.id ? { ...p, objects: previous } : p))
    }));
    setSelectedIds([]);
    setEditingId(null);
  }, [undoStack, activePage.id, activePage.objects]);

  const redo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    const currentSnapshot = JSON.parse(JSON.stringify(activePage.objects));
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, currentSnapshot]);
    setDoc((prev) => ({
      ...prev,
      updatedAt: Date.now(),
      pages: prev.pages.map((p) => (p.id === activePage.id ? { ...p, objects: next } : p))
    }));
    setSelectedIds([]);
    setEditingId(null);
  }, [redoStack, activePage.id, activePage.objects]);

  const screenToWorld = useCallback(
    (clientX: number, clientY: number): Point2D => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - activePage.panX) / activePage.zoom,
        y: (clientY - rect.top - activePage.panY) / activePage.zoom
      };
    },
    [activePage.panX, activePage.panY, activePage.zoom]
  );

  const snapVal = useCallback(
    (val: number) => (doc.snapToGrid ? Math.round(val / GRID_STEP) * GRID_STEP : val),
    [doc.snapToGrid]
  );

  const selectedObjects = useMemo(
    () => activePage.objects.filter((o) => selectedIds.includes(o.id)),
    [activePage.objects, selectedIds]
  );

  const primarySelected = selectedObjects.length === 1 ? selectedObjects[0] : null;

  const expandSelectionWithGroups = useCallback(
    (ids: string[]): string[] => {
      const groupIds = new Set(
        activePage.objects.filter((o) => ids.includes(o.id) && o.groupId).map((o) => o.groupId!)
      );
      if (groupIds.size === 0) return ids;
      return activePage.objects.filter((o) => ids.includes(o.id) || (o.groupId && groupIds.has(o.groupId))).map((o) => o.id);
    },
    [activePage.objects]
  );

  // Actions: delete, duplicate, copy, paste, group, ungroup, lock, layer ordering
  const deleteSelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    const toDelete = new Set(
      activePage.objects.filter((o) => selectedIds.includes(o.id) && !o.locked).map((o) => o.id)
    );
    if (toDelete.size === 0) {
      notify('Locked', 'Unlock selected object(s) before deleting.', 'warning');
      return;
    }
    updateActivePage(
      (p) => ({
        ...p,
        objects: p.objects.filter((o) => !toDelete.has(o.id))
      }),
      true
    );
    setSelectedIds([]);
  }, [activePage.objects, selectedIds, updateActivePage]);

  const duplicateSelected = useCallback(() => {
    if (selectedObjects.length === 0) return;
    const groupMap = new Map<string, string>();
    const clones: BoardObject[] = selectedObjects.map((o) => {
      let nextGroup = o.groupId;
      if (o.groupId) {
        if (!groupMap.has(o.groupId)) groupMap.set(o.groupId, createObjId('grp'));
        nextGroup = groupMap.get(o.groupId);
      }
      return {
        ...JSON.parse(JSON.stringify(o)),
        id: createObjId(o.type),
        x: o.x + 28,
        y: o.y + 28,
        x2: typeof o.x2 === 'number' ? o.x2 + 28 : undefined,
        y2: typeof o.y2 === 'number' ? o.y2 + 28 : undefined,
        cx: typeof o.cx === 'number' ? o.cx + 28 : undefined,
        cy: typeof o.cy === 'number' ? o.cy + 28 : undefined,
        startBind: null,
        endBind: null,
        locked: false,
        groupId: nextGroup
      };
    });
    updateActivePage((p) => ({ ...p, objects: [...p.objects, ...clones] }), true);
    setSelectedIds(clones.map((c) => c.id));
  }, [selectedObjects, updateActivePage]);

  const copySelected = useCallback(() => {
    if (selectedObjects.length === 0) return;
    setClipboard(JSON.parse(JSON.stringify(selectedObjects)));
  }, [selectedObjects]);

  const pasteClipboard = useCallback(
    (atPoint?: Point2D) => {
      if (clipboard.length === 0) return;
      const minX = Math.min(...clipboard.map((c) => c.x));
      const minY = Math.min(...clipboard.map((c) => c.y));
      const dx = atPoint ? atPoint.x - minX : 32;
      const dy = atPoint ? atPoint.y - minY : 32;
      const groupMap = new Map<string, string>();
      const clones: BoardObject[] = clipboard.map((o) => {
        let nextGroup = o.groupId;
        if (o.groupId) {
          if (!groupMap.has(o.groupId)) groupMap.set(o.groupId, createObjId('grp'));
          nextGroup = groupMap.get(o.groupId);
        }
        return {
          ...JSON.parse(JSON.stringify(o)),
          id: createObjId(o.type),
          x: o.x + dx,
          y: o.y + dy,
          x2: typeof o.x2 === 'number' ? o.x2 + dx : undefined,
          y2: typeof o.y2 === 'number' ? o.y2 + dy : undefined,
          cx: typeof o.cx === 'number' ? o.cx + dx : undefined,
          cy: typeof o.cy === 'number' ? o.cy + dy : undefined,
          startBind: null,
          endBind: null,
          groupId: nextGroup
        };
      });
      updateActivePage((p) => ({ ...p, objects: [...p.objects, ...clones] }), true);
      setSelectedIds(clones.map((c) => c.id));
    },
    [clipboard, updateActivePage]
  );

  const groupSelected = useCallback(() => {
    if (selectedIds.length < 2) return;
    const gid = createObjId('grp');
    updateActivePage(
      (p) => ({
        ...p,
        objects: p.objects.map((o) => (selectedIds.includes(o.id) ? { ...o, groupId: gid } : o))
      }),
      true
    );
  }, [selectedIds, updateActivePage]);

  const ungroupSelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    updateActivePage(
      (p) => ({
        ...p,
        objects: p.objects.map((o) => (selectedIds.includes(o.id) ? { ...o, groupId: undefined } : o))
      }),
      true
    );
  }, [selectedIds, updateActivePage]);

  const toggleLockSelected = useCallback(() => {
    if (selectedObjects.length === 0) return;
    const shouldLock = selectedObjects.some((o) => !o.locked);
    updateActivePage(
      (p) => ({
        ...p,
        objects: p.objects.map((o) => (selectedIds.includes(o.id) ? { ...o, locked: shouldLock } : o))
      }),
      true
    );
  }, [selectedIds, selectedObjects, updateActivePage]);

  const reorderSelected = useCallback(
    (dir: 'front' | 'back' | 'forward' | 'backward') => {
      if (selectedIds.length === 0) return;
      updateActivePage((p) => {
        const selSet = new Set(selectedIds);
        const list = [...p.objects];
        if (dir === 'front') {
          return {
            ...p,
            objects: [...list.filter((o) => !selSet.has(o.id)), ...list.filter((o) => selSet.has(o.id))]
          };
        }
        if (dir === 'back') {
          return {
            ...p,
            objects: [...list.filter((o) => selSet.has(o.id)), ...list.filter((o) => !selSet.has(o.id))]
          };
        }
        if (dir === 'forward') {
          for (let i = list.length - 2; i >= 0; i--) {
            if (selSet.has(list[i].id) && !selSet.has(list[i + 1].id)) {
              [list[i], list[i + 1]] = [list[i + 1], list[i]];
            }
          }
          return { ...p, objects: list };
        }
        for (let i = 1; i < list.length; i++) {
          if (selSet.has(list[i].id) && !selSet.has(list[i - 1].id)) {
            [list[i], list[i - 1]] = [list[i - 1], list[i]];
          }
        }
        return { ...p, objects: list };
      }, true);
    },
    [selectedIds, updateActivePage]
  );

  const fitToScreen = useCallback(() => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const b = getPageBounds(activePage.objects);
    const bw = Math.max(200, b.maxX - b.minX);
    const bh = Math.max(200, b.maxY - b.minY);
    const zoom = Math.max(0.2, Math.min(2, Math.min((rect.width - 60) / bw, (rect.height - 60) / bh)));
    const panX = (rect.width - bw * zoom) / 2 - b.minX * zoom;
    const panY = (rect.height - bh * zoom) / 2 - b.minY * zoom;
    updateActivePage((p) => ({ ...p, zoom, panX, panY }), false);
  }, [activePage.objects, updateActivePage]);

  const setZoomLevel = useCallback(
    (nextZoom: number) => {
      const clamped = Math.max(0.15, Math.min(4, Number(nextZoom.toFixed(2))));
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) {
        updateActivePage((p) => ({ ...p, zoom: clamped }), false);
        return;
      }
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      updateActivePage((p) => {
        const scale = clamped / p.zoom;
        return {
          ...p,
          zoom: clamped,
          panX: cx - (cx - p.panX) * scale,
          panY: cy - (cy - p.panY) * scale
        };
      }, false);
    },
    [updateActivePage]
  );

  // Image insertion helper
  const insertImageDataUrl = useCallback(
    (dataUrl: string, dropWorld?: Point2D) => {
      if (!isSafeImageUrl(dataUrl)) return;
      const img = new Image();
      img.onload = () => {
        const maxW = 360;
        const ratio = img.width > maxW ? maxW / img.width : 1;
        const w = Math.max(80, Math.round(img.width * ratio));
        const h = Math.max(60, Math.round(img.height * ratio));
        const rect = canvasRef.current?.getBoundingClientRect();
        const centerWorld = dropWorld || {
          x: ((rect?.width || 700) / 2 - activePage.panX) / activePage.zoom - w / 2,
          y: ((rect?.height || 450) / 2 - activePage.panY) / activePage.zoom - h / 2
        };
        const obj: BoardObject = {
          id: createObjId('img'),
          type: 'image',
          x: snapVal(centerWorld.x),
          y: snapVal(centerWorld.y),
          width: w,
          height: h,
          fill: 'transparent',
          stroke: '#94a3b8',
          strokeWidth: 0,
          opacity: 1,
          cornerRadius: 8,
          imageData: dataUrl
        };
        updateActivePage((p) => ({ ...p, objects: [...p.objects, obj] }), true);
        setSelectedIds([obj.id]);
        setTool('select');
      };
      img.src = dataUrl;
    },
    [activePage.panX, activePage.panY, activePage.zoom, snapVal, updateActivePage]
  );

  const handleImageFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        insertImageDataUrl(reader.result, pendingImagePosRef.current || undefined);
        pendingImagePosRef.current = null;
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isScreenLockedOrAuth()) return;
      const boardRoot = rootRef.current;
      if (!boardRoot) return;
      const winEl = boardRoot.closest('.os-window') as HTMLElement | null;
      if (winEl && winEl.classList.contains('hidden')) return;

      const active = document.activeElement as HTMLElement | null;
      const focusInBoard = Boolean(active && boardRoot.contains(active));
      if (!focusInBoard) {
        if (active && active !== document.body && active.tagName !== 'HTML') return;
        if (winEl) {
          const myZ = Number(winEl.style.zIndex || 0);
          const allWins = Array.from(document.querySelectorAll('.os-window:not(.hidden)')) as HTMLElement[];
          const hasHigherWin = allWins.some((w) => w !== winEl && Number(w.style.zIndex || 0) > myZ);
          if (hasHigherWin) return;
        }
      }

      if (e.code === 'Space') setSpacePressed(true);
      const inInput =
        active &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable);
      if (inInput || editingId) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        copySelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        pasteClipboard();
        return;
      }
      if (mod && e.key.toLowerCase() === 'g' && !e.shiftKey) {
        e.preventDefault();
        groupSelected();
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        ungroupSelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedIds(activePage.objects.filter((o) => !o.hidden).map((o) => o.id));
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelected();
        return;
      }
      if (e.key === 'Escape') {
        setSelectedIds([]);
        setContextMenu(null);
        setTool('select');
        return;
      }

      if (!mod && !e.altKey) {
        const k = e.key.toLowerCase();
        const shortcutMap: Record<string, BoardTool> = {
          v: 'select',
          h: 'pan',
          p: 'pen',
          m: 'highlighter',
          e: 'eraser',
          t: 'text',
          s: 'sticky',
          r: 'rect',
          o: 'circle',
          l: 'line',
          a: 'arrow',
          f: 'frame'
        };
        if (shortcutMap[k]) setTool(shortcutMap[k]);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    activePage.objects,
    copySelected,
    deleteSelected,
    duplicateSelected,
    editingId,
    groupSelected,
    pasteClipboard,
    redo,
    undo,
    ungroupSelected
  ]);

  // Create point-clicked objects (Text, Sticky, Table, Checklist)
  const createInstantObject = useCallback(
    (clickedTool: BoardTool, pt: Point2D) => {
      const x = snapVal(pt.x);
      const y = snapVal(pt.y);
      let newObj: BoardObject | null = null;
      if (clickedTool === 'text') {
        newObj = {
          id: createObjId('txt'),
          type: 'text',
          x,
          y,
          width: 220,
          height: 56,
          fill: 'transparent',
          stroke: 'transparent',
          strokeWidth: 0,
          opacity: 1,
          cornerRadius: 6,
          text: '',
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 16,
          fontWeight: 'normal',
          fontStyle: 'normal',
          textDecoration: 'none',
          textAlign: 'left',
          textColor: isLight ? '#0f172a' : '#f8fafc'
        };
      } else if (clickedTool === 'sticky') {
        const swatch = STICKY_COLORS[stickyColorIdx % STICKY_COLORS.length];
        newObj = {
          id: createObjId('stk'),
          type: 'sticky',
          x,
          y,
          width: 190,
          height: 160,
          fill: swatch.fill,
          stroke: swatch.stroke,
          strokeWidth: 1.5,
          opacity: 1,
          cornerRadius: 8,
          text: '',
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 14,
          fontWeight: 'normal',
          textAlign: 'left',
          textColor: '#0f172a'
        };
      } else if (clickedTool === 'table') {
        newObj = {
          id: createObjId('tbl'),
          type: 'table',
          x,
          y,
          width: 360,
          height: 150,
          fill: '#ffffff',
          stroke: '#94a3b8',
          strokeWidth: 1.5,
          opacity: 1,
          cornerRadius: 8,
          textColor: '#0f172a',
          fontSize: 12,
          tableRows: [
            ['Column 1', 'Column 2', 'Column 3'],
            ['Item A', 'Details', 'Ready'],
            ['Item B', 'Details', 'Pending']
          ]
        };
      } else if (clickedTool === 'checklist') {
        newObj = {
          id: createObjId('chk'),
          type: 'checklist',
          x,
          y,
          width: 240,
          height: 185,
          fill: '#ffffff',
          stroke: '#cbd5e1',
          strokeWidth: 1.5,
          opacity: 1,
          cornerRadius: 10,
          textColor: '#0f172a',
          fontSize: 13,
          checklistTitle: 'Task Checklist',
          checklistItems: [
            { id: createObjId('i'), text: 'First task', done: true },
            { id: createObjId('i'), text: 'Second task', done: false },
            { id: createObjId('i'), text: 'Third task', done: false }
          ]
        };
      } else if (clickedTool === 'image') {
        pendingImagePosRef.current = { x, y };
        imageUploadRef.current?.click();
        return;
      }

      if (newObj) {
        updateActivePage((p) => ({ ...p, objects: [...p.objects, newObj!] }), true);
        setSelectedIds([newObj.id]);
        if (newObj.type === 'text' || newObj.type === 'sticky') {
          const createdId = newObj.id;
          editStartTsRef.current = Date.now();
          requestAnimationFrame(() => setEditingId(createdId));
        }
        setTool('select');
      }
    },
    [isLight, snapVal, stickyColorIdx, updateActivePage]
  );

  // Canvas pointer handlers
  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    setContextMenu(null);
    if (e.button === 2) return;
    const worldPt = screenToWorld(e.clientX, e.clientY);

    if (e.button === 1 || tool === 'pan' || spacePressed) {
      interactionRef.current = {
        kind: 'pan',
        startClient: { x: e.clientX, y: e.clientY },
        startPan: { x: activePage.panX, y: activePage.panY }
      };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    if (tool === 'select') {
      setEditingId(null);
      if (!e.shiftKey) setSelectedIds([]);
      interactionRef.current = {
        kind: 'marquee',
        startWorld: worldPt,
        currWorld: worldPt
      };
      setMarqueeBox({ start: worldPt, curr: worldPt });
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    if (tool === 'eraser') {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    if (tool === 'pen' || tool === 'highlighter') {
      const id = createObjId(tool);
      const snapshot = JSON.parse(JSON.stringify(activePage.objects));
      commitUndoSnapshot(snapshot);
      const strokeObj: BoardObject = {
        id,
        type: tool,
        x: worldPt.x,
        y: worldPt.y,
        width: 2,
        height: 2,
        fill: 'transparent',
        stroke: tool === 'highlighter' ? '#facc15' : penColor,
        strokeWidth: tool === 'highlighter' ? Math.max(14, penSize * 3) : penSize,
        opacity: 1,
        cornerRadius: 0,
        points: [{ x: 0, y: 0 }]
      };
      updateActivePage((p) => ({ ...p, objects: [...p.objects, strokeObj] }), false);
      interactionRef.current = { kind: 'draw-stroke', objId: id, rawPoints: [worldPt] };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    if (['text', 'sticky', 'table', 'checklist', 'image'].includes(tool)) {
      createInstantObject(tool, worldPt);
      return;
    }

    // Drag-to-create shapes & connectors
    const sx = snapVal(worldPt.x);
    const sy = snapVal(worldPt.y);
    const id = createObjId(tool);
    commitUndoSnapshot(JSON.parse(JSON.stringify(activePage.objects)));

    let startBind: ConnectorBind | null = null;
    let startPt = { x: sx, y: sy };
    if (tool === 'line' || tool === 'arrow' || tool === 'curved-arrow') {
      const near = findNearestAnchor(worldPt, activePage.objects, new Set([id]));
      if (near) {
        startBind = near.bind;
        startPt = near.point;
      }
    }

    const base: BoardObject = {
      id,
      type: tool as BoardObject['type'],
      x: startPt.x,
      y: startPt.y,
      width: 2,
      height: 2,
      fill:
        tool === 'frame'
          ? isLight
            ? 'rgba(241,245,249,0.75)'
            : 'rgba(30,41,59,0.55)'
          : tool === 'line' || tool === 'arrow' || tool === 'curved-arrow'
            ? 'transparent'
            : '#e0f2fe',
      stroke: tool === 'frame' ? '#94a3b8' : isLight ? '#1e293b' : '#38bdf8',
      strokeWidth: tool === 'frame' ? 1.5 : 2,
      opacity: 1,
      cornerRadius: tool === 'rect' || tool === 'frame' || tool === 'flowchart' ? 10 : 0,
      text: tool === 'flowchart' ? 'Process' : '',
      textColor: '#0f172a',
      fontSize: 14,
      textAlign: 'center',
      polygonSides: 6,
      flowchartVariant: tool === 'flowchart' ? flowchartVariant : undefined,
      frameTitle: tool === 'frame' ? 'Frame' : undefined,
      x2: startPt.x,
      y2: startPt.y,
      startArrow: 'none',
      endArrow: tool === 'arrow' || tool === 'curved-arrow' ? 'arrow' : 'none',
      startBind
    } as BoardObject;

    updateActivePage((p) => ({ ...p, objects: [...p.objects, base] }), false);
    interactionRef.current = { kind: 'draw-shape', objId: id, startWorld: startPt, tool };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleObjectPointerDown = (e: React.PointerEvent, obj: BoardObject) => {
    setContextMenu(null);
    if (tool === 'pan' || spacePressed || e.button === 1) return;
    e.stopPropagation();

    if (editingId === obj.id) {
      return;
    }

    if (tool === 'eraser') {
      if (obj.locked) {
        notify('Locked Object', 'Unlock this object before erasing.', 'warning');
        return;
      }
      updateActivePage((p) => ({ ...p, objects: p.objects.filter((o) => o.id !== obj.id) }), true);
      return;
    }

    if (tool !== 'select') return;

    if (e.button === 2) {
      if (!selectedIds.includes(obj.id)) {
        setSelectedIds(expandSelectionWithGroups([obj.id]));
      }
      return;
    }

    const wasAlreadySelected = selectedIds.length === 1 && selectedIds[0] === obj.id && !e.shiftKey;
    const canEditTarget =
      !obj.locked &&
      ['sticky', 'text', 'rect', 'circle', 'triangle', 'diamond', 'polygon', 'flowchart', 'frame'].includes(obj.type);

    let nextSel: string[];
    if (e.shiftKey) {
      nextSel = selectedIds.includes(obj.id)
        ? selectedIds.filter((id) => id !== obj.id)
        : expandSelectionWithGroups([...selectedIds, obj.id]);
    } else if (selectedIds.includes(obj.id)) {
      nextSel = selectedIds;
    } else {
      nextSel = expandSelectionWithGroups([obj.id]);
    }
    setSelectedIds(nextSel);

    const movable = activePage.objects.filter((o) => nextSel.includes(o.id) && !o.locked);
    if (movable.length === 0) return;

    const initialPositions: Record<
      string,
      { x: number; y: number; x2?: number; y2?: number; cx?: number; cy?: number }
    > = {};
    movable.forEach((m) => {
      initialPositions[m.id] = { x: m.x, y: m.y, x2: m.x2, y2: m.y2, cx: m.cx, cy: m.cy };
    });
    interactionRef.current = {
      kind: 'move',
      startWorld: screenToWorld(e.clientX, e.clientY),
      startClient: { x: e.clientX, y: e.clientY },
      dragStarted: false,
      wasAlreadySelected,
      targetId: obj.id,
      canEditTarget,
      snapshotObjects: JSON.parse(JSON.stringify(activePage.objects)),
      initialPositions
    };
  };

  const startResize = (e: React.PointerEvent, obj: BoardObject, handle: string) => {
    e.stopPropagation();
    if (obj.locked) return;
    commitUndoSnapshot(JSON.parse(JSON.stringify(activePage.objects)));
    interactionRef.current = {
      kind: 'resize',
      handle,
      objId: obj.id,
      startWorld: screenToWorld(e.clientX, e.clientY),
      initial: { x: obj.x, y: obj.y, width: obj.width, height: obj.height }
    };
    canvasRef.current?.setPointerCapture(e.pointerId);
  };

  const startConnectorHandle = (e: React.PointerEvent, obj: BoardObject, end: 'start' | 'end' | 'curve') => {
    e.stopPropagation();
    if (obj.locked) return;
    commitUndoSnapshot(JSON.parse(JSON.stringify(activePage.objects)));
    interactionRef.current = { kind: 'conn-handle', objId: obj.id, end };
    canvasRef.current?.setPointerCapture(e.pointerId);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent) => {
    const inter = interactionRef.current;
    if (inter.kind === 'idle') return;
    const worldPt = screenToWorld(e.clientX, e.clientY);

    if (inter.kind === 'pan') {
      const dx = e.clientX - inter.startClient.x;
      const dy = e.clientY - inter.startClient.y;
      updateActivePage((p) => ({ ...p, panX: inter.startPan.x + dx, panY: inter.startPan.y + dy }), false);
      return;
    }

    if (inter.kind === 'marquee') {
      inter.currWorld = worldPt;
      setMarqueeBox({ start: inter.startWorld, curr: worldPt });
      const minX = Math.min(inter.startWorld.x, worldPt.x);
      const maxX = Math.max(inter.startWorld.x, worldPt.x);
      const minY = Math.min(inter.startWorld.y, worldPt.y);
      const maxY = Math.max(inter.startWorld.y, worldPt.y);
      const hits = activePage.objects
        .filter((o) => {
          if (o.hidden) return false;
          const b = getObjectBBox(o, activePage.objects);
          return b.x < maxX && b.x + b.w > minX && b.y < maxY && b.y + b.h > minY;
        })
        .map((o) => o.id);
      setSelectedIds(expandSelectionWithGroups(hits));
      return;
    }

    if (inter.kind === 'move') {
      if (!inter.dragStarted) {
        if (Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) < 4) {
          return;
        }
        inter.dragStarted = true;
        commitUndoSnapshot(inter.snapshotObjects);
        try { canvasRef.current?.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        setEditingId(null);
      }
      let dx = worldPt.x - inter.startWorld.x;
      let dy = worldPt.y - inter.startWorld.y;
      if (doc.snapToGrid) {
        dx = Math.round(dx / GRID_STEP) * GRID_STEP;
        dy = Math.round(dy / GRID_STEP) * GRID_STEP;
      }

      // Alignment guides against non-moving siblings
      const movingIds = new Set(Object.keys(inter.initialPositions));
      const firstId = Object.keys(inter.initialPositions)[0];
      const firstObj = activePage.objects.find((o) => o.id === firstId);
      const newGuides: { x: number[]; y: number[] } = { x: [], y: [] };

      if (firstObj && firstObj.width > 0) {
        const init0 = inter.initialPositions[firstId];
        const candX = init0.x + dx;
        const candY = init0.y + dy;
        const candMidX = candX + firstObj.width / 2;
        const candMidY = candY + firstObj.height / 2;
        const candRight = candX + firstObj.width;
        const candBottom = candY + firstObj.height;

        for (const sib of activePage.objects) {
          if (movingIds.has(sib.id) || sib.hidden || sib.width <= 0) continue;
          const sibMidX = sib.x + sib.width / 2;
          const sibMidY = sib.y + sib.height / 2;
          const sibRight = sib.x + sib.width;
          const sibBottom = sib.y + sib.height;

          if (Math.abs(candX - sib.x) < 6) {
            dx = sib.x - init0.x;
            newGuides.x.push(sib.x);
          } else if (Math.abs(candMidX - sibMidX) < 6) {
            dx = sibMidX - firstObj.width / 2 - init0.x;
            newGuides.x.push(sibMidX);
          } else if (Math.abs(candRight - sibRight) < 6) {
            dx = sibRight - firstObj.width - init0.x;
            newGuides.x.push(sibRight);
          }

          if (Math.abs(candY - sib.y) < 6) {
            dy = sib.y - init0.y;
            newGuides.y.push(sib.y);
          } else if (Math.abs(candMidY - sibMidY) < 6) {
            dy = sibMidY - firstObj.height / 2 - init0.y;
            newGuides.y.push(sibMidY);
          } else if (Math.abs(candBottom - sibBottom) < 6) {
            dy = sibBottom - firstObj.height - init0.y;
            newGuides.y.push(sibBottom);
          }
        }
      }
      setGuides(newGuides);

      updateActivePage(
        (p) => ({
          ...p,
          objects: p.objects.map((o) => {
            const init = inter.initialPositions[o.id];
            if (!init) return o;
            return {
              ...o,
              x: init.x + dx,
              y: init.y + dy,
              x2: typeof init.x2 === 'number' ? init.x2 + dx : o.x2,
              y2: typeof init.y2 === 'number' ? init.y2 + dy : o.y2,
              cx: typeof init.cx === 'number' ? init.cx + dx : o.cx,
              cy: typeof init.cy === 'number' ? init.cy + dy : o.cy
            };
          })
        }),
        false
      );
      return;
    }

    if (inter.kind === 'resize') {
      const dx = worldPt.x - inter.startWorld.x;
      const dy = worldPt.y - inter.startWorld.y;
      const { x, y, width, height } = inter.initial;
      let nx = x;
      let ny = y;
      let nw = width;
      let nh = height;
      const h = inter.handle;
      if (h.includes('e')) nw = Math.max(24, snapVal(width + dx));
      if (h.includes('s')) nh = Math.max(24, snapVal(height + dy));
      if (h.includes('w')) {
        const right = x + width;
        nx = Math.min(right - 24, snapVal(x + dx));
        nw = right - nx;
      }
      if (h.includes('n')) {
        const bottom = y + height;
        ny = Math.min(bottom - 24, snapVal(y + dy));
        nh = bottom - ny;
      }
      updateActivePage(
        (p) => ({
          ...p,
          objects: p.objects.map((o) => (o.id === inter.objId ? { ...o, x: nx, y: ny, width: nw, height: nh } : o))
        }),
        false
      );
      return;
    }

    if (inter.kind === 'conn-handle') {
      const near = inter.end !== 'curve' ? findNearestAnchor(worldPt, activePage.objects, new Set([inter.objId])) : null;
      setSnapPreviewPt(near ? near.point : null);
      const pt = near ? near.point : { x: snapVal(worldPt.x), y: snapVal(worldPt.y) };
      updateActivePage(
        (p) => ({
          ...p,
          objects: p.objects.map((o) => {
            if (o.id !== inter.objId) return o;
            if (inter.end === 'start') {
              return { ...o, x: pt.x, y: pt.y, startBind: near ? near.bind : null };
            }
            if (inter.end === 'end') {
              return { ...o, x2: pt.x, y2: pt.y, endBind: near ? near.bind : null };
            }
            return { ...o, cx: pt.x, cy: pt.y };
          })
        }),
        false
      );
      return;
    }

    if (inter.kind === 'draw-stroke') {
      const last = inter.rawPoints[inter.rawPoints.length - 1];
      if (Math.hypot(worldPt.x - last.x, worldPt.y - last.y) < 3) return;
      inter.rawPoints.push(worldPt);
      const minX = Math.min(...inter.rawPoints.map((pt) => pt.x));
      const minY = Math.min(...inter.rawPoints.map((pt) => pt.y));
      const maxX = Math.max(...inter.rawPoints.map((pt) => pt.x));
      const maxY = Math.max(...inter.rawPoints.map((pt) => pt.y));
      const relPts = inter.rawPoints.map((pt) => ({ x: pt.x - minX, y: pt.y - minY }));
      updateActivePage(
        (p) => ({
          ...p,
          objects: p.objects.map((o) =>
            o.id === inter.objId
              ? { ...o, x: minX, y: minY, width: Math.max(8, maxX - minX), height: Math.max(8, maxY - minY), points: relPts }
              : o
          )
        }),
        false
      );
      return;
    }

    if (inter.kind === 'draw-shape') {
      const isConn = inter.tool === 'line' || inter.tool === 'arrow' || inter.tool === 'curved-arrow';
      if (isConn) {
        const near = findNearestAnchor(worldPt, activePage.objects, new Set([inter.objId]));
        setSnapPreviewPt(near ? near.point : null);
        const pt = near ? near.point : { x: snapVal(worldPt.x), y: snapVal(worldPt.y) };
        const mx = (inter.startWorld.x + pt.x) / 2;
        const my = (inter.startWorld.y + pt.y) / 2 - 44;
        updateActivePage(
          (p) => ({
            ...p,
            objects: p.objects.map((o) =>
              o.id === inter.objId ? { ...o, x2: pt.x, y2: pt.y, cx: mx, cy: my, endBind: near ? near.bind : null } : o
            )
          }),
          false
        );
      } else {
        const curX = snapVal(worldPt.x);
        const curY = snapVal(worldPt.y);
        const x = Math.min(inter.startWorld.x, curX);
        const y = Math.min(inter.startWorld.y, curY);
        const w = Math.max(20, Math.abs(curX - inter.startWorld.x));
        const h = Math.max(20, Math.abs(curY - inter.startWorld.y));
        updateActivePage(
          (p) => ({
            ...p,
            objects: p.objects.map((o) => (o.id === inter.objId ? { ...o, x, y, width: w, height: h } : o))
          }),
          false
        );
      }
    }
  };

  const handleCanvasPointerUp = () => {
    const inter = interactionRef.current;
    if (inter.kind === 'draw-shape') {
      const created = activePage.objects.find((o) => o.id === inter.objId);
      if (created) {
        const isConn = created.type === 'line' || created.type === 'arrow' || created.type === 'curved-arrow';
        if (!isConn && created.width < 28 && created.height < 28) {
          // Click-without-drag default friendly size
          updateActivePage(
            (p) => ({
              ...p,
              objects: p.objects.map((o) =>
                o.id === created.id
                  ? {
                      ...o,
                      width: created.type === 'frame' ? 320 : 150,
                      height: created.type === 'frame' ? 240 : created.type === 'diamond' ? 110 : 88
                    }
                  : o
              )
            }),
            false
          );
        } else if (isConn && Math.hypot((created.x2 || created.x) - created.x, (created.y2 || created.y) - created.y) < 16) {
          updateActivePage(
            (p) => ({
              ...p,
              objects: p.objects.map((o) =>
                o.id === created.id
                  ? { ...o, x2: created.x + 150, y2: created.y, cx: created.x + 75, cy: created.y - 45 }
                  : o
              )
            }),
            false
          );
        }
        setSelectedIds([created.id]);
        setTool('select');
      }
    } else if (inter.kind === 'draw-stroke') {
      if (inter.rawPoints.length <= 1) {
        // Ignore single tiny dot
        updateActivePage((p) => ({ ...p, objects: p.objects.filter((o) => o.id !== inter.objId) }), false);
      }
    } else if (inter.kind === 'move' && !inter.dragStarted && inter.wasAlreadySelected && inter.canEditTarget) {
      editStartTsRef.current = Date.now();
      setEditingId(inter.targetId);
    }
    interactionRef.current = { kind: 'idle' };
    setGuides({ x: [], y: [] });
    setSnapPreviewPt(null);
    setMarqueeBox(null);
  };

  const wheelHandlerRef = useRef<(e: WheelEvent) => void>(() => {});
  wheelHandlerRef.current = (e: WheelEvent) => {
    if (e.cancelable) e.preventDefault();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
      const factor = e.deltaY < 0 ? 1.09 : 0.92;
      const nextZoom = Math.max(0.15, Math.min(4, activePage.zoom * factor));
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const scale = nextZoom / activePage.zoom;
      updateActivePage(
        (p) => ({
          ...p,
          zoom: nextZoom,
          panX: mx - (mx - p.panX) * scale,
          panY: my - (my - p.panY) * scale
        }),
        false
      );
    }
  };

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => wheelHandlerRef.current(e);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Drag-and-drop image or board file onto canvas
  const handleCanvasDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const dropPt = screenToWorld(e.clientX, e.clientY);
    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') insertImageDataUrl(reader.result, dropPt);
      };
      reader.readAsDataURL(file);
    } else if (file.name.endsWith('.json') || file.name.endsWith('.mboard')) {
      file.text().then((txt) => {
        try {
          const imported = parseImportedBoardFile(txt, file.name.replace(/\.mboard(\.json)?$/, ''));
          setDoc(imported);
        } catch (err: any) {
          notify('Import Failed', err.message || 'Invalid board file.', 'error');
        }
      });
    }
  };

  // Property mutators for selected object(s)
  const updateSelectedProp = (patch: Partial<BoardObject>) => {
    if (selectedIds.length === 0) return;
    updateActivePage(
      (p) => ({
        ...p,
        objects: p.objects.map((o) => (selectedIds.includes(o.id) ? { ...o, ...patch } : o))
      }),
      true
    );
  };

  // Multi-page operations
  const addPage = () => {
    const id = createObjId('page');
    setDoc((prev) => ({
      ...prev,
      activePageId: id,
      updatedAt: Date.now(),
      pages: [
        ...prev.pages,
        { id, name: `Page ${prev.pages.length + 1}`, objects: [], panX: 40, panY: 40, zoom: 1 }
      ]
    }));
    setSelectedIds([]);
  };

  const deletePage = (pid: string) => {
    if (doc.pages.length <= 1) {
      notify('Cannot Delete', 'A board must contain at least one page.', 'warning');
      return;
    }
    setDoc((prev) => {
      const remaining = prev.pages.filter((p) => p.id !== pid);
      return {
        ...prev,
        pages: remaining,
        activePageId: prev.activePageId === pid ? remaining[0].id : prev.activePageId,
        updatedAt: Date.now()
      };
    });
    setConfirmDeletePageId(null);
    setSelectedIds([]);
  };

  // Cloud Board Management
  const saveBoardToCloud = async () => {
    const cleanName = (doc.name || 'Untitled Board').trim();
    const record: CloudProjectRecord<BoardDocument> = {
      id: doc.id,
      name: cleanName,
      appId: 'board',
      createdAt: doc.createdAt || Date.now(),
      updatedAt: Date.now(),
      data: { ...doc, name: cleanName, updatedAt: Date.now() }
    };
    const ok = await saveUserCloudProject(record, {
      folder: 'Home/Projects',
      filename: `${cleanName.replace(/[^a-z0-9_-]/gi, '_') || 'board'}.mboard.json`,
      content: JSON.stringify(record.data, null, 2),
      mime: 'application/json'
    });
    await refreshCloudBoards();
    if (!ok) {
      notify(
        'Board Saved Locally',
        `"${cleanName}" saved locally & Home/Projects (cloud sync deferred).`,
        'warning'
      );
    }
  };

  const duplicateCurrentBoard = () => {
    const cloned: BoardDocument = {
      ...JSON.parse(JSON.stringify(doc)),
      id: createObjId('board'),
      name: `${doc.name} (Copy)`,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    setDoc(cloned);
    setSelectedIds([]);
  };

  const deleteCloudBoard = async (id: string) => {
    await deleteUserCloudProject('board', id);
    await refreshCloudBoards();
    setConfirmDeleteId(null);
  };

  const applyTemplate = (tplId: string) => {
    const tpl = BOARD_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    const objects = tpl.build();
    updateActivePage((p) => ({ ...p, objects, panX: 40, panY: 30, zoom: 0.92 }), true);
    setSelectedIds([]);
    setShowTemplatesModal(false);
  };

  const handleImportBoardFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const txt = await f.text();
      const imported = parseImportedBoardFile(txt, f.name.replace(/\.mboard(\.json)?$|\.json$/i, ''));
      setDoc(imported);
      setSelectedIds([]);
    } catch (err: any) {
      notify('Import Error', err.message || 'Unsupported board file.', 'error');
    }
    e.target.value = '';
  };

  const handleExport = async (fmt: 'png' | 'svg' | 'pdf' | 'json') => {
    setShowExportMenu(false);
    const safeName = (doc.name || 'board').replace(/[^a-z0-9_-]/gi, '_') || 'board';
    try {
      if (fmt === 'png') {
        await exportBoardAsPNG(activePage, safeName, isLight);
      } else if (fmt === 'svg') {
        exportBoardAsSVG(activePage, safeName, isLight);
      } else if (fmt === 'pdf') {
        await exportBoardAsPDF(activePage, safeName, isLight);
      } else {
        const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeName}.mboard.json`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          a.remove();
          URL.revokeObjectURL(url);
        }, 1000);
      }
    } catch (e: any) {
      notify('Export Error', e.message || 'Export failed.', 'error');
    }
  };

  // Theme styles
  const chromeBg = isLight
    ? 'bg-white/92 border-slate-200 text-slate-900'
    : 'bg-slate-900/92 border-white/10 text-slate-100';
  const canvasBgColor = isLight ? '#f8fafc' : '#0b1120';
  const mutedText = isLight ? 'text-slate-500' : 'text-slate-400';

  const toolbarItems: { id: BoardTool; label: string; icon: React.ReactNode; shortcut?: string }[] = [
    { id: 'select', label: 'Select', icon: <MousePointer2 className="w-4 h-4" />, shortcut: 'V' },
    { id: 'pan', label: 'Hand / Pan', icon: <Hand className="w-4 h-4" />, shortcut: 'H' },
    { id: 'pen', label: 'Pen', icon: <Pen className="w-4 h-4" />, shortcut: 'P' },
    { id: 'highlighter', label: 'Highlighter', icon: <Highlighter className="w-4 h-4" />, shortcut: 'M' },
    { id: 'eraser', label: 'Eraser', icon: <Eraser className="w-4 h-4" />, shortcut: 'E' },
    { id: 'text', label: 'Text', icon: <Type className="w-4 h-4" />, shortcut: 'T' },
    { id: 'sticky', label: 'Sticky Note', icon: <StickyNote className="w-4 h-4" />, shortcut: 'S' },
    { id: 'rect', label: 'Rectangle', icon: <Square className="w-4 h-4" />, shortcut: 'R' },
    { id: 'circle', label: 'Circle', icon: <Circle className="w-4 h-4" />, shortcut: 'O' },
    { id: 'triangle', label: 'Triangle', icon: <Triangle className="w-4 h-4" /> },
    { id: 'diamond', label: 'Diamond', icon: <Diamond className="w-4 h-4" /> },
    { id: 'polygon', label: 'Polygon', icon: <Hexagon className="w-4 h-4" /> },
    { id: 'line', label: 'Straight Line', icon: <Minus className="w-4 h-4" />, shortcut: 'L' },
    { id: 'arrow', label: 'Arrow Connector', icon: <MoveUpRight className="w-4 h-4" />, shortcut: 'A' },
    { id: 'curved-arrow', label: 'Curved Connector', icon: <Spline className="w-4 h-4" /> },
    { id: 'image', label: 'Insert Image', icon: <ImageIcon className="w-4 h-4" /> },
    { id: 'table', label: 'Table', icon: <Table2 className="w-4 h-4" /> },
    { id: 'checklist', label: 'Checklist', icon: <CheckSquare className="w-4 h-4" /> },
    { id: 'frame', label: 'Frame', icon: <Frame className="w-4 h-4" />, shortcut: 'F' },
    { id: 'flowchart', label: 'Flowchart', icon: <Workflow className="w-4 h-4" /> }
  ];

  // Grid background style
  const scaledGrid = GRID_STEP * activePage.zoom;
  const gridStyle: React.CSSProperties =
    doc.gridMode === 'dots'
      ? {
          backgroundImage: `radial-gradient(${isLight ? '#cbd5e1' : '#334155'} 1.25px, transparent 1.25px)`,
          backgroundSize: `${scaledGrid}px ${scaledGrid}px`,
          backgroundPosition: `${activePage.panX}px ${activePage.panY}px`
        }
      : doc.gridMode === 'lines'
        ? {
            backgroundImage: `linear-gradient(to right, ${isLight ? '#e2e8f0' : '#1e293b'} 1px, transparent 1px), linear-gradient(to bottom, ${isLight ? '#e2e8f0' : '#1e293b'} 1px, transparent 1px)`,
            backgroundSize: `${scaledGrid}px ${scaledGrid}px`,
            backgroundPosition: `${activePage.panX}px ${activePage.panY}px`
          }
        : {};

  // Minimap viewport metrics
  const miniBounds = useMemo(() => {
    const b = getPageBounds(activePage.objects);
    return {
      minX: Math.min(b.minX, -200),
      minY: Math.min(b.minY, -200),
      maxX: Math.max(b.maxX, 1200),
      maxY: Math.max(b.maxY, 800)
    };
  }, [activePage.objects]);

  const handleMinimapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svgRect = e.currentTarget.getBoundingClientRect();
    const canvasRect = canvasRef.current?.getBoundingClientRect();
    if (!canvasRect) return;
    const rx = (e.clientX - svgRect.left) / svgRect.width;
    const ry = (e.clientY - svgRect.top) / svgRect.height;
    const targetWorldX = miniBounds.minX + rx * (miniBounds.maxX - miniBounds.minX);
    const targetWorldY = miniBounds.minY + ry * (miniBounds.maxY - miniBounds.minY);
    updateActivePage(
      (p) => ({
        ...p,
        panX: canvasRect.width / 2 - targetWorldX * p.zoom,
        panY: canvasRect.height / 2 - targetWorldY * p.zoom
      }),
      false
    );
  };

  return (
    <div
      ref={rootRef}
      data-board-root="true"
      className={`w-full h-full flex flex-col select-none relative overflow-hidden ${isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-950 text-slate-100'}`}
    >
      <input ref={imageUploadRef} type="file" accept="image/*" className="hidden" onChange={handleImageFileSelect} />
      <input
        ref={boardImportRef}
        type="file"
        accept=".json,.mboard"
        className="hidden"
        onChange={handleImportBoardFile}
      />

      {/* Top Floating Header Bar */}
      <div
        className={`h-11 px-3 border-b backdrop-blur-xl flex items-center justify-between gap-2 z-30 shrink-0 ${chromeBg}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {editingTitle ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setDoc((prev) => ({ ...prev, name: titleInput.trim() || 'Untitled Board' }));
                setEditingTitle(false);
              }}
              className="flex items-center gap-1"
            >
              <input
                autoFocus
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                onBlur={() => {
                  setDoc((prev) => ({ ...prev, name: titleInput.trim() || 'Untitled Board' }));
                  setEditingTitle(false);
                }}
                className={`px-2 py-0.5 text-xs font-semibold rounded border outline-none w-40 ${
                  isLight ? 'bg-white border-sky-500 text-slate-900' : 'bg-slate-800 border-sky-500 text-white'
                }`}
              />
            </form>
          ) : (
            <button
              onClick={() => setEditingTitle(true)}
              className="flex items-center gap-1.5 text-xs font-bold hover:text-sky-500 transition truncate max-w-[180px] cursor-pointer"
              title="Rename Board"
            >
              <span className="truncate">{doc.name}</span>
              <Edit3 className="w-3 h-3 opacity-60 shrink-0" />
            </button>
          )}

          <div className={`h-4 w-[1px] ${isLight ? 'bg-slate-200' : 'bg-white/10'}`} />

          <button
            onClick={undo}
            disabled={undoStack.length === 0}
            className="p-1.5 rounded-lg hover:bg-sky-500/15 disabled:opacity-30 transition cursor-pointer"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={redo}
            disabled={redoStack.length === 0}
            className="p-1.5 rounded-lg hover:bg-sky-500/15 disabled:opacity-30 transition cursor-pointer"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <button
            onClick={() => setShowTemplatesModal(true)}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-indigo-500/15 text-indigo-400 hover:bg-indigo-500/25 transition cursor-pointer"
            title="Browse 10 Board Templates"
          >
            <LayoutTemplate className="w-3.5 h-3.5" />
            <span>Templates</span>
          </button>
        </div>

        {/* Center / Right Controls */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() =>
              setDoc((p) => ({
                ...p,
                gridMode: p.gridMode === 'dots' ? 'lines' : p.gridMode === 'lines' ? 'none' : 'dots'
              }))
            }
            className={`p-1.5 rounded-lg text-xs flex items-center gap-1 transition cursor-pointer ${
              doc.gridMode !== 'none' ? 'bg-sky-500/15 text-sky-400' : 'hover:bg-white/10'
            }`}
            title={`Grid: ${doc.gridMode} (click to cycle)`}
          >
            <Grid className="w-4 h-4" />
          </button>

          <button
            onClick={() => setDoc((p) => ({ ...p, snapToGrid: !p.snapToGrid }))}
            className={`p-1.5 rounded-lg text-xs flex items-center gap-1 transition cursor-pointer ${
              doc.snapToGrid ? 'bg-sky-500 text-white' : 'hover:bg-sky-500/15'
            }`}
            title="Snap to Grid"
          >
            <Magnet className="w-4 h-4" />
          </button>

          <button
            onClick={() => setShowLayersPanel((v) => !v)}
            className={`p-1.5 rounded-lg text-xs transition cursor-pointer ${
              showLayersPanel ? 'bg-sky-500 text-white' : 'hover:bg-sky-500/15'
            }`}
            title="Layers Panel"
          >
            <Layers className="w-4 h-4" />
          </button>

          <button
            onClick={() => setShowPropsPanel((v) => !v)}
            className={`p-1.5 rounded-lg text-xs transition cursor-pointer ${
              showPropsPanel ? 'bg-sky-500 text-white' : 'hover:bg-sky-500/15'
            }`}
            title="Object Properties"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          <div className={`h-4 w-[1px] mx-0.5 ${isLight ? 'bg-slate-200' : 'bg-white/10'}`} />

          <button
            onClick={() => setShowCloudModal(true)}
            className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium hover:bg-sky-500/15 transition cursor-pointer"
            title="My Cloud Boards"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Boards</span>
          </button>

          <button
            onClick={() => {
              (window as any).CollabMgr?.openShareModal?.(
                'board',
                () => doc.name || 'Untitled Board',
                () => JSON.stringify(doc)
              );
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/35 text-emerald-500 dark:text-emerald-300 transition cursor-pointer"
            title="Live Collaboration & Share Link"
          >
            <Users className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Share</span>
          </button>

          <button
            onClick={saveBoardToCloud}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white transition cursor-pointer"
            title="Save Board to MashOS Cloud"
          >
            <Cloud className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Save</span>
          </button>

          <div className="relative">
            <button
              onClick={() => setShowExportMenu((v) => !v)}
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium border border-sky-500/30 hover:bg-sky-500/15 transition cursor-pointer"
              title="Export or Import"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Export</span>
            </button>
            {showExportMenu && (
              <div
                className={`absolute right-0 top-full mt-1 w-44 rounded-xl border shadow-2xl p-1.5 z-50 text-xs ${chromeBg}`}
              >
                <button
                  onClick={() => handleExport('png')}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 transition cursor-pointer"
                >
                  Export as PNG
                </button>
                <button
                  onClick={() => handleExport('svg')}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 transition cursor-pointer"
                >
                  Export as SVG
                </button>
                <button
                  onClick={() => handleExport('pdf')}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 transition cursor-pointer"
                >
                  Export as PDF
                </button>
                <button
                  onClick={() => handleExport('json')}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 transition cursor-pointer"
                >
                  Download .mboard.json
                </button>
                <div className={`my-1 border-t ${isLight ? 'border-slate-200' : 'border-white/10'}`} />
                <button
                  onClick={() => {
                    setShowExportMenu(false);
                    boardImportRef.current?.click();
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 flex items-center gap-2 transition cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import Board File</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Workspace Container */}
      <div className="flex-1 flex relative overflow-hidden">
        {/* Left Layers Drawer */}
        {showLayersPanel && (
          <div
            className={`w-56 border-r backdrop-blur-xl flex flex-col z-20 shrink-0 ${chromeBg}`}
          >
            <div className="p-2.5 border-b border-white/10 flex items-center justify-between text-xs font-bold">
              <span>Layers ({activePage.objects.length})</span>
              <button onClick={() => setShowLayersPanel(false)} className="p-1 hover:bg-white/10 rounded cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
              {[...activePage.objects].reverse().map((obj) => {
                const sel = selectedIds.includes(obj.id);
                return (
                  <div
                    key={obj.id}
                    onClick={() => setSelectedIds([obj.id])}
                    className={`px-2 py-1.5 rounded-lg flex items-center justify-between text-xs cursor-pointer transition ${
                      sel
                        ? 'bg-sky-600 text-white'
                        : isLight
                          ? 'hover:bg-slate-100 text-slate-700'
                          : 'hover:bg-white/10 text-slate-200'
                    }`}
                  >
                    <span className="truncate flex-1 capitalize">
                      {obj.frameTitle || obj.checklistTitle || obj.text?.slice(0, 18) || obj.type}
                    </span>
                    <div className="flex items-center gap-1 ml-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          updateActivePage(
                            (p) => ({
                              ...p,
                              objects: p.objects.map((o) => (o.id === obj.id ? { ...o, hidden: !o.hidden } : o))
                            }),
                            true
                          );
                        }}
                        className="p-0.5 opacity-75 hover:opacity-100"
                        title={obj.hidden ? 'Show' : 'Hide'}
                      >
                        {obj.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          updateActivePage(
                            (p) => ({
                              ...p,
                              objects: p.objects.map((o) => (o.id === obj.id ? { ...o, locked: !o.locked } : o))
                            }),
                            true
                          );
                        }}
                        className="p-0.5 opacity-75 hover:opacity-100"
                        title={obj.locked ? 'Unlock' : 'Lock'}
                      >
                        {obj.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      </button>
                    </div>
                  </div>
                );
              })}
              {activePage.objects.length === 0 && (
                <div className={`p-4 text-center text-xs ${mutedText}`}>Canvas is empty.</div>
              )}
            </div>
          </div>
        )}

        {/* Infinite Canvas */}
        <div
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleCanvasDrop}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setContextMenu({
              x: e.clientX,
              y: e.clientY,
              worldPt: screenToWorld(e.clientX, e.clientY)
            });
          }}
          style={{
            backgroundColor: canvasBgColor,
            ...gridStyle,
            cursor:
              tool === 'pan' || spacePressed
                ? 'grab'
                : tool === 'select'
                  ? 'default'
                  : 'crosshair'
          }}
          className="flex-1 relative overflow-hidden touch-none"
        >
          {/* Floating Left Vertical Essential Toolbar (20 tools) */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className={`absolute left-2.5 top-2.5 bottom-14 w-11 rounded-2xl border shadow-xl backdrop-blur-xl z-20 flex flex-col items-center py-1.5 gap-0.5 overflow-y-auto no-scrollbar ${chromeBg}`}
          >
            {toolbarItems.map((item) => {
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    if (item.id === 'image') {
                      pendingImagePosRef.current = null;
                      imageUploadRef.current?.click();
                      return;
                    }
                    if (item.id === 'flowchart') {
                      setShowFlowchartMenu((v) => (tool === 'flowchart' ? !v : true));
                    } else {
                      setShowFlowchartMenu(false);
                    }
                    setTool(item.id);
                  }}
                  title={`${item.label}${item.shortcut ? ` (${item.shortcut})` : ''}`}
                  className={`w-8 h-8 shrink-0 rounded-xl flex items-center justify-center transition cursor-pointer ${
                    active
                      ? 'bg-sky-600 text-white shadow-md'
                      : isLight
                        ? 'text-slate-600 hover:bg-slate-100'
                        : 'text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {item.icon}
                </button>
              );
            })}
          </div>

          {/* Flowchart Variant Sub-Palette */}
          {tool === 'flowchart' && showFlowchartMenu && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className={`absolute left-16 bottom-16 w-48 rounded-2xl border shadow-2xl p-2 z-30 backdrop-blur-xl ${chromeBg}`}
            >
              <div className="text-[11px] font-bold px-2 py-1 opacity-75">Flowchart Shapes</div>
              <div className="grid grid-cols-2 gap-1 mt-1">
                {FLOWCHART_VARIANTS.map((fv) => (
                  <button
                    key={fv.id}
                    onClick={() => {
                      setFlowchartVariant(fv.id);
                      setShowFlowchartMenu(false);
                    }}
                    className={`px-2 py-1.5 rounded-lg text-[11px] font-medium text-left transition cursor-pointer ${
                      flowchartVariant === fv.id
                        ? 'bg-sky-600 text-white'
                        : isLight
                          ? 'hover:bg-slate-100'
                          : 'hover:bg-white/10'
                    }`}
                  >
                    {fv.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* World Transform Layer */}
          <div
            style={{
              transform: `translate(${activePage.panX}px, ${activePage.panY}px) scale(${activePage.zoom})`,
              transformOrigin: '0 0'
            }}
            className="absolute top-0 left-0 pointer-events-none"
          >
            {/* World SVG Layer (Shapes, Connectors, Freehand Strokes, Alignment Guides) */}
            <svg
              width="1"
              height="1"
              overflow="visible"
              className="absolute top-0 left-0 pointer-events-none"
            >
              <defs>
                {Array.from(
                  new Set([
                    '#0f172a',
                    '#1e293b',
                    '#334155',
                    '#475569',
                    '#38bdf8',
                    ...activePage.objects.map((o) => o.stroke || '#334155')
                  ])
                ).map((col) => {
                  const cid = col.replace(/[^a-zA-Z0-9]/g, '');
                  return (
                    <React.Fragment key={cid}>
                      <marker
                        id={`m-arrow-${cid}`}
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={col} />
                      </marker>
                      <marker id={`m-dot-${cid}`} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5">
                        <circle cx="5" cy="5" r="3.5" fill={col} />
                      </marker>
                    </React.Fragment>
                  );
                })}
              </defs>

              {/* Render SVG-based objects: pen, highlighter, line, arrow, curved-arrow, triangle, diamond, polygon, flowchart SVG variants */}
              {activePage.objects.map((obj) => {
                if (obj.hidden) return null;
                if (obj.type === 'pen' || obj.type === 'highlighter') {
                  const pts = (obj.points || []).map((p) => `${obj.x + p.x},${obj.y + p.y}`).join(' ');
                  const op = obj.type === 'highlighter' ? Math.min(0.42, obj.opacity * 0.42) : obj.opacity;
                  return (
                    <polyline
                      key={obj.id}
                      points={pts}
                      fill="none"
                      stroke={obj.stroke}
                      strokeWidth={obj.strokeWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={op}
                      className="pointer-events-stroke cursor-pointer"
                      onPointerDown={(e) => handleObjectPointerDown(e, obj)}
                    />
                  );
                }

                if (obj.type === 'line' || obj.type === 'arrow' || obj.type === 'curved-arrow') {
                  const { x1, y1, x2, y2, cx, cy } = resolveConnectorEndpoints(obj, activePage.objects);
                  const cid = (obj.stroke || '#334155').replace(/[^a-zA-Z0-9]/g, '');
                  const mStart =
                    obj.startArrow === 'arrow'
                      ? `url(#m-arrow-${cid})`
                      : obj.startArrow === 'dot'
                        ? `url(#m-dot-${cid})`
                        : undefined;
                  const mEnd =
                    obj.endArrow === 'arrow'
                      ? `url(#m-arrow-${cid})`
                      : obj.endArrow === 'dot'
                        ? `url(#m-dot-${cid})`
                        : undefined;
                  const isSel = selectedIds.includes(obj.id);
                  return (
                    <g key={obj.id} opacity={obj.opacity} className="pointer-events-auto cursor-pointer">
                      {obj.type === 'curved-arrow' ? (
                        <>
                          <path
                            d={`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`}
                            fill="none"
                            stroke="transparent"
                            strokeWidth={16}
                            onPointerDown={(e) => handleObjectPointerDown(e, obj)}
                          />
                          <path
                            d={`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`}
                            fill="none"
                            stroke={obj.stroke}
                            strokeWidth={obj.strokeWidth}
                            markerStart={mStart}
                            markerEnd={mEnd}
                            onPointerDown={(e) => handleObjectPointerDown(e, obj)}
                          />
                        </>
                      ) : (
                        <>
                          <line
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            stroke="transparent"
                            strokeWidth={16}
                            onPointerDown={(e) => handleObjectPointerDown(e, obj)}
                          />
                          <line
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            stroke={obj.stroke}
                            strokeWidth={obj.strokeWidth}
                            markerStart={mStart}
                            markerEnd={mEnd}
                            onPointerDown={(e) => handleObjectPointerDown(e, obj)}
                          />
                        </>
                      )}
                      {isSel && !obj.locked && (
                        <>
                          <circle
                            cx={x1}
                            cy={y1}
                            r={6 / activePage.zoom}
                            fill="#0284c7"
                            stroke="#ffffff"
                            strokeWidth={1.5 / activePage.zoom}
                            className="cursor-grab"
                            onPointerDown={(e) => startConnectorHandle(e, obj, 'start')}
                          />
                          <circle
                            cx={x2}
                            cy={y2}
                            r={6 / activePage.zoom}
                            fill="#0284c7"
                            stroke="#ffffff"
                            strokeWidth={1.5 / activePage.zoom}
                            className="cursor-grab"
                            onPointerDown={(e) => startConnectorHandle(e, obj, 'end')}
                          />
                          {obj.type === 'curved-arrow' && (
                            <circle
                              cx={cx}
                              cy={cy}
                              r={5.5 / activePage.zoom}
                              fill="#f59e0b"
                              stroke="#ffffff"
                              strokeWidth={1.5 / activePage.zoom}
                              className="cursor-grab"
                              onPointerDown={(e) => startConnectorHandle(e, obj, 'curve')}
                            />
                          )}
                        </>
                      )}
                    </g>
                  );
                }

                if (obj.type === 'triangle') {
                  const pts = `${obj.x + obj.width / 2},${obj.y} ${obj.x + obj.width},${obj.y + obj.height} ${obj.x},${obj.y + obj.height}`;
                  return (
                    <polygon
                      key={obj.id}
                      points={pts}
                      fill={obj.fill}
                      stroke={obj.stroke}
                      strokeWidth={obj.strokeWidth}
                      opacity={obj.opacity}
                      className="pointer-events-auto cursor-move"
                      onPointerDown={(e) => handleObjectPointerDown(e, obj)}
                    />
                  );
                }

                if (obj.type === 'diamond' || (obj.type === 'flowchart' && obj.flowchartVariant === 'decision')) {
                  const mx = obj.x + obj.width / 2;
                  const my = obj.y + obj.height / 2;
                  const pts = `${mx},${obj.y} ${obj.x + obj.width},${my} ${mx},${obj.y + obj.height} ${obj.x},${my}`;
                  return (
                    <polygon
                      key={obj.id}
                      points={pts}
                      fill={obj.fill}
                      stroke={obj.stroke}
                      strokeWidth={obj.strokeWidth}
                      opacity={obj.opacity}
                      className="pointer-events-auto cursor-move"
                      onPointerDown={(e) => handleObjectPointerDown(e, obj)}
                    />
                  );
                }

                if (obj.type === 'polygon') {
                  return (
                    <polygon
                      key={obj.id}
                      points={getPolygonPoints(obj.x, obj.y, obj.width, obj.height, obj.polygonSides || 6)}
                      fill={obj.fill}
                      stroke={obj.stroke}
                      strokeWidth={obj.strokeWidth}
                      opacity={obj.opacity}
                      className="pointer-events-auto cursor-move"
                      onPointerDown={(e) => handleObjectPointerDown(e, obj)}
                    />
                  );
                }

                if (obj.type === 'flowchart' && obj.flowchartVariant === 'io') {
                  const skew = Math.min(24, obj.width * 0.14);
                  const pts = `${obj.x + skew},${obj.y} ${obj.x + obj.width},${obj.y} ${obj.x + obj.width - skew},${obj.y + obj.height} ${obj.x},${obj.y + obj.height}`;
                  return (
                    <polygon
                      key={obj.id}
                      points={pts}
                      fill={obj.fill}
                      stroke={obj.stroke}
                      strokeWidth={obj.strokeWidth}
                      opacity={obj.opacity}
                      className="pointer-events-auto cursor-move"
                      onPointerDown={(e) => handleObjectPointerDown(e, obj)}
                    />
                  );
                }

                if (obj.type === 'flowchart' && obj.flowchartVariant === 'database') {
                  const rx = obj.width / 2;
                  const ry = Math.min(14, obj.height * 0.22);
                  return (
                    <g
                      key={obj.id}
                      opacity={obj.opacity}
                      className="pointer-events-auto cursor-move"
                      onPointerDown={(e) => handleObjectPointerDown(e, obj)}
                    >
                      <path
                        d={`M ${obj.x} ${obj.y + ry} L ${obj.x} ${obj.y + obj.height - ry} A ${rx} ${ry} 0 0 0 ${obj.x + obj.width} ${obj.y + obj.height - ry} L ${obj.x + obj.width} ${obj.y + ry} Z`}
                        fill={obj.fill}
                        stroke={obj.stroke}
                        strokeWidth={obj.strokeWidth}
                      />
                      <ellipse
                        cx={obj.x + rx}
                        cy={obj.y + ry}
                        rx={rx}
                        ry={ry}
                        fill={obj.fill}
                        stroke={obj.stroke}
                        strokeWidth={obj.strokeWidth}
                      />
                    </g>
                  );
                }

                return null;
              })}

              {/* Snap preview anchor indicator */}
              {snapPreviewPt && (
                <circle
                  cx={snapPreviewPt.x}
                  cy={snapPreviewPt.y}
                  r={7 / activePage.zoom}
                  fill="#10b981"
                  stroke="#ffffff"
                  strokeWidth={2 / activePage.zoom}
                />
              )}

              {/* Alignment Snap Guides */}
              {guides.x.map((gx, i) => (
                <line
                  key={`gx-${i}`}
                  x1={gx}
                  y1={-5000}
                  x2={gx}
                  y2={5000}
                  stroke="#ec4899"
                  strokeWidth={1 / activePage.zoom}
                  strokeDasharray={`${4 / activePage.zoom}`}
                />
              ))}
              {guides.y.map((gy, i) => (
                <line
                  key={`gy-${i}`}
                  x1={-5000}
                  y1={gy}
                  x2={5000}
                  y2={gy}
                  stroke="#ec4899"
                  strokeWidth={1 / activePage.zoom}
                  strokeDasharray={`${4 / activePage.zoom}`}
                />
              ))}
            </svg>

            {/* HTML / Interactive Object Layer */}
            {activePage.objects.map((obj) => {
              if (obj.hidden) return null;
              const isConn = obj.type === 'line' || obj.type === 'arrow' || obj.type === 'curved-arrow';
              const isSvgOnly =
                obj.type === 'pen' || obj.type === 'highlighter' || isConn;
              if (isSvgOnly) return null;

              const isSelected = selectedIds.includes(obj.id);
              const isEditing = editingId === obj.id;
              const isSvgBacked =
                obj.type === 'triangle' ||
                obj.type === 'diamond' ||
                obj.type === 'polygon' ||
                (obj.type === 'flowchart' &&
                  ['decision', 'io', 'database'].includes(obj.flowchartVariant || ''));

              const borderRad =
                obj.type === 'circle'
                  ? '9999px'
                  : obj.type === 'flowchart' && obj.flowchartVariant === 'terminator'
                    ? `${obj.height / 2}px`
                    : `${obj.cornerRadius || 0}px`;

              return (
                <div
                  key={obj.id}
                  onPointerDown={(e) => handleObjectPointerDown(e, obj)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (!obj.locked) {
                      editStartTsRef.current = Date.now();
                      setEditingId(obj.id);
                    }
                  }}
                  style={{
                    left: obj.x,
                    top: obj.y,
                    width: obj.width,
                    height: obj.height,
                    opacity: obj.opacity,
                    backgroundColor: isSvgBacked ? 'transparent' : obj.fill,
                    borderColor: isSvgBacked ? 'transparent' : obj.stroke,
                    borderWidth: isSvgBacked ? 0 : obj.strokeWidth,
                    borderStyle: 'solid',
                    borderRadius: borderRad,
                    zIndex: obj.type === 'frame' ? 0 : 2
                  }}
                  className={`absolute pointer-events-auto box-border ${
                    obj.type === 'sticky' ? 'shadow-md' : ''
                  } ${isSelected ? 'ring-2 ring-sky-500 ring-offset-1 ring-offset-transparent' : ''}`}
                >
                  {/* Frame Header */}
                  {obj.type === 'frame' && (
                    <div className="px-3 py-1.5 border-b border-black/10 flex items-center justify-between">
                      {isEditing ? (
                        <input
                          autoFocus
                          value={obj.frameTitle || ''}
                          onChange={(e) =>
                            updateActivePage(
                              (p) => ({
                                ...p,
                                objects: p.objects.map((o) =>
                                  o.id === obj.id ? { ...o, frameTitle: e.target.value } : o
                                )
                              }),
                              false
                            )
                          }
                          onBlur={() => {
                            if (Date.now() - editStartTsRef.current < 250) return;
                            setEditingId(null);
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="bg-transparent text-xs font-bold outline-none w-full text-slate-700 select-text cursor-text"
                        />
                      ) : (
                        <span className="text-xs font-bold text-slate-600 truncate">
                          {obj.frameTitle || 'Frame'}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Image */}
                  {obj.type === 'image' && obj.imageData && (
                    <img
                      src={obj.imageData}
                      alt="Board graphic"
                      draggable={false}
                      className="w-full h-full object-contain pointer-events-none rounded-[inherit]"
                    />
                  )}

                  {/* Table */}
                  {obj.type === 'table' && obj.tableRows && (
                    <div className="w-full h-full overflow-hidden rounded-[inherit] flex flex-col bg-white text-slate-900">
                      <table className="w-full h-full border-collapse table-fixed">
                        <tbody>
                          {obj.tableRows.map((row, rIdx) => (
                            <tr key={rIdx} className={rIdx === 0 ? 'bg-slate-100 font-bold' : ''}>
                              {row.map((cell, cIdx) => (
                                <td key={cIdx} className="border border-slate-300 p-1 align-middle">
                                  <input
                                    value={cell}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      updateActivePage(
                                        (p) => ({
                                          ...p,
                                          objects: p.objects.map((o) => {
                                            if (o.id !== obj.id || !o.tableRows) return o;
                                            const copy = o.tableRows.map((r) => [...r]);
                                            copy[rIdx][cIdx] = val;
                                            return { ...o, tableRows: copy };
                                          })
                                        }),
                                        false
                                      );
                                    }}
                                    style={{ fontSize: obj.fontSize || 12 }}
                                    className="w-full bg-transparent outline-none truncate text-slate-900"
                                  />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Checklist */}
                  {obj.type === 'checklist' && obj.checklistItems && (
                    <div className="w-full h-full p-2.5 flex flex-col gap-1.5 overflow-y-auto text-slate-900">
                      <input
                        value={obj.checklistTitle || 'Checklist'}
                        onPointerDown={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const v = e.target.value;
                          updateActivePage(
                            (p) => ({
                              ...p,
                              objects: p.objects.map((o) =>
                                o.id === obj.id ? { ...o, checklistTitle: v } : o
                              )
                            }),
                            false
                          );
                        }}
                        className="font-bold text-xs bg-transparent outline-none border-b border-slate-200 pb-1 text-slate-900"
                      />
                      {obj.checklistItems.map((item) => (
                        <div key={item.id} className="flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={item.done}
                            onPointerDown={(e) => e.stopPropagation()}
                            onChange={() => {
                              updateActivePage(
                                (p) => ({
                                  ...p,
                                  objects: p.objects.map((o) =>
                                    o.id === obj.id && o.checklistItems
                                      ? {
                                          ...o,
                                          checklistItems: o.checklistItems.map((it) =>
                                            it.id === item.id ? { ...it, done: !it.done } : it
                                          )
                                        }
                                      : o
                                  )
                                }),
                                true
                              );
                            }}
                            className="cursor-pointer accent-sky-600"
                          />
                          <input
                            value={item.text}
                            onPointerDown={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const v = e.target.value;
                              updateActivePage(
                                (p) => ({
                                  ...p,
                                  objects: p.objects.map((o) =>
                                    o.id === obj.id && o.checklistItems
                                      ? {
                                          ...o,
                                          checklistItems: o.checklistItems.map((it) =>
                                            it.id === item.id ? { ...it, text: v } : it
                                          )
                                        }
                                      : o
                                  )
                                }),
                                false
                              );
                            }}
                            className={`flex-1 bg-transparent outline-none text-xs ${
                              item.done ? 'line-through text-slate-400' : 'text-slate-800'
                            }`}
                          />
                        </div>
                      ))}
                      <button
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => {
                          updateActivePage(
                            (p) => ({
                              ...p,
                              objects: p.objects.map((o) =>
                                o.id === obj.id
                                  ? {
                                      ...o,
                                      checklistItems: [
                                        ...(o.checklistItems || []),
                                        { id: createObjId('ci'), text: 'New task', done: false }
                                      ]
                                    }
                                  : o
                              )
                            }),
                            true
                          );
                        }}
                        className="text-[11px] text-sky-600 hover:text-sky-700 font-semibold text-left mt-auto cursor-pointer"
                      >
                        + Add item
                      </button>
                    </div>
                  )}

                  {/* Text / Shape / Sticky Text Content */}
                  {!['frame', 'image', 'table', 'checklist'].includes(obj.type) && (
                    <div
                      className={`w-full h-full flex ${
                        obj.type === 'sticky' || obj.type === 'text'
                          ? 'items-start justify-start p-3 overflow-y-auto'
                          : 'items-center justify-center p-2'
                      }`}
                    >
                      {isEditing ? (
                        <textarea
                          ref={editTextareaRef}
                          autoFocus
                          value={obj.text || ''}
                          placeholder={
                            obj.type === 'sticky'
                              ? 'Write a sticky note...'
                              : obj.type === 'text'
                                ? 'Type text...'
                                : 'Type label...'
                          }
                          onPointerDown={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Escape') {
                              e.preventDefault();
                              setEditingId(null);
                            }
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateActivePage(
                              (p) => ({
                                ...p,
                                objects: p.objects.map((o) => (o.id === obj.id ? { ...o, text: val } : o))
                              }),
                              false
                            );
                          }}
                          onBlur={() => {
                            if (Date.now() - editStartTsRef.current < 250) {
                              requestAnimationFrame(() => editTextareaRef.current?.focus());
                              return;
                            }
                            setEditingId(null);
                          }}
                          style={{
                            fontFamily: obj.fontFamily || 'Inter, sans-serif',
                            fontSize: obj.fontSize || 14,
                            fontWeight: obj.fontWeight || 'normal',
                            fontStyle: obj.fontStyle || 'normal',
                            textDecoration: obj.textDecoration || 'none',
                            textAlign: obj.textAlign || (obj.type === 'sticky' || obj.type === 'text' ? 'left' : 'center'),
                            color: obj.textColor || '#0f172a'
                          }}
                          className="w-full h-full bg-transparent outline-none resize-none leading-snug select-text cursor-text"
                        />
                      ) : (
                        <div
                          style={{
                            fontFamily: obj.fontFamily || 'Inter, sans-serif',
                            fontSize: obj.fontSize || 14,
                            fontWeight: obj.fontWeight || 'normal',
                            fontStyle: obj.fontStyle || 'normal',
                            textDecoration: obj.textDecoration || 'none',
                            textAlign: obj.textAlign || (obj.type === 'sticky' || obj.type === 'text' ? 'left' : 'center'),
                            color: obj.textColor || '#0f172a'
                          }}
                          className="w-full whitespace-pre-wrap break-words leading-snug pointer-events-none"
                        >
                          {obj.text ? (
                            obj.text
                          ) : obj.type === 'sticky' || obj.type === 'text' ? (
                            <span className="opacity-45 italic text-xs">
                              {obj.type === 'sticky' ? 'Click or double-click to write...' : 'Double-click to type...'}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Lock indicator */}
                  {obj.locked && isSelected && (
                    <div className="absolute -top-6 left-0 bg-amber-500 text-slate-950 px-1.5 py-0.5 rounded text-[10px] font-bold flex items-center gap-1">
                      <Lock className="w-2.5 h-2.5" /> Locked
                    </div>
                  )}

                  {/* 8 Resize Handles */}
                  {isSelected && !obj.locked && !isEditing && (
                    <>
                      {['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((h) => {
                        const posClass: Record<string, string> = {
                          nw: '-top-1.5 -left-1.5 cursor-nwse-resize',
                          n: '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize',
                          ne: '-top-1.5 -right-1.5 cursor-nesw-resize',
                          e: 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize',
                          se: '-bottom-1.5 -right-1.5 cursor-nwse-resize',
                          s: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize',
                          sw: '-bottom-1.5 -left-1.5 cursor-nesw-resize',
                          w: 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize'
                        };
                        return (
                          <div
                            key={h}
                            onPointerDown={(e) => startResize(e, obj, h)}
                            className={`absolute w-2.5 h-2.5 rounded-sm bg-white border-2 border-sky-600 ${posClass[h]}`}
                          />
                        );
                      })}
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* Marquee selection box in screen coordinates */}
          {marqueeBox && (
            <div
              style={{
                left:
                  Math.min(marqueeBox.start.x, marqueeBox.curr.x) * activePage.zoom +
                  activePage.panX,
                top:
                  Math.min(marqueeBox.start.y, marqueeBox.curr.y) * activePage.zoom +
                  activePage.panY,
                width:
                  Math.abs(marqueeBox.curr.x - marqueeBox.start.x) * activePage.zoom,
                height:
                  Math.abs(marqueeBox.curr.y - marqueeBox.start.y) * activePage.zoom
              }}
              className="absolute border border-sky-500 bg-sky-500/15 pointer-events-none z-10"
            />
          )}

          {/* Contextual Pen / Sticky Quick-Settings Chip when Pen/Highlighter/Sticky is active */}
          {(tool === 'pen' || tool === 'highlighter' || tool === 'sticky') && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className={`absolute top-2.5 left-16 px-2.5 py-1.5 rounded-xl border shadow-lg backdrop-blur-xl z-20 flex items-center gap-2 text-xs ${chromeBg}`}
            >
              {tool === 'sticky' ? (
                <>
                  <span className="font-semibold opacity-75">Sticky Color:</span>
                  {STICKY_COLORS.map((c, idx) => (
                    <button
                      key={c.name}
                      onClick={() => setStickyColorIdx(idx)}
                      style={{ backgroundColor: c.fill }}
                      className={`w-5 h-5 rounded-full border cursor-pointer ${
                        stickyColorIdx === idx ? 'ring-2 ring-sky-500 scale-110' : 'border-slate-400'
                      }`}
                      title={c.name}
                    />
                  ))}
                </>
              ) : (
                <>
                  <span className="font-semibold opacity-75">
                    {tool === 'highlighter' ? 'Highlight' : 'Ink'}:
                  </span>
                  {['#0f172a', '#ef4444', '#0284c7', '#16a34a', '#a855f7', '#ffffff'].map((c) => (
                    <button
                      key={c}
                      onClick={() => setPenColor(c)}
                      style={{ backgroundColor: c }}
                      className={`w-4 h-4 rounded-full border cursor-pointer ${
                        penColor === c ? 'ring-2 ring-sky-500 scale-110' : 'border-slate-400'
                      }`}
                    />
                  ))}
                  <input
                    type="range"
                    min={1}
                    max={14}
                    value={penSize}
                    onChange={(e) => setPenSize(Number(e.target.value))}
                    className="w-16 accent-sky-500 cursor-pointer"
                  />
                  <span className="font-mono text-[10px]">{penSize}px</span>
                </>
              )}
            </div>
          )}

          {/* Bottom-Left Multi-Page Tabs */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className={`absolute bottom-2.5 left-2.5 max-w-[calc(100%-17rem)] px-1.5 py-1 rounded-xl border shadow-lg backdrop-blur-xl z-20 flex items-center gap-1 overflow-x-auto no-scrollbar ${chromeBg}`}
          >
            {doc.pages.map((pg) => {
              const isActive = pg.id === activePage.id;
              return (
                <div
                  key={pg.id}
                  onClick={() => {
                    setDoc((prev) => ({ ...prev, activePageId: pg.id }));
                    setSelectedIds([]);
                  }}
                  onDoubleClick={() => {
                    setRenamingPageId(pg.id);
                    setPageNameInput(pg.name);
                  }}
                  className={`px-2 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer shrink-0 transition ${
                    isActive
                      ? 'bg-sky-600 text-white'
                      : isLight
                        ? 'hover:bg-slate-100 text-slate-700'
                        : 'hover:bg-white/10 text-slate-300'
                  }`}
                >
                  {renamingPageId === pg.id ? (
                    <input
                      autoFocus
                      value={pageNameInput}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setPageNameInput(e.target.value)}
                      onBlur={() => {
                        setDoc((prev) => ({
                          ...prev,
                          pages: prev.pages.map((p) =>
                            p.id === pg.id ? { ...p, name: pageNameInput.trim() || p.name } : p
                          )
                        }));
                        setRenamingPageId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      }}
                      className="w-20 bg-white text-slate-900 rounded px-1 text-xs outline-none"
                    />
                  ) : (
                    <span>{pg.name}</span>
                  )}
                  {doc.pages.length > 1 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeletePageId(pg.id);
                      }}
                      className="opacity-70 hover:opacity-100"
                      title="Delete Page"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
            <button
              onClick={addPage}
              className="p-1 rounded-lg hover:bg-sky-500/20 text-sky-400 cursor-pointer shrink-0"
              title="Add Page"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Bottom-Right Zoom & Minimap Cluster */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-2.5 right-2.5 flex flex-col items-end gap-2 z-20"
          >
            {/* Interactive Minimap */}
            <div
              className={`hidden sm:block w-36 h-24 rounded-xl border shadow-xl overflow-hidden backdrop-blur-xl ${chromeBg}`}
              title="Minimap — Click anywhere to jump"
            >
              <svg
                viewBox={`${miniBounds.minX} ${miniBounds.minY} ${miniBounds.maxX - miniBounds.minX} ${miniBounds.maxY - miniBounds.minY}`}
                onClick={handleMinimapClick}
                className="w-full h-full cursor-pointer"
              >
                {activePage.objects.map((o) => {
                  if (o.hidden) return null;
                  const b = getObjectBBox(o, activePage.objects);
                  return (
                    <rect
                      key={o.id}
                      x={b.x}
                      y={b.y}
                      width={b.w}
                      height={b.h}
                      fill={o.fill && o.fill !== 'transparent' ? o.fill : o.stroke || '#38bdf8'}
                      opacity={0.75}
                    />
                  );
                })}
                {canvasRef.current && (
                  <rect
                    x={-activePage.panX / activePage.zoom}
                    y={-activePage.panY / activePage.zoom}
                    width={canvasRef.current.clientWidth / activePage.zoom}
                    height={canvasRef.current.clientHeight / activePage.zoom}
                    fill="rgba(56, 189, 248, 0.12)"
                    stroke="#0ea5e9"
                    strokeWidth={Math.max(8, (miniBounds.maxX - miniBounds.minX) * 0.012)}
                  />
                )}
              </svg>
            </div>

            {/* Zoom Bar */}
            <div className={`px-2 py-1 rounded-xl border shadow-lg backdrop-blur-xl flex items-center gap-1 text-xs ${chromeBg}`}>
              <button
                onClick={() => setZoomLevel(activePage.zoom - 0.15)}
                className="p-1 rounded hover:bg-sky-500/15 cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setZoomLevel(1)}
                className="px-1.5 font-mono text-[11px] font-bold hover:text-sky-400 cursor-pointer"
                title="Reset to 100%"
              >
                {Math.round(activePage.zoom * 100)}%
              </button>
              <button
                onClick={() => setZoomLevel(activePage.zoom + 0.15)}
                className="p-1 rounded hover:bg-sky-500/15 cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <div className={`h-3.5 w-[1px] mx-0.5 ${isLight ? 'bg-slate-200' : 'bg-white/10'}`} />
              <button
                onClick={fitToScreen}
                className="p-1 rounded hover:bg-sky-500/15 cursor-pointer"
                title="Fit to Screen"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Right Contextual Properties Inspector Panel */}
        {showPropsPanel && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className={`w-64 border-l backdrop-blur-xl flex flex-col z-20 shrink-0 overflow-y-auto ${chromeBg}`}
          >
            <div className="p-2.5 border-b border-white/10 flex items-center justify-between text-xs font-bold">
              <span>
                {selectedObjects.length === 0
                  ? 'Board Inspector'
                  : selectedObjects.length === 1
                    ? `Properties (${primarySelected?.type})`
                    : `${selectedObjects.length} Objects Selected`}
              </span>
              <button onClick={() => setShowPropsPanel(false)} className="p-1 hover:bg-white/10 rounded cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {selectedObjects.length === 0 ? (
              <div className="p-3 space-y-3 text-xs">
                <p className={mutedText}>
                  Select any shape, connector, sticky note, text box, table, or checklist to edit styling, alignment, and behavior.
                </p>
                <div className="space-y-1.5">
                  <button
                    onClick={() => setShowTemplatesModal(true)}
                    className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Load Template (10)</span>
                  </button>
                  <button
                    onClick={duplicateCurrentBoard}
                    className="w-full py-1.5 px-3 rounded-xl border border-sky-500/30 hover:bg-sky-500/10 font-medium cursor-pointer"
                  >
                    Duplicate Board
                  </button>
                </div>
                <div className={`pt-3 border-t text-[11px] space-y-1 ${isLight ? 'border-slate-200 text-slate-500' : 'border-white/10 text-slate-400'}`}>
                  <div className="font-bold">Shortcuts</div>
                  <div>V: Select · H: Pan · P: Pen</div>
                  <div>S: Sticky · T: Text · R/O: Shape</div>
                  <div>Ctrl+Z/Y: Undo/Redo · Ctrl+D: Dup</div>
                  <div>Ctrl+G / Ctrl+Shift+G: Group</div>
                  <div>Space+Drag or Middle Click: Pan</div>
                </div>
              </div>
            ) : (
              <div className="p-3 space-y-3.5 text-xs">
                {/* Quick Actions */}
                <div className="grid grid-cols-4 gap-1">
                  <button onClick={duplicateSelected} className="p-1.5 rounded-lg border border-white/10 hover:bg-sky-500/15 flex items-center justify-center cursor-pointer" title="Duplicate (Ctrl+D)">
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={toggleLockSelected} className="p-1.5 rounded-lg border border-white/10 hover:bg-sky-500/15 flex items-center justify-center cursor-pointer" title="Lock / Unlock">
                    {selectedObjects.some((o) => o.locked) ? <Lock className="w-3.5 h-3.5 text-amber-400" /> : <Unlock className="w-3.5 h-3.5" />}
                  </button>
                  {selectedObjects.length > 1 ? (
                    <button onClick={groupSelected} className="p-1.5 rounded-lg border border-white/10 hover:bg-sky-500/15 flex items-center justify-center cursor-pointer" title="Group (Ctrl+G)">
                      <Group className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <button onClick={ungroupSelected} className="p-1.5 rounded-lg border border-white/10 hover:bg-sky-500/15 flex items-center justify-center cursor-pointer" title="Ungroup (Ctrl+Shift+G)">
                      <Ungroup className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button onClick={deleteSelected} className="p-1.5 rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 flex items-center justify-center cursor-pointer" title="Delete (Del)">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Layer Ordering */}
                <div>
                  <div className="font-semibold mb-1 opacity-75">Layer Order</div>
                  <div className="grid grid-cols-4 gap-1 text-[11px]">
                    <button onClick={() => reorderSelected('front')} className="py-1 rounded border border-white/10 hover:bg-sky-500/15 cursor-pointer">Front</button>
                    <button onClick={() => reorderSelected('forward')} className="py-1 rounded border border-white/10 hover:bg-sky-500/15 flex justify-center cursor-pointer"><ChevronUp className="w-3.5 h-3.5" /></button>
                    <button onClick={() => reorderSelected('backward')} className="py-1 rounded border border-white/10 hover:bg-sky-500/15 flex justify-center cursor-pointer"><ChevronDown className="w-3.5 h-3.5" /></button>
                    <button onClick={() => reorderSelected('back')} className="py-1 rounded border border-white/10 hover:bg-sky-500/15 cursor-pointer">Back</button>
                  </div>
                </div>

                {/* Fill Color */}
                {primarySelected?.type !== 'pen' && primarySelected?.type !== 'highlighter' && (
                  <div>
                    <div className="font-semibold mb-1 opacity-75">Fill Color</div>
                    <div className="flex flex-wrap gap-1.5">
                      {COLOR_SWATCHES.map((c) => (
                        <button
                          key={c}
                          onClick={() => updateSelectedProp({ fill: c })}
                          style={{
                            backgroundColor: c === 'transparent' ? undefined : c
                          }}
                          className={`w-5 h-5 rounded-md border cursor-pointer ${
                            c === 'transparent' ? 'bg-[repeating-linear-gradient(45deg,#ccc,#ccc_3px,#fff_3px,#fff_6px)]' : ''
                          } ${primarySelected?.fill === c ? 'ring-2 ring-sky-500' : 'border-slate-400/50'}`}
                          title={c}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Border / Stroke Color & Thickness */}
                <div>
                  <div className="font-semibold mb-1 opacity-75">Border / Stroke</div>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {COLOR_SWATCHES.slice(1).map((c) => (
                      <button
                        key={c}
                        onClick={() => updateSelectedProp({ stroke: c })}
                        style={{ backgroundColor: c }}
                        className={`w-5 h-5 rounded-md border cursor-pointer ${
                          primarySelected?.stroke === c ? 'ring-2 ring-sky-500' : 'border-slate-400/50'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="opacity-75">Thickness</span>
                    <input
                      type="range"
                      min={0}
                      max={16}
                      value={primarySelected?.strokeWidth ?? 2}
                      onChange={(e) => updateSelectedProp({ strokeWidth: Number(e.target.value) })}
                      className="w-28 accent-sky-500 cursor-pointer"
                    />
                    <span className="font-mono w-7 text-right">{primarySelected?.strokeWidth ?? 2}</span>
                  </div>
                </div>

                {/* Opacity & Corner Radius */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="opacity-75">Opacity</span>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={Math.round((primarySelected?.opacity ?? 1) * 100)}
                      onChange={(e) => updateSelectedProp({ opacity: Number(e.target.value) / 100 })}
                      className="w-28 accent-sky-500 cursor-pointer"
                    />
                    <span className="font-mono w-8 text-right">{Math.round((primarySelected?.opacity ?? 1) * 100)}%</span>
                  </div>

                  {primarySelected && ['rect', 'sticky', 'frame', 'flowchart', 'image'].includes(primarySelected.type) && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="opacity-75">Radius</span>
                      <input
                        type="range"
                        min={0}
                        max={40}
                        value={primarySelected.cornerRadius ?? 8}
                        onChange={(e) => updateSelectedProp({ cornerRadius: Number(e.target.value) })}
                        className="w-28 accent-sky-500 cursor-pointer"
                      />
                      <span className="font-mono w-8 text-right">{primarySelected.cornerRadius ?? 8}</span>
                    </div>
                  )}

                  {primarySelected?.type === 'polygon' && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="opacity-75">Sides</span>
                      <input
                        type="range"
                        min={3}
                        max={10}
                        value={primarySelected.polygonSides ?? 6}
                        onChange={(e) => updateSelectedProp({ polygonSides: Number(e.target.value) })}
                        className="w-28 accent-sky-500 cursor-pointer"
                      />
                      <span className="font-mono w-8 text-right">{primarySelected.polygonSides ?? 6}</span>
                    </div>
                  )}
                </div>

                {/* Connector Arrowhead Controls */}
                {primarySelected && ['line', 'arrow', 'curved-arrow'].includes(primarySelected.type) && (
                  <div className="pt-2 border-t border-white/10 space-y-2">
                    <div className="font-semibold opacity-75">Connector Endpoints</div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="text-[10px] opacity-70">Start Head</span>
                        <select
                          value={primarySelected.startArrow || 'none'}
                          onChange={(e) => updateSelectedProp({ startArrow: e.target.value as ArrowHeadStyle })}
                          className={`w-full px-2 py-1 rounded border text-xs ${isLight ? 'bg-white border-slate-300' : 'bg-slate-800 border-white/15'}`}
                        >
                          <option value="none">None</option>
                          <option value="arrow">Arrow</option>
                          <option value="dot">Dot</option>
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-[10px] opacity-70">End Head</span>
                        <select
                          value={primarySelected.endArrow || 'none'}
                          onChange={(e) => updateSelectedProp({ endArrow: e.target.value as ArrowHeadStyle })}
                          className={`w-full px-2 py-1 rounded border text-xs ${isLight ? 'bg-white border-slate-300' : 'bg-slate-800 border-white/15'}`}
                        >
                          <option value="none">None</option>
                          <option value="arrow">Arrow</option>
                          <option value="dot">Dot</option>
                        </select>
                      </label>
                    </div>
                  </div>
                )}

                {/* Table Row / Col Controls */}
                {primarySelected?.type === 'table' && primarySelected.tableRows && (
                  <div className="pt-2 border-t border-white/10 space-y-2">
                    <div className="font-semibold opacity-75">Table Grid</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={() => {
                          const cols = primarySelected.tableRows?.[0]?.length || 3;
                          updateSelectedProp({
                            tableRows: [...(primarySelected.tableRows || []), Array(cols).fill('Cell')],
                            height: primarySelected.height + 34
                          });
                        }}
                        className="py-1 px-2 rounded border border-white/15 hover:bg-sky-500/15 cursor-pointer"
                      >
                        + Row
                      </button>
                      <button
                        onClick={() => {
                          updateSelectedProp({
                            tableRows: (primarySelected.tableRows || []).map((r) => [...r, 'Col']),
                            width: primarySelected.width + 90
                          });
                        }}
                        className="py-1 px-2 rounded border border-white/15 hover:bg-sky-500/15 cursor-pointer"
                      >
                        + Column
                      </button>
                    </div>
                  </div>
                )}

                {/* Typography Controls */}
                {primarySelected && !['pen', 'highlighter', 'line', 'arrow', 'curved-arrow', 'image'].includes(primarySelected.type) && (
                  <div className="pt-2 border-t border-white/10 space-y-2">
                    <div className="font-semibold opacity-75">Typography</div>
                    <select
                      value={primarySelected.fontFamily || 'Inter, system-ui, sans-serif'}
                      onChange={(e) => updateSelectedProp({ fontFamily: e.target.value })}
                      className={`w-full px-2 py-1 rounded border text-xs ${isLight ? 'bg-white border-slate-300' : 'bg-slate-800 border-white/15'}`}
                    >
                      <option value="Inter, system-ui, sans-serif">Inter Sans</option>
                      <option value="Georgia, serif">Georgia Serif</option>
                      <option value="JetBrains Mono, monospace">Monospace</option>
                      <option value="'Comic Sans MS', cursive">Handwritten</option>
                    </select>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={10}
                        max={72}
                        value={primarySelected.fontSize || 14}
                        onChange={(e) => updateSelectedProp({ fontSize: Number(e.target.value) })}
                        className={`w-14 px-2 py-1 rounded border text-xs ${isLight ? 'bg-white border-slate-300' : 'bg-slate-800 border-white/15'}`}
                      />
                      <button
                        onClick={() =>
                          updateSelectedProp({ fontWeight: primarySelected.fontWeight === 'bold' ? 'normal' : 'bold' })
                        }
                        className={`p-1.5 rounded border cursor-pointer ${
                          primarySelected.fontWeight === 'bold' ? 'bg-sky-600 text-white border-sky-600' : 'border-white/15'
                        }`}
                      >
                        <Bold className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() =>
                          updateSelectedProp({ fontStyle: primarySelected.fontStyle === 'italic' ? 'normal' : 'italic' })
                        }
                        className={`p-1.5 rounded border cursor-pointer ${
                          primarySelected.fontStyle === 'italic' ? 'bg-sky-600 text-white border-sky-600' : 'border-white/15'
                        }`}
                      >
                        <Italic className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() =>
                          updateSelectedProp({
                            textDecoration: primarySelected.textDecoration === 'underline' ? 'none' : 'underline'
                          })
                        }
                        className={`p-1.5 rounded border cursor-pointer ${
                          primarySelected.textDecoration === 'underline'
                            ? 'bg-sky-600 text-white border-sky-600'
                            : 'border-white/15'
                        }`}
                      >
                        <Underline className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex gap-1">
                        {(['left', 'center', 'right'] as const).map((al) => (
                          <button
                            key={al}
                            onClick={() => updateSelectedProp({ textAlign: al })}
                            className={`p-1.5 rounded border cursor-pointer ${
                              primarySelected.textAlign === al ? 'bg-sky-600 text-white border-sky-600' : 'border-white/15'
                            }`}
                          >
                            {al === 'left' ? (
                              <AlignLeft className="w-3.5 h-3.5" />
                            ) : al === 'center' ? (
                              <AlignCenter className="w-3.5 h-3.5" />
                            ) : (
                              <AlignRight className="w-3.5 h-3.5" />
                            )}
                          </button>
                        ))}
                      </div>
                      <input
                        type="color"
                        value={primarySelected.textColor || '#0f172a'}
                        onChange={(e) => updateSelectedProp({ textColor: e.target.value })}
                        className="w-8 h-7 rounded cursor-pointer border-0 bg-transparent"
                        title="Text Color"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 190),
            top: Math.min(contextMenu.y, window.innerHeight - 280)
          }}
          className={`fixed w-44 rounded-xl border shadow-2xl p-1.5 z-50 text-xs backdrop-blur-xl ${chromeBg}`}
        >
          {selectedIds.length > 0 && (
            <>
              <button
                onClick={() => {
                  copySelected();
                  setContextMenu(null);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 cursor-pointer"
              >
                Copy
              </button>
              <button
                onClick={() => {
                  duplicateSelected();
                  setContextMenu(null);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 cursor-pointer"
              >
                Duplicate
              </button>
              <button
                onClick={() => {
                  toggleLockSelected();
                  setContextMenu(null);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 cursor-pointer"
              >
                {selectedObjects.some((o) => o.locked) ? 'Unlock' : 'Lock'}
              </button>
              {selectedIds.length > 1 ? (
                <button
                  onClick={() => {
                    groupSelected();
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 cursor-pointer"
                >
                  Group
                </button>
              ) : (
                <button
                  onClick={() => {
                    ungroupSelected();
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 cursor-pointer"
                >
                  Ungroup
                </button>
              )}
              <button
                onClick={() => {
                  reorderSelected('front');
                  setContextMenu(null);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 cursor-pointer"
              >
                Bring to Front
              </button>
              <button
                onClick={() => {
                  reorderSelected('back');
                  setContextMenu(null);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 cursor-pointer"
              >
                Send to Back
              </button>
              <div className="my-1 border-t border-white/10" />
              <button
                onClick={() => {
                  deleteSelected();
                  setContextMenu(null);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
              >
                Delete
              </button>
            </>
          )}
          {selectedIds.length === 0 && (
            <>
              <button
                onClick={() => {
                  pasteClipboard(contextMenu.worldPt);
                  setContextMenu(null);
                }}
                disabled={clipboard.length === 0}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 disabled:opacity-40 cursor-pointer"
              >
                Paste Here
              </button>
              <button
                onClick={() => {
                  createInstantObject('sticky', contextMenu.worldPt);
                  setContextMenu(null);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 cursor-pointer"
              >
                Add Sticky Note
              </button>
              <button
                onClick={() => {
                  fitToScreen();
                  setContextMenu(null);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-500/15 cursor-pointer"
              >
                Fit to Screen
              </button>
            </>
          )}
        </div>
      )}

      {/* Templates Gallery Modal (10 Templates) */}
      {showTemplatesModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-3xl max-h-[85vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden ${chromeBg}`}>
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm">Whiteboard Templates</h3>
                <p className={`text-xs ${mutedText}`}>Replace the current page with a ready-made editable structure</p>
              </div>
              <button onClick={() => setShowTemplatesModal(false)} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {BOARD_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  onClick={() => applyTemplate(tpl.id)}
                  className={`p-3 rounded-xl border text-left transition hover:border-sky-500 cursor-pointer ${
                    isLight ? 'bg-slate-50 border-slate-200 hover:bg-sky-50' : 'bg-white/5 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span
                      style={{ backgroundColor: `${tpl.accent}22`, color: tpl.accent }}
                      className="text-[10px] font-bold px-2 py-0.5 rounded"
                    >
                      {tpl.category}
                    </span>
                  </div>
                  <div className="font-bold text-xs mb-1">{tpl.name}</div>
                  <p className={`text-[11px] leading-relaxed ${mutedText}`}>{tpl.description}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Cloud Boards Modal */}
      {showCloudModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-lg max-h-[80vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden ${chromeBg}`}>
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-bold text-sm">MashOS Cloud Boards</h3>
              <button onClick={() => setShowCloudModal(false)} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 border-b border-white/10 flex flex-wrap gap-2">
              <button
                onClick={() => {
                  const fresh = createDefaultDoc();
                  fresh.pages[0].objects = [];
                  setDoc(fresh);
                  setSelectedIds([]);
                  setShowCloudModal(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Blank Board</span>
              </button>
              <button
                onClick={() => {
                  duplicateCurrentBoard();
                  setShowCloudModal(false);
                }}
                className="px-3 py-1.5 rounded-lg border border-white/15 hover:bg-white/10 text-xs font-medium cursor-pointer"
              >
                Duplicate Current
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {cloudBoards.length === 0 ? (
                <div className={`p-6 text-center text-xs ${mutedText}`}>
                  No cloud boards saved yet for this account. Click Save in the top bar to persist this board.
                </div>
              ) : (
                cloudBoards.map((rec) => (
                  <div
                    key={rec.id}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                      isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/5 border-white/10'
                    }`}
                  >
                    <div
                      onClick={() => {
                        setDoc(rec.data);
                        setSelectedIds([]);
                        setShowCloudModal(false);
                      }}
                      className="flex-1 cursor-pointer min-w-0"
                    >
                      <div className="font-bold text-xs truncate">{rec.name}</div>
                      <div className={`text-[10px] ${mutedText}`}>
                        {rec.data.pages?.length || 1} page(s) · Updated {new Date(rec.updatedAt).toLocaleString()}
                      </div>
                    </div>
                    {confirmDeleteId === rec.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => deleteCloudBoard(rec.id)}
                          className="p-1.5 rounded-lg bg-rose-600 text-white cursor-pointer"
                          title="Confirm Delete"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setConfirmDeleteId(null)}
                          className="p-1.5 rounded-lg border border-white/15 cursor-pointer"
                          title="Cancel"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmDeleteId(rec.id)}
                        className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                        title="Delete Board"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Page Confirmation Dialog */}
      {confirmDeletePageId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-xs rounded-2xl border shadow-2xl p-4 space-y-3 ${chromeBg}`}>
            <div className="font-bold text-sm">Delete Page?</div>
            <p className={`text-xs ${mutedText}`}>This will permanently remove this page and its objects from the board.</p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setConfirmDeletePageId(null)}
                className="px-3 py-1.5 rounded-lg border border-white/15 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => deletePage(confirmDeletePageId)}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
