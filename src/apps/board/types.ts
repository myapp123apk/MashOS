export type BoardTool =
  | 'select'
  | 'pan'
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'text'
  | 'sticky'
  | 'rect'
  | 'circle'
  | 'triangle'
  | 'diamond'
  | 'polygon'
  | 'line'
  | 'arrow'
  | 'curved-arrow'
  | 'image'
  | 'table'
  | 'checklist'
  | 'frame'
  | 'flowchart';

export type FlowchartVariant = 'process' | 'decision' | 'terminator' | 'database' | 'io' | 'document';
export type AnchorSide = 'top' | 'right' | 'bottom' | 'left' | 'center';
export type ArrowHeadStyle = 'none' | 'arrow' | 'dot';

export interface ConnectorBind {
  objectId: string;
  anchor: AnchorSide;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface BoardObject {
  id: string;
  type:
    | 'pen'
    | 'highlighter'
    | 'text'
    | 'sticky'
    | 'rect'
    | 'circle'
    | 'triangle'
    | 'diamond'
    | 'polygon'
    | 'line'
    | 'arrow'
    | 'curved-arrow'
    | 'image'
    | 'table'
    | 'checklist'
    | 'frame'
    | 'flowchart';
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
  cornerRadius: number;
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  textDecoration?: 'none' | 'underline';
  textAlign?: 'left' | 'center' | 'right';
  textColor?: string;
  locked?: boolean;
  hidden?: boolean;
  groupId?: string;
  polygonSides?: number;
  flowchartVariant?: FlowchartVariant;
  // Freehand points relative to (x, y) or absolute world points (normalized into x/y + relative pts)
  points?: Point2D[];
  // Connector world endpoints + curve control point
  x2?: number;
  y2?: number;
  cx?: number;
  cy?: number;
  startArrow?: ArrowHeadStyle;
  endArrow?: ArrowHeadStyle;
  startBind?: ConnectorBind | null;
  endBind?: ConnectorBind | null;
  // Image
  imageData?: string;
  // Table
  tableRows?: string[][];
  // Checklist
  checklistTitle?: string;
  checklistItems?: ChecklistItem[];
  // Frame
  frameTitle?: string;
}

export interface BoardPage {
  id: string;
  name: string;
  objects: BoardObject[];
  panX: number;
  panY: number;
  zoom: number;
}

export interface BoardDocument {
  id: string;
  name: string;
  pages: BoardPage[];
  activePageId: string;
  gridMode: 'dots' | 'lines' | 'none';
  snapToGrid: boolean;
  updatedAt: number;
  createdAt: number;
}

export function createObjId(prefix = 'obj'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function getShapeAnchorPoint(obj: BoardObject, anchor: AnchorSide): Point2D {
  const cx = obj.x + obj.width / 2;
  const cy = obj.y + obj.height / 2;
  switch (anchor) {
    case 'top':
      return { x: cx, y: obj.y };
    case 'right':
      return { x: obj.x + obj.width, y: cy };
    case 'bottom':
      return { x: cx, y: obj.y + obj.height };
    case 'left':
      return { x: obj.x, y: cy };
    case 'center':
    default:
      return { x: cx, y: cy };
  }
}

export function resolveConnectorEndpoints(
  conn: BoardObject,
  allObjects: BoardObject[]
): { x1: number; y1: number; x2: number; y2: number; cx: number; cy: number } {
  let x1 = conn.x;
  let y1 = conn.y;
  let x2 = conn.x2 ?? conn.x + 140;
  let y2 = conn.y2 ?? conn.y;

  if (conn.startBind) {
    const target = allObjects.find((o) => o.id === conn.startBind!.objectId);
    if (target) {
      const pt = getShapeAnchorPoint(target, conn.startBind.anchor);
      x1 = pt.x;
      y1 = pt.y;
    }
  }
  if (conn.endBind) {
    const target = allObjects.find((o) => o.id === conn.endBind!.objectId);
    if (target) {
      const pt = getShapeAnchorPoint(target, conn.endBind.anchor);
      x2 = pt.x;
      y2 = pt.y;
    }
  }

  const defaultCx = (x1 + x2) / 2;
  const defaultCy = (y1 + y2) / 2 - 48;
  const cx = typeof conn.cx === 'number' ? conn.cx : defaultCx;
  const cy = typeof conn.cy === 'number' ? conn.cy : defaultCy;

  return { x1, y1, x2, y2, cx, cy };
}
