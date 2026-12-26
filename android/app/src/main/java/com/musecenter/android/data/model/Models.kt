package com.musecenter.android.data.model

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max
import kotlin.math.roundToInt

enum class PlayMode(val label: String) {
    SEQUENCE("顺序播放"),
    SHUFFLE("随机播放"),
    SINGLE_LOOP("单曲循环");

    fun next(): PlayMode = when (this) {
        SEQUENCE -> SHUFFLE
        SHUFFLE -> SINGLE_LOOP
        SINGLE_LOOP -> SEQUENCE
    }
}

enum class TransportMode(val apiValue: String, val label: String, val subtitle: String) {
    REDIRECT("redirect", "直链加速", "优先使用云盘 302 直链，节省服务器带宽"),
    PROXY("proxy", "中转播放", "由 MuseCenter 服务端稳定转发，解决外链异常")
}

enum class ThemeMode(val label: String) {
    SYSTEM("跟随系统"),
    LIGHT("晨光净界"),
    DARK("深夜净界")
}

enum class BackgroundMode(
    val id: String,
    val label: String,
    val subtitle: String,
    val badge: String? = null
) {
    SQUARE("SQUARE", "方形封面", "极简玻璃封面与实时频谱"),
    PORTRAIT("PORTRAIT", "歌手写真", "电影感纵版画幅与声波"),
    RHYTHM("RHYTHM", "炫音律动", "双色霓虹光环与环形律动"),
    STARRY("STARRY", "弥散星空", "旋转行星、轨道与流星雨"),
    AI_ART("AI_ART", "AI 画报", "氛围海报错落排版", "限免"),
    LYRICS("LYRICS", "风中信笺", "自动取色信封与拆信动效", "特色"),
    LIGHT_DISC("LIGHT_DISC", "光晕封面", "磨砂光碟与流光折射"),
    VINYL("VINYL", "炫胶唱片", "实体封套回弹抽碟体验"),
    COLOR_VINYL("COLOR_VINYL", "流彩彩胶", "封面取色泼墨半透彩胶", "上新");

    companion object {
        fun fromId(raw: String?): BackgroundMode =
            entries.firstOrNull { it.id == raw } ?: VINYL
    }
}

enum class ToastStyle {
    SUCCESS, ERROR, INFO, WARNING, LOVE, PLAY_NEXT, DOWNLOAD
}

data class ToastMessage(
    val id: Long = System.nanoTime(),
    val text: String,
    val style: ToastStyle = ToastStyle.INFO
)

data class UserProfile(
    val id: String,
    val username: String = "",
    val nickname: String,
    val role: String = "user",
    val avatarUrl: String? = null,
    val vipLevel: Int = 1,
    val isAnonymous: Boolean = false
) {
    val isAdmin: Boolean get() = role.equals("admin", ignoreCase = true)

    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("username", username)
        put("nickname", nickname)
        put("role", role)
        put("avatarUrl", avatarUrl ?: JSONObject.NULL)
        put("vipLevel", vipLevel)
        put("isAnonymous", isAnonymous)
    }

    companion object {
        fun fromJson(obj: JSONObject, isAnonymous: Boolean = false): UserProfile = UserProfile(
            id = obj.optString("id", "default-user"),
            username = obj.optString("username", ""),
            nickname = obj.optString("nickname").ifBlank { obj.optString("username", "净界听众") },
            role = obj.optString("role", "user"),
            avatarUrl = obj.optNullableString("avatarUrl"),
            vipLevel = obj.optInt("vipLevel", 1),
            isAnonymous = obj.optBoolean("isAnonymous", isAnonymous)
        )
    }
}

