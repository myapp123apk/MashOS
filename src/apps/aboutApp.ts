import type { AppDefinition } from '../core/types.ts';
import { refreshIcons } from '../core/utils.ts';

export const aboutApp: AppDefinition = {
  id: 'about',
  name: 'About MashOS',
  icon: 'info',
  width: '580px',
  height: '520px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-900 text-white select-none overflow-y-auto" id="mash-about-main">
        <!-- Top Hero with Glowing DNA & Badge -->
        <div class="relative p-6 bg-gradient-to-b from-indigo-950 via-slate-900 to-slate-900 border-b border-white/10 flex flex-col items-center text-center">
          <div class="relative w-20 h-20 rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 flex items-center justify-center text-4xl shadow-2xl mb-3">
            <span class="animate-pulse">🧬</span>
            <div class="absolute -bottom-1 -right-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-blue-500 text-white shadow-sm border border-slate-900">
              v1.8.0
            </div>
          </div>

          <h2 class="text-2xl font-black tracking-tight text-white">MashOS</h2>
          <p class="text-xs text-indigo-300 font-medium mt-0.5">Cloud Web Operating Environment</p>
          <div class="flex items-center space-x-2 mt-2">
            <span class="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 border border-white/15 text-gray-300">Edition 2026</span>
            <span class="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">Stable Release</span>
          </div>
        </div>

        <div class="p-5 space-y-4 flex-1">
          <!-- Developer Profile Card -->
          <div class="p-4 bg-white/5 border border-white/10 rounded-2xl backdrop-blur-xl">
            <div class="flex items-center justify-between mb-3 pb-2 border-b border-white/10">
              <span class="text-[10px] font-bold uppercase tracking-wider text-indigo-400 flex items-center space-x-1.5">
                <i data-lucide="code" class="w-3.5 h-3.5"></i>
                <span>Creator & Lead Developer</span>
              </span>
              <span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-500/20 text-blue-300 border border-blue-400/30">
                13 year old (2026)
              </span>
            </div>

            <div class="flex items-start space-x-3.5">
              <div class="w-12 h-12 rounded-xl bg-gradient-to-tr from-purple-500 to-indigo-600 flex items-center justify-center text-white font-extrabold text-lg shadow-md shrink-0">
                DM
              </div>
              <div class="flex-1 min-w-0">
                <div class="flex items-center space-x-2 flex-wrap">
                  <h3 class="text-sm font-bold text-white">Darsh Mulgaonkar</h3>
                  <span class="text-[11px] text-gray-400">(Creator)</span>
                </div>

                <!-- Email Row with Click & Copy -->
                <div class="mt-1.5 flex items-center space-x-2">
                  <i data-lucide="mail" class="w-3.5 h-3.5 text-gray-400 shrink-0"></i>
                  <a href="mailto:albus.severus.potter1239@gmail.com" class="text-xs text-sky-400 hover:text-sky-300 underline underline-offset-2 truncate select-text">
                    albus.severus.potter1239@gmail.com
                  </a>
                  <button onclick="navigator.clipboard?.writeText('albus.severus.potter1239@gmail.com');"
                    title="Copy Email" class="p-1 hover:bg-white/10 rounded text-gray-400 hover:text-white transition cursor-pointer">
                    <i data-lucide="copy" class="w-3 h-3"></i>
                  </button>
                </div>

                <p class="text-[11px] text-gray-400 mt-2 leading-relaxed">
                  Creator and visionary of MashOS. Designed as an authentic, high-performance web operating environment combining desktop multitasking, real cloud storage, and interactive 3D computing.
                </p>
              </div>
            </div>
          </div>

          <!-- Specs List -->
          <div class="p-4 bg-white/5 border border-white/10 rounded-2xl text-xs space-y-2">
            <h4 class="text-[10px] font-bold uppercase tracking-wider text-gray-400">Environment Details</h4>
            <div class="grid grid-cols-2 gap-2 text-[11px]">
              <div class="p-2 bg-black/30 rounded-xl border border-white/5">
                <span class="text-gray-400">Kernel:</span>
                <span class="font-mono text-gray-200 ml-1">MashOS Sandbox</span>
              </div>
              <div class="p-2 bg-black/30 rounded-xl border border-white/5">
                <span class="text-gray-400">Cloud DB:</span>
                <span class="text-emerald-400 ml-1">Firebase Firestore</span>
              </div>
              <div class="p-2 bg-black/30 rounded-xl border border-white/5">
                <span class="text-gray-400">AI Engine:</span>
                <span class="text-purple-300 ml-1">ATLAS & Gemini</span>
              </div>
              <div class="p-2 bg-black/30 rounded-xl border border-white/5">
                <span class="text-gray-400">3D Physics:</span>
                <span class="text-sky-300 ml-1">Three.js WebGL</span>
              </div>
            </div>
          </div>

          <!-- Quick Action Buttons -->
          <div class="flex items-center justify-between pt-1">
            <button onclick="window.MashCore?.apps?.open('settings');" class="px-3.5 py-2 bg-white/10 hover:bg-white/20 rounded-xl text-xs font-semibold text-gray-200 transition cursor-pointer flex items-center space-x-1.5">
              <i data-lucide="settings" class="w-3.5 h-3.5"></i>
              <span>System Settings</span>
            </button>
            <button onclick="window.MashCore?.apps?.open('diagnostics');" class="px-3.5 py-2 bg-white/10 hover:bg-white/20 rounded-xl text-xs font-semibold text-gray-200 transition cursor-pointer flex items-center space-x-1.5">
              <i data-lucide="activity" class="w-3.5 h-3.5 text-emerald-400"></i>
              <span>Diagnostics</span>
            </button>
            <a href="mailto:albus.severus.potter1239@gmail.com?subject=MashOS%20Feedback" class="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 rounded-xl text-xs font-semibold text-white transition cursor-pointer flex items-center space-x-1.5">
              <i data-lucide="send" class="w-3.5 h-3.5"></i>
              <span>Contact Darsh</span>
            </a>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    refreshIcons(document.getElementById('mash-about-main'));
  }
};
