import { filesystem } from '../core/filesystem.ts';
import { appChangeTracker } from '../core/appChangeTracker.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, evaluateMathExpression } from '../core/utils.ts';

const COLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
const ROW_COUNT = 30;

export const spreadsheetsApp: AppDefinition = {
  id: 'spreadsheets',
  name: 'Spreadsheets',
  icon: 'table',
  width: '840px',
  height: '560px',
  render() {
    const activeFile = (window as any)._activeOpenFile;
    const initialTitle = activeFile ? activeFile.name.replace(/\.[^/.]+$/, "") : "Untitled Spreadsheet";

    return `
      <div class="flex flex-col h-full bg-slate-100 text-gray-800" id="mash-sheets-main">
        <!-- Top Title & Controls Bar -->
        <div class="bg-white border-b px-4 py-2 flex items-center justify-between shadow-xs">
          <div class="flex items-center space-x-3">
            <div class="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shadow-xs">
              <i data-lucide="table" class="w-4 h-4"></i>
            </div>
            <div>
              <input type="text" id="sheet-title-input" value="${escapeHTML(initialTitle)}"
                class="font-bold text-sm text-gray-900 border-b border-transparent hover:border-gray-300 focus:border-emerald-500 outline-none px-1 rounded transition" />
              <div class="text-[11px] text-gray-500 mt-0.5 px-1 flex items-center space-x-2">
                <span id="sheet-save-status">Cloud Synced</span>
                <span>•</span>
                <span id="sheet-selected-cell-label">Cell: A1</span>
              </div>
            </div>
          </div>

          <!-- Actions -->
          <div class="flex items-center space-x-2 text-xs">
            <button onclick="window.MashSheetsCtrl.newSheet()" class="px-2.5 py-1 bg-white hover:bg-gray-100 border rounded-lg text-gray-700 transition cursor-pointer flex items-center space-x-1">
              <i data-lucide="plus" class="w-3.5 h-3.5 text-emerald-500"></i>
              <span>New</span>
            </button>
            <label class="px-2.5 py-1 bg-white hover:bg-gray-100 border rounded-lg text-gray-700 transition cursor-pointer flex items-center space-x-1">
              <i data-lucide="upload" class="w-3.5 h-3.5"></i>
              <span>Import CSV</span>
              <input type="file" accept=".csv" hidden onchange="window.MashSheetsCtrl.importCSV(this.files)" />
            </label>
            <button onclick="window.MashSheetsCtrl.save()" class="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium shadow-xs transition cursor-pointer flex items-center space-x-1">
              <i data-lucide="save" class="w-3.5 h-3.5"></i>
              <span>Save</span>
            </button>
            <button onclick="window.MashSheetsCtrl.exportCSV()" class="px-2.5 py-1 bg-white hover:bg-gray-100 border rounded-lg text-gray-700 transition cursor-pointer flex items-center space-x-1">
              <i data-lucide="download" class="w-3.5 h-3.5"></i>
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <!-- Formula Bar -->
        <div class="bg-gray-50 border-b px-4 py-1.5 flex items-center space-x-2 text-xs">
          <div class="w-12 font-mono font-bold text-gray-600 text-center bg-white border rounded py-1" id="sheet-active-cell">A1</div>
          <span class="text-gray-400 font-serif italic text-sm">fx</span>
          <input type="text" id="sheet-formula-input"
            oninput="window.MashSheetsCtrl.onFormulaInput(this.value)"
            onkeydown="if(event.key==='Enter') window.MashSheetsCtrl.commitActiveCell()"
            placeholder="Type formula (e.g., =SUM(A1:A5) or =A1*B1+10) or text..."
            class="flex-1 px-3 py-1 bg-white border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500 font-mono text-xs" />
        </div>

        <!-- Grid Container -->
        <div class="flex-1 overflow-auto bg-white p-2">
          <table class="border-collapse table-fixed w-full text-xs font-mono select-none" id="sheet-grid-table">
            <thead>
              <tr class="bg-gray-100 text-gray-600 border-b">
                <th class="w-10 p-1.5 border-r border-gray-200 text-center font-bold text-[11px]">#</th>
                ${COLS.map(c => `<th class="w-24 p-1.5 border-r border-gray-200 text-center font-bold text-[11px]">${c}</th>`).join('')}
              </tr>
            </thead>
            <tbody id="sheet-grid-body">
              <!-- Rendered via JS -->
            </tbody>
          </table>
        </div>

        <!-- Footer / Formula Shortcuts -->
        <div class="bg-gray-50 border-t px-4 py-1.5 text-[11px] text-gray-500 flex items-center justify-between">
          <span>Formulas supported: =SUM(), =AVERAGE(), =MIN(), =MAX(), =COUNT(), basic math (+, -, *, /)</span>
          <span id="sheet-cell-calc-preview" class="font-bold text-emerald-700"></span>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashSheetsCtrl = {
      data: {} as Record<string, string>,
      activeCell: 'A1',

      init() {
        const file = (window as any)._activeOpenFile;
        if (file && file.content) {
          if (String(file.name || '').toLowerCase().endsWith('.csv')) {
            this.parseCSV(file.content);
          } else {
            try {
              this.data = JSON.parse(file.content);
            } catch {
              this.parseCSV(file.content);
            }
          }
        }
        this.renderTable();
        this.selectCell('A1');
      },

      renderTable() {
        const tbody = document.getElementById('sheet-grid-body');
        if (!tbody) return;

        let rowsHtml = '';
        for (let r = 1; r <= ROW_COUNT; r++) {
          rowsHtml += `
            <tr class="border-b border-gray-200 hover:bg-gray-50/50">
              <td class="w-10 bg-gray-50 text-gray-500 text-center font-bold border-r border-gray-200 py-1 text-[11px]">${r}</td>
              ${COLS.map(c => {
                const cellId = `${c}${r}`;
                const rawVal = this.data[cellId] || '';
                const displayVal = this.evaluateCell(rawVal);
                return `
                  <td id="cell-${cellId}"
                    onclick="window.MashSheetsCtrl.selectCell('${cellId}')"
                    ondblclick="window.MashSheetsCtrl.editCell('${cellId}')"
                    class="border-r border-gray-200 px-2 py-1.5 text-gray-800 text-left truncate cursor-cell hover:bg-emerald-50/40 transition">
                    ${escapeHTML(displayVal)}
                  </td>
                `;
              }).join('')}
            </tr>
          `;
        }
        tbody.innerHTML = rowsHtml;
      },

      selectCell(cellId: string) {
        // Remove previous highlight
        if (this.activeCell) {
          const prev = document.getElementById(`cell-${this.activeCell}`);
          if (prev) prev.classList.remove('ring-2', 'ring-emerald-500', 'bg-emerald-50/60');
        }

        this.activeCell = cellId;
        const curr = document.getElementById(`cell-${cellId}`);
        if (curr) curr.classList.add('ring-2', 'ring-emerald-500', 'bg-emerald-50/60');

        const activeDisplay = document.getElementById('sheet-active-cell');
        const selectedLabel = document.getElementById('sheet-selected-cell-label');
        const formulaInput = document.getElementById('sheet-formula-input') as HTMLInputElement | null;
        const calcPreview = document.getElementById('sheet-cell-calc-preview');

        if (activeDisplay) activeDisplay.innerText = cellId;
        if (selectedLabel) selectedLabel.innerText = `Cell: ${cellId}`;
        const rawVal = this.data[cellId] || '';
        if (formulaInput) formulaInput.value = rawVal;
        if (calcPreview) calcPreview.innerText = rawVal.startsWith('=') ? `Value: ${this.evaluateCell(rawVal)}` : '';
      },

      editCell(cellId: string) {
        this.selectCell(cellId);
        const formulaInput = document.getElementById('sheet-formula-input') as HTMLInputElement | null;
        if (formulaInput) formulaInput.focus();
      },

      onFormulaInput(val: string) {
        if (!this.activeCell) return;
        this.data[this.activeCell] = val;
        const cellEl = document.getElementById(`cell-${this.activeCell}`);
        if (cellEl) cellEl.innerText = this.evaluateCell(val);

        const status = document.getElementById('sheet-save-status');
        if (status) status.innerText = "Unsaved changes...";
      },

      commitActiveCell() {
        this.renderTable();
        this.selectCell(this.activeCell);
      },

      evaluateCell(val: string, depth = 0): string {
        if (!val || typeof val !== 'string') return '';
        if (!val.startsWith('=')) return val;
        if (depth > 20) return '#REF!';

        const expr = val.substring(1).trim().toUpperCase();

        try {
          // SUM(A1:A5)
          const sumMatch = expr.match(/^SUM\(([A-Z]\d+):([A-Z]\d+)\)$/);
          if (sumMatch) {
            const vals = this.getRangeValues(sumMatch[1], sumMatch[2], depth + 1);
            return String(vals.reduce((a: number, b: number) => a + b, 0));
          }

          // AVERAGE(A1:A5)
          const avgMatch = expr.match(/^AVERAGE\(([A-Z]\d+):([A-Z]\d+)\)$/);
          if (avgMatch) {
            const vals = this.getRangeValues(avgMatch[1], avgMatch[2], depth + 1);
            if (vals.length === 0) return '0';
            return (vals.reduce((a: number, b: number) => a + b, 0) / vals.length).toFixed(2);
          }

          // MIN(A1:A5)
          const minMatch = expr.match(/^MIN\(([A-Z]\d+):([A-Z]\d+)\)$/);
          if (minMatch) {
            const vals = this.getRangeValues(minMatch[1], minMatch[2], depth + 1);
            return String(vals.length ? Math.min(...vals) : 0);
          }

          // MAX(A1:A5)
          const maxMatch = expr.match(/^MAX\(([A-Z]\d+):([A-Z]\d+)\)$/);
          if (maxMatch) {
            const vals = this.getRangeValues(maxMatch[1], maxMatch[2], depth + 1);
            return String(vals.length ? Math.max(...vals) : 0);
          }

          // COUNT(A1:A5)
          const countMatch = expr.match(/^COUNT\(([A-Z]\d+):([A-Z]\d+)\)$/);
          if (countMatch) {
            const vals = this.getRangeValues(countMatch[1], countMatch[2], depth + 1);
            return String(vals.length);
          }

          // Basic arithmetic expressions like A1+B1 or 10*5
          let calcExpr = expr;
          const cellRefs = expr.match(/\b[A-Z]\d+\b/g);
          if (cellRefs) {
            for (const ref of new Set(cellRefs)) {
              const refVal = parseFloat(this.evaluateCell(this.data[ref] || '0', depth + 1)) || 0;
              calcExpr = calcExpr.replace(new RegExp(`\\b${ref}\\b`, 'g'), String(refVal));
            }
          }

          if (/^[0-9+\-*/().%\^\s]+$/.test(calcExpr)) {
            const res = evaluateMathExpression(calcExpr);
            return Number.isFinite(res) ? String(Math.round(res * 100) / 100) : '#ERROR';
          }
        } catch {
          return '#VALUE!';
        }

        return val;
      },

      getRangeValues(startCell: string, endCell: string, depth = 0): number[] {
        const startCol = startCell.charAt(0);
        const startRow = parseInt(startCell.slice(1));
        const endCol = endCell.charAt(0);
        const endRow = parseInt(endCell.slice(1));

        const startColIdx = COLS.indexOf(startCol);
        const endColIdx = COLS.indexOf(endCol);
        if (startColIdx === -1 || endColIdx === -1) return [];

        const minCol = Math.min(startColIdx, endColIdx);
        const maxCol = Math.max(startColIdx, endColIdx);
        const minRow = Math.min(startRow, endRow);
        const maxRow = Math.max(startRow, endRow);

        const results: number[] = [];
        for (let c = minCol; c <= maxCol; c++) {
          for (let r = minRow; r <= maxRow; r++) {
            const key = `${COLS[c]}${r}`;
            const raw = this.data[key];
            if (raw) {
              const num = parseFloat(this.evaluateCell(raw, depth + 1));
              if (!isNaN(num)) results.push(num);
            }
          }
        }
        return results;
      },

      save() {
        const titleInput = document.getElementById('sheet-title-input') as HTMLInputElement | null;
        const title = (titleInput?.value.trim() || "Untitled Spreadsheet").replace(/[\\/:*?"<>|]/g, '');
        const filename = `${title}.msheet`;
        const content = JSON.stringify(this.data);

        appChangeTracker.runWithApp('spreadsheets', () => {
          filesystem.saveFile('Home/Documents', filename, content, 'application/json');
        });

        const status = document.getElementById('sheet-save-status');
        if (status) status.innerText = "Cloud Synced";
        (window as any).MashFilesUI?.refresh();
      },

      newSheet() {
        (window as any)._activeOpenFile = null;
        const titleInput = document.getElementById('sheet-title-input') as HTMLInputElement | null;
        const status = document.getElementById('sheet-save-status');
        if (titleInput) titleInput.value = "Untitled Spreadsheet";
        if (status) status.innerText = "New Spreadsheet";
        this.data = {};
        this.renderTable();
        this.selectCell('A1');
      },

      exportCSV() {
        const titleInput = document.getElementById('sheet-title-input') as HTMLInputElement | null;
        const title = titleInput?.value.trim() || "Spreadsheet";

        // Find max filled rows and cols
        let maxRow = 1;
        let maxColIdx = 0;
        for (const key of Object.keys(this.data)) {
          const col = key.charAt(0);
          const row = parseInt(key.slice(1));
          const colIdx = COLS.indexOf(col);
          if (row > maxRow) maxRow = row;
          if (colIdx > maxColIdx) maxColIdx = colIdx;
        }

        const lines: string[] = [];
        for (let r = 1; r <= maxRow; r++) {
          const rowCells: string[] = [];
          for (let c = 0; c <= maxColIdx; c++) {
            const val = this.evaluateCell(this.data[`${COLS[c]}${r}`] || '');
            rowCells.push(`"${val.replace(/"/g, '""')}"`);
          }
          lines.push(rowCells.join(','));
        }

        const csvContent = lines.join('\n');
        appChangeTracker.runWithApp('spreadsheets', () => {
          filesystem.saveToDownloads(`${title}.csv`, csvContent, 'text/csv', true);
        });
      },

      importCSV(files: FileList | null) {
        if (!files || files.length === 0) return;
        const file = files[0];
        const reader = new FileReader();
        reader.onload = (e) => {
          const text = e.target?.result as string;
          this.parseCSV(text);
          this.renderTable();
          this.selectCell('A1');
        };
        reader.readAsText(file);
      },

      parseCSVRow(line: string): string[] {
        const cells: string[] = [];
        let cur = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (inQuotes) {
            if (ch === '"' && line[i + 1] === '"') {
              cur += '"';
              i++;
            } else if (ch === '"') {
              inQuotes = false;
            } else {
              cur += ch;
            }
          } else if (ch === '"') {
            inQuotes = true;
          } else if (ch === ',') {
            cells.push(cur.trim());
            cur = '';
          } else {
            cur += ch;
          }
        }
        cells.push(cur.trim());
        return cells;
      },

      parseCSV(csvText: string) {
        this.data = {};
        const lines = csvText.split(/\r?\n/).filter((l, idx, arr) => l.length > 0 || idx < arr.length - 1);
        for (let r = 0; r < Math.min(lines.length, ROW_COUNT); r++) {
          const rowNum = r + 1;
          const cells = this.parseCSVRow(lines[r]);
          for (let c = 0; c < Math.min(cells.length, COLS.length); c++) {
            const val = cells[c];
            if (val) {
              this.data[`${COLS[c]}${rowNum}`] = val;
            }
          }
        }
      }
    };

    window.MashSheetsCtrl.init();
  }
};
