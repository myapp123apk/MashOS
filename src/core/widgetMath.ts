// Safe recursive-descent math expression evaluator & unit conversion helpers (no eval)

export function evaluateMathExpression(
  rawExpr: string,
  options: { angleMode?: 'DEG' | 'RAD'; ans?: number } = {}
): { ok: true; value: number; formatted: string } | { ok: false; error: string } {
  const angleMode = options.angleMode || 'DEG';
  const ansVal = typeof options.ans === 'number' && Number.isFinite(options.ans) ? options.ans : 0;

  const cleaned = String(rawExpr || '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .replace(/√/g, 'sqrt')
    .trim();

  if (!cleaned) return { ok: false, error: 'Empty expression' };

  type Token =
    | { kind: 'num'; val: number }
    | { kind: 'id'; val: string }
    | { kind: 'op'; val: string }
    | { kind: 'paren'; val: '(' | ')' };

  const tokens: Token[] = [];
  let i = 0;

  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let start = i;
      let dotSeen = ch === '.';
      i++;
      while (i < cleaned.length && (/[0-9]/.test(cleaned[i]) || (!dotSeen && cleaned[i] === '.'))) {
        if (cleaned[i] === '.') dotSeen = true;
        i++;
      }
      if (cleaned[i] === 'e' || cleaned[i] === 'E') {
        const expNext = cleaned[i + 1];
        if (/[0-9]/.test(expNext || '') || ((expNext === '+' || expNext === '-') && /[0-9]/.test(cleaned[i + 2] || ''))) {
          i++;
          if (cleaned[i] === '+' || cleaned[i] === '-') i++;
          while (i < cleaned.length && /[0-9]/.test(cleaned[i])) i++;
        }
      }
      const num = Number(cleaned.slice(start, i));
      if (!Number.isFinite(num)) return { ok: false, error: 'Invalid number' };
      tokens.push({ kind: 'num', val: num });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      const start = i;
      while (i < cleaned.length && /[a-zA-Z0-9]/.test(cleaned[i])) i++;
      tokens.push({ kind: 'id', val: cleaned.slice(start, i).toLowerCase() });
      continue;
    }
    if ('+-*/^%!'.includes(ch)) {
      tokens.push({ kind: 'op', val: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ kind: 'paren', val: ch });
      i++;
      continue;
    }
    return { ok: false, error: `Unsupported symbol: ${ch}` };
  }

  let pos = 0;
  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token | undefined => tokens[pos++];

  const toRad = (v: number) => (angleMode === 'DEG' ? (v * Math.PI) / 180 : v);
  const fromRad = (v: number) => (angleMode === 'DEG' ? (v * 180) / Math.PI : v);

  const factorial = (n: number): number => {
    if (!Number.isInteger(n) || n < 0 || n > 170) return NaN;
    let res = 1;
    for (let k = 2; k <= n; k++) res *= k;
    return res;
  };

  function parseExpression(): number {
    return parseAddSub();
  }

  function parseAddSub(): number {
    let left = parseMulDiv();
    while (peek()?.kind === 'op' && (peek()!.val === '+' || peek()!.val === '-')) {
      const op = consume()!.val;
      const right = parseMulDiv();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseMulDiv(): number {
    let left = parsePower();
    while (
      peek()?.kind === 'op' &&
      (peek()!.val === '*' || peek()!.val === '/' || peek()!.val === '%')
    ) {
      const op = consume()!.val;
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('Division by zero');
        left /= right;
      } else {
        if (right === 0) throw new Error('Modulo by zero');
        left %= right;
      }
    }
    return left;
  }

  function parsePower(): number {
    const base = parseUnary();
    if (peek()?.kind === 'op' && peek()!.val === '^') {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek()?.kind === 'op' && (peek()!.val === '+' || peek()!.val === '-')) {
      const op = consume()!.val;
      const val = parseUnary();
      return op === '-' ? -val : val;
    }
    return parsePostfix();
  }

  function parsePostfix(): number {
    let val = parsePrimary();
    while (peek()?.kind === 'op' && peek()!.val === '!') {
      consume();
      val = factorial(val);
      if (!Number.isFinite(val)) throw new Error('Invalid factorial');
    }
    return val;
  }

  function parsePrimary(): number {
    const t = peek();
    if (!t) throw new Error('Unexpected end');

    if (t.kind === 'num') {
      consume();
      return t.val;
    }

    if (t.kind === 'paren' && t.val === '(') {
      consume();
      const inside = parseExpression();
      const close = peek();
      if (!close || close.kind !== 'paren' || close.val !== ')') {
        throw new Error('Missing closing parenthesis');
      }
      consume();
      return inside;
    }

    if (t.kind === 'id') {
      consume();
      const name = t.val;
      if (name === 'pi') return Math.PI;
      if (name === 'e') return Math.E;
      if (name === 'ans') return ansVal;

      let arg: number;
      if (peek()?.kind === 'paren' && peek()!.val === '(') {
        consume();
        arg = parseExpression();
        const close = peek();
        if (!close || close.kind !== 'paren' || close.val !== ')') {
          throw new Error('Missing closing parenthesis');
        }
        consume();
      } else {
        arg = parseUnary();
      }

      switch (name) {
        case 'sin': return Math.sin(toRad(arg));
        case 'cos': return Math.cos(toRad(arg));
        case 'tan': return Math.tan(toRad(arg));
        case 'asin': return fromRad(Math.asin(arg));
        case 'acos': return fromRad(Math.acos(arg));
        case 'atan': return fromRad(Math.atan(arg));
        case 'sqrt':
          if (arg < 0) throw new Error('Negative root');
          return Math.sqrt(arg);
        case 'cbrt': return Math.cbrt(arg);
        case 'ln':
          if (arg <= 0) throw new Error('Log domain error');
          return Math.log(arg);
        case 'log':
          if (arg <= 0) throw new Error('Log domain error');
          return Math.log10(arg);
        case 'abs': return Math.abs(arg);
        case 'exp': return Math.exp(arg);
        case 'floor': return Math.floor(arg);
        case 'ceil': return Math.ceil(arg);
        case 'round': return Math.round(arg);
        default:
          throw new Error(`Unknown function: ${name}`);
      }
    }

    throw new Error('Syntax error');
  }

  try {
    const val = parseExpression();
    if (pos < tokens.length) return { ok: false, error: 'Syntax error' };
    if (!Number.isFinite(val)) return { ok: false, error: 'Math error' };
    const cleanVal = Math.abs(val) < 1e-12 ? 0 : Number(val.toPrecision(12));
    return {
      ok: true,
      value: cleanVal,
      formatted: String(cleanVal)
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Error' };
  }
}

export type UnitDomain = 'length' | 'weight' | 'temperature' | 'speed' | 'volume';

export interface UnitSpec {
  id: string;
  label: string;
  factor?: number; // multiplier to base SI unit
}

export const UNIT_DOMAINS: Record<UnitDomain, { label: string; units: UnitSpec[] }> = {
  length: {
    label: 'Length',
    units: [
      { id: 'm', label: 'Meters (m)', factor: 1 },
      { id: 'km', label: 'Kilometers (km)', factor: 1000 },
      { id: 'cm', label: 'Centimeters (cm)', factor: 0.01 },
      { id: 'mm', label: 'Millimeters (mm)', factor: 0.001 },
      { id: 'mi', label: 'Miles (mi)', factor: 1609.344 },
      { id: 'yd', label: 'Yards (yd)', factor: 0.9144 },
      { id: 'ft', label: 'Feet (ft)', factor: 0.3048 },
      { id: 'in', label: 'Inches (in)', factor: 0.0254 }
    ]
  },
  weight: {
    label: 'Weight',
    units: [
      { id: 'kg', label: 'Kilograms (kg)', factor: 1 },
      { id: 'g', label: 'Grams (g)', factor: 0.001 },
      { id: 'mg', label: 'Milligrams (mg)', factor: 0.000001 },
      { id: 'lb', label: 'Pounds (lb)', factor: 0.45359237 },
      { id: 'oz', label: 'Ounces (oz)', factor: 0.028349523125 },
      { id: 't', label: 'Metric Tons (t)', factor: 1000 }
    ]
  },
  temperature: {
    label: 'Temp',
    units: [
      { id: 'c', label: 'Celsius (°C)' },
      { id: 'f', label: 'Fahrenheit (°F)' },
      { id: 'k', label: 'Kelvin (K)' }
    ]
  },
  speed: {
    label: 'Speed',
    units: [
      { id: 'kmh', label: 'km/h', factor: 1 / 3.6 },
      { id: 'ms', label: 'm/s', factor: 1 },
      { id: 'mph', label: 'mph', factor: 0.44704 },
      { id: 'kn', label: 'Knots (kn)', factor: 0.514444444 }
    ]
  },
  volume: {
    label: 'Volume',
    units: [
      { id: 'l', label: 'Liters (L)', factor: 1 },
      { id: 'ml', label: 'Milliliters (mL)', factor: 0.001 },
      { id: 'gal', label: 'US Gallons (gal)', factor: 3.785411784 },
      { id: 'qt', label: 'US Quarts (qt)', factor: 0.946352946 },
      { id: 'cup', label: 'Cups', factor: 0.2365882365 },
      { id: 'floz', label: 'Fluid Oz (fl oz)', factor: 0.0295735296 }
    ]
  }
};

export function convertUnitValue(domain: UnitDomain, value: number, fromId: string, toId: string): number {
  if (!Number.isFinite(value)) return 0;
  if (fromId === toId) return value;

  if (domain === 'temperature') {
    let celsius = value;
    if (fromId === 'f') celsius = (value - 32) * (5 / 9);
    else if (fromId === 'k') celsius = value - 273.15;

    if (toId === 'c') return celsius;
    if (toId === 'f') return (celsius * 9) / 5 + 32;
    if (toId === 'k') return celsius + 273.15;
    return celsius;
  }

  const list = UNIT_DOMAINS[domain]?.units || [];
  const fromSpec = list.find((u) => u.id === fromId);
  const toSpec = list.find((u) => u.id === toId);
  if (!fromSpec?.factor || !toSpec?.factor) return value;
  return (value * fromSpec.factor) / toSpec.factor;
}
