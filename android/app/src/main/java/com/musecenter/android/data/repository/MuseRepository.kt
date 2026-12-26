package com.musecenter.android.data.repository

import com.musecenter.android.data.download.OfflineDownloadManager
import com.musecenter.android.data.model.*
import com.musecenter.android.data.network.MuseApiClient
import com.musecenter.android.data.preferences.AppPreferences
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch
import org.json.JSONObject

data class HomeSnapshot(
    val isLoading: Boolean = false,
    val error: String? = null,
    val stats: HomeStats = HomeStats(),
    val newArrivals: List<Song> = emptyList(),
    val recentHistory: List<Song> = emptyList(),
    val allPreviewSongs: List<Song> = emptyList()
)

class MuseRepository(
    val api: MuseApiClient,
    val prefs: AppPreferences,
    val downloads: OfflineDownloadManager
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val _serverUrl = MutableStateFlow("")
    val serverUrl: StateFlow<String> = _serverUrl.asStateFlow()

    private val _currentUser = MutableStateFlow<UserProfile?>(null)
    val currentUser: StateFlow<UserProfile?> = _currentUser.asStateFlow()

    private val _isGuestMode = MutableStateFlow(false)
    val isGuestMode: StateFlow<Boolean> = _isGuestMode.asStateFlow()

    private val _isBootstrapped = MutableStateFlow(false)
    val isBootstrapped: StateFlow<Boolean> = _isBootstrapped.asStateFlow()

    private val _homeState = MutableStateFlow(HomeSnapshot())
    val homeState: StateFlow<HomeSnapshot> = _homeState.asStateFlow()

    private val _playlists = MutableStateFlow<List<Playlist>>(emptyList())
    val playlists: StateFlow<List<Playlist>> = _playlists.asStateFlow()

    private val _favoriteIds = MutableStateFlow<Set<String>>(emptySet())
    val favoriteIds: StateFlow<Set<String>> = _favoriteIds.asStateFlow()

    private val _collectionSummary = MutableStateFlow(CollectionSummary())
    val collectionSummary: StateFlow<CollectionSummary> = _collectionSummary.asStateFlow()

    private val _storageSources = MutableStateFlow<List<StorageSource>>(emptyList())
    val storageSources: StateFlow<List<StorageSource>> = _storageSources.asStateFlow()

    private val _scanStatus = MutableStateFlow(ScanStatus())
    val scanStatus: StateFlow<ScanStatus> = _scanStatus.asStateFlow()

    private val _toasts = MutableSharedFlow<ToastMessage>(extraBufferCapacity = 8)
    val toasts: SharedFlow<ToastMessage> = _toasts.asSharedFlow()

    private val _songUpdated = MutableSharedFlow<Song>(extraBufferCapacity = 16)
    val songUpdated: SharedFlow<Song> = _songUpdated.asSharedFlow()

    private val _playlistTrackRemoved = MutableSharedFlow<Pair<String, String>>(extraBufferCapacity = 8)
    val playlistTrackRemoved: SharedFlow<Pair<String, String>> = _playlistTrackRemoved.asSharedFlow()

    fun notifySongUpdated(song: Song) {
        _songUpdated.tryEmit(song)
        _homeState.update { h ->
            h.copy(
                newArrivals = h.newArrivals.map { if (it.id == song.id) song else it },
                recentHistory = h.recentHistory.map { if (it.id == song.id) song else it },
                allPreviewSongs = h.allPreviewSongs.map { if (it.id == song.id) song else it }
            )
        }
    }

    fun notifyPlaylistTrackRemoved(playlistId: String, songId: String) {
        _playlistTrackRemoved.tryEmit(playlistId to songId)
    }

    @Volatile
    private var accountEpoch: Long = 0L

    init {
        scope.launch {
            api.authExpired.collect {
                clearAccountCaches()
                prefs.clearSession()
                _currentUser.value = null
                _isGuestMode.value = false
                api.configure(_serverUrl.value, null)
                emitToast("登录状态已过期，请重新登录", ToastStyle.WARNING)
            }
        }
    }

    fun emitToast(text: String, style: ToastStyle = ToastStyle.INFO) {
        _toasts.tryEmit(ToastMessage(text = text, style = style))
    }

    suspend fun bootstrap() {
        val savedServer = prefs.getServerUrl()
        val savedToken = prefs.getAuthToken()
        val cachedUser = prefs.cachedUserFlow.first()
        _serverUrl.value = savedServer
        api.configure(savedServer, savedToken)

        if (savedServer.isNotBlank() && !savedToken.isNullOrBlank()) {
            _currentUser.value = cachedUser
            runCatching { api.getMe() }
                .onSuccess { freshUser ->
                    _currentUser.value = freshUser
                    prefs.updateCachedUser(freshUser)
                    refreshAllAccountData()
                }
                .onFailure {
                    // Keep cached user if offline, or authExpired already cleared if 401
                    if (api.authToken != null) {
                        refreshAllAccountData()
                    }
                }
        }
        _isBootstrapped.value = true
    }

    suspend fun setServer(rawUrl: String): Result<Long> = runCatching {
        val normalized = AppPreferences.normalizeServerUrl(rawUrl)
        val latency = api.checkHealth(normalized)
        val changed = normalized != _serverUrl.value
        prefs.setServerUrl(normalized)
        _serverUrl.value = normalized
        if (changed) {
            clearAccountCaches()
            prefs.clearSession()
            _currentUser.value = null
            _isGuestMode.value = false
            api.configure(normalized, null)
        } else {
            api.configure(normalized, prefs.getAuthToken())
        }
        latency
    }

    suspend fun login(serverUrl: String, username: String, password: String): Result<UserProfile> = runCatching {
        val normalized = AppPreferences.normalizeServerUrl(serverUrl)
        prefs.setServerUrl(normalized)
        _serverUrl.value = normalized
        api.configure(normalized, null)
        val (token, user) = api.login(username, password)
        clearAccountCaches()
        prefs.setSession(token, user)
        api.configure(normalized, token)
        _isGuestMode.value = false
        _currentUser.value = user
        refreshAllAccountData()
        user
    }

    suspend fun register(serverUrl: String, username: String, password: String, nickname: String?): Result<UserProfile> = runCatching {
        val normalized = AppPreferences.normalizeServerUrl(serverUrl)
        prefs.setServerUrl(normalized)
        _serverUrl.value = normalized
        api.configure(normalized, null)
        val (token, user) = api.register(username, password, nickname)
        clearAccountCaches()
        prefs.setSession(token, user)
        api.configure(normalized, token)
        _isGuestMode.value = false
        _currentUser.value = user
        refreshAllAccountData()
        user
    }

    suspend fun enterGuestMode(serverUrl: String): Result<Unit> = runCatching {
        val normalized = AppPreferences.normalizeServerUrl(serverUrl)
        api.checkHealth(normalized)
        prefs.setServerUrl(normalized)
        _serverUrl.value = normalized
        clearAccountCaches()
        prefs.clearSession()
        api.configure(normalized, null)
        _currentUser.value = null
        _isGuestMode.value = true
        scope.launch { refreshHome() }
        scope.launch { refreshPlaylists() }
        scope.launch { refreshStorageSources() }
    }

    suspend fun logout() {
        api.logout()
        clearAccountCaches()
        prefs.clearSession()
        api.configure(_serverUrl.value, null)
        _currentUser.value = null
        _isGuestMode.value = false
    }

    suspend fun updateNickname(nickname: String): Result<UserProfile> = runCatching {
        val updated = api.updateProfile(nickname)
        val merged = _currentUser.value?.copy(
            nickname = updated.nickname,
            avatarUrl = updated.avatarUrl ?: _currentUser.value?.avatarUrl
        ) ?: updated
        _currentUser.value = merged
        prefs.getAuthToken()?.let { token -> prefs.setSession(token, merged) }
        emitToast("昵称已更新", ToastStyle.SUCCESS)
        merged
    }.onFailure { err ->
        emitToast(err.message ?: "昵称更新失败", ToastStyle.ERROR)
    }

    suspend fun uploadAvatar(bytes: ByteArray, fileName: String = "avatar.jpg", mimeType: String = "image/jpeg"): Result<UserProfile> = runCatching {
        val updated = api.uploadAvatar(bytes, fileName, mimeType)
        val merged = _currentUser.value?.copy(
            nickname = updated.nickname.ifBlank { _currentUser.value?.nickname ?: "净界听众" },
            avatarUrl = updated.avatarUrl
        ) ?: updated
        _currentUser.value = merged
        prefs.getAuthToken()?.let { token -> prefs.setSession(token, merged) }
        emitToast("头像已更新，分享页同步生效", ToastStyle.SUCCESS)
        merged
    }.onFailure { err ->
        emitToast(err.message ?: "头像上传失败", ToastStyle.ERROR)
    }

    private fun clearAccountCaches() {
        accountEpoch++
        _playlists.value = emptyList()
        _favoriteIds.value = emptySet()
        _collectionSummary.value = CollectionSummary()
        _homeState.update { it.copy(recentHistory = emptyList()) }
    }

    fun refreshAllAccountData() {
        val epoch = accountEpoch
        scope.launch { refreshHome(epoch) }
        scope.launch { refreshPlaylists(epoch) }
        scope.launch { refreshFavoriteIds(epoch) }
        scope.launch { refreshCollectionSummary(epoch) }
        scope.launch { refreshStorageSources() }
    }

    suspend fun refreshHome(expectedEpoch: Long = accountEpoch) {
        if (_serverUrl.value.isBlank()) return
        _homeState.update { it.copy(isLoading = true, error = null) }
        try {
            val stats = runCatching { api.getHomeStats() }.getOrDefault(HomeStats())
            val newArrivals = runCatching { api.getNewArrivals(20) }.getOrDefault(emptyList())
            val allPreview = runCatching { api.getSongs(page = 1, pageSize = 20).list }.getOrDefault(emptyList())
            val history = if (_currentUser.value != null && !_isGuestMode.value) {
                runCatching { api.getPlayHistory(page = 1, pageSize = 12).list }.getOrDefault(emptyList())
            } else emptyList()
            if (expectedEpoch != accountEpoch) return
            _homeState.value = HomeSnapshot(
                isLoading = false,
                stats = stats,
                newArrivals = newArrivals,
                recentHistory = history,
                allPreviewSongs = allPreview
            )
        } catch (e: Exception) {
            if (expectedEpoch != accountEpoch) return
            _homeState.update { it.copy(isLoading = false, error = e.message ?: "加载主页失败") }
        }
    }

    suspend fun refreshPlaylists(expectedEpoch: Long = accountEpoch) {
        if (_serverUrl.value.isBlank()) return
        val list = runCatching { api.getPlaylists() }.getOrDefault(emptyList())
        if (expectedEpoch == accountEpoch) {
            _playlists.value = list
        }
    }

    suspend fun reorderPlaylists(orderedIds: List<String>) {
        val current = _playlists.value
        if (current.size < 2) return
        val byId = current.associateBy { it.id }
        val reordered = orderedIds.mapNotNull { byId[it] } + current.filterNot { it.id in orderedIds.toSet() }
        if (reordered.map { it.id } == current.map { it.id }) return

        // Optimistic immediate UI update across Library & Sidebar
        _playlists.value = reordered
        runCatching { api.reorderPlaylists(reordered.map { it.id }) }
            .onSuccess {
                emitToast("歌单顺序已保存", ToastStyle.SUCCESS)
            }
            .onFailure { err ->
                // Rollback on failure
                _playlists.value = current
                emitToast(err.message ?: "歌单排序保存失败", ToastStyle.ERROR)
            }
    }

    suspend fun refreshFavoriteIds(expectedEpoch: Long = accountEpoch) {
        if (_currentUser.value == null || _isGuestMode.value) return
        val ids = mutableSetOf<String>()
        var page = 1
        while (page <= 10) {
            val res = runCatching { api.getFavorites(page = page, pageSize = 200) }.getOrNull() ?: break
            res.list.forEach { ids += it.id }
            if (!res.pagination.hasNextPage) break
            page++
        }
        if (expectedEpoch == accountEpoch) {
            _favoriteIds.value = ids
        }
    }

    suspend fun refreshCollectionSummary(expectedEpoch: Long = accountEpoch) {
        if (_currentUser.value == null || _isGuestMode.value) return
        val summary = runCatching { api.getCollectionSummary() }.getOrNull() ?: return
        if (expectedEpoch == accountEpoch) {
            _collectionSummary.value = summary
        }
    }

    suspend fun refreshStorageSources() {
        if (_serverUrl.value.isBlank()) return
        _storageSources.value = runCatching { api.getStorageSources() }.getOrDefault(emptyList())
        _scanStatus.value = runCatching { api.getScanStatus() }.getOrDefault(ScanStatus())
    }

    suspend fun toggleFavorite(song: Song): Result<Boolean> {
        if (_currentUser.value == null || _isGuestMode.value) {
            emitToast("请先登录账号以收藏歌曲", ToastStyle.WARNING)
            return Result.failure(IllegalStateException("未登录"))
        }
        return runCatching {
            val nowFav = api.toggleFavorite(song.id)
            _favoriteIds.update { set -> if (nowFav) set + song.id else set - song.id }
            emitToast(
                if (nowFav) "已加入我喜欢的音乐" else "已取消喜欢",
                if (nowFav) ToastStyle.LOVE else ToastStyle.INFO
            )
            scope.launch { refreshCollectionSummary() }
            nowFav
        }.onFailure {
            emitToast(it.message ?: "收藏操作失败", ToastStyle.ERROR)
        }
    }

    suspend fun createPlaylist(name: String, description: String): Result<Playlist> = runCatching {
        val created = api.createPlaylist(name, description)
        refreshPlaylists()
        refreshCollectionSummary()
        emitToast("已创建歌单「${created.name}」", ToastStyle.SUCCESS)
        created
    }.onFailure {
        emitToast(it.message ?: "创建歌单失败", ToastStyle.ERROR)
    }

    suspend fun addSongToPlaylist(playlist: Playlist, song: Song): Result<Unit> = runCatching {
        api.addTracksToPlaylist(playlist.id, listOf(song.id))
        refreshPlaylists()
        emitToast("已添加到「${playlist.name}」", ToastStyle.SUCCESS)
    }.onFailure {
        emitToast(it.message ?: "添加失败", ToastStyle.ERROR)
    }

    suspend fun deletePlaylist(playlistId: String): Result<Unit> = runCatching {
        api.deletePlaylist(playlistId)
        refreshPlaylists()
        refreshCollectionSummary()
        emitToast("歌单已删除", ToastStyle.INFO)
    }.onFailure {
        emitToast(it.message ?: "删除失败", ToastStyle.ERROR)
    }

    suspend fun addStorageSource(name: String, type: String, config: JSONObject): Result<StorageSource> = runCatching {
        val added = api.addStorageSource(name, type, config)
        refreshStorageSources()
        emitToast("已添加存储源「${added.name}」", ToastStyle.SUCCESS)
        added
    }.onFailure {
        emitToast(it.message ?: "添加存储源失败", ToastStyle.ERROR)
    }

    suspend fun deleteStorageSource(sourceId: String): Result<Unit> = runCatching {
        api.deleteStorageSource(sourceId, cleanupData = true)
        refreshStorageSources()
        refreshHome()
        emitToast("存储源已移除", ToastStyle.INFO)
    }.onFailure {
        emitToast(it.message ?: "移除失败", ToastStyle.ERROR)
    }
}
