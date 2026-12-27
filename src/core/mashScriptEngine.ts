// MashScript (.msh) Complete v2 Language Parser, Compiler View, Safe Interpreter & Native MashOS Runtime
// Supports both normal line breaks AND slash-separated commands (preserving math 10 / 2, URLs, and // comments).
// Zero eval() / new Function(). All DOM rendering uses safe createElement / createElementNS + textContent.

import { soundSystem } from './soundSystem.ts';
import {
  MASHSCRIPT_HELLO_WORLD_EXAMPLE,
  MASHSCRIPT_LESSONS,
  MASHSCRIPT_TEMPLATES,
  MASHSCRIPT_WORDLET_CATEGORIES,
  MASHSCRIPT_WORDLETS,
  type MashScriptLesson,
  type MashScriptWordlet,
  type MashScriptWordletCategory
} from './mashscript/catalog.ts';
import {
  MASHSCRIPT_SANDBOX_DIR,
  MashDataStore,
  MashPermissionManager,
  MashSandboxFS,
  checkConnectionStatus,
  closeMashApp,
  getBatteryStatusInfo,
  getMashSystemInfo,
  getMashSystemTheme,
  mashNetworkRequest,
  normalizeAppStorageId,
  notifyMashOS,
  openMashFileInViewer,
  openMashNotificationCenter,
  openMashSettings,
  sanitizePlainText,
  sanitizeSafeHttpUrl,
  setMashWallpaper,
  showMashAlert,
  showMashConfirm,
  showMashDialog,
  stopMashSound,
  validateMashInput,
  type MashAppMetadata
} from './mashscript/runtimeServices.ts';
import {
  MashAnimationController,
  MashMediaController,
  buildMashAccordion,
  buildMashBreadcrumb,
  buildMashChart,
  buildMashIcon,
  buildMashMenu,
  buildMashModal,
  buildMashPagination,
  buildMashSpinner,
  buildMashTable,
  buildMashTabs
} from './mashscript/uiHelpers.ts';

export {
  MASHSCRIPT_SANDBOX_DIR,
  MASHSCRIPT_HELLO_WORLD_EXAMPLE,
  MASHSCRIPT_TEMPLATES,
  MASHSCRIPT_WORDLETS,
  MASHSCRIPT_WORDLET_CATEGORIES,
  MASHSCRIPT_LESSONS,
  type MashScriptWordlet,
  type MashScriptWordletCategory,
  type MashScriptLesson
};

export interface MashScriptDiagnostic {
  level: 'error' | 'warning' | 'info';
  line: number;
  message: string;
  hint?: string;
}

export interface MashScriptLogEntry {
  level: 'log' | 'info' | 'warn' | 'error' | 'success';
  text: string;
  time: string;
}

export interface MashScriptCommand {
  raw: string;
  line: number;
}

export type MashScriptNodeKind =
  // Window Management
  | 'window_create'
  | 'window_open'
  | 'window_close'
  | 'window_minimize'
  | 'window_maximize'
  | 'window_restore'
  | 'window_resize'
  | 'window_move'
  | 'window_size'
  | 'window_position'
  | 'window_title'
  | 'window_icon'
  | 'window_bg'
  | 'window_opacity'
  | 'window_resizable'
  | 'window_draggable'
  | 'window_fullscreen'
  | 'window_focus'
  | 'window_center'
  | 'window_padding'
  | 'window_gap'
  | 'window_radius'
  | 'window_font'
  // Layout
  | 'row'
  | 'column'
  | 'grid'
  | 'card'
  | 'group'
  | 'spacer'
  | 'divider'
  | 'center_element'
  | 'move_element'
  | 'remove_element'
  | 'set_element_order'
  | 'set_element_visibility'
  // UI Elements
  | 'heading'
  | 'subheading'
  | 'text'
  | 'paragraph'
  | 'quote'
  | 'badge'
  | 'icon'
  | 'metric'
  | 'code'
  | 'alert'
  | 'notification_banner'
  | 'progress'
  | 'spinner'
  | 'image'
  | 'audio'
  | 'video'
  | 'avatar'
  | 'link'
  | 'tooltip'
  | 'tabs'
  | 'accordion'
  | 'modal'
  | 'menu'
  | 'table'
  | 'chart'
  | 'pagination'
  | 'breadcrumb'
  | 'searchbar'
  | 'clock'
  | 'date_display'
  | 'button'
  | 'input'
  | 'number_input'
  | 'password_input'
  | 'textarea'
  | 'toggle'
  | 'checkbox'
  | 'radio'
  | 'slider'
  | 'dropdown'
  | 'colorpicker'
  | 'datepicker'
  | 'filepicker'
  | 'rating'
  | 'counter'
  | 'list'
  | 'list_add'
  | 'list_remove'
  | 'list_clear'
  // Styling
  | 'style'
  | 'set_theme'
  // Variables & Data Types
  | 'set_var'
  | 'set_const'
  | 'change_var'
  | 'delete_var'
  | 'get_var'
  | 'check_var'
  | 'clear_var'
  | 'combine_text'
  | 'convert_text'
  | 'convert_number'
  | 'append_var'
  // Math
  | 'math_op'
  | 'math_unary'
  | 'math_pair'
  | 'math_calc'
  | 'random_var'
  // Element Manipulation
  | 'set_element_text'
  | 'set_element_max'
  | 'clear_element'
  | 'show_hide'
  | 'enable_disable'
  | 'focus_element'
  // Logic & Flow
  | 'if'
  | 'repeat'
  | 'repeat_while'
  | 'for_each'
  | 'break'
  | 'continue'
  | 'function_def'
  | 'call_function'
  | 'return'
  | 'wait'
  | 'stop'
  | 'compare_values'
  | 'check_condition'
  | 'calc_expr'
  | 'try_catch'
  | 'handle_error'
  // Events
  | 'on_event'
  | 'on_click'
  | 'on_change'
  | 'on_hover'
  // Timers & Stopwatch
  | 'every'
  | 'after'
  | 'timer_control'
  | 'stopwatch_control'
  | 'get_elapsed_time'
  | 'stop_timers'
  // File System
  | 'save_file'
  | 'read_file'
  | 'delete_file'
  | 'rename_file'
  | 'copy_file'
  | 'move_file'
  | 'check_file_exists'
  | 'create_folder'
  | 'delete_folder'
  | 'list_files'
  | 'list_folders'
  | 'get_file_info'
  | 'get_file_size'
  | 'get_file_name'
  | 'export_file'
  | 'import_file'
  // System Integration
  | 'notify'
  | 'toast'
  | 'show_dialog'
  | 'show_alert'
  | 'show_confirm'
  | 'sound'
  | 'stop_sound'
  | 'copy_text'
  | 'open_app'
  | 'close_app'
  | 'open_settings'
  | 'open_file'
  | 'open_url'
  | 'open_notification_center'
  | 'get_sys_info'
  | 'set_wallpaper'
  // Data Storage & Collections
  | 'data_op'
  | 'collection_op'
  | 'settings_op'
  | 'json_op'
  // Animations
  | 'animate'
  | 'anim_setting'
  // Media
  | 'media_op'
  // Dev Tools & Metadata
  | 'log'
  | 'clear_console'
  | 'inspect_var'
  | 'validate_app'
  | 'set_app_meta'
  | 'get_app_meta'
  | 'component_def'
  | 'component_use'
  | 'module_export'
  | 'module_import'
  // Networking
  | 'net_request'
  | 'net_parse'
  | 'net_status'
  | 'net_timeout'
  // Security & Permissions
  | 'perm_op'
  | 'validate_input'
  | 'sanitize_text'
  | 'check_identity'
  | 'access_sandbox'
  // App Lifecycle
  | 'lifecycle_hook'
  | 'state_op'
  | 'restart_app';

export interface MashScriptNode {
  kind: MashScriptNodeKind;
  line: number;
  props: Record<string, any>;
  body?: MashScriptNode[];
  elseBody?: MashScriptNode[];
  elseIfBranches?: Array<{ condition: string; body: MashScriptNode[]; line: number }>;
}

export interface MashScriptParseResult {
  ok: boolean;
  title: string;
  width: number;
  height: number;
  ast: MashScriptNode[];
  commandCount: number;
  diagnostics: MashScriptDiagnostic[];
}

export interface MashScriptCompiledOutput {
  parse: MashScriptParseResult;
  pseudoCode: string;
  astJson: string;
  summary: {
    title: string;
    width: number;
    height: number;
    commands: number;
    elements: number;
    variables: string[];
    events: number;
    timers: number;
    functions: number;
    errors: number;
    warnings: number;
  };
}

export interface MashScriptMountOptions {
  onLog?: (entry: MashScriptLogEntry) => void;
  onClearLog?: () => void;
  onTitleChange?: (title: string) => void;
  onSizeChange?: (width: number, height: number) => void;
  onPositionChange?: (x: number, y: number) => void;
  onIconChange?: (icon: string) => void;
  onBackgroundChange?: (bg: string) => void;
  onOpacityChange?: (opacity: number) => void;
  onResizableChange?: (resizable: boolean) => void;
  onDraggableChange?: (draggable: boolean) => void;
  onFullscreenChange?: (fullscreen: boolean) => void;
  onMinimize?: () => void;
  onMaximize?: () => void;
  onRestore?: () => void;
  onCloseWindow?: () => void;
  onFocus?: () => void;
  onCenter?: () => void;
  onRestart?: () => void;
}

export interface MashScriptSession {
  dispose: () => void;
  getVars: () => Record<string, any>;
  getTitle: () => string;
  getSize: () => { width: number; height: number };
  triggerLifecycle: (event: 'start' | 'close' | 'pause' | 'resume' | 'focus' | 'background') => void;
}

const MAX_EXEC_STEPS = 5000;
const MAX_LOOP_ITERS = 5000;
const MAX_TIMERS_PER_WINDOW = 16;
const MAX_EXPR_DEPTH = 32;
const MAX_CALL_DEPTH = 24;

// Shared in-memory module registry for export/import module inside MashScript
const mashModuleRegistry = new Map<string, MashScriptNode[]>();

// Starter keywords that allow safe slash-separated commands like:
//   create window "Hi" /set window size 400 300 /add text "Half = {x}"
// while NOT splitting math `10 / 2`, `a / b`, `https://...`, or `// comments`.
const SLASH_CMD_STARTER_RE =
  /^(create|close|open|minimize|maximize|restore|resize|move|set|add|start|end|else|group|center|hide|show|remove|change|delete|get|combine|convert|check|clear|if|repeat|for|break|continue|function|call|return|wait|stop|compare|calculate|handle|try|catch|on|read|save|rename|copy|list|export|import|notify|toast|sound|play|pause|resume|every|after|round|floor|ceil|ceiling|abs|absolute|random|min|minimum|max|maximum|load|update|filter|sort|count|find|store|parse|fade|slide|scale|rotate|bounce|shake|animate|log|debug|print|inspect|validate|define|use|send|fetch|request|revoke|sanitize|access|restart|increase|decrease|append|focus|disable|enable)\b/i;

function splitLineOnSafeSlashes(line: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let inQuote: '"' | "'" | null = null;
  let escaped = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      buf += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && inQuote) {
      buf += ch;
      escaped = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (!inQuote) inQuote = ch;
      else if (inQuote === ch) inQuote = null;
      buf += ch;
      continue;
    }
    if (!inQuote && ch === '#') {
      const prev = i > 0 ? line[i - 1] : '';
      if (i === 0 || /\s/.test(prev)) {
        const rest = line.slice(i + 1);
        if (!/^[0-9a-fA-F]{3,8}(\s|$)/.test(rest)) {
          break;
        }
      }
    }
    if (!inQuote && ch === '/' && line[i + 1] === '/') {
      // Keep URLs like http:// and https://
      const before = line.slice(Math.max(0, i - 6), i).toLowerCase();
      if (before.endsWith('http:') || before.endsWith('https:')) {
        buf += ch;
        continue;
      }
      break;
    }
    if (!inQuote && ch === '/') {
      const before = buf.trimEnd();
      const after = line.slice(i + 1);
      const afterTrim = after.trimStart();
      const prevChar = before[before.length - 1] || '';
      const startsWithCmd = SLASH_CMD_STARTER_RE.test(afterTrim);
      const prevLooksLikeOperand = /[0-9a-zA-Z_)]$/.test(before) && /^[\s]*[0-9(]/.test(after);
      const prevIsColon = prevChar === ':';
      const hasSpaceBefore = i > 0 && /\s/.test(line[i - 1]);
      // Split only when `/` clearly introduces a command (e.g. ` /set ...` or ` /add ...`)
      if (startsWithCmd && !prevLooksLikeOperand && !prevIsColon && (hasSpaceBefore || before.length === 0)) {
        if (before.trim()) parts.push(before.trim());
        buf = '';
        continue;
      }
    }
    buf += ch;
  }

  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

// --- Tokenizer: Supports BOTH normal newlines AND safe "/" command separators ---
export function splitMashScriptCommands(source: string): MashScriptCommand[] {
  const commands: MashScriptCommand[] = [];
  const lines = String(source || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const lineNum = lineIdx + 1;
    const rawLine = lines[lineIdx];
    const trimmedLine = rawLine.trim();
    if (!trimmedLine || trimmedLine.startsWith('#') || trimmedLine.startsWith('//')) continue;

    const segments = splitLineOnSafeSlashes(rawLine);
    for (const seg of segments) {
      if (seg) commands.push({ raw: seg, line: lineNum });
    }
  }

  return commands;
}

function tokenizeCommand(raw: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < raw.length) {
    while (i < raw.length && /\s/.test(raw[i])) i++;
    if (i >= raw.length) break;
    const ch = raw[i];
    if (ch === '"' || ch === "'") {
      const q = ch;
      let val = q;
      i++;
      while (i < raw.length) {
        if (raw[i] === '\\' && i + 1 < raw.length) {
          const next = raw[i + 1];
          val += next === 'n' ? '\n' : next === 't' ? '\t' : next;
          i += 2;
          continue;
        }
        val += raw[i];
        if (raw[i] === q) {
          i++;
          break;
        }
        i++;
      }
      tokens.push(val);
    } else {
      let val = '';
      while (i < raw.length && !/\s/.test(raw[i])) {
        val += raw[i];
        i++;
      }
      tokens.push(val);
    }
  }
  return tokens;
}

function unquote(token: string | undefined): string {
  if (!token) return '';
  if ((token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'"))) {
    return token.slice(1, -1);
  }
  return token;
}

function hasUnclosedQuote(raw: string): boolean {
  let inQuote: '"' | "'" | null = null;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (escaped) { escaped = false; continue; }
    if (ch === '\\' && inQuote) { escaped = true; continue; }
    if (ch === '"' || ch === "'") {
      if (!inQuote) inQuote = ch;
      else if (inQuote === ch) inQuote = null;
    }
  }
  return inQuote !== null;
}

function extractOptionalId(tokens: string[]): { rest: string[]; id?: string } {
  const idx = tokens.findIndex((t) => t.toLowerCase() === 'id');
  if (idx >= 0 && idx + 1 < tokens.length) {
    const id = unquote(tokens[idx + 1]).replace(/[^a-zA-Z0-9_]/g, '');
    const rest = [...tokens.slice(0, idx), ...tokens.slice(idx + 2)];
    return { rest, id: id || undefined };
  }
  return { rest: tokens };
}

function extractOptionalKw(tokens: string[], kw: string): { rest: string[]; value?: string } {
  const lower = kw.toLowerCase();
  const idx = tokens.findIndex((t) => t.toLowerCase() === lower);
  if (idx >= 0 && idx + 1 < tokens.length) {
    const value = unquote(tokens[idx + 1]);
    const rest = [...tokens.slice(0, idx), ...tokens.slice(idx + 2)];
    return { rest, value };
  }
  return { rest: tokens };
}

function extractTrailingOnEvent(tokens: string[]): { rest: string[]; event?: string } {
  const len = tokens.length;
  if (len >= 2 && tokens[len - 2].toLowerCase() === 'on') {
    const ev = tokens[len - 1].toLowerCase();
    return { rest: tokens.slice(0, len - 2), event: ev };
  }
  if (len >= 3 && tokens[len - 3].toLowerCase() === 'on') {
    const ev = `${tokens[len - 2]}_${tokens[len - 1]}`.toLowerCase();
    return { rest: tokens.slice(0, len - 3), event: ev };
  }
  return { rest: tokens };
}

function parseMsDuration(val: string, unit?: string): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 1000;
  const u = (unit || 'ms').toLowerCase();
  if (u.startsWith('s')) return Math.round(n * 1000);
  if (u.startsWith('m') && u !== 'ms') return Math.round(n * 60000);
  if (u.startsWith('h')) return Math.round(n * 3600000);
  return Math.round(n);
}

// --- Variable Interpolation ---
export function interpolateVars(template: string, vars: Record<string, any>): string {
  return String(template).replace(/\{([a-zA-Z_][a-zA-Z0-9_.]*)\}/g, (_, key: string) => {
    const parts = key.split('.');
    let val: any = vars[parts[0]];
    for (let i = 1; i < parts.length; i++) {
      if (val && typeof val === 'object') val = val[parts[i]];
      else { val = undefined; break; }
    }
    if (val === undefined || val === null) return '';
    if (Array.isArray(val)) return val.join(', ');
    if (typeof val === 'object') {
      try { return JSON.stringify(val); } catch { return String(val); }
    }
    return String(val);
  });
}

// --- Safe Expression Lexer & Recursive Descent Evaluator ---
interface ExprToken {
  type: 'num' | 'str' | 'bool' | 'id' | 'op' | 'paren';
  value: string;
}

function lexExpression(expr: string): ExprToken[] {
  const tokens: ExprToken[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '"' || ch === "'") {
      const q = ch;
      let str = '';
      i++;
      while (i < expr.length && expr[i] !== q) {
        if (expr[i] === '\\' && i + 1 < expr.length) { str += expr[i + 1]; i += 2; continue; }
        str += expr[i++];
      }
      i++;
      tokens.push({ type: 'str', value: str });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(expr[i + 1] || ''))) {
      let num = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) num += expr[i++];
      tokens.push({ type: 'num', value: num });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < expr.length && /[a-zA-Z0-9_.]/.test(expr[i])) id += expr[i++];
      const low = id.toLowerCase();
      if (low === 'true' || low === 'false') tokens.push({ type: 'bool', value: low });
      else if (low === 'and') tokens.push({ type: 'op', value: '&&' });
      else if (low === 'or') tokens.push({ type: 'op', value: '||' });
      else if (low === 'not') tokens.push({ type: 'op', value: '!' });
      else tokens.push({ type: 'id', value: id });
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if (['+', '-', '*', '/', '%', '=', '<', '>', '!'].includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (['(', ')', ','].includes(ch)) {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    i++;
  }
  return tokens;
}

function resolveVarPath(vars: Record<string, any>, name: string): any {
  const parts = name.split('.');
  let cur: any = vars[parts[0]];
  for (let i = 1; i < parts.length; i++) {
    if (cur && typeof cur === 'object') cur = cur[parts[i]];
    else return '';
  }
  return cur !== undefined ? cur : '';
}

