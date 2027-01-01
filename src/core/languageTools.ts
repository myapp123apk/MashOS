// Pure client-side language tooling: formatting, minification, validation,
// comment toggling, CSV parsing, stats, and a lightweight in-memory SQL engine.
import { getLanguageDef, normalizeLanguageId } from './languageRegistry.ts';

export interface CodeStats {
  lines: number;
  nonEmptyLines: number;
  words: number;
  chars: number;
  bytes: number;
}

export interface SyntaxIssue {
  severity: 'error' | 'warning';
  line: number;
  column: number;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  language: string;
  issues: SyntaxIssue[];
  summary: string;
  stats: CodeStats;
}

export interface FormatResult {
  formatted: string;
  changed: boolean;
  message: string;
}

export interface MinifyResult {
  minified: string;
  savedBytes: number;
  message: string;
}

export interface SqlStatementResult {
  statement: string;
  kind: 'DDL' | 'DML' | 'QUERY' | 'OTHER';
  message: string;
  columns?: string[];
  rows?: Array<Record<string, string | number | boolean | null>>;
  error?: string;
}

export interface SqlExecutionResult {
  results: SqlStatementResult[];
  tables: Record<string, { columns: string[]; rowCount: number }>;
  errorCount: number;
}

export function computeCodeStats(code: string): CodeStats {
  const text = code || '';
  const splitLines = text.length === 0 ? [''] : text.replace(/\r\n/g, '\n').split('\n');
  const nonEmptyLines = splitLines.filter((l) => l.trim().length > 0).length;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const bytes =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(text).length
      : text.length;
  return {
    lines: splitLines.length,
    nonEmptyLines,
    words,
    chars: text.length,
    bytes
  };
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export { formatByteSize };

// ── Line/Block Comment Toggle ────────────────────────────────────────────────

export function toggleCommentLines(
  code: string,
  selectionStart: number,
  selectionEnd: number,
  langId: string
): { code: string; start: number; end: number; supported: boolean } {
  const def = getLanguageDef(langId);
  const lineToken = def.comment.line;
  const blockPair = def.comment.block;

  if (!lineToken && !blockPair) {
    return { code, start: selectionStart, end: selectionEnd, supported: false };
  }

  const lineStart = code.lastIndexOf('\n', Math.max(0, selectionStart - 1)) + 1;
  let lineEnd = code.indexOf('\n', selectionEnd);
  if (lineEnd === -1) lineEnd = code.length;
  if (selectionEnd > selectionStart && code[selectionEnd - 1] === '\n') {
    lineEnd = selectionEnd - 1;
  }

  const segment = code.slice(lineStart, lineEnd);

  if (lineToken) {
    const lines = segment.split('\n');
    const nonEmpty = lines.filter((l) => l.trim().length > 0);
    const allCommented =
      nonEmpty.length > 0 &&
      nonEmpty.every((l) => l.trimStart().startsWith(lineToken));

    const escaped = lineToken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const uncommentRe = new RegExp(`^(\\s*)${escaped}\\s?`);

    const updated = lines.map((line) => {
      if (line.trim().length === 0 && !allCommented) return line;
      if (allCommented) {
        return line.replace(uncommentRe, '$1');
      }
      const match = line.match(/^(\s*)/);
      const indent = match ? match[1] : '';
      return `${indent}${lineToken} ${line.slice(indent.length)}`;
    });

    const nextSeg = updated.join('\n');
    const nextCode = code.slice(0, lineStart) + nextSeg + code.slice(lineEnd);
    return {
      code: nextCode,
      start: lineStart,
      end: lineStart + nextSeg.length,
      supported: true
    };
  }

  // Block comment fallback (HTML, CSS, XML, SVG, Markdown)
  const [openTok, closeTok] = blockPair!;
  const trimmed = segment.trim();
  if (trimmed.startsWith(openTok) && trimmed.endsWith(closeTok)) {
    const inner = trimmed.slice(openTok.length, trimmed.length - closeTok.length).trim();
    const leadMatch = segment.match(/^(\s*)/);
    const lead = leadMatch ? leadMatch[1] : '';
    const nextSeg = `${lead}${inner}`;
    const nextCode = code.slice(0, lineStart) + nextSeg + code.slice(lineEnd);
    return {
      code: nextCode,
      start: lineStart,
      end: lineStart + nextSeg.length,
      supported: true
    };
  }

  const nextSeg = `${openTok} ${segment} ${closeTok}`;
  const nextCode = code.slice(0, lineStart) + nextSeg + code.slice(lineEnd);
  return {
    code: nextCode,
    start: lineStart,
    end: lineStart + nextSeg.length,
    supported: true
  };
}

// ── Formatters ───────────────────────────────────────────────────────────────

const HTML_VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr'
]);

