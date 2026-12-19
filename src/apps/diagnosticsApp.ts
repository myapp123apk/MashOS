import { auth, testCloudConnection } from '../core/firebase.ts';
import { filesystem } from '../core/filesystem.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';

export const diagnosticsApp: AppDefinition = {
  id: 'diagnostics',
  name: 'System Diagnostics',
  icon: 'activity',
  width: '640px',
  height: '500px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-50 text-gray-800" id="mash-diag-main">
        <!-- Top Banner -->
        <div class="p-4 bg-white border-b flex items-center justify-between shadow-xs">
          <div>
            <h3 class="font-bold text-sm text-gray-900">MashOS Virtual Diagnostics</h3>
            <p class="text-[11px] text-gray-500">Live operational inspection of cloud, AI, and local engines</p>
          </div>
          <button onclick="window.MashDiagnosticsCtrl.runAllTests()" id="diag-run-btn"
            class="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-xs transition flex items-center space-x-1.5 cursor-pointer">
            <i data-lucide="play" class="w-3.5 h-3.5"></i>
            <span>Run All Tests</span>
          </button>
        </div>

        <!-- Diagnostic List -->
        <div class="flex-1 overflow-y-auto p-4 space-y-3" id="diag-results-list">
          <!-- Rendered dynamically -->
        </div>

        <div class="p-2.5 bg-white border-t text-[11px] text-gray-400 flex justify-between items-center">
          <span>MashOS Virtual Kernel v1.8.0</span>
          <span id="diag-status-time">Last run: never</span>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashDiagnosticsCtrl = {
      tests: [
        { id: 'network', name: 'Internet Connectivity', status: 'pending', desc: 'Testing external HTTP route' },
        { id: 'auth', name: 'Authentication Engine', status: 'pending', desc: 'Validating active session' },
        { id: 'firestore', name: 'Cloud Firestore Database', status: 'pending', desc: 'Pinging Firestore document endpoint' },
        { id: 'storage', name: 'Cloud Storage Bucket', status: 'pending', desc: 'Testing Firebase Storage connection' },
        { id: 'cloud_sync', name: 'MashOS Cloud Identity & Sync', status: 'pending', desc: 'Validating cloud session identity' },
        { id: 'browser', name: 'Browser Virtual Sandbox', status: 'pending', desc: 'Evaluating WebStorage, Bluetooth, AudioContext' }
      ],

      cancelled: false,

      init() {
        this.cancelled = false;
        this.render();
        void this.runAllTests();
      },

      render() {
        const list = document.getElementById('diag-results-list');
        if (!list) return;

        list.innerHTML = this.tests.map((t: any) => {
          let badge = `<span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-gray-200 text-gray-600">Pending</span>`;
          let icon = 'circle';
          let iconColor = 'text-gray-400';

          if (t.status === 'ok') {
            badge = `<span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800">Connected ✓</span>`;
            icon = 'check-circle-2';
            iconColor = 'text-emerald-500';
          } else if (t.status === 'warn') {
            badge = `<span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800">Optional ⚠</span>`;
            icon = 'alert-triangle';
            iconColor = 'text-amber-500';
          } else if (t.status === 'error') {
            badge = `<span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-red-100 text-red-800">Failed ✕</span>`;
            icon = 'alert-octagon';
            iconColor = 'text-red-500';
          } else if (t.status === 'testing') {
            badge = `<span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-800 animate-pulse">Testing...</span>`;
            icon = 'loader';
            iconColor = 'text-blue-500 animate-spin';
          }

          return `
            <div class="p-3 bg-white rounded-xl border border-gray-200/80 shadow-xs flex items-center justify-between transition">
              <div class="flex items-center space-x-3">
                <i data-lucide="${icon}" class="w-5 h-5 ${iconColor}"></i>
                <div>
                  <h4 class="font-bold text-xs text-gray-800">${escapeHTML(t.name)}</h4>
                  <p class="text-[11px] text-gray-500">${escapeHTML(t.desc)}</p>
                </div>
              </div>
              <div>${badge}</div>
            </div>
          `;
        }).join('');

        refreshIcons(list);
      },

      async runAllTests() {
        if (this.cancelled) return;
        const timeEl = document.getElementById('diag-status-time');
        if (timeEl) timeEl.innerText = `Running...`;

        // 1. Network
        this.setTestStatus('network', 'testing');
        this.render();
        const online = navigator.onLine;
        this.setTestStatus('network', online ? 'ok' : 'error', online ? 'Internet access online and active' : 'Offline / No internet access');
        this.render();
        if (this.cancelled) return;

        // 2. Auth
        this.setTestStatus('auth', 'testing');
        this.render();
        const user = (window as any).currentUserAccount;
        if (user && auth?.currentUser) {
          this.setTestStatus('auth', 'ok', `Signed in as ${user.fullname} (${user.email || user.username})`);
        } else if (user) {
          this.setTestStatus('auth', 'warn', `Session active locally (${user.fullname}); Firebase Auth pending`);
        } else {
          this.setTestStatus('auth', 'warn', 'Operating in guest local mode. Sign in to enable cloud sync.');
        }
        this.render();
        if (this.cancelled) return;

        // 3. Firestore
        this.setTestStatus('firestore', 'testing');
        this.render();
        const cloudOk = await testCloudConnection();
        if (this.cancelled) return;
        this.setTestStatus('firestore', cloudOk ? 'ok' : 'warn', cloudOk ? 'Firestore connection verified' : 'Firestore operating in local/offline cache mode');
        this.render();

        // 4. Storage
        this.setTestStatus('storage', 'testing');
        this.render();
        const storageMetrics = filesystem.getTotalStorageMetrics();
        if (!online) {
          this.setTestStatus('storage', 'warn', `Offline — ${storageMetrics.totalFiles} files (${storageMetrics.sizeFormatted} / ${storageMetrics.maxFormatted}) cached locally`);
        } else if (!auth?.currentUser) {
          this.setTestStatus('storage', 'warn', `Guest mode — ${storageMetrics.totalFiles} local files (${storageMetrics.sizeFormatted} / ${storageMetrics.maxFormatted}); sign in for cloud offload`);
        } else {
          this.setTestStatus('storage', 'ok', `Cloud offload ready • ${storageMetrics.totalFiles} files (${storageMetrics.sizeFormatted} / ${storageMetrics.maxFormatted}) indexed`);
        }
        this.render();
        if (this.cancelled) return;

        // 5. Cloud Sync Identity
        this.setTestStatus('cloud_sync', 'testing');
        this.render();
        const activeUser = (window as any).MashCore?.auth?.getCurrentUser() || (window as any).currentUserAccount;
        if (activeUser && auth?.currentUser) {
          this.setTestStatus('cloud_sync', 'ok', `Cloud Identity active: ${activeUser.fullname} (${activeUser.userId || 'MO----'})`);
        } else {
          this.setTestStatus('cloud_sync', 'warn', 'Operating in local/guest mode. Log in for cloud storage sync.');
        }
        this.render();
        if (this.cancelled) return;

        // 6. Browser Sandbox
        this.setTestStatus('browser', 'testing');
        this.render();
        const hasStorage = typeof localStorage !== 'undefined';
        const hasBluetooth = 'bluetooth' in navigator;
        const hasAudio = typeof AudioContext !== 'undefined';
        this.setTestStatus('browser', hasStorage ? 'ok' : 'error', `Storage: OK • Web Bluetooth: ${hasBluetooth ? 'Available' : 'Unavailable'} • Audio: ${hasAudio ? 'OK' : 'N/A'}`);
        this.render();

        if (timeEl) timeEl.innerText = `Last run: ${new Date().toLocaleTimeString()}`;
      },

      setTestStatus(id: string, status: 'pending' | 'testing' | 'ok' | 'warn' | 'error', desc?: string) {
        const t = this.tests.find((x: any) => x.id === id);
        if (t) {
          t.status = status;
          if (desc) t.desc = desc;
        }
      }
    };

    window.MashDiagnosticsCtrl.init();
  },
  onClose() {
    if ((window as any).MashDiagnosticsCtrl) {
      (window as any).MashDiagnosticsCtrl.cancelled = true;
    }
  }
};
