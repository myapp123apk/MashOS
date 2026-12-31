// MashOS YouTube Application — Real Live YouTube Search, Autocomplete, Shorts, Channels, Subscriptions, Watch Page (Likes, Description, Comments, Related) & Official YouTube Embed Player
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, isSafeImageUrl, refreshIcons } from '../core/utils.ts';
import { osConfirm, osPrompt } from '../core/osDialog.ts';

export interface YouTubeVideo {
  id: string;
  listId?: string;
  title: string;
  channel: string;
  channelId?: string;
  channelAvatar?: string;
  duration?: string;
  views?: string;
  publishedText?: string;
  thumbnail?: string;
  watchedAt?: number;
  isShort?: boolean;
}

interface YouTubeWatchDetails {
  id: string;
  title: string;
  channel: string;
  channelId?: string;
  channelAvatar?: string;
  subscriberCount?: string;
  views?: string;
  exactViews?: string;
  likes?: string;
  publishedText?: string;
  duration?: string;
  description?: string;
  isLive?: boolean;
}

interface YouTubeComment {
  id: string;
  author: string;
  avatar: string;
  text: string;
  likes: string;
  published: string;
}

interface YouTubeChannel {
  id: string;
  name: string;
  handle?: string;
  subscribers?: string;
  avatar?: string;
  description?: string;
  url?: string;
}

interface YouTubePlaylist {
  id: string;
  name: string;
  externalListId?: string;
  videos: YouTubeVideo[];
  createdAt: number;
}

type YouTubeView = 'home' | 'shorts' | 'subscriptions' | 'watch' | 'channel' | 'queue' | 'later' | 'history' | 'playlists';

interface YouTubeState {
  view: YouTubeView;
  query: string;
  activeCategory: string;
  loading: boolean;
  error: string;
  results: YouTubeVideo[];
  suggestions: string[];
  showSuggestions: boolean;
  current: YouTubeVideo | null;
  watchLoading: boolean;
  watchDetails: YouTubeWatchDetails | null;
  related: YouTubeVideo[];
  comments: YouTubeComment[];
  descExpanded: boolean;
  shorts: YouTubeVideo[];
  shortsLoading: boolean;
  shortsError: string;
  activeShortIdx: number;
  channelLoading: boolean;
  channelError: string;
  activeChannel: YouTubeChannel | null;
  channelVideos: YouTubeVideo[];
  subscriptions: YouTubeChannel[];
  subFeed: YouTubeVideo[];
  subFeedLoading: boolean;
  useNoCookie: boolean;
  theater: boolean;
  sidebarOpen: boolean;
  selectedPlaylistId: string | null;
  queue: YouTubeVideo[];
  watchLater: YouTubeVideo[];
  history: YouTubeVideo[];
  playlists: YouTubePlaylist[];
  notice: string;
}

const STORAGE_KEY = 'mashos_youtube_library_v2';
const LEGACY_STORAGE_KEY = 'mashos_youtube_library_v1';
const YT_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const YT_LIST_ID_RE = /^[a-zA-Z0-9_-]{10,64}$/;
const YT_CHANNEL_ID_RE = /^UC[a-zA-Z0-9_-]{18,32}$/;

const CATEGORIES = [
  { id: 'all', label: 'All', query: 'popular videos today' },
  { id: 'music', label: 'Music', query: 'official music video' },
  { id: 'gaming', label: 'Gaming', query: 'gaming highlights new' },
  { id: 'tech', label: 'Tech', query: 'tech review 2026' },
  { id: 'coding', label: 'Programming', query: 'programming tutorial' },
  { id: 'science', label: 'Science', query: 'science explained' },
  { id: 'space', label: 'Space', query: 'nasa space 4k' },
  { id: 'podcasts', label: 'Podcasts', query: 'full podcast episode' },
  { id: 'sports', label: 'Sports', query: 'sports highlights' },
  { id: 'news', label: 'News', query: 'world news live' },
  { id: 'movies', label: 'Trailers', query: 'official movie trailer' },
  { id: 'live', label: 'Live', query: 'live stream news music' }
];

function loadLibrary(): Pick<YouTubeState, 'queue' | 'watchLater' | 'history' | 'playlists' | 'subscriptions' | 'useNoCookie'> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return { queue: [], watchLater: [], history: [], playlists: [], subscriptions: [], useNoCookie: false };
    const parsed = JSON.parse(raw);
    return {
      queue: Array.isArray(parsed?.queue) ? parsed.queue.slice(0, 100) : [],
      watchLater: Array.isArray(parsed?.watchLater) ? parsed.watchLater.slice(0, 200) : [],
      history: Array.isArray(parsed?.history) ? parsed.history.slice(0, 200) : [],
      playlists: Array.isArray(parsed?.playlists) ? parsed.playlists.slice(0, 50) : [],
      subscriptions: Array.isArray(parsed?.subscriptions) ? parsed.subscriptions.slice(0, 80) : [],
      useNoCookie: Boolean(parsed?.useNoCookie === true)
    };
  } catch {
    return { queue: [], watchLater: [], history: [], playlists: [], subscriptions: [], useNoCookie: false };
  }
}

function saveLibrary(state: YouTubeState) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        queue: state.queue.slice(0, 100),
        watchLater: state.watchLater.slice(0, 200),
        history: state.history.slice(0, 200),
        playlists: state.playlists.slice(0, 50),
        subscriptions: state.subscriptions.slice(0, 80),
        useNoCookie: state.useNoCookie
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

function parseYouTubeInput(raw: string): { videoId?: string; listId?: string; channelId?: string } | null {
  const input = raw.trim();
  if (!input) return null;

  if (YT_VIDEO_ID_RE.test(input)) return { videoId: input };
  if (YT_CHANNEL_ID_RE.test(input)) return { channelId: input };
  if (/^@[a-zA-Z0-9._-]{2,40}$/.test(input)) return { channelId: input };

  let candidate = input;
  if (!/^https?:\/\//i.test(candidate) && /(?:youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const url = new URL(candidate);
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host !== 'youtube.com' && host !== 'youtu.be' && host !== 'youtube-nocookie.com' && host !== 'music.youtube.com') {
      return null;
    }

    const listParam = url.searchParams.get('list') || '';
    const listId = YT_LIST_ID_RE.test(listParam) ? listParam : undefined;
    const parts = url.pathname.split('/').filter(Boolean);

    if (host === 'youtu.be' && parts[0] && YT_VIDEO_ID_RE.test(parts[0])) {
      return { videoId: parts[0], listId };
    }

    const vParam = url.searchParams.get('v') || '';
    if (YT_VIDEO_ID_RE.test(vParam)) return { videoId: vParam, listId };

    if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0]) && YT_VIDEO_ID_RE.test(parts[1])) {
      return { videoId: parts[1], listId };
    }

    if (parts.length >= 2 && parts[0] === 'channel' && YT_CHANNEL_ID_RE.test(parts[1])) {
      return { channelId: parts[1] };
    }

    if (parts[0] && /^@[a-zA-Z0-9._-]{2,40}$/.test(parts[0])) {
      return { channelId: parts[0] };
    }

    if (listId) return { listId };
  } catch {
    return null;
  }
  return null;
}

function buildThumbUrl(video: YouTubeVideo): string {
  if (video.thumbnail && isSafeImageUrl(video.thumbnail)) return video.thumbnail;
  if (video.id && YT_VIDEO_ID_RE.test(video.id)) return `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`;
  return '';
}

function buildExternalUrl(video: YouTubeVideo): string {
  if (video.id && YT_VIDEO_ID_RE.test(video.id)) {
    if (video.isShort) return `https://www.youtube.com/shorts/${encodeURIComponent(video.id)}`;
    const listSuffix = video.listId && YT_LIST_ID_RE.test(video.listId) ? `&list=${encodeURIComponent(video.listId)}` : '';
    return `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}${listSuffix}`;
  }
  if (video.listId && YT_LIST_ID_RE.test(video.listId)) {
    return `https://www.youtube.com/playlist?list=${encodeURIComponent(video.listId)}`;
  }
  return 'https://www.youtube.com/';
}

function buildEmbedUrl(video: YouTubeVideo, useNoCookie: boolean): string {
  const host = useNoCookie ? 'https://www.youtube-nocookie.com' : 'https://www.youtube.com';
  const baseParams = 'autoplay=1&rel=1&playsinline=1';
  if (video.id && YT_VIDEO_ID_RE.test(video.id)) {
    const listParam = video.listId && YT_LIST_ID_RE.test(video.listId) ? `&list=${encodeURIComponent(video.listId)}` : '';
    return `${host}/embed/${encodeURIComponent(video.id)}?${baseParams}${listParam}`;
  }
  if (video.listId && YT_LIST_ID_RE.test(video.listId)) {
    return `${host}/embed/videoseries?list=${encodeURIComponent(video.listId)}&${baseParams}`;
  }
  return '';
}

function formatMetaLine(video: YouTubeVideo): string {
  const parts: string[] = [];
  if (video.views) parts.push(video.views);
  if (video.publishedText) parts.push(video.publishedText);
  return parts.map((p) => escapeHTML(p)).join(' · ');
}

function videoKey(v: YouTubeVideo): string {
  return v.id || (v.listId ? `list:${v.listId}` : '');
}

function isSubscribed(channelId?: string): boolean {
  if (!channelId) return false;
  return state.subscriptions.some((c) => c.id === channelId || (c.handle && c.handle.toLowerCase() === channelId.toLowerCase()));
}

function renderAvatar(url: string | undefined, name: string, sizeClass = 'w-9 h-9'): string {
  const initial = (name || 'Y').trim().charAt(0).toUpperCase();
  if (url && isSafeImageUrl(url)) {
    return `
      <div class="${sizeClass} rounded-full overflow-hidden bg-neutral-800 shrink-0 flex items-center justify-center text-xs font-semibold text-neutral-300">
        <img src="${escapeHTML(url)}" alt="${escapeHTML(name)}" referrerpolicy="no-referrer" loading="lazy"
          onerror="this.style.display='none'; if(this.nextElementSibling) this.nextElementSibling.classList.remove('hidden');"
          class="w-full h-full object-cover" />
        <span class="hidden">${escapeHTML(initial)}</span>
      </div>
    `;
  }
  return `<div class="${sizeClass} rounded-full bg-neutral-800 text-neutral-200 shrink-0 flex items-center justify-center text-xs font-semibold">${escapeHTML(initial)}</div>`;
}

