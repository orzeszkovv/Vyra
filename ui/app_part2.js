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

  const deco = document.createElement("div");
  deco.className = "mix-art-deco";
  deco.innerHTML = `<svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <circle cx="256" cy="100" r="96" fill="none" stroke="rgba(255,255,255,.11)" stroke-width="1"/>
    <circle cx="256" cy="100" r="64" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="1" stroke-dasharray="3 6"/>
    <path d="M0 164 Q90 124 185 152 T320 122 L320 200 L0 200 Z" fill="rgba(0,0,0,.22)"/>
  </svg>`;
  art.appendChild(deco);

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

  const tag = document.createElement("span");
  tag.className = "mix-card-tag";
  tag.innerHTML = `<span class="mix-tag-dot" style="background:${pal.accent}"></span>${escapeHtml(mix.tag)}`;
  art.appendChild(tag);

  const overlay = document.createElement("div");
  overlay.className = "mix-art-caption";
  overlay.innerHTML = `
    <div class="mix-art-word">${escapeHtml(mix.shortTitle || mix.title)}</div>
    <div class="mix-art-bar" style="background:${pal.accent}"></div>
    <div class="mix-art-count">${(mix.tracks || []).length} utw.</div>
  `;
  art.appendChild(overlay);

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
  const greet = document.createElement("h1");
  greet.className = "home-greeting";
  const firstName = state.user?.displayName ? `, ${state.user.displayName.split(/\s+/)[0]}` : "";
  greet.textContent = (hr < 12 ? "Dzień dobry" : hr < 18 ? "Miłego dnia" : "Dobry wieczór") + firstName;
  wrap.appendChild(greet);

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
    state.artistDataCache.set(key, {
      artist: res.artist || artistName,
      localTracks: Array.isArray(res.localTracks) ? res.localTracks : [],
      onlineTracks: Array.isArray(res.onlineTracks) ? res.onlineTracks : [],
      albums: Array.isArray(res.albums) ? res.albums : [],
    });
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
      row.addEventListener("click", () => engine.playTrack(tr, tracks));
      list.appendChild(row);
    });
    sec.appendChild(list);
    return sec;
  };

  if (localMatches.length) wrap.appendChild(buildTrackSection("W Twojej bibliotece", localMatches));

  if (!cached) {
    const ld = document.createElement("section");
    ld.className = "home-section";
    ld.innerHTML = `<div class="home-section-head"><h2 class="home-section-title">Popularne utwory (Online)</h2></div><p class="view-sub">Szukanie utworów artysty ${escapeHtml(artistName)}…</p>`;
    wrap.appendChild(ld);
  } else if (onlineMatches.length) {
    wrap.appendChild(buildTrackSection("Popularne utwory (Online)", onlineMatches));
  } else if (!localMatches.length) {
    wrap.innerHTML += `<div class="empty-state"><div class="empty-title">Brak utworów dla tego artysty</div><div class="empty-sub">Spróbuj wyszukać utwór ręcznie w zakładce Szukaj.</div></div>`;
  }

  container.appendChild(wrap);
}

// ---------------------------------------------------------------- Settings (Sidebar + Grouped Cards)
const SETTINGS_NAV = [
  {
    group: "Konto",
    items: [
      { id: "account", label: "Konto i Profil", icon: "icon-user", keywords: "konto profil logowanie rejestracja google awatar haslo wyloguj edycja" },
    ],
  },
  {
    group: "Odtwarzacz",
    items: [
      { id: "playback", label: "Odtwarzanie", icon: "icon-play", keywords: "odtwarzanie equalizer eq losowe shuffle powtarzanie repeat dzwiek audio" },
      { id: "shortcuts", label: "Skróty", icon: "icon-eq", keywords: "skroty klawiatura klawisze spacja mute" },
    ],
  },
  {
    group: "Interfejs",
    items: [
      { id: "appearance", label: "Wygląd", icon: "icon-albums", keywords: "wyglad motyw kolory tlo okladka akcent theme tekst piosenki lyrics czcionka blur" },
    ],
  },
  {
    group: "Biblioteka",
    items: [
      { id: "folders", label: "Foldery", icon: "icon-library", keywords: "foldery muzyka lokalna skanuj sciezka dysk" },
      { id: "import", label: "Importuj playlisty", icon: "icon-import", keywords: "import importuj spotify youtube soundcloud apple music deezer tidal m3u csv playlista" },
    ],
  },
  {
    group: "Aplikacja",
    items: [
      { id: "storage", label: "Pamięć podręczna", icon: "icon-queue", keywords: "pamiec podreczna cache dysk miejsce rozmiar baza danych" },
      { id: "about", label: "O aplikacji", icon: "icon-settings", keywords: "o aplikacji wersja vyra formaty" },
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
    else right.appendChild(rightEl);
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
  const shell = document.createElement("div");
  shell.className = "settings-shell";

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
