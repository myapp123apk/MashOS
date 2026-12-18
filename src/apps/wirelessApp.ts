import { filesystem } from '../core/filesystem.ts';
import {
  formatWirelessSize,
  wirelessService,
  type UnifiedPeer
} from '../core/wirelessService.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';

interface BluetoothDeviceEntry {
  id: string;
  name: string;
  connected: boolean;
  servicesCount: number;
  deviceRef: any;
}

export const wirelessApp = {
  id: 'wireless',
  name: 'Wireless',
  icon: 'wifi',
  width: '920px',
  height: '620px',

  render(): string {
    const state = wirelessService.getState();
    return `
      <div id="wireless-app-root" class="flex h-full bg-slate-950 text-slate-100 select-none overflow-hidden text-sm">
        <!-- Sidebar -->
        <aside class="w-56 shrink-0 border-r border-white/10 bg-slate-900/75 liquid-sidebar flex flex-col justify-between p-3">
          <div class="space-y-4">
            <div class="px-2 pt-1">
              <div class="flex items-center gap-2 font-semibold text-base text-white tracking-tight">
                <i data-lucide="wifi" class="w-5 h-5 text-sky-400 shrink-0"></i>
                <span>Wireless</span>
              </div>
              <p class="text-[11px] text-slate-400 mt-0.5">Nearby People &amp; Sharing</p>
            </div>

            <nav class="space-y-1">
              <button data-wl-tab="nearby" class="wl-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium bg-sky-500/15 text-sky-300 border border-sky-500/25 cursor-pointer whitespace-nowrap shrink-0">
                <i data-lucide="radar" class="w-4 h-4 shrink-0"></i>
                <span>Nearby Peers</span>
              </button>
              <button data-wl-tab="transfers" class="wl-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer whitespace-nowrap shrink-0">
                <i data-lucide="arrow-left-right" class="w-4 h-4 shrink-0"></i>
                <span>File Transfers</span>
              </button>
              <button data-wl-tab="bluetooth" class="wl-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer whitespace-nowrap shrink-0">
                <i data-lucide="bluetooth" class="w-4 h-4 shrink-0"></i>
                <span>Bluetooth GATT</span>
              </button>
            </nav>
          </div>

          <div class="p-3 rounded-xl border border-white/10 bg-white/[0.03] space-y-2 text-[11px]">
            <div class="flex items-center justify-between gap-2">
              <span class="text-slate-400">Discovery</span>
              <span id="wl-conn-status" class="text-slate-200 font-medium text-right">Connecting</span>
            </div>
            <label class="flex items-center justify-between gap-2 cursor-pointer text-slate-300">
              <span>Discoverable</span>
              <input id="wl-discoverable-toggle" type="checkbox" ${state.discoverable ? 'checked' : ''} class="accent-sky-500 cursor-pointer" />
            </label>
          </div>
        </aside>

        <!-- Main Content -->
        <main id="wireless-main-pane" class="flex-1 overflow-y-auto p-5 bg-slate-950/90 space-y-4"></main>
      </div>
    `;
  },

  onMount(winEl: HTMLElement) {
    let activeTab: 'nearby' | 'transfers' | 'bluetooth' = 'nearby';
    const btDevices: BluetoothDeviceEntry[] = [];
    let btStatusMessage: { tone: 'info' | 'success' | 'error'; text: string } | null = null;
    let selectedVirtualFile = '';
    let pendingSendPeer: UnifiedPeer | null = null;

    wirelessService.ensureActiveFromUI();

    const updateConnStatusUI = () => {
      const el = winEl.querySelector('#wl-conn-status');
      const toggle = winEl.querySelector('#wl-discoverable-toggle') as HTMLInputElement | null;
      const st = wirelessService.getState();
      if (toggle) toggle.checked = st.discoverable;
      if (!el) return;

      if (!st.isAuthenticated) {
        el.textContent = 'Tab Only (Guest)';
        return;
      }
      const parts: string[] = [];
      if (st.cloudStatus === 'connected') parts.push('Cloud');
      if (st.wsStatus === 'connected') parts.push('WS');
      parts.push('Tab');
      if (st.cloudStatus === 'connecting' && parts.length === 1) {
        el.textContent = 'Connecting...';
      } else {
        el.textContent = parts.join(' + ');
      }
    };

    const getMashVirtualFiles = (): string[] => {
      const files: string[] = [];
      const walk = (dirPath: string) => {
        const node = filesystem.getNode(dirPath);
        if (!node || node.type !== 'dir') return;
        Object.values(node.children).forEach((child) => {
          const childPath = `${dirPath}/${child.name}`;
          if (child.type === 'file') files.push(childPath);
          else if (child.name !== 'Trash') walk(childPath);
        });
      };
      walk('Home/Documents');
      walk('Home/Downloads');
      walk('Home/Desktop');
      return files.slice(0, 40);
    };

    const renderPane = () => {
      const main = winEl.querySelector('#wireless-main-pane') as HTMLElement | null;
      if (!main) return;
      updateConnStatusUI();

      const state = wirelessService.getState();
      const activeMsg = activeTab === 'bluetooth' ? (btStatusMessage || state.statusMessage) : state.statusMessage;

      const bannerHtml = activeMsg
        ? `<div class="px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between ${
            activeMsg.tone === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : activeMsg.tone === 'error'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                : 'bg-sky-500/10 border-sky-500/30 text-sky-200'
          }"><span>${escapeHTML(activeMsg.text)}</span><button type="button" id="wl-dismiss-status" class="text-slate-400 hover:text-white cursor-pointer ml-3">Dismiss</button></div>`
        : '';

      const pairingBanners = state.incomingRequests.map((reqItem, idx) => `
        <div class="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-3">
          <div class="text-xs">
            <div class="font-semibold text-amber-200">Incoming Pairing Request from ${escapeHTML(reqItem.fromDisplayName || reqItem.fromDeviceName)} (${escapeHTML(reqItem.fromDeviceName)})</div>
            <div class="text-slate-300 mt-0.5">Verify 6-digit security code: <span class="font-mono font-bold text-white tracking-wider">${escapeHTML(reqItem.code)}</span></div>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" data-accept-req="${idx}" class="wl-accept-pair px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer">Accept &amp; Pair</button>
            <button type="button" data-decline-req="${idx}" class="wl-decline-pair px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 text-xs cursor-pointer">Decline</button>
          </div>
        </div>
      `).join('');

      const outgoingHtml = state.outgoingCodeInfo ? `
        <div class="p-3 rounded-xl border border-sky-500/30 bg-sky-500/10 text-xs flex items-center justify-between">
          <span>Waiting for <strong class="text-white">${escapeHTML(state.outgoingCodeInfo.targetName)}</strong> to confirm code <strong class="font-mono text-sky-300 tracking-wider">${escapeHTML(state.outgoingCodeInfo.code)}</strong>...</span>
          <button type="button" id="wl-clear-outgoing" class="text-slate-400 hover:text-white cursor-pointer">Dismiss</button>
        </div>
      ` : '';

      if (activeTab === 'nearby') {
        const peers = state.peers;
        const pairedPeers = peers.filter((p) => p.paired);
        const vFiles = getMashVirtualFiles();

        main.innerHTML = `
          ${bannerHtml}
          ${pairingBanners}
          ${outgoingHtml}

          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 class="text-lg font-semibold text-white">Nearby People &amp; MashOS Devices</h1>
              <p class="text-xs text-slate-400">Automatically discovers online MashOS users across browsers, devices, and tabs with 6-digit pairing consent.</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" id="wl-scan-now-btn" class="px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-xs text-sky-300 font-medium cursor-pointer flex items-center gap-1.5">
                <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>
                <span>Scan Now</span>
              </button>
              <input id="wl-device-name-input" type="text" maxlength="48" value="${escapeHTML(state.deviceName)}" class="bg-slate-900 border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white w-40" title="Device display name" />
              <button type="button" id="wl-save-name-btn" class="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 cursor-pointer">Rename</button>
            </div>
          </div>

          ${!state.isAuthenticated ? `
            <div class="p-3 rounded-xl border border-amber-500/25 bg-amber-500/10 text-xs text-amber-200">
              Sign in with a MashOS Cloud account to discover nearby people across different computers, phones, and MashOS URLs. Same-browser tab discovery works offline.
            </div>
          ` : ''}

          <div class="space-y-2.5">
            ${peers.length === 0 ? `
              <div class="p-8 rounded-2xl border border-white/10 bg-slate-900/50 text-center space-y-2.5">
                <div class="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-300 flex items-center justify-center mx-auto">
                  <i data-lucide="radar" class="w-5 h-5"></i>
                </div>
                <div class="text-sm font-medium text-white">No other MashOS users or devices online right now</div>
                <p class="text-xs text-slate-400 max-w-lg mx-auto">
                  Any MashOS user signed in on another browser, device, desktop app, or tab with Discoverable enabled appears here automatically — no need for them to keep Wireless open.
                </p>
              </div>
            ` : peers.map((p, idx) => {
              const transportLabel = p.rtcConnected
                ? 'WebRTC P2P Ready'
                : p.transports.includes('ws')
                  ? 'Direct Socket + Cloud'
                  : p.transports.includes('cloud')
                    ? 'Cloud Discovery'
                    : 'Same-Browser Tab';
              const accountTag = p.isSameAccount ? 'Your Other Device' : 'Nearby User';
              return `
                <div class="p-4 rounded-2xl border ${p.paired ? 'border-emerald-500/35 bg-emerald-500/[0.04]' : 'border-white/10 bg-slate-900/60'} flex flex-wrap items-center justify-between gap-3">
                  <div class="flex items-center gap-3 min-w-0">
                    <div class="w-10 h-10 rounded-xl ${p.paired ? 'bg-emerald-500/15 text-emerald-300' : 'bg-sky-500/15 text-sky-300'} flex items-center justify-center shrink-0 text-base">
                      ${p.emoji ? `<span>${escapeHTML(p.emoji)}</span>` : '<i data-lucide="laptop" class="w-5 h-5"></i>'}
                    </div>
                    <div class="min-w-0">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="font-semibold text-sm text-white truncate">${escapeHTML(p.displayName)}</span>
                        ${p.userId ? `<span class="text-[10px] font-mono text-slate-400">${escapeHTML(p.userId)}</span>` : ''}
                        <span class="text-[10px] px-1.5 py-0.5 rounded-md border ${p.isSameAccount ? 'border-sky-500/25 bg-sky-500/10 text-sky-300' : 'border-white/10 bg-white/5 text-slate-300'}">${accountTag}</span>
                      </div>
                      <div class="text-[11px] text-slate-400 mt-0.5">
                        ${escapeHTML(p.deviceName)} · ${escapeHTML(p.platform)} · ${escapeHTML(transportLabel)} · ${p.paired ? '<span class="text-emerald-400 font-medium">Paired</span>' : 'Available'}
                      </div>
                    </div>
                  </div>
                  <div class="flex items-center gap-2 shrink-0">
                    ${p.paired ? `
                      <button type="button" data-send-idx="${idx}" class="wl-pick-file-btn px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs cursor-pointer">Send File</button>
                      <button type="button" data-disc-idx="${idx}" class="wl-disc-btn px-3 py-1.5 rounded-lg bg-white/5 hover:bg-rose-500/15 border border-white/10 text-xs text-slate-300 hover:text-rose-300 cursor-pointer">Disconnect</button>
                    ` : `
                      <button type="button" data-pair-idx="${idx}" class="wl-pair-btn px-3.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 font-medium text-xs cursor-pointer">Connect</button>
                    `}
                  </div>
                </div>
              `;
            }).join('')}
          </div>

          ${pairedPeers.length > 0 ? `
            <div class="p-4 rounded-2xl border border-white/10 bg-slate-900/60 space-y-3">
              <div class="text-xs font-semibold text-white">Send MashOS File to Paired Peer</div>
              <div class="flex flex-wrap items-center gap-2">
                <select id="wl-vfile-select" class="flex-1 min-w-[200px] bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-slate-100">
                  ${vFiles.length === 0 ? '<option value="">No files in Documents/Downloads</option>' : vFiles.map((f) => `<option value="${escapeHTML(f)}" ${selectedVirtualFile === f ? 'selected' : ''}>${escapeHTML(f)}</option>`).join('')}
                </select>
                <select id="wl-vfile-peer" class="bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-slate-100">
                  ${pairedPeers.map((p) => `<option value="${escapeHTML(p.key)}">${escapeHTML(p.displayName)} (${escapeHTML(p.deviceName)})</option>`).join('')}
                </select>
                <button type="button" id="wl-send-vfile-btn" class="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer" ${vFiles.length === 0 ? 'disabled' : ''}>Send MashOS File</button>
              </div>
            </div>
          ` : ''}

          <input id="wl-hidden-file-input" type="file" class="hidden" />
        `;
      } else if (activeTab === 'transfers') {
        const transfers = state.transfers;
        main.innerHTML = `
          ${bannerHtml}
          <div class="flex items-center justify-between">
            <div>
              <h1 class="text-lg font-semibold text-white">Wireless File Transfers</h1>
              <p class="text-xs text-slate-400">Live transfer progress, completed items saved to Home/Downloads, and failed attempts.</p>
            </div>
          </div>

          ${transfers.length === 0 ? `
            <div class="p-8 rounded-2xl border border-white/10 bg-slate-900/50 text-center text-xs text-slate-400">
              No file transfers yet. Pair with a nearby MashOS user or device to send or receive files.
            </div>
          ` : `
            <div class="space-y-2.5">
              ${transfers.map((t) => {
                const statusColor = t.status === 'completed' ? 'text-emerald-400' : t.status === 'failed' ? 'text-rose-400' : 'text-sky-400';
                return `
                  <div class="p-4 rounded-2xl border border-white/10 bg-slate-900/60 space-y-2">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div class="min-w-0">
                        <div class="font-semibold text-sm text-white truncate">${escapeHTML(t.filename)}</div>
                        <div class="text-[11px] text-slate-400 tabular-nums">
                          ${t.direction === 'send' ? 'Sent to' : 'Received from'} ${escapeHTML(t.peerName)} · ${formatWirelessSize(t.size)} · ${escapeHTML(t.channelUsed)}
                        </div>
                      </div>
                      <div class="text-right shrink-0">
                        <div class="text-xs font-semibold ${statusColor} uppercase tabular-nums">${escapeHTML(t.status)} (${t.progress}%)</div>
                        <div class="text-[10px] text-slate-500 tabular-nums">${new Date(t.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                      </div>
                    </div>

                    <div class="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div class="h-full transition-all ${t.status === 'failed' ? 'bg-rose-500' : t.status === 'completed' ? 'bg-emerald-500' : 'bg-sky-500'}" style="width:${t.progress}%"></div>
                    </div>

                    ${t.error ? `<div class="text-[11px] text-rose-300">${escapeHTML(t.error)}</div>` : ''}
                    ${t.savedPath || t.downloadUrl ? `
                      <div class="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                        <span class="text-slate-300">${t.savedPath ? `Saved: ${escapeHTML(t.savedPath)}` : ''}</span>
                        ${t.downloadUrl ? `<a href="${escapeHTML(t.downloadUrl)}" download="${escapeHTML(t.filename)}" class="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-sky-300 font-medium">Download Copy</a>` : ''}
                      </div>
                    ` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          `}
        `;
      } else {
        const btSupported = typeof (navigator as any).bluetooth?.requestDevice === 'function';
        main.innerHTML = `
          ${bannerHtml}
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 class="text-lg font-semibold text-white">Bluetooth GATT Scanner</h1>
              <p class="text-xs text-slate-400">Uses the standard Web Bluetooth API to pair and inspect GATT peripherals.</p>
            </div>
            <button type="button" id="wl-bt-scan-btn" ${btSupported ? '' : 'disabled'} class="px-4 py-2 rounded-xl ${btSupported ? 'bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer' : 'bg-slate-800 text-slate-500 cursor-not-allowed'} text-xs font-semibold flex items-center gap-2">
              <i data-lucide="bluetooth-searching" class="w-4 h-4"></i>
              <span>Scan Nearby GATT Device</span>
            </button>
          </div>

          <div class="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200 leading-relaxed">
            Browser Security Notice: Web browsers restrict Bluetooth access to user-approved GATT peripherals and do not permit raw Bluetooth OBEX file transfers. Use <strong>Nearby Peers</strong> for MashOS wireless file sharing.
          </div>

          ${!btSupported ? `
            <div class="p-6 rounded-2xl border border-white/10 bg-slate-900/50 text-xs text-slate-300">
              Web Bluetooth is unavailable in this browser or context (requires Chromium-based browser over HTTPS or localhost).
            </div>
          ` : btDevices.length === 0 ? `
            <div class="p-8 rounded-2xl border border-white/10 bg-slate-900/50 text-center text-xs text-slate-400">
              Click "Scan Nearby GATT Device" to open your browser's hardware permission picker.
            </div>
          ` : `
            <div class="space-y-2.5">
              ${btDevices.map((d, idx) => `
                <div class="p-4 rounded-2xl border border-white/10 bg-slate-900/60 flex items-center justify-between gap-3">
                  <div>
                    <div class="font-semibold text-sm text-white">${escapeHTML(d.name || 'Unnamed GATT Device')}</div>
                    <div class="text-[11px] text-slate-400 tabular-nums">ID: ${escapeHTML(d.id)} · ${d.connected ? `Connected (${d.servicesCount} services)` : 'Disconnected'}</div>
                  </div>
                  <button type="button" data-bt-idx="${idx}" class="wl-bt-toggle-btn px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${d.connected ? 'bg-rose-500/15 border-rose-500/30 text-rose-300' : 'bg-sky-500/15 border-sky-500/30 text-sky-300'}">
                    ${d.connected ? 'Disconnect' : 'Connect GATT'}
                  </button>
                </div>
              `).join('')}
            </div>
          `}
        `;
      }

      refreshIcons(main);
      bindPaneEvents();
    };

    const bindPaneEvents = () => {
      winEl.querySelector('#wl-dismiss-status')?.addEventListener('click', () => {
        btStatusMessage = null;
        wirelessService.clearStatusMessage();
        renderPane();
      });
      winEl.querySelector('#wl-clear-outgoing')?.addEventListener('click', () => {
        wirelessService.clearOutgoingCode();
      });
      winEl.querySelector('#wl-scan-now-btn')?.addEventListener('click', () => {
        void wirelessService.scanNow();
      });

      winEl.querySelector('#wl-save-name-btn')?.addEventListener('click', () => {
        const input = winEl.querySelector('#wl-device-name-input') as HTMLInputElement | null;
        if (!input?.value.trim()) return;
        wirelessService.setDeviceName(input.value);
      });

      const peers = wirelessService.getState().peers;
      const incoming = wirelessService.getState().incomingRequests;

      winEl.querySelectorAll('.wl-pair-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.pairIdx);
          if (peers[idx]) void wirelessService.requestPairing(peers[idx]);
        });
      });
      winEl.querySelectorAll('.wl-disc-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.discIdx);
          if (peers[idx]) void wirelessService.disconnectPeer(peers[idx]);
        });
      });

      winEl.querySelectorAll('.wl-accept-pair').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.acceptReq);
          if (incoming[idx]) void wirelessService.respondPairing(incoming[idx], true);
        });
      });
      winEl.querySelectorAll('.wl-decline-pair').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.declineReq);
          if (incoming[idx]) void wirelessService.respondPairing(incoming[idx], false);
        });
      });

      const hiddenInput = winEl.querySelector('#wl-hidden-file-input') as HTMLInputElement | null;
      winEl.querySelectorAll('.wl-pick-file-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number((btn as HTMLElement).dataset.sendIdx);
          if (!peers[idx]) return;
          pendingSendPeer = peers[idx];
          hiddenInput?.click();
        });
      });

      hiddenInput?.addEventListener('change', async () => {
        const file = hiddenInput.files?.[0];
        const target = pendingSendPeer;
        pendingSendPeer = null;
        hiddenInput.value = '';
        if (!file || !target) return;
        const buf = await file.arrayBuffer();
        const ok = await wirelessService.sendFileToPeer(target, {
          name: file.name,
          mime: file.type || 'application/octet-stream',
          buffer: buf
        });
        if (ok) activeTab = 'transfers';
        renderPane();
      });

      winEl.querySelector('#wl-send-vfile-btn')?.addEventListener('click', async () => {
        const pathSel = winEl.querySelector('#wl-vfile-select') as HTMLSelectElement | null;
        const peerSel = winEl.querySelector('#wl-vfile-peer') as HTMLSelectElement | null;
        const filePath = pathSel?.value || '';
        const peerKey = peerSel?.value || '';
        const target = peers.find((p) => p.key === peerKey && p.paired);
        if (!filePath || !target) return;
        selectedVirtualFile = filePath;
        const node = filesystem.getNode(filePath);
        if (!node || node.type !== 'file') return;

        let buffer: ArrayBuffer;
        const content = node.content || '';
        if (content.startsWith('data:')) {
          const resp = await fetch(content);
          buffer = await resp.arrayBuffer();
        } else {
          buffer = new TextEncoder().encode(content).buffer;
        }
        const ok = await wirelessService.sendFileToPeer(target, {
          name: node.name,
          mime: node.mime || 'text/plain',
          buffer
        });
        if (ok) activeTab = 'transfers';
        renderPane();
      });

      winEl.querySelector('#wl-bt-scan-btn')?.addEventListener('click', async () => {
        const navAny = navigator as any;
        if (!navAny.bluetooth?.requestDevice) return;
        try {
          const device = await navAny.bluetooth.requestDevice({ acceptAllDevices: true });
          let connected = false;
          let servicesCount = 0;
          if (device.gatt) {
            const server = await device.gatt.connect();
            connected = !!server?.connected;
            try {
              const services = await server.getPrimaryServices();
              servicesCount = services.length;
            } catch { /* device may expose restricted UUIDs */ }
          }
          const existingIdx = btDevices.findIndex((d) => d.id === device.id);
          const entry: BluetoothDeviceEntry = {
            id: device.id,
            name: device.name || 'Bluetooth Device',
            connected,
            servicesCount,
            deviceRef: device
          };
          if (existingIdx >= 0) btDevices[existingIdx] = entry;
          else btDevices.unshift(entry);
          btStatusMessage = { tone: 'success', text: `Connected GATT profile for ${entry.name}.` };
          renderPane();
        } catch (err: any) {
          btStatusMessage = { tone: 'error', text: err?.message || 'Bluetooth device selection cancelled.' };
          renderPane();
        }
      });

      winEl.querySelectorAll('.wl-bt-toggle-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const idx = Number((btn as HTMLElement).dataset.btIdx);
          const item = btDevices[idx];
          if (!item?.deviceRef?.gatt) return;
          if (item.connected) {
            item.deviceRef.gatt.disconnect();
            item.connected = false;
          } else {
            try {
              const srv = await item.deviceRef.gatt.connect();
              item.connected = !!srv?.connected;
            } catch (err: any) {
              btStatusMessage = { tone: 'error', text: err?.message || 'Could not reconnect GATT device.' };
            }
          }
          renderPane();
        });
      });
    };

    winEl.querySelectorAll('.wl-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = (btn as HTMLElement).dataset.wlTab as 'nearby' | 'transfers' | 'bluetooth';
        winEl.querySelectorAll('.wl-nav-btn').forEach((b) => {
          const isCurr = (b as HTMLElement).dataset.wlTab === activeTab;
          b.className = isCurr
            ? 'wl-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium bg-sky-500/15 text-sky-300 border border-sky-500/25 cursor-pointer whitespace-nowrap shrink-0'
            : 'wl-nav-btn w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer whitespace-nowrap shrink-0';
        });
        renderPane();
      });
    });

    winEl.querySelector('#wl-discoverable-toggle')?.addEventListener('change', (e) => {
      wirelessService.setDiscoverable((e.target as HTMLInputElement).checked);
    });

    const unsub = wirelessService.subscribe(() => {
      // Avoid blowing away user focus if typing into device rename input on nearby tab
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl && activeEl.id === 'wl-device-name-input' && winEl.contains(activeEl)) {
        updateConnStatusUI();
        return;
      }
      renderPane();
    });

    const observer = new MutationObserver(() => {
      if (!document.body.contains(winEl)) {
        unsub();
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    renderPane();
  }
};