function evalExpression(
  expr: string,
  vars: Record<string, any>,
  depth = 0
): any {
  if (depth > MAX_EXPR_DEPTH) return '';
  const trimmed = String(expr ?? '').trim();
  if (!trimmed) return '';
  const tokens = lexExpression(trimmed);
  if (tokens.length === 0) return '';

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseOr = (d: number): any => {
    let left = parseAnd(d + 1);
    while (peek()?.type === 'op' && peek()?.value === '||') {
      consume();
      const right = parseAnd(d + 1);
      left = Boolean(left) || Boolean(right);
    }
    return left;
  };

  const parseAnd = (d: number): any => {
    let left = parseCompare(d + 1);
    while (peek()?.type === 'op' && peek()?.value === '&&') {
      consume();
      const right = parseCompare(d + 1);
      left = Boolean(left) && Boolean(right);
    }
    return left;
  };

  const parseCompare = (d: number): any => {
    let left = parseAdd(d + 1);
    while (peek()?.type === 'op' && ['==', '=', '!=', '<', '<=', '>', '>='].includes(peek()!.value)) {
      const op = consume()!.value;
      const right = parseAdd(d + 1);
      if (op === '==' || op === '=') {
        if (typeof left === 'number' && typeof right === 'string' && right !== '' && !Number.isNaN(Number(right))) {
          left = left === Number(right);
        } else if (typeof right === 'number' && typeof left === 'string' && left !== '' && !Number.isNaN(Number(left))) {
          left = Number(left) === right;
        } else {
          left = String(left ?? '') === String(right ?? '');
        }
      } else if (op === '!=') {
        left = String(left ?? '') !== String(right ?? '');
      } else {
        const ln = Number(left);
        const rn = Number(right);
        if (!Number.isNaN(ln) && !Number.isNaN(rn)) {
          if (op === '<') left = ln < rn;
          if (op === '<=') left = ln <= rn;
          if (op === '>') left = ln > rn;
          if (op === '>=') left = ln >= rn;
        } else {
          if (op === '<') left = String(left ?? '') < String(right ?? '');
          if (op === '<=') left = String(left ?? '') <= String(right ?? '');
          if (op === '>') left = String(left ?? '') > String(right ?? '');
          if (op === '>=') left = String(left ?? '') >= String(right ?? '');
        }
      }
    }
    return left;
  };

  const parseAdd = (d: number): any => {
    let left = parseMul(d + 1);
    while (peek()?.type === 'op' && (peek()?.value === '+' || peek()?.value === '-')) {
      const op = consume()!.value;
      const right = parseMul(d + 1);
      if (op === '+') {
        if (typeof left === 'string' || typeof right === 'string') {
          const rn = Number(right);
          if (typeof left === 'number' && !Number.isNaN(rn) && String(right).trim() !== '') left = left + rn;
          else left = `${left ?? ''}${right ?? ''}`;
        } else {
          left = (Number(left) || 0) + (Number(right) || 0);
        }
      } else {
        left = (Number(left) || 0) - (Number(right) || 0);
      }
    }
    return left;
  };

  const parseMul = (d: number): any => {
    let left = parseUnary(d + 1);
    while (peek()?.type === 'op' && ['*', '/', '%'].includes(peek()!.value)) {
      const op = consume()!.value;
      const right = parseUnary(d + 1);
      const ln = Number(left) || 0;
      const rn = Number(right) || 0;
      if (op === '*') left = ln * rn;
      if (op === '/') left = rn === 0 ? 0 : ln / rn;
      if (op === '%') left = rn === 0 ? 0 : ln % rn;
    }
    return left;
  };

  const parseUnary = (d: number): any => {
    if (d > MAX_EXPR_DEPTH) return 0;
    const t = peek();
    if (t?.type === 'op' && t.value === '-') { consume(); return -(Number(parseUnary(d + 1)) || 0); }
    if (t?.type === 'op' && t.value === '!') { consume(); return !Boolean(parseUnary(d + 1)); }
    return parsePrimary(d + 1);
  };

  const parsePrimary = (d: number): any => {
    const t = consume();
    if (!t) return '';
    if (t.type === 'num') return Number(t.value);
    if (t.type === 'bool') return t.value === 'true';
    if (t.type === 'str') return interpolateVars(t.value, vars);
    if (t.type === 'paren' && t.value === '(') {
      const v = parseOr(d + 1);
      if (peek()?.type === 'paren' && peek()?.value === ')') consume();
      return v;
    }
    if (t.type === 'id') {
      if (peek()?.type === 'paren' && peek()?.value === '(') {
        consume();
        const args: any[] = [];
        while (peek() && !(peek()!.type === 'paren' && peek()!.value === ')')) {
          args.push(parseOr(d + 1));
          if (peek()?.type === 'paren' && peek()?.value === ',') consume();
          else break;
        }
        if (peek()?.type === 'paren' && peek()?.value === ')') consume();
        switch (t.value.toLowerCase()) {
          case 'round': return Math.round(Number(args[0]) || 0);
          case 'floor': return Math.floor(Number(args[0]) || 0);
          case 'ceil':
          case 'ceiling': return Math.ceil(Number(args[0]) || 0);
          case 'abs': return Math.abs(Number(args[0]) || 0);
          case 'sqrt': return Math.sqrt(Math.max(0, Number(args[0]) || 0));
          case 'pow': return Math.pow(Number(args[0]) || 0, Number(args[1]) || 0);
          case 'min': return Math.min(...args.map((a) => Number(a) || 0));
          case 'max': return Math.max(...args.map((a) => Number(a) || 0));
          case 'random': {
            const lo = Number(args[0]) || 0;
            const hi = args.length > 1 ? Number(args[1]) : 100;
            return Math.floor(Math.random() * (hi - lo + 1)) + lo;
          }
          case 'length': return Array.isArray(args[0]) ? args[0].length : String(args[0] ?? '').length;
          case 'upper': return String(args[0] ?? '').toUpperCase();
          case 'lower': return String(args[0] ?? '').toLowerCase();
          case 'trim': return String(args[0] ?? '').trim();
          case 'contains': return String(args[0] ?? '').toLowerCase().includes(String(args[1] ?? '').toLowerCase());
          case 'replace': return String(args[0] ?? '').replace(String(args[1] ?? ''), String(args[2] ?? ''));
          case 'now': return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          default: return 0;
        }
      }
      return resolveVarPath(vars, t.value);
    }
    return '';
  };

  return parseOr(depth);
}

function sanitizeColor(val: string): string | null {
  const c = String(val || '').trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(c)) return c;
  if (/^[a-zA-Z]{3,24}$/.test(c)) return c;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(0|1|0?\.\d+))?\s*\)$/.test(c)) return c;
  return null;
}

function sanitizeNumberRange(val: any, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function parseListString(raw: any): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x));
  return String(raw || '').split(',').map((s) => s.trim()).filter(Boolean);
}

// --- Parser ---
interface OpenFrame {
  node: MashScriptNode;
  line: number;
  mode: 'body' | 'else' | 'elseif';
  elseIfIdx?: number;
}

const KNOWN_EVENTS = new Set([
  'click',
  'double_click',
  'hover',
  'change',
  'input',
  'submit',
  'focus',
  'blur',
  'key_press',
  'key_release',
  'window_open',
  'window_close',
  'timer',
  'drag',
  'drop',
  'scroll',
  'selection_change'
]);

const KNOWN_LIFECYCLE = new Set(['start', 'close', 'pause', 'resume', 'focus', 'background']);