data class Song(
    val id: String,
    val title: String,
    val artist: String,
    val album: String,
    val genre: String? = null,
    val year: String? = null,
    val trackNumber: Int = 0,
    val duration: Int = 0,
    val coverUrl: String? = null,
    val coverSource: String? = null,
    val coverVersion: Int = 1,
    val coverState: String? = null,
    val sourceId: String? = null,
    val sourceType: String = "local",
    val isAvailable: Boolean = true,
    val codec: String? = null,
    val audioFormat: String? = null,
    val bitrate: Int = 0,
    val sampleRate: Int = 0,
    val size: Long = 0L,
    val kugouHash: String? = null,
    val kugouAlbumId: String? = null,
    val kugouAlbumAudioId: String? = null,
    val kugouQualityLabel: String? = null
) {
    val isKugouOnline: Boolean get() = !kugouHash.isNullOrBlank()
    val displayTitle: String get() = title.ifBlank { "未命名曲目" }
    val displayArtist: String get() = cleanPlaceholder(artist, "未知歌手")
    val displayAlbum: String get() = cleanPlaceholder(album, "未知专辑")

    val normalizedFormat: String
        get() {
            val raw = (audioFormat ?: codec ?: "").trim().uppercase()
            return when {
                raw.contains("FLAC") -> "FLAC"
                raw.contains("ALAC") -> "ALAC"
                raw.contains("WAV") -> "WAV"
                raw.contains("AIFF") -> "AIFF"
                raw.contains("M4A") || raw.contains("AAC") -> "AAC"
                raw.contains("OPUS") -> "OPUS"
                raw.contains("OGG") -> "OGG"
                raw.contains("WMA") -> "WMA"
                raw.contains("MP3") -> "MP3"
                raw.isNotEmpty() -> raw.take(6)
                else -> "AUDIO"
            }
        }

    val isLossless: Boolean
        get() = normalizedFormat in setOf("FLAC", "ALAC", "WAV", "AIFF")

    val qualityBadge: String
        get() = when {
            isKugouOnline && !kugouQualityLabel.isNullOrBlank() -> when {
                kugouQualityLabel.contains("蝰蛇") -> "HR"
                kugouQualityLabel.contains("Hi-Res") -> "HR"
                kugouQualityLabel.contains("FLAC") -> "SQ"
                else -> "HQ"
            }
            sampleRate >= 48000 && isLossless -> "HR"
            isLossless -> "SQ"
            else -> "HQ"
        }

    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("title", title)
        put("artist", artist)
        put("album", album)
        put("genre", genre ?: JSONObject.NULL)
        put("year", year ?: JSONObject.NULL)
        put("trackNumber", trackNumber)
        put("duration", duration)
        put("coverUrl", coverUrl ?: JSONObject.NULL)
        put("coverSource", coverSource ?: JSONObject.NULL)
        put("coverVersion", coverVersion)
        put("coverState", coverState ?: JSONObject.NULL)
        put("sourceId", sourceId ?: JSONObject.NULL)
        put("sourceType", sourceType)
        put("isAvailable", isAvailable)
        put("codec", codec ?: JSONObject.NULL)
        put("audioFormat", audioFormat ?: JSONObject.NULL)
        put("bitrate", bitrate)
        put("sampleRate", sampleRate)
        put("size", size)
    }

    companion object {
        fun fromJson(obj: JSONObject): Song = Song(
            id = obj.optString("id").ifBlank { obj.optLong("id", 0L).toString() },
            title = obj.optString("title", ""),
            artist = obj.optString("artist", ""),
            album = obj.optString("album", ""),
            genre = obj.optNullableString("genre"),
            year = obj.optNullableString("year"),
            trackNumber = obj.optInt("trackNumber", 0),
            duration = obj.optInt("duration", 0),
            coverUrl = obj.optNullableString("coverUrl"),
            coverSource = obj.optNullableString("coverSource"),
            coverVersion = obj.optInt("coverVersion", 1),
            coverState = obj.optNullableString("coverState"),
            sourceId = obj.optNullableString("sourceId"),
            sourceType = obj.optString("sourceType", "local"),
            isAvailable = obj.optBoolean("isAvailable", true),
            codec = obj.optNullableString("codec"),
            audioFormat = obj.optNullableString("audioFormat"),
            bitrate = obj.optInt("bitrate", 0),
            sampleRate = obj.optInt("sampleRate", 0),
            size = obj.optLong("size", 0L)
        )
    }
}

data class Pagination(
    val page: Int = 1,
    val pageSize: Int = 20,
    val total: Int = 0,
    val totalPages: Int = 1,
    val hasNextPage: Boolean = false
) {
    companion object {
        fun fromJson(obj: JSONObject?): Pagination {
            if (obj == null) return Pagination()
            return Pagination(
                page = obj.optInt("page", 1),
                pageSize = obj.optInt("pageSize", 20),
                total = obj.optInt("total", 0),
                totalPages = obj.optInt("totalPages", 1),
                hasNextPage = obj.optBoolean("hasNextPage", false)
            )
        }
    }
}

