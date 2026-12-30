package com.vyra.music

import android.content.ContentUris
import android.content.Context
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Environment
import android.os.StatFs
import android.provider.MediaStore
import com.google.gson.Gson
import com.google.gson.GsonBuilder
import com.google.gson.reflect.TypeToken
import fi.iki.elonen.NanoHTTPD
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.schabi.newpipe.extractor.NewPipe
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.localization.Localization
import org.schabi.newpipe.extractor.playlist.PlaylistInfo
import org.schabi.newpipe.extractor.stream.StreamInfo
import org.schabi.newpipe.extractor.stream.StreamInfoItem
import java.io.ByteArrayInputStream
import java.io.File
import java.io.InputStream
import java.io.RandomAccessFile
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

class VyraServer(
    private val context: Context,
    port: Int = 0
) : NanoHTTPD("127.0.0.1", port) {

    companion object {
        private val OWNER_EMAILS = setOf("robbosr716@gmail.com")
        private const val APP_VERSION = "2.8"
        private const val YT_IOS_UA =
            "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)"
        private const val YT_VR_UA =
            "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip"
    }

    private data class CachedStream(
        val url: String,
        val mime: String,
        val userAgent: String,
        val contentLength: Long,
        val expiresAt: Long
    )

    private val gson: Gson = GsonBuilder().setPrettyPrinting().create()
    private val httpClient = OkHttpClient.Builder()
        .dispatcher(okhttp3.Dispatcher().apply {
            maxRequests = 64
            maxRequestsPerHost = 16
        })
        .connectionPool(okhttp3.ConnectionPool(16, 5, TimeUnit.MINUTES))
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    private val legacyDataFile = File(context.filesDir, "library.json")
    private val accountsFile = File(context.filesDir, "accounts.json")
    private val usersDir = File(context.filesDir, "users").apply { mkdirs() }
    private val audioCacheDir = File(context.cacheDir, "vyra_audio_cache").apply { mkdirs() }
    private var dataFile: File = legacyDataFile
    private val lock = Any()

    private val accounts = mutableListOf<MutableMap<String, Any?>>()
    private var currentUserId: String? = null

    private val folders = mutableListOf<String>()
    private val playlists = mutableListOf<MutableMap<String, Any?>>()
    private val favorites = mutableListOf<String>()
    private val onlineTracks = mutableListOf<MutableMap<String, Any?>>()
    private val recentIds = mutableListOf<String>()
    private val playCounts = mutableMapOf<String, Int>()
    private var listeningTotalSeconds: Double = 0.0
    private val listeningDaily = mutableMapOf<String, Double>()
    private val listeningArtists = mutableMapOf<String, Double>()
    private val listeningHours = mutableMapOf<String, Double>()
    private val settings = defaultSettings()

    private var tracks: List<Map<String, Any?>> = emptyList()
    private val trackMap = ConcurrentHashMap<String, Map<String, Any?>>()
    private val onlineSearchMap = ConcurrentHashMap<String, Map<String, Any?>>()
    private val streamCache = ConcurrentHashMap<String, CachedStream>()
    private val audioDownloads = ConcurrentHashMap<String, AudioDownloadTask>()
    private val lyricsCache = ConcurrentHashMap<String, Map<String, Any?>>()
    private val coverColorCache = ConcurrentHashMap<String, Map<String, String>>()
    private val artistCache = ConcurrentHashMap<String, Pair<List<Map<String, Any?>>, Long>>()
    @Volatile private var popularCache: Triple<List<Map<String, Any?>>, String, Long> = Triple(emptyList(), "", 0L)

    init {
        try {
            NewPipe.init(NewPipeDownloader(httpClient), Localization("pl", "PL"))
        } catch (_: Throwable) {
        }
        try {
            audioCacheDir.listFiles()?.forEach { it.delete() }
        } catch (_: Throwable) {
        }
        loadAccounts()
        loadActiveUserState()
    }

    private fun defaultSettings(): MutableMap<String, Any?> = mutableMapOf(
        "theme" to "vyra",
        "accentColor" to "#d4f3c8",
        "ambientBackdrop" to true,
        "volume" to 0.85,
        "eqEnabled" to true,
        "eqPreset" to "Flat",
        "eqBands" to listOf(0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
        "customEqPresets" to mutableMapOf<String, Any?>(),
        "shuffle" to false,
        "repeat" to "off",
        "streamQuality" to "high",
        "normalizeAudio" to true,
        "seekStep" to 10,
        "autoLyrics" to false,
        "glassIntensity" to "medium",
        "compactMode" to false,
        "reduceMotion" to false
    )

    private fun sha1Short(input: String, len: Int = 16): String {
        val digest = MessageDigest.getInstance("SHA-1").digest(input.lowercase().toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }.take(len)
    }

    private fun hashPassword(password: String, saltHex: String? = null): Pair<String, String> {
        val salt = saltHex ?: ByteArray(16).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
        val md = MessageDigest.getInstance("SHA-256")
        var bytes = "$salt:$password".toByteArray(Charsets.UTF_8)
        repeat(1000) { bytes = md.digest(bytes) }
        return bytes.joinToString("") { "%02x".format(it) } to salt
    }

    private fun verifyPassword(password: String, storedHash: String, salt: String): Boolean {
        if (storedHash.isBlank() || salt.isBlank()) return false
        val (calc, _) = hashPassword(password, salt)
        return calc == storedHash
    }

    private fun publicAccountDict(acc: Map<String, Any?>?): Map<String, Any?>? {
        if (acc == null) return null
        val email = (acc["email"] as? String)?.trim() ?: ""
        val isOwner = email.lowercase() in OWNER_EMAILS
        return mapOf(
            "id" to (acc["id"] as? String ?: ""),
            "username" to (acc["username"] as? String ?: ""),
            "email" to email,
            "displayName" to (acc["displayName"] as? String ?: ""),
            "bio" to (acc["bio"] as? String ?: ""),
            "status" to (acc["status"] as? String ?: ""),
            "favoriteGenre" to (acc["favoriteGenre"] as? String ?: ""),
            "avatar" to (acc["avatar"] as? String ?: ""),
            "avatarColor" to (acc["avatarColor"] as? String ?: "linear-gradient(135deg,#2a5e47,#d4f3c8)"),
            "bannerColor" to (acc["bannerColor"] as? String ?: "linear-gradient(135deg,#182c25,#2d4f42,#161b26)"),
            "provider" to (acc["provider"] as? String ?: "vyra"),
            "createdAt" to ((acc["createdAt"] as? Number)?.toLong() ?: 0L),
            "isOwner" to isOwner,
            "role" to if (isOwner) "OWNER" else "USER"
        )
    }

    private fun getCurrentAccount(): MutableMap<String, Any?>? {
        val uid = currentUserId ?: return null
        return accounts.firstOrNull { it["id"] == uid }
    }

    private fun hasLegacyData(): Boolean = legacyDataFile.exists() && legacyDataFile.length() > 20L

    @Suppress("UNCHECKED_CAST")
    private fun loadAccounts() {
        if (!accountsFile.exists()) return
        try {
            val type = object : TypeToken<Map<String, Any?>>() {}.type
            val data: Map<String, Any?> = gson.fromJson(accountsFile.readText(Charsets.UTF_8), type) ?: return
            synchronized(lock) {
                (data["accounts"] as? List<*>)?.mapNotNull { it as? Map<String, Any?> }?.let { list ->
                    accounts.clear()
                    accounts.addAll(list.map { it.toMutableMap() })
                }
                currentUserId = data["currentUserId"] as? String
                if (currentUserId != null && accounts.none { it["id"] == currentUserId }) {
                    currentUserId = null
                }
            }
        } catch (_: Throwable) {
        }
    }

    private fun saveAccounts() {
        synchronized(lock) {
            try {
                val payload = mapOf(
                    "accounts" to accounts,
                    "currentUserId" to currentUserId
                )
                accountsFile.writeText(gson.toJson(payload), Charsets.UTF_8)
            } catch (_: Throwable) {
            }
        }
    }

    private fun resetInMemoryState() {
        folders.clear()
        playlists.clear()
        favorites.clear()
        onlineTracks.clear()
        recentIds.clear()
        playCounts.clear()
        listeningTotalSeconds = 0.0
        listeningDaily.clear()
        listeningArtists.clear()
        listeningHours.clear()
        settings.clear()
        settings.putAll(defaultSettings())
        tracks = emptyList()
        trackMap.clear()
    }

    private fun loadActiveUserState() {
        synchronized(lock) {
            resetInMemoryState()
            val uid = currentUserId
            if (uid != null) {
                dataFile = File(usersDir, "$uid.json")
                loadState()
                rescan()
            } else {
                dataFile = legacyDataFile
                // If user has created accounts before and logged out, keep guest state clean;
                // on brand-new install (no accounts yet), still scan phone's local music so playback works immediately!
                if (accounts.isEmpty()) {
                    loadState()
                    rescan()
                }
            }
        }
    }

    @Suppress("UNCHECKED_CAST")
    private fun loadState() {
        if (!dataFile.exists()) return
        try {
            val type = object : TypeToken<Map<String, Any?>>() {}.type
            val data: Map<String, Any?> = gson.fromJson(dataFile.readText(Charsets.UTF_8), type) ?: return
            synchronized(lock) {
                (data["folders"] as? List<*>)?.filterIsInstance<String>()?.let {
                    folders.clear(); folders.addAll(it)
                }
                (data["playlists"] as? List<*>)?.mapNotNull { it as? Map<String, Any?> }?.let { list ->
                    playlists.clear()
                    playlists.addAll(list.map { it.toMutableMap() })
                }
                (data["favorites"] as? List<*>)?.filterIsInstance<String>()?.let {
                    favorites.clear(); favorites.addAll(it)
                }
                (data["online_tracks"] as? List<*>)?.mapNotNull { it as? Map<String, Any?> }?.let { list ->
                    onlineTracks.clear()
                    onlineTracks.addAll(list.map { it.toMutableMap() })
                }
                (data["recent_ids"] as? List<*>)?.filterIsInstance<String>()?.let {
                    recentIds.clear(); recentIds.addAll(it)
                }
                (data["play_counts"] as? Map<*, *>)?.forEach { (k, v) ->
                    if (k is String && v is Number) playCounts[k] = v.toInt()
                }
                (data["listening_stats"] as? Map<*, *>)?.let { ls ->
                    listeningTotalSeconds = (ls["totalSeconds"] as? Number)?.toDouble() ?: 0.0
                    listeningDaily.clear()
                    (ls["daily"] as? Map<*, *>)?.forEach { (k, v) ->
                        if (k is String && v is Number) listeningDaily[k] = v.toDouble()
                    }
                    listeningArtists.clear()
                    (ls["artists"] as? Map<*, *>)?.forEach { (k, v) ->
                        if (k is String && v is Number) listeningArtists[k] = v.toDouble()
                    }
                    listeningHours.clear()
                    (ls["hours"] as? Map<*, *>)?.forEach { (k, v) ->
                        if (k is String && v is Number) listeningHours[k] = v.toDouble()
                    }
                }
                (data["settings"] as? Map<*, *>)?.forEach { (k, v) ->
                    if (k is String) settings[k] = v
                }
                if (settings["theme"] == "liner") settings["theme"] = "vyra"
            }
        } catch (_: Throwable) {
        }
    }

    private fun saveState() {
        synchronized(lock) {
            if (currentUserId == null && accounts.isNotEmpty()) return
            try {
                val payload = mapOf(
                    "folders" to folders,
                    "playlists" to playlists,
                    "favorites" to favorites,
                    "online_tracks" to onlineTracks,
                    "recent_ids" to recentIds.take(60),
                    "play_counts" to playCounts,
                    "listening_stats" to mapOf(
                        "totalSeconds" to listeningTotalSeconds,
                        "daily" to listeningDaily,
                        "artists" to listeningArtists,
                        "hours" to listeningHours
                    ),
                    "settings" to settings
                )
                dataFile.writeText(gson.toJson(payload), Charsets.UTF_8)
            } catch (_: Throwable) {
            }
        }
    }

    fun rescan() {
        if (currentUserId == null && accounts.isNotEmpty()) {
            synchronized(lock) {
                tracks = emptyList()
                trackMap.clear()
            }
            return
        }
        val found = mutableListOf<Map<String, Any?>>()
        val seen = HashSet<String>()

        // 1. Scan Android MediaStore audio files
        try {
            val uri = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
            val projection = arrayOf(
                MediaStore.Audio.Media._ID,
                MediaStore.Audio.Media.TITLE,
                MediaStore.Audio.Media.ARTIST,
                MediaStore.Audio.Media.ALBUM,
                MediaStore.Audio.Media.DURATION,
                MediaStore.Audio.Media.MIME_TYPE,
                MediaStore.Audio.Media.DATE_ADDED,
                MediaStore.Audio.Media.SIZE
            )
            val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0"
            context.contentResolver.query(uri, projection, selection, null, "${MediaStore.Audio.Media.TITLE} ASC")?.use { cursor ->
                val idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
                val titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
                val artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
                val albumCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
                val durCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
                val mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE)
                val addedCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_ADDED)
                val sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE)

                while (cursor.moveToNext()) {
                    val mediaId = cursor.getLong(idCol)
                    val contentUri = ContentUris.withAppendedId(uri, mediaId).toString()
                    val tid = "local_" + sha1Short(contentUri, 12)
                    if (seen.add(tid)) {
                        val rawArtist = cursor.getString(artistCol) ?: ""
                        val artist = if (rawArtist.isBlank() || rawArtist == "<unknown>") "Nieznany artysta" else rawArtist
                        val rawAlbum = cursor.getString(albumCol) ?: ""
                        val album = if (rawAlbum.isBlank() || rawAlbum == "<unknown>") "Bez albumu" else rawAlbum
                        val durSec = (cursor.getLong(durCol).coerceAtLeast(0L)) / 1000.0
                        val mime = cursor.getString(mimeCol) ?: "audio/mpeg"
                        val fmt = mime.substringAfter("/", "AUDIO").uppercase().replace("MPEG", "MP3").replace("MP4", "M4A")
                        found.add(
                            mapOf(
                                "id" to tid,
                                "title" to (cursor.getString(titleCol) ?: "Bez tytułu"),
                                "artist" to artist,
                                "album" to album,
                                "duration" to durSec,
                                "format" to fmt,
                                "path" to contentUri,
                                "size" to cursor.getLong(sizeCol),
                                "addedAt" to cursor.getLong(addedCol),
                                "hasCover" to true,
                                "isDemo" to false,
                                "isOnline" to false
                            )
                        )
                    }
                }
            }
        } catch (_: Throwable) {
        }

        // 2. Append saved online tracks
        synchronized(lock) {
            for (t in onlineTracks) {
                val tid = t["id"] as? String ?: continue
                if (seen.add(tid)) {
                    found.add(t)
                }
            }
            tracks = found
            trackMap.clear()
            for (t in found) {
                (t["id"] as? String)?.let { trackMap[it] = t }
            }
        }
    }

    private fun getTrack(trackId: String): Map<String, Any?>? {
        return trackMap[trackId] ?: onlineSearchMap[trackId]
    }

    private fun getLibraryPayload(): Map<String, Any?> {
        synchronized(lock) {
            val isLoggedOutWithAccounts = currentUserId == null && accounts.isNotEmpty()
            return mapOf(
                "user" to publicAccountDict(getCurrentAccount()),
                "hasLegacyData" to hasLegacyData(),
                "tracks" to tracks,
                "folders" to if (isLoggedOutWithAccounts) emptyList() else if (folders.isEmpty()) listOf("Pamięć telefonu (MediaStore)") else folders,
                "playlists" to playlists,
                "favorites" to favorites,
                "recentIds" to recentIds.toList(),
                "playCounts" to playCounts.toMap(),
                "listeningStats" to getListeningStatsPayload(),
                "appVersion" to APP_VERSION,
                "platform" to "android",
                "settings" to settings.toMap()
            )
        }
    }

    private fun getListeningStatsPayload(): Map<String, Any?> {
        val cal = java.util.Calendar.getInstance()
        val sdf = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US)
        val todayKey = sdf.format(cal.time)
        val todaySec = listeningDaily[todayKey] ?: 0.0
        var streak = 0
        val checkCal = java.util.Calendar.getInstance()
        for (i in 0 until 365) {
            val k = sdf.format(checkCal.time)
            if ((listeningDaily[k] ?: 0.0) > 10.0) {
                streak++
                checkCal.add(java.util.Calendar.DAY_OF_YEAR, -1)
            } else if (i == 0) {
                checkCal.add(java.util.Calendar.DAY_OF_YEAR, -1)
            } else {
                break
            }
        }
        val last7 = mutableListOf<Map<String, Any>>()
        for (i in 6 downTo 0) {
            val c = java.util.Calendar.getInstance()
            c.add(java.util.Calendar.DAY_OF_YEAR, -i)
            val k = sdf.format(c.time)
            last7.add(mapOf("date" to k, "seconds" to (listeningDaily[k] ?: 0.0)))
        }
        val topArtists = listeningArtists.entries
            .sortedByDescending { it.value }
            .take(6)
            .map { mapOf("artist" to it.key, "seconds" to it.value) }
        val peakHour = listeningHours.entries.maxByOrNull { it.value }?.key?.toIntOrNull() ?: -1
        return mapOf(
            "totalSeconds" to listeningTotalSeconds,
            "todaySeconds" to todaySec,
            "streakDays" to streak,
            "peakHour" to peakHour,
            "daily" to listeningDaily.toMap(),
            "last7" to last7,
            "topArtists" to topArtists
        )
    }

    private fun recordListeningTick(seconds: Double, trackId: String?) {
        val sec = seconds.coerceIn(1.0, 60.0)
        synchronized(lock) {
            val cal = java.util.Calendar.getInstance()
            val sdf = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US)
            val today = sdf.format(cal.time)
            val hour = cal.get(java.util.Calendar.HOUR_OF_DAY).toString()
            listeningTotalSeconds += sec
            listeningDaily[today] = (listeningDaily[today] ?: 0.0) + sec
            listeningHours[hour] = (listeningHours[hour] ?: 0.0) + sec
            if (!trackId.isNullOrBlank()) {
                val tr = getTrack(trackId)
                val artist = ((tr?.get("artist") as? String) ?: "").trim()
                if (artist.isNotEmpty() && !artist.equals("Nieznany artysta", true)) {
                    listeningArtists[artist] = (listeningArtists[artist] ?: 0.0) + sec
                }
            }
            saveState()
        }
    }

    private fun prefetchOnlineStreams(trackIds: List<String>) {
        val now = System.currentTimeMillis()
        for (tid in trackIds.take(3)) {
            val tr = getTrack(tid) ?: continue
            if (tr["isOnline"] != true) continue
            val u = (tr["url"] as? String) ?: (tr["path"] as? String) ?: continue
            val cached = streamCache[u]
            if (cached != null && cached.expiresAt > now) continue
            Thread {
                try { resolveOnlineStream(u) } catch (_: Throwable) {}
            }.apply { isDaemon = true }.start()
        }
    }

    private fun exportBackupBundle(): Map<String, Any?> {
        synchronized(lock) {
            return mapOf(
                "vyraBackup" to true,
                "version" to APP_VERSION,
                "exportedAt" to (System.currentTimeMillis() / 1000L),
                "user" to publicAccountDict(getCurrentAccount()),
                "playlists" to playlists,
                "favorites" to favorites,
                "online_tracks" to onlineTracks,
                "recent_ids" to recentIds,
                "play_counts" to playCounts,
                "listening_stats" to mapOf(
                    "totalSeconds" to listeningTotalSeconds,
                    "daily" to listeningDaily,
                    "artists" to listeningArtists,
                    "hours" to listeningHours
                ),
                "settings" to settings
            )
        }
    }

    @Suppress("UNCHECKED_CAST")
    private fun importBackupBundle(bundle: Map<String, Any?>, merge: Boolean = true): Map<String, Any?> {
        synchronized(lock) {
            // Also restore/link the PC account if present in the backup bundle
            val impUser = bundle["user"] as? Map<String, Any?>
            if (impUser != null) {
                val em = ((impUser["email"] as? String) ?: "").trim().lowercase()
                val un = ((impUser["username"] as? String) ?: "").trim().lowercase()
                if (em.isNotEmpty() || un.isNotEmpty()) {
                    var acc = accounts.firstOrNull {
                        (em.isNotEmpty() && ((it["email"] as? String)?.lowercase() == em)) ||
                        (un.isNotEmpty() && ((it["username"] as? String)?.lowercase() == un))
                    }
                    if (acc == null) {
                        val uid = (impUser["id"] as? String)?.takeIf { it.isNotBlank() }
                            ?: ("u_" + UUID.randomUUID().toString().replace("-", "").take(12))
                        acc = mutableMapOf(
                            "id" to uid,
                            "username" to un.ifEmpty { em.substringBefore("@").ifEmpty { "vyra_user" } },
                            "email" to em,
                            "displayName" to ((impUser["displayName"] as? String)?.takeIf { it.isNotBlank() } ?: un.ifEmpty { "Użytkownik Vyra" }),
                            "bio" to ((impUser["bio"] as? String) ?: ""),
                            "status" to ((impUser["status"] as? String) ?: "Słucham w Vyra Mobile"),
                            "favoriteGenre" to ((impUser["favoriteGenre"] as? String) ?: ""),
                            "avatar" to ((impUser["avatar"] as? String) ?: ""),
                            "avatarColor" to ((impUser["avatarColor"] as? String) ?: "linear-gradient(135deg,#24523d,#d4f3c8)"),
                            "bannerColor" to ((impUser["bannerColor"] as? String) ?: "linear-gradient(135deg,#182c25,#2e5446,#141822)"),
                            "provider" to ((impUser["provider"] as? String) ?: "vyra"),
                            "passwordHash" to "",
                            "passwordSalt" to "",
                            "createdAt" to ((impUser["createdAt"] as? Number)?.toLong() ?: (System.currentTimeMillis() / 1000L))
                        )
                        accounts.add(acc)
                    } else {
                        (impUser["displayName"] as? String)?.takeIf { it.isNotBlank() }?.let { acc["displayName"] = it }
                        (impUser["bio"] as? String)?.let { acc["bio"] = it }
                        (impUser["status"] as? String)?.let { acc["status"] = it }
                        (impUser["favoriteGenre"] as? String)?.let { acc["favoriteGenre"] = it }
                        (impUser["avatar"] as? String)?.takeIf { it.isNotBlank() }?.let { acc["avatar"] = it }
                    }
                    currentUserId = acc["id"] as? String
                    saveAccounts()
                    dataFile = File(usersDir, "${currentUserId}.json")
                }
            }
            val impOnline = (bundle["online_tracks"] as? List<*>)?.mapNotNull { it as? Map<String, Any?> } ?: emptyList()
            if (!merge) onlineTracks.clear()
            for (t in impOnline) {
                val tid = t["id"] as? String ?: continue
                if (onlineTracks.none { it["id"] == tid }) {
                    val m = t.toMutableMap()
                    onlineTracks.add(m)
                    onlineSearchMap[tid] = m
                }
            }
            val impFavs = (bundle["favorites"] as? List<*>)?.filterIsInstance<String>() ?: emptyList()
            if (!merge) favorites.clear()
            for (fid in impFavs) if (!favorites.contains(fid)) favorites.add(fid)

            val impPlaylists = (bundle["playlists"] as? List<*>)?.mapNotNull { it as? Map<String, Any?> } ?: emptyList()
            if (!merge) playlists.clear()
            for (pl in impPlaylists) {
                val pid = pl["id"] as? String ?: continue
                val existingIdx = playlists.indexOfFirst { it["id"] == pid }
                if (existingIdx >= 0) {
                    playlists[existingIdx] = pl.toMutableMap()
                } else {
                    playlists.add(pl.toMutableMap())
                }
            }
            val impRecent = (bundle["recent_ids"] as? List<*>)?.filterIsInstance<String>() ?: emptyList()
            if (!merge) recentIds.clear()
            for (rid in impRecent) if (!recentIds.contains(rid)) recentIds.add(rid)

            (bundle["play_counts"] as? Map<*, *>)?.forEach { (k, v) ->
                if (k is String && v is Number) {
                    playCounts[k] = max(playCounts[k] ?: 0, v.toInt())
                }
            }
            (bundle["listening_stats"] as? Map<*, *>)?.let { ls ->
                val impTotal = (ls["totalSeconds"] as? Number)?.toDouble() ?: 0.0
                listeningTotalSeconds = if (merge) max(listeningTotalSeconds, impTotal) else impTotal
                (ls["daily"] as? Map<*, *>)?.forEach { (k, v) ->
                    if (k is String && v is Number) {
                        listeningDaily[k] = if (merge) max(listeningDaily[k] ?: 0.0, v.toDouble()) else v.toDouble()
                    }
                }
                (ls["artists"] as? Map<*, *>)?.forEach { (k, v) ->
                    if (k is String && v is Number) {
                        listeningArtists[k] = if (merge) max(listeningArtists[k] ?: 0.0, v.toDouble()) else v.toDouble()
                    }
                }
            }
            (bundle["settings"] as? Map<*, *>)?.forEach { (k, v) ->
                if (k is String && k != "volume") settings[k] = v
            }
            rescan()
            saveState()
            return getLibraryPayload()
        }
    }

    @Suppress("UNCHECKED_CAST")
    private fun syncFromPcUrl(pcUrl: String): Map<String, Any?> {
        val base = pcUrl.trim().trimEnd('/')
        if (!base.startsWith("http://") && !base.startsWith("https://")) {
            throw IllegalArgumentException("Podaj adres komputera z Vyra, np. http://192.168.1.15:8765")
        }
        val req = Request.Builder().url("$base/api/backup/export").header("User-Agent", "VyraMobile/$APP_VERSION").build()
        httpClient.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw IllegalStateException("Komputer odpowiedział błędem HTTP ${resp.code}")
            val raw = resp.body?.string() ?: throw IllegalStateException("Pusta odpowiedź z komputera")
            val type = object : TypeToken<Map<String, Any?>>() {}.type
            val bundle: Map<String, Any?> = gson.fromJson(raw, type) ?: throw IllegalStateException("Nieprawidłowe dane synchronizacji")
            return importBackupBundle(bundle, merge = true)
        }
    }

    // ---- Accounts API ----
    private fun registerAccount(displayName: String, username: String, email: String, password: String, importLegacy: Boolean): Map<String, Any?> {
        val dn = displayName.trim()
        var un = username.trim().removePrefix("@").replace(Regex("[^a-zA-Z0-9_.-]"), "").lowercase()
        val em = email.trim().lowercase()
        if (dn.isEmpty()) throw IllegalArgumentException("Podaj nazwę wyświetlaną.")
        if (un.isEmpty()) un = dn.lowercase().replace(Regex("[^a-z0-9_]"), "").ifEmpty { "vyra_${UUID.randomUUID().toString().take(6)}" }
        if (em.isEmpty() || !em.contains("@")) throw IllegalArgumentException("Podaj poprawny adres e-mail.")
        if (password.length < 4) throw IllegalArgumentException("Hasło musi mieć co najmniej 4 znaki.")
        synchronized(lock) {
            if (accounts.any { (it["email"] as? String)?.lowercase() == em }) {
                throw IllegalArgumentException("Konto z tym adresem e-mail już istnieje.")
            }
            if (accounts.any { (it["username"] as? String)?.lowercase() == un }) {
                throw IllegalArgumentException("Ta nazwa użytkownika jest już zajęta.")
            }
            val (pwHash, pwSalt) = hashPassword(password)
            val uid = "u_" + UUID.randomUUID().toString().replace("-", "").take(12)
            val acc = mutableMapOf<String, Any?>(
                "id" to uid,
                "username" to un,
                "email" to em,
                "displayName" to dn,
                "bio" to "",
                "status" to "Słucham w Vyra Mobile",
                "favoriteGenre" to "",
                "avatar" to "",
                "avatarColor" to "linear-gradient(135deg,#24523d,#d4f3c8)",
                "bannerColor" to "linear-gradient(135deg,#182c25,#2e5446,#141822)",
                "provider" to "vyra",
                "passwordHash" to pwHash,
                "passwordSalt" to pwSalt,
                "createdAt" to (System.currentTimeMillis() / 1000L)
            )
            accounts.add(acc)
            currentUserId = uid
            saveAccounts()
            val userFile = File(usersDir, "$uid.json")
            if (importLegacy && hasLegacyData() && !userFile.exists()) {
                try { legacyDataFile.copyTo(userFile, overwrite = false) } catch (_: Throwable) {}
            }
            loadActiveUserState()
            saveState()
            return mapOf("user" to publicAccountDict(acc), "library" to getLibraryPayload())
        }
    }

    private fun loginAccount(identifier: String, password: String): Map<String, Any?> {
        val ident = identifier.trim().lowercase().removePrefix("@")
        if (ident.isEmpty() || password.isEmpty()) throw IllegalArgumentException("Podaj e-mail/login oraz hasło.")
        synchronized(lock) {
            val acc = accounts.firstOrNull {
                (it["email"] as? String)?.lowercase() == ident || (it["username"] as? String)?.lowercase() == ident
            } ?: throw IllegalArgumentException("To konto nie jest jeszcze na tym telefonie. Przenieś je przyciskiem „Przenieś konto z komputera (.json)” poniżej albo zaloguj się przez Google / Utwórz konto tym samym mailem.")
            val hash = acc["passwordHash"] as? String ?: ""
            val salt = acc["passwordSalt"] as? String ?: ""
            if (acc["provider"] == "google" && hash.isEmpty()) {
                throw IllegalArgumentException("To konto korzysta z logowania przez Google.")
            }
            if (hash.isEmpty()) {
                val (newH, newS) = hashPassword(password)
                acc["passwordHash"] = newH
                acc["passwordSalt"] = newS
            } else if (!verifyPassword(password, hash, salt)) {
                throw IllegalArgumentException("Nieprawidłowe hasło.")
            }
            currentUserId = acc["id"] as String
            saveAccounts()
            loadActiveUserState()
            return mapOf("user" to publicAccountDict(acc), "library" to getLibraryPayload())
        }
    }

    private fun loginGoogle(email: String, displayName: String, avatar: String, importLegacy: Boolean): Map<String, Any?> {
        val em = email.trim().lowercase()
        if (em.isEmpty() || !em.contains("@")) throw IllegalArgumentException("Podaj poprawny adres e-mail Google.")
        val dn = displayName.trim().ifEmpty {
            em.substringBefore("@").replace(".", " ").split(" ").joinToString(" ") { w ->
                w.replaceFirstChar { it.uppercase() }
            }
        }
        synchronized(lock) {
            var acc = accounts.firstOrNull { (it["email"] as? String)?.lowercase() == em }
            if (acc == null) {
                val baseUn = em.substringBefore("@").lowercase().replace(Regex("[^a-z0-9_]"), "").ifEmpty { "google_user" }
                var un = baseUn
                var n = 1
                while (accounts.any { (it["username"] as? String)?.lowercase() == un }) {
                    n++; un = "$baseUn$n"
                }
                val uid = "u_" + UUID.randomUUID().toString().replace("-", "").take(12)
                acc = mutableMapOf(
                    "id" to uid,
                    "username" to un,
                    "email" to em,
                    "displayName" to dn,
                    "bio" to "",
                    "status" to "Połączono z Google",
                    "favoriteGenre" to "",
                    "avatar" to avatar,
                    "avatarColor" to "linear-gradient(135deg,#2563eb,#60a5fa)",
                    "bannerColor" to "linear-gradient(135deg,#172554,#1e3a8a,#111827)",
                    "provider" to "google",
                    "passwordHash" to "",
                    "passwordSalt" to "",
                    "createdAt" to (System.currentTimeMillis() / 1000L)
                )
                accounts.add(acc)
                val userFile = File(usersDir, "$uid.json")
                if (importLegacy && hasLegacyData() && !userFile.exists()) {
                    try { legacyDataFile.copyTo(userFile, overwrite = false) } catch (_: Throwable) {}
                }
            }
            currentUserId = acc["id"] as String
            saveAccounts()
            loadActiveUserState()
            saveState()
            return mapOf("user" to publicAccountDict(acc), "library" to getLibraryPayload())
        }
    }

    private fun logoutAccount(): Map<String, Any?> {
        synchronized(lock) {
            currentUserId = null
            saveAccounts()
            loadActiveUserState()
            return mapOf("user" to null, "library" to getLibraryPayload())
        }
    }

    private fun updateProfile(patch: Map<String, Any?>): Map<String, Any?> {
        synchronized(lock) {
            val acc = getCurrentAccount() ?: throw IllegalArgumentException("Musisz być zalogowany, aby edytować profil.")
            if (patch.containsKey("displayName")) {
                val dn = (patch["displayName"] as? String)?.trim() ?: ""
                if (dn.isEmpty()) throw IllegalArgumentException("Nazwa wyświetlana nie może być pusta.")
                acc["displayName"] = dn.take(60)
            }
            if (patch.containsKey("username")) {
                val un = (patch["username"] as? String)?.trim()?.removePrefix("@")?.replace(Regex("[^a-zA-Z0-9_.-]"), "")?.lowercase() ?: ""
                if (un.isEmpty()) throw IllegalArgumentException("Nazwa użytkownika nie może być pusta.")
                if (accounts.any { it["id"] != acc["id"] && (it["username"] as? String)?.lowercase() == un }) {
                    throw IllegalArgumentException("Ta nazwa użytkownika jest już zajęta.")
                }
                acc["username"] = un.take(32)
            }
            if (patch.containsKey("email")) {
                val em = (patch["email"] as? String)?.trim()?.lowercase() ?: ""
                if (em.isEmpty() || !em.contains("@")) throw IllegalArgumentException("Podaj poprawny adres e-mail.")
                if (accounts.any { it["id"] != acc["id"] && (it["email"] as? String)?.lowercase() == em }) {
                    throw IllegalArgumentException("Ten adres e-mail jest już używany.")
                }
                acc["email"] = em.take(120)
            }
            if (patch.containsKey("bio")) acc["bio"] = ((patch["bio"] as? String)?.trim() ?: "").take(280)
            if (patch.containsKey("status")) acc["status"] = ((patch["status"] as? String)?.trim() ?: "").take(80)
            if (patch.containsKey("favoriteGenre")) acc["favoriteGenre"] = ((patch["favoriteGenre"] as? String)?.trim() ?: "").take(60)
            if (patch.containsKey("avatar")) {
                val av = patch["avatar"] as? String ?: ""
                if (av.length <= 2_500_000) acc["avatar"] = av
            }
            if (patch.containsKey("avatarColor")) acc["avatarColor"] = ((patch["avatarColor"] as? String) ?: "").take(120)
            if (patch.containsKey("bannerColor")) acc["bannerColor"] = ((patch["bannerColor"] as? String) ?: "").take(160)
            val newPw = (patch["newPassword"] as? String) ?: ""
            if (newPw.isNotEmpty()) {
                if (newPw.length < 4) throw IllegalArgumentException("Nowe hasło musi mieć co najmniej 4 znaki.")
                val oldHash = acc["passwordHash"] as? String ?: ""
                val oldSalt = acc["passwordSalt"] as? String ?: ""
                if (oldHash.isNotEmpty() && !verifyPassword((patch["currentPassword"] as? String) ?: "", oldHash, oldSalt)) {
                    throw IllegalArgumentException("Obecne hasło jest nieprawidłowe.")
                }
                val (h, s) = hashPassword(newPw)
                acc["passwordHash"] = h
                acc["passwordSalt"] = s
            }
            saveAccounts()
            return mapOf("user" to publicAccountDict(acc))
        }
    }

    private fun deleteAccount(): Map<String, Any?> {
        synchronized(lock) {
            val uid = currentUserId ?: return mapOf("user" to null, "library" to getLibraryPayload())
            accounts.removeAll { it["id"] == uid }
            currentUserId = null
            saveAccounts()
            try { File(usersDir, "$uid.json").delete() } catch (_: Throwable) {}
            loadActiveUserState()
            return mapOf("user" to null, "library" to getLibraryPayload())
        }
    }

    // ---- Online Search (YouTube Innertube API primary + NewPipe fallback) ----
    private fun parseDurationText(raw: String): Double {
        val parts = raw.trim().split(":").mapNotNull { it.toLongOrNull() }
        return when (parts.size) {
            2 -> (parts[0] * 60L + parts[1]).toDouble()
            3 -> (parts[0] * 3600L + parts[1] * 60L + parts[2]).toDouble()
            else -> 0.0
        }
    }

    @Suppress("UNCHECKED_CAST")
    private fun searchYouTubeInnertube(query: String, limit: Int): List<Map<String, Any?>> {
        val out = mutableListOf<Map<String, Any?>>()
        try {
            val payload = mapOf(
                "context" to mapOf(
                    "client" to mapOf(
                        "clientName" to "WEB",
                        "clientVersion" to "2.20250101.00.00",
                        "hl" to "pl",
                        "gl" to "PL"
                    )
                ),
                "query" to query
            )
            val body = gson.toJson(payload).toRequestBody("application/json; charset=utf-8".toMediaType())
            val req = Request.Builder()
                .url("https://www.youtube.com/youtubei/v1/search?prettyPrint=false")
                .post(body)
                .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
                .header("Accept-Language", "pl-PL,pl;q=0.9,en;q=0.8")
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return emptyList()
                val raw = resp.body?.bytes()?.toString(Charsets.UTF_8) ?: return emptyList()
                val type = object : TypeToken<Map<String, Any?>>() {}.type
                val root: Map<String, Any?> = gson.fromJson(raw, type) ?: return emptyList()
                val sections = ((((root["contents"] as? Map<*, *>)
                    ?.get("twoColumnSearchResultsRenderer") as? Map<*, *>)
                    ?.get("primaryContents") as? Map<*, *>)
                    ?.get("sectionListRenderer") as? Map<*, *>)
                    ?.get("contents") as? List<*> ?: return emptyList()
                for (sec in sections) {
                    val items = ((sec as? Map<*, *>)?.get("itemSectionRenderer") as? Map<*, *>)
                        ?.get("contents") as? List<*> ?: continue
                    for (it in items) {
                        val v = (it as? Map<*, *>)?.get("videoRenderer") as? Map<*, *> ?: continue
                        val vid = v["videoId"] as? String ?: continue
                        val titleRuns = (v["title"] as? Map<*, *>)?.get("runs") as? List<*>
                        val title = titleRuns?.mapNotNull { (it as? Map<*, *>)?.get("text") as? String }?.joinToString("")?.trim()
                            ?: ((v["title"] as? Map<*, *>)?.get("simpleText") as? String)?.trim()
                            ?: continue
                        val ownerRuns = ((v["ownerText"] as? Map<*, *>)?.get("runs") as? List<*>)
                            ?: ((v["longBylineText"] as? Map<*, *>)?.get("runs") as? List<*>)
                        val artist = ownerRuns?.mapNotNull { (it as? Map<*, *>)?.get("text") as? String }?.joinToString("")?.trim()
                            ?.ifEmpty { "YouTube Music" } ?: "YouTube Music"
                        val durText = ((v["lengthText"] as? Map<*, *>)?.get("simpleText") as? String) ?: ""
                        val durSec = parseDurationText(durText)
                        if (durSec <= 0.0) continue
                        val thumbs = ((v["thumbnail"] as? Map<*, *>)?.get("thumbnails") as? List<*>)
                            ?.mapNotNull { it as? Map<*, *> }
                        val thumb = (thumbs?.lastOrNull()?.get("url") as? String)
                            ?: "https://i.ytimg.com/vi/$vid/hqdefault.jpg"
                        val url = "https://www.youtube.com/watch?v=$vid"
                        val tid = "online_" + sha1Short(url, 12)
                        val track = mapOf(
                            "id" to tid,
                            "title" to title,
                            "artist" to artist,
                            "album" to "YouTube Music",
                            "duration" to durSec,
                            "format" to "ONLINE",
                            "path" to url,
                            "url" to url,
                            "thumbnail" to thumb,
                            "addedAt" to (System.currentTimeMillis() / 1000L),
                            "hasCover" to true,
                            "isDemo" to false,
                            "isOnline" to true
                        )
                        onlineSearchMap[tid] = track
                        out.add(track)
                        if (out.size >= limit) return out
                    }
                }
            }
        } catch (_: Throwable) {
        }
        return out
    }

    private fun searchOnline(query: String, limit: Int = 12): List<Map<String, Any?>> {
        val q = query.trim()
        if (q.isEmpty()) return emptyList()
        val results = mutableListOf<Map<String, Any?>>()
        try {
            if (q.startsWith("http://") || q.startsWith("https://")) {
                val service = if (q.contains("soundcloud.com", ignoreCase = true)) ServiceList.SoundCloud else ServiceList.YouTube
                val info = StreamInfo.getInfo(service, q)
                val tid = "online_" + sha1Short(info.url, 12)
                val thumb = info.thumbnails.maxByOrNull { it.width }?.url ?: ""
                val src = if (q.contains("soundcloud.com", ignoreCase = true)) "SoundCloud" else "YouTube Music"
                val track = mapOf(
                    "id" to tid,
                    "title" to (info.name ?: "Bez tytułu"),
                    "artist" to (info.uploaderName ?: src),
                    "album" to src,
                    "duration" to info.duration.toDouble(),
                    "format" to "ONLINE",
                    "path" to info.url,
                    "url" to info.url,
                    "thumbnail" to thumb,
                    "addedAt" to (System.currentTimeMillis() / 1000L),
                    "hasCover" to thumb.isNotEmpty(),
                    "isDemo" to false,
                    "isOnline" to true
                )
                onlineSearchMap[tid] = track
                results.add(track)
                return results
            }

            // 1. Primary: fast YouTube Innertube API (works reliably even when NewPipe search parser changes)
            val ytResults = searchYouTubeInnertube(q, limit)
            if (ytResults.isNotEmpty()) return ytResults

            // 2. Fallback: NewPipeExtractor search
            val extractor = ServiceList.YouTube.getSearchExtractor(q)
            extractor.fetchPage()
            for (item in extractor.initialPage.items) {
                if (item !is StreamInfoItem) continue
                val url = item.url ?: continue
                if (item.duration <= 0) continue
                val tid = "online_" + sha1Short(url, 12)
                val thumb = item.thumbnails.maxByOrNull { it.width }?.url ?: ""
                val track = mapOf(
                    "id" to tid,
                    "title" to (item.name ?: "Bez tytułu"),
                    "artist" to (item.uploaderName ?: "YouTube Music"),
                    "album" to "YouTube Music",
                    "duration" to item.duration.toDouble(),
                    "format" to "ONLINE",
                    "path" to url,
                    "url" to url,
                    "thumbnail" to thumb,
                    "addedAt" to (System.currentTimeMillis() / 1000L),
                    "hasCover" to thumb.isNotEmpty(),
                    "isDemo" to false,
                    "isOnline" to true
                )
                onlineSearchMap[tid] = track
                results.add(track)
                if (results.size >= limit) break
            }
        } catch (_: Throwable) {
        }
        return results
    }

    private fun extractYouTubeVideoId(url: String): String? {
        val patterns = listOf(
            Regex("[?&]v=([a-zA-Z0-9_-]{11})"),
            Regex("youtu\\.be/([a-zA-Z0-9_-]{11})"),
            Regex("/shorts/([a-zA-Z0-9_-]{11})"),
            Regex("/embed/([a-zA-Z0-9_-]{11})")
        )
        for (p in patterns) {
            val m = p.find(url)
            if (m != null) return m.groupValues[1]
        }
        return null
    }

    @Suppress("UNCHECKED_CAST")
    private fun resolveYouTubeInnertubeStream(videoId: String, preferFallback: Boolean = false): CachedStream? {
        val baseClients = listOf(
            Triple(
                mapOf(
                    "clientName" to "IOS",
                    "clientVersion" to "20.10.4",
                    "deviceMake" to "Apple",
                    "deviceModel" to "iPhone16,2",
                    "osName" to "iPhone",
                    "osVersion" to "18.3.2.22D82",
                    "hl" to "en",
                    "gl" to "US"
                ),
                YT_IOS_UA,
                "5"
            ),
            Triple(
                mapOf(
                    "clientName" to "ANDROID_VR",
                    "clientVersion" to "1.60.19",
                    "deviceMake" to "Oculus",
                    "deviceModel" to "Quest 3",
                    "androidSdkVersion" to 32,
                    "osName" to "Android",
                    "osVersion" to "12L",
                    "hl" to "en",
                    "gl" to "US"
                ),
                YT_VR_UA,
                "28"
            ),
            Triple(
                mapOf(
                    "clientName" to "ANDROID_TESTSUITE",
                    "clientVersion" to "1.9",
                    "androidSdkVersion" to 30,
                    "hl" to "en",
                    "gl" to "US"
                ),
                "com.google.android.youtube/1.9 (Linux; U; Android 11) gzip",
                "30"
            )
        )
        val clients = if (preferFallback) listOf(baseClients[1], baseClients[2], baseClients[0]) else baseClients
        for ((clientObj, ua, clientIdHeader) in clients) {
            try {
                val payload = mapOf(
                    "context" to mapOf("client" to clientObj),
                    "videoId" to videoId,
                    "contentCheckOk" to true,
                    "racyCheckOk" to true
                )
                val body = gson.toJson(payload).toRequestBody("application/json; charset=utf-8".toMediaType())
                val req = Request.Builder()
                    .url("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
                    .post(body)
                    .header("User-Agent", ua)
                    .header("X-YouTube-Client-Name", clientIdHeader)
                    .header("X-YouTube-Client-Version", clientObj["clientVersion"].toString())
                    .build()
                httpClient.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return@use
                    val raw = resp.body?.bytes()?.toString(Charsets.UTF_8) ?: return@use
                    val type = object : TypeToken<Map<String, Any?>>() {}.type
                    val root: Map<String, Any?> = gson.fromJson(raw, type) ?: return@use
                    val playStatus = ((root["playabilityStatus"] as? Map<*, *>)?.get("status") as? String) ?: ""
                    if (playStatus.isNotEmpty() && playStatus != "OK") return@use
                    val streamingData = root["streamingData"] as? Map<*, *> ?: return@use
                    val adaptive = (streamingData["adaptiveFormats"] as? List<*>)
                        ?.mapNotNull { it as? Map<*, *> } ?: emptyList()
                    val audioFormats = adaptive.filter { fmt ->
                        val mime = (fmt["mimeType"] as? String) ?: ""
                        val u = (fmt["url"] as? String) ?: ""
                        mime.startsWith("audio/", ignoreCase = true) && u.startsWith("http")
                    }
                    val chosen = audioFormats
                        .filter { ((it["mimeType"] as? String) ?: "").contains("mp4", ignoreCase = true) }
                        .maxByOrNull { (it["bitrate"] as? Number)?.toLong() ?: 0L }
                        ?: audioFormats.maxByOrNull { (it["bitrate"] as? Number)?.toLong() ?: 0L }
                        ?: ((streamingData["formats"] as? List<*>)?.mapNotNull { it as? Map<*, *> }
                            ?.firstOrNull { ((it["url"] as? String) ?: "").startsWith("http") })
                        ?: return@use
                    val streamUrl = chosen["url"] as? String ?: return@use
                    val rawMime = ((chosen["mimeType"] as? String) ?: "audio/mp4").substringBefore(";").trim()
                    val cl = (chosen["contentLength"] as? String)?.toLongOrNull()
                        ?: (chosen["contentLength"] as? Number)?.toLong() ?: -1L
                    return CachedStream(
                        url = streamUrl,
                        mime = rawMime.ifEmpty { "audio/mp4" },
                        userAgent = ua,
                        contentLength = cl,
                        expiresAt = System.currentTimeMillis() + 1_200_000L
                    )
                }
            } catch (_: Throwable) {
            }
        }
        return null
    }

    private fun resolveSoundCloudFallback(rawUrl: String): CachedStream? {
        return try {
            val tr = trackMap.values.firstOrNull { (it["url"] == rawUrl) || (it["path"] == rawUrl) }
                ?: onlineSearchMap.values.firstOrNull { (it["url"] == rawUrl) || (it["path"] == rawUrl) }
            val title = (tr?.get("title") as? String)?.trim() ?: ""
            val artist = (tr?.get("artist") as? String)?.replace(Regex("\\s*-\\s*Topic$", RegexOption.IGNORE_CASE), "")?.trim() ?: ""
            val query = when {
                title.isNotEmpty() && artist.isNotEmpty() && !artist.equals("YouTube Music", true) && !title.contains(artist, true) -> "$artist $title"
                title.isNotEmpty() -> title
                else -> return null
            }
            val extractor = ServiceList.SoundCloud.getSearchExtractor(query)
            extractor.fetchPage()
            val candidate = extractor.initialPage.items
                .filterIsInstance<StreamInfoItem>()
                .firstOrNull { !it.url.isNullOrBlank() && it.duration > 35 }
                ?: return null
            val info = StreamInfo.getInfo(ServiceList.SoundCloud, candidate.url)
            val audioStreams = info.audioStreams.filter { !it.content.isNullOrBlank() }
            val chosen = audioStreams
                .filter { (it.format?.mimeType ?: "").contains("mpeg", true) || (it.format?.mimeType ?: "").contains("mp4", true) || (it.format?.mimeType ?: "").contains("opus", true) }
                .maxByOrNull { it.averageBitrate }
                ?: audioStreams.maxByOrNull { it.averageBitrate }
                ?: return null
            val mime = chosen.format?.mimeType ?: "audio/mpeg"
            CachedStream(chosen.content, mime, NewPipeDownloader.USER_AGENT, -1L, System.currentTimeMillis() + 1_200_000L)
        } catch (_: Throwable) {
            null
        }
    }

    private fun resolveOnlineStream(rawUrl: String, forceRefresh: Boolean = false): CachedStream {
        val now = System.currentTimeMillis()
        if (!forceRefresh) {
            streamCache[rawUrl]?.let { cached ->
                if (cached.expiresAt > now) return cached
            }
        }
        val pageUrl = if (rawUrl.startsWith("ytsearch1:")) {
            val q = rawUrl.removePrefix("ytsearch1:").trim()
            val found = searchOnline(q, limit = 1).firstOrNull()
                ?: throw IllegalStateException("Nie znaleziono strumienia dla: $q")
            (found["url"] as? String) ?: throw IllegalStateException("Brak adresu strumienia")
        } else {
            rawUrl
        }

        val isSoundCloud = pageUrl.contains("soundcloud.com", ignoreCase = true)

        // 1. Primary: NewPipeExtractor v0.27.2 (handles 2026 YouTube clients without the 1 MB / 60s iOS 403 cap, and SoundCloud)
        try {
            val service = if (isSoundCloud) ServiceList.SoundCloud else ServiceList.YouTube
            val info = StreamInfo.getInfo(service, pageUrl)
            val audioStreams = info.audioStreams.filter { !it.content.isNullOrBlank() }
            val chosen = audioStreams
                .filter {
                    val m = it.format?.mimeType ?: ""
                    m.contains("mp4", true) || m.contains("mpeg", true) || m.contains("webm", true)
                }
                .maxByOrNull { it.averageBitrate }
                ?: audioStreams.maxByOrNull { it.averageBitrate }
            if (chosen != null) {
                val mime = (chosen.format?.mimeType ?: "audio/mp4").substringBefore(";").trim()
                val res = CachedStream(chosen.content, mime, NewPipeDownloader.USER_AGENT, -1L, now + 1_200_000L)
                streamCache[rawUrl] = res
                return res
            }
        } catch (_: Throwable) {
        }

        // 2. Fallback for YouTube: SoundCloud full-track audio (never capped at 1 MB / 60s!)
        if (!isSoundCloud) {
            val scFallback = resolveSoundCloudFallback(rawUrl)
            if (scFallback != null) {
                streamCache[rawUrl] = scFallback
                return scFallback
            }
        }

        // 3. Last resort for YouTube: Direct Innertube (ANDROID_VR / IOS)
        if (!isSoundCloud) {
            val vid = extractYouTubeVideoId(pageUrl)
            if (vid != null) {
                val direct = resolveYouTubeInnertubeStream(vid, preferFallback = true)
                if (direct != null) {
                    streamCache[rawUrl] = direct
                    return direct
                }
            }
        }

        throw IllegalStateException("Brak dostępnego strumienia audio")
    }

    // ---- Playlist Importer (YouTube, SoundCloud, Spotify, Apple/Deezer/Text/CSV) ----
    @Suppress("UNCHECKED_CAST")
    private fun importPlaylist(source: String, url: String, text: String, customName: String): Map<String, Any?> {
        val src = source.trim().lowercase().ifEmpty { "auto" }
        val rawUrl = url.trim()
        val rawText = text.trim()
        var plName = customName.trim()

        val sourceAccents = mapOf(
            "spotify" to "linear-gradient(135deg,#14532d,#1db954)",
            "youtube" to "linear-gradient(135deg,#7f1d1d,#ff0033)",
            "soundcloud" to "linear-gradient(135deg,#7c2d12,#ff5500)",
            "apple" to "linear-gradient(135deg,#881337,#fa243c)",
            "deezer" to "linear-gradient(135deg,#4c1d95,#a238ff)",
            "tidal" to "linear-gradient(135deg,#0f172a,#38bdf8)",
            "file" to "linear-gradient(135deg,#1e3a2f,#d4f3c8)"
        )
        val sourceLabels = mapOf(
            "spotify" to "Spotify",
            "youtube" to "YouTube Music",
            "soundcloud" to "SoundCloud",
            "apple" to "Apple Music",
            "deezer" to "Deezer",
            "tidal" to "Tidal",
            "file" to "Plik / Lista"
        )

        val importedTracks = mutableListOf<MutableMap<String, Any?>>()
        var importNote = ""
        val maxImport = 500

        fun registerTrack(tr: MutableMap<String, Any?>) {
            val tid = tr["id"] as? String ?: return
            synchronized(lock) {
                onlineSearchMap[tid] = tr
                if (onlineTracks.none { it["id"] == tid }) {
                    onlineTracks.add(tr)
                }
            }
        }

        fun makeLazyTrack(
            title: String,
            artist: String,
            platform: String,
            duration: Double = 0.0,
            thumb: String = "",
            directUrl: String = "",
            coverFallback: String = "",
            spotifyUri: String = ""
        ): MutableMap<String, Any?> {
            val cleanTitle = title.trim().ifEmpty { "Bez tytułu" }
            val cleanArtist = artist.trim().ifEmpty { platform }
            val queryStr = if (cleanArtist.isNotEmpty() && !cleanArtist.equals(platform, true)) "$cleanArtist $cleanTitle" else cleanTitle
            val tUrl = if (directUrl.startsWith("http")) directUrl else "ytsearch1:$queryStr"
            val tid = "online_" + sha1Short(tUrl, 12)
            val tr = mutableMapOf<String, Any?>(
                "id" to tid,
                "title" to cleanTitle,
                "artist" to cleanArtist,
                "album" to platform,
                "duration" to duration,
                "format" to "ONLINE",
                "path" to tUrl,
                "url" to tUrl,
                "thumbnail" to thumb,
                "addedAt" to (System.currentTimeMillis() / 1000L),
                "hasCover" to (thumb.isNotEmpty() || coverFallback.isNotEmpty() || spotifyUri.isNotEmpty()),
                "isDemo" to false,
                "isOnline" to true
            )
            if (coverFallback.isNotEmpty()) tr["coverFallback"] = coverFallback
            if (spotifyUri.isNotEmpty()) tr["spotifyUri"] = spotifyUri
            if (thumb.isEmpty()) tr["coverNeedsResolve"] = true
            return tr
        }

        // 1. YouTube / SoundCloud via NewPipe PlaylistInfo
        if (rawUrl.isNotEmpty() && (src in listOf("youtube", "soundcloud") || rawUrl.contains("youtube.com", true) || rawUrl.contains("youtu.be", true) || rawUrl.contains("soundcloud.com", true))) {
            try {
                val service = if (rawUrl.contains("soundcloud.com", true)) ServiceList.SoundCloud else ServiceList.YouTube
                val platform = if (service == ServiceList.SoundCloud) "SoundCloud" else "YouTube Music"
                val info = PlaylistInfo.getInfo(service, rawUrl)
                if (plName.isEmpty() && !info.name.isNullOrBlank()) plName = info.name
                for (item in info.relatedItems) {
                    if (item !is StreamInfoItem) continue
                    val u = item.url ?: continue
                    val thumb = item.thumbnails.maxByOrNull { it.width }?.url ?: ""
                    val tr = makeLazyTrack(
                        title = item.name ?: "Bez tytułu",
                        artist = item.uploaderName ?: platform,
                        platform = platform,
                        duration = item.duration.coerceAtLeast(0L).toDouble(),
                        thumb = thumb,
                        directUrl = u
                    )
                    registerTrack(tr)
                    importedTracks.add(tr)
                    if (importedTracks.size >= maxImport) break
                }
            } catch (_: Throwable) {
                // Fallback: single track URL
                searchOnline(rawUrl, limit = 1).firstOrNull()?.let { single ->
                    val m = single.toMutableMap()
                    registerTrack(m)
                    importedTracks.add(m)
                }
            }
        }
        // 2. Spotify public playlist via embed __NEXT_DATA__
        else if (rawUrl.isNotEmpty() && (src == "spotify" || rawUrl.contains("spotify.com", true))) {
            val match = Regex("(playlist|album|track)/([A-Za-z0-9]+)").find(rawUrl)
                ?: throw IllegalArgumentException("Nieprawidłowy link Spotify.")
            val kind = match.groupValues[1]
            val spId = match.groupValues[2]
            val embedUrl = "https://open.spotify.com/embed/$kind/$spId"
            val req = Request.Builder().url(embedUrl).header("User-Agent", NewPipeDownloader.USER_AGENT).build()
            val html = httpClient.newCall(req).execute().use { it.body?.string() ?: "" }
            val jsonMatch = Regex("<script id=\"__NEXT_DATA__\"[^>]*>(.*?)</script>", RegexOption.DOT_MATCHES_ALL).find(html)
            if (jsonMatch != null) {
                val type = object : TypeToken<Map<String, Any?>>() {}.type
                val parsed: Map<String, Any?> = gson.fromJson(jsonMatch.groupValues[1], type) ?: emptyMap()
                val entity = ((((parsed["props"] as? Map<*, *>)?.get("pageProps") as? Map<*, *>)?.get("state") as? Map<*, *>)?.get("data") as? Map<*, *>)?.get("entity") as? Map<*, *>
                if (entity != null) {
                    if (plName.isEmpty()) plName = (entity["name"] as? String) ?: (entity["title"] as? String) ?: "Playlista Spotify"
                    val coverFallback = ((entity["coverArt"] as? Map<*, *>)?.get("sources") as? List<*>)
                        ?.mapNotNull { it as? Map<*, *> }?.firstOrNull()?.get("url") as? String ?: ""
                    val trackList = (entity["trackList"] as? List<*>)?.mapNotNull { it as? Map<*, *> } ?: emptyList()
                    if (trackList.isNotEmpty()) {
                        for (t in trackList.take(maxImport)) {
                            val title = (t["title"] as? String) ?: continue
                            val artist = (t["subtitle"] as? String) ?: "Spotify"
                            val dur = ((t["duration"] as? Number)?.toDouble() ?: 0.0) / 1000.0
                            val uri = (t["uri"] as? String) ?: ""
                            val tr = makeLazyTrack(title, artist, "Spotify", dur, "", "", coverFallback, uri)
                            registerTrack(tr)
                            importedTracks.add(tr)
                        }
                        if (trackList.size >= 100) {
                            importNote = "Publiczny podgląd Spotify udostępnia maks. 100 utworów. Dla większych playlist wklej listę lub plik CSV."
                        }
                    } else if (kind == "track") {
                        val title = (entity["name"] as? String) ?: (entity["title"] as? String) ?: "Utwór Spotify"
                        val artists = ((entity["artists"] as? List<*>)?.mapNotNull { (it as? Map<*, *>)?.get("name") as? String } ?: emptyList()).joinToString(", ")
                        val tr = makeLazyTrack(title, artists.ifEmpty { "Spotify" }, "Spotify", 0.0, coverFallback, "", coverFallback, "spotify:track:$spId")
                        registerTrack(tr)
                        importedTracks.add(tr)
                    }
                }
            }
        }
        // 3. Text / CSV / Track list
        else if (rawText.isNotEmpty()) {
            val lines = rawText.lines().map { it.trim() }.filter { it.isNotEmpty() }
            for (line in lines.take(maxImport)) {
                if (line.lowercase().startsWith("track name,") || line.lowercase().startsWith("\"track name\"")) continue
                val parts = when {
                    line.contains(" - ") -> line.split(" - ", limit = 2)
                    line.contains(" — ") -> line.split(" — ", limit = 2)
                    line.contains(",") -> line.split(",").map { it.trim().trim('"') }
                    else -> listOf("", line)
                }
                val artist = if (parts.size >= 2) parts[0].trim() else ""
                val title = if (parts.size >= 2) parts[1].trim() else parts[0].trim()
                if (title.isEmpty()) continue
                val tr = makeLazyTrack(title, artist.ifEmpty { "Lista" }, sourceLabels[src] ?: "Lista")
                registerTrack(tr)
                importedTracks.add(tr)
            }
        } else {
            throw IllegalArgumentException("Wklej link do playlisty lub listę utworów.")
        }

        if (importedTracks.isEmpty()) {
            throw IllegalArgumentException("Nie znaleziono żadnych utworów do zaimportowania.")
        }

        val finalName = plName.ifEmpty { "Import z ${sourceLabels[src] ?: "Online"}" }.take(80)
        synchronized(lock) {
            rescan()
            val pl = mutableMapOf<String, Any?>(
                "id" to UUID.randomUUID().toString().replace("-", "").take(12),
                "name" to finalName,
                "description" to "Zaimportowano z ${sourceLabels[src] ?: "Online"} (${importedTracks.size} utw.)",
                "accent" to (sourceAccents[src] ?: sourceAccents["file"]!!),
                "trackIds" to importedTracks.mapNotNull { it["id"] as? String }.distinct().toMutableList(),
                "createdAt" to (System.currentTimeMillis() / 1000L)
            )
            playlists.add(pl)
            saveState()
            return mapOf(
                "playlist" to pl,
                "playlists" to playlists,
                "tracks" to tracks,
                "importedCount" to (pl["trackIds"] as List<*>).size,
                "sourceLabel" to (sourceLabels[src] ?: "Online"),
                "note" to importNote
            )
        }
    }

    private fun resolveArtworkUrl(track: Map<String, Any?>): String? {
        val spUri = (track["spotifyUri"] as? String) ?: ""
        if (spUri.startsWith("spotify:track:")) {
            val spId = spUri.removePrefix("spotify:track:")
            try {
                val url = "https://open.spotify.com/oembed?url=${URLEncoder.encode("https://open.spotify.com/track/$spId", "UTF-8")}"
                val req = Request.Builder().url(url).header("User-Agent", NewPipeDownloader.USER_AGENT).build()
                httpClient.newCall(req).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val type = object : TypeToken<Map<String, Any?>>() {}.type
                        val data: Map<String, Any?> = gson.fromJson(resp.body?.string() ?: "", type) ?: emptyMap()
                        val thumb = data["thumbnail_url"] as? String
                        if (!thumb.isNullOrBlank()) return thumb
                    }
                }
            } catch (_: Throwable) {}
        }
        val title = (track["title"] as? String) ?: ""
        val artist = (track["artist"] as? String) ?: ""
        val q = "$artist $title".trim()
        if (q.isNotEmpty()) {
            try {
                val url = "https://itunes.apple.com/search?term=${URLEncoder.encode(q, "UTF-8")}&media=music&limit=1"
                val req = Request.Builder().url(url).header("User-Agent", NewPipeDownloader.USER_AGENT).build()
                httpClient.newCall(req).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val type = object : TypeToken<Map<String, Any?>>() {}.type
                        val data: Map<String, Any?> = gson.fromJson(resp.body?.string() ?: "", type) ?: emptyMap()
                        val results = data["results"] as? List<*>
                        val first = results?.firstOrNull() as? Map<*, *>
                        val art = (first?.get("artworkUrl100") as? String)?.replace("100x100bb", "500x500bb")
                        if (!art.isNullOrBlank()) return art
                    }
                }
            } catch (_: Throwable) {}
        }
        return (track["coverFallback"] as? String)?.takeIf { it.isNotBlank() }
    }

    private fun getPopular(): Map<String, Any?> {
        val now = System.currentTimeMillis()
        val cached = popularCache
        if (cached.first.isNotEmpty() && cached.third > now) {
            return mapOf("tracks" to cached.first, "source" to cached.second)
        }
        val found = searchOnline("top hits popular songs 2026 official audio").take(10)
        if (found.isNotEmpty()) {
            popularCache = Triple(found, "Trendy globalne", now + 1_800_000L)
            return mapOf("tracks" to found, "source" to "Trendy globalne")
        }
        return mapOf("tracks" to tracks.take(8), "source" to "Biblioteka")
    }

    private fun getArtistTracks(rawName: String): Map<String, Any?> {
        val clean = rawName.replace(Regex("\\s*-\\s*Topic$", RegexOption.IGNORE_CASE), "").trim()
        if (clean.isEmpty()) return mapOf("artist" to "", "localTracks" to emptyList<Any>(), "onlineTracks" to emptyList<Any>())
        val low = clean.lowercase()
        val local = tracks.filter { ((it["artist"] as? String) ?: "").lowercase().contains(low) }
        val now = System.currentTimeMillis()
        val cached = artistCache[low]
        val online = if (cached != null && cached.second > now) {
            cached.first
        } else {
            val seenIds = HashSet<String>()
            val merged = mutableListOf<Map<String, Any?>>()
            for (q in listOf(clean, "$clean audio")) {
                for (tr in searchOnline(q, limit = 16)) {
                    val tid = tr["id"] as? String ?: continue
                    if (seenIds.add(tid)) merged.add(tr)
                }
            }
            merged.take(28).also {
                artistCache[low] = it to (now + 900_000L)
            }
        }
        return mapOf("artist" to clean, "localTracks" to local, "onlineTracks" to online)
    }

    private fun fetchCoverBytes(track: Map<String, Any?>): Pair<ByteArray, String>? {
        val isOnline = track["isOnline"] == true
        if (isOnline) {
            var thumb = (track["thumbnail"] as? String) ?: ""
            if (thumb.isBlank() && track["coverNeedsResolve"] == true) {
                val resolved = resolveArtworkUrl(track)
                if (!resolved.isNullOrBlank()) {
                    thumb = resolved
                    if (track is MutableMap<*, *>) {
                        @Suppress("UNCHECKED_CAST")
                        val m = track as MutableMap<String, Any?>
                        m["thumbnail"] = resolved
                        m["hasCover"] = true
                        m.remove("coverNeedsResolve")
                        saveState()
                    }
                }
            }
            if (thumb.isBlank()) thumb = (track["coverFallback"] as? String) ?: ""
            if (thumb.isBlank()) return null
            return try {
                val req = Request.Builder().url(thumb).header("User-Agent", NewPipeDownloader.USER_AGENT).build()
                httpClient.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return null
                    val bytes = resp.body?.bytes() ?: return null
                    bytes to (resp.header("Content-Type") ?: "image/jpeg")
                }
            } catch (_: Throwable) {
                null
            }
        } else {
            val uriStr = track["path"] as? String ?: return null
            val mmr = MediaMetadataRetriever()
            return try {
                mmr.setDataSource(context, Uri.parse(uriStr))
                val art = mmr.embeddedPicture ?: return null
                art to "image/jpeg"
            } catch (_: Throwable) {
                null
            } finally {
                try { mmr.release() } catch (_: Throwable) {}
            }
        }
    }

    private fun extractCoverColors(track: Map<String, Any?>): Map<String, String>? {
        val tid = track["id"] as? String ?: return null
        coverColorCache[tid]?.let { return it }
        val bytes = fetchCoverBytes(track)?.first ?: return null
        return try {
            val opts = BitmapFactory.Options().apply { inSampleSize = 4 }
            val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts) ?: return null
            val stepX = max(1, bmp.width / 24)
            val stepY = max(1, bmp.height / 24)
            val buckets = HashMap<Int, Int>()
            var y = 0
            while (y < bmp.height) {
                var x = 0
                while (x < bmp.width) {
                    val px = bmp.getPixel(x, y)
                    val r = (Color.red(px) / 16) * 16 + 8
                    val g = (Color.green(px) / 16) * 16 + 8
                    val b = (Color.blue(px) / 16) * 16 + 8
                    val key = Color.rgb(min(255, r), min(255, g), min(255, b))
                    buckets[key] = (buckets[key] ?: 0) + 1
                    x += stepX
                }
                y += stepY
            }
            bmp.recycle()
            val hsv = FloatArray(3)
            val scored = buckets.entries.map { (col, cnt) ->
                Color.colorToHSV(col, hsv)
                val w = if (hsv[2] < 0.14f || hsv[2] > 0.96f) 0.25f else (0.35f + hsv[1] * 1.65f) * (0.5f + min(hsv[2], 0.85f))
                Triple(cnt * w, col, hsv[0])
            }.sortedByDescending { it.first }
            if (scored.isEmpty()) return null
            val pCol = scored[0].second
            val pHue = scored[0].third
            val sCol = scored.drop(1).firstOrNull {
                val dh = min(abs(it.third - pHue), 360f - abs(it.third - pHue))
                dh > 40f
            }?.second ?: pCol

            fun boost(c: Int): Triple<Int, Int, Int> {
                Color.colorToHSV(c, hsv)
                hsv[1] = min(1f, max(hsv[1], 0.42f))
                hsv[2] = min(0.92f, max(hsv[2], 0.52f))
                val nc = Color.HSVToColor(hsv)
                return Triple(Color.red(nc), Color.green(nc), Color.blue(nc))
            }
            val (r1, g1, b1) = boost(pCol)
            val (r2, g2, b2) = boost(sCol)
            val res = mapOf(
                "primary" to "rgba($r1, $g1, $b1, 0.30)",
                "secondary" to "rgba($r2, $g2, $b2, 0.22)",
                "tertiary" to "rgba($r1, $g1, $b1, 0.14)",
                "hex" to "#%02x%02x%02x".format(r1, g1, b1)
            )
            coverColorCache[tid] = res
            res
        } catch (_: Throwable) {
            null
        }
    }

    private fun parseLrc(lrc: String): List<Map<String, Any>> {
        val out = mutableListOf<Map<String, Any>>()
        val regex = Regex("\\[(\\d+):(\\d+(?:\\.\\d+)?)\\]")
        for (raw in lrc.lines()) {
            val matches = regex.findAll(raw).toList()
            if (matches.isEmpty()) continue
            val text = regex.replace(raw, "").trim()
            for (m in matches) {
                val sec = m.groupValues[1].toInt() * 60.0 + m.groupValues[2].toDouble()
                out.add(mapOf("time" to sec, "text" to text))
            }
        }
        return out.sortedBy { it["time"] as Double }
    }

    @Suppress("UNCHECKED_CAST")
    private fun fetchLyrics(track: Map<String, Any?>): Map<String, Any?> {
        val tid = track["id"] as? String ?: return mapOf("synced" to emptyList<Any>(), "plain" to "", "source" to "")
        lyricsCache[tid]?.let { return it }
        var title = ((track["title"] as? String) ?: "").replace(Regex("\\[[^\\]]*\\]"), " ")
            .replace(Regex("\\((?:official|prod\\.?|feat\\.?|ft\\.?|video|audio|lyric|lyrics|hd|4k)[^)]*\\)", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("\\s+"), " ").trim(' ', '-', '|')
        var artist = ((track["artist"] as? String) ?: "").replace(Regex("\\s*-\\s*Topic$", RegexOption.IGNORE_CASE), "").trim()
        if (title.contains(" - ")) {
            artist = title.substringBefore(" - ").trim()
            title = title.substringAfter(" - ").trim()
        }
        val trackDur = (track["duration"] as? Number)?.toDouble() ?: 0.0
        val cleanArtistLow = artist.lowercase()
        val cleanTitleLow = title.lowercase()

        // 1. Try exact match via LRCLIB /api/get first
        if (title.isNotBlank() && cleanArtistLow.isNotBlank() && cleanArtistLow !in setOf("nieznany artysta", "youtube music", "soundcloud", "vyra studio")) {
            try {
                val durParam = if (trackDur > 10) "&duration=${trackDur.toInt()}" else ""
                val url = "https://lrclib.net/api/get?artist_name=${URLEncoder.encode(artist, "UTF-8")}&track_name=${URLEncoder.encode(title, "UTF-8")}$durParam"
                val req = Request.Builder().url(url).header("User-Agent", "VyraMusicPlayer/$APP_VERSION").build()
                httpClient.newCall(req).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val body = resp.body?.string() ?: ""
                        val type = object : TypeToken<Map<String, Any?>>() {}.type
                        val item: Map<String, Any?> = gson.fromJson(body, type) ?: emptyMap()
                        val syncedRaw = item["syncedLyrics"] as? String ?: ""
                        val plainRaw = item["plainLyrics"] as? String ?: ""
                        if (syncedRaw.isNotBlank() || plainRaw.isNotBlank()) {
                            val result = mapOf(
                                "synced" to if (syncedRaw.isNotBlank()) parseLrc(syncedRaw) else emptyList(),
                                "plain" to plainRaw,
                                "source" to "LRCLIB"
                            )
                            lyricsCache[tid] = result
                            return result
                        }
                    }
                }
            } catch (_: Throwable) {}
        }

        // 2. Scored search fallback so wrong songs' lyrics don't appear
        val queries = mutableListOf<String>()
        if (artist.isNotBlank() && cleanArtistLow !in setOf("nieznany artysta", "youtube music", "soundcloud", "vyra studio")) {
            queries.add("$artist $title")
        }
        if (title.isNotBlank()) queries.add(title)

        for (q in queries) {
            try {
                val url = "https://lrclib.net/api/search?q=${URLEncoder.encode(q, "UTF-8")}"
                val req = Request.Builder().url(url).header("User-Agent", "VyraMusicPlayer/$APP_VERSION").build()
                httpClient.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return@use
                    val body = resp.body?.string() ?: return@use
                    val type = object : TypeToken<List<Map<String, Any?>>>() {}.type
                    val items: List<Map<String, Any?>> = gson.fromJson(body, type) ?: emptyList()
                    var bestItem: Map<String, Any?>? = null
                    var bestScore = -1.0
                    for (it in items) {
                        val sRaw = it["syncedLyrics"] as? String ?: ""
                        val pRaw = it["plainLyrics"] as? String ?: ""
                        if (sRaw.isBlank() && pRaw.isBlank()) continue
                        val cTitle = ((it["trackName"] as? String) ?: "").lowercase()
                        val cArtist = ((it["artistName"] as? String) ?: "").lowercase()
                        val cDur = (it["duration"] as? Number)?.toDouble() ?: 0.0
                        if (trackDur > 15 && cDur > 15 && abs(trackDur - cDur) > 45) continue
                        var score = 0.0
                        if (cTitle.contains(cleanTitleLow) || cleanTitleLow.contains(cTitle)) score += 4.0
                        if (cleanArtistLow.isNotBlank() && (cArtist.contains(cleanArtistLow) || cleanArtistLow.contains(cArtist))) score += 4.0
                        if (sRaw.isNotBlank()) score += 2.0
                        if (trackDur > 15 && cDur > 15) score += max(0.0, 2.0 - abs(trackDur - cDur) / 15.0)
                        if (score > bestScore && score >= 4.0) {
                            bestScore = score
                            bestItem = it
                        }
                    }
                    if (bestItem != null) {
                        val syncedRaw = bestItem["syncedLyrics"] as? String ?: ""
                        val plainRaw = bestItem["plainLyrics"] as? String ?: ""
                        val result = mapOf(
                            "synced" to if (syncedRaw.isNotBlank()) parseLrc(syncedRaw) else emptyList(),
                            "plain" to plainRaw,
                            "source" to "LRCLIB"
                        )
                        lyricsCache[tid] = result
                        return result
                    }
                }
            } catch (_: Throwable) {
            }
        }
        return mapOf("synced" to emptyList<Any>(), "plain" to "", "source" to "")
    }

    private fun getStorageStats(): Map<String, Any?> {
        var localBytes = 0L
        var localCount = 0
        var onlineCount = 0
        for (t in tracks) {
            if (t["isOnline"] == true) onlineCount++
            else {
                localCount++
                localBytes += (t["size"] as? Number)?.toLong() ?: 0L
            }
        }
        val libBytes = if (dataFile.exists()) dataFile.length() else 0L
        val audioCacheBytes = try { audioCacheDir.listFiles()?.sumOf { it.length() } ?: 0L } catch (_: Throwable) { 0L }
        val cacheBytes = lyricsCache.size * 2048L + streamCache.size * 512L + coverColorCache.size * 256L + audioCacheBytes
        var freeDisk = 0L
        var totalDisk = 0L
        try {
            val stat = StatFs(Environment.getDataDirectory().path)
            freeDisk = stat.availableBytes
            totalDisk = stat.totalBytes
        } catch (_: Throwable) {
        }
        synchronized(lock) {
            return mapOf(
                "libraryJsonBytes" to libBytes,
                "demoBytes" to 0L,
                "demoCount" to 0,
                "localBytes" to localBytes,
                "localCount" to localCount,
                "onlineCount" to onlineCount,
                "favoritesCount" to favorites.size,
                "playlistsCount" to playlists.size,
                "historyCount" to recentIds.size,
                "lyricsCacheCount" to lyricsCache.size,
                "streamCacheCount" to streamCache.size,
                "cacheBytes" to cacheBytes,
                "freeDiskBytes" to freeDisk,
                "totalDiskBytes" to totalDisk,
                "dataPath" to dataFile.absolutePath
            )
        }
    }

    private fun jsonResp(obj: Any, status: Response.IStatus = Response.Status.OK): Response {
        val bytes = gson.toJson(obj).toByteArray(Charsets.UTF_8)
        return newFixedLengthResponse(status, "application/json; charset=utf-8", ByteArrayInputStream(bytes), bytes.size.toLong()).apply {
            addHeader("Cache-Control", "no-store")
            addHeader("Access-Control-Allow-Origin", "*")
        }
    }

    private fun readBodyMap(session: IHTTPSession): Map<String, Any?> {
        return try {
            val files = HashMap<String, String>()
            session.parseBody(files)
            val raw = files["postData"] ?: ""
            if (raw.isBlank()) emptyMap()
            else {
                val type = object : TypeToken<Map<String, Any?>>() {}.type
                gson.fromJson(raw, type) ?: emptyMap()
            }
        } catch (_: Throwable) {
            emptyMap()
        }
    }

    private fun guessMime(path: String): String = when {
        path.endsWith(".html") -> "text/html; charset=utf-8"
        path.endsWith(".css") -> "text/css; charset=utf-8"
        path.endsWith(".js") || path.endsWith(".mjs") -> "application/javascript; charset=utf-8"
        path.endsWith(".json") -> "application/json; charset=utf-8"
        path.endsWith(".svg") -> "image/svg+xml"
        path.endsWith(".png") -> "image/png"
        path.endsWith(".ico") -> "image/x-icon"
        else -> "application/octet-stream"
    }

    private inner class AudioDownloadTask(
        val key: String,
        val pageUrl: String,
        val file: File,
        @Volatile var mime: String,
        @Volatile var totalBytes: Long
    ) {
        @Volatile var downloadedBytes: Long = 0L
        @Volatile var finished: Boolean = false
        @Volatile var failed: Boolean = false
        @Volatile var cancelled: Boolean = false
        val monitor = Object()

        fun start(initialResolved: CachedStream) {
            Thread {
                val chunkSize = 524_288L
                var resolved = initialResolved
                try {
                    if (file.exists()) file.delete()
                    java.io.FileOutputStream(file).use { fos ->
                        var pos = 0L
                        var retries = 0
                        while (!cancelled) {
                            val total = totalBytes
                            if (total > 0L && pos >= total) {
                                finished = true
                                break
                            }
                            val end = if (total > 0L) min(pos + chunkSize - 1L, total - 1L) else (pos + chunkSize - 1L)
                            val req = Request.Builder()
                                .url(resolved.url)
                                .header("User-Agent", resolved.userAgent)
                                .header("Accept-Encoding", "identity")
                                .header("Range", "bytes=$pos-$end")
                                .build()
                            var ok = false
                            var chunkRead = 0L
                            try {
                                httpClient.newCall(req).execute().use useResp@{ resp ->
                                    if (!resp.isSuccessful || resp.body == null) {
                                        if (resp.code in listOf(403, 404, 410, 429) && retries < 2) {
                                            streamCache.remove(pageUrl)
                                            if (pos > 0L && resp.code == 403) {
                                                // Mid-stream 403 (e.g. YouTube 1 MB cap): switch cache to SoundCloud full-track fallback cleanly
                                                resolveSoundCloudFallback(pageUrl)?.let { streamCache[pageUrl] = it }
                                                failed = true
                                                return@useResp
                                            }
                                            resolved = resolveOnlineStream(pageUrl, forceRefresh = true)
                                            retries++
                                            return@useResp
                                        }
                                        failed = true
                                        return@useResp
                                    }
                                    val cr = resp.header("Content-Range") ?: ""
                                    val tHeader = Regex("/(\\d+)$").find(cr)?.groupValues?.get(1)?.toLongOrNull() ?: -1L
                                    if (tHeader > 0L) totalBytes = tHeader
                                    resp.header("Content-Type")?.substringBefore(";")?.trim()?.takeIf { it.isNotEmpty() }?.let {
                                        mime = it
                                    }
                                    val buf = ByteArray(16_384)
                                    val bodyStream = resp.body!!.byteStream()
                                    while (!cancelled) {
                                        val n = bodyStream.read(buf)
                                        if (n == -1) break
                                        fos.write(buf, 0, n)
                                        pos += n
                                        chunkRead += n
                                        downloadedBytes = pos
                                        synchronized(monitor) { monitor.notifyAll() }
                                    }
                                    if (chunkRead > 0L) {
                                        ok = true
                                        retries = 0
                                    }
                                    if (resp.code == 200 && totalBytes <= 0L) {
                                        totalBytes = downloadedBytes
                                        finished = true
                                    }
                                }
                            } catch (_: Throwable) {
                                if (retries < 2) {
                                    retries++
                                    try { Thread.sleep(150L * retries) } catch (_: Throwable) {}
                                } else {
                                    failed = true
                                }
                            }
                            if (failed || finished) break
                            if (!ok && retries >= 2) {
                                failed = true
                                break
                            }
                            if (totalBytes <= 0L && ok && chunkRead < chunkSize) {
                                // Reached natural end of stream when total length was unknown
                                totalBytes = downloadedBytes
                                finished = true
                                break
                            }
                        }
                    }
                    if (!finished && totalBytes > 0L && downloadedBytes >= totalBytes) {
                        finished = true
                    }
                } catch (_: Throwable) {
                    failed = true
                } finally {
                    synchronized(monitor) { monitor.notifyAll() }
                    if (failed && !finished) {
                        audioDownloads.remove(key, this)
                        try { if (file.exists()) file.delete() } catch (_: Throwable) {}
                    } else if (finished) {
                        trimAudioCache(excludeKey = key)
                    }
                }
            }.apply { isDaemon = true }.start()
        }
    }

    private fun trimAudioCache(maxBytes: Long = 64L * 1024L * 1024L, excludeKey: String? = null) {
        try {
            val files = audioCacheDir.listFiles()?.filter { it.isFile }?.sortedBy { it.lastModified() } ?: return
            var total = files.sumOf { it.length() }
            for (f in files) {
                if (total <= maxBytes) break
                val nameKey = f.nameWithoutExtension
                if (nameKey == excludeKey) continue
                val active = audioDownloads[nameKey]
                if (active != null && !active.finished && !active.failed) continue
                val sz = f.length()
                if (f.delete()) {
                    audioDownloads.remove(nameKey)
                    total -= sz
                }
            }
        } catch (_: Throwable) {}
    }

    private inner class ProgressiveCachedInputStream(
        private val task: AudioDownloadTask,
        startPos: Long,
        private val finalEnd: Long
    ) : InputStream() {
        private val raf = RandomAccessFile(task.file, "r")
        private var pos = startPos
        private var closed = false

        init {
            raf.seek(startPos)
        }

        private fun waitForBytes(neededPos: Long): Boolean {
            val deadline = System.currentTimeMillis() + 25_000L
            while (!closed && pos <= finalEnd) {
                if (task.downloadedBytes > neededPos) return true
                if (task.finished) return task.downloadedBytes > neededPos
                if (task.failed || task.cancelled) return false
                if (System.currentTimeMillis() > deadline) return false
                synchronized(task.monitor) {
                    if (task.downloadedBytes <= neededPos && !task.finished && !task.failed && !task.cancelled) {
                        try { task.monitor.wait(250L) } catch (_: InterruptedException) { return false }
                    }
                }
            }
            return false
        }

        override fun read(): Int {
            val buf = ByteArray(1)
            val n = read(buf, 0, 1)
            return if (n <= 0) -1 else (buf[0].toInt() and 0xFF)
        }

        override fun read(b: ByteArray, off: Int, len: Int): Int {
            while (!closed && pos <= finalEnd) {
                if (task.downloadedBytes <= pos && !waitForBytes(pos)) return -1
                val avail = min(task.downloadedBytes - pos, finalEnd - pos + 1L)
                if (avail <= 0L) {
                    if (task.finished || task.failed || task.cancelled) return -1
                    continue
                }
                val toRead = min(len.toLong(), avail).toInt()
                try {
                    if (raf.filePointer != pos) raf.seek(pos)
                    val n = raf.read(b, off, toRead)
                    if (n > 0) {
                        pos += n
                        return n
                    }
                } catch (_: Throwable) {
                    return -1
                }
                if (task.finished || task.failed || task.cancelled) return -1
                try { Thread.sleep(25L) } catch (_: InterruptedException) { return -1 }
            }
            return -1
        }

        override fun close() {
            closed = true
            try { raf.close() } catch (_: Throwable) {}
        }
    }

    private fun parseByteRange(rangeHeader: String?, total: Long): Triple<Boolean, Long, Long>? {
        if (rangeHeader.isNullOrBlank()) return Triple(false, 0L, total - 1L)
        val m = Regex("bytes=(\\d*)-(\\d*)").find(rangeHeader.trim()) ?: return Triple(false, 0L, total - 1L)
        val g1 = m.groupValues[1]
        val g2 = m.groupValues[2]
        val start: Long
        val end: Long
        if (g1.isEmpty() && g2.isNotEmpty()) {
            // Suffix range: bytes=-50000
            val suffix = g2.toLongOrNull() ?: return null
            if (suffix <= 0L) return null
            start = max(0L, total - suffix)
            end = total - 1L
        } else {
            start = if (g1.isNotEmpty()) (g1.toLongOrNull() ?: 0L) else 0L
            end = if (g2.isNotEmpty()) min(g2.toLongOrNull() ?: (total - 1L), total - 1L) else (total - 1L)
        }
        if (start < 0L || start >= total || end < start) return null
        return Triple(true, start, end)
    }

    private inner class ChunkedUpstreamInputStream(
        private val pageUrl: String,
        private var url: String,
        private var userAgent: String,
        initialResp: okhttp3.Response,
        initialStart: Long,
        private val finalEnd: Long,
        private val chunkSize: Long = 524_288L
    ) : InputStream() {
        private var currentResp: okhttp3.Response? = initialResp
        private var currentStream: InputStream? = initialResp.body?.byteStream()
        private var currentPos: Long = initialStart
        private var closed = false

        private fun openNextChunk(): Boolean {
            closeCurrent()
            if (closed || currentPos > finalEnd) return false
            val end = min(currentPos + chunkSize - 1L, finalEnd)
            for (retry in 0..3) {
                if (closed) return false
                try {
                    val req = Request.Builder()
                        .url(url)
                        .header("User-Agent", userAgent)
                        .header("Accept-Encoding", "identity")
                        .header("Range", "bytes=$currentPos-$end")
                        .build()
                    val resp = httpClient.newCall(req).execute()
                    if (resp.isSuccessful && resp.body != null) {
                        currentResp = resp
                        currentStream = resp.body!!.byteStream()
                        return true
                    }
                    val code = resp.code
                    resp.close()
                    if (code in listOf(403, 404, 410, 429) && retry < 3) {
                        streamCache.remove(pageUrl)
                        val refreshed = resolveOnlineStream(pageUrl, forceRefresh = true)
                        url = refreshed.url
                        userAgent = refreshed.userAgent
                    } else if (retry < 3) {
                        try { Thread.sleep(150L * (retry + 1)) } catch (_: Throwable) {}
                    }
                } catch (_: Throwable) {
                    if (retry < 3) {
                        try { Thread.sleep(150L * (retry + 1)) } catch (_: Throwable) {}
                    }
                }
            }
            return false
        }

        private fun closeCurrent() {
            try { currentStream?.close() } catch (_: Throwable) {}
            try { currentResp?.close() } catch (_: Throwable) {}
            currentStream = null
            currentResp = null
        }

        override fun read(): Int {
            val buf = ByteArray(1)
            val n = read(buf, 0, 1)
            return if (n <= 0) -1 else (buf[0].toInt() and 0xFF)
        }

        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (closed || currentPos > finalEnd) return -1
            while (!closed && currentPos <= finalEnd) {
                val s = currentStream ?: if (openNextChunk()) currentStream else return -1
                val maxRead = min(len.toLong(), finalEnd - currentPos + 1L).toInt()
                val n = try { s!!.read(b, off, maxRead) } catch (_: Throwable) { -1 }
                if (n > 0) {
                    currentPos += n
                    return n
                }
                if (currentPos > finalEnd) return -1
                if (!openNextChunk()) return -1
            }
            return -1
        }

        override fun close() {
            closed = true
            closeCurrent()
        }
    }

    private fun getOrStartAudioDownload(pageUrl: String, resolved: CachedStream, forceRestart: Boolean = false): AudioDownloadTask {
        val key = sha1Short(pageUrl, 20)
        // Cancel other unfinished background downloads so 100% of mobile bandwidth goes to the active song
        for ((otherKey, otherTask) in audioDownloads) {
            if (otherKey != key && !otherTask.finished && !otherTask.failed) {
                otherTask.cancelled = true
                synchronized(otherTask.monitor) { otherTask.monitor.notifyAll() }
                audioDownloads.remove(otherKey, otherTask)
            }
        }
        val existing = audioDownloads[key]
        if (!forceRestart && existing != null && !existing.failed && !existing.cancelled && existing.file.exists()) {
            return existing
        }
        if (existing != null) {
            existing.cancelled = true
            synchronized(existing.monitor) { existing.monitor.notifyAll() }
            audioDownloads.remove(key, existing)
        }
        val file = File(audioCacheDir, "$key.m4a")
        val task = AudioDownloadTask(
            key = key,
            pageUrl = pageUrl,
            file = file,
            mime = resolved.mime,
            totalBytes = resolved.contentLength
        )
        audioDownloads[key] = task
        task.start(resolved)
        return task
    }

    private fun proxyOnlineStream(pageUrl: String, rangeHeader: String?, forceInitialRefresh: Boolean = false): Response {
        val chunkSize = 524_288L
        for (attempt in 0..1) {
            try {
                val doRefresh = forceInitialRefresh || attempt > 0
                val resolved = resolveOnlineStream(pageUrl, forceRefresh = doRefresh)
                val isYouTubeGoogleVideo = resolved.url.contains("googlevideo.com", ignoreCase = true)

                if (isYouTubeGoogleVideo) {
                    // Progressive disk cache for instant, glitch-free seeking (prevents 403/truncation on Range seeks)
                    val task = getOrStartAudioDownload(pageUrl, resolved, forceRestart = doRefresh)
                    // Wait briefly until totalBytes and first bytes arrive
                    val waitDeadline = System.currentTimeMillis() + 8_000L
                    var waitInterrupted = false
                    while (!waitInterrupted && !task.failed && !task.finished && (task.totalBytes <= 0L || task.downloadedBytes == 0L) && System.currentTimeMillis() < waitDeadline) {
                        synchronized(task.monitor) {
                            if (!task.failed && !task.finished && (task.totalBytes <= 0L || task.downloadedBytes == 0L)) {
                                try { task.monitor.wait(100L) } catch (_: InterruptedException) { waitInterrupted = true }
                            }
                        }
                    }

                    if (task.failed && attempt == 0) {
                        streamCache.remove(pageUrl)
                        continue
                    }

                    val total = task.totalBytes
                    if (!task.failed && total > 0L && task.file.exists()) {
                        val parsed = parseByteRange(rangeHeader, total)
                        if (parsed == null) {
                            return newFixedLengthResponse(Response.Status.RANGE_NOT_SATISFIABLE, MIME_PLAINTEXT, "").apply {
                                addHeader("Content-Range", "bytes */$total")
                                addHeader("Accept-Ranges", "bytes")
                                addHeader("Access-Control-Allow-Origin", "*")
                            }
                        }
                        val (hasRange, reqStart, finalEnd) = parsed
                        val outLen = finalEnd - reqStart + 1L
                        val ct = task.mime.substringBefore(";").trim().ifEmpty { "audio/mp4" }

                        // If already downloaded or within 1.5 MB of the download frontier, serve straight from disk cache!
                        if (task.finished || reqStart <= task.downloadedBytes + 1_572_864L) {
                            val stream = ProgressiveCachedInputStream(task, reqStart, finalEnd)
                            val status = if (hasRange) Response.Status.PARTIAL_CONTENT else Response.Status.OK
                            val resp = newFixedLengthResponse(status, ct, stream, outLen)
                            if (hasRange) {
                                resp.addHeader("Content-Range", "bytes $reqStart-$finalEnd/$total")
                            }
                            resp.addHeader("Accept-Ranges", "bytes")
                            resp.addHeader("Access-Control-Allow-Origin", "*")
                            return resp
                        }
                    }

                    // Fallback for jumping far ahead in a very long track before background cache reaches that offset
                    val knownTotal = if (total > 0L) total else resolved.contentLength
                    var reqStart = 0L
                    var reqEnd: Long? = null
                    var hasRange = false
                    if (knownTotal > 0L) {
                        val parsed = parseByteRange(rangeHeader, knownTotal)
                        if (parsed == null) {
                            return newFixedLengthResponse(Response.Status.RANGE_NOT_SATISFIABLE, MIME_PLAINTEXT, "").apply {
                                addHeader("Content-Range", "bytes */$knownTotal")
                                addHeader("Accept-Ranges", "bytes")
                                addHeader("Access-Control-Allow-Origin", "*")
                            }
                        }
                        hasRange = parsed.first
                        reqStart = parsed.second
                        reqEnd = parsed.third
                    } else if (!rangeHeader.isNullOrBlank()) {
                        val m = Regex("bytes=(\\d*)-(\\d*)").find(rangeHeader.trim())
                        if (m != null) {
                            hasRange = true
                            if (m.groupValues[1].isNotEmpty()) reqStart = m.groupValues[1].toLong()
                            if (m.groupValues[2].isNotEmpty()) reqEnd = m.groupValues[2].toLong()
                        }
                    }

                    val firstChunkEnd = when {
                        reqEnd != null -> min(reqEnd, reqStart + chunkSize - 1L)
                        knownTotal > 0 -> min(knownTotal - 1L, reqStart + chunkSize - 1L)
                        else -> reqStart + chunkSize - 1L
                    }

                    val firstReq = Request.Builder()
                        .url(resolved.url)
                        .header("User-Agent", resolved.userAgent)
                        .header("Accept-Encoding", "identity")
                        .header("Range", "bytes=$reqStart-$firstChunkEnd")
                        .build()
                    val upstream = httpClient.newCall(firstReq).execute()
                    if (!upstream.isSuccessful && attempt == 0 && upstream.code in listOf(403, 404, 410, 429)) {
                        upstream.close()
                        streamCache.remove(pageUrl)
                        continue
                    }
                    if (!upstream.isSuccessful || upstream.body == null) {
                        val code = upstream.code
                        upstream.close()
                        if (attempt == 0) {
                            streamCache.remove(pageUrl)
                            continue
                        }
                        return newFixedLengthResponse(Response.Status.INTERNAL_ERROR, MIME_PLAINTEXT, "Upstream HTTP $code")
                    }

                    val crHeader = upstream.header("Content-Range") ?: ""
                    val totalFromHeader = Regex("/(\\d+)$").find(crHeader)?.groupValues?.get(1)?.toLongOrNull() ?: -1L
                    val effectiveTotal = if (totalFromHeader > 0) totalFromHeader else knownTotal
                    val ct = (upstream.header("Content-Type") ?: resolved.mime).substringBefore(";").trim()

                    if (effectiveTotal > 0) {
                        val finalEnd = if (reqEnd != null) min(reqEnd, effectiveTotal - 1L) else (effectiveTotal - 1L)
                        val outLen = finalEnd - reqStart + 1L
                        val stream = ChunkedUpstreamInputStream(
                            pageUrl = pageUrl,
                            url = resolved.url,
                            userAgent = resolved.userAgent,
                            initialResp = upstream,
                            initialStart = reqStart,
                            finalEnd = finalEnd,
                            chunkSize = chunkSize
                        )
                        val status = if (hasRange) Response.Status.PARTIAL_CONTENT else Response.Status.OK
                        val resp = newFixedLengthResponse(status, ct, stream, outLen)
                        if (hasRange) {
                            resp.addHeader("Content-Range", "bytes $reqStart-$finalEnd/$effectiveTotal")
                        }
                        resp.addHeader("Accept-Ranges", "bytes")
                        resp.addHeader("Access-Control-Allow-Origin", "*")
                        return resp
                    } else {
                        val cl = upstream.header("Content-Length")?.toLongOrNull() ?: -1L
                        val rawStream = upstream.body!!.byteStream()
                        val stream: InputStream = object : java.io.FilterInputStream(rawStream) {
                            override fun close() {
                                try { super.close() } finally { try { upstream.close() } catch (_: Throwable) {} }
                            }
                        }
                        val status = if (upstream.code == 206) Response.Status.PARTIAL_CONTENT else Response.Status.OK
                        val resp = if (cl >= 0) newFixedLengthResponse(status, ct, stream, cl) else newChunkedResponse(status, ct, stream)
                        if (crHeader.isNotBlank()) resp.addHeader("Content-Range", crHeader)
                        resp.addHeader("Accept-Ranges", "bytes")
                        resp.addHeader("Access-Control-Allow-Origin", "*")
                        return resp
                    }
                }

                val reqBuilder = Request.Builder()
                    .url(resolved.url)
                    .header("User-Agent", resolved.userAgent)
                    .header("Accept-Encoding", "identity")
                if (!rangeHeader.isNullOrBlank()) {
                    reqBuilder.header("Range", rangeHeader)
                }
                val upstream = httpClient.newCall(reqBuilder.build()).execute()
                if (!upstream.isSuccessful && attempt == 0 && upstream.code in listOf(403, 404, 410, 429)) {
                    upstream.close()
                    streamCache.remove(pageUrl)
                    continue
                }
                val body = upstream.body ?: run {
                    upstream.close()
                    return newFixedLengthResponse(Response.Status.INTERNAL_ERROR, MIME_PLAINTEXT, "Empty stream")
                }
                val ct = (upstream.header("Content-Type") ?: resolved.mime).substringBefore(";").trim()
                val cl = upstream.header("Content-Length")?.toLongOrNull() ?: -1L
                val status = if (upstream.code == 206) Response.Status.PARTIAL_CONTENT else Response.Status.OK
                val rawStream = body.byteStream()
                val stream: InputStream = object : java.io.FilterInputStream(rawStream) {
                    override fun close() {
                        try { super.close() } finally { try { upstream.close() } catch (_: Throwable) {} }
                    }
                }
                val resp = if (cl >= 0) newFixedLengthResponse(status, ct, stream, cl) else newChunkedResponse(status, ct, stream)
                upstream.header("Content-Range")?.let { resp.addHeader("Content-Range", it) }
                resp.addHeader("Accept-Ranges", "bytes")
                resp.addHeader("Access-Control-Allow-Origin", "*")
                return resp
            } catch (_: Throwable) {
                if (attempt == 0) streamCache.remove(pageUrl)
            }
        }
        return newFixedLengthResponse(Response.Status.INTERNAL_ERROR, MIME_PLAINTEXT, "Stream unavailable")
    }

    private fun streamLocalUri(uriStr: String, rangeHeader: String?): Response {
        return try {
            val uri = Uri.parse(uriStr)
            val afd = context.contentResolver.openAssetFileDescriptor(uri, "r")
                ?: return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "File not found")
            val total = afd.length
            val mime = context.contentResolver.getType(uri) ?: "audio/mpeg"
            var start = 0L
            var end = if (total > 0) total - 1 else -1L
            var status: Response.IStatus = Response.Status.OK

            if (!rangeHeader.isNullOrBlank() && total > 0) {
                val m = Regex("bytes=(\\d*)-(\\d*)").find(rangeHeader.trim())
                if (m != null) {
                    if (m.groupValues[1].isNotEmpty()) start = m.groupValues[1].toLong()
                    if (m.groupValues[2].isNotEmpty()) end = min(m.groupValues[2].toLong(), total - 1)
                    if (start >= total) {
                        afd.close()
                        return newFixedLengthResponse(Response.Status.RANGE_NOT_SATISFIABLE, MIME_PLAINTEXT, "").apply {
                            addHeader("Content-Range", "bytes */$total")
                        }
                    }
                    status = Response.Status.PARTIAL_CONTENT
                }
            }
            val fis = afd.createInputStream()
            if (start > 0) fis.skip(start)
            val len = if (total > 0 && end >= start) end - start + 1 else -1L
            val resp = if (len >= 0) newFixedLengthResponse(status, mime, fis, len) else newChunkedResponse(status, mime, fis)
            resp.addHeader("Accept-Ranges", "bytes")
            resp.addHeader("Access-Control-Allow-Origin", "*")
            if (status == Response.Status.PARTIAL_CONTENT) {
                resp.addHeader("Content-Range", "bytes $start-$end/$total")
            }
            resp
        } catch (_: Throwable) {
            newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Cannot open local file")
        }
    }

    @Suppress("UNCHECKED_CAST")
    override fun serve(session: IHTTPSession): Response {
        val path = session.uri ?: "/"
        val method = session.method
        val params = session.parameters

        if (method == Method.HEAD) {
            if (path.startsWith("/api/stream/")) {
                val tid = path.removePrefix("/api/stream/").trim('/')
                val fallbackUrl = params["url"]?.firstOrNull() ?: ""
                val track = getTrack(tid)
                val u = if (track != null && track["isOnline"] == true) {
                    (track["url"] as? String) ?: (track["path"] as? String) ?: fallbackUrl
                } else fallbackUrl
                val key = if (u.isNotBlank()) sha1Short(u, 20) else ""
                val task = if (key.isNotBlank()) audioDownloads[key] else null
                val cached = if (u.isNotBlank()) streamCache[u] else null
                val len = when {
                    task != null && task.totalBytes > 0L -> task.totalBytes
                    cached != null && cached.contentLength > 0L -> cached.contentLength
                    else -> -1L
                }
                val ct = (task?.mime ?: cached?.mime ?: "audio/mp4").substringBefore(";").trim()
                val resp = if (len > 0L) newFixedLengthResponse(Response.Status.OK, ct, null, len)
                    else newFixedLengthResponse(Response.Status.OK, ct, null, -1L)
                resp.addHeader("Accept-Ranges", "bytes")
                resp.addHeader("Access-Control-Allow-Origin", "*")
                return resp
            }
            return newFixedLengthResponse(Response.Status.OK, "application/octet-stream", "").apply {
                addHeader("Accept-Ranges", "bytes")
                addHeader("Access-Control-Allow-Origin", "*")
            }
        }

        if (method == Method.GET) {
            when {
                path == "/api/health" -> return jsonResp(mapOf("ok" to true, "tracks" to tracks.size, "platform" to "android", "appVersion" to APP_VERSION))
                path == "/api/auth/me" -> return jsonResp(mapOf("user" to publicAccountDict(getCurrentAccount()), "hasLegacyData" to hasLegacyData()))
                path == "/api/library" -> return jsonResp(getLibraryPayload())
                path == "/api/backup/export" -> return jsonResp(exportBackupBundle())
                path == "/api/storage" -> return jsonResp(getStorageStats())
                path == "/api/popular" -> return jsonResp(getPopular())
                path == "/api/online/search" -> {
                    val q = params["q"]?.firstOrNull() ?: ""
                    return jsonResp(mapOf("tracks" to searchOnline(q)))
                }
                path == "/api/artist" -> {
                    val name = params["name"]?.firstOrNull() ?: ""
                    return jsonResp(getArtistTracks(name))
                }
                path.startsWith("/api/lyrics/") -> {
                    val tid = path.removePrefix("/api/lyrics/").trim('/')
                    val track = getTrack(tid) ?: return jsonResp(mapOf("synced" to emptyList<Any>(), "plain" to "", "source" to ""))
                    return jsonResp(fetchLyrics(track))
                }
                path.startsWith("/api/cover-colors/") -> {
                    val tid = path.removePrefix("/api/cover-colors/").trim('/')
                    val track = getTrack(tid) ?: return jsonResp(mapOf("colors" to null))
                    return jsonResp(mapOf("colors" to extractCoverColors(track)))
                }
                path.startsWith("/api/cover/") -> {
                    val tid = path.removePrefix("/api/cover/").trim('/')
                    val track = getTrack(tid) ?: return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Not found")
                    val art = fetchCoverBytes(track) ?: return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "No cover")
                    return newFixedLengthResponse(Response.Status.OK, art.second, ByteArrayInputStream(art.first), art.first.size.toLong()).apply {
                        addHeader("Cache-Control", "public, max-age=86400")
                    }
                }
                path.startsWith("/api/stream/") -> {
                    val tid = path.removePrefix("/api/stream/").trim('/')
                    val fallbackUrl = params["url"]?.firstOrNull() ?: ""
                    val forceRefresh = params["_refresh"]?.firstOrNull() == "1"
                    val range = session.headers["range"]
                    val track = getTrack(tid)
                    if (track == null) {
                        if (fallbackUrl.startsWith("http://") || fallbackUrl.startsWith("https://") || fallbackUrl.startsWith("ytsearch1:")) {
                            return proxyOnlineStream(fallbackUrl, range, forceRefresh)
                        }
                        return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Track not found")
                    }
                    if (track["isOnline"] == true) {
                        val u = (track["url"] as? String) ?: (track["path"] as? String) ?: fallbackUrl
                        return proxyOnlineStream(u, range, forceRefresh)
                    }
                    return streamLocalUri((track["path"] as? String) ?: "", range)
                }
                else -> {
                    val rel = if (path == "/" || path.isBlank()) "index.html" else path.trimStart('/')
                    return try {
                        val assetStream = context.assets.open("ui/$rel")
                        val bytes = assetStream.use { it.readBytes() }
                        newFixedLengthResponse(Response.Status.OK, guessMime(rel), ByteArrayInputStream(bytes), bytes.size.toLong()).apply {
                            addHeader("Cache-Control", "no-cache")
                        }
                    } catch (_: Throwable) {
                        newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Not found")
                    }
                }
            }
        }

        if (method == Method.POST) {
            val body = readBodyMap(session)
            try {
                when (path) {
                    "/api/auth/register" -> return jsonResp(
                        registerAccount(
                            (body["displayName"] as? String) ?: "",
                            (body["username"] as? String) ?: "",
                            (body["email"] as? String) ?: "",
                            (body["password"] as? String) ?: "",
                            (body["importLegacy"] as? Boolean) ?: true
                        )
                    )
                    "/api/auth/login" -> return jsonResp(
                        loginAccount(
                            (body["identifier"] as? String) ?: "",
                            (body["password"] as? String) ?: ""
                        )
                    )
                    "/api/auth/google" -> return jsonResp(
                        loginGoogle(
                            (body["email"] as? String) ?: "",
                            (body["displayName"] as? String) ?: "",
                            (body["avatar"] as? String) ?: "",
                            (body["importLegacy"] as? Boolean) ?: true
                        )
                    )
                    "/api/auth/logout" -> return jsonResp(logoutAccount())
                    "/api/auth/profile" -> return jsonResp(updateProfile(body))
                    "/api/auth/delete" -> return jsonResp(deleteAccount())
                    "/api/playlists/import" -> return jsonResp(
                        importPlaylist(
                            (body["source"] as? String) ?: "auto",
                            (body["url"] as? String) ?: "",
                            (body["text"] as? String) ?: "",
                            (body["name"] as? String) ?: ""
                        )
                    )
                    "/api/rescan", "/api/folders/pick" -> {
                        rescan()
                        return jsonResp(getLibraryPayload())
                    }
                    "/api/folders/remove" -> {
                        return jsonResp(getLibraryPayload())
                    }
                    "/api/cache/clear" -> {
                        lyricsCache.clear()
                        streamCache.clear()
                        audioDownloads.values.forEach { it.cancelled = true }
                        audioDownloads.clear()
                        try { audioCacheDir.listFiles()?.forEach { it.delete() } } catch (_: Throwable) {}
                        coverColorCache.clear()
                        artistCache.clear()
                        popularCache = Triple(emptyList(), "", 0L)
                        return jsonResp(getStorageStats())
                    }
                    "/api/online/save" -> {
                        val track = body["track"] as? Map<String, Any?>
                        val tid = track?.get("id") as? String
                        if (track != null && tid != null) {
                            synchronized(lock) {
                                if (onlineTracks.none { it["id"] == tid }) {
                                    onlineTracks.add(track.toMutableMap())
                                    saveState()
                                    rescan()
                                }
                            }
                        }
                        return jsonResp(getLibraryPayload())
                    }
                    "/api/history/record" -> {
                        val track = body["track"] as? Map<String, Any?>
                        val tid = track?.get("id") as? String
                        if (track != null && tid != null) {
                            synchronized(lock) {
                                if (track["isOnline"] == true && onlineTracks.none { it["id"] == tid }) {
                                    onlineTracks.add(track.toMutableMap())
                                    rescan()
                                }
                                recentIds.remove(tid)
                                recentIds.add(0, tid)
                                while (recentIds.size > 60) recentIds.removeAt(recentIds.lastIndex)
                                playCounts[tid] = (playCounts[tid] ?: 0) + 1
                                saveState()
                                return jsonResp(
                                    mapOf(
                                        "recentIds" to recentIds.toList(),
                                        "playCounts" to playCounts.toMap(),
                                        "tracks" to tracks
                                    )
                                )
                            }
                        }
                        return jsonResp(getLibraryPayload())
                    }
                    "/api/favorites/toggle" -> {
                        val tid = body["trackId"] as? String
                        val trackObj = body["track"] as? Map<String, Any?>
                        synchronized(lock) {
                            if (!tid.isNullOrBlank()) {
                                if (favorites.contains(tid)) {
                                    favorites.remove(tid)
                                } else {
                                    favorites.add(tid)
                                    val cand = trackObj ?: onlineSearchMap[tid]
                                    if (cand != null && cand["isOnline"] == true && onlineTracks.none { it["id"] == tid }) {
                                        onlineTracks.add(cand.toMutableMap())
                                        rescan()
                                    }
                                }
                                saveState()
                            }
                            return jsonResp(mapOf("favorites" to favorites.toList(), "tracks" to tracks))
                        }
                    }
                    "/api/favorites/reorder" -> {
                        val ids = (body["trackIds"] as? List<*>)?.filterIsInstance<String>()
                        synchronized(lock) {
                            if (ids != null) {
                                val existing = favorites.toSet()
                                val reordered = ids.filter { it in existing }.toMutableList()
                                for (t in favorites) if (t !in reordered) reordered.add(t)
                                favorites.clear()
                                favorites.addAll(reordered)
                                saveState()
                            }
                            return jsonResp(mapOf("favorites" to favorites.toList()))
                        }
                    }
                    "/api/playlists/create" -> {
                        val name = (body["name"] as? String)?.trim().takeUnless { it.isNullOrEmpty() } ?: "Nowa playlista"
                        val desc = ((body["description"] as? String)?.trim() ?: "").take(200)
                        val accent = ((body["accent"] as? String)?.trim() ?: "").take(32)
                        val initialIds = ((body["trackIds"] as? List<*>)?.filterIsInstance<String>() ?: emptyList()).distinct().toMutableList()
                        synchronized(lock) {
                            val pl = mutableMapOf<String, Any?>(
                                "id" to UUID.randomUUID().toString().replace("-", "").take(12),
                                "name" to name,
                                "description" to desc,
                                "accent" to accent,
                                "trackIds" to initialIds,
                                "createdAt" to (System.currentTimeMillis() / 1000L)
                            )
                            playlists.add(pl)
                            saveState()
                            return jsonResp(mapOf("playlists" to playlists, "playlist" to pl))
                        }
                    }
                    "/api/playlists/delete" -> {
                        val pid = body["playlistId"] as? String
                        synchronized(lock) {
                            playlists.removeAll { it["id"] == pid }
                            saveState()
                            return jsonResp(mapOf("playlists" to playlists))
                        }
                    }
                    "/api/playlists/rename" -> {
                        val pid = body["playlistId"] as? String
                        val name = (body["name"] as? String)?.trim()
                        synchronized(lock) {
                            if (!name.isNullOrEmpty()) {
                                playlists.firstOrNull { it["id"] == pid }?.set("name", name)
                                saveState()
                            }
                            return jsonResp(mapOf("playlists" to playlists))
                        }
                    }
                    "/api/playlists/reorder" -> {
                        val pid = body["playlistId"] as? String
                        val ids = (body["trackIds"] as? List<*>)?.filterIsInstance<String>()
                        synchronized(lock) {
                            val pl = playlists.firstOrNull { it["id"] == pid }
                            if (pl != null && ids != null) {
                                val current = (pl["trackIds"] as? List<*>)?.filterIsInstance<String>() ?: emptyList()
                                val existing = current.toSet()
                                val reordered = ids.filter { it in existing }.toMutableList()
                                for (t in current) if (t !in reordered) reordered.add(t)
                                pl["trackIds"] = reordered
                                saveState()
                            }
                            return jsonResp(mapOf("playlists" to playlists))
                        }
                    }
                    "/api/playlists/add-track" -> {
                        val pid = body["playlistId"] as? String
                        val tid = body["trackId"] as? String
                        synchronized(lock) {
                            val pl = playlists.firstOrNull { it["id"] == pid }
                            if (pl != null && !tid.isNullOrBlank()) {
                                val list = (pl["trackIds"] as? MutableList<String>)
                                    ?: ((pl["trackIds"] as? List<*>)?.filterIsInstance<String>()?.toMutableList() ?: mutableListOf()).also { pl["trackIds"] = it }
                                if (!list.contains(tid)) list.add(tid)
                                saveState()
                            }
                            return jsonResp(mapOf("playlists" to playlists))
                        }
                    }
                    "/api/playlists/remove-track" -> {
                        val pid = body["playlistId"] as? String
                        val tid = body["trackId"] as? String
                        synchronized(lock) {
                            val pl = playlists.firstOrNull { it["id"] == pid }
                            if (pl != null && !tid.isNullOrBlank()) {
                                val list = (pl["trackIds"] as? MutableList<String>)
                                    ?: ((pl["trackIds"] as? List<*>)?.filterIsInstance<String>()?.toMutableList() ?: mutableListOf()).also { pl["trackIds"] = it }
                                list.remove(tid)
                                saveState()
                            }
                            return jsonResp(mapOf("playlists" to playlists))
                        }
                    }
                    "/api/settings" -> {
                        val newSettings = body["settings"] as? Map<String, Any?>
                        synchronized(lock) {
                            if (newSettings != null) {
                                settings.putAll(newSettings)
                                saveState()
                            }
                            return jsonResp(mapOf("settings" to settings.toMap()))
                        }
                    }
                    "/api/stats/tick" -> {
                        val sec = (body["seconds"] as? Number)?.toDouble() ?: 10.0
                        val tid = body["trackId"] as? String
                        recordListeningTick(sec, tid)
                        return jsonResp(mapOf("listeningStats" to getListeningStatsPayload()))
                    }
                    "/api/online/prefetch" -> {
                        val ids = (body["trackIds"] as? List<*>)?.filterIsInstance<String>() ?: emptyList()
                        prefetchOnlineStreams(ids)
                        return jsonResp(mapOf("ok" to true))
                    }
                    "/api/backup/import" -> {
                        val data = (body["data"] as? Map<String, Any?>) ?: body
                        val merge = (body["merge"] as? Boolean) ?: true
                        return jsonResp(mapOf("ok" to true, "library" to importBackupBundle(data, merge)))
                    }
                    "/api/sync/pc" -> {
                        val url = (body["url"] as? String) ?: ""
                        return jsonResp(mapOf("ok" to true, "library" to syncFromPcUrl(url)))
                    }
                }
            } catch (exc: Exception) {
                return jsonResp(mapOf("error" to (exc.message ?: "Błąd serwera")), Response.Status.BAD_REQUEST)
            }
        }

        return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Unknown endpoint")
    }
}