function formatMarkup(code: string, indentUnit: string): string {
  const normalized = code.replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';
  const tokens = normalized
    .replace(/>\s+</g, '>\n<')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  let depth = 0;
  const out: string[] = [];
  for (const token of tokens) {
    const isClosing = /^<\/[a-zA-Z0-9_:-]+>/.test(token);
    const isDeclOrComment = /^(<!|<\?)/.test(token);
    const isSelfClosing = /\/>$/.test(token);
    const openMatch = token.match(/^<([a-zA-Z0-9_:-]+)(\s|>|$)/);
    const tagName = openMatch ? openMatch[1].toLowerCase() : '';
    const hasInlineClose =
      tagName && new RegExp(`</${tagName}\\s*>$`, 'i').test(token);

    if (isClosing) depth = Math.max(0, depth - 1);
    out.push(indentUnit.repeat(depth) + token);

    if (
      !isClosing &&
      !isDeclOrComment &&
      !isSelfClosing &&
      !hasInlineClose &&
      tagName &&
      !HTML_VOID_TAGS.has(tagName)
    ) {
      depth++;
    }
  }
  return out.join('\n') + '\n';
}

function formatCss(code: string, indentUnit: string): string {
  const text = code.replace(/\r\n/g, '\n').trim();
  if (!text) return '';
  let out = '';
  let depth = 0;
  let inStr: string | null = null;
  let inComment = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inComment) {
      out += ch;
      if (ch === '*' && next === '/') {
        out += '/';
        i++;
        inComment = false;
        out += '\n' + indentUnit.repeat(depth);
      }
      continue;
    }
    if (inStr) {
      out += ch;
      if (ch === '\\' && next) {
        out += next;
        i++;
      } else if (ch === inStr) {
        inStr = null;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      inComment = true;
      out += '/*';
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      out += ch;
      continue;
    }
    if (ch === '{') {
      out = out.trimEnd() + ' {\n';
      depth++;
      out += indentUnit.repeat(depth);
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
      out = out.trimEnd() + '\n' + indentUnit.repeat(depth) + '}\n';
      if (depth === 0) out += '\n';
      else out += indentUnit.repeat(depth);
    } else if (ch === ';') {
      out = out.trimEnd() + ';\n' + indentUnit.repeat(depth);
    } else if (ch === '\n' || ch === '\r') {
      continue;
    } else {
      if (ch === ' ' && (out.endsWith(' ') || out.endsWith('\n'))) continue;
      out += ch;
    }
  }
  return out.replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

const SQL_KEYWORDS = new Set([
  'select', 'from', 'where', 'and', 'or', 'not', 'in', 'is', 'null',
  'insert', 'into', 'values', 'update', 'set', 'delete', 'create', 'table',
  'drop', 'alter', 'join', 'inner', 'left', 'right', 'outer', 'on', 'as',
  'order', 'by', 'asc', 'desc', 'group', 'having', 'limit', 'offset',
  'distinct', 'union', 'all', 'case', 'when', 'then', 'else', 'end',
  'primary', 'key', 'foreign', 'references', 'default', 'unique', 'check',
  'int', 'integer', 'text', 'varchar', 'float', 'double', 'boolean', 'date',
  'decimal', 'count', 'sum', 'avg', 'min', 'max'
]);

const SQL_BREAK_CLAUSES = [
  'LEFT OUTER JOIN',
  'RIGHT OUTER JOIN',
  'INNER JOIN',
  'LEFT JOIN',
  'RIGHT JOIN',
  'ORDER BY',
  'GROUP BY',
  'UNION ALL',
  'SELECT',
  'FROM',
  'WHERE',
  'VALUES',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'UNION',
  'SET'
];

function formatSql(code: string): string {
  const stmts = splitSqlStatements(code);
  if (stmts.length === 0) return '';
  const formatted = stmts.map((raw) => {
    let s = raw.replace(/\s+/g, ' ').trim();
    // Uppercase SQL keywords only outside single-quoted strings
    let out = '';
    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (ch === "'") {
        let j = i + 1;
        while (j < s.length) {
          if (s[j] === "'" && s[j + 1] === "'") {
            j += 2;
            continue;
          }
          if (s[j] === "'") {
            j++;
            break;
          }
          j++;
        }
        out += s.slice(i, j);
        i = j;
        continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        let j = i + 1;
        while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
        const word = s.slice(i, j);
        out += SQL_KEYWORDS.has(word.toLowerCase()) ? word.toUpperCase() : word;
        i = j;
        continue;
      }
      out += ch;
      i++;
    }
    for (const clause of SQL_BREAK_CLAUSES) {
      const re = new RegExp(`\\s+(${clause.replace(/\s+/g, '\\s+')})\\b`, 'g');
      out = out.replace(re, '\n$1');
    }
    return out.trim() + ';';
  });
  return formatted.join('\n\n') + '\n';
}

