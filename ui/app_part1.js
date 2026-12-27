// Vyra — main frontend controller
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
  storage: () => request("/api/storage"),
  clearCache: () => request("/api/cache/clear", {}),
  rescan: () => request("/api/rescan", {}),
  popular: () => request("/api/popular"),
  artist: (name) => request(`/api/artist?name=${encodeURIComponent(name)}`),
  coverColors: (id) => request(`/api/cover-colors/${encodeURIComponent(id)}`),
  searchOnline: (q) => request(`/api/online/search?q=${encodeURIComponent(q)}`),
  saveOnlineTrack: (track) => request("/api/online/save", { track }),
  lyrics: (id) => request(`/api/lyrics/${encodeURIComponent(id)}`),
  streamUrl: (id) => `${API_BASE}/api/stream/${encodeURIComponent(id)}`,
  coverUrl: (id) => `${API_BASE}/api/cover/${encodeURIComponent(id)}?v=2`,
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
const DEFAULT_SETTINGS = {
  theme: "vyra", accentColor: "#d4f3c8", ambientBackdrop: true, volume: 0.65, eqEnabled: true, eqPreset: "Flat",
  eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], shuffle: false, repeat: "off",
  lyricsTheme: "glass", lyricsSize: "md", lyricsBlur: true,
  normalizeAudio: true, crossfadeSec: 0, autoplay: true, audioQuality: "high",
  compactMode: false, glassIntensity: "medium", reduceMotion: false, autoLyrics: false, skipSeconds: 5,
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
  storageStats: null,
  popularTracks: null,
  popularSource: "",
  popularLoading: false,
  artistDataCache: new Map(),
  artistLoadingName: "",
  settingsTab: "playback",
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
    const routeKey = `${state.view}:${state.params?.artist || state.params?.playlistId || ""}`;
    const isRouteChange = pendingResetScroll || routeKey !== lastRenderedRoute;
    lastRenderedRoute = routeKey;
    pendingResetScroll = false;
    const active = document.activeElement;
    let focusInfo = null;
    if (active && container.contains(active) && active.tagName === "INPUT" && active.className) {
      focusInfo = { cls: active.className.split(/\s+/)[0], start: active.selectionStart, end: active.selectionEnd };
    }
    try {
      if (state.view === "home") {
        renderHomeView(container);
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
