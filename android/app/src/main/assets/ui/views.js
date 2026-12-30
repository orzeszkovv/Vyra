// Vyra views. Pure DOM (no innerHTML with data) => XSS-safe.
// renderView(viewName, container, state, actions)
// state: { tracks, folders, playlists, favorites, settings, currentTrackId, isPlaying,
//          queue (ids or tracks), queueIndex }
// actions (all optional, may be async): play(trackId, contextIds[]), playAll(ids[]), toggleFavorite(id),
//   addToQueue(id), removeFromQueue(index), playQueueIndex(index), addToPlaylist(trackId, playlistId),
//   createPlaylist(name), deletePlaylist(id), renamePlaylist(id, name), removeFromPlaylist(playlistId, trackId),
//   addFolder(), removeFolder(folder), setAccent(color), navigate(view), rerender()

const ui = { filter: '', sort: 'title', dir: 1, playlistId: null, album: null, libraryTab: 'tracks' };

export function formatDuration(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
}

const SVG = 'http://www.w3.org/2000/svg';
const ICONS = {
  heart: 'M12 21s-7-4.6-9.3-9A5.3 5.3 0 0 1 12 6a5.3 5.3 0 0 1 9.3 6c-2.3 4.4-9.3 9-9.3 9z',
  queue: 'M4 6h12M4 12h12M4 18h8M18 15v6M15 18h6',
  plus: 'M12 5v14M5 12h14',
  play: 'M8 5l11 7-11 7z',
  pause: 'M8 5v14M16 5v14',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  edit: 'M4 20h4L19 9l-4-4L4 16z',
  x: 'M6 6l12 12M18 6L6 18',
  folder: 'M3 6h6l2 2h10v11H3z',
  back: 'M15 5l-7 7 7 7',
};

function icon(name, filled) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '16'); s.setAttribute('height', '16');
  s.setAttribute('fill', filled ? 'currentColor' : 'none'); s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', ICONS[name] || ''); s.appendChild(p);
  return s;
}

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'text') e.textContent = String(v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    e.appendChild(typeof kid === 'object' ? kid : document.createTextNode(String(kid)));
  }
  return e;
}

function hashStr(s) { let x = 2166136261; for (const c of String(s)) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619); } return x >>> 0; }

function gradient(seed) {
  const a = hashStr(seed) % 360, b = (a + 40 + (hashStr(seed + 'x') % 80)) % 360;
  return `linear-gradient(135deg, hsl(${a} 60% 45%), hsl(${b} 65% 30%))`;
}

