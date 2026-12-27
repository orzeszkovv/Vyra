# Vyra — Desktop Music Player Specification

## Vision & Design Language
- **Name:** Vyra
- **Style:** Linear-inspired ultra-clean dark desktop UI with frosted glass surfaces, ambient album backdrop, and fluid animations.
- **Top Navigation Bar:** Start, Szukaj, Biblioteka, Playlisty, Ulubione, Konto Vyra, Ustawienia.
- **Bottom Player Bar:** Album art, track title/artist, like button, transport controls, seek bar, Tempo & Klimat, Sleep Timer, 10-band EQ, Lyrics, Queue, Volume.

## File Structure
- `vyra_app.py` — Desktop host + local HTTP/Range server + yt-dlp streaming + playlist importer + Vyra accounts
- `ui/index.html` — Main HTML shell
- `ui/styles.css` — Glassmorphic dark CSS design system
- `ui/audioEngine.js` — Web Audio API playback, 10-band EQ, studio reverb, tempo/pitch engine, visualizer
- `ui/views.js` — Library, Playlists, Favorites, Albums, Queue, Settings views
- `ui/commandPalette.js` — `Ctrl+K` Command Palette
- `ui/app.js` — Main frontend controller
- `generate_vyra_assets.py` — Procedural icon & demo track generator
- `Vyra.spec` — PyInstaller build spec for `Vyra.exe`
