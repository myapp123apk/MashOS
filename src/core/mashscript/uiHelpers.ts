// MashScript Safe UI Component Builders, Media Controller & Animation Engine
// Zero innerHTML injection; builds real interactive DOM using createElement / createElementNS.

export function buildMashSpinner(label: string = 'Loading...'): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'inline-flex items-center gap-2.5 text-xs text-slate-300';
  const ring = document.createElement('span');
  ring.className = 'w-4 h-4 rounded-full border-2 border-slate-600 border-t-sky-400 animate-spin inline-block shrink-0';
  wrap.appendChild(ring);
  if (label) {
    const span = document.createElement('span');
    span.textContent = label;
    wrap.appendChild(span);
  }
  return wrap;
}

export function buildMashIcon(iconName: string, size: number = 18): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = 'inline-flex items-center justify-center shrink-0 text-sky-300';
  const i = document.createElement('i');
  const safeName = String(iconName || 'star').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'star';
  i.setAttribute('data-lucide', safeName);
  i.style.width = `${size}px`;
  i.style.height = `${size}px`;
  wrap.appendChild(i);
  // Best-effort lucide refresh if global lucide is loaded
  const lucide = (window as any).lucide;
  if (lucide && typeof lucide.createIcons === 'function') {
    setTimeout(() => {
      try { lucide.createIcons({ root: wrap }); } catch { /* ignore */ }
    }, 0);
  }
  return wrap;
}