function cover(track, size, label) {
  const box = h('div', { class: 'cover', style: { width: size + 'px', height: size + 'px', borderRadius: '4px', flex: '0 0 auto', background: gradient(label || track.album || track.title), position: 'relative', overflow: 'hidden' } });
  if (track && track.hasCover) {
    const img = h('img', { src: `/api/cover/${encodeURIComponent(track.id)}?v=2`, alt: '', loading: 'lazy', style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' } });
    img.addEventListener('error', () => img.remove());
    box.appendChild(img);
  }
  return box;
}

function btn(label, onClick, extra) {
  return h('button', { type: 'button', class: 'btn ' + (extra || ''), onClick }, label);
}
function iconBtn(name, title, onClick, active) {
  return h('button', { type: 'button', class: 'icon-btn' + (active ? ' active' : ''), title, 'aria-label': title,
    onClick: (e) => { e.stopPropagation(); onClick(e); } }, icon(name, active && name === 'heart'));
}

function empty(text, sub) {
  return h('div', { class: 'empty-state' }, h('div', { class: 'empty-title', text }), sub ? h('div', { class: 'empty-sub', text: sub }) : null);
}
function header(title, sub, ...right) {
  return h('div', { class: 'view-header' },
    h('div', {}, h('h1', { class: 'view-title', text: title }), sub ? h('div', { class: 'view-sub', text: sub }) : null),
    h('div', { class: 'view-actions' }, ...right));
}

const byId = (state) => new Map((state.tracks || []).map((t) => [t.id, t]));
const plural = (n, one, few, many) => n === 1 ? one : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? few : many;
const countLabel = (n) => `${n} ${plural(n, 'utwór', 'utwory', 'utworów')}`;

export function renderView(viewName, container, state, actions) {
  state = state || {}; actions = actions || {};
  const rerender = () => renderView(viewName, container, state, actions);
  // Call an action, then re-render locally after state may have changed (host app can also re-render).
  const act = async (name, ...args) => {
    try { if (typeof actions[name] === 'function') await actions[name](...args); } catch (e) { console.error(e); }
    if (container.isConnected) { const fresh = typeof actions.getState === 'function' ? actions.getState() : state; state = fresh || state; rerender(); }
  };
  const ctx = { state, actions, act, rerender, container, viewName };
  const views = { library: library, playlists, favorites, albums, queue, settings };
  const fn = views[viewName] || library;
  container.replaceChildren();
  const root = h('div', { class: 'view view-' + viewName });
  container.appendChild(root);
  fn(root, ctx);
}

// ---------- shared: playlist picker popup ----------
function openPlaylistMenu(anchor, trackId, ctx) {
  document.querySelectorAll('.vyra-popup').forEach((p) => p.remove());
  const pls = ctx.state.playlists || [];
  const pop = h('div', { class: 'vyra-popup', role: 'menu', style: { position: 'fixed', zIndex: 1000, background: '#181a1f', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', padding: '4px', minWidth: '200px', maxHeight: '260px', overflowY: 'auto', boxShadow: '0 8px 30px rgba(0,0,0,.5)' } });
  const close = () => { pop.remove(); document.removeEventListener('mousedown', outside, true); };
  const outside = (e) => { if (!pop.contains(e.target)) close(); };
  const item = (label, fn) => h('button', { type: 'button', class: 'menu-item', style: { display: 'block', width: '100%', textAlign: 'left', padding: '6px 10px', background: 'none', border: 0, color: 'inherit', cursor: 'pointer', borderRadius: '4px', font: 'inherit' }, onClick: async () => { close(); await fn(); },
    onMouseenter: (e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.06)'; }, onMouseleave: (e) => { e.currentTarget.style.background = 'none'; } }, label);
  pop.appendChild(h('div', { style: { padding: '6px 10px', opacity: .6, fontSize: '11px' }, text: 'Dodaj do playlisty' }));
  pls.forEach((p) => pop.appendChild(item(`${p.name} (${(p.trackIds || []).length})`, () => ctx.act('addToPlaylist', trackId, p.id))));
  pop.appendChild(item('+ Nowa playlista…', async () => {
    const name = (window.prompt('Nazwa nowej playlisty:') || '').trim();
    if (!name) return;
    if (ctx.actions.createPlaylist) {
      const res = await ctx.actions.createPlaylist(name);
      const list = (res && res.playlists) || (ctx.actions.getState && ctx.actions.getState().playlists) || [];
      const created = [...list].reverse().find((p) => p.name === name);
      if (created && ctx.actions.addToPlaylist) await ctx.actions.addToPlaylist(trackId, created.id);
    }
    ctx.act('rerender');
  }));
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.left = Math.min(r.left, window.innerWidth - 220) + 'px';
  pop.style.top = Math.min(r.bottom + 4, window.innerHeight - pop.offsetHeight - 8) + 'px';
  setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
}

// ---------- track table (supports drag-and-drop reorder when opts.onReorder is set) ----------
function trackTable(tracks, ctx, opts = {}) {
  const { state } = ctx;
  const favs = new Set(state.favorites || []);
  const ids = tracks.map((t) => t.id);
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 960;

  // Clean touch-first mobile list: cover + song name only (no desktop table clutter)
  if (isMobile) {
    const list = h('div', { class: 'm-track-list', role: 'list' });
    tracks.forEach((t) => {
      const active = t.id === state.currentTrackId;
      const play = () => ctx.act('play', t.id, ids);
      const coverWrap = h('div', { class: 'm-track-cover-wrap' },
        cover(t, 46),
        active ? h('div', { class: 'm-track-playing-badge' }, icon(state.isPlaying ? 'pause' : 'play', true)) : null);
      const titleEl = h('div', {
        class: 'm-track-title' + (active ? ' active' : ''),
        text: t.title || 'Bez tytułu',
      });
      const actionBtn = opts.removeFromPlaylist
        ? iconBtn('x', 'Usuń z playlisty', () => ctx.act('removeFromPlaylist', opts.removeFromPlaylist, t.id))
        : iconBtn('heart', favs.has(t.id) ? 'Usuń z ulubionych' : 'Polub', () => ctx.act('toggleFavorite', t.id), favs.has(t.id));
      actionBtn.classList.add('m-track-action');
      const r = h('div', {
        class: 'm-track-row' + (active ? ' active' : ''),
        role: 'listitem',
        tabIndex: 0,
        onClick: play,
      }, coverWrap, titleEl, actionBtn);
      r.dataset.trackId = t.id;
      r.addEventListener('keydown', (e) => { if (e.key === 'Enter') play(); });
      list.appendChild(r);
    });
    return list;
  }

  const reorderable = typeof opts.onReorder === 'function';
  const table = h('div', { class: 'track-table' + (reorderable ? ' reorderable' : ''), role: 'table', style: { display: 'flex', flexDirection: 'column' } });
  const cols = reorderable
    ? '24px 36px minmax(180px,3fr) minmax(100px,2fr) minmax(100px,2fr) 64px 56px 132px'
    : '40px minmax(180px,3fr) minmax(100px,2fr) minmax(100px,2fr) 64px 56px 132px';
  const row = (cells, cls, extra) => h('div', { class: 'track-row ' + (cls || ''), role: 'row', style: { display: 'grid', gridTemplateColumns: cols, alignItems: 'center', gap: '12px', padding: '0 12px', minHeight: '40px', borderBottom: '1px solid rgba(255,255,255,0.05)' }, ...(extra || {}) }, cells);
  const headLabels = reorderable ? ['', '#', 'Tytuł', 'Artysta', 'Album', 'Format', 'Czas', ''] : ['#', 'Tytuł', 'Artysta', 'Album', 'Format', 'Czas', ''];
  const durColIdx = reorderable ? 6 : 5;
  table.appendChild(row(headLabels.map((t, i) => h('div', { class: 'th', text: t, style: { fontSize: '11px', textTransform: 'uppercase', letterSpacing: '.06em', opacity: .5, textAlign: i === durColIdx ? 'right' : 'left' } })), 'track-head'));

  let dragFromIdx = null;
  tracks.forEach((t, i) => {
    const active = t.id === state.currentTrackId;
    const grip = reorderable ? h('div', { class: 'drag-handle', title: 'Przeciągnij, aby zmienić kolejność', text: '⋮⋮' }) : null;
    const num = h('div', { class: 'num', style: { opacity: active ? 1 : .5, color: active ? 'var(--accent, #5e6ad2)' : '', fontVariantNumeric: 'tabular-nums' } }, active ? icon(state.isPlaying ? 'pause' : 'play', true) : String(i + 1));
    const title = h('div', { class: 'cell-title', style: { display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 } }, cover(t, 28),
      h('span', { class: 'ellipsis', text: t.title || 'Bez tytułu', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500, color: active ? 'var(--accent, #5e6ad2)' : '' } }));
    const cell = (txt) => h('div', { class: 'ellipsis', text: txt || '—', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: .75 } });
    const badge = h('span', { class: 'badge', text: String(t.format || '').toUpperCase() || '—', style: { fontSize: '10px', padding: '2px 6px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.12)', justifySelf: 'start', opacity: .85 } });
    const dur = h('div', { text: formatDuration(t.duration), style: { textAlign: 'right', fontVariantNumeric: 'tabular-nums', opacity: .7 } });
    const actionsCell = h('div', { class: 'row-actions', style: { display: 'flex', justifyContent: 'flex-end', gap: '2px' } },
      iconBtn('heart', favs.has(t.id) ? 'Usuń z ulubionych' : 'Polub', () => ctx.act('toggleFavorite', t.id), favs.has(t.id)),
      iconBtn('queue', 'Dodaj do kolejki', () => ctx.act('addToQueue', t.id)),
      opts.removeFromPlaylist
        ? iconBtn('x', 'Usuń z playlisty', () => ctx.act('removeFromPlaylist', opts.removeFromPlaylist, t.id))
        : iconBtn('plus', 'Dodaj do playlisty', (e) => openPlaylistMenu(e.currentTarget, t.id, ctx)));
    const artistCell = h('div', { class: 'ellipsis', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: .78 } },
      t.artist
        ? h('span', { class: 'artist-link', text: t.artist, title: `Pokaż artystę: ${t.artist}`, onClick: (e) => { e.stopPropagation(); if (typeof ctx.actions.openArtist === 'function') ctx.actions.openArtist(t.artist); } })
        : '—');
    const cells = reorderable
      ? [grip, num, title, artistCell, cell(t.album), badge, dur, actionsCell]
      : [num, title, artistCell, cell(t.album), badge, dur, actionsCell];
    const r = row(cells, 'track-item' + (active ? ' active' : '') + (reorderable ? ' draggable-row' : ''), {});
    r.tabIndex = 0; r.dataset.trackId = t.id; r.style.cursor = 'pointer';
    if (reorderable) {
      r.draggable = true;
      r.addEventListener('dragstart', (e) => {
        dragFromIdx = i;
        r.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', String(i)); } catch {}
      });
      r.addEventListener('dragend', () => {
        dragFromIdx = null;
        r.classList.remove('dragging');
        table.querySelectorAll('.drag-over-top,.drag-over-bottom').forEach((el) => el.classList.remove('drag-over-top', 'drag-over-bottom'));
      });
      r.addEventListener('dragover', (e) => {
        if (dragFromIdx === null || dragFromIdx === i) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const rect = r.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        r.classList.toggle('drag-over-bottom', after);
        r.classList.toggle('drag-over-top', !after);
      });
      r.addEventListener('dragleave', () => {
        r.classList.remove('drag-over-top', 'drag-over-bottom');
      });
      r.addEventListener('drop', (e) => {
        e.preventDefault();
        const rect = r.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        r.classList.remove('drag-over-top', 'drag-over-bottom');
        if (dragFromIdx === null || dragFromIdx === i) return;
        const nextIds = [...ids];
        const [moved] = nextIds.splice(dragFromIdx, 1);
        let targetIdx = after ? i + 1 : i;
        if (dragFromIdx < targetIdx) targetIdx--;
        nextIds.splice(targetIdx, 0, moved);
        dragFromIdx = null;
        opts.onReorder(nextIds);
      });
    }
    const play = () => ctx.act('play', t.id, ids);
    r.addEventListener('click', play);
    r.addEventListener('keydown', (e) => { if (e.key === 'Enter') play(); });
    table.appendChild(r);
  });
  return table;
}

// ---------- library (Utwory + Playlisty + Polubione) ----------
function library(root, ctx) {
  const { state } = ctx;
  const params = state.params || {};
  if (params.tab && ['tracks', 'playlists', 'favorites'].includes(params.tab)) {
    ui.libraryTab = params.tab;
    if (params.playlistId) ui.playlistId = params.playlistId;
    delete params.tab;
    delete params.playlistId;
  }

  const all = state.tracks || [];
  const pls = state.playlists || [];
  const map = byId(state);
  const favCount = (state.favorites || []).filter((id) => map.has(id)).length;
  const totalSec = all.reduce((s, t) => s + (Number(t.duration) || 0), 0);
  const totalMin = Math.round(totalSec / 60);
  const totalLabel = totalMin >= 60 ? `${Math.floor(totalMin / 60)} godz. ${totalMin % 60} min` : `${totalMin} min`;

  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 960;
  const heroStrip = h('section', { class: 'lib-hero-strip' },
    h('div', { class: 'lib-hero-left' },
      h('span', { class: 'lib-hero-kicker', text: 'Twoja kolekcja muzyczna' }),
      h('h1', { class: 'lib-hero-title', text: 'Biblioteka' }),
      h('div', { class: 'lib-hero-pills' },
        h('span', { class: 'lib-hero-pill', text: countLabel(all.length) }),
        h('span', { class: 'lib-hero-pill', text: `${pls.length} ${plural(pls.length, 'playlista', 'playlisty', 'playlist')}` }),
        h('span', { class: 'lib-hero-pill', text: `${favCount} polubionych` }),
        totalSec > 0 ? h('span', { class: 'lib-hero-pill', text: totalLabel }) : null)),
    h('div', { class: 'lib-hero-actions' },
      btn('▶ Odtwórz wszystko', () => { if (all.length) ctx.act('playAll', all.map((t) => t.id)); }, 'primary'),
      btn('Losuj', () => {
        if (!all.length) return;
        const shuffled = [...all].sort(() => Math.random() - 0.5).map((t) => t.id);
        ctx.act('playAll', shuffled);
      }),
      isMobile ? null : btn('+ Dodaj folder', () => ctx.act('addFolder'))));
  root.appendChild(heroStrip);

  const subtabs = h('div', { class: 'lib-subtabs', role: 'tablist', 'aria-label': 'Sekcje Biblioteki' });
  const tabsDef = [
    { id: 'tracks', label: 'Utwory', count: all.length },
    { id: 'playlists', label: 'Playlisty', count: pls.length },
    { id: 'favorites', label: 'Polubione', count: favCount },
  ];
  tabsDef.forEach((t) => {
    const active = ui.libraryTab === t.id;
    const b = h('button', {
      type: 'button',
      role: 'tab',
      'aria-selected': String(active),
      class: 'lib-subtab' + (active ? ' active' : ''),
      onClick: () => {
        if (ui.libraryTab === t.id && t.id === 'playlists' && ui.playlistId) {
          ui.playlistId = null;
        } else {
          ui.libraryTab = t.id;
        }
        ctx.rerender();
      },
    },
      h('span', { text: t.label }),
      h('span', { class: 'lib-subtab-count', text: String(t.count) }));
    subtabs.appendChild(b);
  });
  root.appendChild(subtabs);

  if (ui.libraryTab === 'playlists') {
    playlists(root, ctx);
    return;
  }
  if (ui.libraryTab === 'favorites') {
    favorites(root, ctx);
    return;
  }

  const q = ui.filter.trim().toLowerCase();
  let list = all.filter((t) => !q || [t.title, t.artist, t.album, t.format].some((v) => String(v || '').toLowerCase().includes(q)));
  const key = ui.sort;
  list = [...list].sort((a, b) => {
    if (key === 'duration') return (a.duration - b.duration) * ui.dir;
    return String(a[key] || '').localeCompare(String(b[key] || ''), 'pl', { sensitivity: 'base' }) * ui.dir;
  });
  const input = h('input', { type: 'search', class: 'filter-input', placeholder: 'Filtruj utwory…', value: ui.filter, 'aria-label': 'Filtruj utwory' });
  input.addEventListener('input', () => {
    ui.filter = input.value;
    const pos = input.selectionStart;
    ctx.rerender();
    const n = ctx.container.querySelector('.filter-input'); if (n) { n.focus(); n.setSelectionRange(pos, pos); }
  });
  const sel = h('select', { class: 'sort-select', 'aria-label': 'Sortuj według' },
    ...[['title', 'Tytuł'], ['artist', 'Artysta'], ['album', 'Album'], ['duration', 'Czas']].map(([v, l]) => h('option', { value: v, text: l, selected: v === ui.sort })));
  sel.addEventListener('change', () => { ui.sort = sel.value; ctx.rerender(); });
  const dirBtn = btn(ui.dir === 1 ? '↑ Rosnąco' : '↓ Malejąco', () => { ui.dir *= -1; ctx.rerender(); });
  if (!isMobile) {
    root.appendChild(header('Biblioteka', countLabel(list.length) + (q ? ` z ${all.length}` : ''),
      btn('▶ Odtwórz wszystko', () => ctx.act('playAll', list.map((t) => t.id)), 'primary')));
  }
  root.appendChild(h('div', { class: 'toolbar lib-toolbar' }, input, h('div', { class: 'lib-toolbar-sort' }, sel, dirBtn)));
  if (!all.length) return root.appendChild(empty('Biblioteka jest pusta', isMobile ? 'Wyszukaj muzykę lupką na dole lub zaimportuj playlistę w Ustawieniach.' : 'Dodaj folder z muzyką, aby zacząć.'));
  if (!list.length) return root.appendChild(empty('Brak wyników', 'Zmień frazę filtrowania.'));
  root.appendChild(trackTable(list, ctx));
}

// ---------- playlists ----------
const PLAYLIST_PALETTES = [
  { id: 'mint',   label: 'Mięta',    g: 'linear-gradient(135deg, #1b4332 0%, #40916c 52%, #b7e4c7 100%)', tint: 'rgba(183,228,199,.16)' },
  { id: 'indigo', label: 'Indygo',   g: 'linear-gradient(135deg, #1e1b4b 0%, #4338ca 52%, #818cf8 100%)', tint: 'rgba(129,140,248,.18)' },
  { id: 'rose',   label: 'Róż',      g: 'linear-gradient(135deg, #4c0519 0%, #be123c 52%, #fda4af 100%)', tint: 'rgba(253,164,175,.16)' },
  { id: 'amber',  label: 'Bursztyn', g: 'linear-gradient(135deg, #451a03 0%, #b45309 52%, #fde68a 100%)', tint: 'rgba(253,230,138,.16)' },
  { id: 'violet', label: 'Fiolet',   g: 'linear-gradient(135deg, #2e1065 0%, #6d28d9 52%, #c4b5fd 100%)', tint: 'rgba(196,181,253,.18)' },
  { id: 'ocean',  label: 'Ocean',    g: 'linear-gradient(135deg, #082f49 0%, #0369a1 52%, #7dd3fc 100%)', tint: 'rgba(125,211,252,.16)' },
];

function getPlaylistPalette(pl) {
  if (pl && pl.accent) {
    const found = PLAYLIST_PALETTES.find((p) => p.id === pl.accent);
    if (found) return found;
  }
  const idx = hashStr((pl && (pl.id || pl.name)) || 'vyra') % PLAYLIST_PALETTES.length;
  return PLAYLIST_PALETTES[idx];
}

function playlistCoverEl(pl, map, cls = 'pl-card-art') {
  const pal = getPlaylistPalette(pl);
  const tracks = (pl.trackIds || []).map((id) => map.get(id)).filter(Boolean);
  const covered = tracks.filter((t) => t.hasCover).slice(0, 4);
  const box = h('div', { class: cls, style: { background: pal.g } });
  if (covered.length >= 4) {
    const mosaic = h('div', { class: 'pl-mosaic' });
    covered.forEach((t) => {
      const img = h('img', { src: `/api/cover/${encodeURIComponent(t.id)}`, alt: '', loading: 'lazy' });
      mosaic.appendChild(img);
    });
    box.appendChild(mosaic);
  } else if (covered.length >= 1) {
    const img = h('img', { src: `/api/cover/${encodeURIComponent(covered[0].id)}`, alt: '', loading: 'lazy', class: 'pl-cover-img' });
    img.addEventListener('error', () => img.remove());
    box.appendChild(img);
  } else {
    const initials = String(pl.name || 'P').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') || '♪';
    box.appendChild(h('div', { class: 'pl-monogram', text: initials }));
  }
  return box;
}

function openCreatePlaylistModal(ctx) {
  document.querySelectorAll('.pl-modal-backdrop').forEach((m) => m.remove());
  let selectedAccent = PLAYLIST_PALETTES[0].id;
  const chosenIds = new Set();
  const allTracks = ctx.state.tracks || [];

  const backdrop = h('div', { class: 'pl-modal-backdrop' });
  const close = () => {
    backdrop.classList.add('closing');
    setTimeout(() => backdrop.remove(), 180);
    document.removeEventListener('keydown', onEsc);
  };
  const onEsc = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onEsc);
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });

  const preview = h('div', { class: 'pl-modal-preview', style: { background: PLAYLIST_PALETTES[0].g } },
    h('div', { class: 'pl-monogram', text: 'NP' }));
  const nameInput = h('input', { type: 'text', class: 'pl-modal-input', placeholder: 'Np. Nocna jazda, Trening, Chill…', maxlength: '80', autofocus: true });
  const descInput = h('input', { type: 'text', class: 'pl-modal-input', placeholder: 'Krótki opis (opcjonalnie)…', maxlength: '160' });

  const updatePreview = () => {
    const pal = PLAYLIST_PALETTES.find((p) => p.id === selectedAccent) || PLAYLIST_PALETTES[0];
    preview.style.background = pal.g;
    const raw = nameInput.value.trim();
    const mono = raw ? raw.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') : '♪';
    preview.firstChild.textContent = mono || '♪';
  };
  nameInput.addEventListener('input', updatePreview);

  const swatches = h('div', { class: 'pl-palette-row' });
  PLAYLIST_PALETTES.forEach((pal) => {
    const sw = h('button', {
      type: 'button',
      class: 'pl-palette-swatch' + (pal.id === selectedAccent ? ' active' : ''),
      title: pal.label,
      style: { background: pal.g },
      onClick: () => {
        selectedAccent = pal.id;
        swatches.querySelectorAll('.pl-palette-swatch').forEach((el) => el.classList.remove('active'));
        sw.classList.add('active');
        updatePreview();
      },
    });
    swatches.appendChild(sw);
  });

  // Optional initial track picker
  let pickerSection = null;
  if (allTracks.length) {
    const filterInput = h('input', { type: 'search', class: 'pl-modal-input pl-picker-filter', placeholder: 'Dodaj utwory od razu (szukaj w bibliotece)…' });
    const listEl = h('div', { class: 'pl-picker-list' });
    const countBadge = h('span', { class: 'badge', text: '0 wybr.' });

    const renderPicker = () => {
      listEl.replaceChildren();
      const q = filterInput.value.trim().toLowerCase();
      const filtered = allTracks.filter((t) => !q || `${t.title} ${t.artist}`.toLowerCase().includes(q)).slice(0, 30);
      filtered.forEach((t) => {
        const checked = chosenIds.has(t.id);
        const item = h('div', { class: 'pl-picker-item' + (checked ? ' selected' : ''), onClick: () => {
          if (chosenIds.has(t.id)) chosenIds.delete(t.id); else chosenIds.add(t.id);
          item.classList.toggle('selected', chosenIds.has(t.id));
          countBadge.textContent = `${chosenIds.size} wybr.`;
        } },
          h('span', { class: 'pl-picker-check', text: checked ? '✓' : '+' }),
          cover(t, 28),
          h('div', { style: { minWidth: 0, flex: 1 } },
            h('div', { class: 'ellipsis', text: t.title || 'Bez tytułu', style: { fontSize: '12.5px', fontWeight: 550 } }),
            h('div', { class: 'ellipsis', text: t.artist || '—', style: { fontSize: '11px', opacity: .6 } })));
        listEl.appendChild(item);
      });
    };
    filterInput.addEventListener('input', renderPicker);
    renderPicker();
    pickerSection = h('div', { class: 'pl-picker-wrap' },
      h('div', { class: 'pl-picker-head' }, h('span', { text: 'Utwory na start (opcjonalnie)' }), countBadge),
      filterInput,
      listEl);
  }

  const submit = async () => {
    const name = nameInput.value.trim();
    if (!name) { nameInput.focus(); return; }
    const res = await ctx.actions.createPlaylist(name, {
      description: descInput.value.trim(),
      accent: selectedAccent,
      trackIds: [...chosenIds],
    });
    close();
    if (res && res.playlist && res.playlist.id) {
      ui.playlistId = res.playlist.id;
    }
    ctx.act('rerender');
  };
  nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });

  const modal = h('div', { class: 'pl-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Nowa playlista' },
    h('div', { class: 'pl-modal-head' },
      h('div', {}, h('h2', { text: 'Nowa playlista' }), h('div', { class: 'view-sub', text: 'Wybierz styl okładki i dodaj pierwsze utwory' })),
      iconBtn('x', 'Zamknij', close)),
    h('div', { class: 'pl-modal-body' },
      h('div', { class: 'pl-modal-top' },
        preview,
        h('div', { class: 'pl-modal-fields' },
          h('label', { class: 'pl-field-label', text: 'Nazwa playlisty' }),
          nameInput,
          h('label', { class: 'pl-field-label', text: 'Opis' }),
          descInput,
          h('label', { class: 'pl-field-label', text: 'Styl okładki' }),
          swatches)),
      pickerSection),
    h('div', { class: 'pl-modal-foot' },
      btn('Anuluj', close),
      btn('Utwórz playlistę', submit, 'primary')));

  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);
  requestAnimationFrame(() => nameInput.focus());
}

