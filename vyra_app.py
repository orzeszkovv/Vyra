import base64
import struct
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import ssl
import sys
import threading
import time
import urllib.parse
import uuid
import wave
import csv
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

try:
    from mutagen import File as MutagenFile
    from mutagen.id3 import ID3
    from mutagen.flac import FLAC
    from mutagen.mp4 import MP4
except ImportError:
    MutagenFile = None
    ID3 = None
    FLAC = None
    MP4 = None


try:
    import yt_dlp
except ImportError:
    yt_dlp = None

try:
    import certifi
except ImportError:
    certifi = None

try:
    from PIL import Image as PILImage
except ImportError:
    PILImage = None

import io
import colorsys
import shutil


def get_ssl_context():
    if certifi is not None:
        try:
            return ssl.create_default_context(cafile=certifi.where())
        except Exception:
            pass
    return ssl.create_default_context()

AUDIO_EXTENSIONS = {".mp3", ".wav", ".flac", ".ogg", ".m4a", ".aac"}

MIME_OVERRIDES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".flac": "audio/flac",
    ".ogg": "audio/ogg",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
}

DEMO_META = {
    "01_Midnight_Linear.wav": ("Midnight Pulse", "Vyra Studio", "Vyra Sessions"),
    "02_Indigo_Pulse.wav": ("Indigo Pulse", "Vyra Studio", "Vyra Sessions"),
    "03_Velvet_Horizon.wav": ("Velvet Horizon", "Vyra Studio", "Vyra Sessions"),
}

APP_VERSION = "2.4"

DEFAULT_SETTINGS = {
    "theme": "vyra",
    "accentColor": "#d4f3c8",
    "ambientBackdrop": True,
    "volume": 0.65,
    "eqEnabled": True,
    "eqPreset": "Flat",
    "eqBands": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    "shuffle": False,
    "repeat": "off",
    "lyricsTheme": "glass",
    "lyricsSize": "md",
    "lyricsBlur": True,
    "normalizeAudio": True,
    "crossfadeSec": 0,
    "autoplay": True,
    "audioQuality": "high",
    "compactMode": False,
    "glassIntensity": "medium",
    "reduceMotion": False,
    "autoLyrics": False,
    "skipSeconds": 5,
    "fontFamily": "jakarta",
    "coverGlow": True,
    "customEqPresets": {},
    "publicProfile": True,
    "showNowPlayingToFriends": True,
    "lastSeenVersion": "",
}


def default_community_friends() -> list[dict]:
    return [
        {
            "id": "friend_kuba",
            "username": "kuba_beats",
            "displayName": "Kuba",
            "bio": "Polski rap, nocne przejażdżki i bass boost w EQ.",
            "favoriteGenre": "Polski Rap",
            "status": "Nocny chill",
            "avatarColor": "linear-gradient(135deg,#3b82f6,#1d4ed8)",
            "bannerColor": "linear-gradient(135deg,#0f172a,#1e3a8a,#312e81)",
            "isCommunity": True,
            "isPublic": True,
            "minutesTotal": 1480,
            "streakDays": 12,
            "rotation": [
                {"title": "Patointeligencja", "artist": "Mata", "duration": 252},
                {"title": "Mówili", "artist": "Malik Montana", "duration": 186},
                {"title": "Kawior", "artist": "Avi, BL Beatz", "duration": 204},
            ],
            "playlists": [
                {"name": "Nocna Warszawa", "count": 24},
                {"name": "Klasyki PL", "count": 18},
            ],
        },
        {
            "id": "friend_maja",
            "username": "maja.wav",
            "displayName": "Maja",
            "bio": "Lo-Fi, slowed + reverb i kawa o 23:00.",
            "favoriteGenre": "Lo-Fi / Chill",
            "status": "Nauka z Lo-Fi",
            "avatarColor": "linear-gradient(135deg,#ec4899,#8b5cf6)",
            "bannerColor": "linear-gradient(135deg,#2e1065,#831843,#1e1b4b)",
            "isCommunity": True,
            "isPublic": True,
            "minutesTotal": 2130,
            "streakDays": 19,
            "rotation": [
                {"title": "After Dark", "artist": "Mr.Kitty", "duration": 257},
                {"title": "Sweater Weather", "artist": "The Neighbourhood", "duration": 240},
                {"title": "Space Song", "artist": "Beach House", "duration": 320},
            ],
            "playlists": [
                {"name": "Deszcz i Słuchawki", "count": 31},
                {"name": "Slowed Mood", "count": 15},
            ],
        },
        {
            "id": "friend_dawid",
            "username": "dawid_drift",
            "displayName": "Dawid",
            "bio": "Phonk, elektronika i trening o 6 rano.",
            "favoriteGenre": "Phonk & House",
            "status": "Na siłowni",
            "avatarColor": "linear-gradient(135deg,#f97316,#dc2626)",
            "bannerColor": "linear-gradient(135deg,#450a0a,#9a3412,#1c1917)",
            "isCommunity": True,
            "isPublic": True,
            "minutesTotal": 960,
            "streakDays": 7,
            "rotation": [
                {"title": "METAMORPHOSIS", "artist": "INTERWORLD", "duration": 143},
                {"title": "Murder In My Mind", "artist": "KORDHELL", "duration": 145},
                {"title": "RAVE", "artist": "Dxrk ダーク", "duration": 169},
            ],
            "playlists": [
                {"name": "Gym Phonk 2026", "count": 29},
                {"name": "Drift Session", "count": 14},
            ],
        },
    ]


def default_listening_stats() -> dict:
    return {
        "totalSeconds": 0,
        "dailySeconds": {},
        "hourlySeconds": [0] * 24,
        "artistSeconds": {},
        "trackSeconds": {},
        "lastPlayedDate": "",
        "streakDays": 0,
        "importHistory": [],
    }


def get_base_dir() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)
    return Path(__file__).resolve().parent


def get_data_dir() -> Path:
    appdata = os.environ.get("APPDATA")
    if appdata:
        p = Path(appdata) / "Vyra"
    else:
        p = Path.home() / ".vyra"
    p.mkdir(parents=True, exist_ok=True)
    return p


def stable_track_id(path_str: str) -> str:
    return hashlib.sha1(path_str.lower().encode("utf-8")).hexdigest()[:16]


