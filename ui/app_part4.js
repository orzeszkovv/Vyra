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
          <span class="about-ver-pill">v2.1 Desktop</span>
          <span class="badge" style="color:#a5b4fc;background:rgba(129,140,248,.16)">Windows · WebView2</span>
          ${ownerFlag ? `<span class="owner-badge">♛ OWNER</span>` : ""}
        </div>
        <p class="about-tagline">Nowoczesny odtwarzacz muzyczny łączący lokalną bibliotekę audio, streaming z YouTube Music i SoundCloud, 10-pasmowy equalizer, tempo z pogłosem, zsynchronizowane teksty piosenek oraz konta użytkowników.</p>
      </div>`;
    pane.appendChild(abHero);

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
    pane.appendChild(abCard);
  }

  shell.append(sidebar, pane);
  container.appendChild(shell);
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

// ---------------------------------------------------------------- Universal Button Suction / Morph Animation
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
  animatePanelSuction(panel, $("#btn-live-search"), true);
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
  animatePanelSuction(panel, $("#btn-live-search"), false, () => {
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
  } catch {
    if (seq === floatSearchSeq) renderFloatingSearchResults(query, [], false);
  } finally {
    if (seq === floatSearchSeq && spinner) spinner.hidden = true;
  }
}, 380);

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
      `hsla(${h}, 68%, 54%, 0.24)`,
      `hsla(${(h + 44) % 360}, 62%, 48%, 0.18)`,
      `hsla(${(h + 90) % 360}, 58%, 45%, 0.11)`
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
    api.coverColors(track.id).then((res) => {
      const col = res && res.colors ? res.colors : null;
      coverColorCache.set(track.id, col);
      if (col && engine.currentTrack?.id === track.id) {
        setGlow(col.primary, col.secondary, col.tertiary);
      }
    }).catch(() => {});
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
  if (lyricsOpen) loadLyricsForTrack(track);
  if (queueOpen) renderQueueDrawer();
  if (zenOpen) updateZenView();
}

let seeking = false;
function updateTime({ currentTime, duration }) {
  setText(ui.elapsed, formatTime(currentTime));
  setText(ui.total, formatTime(duration));