export function buildMashTable(rawRows: string[]): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'w-full overflow-x-auto rounded-lg border border-white/10 bg-slate-900/60';
  const table = document.createElement('table');
  table.className = 'w-full text-left text-xs border-collapse';

  const parsedRows = rawRows.map((r) => r.split('|').map((c) => c.trim()));
  if (parsedRows.length > 0) {
    const thead = document.createElement('thead');
    const tr = document.createElement('tr');
    tr.className = 'bg-slate-800/80 border-b border-white/10 text-slate-200';
    parsedRows[0].forEach((cell) => {
      const th = document.createElement('th');
      th.className = 'px-3 py-2 font-semibold whitespace-nowrap';
      th.textContent = cell;
      tr.appendChild(th);
    });
    thead.appendChild(tr);
    table.appendChild(thead);
  }

  const tbody = document.createElement('tbody');
  parsedRows.slice(1).forEach((cells, idx) => {
    const tr = document.createElement('tr');
    tr.className = idx % 2 === 1 ? 'bg-white/[0.02] border-b border-white/5' : 'border-b border-white/5';
    cells.forEach((cell) => {
      const td = document.createElement('td');
      td.className = 'px-3 py-2 text-slate-300';
      td.textContent = cell;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

export function buildMashTabs(
  items: string[],
  onSelect: (tabName: string, index: number) => void
): { el: HTMLElement; setActive: (index: number) => void } {
  const wrap = document.createElement('div');
  wrap.className = 'flex items-center gap-1 p-1 rounded-lg bg-slate-900/90 border border-white/10 overflow-x-auto';
  const buttons: HTMLButtonElement[] = [];

  const setActive = (activeIdx: number) => {
    buttons.forEach((btn, i) => {
      btn.className =
        i === activeIdx
          ? 'px-3 py-1.5 rounded-md text-xs font-semibold bg-sky-600 text-white cursor-pointer whitespace-nowrap transition'
          : 'px-3 py-1.5 rounded-md text-xs text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer whitespace-nowrap transition';
    });
  };

  items.forEach((name, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = name;
    btn.addEventListener('click', () => {
      setActive(idx);
      onSelect(name, idx);
    });
    buttons.push(btn);
    wrap.appendChild(btn);
  });

  setActive(0);
  return { el: wrap, setActive };
}

export function buildMashAccordion(title: string, content: string, initiallyOpen = false): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'w-full rounded-lg border border-white/10 bg-slate-900/60 overflow-hidden';

  const header = document.createElement('button');
  header.type = 'button';
  header.className = 'w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-white hover:bg-white/5 cursor-pointer text-left';

  const titleSpan = document.createElement('span');
  titleSpan.textContent = title;
  const arrow = document.createElement('span');
  arrow.className = 'font-mono text-slate-400';
  arrow.textContent = initiallyOpen ? '−' : '+';
  header.appendChild(titleSpan);
  header.appendChild(arrow);

  const body = document.createElement('div');
  body.className = 'px-3.5 pb-3 pt-1 text-xs text-slate-300 leading-relaxed border-t border-white/5';
  body.textContent = content;
  body.style.display = initiallyOpen ? '' : 'none';

  header.addEventListener('click', () => {
    const isHidden = body.style.display === 'none';
    body.style.display = isHidden ? '' : 'none';
    arrow.textContent = isHidden ? '−' : '+';
  });

  wrap.appendChild(header);
  wrap.appendChild(body);
  return wrap;
}

export function buildMashModal(title: string, message: string): { el: HTMLElement; open: () => void; close: () => void } {
  const backdrop = document.createElement('div');
  backdrop.className = 'fixed inset-0 z-[9990] bg-black/60 backdrop-blur-sm items-center justify-center p-4';
  backdrop.style.display = 'none';

  const card = document.createElement('div');
  card.className = 'w-full max-w-sm rounded-xl border border-white/15 bg-slate-900 p-5 shadow-2xl space-y-3';

  const heading = document.createElement('div');
  heading.className = 'text-sm font-semibold text-white';
  heading.textContent = title;

  const body = document.createElement('div');
  body.className = 'text-xs text-slate-300 leading-relaxed';
  body.textContent = message;

  const footer = document.createElement('div');
  footer.className = 'flex justify-end pt-2';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer';
  closeBtn.textContent = 'Close';
  closeBtn.addEventListener('click', () => {
    backdrop.style.display = 'none';
  });
  footer.appendChild(closeBtn);

  card.appendChild(heading);
  card.appendChild(body);
  card.appendChild(footer);
  backdrop.appendChild(card);

  return {
    el: backdrop,
    open: () => { backdrop.style.display = 'flex'; },
    close: () => { backdrop.style.display = 'none'; }
  };
}

export function buildMashMenu(items: string[], onSelect: (label: string) => void): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'flex flex-wrap items-center gap-1 p-1.5 rounded-lg bg-slate-900/90 border border-white/10';
  items.forEach((label) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'px-3 py-1 rounded-md text-xs text-slate-200 hover:bg-white/10 hover:text-white cursor-pointer transition';
    btn.textContent = label;
    btn.addEventListener('click', () => onSelect(label));
    wrap.appendChild(btn);
  });
  return wrap;
}

export function buildMashPagination(
  totalPages: number,
  currentPage: number,
  onChange: (page: number) => void
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'inline-flex items-center gap-1';
  let page = Math.max(1, Math.min(totalPages, currentPage));

  const render = () => {
    wrap.innerHTML = '';
    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer disabled:opacity-40';
    prev.textContent = 'Prev';
    prev.disabled = page <= 1;
    prev.addEventListener('click', () => {
      if (page > 1) {
        page--;
        render();
        onChange(page);
      }
    });
    wrap.appendChild(prev);

    const maxButtons = Math.min(totalPages, 7);
    for (let i = 1; i <= maxButtons; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = i === page
        ? 'w-7 h-7 rounded-md bg-sky-600 text-white text-xs font-semibold cursor-pointer tabular-nums'
        : 'w-7 h-7 rounded-md bg-slate-800/70 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer tabular-nums';
      btn.textContent = String(i);
      btn.addEventListener('click', () => {
        page = i;
        render();
        onChange(page);
      });
      wrap.appendChild(btn);
    }

    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer disabled:opacity-40';
    next.textContent = 'Next';
    next.disabled = page >= totalPages;
    next.addEventListener('click', () => {
      if (page < totalPages) {
        page++;
        render();
        onChange(page);
      }
    });
    wrap.appendChild(next);
  };

  render();
  return wrap;
}

export function buildMashBreadcrumb(items: string[], onSelect: (label: string, idx: number) => void): HTMLElement {
  const nav = document.createElement('nav');
  nav.className = 'flex flex-wrap items-center gap-1.5 text-xs text-slate-400';
  items.forEach((label, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = idx === items.length - 1
      ? 'text-white font-medium cursor-pointer'
      : 'hover:text-sky-300 cursor-pointer transition';
    btn.textContent = label;
    btn.addEventListener('click', () => onSelect(label, idx));
    nav.appendChild(btn);
    if (idx < items.length - 1) {
      const sep = document.createElement('span');
      sep.className = 'text-slate-600';
      sep.textContent = '›';
      nav.appendChild(sep);
    }
  });
  return nav;
}

export function buildMashChart(
  title: string,
  values: number[],
  labels: string[] = [],
  type: 'bar' | 'line' = 'bar'
): HTMLElement {
  const card = document.createElement('div');
  card.className = 'w-full rounded-xl border border-white/10 bg-slate-900/70 p-3.5 space-y-2';

  if (title) {
    const heading = document.createElement('div');
    heading.className = 'text-xs font-semibold text-white';
    heading.textContent = title;
    card.appendChild(heading);
  }

  const safeVals = values.length > 0 ? values.map((v) => (Number.isFinite(v) ? v : 0)) : [10, 25, 18, 40];
  const maxVal = Math.max(1, ...safeVals);
  const svgW = 360;
  const svgH = 120;
  const padX = 16;
  const padY = 12;
  const innerW = svgW - padX * 2;
  const innerH = svgH - padY * 2;

  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
  svg.setAttribute('class', 'w-full h-32 overflow-visible');

  // Baseline
  const baseLine = document.createElementNS(ns, 'line');
  baseLine.setAttribute('x1', String(padX));
  baseLine.setAttribute('x2', String(svgW - padX));
  baseLine.setAttribute('y1', String(svgH - padY));
  baseLine.setAttribute('y2', String(svgH - padY));
  baseLine.setAttribute('stroke', 'rgba(148,163,184,0.25)');
  svg.appendChild(baseLine);

  if (type === 'line') {
    const step = safeVals.length > 1 ? innerW / (safeVals.length - 1) : 0;
    const pts = safeVals.map((v, i) => {
      const x = padX + i * step;
      const y = svgH - padY - (Math.max(0, v) / maxVal) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const poly = document.createElementNS(ns, 'polyline');
    poly.setAttribute('fill', 'none');
    poly.setAttribute('stroke', '#38bdf8');
    poly.setAttribute('stroke-width', '2.5');
    poly.setAttribute('stroke-linejoin', 'round');
    poly.setAttribute('points', pts.join(' '));
    svg.appendChild(poly);

    safeVals.forEach((v, i) => {
      const x = padX + i * step;
      const y = svgH - padY - (Math.max(0, v) / maxVal) * innerH;
      const dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', String(x));
      dot.setAttribute('cy', String(y));
      dot.setAttribute('r', '3.5');
      dot.setAttribute('fill', '#38bdf8');
      svg.appendChild(dot);
    });
  } else {
    const slotW = innerW / safeVals.length;
    const barW = Math.max(8, slotW * 0.62);
    safeVals.forEach((v, i) => {
      const barH = Math.max(2, (Math.max(0, v) / maxVal) * innerH);
      const x = padX + i * slotW + (slotW - barW) / 2;
      const y = svgH - padY - barH;
      const rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', String(x));
      rect.setAttribute('y', String(y));
      rect.setAttribute('width', String(barW));
      rect.setAttribute('height', String(barH));
      rect.setAttribute('rx', '4');
      rect.setAttribute('fill', '#38bdf8');
      svg.appendChild(rect);
    });
  }

  card.appendChild(svg);

  if (labels.length > 0) {
    const row = document.createElement('div');
    row.className = 'flex items-center justify-around text-[10px] font-mono text-slate-400';
    labels.slice(0, safeVals.length).forEach((lbl) => {
      const span = document.createElement('span');
      span.textContent = lbl;
      row.appendChild(span);
    });
    card.appendChild(row);
  }

  return card;
}

export class MashAnimationController {
  private activeAnims = new WeakMap<HTMLElement, Animation>();
  private durations = new WeakMap<HTMLElement, number>();
  private delays = new WeakMap<HTMLElement, number>();

  setTransition(el: HTMLElement, spec: string): void {
    el.style.transition = spec || 'all 250ms ease';
  }

  setDuration(el: HTMLElement, ms: number): void {
    const clamped = Math.max(50, Math.min(10000, ms));
    this.durations.set(el, clamped);
    el.style.transitionDuration = `${clamped}ms`;
  }

  setDelay(el: HTMLElement, ms: number): void {
    const clamped = Math.max(0, Math.min(10000, ms));
    this.delays.set(el, clamped);
    el.style.transitionDelay = `${clamped}ms`;
  }

  stop(el: HTMLElement): void {
    const prev = this.activeAnims.get(el);
    if (prev) {
      prev.cancel();
      this.activeAnims.delete(el);
    }
    el.classList.remove('animate-spin', 'animate-pulse', 'animate-bounce');
  }

  setLoading(el: HTMLElement, active: boolean): void {
    if (active) el.classList.add('animate-pulse');
    else el.classList.remove('animate-pulse');
  }

  play(el: HTMLElement, kind: string, arg?: number): void {
    this.stop(el);
    const duration = this.durations.get(el) ?? 420;
    const delay = this.delays.get(el) ?? 0;
    let keyframes: Keyframe[] = [];
    let fill: FillMode = 'forwards';

    switch (kind) {
      case 'fade_in':
        el.style.display = '';
        keyframes = [{ opacity: 0 }, { opacity: 1 }];
        break;
      case 'fade_out':
        keyframes = [{ opacity: 1 }, { opacity: 0 }];
        break;
      case 'slide_in':
        el.style.display = '';
        keyframes = [
          { opacity: 0, transform: 'translateY(16px)' },
          { opacity: 1, transform: 'translateY(0)' }
        ];
        break;
      case 'slide_out':
        keyframes = [
          { opacity: 1, transform: 'translateY(0)' },
          { opacity: 0, transform: 'translateY(16px)' }
        ];
        break;
      case 'scale': {
        const s = typeof arg === 'number' && Number.isFinite(arg) ? Math.max(0.1, Math.min(4, arg)) : 1.08;
        keyframes = [{ transform: 'scale(1)' }, { transform: `scale(${s})` }];
        break;
      }
      case 'rotate': {
        const deg = typeof arg === 'number' && Number.isFinite(arg) ? arg : 360;
        keyframes = [{ transform: 'rotate(0deg)' }, { transform: `rotate(${deg}deg)` }];
        break;
      }
      case 'bounce':
        fill = 'none';
        keyframes = [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-10px)' },
          { transform: 'translateY(0)' },
          { transform: 'translateY(-5px)' },
          { transform: 'translateY(0)' }
        ];
        break;
      case 'shake':
        fill = 'none';
        keyframes = [
          { transform: 'translateX(0)' },
          { transform: 'translateX(-7px)' },
          { transform: 'translateX(7px)' },
          { transform: 'translateX(-5px)' },
          { transform: 'translateX(5px)' },
          { transform: 'translateX(0)' }
        ];
        break;
      default:
        keyframes = [
          { transform: 'scale(1)', opacity: 1 },
          { transform: 'scale(1.04)', opacity: 0.9 },
          { transform: 'scale(1)', opacity: 1 }
        ];
        fill = 'none';
        break;
    }

    if (typeof el.animate === 'function') {
      const anim = el.animate(keyframes, { duration, delay, easing: 'ease-out', fill });
      this.activeAnims.set(el, anim);
    }
  }
}

export class MashMediaController {
  private mediaById = new Map<string, HTMLMediaElement>();
  private lastAudio: HTMLAudioElement | null = null;
  private lastVideo: HTMLVideoElement | null = null;

  register(id: string | undefined, el: HTMLMediaElement): void {
    if (id) this.mediaById.set(id, el);
    if (el instanceof HTMLAudioElement) this.lastAudio = el;
    if (el instanceof HTMLVideoElement) this.lastVideo = el;
  }

  private resolve(id: string | undefined, type: 'audio' | 'video' | 'any'): HTMLMediaElement | null {
    if (id && this.mediaById.has(id)) return this.mediaById.get(id)!;
    if (type === 'audio') return this.lastAudio;
    if (type === 'video') return this.lastVideo;
    return this.lastAudio || this.lastVideo;
  }

  play(id: string | undefined, type: 'audio' | 'video' = 'audio', src?: string): void {
    let el = this.resolve(id, type);
    if (!el && src) {
      el = type === 'video' ? document.createElement('video') : new Audio(src);
      if (id) this.mediaById.set(id, el);
      if (type === 'audio') this.lastAudio = el as HTMLAudioElement;
    }
    if (!el) return;
    if (src) el.src = src;
    void el.play().catch(() => {});
  }

  pause(id: string | undefined, type: 'audio' | 'video' = 'audio'): void {
    this.resolve(id, type)?.pause();
  }

  resume(id: string | undefined, type: 'audio' | 'video' = 'audio'): void {
    void this.resolve(id, type)?.play().catch(() => {});
  }

  stop(id: string | undefined, type: 'audio' | 'video' = 'audio'): void {
    const el = this.resolve(id, type);
    if (!el) return;
    el.pause();
    try { el.currentTime = 0; } catch { /* ignore */ }
  }

  setVolume(id: string | undefined, vol: number): void {
    const el = this.resolve(id, 'any');
    if (!el) return;
    const normalized = vol > 1 ? Math.max(0, Math.min(1, vol / 100)) : Math.max(0, Math.min(1, vol));
    el.volume = normalized;
  }

  setSource(id: string | undefined, src: string): void {
    const el = this.resolve(id, 'any');
    if (el) el.src = src;
  }

  setSpeed(id: string | undefined, speed: number): void {
    const el = this.resolve(id, 'any');
    if (el) el.playbackRate = Math.max(0.25, Math.min(4, speed || 1));
  }

  getDuration(id: string | undefined): number {
    const el = this.resolve(id, 'any');
    return el && Number.isFinite(el.duration) ? el.duration : 0;
  }

  dispose(): void {
    this.mediaById.forEach((m) => {
      try { m.pause(); } catch { /* ignore */ }
    });
    this.mediaById.clear();
  }
}
