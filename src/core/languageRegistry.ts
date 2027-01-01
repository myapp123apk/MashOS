// Unified Language Registry for MashOS Code Studio, AI Code Canvas & Developer Tools

export type LanguageCategory =
  | 'MashOS'
  | 'Web & Frontend'
  | 'Scripting'
  | 'Systems'
  | 'JVM & .NET'
  | 'Mobile & Functional'
  | 'Data & Query'
  | 'Config & Docs'
  | 'Shell & DevOps';

export type LanguageExecutionMode =
  | 'mashscript'
  | 'python-wasm'
  | 'js-sandbox'
  | 'ts-sandbox'
  | 'react-sandbox'
  | 'web-preview'
  | 'data-preview'
  | 'sql-engine'
  | 'syntax-only';

export interface LanguageSnippet {
  label: string;
  description: string;
  code: string;
}

export interface LanguageDefinition {
  id: string;
  name: string;
  shortName: string;
  category: LanguageCategory;
  extensions: string[];
  filenames?: string[];
  aliases?: string[];
  comment: {
    line?: string;
    block?: [string, string];
  };
  indentWidth: 2 | 4;
  executionMode: LanguageExecutionMode;
  runtimeBadge: string;
  canMinify: boolean;
  canFormat: boolean;
  cliHint: {
    run?: string;
    compile?: string;
    test?: string;
  };
  starterTemplate: string;
  testTemplate: string;
  snippets: LanguageSnippet[];
}

export const LANGUAGE_CATEGORY_ORDER: LanguageCategory[] = [
  'MashOS',
  'Web & Frontend',
  'Scripting',
  'Systems',
  'JVM & .NET',
  'Mobile & Functional',
  'Data & Query',
  'Config & Docs',
  'Shell & DevOps'
];

