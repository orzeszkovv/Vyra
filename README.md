# Vyra — Szklany odtwarzacz muzyki na Windows

[![Strona Vyry](https://img.shields.io/badge/Strona_WWW-Vyra_Online-38bdf8?style=for-the-badge)](https://vyra-twoj-dzwiek-szklanym-wydaniu-oficjalna-e3hj2q9y7u.openbot.site)
[![GitHub Stars](https://img.shields.io/github/stars/orzeszkovv/Vyra?style=for-the-badge&logo=github&color=6ee7b7&label=Gwiazdki)](https://github.com/orzeszkovv/Vyra/stargazers)
[![Latest Release](https://img.shields.io/github/v/release/orzeszkovv/Vyra?style=for-the-badge&color=818cf8&label=Wersja)](https://github.com/orzeszkovv/Vyra/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/orzeszkovv/Vyra/total?style=for-the-badge&color=fbbf24&label=Pobrania)](https://github.com/orzeszkovv/Vyra/releases/latest)

> **Podoba Ci się Vyra? Zostaw gwiazdkę (⭐ Star) w prawym górnym rogu repozytorium!**  
> Każda gwiazdka napędza dalszy rozwój, nowe efekty dźwiękowe i kolejne aktualizacje.

---

## Strona internetowa i pobieranie (Windows 10 / 11)

Nie musisz instalować Pythona ani żadnych dodatków — zobacz stronę Vyry albo od razu pobierz gotowy plik i uruchom:

- **[🌐 Oficjalna strona Vyry (podgląd, funkcje i zrzuty ekranu)](https://vyra-twoj-dzwiek-szklanym-wydaniu-oficjalna-e3hj2q9y7u.openbot.site)**
- **[⬇️ Pobierz Vyra.exe (najnowsza wersja)](https://github.com/orzeszkovv/Vyra/releases/latest/download/Vyra.exe)**
- **[📦 Wszystkie wydania (Releases)](https://github.com/orzeszkovv/Vyra/releases)**

---

## Najważniejsze funkcje (v2.1)

- **Szklany interfejs i płynne animacje:** ciemne matowe szkło, dynamiczne tło z okładki utworu, przesuwany pasek nawigacji oraz płynne animacje paneli.
- **Tryb pełnoekranowy Zen + Tekst na żywo:** rozmyta okładka na całym ekranie i zsynchronizowany tekst piosenki w 5 motywach.
- **Silnik Tempo i Klimat:** **Slowed + Reverb**, **Nightcore**, tryb winylu (powiązanie tempa z wysokością) oraz studyjny pogłos z regulacją głębi.
- **10-pasmowy Equalizer + Limiter:** pasma od 32 Hz do 16 kHz, 16 presetów (Enhance, Genres, Accents), wbudowany wizualizator i ochrona przed przesterem.
- **Import playlist (do 500 utworów):** wklej link ze **Spotify, YouTube, SoundCloud, Apple Music** lub plik **CSV**, a Vyra automatycznie pobierze osobne okładki każdego utworu.
- **Stworzone dla Ciebie:** automatyczne miksy z wachlarzem okładek oparte na Twojej historii słuchania.
- **Konta Vyra i logowanie Google:** pełna edycja profilu, odznaka `OWNER` i separacja danych po wylogowaniu.
- **Skróty klawiszowe i Command Palette (`Ctrl+K`):** błyskawiczne wyszukiwanie i sterowanie bez odrywania rąk od klawiatury.

---

## Uruchomienie ze źródeł (dla developerów)

```powershell
pip install -r requirements.txt
python generate_vyra_assets.py
python vyra_app.py
```

Budowanie własnego `Vyra.exe`:

```powershell
pyinstaller --noconfirm Vyra.spec
```

---

Jeśli Vyra umila Ci słuchanie muzyki, kliknij **⭐ Star** u góry tej strony!