function formatBraceLanguage(code: string, indentUnit: string, lineComment?: string): string {
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  let depth = 0;
  let inBlockComment = false;
  const result: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      result.push('');
      continue;
    }

    let leadingCloses = 0;
    if (!inBlockComment) {
      for (const ch of trimmed) {
        if (ch === '}' || ch === ']' || ch === ')') leadingCloses++;
        else break;
      }
    }

    const lineDepth = Math.max(0, depth - leadingCloses);
    result.push(indentUnit.repeat(lineDepth) + trimmed);

    // Count net braces on this line while ignoring strings & comments
    let inStr: string | null = null;
    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i];
      const next = trimmed[i + 1];
      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          i++;
        }
        continue;
      }
      if (inStr) {
        if (ch === '\\' && next) {
          i++;
        } else if (ch === inStr) {
          inStr = null;
        }
        continue;
      }
      if (lineComment && trimmed.startsWith(lineComment, i)) {
        break;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        inStr = ch;
        continue;
      }
      if (ch === '{' || ch === '[' || ch === '(') depth++;
      else if (ch === '}' || ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
    }
  }

  return result.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

const BRACE_FORMAT_LANGS = new Set([
  'javascript', 'typescript', 'jsx', 'tsx',
  'c', 'cpp', 'rust', 'go', 'zig',
  'java', 'kotlin', 'scala', 'csharp',
  'swift', 'dart', 'php', 'graphql', 'powershell'
]);

export function formatCode(code: string, langId: string, indentSize?: number): FormatResult {
  const id = normalizeLanguageId(langId);
  const def = getLanguageDef(id);
  const size = indentSize || def.indentWidth;
  const indentUnit = ' '.repeat(size);

  if (!code.trim()) {
    return { formatted: code, changed: false, message: 'Nothing to format.' };
  }

  try {
    let formatted = code;
    if (id === 'json') {
      const parsed = JSON.parse(code);
      formatted = JSON.stringify(parsed, null, size) + '\n';
    } else if (id === 'html' || id === 'xml' || id === 'svg') {
      formatted = formatMarkup(code, indentUnit);
    } else if (id === 'css' || id === 'scss') {
      formatted = formatCss(code, indentUnit);
    } else if (id === 'sql') {
      formatted = formatSql(code);
    } else if (BRACE_FORMAT_LANGS.has(id)) {
      formatted = formatBraceLanguage(code, indentUnit, def.comment.line);
    } else if (id === 'python' || id === 'yaml') {
      formatted =
        code
          .replace(/\r\n/g, '\n')
          .split('\n')
          .map((line) => line.replace(/\t/g, indentUnit).replace(/\s+$/, ''))
          .join('\n')
          .replace(/\n{3,}/g, '\n\n')
          .trimEnd() + '\n';
    } else {
      formatted =
        code
          .replace(/\r\n/g, '\n')
          .split('\n')
          .map((line) => line.replace(/\s+$/, ''))
          .join('\n')
          .trimEnd() + '\n';
    }

    const changed = formatted !== code;
    return {
      formatted,
      changed,
      message: changed
        ? `Formatted ${def.shortName} (${size}-space indent).`
        : `${def.shortName} is already cleanly formatted.`
    };
  } catch (err: any) {
    return {
      formatted: code,
      changed: false,
      message: `Format failed: ${err?.message || 'Invalid syntax'}`
    };
  }
}

// ── Minifiers ────────────────────────────────────────────────────────────────

export function minifyCode(code: string, langId: string): MinifyResult {
  const id = normalizeLanguageId(langId);
  const origBytes = computeCodeStats(code).bytes;

  try {
    let minified = code;
    if (id === 'json') {
      minified = JSON.stringify(JSON.parse(code));
    } else if (id === 'css' || id === 'scss') {
      minified = code
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\s+/g, ' ')
        .replace(/\s*([{}:;,>~+])\s*/g, '$1')
        .replace(/;}/g, '}')
        .trim();
    } else if (id === 'html' || id === 'xml' || id === 'svg') {
      minified = code
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/>\s+</g, '><')
        .replace(/\s{2,}/g, ' ')
        .trim();
    } else if (id === 'sql') {
      minified = splitSqlStatements(code)
        .map((s) => s.replace(/\s+/g, ' ').trim() + ';')
        .join(' ');
    } else {
      return {
        minified: code,
        savedBytes: 0,
        message: `Minify is not enabled for ${getLanguageDef(id).shortName}.`
      };
    }
    const nextBytes = computeCodeStats(minified).bytes;
    const saved = Math.max(0, origBytes - nextBytes);
    return {
      minified,
      savedBytes: saved,
      message: `Minified ${getLanguageDef(id).shortName} (saved ${formatByteSize(saved)}).`
    };
  } catch (err: any) {
    return {
      minified: code,
      savedBytes: 0,
      message: `Minify failed: ${err?.message || 'Invalid syntax'}`
    };
  }
}