const persisted = loadLibrary();
const state: YouTubeState = {
  view: 'home',
  query: '',
  activeCategory: 'all',
  loading: false,
  error: '',
  results: [],
  suggestions: [],
  showSuggestions: false,
  current: null,
  watchLoading: false,
  watchDetails: null,
  related: [],
  comments: [],
  descExpanded: false,
  shorts: [],
  shortsLoading: false,
  shortsError: '',
  activeShortIdx: 0,
  channelLoading: false,
  channelError: '',
  activeChannel: null,
  channelVideos: [],
  subscriptions: persisted.subscriptions,
  subFeed: [],
  subFeedLoading: false,
  useNoCookie: persisted.useNoCookie,
  theater: false,
  sidebarOpen: true,
  selectedPlaylistId: null,
  queue: persisted.queue,
  watchLater: persisted.watchLater,
  history: persisted.history,
  playlists: persisted.playlists,
  notice: ''
};

let initialFetchDone = false;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;
let suggestTimer: ReturnType<typeof setTimeout> | null = null;
let lastSearchAbort: AbortController | null = null;
let lastWatchAbort: AbortController | null = null;
let lastSuggestAbort: AbortController | null = null;

function setNotice(msg: string) {
  state.notice = msg;
  const el = document.getElementById('yt-notice-banner');
  if (el) {
    el.textContent = msg;
    el.classList.toggle('hidden', !msg);
  }
  if (noticeTimer) clearTimeout(noticeTimer);
  if (msg) {
    noticeTimer = setTimeout(() => {
      state.notice = '';
      const banner = document.getElementById('yt-notice-banner');
      if (banner) banner.classList.add('hidden');
    }, 3000);
  }
}

function isInWatchLater(video: YouTubeVideo): boolean {
  const k = videoKey(video);
  return !!k && state.watchLater.some((v) => videoKey(v) === k);
}

function isInQueue(video: YouTubeVideo): boolean {
  const k = videoKey(video);
  return !!k && state.queue.some((v) => videoKey(v) === k);
}

function renderVideoThumb(video: YouTubeVideo, sizeClass = 'aspect-video'): string {
  const thumb = buildThumbUrl(video);
  const safeAlt = escapeHTML(video.title || 'YouTube Video');
  const durationBadge = video.duration
    ? `<span class="absolute bottom-1.5 right-1.5 bg-black/85 text-white text-[11px] font-medium px-1.5 py-0.5 rounded tabular-nums">${escapeHTML(video.duration)}</span>`
    : video.listId && !video.id
      ? `<span class="absolute bottom-1.5 right-1.5 bg-black/85 text-white text-[11px] font-medium px-1.5 py-0.5 rounded">Playlist</span>`
      : '';
  return `
    <div class="relative ${sizeClass} w-full rounded-xl overflow-hidden bg-neutral-900 shrink-0">
      ${thumb
        ? `<img src="${escapeHTML(thumb)}" alt="${safeAlt}" referrerpolicy="no-referrer" loading="lazy"
             onerror="this.style.display='none'; if(this.nextElementSibling) this.nextElementSibling.classList.remove('hidden');"
             class="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" />
           <div class="hidden absolute inset-0 flex items-center justify-center text-neutral-600">
             <i data-lucide="play-circle" class="w-8 h-8"></i>
           </div>`
        : `<div class="absolute inset-0 flex items-center justify-center text-neutral-600">
             <i data-lucide="play-circle" class="w-8 h-8"></i>
           </div>`
      }
      ${durationBadge}
    </div>
  `;
}

type CardSource = 'results' | 'later' | 'history' | 'playlist' | 'channel' | 'subfeed' | 'related';

function getSourceList(source: CardSource): YouTubeVideo[] {
  switch (source) {
    case 'results': return state.results;
    case 'later': return state.watchLater;
    case 'history': return state.history;
    case 'channel': return state.channelVideos;
    case 'subfeed': return state.subFeed;
    case 'related': return state.related;
    case 'playlist': {
      const pl = state.playlists.find((p) => p.id === state.selectedPlaylistId);
      return pl ? pl.videos : [];
    }
  }
}

function renderVideoCard(video: YouTubeVideo, idx: number, source: CardSource): string {
  const saved = isInWatchLater(video);
  const queued = isInQueue(video);
  const safeKey = escapeHTML(videoKey(video));
  const channelClick = video.channelId
    ? `data-cid="${escapeHTML(video.channelId)}" data-cname="${escapeHTML(video.channel)}" data-cavatar="${escapeHTML(video.channelAvatar || '')}" onclick="window.MashYouTubeCtrl.openChannel(this.dataset.cid || '', this.dataset.cname || '', this.dataset.cavatar || '')"`
    : '';

  return `
    <article class="group flex flex-col gap-2.5 min-w-0">
      <button type="button" onclick="window.MashYouTubeCtrl.playFrom('${source}', ${idx})"
        class="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 rounded-xl cursor-pointer">
        ${renderVideoThumb(video)}
      </button>
      <div class="flex items-start gap-2.5 min-w-0">
        ${source !== 'channel' ? (
          video.channelId
            ? `<button type="button" ${channelClick} class="cursor-pointer mt-0.5 shrink-0" title="${escapeHTML(video.channel)}">${renderAvatar(video.channelAvatar, video.channel, 'w-8 h-8')}</button>`
            : `<div class="mt-0.5 shrink-0">${renderAvatar(video.channelAvatar, video.channel, 'w-8 h-8')}</div>`
        ) : ''}
        <div class="flex-1 min-w-0">
          <button type="button" onclick="window.MashYouTubeCtrl.playFrom('${source}', ${idx})"
            class="text-left w-full cursor-pointer">
            <h4 class="text-[14px] font-semibold text-white leading-snug line-clamp-2">${escapeHTML(video.title)}</h4>
          </button>
          <div class="mt-1 flex flex-col text-[12px] text-[#aaaaaa] leading-snug">
            ${source !== 'channel' ? (
              video.channelId
                ? `<button type="button" ${channelClick} class="text-left truncate hover:text-white transition-colors cursor-pointer">${escapeHTML(video.channel || 'YouTube')}</button>`
                : `<span class="truncate">${escapeHTML(video.channel || 'YouTube')}</span>`
            ) : ''}
            <span class="truncate">${formatMetaLine(video) || 'YouTube'}</span>
          </div>
        </div>
      </div>
      <div class="flex items-center gap-3 text-[11px] text-[#aaaaaa] ${source !== 'channel' ? 'pl-10' : ''} opacity-85 group-hover:opacity-100">
        <button type="button" data-yt-key="${safeKey}" onclick="window.MashYouTubeCtrl.toggleWatchLaterByKey(this.dataset.ytKey || '', '${source}', ${idx})"
          class="flex items-center gap-1 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 ${saved ? 'text-white' : ''}">
          <i data-lucide="${saved ? 'bookmark-check' : 'clock'}" class="w-3.5 h-3.5"></i>
          <span>${saved ? 'Saved' : 'Later'}</span>
        </button>
        <button type="button" onclick="window.MashYouTubeCtrl.addToQueueFrom('${source}', ${idx})"
          class="flex items-center gap-1 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0">
          <i data-lucide="${queued ? 'list-checks' : 'list-plus'}" class="w-3.5 h-3.5"></i>
          <span>${queued ? 'Queued' : 'Queue'}</span>
        </button>
        ${source === 'later'
          ? `<button type="button" onclick="window.MashYouTubeCtrl.removeWatchLater(${idx})" class="ml-auto hover:text-red-400 cursor-pointer">Remove</button>`
          : source === 'history'
            ? `<button type="button" onclick="window.MashYouTubeCtrl.removeHistory(${idx})" class="ml-auto hover:text-red-400 cursor-pointer">Remove</button>`
            : source === 'playlist'
              ? `<button type="button" onclick="window.MashYouTubeCtrl.removeFromSelectedPlaylist(${idx})" class="ml-auto hover:text-red-400 cursor-pointer">Remove</button>`
              : `<button type="button" onclick="window.MashYouTubeCtrl.promptAddToPlaylist('${source}', ${idx})" class="ml-auto hover:text-white cursor-pointer whitespace-nowrap shrink-0">Save</button>`
        }
      </div>
    </article>
  `;
}