export function parseMashScript(source: string): MashScriptParseResult {
  const commands = splitMashScriptCommands(source);
  const rootAst: MashScriptNode[] = [];
  const diagnostics: MashScriptDiagnostic[] = [];
  const stack: OpenFrame[] = [];

  let title = 'MashScript App';
  let width = 480;
  let height = 360;

  const currentList = (): MashScriptNode[] => {
    if (stack.length === 0) return rootAst;
    const top = stack[stack.length - 1];
    if (top.mode === 'else') {
      if (!top.node.elseBody) top.node.elseBody = [];
      return top.node.elseBody;
    }
    if (top.mode === 'elseif' && top.elseIfIdx !== undefined && top.node.elseIfBranches) {
      return top.node.elseIfBranches[top.elseIfIdx].body;
    }
    if (!top.node.body) top.node.body = [];
    return top.node.body;
  };

  const pushNode = (node: MashScriptNode) => currentList().push(node);

  const openBlock = (node: MashScriptNode) => {
    node.body = node.body || [];
    pushNode(node);
    stack.push({ node, line: node.line, mode: 'body' });
  };

  const closeBlock = (expected?: string, line?: number) => {
    if (stack.length === 0) {
      diagnostics.push({
        level: 'warning',
        line: line || 1,
        message: `Extra "end${expected ? ` ${expected}` : ''}" with no matching opening block.`
      });
      return;
    }
    stack.pop();
  };

  for (const cmd of commands) {
    const { raw, line } = cmd;
    if (hasUnclosedQuote(raw)) {
      diagnostics.push({ level: 'error', line, message: 'Unclosed quote in command.', hint: 'Make sure every " has a closing ".' });
      continue;
    }
    const tokens = tokenizeCommand(raw);
    if (tokens.length === 0) continue;

    const lower = tokens.map((t) => t.toLowerCase());
    const t0 = lower[0];
    const t1 = lower[1] || '';
    const t2 = lower[2] || '';
    const t3 = lower[3] || '';

    // Add code comment command
    if (t0 === 'add' && t1 === 'code' && t2 === 'comment') continue;

    // --- Block closers / branches ---
    if (t0 === 'end') {
      closeBlock(tokens[1], line);
      continue;
    }
    if (t0 === 'else' && t1 === 'if') {
      const top = stack[stack.length - 1];
      if (!top || top.node.kind !== 'if') {
        diagnostics.push({ level: 'error', line, message: '"else if" must appear inside an "if" block.' });
        continue;
      }
      const cond = raw.replace(/^else\s+if\s+/i, '').trim();
      if (!top.node.elseIfBranches) top.node.elseIfBranches = [];
      top.node.elseIfBranches.push({ condition: cond, body: [], line });
      top.mode = 'elseif';
      top.elseIfIdx = top.node.elseIfBranches.length - 1;
      continue;
    }
    if (t0 === 'else') {
      const top = stack[stack.length - 1];
      if (!top || top.node.kind !== 'if') {
        diagnostics.push({ level: 'error', line, message: '"else" must appear inside an "if" block.' });
        continue;
      }
      top.mode = 'else';
      top.node.elseBody = top.node.elseBody || [];
      continue;
    }
    if (t0 === 'catch') {
      const top = stack[stack.length - 1];
      if (!top || top.node.kind !== 'try_catch') {
        diagnostics.push({ level: 'error', line, message: '"catch" must appear inside a "try" block.' });
        continue;
      }
      top.node.props.errorVar = tokens[1] ? unquote(tokens[1]) : 'error';
      top.mode = 'else';
      top.node.elseBody = top.node.elseBody || [];
      continue;
    }

    // --- 1. Window Management ---
    if (t0 === 'create' && t1 === 'window') {
      const wt = unquote(tokens.slice(2).join(' ')) || 'MashScript App';
      title = wt;
      pushNode({ kind: 'window_create', line, props: { title: wt } });
      continue;
    }
    if (t0 === 'open' && t1 === 'window') {
      const wt = unquote(tokens.slice(2).join(' ')) || title;
      title = wt;
      pushNode({ kind: 'window_open', line, props: { title: wt } });
      continue;
    }
    if (t0 === 'close' && t1 === 'window') { pushNode({ kind: 'window_close', line, props: {} }); continue; }
    if (t0 === 'minimize' && t1 === 'window') { pushNode({ kind: 'window_minimize', line, props: {} }); continue; }
    if (t0 === 'maximize' && t1 === 'window') { pushNode({ kind: 'window_maximize', line, props: {} }); continue; }
    if (t0 === 'restore' && t1 === 'window') { pushNode({ kind: 'window_restore', line, props: {} }); continue; }
    if (t0 === 'focus' && t1 === 'window') { pushNode({ kind: 'window_focus', line, props: {} }); continue; }
    if (t0 === 'center' && t1 === 'window') { pushNode({ kind: 'window_center', line, props: {} }); continue; }
    if (t0 === 'resize' && t1 === 'window') {
      const w = sanitizeNumberRange(tokens[2], 260, 1280, width);
      const h = sanitizeNumberRange(tokens[3], 180, 900, height);
      width = w; height = h;
      pushNode({ kind: 'window_resize', line, props: { width: w, height: h } });
      continue;
    }
    if (t0 === 'move' && t1 === 'window') {
      pushNode({ kind: 'window_move', line, props: { x: Number(tokens[2]) || 0, y: Number(tokens[3]) || 0 } });
      continue;
    }
    if (t0 === 'set' && t1 === 'window') {
      if (t2 === 'size') {
        const w = sanitizeNumberRange(tokens[3], 260, 1280, width);
        const h = sanitizeNumberRange(tokens[4], 180, 900, height);
        width = w; height = h;
        pushNode({ kind: 'window_size', line, props: { width: w, height: h } });
        continue;
      }
      if (t2 === 'position') {
        pushNode({ kind: 'window_position', line, props: { x: Number(tokens[3]) || 0, y: Number(tokens[4]) || 0 } });
        continue;
      }
      if (t2 === 'title') {
        const nt = unquote(tokens.slice(3).join(' '));
        title = nt || title;
        pushNode({ kind: 'window_title', line, props: { title: nt } });
        continue;
      }
      if (t2 === 'icon') { pushNode({ kind: 'window_icon', line, props: { icon: unquote(tokens[3]) } }); continue; }
      if (t2 === 'bg' || t2 === 'background') { pushNode({ kind: 'window_bg', line, props: { color: unquote(tokens.slice(3).join(' ')) } }); continue; }
      if (t2 === 'opacity') { pushNode({ kind: 'window_opacity', line, props: { value: Number(tokens[3]) } }); continue; }
      if (t2 === 'resizable') { pushNode({ kind: 'window_resizable', line, props: { value: t3 !== 'false' } }); continue; }
      if (t2 === 'draggable') { pushNode({ kind: 'window_draggable', line, props: { value: t3 !== 'false' } }); continue; }
      if (t2 === 'fullscreen') { pushNode({ kind: 'window_fullscreen', line, props: { value: t3 !== 'false' } }); continue; }
      if (t2 === 'padding') { pushNode({ kind: 'window_padding', line, props: { value: sanitizeNumberRange(tokens[3], 0, 80, 16) } }); continue; }
      if (t2 === 'gap' || t2 === 'spacing') { pushNode({ kind: 'window_gap', line, props: { value: sanitizeNumberRange(tokens[3], 0, 60, 10) } }); continue; }
      if (t2 === 'radius') { pushNode({ kind: 'window_radius', line, props: { value: sanitizeNumberRange(tokens[3], 0, 999, 8) } }); continue; }
      if (t2 === 'font') { pushNode({ kind: 'window_font', line, props: { value: unquote(tokens.slice(3).join(' ')) } }); continue; }
    }

    // --- 3. Layout Blocks ---
    if (t0 === 'start' && t1 === 'row') {
      const { id } = extractOptionalId(tokens.slice(2));
      openBlock({ kind: 'row', line, props: { id } });
      continue;
    }
    if (t0 === 'start' && t1 === 'column') {
      const { id } = extractOptionalId(tokens.slice(2));
      openBlock({ kind: 'column', line, props: { id } });
      continue;
    }
    if (t0 === 'start' && t1 === 'grid') {
      const { rest, id } = extractOptionalId(tokens.slice(2));
      const cols = sanitizeNumberRange(rest[0], 1, 6, 2);
      openBlock({ kind: 'grid', line, props: { columns: cols, id } });
      continue;
    }
    if ((t0 === 'add' || t0 === 'start') && t1 === 'card') {
      const { rest, id } = extractOptionalId(tokens.slice(2));
      openBlock({ kind: 'card', line, props: { title: unquote(rest.join(' ')), id } });
      continue;
    }
    if (t0 === 'group' && t1 === 'elements') {
      const { rest, id } = extractOptionalId(tokens.slice(2));
      openBlock({ kind: 'group', line, props: { title: unquote(rest.join(' ')), id } });
      continue;
    }
    if (t0 === 'center' && t1 === 'element') {
      pushNode({ kind: 'center_element', line, props: { target: unquote(tokens[2]) } });
      continue;
    }
    if (t0 === 'move' && t1 === 'element') {
      const toIdx = lower.indexOf('to');
      const target = unquote(tokens[2]);
      const dest = toIdx > 2 ? unquote(tokens[toIdx + 1]) : '';
      pushNode({ kind: 'move_element', line, props: { target, dest } });
      continue;
    }
    if (t0 === 'remove' && t1 === 'element') {
      pushNode({ kind: 'remove_element', line, props: { target: unquote(tokens[2]) } });
      continue;
    }
    if (t0 === 'hide') {
      const target = t1 === 'element' ? unquote(tokens[2]) : unquote(tokens[1]);
      pushNode({ kind: 'show_hide', line, props: { target, visible: false } });
      continue;
    }
    if (t0 === 'show' && !['alert', 'dialog', 'confirmation', 'confirm', 'error', 'warning'].includes(t1)) {
      const target = t1 === 'element' ? unquote(tokens[2]) : unquote(tokens[1]);
      pushNode({ kind: 'show_hide', line, props: { target, visible: true } });
      continue;
    }
    if (t0 === 'disable' || t0 === 'enable') {
      pushNode({ kind: 'enable_disable', line, props: { target: unquote(tokens[1]), enabled: t0 === 'enable' } });
      continue;
    }
    if (t0 === 'focus') {
      pushNode({ kind: 'focus_element', line, props: { target: unquote(tokens[1]) } });
      continue;
    }

    // --- 2. UI Elements ---
    if (t0 === 'add') {
      // List item helper: add item "X" to listId | add item "X" to collection "Y"
      if (t1 === 'item') {
        const toCollIdx = lower.indexOf('collection');
        if (toCollIdx >= 0) {
          const itemExpr = unquote(tokens.slice(2, lower.indexOf('to')).join(' '));
          const collName = unquote(tokens[toCollIdx + 1]);
          pushNode({ kind: 'collection_op', line, props: { op: 'add', collection: collName, value: itemExpr } });
          continue;
        }
        const toIdx = lower.indexOf('to');
        if (toIdx >= 0) {
          const val = unquote(tokens.slice(2, toIdx).join(' '));
          const listId = unquote(tokens[toIdx + 1]);
          pushNode({ kind: 'list_add', line, props: { listId, value: val } });
          continue;
        }
      }
      if (t1 === 'spacer') { pushNode({ kind: 'spacer', line, props: { size: sanitizeNumberRange(tokens[2], 4, 120, 12) } }); continue; }
      if (t1 === 'divider') { pushNode({ kind: 'divider', line, props: {} }); continue; }
      if (t1 === 'clock') { pushNode({ kind: 'clock', line, props: { id: extractOptionalId(tokens.slice(2)).id } }); continue; }
      if (t1 === 'date' && t2 !== 'picker') { pushNode({ kind: 'date_display', line, props: { id: extractOptionalId(tokens.slice(2)).id } }); continue; }

      // Multi-word UI element types
      const isPasswordInput = t1 === 'password' && t2 === 'input';
      const isRadioBtn = t1 === 'radio' && t2 === 'button';
      const isProgressBar = t1 === 'progress' && t2 === 'bar';
      const isLoadingSpinner = t1 === 'loading' && t2 === 'spinner';
      const isSearchBar = t1 === 'search' && t2 === 'bar';
      const isDatePicker = t1 === 'date' && t2 === 'picker';
      const isColorPicker = t1 === 'color' && t2 === 'picker';
      const isFilePicker = t1 === 'file' && t2 === 'picker';

      const baseIdx = (isPasswordInput || isRadioBtn || isProgressBar || isLoadingSpinner || isSearchBar || isDatePicker || isColorPicker || isFilePicker) ? 3 : 2;
      const tailRaw = tokens.slice(baseIdx);
      const evInfo = extractTrailingOnEvent(tailRaw);
      const idInfo = extractOptionalId(evInfo.rest);
      const tail = idInfo.rest;
      const elId = idInfo.id;

      if (t1 === 'heading' || t1 === 'subheading' || t1 === 'text' || t1 === 'paragraph' || t1 === 'quote' || t1 === 'badge' || t1 === 'code') {
        const kind = t1 as MashScriptNodeKind;
        pushNode({ kind, line, props: { text: unquote(tail.join(' ')), id: elId } });
        continue;
      }
      if (t1 === 'metric') {
        pushNode({ kind: 'metric', line, props: { label: unquote(tail[0]), value: unquote(tail[1] || '0'), id: elId } });
        continue;
      }
      if (t1 === 'icon') {
        const sizeKw = extractOptionalKw(tail, 'size');
        pushNode({ kind: 'icon', line, props: { name: unquote(sizeKw.rest[0] || 'star'), size: sanitizeNumberRange(sizeKw.value, 12, 64, 18), id: elId } });
        continue;
      }
      if (t1 === 'alert' || t1 === 'notification') {
        const toneKw = extractOptionalKw(tail, 'tone');
        pushNode({ kind: t1 === 'notification' ? 'notification_banner' : 'alert', line, props: { text: unquote(toneKw.rest.join(' ')), tone: toneKw.value || 'info', id: elId } });
        continue;
      }
      if (t1 === 'progress' || isProgressBar) {
        const maxKw = extractOptionalKw(tail, 'max');
        pushNode({ kind: 'progress', line, props: { value: unquote(maxKw.rest[0] || '0'), max: maxKw.value || '100', id: elId } });
        continue;
      }
      if (isLoadingSpinner || t1 === 'spinner') {
        pushNode({ kind: 'spinner', line, props: { label: unquote(tail.join(' ')) || 'Loading...', id: elId } });
        continue;
      }
      if (t1 === 'image') {
        const capKw = extractOptionalKw(tail, 'caption');
        pushNode({ kind: 'image', line, props: { src: unquote(capKw.rest[0]), caption: capKw.value || '', id: elId } });
        continue;
      }
      if (t1 === 'audio') {
        pushNode({ kind: 'audio', line, props: { src: unquote(tail[0]), id: elId } });
        continue;
      }
      if (t1 === 'video') {
        pushNode({ kind: 'video', line, props: { src: unquote(tail[0]), id: elId } });
        continue;
      }
      if (t1 === 'avatar') {
        pushNode({ kind: 'avatar', line, props: { name: unquote(tail.join(' ')) || 'User', id: elId } });
        continue;
      }
      if (t1 === 'link') {
        pushNode({ kind: 'link', line, props: { label: unquote(tail[0] || 'Link'), url: unquote(tail[1] || tail[0] || ''), id: elId } });
        continue;
      }
      if (t1 === 'tooltip') {
        const txtKw = extractOptionalKw(tail, 'text');
        pushNode({ kind: 'tooltip', line, props: { label: unquote(txtKw.rest.join(' ')), tip: txtKw.value || '', id: elId } });
        continue;
      }
      if (t1 === 'tabs') {
        pushNode({ kind: 'tabs', line, props: { items: unquote(tail.join(' ')), id: elId } });
        continue;
      }
      if (t1 === 'accordion') {
        pushNode({ kind: 'accordion', line, props: { title: unquote(tail[0] || 'Details'), content: unquote(tail[1] || ''), id: elId } });
        continue;
      }
      if (t1 === 'modal') {
        pushNode({ kind: 'modal', line, props: { title: unquote(tail[0] || 'Dialog'), message: unquote(tail[1] || ''), id: elId } });
        continue;
      }
      if (t1 === 'menu') {
        pushNode({ kind: 'menu', line, props: { items: unquote(tail.join(' ')), id: elId } });
        continue;
      }
      if (t1 === 'table') {
        pushNode({ kind: 'table', line, props: { rows: unquote(tail.join(' ')), id: elId } });
        continue;
      }
      if (t1 === 'chart') {
        const vKw = extractOptionalKw(tail, 'values');
        const lKw = extractOptionalKw(vKw.rest, 'labels');
        const tyKw = extractOptionalKw(lKw.rest, 'type');
        pushNode({
          kind: 'chart',
          line,
          props: {
            title: unquote(tyKw.rest.join(' ')),
            values: vKw.value || '10, 25, 18, 40',
            labels: lKw.value || '',
            chartType: tyKw.value === 'line' ? 'line' : 'bar',
            id: elId
          }
        });
        continue;
      }
      if (t1 === 'pagination') {
        const totKw = extractOptionalKw(tail, 'total');
        const curKw = extractOptionalKw(totKw.rest, 'current');
        pushNode({ kind: 'pagination', line, props: { total: sanitizeNumberRange(totKw.value, 1, 50, 5), current: sanitizeNumberRange(curKw.value, 1, 50, 1), id: elId } });
        continue;
      }
      if (t1 === 'breadcrumb') {
        pushNode({ kind: 'breadcrumb', line, props: { items: unquote(tail.join(' ')), id: elId } });
        continue;
      }
      if (isSearchBar) {
        pushNode({ kind: 'searchbar', line, props: { placeholder: unquote(tail.join(' ')) || 'Search...', id: elId } });
        continue;
      }
      if (t1 === 'button') {
        const btnNode: MashScriptNode = { kind: 'button', line, props: { text: unquote(tail.join(' ')) || 'Button', id: elId } };
        if (evInfo.event) {
          pushNode(btnNode);
          const evNode: MashScriptNode = { kind: 'on_event', line, props: { event: evInfo.event, attachToPrev: true }, body: [] };
          openBlock(evNode);
        } else {
          pushNode(btnNode);
        }
        continue;
      }
      if (t1 === 'input' || isPasswordInput || t1 === 'password' || t1 === 'textarea') {
        const valKw = extractOptionalKw(tail, 'value');
        const kind: MashScriptNodeKind = isPasswordInput || t1 === 'password' ? 'password_input' : t1 === 'textarea' ? 'textarea' : 'input';
        pushNode({ kind, line, props: { placeholder: unquote(valKw.rest.join(' ')), value: valKw.value || '', id: elId } });
        continue;
      }
      if (t1 === 'number') {
        const minKw = extractOptionalKw(tail, 'min');
        const maxKw = extractOptionalKw(minKw.rest, 'max');
        const valKw = extractOptionalKw(maxKw.rest, 'value');
        pushNode({ kind: 'number_input', line, props: { label: unquote(valKw.rest.join(' ')), min: minKw.value, max: maxKw.value, value: valKw.value || '0', id: elId } });
        continue;
      }
      if (t1 === 'toggle' || t1 === 'checkbox') {
        const valKw = extractOptionalKw(tail, 'value');
        pushNode({ kind: t1, line, props: { label: unquote(valKw.rest.join(' ')), value: valKw.value === 'true', id: elId } });
        continue;
      }
      if (isRadioBtn || t1 === 'radio') {
        pushNode({ kind: 'radio', line, props: { items: unquote(tail.join(' ')), id: elId } });
        continue;
      }
      if (t1 === 'slider') {
        const minKw = extractOptionalKw(tail, 'min');
        const maxKw = extractOptionalKw(minKw.rest, 'max');
        const valKw = extractOptionalKw(maxKw.rest, 'value');
        const lblKw = extractOptionalKw(valKw.rest, 'label');
        pushNode({ kind: 'slider', line, props: { min: Number(minKw.value ?? 0), max: Number(maxKw.value ?? 100), value: Number(valKw.value ?? 50), label: lblKw.value || unquote(lblKw.rest.join(' ')), id: elId } });
        continue;
      }
      if (t1 === 'dropdown') {
        pushNode({ kind: 'dropdown', line, props: { items: unquote(tail.join(' ')), id: elId } });
        continue;
      }
      if (t1 === 'colorpicker' || isColorPicker) {
        const valKw = extractOptionalKw(tail, 'value');
        pushNode({ kind: 'colorpicker', line, props: { value: valKw.value || '#38bdf8', id: elId } });
        continue;
      }
      if (t1 === 'datepicker' || isDatePicker) {
        const valKw = extractOptionalKw(tail, 'value');
        pushNode({ kind: 'datepicker', line, props: { value: valKw.value || '', id: elId } });
        continue;
      }
      if (t1 === 'filepicker' || isFilePicker) {
        pushNode({ kind: 'filepicker', line, props: { id: elId } });
        continue;
      }
      if (t1 === 'rating') {
        const maxKw = extractOptionalKw(tail, 'max');
        const valKw = extractOptionalKw(maxKw.rest, 'value');
        pushNode({ kind: 'rating', line, props: { max: sanitizeNumberRange(maxKw.value, 1, 10, 5), value: sanitizeNumberRange(valKw.value, 0, 10, 3), id: elId } });
        continue;
      }
      if (t1 === 'counter') {
        const valKw = extractOptionalKw(tail, 'value');
        pushNode({ kind: 'counter', line, props: { value: Number(valKw.value ?? 0), id: elId } });
        continue;
      }
      if (t1 === 'list') {
        const itemsKw = extractOptionalKw(tail, 'items');
        pushNode({ kind: 'list', line, props: { items: itemsKw.value ?? unquote(itemsKw.rest.join(' ')), id: elId } });
        continue;
      }

      // Math fallback: `add <expr> to <var>`
      const toIdx = lower.indexOf('to');
      if (toIdx >= 2) {
        const expr = tokens.slice(1, toIdx).join(' ');
        const targetVar = unquote(tokens[toIdx + 1]);
        pushNode({ kind: 'math_op', line, props: { op: 'add', target: targetVar, expr } });
        continue;
      }
    }

    // --- 4. List & Collection Removals ---
    if (t0 === 'remove' && t1 === 'item') {
      const fromCollIdx = lower.indexOf('collection');
      if (fromCollIdx >= 0) {
        const val = unquote(tokens.slice(2, lower.indexOf('from')).join(' '));
        const coll = unquote(tokens[fromCollIdx + 1]);
        pushNode({ kind: 'collection_op', line, props: { op: 'remove', collection: coll, value: val } });
        continue;
      }
      const fromIdx = lower.indexOf('from');
      if (fromIdx >= 0) {
        pushNode({ kind: 'list_remove', line, props: { value: unquote(tokens.slice(2, fromIdx).join(' ')), listId: unquote(tokens[fromIdx + 1]) } });
        continue;
      }
    }

    // --- 5. Developer Tools & App Metadata ---
    if (t0 === 'set' && t1 === 'app' && ['name', 'version', 'icon', 'description', 'author'].includes(t2)) {
      pushNode({ kind: 'set_app_meta', line, props: { key: t2, value: unquote(tokens.slice(3).join(' ')) } });
      continue;
    }
    if (t0 === 'get' && t1 === 'app' && (t2 === 'version' || t2 === 'information' || t2 === 'info')) {
      const intoIdx = lower.indexOf('into');
      const target = intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : t2 === 'version' ? 'appVersion' : 'appInfo';
      pushNode({ kind: 'get_app_meta', line, props: { key: t2 === 'version' ? 'version' : 'info', target } });
      continue;
    }
    if (t0 === 'log' || t0 === 'debug' || t0 === 'print') {
      pushNode({ kind: 'log', line, props: { level: t0 === 'debug' ? 'info' : 'log', text: unquote(tokens.slice(1).join(' ')) } });
      continue;
    }
    if (t0 === 'show' && (t1 === 'error' || t1 === 'warning')) {
      pushNode({ kind: 'log', line, props: { level: t1 === 'error' ? 'error' : 'warn', text: unquote(tokens.slice(2).join(' ')) } });
      continue;
    }
    if (t0 === 'clear' && t1 === 'console') { pushNode({ kind: 'clear_console', line, props: {} }); continue; }
    if (t0 === 'inspect' && t1 === 'variable') { pushNode({ kind: 'inspect_var', line, props: { name: unquote(tokens[2]) } }); continue; }
    if (t0 === 'validate' && t1 === 'app') {
      const intoIdx = lower.indexOf('into');
      pushNode({ kind: 'validate_app', line, props: { target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'validationReport' } });
      continue;
    }
    if (t0 === 'define' && (t1 === 'component' || (t1 === 'reusable' && t2 === 'component'))) {
      const name = unquote(tokens[t1 === 'reusable' ? 3 : 2] || 'component');
      openBlock({ kind: 'component_def', line, props: { name } });
      continue;
    }
    if (t0 === 'use' && t1 === 'component') {
      pushNode({ kind: 'component_use', line, props: { name: unquote(tokens[2]) } });
      continue;
    }
    if (t0 === 'export' && t1 === 'module') {
      pushNode({ kind: 'module_export', line, props: { name: unquote(tokens[2]) } });
      continue;
    }
    if (t0 === 'import' && t1 === 'module') {
      pushNode({ kind: 'module_import', line, props: { name: unquote(tokens[2]) } });
      continue;
    }

    // --- 17. Security & Permissions ---
    if (t0 === 'define' && (t1 === 'permission' || t1 === 'permissions' || (t1 === 'app' && t2 === 'permissions'))) {
      const startIdx = t1 === 'app' ? 3 : 2;
      pushNode({ kind: 'perm_op', line, props: { op: 'define', value: unquote(tokens.slice(startIdx).join(' ')) } });
      continue;
    }
    if ((t0 === 'request' || t0 === 'check' || t0 === 'revoke') && t1 === 'permission') {
      const intoIdx = lower.indexOf('into');
      const permEnd = intoIdx >= 0 ? intoIdx : tokens.length;
      pushNode({ kind: 'perm_op', line, props: { op: t0, value: unquote(tokens.slice(2, permEnd).join(' ')), target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : '' } });
      continue;
    }
    if (t0 === 'validate' && t1 === 'input') {
      const intoIdx = lower.indexOf('into');
      const target = intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'isValid';
      const val = unquote(tokens[2]);
      const rule = unquote(tokens[3] || 'required');
      pushNode({ kind: 'validate_input', line, props: { value: val, rule, target } });
      continue;
    }
    if (t0 === 'sanitize' && t1 === 'text') {
      const intoIdx = lower.indexOf('into');
      const target = intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'cleanText';
      const val = unquote(tokens.slice(2, intoIdx >= 0 ? intoIdx : tokens.length).join(' '));
      pushNode({ kind: 'sanitize_text', line, props: { value: val, target } });
      continue;
    }
    if (t0 === 'check' && t1 === 'app' && t2 === 'identity') {
      const intoIdx = lower.indexOf('into');
      pushNode({ kind: 'check_identity', line, props: { target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'appIdentity' } });
      continue;
    }
    if (t0 === 'access' && t1 === 'sandbox') {
      const intoIdx = lower.indexOf('into');
      pushNode({ kind: 'access_sandbox', line, props: { target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'sandboxPath' } });
      continue;
    }
    if (t0 === 'handle' && (t1 === 'error' || (t1 === 'permission' && t2 === 'denied') || (t1 === 'security' && t2 === 'error') || (t1 === 'network' && t2 === 'error'))) {
      const kindKey = t1 === 'error' ? 'error' : t1;
      openBlock({ kind: 'handle_error', line, props: { channel: kindKey } });
      continue;
    }

    // --- 18. App Lifecycle ---
    if (t0 === 'on' && t1 === 'app' && KNOWN_LIFECYCLE.has(t2)) {
      openBlock({ kind: 'lifecycle_hook', line, props: { event: t2 } });
      continue;
    }
    if ((t0 === 'save' || t0 === 'restore') && t1 === 'app' && t2 === 'state') {
      pushNode({ kind: 'state_op', line, props: { op: t0 } });
      continue;
    }
    if (t0 === 'restart' && t1 === 'app') {
      pushNode({ kind: 'restart_app', line, props: {} });
      continue;
    }

    // --- 16. Networking ---
    if ((t0 === 'send' || t0 === 'get' || t0 === 'post') && t1 === 'request') {
      const intoIdx = lower.indexOf('into');
      const bodyKw = extractOptionalKw(tokens.slice(2, intoIdx >= 0 ? intoIdx : tokens.length), 'body');
      const method = t0 === 'post' ? 'POST' : 'GET';
      pushNode({
        kind: 'net_request',
        line,
        props: {
          method,
          url: unquote(bodyKw.rest[0]),
          body: bodyKw.value || '',
          target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'response'
        }
      });
      continue;
    }
    if (t0 === 'fetch' && t1 === 'data') {
      const intoIdx = lower.indexOf('into');
      pushNode({
        kind: 'net_request',
        line,
        props: {
          method: 'GET',
          url: unquote(tokens[2]),
          body: '',
          target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'fetchedData'
        }
      });
      continue;
    }
    if (t0 === 'parse' && t1 === 'response') {
      const intoIdx = lower.indexOf('into');
      pushNode({ kind: 'net_parse', line, props: { source: unquote(tokens[2]), target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'parsedData' } });
      continue;
    }
    if (t0 === 'check' && t1 === 'connection' && t2 === 'status') {
      const intoIdx = lower.indexOf('into');
      pushNode({ kind: 'net_status', line, props: { target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'connectionStatus' } });
      continue;
    }
    if (t0 === 'set' && t1 === 'request' && t2 === 'timeout') {
      pushNode({ kind: 'net_timeout', line, props: { ms: sanitizeNumberRange(tokens[3], 500, 30000, 8000) } });
      continue;
    }

    // --- 8. File System ---
    if (t0 === 'save' && t1 === 'file') {
      pushNode({ kind: 'save_file', line, props: { fileName: unquote(tokens[2]), content: unquote(tokens.slice(3).join(' ')) } });
      continue;
    }
    if (t0 === 'read' && t1 === 'file') {
      const intoIdx = lower.indexOf('into');
      pushNode({ kind: 'read_file', line, props: { fileName: unquote(tokens[2]), targetVar: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'fileContent' } });
      continue;
    }
    if (t0 === 'delete' && t1 === 'file') { pushNode({ kind: 'delete_file', line, props: { fileName: unquote(tokens[2]) } }); continue; }
    if (t0 === 'rename' && t1 === 'file') {
      const toIdx = lower.indexOf('to');
      pushNode({ kind: 'rename_file', line, props: { fileName: unquote(tokens[2]), newName: toIdx >= 0 ? unquote(tokens[toIdx + 1]) : unquote(tokens[3]) } });
      continue;
    }
    if (t0 === 'copy' && t1 === 'file') {
      const toIdx = lower.indexOf('to');
      pushNode({ kind: 'copy_file', line, props: { fileName: unquote(tokens[2]), dest: toIdx >= 0 ? unquote(tokens[toIdx + 1]) : unquote(tokens[3]) } });
      continue;
    }
    if (t0 === 'move' && t1 === 'file') {
      const toIdx = lower.indexOf('to');
      pushNode({ kind: 'move_file', line, props: { fileName: unquote(tokens[2]), dest: toIdx >= 0 ? unquote(tokens[toIdx + 1]) : unquote(tokens[3]) } });
      continue;
    }
    if (t0 === 'check' && t1 === 'file' && t2 === 'exists') {
      const intoIdx = lower.indexOf('into');
      pushNode({ kind: 'check_file_exists', line, props: { fileName: unquote(tokens[3]), target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'fileExists' } });
      continue;
    }
    if (t0 === 'create' && t1 === 'folder') { pushNode({ kind: 'create_folder', line, props: { folderName: unquote(tokens[2]) } }); continue; }
    if (t0 === 'delete' && t1 === 'folder') { pushNode({ kind: 'delete_folder', line, props: { folderName: unquote(tokens[2]) } }); continue; }
    if (t0 === 'list' && (t1 === 'files' || t1 === 'folders')) {
      const intoIdx = lower.indexOf('into');
      const folder = intoIdx > 2 ? unquote(tokens[2]) : '';
      pushNode({ kind: t1 === 'files' ? 'list_files' : 'list_folders', line, props: { folder, target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : t1 } });
      continue;
    }
    if (t0 === 'get' && t1 === 'file' && ['information', 'info', 'size', 'name'].includes(t2)) {
      const intoIdx = lower.indexOf('into');
      const k: MashScriptNodeKind = t2 === 'size' ? 'get_file_size' : t2 === 'name' ? 'get_file_name' : 'get_file_info';
      pushNode({ kind: k, line, props: { fileName: unquote(tokens[3]), target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'fileInfo' } });
      continue;
    }
    if (t0 === 'export' && t1 === 'file') { pushNode({ kind: 'export_file', line, props: { fileName: unquote(tokens[2]) } }); continue; }
    if (t0 === 'import' && t1 === 'file') {
      const intoIdx = lower.indexOf('into');
      pushNode({ kind: 'import_file', line, props: { target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'importedFile' } });
      continue;
    }

    // --- 12. Data Storage & Collections ---
    if ((t0 === 'save' || t0 === 'load' || t0 === 'delete' || t0 === 'update' || t0 === 'clear' || t0 === 'export' || t0 === 'import') && t1 === 'data') {
      const intoIdx = lower.indexOf('into');
      pushNode({
        kind: 'data_op',
        line,
        props: {
          op: t0,
          key: unquote(tokens[2] || ''),
          value: unquote(tokens.slice(3, intoIdx >= 0 ? intoIdx : tokens.length).join(' ')),
          target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : ''
        }
      });
      continue;
    }
    if (t0 === 'create' && t1 === 'collection') {
      pushNode({ kind: 'collection_op', line, props: { op: 'create', collection: unquote(tokens[2]) } });
      continue;
    }
    if ((t0 === 'find' && t1 === 'item') || (t0 === 'filter' && t1 === 'items') || (t0 === 'sort' && t1 === 'items') || (t0 === 'count' && t1 === 'items')) {
      const collIdx = lower.indexOf('collection');
      const intoIdx = lower.indexOf('into');
      const collName = collIdx >= 0 ? unquote(tokens[collIdx + 1]) : '';
      const target = intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : `${t0}Result`;
      const query = (t0 === 'find' || t0 === 'filter') ? unquote(tokens[2]) : '';
      const order = lower.includes('desc') ? 'desc' : 'asc';
      pushNode({ kind: 'collection_op', line, props: { op: t0, collection: collName, value: query, order, target } });
      continue;
    }
    if ((t0 === 'store' || t0 === 'load') && t1 === 'app' && t2 === 'settings') {
      const intoIdx = lower.indexOf('into');
      pushNode({
        kind: 'settings_op',
        line,
        props: {
          op: t0,
          key: unquote(tokens[3]),
          value: unquote(tokens.slice(4, intoIdx >= 0 ? intoIdx : tokens.length).join(' ')),
          target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'settingVal'
        }
      });
      continue;
    }
    if ((t0 === 'parse' || t0 === 'create') && t1 === 'json') {
      const intoIdx = lower.indexOf('into');
      const rawVal = unquote(tokens.slice(2, intoIdx >= 0 ? intoIdx : tokens.length).join(' '));
      pushNode({ kind: 'json_op', line, props: { op: t0, value: rawVal, target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'jsonData' } });
      continue;
    }

    // --- 9. System Integration ---
    if (t0 === 'notify') {
      pushNode({ kind: 'notify', line, props: { title: unquote(tokens[1] || 'MashScript'), message: unquote(tokens.slice(2).join(' ')) } });
      continue;
    }
    if (t0 === 'toast') {
      pushNode({ kind: 'toast', line, props: { message: unquote(tokens.slice(1).join(' ')) } });
      continue;
    }
    if (t0 === 'show' && (t1 === 'dialog' || t1 === 'alert' || t1 === 'confirmation' || t1 === 'confirm')) {
      const intoIdx = lower.indexOf('into');
      const endArgs = intoIdx >= 0 ? intoIdx : tokens.length;
      const args = tokens.slice(2, endArgs);
      const kind: MashScriptNodeKind = t1 === 'alert' ? 'show_alert' : t1 === 'dialog' ? 'show_dialog' : 'show_confirm';
      pushNode({ kind, line, props: { title: unquote(args[0] || 'MashScript'), message: unquote(args.slice(1).join(' ')), target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'dialogResult' } });
      continue;
    }
    if (t0 === 'sound' || (t0 === 'play' && t1 === 'sound')) {
      const idx = t0 === 'sound' ? 1 : (t2 === 'effect' ? 3 : 2);
      pushNode({ kind: 'sound', line, props: { effect: unquote(tokens[idx] || 'click') } });
      continue;
    }
    if (t0 === 'stop' && t1 === 'sound') { pushNode({ kind: 'stop_sound', line, props: {} }); continue; }
    if (t0 === 'copy') { pushNode({ kind: 'copy_text', line, props: { text: unquote(tokens.slice(1).join(' ')) } }); continue; }
    if (t0 === 'open' && t1 === 'app') { pushNode({ kind: 'open_app', line, props: { appId: unquote(tokens[2]) } }); continue; }
    if (t0 === 'close' && t1 === 'app') { pushNode({ kind: 'close_app', line, props: { appId: unquote(tokens[2]) } }); continue; }
    if (t0 === 'open' && t1 === 'settings') { pushNode({ kind: 'open_settings', line, props: {} }); continue; }
    if (t0 === 'open' && t1 === 'file') { pushNode({ kind: 'open_file', line, props: { path: unquote(tokens[2]) } }); continue; }
    if (t0 === 'open' && t1 === 'url') { pushNode({ kind: 'open_url', line, props: { url: unquote(tokens[2]) } }); continue; }
    if (t0 === 'open' && t1 === 'notification' && t2 === 'center') { pushNode({ kind: 'open_notification_center', line, props: {} }); continue; }
    if (t0 === 'set' && t1 === 'wallpaper') { pushNode({ kind: 'set_wallpaper', line, props: { url: unquote(tokens.slice(2).join(' ')) } }); continue; }
    if (t0 === 'get' && (
      (t1 === 'system' && (t2 === 'theme' || t2 === 'information' || t2 === 'info')) ||
      (t1 === 'screen' && t2 === 'size') ||
      (t1 === 'current' && t2 === 'time') ||
      (t1 === 'battery' && t2 === 'status')
    )) {
      const intoIdx = lower.indexOf('into');
      const key = t1 === 'system' && t2 === 'theme' ? 'theme'
        : t1 === 'screen' ? 'screenSize'
        : t1 === 'current' ? 'time'
        : t1 === 'battery' ? 'battery' : 'systemInfo';
      pushNode({ kind: 'get_sys_info', line, props: { key, target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : key } });
      continue;
    }

    // --- 14. Audio & Media ---
    if ((t0 === 'play' || t0 === 'pause' || t0 === 'resume' || t0 === 'stop') && (t1 === 'audio' || t1 === 'video')) {
      pushNode({ kind: 'media_op', line, props: { op: t0, mediaType: t1, id: unquote(tokens[2] || ''), src: unquote(tokens[3] || '') } });
      continue;
    }
    if (t0 === 'set' && t1 === 'volume') {
      const hasId = tokens.length >= 4;
      pushNode({ kind: 'media_op', line, props: { op: 'volume', mediaType: 'audio', id: hasId ? unquote(tokens[2]) : '', value: Number(tokens[hasId ? 3 : 2]) } });
      continue;
    }
    if (t0 === 'set' && t1 === 'media' && t2 === 'source') {
      pushNode({ kind: 'media_op', line, props: { op: 'source', mediaType: 'any', id: unquote(tokens[3]), src: unquote(tokens[4]) } });
      continue;
    }
    if (t0 === 'set' && t1 === 'playback' && t2 === 'speed') {
      pushNode({ kind: 'media_op', line, props: { op: 'speed', mediaType: 'any', id: unquote(tokens[3]), value: Number(tokens[4]) } });
      continue;
    }
    if (t0 === 'get' && t1 === 'media' && t2 === 'duration') {
      const intoIdx = lower.indexOf('into');
      pushNode({ kind: 'media_op', line, props: { op: 'duration', mediaType: 'any', id: unquote(tokens[3]), target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'mediaDuration' } });
      continue;
    }

    // --- 13. Animations & Effects ---
    if ((t0 === 'fade' || t0 === 'slide') && (t1 === 'in' || t1 === 'out')) {
      const target = t2 === 'element' ? unquote(tokens[3]) : unquote(tokens[2]);
      pushNode({ kind: 'animate', line, props: { anim: `${t0}_${t1}`, target } });
      continue;
    }
    if (['scale', 'rotate', 'bounce', 'shake', 'animate'].includes(t0) && t1 === 'element') {
      pushNode({ kind: 'animate', line, props: { anim: t0, target: unquote(tokens[2]), value: tokens[3] ? Number(tokens[3]) : undefined } });
      continue;
    }
    if (t0 === 'set' && t1 === 'transition') {
      pushNode({ kind: 'anim_setting', line, props: { setting: 'transition', target: unquote(tokens[2]), value: unquote(tokens.slice(3).join(' ')) } });
      continue;
    }
    if (t0 === 'set' && t1 === 'animation' && (t2 === 'duration' || t2 === 'delay')) {
      pushNode({ kind: 'anim_setting', line, props: { setting: t2, target: unquote(tokens[3]), value: Number(tokens[4]) || 350 } });
      continue;
    }
    if (t0 === 'stop' && t1 === 'animation') {
      pushNode({ kind: 'anim_setting', line, props: { setting: 'stop', target: unquote(tokens[2]) } });
      continue;
    }
    if (t0 === 'set' && t1 === 'loading' && t2 === 'animation') {
      pushNode({ kind: 'anim_setting', line, props: { setting: 'loading', target: unquote(tokens[3]), value: t3 !== 'false' && lower[4] !== 'false' } });
      continue;
    }

    // --- 10. Timers & Stopwatch ---
    if (t0 === 'every' || t0 === 'after') {
      const ms = parseMsDuration(tokens[1], tokens[2]);
      openBlock({ kind: t0, line, props: { ms: Math.max(t0 === 'every' ? 100 : 0, ms) } });
      continue;
    }
    if (['start', 'stop', 'pause', 'resume'].includes(t0) && t1 === 'timer') {
      pushNode({ kind: 'timer_control', line, props: { op: t0 } });
      continue;
    }
    if ((t0 === 'start' || t0 === 'stop') && t1 === 'stopwatch') {
      pushNode({ kind: 'stopwatch_control', line, props: { op: t0 } });
      continue;
    }
    if (t0 === 'get' && t1 === 'elapsed' && t2 === 'time') {
      const intoIdx = lower.indexOf('into');
      pushNode({ kind: 'get_elapsed_time', line, props: { target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'elapsedMs' } });
      continue;
    }
    if (t0 === 'stop' && t1 === 'timers') {
      pushNode({ kind: 'stop_timers', line, props: {} });
      continue;
    }

    // --- 7. Events ---
    if (t0 === 'on') {
      const rawEv = tokens.slice(1).join('_').toLowerCase().replace(/[^a-z_]/g, '');
      if (KNOWN_EVENTS.has(rawEv)) {
        openBlock({ kind: 'on_event', line, props: { event: rawEv } });
        continue;
      }
      if (t1 === 'click' || t1 === 'change' || t1 === 'hover') {
        openBlock({ kind: 'on_event', line, props: { event: t1 } });
        continue;
      }
    }

    // --- 6. Logic & Flow ---
    if (t0 === 'if') {
      openBlock({ kind: 'if', line, props: { condition: raw.replace(/^if\s+/i, '').trim() }, elseIfBranches: [] });
      continue;
    }
    if (t0 === 'repeat' && t1 === 'while') {
      openBlock({ kind: 'repeat_while', line, props: { condition: raw.replace(/^repeat\s+while\s+/i, '').trim() } });
      continue;
    }
    if (t0 === 'repeat') {
      openBlock({ kind: 'repeat', line, props: { countExpr: tokens[1] || '1' } });
      continue;
    }
    if (t0 === 'for' && t1 === 'each') {
      const inIdx = lower.indexOf('in');
      const itemVar = unquote(tokens[2] || 'item');
      const listExpr = inIdx >= 0 ? tokens.slice(inIdx + 1).join(' ') : '';
      openBlock({ kind: 'for_each', line, props: { itemVar, listExpr } });
      continue;
    }
    if (t0 === 'break') { pushNode({ kind: 'break', line, props: {} }); continue; }
    if (t0 === 'continue') { pushNode({ kind: 'continue', line, props: {} }); continue; }
    if (t0 === 'function') {
      const sig = raw.replace(/^function\s+/i, '').trim();
      const match = sig.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*(?:\(([^)]*)\))?/);
      const name = match?.[1] || 'fn';
      const params = match?.[2] ? match[2].split(',').map((s) => s.trim()).filter(Boolean) : [];
      openBlock({ kind: 'function_def', line, props: { name, params } });
      continue;
    }
    if (t0 === 'call' && t1 === 'function') {
      const intoIdx = lower.indexOf('into');
      const callStr = tokens.slice(2, intoIdx >= 0 ? intoIdx : tokens.length).join(' ').trim();
      const match = callStr.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*(?:\((.*)\))?$/);
      const name = match?.[1] || unquote(tokens[2]);
      const argExprs = match?.[2] ? match[2].split(',').map((s) => s.trim()).filter(Boolean) : [];
      pushNode({ kind: 'call_function', line, props: { name, args: argExprs, target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : '' } });
      continue;
    }
    if (t0 === 'return') {
      pushNode({ kind: 'return', line, props: { expr: raw.replace(/^return\s*/i, '').trim() } });
      continue;
    }
    if (t0 === 'wait') {
      pushNode({ kind: 'wait', line, props: { ms: Math.min(10000, parseMsDuration(tokens[1], tokens[2])) } });
      continue;
    }
    if (t0 === 'stop' && tokens.length === 1) {
      pushNode({ kind: 'stop', line, props: {} });
      continue;
    }
    if (t0 === 'try') {
      openBlock({ kind: 'try_catch', line, props: { errorVar: 'error' } });
      continue;
    }
    if (t0 === 'compare' && t1 === 'values') {
      const andIdx = lower.indexOf('and');
      const intoIdx = lower.indexOf('into');
      const a = unquote(tokens.slice(2, andIdx > 2 ? andIdx : 3).join(' '));
      const b = unquote(tokens.slice((andIdx > 2 ? andIdx + 1 : 3), intoIdx >= 0 ? intoIdx : tokens.length).join(' '));
      pushNode({ kind: 'compare_values', line, props: { a, b, target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'compareResult' } });
      continue;
    }
    if (t0 === 'check' && t1 === 'condition') {
      const intoIdx = lower.indexOf('into');
      const cond = unquote(tokens.slice(2, intoIdx >= 0 ? intoIdx : tokens.length).join(' '));
      pushNode({ kind: 'check_condition', line, props: { condition: cond, target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'conditionResult' } });
      continue;
    }
    if (t0 === 'calculate' && t1 === 'expression') {
      const intoIdx = lower.indexOf('into');
      const expr = unquote(tokens.slice(2, intoIdx >= 0 ? intoIdx : tokens.length).join(' '));
      pushNode({ kind: 'calc_expr', line, props: { expr, target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'calcResult' } });
      continue;
    }

    // --- 11. Mathematics ---
    if (t0 === 'increase' || t0 === 'decrease') {
      pushNode({ kind: 'math_op', line, props: { op: t0 === 'increase' ? 'add' : 'subtract', target: unquote(tokens[1]), expr: tokens[2] || '1' } });
      continue;
    }
    if (t0 === 'subtract') {
      const fromIdx = lower.indexOf('from');
      pushNode({ kind: 'math_op', line, props: { op: 'subtract', expr: tokens.slice(1, fromIdx > 1 ? fromIdx : 2).join(' '), target: unquote(tokens[fromIdx > 1 ? fromIdx + 1 : 2]) } });
      continue;
    }
    if (t0 === 'multiply' || t0 === 'divide' || t0 === 'modulo') {
      const byIdx = lower.indexOf('by');
      pushNode({ kind: 'math_op', line, props: { op: t0, target: unquote(tokens[1]), expr: tokens.slice(byIdx > 1 ? byIdx + 1 : 2).join(' ') } });
      continue;
    }
    if (['round', 'floor', 'ceil', 'ceiling'].includes(t0) || (t0 === 'absolute' && t1 === 'value')) {
      const intoIdx = lower.indexOf('into');
      const fn = t0 === 'absolute' ? 'abs' : t0 === 'ceiling' ? 'ceil' : t0;
      const valIdx = t0 === 'absolute' ? 2 : 1;
      pushNode({ kind: 'math_unary', line, props: { fn, expr: unquote(tokens.slice(valIdx, intoIdx >= 0 ? intoIdx : valIdx + 1).join(' ')), target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'mathResult' } });
      continue;
    }
    if (t0 === 'random') {
      const start = t1 === 'number' ? 2 : 1;
      const intoIdx = lower.indexOf('into');
      pushNode({ kind: 'random_var', line, props: { min: tokens[start] || '1', max: tokens[start + 1] || '100', target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'randomVal' } });
      continue;
    }
    if (t0 === 'minimum' || t0 === 'maximum') {
      const intoIdx = lower.indexOf('into');
      pushNode({ kind: 'math_pair', line, props: { fn: t0 === 'minimum' ? 'min' : 'max', a: tokens[1], b: tokens[2], target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'mathResult' } });
      continue;
    }
    if (t0 === 'calculate' && ['percentage', 'average', 'square', 'power'].includes(t1)) {
      const intoIdx = lower.indexOf('into');
      const target = intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'calcResult';
      if (t1 === 'percentage') {
        const ofIdx = lower.indexOf('of');
        pushNode({ kind: 'math_calc', line, props: { fn: 'percentage', a: tokens[2], b: tokens[ofIdx > 2 ? ofIdx + 1 : 3], target } });
        continue;
      }
      if (t1 === 'average') {
        const start = t2 === 'of' ? 3 : 2;
        pushNode({ kind: 'math_calc', line, props: { fn: 'average', a: unquote(tokens.slice(start, intoIdx >= 0 ? intoIdx : tokens.length).join(' ')), target } });
        continue;
      }
      if (t1 === 'square' && t2 === 'root') {
        pushNode({ kind: 'math_calc', line, props: { fn: 'sqrt', a: tokens[3], target } });
        continue;
      }
      if (t1 === 'power') {
        pushNode({ kind: 'math_calc', line, props: { fn: 'power', a: tokens[2], b: tokens[3], target } });
        continue;
      }
    }

    // --- 5. Variables & Data Types ---
    if (t0 === 'append') {
      const toIdx = lower.indexOf('to');
      pushNode({ kind: 'append_var', line, props: { expr: unquote(tokens.slice(1, toIdx).join(' ')), target: unquote(tokens[toIdx + 1]) } });
      continue;
    }
    if (t0 === 'change' && t1 === 'variable') {
      const toIdx = lower.indexOf('to');
      pushNode({ kind: 'change_var', line, props: { name: unquote(tokens[2]), expr: tokens.slice(toIdx >= 0 ? toIdx + 1 : 3).join(' ') } });
      continue;
    }
    if ((t0 === 'delete' || t0 === 'clear' || t0 === 'get' || t0 === 'check') && t1 === 'variable') {
      const intoIdx = lower.indexOf('into');
      const k: MashScriptNodeKind = t0 === 'delete' ? 'delete_var' : t0 === 'clear' ? 'clear_var' : t0 === 'get' ? 'get_var' : 'check_var';
      pushNode({ kind: k, line, props: { name: unquote(tokens[2]), target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : '' } });
      continue;
    }
    if (t0 === 'combine' && t1 === 'text') {
      const intoIdx = lower.indexOf('into');
      const parts = tokens.slice(2, intoIdx >= 0 ? intoIdx : tokens.length);
      pushNode({ kind: 'combine_text', line, props: { parts, target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'combined' } });
      continue;
    }
    if (t0 === 'convert' && (t1 === 'text' || t1 === 'number')) {
      const intoIdx = lower.indexOf('into');
      const toIdx = lower.indexOf('to');
      const rawVal = tokens.slice(2, toIdx >= 0 ? toIdx : (intoIdx >= 0 ? intoIdx : 3)).join(' ');
      pushNode({ kind: t1 === 'text' ? 'convert_text' : 'convert_number', line, props: { expr: rawVal, target: intoIdx >= 0 ? unquote(tokens[intoIdx + 1]) : 'converted' } });
      continue;
    }
    if (t0 === 'clear' && t1 === 'list') { pushNode({ kind: 'list_clear', line, props: { listId: unquote(tokens[2]) } }); continue; }
    if (t0 === 'clear' && tokens.length >= 2) { pushNode({ kind: 'clear_element', line, props: { target: unquote(tokens[1]) } }); continue; }

    // --- SET: Typed vars, constants, element updates, window/styling ---
    if (t0 === 'set') {
      // set constant X = expr
      if (t1 === 'constant') {
        const eqIdx = tokens.indexOf('=');
        pushNode({ kind: 'set_const', line, props: { name: unquote(tokens[2]), expr: tokens.slice(eqIdx >= 0 ? eqIdx + 1 : 3).join(' ') } });
        continue;
      }
      // set variable / number / boolean / list / object / text variable
      if (['variable', 'number', 'boolean', 'list', 'object'].includes(t1) || (t1 === 'text' && t2 === 'variable')) {
        const nameIdx = t1 === 'text' ? 3 : 2;
        const eqIdx = tokens.indexOf('=');
        const varType = t1 === 'text' ? 'text' : t1;
        pushNode({ kind: 'set_var', line, props: { name: unquote(tokens[nameIdx]), varType, expr: tokens.slice(eqIdx >= 0 ? eqIdx + 1 : nameIdx + 1).join(' ') } });
        continue;
      }
      // set var = expr
      if (tokens[2] === '=') {
        pushNode({ kind: 'set_var', line, props: { name: unquote(tokens[1]), expr: tokens.slice(3).join(' ') } });
        continue;
      }
      // set theme dark|light
      if (t1 === 'theme') {
        pushNode({ kind: 'set_theme', line, props: { theme: unquote(tokens[2] || 'dark') } });
        continue;
      }
      // set element order / visibility / size / spacing
      if (t1 === 'element' && t2 === 'order') { pushNode({ kind: 'set_element_order', line, props: { target: unquote(tokens[3]), value: Number(tokens[4]) || 0 } }); continue; }
      if (t1 === 'element' && t2 === 'visibility') { pushNode({ kind: 'set_element_visibility', line, props: { target: unquote(tokens[3]), value: unquote(tokens[4] || 'visible') } }); continue; }
      if (t1 === 'element' && t2 === 'size') { pushNode({ kind: 'style', line, props: { target: unquote(tokens[3]), prop: 'element_size', value: `${tokens[4] || 'auto'} ${tokens[5] || 'auto'}` } }); continue; }
      if (t1 === 'element' && t2 === 'spacing') { pushNode({ kind: 'style', line, props: { target: unquote(tokens[3]), prop: 'gap', value: unquote(tokens[4] || '10') } }); continue; }

      // set size W H shorthand (resizes window if before UI elements, else resizes last element)
      if (t1 === 'size' && tokens.length === 4 && /^(\d+(?:px|%|rem|em|vw|vh)?|auto|full)$/i.test(tokens[2]) && /^(\d+(?:px|%|rem|em|vw|vh)?|auto|full)$/i.test(tokens[3])) {
        const hasUi = rootAst.some((n) => !n.kind.startsWith('window_') && n.kind !== 'set_app_meta' && n.kind !== 'perm_op' && n.kind !== 'set_var' && n.kind !== 'set_const');
        if (!hasUi && stack.length === 0 && /^\d+$/.test(tokens[2]) && /^\d+$/.test(tokens[3])) {
          const w = sanitizeNumberRange(tokens[2], 260, 1280, width);
          const h = sanitizeNumberRange(tokens[3], 180, 900, height);
          width = w; height = h;
          pushNode({ kind: 'window_size', line, props: { width: w, height: h } });
        } else {
          pushNode({ kind: 'style', line, props: { target: undefined, prop: 'element_size', value: `${tokens[2]} ${tokens[3]}` } });
        }
        continue;
      }

      // Multi-word styling props on global or targeted element
      const joined = lower.join(' ');
      if (/^set padding\s+/.test(joined) && tokens.length === 3) { pushNode({ kind: 'window_padding', line, props: { value: sanitizeNumberRange(tokens[2], 0, 80, 16) } }); continue; }
      if (/^set gap\s+/.test(joined) && tokens.length === 3) { pushNode({ kind: 'window_gap', line, props: { value: sanitizeNumberRange(tokens[2], 0, 60, 10) } }); continue; }
      if (/^set radius\s+/.test(joined) && tokens.length === 3) { pushNode({ kind: 'window_radius', line, props: { value: sanitizeNumberRange(tokens[2], 0, 999, 8) } }); continue; }
      if (/^set font\s+/.test(joined) && t2 !== 'size' && tokens.length === 3) { pushNode({ kind: 'window_font', line, props: { value: unquote(tokens[2]) } }); continue; }

      // set target text "..." / set target max N
      if (t2 === 'text' && t3 !== 'color' && t3 !== 'alignment') {
        pushNode({ kind: 'set_element_text', line, props: { target: unquote(tokens[1]), text: unquote(tokens.slice(3).join(' ')) } });
        continue;
      }
      if (t2 === 'max') {
        pushNode({ kind: 'set_element_max', line, props: { target: unquote(tokens[1]), expr: tokens.slice(3).join(' ') } });
        continue;
      }

      // Normalize style property names (1 or 2 words)
      const STYLE_PROPS = new Set([
        'color', 'bg', 'background', 'gradient', 'font', 'size', 'bold', 'italic', 'underline',
        'border', 'radius', 'shadow', 'opacity', 'blur', 'align', 'alignment', 'transparency',
        'rotation', 'padding', 'margin', 'width', 'height', 'spacing', 'position', 'hover', 'focus'
      ]);
      const TWO_WORD_STYLES: Record<string, string> = {
        'font size': 'size',
        'border color': 'border_color',
        'border radius': 'radius',
        'text color': 'color',
        'text alignment': 'align',
        'hover effect': 'hover_effect',
        'focus effect': 'focus_effect'
      };

      const p12 = `${t1} ${t2}`;
      const p23 = `${t2} ${t3}`;
      if (TWO_WORD_STYLES[p12]) {
        pushNode({ kind: 'style', line, props: { target: undefined, prop: TWO_WORD_STYLES[p12], value: unquote(tokens.slice(3).join(' ')) } });
        continue;
      }
      if (TWO_WORD_STYLES[p23]) {
        pushNode({ kind: 'style', line, props: { target: unquote(tokens[1]), prop: TWO_WORD_STYLES[p23], value: unquote(tokens.slice(4).join(' ')) } });
        continue;
      }
      if (STYLE_PROPS.has(t1)) {
        pushNode({ kind: 'style', line, props: { target: undefined, prop: t1, value: unquote(tokens.slice(2).join(' ')) } });
        continue;
      }
      if (STYLE_PROPS.has(t2)) {
        pushNode({ kind: 'style', line, props: { target: unquote(tokens[1]), prop: t2, value: unquote(tokens.slice(3).join(' ')) } });
        continue;
      }
    }

    // Unknown command diagnostic with line number!
    diagnostics.push({
      level: 'error',
      line,
      message: `Unknown MashScript command: "${raw}"`,
      hint: 'Check spelling in MashScript Learn → Wordlets.'
    });
  }

  // Unclosed blocks check
  while (stack.length > 0) {
    const top = stack.pop()!;
    diagnostics.push({
      level: 'warning',
      line: top.line,
      message: `Unclosed "${top.node.kind}" block.`,
      hint: 'Add "end" on its own line to close this block.'
    });
  }

  return {
    ok: !diagnostics.some((d) => d.level === 'error'),
    title,
    width,
    height,
    ast: rootAst,
    commandCount: commands.length,
    diagnostics
  };
}

