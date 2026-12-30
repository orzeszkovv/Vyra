// Vyra — main frontend controller
// Wires: HTTP API  <->  state  <->  AudioEngine  <->  views / command palette / player bar.
//
// Contracts (match the teammates' modules):
//   renderView(viewName, container, viewState, viewActions)      // views.js
//   initCommandPalette(getViewState, paletteActions) -> { open, close, isOpen }  // commandPalette.js (owns Ctrl+K)
//   viewState = { ...state, isPlaying, currentTrackId, queue: Track[], queueIndex, shuffle, repeat, volume, muted }
//   viewActions: play(trackId, ids), playAll(ids), playQueueIndex(i), toggleFavorite(id), addToQueue(id),
//     removeFromQueue(i), addToPlaylist(trackId, playlistId), removeFromPlaylist(playlistId, trackId),
//     createPlaylist(name)->{playlists}, renamePlaylist, deletePlaylist, addFolder, removeFolder, setAccent,
//     getState, rerender
//   Debug ctx (window.vyra) = {
//     container, view, params, state, engine, actions, helpers, api, EQ_PRESETS, EQ_LABELS
//   }
//   state   = { tracks, folders, playlists, favorites (string[]), settings, view, params, loading }
//   actions = playTrack, playTrackById, playList, togglePlay, next, prev, addToQueue, playNext,
//             removeFromQueue, clearQueue, toggleFavorite, addFolder, removeFolder,
//             createPlaylist, deletePlaylist, renamePlaylist, addToPlaylist, removeFromPlaylist,
//             saveSettings, setAccent, applyPreset, setEqBand, setView, refresh, showToast,
//             openCommandPalette, toggleEq
//   helpers = formatTime, coverUrl, coverGradient, getTrack, isFavorite, getPlaylist,
//             getAlbums, escapeHtml
//   window.vyra exposes the same ctx for debugging.
//   The custom DOM event "vyra:navigate" { detail: { view, params } } also switches views.

import { AudioEngine, EQ_CATEGORIES, EQ_PRESETS, EQ_LABELS, EQ_MIN_DB, EQ_MAX_DB } from "./audioEngine.js";
import { renderView } from "./views.js";
import { initCommandPalette } from "./commandPalette.js";

// ---------------------------------------------------------------- utils
const $ = (sel, root = document) => {
  try { return root.querySelector(sel); } catch { return null; }
};
const $$ = (sel, root = document) => {
  try { return Array.from(root.querySelectorAll(sel)); } catch { return []; }
};
/** First element matching any of the selectors. */
const $any = (...sels) => {
  for (const s of sels) { const el = $(s); if (el) return el; }
  return null;
};
const on = (el, ev, fn, opts) => { if (el) el.addEventListener(ev, fn, opts); };
const setText = (el, text) => { if (el) el.textContent = text ?? ""; };

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function coverGradient(seed) {
  const h = hashString(String(seed || "vyra"));
  const a = h % 360;
  const b = (a + 40 + (h >> 8) % 80) % 360;
  return `linear-gradient(135deg, hsl(${a} 62% 52%), hsl(${b} 58% 32%))`;
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

// ---------------------------------------------------------------- API
const API_BASE = String((typeof window !== "undefined" && window.VYRA_API_BASE) || "").replace(/\/+$/, "");

async function request(path, body) {
  const opts = body === undefined
    ? { method: "GET" }
    : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const res = await fetch(`${API_BASE}${path}`, opts);
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || `Błąd serwera (${res.status})`;
    throw new Error(msg);
  }
  return data ?? {};
}

const api = {
  library: () => request("/api/library"),
  pickFolder: () => request("/api/folders/pick", {}),
  removeFolder: (folder) => request("/api/folders/remove", { folder }),
  toggleFavorite: (trackId, track) => request("/api/favorites/toggle", { trackId, track }),
  reorderFavorites: (trackIds) => request("/api/favorites/reorder", { trackIds }),
  createPlaylist: (name, opts = {}) => request("/api/playlists/create", { name, ...opts }),
  deletePlaylist: (playlistId) => request("/api/playlists/delete", { playlistId }),
  renamePlaylist: (playlistId, name) => request("/api/playlists/rename", { playlistId, name }),
  addToPlaylist: (playlistId, trackId) => request("/api/playlists/add-track", { playlistId, trackId }),
  removeFromPlaylist: (playlistId, trackId) => request("/api/playlists/remove-track", { playlistId, trackId }),
  reorderPlaylist: (playlistId, trackIds) => request("/api/playlists/reorder", { playlistId, trackIds }),
  playlistsImport: (payload) => request("/api/playlists/import", payload),
  authMe: () => request("/api/auth/me"),
  authRegister: (payload) => request("/api/auth/register", payload),
  authLogin: (payload) => request("/api/auth/login", payload),
  authGoogle: (payload) => request("/api/auth/google", payload),
  authLogout: () => request("/api/auth/logout", {}),
  authProfile: (patch) => request("/api/auth/profile", patch),
  authDelete: () => request("/api/auth/delete", {}),
  saveSettings: (settings) => request("/api/settings", { settings }),
  recordPlay: (track) => request("/api/history/record", { track }),
  statsTick: (payload) => request("/api/stats/tick", payload),
  storage: () => request("/api/storage"),
  clearCache: () => request("/api/cache/clear", {}),
  rescan: () => request("/api/rescan", {}),
  popular: () => request("/api/popular"),
  artist: (name) => request(`/api/artist?name=${encodeURIComponent(name)}`),
  coverColors: (id) => request(`/api/cover-colors/${encodeURIComponent(id)}`),
  searchOnline: (q) => request(`/api/online/search?q=${encodeURIComponent(q)}`),
  saveOnlineTrack: (track) => request("/api/online/save", { track }),
  prefetchOnline: (trackIds) => request("/api/online/prefetch", { trackIds }),
  lyrics: (id) => request(`/api/lyrics/${encodeURIComponent(id)}`),
  streamUrl: (id) => `${API_BASE}/api/stream/${encodeURIComponent(id)}`,
  coverUrl: (id) => `${API_BASE}/api/cover/${encodeURIComponent(id)}?v=2`,
  exportBackup: () => request("/api/backup/export"),
  importBackup: (payload) => request("/api/backup/import", payload),
};

// ---------------------------------------------------------------- toast
function getToastHost() {
  let host = $any("#toast-container", "#toasts", ".toast-container");
  if (!host) {
    host = document.createElement("div");
    host.id = "toast-container";
    host.className = "toast-container";
    Object.assign(host.style, {
      position: "fixed", right: "20px", bottom: "104px", zIndex: "9999",
      display: "flex", flexDirection: "column", gap: "8px", pointerEvents: "none",
    });
    document.body.appendChild(host);
  }
  return host;
}

export function showToast(message, type = "info", timeout = 2800) {
  if (!message || typeof document === "undefined") return;
  const host = getToastHost();
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.setAttribute("role", type === "error" ? "alert" : "status");
  el.textContent = String(message);
  host.appendChild(el);
  // Inline fallback only when styles.css does not style .toast
  if (!getComputedStyle(el).padding || getComputedStyle(el).padding === "0px") {
    Object.assign(el.style, {
      background: "#181a1f", color: "#e6e6e6", border: "1px solid rgba(255,255,255,0.08)",
      borderLeft: `3px solid ${type === "error" ? "#e5484d" : type === "success" ? "#3fb950" : "var(--accent, #5e6ad2)"}`,
      padding: "10px 14px", borderRadius: "8px", fontSize: "13px",
      boxShadow: "0 8px 24px rgba(0,0,0,0.4)", pointerEvents: "auto",
      transition: "opacity .2s ease, transform .2s ease", opacity: "0", transform: "translateY(6px)",
    });
  }
  requestAnimationFrame(() => { el.style.opacity = "1"; el.style.transform = "translateY(0)"; el.classList.add("show"); });
  setTimeout(() => {
    el.style.opacity = "0";
    el.classList.remove("show");
    setTimeout(() => el.remove(), 250);
  }, timeout);
}

// ---------------------------------------------------------------- state
const APP_VERSION = "2.4";

const WHATS_NEW_ITEMS = [
  { icon: "icon-play", title: "Znacznie szybsze ładowanie muzyki", desc: "Szybszy ekstraktor audio i wczytywanie kolejnych utworów w tle sprawiają, że piosenki startują niemal natychmiast." },
  { icon: "icon-user", title: "Ulepszeni Artyści i wyszukiwanie", desc: "Wyszukany artysta pojawia się od razu na samej górze z kartą profilu, a jego zakładka pokazuje pełną listę utworów z filtrem." },
  { icon: "icon-library", title: "Odświeżona Biblioteka z Playlistami i Polubionymi", desc: "Nowy nagłówek Biblioteki ze statystykami oraz wygodne przełączanie między Utworami, Playlistami i Polubionymi." },
  { icon: "icon-sparkle", title: "Przypięte menu Ustawień, Profil „O mnie” i płynniejsze animacje", desc: "Lewy pasek Ustawień stoi w miejscu podczas przewijania, a wszystkie przejścia i karty działają jeszcze płynniej." },
];

const APP_FONTS = [
  { id: "jakarta", name: "Plus Jakarta Sans", sample: "Vyra Music", css: '"Plus Jakarta Sans", sans-serif', desc: "Nowoczesna i czysta" },
  { id: "outfit", name: "Outfit", sample: "Vyra Music", css: '"Outfit", sans-serif', desc: "Geometryczna, miękka" },
  { id: "space", name: "Space Grotesk", sample: "Vyra Music", css: '"Space Grotesk", sans-serif', desc: "Techniczny charakter" },
  { id: "system", name: "Systemowa", sample: "Vyra Music", css: '"Segoe UI", system-ui, sans-serif', desc: "Domyślna Windows" },
];

const DISCOVER_MOODS = [
  { id: "plrap", tag: "Polska", title: "Polski Rap", sub: "Najnowsze kawałki i klasyki", query: "polski rap hity", grad: "linear-gradient(135deg,#1e1b4b,#6d28d9 60%,#ec4899)" },
  { id: "chill", tag: "Wieczór", title: "Nocny Chill", sub: "Spokojne bity na późną porę", query: "late night chill vibes", grad: "linear-gradient(135deg,#0f172a,#1d4ed8 58%,#38bdf8)" },
  { id: "phonk", tag: "Energia", title: "Phonk & Drift", sub: "Mocny bas i szybkie tempo", query: "phonk drift music", grad: "linear-gradient(135deg,#450a0a,#b91c1c 58%,#f97316)" },
  { id: "lofi", tag: "Skupienie", title: "Lo-Fi do nauki", sub: "Delikatne pętle bez rozpraszania", query: "lofi hip hop study beats", grad: "linear-gradient(135deg,#064e3b,#059669 58%,#34d399)" },
  { id: "workout", tag: "Trening", title: "Trening & Pompa", sub: "Wysokie BPM na siłownię", query: "gym workout motivation music", grad: "linear-gradient(135deg,#431407,#ea580c 58%,#facc15)" },
  { id: "electronic", tag: "Klub", title: "Elektronika & House", sub: "Syntezatory i głęboki puls", query: "melodic house electronic music", grad: "linear-gradient(135deg,#164e63,#0891b2 58%,#818cf8)" },
  { id: "pop", tag: "Hity", title: "Światowy Pop", sub: "Największe przeboje radiowe", query: "top pop hits 2025", grad: "linear-gradient(135deg,#831843,#db2777 58%,#fb7185)" },
  { id: "slowed", tag: "Klimat", title: "Slowed + Reverb", sub: "Zwolnione, przestrzenne brzmienie", query: "slowed reverb songs", grad: "linear-gradient(135deg,#1e1b4b,#312e81 55%,#14b8a6)" },
];

const DEFAULT_SETTINGS = {
  theme: "vyra", accentColor: "#d4f3c8", ambientBackdrop: true, volume: 0.65, eqEnabled: true, eqPreset: "Flat",
  eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], shuffle: false, repeat: "off",
  lyricsTheme: "glass", lyricsSize: "md", lyricsBlur: true,
  normalizeAudio: true, crossfadeSec: 0, autoplay: true, audioQuality: "high",
  compactMode: false, glassIntensity: "medium", reduceMotion: false, cover3d: true, autoLyrics: false, skipSeconds: 5,
  fontFamily: "jakarta", coverGlow: true, customEqPresets: {},
  publicProfile: true, showNowPlayingToFriends: true,
  lastSeenVersion: "",
};

const LYRICS_THEMES = [
  { id: "glass", name: "Szklany (Vyra)", desc: "Płynny, czysty styl", previewBg: "linear-gradient(145deg,#1d2420,#111215)", previewColor: "#ffffff" },
  { id: "cinema", name: "Kinowy (Blur)", desc: "Wyśrodkowany z głębią", previewBg: "linear-gradient(145deg,#1c1b22,#0d0d12)", previewColor: "#f8fafc" },
  { id: "neon", name: "Neon Glow", desc: "Mocna poświata akcentu", previewBg: "linear-gradient(145deg,#0d1412,#070709)", previewColor: "var(--accent)" },
  { id: "editorial", name: "Minimalistyczny Serif", desc: "Elegancka typografia", previewBg: "linear-gradient(145deg,#1c1917,#100f0e)", previewColor: "#f5efe6" },
  { id: "karaoke", name: "Karaoke (Akcent)", desc: "Wyraźny pasek aktywnego wersu", previewBg: "linear-gradient(145deg,#181c24,#0e1015)", previewColor: "var(--accent)" },
];

const THEMES = [
  { id: "vyra", name: "Vyra Mint", accent: "#d4f3c8", bg: "#08080a" },
  { id: "indigo", name: "Midnight Indigo", accent: "#8e9aff", bg: "#080910" },
  { id: "emerald", name: "Emerald Forest", accent: "#5eead4", bg: "#070c0a" },
  { id: "rose", name: "Rose Noir", accent: "#fda4af", bg: "#0c080a" },
  { id: "amber", name: "Amber Dusk", accent: "#fde68a", bg: "#0c0a07" },
  { id: "graphite", name: "Pure Graphite", accent: "#e4e4e7", bg: "#0d0d0f" },
];

const state = {
  user: null,
  hasLegacyData: false,
  importSource: "spotify",
  importBusy: false,
  importStatus: null,
  tracks: [],
  folders: [],
  playlists: [],
  favorites: [],
  recentIds: [],
  playCounts: {},
  listeningStats: { totalSeconds: 0, dailySeconds: {}, hourlySeconds: new Array(24).fill(0), artistSeconds: {}, trackSeconds: {}, lastPlayedDate: "", streakDays: 0, importHistory: [] },
  discoverMood: null,
  discoverTracks: [],
  discoverLoading: false,
  storageStats: null,
  popularTracks: null,
  popularSource: "",
  popularLoading: false,
  artistDataCache: new Map(),
  artistLoadingName: "",
  settingsTab: "playback",
  settingsMobilePage: null,
  settingsMobileSearchOpen: false,
  settingsSearch: "",
  prevView: "home",
  onlineResults: [],
  onlineQuery: "",
  onlineLoading: false,
  settings: { ...DEFAULT_SETTINGS },
  view: "home",
  params: {},
  loading: true,
};

const engine = new AudioEngine({ apiBase: API_BASE, volume: DEFAULT_SETTINGS.volume });
let palette = null;
let trackMap = new Map();

function applyLibrary(data) {
  if (!data || typeof data !== "object") return;
  if ("user" in data) state.user = data.user || null;
  if ("hasLegacyData" in data) state.hasLegacyData = !!data.hasLegacyData;
  if (Array.isArray(data.tracks)) {
    state.tracks = data.tracks;
    trackMap = new Map(data.tracks.map((t) => [t.id, t]));
  }
  if (Array.isArray(data.folders)) state.folders = data.folders;
  if (Array.isArray(data.playlists)) state.playlists = data.playlists;
  if (Array.isArray(data.favorites)) state.favorites = data.favorites;
  if (Array.isArray(data.recentIds)) state.recentIds = data.recentIds;
  if (data.playCounts && typeof data.playCounts === "object") state.playCounts = data.playCounts;
  if (data.listeningStats && typeof data.listeningStats === "object") {
    state.listeningStats = { ...state.listeningStats, ...data.listeningStats };
  }
  if (data.settings && typeof data.settings === "object") {
    state.settings = { ...DEFAULT_SETTINGS, ...data.settings };
  }
  updateTopAccountPill();
}

// ---------------------------------------------------------------- helpers
const helpers = {
  formatTime,
  escapeHtml,
  coverGradient,
  coverUrl: (track) => (track && track.hasCover ? api.coverUrl(track.id) : null),
  getTrack: (id) => trackMap.get(id) || null,
  isFavorite: (id) => state.favorites.includes(id),
  getPlaylist: (id) => state.playlists.find((p) => p.id === id) || null,
  getPlaylistTracks: (id) => {
    const p = state.playlists.find((x) => x.id === id);
    return p ? p.trackIds.map((tid) => trackMap.get(tid)).filter(Boolean) : [];
  },
  getFavoriteTracks: () => state.favorites.map((id) => trackMap.get(id)).filter(Boolean),
  getAlbums: () => {
    const map = new Map();
    for (const t of state.tracks) {
      const key = `${t.album || "Nieznany album"}\u0000${t.artist || ""}`;
      if (!map.has(key)) map.set(key, { key, name: t.album || "Nieznany album", artist: t.artist || "Nieznany wykonawca", tracks: [] });
      map.get(key).tracks.push(t);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "pl"));
  },
};

// ---------------------------------------------------------------- settings persistence
const persistSettings = debounce(async () => {
  try {
    const res = await api.saveSettings(state.settings);
    if (res && res.settings) state.settings = { ...state.settings, ...res.settings };
  } catch (err) {
    console.warn("[Vyra] settings save failed", err);
  }
}, 600);

function updateSettings(patch, { persist = true } = {}) {
  const before = JSON.stringify(state.settings);
  state.settings = { ...state.settings, ...patch };
  // Only hit the API when something really changed (boot-time apply fires identical values)
  if (persist && !state.loading && JSON.stringify(state.settings) !== before) persistSettings();
}

function setAccent(color) {
  if (!color || typeof color !== "string") return;
  document.documentElement.style.setProperty("--accent", color);
  updateSettings({ accentColor: color });
}

function getAccent() {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
  return v || state.settings.accentColor || "#5e6ad2";
}

// ---------------------------------------------------------------- actions
async function guarded(fn, errorMsg) {
  try { return await fn(); }
  catch (err) {
    console.error("[Vyra]", err);
    showToast(err && err.message ? `${errorMsg}: ${err.message}` : errorMsg, "error");
    return null;
  }
}

const actions = {
  showToast,

  playTrack(track, list) {
    if (!track) return;
    engine.playTrack(track, Array.isArray(list) && list.length ? list : state.tracks);
  },
  playTrackById(id, listIds) {
    const t = trackMap.get(id);
    if (!t) return showToast("Nie znaleziono utworu.", "error");
    const list = Array.isArray(listIds) ? listIds.map((x) => (typeof x === "string" ? trackMap.get(x) : x)).filter(Boolean) : state.tracks;
    engine.playTrack(t, list);
  },
  playList(list, startIndex = 0) {
    const tracks = (list || []).map((x) => (typeof x === "string" ? trackMap.get(x) : x)).filter(Boolean);
    if (!tracks.length) return showToast("Brak utworów do odtworzenia.", "info");
    engine.playTrack(tracks[Math.min(Math.max(0, startIndex), tracks.length - 1)], tracks);
  },
  togglePlay: () => engine.togglePlay(),
  next: () => engine.next(),
  prev: () => engine.prev(),
  seek: (s) => engine.seek(s),

  addToQueue(trackOrId) {
    const t = typeof trackOrId === "string" ? trackMap.get(trackOrId) : trackOrId;
    if (!t) return;
    engine.addToQueue(t);
    showToast(`Dodano do kolejki: ${t.title || "utwór"}`, "success");
  },
  playNext(trackOrId) {
    const t = typeof trackOrId === "string" ? trackMap.get(trackOrId) : trackOrId;
    if (!t) return;
    engine.playNext(t);
    showToast(`Zagra jako następny: ${t.title || "utwór"}`, "success");
  },
  removeFromQueue: (index) => engine.removeFromQueue(index),
  reorderQueue: (fromIdx, toIdx) => engine.moveInQueue(fromIdx, toIdx),
  clearQueue: () => { engine.clearQueue(true); showToast("Wyczyszczono kolejkę.", "info"); },

  async reorderFavorites(trackIds) {
    if (!Array.isArray(trackIds)) return;
    state.favorites = [...trackIds];
    rerender();
    const res = await guarded(() => api.reorderFavorites(trackIds), "Nie udało się zapisać kolejności ulubionych");
    if (res && Array.isArray(res.favorites)) state.favorites = res.favorites;
  },

  async toggleFavorite(trackId, trackObj) {
    const id = trackId || engine.currentTrack?.id;
    if (!id) return;
    const track = trackObj || trackMap.get(id) || (engine.currentTrack?.id === id ? engine.currentTrack : null)
      || state.onlineResults.find((t) => t.id === id) || null;
    const wasFav = state.favorites.includes(id);
    // optimistic update
    state.favorites = wasFav ? state.favorites.filter((x) => x !== id) : [...state.favorites, id];
    if (!wasFav && track && !trackMap.has(id)) {
      state.tracks = [...state.tracks, track];
      trackMap.set(id, track);
    }
    updateLikeButton();
    rerender();
    const res = await guarded(() => api.toggleFavorite(id, track), "Nie udało się zmienić ulubionych");
    if (res && Array.isArray(res.favorites)) {
      state.favorites = res.favorites;
      if (Array.isArray(res.tracks)) {
        state.tracks = res.tracks;
        trackMap = new Map(res.tracks.map((t) => [t.id, t]));
      }
      showToast(state.favorites.includes(id) ? "Dodano do ulubionych." : "Usunięto z ulubionych.", "success", 1800);
    } else if (!res) {
      state.favorites = wasFav ? [...state.favorites, id] : state.favorites.filter((x) => x !== id);
    }
    updateLikeButton();
    rerender();
  },

  async addFolder() {
    const btn = $("#btn-add-folder");
    if (btn) btn.disabled = true;
    showToast("Wybierz folder z muzyką…", "info", 2000);
    try {
      const before = state.tracks.length;
      const res = await guarded(() => api.pickFolder(), "Nie udało się dodać folderu");
      if (res && (res.cancelled || res.canceled)) return;
      if (res) {
        applyLibrary(res);
        applySettingsToUi();
        rerender();
        const added = state.tracks.length - before;
        showToast(added > 0 ? `Dodano ${added} utw. do biblioteki.` : "Folder zeskanowany. Brak nowych utworów.", added > 0 ? "success" : "info");
        palette?.refresh?.();
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  },

  async removeFolder(folder) {
    if (!folder) return;
    const res = await guarded(() => api.removeFolder(folder), "Nie udało się usunąć folderu");
    if (res) { applyLibrary(res); rerender(); showToast("Usunięto folder z biblioteki.", "success"); palette?.refresh?.(); }
  },

  async createPlaylist(name, opts = {}) {
    const n = String(name ?? "").trim();
    if (!n) return showToast("Podaj nazwę playlisty.", "error");
    const res = await guarded(() => api.createPlaylist(n, opts), "Nie udało się utworzyć playlisty");
    if (res && Array.isArray(res.playlists)) {
      state.playlists = res.playlists; rerender(); showToast(`Utworzono playlistę „${n}”.`, "success");
      return { playlists: res.playlists, playlist: res.playlist || null };
    }
    return null;
  },
  async deletePlaylist(playlistId) {
    const res = await guarded(() => api.deletePlaylist(playlistId), "Nie udało się usunąć playlisty");
    if (res && Array.isArray(res.playlists)) {
      state.playlists = res.playlists;
      if (state.params?.playlistId === playlistId) state.params = {};
      rerender(); showToast("Usunięto playlistę.", "success"); palette?.refresh?.();
    }
  },
  async renamePlaylist(playlistId, name) {
    const n = String(name ?? "").trim();
    if (!n) return showToast("Nazwa nie może być pusta.", "error");
    const res = await guarded(() => api.renamePlaylist(playlistId, n), "Nie udało się zmienić nazwy");
    if (res && Array.isArray(res.playlists)) { state.playlists = res.playlists; rerender(); showToast("Zmieniono nazwę playlisty.", "success"); palette?.refresh?.(); }
  },
  async addToPlaylist(playlistId, trackId) {
    const res = await guarded(() => api.addToPlaylist(playlistId, trackId), "Nie udało się dodać do playlisty");
    if (res && Array.isArray(res.playlists)) {
      state.playlists = res.playlists; rerender();
      const p = helpers.getPlaylist(playlistId);
      showToast(`Dodano do „${p?.name || "playlisty"}”.`, "success");
    }
  },
  async removeFromPlaylist(playlistId, trackId) {
    const res = await guarded(() => api.removeFromPlaylist(playlistId, trackId), "Nie udało się usunąć z playlisty");
    if (res && Array.isArray(res.playlists)) { state.playlists = res.playlists; rerender(); showToast("Usunięto z playlisty.", "success"); }
  },
  async reorderPlaylist(playlistId, trackIds) {
    if (!playlistId || !Array.isArray(trackIds)) return;
    const pl = state.playlists.find((p) => p.id === playlistId);
    if (pl) pl.trackIds = [...trackIds];
    rerender();
    const res = await guarded(() => api.reorderPlaylist(playlistId, trackIds), "Nie udało się zapisać kolejności na playliście");
    if (res && Array.isArray(res.playlists)) state.playlists = res.playlists;
  },

  saveSettings: (patch) => { updateSettings(patch || {}); applySettingsToUi(); },
  setAccent,
  applyPreset(name) {
    if (engine.applyPreset(name)) showToast(`Preset EQ: ${name}`, "info", 1500);
  },
  setEqBand: (i, db) => engine.setEqBand(i, db),

  setView(view, params = {}) {
    if (!view) return;
    if (view === "queue") {
      toggleQueuePanel(true);
      return;
    }
    if (view === "playlists") {
      view = "library";
      params = { ...(params || {}), tab: "playlists" };
    } else if (view === "favorites") {
      view = "library";
      params = { ...(params || {}), tab: "favorites" };
    }
    if (state.view && state.view !== view && state.view !== "settings" && state.view !== "artist") {
      state.prevView = state.view;
    }
    state.view = view;
    state.params = params || {};
    $$("[data-view]").forEach((el) => {
      const active = el.dataset.view === view;
      el.classList.toggle("active", active);
      el.setAttribute("aria-current", active ? "page" : "false");
    });
    syncActiveNavPill();
    rerender({ resetScroll: true });
  },

  openArtist(artistName) {
    const clean = String(artistName || "").replace(/\s*-\s*Topic$/i, "").trim();
    if (!clean || clean.toLowerCase() === "nieznany artysta" || clean.toLowerCase() === "wybierz utwór z biblioteki") return;
    closeFloatingSearch();
    actions.setView("artist", { artist: clean });
  },

  async refresh() {
    const data = await guarded(() => api.library(), "Nie udało się wczytać biblioteki");
    if (data) { applyLibrary(data); rerender(); palette?.refresh?.(); }
  },

  openCommandPalette() {
    if (palette && typeof palette.open === "function") palette.open();
    else document.dispatchEvent(new CustomEvent("vyra:command-palette", { detail: { action: "open" } }));
  },
  toggleCommandPalette() {
    if (!palette) return actions.openCommandPalette();
    const openNow = typeof palette.isOpen === "function" ? palette.isOpen() : false;
    if (openNow && typeof palette.close === "function") palette.close();
    else actions.openCommandPalette();
  },
  toggleEq: () => toggleEqPanel(),
};

// ---------------------------------------------------------------- context
const ctx = {
  get container() { return getViewContainer(); },
  get view() { return state.view; },
  get params() { return state.params; },
  state,
  engine,
  actions,
  helpers,
  api,
  EQ_PRESETS,
  EQ_LABELS,
};

function getViewContainer() {
  return $any("#view-root", "#view-container", "#main-view", "#view", "#content", "main");
}

/** Snapshot handed to views.js and commandPalette.js */
function getViewState() {
  return {
    ...state,
    isPlaying: engine.isPlaying,
    currentTrackId: engine.currentTrack?.id ?? null,
    currentTrack: engine.currentTrack,
    queue: [...engine.queue],
    queueIndex: engine.currentIndex,
    shuffle: engine.shuffle,
    repeat: engine.repeat,
    volume: engine.volume,
    muted: engine.muted,
    eqBands: [...engine.eqBands],
    eqPreset: engine.eqPreset,
  };
}

const idsToTracks = (ids) => (Array.isArray(ids) ? ids : [])
  .map((x) => (typeof x === "string" ? trackMap.get(x) : x)).filter(Boolean);

/** Action surface in the shape views.js calls (note: addToPlaylist(trackId, playlistId)) */
const viewActions = {
  play: (trackId, ids) => actions.playTrackById(trackId, ids),
  playAll: (ids) => actions.playList(ids, 0),
  playQueueIndex: (i) => engine.playIndex(Number(i)),
  toggleFavorite: (id) => actions.toggleFavorite(id),
  reorderFavorites: (ids) => actions.reorderFavorites(ids),
  addToQueue: (id) => actions.addToQueue(id),
  playNext: (id) => actions.playNext(id),
  removeFromQueue: (i) => actions.removeFromQueue(Number(i)),
  reorderQueue: (from, to) => actions.reorderQueue(Number(from), Number(to)),
  clearQueue: () => actions.clearQueue(),
  addToPlaylist: (trackId, playlistId) => actions.addToPlaylist(playlistId, trackId),
  removeFromPlaylist: (playlistId, trackId) => actions.removeFromPlaylist(playlistId, trackId),
  reorderPlaylist: (playlistId, ids) => actions.reorderPlaylist(playlistId, ids),
  createPlaylist: (name, opts) => actions.createPlaylist(name, opts),
  renamePlaylist: (id, name) => actions.renamePlaylist(id, name),
  deletePlaylist: (id) => actions.deletePlaylist(id),
  addFolder: () => actions.addFolder(),
  removeFolder: (f) => actions.removeFolder(f),
  setAccent: (c) => actions.setAccent(c),
  saveSettings: (patch) => actions.saveSettings(patch),
  applyPreset: (name) => actions.applyPreset(name),
  togglePlay: () => engine.togglePlay(),
  navigate: (view, params) => actions.setView(view, params),
  openArtist: (name) => actions.openArtist(name),
  getState: () => getViewState(),
  rerender: () => rerender(),
};

/** Action surface in the shape commandPalette.js calls */
const paletteActions = {
  play: (trackId, ids) => actions.playTrackById(trackId, ids),
  navigate: (view) => actions.setView(view),
  openPlaylist: (id) => actions.setView("playlists", { playlistId: id }),
  addFolder: () => actions.addFolder(),
  toggleEQ: () => toggleEqPanel(),
  toggleShuffle: () => ui.shuffle ? ui.shuffle.click() : engine.toggleShuffle(),
  togglePlay: () => (ui.play ? ui.play.click() : engine.togglePlay()),
  next: () => engine.next(),
  prev: () => engine.prev(),
};

// ---------------------------------------------------------------- rendering
let renderQueued = false;
let pendingResetScroll = false;
let lastRenderedRoute = "";

function rerender({ resetScroll = false } = {}) {
  pendingResetScroll = pendingResetScroll || resetScroll;
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    const container = getViewContainer();
    if (!container) return;
    const scroll = pendingResetScroll ? 0 : container.scrollTop;
    const routeKey = `${state.view}:${state.params?.tab || ""}:${state.params?.artist || state.params?.playlistId || ""}`;
    const isRouteChange = pendingResetScroll || routeKey !== lastRenderedRoute;
    lastRenderedRoute = routeKey;
    pendingResetScroll = false;
    // Keep focus/caret in a text field (e.g. library filter) across re-renders
    const active = document.activeElement;
    let focusInfo = null;
    if (active && container.contains(active) && active.tagName === "INPUT" && active.className) {
      focusInfo = { cls: active.className.split(/\s+/)[0], start: active.selectionStart, end: active.selectionEnd };
    }
    try {
      if (state.view === "home") {
        renderHomeView(container);
      } else if (state.view === "discover") {
        renderDiscoverView(container);
      } else if (state.view === "artist") {
        renderArtistView(container);
      } else if (state.view === "settings") {
        renderSettingsView(container);
      } else if (state.view === "online") {
        renderOnlineView(container);
      } else {
        renderView(state.view, container, getViewState(), viewActions);
      }
      if (isRouteChange) {
        const viewEl = container.firstElementChild;
        if (viewEl) viewEl.classList.add("view-enter");
      }
    } catch (err) {
      console.error("[Vyra] render error", err);
      container.innerHTML = `<div class="empty-state"><h3>Coś poszło nie tak</h3><p>${escapeHtml(err?.message || "Błąd widoku")}</p></div>`;
    }
    container.scrollTop = scroll;
    if (focusInfo) {
      const el = container.querySelector(`input.${CSS.escape(focusInfo.cls)}`);
      if (el) { el.focus(); try { el.setSelectionRange(focusInfo.start, focusInfo.end); } catch { /* n/a */ } }
    }
    updateNavCounts();
  });
}

