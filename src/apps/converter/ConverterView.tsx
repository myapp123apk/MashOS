import React, { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileText,
  FolderPlus,
  History,
  Info,
  Loader2,
  Play,
  Repeat,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { useMashTheme, useMashUserKey } from '../../core/useMashTheme.ts';
import {
  deleteUserCloudProject,
  listUserCloudProjects,
  saveUserCloudProject
} from '../../core/appCloudStore.ts';
import { filesystem } from '../../core/filesystem.ts';
import { appChangeTracker } from '../../core/appChangeTracker.ts';
import { notifications } from '../../core/notifications.ts';
import {
  convertFile,
  FORMAT_CATALOG,
  getSupportedTargets,
  isConversionSupported,
  normalizeExtension
} from './conversionEngine.ts';

interface QueuedFileItem {
  id: string;
  file: File;
  sourceExt: string;
  targetExt: string;
  inputSize: number;
  status: 'pending' | 'converting' | 'done' | 'error' | 'unsupported';
  progress: number;
  errorMessage?: string;
  outputBlob?: Blob;
  outputFilename?: string;
  outputSize?: number;
}

interface HistoryEntry {
  id: string;
  sourceName: string;
  targetExt: string;
  inputSize: number;
  outputSize: number;
  timestamp: number;
  status: 'done' | 'error';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ConverterView: React.FC = () => {
  const { isLight } = useMashTheme();
  const userKey = useMashUserKey();

  const [activeTab, setActiveTab] = useState<'convert' | 'history' | 'formats'>('convert');
  const [queue, setQueue] = useState<QueuedFileItem[]>([]);
  const [globalTarget, setGlobalTarget] = useState<string>('auto');
  const [quality, setQuality] = useState<number>(92);
  const [isBatchRunning, setIsBatchRunning] = useState<boolean>(false);
  const [dragOver, setDragOver] = useState<boolean>(false);

  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [confirmClearHistory, setConfirmClearHistory] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Load per-user conversion history from MashOS Cloud
  useEffect(() => {
    let cancelled = false;
    listUserCloudProjects<{ entries: HistoryEntry[] }>('converter').then((records) => {
      if (cancelled) return;
      const histDoc = records.find((r) => r.id === 'conversion_history');
      setHistory(histDoc?.data?.entries || []);
    });
    return () => {
      cancelled = true;
    };
  }, [userKey]);

  const persistHistory = async (entries: HistoryEntry[]) => {
    await saveUserCloudProject<{ entries: HistoryEntry[] }>({
      id: 'conversion_history',
      name: 'Conversion History',
      appId: 'converter',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      data: { entries: entries.slice(0, 100) }
    });
  };

  const addFilesToQueue = (files: FileList | null) => {
    if (!files || !files.length) return;
    const additions: QueuedFileItem[] = Array.from(files).map((file) => {
      const sourceExt = normalizeExtension(file.name);
      const targets = getSupportedTargets(sourceExt);
      const chosenTarget =
        globalTarget !== 'auto' ? globalTarget : targets[0] || 'zip';
      const check = isConversionSupported(sourceExt, chosenTarget);

      return {
        id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        file,
        sourceExt,
        targetExt: chosenTarget,
        inputSize: file.size,
        status: check.supported ? 'pending' : 'unsupported',
        progress: 0,
        errorMessage: check.supported ? undefined : check.reason
      };
    });
    setQueue((prev) => [...prev, ...additions]);
    setActiveTab('convert');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const updateItemTarget = (id: string, nextTarget: string) => {
    setQueue((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const check = isConversionSupported(item.sourceExt, nextTarget);
        return {
          ...item,
          targetExt: nextTarget,
          status: check.supported ? 'pending' : 'unsupported',
          errorMessage: check.supported ? undefined : check.reason,
          outputBlob: undefined,
          outputSize: undefined,
          progress: 0
        };
      })
    );
  };

  const applyGlobalTarget = (tgt: string) => {
    setGlobalTarget(tgt);
    if (tgt === 'auto') return;
    setQueue((prev) =>
      prev.map((item) => {
        const check = isConversionSupported(item.sourceExt, tgt);
        return {
          ...item,
          targetExt: tgt,
          status: check.supported ? 'pending' : 'unsupported',
          errorMessage: check.supported ? undefined : check.reason,
          outputBlob: undefined,
          outputSize: undefined,
          progress: 0
        };
      })
    );
  };

  const runSingleConversion = async (item: QueuedFileItem): Promise<HistoryEntry | null> => {
    const check = isConversionSupported(item.sourceExt, item.targetExt);
    if (!check.supported) {
      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'unsupported', errorMessage: check.reason } : q))
      );
      return null;
    }

    setQueue((prev) => prev.map((q) => (q.id === item.id ? { ...q, status: 'converting', progress: 10, errorMessage: undefined } : q)));
    try {
      const res = await convertFile(item.file, item.targetExt, {
        quality,
        onProgress: (pct) => {
          setQueue((prev) => prev.map((q) => (q.id === item.id ? { ...q, progress: pct } : q)));
        }
      });
      setQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: 'done',
                progress: 100,
                outputBlob: res.blob,
                outputFilename: res.filename,
                outputSize: res.blob.size
              }
            : q
        )
      );
      return {
        id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        sourceName: item.file.name,
        targetExt: item.targetExt,
        inputSize: item.inputSize,
        outputSize: res.blob.size,
        timestamp: Date.now(),
        status: 'done'
      };
    } catch (err: any) {
      const msg = err?.message || 'Conversion failed';
      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'error', progress: 0, errorMessage: msg } : q))
      );
      return {
        id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        sourceName: item.file.name,
        targetExt: item.targetExt,
        inputSize: item.inputSize,
        outputSize: 0,
        timestamp: Date.now(),
        status: 'error'
      };
    }
  };

  const handleBatchConvert = async () => {
    const targets = queue.filter((q) => q.status === 'pending' || q.status === 'error');
    if (targets.length === 0) return;
    setIsBatchRunning(true);
    const newEntries: HistoryEntry[] = [];
    for (const item of targets) {
      const entry = await runSingleConversion(item);
      if (entry) newEntries.push(entry);
    }
    if (newEntries.length > 0) {
      const merged = [...newEntries, ...history].slice(0, 100);
      setHistory(merged);
      await persistHistory(merged);
    }
    setIsBatchRunning(false);
    const doneCount = newEntries.filter((e) => e.status === 'done').length;
    const errorCount = newEntries.filter((e) => e.status === 'error').length;
    if (doneCount === 0 && errorCount > 0) {
      notifications.add('Converter', `All ${errorCount} file(s) failed to convert`, 'error');
    } else if (errorCount > 0) {
      notifications.add('Converter', `Converted ${doneCount} file(s), ${errorCount} failed`, 'warning');
    }
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 800);
  };

  const handleDownloadAllZip = async () => {
    const doneItems = queue.filter((q) => q.status === 'done' && q.outputBlob && q.outputFilename);
    if (doneItems.length === 0) return;
    const zip = new JSZip();
    for (const item of doneItems) {
      zip.file(item.outputFilename!, await item.outputBlob!.arrayBuffer());
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    triggerDownload(zipBlob, `converted_batch_${Date.now()}.zip`);
  };

  const handleSaveToMashDownloads = async (item: QueuedFileItem) => {
    if (!item.outputBlob || !item.outputFilename) return;
    const outName = item.outputFilename;
    const mime = item.outputBlob.type || 'application/octet-stream';
    if (mime.startsWith('text/') || mime.includes('json') || mime.includes('xml') || mime.includes('svg')) {
      const text = await item.outputBlob.text();
      appChangeTracker.runWithApp('converter', () => {
        filesystem.saveFile('Home/Downloads', outName, text, mime);
      });
    } else {
      const dataUrl = await new Promise<string>((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || ''));
        r.readAsDataURL(item.outputBlob!);
      });
      appChangeTracker.runWithApp('converter', () => {
        filesystem.saveFile('Home/Downloads', outName, dataUrl, mime);
      });
    }
  };

  const handleClearAllHistory = async () => {
    setHistory([]);
    await deleteUserCloudProject('converter', 'conversion_history');
    setConfirmClearHistory(false);
  };

  const overallProgress = useMemo(() => {
    if (queue.length === 0) return 0;
    const total = queue.reduce((acc, q) => acc + q.progress, 0);
    return Math.round(total / queue.length);
  }, [queue]);

  const doneCount = queue.filter((q) => q.status === 'done').length;

  const shellBg = isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-950 text-slate-100';
  const cardBg = isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800';
  const btnGhost = isLight ? 'hover:bg-slate-100 text-slate-700 border-slate-200' : 'hover:bg-slate-800 text-slate-300 border-slate-700/80';

  return (
    <div className={`flex flex-col h-full w-full select-none overflow-hidden ${shellBg}`}>
      {/* Header Bar */}
      <div className={`min-h-12 px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 ${cardBg}`}>
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
            <Repeat className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold leading-tight">Universal File Converter</h2>
            <p className="text-[11px] opacity-60">Local browser processing · Images, Documents, Structured Data &amp; Audio</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          {[
            { id: 'convert', label: `Convert (${queue.length})`, icon: Repeat },
            { id: 'history', label: `History (${history.length})`, icon: History },
            { id: 'formats', label: 'Format Info', icon: Info }
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id as any)}
                className={`px-3 py-1.5 rounded-lg font-medium flex items-center gap-1.5 cursor-pointer transition ${
                  activeTab === t.id ? 'bg-sky-600 text-white' : `border ${btnGhost}`
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {activeTab === 'convert' && (
          <>
            {/* Drag & Drop Upload Zone */}
            <div
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                addFilesToQueue(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition ${
                dragOver
                  ? 'border-sky-500 bg-sky-500/10'
                  : isLight
                  ? 'border-slate-300 bg-white hover:border-sky-400'
                  : 'border-slate-700 bg-slate-900/60 hover:border-sky-500'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => addFilesToQueue(e.target.files)}
              />
              <Upload className="w-8 h-8 mx-auto text-sky-500 mb-2" />
              <div className="text-sm font-semibold">Drop files here or click to select multiple files</div>
              <div className="text-xs opacity-65 mt-1">
                Images (PNG, JPG, WebP, GIF, BMP, SVG) · Documents (TXT, Markdown, HTML, CSV, JSON, XML) · Audio (to WAV) · ZIP &amp; Base64
              </div>
            </div>

            {/* Batch Controls */}
            {queue.length > 0 && (
              <div className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${cardBg}`}>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="opacity-70">Target Format:</span>
                    <select
                      value={globalTarget}
                      onChange={(e) => applyGlobalTarget(e.target.value)}
                      className={`px-2 py-1 rounded-lg border outline-none ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-slate-700'}`}
                    >
                      <option value="auto">Auto (Best Per File)</option>
                      {Object.values(FORMAT_CATALOG).map((fmt) => (
                        <option key={fmt.ext} value={fmt.ext === 'base64.txt' ? 'base64' : fmt.ext}>
                          {fmt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="opacity-70">Quality:</span>
                    <input
                      type="range"
                      min={20}
                      max={100}
                      value={quality}
                      onChange={(e) => setQuality(Number(e.target.value))}
                      className="w-20 accent-sky-500"
                    />
                    <span className="font-mono text-[11px]">{quality}%</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setQueue([])}
                    className={`px-2.5 py-1.5 rounded-lg border cursor-pointer ${btnGhost}`}
                  >
                    Clear Queue
                  </button>
                  {doneCount > 1 && (
                    <button
                      type="button"
                      onClick={handleDownloadAllZip}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download All ZIP ({doneCount})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBatchRunning}
                    onClick={handleBatchConvert}
                    className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    {isBatchRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    <span>{isBatchRunning ? `Converting (${overallProgress}%)` : 'Convert All'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Queue Items */}
            <div className="space-y-2">
              {queue.map((item) => {
                const supportedTargets = getSupportedTargets(item.sourceExt);
                const allTargetKeys = Object.keys(FORMAT_CATALOG);
                const sizeDelta =
                  item.outputSize !== undefined && item.inputSize > 0
                    ? Math.round(((item.outputSize - item.inputSize) / item.inputSize) * 100)
                    : null;

                return (
                  <div key={item.id} className={`p-3 rounded-xl border space-y-2 ${cardBg}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="w-4 h-4 text-sky-500 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{item.file.name}</div>
                          <div className="text-[11px] opacity-65">
                            {item.sourceExt.toUpperCase() || 'FILE'} · Input: {formatBytes(item.inputSize)}
                            {item.outputSize !== undefined && (
                              <>
                                {' '}→ Output: <span className="font-semibold">{formatBytes(item.outputSize)}</span>{' '}
                                ({sizeDelta !== null && sizeDelta > 0 ? `+${sizeDelta}%` : `${sizeDelta}%`})
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 text-xs">
                        <ArrowRight className="w-3.5 h-3.5 opacity-50" />
                        <select
                          value={item.targetExt}
                          onChange={(e) => updateItemTarget(item.id, e.target.value)}
                          className={`px-2 py-1 rounded-lg border outline-none ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-slate-700'}`}
                        >
                          <optgroup label="Supported Conversions">
                            {supportedTargets.map((t) => (
                              <option key={t} value={t}>{t.toUpperCase()}</option>
                            ))}
                          </optgroup>
                          <optgroup label="Unsupported (Will Report Error)">
                            {allTargetKeys
                              .filter((t) => !supportedTargets.includes(t) && t !== item.sourceExt)
                              .map((t) => (
                                <option key={t} value={t}>{t.toUpperCase()} (Unsupported)</option>
                              ))}
                          </optgroup>
                        </select>

                        {item.status === 'done' && item.outputBlob && item.outputFilename ? (
                          <>
                            <button
                              type="button"
                              onClick={() => triggerDownload(item.outputBlob!, item.outputFilename!)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium flex items-center gap-1 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveToMashDownloads(item)}
                              className={`px-2 py-1 rounded-lg border flex items-center gap-1 cursor-pointer ${btnGhost}`}
                              title="Save to MashOS Downloads"
                            >
                              <FolderPlus className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              const entry = await runSingleConversion(item);
                              if (entry) {
                                const merged = [entry, ...history].slice(0, 100);
                                setHistory(merged);
                                await persistHistory(merged);
                              }
                            }}
                            disabled={item.status === 'converting' || item.status === 'unsupported'}
                            className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-medium cursor-pointer"
                          >
                            Convert
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setQueue((prev) => prev.filter((q) => q.id !== item.id))}
                          className="p-1 opacity-60 hover:opacity-100 hover:text-rose-500 cursor-pointer"
                          title="Remove"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Progress / Status Row */}
                    {(item.status === 'converting' || item.status === 'done') && (
                      <div className="space-y-1">
                        <div className="h-1.5 rounded-full bg-slate-500/20 overflow-hidden">
                          <div
                            className={`h-full transition-all ${item.status === 'done' ? 'bg-emerald-500' : 'bg-sky-500'}`}
                            style={{ width: `${item.progress}%` }}
                          />
                        </div>
                        {item.status === 'done' && (
                          <div className="text-[11px] text-emerald-500 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Converted to {item.outputFilename}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {(item.status === 'error' || item.status === 'unsupported') && (
                      <div className="text-[11px] text-rose-500 flex items-center gap-1.5 bg-rose-500/10 px-2.5 py-1.5 rounded-lg">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{item.errorMessage || 'Conversion failed.'}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

        {activeTab === 'history' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Conversion History</h3>
              {history.length > 0 && (
                confirmClearHistory ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-rose-500">Clear all history?</span>
                    <button type="button" onClick={handleClearAllHistory} className="px-2.5 py-1 rounded bg-rose-600 text-white cursor-pointer">
                      Confirm
                    </button>
                    <button type="button" onClick={() => setConfirmClearHistory(false)} className={`px-2 py-1 rounded border cursor-pointer ${btnGhost}`}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear All History</span>
                  </button>
                )
              )}
            </div>

            {history.length === 0 ? (
              <div className={`p-8 rounded-xl border text-center text-xs opacity-65 ${cardBg}`}>
                No conversion history recorded yet for this account.
              </div>
            ) : (
              <div className="space-y-1.5">
                {history.map((h) => (
                  <div key={h.id} className={`px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs ${cardBg}`}>
                    <div className="min-w-0">
                      <div className="font-medium truncate">
                        {h.sourceName} → .{h.targetExt}
                      </div>
                      <div className="text-[11px] opacity-60">
                        {new Date(h.timestamp).toLocaleString()} · {formatBytes(h.inputSize)} → {h.status === 'done' ? formatBytes(h.outputSize) : 'Failed'}
                      </div>
                    </div>
                    <span className={`text-[11px] font-semibold ${h.status === 'done' ? 'text-emerald-500' : 'text-rose-500'}`}>
                      {h.status === 'done' ? 'Completed' : 'Error'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'formats' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {Object.values(FORMAT_CATALOG).map((fmt) => (
              <div key={fmt.ext} className={`p-3.5 rounded-xl border space-y-1.5 ${cardBg}`}>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">{fmt.label}</span>
                  <span className="text-[11px] uppercase opacity-60">{fmt.category}</span>
                </div>
                <div className="text-[11px] font-mono opacity-65">{fmt.mime}</div>
                <p className="text-xs opacity-80 leading-relaxed">{fmt.description}</p>
                <div className="text-[11px] opacity-65 pt-1">
                  {fmt.lossless ? 'Lossless' : 'Lossy'} · {fmt.transparency ? 'Supports Transparency' : 'Opaque'}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