// --- Compiler Output (Human-readable Pseudo-Code + AST JSON + Summary) ---
const UI_KINDS = new Set<MashScriptNodeKind>([
  'heading', 'subheading', 'text', 'paragraph', 'quote', 'badge', 'icon', 'metric', 'code', 'alert',
  'notification_banner', 'progress', 'spinner', 'image', 'audio', 'video', 'avatar', 'link', 'tooltip',
  'tabs', 'accordion', 'modal', 'menu', 'table', 'chart', 'pagination', 'breadcrumb', 'searchbar',
  'clock', 'date_display', 'button', 'input', 'number_input', 'password_input', 'textarea', 'toggle',
  'checkbox', 'radio', 'slider', 'dropdown', 'colorpicker', 'datepicker', 'filepicker', 'rating', 'counter', 'list'
]);

export function compileMashScript(source: string): MashScriptCompiledOutput {
  const parse = parseMashScript(source);
  const varsSet = new Set<string>();
  let elements = 0;
  let events = 0;
  let timers = 0;
  let functions = 0;
  const lines: string[] = [];

  const walk = (nodes: MashScriptNode[], indent: number) => {
    const pad = '  '.repeat(indent);
    for (const n of nodes) {
      if (UI_KINDS.has(n.kind)) elements++;
      if (n.kind === 'on_event' || n.kind === 'on_click' || n.kind === 'on_change' || n.kind === 'on_hover' || n.kind === 'lifecycle_hook') events++;
      if (n.kind === 'every' || n.kind === 'after') timers++;
      if (n.kind === 'function_def') functions++;
      if ((n.kind === 'set_var' || n.kind === 'set_const') && n.props.name) varsSet.add(String(n.props.name));

      const propPreview = Object.entries(n.props || {})
        .filter(([, v]) => v !== undefined && v !== '')
        .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
        .join(', ');
      lines.push(`${pad}${n.kind.toUpperCase()}(${propPreview})`);
      if (n.body?.length) walk(n.body, indent + 1);
      if (n.elseIfBranches?.length) {
        for (const br of n.elseIfBranches) {
          lines.push(`${pad}ELSE_IF(${br.condition})`);
          walk(br.body, indent + 1);
        }
      }
      if (n.elseBody?.length) {
        lines.push(`${pad}${n.kind === 'try_catch' ? 'CATCH' : 'ELSE'}`);
        walk(n.elseBody, indent + 1);
      }
    }
  };

  lines.push(`// MashScript v2 Compiled Program`);
  lines.push(`// Window: "${parse.title}" (${parse.width}x${parse.height})`);
  walk(parse.ast, 0);

  return {
    parse,
    pseudoCode: lines.join('\n'),
    astJson: JSON.stringify(parse.ast, null, 2),
    summary: {
      title: parse.title,
      width: parse.width,
      height: parse.height,
      commands: parse.commandCount,
      elements,
      variables: Array.from(varsSet),
      events,
      timers,
      functions,
      errors: parse.diagnostics.filter((d) => d.level === 'error').length,
      warnings: parse.diagnostics.filter((d) => d.level === 'warning').length
    }
  };
}

