// MashOS Geolocation & Live Weather Service
// Uses browser navigator.geolocation with location permission support,
// reverse geocoding via OpenStreetMap, and live meteorological feeds via Open-Meteo

import { CLOUD_APP_STATE_EVENT, userCloudSync } from './userCloudSync.ts';

export interface WeatherData {
  cityName: string;
  countryName?: string;
  latitude: number;
  longitude: number;
  temperatureC: number;
  temperatureF: number;
  weatherCode: number;
  conditionText: string;
  conditionIcon: string;
  humidity: number;
  windSpeedKm: number;
  isDay: boolean;
  lastUpdated: number;
  permissionGranted: boolean;
  permissionStatus: 'prompt' | 'granted' | 'denied';
}

type WeatherListener = (data: WeatherData) => void;

class WeatherService {
  private cachedData: WeatherData | null = null;
  private listeners: WeatherListener[] = [];
  private isFetching: boolean = false;

  constructor() {
    this.loadCache();
    // Periodically refresh weather every 20 minutes
    setInterval(() => {
      this.refreshWeather(false);
    }, 20 * 60 * 1000);
    if (typeof window !== 'undefined') {
      window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
        const detail = (ev as CustomEvent).detail;
        if (!detail || detail.appId === 'weather_cache') {
          this.loadCache();
          if (this.cachedData) this.notifyListeners(this.cachedData);
        }
      });
      window.addEventListener('mashos_before_logout', () => {
        this.cachedData = null;
      });
    }
  }

  private loadCache() {
    const saved = userCloudSync.getAppState<{ data?: WeatherData | null }>('weather_cache', { data: null });
    this.cachedData = saved?.data || null;
  }

  private saveCache(data: WeatherData) {
    this.cachedData = data;
    userCloudSync.setAppState('weather_cache', { data });
    this.notifyListeners(data);
  }

  public subscribe(fn: WeatherListener): () => void {
    this.listeners.push(fn);
    if (this.cachedData) fn(this.cachedData);
    return () => {
      this.listeners = this.listeners.filter(l => l !== fn);
    };
  }

  private notifyListeners(data: WeatherData) {
    this.listeners.forEach(l => {
      try { l(data); } catch (e) { console.warn('Weather listener error:', e); }
    });
  }

  public getCached(): WeatherData | null {
    return this.cachedData;
  }

  public async init() {
    if (!this.cachedData) {
      // Attempt passive location request or IP fallback
      await this.refreshWeather(false);
    } else {
      // If cached data is older than 30 minutes, refresh silently
      if (Date.now() - this.cachedData.lastUpdated > 30 * 60 * 1000) {
        this.refreshWeather(false);
      }
    }
  }

  public async requestLocationPermission(): Promise<WeatherData | null> {
    return this.refreshWeather(true);
  }

  public async refreshWeather(promptUser: boolean = false): Promise<WeatherData | null> {
    if (this.isFetching) return this.cachedData;
    this.isFetching = true;

    try {
      // 1. Try browser Geolocation if supported
      if ('geolocation' in navigator) {
        const coords = await this.getBrowserCoords(promptUser);
        if (coords) {
          const weather = await this.fetchWeatherForCoords(coords.latitude, coords.longitude, true);
          this.saveCache(weather);
          this.isFetching = false;
          return weather;
        }
      }

      // 2. Fallback to IP geolocation or default
      const fallback = await this.fetchFallbackWeather();
      this.saveCache(fallback);
      this.isFetching = false;
      return fallback;
    } catch (err) {
      console.warn('Weather fetch error:', err);
      this.isFetching = false;
      if (this.cachedData) return this.cachedData;
      return this.getDefaultWeather();
    }
  }

  private getBrowserCoords(promptUser: boolean): Promise<{ latitude: number; longitude: number } | null> {
    return new Promise(resolve => {
      if (!('geolocation' in navigator)) {
        return resolve(null);
      }

      // If not prompting and permissions API says 'denied', skip
      if (!promptUser && navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'geolocation' as PermissionName }).then(res => {
          if (res.state === 'denied') {
            return resolve(null);
          }
          this.queryGeolocation(resolve);
        }).catch(() => {
          this.queryGeolocation(resolve);
        });
      } else {
        this.queryGeolocation(resolve);
      }
    });
  }

  private queryGeolocation(resolve: (val: { latitude: number; longitude: number } | null) => void) {
    let settled = false;
    const finish = (val: { latitude: number; longitude: number } | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      resolve(val);
    };

    const hardTimer = setTimeout(() => finish(null), 11500);

    const tryCoarse = () => {
      navigator.geolocation.getCurrentPosition(
        pos => finish({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
        () => finish(null),
        { timeout: 4000, enableHighAccuracy: false, maximumAge: 30000 }
      );
    };

    navigator.geolocation.getCurrentPosition(
      pos => finish({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      err => {
        if (err && err.code === 1) {
          finish(null);
        } else {
          tryCoarse();
        }
      },
      { timeout: 7500, enableHighAccuracy: true, maximumAge: 0 }
    );
  }

  private async fetchWeatherForCoords(lat: number, lon: number, permissionGranted: boolean): Promise<WeatherData> {
    // 1. Reverse Geocoding to determine precise Neighborhood / City / Place
    let cityName = 'Detected Location';
    let countryName = '';

    try {
      const formatAddressName = (addr: Record<string, any>) => {
        const fine = addr.neighbourhood || addr.suburb || addr.city_district || '';
        const city = addr.city || addr.town || addr.village || addr.county || addr.state || '';
        if (fine && city && fine.toLowerCase() !== city.toLowerCase()) {
          return `${fine}, ${city}`;
        }
        return fine || city || 'Local Region';
      };

      const proxyRes = await fetch(`/api/maps/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`, {
        signal: AbortSignal.timeout(4500)
      });
      if (proxyRes.ok) {
        const proxyData = await proxyRes.json();
        if (proxyData?.address) {
          cityName = formatAddressName(proxyData.address);
          countryName = proxyData.address.country || '';
        } else if (proxyData?.name) {
          cityName = String(proxyData.name);
        }
      } else {
        const geoRes = await fetch(
          `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json&zoom=16&addressdetails=1`
        );
        if (geoRes.ok) {
          const geoData = await geoRes.json();
          const addr = geoData.address || {};
          cityName = formatAddressName(addr);
          countryName = addr.country || '';
        }
      }
    } catch {
      // Fallback
    }

    // 2. Open-Meteo Current Weather
    const meteoUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,is_day`;
    const wRes = await fetch(meteoUrl);
    const wData = await wRes.json();
    const cur = wData.current || {};

    const tempC = Math.round(cur.temperature_2m ?? 20);
    const tempF = Math.round((tempC * 9) / 5 + 32);
    const code = cur.weather_code ?? 0;
    const isDay = cur.is_day !== 0;
    const condition = this.interpretWeatherCode(code, isDay);

    return {
      cityName,
      countryName,
      latitude: lat,
      longitude: lon,
      temperatureC: tempC,
      temperatureF: tempF,
      weatherCode: code,
      conditionText: condition.text,
      conditionIcon: condition.icon,
      humidity: Math.round(cur.relative_humidity_2m ?? 50),
      windSpeedKm: Math.round(cur.wind_speed_10m ?? 8),
      isDay,
      lastUpdated: Date.now(),
      permissionGranted,
      permissionStatus: permissionGranted ? 'granted' : 'prompt'
    };
  }

  private async fetchFallbackWeather(): Promise<WeatherData> {
    let lat = 37.7749;
    let lon = -122.4194;
    let city = 'San Francisco';
    let country = 'United States';
    let resolved = false;

    try {
      const localRes = await fetch('/api/locate', { signal: AbortSignal.timeout(4000) });
      if (localRes.ok) {
        const loc = await localRes.json();
        if (loc?.success && typeof loc.latitude === 'number' && typeof loc.longitude === 'number') {
          lat = loc.latitude;
          lon = loc.longitude;
          city = loc.city || city;
          country = loc.country || country;
          resolved = true;
        }
      }
    } catch { /* proceed to ipapi fallback */ }

    if (!resolved) {
      try {
        const ipRes = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(4000) });
        if (ipRes.ok) {
          const ipData = await ipRes.json();
          if (ipData.latitude && ipData.longitude) {
            lat = ipData.latitude;
            lon = ipData.longitude;
            city = ipData.city || city;
            country = ipData.country_name || country;
          }
        }
      } catch { /* use default */ }
    }

    const res = await this.fetchWeatherForCoords(lat, lon, false);
    if (!res.cityName || res.cityName === 'Detected Location' || res.cityName === 'Local Region') {
      res.cityName = city;
    }
    res.countryName = res.countryName || country;
    res.permissionStatus = 'prompt';
    return res;
  }

  private getDefaultWeather(): WeatherData {
    return {
      cityName: 'Cupertino',
      countryName: 'United States',
      latitude: 37.3229,
      longitude: -122.0322,
      temperatureC: 21,
      temperatureF: 70,
      weatherCode: 0,
      conditionText: 'Clear Sky',
      conditionIcon: '☀️',
      humidity: 48,
      windSpeedKm: 9,
      isDay: true,
      lastUpdated: Date.now(),
      permissionGranted: false,
      permissionStatus: 'prompt'
    };
  }

  private interpretWeatherCode(code: number, isDay: boolean) {
    if (code === 0) return { text: 'Clear Sky', icon: isDay ? '☀️' : '🌙' };
    if (code === 1 || code === 2) return { text: 'Partly Cloudy', icon: isDay ? '⛅' : '☁️' };
    if (code === 3) return { text: 'Overcast', icon: '☁️' };
    if (code >= 45 && code <= 48) return { text: 'Foggy', icon: '🌫️' };
    if (code >= 51 && code <= 55) return { text: 'Light Drizzle', icon: '🌦️' };
    if (code >= 61 && code <= 65) return { text: 'Rain', icon: '🌧️' };
    if (code >= 71 && code <= 77) return { text: 'Snow', icon: '❄️' };
    if (code >= 80 && code <= 82) return { text: 'Showers', icon: '🌧️' };
    if (code >= 95) return { text: 'Thunderstorm', icon: '⛈️' };
    return { text: 'Fair Weather', icon: isDay ? '☀️' : '🌙' };
  }
}

export const weatherService = new WeatherService();
(window as any).WeatherService = weatherService;