function renderSidebar(): string {
  if (!state.sidebarOpen) return '';
  const navBtn = (view: YouTubeView, icon: string, label: string, count?: number) => {
    const active = state.view === view;
    return `
      <button type="button" onclick="window.MashYouTubeCtrl.setView('${view}')"
        class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
          active ? 'bg-[#272727] text-white font-semibold' : 'text-[#f1f1f1] hover:bg-[#272727]/70'
        }">
        <span class="flex items-center gap-3 min-w-0">
          <i data-lucide="${icon}" class="w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-[#cccccc]'}"></i>
          <span class="truncate">${escapeHTML(label)}</span>
        </span>
        ${typeof count === 'number' && count > 0 ? `<span class="text-[11px] text-[#aaaaaa] tabular-nums shrink-0">${count}</span>` : ''}
      </button>
    `;
  };

  return `
    <aside class="w-52 shrink-0 bg-[#0f0f0f] px-2.5 py-2 flex flex-col gap-0.5 overflow-y-auto border-r border-white/5">
      ${navBtn('home', 'home', 'Home')}
      ${navBtn('shorts', 'flame', 'Shorts')}
      ${navBtn('subscriptions', 'tv', 'Subscriptions', state.subscriptions.length)}
      ${state.current ? navBtn('watch', 'play-square', 'Now playing') : ''}
      <div class="my-2 border-t border-white/10"></div>
      <div class="px-3 py-1 text-[11px] font-semibold text-[#aaaaaa] uppercase tracking-wider">You</div>
      ${navBtn('history', 'history', 'History')}
      ${navBtn('playlists', 'list-video', 'Playlists', state.playlists.length)}
      ${navBtn('later', 'clock', 'Watch later', state.watchLater.length)}
      ${navBtn('queue', 'list-music', 'Queue', state.queue.length)}

      ${state.subscriptions.length > 0 ? `
        <div class="my-2 border-t border-white/10"></div>
        <div class="px-3 py-1 text-[11px] font-semibold text-[#aaaaaa] uppercase tracking-wider">Subscriptions</div>
        ${state.subscriptions.slice(0, 12).map((ch) => `
          <button type="button" data-cid="${escapeHTML(ch.id)}" data-cname="${escapeHTML(ch.name)}" data-cavatar="${escapeHTML(ch.avatar || '')}" onclick="window.MashYouTubeCtrl.openChannel(this.dataset.cid || '', this.dataset.cname || '', this.dataset.cavatar || '')"
            class="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[12px] transition-colors cursor-pointer min-w-0 ${
              state.view === 'channel' && state.activeChannel?.id === ch.id
                ? 'bg-[#272727] text-white font-medium'
                : 'text-[#e5e5e5] hover:bg-[#272727]/60'
            }">
            ${renderAvatar(ch.avatar, ch.name, 'w-5 h-5')}
            <span class="truncate">${escapeHTML(ch.name)}</span>
          </button>
        `).join('')}
      ` : ''}

      <div class="mt-auto pt-3 border-t border-white/10 px-2 pb-1">
        <a href="https://www.youtube.com/" target="_blank" rel="noopener noreferrer"
          class="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#272727] hover:bg-[#3a3a3a] text-[12px] font-medium text-white transition-colors whitespace-nowrap">
          <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
          <span>Open youtube.com</span>
        </a>
      </div>
    </aside>
  `;
}

function renderCategoryBar(): string {
  return `
    <div class="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
      ${CATEGORIES.map((c) => {
        const active = !state.query && state.activeCategory === c.id;
        return `
          <button type="button" onclick="window.MashYouTubeCtrl.selectCategory('${c.id}')"
            class="px-3 py-1.5 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              active ? 'bg-white text-[#0f0f0f]' : 'bg-[#272727] text-[#f1f1f1] hover:bg-[#3a3a3a]'
            }">
            ${escapeHTML(c.label)}
          </button>
        `;
      }).join('')}
    </div>
  `;
}

function renderWatchView(): string {
  const v = state.current;
  if (!v) return renderHomeView();

  const details = state.watchDetails && state.watchDetails.id === v.id ? state.watchDetails : null;
  const title = details?.title || v.title || 'YouTube Video';
  const channel = details?.channel || v.channel || 'YouTube';
  const channelId = details?.channelId || v.channelId || '';
  const channelAvatar = details?.channelAvatar || v.channelAvatar || '';
  const subCount = details?.subscriberCount || '';
  const viewsText = details?.exactViews || details?.views || v.views || '';
  const publishedText = details?.publishedText || v.publishedText || '';
  const likes = details?.likes || '';
  const description = details?.description || '';
  const subscribed = isSubscribed(channelId);

  const embedUrl = buildEmbedUrl(v, state.useNoCookie);
  const externalUrl = buildExternalUrl(v);
  const saved = isInWatchLater(v);
  const queued = isInQueue(v);

  const upNextList = state.queue.length > 0
    ? state.queue
    : (state.related.length > 0 ? state.related : state.results.filter((r) => videoKey(r) !== videoKey(v)).slice(0, 14));
  const upNextSource: 'queue' | 'related' | 'results' =
    state.queue.length > 0 ? 'queue' : (state.related.length > 0 ? 'related' : 'results');

  const sidePanel = `
    <div class="${state.theater ? 'w-full mt-5' : 'w-full lg:w-[340px] xl:w-[380px] shrink-0'} flex flex-col gap-3">
      <div class="flex items-center justify-between">
        <h3 class="text-sm font-semibold text-white">${state.queue.length > 0 ? 'Queue' : 'Up next'}</h3>
        ${state.queue.length > 0
          ? `<button type="button" onclick="window.MashYouTubeCtrl.playNextInQueue()" class="text-xs text-[#3ea6ff] hover:underline font-medium cursor-pointer">Play next</button>`
          : ''}
      </div>
      ${state.watchLoading && upNextList.length === 0
        ? `<div class="space-y-2.5 animate-pulse">${Array.from({ length: 6 }).map(() => `<div class="flex gap-2"><div class="w-40 aspect-video rounded-lg bg-[#272727]"></div><div class="flex-1 space-y-2"><div class="h-3 bg-[#272727] rounded w-full"></div><div class="h-3 bg-[#272727] rounded w-2/3"></div></div></div>`).join('')}</div>`
        : upNextList.length === 0
          ? `<div class="p-4 rounded-xl bg-[#181818] text-xs text-[#aaaaaa]">No related videos found yet.</div>`
          : `<div class="${state.theater ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4' : 'flex flex-col gap-2.5'}">
              ${upNextList.map((item, idx) => `
                <div class="group flex gap-2.5 items-start min-w-0">
                  <button type="button" onclick="window.MashYouTubeCtrl.${upNextSource === 'queue' ? `playQueueIndex(${idx})` : `playFrom('${upNextSource}', ${idx})`}"
                    class="w-40 shrink-0 cursor-pointer rounded-lg">
                    ${renderVideoThumb(item)}
                  </button>
                  <div class="flex-1 min-w-0">
                    <button type="button" onclick="window.MashYouTubeCtrl.${upNextSource === 'queue' ? `playQueueIndex(${idx})` : `playFrom('${upNextSource}', ${idx})`}"
                      class="text-left w-full cursor-pointer">
                      <div class="text-[13px] font-medium text-white leading-snug line-clamp-2">${escapeHTML(item.title)}</div>
                      <div class="text-[11px] text-[#aaaaaa] mt-1 truncate">${escapeHTML(item.channel || 'YouTube')}</div>
                      <div class="text-[11px] text-[#aaaaaa] truncate">${formatMetaLine(item)}</div>
                    </button>
                    ${upNextSource === 'queue'
                      ? `<button type="button" onclick="window.MashYouTubeCtrl.removeQueue(${idx})" class="mt-1 text-[11px] text-[#aaaaaa] hover:text-red-400 cursor-pointer">Remove</button>`
                      : ''}
                  </div>
                </div>
              `).join('')}
            </div>`
      }
    </div>
  `;

  const channelOpenAttr = channelId
    ? `data-cid="${escapeHTML(channelId)}" data-cname="${escapeHTML(channel)}" data-cavatar="${escapeHTML(channelAvatar)}" onclick="window.MashYouTubeCtrl.openChannel(this.dataset.cid || '', this.dataset.cname || '', this.dataset.cavatar || '')"`
    : '';

  return `
    <div class="p-4 lg:p-5 flex ${state.theater ? 'flex-col' : 'flex-col lg:flex-row'} gap-5 min-w-0">
      <div class="flex-1 min-w-0 space-y-3">
        <div class="w-full aspect-video bg-black rounded-xl overflow-hidden shadow-lg">
          ${embedUrl
            ? `<iframe
                 key="${escapeHTML(embedUrl)}"
                 src="${escapeHTML(embedUrl)}"
                 title="${escapeHTML(title)}"
                 class="w-full h-full border-0"
                 referrerpolicy="strict-origin-when-cross-origin"
                 allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                 allowfullscreen></iframe>`
            : `<div class="w-full h-full flex flex-col items-center justify-center text-[#aaaaaa] gap-2">
                 <i data-lucide="alert-circle" class="w-7 h-7"></i>
                 <p class="text-xs">Unable to build embed URL.</p>
               </div>`
          }
        </div>

        <h1 class="text-[18px] lg:text-[20px] font-bold text-white leading-snug" style="text-wrap: balance;">${escapeHTML(title)}</h1>

        <!-- Channel + Actions Bar -->
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            ${channelId
              ? `<button type="button" ${channelOpenAttr} class="cursor-pointer shrink-0">${renderAvatar(channelAvatar, channel, 'w-10 h-10')}</button>`
              : renderAvatar(channelAvatar, channel, 'w-10 h-10')
            }
            <div class="min-w-0">
              ${channelId
                ? `<button type="button" ${channelOpenAttr} class="font-semibold text-[14px] text-white hover:underline truncate block cursor-pointer text-left">${escapeHTML(channel)}</button>`
                : `<div class="font-semibold text-[14px] text-white truncate">${escapeHTML(channel)}</div>`
              }
              ${subCount ? `<div class="text-[12px] text-[#aaaaaa] truncate">${escapeHTML(subCount)}</div>` : ''}
            </div>
            ${channelId ? `
              <button type="button" data-cid="${escapeHTML(channelId)}" data-cname="${escapeHTML(channel)}" data-cavatar="${escapeHTML(channelAvatar)}" onclick="window.MashYouTubeCtrl.toggleSubscribe(this.dataset.cid || '', this.dataset.cname || '', this.dataset.cavatar || '')"
                class="ml-1 px-4 py-2 rounded-full text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  subscribed ? 'bg-[#272727] text-white hover:bg-[#3a3a3a]' : 'bg-white text-[#0f0f0f] hover:bg-neutral-200'
                }">
                ${subscribed ? 'Subscribed' : 'Subscribe'}
              </button>
            ` : ''}
          </div>

          <div class="flex flex-wrap items-center gap-2">
            ${likes ? `
              <span class="px-3.5 py-1.5 rounded-full bg-[#272727] text-[13px] font-medium text-white flex items-center gap-1.5 whitespace-nowrap shrink-0">
                <i data-lucide="thumbs-up" class="w-4 h-4"></i>
                <span>${escapeHTML(likes)}</span>
              </span>
            ` : ''}
            <button type="button" onclick="window.MashYouTubeCtrl.toggleWatchLaterCurrent()"
              class="px-3.5 py-1.5 rounded-full text-[13px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                saved ? 'bg-white text-[#0f0f0f]' : 'bg-[#272727] hover:bg-[#3a3a3a] text-white'
              }">
              <i data-lucide="${saved ? 'bookmark-check' : 'clock'}" class="w-4 h-4"></i>
              <span>${saved ? 'Saved' : 'Watch later'}</span>
            </button>
            <button type="button" onclick="window.MashYouTubeCtrl.toggleQueueCurrent()"
              class="px-3.5 py-1.5 rounded-full bg-[#272727] hover:bg-[#3a3a3a] text-white text-[13px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0">
              <i data-lucide="${queued ? 'list-checks' : 'list-plus'}" class="w-4 h-4"></i>
              <span>${queued ? 'Queued' : 'Queue'}</span>
            </button>
            <button type="button" onclick="window.MashYouTubeCtrl.promptAddCurrentToPlaylist()"
              class="px-3.5 py-1.5 rounded-full bg-[#272727] hover:bg-[#3a3a3a] text-white text-[13px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0">
              <i data-lucide="folder-plus" class="w-4 h-4"></i>
              <span>Save</span>
            </button>
            <button type="button" onclick="window.MashYouTubeCtrl.toggleTheater()"
              class="px-3 py-1.5 rounded-full bg-[#272727] hover:bg-[#3a3a3a] text-white text-[13px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0">
              <i data-lucide="${state.theater ? 'minimize-2' : 'maximize-2'}" class="w-4 h-4"></i>
              <span>${state.theater ? 'Default' : 'Theater'}</span>
            </button>
            <a href="${escapeHTML(externalUrl)}" target="_blank" rel="noopener noreferrer"
              class="px-3.5 py-1.5 rounded-full bg-[#cc0000] hover:bg-[#e60000] text-white text-[13px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0">
              <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
              <span>YouTube</span>
            </a>
          </div>
        </div>

        <!-- Description Box -->
        <div class="rounded-xl bg-[#272727]/80 hover:bg-[#272727] transition-colors p-3 text-[13px] text-[#f1f1f1] space-y-1.5">
          <div class="font-semibold flex flex-wrap items-center gap-2 text-[13px]">
            ${viewsText ? `<span>${escapeHTML(viewsText)}</span>` : ''}
            ${publishedText ? `<span>${escapeHTML(publishedText)}</span>` : ''}
            <button type="button" onclick="window.MashYouTubeCtrl.toggleEmbedHost()" class="ml-auto text-[11px] font-normal text-[#aaaaaa] hover:text-white cursor-pointer">
              Player: ${state.useNoCookie ? 'Privacy embed' : 'Official YouTube'} · Switch
            </button>
          </div>
          ${description
            ? `<div class="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[#e5e5e5] ${state.descExpanded ? '' : 'line-clamp-3'}">${escapeHTML(description)}</div>
               <button type="button" onclick="window.MashYouTubeCtrl.toggleDescription()" class="text-[12px] font-semibold text-white hover:underline cursor-pointer">
                 ${state.descExpanded ? 'Show less' : '...more'}
               </button>`
            : state.watchLoading
              ? `<div class="text-[12px] text-[#aaaaaa]">Loading video details…</div>`
              : `<div class="text-[12px] text-[#aaaaaa]">No description provided.</div>`
          }
        </div>

        <!-- Real YouTube Comments -->
        <section class="pt-2 space-y-4">
          <div class="flex items-center justify-between">
            <h3 class="text-[15px] font-bold text-white">
              Comments ${state.comments.length > 0 ? `<span class="text-[#aaaaaa] font-normal text-[13px] ml-1">${state.comments.length} loaded</span>` : ''}
            </h3>
            <a href="${escapeHTML(externalUrl)}" target="_blank" rel="noopener noreferrer" class="text-[12px] text-[#3ea6ff] hover:underline">
              Post a comment on YouTube
            </a>
          </div>
          ${state.watchLoading && state.comments.length === 0
            ? `<div class="text-xs text-[#aaaaaa]">Loading real comments from YouTube…</div>`
            : state.comments.length === 0
              ? `<div class="text-xs text-[#aaaaaa]">No comments available for this video.</div>`
              : `<div class="space-y-4">
                  ${state.comments.map((c) => `
                    <div class="flex items-start gap-3 min-w-0">
                      ${renderAvatar(c.avatar, c.author, 'w-9 h-9')}
                      <div class="flex-1 min-w-0 space-y-0.5">
                        <div class="flex items-center gap-2 text-[12px]">
                          <span class="font-semibold text-white truncate">${escapeHTML(c.author)}</span>
                          ${c.published ? `<span class="text-[#aaaaaa] shrink-0">${escapeHTML(c.published)}</span>` : ''}
                        </div>
                        <div class="text-[13px] text-[#f1f1f1] whitespace-pre-wrap break-words leading-relaxed">${escapeHTML(c.text)}</div>
                        ${c.likes ? `<div class="text-[11px] text-[#aaaaaa] flex items-center gap-1 pt-0.5"><i data-lucide="thumbs-up" class="w-3 h-3"></i><span>${escapeHTML(c.likes)}</span></div>` : ''}
                      </div>
                    </div>
                  `).join('')}
                </div>`
          }
        </section>
      </div>

      ${sidePanel}
    </div>
  `;
}

