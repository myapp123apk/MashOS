import { BoardObject, createObjId } from './types.ts';

export interface BoardTemplateDef {
  id: string;
  name: string;
  category: string;
  description: string;
  accent: string;
  build: () => BoardObject[];
}

function baseShape(partial: Partial<BoardObject> & Pick<BoardObject, 'type' | 'x' | 'y' | 'width' | 'height'>): BoardObject {
  return {
    id: partial.id || createObjId(partial.type),
    fill: '#ffffff',
    stroke: '#334155',
    strokeWidth: 2,
    opacity: 1,
    cornerRadius: 10,
    fontFamily: 'Inter, system-ui, sans-serif',
    fontSize: 14,
    fontWeight: 'normal',
    fontStyle: 'normal',
    textDecoration: 'none',
    textAlign: 'center',
    textColor: '#0f172a',
    ...partial
  };
}

function connect(
  fromId: string,
  fromSide: 'top' | 'right' | 'bottom' | 'left',
  toId: string,
  toSide: 'top' | 'right' | 'bottom' | 'left',
  curved = false,
  color = '#475569'
): BoardObject {
  return {
    id: createObjId('conn'),
    type: curved ? 'curved-arrow' : 'arrow',
    x: 0,
    y: 0,
    x2: 120,
    y2: 0,
    width: 0,
    height: 0,
    fill: 'transparent',
    stroke: color,
    strokeWidth: 2.2,
    opacity: 1,
    cornerRadius: 0,
    startArrow: 'none',
    endArrow: 'arrow',
    startBind: { objectId: fromId, anchor: fromSide },
    endBind: { objectId: toId, anchor: toSide }
  };
}

