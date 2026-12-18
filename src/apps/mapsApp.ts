// MashOS Inbuilt Maps Application
// Powered by Leaflet & MapTiler API Engine with global geocoding, places search,
// satellite/hybrid/streets/topo tile layers, GPS location, route directions, and bookmarks.

import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';
import { notifications } from '../core/notifications.ts';
import { userCloudSync } from '../core/userCloudSync.ts';

declare const L: any;

export interface PlaceResult {
  id: string;
  name: string;
  displayName: string;
  lat: number;
  lon: number;
  type?: string;
  category?: string;
}

export interface SavedPlace {
  id: string;
  name: string;
  address: string;
  lat: number;
  lon: number;
  savedAt: number;
}

export const mapsApp: AppDefinition = {
  id: 'maps',
  name: 'Maps',
  icon: 'map',
  width: '940px',
  height: '620px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-900 text-slate-100 font-sans select-none overflow-hidden relative" id="mash-maps-root">
        <!-- Top Navigation & Search Toolbar -->
        <div class="h-13 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 px-3.5 flex items-center justify-between gap-3 shrink-0 z-30 shadow-md">
          <!-- Logo & Brand -->
          <div class="flex items-center space-x-2 shrink-0">
            <div class="w-8 h-8 rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-600 flex items-center justify-center text-white shadow-sm">
              <i data-lucide="map-pin" class="w-4 h-4"></i>
            </div>
            <div class="hidden sm:block leading-tight">
              <div class="font-bold text-xs text-white flex items-center space-x-1">
                <span>Maps</span>
                <span class="text-[9px] px-1 py-0.2 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded font-mono">MapTiler</span>
              </div>
              <div class="text-[10px] text-slate-400">Places & Exploration</div>
            </div>
          </div>

          <!-- Omnibox Search Bar -->
          <div class="flex-1 max-w-md relative">
            <div class="relative flex items-center">
              <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none"></i>
              <input type="text" id="maps-search-input"
                placeholder="Search places, addresses, or landmarks..."
                onkeydown="if(event.key==='Enter') window.MashMapsCtrl.handleSearch()"
                class="w-full pl-9 pr-8 py-1.5 bg-slate-800/90 hover:bg-slate-800 focus:bg-slate-950 border border-slate-700/80 focus:border-emerald-500 rounded-xl text-xs text-white placeholder-slate-400 outline-none transition" />
              <button onclick="window.MashMapsCtrl.clearSearch()" id="maps-search-clear"
                class="hidden absolute right-2.5 text-slate-400 hover:text-white cursor-pointer">
                <i data-lucide="x" class="w-3.5 h-3.5"></i>
              </button>
            </div>

            <!-- Instant Search Autocomplete Dropdown -->
            <div id="maps-search-dropdown" class="hidden absolute top-full left-0 right-0 mt-1 bg-slate-900/95 border border-slate-700 rounded-xl shadow-2xl overflow-hidden z-50 text-xs divide-y divide-slate-800 backdrop-blur-md">
              <div id="maps-search-results-list" class="max-h-64 overflow-y-auto"></div>
            </div>
          </div>

          <!-- Quick Actions & Style Toggle -->
          <div class="flex items-center space-x-1.5 shrink-0">
            <!-- Map Layer Style Selector -->
            <div class="relative">
              <select id="maps-layer-select" onchange="window.MashMapsCtrl.setLayer(this.value)"
                class="bg-slate-800 hover:bg-slate-750 text-white text-xs px-2.5 py-1.5 rounded-xl border border-slate-700 outline-none cursor-pointer font-medium">
                <option value="streets">🗺️ Streets</option>
                <option value="satellite">🛰️ Satellite</option>
                <option value="topo">🏔️ Topo</option>
                <option value="dark">🌙 Dark</option>
                <option value="light">☀️ Light</option>
              </select>
            </div>

            <!-- GPS Locate Me Button -->
            <button onclick="window.MashMapsCtrl.locateMe()" title="My Location (GPS)"
              class="p-2 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 hover:text-emerald-400 border border-slate-700 rounded-xl transition cursor-pointer">
              <i data-lucide="crosshair" class="w-4 h-4"></i>
            </button>

            <!-- Directions Modal Button -->
            <button onclick="window.MashMapsCtrl.toggleDirectionsPanel()" title="Directions & Routes"
              class="p-2 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 hover:text-blue-400 border border-slate-700 rounded-xl transition cursor-pointer">
              <i data-lucide="navigation" class="w-4 h-4"></i>
            </button>

            <!-- Bookmarks / Saved Places Button -->
            <button onclick="window.MashMapsCtrl.toggleBookmarksPanel()" title="Saved Places"
              class="p-2 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 hover:text-amber-400 border border-slate-700 rounded-xl transition cursor-pointer">
              <i data-lucide="bookmark" class="w-4 h-4"></i>
            </button>
          </div>
        </div>

        <!-- Main Map Area + Floating Overlays -->
        <div class="flex-1 relative w-full h-full min-h-0 bg-slate-950">
          <!-- Leaflet Canvas Target Container -->
          <div id="maps-canvas-container" class="absolute inset-0 w-full h-full z-10"></div>

          <!-- Loading Spinner -->
          <div id="maps-loading-indicator" class="hidden absolute top-4 left-1/2 -translate-x-1/2 z-40 bg-slate-900/90 border border-slate-700 px-4 py-2 rounded-xl shadow-xl flex items-center space-x-2 text-xs text-white backdrop-blur-md">
            <i data-lucide="loader" class="w-4 h-4 text-emerald-400 animate-spin"></i>
            <span id="maps-loading-label">Searching places...</span>
          </div>

          <!-- Floating Directions Panel (Drawer) -->
          <div id="maps-directions-panel" class="hidden absolute top-3 left-3 z-30 w-80 bg-slate-900/95 border border-slate-700/80 rounded-2xl shadow-2xl p-4 text-xs space-y-3 backdrop-blur-md animate-pop">
            <div class="flex items-center justify-between border-b border-slate-800 pb-2">
              <div class="font-bold text-sm text-white flex items-center space-x-1.5">
                <i data-lucide="navigation" class="w-4 h-4 text-blue-400"></i>
                <span>Get Directions</span>
              </div>
              <button onclick="window.MashMapsCtrl.toggleDirectionsPanel()" class="text-slate-400 hover:text-white cursor-pointer">
                <i data-lucide="x" class="w-4 h-4"></i>
              </button>
            </div>

            <div class="space-y-2">
              <div>
                <label class="text-[10px] uppercase font-bold text-slate-400">Start (A)</label>
                <div class="flex space-x-1.5 mt-0.5">
                  <input type="text" id="maps-dir-start" placeholder="Starting point (e.g. Current Location)"
                    class="flex-1 px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-blue-500" />
                  <button onclick="window.MashMapsCtrl.useCurrentLocationForStart()" title="Use GPS"
                    class="p-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-slate-300 hover:text-white cursor-pointer">
                    <i data-lucide="crosshair" class="w-3.5 h-3.5"></i>
                  </button>
                </div>
              </div>

              <div>
                <label class="text-[10px] uppercase font-bold text-slate-400">Destination (B)</label>
                <input type="text" id="maps-dir-dest" placeholder="Destination point or address"
                  class="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-blue-500 mt-0.5" />
              </div>
            </div>

            <button onclick="window.MashMapsCtrl.calculateRoute()"
              class="w-full py-2 bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-xl transition cursor-pointer flex items-center justify-center space-x-1.5 shadow-md">
              <i data-lucide="route" class="w-4 h-4"></i>
              <span>Calculate Route</span>
            </button>

            <!-- Route Summary Result -->
            <div id="maps-route-summary" class="hidden p-3 bg-slate-800/80 rounded-xl border border-slate-700 space-y-1.5">
              <div class="flex justify-between items-center">
                <span class="text-slate-400">Distance:</span>
                <span class="font-bold text-white text-sm" id="maps-route-distance">-- km</span>
              </div>
              <div class="flex justify-between items-center">
                <span class="text-slate-400">Est. Driving:</span>
                <span class="font-bold text-emerald-400" id="maps-route-duration">-- mins</span>
              </div>
              <div class="flex justify-between items-center text-[11px]">
                <span class="text-slate-400">Est. Walking:</span>
                <span class="text-slate-300" id="maps-route-walk">-- hours</span>
              </div>
            </div>
          </div>

          <!-- Floating Saved Places Panel (Drawer) -->
          <div id="maps-bookmarks-panel" class="hidden absolute top-3 right-3 z-30 w-76 bg-slate-900/95 border border-slate-700/80 rounded-2xl shadow-2xl p-4 text-xs space-y-3 backdrop-blur-md animate-pop">
            <div class="flex items-center justify-between border-b border-slate-800 pb-2">
              <div class="font-bold text-sm text-white flex items-center space-x-1.5">
                <i data-lucide="bookmark" class="w-4 h-4 text-amber-400"></i>
                <span>Saved Places</span>
              </div>
              <button onclick="window.MashMapsCtrl.toggleBookmarksPanel()" class="text-slate-400 hover:text-white cursor-pointer">
                <i data-lucide="x" class="w-4 h-4"></i>
              </button>
            </div>
            <div id="maps-bookmarks-list" class="max-h-64 overflow-y-auto space-y-2">
              <p class="text-slate-400 text-center py-4">No saved places yet.<br><span class="text-[10px]">Click any place to bookmark it!</span></p>
            </div>
          </div>

          <!-- Selected Place Card (Bottom-Left Float) -->
          <div id="maps-place-card" class="hidden absolute bottom-5 left-4 z-30 max-w-sm w-full bg-slate-900/95 border border-slate-700 rounded-2xl shadow-2xl p-4 text-xs backdrop-blur-md animate-pop space-y-2.5">
            <div class="flex items-start justify-between">
              <div class="min-w-0 flex-1 pr-2">
                <h4 class="font-bold text-sm text-white truncate" id="maps-card-title">Selected Location</h4>
                <p class="text-[11px] text-slate-400 mt-0.5 line-clamp-2" id="maps-card-address">Address details</p>
              </div>
              <button onclick="document.getElementById('maps-place-card').classList.add('hidden')" class="text-slate-400 hover:text-white cursor-pointer">
                <i data-lucide="x" class="w-4 h-4"></i>
              </button>
            </div>

            <div class="text-[10px] font-mono text-emerald-400 bg-emerald-950/50 px-2 py-1 rounded border border-emerald-500/30 flex items-center justify-between">
              <span id="maps-card-coords">Lat, Lon</span>
              <button onclick="window.MashMapsCtrl.copyCoords()" class="text-emerald-300 hover:text-white underline cursor-pointer">Copy</button>
            </div>

            <div class="flex space-x-2 pt-1">
              <button onclick="window.MashMapsCtrl.setAsDestination()"
                class="flex-1 py-1.5 bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-xl text-center transition cursor-pointer flex items-center justify-center space-x-1">
                <i data-lucide="navigation" class="w-3.5 h-3.5"></i>
                <span>Directions</span>
              </button>
              <button onclick="window.MashMapsCtrl.bookmarkCurrentPlace()" id="maps-card-bookmark-btn"
                class="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-semibold rounded-xl transition cursor-pointer flex items-center space-x-1">
                <i data-lucide="star" class="w-3.5 h-3.5"></i>
                <span>Save</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Bottom Status Bar -->
        <div class="h-6 bg-slate-950 border-t border-slate-800/80 px-3 text-[10px] text-slate-400 flex items-center justify-between z-20 shrink-0 font-mono">
          <div class="flex items-center space-x-2">
            <span id="maps-status-coords">Cursor: --°N, --°E</span>
            <span>•</span>
            <span id="maps-status-zoom">Zoom: 12</span>
          </div>
          <div class="flex items-center space-x-2 text-slate-400">
            <span id="maps-status-engine">Engine: MapTiler Vector/Raster Tiles</span>
            <span>•</span>
            <span>© MapTiler © OpenStreetMap</span>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashMapsCtrl = {
      map: null as any,
      activeLayer: null as any,
      activeStyle: 'streets',
      markers: [] as any[],
      routePolyline: null as any,
      currentPlace: null as PlaceResult | null,
      userLocationMarker: null as any,
      userAccuracyCircle: null as any,
      geoWatchId: null as number | null,
      geoRefineTimer: null as any,
      userLocateSeq: 0,
      savedPlaces: [] as SavedPlace[],
      debounceTimer: null as any,
      initRetryTimer: null as any,
      serverMapTilerEnabled: false,

      getMapsCloudState(): { lat?: number; lon?: number; zoom?: number; savedPlaces?: SavedPlace[] } {
        return userCloudSync.getAppState('maps', {});
      },

      saveMapsCloudPatch(patch: { lat?: number; lon?: number; zoom?: number; savedPlaces?: SavedPlace[] }) {
        const cur = this.getMapsCloudState();
        userCloudSync.setAppState('maps', { ...cur, ...patch });
      },

      init() {
        this.loadSavedPlaces();
        this.initLeaflet();
        this.syncMapProviderConfig();
      },

      async syncMapProviderConfig() {
        try {
          const resp = await fetch('/api/maps/config', { credentials: 'include' });
          if (resp.ok) {
            const cfg = await resp.json();
            if (cfg && cfg.hasMapTilerKey && !this.serverMapTilerEnabled) {
              this.serverMapTilerEnabled = true;
              this.setLayer(this.activeStyle);
            }
          }
        } catch { /* use open tile fallback */ }
      },

      initLeaflet() {
        const container = document.getElementById('maps-canvas-container');
        if (!container) return;

        // Ensure Leaflet is loaded
        if (typeof L === 'undefined') {
          this.initRetryTimer = setTimeout(() => this.initLeaflet(), 200);
          return;
        }

        // Avoid re-initializing existing map
        if (this.map) {
          try { this.map.remove(); } catch { /* ignore */ }
          this.map = null;
        }

        // Default coordinate: London / Greenwich or last saved
        const mState = this.getMapsCloudState();
        const lastLat = typeof mState.lat === 'number' && !isNaN(mState.lat) ? mState.lat : 51.505;
        const lastLon = typeof mState.lon === 'number' && !isNaN(mState.lon) ? mState.lon : -0.09;
        const lastZoom = typeof mState.zoom === 'number' && !isNaN(mState.zoom) ? mState.zoom : 13;

        this.map = L.map('maps-canvas-container', {
          zoomControl: false,
          attributionControl: false
        }).setView([lastLat, lastLon], lastZoom);

        // Add custom sleek zoom controls to bottom-right
        L.control.zoom({ position: 'bottomright' }).addTo(this.map);

        // Attach tile layer
        this.setLayer(this.activeStyle);

        // Mousemove coordinate tracking
        this.map.on('mousemove', (e: any) => {
          const coordsEl = document.getElementById('maps-status-coords');
          if (coordsEl) {
            coordsEl.innerText = `Cursor: ${e.latlng.lat.toFixed(4)}°N, ${e.latlng.lng.toFixed(4)}°E`;
          }
        });

        // Zoom change tracking
        this.map.on('zoomend', () => {
          const zoomEl = document.getElementById('maps-status-zoom');
          if (zoomEl && this.map) {
            zoomEl.innerText = `Zoom: ${this.map.getZoom()}`;
            this.saveMapsCloudPatch({ zoom: this.map.getZoom() });
          }
        });

        // Moveend tracking to remember position
        this.map.on('moveend', () => {
          if (this.map) {
            const center = this.map.getCenter();
            this.saveMapsCloudPatch({ lat: center.lat, lon: center.lng });
          }
        });

        // Click on map to drop a pin and inspect place
        this.map.on('click', async (e: any) => {
          this.handleMapClick(e.latlng.lat, e.latlng.lng);
        });

        // Invalidate map size after window render animation completes
        setTimeout(() => {
          if (this.map) this.map.invalidateSize();
        }, 300);

        // Search input keydown listener
        const input = document.getElementById('maps-search-input') as HTMLInputElement | null;
        if (input) {
          input.addEventListener('input', () => {
            const clearBtn = document.getElementById('maps-search-clear');
            if (clearBtn) clearBtn.classList.toggle('hidden', !input.value);

            if (this.debounceTimer) clearTimeout(this.debounceTimer);
            if (input.value.trim().length >= 2) {
              this.debounceTimer = setTimeout(() => this.autocompleteSearch(input.value.trim()), 300);
            } else {
              this.hideSearchDropdown();
            }
          });
        }
      },

      setLayer(style: string) {
        if (!this.map || typeof L === 'undefined') return;
        this.activeStyle = style;

        if (this.activeLayer) {
          this.map.removeLayer(this.activeLayer);
        }

        let tileUrl = '';
        let maxZoom = 19;

        if (this.serverMapTilerEnabled) {
          const safeStyle = ['streets', 'satellite', 'topo', 'dark', 'light'].includes(style) ? style : 'streets';
          tileUrl = `/api/maps/tiles/${safeStyle}/{z}/{x}/{y}`;
        } else {
          switch (style) {
            case 'dark':
              tileUrl = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
              break;
            case 'light':
              tileUrl = 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';
              break;
            case 'satellite':
              tileUrl = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
              break;
            case 'topo':
              tileUrl = 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png';
              maxZoom = 17;
              break;
            case 'streets':
            default:
              tileUrl = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
              break;
          }
        }

        this.activeLayer = L.tileLayer(tileUrl, {
          maxZoom,
          subdomains: ['a', 'b', 'c']
        }).addTo(this.map);

        const statusEngine = document.getElementById('maps-status-engine');
        if (statusEngine) {
          statusEngine.innerText = this.serverMapTilerEnabled ? 'Engine: MapTiler Server Proxy' : 'Engine: OpenStreetMap / Carto';
        }
      },

      async handleSearch() {
        const input = document.getElementById('maps-search-input') as HTMLInputElement | null;
        const q = input?.value?.trim();
        if (!q) return;
        this.hideSearchDropdown();
        this.showLoading(`Searching "${q}"...`);

        try {
          const results = await this.queryGeocode(q);
          this.hideLoading();
          if (results.length > 0) {
            this.selectPlace(results[0]);
          } else {
            notifications.add("Maps", `No places found for "${q}". Try another query.`, "warning");
          }
        } catch (err) {
          this.hideLoading();
          notifications.add("Maps Error", "Search request failed. Please check your connection.", "error");
        }
      },

      async autocompleteSearch(q: string) {
        try {
          const results = await this.queryGeocode(q);
          const dropdown = document.getElementById('maps-search-dropdown');
          const list = document.getElementById('maps-search-results-list');
          if (!dropdown || !list) return;

          if (results.length === 0) {
            this.hideSearchDropdown();
            return;
          }

          list.innerHTML = results.map((r: PlaceResult) => `
            <div data-place-id="${escapeHTML(r.id)}" onclick="window.MashMapsCtrl.selectPlaceById(this.dataset.placeId || '')"
              class="p-2.5 hover:bg-slate-800 cursor-pointer transition flex items-center space-x-2.5 text-left">
              <div class="w-6 h-6 rounded-lg bg-emerald-900/60 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                <i data-lucide="map-pin" class="w-3.5 h-3.5"></i>
              </div>
              <div class="min-w-0 flex-1">
                <div class="font-semibold text-white truncate">${escapeHTML(r.name)}</div>
                <div class="text-[10px] text-slate-400 truncate">${escapeHTML(r.displayName)}</div>
              </div>
            </div>
          `).join('');

          dropdown.classList.remove('hidden');
          refreshIcons(dropdown);
          (window as any)._mapsLastResults = results;
        } catch {
          this.hideSearchDropdown();
        }
      },

      async queryGeocode(query: string): Promise<PlaceResult[]> {
        try {
          const proxyResp = await fetch(`/api/maps/geocode?q=${encodeURIComponent(query)}`, { credentials: 'include' });
          if (proxyResp.ok) {
            const data = await proxyResp.json();
            if (data && Array.isArray(data.results)) {
              return data.results;
            }
          }
        } catch (e) {
          console.warn("Map geocode proxy fallback to Nominatim:", e);
        }

        // OpenStreetMap Nominatim Geocoding fallback
        const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&addressdetails=1&limit=6`;
        const nomResp = await fetch(nomUrl, { headers: { 'Accept-Language': 'en' } });
        if (!nomResp.ok) return [];
        const nomData = await nomResp.json();
        return nomData.map((item: any) => ({
          id: `nom_${item.place_id || Math.random()}`,
          name: item.name || item.display_name.split(',')[0],
          displayName: item.display_name,
          lat: parseFloat(item.lat),
          lon: parseFloat(item.lon),
          type: item.type,
          category: item.class
        }));
      },

      selectPlaceById(id: string) {
        const results = (window as any)._mapsLastResults as PlaceResult[];
        const place = results?.find(r => r.id === id);
        if (place) {
          this.selectPlace(place);
        }
      },

      selectPlace(place: PlaceResult) {
        this.hideSearchDropdown();
        this.currentPlace = place;

        const input = document.getElementById('maps-search-input') as HTMLInputElement | null;
        if (input) input.value = place.name;

        // Smooth flight animation to location
        if (this.map) {
          this.map.flyTo([place.lat, place.lon], 14, { duration: 1.5 });

          // Clear previous query markers
          this.clearMarkers();

          // Add animated pin marker
          const pinHtml = `
            <div class="relative -translate-x-1/2 -translate-y-full cursor-pointer group">
              <div class="w-8 h-8 rounded-full bg-emerald-500 border-2 border-white shadow-xl flex items-center justify-center text-white drop-shadow">
                <svg class="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>
              </div>
              <div class="w-2.5 h-1 bg-black/40 rounded-full mx-auto mt-0.5 blur-xs"></div>
            </div>
          `;
          const customIcon = L.divIcon({
            html: pinHtml,
            className: 'custom-map-pin',
            iconSize: [32, 40],
            iconAnchor: [16, 38]
          });

          const marker = L.marker([place.lat, place.lon], { icon: customIcon }).addTo(this.map);
          this.markers.push(marker);

          marker.bindPopup(`
            <div class="p-2 text-slate-900 font-sans text-xs min-w-[180px]">
              <div class="font-bold text-sm">${escapeHTML(place.name)}</div>
              <div class="text-[11px] text-slate-600 mt-1">${escapeHTML(place.displayName)}</div>
              <div class="mt-2 text-[10px] text-emerald-700 font-mono">${place.lat.toFixed(5)}, ${place.lon.toFixed(5)}</div>
            </div>
          `).openPopup();
        }

        // Show Place Card
        this.showPlaceCard(place);
      },

      showPlaceCard(place: PlaceResult) {
        const card = document.getElementById('maps-place-card');
        const title = document.getElementById('maps-card-title');
        const addr = document.getElementById('maps-card-address');
        const coords = document.getElementById('maps-card-coords');
        if (!card || !title || !addr || !coords) return;

        title.innerText = place.name;
        addr.innerText = place.displayName;
        coords.innerText = `${place.lat.toFixed(5)}°N, ${place.lon.toFixed(5)}°E`;
        card.classList.remove('hidden');

        refreshIcons(card);
      },

      clearGeoWatch() {
        if (this.geoRefineTimer) {
          clearTimeout(this.geoRefineTimer);
          this.geoRefineTimer = null;
        }
        if (this.geoWatchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
          try { navigator.geolocation.clearWatch(this.geoWatchId); } catch { /* ignore */ }
          this.geoWatchId = null;
        }
      },

      async reverseGeocodeCoords(lat: number, lon: number): Promise<{ name: string; displayName: string } | null> {
        try {
          const proxyResp = await fetch(`/api/maps/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`, { credentials: 'include' });
          if (proxyResp.ok) {
            const data = await proxyResp.json();
            if (data && (data.displayName || data.name)) {
              return {
                name: String(data.name || 'Detected Location'),
                displayName: String(data.displayName || `${lat.toFixed(5)}, ${lon.toFixed(5)}`)
              };
            }
          }
        } catch { /* fall through to Nominatim */ }

        try {
          const resp = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&format=json&zoom=18&addressdetails=1`, {
            headers: { 'Accept-Language': 'en' }
          });
          if (resp.ok) {
            const data = await resp.json();
            const addr = data?.address || {};
            const street = [addr.house_number, addr.road].filter(Boolean).join(' ').trim();
            const locality = addr.neighbourhood || addr.suburb || addr.city_district || addr.city || addr.town || addr.village || '';
            const name = data?.name || street || locality || data?.display_name?.split(',')[0] || 'Detected Location';
            const displayName = data?.display_name || [street, locality, addr.country].filter(Boolean).join(', ') || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
            return { name, displayName };
          }
        } catch { /* ignore */ }

        return null;
      },

      async handleMapClick(lat: number, lon: number) {
        this.showLoading("Looking up location...");
        const geo = await this.reverseGeocodeCoords(lat, lon);
        this.hideLoading();
        if (geo) {
          this.selectPlace({
            id: `click_${Date.now()}`,
            name: geo.name,
            displayName: geo.displayName,
            lat,
            lon
          });
          return;
        }
        this.selectPlace({
          id: `click_${Date.now()}`,
          name: `Location (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
          displayName: `Coordinates: ${lat.toFixed(5)}, ${lon.toFixed(5)}`,
          lat,
          lon
        });
      },

      locateMe() {
        const seq = ++this.userLocateSeq;
        this.clearGeoWatch();
        this.showLoading("Acquiring precise GPS lock...");

        if (!navigator.geolocation) {
          void this.fallbackLocate(seq);
          return;
        }

        let bestPos: GeolocationPosition | null = null;
        let finished = false;

        const commitPosition = (pos: GeolocationPosition, isFinal: boolean) => {
          if (this.userLocateSeq !== seq) return;
          const acc = typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy)
            ? Math.round(pos.coords.accuracy)
            : undefined;
          if (isFinal) {
            finished = true;
            this.clearGeoWatch();
            this.hideLoading();
          }
          this.applyUserLocation(pos.coords.latitude, pos.coords.longitude, 'Precise GPS', acc, true, seq);
        };

        const tryCoarseThenFallback = () => {
          if (finished || this.userLocateSeq !== seq) return;
          this.clearGeoWatch();
          try {
            navigator.geolocation.getCurrentPosition(
              (pos) => commitPosition(pos, true),
              () => {
                if (!finished && this.userLocateSeq === seq) {
                  finished = true;
                  void this.fallbackLocate(seq);
                }
              },
              { timeout: 4000, enableHighAccuracy: false, maximumAge: 15000 }
            );
          } catch {
            finished = true;
            void this.fallbackLocate(seq);
          }
        };

        try {
          this.geoWatchId = navigator.geolocation.watchPosition(
            (pos) => {
              if (finished || this.userLocateSeq !== seq) return;
              const acc = typeof pos.coords.accuracy === 'number' ? pos.coords.accuracy : Infinity;
              const bestAcc = bestPos && typeof bestPos.coords.accuracy === 'number' ? bestPos.coords.accuracy : Infinity;
              if (!bestPos || acc < bestAcc) {
                bestPos = pos;
                commitPosition(bestPos, acc <= 25);
              }
            },
            (err) => {
              if (finished || this.userLocateSeq !== seq) return;
              if (bestPos) {
                commitPosition(bestPos, true);
                return;
              }
              if (err && err.code === 1) {
                finished = true;
                this.clearGeoWatch();
                void this.fallbackLocate(seq);
                return;
              }
              tryCoarseThenFallback();
            },
            { timeout: 10000, enableHighAccuracy: true, maximumAge: 0 }
          );

          this.geoRefineTimer = setTimeout(() => {
            if (finished || this.userLocateSeq !== seq) return;
            if (bestPos) {
              commitPosition(bestPos, true);
            } else {
              tryCoarseThenFallback();
            }
          }, 4000);
        } catch {
          tryCoarseThenFallback();
        }
      },

      async fallbackLocate(seq?: number) {
        if (seq !== undefined && seq !== this.userLocateSeq) return;
        // 1. Try server-side /api/locate (uses Cloud headers or backend IP resolution)
        try {
          const resp = await fetch('/api/locate');
          if (resp.ok) {
            const data = await resp.json();
            if (seq !== undefined && seq !== this.userLocateSeq) return;
            if (data && data.success && typeof data.latitude === 'number' && typeof data.longitude === 'number') {
              const label = data.city ? `${data.city}${data.country ? ', ' + data.country : ''}` : 'Network Location';
              this.applyUserLocation(data.latitude, data.longitude, label, 3500, false, seq);
              return;
            }
          }
        } catch { /* proceed to direct browser IP lookup */ }

        // 2. Direct browser IP geolocation
        try {
          const ipResp = await fetch('https://ipwho.is/');
          if (ipResp.ok) {
            const ipData = await ipResp.json();
            if (seq !== undefined && seq !== this.userLocateSeq) return;
            if (ipData && typeof ipData.latitude === 'number' && typeof ipData.longitude === 'number') {
              const label = ipData.city ? `${ipData.city}, ${ipData.country || ''}` : 'Network Location';
              this.applyUserLocation(ipData.latitude, ipData.longitude, label, 5000, false, seq);
              return;
            }
          }
        } catch { /* proceed to timezone fallback */ }

        if (seq !== undefined && seq !== this.userLocateSeq) return;
        // 3. Fallback to user's localized timezone metropolitan center
        const tzCoords = this.getTimezoneCoords();
        this.applyUserLocation(tzCoords.lat, tzCoords.lon, tzCoords.name, 12000, false, seq);
      },

      getTimezoneCoords(): { lat: number; lon: number; name: string } {
        const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').toLowerCase();
        if (tz.includes('new_york') || tz.includes('eastern')) return { lat: 40.7128, lon: -74.0060, name: 'New York Area' };
        if (tz.includes('chicago') || tz.includes('central')) return { lat: 41.8781, lon: -87.6298, name: 'Chicago Area' };
        if (tz.includes('denver') || tz.includes('mountain')) return { lat: 39.7392, lon: -104.9903, name: 'Denver Area' };
        if (tz.includes('los_angeles') || tz.includes('pacific')) return { lat: 34.0522, lon: -118.2437, name: 'Los Angeles Area' };
        if (tz.includes('london')) return { lat: 51.5074, lon: -0.1278, name: 'London Area' };
        if (tz.includes('paris') || tz.includes('berlin') || tz.includes('madrid') || tz.includes('rome')) return { lat: 48.8566, lon: 2.3522, name: 'Central Europe' };
        if (tz.includes('calcutta') || tz.includes('kolkata') || tz.includes('delhi') || tz.includes('mumbai') || tz.includes('india')) return { lat: 28.6139, lon: 77.2090, name: 'New Delhi Area' };
        if (tz.includes('tokyo')) return { lat: 35.6762, lon: 139.6503, name: 'Tokyo Area' };
        if (tz.includes('sydney') || tz.includes('melbourne')) return { lat: -33.8688, lon: 151.2093, name: 'Sydney Area' };
        if (tz.includes('singapore')) return { lat: 1.3521, lon: 103.8198, name: 'Singapore' };
        if (tz.includes('dubai')) return { lat: 25.2048, lon: 55.2708, name: 'Dubai Area' };
        if (tz.includes('sao_paulo')) return { lat: -23.5505, lon: -46.6333, name: 'São Paulo Area' };
        return { lat: 51.505, lon: -0.09, name: 'City Center' };
      },

      applyUserLocation(
        lat: number,
        lon: number,
        label: string,
        accuracyMeters?: number,
        isGps = false,
        seq?: number
      ) {
        this.hideLoading();
        if (!this.map || typeof L === 'undefined') return;

        // Remember coordinates
        this.saveMapsCloudPatch({ lat, lon });

        // Adaptive zoom based on measured GPS accuracy
        const targetZoom = typeof accuracyMeters === 'number'
          ? (accuracyMeters <= 80 ? 17 : accuracyMeters <= 350 ? 15 : accuracyMeters <= 2500 ? 14 : 13)
          : (isGps ? 16 : 13);
        this.map.flyTo([lat, lon], targetZoom, { duration: 1.2 });

        // Clean prior user location marker and accuracy circle
        if (this.userLocationMarker) {
          try { this.map.removeLayer(this.userLocationMarker); } catch { /* ignore */ }
          this.userLocationMarker = null;
        }
        if (this.userAccuracyCircle) {
          try { this.map.removeLayer(this.userAccuracyCircle); } catch { /* ignore */ }
          this.userAccuracyCircle = null;
        }

        if (typeof accuracyMeters === 'number' && accuracyMeters > 0) {
          const radius = Math.min(Math.max(accuracyMeters, 15), 25000);
          this.userAccuracyCircle = L.circle([lat, lon], {
            radius,
            color: '#3b82f6',
            fillColor: '#60a5fa',
            fillOpacity: 0.14,
            weight: 1.5,
            dashArray: accuracyMeters > 500 ? '4, 4' : undefined
          }).addTo(this.map);
        }

        const accLabel = typeof accuracyMeters === 'number'
          ? (accuracyMeters < 1000 ? `±${accuracyMeters}m` : `±${(accuracyMeters / 1000).toFixed(1)}km`)
          : '';
        const renderPopupHtml = (title: string, subtitle: string) => `
          <div class="text-xs p-1 text-slate-900 min-w-[180px]">
            <div class="font-bold text-blue-600 flex items-center justify-between gap-2">
              <span>📍 ${escapeHTML(title)}</span>
              ${accLabel ? `<span class="text-[10px] font-mono text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">${escapeHTML(accLabel)}</span>` : ''}
            </div>
            <div class="text-[11px] text-slate-600 mt-0.5 leading-snug">${escapeHTML(subtitle)}</div>
            <div class="text-[9px] font-mono text-slate-400 mt-1">${lat.toFixed(5)}°N, ${lon.toFixed(5)}°E</div>
          </div>
        `;

        // Animated pulsating radar beacon
        const userIcon = L.divIcon({
          html: `
            <div class="relative flex items-center justify-center w-8 h-8 -ml-1 -mt-1 pointer-events-auto">
              <span class="animate-ping absolute w-7 h-7 rounded-full bg-blue-400 opacity-75"></span>
              <span class="relative w-4 h-4 rounded-full bg-blue-600 border-2 border-white shadow-xl flex items-center justify-center">
                <span class="w-1.5 h-1.5 rounded-full bg-white"></span>
              </span>
            </div>
          `,
          className: 'user-gps-beacon',
          iconSize: [32, 32],
          iconAnchor: [16, 16]
        });

        this.userLocationMarker = L.marker([lat, lon], { icon: userIcon }).addTo(this.map);
        this.userLocationMarker.bindPopup(renderPopupHtml('Your Location', label)).openPopup();

        this.currentPlace = {
          id: 'user_current_location',
          name: label.includes('Location') ? label : `My Location (${label})`,
          displayName: `${label}${accLabel ? ` (${accLabel})` : ''} • ${lat.toFixed(5)}, ${lon.toFixed(5)}`,
          lat,
          lon
        };
        this.showPlaceCard(this.currentPlace);

        const startInput = document.getElementById('maps-dir-start') as HTMLInputElement | null;
        if (startInput && !startInput.value) {
          startInput.value = "Current Location";
        }

        // Enrich pin & place card with exact reverse-geocoded street/neighborhood address
        const activeSeq = seq ?? this.userLocateSeq;
        void this.reverseGeocodeCoords(lat, lon).then((geo: { name: string; displayName: string } | null) => {
          if (!geo || activeSeq !== this.userLocateSeq || !this.map || !this.userLocationMarker) return;
          const placeTitle = geo.name || 'My Location';
          const detailLine = accLabel ? `${geo.displayName} (${accLabel})` : geo.displayName;
          this.userLocationMarker.setPopupContent(renderPopupHtml(placeTitle, geo.displayName));
          this.currentPlace = {
            id: 'user_current_location',
            name: placeTitle,
            displayName: detailLine,
            lat,
            lon
          };
          this.showPlaceCard(this.currentPlace);
        });
      },

      toggleDirectionsPanel() {
        const panel = document.getElementById('maps-directions-panel');
        if (panel) {
          panel.classList.toggle('hidden');
          if (!panel.classList.contains('hidden') && this.currentPlace) {
            const destInput = document.getElementById('maps-dir-dest') as HTMLInputElement | null;
            if (destInput) destInput.value = this.currentPlace.name;
          }
        }
      },

      useCurrentLocationForStart() {
        const startInput = document.getElementById('maps-dir-start') as HTMLInputElement | null;
        if (startInput) {
          startInput.value = "Current Location";
        }
        if (!this.userLocationMarker) {
          this.locateMe();
        }
      },

      setAsDestination() {
        this.toggleDirectionsPanel();
        const destInput = document.getElementById('maps-dir-dest') as HTMLInputElement | null;
        if (destInput && this.currentPlace) {
          destInput.value = this.currentPlace.name;
        }
      },

      async calculateRoute() {
        const startVal = (document.getElementById('maps-dir-start') as HTMLInputElement)?.value?.trim();
        const destVal = (document.getElementById('maps-dir-dest') as HTMLInputElement)?.value?.trim();

        if (!startVal || !destVal) {
          notifications.add("Directions", "Please specify both Start (A) and Destination (B).", "warning");
          return;
        }

        this.showLoading("Calculating optimal route...");

        try {
          // Resolve Start coordinates
          let startCoords: { lat: number; lon: number } | null = null;
          if (startVal.toLowerCase().includes('current')) {
            if (this.userLocationMarker) {
              const ll = this.userLocationMarker.getLatLng();
              startCoords = { lat: ll.lat, lon: ll.lng };
            } else {
              const mState = this.getMapsCloudState();
              if (typeof mState.lat === 'number' && typeof mState.lon === 'number') {
                startCoords = { lat: mState.lat, lon: mState.lon };
              }
            }
          }
          if (!startCoords) {
            const startResults = await this.queryGeocode(startVal);
            if (startResults.length > 0) startCoords = { lat: startResults[0].lat, lon: startResults[0].lon };
          }

          // Resolve Dest coordinates
          let destCoords: { lat: number; lon: number } | null = null;
          if (this.currentPlace && this.currentPlace.name.toLowerCase() === destVal.toLowerCase()) {
            destCoords = { lat: this.currentPlace.lat, lon: this.currentPlace.lon };
          } else {
            const destResults = await this.queryGeocode(destVal);
            if (destResults.length > 0) destCoords = { lat: destResults[0].lat, lon: destResults[0].lon };
          }

          this.hideLoading();

          if (!startCoords || !destCoords) {
            notifications.add("Route Error", "Could not resolve coordinates for one or both locations.", "warning");
            return;
          }

          // Compute great-circle distance
          const dKm = this.getDistanceFromLatLonInKm(startCoords.lat, startCoords.lon, destCoords.lat, destCoords.lon);
          const durationMins = Math.round((dKm / 45) * 60); // approx 45 km/h driving
          const walkHours = (dKm / 5).toFixed(1); // approx 5 km/h walking

          // Display Summary
          const summary = document.getElementById('maps-route-summary');
          const distEl = document.getElementById('maps-route-distance');
          const durEl = document.getElementById('maps-route-duration');
          const walkEl = document.getElementById('maps-route-walk');

          if (distEl) distEl.innerText = `${dKm.toFixed(1)} km (${(dKm * 0.621371).toFixed(1)} miles)`;
          if (durEl) durEl.innerText = durationMins > 60 ? `${Math.floor(durationMins / 60)}h ${durationMins % 60}m` : `${durationMins} mins`;
          if (walkEl) walkEl.innerText = `${walkHours} hours walk`;
          if (summary) summary.classList.remove('hidden');

          // Draw interactive route polyline on map
          if (this.routePolyline) {
            this.map.removeLayer(this.routePolyline);
          }

          const latlngs = [
            [startCoords.lat, startCoords.lon],
            [destCoords.lat, destCoords.lon]
          ];

          this.routePolyline = L.polyline(latlngs, {
            color: '#3b82f6',
            weight: 5,
            opacity: 0.85,
            dashArray: '8, 8'
          }).addTo(this.map);

          this.map.fitBounds(this.routePolyline.getBounds(), { padding: [60, 60] });
        } catch (err) {
          this.hideLoading();
          notifications.add("Route Failed", "Failed to compute navigation route.", "error");
        }
      },

      getDistanceFromLatLonInKm(lat1: number, lon1: number, lat2: number, lon2: number) {
        const R = 6371; // Radius of earth in km
        const dLat = (lat2 - lat1) * (Math.PI / 180);
        const dLon = (lon2 - lon1) * (Math.PI / 180);
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
          Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
      },

      // Bookmarks & Saved Places
      toggleBookmarksPanel() {
        const panel = document.getElementById('maps-bookmarks-panel');
        if (panel) {
          panel.classList.toggle('hidden');
          this.renderBookmarksList();
        }
      },

      loadSavedPlaces() {
        const mState = this.getMapsCloudState();
        this.savedPlaces = Array.isArray(mState.savedPlaces) ? mState.savedPlaces : [
          { id: 'fav_1', name: 'Eiffel Tower', address: 'Champ de Mars, 5 Av. Anatole France, 75007 Paris, France', lat: 48.8584, lon: 2.2945, savedAt: Date.now() },
          { id: 'fav_2', name: 'Times Square', address: 'Manhattan, NY 10036, United States', lat: 40.7580, lon: -73.9855, savedAt: Date.now() },
          { id: 'fav_3', name: 'Tokyo Tower', address: '4 Chome-2-8 Shibakoen, Minato City, Tokyo 105-0011, Japan', lat: 35.6586, lon: 139.7454, savedAt: Date.now() }
        ];
      },

      renderBookmarksList() {
        const list = document.getElementById('maps-bookmarks-list');
        if (!list) return;

        if (this.savedPlaces.length === 0) {
          list.innerHTML = `<p class="text-slate-400 text-center py-4 text-xs">No saved places yet.</p>`;
          return;
        }

        list.innerHTML = this.savedPlaces.map((p: SavedPlace) => `
          <div class="p-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-750 border border-slate-700/80 transition flex items-center justify-between group">
            <div data-place-id="${escapeHTML(p.id)}" onclick="window.MashMapsCtrl.goToSavedPlace(this.dataset.placeId || '')" class="min-w-0 flex-1 cursor-pointer">
              <div class="font-semibold text-white truncate text-xs">${escapeHTML(p.name)}</div>
              <div class="text-[10px] text-slate-400 truncate">${escapeHTML(p.address)}</div>
            </div>
            <button data-place-id="${escapeHTML(p.id)}" onclick="window.MashMapsCtrl.deleteSavedPlace(this.dataset.placeId || '')"
              class="p-1 text-slate-400 hover:text-red-400 opacity-0 group-hover:opacity-100 transition cursor-pointer">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        `).join('');

        refreshIcons(list);
      },

      bookmarkCurrentPlace() {
        if (!this.currentPlace) return;
        const exists = this.savedPlaces.some((p: SavedPlace) => p.lat === this.currentPlace!.lat && p.lon === this.currentPlace!.lon);
        if (exists) {
          return;
        }

        const newPlace: SavedPlace = {
          id: `fav_${Date.now()}`,
          name: this.currentPlace.name,
          address: this.currentPlace.displayName,
          lat: this.currentPlace.lat,
          lon: this.currentPlace.lon,
          savedAt: Date.now()
        };

        this.savedPlaces.unshift(newPlace);
        this.saveMapsCloudPatch({ savedPlaces: this.savedPlaces });
      },

      goToSavedPlace(id: string) {
        const place = this.savedPlaces.find((p: SavedPlace) => p.id === id);
        if (place) {
          this.selectPlace({
            id: place.id,
            name: place.name,
            displayName: place.address,
            lat: place.lat,
            lon: place.lon
          });
          document.getElementById('maps-bookmarks-panel')?.classList.add('hidden');
        }
      },

      deleteSavedPlace(id: string) {
        this.savedPlaces = this.savedPlaces.filter((p: SavedPlace) => p.id !== id);
        this.saveMapsCloudPatch({ savedPlaces: this.savedPlaces });
        this.renderBookmarksList();
      },

      copyCoords() {
        if (!this.currentPlace) return;
        const str = `${this.currentPlace.lat.toFixed(6)}, ${this.currentPlace.lon.toFixed(6)}`;
        navigator.clipboard.writeText(str).catch(() => {});
      },

      clearMarkers() {
        for (const m of this.markers) {
          if (this.map) this.map.removeLayer(m);
        }
        this.markers = [];
      },

      clearSearch() {
        const input = document.getElementById('maps-search-input') as HTMLInputElement | null;
        if (input) input.value = '';
        document.getElementById('maps-search-clear')?.classList.add('hidden');
        this.hideSearchDropdown();
      },

      hideSearchDropdown() {
        document.getElementById('maps-search-dropdown')?.classList.add('hidden');
      },

      showLoading(msg: string) {
        const ind = document.getElementById('maps-loading-indicator');
        const lbl = document.getElementById('maps-loading-label');
        if (lbl) lbl.innerText = msg;
        if (ind) ind.classList.remove('hidden');
      },

      hideLoading() {
        document.getElementById('maps-loading-indicator')?.classList.add('hidden');
      }
    };

    (window as any).MashMapsCtrl.init();
  },
  onClose() {
    const ctrl = (window as any).MashMapsCtrl;
    if (!ctrl) return;
    ctrl.userLocateSeq += 1;
    ctrl.clearGeoWatch?.();
    if (ctrl.initRetryTimer) clearTimeout(ctrl.initRetryTimer);
    if (ctrl.debounceTimer) clearTimeout(ctrl.debounceTimer);
    if (ctrl.map) {
      try { ctrl.map.remove(); } catch { /* ignore */ }
      ctrl.map = null;
    }
  }
};