// --- Sound Helper ---
function playMashSound(effect: string) {
  const e = String(effect || 'click').toLowerCase();
  try {
    if (e === 'open') soundSystem.playOpenSound();
    else if (e === 'close') soundSystem.playCloseSound();
    else if (e === 'error') soundSystem.playErrorSound();
    else if (e === 'success' || e === 'notify' || e === 'notification') soundSystem.playNotificationSound();
    else if (e === 'minimize') soundSystem.playMinimizeSound();
    else if (e === 'restore') soundSystem.playRestoreSound();
    else soundSystem.playClickSound();
  } catch { /* ignore */ }
}

// --- Runtime Execution Control Signals ---
interface FlowSignal {
  type: 'break' | 'continue' | 'return' | 'stop';
  value?: any;
}

interface ElementRecord {
  id?: string;
  type: MashScriptNodeKind;
  el: HTMLElement;
  inputEl?: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  labelEl?: HTMLElement;
  textTemplate?: string;
  labelTemplate?: string;
  maxTemplate?: string;
  modalApi?: { open: () => void; close: () => void };
  handlers: Record<string, MashScriptNode[]>;
}

export function mountMashScriptInto(
  hostEl: HTMLElement,
  source: string,
  options?: MashScriptMountOptions
): { result: MashScriptParseResult; session: MashScriptSession } {
  const result = parseMashScript(source);
  const vars: Record<string, any> = {};
  const constants = new Set<string>();
  const functionsMap = new Map<string, { params: string[]; body: MashScriptNode[] }>();
  const componentsMap = new Map<string, MashScriptNode[]>();
  const errorHandlers: Record<string, MashScriptNode[]> = {};
  const lifecycleHandlers: Record<string, MashScriptNode[]> = {};
  const elementsById = new Map<string, ElementRecord>();
  const allElements: ElementRecord[] = [];
  const activeTimers: Array<{ id: ReturnType<typeof setInterval>; body: MashScriptNode[]; ms: number; paused: boolean }> = [];
  const activeTimeouts: Array<ReturnType<typeof setTimeout>> = [];

  const appMeta: MashAppMetadata = {
    id: normalizeAppStorageId(result.title),
    name: result.title,
    version: '1.0.0',
    icon: 'terminal-square',
    description: 'MashScript native app',
    author: 'MashOS Creator'
  };

  const perms = new MashPermissionManager(appMeta);
  const sandboxFS = new MashSandboxFS(perms);
  const store = new MashDataStore(appMeta.id);
  const anims = new MashAnimationController();
  const media = new MashMediaController();

  let netTimeoutMs = 8000;
  let timersPaused = false;
  let stopwatchStart: number | null = null;
  let stopwatchElapsed = 0;
  let disposed = false;
  let lastCreated: ElementRecord | null = null;
  let currentTitle = result.title;
  let currentWidth = result.width;
  let currentHeight = result.height;

  const log = (level: MashScriptLogEntry['level'], text: string) => {
    options?.onLog?.({ level, text, time: new Date().toLocaleTimeString() });
  };

  hostEl.innerHTML = '';
  const root = document.createElement('div');
  root.className = 'w-full h-full overflow-y-auto flex flex-col text-slate-100 select-text relative';
  root.style.backgroundColor = '#0f172a';
  root.style.padding = '16px';
  root.style.gap = '10px';
  root.style.fontFamily = 'inherit';
  hostEl.appendChild(root);

  const stopAllTimers = () => {
    while (activeTimers.length) {
      const t = activeTimers.pop();
      if (t) clearInterval(t.id);
    }
    while (activeTimeouts.length) {
      const id = activeTimeouts.pop();
      if (id !== undefined) clearTimeout(id);
    }
  };

  const showToast = (msg: string) => {
    const toast = document.createElement('div');
    toast.className = 'fixed bottom-6 left-1/2 -translate-x-1/2 z-[9999] px-4 py-2 rounded-lg bg-slate-900 border border-white/15 text-xs text-white shadow-xl pointer-events-none';
    toast.textContent = msg;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2200);
  };

  const assignVar = (name: string, value: any) => {
    if (!name) return;
    if (constants.has(name)) {
      log('warn', `Cannot reassign constant "${name}".`);
      return;
    }
    vars[name] = value;
  };

  const runErrorHandler = (channel: string, errMsg: string) => {
    vars.error = errMsg;
    const handler = errorHandlers[channel] || errorHandlers.error;
    if (handler && !disposed) {
      executeStatements(handler, root, { count: 0 }, 0);
    }
  };

  const resolveElement = (target?: string): ElementRecord | null => {
    if (!target) return lastCreated;
    const byId = elementsById.get(target);
    if (byId) return byId;
    const low = target.toLowerCase();
    for (let i = allElements.length - 1; i >= 0; i--) {
      if (allElements[i].type === low) return allElements[i];
    }
    return lastCreated;
  };

  const applyStyle = (el: HTMLElement, prop: string, rawVal: string) => {
    const v = interpolateVars(rawVal, vars).trim();
    switch (prop) {
      case 'color': { const c = sanitizeColor(v); if (c) el.style.color = c; break; }
      case 'bg':
      case 'background': { const c = sanitizeColor(v); if (c) el.style.backgroundColor = c; break; }
      case 'gradient': {
        if (/^(linear|radial)-gradient\([a-zA-Z0-9#%,.\s()-]+\)$/i.test(v)) {
          if (/h1|h2|h3|p|span|div/i.test(el.tagName) && el.children.length === 0) {
            el.style.backgroundImage = v;
            el.style.webkitBackgroundClip = 'text';
            el.style.backgroundClip = 'text';
            el.style.color = 'transparent';
          } else {
            el.style.background = v;
          }
        }
        break;
      }
      case 'font': el.style.fontFamily = v.replace(/[^a-zA-Z0-9,\-\s"']/g, ''); break;
      case 'size': {
        const parts = v.split(/\s+/).filter(Boolean);
        if (parts.length >= 2) {
          const [w, h] = parts;
          const norm = (dim: string) => dim === 'full' ? '100%' : dim === 'auto' ? 'auto' : /^\d+$/.test(dim) ? `${dim}px` : dim;
          el.style.width = norm(w);
          el.style.height = norm(h);
        } else {
          el.style.fontSize = `${sanitizeNumberRange(v, 10, 128, 14)}px`;
        }
        break;
      }
      case 'bold': el.style.fontWeight = v === 'false' ? '400' : '700'; break;
      case 'italic': el.style.fontStyle = v === 'false' ? 'normal' : 'italic'; break;
      case 'underline': el.style.textDecoration = v === 'false' ? 'none' : 'underline'; break;
      case 'border': el.style.border = v.replace(/[;<>]/g, ''); break;
      case 'border_color': { const c = sanitizeColor(v); if (c) el.style.borderColor = c; break; }
      case 'radius': el.style.borderRadius = `${sanitizeNumberRange(v, 0, 999, 8)}px`; break;
      case 'shadow': el.style.boxShadow = v.replace(/[;<>]/g, ''); break;
      case 'opacity': el.style.opacity = String(Math.max(0, Math.min(1, Number(v) || 1))); break;
      case 'transparency': el.style.opacity = String(Math.max(0, Math.min(1, 1 - (Number(v) || 0)))); break;
      case 'blur': el.style.filter = `blur(${sanitizeNumberRange(v, 0, 24, 0)}px)`; break;
      case 'rotation': el.style.transform = `rotate(${Number(v) || 0}deg)`; break;
      case 'align':
      case 'alignment': el.style.textAlign = ['left', 'center', 'right', 'justify'].includes(v) ? v : 'left'; break;
      case 'padding': el.style.padding = `${sanitizeNumberRange(v, 0, 80, 12)}px`; break;
      case 'margin': el.style.margin = `${sanitizeNumberRange(v, 0, 80, 0)}px`; break;
      case 'gap':
      case 'spacing': el.style.gap = `${sanitizeNumberRange(v, 0, 60, 10)}px`; break;
      case 'width': el.style.width = v === 'full' ? '100%' : v === 'auto' ? 'auto' : /^\d+$/.test(v) ? `${v}px` : v; break;
      case 'height': el.style.height = v === 'full' ? '100%' : v === 'auto' ? 'auto' : /^\d+$/.test(v) ? `${v}px` : v; break;
      case 'element_size': {
        const [w, h] = v.split(/\s+/).filter(Boolean);
        const norm = (dim: string) => dim === 'full' ? '100%' : dim === 'auto' ? 'auto' : /^\d+$/.test(dim) ? `${dim}px` : dim;
        if (w) el.style.width = norm(w);
        if (h) el.style.height = norm(h);
        break;
      }
      case 'position': if (['relative', 'absolute', 'static', 'sticky'].includes(v)) el.style.position = v; break;
      case 'hover_effect': {
        el.style.transition = 'transform 160ms ease, filter 160ms ease';
        el.addEventListener('mouseenter', () => {
          if (v === 'scale') el.style.transform = 'scale(1.03)';
          else if (v === 'lift') el.style.transform = 'translateY(-2px)';
          else el.style.filter = 'brightness(1.12)';
        });
        el.addEventListener('mouseleave', () => { el.style.transform = ''; el.style.filter = ''; });
        break;
      }
      case 'focus_effect': {
        el.addEventListener('focus', () => { el.style.boxShadow = '0 0 0 2px rgba(56,189,248,0.6)'; });
        el.addEventListener('blur', () => { el.style.boxShadow = ''; });
        break;
      }
    }
  };

  const renderListItems = (listEl: HTMLElement, items: string[], listId?: string) => {
    listEl.innerHTML = '';
    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'text-xs text-slate-400 italic py-2 px-2';
      empty.textContent = '(Empty list)';
      listEl.appendChild(empty);
      return;
    }
    items.forEach((itemText) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'w-full text-left px-3 py-2 text-xs rounded-lg bg-slate-800/70 hover:bg-slate-700/80 text-slate-100 border border-white/5 transition cursor-pointer';
      row.textContent = itemText;
      row.addEventListener('click', () => {
        if (listId) assignVar(`${listId}Selected`, itemText);
        const rec = listId ? elementsById.get(listId) : undefined;
        if (rec?.handlers.selection_change) executeStatements(rec.handlers.selection_change, root, { count: 0 }, 0);
        if (rec?.handlers.change) executeStatements(rec.handlers.change, root, { count: 0 }, 0);
        refreshBindings();
      });
      listEl.appendChild(row);
    });
  };

  const refreshBindings = () => {
    for (const rec of allElements) {
      if (rec.textTemplate !== undefined) {
        const rendered = interpolateVars(rec.textTemplate, vars);
        if (rec.type === 'metric' && rec.labelEl) rec.labelEl.textContent = rendered;
        else if (rec.type === 'progress') {
          const val = Number(evalExpression(rec.textTemplate.replace(/[{}]/g, ''), vars)) || Number(rendered) || 0;
          const max = Number(evalExpression((rec.maxTemplate || '100').replace(/[{}]/g, ''), vars)) || 100;
          const bar = rec.el.querySelector('[data-msh-bar]') as HTMLElement | null;
          if (bar) bar.style.width = `${Math.max(0, Math.min(100, (val / Math.max(1, max)) * 100))}%`;
        } else {
          rec.el.textContent = rendered;
        }
      }
      if (rec.labelTemplate !== undefined && rec.type === 'metric') {
        const lbl = rec.el.querySelector('[data-msh-metric-label]') as HTMLElement | null;
        if (lbl) lbl.textContent = interpolateVars(rec.labelTemplate, vars);
      }
      if (rec.type === 'list' && rec.id && Array.isArray(vars[rec.id])) {
        renderListItems(rec.el, vars[rec.id], rec.id);
      }
      if (rec.inputEl && rec.id && vars[rec.id] !== undefined) {
        if (rec.inputEl instanceof HTMLInputElement && rec.inputEl.type === 'checkbox') {
          rec.inputEl.checked = Boolean(vars[rec.id]);
        } else if (document.activeElement !== rec.inputEl) {
          rec.inputEl.value = String(vars[rec.id]);
        }
      }
    }
  };

  const attachEventDom = (rec: ElementRecord, eventName: string, body: MashScriptNode[]) => {
    rec.handlers[eventName] = body;
    const target: HTMLElement = rec.inputEl || rec.el;
    const fire = () => {
      if (!disposed) {
        executeStatements(body, root, { count: 0 }, 0);
        refreshBindings();
      }
    };
    switch (eventName) {
      case 'click': target.addEventListener('click', fire); break;
      case 'double_click': target.addEventListener('dblclick', fire); break;
      case 'hover': target.addEventListener('mouseenter', fire); break;
      case 'change': target.addEventListener('change', fire); break;
      case 'input': target.addEventListener('input', fire); break;
      case 'submit':
        target.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') fire(); });
        break;
      case 'focus': target.addEventListener('focus', fire); break;
      case 'blur': target.addEventListener('blur', fire); break;
      case 'key_press': target.addEventListener('keydown', (e) => { vars.lastKey = (e as KeyboardEvent).key; fire(); }); break;
      case 'key_release': target.addEventListener('keyup', (e) => { vars.lastKey = (e as KeyboardEvent).key; fire(); }); break;
      case 'drag': rec.el.draggable = true; rec.el.addEventListener('dragstart', fire); break;
      case 'drop': rec.el.addEventListener('dragover', (e) => e.preventDefault()); rec.el.addEventListener('drop', (e) => { e.preventDefault(); fire(); }); break;
      case 'scroll': rec.el.addEventListener('scroll', fire); break;
      case 'selection_change': target.addEventListener('change', fire); break;
      case 'window_open': setTimeout(fire, 0); break;
      case 'window_close': lifecycleHandlers.close = body; break;
      case 'timer': {
        const id = setInterval(() => { if (!disposed && !timersPaused) fire(); }, 1000);
        activeTimers.push({ id, body, ms: 1000, paused: false });
        break;
      }
    }
  };

  const registerElement = (rec: ElementRecord, container: HTMLElement) => {
    container.appendChild(rec.el);
    allElements.push(rec);
    if (rec.id) elementsById.set(rec.id, rec);
    lastCreated = rec;
    return rec;
  };

  const executeStatements = (
    nodes: MashScriptNode[],
    container: HTMLElement,
    budget: { count: number },
    callDepth: number
  ): FlowSignal | null => {
    for (const node of nodes) {
      if (disposed) return null;
      if (++budget.count > MAX_EXEC_STEPS) {
        log('warn', 'Execution step limit reached (safety guard).');
        return { type: 'stop' };
      }

      switch (node.kind) {
        // --- Window Management ---
        case 'window_create':
        case 'window_open':
        case 'window_title':
          currentTitle = interpolateVars(String(node.props.title || currentTitle), vars);
          options?.onTitleChange?.(currentTitle);
          break;
        case 'window_size':
        case 'window_resize':
          currentWidth = node.props.width;
          currentHeight = node.props.height;
          options?.onSizeChange?.(currentWidth, currentHeight);
          break;
        case 'window_position':
        case 'window_move':
          options?.onPositionChange?.(node.props.x, node.props.y);
          break;
        case 'window_icon':
          options?.onIconChange?.(interpolateVars(String(node.props.icon || ''), vars));
          break;
        case 'window_bg': {
          const c = sanitizeColor(interpolateVars(String(node.props.color || ''), vars));
          if (c) { root.style.backgroundColor = c; options?.onBackgroundChange?.(c); }
          break;
        }
        case 'window_opacity':
          options?.onOpacityChange?.(Math.max(0.2, Math.min(1, Number(node.props.value) || 1)));
          break;
        case 'window_resizable': options?.onResizableChange?.(Boolean(node.props.value)); break;
        case 'window_draggable': options?.onDraggableChange?.(Boolean(node.props.value)); break;
        case 'window_fullscreen': options?.onFullscreenChange?.(Boolean(node.props.value)); break;
        case 'window_minimize': options?.onMinimize?.(); break;
        case 'window_maximize': options?.onMaximize?.(); break;
        case 'window_restore': options?.onRestore?.(); break;
        case 'window_close': options?.onCloseWindow?.(); break;
        case 'window_focus': options?.onFocus?.(); break;
        case 'window_center': options?.onCenter?.(); break;
        case 'window_padding': root.style.padding = `${node.props.value}px`; break;
        case 'window_gap': root.style.gap = `${node.props.value}px`; break;
        case 'window_radius': root.style.borderRadius = `${node.props.value}px`; break;
        case 'window_font': root.style.fontFamily = String(node.props.value || 'inherit'); break;

        // --- Layout Containers ---
        case 'row': {
          const el = document.createElement('div');
          el.className = 'flex flex-wrap items-center gap-2.5';
          registerElement({ id: node.props.id, type: 'row', el, handlers: {} }, container);
          if (node.body) executeStatements(node.body, el, budget, callDepth);
          break;
        }
        case 'column': {
          const el = document.createElement('div');
          el.className = 'flex flex-col gap-2.5';
          registerElement({ id: node.props.id, type: 'column', el, handlers: {} }, container);
          if (node.body) executeStatements(node.body, el, budget, callDepth);
          break;
        }
        case 'grid': {
          const el = document.createElement('div');
          el.className = 'grid gap-2.5';
          el.style.gridTemplateColumns = `repeat(${node.props.columns || 2}, minmax(0, 1fr))`;
          registerElement({ id: node.props.id, type: 'grid', el, handlers: {} }, container);
          if (node.body) executeStatements(node.body, el, budget, callDepth);
          break;
        }
        case 'card':
        case 'group': {
          const el = document.createElement('div');
          el.className = 'rounded-xl border border-white/10 bg-slate-900/70 p-4 flex flex-col gap-2.5';
          if (node.props.title) {
            const h = document.createElement('div');
            h.className = 'text-xs font-semibold text-white pb-1 border-b border-white/5';
            h.textContent = interpolateVars(String(node.props.title), vars);
            el.appendChild(h);
          }
          const containerRec = registerElement({ id: node.props.id, type: node.kind, el, handlers: {} }, container);
          if (node.body) executeStatements(node.body, el, budget, callDepth);
          lastCreated = containerRec;
          break;
        }
        case 'spacer': {
          const el = document.createElement('div');
          el.style.height = `${node.props.size || 12}px`;
          container.appendChild(el);
          break;
        }
        case 'divider': {
          const el = document.createElement('hr');
          el.className = 'border-t border-white/10 my-1';
          container.appendChild(el);
          break;
        }
        case 'center_element': {
          const rec = resolveElement(node.props.target);
          if (rec) { rec.el.style.marginLeft = 'auto'; rec.el.style.marginRight = 'auto'; rec.el.style.textAlign = 'center'; }
          break;
        }
        case 'move_element': {
          const src = resolveElement(node.props.target);
          const dst = resolveElement(node.props.dest);
          if (src && dst && src.el !== dst.el) dst.el.appendChild(src.el);
          break;
        }
        case 'remove_element': {
          const rec = resolveElement(node.props.target);
          if (rec) { rec.el.remove(); if (rec.id) elementsById.delete(rec.id); }
          break;
        }
        case 'set_element_order': {
          const rec = resolveElement(node.props.target);
          if (rec) rec.el.style.order = String(node.props.value || 0);
          break;
        }
        case 'set_element_visibility': {
          const rec = resolveElement(node.props.target);
          if (rec) {
            const v = String(node.props.value || 'visible').toLowerCase();
            rec.el.style.visibility = v === 'hidden' ? 'hidden' : 'visible';
            rec.el.style.display = v === 'none' ? 'none' : '';
          }
          break;
        }

        // --- UI Elements ---
        case 'heading': {
          const el = document.createElement('h1');
          el.className = 'text-xl font-bold text-white tracking-tight';
          el.textContent = interpolateVars(String(node.props.text || ''), vars);
          registerElement({ id: node.props.id, type: 'heading', el, textTemplate: node.props.text, handlers: {} }, container);
          break;
        }
        case 'subheading': {
          const el = document.createElement('h2');
          el.className = 'text-sm font-semibold text-slate-100';
          el.textContent = interpolateVars(String(node.props.text || ''), vars);
          registerElement({ id: node.props.id, type: 'subheading', el, textTemplate: node.props.text, handlers: {} }, container);
          break;
        }
        case 'text':
        case 'paragraph': {
          const el = document.createElement('p');
          el.className = 'text-xs text-slate-300 leading-relaxed';
          el.textContent = interpolateVars(String(node.props.text || ''), vars);
          registerElement({ id: node.props.id, type: node.kind, el, textTemplate: node.props.text, handlers: {} }, container);
          break;
        }
        case 'quote': {
          const el = document.createElement('blockquote');
          el.className = 'text-xs italic text-slate-300 border-l-2 border-sky-400 pl-3 py-1';
          el.textContent = interpolateVars(String(node.props.text || ''), vars);
          registerElement({ id: node.props.id, type: 'quote', el, textTemplate: node.props.text, handlers: {} }, container);
          break;
        }
        case 'badge': {
          const el = document.createElement('span');
          el.className = 'inline-block px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-300 text-[11px] font-medium self-start';
          el.textContent = interpolateVars(String(node.props.text || ''), vars);
          registerElement({ id: node.props.id, type: 'badge', el, textTemplate: node.props.text, handlers: {} }, container);
          break;
        }
        case 'icon': {
          const el = buildMashIcon(interpolateVars(String(node.props.name || 'star'), vars), node.props.size || 18);
          registerElement({ id: node.props.id, type: 'icon', el, handlers: {} }, container);
          break;
        }
        case 'metric': {
          const el = document.createElement('div');
          el.className = 'rounded-xl border border-white/10 bg-slate-900/80 p-3.5';
          const lbl = document.createElement('div');
          lbl.setAttribute('data-msh-metric-label', '1');
          lbl.className = 'text-[11px] text-slate-400';
          lbl.textContent = interpolateVars(String(node.props.label || ''), vars);
          const val = document.createElement('div');
          val.className = 'text-2xl font-bold text-white tabular-nums mt-0.5';
          val.textContent = interpolateVars(String(node.props.value || '0'), vars);
          el.appendChild(lbl); el.appendChild(val);
          registerElement({ id: node.props.id, type: 'metric', el, labelEl: val, labelTemplate: node.props.label, textTemplate: node.props.value, handlers: {} }, container);
          break;
        }
        case 'code': {
          const el = document.createElement('pre');
          el.className = 'p-3 rounded-lg bg-slate-950 border border-white/10 font-mono text-[11px] text-emerald-300 overflow-x-auto';
          el.textContent = interpolateVars(String(node.props.text || ''), vars);
          registerElement({ id: node.props.id, type: 'code', el, textTemplate: node.props.text, handlers: {} }, container);
          break;
        }
        case 'alert':
        case 'notification_banner': {
          const tone = String(node.props.tone || 'info').toLowerCase();
          const toneCls = tone === 'success' ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-200'
            : tone === 'warning' ? 'bg-amber-950/50 border-amber-500/30 text-amber-200'
            : tone === 'error' ? 'bg-rose-950/50 border-rose-500/30 text-rose-200'
            : 'bg-sky-950/50 border-sky-500/30 text-sky-200';
          const el = document.createElement('div');
          el.className = `px-3.5 py-2.5 rounded-lg border text-xs ${toneCls}`;
          el.textContent = interpolateVars(String(node.props.text || ''), vars);
          registerElement({ id: node.props.id, type: node.kind, el, textTemplate: node.props.text, handlers: {} }, container);
          break;
        }
        case 'progress': {
          const el = document.createElement('div');
          el.className = 'w-full h-2.5 rounded-full bg-slate-800 overflow-hidden';
          const bar = document.createElement('div');
          bar.setAttribute('data-msh-bar', '1');
          bar.className = 'h-full rounded-full bg-sky-500 transition-all duration-200';
          el.appendChild(bar);
          registerElement({ id: node.props.id, type: 'progress', el, textTemplate: String(node.props.value || '0'), maxTemplate: String(node.props.max || '100'), handlers: {} }, container);
          break;
        }
        case 'spinner': {
          const el = buildMashSpinner(interpolateVars(String(node.props.label || 'Loading...'), vars));
          registerElement({ id: node.props.id, type: 'spinner', el, handlers: {} }, container);
          break;
        }
        case 'image': {
          const wrap = document.createElement('figure');
          wrap.className = 'space-y-1';
          const safeSrc = sanitizeSafeHttpUrl(interpolateVars(String(node.props.src || ''), vars));
          if (safeSrc) {
            const img = document.createElement('img');
            img.src = safeSrc;
            img.alt = String(node.props.caption || 'Image');
            img.className = 'max-w-full rounded-lg border border-white/10';
            wrap.appendChild(img);
          } else {
            const ph = document.createElement('div');
            ph.className = 'p-3 rounded-lg bg-slate-800/60 text-xs text-slate-400';
            ph.textContent = 'Invalid image URL (requires http/https).';
            wrap.appendChild(ph);
          }
          if (node.props.caption) {
            const cap = document.createElement('figcaption');
            cap.className = 'text-[11px] text-slate-400';
            cap.textContent = interpolateVars(String(node.props.caption), vars);
            wrap.appendChild(cap);
          }
          registerElement({ id: node.props.id, type: 'image', el: wrap, handlers: {} }, container);
          break;
        }
        case 'audio': {
          const el = document.createElement('audio');
          el.controls = true;
          el.className = 'w-full';
          const safeSrc = sanitizeSafeHttpUrl(interpolateVars(String(node.props.src || ''), vars));
          if (safeSrc) el.src = safeSrc;
          media.register(node.props.id, el);
          registerElement({ id: node.props.id, type: 'audio', el, handlers: {} }, container);
          break;
        }
        case 'video': {
          const el = document.createElement('video');
          el.controls = true;
          el.className = 'w-full rounded-lg border border-white/10 bg-black';
          const safeSrc = sanitizeSafeHttpUrl(interpolateVars(String(node.props.src || ''), vars));
          if (safeSrc) el.src = safeSrc;
          media.register(node.props.id, el);
          registerElement({ id: node.props.id, type: 'video', el, handlers: {} }, container);
          break;
        }
        case 'avatar': {
          const name = interpolateVars(String(node.props.name || 'U'), vars);
          const initials = name.split(/\s+/).map((p) => p[0] || '').join('').slice(0, 2).toUpperCase() || 'U';
          const el = document.createElement('div');
          el.className = 'w-10 h-10 rounded-full bg-gradient-to-br from-sky-500 to-indigo-500 flex items-center justify-center text-white font-bold text-sm shrink-0';
          el.textContent = initials;
          registerElement({ id: node.props.id, type: 'avatar', el, handlers: {} }, container);
          break;
        }
        case 'link': {
          const a = document.createElement('a');
          const safeUrl = sanitizeSafeHttpUrl(interpolateVars(String(node.props.url || ''), vars));
          a.href = safeUrl || '#';
          if (safeUrl) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
          a.className = 'text-xs text-sky-400 hover:text-sky-300 underline underline-offset-2 self-start';
          a.textContent = interpolateVars(String(node.props.label || 'Link'), vars);
          registerElement({ id: node.props.id, type: 'link', el: a, handlers: {} }, container);
          break;
        }
        case 'tooltip': {
          const el = document.createElement('span');
          el.className = 'inline-block px-2 py-0.5 rounded bg-slate-800 border border-white/10 text-xs text-slate-200 cursor-help self-start';
          el.title = interpolateVars(String(node.props.tip || ''), vars);
          el.textContent = interpolateVars(String(node.props.label || ''), vars);
          registerElement({ id: node.props.id, type: 'tooltip', el, handlers: {} }, container);
          break;
        }
        case 'tabs': {
          const items = parseListString(interpolateVars(String(node.props.items || ''), vars));
          if (node.props.id && items.length > 0 && vars[node.props.id] === undefined) assignVar(node.props.id, items[0]);
          const { el } = buildMashTabs(items, (tabName) => {
            if (node.props.id) assignVar(node.props.id, tabName);
            const rec = node.props.id ? elementsById.get(node.props.id) : undefined;
            if (rec?.handlers.change) executeStatements(rec.handlers.change, root, { count: 0 }, 0);
            refreshBindings();
          });
          registerElement({ id: node.props.id, type: 'tabs', el, handlers: {} }, container);
          break;
        }
        case 'accordion': {
          const el = buildMashAccordion(
            interpolateVars(String(node.props.title || 'Details'), vars),
            interpolateVars(String(node.props.content || ''), vars)
          );
          registerElement({ id: node.props.id, type: 'accordion', el, handlers: {} }, container);
          break;
        }
        case 'modal': {
          const modal = buildMashModal(
            interpolateVars(String(node.props.title || 'Modal'), vars),
            interpolateVars(String(node.props.message || ''), vars)
          );
          registerElement({ id: node.props.id, type: 'modal', el: modal.el, modalApi: modal, handlers: {} }, container);
          break;
        }
        case 'menu': {
          const items = parseListString(interpolateVars(String(node.props.items || ''), vars));
          const el = buildMashMenu(items, (label) => {
            if (node.props.id) assignVar(node.props.id, label);
            log('info', `Menu selected: ${label}`);
            const rec = node.props.id ? elementsById.get(node.props.id) : undefined;
            if (rec?.handlers.selection_change) executeStatements(rec.handlers.selection_change, root, { count: 0 }, 0);
            refreshBindings();
          });
          registerElement({ id: node.props.id, type: 'menu', el, handlers: {} }, container);
          break;
        }
        case 'table': {
          const rows = interpolateVars(String(node.props.rows || ''), vars).split(';').map((s) => s.trim()).filter(Boolean);
          const el = buildMashTable(rows);
          registerElement({ id: node.props.id, type: 'table', el, handlers: {} }, container);
          break;
        }
        case 'chart': {
          const vals = parseListString(interpolateVars(String(node.props.values || ''), vars)).map((v) => Number(v) || 0);
          const lbls = parseListString(interpolateVars(String(node.props.labels || ''), vars));
          const el = buildMashChart(interpolateVars(String(node.props.title || ''), vars), vals, lbls, node.props.chartType);
          registerElement({ id: node.props.id, type: 'chart', el, handlers: {} }, container);
          break;
        }
        case 'pagination': {
          if (node.props.id) assignVar(node.props.id, node.props.current || 1);
          const el = buildMashPagination(node.props.total || 5, node.props.current || 1, (page) => {
            if (node.props.id) assignVar(node.props.id, page);
            const rec = node.props.id ? elementsById.get(node.props.id) : undefined;
            if (rec?.handlers.change) executeStatements(rec.handlers.change, root, { count: 0 }, 0);
            refreshBindings();
          });
          registerElement({ id: node.props.id, type: 'pagination', el, handlers: {} }, container);
          break;
        }
        case 'breadcrumb': {
          const items = parseListString(interpolateVars(String(node.props.items || ''), vars));
          const el = buildMashBreadcrumb(items, (label) => {
            if (node.props.id) assignVar(node.props.id, label);
            refreshBindings();
          });
          registerElement({ id: node.props.id, type: 'breadcrumb', el, handlers: {} }, container);
          break;
        }
        case 'searchbar': {
          const wrap = document.createElement('div');
          wrap.className = 'relative w-full';
          const input = document.createElement('input');
          input.type = 'search';
          input.placeholder = interpolateVars(String(node.props.placeholder || 'Search...'), vars);
          input.className = 'w-full px-3 py-2 rounded-lg bg-slate-900 border border-white/10 focus:border-sky-400 outline-none text-xs text-white';
          input.addEventListener('input', () => { if (node.props.id) assignVar(node.props.id, input.value); refreshBindings(); });
          wrap.appendChild(input);
          registerElement({ id: node.props.id, type: 'searchbar', el: wrap, inputEl: input, handlers: {} }, container);
          break;
        }
        case 'clock': {
          const el = document.createElement('div');
          el.className = 'text-2xl font-mono font-bold text-white tabular-nums';
          const tick = () => { el.textContent = new Date().toLocaleTimeString(); };
          tick();
          const id = setInterval(() => { if (!disposed) tick(); }, 1000);
          activeTimers.push({ id, body: [], ms: 1000, paused: false });
          registerElement({ id: node.props.id, type: 'clock', el, handlers: {} }, container);
          break;
        }
        case 'date_display': {
          const el = document.createElement('div');
          el.className = 'text-xs text-slate-400';
          el.textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
          registerElement({ id: node.props.id, type: 'date_display', el, handlers: {} }, container);
          break;
        }
        case 'button': {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer transition active:scale-95';
          btn.textContent = interpolateVars(String(node.props.text || 'Button'), vars);
          registerElement({ id: node.props.id, type: 'button', el: btn, textTemplate: node.props.text, handlers: {} }, container);
          break;
        }
        case 'input':
        case 'password_input':
        case 'textarea': {
          const el = node.kind === 'textarea' ? document.createElement('textarea') : document.createElement('input');
          if (el instanceof HTMLInputElement) el.type = node.kind === 'password_input' ? 'password' : 'text';
          else el.rows = 3;
          el.placeholder = interpolateVars(String(node.props.placeholder || ''), vars);
          const initVal = interpolateVars(String(node.props.value || ''), vars);
          el.value = initVal;
          if (node.props.id && vars[node.props.id] === undefined) assignVar(node.props.id, initVal);
          el.className = 'w-full px-3 py-2 rounded-lg bg-slate-900 border border-white/10 focus:border-sky-400 outline-none text-xs text-white';
          el.addEventListener('input', () => {
            if (node.props.id) assignVar(node.props.id, el.value);
            refreshBindings();
          });
          registerElement({ id: node.props.id, type: node.kind, el, inputEl: el, handlers: {} }, container);
          break;
        }
        case 'number_input': {
          const wrap = document.createElement('label');
          wrap.className = 'flex flex-col gap-1 text-xs text-slate-300';
          if (node.props.label) {
            const lbl = document.createElement('span');
            lbl.textContent = interpolateVars(String(node.props.label), vars);
            wrap.appendChild(lbl);
          }
          const inp = document.createElement('input');
          inp.type = 'number';
          if (node.props.min !== undefined) inp.min = String(node.props.min);
          if (node.props.max !== undefined) inp.max = String(node.props.max);
          inp.value = String(node.props.value ?? 0);
          inp.className = 'w-full px-3 py-2 rounded-lg bg-slate-900 border border-white/10 focus:border-sky-400 outline-none text-xs text-white tabular-nums';
          if (node.props.id && vars[node.props.id] === undefined) assignVar(node.props.id, Number(inp.value) || 0);
          inp.addEventListener('input', () => { if (node.props.id) assignVar(node.props.id, Number(inp.value) || 0); refreshBindings(); });
          wrap.appendChild(inp);
          registerElement({ id: node.props.id, type: 'number_input', el: wrap, inputEl: inp, handlers: {} }, container);
          break;
        }
        case 'toggle':
        case 'checkbox': {
          const wrap = document.createElement('label');
          wrap.className = 'flex items-center justify-between gap-3 py-1 text-xs text-slate-200 cursor-pointer';
          const lbl = document.createElement('span');
          lbl.textContent = interpolateVars(String(node.props.label || ''), vars);
          const inp = document.createElement('input');
          inp.type = 'checkbox';
          inp.checked = Boolean(node.props.value);
          inp.className = 'w-4 h-4 accent-sky-500 cursor-pointer';
          if (node.props.id && vars[node.props.id] === undefined) assignVar(node.props.id, inp.checked);
          inp.addEventListener('change', () => { if (node.props.id) assignVar(node.props.id, inp.checked); refreshBindings(); });
          if (node.kind === 'checkbox') { wrap.className = 'flex items-center gap-2.5 py-1 text-xs text-slate-200 cursor-pointer'; wrap.appendChild(inp); wrap.appendChild(lbl); }
          else { wrap.appendChild(lbl); wrap.appendChild(inp); }
          registerElement({ id: node.props.id, type: node.kind, el: wrap, inputEl: inp, handlers: {} }, container);
          break;
        }
        case 'radio': {
          const items = parseListString(interpolateVars(String(node.props.items || ''), vars));
          const groupName = `msh_radio_${node.props.id || Math.random().toString(36).slice(2, 7)}`;
          const wrap = document.createElement('div');
          wrap.className = 'flex flex-wrap gap-3';
          if (node.props.id && items.length > 0 && vars[node.props.id] === undefined) assignVar(node.props.id, items[0]);
          items.forEach((opt, i) => {
            const lbl = document.createElement('label');
            lbl.className = 'inline-flex items-center gap-1.5 text-xs text-slate-200 cursor-pointer';
            const inp = document.createElement('input');
            inp.type = 'radio'; inp.name = groupName; inp.value = opt; inp.checked = i === 0;
            inp.className = 'accent-sky-500';
            inp.addEventListener('change', () => { if (node.props.id) assignVar(node.props.id, opt); refreshBindings(); });
            lbl.appendChild(inp);
            const sp = document.createElement('span'); sp.textContent = opt; lbl.appendChild(sp);
            wrap.appendChild(lbl);
          });
          registerElement({ id: node.props.id, type: 'radio', el: wrap, handlers: {} }, container);
          break;
        }
        case 'slider': {
          const wrap = document.createElement('div');
          wrap.className = 'flex flex-col gap-1';
          const hdr = document.createElement('div');
          hdr.className = 'flex items-center justify-between text-xs text-slate-300';
          const lbl = document.createElement('span'); lbl.textContent = interpolateVars(String(node.props.label || 'Value'), vars);
          const readout = document.createElement('span'); readout.className = 'font-mono tabular-nums text-sky-300'; readout.textContent = String(node.props.value ?? 50);
          hdr.appendChild(lbl); hdr.appendChild(readout);
          const inp = document.createElement('input');
          inp.type = 'range'; inp.min = String(node.props.min ?? 0); inp.max = String(node.props.max ?? 100); inp.value = String(node.props.value ?? 50);
          inp.className = 'w-full accent-sky-500 cursor-pointer';
          if (node.props.id && vars[node.props.id] === undefined) assignVar(node.props.id, Number(inp.value));
          inp.addEventListener('input', () => {
            readout.textContent = inp.value;
            if (node.props.id) assignVar(node.props.id, Number(inp.value));
            refreshBindings();
          });
          wrap.appendChild(hdr); wrap.appendChild(inp);
          registerElement({ id: node.props.id, type: 'slider', el: wrap, inputEl: inp, handlers: {} }, container);
          break;
        }
        case 'dropdown': {
          const sel = document.createElement('select');
          sel.className = 'w-full px-3 py-2 rounded-lg bg-slate-900 border border-white/10 focus:border-sky-400 outline-none text-xs text-white';
          const items = parseListString(interpolateVars(String(node.props.items || ''), vars));
          items.forEach((opt) => {
            const o = document.createElement('option'); o.value = opt; o.textContent = opt; sel.appendChild(o);
          });
          if (node.props.id && items.length > 0 && vars[node.props.id] === undefined) assignVar(node.props.id, items[0]);
          sel.addEventListener('change', () => { if (node.props.id) assignVar(node.props.id, sel.value); refreshBindings(); });
          registerElement({ id: node.props.id, type: 'dropdown', el: sel, inputEl: sel, handlers: {} }, container);
          break;
        }
        case 'colorpicker': {
          const inp = document.createElement('input');
          inp.type = 'color'; inp.value = sanitizeColor(node.props.value) || '#38bdf8';
          inp.className = 'w-full h-9 rounded-lg border border-white/10 bg-slate-900 cursor-pointer p-0.5';
          if (node.props.id && vars[node.props.id] === undefined) assignVar(node.props.id, inp.value);
          inp.addEventListener('input', () => { if (node.props.id) assignVar(node.props.id, inp.value); refreshBindings(); });
          registerElement({ id: node.props.id, type: 'colorpicker', el: inp, inputEl: inp, handlers: {} }, container);
          break;
        }
        case 'datepicker': {
          const inp = document.createElement('input');
          inp.type = 'date'; inp.value = String(node.props.value || '');
          inp.className = 'w-full px-3 py-2 rounded-lg bg-slate-900 border border-white/10 focus:border-sky-400 outline-none text-xs text-white';
          if (node.props.id && vars[node.props.id] === undefined) assignVar(node.props.id, inp.value);
          inp.addEventListener('change', () => { if (node.props.id) assignVar(node.props.id, inp.value); refreshBindings(); });
          registerElement({ id: node.props.id, type: 'datepicker', el: inp, inputEl: inp, handlers: {} }, container);
          break;
        }
        case 'filepicker': {
          const inp = document.createElement('input');
          inp.type = 'file';
          inp.className = 'w-full text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-sky-600 file:text-white file:cursor-pointer';
          inp.addEventListener('change', () => {
            const f = inp.files?.[0];
            if (f && node.props.id) {
              assignVar(node.props.id, f.name);
              const reader = new FileReader();
              reader.onload = () => {
                if (!disposed) {
                  assignVar(`${node.props.id}Content`, String(reader.result ?? ''));
                  refreshBindings();
                }
              };
              reader.readAsText(f);
            }
          });
          registerElement({ id: node.props.id, type: 'filepicker', el: inp, inputEl: inp, handlers: {} }, container);
          break;
        }
        case 'rating': {
          const max = node.props.max || 5;
          let cur = node.props.value || 3;
          const wrap = document.createElement('div');
          wrap.className = 'flex items-center gap-1';
          if (node.props.id && vars[node.props.id] === undefined) assignVar(node.props.id, cur);
          const paint = () => {
            wrap.innerHTML = '';
            for (let i = 1; i <= max; i++) {
              const star = document.createElement('button');
              star.type = 'button';
              star.className = i <= cur ? 'text-amber-400 text-lg cursor-pointer' : 'text-slate-600 text-lg cursor-pointer';
              star.textContent = '★';
              star.addEventListener('click', () => {
                cur = i;
                if (node.props.id) assignVar(node.props.id, cur);
                paint();
                refreshBindings();
              });
              wrap.appendChild(star);
            }
          };
          paint();
          registerElement({ id: node.props.id, type: 'rating', el: wrap, handlers: {} }, container);
          break;
        }
        case 'counter': {
          let cur = Number(node.props.value ?? 0);
          if (node.props.id && vars[node.props.id] === undefined) assignVar(node.props.id, cur);
          const wrap = document.createElement('div');
          wrap.className = 'inline-flex items-center gap-2 rounded-lg border border-white/10 bg-slate-900 p-1 self-start';
          const minus = document.createElement('button'); minus.type = 'button'; minus.className = 'w-7 h-7 rounded bg-slate-800 hover:bg-slate-700 text-white cursor-pointer'; minus.textContent = '−';
          const valEl = document.createElement('span'); valEl.className = 'px-3 text-xs font-mono tabular-nums text-white'; valEl.textContent = String(cur);
          const plus = document.createElement('button'); plus.type = 'button'; plus.className = 'w-7 h-7 rounded bg-slate-800 hover:bg-slate-700 text-white cursor-pointer'; plus.textContent = '+';
          const update = (d: number) => { cur += d; valEl.textContent = String(cur); if (node.props.id) assignVar(node.props.id, cur); refreshBindings(); };
          minus.addEventListener('click', () => update(-1));
          plus.addEventListener('click', () => update(1));
          wrap.appendChild(minus); wrap.appendChild(valEl); wrap.appendChild(plus);
          registerElement({ id: node.props.id, type: 'counter', el: wrap, handlers: {} }, container);
          break;
        }
        case 'list': {
          const el = document.createElement('div');
          el.className = 'flex flex-col gap-1.5';
          const items = parseListString(interpolateVars(String(node.props.items || ''), vars));
          if (node.props.id) assignVar(node.props.id, items);
          renderListItems(el, items, node.props.id);
          registerElement({ id: node.props.id, type: 'list', el, handlers: {} }, container);
          break;
        }
        case 'list_add': {
          const id = node.props.listId;
          const val = interpolateVars(String(node.props.value || ''), vars).trim();
          if (id && val) {
            if (!Array.isArray(vars[id])) vars[id] = [];
            vars[id].push(val);
            refreshBindings();
          }
          break;
        }
        case 'list_remove': {
          const id = node.props.listId;
          const val = interpolateVars(String(node.props.value || ''), vars).trim();
          if (id && Array.isArray(vars[id])) {
            vars[id] = vars[id].filter((x: string) => x !== val);
            refreshBindings();
          }
          break;
        }
        case 'list_clear': {
          if (node.props.listId) { vars[node.props.listId] = []; refreshBindings(); }
          break;
        }

        // --- Styling ---
        case 'style': {
          const rec = resolveElement(node.props.target);
          if (rec) applyStyle(rec.el, node.props.prop, node.props.value);
          break;
        }
        case 'set_theme': {
          const th = String(node.props.theme || 'dark').toLowerCase();
          if (th === 'light') { root.style.backgroundColor = '#f8fafc'; root.style.color = '#0f172a'; }
          else { root.style.backgroundColor = '#0f172a'; root.style.color = '#f1f5f9'; }
          break;
        }

        // --- Variables & Data Types ---
        case 'set_var':
        case 'set_const': {
          const rawExpr = String(node.props.expr ?? '');
          let val: any = evalExpression(rawExpr, vars);
          if (node.props.varType === 'number') val = Number(val) || 0;
          else if (node.props.varType === 'boolean') val = Boolean(val);
          else if (node.props.varType === 'text') val = String(val ?? '');
          else if (node.props.varType === 'list') val = parseListString(val);
          else if (node.props.varType === 'object') {
            try { val = typeof val === 'string' ? JSON.parse(val) : val; } catch { val = {}; }
          }
          vars[node.props.name] = val;
          if (node.kind === 'set_const') constants.add(node.props.name);
          refreshBindings();
          break;
        }
        case 'change_var':
          assignVar(node.props.name, evalExpression(String(node.props.expr ?? ''), vars));
          refreshBindings();
          break;
        case 'delete_var':
          delete vars[node.props.name];
          refreshBindings();
          break;
        case 'clear_var':
          if (node.props.name) assignVar(node.props.name, '');
          refreshBindings();
          break;
        case 'get_var':
          if (node.props.target) assignVar(node.props.target, vars[node.props.name] ?? '');
          break;
        case 'check_var':
          if (node.props.target) assignVar(node.props.target, Object.prototype.hasOwnProperty.call(vars, node.props.name));
          break;
        case 'combine_text': {
          const combined = (node.props.parts || []).map((p: string) => {
            if ((p.startsWith('"') && p.endsWith('"')) || (p.startsWith("'") && p.endsWith("'"))) return interpolateVars(unquote(p), vars);
            return vars[p] !== undefined ? String(vars[p]) : interpolateVars(p, vars);
          }).join('');
          assignVar(node.props.target, combined);
          refreshBindings();
          break;
        }
        case 'convert_text':
          assignVar(node.props.target, Number(evalExpression(String(node.props.expr), vars)) || 0);
          refreshBindings();
          break;
        case 'convert_number':
          assignVar(node.props.target, String(evalExpression(String(node.props.expr), vars) ?? ''));
          refreshBindings();
          break;
        case 'append_var':
          assignVar(node.props.target, `${vars[node.props.target] ?? ''}${interpolateVars(String(node.props.expr || ''), vars)}`);
          refreshBindings();
          break;

        // --- Math ---
        case 'math_op': {
          const cur = Number(vars[node.props.target]) || 0;
          const operand = Number(evalExpression(String(node.props.expr), vars)) || 0;
          let next = cur;
          if (node.props.op === 'add') next = cur + operand;
          else if (node.props.op === 'subtract') next = cur - operand;
          else if (node.props.op === 'multiply') next = cur * operand;
          else if (node.props.op === 'divide') next = operand === 0 ? 0 : cur / operand;
          else if (node.props.op === 'modulo') next = operand === 0 ? 0 : cur % operand;
          assignVar(node.props.target, next);
          refreshBindings();
          break;
        }
        case 'math_unary': {
          const v = Number(evalExpression(String(node.props.expr), vars)) || 0;
          const res = node.props.fn === 'floor' ? Math.floor(v)
            : node.props.fn === 'ceil' ? Math.ceil(v)
            : node.props.fn === 'abs' ? Math.abs(v)
            : Math.round(v);
          assignVar(node.props.target, res);
          refreshBindings();
          break;
        }
        case 'math_pair': {
          const a = Number(evalExpression(String(node.props.a), vars)) || 0;
          const b = Number(evalExpression(String(node.props.b), vars)) || 0;
          assignVar(node.props.target, node.props.fn === 'min' ? Math.min(a, b) : Math.max(a, b));
          refreshBindings();
          break;
        }
        case 'math_calc': {
          const fn = node.props.fn;
          if (fn === 'percentage') {
            const a = Number(evalExpression(String(node.props.a), vars)) || 0;
            const b = Number(evalExpression(String(node.props.b), vars)) || 1;
            assignVar(node.props.target, Math.round((a / b) * 10000) / 100);
          } else if (fn === 'average') {
            const nums = parseListString(interpolateVars(String(node.props.a || ''), vars)).map(Number).filter(Number.isFinite);
            assignVar(node.props.target, nums.length ? Math.round((nums.reduce((s, x) => s + x, 0) / nums.length) * 100) / 100 : 0);
          } else if (fn === 'sqrt') {
            assignVar(node.props.target, Math.sqrt(Math.max(0, Number(evalExpression(String(node.props.a), vars)) || 0)));
          } else if (fn === 'power') {
            assignVar(node.props.target, Math.pow(Number(evalExpression(String(node.props.a), vars)) || 0, Number(evalExpression(String(node.props.b), vars)) || 0));
          }
          refreshBindings();
          break;
        }
        case 'random_var': {
          const lo = Number(evalExpression(String(node.props.min), vars)) || 0;
          const hi = Number(evalExpression(String(node.props.max), vars)) || 100;
          assignVar(node.props.target, Math.floor(Math.random() * (hi - lo + 1)) + lo);
          refreshBindings();
          break;
        }

        // --- Element Actions ---
        case 'set_element_text': {
          const rec = resolveElement(node.props.target);
          if (rec) {
            rec.textTemplate = node.props.text;
            const txt = interpolateVars(String(node.props.text || ''), vars);
            if (rec.labelEl) rec.labelEl.textContent = txt;
            else rec.el.textContent = txt;
          }
          break;
        }
        case 'set_element_max': {
          const rec = resolveElement(node.props.target);
          if (rec) { rec.maxTemplate = node.props.expr; refreshBindings(); }
          break;
        }
        case 'clear_element': {
          const rec = elementsById.get(node.props.target);
          if (rec?.inputEl) { rec.inputEl.value = ''; assignVar(node.props.target, ''); }
          break;
        }
        case 'show_hide': {
          const rec = resolveElement(node.props.target);
          if (rec) {
            if (rec.modalApi) { node.props.visible ? rec.modalApi.open() : rec.modalApi.close(); }
            else rec.el.style.display = node.props.visible ? '' : 'none';
          }
          break;
        }
        case 'enable_disable': {
          const rec = resolveElement(node.props.target);
          if (rec) {
            const ctrl = (rec.inputEl || rec.el) as HTMLButtonElement | HTMLInputElement;
            ctrl.disabled = !node.props.enabled;
            rec.el.style.opacity = node.props.enabled ? '1' : '0.45';
          }
          break;
        }
        case 'focus_element': {
          const rec = resolveElement(node.props.target);
          (rec?.inputEl || rec?.el)?.focus?.();
          break;
        }

        // --- Logic & Flow ---
        case 'if': {
          if (Boolean(evalExpression(node.props.condition, vars))) {
            const sig = executeStatements(node.body || [], container, budget, callDepth);
            if (sig) return sig;
          } else {
            let matched = false;
            if (node.elseIfBranches) {
              for (const br of node.elseIfBranches) {
                if (Boolean(evalExpression(br.condition, vars))) {
                  matched = true;
                  const sig = executeStatements(br.body, container, budget, callDepth);
                  if (sig) return sig;
                  break;
                }
              }
            }
            if (!matched && node.elseBody) {
              const sig = executeStatements(node.elseBody, container, budget, callDepth);
              if (sig) return sig;
            }
          }
          break;
        }
        case 'repeat': {
          const count = sanitizeNumberRange(evalExpression(String(node.props.countExpr), vars), 0, MAX_LOOP_ITERS, 1);
          for (let i = 1; i <= count; i++) {
            vars._index = i;
            const sig = executeStatements(node.body || [], container, budget, callDepth);
            if (sig?.type === 'break') break;
            if (sig?.type === 'continue') continue;
            if (sig?.type === 'return' || sig?.type === 'stop') return sig;
          }
          break;
        }
        case 'repeat_while': {
          let guard = 0;
          while (Boolean(evalExpression(node.props.condition, vars)) && guard < MAX_LOOP_ITERS) {
            guard++;
            vars._index = guard;
            const sig = executeStatements(node.body || [], container, budget, callDepth);
            if (sig?.type === 'break') break;
            if (sig?.type === 'continue') continue;
            if (sig?.type === 'return' || sig?.type === 'stop') return sig;
          }
          break;
        }
        case 'for_each': {
          const listVal = evalExpression(node.props.listExpr, vars);
          const arr = Array.isArray(listVal) ? listVal : parseListString(listVal);
          for (let i = 0; i < Math.min(arr.length, MAX_LOOP_ITERS); i++) {
            vars[node.props.itemVar] = arr[i];
            vars._index = i + 1;
            const sig = executeStatements(node.body || [], container, budget, callDepth);
            if (sig?.type === 'break') break;
            if (sig?.type === 'continue') continue;
            if (sig?.type === 'return' || sig?.type === 'stop') return sig;
          }
          break;
        }
        case 'break': return { type: 'break' };
        case 'continue': return { type: 'continue' };
        case 'return': return { type: 'return', value: node.props.expr ? evalExpression(node.props.expr, vars) : undefined };
        case 'stop': return { type: 'stop' };
        case 'wait': {
          const idx = nodes.indexOf(node);
          const rest = nodes.slice(idx + 1);
          if (rest.length > 0) {
            const id = setTimeout(() => { if (!disposed) executeStatements(rest, container, { count: 0 }, callDepth); }, Math.max(0, node.props.ms || 0));
            activeTimeouts.push(id);
          }
          return null;
        }
        case 'function_def':
          functionsMap.set(node.props.name, { params: node.props.params || [], body: node.body || [] });
          break;
        case 'call_function': {
          if (callDepth >= MAX_CALL_DEPTH) { log('warn', 'Max function call depth reached.'); break; }
          const fn = functionsMap.get(node.props.name);
          if (!fn) { log('error', `Function "${node.props.name}" is not defined.`); break; }
          const saved: Record<string, any> = {};
          fn.params.forEach((p, i) => {
            saved[p] = vars[p];
            vars[p] = evalExpression(String(node.props.args?.[i] ?? ''), vars);
          });
          const sig = executeStatements(fn.body, container, budget, callDepth + 1);
          fn.params.forEach((p) => { if (saved[p] !== undefined) vars[p] = saved[p]; else delete vars[p]; });
          if (node.props.target) assignVar(node.props.target, sig?.type === 'return' ? sig.value : '');
          refreshBindings();
          break;
        }
        case 'compare_values': {
          const a = evalExpression(String(node.props.a), vars);
          const b = evalExpression(String(node.props.b), vars);
          const cmp = Number(a) > Number(b) ? 1 : Number(a) < Number(b) ? -1 : (String(a) === String(b) ? 0 : 1);
          assignVar(node.props.target, cmp);
          refreshBindings();
          break;
        }
        case 'check_condition':
          assignVar(node.props.target, Boolean(evalExpression(String(node.props.condition), vars)));
          refreshBindings();
          break;
        case 'calc_expr':
          assignVar(node.props.target, evalExpression(String(node.props.expr), vars));
          refreshBindings();
          break;
        case 'try_catch': {
          try {
            executeStatements(node.body || [], container, budget, callDepth);
          } catch (err: any) {
            vars[node.props.errorVar || 'error'] = String(err?.message || err);
            if (node.elseBody) executeStatements(node.elseBody, container, budget, callDepth);
          }
          break;
        }
        case 'handle_error':
          errorHandlers[node.props.channel || 'error'] = node.body || [];
          break;

        // --- Events ---
        case 'on_event': {
          if (lastCreated) attachEventDom(lastCreated, node.props.event, node.body || []);
          break;
        }

        // --- Timers & Stopwatch ---
        case 'every': {
          if (activeTimers.length + activeTimeouts.length >= MAX_TIMERS_PER_WINDOW) break;
          const body = node.body || [];
          const ms = Math.max(100, node.props.ms || 1000);
          const entry = {
            ms, body, paused: false,
            id: setInterval(() => { if (!disposed && !timersPaused && !entry.paused) executeStatements(body, root, { count: 0 }, 0); }, ms)
          };
          activeTimers.push(entry);
          break;
        }
        case 'after': {
          if (activeTimers.length + activeTimeouts.length >= MAX_TIMERS_PER_WINDOW) break;
          const body = node.body || [];
          const id = setTimeout(() => { if (!disposed) executeStatements(body, root, { count: 0 }, 0); }, node.props.ms || 1000);
          activeTimeouts.push(id);
          break;
        }
        case 'timer_control': {
          if (node.props.op === 'pause') timersPaused = true;
          else if (node.props.op === 'resume' || node.props.op === 'start') timersPaused = false;
          else if (node.props.op === 'stop') stopAllTimers();
          break;
        }
        case 'stopwatch_control': {
          if (node.props.op === 'start') stopwatchStart = performance.now();
          else if (stopwatchStart !== null) {
            stopwatchElapsed = Math.round(performance.now() - stopwatchStart);
            stopwatchStart = null;
          }
          break;
        }
        case 'get_elapsed_time':
          assignVar(node.props.target, stopwatchStart !== null ? Math.round(performance.now() - stopwatchStart) : stopwatchElapsed);
          break;
        case 'stop_timers': stopAllTimers(); break;

        // --- File System (Sandboxed) ---
        case 'save_file':
          try {
            const p = sandboxFS.saveFile(interpolateVars(String(node.props.fileName || ''), vars), interpolateVars(String(node.props.content || ''), vars));
            log('success', `Saved file: ${p}`);
          } catch (err: any) {
            const msg = String(err?.message || 'Save failed');
            log('error', msg);
            runErrorHandler(msg.includes('PERMISSION') ? 'permission' : 'security', msg);
          }
          break;
        case 'read_file':
          try {
            const f = interpolateVars(String(node.props.fileName || ''), vars);
            assignVar(node.props.targetVar, sandboxFS.readFileSync(f));
            void sandboxFS.readFile(f).then((full) => {
              if (!disposed) { assignVar(node.props.targetVar, full); refreshBindings(); }
            });
          } catch (err: any) {
            assignVar(node.props.targetVar, '');
            runErrorHandler('permission', String(err?.message || 'Read failed'));
          }
          break;
        case 'delete_file':
          try { sandboxFS.deleteFile(interpolateVars(String(node.props.fileName || ''), vars)); } catch (err: any) { runErrorHandler('security', String(err?.message)); }
          break;
        case 'rename_file':
          try { sandboxFS.rename(interpolateVars(String(node.props.fileName || ''), vars), interpolateVars(String(node.props.newName || ''), vars)); } catch (err: any) { runErrorHandler('security', String(err?.message)); }
          break;
        case 'copy_file':
          try { sandboxFS.copyFile(interpolateVars(String(node.props.fileName || ''), vars), interpolateVars(String(node.props.dest || ''), vars)); } catch (err: any) { runErrorHandler('security', String(err?.message)); }
          break;
        case 'move_file':
          try { sandboxFS.moveFile(interpolateVars(String(node.props.fileName || ''), vars), interpolateVars(String(node.props.dest || ''), vars)); } catch (err: any) { runErrorHandler('security', String(err?.message)); }
          break;
        case 'check_file_exists':
          try { assignVar(node.props.target, sandboxFS.exists(interpolateVars(String(node.props.fileName || ''), vars))); } catch { assignVar(node.props.target, false); }
          break;
        case 'create_folder':
          try { sandboxFS.createFolder(interpolateVars(String(node.props.folderName || ''), vars)); } catch (err: any) { runErrorHandler('security', String(err?.message)); }
          break;
        case 'delete_folder':
          try { sandboxFS.deleteFolder(interpolateVars(String(node.props.folderName || ''), vars)); } catch (err: any) { runErrorHandler('security', String(err?.message)); }
          break;
        case 'list_files':
          try { assignVar(node.props.target, sandboxFS.listFiles(interpolateVars(String(node.props.folder || ''), vars))); } catch { assignVar(node.props.target, []); }
          break;
        case 'list_folders':
          try { assignVar(node.props.target, sandboxFS.listFolders(interpolateVars(String(node.props.folder || ''), vars))); } catch { assignVar(node.props.target, []); }
          break;
        case 'get_file_info':
          try { assignVar(node.props.target, sandboxFS.getInfo(interpolateVars(String(node.props.fileName || ''), vars)) || {}); } catch { assignVar(node.props.target, {}); }
          break;
        case 'get_file_size':
          try { assignVar(node.props.target, sandboxFS.getSize(interpolateVars(String(node.props.fileName || ''), vars))); } catch { assignVar(node.props.target, 0); }
          break;
        case 'get_file_name':
          assignVar(node.props.target, sandboxFS.getName(interpolateVars(String(node.props.fileName || ''), vars)));
          break;
        case 'export_file':
          try { sandboxFS.exportFile(interpolateVars(String(node.props.fileName || ''), vars)); } catch (err: any) { log('error', String(err?.message)); }
          break;
        case 'import_file':
          void sandboxFS.importFile().then((res) => {
            if (!disposed && res) { assignVar(node.props.target, res.content); refreshBindings(); }
          });
          break;

        // --- System Integration ---
        case 'notify':
          notifyMashOS(interpolateVars(String(node.props.title || 'MashScript'), vars), interpolateVars(String(node.props.message || ''), vars));
          break;
        case 'toast': showToast(interpolateVars(String(node.props.message || ''), vars)); break;
        case 'show_dialog':
          void showMashDialog(interpolateVars(String(node.props.title), vars), interpolateVars(String(node.props.message), vars)).then((r) => {
            if (!disposed) { assignVar(node.props.target, r ?? ''); refreshBindings(); }
          });
          break;
        case 'show_alert':
          void showMashAlert(interpolateVars(String(node.props.title), vars), interpolateVars(String(node.props.message), vars));
          break;
        case 'show_confirm':
          void showMashConfirm(interpolateVars(String(node.props.title), vars), interpolateVars(String(node.props.message), vars)).then((ok) => {
            if (!disposed) { assignVar(node.props.target, ok); refreshBindings(); }
          });
          break;
        case 'sound': playMashSound(interpolateVars(String(node.props.effect || 'click'), vars)); break;
        case 'stop_sound': stopMashSound(); break;
        case 'copy_text':
          navigator.clipboard?.writeText(interpolateVars(String(node.props.text || ''), vars)).catch(() => {});
          break;
        case 'open_app': (window as any).MashCore?.apps?.open?.(String(node.props.appId || '')); break;
        case 'close_app': closeMashApp(String(node.props.appId || '')); break;
        case 'open_settings': openMashSettings(); break;
        case 'open_file': openMashFileInViewer(interpolateVars(String(node.props.path || ''), vars)); break;
        case 'open_url': {
          const safe = sanitizeSafeHttpUrl(interpolateVars(String(node.props.url || ''), vars));
          if (safe) { const a = document.createElement('a'); a.href = safe; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.click(); }
          break;
        }
        case 'open_notification_center': openMashNotificationCenter(); break;
        case 'set_wallpaper':
          try { setMashWallpaper(interpolateVars(String(node.props.url || ''), vars), perms); }
          catch (err: any) { log('error', String(err?.message)); runErrorHandler('permission', String(err?.message)); }
          break;
        case 'get_sys_info': {
          const k = node.props.key;
          if (k === 'theme') assignVar(node.props.target, getMashSystemTheme());
          else if (k === 'screenSize') assignVar(node.props.target, `${window.innerWidth}x${window.innerHeight}`);
          else if (k === 'time') assignVar(node.props.target, new Date().toLocaleTimeString());
          else if (k === 'battery') {
            assignVar(node.props.target, 'Checking...');
            void getBatteryStatusInfo().then((b) => { if (!disposed) { assignVar(node.props.target, b.summary); refreshBindings(); } });
          } else {
            assignVar(node.props.target, getMashSystemInfo());
          }
          break;
        }

        // --- Data Storage & Collections ---
        case 'data_op': {
          const op = node.props.op;
          const k = interpolateVars(String(node.props.key || ''), vars);
          const v = interpolateVars(String(node.props.value || ''), vars);
          if (op === 'save') store.save(k, v);
          else if (op === 'load') assignVar(node.props.target, store.load(k, ''));
          else if (op === 'update') store.update(k, v);
          else if (op === 'delete') store.delete(k);
          else if (op === 'clear') store.clear();
          else if (op === 'export') assignVar(node.props.target || 'exportedData', store.exportAll());
          else if (op === 'import') store.importAll(String(evalExpression(node.props.key || node.props.value, vars)));
          refreshBindings();
          break;
        }
        case 'collection_op': {
          const op = node.props.op;
          const coll = interpolateVars(String(node.props.collection || ''), vars);
          const val = interpolateVars(String(node.props.value || ''), vars);
          if (op === 'create') store.createCollection(coll);
          else if (op === 'add') store.addItem(coll, val);
          else if (op === 'remove') store.removeItem(coll, val);
          else if (op === 'find') assignVar(node.props.target, store.findItem(coll, val));
          else if (op === 'filter') assignVar(node.props.target, store.filterItems(coll, val));
          else if (op === 'sort') store.sortItems(coll, node.props.order || 'asc');
          else if (op === 'count') assignVar(node.props.target, store.countItems(coll));
          refreshBindings();
          break;
        }
        case 'settings_op': {
          const k = interpolateVars(String(node.props.key || ''), vars);
          if (node.props.op === 'store') store.storeSetting(k, interpolateVars(String(node.props.value || ''), vars));
          else assignVar(node.props.target, store.loadSetting(k, ''));
          refreshBindings();
          break;
        }
        case 'json_op': {
          const rawProp = String(node.props.value || '').trim();
          const raw = (vars[rawProp] !== undefined ? String(vars[rawProp]) : interpolateVars(rawProp, vars));
          if (node.props.op === 'parse') {
            try { assignVar(node.props.target, JSON.parse(raw)); }
            catch (err: any) { throw new Error(`Invalid JSON: ${err?.message || 'parse error'}`); }
          } else {
            const obj: Record<string, string> = {};
            raw.split(',').forEach((pair) => {
              const idx = pair.indexOf('=');
              if (idx > 0) obj[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
            });
            assignVar(node.props.target, JSON.stringify(obj));
          }
          break;
        }

        // --- Animations ---
        case 'animate': {
          const rec = resolveElement(node.props.target);
          if (rec) anims.play(rec.el, node.props.anim, node.props.value);
          break;
        }
        case 'anim_setting': {
          const rec = resolveElement(node.props.target);
          if (!rec) break;
          if (node.props.setting === 'transition') anims.setTransition(rec.el, String(node.props.value));
          else if (node.props.setting === 'duration') anims.setDuration(rec.el, Number(node.props.value));
          else if (node.props.setting === 'delay') anims.setDelay(rec.el, Number(node.props.value));
          else if (node.props.setting === 'stop') anims.stop(rec.el);
          else if (node.props.setting === 'loading') anims.setLoading(rec.el, Boolean(node.props.value));
          break;
        }

        // --- Media ---
        case 'media_op': {
          const op = node.props.op;
          const id = node.props.id || undefined;
          const mt = node.props.mediaType || 'audio';
          if (op === 'play') media.play(id, mt, node.props.src ? sanitizeSafeHttpUrl(interpolateVars(node.props.src, vars)) || undefined : undefined);
          else if (op === 'pause') media.pause(id, mt);
          else if (op === 'resume') media.resume(id, mt);
          else if (op === 'stop') media.stop(id, mt);
          else if (op === 'volume') media.setVolume(id, Number(node.props.value));
          else if (op === 'source') { const s = sanitizeSafeHttpUrl(interpolateVars(String(node.props.src), vars)); if (s) media.setSource(id, s); }
          else if (op === 'speed') media.setSpeed(id, Number(node.props.value));
          else if (op === 'duration') assignVar(node.props.target, media.getDuration(id));
          break;
        }

        // --- Dev Tools ---
        case 'log':
          log(node.props.level || 'log', interpolateVars(String(node.props.text || ''), vars));
          break;
        case 'clear_console':
          options?.onClearLog?.();
          break;
        case 'inspect_var':
          log('info', `[Inspect ${node.props.name}] = ${JSON.stringify(vars[node.props.name])}`);
          break;
        case 'validate_app': {
          const errCount = result.diagnostics.filter((d) => d.level === 'error').length;
          assignVar(node.props.target, errCount === 0 ? 'Valid (0 errors)' : `${errCount} error(s) found`);
          break;
        }
        case 'set_app_meta': {
          const k = node.props.key as keyof MashAppMetadata;
          const v = interpolateVars(String(node.props.value || ''), vars);
          if (k && k !== 'id') (appMeta as any)[k] = v;
          if (k === 'icon') options?.onIconChange?.(v);
          break;
        }
        case 'get_app_meta':
          assignVar(node.props.target, node.props.key === 'version' ? appMeta.version : { ...appMeta });
          break;
        case 'component_def':
          componentsMap.set(node.props.name, node.body || []);
          break;
        case 'component_use': {
          const comp = componentsMap.get(node.props.name);
          if (comp) executeStatements(comp, container, budget, callDepth + 1);
          break;
        }
        case 'module_export':
          mashModuleRegistry.set(node.props.name, result.ast);
          break;
        case 'module_import': {
          const mod = mashModuleRegistry.get(node.props.name);
          if (mod) log('info', `Imported module "${node.props.name}"`);
          else log('warn', `Module "${node.props.name}" not found.`);
          break;
        }

        // --- Networking (Permission-gated) ---
        case 'net_timeout': netTimeoutMs = node.props.ms || 8000; break;
        case 'net_status': assignVar(node.props.target, checkConnectionStatus()); break;
        case 'net_parse': {
          const src = vars[node.props.source];
          try { assignVar(node.props.target, typeof src === 'string' ? JSON.parse(src) : src); }
          catch { assignVar(node.props.target, src); }
          break;
        }
        case 'net_request': {
          const url = interpolateVars(String(node.props.url || ''), vars);
          const body = node.props.body ? interpolateVars(String(node.props.body), vars) : undefined;
          void mashNetworkRequest(url, perms, { method: node.props.method, body, timeoutMs: netTimeoutMs })
            .then((resp) => {
              if (disposed) return;
              if (!resp.ok && resp.error) {
                log('warn', `Network error: ${resp.error}`);
                runErrorHandler('network', resp.error);
              }
              assignVar(node.props.target, resp.data ?? resp.text);
              refreshBindings();
            })
            .catch((err: any) => {
              if (!disposed) {
                const msg = String(err?.message || 'Network denied');
                log('error', msg);
                runErrorHandler(msg.includes('PERMISSION') ? 'permission' : 'network', msg);
              }
            });
          break;
        }

        // --- Security & Permissions ---
        case 'perm_op': {
          const op = node.props.op;
          const val = interpolateVars(String(node.props.value || ''), vars);
          if (op === 'define') parseListString(val).forEach((p) => perms.define(p));
          else if (op === 'check') assignVar(node.props.target, perms.check(val));
          else if (op === 'revoke') perms.revoke(val);
          else if (op === 'request') {
            void perms.request(val).then((ok) => {
              if (!disposed) {
                if (node.props.target) assignVar(node.props.target, ok);
                if (!ok) runErrorHandler('permission', `Permission denied: ${val}`);
                refreshBindings();
              }
            });
          }
          break;
        }
        case 'validate_input': {
          const val = resolveVarPath(vars, node.props.value) || interpolateVars(String(node.props.value || ''), vars);
          assignVar(node.props.target, validateMashInput(val, node.props.rule));
          break;
        }
        case 'sanitize_text': {
          const val = resolveVarPath(vars, node.props.value) || interpolateVars(String(node.props.value || ''), vars);
          assignVar(node.props.target, sanitizePlainText(String(val)));
          break;
        }
        case 'check_identity':
          assignVar(node.props.target, `${appMeta.name}@${appMeta.version} (${appMeta.author})`);
          break;
        case 'access_sandbox':
          assignVar(node.props.target, sandboxFS.getSandboxRoot());
          break;

        // --- App Lifecycle ---
        case 'lifecycle_hook':
          lifecycleHandlers[node.props.event] = node.body || [];
          break;
        case 'state_op':
          if (node.props.op === 'save') store.saveState(vars);
          else Object.assign(vars, store.restoreState());
          refreshBindings();
          break;
        case 'restart_app':
          options?.onRestart?.();
          break;
      }
    }
    return null;
  };

  executeStatements(result.ast, root, { count: 0 }, 0);
  refreshBindings();

  const triggerLifecycle = (event: 'start' | 'close' | 'pause' | 'resume' | 'focus' | 'background') => {
    if (disposed && event !== 'close') return;
    const handler = lifecycleHandlers[event];
    if (handler) {
      executeStatements(handler, root, { count: 0 }, 0);
      refreshBindings();
    }
  };

  // Fire start lifecycle hook automatically
  triggerLifecycle('start');

  if (result.diagnostics.length > 0) {
    result.diagnostics.forEach((d) => {
      log(d.level === 'error' ? 'error' : d.level === 'warning' ? 'warn' : 'info', `Line ${d.line}: ${d.message}${d.hint ? ` (${d.hint})` : ''}`);
    });
  } else {
    log('success', `Running "${currentTitle}" (${result.commandCount} command(s))`);
  }

  return {
    result,
    session: {
      dispose: () => {
        if (!disposed) {
          triggerLifecycle('close');
        }
        disposed = true;
        stopAllTimers();
        media.dispose();
      },
      getVars: () => ({ ...vars }),
      getTitle: () => currentTitle,
      getSize: () => ({ width: currentWidth, height: currentHeight }),
      triggerLifecycle
    }
  };
}