function formatBytes(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function cleanDisplayArtist(name) {
  return String(name || "")
    .replace(/\s*[-–—]\s*Topic$/i, "")
    .replace(/\s*VEVO$/i, "")
    .trim();
}

function buildPersonalizedMixes() {
  const all = state.tracks;
  const favTracks = state.favorites.map((id) => trackMap.get(id)).filter(Boolean);
  const sortedByPlays = [...all].sort((a, b) => (state.playCounts[b.id] || 0) - (state.playCounts[a.id] || 0));
  const recentTracks = state.recentIds.map((id) => trackMap.get(id)).filter(Boolean);

  // Top artist mix (clean "- Topic" / "VEVO" noise)
  const artistCounts = new Map();
  for (const t of [...recentTracks, ...favTracks, ...sortedByPlays.slice(0, 12)]) {
    const raw = cleanDisplayArtist(t.artist);
    const a = raw && raw.toLowerCase() !== "spotify" && raw.toLowerCase() !== "online" ? raw : "";
    if (!a) continue;
    artistCounts.set(a, (artistCounts.get(a) || 0) + (state.playCounts[t.id] || 1));
  }
  const topArtist = [...artistCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "Vyra Studio";
  const artistTracks = all.filter((t) => cleanDisplayArtist(t.artist).toLowerCase().includes(topArtist.toLowerCase()));

  const mix1 = [...new Set([...favTracks, ...sortedByPlays])].slice(0, 15);
  const mix2 = [...new Set([...artistTracks, ...recentTracks, ...all])].slice(0, 15);
  const mix3 = [...all].reverse().slice(0, 15);
  const mix4 = [...new Set([...recentTracks.slice(2), ...all.filter((t) => !(state.playCounts[t.id] > 2)), ...all])].slice(0, 15);

  const previewArtists = (list) => {
    const names = [];
    for (const tr of list) {
      const a = cleanDisplayArtist(tr.artist).split(/[,&]/)[0].trim();
      if (a && !names.includes(a)) names.push(a);
      if (names.length >= 3) break;
    }
    return names.length ? names.join(", ") : "";
  };

  return [
    {
      kind: "main",
      tag: "Dla Ciebie · 01",
      shortTitle: "Twój Miks",
      title: "Twój Miks Główny",
      desc: previewArtists(mix1) ? `${previewArtists(mix1)} i więcej` : `Najczęściej słuchane i ulubione (${mix1.length} utw.)`,
      tracks: mix1,
    },
    {
      kind: "artist",
      tag: "Dla Ciebie · 02",
      shortTitle: topArtist,
      title: `Miks: ${topArtist}`,
      desc: previewArtists(mix2) ? `${previewArtists(mix2)} · ${mix2.length} utw.` : `Na podstawie Twoich ulubionych artystów (${mix2.length} utw.)`,
      tracks: mix2,
    },
    {
      kind: "night",
      tag: "Dla Ciebie · 03",
      shortTitle: "Nocny Vibe",
      title: "Nocny Vibe",
      desc: previewArtists(mix3) ? `Wieczorna selekcja · ${previewArtists(mix3)}` : `Płynna selekcja na wieczorne słuchanie (${mix3.length} utw.)`,
      tracks: mix3,
    },
    {
      kind: "discover",
      tag: "Dla Ciebie · 04",
      shortTitle: "Odkryj",
      title: "Odkryj ponownie",
      desc: previewArtists(mix4) ? `Świeża kolejność · ${previewArtists(mix4)}` : `Świeża kolejność z Twojej biblioteki (${mix4.length} utw.)`,
      tracks: mix4,
    },
  ];
}

function isOwnerUser(u) {
  if (!u) return false;
  return Boolean(u.isOwner) || String(u.email || "").trim().toLowerCase() === "robbosr716@gmail.com";
}

function getMixPalette(mix) {
  const h = hashString(String(mix.title || "Vyra Mix"));
  if (mix.kind === "night") {
    return {
      bg: "radial-gradient(circle at 16% 18%, rgba(168,85,247,.52) 0%, transparent 56%), radial-gradient(circle at 86% 86%, rgba(56,189,248,.42) 0%, transparent 58%), linear-gradient(135deg, #12092b 0%, #2e1065 48%, #090616 100%)",
      accent: "#c084fc",
      glow: "rgba(168,85,247,.34)",
    };
  }
  if (mix.kind === "discover") {
    return {
      bg: "radial-gradient(circle at 18% 16%, rgba(251,191,36,.48) 0%, transparent 54%), radial-gradient(circle at 85% 84%, rgba(244,63,94,.46) 0%, transparent 56%), linear-gradient(135deg, #271105 0%, #9a3412 50%, #1c0812 100%)",
      accent: "#fbbf24",
      glow: "rgba(251,146,60,.34)",
    };
  }
  if (mix.kind === "artist") {
    const h1 = h % 360;
    const h2 = (h1 + 42) % 360;
    const h3 = (h1 + 195) % 360;
    return {
      bg: `radial-gradient(circle at 18% 16%, hsla(${h1},92%,65%,.46) 0%, transparent 56%), radial-gradient(circle at 86% 84%, hsla(${h3},88%,62%,.38) 0%, transparent 58%), linear-gradient(135deg, hsl(${h1},56%,15%) 0%, hsl(${h2},60%,28%) 52%, hsl(${h1},48%,10%) 100%)`,
      accent: `hsl(${h1},92%,74%)`,
      glow: `hsla(${h1},85%,60%,.32)`,
    };
  }
  return {
    bg: "radial-gradient(circle at 16% 18%, rgba(52,211,153,.50) 0%, transparent 54%), radial-gradient(circle at 86% 86%, rgba(99,102,241,.46) 0%, transparent 58%), linear-gradient(135deg, #05251f 0%, #0f766e 48%, #081526 100%)",
    accent: "#6ee7b7",
    glow: "rgba(52,211,153,.32)",
  };
}

function buildMixCardArt(mix) {
  const pal = getMixPalette(mix);
  const art = document.createElement("div");
  art.className = `mix-card-art mix-kind-${mix.kind || "main"}`;
  art.style.background = pal.bg;
  art.style.setProperty("--mix-accent", pal.accent);
  art.style.setProperty("--mix-glow", pal.glow);

  // Subtle decorative light sheen & orbital ring
  const deco = document.createElement("div");
  deco.className = "mix-art-deco";
  deco.innerHTML = `<svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <circle cx="256" cy="100" r="96" fill="none" stroke="rgba(255,255,255,.11)" stroke-width="1"/>
    <circle cx="256" cy="100" r="64" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="1" stroke-dasharray="3 6"/>
    <path d="M0 164 Q90 124 185 152 T320 122 L320 200 L0 200 Z" fill="rgba(0,0,0,.22)"/>
  </svg>`;
  art.appendChild(deco);

  // Pick up to 3 distinct covers from the mix's tracks
  const coverTracks = [];
  const seenKey = new Set();
  for (const tr of mix.tracks || []) {
    if (!tr || !tr.hasCover) continue;
    const key = tr.thumbnail || tr.id;
    if (seenKey.has(key)) continue;
    seenKey.add(key);
    coverTracks.push(tr);
    if (coverTracks.length >= 3) break;
  }

  // Fanned real-cover collage on the right
  const fan = document.createElement("div");
  fan.className = "mix-cover-fan";
  const slots = [
    { cls: "fan-back-left", tr: coverTracks[1] || coverTracks[0] },
    { cls: "fan-back-right", tr: coverTracks[2] || coverTracks[0] },
    { cls: "fan-front", tr: coverTracks[0] },
  ];
  slots.forEach(({ cls, tr }, idx) => {
    const tile = document.createElement("div");
    tile.className = `mix-fan-tile ${cls}`;
    tile.style.background = tr ? coverGradient(tr.id + idx) : `linear-gradient(135deg, ${pal.accent}, rgba(15,18,28,.9))`;
    if (tr && tr.hasCover) {
      const img = document.createElement("img");
      img.src = api.coverUrl(tr.id);
      img.alt = "";
      img.loading = "lazy";
      img.addEventListener("error", () => img.remove());
      tile.appendChild(img);
    } else if (idx === 2) {
      tile.innerHTML = `<span class="mix-fan-glyph">✦</span>`;
    }
    fan.appendChild(tile);
  });
  art.appendChild(fan);

  // Top-left frosted badge
  const tag = document.createElement("span");
  tag.className = "mix-card-tag";
  tag.innerHTML = `<span class="mix-tag-dot" style="background:${pal.accent}"></span>${escapeHtml(mix.tag)}`;
  art.appendChild(tag);

  // Bottom-left editorial caption
  const overlay = document.createElement("div");
  overlay.className = "mix-art-caption";
  overlay.innerHTML = `
    <div class="mix-art-word">${escapeHtml(mix.shortTitle || mix.title)}</div>
    <div class="mix-art-bar" style="background:${pal.accent}"></div>
    <div class="mix-art-count">${(mix.tracks || []).length} utw.</div>
  `;
  art.appendChild(overlay);

  // Floating Play button on hover
  const playOrb = document.createElement("div");
  playOrb.className = "mix-play-orb";
  playOrb.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>`;
  art.appendChild(playOrb);

  return { art, pal };
}

function makeMusicCard(track, list, subtitleOverride) {
  const card = document.createElement("div");
  card.className = "music-card";
  const cover = document.createElement("div");
  cover.className = "music-card-cover";
  cover.style.background = coverGradient(track.id);
  if (track.hasCover) cover.style.backgroundImage = `url("${api.coverUrl(track.id)}")`;
  const t = document.createElement("div");
  t.className = "music-card-title";
  t.textContent = track.title || "Bez tytułu";
  const s = document.createElement("div");
  s.className = "music-card-sub" + (!subtitleOverride && track.artist ? " artist-link" : "");
  s.textContent = subtitleOverride || track.artist || "";
  if (!subtitleOverride && track.artist) {
    s.title = `Pokaż artystę: ${track.artist}`;
    s.addEventListener("click", (e) => { e.stopPropagation(); actions.openArtist(track.artist); });
  }
  card.append(cover, t, s);
  card.addEventListener("click", () => engine.playTrack(track, list));
  return card;
}

function loadPopularTracks() {
  if (state.popularLoading || state.popularTracks !== null) return;
  state.popularLoading = true;
  api.popular().then((res) => {
    state.popularTracks = Array.isArray(res.tracks) ? res.tracks : [];
    state.popularSource = res.source || "Trendy globalne";
  }).catch(() => {
    state.popularTracks = [];
    state.popularSource = "";
  }).finally(() => {
    state.popularLoading = false;
    if (state.view === "home") rerender();
  });
}

function renderHomeView(container) {
  container.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "view";

  const hr = new Date().getHours();
  const firstName = state.user?.displayName ? `, ${state.user.displayName.split(/\s+/)[0]}` : "";
  const greetText = (hr < 12 ? "Dzień dobry" : hr < 18 ? "Miłego dnia" : "Dobry wieczór") + firstName;
  const todayKey = new Date().toISOString().slice(0, 10);
  const todayMin = Math.round((Number((state.listeningStats?.dailySeconds || {})[todayKey]) || 0) / 60);

  const heroBar = document.createElement("section");
  heroBar.className = "home-hero-bar";
  heroBar.innerHTML = `
    <div class="home-hero-meta">
      <div class="home-hero-kicker">✦ Twoja muzyka w Vyra</div>
      <h1 class="home-greeting">${escapeHtml(greetText)}</h1>
      <div class="home-hero-sub">${state.tracks.length} utworów w bibliotece · ${state.playlists.length} playlist · Dziś słuchano: ${todayMin} min</div>
    </div>`;
  const heroActs = document.createElement("div");
  heroActs.className = "home-hero-actions";
  const resumeTrack = state.recentIds.map((id) => trackMap.get(id)).find(Boolean) || state.tracks[0];
  if (resumeTrack) {
    const resBtn = document.createElement("button");
    resBtn.type = "button";
    resBtn.className = "btn primary";
    resBtn.textContent = "▶ Wznów słuchanie";
    resBtn.addEventListener("click", () => engine.playTrack(resumeTrack, state.tracks));
    heroActs.appendChild(resBtn);
  }
  const shufBtn = document.createElement("button");
  shufBtn.type = "button";
  shufBtn.className = "btn";
  shufBtn.textContent = "✦ Losowy miks";
  shufBtn.addEventListener("click", () => {
    if (!state.tracks.length) { actions.setView("discover"); return; }
    const sh = [...state.tracks].sort(() => Math.random() - 0.5);
    engine.playTrack(sh[0], sh);
  });
  const discGoBtn = document.createElement("button");
  discGoBtn.type = "button";
  discGoBtn.className = "btn";
  discGoBtn.textContent = "Odkrywaj →";
  discGoBtn.addEventListener("click", () => actions.setView("discover"));
  heroActs.append(shufBtn, discGoBtn);
  heroBar.appendChild(heroActs);
  wrap.appendChild(heroBar);

  if (!state.user) {
    const gh = document.createElement("section");
    gh.className = "guest-hero";
    gh.innerHTML = `
      <div>
        <div class="guest-hero-title">Zaloguj się na konto Vyra</div>
        <div class="guest-hero-sub">Tryb niezalogowany jest wyczyszczony do zera. Zaloguj się lub utwórz konto, aby mieć swoje playlisty, ulubione, foldery, historię i ustawienia.</div>
      </div>`;
    const gActs = document.createElement("div");
    gActs.className = "guest-hero-actions";
    const bLogin = document.createElement("button");
    bLogin.className = "btn primary";
    bLogin.textContent = "Zaloguj się";
    bLogin.addEventListener("click", () => openAuthModal("login", bLogin));
    const bReg = document.createElement("button");
    bReg.className = "btn";
    bReg.textContent = "Załóż konto Vyra";
    bReg.addEventListener("click", () => openAuthModal("register", bReg));
    const bGoo = document.createElement("button");
    bGoo.className = "btn";
    bGoo.textContent = "Kontynuuj z Google";
    bGoo.addEventListener("click", () => openAuthModal("google", bGoo));
    gActs.append(bLogin, bReg, bGoo);
    gh.appendChild(gActs);
    wrap.appendChild(gh);
  }

  const recentTracks = state.recentIds.map((id) => trackMap.get(id)).filter(Boolean);
  const jumpList = recentTracks.length ? recentTracks.slice(0, 6) : state.tracks.slice(0, 6);

  // 1. Wróć do słuchania
  if (jumpList.length) {
    const sec = document.createElement("section");
    sec.className = "home-section";
    sec.innerHTML = `<div class="home-section-head"><h2 class="home-section-title">Wróć do słuchania</h2></div>`;
    const grid = document.createElement("div");
    grid.className = "jump-grid";
    jumpList.forEach((tr) => {
      const card = document.createElement("div");
      card.className = "jump-card";
      const cov = document.createElement("div");
      cov.className = "jump-cover";
      cov.style.background = coverGradient(tr.id);
      if (tr.hasCover) cov.style.backgroundImage = `url("${api.coverUrl(tr.id)}")`;
      const meta = document.createElement("div");
      meta.style.cssText = "min-width:0;flex:1;";
      const tt = document.createElement("div");
      tt.className = "music-card-title";
      tt.textContent = tr.title;
      const aa = document.createElement("div");
      aa.className = "music-card-sub" + (tr.artist ? " artist-link" : "");
      aa.textContent = tr.artist;
      if (tr.artist) {
        aa.title = `Pokaż artystę: ${tr.artist}`;
        aa.addEventListener("click", (e) => { e.stopPropagation(); actions.openArtist(tr.artist); });
      }
      meta.append(tt, aa);
      card.append(cov, meta);
      card.addEventListener("click", () => engine.playTrack(tr, jumpList));
      grid.appendChild(card);
    });
    sec.appendChild(grid);
    wrap.appendChild(sec);
  }

  // 2. Stworzone dla Ciebie (tylko gdy użytkownik słuchał już muzyki; inaczej elegancki stan tymczasowy)
  const hasListened = recentTracks.length > 0 || Object.values(state.playCounts || {}).some((c) => Number(c) > 0);
  const mixSec = document.createElement("section");
  mixSec.className = "home-section";
  mixSec.innerHTML = `<div class="home-section-head"><h2 class="home-section-title">Stworzone dla Ciebie</h2></div>`;
  if (!hasListened) {
    const emptyBox = document.createElement("div");
    emptyBox.className = "mix-empty-card";
    emptyBox.innerHTML = `
      <div class="mix-empty-left">
        <div class="mix-empty-orb">✦</div>
        <div>
          <div class="mix-empty-title">Twoje miksy pojawią się po pierwszych odsłuchaniach</div>
          <div class="mix-empty-sub">Nie tworzymy pustych miksów na ślepo. Posłuchaj kilku utworów, a Vyra automatycznie ułoży Twój Miks Główny, Miks Artysty, Nocny Vibe i Odkryj ponownie.</div>
        </div>
      </div>`;
    const discBtn = document.createElement("button");
    discBtn.className = "btn primary";
    discBtn.textContent = "Szukaj muzyki";
    discBtn.addEventListener("click", () => openFloatingSearch());
    emptyBox.appendChild(discBtn);
    mixSec.appendChild(emptyBox);
  } else {
    const mixGrid = document.createElement("div");
    mixGrid.className = "mix-grid";
    buildPersonalizedMixes().forEach((mix) => {
      const card = document.createElement("div");
      card.className = "mix-card";
      const { art, pal } = buildMixCardArt(mix);
      card.style.setProperty("--mix-glow", pal.glow);
      card.style.setProperty("--mix-accent", pal.accent);
      const meta = document.createElement("div");
      meta.className = "mix-card-meta";
      meta.innerHTML = `
        <div class="mix-card-title">${escapeHtml(mix.title)}</div>
        <div class="mix-card-desc">${escapeHtml(mix.desc)}</div>`;
      card.append(art, meta);
      card.addEventListener("click", () => {
        if (mix.tracks.length) {
          engine.playTrack(mix.tracks[0], mix.tracks);
          showToast(`Odtwarzam: ${mix.title}`, "success", 2000);
        } else {
          openFloatingSearch();
        }
      });
      mixGrid.appendChild(card);
    });
    mixSec.appendChild(mixGrid);
  }
  wrap.appendChild(mixSec);

  // 3. Ostatnio słuchane
  const recSec = document.createElement("section");
  recSec.className = "home-section";
  recSec.innerHTML = `<div class="home-section-head"><h2 class="home-section-title">Ostatnio słuchane</h2></div>`;
  if (recentTracks.length) {
    const shelf = document.createElement("div");
    shelf.className = "card-shelf";
    recentTracks.slice(0, 8).forEach((tr) => shelf.appendChild(makeMusicCard(tr, recentTracks)));
    recSec.appendChild(shelf);
  } else {
    recSec.innerHTML += `<p class="view-sub">Odtwórz dowolny utwór (np. przez Szukaj), a pojawi się tutaj Twoja historia.</p>`;
  }
  wrap.appendChild(recSec);

  // 4. Najpopularniejsze (ze wszystkich słuchaczy / globalne trendy)
  const popSec = document.createElement("section");
  popSec.className = "home-section";
  const popHead = document.createElement("div");
  popHead.className = "home-section-head";
  popHead.innerHTML = `<div style="display:flex;align-items:center;gap:10px;"><h2 class="home-section-title">Najpopularniejsze</h2>${state.popularSource ? `<span class="badge">${escapeHtml(state.popularSource)}</span>` : ""}</div>`;
  const popRefreshBtn = document.createElement("button");
  popRefreshBtn.className = "btn";
  popRefreshBtn.textContent = "Odśwież";
  popRefreshBtn.addEventListener("click", () => {
    state.popularTracks = null;
    loadPopularTracks();
    rerender();
  });
  popHead.appendChild(popRefreshBtn);
  popSec.appendChild(popHead);

  if (state.popularTracks === null) {
    loadPopularTracks();
    popSec.innerHTML += `<p class="view-sub">Pobieranie najpopularniejszych utworów…</p>`;
  } else if (state.popularTracks.length) {
    const popShelf = document.createElement("div");
    popShelf.className = "card-shelf";
    state.popularTracks.slice(0, 8).forEach((tr) => popShelf.appendChild(makeMusicCard(tr, state.popularTracks)));
    popSec.appendChild(popShelf);
  } else {
    const fallbackList = state.tracks.slice(0, 8);
    const popShelf = document.createElement("div");
    popShelf.className = "card-shelf";
    fallbackList.forEach((tr) => popShelf.appendChild(makeMusicCard(tr, fallbackList)));
    popSec.appendChild(popShelf);
  }
  wrap.appendChild(popSec);

  container.appendChild(wrap);
}

// ---------------------------------------------------------------- Artist Page
function buildTrackCoverEl(track, className = "float-result-cover") {
  const cov = document.createElement("div");
  cov.className = className;
  cov.style.background = coverGradient((track && (track.id || track.title)) || "vyra");
  const primarySrc = (track && track.isOnline && track.thumbnail)
    ? track.thumbnail
    : (track && track.hasCover ? api.coverUrl(track.id) : "");
  const fallbackSrc = (track && track.id && track.hasCover) ? api.coverUrl(track.id) : "";
  if (primarySrc) {
    const img = document.createElement("img");
    img.src = primarySrc;
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => {
      if (fallbackSrc && img.dataset.triedFallback !== "1" && img.src !== fallbackSrc) {
        img.dataset.triedFallback = "1";
        img.src = fallbackSrc;
      } else {
        img.remove();
      }
    });
    cov.appendChild(img);
  }
  return cov;
}

function loadArtistData(artistName) {
  const key = artistName.toLowerCase();
  if (state.artistDataCache.has(key) || state.artistLoadingName === key) return;
  state.artistLoadingName = key;
  api.artist(artistName).then((res) => {
    const onlineTracks = Array.isArray(res.onlineTracks) ? res.onlineTracks : [];
    state.artistDataCache.set(key, {
      artist: res.artist || artistName,
      localTracks: Array.isArray(res.localTracks) ? res.localTracks : [],
      onlineTracks,
      albums: Array.isArray(res.albums) ? res.albums : [],
    });
    const preIds = onlineTracks.slice(0, 2).map((t) => t.id).filter(Boolean);
    if (preIds.length) api.prefetchOnline(preIds).catch(() => {});
  }).catch(() => {
    state.artistDataCache.set(key, { artist: artistName, localTracks: [], onlineTracks: [], albums: [] });
  }).finally(() => {
    if (state.artistLoadingName === key) state.artistLoadingName = "";
    if (state.view === "artist" && (state.params.artist || "").toLowerCase() === key) rerender();
  });
}

function renderArtistView(container) {
  container.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "view";
  const artistName = String(state.params?.artist || "").trim();
  if (!artistName) {
    actions.setView("home");
    return;
  }
  const key = artistName.toLowerCase();
  const cached = state.artistDataCache.get(key);
  if (!cached) loadArtistData(artistName);

  const localMatches = cached?.localTracks?.length
    ? cached.localTracks
    : state.tracks.filter((t) => (t.artist || "").toLowerCase().includes(key));
  const onlineMatches = cached?.onlineTracks || [];
  const albums = cached?.albums || [];
  const seen = new Set(localMatches.map((t) => t.id));
  const merged = [...localMatches, ...onlineMatches.filter((t) => !seen.has(t.id))];
  const totalSec = merged.reduce((sum, t) => sum + (Number(t.duration) || 0), 0);
  const coverTrack = merged.find((t) => t.hasCover || t.thumbnail);
  const heroImgSrc = coverTrack
    ? (coverTrack.isOnline && coverTrack.thumbnail ? coverTrack.thumbnail : api.coverUrl(coverTrack.id))
    : "";

  const backBtn = document.createElement("button");
  backBtn.className = "btn artist-back-btn";
  backBtn.textContent = "← Wróć";
  backBtn.addEventListener("click", () => actions.setView(state.prevView || "home"));
  wrap.appendChild(backBtn);

  const hero = document.createElement("section");
  hero.className = "artist-hero-upgraded";
  if (heroImgSrc) {
    const bg = document.createElement("div");
    bg.className = "artist-hero-bg";
    bg.style.backgroundImage = `url("${heroImgSrc}")`;
    hero.appendChild(bg);
  }
  const avatar = document.createElement("div");
  avatar.className = "artist-avatar-xl";
  avatar.style.background = coverGradient(artistName);
  if (heroImgSrc) {
    const img = document.createElement("img");
    img.src = heroImgSrc;
    img.alt = artistName;
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => {
      img.remove();
      avatar.textContent = artistName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "A";
    });
    avatar.appendChild(img);
  } else {
    avatar.textContent = artistName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "A";
  }

  const heroMeta = document.createElement("div");
  heroMeta.className = "artist-hero-meta";
  heroMeta.innerHTML = `
    <span class="artist-verified">★ Artysta Vyra</span>
    <h1 class="artist-name">${escapeHtml(artistName)}</h1>
    <div class="artist-stat-pills">
      <span class="artist-stat-pill">${merged.length} ${merged.length === 1 ? "utwór" : "utw."}</span>
      <span class="artist-stat-pill">${localMatches.length} w bibliotece</span>
      ${onlineMatches.length ? `<span class="artist-stat-pill">${onlineMatches.length} online</span>` : ""}
      ${totalSec > 0 ? `<span class="artist-stat-pill">Łącznie ${Math.max(1, Math.round(totalSec / 60))} min</span>` : ""}
    </div>`;

  const heroActions = document.createElement("div");
  heroActions.className = "artist-actions";
  const playAllBtn = document.createElement("button");
  playAllBtn.className = "btn primary";
  playAllBtn.textContent = "▶ Odtwórz wszystko";
  playAllBtn.disabled = !merged.length;
  playAllBtn.addEventListener("click", () => { if (merged.length) engine.playTrack(merged[0], merged); });

  const shufBtn = document.createElement("button");
  shufBtn.className = "btn";
  shufBtn.textContent = "Losowo";
  shufBtn.disabled = !merged.length;
  shufBtn.addEventListener("click", () => {
    if (!merged.length) return;
    if (!engine.shuffle) engine.toggleShuffle();
    engine.playTrack(merged[Math.floor(Math.random() * merged.length)], merged);
  });

  const queueAllBtn = document.createElement("button");
  queueAllBtn.className = "btn";
  queueAllBtn.textContent = "+ Do kolejki";
  queueAllBtn.disabled = !merged.length;
  queueAllBtn.addEventListener("click", () => {
    merged.forEach((tr) => engine.addToQueue(tr));
    showToast(`Dodano ${merged.length} utw. artysty ${artistName} do kolejki.`, "success", 2200);
  });

  const searchMoreBtn = document.createElement("button");
  searchMoreBtn.className = "btn";
  searchMoreBtn.textContent = "Szukaj więcej";
  searchMoreBtn.addEventListener("click", () => openFloatingSearch(artistName));

  heroActions.append(playAllBtn, shufBtn, queueAllBtn, searchMoreBtn);
  heroMeta.appendChild(heroActions);
  hero.append(avatar, heroMeta);
  wrap.appendChild(hero);

  // Albums shelf (if present in library)
  if (albums.length) {
    const albSec = document.createElement("section");
    albSec.className = "home-section";
    albSec.innerHTML = `<div class="home-section-head"><h2 class="home-section-title">Albumy w bibliotece</h2><span class="badge">${albums.length}</span></div>`;
    const albGrid = document.createElement("div");
    albGrid.className = "artist-albums-grid";
    albums.forEach((alb) => {
      const card = document.createElement("div");
      card.className = "artist-album-card";
      const art = document.createElement("div");
      art.className = "artist-album-art";
      art.style.background = coverGradient(alb.name);
      if (alb.coverTrackId) {
        const im = document.createElement("img");
        im.src = api.coverUrl(alb.coverTrackId);
        im.alt = alb.name;
        im.addEventListener("error", () => { im.remove(); art.textContent = (alb.name[0] || "♪").toUpperCase(); });
        art.appendChild(im);
      } else {
        art.textContent = (alb.name[0] || "♪").toUpperCase();
      }
      const meta = document.createElement("div");
      meta.innerHTML = `<div class="music-card-title">${escapeHtml(alb.name)}</div><div class="music-card-sub">${alb.count} utw.</div>`;
      card.append(art, meta);
      card.addEventListener("click", () => {
        const albTracks = localMatches.filter((t) => t.album === alb.name);
        if (albTracks.length) engine.playTrack(albTracks[0], albTracks);
      });
      albGrid.appendChild(card);
    });
    albSec.appendChild(albGrid);
    wrap.appendChild(albSec);
  }

  const buildTrackSection = (title, tracks) => {
    const sec = document.createElement("section");
    sec.className = "home-section";
    sec.innerHTML = `<div class="home-section-head"><h2 class="home-section-title">${escapeHtml(title)}</h2><span class="badge">${tracks.length}</span></div>`;
    const list = document.createElement("div");
    list.className = "artist-track-list";
    tracks.forEach((tr, idx) => {
      const row = document.createElement("div");
      row.className = "artist-track-row" + (engine.currentTrack?.id === tr.id ? " active" : "");
      const num = document.createElement("span");
      num.style.cssText = "font-size:12px;color:var(--muted);text-align:center";
      num.textContent = String(idx + 1);
      const cov = buildTrackCoverEl(tr, "float-result-cover");
      const meta = document.createElement("div");
      meta.style.minWidth = "0";
      meta.innerHTML = `<div class="float-result-title">${escapeHtml(tr.title || "Bez tytułu")}</div><div class="float-result-artist">${escapeHtml(tr.artist || artistName)}</div>`;
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = tr.isOnline ? (tr.album || "Online") : (tr.format || "Lokalny");
      const dur = document.createElement("span");
      dur.style.cssText = "font-size:12px;color:var(--muted)";
      dur.textContent = formatTime(tr.duration);

      const qBtn = document.createElement("button");
      qBtn.className = "icon-btn";
      qBtn.title = "Dodaj do kolejki";
      qBtn.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#icon-queue"/></svg>`;
      qBtn.addEventListener("click", (e) => { e.stopPropagation(); actions.addToQueue(tr); });

      const likeBtn = document.createElement("button");
      likeBtn.className = "icon-btn" + (state.favorites.includes(tr.id) ? " active" : "");
      likeBtn.title = "Ulubione";
      likeBtn.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#icon-heart"/></svg>`;
      likeBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        await actions.toggleFavorite(tr.id, tr);
        likeBtn.classList.toggle("active", state.favorites.includes(tr.id));
      });

      row.append(num, cov, meta, badge, dur, qBtn, likeBtn);
      row.addEventListener("pointerenter", () => {
        if (tr.isOnline && tr.id) api.prefetchOnline([tr.id]).catch(() => {});
      }, { once: true });
      row.addEventListener("click", () => engine.playTrack(tr, tracks));
      list.appendChild(row);
    });
    sec.appendChild(list);
    return sec;
  };

  // Live filter bar inside Artist view so every track is easy to find
  const artistFilter = String(state.params?.artistFilter || "").trim().toLowerCase();
  if (merged.length > 5) {
    const fBar = document.createElement("div");
    fBar.className = "artist-filter-bar";
    const fInp = document.createElement("input");
    fInp.type = "search";
    fInp.className = "artist-filter-input";
    fInp.placeholder = `Filtruj spośród ${merged.length} utworów artysty ${artistName}…`;
    fInp.value = state.params?.artistFilter || "";
    fInp.addEventListener("input", () => {
      state.params = { ...(state.params || {}), artistFilter: fInp.value };
      rerender();
    });
    fBar.appendChild(fInp);
    wrap.appendChild(fBar);
  }

  const filterTracks = (arr) => !artistFilter ? arr : arr.filter((t) => `${t.title || ""} ${t.album || ""}`.toLowerCase().includes(artistFilter));
  const shownLocal = filterTracks(localMatches);
  const shownOnline = filterTracks(onlineMatches);

  if (shownLocal.length) wrap.appendChild(buildTrackSection("W Twojej bibliotece", shownLocal));

  if (!cached) {
    const ld = document.createElement("section");
    ld.className = "home-section";
    ld.innerHTML = `<div class="home-section-head"><h2 class="home-section-title">Wszystkie utwory artysty (Online)</h2></div><p class="view-sub">Pobieranie pełnego katalogu utworów artysty ${escapeHtml(artistName)}…</p>`;
    wrap.appendChild(ld);
  } else if (shownOnline.length) {
    wrap.appendChild(buildTrackSection("Wszystkie utwory artysty (Online)", shownOnline));
  } else if (!shownLocal.length) {
    wrap.innerHTML += `<div class="empty-state"><div class="empty-title">${artistFilter ? "Brak pasujących utworów" : "Brak utworów dla tego artysty"}</div><div class="empty-sub">${artistFilter ? "Zmień frazę w filtrze powyżej." : "Spróbuj wyszukać utwór ręcznie w zakładce Szukaj."}</div></div>`;
  }

  container.appendChild(wrap);
}

