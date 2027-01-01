// MashOS Advanced Shell Engine
// Implements a pipeline-enabled Unix-like CLI runtime with stream piping (|) and redirection (>, >>)

import { filesystem } from './filesystem.ts';
import { processManager } from './processManager.ts';
import { openFileInApp } from './fileAssociations.ts';
import { runPythonScript, runPythonTests } from './pythonRunner.ts';
import { isInternalViewerApp } from './hiddenApps.ts';
import { evaluateMathExpression } from './utils.ts';

export interface CommandContext {
  stdin: string;
  args: string[];
  currentDir: string;
  env: Record<string, string>;
}

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  newDir?: string;
}

export class ShellEngine {
  private env: Record<string, string> = {
    USER: 'user',
    HOSTNAME: 'mashos',
    SHELL: '/bin/mashsh',
    TERM: 'xterm-256color',
    OS: 'MashOS 1.8.0-cloud',
    PATH: '/bin:/usr/bin'
  };

  private commandHistory: string[] = [];

  constructor() {
    const user = (window as any).currentUserAccount?.username;
    if (user) {
      this.env.USER = user;
    }
  }

  public getHistory(): string[] {
    return [...this.commandHistory];
  }

  public getEnv(): Record<string, string> {
    return { ...this.env };
  }

  /**
   * Executes a command string, supporting pipelines and redirects.
   * e.g. "cat Welcome.txt | grep MashOS | wc -l > line_count.txt"
   */
  public async execute(rawLine: string, currentDir: string): Promise<{ output: string; error?: string; newDir?: string }> {
    const trimmed = rawLine.trim();
    if (!trimmed) return { output: '' };

    this.commandHistory.push(trimmed);

    // 1. Check for output redirection (> or >>)
    let commandPipeline = trimmed;
    let redirectFile: string | null = null;
    let appendRedirect = false;

    if (commandPipeline.includes('>>')) {
      const parts = commandPipeline.split('>>');
      commandPipeline = parts[0].trim();
      redirectFile = parts[1].trim();
      appendRedirect = true;
    } else if (commandPipeline.includes('>')) {
      const parts = commandPipeline.split('>');
      commandPipeline = parts[0].trim();
      redirectFile = parts[1].trim();
      appendRedirect = false;
    }

    // 2. Split pipeline into sequential stages
    const stages = commandPipeline.split('|').map(s => s.trim()).filter(Boolean);
    if (stages.length === 0) return { output: '' };

    let currentInput = '';
    let lastResult: CommandResult = { stdout: '', stderr: '', exitCode: 0 };
    let workingDir = currentDir;

    for (let i = 0; i < stages.length; i++) {
      const stageStr = this.expandVariables(stages[i], workingDir);
      const tokens = this.tokenize(stageStr);
      if (tokens.length === 0) continue;

      const cmd = tokens[0].toLowerCase();
      const args = tokens.slice(1);

      const ctx: CommandContext = {
        stdin: currentInput,
        args,
        currentDir: workingDir,
        env: this.env
      };

      lastResult = await this.runSingleCommand(cmd, ctx);
      if (lastResult.newDir) {
        workingDir = lastResult.newDir;
      }

      if (lastResult.exitCode !== 0 && lastResult.stderr) {
        return {
          output: lastResult.stdout,
          error: lastResult.stderr,
          newDir: workingDir
        };
      }

      // Output of this stage becomes stdin of next stage
      currentInput = lastResult.stdout;
    }

    // 3. Handle redirection if specified
    if (redirectFile) {
      try {
        const targetPath = this.resolvePath(workingDir, redirectFile);
        const existing = filesystem.getNode(targetPath);

        let finalContent = lastResult.stdout;
        if (appendRedirect && existing && existing.type === 'file') {
          const existingText = await filesystem.ensureFileContent(targetPath);
          finalContent = existingText + (existingText.endsWith('\n') ? '' : '\n') + lastResult.stdout;
        }

        const parentPath = targetPath.includes('/') ? targetPath.substring(0, targetPath.lastIndexOf('/')) : workingDir;
        const fileName = targetPath.includes('/') ? targetPath.substring(targetPath.lastIndexOf('/') + 1) : targetPath;

        const parentNode = filesystem.getNode(parentPath);
        if (parentNode && parentNode.type === 'dir') {
          if (existing && existing.type === 'file') {
            filesystem.writeFile(targetPath, finalContent, existing.mime || 'text/plain');
          } else {
            filesystem.createFile(parentPath, fileName, finalContent);
          }
          return { output: `[Wrote ${finalContent.length} bytes to ${targetPath}]`, newDir: workingDir };
        } else {
          return { output: '', error: `Cannot redirect: directory '${parentPath}' not found`, newDir: workingDir };
        }
      } catch (err: any) {
        return { output: '', error: `Redirect failed: ${err.message}`, newDir: workingDir };
      }
    }

    return {
      output: lastResult.stdout,
      error: lastResult.stderr || undefined,
      newDir: workingDir
    };
  }

