package com.musecenter.android.player

import android.content.ComponentName
import android.content.Context
import android.net.Uri
import androidx.core.content.ContextCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.musecenter.android.data.model.*
import com.musecenter.android.data.repository.MuseRepository
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import java.util.UUID
import kotlin.math.max
import kotlin.math.min

data class AccompanimentState(
    val enabled: Boolean = false,
    val isLoading: Boolean = false,
    val mode: String = "off", // "off", "dual_mkv", "accompany_only", "dsp_only"
    val engineLabel: String = "",
    val vocalRatio: Float = 0.25f, // 0f = pure accompaniment, 0.25f = guide vocal, 1f = full original
    val pureVocalOnly: Boolean = false,
    val matchedTitle: String? = null,
    val matchedArtist: String? = null,
    val matchedHash: String? = null,
    val error: String? = null
)

data class PlaybackUiState(
    val currentSong: Song? = null,
    val queue: List<Song> = emptyList(),
    val playNextIds: List<String> = emptyList(),
    val isPlaying: Boolean = false,
    val isBuffering: Boolean = false,
    val isAudiblyReady: Boolean = false,
    val positionMs: Long = 0L,
    val durationMs: Long = 0L,
    val playMode: PlayMode = PlayMode.SEQUENCE,
    val backgroundMode: BackgroundMode = BackgroundMode.VINYL,
    val transportMode: TransportMode = TransportMode.REDIRECT,
    val sleepTimer: SleepTimerState = SleepTimerState.Off,
    val lyrics: LyricsResult? = null,
    val isLyricsLoading: Boolean = false,
    val playbackError: String? = null,
    val accompaniment: AccompanimentState = AccompanimentState()
)

