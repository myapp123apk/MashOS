/// <reference types="google.maps" />
// MashOS Inbuilt Maps Application
// Powered by Google Maps Platform: Maps JavaScript API, Places API (New),
// Routes API, and AdvancedMarkerElement via @googlemaps/js-api-loader.
// Docs: https://developers.google.com/maps/documentation/javascript/load-maps-js-api?utm_campaign=gmp_mcp_codeassist_v1_aistudio

import { importLibrary, setOptions } from '@googlemaps/js-api-loader';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';
import { notifications } from '../core/notifications.ts';
import { userCloudSync } from '../core/userCloudSync.ts';

const GMP_ATTRIBUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

type MapLayerStyle = 'roadmap' | 'satellite' | 'hybrid' | 'terrain';
type TravelModeKey = 'DRIVING' | 'WALKING' | 'TRANSIT';

export interface PlaceResult {
  id: string;
  name: string;
  displayName: string;
  lat: number;
  lon: number;
  viewport?: google.maps.LatLngBounds | null;
}

export interface SavedPlace {
  id: string;
  name: string;
  address: string;
  lat: number;
  lon: number;
  savedAt: number;
}

interface MapsCloudState {
  lat?: number;
  lon?: number;
  zoom?: number;
  userLat?: number;
  userLon?: number;
  userAcc?: number;
  userLocAt?: number;
  savedPlaces?: SavedPlace[];
}

interface GmapsLibraries {
  mapsLib: google.maps.MapsLibrary;
  markerLib: google.maps.MarkerLibrary;
  placesLib: google.maps.PlacesLibrary;
  routesLib: google.maps.RoutesLibrary;
}

let gmapsConfigured = false;
let gmapsLibsPromise: Promise<GmapsLibraries> | null = null;

function getGoogleMapsApiKey(): string {
  const key = (import.meta.env?.VITE_GOOGLE_MAPS_API_KEY ?? '').trim();
  return key;
}

function getLocaleRegion(): { language: string; region: string } {
  const navLang = (typeof navigator !== 'undefined' && navigator.language) ? navigator.language : 'en-US';
  const [lang, reg] = navLang.split('-');
  return {
    language: lang || 'en',
    region: (reg || 'US').toUpperCase()
  };
}

function loadGoogleMapsLibraries(): Promise<GmapsLibraries> {
  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) {
    return Promise.reject(new Error('MISSING_API_KEY'));
  }

  if (!gmapsConfigured) {
    const { language, region } = getLocaleRegion();
    setOptions({
      key: apiKey,
      v: 'weekly',
      language,
      region
    });
    gmapsConfigured = true;
  }

  if (!gmapsLibsPromise) {
    gmapsLibsPromise = Promise.all([
      importLibrary('maps'),
      importLibrary('marker'),
      importLibrary('places'),
      importLibrary('routes')
    ])
      .then(([mapsLib, markerLib, placesLib, routesLib]) => ({
        mapsLib,
        markerLib,
        placesLib,
        routesLib
      }))
      .catch((err) => {
        // Latch failure so we do not spam retries automatically
        if (isQuotaOrBillingError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        gmapsLibsPromise = null;
        throw err;
      });
  }

  return gmapsLibsPromise;
}

function isQuotaOrBillingError(err: unknown): boolean {
  if (!err) return false;
  const obj = err as { status?: unknown; code?: unknown; message?: unknown; error?: { status?: unknown; code?: unknown } };
  const status = String(obj?.status ?? obj?.error?.status ?? '').toUpperCase();
  const code = Number(obj?.code ?? obj?.error?.code ?? NaN);
  const message = String(obj?.message ?? err).toUpperCase();

  if (code === 429) return true;
  if (status === 'RESOURCE_EXHAUSTED' || status === 'OVER_QUERY_LIMIT') return true;
  if (
    message.includes('RESOURCE_EXHAUSTED') ||
    message.includes('OVER_QUERY_LIMIT') ||
    message.includes('OVERQUOTAMAPERROR') ||
    message.includes('QUOTAEXCEEDEDERROR') ||
    message.includes('429')
  ) {
    return true;
  }
  return false;
}

function formatDistanceMeters(meters?: number | null): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters < 0) return '--';
  const km = meters / 1000;
  const miles = km * 0.621371;
  if (km < 1) {
    return `${Math.round(meters)} m (${miles.toFixed(2)} mi)`;
  }
  return `${km.toFixed(1)} km (${miles.toFixed(1)} mi)`;
}