export const BOARD_TEMPLATES: BoardTemplateDef[] = [
  {
    id: 'mind-map',
    name: 'Mind Map',
    category: 'Ideation',
    description: 'Central concept branching into key pillars and sub-ideas.',
    accent: '#6366f1',
    build: () => {
      const center = baseShape({
        id: 'mm_center',
        type: 'circle',
        x: 420,
        y: 250,
        width: 170,
        height: 96,
        fill: '#4f46e5',
        stroke: '#312e81',
        text: 'Product Vision',
        textColor: '#ffffff',
        fontWeight: 'bold',
        fontSize: 16
      });
      const b1 = baseShape({ id: 'mm_b1', type: 'rect', x: 140, y: 120, width: 150, height: 62, fill: '#e0e7ff', stroke: '#6366f1', cornerRadius: 24, text: 'User Experience', fontWeight: 'bold' });
      const b2 = baseShape({ id: 'mm_b2', type: 'rect', x: 720, y: 120, width: 150, height: 62, fill: '#d1fae5', stroke: '#10b981', cornerRadius: 24, text: 'Architecture', fontWeight: 'bold' });
      const b3 = baseShape({ id: 'mm_b3', type: 'rect', x: 140, y: 400, width: 150, height: 62, fill: '#fef3c7', stroke: '#f59e0b', cornerRadius: 24, text: 'Growth Strategy', fontWeight: 'bold' });
      const b4 = baseShape({ id: 'mm_b4', type: 'rect', x: 720, y: 400, width: 150, height: 62, fill: '#fce7f3', stroke: '#ec4899', cornerRadius: 24, text: 'Performance', fontWeight: 'bold' });
      const s1 = baseShape({ type: 'sticky', x: 10, y: 70, width: 110, height: 80, fill: '#fef08a', stroke: '#eab308', cornerRadius: 6, text: 'Fast onboarding flow' });
      const s2 = baseShape({ type: 'sticky', x: 910, y: 70, width: 115, height: 80, fill: '#bbf7d0', stroke: '#22c55e', cornerRadius: 6, text: 'Realtime cloud sync' });

      return [
        center,
        b1,
        b2,
        b3,
        b4,
        connect(center.id, 'left', b1.id, 'right', true, '#6366f1'),
        connect(center.id, 'right', b2.id, 'left', true, '#10b981'),
        connect(center.id, 'left', b3.id, 'right', true, '#f59e0b'),
        connect(center.id, 'right', b4.id, 'left', true, '#ec4899'),
        s1,
        s2
      ];
    }
  },
  {
    id: 'flowchart',
    name: 'Flowchart',
    category: 'Engineering',
    description: 'Decision tree with start/end terminators, process steps, and DB storage.',
    accent: '#0ea5e9',
    build: () => {
      const start = baseShape({ id: 'fc_start', type: 'flowchart', flowchartVariant: 'terminator', x: 380, y: 40, width: 180, height: 56, fill: '#dcfce7', stroke: '#16a34a', text: 'Start Request', fontWeight: 'bold' });
      const input = baseShape({ id: 'fc_in', type: 'flowchart', flowchartVariant: 'io', x: 375, y: 135, width: 190, height: 64, fill: '#e0f2fe', stroke: '#0284c7', text: 'Validate Payload' });
      const dec = baseShape({ id: 'fc_dec', type: 'flowchart', flowchartVariant: 'decision', x: 385, y: 240, width: 170, height: 110, fill: '#fef3c7', stroke: '#d97706', text: 'Authorized?', fontWeight: 'bold' });
      const yes = baseShape({ id: 'fc_yes', type: 'flowchart', flowchartVariant: 'process', x: 640, y: 262, width: 170, height: 66, fill: '#ede9fe', stroke: '#7c3aed', text: 'Execute Action' });
      const db = baseShape({ id: 'fc_db', type: 'flowchart', flowchartVariant: 'database', x: 650, y: 390, width: 150, height: 84, fill: '#f1f5f9', stroke: '#475569', text: 'Save Cloud State' });
      const err = baseShape({ id: 'fc_err', type: 'flowchart', flowchartVariant: 'terminator', x: 110, y: 265, width: 170, height: 60, fill: '#fee2e2', stroke: '#dc2626', text: 'Return 401 Error' });
      return [
        start,
        input,
        dec,
        yes,
        db,
        err,
        connect(start.id, 'bottom', input.id, 'top'),
        connect(input.id, 'bottom', dec.id, 'top'),
        connect(dec.id, 'right', yes.id, 'left'),
        connect(yes.id, 'bottom', db.id, 'top'),
        connect(dec.id, 'left', err.id, 'right', false, '#dc2626')
      ];
    }
  },
  {
    id: 'brainstorming',
    name: 'Brainstorming',
    category: 'Ideation',
    description: 'Clustered sticky notes for rapid workshop ideation and voting.',
    accent: '#eab308',
    build: () => [
      baseShape({ type: 'frame', frameTitle: 'Pain Points', x: 40, y: 60, width: 290, height: 390, fill: '#f8fafc', stroke: '#94a3b8', strokeWidth: 1.5, opacity: 0.9, text: '' }),
      baseShape({ type: 'frame', frameTitle: 'Wild Ideas', x: 360, y: 60, width: 290, height: 390, fill: '#f8fafc', stroke: '#94a3b8', strokeWidth: 1.5, opacity: 0.9, text: '' }),
      baseShape({ type: 'frame', frameTitle: 'Quick Wins', x: 680, y: 60, width: 290, height: 390, fill: '#f8fafc', stroke: '#94a3b8', strokeWidth: 1.5, opacity: 0.9, text: '' }),
      baseShape({ type: 'sticky', x: 65, y: 105, width: 115, height: 110, fill: '#fecaca', stroke: '#ef4444', cornerRadius: 4, text: 'Slow export workflow on large files' }),
      baseShape({ type: 'sticky', x: 195, y: 105, width: 115, height: 110, fill: '#fecaca', stroke: '#ef4444', cornerRadius: 4, text: 'Too many clicks to switch tools' }),
      baseShape({ type: 'sticky', x: 385, y: 105, width: 115, height: 110, fill: '#fef08a', stroke: '#eab308', cornerRadius: 4, text: 'Keyboard-first command palette' }),
      baseShape({ type: 'sticky', x: 515, y: 105, width: 115, height: 110, fill: '#fde047', stroke: '#ca8a04', cornerRadius: 4, text: 'Live template previews' }),
      baseShape({ type: 'sticky', x: 705, y: 105, width: 115, height: 110, fill: '#bbf7d0', stroke: '#22c55e', cornerRadius: 4, text: 'Auto-save drafts every edit' }),
      baseShape({ type: 'sticky', x: 835, y: 105, width: 115, height: 110, fill: '#bbf7d0', stroke: '#22c55e', cornerRadius: 4, text: 'One-click Fit to Screen' })
    ]
  },
  {
    id: 'project-planning',
    name: 'Project Planning',
    category: 'Management',
    description: 'Milestone table, deliverables checklist, and sprint ownership frame.',
    accent: '#10b981',
    build: () => [
      baseShape({ type: 'text', x: 50, y: 30, width: 420, height: 42, fill: 'transparent', stroke: 'transparent', strokeWidth: 0, text: 'Q2 Product Launch Plan', fontSize: 24, fontWeight: 'bold', textAlign: 'left', textColor: '#0f172a' }),
      {
        id: createObjId('table'),
        type: 'table',
        x: 50,
        y: 95,
        width: 540,
        height: 210,
        fill: '#ffffff',
        stroke: '#cbd5e1',
        strokeWidth: 1.5,
        opacity: 1,
        cornerRadius: 8,
        textColor: '#0f172a',
        fontSize: 13,
        tableRows: [
          ['Milestone', 'Owner', 'Target Date', 'Status'],
          ['Design Spec', 'Maya R.', 'May 12', 'Complete'],
          ['Core Engine', 'Dev Team', 'May 28', 'In Progress'],
          ['Beta QA', 'QA Lead', 'Jun 10', 'Upcoming']
        ]
      },
      {
        id: createObjId('chk'),
        type: 'checklist',
        x: 625,
        y: 95,
        width: 280,
        height: 220,
        fill: '#ffffff',
        stroke: '#cbd5e1',
        strokeWidth: 1.5,
        opacity: 1,
        cornerRadius: 12,
        textColor: '#0f172a',
        fontSize: 13,
        checklistTitle: 'Launch Readiness',
        checklistItems: [
          { id: createObjId('c'), text: 'Finalize user flows', done: true },
          { id: createObjId('c'), text: 'Cloud persistence test', done: true },
          { id: createObjId('c'), text: 'Export SVG/PDF QA', done: false },
          { id: createObjId('c'), text: 'Publish release notes', done: false }
        ]
      },
      baseShape({ type: 'sticky', x: 50, y: 335, width: 220, height: 105, fill: '#bae6fd', stroke: '#0284c7', cornerRadius: 6, text: 'Risk Note: Verify mobile responsiveness prior to release.' })
    ]
  },
  {
    id: 'kanban',
    name: 'Kanban Board',
    category: 'Agile',
    description: 'Three-column To Do, In Progress, and Done sprint workflow.',
    accent: '#3b82f6',
    build: () => [
      baseShape({ type: 'frame', frameTitle: 'To Do', x: 40, y: 50, width: 280, height: 430, fill: '#f1f5f9', stroke: '#94a3b8', strokeWidth: 1.5, text: '' }),
      baseShape({ type: 'frame', frameTitle: 'In Progress', x: 350, y: 50, width: 280, height: 430, fill: '#eff6ff', stroke: '#60a5fa', strokeWidth: 1.5, text: '' }),
      baseShape({ type: 'frame', frameTitle: 'Done', x: 660, y: 50, width: 280, height: 430, fill: '#ecfdf5', stroke: '#34d399', strokeWidth: 1.5, text: '' }),
      baseShape({ type: 'sticky', x: 65, y: 95, width: 230, height: 95, fill: '#ffffff', stroke: '#cbd5e1', cornerRadius: 8, text: 'Write unit tests for cloud store' }),
      baseShape({ type: 'sticky', x: 65, y: 205, width: 230, height: 95, fill: '#ffffff', stroke: '#cbd5e1', cornerRadius: 8, text: 'Keyboard shortcut cheatsheet' }),
      baseShape({ type: 'sticky', x: 375, y: 95, width: 230, height: 95, fill: '#fef08a', stroke: '#eab308', cornerRadius: 8, text: 'Connector auto-snap anchors' }),
      baseShape({ type: 'sticky', x: 375, y: 205, width: 230, height: 95, fill: '#bae6fd', stroke: '#0284c7', cornerRadius: 8, text: 'Responsive mobile canvas bar' }),
      baseShape({ type: 'sticky', x: 685, y: 95, width: 230, height: 95, fill: '#bbf7d0', stroke: '#22c55e', cornerRadius: 8, text: 'Multi-page board persistence' })
    ]
  },
  {
    id: 'swot',
    name: 'SWOT Analysis',
    category: 'Strategy',
    description: '2x2 matrix evaluating Strengths, Weaknesses, Opportunities, Threats.',
    accent: '#8b5cf6',
    build: () => [
      baseShape({ type: 'text', x: 320, y: 20, width: 320, height: 38, fill: 'transparent', stroke: 'transparent', strokeWidth: 0, text: 'Strategic SWOT Matrix', fontSize: 22, fontWeight: 'bold', textColor: '#0f172a' }),
      baseShape({ type: 'frame', frameTitle: 'Strengths', x: 60, y: 75, width: 390, height: 220, fill: '#ecfdf5', stroke: '#10b981', strokeWidth: 2, text: '' }),
      baseShape({ type: 'frame', frameTitle: 'Weaknesses', x: 470, y: 75, width: 390, height: 220, fill: '#fef2f2', stroke: '#ef4444', strokeWidth: 2, text: '' }),
      baseShape({ type: 'frame', frameTitle: 'Opportunities', x: 60, y: 315, width: 390, height: 220, fill: '#eff6ff', stroke: '#3b82f6', strokeWidth: 2, text: '' }),
      baseShape({ type: 'frame', frameTitle: 'Threats', x: 470, y: 315, width: 390, height: 220, fill: '#fffbeb', stroke: '#f59e0b', strokeWidth: 2, text: '' }),
      baseShape({ type: 'sticky', x: 85, y: 120, width: 155, height: 110, fill: '#bbf7d0', stroke: '#16a34a', text: 'Runs locally in browser with instant load' }),
      baseShape({ type: 'sticky', x: 495, y: 120, width: 155, height: 110, fill: '#fecaca', stroke: '#dc2626', text: 'Large binary imports limited by RAM' }),
      baseShape({ type: 'sticky', x: 85, y: 360, width: 155, height: 110, fill: '#bae6fd', stroke: '#0284c7', text: 'Cloud workspace sync across devices' }),
      baseShape({ type: 'sticky', x: 495, y: 360, width: 155, height: 110, fill: '#fde68a', stroke: '#d97706', text: 'Offline intermittent browser sessions' })
    ]
  },
  {
    id: 'org-chart',
    name: 'Organization Chart',
    category: 'People',
    description: 'Hierarchical company reporting structure with bound connectors.',
    accent: '#0d9488',
    build: () => {
      const ceo = baseShape({ id: 'org_ceo', type: 'rect', x: 380, y: 50, width: 190, height: 68, fill: '#0f172a', stroke: '#334155', cornerRadius: 12, text: 'Alex Rivera\nChief Executive Officer', textColor: '#ffffff', fontWeight: 'bold' });
      const vpEng = baseShape({ id: 'org_eng', type: 'rect', x: 110, y: 190, width: 180, height: 68, fill: '#e0f2fe', stroke: '#0284c7', cornerRadius: 12, text: 'Priya Nair\nVP Engineering' });
      const vpDes = baseShape({ id: 'org_des', type: 'rect', x: 385, y: 190, width: 180, height: 68, fill: '#ede9fe', stroke: '#7c3aed', cornerRadius: 12, text: 'Marcus Cole\nVP Design' });
      const vpOps = baseShape({ id: 'org_ops', type: 'rect', x: 660, y: 190, width: 180, height: 68, fill: '#dcfce7', stroke: '#16a34a', cornerRadius: 12, text: 'Elena Lin\nVP Operations' });
      const fe = baseShape({ id: 'org_fe', type: 'rect', x: 40, y: 330, width: 150, height: 58, fill: '#f8fafc', stroke: '#64748b', cornerRadius: 10, text: 'Frontend Squad' });
      const be = baseShape({ id: 'org_be', type: 'rect', x: 210, y: 330, width: 150, height: 58, fill: '#f8fafc', stroke: '#64748b', cornerRadius: 10, text: 'Platform & Cloud' });

      return [
        ceo,
        vpEng,
        vpDes,
        vpOps,
        fe,
        be,
        connect(ceo.id, 'bottom', vpEng.id, 'top'),
        connect(ceo.id, 'bottom', vpDes.id, 'top'),
        connect(ceo.id, 'bottom', vpOps.id, 'top'),
        connect(vpEng.id, 'bottom', fe.id, 'top'),
        connect(vpEng.id, 'bottom', be.id, 'top')
      ];
    }
  },
  {
    id: 'network-diagram',
    name: 'Network Diagram',
    category: 'Infrastructure',
    description: 'Cloud edge, API gateway, worker cluster, and replicated databases.',
    accent: '#06b6d4',
    build: () => {
      const cdn = baseShape({ id: 'net_cdn', type: 'polygon', polygonSides: 6, x: 80, y: 190, width: 120, height: 100, fill: '#cffafe', stroke: '#0891b2', text: 'Edge CDN', fontWeight: 'bold' });
      const gw = baseShape({ id: 'net_gw', type: 'rect', x: 290, y: 205, width: 150, height: 70, fill: '#e0e7ff', stroke: '#4f46e5', text: 'API Gateway\nTLS 1.3', fontWeight: 'bold' });
      const s1 = baseShape({ id: 'net_s1', type: 'flowchart', flowchartVariant: 'process', x: 540, y: 110, width: 160, height: 66, fill: '#f1f5f9', stroke: '#334155', text: 'Auth Service' });
      const s2 = baseShape({ id: 'net_s2', type: 'flowchart', flowchartVariant: 'process', x: 540, y: 280, width: 160, height: 66, fill: '#f1f5f9', stroke: '#334155', text: 'Sync Worker' });
      const db = baseShape({ id: 'net_db', type: 'flowchart', flowchartVariant: 'database', x: 785, y: 185, width: 135, height: 95, fill: '#ecfdf5', stroke: '#059669', text: 'Firestore DB', fontWeight: 'bold' });

      return [
        cdn,
        gw,
        s1,
        s2,
        db,
        connect(cdn.id, 'right', gw.id, 'left'),
        connect(gw.id, 'right', s1.id, 'left', true),
        connect(gw.id, 'right', s2.id, 'left', true),
        connect(s1.id, 'right', db.id, 'top', true),
        connect(s2.id, 'right', db.id, 'bottom', true)
      ];
    }
  },
  {
    id: 'study-notes',
    name: 'Study Notes',
    category: 'Education',
    description: 'Cornell-style note layout with key questions, summary, and checklist.',
    accent: '#ec4899',
    build: () => [
      baseShape({ type: 'frame', frameTitle: 'Topic: Distributed Systems Basics', x: 40, y: 40, width: 880, height: 480, fill: '#ffffff', stroke: '#cbd5e1', strokeWidth: 2, text: '' }),
      baseShape({ type: 'sticky', x: 65, y: 95, width: 220, height: 140, fill: '#fce7f3', stroke: '#ec4899', text: 'Key Questions:\n1. What is CAP theorem?\n2. Why eventual consistency?' }),
      baseShape({ type: 'text', x: 315, y: 95, width: 575, height: 220, fill: '#f8fafc', stroke: '#e2e8f0', strokeWidth: 1, cornerRadius: 8, textAlign: 'left', fontSize: 14, text: 'Core Notes:\n• Consistency: Every read receives the most recent write.\n• Availability: Every request receives a non-error response.\n• Partition Tolerance: System continues despite dropped network messages.\n\nPractical takeaway: Choose CP for financial ledgers, AP for collaborative whiteboards.' }),
      {
        id: createObjId('chk'),
        type: 'checklist',
        x: 65,
        y: 265,
        width: 220,
        height: 220,
        fill: '#ffffff',
        stroke: '#cbd5e1',
        strokeWidth: 1.5,
        opacity: 1,
        cornerRadius: 10,
        textColor: '#0f172a',
        fontSize: 13,
        checklistTitle: 'Review Tasks',
        checklistItems: [
          { id: createObjId('c'), text: 'Draw Raft consensus diagram', done: true },
          { id: createObjId('c'), text: 'Complete Ch.4 flashcards', done: false },
          { id: createObjId('c'), text: 'Practice quiz questions', done: false }
        ]
      },
      baseShape({ type: 'sticky', x: 315, y: 345, width: 575, height: 140, fill: '#fef9c3', stroke: '#eab308', textAlign: 'left', text: 'Summary: Real-world distributed apps balance latency and conflict resolution (CRDTs / Last-Write-Wins) based on UX requirements.' })
    ]
  },
  {
    id: 'timeline',
    name: 'Timeline',
    category: 'Planning',
    description: 'Horizontal roadmap spine with quarterly milestone cards.',
    accent: '#f97316',
    build: () => {
      const m1 = baseShape({ id: 'tl_m1', type: 'rect', x: 60, y: 95, width: 175, height: 86, fill: '#ffedd5', stroke: '#f97316', text: 'Q1 • Discovery\nUser interviews & specs', fontWeight: 'bold' });
      const m2 = baseShape({ id: 'tl_m2', type: 'rect', x: 290, y: 315, width: 175, height: 86, fill: '#e0f2fe', stroke: '#0284c7', text: 'Q2 • Prototype\nInteractive MVP launch', fontWeight: 'bold' });
      const m3 = baseShape({ id: 'tl_m3', type: 'rect', x: 520, y: 95, width: 175, height: 86, fill: '#ede9fe', stroke: '#7c3aed', text: 'Q3 • Scale\nCloud sync & templates', fontWeight: 'bold' });
      const m4 = baseShape({ id: 'tl_m4', type: 'rect', x: 750, y: 315, width: 175, height: 86, fill: '#dcfce7', stroke: '#16a34a', text: 'Q4 • v2.0 GA\nEnterprise rollout', fontWeight: 'bold' });
      const spine: BoardObject = {
        id: createObjId('line'),
        type: 'arrow',
        x: 40,
        y: 250,
        x2: 960,
        y2: 250,
        width: 0,
        height: 0,
        fill: 'transparent',
        stroke: '#334155',
        strokeWidth: 4,
        opacity: 1,
        cornerRadius: 0,
        startArrow: 'dot',
        endArrow: 'arrow'
      };
      return [
        spine,
        m1,
        m2,
        m3,
        m4,
        { id: createObjId('l'), type: 'line', x: 147, y: 181, x2: 147, y2: 250, width: 0, height: 0, fill: 'transparent', stroke: '#f97316', strokeWidth: 2, opacity: 1, cornerRadius: 0, startArrow: 'none', endArrow: 'dot' },
        { id: createObjId('l'), type: 'line', x: 377, y: 250, x2: 377, y2: 315, width: 0, height: 0, fill: 'transparent', stroke: '#0284c7', strokeWidth: 2, opacity: 1, cornerRadius: 0, startArrow: 'dot', endArrow: 'none' },
        { id: createObjId('l'), type: 'line', x: 607, y: 181, x2: 607, y2: 250, width: 0, height: 0, fill: 'transparent', stroke: '#7c3aed', strokeWidth: 2, opacity: 1, cornerRadius: 0, startArrow: 'none', endArrow: 'dot' },
        { id: createObjId('l'), type: 'line', x: 837, y: 250, x2: 837, y2: 315, width: 0, height: 0, fill: 'transparent', stroke: '#16a34a', strokeWidth: 2, opacity: 1, cornerRadius: 0, startArrow: 'dot', endArrow: 'none' }
      ];
    }
  }
];
