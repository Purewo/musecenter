package com.musecenter.android.data.network

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.Stable
import com.musecenter.android.data.model.*
import com.musecenter.android.data.preferences.AppPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit

class ApiException(
    val bizCode: Int,
    override val message: String,
    val httpStatus: Int = 200
) : IOException(message)

@Stable
class MuseApiClient(
    val okHttpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()
) {
    @Volatile
    var baseUrl: String = ""
        private set

    @Volatile
    var authToken: String? = null
        private set

    /**
     * Same-origin authenticated OkHttpClient for Coil image loading:
     * Automatically attaches `Authorization: Bearer <token>` ONLY to our MuseCenter backend's
     * `/api/` routes (such as `/api/kugou/media/<token>`), never leaking credentials to third-party hosts.
     */
    val imageOkHttpClient: OkHttpClient by lazy {
        okHttpClient.newBuilder()
            .addInterceptor { chain ->
                val req = chain.request()
                val token = authToken
                val serverHost = baseUrl.toHttpUrlOrNull()?.host
                val isSameBackendApi = !token.isNullOrBlank() &&
                    !serverHost.isNullOrBlank() &&
                    req.url.host.equals(serverHost, ignoreCase = true) &&
                    req.url.encodedPath.startsWith("/api/") &&
                    req.header("Authorization").isNullOrBlank()
                val outReq = if (isSameBackendApi) {
                    req.newBuilder().header("Authorization", "Bearer $token").build()
                } else req
                chain.proceed(outReq)
            }
            .build()
    }

    private val noRedirectClient: OkHttpClient by lazy {
        okHttpClient.newBuilder()
            .followRedirects(false)
            .followSslRedirects(false)
            .build()
    }

    /**
     * Resolves a protected backend KuGou audio route (`/api/kugou/media/<token>`) via a lightweight
     * authenticated `X-Muse-Redirect: 1` handshake into a direct KuGou CDN URL (HTTP 302 Location),
     * ensuring heavy audio/MKV streams bypass server proxy bandwidth and never leak JWT to CDN hosts.
     */
    private suspend fun resolveKugouAudioDirectUrl(rawUrl: String?): String? = withContext(Dispatchers.IO) {
        val full = resolveUrl(rawUrl) ?: return@withContext null
        val isProtectedMedia = rawUrl?.trim()?.startsWith("/api/kugou/media/") == true ||
            full.contains("/api/kugou/media/")
        if (!isProtectedMedia) return@withContext full

        val req = Request.Builder()
            .url(full)
            .get()
            .header("X-Muse-Redirect", "1")
            .apply { authToken?.let { header("Authorization", "Bearer $it") } }
            .build()
        runCatching {
            noRedirectClient.newCall(req).execute().use { resp ->
                if (resp.code in 301..308) {
                    resp.header("Location")?.trim()?.takeIf {
                        it.startsWith("http://", ignoreCase = true) || it.startsWith("https://", ignoreCase = true)
                    }
                } else null
            }
        }.getOrNull() ?: full
    }

    private val _authExpired = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    val authExpired: SharedFlow<Unit> = _authExpired.asSharedFlow()

    fun configure(serverUrl: String, token: String?) {
        baseUrl = AppPreferences.normalizeServerUrl(serverUrl)
        authToken = token?.takeIf { it.isNotBlank() }
    }

    fun resolveUrl(relativeOrAbsolute: String?): String? {
        val raw = relativeOrAbsolute?.trim().orEmpty()
        if (raw.isEmpty()) return null
        if (raw.startsWith("http://", ignoreCase = true) || raw.startsWith("https://", ignoreCase = true)) {
            return raw
        }
        val root = baseUrl
        if (root.isEmpty()) return null
        return if (raw.startsWith("/")) "$root$raw" else "$root/$raw"
    }

    /**
     * Builds a clean /api/player/stream URL adhering strictly to backend's allowed query keys:
     * {id, mode, request, complete}. Never appends unknown query params.
     */
    fun buildDirectStreamUrl(
        songId: String,
        mode: TransportMode,
        complete: Boolean = false
    ): String {
        val nonce = UUID.randomUUID().toString().replace("-", "").take(16)
        val url = "$baseUrl/api/player/stream".toHttpUrlOrNull()
            ?.newBuilder()
            ?.addQueryParameter("id", songId)
            ?.addQueryParameter("mode", mode.apiValue)
            ?.addQueryParameter("request", nonce)
            ?.apply { if (complete) addQueryParameter("complete", "1") }
            ?.build()
            ?.toString()
        return url ?: "$baseUrl/api/player/stream?id=$songId&mode=${mode.apiValue}&request=$nonce"
    }

    // --- Core Envelope Request Executor ---

    private suspend fun executeJson(
        method: String,
        path: String,
        query: Map<String, String?> = emptyMap(),
        jsonBody: JSONObject? = null,
        multipartBody: MultipartBody? = null,
        overrideBaseUrl: String? = null,
        includeAuth: Boolean = true
    ): JSONObject = withContext(Dispatchers.IO) {
        val targetBase = (overrideBaseUrl?.let { AppPreferences.normalizeServerUrl(it) } ?: baseUrl)
        if (targetBase.isBlank()) {
            throw ApiException(40000, "请先配置 MuseCenter 服务器地址")
        }
        val urlBuilder = "$targetBase$path".toHttpUrlOrNull()?.newBuilder()
            ?: throw ApiException(40000, "无效的服务器地址: $targetBase")
        query.forEach { (k, v) ->
            if (v != null) urlBuilder.addQueryParameter(k, v)
        }

        val reqBuilder = Request.Builder()
            .url(urlBuilder.build())
            .header("Accept", "application/json")
        if (includeAuth) {
            authToken?.let { reqBuilder.header("Authorization", "Bearer $it") }
        }

        val body = when {
            multipartBody != null -> multipartBody
            jsonBody != null -> jsonBody.toString().toRequestBody("application/json; charset=utf-8".toMediaType())
            method == "POST" || method == "PUT" || method == "PATCH" ->
                "{}".toRequestBody("application/json; charset=utf-8".toMediaType())
            else -> null
        }

        when (method) {
            "GET" -> reqBuilder.get()
            "DELETE" -> if (body != null) reqBuilder.delete(body) else reqBuilder.delete()
            "POST" -> reqBuilder.post(body!!)
            "PUT" -> reqBuilder.put(body!!)
            "PATCH" -> reqBuilder.patch(body!!)
            else -> reqBuilder.method(method, body)
        }

        val response = okHttpClient.newCall(reqBuilder.build()).execute()
        response.use { res ->
            val raw = res.body?.string().orEmpty()
            val parsed = runCatching { JSONObject(raw) }.getOrNull()
            if (parsed == null) {
                if (res.code == 401) _authExpired.tryEmit(Unit)
                throw ApiException(res.code, "服务器响应异常 (HTTP ${res.code})", res.code)
            }
            val code = parsed.optInt("code", if (res.isSuccessful) 20000 else res.code)
            val message = parsed.optString("message").ifBlank { "请求失败 ($code)" }
            if (code == 41001 || res.code == 401) {
                if (includeAuth && authToken != null) {
                    _authExpired.tryEmit(Unit)
                }
                throw ApiException(41001, message, res.code)
            }
            if (!res.isSuccessful || code != 20000) {
                throw ApiException(code, message, res.code)
            }
            parsed
        }
    }

    // --- Health ---

    suspend fun checkHealth(serverUrl: String): Long {
        val start = System.nanoTime()
        executeJson("GET", "/api/health", overrideBaseUrl = serverUrl, includeAuth = false)
        return (System.nanoTime() - start) / 1_000_000L
    }

    // --- Auth ---

    suspend fun login(username: String, password: String): Pair<String, UserProfile> {
        val res = executeJson(
            "POST",
            "/api/auth/login",
            jsonBody = JSONObject().apply {
                put("username", username.trim())
                put("password", password)
            },
            includeAuth = false
        )
        val data = res.getJSONObject("data")
        val token = data.getString("token")
        val user = UserProfile.fromJson(data.getJSONObject("user"))
        return token to user
    }

    suspend fun register(username: String, password: String, nickname: String?): Pair<String, UserProfile> {
        val res = executeJson(
            "POST",
            "/api/auth/register",
            jsonBody = JSONObject().apply {
                put("username", username.trim())
                put("password", password)
                if (!nickname.isNullOrBlank()) put("nickname", nickname.trim())
            },
            includeAuth = false
        )
        val data = res.getJSONObject("data")
        return data.getString("token") to UserProfile.fromJson(data.getJSONObject("user"))
    }

    suspend fun logout() {
        runCatching { executeJson("POST", "/api/auth/logout") }
    }

    suspend fun getMe(): UserProfile {
        val res = executeJson("GET", "/api/auth/me")
        val data = res.getJSONObject("data")
        return UserProfile.fromJson(data.getJSONObject("user"))
    }

    suspend fun changePassword(oldPassword: String, newPassword: String) {
        executeJson(
            "POST",
            "/api/auth/change-password",
            jsonBody = JSONObject().apply {
                put("oldPassword", oldPassword)
                put("newPassword", newPassword)
            }
        )
    }

    suspend fun updateProfile(nickname: String): UserProfile {
        val res = executeJson(
            "PUT",
            "/api/user/profile",
            jsonBody = JSONObject().apply {
                put("nickname", nickname.trim())
            }
        )
        val data = res.getJSONObject("data")
        val userObj = data.optJSONObject("user") ?: data
        return UserProfile.fromJson(userObj)
    }

    suspend fun uploadAvatar(bytes: ByteArray, fileName: String = "avatar.jpg", mimeType: String = "image/jpeg"): UserProfile {
        val multipart = MultipartBody.Builder()
            .setType(MultipartBody.FORM)
            .addFormDataPart(
                "file",
                fileName,
                bytes.toRequestBody(mimeType.toMediaType())
            )
            .build()
        val res = executeJson(
            "POST",
            "/api/user/avatar",
            multipartBody = multipart
        )
        val data = res.getJSONObject("data")
        val userObj = data.optJSONObject("user") ?: data
        return UserProfile.fromJson(userObj)
    }

    // --- Home ---

    suspend fun getHomeStats(): HomeStats {
        val res = executeJson("GET", "/api/home/stats")
        val data = res.optJSONObject("data") ?: return HomeStats()
        return HomeStats(
            storageHealth = data.optInt("storageHealth", 100),
            libraryCount = data.optInt("libraryCount", 0)
        )
    }

    suspend fun getNewArrivals(limit: Int = 20): List<Song> {
        val res = executeJson("GET", "/api/home/new", query = mapOf("limit" to limit.coerceIn(1, 50).toString()))
        val data = res.optJSONObject("data") ?: return emptyList()
        return data.optJSONArray("list")?.toSongList().orEmpty()
    }

    // --- Library ---

    suspend fun getSongs(
        page: Int = 1,
        pageSize: Int = 40,
        sourceId: String? = null,
        query: String? = null
    ): PagedList<Song> {
        val res = executeJson(
            "GET",
            "/api/library/songs",
            query = buildMap {
                put("page", page.toString())
                put("pageSize", pageSize.toString())
                if (!sourceId.isNullOrBlank()) put("sourceId", sourceId)
                if (!query.isNullOrBlank()) put("q", query.trim())
            }
        )
        val data = res.getJSONObject("data")
        return PagedList(
            list = data.optJSONArray("list")?.toSongList().orEmpty(),
            pagination = Pagination.fromJson(data.optJSONObject("pagination"))
        )
    }

    suspend fun getSong(songId: String): Song {
        val res = executeJson("GET", "/api/library/songs/$songId")
        return Song.fromJson(res.getJSONObject("data"))
    }

    suspend fun getScanStatus(): ScanStatus {
        val res = executeJson("GET", "/api/library/status")
        return ScanStatus.fromJson(res.getJSONObject("data"))
    }

    suspend fun triggerScan(targetSourceId: String? = null) {
        val body = JSONObject().apply {
            if (!targetSourceId.isNullOrBlank()) put("targetSourceId", targetSourceId)
        }
        executeJson("POST", "/api/library/actions/scan", jsonBody = body)
    }

    suspend fun stopScan() {
        executeJson("POST", "/api/library/actions/scan/stop")
    }

    suspend fun getUploadHistory(page: Int = 1, pageSize: Int = 30): List<UploadHistoryItem> {
        val res = executeJson(
            "GET",
            "/api/library/uploads",
            query = mapOf("page" to page.toString(), "pageSize" to pageSize.toString())
        )
        val items = res.optJSONObject("data")?.optJSONArray("items") ?: return emptyList()
        return (0 until items.length()).mapNotNull { i ->
            val o = items.optJSONObject(i) ?: return@mapNotNull null
            UploadHistoryItem(
                id = o.optString("id"),
                kind = o.optString("kind", "song"),
                status = o.optString("status", "success"),
                filename = o.optString("filename", ""),
                fileSize = o.optLong("fileSize", 0L),
                error = o.optNullableString("error"),
                createdAt = o.optNullableString("createdAt")
            )
        }
    }

    // --- Albums & Artists ---

    suspend fun getAlbums(page: Int = 1, pageSize: Int = 40): PagedList<CollectionCard> {
        val res = executeJson(
            "GET",
            "/api/albums/",
            query = mapOf("page" to page.toString(), "pageSize" to pageSize.toString())
        )
        val data = res.getJSONObject("data")
        val arr = data.optJSONArray("list")
        val list = if (arr != null) {
            (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.let(CollectionCard::fromJson) }
        } else emptyList()
        return PagedList(list, Pagination.fromJson(data.optJSONObject("pagination")))
    }

    suspend fun getArtists(page: Int = 1, pageSize: Int = 40): PagedList<CollectionCard> {
        // Verified backend quirk: /api/albums/featured returns Artists collection list
        val res = executeJson(
            "GET",
            "/api/albums/featured",
            query = mapOf("page" to page.toString(), "pageSize" to pageSize.toString())
        )
        val data = res.getJSONObject("data")
        val arr = data.optJSONArray("list")
        val list = if (arr != null) {
            (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.let(CollectionCard::fromJson) }
        } else emptyList()
        return PagedList(list, Pagination.fromJson(data.optJSONObject("pagination")))
    }

    suspend fun getCollectionDetail(collectionId: String): CollectionDetail {
        val res = executeJson("GET", "/api/albums/by-id/$collectionId")
        val data = res.getJSONObject("data")
        return CollectionDetail(
            info = CollectionCard.fromJson(data.getJSONObject("info")),
            tracks = data.optJSONArray("tracks")?.toSongList().orEmpty()
        )
    }

    // --- User Collections, Favorites, History & Play Events ---

    suspend fun getCollectionSummary(): CollectionSummary {
        val res = executeJson("GET", "/api/user/collection-summary")
        val cols = res.optJSONObject("data")?.optJSONObject("collections") ?: return CollectionSummary()
        fun parse(key: String): CollectionSummaryEntry? {
            val o = cols.optJSONObject(key) ?: return null
            val cnt = if (o.isNull("count")) null else o.optInt("count")
            return CollectionSummaryEntry(o.optString("status", "unavailable"), cnt)
        }
        return CollectionSummary(
            favorites = parse("favorites"),
            playlists = parse("playlists"),
            history = parse("history")
        )
    }

    suspend fun getFavorites(page: Int = 1, pageSize: Int = 200): PagedList<Song> {
        val res = executeJson(
            "GET",
            "/api/user/favorites",
            query = mapOf("page" to page.toString(), "pageSize" to pageSize.coerceIn(1, 200).toString())
        )
        val data = res.getJSONObject("data")
        return PagedList(
            list = data.optJSONArray("list")?.toSongList().orEmpty(),
            pagination = Pagination.fromJson(data.optJSONObject("pagination"))
        )
    }

    suspend fun toggleFavorite(songId: String): Boolean {
        val res = executeJson(
            "POST",
            "/api/player/interactions/favorite",
            jsonBody = JSONObject().put("id", songId)
        )
        return res.getJSONObject("data").optBoolean("isFavorite", false)
    }

    suspend fun getPlayHistory(page: Int = 1, pageSize: Int = 40): PagedList<Song> {
        val res = executeJson(
            "GET",
            "/api/user/history",
            query = mapOf("page" to page.toString(), "pageSize" to pageSize.coerceIn(1, 200).toString())
        )
        val data = res.getJSONObject("data")
        return PagedList(
            list = data.optJSONArray("list")?.toSongList().orEmpty(),
            pagination = Pagination.fromJson(data.optJSONObject("pagination"))
        )
    }

    suspend fun reportPlayEvent(songId: String, eventId: String, listenedSeconds: Double) {
        executeJson(
            "POST",
            "/api/user/play-events",
            jsonBody = JSONObject().apply {
                put("songId", songId)
                put("eventId", eventId)
                put("listenedSeconds", listenedSeconds)
            }
        )
    }

    // --- Search ---

    suspend fun search(
        query: String,
        artist: String? = null,
        page: Int = 1,
        pageSize: Int = 20
    ): SearchResponse {
        val res = executeJson(
            "GET",
            "/api/search/",
            query = buildMap {
                put("q", query.trim())
                if (!artist.isNullOrBlank()) put("artist", artist.trim())
                put("page", page.toString())
                put("pageSize", pageSize.coerceIn(1, 100).toString())
            }
        )
        val data = res.getJSONObject("data")
        val songs = data.optJSONArray("songs")?.toSongList().orEmpty()
        val artists = data.optJSONArray("artists")?.let { arr ->
            (0 until arr.length()).mapNotNull { i ->
                val o = arr.optJSONObject(i) ?: return@mapNotNull null
                SearchArtistItem(
                    id = o.optString("id"),
                    name = o.optString("name"),
                    songCount = o.optInt("songCount", 0),
                    coverUrl = o.optNullableString("coverUrl")
                )
            }
        }.orEmpty()
        val albums = data.optJSONArray("albums")?.let { arr ->
            (0 until arr.length()).mapNotNull { i ->
                val o = arr.optJSONObject(i) ?: return@mapNotNull null
                SearchAlbumItem(
                    id = o.optString("id"),
                    name = o.optString("name"),
                    artist = o.optString("artist", ""),
                    songCount = o.optInt("songCount", 0),
                    coverUrl = o.optNullableString("coverUrl")
                )
            }
        }.orEmpty()
        val playlists = data.optJSONArray("playlists")?.let { arr ->
            (0 until arr.length()).mapNotNull { i ->
                val o = arr.optJSONObject(i) ?: return@mapNotNull null
                SearchPlaylistItem(
                    id = o.optString("id"),
                    name = o.optString("name"),
                    trackCount = o.optInt("trackCount", 0),
                    coverUrl = o.optNullableString("coverUrl")
                )
            }
        }.orEmpty()
        val songsPage = Pagination.fromJson(data.optJSONObject("pagination")?.optJSONObject("songs"))
        return SearchResponse(songs, artists, albums, playlists, songsPage)
    }

    suspend fun getSearchSuggestions(query: String): List<SearchSuggestion> {
        if (query.isBlank()) return emptyList()
        val res = executeJson("GET", "/api/search/suggest", query = mapOf("q" to query.trim()))
        val arr = res.optJSONObject("data")?.optJSONArray("suggestions") ?: return emptyList()
        return (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val target = o.optJSONObject("target")
            SearchSuggestion(
                type = o.optString("type", "song"),
                label = o.optString("label"),
                query = target?.optString("q").orEmpty().ifBlank { o.optString("label") },
                artist = target?.optNullableString("artist")
            )
        }
    }

    suspend fun getHotSearch(): List<HotSearchItem> {
        val res = executeJson("GET", "/api/search/hot")
        val arr = res.optJSONArray("data") ?: return emptyList()
        return (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            HotSearchItem(
                rank = o.optInt("rank", i + 1),
                keyword = o.optString("keyword"),
                badge = o.optNullableString("badge")
            )
        }
    }

    suspend fun getSearchHistory(): List<String> {
        val res = executeJson("GET", "/api/user/search-history")
        val arr = res.optJSONObject("data")?.optJSONArray("list") ?: return emptyList()
        return (0 until arr.length()).mapNotNull { arr.optString(it).takeIf { s -> s.isNotBlank() } }
    }

    suspend fun addSearchHistory(keyword: String): List<String> {
        val res = executeJson(
            "POST",
            "/api/user/search-history",
            jsonBody = JSONObject().put("keyword", keyword.trim())
        )
        val arr = res.optJSONObject("data")?.optJSONArray("list") ?: return emptyList()
        return (0 until arr.length()).mapNotNull { arr.optString(it).takeIf { s -> s.isNotBlank() } }
    }

    suspend fun clearSearchHistory() {
        executeJson("DELETE", "/api/user/search-history")
    }

    // --- Playlists ---

    suspend fun getPlaylists(): List<Playlist> {
        val res = executeJson("GET", "/api/playlists/")
        val arr = res.optJSONArray("data") ?: return emptyList()
        return (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.let(Playlist::fromJson) }
    }

    suspend fun getPlaylistDetail(playlistId: String): PlaylistDetail {
        val res = executeJson("GET", "/api/playlists/$playlistId")
        val data = res.getJSONObject("data")
        return PlaylistDetail(
            info = Playlist.fromJson(data.getJSONObject("info")),
            tracks = data.optJSONArray("tracks")?.toSongList().orEmpty()
        )
    }

    suspend fun createPlaylist(name: String, description: String = ""): Playlist {
        val res = executeJson(
            "POST",
            "/api/playlists/",
            jsonBody = JSONObject().apply {
                put("name", name.trim())
                if (description.isNotBlank()) put("description", description.trim())
            }
        )
        val data = res.getJSONObject("data")
        return Playlist(
            id = data.getString("id"),
            name = data.getString("name"),
            description = description.trim()
        )
    }

    suspend fun updatePlaylist(
        playlistId: String,
        name: String? = null,
        description: String? = null,
        coverSource: String? = null,
        coverSongId: String? = null
    ): Playlist {
        val body = JSONObject().apply {
            if (name != null) put("name", name.trim())
            if (description != null) put("description", description.trim())
            if (coverSource != null) put("coverSource", coverSource)
            if (coverSongId != null) put("coverSongId", coverSongId)
        }
        val res = executeJson("PUT", "/api/playlists/$playlistId", jsonBody = body)
        return Playlist.fromJson(res.getJSONObject("data"))
    }

    suspend fun deletePlaylist(playlistId: String) {
        executeJson("DELETE", "/api/playlists/$playlistId")
    }

    suspend fun reorderPlaylists(playlistIds: List<String>) {
        executeJson(
            "POST",
            "/api/playlists/actions/reorder",
            jsonBody = JSONObject().put("ids", JSONArray(playlistIds))
        )
    }

    suspend fun addTracksToPlaylist(playlistId: String, songIds: List<String>) {
        executeJson(
            "POST",
            "/api/playlists/$playlistId/tracks",
            jsonBody = JSONObject().put("ids", JSONArray(songIds))
        )
    }

    suspend fun removeTracksFromPlaylist(playlistId: String, songIds: List<String>) {
        executeJson(
            "POST",
            "/api/playlists/$playlistId/tracks/remove",
            jsonBody = JSONObject().put("ids", JSONArray(songIds))
        )
    }

    // --- Player Transport ---

    suspend fun getPlaybackTransport(songId: String, mode: TransportMode): PlaybackTransport {
        val res = executeJson(
            "GET",
            "/api/player/transport",
            query = mapOf("id" to songId, "mode" to mode.apiValue),
            includeAuth = false
        )
        val data = res.getJSONObject("data")
        return PlaybackTransport(
            songId = data.optString("songId", songId),
            playbackUrl = resolveUrl(data.getString("playbackUrl"))
                ?: buildDirectStreamUrl(songId, mode, false),
            completeUrl = resolveUrl(data.getString("completeUrl"))
                ?: buildDirectStreamUrl(songId, TransportMode.PROXY, true),
            maxCacheBytes = data.optLong("maxCacheBytes", 268435456L),
            requestedMode = data.optString("requestedMode", mode.apiValue)
        )
    }

    // --- Lyrics (with bounded 503/504 Retry-After support) ---

    suspend fun fetchLyrics(trackId: String): LyricsResult {
        var attempt = 0
        while (attempt < 3) {
            try {
                val res = executeJson(
                    "GET",
                    "/api/lyrics/fetch",
                    query = mapOf("trackId" to trackId),
                    includeAuth = true
                )
                val data = res.getJSONObject("data")
                val status = data.optString("status", "not_found")
                val format = data.optString("format", "none")
                val content = data.optNullableString("lrcContent")
                val source = data.optNullableString("source")
                val parsed = if (format == "lrc" && !content.isNullOrBlank()) parseLrc(content) else emptyList()
                val plain = if (parsed.isEmpty() && !content.isNullOrBlank()) {
                    content.lines().map { it.trim() }.filter { it.isNotEmpty() }
                } else emptyList()
                return LyricsResult(
                    status = status,
                    trackId = trackId,
                    lrcContent = content,
                    source = source,
                    format = format,
                    lines = parsed,
                    plainLines = plain
                )
            } catch (e: ApiException) {
                if ((e.httpStatus == 503 || e.httpStatus == 504 || e.bizCode == 50301 || e.bizCode == 50401) && attempt < 2) {
                    attempt++
                    delay(1200L * attempt)
                    continue
                }
                return LyricsResult(
                    status = "error",
                    trackId = trackId,
                    lrcContent = null,
                    source = null,
                    format = "none",
                    errorMessage = e.message
                )
            } catch (e: Exception) {
                return LyricsResult(
                    status = "error",
                    trackId = trackId,
                    lrcContent = null,
                    source = null,
                    format = "none",
                    errorMessage = e.message ?: "歌词获取失败"
                )
            }
        }
        return LyricsResult("not_found", trackId, null, null, "none")
    }

    suspend fun searchLyricsByName(
        trackName: String,
        artist: String? = null,
        hash: String? = null,
        duration: Int = 0
    ): LyricsResult {
        return try {
            val res = executeJson(
                "GET",
                "/api/lyrics/search",
                query = buildMap {
                    if (trackName.isNotBlank()) put("trackName", trackName.trim())
                    if (!artist.isNullOrBlank()) put("artist", artist.trim())
                    if (!hash.isNullOrBlank()) put("hash", hash.trim())
                    if (duration > 0) put("duration", duration.toString())
                },
                includeAuth = true
            )
            val data = res.getJSONObject("data")
            val status = data.optString("status", "not_found")
            val format = data.optString("format", "none")
            val content = data.optNullableString("lrcContent")
            val source = data.optNullableString("source")
            val parsed = if (format == "lrc" && !content.isNullOrBlank()) parseLrc(content) else emptyList()
            val plain = if (parsed.isEmpty() && !content.isNullOrBlank()) {
                content.lines().map { it.trim() }.filter { it.isNotEmpty() }
            } else emptyList()
            LyricsResult(status, "kg-search", content, source, format, parsed, plain)
        } catch (e: Exception) {
            LyricsResult("not_found", "kg-search", null, null, "none")
        }
    }

    suspend fun saveManualLyrics(songId: String, lrcContent: String) {
        executeJson(
            "POST",
            "/api/library/songs/$songId/lyrics",
            jsonBody = JSONObject().put("lrcContent", lrcContent)
        )
    }

    suspend fun deleteManualLyrics(songId: String) {
        executeJson("DELETE", "/api/library/songs/$songId/lyrics")
    }

    // --- Shares ---

    suspend fun createShare(songId: String): ShareResult {
        val res = executeJson(
            "POST",
            "/api/shares",
            jsonBody = JSONObject().put("songId", songId)
        )
        val data = res.getJSONObject("data")
        return ShareResult(
            shareId = data.optString("shareId"),
            shareToken = data.getString("shareToken"),
            pagePath = data.optString("pagePath", "share/${data.getString("shareToken")}"),
            expiresAt = data.optLong("expiresAt", 0L)
        )
    }

    // --- Metadata Editor ---

    suspend fun getMetadataEditor(songId: String): MetadataEditorData {
        val res = executeJson("GET", "/api/library/songs/$songId/metadata-editor")
        val data = res.getJSONObject("data")
        val song = Song.fromJson(data.getJSONObject("song"))
        val cover = data.optJSONObject("cover")
        return MetadataEditorData(
            song = song,
            coverUrl = cover?.optNullableString("url") ?: song.coverUrl,
            coverSource = cover?.optNullableString("source") ?: song.coverSource,
            coverState = cover?.optNullableString("state") ?: song.coverState,
            version = cover?.optInt("version", song.coverVersion) ?: song.coverVersion,
            canRestore = cover?.optBoolean("canRestore", false) ?: false,
            restoreSource = cover?.optNullableString("restoreSource")
        )
    }

    suspend fun saveMetadataEditor(
        songId: String,
        expectedVersion: Int,
        title: String,
        artist: String,
        album: String,
        genre: String?,
        year: String?,
        trackNumber: Int?
    ): Song {
        val patch = JSONObject().apply {
            put("title", title.trim())
            put("artist", artist.trim())
            put("album", album.trim())
            if (genre != null) put("genre", genre.trim())
            if (!year.isNullOrBlank()) put("year", year.trim())
            if (trackNumber != null) put("trackNumber", trackNumber)
        }
        val body = JSONObject().apply {
            put("mode", "db_only")
            put("expectedVersion", expectedVersion)
            put("patch", patch)
            put("coverAction", "keep")
        }
        val res = executeJson("PUT", "/api/library/songs/$songId/metadata-editor", jsonBody = body)
        return Song.fromJson(res.getJSONObject("data").getJSONObject("song"))
    }

    // --- Storage Sources ---

    suspend fun getStorageSources(): List<StorageSource> {
        val res = executeJson("GET", "/api/storage/sources")
        val arr = res.optJSONArray("data") ?: return emptyList()
        return (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.let(StorageSource::fromJson) }
    }

    suspend fun testStorageSource(type: String, config: JSONObject): Pair<Boolean, String> {
        val res = executeJson(
            "POST",
            "/api/storage/sources/test",
            jsonBody = JSONObject().apply {
                put("type", type)
                put("config", config)
            }
        )
        val data = res.getJSONObject("data")
        val ok = data.optBoolean("success", false)
        val msg = data.optString("message", if (ok) "连接成功" else "连接失败")
        return ok to msg
    }

    suspend fun addStorageSource(name: String, type: String, config: JSONObject): StorageSource {
        val res = executeJson(
            "POST",
            "/api/storage/sources",
            jsonBody = JSONObject().apply {
                put("name", name.trim())
                put("type", type)
                put("config", config)
            }
        )
        return StorageSource.fromJson(res.getJSONObject("data"))
    }

    suspend fun deleteStorageSource(sourceId: String, cleanupData: Boolean = true) {
        executeJson(
            "DELETE",
            "/api/storage/sources/$sourceId",
            query = mapOf("cleanupData" to cleanupData.toString())
        )
    }

    data class RemoteBrowseEntry(
        val name: String,
        val path: String,
        val type: String // "dir", "share", "file"
    )

    suspend fun browseStorage(
        type: String,
        config: JSONObject,
        targetPath: String = "/"
    ): List<RemoteBrowseEntry> {
        val res = executeJson(
            "POST",
            "/api/storage/browse",
            jsonBody = JSONObject().apply {
                put("type", type)
                put("config", config)
                put("targetPath", targetPath)
            }
        )
        val arr = res.optJSONArray("data") ?: return emptyList()
        return (0 until arr.length()).mapNotNull { i ->
            val obj = arr.optJSONObject(i) ?: return@mapNotNull null
            RemoteBrowseEntry(
                name = obj.optString("name"),
                path = obj.optString("path"),
                type = obj.optString("type", "dir")
            )
        }
    }

    // --- Kugou Online Search & Cloud Transfer ---

    suspend fun searchKugou(query: String, page: Int = 1, pageSize: Int = 20): PagedList<KugouSongItem> {
        val res = executeJson(
            "GET",
            "/api/kugou/search",
            query = mapOf("q" to query.trim(), "page" to page.toString(), "pageSize" to pageSize.toString()),
            includeAuth = true
        )
        val data = res.getJSONObject("data")
        val arr = data.optJSONArray("list")
        val list = if (arr != null) {
            (0 until arr.length()).mapNotNull { i ->
                arr.optJSONObject(i)?.let(KugouSongItem::fromJson)?.let { item ->
                    item.copy(
                        coverUrl = resolveUrl(item.coverUrl),
                        coverUrlHd = resolveUrl(item.coverUrlHd)
                    )
                }
            }
        } else emptyList()
        return PagedList(list, Pagination.fromJson(data.optJSONObject("pagination")))
    }

    suspend fun getKugouDirectUrl(song: Song, preferredQuality: String = "viper_clear"): String {
        val hash = song.kugouHash ?: throw IllegalArgumentException("Missing Kugou hash")
        val res = executeJson(
            "GET",
            "/api/kugou/preview",
            query = buildMap {
                put("hash", hash)
                if (!song.kugouAlbumId.isNullOrBlank()) put("albumId", song.kugouAlbumId)
                if (!song.kugouAlbumAudioId.isNullOrBlank()) put("albumAudioId", song.kugouAlbumAudioId)
                put("quality", preferredQuality)
                if (song.duration > 0) put("duration", song.duration.toString())
            },
            includeAuth = true
        )
        val rawUrl = res.getJSONObject("data").getString("url")
        return resolveKugouAudioDirectUrl(rawUrl) ?: rawUrl
    }

    suspend fun enqueueKugouTransfer(
        song: Song,
        quality: String = "viper_clear",
        sourceId: String? = null,
        targetPath: String = "/"
    ): KugouTransferItem {
        val hash = song.kugouHash ?: throw IllegalArgumentException("Missing Kugou hash")
        val body = JSONObject().apply {
            put("hash", hash)
            put("title", song.title)
            put("artist", song.artist)
            put("album", song.album)
            if (!song.kugouAlbumId.isNullOrBlank()) put("albumId", song.kugouAlbumId)
            if (!song.kugouAlbumAudioId.isNullOrBlank()) put("albumAudioId", song.kugouAlbumAudioId)
            if (!song.year.isNullOrBlank()) put("year", song.year)
            put("duration", song.duration)
            if (!song.coverUrl.isNullOrBlank()) put("coverUrl", song.coverUrl)
            put("quality", quality)
            if (!sourceId.isNullOrBlank()) put("sourceId", sourceId)
            put("targetPath", targetPath.ifBlank { "/" })
            put("autoLyrics", true)
        }
        val res = executeJson("POST", "/api/kugou/transfer", jsonBody = body)
        return KugouTransferItem.fromJson(res.getJSONObject("data"))
    }

    suspend fun getKugouTransfers(limit: Int = 30): List<KugouTransferItem> {
        val res = executeJson("GET", "/api/kugou/transfers", query = mapOf("limit" to limit.toString()))
        val arr = res.optJSONObject("data")?.optJSONArray("list") ?: return emptyList()
        return (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.let(KugouTransferItem::fromJson) }
    }

    suspend fun deleteKugouTransfer(taskId: String) {
        executeJson("DELETE", "/api/kugou/transfers/$taskId")
    }

    data class AccompanyResolveResult(
        val mode: String, // "dual_mkv", "accompany_only", "dsp_only"
        val url: String? = null,
        val backupUrls: List<String> = emptyList(),
        val ext: String? = null,
        val duration: Int = 0,
        val accompanyTrackIndex: Int = 0,
        val vocalTrackIndex: Int = 1,
        val label: String = "实时伴唱引擎",
        val matchedHash: String? = null,
        val matchedTitle: String? = null,
        val matchedArtist: String? = null,
        val matchedCoverUrl: String? = null
    )

    suspend fun resolveAccompaniment(
        hash: String? = null,
        albumId: String? = null,
        albumAudioId: String? = null,
        title: String = "",
        artist: String = "",
        query: String = "",
        duration: Int = 0
    ): AccompanyResolveResult {
        val res = executeJson(
            "GET",
            "/api/kugou/accompany",
            query = buildMap {
                if (!hash.isNullOrBlank()) put("hash", hash)
                if (!albumId.isNullOrBlank()) put("albumId", albumId)
                if (!albumAudioId.isNullOrBlank()) put("albumAudioId", albumAudioId)
                if (title.isNotBlank()) put("title", title)
                if (artist.isNotBlank()) put("artist", artist)
                if (query.isNotBlank()) put("q", query)
                if (duration > 0) put("duration", duration.toString())
            },
            includeAuth = true
        )
        val data = res.getJSONObject("data")
        val matched = data.optJSONObject("matched")
        val rawBackups = buildList {
            val arr = data.optJSONArray("backupUrls")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    arr.optString(i).takeIf { it.isNotBlank() }?.let { add(it) }
                }
            }
        }
        val directUrl = resolveKugouAudioDirectUrl(data.optNullableString("url"))
        val resolvedBackups = rawBackups.mapNotNull { resolveUrl(it) }
        return AccompanyResolveResult(
            mode = data.optString("mode", "dsp_only"),
            url = directUrl,
            backupUrls = resolvedBackups,
            ext = data.optNullableString("ext"),
            duration = data.optInt("duration", 0),
            accompanyTrackIndex = data.optInt("accompanyTrackIndex", 0),
            vocalTrackIndex = data.optInt("vocalTrackIndex", 1),
            label = data.optString("label", "实时伴唱引擎"),
            matchedHash = matched?.optNullableString("hash"),
            matchedTitle = matched?.optNullableString("title"),
            matchedArtist = matched?.optNullableString("artist"),
            matchedCoverUrl = resolveUrl(matched?.optNullableString("coverUrl"))
        )
    }

    @Immutable
    data class SongCommentItem(
        val id: String,
        val specialChildId: String = "",
        val commentCode: String = "",
        val content: String,
        val userName: String,
        val userAvatar: String?,
        val likeCount: Int,
        val replyCount: Int,
        val addTime: String,
        val location: String,
        val images: List<String>,
        val replyToUser: String = "",
        val replyToContent: String = ""
    )

    @Immutable
    data class SongCommentsPage(
        val count: Int = 0,
        val strCount: String = "0",
        val sort: String = "hot",
        val page: Int = 1,
        val hasMore: Boolean = false,
        val list: List<SongCommentItem> = emptyList()
    )

    private fun parseCommentItems(arr: org.json.JSONArray?, page: Int): List<SongCommentItem> = buildList {
        if (arr == null) return@buildList
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val imgs = buildList {
                val imgArr = o.optJSONArray("images")
                if (imgArr != null) {
                    for (j in 0 until imgArr.length()) {
                        imgArr.optString(j).takeIf { it.isNotBlank() }?.let { resolveUrl(it) }?.let { add(it) }
                    }
                }
            }
            add(
                SongCommentItem(
                    id = o.optString("id", "$page-$i"),
                    specialChildId = o.optString("specialChildId"),
                    commentCode = o.optString("commentCode"),
                    content = o.optString("content"),
                    userName = o.optString("userName", "乐迷"),
                    userAvatar = resolveUrl(o.optNullableString("userAvatar")),
                    likeCount = o.optInt("likeCount", 0),
                    replyCount = o.optInt("replyCount", 0),
                    addTime = o.optString("addTime"),
                    location = o.optString("location"),
                    images = imgs,
                    replyToUser = o.optString("replyToUser"),
                    replyToContent = o.optString("replyToContent")
                )
            )
        }
    }

    suspend fun getSongComments(
        hash: String? = null,
        albumAudioId: String? = null,
        title: String = "",
        artist: String = "",
        sort: String = "hot",
        page: Int = 1,
        pageSize: Int = 20
    ): SongCommentsPage {
        val res = executeJson(
            "GET",
            "/api/kugou/comments",
            query = buildMap {
                if (!hash.isNullOrBlank()) put("hash", hash)
                if (!albumAudioId.isNullOrBlank()) put("albumAudioId", albumAudioId)
                if (title.isNotBlank()) put("title", title)
                if (artist.isNotBlank()) put("artist", artist)
                put("sort", sort)
                put("page", page.toString())
                put("pageSize", pageSize.toString())
            },
            includeAuth = true
        )
        val data = res.optJSONObject("data") ?: return SongCommentsPage()
        val items = parseCommentItems(data.optJSONArray("list"), page)
        return SongCommentsPage(
            count = data.optInt("count", items.size),
            strCount = data.optString("strCount", items.size.toString()),
            sort = data.optString("sort", sort),
            page = data.optInt("page", page),
            hasMore = data.optBoolean("hasMore", false),
            list = items
        )
    }

    suspend fun getCommentReplies(
        specialId: String,
        tid: String,
        albumAudioId: String? = null,
        code: String? = null,
        page: Int = 1,
        pageSize: Int = 20
    ): SongCommentsPage {
        val res = executeJson(
            "GET",
            "/api/kugou/comments/replies",
            query = buildMap {
                put("specialId", specialId)
                put("tid", tid)
                if (!albumAudioId.isNullOrBlank()) put("albumAudioId", albumAudioId)
                if (!code.isNullOrBlank()) put("code", code)
                put("page", page.toString())
                put("pageSize", pageSize.toString())
            },
            includeAuth = true
        )
        val data = res.optJSONObject("data") ?: return SongCommentsPage()
        val items = parseCommentItems(data.optJSONArray("list"), page)
        return SongCommentsPage(
            count = data.optInt("count", items.size),
            strCount = data.optInt("count", items.size).toString(),
            sort = "replies",
            page = data.optInt("page", page),
            hasMore = data.optBoolean("hasMore", false),
            list = items
        )
    }

    // --- Metadata Scraping (Single Song & Directory Batch) ---

    suspend fun scrapeSingleSong(
        songId: String,
        mode: String = "fill_missing",
        dryRun: Boolean = false,
        includeCover: Boolean = true,
        includeLyrics: Boolean = false
    ): ScrapeSingleResult {
        val body = JSONObject().apply {
            put("mode", mode)
            put("dryRun", dryRun)
            put("includeCover", includeCover)
            put("includeLyrics", includeLyrics)
        }
        val res = executeJson("POST", "/api/library/songs/$songId/scrape", jsonBody = body)
        val data = res.getJSONObject("data")
        val matched = data.optJSONObject("matched")
        val changedObj = data.optJSONObject("changed") ?: data.optJSONObject("previewPatch")
        val changedKeys = buildList {
            changedObj?.keys()?.forEach { add(it) }
        }
        return ScrapeSingleResult(
            status = data.optString("status", "not_found"),
            query = data.optString("query", ""),
            matchedTitle = matched?.optNullableString("title"),
            matchedArtist = matched?.optNullableString("artist"),
            matchedAlbum = matched?.optNullableString("album"),
            matchedYear = matched?.optNullableString("year"),
            matchScore = matched?.optDouble("matchScore", 0.0) ?: 0.0,
            previewCoverUrl = resolveUrl(data.optNullableString("previewCoverUrl") ?: matched?.optNullableString("coverUrl")),
            changedFields = changedKeys,
            coverUpdated = data.optBoolean("coverUpdated", false),
            lyricsUpdated = data.optBoolean("lyricsUpdated", false),
            song = data.optJSONObject("song")?.let(Song::fromJson)
        )
    }

    suspend fun getScrapeDirectories(sourceId: String? = null): List<ScrapeDirectoryItem> {
        val res = executeJson(
            "GET",
            "/api/library/scrape/directories",
            query = if (!sourceId.isNullOrBlank()) mapOf("sourceId" to sourceId) else emptyMap()
        )
        val arr = res.optJSONObject("data")?.optJSONArray("list") ?: return emptyList()
        return (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.let(ScrapeDirectoryItem::fromJson) }
    }

    suspend fun getScrapeStatus(): ScrapeStateInfo {
        val res = executeJson("GET", "/api/library/scrape/status")
        return ScrapeStateInfo.fromJson(res.getJSONObject("data"))
    }

    suspend fun startBatchScrape(
        sourceId: String? = null,
        targetPath: String? = null,
        mode: String = "fill_missing",
        includeCover: Boolean = true,
        includeLyrics: Boolean = false
    ): ScrapeStateInfo {
        val body = JSONObject().apply {
            if (!sourceId.isNullOrBlank()) put("sourceId", sourceId)
            if (!targetPath.isNullOrBlank()) put("targetPath", targetPath)
            put("mode", mode)
            put("includeCover", includeCover)
            put("includeLyrics", includeLyrics)
        }
        val res = executeJson("POST", "/api/library/actions/scrape", jsonBody = body)
        return ScrapeStateInfo.fromJson(res.getJSONObject("data"))
    }

    suspend fun stopBatchScrape() {
        executeJson("POST", "/api/library/actions/scrape/stop")
    }

    // --- External Music Sources (e.g. KuGouMusicApi) ---

    @Immutable
    data class ExternalSourceInfo(
        val provider: String,
        val name: String,
        val subtitle: String,
        val bound: Boolean,
        val enabled: Boolean,
        val online: Boolean,
        val latencyMs: Int?,
        val hasSessionCookie: Boolean,
        val baseUrl: String = "",
        val cookiesFile: String = "",
        val defaultBaseUrl: String = "http://127.0.0.1:13500",
        val error: String? = null
    )

    @Immutable
    data class ExternalSourceTestResult(
        val online: Boolean,
        val latencyMs: Int?,
        val hasSessionCookie: Boolean,
        val baseUrl: String,
        val error: String?
    )

    private fun parseExternalSourceInfo(o: JSONObject): ExternalSourceInfo = ExternalSourceInfo(
        provider = o.optString("provider", "kugou"),
        name = o.optString("name", "酷狗音乐"),
        subtitle = o.optString("subtitle", ""),
        bound = o.optBoolean("bound", false),
        enabled = o.optBoolean("enabled", false),
        online = o.optBoolean("online", false),
        latencyMs = if (o.isNull("latencyMs")) null else o.optInt("latencyMs"),
        hasSessionCookie = o.optBoolean("hasSessionCookie", false),
        baseUrl = o.optString("baseUrl", ""),
        cookiesFile = o.optString("cookiesFile", ""),
        defaultBaseUrl = o.optString("defaultBaseUrl", "http://127.0.0.1:13500"),
        error = o.optNullableString("error")
    )

    suspend fun getExternalSources(probe: Boolean = true): List<ExternalSourceInfo> {
        val res = executeJson(
            "GET",
            "/api/external-sources",
            query = mapOf("probe" to if (probe) "1" else "0")
        )
        val arr = res.optJSONObject("data")?.optJSONArray("list") ?: return emptyList()
        return (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.let(::parseExternalSourceInfo) }
    }

    suspend fun testExternalSource(
        provider: String,
        baseUrl: String,
        cookiesFile: String? = null
    ): ExternalSourceTestResult {
        val body = JSONObject().apply {
            put("baseUrl", baseUrl.trim())
            if (!cookiesFile.isNullOrBlank()) put("cookiesFile", cookiesFile.trim())
        }
        val res = executeJson("POST", "/api/external-sources/$provider/test", jsonBody = body)
        val d = res.optJSONObject("data") ?: JSONObject()
        return ExternalSourceTestResult(
            online = d.optBoolean("online", false),
            latencyMs = if (d.isNull("latencyMs")) null else d.optInt("latencyMs"),
            hasSessionCookie = d.optBoolean("hasSessionCookie", false),
            baseUrl = d.optString("baseUrl", baseUrl.trim()),
            error = d.optNullableString("error")
        )
    }

    suspend fun saveExternalSource(
        provider: String,
        baseUrl: String,
        enabled: Boolean = true,
        cookiesFile: String? = null
    ): ExternalSourceInfo {
        val body = JSONObject().apply {
            put("enabled", enabled)
            put("baseUrl", baseUrl.trim())
            if (cookiesFile != null) put("cookiesFile", cookiesFile.trim())
        }
        val res = executeJson("PUT", "/api/external-sources/$provider", jsonBody = body)
        return parseExternalSourceInfo(res.getJSONObject("data"))
    }

    suspend fun unbindExternalSource(provider: String): ExternalSourceInfo {
        val res = executeJson("DELETE", "/api/external-sources/$provider")
        return parseExternalSourceInfo(res.getJSONObject("data"))
    }
}