// ---------------------------------------------------------------- Settings (Sidebar + Grouped Cards)
const SETTINGS_NAV = [
  {
    group: "Konto",
    items: [
      { id: "account", label: "Konto i Profil", desc: "Nazwa użytkownika • O mnie • Statystyki", icon: "icon-user", keywords: "konto profil logowanie rejestracja google awatar haslo wyloguj edycja statystyki" },
    ],
  },
  {
    group: "Odtwarzacz",
    items: [
      { id: "playback", label: "Odtwarzanie", desc: "Equalizer • Normalizacja • Jakość audio", icon: "icon-volume", keywords: "odtwarzanie equalizer eq losowe shuffle powtarzanie repeat dzwiek audio jakosc" },
      { id: "shortcuts", label: "Skróty", desc: "Skróty klawiszowe i sterowanie", icon: "icon-eq", keywords: "skroty klawiatura klawisze spacja mute" },
    ],
  },
  {
    group: "Interfejs",
    items: [
      { id: "appearance", label: "Wygląd", desc: "Motyw • Kolor akcentu • Teksty piosenek", icon: "icon-albums", keywords: "wyglad motyw kolory tlo okladka akcent theme tekst piosenki lyrics czcionka blur" },
    ],
  },
  {
    group: "Biblioteka",
    items: [
      { id: "folders", label: "Muzyka lokalna", desc: "Pamięć telefonu • Skanowanie utworów", icon: "icon-library", keywords: "foldery muzyka lokalna skanuj sciezka dysk pamiec" },
      { id: "import", label: "Importuj playlisty", desc: "Spotify • YouTube Music • SoundCloud • Lista", icon: "icon-import", keywords: "import importuj spotify youtube soundcloud apple music deezer tidal m3u csv playlista" },
    ],
  },
  {
    group: "Aplikacja",
    items: [
      { id: "storage", label: "Pamięć podręczna i dane", desc: "Kopia zapasowa • Synchronizacja z PC • Cache", icon: "icon-queue", keywords: "pamiec podreczna cache dysk miejsce rozmiar baza danych kopia backup sync" },
      { id: "about", label: "O aplikacji", desc: "Wersja Vyra • Co nowego • Informacje", icon: "icon-settings", keywords: "o aplikacji wersja vyra formaty informacje" },
    ],
  },
];

const IMPORT_SOURCES = [
  {
    id: "spotify", name: "Spotify", color: "#1db954",
    placeholder: "https://open.spotify.com/playlist/...",
    hint: "Wklej link do publicznej playlisty Spotify — Vyra automatycznie odczyta utwory i dopasuje je do odtwarzania.",
    svg: `<svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.58 14.42a.75.75 0 0 1-1.03.25c-2.82-1.72-6.37-2.11-10.55-1.16a.75.75 0 1 1-.33-1.46c4.57-1.05 8.5-.6 11.66 1.34.35.22.46.68.25 1.03zm1.22-2.72a.94.94 0 0 1-1.29.31c-3.23-1.98-8.15-2.56-11.97-1.4a.94.94 0 1 1-.55-1.8c4.37-1.33 9.79-.68 13.5 1.6.44.27.58.85.31 1.29zm.1-2.83C14.03 8.57 7.64 8.36 3.94 9.48a1.12 1.12 0 1 1-.65-2.15c4.25-1.29 11.3-1.04 15.76 1.6a1.12 1.12 0 1 1-1.15 1.94z"/></svg>`,
  },
  {
    id: "youtube", name: "YouTube Music", color: "#ff0033",
    placeholder: "https://music.youtube.com/playlist?list=... lub youtube.com/playlist?list=...",
    hint: "Bezpośredni import całych playlist z YouTube oraz YouTube Music (do 500 utworów na raz).",
    svg: `<svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5A2.7 2.7 0 0 0 2.4 7.2 28.4 28.4 0 0 0 2 12a28.4 28.4 0 0 0 .4 4.8 2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9c.3-1.6.4-3.2.4-4.8s-.1-3.2-.4-4.8zM10 15.2V8.8l5.5 3.2-5.5 3.2z"/></svg>`,
  },
  {
    id: "soundcloud", name: "SoundCloud", color: "#ff5500",
    placeholder: "https://soundcloud.com/uzytkownik/sets/nazwa-playlisty",
    hint: "Wklej link do playlisty (setu) SoundCloud, aby zaimportować ją bezpośrednio do Vyra.",
    svg: `<svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M17.5 10.5c-.3 0-.6.05-.9.14A4.5 4.5 0 0 0 12.2 7a4.4 4.4 0 0 0-1.7.34v9.66h7a3.25 3.25 0 0 0 0-6.5zM8.5 8.8v8.2h1.2V8.3a5.2 5.2 0 0 0-1.2.5zm-2.2 1.6v6.6h1.2V9.6a3.9 3.9 0 0 0-1.2.8zm-2.2 1.8V17h1.2v-5.2a2.6 2.6 0 0 0-1.2.4zm-2.1 1.6V17h1.1v-3.5c-.6.1-1.1.3-1.1.3z"/></svg>`,
  },
  {
    id: "apple", name: "Apple Music", color: "#fa243c",
    placeholder: "https://music.apple.com/pl/playlist/...",
    hint: "Wklej link do publicznej playlisty Apple Music — Vyra pobierze listę utworów i dopasuje źródła audio.",
    svg: `<svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M17.5 4.2 9.5 6v9.1a2.7 2.7 0 1 1-1.5-2.4V5a1 1 0 0 1 .78-.98l9-2A1 1 0 0 1 19 3v10.1a2.7 2.7 0 1 1-1.5-2.4V4.2z"/></svg>`,
  },
  {
    id: "deezer", name: "Deezer", color: "#a238ff",
    placeholder: "https://www.deezer.com/playlist/...",
    hint: "Wklej link do publicznej playlisty Deezer.",
    svg: `<svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M12 20.5 4.2 13C-.8 7.6 6.8 1.5 12 7.2 17.2 1.5 24.8 7.6 19.8 13Z"/></svg>`,
  },
  {
    id: "tidal", name: "Tidal", color: "#0ea5e9",
    placeholder: "https://tidal.com/browse/playlist/...",
    hint: "Wklej link do publicznej playlisty Tidal.",
    svg: `<svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M6 6 9 9 6 12 3 9zm6 0 3 3-3 3-3-3zm6 0 3 3-3 3-3-3zm-6 6 3 3-3 3-3-3z"/></svg>`,
  },
  {
    id: "file", name: "Plik / Lista", color: "#3b82f6",
    placeholder: "Wklej utwory (po jednym w linii, np. Artysta - Tytuł) lub wczytaj plik .m3u / .csv",
    hint: "Obsługuje pliki .m3u, .m3u8, .csv (np. z Exportify / TuneMyMusic) lub zwykłą listę tekstową.",
    svg: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>`,
  },
];

const PROFILE_AVATAR_COLORS = [
  "linear-gradient(135deg,#24523d,#d4f3c8)",
  "linear-gradient(135deg,#3730a3,#8e9aff)",
  "linear-gradient(135deg,#9f1239,#fda4af)",
  "linear-gradient(135deg,#b45309,#fde68a)",
  "linear-gradient(135deg,#0f766e,#5eead4)",
  "linear-gradient(135deg,#27272a,#a1a1aa)",
];

const PROFILE_BANNER_COLORS = [
  "linear-gradient(135deg,#182c25,#2e5446,#141822)",
  "linear-gradient(135deg,#1e1b4b,#4338ca,#111827)",
  "linear-gradient(135deg,#4c0519,#9f1239,#141016)",
  "linear-gradient(135deg,#451a03,#92400e,#171310)",
  "linear-gradient(135deg,#042f2e,#0f766e,#0d1414)",
  "linear-gradient(135deg,#18181b,#3f3f46,#09090b)",
];

function makeSettingRow({ iconId, iconColor, title, desc, rightEl }) {
  const row = document.createElement("div");
  row.className = "s-row";
  const left = document.createElement("div");
  left.className = "s-row-left";
  if (iconId) {
    const box = document.createElement("div");
    box.className = "s-icon-box" + (iconColor ? " " + iconColor : "");
    box.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#${iconId}"/></svg>`;
    left.appendChild(box);
  }
  const meta = document.createElement("div");
  meta.className = "s-row-meta";
  meta.innerHTML = `<div class="s-row-title">${escapeHtml(title)}</div>${desc ? `<div class="s-row-desc">${escapeHtml(desc)}</div>` : ""}`;
  left.appendChild(meta);
  row.appendChild(left);
  if (rightEl) {
    const right = document.createElement("div");
    right.className = "s-row-right";
    if (Array.isArray(rightEl)) rightEl.forEach((el) => right.appendChild(el));
    else {
      right.appendChild(rightEl);
      if (rightEl.classList && (rightEl.classList.contains("switch") || rightEl.classList.contains("s-pill"))) {
        row.classList.add("s-row-inline");
      }
    }
    row.appendChild(right);
  }
  return row;
}

function makeSwitch(checked, onChange) {
  const sw = document.createElement("label");
  sw.className = "switch";
  const inp = document.createElement("input");
  inp.type = "checkbox";
  inp.checked = !!checked;
  inp.addEventListener("change", () => onChange(inp.checked));
  const trk = document.createElement("span");
  trk.className = "switch-track";
  sw.append(inp, trk);
  return sw;
}