// ── CSV Parser (RFC-4180 aware) ──────────────────────────────────────────────

export function parseCsvRows(code: string, delimiter = ','): { headers: string[]; rows: string[][] } {
  const src = (code || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!src.trim()) return { headers: [], rows: [] };

  const allRows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((c) => c.length > 0)) allRows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.length > 0)) allRows.push(row);

  if (allRows.length === 0) return { headers: [], rows: [] };
  return {
    headers: allRows[0],
    rows: allRows.slice(1)
  };
}

// ── Universal Syntax Validator ───────────────────────────────────────────────

function offsetToLineCol(code: string, offset: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(offset, code.length));
  const before = code.slice(0, clamped);
  const lines = before.split('\n');
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

function scanBalancedTokens(
  code: string,
  opts: {
    lineComment?: string;
    blockComment?: [string, string];
    tripleQuotes?: boolean;
    backticks?: boolean;
  }
): SyntaxIssue[] {
  const issues: SyntaxIssue[] = [];
  const stack: Array<{ ch: string; line: number; col: number }> = [];
  const matchOpen: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

  let line = 1;
  let col = 1;
  let i = 0;

  while (i < code.length) {
    const ch = code[i];
    const next = code[i + 1];

    if (ch === '\n') {
      line++;
      col = 1;
      i++;
      continue;
    }

    // Block comment
    if (opts.blockComment && code.startsWith(opts.blockComment[0], i)) {
      const close = opts.blockComment[1];
      const startLine = line;
      const startCol = col;
      i += opts.blockComment[0].length;
      col += opts.blockComment[0].length;
      let closed = false;
      while (i < code.length) {
        if (code.startsWith(close, i)) {
          i += close.length;
          col += close.length;
          closed = true;
          break;
        }
        if (code[i] === '\n') {
          line++;
          col = 1;
        } else {
          col++;
        }
        i++;
      }
      if (!closed) {
        issues.push({
          severity: 'error',
          line: startLine,
          column: startCol,
          message: `Unclosed block comment (${opts.blockComment[0]} ... ${close}).`
        });
      }
      continue;
    }

    // Line comment
    if (opts.lineComment && code.startsWith(opts.lineComment, i)) {
      while (i < code.length && code[i] !== '\n') {
        i++;
        col++;
      }
      continue;
    }

    // Python triple-quoted strings
    if (opts.tripleQuotes && (code.startsWith('"""', i) || code.startsWith("'''", i))) {
      const delim = code.slice(i, i + 3);
      const startLine = line;
      const startCol = col;
      i += 3;
      col += 3;
      let closed = false;
      while (i < code.length) {
        if (code[i] === '\\' && i + 1 < code.length) {
          i += 2;
          col += 2;
          continue;
        }
        if (code.startsWith(delim, i)) {
          i += 3;
          col += 3;
          closed = true;
          break;
        }
        if (code[i] === '\n') {
          line++;
          col = 1;
        } else {
          col++;
        }
        i++;
      }
      if (!closed) {
        issues.push({
          severity: 'error',
          line: startLine,
          column: startCol,
          message: `Unclosed triple-quoted string (${delim}).`
        });
      }
      continue;
    }

    // Strings
    if (ch === '"' || ch === "'" || (opts.backticks && ch === '`')) {
      const delim = ch;
      const startLine = line;
      const startCol = col;
      const allowMultiline = delim === '`';
      i++;
      col++;
      let closed = false;
      while (i < code.length) {
        const sc = code[i];
        if (sc === '\\' && i + 1 < code.length) {
          if (code[i + 1] === '\n') {
            line++;
            col = 1;
          } else {
            col += 2;
          }
          i += 2;
          continue;
        }
        if (sc === delim) {
          closed = true;
          i++;
          col++;
          break;
        }
        if (sc === '\n' && !allowMultiline) {
          break;
        }
        if (sc === '\n') {
          line++;
          col = 1;
        } else {
          col++;
        }
        i++;
      }
      if (!closed) {
        issues.push({
          severity: 'error',
          line: startLine,
          column: startCol,
          message: `Unclosed string literal (${delim}).`
        });
      }
      continue;
    }

    if (ch === '(' || ch === '[' || ch === '{') {
      stack.push({ ch, line, col });
    } else if (ch === ')' || ch === ']' || ch === '}') {
      const top = stack[stack.length - 1];
      if (!top) {
        issues.push({
          severity: 'error',
          line,
          column: col,
          message: `Unexpected closing '${ch}' with no matching opener.`
        });
      } else if (top.ch !== matchOpen[ch]) {
        issues.push({
          severity: 'error',
          line,
          column: col,
          message: `Mismatched '${ch}' (expected closing pair for '${top.ch}' opened at line ${top.line}).`
        });
        stack.pop();
      } else {
        stack.pop();
      }
    }

    void next;
    i++;
    col++;
  }

  for (const unclosed of stack) {
    issues.push({
      severity: 'error',
      line: unclosed.line,
      column: unclosed.col,
      message: `Unclosed '${unclosed.ch}'.`
    });
  }
  return issues;
}