  private expandVariables(str: string, currentDir: string): string {
    const dynamicEnv: Record<string, string> = {
      ...this.env,
      PWD: `/mashos/${currentDir}`
    };

    return str.replace(/\$([a-zA-Z0-9_]+)/g, (_, name) => {
      return dynamicEnv[name] || '';
    });
  }

  private tokenize(str: string): string[] {
    const tokens: string[] = [];
    let current = '';
    let inQuotes: '"' | "'" | null = null;

    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      if (inQuotes) {
        if (c === inQuotes) {
          inQuotes = null;
        } else {
          current += c;
        }
      } else if (c === '"' || c === "'") {
        inQuotes = c;
      } else if (/\s/.test(c)) {
        if (current.length > 0) {
          tokens.push(current);
          current = '';
        }
      } else {
        current += c;
      }
    }

    if (current.length > 0) {
      tokens.push(current);
    }
    return tokens;
  }

  private resolvePath(currentDir: string, inputPath: string): string {
    if (!inputPath || inputPath === '.') return currentDir;
    if (inputPath === '~' || inputPath === '/home' || inputPath === 'home') return 'Home';

    let parts = inputPath.startsWith('/')
      ? inputPath.replace(/^\/+/, '').split('/')
      : `${currentDir}/${inputPath}`.split('/');

    const resolved: string[] = [];
    for (const p of parts) {
      if (!p || p === '.') continue;
      if (p === '..') {
        resolved.pop();
      } else {
        resolved.push(p);
      }
    }
    return resolved.join('/') || 'Home';
  }

  private async runSingleCommand(cmd: string, ctx: CommandContext): Promise<CommandResult> {
    const { args, stdin, currentDir } = ctx;

    switch (cmd) {
      case 'help': {
        const helpText = `
MashShell v1.8.0 - Command Reference & Pipeline Support
══════════════════════════════════════════════════════════════════
Core Navigation & Files:
  ls [-l, -a, -la] [dir]    List directory contents
  cd <dir>                  Change directory (cd .. or cd Documents)
  pwd                       Print working directory
  cat [file...]             Concatenate and print file contents
  mkdir <dir>               Create directory
  touch <file>              Create empty file or update timestamp
  rm [-r] <file|dir>        Remove file or directory
  cp <src> <dest>           Copy file
  mv <src> <dest>           Move / rename file
  tree [dir]                Render directory structure in ASCII tree
  find <query>              Search for files matching query

Pipelines & Text Processing:
  grep [-i, -v] <pattern>   Filter lines matching regex or query
  wc [-l, -w, -c]           Count lines, words, or characters
  head [-n <num>]           Output first N lines of stream
  tail [-n <num>]           Output last N lines of stream
  sort [-r, -n]             Sort stream alphabetically or reverse
  uniq                      Filter out duplicate consecutive lines
  echo [text...]            Print text (supports $VAR expansions)

Pipelines & Redirection:
  cmd1 | cmd2               Stream stdout of cmd1 as stdin to cmd2
  cmd > file                Redirect stdout to overwrite file
  cmd >> file               Redirect stdout to append to file

Operating System Utilities:
  ps                        List active system & user processes
  kill <pid>                Terminate process by Process ID
  uptime                    Show MashOS kernel and session uptime
  whoami                    Display current logged-in user
  date                      Display current date and time
  uname [-a]                Print kernel and environment architecture
  calc <expr>               Evaluate math expression (e.g. calc 24 * 60)
  export KEY=VAL            Set environment variable
  env                       List environment variables
  history                   Show command history
  python <file.py>          Execute Python script or inline code (-c)
  pytest [file.py]          Run unit tests & assertions on Python files
  unittest [file.py]        Run unittest test cases
  open <app|file>           Open app or view file in GUI
  clear                     Clear terminal window
`;
        return { stdout: helpText.trim(), stderr: '', exitCode: 0 };
      }

      case 'pwd': {
        return { stdout: `/mashos/${currentDir}`, stderr: '', exitCode: 0 };
      }

      case 'clear': {
        return { stdout: '__CLEAR__', stderr: '', exitCode: 0 };
      }

      case 'cd': {
        const target = args[0] || 'Home';
        const newPath = this.resolvePath(currentDir, target);
        const node = filesystem.getNode(newPath);
        if (!node) {
          return { stdout: '', stderr: `cd: no such file or directory: ${target}`, exitCode: 1 };
        }
        if (node.type !== 'dir') {
          return { stdout: '', stderr: `cd: not a directory: ${target}`, exitCode: 1 };
        }
        return { stdout: '', stderr: '', exitCode: 0, newDir: newPath };
      }

      case 'ls': {
        const showAll = args.includes('-a') || args.includes('-la') || args.includes('-al');
        const showLong = args.includes('-l') || args.includes('-la') || args.includes('-al');
        const targetArg = args.find(a => !a.startsWith('-')) || currentDir;
        const targetPath = this.resolvePath(currentDir, targetArg);

        const node = filesystem.getNode(targetPath);
        if (!node) {
          return { stdout: '', stderr: `ls: cannot access '${targetArg}': No such file or directory`, exitCode: 1 };
        }

        if (node.type === 'file') {
          return { stdout: node.name, stderr: '', exitCode: 0 };
        }

        const entries = Object.entries(node.children || {}).sort(([a], [b]) => a.localeCompare(b));
        const lines: string[] = [];

        if (showAll && showLong) {
          lines.push(`drwxr-xr-x 2 ${this.env.USER} users 4096 .`);
          lines.push(`drwxr-xr-x 4 ${this.env.USER} users 4096 ..`);
        }

        for (const [name, child] of entries) {
          if (!showAll && name.startsWith('.')) continue;

          if (showLong) {
            const isDir = child.type === 'dir';
            const perm = isDir ? 'drwxr-xr-x' : '-rw-r--r--';
            const byteSize = isDir ? 4096 : ((child as any).size || (child as any).content?.length || 0);
            const sizeStr = byteSize.toString().padStart(6, ' ');
            const date = new Date(child.modified || Date.now()).toLocaleDateString('en-US', { month: 'short', day: '2-digit' });
            lines.push(`${perm} 1 ${this.env.USER} users ${sizeStr} ${date} ${name}${isDir ? '/' : ''}`);
          } else {
            lines.push(child.type === 'dir' ? `${name}/` : name);
          }
        }

        return { stdout: lines.join(showLong ? '\n' : '  '), stderr: '', exitCode: 0 };
      }

      case 'cat': {
        let content = '';
        if (args.length === 0) {
          content = stdin;
        } else {
          const contents: string[] = [];
          for (const arg of args) {
            const path = this.resolvePath(currentDir, arg);
            const node = filesystem.getNode(path);
            if (!node) {
              return { stdout: '', stderr: `cat: ${arg}: No such file or directory`, exitCode: 1 };
            }
            if (node.type === 'dir') {
              return { stdout: '', stderr: `cat: ${arg}: Is a directory`, exitCode: 1 };
            }
            contents.push(await filesystem.ensureFileContent(path));
          }
          content = contents.join('\n');
        }
        return { stdout: content, stderr: '', exitCode: 0 };
      }

      case 'echo': {
        return { stdout: args.join(' '), stderr: '', exitCode: 0 };
      }

      case 'grep': {
        let invert = false;
        let caseInsensitive = false;
        const cleanedArgs: string[] = [];

        for (const a of args) {
          if (a === '-v') invert = true;
          else if (a === '-i') caseInsensitive = true;
          else if (a === '-iv' || a === '-vi') { invert = true; caseInsensitive = true; }
          else cleanedArgs.push(a);
        }

        const pattern = cleanedArgs[0] || '';
        const fileTarget = cleanedArgs[1];

        let sourceText = stdin;
        if (fileTarget) {
          const path = this.resolvePath(currentDir, fileTarget);
          const node = filesystem.getNode(path);
          if (!node || node.type !== 'file') {
            return { stdout: '', stderr: `grep: ${fileTarget}: No such file`, exitCode: 1 };
          }
          sourceText = await filesystem.ensureFileContent(path);
        }

        if (!pattern) {
          return { stdout: sourceText, stderr: '', exitCode: 0 };
        }

        const lines = sourceText.split('\n');
        let regex: RegExp;
        try {
          regex = new RegExp(pattern, caseInsensitive ? 'i' : '');
        } catch (err: any) {
          return { stdout: '', stderr: `grep: invalid regular expression '${pattern}': ${err?.message || 'syntax error'}`, exitCode: 2 };
        }
        const matched = lines.filter(l => invert ? !regex.test(l) : regex.test(l));

        return { stdout: matched.join('\n'), stderr: '', exitCode: 0 };
      }

      case 'wc': {
        let countLines = false;
        let countWords = false;
        let countChars = false;
        const fileArgs: string[] = [];

        for (const a of args) {
          if (a === '-l') countLines = true;
          else if (a === '-w') countWords = true;
          else if (a === '-c') countChars = true;
          else fileArgs.push(a);
        }

        if (!countLines && !countWords && !countChars) {
          countLines = true;
          countWords = true;
          countChars = true;
        }

        let text = stdin;
        let label = '';
        if (fileArgs.length > 0) {
          const path = this.resolvePath(currentDir, fileArgs[0]);
          const node = filesystem.getNode(path);
          if (!node || node.type !== 'file') {
            return { stdout: '', stderr: `wc: ${fileArgs[0]}: No such file`, exitCode: 1 };
          }
          text = await filesystem.ensureFileContent(path);
          label = ` ${fileArgs[0]}`;
        }

        const lCount = text ? text.split('\n').length : 0;
        const wCount = text ? text.trim().split(/\s+/).filter(Boolean).length : 0;
        const cCount = text.length;

        const results: string[] = [];
        if (countLines) results.push(lCount.toString());
        if (countWords) results.push(wCount.toString());
        if (countChars) results.push(cCount.toString());

        return { stdout: `${results.join('    ')}${label}`, stderr: '', exitCode: 0 };
      }

      case 'head': {
        let count = 10;
        const fileArgs: string[] = [];
        for (let i = 0; i < args.length; i++) {
          if (args[i] === '-n' && args[i + 1]) {
            count = parseInt(args[i + 1], 10) || 10;
            i++;
          } else {
            fileArgs.push(args[i]);
          }
        }

        let text = stdin;
        if (fileArgs[0]) {
          const path = this.resolvePath(currentDir, fileArgs[0]);
          const node = filesystem.getNode(path);
          if (!node || node.type !== 'file') {
            return { stdout: '', stderr: `head: cannot open '${fileArgs[0]}'`, exitCode: 1 };
          }
          text = await filesystem.ensureFileContent(path);
        }

        const lines = text.split('\n').slice(0, count);
        return { stdout: lines.join('\n'), stderr: '', exitCode: 0 };
      }

      case 'tail': {
        let count = 10;
        const fileArgs: string[] = [];
        for (let i = 0; i < args.length; i++) {
          if (args[i] === '-n' && args[i + 1]) {
            count = parseInt(args[i + 1], 10) || 10;
            i++;
          } else {
            fileArgs.push(args[i]);
          }
        }

        let text = stdin;
        if (fileArgs[0]) {
          const path = this.resolvePath(currentDir, fileArgs[0]);
          const node = filesystem.getNode(path);
          if (!node || node.type !== 'file') {
            return { stdout: '', stderr: `tail: cannot open '${fileArgs[0]}'`, exitCode: 1 };
          }
          text = await filesystem.ensureFileContent(path);
        }

        const lines = text.split('\n');
        const sliced = lines.slice(Math.max(0, lines.length - count));
        return { stdout: sliced.join('\n'), stderr: '', exitCode: 0 };
      }

      case 'sort': {
        const reverse = args.includes('-r');
        const numeric = args.includes('-n');
        const fileTarget = args.find(a => !a.startsWith('-'));

        let text = stdin;
        if (fileTarget) {
          const path = this.resolvePath(currentDir, fileTarget);
          const node = filesystem.getNode(path);
          if (!node || node.type !== 'file') {
            return { stdout: '', stderr: `sort: cannot open '${fileTarget}'`, exitCode: 1 };
          }
          text = await filesystem.ensureFileContent(path);
        }

        const lines = text.split('\n');
        lines.sort((a, b) => {
          if (numeric) {
            const na = parseFloat(a) || 0;
            const nb = parseFloat(b) || 0;
            return na - nb;
          }
          return a.localeCompare(b);
        });

        if (reverse) lines.reverse();
        return { stdout: lines.join('\n'), stderr: '', exitCode: 0 };
      }

      case 'uniq': {
        const lines = stdin.split('\n');
        const filtered: string[] = [];
        for (let i = 0; i < lines.length; i++) {
          if (i === 0 || lines[i] !== lines[i - 1]) {
            filtered.push(lines[i]);
          }
        }
        return { stdout: filtered.join('\n'), stderr: '', exitCode: 0 };
      }

      case 'ps': {
        const procs = processManager.getProcesses();
        const header = "PID    NAME                     CPU%    MEM(MB)  STATE       THREADS";
        const rows = procs.map(p => {
          const pid = p.pid.toString().padEnd(6, ' ');
          const name = p.name.padEnd(24, ' ');
          const cpu = p.cpuPercent.toFixed(1).padStart(5, ' ');
          const mem = p.memoryMb.toString().padStart(7, ' ');
          const state = p.state.padEnd(11, ' ');
          const threads = p.threads.toString().padStart(7, ' ');
          return `${pid} ${name} ${cpu}% ${mem}MB  ${state} ${threads}`;
        });
        return { stdout: [header, ...rows].join('\n'), stderr: '', exitCode: 0 };
      }

      case 'kill': {
        const pid = parseInt(args[0], 10);
        if (isNaN(pid)) {
          return { stdout: '', stderr: 'kill: missing or invalid PID', exitCode: 1 };
        }
        const success = processManager.killProcess(pid);
        if (!success) {
          return { stdout: '', stderr: `kill: failed to terminate process ${pid} (protected or not found)`, exitCode: 1 };
        }
        return { stdout: `[Process ${pid} terminated]`, stderr: '', exitCode: 0 };
      }

      case 'uptime': {
        const metrics = processManager.getMetrics();
        const s = metrics.uptimeSeconds;
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const sec = s % 60;
        return {
          stdout: `MashOS up ${h}h ${m}m ${sec}s, ${metrics.activeProcesses} processes active, CPU load: ${metrics.cpuUsage}%, RAM: ${metrics.memoryUsedMb}MB / ${metrics.memoryTotalMb}MB`,
          stderr: '',
          exitCode: 0
        };
      }

      case 'whoami': {
        return { stdout: this.env.USER, stderr: '', exitCode: 0 };
      }

      case 'date': {
        return { stdout: new Date().toString(), stderr: '', exitCode: 0 };
      }

      case 'uname': {
        if (args.includes('-a')) {
          return {
            stdout: `MashOS 1.8.0-cloud #1 SMP PREEMPT 2026 x86_64 Browser/V8 GNU/Linux`,
            stderr: '',
            exitCode: 0
          };
        }
        return { stdout: 'MashOS', stderr: '', exitCode: 0 };
      }

      case 'mkdir': {
        if (!args[0]) return { stdout: '', stderr: 'mkdir: missing operand', exitCode: 1 };
        for (const dirName of args) {
          const success = filesystem.createDirectory(currentDir, dirName);
          if (!success) {
            return { stdout: '', stderr: `mkdir: cannot create directory '${dirName}': file exists or invalid path`, exitCode: 1 };
          }
        }
        return { stdout: '', stderr: '', exitCode: 0 };
      }

      case 'touch': {
        if (!args[0]) return { stdout: '', stderr: 'touch: missing file operand', exitCode: 1 };
        for (const fileName of args) {
          const existing = filesystem.getNode(this.resolvePath(currentDir, fileName));
          if (!existing) {
            filesystem.createFile(currentDir, fileName, '');
          }
        }
        return { stdout: '', stderr: '', exitCode: 0 };
      }

      case 'rm': {
        const recursive = args.includes('-r') || args.includes('-rf') || args.includes('-fr');
        const targets = args.filter(a => !a.startsWith('-'));
        if (targets.length === 0) return { stdout: '', stderr: 'rm: missing operand', exitCode: 1 };

        for (const t of targets) {
          const full = this.resolvePath(currentDir, t);
          const node = filesystem.getNode(full);
          if (!node) {
            return { stdout: '', stderr: `rm: cannot remove '${t}': No such file or directory`, exitCode: 1 };
          }
          if (node.type === 'dir' && !recursive) {
            return { stdout: '', stderr: `rm: cannot remove '${t}': Is a directory (use -r)`, exitCode: 1 };
          }
          filesystem.deleteNode(full);
        }
        return { stdout: '', stderr: '', exitCode: 0 };
      }

      case 'cp': {
        if (args.length < 2) return { stdout: '', stderr: 'cp: missing destination file operand', exitCode: 1 };
        const src = this.resolvePath(currentDir, args[0]);
        const dst = this.resolvePath(currentDir, args[1]);
        const node = filesystem.getNode(src);
        if (!node) return { stdout: '', stderr: `cp: cannot stat '${args[0]}': No such file or directory`, exitCode: 1 };
        if (node.type === 'dir') {
          return { stdout: '', stderr: `cp: -r not supported; '${args[0]}' is a directory`, exitCode: 1 };
        }
        const dstNode = filesystem.getNode(dst);
        const targetFilePath = (dstNode && dstNode.type === 'dir') ? `${dst}/${node.name}` : dst;
        const srcContent = await filesystem.ensureFileContent(src);
        const ok = filesystem.writeFile(targetFilePath, srcContent, node.mime || 'text/plain');
        if (!ok) return { stdout: '', stderr: `cp: cannot create regular file '${args[1]}': No such directory`, exitCode: 1 };
        return { stdout: '', stderr: '', exitCode: 0 };
      }

      case 'mv': {
        if (args.length < 2) return { stdout: '', stderr: 'mv: missing destination file operand', exitCode: 1 };
        const src = this.resolvePath(currentDir, args[0]);
        const dst = this.resolvePath(currentDir, args[1]);
        const node = filesystem.getNode(src);
        if (!node) return { stdout: '', stderr: `mv: cannot stat '${args[0]}': No such file or directory`, exitCode: 1 };

        const dstNode = filesystem.getNode(dst);
        if (node.type === 'dir') {
          if (dstNode && dstNode.type === 'dir') {
            if (!filesystem.move(src, dst)) {
              return { stdout: '', stderr: `mv: cannot move directory '${args[0]}'`, exitCode: 1 };
            }
            return { stdout: '', stderr: '', exitCode: 0 };
          }
          return { stdout: '', stderr: `mv: cannot move directory to non-directory '${args[1]}'`, exitCode: 1 };
        }

        if (dstNode && dstNode.type === 'dir') {
          if (!filesystem.move(src, dst)) {
            return { stdout: '', stderr: `mv: cannot move '${args[0]}' to '${args[1]}'`, exitCode: 1 };
          }
          return { stdout: '', stderr: '', exitCode: 0 };
        }

        const srcContent = await filesystem.ensureFileContent(src);
        const ok = filesystem.writeFile(dst, srcContent, node.mime || 'text/plain');
        if (!ok) return { stdout: '', stderr: `mv: cannot move '${args[0]}' to '${args[1]}': Invalid destination`, exitCode: 1 };
        filesystem.deleteItem(src, false);
        return { stdout: '', stderr: '', exitCode: 0 };
      }

      case 'tree': {
        const target = args[0] ? this.resolvePath(currentDir, args[0]) : currentDir;
        const root = filesystem.getNode(target);
        if (!root) return { stdout: '', stderr: `tree: '${target}': No such directory`, exitCode: 1 };

        const lines: string[] = [target];
        const buildTree = (node: any, prefix: string) => {
          if (node.type !== 'dir') return;
          const entries = Object.entries(node.children || {});
          entries.forEach(([name, child]: [string, any], idx) => {
            const isLast = idx === entries.length - 1;
            const branch = isLast ? '└── ' : '├── ';
            lines.push(`${prefix}${branch}${name}${child.type === 'dir' ? '/' : ''}`);
            if (child.type === 'dir') {
              buildTree(child, prefix + (isLast ? '    ' : '│   '));
            }
          });
        };
        buildTree(root, '');
        return { stdout: lines.join('\n'), stderr: '', exitCode: 0 };
      }

      case 'find': {
        const query = (args[0] || '').toLowerCase();
        const matches: string[] = [];
        const search = (node: any, path: string) => {
          if (node.type === 'dir') {
            for (const [name, child] of Object.entries(node.children || {})) {
              const full = `${path}/${name}`;
              if (!query || name.toLowerCase().includes(query)) {
                matches.push(full);
              }
              search(child, full);
            }
          }
        };
        const root = filesystem.getNode('Home');
        if (root) search(root, 'Home');
        return { stdout: matches.join('\n'), stderr: '', exitCode: 0 };
      }

      case 'calc': {
        const expr = args.join(' ');
        if (!expr) return { stdout: '', stderr: 'calc: missing mathematical expression', exitCode: 1 };
        try {
          const result = evaluateMathExpression(expr);
          return { stdout: `${result}`, stderr: '', exitCode: 0 };
        } catch (err: any) {
          return { stdout: '', stderr: `calc: ${err?.message || 'syntax error'} in expression '${expr}'`, exitCode: 1 };
        }
      }

      case 'open': {
        if (!args[0]) return { stdout: '', stderr: 'open: specify app name or file path', exitCode: 1 };
        const target = args[0];
        const core = (window as any).MashCore;
        if (core && core.apps && core.apps.registry[target] && !isInternalViewerApp(target)) {
          core.apps.open(target);
          return { stdout: `Opened application: ${target}`, stderr: '', exitCode: 0 };
        }

        const filePath = this.resolvePath(currentDir, target);
        const node = filesystem.getNode(filePath);
        if (node && node.type === 'file') {
          openFileInApp(filePath);
          return { stdout: `Opened file: ${filePath}`, stderr: '', exitCode: 0 };
        }

        return { stdout: '', stderr: `open: could not find app or file '${target}'`, exitCode: 1 };
      }

      case 'export': {
        if (!args[0]) {
          return { stdout: Object.entries(this.env).map(([k, v]) => `declare -x ${k}="${v}"`).join('\n'), stderr: '', exitCode: 0 };
        }
        for (const item of args) {
          const [k, v] = item.split('=');
          if (k) this.env[k] = v || '';
        }
        return { stdout: '', stderr: '', exitCode: 0 };
      }

      case 'env': {
        return { stdout: Object.entries(this.env).map(([k, v]) => `${k}=${v}`).join('\n'), stderr: '', exitCode: 0 };
      }

      case 'history': {
        return {
          stdout: this.commandHistory.map((cmd, i) => `${(i + 1).toString().padStart(4, ' ')}  ${cmd}`).join('\n'),
          stderr: '',
          exitCode: 0
        };
      }

      case 'wm': {
        const sub = (args[0] || '').toLowerCase();
        const wm = (window as any).MashCore?.wm;
        if (!wm) return { stdout: '', stderr: 'wm: WindowManager not available', exitCode: 1 };

        if (sub === 'tile') {
          wm.tileWindows();
          return { stdout: 'All active windows tiled.', stderr: '', exitCode: 0 };
        } else if (sub === 'minall' || sub === 'minimize-all') {
          wm.minimizeAll();
          return { stdout: 'All windows minimized.', stderr: '', exitCode: 0 };
        } else if (sub === 'restoreall' || sub === 'restore-all') {
          wm.restoreAll();
          return { stdout: 'All windows restored.', stderr: '', exitCode: 0 };
        } else if (sub === 'closeall' || sub === 'close-all') {
          wm.closeAll();
          return { stdout: 'All windows closed.', stderr: '', exitCode: 0 };
        } else if (sub === 'cascade') {
          wm.cascadeWindows();
          return { stdout: 'All windows cascaded.', stderr: '', exitCode: 0 };
        } else if (sub === 'snap' && args[1] && args[2]) {
          const side = args[1].toLowerCase();
          const targetApp = args[2];
          if (side === 'left') wm.snapLeft(targetApp);
          else if (side === 'right') wm.snapRight(targetApp);
          return { stdout: `Snapped ${targetApp} to ${side}.`, stderr: '', exitCode: 0 };
        } else {
          return {
            stdout: 'wm options: tile, minall, restoreall, closeall, cascade, snap <left|right> <appId>',
            stderr: '',
            exitCode: 0
          };
        }
      }

      case 'python':
      case 'python3': {
        if (args.length === 0) {
          return {
            stdout: `Python 3.12 (Pyodide WebAssembly Worker Sandbox)\nType "python <file.py>" to run a script, or "pytest <file.py>" to run unit tests.`,
            stderr: '',
            exitCode: 0
          };
        }

        if (args[0] === '--version' || args[0] === '-V') {
          return { stdout: 'Python 3.12 (MashOS Isolated Browser Worker Sandbox)', stderr: '', exitCode: 0 };
        }

        if (args[0] === '-c' && args[1]) {
          const inlineCode = args.slice(1).join(' ');
          try {
            const data = await runPythonScript(inlineCode, 15000);
            return {
              stdout: data.stdout || '',
              stderr: data.stderr || '',
              exitCode: data.exitCode || 0
            };
          } catch (err: any) {
            return { stdout: '', stderr: `python: ${err.message}`, exitCode: 1 };
          }
        }

        if (args[0] === '-m' && (args[1] === 'unittest' || args[1] === 'pytest')) {
          const explicitFile = args[2];
          let targetFile = explicitFile || 'test_math.py';
          let filePath = this.resolvePath(currentDir, targetFile);
          let node = filesystem.getNode(filePath);
          if ((!node || node.type !== 'file') && !explicitFile && currentDir === 'Home') {
            const desktopCandidate = this.resolvePath(currentDir, 'Desktop/test_math.py');
            const desktopNode = filesystem.getNode(desktopCandidate);
            if (desktopNode && desktopNode.type === 'file') {
              targetFile = 'Desktop/test_math.py';
              filePath = desktopCandidate;
              node = desktopNode;
            }
          }
          if (!node || node.type !== 'file') {
            return { stdout: '', stderr: `python: cannot find test file '${targetFile}'`, exitCode: 1 };
          }
          const testCode = await filesystem.ensureFileContent(filePath);
          return await this.executePytest(testCode, targetFile);
        }

        const targetFile = args[0];
        const filePath = this.resolvePath(currentDir, targetFile);
        const node = filesystem.getNode(filePath);
        if (!node || node.type !== 'file') {
          return { stdout: '', stderr: `python: can't open file '${targetFile}': [Errno 2] No such file or directory`, exitCode: 2 };
        }

        try {
          const pyCode = await filesystem.ensureFileContent(filePath);
          const data = await runPythonScript(pyCode, 15000);
          return {
            stdout: data.stdout || '',
            stderr: data.stderr || '',
            exitCode: data.exitCode || 0
          };
        } catch (err: any) {
          return { stdout: '', stderr: `python: ${err.message}`, exitCode: 1 };
        }
      }

      case 'pytest':
      case 'unittest': {
        const explicitFile = args.find(a => !a.startsWith('-'));
        let targetFile = explicitFile || 'test_math.py';
        let filePath = this.resolvePath(currentDir, targetFile);
        let node = filesystem.getNode(filePath);
        if ((!node || node.type !== 'file') && !explicitFile && currentDir === 'Home') {
          const desktopCandidate = this.resolvePath(currentDir, 'Desktop/test_math.py');
          const desktopNode = filesystem.getNode(desktopCandidate);
          if (desktopNode && desktopNode.type === 'file') {
            targetFile = 'Desktop/test_math.py';
            filePath = desktopCandidate;
            node = desktopNode;
          }
        }
        if (!node || node.type !== 'file') {
          return {
            stdout: '',
            stderr: `pytest: error: file '${targetFile}' not found in current directory. Try 'pytest Desktop/test_math.py'`,
            exitCode: 1
          };
        }
        const testCode = await filesystem.ensureFileContent(filePath);
        return await this.executePytest(testCode, targetFile);
      }

      default:
        return { stdout: '', stderr: `mashsh: command not found: ${cmd}. Type 'help' for available commands.`, exitCode: 127 };
    }
  }

  private async executePytest(code: string, fileName: string): Promise<CommandResult> {
    try {
      const data = await runPythonTests(code, 15000);

      const lines: string[] = [];
      lines.push('============================= test session starts ==============================');
      lines.push('platform linux -- Python 3.12, pytest-7.4.0, unittest-runner');
      lines.push(`rootdir: /mashos/${fileName}`);
      lines.push(`collected ${data.testsRun || 0} items\n`);

      const results = data.results || [];
      const total = Math.max(results.length, 1);
      let idx = 0;

      for (const r of results) {
        idx++;
        const pct = Math.round((idx / total) * 100);
        const pctStr = `[${pct.toString().padStart(3, ' ')}%]`;
        const testLabel = `${fileName}::${r.name}`;
        if (r.status === 'passed') {
          lines.push(`${testLabel.padEnd(58, ' ')} PASSED ${pctStr}`);
        } else if (r.status === 'failed') {
          lines.push(`${testLabel.padEnd(58, ' ')} FAILED ${pctStr}`);
        } else {
          lines.push(`${testLabel.padEnd(58, ' ')} ERROR  ${pctStr}`);
        }
      }

      const failures = results.filter((r: any) => r.status === 'failed' || r.status === 'error');
      if (failures.length > 0) {
        lines.push('\n=================================== FAILURES ===================================');
        for (const f of failures) {
          lines.push(`_______________________________ ${f.name} _______________________________`);
          lines.push(f.error || 'AssertionError or Unhandled Exception');
        }
      }

      if (data.stdout && data.stdout.trim()) {
        lines.push('\n----------------------------- Captured stdout call -----------------------------');
        lines.push(data.stdout.trim());
      }

      if (data.stderr && data.stderr.trim()) {
        lines.push('\n----------------------------- Captured stderr call -----------------------------');
        lines.push(data.stderr.trim());
      }

      const sec = ((data.durationMs || 0) / 1000).toFixed(2);
      const passedCount = data.passed || 0;
      const failedCount = data.failed || 0;
      const errorCount = data.errors || 0;

      const summaryParts: string[] = [];
      if (passedCount > 0) summaryParts.push(`${passedCount} passed`);
      if (failedCount > 0) summaryParts.push(`${failedCount} failed`);
      if (errorCount > 0) summaryParts.push(`${errorCount} errors`);

      lines.push(`\n======================== ${summaryParts.join(', ')} in ${sec}s ========================`);

      return {
        stdout: lines.join('\n'),
        stderr: '',
        exitCode: data.success ? 0 : 1
      };
    } catch (err: any) {
      return {
        stdout: '',
        stderr: `pytest runner error: ${err.message}`,
        exitCode: 1
      };
    }
  }
}

export const shellEngine = new ShellEngine();
(window as any).shellEngine = shellEngine;