data class PagedList<T>(
    val list: List<T>,
    val pagination: Pagination
)

data class Playlist(
    val id: String,
    val name: String,
    val description: String = "",
    val coverUrl: String? = null,
    val coverSource: String = "auto",
    val coverSongId: String? = null,
    val creator: String = "",
    val trackCount: Int = 0,
    val order: Int = 0
) {
    companion object {
        fun fromJson(obj: JSONObject): Playlist = Playlist(
            id = obj.optString("id"),
            name = obj.optString("name", "未命名歌单"),
            description = obj.optString("description", ""),
            coverUrl = obj.optNullableString("coverUrl"),
            coverSource = obj.optString("coverSource", "auto"),
            coverSongId = obj.optNullableString("coverSongId"),
            creator = obj.optString("creator", ""),
            trackCount = obj.optInt("trackCount", 0),
            order = obj.optInt("order", 0)
        )
    }
}

data class PlaylistDetail(
    val info: Playlist,
    val tracks: List<Song>
)

data class CollectionCard(
    val id: String,
    val collectionId: String,
    val collectionType: String, // "album" | "artist"
    val title: String,
    val artist: String = "",
    val songCount: Int = 0,
    val coverUrl: String? = null,
    val description: String? = null
) {
    companion object {
        fun fromJson(obj: JSONObject): CollectionCard = CollectionCard(
            id = obj.optString("id"),
            collectionId = obj.optString("collectionId").ifBlank { obj.optString("id") },
            collectionType = obj.optString("collectionType", "album"),
            title = obj.optString("title").ifBlank { obj.optString("name", "未知合集") },
            artist = obj.optString("artist", ""),
            songCount = obj.optInt("songCount", 0),
            coverUrl = obj.optNullableString("coverUrl"),
            description = obj.optNullableString("description")
        )
    }
}

data class CollectionDetail(
    val info: CollectionCard,
    val tracks: List<Song>
)

data class HomeStats(
    val storageHealth: Int = 100,
    val libraryCount: Int = 0
)

data class CollectionSummaryEntry(
    val status: String, // "ready" | "unavailable"
    val count: Int?
)

data class CollectionSummary(
    val favorites: CollectionSummaryEntry? = null,
    val playlists: CollectionSummaryEntry? = null,
    val history: CollectionSummaryEntry? = null
)

data class SearchSuggestion(
    val type: String, // "song" | "artist"
    val label: String,
    val query: String,
    val artist: String? = null
)

data class HotSearchItem(
    val rank: Int,
    val keyword: String,
    val badge: String? = null
)

data class SearchArtistItem(
    val id: String,
    val name: String,
    val songCount: Int,
    val coverUrl: String?
)

data class SearchAlbumItem(
    val id: String,
    val name: String,
    val artist: String,
    val songCount: Int,
    val coverUrl: String?
)

data class SearchPlaylistItem(
    val id: String,
    val name: String,
    val trackCount: Int,
    val coverUrl: String?
)

data class SearchResponse(
    val songs: List<Song> = emptyList(),
    val artists: List<SearchArtistItem> = emptyList(),
    val albums: List<SearchAlbumItem> = emptyList(),
    val playlists: List<SearchPlaylistItem> = emptyList(),
    val songsPagination: Pagination = Pagination()
)

data class PlaybackTransport(
    val songId: String,
    val playbackUrl: String,
    val completeUrl: String,
    val maxCacheBytes: Long = 268435456L,
    val requestedMode: String = "redirect"
)

data class LyricLine(
    val timeSec: Double,
    val text: String
)

data class LyricsResult(
    val status: String, // "found" | "not_found" | "error"
    val trackId: String,
    val lrcContent: String?,
    val source: String?, // "Manual" | "Aggregated" | null
    val format: String, // "lrc" | "text" | "none"
    val lines: List<LyricLine> = emptyList(),
    val plainLines: List<String> = emptyList(),
    val errorMessage: String? = null
)

data class ShareResult(
    val shareId: String,
    val shareToken: String,
    val pagePath: String,
    val expiresAt: Long
)

data class MetadataEditorData(
    val song: Song,
    val coverUrl: String?,
    val coverSource: String?,
    val coverState: String?,
    val version: Int,
    val canRestore: Boolean,
    val restoreSource: String?
)