function renderShortsView(): string {
  if (state.shortsLoading) {
    return `<div class="h-full flex items-center justify-center text-sm text-[#aaaaaa]">Loading live YouTube Shorts…</div>`;
  }
  if (state.shortsError) {
    return `
      <div class="p-8 text-center space-y-3">
        <div class="text-sm text-white">${escapeHTML(state.shortsError)}</div>
        <button type="button" onclick="window.MashYouTubeCtrl.loadShorts(true)" class="px-4 py-1.5 rounded-full bg-[#272727] hover:bg-[#3a3a3a] text-white text-xs font-semibold cursor-pointer">Retry</button>
      </div>
    `;
  }
  if (state.shorts.length === 0) {
    return `<div class="p-8 text-center text-sm text-[#aaaaaa]">No Shorts loaded right now.</div>`;
  }
  const idx = Math.max(0, Math.min(state.activeShortIdx, state.shorts.length - 1));
  const cur = state.shorts[idx];
  const embedUrl = buildEmbedUrl({ ...cur, isShort: true }, state.useNoCookie);

  return `
    <div class="h-full flex flex-col lg:flex-row items-center justify-center gap-6 p-4 min-h-0">
      <div class="flex flex-col items-center gap-2 shrink-0 h-full max-h-[600px]">
        <div class="h-full max-h-[540px] aspect-[9/16] bg-black rounded-2xl overflow-hidden shadow-2xl border border-white/10">
          <iframe
            key="${escapeHTML(embedUrl)}"
            src="${escapeHTML(embedUrl)}"
            title="${escapeHTML(cur.title)}"
            class="w-full h-full border-0"
            referrerpolicy="strict-origin-when-cross-origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
            allowfullscreen></iframe>
        </div>
        <div class="text-center max-w-[320px]">
          <div class="text-[13px] font-semibold text-white line-clamp-1">${escapeHTML(cur.title)}</div>
          <div class="text-[11px] text-[#aaaaaa]">${escapeHTML(cur.views || '')}</div>
        </div>
      </div>

      <div class="flex flex-row lg:flex-col items-center gap-3">
        <button type="button" ${idx === 0 ? 'disabled' : ''} onclick="window.MashYouTubeCtrl.stepShort(-1)"
          class="w-11 h-11 rounded-full bg-[#272727] hover:bg-[#3a3a3a] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer transition-colors" title="Previous Short">
          <i data-lucide="chevron-up" class="w-5 h-5"></i>
        </button>
        <span class="text-xs text-[#aaaaaa] tabular-nums">${idx + 1} / ${state.shorts.length}</span>
        <button type="button" ${idx >= state.shorts.length - 1 ? 'disabled' : ''} onclick="window.MashYouTubeCtrl.stepShort(1)"
          class="w-11 h-11 rounded-full bg-[#272727] hover:bg-[#3a3a3a] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer transition-colors" title="Next Short">
          <i data-lucide="chevron-down" class="w-5 h-5"></i>
        </button>
        <a href="https://www.youtube.com/shorts/${encodeURIComponent(cur.id)}" target="_blank" rel="noopener noreferrer"
          class="w-11 h-11 rounded-full bg-[#272727] hover:bg-[#3a3a3a] text-white flex items-center justify-center transition-colors" title="Open Short on YouTube">
          <i data-lucide="external-link" class="w-4 h-4"></i>
        </a>
      </div>
    </div>
  `;
}

function renderChannelView(): string {
  const ch = state.activeChannel;
  if (state.channelLoading) {
    return `<div class="p-8 text-center text-sm text-[#aaaaaa]">Loading channel from YouTube…</div>`;
  }
  if (state.channelError || !ch) {
    return `<div class="p-8 text-center text-sm text-[#aaaaaa]">${escapeHTML(state.channelError || 'Channel not found.')}</div>`;
  }
  const subscribed = isSubscribed(ch.id);

  return `
    <div class="p-4 lg:p-6 space-y-6">
      <div class="flex flex-wrap items-center gap-4 pb-5 border-b border-white/10">
        ${renderAvatar(ch.avatar, ch.name, 'w-20 h-20')}
        <div class="flex-1 min-w-[200px] space-y-1">
          <h2 class="text-2xl font-bold text-white">${escapeHTML(ch.name)}</h2>
          <div class="text-[13px] text-[#aaaaaa] flex flex-wrap items-center gap-2">
            ${ch.handle ? `<span>${escapeHTML(ch.handle)}</span>` : ''}
            ${ch.subscribers ? `<span>· ${escapeHTML(ch.subscribers)}</span>` : ''}
          </div>
          ${ch.description ? `<p class="text-[12px] text-[#aaaaaa] line-clamp-2 max-w-2xl">${escapeHTML(ch.description)}</p>` : ''}
        </div>
        <div class="flex items-center gap-2 shrink-0">
          ${ch.id ? `
            <button type="button" data-cid="${escapeHTML(ch.id)}" data-cname="${escapeHTML(ch.name)}" data-cavatar="${escapeHTML(ch.avatar || '')}" onclick="window.MashYouTubeCtrl.toggleSubscribe(this.dataset.cid || '', this.dataset.cname || '', this.dataset.cavatar || '')"
              class="px-5 py-2 rounded-full text-[13px] font-semibold cursor-pointer transition-colors ${
                subscribed ? 'bg-[#272727] text-white hover:bg-[#3a3a3a]' : 'bg-white text-[#0f0f0f] hover:bg-neutral-200'
              }">
              ${subscribed ? 'Subscribed' : 'Subscribe'}
            </button>
          ` : ''}
          <a href="${escapeHTML(ch.url && ch.url.startsWith('https://www.youtube.com/') ? ch.url : 'https://www.youtube.com/')}" target="_blank" rel="noopener noreferrer"
            class="px-4 py-2 rounded-full bg-[#272727] hover:bg-[#3a3a3a] text-white text-[13px] font-medium flex items-center gap-1.5">
            <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
            <span>YouTube</span>
          </a>
        </div>
      </div>

      <div class="space-y-4">
        <h3 class="text-base font-semibold text-white">Videos</h3>
        ${state.channelVideos.length === 0
          ? `<div class="p-8 text-center text-xs text-[#aaaaaa] bg-[#181818] rounded-xl">No videos found for this channel.</div>`
          : `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-6">
               ${state.channelVideos.map((v, idx) => renderVideoCard(v, idx, 'channel')).join('')}
             </div>`
        }
      </div>
    </div>
  `;
}