function renderSettingsView(container) {
  container.innerHTML = "";
  const isMobile = window.innerWidth <= 960;
  const q = (state.settingsSearch || "").trim().toLowerCase();

  // ---- Mobile Spotify-style Settings Hub (in Vyra Liquid Glass aesthetic) ----
  if (isMobile && !state.settingsMobilePage) {
    const hub = document.createElement("div");
    hub.className = "m-settings-hub";

    // Top bar: Back arrow | "Ustawienia" | Search icon
    const topbar = document.createElement("div");
    topbar.className = "m-settings-topbar";
    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "m-settings-icon-btn";
    backBtn.setAttribute("aria-label", "Wróć");
    backBtn.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>`;
    backBtn.addEventListener("click", () => actions.setView(state.prevView || "home"));

    const titleEl = document.createElement("div");
    titleEl.className = "m-settings-topbar-title";
    titleEl.textContent = "Ustawienia";

    const searchBtn = document.createElement("button");
    searchBtn.type = "button";
    searchBtn.className = "m-settings-icon-btn" + (state.settingsMobileSearchOpen ? " active" : "");
    searchBtn.setAttribute("aria-label", "Szukaj w ustawieniach");
    searchBtn.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#icon-search"/></svg>`;
    searchBtn.addEventListener("click", () => {
      state.settingsMobileSearchOpen = !state.settingsMobileSearchOpen;
      if (!state.settingsMobileSearchOpen) state.settingsSearch = "";
      rerender();
      if (state.settingsMobileSearchOpen) {
        setTimeout(() => {
          const inp = container.querySelector(".m-settings-search-input");
          if (inp) inp.focus();
        }, 40);
      }
    });
    topbar.append(backBtn, titleEl, searchBtn);
    hub.appendChild(topbar);

    if (state.settingsMobileSearchOpen || q) {
      const sBox = document.createElement("div");
      sBox.className = "m-settings-search-box";
      sBox.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#icon-search"/></svg>`;
      const sInp = document.createElement("input");
      sInp.type = "text";
      sInp.className = "m-settings-search-input";
      sInp.placeholder = "Szukaj ustawień…";
      sInp.value = state.settingsSearch || "";
      sInp.addEventListener("input", () => {
        state.settingsSearch = sInp.value;
        rerender();
        const nextInp = container.querySelector(".m-settings-search-input");
        if (nextInp) {
          nextInp.focus();
          nextInp.setSelectionRange(nextInp.value.length, nextInp.value.length);
        }
      });
      sBox.appendChild(sInp);
      hub.appendChild(sBox);
    }

    // Account summary pill at top (like Spotify profile header, styled for Vyra)
    if (!q) {
      const accRow = document.createElement("button");
      accRow.type = "button";
      accRow.className = "m-settings-account-card";
      if (state.user) {
        const u = state.user;
        const initials = (u.displayName || u.username || "V").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
        const ownerFlag = isOwnerUser(u);
        accRow.innerHTML = `
          <div class="m-settings-acc-avatar" style="background:${u.avatar ? `url('${u.avatar}') center/cover` : (u.avatarColor || PROFILE_AVATAR_COLORS[0])}">${u.avatar ? "" : escapeHtml(initials)}</div>
          <div class="m-settings-acc-info">
            <div class="m-settings-acc-name">${escapeHtml(u.displayName || u.username)} ${ownerFlag ? `<span class="owner-badge" style="font-size:10px;padding:2px 6px">OWNER</span>` : ""}</div>
            <div class="m-settings-acc-sub">@${escapeHtml(u.username || "vyra")} • Wyświetl profil</div>
          </div>
          <svg class="m-settings-chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`;
        accRow.addEventListener("click", () => {
          state.settingsTab = "account";
          state.settingsMobilePage = "account";
          rerender();
          window.scrollTo(0, 0);
        });
      } else {
        accRow.innerHTML = `
          <div class="m-settings-acc-avatar" style="background:rgba(255,255,255,0.08)"><svg class="icon" aria-hidden="true"><use href="#icon-user"/></svg></div>
          <div class="m-settings-acc-info">
            <div class="m-settings-acc-name">Konto Vyra</div>
            <div class="m-settings-acc-sub">Zaloguj się lub przenieś bibliotekę z PC</div>
          </div>
          <span class="m-settings-acc-cta">Zaloguj</span>`;
        accRow.addEventListener("click", () => openAuthModal("login", accRow));
      }
      hub.appendChild(accRow);
    }

    // Flat Spotify-like vertical menu list (clean icon + title + dot-separated subtitle)
    const list = document.createElement("div");
    list.className = "m-settings-list";
    const allItems = SETTINGS_NAV.flatMap((g) => g.items).filter((it) => {
      if (it.id === "shortcuts") return false;
      return !q || it.label.toLowerCase().includes(q) || (it.desc || "").toLowerCase().includes(q) || it.keywords.includes(q);
    });

    if (!allItems.length) {
      const empty = document.createElement("div");
      empty.className = "m-settings-empty";
      empty.textContent = "Nie znaleziono pasujących ustawień.";
      list.appendChild(empty);
    } else {
      allItems.forEach((it) => {
        const rowBtn = document.createElement("button");
        rowBtn.type = "button";
        rowBtn.className = "m-settings-item";
        rowBtn.innerHTML = `
          <div class="m-settings-ico"><svg class="icon" aria-hidden="true"><use href="#${it.icon}"/></svg></div>
          <div class="m-settings-texts">
            <div class="m-settings-title">${escapeHtml(it.label)}</div>
            <div class="m-settings-sub">${escapeHtml(it.desc || "")}</div>
          </div>
          <svg class="m-settings-chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`;
        rowBtn.addEventListener("click", () => {
          state.settingsTab = it.id;
          state.settingsMobilePage = it.id;
          rerender();
          window.scrollTo(0, 0);
        });
        list.appendChild(rowBtn);
      });
    }
    hub.appendChild(list);

    // Bottom centered pill button (Wyloguj / Zaloguj się — like Spotify)
    const footer = document.createElement("div");
    footer.className = "m-settings-footer";
    const authPill = document.createElement("button");
    authPill.type = "button";
    authPill.className = "m-settings-logout-pill";
    if (state.user) {
      authPill.textContent = "Wyloguj";
      authPill.addEventListener("click", async () => {
        const res = await guarded(() => api.authLogout(), "Nie udało się wylogować");
        if (res) handleLogoutComplete(res);
      });
    } else {
      authPill.textContent = "Zaloguj się";
      authPill.addEventListener("click", () => openAuthModal("login", authPill));
    }
    footer.appendChild(authPill);
    hub.appendChild(footer);

    container.appendChild(hub);
    return;
  }

  const shell = document.createElement("div");
  shell.className = "settings-shell" + (isMobile ? " m-settings-subpage" : "");

  // Left Sidebar (desktop only; hidden on mobile subpage)
  const sidebar = document.createElement("aside");
  sidebar.className = "settings-sidebar";
  const searchWrap = document.createElement("div");
  searchWrap.className = "settings-search-wrap";
  searchWrap.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#icon-search"/></svg>`;
  const searchInput = document.createElement("input");
  searchInput.type = "text";
  searchInput.className = "settings-search-input";
  searchInput.placeholder = "Szukaj w ustawieniach...";
  searchInput.value = state.settingsSearch || "";
  searchInput.addEventListener("input", () => {
    state.settingsSearch = searchInput.value;
    rerender();
  });
  searchWrap.appendChild(searchInput);
  sidebar.appendChild(searchWrap);

  let activeTab = (isMobile ? state.settingsMobilePage : state.settingsTab) || "playback";
  if (isMobile && activeTab === "shortcuts") {
    activeTab = "playback";
    state.settingsTab = "playback";
    state.settingsMobilePage = "playback";
  }

  SETTINGS_NAV.forEach((grp) => {
    const matches = grp.items.filter((it) => {
      if (isMobile && it.id === "shortcuts") return false;
      return !q || it.label.toLowerCase().includes(q) || it.keywords.includes(q);
    });
    if (!matches.length) return;
    const gEl = document.createElement("div");
    gEl.className = "settings-nav-group";
    gEl.textContent = grp.group;
    sidebar.appendChild(gEl);
    matches.forEach((it) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "settings-nav-btn" + (activeTab === it.id ? " active" : "");
      btn.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#${it.icon}"/></svg><span>${escapeHtml(it.label)}</span>`;
      btn.addEventListener("click", () => {
        state.settingsTab = it.id;
        rerender();
      });
      sidebar.appendChild(btn);
    });
  });

  // Right Content Pane
  const pane = document.createElement("div");
  pane.className = "settings-pane";

  if (isMobile) {
    const navMeta = SETTINGS_NAV.flatMap((g) => g.items).find((x) => x.id === activeTab);
    const subTop = document.createElement("div");
    subTop.className = "m-settings-topbar m-settings-sub-topbar";
    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "m-settings-icon-btn";
    backBtn.setAttribute("aria-label", "Wróć do ustawień");
    backBtn.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>`;
    backBtn.addEventListener("click", () => {
      state.settingsMobilePage = null;
      rerender();
      window.scrollTo(0, 0);
    });
    const subTitle = document.createElement("div");
    subTitle.className = "m-settings-topbar-title";
    subTitle.textContent = navMeta ? navMeta.label : "Ustawienia";
    const spacer = document.createElement("div");
    spacer.style.width = "40px";
    subTop.append(backBtn, subTitle, spacer);
    pane.appendChild(subTop);
  }

  const addPaneHeader = (title, sub) => {
    if (isMobile) return;
    const head = document.createElement("div");
    head.className = "settings-pane-head";
    head.innerHTML = `<div><h1 class="settings-pane-title">${escapeHtml(title)}</h1><p class="settings-pane-sub">${escapeHtml(sub)}</p></div>`;
    const closeBtn = document.createElement("button");
    closeBtn.className = "icon-btn";
    closeBtn.title = "Zamknij ustawienia";
    closeBtn.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#icon-close"/></svg>`;
    closeBtn.addEventListener("click", () => actions.setView(state.prevView || "home"));
    head.appendChild(closeBtn);
    pane.appendChild(head);
  };

  if (activeTab === "account") {
    addPaneHeader("Konto i Profil", "Zarządzaj swoim kontem Vyra, profilem, awatarem i danymi.");
    if (!state.user) {
      const card = document.createElement("div");
      card.className = "s-card";
      const acts = document.createElement("div");
      acts.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
      const b1 = document.createElement("button");
      b1.className = "btn primary";
      b1.textContent = "Zaloguj się";
      b1.addEventListener("click", () => openAuthModal("login", b1));
      const b2 = document.createElement("button");
      b2.className = "btn";
      b2.textContent = "Załóż konto";
      b2.addEventListener("click", () => openAuthModal("register", b2));
      const b3 = document.createElement("button");
      b3.className = "btn";
      b3.textContent = "Google";
      b3.addEventListener("click", () => openAuthModal("google", b3));
      acts.append(b1, b2, b3);
      card.appendChild(makeSettingRow({
        iconId: "icon-user",
        title: "Nie jesteś zalogowany",
        desc: "Twoja biblioteka jest wyczyszczona do zera. Zaloguj się, aby odzyskać swoje playlisty, ulubione i ustawienia.",
        rightEl: acts,
      }));
      pane.appendChild(card);
    } else {
      const u = state.user;
      const initials = (u.displayName || u.username || "V").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
      const totalPlays = Object.values(state.playCounts || {}).reduce((a, b) => a + (Number(b) || 0), 0);

      const bannerCard = document.createElement("div");
      bannerCard.className = "profile-banner-card";
      const bTop = document.createElement("div");
      bTop.className = "profile-banner-top-lg";
      bTop.style.background = u.bannerColor || PROFILE_BANNER_COLORS[0];
      const bBody = document.createElement("div");
      bBody.className = "profile-banner-body";
      const avEl = document.createElement("div");
      const ownerFlag = isOwnerUser(u);
      avEl.className = "profile-avatar-xl" + (ownerFlag ? " owner-avatar-ring" : "");
      avEl.style.background = u.avatarColor || PROFILE_AVATAR_COLORS[0];
      if (u.avatar) avEl.style.backgroundImage = `url("${u.avatar}")`;
      else avEl.textContent = initials;

      const meta = document.createElement("div");
      meta.className = "profile-meta-head";
      meta.innerHTML = `
        <div class="profile-display-name">${escapeHtml(u.displayName || u.username)} ${ownerFlag ? `<span class="owner-badge">♛ OWNER</span>` : ""} <span class="badge">${u.provider === "google" ? "Google" : "Konto Vyra"}</span></div>
        <div class="profile-handle">@${escapeHtml(u.username)} · ${escapeHtml(u.email)}</div>
        ${u.bio ? `<div class="profile-bio-quote">${escapeHtml(u.bio)}</div>` : ""}
        <div class="profile-badges-row">
          ${u.status ? `<span class="artist-stat-pill">● ${escapeHtml(u.status)}</span>` : ""}
          ${u.favoriteGenre ? `<span class="artist-stat-pill">♪ ${escapeHtml(u.favoriteGenre)}</span>` : ""}
        </div>`;

      const logoutBtn = document.createElement("button");
      logoutBtn.className = "btn danger";
      logoutBtn.textContent = "Wyloguj się";
      logoutBtn.addEventListener("click", async () => {
        const res = await guarded(() => api.authLogout(), "Nie udało się wylogować");
        if (res) handleLogoutComplete(res);
      });
      bBody.append(avEl, meta, logoutBtn);

      const statsGrid = document.createElement("div");
      statsGrid.className = "profile-stat-cards";
      statsGrid.innerHTML = `
        <div class="profile-stat-box"><div class="profile-stat-num">${state.tracks.length}</div><div class="profile-stat-lbl">Utworów w bibliotece</div></div>
        <div class="profile-stat-box"><div class="profile-stat-num">${state.playlists.length}</div><div class="profile-stat-lbl">Playlist</div></div>
        <div class="profile-stat-box"><div class="profile-stat-num">${state.favorites.length}</div><div class="profile-stat-lbl">Ulubionych</div></div>
        <div class="profile-stat-box"><div class="profile-stat-num">${totalPlays}</div><div class="profile-stat-lbl">Odsłuchań</div></div>`;

      bannerCard.append(bTop, bBody, statsGrid);
      pane.appendChild(bannerCard);

      // Dedicated "O mnie" card right below the profile banner
      const aboutMeCard = document.createElement("div");
      aboutMeCard.className = "profile-about-card";
      aboutMeCard.innerHTML = `
        <div class="profile-about-head">
          <span class="profile-about-title">O mnie</span>
          <button type="button" id="btn-jump-edit-bio" class="btn" style="height:28px;padding:0 12px;font-size:12px">Edytuj opis</button>
        </div>
        <div class="profile-about-text">${u.bio ? escapeHtml(u.bio) : `<span style="color:var(--muted)">Nie dodałeś jeszcze opisu o sobie. Napisz kilka słów o swoim klimacie muzycznym poniżej.</span>`}</div>
        <div class="profile-about-tags">
          <span class="profile-about-tag">👤 @${escapeHtml(u.username || "vyra")}</span>
          ${u.favoriteGenre ? `<span class="profile-about-tag">🎵 Ulubiony gatunek: ${escapeHtml(u.favoriteGenre)}</span>` : ""}
          ${u.status ? `<span class="profile-about-tag">✨ Status: ${escapeHtml(u.status)}</span>` : ""}
          ${ownerFlag ? `<span class="profile-about-tag" style="color:var(--accent);border-color:color-mix(in srgb,var(--accent) 40%,transparent)">♛ Właściciel Vyry</span>` : ""}
        </div>`;
      $("#btn-jump-edit-bio", aboutMeCard).addEventListener("click", () => {
        const bioEl = $("#prof-bio", pane);
        if (bioEl) { bioEl.scrollIntoView({ behavior: "smooth", block: "center" }); bioEl.focus(); }
      });
      pane.appendChild(aboutMeCard);

      // ---- Listening Statistics Dashboard ----
      const st = state.listeningStats || {};
      const totalSec = Number(st.totalSeconds) || 0;
      const fmtDur = (sec) => {
        const mins = Math.floor(Math.max(0, sec) / 60);
        if (mins < 60) return `${mins} min`;
        const h = Math.floor(mins / 60);
        const rem = mins % 60;
        return rem ? `${h} godz. ${rem} min` : `${h} godz.`;
      };
      const todayKey = new Date().toISOString().slice(0, 10);
      const dailyMap = st.dailySeconds || {};
      const todayMin = Math.round((Number(dailyMap[todayKey]) || 0) / 60);
      const streak = Number(st.streakDays) || 0;
      const hrsArr = Array.isArray(st.hourlySeconds) && st.hourlySeconds.length === 24 ? st.hourlySeconds : new Array(24).fill(0);
      let peakHour = -1, peakVal = 0;
      hrsArr.forEach((v, idx) => { if (v > peakVal) { peakVal = v; peakHour = idx; } });
      const peakLabel = peakHour < 0 ? "Brak danych"
        : peakHour < 6 ? `Noc (${peakHour}:00)`
        : peakHour < 12 ? `Poranek (${peakHour}:00)`
        : peakHour < 18 ? `Popołudnie (${peakHour}:00)`
        : `Wieczór (${peakHour}:00)`;
      const artistEntries = Object.entries(st.artistSeconds || {}).sort((a, b) => b[1] - a[1]);
      const topTrackEntries = Object.entries(state.playCounts || {})
        .map(([tid, cnt]) => ({ track: trackMap.get(tid), count: Number(cnt) || 0, sec: Number((st.trackSeconds || {})[tid]) || 0 }))
        .filter((x) => x.track && x.count > 0)
        .sort((a, b) => (b.sec || b.count * 180) - (a.sec || a.count * 180))
        .slice(0, 5);

      const gStats = document.createElement("div");
      gStats.className = "s-group-head";
      gStats.innerHTML = `<span class="s-group-title">Statystyki słuchania</span><span class="badge" style="color:var(--accent);background:var(--tint)">Na żywo</span>`;
      pane.appendChild(gStats);

      const kpiGrid = document.createElement("div");
      kpiGrid.className = "stats-section-grid";
      kpiGrid.innerHTML = `
        <div class="stat-kpi-card" style="--kpi-color:#34d399">
          <div class="stat-kpi-val">${escapeHtml(fmtDur(totalSec))}</div>
          <div class="stat-kpi-lbl">Łączny czas słuchania</div>
          <div class="stat-kpi-sub">${Math.round(totalSec / 60)} min łącznie</div>
        </div>
        <div class="stat-kpi-card" style="--kpi-color:#38bdf8">
          <div class="stat-kpi-val">${todayMin} min</div>
          <div class="stat-kpi-lbl">Przesłuchane dzisiaj</div>
          <div class="stat-kpi-sub">${totalPlays} odtworzeń ogółem</div>
        </div>
        <div class="stat-kpi-card" style="--kpi-color:#fbbf24">
          <div class="stat-kpi-val">${streak} ${streak === 1 ? "dzień" : "dni"}</div>
          <div class="stat-kpi-lbl">Seria słuchania</div>
          <div class="stat-kpi-sub">${streak > 0 ? "Świetny rytm!" : "Włącz utwór, aby zacząć"}</div>
        </div>
        <div class="stat-kpi-card" style="--kpi-color:#a78bfa">
          <div class="stat-kpi-val" style="font-size:18px">${escapeHtml(peakLabel)}</div>
          <div class="stat-kpi-lbl">Ulubiona pora dnia</div>
          <div class="stat-kpi-sub">${artistEntries.length} słuchanych artystów</div>
        </div>`;
      pane.appendChild(kpiGrid);

      const chartsRow = document.createElement("div");
      chartsRow.className = "stats-charts-row";

      // 7-day bar chart
      const dayCard = document.createElement("div");
      dayCard.className = "stats-card";
      const dayNames = ["Nd", "Pn", "Wt", "Śr", "Cz", "Pt", "So"];
      const last7 = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = d.toISOString().slice(0, 10);
        const mins = Math.round((Number(dailyMap[key]) || 0) / 60);
        last7.push({ label: dayNames[d.getDay()], mins, isToday: i === 0 });
      }
      const maxMin = Math.max(10, ...last7.map((x) => x.mins));
      const weekTotal = last7.reduce((s, x) => s + x.mins, 0);
      dayCard.innerHTML = `
        <div class="stats-card-head">
          <div class="stats-card-title">Ostatnie 7 dni</div>
          <div class="stats-card-sub">${weekTotal} min w tym tygodniu</div>
        </div>
        <div class="stats-bars">
          ${last7.map((d) => {
            const pct = Math.max(5, Math.round((d.mins / maxMin) * 100));
            return `<div class="stats-bar-col" title="${d.label}: ${d.mins} min">
              <div class="stats-bar-val">${d.mins > 0 ? d.mins + "m" : ""}</div>
              <div class="stats-bar-track"><div class="stats-bar-fill" style="height:${d.mins > 0 ? pct : 4}%;${d.isToday ? "filter:brightness(1.2)" : ""}"></div></div>
              <div class="stats-bar-day" style="${d.isToday ? "color:var(--accent)" : ""}">${d.label}</div>
            </div>`;
          }).join("")}
        </div>`;

      // Top Artists card
      const artCard = document.createElement("div");
      artCard.className = "stats-card";
      const topArtists = artistEntries.slice(0, 5);
      const maxArtSec = Math.max(1, topArtists[0]?.[1] || 1);
      artCard.innerHTML = `
        <div class="stats-card-head">
          <div class="stats-card-title">Top artyści</div>
          <div class="stats-card-sub">wg czasu słuchania</div>
        </div>`;
      const artList = document.createElement("div");
      artList.className = "stats-top-list";
      if (!topArtists.length) {
        artList.innerHTML = `<div class="view-sub" style="padding:18px 0">Posłuchaj kilku utworów, a pojawią się tu Twoi ulubieni artyści.</div>`;
      } else {
        topArtists.forEach(([name, sec], idx) => {
          const r = document.createElement("div");
          r.className = "stats-top-row";
          r.style.cursor = "pointer";
          const pct = Math.max(8, Math.round((sec / maxArtSec) * 100));
          r.innerHTML = `
            <span class="stats-rank">#${idx + 1}</span>
            <div style="min-width:0">
              <div class="stats-top-name">${escapeHtml(name)}</div>
              <div class="stats-top-bar"><span style="width:${pct}%"></span></div>
            </div>
            <span class="stats-top-meta">${escapeHtml(fmtDur(sec))}</span>`;
          r.addEventListener("click", () => actions.openArtist(name));
          artList.appendChild(r);
        });
      }
      artCard.appendChild(artList);
      chartsRow.append(dayCard, artCard);
      pane.appendChild(chartsRow);

      // Top Tracks card (if any)
      if (topTrackEntries.length) {
        const trCard = document.createElement("div");
        trCard.className = "stats-card";
        trCard.style.marginBottom = "16px";
        trCard.innerHTML = `
          <div class="stats-card-head">
            <div class="stats-card-title">Najczęściej odtwarzane utwory</div>
            <div class="stats-card-sub">Kliknij, aby odtworzyć</div>
          </div>`;
        const trList = document.createElement("div");
        trList.className = "stats-top-list";
        topTrackEntries.forEach((item, idx) => {
          const r = document.createElement("div");
          r.className = "stats-top-row";
          r.style.cursor = "pointer";
          r.innerHTML = `
            <span class="stats-rank">#${idx + 1}</span>
            <div style="min-width:0">
              <div class="stats-top-name">${escapeHtml(item.track.title)} <span style="color:var(--muted);font-weight:500">· ${escapeHtml(cleanDisplayArtist(item.track.artist))}</span></div>
            </div>
            <span class="stats-top-meta">${item.count}×${item.sec >= 60 ? " · " + fmtDur(item.sec) : ""}</span>`;
          r.addEventListener("click", () => actions.playTrack(item.track, topTrackEntries.map((x) => x.track)));
          trList.appendChild(r);
        });
        trCard.appendChild(trList);
        pane.appendChild(trCard);
      }

      // Avatar & Banner customization
      const gVis = document.createElement("div");
      gVis.className = "s-group-head";
      gVis.innerHTML = `<span class="s-group-title">Awatar i baner</span>`;
      pane.appendChild(gVis);

      let draftAvatar = u.avatar || "";
      let draftAvatarColor = u.avatarColor || PROFILE_AVATAR_COLORS[0];
      let draftBannerColor = u.bannerColor || PROFILE_BANNER_COLORS[0];

      const visCard = document.createElement("div");
      visCard.className = "s-card";

      const fileInp = document.createElement("input");
      fileInp.type = "file";
      fileInp.accept = "image/*";
      fileInp.hidden = true;
      fileInp.addEventListener("change", () => {
        const file = fileInp.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          draftAvatar = String(reader.result || "");
          avEl.style.backgroundImage = `url("${draftAvatar}")`;
          avEl.textContent = "";
          showToast("Wybrano nowe zdjęcie — kliknij „Zapisz profil”.", "info", 2200);
        };
        reader.readAsDataURL(file);
      });
      pane.appendChild(fileInp);

      const avBtnRow = document.createElement("div");
      avBtnRow.style.cssText = "display:flex;gap:8px;";
      const upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "btn";
      upBtn.textContent = "Wgraj zdjęcie";
      upBtn.addEventListener("click", () => fileInp.click());
      const clrAvBtn = document.createElement("button");
      clrAvBtn.type = "button";
      clrAvBtn.className = "btn";
      clrAvBtn.textContent = "Usuń zdjęcie";
      clrAvBtn.addEventListener("click", () => {
        draftAvatar = "";
        avEl.style.backgroundImage = "";
        avEl.textContent = initials;
      });
      avBtnRow.append(upBtn, clrAvBtn);
      visCard.appendChild(makeSettingRow({
        iconId: "icon-user",
        title: "Zdjęcie profilowe",
        desc: "Wgraj własny obrazek (PNG/JPG/WebP) albo użyj kolorowych inicjałów.",
        rightEl: avBtnRow,
      }));

      const avSwatches = document.createElement("div");
      avSwatches.className = "swatch-picker-row";
      PROFILE_AVATAR_COLORS.forEach((grad) => {
        const s = document.createElement("button");
        s.type = "button";
        s.className = "swatch-dot-btn" + (draftAvatarColor === grad ? " active" : "");
        s.style.background = grad;
        s.addEventListener("click", () => {
          draftAvatarColor = grad;
          avEl.style.background = grad;
          if (draftAvatar) avEl.style.backgroundImage = `url("${draftAvatar}")`;
          avSwatches.querySelectorAll(".swatch-dot-btn").forEach((x) => x.classList.toggle("active", x === s));
        });
        avSwatches.appendChild(s);
      });
      visCard.appendChild(makeSettingRow({
        title: "Kolor tła awatara",
        desc: "Widoczny, gdy nie masz ustawionego zdjęcia.",
        rightEl: avSwatches,
      }));

      const bnSwatches = document.createElement("div");
      bnSwatches.className = "swatch-picker-row";
      PROFILE_BANNER_COLORS.forEach((grad) => {
        const s = document.createElement("button");
        s.type = "button";
        s.className = "swatch-dot-btn" + (draftBannerColor === grad ? " active" : "");
        s.style.background = grad;
        s.addEventListener("click", () => {
          draftBannerColor = grad;
          bTop.style.background = grad;
          bnSwatches.querySelectorAll(".swatch-dot-btn").forEach((x) => x.classList.toggle("active", x === s));
        });
        bnSwatches.appendChild(s);
      });
      visCard.appendChild(makeSettingRow({
        title: "Kolor banera profilu",
        desc: "Gradient na górze Twojej karty profilu.",
        rightEl: bnSwatches,
      }));
      pane.appendChild(visCard);

      // Profile details form
      const gInfo = document.createElement("div");
      gInfo.className = "s-group-head";
      gInfo.innerHTML = `<span class="s-group-title">Edycja wszystkich danych profilu</span>`;
      pane.appendChild(gInfo);

      const infoCard = document.createElement("div");
      infoCard.className = "s-card";
      const grid = document.createElement("div");
      grid.className = "profile-form-grid";
      grid.innerHTML = `
        <label class="profile-field"><span class="pl-field-label">Nazwa wyświetlana</span><input id="prof-display" class="pl-modal-input" type="text" value="${escapeHtml(u.displayName || "")}"></label>
        <label class="profile-field"><span class="pl-field-label">Nazwa użytkownika (@)</span><input id="prof-user" class="pl-modal-input" type="text" value="${escapeHtml(u.username || "")}"></label>
        <label class="profile-field"><span class="pl-field-label">Adres e-mail</span><input id="prof-email" class="pl-modal-input" type="email" value="${escapeHtml(u.email || "")}"></label>
        <label class="profile-field"><span class="pl-field-label">Status</span><input id="prof-status" class="pl-modal-input" type="text" placeholder="np. Słucham w Vyra" value="${escapeHtml(u.status || "")}"></label>
        <label class="profile-field"><span class="pl-field-label">Ulubiony gatunek</span><input id="prof-genre" class="pl-modal-input" type="text" placeholder="np. Rap, Elektronika, Pop" value="${escapeHtml(u.favoriteGenre || "")}"></label>
        <label class="profile-field full"><span class="pl-field-label">Bio / Opis profilu</span><textarea id="prof-bio" class="profile-textarea" placeholder="Napisz coś o sobie…">${escapeHtml(u.bio || "")}</textarea></label>
        <label class="profile-field"><span class="pl-field-label">Obecne hasło (do zmiany hasła)</span><input id="prof-cur-pw" class="pl-modal-input" type="password" placeholder="Pozostaw puste, jeśli bez zmian"></label>
        <label class="profile-field"><span class="pl-field-label">Nowe hasło</span><input id="prof-new-pw" class="pl-modal-input" type="password" placeholder="Min. 4 znaki"></label>
      `;
      infoCard.appendChild(grid);

      const footRow = document.createElement("div");
      footRow.className = "s-row";
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn danger";
      delBtn.textContent = "Usuń konto";
      delBtn.addEventListener("click", async () => {
        if (!window.confirm("Czy na pewno chcesz trwale usunąć swoje konto Vyra i wszystkie jego dane?")) return;
        const res = await guarded(() => api.authDelete(), "Nie udało się usunąć konta");
        if (res) {
          handleLogoutComplete(res);
          showToast("Konto zostało usunięte.", "info", 2600);
        }
      });
      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "btn primary";
      saveBtn.textContent = "Zapisz profil";
      saveBtn.addEventListener("click", async () => {
        const patch = {
          displayName: $("#prof-display", grid)?.value || "",
          username: $("#prof-user", grid)?.value || "",
          email: $("#prof-email", grid)?.value || "",
          status: $("#prof-status", grid)?.value || "",
          favoriteGenre: $("#prof-genre", grid)?.value || "",
          bio: $("#prof-bio", grid)?.value || "",
          avatar: draftAvatar,
          avatarColor: draftAvatarColor,
          bannerColor: draftBannerColor,
          currentPassword: $("#prof-cur-pw", grid)?.value || "",
          newPassword: $("#prof-new-pw", grid)?.value || "",
        };
        const res = await guarded(() => api.authProfile(patch), "Nie udało się zapisać profilu");
        if (res && res.user) {
          state.user = res.user;
          updateTopAccountPill();
          rerender();
          showToast("Zapisano wszystkie zmiany w profilu.", "success", 2200);
        }
      });
      footRow.append(delBtn, saveBtn);
      infoCard.appendChild(footRow);
      pane.appendChild(infoCard);
    }
  } else if (activeTab === "import") {
    addPaneHeader("Importuj playlisty", "Przenieś swoje playlisty ze Spotify, YouTube Music, SoundCloud, Apple Music, Deezer, Tidal lub pliku — automatycznie z okładkami.");

    const stepsBar = document.createElement("div");
    stepsBar.className = "import-steps-bar";
    stepsBar.style.marginBottom = "14px";
    stepsBar.innerHTML = `
      <div class="import-step"><span class="import-step-num">1</span><span>Wybierz serwis źródłowy</span></div>
      <div class="import-step"><span class="import-step-num">2</span><span>Wklej link do publicznej playlisty</span></div>
      <div class="import-step"><span class="import-step-num">3</span><span>Vyra pobierze utwory i okładki</span></div>`;
    pane.appendChild(stepsBar);

    const srcGrid = document.createElement("div");
    srcGrid.className = "import-sources-grid";
    const activeSrcId = state.importSource || "spotify";
    const activeSrc = IMPORT_SOURCES.find((x) => x.id === activeSrcId) || IMPORT_SOURCES[0];

    IMPORT_SOURCES.forEach((src) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "import-source-card" + (src.id === activeSrc.id ? " active" : "");
      card.innerHTML = `<span class="import-source-icon" style="background:${src.color}">${src.svg}</span><span>${escapeHtml(src.name)}</span>`;
      card.addEventListener("click", () => {
        state.importSource = src.id;
        state.importStatus = null;
        rerender();
      });
      srcGrid.appendChild(card);
    });
    pane.appendChild(srcGrid);

    const panel = document.createElement("div");
    panel.className = "import-panel-card";
    panel.innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;">
        <span class="import-source-icon" style="width:36px;height:36px;border-radius:10px;background:${activeSrc.color}">${activeSrc.svg}</span>
        <div>
          <div class="s-row-title">Import z ${escapeHtml(activeSrc.name)}</div>
          <div class="s-row-desc">${escapeHtml(activeSrc.hint)}</div>
        </div>
      </div>`;

    const nameLabel = document.createElement("label");
    nameLabel.className = "profile-field";
    nameLabel.innerHTML = `<span class="pl-field-label">Nazwa nowej playlisty (opcjonalnie)</span>`;
    const nameInp = document.createElement("input");
    nameInp.type = "text";
    nameInp.className = "pl-modal-input";
    nameInp.placeholder = "Zostaw puste, aby pobrać oryginalną nazwę…";
    nameLabel.appendChild(nameInp);
    panel.appendChild(nameLabel);

    let urlInp = null;
    let textArea = null;
    if (activeSrc.id === "file") {
      const fRow = document.createElement("div");
      fRow.style.cssText = "display:flex;gap:8px;align-items:center;";
      const fInp = document.createElement("input");
      fInp.type = "file";
      fInp.accept = ".m3u,.m3u8,.csv,.txt,.pls";
      fInp.hidden = true;
      const fBtn = document.createElement("button");
      fBtn.type = "button";
      fBtn.className = "btn";
      fBtn.textContent = "Wczytaj plik (.m3u / .csv / .txt)";
      fBtn.addEventListener("click", () => fInp.click());
      fRow.append(fBtn, fInp);
      panel.appendChild(fRow);

      textArea = document.createElement("textarea");
      textArea.className = "profile-textarea";
      textArea.style.minHeight = "120px";
      textArea.placeholder = activeSrc.placeholder;
      fInp.addEventListener("change", () => {
        const f = fInp.files?.[0];
        if (!f) return;
        if (!nameInp.value) nameInp.value = f.name.replace(/\.[^.]+$/, "");
        const rd = new FileReader();
        rd.onload = () => { textArea.value = String(rd.result || ""); };
        rd.readAsText(f);
      });
      panel.appendChild(textArea);
    } else {
      const uLabel = document.createElement("label");
      uLabel.className = "profile-field";
      uLabel.innerHTML = `<span class="pl-field-label">Link do playlisty (${escapeHtml(activeSrc.name)})</span>`;
      const uRow = document.createElement("div");
      uRow.className = "import-input-row";
      urlInp = document.createElement("input");
      urlInp.type = "url";
      urlInp.className = "pl-modal-input";
      urlInp.placeholder = activeSrc.placeholder;
      const pasteBtn = document.createElement("button");
      pasteBtn.type = "button";
      pasteBtn.className = "btn";
      pasteBtn.textContent = "Wklej ze schowka";
      pasteBtn.addEventListener("click", async () => {
        try {
          const txt = await navigator.clipboard.readText();
          if (txt) {
            urlInp.value = txt.trim();
            showToast("Wklejono link ze schowka.", "success", 1600);
          } else {
            showToast("Schowek jest pusty.", "info", 1600);
          }
        } catch {
          showToast("Użyj Ctrl+V, aby wkleić link.", "info", 1800);
          urlInp.focus();
        }
      });
      uRow.append(urlInp, pasteBtn);
      uLabel.appendChild(uRow);
      panel.appendChild(uLabel);
    }

    if (state.importStatus) {
      const stBox = document.createElement("div");
      stBox.className = "import-status-box " + (state.importStatus.type || "");
      stBox.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;";
      const stTxt = document.createElement("span");
      stTxt.textContent = state.importStatus.text;
      stBox.appendChild(stTxt);
      if (state.importStatus.playlistId) {
        const openPlBtn = document.createElement("button");
        openPlBtn.type = "button";
        openPlBtn.className = "btn primary";
        openPlBtn.style.height = "30px";
        openPlBtn.textContent = "Otwórz playlistę →";
        openPlBtn.addEventListener("click", () => actions.setView("playlists", { playlistId: state.importStatus.playlistId }));
        stBox.appendChild(openPlBtn);
      }
      panel.appendChild(stBox);
    }

    const actRow = document.createElement("div");
    actRow.style.cssText = "display:flex;justify-content:flex-end;gap:10px;align-items:center;";
    const goBtn = document.createElement("button");
    goBtn.type = "button";
    goBtn.className = "btn primary";
    goBtn.disabled = !!state.importBusy;
    goBtn.textContent = state.importBusy ? "Importowanie utworów…" : `Importuj z ${activeSrc.name}`;
    goBtn.addEventListener("click", async () => {
      if (!state.user) {
        openAuthModal("login", goBtn);
        showToast("Zaloguj się, aby zapisać zaimportowaną playlistę.", "info", 2400);
        return;
      }
      const payload = {
        source: activeSrc.id,
        url: urlInp ? urlInp.value.trim() : "",
        text: textArea ? textArea.value.trim() : "",
        name: nameInp.value.trim(),
      };
      if (!payload.url && !payload.text) {
        showToast("Wklej link do playlisty lub listę utworów.", "error", 2200);
        return;
      }
      state.importBusy = true;
      state.importStatus = { type: "", text: `Pobieranie i dopasowywanie utworów z ${activeSrc.name}… to może potrwać kilkanaście sekund.` };
      rerender();
      try {
        const res = await api.playlistsImport(payload);
        if (Array.isArray(res.playlists)) state.playlists = res.playlists;
        if (Array.isArray(res.tracks)) {
          state.tracks = res.tracks;
          trackMap = new Map(res.tracks.map((t) => [t.id, t]));
        }
        if (res.listeningStats) state.listeningStats = { ...state.listeningStats, ...res.listeningStats };
        state.importStatus = {
          type: "ok",
          playlistId: res.playlist?.id || "",
          text: `Gotowe! Zaimportowano ${res.importedCount || 0} utw. do playlisty „${res.playlist?.name || "Import"}”.${res.note ? " " + res.note : ""}`,
        };
        showToast(`Zaimportowano ${res.importedCount || 0} utworów!`, "success", 3200);
      } catch (err) {
        state.importStatus = { type: "err", text: err?.message || "Nie udało się zaimportować playlisty." };
      } finally {
        state.importBusy = false;
        rerender();
      }
    });
    actRow.appendChild(goBtn);
    panel.appendChild(actRow);
    pane.appendChild(panel);

    // Recent Imports History
    const impHist = state.listeningStats?.importHistory || [];
    if (impHist.length) {
      const gHist = document.createElement("div");
      gHist.className = "s-group-head";
      gHist.style.marginTop = "18px";
      gHist.innerHTML = `<span class="s-group-title">Ostatnie importy</span>`;
      pane.appendChild(gHist);
      const hList = document.createElement("div");
      hList.className = "import-history-list";
      impHist.slice(0, 6).forEach((item) => {
        const row = document.createElement("div");
        row.className = "import-history-row";
        const dt = item.ts ? new Date(item.ts * 1000).toLocaleDateString("pl-PL") : "";
        row.innerHTML = `
          <div>
            <div class="s-row-title">${escapeHtml(item.name || "Import")}</div>
            <div class="s-row-desc">${escapeHtml(item.sourceLabel || item.source || "Online")} · ${item.count || 0} utworów${dt ? " · " + dt : ""}</div>
          </div>`;
        if (item.playlistId && state.playlists.some((p) => p.id === item.playlistId)) {
          const ob = document.createElement("button");
          ob.type = "button";
          ob.className = "btn";
          ob.textContent = "Otwórz";
          ob.addEventListener("click", () => actions.setView("playlists", { playlistId: item.playlistId }));
          row.appendChild(ob);
        }
        hList.appendChild(row);
      });
      pane.appendChild(hList);
    }
  } else if (activeTab === "playback") {
    addPaneHeader("Odtwarzanie", "Korektor dźwięku, tryb kolejki i zachowanie odtwarzacza.");
    const dHead = document.createElement("div");
    dHead.className = "s-group-head";
    dHead.innerHTML = `<span class="s-group-title">Dźwięk</span>`;
    pane.appendChild(dHead);
    const eqCard = document.createElement("div");
    eqCard.className = "s-card";
    const openEqBtn = document.createElement("button");
    openEqBtn.className = "btn";
    openEqBtn.textContent = "Otwórz Equalizer";
    openEqBtn.addEventListener("click", () => toggleEqPanel(true));
    eqCard.appendChild(makeSettingRow({
      iconId: "icon-eq",
      title: "Equalizer 10-pasmowy",
      desc: `Aktywny preset: ${engine.eqPreset || "Flat"}. Włącza lub omija korektor dźwięku.`,
      rightEl: [openEqBtn, makeSwitch(engine.eqEnabled, (v) => { engine.setEqEnabled(v); updateSettings({ eqEnabled: v }); })],
    }));
    const qualSeg = document.createElement("div");
    qualSeg.className = "s-seg";
    const curQual = state.settings.audioQuality || "high";
    [["low", "Oszczędna"], ["medium", "Średnia"], ["high", "Wysoka"]].forEach(([qVal, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "s-seg-btn" + (curQual === qVal ? " active" : "");
      b.textContent = label;
      b.addEventListener("click", () => { updateSettings({ audioQuality: qVal }); rerender(); showToast(`Jakość strumienia: ${label}`, "info", 1600); });
      qualSeg.appendChild(b);
    });
    eqCard.appendChild(makeSettingRow({
      iconId: "icon-play",
      title: "Jakość strumienia online",
      desc: "Wybierz bitrate podczas odtwarzania z YouTube Music i SoundCloud.",
      rightEl: qualSeg,
    }));
    eqCard.appendChild(makeSettingRow({
      iconId: "icon-eq",
      title: "Normalizacja i ochrona przed przesterem",
      desc: "Wyrównuje głośność utworów i zapobiega trzeszczeniu przy wysokim poziomie głośności.",
      rightEl: makeSwitch(state.settings.normalizeAudio !== false, (v) => { updateSettings({ normalizeAudio: v }); applySettingsToEngine(); }),
    }));
    pane.appendChild(eqCard);

    const qHead = document.createElement("div");
    qHead.className = "s-group-head";
    qHead.innerHTML = `<span class="s-group-title">Kolejka i sterowanie</span>`;
    pane.appendChild(qHead);
    const qCard = document.createElement("div");
    qCard.className = "s-card";
    qCard.appendChild(makeSettingRow({
      iconId: "icon-shuffle",
      title: "Odtwarzanie losowe",
      desc: "Miesza kolejność kolejnych utworów w kolejce.",
      rightEl: makeSwitch(engine.shuffle, () => { engine.toggleShuffle(); rerender(); }),
    }));
    const repSeg = document.createElement("div");
    repSeg.className = "s-seg";
    [["off", "Wył."], ["all", "Wszystko"], ["one", "Utwór"]].forEach(([mode, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "s-seg-btn" + (engine.repeat === mode ? " active" : "");
      b.textContent = label;
      b.addEventListener("click", () => { engine.setRepeat(mode); updateSettings({ repeat: mode }); rerender(); });
      repSeg.appendChild(b);
    });
    qCard.appendChild(makeSettingRow({
      iconId: "icon-repeat",
      title: "Powtarzanie",
      desc: "Wybierz zachowanie po zakończeniu kolejki lub utworu.",
      rightEl: repSeg,
    }));
    const skipSeg = document.createElement("div");
    skipSeg.className = "s-seg";
    const curSkip = Number(state.settings.skipSeconds) || 5;
    [5, 10, 15].forEach((sec) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "s-seg-btn" + (curSkip === sec ? " active" : "");
      b.textContent = `${sec} s`;
      b.addEventListener("click", () => { updateSettings({ skipSeconds: sec }); rerender(); });
      skipSeg.appendChild(b);
    });
    qCard.appendChild(makeSettingRow({
      iconId: "icon-play",
      title: "Krok przewijania strzałkami",
      desc: "Ile sekund przesuwa utwór naciśnięcie klawiszy ← oraz →.",
      rightEl: skipSeg,
    }));
    qCard.appendChild(makeSettingRow({
      iconId: "icon-lyrics",
      title: "Automatycznie otwieraj tekst",
      desc: "Pokazuje panel tekstu piosenki po uruchomieniu nowego utworu.",
      rightEl: makeSwitch(!!state.settings.autoLyrics, (v) => { updateSettings({ autoLyrics: v }); }),
    }));
    pane.appendChild(qCard);
  } else if (activeTab === "appearance") {
    addPaneHeader("Wygląd", "Dostosuj paletę kolorów i styl pływającego tła.");

    const curTheme = state.settings.theme === "liner" ? "vyra" : (state.settings.theme || "vyra");
    const curThemeObj = THEMES.find((x) => x.id === curTheme) || THEMES[0];

    const preview = document.createElement("div");
    preview.className = "appearance-preview-card";
    preview.innerHTML = `
      <div>
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--accent)">Podgląd na żywo</div>
        <div style="font-size:18px;font-weight:780;color:#fff;margin-top:3px">${escapeHtml(curThemeObj.name)} · Plus Jakarta Sans</div>
        <div style="font-size:12px;color:var(--muted);margin-top:2px">Złączony czarny pasek · Pływające tło · Czysty czarny odtwarzacz</div>
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        <span class="badge" style="color:var(--accent);background:var(--tint);padding:5px 10px">Akcent</span>
        <span class="btn primary" style="pointer-events:none;height:34px;padding:0 16px;display:inline-flex;align-items:center;justify-content:center">Przycisk</span>
      </div>`;
    pane.appendChild(preview);

    const g1 = document.createElement("div");
    g1.className = "s-group-head";
    g1.innerHTML = `<span class="s-group-title">Motyw kolorystyczny</span>`;
    pane.appendChild(g1);
    const tCard = document.createElement("div");
    tCard.className = "s-card";
    const tGrid = document.createElement("div");
    tGrid.className = "theme-grid";
    THEMES.forEach((th) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "theme-card" + (curTheme === th.id ? " active" : "");
      btn.innerHTML = `<span class="theme-swatch" style="background:${th.accent};border:3px solid ${th.bg}"></span><span>${escapeHtml(th.name)}</span>`;
      btn.addEventListener("click", () => {
        updateSettings({ theme: th.id, accentColor: th.accent });
        applySettingsToUi();
        rerender();
        showToast(`Motyw zmieniony: ${th.name}`, "success", 1800);
      });
      tGrid.appendChild(btn);
    });
    tCard.appendChild(tGrid);
    pane.appendChild(tCard);

    const g2 = document.createElement("div");
    g2.className = "s-group-head";
    g2.innerHTML = `<span class="s-group-title">Efekty wizualne</span>`;
    pane.appendChild(g2);
    const bgCard = document.createElement("div");
    bgCard.className = "s-card";
    const anyVisualOn = (state.settings.ambientBackdrop !== false) || !state.settings.reduceMotion || (state.settings.cover3d !== false);
    bgCard.appendChild(makeSettingRow({
      iconId: "icon-settings",
      title: "Wszystkie efekty wizualne",
      desc: "Jednym kliknięciem włącz lub wyłącz animacje, płynne tło z okładki i okładkę 3D.",
      rightEl: makeSwitch(anyVisualOn, (v) => {
        updateSettings({ ambientBackdrop: v, reduceMotion: !v, cover3d: v });
        applySettingsToUi();
        rerender();
      }),
    }));
    bgCard.appendChild(makeSettingRow({
      iconId: "icon-settings",
      title: "Płynne animacje",
      desc: "Płynne przejścia ekranów, dolnego paska, okładki i przycisków (wyłącz dla trybu natychmiastowego).",
      rightEl: makeSwitch(!state.settings.reduceMotion, (v) => {
        updateSettings({ reduceMotion: !v });
        applySettingsToUi();
        rerender();
      }),
    }));
    bgCard.appendChild(makeSettingRow({
      iconId: "icon-albums",
      title: "Płynne tło z okładki",
      desc: "Dynamiczna, płynąca poświata w tle automatycznie dopasowuje kolory do każdego utworu.",
      rightEl: makeSwitch(state.settings.ambientBackdrop !== false, (v) => {
        updateSettings({ ambientBackdrop: v });
        applySettingsToUi();
        rerender();
      }),
    }));
    bgCard.appendChild(makeSettingRow({
      iconId: "icon-albums",
      title: "Okładka 3D",
      desc: "Interaktywne pochylanie okładki palcem i ruchem telefonu z efektem głębi oraz połysku.",
      rightEl: makeSwitch(state.settings.cover3d !== false, (v) => {
        updateSettings({ cover3d: v });
        applySettingsToUi();
        rerender();
      }),
    }));
    const glassSeg = document.createElement("div");
    glassSeg.className = "s-seg";
    const curGlass = state.settings.glassIntensity || "medium";
    [["low", "Lekki"], ["medium", "Średni"], ["high", "Mocny"]].forEach(([gVal, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "s-seg-btn" + (curGlass === gVal ? " active" : "");
      b.textContent = label;
      b.addEventListener("click", () => { updateSettings({ glassIntensity: gVal }); applySettingsToUi(); rerender(); });
      glassSeg.appendChild(b);
    });
    bgCard.appendChild(makeSettingRow({
      iconId: "icon-albums",
      title: "Intensywność rozmycia (Blur)",
      desc: "Ustaw głębię efektu matowego szkła na paskach i panelach.",
      rightEl: glassSeg,
    }));
    bgCard.appendChild(makeSettingRow({
      iconId: "icon-library",
      title: "Tryb kompaktowy",
      desc: "Zmniejsza odstępy na listach utworów, aby zmieścić więcej pozycji na ekranie.",
      rightEl: makeSwitch(!!state.settings.compactMode, (v) => { updateSettings({ compactMode: v }); applySettingsToUi(); }),
    }));
    pane.appendChild(bgCard);

    const g3 = document.createElement("div");
    g3.className = "s-group-head";
    g3.innerHTML = `<span class="s-group-title">Tekst piosenki</span>`;
    pane.appendChild(g3);
    const lCard = document.createElement("div");
    lCard.className = "s-card";
    const lGrid = document.createElement("div");
    lGrid.className = "lyrics-theme-grid";
    const curLTheme = state.settings.lyricsTheme || "glass";
    LYRICS_THEMES.forEach((lt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "lyrics-theme-card" + (curLTheme === lt.id ? " active" : "");
      btn.innerHTML = `
        <div class="lt-preview lt-prev-${lt.id}" style="background:${lt.previewBg}">
          <span class="lt-prev-dim">Poprzedni wers…</span>
          <span class="lt-prev-active" style="color:${lt.previewColor}">Aktywny wers</span>
          <span class="lt-prev-dim">Następny wers…</span>
        </div>
        <div class="lt-meta">
          <div class="lt-name">${escapeHtml(lt.name)}</div>
          <div class="lt-desc">${escapeHtml(lt.desc)}</div>
        </div>`;
      btn.addEventListener("click", () => {
        updateSettings({ lyricsTheme: lt.id });
        applySettingsToUi();
        rerender();
        showToast(`Motyw tekstu: ${lt.name}`, "success", 1800);
      });
      lGrid.appendChild(btn);
    });
    lCard.appendChild(lGrid);

    const sizeSeg = document.createElement("div");
    sizeSeg.className = "s-seg";
    const curSize = state.settings.lyricsSize || "md";
    [["sm", "Mały"], ["md", "Średni"], ["lg", "Duży"]].forEach(([sz, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "s-seg-btn" + (curSize === sz ? " active" : "");
      b.textContent = label;
      b.addEventListener("click", () => {
        updateSettings({ lyricsSize: sz });
        applySettingsToUi();
        rerender();
      });
      sizeSeg.appendChild(b);
    });
    lCard.appendChild(makeSettingRow({
      iconId: "icon-lyrics",
      title: "Rozmiar tekstu piosenki",
      desc: "Dopasuj wielkość liter w panelu tekstu.",
      rightEl: sizeSeg,
    }));
    lCard.appendChild(makeSettingRow({
      iconId: "icon-lyrics",
      title: "Rozmycie nieaktywnych wersów",
      desc: "Delikatnie rozmywa dalsze linijki, aby skupić wzrok na aktualnym wersie.",
      rightEl: makeSwitch(state.settings.lyricsBlur !== false, (v) => { updateSettings({ lyricsBlur: v }); applySettingsToUi(); }),
    }));
    pane.appendChild(lCard);
  } else if (activeTab === "folders") {
    addPaneHeader("Foldery", "Lokalne katalogi z plikami MP3, WAV, FLAC, OGG, M4A i AAC.");
    const g = document.createElement("div");
    g.className = "s-group-head";
    g.innerHTML = `<span class="s-group-title">Podłączone foldery</span>`;
    const acts = document.createElement("div");
    acts.style.cssText = "display:flex;gap:8px;";
    const rescanBtn = document.createElement("button");
    rescanBtn.className = "btn";
    rescanBtn.textContent = "Skanuj ponownie";
    rescanBtn.addEventListener("click", async () => {
      const res = await guarded(() => api.rescan(), "Błąd skanowania");
      if (res) { applyLibrary(res); state.storageStats = null; rerender(); showToast("Zeskanowano foldery.", "success"); }
    });
    const addF = document.createElement("button");
    addF.className = "btn primary";
    addF.textContent = "+ Dodaj folder";
    addF.addEventListener("click", () => actions.addFolder());
    acts.append(rescanBtn, addF);
    g.appendChild(acts);
    pane.appendChild(g);

    const fCard = document.createElement("div");
    fCard.className = "s-card";
    if (!state.folders.length) {
      fCard.appendChild(makeSettingRow({
        iconId: "icon-library",
        title: "Brak folderów lokalnych",
        desc: "Kliknij „+ Dodaj folder”, aby podłączyć swoją bibliotekę plików muzycznych.",
      }));
    } else {
      state.folders.forEach((folder) => {
        const rm = document.createElement("button");
        rm.className = "btn danger";
        rm.textContent = "Usuń";
        rm.addEventListener("click", () => actions.removeFolder(folder));
        fCard.appendChild(makeSettingRow({
          iconId: "icon-library",
          title: folder.split(/[\\/]/).pop() || folder,
          desc: folder,
          rightEl: rm,
        }));
      });
    }
    pane.appendChild(fCard);
  } else if (activeTab === "storage") {
    addPaneHeader("Pamięć podręczna", "Wykorzystanie miejsca, statystyki pamięci podręcznej i pliki multimedialne.");
    if (!state.storageStats) {
      const ld = document.createElement("p");
      ld.className = "view-sub";
      ld.textContent = "Obliczanie wykorzystania miejsca…";
      pane.appendChild(ld);
      api.storage().then((s) => { state.storageStats = s; if (state.view === "settings") rerender(); }).catch(() => {});
    } else {
      const st = state.storageStats;
      const localBytes = st.localBytes || 0;
      const demoBytes = st.demoBytes || 0;
      const cacheBytes = st.cacheBytes || 0;
      const dbBytes = st.libraryJsonBytes || 0;
      const totalBytes = localBytes + demoBytes + cacheBytes + dbBytes;
      const [bigNum, bigUnit] = formatBytes(totalBytes).split(" ");

      const hero = document.createElement("div");
      hero.className = "storage-hero-card";
      hero.innerHTML = `
        <div class="storage-hero-top">
          <div class="storage-big">${escapeHtml(bigNum)}<span>${escapeHtml(bigUnit || "B")}</span></div>
          <div class="storage-free">${st.freeDiskBytes ? `${formatBytes(st.freeDiskBytes)} wolnego na dysku` : ""}</div>
        </div>`;
      const bar = document.createElement("div");
      bar.className = "storage-bar-lg";
      const denom = Math.max(1, totalBytes);
      [
        [localBytes, "#34d399"],
        [demoBytes, "#38bdf8"],
        [cacheBytes, "#a78bfa"],
        [dbBytes, "#fbbf24"],
      ].forEach(([val, color]) => {
        if (val > 0) {
          const seg = document.createElement("div");
          seg.className = "storage-seg";
          seg.style.width = `${Math.max(4, (val / denom) * 100)}%`;
          seg.style.background = color;
          seg.style.boxShadow = `0 0 12px ${color}66`;
          bar.appendChild(seg);
        }
      });
      hero.appendChild(bar);
      const leg = document.createElement("div");
      leg.className = "storage-legend";
      leg.innerHTML = `
        <span class="storage-legend-item"><span class="storage-dot" style="background:#34d399"></span>Muzyka lokalna ${escapeHtml(formatBytes(localBytes))}</span>
        <span class="storage-legend-item"><span class="storage-dot" style="background:#38bdf8"></span>Demo ${escapeHtml(formatBytes(demoBytes))}</span>
        <span class="storage-legend-item"><span class="storage-dot" style="background:#a78bfa"></span>Cache ${escapeHtml(formatBytes(cacheBytes))}</span>
        <span class="storage-legend-item"><span class="storage-dot" style="background:#fbbf24"></span>Baza ${escapeHtml(formatBytes(dbBytes))}</span>`;
      hero.appendChild(leg);

      const minis = document.createElement("div");
      minis.className = "storage-mini-cards";
      minis.innerHTML = `
        <div class="storage-mini-card" style="--mc-color:#34d399"><div class="storage-mini-val">${st.localCount || 0}</div><div class="storage-mini-lbl">Plików lokalnych</div></div>
        <div class="storage-mini-card" style="--mc-color:#38bdf8"><div class="storage-mini-val">${st.onlineCount || 0}</div><div class="storage-mini-lbl">Zapisanych online</div></div>
        <div class="storage-mini-card" style="--mc-color:#a78bfa"><div class="storage-mini-val">${st.lyricsCacheCount || 0}</div><div class="storage-mini-lbl">Tekstów w cache</div></div>
        <div class="storage-mini-card" style="--mc-color:#fbbf24"><div class="storage-mini-val">${st.historyCount || 0}</div><div class="storage-mini-lbl">Wpisów historii</div></div>`;
      hero.appendChild(minis);
      pane.appendChild(hero);

      // Biblioteka i pliki card
      const g1 = document.createElement("div");
      g1.className = "s-group-head";
      g1.innerHTML = `<span class="s-group-title">Biblioteka i pliki</span>`;
      pane.appendChild(g1);
      const c1 = document.createElement("div");
      c1.className = "s-card";
      const pill = (txt, cls = "") => { const p = document.createElement("span"); p.className = "s-pill" + (cls ? " " + cls : ""); p.textContent = txt; return p; };
      c1.appendChild(makeSettingRow({
        iconId: "icon-heart",
        iconColor: "c-rose",
        title: "Ulubione i playlisty",
        desc: `${st.favoritesCount || 0} ulubionych · ${st.playlistsCount || 0} playlist · ${st.onlineCount || 0} zapisanych online`,
        rightEl: pill(`${st.favoritesCount || 0} utw.`, "c-rose"),
      }));
      c1.appendChild(makeSettingRow({
        iconId: "icon-library",
        iconColor: "c-mint",
        title: "Muzyka lokalna",
        desc: `${st.localCount || 0} plików z podłączonych folderów`,
        rightEl: pill(formatBytes(localBytes), "c-mint"),
      }));
      c1.appendChild(makeSettingRow({
        iconId: "icon-albums",
        iconColor: "c-sky",
        title: "Wbudowane utwory demo",
        desc: `${st.demoCount || 0} wbudowane utwory testowe Vyra`,
        rightEl: pill(formatBytes(demoBytes), "c-sky"),
      }));
      pane.appendChild(c1);

      // Cache card
      const g2 = document.createElement("div");
      g2.className = "s-group-head";
      g2.innerHTML = `<span class="s-group-title">Cache i baza danych</span>`;
      const clearBtn = document.createElement("button");
      clearBtn.className = "btn primary";
      clearBtn.textContent = "Wyczyść cache";
      clearBtn.addEventListener("click", async () => {
        const res = await guarded(() => api.clearCache(), "Nie udało się wyczyścić cache");
        if (res) { state.storageStats = res; rerender(); showToast("Wyczyszczono pamięć podręczną.", "success"); }
      });
      g2.appendChild(clearBtn);
      pane.appendChild(g2);

      const c2 = document.createElement("div");
      c2.className = "s-card";
      c2.appendChild(makeSettingRow({
        iconId: "icon-lyrics",
        iconColor: "c-violet",
        title: "Teksty, strumienie i okładki",
        desc: `Zapisywane w locie podczas słuchania (teksty: ${st.lyricsCacheCount || 0}, strumienie: ${st.streamCacheCount || 0}).`,
        rightEl: pill(formatBytes(cacheBytes), "c-violet"),
      }));
      c2.appendChild(makeSettingRow({
        iconId: "icon-queue",
        iconColor: "c-amber",
        title: "Baza danych użytkownika",
        desc: st.dataPath || "Lokalny plik biblioteki i historii odsłuchań",
        rightEl: pill(formatBytes(dbBytes), "c-amber"),
      }));
      pane.appendChild(c2);

      // Backup & Restore card
      const g3 = document.createElement("div");
      g3.className = "s-group-head";
      g3.innerHTML = `<span class="s-group-title">Kopia zapasowa danych</span>`;
      pane.appendChild(g3);
      const c3 = document.createElement("div");
      c3.className = "s-card";

      const expBtn = document.createElement("button");
      expBtn.className = "btn primary";
      expBtn.textContent = "Eksportuj JSON";
      expBtn.addEventListener("click", async () => {
        try {
          const snap = await api.exportBackup();
          const blob = new Blob([JSON.stringify(snap, null, 2)], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `vyra-backup-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          showToast("Zapisano kopię zapasową Vyra (.json).", "success");
        } catch {
          showToast("Nie udało się wyeksportować kopii.", "error");
        }
      });
      c3.appendChild(makeSettingRow({
        iconId: "icon-import",
        iconColor: "c-mint",
        title: "Pobierz kopię zapasową",
        desc: "Zapisuje playlisty, ulubione, znajomych, własne presety EQ i ustawienia do jednego pliku.",
        rightEl: expBtn,
      }));

      const impInput = document.createElement("input");
      impInput.type = "file";
      impInput.accept = ".json,application/json";
      impInput.hidden = true;
      impInput.addEventListener("change", async () => {
        const file = impInput.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const res = await api.importBackup(parsed);
          if (res?.library) applyLibrary(res.library);
          applySettingsToUi();
          applySettingsToEngine();
          rerender();
          showToast("Przywrócono dane z kopii zapasowej!", "success");
        } catch (err) {
          showToast(err?.message || "Nieprawidłowy plik kopii zapasowej.", "error");
        }
        impInput.value = "";
      });
      const impBtn = document.createElement("button");
      impBtn.className = "btn";
      impBtn.textContent = "Przywróć z pliku";
      impBtn.addEventListener("click", () => impInput.click());
      c3.appendChild(makeSettingRow({
        iconId: "icon-playlists",
        iconColor: "c-blue",
        title: "Przywróć kopię zapasową",
        desc: "Wczytaj wcześniej zapisany plik .json, aby odzyskać swoje playlisty i ustawienia.",
        rightEl: [impInput, impBtn],
      }));
      pane.appendChild(c3);
    }
  } else if (activeTab === "shortcuts") {
    addPaneHeader("Skróty", "Szybka obsługa odtwarzacza Vyra z klawiatury.");
    const scCard = document.createElement("div");
    scCard.className = "s-card";
    [
      ["Odtwórz / wstrzymaj", "Spacja"],
      ["Przewiń o 5 sekund", "← / →"],
      ["Wycisz / odciszenie", "M"],
      ["Dodaj lub usuń z ulubionych", "L"],
      ["Zamknij otwarte okno (Szukaj, EQ, Kolejka, Tekst)", "Esc"],
    ].forEach(([label, key]) => {
      const k = document.createElement("kbd");
      k.textContent = key;
      scCard.appendChild(makeSettingRow({ title: label, rightEl: k }));
    });
    pane.appendChild(scCard);
  } else if (activeTab === "about") {
    addPaneHeader("O aplikacji", "Wszystko o odtwarzaczu muzycznym Vyra i jego możliwościach.");
    const pill = (txt, cls = "") => { const p = document.createElement("span"); p.className = "s-pill" + (cls ? " " + cls : ""); p.textContent = txt; return p; };
    const ownerFlag = isOwnerUser(state.user);

    const abHero = document.createElement("div");
    abHero.className = "about-hero-colorful";
    abHero.innerHTML = `
      <div class="about-logo-colorful">V</div>
      <div class="about-hero-meta">
        <div class="about-title-row">
          <span class="about-title">Vyra Music</span>
          <span class="about-ver-pill">v${isMobile ? "2.5 Mobile" : APP_VERSION + " Desktop"}</span>
          <span class="badge" style="color:#a5b4fc;background:rgba(129,140,248,.16)">${isMobile ? "Android · Liquid Glass" : "Windows · WebView2"}</span>
          ${ownerFlag ? `<span class="owner-badge">♛ OWNER</span>` : ""}
        </div>
        <p class="about-tagline">Nowoczesny odtwarzacz muzyczny łączący lokalną bibliotekę audio, streaming z YouTube Music i SoundCloud, 10-pasmowy equalizer, tempo z pogłosem, statystyki słuchania oraz konta użytkowników.</p>
        <div style="margin-top:12px"><button type="button" id="btn-about-whatsnew" class="btn primary" style="height:34px;padding:0 16px">✦ Zobacz co nowego w v${isMobile ? "2.5" : APP_VERSION}</button></div>
      </div>`;
    pane.appendChild(abHero);
    const wnBtn = $("#btn-about-whatsnew", abHero);
    if (wnBtn) wnBtn.addEventListener("click", () => openWhatsNewModal());

    const specs = document.createElement("div");
    specs.className = "about-specs-grid";
    specs.innerHTML = `
      <div class="about-spec-card c-mint"><div class="about-spec-k">Silnik audio</div><div class="about-spec-v">Web Audio 10-EQ + Limiter</div></div>
      <div class="about-spec-card c-indigo"><div class="about-spec-k">Twoja biblioteka</div><div class="about-spec-v">${state.tracks.length} utw. · ${state.playlists.length} playlist</div></div>
      <div class="about-spec-card c-amber"><div class="about-spec-k">Aktywne konto</div><div class="about-spec-v">${state.user ? escapeHtml(state.user.displayName || state.user.username) : "Tryb gościa"}${ownerFlag ? " ♛" : ""}</div></div>`;
    pane.appendChild(specs);

    const gFeat = document.createElement("div");
    gFeat.className = "s-group-head";
    gFeat.innerHTML = `<span class="s-group-title">Wbudowane funkcje</span>`;
    pane.appendChild(gFeat);
    const featCard = document.createElement("div");
    featCard.className = "s-card";
    const chips = document.createElement("div");
    chips.className = "about-features-wrap";
    const chipColors = ["c-mint", "c-indigo", "c-rose", "c-amber", "c-sky", "c-violet"];
    [
      "10-pasmowy Equalizer",
      "Tempo + Winyl + Pogłos (Reverb)",
      "Zsynchronizowane teksty (5 motywów)",
      "Tryb pełnoekranowy Zen",
      "Dynamiczne tło z okładki",
      "Import playlist (do 500 utw.)",
      "Strony artystów z albumami",
      "Przeciąganie utworów (Drag & Drop)",
      "Wyłącznik czasowy (Sleep Timer)",
      "Konta Vyra i logowanie Google",
    ].forEach((f, idx) => {
      const c = document.createElement("span");
      c.className = "about-chip " + chipColors[idx % chipColors.length];
      c.textContent = f;
      chips.appendChild(c);
    });
    featCard.appendChild(chips);
    pane.appendChild(featCard);

    const gTech = document.createElement("div");
    gTech.className = "s-group-head";
    gTech.innerHTML = `<span class="s-group-title">Szczegóły techniczne</span>`;
    pane.appendChild(gTech);
    const abCard = document.createElement("div");
    abCard.className = "s-card";
    abCard.appendChild(makeSettingRow({
      iconId: "icon-library",
      iconColor: "c-mint",
      title: "Obsługiwane formaty lokalne",
      desc: "MP3, WAV, FLAC, OGG, M4A, AAC z automatycznym odczytem okładek i tagów ID3.",
      rightEl: pill("6 formatów", "c-mint"),
    }));
    abCard.appendChild(makeSettingRow({
      iconId: "icon-import",
      iconColor: "c-sky",
      title: "Źródła online i import",
      desc: "YouTube Music, SoundCloud, Spotify, Apple Music, Deezer, Tidal oraz pliki M3U / CSV.",
      rightEl: pill("Online", "c-sky"),
    }));
    if (!isMobile) {
      const scBtn = document.createElement("button");
      scBtn.className = "btn";
      scBtn.textContent = "Zobacz skróty";
      scBtn.addEventListener("click", () => { state.settingsTab = "shortcuts"; rerender(); });
      abCard.appendChild(makeSettingRow({
        iconId: "icon-eq",
        iconColor: "c-violet",
        title: "Skróty klawiszowe",
        desc: "Spacja (Play/Pauza), F (Tryb Zen), L (Ulubione), M (Wycisz), ← / → (Przewiń).",
        rightEl: scBtn,
      }));
    }
    pane.appendChild(abCard);
  }

  shell.append(sidebar, pane);
  container.appendChild(shell);
}