data class StorageSource(
    val id: String,
    val name: String,
    val type: String, // local, webdav, smb, ftp, sftp
    val status: String, // connected, offline, error
    val lastError: String? = null,
    val hostOrPath: String = ""
) {
    companion object {
        fun fromJson(obj: JSONObject): StorageSource {
            val cfg = obj.optJSONObject("config")
            val hostOrPath = cfg?.optString("host")?.takeIf { it.isNotBlank() }
                ?: cfg?.optString("baseUrl")?.takeIf { it.isNotBlank() }
                ?: cfg?.optString("path")?.takeIf { it.isNotBlank() }
                ?: ""
            return StorageSource(
                id = obj.optString("id"),
                name = obj.optString("name", "未命名存储源"),
                type = obj.optString("type", "local"),
                status = obj.optString("status", "offline"),
                lastError = obj.optNullableString("lastError"),
                hostOrPath = hostOrPath
            )
        }
    }
}

data class ScanStatus(
    val isScanning: Boolean = false,
    val phase: String = "",
    val phaseDetail: String = "",
    val currentSourceId: String? = null,
    val currentFile: String = "",
    val processedCount: Int = 0,
    val discoveredCount: Int = 0,
    val errors: List<String> = emptyList()
) {
    companion object {
        fun fromJson(obj: JSONObject): ScanStatus {
            val errs = obj.optJSONArray("errors")?.let { arr ->
                (0 until arr.length()).mapNotNull { arr.optString(it).takeIf { s -> s.isNotBlank() } }
            } ?: emptyList()
            return ScanStatus(
                isScanning = obj.optBoolean("isScanning", false),
                phase = obj.optString("phase", ""),
                phaseDetail = obj.optString("phaseDetail", ""),
                currentSourceId = obj.optNullableString("currentSourceId"),
                currentFile = obj.optString("currentFile", ""),
                processedCount = obj.optInt("processedCount", 0),
                discoveredCount = obj.optInt("discoveredCount", 0),
                errors = errs
            )
        }
    }
}

data class UploadHistoryItem(
    val id: String,
    val kind: String,
    val status: String,
    val filename: String,
    val fileSize: Long,
    val error: String?,
    val createdAt: String?
)

data class OfflineDownloadTask(
    val song: Song,
    val status: DownloadStatus,
    val progress: Float = 0f, // 0..1
    val bytesDownloaded: Long = 0L,
    val totalBytes: Long = 0L,
    val localPath: String? = null,
    val error: String? = null,
    val updatedAt: Long = System.currentTimeMillis()
)

// --- Kugou Online Search & Cloud Transfer + Metadata Scraper Models ---

data class KugouSongItem(
    val hash: String,
    val albumId: String? = null,
    val albumAudioId: String? = null,
    val title: String,
    val artist: String,
    val album: String = "",
    val duration: Int = 0,
    val year: String? = null,
    val coverUrl: String? = null,
    val coverUrlHd: String? = null,
    val availableQualities: List<String> = emptyList(),
    val bestQuality: String = "viper_clear",
    val bestQualityLabel: String = "蝰蛇超清",
    val flacSize: Long = 0L,
    val highSize: Long = 0L
) {
    fun toSong(): Song = Song(
        id = "kg_${hash}",
        title = title,
        artist = artist,
        album = album,
        year = year,
        duration = duration,
        coverUrl = coverUrlHd ?: coverUrl,
        sourceType = "kugou",
        codec = if (bestQuality in setOf("viper_clear", "high", "flac")) "flac" else "mp3",
        audioFormat = if (bestQuality in setOf("viper_clear", "high", "flac")) "FLAC" else "MP3",
        size = if (highSize > 0L) highSize else flacSize,
        kugouHash = hash,
        kugouAlbumId = albumId,
        kugouAlbumAudioId = albumAudioId,
        kugouQualityLabel = bestQualityLabel
    )

    companion object {
        fun fromJson(obj: JSONObject): KugouSongItem {
            val quals = obj.optJSONArray("availableQualities")?.let { arr ->
                (0 until arr.length()).mapNotNull { arr.optString(it).takeIf { s -> s.isNotBlank() } }
            }.orEmpty()
            val sizes = obj.optJSONObject("sizes")
            return KugouSongItem(
                hash = obj.optString("hash"),
                albumId = obj.optNullableString("albumId"),
                albumAudioId = obj.optNullableString("albumAudioId"),
                title = obj.optString("title", "未命名歌曲"),
                artist = obj.optString("artist", "未知歌手"),
                album = obj.optString("album", ""),
                duration = obj.optInt("duration", 0),
                year = obj.optNullableString("year"),
                coverUrl = obj.optNullableString("coverUrl"),
                coverUrlHd = obj.optNullableString("coverUrlHd"),
                availableQualities = quals,
                bestQuality = obj.optString("bestQuality", "viper_clear"),
                bestQualityLabel = obj.optString("bestQualityLabel", "蝰蛇超清"),
                flacSize = sizes?.optLong("flac", 0L) ?: 0L,
                highSize = sizes?.optLong("high", 0L) ?: 0L
            )
        }
    }
}