function formatDurationMillis(millis?: number | null): string {
  if (typeof millis !== 'number' || !Number.isFinite(millis) || millis < 0) return '--';
  const totalMinutes = Math.max(1, Math.round(millis / 60000));
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

function toLatLngPair(loc: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined): { lat: number; lon: number } | null {
  if (!loc) return null;
  if (typeof (loc as google.maps.LatLng).lat === 'function') {
    const ll = loc as google.maps.LatLng;
    return { lat: ll.lat(), lon: ll.lng() };
  }
  const lit = loc as google.maps.LatLngLiteral;
  if (typeof lit.lat === 'number' && typeof lit.lng === 'number') {
    return { lat: lit.lat, lon: lit.lng };
  }
  return null;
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
              <div class="font-bold text-xs text-white flex items-center space-x-1.5">
                <span>Maps</span>
                <span class="text-[9px] px-1.5 py-0.5 bg-sky-500/20 text-sky-300 border border-sky-500/30 rounded font-medium">Google</span>
              </div>
              <div class="text-[10px] text-slate-400">Places &amp; Routes</div>
            </div>
          </div>

          <!-- Omnibox Search Bar (Places API New AutocompleteSuggestion) -->
          <div class="flex-1 max-w-md relative">
            <div class="relative flex items-center">
              <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none"></i>
              <input type="text" id="maps-search-input"
                placeholder="Search places, addresses, or landmarks..."
                autocomplete="off"
                onkeydown="if(event.key==='Enter') window.MashMapsCtrl.handleSearch()"
                class="w-full pl-9 pr-8 py-1.5 bg-slate-800/90 hover:bg-slate-800 focus:bg-slate-950 border border-slate-700/80 focus:border-emerald-500 rounded-xl text-xs text-white placeholder-slate-400 outline-none transition" />
              <button onclick="window.MashMapsCtrl.clearSearch()" id="maps-search-clear" type="button"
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
            <!-- Map Type Selector -->
            <div class="relative">
              <select id="maps-layer-select" onchange="window.MashMapsCtrl.setLayer(this.value)"
                class="bg-slate-800 hover:bg-slate-700 text-white text-xs px-2.5 py-1.5 rounded-xl border border-slate-700 outline-none cursor-pointer font-medium">
                <option value="roadmap">Streets</option>
                <option value="satellite">Satellite</option>
                <option value="hybrid">Hybrid</option>
                <option value="terrain">Terrain</option>
              </select>
            </div>

            <!-- GPS Locate Me Button -->
            <button id="maps-locate-btn" type="button" onclick="window.MashMapsCtrl.locateMe({ autoOpen: false })" title="My Location (High-Accuracy GPS)"
              class="p-2 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 hover:text-emerald-400 border border-slate-700 rounded-xl transition cursor-pointer">
              <i data-lucide="crosshair" class="w-4 h-4"></i>
            </button>

            <!-- Directions Drawer Button -->
            <button type="button" onclick="window.MashMapsCtrl.toggleDirectionsPanel()" title="Directions & Routes"
              class="p-2 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 hover:text-blue-400 border border-slate-700 rounded-xl transition cursor-pointer">
              <i data-lucide="navigation" class="w-4 h-4"></i>
            </button>

            <!-- Bookmarks / Saved Places Button -->
            <button type="button" onclick="window.MashMapsCtrl.toggleBookmarksPanel()" title="Saved Places"
              class="p-2 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 hover:text-amber-400 border border-slate-700 rounded-xl transition cursor-pointer">
              <i data-lucide="bookmark" class="w-4 h-4"></i>
            </button>
          </div>
        </div>

        <!-- Main Map Area + Floating Overlays -->
        <div class="flex-1 relative w-full h-full min-h-0 bg-slate-950">
          <!-- Google Maps Target Container (explicit full size to prevent collapse) -->
          <div id="maps-canvas-container" class="absolute inset-0 w-full h-full z-10"></div>

          <!-- Loading Indicator -->
          <div id="maps-loading-indicator" class="hidden absolute top-4 left-1/2 -translate-x-1/2 z-40 bg-slate-900/90 border border-slate-700 px-4 py-2 rounded-xl shadow-xl flex items-center space-x-2 text-xs text-white backdrop-blur-md pointer-events-none">
            <i data-lucide="loader" class="w-4 h-4 text-emerald-400 animate-spin"></i>
            <span id="maps-loading-label">Loading Google Maps...</span>
          </div>

          <!-- Floating Directions Panel (Drawer) -->
          <div id="maps-directions-panel" class="hidden absolute top-3 left-3 z-30 w-80 bg-slate-900/95 border border-slate-700/80 rounded-2xl shadow-2xl p-4 text-xs space-y-3 backdrop-blur-md animate-pop">
            <div class="flex items-center justify-between border-b border-slate-800 pb-2">
              <div class="font-bold text-sm text-white flex items-center space-x-1.5">
                <i data-lucide="navigation" class="w-4 h-4 text-blue-400"></i>
                <span>Get Directions</span>
              </div>
              <button type="button" onclick="window.MashMapsCtrl.toggleDirectionsPanel()" class="text-slate-400 hover:text-white cursor-pointer">
                <i data-lucide="x" class="w-4 h-4"></i>
              </button>
            </div>

            <!-- Travel Mode Selector -->
            <div class="grid grid-cols-3 gap-1.5" id="maps-travel-modes">
              <button type="button" data-mode="DRIVING" onclick="window.MashMapsCtrl.setTravelMode('DRIVING')"
                class="maps-mode-btn py-1.5 px-2 rounded-lg text-[11px] font-semibold border border-blue-500 bg-blue-600/30 text-blue-200 cursor-pointer transition">
                Drive
              </button>
              <button type="button" data-mode="WALKING" onclick="window.MashMapsCtrl.setTravelMode('WALKING')"
                class="maps-mode-btn py-1.5 px-2 rounded-lg text-[11px] font-semibold border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer transition">
                Walk
              </button>
              <button type="button" data-mode="TRANSIT" onclick="window.MashMapsCtrl.setTravelMode('TRANSIT')"
                class="maps-mode-btn py-1.5 px-2 rounded-lg text-[11px] font-semibold border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer transition">
                Transit
              </button>
            </div>

            <div class="space-y-2">
              <div>
                <label class="text-[10px] uppercase font-bold text-slate-400">Start (A)</label>
                <div class="flex space-x-1.5 mt-0.5">
                  <input type="text" id="maps-dir-start" placeholder="Starting point (e.g. Current Location)"
                    class="flex-1 px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-blue-500" />
                  <button type="button" onclick="window.MashMapsCtrl.useCurrentLocationForStart()" title="Use GPS"
                    class="p-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-slate-300 hover:text-white cursor-pointer">
                    <i data-lucide="crosshair" class="w-3.5 h-3.5"></i>
                  </button>
                </div>
              </div>

              <div>
                <label class="text-[10px] uppercase font-bold text-slate-400">Destination (B)</label>
                <input type="text" id="maps-dir-dest" placeholder="Destination point or address"
                  onkeydown="if(event.key==='Enter') window.MashMapsCtrl.calculateRoute()"
                  class="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-blue-500 mt-0.5" />
              </div>
            </div>

            <div class="flex items-center space-x-2">
              <button type="button" onclick="window.MashMapsCtrl.calculateRoute()"
                class="flex-1 py-2 bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-xl transition cursor-pointer flex items-center justify-center space-x-1.5 shadow-md">
                <i data-lucide="route" class="w-4 h-4"></i>
                <span>Calculate Route</span>
              </button>
              <button type="button" onclick="window.MashMapsCtrl.clearRoute()" title="Clear route"
                class="px-2.5 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white rounded-xl transition cursor-pointer">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
            </div>

            <!-- Route Summary Result -->
            <div id="maps-route-summary" class="hidden p-3 bg-slate-800/80 rounded-xl border border-slate-700 space-y-1.5">
              <div class="flex justify-between items-center">
                <span class="text-slate-400">Mode:</span>
                <span class="font-semibold text-sky-300" id="maps-route-mode">Driving</span>
              </div>
              <div class="flex justify-between items-center">
                <span class="text-slate-400">Distance:</span>
                <span class="font-bold text-white text-sm" id="maps-route-distance">--</span>
              </div>
              <div class="flex justify-between items-center">
                <span class="text-slate-400">Est. Duration:</span>
                <span class="font-bold text-emerald-400" id="maps-route-duration">--</span>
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
              <button type="button" onclick="window.MashMapsCtrl.toggleBookmarksPanel()" class="text-slate-400 hover:text-white cursor-pointer">
                <i data-lucide="x" class="w-4 h-4"></i>
              </button>
            </div>
            <div id="maps-bookmarks-list" class="max-h-64 overflow-y-auto space-y-2">
              <p class="text-slate-400 text-center py-4">No saved places yet.<br><span class="text-[10px]">Search or click the map to bookmark a place.</span></p>
            </div>
          </div>

          <!-- Selected Place Card (Bottom-Left Float, raised slightly above map attribution) -->
          <div id="maps-place-card" class="hidden absolute bottom-8 left-3 z-30 max-w-sm w-[calc(100%-1.5rem)] bg-slate-900/95 border border-slate-700 rounded-2xl shadow-2xl p-3.5 text-xs backdrop-blur-md animate-pop space-y-2.5">
            <div class="flex items-start justify-between">
              <div class="min-w-0 flex-1 pr-2">
                <h4 class="font-bold text-sm text-white truncate" id="maps-card-title">Selected Location</h4>
                <p class="text-[11px] text-slate-400 mt-0.5 line-clamp-2" id="maps-card-address">Address details</p>
              </div>
              <button type="button" onclick="document.getElementById('maps-place-card')?.classList.add('hidden')" class="text-slate-400 hover:text-white cursor-pointer">
                <i data-lucide="x" class="w-4 h-4"></i>
              </button>
            </div>

            <div class="text-[10px] font-mono text-emerald-400 bg-emerald-950/50 px-2 py-1 rounded border border-emerald-500/30 flex items-center justify-between">
              <span id="maps-card-coords">Lat, Lon</span>
              <button type="button" onclick="window.MashMapsCtrl.copyCoords()" class="text-emerald-300 hover:text-white underline cursor-pointer">Copy</button>
            </div>

            <div class="flex space-x-2 pt-0.5">
              <button type="button" onclick="window.MashMapsCtrl.setAsDestination()"
                class="flex-1 py-1.5 bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-xl text-center transition cursor-pointer flex items-center justify-center space-x-1">
                <i data-lucide="navigation" class="w-3.5 h-3.5"></i>
                <span>Directions</span>
              </button>
              <button type="button" onclick="window.MashMapsCtrl.bookmarkCurrentPlace()" id="maps-card-bookmark-btn"
                class="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-semibold rounded-xl transition cursor-pointer flex items-center space-x-1">
                <i data-lucide="star" class="w-3.5 h-3.5"></i>
                <span>Save</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Bottom Status Bar (separate from map container so Google attribution remains unobstructed) -->
        <div class="h-6 bg-slate-950 border-t border-slate-800/80 px-3 text-[10px] text-slate-400 flex items-center justify-between z-20 shrink-0 font-mono">
          <div class="flex items-center space-x-2 min-w-0">
            <span id="maps-status-coords" class="truncate">Cursor: --°N, --°E</span>
            <span>•</span>
            <span id="maps-status-zoom">Zoom: --</span>
            <span>•</span>
            <span id="maps-status-gps" class="text-slate-400">GPS: Idle</span>
          </div>
          <div class="flex items-center space-x-2 text-slate-400 shrink-0">
            <span id="maps-status-engine">Engine: Google Maps Platform</span>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashMapsCtrl = {
      map: null as google.maps.Map | null,
      libs: null as GmapsLibraries | null,
      activeStyle: 'roadmap' as MapLayerStyle,
      travelMode: 'DRIVING' as TravelModeKey,
      markers: [] as google.maps.marker.AdvancedMarkerElement[],
      routePolylines: [] as google.maps.Polyline[],
      routeWaypointMarkers: [] as google.maps.marker.AdvancedMarkerElement[],
      infoWindow: null as google.maps.InfoWindow | null,
      currentPlace: null as PlaceResult | null,
      userLocationMarker: null as google.maps.marker.AdvancedMarkerElement | null,
      userAccuracyCircle: null as google.maps.Circle | null,
      userCoords: null as { lat: number; lon: number } | null,
      geoWatchId: null as number | null,
      geoRefineTimer: null as ReturnType<typeof setTimeout> | null,
      userLocateSeq: 0,
      followUserLocation: true,
      hasInitializedAutoLocate: false,
      lastReverseCoords: null as { lat: number; lon: number } | null,
      lastPopupTitle: 'Your Location',
      lastPopupSubtitle: '',
      savedPlaces: [] as SavedPlace[],
      debounceTimer: null as ReturnType<typeof setTimeout> | null,
      searchRequestSeq: 0,
      autocompleteSessionToken: null as google.maps.places.AutocompleteSessionToken | null,
      pendingSuggestions: new Map<string, google.maps.places.AutocompleteSuggestion>(),
      searchLatchedError: false,
      routeLatchedError: false,
      disposed: false,

      getMapsCloudState(): MapsCloudState {
        return userCloudSync.getAppState('maps', {});
      },

      saveMapsCloudPatch(patch: MapsCloudState) {
        const cur = this.getMapsCloudState();
        userCloudSync.setAppState('maps', { ...cur, ...patch });
      },

      init() {
        this.disposed = false;
        this.loadSavedPlaces();
        this.bindSearchInput();
        void this.initGoogleMap();
      },

      bindSearchInput() {
        const input = document.getElementById('maps-search-input') as HTMLInputElement | null;
        if (!input) return;
        input.addEventListener('input', () => {
          const clearBtn = document.getElementById('maps-search-clear');
          if (clearBtn) clearBtn.classList.toggle('hidden', !input.value);

          // Clear latched error once user starts typing a new query
          this.searchLatchedError = false;
          if (this.debounceTimer) clearTimeout(this.debounceTimer);
          const val = input.value.trim();
          if (val.length >= 2) {
            this.debounceTimer = setTimeout(() => {
              void this.autocompleteSearch(val);
            }, 350);
          } else {
            this.hideSearchDropdown();
          }
        });
      },

      async initGoogleMap() {
        const container = document.getElementById('maps-canvas-container');
        if (!container) return;

        if (!getGoogleMapsApiKey()) {
          this.hideLoading();
          container.innerHTML = `
            <div class="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-slate-950 text-slate-200 space-y-2">
              <div class="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-sky-400">
                <i data-lucide="map-pin-off" class="w-6 h-6"></i>
              </div>
              <div class="font-bold text-sm">Google Maps API key not configured</div>
              <p class="text-xs text-slate-400 max-w-sm">
                The <code class="font-mono text-slate-300">VITE_GOOGLE_MAPS_API_KEY</code> environment variable is missing. Enable Google Maps Platform to load interactive maps.
              </p>
            </div>
          `;
          refreshIcons(container);
          const statusEngine = document.getElementById('maps-status-engine');
          if (statusEngine) statusEngine.innerText = 'Engine: Key Missing';
          return;
        }

        this.showLoading('Loading Google Maps...');
        try {
          const libs = await loadGoogleMapsLibraries();
          if (this.disposed) return;
          this.libs = libs;

          const mState = this.getMapsCloudState();
          const hasRecentUserPos =
            typeof mState.userLat === 'number' && Number.isFinite(mState.userLat) &&
            typeof mState.userLon === 'number' && Number.isFinite(mState.userLon);
          const startLat = hasRecentUserPos
            ? mState.userLat!
            : (typeof mState.lat === 'number' && Number.isFinite(mState.lat) ? mState.lat : 20);
          const startLon = hasRecentUserPos
            ? mState.userLon!
            : (typeof mState.lon === 'number' && Number.isFinite(mState.lon) ? mState.lon : 0);
          const startZoom = hasRecentUserPos
            ? (typeof mState.userAcc === 'number' && mState.userAcc <= 100 ? 16 : 13)
            : (typeof mState.lat === 'number' && typeof mState.zoom === 'number' && Number.isFinite(mState.zoom) ? mState.zoom : 3);

          const liveContainer = document.getElementById('maps-canvas-container');
          if (!liveContainer) return;

          // mapId 'DEMO_MAP_ID' is required when rendering AdvancedMarkerElement without a custom Cloud map style.
          this.map = new libs.mapsLib.Map(liveContainer, {
            center: { lat: startLat, lng: startLon },
            zoom: startZoom,
            mapId: 'DEMO_MAP_ID',
            mapTypeId: this.activeStyle,
            internalUsageAttributionIds: [GMP_ATTRIBUTION_ID],
            mapTypeControl: false,
            fullscreenControl: false,
            streetViewControl: true,
            zoomControl: true,
            gestureHandling: 'greedy'
          });

          this.infoWindow = new libs.mapsLib.InfoWindow();
          this.hideLoading();

          const zoomEl = document.getElementById('maps-status-zoom');
          if (zoomEl) zoomEl.innerText = `Zoom: ${this.map.getZoom() ?? startZoom}`;

          this.map.addListener('dragstart', () => {
            this.followUserLocation = false;
          });

          this.map.addListener('mousemove', (e: google.maps.MapMouseEvent) => {
            const coordsEl = document.getElementById('maps-status-coords');
            if (coordsEl && e.latLng) {
              coordsEl.innerText = `Cursor: ${e.latLng.lat().toFixed(4)}°N, ${e.latLng.lng().toFixed(4)}°E`;
            }
          });

          this.map.addListener('zoom_changed', () => {
            const z = this.map?.getZoom();
            const zEl = document.getElementById('maps-status-zoom');
            if (zEl && typeof z === 'number') {
              zEl.innerText = `Zoom: ${z}`;
              this.saveMapsCloudPatch({ zoom: z });
            }
          });

          this.map.addListener('idle', () => {
            const center = this.map?.getCenter();
            if (center) {
              this.saveMapsCloudPatch({ lat: center.lat(), lon: center.lng() });
            }
          });

          this.map.addListener('click', (e: google.maps.MapMouseEvent) => {
            if (!e.latLng) return;
            this.followUserLocation = false;
            void this.handleMapClick(e.latLng.lat(), e.latLng.lng());
          });

          if (!this.hasInitializedAutoLocate) {
            this.hasInitializedAutoLocate = true;
            setTimeout(() => {
              if (!this.disposed && this.map) {
                this.locateMe({ autoOpen: true });
              }
            }, 180);
          }
        } catch (err) {
          this.hideLoading();
          if (isQuotaOrBillingError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          const liveContainer = document.getElementById('maps-canvas-container');
          if (liveContainer) {
            liveContainer.innerHTML = `
              <div class="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-slate-950 text-slate-200 space-y-2">
                <div class="w-12 h-12 rounded-2xl bg-rose-950/60 border border-rose-500/30 flex items-center justify-center text-rose-400">
                  <i data-lucide="alert-triangle" class="w-6 h-6"></i>
                </div>
                <div class="font-bold text-sm">Unable to load Google Maps</div>
                <p class="text-xs text-slate-400 max-w-sm">
                  Please check your network connection or Maps API quota and reopen Maps to try again.
                </p>
              </div>
            `;
            refreshIcons(liveContainer);
          }
          const statusEngine = document.getElementById('maps-status-engine');
          if (statusEngine) statusEngine.innerText = 'Engine: Load Failed';
        }
      },

      setLayer(style: string) {
        const valid: MapLayerStyle[] = ['roadmap', 'satellite', 'hybrid', 'terrain'];
        const nextStyle: MapLayerStyle = valid.includes(style as MapLayerStyle) ? (style as MapLayerStyle) : 'roadmap';
        this.activeStyle = nextStyle;
        if (this.map) {
          this.map.setMapTypeId(nextStyle);
        }
      },

      ensureSessionToken(): google.maps.places.AutocompleteSessionToken | null {
        if (!this.libs) return null;
        if (!this.autocompleteSessionToken) {
          this.autocompleteSessionToken = new this.libs.placesLib.AutocompleteSessionToken();
        }
        return this.autocompleteSessionToken;
      },

      resetSessionToken() {
        this.autocompleteSessionToken = null;
      },

      async autocompleteSearch(q: string) {
        if (!this.libs || !q || this.searchLatchedError) return;
        const seq = ++this.searchRequestSeq;

        try {
          // Modern Places API (New): AutocompleteSuggestion + AutocompleteSessionToken
          // Replaces deprecated google.maps.places.Autocomplete / AutocompleteService.
          const sessionToken = this.ensureSessionToken();
          const request: google.maps.places.AutocompleteRequest = {
            input: q,
            sessionToken: sessionToken ?? undefined
          };
          const { suggestions } = await this.libs.placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions(request);
          if (this.disposed || seq !== this.searchRequestSeq) return;

          const dropdown = document.getElementById('maps-search-dropdown');
          const list = document.getElementById('maps-search-results-list');
          if (!dropdown || !list) return;

          const validSuggestions = ((suggestions ?? []) as google.maps.places.AutocompleteSuggestion[])
            .filter((s: google.maps.places.AutocompleteSuggestion) => Boolean(s.placePrediction))
            .slice(0, 6);
          if (validSuggestions.length === 0) {
            this.pendingSuggestions.clear();
            this.hideSearchDropdown();
            return;
          }

          this.pendingSuggestions.clear();
          list.innerHTML = validSuggestions.map((s: google.maps.places.AutocompleteSuggestion, idx: number) => {
            const pred = s.placePrediction!;
            const key = `sug_${seq}_${idx}`;
            this.pendingSuggestions.set(key, s);
            const mainText = pred.mainText?.text || pred.text?.text || 'Place';
            const secondaryText = pred.secondaryText?.text || pred.text?.text || '';
            return `
              <div data-sug-key="${escapeHTML(key)}" onclick="window.MashMapsCtrl.selectSuggestion(this.dataset.sugKey || '')"
                class="p-2.5 hover:bg-slate-800 cursor-pointer transition flex items-center space-x-2.5 text-left">
                <div class="w-6 h-6 rounded-lg bg-emerald-900/60 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                  <i data-lucide="map-pin" class="w-3.5 h-3.5"></i>
                </div>
                <div class="min-w-0 flex-1">
                  <div class="font-semibold text-white truncate">${escapeHTML(mainText)}</div>
                  <div class="text-[10px] text-slate-400 truncate">${escapeHTML(secondaryText)}</div>
                </div>
              </div>
            `;
          }).join('');

          dropdown.classList.remove('hidden');
          refreshIcons(dropdown);
        } catch (err) {
          if (seq !== this.searchRequestSeq) return;
          this.hideSearchDropdown();
          if (isQuotaOrBillingError(err)) {
            this.searchLatchedError = true;
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
        }
      },

      async selectSuggestion(key: string) {
        const suggestion = this.pendingSuggestions.get(key);
        if (!suggestion?.placePrediction) return;
        this.hideSearchDropdown();
        this.showLoading('Loading place details...');

        try {
          const place = suggestion.placePrediction.toPlace();
          await place.fetchFields({
            fields: ['id', 'displayName', 'formattedAddress', 'location', 'viewport']
          });
          // End the billed autocomplete session cleanly after fetching selected place details
          this.resetSessionToken();
          this.hideLoading();

          const pair = toLatLngPair(place.location);
          if (!pair) {
            notifications.add('Maps', 'Place coordinates are unavailable for this selection.', 'warning');
            return;
          }

          this.selectPlace({
            id: place.id || `place_${Date.now()}`,
            name: place.displayName || suggestion.placePrediction.mainText?.text || 'Selected Place',
            displayName: place.formattedAddress || suggestion.placePrediction.text?.text || `${pair.lat.toFixed(5)}, ${pair.lon.toFixed(5)}`,
            lat: pair.lat,
            lon: pair.lon,
            viewport: place.viewport ?? null
          });
        } catch (err) {
          this.resetSessionToken();
          this.hideLoading();
          if (isQuotaOrBillingError(err)) {
            this.searchLatchedError = true;
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            notifications.add('Maps Quota', 'Google Maps Platform quota reached. Try again later.', 'error');
            return;
          }
          notifications.add('Maps Error', 'Could not load details for that place.', 'error');
        }
      },

      async searchPlacesByText(query: string): Promise<PlaceResult[]> {
        if (!this.libs) return [];
        // Modern Places API (New): Place.searchByText replaces legacy PlacesService.textSearch
        const { places } = await this.libs.placesLib.Place.searchByText({
          textQuery: query,
          fields: ['id', 'displayName', 'formattedAddress', 'location', 'viewport'],
          maxResultCount: 6
        });

        const list = places ?? [];
        const out: PlaceResult[] = [];
        for (const p of list) {
          const pair = toLatLngPair(p.location);
          if (!pair) continue;
          out.push({
            id: p.id || `text_${Date.now()}_${out.length}`,
            name: p.displayName || query,
            displayName: p.formattedAddress || `${pair.lat.toFixed(5)}, ${pair.lon.toFixed(5)}`,
            lat: pair.lat,
            lon: pair.lon,
            viewport: p.viewport ?? null
          });
        }
        return out;
      },

      async handleSearch() {
        const input = document.getElementById('maps-search-input') as HTMLInputElement | null;
        const q = input?.value?.trim();
        if (!q || !this.libs) return;
        this.hideSearchDropdown();
        this.resetSessionToken();
        this.showLoading(`Searching "${q}"...`);

        try {
          const results = await this.searchPlacesByText(q);
          this.hideLoading();
          if (results[0]) {
            this.selectPlace(results[0]);
          } else {
            notifications.add('Maps', `No places found for "${q}". Try another query.`, 'warning');
          }
        } catch (err) {
          this.hideLoading();
          if (isQuotaOrBillingError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            notifications.add('Maps Quota', 'Google Maps Platform quota reached. Try again later.', 'error');
            return;
          }
          notifications.add('Maps Error', 'Search request failed. Please check your connection.', 'error');
        }
      },

      selectPlace(place: PlaceResult) {
        this.followUserLocation = false;
        this.hideSearchDropdown();
        this.currentPlace = place;

        const input = document.getElementById('maps-search-input') as HTMLInputElement | null;
        if (input) input.value = place.name;

        if (this.map && this.libs) {
          if (place.viewport) {
            this.map.fitBounds(place.viewport);
          } else {
            this.map.panTo({ lat: place.lat, lng: place.lon });
            if ((this.map.getZoom() ?? 0) < 15) {
              this.map.setZoom(15);
            }
          }

          this.clearMarkers();

          // Modern AdvancedMarkerElement + PinElement (using glyphText & marker.append, plain 'click' on weekly channel)
          const pin = new this.libs.markerLib.PinElement({
            background: '#10b981',
            borderColor: '#ffffff',
            glyphColor: '#ffffff',
            glyphText: '●'
          });
          const marker = new this.libs.markerLib.AdvancedMarkerElement({
            map: this.map,
            position: { lat: place.lat, lng: place.lon },
            title: place.name
          });
          marker.append(pin);

          const popupHtml = `
            <div class="p-1 text-slate-900 font-sans text-xs min-w-[180px] max-w-[260px]">
              <div class="font-bold text-sm leading-snug">${escapeHTML(place.name)}</div>
              <div class="text-[11px] text-slate-600 mt-1 leading-snug">${escapeHTML(place.displayName)}</div>
              <div class="mt-1.5 text-[10px] text-emerald-700 font-mono">${place.lat.toFixed(5)}, ${place.lon.toFixed(5)}</div>
            </div>
          `;
          marker.addEventListener('click', () => {
            if (this.infoWindow && this.map) {
              this.infoWindow.setContent(popupHtml);
              this.infoWindow.open({ anchor: marker, map: this.map });
            }
            this.showPlaceCard(place);
          });

          this.markers.push(marker);

          if (this.infoWindow) {
            this.infoWindow.setContent(popupHtml);
            this.infoWindow.open({ anchor: marker, map: this.map });
          }
        }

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

      // Reverse geocoding uses MashOS server proxy (/api/maps/reverse) to avoid CORS trap (CF1) and legacy Geocoder JS class.
      async reverseGeocodeCoords(lat: number, lon: number): Promise<{ name: string; displayName: string } | null> {
        try {
          const proxyResp = await fetch(`/api/maps/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`, { credentials: 'include' });
          if (proxyResp.ok) {
            const data = await proxyResp.json();
            if (data && (data.displayName || data.name)) {
              return {
                name: String(data.name || 'Selected Location'),
                displayName: String(data.displayName || `${lat.toFixed(5)}, ${lon.toFixed(5)}`)
              };
            }
          }
        } catch { /* fall through gracefully to coordinates */ }
        return null;
      },

      async handleMapClick(lat: number, lon: number) {
        this.showLoading('Looking up location...');
        const geo = await this.reverseGeocodeCoords(lat, lon);
        this.hideLoading();
        if (this.disposed) return;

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
          name: `Pinned Location (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
          displayName: `Coordinates: ${lat.toFixed(5)}, ${lon.toFixed(5)}`,
          lat,
          lon
        });
      },

      setGpsStatus(text: string, tone: 'idle' | 'acquiring' | 'locked' | 'approx' | 'error' = 'idle') {
        const statusEl = document.getElementById('maps-status-gps');
        if (statusEl) {
          statusEl.innerText = text;
          const colorMap: Record<string, string> = {
            idle: 'text-slate-400',
            acquiring: 'text-amber-300',
            locked: 'text-emerald-400',
            approx: 'text-sky-300',
            error: 'text-rose-400'
          };
          statusEl.className = colorMap[tone] || 'text-slate-400';
        }
        const btn = document.getElementById('maps-locate-btn');
        if (btn) {
          btn.classList.toggle('border-emerald-500/70', tone === 'locked');
          btn.classList.toggle('text-emerald-400', tone === 'locked');
          btn.classList.toggle('border-amber-400/70', tone === 'acquiring');
          btn.classList.toggle('text-amber-300', tone === 'acquiring');
          btn.classList.toggle('animate-pulse', tone === 'acquiring');
        }
      },

      locateMe(options?: { autoOpen?: boolean }) {
        const autoOpen = Boolean(options?.autoOpen);
        const seq = ++this.userLocateSeq;
        this.clearGeoWatch();
        this.followUserLocation = true;
        this.lastReverseCoords = null;
        this.setGpsStatus('GPS: Locking…', 'acquiring');
        this.showLoading(autoOpen ? 'Finding your location…' : 'Acquiring high-accuracy GPS…');

        if (typeof navigator === 'undefined' || !navigator.geolocation) {
          this.setGpsStatus('GPS: Unavailable', 'approx');
          void this.fallbackLocate(seq, autoOpen);
          return;
        }

        interface GpsSample {
          lat: number;
          lon: number;
          acc: number;
          ts: number;
          heading: number | null;
        }
        const samples: GpsSample[] = [];
        let bestSingle: GpsSample | null = null;
        let finished = false;
        let hasRenderedFirstFix = false;

        const computeWeightedFix = (list: GpsSample[]): GpsSample => {
          const bestAcc = Math.min(...list.map((s) => s.acc));
          const bestAnchor = list.find((s) => s.acc === bestAcc) || list[list.length - 1];
          const filtered = list.filter((s) => {
            if (s.acc > Math.max(bestAcc * 2.5, 40)) return false;
            const dKm = this.getDistanceFromLatLonInKm(bestAnchor.lat, bestAnchor.lon, s.lat, s.lon);
            return dKm * 1000 <= Math.max(bestAcc * 2, 120);
          });
          const active = filtered.length > 0 ? filtered : [bestAnchor];
          let sumW = 0;
          let sumLat = 0;
          let sumLon = 0;
          for (const s of active) {
            const safeAcc = Math.max(s.acc, 3);
            const w = 1 / (safeAcc * safeAcc);
            sumW += w;
            sumLat += s.lat * w;
            sumLon += s.lon * w;
          }
          const combinedAcc = Math.max(
            3,
            Math.round(Math.min(bestAcc, 1 / Math.sqrt(sumW)) * (active.length >= 2 ? 1.1 : 1))
          );
          return {
            lat: sumLat / sumW,
            lon: sumLon / sumW,
            acc: combinedAcc,
            ts: bestAnchor.ts,
            heading: bestAnchor.heading
          };
        };

        const commitFix = (fix: GpsSample, isFinal: boolean) => {
          if (this.userLocateSeq !== seq || this.disposed) return;
          const accRounded = Number.isFinite(fix.acc) ? Math.round(fix.acc) : undefined;
          const accText = accRounded !== undefined
            ? (accRounded < 1000 ? `±${accRounded}m` : `±${(accRounded / 1000).toFixed(1)}km`)
            : '';

          if (isFinal) {
            finished = true;
            this.clearGeoWatch();
            this.hideLoading();
            this.setGpsStatus(`GPS: ${accText || 'Locked'}`, accRounded !== undefined && accRounded <= 150 ? 'locked' : 'approx');
          } else {
            this.showLoading(`Refining GPS accuracy${accText ? ` (${accText})` : ''}…`);
            this.setGpsStatus(`GPS: ${accText || 'Refining…'}`, 'acquiring');
          }

          this.applyUserLocation(
            fix.lat,
            fix.lon,
            isFinal ? 'Precise GPS' : 'Refining GPS',
            accRounded,
            true,
            seq,
            { isUpdate: hasRenderedFirstFix, isFinal, heading: fix.heading }
          );
          hasRenderedFirstFix = true;
        };

        const tryCoarseThenFallback = () => {
          if (finished || this.userLocateSeq !== seq || this.disposed) return;
          this.clearGeoWatch();
          try {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                if (finished || this.userLocateSeq !== seq) return;
                const acc = typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy)
                  ? pos.coords.accuracy
                  : 1500;
                commitFix({
                  lat: pos.coords.latitude,
                  lon: pos.coords.longitude,
                  acc,
                  ts: pos.timestamp || Date.now(),
                  heading: typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading) ? pos.coords.heading : null
                }, true);
              },
              () => {
                if (!finished && this.userLocateSeq === seq) {
                  finished = true;
                  void this.fallbackLocate(seq, autoOpen);
                }
              },
              { timeout: 6000, enableHighAccuracy: false, maximumAge: 10000 }
            );
          } catch {
            finished = true;
            void this.fallbackLocate(seq, autoOpen);
          }
        };

        try {
          this.geoWatchId = navigator.geolocation.watchPosition(
            (pos) => {
              if (finished || this.userLocateSeq !== seq || this.disposed) return;
              const lat = pos.coords.latitude;
              const lon = pos.coords.longitude;
              if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
              const acc = typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy) && pos.coords.accuracy > 0
                ? pos.coords.accuracy
                : 9999;
              const sampleTs = pos.timestamp || Date.now();
              if (Date.now() - sampleTs > 15000 && bestSingle) return;

              const sample: GpsSample = {
                lat,
                lon,
                acc,
                ts: sampleTs,
                heading: typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading) ? pos.coords.heading : null
              };

              if (bestSingle && acc > Math.max(bestSingle.acc * 3, 250)) {
                return;
              }

              samples.push(sample);
              if (samples.length > 8) samples.shift();

              if (!bestSingle || acc <= bestSingle.acc) {
                bestSingle = sample;
              }

              const refined = computeWeightedFix(samples);
              const highPrecisionStable = refined.acc <= 12 && samples.filter((s) => s.acc <= 30).length >= 2;
              const superAccurate = refined.acc <= 6;

              commitFix(refined, highPrecisionStable || superAccurate);
            },
            (err) => {
              if (finished || this.userLocateSeq !== seq) return;
              if (bestSingle) {
                commitFix(computeWeightedFix(samples.length > 0 ? samples : [bestSingle]), true);
                return;
              }
              if (err && err.code === 1) {
                finished = true;
                this.clearGeoWatch();
                this.setGpsStatus('GPS: Permission denied', 'error');
                notifications.add(
                  'Location Permission Needed',
                  'Allow browser location access for exact GPS accuracy. Showing approximate network location instead.',
                  'warning'
                );
                void this.fallbackLocate(seq, autoOpen);
                return;
              }
              tryCoarseThenFallback();
            },
            { timeout: 15000, enableHighAccuracy: true, maximumAge: 0 }
          );

          this.geoRefineTimer = setTimeout(() => {
            if (finished || this.userLocateSeq !== seq) return;
            if (bestSingle) {
              commitFix(computeWeightedFix(samples.length > 0 ? samples : [bestSingle]), true);
            } else {
              tryCoarseThenFallback();
            }
          }, 12000);
        } catch {
          tryCoarseThenFallback();
        }
      },

      async fallbackLocate(seq?: number, autoOpen = false) {
        if (seq !== undefined && seq !== this.userLocateSeq) return;
        try {
          const ipResp = await fetch('https://ipwho.is/', { signal: AbortSignal.timeout(4500) });
          if (ipResp.ok) {
            const ipData = await ipResp.json();
            if (seq !== undefined && seq !== this.userLocateSeq) return;
            if (ipData && ipData.success !== false && typeof ipData.latitude === 'number' && typeof ipData.longitude === 'number') {
              const label = ipData.city ? `${ipData.city}${ipData.country ? ', ' + ipData.country : ''}` : 'Network Location';
              this.setGpsStatus('GPS: IP Approx', 'approx');
              this.applyUserLocation(ipData.latitude, ipData.longitude, label, 3500, false, seq, { isFinal: true });
              return;
            }
          }
        } catch { /* proceed to server /api/locate */ }

        try {
          const resp = await fetch('/api/locate', { signal: AbortSignal.timeout(4500) });
          if (resp.ok) {
            const data = await resp.json();
            if (seq !== undefined && seq !== this.userLocateSeq) return;
            if (data && data.success && typeof data.latitude === 'number' && typeof data.longitude === 'number') {
              const label = data.city ? `${data.city}${data.country ? ', ' + data.country : ''}` : 'Network Location';
              this.setGpsStatus('GPS: IP Approx', 'approx');
              this.applyUserLocation(data.latitude, data.longitude, label, 4000, false, seq, { isFinal: true });
              return;
            }
          }
        } catch { /* proceed to saved location */ }

        if (seq !== undefined && seq !== this.userLocateSeq) return;

        const mState = this.getMapsCloudState();
        if (typeof mState.userLat === 'number' && typeof mState.userLon === 'number') {
          this.setGpsStatus('GPS: Last Saved', 'approx');
          this.applyUserLocation(mState.userLat, mState.userLon, 'Last Known Location', mState.userAcc || 1500, false, seq, { isFinal: true });
          return;
        }

        this.hideLoading();
        this.setGpsStatus(autoOpen ? 'GPS: Ready' : 'GPS: Unavailable', 'idle');
      },

      createUserBeaconElement(isGps: boolean, headingDeg: number | null): HTMLElement {
        const wrapper = document.createElement('div');
        wrapper.className = 'relative flex items-center justify-center w-9 h-9 pointer-events-auto';
        const arrowHtml = headingDeg !== null
          ? `<span style="transform:rotate(${headingDeg}deg)" class="absolute inset-0 flex items-start justify-center pointer-events-none"><span class="w-0 h-0 -mt-1.5 border-l-[4px] border-r-[4px] border-b-[7px] border-l-transparent border-r-transparent border-b-blue-500"></span></span>`
          : '';
        wrapper.innerHTML = `
          ${arrowHtml}
          <span class="animate-ping absolute w-7 h-7 rounded-full ${isGps ? 'bg-emerald-400' : 'bg-blue-400'} opacity-65"></span>
          <span class="relative w-4 h-4 rounded-full ${isGps ? 'bg-emerald-600' : 'bg-blue-600'} border-2 border-white shadow-xl flex items-center justify-center">
            <span class="w-1.5 h-1.5 rounded-full bg-white"></span>
          </span>
        `;
        return wrapper;
      },

      applyUserLocation(
        lat: number,
        lon: number,
        label: string,
        accuracyMeters?: number,
        isGps = false,
        seq?: number,
        opts?: { isUpdate?: boolean; isFinal?: boolean; heading?: number | null }
      ) {
        const isUpdate = Boolean(opts?.isUpdate);
        const isFinal = opts?.isFinal !== false;
        if (isFinal) this.hideLoading();
        if (!this.map || !this.libs || this.disposed) return;

        this.userCoords = { lat, lon };
        this.saveMapsCloudPatch({
          lat,
          lon,
          ...(isGps || (typeof accuracyMeters === 'number' && accuracyMeters <= 5000)
            ? {
                userLat: lat,
                userLon: lon,
                userAcc: accuracyMeters,
                userLocAt: Date.now()
              }
            : {})
        });

        const targetZoom = typeof accuracyMeters === 'number'
          ? (accuracyMeters <= 25 ? 18 : accuracyMeters <= 80 ? 17 : accuracyMeters <= 350 ? 15 : accuracyMeters <= 2500 ? 14 : 13)
          : (isGps ? 16 : 13);

        if (this.followUserLocation) {
          this.map.panTo({ lat, lng: lon });
          if (!isUpdate || (isFinal && (this.map.getZoom() ?? 0) < targetZoom)) {
            this.map.setZoom(targetZoom);
          }
        }

        const radius = typeof accuracyMeters === 'number' && accuracyMeters > 0
          ? Math.min(Math.max(accuracyMeters, 6), 25000)
          : 0;

        if (radius > 0) {
          if (this.userAccuracyCircle) {
            this.userAccuracyCircle.setCenter({ lat, lng: lon });
            this.userAccuracyCircle.setRadius(radius);
            this.userAccuracyCircle.setOptions({
              strokeColor: isGps ? '#10b981' : '#3b82f6',
              fillColor: isGps ? '#34d399' : '#60a5fa'
            });
          } else {
            this.userAccuracyCircle = new this.libs.mapsLib.Circle({
              map: this.map,
              center: { lat, lng: lon },
              radius,
              strokeColor: isGps ? '#10b981' : '#3b82f6',
              strokeOpacity: 0.75,
              strokeWeight: 1.5,
              fillColor: isGps ? '#34d399' : '#60a5fa',
              fillOpacity: isGps ? 0.14 : 0.12,
              clickable: false
            });
          }
        } else if (this.userAccuracyCircle) {
          this.userAccuracyCircle.setMap(null);
          this.userAccuracyCircle = null;
        }

        const accLabel = typeof accuracyMeters === 'number'
          ? (accuracyMeters < 1000 ? `±${accuracyMeters}m` : `±${(accuracyMeters / 1000).toFixed(1)}km`)
          : '';
        const headingDeg = typeof opts?.heading === 'number' && Number.isFinite(opts.heading) ? opts.heading : null;

        const renderPopupHtml = (title: string, subtitle: string) => `
          <div class="text-xs p-1 text-slate-900 min-w-[190px]">
            <div class="font-bold text-blue-600 flex items-center justify-between gap-2">
              <span>${escapeHTML(title)}</span>
              ${accLabel ? `<span class="text-[10px] font-mono ${isGps && (accuracyMeters ?? 9999) <= 100 ? 'text-emerald-700 bg-emerald-100' : 'text-sky-700 bg-sky-100'} px-1.5 py-0.5 rounded">${escapeHTML(accLabel)}</span>` : ''}
            </div>
            <div class="text-[11px] text-slate-600 mt-0.5 leading-snug">${escapeHTML(subtitle)}</div>
            <div class="text-[9px] font-mono text-slate-400 mt-1">${lat.toFixed(6)}°N, ${lon.toFixed(6)}°E</div>
          </div>
        `;

        if (this.userLocationMarker) {
          this.userLocationMarker.position = { lat, lng: lon };
          this.userLocationMarker.replaceChildren(this.createUserBeaconElement(isGps, headingDeg));
        } else {
          const marker = new this.libs.markerLib.AdvancedMarkerElement({
            map: this.map,
            position: { lat, lng: lon },
            title: 'Your Location',
            zIndex: 1000
          });
          marker.append(this.createUserBeaconElement(isGps, headingDeg));
          marker.addEventListener('click', () => {
            if (this.infoWindow && this.map) {
              this.infoWindow.setContent(renderPopupHtml(this.lastPopupTitle, this.lastPopupSubtitle));
              this.infoWindow.open({ anchor: marker, map: this.map });
            }
          });
          this.userLocationMarker = marker;
        }

        if (!isUpdate || isFinal) {
          this.lastPopupTitle = this.lastPopupTitle || 'Your Location';
          this.lastPopupSubtitle = label;
          this.currentPlace = {
            id: 'user_current_location',
            name: label.includes('Location') || label.includes('GPS') ? label : `My Location (${label})`,
            displayName: `${label}${accLabel ? ` (${accLabel})` : ''} • ${lat.toFixed(6)}, ${lon.toFixed(6)}`,
            lat,
            lon
          };
          this.showPlaceCard(this.currentPlace);
        }

        const startInput = document.getElementById('maps-dir-start') as HTMLInputElement | null;
        if (startInput && !startInput.value) {
          startInput.value = 'Current Location';
        }

        const distSinceRev = this.lastReverseCoords
          ? this.getDistanceFromLatLonInKm(this.lastReverseCoords.lat, this.lastReverseCoords.lon, lat, lon) * 1000
          : Infinity;
        if (!isFinal && distSinceRev < 15) return;

        this.lastReverseCoords = { lat, lon };
        const activeSeq = seq ?? this.userLocateSeq;
        void this.reverseGeocodeCoords(lat, lon).then((geo: { name: string; displayName: string } | null) => {
          if (!geo || activeSeq !== this.userLocateSeq || !this.map || this.disposed) return;
          const placeTitle = geo.name || 'My Location';
          const detailLine = accLabel ? `${geo.displayName} (${accLabel})` : geo.displayName;
          this.lastPopupTitle = placeTitle;
          this.lastPopupSubtitle = geo.displayName;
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
        if (!panel) return;
        panel.classList.toggle('hidden');
        if (!panel.classList.contains('hidden') && this.currentPlace) {
          const destInput = document.getElementById('maps-dir-dest') as HTMLInputElement | null;
          if (destInput && this.currentPlace.id !== 'user_current_location') {
            destInput.value = this.currentPlace.name;
          }
        }
      },

      setTravelMode(mode: TravelModeKey) {
        this.travelMode = mode;
        const buttons = document.querySelectorAll('#maps-travel-modes .maps-mode-btn');
        buttons.forEach((btn) => {
          const el = btn as HTMLButtonElement;
          const active = el.dataset.mode === mode;
          el.className = `maps-mode-btn py-1.5 px-2 rounded-lg text-[11px] font-semibold border cursor-pointer transition ${
            active
              ? 'border-blue-500 bg-blue-600/30 text-blue-200'
              : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
          }`;
        });
        this.routeLatchedError = false;
      },

      useCurrentLocationForStart() {
        const startInput = document.getElementById('maps-dir-start') as HTMLInputElement | null;
        if (startInput) startInput.value = 'Current Location';
        if (!this.userCoords) {
          this.locateMe();
        }
      },

      setAsDestination() {
        const panel = document.getElementById('maps-directions-panel');
        if (panel?.classList.contains('hidden')) {
          panel.classList.remove('hidden');
        }
        const destInput = document.getElementById('maps-dir-dest') as HTMLInputElement | null;
        if (destInput && this.currentPlace) {
          destInput.value = this.currentPlace.name;
        }
      },

      clearRoute() {
        for (const poly of this.routePolylines) {
          poly.setMap(null);
        }
        this.routePolylines = [];
        for (const m of this.routeWaypointMarkers) {
          m.map = null;
        }
        this.routeWaypointMarkers = [];
        document.getElementById('maps-route-summary')?.classList.add('hidden');
      },

      async resolveLocationInput(text: string, allowCurrentPlace: boolean): Promise<{ lat: number; lng: number } | null> {
        if (text.toLowerCase().includes('current')) {
          if (this.userCoords) {
            return { lat: this.userCoords.lat, lng: this.userCoords.lon };
          }
          const mState = this.getMapsCloudState();
          if (typeof mState.userLat === 'number' && typeof mState.userLon === 'number') {
            return { lat: mState.userLat, lng: mState.userLon };
          }
        }
        if (allowCurrentPlace && this.currentPlace && this.currentPlace.name.toLowerCase() === text.toLowerCase()) {
          return { lat: this.currentPlace.lat, lng: this.currentPlace.lon };
        }
        const found = await this.searchPlacesByText(text);
        if (found[0]) {
          return { lat: found[0].lat, lng: found[0].lon };
        }
        return null;
      },

      async calculateRoute() {
        if (!this.map || !this.libs) {
          notifications.add('Directions', 'Google Maps is still loading. Please try again in a moment.', 'warning');
          return;
        }
        if (this.routeLatchedError) {
          this.routeLatchedError = false;
        }

        const startVal = (document.getElementById('maps-dir-start') as HTMLInputElement | null)?.value?.trim() || '';
        const destVal = (document.getElementById('maps-dir-dest') as HTMLInputElement | null)?.value?.trim() || '';
        if (!startVal || !destVal) {
          notifications.add('Directions', 'Please specify both Start (A) and Destination (B).', 'warning');
          return;
        }

        this.showLoading('Calculating route...');
        try {
          const [origin, destination] = await Promise.all([
            this.resolveLocationInput(startVal, false),
            this.resolveLocationInput(destVal, true)
          ]);

          if (!origin || !destination) {
            this.hideLoading();
            notifications.add('Route Error', 'Could not resolve coordinates for one or both locations.', 'warning');
            return;
          }

          // Modern Routes API: Route.computeRoutes() replaces legacy DirectionsService / DirectionsRenderer.
          const modeKey = this.travelMode as TravelModeKey;
          const result = await this.libs.routesLib.Route.computeRoutes({
            origin,
            destination,
            travelMode: modeKey as google.maps.TravelMode,
            fields: ['path', 'viewport', 'distanceMeters', 'durationMillis', 'localizedValues']
          });

          this.hideLoading();
          const route = result?.routes?.[0];
          if (!route) {
            notifications.add('Directions', 'No route found between those two locations.', 'warning');
            return;
          }

          this.clearRoute();

          const polylines = route.createPolylines({
            polylineOptions: {
              strokeColor: this.travelMode === 'WALKING' ? '#10b981' : this.travelMode === 'TRANSIT' ? '#a855f7' : '#3b82f6',
              strokeOpacity: 0.9,
              strokeWeight: 5
            }
          });
          for (const poly of polylines) {
            poly.setMap(this.map);
          }
          this.routePolylines = polylines;

          try {
            const waypointMarkers = await route.createWaypointAdvancedMarkers();
            for (const wm of waypointMarkers) {
              wm.map = this.map;
            }
            this.routeWaypointMarkers = waypointMarkers;
          } catch { /* polyline already rendered */ }

          if (route.viewport) {
            this.map.fitBounds(route.viewport, 60);
          }

          const summary = document.getElementById('maps-route-summary');
          const modeEl = document.getElementById('maps-route-mode');
          const distEl = document.getElementById('maps-route-distance');
          const durEl = document.getElementById('maps-route-duration');

          const modeLabels: Record<TravelModeKey, string> = {
            DRIVING: 'Driving',
            WALKING: 'Walking',
            TRANSIT: 'Transit'
          };
          if (modeEl) modeEl.innerText = modeLabels[modeKey];
          if (distEl) distEl.innerText = route.localizedValues?.distance || formatDistanceMeters(route.distanceMeters);
          if (durEl) durEl.innerText = route.localizedValues?.duration || formatDurationMillis(route.durationMillis);
          if (summary) summary.classList.remove('hidden');
        } catch (err) {
          this.hideLoading();
          if (isQuotaOrBillingError(err)) {
            this.routeLatchedError = true;
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            notifications.add('Maps Quota', 'Google Maps Platform quota reached. Try again later.', 'error');
            return;
          }
          notifications.add('Route Failed', 'Unable to calculate route for the selected travel mode.', 'error');
        }
      },

      getDistanceFromLatLonInKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
        const R = 6371;
        const dLat = (lat2 - lat1) * (Math.PI / 180);
        const dLon = (lon2 - lon1) * (Math.PI / 180);
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
          Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
      },

      toggleBookmarksPanel() {
        const panel = document.getElementById('maps-bookmarks-panel');
        if (!panel) return;
        panel.classList.toggle('hidden');
        if (!panel.classList.contains('hidden')) {
          this.renderBookmarksList();
        }
      },

      // Default to empty list so no hardcoded/LLM-sourced place data is pre-filled.
      loadSavedPlaces() {
        const mState = this.getMapsCloudState();
        this.savedPlaces = Array.isArray(mState.savedPlaces) ? mState.savedPlaces : [];
      },

      renderBookmarksList() {
        const list = document.getElementById('maps-bookmarks-list');
        if (!list) return;

        if (this.savedPlaces.length === 0) {
          list.innerHTML = `<p class="text-slate-400 text-center py-4 text-xs">No saved places yet.<br><span class="text-[10px]">Search or click the map to bookmark a place.</span></p>`;
          return;
        }

        list.innerHTML = this.savedPlaces.map((p: SavedPlace) => `
          <div class="p-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 transition flex items-center justify-between group">
            <div data-place-id="${escapeHTML(p.id)}" onclick="window.MashMapsCtrl.goToSavedPlace(this.dataset.placeId || '')" class="min-w-0 flex-1 cursor-pointer">
              <div class="font-semibold text-white truncate text-xs">${escapeHTML(p.name)}</div>
              <div class="text-[10px] text-slate-400 truncate">${escapeHTML(p.address)}</div>
            </div>
            <button type="button" data-place-id="${escapeHTML(p.id)}" onclick="window.MashMapsCtrl.deleteSavedPlace(this.dataset.placeId || '')"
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
          notifications.add('Saved Places', `"${this.currentPlace.name}" is already saved.`, 'info');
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
        notifications.add('Saved Places', `Saved "${newPlace.name}".`, 'success');
        const panel = document.getElementById('maps-bookmarks-panel');
        if (panel && !panel.classList.contains('hidden')) {
          this.renderBookmarksList();
        }
      },

      goToSavedPlace(id: string) {
        const place = this.savedPlaces.find((p: SavedPlace) => p.id === id);
        if (!place) return;
        this.selectPlace({
          id: place.id,
          name: place.name,
          displayName: place.address,
          lat: place.lat,
          lon: place.lon
        });
        document.getElementById('maps-bookmarks-panel')?.classList.add('hidden');
      },

      deleteSavedPlace(id: string) {
        this.savedPlaces = this.savedPlaces.filter((p: SavedPlace) => p.id !== id);
        this.saveMapsCloudPatch({ savedPlaces: this.savedPlaces });
        this.renderBookmarksList();
      },

      copyCoords() {
        if (!this.currentPlace) return;
        const str = `${this.currentPlace.lat.toFixed(6)}, ${this.currentPlace.lon.toFixed(6)}`;
        navigator.clipboard?.writeText(str).catch(() => {});
      },

      clearMarkers() {
        for (const m of this.markers) {
          m.map = null;
        }
        this.markers = [];
      },

      clearSearch() {
        const input = document.getElementById('maps-search-input') as HTMLInputElement | null;
        if (input) input.value = '';
        document.getElementById('maps-search-clear')?.classList.add('hidden');
        this.resetSessionToken();
        this.pendingSuggestions.clear();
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
    ctrl.disposed = true;
    ctrl.userLocateSeq += 1;
    ctrl.clearGeoWatch?.();
    if (ctrl.debounceTimer) clearTimeout(ctrl.debounceTimer);
    ctrl.clearMarkers?.();
    ctrl.clearRoute?.();
    if (ctrl.userLocationMarker) {
      ctrl.userLocationMarker.map = null;
      ctrl.userLocationMarker = null;
    }
    if (ctrl.userAccuracyCircle) {
      ctrl.userAccuracyCircle.setMap(null);
      ctrl.userAccuracyCircle = null;
    }
    ctrl.infoWindow?.close?.();
    ctrl.infoWindow = null;
    ctrl.map = null;
  }
};