function renderSubscriptionsView(): string {
  if (state.subscriptions.length === 0) {
    return `
      <div class="p-10 text-center space-y-3">
        <i data-lucide="tv" class="w-10 h-10 text-neutral-600 mx-auto"></i>
        <h2 class="text-lg font-semibold text-white">No subscriptions yet</h2>
        <p class="text-xs text-[#aaaaaa] max-w-md mx-auto">Click <strong>Subscribe</strong> on any video or channel page to follow real YouTube channels and see their latest videos here.</p>
      </div>
    `;
  }

  return `
    <div class="p-4 lg:p-5 space-y-5">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-lg font-bold text-white">Subscriptions</h2>
        <button type="button" onclick="window.MashYouTubeCtrl.loadSubscriptionsFeed()"
          class="px-3 py-1.5 rounded-full bg-[#272727] hover:bg-[#3a3a3a] text-xs font-medium text-white cursor-pointer">Refresh feed</button>
      </div>
      <div class="flex items-center gap-3 overflow-x-auto pb-2 no-scrollbar">
        ${state.subscriptions.map((ch) => `
          <button type="button" data-cid="${escapeHTML(ch.id)}" data-cname="${escapeHTML(ch.name)}" data-cavatar="${escapeHTML(ch.avatar || '')}" onclick="window.MashYouTubeCtrl.openChannel(this.dataset.cid || '', this.dataset.cname || '', this.dataset.cavatar || '')"
            class="flex flex-col items-center gap-1.5 shrink-0 w-20 cursor-pointer group">
            ${renderAvatar(ch.avatar, ch.name, 'w-12 h-12')}
            <span class="text-[11px] text-[#e5e5e5] group-hover:text-white truncate w-full text-center">${escapeHTML(ch.name)}</span>
          </button>
        `).join('')}
      </div>
      ${state.subFeedLoading
        ? `<div class="p-8 text-center text-sm text-[#aaaaaa]">Loading latest videos from your subscribed channels…</div>`
        : state.subFeed.length === 0
          ? `<div class="p-8 text-center text-xs text-[#aaaaaa] bg-[#181818] rounded-xl">Click Refresh feed to fetch the latest videos from your subscribed channels.</div>`
          : `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-6">
               ${state.subFeed.map((v, idx) => renderVideoCard(v, idx, 'subfeed')).join('')}
             </div>`
      }
    </div>
  `;
}

function renderHomeView(): string {
  const heading = state.query
    ? `Results for "${escapeHTML(state.query)}"`
    : '';

  const grid = state.loading
    ? `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-6">
         ${Array.from({ length: 12 }).map(() => `
           <div class="space-y-2.5 animate-pulse">
             <div class="aspect-video w-full rounded-xl bg-[#272727]"></div>
             <div class="flex gap-2.5">
               <div class="w-8 h-8 rounded-full bg-[#272727] shrink-0"></div>
               <div class="flex-1 space-y-2">
                 <div class="h-3.5 w-5/6 rounded bg-[#272727]"></div>
                 <div class="h-3 w-1/2 rounded bg-[#272727]"></div>
               </div>
             </div>
           </div>
         `).join('')}
       </div>`
    : state.error
      ? `<div class="p-6 rounded-xl bg-[#181818] text-center space-y-3">
           <div class="text-sm font-medium text-white">${escapeHTML(state.error)}</div>
           <div class="flex items-center justify-center gap-2">
             <button type="button" onclick="window.MashYouTubeCtrl.retryLastSearch()"
               class="px-4 py-1.5 rounded-full bg-white text-[#0f0f0f] text-xs font-semibold cursor-pointer">Retry</button>
             <a href="https://www.youtube.com/" target="_blank" rel="noopener noreferrer"
               class="px-4 py-1.5 rounded-full bg-[#272727] text-white text-xs font-medium">Open youtube.com</a>
           </div>
         </div>`
      : state.results.length === 0
        ? `<div class="p-10 text-center text-sm text-[#aaaaaa]">Search YouTube or pick a category above.</div>`
        : `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-7">
             ${state.results.map((v, idx) => renderVideoCard(v, idx, 'results')).join('')}
           </div>`;

  return `
    <div class="p-4 lg:p-5 space-y-4">
      ${renderCategoryBar()}
      ${heading ? `<h2 class="text-base font-semibold text-white">${heading}</h2>` : ''}
      ${grid}
    </div>
  `;
}

function renderListCollection(title: string, subtitle: string, items: YouTubeVideo[], source: 'later' | 'history' | 'playlist', clearAction?: string): string {
  return `
    <div class="p-4 lg:p-5 space-y-4">
      <div class="flex items-end justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <h2 class="text-lg font-bold text-white">${escapeHTML(title)}</h2>
          <p class="text-xs text-[#aaaaaa] mt-0.5">${escapeHTML(subtitle)}</p>
        </div>
        ${clearAction && items.length > 0
          ? `<button type="button" onclick="${clearAction}" class="px-3 py-1.5 rounded-full bg-[#272727] hover:bg-[#3a3a3a] text-xs text-white cursor-pointer whitespace-nowrap shrink-0">Clear all</button>`
          : ''}
      </div>
      ${items.length === 0
        ? `<div class="p-10 text-center text-xs text-[#aaaaaa] bg-[#181818] rounded-xl">Nothing saved here yet.</div>`
        : `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-6">
             ${items.map((v, idx) => renderVideoCard(v, idx, source)).join('')}
           </div>`
      }
    </div>
  `;
}

function renderQueueView(): string {
  return `
    <div class="p-4 lg:p-5 space-y-4">
      <div class="flex items-end justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <h2 class="text-lg font-bold text-white">Up next queue</h2>
          <p class="text-xs text-[#aaaaaa] mt-0.5">${state.queue.length} queued video${state.queue.length === 1 ? '' : 's'}</p>
        </div>
        <div class="flex items-center gap-2">
          ${state.queue.length > 0
            ? `<button type="button" onclick="window.MashYouTubeCtrl.playQueueIndex(0)" class="px-4 py-1.5 rounded-full bg-white text-[#0f0f0f] text-xs font-semibold cursor-pointer">Play all</button>
               <button type="button" onclick="window.MashYouTubeCtrl.clearQueue()" class="px-3 py-1.5 rounded-full bg-[#272727] text-white text-xs cursor-pointer">Clear</button>`
            : ''}
        </div>
      </div>
      ${state.queue.length === 0
        ? `<div class="p-10 text-center text-xs text-[#aaaaaa] bg-[#181818] rounded-xl">Your queue is empty.</div>`
        : `<div class="divide-y divide-white/10">
             ${state.queue.map((v, idx) => `
               <div class="py-3 flex items-center gap-3 min-w-0">
                 <span class="w-5 text-xs text-[#aaaaaa] tabular-nums shrink-0">${idx + 1}</span>
                 <button type="button" onclick="window.MashYouTubeCtrl.playQueueIndex(${idx})" class="w-36 shrink-0 cursor-pointer rounded-lg">${renderVideoThumb(v)}</button>
                 <button type="button" onclick="window.MashYouTubeCtrl.playQueueIndex(${idx})" class="flex-1 min-w-0 text-left cursor-pointer">
                   <div class="text-sm font-medium text-white line-clamp-2">${escapeHTML(v.title)}</div>
                   <div class="text-xs text-[#aaaaaa] mt-1 truncate">${escapeHTML(v.channel || 'YouTube')} · ${formatMetaLine(v)}</div>
                 </button>
                 <button type="button" onclick="window.MashYouTubeCtrl.removeQueue(${idx})" class="px-3 py-1 rounded-full text-xs text-[#aaaaaa] hover:text-red-400 cursor-pointer shrink-0">Remove</button>
               </div>
             `).join('')}
           </div>`
      }
    </div>
  `;
}

