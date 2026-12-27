  searchInput.addEventListener("input", () => {
    state.settingsSearch = searchInput.value;
    rerender();
  });
  searchWrap.appendChild(searchInput);
  sidebar.appendChild(searchWrap);

  const q = (state.settingsSearch || "").trim().toLowerCase();
  const activeTab = state.settingsTab || "playback";

  SETTINGS_NAV.forEach((grp) => {
    const matches = grp.items.filter((it) => !q || it.label.toLowerCase().includes(q) || it.keywords.includes(q));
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

  const pane = document.createElement("div");
  pane.className = "settings-pane";

  const addPaneHeader = (title, sub) => {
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
    addPaneHeader("Importuj playlisty", "Przenieś swoje playlisty ze Spotify, YouTube Music, SoundCloud, Apple Music, Deezer, Tidal lub pliku.");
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
      urlInp = document.createElement("input");
      urlInp.type = "url";
      urlInp.className = "pl-modal-input";
      urlInp.placeholder = activeSrc.placeholder;
      uLabel.appendChild(urlInp);
      panel.appendChild(uLabel);
    }

    if (state.importStatus) {
      const stBox = document.createElement("div");
      stBox.className = "import-status-box " + (state.importStatus.type || "");
      stBox.textContent = state.importStatus.text;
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
        state.importStatus = {
          type: "ok",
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
    addPaneHeader("Wygląd", "Paleta kolorów i dynamiczne tło dopasowane do okładki.");
    const g1 = document.createElement("div");
    g1.className = "s-group-head";
    g1.innerHTML = `<span class="s-group-title">Motyw kolorystyczny</span>`;
    pane.appendChild(g1);
    const tCard = document.createElement("div");
    tCard.className = "s-card";
    const tGrid = document.createElement("div");
    tGrid.className = "theme-grid";
    const curTheme = state.settings.theme === "liner" ? "vyra" : (state.settings.theme || "vyra");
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
    g2.innerHTML = `<span class="s-group-title">Efekty</span>`;
    pane.appendChild(g2);
    const bgCard = document.createElement("div");
    bgCard.className = "s-card";
    bgCard.appendChild(makeSettingRow({
      iconId: "icon-albums",
      title: "Dynamiczne tło z okładki",
      desc: "Poświata w tle automatycznie dopasowuje kolory do aktualnie grającego utworu.",
      rightEl: makeSwitch(state.settings.ambientBackdrop !== false, (v) => { updateSettings({ ambientBackdrop: v }); applySettingsToUi(); }),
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
    bgCard.appendChild(makeSettingRow({
      iconId: "icon-settings",
      title: "Redukcja animacji",
      desc: "Wyłącza przejścia i efekty ruchu dla natychmiastowej reakcji interfejsu.",
      rightEl: makeSwitch(!!state.settings.reduceMotion, (v) => { updateSettings({ reduceMotion: v }); applySettingsToUi(); }),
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