// ---------------------------------------------------------------- Discover View (Odkrywaj)
function renderDiscoverView(container) {
  container.innerHTML = "";
  const root = document.createElement("div");
  root.className = "view";

  const loadMood = async (m) => {
    state.discoverMood = m;
    state.discoverLoading = true;
    state.discoverTracks = [];
    rerender();
    try {
      const res = await api.searchOnline(m.query);
      state.discoverTracks = Array.isArray(res.tracks) ? res.tracks : [];
    } catch {
      state.discoverTracks = [];
      showToast("Nie udało się pobrać utworów dla tego klimatu.", "error", 2200);
    } finally {
      state.discoverLoading = false;
      rerender();
    }
  };

  // Hero Banner with instant vibe search
  const banner = document.createElement("section");
  banner.className = "discover-hero-banner";
  banner.innerHTML = `
    <div>
      <div class="home-hero-kicker">✦ Vyra Odkrywaj</div>
      <h1 class="view-title" style="margin-top:4px">Znajdź nowy klimat na dziś</h1>
      <p class="view-sub">Wybierz nastrój, wpisz gatunek albo odpal losowy miks z Twojej biblioteki.</p>
    </div>`;
  const bRight = document.createElement("div");
  bRight.style.cssText = "display:flex;gap:8px;align-items:center;flex-wrap:wrap;";
  const qInp = document.createElement("input");
  qInp.type = "text";
  qInp.placeholder = "Wpisz klimat lub artystę…";
  qInp.style.width = "220px";
  qInp.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && qInp.value.trim()) {
      loadMood({ id: "custom", title: `Wyniki: ${qInp.value.trim()}`, sub: "Wyszukane w Odkrywaj", query: qInp.value.trim() });
    }
  });
  const qBtn = document.createElement("button");
  qBtn.type = "button";
  qBtn.className = "btn";
  qBtn.textContent = "Szukaj";
  qBtn.addEventListener("click", () => {
    if (qInp.value.trim()) {
      loadMood({ id: "custom", title: `Wyniki: ${qInp.value.trim()}`, sub: "Wyszukane w Odkrywaj", query: qInp.value.trim() });
    }
  });
  const quickMixBtn = document.createElement("button");
  quickMixBtn.type = "button";
  quickMixBtn.className = "btn primary";
  quickMixBtn.textContent = "✦ Szybki miks";
  quickMixBtn.addEventListener("click", () => {
    if (!state.tracks.length) {
      loadMood(DISCOVER_MOODS[0]);
      return;
    }
    const shuffled = [...state.tracks].sort(() => Math.random() - 0.5);
    engine.playTrack(shuffled[0], shuffled);
    showToast("Uruchomiono szybki miks z Twojej biblioteki!", "success", 2000);
  });
  bRight.append(qInp, qBtn, quickMixBtn);
  banner.appendChild(bRight);
  root.appendChild(banner);

  // Quick Genre / Tag Chips
  const chipsRow = document.createElement("div");
  chipsRow.className = "discover-quick-chips";
  [
    ["Polskie hity", "polskie hity 2025 2026"],
    ["Gym Phonk", "brazilian phonk gym"],
    ["Nocna jazda", "night drive synthwave"],
    ["Chillout", "chillout electronic beats"],
    ["Klasyki Rapu", "klasyki polskiego rapu"],
    ["Remixy TikTok", "tiktok viral remix songs"],
    ["Akustyczne", "acoustic chill covers"],
    ["Club Bass", "deep house bass boosted"],
  ].forEach(([label, query]) => {
    const ch = document.createElement("button");
    ch.type = "button";
    ch.className = "discover-chip";
    ch.textContent = label;
    ch.addEventListener("click", () => loadMood({ id: label, title: label, sub: "Szybki wybór gatunku", query }));
    chipsRow.appendChild(ch);
  });
  root.appendChild(chipsRow);

  // Mood Cards Grid
  const moodGrid = document.createElement("div");
  moodGrid.className = "discover-mood-grid";
  DISCOVER_MOODS.forEach((m) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "discover-mood-card tilt-3d" + (state.discoverMood?.id === m.id ? " active" : "");
    card.style.background = m.grad;
    card.innerHTML = `
      <span class="discover-mood-tag">${escapeHtml(m.tag)}</span>
      <div>
        <div class="discover-mood-title">${escapeHtml(m.title)}</div>
        <div class="discover-mood-sub">${escapeHtml(m.sub)}</div>
      </div>`;
    card.addEventListener("click", () => loadMood(m));
    moodGrid.appendChild(card);
  });
  root.appendChild(moodGrid);

  // Results section (chosen mood OR auto Trending from /api/popular)
  if (state.discoverMood) {
    const secHead = document.createElement("div");
    secHead.className = "view-header";
    secHead.style.marginTop = "8px";
    secHead.innerHTML = `<div><h2 style="font-size:19px">${escapeHtml(state.discoverMood.title)}</h2><p class="view-sub">${escapeHtml(state.discoverMood.sub)}</p></div>`;
    if (state.discoverTracks.length) {
      const playAll = document.createElement("button");
      playAll.type = "button";
      playAll.className = "btn primary";
      playAll.textContent = "▶ Odtwórz wszystko";
      playAll.addEventListener("click", () => engine.playTrack(state.discoverTracks[0], state.discoverTracks));
      secHead.appendChild(playAll);
    }
    root.appendChild(secHead);

    if (state.discoverLoading) {
      const ld = document.createElement("div");
      ld.className = "empty-state";
      ld.innerHTML = `<div class="empty-title">Szukam utworów w klimacie „${escapeHtml(state.discoverMood.title)}”…</div>`;
      root.appendChild(ld);
    } else if (state.discoverTracks.length) {
      const shelf = document.createElement("div");
      shelf.className = "card-shelf";
      state.discoverTracks.slice(0, 18).forEach((tr) => {
        const card = document.createElement("div");
        card.className = "music-card tilt-3d";
        const cov = tr.coverUrl || (tr.hasCover ? api.coverUrl(tr.id) : "");
        card.innerHTML = `
          <div class="music-card-cover" style="background:${coverGradient(tr.id)};${cov ? `background-image:url('${cov}')` : ""}"></div>
          <div class="music-card-title">${escapeHtml(tr.title)}</div>
          <div class="music-card-sub">${escapeHtml(cleanDisplayArtist(tr.artist))}</div>`;
        card.addEventListener("click", () => engine.playTrack(tr, state.discoverTracks));
        shelf.appendChild(card);
      });
      root.appendChild(shelf);
    }
  } else {
    // Show Trending / Popular automatically so Discover is always alive
    if (!state.popularTracks && !state.popularLoading) {
      state.popularLoading = true;
      api.popular().then((res) => {
        state.popularTracks = Array.isArray(res.tracks) ? res.tracks : [];
        state.popularSource = res.source || "";
        state.popularLoading = false;
        if (state.view === "discover") rerender();
      }).catch(() => { state.popularLoading = false; });
    }
    if (state.popularTracks && state.popularTracks.length) {
      const tHead = document.createElement("div");
      tHead.className = "view-header";
      tHead.innerHTML = `<div><h2 style="font-size:19px">Na czasie teraz</h2><p class="view-sub">${escapeHtml(state.popularSource || "Najpopularniejsze utwory")}</p></div>`;
      root.appendChild(tHead);
      const shelf = document.createElement("div");
      shelf.className = "card-shelf";
      state.popularTracks.slice(0, 12).forEach((tr) => {
        const card = document.createElement("div");
        card.className = "music-card tilt-3d";
        const cov = tr.coverUrl || (tr.hasCover ? api.coverUrl(tr.id) : "");
        card.innerHTML = `
          <div class="music-card-cover" style="background:${coverGradient(tr.id)};${cov ? `background-image:url('${cov}')` : ""}"></div>
          <div class="music-card-title">${escapeHtml(tr.title)}</div>
          <div class="music-card-sub">${escapeHtml(cleanDisplayArtist(tr.artist))}</div>`;
        card.addEventListener("click", () => engine.playTrack(tr, state.popularTracks));
        shelf.appendChild(card);
      });
      root.appendChild(shelf);
    }
  }

  container.appendChild(root);
}

// ---------------------------------------------------------------- What's New Modal
function openWhatsNewModal() {
  const modal = $("#whatsnew-modal");
  const list = $("#whatsnew-list");
  if (!modal || !list) return;
  list.innerHTML = WHATS_NEW_ITEMS.map((it) => `
    <div class="whatsnew-item">
      <div class="whatsnew-item-icon"><svg class="icon" aria-hidden="true"><use href="#${it.icon}"/></svg></div>
      <div>
        <div class="whatsnew-item-title">${escapeHtml(it.title)}</div>
        <div class="whatsnew-item-desc">${escapeHtml(it.desc)}</div>
      </div>
    </div>`).join("");
  modal.hidden = false;
}

function closeWhatsNewModal() {
  const modal = $("#whatsnew-modal");
  if (modal) modal.hidden = true;
  try { localStorage.setItem("vyra_last_seen_version", APP_VERSION); } catch { /* ignore */ }
  if (state.settings.lastSeenVersion !== APP_VERSION) {
    updateSettings({ lastSeenVersion: APP_VERSION });
  }
}

function bindWhatsNewModal() {
  on($("#btn-whatsnew-close"), "click", closeWhatsNewModal);
  on($("#btn-whatsnew-ok"), "click", closeWhatsNewModal);
  on($("#whatsnew-modal"), "click", (e) => { if (e.target === $("#whatsnew-modal")) closeWhatsNewModal(); });
}

function checkWhatsNewOnBoot() {
  let localSeen = "";
  try { localSeen = localStorage.getItem("vyra_last_seen_version") || ""; } catch { /* ignore */ }
  if (localSeen !== APP_VERSION && state.settings.lastSeenVersion !== APP_VERSION) {
    setTimeout(() => openWhatsNewModal(), 450);
  }
}

// ---------------------------------------------------------------- Sliding Top Navigation Pill
function syncActiveNavPill() {
  const nav = $("#main-nav");
  const pill = $("#nav-pill-active");
  if (!nav || !pill) return;
  const activeTab = nav.querySelector(".nav-tab.active");
  if (!activeTab) {
    pill.classList.remove("ready");
    return;
  }
  pill.style.width = `${activeTab.offsetWidth}px`;
  pill.style.transform = `translate3d(${activeTab.offsetLeft}px, 0, 0)`;
  pill.classList.add("ready");
}

function initSlidingNav() {
  const nav = $("#main-nav");
  const hoverPill = $("#nav-pill-hover");
  if (!nav) return;
  const tabs = nav.querySelectorAll(".nav-tab");
  tabs.forEach((tab) => {
    tab.addEventListener("mouseenter", () => {
      if (!hoverPill || state.settings.reduceMotion) return;
      hoverPill.style.width = `${tab.offsetWidth}px`;
      hoverPill.style.transform = `translate3d(${tab.offsetLeft}px, 0, 0)`;
      hoverPill.classList.add("visible");
    });
  });
  nav.addEventListener("mouseleave", () => {
    if (hoverPill) hoverPill.classList.remove("visible");
  });
  window.addEventListener("resize", () => syncActiveNavPill());
  requestAnimationFrame(() => syncActiveNavPill());
}

// ---------------------------------------------------------------- Universal Button Suction / Morph Animation (WAAPI GPU-composited, zero jump)
const panelActiveAnims = new WeakMap();

function pulseOriginButton(el) {
  if (!el || !el.classList) return;
  el.classList.add("btn-catch");
  setTimeout(() => el.classList.remove("btn-catch"), 220);
}

function animatePanelSuction(panel, originEl, opening, onDone) {
  if (!panel) { onDone?.(); return; }
  const prevAnim = panelActiveAnims.get(panel);
  if (prevAnim) { try { prevAnim.cancel(); } catch {} panelActiveAnims.delete(panel); }

  if (state.settings.reduceMotion || typeof panel.animate !== "function") {
    panel.hidden = !opening;
    onDone?.();
    return;
  }

  if (opening) {
    panel.hidden = false;
    const dest = panel.getBoundingClientRect();
    const orig = originEl?.getBoundingClientRect?.();
    let fromTransform = "translate3d(0, 14px, 0) scale(0.92)";
    if (orig && orig.width > 0 && dest.width > 0) {
      const dx = (orig.left + orig.width / 2) - (dest.left + dest.width / 2);
      const dy = (orig.top + orig.height / 2) - (dest.top + dest.height / 2);
      const sx = Math.max(0.14, Math.min(0.42, orig.width / dest.width));
      const sy = Math.max(0.14, Math.min(0.42, orig.height / dest.height));
      fromTransform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
    }
    const anim = panel.animate(
      [
        { transform: fromTransform, opacity: 0, filter: "blur(8px)", borderRadius: "28px" },
        { transform: "translate3d(0, 0, 0) scale(1, 1)", opacity: 1, filter: "blur(0px)", borderRadius: "20px" },
      ],
      { duration: 280, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "none" }
    );
    panelActiveAnims.set(panel, anim);
    anim.onfinish = () => {
      if (panelActiveAnims.get(panel) === anim) panelActiveAnims.delete(panel);
      onDone?.();
    };
  } else {
    if (panel.hidden) { onDone?.(); return; }
    const dest = panel.getBoundingClientRect();
    const orig = originEl?.getBoundingClientRect?.();
    let toTransform = "translate3d(0, 12px, 0) scale(0.92)";
    if (orig && orig.width > 0 && dest.width > 0) {
      const dx = (orig.left + orig.width / 2) - (dest.left + dest.width / 2);
      const dy = (orig.top + orig.height / 2) - (dest.top + dest.height / 2);
      const sx = Math.max(0.12, Math.min(0.38, orig.width / dest.width));
      const sy = Math.max(0.12, Math.min(0.38, orig.height / dest.height));
      toTransform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
    }
    const anim = panel.animate(
      [
        { transform: "translate3d(0, 0, 0) scale(1, 1)", opacity: 1, filter: "blur(0px)", borderRadius: "20px" },
        { transform: toTransform, opacity: 0, filter: "blur(8px)", borderRadius: "28px" },
      ],
      { duration: 220, easing: "cubic-bezier(0.32, 0.72, 0, 1)", fill: "forwards" }
    );
    panelActiveAnims.set(panel, anim);
    anim.onfinish = () => {
      if (panelActiveAnims.get(panel) === anim) panelActiveAnims.delete(panel);
      panel.hidden = true;
      anim.cancel();
      pulseOriginButton(originEl);
      onDone?.();
    };
  }
}

// ---------------------------------------------------------------- Floating Live Search
let floatSearchOpen = false;
let floatSearchSeq = 0;

function openFloatingSearch(prefill) {
  const modal = $("#floating-search");
  const panel = $(".float-search-panel");
  const input = $("#float-search-input");
  if (!modal || !input) return;
  floatSearchOpen = true;
  modal.hidden = false;
  const anchor = (window.innerWidth <= 960 && $("#m-floating-search-btn")) || $("#btn-live-search");
  animatePanelSuction(panel, anchor, true);
  if (typeof prefill === "string") {
    input.value = prefill;
    runLiveSearch(prefill);
  }
  requestAnimationFrame(() => { input.focus(); input.select(); });
}

function closeFloatingSearch() {
  if (!floatSearchOpen) return;
  floatSearchOpen = false;
  const modal = $("#floating-search");
  const panel = $(".float-search-panel");
  const anchor = (window.innerWidth <= 960 && $("#m-floating-search-btn")) || $("#btn-live-search");
  animatePanelSuction(panel, anchor, false, () => {
    if (modal && !floatSearchOpen) modal.hidden = true;
  });
}

const debouncedOnlineSearch = debounce(async (query, seq) => {
  const spinner = $("#float-search-spinner");
  if (spinner) spinner.hidden = false;
  try {
    const res = await api.searchOnline(query);
    if (seq !== floatSearchSeq) return;
    state.onlineResults = Array.isArray(res.tracks) ? res.tracks : [];
    renderFloatingSearchResults(query, state.onlineResults, false);
    const preIds = state.onlineResults.slice(0, 2).map((t) => t.id).filter(Boolean);
    if (preIds.length) api.prefetchOnline(preIds).catch(() => {});
  } catch {
    if (seq === floatSearchSeq) renderFloatingSearchResults(query, [], false);
  } finally {
    if (seq === floatSearchSeq && spinner) spinner.hidden = true;
  }
}, 320);