function renderPlaylistsView(): string {
  const selected = state.selectedPlaylistId
    ? state.playlists.find((p) => p.id === state.selectedPlaylistId) || null
    : null;

  if (selected) {
    return `
      <div class="p-4 lg:p-5 space-y-4">
        <div class="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-3">
          <div class="space-y-1">
            <button type="button" onclick="window.MashYouTubeCtrl.openPlaylist(null)" class="text-xs text-[#aaaaaa] hover:text-white flex items-center gap-1 cursor-pointer">
              <i data-lucide="arrow-left" class="w-3.5 h-3.5"></i>
              <span>All playlists</span>
            </button>
            <h2 class="text-lg font-bold text-white">${escapeHTML(selected.name)}</h2>
          </div>
          <div class="flex items-center gap-2">
            ${selected.externalListId && YT_LIST_ID_RE.test(selected.externalListId)
              ? `<button type="button" data-list-id="${escapeHTML(selected.externalListId)}" data-list-name="${escapeHTML(selected.name)}" onclick="window.MashYouTubeCtrl.playExternalPlaylist(this.dataset.listId || '', this.dataset.listName || '')"
                   class="px-4 py-1.5 rounded-full bg-white text-[#0f0f0f] text-xs font-semibold cursor-pointer">Play playlist</button>`
              : selected.videos.length > 0
                ? `<button type="button" data-pl-id="${escapeHTML(selected.id)}" onclick="window.MashYouTubeCtrl.queuePlaylist(this.dataset.plId || '')"
                     class="px-4 py-1.5 rounded-full bg-white text-[#0f0f0f] text-xs font-semibold cursor-pointer">Play all</button>`
                : ''
            }
            <button type="button" data-pl-id="${escapeHTML(selected.id)}" onclick="window.MashYouTubeCtrl.deletePlaylist(this.dataset.plId || '')"
              class="px-3 py-1.5 rounded-full bg-[#272727] hover:bg-red-950 text-white hover:text-red-300 text-xs cursor-pointer">Delete</button>
          </div>
        </div>
        ${selected.externalListId
          ? `<div class="p-6 rounded-xl bg-[#181818] text-xs text-[#e5e5e5] space-y-2">
               <p>This playlist embeds directly from YouTube.</p>
               <a href="https://www.youtube.com/playlist?list=${encodeURIComponent(selected.externalListId)}" target="_blank" rel="noopener noreferrer" class="text-[#3ea6ff] hover:underline inline-flex items-center gap-1">
                 <span>Open on YouTube</span>
                 <i data-lucide="external-link" class="w-3 h-3"></i>
               </a>
             </div>`
          : selected.videos.length === 0
            ? `<div class="p-10 text-center text-xs text-[#aaaaaa] bg-[#181818] rounded-xl">No videos in this playlist yet.</div>`
            : `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-6">
                 ${selected.videos.map((v, idx) => renderVideoCard(v, idx, 'playlist')).join('')}
               </div>`
        }
      </div>
    `;
  }

  return `
    <div class="p-4 lg:p-5 space-y-4">
      <div class="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <h2 class="text-lg font-bold text-white">Playlists</h2>
          <p class="text-xs text-[#aaaaaa] mt-0.5">Save collections or import any real YouTube playlist URL.</p>
        </div>
        <div class="flex items-center gap-2">
          <button type="button" onclick="window.MashYouTubeCtrl.createPlaylistPrompt()"
            class="px-4 py-1.5 rounded-full bg-white text-[#0f0f0f] text-xs font-semibold cursor-pointer">New playlist</button>
          <button type="button" onclick="window.MashYouTubeCtrl.importPlaylistUrlPrompt()"
            class="px-4 py-1.5 rounded-full bg-[#272727] hover:bg-[#3a3a3a] text-white text-xs font-medium cursor-pointer">Import URL</button>
        </div>
      </div>
      ${state.playlists.length === 0
        ? `<div class="p-10 text-center text-xs text-[#aaaaaa] bg-[#181818] rounded-xl">No playlists yet.</div>`
        : `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
             ${state.playlists.map((pl) => `
               <button type="button" data-pl-id="${escapeHTML(pl.id)}" onclick="window.MashYouTubeCtrl.openPlaylist(this.dataset.plId || '')"
                 class="text-left p-4 rounded-xl bg-[#181818] hover:bg-[#272727] transition-colors cursor-pointer space-y-1">
                 <div class="flex items-center gap-2 text-white font-semibold text-sm truncate">
                   <i data-lucide="list-video" class="w-4 h-4 text-red-500 shrink-0"></i>
                   <span class="truncate">${escapeHTML(pl.name)}</span>
                 </div>
                 <div class="text-xs text-[#aaaaaa]">${pl.externalListId ? 'YouTube playlist' : `${pl.videos.length} video${pl.videos.length === 1 ? '' : 's'}`}</div>
               </button>
             `).join('')}
           </div>`
      }
    </div>
  `;
}

function renderMainContent(): string {
  switch (state.view) {
    case 'watch': return renderWatchView();
    case 'shorts': return renderShortsView();
    case 'subscriptions': return renderSubscriptionsView();
    case 'channel': return renderChannelView();
    case 'queue': return renderQueueView();
    case 'later': return renderListCollection('Watch later', `${state.watchLater.length} saved`, state.watchLater, 'later', 'window.MashYouTubeCtrl.clearWatchLater()');
    case 'history': return renderListCollection('Watch history', `${state.history.length} watched`, state.history, 'history', 'window.MashYouTubeCtrl.clearHistory()');
    case 'playlists': return renderPlaylistsView();
    case 'home':
    default: return renderHomeView();
  }
}

function renderSuggestionsDropdown(): string {
  if (!state.showSuggestions || state.suggestions.length === 0) return '';
  return `
    <div id="yt-suggest-box" class="absolute left-0 right-0 top-full mt-1.5 bg-[#212121] border border-white/10 rounded-xl shadow-2xl overflow-hidden z-50">
      ${state.suggestions.map((s) => `
        <button type="button" data-yt-suggest="${escapeHTML(s)}" onmousedown="event.preventDefault(); window.MashYouTubeCtrl.pickSuggestion(this.dataset.ytSuggest || '')"
          class="w-full px-4 py-2 text-left text-[13px] text-white hover:bg-[#3a3a3a] flex items-center gap-3 cursor-pointer">
          <i data-lucide="search" class="w-3.5 h-3.5 text-[#aaaaaa] shrink-0"></i>
          <span class="truncate">${escapeHTML(s)}</span>
        </button>
      `).join('')}
    </div>
  `;
}

function renderAppShell(): string {
  return `
    <div id="mash-youtube-root" class="flex flex-col h-full bg-[#0f0f0f] text-[#f1f1f1] font-sans overflow-hidden">
      <header class="h-14 shrink-0 px-3 lg:px-4 bg-[#0f0f0f] border-b border-white/5 flex items-center gap-3 relative z-30">
        <button type="button" onclick="window.MashYouTubeCtrl.toggleSidebar()" title="Guide"
          class="p-2 rounded-full text-white hover:bg-[#272727] transition-colors cursor-pointer shrink-0">
          <i data-lucide="menu" class="w-5 h-5"></i>
        </button>

        <button type="button" onclick="window.MashYouTubeCtrl.setView('home')"
          class="flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap">
          <span class="w-7 h-5 rounded-md bg-[#ff0000] flex items-center justify-center shrink-0">
            <svg viewBox="0 0 24 24" class="w-3.5 h-3.5 fill-white" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
          </span>
          <span class="text-[17px] font-bold tracking-tight text-white">YouTube</span>
        </button>

        <div class="flex-1 max-w-xl mx-auto relative">
          <form id="yt-search-form" onsubmit="window.MashYouTubeCtrl.handleSearchSubmit(event)"
            class="flex items-center bg-[#121212] border border-[#303030] focus-within:border-[#1c62b9] rounded-full overflow-hidden">
            <input id="yt-search-input" type="text" autocomplete="off" value="${escapeHTML(state.query)}"
              oninput="window.MashYouTubeCtrl.handleSearchInput(this.value)"
              onfocus="window.MashYouTubeCtrl.handleSearchFocus()"
              onblur="setTimeout(() => window.MashYouTubeCtrl.hideSuggestions(), 120)"
              placeholder="Search YouTube or paste a video, channel, or playlist URL"
              class="flex-1 bg-transparent px-4 py-1.5 text-[14px] text-white placeholder-[#888888] outline-none min-w-0" />
            <button type="submit" aria-label="Search"
              class="px-5 py-1.5 bg-[#222222] hover:bg-[#303030] text-white border-l border-[#303030] cursor-pointer transition-colors shrink-0">
              <i data-lucide="search" class="w-4 h-4"></i>
            </button>
          </form>
          <div id="yt-suggest-container">${renderSuggestionsDropdown()}</div>
        </div>

        <a href="https://www.youtube.com/" target="_blank" rel="noopener noreferrer" title="Open full YouTube website"
          class="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#272727] hover:bg-[#3a3a3a] text-[12px] font-medium text-white transition-colors whitespace-nowrap shrink-0">
          <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
          <span>Full Site</span>
        </a>
      </header>

      <div id="yt-notice-banner" class="${state.notice ? '' : 'hidden'} px-4 py-1.5 bg-[#212121] border-b border-white/10 text-xs text-white text-center">
        ${escapeHTML(state.notice)}
      </div>

      <div class="flex-1 flex min-h-0 overflow-hidden">
        ${renderSidebar()}
        <main id="yt-main-content" class="flex-1 overflow-y-auto min-w-0 bg-[#0f0f0f]">
          ${renderMainContent()}
        </main>
      </div>
    </div>
  `;
}

function updateDom() {
  const root = document.getElementById('mash-youtube-root');
  if (!root || !root.parentElement) return;
  const active = document.activeElement;
  const restoreFocus = active && active.id === 'yt-search-input';
  const selStart = restoreFocus ? (active as HTMLInputElement).selectionStart : null;
  const parent = root.parentElement;
  parent.innerHTML = renderAppShell();
  refreshIcons(parent);
  if (restoreFocus) {
    const inp = document.getElementById('yt-search-input') as HTMLInputElement | null;
    if (inp) {
      inp.focus();
      if (typeof selStart === 'number') inp.setSelectionRange(selStart, selStart);
    }
  }
}

function updateSuggestOnly() {
  const wrap = document.getElementById('yt-suggest-container');
  if (!wrap) return;
  wrap.innerHTML = renderSuggestionsDropdown();
  refreshIcons(wrap);
}

