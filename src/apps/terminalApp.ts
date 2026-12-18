// MashOS Terminal Application powered by ShellEngine
import { shellEngine } from '../core/shellEngine.ts';
import { filesystem } from '../core/filesystem.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML } from '../core/utils.ts';
import { isVmSandboxMode } from '../core/vmSandbox.ts';

export const terminalApp: AppDefinition = {
  id: 'terminal',
  name: 'Terminal',
  icon: 'terminal',
  width: '680px',
  height: '420px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-950 font-mono text-xs select-text overflow-hidden" id="mash-term-container">
        <!-- Terminal Header Toolbar -->
        <div class="h-8 bg-slate-900 border-b border-slate-800 px-3 flex items-center justify-between text-slate-400 select-none">
          <div class="flex items-center space-x-2">
            <span class="w-2.5 h-2.5 rounded-full bg-slate-700"></span>
            <span class="text-[11px] font-semibold text-slate-300">bash — mashsh v1.8.0</span>
          </div>
          <div class="flex items-center space-x-2 text-[10px]">
            <span class="text-slate-500">Pipes (|), Redirection (&gt;), Tab completion supported</span>
          </div>
        </div>

        <!-- Scrollable Output Body -->
        <div class="flex-1 p-3.5 overflow-y-auto space-y-2 text-slate-200" id="mash-term-body" onclick="document.getElementById('term-input-field')?.focus()">
          <div class="text-emerald-400 font-bold leading-relaxed">
            MashShell 1.8.0-cloud (x86_64-browser-kernel)<br>
            <span class="text-slate-400 font-normal">Type <span class="text-amber-300 font-mono">help</span> for commands, or chain pipelines like <span class="text-sky-300 font-mono">cat Welcome.txt | grep MashOS | wc -l</span></span>
          </div>
          <div id="term-output-history" class="space-y-1.5"></div>
          
          <!-- Input line -->
          <div class="flex items-center space-x-2 pt-1" id="term-prompt-line">
            <span class="text-sky-400 font-bold shrink-0" id="term-pwd-label">${isVmSandboxMode() ? 'guest@vm' : 'user@mashos'}:~/Home$</span>
            <input type="text" id="term-input-field"
              onkeydown="window.MashShellCtrl.onKeyDown(event, this)"
              autocomplete="off"
              autocorrect="off"
              autocapitalize="off"
              spellcheck="false"
              class="bg-transparent border-none outline-none text-emerald-300 flex-1 font-mono caret-emerald-400 text-xs" autofocus />
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashShellCtrl = {
      currentDir: 'Home',
      history: [] as string[],
      historyIndex: -1,

      async onKeyDown(e: KeyboardEvent, input: HTMLInputElement) {
        if (e.key === 'Enter') {
          const raw = input.value.trim();
          input.value = '';
          if (!raw) return;

          this.history.push(raw);
          this.historyIndex = this.history.length;

          await this.executeCommand(raw);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (this.historyIndex > 0) {
            this.historyIndex--;
            input.value = this.history[this.historyIndex] || '';
          }
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (this.historyIndex < this.history.length - 1) {
            this.historyIndex++;
            input.value = this.history[this.historyIndex] || '';
          } else {
            this.historyIndex = this.history.length;
            input.value = '';
          }
        } else if (e.key === 'Tab') {
          e.preventDefault();
          this.handleTabCompletion(input);
        } else if (e.key === 'c' && e.ctrlKey) {
          // SIGINT Ctrl+C
          input.value = '';
          const historyContainer = document.getElementById('term-output-history');
          if (historyContainer) {
            const line = document.createElement('div');
            line.innerHTML = `<span class="text-rose-400">^C</span>`;
            historyContainer.appendChild(line);
          }
        }
      },

      handleTabCompletion(input: HTMLInputElement) {
        const val = input.value;
        const tokens = val.split(' ');
        const lastToken = tokens[tokens.length - 1] || '';

        if (tokens.length === 1) {
          // Autocomplete commands
          const knownCommands = [
            'help', 'ls', 'cd', 'pwd', 'cat', 'echo', 'grep', 'wc', 'head', 'tail',
            'sort', 'uniq', 'mkdir', 'touch', 'rm', 'cp', 'mv', 'ps', 'kill',
            'uptime', 'date', 'whoami', 'uname', 'tree', 'find', 'calc', 'open', 'clear',
            'python', 'python3', 'pytest', 'unittest'
          ];
          const matches = knownCommands.filter(c => c.startsWith(lastToken));
          if (matches.length === 1) {
            input.value = matches[0] + ' ';
          }
        } else {
          // Autocomplete files in current directory
          const node = filesystem.getNode(this.currentDir);
          if (node && node.type === 'dir') {
            const fileNames = Object.keys(node.children || {});
            const matches = fileNames.filter(f => f.startsWith(lastToken));
            if (matches.length === 1) {
              tokens[tokens.length - 1] = matches[0];
              input.value = tokens.join(' ') + (node.children[matches[0]]?.type === 'dir' ? '/' : ' ');
            }
          }
        }
      },

      async executeCommand(cmdLine: string) {
        const historyContainer = document.getElementById('term-output-history');
        const pwdLabel = document.getElementById('term-pwd-label');
        const body = document.getElementById('mash-term-body');
        if (!historyContainer) return;

        // Render input prompt command
        const promptEl = document.createElement('div');
        promptEl.className = 'flex items-center space-x-1.5';
        promptEl.innerHTML = `<span class="text-sky-400 font-bold">${escapeHTML(pwdLabel?.innerText || 'user@mashos:$')}</span> <span class="text-white font-medium">${escapeHTML(cmdLine)}</span>`;
        historyContainer.appendChild(promptEl);

        const pendingEl = document.createElement('div');
        pendingEl.className = 'text-slate-500 font-mono text-[11px] pl-1 italic';
        const isPythonCmd = /^(python3?|pytest|unittest)\b/.test(cmdLine.trim());
        pendingEl.textContent = isPythonCmd ? 'Running Python sandbox...' : 'Executing...';
        let pendingShown = false;
        const pendingTimer = setTimeout(() => {
          pendingShown = true;
          historyContainer.appendChild(pendingEl);
          if (body) body.scrollTop = body.scrollHeight;
        }, 180);

        let result;
        try {
          result = await shellEngine.execute(cmdLine, this.currentDir);
        } finally {
          clearTimeout(pendingTimer);
          if (pendingShown) pendingEl.remove();
        }

        if (result.newDir) {
          this.currentDir = result.newDir;
          if (pwdLabel) {
            pwdLabel.innerText = `${isVmSandboxMode() ? 'guest@vm' : 'user@mashos'}:~/${result.newDir}$`;
          }
        }

        if (result.output === '__CLEAR__') {
          historyContainer.innerHTML = '';
          return;
        }

        if (result.output) {
          const outEl = document.createElement('div');
          outEl.className = 'text-slate-300 whitespace-pre-wrap font-mono leading-relaxed pl-1';
          outEl.textContent = result.output;
          historyContainer.appendChild(outEl);
        }

        if (result.error) {
          const errEl = document.createElement('div');
          errEl.className = 'text-rose-400 whitespace-pre-wrap font-mono leading-relaxed pl-1';
          errEl.textContent = result.error;
          historyContainer.appendChild(errEl);
        }

        // Auto scroll to bottom
        if (body) {
          body.scrollTop = body.scrollHeight;
        }
      }
    };
  }
};