data class KugouTransferItem(
    val id: String,
    val status: String, // queued | downloading | tagging | uploading | completed | failed
    val progress: Int = 0,
    val stageMessage: String = "",
    val title: String = "",
    val artist: String = "",
    val album: String = "",
    val coverUrl: String? = null,
    val requestedQuality: String = "viper_clear",
    val resolvedQuality: String? = null,
    val resolvedExt: String? = null,
    val fileSize: Long = 0L,
    val sourceName: String = "",
    val targetPath: String = "/",
    val songId: String? = null,
    val error: String? = null
) {
    val isActive: Boolean get() = status in setOf("queued", "downloading", "tagging", "uploading")

    companion object {
        fun fromJson(obj: JSONObject): KugouTransferItem = KugouTransferItem(
            id = obj.optString("id"),
            status = obj.optString("status", "queued"),
            progress = obj.optInt("progress", 0),
            stageMessage = obj.optString("stageMessage", ""),
            title = obj.optString("title", ""),
            artist = obj.optString("artist", ""),
            album = obj.optString("album", ""),
            coverUrl = obj.optNullableString("coverUrl"),
            requestedQuality = obj.optString("requestedQuality", "viper_clear"),
            resolvedQuality = obj.optNullableString("resolvedQuality"),
            resolvedExt = obj.optNullableString("resolvedExt"),
            fileSize = obj.optLong("fileSize", 0L),
            sourceName = obj.optString("sourceName", ""),
            targetPath = obj.optString("targetPath", "/"),
            songId = obj.optNullableString("songId"),
            error = obj.optNullableString("error")
        )
    }
}

data class ScrapeDirectoryItem(
    val sourceId: String,
    val sourceName: String,
    val path: String,
    val songCount: Int,
    val missingMetaCount: Int
) {
    companion object {
        fun fromJson(obj: JSONObject): ScrapeDirectoryItem = ScrapeDirectoryItem(
            sourceId = obj.optString("sourceId"),
            sourceName = obj.optString("sourceName", ""),
            path = obj.optString("path", "/"),
            songCount = obj.optInt("songCount", 0),
            missingMetaCount = obj.optInt("missingMetaCount", 0)
        )
    }
}

data class ScrapeStateInfo(
    val isScraping: Boolean = false,
    val mode: String = "fill_missing",
    val targetPath: String? = null,
    val currentSongTitle: String = "",
    val totalCount: Int = 0,
    val processedCount: Int = 0,
    val updatedCount: Int = 0,
    val skippedCount: Int = 0,
    val failedCount: Int = 0
) {
    companion object {
        fun fromJson(obj: JSONObject): ScrapeStateInfo = ScrapeStateInfo(
            isScraping = obj.optBoolean("isScraping", false),
            mode = obj.optString("mode", "fill_missing"),
            targetPath = obj.optNullableString("targetPath"),
            currentSongTitle = obj.optString("currentSongTitle", ""),
            totalCount = obj.optInt("totalCount", 0),
            processedCount = obj.optInt("processedCount", 0),
            updatedCount = obj.optInt("updatedCount", 0),
            skippedCount = obj.optInt("skippedCount", 0),
            failedCount = obj.optInt("failedCount", 0)
        )
    }
}

data class ScrapeSingleResult(
    val status: String, // preview | updated | skipped | not_found
    val query: String = "",
    val matchedTitle: String? = null,
    val matchedArtist: String? = null,
    val matchedAlbum: String? = null,
    val matchedYear: String? = null,
    val matchScore: Double = 0.0,
    val previewCoverUrl: String? = null,
    val changedFields: List<String> = emptyList(),
    val coverUpdated: Boolean = false,
    val lyricsUpdated: Boolean = false,
    val song: Song? = null
)