async function runSearch(query: string) {
  const q = query.trim();
  if (!q) return;

  if (lastSearchAbort) lastSearchAbort.abort();
  const controller = new AbortController();
  lastSearchAbort = controller;

  state.loading = true;
  state.error = '';
  state.showSuggestions = false;
  state.view = 'home';
  updateDom();

  try {
    const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`, { signal: controller.signal });
    const data = await res.json().catch(() => ({}));
    if (controller.signal.aborted) return;
    if (!res.ok || !Array.isArray(data?.videos)) {
      state.results = [];
      state.error = String(data?.error || 'Unable to load YouTube search results right now.');
    } else {
      state.results = data.videos;
      state.error = data.videos.length === 0 ? `No results found for "${q}".` : '';
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') return;
    state.results = [];
    state.error = 'Unable to connect to YouTube search right now.';
  } finally {
    if (!controller.signal.aborted) {
      state.loading = false;
      updateDom();
    }
  }
}

async function fetchWatchDetails(videoId: string) {
  if (!YT_VIDEO_ID_RE.test(videoId)) return;
  if (lastWatchAbort) lastWatchAbort.abort();
  const controller = new AbortController();
  lastWatchAbort = controller;

  state.watchLoading = true;
  state.watchDetails = null;
  state.related = [];
  state.comments = [];
  state.descExpanded = false;
  updateDom();

  try {
    const res = await fetch(`/api/youtube/watch?v=${encodeURIComponent(videoId)}`, { signal: controller.signal });
    const data = await res.json().catch(() => ({}));
    if (controller.signal.aborted || state.current?.id !== videoId) return;
    if (res.ok && data?.video) {
      state.watchDetails = data.video;
      state.related = Array.isArray(data.related) ? data.related : [];
      state.comments = Array.isArray(data.comments) ? data.comments : [];
      state.current = {
        ...state.current,
        title: String(data.video.title || state.current.title),
        channel: String(data.video.channel || state.current.channel),
        channelId: data.video.channelId || state.current.channelId,
        channelAvatar: data.video.channelAvatar || state.current.channelAvatar,
        views: data.video.views || state.current.views,
        publishedText: data.video.publishedText || state.current.publishedText
      };
      const hIdx = state.history.findIndex((h) => videoKey(h) === videoKey(state.current!));
      if (hIdx >= 0) {
        state.history[hIdx] = { ...state.history[hIdx], ...state.current };
        saveLibrary(state);
      }
    }
  } catch {
    // Watch details are best-effort; player still plays
  } finally {
    if (!controller.signal.aborted && state.current?.id === videoId) {
      state.watchLoading = false;
      updateDom();
    }
  }
}

async function loadShorts(force = false) {
  if (!force && state.shorts.length > 0) {
    state.view = 'shorts';
    updateDom();
    return;
  }
  state.view = 'shorts';
  state.shortsLoading = true;
  state.shortsError = '';
  updateDom();

  try {
    const res = await fetch('/api/youtube/shorts?q=trending+shorts');
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(data?.shorts) || data.shorts.length === 0) {
      state.shortsError = String(data?.error || 'Could not load YouTube Shorts right now.');
      state.shorts = [];
    } else {
      state.shorts = data.shorts;
      state.activeShortIdx = 0;
    }
  } catch {
    state.shortsError = 'Unable to connect to YouTube Shorts right now.';
  } finally {
    state.shortsLoading = false;
    updateDom();
  }
}

async function openChannel(channelId: string, fallbackName = '', fallbackAvatar = '') {
  if (!channelId) return;
  state.view = 'channel';
  state.channelLoading = true;
  state.channelError = '';
  state.activeChannel = { id: channelId, name: fallbackName || 'Channel', avatar: fallbackAvatar };
  state.channelVideos = [];
  updateDom();

  try {
    const res = await fetch(`/api/youtube/channel?id=${encodeURIComponent(channelId)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.channel) {
      state.channelError = String(data?.error || 'Unable to load channel.');
    } else {
      state.activeChannel = data.channel;
      state.channelVideos = Array.isArray(data.videos) ? data.videos : [];
      // Update subscription avatar/name if subscribed
      const sIdx = state.subscriptions.findIndex((s) => s.id === data.channel.id);
      if (sIdx >= 0) {
        state.subscriptions[sIdx] = { ...state.subscriptions[sIdx], name: data.channel.name, avatar: data.channel.avatar, handle: data.channel.handle };
        saveLibrary(state);
      }
    }
  } catch {
    state.channelError = 'Unable to reach YouTube channel page right now.';
  } finally {
    state.channelLoading = false;
    updateDom();
  }
}

async function loadSubscriptionsFeed() {
  if (state.subscriptions.length === 0) {
    state.subFeed = [];
    updateDom();
    return;
  }
  state.subFeedLoading = true;
  updateDom();

  try {
    const subset = state.subscriptions.slice(0, 6);
    const results = await Promise.all(
      subset.map(async (ch) => {
        try {
          const r = await fetch(`/api/youtube/channel?id=${encodeURIComponent(ch.id)}`);
          if (!r.ok) return [];
          const d = await r.json();
          return Array.isArray(d?.videos) ? d.videos.slice(0, 4) : [];
        } catch {
          return [];
        }
      })
    );
    const merged: YouTubeVideo[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      for (const list of results) {
        const v = list[i];
        if (v && !seen.has(v.id)) {
          seen.add(v.id);
          merged.push(v);
        }
      }
    }
    state.subFeed = merged;
  } finally {
    state.subFeedLoading = false;
    updateDom();
  }
}

async function resolveAndPlayUrl(parsed: { videoId?: string; listId?: string }) {
  const provisional: YouTubeVideo = {
    id: parsed.videoId || '',
    listId: parsed.listId,
    title: parsed.videoId ? 'Loading video…' : 'YouTube Playlist',
    channel: 'YouTube',
    thumbnail: parsed.videoId ? `https://i.ytimg.com/vi/${parsed.videoId}/hqdefault.jpg` : ''
  };
  playVideo(provisional);

  if (parsed.videoId) {
    void fetchWatchDetails(parsed.videoId);
    return;
  }
  try {
    const res = await fetch(`/api/youtube/oembed?list=${encodeURIComponent(parsed.listId || '')}`);
    if (!res.ok) return;
    const meta = await res.json();
    if (state.current && videoKey(state.current) === videoKey(provisional)) {
      state.current = {
        ...state.current,
        title: String(meta?.title || state.current.title),
        channel: String(meta?.channel || state.current.channel),
        thumbnail: String(meta?.thumbnail || state.current.thumbnail)
      };
      updateDom();
    }
  } catch {
    // ignore
  }
}

function playVideo(video: YouTubeVideo) {
  if (!video.id && !video.listId) return;
  const entry: YouTubeVideo = { ...video, watchedAt: Date.now() };
  state.current = entry;
  state.view = 'watch';

  const k = videoKey(entry);
  state.history = [entry, ...state.history.filter((h) => videoKey(h) !== k)].slice(0, 200);
  saveLibrary(state);
  if (entry.id) {
    void fetchWatchDetails(entry.id);
  } else {
    state.watchDetails = null;
    state.related = [];
    state.comments = [];
    updateDom();
  }
}

function toggleWatchLaterVideo(video: YouTubeVideo) {
  const k = videoKey(video);
  if (!k) return;
  if (state.watchLater.some((v) => videoKey(v) === k)) {
    state.watchLater = state.watchLater.filter((v) => videoKey(v) !== k);
    setNotice('Removed from Watch later.');
  } else {
    state.watchLater = [{ ...video }, ...state.watchLater].slice(0, 200);
    setNotice('Saved to Watch later.');
  }
  saveLibrary(state);
  updateDom();
}

function toggleQueueVideo(video: YouTubeVideo, toggleOff = false) {
  const k = videoKey(video);
  if (!k) return;
  const exists = state.queue.some((v) => videoKey(v) === k);
  if (exists && toggleOff) {
    state.queue = state.queue.filter((v) => videoKey(v) !== k);
    setNotice('Removed from queue.');
  } else if (!exists) {
    state.queue = [...state.queue, { ...video }].slice(0, 100);
    setNotice('Added to queue.');
  } else {
    setNotice('Already in queue.');
  }
  saveLibrary(state);
  updateDom();
}

async function addVideoToPlaylistPrompt(video: YouTubeVideo) {
  const localPlaylists = state.playlists.filter((p) => !p.externalListId);
  if (localPlaylists.length === 0) {
    const name = await osPrompt({
      title: 'Create playlist',
      message: 'Enter a name for your new playlist:',
      placeholder: 'Favorites',
      confirmText: 'Create & save'
    });
    if (!name || !name.trim()) return;
    const pl: YouTubePlaylist = {
      id: `pl_${Date.now()}`,
      name: name.trim().slice(0, 80),
      videos: [{ ...video }],
      createdAt: Date.now()
    };
    state.playlists = [pl, ...state.playlists].slice(0, 50);
    saveLibrary(state);
    setNotice(`Saved to "${pl.name}".`);
    updateDom();
    return;
  }

  const optionsText = localPlaylists.map((p, i) => `${i + 1}. ${p.name}`).join('\n');
  const choice = await osPrompt({
    title: 'Save to playlist',
    message: `Enter playlist number (or type a new name):\n${optionsText}`,
    placeholder: '1',
    confirmText: 'Save'
  });
  if (!choice || !choice.trim()) return;

  const num = Number(choice.trim());
  if (Number.isInteger(num) && num >= 1 && num <= localPlaylists.length) {
    const target = localPlaylists[num - 1];
    const k = videoKey(video);
    if (!target.videos.some((v) => videoKey(v) === k)) {
      target.videos.unshift({ ...video });
      saveLibrary(state);
      setNotice(`Saved to "${target.name}".`);
    } else {
      setNotice(`Already in "${target.name}".`);
    }
  } else {
    const pl: YouTubePlaylist = {
      id: `pl_${Date.now()}`,
      name: choice.trim().slice(0, 80),
      videos: [{ ...video }],
      createdAt: Date.now()
    };
    state.playlists = [pl, ...state.playlists].slice(0, 50);
    saveLibrary(state);
    setNotice(`Saved to new playlist "${pl.name}".`);
  }
  updateDom();
}