export const LANGUAGE_REGISTRY: LanguageDefinition[] = [
  // ── MashOS ────────────────────────────────────────────────────────────────
  {
    id: 'mashscript',
    name: 'MashScript (.msh)',
    shortName: 'MashScript',
    category: 'MashOS',
    extensions: ['msh'],
    aliases: ['mashscript', 'msh'],
    comment: { line: '#' },
    indentWidth: 2,
    executionMode: 'mashscript',
    runtimeBadge: 'MashScript Engine',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'Click Run & Test (or Pop Out Window)' },
    starterTemplate: `window "Hello MashOS" 420 280\ntext "Welcome to MashScript!"\nbutton "Click Me" greet\n\non greet\n  say "Hello from MashScript!"\nend\n`,
    testTemplate: `window "Test Harness" 420 280\nset count = 0\ntext "Counter test app"\nbutton "Increment" inc\n\non inc\n  set count = count + 1\n  say "Count is " count\nend\n`,
    snippets: [
      { label: 'Window + Text', description: 'Basic MashScript window', code: 'window "My App" 480 320\ntext "Hello world!"\n' },
      { label: 'Button Handler', description: 'Interactive button event', code: 'button "Run" on_run\n\non on_run\n  say "Button clicked!"\nend\n' }
    ]
  },

  // ── Web & Frontend ────────────────────────────────────────────────────────
  {
    id: 'html',
    name: 'HTML',
    shortName: 'HTML',
    category: 'Web & Frontend',
    extensions: ['html', 'htm'],
    aliases: ['html', 'htm'],
    comment: { block: ['<!--', '-->'] },
    indentWidth: 2,
    executionMode: 'web-preview',
    runtimeBadge: 'Live DOM Sandbox',
    canMinify: true,
    canFormat: true,
    cliHint: { run: 'Opens directly in Live Preview sandbox' },
    starterTemplate: `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n  <title>Hello Web</title>\n  <style>\n    body { font-family: system-ui, sans-serif; padding: 2rem; background: #0f172a; color: #f8fafc; }\n    button { background: #0ea5e9; color: white; border: 0; padding: 0.6rem 1.1rem; border-radius: 0.5rem; cursor: pointer; }\n  </style>\n</head>\n<body>\n  <h1>Hello, MashOS Web!</h1>\n  <p id="status">Click the button to test interactivity.</p>\n  <button id="btn">Click me</button>\n  <script>\n    let count = 0;\n    document.getElementById('btn').addEventListener('click', () => {\n      count++;\n      document.getElementById('status').textContent = 'Clicked ' + count + ' time(s).';\n    });\n  </script>\n</body>\n</html>\n`,
    testTemplate: `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <title>DOM Check</title>\n</head>\n<body>\n  <main id="app"><h1>Assertion Demo</h1></main>\n  <pre id="results"></pre>\n  <script>\n    const results = [];\n    const assert = (cond, msg) => results.push((cond ? 'PASS: ' : 'FAIL: ') + msg);\n    assert(!!document.getElementById('app'), 'Root #app exists');\n    assert(document.querySelector('h1').textContent === 'Assertion Demo', 'Heading matches');\n    document.getElementById('results').textContent = results.join('\\n');\n  </script>\n</body>\n</html>\n`,
    snippets: [
      { label: 'HTML5 Boilerplate', description: 'Standard page skeleton', code: '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n  <title>Document</title>\n</head>\n<body>\n  \n</body>\n</html>\n' },
      { label: 'Semantic Card', description: 'Article card layout', code: '<article class="card">\n  <h2>Card Title</h2>\n  <p>Summary text goes here.</p>\n  <button type="button">Action</button>\n</article>\n' },
      { label: 'Form Group', description: 'Accessible input + button', code: '<form>\n  <label for="email">Email</label>\n  <input id="email" name="email" type="email" required />\n  <button type="submit">Submit</button>\n</form>\n' }
    ]
  },
  {
    id: 'css',
    name: 'CSS',
    shortName: 'CSS',
    category: 'Web & Frontend',
    extensions: ['css'],
    aliases: ['css'],
    comment: { block: ['/*', '*/'] },
    indentWidth: 2,
    executionMode: 'web-preview',
    runtimeBadge: 'Live Style Sandbox',
    canMinify: true,
    canFormat: true,
    cliHint: { run: 'Previews live against sample card & form elements' },
    starterTemplate: `:root {\n  --accent: #0ea5e9;\n  --surface: #ffffff;\n  --text: #0f172a;\n}\n\nbody {\n  background: #f1f5f9;\n  color: var(--text);\n}\n\n.card {\n  background: var(--surface);\n  border-radius: 12px;\n  padding: 20px;\n  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);\n}\n\n.btn.primary {\n  background: var(--accent);\n  color: #fff;\n  border: 0;\n  border-radius: 8px;\n  padding: 8px 14px;\n}\n`,
    testTemplate: `/* Visual regression check rules */\n.card {\n  border: 2px solid #0ea5e9;\n  padding: 16px;\n}\n\n.btn:focus-visible {\n  outline: 3px solid #f59e0b;\n  outline-offset: 2px;\n}\n`,
    snippets: [
      { label: 'Flex Center', description: 'Center children with Flexbox', code: 'display: flex;\nalign-items: center;\njustify-content: center;\ngap: 12px;\n' },
      { label: 'Responsive Grid', description: 'Auto-fit card grid', code: '.grid {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));\n  gap: 16px;\n}\n' },
      { label: 'Media Query', description: 'Mobile breakpoint', code: '@media (max-width: 640px) {\n  .container {\n    padding: 12px;\n  }\n}\n' }
    ]
  },
  {
    id: 'scss',
    name: 'SCSS / Sass',
    shortName: 'SCSS',
    category: 'Web & Frontend',
    extensions: ['scss', 'sass'],
    aliases: ['scss', 'sass'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 2,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: true,
    canFormat: true,
    cliHint: { compile: 'sass input.scss output.css', run: 'sass --watch src:dist' },
    starterTemplate: `$primary: #0ea5e9;\n$radius: 10px;\n\n@mixin elev($alpha: 0.12) {\n  box-shadow: 0 8px 24px rgba(15, 23, 42, $alpha);\n}\n\n.card {\n  border-radius: $radius;\n  @include elev(0.1);\n\n  &:hover {\n    border-color: $primary;\n  }\n}\n`,
    testTemplate: `// Use Dart Sass to verify compilation:\n// npx sass --no-source-map styles.scss /dev/null\n$spacing: 8px;\n\n.box {\n  padding: $spacing * 2;\n}\n`,
    snippets: [
      { label: 'Mixin', description: 'Reusable SCSS mixin', code: '@mixin flex-center {\n  display: flex;\n  align-items: center;\n  justify-content: center;\n}\n' },
      { label: 'Nesting Rule', description: 'Nested state selector', code: '.btn {\n  background: #0ea5e9;\n  &:hover {\n    background: #0284c7;\n  }\n}\n' }
    ]
  },
  {
    id: 'javascript',
    name: 'JavaScript',
    shortName: 'JS',
    category: 'Web & Frontend',
    extensions: ['js', 'mjs', 'cjs'],
    aliases: ['javascript', 'js', 'mjs', 'cjs', 'node'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 2,
    executionMode: 'js-sandbox',
    runtimeBadge: 'Sandbox JS',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'node script.js', test: 'node --test' },
    starterTemplate: `// JavaScript (ES2024) Playground\nfunction greet(name) {\n  return \`Hello, \${name}!\`;\n}\n\nconst items = [1, 2, 3, 4, 5];\nconst sum = items.reduce((acc, n) => acc + n, 0);\n\nconsole.log(greet('MashOS'));\nconsole.log('Sum:', sum);\n`,
    testTemplate: `// Lightweight JavaScript Unit Test Suite\nfunction add(a, b) {\n  return a + b;\n}\n\nfunction assertEqual(actual, expected, label) {\n  if (actual !== expected) {\n    throw new Error(\`FAIL [\${label}]: expected \${expected}, got \${actual}\`);\n  }\n  console.log(\`PASS: \${label}\`);\n}\n\nassertEqual(add(2, 3), 5, 'add positive numbers');\nassertEqual(add(-1, 1), 0, 'add opposite numbers');\nassertEqual(add(0, 0), 0, 'add zeros');\n`,
    snippets: [
      { label: 'Async Fetch', description: 'Async/await with try/catch', code: 'async function loadData(url) {\n  try {\n    const res = await fetch(url);\n    if (!res.ok) throw new Error(`HTTP ${res.status}`);\n    return await res.json();\n  } catch (err) {\n    console.error(err);\n  }\n}\n' },
      { label: 'Array Pipeline', description: 'filter + map + reduce', code: 'const result = items\n  .filter((x) => x > 0)\n  .map((x) => x * 2)\n  .reduce((sum, x) => sum + x, 0);\n' },
      { label: 'Class Template', description: 'ES6 class with constructor', code: 'class Service {\n  constructor(name) {\n    this.name = name;\n  }\n  run() {\n    console.log(`Running ${this.name}`);\n  }\n}\n' }
    ]
  },
  {
    id: 'typescript',
    name: 'TypeScript',
    shortName: 'TS',
    category: 'Web & Frontend',
    extensions: ['ts', 'mts', 'cts'],
    aliases: ['typescript', 'ts', 'mts', 'cts'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 2,
    executionMode: 'ts-sandbox',
    runtimeBadge: 'Babel TS Sandbox',
    canMinify: false,
    canFormat: true,
    cliHint: { compile: 'npx tsc --noEmit', run: 'npx tsx script.ts', test: 'npx vitest run' },
    starterTemplate: `// TypeScript Playground (transpiled in sandbox via Babel)\ninterface User {\n  id: number;\n  name: string;\n  role: 'admin' | 'member';\n}\n\nfunction formatUser(user: User): string {\n  return \`#\${user.id} \${user.name} (\${user.role})\`;\n}\n\nconst users: User[] = [\n  { id: 1, name: 'Ada', role: 'admin' },\n  { id: 2, name: 'Linus', role: 'member' }\n];\n\nusers.forEach((u) => console.log(formatUser(u)));\n`,
    testTemplate: `interface MathResult {\n  value: number;\n  ok: boolean;\n}\n\nfunction divide(a: number, b: number): MathResult {\n  if (b === 0) return { value: 0, ok: false };\n  return { value: a / b, ok: true };\n}\n\nfunction expectEqual<T>(actual: T, expected: T, name: string): void {\n  if (actual !== expected) {\n    throw new Error(\`FAIL [\${name}]: expected \${String(expected)}, got \${String(actual)}\`);\n  }\n  console.log(\`PASS: \${name}\`);\n}\n\nexpectEqual(divide(10, 2).value, 5, 'divides evenly');\nexpectEqual(divide(10, 0).ok, false, 'guards divide by zero');\n`,
    snippets: [
      { label: 'Interface', description: 'Typed object contract', code: 'interface Item {\n  id: string;\n  title: string;\n  done: boolean;\n}\n' },
      { label: 'Generic Function', description: 'Reusable typed helper', code: 'function first<T>(list: readonly T[]): T | undefined {\n  return list[0];\n}\n' },
      { label: 'Result Union', description: 'Discriminated union type', code: 'type Result<T, E = Error> =\n  | { ok: true; data: T }\n  | { ok: false; error: E };\n' }
    ]
  },
  {
    id: 'jsx',
    name: 'React JSX',
    shortName: 'JSX',
    category: 'Web & Frontend',
    extensions: ['jsx'],
    aliases: ['jsx', 'react'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 2,
    executionMode: 'react-sandbox',
    runtimeBadge: 'React 18 Sandbox',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'Renders live inside React 18 sandbox' },
    starterTemplate: `export default function Counter() {\n  const [count, setCount] = useState(0);\n\n  return (\n    <div style={{ fontFamily: 'system-ui', padding: 16 }}>\n      <h2>React Counter</h2>\n      <p>Current count: <strong>{count}</strong></p>\n      <button onClick={() => setCount((c) => c + 1)}>Increment</button>\n      <button onClick={() => setCount(0)} style={{ marginLeft: 8 }}>Reset</button>\n    </div>\n  );\n}\n`,
    testTemplate: `export default function SelfTestComponent() {\n  const checks = [\n    { name: 'useState available', pass: typeof useState === 'function' },\n    { name: 'useEffect available', pass: typeof useEffect === 'function' }\n  ];\n  return (\n    <ul>\n      {checks.map((c) => (\n        <li key={c.name}>{c.pass ? 'PASS' : 'FAIL'}: {c.name}</li>\n      ))}\n    </ul>\n  );\n}\n`,
    snippets: [
      { label: 'useState Hook', description: 'State declaration', code: 'const [value, setValue] = useState(initialValue);\n' },
      { label: 'useEffect Hook', description: 'Side effect with cleanup', code: 'useEffect(() => {\n  // setup\n  return () => {\n    // cleanup\n  };\n}, []);\n' }
    ]
  },
  {
    id: 'tsx',
    name: 'React TSX',
    shortName: 'TSX',
    category: 'Web & Frontend',
    extensions: ['tsx'],
    aliases: ['tsx'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 2,
    executionMode: 'react-sandbox',
    runtimeBadge: 'React + TS Sandbox',
    canMinify: false,
    canFormat: true,
    cliHint: { compile: 'npx tsc --noEmit', test: 'npx vitest run' },
    starterTemplate: `interface Task {\n  id: number;\n  label: string;\n  done: boolean;\n}\n\nexport default function TodoApp() {\n  const [tasks, setTasks] = useState<Task[]>([\n    { id: 1, label: 'Write clean TypeScript', done: false }\n  ]);\n  const [draft, setDraft] = useState('');\n\n  const addTask = () => {\n    if (!draft.trim()) return;\n    setTasks((prev) => [...prev, { id: Date.now(), label: draft.trim(), done: false }]);\n    setDraft('');\n  };\n\n  return (\n    <div style={{ fontFamily: 'system-ui', padding: 16 }}>\n      <h2>Typed Todo List</h2>\n      <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add task..." />\n      <button onClick={addTask} style={{ marginLeft: 8 }}>Add</button>\n      <ul>\n        {tasks.map((t) => (\n          <li key={t.id} onClick={() => setTasks((p) => p.map((x) => x.id === t.id ? { ...x, done: !x.done } : x))} style={{ cursor: 'pointer', textDecoration: t.done ? 'line-through' : 'none' }}>\n            {t.label}\n          </li>\n        ))}\n      </ul>\n    </div>\n  );\n}\n`,
    testTemplate: `interface BadgeProps {\n  label: string;\n}\n\nfunction Badge({ label }: BadgeProps) {\n  return <span style={{ padding: '4px 8px', background: '#0ea5e9', color: '#fff', borderRadius: 6 }}>{label}</span>;\n}\n\nexport default function TestView() {\n  return <Badge label="TSX Component OK" />;\n}\n`,
    snippets: [
      { label: 'Typed Props', description: 'Component props interface', code: 'interface CardProps {\n  title: string;\n  onSelect?: () => void;\n}\n\nexport function Card({ title, onSelect }: CardProps) {\n  return <div onClick={onSelect}>{title}</div>;\n}\n' }
    ]
  },
  {
    id: 'svg',
    name: 'SVG Vector',
    shortName: 'SVG',
    category: 'Web & Frontend',
    extensions: ['svg'],
    aliases: ['svg'],
    comment: { block: ['<!--', '-->'] },
    indentWidth: 2,
    executionMode: 'web-preview',
    runtimeBadge: 'Live SVG Zoom/Pan',
    canMinify: true,
    canFormat: true,
    cliHint: { run: 'Interactive zoom & pan preview in sandbox' },
    starterTemplate: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160" width="240" height="160">\n  <defs>\n    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">\n      <stop offset="0%" stop-color="#38bdf8" />\n      <stop offset="100%" stop-color="#6366f1" />\n    </linearGradient>\n  </defs>\n  <rect x="8" y="8" width="224" height="144" rx="20" fill="url(#g)" />\n  <circle cx="120" cy="70" r="28" fill="#ffffff" fill-opacity="0.9" />\n  <text x="120" y="128" text-anchor="middle" fill="#ffffff" font-family="system-ui" font-size="16" font-weight="700">MashOS SVG</text>\n</svg>\n`,
    testTemplate: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">\n  <circle cx="60" cy="60" r="50" fill="none" stroke="#10b981" stroke-width="8" />\n  <path d="M38 62 L53 77 L84 45" fill="none" stroke="#10b981" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" />\n</svg>\n`,
    snippets: [
      { label: 'Linear Gradient', description: 'SVG defs gradient', code: '<defs>\n  <linearGradient id="grad" x1="0" y1="0" x2="1" y2="1">\n    <stop offset="0%" stop-color="#38bdf8" />\n    <stop offset="100%" stop-color="#818cf8" />\n  </linearGradient>\n</defs>\n' }
    ]
  },

  // ── Scripting ─────────────────────────────────────────────────────────────
  {
    id: 'python',
    name: 'Python 3.12',
    shortName: 'Python',
    category: 'Scripting',
    extensions: ['py', 'pyw', 'pyi'],
    aliases: ['python', 'py', 'python3', 'py3'],
    comment: { line: '#' },
    indentWidth: 4,
    executionMode: 'python-wasm',
    runtimeBadge: 'Pyodide WASM 3.12',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'python3 script.py', test: 'pytest -v' },
    starterTemplate: `# Python 3.12 (runs in-browser via Pyodide WebAssembly)\nimport asyncio\n\nasync def greet(name: str) -> str:\n    await asyncio.sleep(0.05)\n    return f"Hello, {name}!"\n\nasync def main():\n    message = await greet("MashOS")\n    print(message)\n\nif __name__ == "__main__":\n    asyncio.run(main())\n`,
    testTemplate: `# ==============================================================\n# Python Unit Test Suite (pytest & unittest)\n# ==============================================================\nimport unittest\n\ndef calculate(x, y, op="+"):\n    if op == "+": return x + y\n    if op == "-": return x - y\n    if op == "*": return x * y\n    if op == "/": return x / y if y != 0 else None\n    return None\n\ndef test_addition():\n    assert calculate(10, 5, "+") == 15\n    assert calculate(-2, 2, "+") == 0\n\ndef test_multiplication():\n    assert calculate(4, 5, "*") == 20\n\ndef test_division_by_zero():\n    assert calculate(10, 0, "/") is None\n\nclass MathTestSuite(unittest.TestCase):\n    def test_subtraction(self):\n        self.assertEqual(calculate(20, 8, "-"), 12)\n\n    def test_types(self):\n        self.assertIsInstance(calculate(3, 4, "+"), int)\n\nif __name__ == "__main__":\n    unittest.main()\n`,
    snippets: [
      { label: 'Dataclass', description: 'Typed data container', code: 'from dataclasses import dataclass\n\n@dataclass\nclass Item:\n    name: str\n    price: float\n    active: bool = True\n' },
      { label: 'Async Main', description: 'asyncio.run entry point', code: 'import asyncio\n\nasync def main():\n    print("Starting async task...")\n    await asyncio.sleep(0.1)\n    print("Done!")\n\nasyncio.run(main())\n' },
      { label: 'List Comprehension', description: 'Filtered transform', code: 'squares = [x * x for x in range(10) if x % 2 == 0]\n' }
    ]
  },
  {
    id: 'ruby',
    name: 'Ruby',
    shortName: 'Ruby',
    category: 'Scripting',
    extensions: ['rb', 'rake', 'gemspec'],
    filenames: ['Gemfile', 'Rakefile'],
    aliases: ['ruby', 'rb'],
    comment: { line: '#' },
    indentWidth: 2,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'ruby script.rb', test: 'bundle exec rspec' },
    starterTemplate: `# Ruby starter script\nclass Greeter\n  def initialize(name)\n    @name = name\n  end\n\n  def greet\n    "Hello, #{@name}!"\n  end\nend\n\nputs Greeter.new("MashOS").greet\n`,
    testTemplate: `require "minitest/autorun"\n\ndef add(a, b)\n  a + b\nend\n\nclass MathTest < Minitest::Test\n  def test_add\n    assert_equal 5, add(2, 3)\n  end\nend\n`,
    snippets: [
      { label: 'Class + Attr', description: 'Ruby class with accessor', code: 'class User\n  attr_reader :name\n\n  def initialize(name)\n    @name = name\n  end\nend\n' },
      { label: 'Each Block', description: 'Iterate collection', code: 'items.each do |item|\n  puts item\nend\n' }
    ]
  },
  {
    id: 'php',
    name: 'PHP',
    shortName: 'PHP',
    category: 'Scripting',
    extensions: ['php', 'phtml'],
    aliases: ['php'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 4,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'php script.php', compile: 'php -l script.php', test: './vendor/bin/phpunit' },
    starterTemplate: `<?php\ndeclare(strict_types=1);\n\nfunction greet(string $name): string {\n    return "Hello, {$name}!";\n}\n\necho greet("MashOS") . PHP_EOL;\n`,
    testTemplate: `<?php\nuse PHPUnit\\Framework\\TestCase;\n\nfinal class MathTest extends TestCase {\n    public function testAddition(): void {\n        $this->assertSame(5, 2 + 3);\n    }\n}\n`,
    snippets: [
      { label: 'Typed Function', description: 'PHP 8 typed function', code: 'function sum(int $a, int $b): int {\n    return $a + $b;\n}\n' },
      { label: 'Array Map', description: 'Transform array', code: '$doubled = array_map(fn($n) => $n * 2, $items);\n' }
    ]
  },
  {
    id: 'lua',
    name: 'Lua',
    shortName: 'Lua',
    category: 'Scripting',
    extensions: ['lua'],
    aliases: ['lua'],
    comment: { line: '--', block: ['--[[', ']]'] },
    indentWidth: 2,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'lua script.lua' },
    starterTemplate: `-- Lua starter script\nlocal function greet(name)\n  return "Hello, " .. name .. "!"\nend\n\nfor i = 1, 3 do\n  print(i, greet("MashOS"))\nend\n`,
    testTemplate: `local function add(a, b)\n  return a + b\nend\n\nassert(add(2, 3) == 5, "Expected 2 + 3 == 5")\nprint("PASS: Lua assertions succeeded")\n`,
    snippets: [
      { label: 'Local Function', description: 'Scoped Lua function', code: 'local function helper(x)\n  return x * 2\nend\n' },
      { label: 'Table Loop', description: 'Iterate ipairs', code: 'for i, v in ipairs(items) do\n  print(i, v)\nend\n' }
    ]
  },
  {
    id: 'perl',
    name: 'Perl',
    shortName: 'Perl',
    category: 'Scripting',
    extensions: ['pl', 'pm'],
    aliases: ['perl', 'pl'],
    comment: { line: '#' },
    indentWidth: 4,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { compile: 'perl -c script.pl', run: 'perl script.pl', test: 'prove -l t/' },
    starterTemplate: `#!/usr/bin/env perl\nuse strict;\nuse warnings;\n\nsub greet {\n    my ($name) = @_;\n    return "Hello, $name!";\n}\n\nprint greet("MashOS"), "\\n";\n`,
    testTemplate: `use strict;\nuse warnings;\nuse Test::More;\n\nis(2 + 3, 5, 'addition works');\ndone_testing();\n`,
    snippets: [
      { label: 'Subroutine', description: 'Perl strict subroutine', code: 'sub process {\n    my ($input) = @_;\n    return $input;\n}\n' }
    ]
  },
  {
    id: 'r',
    name: 'R',
    shortName: 'R',
    category: 'Scripting',
    extensions: ['r', 'rmd'],
    aliases: ['r', 'rlang'],
    comment: { line: '#' },
    indentWidth: 2,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'Rscript script.R', test: 'Rscript -e "testthat::test_dir(\'tests\')"' },
    starterTemplate: `# R statistical script\nvalues <- c(10, 20, 30, 40, 50)\n\nsummary_stats <- list(\n  mean = mean(values),\n  median = median(values),\n  sd = sd(values)\n)\n\nprint(summary_stats)\n`,
    testTemplate: `library(testthat)\n\ntest_that("mean calculation works", {\n  expect_equal(mean(c(2, 4, 6)), 4)\n})\n`,
    snippets: [
      { label: 'Data Frame', description: 'Create R data.frame', code: 'df <- data.frame(\n  name = c("A", "B", "C"),\n  score = c(90, 82, 95)\n)\n' }
    ]
  },

  // ── Systems ───────────────────────────────────────────────────────────────
  {
    id: 'c',
    name: 'C',
    shortName: 'C',
    category: 'Systems',
    extensions: ['c', 'h'],
    aliases: ['c'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 4,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { compile: 'gcc -Wall -Wextra -std=c17 main.c -o app', run: './app', test: 'gcc test.c -o test && ./test' },
    starterTemplate: `#include <stdio.h>\n\nint add(int a, int b) {\n    return a + b;\n}\n\nint main(void) {\n    printf("Hello from C! 2 + 3 = %d\\n", add(2, 3));\n    return 0;\n}\n`,
    testTemplate: `#include <assert.h>\n#include <stdio.h>\n\nstatic int add(int a, int b) {\n    return a + b;\n}\n\nint main(void) {\n    assert(add(2, 3) == 5);\n    assert(add(-1, 1) == 0);\n    printf("PASS: all C assertions passed\\n");\n    return 0;\n}\n`,
    snippets: [
      { label: 'Main Function', description: 'Standard C17 main', code: 'int main(int argc, char *argv[]) {\n    return 0;\n}\n' },
      { label: 'Struct Typedef', description: 'Header-ready struct', code: 'typedef struct {\n    int id;\n    const char *name;\n} Record;\n' }
    ]
  },
  {
    id: 'cpp',
    name: 'C++',
    shortName: 'C++',
    category: 'Systems',
    extensions: ['cpp', 'cc', 'cxx', 'hpp', 'hh'],
    aliases: ['cpp', 'c++', 'cc', 'cxx'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 4,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { compile: 'g++ -std=c++20 -Wall -Wextra main.cpp -o app', run: './app', test: 'ctest --output-on-failure' },
    starterTemplate: `#include <iostream>\n#include <vector>\n#include <numeric>\n\nint main() {\n    std::vector<int> nums{1, 2, 3, 4, 5};\n    int total = std::accumulate(nums.begin(), nums.end(), 0);\n    std::cout << "Hello C++20! Total = " << total << '\\n';\n    return 0;\n}\n`,
    testTemplate: `#include <cassert>\n#include <iostream>\n\nconstexpr int square(int x) {\n    return x * x;\n}\n\nint main() {\n    static_assert(square(4) == 16);\n    assert(square(-3) == 9);\n    std::cout << "PASS: C++ tests passed\\n";\n    return 0;\n}\n`,
    snippets: [
      { label: 'Class + RAII', description: 'Modern C++ class skeleton', code: 'class Buffer {\npublic:\n    explicit Buffer(std::size_t size) : size_(size) {}\n    std::size_t size() const { return size_; }\nprivate:\n    std::size_t size_;\n};\n' },
      { label: 'Range Loop', description: 'Iterate const reference', code: 'for (const auto& item : items) {\n    std::cout << item << \'\\n\';\n}\n' }
    ]
  },
  {
    id: 'rust',
    name: 'Rust',
    shortName: 'Rust',
    category: 'Systems',
    extensions: ['rs'],
    aliases: ['rust', 'rs'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 4,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { compile: 'rustc main.rs', run: 'cargo run', test: 'cargo test' },
    starterTemplate: `fn add(a: i32, b: i32) -> i32 {\n    a + b\n}\n\nfn main() {\n    let result = add(2, 3);\n    println!("Hello from Rust! 2 + 3 = {}", result);\n}\n`,
    testTemplate: `pub fn add(a: i32, b: i32) -> i32 {\n    a + b\n}\n\n#[cfg(test)]\nmod tests {\n    use super::*;\n\n    #[test]\n    fn adds_numbers() {\n        assert_eq!(add(2, 3), 5);\n        assert_eq!(add(-1, 1), 0);\n    }\n}\n`,
    snippets: [
      { label: 'Struct + impl', description: 'Rust struct with methods', code: 'struct User {\n    name: String,\n}\n\nimpl User {\n    fn new(name: impl Into<String>) -> Self {\n        Self { name: name.into() }\n    }\n}\n' },
      { label: 'Unit Test Mod', description: 'cfg(test) block', code: '#[cfg(test)]\nmod tests {\n    use super::*;\n\n    #[test]\n    fn works() {\n        assert_eq!(1 + 1, 2);\n    }\n}\n' }
    ]
  },
  {
    id: 'go',
    name: 'Go',
    shortName: 'Go',
    category: 'Systems',
    extensions: ['go'],
    aliases: ['go', 'golang'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 4,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'go run main.go', compile: 'go build', test: 'go test -v ./...' },
    starterTemplate: `package main\n\nimport "fmt"\n\nfunc add(a, b int) int {\n    return a + b\n}\n\nfunc main() {\n    fmt.Printf("Hello from Go! 2 + 3 = %d\\n", add(2, 3))\n}\n`,
    testTemplate: `package main\n\nimport "testing"\n\nfunc TestAdd(t *testing.T) {\n    got := add(2, 3)\n    want := 5\n    if got != want {\n        t.Fatalf("got %d, want %d", got, want)\n    }\n}\n`,
    snippets: [
      { label: 'Error Check', description: 'Idiomatic Go error guard', code: 'if err != nil {\n    return fmt.Errorf("operation failed: %w", err)\n}\n' },
      { label: 'Goroutine', description: 'Concurrent function call', code: 'go func() {\n    defer wg.Done()\n    // work\n}()\n' }
    ]
  },
  {
    id: 'zig',
    name: 'Zig',
    shortName: 'Zig',
    category: 'Systems',
    extensions: ['zig'],
    aliases: ['zig'],
    comment: { line: '//' },
    indentWidth: 4,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'zig run main.zig', test: 'zig test main.zig' },
    starterTemplate: `const std = @import("std");\n\npub fn add(a: i32, b: i32) i32 {\n    return a + b;\n}\n\npub fn main() !void {\n    const stdout = std.io.getStdOut().writer();\n    try stdout.print("Hello Zig! 2 + 3 = {d}\\n", .{add(2, 3)});\n}\n`,
    testTemplate: `const std = @import("std");\n\nfn add(a: i32, b: i32) i32 {\n    return a + b;\n}\n\ntest "basic add" {\n    try std.testing.expectEqual(@as(i32, 5), add(2, 3));\n}\n`,
    snippets: [
      { label: 'Test Block', description: 'Built-in Zig test', code: 'test "example" {\n    try std.testing.expect(true);\n}\n' }
    ]
  },
  {
    id: 'asm',
    name: 'Assembly',
    shortName: 'ASM',
    category: 'Systems',
    extensions: ['asm', 's'],
    aliases: ['asm', 'assembly', 'nasm'],
    comment: { line: ';' },
    indentWidth: 4,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: false,
    cliHint: { compile: 'nasm -f elf64 main.asm && ld main.o -o app', run: './app' },
    starterTemplate: `; x86-64 Linux NASM Hello World\nsection .data\n    msg db "Hello from Assembly!", 10\n    len equ $ - msg\n\nsection .text\n    global _start\n\n_start:\n    mov rax, 1      ; sys_write\n    mov rdi, 1      ; stdout\n    mov rsi, msg\n    mov rdx, len\n    syscall\n\n    mov rax, 60     ; sys_exit\n    xor rdi, rdi\n    syscall\n`,
    testTemplate: `; Register arithmetic example\nsection .text\n    global add_nums\n\nadd_nums:\n    mov eax, edi\n    add eax, esi\n    ret\n`,
    snippets: [
      { label: 'Exit Syscall', description: 'Clean x86-64 exit', code: 'mov rax, 60\nxor rdi, rdi\nsyscall\n' }
    ]
  },

  // ── JVM & .NET ────────────────────────────────────────────────────────────
  {
    id: 'java',
    name: 'Java',
    shortName: 'Java',
    category: 'JVM & .NET',
    extensions: ['java'],
    aliases: ['java'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 4,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { compile: 'javac Main.java', run: 'java Main', test: 'mvn test' },
    starterTemplate: `public class Main {\n    public static int add(int a, int b) {\n        return a + b;\n    }\n\n    public static void main(String[] args) {\n        System.out.println("Hello from Java! 2 + 3 = " + add(2, 3));\n    }\n}\n`,
    testTemplate: `import org.junit.jupiter.api.Test;\nimport static org.junit.jupiter.api.Assertions.*;\n\nclass MainTest {\n    @Test\n    void addsNumbers() {\n        assertEquals(5, Main.add(2, 3));\n    }\n}\n`,
    snippets: [
      { label: 'Record Type', description: 'Java 17+ immutable record', code: 'public record User(int id, String name) {}\n' },
      { label: 'Main Method', description: 'Public static main', code: 'public static void main(String[] args) {\n    System.out.println("Ready");\n}\n' }
    ]
  },
  {
    id: 'kotlin',
    name: 'Kotlin',
    shortName: 'Kotlin',
    category: 'JVM & .NET',
    extensions: ['kt', 'kts'],
    aliases: ['kotlin', 'kt'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 4,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { compile: 'kotlinc main.kt -include-runtime -d app.jar', run: 'java -jar app.jar', test: './gradlew test' },
    starterTemplate: `data class User(val id: Int, val name: String)\n\nfun greet(user: User): String = "Hello, ${'$'}{user.name}!"\n\nfun main() {\n    val user = User(1, "MashOS")\n    println(greet(user))\n}\n`,
    testTemplate: `import kotlin.test.Test\nimport kotlin.test.assertEquals\n\nclass MathTest {\n    @Test\n    fun testSum() {\n        assertEquals(5, 2 + 3)\n    }\n}\n`,
    snippets: [
      { label: 'Data Class', description: 'Immutable model class', code: 'data class Item(val id: Int, val label: String)\n' }
    ]
  },
  {
    id: 'scala',
    name: 'Scala',
    shortName: 'Scala',
    category: 'JVM & .NET',
    extensions: ['scala', 'sc'],
    aliases: ['scala'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 2,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'scala main.scala', test: 'sbt test' },
    starterTemplate: `object Main {\n  def add(a: Int, b: Int): Int = a + b\n\n  def main(args: Array[String]): Unit = {\n    println(s"Hello Scala! 2 + 3 = ${'$'}{add(2, 3)}")\n  }\n}\n`,
    testTemplate: `import org.scalatest.funsuite.AnyFunSuite\n\nclass MathSuite extends AnyFunSuite {\n  test("add computes sum") {\n    assert(Main.add(2, 3) == 5)\n  }\n}\n`,
    snippets: [
      { label: 'Case Class', description: 'Immutable Scala model', code: 'case class Point(x: Double, y: Double)\n' }
    ]
  },
  {
    id: 'csharp',
    name: 'C#',
    shortName: 'C#',
    category: 'JVM & .NET',
    extensions: ['cs'],
    aliases: ['csharp', 'cs', 'dotnet'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 4,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'dotnet run', compile: 'dotnet build', test: 'dotnet test' },
    starterTemplate: `using System;\n\nclass Program\n{\n    static int Add(int a, int b) => a + b;\n\n    static void Main()\n    {\n        Console.WriteLine($"Hello C#! 2 + 3 = {Add(2, 3)}");\n    }\n}\n`,
    testTemplate: `using Xunit;\n\npublic class MathTests\n{\n    [Fact]\n    public void AddReturnsSum()\n    {\n        Assert.Equal(5, 2 + 3);\n    }\n}\n`,
    snippets: [
      { label: 'Record', description: 'C# positional record', code: 'public record Person(string FirstName, string LastName);\n' }
    ]
  },

  // ── Mobile & Functional ───────────────────────────────────────────────────
  {
    id: 'swift',
    name: 'Swift',
    shortName: 'Swift',
    category: 'Mobile & Functional',
    extensions: ['swift'],
    aliases: ['swift'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 4,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'swift main.swift', test: 'swift test' },
    starterTemplate: `struct User {\n    let name: String\n}\n\nfunc greet(_ user: User) -> String {\n    "Hello, \\(user.name)!"\n}\n\nprint(greet(User(name: "MashOS")))\n`,
    testTemplate: `import XCTest\n\nfinal class MathTests: XCTestCase {\n    func testAddition() {\n        XCTAssertEqual(2 + 3, 5)\n    }\n}\n`,
    snippets: [
      { label: 'Guard Let', description: 'Safe optional unwrap', code: 'guard let value = optionalValue else {\n    return\n}\n' }
    ]
  },
  {
    id: 'dart',
    name: 'Dart',
    shortName: 'Dart',
    category: 'Mobile & Functional',
    extensions: ['dart'],
    aliases: ['dart', 'flutter'],
    comment: { line: '//', block: ['/*', '*/'] },
    indentWidth: 2,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'dart run', test: 'dart test' },
    starterTemplate: `int add(int a, int b) => a + b;\n\nvoid main() {\n  print('Hello Dart! 2 + 3 = \${add(2, 3)}');\n}\n`,
    testTemplate: `import 'package:test/test.dart';\n\nvoid main() {\n  test('adds two numbers', () {\n    expect(2 + 3, equals(5));\n  });\n}\n`,
    snippets: [
      { label: 'Future Async', description: 'Typed async helper', code: 'Future<String> fetchLabel() async {\n  await Future.delayed(const Duration(milliseconds: 50));\n  return \'Ready\';\n}\n' }
    ]
  },
  {
    id: 'haskell',
    name: 'Haskell',
    shortName: 'Haskell',
    category: 'Mobile & Functional',
    extensions: ['hs', 'lhs'],
    aliases: ['haskell', 'hs'],
    comment: { line: '--', block: ['{-', '-}'] },
    indentWidth: 2,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'runghc Main.hs', compile: 'ghc Main.hs', test: 'cabal test' },
    starterTemplate: `add :: Int -> Int -> Int\nadd a b = a + b\n\nmain :: IO ()\nmain = putStrLn ("Hello Haskell! 2 + 3 = " ++ show (add 2 3))\n`,
    testTemplate: `main :: IO ()\nmain = do\n  let passed = (2 + 3 :: Int) == 5\n  putStrLn (if passed then "PASS" else "FAIL")\n`,
    snippets: [
      { label: 'Pattern Match', description: 'Factorial recursion', code: 'fact :: Integer -> Integer\nfact 0 = 1\nfact n = n * fact (n - 1)\n' }
    ]
  },
  {
    id: 'elixir',
    name: 'Elixir',
    shortName: 'Elixir',
    category: 'Mobile & Functional',
    extensions: ['ex', 'exs'],
    aliases: ['elixir', 'ex', 'exs'],
    comment: { line: '#' },
    indentWidth: 2,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'elixir script.exs', test: 'mix test' },
    starterTemplate: `defmodule Greeter do\n  def hello(name) do\n    "Hello, #{name}!"\n  end\nend\n\nIO.puts(Greeter.hello("MashOS"))\n`,
    testTemplate: `ExUnit.start()\n\ndefmodule MathTest do\n  use ExUnit.Case\n\n  test "adds two numbers" do\n    assert 2 + 3 == 5\n  end\nend\n`,
    snippets: [
      { label: 'Pipe Operator', description: 'Functional transformation', code: 'items\n|> Enum.filter(&(&1 > 0))\n|> Enum.map(&(&1 * 2))\n' }
    ]
  },

  // ── Data & Query ──────────────────────────────────────────────────────────
  {
    id: 'sql',
    name: 'SQL',
    shortName: 'SQL',
    category: 'Data & Query',
    extensions: ['sql'],
    aliases: ['sql', 'sqlite', 'postgres', 'postgresql', 'mysql'],
    comment: { line: '--', block: ['/*', '*/'] },
    indentWidth: 2,
    executionMode: 'sql-engine',
    runtimeBadge: 'Local SQL Engine',
    canMinify: true,
    canFormat: true,
    cliHint: { run: 'Executes in-memory SQL statements locally in browser' },
    starterTemplate: `CREATE TABLE users (id INT, name TEXT, role TEXT, score INT);\nINSERT INTO users VALUES (1, 'Ada', 'admin', 98);\nINSERT INTO users VALUES (2, 'Linus', 'engineer', 91);\nINSERT INTO users VALUES (3, 'Grace', 'admin', 95);\n\nSELECT name, role, score\nFROM users\nWHERE score >= 92\nORDER BY score DESC\nLIMIT 10;\n`,
    testTemplate: `CREATE TABLE items (id INT, label TEXT, qty INT);\nINSERT INTO items VALUES (1, 'Keyboard', 4);\nINSERT INTO items VALUES (2, 'Monitor', 2);\nUPDATE items SET qty = 6 WHERE id = 1;\nDELETE FROM items WHERE id = 2;\nSELECT * FROM items;\n`,
    snippets: [
      { label: 'CREATE TABLE', description: 'Table schema template', code: 'CREATE TABLE orders (\n  id INT,\n  customer TEXT,\n  total DECIMAL\n);\n' },
      { label: 'SELECT Query', description: 'Filter + order + limit', code: 'SELECT id, name\nFROM users\nWHERE active = 1\nORDER BY id DESC\nLIMIT 20;\n' }
    ]
  },
  {
    id: 'graphql',
    name: 'GraphQL',
    shortName: 'GraphQL',
    category: 'Data & Query',
    extensions: ['graphql', 'gql'],
    aliases: ['graphql', 'gql'],
    comment: { line: '#' },
    indentWidth: 2,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'Validate schema with graphql-inspector or rover' },
    starterTemplate: `type User {\n  id: ID!\n  name: String!\n  role: String!\n}\n\ntype Query {\n  users(limit: Int = 10): [User!]!\n  user(id: ID!): User\n}\n`,
    testTemplate: `query GetUsers {\n  users(limit: 5) {\n    id\n    name\n    role\n  }\n}\n`,
    snippets: [
      { label: 'Mutation', description: 'GraphQL mutation block', code: 'mutation CreateUser($name: String!) {\n  createUser(name: $name) {\n    id\n    name\n  }\n}\n' }
    ]
  },
  {
    id: 'json',
    name: 'JSON',
    shortName: 'JSON',
    category: 'Data & Query',
    extensions: ['json', 'jsonc'],
    filenames: ['package.json', 'tsconfig.json', '.eslintrc.json'],
    aliases: ['json', 'jsonc'],
    comment: {},
    indentWidth: 2,
    executionMode: 'data-preview',
    runtimeBadge: 'JSON Tree & Validator',
    canMinify: true,
    canFormat: true,
    cliHint: { run: 'Validates, formats, minifies & renders interactive tree' },
    starterTemplate: `{\n  "name": "mashos-app",\n  "version": "1.0.0",\n  "features": ["editor", "runner", "preview"],\n  "settings": {\n    "tabSize": 2,\n    "wordWrap": false\n  }\n}\n`,
    testTemplate: `{\n  "status": "ok",\n  "checks": [\n    { "name": "schema", "passed": true },\n    { "name": "encoding", "passed": true }\n  ]\n}\n`,
    snippets: [
      { label: 'Config Object', description: 'Key/value JSON scaffold', code: '{\n  "enabled": true,\n  "timeoutMs": 5000,\n  "tags": []\n}\n' }
    ]
  },
  {
    id: 'csv',
    name: 'CSV',
    shortName: 'CSV',
    category: 'Data & Query',
    extensions: ['csv', 'tsv'],
    aliases: ['csv', 'tsv'],
    comment: {},
    indentWidth: 2,
    executionMode: 'data-preview',
    runtimeBadge: 'Interactive Table',
    canMinify: false,
    canFormat: false,
    cliHint: { run: 'Validates column counts & opens searchable table preview' },
    starterTemplate: `id,name,department,score\n1,Ada,Engineering,98\n2,Linus,Systems,94\n3,Grace,Compilers,97\n4,Alan,Research,99\n`,
    testTemplate: `test_case,expected,status\nadd_positive,5,pass\ndivide_zero,error,pass\n`,
    snippets: [
      { label: 'Header + Row', description: 'CSV row template', code: 'col1,col2,col3\nval1,val2,val3\n' }
    ]
  },

  // ── Config & Docs ─────────────────────────────────────────────────────────
  {
    id: 'yaml',
    name: 'YAML',
    shortName: 'YAML',
    category: 'Config & Docs',
    extensions: ['yaml', 'yml'],
    aliases: ['yaml', 'yml'],
    comment: { line: '#' },
    indentWidth: 2,
    executionMode: 'data-preview',
    runtimeBadge: 'YAML Preview & Check',
    canMinify: false,
    canFormat: true,
    cliHint: { compile: 'yamllint config.yaml' },
    starterTemplate: `app:\n  name: mashos-service\n  port: 3000\n  env: production\nservices:\n  - name: web\n    replicas: 2\n  - name: worker\n    replicas: 1\n`,
    testTemplate: `name: CI\non:\n  push:\n    branches: [main]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm test\n`,
    snippets: [
      { label: 'Workflow Job', description: 'CI step template', code: 'jobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm run build\n' }
    ]
  },
  {
    id: 'toml',
    name: 'TOML',
    shortName: 'TOML',
    category: 'Config & Docs',
    extensions: ['toml'],
    filenames: ['Cargo.toml', 'pyproject.toml'],
    aliases: ['toml'],
    comment: { line: '#' },
    indentWidth: 2,
    executionMode: 'data-preview',
    runtimeBadge: 'TOML Preview & Check',
    canMinify: false,
    canFormat: true,
    cliHint: { compile: 'Validate with taplo check config.toml' },
    starterTemplate: `[package]\nname = "mashos-tool"\nversion = "0.1.0"\nedition = "2021"\n\n[settings]\ndebug = false\nretries = 3\n`,
    testTemplate: `[tool.pytest.ini_options]\ntestpaths = ["tests"]\naddopts = "-v"\n`,
    snippets: [
      { label: 'Table Section', description: 'TOML section header', code: '[server]\nhost = "127.0.0.1"\nport = 8080\n' }
    ]
  },
  {
    id: 'xml',
    name: 'XML',
    shortName: 'XML',
    category: 'Config & Docs',
    extensions: ['xml', 'plist', 'xsd'],
    aliases: ['xml'],
    comment: { block: ['<!--', '-->'] },
    indentWidth: 2,
    executionMode: 'web-preview',
    runtimeBadge: 'XML Validator & View',
    canMinify: true,
    canFormat: true,
    cliHint: { compile: 'xmllint --noout file.xml' },
    starterTemplate: `<?xml version="1.0" encoding="UTF-8"?>\n<catalog>\n  <item id="1">\n    <name>MashOS Studio</name>\n    <category>Developer Tools</category>\n  </item>\n</catalog>\n`,
    testTemplate: `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="core" tests="1" failures="0">\n  <testcase name="valid_xml" />\n</testsuite>\n`,
    snippets: [
      { label: 'XML Declaration', description: 'UTF-8 XML root', code: '<?xml version="1.0" encoding="UTF-8"?>\n<root>\n  <entry key="example">value</entry>\n</root>\n' }
    ]
  },
  {
    id: 'ini',
    name: 'INI / ENV',
    shortName: 'INI',
    category: 'Config & Docs',
    extensions: ['ini', 'cfg', 'conf', 'env'],
    filenames: ['.env', '.env.example', '.gitignore', '.editorconfig'],
    aliases: ['ini', 'env', 'dotenv', 'conf'],
    comment: { line: '#' },
    indentWidth: 2,
    executionMode: 'data-preview',
    runtimeBadge: 'Key/Value Preview',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'Validates section headers and key=value syntax' },
    starterTemplate: `# Application configuration\n[server]\nhost = 127.0.0.1\nport = 3000\n\n[logging]\nlevel = info\n`,
    testTemplate: `APP_ENV=development\nPORT=3000\nLOG_LEVEL=debug\n`,
    snippets: [
      { label: 'Section Block', description: 'INI config section', code: '[database]\nhost = localhost\nport = 5432\n' }
    ]
  },
  {
    id: 'markdown',
    name: 'Markdown',
    shortName: 'MD',
    category: 'Config & Docs',
    extensions: ['md', 'markdown', 'mdx'],
    aliases: ['markdown', 'md', 'mdx'],
    comment: { block: ['<!--', '-->'] },
    indentWidth: 2,
    executionMode: 'data-preview',
    runtimeBadge: 'Live Doc Preview',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'Renders formatted Markdown in Live Preview' },
    starterTemplate: `# Project Title\n\nShort summary of what this project does.\n\n## Features\n- Multi-language syntax tools\n- Formatting and validation\n- Live sandboxed preview\n\n\`\`\`js\nconsole.log("Hello Markdown!");\n\`\`\`\n`,
    testTemplate: `# Checklist\n- [x] Heading renders\n- [x] Inline \`code\` renders\n- [x] List items render\n`,
    snippets: [
      { label: 'Code Fence', description: 'Fenced code block', code: '```python\nprint("Hello")\n```\n' },
      { label: 'Section Block', description: 'H2 heading + bullets', code: '## Overview\n- Point one\n- Point two\n' }
    ]
  },
  {
    id: 'text',
    name: 'Plain Text',
    shortName: 'Text',
    category: 'Config & Docs',
    extensions: ['txt', 'log'],
    aliases: ['text', 'txt', 'plain'],
    comment: {},
    indentWidth: 2,
    executionMode: 'syntax-only',
    runtimeBadge: 'Document Stats',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'Shows word, line, and byte statistics' },
    starterTemplate: `Notes\n=====\nWrite plain text, logs, or outlines here.\n`,
    testTemplate: `Sample document line 1\nSample document line 2\n`,
    snippets: []
  },

  // ── Shell & DevOps ────────────────────────────────────────────────────────
  {
    id: 'shell',
    name: 'Shell / Bash',
    shortName: 'Bash',
    category: 'Shell & DevOps',
    extensions: ['sh', 'bash', 'zsh'],
    filenames: ['Makefile', 'makefile'],
    aliases: ['shell', 'bash', 'sh', 'zsh'],
    comment: { line: '#' },
    indentWidth: 2,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { compile: 'bash -n script.sh && shellcheck script.sh', run: 'bash script.sh' },
    starterTemplate: `#!/usr/bin/env bash\nset -euo pipefail\n\nAPP_NAME="MashOS"\necho "Building $APP_NAME..."\n\nif [ -n "$APP_NAME" ]; then\n  echo "Ready!"\nfi\n`,
    testTemplate: `#!/usr/bin/env bash\nset -euo pipefail\n\nresult=$((2 + 3))\nif [ "$result" -eq 5 ]; then\n  echo "PASS: arithmetic check"\nelse\n  echo "FAIL: expected 5, got $result"\n  exit 1\nfi\n`,
    snippets: [
      { label: 'Strict Header', description: 'Safe Bash preamble', code: '#!/usr/bin/env bash\nset -euo pipefail\n' },
      { label: 'If Check', description: 'Conditional block', code: 'if [ -f "$FILE" ]; then\n  echo "Found $FILE"\nelse\n  echo "Missing $FILE"\nfi\n' }
    ]
  },
  {
    id: 'powershell',
    name: 'PowerShell',
    shortName: 'PS1',
    category: 'Shell & DevOps',
    extensions: ['ps1', 'psm1'],
    aliases: ['powershell', 'ps1', 'pwsh'],
    comment: { line: '#', block: ['<#', '#>'] },
    indentWidth: 4,
    executionMode: 'syntax-only',
    runtimeBadge: 'Syntax Check',
    canMinify: false,
    canFormat: true,
    cliHint: { run: 'pwsh ./script.ps1', test: 'Invoke-Pester' },
    starterTemplate: `$AppName = "MashOS"\nWrite-Host "Hello from PowerShell, $AppName!"\n`,
    testTemplate: `Describe "Math" {\n    It "adds numbers" {\n        (2 + 3) | Should -Be 5\n    }\n}\n`,
    snippets: [
      { label: 'Function', description: 'PowerShell cmdlet-style fn', code: 'function Get-Greeting {\n    param([string]$Name = "World")\n    return "Hello, $Name!"\n}\n' }
    ]
  },
  {
    id: 'dockerfile',
    name: 'Dockerfile',
    shortName: 'Docker',
    category: 'Shell & DevOps',
    extensions: ['dockerfile'],
    filenames: ['Dockerfile', 'Containerfile'],
    aliases: ['dockerfile', 'docker'],
    comment: { line: '#' },
    indentWidth: 2,
    executionMode: 'syntax-only',
    runtimeBadge: 'Dockerfile Check',
    canMinify: false,
    canFormat: true,
    cliHint: { compile: 'docker build -t my-app .', run: 'docker run --rm -p 3000:3000 my-app' },
    starterTemplate: `FROM node:22-alpine\nWORKDIR /app\nCOPY package*.json ./\nRUN npm ci --omit=dev\nCOPY . .\nEXPOSE 3000\nCMD ["npm", "start"]\n`,
    testTemplate: `FROM alpine:3.20\nRUN echo "Container build check OK"\nCMD ["sh", "-c", "echo Ready"]\n`,
    snippets: [
      { label: 'Multi-Stage Node', description: 'Builder + slim runtime', code: 'FROM node:22-alpine AS build\nWORKDIR /app\nCOPY . .\nRUN npm ci && npm run build\n\nFROM node:22-alpine\nWORKDIR /app\nCOPY --from=build /app/dist ./dist\nCMD ["node", "dist/server.js"]\n' }
    ]
  }
];