class PlayerController(
    private val context: Context,
    private val repo: MuseRepository
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val _state = MutableStateFlow(PlaybackUiState())
    val state: StateFlow<PlaybackUiState> = _state.asStateFlow()

    private var mediaController: MediaController? = null
    private var accompanyJob: Job? = null
    private var sleepVolumeFactor: Float = 1f

    private val lyricsCache = LinkedHashMap<String, LyricsResult>(24, 0.75f, true)
    private val accompanyCache = LinkedHashMap<String, com.musecenter.android.data.network.MuseApiClient.AccompanyResolveResult>(24, 0.75f, true)
    private val originalUriCache = LinkedHashMap<String, Uri>(24, 0.75f, true)
    private var prefetchedSongId: String? = null
    private var prefetchedAccompanySongId: String? = null
    private var nextRandomSongId: String? = null
    private var lyricsLoadJob: Job? = null

    // Effective play tracking (POST /api/user/play-events)
    private var currentSessionEventId: String = ""
    private var currentSessionSongId: String? = null
    private var audibleAccumulatedSec: Double = 0.0
    private var effectivePlayReported: Boolean = false

    // Sleep timer state
    private var sleepDeadlineMs: Long? = null
    private var sleepEndOfTrack: Boolean = false
    private var lastTickMs: Long = 0L

    // Fallback state for redirect -> proxy auto-recovery
    private var retriedProxyForSongId: String? = null

    init {
        DualTrackBridge.onExternalNext = { scope.launch { playNextTrack(manual = true) } }
        DualTrackBridge.onExternalPrevious = { scope.launch { playPreviousTrack() } }
        connectService()
        observePreferences()
        startTickerLoop()
    }

    private fun observePreferences() {
        scope.launch {
            repo.prefs.backgroundModeFlow.collect { mode ->
                _state.update { it.copy(backgroundMode = mode) }
            }
        }
        scope.launch {
            repo.prefs.transportModeFlow.collect { mode ->
                _state.update { it.copy(transportMode = mode) }
            }
        }
        scope.launch {
            repo.prefs.playModeFlow.collect { mode ->
                _state.update { it.copy(playMode = mode) }
            }
        }
        scope.launch {
            repo.prefs.vocalRatioFlow.collect { savedRatio ->
                VocalMixControl.vocalRatio = savedRatio
                _state.update { st ->
                    if (st.accompaniment.vocalRatio != savedRatio && !st.accompaniment.pureVocalOnly) {
                        st.copy(accompaniment = st.accompaniment.copy(vocalRatio = savedRatio))
                    } else st
                }
            }
        }
    }

    private fun connectService() {
        val sessionToken = SessionToken(context, ComponentName(context, MusePlaybackService::class.java))
        val future = MediaController.Builder(context, sessionToken).buildAsync()
        future.addListener(
            {
                runCatching { future.get() }.onSuccess { controller ->
                    mediaController = controller
                    controller.addListener(playerListener)
                    syncFromPlayer(controller)
                }
            },
            ContextCompat.getMainExecutor(context)
        )
    }

    private val playerListener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            val ctrl = mediaController ?: return
            syncFromPlayer(ctrl)
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            val ctrl = mediaController ?: return
            syncFromPlayer(ctrl)
            if (playbackState == Player.STATE_ENDED) {
                onTrackEnded()
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            val song = _state.value.currentSong
            // Auto-fallback from redirect to proxy ONLY for library songs (Kugou always plays direct!)
            if (song != null &&
                !song.isKugouOnline &&
                _state.value.transportMode == TransportMode.REDIRECT &&
                retriedProxyForSongId != song.id &&
                repo.downloads.getLocalFile(song.id) == null
            ) {
                retriedProxyForSongId = song.id
                repo.emitToast("直链播放异常，已自动切换中转重试", ToastStyle.INFO)
                loadAndPlaySong(song, forceProxy = true)
                return
            }
            _state.update {
                it.copy(
                    isPlaying = false,
                    isBuffering = false,
                    isAudiblyReady = false,
                    playbackError = error.localizedMessage ?: "音频播放失败"
                )
            }
            repo.emitToast("播放失败：${error.errorCodeName}", ToastStyle.ERROR)
        }
    }

    private fun syncFromPlayer(ctrl: MediaController) {
        val stateCode = ctrl.playbackState
        val playing = ctrl.isPlaying
        val buffering = stateCode == Player.STATE_BUFFERING
        val audiblyReady = stateCode == Player.STATE_READY && playing && !buffering
        val duration = ctrl.duration.takeIf { it > 0L }
            ?: ((_state.value.currentSong?.duration ?: 0) * 1000L)
        _state.update {
            it.copy(
                isPlaying = playing,
                isBuffering = buffering,
                isAudiblyReady = audiblyReady,
                positionMs = ctrl.currentPosition.coerceAtLeast(0L),
                durationMs = duration.coerceAtLeast(0L)
            )
        }
    }

    private fun startTickerLoop() {
        scope.launch {
            lastTickMs = System.currentTimeMillis()
            while (isActive) {
                delay(200L)
                val now = System.currentTimeMillis()
                val dtMs = (now - lastTickMs).coerceIn(0L, 1000L)
                lastTickMs = now

                val ctrl = mediaController
                val st = _state.value
                if (ctrl != null && st.currentSong != null) {
                    val pos = ctrl.currentPosition.coerceAtLeast(0L)
                    val dur = ctrl.duration.takeIf { it > 0L } ?: (st.currentSong.duration * 1000L)
                    if (pos != st.positionMs || dur != st.durationMs) {
                        _state.update { it.copy(positionMs = pos, durationMs = dur) }
                    }

                    // Effective play tracking
                    if (ctrl.isPlaying && ctrl.playbackState == Player.STATE_READY) {
                        trackEffectivePlay(st.currentSong, dtMs / 1000.0)
                    }

                    // Prefetch next track's lyrics at T-10s (skipped if sleep timer is EndOfTrack)
                    if (!sleepEndOfTrack && dur > 15_000L && dur - pos in 1_000L..10_000L) {
                        val upcoming = peekNextSong()
                        if (upcoming != null && !upcoming.isKugouOnline && upcoming.id != prefetchedSongId && !lyricsCache.containsKey(upcoming.id)) {
                            prefetchedSongId = upcoming.id
                            scope.launch(Dispatchers.IO) {
                                val res = repo.api.fetchLyrics(upcoming.id)
                                if (res.status != "error") {
                                    withContext(Dispatchers.Main) { lyricsCache[upcoming.id] = res }
                                }
                            }
                        }
                    }

                    // Proactively pre-resolve & pre-buffer next track's accompaniment at T-18s so track-to-track switching is silky smooth!
                    if (!sleepEndOfTrack && st.accompaniment.enabled && dur > 20_000L && dur - pos in 2_000L..18_000L) {
                        val upcoming = peekNextSong()
                        if (upcoming != null && upcoming.id != prefetchedAccompanySongId) {
                            prefetchedAccompanySongId = upcoming.id
                            prewarmAccompanimentForSong(upcoming)
                        }
                    }

                    // Sleep timer tick & 5-second smooth volume fade-out
                    tickSleepTimer(ctrl, now, pos, dur)
                } else {
                    tickSleepTimer(null, now, 0L, 0L)
                }
            }
        }
    }

    private fun trackEffectivePlay(song: Song, deltaSec: Double) {
        if (song.isKugouOnline) return
        if (currentSessionSongId != song.id) {
            currentSessionSongId = song.id
            currentSessionEventId = UUID.randomUUID().toString().replace("-", "")
            audibleAccumulatedSec = 0.0
            effectivePlayReported = false
        }
        if (effectivePlayReported) return
        audibleAccumulatedSec += deltaSec
        val durationSec = song.duration.takeIf { it > 0 }?.toDouble() ?: 30.0
        val threshold = min(30.0, max(1.0, durationSec * 0.8))
        if (audibleAccumulatedSec >= threshold) {
            effectivePlayReported = true
            val eventId = currentSessionEventId
            val listened = audibleAccumulatedSec
            if (repo.currentUser.value != null && !repo.isGuestMode.value) {
                scope.launch(Dispatchers.IO) {
                    runCatching { repo.api.reportPlayEvent(song.id, eventId, listened) }
                }
            }
        }
    }

    private fun tickSleepTimer(ctrl: MediaController?, nowMs: Long, posMs: Long, durMs: Long) {
        val fadeWindowMs = 5_000L
        when {
            sleepEndOfTrack -> {
                val remaining = if (durMs > 0L) (durMs - posMs).coerceAtLeast(0L) else Long.MAX_VALUE
                val fading = remaining in 1L..fadeWindowMs && ctrl?.isPlaying == true
                sleepVolumeFactor = if (fading) {
                    (remaining.toFloat() / fadeWindowMs.toFloat()).coerceIn(0.02f, 1f)
                } else 1f
                applyEffectiveVolumes()
                _state.update { it.copy(sleepTimer = SleepTimerState.EndOfTrack(remaining, fading)) }
            }
            sleepDeadlineMs != null -> {
                val remaining = (sleepDeadlineMs!! - nowMs).coerceAtLeast(0L)
                if (remaining <= 0L) {
                    sleepDeadlineMs = null
                    sleepVolumeFactor = 1f
                    ctrl?.pause()
                    applyEffectiveVolumes()
                    _state.update { it.copy(sleepTimer = SleepTimerState.Off) }
                    repo.emitToast("睡眠定时已到期，播放已暂停", ToastStyle.INFO)
                } else {
                    val fading = remaining <= fadeWindowMs
                    sleepVolumeFactor = if (fading) {
                        (remaining.toFloat() / fadeWindowMs.toFloat()).coerceIn(0.02f, 1f)
                    } else 1f
                    applyEffectiveVolumes()
                    _state.update { it.copy(sleepTimer = SleepTimerState.Countdown(remaining, fading)) }
                }
            }
            else -> {
                if (sleepVolumeFactor != 1f) {
                    sleepVolumeFactor = 1f
                    applyEffectiveVolumes()
                }
                if (_state.value.sleepTimer.isActive) {
                    _state.update { it.copy(sleepTimer = SleepTimerState.Off) }
                }
            }
        }
    }

    // --- Public Playback Commands ---

    fun playSong(song: Song, newQueue: List<Song>? = null) {
        val targetQueue = when {
            !newQueue.isNullOrEmpty() -> newQueue.distinctBy { it.id }.let { q ->
                if (q.any { it.id == song.id }) q else listOf(song) + q
            }
            _state.value.queue.any { it.id == song.id } -> _state.value.queue
            else -> listOf(song) + _state.value.queue
        }
        nextRandomSongId = null
        prefetchedAccompanySongId = null
        retriedProxyForSongId = null
        _state.update {
            it.copy(
                currentSong = song,
                queue = targetQueue,
                playNextIds = it.playNextIds.filterNot { id -> id == song.id },
                playbackError = null,
                positionMs = 0L,
                durationMs = song.duration * 1000L
            )
        }
        // Reset effective play tracker for new song
        currentSessionSongId = song.id
        currentSessionEventId = UUID.randomUUID().toString().replace("-", "")
        val keepAccompany = _state.value.accompaniment.enabled
        val keepPureVocal = _state.value.accompaniment.pureVocalOnly
        audibleAccumulatedSec = 0.0
        effectivePlayReported = false
        resetAccompanimentInternal(clearUi = !keepAccompany)
        sleepVolumeFactor = 1f
        applyEffectiveVolumes()

        if (keepAccompany) {
            // Seamlessly carry Accompaniment Mode + saved vocal ratio into the new song!
            enableAccompaniment(
                candidate = null,
                startAtZero = true,
                preservePureVocal = keepPureVocal,
                silentToast = true
            )
        } else {
            loadAndPlaySong(song, forceProxy = false)
        }
        loadLyricsForSong(song)
    }

    fun playAll(songs: List<Song>, startIndex: Int = 0) {
        if (songs.isEmpty()) return
        val safeIdx = startIndex.coerceIn(0, songs.lastIndex)
        playSong(songs[safeIdx], songs)
    }

    private suspend fun resolveOriginalSongUri(song: Song, forceProxy: Boolean): Uri? {
        if (!forceProxy) {
            originalUriCache[song.id]?.let { return it }
        }
        val uri: Uri? = if (song.isKugouOnline) {
            val directUrl = withContext(Dispatchers.IO) {
                runCatching { repo.api.getKugouDirectUrl(song, "viper_clear") }.getOrNull()
            }
            directUrl?.takeIf { it.isNotBlank() }?.let(Uri::parse)
        } else {
            val localFile = repo.downloads.getLocalFile(song.id)
            if (localFile != null) {
                Uri.fromFile(localFile)
            } else {
                val mode = if (forceProxy) TransportMode.PROXY else _state.value.transportMode
                val resolvedUrl = withContext(Dispatchers.IO) {
                    runCatching { repo.api.getPlaybackTransport(song.id, mode).playbackUrl }
                        .getOrElse { repo.api.buildDirectStreamUrl(song.id, mode, false) }
                }
                Uri.parse(resolvedUrl)
            }
        }
        if (uri != null && !forceProxy) {
            originalUriCache[song.id] = uri
        }
        return uri
    }

    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    private fun prewarmOriginalForSong(song: Song) {
        scope.launch(Dispatchers.IO) {
            val uri = resolveOriginalSongUri(song, forceProxy = false) ?: return@launch
            AudioCacheHolder.prewarmUrl(context, uri.toString(), maxBytes = 320L * 1024L)
        }
    }

    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    private fun prewarmAccompanimentForSong(song: Song) {
        scope.launch(Dispatchers.IO) {
            val resolved = accompanyCache[song.id] ?: runCatching {
                repo.api.resolveAccompaniment(
                    hash = song.kugouHash,
                    albumId = song.kugouAlbumId,
                    albumAudioId = song.kugouAlbumAudioId,
                    title = song.displayTitle,
                    artist = song.displayArtist,
                    duration = song.duration
                )
            }.getOrNull() ?: return@launch
            withContext(Dispatchers.Main) {
                accompanyCache[song.id] = resolved
            }
            val url = resolved.url
            if (!url.isNullOrBlank()) {
                AudioCacheHolder.prewarmUrl(context, url, maxBytes = 384L * 1024L)
            } else {
                // DSP fallback: pre-warm original stream so next track starts instantaneously
                prewarmOriginalForSong(song)
            }
        }
    }

    private suspend fun smoothFadeCtrlVolume(ctrl: MediaController?, from: Float, to: Float, durationMs: Long) {
        if (ctrl == null) return
        val steps = 7
        val stepMs = (durationMs / steps).coerceAtLeast(12L)
        for (i in 1..steps) {
            val frac = i.toFloat() / steps.toFloat()
            ctrl.volume = (from + (to - from) * frac).coerceIn(0.01f, 1f)
            delay(stepMs)
        }
    }

    private fun loadAndPlaySong(
        song: Song,
        forceProxy: Boolean,
        startPositionMs: Long = 0L,
        autoPlay: Boolean = true,
        smoothFadeIn: Boolean = false
    ) {
        scope.launch {
            _state.update { it.copy(isBuffering = true, isAudiblyReady = false, playbackError = null) }
            val uri = resolveOriginalSongUri(song, forceProxy = forceProxy)
            if (uri == null) {
                _state.update { it.copy(isBuffering = false, playbackError = "无法获取播放地址") }
                repo.emitToast("无法获取播放地址，请稍后重试", ToastStyle.ERROR)
                return@launch
            }

            // Ensure song wasn't switched while transport was resolving
            if (_state.value.currentSong?.id != song.id) return@launch

            val coverFull = repo.api.resolveUrl(song.coverUrl)
            val metadata = MediaMetadata.Builder()
                .setTitle(song.displayTitle)
                .setArtist(song.displayArtist)
                .setAlbumTitle(song.displayAlbum)
                .apply {
                    if (!coverFull.isNullOrBlank()) setArtworkUri(Uri.parse(coverFull))
                }
                .build()

            val mediaItem = MediaItem.Builder()
                .setMediaId(song.id)
                .setUri(uri)
                .setMediaMetadata(metadata)
                .build()

            val ctrl = mediaController
            if (ctrl != null) {
                if (smoothFadeIn) ctrl.volume = 0.05f
                ctrl.setMediaItem(mediaItem, startPositionMs.coerceAtLeast(0L))
                ctrl.prepare()
                if (autoPlay) {
                    ctrl.play()
                    if (smoothFadeIn) smoothFadeCtrlVolume(ctrl, 0.05f, sleepVolumeFactor.coerceIn(0.02f, 1f), 200L)
                } else {
                    ctrl.pause()
                    if (smoothFadeIn) ctrl.volume = sleepVolumeFactor.coerceIn(0.02f, 1f)
                }
            } else {
                // Retry once shortly if MediaController is still connecting
                delay(350L)
                mediaController?.let { c ->
                    c.setMediaItem(mediaItem, startPositionMs.coerceAtLeast(0L))
                    c.prepare()
                    if (autoPlay) c.play() else c.pause()
                }
            }
        }
    }

    fun togglePlayPause() {
        val ctrl = mediaController ?: return
        if (_state.value.currentSong == null) return
        if (ctrl.isPlaying) {
            ctrl.pause()
        } else {
            if (ctrl.playbackState == Player.STATE_ENDED) {
                ctrl.seekTo(0L)
            }
            ctrl.play()
        }
    }

    fun seekTo(positionMs: Long) {
        val ctrl = mediaController ?: return
        val clamped = positionMs.coerceIn(0L, max(1L, _state.value.durationMs))
        ctrl.seekTo(clamped)
        _state.update { it.copy(positionMs = clamped) }
    }

    fun playNextTrack(manual: Boolean = true) {
        val st = _state.value
        val queue = st.queue
        if (queue.isEmpty()) return

        if (!manual && st.playMode == PlayMode.SINGLE_LOOP && st.currentSong != null) {
            seekTo(0L)
            mediaController?.play()
            currentSessionEventId = UUID.randomUUID().toString().replace("-", "")
            audibleAccumulatedSec = 0.0
            effectivePlayReported = false
            return
        }

        val upcoming = consumeNextSong() ?: return
        playSong(upcoming, queue)
    }

    fun playPreviousTrack() {
        val st = _state.value
        if (st.positionMs > 4_000L) {
            seekTo(0L)
            return
        }
        val queue = st.queue
        val cur = st.currentSong ?: return
        if (queue.isEmpty()) return
        val idx = queue.indexOfFirst { it.id == cur.id }
        val prevIdx = if (idx <= 0) queue.lastIndex else idx - 1
        playSong(queue[prevIdx], queue)
    }

    private fun onTrackEnded() {
        if (sleepEndOfTrack) {
            sleepEndOfTrack = false
            mediaController?.pause()
            mediaController?.volume = 1f
            _state.update { it.copy(sleepTimer = SleepTimerState.Off, isPlaying = false, isAudiblyReady = false) }
            repo.emitToast("已播完当前曲目，播放已暂停", ToastStyle.INFO)
            return
        }
        playNextTrack(manual = false)
    }

    private fun peekNextSong(): Song? {
        val st = _state.value
        val queue = st.queue
        if (queue.isEmpty()) return null
        // 1. Explicit Play Next queue outranks everything
        val explicitId = st.playNextIds.firstOrNull { id -> queue.any { it.id == id } }
        if (explicitId != null) {
            return queue.firstOrNull { it.id == explicitId }
        }
        val cur = st.currentSong ?: return queue.first()
        if (st.playMode == PlayMode.SHUFFLE && queue.size > 1) {
            val cached = nextRandomSongId?.let { id -> queue.firstOrNull { it.id == id && it.id != cur.id } }
            if (cached != null) return cached
            val candidates = queue.filter { it.id != cur.id }
            val picked = candidates.randomOrNull() ?: queue.first()
            nextRandomSongId = picked.id
            return picked
        }
        val idx = queue.indexOfFirst { it.id == cur.id }
        val nextIdx = if (idx == -1 || idx >= queue.lastIndex) 0 else idx + 1
        return queue[nextIdx]
    }

    private fun consumeNextSong(): Song? {
        val next = peekNextSong() ?: return null
        if (_state.value.playNextIds.firstOrNull() == next.id) {
            _state.update { it.copy(playNextIds = it.playNextIds.drop(1)) }
        }
        nextRandomSongId = null
        return next
    }

    fun enqueuePlayNext(song: Song) {
        val st = _state.value
        if (st.currentSong == null) {
            playSong(song)
            return
        }
        val updatedQueue = if (st.queue.any { it.id == song.id }) {
            st.queue
        } else {
            val curIdx = st.queue.indexOfFirst { it.id == st.currentSong.id }.coerceAtLeast(0)
            st.queue.toMutableList().apply { add(min(curIdx + 1, size), song) }
        }
        val updatedNext = (listOf(song.id) + st.playNextIds.filterNot { it == song.id })
        _state.update { it.copy(queue = updatedQueue, playNextIds = updatedNext) }
        repo.emitToast("下一首将播放「${song.displayTitle}」", ToastStyle.PLAY_NEXT)
    }

    fun enqueueSongsNext(songs: List<Song>) {
        if (songs.isEmpty()) return
        if (_state.value.currentSong == null) {
            playAll(songs)
            return
        }
        songs.reversed().forEach { song ->
            val st = _state.value
            val updatedQueue = if (st.queue.any { it.id == song.id }) st.queue else st.queue + song
            val updatedNext = listOf(song.id) + st.playNextIds.filterNot { it == song.id }
            _state.update { it.copy(queue = updatedQueue, playNextIds = updatedNext) }
        }
        repo.emitToast("已将 ${songs.size} 首歌曲加入下一首播放", ToastStyle.PLAY_NEXT)
    }

    fun addToQueue(songs: List<Song>) {
        if (songs.isEmpty()) return
        if (_state.value.currentSong == null) {
            playAll(songs)
            return
        }
        val existing = _state.value.queue.map { it.id }.toSet()
        val toAdd = songs.filterNot { it.id in existing }
        if (toAdd.isNotEmpty()) {
            _state.update { it.copy(queue = it.queue + toAdd) }
        }
        repo.emitToast("已加入播放队列 (${songs.size} 首)", ToastStyle.SUCCESS)
    }

    fun removeFromQueue(songId: String) {
        val st = _state.value
        val remaining = st.queue.filterNot { it.id == songId }
        val nextIds = st.playNextIds.filterNot { it == songId }
        if (st.currentSong?.id == songId) {
            if (remaining.isEmpty()) {
                mediaController?.stop()
                _state.update {
                    it.copy(currentSong = null, queue = emptyList(), playNextIds = emptyList(), isPlaying = false, isAudiblyReady = false)
                }
            } else {
                val oldIdx = st.queue.indexOfFirst { it.id == songId }.coerceAtLeast(0)
                val nextSong = remaining[min(oldIdx, remaining.lastIndex)]
                _state.update { it.copy(queue = remaining, playNextIds = nextIds) }
                playSong(nextSong, remaining)
            }
        } else {
            _state.update { it.copy(queue = remaining, playNextIds = nextIds) }
        }
    }

    fun clearQueueKeepCurrent() {
        val cur = _state.value.currentSong
        _state.update {
            it.copy(
                queue = if (cur != null) listOf(cur) else emptyList(),
                playNextIds = emptyList()
            )
        }
        repo.emitToast("已清空队列（保留当前曲目）", ToastStyle.INFO)
    }

    fun cyclePlayMode() {
        val next = _state.value.playMode.next()
        nextRandomSongId = null
        _state.update { it.copy(playMode = next) }
        scope.launch { repo.prefs.setPlayMode(next) }
        repo.emitToast("已切换：${next.label}", ToastStyle.INFO)
    }

    fun setBackgroundMode(mode: BackgroundMode) {
        _state.update { it.copy(backgroundMode = mode) }
        scope.launch { repo.prefs.setBackgroundMode(mode) }
    }

    fun setTransportMode(mode: TransportMode) {
        _state.update { it.copy(transportMode = mode) }
        scope.launch { repo.prefs.setTransportMode(mode) }
        repo.emitToast("已切换：${mode.label}", ToastStyle.INFO)
    }

    // --- Sleep Timer ---

    fun setSleepTimerMinutes(minutes: Int) {
        val safe = minutes.coerceIn(1, 180)
        sleepEndOfTrack = false
        sleepDeadlineMs = System.currentTimeMillis() + safe * 60_000L
        mediaController?.volume = 1f
        _state.update { it.copy(sleepTimer = SleepTimerState.Countdown(safe * 60_000L, false)) }
        repo.emitToast("睡眠定时：$safe 分钟后渐弱暂停", ToastStyle.INFO)
    }

    fun setSleepTimerEndOfTrack() {
        sleepDeadlineMs = null
        sleepEndOfTrack = true
        mediaController?.volume = 1f
        val st = _state.value
        val remaining = (st.durationMs - st.positionMs).coerceAtLeast(0L)
        _state.update { it.copy(sleepTimer = SleepTimerState.EndOfTrack(remaining, false)) }
        repo.emitToast("睡眠定时：播完当前曲目后暂停", ToastStyle.INFO)
    }

    fun cancelSleepTimer() {
        sleepDeadlineMs = null
        sleepEndOfTrack = false
        mediaController?.volume = 1f
        _state.update { it.copy(sleepTimer = SleepTimerState.Off) }
        repo.emitToast("已取消睡眠定时", ToastStyle.INFO)
    }

    // --- Lyrics ---

    fun loadLyricsForSong(song: Song, forceRefresh: Boolean = false) {
        val songId = song.id
        lyricsLoadJob?.cancel()
        if (!forceRefresh) {
            lyricsCache[songId]?.let { cached ->
                _state.update { it.copy(lyrics = cached, isLyricsLoading = false) }
                return
            }
        }
        _state.update { it.copy(lyrics = null, isLyricsLoading = true) }
        lyricsLoadJob = scope.launch {
            val result = withContext(Dispatchers.IO) {
                if (song.isKugouOnline) repo.api.searchLyricsByName(song.displayTitle, song.displayArtist)
                else repo.api.fetchLyrics(songId)
            }
            if (!isActive) return@launch
            if (result.status != "error") {
                lyricsCache[songId] = result
            }
            if (_state.value.currentSong?.id == songId) {
                _state.update { it.copy(lyrics = result, isLyricsLoading = false) }
            }
        }
    }

    fun loadLyricsForSong(songId: String, forceRefresh: Boolean = false) {
        val cur = _state.value.currentSong
        if (cur != null && cur.id == songId) {
            loadLyricsForSong(cur, forceRefresh)
            return
        }
        lyricsLoadJob?.cancel()
        if (!forceRefresh) {
            lyricsCache[songId]?.let { cached ->
                _state.update { it.copy(lyrics = cached, isLyricsLoading = false) }
                return
            }
        }
        _state.update { it.copy(lyrics = null, isLyricsLoading = true) }
        lyricsLoadJob = scope.launch {
            val result = withContext(Dispatchers.IO) { repo.api.fetchLyrics(songId) }
            if (!isActive) return@launch
            if (result.status != "error") {
                lyricsCache[songId] = result
            }
            if (_state.value.currentSong?.id == songId) {
                _state.update { it.copy(lyrics = result, isLyricsLoading = false) }
            }
        }
    }

    fun previewLyrics(songId: String, result: LyricsResult) {
        lyricsLoadJob?.cancel()
        val preview = result.copy(trackId = songId, source = "Preview")
        if (_state.value.currentSong?.id == songId) {
            _state.update { it.copy(lyrics = preview, isLyricsLoading = false) }
        }
    }

    fun markLyricsSaved(songId: String, lrcContent: String) {
        lyricsLoadJob?.cancel()
        val parsed = parseLrc(lrcContent)
        val plain = if (parsed.isEmpty()) lrcContent.lines().map { it.trim() }.filter { it.isNotEmpty() } else emptyList()
        val saved = LyricsResult(
            status = "found",
            trackId = songId,
            lrcContent = lrcContent,
            source = "Manual",
            format = if (parsed.isNotEmpty()) "lrc" else "text",
            lines = parsed,
            plainLines = plain
        )
        lyricsCache[songId] = saved
        if (_state.value.currentSong?.id == songId) {
            _state.update { it.copy(lyrics = saved, isLyricsLoading = false) }
        }
    }

    fun markLyricsDeleted(songId: String) {
        lyricsCache.remove(songId)
        if (_state.value.currentSong?.id == songId) {
            _state.update { st ->
                val updated = st.lyrics?.copy(source = "Preview")
                st.copy(lyrics = updated)
            }
        }
    }

    fun updateCurrentSongMetadata(updated: Song) {
        _state.update { st ->
            st.copy(
                currentSong = if (st.currentSong?.id == updated.id) updated else st.currentSong,
                queue = st.queue.map { if (it.id == updated.id) updated else it }
            )
        }
    }

    // --- Accompaniment / Karaoke Mode (In-Process MusePlaybackService Dual-Track PLL + Local DSP Fallback) ---

    private fun applyEffectiveVolumes() {
        val acc = _state.value.accompaniment
        val factor = sleepVolumeFactor.coerceIn(0.02f, 1f)
        if (acc.enabled && acc.mode == "dual_mkv") {
            DualTrackBridge.updateMix(acc.vocalRatio, acc.pureVocalOnly, factor)
        } else {
            mediaController?.volume = factor
        }
    }

    private fun resetAccompanimentInternal(clearUi: Boolean) {
        accompanyJob?.cancel()
        accompanyJob = null
        VocalMixControl.dspEnabled = false
        DualTrackBridge.stopDual()
        if (clearUi) {
            _state.update { st ->
                st.copy(accompaniment = AccompanimentState(vocalRatio = st.accompaniment.vocalRatio))
            }
        }
    }

    fun enableAccompaniment(
        candidate: KugouSongItem? = null,
        customQuery: String? = null,
        startAtZero: Boolean = false,
        preservePureVocal: Boolean = false,
        silentToast: Boolean = false
    ) {
        val song = _state.value.currentSong ?: return
        val keepRatio = _state.value.accompaniment.vocalRatio
        val prevMode = _state.value.accompaniment.mode
        accompanyJob?.cancel()
        _state.update { st ->
            st.copy(
                isBuffering = if (startAtZero) true else st.isBuffering,
                isAudiblyReady = if (startAtZero) false else st.isAudiblyReady,
                accompaniment = st.accompaniment.copy(
                    enabled = if (startAtZero) true else st.accompaniment.enabled,
                    isLoading = true,
                    error = null
                )
            )
        }
        accompanyJob = scope.launch {
            val useCache = candidate == null && customQuery.isNullOrBlank()
            val cached = if (useCache) accompanyCache[song.id] else null
            val resolved = cached ?: withContext(Dispatchers.IO) {
                runCatching {
                    repo.api.resolveAccompaniment(
                        hash = candidate?.hash ?: song.kugouHash,
                        albumId = candidate?.albumId ?: song.kugouAlbumId,
                        albumAudioId = candidate?.albumAudioId ?: song.kugouAlbumAudioId,
                        title = candidate?.title ?: song.displayTitle,
                        artist = candidate?.artist ?: song.displayArtist,
                        query = customQuery.orEmpty(),
                        duration = candidate?.duration ?: song.duration
                    )
                }.getOrNull()
            }?.also {
                if (useCache) accompanyCache[song.id] = it
            }
            if (!isActive || _state.value.currentSong?.id != song.id) return@launch

            // Pre-buffer original song stream in background so exiting Accompaniment Mode later is instant & seamless!
            prewarmOriginalForSong(song)

            val ctrl = mediaController
            val resumePosMs = if (startAtZero) 0L else (ctrl?.currentPosition ?: _state.value.positionMs).coerceAtLeast(0L)
            val wasPlaying = if (startAtZero) true else (ctrl?.isPlaying == true || _state.value.isPlaying)

            // Gentle quick fade-out before swapping streams when toggling mid-song
            if (!startAtZero && wasPlaying && ctrl != null && resolved?.url != null) {
                smoothFadeCtrlVolume(ctrl, ctrl.volume, 0.04f, 110L)
            }

            if (resolved != null && resolved.mode == "dual_mkv" && !resolved.url.isNullOrBlank()) {
                resetAccompanimentInternal(clearUi = false)
                val coverFull = repo.api.resolveUrl(song.coverUrl)
                val metadata = MediaMetadata.Builder()
                    .setTitle(song.displayTitle)
                    .setArtist(song.displayArtist)
                    .setAlbumTitle(song.displayAlbum)
                    .apply { if (!coverFull.isNullOrBlank()) setArtworkUri(Uri.parse(coverFull)) }
                    .build()

                val started = DualTrackBridge.startDualMkv(
                    mediaId = song.id,
                    mkvUrl = resolved.url,
                    metadata = metadata,
                    startPositionMs = resumePosMs,
                    accompanyTrackIndex = resolved.accompanyTrackIndex,
                    vocalTrackIndex = resolved.vocalTrackIndex,
                    vocalRatio = keepRatio,
                    pureVocalOnly = preservePureVocal,
                    sleepFactor = sleepVolumeFactor,
                    autoPlay = wasPlaying
                )
                if (started) {
                    _state.update { st ->
                        st.copy(
                            accompaniment = AccompanimentState(
                                enabled = true,
                                isLoading = false,
                                mode = "dual_mkv",
                                engineLabel = "酷狗分轨",
                                vocalRatio = keepRatio,
                                pureVocalOnly = preservePureVocal,
                                matchedTitle = resolved.matchedTitle ?: candidate?.title ?: song.displayTitle,
                                matchedArtist = resolved.matchedArtist ?: candidate?.artist ?: song.displayArtist,
                                matchedHash = resolved.matchedHash ?: candidate?.hash
                            )
                        )
                    }
                    if (!silentToast) repo.emitToast("伴奏已开启 · 酷狗分轨", ToastStyle.SUCCESS)
                    return@launch
                }
            }

            if (resolved != null && resolved.mode == "accompany_only" && !resolved.url.isNullOrBlank() && ctrl != null) {
                resetAccompanimentInternal(clearUi = false)
                val coverFull = repo.api.resolveUrl(song.coverUrl)
                val metadata = MediaMetadata.Builder()
                    .setTitle(song.displayTitle)
                    .setArtist(song.displayArtist)
                    .setAlbumTitle(song.displayAlbum)
                    .apply { if (!coverFull.isNullOrBlank()) setArtworkUri(Uri.parse(coverFull)) }
                    .build()
                val item = MediaItem.Builder()
                    .setMediaId("${song.id}:backing")
                    .setUri(Uri.parse(resolved.url))
                    .setMediaMetadata(metadata)
                    .build()
                _state.update { st ->
                    st.copy(
                        accompaniment = AccompanimentState(
                            enabled = true,
                            isLoading = false,
                            mode = "accompany_only",
                            engineLabel = "官方伴奏",
                            vocalRatio = keepRatio,
                            pureVocalOnly = false,
                            matchedTitle = resolved.matchedTitle ?: candidate?.title ?: song.displayTitle,
                            matchedArtist = resolved.matchedArtist ?: candidate?.artist ?: song.displayArtist,
                            matchedHash = resolved.matchedHash ?: candidate?.hash
                        )
                    )
                }
                ctrl.setMediaItem(item, resumePosMs)
                ctrl.prepare()
                applyEffectiveVolumes()
                if (wasPlaying) ctrl.play()
                if (!silentToast) repo.emitToast("伴奏已开启 · 官方伴奏", ToastStyle.SUCCESS)
            } else {
                val needLoadOriginal = startAtZero || prevMode == "dual_mkv" || prevMode == "accompany_only"
                resetAccompanimentInternal(clearUi = false)
                VocalMixControl.vocalRatio = keepRatio
                VocalMixControl.dspEnabled = true
                _state.update { st ->
                    st.copy(
                        accompaniment = AccompanimentState(
                            enabled = true,
                            isLoading = false,
                            mode = "dsp_only",
                            engineLabel = "实时伴唱",
                            vocalRatio = keepRatio,
                            pureVocalOnly = false,
                            matchedTitle = song.displayTitle,
                            matchedArtist = song.displayArtist
                        )
                    )
                }
                if (needLoadOriginal) {
                    loadAndPlaySong(song, forceProxy = false, startPositionMs = resumePosMs, autoPlay = wasPlaying)
                }
                if (!silentToast) repo.emitToast("伴奏已开启 · 实时伴唱", ToastStyle.INFO)
            }
        }
    }

    fun disableAccompaniment() {
        val song = _state.value.currentSong
        val prevMode = _state.value.accompaniment.mode
        val ctrl = mediaController
        val wasPlaying = ctrl?.isPlaying == true || _state.value.isPlaying
        val needStreamSwap = song != null && (prevMode == "dual_mkv" || prevMode == "accompany_only")

        if (!needStreamSwap) {
            resetAccompanimentInternal(clearUi = true)
            applyEffectiveVolumes()
            repo.emitToast("已恢复原唱模式", ToastStyle.INFO)
            return
        }

        // Smooth fade-out -> instant swap to pre-buffered original stream -> smooth fade-in!
        accompanyJob?.cancel()
        accompanyJob = scope.launch {
            if (wasPlaying) {
                val startRatio = _state.value.accompaniment.vocalRatio
                val startPure = _state.value.accompaniment.pureVocalOnly
                for (i in 5 downTo 1) {
                    val f = (i / 6f) * sleepVolumeFactor
                    DualTrackBridge.updateMix(startRatio, startPure, f)
                    delay(20L)
                }
            }
            val resumePosMs = (ctrl?.currentPosition ?: _state.value.positionMs).coerceAtLeast(0L)
            resetAccompanimentInternal(clearUi = true)
            applyEffectiveVolumes()
            loadAndPlaySong(
                song = song!!,
                forceProxy = false,
                startPositionMs = resumePosMs,
                autoPlay = wasPlaying,
                smoothFadeIn = wasPlaying
            )
            repo.emitToast("已恢复原唱模式", ToastStyle.INFO)
        }
    }

    fun setVocalRatio(ratio: Float) {
        val clamped = ratio.coerceIn(0f, 1f)
        VocalMixControl.vocalRatio = clamped
        _state.update { st ->
            st.copy(
                accompaniment = st.accompaniment.copy(
                    vocalRatio = clamped,
                    pureVocalOnly = false
                )
            )
        }
        applyEffectiveVolumes()
        scope.launch { repo.prefs.setVocalRatio(clamped) }
    }

    fun setPureVocalOnly(enabled: Boolean) {
        if (_state.value.accompaniment.mode != "dual_mkv") return
        _state.update { st ->
            st.copy(
                accompaniment = st.accompaniment.copy(
                    pureVocalOnly = enabled,
                    vocalRatio = if (enabled) 1f else st.accompaniment.vocalRatio
                )
            )
        }
        applyEffectiveVolumes()
    }
}