function runLiveSearch(raw) {
  const q = String(raw || "").trim();
  const clearBtn = $("#float-search-clear");
  if (clearBtn) clearBtn.hidden = !q;
  floatSearchSeq++;
  const seq = floatSearchSeq;
  if (!q) {
    const host = $("#float-search-results");
    if (host) host.innerHTML = `<div class="float-search-hint">Zacznij pisać — Vyra szuka na żywo w bibliotece, YouTube Music i SoundCloud.</div>`;
    const spinner = $("#float-search-spinner");
    if (spinner) spinner.hidden = true;
    return;
  }
  renderFloatingSearchResults(q, [], true);
  debouncedOnlineSearch(q, seq);
}

function renderFloatingSearchResults(query, onlineTracks, loadingOnline) {
  const host = $("#float-search-results");
  if (!host) return;
  host.innerHTML = "";
  const ql = query.toLowerCase();
  const localMatches = state.tracks.filter((t) =>
    `${t.title || ""} ${t.artist || ""} ${t.album || ""}`.toLowerCase().includes(ql)
  ).slice(0, 6);

  // Instant Artist Spotlight right at the very top of search results
  const isUrlQuery = /^https?:\/\//i.test(query);
  if (!isUrlQuery && query.length >= 2) {
    const artistScores = new Map();
    const bumpArtist = (rawName, track, weight) => {
      const clean = cleanDisplayArtist(rawName);
      if (!clean || clean.toLowerCase() === "youtube music" || clean.toLowerCase() === "soundcloud") return;
      const k = clean.toLowerCase();
      const prev = artistScores.get(k) || { name: clean, score: 0, count: 0, coverTrack: null };
      prev.score += weight + (k === ql ? 12 : k.startsWith(ql) ? 8 : k.includes(ql) ? 5 : 0);
      prev.count += 1;
      if (!prev.coverTrack && (track?.hasCover || track?.thumbnail)) prev.coverTrack = track;
      artistScores.set(k, prev);
    };
    state.tracks.forEach((t) => {
      if ((t.artist || "").toLowerCase().includes(ql)) bumpArtist(t.artist, t, 3);
    });
    onlineTracks.forEach((t) => {
      const aLow = (t.artist || "").toLowerCase();
      const tLow = (t.title || "").toLowerCase();
      if (aLow.includes(ql)) bumpArtist(t.artist, t, 4);
      else if (tLow.includes(ql)) bumpArtist(t.artist, t, 1);
    });
    const bestArtist = [...artistScores.values()].sort((a, b) => b.score - a.score)[0]
      || (query.length <= 36 ? { name: query, score: 1, count: 0, coverTrack: onlineTracks[0] || localMatches[0] || null } : null);

    if (bestArtist) {
      const aLbl = document.createElement("div");
      aLbl.className = "float-section-label";
      aLbl.textContent = "Artysta";
      host.appendChild(aLbl);

      const spot = document.createElement("div");
      spot.className = "float-artist-spotlight";
      const av = document.createElement("div");
      av.className = "float-artist-avatar";
      av.style.background = coverGradient(bestArtist.name);
      const covT = bestArtist.coverTrack;
      const imgUrl = covT ? (covT.isOnline && covT.thumbnail ? covT.thumbnail : (covT.hasCover ? api.coverUrl(covT.id) : "")) : "";
      if (imgUrl) {
        const im = document.createElement("img");
        im.src = imgUrl;
        im.alt = bestArtist.name;
        im.referrerPolicy = "no-referrer";
        im.addEventListener("error", () => {
          im.remove();
          av.textContent = bestArtist.name.slice(0, 2).toUpperCase();
        });
        av.appendChild(im);
      } else {
        av.textContent = bestArtist.name.slice(0, 2).toUpperCase();
      }
      const left = document.createElement("div");
      left.className = "float-artist-left";
      left.appendChild(av);
      const info = document.createElement("div");
      info.style.minWidth = "0";
      info.innerHTML = `
        <div class="float-artist-kicker">★ Profil artysty</div>
        <div class="float-artist-name">${escapeHtml(bestArtist.name)}</div>
        <div class="float-artist-sub">${bestArtist.count > 0 ? `${bestArtist.count} dopasowanych utw. · Kliknij, aby zobaczyć pełny katalog` : "Kliknij, aby otworzyć wszystkie utwory artysty"}</div>`;
      left.appendChild(info);

      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "btn primary";
      openBtn.style.cssText = "height:32px;padding:0 14px;font-size:12px";
      openBtn.textContent = "Otwórz profil →";

      spot.append(left, openBtn);
      spot.addEventListener("click", () => actions.openArtist(bestArtist.name));
      host.appendChild(spot);
    }
  }

  const appendRow = (track, list) => {
    const row = document.createElement("div");
    row.className = "float-result-row";
    const cov = buildTrackCoverEl(track, "float-result-cover");
    const meta = document.createElement("div");
    meta.style.minWidth = "0";
    const tDiv = document.createElement("div");
    tDiv.className = "float-result-title";
    tDiv.textContent = track.title;
    const aDiv = document.createElement("div");
    aDiv.className = "float-result-artist" + (track.artist ? " artist-link" : "");
    aDiv.textContent = track.artist;
    if (track.artist) {
      aDiv.title = `Pokaż artystę: ${track.artist}`;
      aDiv.addEventListener("click", (e) => { e.stopPropagation(); actions.openArtist(track.artist); });
    }
    meta.append(tDiv, aDiv);
    const dur = document.createElement("span");
    dur.style.cssText = "font-size:12px;color:var(--muted)";
    dur.textContent = formatTime(track.duration);

    const likeBtn = document.createElement("button");
    likeBtn.className = "icon-btn" + (state.favorites.includes(track.id) ? " active" : "");
    likeBtn.title = "Ulubione";
    likeBtn.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#icon-heart"/></svg>`;
    likeBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await actions.toggleFavorite(track.id, track);
      likeBtn.classList.toggle("active", state.favorites.includes(track.id));
    });

    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = track.isOnline ? (track.album || "Online") : (track.format || "Lokalny");

    row.append(cov, meta, badge, dur, likeBtn);
    row.addEventListener("click", () => {
      engine.playTrack(track, list);
      closeFloatingSearch();
      showToast(`Odtwarzam: ${track.title}`, "info", 1800);
    });
    host.appendChild(row);
  };

  if (localMatches.length) {
    const lbl = document.createElement("div");
    lbl.className = "float-section-label";
    lbl.textContent = "W Twojej bibliotece";
    host.appendChild(lbl);
    localMatches.forEach((tr) => appendRow(tr, localMatches));
  }

  const onLbl = document.createElement("div");
  onLbl.className = "float-section-label";
  onLbl.textContent = loadingOnline ? "YouTube / SoundCloud — szukam na żywo…" : "YouTube / SoundCloud";
  host.appendChild(onLbl);

  if (!loadingOnline && !onlineTracks.length) {
    const empty = document.createElement("div");
    empty.className = "float-search-hint";
    empty.textContent = localMatches.length ? "Brak dodatkowych wyników online." : "Brak wyników dla tego zapytania.";
    host.appendChild(empty);
  } else {
    onlineTracks.forEach((tr) => appendRow(tr, onlineTracks));
  }
}

function bindFloatingSearch() {
  on($("#btn-live-search"), "click", () => openFloatingSearch());
  on($("#float-search-clear"), "click", () => {
    const inp = $("#float-search-input");
    if (inp) { inp.value = ""; inp.focus(); }
    runLiveSearch("");
  });
  const modal = $("#floating-search");
  on(modal, "click", (e) => { if (e.target === modal) closeFloatingSearch(); });
  on($("#float-search-input"), "input", (e) => runLiveSearch(e.target.value));
}

function renderOnlineView(container) {
  container.innerHTML = "";
  const header = document.createElement("div");
  header.className = "view-header";
  header.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;flex-wrap:wrap;";
  const title = document.createElement("h1");
  title.className = "view-title";
  title.textContent = "Online (YouTube / SoundCloud)";
  header.appendChild(title);

  const form = document.createElement("form");
  form.style.cssText = "display:flex;gap:8px;flex:1;max-width:560px;";
  const input = document.createElement("input");
  input.type = "text";
  input.value = state.onlineQuery;
  input.placeholder = "Szukaj utworu, artysty lub wklej link YouTube / SoundCloud…";
  input.style.cssText = "flex:1;background:#121316;border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:8px 12px;color:#f3f4f6;font-size:13px;outline:none;";
  const btn = document.createElement("button");
  btn.type = "submit";
  btn.className = "btn primary";
  btn.textContent = state.onlineLoading ? "Szukam…" : "Szukaj";
  btn.disabled = state.onlineLoading;
  form.append(input, btn);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    state.onlineQuery = q;
    state.onlineLoading = true;
    rerender();
    try {
      const res = await api.searchOnline(q);
      state.onlineResults = Array.isArray(res.tracks) ? res.tracks : [];
      if (!state.onlineResults.length) showToast("Brak wyników dla podanego zapytania.", "info");
    } catch (err) {
      showToast(err?.message || "Błąd wyszukiwania online", "error");
    } finally {
      state.onlineLoading = false;
      rerender();
    }
  });
  header.appendChild(form);
  container.appendChild(header);

  if (state.onlineLoading) {
    const p = document.createElement("div");
    p.className = "empty-state";
    p.textContent = "Wyszukiwanie w YouTube / SoundCloud…";
    container.appendChild(p);
    return;
  }

  if (!state.onlineResults.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "Wpisz nazwę utworu lub wklej link z YouTube / SoundCloud, aby odtwarzać bezpośrednio w Vyra (jak w SimpMusic).";
    container.appendChild(empty);
    return;
  }

  const list = document.createElement("div");
  list.style.cssText = "display:flex;flex-direction:column;gap:4px;";
  state.onlineResults.forEach((track) => {
    const row = document.createElement("div");
    row.className = "track-row track-item" + (engine.currentTrack?.id === track.id ? " active" : "");
    row.style.cssText = "display:grid;grid-template-columns:44px 1fr 140px 64px 115px;align-items:center;gap:12px;padding:8px 12px;border-radius:8px;cursor:pointer;border:1px solid rgba(255,255,255,0.05);background:#121316;";
    const cover = document.createElement("div");
    cover.style.cssText = `width:36px;height:36px;border-radius:6px;background:${coverGradient(track.id)};background-size:cover;background-position:center;`;
    if (track.hasCover) cover.style.backgroundImage = `url("${api.coverUrl(track.id)}")`;
    const meta = document.createElement("div");
    meta.style.cssText = "min-width:0;";
    const tEl = document.createElement("div");
    tEl.textContent = track.title;
    tEl.style.cssText = "font-size:13px;font-weight:500;color:#f3f4f6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
    const aEl = document.createElement("div");
    aEl.textContent = track.artist;
    aEl.style.cssText = "font-size:12px;color:#8a8f98;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
    meta.append(tEl, aEl);

    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = track.album || "ONLINE";

    const dur = document.createElement("span");
    dur.textContent = formatTime(track.duration);
    dur.style.cssText = "font-size:12px;color:#8a8f98;font-variant-numeric:tabular-nums;text-align:right;";

    const act = document.createElement("div");
    act.style.cssText = "display:flex;gap:6px;justify-content:flex-end;";
    const saveBtn = document.createElement("button");
    saveBtn.className = "btn";
    const saved = trackMap.has(track.id);
    saveBtn.textContent = saved ? "Zapisano" : "+ Biblioteka";
    saveBtn.disabled = saved;
    saveBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const lib = await guarded(() => api.saveOnlineTrack(track), "Nie udało się zapisać utworu");
      if (lib) {
        applyLibrary(lib);
        showToast(`Zapisano „${track.title}” w bibliotece.`, "success");
        rerender();
      }
    });
    act.appendChild(saveBtn);

    row.addEventListener("click", () => {
      engine.playTrack(track, state.onlineResults);
      showToast(`Ładowanie strumienia: ${track.title}…`, "info", 2000);
    });
    row.append(cover, meta, badge, dur, act);
    list.appendChild(row);
  });
  container.appendChild(list);
}

function updateNavCounts() {
  const set = (id, n) => { const el = document.getElementById(id); if (el) el.textContent = n ? String(n) : ""; };
  set("count-library", state.tracks.length);
  set("count-playlists", state.playlists.length);
  set("count-favorites", state.favorites.filter((id) => trackMap.has(id)).length);
  set("count-albums", new Set(state.tracks.map((t) => `${t.album || ""}\u0000${t.artist || ""}`)).size);
  set("count-queue", engine.queue.length);
  requestAnimationFrame(syncActiveNavPill);
}

// ---------------------------------------------------------------- player bar
const ui = {};
function cacheUi() {
  Object.assign(ui, {
    play: $("#btn-play"),
    prev: $("#btn-prev"),
    next: $("#btn-next"),
    shuffle: $("#btn-shuffle"),
    repeat: $("#btn-repeat"),
    like: $("#btn-like"),
    seek: $("#seek-bar"),
    volume: $("#volume-bar"),
    mute: $("#btn-mute"),
    eq: $("#btn-eq"),
    queue: $("#btn-queue"),
    addFolder: $("#btn-add-folder"),
    title: $any("#player-title", "#np-title", "#track-title", ".player-title"),
    artist: $any("#player-artist", "#np-artist", "#track-artist", ".player-artist"),
    cover: $any("#player-cover", "#np-cover", "#track-cover", ".player-cover"),
    elapsed: $any("#time-current", "#time-elapsed", "#current-time", ".time-current"),
    total: $any("#time-total", "#time-duration", "#total-time", ".time-total"),
    eqPanel: $any("#eq-drawer", "#eq-panel", ".eq-panel"),
    eqBands: $any("#eq-sliders", "#eq-bands", ".eq-bands"),
    eqPreset: $any("#eq-preset", "#eq-presets", ".eq-presets"),
    canvas: $("#visualizer-canvas"),
    searchTrigger: $any("#btn-search", "#btn-command", "#search-trigger", ".search-trigger"),
    settings: $any("#btn-settings", "#btn-gear", ".btn-settings"),
  });
}

const ICONS = {
  play: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11-6.86a1 1 0 0 0 0-1.7l-11-6.86A1 1 0 0 0 8 5.14z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
};

function updatePlayButton(playing) {
  if (!ui.play) return;
  ui.play.classList.toggle("playing", !!playing);
  ui.play.setAttribute("aria-label", playing ? "Pauza" : "Odtwórz");
  ui.play.title = playing ? "Pauza (Spacja)" : "Odtwórz (Spacja)";
  const use = ui.play.querySelector("use");
  if (use) {
    // index.html uses an SVG sprite: <use href="#icon-play">
    use.setAttribute("href", playing ? "#icon-pause" : "#icon-play");
  } else if (!ui.play.querySelector("[data-icon]")) {
    ui.play.innerHTML = playing ? ICONS.pause : ICONS.play;
  } else {
    ui.play.querySelectorAll("[data-icon]").forEach((el) => {
      el.hidden = el.dataset.icon !== (playing ? "pause" : "play");
    });
  }
}

function updateLikeButton() {
  if (!ui.like) return;
  const id = engine.currentTrack?.id;
  const liked = !!id && state.favorites.includes(id);
  ui.like.classList.toggle("active", liked);
  ui.like.classList.toggle("liked", liked);
  ui.like.setAttribute("aria-pressed", String(liked));
  ui.like.disabled = !id;
  ui.like.title = liked ? "Usuń z ulubionych (L)" : "Dodaj do ulubionych (L)";
}

function updateModeButtons() {
  if (ui.shuffle) {
    ui.shuffle.classList.toggle("active", engine.shuffle);
    ui.shuffle.setAttribute("aria-pressed", String(engine.shuffle));
    ui.shuffle.title = engine.shuffle ? "Losowo: wł." : "Losowo: wył.";
  }
  if (ui.repeat) {
    ui.repeat.classList.toggle("active", engine.repeat !== "off");
    ui.repeat.classList.toggle("repeat-one", engine.repeat === "one");
    ui.repeat.dataset.mode = engine.repeat;
    ui.repeat.setAttribute("aria-pressed", String(engine.repeat !== "off"));
    ui.repeat.title = { off: "Powtarzanie: wył.", all: "Powtarzaj wszystko", one: "Powtarzaj utwór" }[engine.repeat];
  }
}

const coverColorCache = new Map();

function extractClientCoverColors(url) {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const c = document.createElement("canvas");
          c.width = 16;
          c.height = 16;
          const ctx = c.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, 16, 16);
          const data = ctx.getImageData(0, 0, 16, 16).data;
          let r1 = 0, g1 = 0, b1 = 0, n1 = 0;
          let r2 = 0, g2 = 0, b2 = 0, n2 = 0;
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i], g = data[i + 1], b = data[i + 2];
            const max = Math.max(r, g, b), min = Math.min(r, g, b);
            const sat = max > 0 ? (max - min) / max : 0;
            const lum = (r + g + b) / 3;
            if (lum < 22 || lum > 240) continue;
            if (sat >= 0.25) { r1 += r; g1 += g; b1 += b; n1++; }
            else { r2 += r; g2 += g; b2 += b; n2++; }
          }
          const pick = (r, g, b, n, def) => n > 0 ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : def;
          const p = pick(r1, g1, b1, n1, pick(r2, g2, b2, n2, [130, 180, 220]));
          const s = n2 > 0 ? pick(r2, g2, b2, n2, p) : [Math.min(255, p[0] + 32), Math.max(40, p[1] - 18), Math.min(255, p[2] + 42)];
          const t = [Math.max(30, p[2]), Math.min(255, p[0] + 15), Math.max(30, p[1])];
          resolve({
            primary: `rgba(${p[0]}, ${p[1]}, ${p[2]}, 0.34)`,
            secondary: `rgba(${s[0]}, ${s[1]}, ${s[2]}, 0.24)`,
            tertiary: `rgba(${t[0]}, ${t[1]}, ${t[2]}, 0.16)`,
          });
        } catch { resolve(null); }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    } catch { resolve(null); }
  });
}

function applyAmbientColorsFromTrack(track) {
  if (!track) return;
  const setGlow = (a, b, c) => {
    document.documentElement.style.setProperty("--glow-a", a);
    document.documentElement.style.setProperty("--glow-b", b);
    document.documentElement.style.setProperty("--glow-c", c);
  };
  const fallback = () => {
    const h = hashString(track.id || track.title || "vyra") % 360;
    setGlow(
      `hsla(${h}, 72%, 56%, 0.32)`,
      `hsla(${(h + 46) % 360}, 66%, 50%, 0.22)`,
      `hsla(${(h + 96) % 360}, 60%, 46%, 0.15)`
    );
  };
  if (coverColorCache.has(track.id)) {
    const col = coverColorCache.get(track.id);
    if (col) setGlow(col.primary, col.secondary, col.tertiary);
    else fallback();
    return;
  }
  fallback();
  if (track.hasCover) {
    api.coverColors(track.id).then(async (res) => {
      let col = res && res.colors ? res.colors : null;
      if (!col) col = await extractClientCoverColors(api.coverUrl(track.id));
      coverColorCache.set(track.id, col);
      if (col && engine.currentTrack?.id === track.id) {
        setGlow(col.primary, col.secondary, col.tertiary);
      }
    }).catch(async () => {
      const col = await extractClientCoverColors(api.coverUrl(track.id));
      if (col) {
        coverColorCache.set(track.id, col);
        if (engine.currentTrack?.id === track.id) setGlow(col.primary, col.secondary, col.tertiary);
      }
    });
  }
}

function updateNowPlaying(track) {
  setText(ui.title, track ? track.title || "Bez tytułu" : "Nic nie gra");
  setText(ui.artist, track ? track.artist || "Nieznany wykonawca" : "Wybierz utwór z biblioteki");
  if (ui.artist) {
    ui.artist.classList.toggle("artist-link", !!(track && track.artist));
    ui.artist.title = track && track.artist ? `Pokaż artystę: ${track.artist}` : "";
  }
  if (ui.cover) {
    const seed = track ? `${track.album || ""}${track.artist || ""}${track.id}` : "vyra";
    ui.cover.style.background = coverGradient(seed);
    ui.cover.style.backgroundSize = "cover";
    ui.cover.style.backgroundPosition = "center";
    if (track && track.hasCover) {
      const url = api.coverUrl(track.id);
      if (ui.cover.tagName === "IMG") {
        ui.cover.onerror = () => { ui.cover.onerror = null; ui.cover.removeAttribute("src"); };
        ui.cover.src = url;
      } else {
        const img = new Image();
        img.onload = () => { if (engine.currentTrack?.id === track.id) ui.cover.style.background = `center / cover no-repeat url("${url}")`; };
        img.src = url;
      }
    } else if (ui.cover.tagName === "IMG") {
      ui.cover.removeAttribute("src");
    }
  }
  if (ui.seek) ui.seek.disabled = !track;
  document.title = track ? `${track.title || "Bez tytułu"} · ${track.artist || ""} — Vyra` : "Vyra";
  applyAmbientColorsFromTrack(track);
  updateLikeButton();
  updateMediaSession(track);
  if (!track || currentLyrics.trackId !== track.id) {
    currentLyrics = { trackId: null, synced: [], plain: "", source: "" };
    activeLyricIndex = -1;
  }
  if (lyricsOpen) loadLyricsForTrack(track);
  if (queueOpen) renderQueueDrawer();
  if (zenOpen) updateZenView();
}

let seeking = false;
let showRemainingTime = true;
function formatRightTimer(currentTime, duration) {
  const d = Math.max(0, Number(duration) || 0);
  if (!d) return "0:00";
  if (showRemainingTime) {
    const rem = Math.max(0, d - (Number(currentTime) || 0));
    return `-${formatTime(rem)}`;
  }
  return formatTime(d);
}
function updateTime({ currentTime, duration }) {
  setText(ui.elapsed, formatTime(currentTime));
  setText(ui.total, formatRightTimer(currentTime, duration));
  const d = duration > 0 ? duration : 0;
  const pct = d ? Math.max(0, Math.min(100, (currentTime / d) * 100)) : 0;
  if (ui.seek && !seeking) {
    ui.seek.max = String(d || 1);
    ui.seek.step = "0.1";
    ui.seek.value = String(d ? Math.min(currentTime, d) : 0);
    setRangeProgress(ui.seek, pct);
  }
  const miniFill = document.getElementById("m-mini-progress-fill");
  if (miniFill) miniFill.style.width = `${pct.toFixed(2)}%`;
  if (zenOpen) {
    updateZenTime(currentTime, duration);
    const zt = $("#zen-time-total");
    if (zt) zt.textContent = formatRightTimer(currentTime, duration);
    const fsFill = document.getElementById("zen-lyrics-fs-progress");
    if (fsFill) fsFill.style.width = `${pct.toFixed(2)}%`;
  }
  if (lyricsOpen || zenOpen) syncLyricsHighlight(currentTime);
}

function setRangeProgress(el, pct) {
  if (el) el.style.setProperty("--progress", `${Math.max(0, Math.min(100, pct)).toFixed(2)}%`);
}

/** volume range may be 0..1 or 0..100 depending on markup */
function volumeScale() {
  const max = Number(ui.volume?.max);
  return Number.isFinite(max) && max > 1 ? max : 1;
}

function updateVolumeUi({ volume, muted }) {
  if (ui.volume) {
    const v = muted ? 0 : volume;
    ui.volume.value = String(v * volumeScale());
    setRangeProgress(ui.volume, v * 100);
  }
  if (ui.mute) {
    ui.mute.classList.toggle("muted", muted || volume === 0);
    ui.mute.classList.toggle("active", muted);
    ui.mute.setAttribute("aria-pressed", String(muted));
    ui.mute.title = muted ? "Wyłącz wyciszenie (M)" : "Wycisz (M)";
    ui.mute.dataset.level = muted || volume === 0 ? "0" : volume < 0.5 ? "1" : "2";
  }
}

function bindPlayerBar() {
  on(ui.play, "click", () => {
    if (!engine.currentTrack && !engine.queue.length && state.tracks.length) actions.playTrack(state.tracks[0], state.tracks);
    else engine.togglePlay();
  });
  on(ui.prev, "click", () => engine.prev());
  on(ui.next, "click", () => engine.next());
  on(ui.shuffle, "click", () => {
    const s = engine.toggleShuffle();
    showToast(s ? "Odtwarzanie losowe włączone." : "Odtwarzanie losowe wyłączone.", "info", 1500);
  });
  on(ui.repeat, "click", () => {
    const r = engine.cycleRepeat();
    showToast({ off: "Powtarzanie wyłączone.", all: "Powtarzanie całej kolejki.", one: "Powtarzanie jednego utworu." }[r], "info", 1500);
  });
  on(ui.like, "click", () => actions.toggleFavorite());
  on(ui.artist, "click", () => { if (engine.currentTrack?.artist) actions.openArtist(engine.currentTrack.artist); });
  on(ui.mute, "click", () => engine.toggleMute());
  on(ui.eq, "click", () => toggleEqPanel());
  on($("#btn-lyrics"), "click", () => toggleLyricsPanel());
  on($("#btn-lyrics-close"), "click", () => toggleLyricsPanel(false));
  on(ui.queue, "click", () => toggleQueuePanel());
  on($("#btn-queue-close"), "click", () => toggleQueuePanel(false));
  on(ui.cover, "click", () => { if (engine.currentTrack) toggleZenMode(true, ui.cover); });
  on(ui.cover, "keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && engine.currentTrack) { e.preventDefault(); toggleZenMode(true, ui.cover); } });
  on($("#btn-share-track"), "click", () => {
    const tr = engine.currentTrack;
    if (!tr) { showToast("Najpierw włącz jakiś utwór.", "info"); return; }
    const txt = `🎵 Słucham teraz: ${tr.title || "Bez tytułu"} — ${tr.artist || "Nieznany wykonawca"} w Vyra`;
    navigator.clipboard?.writeText(txt).then(
      () => showToast("Skopiowano utwór do schowka!", "success", 2000),
      () => showToast(txt, "info", 3200)
    );
  });
  bindSpeedAndSleep();
  bindZenMode();
  on($("#btn-queue-clear"), "click", () => { actions.clearQueue(); renderQueueDrawer(); });
  on(ui.addFolder, "click", () => actions.addFolder());
  on(ui.searchTrigger, "click", () => actions.openCommandPalette());
  on(ui.settings, "click", () => {
    state.settingsMobilePage = null;
    state.settingsMobileSearchOpen = false;
    state.settingsSearch = "";
    actions.setView("settings");
  });

  if (ui.seek) {
    const tip = $("#seek-tooltip");
    on(ui.seek, "pointermove", (e) => {
      if (!tip || !engine.duration) return;
      const rect = ui.seek.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      tip.textContent = formatTime(ratio * engine.duration);
      tip.style.left = `${(ratio * 100).toFixed(1)}%`;
      tip.hidden = false;
    });
    on(ui.seek, "pointerleave", () => { if (tip) tip.hidden = true; });
    on(ui.seek, "input", () => {
      seeking = true;
      const d = engine.duration;
      const v = Number(ui.seek.value) || 0;
      setText(ui.elapsed, formatTime(v));
      setText(ui.total, formatRightTimer(v, d));
      setRangeProgress(ui.seek, d ? (v / d) * 100 : 0);
    });
    on(ui.seek, "change", () => {
      engine.seek(Number(ui.seek.value) || 0);
      seeking = false;
    });
    on(ui.seek, "pointerup", () => { if (seeking) { engine.seek(Number(ui.seek.value) || 0); seeking = false; } });
  }
  const toggleRemaining = () => {
    showRemainingTime = !showRemainingTime;
    updateTime({ currentTime: engine.currentTime, duration: engine.duration });
    showToast(showRemainingTime ? "Pokazywanie pozostałego czasu utworu" : "Pokazywanie łącznego czasu utworu", "info", 1400);
  };
  on(ui.total, "click", toggleRemaining);
  on($("#zen-time-total"), "click", toggleRemaining);

  if (ui.volume) {
    on(ui.volume, "input", () => engine.setVolume((Number(ui.volume.value) || 0) / volumeScale()));
    on(ui.volume, "wheel", (e) => {
      e.preventDefault();
      engine.setVolume(engine.volume + (e.deltaY < 0 ? 0.05 : -0.05));
    }, { passive: false });
  }

  // Top nav
  $$("[data-view]").forEach((el) => {
    on(el, "click", (e) => {
      e.preventDefault();
      actions.setView(el.dataset.view);
    });
  });

  document.addEventListener("vyra:navigate", (e) => {
    const d = e.detail || {};
    if (d.view) actions.setView(d.view, d.params || {});
  });
}

// ---------------------------------------------------------------- EQ panel + visualizer (3 tabs)
let eqOpen = false;
let activeEqCategory = "Enhance";
let vizRaf = 0;

function renderEqPresetPills() {
  const host = $("#eq-preset-pills");
  if (!host) return;
  host.innerHTML = "";
  if (activeEqCategory === "Moje") {
    const customs = state.settings.customEqPresets || {};
    const names = Object.keys(customs);
    if (!names.length) {
      host.innerHTML = `<span style="font-size:12px;color:var(--muted);padding:4px 2px">Brak własnych ustawień — ustaw suwaki i kliknij „+ Zapisz własne”.</span>`;
      return;
    }
    names.forEach((name) => {
      const wrap = document.createElement("span");
      wrap.className = "eq-pill-wrap";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "eq-pill" + (engine.eqPreset === name ? " active" : "");
      btn.dataset.customPreset = name;
      btn.textContent = name;
      btn.addEventListener("click", () => {
        const bands = customs[name];
        if (Array.isArray(bands) && bands.length === 10) {
          engine.setEqBands(bands, name);
          showToast(`Załadowano własny preset: ${name}`, "success", 1600);
          renderEqPresetPills();
        }
      });
      const del = document.createElement("button");
      del.type = "button";
      del.className = "eq-pill-del";
      del.title = `Usuń ${name}`;
      del.textContent = "×";
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        const next = { ...(state.settings.customEqPresets || {}) };
        delete next[name];
        updateSettings({ customEqPresets: next });
        renderEqPresetPills();
        showToast(`Usunięto preset: ${name}`, "info", 1500);
      });
      wrap.append(btn, del);
      host.appendChild(wrap);
    });
    return;
  }
  const group = EQ_CATEGORIES[activeEqCategory] || EQ_CATEGORIES.Enhance;
  Object.keys(group).forEach((name) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "eq-pill" + (engine.eqPreset === name ? " active" : "");
    btn.dataset.preset = name;
    btn.textContent = name;
    host.appendChild(btn);
  });
}

function openCustomEqSaveRow() {
  const host = $("#eq-preset-pills");
  if (!host) return;
  if ($("#eq-custom-save-row", host)) return;
  const row = document.createElement("div");
  row.id = "eq-custom-save-row";
  row.style.cssText = "display:flex;gap:6px;width:100%;margin-top:6px;align-items:center;";
  const inp = document.createElement("input");
  inp.type = "text";
  inp.placeholder = "Nazwa ustawienia (np. Mój Bas)…";
  inp.style.flex = "1";
  const ok = document.createElement("button");
  ok.type = "button";
  ok.className = "btn primary";
  ok.textContent = "Zapisz";
  const saveNow = () => {
    const name = inp.value.trim();
    if (!name) { showToast("Wpisz nazwę ustawienia.", "error", 1600); inp.focus(); return; }
    const next = { ...(state.settings.customEqPresets || {}), [name]: [...engine.eqBands] };
    updateSettings({ customEqPresets: next, eqPreset: name });
    engine.eqPreset = name;
    activeEqCategory = "Moje";
    $$("[data-eq-cat]").forEach((t) => {
      const a = t.dataset.eqCat === "Moje";
      t.classList.toggle("active", a);
      t.setAttribute("aria-selected", String(a));
    });
    renderEqPresetPills();
    showToast(`Zapisano własny preset EQ: „${name}”`, "success", 2000);
  };
  ok.addEventListener("click", saveNow);
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") saveNow(); if (e.key === "Escape") row.remove(); });
  row.append(inp, ok);
  host.appendChild(row);
  inp.focus();
}