function playlists(root, ctx) {
  const { state } = ctx;
  const pls = state.playlists || [];
  const map = byId(state);
  const selected = pls.find((p) => p.id === ui.playlistId);
  if (ui.playlistId && !selected) ui.playlistId = null;

  if (selected) {
    const tracks = (selected.trackIds || []).map((id) => map.get(id)).filter(Boolean);
    const totalSec = tracks.reduce((s, t) => s + (Number(t.duration) || 0), 0);
    const pal = getPlaylistPalette(selected);
    const backBtn = btn('← Wszystkie playlisty', () => { ui.playlistId = null; ctx.rerender(); }, 'artist-back-btn');
    root.appendChild(backBtn);

    const hero = h('section', { class: 'pl-hero', style: { '--pl-tint': pal.tint } },
      playlistCoverEl(selected, map, 'pl-hero-art'),
      h('div', { class: 'pl-hero-meta' },
        h('div', { class: 'artist-kicker', text: 'Playlista' }),
        h('h1', { class: 'pl-hero-title', text: selected.name }),
        selected.description ? h('p', { class: 'pl-hero-desc', text: selected.description }) : null,
        h('div', { class: 'pl-hero-stats', text: `${countLabel(tracks.length)}${totalSec ? ' · ' + formatDuration(totalSec) : ''}` }),
        h('div', { class: 'pl-hero-actions' },
          btn('▶ Odtwórz', () => ctx.act('playAll', tracks.map((t) => t.id)), 'primary'),
          btn('Zmień nazwę', async () => {
            const name = (window.prompt('Nowa nazwa playlisty:', selected.name) || '').trim();
            if (name && name !== selected.name) ctx.act('renamePlaylist', selected.id, name);
          }),
          btn('Usuń', async () => {
            if (window.confirm(`Usunąć playlistę „${selected.name}”?`)) { ui.playlistId = null; ctx.act('deletePlaylist', selected.id); }
          }, 'danger'))));
    root.appendChild(hero);

    if (!tracks.length) {
      const box = h('div', { class: 'empty-state pl-empty' },
        h('div', { class: 'pl-empty-icon' }, icon('plus')),
        h('div', { class: 'empty-title', text: 'Playlista jest jeszcze pusta' }),
        h('div', { class: 'empty-sub', text: 'Dodaj utwory przyciskiem „+” w Bibliotece lub podczas wyszukiwania.' }),
        btn('Przejdź do Biblioteki', () => ctx.act('navigate', 'library'), 'primary'));
      return root.appendChild(box);
    }
    root.appendChild(h('div', { class: 'reorder-hint', text: 'Chwyć utwór za ⋮⋮ lub wiersz i przeciągnij, aby zmienić kolejność' }));
    return root.appendChild(trackTable(tracks, ctx, {
      removeFromPlaylist: selected.id,
      onReorder: (newIds) => ctx.act('reorderPlaylist', selected.id, newIds),
    }));
  }

  root.appendChild(header(
    'Playlisty',
    `${pls.length} ${plural(pls.length, 'playlista', 'playlisty', 'playlist')}`,
    btn('+ Nowa playlista', () => openCreatePlaylistModal(ctx), 'primary'),
  ));

  if (!pls.length) {
    const emptyCard = h('div', { class: 'empty-state pl-empty' },
      h('div', { class: 'pl-empty-icon' }, icon('plus')),
      h('div', { class: 'empty-title', text: 'Stwórz swoją pierwszą playlistę' }),
      h('div', { class: 'empty-sub', text: 'Ułóż własne zestawy utworów, dobierz kolor okładki i zmieniaj ich kolejność przeciąganiem.' }),
      btn('+ Nowa playlista', () => openCreatePlaylistModal(ctx), 'primary'));
    return root.appendChild(emptyCard);
  }

  const grid = h('div', { class: 'playlist-grid' });
  pls.forEach((p) => {
    const pTracks = (p.trackIds || []).map((id) => map.get(id)).filter(Boolean);
    const totalSec = pTracks.reduce((s, t) => s + (Number(t.duration) || 0), 0);
    const art = playlistCoverEl(p, map, 'pl-card-art');
    const playOverlay = h('button', {
      type: 'button',
      class: 'pl-card-play',
      title: 'Odtwórz playlistę',
      onClick: (e) => { e.stopPropagation(); if (pTracks.length) ctx.act('playAll', pTracks.map((t) => t.id)); else { ui.playlistId = p.id; ctx.rerender(); } },
    }, icon('play', true));
    art.appendChild(playOverlay);

    const card = h('div', { class: 'playlist-card', tabIndex: 0 },
      art,
      h('div', { class: 'pl-card-meta' },
        h('div', { class: 'pl-card-title', text: p.name }),
        h('div', { class: 'pl-card-sub', text: p.description || `${countLabel(pTracks.length)}${totalSec ? ' · ' + formatDuration(totalSec) : ''}` })));
    const open = () => { ui.playlistId = p.id; ctx.rerender(); };
    card.addEventListener('click', open);
    card.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    grid.appendChild(card);
  });
  root.appendChild(grid);
}

