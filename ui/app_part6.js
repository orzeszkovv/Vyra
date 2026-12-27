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

// ---------------------------------------------------------------- Zen Fullscreen Now Playing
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
  setText($("#zen-status-label"), engine.isPlaying ? "Teraz odtwarzane" : "Wstrzymano");
  if (cov) {
    cov.style.background = coverGradient(tr ? tr.id : "vyra");
    if (tr && tr.hasCover) {
      const u = api.coverUrl(tr.id);
      cov.style.backgroundImage = `url("${u}")`;
      if (bg) bg.style.backgroundImage = `url("${u}")`;
    } else {
      cov.style.backgroundImage = "";
      if (bg) bg.style.backgroundImage = "";
    }
  }
  const playUse = $("#zen-play use");
  if (playUse) playUse.setAttribute("href", engine.isPlaying ? "#icon-pause" : "#icon-play");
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
    zenShowLyrics = !zenShowLyrics;
    $("#zen-layout")?.classList.toggle("no-lyrics", !zenShowLyrics);
    $("#zen-toggle-lyrics")?.classList.toggle("active", zenShowLyrics);
  });
  const volBar = $("#zen-volume-bar");
  if (volBar) {
    volBar.addEventListener("input", () => engine.setVolume(Number(volBar.value)));
  }
  const bar = $("#zen-seek-bar");
  if (bar) {
    bar.addEventListener("pointerdown", () => { zenSeeking = true; });
    bar.addEventListener("input", () => {
      const d = Number(bar.max) || 1;
      setRangeProgress(bar, (Number(bar.value) / d) * 100);
      setText($("#zen-time-current"), formatTime(Number(bar.value)));
    });
    bar.addEventListener("change", () => { zenSeeking = false; engine.seek(Number(bar.value)); });
    bar.addEventListener("pointerup", () => { zenSeeking = false; });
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
        const idx = Math.min(len - 1, Math.floor(Math.pow(i / bars, 1.6) * len));
        v = data[idx] / 255;
      } else {
        v = 0;
      }
      if (!engine.isPlaying && v < 0.02) v = 0.03 + 0.02 * Math.sin(idle + i * 0.35);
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
        if (authModalOpen) closeAuthModal();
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

// ---------------------------------------------------------------- media session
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
    }
    rerender();
  });
  engine.on("playstate", ({ playing }) => {
    updatePlayButton(playing);
    document.body.classList.toggle("is-playing", playing);
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = playing ? "playing" : "paused";
  });
  engine.on("timeupdate", updateTime);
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
  document.body.dataset.glass = s.glassIntensity || "medium";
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

// ---------------------------------------------------------------- boot
async function init() {
  cacheUi();
  initSlidingNav();
  bindEngine();
  bindPlayerBar();
  bindAuthModal();
  bindFloatingSearch();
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

  if (!state.tracks.length) {
    showToast("Biblioteka jest pusta. Kliknij „+ Dodaj folder”.", "info", 4000);
  }
}

if (typeof window !== "undefined") {
  window.vyra = ctx;
  window.vyraShowToast = showToast;
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
else init();

export { ctx, state, engine, actions, helpers, api };