export const youtubeApp: AppDefinition = {
  id: 'youtube',
  name: 'YouTube',
  icon: 'play-circle',
  width: '1080px',
  height: '680px',
  render() {
    return renderAppShell();
  },
  onMount() {
    (window as any).MashYouTubeCtrl = {
      toggleSidebar() {
        state.sidebarOpen = !state.sidebarOpen;
        updateDom();
      },
      setView(view: YouTubeView) {
        if (view === 'shorts') {
          void loadShorts(false);
          return;
        }
        state.view = view;
        if (view === 'playlists') state.selectedPlaylistId = null;
        if (view === 'subscriptions') {
          void loadSubscriptionsFeed();
          return;
        }
        updateDom();
      },
      handleSearchInput(val: string) {
        state.query = val;
        if (suggestTimer) clearTimeout(suggestTimer);
        const trimmed = val.trim();
        if (!trimmed || parseYouTubeInput(trimmed)) {
          state.suggestions = [];
          state.showSuggestions = false;
          updateSuggestOnly();
          return;
        }
        suggestTimer = setTimeout(async () => {
          if (lastSuggestAbort) lastSuggestAbort.abort();
          const ctrl = new AbortController();
          lastSuggestAbort = ctrl;
          try {
            const res = await fetch(`/api/youtube/suggest?q=${encodeURIComponent(trimmed)}`, { signal: ctrl.signal });
            if (!res.ok) return;
            const data = await res.json();
            if (ctrl.signal.aborted) return;
            state.suggestions = Array.isArray(data?.suggestions) ? data.suggestions : [];
            state.showSuggestions = state.suggestions.length > 0;
            updateSuggestOnly();
          } catch {
            // ignore
          }
        }, 180);
      },
      handleSearchFocus() {
        if (state.suggestions.length > 0) {
          state.showSuggestions = true;
          updateSuggestOnly();
        }
      },
      hideSuggestions() {
        state.showSuggestions = false;
        updateSuggestOnly();
      },
      pickSuggestion(q: string) {
        state.query = q;
        state.showSuggestions = false;
        void runSearch(q);
      },
      handleSearchSubmit(e: Event) {
        e.preventDefault();
        const input = document.getElementById('yt-search-input') as HTMLInputElement | null;
        const raw = (input?.value || '').trim();
        if (!raw) return;
        state.showSuggestions = false;
        const parsed = parseYouTubeInput(raw);
        if (parsed?.channelId) {
          void openChannel(parsed.channelId);
          return;
        }
        if (parsed) {
          void resolveAndPlayUrl(parsed);
          return;
        }
        state.query = raw;
        void runSearch(raw);
      },
      selectCategory(id: string) {
        const cat = CATEGORIES.find((c) => c.id === id);
        if (!cat) return;
        state.activeCategory = id;
        state.query = '';
        void runSearch(cat.query);
      },
      retryLastSearch() {
        const cat = CATEGORIES.find((c) => c.id === state.activeCategory);
        void runSearch(state.query || cat?.query || 'popular videos today');
      },
      loadShorts(force = false) {
        void loadShorts(force);
      },
      stepShort(delta: number) {
        state.activeShortIdx = Math.max(0, Math.min(state.shorts.length - 1, state.activeShortIdx + delta));
        updateDom();
      },
      openChannel(channelId: string, fallbackName = '', fallbackAvatar = '') {
        void openChannel(channelId, fallbackName, fallbackAvatar);
      },
      toggleSubscribe(channelId: string, name: string, avatar = '') {
        if (!channelId) return;
        if (isSubscribed(channelId)) {
          state.subscriptions = state.subscriptions.filter((c) => c.id !== channelId);
          setNotice(`Unsubscribed from ${name}.`);
        } else {
          state.subscriptions = [{ id: channelId, name, avatar }, ...state.subscriptions].slice(0, 80);
          setNotice(`Subscribed to ${name}.`);
        }
        saveLibrary(state);
        updateDom();
      },
      loadSubscriptionsFeed() {
        void loadSubscriptionsFeed();
      },
      playFrom(source: CardSource, idx: number) {
        const list = getSourceList(source);
        const v = list[idx];
        if (v) playVideo(v);
      },
      playQueueIndex(idx: number) {
        const v = state.queue[idx];
        if (!v) return;
        state.queue = state.queue.filter((_, i) => i !== idx);
        saveLibrary(state);
        playVideo(v);
      },
      playNextInQueue() {
        if (state.queue.length > 0) this.playQueueIndex(0);
      },
      toggleWatchLaterByKey(_key: string, source: CardSource, idx: number) {
        const v = getSourceList(source)[idx];
        if (v) toggleWatchLaterVideo(v);
      },
      toggleWatchLaterCurrent() {
        if (state.current) toggleWatchLaterVideo(state.current);
      },
      toggleQueueCurrent() {
        if (state.current) toggleQueueVideo(state.current, true);
      },
      addToQueueFrom(source: CardSource, idx: number) {
        const v = getSourceList(source)[idx];
        if (v) toggleQueueVideo(v, false);
      },
      removeQueue(idx: number) {
        state.queue = state.queue.filter((_, i) => i !== idx);
        saveLibrary(state);
        updateDom();
      },
      clearQueue() {
        state.queue = [];
        saveLibrary(state);
        updateDom();
      },
      removeWatchLater(idx: number) {
        state.watchLater = state.watchLater.filter((_, i) => i !== idx);
        saveLibrary(state);
        updateDom();
      },
      async clearWatchLater() {
        const ok = await osConfirm({
          title: 'Clear Watch later',
          message: 'Remove all videos from Watch later?',
          confirmText: 'Clear',
          danger: true
        });
        if (!ok) return;
        state.watchLater = [];
        saveLibrary(state);
        updateDom();
      },
      removeHistory(idx: number) {
        state.history = state.history.filter((_, i) => i !== idx);
        saveLibrary(state);
        updateDom();
      },
      async clearHistory() {
        const ok = await osConfirm({
          title: 'Clear watch history',
          message: 'Remove all videos from your history?',
          confirmText: 'Clear',
          danger: true
        });
        if (!ok) return;
        state.history = [];
        saveLibrary(state);
        updateDom();
      },
      toggleTheater() {
        state.theater = !state.theater;
        updateDom();
      },
      toggleDescription() {
        state.descExpanded = !state.descExpanded;
        updateDom();
      },
      toggleEmbedHost() {
        state.useNoCookie = !state.useNoCookie;
        saveLibrary(state);
        updateDom();
      },
      copyCurrentLink() {
        if (!state.current) return;
        navigator.clipboard?.writeText(buildExternalUrl(state.current)).then(() => {
          setNotice('Link copied.');
        }).catch(() => {
          setNotice('Could not copy link.');
        });
      },
      promptAddToPlaylist(source: CardSource, idx: number) {
        const v = getSourceList(source)[idx];
        if (v) void addVideoToPlaylistPrompt(v);
      },
      promptAddCurrentToPlaylist() {
        if (state.current) void addVideoToPlaylistPrompt(state.current);
      },
      async createPlaylistPrompt() {
        const name = await osPrompt({
          title: 'New playlist',
          message: 'Enter a playlist name:',
          placeholder: 'My Playlist',
          confirmText: 'Create'
        });
        if (!name || !name.trim()) return;
        const pl: YouTubePlaylist = {
          id: `pl_${Date.now()}`,
          name: name.trim().slice(0, 80),
          videos: [],
          createdAt: Date.now()
        };
        state.playlists = [pl, ...state.playlists].slice(0, 50);
        saveLibrary(state);
        updateDom();
      },
      async importPlaylistUrlPrompt() {
        const url = await osPrompt({
          title: 'Import YouTube playlist',
          message: 'Paste a YouTube playlist URL:',
          placeholder: 'https://www.youtube.com/playlist?list=...',
          confirmText: 'Import'
        });
        if (!url) return;
        const parsed = parseYouTubeInput(url);
        if (!parsed?.listId) {
          setNotice('Please paste a valid YouTube playlist URL.');
          return;
        }
        const pl: YouTubePlaylist = {
          id: `pl_${Date.now()}`,
          name: 'YouTube Playlist',
          externalListId: parsed.listId,
          videos: [],
          createdAt: Date.now()
        };
        state.playlists = [pl, ...state.playlists].slice(0, 50);
        saveLibrary(state);
        updateDom();
        try {
          const res = await fetch(`/api/youtube/oembed?list=${encodeURIComponent(parsed.listId)}`);
          if (res.ok) {
            const meta = await res.json();
            if (meta?.title) {
              pl.name = String(meta.title).slice(0, 80);
              saveLibrary(state);
              updateDom();
            }
          }
        } catch {
          // ignore
        }
      },
      openPlaylist(id: string | null) {
        state.selectedPlaylistId = id;
        state.view = 'playlists';
        updateDom();
      },
      playExternalPlaylist(listId: string, name: string) {
        playVideo({ id: '', listId, title: name || 'YouTube Playlist', channel: 'YouTube' });
      },
      queuePlaylist(id: string) {
        const pl = state.playlists.find((p) => p.id === id);
        if (!pl || pl.videos.length === 0) return;
        const [first, ...rest] = pl.videos;
        state.queue = [...rest, ...state.queue].slice(0, 100);
        saveLibrary(state);
        playVideo(first);
      },
      removeFromSelectedPlaylist(idx: number) {
        const pl = state.playlists.find((p) => p.id === state.selectedPlaylistId);
        if (!pl) return;
        pl.videos = pl.videos.filter((_, i) => i !== idx);
        saveLibrary(state);
        updateDom();
      },
      async deletePlaylist(id: string) {
        const ok = await osConfirm({
          title: 'Delete playlist',
          message: 'Delete this playlist?',
          confirmText: 'Delete',
          danger: true
        });
        if (!ok) return;
        state.playlists = state.playlists.filter((p) => p.id !== id);
        state.selectedPlaylistId = null;
        saveLibrary(state);
        updateDom();
      }
    };

    refreshIcons(document.getElementById('mash-youtube-root'));
    if (!initialFetchDone && state.results.length === 0) {
      initialFetchDone = true;
      const defaultCat = CATEGORIES.find((c) => c.id === state.activeCategory) || CATEGORIES[0];
      void runSearch(defaultCat.query);
    }
  },
  onClose() {
    if (lastSearchAbort) lastSearchAbort.abort();
    if (lastWatchAbort) lastWatchAbort.abort();
    if (lastSuggestAbort) lastSuggestAbort.abort();
    if (suggestTimer) clearTimeout(suggestTimer);
  }
};