function buildEqControls() {
  $$("[data-eq-band]").forEach((input) => {
    on(input, "input", () => engine.setEqBand(Number(input.dataset.eqBand), Number(input.value)));
    on(input, "dblclick", () => engine.setEqBand(Number(input.dataset.eqBand), 0));
  });

  on($("#eq-save-custom"), "click", openCustomEqSaveRow);

  const eqToggle = $("#eq-toggle");
  if (eqToggle) {
    eqToggle.checked = engine.eqEnabled;
    on(eqToggle, "change", () => {
      engine.setEqEnabled(eqToggle.checked);
      updateSettings({ eqEnabled: eqToggle.checked });
    });
  }

  $$("[data-eq-cat]").forEach((tab) => {
    on(tab, "click", () => {
      activeEqCategory = tab.dataset.eqCat;
      $$("[data-eq-cat]").forEach((t) => {
        const active = t.dataset.eqCat === activeEqCategory;
        t.classList.toggle("active", active);
        t.setAttribute("aria-selected", String(active));
      });
      renderEqPresetPills();
    });
  });

  renderEqPresetPills();

  document.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-preset]");
    if (btn && EQ_PRESETS[btn.dataset.preset]) actions.applyPreset(btn.dataset.preset);
  });

  const reset = $any("#eq-reset", "#btn-eq-reset");
  on(reset, "click", () => actions.applyPreset("Flat"));
  const close = $any("#eq-close", "#btn-eq-close");
  on(close, "click", () => toggleEqPanel(false));
}

function updateEqCurveSvg(bands) {
  const line = $("#eq-curve-line");
  const area = $("#eq-curve-area");
  if (!line || !area || !Array.isArray(bands) || bands.length !== 10) return;
  const W = 440, H = 50, padX = 22, padY = 7;
  const pts = bands.map((g, i) => {
    const x = padX + (i / 9) * (W - padX * 2);
    const norm = Math.max(-12, Math.min(12, Number(g) || 0)) / 12;
    const y = H / 2 - norm * (H / 2 - padY);
    return [x, y];
  });
  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const mx = ((x0 + x1) / 2).toFixed(1);
    d += ` C ${mx} ${y0.toFixed(1)}, ${mx} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  line.setAttribute("d", d);
  area.setAttribute("d", `${d} L ${pts[pts.length - 1][0].toFixed(1)} ${H} L ${pts[0][0].toFixed(1)} ${H} Z`);
}

function updateEqUi({ bands, preset, enabled }) {
  bands.forEach((g, i) => {
    const input = $(`[data-eq-band="${i}"]`);
    if (input && Number(input.value) !== g) input.value = String(g);
    const val = $(`[data-eq-value="${i}"]`);
    if (val) {
      val.textContent = `${g > 0 ? "+" : ""}${Number.isInteger(g) ? g : g.toFixed(1)}`;
      val.classList.toggle("zero", g === 0);
    }
  });
  updateEqCurveSvg(bands);
  const isEnabled = enabled !== undefined ? !!enabled : engine.eqEnabled;
  const eqToggle = $("#eq-toggle");
  if (eqToggle) eqToggle.checked = isEnabled;
  if (ui.eqPanel) ui.eqPanel.classList.toggle("eq-bypassed", !isEnabled);
  $$("[data-preset]").forEach((b) => b.classList.toggle("active", b.dataset.preset === preset));
}

function toggleEqPanel(force) {
  const want = typeof force === "boolean" ? force : !eqOpen;
  if (want === eqOpen) return;
  eqOpen = want;
  if (eqOpen && lyricsOpen) toggleLyricsPanel(false);
  if (eqOpen && queueOpen) toggleQueuePanel(false);
  if (eqOpen && tempoOpen) toggleTempoPanel(false);
  if (ui.eqPanel) {
    ui.eqPanel.classList.toggle("open", eqOpen);
    ui.eqPanel.setAttribute("aria-hidden", String(!eqOpen));
    animatePanelSuction(ui.eqPanel, ui.eq, eqOpen);
  }
  document.body.classList.toggle("eq-open", eqOpen);
  if (ui.eq) { ui.eq.classList.toggle("active", eqOpen); ui.eq.setAttribute("aria-pressed", String(eqOpen)); }
  if (eqOpen) startVisualizer(); else stopVisualizer();
}

// ---------------------------------------------------------------- Floating Queue Drawer
let queueOpen = false;

function toggleQueuePanel(force) {
  const want = typeof force === "boolean" ? force : !queueOpen;
  if (want === queueOpen) return;
  queueOpen = want;
  if (queueOpen && eqOpen) toggleEqPanel(false);
  if (queueOpen && lyricsOpen) toggleLyricsPanel(false);
  if (queueOpen && tempoOpen) toggleTempoPanel(false);
  const drawer = $("#queue-drawer");
  if (queueOpen) renderQueueDrawer();
  if (drawer) animatePanelSuction(drawer, ui.queue, queueOpen);
  if (ui.queue) {
    ui.queue.classList.toggle("active", queueOpen);
    ui.queue.setAttribute("aria-pressed", String(queueOpen));
  }
}

function renderQueueDrawer() {
  const body = $("#queue-drawer-body");
  const sub = $("#queue-count-sub");
  if (!body) return;
  const items = engine.queue || [];
  const idx = engine.currentIndex;
  if (sub) sub.textContent = `${items.length} ${items.length === 1 ? "utwór" : "utw."} w kolejce`;
  body.innerHTML = "";

  const current = idx >= 0 && idx < items.length ? items[idx] : engine.currentTrack;
  if (!current && !items.length) {
    body.innerHTML = `<div class="lyrics-empty">Kolejka jest pusta. Odtwórz lub dodaj utwór.</div>`;
    return;
  }

  let dragFromIdx = null;
  const makeRow = (track, queueIdx, isNow) => {
    const row = document.createElement("div");
    row.className = "queue-drawer-item" + (isNow ? " now" : " draggable-row");
    if (!isNow && queueIdx >= 0) {
      row.draggable = true;
      row.dataset.queueIdx = String(queueIdx);
      const grip = document.createElement("span");
      grip.className = "drag-handle";
      grip.title = "Przeciągnij, aby zmienić kolejność";
      grip.textContent = "⋮⋮";
      row.appendChild(grip);

      row.addEventListener("dragstart", (e) => {
        dragFromIdx = queueIdx;
        row.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        try { e.dataTransfer.setData("text/plain", String(queueIdx)); } catch {}
      });
      row.addEventListener("dragend", () => {
        dragFromIdx = null;
        row.classList.remove("dragging");
        body.querySelectorAll(".drag-over-top,.drag-over-bottom").forEach((el) => el.classList.remove("drag-over-top", "drag-over-bottom"));
      });
      row.addEventListener("dragover", (e) => {
        if (dragFromIdx === null || dragFromIdx === queueIdx) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const rect = row.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        row.classList.toggle("drag-over-bottom", after);
        row.classList.toggle("drag-over-top", !after);
      });
      row.addEventListener("dragleave", () => {
        row.classList.remove("drag-over-top", "drag-over-bottom");
      });
      row.addEventListener("drop", (e) => {
        e.preventDefault();
        const rect = row.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        row.classList.remove("drag-over-top", "drag-over-bottom");
        if (dragFromIdx === null || dragFromIdx === queueIdx) return;
        let targetIdx = after ? queueIdx + 1 : queueIdx;
        if (dragFromIdx < targetIdx) targetIdx--;
        engine.moveInQueue(dragFromIdx, targetIdx);
        dragFromIdx = null;
      });
    }
    const cov = document.createElement("div");
    cov.className = "queue-drawer-cover";
    cov.style.background = coverGradient(track.id);
    if (track.hasCover) cov.style.backgroundImage = `url("${api.coverUrl(track.id)}")`;
    const meta = document.createElement("div");
    meta.style.minWidth = "0";
    const qt = document.createElement("div");
    qt.className = "queue-drawer-title";
    qt.textContent = track.title || "Bez tytułu";
    const qa = document.createElement("div");
    qa.className = "queue-drawer-artist" + (track.artist ? " artist-link" : "");
    qa.textContent = track.artist || "";
    if (track.artist) {
      qa.title = `Pokaż artystę: ${track.artist}`;
      qa.addEventListener("click", (e) => { e.stopPropagation(); toggleQueuePanel(false); actions.openArtist(track.artist); });
    }
    meta.append(qt, qa);
    const dur = document.createElement("span");
    dur.className = "queue-drawer-dur";
    dur.textContent = formatTime(track.duration);
    row.append(cov, meta, dur);

    if (!isNow && queueIdx >= 0) {
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "queue-drawer-rm";
      rm.title = "Usuń z kolejki";
      rm.innerHTML = `<svg class="icon" style="width:14px;height:14px" aria-hidden="true"><use href="#icon-close"/></svg>`;
      rm.addEventListener("click", (e) => {
        e.stopPropagation();
        engine.removeFromQueue(queueIdx);
      });
      row.appendChild(rm);
      row.addEventListener("click", () => engine.playIndex(queueIdx));
    } else {
      const sp = document.createElement("span");
      row.appendChild(sp);
    }
    return row;
  };

  if (current) {
    const lbl = document.createElement("div");
    lbl.className = "queue-drawer-label";
    lbl.textContent = "Teraz odtwarzane";
    body.appendChild(lbl);
    body.appendChild(makeRow(current, idx, true));
  }

  const upcoming = items.map((t, i) => ({ t, i })).filter(({ i }) => i > idx);
  const upLbl = document.createElement("div");
  upLbl.className = "queue-drawer-label";
  upLbl.textContent = upcoming.length ? `Następne (${upcoming.length})` : "Brak kolejnych utworów";
  body.appendChild(upLbl);
  upcoming.forEach(({ t, i }) => body.appendChild(makeRow(t, i, false)));
}

// ---------------------------------------------------------------- Lyrics Drawer
let lyricsOpen = false;
let currentLyrics = { trackId: null, synced: [], plain: "", source: "" };
let activeLyricIndex = -1;

function toggleLyricsPanel(force) {
  const want = typeof force === "boolean" ? force : !lyricsOpen;
  if (want === lyricsOpen) return;
  lyricsOpen = want;
  if (lyricsOpen && eqOpen) toggleEqPanel(false);
  if (lyricsOpen && queueOpen) toggleQueuePanel(false);
  if (lyricsOpen && tempoOpen) toggleTempoPanel(false);
  const drawer = $("#lyrics-drawer");
  const btn = $("#btn-lyrics");
  if (lyricsOpen) loadLyricsForTrack(engine.currentTrack);
  if (drawer) animatePanelSuction(drawer, btn, lyricsOpen);
  if (btn) {
    btn.classList.toggle("active", lyricsOpen);
    btn.setAttribute("aria-pressed", String(lyricsOpen));
  }
}

let lyricsReqSeq = 0;

async function loadLyricsForTrack(track) {
  const body = $("#lyrics-body");
  const heading = $("#lyrics-heading");
  const sub = $("#lyrics-sub");
  const cover = $("#lyrics-cover");
  const srcEl = $("#lyrics-source");
  const zenBody = $("#zen-lyrics-body");
  if (!body) return;

  if (!track) {
    lyricsReqSeq++;
    currentLyrics = { trackId: null, synced: [], plain: "", source: "" };
    activeLyricIndex = -1;
    setText(heading, "Tekst piosenki");
    setText(sub, "Wybierz utwór");
    setText(srcEl, "");
    setText($("#zen-lyrics-source"), "");
    if (cover) cover.style.backgroundImage = "";
    body.innerHTML = `<div class="lyrics-empty">Włącz utwór, aby zobaczyć tekst piosenki.</div>`;
    if (zenBody) zenBody.innerHTML = `<div class="lyrics-empty">Włącz utwór, aby zobaczyć tekst piosenki.</div>`;
    return;
  }

  setText(heading, track.title || "Bez tytułu");
  setText(sub, track.artist || "");
  const drawer = $("#lyrics-drawer");
  if (cover) {
    cover.style.background = coverGradient(track.id);
    if (track.hasCover) {
      const cUrl = api.coverUrl(track.id);
      cover.style.backgroundImage = `url("${cUrl}")`;
      if (drawer) drawer.style.setProperty("--lyrics-bg-img", `url("${cUrl}")`);
    } else {
      cover.style.backgroundImage = "";
      if (drawer) drawer.style.removeProperty("--lyrics-bg-img");
    }
  }

  if (currentLyrics.trackId === track.id) {
    setText(srcEl, currentLyrics.source);
    setText($("#zen-lyrics-source"), currentLyrics.source);
    renderLyricsBody();
    return;
  }

  const reqId = ++lyricsReqSeq;
  currentLyrics = { trackId: null, synced: [], plain: "", source: "" };
  activeLyricIndex = -1;
  setText(srcEl, "");
  setText($("#zen-lyrics-source"), "");
  body.innerHTML = `<div class="lyrics-empty">Szukanie tekstu piosenki…</div>`;
  if (zenBody) zenBody.innerHTML = `<div class="lyrics-empty">Szukanie tekstu piosenki…</div>`;

  try {
    const data = await api.lyrics(track.id);
    if (reqId !== lyricsReqSeq || engine.currentTrack?.id !== track.id) return;
    currentLyrics = {
      trackId: track.id,
      synced: Array.isArray(data.synced) ? data.synced : [],
      plain: data.plain || "",
      source: data.source || "",
    };
    setText(srcEl, currentLyrics.source);
    setText($("#zen-lyrics-source"), currentLyrics.source);
    renderLyricsBody();
  } catch {
    if (reqId !== lyricsReqSeq || engine.currentTrack?.id !== track.id) return;
    body.innerHTML = `<div class="lyrics-empty">Nie udało się pobrać tekstu dla tego utworu.</div>`;
    if (zenBody) zenBody.innerHTML = `<div class="lyrics-empty">Nie udało się pobrać tekstu dla tego utworu.</div>`;
  }
}

const lyricsScrollRafs = new WeakMap();
const lyricsUserScrollUntilMap = new WeakMap();

function smoothScrollLyricsTo(container, targetTop) {
  if (!container) return;
  const prevRaf = lyricsScrollRafs.get(container);
  if (prevRaf) cancelAnimationFrame(prevRaf);
  const startTop = container.scrollTop;
  const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
  const clamped = Math.max(0, Math.min(maxTop, targetTop));
  const delta = clamped - startTop;
  if (Math.abs(delta) < 1) return;
  const duration = 520;
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / duration);
    const ease = 1 - Math.pow(1 - p, 4);
    container.scrollTop = startTop + delta * ease;
    if (p < 1) lyricsScrollRafs.set(container, requestAnimationFrame(step));
    else lyricsScrollRafs.delete(container);
  };
  lyricsScrollRafs.set(container, requestAnimationFrame(step));
}

function populateLyricsContainer(container) {
  if (!container) return;
  if (!container.dataset.wheelBound) {
    container.dataset.wheelBound = "1";
    const pauseAutoScroll = () => {
      lyricsUserScrollUntilMap.set(container, performance.now() + 3000);
      const prevRaf = lyricsScrollRafs.get(container);
      if (prevRaf) { cancelAnimationFrame(prevRaf); lyricsScrollRafs.delete(container); }
    };
    container.addEventListener("wheel", pauseAutoScroll, { passive: true });
    container.addEventListener("touchstart", pauseAutoScroll, { passive: true });
  }
  container.innerHTML = "";
  if (currentLyrics.synced.length) {
    currentLyrics.synced.forEach((line, idx) => {
      const el = document.createElement("div");
      el.className = "lyric-line";
      el.dataset.lyricIdx = String(idx);
      el.textContent = line.text || "♪";
      el.addEventListener("click", (e) => {
        if (container.id === "zen-lyrics-body" && !zenLyricsFullscreen) {
          e.stopPropagation();
          setZenLyricsFullscreen(true);
          return;
        }
        lyricsUserScrollUntilMap.set(container, 0);
        engine.seek(line.time);
      });
      container.appendChild(el);
    });
  } else if (currentLyrics.plain) {
    const pre = document.createElement("div");
    pre.className = "lyric-plain";
    pre.textContent = currentLyrics.plain;
    container.appendChild(pre);
  } else {
    const empty = document.createElement("div");
    empty.className = "lyrics-empty";
    empty.textContent = "Brak tekstu dla tego utworu.";
    container.appendChild(empty);
  }
}

function renderLyricsBody() {
  populateLyricsContainer($("#lyrics-body"));
  populateLyricsContainer($("#zen-lyrics-body"));
  activeLyricIndex = -1;
  syncLyricsHighlight(engine.currentTime);
}

function syncLyricsContainer(container, idx) {
  if (!container) return;
  const nodes = container.querySelectorAll(".lyric-line");
  if (!nodes.length) return;
  nodes.forEach((node, i) => {
    const dist = idx < 0 ? 2 : Math.abs(i - idx);
    node.classList.toggle("active", i === idx);
    node.classList.toggle("past", i < idx);
    node.dataset.dist = dist === 0 ? "0" : dist === 1 ? "1" : dist === 2 ? "2" : "far";
  });
  const until = lyricsUserScrollUntilMap.get(container) || 0;
  if (idx >= 0 && nodes[idx] && performance.now() > until) {
    const el = nodes[idx];
    const targetTop = el.offsetTop - container.clientHeight * 0.42 + el.offsetHeight / 2;
    smoothScrollLyricsTo(container, targetTop);
  }
}

function syncLyricsHighlight(timeSec) {
  if (!currentLyrics.synced.length) return;
  const lines = currentLyrics.synced;
  let idx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].time <= timeSec + 0.18) idx = i;
    else break;
  }
  if (idx === activeLyricIndex) return;
  activeLyricIndex = idx;
  if (lyricsOpen) syncLyricsContainer($("#lyrics-body"), idx);
  if (zenOpen) syncLyricsContainer($("#zen-lyrics-body"), idx);
}

// ---------------------------------------------------------------- Tempo & Vibe Drawer + Sleep Timer
const TEMPO_PRESETS = {
  normal:    { rate: 1.0,  linkPitch: false, reverb: false, mix: 0.42, label: "Normalny" },
  slowed:    { rate: 0.84, linkPitch: true,  reverb: true,  mix: 0.46, label: "Slowed + Reverb" },
  nightcore: { rate: 1.24, linkPitch: true,  reverb: false, mix: 0.42, label: "Nightcore" },
  chill:     { rate: 0.90, linkPitch: false, reverb: false, mix: 0.42, label: "0.90×" },
  fast:      { rate: 1.15, linkPitch: false, reverb: false, mix: 0.42, label: "1.15×" },
  boost:     { rate: 1.25, linkPitch: false, reverb: false, mix: 0.42, label: "1.25×" },
};
let tempoOpen = false;
let sleepEndAt = 0;
let sleepAfterTrack = false;
let sleepInterval = 0;

function toggleTempoPanel(force) {
  const want = typeof force === "boolean" ? force : !tempoOpen;
  if (want === tempoOpen) return;
  tempoOpen = want;
  if (tempoOpen && eqOpen) toggleEqPanel(false);
  if (tempoOpen && queueOpen) toggleQueuePanel(false);
  if (tempoOpen && lyricsOpen) toggleLyricsPanel(false);
  const drawer = $("#tempo-drawer");
  const btn = $("#btn-speed");
  if (tempoOpen) updateTempoUi(engine.getTempoState());
  if (drawer) animatePanelSuction(drawer, btn, tempoOpen);
  if (btn) btn.setAttribute("aria-pressed", String(tempoOpen));
}

function buildTickRuler(container, count = 35) {
  if (!container) return;
  container.innerHTML = "";
  const mid = Math.floor(count / 2);
  for (let i = 0; i < count; i++) {
    const tick = document.createElement("span");
    tick.className = "tempo-tick" + (i === mid || i % 5 === 0 ? " major" : "");
    container.appendChild(tick);
  }
}

function highlightRulerTick(container, norm01) {
  if (!container) return;
  const ticks = container.children;
  if (!ticks.length) return;
  const idx = Math.max(0, Math.min(ticks.length - 1, Math.round(norm01 * (ticks.length - 1))));
  for (let i = 0; i < ticks.length; i++) {
    ticks[i].classList.toggle("active", i === idx);
  }
}

function bindRulerDrag(wrap, min, max, step, onValue) {
  if (!wrap) return;
  const updateFromClientX = (clientX) => {
    const r = wrap.getBoundingClientRect();
    if (!r.width) return;
    const p = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    const raw = min + p * (max - min);
    const snapped = Math.round(raw / step) * step;
    onValue(Math.max(min, Math.min(max, Number(snapped.toFixed(2)))));
  };
  let dragging = false;
  wrap.addEventListener("pointerdown", (e) => {
    dragging = true;
    wrap.setPointerCapture?.(e.pointerId);
    updateFromClientX(e.clientX);
  });
  wrap.addEventListener("pointermove", (e) => { if (dragging) updateFromClientX(e.clientX); });
  wrap.addEventListener("pointerup", () => { dragging = false; });
  wrap.addEventListener("pointercancel", () => { dragging = false; });
  wrap.addEventListener("wheel", (e) => {
    e.preventDefault();
    const cur = Number(wrap.getAttribute("aria-valuenow")) || 0;
    const next = cur + (e.deltaY < 0 ? step : -step);
    onValue(Math.max(min, Math.min(max, Number(next.toFixed(2)))));
  }, { passive: false });
}

function updateTempoUi(t) {
  const rate = t.rate;
  const st = t.semitones;
  const isModified = Math.abs(rate - 1) > 0.005 || t.reverbEnabled;
  const speedBtn = $("#btn-speed");
  if (speedBtn) {
    const shortRate = Number.isInteger(rate) ? `${rate}×` : `${rate.toFixed(2).replace(/0$/, "")}×`;
    speedBtn.textContent = t.reverbEnabled && Math.abs(rate - 1) <= 0.005 ? "✦" : shortRate;
    speedBtn.classList.toggle("active", isModified || tempoOpen);
  }
  const zenTag = $("#zen-tempo-tag");
  if (zenTag) {
    if (isModified) {
      const parts = [];
      if (Math.abs(rate - 1) > 0.005) parts.push(`×${rate.toFixed(2)}`);
      if (t.reverbEnabled) parts.push("Pogłos ✦");
      zenTag.textContent = parts.join(" · ");
      zenTag.hidden = false;
    } else {
      zenTag.hidden = true;
    }
  }
  setText($("#tempo-value-pill"), `×${rate.toFixed(2)}`);
  setText($("#tempo-speed-hint"), Math.abs(rate - 1) < 0.01 ? "Oryginalne tempo" : rate < 1 ? "Zwolnione brzmienie" : "Przyspieszone tempo");
  setText($("#pitch-value-pill"), `${st > 0 ? "+" : ""}${st.toFixed(1)} st`);
  setText($("#pitch-hint"), t.linkPitch ? (Math.abs(st) < 0.1 ? "Tryb winylu (0.0 st)" : "Powiązane z tempem") : "Zablokowana tonacja");

  const tempoRuler = $("#tempo-ruler");
  if (tempoRuler) tempoRuler.setAttribute("aria-valuenow", String(rate));
  highlightRulerTick($("#tempo-ruler-ticks"), (rate - 0.5) / 1.5);

  const pitchRuler = $("#pitch-ruler");
  if (pitchRuler) pitchRuler.setAttribute("aria-valuenow", String(st));
  highlightRulerTick($("#pitch-ruler-ticks"), (st + 12) / 24);

  const linkEl = $("#tempo-link-pitch");
  if (linkEl) linkEl.checked = !!t.linkPitch;
  const keepEl = $("#tempo-keep-next");
  if (keepEl) keepEl.checked = !!t.keepForNext;
  const revEl = $("#tempo-reverb-toggle");
  if (revEl) revEl.checked = !!t.reverbEnabled;
  const revDepth = $("#tempo-reverb-depth");
  if (revDepth) revDepth.hidden = !t.reverbEnabled;
  const revMix = $("#tempo-reverb-mix");
  const pct = Math.round((t.reverbMix || 0.42) * 100);
  if (revMix) revMix.value = String(pct);
  setText($("#tempo-reverb-pct"), `${pct}%`);

  $$("[data-tempo-preset]").forEach((chip) => {
    const p = TEMPO_PRESETS[chip.dataset.tempoPreset];
    const match = p && Math.abs(p.rate - rate) < 0.015 && p.linkPitch === !!t.linkPitch && p.reverb === !!t.reverbEnabled;
    chip.classList.toggle("active", !!match);
  });
}

function updateSleepBadge() {
  const btn = $("#btn-sleep");
  const badge = $("#sleep-badge");
  if (!btn || !badge) return;
  if (sleepAfterTrack) {
    btn.classList.add("active");
    badge.hidden = false;
    badge.textContent = "1 utw.";
    return;
  }
  if (sleepEndAt > 0) {
    const rem = Math.max(0, Math.ceil((sleepEndAt - Date.now()) / 1000));
    if (rem <= 0) {
      clearSleepTimer(false);
      engine.pause();
      showToast("Wyłącznik czasowy zatrzymał odtwarzanie.", "info", 3200);
      return;
    }
    const m = Math.floor(rem / 60);
    const s = String(rem % 60).padStart(2, "0");
    btn.classList.add("active");
    badge.hidden = false;
    badge.textContent = `${m}:${s}`;
  } else {
    btn.classList.remove("active");
    badge.hidden = true;
    badge.textContent = "";
  }
}

function clearSleepTimer(notify = true) {
  sleepEndAt = 0;
  sleepAfterTrack = false;
  if (sleepInterval) { clearInterval(sleepInterval); sleepInterval = 0; }
  updateSleepBadge();
  if (notify) showToast("Wyłącznik czasowy wyłączony.", "info", 1600);
}

function setSleepMinutes(mins) {
  clearSleepTimer(false);
  if (mins === "track") {
    sleepAfterTrack = true;
    updateSleepBadge();
    showToast("Muzyka zatrzyma się po zakończeniu bieżącego utworu.", "success", 2400);
    return;
  }
  if (mins > 0) {
    sleepEndAt = Date.now() + mins * 60 * 1000;
    updateSleepBadge();
    sleepInterval = setInterval(updateSleepBadge, 1000);
    showToast(`Wyłącznik czasowy ustawiony na ${mins} min.`, "success", 2200);
  }
}

function openSleepMenu(anchor) {
  document.querySelectorAll(".vyra-popup").forEach((p) => p.remove());
  const pop = document.createElement("div");
  pop.className = "vyra-popup sleep-popover";
  pop.innerHTML = `<div class="sleep-pop-head">Wyłącznik czasowy</div>`;
  const opts = [
    { label: "Wyłącz", action: () => clearSleepTimer(true), active: !sleepEndAt && !sleepAfterTrack },
    { label: "15 minut", action: () => setSleepMinutes(15) },
    { label: "30 minut", action: () => setSleepMinutes(30) },
    { label: "45 minut", action: () => setSleepMinutes(45) },
    { label: "60 minut", action: () => setSleepMinutes(60) },
    { label: "Po bieżącym utworze", action: () => setSleepMinutes("track"), active: sleepAfterTrack },
  ];
  const close = () => { pop.remove(); document.removeEventListener("mousedown", outside, true); };
  const outside = (e) => { if (!pop.contains(e.target) && e.target !== anchor) close(); };
  opts.forEach((o) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "sleep-pop-item" + (o.active ? " active" : "");
    b.textContent = o.label;
    b.addEventListener("click", () => { close(); o.action(); });
    pop.appendChild(b);
  });
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.left = `${Math.max(12, Math.min(r.left - 70, window.innerWidth - 220))}px`;
  pop.style.bottom = `${window.innerHeight - r.top + 10}px`;
  setTimeout(() => document.addEventListener("mousedown", outside, true), 0);
}

function bindSpeedAndSleep() {
  buildTickRuler($("#tempo-ruler-ticks"), 35);
  buildTickRuler($("#pitch-ruler-ticks"), 35);

  on($("#btn-speed"), "click", () => toggleTempoPanel());
  on($("#btn-tempo-close"), "click", () => toggleTempoPanel(false));
  on($("#btn-tempo-reset"), "click", () => {
    engine.resetTempo();
    showToast("Przywrócono domyślne tempo i brzmienie.", "info", 1600);
  });

  $$("[data-tempo-preset]").forEach((chip) => {
    on(chip, "click", () => {
      const p = TEMPO_PRESETS[chip.dataset.tempoPreset];
      if (!p) return;
      engine.setLinkPitch(p.linkPitch);
      engine.setPlaybackRate(p.rate);
      engine.setReverb(p.reverb, p.mix);
      showToast(`Klimat: ${p.label}`, "info", 1500);
    });
  });

  bindRulerDrag($("#tempo-ruler"), 0.5, 2.0, 0.02, (v) => engine.setPlaybackRate(v));
  bindRulerDrag($("#pitch-ruler"), -12, 12, 0.5, (st) => engine.setPitchSemitones(st));

  on($("#btn-tempo-dec"), "click", () => engine.setPlaybackRate(engine.playbackRate - 0.05));
  on($("#btn-tempo-inc"), "click", () => engine.setPlaybackRate(engine.playbackRate + 0.05));
  on($("#tempo-value-pill"), "click", () => engine.setPlaybackRate(1.0));

  on($("#btn-pitch-dec"), "click", () => {
    const cur = engine.getTempoState().semitones;
    engine.setPitchSemitones(cur - 0.5);
  });
  on($("#btn-pitch-inc"), "click", () => {
    const cur = engine.getTempoState().semitones;
    engine.setPitchSemitones(cur + 0.5);
  });
  on($("#pitch-value-pill"), "click", () => {
    engine.setPlaybackRate(1.0);
  });

  on($("#tempo-link-pitch"), "change", (e) => engine.setLinkPitch(e.target.checked));
  on($("#tempo-keep-next"), "change", (e) => engine.setKeepTempoForNext(e.target.checked));
  on($("#tempo-reverb-toggle"), "change", (e) => engine.setReverb(e.target.checked));
  on($("#tempo-reverb-mix"), "input", (e) => engine.setReverb(true, Number(e.target.value) / 100));

  engine.on("tempochange", (t) => updateTempoUi(t));
  updateTempoUi(engine.getTempoState());

  const sleepBtn = $("#btn-sleep");
  if (sleepBtn) {
    sleepBtn.addEventListener("click", () => openSleepMenu(sleepBtn));
  }
  engine.on("trackchange", () => {
    if (sleepAfterTrack) {
      sleepAfterTrack = false;
      updateSleepBadge();
      engine.pause();
      showToast("Wyłącznik czasowy zatrzymał odtwarzanie po utworze.", "info", 3000);
    }
  });
}

// ---------------------------------------------------------------- Zen Fullscreen Now Playing (FLIP suction animation + live lyrics)
let zenOpen = false;
let zenAnimating = false;
let zenSeeking = false;
let zenShowLyrics = true;
let zenOriginEl = null;

function computeCoverTransform(fromRect, toRect) {
  const fromCx = fromRect.left + fromRect.width / 2;
  const fromCy = fromRect.top + fromRect.height / 2;
  const toCx = toRect.left + toRect.width / 2;
  const toCy = toRect.top + toRect.height / 2;
  const dx = fromCx - toCx;
  const dy = fromCy - toCy;
  const sx = Math.max(0.08, fromRect.width / Math.max(1, toRect.width));
  const sy = Math.max(0.08, fromRect.height / Math.max(1, toRect.height));
  return { dx, dy, sx, sy };
}

let zenLyricsFullscreen = false;

function setZenLyricsFullscreen(force) {
  const ov = $("#zen-overlay");
  if (!ov) return false;
  const want = typeof force === "boolean" ? force : !zenLyricsFullscreen;
  zenLyricsFullscreen = want;
  ov.classList.toggle("zen-lyrics-fs", want);
  if (want) {
    zenShowLyrics = true;
    $("#zen-layout")?.classList.remove("no-lyrics");
    $("#zen-toggle-lyrics")?.classList.add("active");
    if (engine.currentTrack && currentLyrics.trackId !== engine.currentTrack.id) {
      loadLyricsForTrack(engine.currentTrack);
    }
    const expUse = $("#btn-zen-lyrics-expand use");
    if (expUse) expUse.setAttribute("href", "#icon-close");
    requestAnimationFrame(() => {
      if (activeLyricIndex >= 0) syncLyricsContainer($("#zen-lyrics-body"), activeLyricIndex);
    });
  } else {
    const expUse = $("#btn-zen-lyrics-expand use");
    if (expUse) expUse.setAttribute("href", "#icon-expand");
  }
  return want;
}

function toggleZenMode(force, originEl) {
  const want = typeof force === "boolean" ? force : !zenOpen;
  if (want === zenOpen || zenAnimating) return;
  const ov = $("#zen-overlay");
  const cov = $("#zen-cover");
  if (!ov || !cov) return;

  if (want) {
    zenOpen = true;
    zenAnimating = true;
    zenOriginEl = originEl || ui.cover;
    if (eqOpen) toggleEqPanel(false);
    if (queueOpen) toggleQueuePanel(false);
    if (lyricsOpen) toggleLyricsPanel(false);
    if (tempoOpen) toggleTempoPanel(false);

    const originRect = zenOriginEl?.getBoundingClientRect?.();
    ov.classList.remove("zen-visible", "zen-closing");
    ov.hidden = false;
    document.body.classList.add("zen-open");
    updateZenView();
    if (engine.currentTrack) {
      if (currentLyrics.trackId !== engine.currentTrack.id) loadLyricsForTrack(engine.currentTrack);
      else renderLyricsBody();
    }

    // Measure destination cover rect & animate smoothly from clicked cover
    cov.style.transition = "none";
    cov.style.transform = "";
    const destRect = cov.getBoundingClientRect();
    if (originRect && originRect.width > 0 && destRect.width > 0) {
      const { dx, dy, sx, sy } = computeCoverTransform(originRect, destRect);
      cov.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
      cov.style.borderRadius = `${Math.round(10 / Math.max(sx, 0.15))}px`;
      cov.style.opacity = "0.92";
    }
    void ov.offsetWidth;
    requestAnimationFrame(() => {
      cov.style.transition = "transform .36s cubic-bezier(.22,1,.36,1), border-radius .36s cubic-bezier(.22,1,.36,1), opacity .24s ease, box-shadow .34s ease";
      cov.style.transform = "translate3d(0,0,0) scale(1)";
      cov.style.borderRadius = "24px";
      cov.style.opacity = "1";
      ov.classList.add("zen-visible");
      setTimeout(() => {
        cov.style.transition = "";
        cov.style.transform = "";
        zenAnimating = false;
      }, 380);
    });
  } else {
    setZenLyricsFullscreen(false);
    zenOpen = false;
    zenAnimating = true;
    const targetEl = (zenOriginEl && document.body.contains(zenOriginEl)) ? zenOriginEl : ui.cover;
    const targetRect = targetEl?.getBoundingClientRect?.();
    const fromRect = cov.getBoundingClientRect();

    ov.classList.add("zen-closing");
    ov.classList.remove("zen-visible");

    if (targetRect && targetRect.width > 0 && fromRect.width > 0) {
      const { dx, dy, sx, sy } = computeCoverTransform(targetRect, fromRect);
      cov.style.transition = "transform .29s cubic-bezier(.32,.72,0,1), border-radius .29s cubic-bezier(.32,.72,0,1), opacity .24s ease .06s, box-shadow .22s ease";
      cov.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
      cov.style.borderRadius = `${Math.round(10 / Math.max(sx, 0.15))}px`;
      cov.style.opacity = "0";
      cov.style.boxShadow = "0 6px 20px rgba(0,0,0,.35)";
    }

    setTimeout(() => {
      ov.hidden = true;
      ov.classList.remove("zen-closing");
      document.body.classList.remove("zen-open");
      cov.style.transition = "";
      cov.style.transform = "";
      cov.style.borderRadius = "";
      cov.style.opacity = "";
      cov.style.boxShadow = "";
      if (targetEl) {
        targetEl.classList.remove("cover-catch");
        void targetEl.offsetWidth;
        targetEl.classList.add("cover-catch");
        setTimeout(() => targetEl.classList.remove("cover-catch"), 360);
      }
      zenAnimating = false;
    }, 305);
  }
}

function updateZenView() {
  const tr = engine.currentTrack;
  const cov = $("#zen-cover");
  const bg = $("#zen-bg");
  setText($("#zen-title"), tr ? (tr.title || "Bez tytułu") : "Wybierz utwór");
  setText($("#zen-artist"), tr ? (tr.artist || "Nieznany wykonawca") : "Vyra");
  setText($("#zen-lyrics-fs-title"), tr ? (tr.title || "Bez tytułu") : "Wybierz utwór");
  setText($("#zen-lyrics-fs-artist"), tr ? (tr.artist || "Nieznany wykonawca") : "Vyra");
  setText($("#zen-status-label"), engine.isPlaying ? "Teraz odtwarzane" : "Wstrzymano");
  const fsCov = $("#zen-lyrics-fs-cover");
  if (cov) {
    cov.style.background = coverGradient(tr ? tr.id : "vyra");
    if (fsCov) fsCov.style.background = coverGradient(tr ? tr.id : "vyra");
    if (tr && tr.hasCover) {
      const u = api.coverUrl(tr.id);
      cov.style.backgroundImage = `url("${u}")`;
      if (fsCov) fsCov.style.backgroundImage = `url("${u}")`;
      if (bg) bg.style.backgroundImage = `url("${u}")`;
    } else {
      cov.style.backgroundImage = "";
      if (fsCov) fsCov.style.backgroundImage = "";
      if (bg) bg.style.backgroundImage = "";
    }
  }
  const playUse = $("#zen-play use");
  if (playUse) playUse.setAttribute("href", engine.isPlaying ? "#icon-pause" : "#icon-play");
  const fsPlayUse = $("#zen-lyrics-fs-play use");
  if (fsPlayUse) fsPlayUse.setAttribute("href", engine.isPlaying ? "#icon-pause" : "#icon-play");
  const likeBtn = $("#zen-like");
  if (likeBtn) likeBtn.classList.toggle("active", !!(tr && state.favorites.includes(tr.id)));
  const shufBtn = $("#zen-shuffle");
  if (shufBtn) shufBtn.classList.toggle("active", engine.shuffle);
  const repBtn = $("#zen-repeat");
  if (repBtn) repBtn.classList.toggle("active", engine.repeat !== "off");
  const volBar = $("#zen-volume-bar");
  if (volBar) {
    const v = engine.muted ? 0 : engine.volume;
    volBar.value = String(v);
    setRangeProgress(volBar, v * 100);
  }
  updateTempoUi(engine.getTempoState());
  updateZenTime(engine.currentTime, engine.duration);
}

function updateZenTime(currentTime, duration) {
  setText($("#zen-time-current"), formatTime(currentTime));
  setText($("#zen-time-total"), formatTime(duration));
  const bar = $("#zen-seek-bar");
  if (bar && !zenSeeking) {
    const d = duration > 0 ? duration : 0;
    bar.max = String(d || 1);
    bar.step = "0.1";
    bar.value = String(d ? Math.min(currentTime, d) : 0);
    setRangeProgress(bar, d ? (currentTime / d) * 100 : 0);
  }
}

function bindZenMode() {
  on($("#btn-zen-close"), "click", () => toggleZenMode(false));
  on($("#zen-play"), "click", () => engine.togglePlay());
  on($("#zen-prev"), "click", () => engine.prev());
  on($("#zen-next"), "click", () => engine.next());
  on($("#zen-shuffle"), "click", () => { engine.toggleShuffle(); updateZenView(); });
  on($("#zen-repeat"), "click", () => { engine.cycleRepeat(); updateZenView(); });
  on($("#zen-like"), "click", () => { actions.toggleFavorite(); updateZenView(); });
  on($("#zen-artist"), "click", () => {
    if (engine.currentTrack?.artist) { toggleZenMode(false); actions.openArtist(engine.currentTrack.artist); }
  });
  on($("#zen-toggle-lyrics"), "click", () => {
    if (window.innerWidth <= 960) {
      setZenLyricsFullscreen(!zenLyricsFullscreen);
      return;
    }
    zenShowLyrics = !zenShowLyrics;
    $("#zen-layout")?.classList.toggle("no-lyrics", !zenShowLyrics);
    $("#zen-toggle-lyrics")?.classList.toggle("active", zenShowLyrics);
  });
  on($("#btn-zen-lyrics-expand"), "click", (e) => {
    e.stopPropagation();
    setZenLyricsFullscreen(!zenLyricsFullscreen);
  });
  on($("#zen-lyrics-col"), "click", (e) => {
    if (zenLyricsFullscreen) return;
    if (e.target.closest("button")) return;
    setZenLyricsFullscreen(true);
  });
  on($("#zen-lyrics-fs-prev"), "click", (e) => { e.stopPropagation(); engine.prev(); });
  on($("#zen-lyrics-fs-play"), "click", (e) => { e.stopPropagation(); engine.togglePlay(); });
  on($("#zen-lyrics-fs-next"), "click", (e) => { e.stopPropagation(); engine.next(); });
  const volBar = $("#zen-volume-bar");
  if (volBar) {
    volBar.addEventListener("input", () => engine.setVolume(Number(volBar.value)));
  }
  const bar = $("#zen-seek-bar");
  if (bar) {
    let lastZenSeekAt = 0;
    const commitZenSeek = () => {
      if (!zenSeeking && Date.now() - lastZenSeekAt < 120) return;
      zenSeeking = false;
      lastZenSeekAt = Date.now();
      engine.seek(Number(bar.value));
    };
    bar.addEventListener("pointerdown", () => { zenSeeking = true; });
    bar.addEventListener("input", () => {
      zenSeeking = true;
      const d = Number(bar.max) || 1;
      setRangeProgress(bar, (Number(bar.value) / d) * 100);
      setText($("#zen-time-current"), formatTime(Number(bar.value)));
    });
    bar.addEventListener("change", commitZenSeek);
    bar.addEventListener("pointerup", () => { if (zenSeeking) commitZenSeek(); });
    bar.addEventListener("pointercancel", () => { zenSeeking = false; });
  }
  engine.on("playstate", () => { if (zenOpen) updateZenView(); });
  engine.on("modechange", () => { if (zenOpen) updateZenView(); });
  engine.on("volumechange", () => { if (zenOpen) updateZenView(); });
}

// ---------------------------------------------------------------- Vyra Accounts & Auth Modal
let authModalOpen = false;
let authModalOrigin = null;

function updateTopAccountPill() {
  const btn = $("#btn-account");
  const av = $("#top-account-avatar");
  const lbl = $("#top-account-label");
  if (!av || !lbl) return;
  const u = state.user;
  const ownerFlag = isOwnerUser(u);
  if (btn) btn.classList.toggle("is-owner", ownerFlag);
  if (!u) {
    lbl.textContent = "Zaloguj się";
    av.style.background = "";
    av.style.backgroundImage = "";
    av.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#icon-user"/></svg>`;
  } else {
    const nameTxt = escapeHtml(u.displayName || u.username || "Profil");
    lbl.innerHTML = ownerFlag ? `${nameTxt} <span class="owner-badge-sm">♛ OWNER</span>` : nameTxt;
    av.style.background = u.avatarColor || PROFILE_AVATAR_COLORS[0];
    if (u.avatar) {
      av.style.backgroundImage = `url("${u.avatar}")`;
      av.textContent = "";
    } else {
      av.style.backgroundImage = "";
      av.textContent = (u.displayName || u.username || "V").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
    }
  }
}