// ---------- favorites ----------
function favorites(root, ctx) {
  const map = byId(ctx.state);
  const tracks = (ctx.state.favorites || []).map((id) => map.get(id)).filter(Boolean);
  root.appendChild(header('Polubione', countLabel(tracks.length),
    tracks.length ? btn('▶ Odtwórz wszystkie', () => ctx.act('playAll', tracks.map((t) => t.id)), 'primary') : null));
  if (!tracks.length) return root.appendChild(empty('Brak polubionych', 'Kliknij serduszko przy utworze.'));
  root.appendChild(h('div', { class: 'reorder-hint', text: 'Chwyć utwór i przeciągnij w górę lub w dół, aby ustawić własną kolejność' }));
  root.appendChild(trackTable(tracks, ctx, {
    onReorder: (newIds) => ctx.act('reorderFavorites', newIds),
  }));
}

// ---------- albums ----------
function albums(root, ctx) {
  const groups = new Map();
  (ctx.state.tracks || []).forEach((t) => {
    const k = t.album || 'Nieznany album';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  });
  if (ui.album && !groups.has(ui.album)) ui.album = null;
  if (ui.album) {
    const tracks = groups.get(ui.album);
    root.appendChild(header(ui.album, `${tracks[0].artist || 'Różni wykonawcy'} · ${countLabel(tracks.length)}`,
      btn('← Albumy', () => { ui.album = null; ctx.rerender(); }),
      btn('▶ Odtwórz', () => ctx.act('playAll', tracks.map((t) => t.id)), 'primary')));
    return root.appendChild(trackTable(tracks, ctx));
  }
  root.appendChild(header('Albumy', `${groups.size} ${plural(groups.size, 'album', 'albumy', 'albumów')}`));
  if (!groups.size) return root.appendChild(empty('Brak albumów', 'Dodaj folder z muzyką.'));
  const grid = h('div', { class: 'album-grid', style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '16px', marginTop: '12px' } });
  for (const [name, tracks] of groups) {
    const withCover = tracks.find((t) => t.hasCover) || tracks[0];
    const c = cover(withCover, 160, name); c.style.width = '100%'; c.style.height = 'auto'; c.style.aspectRatio = '1';
    if (!withCover.hasCover) c.appendChild(h('div', { text: (name[0] || '♪').toUpperCase(), style: { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '48px', fontWeight: 700, color: 'rgba(255,255,255,.55)' } }));
    const card = h('div', { class: 'album-card', tabIndex: 0, style: { cursor: 'pointer' } }, c,
      h('div', { text: name, style: { marginTop: '8px', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }),
      h('div', { text: `${tracks[0].artist || 'Różni wykonawcy'} · ${tracks.length}`, style: { opacity: .6, fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }));
    const open = () => { ui.album = name; ctx.rerender(); };
    card.addEventListener('click', open); card.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    grid.appendChild(card);
  }
  root.appendChild(grid);
}

// ---------- queue ----------
function queue(root, ctx) {
  const { state } = ctx;
  const map = byId(state);
  const items = (state.queue || []).map((q) => (typeof q === 'object' && q ? q : map.get(q))).filter(Boolean);
  let idx = Number.isInteger(state.queueIndex) ? state.queueIndex : items.findIndex((t) => t.id === state.currentTrackId);
  const current = idx >= 0 ? items[idx] : map.get(state.currentTrackId);
  root.appendChild(header('Kolejka', countLabel(items.length)));
  root.appendChild(h('div', { class: 'section-label', text: 'Teraz odtwarzane', style: { opacity: .5, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '.06em', margin: '12px 0 6px' } }));
  if (current) {
    root.appendChild(h('div', { class: 'now-playing-card', style: { display: 'flex', alignItems: 'center', gap: '14px', padding: '12px', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', background: '#121316' } },
      cover(current, 56), h('div', { style: { minWidth: 0 } }, h('div', { text: current.title, style: { fontWeight: 600 } }), h('div', { text: `${current.artist || '—'} · ${current.album || '—'}`, style: { opacity: .65, fontSize: '12px' } }))));
  } else root.appendChild(empty('Nic nie gra', 'Wybierz utwór z Biblioteki.'));
  const upcoming = items.map((t, i) => ({ t, i })).filter(({ i }) => i > idx);
  root.appendChild(h('div', { class: 'section-label', text: 'Następne', style: { opacity: .5, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '.06em', margin: '18px 0 6px' } }));
  if (!upcoming.length) return root.appendChild(empty('Kolejka jest pusta', 'Dodaj utwory przyciskiem kolejki.'));
  const list = h('div', { class: 'queue-list' });
  upcoming.forEach(({ t, i }, n) => {
    const r = h('div', { class: 'queue-row', tabIndex: 0, style: { display: 'flex', alignItems: 'center', gap: '12px', padding: '6px 12px', borderBottom: '1px solid rgba(255,255,255,0.05)', cursor: 'pointer' } },
      h('div', { text: String(n + 1), style: { width: '24px', opacity: .5, fontVariantNumeric: 'tabular-nums' } }), cover(t, 28),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { text: t.title, style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }), h('div', { text: t.artist || '—', style: { opacity: .6, fontSize: '12px' } })),
      h('div', { text: formatDuration(t.duration), style: { opacity: .6, fontVariantNumeric: 'tabular-nums' } }),
      iconBtn('x', 'Usuń z kolejki', () => ctx.act('removeFromQueue', i)));
    const jump = () => ctx.act('playQueueIndex', i);
    r.addEventListener('click', jump); r.addEventListener('keydown', (e) => { if (e.key === 'Enter') jump(); });
    list.appendChild(r);
  });
  root.appendChild(list);
}

// ---------- settings ----------
export const ACCENTS = [
  ['Vyra Indigo', '#5e6ad2'], ['Violet', '#8b5cf6'], ['Emerald', '#10b981'], ['Rose', '#f43f5e'], ['Amber', '#f59e0b'],
];
const SHORTCUTS = [
  ['Ctrl + K', 'Paleta poleceń'], ['Spacja', 'Odtwarzaj / pauza'], ['Ctrl + →', 'Następny utwór'], ['Ctrl + ←', 'Poprzedni utwór'],
  ['↑ / ↓', 'Głośność'], ['M', 'Wycisz'], ['S', 'Losowanie'], ['R', 'Powtarzanie'], ['E', 'Equalizer'], ['Esc', 'Zamknij okno'],
];

function settings(root, ctx) {
  const { state } = ctx;
  const section = (title, ...kids) => h('section', { class: 'settings-section', style: { margin: '20px 0' } },
    h('h2', { text: title, style: { fontSize: '13px', fontWeight: 600, margin: '0 0 8px' } }), ...kids);
  root.appendChild(header('Ustawienia'));
  const folders = state.folders || [];
  const fl = h('div', { class: 'folder-list' });
  if (!folders.length) fl.appendChild(h('div', { text: 'Brak podłączonych folderów.', style: { opacity: .6, padding: '8px 0' } }));
  folders.forEach((f) => fl.appendChild(h('div', { class: 'folder-row', style: { display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 12px', borderBottom: '1px solid rgba(255,255,255,0.05)' } },
    icon('folder'), h('div', { text: f, title: f, style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }),
    iconBtn('trash', 'Usuń folder', () => ctx.act('removeFolder', f)))));
  root.appendChild(section('Foldery muzyczne', fl, h('div', { style: { marginTop: '8px' } }, btn('+ Dodaj folder', () => ctx.act('addFolder'), 'primary'))));

  const current = ((state.settings || {}).accentColor || '#5e6ad2').toLowerCase();
  const sw = h('div', { class: 'accent-picker', style: { display: 'flex', gap: '10px' } });
  ACCENTS.forEach(([name, color]) => sw.appendChild(h('button', { type: 'button', class: 'accent-swatch' + (current === color ? ' active' : ''), title: name, 'aria-label': name, 'aria-pressed': String(current === color),
    style: { width: '28px', height: '28px', borderRadius: '50%', background: color, border: current === color ? '2px solid #fff' : '2px solid transparent', cursor: 'pointer', outline: 'none' },
    onClick: () => { document.documentElement.style.setProperty('--accent', color); ctx.act('setAccent', color); } })));
  root.appendChild(section('Kolor akcentu', sw));

  const grid = h('div', { class: 'shortcut-list', style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '6px 24px' } });
  SHORTCUTS.forEach(([k, d]) => grid.appendChild(h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '12px', padding: '4px 0' } },
    h('span', { text: d, style: { opacity: .75 } }), h('kbd', { text: k, style: { fontSize: '11px', padding: '2px 6px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.12)', background: '#181a1f' } }))));
  root.appendChild(section('Skróty klawiszowe', grid));
}
