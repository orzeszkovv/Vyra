/* Vyra Mobile Touch Enhancements, Floating Search & Library Sync (v2.4) */
(function () {
  function initMobileEnhancements() {
    // 0. Smooth Sliding Pill Indicator in Mobile Bottom Nav Dock
    const mainNav = document.getElementById("main-nav");
    if (mainNav && !document.getElementById("m-nav-slider")) {
      const slider = document.createElement("span");
      slider.id = "m-nav-slider";
      slider.className = "m-nav-slider";
      slider.setAttribute("aria-hidden", "true");
      mainNav.insertBefore(slider, mainNav.firstChild);

      const getMobileTabs = () =>
        Array.from(mainNav.querySelectorAll(".nav-tab")).filter((t) => t.id !== "btn-live-search");

      const updateNavSlider = () => {
        if (window.innerWidth > 960) return;
        const tabs = getMobileTabs();
        const activeIdx = tabs.findIndex((t) => t.classList.contains("active"));
        if (activeIdx < 0) {
          slider.style.opacity = "0";
          return;
        }
        slider.style.opacity = "1";
        slider.style.transform = `translate3d(${activeIdx * 100}%, 0, 0)`;
      };

      updateNavSlider();
      const navObs = new MutationObserver(updateNavSlider);
      getMobileTabs().forEach((tab) => {
        navObs.observe(tab, { attributes: true, attributeFilter: ["class"] });
      });
      window.addEventListener("resize", updateNavSlider, { passive: true });
    }

    // 1. Floating circular Liquid Glass Search button -> opens Live Search (exact PC search experience!)
    const floatSearchBtn = document.getElementById("m-floating-search-btn");
    const liveSearchTrigger = document.getElementById("btn-live-search");
    const floatSearchOverlay = document.getElementById("floating-search");
    const floatSearchInput = document.getElementById("float-search-input");

    if (floatSearchBtn && liveSearchTrigger) {
      floatSearchBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        liveSearchTrigger.click();
        setTimeout(() => {
          if (floatSearchInput) floatSearchInput.focus();
        }, 60);
      });
    }

    if (floatSearchBtn && floatSearchOverlay) {
      const syncSearchActive = () => {
        floatSearchBtn.classList.toggle("active", !floatSearchOverlay.hidden);
      };
      syncSearchActive();
      new MutationObserver(syncSearchActive).observe(floatSearchOverlay, {
        attributes: true,
        attributeFilter: ["hidden"],
      });

      // Add a crisp touch Close button inside the mobile search bar
      const searchBar = floatSearchOverlay.querySelector(".float-search-bar");
      if (searchBar && !document.getElementById("m-search-close-btn")) {
        const closeBtn = document.createElement("button");
        closeBtn.id = "m-search-close-btn";
        closeBtn.type = "button";
        closeBtn.className = "m-search-close-btn";
        closeBtn.setAttribute("aria-label", "Zamknij wyszukiwanie");
        closeBtn.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#icon-close"/></svg>`;
        closeBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        });
        searchBar.appendChild(closeBtn);
      }
    }

    // 1b. Add "Przenieś konto i bibliotekę z komputera (.json)" directly inside the Login Modal
    const authCard = document.querySelector("#auth-modal .auth-card");
    if (authCard && !document.getElementById("m-auth-import-pc")) {
      const wrap = document.createElement("div");
      wrap.style.cssText = "margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,.1);display:flex;flex-direction:column;gap:8px";
      wrap.innerHTML = `
        <button type="button" id="m-auth-import-pc" class="btn" style="width:100%;justify-content:center;min-height:42px">
          Przenieś konto i bibliotekę z komputera (.json)
        </button>
        <input id="m-auth-import-file" type="file" accept=".json,application/json" hidden>
        <div id="m-auth-import-msg" style="font-size:12px;color:var(--accent);text-align:center;display:none"></div>
      `;
      authCard.appendChild(wrap);
      const btn = wrap.querySelector("#m-auth-import-pc");
      const fileInp = wrap.querySelector("#m-auth-import-file");
      const msg = wrap.querySelector("#m-auth-import-msg");
      btn.addEventListener("click", () => fileInp.click());
      fileInp.addEventListener("change", async () => {
        const f = fileInp.files && fileInp.files[0];
        if (!f) return;
        msg.style.display = "block";
        msg.style.color = "var(--accent)";
        msg.textContent = "Przenoszenie konta i biblioteki…";
        try {
          const text = await f.text();
          const parsed = JSON.parse(text);
          const resp = await fetch("/api/backup/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ data: parsed, merge: true }),
          });
          const out = await resp.json();
          if (!resp.ok || out.error) throw new Error(out.error || "Błąd importu");
          msg.textContent = "Konto i biblioteka zostały przeniesione!";
          setTimeout(() => {
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
            if (window.vyra && window.vyra.actions && window.vyra.actions.refresh) {
              window.vyra.actions.refresh();
            } else {
              location.reload();
            }
          }, 500);
        } catch (err) {
          msg.style.color = "#ff8f8f";
          msg.textContent = "Nieprawidłowy plik kopii z Vyry: " + (err.message || err);
        } finally {
          fileInp.value = "";
        }
      });
    }

    // 2. Tap on mini-player cover or title/artist opens Fullscreen Zen Player
    //    + Swipe left/right on mini-player skips Next / Previous track!
    const playerBar = document.querySelector(".player-bar");
    const meta = document.querySelector(".player-bar .player-meta");
    const cover = document.getElementById("player-cover");
    if (meta && cover) {
      meta.addEventListener("click", (e) => {
        if (window.innerWidth <= 960) {
          e.stopPropagation();
          cover.click();
        }
      });
    }
    if (playerBar) {
      let pStartX = 0;
      let pStartY = 0;
      playerBar.addEventListener("touchstart", (e) => {
        if (window.innerWidth > 960 || e.touches.length !== 1) return;
        pStartX = e.touches[0].clientX;
        pStartY = e.touches[0].clientY;
      }, { passive: true });
      playerBar.addEventListener("touchend", (e) => {
        if (!pStartX || window.innerWidth > 960) return;
        const dx = (e.changedTouches[0]?.clientX || 0) - pStartX;
        const dy = Math.abs((e.changedTouches[0]?.clientY || 0) - pStartY);
        pStartX = 0;
        if (Math.abs(dx) > 54 && dy < 40) {
          playerBar.style.transform = dx < 0 ? "translateX(-10px) scale(0.99)" : "translateX(10px) scale(0.99)";
          setTimeout(() => { playerBar.style.transform = ""; }, 180);
          const btnId = dx < 0 ? "btn-next" : "btn-prev";
          const targetBtn = document.getElementById(btnId);
          if (targetBtn) targetBtn.click();
        }
      }, { passive: true });
    }

    // 2b. Mount sleek glowing progress bar on mobile mini-player (synced directly from app.js updateTime, zero polling!)
    if (playerBar && !document.getElementById("m-mini-progress-fill")) {
      const track = document.createElement("div");
      track.className = "m-mini-progress-track";
      const progressFill = document.createElement("div");
      progressFill.id = "m-mini-progress-fill";
      progressFill.className = "m-mini-progress-fill";
      track.appendChild(progressFill);
      playerBar.appendChild(track);
    }

    // 3. Wire Mobile Quick-Tools Dock inside Zen Fullscreen Player
    const map = [
      ["m-zen-tempo", "btn-speed"],
      ["m-zen-eq", "btn-eq"],
      ["m-zen-lyrics", "zen-toggle-lyrics"],
      ["m-zen-queue", "btn-queue"],
      ["m-zen-sleep", "btn-sleep"],
    ];
    map.forEach(([mobileId, targetId]) => {
      const mBtn = document.getElementById(mobileId);
      const tBtn = document.getElementById(targetId);
      if (mBtn && tBtn) {
        mBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          tBtn.click();
        });
      }
    });

    // 4. Keep mobile Tempo label synced with #btn-speed
    const speedBtn = document.getElementById("btn-speed");
    const mSpeedLbl = document.getElementById("m-zen-speed-lbl");
    if (speedBtn && mSpeedLbl) {
      const syncSpeed = () => {
        mSpeedLbl.textContent = speedBtn.textContent.trim() || "1×";
      };
      syncSpeed();
      new MutationObserver(syncSpeed).observe(speedBtn, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }

    // 5. Swipe down on Zen Player closes Zen overlay (disabled while fullscreen lyrics is open or tilting 3D cover)
    const zen = document.getElementById("zen-overlay");
    const zenClose = document.getElementById("btn-zen-close");
    if (zen && zenClose) {
      let startY = 0;
      zen.addEventListener("touchstart", (e) => {
        if (zen.classList.contains("zen-lyrics-fs")) { startY = 0; return; }
        if (e.target && e.target.closest && e.target.closest("#zen-cover") && !document.body.classList.contains("no-3d-cover")) {
          startY = 0;
          return;
        }
        if (e.touches.length === 1 && zen.scrollTop <= 4) {
          startY = e.touches[0].clientY;
        } else {
          startY = 0;
        }
      }, { passive: true });
      zen.addEventListener("touchend", (e) => {
        if (!startY || zen.classList.contains("zen-lyrics-fs")) return;
        const endY = e.changedTouches[0]?.clientY || 0;
        if (endY - startY > 105 && zen.scrollTop <= 4) {
          zenClose.click();
        }
        startY = 0;
      }, { passive: true });
    }

    // 5b. Interactive 3D Cover Tilt on Mobile (Touch Drag + Subtle Gyroscope)
    const zenCover = document.getElementById("zen-cover");
    if (zenCover && zen) {
      let touchingCover = false;
      const apply3DTransform = (rx, ry, px, py, scale) => {
        zenCover.style.setProperty("--glare-x", `${(px * 100).toFixed(1)}%`);
        zenCover.style.setProperty("--glare-y", `${(py * 100).toFixed(1)}%`);
        zenCover.style.setProperty("--shadow-x", `${(-ry * 1.1).toFixed(1)}px`);
        zenCover.style.setProperty("--shadow-y", `${(24 + rx * 0.9).toFixed(1)}px`);
        zenCover.style.transform = `perspective(920px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale3d(${scale},${scale},${scale})`;
      };
      const reset3DCover = () => {
        touchingCover = false;
        zenCover.classList.remove("is-tilting");
        zenCover.style.transform = "";
        zenCover.style.removeProperty("--shadow-x");
        zenCover.style.removeProperty("--shadow-y");
      };
      const handleCoverTouch = (clientX, clientY) => {
        if (document.body.classList.contains("no-3d-cover") || document.body.classList.contains("reduce-motion")) return;
        const rect = zenCover.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const px = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        const py = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
        const rx = (0.5 - py) * 30;
        const ry = (px - 0.5) * 30;
        apply3DTransform(rx, ry, px, py, 1.04);
      };

      zenCover.addEventListener("touchstart", (e) => {
        if (window.innerWidth > 960 || e.touches.length !== 1) return;
        if (document.body.classList.contains("no-3d-cover") || document.body.classList.contains("reduce-motion")) return;
        touchingCover = true;
        zenCover.classList.add("is-tilting");
        handleCoverTouch(e.touches[0].clientX, e.touches[0].clientY);
      }, { passive: true });

      zenCover.addEventListener("touchmove", (e) => {
        if (!touchingCover || e.touches.length !== 1) return;
        e.preventDefault();
        handleCoverTouch(e.touches[0].clientX, e.touches[0].clientY);
      }, { passive: false });

      zenCover.addEventListener("touchend", reset3DCover, { passive: true });
      zenCover.addEventListener("touchcancel", reset3DCover, { passive: true });

      // Subtle gyroscope tilt when holding phone in Zen player
      if (typeof window.DeviceOrientationEvent !== "undefined") {
        let gyroRaf = 0;
        let lastRx = 0;
        let lastRy = 0;
        window.addEventListener("deviceorientation", (e) => {
          if (window.innerWidth > 960 || touchingCover || zen.hidden) return;
          if (document.body.classList.contains("no-3d-cover") || document.body.classList.contains("reduce-motion")) return;
          if (typeof e.beta !== "number" || typeof e.gamma !== "number") return;
          const targetRy = Math.max(-9, Math.min(9, e.gamma * 0.28));
          const targetRx = Math.max(-8, Math.min(8, (45 - e.beta) * 0.22));
          if (gyroRaf) return;
          gyroRaf = requestAnimationFrame(() => {
            gyroRaf = 0;
            if (touchingCover || zen.hidden || document.body.classList.contains("no-3d-cover")) return;
            lastRx += (targetRx - lastRx) * 0.18;
            lastRy += (targetRy - lastRy) * 0.18;
            const px = Math.max(0.1, Math.min(0.9, 0.5 + lastRy / 22));
            const py = Math.max(0.1, Math.min(0.9, 0.5 - lastRx / 22));
            zenCover.style.setProperty("--glare-x", `${(px * 100).toFixed(1)}%`);
            zenCover.style.setProperty("--glare-y", `${(py * 100).toFixed(1)}%`);
            zenCover.style.setProperty("--shadow-x", `${(-lastRy * 0.85).toFixed(1)}px`);
            zenCover.style.setProperty("--shadow-y", `${(24 + lastRx * 0.7).toFixed(1)}px`);
          });
        }, { passive: true });
      }

      // Immediately clear inline transform if user turns off 3D cover or animations
      new MutationObserver(() => {
        if (document.body.classList.contains("no-3d-cover") || document.body.classList.contains("reduce-motion")) {
          reset3DCover();
        }
      }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    }

    // 6. Inject PC Wi-Fi Library Sync Card into Settings -> Cache / Profile when rendered
    const viewRoot = document.getElementById("view-root");
    if (viewRoot) {
      const injectSyncCard = () => {
        if (document.getElementById("m-pc-sync-card")) return;
        const target = viewRoot.querySelector(".settings-pane, .profile-about-card");
        if (!target) return;
        const isProfileOrCache =
          !!viewRoot.querySelector("#btn-backup-export") ||
          !!viewRoot.querySelector(".profile-about-card");
        if (!isProfileOrCache) return;

        const card = document.createElement("div");
        card.id = "m-pc-sync-card";
        card.className = "m-sync-card";
        card.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <strong style="font-size:14.5px;color:#fff">Synchronizacja biblioteki z komputerem</strong>
            <span style="font-size:11px;font-weight:700;color:var(--accent)">Wi-Fi / Konto</span>
          </div>
          <p style="margin:0;font-size:12.5px;color:rgba(220,226,240,.78);line-height:1.45">
            Zaloguj się na konto Vyra, aby przypisać swoją bibliotekę, playlisty i polubione. Możesz też zsynchronizować je jednym kliknięciem z Vyra na komputerze (w tej samej sieci Wi-Fi) albo z pliku kopii zapasowej.
          </p>
          <div class="m-sync-row">
            <input id="m-sync-pc-url" type="url" placeholder="Adres PC Vyra, np. http://192.168.1.15:8765" value="${localStorage.getItem("vyra_pc_sync_url") || ""}">
            <button type="button" id="m-sync-pc-btn" class="btn primary">Synchronizuj z PC</button>
          </div>
          <div id="m-sync-status" style="font-size:12px;color:var(--accent);display:none"></div>
        `;
        const host = viewRoot.querySelector("#btn-backup-export")?.closest(".s-card")?.parentElement || target.parentElement;
        if (host) host.appendChild(card);

        const syncBtn = card.querySelector("#m-sync-pc-btn");
        const urlInput = card.querySelector("#m-sync-pc-url");
        const statusEl = card.querySelector("#m-sync-status");
        if (syncBtn && urlInput && statusEl) {
          syncBtn.addEventListener("click", async () => {
            const url = urlInput.value.trim();
            if (!url) {
              statusEl.style.display = "block";
              statusEl.style.color = "#ff8f8f";
              statusEl.textContent = "Wpisz adres komputera z uruchomioną Vyrą (np. http://192.168.1.15:8765).";
              return;
            }
            localStorage.setItem("vyra_pc_sync_url", url);
            syncBtn.disabled = true;
            syncBtn.textContent = "Synchronizuję…";
            statusEl.style.display = "block";
            statusEl.style.color = "var(--accent)";
            statusEl.textContent = "Łączenie z Vyrą na komputerze…";
            try {
              const resp = await fetch("/api/sync/pc", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ url }),
              });
              const data = await resp.json();
              if (!resp.ok || data.error) throw new Error(data.error || "Błąd połączenia");
              statusEl.textContent = "Zsynchronizowano bibliotekę, playlisty, polubione i ustawienia!";
              if (window.vyra && window.vyra.actions && window.vyra.actions.refresh) {
                window.vyra.actions.refresh();
              }
            } catch (err) {
              statusEl.style.color = "#ff8f8f";
              statusEl.textContent = "Nie udało się połączyć: " + (err.message || err);
            } finally {
              syncBtn.disabled = false;
              syncBtn.textContent = "Synchronizuj z PC";
            }
          });
        }
      };

      let syncTimer = 0;
      new MutationObserver(() => {
        if (syncTimer) return;
        syncTimer = requestAnimationFrame(() => {
          syncTimer = 0;
          injectSyncCard();
        });
      }).observe(viewRoot, { childList: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initMobileEnhancements);
  } else {
    initMobileEnhancements();
  }
})();