function setAuthMode(mode) {
  const loginForm = $("#auth-login-form");
  const regForm = $("#auth-register-form");
  const gooForm = $("#auth-google-form");
  const tabs = $("#auth-tabs");
  const gooBtn = $("#btn-auth-google-start");
  const divider = $(".auth-divider");
  const isGoogle = mode === "google";
  if (loginForm) loginForm.hidden = mode !== "login";
  if (regForm) regForm.hidden = mode !== "register";
  if (gooForm) gooForm.hidden = !isGoogle;
  if (tabs) tabs.hidden = isGoogle;
  if (gooBtn) gooBtn.hidden = isGoogle;
  if (divider) divider.hidden = isGoogle;
  $$(".auth-tab").forEach((t) => t.classList.toggle("active", t.dataset.authMode === mode));
  const legacyWrap = $("#auth-legacy-wrap");
  if (legacyWrap) legacyWrap.hidden = !state.hasLegacyData;
  ["#auth-error", "#auth-reg-error", "#auth-google-error"].forEach((s) => {
    const el = $(s);
    if (el) { el.hidden = true; el.textContent = ""; }
  });
}

function openAuthModal(mode = "login", originEl) {
  const modal = $("#auth-modal");
  const card = $("#auth-card");
  if (!modal || !card) return;
  authModalOpen = true;
  authModalOrigin = originEl || $("#btn-account");
  setAuthMode(mode);
  modal.hidden = false;
  animatePanelSuction(card, authModalOrigin, true);
}

function closeAuthModal() {
  if (!authModalOpen) return;
  authModalOpen = false;
  const modal = $("#auth-modal");
  const card = $("#auth-card");
  animatePanelSuction(card, authModalOrigin || $("#btn-account"), false, () => {
    if (modal && !authModalOpen) modal.hidden = true;
  });
}

function handleLoginSuccess(res, msg) {
  if (res.library) applyLibrary(res.library);
  if (res.user) state.user = res.user;
  state.storageStats = null;
  applySettingsToUi();
  applySettingsToEngine();
  updateTopAccountPill();
  closeAuthModal();
  rerender({ resetScroll: true });
  showToast(msg || `Witaj, ${state.user?.displayName || "w Vyra"}!`, "success", 2400);
}

function handleLogoutComplete(res) {
  engine.clearQueue(false);
  engine.resetTempo();
  if (zenOpen) toggleZenMode(false);
  if (eqOpen) toggleEqPanel(false);
  if (queueOpen) toggleQueuePanel(false);
  if (lyricsOpen) toggleLyricsPanel(false);
  if (tempoOpen) toggleTempoPanel(false);
  state.storageStats = null;
  state.importStatus = null;
  if (res && res.library) applyLibrary(res.library);
  else applyLibrary({ user: null, tracks: [], folders: [], playlists: [], favorites: [], recentIds: [], playCounts: {}, settings: { ...DEFAULT_SETTINGS } });
  updateNowPlaying(null);
  applySettingsToUi();
  applySettingsToEngine();
  updateTopAccountPill();
  actions.setView("home");
  showToast("Wylogowano — wszystko wyczyszczono do zera.", "info", 2400);
}

function bindAuthModal() {
  on($("#btn-account"), "click", () => {
    if (state.user) {
      state.settingsTab = "account";
      state.settingsMobilePage = "account";
      actions.setView("settings");
    } else {
      openAuthModal("login", $("#btn-account"));
    }
  });
  on($("#btn-auth-close"), "click", () => closeAuthModal());
  on($("#auth-modal"), "mousedown", (e) => { if (e.target === $("#auth-modal")) closeAuthModal(); });
  $$(".auth-tab").forEach((t) => on(t, "click", () => setAuthMode(t.dataset.authMode)));
  on($("#btn-auth-google-start"), "click", () => setAuthMode("google"));
  on($("#btn-auth-google-back"), "click", () => setAuthMode("login"));

  on($("#auth-login-form"), "submit", async (e) => {
    e.preventDefault();
    const errEl = $("#auth-error");
    if (errEl) errEl.hidden = true;
    try {
      const res = await api.authLogin({
        identifier: $("#auth-login-ident")?.value || "",
        password: $("#auth-login-pass")?.value || "",
      });
      handleLoginSuccess(res, `Zalogowano jako ${res.user?.displayName || res.user?.username}`);
    } catch (err) {
      if (errEl) { errEl.textContent = err?.message || "Błąd logowania."; errEl.hidden = false; }
    }
  });

  on($("#auth-register-form"), "submit", async (e) => {
    e.preventDefault();
    const errEl = $("#auth-reg-error");
    if (errEl) errEl.hidden = true;
    try {
      const res = await api.authRegister({
        displayName: $("#auth-reg-name")?.value || "",
        username: $("#auth-reg-user")?.value || "",
        email: $("#auth-reg-email")?.value || "",
        password: $("#auth-reg-pass")?.value || "",
        importLegacy: !!$("#auth-reg-legacy")?.checked,
      });
      handleLoginSuccess(res, `Utworzono konto Vyra: ${res.user?.displayName || ""}`);
    } catch (err) {
      if (errEl) { errEl.textContent = err?.message || "Błąd rejestracji."; errEl.hidden = false; }
    }
  });

  on($("#auth-google-form"), "submit", async (e) => {
    e.preventDefault();
    const errEl = $("#auth-google-error");
    if (errEl) errEl.hidden = true;
    try {
      const res = await api.authGoogle({
        email: $("#auth-google-email")?.value || "",
        displayName: $("#auth-google-name")?.value || "",
        importLegacy: true,
      });
      handleLoginSuccess(res, `Połączono z Google: ${res.user?.displayName || ""}`);
    } catch (err) {
      if (errEl) { errEl.textContent = err?.message || "Błąd logowania przez Google."; errEl.hidden = false; }
    }
  });
}

function hexToRgb(color) {
  const c = String(color).trim();
  let m = c.match(/^#([0-9a-f]{3})$/i);
  if (m) return m[1].split("").map((x) => parseInt(x + x, 16));
  m = c.match(/^#([0-9a-f]{6})/i);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = c.match(/rgba?\(([^)]+)\)/i);
  if (m) return m[1].split(",").slice(0, 3).map((x) => parseInt(x, 10) || 0);
  return [94, 106, 210];
}

function startVisualizer() {
  const canvas = ui.canvas;
  if (!canvas || vizRaf) return;
  const g = canvas.getContext("2d");
  if (!g) return;
  let idle = 0;

  const draw = () => {
    vizRaf = requestAnimationFrame(draw);
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || canvas.width;
    const h = canvas.clientHeight || canvas.height;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const data = engine.getFrequencyData();
    const [r, gr, b] = hexToRgb(getAccent());
    const bars = 64;
    const gap = 2;
    const barW = Math.max(1, (w - gap * (bars - 1)) / bars);
    const len = data.length || 0;
    idle += 0.03;

    for (let i = 0; i < bars; i++) {
      let v;
      if (len) {
        // log-ish mapping so lows don't hog the whole width
        const idx = Math.min(len - 1, Math.floor(Math.pow(i / bars, 1.6) * len));
        v = data[idx] / 255;
      } else {
        v = 0;
      }
      if (!engine.isPlaying && v < 0.02) v = 0.03 + 0.02 * Math.sin(idle + i * 0.35); // calm idle wave
      const bh = Math.max(2, v * (h - 4));
      const x = i * (barW + gap);
      const y = h - bh;
      const grad = g.createLinearGradient(0, y, 0, h);
      grad.addColorStop(0, `rgba(${r},${gr},${b},0.95)`);
      grad.addColorStop(1, `rgba(${r},${gr},${b},0.18)`);
      g.fillStyle = grad;
      const rad = Math.min(3, barW / 2);
      g.beginPath();
      if (g.roundRect) g.roundRect(x, y, barW, bh, [rad, rad, 0, 0]);
      else g.rect(x, y, barW, bh);
      g.fill();
    }
  };
  vizRaf = requestAnimationFrame(draw);
}

function stopVisualizer() {
  if (vizRaf) cancelAnimationFrame(vizRaf);
  vizRaf = 0;
}

// ---------------------------------------------------------------- keyboard
function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  if (el.isContentEditable) return true;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (el.type || "text").toLowerCase();
    return !["range", "checkbox", "radio", "button", "submit"].includes(type);
  }
  return false;
}

function bindKeyboard() {
  document.addEventListener("keydown", (e) => {
    const key = e.key;
    // Ctrl/Cmd+K: commandPalette.js binds it itself; only handle it if the palette failed to load
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === "k" || key === "K")) {
      if (!palette) { e.preventDefault(); actions.openCommandPalette(); }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTypingTarget(e.target)) return;
    if ((palette && typeof palette.isOpen === "function" && palette.isOpen()) || document.querySelector("#cmd-palette.open")) return;

    switch (key) {
      case " ":
      case "Spacebar":
        e.preventDefault();
        ui.play ? ui.play.click() : engine.togglePlay();
        break;
      case "ArrowLeft":
        if (e.target?.type === "range") return;
        e.preventDefault();
        engine.seekBy(-(Number(state.settings.skipSeconds) || 5));
        break;
      case "ArrowRight":
        if (e.target?.type === "range") return;
        e.preventDefault();
        engine.seekBy(Number(state.settings.skipSeconds) || 5);
        break;
      case "m":
      case "M":
        engine.toggleMute();
        break;
      case "l":
      case "L":
        actions.toggleFavorite();
        break;
      case "f":
      case "F":
        if (engine.currentTrack) toggleZenMode();
        break;
      case "Escape":
        if (authModalOpen) { closeAuthModal(); break; }
        if (zenLyricsFullscreen) { setZenLyricsFullscreen(false); break; }
        if (zenOpen) toggleZenMode(false);
        if (floatSearchOpen) closeFloatingSearch();
        if (eqOpen) toggleEqPanel(false);
        if (queueOpen) toggleQueuePanel(false);
        if (lyricsOpen) toggleLyricsPanel(false);
        if (tempoOpen) toggleTempoPanel(false);
        break;
      default:
        break;
    }
  });
}

// ---------------------------------------------------------------- media session (hardware media keys)
function updateMediaSession(track) {
  if (!("mediaSession" in navigator) || !track) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || "Bez tytułu",
      artist: track.artist || "",
      album: track.album || "",
      artwork: track.hasCover ? [{ src: api.coverUrl(track.id), sizes: "512x512" }] : [],
    });
  } catch { /* unsupported */ }
}

function bindMediaSession() {
  if (!("mediaSession" in navigator)) return;
  const set = (a, fn) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch { /* unsupported */ } };
  set("play", () => engine.play());
  set("pause", () => engine.pause());
  set("previoustrack", () => engine.prev());
  set("nexttrack", () => engine.next());
  set("seekto", (d) => d && typeof d.seekTime === "number" && engine.seek(d.seekTime));
}

// ---------------------------------------------------------------- engine wiring
function bindEngine() {
  engine.on("trackchange", ({ track }) => {
    updateNowPlaying(track);
    if (track && state.settings.autoLyrics && !lyricsOpen && !zenOpen) {
      toggleLyricsPanel(true);
    }
    if (track) {
      api.recordPlay(track).then((res) => {
        if (res && Array.isArray(res.recentIds)) state.recentIds = res.recentIds;
        if (res && res.playCounts) state.playCounts = res.playCounts;
        if (res && Array.isArray(res.tracks)) {
          state.tracks = res.tracks;
          trackMap = new Map(res.tracks.map((t) => [t.id, t]));
        }
        state.storageStats = null;
        updateNavCounts();
      }).catch(() => {});
      // Background prefetch next 2 online tracks in queue for instant playback
      const nextIds = [];
      for (let offset = 1; offset <= 2; offset++) {
        const nxt = engine.queue[engine.currentIndex + offset];
        if (nxt && nxt.isOnline && nxt.id) nextIds.push(nxt.id);
      }
      if (nextIds.length) api.prefetchOnline(nextIds).catch(() => {});
    }
    rerender();
  });
  engine.on("playstate", ({ playing }) => {
    updatePlayButton(playing);
    document.body.classList.toggle("is-playing", playing);
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = playing ? "playing" : "paused";
  });
  engine.on("buffering", ({ buffering }) => {
    document.body.classList.toggle("is-buffering", !!buffering);
  });
  engine.on("timeupdate", updateTime);
  // Real-time listening stats ticker (every 10 seconds of active playback)
  let _statsAccum = 0;
  let _lastTickAt = 0;
  engine.on("timeupdate", () => {
    if (!engine.isPlaying || !engine.currentTrack) { _lastTickAt = 0; return; }
    const now = Date.now();
    if (!_lastTickAt) { _lastTickAt = now; return; }
    const dt = (now - _lastTickAt) / 1000;
    _lastTickAt = now;
    if (dt > 0 && dt < 5) {
      _statsAccum += dt;
      if (_statsAccum >= 10) {
        const sendSec = Math.floor(_statsAccum);
        _statsAccum -= sendSec;
        const tr = engine.currentTrack;
        api.statsTick({ trackId: tr.id, artist: tr.artist || "", seconds: sendSec })
          .then((res) => { if (res?.listeningStats) state.listeningStats = { ...state.listeningStats, ...res.listeningStats }; })
          .catch(() => {});
      }
    }
  });
  engine.on("queuechange", () => { updateNavCounts(); if (queueOpen) renderQueueDrawer(); });
  engine.on("volumechange", (v) => {
    updateVolumeUi(v);
    updateSettings({ volume: Number(v.volume.toFixed(3)) });
  });
  engine.on("eqchange", (eq) => {
    updateEqUi(eq);
    updateSettings({ eqBands: eq.bands, eqPreset: eq.preset, eqEnabled: eq.enabled !== false });
  });
  engine.on("modechange", ({ shuffle, repeat }) => {
    updateModeButtons();
    updateSettings({ shuffle, repeat });
    if (queueOpen) renderQueueDrawer();
  });
  engine.on("error", ({ message, track }) => {
    showToast(track?.title ? `${message} (${track.title})` : message, "error");
  });
}

function applySettingsToUi() {
  const s = state.settings;
  const themeId = !s.theme || s.theme === "liner" ? "vyra" : s.theme;
  if (themeId === "vyra") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.dataset.theme = themeId;
  if (s.accentColor) document.documentElement.style.setProperty("--accent", s.accentColor);
  document.body.classList.toggle("no-ambient", s.ambientBackdrop === false);
  document.body.classList.toggle("compact-mode", !!s.compactMode);
  document.body.classList.toggle("reduce-motion", !!s.reduceMotion);
  document.body.classList.toggle("no-3d-cover", s.cover3d === false);
  document.body.dataset.glass = s.glassIntensity || "medium";
  document.body.removeAttribute("data-font");
  const lyricsDrawer = $("#lyrics-drawer");
  if (lyricsDrawer) {
    lyricsDrawer.dataset.lyricsTheme = s.lyricsTheme || "glass";
    lyricsDrawer.dataset.lyricsSize = s.lyricsSize || "md";
    lyricsDrawer.classList.toggle("lyrics-no-blur", s.lyricsBlur === false);
  }
  const zenOv = $("#zen-overlay");
  if (zenOv) {
    zenOv.dataset.lyricsTheme = s.lyricsTheme || "glass";
    zenOv.dataset.lyricsSize = s.lyricsSize || "md";
    zenOv.classList.toggle("lyrics-no-blur", s.lyricsBlur === false);
  }
}

function applySettingsToEngine() {
  const s = state.settings;
  engine.setVolume(Number.isFinite(Number(s.volume)) ? Number(s.volume) : DEFAULT_SETTINGS.volume);
  if (Array.isArray(s.eqBands) && s.eqBands.length === 10) engine.setEqBands(s.eqBands, s.eqPreset);
  else if (s.eqPreset && EQ_PRESETS[s.eqPreset]) engine.applyPreset(s.eqPreset);
  else engine.setEqBands(DEFAULT_SETTINGS.eqBands, "Flat");
  engine.setEqEnabled(s.eqEnabled !== false);
  engine.setShuffle(!!s.shuffle);
  engine.setRepeat(s.repeat);
  if (engine.limiter) {
    engine.limiter.threshold.value = s.normalizeAudio === false ? 0 : -3;
    engine.limiter.ratio.value = s.normalizeAudio === false ? 1 : 12;
  }
}

// Interactive 3D Cover Tilt on Hover (Desktop pointer only; skipped on touch devices for 60fps smoothness)
function init3DCoverTilt() {
  if (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) return;
  if (window.innerWidth <= 960) return;
  const SEL = "#zen-cover, .music-card-cover, .mix-card, .playlist-card .pl-card-art, .discover-mood-card";
  let activeEl = null;
  document.addEventListener("pointermove", (e) => {
    if (document.body.classList.contains("reduce-motion")) return;
    const el = e.target.closest?.(SEL);
    if (activeEl && activeEl !== el) {
      activeEl.style.transform = "";
      activeEl = null;
    }
    if (!el) return;
    activeEl = el;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const maxDeg = el.id === "zen-cover" ? 13 : 9;
    const rx = (0.5 - py) * maxDeg * 2;
    const ry = (px - 0.5) * maxDeg * 2;
    el.style.setProperty("--glare-x", `${(px * 100).toFixed(1)}%`);
    el.style.setProperty("--glare-y", `${(py * 100).toFixed(1)}%`);
    el.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale3d(1.03,1.03,1.03)`;
  }, { passive: true });
  document.addEventListener("pointerleave", () => {
    if (activeEl) { activeEl.style.transform = ""; activeEl = null; }
  });
}

// Ultra-smooth scroll-reactive floating ambient backdrop (Desktop only; skipped on mobile for zero scroll jank)
function initSmoothScrollAmbient() {
  if (window.innerWidth <= 960) return;
  const root = $("#view-root");
  const bg = $("#ambient-bg");
  if (!root || !bg) return;
  let targetProg = 0;
  let curProg = 0;
  let rafId = 0;

  const updateTarget = () => {
    const maxScroll = Math.max(1, root.scrollHeight - root.clientHeight);
    targetProg = Math.max(0, Math.min(1, root.scrollTop / maxScroll));
    if (!rafId && !document.body.classList.contains("reduce-motion")) {
      rafId = requestAnimationFrame(tick);
    }
  };

  const tick = () => {
    curProg += (targetProg - curProg) * 0.042;
    const shiftY = -curProg * 68;
    const shiftX = Math.sin(curProg * Math.PI) * 34;
    const hue = (curProg - 0.5) * 26;
    bg.style.setProperty("--ambient-shift-y", `${shiftY.toFixed(2)}px`);
    bg.style.setProperty("--ambient-shift-x", `${shiftX.toFixed(2)}px`);
    bg.style.setProperty("--ambient-hue", `${hue.toFixed(2)}deg`);
    if (Math.abs(targetProg - curProg) > 0.0006) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = 0;
    }
  };

  root.addEventListener("scroll", updateTarget, { passive: true });
  window.addEventListener("resize", updateTarget, { passive: true });
}

// ---------------------------------------------------------------- boot
async function init() {
  cacheUi();
  initSlidingNav();
  init3DCoverTilt();
  initSmoothScrollAmbient();
  bindEngine();
  bindPlayerBar();
  bindAuthModal();
  bindWhatsNewModal();
  bindFloatingSearch();
  on($(".topbar .brand"), "click", () => actions.setView("home"));
  buildEqControls();
  bindKeyboard();
  bindMediaSession();

  if (ui.eqPanel) { ui.eqPanel.hidden = true; ui.eqPanel.classList.remove("open"); }
  updateNowPlaying(null);
  updatePlayButton(false);
  updateModeButtons();
  updateTime({ currentTime: 0, duration: 0 });

  try {
    palette = initCommandPalette(getViewState, paletteActions) || null;
  } catch (err) {
    console.error("[Vyra] command palette init failed", err);
    palette = null;
  }

  const initialView = $("[data-view].active")?.dataset.view || "library";
  actions.setView(initialView);

  try {
    const data = await api.library();
    applyLibrary(data);
  } catch (err) {
    console.error("[Vyra] library load failed", err);
    showToast("Nie można połączyć się z serwerem Vyra.", "error", 5000);
  }

  applySettingsToUi();
  applySettingsToEngine();
  state.loading = false;
  palette?.refresh?.();
  rerender();
  requestAnimationFrame(() => syncActiveNavPill());
  checkWhatsNewOnBoot();

  if (!state.tracks.length) {
    showToast("Biblioteka jest pusta. Kliknij „+ Dodaj folder”.", "info", 4000);
  }
}

// Expose for debugging / other modules
if (typeof window !== "undefined") {
  ctx.settingsMobileBack = () => {
    if (state.view === "settings" && state.settingsMobilePage) {
      state.settingsMobilePage = null;
      rerender();
      return true;
    }
    return false;
  };
  ctx.closeZenLyricsFullscreen = () => {
    if (zenLyricsFullscreen) {
      setZenLyricsFullscreen(false);
      return true;
    }
    return false;
  };
  ctx.toggleZenLyricsFullscreen = (on) => setZenLyricsFullscreen(on);
  window.vyra = ctx;
  window.vyraShowToast = showToast;
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
else init();

export { ctx, state, engine, actions, helpers, api };