enum class DownloadStatus {
    DOWNLOADING, COMPLETED, FAILED
}

sealed class SleepTimerState {
    data object Off : SleepTimerState()
    data class Countdown(val remainingMs: Long, val isFading: Boolean) : SleepTimerState()
    data class EndOfTrack(val remainingMs: Long, val isFading: Boolean) : SleepTimerState()

    val isActive: Boolean get() = this !is Off
    val isFadingOut: Boolean
        get() = when (this) {
            is Countdown -> isFading
            is EndOfTrack -> isFading
            Off -> false
        }

    fun compactLabel(): String = when (this) {
        Off -> ""
        is EndOfTrack -> "播完本首"
        is Countdown -> formatDuration((remainingMs / 1000L).toInt().coerceAtLeast(0))
    }
}

// --- JSON & Formatting Utilities ---

fun JSONObject.optNullableString(key: String): String? {
    if (!has(key) || isNull(key)) return null
    val value = optString(key, "").trim()
    return value.takeIf { it.isNotEmpty() && !it.equals("null", ignoreCase = true) }
}

fun JSONArray.toSongList(): List<Song> =
    (0 until length()).mapNotNull { idx ->
        optJSONObject(idx)?.let { Song.fromJson(it) }
    }

fun cleanPlaceholder(raw: String?, fallback: String): String {
    val trimmed = raw?.trim().orEmpty()
    if (trimmed.isEmpty()) return fallback
    val lower = trimmed.lowercase()
    return if (lower == "unknown artist" || lower == "unkown artist" ||
        lower == "unknown album" || lower == "unkown album" ||
        lower == "unknown" || lower == "unkown"
    ) fallback else trimmed
}

fun formatDuration(seconds: Int): String {
    val safe = max(0, seconds)
    val mins = safe / 60
    val secs = safe % 60
    return "%02d:%02d".format(mins, secs)
}

fun formatDurationMs(ms: Long): String =
    formatDuration((ms / 1000L).toInt())

fun formatFileSize(bytes: Long): String {
    if (bytes <= 0L) return "--"
    val kb = bytes / 1024.0
    if (kb < 1024.0) return "${kb.roundToInt()} KB"
    val mb = kb / 1024.0
    if (mb < 1024.0) return String.format("%.1f MB", mb)
    return String.format("%.2f GB", mb / 1024.0)
}

// --- LRC Lyrics Parser (MuseCenter standard: multi-timestamp support, 0.25s anticipation) ---

private val LRC_TAG_REGEX = Regex("""\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?]""")

fun parseLrc(raw: String): List<LyricLine> {
    if (raw.isBlank()) return emptyList()
    val result = mutableListOf<LyricLine>()
    raw.lineSequence().forEach { line ->
        val matches = LRC_TAG_REGEX.findAll(line).toList()
        if (matches.isEmpty()) return@forEach
        val text = line.replace(LRC_TAG_REGEX, "").trim()
        if (text.isEmpty()) return@forEach
        for (m in matches) {
            val min = m.groupValues[1].toIntOrNull() ?: continue
            val sec = m.groupValues[2].toIntOrNull() ?: continue
            val fracStr = m.groupValues[3]
            val frac = when (fracStr.length) {
                0 -> 0.0
                1 -> (fracStr.toDoubleOrNull() ?: 0.0) / 10.0
                2 -> (fracStr.toDoubleOrNull() ?: 0.0) / 100.0
                else -> (fracStr.take(3).toDoubleOrNull() ?: 0.0) / 1000.0
            }
            result += LyricLine(min * 60.0 + sec + frac, text)
        }
    }
    return result.sortedBy { it.timeSec }
}

fun activeLyricIndex(lines: List<LyricLine>, currentSec: Double, anticipationSec: Double = 0.25): Int {
    if (lines.isEmpty()) return -1
    val target = currentSec + anticipationSec
    var lo = 0
    var hi = lines.lastIndex
    var ans = -1
    while (lo <= hi) {
        val mid = (lo + hi) ushr 1
        if (lines[mid].timeSec <= target) {
            ans = mid
            lo = mid + 1
        } else {
            hi = mid - 1
        }
    }
    return ans
}