const DOCKERFILE_INSTRUCTIONS = new Set([
  'FROM', 'RUN', 'CMD', 'LABEL', 'MAINTAINER', 'EXPOSE', 'ENV',
  'ADD', 'COPY', 'ENTRYPOINT', 'VOLUME', 'USER', 'WORKDIR', 'ARG',
  'ONBUILD', 'STOPSIGNAL', 'HEALTHCHECK', 'SHELL'
]);

export function validateCodeSyntax(code: string, langId: string): ValidationResult {
  const id = normalizeLanguageId(langId);
  const def = getLanguageDef(id);
  const stats = computeCodeStats(code);
  const issues: SyntaxIssue[] = [];

  if (!code.trim()) {
    return {
      valid: true,
      language: id,
      issues: [],
      summary: `${def.shortName}: empty file.`,
      stats
    };
  }

  if (id === 'json') {
    try {
      JSON.parse(code);
    } catch (err: any) {
      const msg = String(err?.message || 'Invalid JSON');
      const posMatch = msg.match(/position\s+(\d+)/i);
      const lc = posMatch ? offsetToLineCol(code, Number(posMatch[1])) : { line: 1, column: 1 };
      issues.push({ severity: 'error', line: lc.line, column: lc.column, message: msg });
    }
  } else if (id === 'xml' || id === 'svg') {
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(code, 'application/xml');
      const errNode = doc.querySelector('parsererror');
      if (errNode) {
        issues.push({
          severity: 'error',
          line: 1,
          column: 1,
          message: errNode.textContent?.trim().split('\n')[0] || 'Malformed XML/SVG document.'
        });
      }
    } else {
      issues.push(...scanBalancedTokens(code, { blockComment: ['<!--', '-->'] }));
    }
  } else if (id === 'html') {
    const voidStack: string[] = [];
    const tagRe = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^>]*)?\/?>/g;
    let m: RegExpExecArray | null;
    while ((m = tagRe.exec(code)) !== null) {
      const full = m[0];
      if (full.startsWith('<!--') || full.startsWith('<!') || full.endsWith('/>')) continue;
      const tag = m[1].toLowerCase();
      if (HTML_VOID_TAGS.has(tag)) continue;
      if (full.startsWith('</')) {
        const idx = voidStack.lastIndexOf(tag);
        if (idx === -1) {
          const lc = offsetToLineCol(code, m.index);
          issues.push({ severity: 'warning', line: lc.line, column: lc.column, message: `Unexpected closing tag </${tag}>.` });
        } else {
          voidStack.splice(idx, 1);
        }
      } else {
        voidStack.push(tag);
      }
    }
    for (const open of voidStack) {
      issues.push({ severity: 'warning', line: stats.lines, column: 1, message: `Tag <${open}> may be missing a closing </${open}>.` });
    }
  } else if (id === 'csv') {
    const lines = code.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim().length > 0);
    const { headers, rows } = parseCsvRows(code);
    rows.forEach((r, idx) => {
      if (r.length !== headers.length) {
        issues.push({
          severity: 'warning',
          line: Math.min(idx + 2, lines.length),
          column: 1,
          message: `Row ${idx + 2} has ${r.length} columns; header has ${headers.length}.`
        });
      }
    });
  } else if (id === 'yaml') {
    const lines = code.replace(/\r\n/g, '\n').split('\n');
    lines.forEach((line, idx) => {
      if (/^\t+/.test(line)) {
        issues.push({ severity: 'error', line: idx + 1, column: 1, message: 'YAML forbids tabs for indentation; use spaces.' });
      }
      const tr = line.trim();
      if (!tr || tr.startsWith('#') || tr === '---' || tr === '...') return;
      if (!tr.startsWith('-') && !tr.includes(':') && !tr.endsWith('|') && !tr.endsWith('>')) {
        issues.push({ severity: 'warning', line: idx + 1, column: 1, message: `Expected 'key: value' mapping or list item.` });
      }
    });
  } else if (id === 'toml' || id === 'ini') {
    const lines = code.replace(/\r\n/g, '\n').split('\n');
    lines.forEach((line, idx) => {
      const tr = line.trim();
      if (!tr || tr.startsWith('#') || tr.startsWith(';')) return;
      if (tr.startsWith('[')) {
        if (!tr.endsWith(']')) {
          issues.push({ severity: 'error', line: idx + 1, column: 1, message: 'Unclosed section header bracket.' });
        }
        return;
      }
      if (!tr.includes('=')) {
        issues.push({ severity: 'error', line: idx + 1, column: 1, message: `Expected 'key = value' assignment.` });
      }
    });
  } else if (id === 'dockerfile') {
    const lines = code.replace(/\r\n/g, '\n').split('\n');
    let hasFrom = false;
    lines.forEach((line, idx) => {
      const tr = line.trim();
      if (!tr || tr.startsWith('#') || line.startsWith(' ') || line.startsWith('\t')) return;
      const word = tr.split(/\s+/)[0].toUpperCase();
      if (word === 'FROM') hasFrom = true;
      if (!DOCKERFILE_INSTRUCTIONS.has(word)) {
        issues.push({ severity: 'warning', line: idx + 1, column: 1, message: `Unknown Dockerfile instruction '${word}'.` });
      }
    });
    if (!hasFrom) {
      issues.push({ severity: 'error', line: 1, column: 1, message: 'Dockerfile must include a FROM instruction.' });
    }
  } else if (id === 'sql') {
    issues.push(
      ...scanBalancedTokens(code, {
        lineComment: '--',
        blockComment: ['/*', '*/']
      })
    );
  } else if (id === 'markdown' || id === 'text') {
    // Document checks: unclosed fenced code blocks in markdown
    if (id === 'markdown') {
      const fences = (code.match(/^```/gm) || []).length;
      if (fences % 2 !== 0) {
        issues.push({ severity: 'warning', line: stats.lines, column: 1, message: 'Unclosed Markdown code fence (```).' });
      }
    }
  } else {
    issues.push(
      ...scanBalancedTokens(code, {
        lineComment: def.comment.line,
        blockComment: def.comment.block,
        tripleQuotes: id === 'python',
        backticks: ['javascript', 'typescript', 'jsx', 'tsx', 'go', 'shell', 'rust'].includes(id)
      })
    );

    if (id === 'python') {
      code.replace(/\r\n/g, '\n').split('\n').forEach((line, idx) => {
        const tr = line.trim();
        if (/^(def|class|if|elif|else|for|while|try|except|finally|with|async def)\b/.test(tr)) {
          const withoutComment = tr.replace(/#.*$/, '').trimEnd();
          if (!withoutComment.endsWith(':') && !withoutComment.endsWith('\\') && !withoutComment.endsWith('(') && !withoutComment.endsWith(',')) {
            issues.push({ severity: 'warning', line: idx + 1, column: Math.max(1, line.length), message: `Block statement may be missing a trailing ':'.` });
          }
        }
      });
    }

    if (id === 'shell') {
      const words = code.replace(/#.*$/gm, '');
      const ifCount = (words.match(/\bif\b/g) || []).length;
      const fiCount = (words.match(/\bfi\b/g) || []).length;
      if (ifCount !== fiCount) {
        issues.push({ severity: 'error', line: 1, column: 1, message: `Unbalanced shell blocks: ${ifCount} 'if' vs ${fiCount} 'fi'.` });
      }
      const doCount = (words.match(/\bdo\b/g) || []).length;
      const doneCount = (words.match(/\bdone\b/g) || []).length;
      if (doCount !== doneCount) {
        issues.push({ severity: 'error', line: 1, column: 1, message: `Unbalanced shell loops: ${doCount} 'do' vs ${doneCount} 'done'.` });
      }
    }
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warnCount = issues.filter((i) => i.severity === 'warning').length;
  const valid = errorCount === 0;
  const summary = valid
    ? warnCount === 0
      ? `${def.shortName} syntax check passed (${stats.lines} lines, ${formatByteSize(stats.bytes)}).`
      : `${def.shortName}: 0 errors, ${warnCount} warning${warnCount === 1 ? '' : 's'}.`
    : `${def.shortName}: ${errorCount} error${errorCount === 1 ? '' : 's'}${warnCount ? `, ${warnCount} warning(s)` : ''}.`;

  return { valid, language: id, issues, summary, stats };
}

// ── Lightweight In-Memory SQL Engine (real execution, zero fake rows) ────────

function splitSqlStatements(sql: string): string[] {
  const stmts: string[] = [];
  let cur = '';
  let inStr = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (!inStr && ch === '-' && next === '-') {
      inLineComment = true;
      i++;
      continue;
    }
    if (!inStr && ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === "'") {
      cur += ch;
      if (inStr && next === "'") {
        cur += next;
        i++;
      } else {
        inStr = !inStr;
      }
      continue;
    }
    if (!inStr && ch === ';') {
      if (cur.trim()) stmts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) stmts.push(cur.trim());
  return stmts;
}

function parseSqlLiteral(raw: string): string | number | boolean | null {
  const t = raw.trim();
  if (/^null$/i.test(t)) return null;
  if (/^true$/i.test(t)) return true;
  if (/^false$/i.test(t)) return false;
  if (t.startsWith("'") && t.endsWith("'") && t.length >= 2) {
    return t.slice(1, -1).replace(/''/g, "'");
  }
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  return t;
}

function splitSqlList(input: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let inStr = false;
  let depth = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "'") {
      cur += ch;
      if (inStr && input[i + 1] === "'") {
        cur += "'";
        i++;
      } else {
        inStr = !inStr;
      }
      continue;
    }
    if (!inStr) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        parts.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function evalWhereClause(row: Record<string, any>, whereExpr?: string): boolean {
  if (!whereExpr || !whereExpr.trim()) return true;
  // Support AND/OR conjunctions of simple comparisons
  const orGroups = whereExpr.split(/\s+OR\s+/i);
  return orGroups.some((group) => {
    const andParts = group.split(/\s+AND\s+/i);
    return andParts.every((cond) => {
      const m = cond.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(=|!=|<>|>=|<=|>|<|LIKE)\s*(.+)$/i);
      if (!m) return false;
      const [, col, op, rhsRaw] = m;
      const left = row[col] ?? row[Object.keys(row).find((k) => k.toLowerCase() === col.toLowerCase()) || ''];
      const right = parseSqlLiteral(rhsRaw);
      switch (op.toUpperCase()) {
        case '=': return left == right;
        case '!=':
        case '<>': return left != right;
        case '>': return Number(left) > Number(right);
        case '<': return Number(left) < Number(right);
        case '>=': return Number(left) >= Number(right);
        case '<=': return Number(left) <= Number(right);
        case 'LIKE': {
          const pattern = String(right ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
          return new RegExp(`^${pattern}$`, 'i').test(String(left ?? ''));
        }
        default: return false;
      }
    });
  });
}

export function executeLocalSql(code: string): SqlExecutionResult {
  const tables = new Map<string, { columns: string[]; rows: Array<Record<string, string | number | boolean | null>> }>();
  const results: SqlStatementResult[] = [];
  let errorCount = 0;

  const stmts = splitSqlStatements(code);
  for (const stmt of stmts) {
    try {
      const createMatch = stmt.match(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(([\s\S]+)\)$/i);
      if (createMatch) {
        const name = createMatch[1].toLowerCase();
        const columns = splitSqlList(createMatch[2]).map((def) => def.trim().split(/\s+/)[0]);
        tables.set(name, { columns, rows: [] });
        results.push({ statement: stmt, kind: 'DDL', message: `Created table '${createMatch[1]}' (${columns.join(', ')}).` });
        continue;
      }

      const dropMatch = stmt.match(/^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_]*)$/i);
      if (dropMatch) {
        const name = dropMatch[1].toLowerCase();
        const existed = tables.delete(name);
        results.push({ statement: stmt, kind: 'DDL', message: existed ? `Dropped table '${dropMatch[1]}'.` : `Table '${dropMatch[1]}' did not exist.` });
        continue;
      }

      const insertMatch = stmt.match(/^INSERT\s+INTO\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(([^)]+)\))?\s*VALUES\s*\(([\s\S]+)\)$/i);
      if (insertMatch) {
        const name = insertMatch[1].toLowerCase();
        const tbl = tables.get(name);
        if (!tbl) throw new Error(`Table '${insertMatch[1]}' does not exist.`);
        const cols = insertMatch[2] ? splitSqlList(insertMatch[2]) : tbl.columns;
        const vals = splitSqlList(insertMatch[3]).map(parseSqlLiteral);
        if (vals.length !== cols.length) {
          throw new Error(`Column count (${cols.length}) does not match value count (${vals.length}).`);
        }
        const row: Record<string, string | number | boolean | null> = {};
        tbl.columns.forEach((c) => { row[c] = null; });
        cols.forEach((c, idx) => { row[c] = vals[idx]; });
        tbl.rows.push(row);
        results.push({ statement: stmt, kind: 'DML', message: `Inserted 1 row into '${insertMatch[1]}'.` });
        continue;
      }

      const updateMatch = stmt.match(/^UPDATE\s+([A-Za-z_][A-Za-z0-9_]*)\s+SET\s+([\s\S]+?)(?:\s+WHERE\s+([\s\S]+))?$/i);
      if (updateMatch) {
        const name = updateMatch[1].toLowerCase();
        const tbl = tables.get(name);
        if (!tbl) throw new Error(`Table '${updateMatch[1]}' does not exist.`);
        const assignments = splitSqlList(updateMatch[2]).map((a) => {
          const idx = a.indexOf('=');
          if (idx === -1) throw new Error(`Invalid SET assignment: ${a}`);
          return { col: a.slice(0, idx).trim(), val: parseSqlLiteral(a.slice(idx + 1)) };
        });
        let affected = 0;
        for (const r of tbl.rows) {
          if (evalWhereClause(r, updateMatch[3])) {
            assignments.forEach((a) => { r[a.col] = a.val; });
            affected++;
          }
        }
        results.push({ statement: stmt, kind: 'DML', message: `Updated ${affected} row${affected === 1 ? '' : 's'} in '${updateMatch[1]}'.` });
        continue;
      }

      const deleteMatch = stmt.match(/^DELETE\s+FROM\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+WHERE\s+([\s\S]+))?$/i);
      if (deleteMatch) {
        const name = deleteMatch[1].toLowerCase();
        const tbl = tables.get(name);
        if (!tbl) throw new Error(`Table '${deleteMatch[1]}' does not exist.`);
        const before = tbl.rows.length;
        tbl.rows = tbl.rows.filter((r) => !evalWhereClause(r, deleteMatch[2]));
        const affected = before - tbl.rows.length;
        results.push({ statement: stmt, kind: 'DML', message: `Deleted ${affected} row${affected === 1 ? '' : 's'} from '${deleteMatch[1]}'.` });
        continue;
      }

      const selectMatch = stmt.match(/^SELECT\s+([\s\S]+?)\s+FROM\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+WHERE\s+([\s\S]+?))?(?:\s+ORDER\s+BY\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+(ASC|DESC))?)?(?:\s+LIMIT\s+(\d+))?$/i);
      if (selectMatch) {
        const [, selectList, tblName, whereClause, orderCol, orderDir, limitRaw] = selectMatch;
        const tbl = tables.get(tblName.toLowerCase());
        if (!tbl) throw new Error(`Table '${tblName}' does not exist.`);
        let matched = tbl.rows.filter((r) => evalWhereClause(r, whereClause));

        if (orderCol) {
          const dir = (orderDir || 'ASC').toUpperCase() === 'DESC' ? -1 : 1;
          matched = [...matched].sort((a, b) => {
            const av = a[orderCol];
            const bv = b[orderCol];
            if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
            return String(av ?? '').localeCompare(String(bv ?? '')) * dir;
          });
        }

        if (limitRaw !== undefined) {
          matched = matched.slice(0, Number(limitRaw));
        }

        if (/^COUNT\(\s*\*\s*\)$/i.test(selectList.trim())) {
          results.push({
            statement: stmt,
            kind: 'QUERY',
            message: `1 row returned.`,
            columns: ['count'],
            rows: [{ count: matched.length }]
          });
          continue;
        }

        const requestedCols =
          selectList.trim() === '*'
            ? tbl.columns
            : splitSqlList(selectList).map((c) => c.trim());

        const projected = matched.map((r) => {
          const out: Record<string, string | number | boolean | null> = {};
          requestedCols.forEach((c) => {
            out[c] = r[c] ?? null;
          });
          return out;
        });

        results.push({
          statement: stmt,
          kind: 'QUERY',
          message: `${projected.length} row${projected.length === 1 ? '' : 's'} returned.`,
          columns: requestedCols,
          rows: projected
        });
        continue;
      }

      results.push({
        statement: stmt,
        kind: 'OTHER',
        message: 'Parsed statement (complex SQL syntax like JOIN/ALTER is validated only in local engine).'
      });
    } catch (err: any) {
      errorCount++;
      results.push({
        statement: stmt,
        kind: 'OTHER',
        message: err?.message || 'SQL execution error',
        error: err?.message || 'SQL execution error'
      });
    }
  }

  const tableSummary: Record<string, { columns: string[]; rowCount: number }> = {};
  for (const [k, v] of tables.entries()) {
    tableSummary[k] = { columns: v.columns, rowCount: v.rows.length };
  }
  return { results, tables: tableSummary, errorCount };
}
