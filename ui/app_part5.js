  if (ui.seek && !seeking) {
    const d = duration > 0 ? duration : 0;
    ui.seek.max = String(d || 1);
    ui.seek.step = "0.1";
    ui.seek.value = String(d ? Math.min(currentTime, d) : 0);
    setRangeProgress(ui.seek, d ? (currentTime / d) * 100 : 0);
  }
  if (zenOpen) updateZenTime(currentTime, duration);
  if (lyricsOpen || zenOpen) syncLyricsHighlight(currentTime);
}

function setRangeProgress(el, pct) {
  if (el) el.style.setProperty("--progress", `${Math.max(0, Math.min(100, pct)).toFixed(2)}%`);
}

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
  bindSpeedAndSleep();
  bindZenMode();
  on($("#btn-queue-clear"), "click", () => { actions.clearQueue(); renderQueueDrawer(); });
  on(ui.addFolder, "click", () => actions.addFolder());
  on(ui.searchTrigger, "click", () => actions.openCommandPalette());
  on(ui.settings, "click", () => actions.setView("settings"));

  if (ui.seek) {
    on(ui.seek, "input", () => {
      seeking = true;
      const d = engine.duration;
      const v = Number(ui.seek.value) || 0;
      setText(ui.elapsed, formatTime(v));
      setRangeProgress(ui.seek, d ? (v / d) * 100 : 0);
    });
    on(ui.seek, "change", () => {
      engine.seek(Number(ui.seek.value) || 0);
      seeking = false;
    });
    on(ui.seek, "pointerup", () => { if (seeking) { engine.seek(Number(ui.seek.value) || 0); seeking = false; } });
  }

  if (ui.volume) {
    on(ui.volume, "input", () => engine.setVolume((Number(ui.volume.value) || 0) / volumeScale()));
    on(ui.volume, "wheel", (e) => {
      e.preventDefault();
      engine.setVolume(engine.volume + (e.deltaY < 0 ? 0.05 : -0.05));
    }, { passive: false });
  }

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

// ---------------------------------------------------------------- EQ panel + visualizer
let eqOpen = false;
let activeEqCategory = "Enhance";
let vizRaf = 0;

function renderEqPresetPills() {
  const host = $("#eq-preset-pills");
  if (!host) return;
  const group = EQ_CATEGORIES[activeEqCategory] || EQ_CATEGORIES.Enhance;
  host.innerHTML = "";
  Object.keys(group).forEach((name) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "eq-pill" + (engine.eqPreset === name ? " active" : "");
    btn.dataset.preset = name;
    btn.textContent = name;
    host.appendChild(btn);
  });
}

function buildEqControls() {
  $$("[data-eq-band]").forEach((input) => {
    on(input, "input", () => engine.setEqBand(Number(input.dataset.eqBand), Number(input.value)));
    on(input, "dblclick", () => engine.setEqBand(Number(input.dataset.eqBand), 0));
  });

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

async function loadLyricsForTrack(track) {
  const body = $("#lyrics-body");
  const heading = $("#lyrics-heading");
  const sub = $("#lyrics-sub");
  const cover = $("#lyrics-cover");
  const srcEl = $("#lyrics-source");
  if (!body) return;

  if (!track) {
    setText(heading, "Tekst piosenki");
    setText(sub, "Wybierz utwór");
    setText(srcEl, "");
    if (cover) cover.style.backgroundImage = "";
    body.innerHTML = `<div class="lyrics-empty">Włącz utwór, aby zobaczyć tekst piosenki.</div>`;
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

  activeLyricIndex = -1;
  setText(srcEl, "");
  setText($("#zen-lyrics-source"), "");
  body.innerHTML = `<div class="lyrics-empty">Szukanie tekstu piosenki…</div>`;
  const zenBody = $("#zen-lyrics-body");
  if (zenBody) zenBody.innerHTML = `<div class="lyrics-empty">Szukanie tekstu piosenki…</div>`;

  try {
    const data = await api.lyrics(track.id);
    if (engine.currentTrack?.id !== track.id) return;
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
    if (engine.currentTrack?.id !== track.id) return;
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
    container.addEventListener("wheel", () => {
      lyricsUserScrollUntilMap.set(container, performance.now() + 2600);
      const prevRaf = lyricsScrollRafs.get(container);
      if (prevRaf) { cancelAnimationFrame(prevRaf); lyricsScrollRafs.delete(container); }
    }, { passive: true });
  }
  container.innerHTML = "";
  if (currentLyrics.synced.length) {
    currentLyrics.synced.forEach((line, idx) => {
      const el = document.createElement("div");
      el.className = "lyric-line";
      el.dataset.lyricIdx = String(idx);
      el.textContent = line.text || "♪";
      el.addEventListener("click", () => {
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