def guess_mime(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in MIME_OVERRIDES:
        return MIME_OVERRIDES[ext]
    mime, _ = mimetypes.guess_type(str(path))
    return mime or "application/octet-stream"


def extract_metadata(file_path: Path, is_demo: bool = False) -> dict:
    ext = file_path.suffix.lower()
    stem = file_path.stem
    title = stem
    artist = "Nieznany artysta"
    album = "Bez albumu"
    duration = 0.0
    has_cover = False

    if is_demo and file_path.name in DEMO_META:
        title, artist, album = DEMO_META[file_path.name]
    else:
        if " - " in stem:
            parts = stem.split(" - ", 1)
            artist = parts[0].strip() or artist
            title = parts[1].strip() or title

    if ext == ".wav":
        try:
            with wave.open(str(file_path), "rb") as wf:
                frames = wf.getnframes()
                rate = wf.getframerate()
                if rate > 0:
                    duration = round(frames / float(rate), 2)
        except Exception:
            pass

    if MutagenFile is not None:
        try:
            audio = MutagenFile(str(file_path), easy=True)
            if audio is not None:
                if audio.info and getattr(audio.info, "length", None):
                    duration = round(float(audio.info.length), 2)
                if not is_demo:
                    t = audio.get("title")
                    a = audio.get("artist")
                    al = audio.get("album")
                    if t and t[0]:
                        title = str(t[0]).strip()
                    if a and a[0]:
                        artist = str(a[0]).strip()
                    if al and al[0]:
                        album = str(al[0]).strip()
            raw = MutagenFile(str(file_path), easy=False)
            if raw is not None:
                if hasattr(raw, "tags") and raw.tags:
                    for key in raw.tags.keys():
                        if str(key).startswith("APIC") or str(key) == "covr":
                            has_cover = True
                            break
                if hasattr(raw, "pictures") and raw.pictures:
                    has_cover = True
        except Exception:
            pass

    try:
        added_at = int(file_path.stat().st_mtime)
    except Exception:
        added_at = int(time.time())

    return {
        "id": stable_track_id(str(file_path)),
        "title": title,
        "artist": artist,
        "album": album,
        "duration": duration,
        "format": ext.lstrip(".").upper(),
        "path": str(file_path),
        "addedAt": added_at,
        "hasCover": has_cover,
        "isDemo": is_demo,
    }


def extract_cover_bytes(file_path: Path):
    if MutagenFile is None:
        return None, None
    try:
        raw = MutagenFile(str(file_path), easy=False)
        if raw is None:
            return None, None
        if hasattr(raw, "pictures") and raw.pictures:
            pic = raw.pictures[0]
            return pic.data, (pic.mime or "image/jpeg")
        if hasattr(raw, "tags") and raw.tags:
            for key, val in raw.tags.items():
                if str(key).startswith("APIC"):
                    return val.data, (getattr(val, "mime", None) or "image/jpeg")
                if str(key) == "covr" and val:
                    cover = val[0]
                    mime = "image/png" if getattr(cover, "imageformat", 0) == 14 else "image/jpeg"
                    return bytes(cover), mime
    except Exception:
        pass
    return None, None


def extract_cover_colors_from_bytes(img_bytes: bytes) -> dict | None:
    if PILImage is None or not img_bytes:
        return None
    try:
        im = PILImage.open(io.BytesIO(img_bytes)).convert("RGB")
        im.thumbnail((48, 48))
        pixels = list(im.getdata())
        if not pixels:
            return None
        # Bucket quantized colors and score by vibrancy + frequency
        buckets: dict[tuple[int, int, int], int] = {}
        for r, g, b in pixels:
            key = (r // 16 * 16 + 8, g // 16 * 16 + 8, b // 16 * 16 + 8)
            buckets[key] = buckets.get(key, 0) + 1

        scored = []
        for (r, g, b), count in buckets.items():
            h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
            if v < 0.14 or v > 0.96:
                weight = 0.25
            else:
                weight = (0.35 + s * 1.65) * (0.5 + min(v, 0.85))
            scored.append((count * weight, (r, g, b), h, s, v))
        scored.sort(key=lambda x: x[0], reverse=True)

        p_rgb = scored[0][1]
        p_h = scored[0][2]
        s_rgb = p_rgb
        for _, rgb, h, s, v in scored[1:]:
            hue_diff = min(abs(h - p_h), 1.0 - abs(h - p_h))
            if hue_diff > 0.12 or s > 0.35:
                s_rgb = rgb
                break

        def boost(rgb):
            r, g, b = rgb
            h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
            s = min(1.0, max(s, 0.42))
            v = min(0.92, max(v, 0.52))
            nr, ng, nb = colorsys.hsv_to_rgb(h, s, v)
            return int(nr * 255), int(ng * 255), int(nb * 255)

        r1, g1, b1 = boost(p_rgb)
        r2, g2, b2 = boost(s_rgb)
        return {
            "primary": f"rgba({r1}, {g1}, {b1}, 0.30)",
            "secondary": f"rgba({r2}, {g2}, {b2}, 0.22)",
            "tertiary": f"rgba({r1}, {g1}, {b1}, 0.14)",
            "hex": f"#{r1:02x}{g1:02x}{b1:02x}",
        }
    except Exception:
        return None


import unicodedata
from difflib import SequenceMatcher

GENERIC_ARTISTS = {
    "", "nieznany artysta", "nieznany wykonawca", "unknown artist", "unknown",
    "youtube", "youtube music", "soundcloud", "spotify", "vyra studio", "various artists",
}


def _norm_lyrics_text(s: str) -> str:
    s = unicodedata.normalize("NFKD", str(s or ""))
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = s.lower()
    s = re.sub(r"\[[^\]]*\]", " ", s)
    s = re.sub(r"\((?:official|prod\.?|feat\.?|ft\.?|video|audio|lyric|lyrics|visualizer|hd|4k|hq|explicit|clean|music video|tekst|slowed|reverb|sped up|nightcore)[^)]*\)", " ", s, flags=re.IGNORECASE)
    s = re.sub(r"\b(?:feat\.?|ft\.?|prod\.?|official|video|audio|lyrics?|visualizer|topic)\b", " ", s)
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _text_similarity(a: str, b: str) -> float:
    na, nb = _norm_lyrics_text(a), _norm_lyrics_text(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    seq = SequenceMatcher(None, na, nb).ratio()
    ta, tb = set(na.split()), set(nb.split())
    tok = len(ta & tb) / max(1, len(ta | tb))
    contain = 0.88 if (na in nb or nb in na) and min(len(na), len(nb)) >= 4 else 0.0
    return max(seq, tok, contain)


def _artist_similarity(track_artist: str, cand_artist: str) -> float:
    ta_raw = re.split(r"[,&/×;]|\b(?:feat\.?|ft\.?|x|and|i)\b", str(track_artist or ""), flags=re.IGNORECASE)
    ca_raw = re.split(r"[,&/×;]|\b(?:feat\.?|ft\.?|x|and|i)\b", str(cand_artist or ""), flags=re.IGNORECASE)
    ta_parts = [_norm_lyrics_text(p) for p in ta_raw if _norm_lyrics_text(p)]
    ca_parts = [_norm_lyrics_text(p) for p in ca_raw if _norm_lyrics_text(p)]
    if not ta_parts or not ca_parts:
        return 0.0
    best = _text_similarity(track_artist, cand_artist)
    for p1 in ta_parts:
        for p2 in ca_parts:
            if p1 == p2:
                return 1.0
            best = max(best, SequenceMatcher(None, p1, p2).ratio())
            if (p1 in p2 or p2 in p1) and min(len(p1), len(p2)) >= 3:
                best = max(best, 0.85)
    return best


def clean_music_query(title: str, artist: str) -> tuple[str, str]:
    t = str(title or "").strip()
    a = str(artist or "").strip()
    # Strip common YouTube suffixes like [Official Music Video], (prod. ...), (feat. ...), HD, 4K
    t = re.sub(r"\[[^\]]*\]", " ", t)
    t = re.sub(r"\((?:official|prod\.?|feat\.?|ft\.?|video|audio|lyric|lyrics|visualizer|hd|4k|hq|explicit|clean|music video|tekst)[^)]*\)", " ", t, flags=re.IGNORECASE)
    t = re.sub(r"\s+", " ", t).strip(" -|•")
    for sep in (" - ", " – ", " — ", " | "):
        if sep in t:
            parts = t.split(sep, 1)
            left, right = parts[0].strip(), parts[1].strip()
            if left and right:
                if not a or a.lower() in GENERIC_ARTISTS or _artist_similarity(a, left) >= 0.4:
                    a = left
                    t = right
                break
    # Strip trailing feat./prod. without parentheses
    t = re.sub(r"\s+(?:feat\.?|ft\.?|prod\.?)\s+.*$", "", t, flags=re.IGNORECASE).strip(" -|•")
    a = re.sub(r"\s*-\s*Topic$", "", a, flags=re.IGNORECASE).strip()
    a = re.sub(r"\s*VEVO$", "", a, flags=re.IGNORECASE).strip()
    return t, a


def parse_lrc(lrc_text: str) -> list[dict]:
    lines = []
    offset_sec = 0.0
    for raw in (lrc_text or "").splitlines():
        off_m = re.match(r"^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$", raw, flags=re.IGNORECASE)
        if off_m:
            try:
                offset_sec = int(off_m.group(1)) / 1000.0
            except Exception:
                pass
            continue
        matches = list(re.finditer(r"\[(\d+):(\d+(?:\.\d+)?)\]", raw))
        if not matches:
            continue
        text = re.sub(r"\[\d+:\d+(?:\.\d+)?\]", "", raw).strip()
        for m in matches:
            sec = max(0.0, int(m.group(1)) * 60 + float(m.group(2)) - offset_sec)
            lines.append({"time": round(sec, 2), "text": text})
    lines.sort(key=lambda x: x["time"])
    # Deduplicate consecutive identical timestamps with empty/duplicate text
    cleaned = []
    for ln in lines:
        if cleaned and abs(cleaned[-1]["time"] - ln["time"]) < 0.05 and cleaned[-1]["text"] == ln["text"]:
            continue
        cleaned.append(ln)
    return cleaned


def _score_lrclib_candidate(item: dict, title: str, artist: str, duration: float) -> float:
    if not isinstance(item, dict):
        return -1.0
    if item.get("instrumental"):
        return -1.0
    synced = (item.get("syncedLyrics") or "").strip()
    plain = (item.get("plainLyrics") or "").strip()
    if not synced and not plain:
        return -1.0

    cand_title = str(item.get("trackName") or item.get("name") or "")
    cand_artist = str(item.get("artistName") or "")
    t_sim = _text_similarity(title, cand_title)
    if t_sim < 0.62:
        return -1.0

    has_real_artist = _norm_lyrics_text(artist) not in GENERIC_ARTISTS
    if has_real_artist:
        a_sim = _artist_similarity(artist, cand_artist)
        if a_sim < 0.45:
            # Also check if candidate artist is contained in original title or vice versa
            if _text_similarity(f"{artist} {title}", f"{cand_artist} {cand_title}") < 0.72:
                return -1.0
    else:
        # Without a reliable artist, demand a very strong title match
        if t_sim < 0.84:
            return -1.0
        a_sim = 0.65

    score = t_sim * 0.58 + a_sim * 0.34
    cand_dur = float(item.get("duration") or 0)
    if duration and duration > 10 and cand_dur > 10:
        diff = abs(duration - cand_dur)
        if diff <= 5:
            score += 0.14
        elif diff <= 12:
            score += 0.07
        elif diff <= 25:
            score -= 0.05
        elif diff > 40:
            return -1.0
        else:
            score -= 0.18

    if synced:
        score += 0.08
    return score


def fetch_lyrics_for_track(track: dict) -> dict:
    import urllib.request
    # 1. Check local sidecar .lrc file
    if not track.get("isOnline") and track.get("path"):
        lrc_path = Path(track["path"]).with_suffix(".lrc")
        if lrc_path.is_file():
            try:
                content = lrc_path.read_text(encoding="utf-8", errors="ignore")
                synced = parse_lrc(content)
                return {"synced": synced, "plain": content, "source": "Lokalny .lrc"}
            except Exception:
                pass

    title, artist = clean_music_query(track.get("title", ""), track.get("artist", ""))
    if not title:
        return {"synced": [], "plain": "", "source": ""}

    duration = float(track.get("duration") or 0)
    has_real_artist = _norm_lyrics_text(artist) not in GENERIC_ARTISTS
    ctx = get_ssl_context()
    headers = {"User-Agent": "VyraMusicPlayer/2.2"}

    # 2a. Try LRCLIB exact match endpoint first when we have both artist and title
    if has_real_artist:
        try:
            params = {"track_name": title, "artist_name": artist}
            if duration > 10:
                params["duration"] = str(int(round(duration)))
            exact_url = f"https://lrclib.net/api/get?{urllib.parse.urlencode(params)}"
            req = urllib.request.Request(exact_url, headers=headers)
            with urllib.request.urlopen(req, timeout=7, context=ctx) as resp:
                exact_item = json.loads(resp.read().decode("utf-8"))
            if _score_lrclib_candidate(exact_item, title, artist, duration) >= 0.68:
                synced_raw = exact_item.get("syncedLyrics") or ""
                plain_raw = exact_item.get("plainLyrics") or ""
                return {
                    "synced": parse_lrc(synced_raw) if synced_raw else [],
                    "plain": plain_raw,
                    "source": f"LRCLIB · {exact_item.get('artistName', artist)}",
                }
        except Exception:
            pass

    # 2b. Structured search + strict scoring so wrong songs are rejected
    search_urls = []
    if has_real_artist:
        search_urls.append(
            f"https://lrclib.net/api/search?{urllib.parse.urlencode({'track_name': title, 'artist_name': artist})}"
        )
        search_urls.append(
            f"https://lrclib.net/api/search?{urllib.parse.urlencode({'q': f'{artist} {title}'})}"
        )
    else:
        search_urls.append(
            f"https://lrclib.net/api/search?{urllib.parse.urlencode({'track_name': title})}"
        )

    best_item = None
    best_score = 0.68  # Minimum strict confidence threshold

    for url in search_urls:
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=8, context=ctx) as resp:
                items = json.loads(resp.read().decode("utf-8"))
            if isinstance(items, list):
                for it in items:
                    sc = _score_lrclib_candidate(it, title, artist, duration)
                    if sc > best_score:
                        best_score = sc
                        best_item = it
            if best_item and best_score >= 0.92 and best_item.get("syncedLyrics"):
                break
        except Exception:
            continue

    if best_item:
        synced_raw = best_item.get("syncedLyrics") or ""
        plain_raw = best_item.get("plainLyrics") or ""
        matched_artist = best_item.get("artistName") or artist
        return {
            "synced": parse_lrc(synced_raw) if synced_raw else [],
            "plain": plain_raw,
            "source": f"LRCLIB · {matched_artist}" if matched_artist else "LRCLIB",
        }

    return {"synced": [], "plain": "", "source": ""}


def hash_password(password: str, salt: str | None = None) -> tuple[str, str]:
    s = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), s.encode("utf-8"), 120_000)
    return dk.hex(), s


def verify_password(password: str, stored_hash: str, salt: str) -> bool:
    if not stored_hash or not salt:
        return False
    dk, _ = hash_password(password, salt)
    return hmac.compare_digest(dk, stored_hash)


OWNER_EMAILS = {"robbosr716@gmail.com"}


def public_account_dict(acc: dict | None) -> dict | None:
    if not isinstance(acc, dict):
        return None
    email = str(acc.get("email", "") or "").strip()
    is_owner = email.lower() in OWNER_EMAILS
    return {
        "id": acc.get("id", ""),
        "username": acc.get("username", ""),
        "email": email,
        "displayName": acc.get("displayName", ""),
        "bio": acc.get("bio", ""),
        "status": acc.get("status", ""),
        "favoriteGenre": acc.get("favoriteGenre", ""),
        "avatar": acc.get("avatar", ""),
        "avatarColor": acc.get("avatarColor", "linear-gradient(135deg,#2a5e47,#d4f3c8)"),
        "bannerColor": acc.get("bannerColor", "linear-gradient(135deg,#182c25,#2d4f42,#161b26)"),
        "provider": acc.get("provider", "vyra"),
        "createdAt": acc.get("createdAt", 0),
        "isOwner": is_owner,
        "role": "OWNER" if is_owner else "USER",
    }