const BY_ID = new Map<string, LanguageDefinition>();
const BY_ALIAS = new Map<string, LanguageDefinition>();
const BY_EXT = new Map<string, LanguageDefinition>();
const BY_FILENAME = new Map<string, LanguageDefinition>();

for (const lang of LANGUAGE_REGISTRY) {
  BY_ID.set(lang.id, lang);
  BY_ALIAS.set(lang.id, lang);
  for (const alias of lang.aliases || []) {
    BY_ALIAS.set(alias.toLowerCase(), lang);
  }
  for (const ext of lang.extensions) {
    BY_EXT.set(ext.toLowerCase(), lang);
  }
  for (const fn of lang.filenames || []) {
    BY_FILENAME.set(fn.toLowerCase(), lang);
  }
}

export function getLanguageDef(langOrAlias: string): LanguageDefinition {
  const key = (langOrAlias || '').trim().toLowerCase();
  return BY_ID.get(key) || BY_ALIAS.get(key) || BY_EXT.get(key) || BY_ID.get('text')!;
}

export function normalizeLanguageId(langOrAlias: string): string {
  return getLanguageDef(langOrAlias).id;
}

export function detectLanguageFromFilename(filename: string): string {
  const base = (filename || '').split(/[\\/]/).pop()?.trim() || '';
  if (!base) return 'text';
  const lower = base.toLowerCase();

  const exact = BY_FILENAME.get(lower);
  if (exact) return exact.id;

  if (lower.startsWith('dockerfile.')) return 'dockerfile';
  if (lower.startsWith('.env')) return 'ini';

  const dot = lower.lastIndexOf('.');
  if (dot >= 0 && dot < lower.length - 1) {
    const ext = lower.slice(dot + 1);
    const byExt = BY_EXT.get(ext);
    if (byExt) return byExt.id;
  }
  return 'text';
}

export function getPrimaryExtension(langOrAlias: string): string {
  const def = getLanguageDef(langOrAlias);
  return def.extensions[0] || 'txt';
}

export function getLanguagesGroupedByCategory(): Array<{
  category: LanguageCategory;
  languages: LanguageDefinition[];
}> {
  return LANGUAGE_CATEGORY_ORDER.map((category) => ({
    category,
    languages: LANGUAGE_REGISTRY.filter((l) => l.category === category)
  })).filter((g) => g.languages.length > 0);
}
