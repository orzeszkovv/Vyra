# Vyra — Szklany odtwarzacz muzyki na Windows

[![Strona Vyry](https://img.shields.io/badge/Strona_WWW-Vyra_Online-38bdf8?style=for-the-badge)](https://vyra-twoj-dzwiek-szklanym-wydaniu-oficjalna-e3hj2q9y7u.openbot.site)
[![GitHub Stars](https://img.shields.io/github/stars/orzeszkovv/Vyra?style=for-the-badge&logo=github&color=6ee7b7&label=Gwiazdki)](https://github.com/orzeszkovv/Vyra/stargazers)
[![Latest Release](https://img.shields.io/github/v/release/orzeszkovv/Vyra?style=for-the-badge&color=818cf8&label=Wersja)](https://github.com/orzeszkovv/Vyra/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/orzeszkovv/Vyra/total?style=for-the-badge&color=fbbf24&label=Pobrania)](https://github.com/orzeszkovv/Vyra/releases/latest)

> **Podoba Ci się Vyra? Zostaw gwiazdkę (⭐ Star) w prawym górnym rogu repozytorium!**  
> Każda gwiazdka napędza dalszy rozwój, nowe efekty dźwiękowe i kolejne aktualizacje.

---

## Strona internetowa i pobieranie (Windows 10 / 11)

Nie musisz instalować Pythona ani żadnych dodatków — pobierz gotową paczkę, rozpakuj i uruchom `Vyra.exe`:

- **[🌐 Oficjalna strona Vyry (podgląd, funkcje i zrzuty ekranu)](https://vyra-twoj-dzwiek-szklanym-wydaniu-oficjalna-e3hj2q9y7u.openbot.site)**
- **[⬇️ Pobierz Vyra_Windows.zip (najnowsza wersja v2.4)](https://github.com/orzeszkovv/Vyra/releases/latest/download/Vyra_Windows.zip)**
- **[📦 Wszystkie wydania (Releases)](https://github.com/orzeszkovv/Vyra/releases)**

---

## Najważniejsze funkcje (v2.4)

- **Czysta paczka Windows bez fałszywych alarmów Defendera:** tryb `--onedir` bez samorozpakowywania i bez kompresji UPX, z metadanymi programu Windows (`Vyra Music Player`).
- **Szklany interfejs i płynne animacje:** ciemne matowe szkło, dynamiczne tło z okładki utworu, przypięty lewy pasek Ustawień oraz sprężyste przejścia widoków, kart i tekstów.
- **Szybsze i stabilniejsze odtwarzanie muzyki:** poprawiony ekstraktor strumieni audio oraz wstępne ładowanie kolejnych utworów w tle.
- **Ulepszeni Artyści i wyszukiwanie:** karta artysty od razu na samej górze wyników oraz pełniejsza lista utworów z filtrowaniem.
- **Tryb pełnoekranowy Zen + Tekst na żywo:** rozmyta okładka na całym ekranie i zsynchronizowany tekst piosenki w 5 motywach.
- **Silnik Tempo i Klimat:** **Slowed + Reverb**, **Nightcore**, tryb winylu oraz studyjny pogłos z regulacją głębi.
- **10-pasmowy Equalizer + Limiter:** pasma od 32 Hz do 16 kHz, 16 presetów, wbudowany wizualizator i ochrona przed przesterem.
- **Import playlist (do 500 utworów):** wklej link ze **Spotify, YouTube, SoundCloud, Apple Music** lub plik **CSV**, a Vyra automatycznie pobierze okładki.
- **Konta Vyra i logowanie Google:** pełna edycja profilu, statystyki słuchania i separacja danych po wylogowaniu.

---

## Uruchomienie ze źródeł (dla developerów)

```powershell
pip install -r requirements.txt
python generate_vyra_assets.py
python vyra_app.py
```

Budowanie własnej paczki Windows:

```powershell
pyinstaller --clean --noconfirm Vyra.spec
```

---

Jeśli Vyra umila Ci słuchanie muzyki, kliknij **⭐ Star** u góry tej strony!