class VyraState:
    def __init__(self, base_dir: Path):
        self.base_dir = base_dir
        self.root_data_dir = get_data_dir()
        self.legacy_data_file = self.root_data_dir / "library.json"
        self.accounts_file = self.root_data_dir / "accounts.json"
        self.users_dir = self.root_data_dir / "users"
        self.users_dir.mkdir(parents=True, exist_ok=True)
        self.data_file = self.legacy_data_file
        self.lock = threading.RLock()

        self.accounts: list[dict] = []
        self.current_user_id: str | None = None

        self.folders: list[str] = []
        self.playlists: list[dict] = []
        self.favorites: list[str] = []
        self.online_tracks: list[dict] = []
        self.recent_ids: list[str] = []
        self.play_counts: dict[str, int] = {}
        self.listening_stats: dict = default_listening_stats()
        self.online_search_map: dict[str, dict] = {}
        self.stream_cache: dict[str, tuple[str, str, dict, float]] = {}
        self._stream_resolving: dict[str, threading.Event] = {}
        self.lyrics_cache: dict[str, dict] = {}
        self.cover_color_cache: dict[str, dict] = {}
        self.cover_resolve_failed: set[str] = set()
        self._cover_resolving: dict[str, threading.Event] = {}
        self.artist_cache: dict[str, tuple[list[dict], float]] = {}
        self.popular_cache: tuple[list[dict], str, float] = ([], "", 0.0)
        self.community_api_url: str = os.environ.get("VYRA_COMMUNITY_API", "").strip().rstrip("/")
        self.settings: dict = dict(DEFAULT_SETTINGS)
        self.friends: list[dict] = default_community_friends()
        self.now_playing: dict | None = None
        self.tracks: list[dict] = []
        self.track_map: dict[str, dict] = {}
        self.window = None

        self._load_accounts()
        self._load_active_user_state()

    def _load_accounts(self):
        if self.accounts_file.exists():
            try:
                data = json.loads(self.accounts_file.read_text(encoding="utf-8"))
                self.accounts = [a for a in data.get("accounts", []) if isinstance(a, dict) and a.get("id")]
                uid = data.get("currentUserId")
                if uid and any(a.get("id") == uid for a in self.accounts):
                    self.current_user_id = uid
                else:
                    self.current_user_id = None
            except Exception:
                self.accounts = []
                self.current_user_id = None

    def _save_accounts(self):
        with self.lock:
            payload = {
                "currentUserId": self.current_user_id,
                "accounts": self.accounts,
            }
            self.accounts_file.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")

    def get_current_account(self) -> dict | None:
        with self.lock:
            if not self.current_user_id:
                return None
            return next((a for a in self.accounts if a.get("id") == self.current_user_id), None)

    def get_public_user(self) -> dict | None:
        return public_account_dict(self.get_current_account())

    def has_legacy_data(self) -> bool:
        return self.legacy_data_file.exists() and self.legacy_data_file.stat().st_size > 20

    def _clear_memory_state(self):
        self.folders = []
        self.playlists = []
        self.favorites = []
        self.online_tracks = []
        self.recent_ids = []
        self.play_counts = {}
        self.listening_stats = default_listening_stats()
        self.friends = default_community_friends()
        self.now_playing = None
        self.settings = dict(DEFAULT_SETTINGS)
        self.tracks = []
        self.track_map = {}

    def _load_active_user_state(self):
        with self.lock:
            self._clear_memory_state()
            if not self.current_user_id:
                self.data_file = self.root_data_dir / "_guest.json"
                return
            self.data_file = self.users_dir / f"{self.current_user_id}.json"
            self.load()
            self.rescan()

    def register_account(self, display_name: str, username: str, email: str, password: str, import_legacy: bool = True) -> dict:
        dn = str(display_name or "").strip()
        un = re.sub(r"[^a-zA-Z0-9_.-]", "", str(username or "").strip().lstrip("@")).lower()
        em = str(email or "").strip().lower()
        pw = str(password or "")
        if not dn:
            raise ValueError("Podaj nazwę wyświetlaną.")
        if not un:
            un = re.sub(r"[^a-z0-9_]", "", dn.lower()) or f"vyra_{secrets.token_hex(3)}"
        if not em or "@" not in em:
            raise ValueError("Podaj poprawny adres e-mail.")
        if len(pw) < 4:
            raise ValueError("Hasło musi mieć co najmniej 4 znaki.")
        with self.lock:
            if any(a.get("email", "").lower() == em for a in self.accounts):
                raise ValueError("Konto z tym adresem e-mail już istnieje.")
            if any(a.get("username", "").lower() == un for a in self.accounts):
                raise ValueError("Ta nazwa użytkownika jest już zajęta.")
            pw_hash, pw_salt = hash_password(pw)
            uid = "u_" + uuid.uuid4().hex[:12]
            acc = {
                "id": uid,
                "username": un,
                "email": em,
                "displayName": dn,
                "bio": "",
                "status": "Słucham w Vyra",
                "favoriteGenre": "",
                "avatar": "",
                "avatarColor": "linear-gradient(135deg,#24523d,#d4f3c8)",
                "bannerColor": "linear-gradient(135deg,#182c25,#2e5446,#141822)",
                "provider": "vyra",
                "passwordHash": pw_hash,
                "passwordSalt": pw_salt,
                "createdAt": int(time.time()),
            }
            self.accounts.append(acc)
            self.current_user_id = uid
            self._save_accounts()
            user_file = self.users_dir / f"{uid}.json"
            if import_legacy and self.has_legacy_data() and not user_file.exists():
                try:
                    shutil.copy2(self.legacy_data_file, user_file)
                except Exception:
                    pass
            self._load_active_user_state()
            self.save()
            return {"user": public_account_dict(acc), "library": self.get_library()}

    def login_account(self, identifier: str, password: str) -> dict:
        ident = str(identifier or "").strip().lower().lstrip("@")
        pw = str(password or "")
        if not ident or not pw:
            raise ValueError("Podaj e-mail/login oraz hasło.")
        with self.lock:
            acc = next(
                (a for a in self.accounts if a.get("email", "").lower() == ident or a.get("username", "").lower() == ident),
                None,
            )
            if not acc:
                raise ValueError("Nie znaleziono konta o takim adresie lub nazwie.")
            if acc.get("provider") == "google" and not acc.get("passwordHash"):
                raise ValueError("To konto korzysta z logowania przez Google.")
            if not verify_password(pw, acc.get("passwordHash", ""), acc.get("passwordSalt", "")):
                raise ValueError("Nieprawidłowe hasło.")
            self.current_user_id = acc["id"]
            self._save_accounts()
            self._load_active_user_state()
            return {"user": public_account_dict(acc), "library": self.get_library()}

    def login_google(self, email: str, display_name: str = "", avatar: str = "", import_legacy: bool = True) -> dict:
        em = str(email or "").strip().lower()
        if not em or "@" not in em:
            raise ValueError("Podaj poprawny adres e-mail Google.")
        dn = str(display_name or "").strip() or em.split("@")[0].replace(".", " ").title()
        with self.lock:
            acc = next((a for a in self.accounts if a.get("email", "").lower() == em), None)
            if not acc:
                base_un = re.sub(r"[^a-z0-9_]", "", em.split("@")[0].lower()) or "google_user"
                un = base_un
                n = 1
                while any(a.get("username", "").lower() == un for a in self.accounts):
                    n += 1
                    un = f"{base_un}{n}"
                uid = "u_" + uuid.uuid4().hex[:12]
                acc = {
                    "id": uid,
                    "username": un,
                    "email": em,
                    "displayName": dn,
                    "bio": "",
                    "status": "Połączono z Google",
                    "favoriteGenre": "",
                    "avatar": str(avatar or ""),
                    "avatarColor": "linear-gradient(135deg,#2563eb,#60a5fa)",
                    "bannerColor": "linear-gradient(135deg,#172554,#1e3a8a,#111827)",
                    "provider": "google",
                    "passwordHash": "",
                    "passwordSalt": "",
                    "createdAt": int(time.time()),
                }
                self.accounts.append(acc)
                user_file = self.users_dir / f"{uid}.json"
                if import_legacy and self.has_legacy_data() and not user_file.exists():
                    try:
                        shutil.copy2(self.legacy_data_file, user_file)
                    except Exception:
                        pass
            self.current_user_id = acc["id"]
            self._save_accounts()
            self._load_active_user_state()
            self.save()
            return {"user": public_account_dict(acc), "library": self.get_library()}

    def logout_account(self) -> dict:
        with self.lock:
            self.current_user_id = None
            self._save_accounts()
            self._load_active_user_state()
            return {"user": None, "library": self.get_library()}

    def update_profile(self, patch: dict) -> dict:
        with self.lock:
            acc = self.get_current_account()
            if not acc:
                raise ValueError("Musisz być zalogowany, aby edytować profil.")
            if "displayName" in patch:
                dn = str(patch["displayName"] or "").strip()
                if not dn:
                    raise ValueError("Nazwa wyświetlana nie może być pusta.")
                acc["displayName"] = dn[:60]
            if "username" in patch:
                un = re.sub(r"[^a-zA-Z0-9_.-]", "", str(patch["username"] or "").strip().lstrip("@")).lower()
                if not un:
                    raise ValueError("Nazwa użytkownika nie może być pusta.")
                if any(a["id"] != acc["id"] and a.get("username", "").lower() == un for a in self.accounts):
                    raise ValueError("Ta nazwa użytkownika jest już zajęta.")
                acc["username"] = un[:32]
            if "email" in patch:
                em = str(patch["email"] or "").strip().lower()
                if not em or "@" not in em:
                    raise ValueError("Podaj poprawny adres e-mail.")
                if any(a["id"] != acc["id"] and a.get("email", "").lower() == em for a in self.accounts):
                    raise ValueError("Ten adres e-mail jest już używany.")
                acc["email"] = em[:120]
            if "bio" in patch:
                acc["bio"] = str(patch["bio"] or "").strip()[:280]
            if "status" in patch:
                acc["status"] = str(patch["status"] or "").strip()[:80]
            if "favoriteGenre" in patch:
                acc["favoriteGenre"] = str(patch["favoriteGenre"] or "").strip()[:60]
            if "avatar" in patch:
                av = str(patch["avatar"] or "")
                if len(av) <= 2_500_000:
                    acc["avatar"] = av
            if "avatarColor" in patch:
                acc["avatarColor"] = str(patch["avatarColor"] or "")[:120]
            if "bannerColor" in patch:
                acc["bannerColor"] = str(patch["bannerColor"] or "")[:160]
            new_pw = str(patch.get("newPassword") or "")
            if new_pw:
                if len(new_pw) < 4:
                    raise ValueError("Nowe hasło musi mieć co najmniej 4 znaki.")
                if acc.get("passwordHash"):
                    cur_pw = str(patch.get("currentPassword") or "")
                    if not verify_password(cur_pw, acc["passwordHash"], acc.get("passwordSalt", "")):
                        raise ValueError("Obecne hasło jest nieprawidłowe.")
                h, s = hash_password(new_pw)
                acc["passwordHash"] = h
                acc["passwordSalt"] = s
            self._save_accounts()
            return {"user": public_account_dict(acc)}

    def delete_account(self) -> dict:
        with self.lock:
            uid = self.current_user_id
            if not uid:
                return {"user": None, "library": self.get_library()}
            self.accounts = [a for a in self.accounts if a.get("id") != uid]
            self.current_user_id = None
            self._save_accounts()
            user_file = self.users_dir / f"{uid}.json"
            try:
                if user_file.exists():
                    user_file.unlink()
            except Exception:
                pass
            self._load_active_user_state()
            return {"user": None, "library": self.get_library()}

    def load(self):
        if self.data_file.exists():
            try:
                data = json.loads(self.data_file.read_text(encoding="utf-8"))
                self.folders = [f for f in data.get("folders", []) if isinstance(f, str)]
                self.playlists = data.get("playlists", [])
                self.favorites = data.get("favorites", [])
                self.online_tracks = data.get("online_tracks", [])
                self.recent_ids = data.get("recent_ids", [])
                self.play_counts = data.get("play_counts", {})
                raw_stats = data.get("listening_stats")
                st = default_listening_stats()
                if isinstance(raw_stats, dict):
                    st["totalSeconds"] = max(0, int(raw_stats.get("totalSeconds", 0) or 0))
                    if isinstance(raw_stats.get("dailySeconds"), dict):
                        st["dailySeconds"] = {str(k): int(v) for k, v in raw_stats["dailySeconds"].items() if isinstance(v, (int, float))}
                    hrs = raw_stats.get("hourlySeconds")
                    if isinstance(hrs, list) and len(hrs) == 24:
                        st["hourlySeconds"] = [max(0, int(x or 0)) for x in hrs]
                    if isinstance(raw_stats.get("artistSeconds"), dict):
                        st["artistSeconds"] = {str(k): int(v) for k, v in raw_stats["artistSeconds"].items() if isinstance(v, (int, float))}
                    if isinstance(raw_stats.get("trackSeconds"), dict):
                        st["trackSeconds"] = {str(k): int(v) for k, v in raw_stats["trackSeconds"].items() if isinstance(v, (int, float))}
                    st["lastPlayedDate"] = str(raw_stats.get("lastPlayedDate", "") or "")
                    st["streakDays"] = max(0, int(raw_stats.get("streakDays", 0) or 0))
                    if isinstance(raw_stats.get("importHistory"), list):
                        st["importHistory"] = raw_stats["importHistory"][:15]
                self.listening_stats = st
                if isinstance(data.get("friends"), list):
                    self.friends = [f for f in data.get("friends", []) if isinstance(f, dict) and f.get("username")]
                else:
                    self.friends = default_community_friends()
                self._flag_duplicate_playlist_covers()
                merged = dict(DEFAULT_SETTINGS)
                merged.update(data.get("settings", {}))
                if merged.get("theme") == "liner":
                    merged["theme"] = "vyra"
                self.settings = merged
            except Exception:
                pass

    def save(self):
        with self.lock:
            if not self.current_user_id:
                return
            payload = {
                "folders": self.folders,
                "playlists": self.playlists,
                "favorites": self.favorites,
                "online_tracks": self.online_tracks,
                "recent_ids": self.recent_ids[:60],
                "play_counts": self.play_counts,
                "listening_stats": self.listening_stats,
                "friends": self.friends,
                "settings": self.settings,
            }
            self.data_file.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")

    def build_my_public_profile(self) -> dict:
        acc = self.get_public_user() or {
            "id": "guest", "username": "gosc", "displayName": "Gość",
            "bio": "", "status": "", "favoriteGenre": "", "avatar": "",
            "avatarColor": "linear-gradient(135deg,#2a5e47,#d4f3c8)",
            "bannerColor": "linear-gradient(135deg,#182c25,#2d4f42,#161b26)",
            "isOwner": False,
        }
        top_tracks = sorted(
            [
                {
                    "id": t["id"],
                    "title": t.get("title", ""),
                    "artist": t.get("artist", ""),
                    "plays": int(self.play_counts.get(t["id"], 0)),
                    "hasCover": bool(t.get("hasCover")),
                }
                for t in self.tracks
                if self.play_counts.get(t["id"], 0) > 0
            ],
            key=lambda x: x["plays"],
            reverse=True,
        )[:6]
        public_pls = [
            {"id": p.get("id", ""), "name": p.get("name", "Playlista"), "count": len(p.get("trackIds") or p.get("tracks") or [])}
            for p in self.playlists
        ][:8]
        return {
            "username": acc.get("username", "vyra"),
            "displayName": acc.get("displayName", "Użytkownik Vyra"),
            "bio": acc.get("bio", ""),
            "status": acc.get("status", ""),
            "favoriteGenre": acc.get("favoriteGenre", ""),
            "avatar": acc.get("avatar", ""),
            "avatarColor": acc.get("avatarColor", "linear-gradient(135deg,#2a5e47,#d4f3c8)"),
            "bannerColor": acc.get("bannerColor", "linear-gradient(135deg,#182c25,#2d4f42,#161b26)"),
            "isOwner": bool(acc.get("isOwner")),
            "isSelf": True,
            "isPublic": bool(self.settings.get("publicProfile", True)),
            "showNowPlaying": bool(self.settings.get("showNowPlayingToFriends", True)),
            "minutesTotal": int((self.listening_stats.get("totalSeconds", 0) or 0) // 60),
            "streakDays": int(self.listening_stats.get("streakDays", 0) or 0),
            "nowPlaying": self.now_playing if self.settings.get("showNowPlayingToFriends", True) else None,
            "topTracks": top_tracks,
            "playlists": public_pls,
        }

    def encode_friend_code(self) -> str:
        prof = self.build_my_public_profile()
        compact = {
            "u": str(prof.get("username") or "vyra"),
            "d": str(prof.get("displayName") or "Użytkownik Vyra"),
            "b": str(prof.get("bio") or "")[:120],
            "g": str(prof.get("favoriteGenre") or "")[:40],
            "s": str(prof.get("status") or "")[:60],
            "ac": prof.get("avatarColor"),
            "bc": prof.get("bannerColor"),
            "m": prof.get("minutesTotal", 0),
            "st": prof.get("streakDays", 0),
            "np": prof.get("nowPlaying") and {
                "title": prof["nowPlaying"].get("title", ""),
                "artist": prof["nowPlaying"].get("artist", ""),
                "duration": prof["nowPlaying"].get("duration", 0),
            },
            "pl": (prof.get("playlists") or [])[:4],
        }
        raw = json.dumps(compact, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        return "VYRA-" + base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")

    def _hydrate_friend(self, f: dict) -> dict:
        out = dict(f)
        rot = out.get("rotation")
        if isinstance(rot, list) and rot:
            slot = int(time.time() // 210) % len(rot)
            cur = rot[slot]
            elapsed = int(time.time() % max(60, int(cur.get("duration") or 180)))
            out["nowPlaying"] = {
                "title": cur.get("title", ""),
                "artist": cur.get("artist", ""),
                "duration": cur.get("duration", 180),
                "position": elapsed,
                "playing": True,
            }
            out["online"] = True
        else:
            out.setdefault("online", bool(out.get("nowPlaying")))
        return out

    def get_social_payload(self) -> dict:
        with self.lock:
            my_prof = self.build_my_public_profile()
            code = self.encode_friend_code()
            hydrated = [self._hydrate_friend(f) for f in self.friends]
            return {
                "myProfile": my_prof,
                "friendCode": code,
                "friends": hydrated,
            }

    def add_friend(self, query: str) -> dict:
        raw = str(query or "").strip()
        if not raw:
            raise ValueError("Wpisz @nick albo kod znajomego VYRA-...")
        new_friend = None
        if raw.upper().startswith("VYRA-"):
            b64 = raw[5:].strip()
            pad = "=" * (-len(b64) % 4)
            try:
                data = json.loads(base64.urlsafe_b64decode((b64 + pad).encode("ascii")).decode("utf-8"))
                un = re.sub(r"[^a-zA-Z0-9_.-]", "", str(data.get("u") or "")).lower()
                if not un:
                    raise ValueError("Nieprawidłowy kod znajomego.")
                np = data.get("np")
                new_friend = {
                    "id": f"friend_{un}_{secrets.token_hex(3)}",
                    "username": un,
                    "displayName": str(data.get("d") or un)[:40],
                    "bio": str(data.get("b") or "Słucha muzyki w Vyra.")[:140],
                    "favoriteGenre": str(data.get("g") or "Muzyka")[:40],
                    "status": str(data.get("s") or "Aktywny w Vyra")[:60],
                    "avatarColor": str(data.get("ac") or "linear-gradient(135deg,#2a5e47,#d4f3c8)"),
                    "bannerColor": str(data.get("bc") or "linear-gradient(135deg,#182c25,#2d4f42,#161b26)"),
                    "isCommunity": False,
                    "isPublic": True,
                    "minutesTotal": int(data.get("m") or 0),
                    "streakDays": int(data.get("st") or 1),
                    "nowPlaying": np if isinstance(np, dict) and np.get("title") else None,
                    "playlists": data.get("pl") if isinstance(data.get("pl"), list) else [],
                }
            except Exception:
                raise ValueError("Nie udało się odczytać kodu znajomego VYRA-...")
        else:
            un = re.sub(r"[^a-zA-Z0-9_.-]", "", raw.lstrip("@")).lower()
            if not un:
                raise ValueError("Podaj poprawny @nick znajomego.")
            # Check local accounts on this Vyra first
            local_acc = next((a for a in self.accounts if a.get("username", "").lower() == un), None)
            if local_acc:
                pub = public_account_dict(local_acc)
                new_friend = {
                    "id": f"friend_{pub['username']}",
                    "username": pub["username"],
                    "displayName": pub["displayName"],
                    "bio": pub.get("bio") or "Użytkownik Vyra",
                    "favoriteGenre": pub.get("favoriteGenre") or "Muzyka",
                    "status": pub.get("status") or "W aplikacji Vyra",
                    "avatarColor": pub.get("avatarColor"),
                    "bannerColor": pub.get("bannerColor"),
                    "isOwner": bool(pub.get("isOwner")),
                    "isCommunity": False,
                    "isPublic": True,
                    "minutesTotal": 0,
                    "streakDays": 1,
                    "nowPlaying": None,
                    "playlists": [],
                }
            else:
                palette = [
                    ("linear-gradient(135deg,#06b6d4,#3b82f6)", "linear-gradient(135deg,#083344,#1e3a8a,#0f172a)"),
                    ("linear-gradient(135deg,#10b981,#14b8a6)", "linear-gradient(135deg,#064e3b,#115e59,#0f172a)"),
                    ("linear-gradient(135deg,#a855f7,#ec4899)", "linear-gradient(135deg,#3b0764,#831843,#1e1b4b)"),
                    ("linear-gradient(135deg,#f59e0b,#ef4444)", "linear-gradient(135deg,#451a03,#7f1d1d,#1c1917)"),
                ]
                ac, bc = palette[sum(ord(c) for c in un) % len(palette)]
                new_friend = {
                    "id": f"friend_{un}_{secrets.token_hex(3)}",
                    "username": un,
                    "displayName": raw.lstrip("@")[:40],
                    "bio": "Dodany znajomy w Vyra.",
                    "favoriteGenre": "Różne gatunki",
                    "status": "W aplikacji Vyra",
                    "avatarColor": ac,
                    "bannerColor": bc,
                    "isCommunity": False,
                    "isPublic": True,
                    "minutesTotal": 0,
                    "streakDays": 1,
                    "nowPlaying": None,
                    "playlists": [],
                }
        with self.lock:
            self.friends = [f for f in self.friends if f.get("username", "").lower() != new_friend["username"].lower()]
            self.friends.insert(0, new_friend)
            self.save()
        return self._hydrate_friend(new_friend)

    def remove_friend(self, username: str):
        un = str(username or "").strip().lstrip("@").lower()
        with self.lock:
            self.friends = [f for f in self.friends if f.get("username", "").lower() != un]
            self.save()

    def get_public_profile_by_username(self, username: str) -> dict | None:
        un = str(username or "").strip().lstrip("@").lower()
        my_prof = self.build_my_public_profile()
        if not un or un == my_prof["username"].lower() or un == "me":
            return my_prof
        with self.lock:
            found = next((f for f in self.friends if f.get("username", "").lower() == un), None)
        if found:
            hf = self._hydrate_friend(found)
            hf["isSelf"] = False
            if "topTracks" not in hf:
                hf["topTracks"] = [
                    {"title": r.get("title", ""), "artist": r.get("artist", ""), "plays": 12 - i * 3}
                    for i, r in enumerate(hf.get("rotation") or [])
                ]
            return hf
        return None

    def update_now_playing(self, payload: dict):
        track = payload.get("track") if isinstance(payload, dict) else None
        playing = bool(payload.get("playing")) if isinstance(payload, dict) else False
        position = float(payload.get("position") or 0) if isinstance(payload, dict) else 0.0
        with self.lock:
            if isinstance(track, dict) and track.get("title"):
                self.now_playing = {
                    "id": track.get("id", ""),
                    "title": str(track.get("title", ""))[:120],
                    "artist": str(track.get("artist", ""))[:120],
                    "duration": float(track.get("duration") or 0),
                    "position": position,
                    "playing": playing,
                    "updatedAt": int(time.time()),
                }
            else:
                self.now_playing = None

    def rescan(self):
        with self.lock:
            if not self.current_user_id:
                self.tracks = []
                self.track_map = {}
                return
            found: list[dict] = []
            seen_ids: set[str] = set()

            demo_dir = self.base_dir / "assets" / "demo"
            if demo_dir.exists():
                for fp in sorted(demo_dir.iterdir()):
                    if fp.is_file() and fp.suffix.lower() in AUDIO_EXTENSIONS:
                        t = extract_metadata(fp, is_demo=True)
                        if t["id"] not in seen_ids:
                            seen_ids.add(t["id"])
                            found.append(t)

            for folder in self.folders:
                root_path = Path(folder)
                if not root_path.exists():
                    continue
                for dirpath, _, filenames in os.walk(root_path):
                    for fn in sorted(filenames):
                        fp = Path(dirpath) / fn
                        if fp.suffix.lower() in AUDIO_EXTENSIONS:
                            t = extract_metadata(fp, is_demo=False)
                            if t["id"] not in seen_ids:
                                seen_ids.add(t["id"])
                                found.append(t)

            for t in self.online_tracks:
                tid = t.get("id")
                if tid and tid not in seen_ids:
                    seen_ids.add(tid)
                    found.append(t)

            self.tracks = found
            self.track_map = {t["id"]: t for t in found}

    def get_track(self, track_id: str) -> dict | None:
        with self.lock:
            return self.track_map.get(track_id) or self.online_search_map.get(track_id)

    def search_online(self, query: str, limit: int = 15) -> list[dict]:
        if yt_dlp is None:
            raise RuntimeError("yt-dlp nie jest zainstalowane")
        q = query.strip()
        if not q:
            return []
        is_url = q.startswith("http://") or q.startswith("https://")
        lim = max(4, min(30, int(limit or 15)))
        target = q if is_url else f"ytsearch{lim}:{q}"
        ydl_opts = {
            "quiet": True,
            "no_warnings": True,
            "extract_flat": "in_playlist" if is_url else True,
            "skip_download": True,
            "default_search": "ytsearch",
            "socket_timeout": 10,
            "cachedir": False,
        }
        results = []
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(target, download=False)
        entries = info.get("entries") if isinstance(info, dict) and "entries" in info else ([info] if info else [])
        for entry in entries or []:
            if not isinstance(entry, dict):
                continue
            url = entry.get("webpage_url") or entry.get("url") or ""
            if url and not url.startswith("http"):
                url = f"https://www.youtube.com/watch?v={url}"
            if not url:
                continue
            # Skip YouTube channel/playlist-only entries without video duration
            dur_val = float(entry.get("duration") or 0)
            if not is_url and ("/channel/" in url or "/@" in url or (dur_val <= 0 and "youtube.com" in url)):
                continue
            tid = "online_" + hashlib.sha1(url.encode("utf-8")).hexdigest()[:12]
            thumb = entry.get("thumbnail") or ""
            if not thumb and entry.get("thumbnails"):
                thumb = entry["thumbnails"][-1].get("url", "")
            if not thumb and entry.get("id") and "youtube" in url:
                thumb = f"https://i.ytimg.com/vi/{entry['id']}/hqdefault.jpg"
            source = "SoundCloud" if "soundcloud.com" in url else "YouTube Music"
            track = {
                "id": tid,
                "title": entry.get("title") or "Bez tytułu",
                "artist": entry.get("uploader") or entry.get("channel") or source,
                "album": source,
                "duration": round(float(entry.get("duration") or 0), 2),
                "format": "ONLINE",
                "path": url,
                "url": url,
                "thumbnail": thumb,
                "addedAt": int(time.time()),
                "hasCover": bool(thumb),
                "isDemo": False,
                "isOnline": True,
            }
            with self.lock:
                self.online_search_map[tid] = track
            results.append(track)
        return results

    def save_online_track(self, track: dict) -> dict:
        with self.lock:
            tid = track.get("id")
            if tid and not any(t.get("id") == tid for t in self.online_tracks):
                self.online_tracks.append(track)
                self.save()
                self.rescan()
        return self.get_library()

    def resolve_online_stream(self, url: str, force_refresh: bool = False) -> tuple[str, str, dict]:
        now = time.time()
        wait_ev = None
        if not force_refresh:
            with self.lock:
                cached = self.stream_cache.get(url)
                if cached and cached[3] > now:
                    return cached[0], cached[1], cached[2]
                wait_ev = self._stream_resolving.get(url)
        if wait_ev is not None:
            wait_ev.wait(timeout=12)
            with self.lock:
                cached = self.stream_cache.get(url)
                if cached and cached[3] > time.time():
                    return cached[0], cached[1], cached[2]
        if yt_dlp is None:
            raise RuntimeError("yt-dlp nie jest zainstalowane")
        ev = threading.Event()
        with self.lock:
            self._stream_resolving[url] = ev
        try:
            quality = str(self.settings.get("audioQuality") or "high").lower()
            if quality == "low":
                fmt = "worstaudio[abr>=48][protocol^=http]/bestaudio[abr<=96][protocol^=http]/bestaudio/best"
            elif quality == "medium":
                fmt = "bestaudio[abr<=160][protocol^=http]/bestaudio/best"
            else:
                fmt = "bestaudio[ext=m4a][protocol^=http]/bestaudio[ext=webm][protocol^=http]/bestaudio[protocol^=http]/bestaudio/best"
            ydl_opts = {
                "quiet": True,
                "no_warnings": True,
                "format": fmt,
                "skip_download": True,
                "noplaylist": True,
                "cachedir": False,
                "socket_timeout": 12,
                "default_search": "ytsearch",
            }
            try:
                with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                    info = ydl.extract_info(url, download=False)
            except Exception:
                fallback_opts = dict(ydl_opts, format="bestaudio/best")
                with yt_dlp.YoutubeDL(fallback_opts) as ydl:
                    info = ydl.extract_info(url, download=False)
            if isinstance(info, dict) and info.get("entries"):
                entries = [e for e in info["entries"] if isinstance(e, dict)]
                info = entries[0] if entries else {}
            stream_url = info.get("url") if isinstance(info, dict) else None
            ext = (info.get("ext") or "m4a").lower() if isinstance(info, dict) else "m4a"
            mime = MIME_OVERRIDES.get("." + ext, "audio/mp4" if ext in ("m4a", "mp4") else "audio/webm")
            headers = dict((info.get("http_headers") if isinstance(info, dict) else None) or {})
            headers["Accept-Encoding"] = "identity"
            if not stream_url:
                raise RuntimeError("Nie udało się pobrać strumienia audio")
            # Backfill thumbnail/duration for lazily imported tracks
            if isinstance(info, dict) and url.startswith("ytsearch"):
                thumb = info.get("thumbnail") or ""
                dur = round(float(info.get("duration") or 0), 2)
                if thumb or dur:
                    changed = False
                    with self.lock:
                        for t in self.online_tracks:
                            if t.get("url") == url or t.get("path") == url:
                                if thumb and (not t.get("thumbnail") or t.get("coverNeedsResolve")):
                                    t["thumbnail"] = thumb
                                    t["hasCover"] = True
                                    t.pop("coverNeedsResolve", None)
                                    self.cover_color_cache.pop(t.get("id", ""), None)
                                    changed = True
                                if dur and not t.get("duration"):
                                    t["duration"] = dur
                                    changed = True
                    if changed:
                        self.save()
            with self.lock:
                self.stream_cache[url] = (stream_url, mime, headers, time.time() + 3000)
            return stream_url, mime, headers
        finally:
            ev.set()
            with self.lock:
                if self._stream_resolving.get(url) is ev:
                    self._stream_resolving.pop(url, None)

    def prefetch_online_streams(self, track_ids: list[str]):
        if not isinstance(track_ids, list) or yt_dlp is None:
            return
        urls: list[str] = []
        now = time.time()
        for tid in track_ids[:3]:
            tr = self.get_track(str(tid or ""))
            if not tr or not tr.get("isOnline"):
                continue
            u = tr.get("url") or tr.get("path") or ""
            if not u:
                continue
            with self.lock:
                cached = self.stream_cache.get(u)
                if (cached and cached[3] > now) or u in self._stream_resolving:
                    continue
            urls.append(u)
        for u in urls:
            def _bg(target_url=u):
                try:
                    self.resolve_online_stream(target_url)
                except Exception:
                    pass
            threading.Thread(target=_bg, daemon=True).start()

    def get_artist_tracks(self, artist_name: str) -> dict:
        clean_name = re.sub(r"\s*-\s*Topic$", "", str(artist_name or "").strip(), flags=re.IGNORECASE).strip()
        if not clean_name:
            return {"artist": "", "localTracks": [], "onlineTracks": [], "albums": []}
        low = clean_name.lower()
        with self.lock:
            local_tracks = [
                t for t in self.tracks
                if low in (t.get("artist") or "").lower()
            ]
            cached = self.artist_cache.get(low)
        now = time.time()
        if cached and cached[1] > now:
            online_tracks = cached[0]
        else:
            online_tracks = []
            if yt_dlp is not None:
                buckets: list[list[dict]] = [[], []]
                def _q(idx: int, q_str: str, lim: int):
                    try:
                        buckets[idx] = self.search_online(q_str, limit=lim)
                    except Exception:
                        buckets[idx] = []
                t1 = threading.Thread(target=_q, args=(0, f"{clean_name}", 24), daemon=True)
                t2 = threading.Thread(target=_q, args=(1, f"{clean_name} audio", 16), daemon=True)
                t1.start(); t2.start()
                t1.join(timeout=14); t2.join(timeout=14)
                merged_raw = buckets[0] + buckets[1]
                seen_ids: set[str] = set()
                seen_titles: set[str] = set()
                for tr in merged_raw:
                    tid = tr.get("id") or ""
                    dur = float(tr.get("duration") or 0)
                    # Skip 15+ min full album mixes / podcasts
                    if dur > 900:
                        continue
                    norm_t = re.sub(r"[^a-z0-9ąćęłńóśźż]+", "", (tr.get("title") or "").lower())
                    if not tid or tid in seen_ids or (norm_t and norm_t in seen_titles):
                        continue
                    seen_ids.add(tid)
                    if norm_t:
                        seen_titles.add(norm_t)
                    online_tracks.append(tr)
                    if len(online_tracks) >= 32:
                        break
                if online_tracks:
                    with self.lock:
                        self.artist_cache[low] = (online_tracks, now + 900)
        # Group albums from local tracks
        album_map = {}
        for t in local_tracks:
            alb = (t.get("album") or "").strip()
            if not alb or alb.lower() in ("youtube music", "soundcloud", "online", "nieznany album"):
                continue
            if alb not in album_map:
                album_map[alb] = {"name": alb, "count": 0, "coverTrackId": t.get("id") if t.get("hasCover") else None}
            album_map[alb]["count"] += 1
            if not album_map[alb]["coverTrackId"] and t.get("hasCover"):
                album_map[alb]["coverTrackId"] = t.get("id")
        return {
            "artist": clean_name,
            "localTracks": local_tracks,
            "onlineTracks": online_tracks,
            "albums": list(album_map.values()),
        }

    def _flag_duplicate_playlist_covers(self):
        """Detect tracks that inherited a shared playlist cover instead of their own artwork."""
        url_tracks: dict[str, set[tuple[str, str]]] = {}
        for t in self.online_tracks:
            th = str(t.get("thumbnail") or "").strip()
            if not th or t.get("coverNeedsResolve"):
                continue
            key = (str(t.get("title") or "").strip().lower(), str(t.get("artist") or "").strip().lower())
            url_tracks.setdefault(th, set()).add(key)
        shared_urls = {u for u, keys in url_tracks.items() if len(keys) >= 3}
        if not shared_urls:
            return
        for t in self.online_tracks:
            th = str(t.get("thumbnail") or "").strip()
            if th in shared_urls:
                t["coverFallback"] = th
                t["coverNeedsResolve"] = True
                t["hasCover"] = True

    def _fetch_track_artwork_url(self, title: str, artist: str, spotify_uri: str = "") -> str:
        import urllib.request
        import urllib.parse
        ctx = get_ssl_context()

        # 1. Exact Spotify oEmbed lookup when track URI is known
        if spotify_uri:
            m_id = re.search(r"(?:spotify:track:|open\.spotify\.com/track/)([a-zA-Z0-9]+)", spotify_uri)
            if m_id:
                try:
                    sp_url = f"https://open.spotify.com/oembed?url=https://open.spotify.com/track/{m_id.group(1)}"
                    req = urllib.request.Request(sp_url, headers={"User-Agent": "Mozilla/5.0"})
                    with urllib.request.urlopen(req, timeout=5, context=ctx) as resp:
                        data = json.loads(resp.read().decode("utf-8", errors="ignore"))
                        thumb = str(data.get("thumbnail_url") or "").strip()
                        if thumb:
                            return thumb
                except Exception:
                    pass

        clean_title = re.sub(r"\s*[\(\[].*?(?:prod\.|feat\.|ft\.|official|video|audio|lyrics).*?[\)\]]", "", str(title or ""), flags=re.IGNORECASE).strip() or str(title or "").strip()
        primary_artist = re.split(r"[,&]|\s+feat\.?\s+|\s+ft\.?\s+", str(artist or ""), maxsplit=1, flags=re.IGNORECASE)[0].strip()
        if primary_artist.lower() in ("spotify", "youtube music", "soundcloud", "apple music", "deezer", "tidal", "lista / plik", "online"):
            primary_artist = ""
        query = f"{primary_artist} {clean_title}".strip() if primary_artist else clean_title
        if not query:
            return ""

        # 2. Deezer public Search API (fast, accurate for Polish & global tracks)
        try:
            dz_url = f"https://api.deezer.com/search?q={urllib.parse.quote(query)}&limit=1"
            req = urllib.request.Request(dz_url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=5, context=ctx) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="ignore"))
                items = data.get("data") or []
                if items and isinstance(items[0], dict):
                    alb = items[0].get("album") or {}
                    thumb = str(alb.get("cover_big") or alb.get("cover_medium") or alb.get("cover") or "").strip()
                    if thumb:
                        return thumb
        except Exception:
            pass

        # 3. iTunes Search API fallback
        try:
            it_url = f"https://itunes.apple.com/search?term={urllib.parse.quote(query)}&entity=song&limit=1"
            req = urllib.request.Request(it_url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=5, context=ctx) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="ignore"))
                items = data.get("results") or []
                if items and isinstance(items[0], dict):
                    art = str(items[0].get("artworkUrl100") or items[0].get("artworkUrl60") or "").strip()
                    if art:
                        return re.sub(r"\d+x\d+bb", "500x500bb", art)
        except Exception:
            pass

        return ""

    def resolve_track_cover(self, track: dict) -> str:
        if not track or not track.get("isOnline"):
            return ""
        tid = str(track.get("id") or "")
        if not track.get("coverNeedsResolve") and track.get("thumbnail"):
            return str(track["thumbnail"])
        if tid in self.cover_resolve_failed:
            return str(track.get("coverFallback") or "")

        ev = None
        is_owner = False
        with self.lock:
            existing = self._cover_resolving.get(tid)
            if existing is not None:
                ev = existing
            else:
                ev = threading.Event()
                self._cover_resolving[tid] = ev
                is_owner = True

        if not is_owner:
            ev.wait(timeout=8.0)
            with self.lock:
                fresh = self.track_map.get(tid) or track
                if not fresh.get("coverNeedsResolve") and fresh.get("thumbnail"):
                    return str(fresh["thumbnail"])
                return str(fresh.get("coverFallback") or "")

        try:
            resolved = self._fetch_track_artwork_url(
                track.get("title", ""),
                track.get("artist", ""),
                track.get("spotifyUri", ""),
            )
            if resolved:
                with self.lock:
                    track["thumbnail"] = resolved
                    track["hasCover"] = True
                    track.pop("coverNeedsResolve", None)
                    for t in self.online_tracks:
                        if t.get("id") == tid:
                            t["thumbnail"] = resolved
                            t["hasCover"] = True
                            t.pop("coverNeedsResolve", None)
                    if tid in self.track_map:
                        self.track_map[tid]["thumbnail"] = resolved
                        self.track_map[tid]["hasCover"] = True
                        self.track_map[tid].pop("coverNeedsResolve", None)
                    self.cover_color_cache.pop(tid, None)
                    self.save()
                return resolved
            else:
                with self.lock:
                    self.cover_resolve_failed.add(tid)
                return str(track.get("coverFallback") or "")
        finally:
            with self.lock:
                self._cover_resolving.pop(tid, None)
            ev.set()

    def prefetch_track_covers(self, tracks: list[dict], limit: int = 16):
        targets = [t for t in tracks[:limit] if t.get("isOnline") and t.get("coverNeedsResolve")]
        if not targets:
            return
        def _worker():
            from concurrent.futures import ThreadPoolExecutor
            with ThreadPoolExecutor(max_workers=4) as ex:
                for t in targets:
                    ex.submit(self.resolve_track_cover, t)
        threading.Thread(target=_worker, daemon=True).start()

    def get_cover_colors(self, track: dict) -> dict | None:
        tid = track.get("id")
        if not tid:
            return None
        with self.lock:
            if tid in self.cover_color_cache:
                return self.cover_color_cache[tid]
        img_bytes = None
        if track.get("isOnline"):
            img_url = self.resolve_track_cover(track)
            if img_url:
                import urllib.request
                try:
                    req = urllib.request.Request(img_url, headers={"User-Agent": "Mozilla/5.0"})
                    with urllib.request.urlopen(req, timeout=8, context=get_ssl_context()) as resp:
                        img_bytes = resp.read()
                except Exception:
                    img_bytes = None
        elif track.get("path"):
            img_bytes, _ = extract_cover_bytes(Path(track["path"]))

        colors = extract_cover_colors_from_bytes(img_bytes) if img_bytes else None
        if colors:
            with self.lock:
                self.cover_color_cache[tid] = colors
        return colors

    def get_popular_tracks(self) -> dict:
        now = time.time()
        with self.lock:
            cached_tracks, cached_source, expires = self.popular_cache
            if cached_tracks and expires > now:
                return {"tracks": cached_tracks, "source": cached_source}

        # 1. If a central Vyra community stats server is configured, fetch aggregated global plays
        if self.community_api_url:
            import urllib.request
            try:
                req = urllib.request.Request(
                    f"{self.community_api_url}/popular",
                    headers={"User-Agent": "VyraMusicPlayer/1.0"},
                )
                with urllib.request.urlopen(req, timeout=6, context=get_ssl_context()) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                tracks = data.get("tracks") if isinstance(data, dict) else []
                if tracks:
                    with self.lock:
                        for t in tracks:
                            if t.get("id"):
                                self.online_search_map[t["id"]] = t
                        self.popular_cache = (tracks, "Społeczność Vyra", now + 300)
                    return {"tracks": tracks, "source": "Społeczność Vyra"}
            except Exception:
                pass

        # 2. Fallback: live global trending chart via yt-dlp so Popular is always populated across listeners
        if yt_dlp is not None:
            try:
                tracks = self.search_online("top hits popular songs 2026 official audio")[:10]
                if tracks:
                    with self.lock:
                        self.popular_cache = (tracks, "Trendy globalne", now + 1800)
                    return {"tracks": tracks, "source": "Trendy globalne"}
            except Exception:
                pass

        with self.lock:
            return {"tracks": self.tracks[:8], "source": "Lokalna biblioteka"}

    def record_play(self, track: dict) -> dict:
        if not isinstance(track, dict):
            return self.get_library()
        tid = track.get("id")
        if not tid:
            return self.get_library()
        with self.lock:
            if track.get("isOnline") and not any(t.get("id") == tid for t in self.online_tracks):
                self.online_tracks.append(track)
                self.rescan()
            self.recent_ids = [tid] + [x for x in self.recent_ids if x != tid]
            self.recent_ids = self.recent_ids[:60]
            self.play_counts[tid] = int(self.play_counts.get(tid, 0)) + 1
            self.save()
            return {
                "recentIds": list(self.recent_ids),
                "playCounts": dict(self.play_counts),
                "listeningStats": self.listening_stats,
                "tracks": self.tracks,
            }

    def record_listening_tick(self, track_id: str = "", artist: str = "", seconds: int = 10) -> dict:
        import datetime
        sec = max(1, min(60, int(seconds or 0)))
        now = datetime.datetime.now()
        today = now.strftime("%Y-%m-%d")
        yesterday = (now - datetime.timedelta(days=1)).strftime("%Y-%m-%d")
        clean_artist = re.sub(r"\s*[-–—]\s*Topic$", "", str(artist or "").strip(), flags=re.I).strip()
        with self.lock:
            st = self.listening_stats
            st["totalSeconds"] = int(st.get("totalSeconds", 0)) + sec
            daily = st.setdefault("dailySeconds", {})
            daily[today] = int(daily.get(today, 0)) + sec
            # Keep last 45 days
            if len(daily) > 45:
                for old_k in sorted(daily.keys())[:-45]:
                    daily.pop(old_k, None)
            hrs = st.get("hourlySeconds")
            if not isinstance(hrs, list) or len(hrs) != 24:
                hrs = [0] * 24
                st["hourlySeconds"] = hrs
            hrs[now.hour] = int(hrs[now.hour]) + sec
            if clean_artist and clean_artist.lower() not in ("unknown", "unknown artist", "nieznany artysta", "vyra"):
                artists = st.setdefault("artistSeconds", {})
                artists[clean_artist] = int(artists.get(clean_artist, 0)) + sec
            if track_id:
                tsecs = st.setdefault("trackSeconds", {})
                tsecs[str(track_id)] = int(tsecs.get(str(track_id), 0)) + sec
            last_d = st.get("lastPlayedDate", "")
            if last_d != today:
                if last_d == yesterday:
                    st["streakDays"] = int(st.get("streakDays", 0)) + 1
                else:
                    st["streakDays"] = max(1, 1)
                st["lastPlayedDate"] = today
            self.save()
            return {"listeningStats": st}

    def get_storage_stats(self) -> dict:
        with self.lock:
            lib_bytes = self.data_file.stat().st_size if self.data_file.exists() else 0
            demo_bytes = 0
            local_bytes = 0
            local_count = 0
            demo_count = 0
            online_count = 0
            for t in self.tracks:
                if t.get("isOnline"):
                    online_count += 1
                elif t.get("isDemo"):
                    demo_count += 1
                    try:
                        demo_bytes += Path(t["path"]).stat().st_size
                    except Exception:
                        pass
                else:
                    local_count += 1
                    try:
                        local_bytes += Path(t["path"]).stat().st_size
                    except Exception:
                        pass
            cache_bytes = len(json.dumps(self.lyrics_cache, ensure_ascii=False).encode("utf-8")) + len(self.stream_cache) * 512 + len(self.cover_color_cache) * 256
            free_disk = 0
            total_disk = 0
            try:
                usage = shutil.disk_usage(str(self.data_file.parent))
                free_disk = usage.free
                total_disk = usage.total
            except Exception:
                pass
            return {
                "libraryJsonBytes": lib_bytes,
                "demoBytes": demo_bytes,
                "demoCount": demo_count,
                "localBytes": local_bytes,
                "localCount": local_count,
                "onlineCount": online_count,
                "favoritesCount": len(self.favorites),
                "playlistsCount": len(self.playlists),
                "historyCount": len(self.recent_ids),
                "lyricsCacheCount": len(self.lyrics_cache),
                "streamCacheCount": len(self.stream_cache),
                "cacheBytes": cache_bytes,
                "freeDiskBytes": free_disk,
                "totalDiskBytes": total_disk,
                "dataPath": str(self.data_file),
            }

    def import_playlist(self, source: str, url: str = "", text: str = "", custom_name: str = "") -> dict:
        import urllib.request
        src = str(source or "auto").strip().lower()
        raw_url = str(url or "").strip()
        raw_text = str(text or "").strip()
        pl_name = str(custom_name or "").strip()

        if not self.current_user_id:
            raise ValueError("Zaloguj się na konto Vyra, aby zaimportować playlistę.")

        source_accents = {
            "spotify": "linear-gradient(135deg,#14532d,#1db954)",
            "youtube": "linear-gradient(135deg,#7f1d1d,#ff0033)",
            "soundcloud": "linear-gradient(135deg,#7c2d12,#ff5500)",
            "apple": "linear-gradient(135deg,#881337,#fa243c)",
            "deezer": "linear-gradient(135deg,#4c1d95,#a238ff)",
            "tidal": "linear-gradient(135deg,#0f172a,#38bdf8)",
            "file": "linear-gradient(135deg,#1e3a2f,#d4f3c8)",
        }
        source_labels = {
            "spotify": "Spotify",
            "youtube": "YouTube Music",
            "soundcloud": "SoundCloud",
            "apple": "Apple Music",
            "deezer": "Deezer",
            "tidal": "Tidal",
            "file": "Plik / Lista",
        }

        imported_tracks: list[dict] = []
        import_note = ""
        MAX_IMPORT = 500

        def _register_track(track: dict):
            tid = track.get("id")
            if not tid:
                return
            with self.lock:
                self.online_search_map[tid] = track
                if not any(t.get("id") == tid for t in self.online_tracks):
                    self.online_tracks.append(track)

        def _make_lazy_track(
            title: str,
            artist: str,
            platform: str,
            duration: float = 0.0,
            thumb: str = "",
            direct_url: str = "",
            cover_fallback: str = "",
            spotify_uri: str = "",
            cover_needs_resolve: bool = False,
        ) -> dict:
            clean_title = str(title or "Bez tytułu").strip()
            clean_artist = str(artist or platform).strip()
            query_str = f"{clean_artist} {clean_title}".strip() if clean_artist and clean_artist.lower() != platform.lower() else clean_title
            t_url = direct_url if direct_url.startswith("http") else f"ytsearch1:{query_str}"
            tid = "online_" + hashlib.sha1(t_url.lower().encode("utf-8")).hexdigest()[:12]
            tr = {
                "id": tid,
                "title": clean_title,
                "artist": clean_artist,
                "album": platform,
                "duration": round(float(duration or 0), 2),
                "format": "ONLINE",
                "path": t_url,
                "url": t_url,
                "thumbnail": thumb,
                "addedAt": int(time.time()),
                "hasCover": bool(thumb or cover_needs_resolve or cover_fallback),
                "isDemo": False,
                "isOnline": True,
            }
            if cover_fallback:
                tr["coverFallback"] = cover_fallback
            if spotify_uri:
                tr["spotifyUri"] = spotify_uri
            if cover_needs_resolve and not thumb:
                tr["coverNeedsResolve"] = True
            return tr

        # 1. Direct yt-dlp playlist (YouTube / YouTube Music / SoundCloud)
        if raw_url and (src in ("youtube", "soundcloud") or "youtube.com" in raw_url or "youtu.be" in raw_url or "soundcloud.com" in raw_url):
            if yt_dlp is None:
                raise RuntimeError("yt-dlp nie jest zainstalowane.")
            ydl_opts = {
                "quiet": True,
                "no_warnings": True,
                "extract_flat": True,
                "skip_download": True,
                "playlistend": MAX_IMPORT,
                "ignoreerrors": True,
            }
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(raw_url, download=False)
            if not isinstance(info, dict):
                raise ValueError("Nie udało się odczytać tej playlisty.")
            if not pl_name:
                pl_name = str(info.get("title") or "").strip() or f"Import z {source_labels.get(src, 'Online')}"
            entries = info.get("entries") or ([info] if info.get("webpage_url") else [])
            for entry in entries[:MAX_IMPORT]:
                if not isinstance(entry, dict):
                    continue
                t_url = entry.get("webpage_url") or entry.get("url") or ""
                if t_url and not t_url.startswith("http"):
                    t_url = f"https://www.youtube.com/watch?v={t_url}"
                if not t_url:
                    continue
                title_raw = str(entry.get("title") or "").strip()
                if title_raw in ("[Deleted video]", "[Private video]", "[Unavailable video]"):
                    continue
                tid = "online_" + hashlib.sha1(t_url.encode("utf-8")).hexdigest()[:12]
                thumb = entry.get("thumbnail") or ""
                if not thumb and entry.get("thumbnails"):
                    thumb = entry["thumbnails"][-1].get("url", "")
                if not thumb and entry.get("id") and "youtube" in t_url:
                    thumb = f"https://i.ytimg.com/vi/{entry['id']}/hqdefault.jpg"
                platform = "SoundCloud" if "soundcloud.com" in t_url else "YouTube Music"
                track = {
                    "id": tid,
                    "title": title_raw or "Bez tytułu",
                    "artist": entry.get("uploader") or entry.get("channel") or platform,
                    "album": platform,
                    "duration": round(float(entry.get("duration") or 0), 2),
                    "format": "ONLINE",
                    "path": t_url,
                    "url": t_url,
                    "thumbnail": thumb,
                    "addedAt": int(time.time()),
                    "hasCover": bool(thumb),
                    "isDemo": False,
                    "isOnline": True,
                }
                _register_track(track)
                imported_tracks.append(track)

        # 2. Spotify / Apple Music / Deezer / Tidal public playlist URL
        elif raw_url:
            parsed_items: list[tuple[str, str, float, str, str]] = []
            fetch_url = raw_url
            m_sp = re.search(r"open\.spotify\.com/(?:intl-[a-z]+/)?playlist/([a-zA-Z0-9]+)", raw_url)
            if m_sp:
                src = "spotify"
                fetch_url = f"https://open.spotify.com/embed/playlist/{m_sp.group(1)}"
            req = urllib.request.Request(
                fetch_url,
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36"},
            )
            with urllib.request.urlopen(req, timeout=15, context=get_ssl_context()) as resp:
                html = resp.read().decode("utf-8", errors="ignore")

            # Try __NEXT_DATA__ (Spotify Embed)
            m_next = re.search(r'<script[^>]+id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, flags=re.DOTALL)
            if m_next:
                try:
                    nd = json.loads(m_next.group(1))
                    entity = nd.get("props", {}).get("pageProps", {}).get("state", {}).get("data", {}).get("entity", {})
                    if not pl_name and entity.get("name"):
                        pl_name = str(entity["name"]).strip()
                    pl_cover = ""
                    cov_sources = (entity.get("coverArt") or {}).get("sources") or []
                    if cov_sources and isinstance(cov_sources[0], dict):
                        pl_cover = str(cov_sources[0].get("url") or "")
                    track_list = entity.get("trackList") or []
                    for item in track_list[:MAX_IMPORT]:
                        t_title = str(item.get("title") or "").strip()
                        t_sub = str(item.get("subtitle") or "").replace("\u00a0", " ").strip()
                        t_dur = float(item.get("duration") or 0) / 1000.0
                        t_uri = str(item.get("uri") or "").strip()
                        if t_title:
                            parsed_items.append((t_title, t_sub, t_dur, pl_cover, t_uri))
                    if len(track_list) >= 100:
                        import_note = "Spotify udostępnia w podglądzie publicznym maks. 100 utworów. Dla większych playlist użyj pliku .csv (Exportify) w zakładce Plik / Lista."
                except Exception:
                    pass

            # Fallback JSON-LD (Apple Music / Deezer / Tidal)
            if not parsed_items:
                for m_ld in re.finditer(r'<script[^>]+type="application/ld\+json"[^>]*>(.*?)</script>', html, flags=re.DOTALL):
                    try:
                        ld = json.loads(m_ld.group(1))
                        if isinstance(ld, dict):
                            if not pl_name and ld.get("name"):
                                pl_name = str(ld["name"]).strip()
                            ld_img = ld.get("image")
                            pl_cover = ld_img if isinstance(ld_img, str) else (ld_img[0] if isinstance(ld_img, list) and ld_img else "")
                            tracks_ld = ld.get("track") or ld.get("tracks") or []
                            if isinstance(tracks_ld, dict):
                                tracks_ld = tracks_ld.get("itemListElement") or []
                            for it in tracks_ld[:MAX_IMPORT]:
                                obj = it.get("item") if isinstance(it, dict) and isinstance(it.get("item"), dict) else it
                                if not isinstance(obj, dict):
                                    continue
                                tn = str(obj.get("name") or "").strip()
                                by = obj.get("byArtist")
                                an = ""
                                if isinstance(by, dict):
                                    an = str(by.get("name") or "")
                                elif isinstance(by, list) and by and isinstance(by[0], dict):
                                    an = str(by[0].get("name") or "")
                                if tn:
                                    parsed_items.append((tn, an, 0.0, pl_cover, ""))
                    except Exception:
                        continue

            if not parsed_items:
                raise ValueError("Nie udało się odczytać listy utworów z tego linku (upewnij się, że playlista jest publiczna lub wklej listę utworów ręcznie).")

            platform = source_labels.get(src, "Online")
            for t_title, t_artist, t_dur, fallback_cover, t_uri in parsed_items[:MAX_IMPORT]:
                tr = _make_lazy_track(
                    t_title,
                    t_artist,
                    platform,
                    duration=t_dur,
                    thumb="",
                    cover_fallback=fallback_cover,
                    spotify_uri=t_uri,
                    cover_needs_resolve=True,
                )
                _register_track(tr)
                imported_tracks.append(tr)

        # 3. Text / M3U / CSV import
        elif raw_text:
            parsed_items = []
            lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
            # Check CSV header (e.g. Exportify: Track Name,Artist Name)
            if lines and ("," in lines[0]) and ("track" in lines[0].lower() or "title" in lines[0].lower()):
                reader = csv.DictReader(io.StringIO(raw_text))
                for row in reader:
                    t = (row.get("Track Name") or row.get("Title") or row.get("title") or row.get("Song") or "").strip()
                    a = (row.get("Artist Name(s)") or row.get("Artist Name") or row.get("Artist") or row.get("artist") or "").strip()
                    dur_ms = row.get("Duration (ms)") or row.get("Track Duration (ms)") or 0
                    try:
                        dur_s = float(dur_ms) / 1000.0 if float(dur_ms) > 1000 else float(dur_ms)
                    except Exception:
                        dur_s = 0.0
                    if t:
                        parsed_items.append((t, a, dur_s, ""))
            else:
                for ln in lines:
                    if ln.startswith("#EXTINF:"):
                        part = ln.split(",", 1)[1].strip() if "," in ln else ""
                        if part:
                            if " - " in part:
                                a, t = part.split(" - ", 1)
                                parsed_items.append((t.strip(), a.strip(), 0.0, ""))
                            else:
                                parsed_items.append((part, "", 0.0, ""))
                    elif ln.startswith("#"):
                        continue
                    elif ln.startswith("http://") or ln.startswith("https://"):
                        parsed_items.append((ln, "Online", 0.0, ln))
                    else:
                        if " - " in ln:
                            a, t = ln.split(" - ", 1)
                            parsed_items.append((t.strip(), a.strip(), 0.0, ""))
                        else:
                            parsed_items.append((ln, "", 0.0, ""))
            for t_title, t_artist, t_dur, direct in parsed_items[:MAX_IMPORT]:
                tr = _make_lazy_track(
                    t_title,
                    t_artist,
                    "Lista / Plik",
                    duration=t_dur,
                    direct_url=direct if direct.startswith("http") else "",
                    cover_needs_resolve=True,
                )
                _register_track(tr)
                imported_tracks.append(tr)
        else:
            raise ValueError("Wklej link do playlisty lub listę utworów.")

        if not imported_tracks:
            raise ValueError("Nie znaleziono żadnych utworów do zaimportowania.")

        final_name = pl_name or f"Import z {source_labels.get(src, 'Online')}"
        with self.lock:
            self.rescan()
            pl = {
                "id": uuid.uuid4().hex[:12],
                "name": final_name[:80],
                "description": f"Zaimportowano z {source_labels.get(src, 'Online')} ({len(imported_tracks)} utw.)",
                "accent": source_accents.get(src, source_accents["file"]),
                "trackIds": list(dict.fromkeys(t["id"] for t in imported_tracks)),
                "createdAt": int(time.time()),
            }
            self.playlists.append(pl)
            imp_hist = self.listening_stats.setdefault("importHistory", [])
            imp_hist.insert(0, {
                "source": src,
                "sourceLabel": source_labels.get(src, "Online"),
                "name": pl["name"],
                "playlistId": pl["id"],
                "count": len(pl["trackIds"]),
                "ts": int(time.time()),
            })
            self.listening_stats["importHistory"] = imp_hist[:12]
            self.save()
        self.prefetch_track_covers(imported_tracks, limit=16)
        with self.lock:
            return {
                "playlist": pl,
                "playlists": list(self.playlists),
                "tracks": list(self.tracks),
                "importedCount": len(pl["trackIds"]),
                "sourceLabel": source_labels.get(src, "Online"),
                "listeningStats": self.listening_stats,
                "note": import_note,
            }

    def get_library(self) -> dict:
        with self.lock:
            return {
                "user": self.get_public_user(),
                "hasLegacyData": self.has_legacy_data(),
                "appVersion": APP_VERSION,
                "tracks": self.tracks,
                "folders": self.folders,
                "playlists": self.playlists,
                "favorites": self.favorites,
                "recentIds": list(self.recent_ids),
                "playCounts": dict(self.play_counts),
                "listeningStats": self.listening_stats,
                "settings": self.settings,
            }

    def pick_folder(self) -> str | None:
        selected = None
        if self.window is not None:
            try:
                import webview
                result = self.window.create_file_dialog(webview.FOLDER_DIALOG)
                if result and len(result) > 0:
                    selected = str(result[0])
            except Exception:
                selected = None
        if not selected:
            try:
                import tkinter as tk
                from tkinter import filedialog
                root = tk.Tk()
                root.withdraw()
                root.attributes("-topmost", True)
                selected = filedialog.askdirectory(title="Vyra — Wybierz folder z muzyką")
                root.destroy()
            except Exception:
                selected = None

        if selected:
            norm = str(Path(selected).resolve())
            with self.lock:
                if norm not in self.folders:
                    self.folders.append(norm)
                    self.save()
                    self.rescan()
            return norm
        return None


def make_handler(state: VyraState, ui_dir: Path):
    class VyraHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format, *args):
            pass

        def _send_json(self, data: dict, status: int = 200):
            body = json.dumps(data, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _read_json(self) -> dict:
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length <= 0:
                return {}
            raw = self.rfile.read(length)
            try:
                return json.loads(raw.decode("utf-8"))
            except Exception:
                return {}

        def do_HEAD(self):
            parsed = urllib.parse.urlparse(self.path)
            path = urllib.parse.unquote(parsed.path)
            if path.startswith("/api/stream/"):
                self.send_response(200)
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Type", "audio/webm")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                return
            self.send_response(200)
            self.end_headers()

        def do_GET(self):
            parsed = urllib.parse.urlparse(self.path)
            path = urllib.parse.unquote(parsed.path)

            if path == "/api/library":
                self._send_json(state.get_library())
                return

            if path == "/api/auth/me":
                self._send_json({"user": state.get_public_user(), "hasLegacyData": state.has_legacy_data()})
                return

            if path == "/api/health":
                self._send_json({"ok": True, "tracks": len(state.tracks)})
                return

            if path == "/api/social":
                self._send_json(state.get_social_payload())
                return

            if path.startswith("/api/social/profile/"):
                uname = path[len("/api/social/profile/"):].strip("/")
                prof = state.get_public_profile_by_username(uname)
                if not prof:
                    self._send_json({"error": "Nie znaleziono profilu."}, status=404)
                else:
                    self._send_json({"profile": prof})
                return

            if path == "/api/backup/export":
                with state.lock:
                    snap = {
                        "vyraBackupVersion": 1,
                        "exportedAt": int(time.time()),
                        "playlists": state.playlists,
                        "favorites": state.favorites,
                        "friends": state.friends,
                        "settings": state.settings,
                        "listening_stats": state.listening_stats,
                    }
                self._send_json(snap)
                return

            if path == "/api/storage":
                self._send_json(state.get_storage_stats())
                return

            if path == "/api/popular":
                self._send_json(state.get_popular_tracks())
                return

            if path == "/api/artist":
                qs = urllib.parse.parse_qs(parsed.query)
                name = (qs.get("name") or [""])[0]
                self._send_json(state.get_artist_tracks(name))
                return

            if path.startswith("/api/cover-colors/"):
                track_id = path[len("/api/cover-colors/"):].strip("/")
                track = state.get_track(track_id)
                if not track:
                    self._send_json({"colors": None})
                    return
                colors = state.get_cover_colors(track)
                self._send_json({"colors": colors})
                return

            if path == "/api/online/search":
                qs = urllib.parse.parse_qs(parsed.query)
                q = (qs.get("q") or [""])[0]
                try:
                    tracks = state.search_online(q)
                    self._send_json({"tracks": tracks})
                except Exception as exc:
                    self._send_json({"tracks": [], "error": str(exc)}, status=500)
                return

            if path.startswith("/api/lyrics/"):
                track_id = path[len("/api/lyrics/"):].strip("/")
                qs = urllib.parse.parse_qs(parsed.query)
                force_refresh = (qs.get("refresh") or [""])[0] == "1"
                track = state.get_track(track_id)
                if not track:
                    self._send_json({"synced": [], "plain": "", "source": ""})
                    return
                with state.lock:
                    cached = None if force_refresh else state.lyrics_cache.get(track_id)
                if cached is None:
                    cached = fetch_lyrics_for_track(track)
                    with state.lock:
                        state.lyrics_cache[track_id] = cached
                self._send_json(cached)
                return

            if path.startswith("/api/stream/"):
                track_id = path[len("/api/stream/"):].strip("/")
                qs = urllib.parse.parse_qs(parsed.query)
                fallback_url = (qs.get("url") or [""])[0]
                track = state.get_track(track_id)
                if not track:
                    if fallback_url.startswith("http://") or fallback_url.startswith("https://"):
                        self._proxy_online_stream(fallback_url)
                        return
                    self.send_error(404, "Track not found")
                    return
                if track.get("isOnline"):
                    self._proxy_online_stream(track.get("url") or track.get("path"))
                    return
                fp = Path(track["path"])
                if not fp.exists():
                    self.send_error(404, "File missing")
                    return
                self._stream_file(fp)
                return

            if path.startswith("/api/cover/"):
                track_id = path[len("/api/cover/"):].strip("/")
                track = state.get_track(track_id)
                if not track:
                    self.send_error(404, "Not found")
                    return
                if track.get("isOnline"):
                    img_url = state.resolve_track_cover(track)
                    if img_url:
                        self._proxy_image(img_url)
                        return
                    self.send_error(404, "No cover")
                    return
                data, mime = extract_cover_bytes(Path(track["path"]))
                if not data:
                    self.send_error(404, "No cover")
                    return
                self.send_response(200)
                self.send_header("Content-Type", mime)
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "public, max-age=86400")
                self.end_headers()
                self.wfile.write(data)
                return

            # Serve static UI files
            rel = "index.html" if path in ("/", "") else path.lstrip("/")
            if rel.startswith("assets/"):
                target = (state.base_dir / rel).resolve()
                allowed_root = state.base_dir.resolve()
            else:
                target = (ui_dir / rel).resolve()
                allowed_root = ui_dir.resolve()

            if not str(target).startswith(str(allowed_root)) or not target.is_file():
                self.send_error(404, "Not found")
                return

            data = target.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", guess_mime(target))
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(data)

        def _proxy_online_stream(self, page_url: str):
            import urllib.request
            import urllib.error
            for attempt in range(2):
                try:
                    stream_url, mime, ydl_headers = state.resolve_online_stream(page_url, force_refresh=(attempt > 0))
                    req_headers = {"User-Agent": "Mozilla/5.0"}
                    req_headers.update(ydl_headers)
                    req_headers["Accept-Encoding"] = "identity"
                    range_header = self.headers.get("Range")
                    if range_header:
                        req_headers["Range"] = range_header
                    req = urllib.request.Request(stream_url, headers=req_headers)
                    with urllib.request.urlopen(req, timeout=25, context=get_ssl_context()) as resp:
                        status = getattr(resp, "status", 200)
                        self.send_response(status)
                        self.send_header("Content-Type", resp.headers.get("Content-Type") or mime)
                        cl = resp.headers.get("Content-Length")
                        if cl:
                            self.send_header("Content-Length", cl)
                        else:
                            self.close_connection = True
                            self.send_header("Connection", "close")
                        if resp.headers.get("Content-Range"):
                            self.send_header("Content-Range", resp.headers.get("Content-Range"))
                        self.send_header("Accept-Ranges", "bytes")
                        self.send_header("Access-Control-Allow-Origin", "*")
                        self.end_headers()
                        while True:
                            chunk = resp.read(131072)
                            if not chunk:
                                break
                            self.wfile.write(chunk)
                    return
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                    return
                except urllib.error.HTTPError as exc:
                    if attempt == 0 and exc.code in (403, 404, 410, 429):
                        with state.lock:
                            state.stream_cache.pop(page_url, None)
                        continue
                    try:
                        self.send_error(502, f"Stream HTTP {exc.code}")
                    except Exception:
                        pass
                    return
                except Exception as exc:
                    if attempt == 0:
                        with state.lock:
                            state.stream_cache.pop(page_url, None)
                        continue
                    try:
                        self.send_error(502, f"Stream error: {exc}")
                    except Exception:
                        pass
                    return

        def _proxy_image(self, img_url: str):
            import urllib.request
            try:
                req = urllib.request.Request(img_url, headers={"User-Agent": "Mozilla/5.0"})
                with urllib.request.urlopen(req, timeout=10, context=get_ssl_context()) as resp:
                    data = resp.read()
                    self.send_response(200)
                    self.send_header("Content-Type", resp.headers.get("Content-Type") or "image/jpeg")
                    self.send_header("Content-Length", str(len(data)))
                    self.send_header("Cache-Control", "public, max-age=86400")
                    self.end_headers()
                    self.wfile.write(data)
            except Exception:
                self.send_error(404, "Cover unavailable")

        def _stream_file(self, fp: Path):
            file_size = fp.stat().st_size
            mime = guess_mime(fp)
            range_header = self.headers.get("Range")

            start = 0
            end = file_size - 1
            status = 200

            if range_header:
                m = re.match(r"bytes=(\d*)-(\d*)", range_header.strip())
                if m:
                    if m.group(1):
                        start = int(m.group(1))
                    if m.group(2):
                        end = min(int(m.group(2)), file_size - 1)
                    if start >= file_size:
                        self.send_response(416)
                        self.send_header("Content-Range", f"bytes */{file_size}")
                        self.send_header("Content-Length", "0")
                        self.end_headers()
                        return
                    status = 206

            length = end - start + 1
            self.send_response(status)
            self.send_header("Content-Type", mime)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(length))
            self.send_header("Access-Control-Allow-Origin", "*")
            if status == 206:
                self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
            self.end_headers()

            try:
                with fp.open("rb") as f:
                    f.seek(start)
                    remaining = length
                    while remaining > 0:
                        chunk = f.read(min(65536, remaining))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        remaining -= len(chunk)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass

        def do_POST(self):
            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path
            body = self._read_json()

            if path == "/api/online/prefetch":
                state.prefetch_online_streams(body.get("trackIds", []))
                self._send_json({"ok": True})
                return

            if path == "/api/auth/register":
                try:
                    res = state.register_account(
                        body.get("displayName", ""),
                        body.get("username", ""),
                        body.get("email", ""),
                        body.get("password", ""),
                        import_legacy=bool(body.get("importLegacy", True)),
                    )
                    self._send_json(res)
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, status=400)
                return

            if path == "/api/auth/login":
                try:
                    res = state.login_account(body.get("identifier", ""), body.get("password", ""))
                    self._send_json(res)
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, status=400)
                return

            if path == "/api/social/friends/add":
                try:
                    fr = state.add_friend(body.get("query", ""))
                    self._send_json({"friend": fr, "social": state.get_social_payload()})
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, status=400)
                return

            if path == "/api/social/friends/remove":
                state.remove_friend(body.get("username", ""))
                self._send_json({"social": state.get_social_payload()})
                return

            if path == "/api/social/now-playing":
                state.update_now_playing(body)
                self._send_json({"ok": True})
                return

            if path == "/api/backup/import":
                try:
                    if not isinstance(body, dict) or "vyraBackupVersion" not in body:
                        raise ValueError("To nie jest poprawny plik kopii zapasowej Vyra.")
                    with state.lock:
                        if isinstance(body.get("playlists"), list):
                            state.playlists = body["playlists"]
                        if isinstance(body.get("favorites"), list):
                            state.favorites = body["favorites"]
                        if isinstance(body.get("friends"), list):
                            state.friends = body["friends"]
                        if isinstance(body.get("settings"), dict):
                            merged = dict(DEFAULT_SETTINGS)
                            merged.update(state.settings)
                            merged.update(body["settings"])
                            state.settings = merged
                        state.save()
                    self._send_json({"ok": True, "library": state.get_library()})
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, status=400)
                return

            if path == "/api/auth/google":
                try:
                    res = state.login_google(
                        body.get("email", ""),
                        body.get("displayName", ""),
                        body.get("avatar", ""),
                        import_legacy=bool(body.get("importLegacy", True)),
                    )
                    self._send_json(res)
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, status=400)
                return

            if path == "/api/auth/logout":
                self._send_json(state.logout_account())
                return

            if path == "/api/auth/profile":
                try:
                    res = state.update_profile(body)
                    self._send_json(res)
                except ValueError as exc:
                    self._send_json({"error": str(exc)}, status=400)
                return

            if path == "/api/auth/delete":
                self._send_json(state.delete_account())
                return

            if path == "/api/playlists/import":
                try:
                    res = state.import_playlist(
                        body.get("source", "auto"),
                        body.get("url", ""),
                        body.get("text", ""),
                        body.get("name", ""),
                    )
                    self._send_json(res)
                except Exception as exc:
                    self._send_json({"error": str(exc)}, status=400)
                return

            if path == "/api/online/save":
                track = body.get("track")
                if isinstance(track, dict):
                    self._send_json(state.save_online_track(track))
                else:
                    self._send_json(state.get_library())
                return

            if path == "/api/folders/pick":
                added = state.pick_folder()
                lib = state.get_library()
                lib["addedFolder"] = added
                self._send_json(lib)
                return

            if path == "/api/folders/remove":
                folder = body.get("folder")
                with state.lock:
                    if folder in state.folders:
                        state.folders.remove(folder)
                        state.save()
                        state.rescan()
                self._send_json(state.get_library())
                return

            if path == "/api/history/record":
                track = body.get("track")
                self._send_json(state.record_play(track))
                return

            if path == "/api/stats/tick":
                self._send_json(state.record_listening_tick(
                    body.get("trackId", ""),
                    body.get("artist", ""),
                    body.get("seconds", 10),
                ))
                return

            if path == "/api/cache/clear":
                with state.lock:
                    state.lyrics_cache.clear()
                    state.stream_cache.clear()
                    state.cover_color_cache.clear()
                    state.artist_cache.clear()
                    state.popular_cache = ([], "", 0.0)
                self._send_json(state.get_storage_stats())
                return

            if path == "/api/rescan":
                state.rescan()
                self._send_json(state.get_library())
                return

            if path == "/api/favorites/toggle":
                track_id = body.get("trackId")
                track_obj = body.get("track")
                with state.lock:
                    if track_id:
                        if track_id in state.favorites:
                            state.favorites.remove(track_id)
                        else:
                            state.favorites.append(track_id)
                            # Ensure online tracks are persisted in library so Ulubione always shows them
                            candidate = track_obj if isinstance(track_obj, dict) else state.online_search_map.get(track_id)
                            if candidate and candidate.get("isOnline") and not any(t.get("id") == track_id for t in state.online_tracks):
                                state.online_tracks.append(candidate)
                                state.rescan()
                        state.save()
                    self._send_json({"favorites": list(state.favorites), "tracks": list(state.tracks)})
                return

            if path == "/api/favorites/reorder":
                track_ids = body.get("trackIds")
                with state.lock:
                    if isinstance(track_ids, list):
                        existing = set(state.favorites)
                        reordered = [tid for tid in track_ids if tid in existing]
                        for tid in state.favorites:
                            if tid not in reordered:
                                reordered.append(tid)
                        state.favorites = reordered
                        state.save()
                    self._send_json({"favorites": list(state.favorites)})
                return

            if path == "/api/playlists/create":
                name = str(body.get("name", "")).strip() or "Nowa playlista"
                desc = str(body.get("description", "")).strip()[:200]
                accent = str(body.get("accent", "")).strip()[:32]
                raw_ids = body.get("trackIds")
                initial_ids = [str(x) for x in raw_ids if x] if isinstance(raw_ids, list) else []
                with state.lock:
                    pl = {
                        "id": uuid.uuid4().hex[:12],
                        "name": name,
                        "description": desc,
                        "accent": accent,
                        "trackIds": list(dict.fromkeys(initial_ids)),
                        "createdAt": int(time.time()),
                    }
                    state.playlists.append(pl)
                    state.save()
                    self._send_json({"playlists": list(state.playlists), "playlist": pl})
                return

            if path == "/api/playlists/reorder":
                pid = body.get("playlistId")
                track_ids = body.get("trackIds")
                with state.lock:
                    if pid and isinstance(track_ids, list):
                        for p in state.playlists:
                            if p.get("id") == pid:
                                existing = set(p.get("trackIds", []))
                                reordered = [tid for tid in track_ids if tid in existing]
                                for tid in p.get("trackIds", []):
                                    if tid not in reordered:
                                        reordered.append(tid)
                                p["trackIds"] = reordered
                                break
                        state.save()
                    self._send_json({"playlists": list(state.playlists)})
                return

            if path == "/api/playlists/delete":
                pid = body.get("playlistId")
                with state.lock:
                    state.playlists = [p for p in state.playlists if p.get("id") != pid]
                    state.save()
                    self._send_json({"playlists": list(state.playlists)})
                return

            if path == "/api/playlists/rename":
                pid = body.get("playlistId")
                name = str(body.get("name", "")).strip()
                with state.lock:
                    if name:
                        for p in state.playlists:
                            if p.get("id") == pid:
                                p["name"] = name
                                break
                        state.save()
                    self._send_json({"playlists": list(state.playlists)})
                return

            if path == "/api/playlists/add-track":
                pid = body.get("playlistId")
                tid = body.get("trackId")
                with state.lock:
                    for p in state.playlists:
                        if p.get("id") == pid and tid and tid not in p["trackIds"]:
                            p["trackIds"].append(tid)
                            break
                    state.save()
                    self._send_json({"playlists": list(state.playlists)})
                return

            if path == "/api/playlists/remove-track":
                pid = body.get("playlistId")
                tid = body.get("trackId")
                with state.lock:
                    for p in state.playlists:
                        if p.get("id") == pid and tid in p["trackIds"]:
                            p["trackIds"].remove(tid)
                            break
                    state.save()
                    self._send_json({"playlists": list(state.playlists)})
                return

            if path == "/api/settings":
                new_settings = body.get("settings")
                with state.lock:
                    if isinstance(new_settings, dict):
                        state.settings.update(new_settings)
                        state.save()
                    self._send_json({"settings": dict(state.settings)})
                return

            self.send_error(404, "Unknown API endpoint")

    return VyraHandler


