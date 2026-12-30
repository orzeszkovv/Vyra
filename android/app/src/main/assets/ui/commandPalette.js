// Vyra Command Palette. DOM-only rendering (XSS-safe).
// initCommandPalette(getState, actions)
// Expects #cmd-palette (modal root) and optional #btn-cmd-palette. Reuses #cmd-input / #cmd-results if present, else creates them.
// actions used (optional): play(trackId, ids[]), navigate(view), openPlaylist(id), addFolder(), toggleEQ(), toggleShuffle(),
//   togglePlay(), next(), prev()

import { formatDuration } from './views.js';

export function initCommandPalette(getState, actions) {
  actions = actions || {};
  const root = document.getElementById('cmd-palette');
  if (!root) return { open() {}, close() {} };
  let input = root.querySelector('#cmd-input, input');
  let list = root.querySelector('#cmd-results, .cmd-results');
  let box = root.querySelector('.cmd-box, .cmd-dialog');
  if (!box) { box = document.createElement('div'); box.className = 'cmd-box'; root.appendChild(box); }
  if (!input) { input = document.createElement('input'); input.id = 'cmd-input'; input.type = 'text'; box.appendChild(input); }
  if (!list) { list = document.createElement('div'); list.id = 'cmd-results'; box.appendChild(list); }
  input.placeholder = 'Szukaj utworów, playlist, poleceń…';
  input.setAttribute('autocomplete', 'off');
  list.setAttribute('role', 'listbox');

  let items = [], sel = 0, isOpen = false;
  const call = (n, ...a) => { try { const r = typeof actions[n] === 'function' ? actions[n](...a) : undefined; if (r && r.catch) r.catch(console.error); } catch (e) { console.error(e); } };
  const nav = (v) => call('navigate', v);

  function commands() {
    const s = getState() || {};
    return [
      { label: 'Dodaj folder', hint: 'Akcja', run: () => call('addFolder') },
      { label: 'Przełącz EQ', hint: 'Akcja', run: () => call('toggleEQ') },
      { label: 'Włącz/wyłącz losowanie', hint: 'Akcja', run: () => call('toggleShuffle') },
      { label: s.isPlaying ? 'Pauza' : 'Odtwarzaj', hint: 'Akcja', run: () => call('togglePlay') },
      { label: 'Następny utwór', hint: 'Akcja', run: () => call('next') },
      { label: 'Poprzedni utwór', hint: 'Akcja', run: () => call('prev') },
      { label: 'Przejdź do Biblioteki', hint: 'Nawigacja', run: () => nav('library') },
      { label: 'Przejdź do Playlist', hint: 'Nawigacja', run: () => nav('playlists') },
      { label: 'Przejdź do Ulubionych', hint: 'Nawigacja', run: () => nav('favorites') },
      { label: 'Przejdź do Albumów', hint: 'Nawigacja', run: () => nav('albums') },
      { label: 'Przejdź do Kolejki', hint: 'Nawigacja', run: () => nav('queue') },
      { label: 'Przejdź do Ustawień', hint: 'Nawigacja', run: () => nav('settings') },
    ];
  }

  const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');

  function build(query) {
    const s = getState() || {};
    const q = norm(query).trim();
    const match = (...f) => !q || f.some((v) => norm(v).includes(q));
    const out = [];
    const cmds = commands().filter((c) => match(c.label));
    const tracks = (s.tracks || []).filter((t) => match(t.title, t.artist, t.album)).slice(0, q ? 30 : 8);
    const ids = (s.tracks || []).map((t) => t.id);
    const pls = (s.playlists || []).filter((p) => match(p.name));
    tracks.forEach((t) => out.push({ group: 'Utwory', label: t.title || 'Bez tytułu', sub: [t.artist, t.album].filter(Boolean).join(' · '), hint: formatDuration(t.duration), run: () => call('play', t.id, ids) }));
    pls.forEach((p) => out.push({ group: 'Playlisty', label: p.name, sub: `${(p.trackIds || []).length} utw.`, hint: 'Playlista', run: () => { nav('playlists'); call('openPlaylist', p.id); } }));
    cmds.forEach((c) => out.push({ group: 'Polecenia', ...c }));
    return out;
  }

  function render() {
    list.replaceChildren();
    if (!items.length) {
      const e = document.createElement('div'); e.className = 'cmd-empty'; e.textContent = 'Brak wyników'; list.appendChild(e); return;
    }
    let last = null;
    items.forEach((it, i) => {
      if (it.group !== last) { last = it.group; const g = document.createElement('div'); g.className = 'cmd-group'; g.textContent = it.group; list.appendChild(g); }
      const row = document.createElement('div');
      row.className = 'cmd-item' + (i === sel ? ' selected' : '');
      row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(i === sel)); row.dataset.index = i;
      const main = document.createElement('div'); main.className = 'cmd-main';
      const l = document.createElement('span'); l.className = 'cmd-label'; l.textContent = it.label; main.appendChild(l);
      if (it.sub) { const sub = document.createElement('span'); sub.className = 'cmd-sub'; sub.textContent = it.sub; main.appendChild(sub); }
      const hint = document.createElement('span'); hint.className = 'cmd-hint'; hint.textContent = it.hint || '';
      row.append(main, hint);
      row.addEventListener('mousemove', () => { if (sel !== i) { sel = i; mark(); } });
      row.addEventListener('click', () => choose(i));
      list.appendChild(row);
    });
  }
  function mark() {
    list.querySelectorAll('.cmd-item').forEach((r) => {
      const on = Number(r.dataset.index) === sel;
      r.classList.toggle('selected', on); r.setAttribute('aria-selected', String(on));
      if (on) r.scrollIntoView({ block: 'nearest' });
    });
  }
  function refresh() { items = build(input.value); sel = 0; render(); }
  function choose(i) { const it = items[i]; if (!it) return; close(); it.run(); }

  function open() {
    isOpen = true; root.classList.add('open'); root.hidden = false; root.style.display = 'flex';
    root.setAttribute('aria-hidden', 'false');
    input.value = ''; refresh(); input.focus();
  }
  function close() {
    isOpen = false; root.classList.remove('open'); root.hidden = true; root.style.display = 'none';
    root.setAttribute('aria-hidden', 'true');
  }
  close();

  input.addEventListener('input', refresh);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) { sel = (sel + 1) % items.length; mark(); } }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { sel = (sel - 1 + items.length) % items.length; mark(); } }
    else if (e.key === 'Enter') { e.preventDefault(); choose(sel); }
  });
  root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); isOpen ? close() : open(); }
    else if (e.key === 'Escape' && isOpen) { e.preventDefault(); close(); }
  });
  const trigger = document.getElementById('btn-cmd-palette');
  if (trigger) trigger.addEventListener('click', open);
  return { open, close, isOpen: () => isOpen };
}