def start_server(state: VyraState, ui_dir: Path):
    server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(state, ui_dir))
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def run_smoke_test():
    import urllib.request
    base_dir = get_base_dir()
    ui_dir = base_dir / "ui"
    state = VyraState(base_dir)
    server, port = start_server(state, ui_dir)
    try:
        base_url = f"http://127.0.0.1:{port}"
        with urllib.request.urlopen(f"{base_url}/api/health", timeout=5) as r:
            health = json.loads(r.read().decode("utf-8"))
        with urllib.request.urlopen(f"{base_url}/api/library", timeout=5) as r:
            lib = json.loads(r.read().decode("utf-8"))
        with urllib.request.urlopen(f"{base_url}/", timeout=5) as r:
            html = r.read().decode("utf-8")
        print(json.dumps({
            "ok": health.get("ok"),
            "tracks": len(lib.get("tracks", [])),
            "htmlBytes": len(html),
            "port": port,
        }))
    finally:
        server.shutdown()


def main():
    if "--smoke-test" in sys.argv:
        run_smoke_test()
        return

    import webview

    base_dir = get_base_dir()
    ui_dir = base_dir / "ui"
    state = VyraState(base_dir)
    server, port = start_server(state, ui_dir)
    url = f"http://127.0.0.1:{port}/"

    window = webview.create_window(
        title="Vyra",
        url=url,
        width=1280,
        height=820,
        min_size=(960, 640),
        background_color="#0b0c0e",
        text_select=False,
    )
    state.window = window

    try:
        webview.start(debug=False)
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()
