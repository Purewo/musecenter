package com.musecenter.android.player

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import com.musecenter.android.MainActivity
import java.io.File
import kotlin.math.abs

@OptIn(UnstableApi::class)
object AudioCacheHolder {
    private const val MAX_CACHE_BYTES = 512L * 1024L * 1024L // 512 MB LRU disk audio cache

    @Volatile
    private var cache: SimpleCache? = null

    fun get(context: Context): SimpleCache {
        return cache ?: synchronized(this) {
            cache ?: run {
                val dir = File(context.cacheDir, "exo_audio_cache").apply { mkdirs() }
                SimpleCache(
                    dir,
                    LeastRecentlyUsedCacheEvictor(MAX_CACHE_BYTES),
                    StandaloneDatabaseProvider(context.applicationContext)
                ).also { cache = it }
            }
        }
    }

    fun cacheSizeBytes(context: Context): Long {
        val dir = File(context.cacheDir, "exo_audio_cache")
        if (!dir.exists()) return 0L
        return dir.walkTopDown().filter { it.isFile }.sumOf { it.length() }
    }

    fun clearCache(context: Context) {
        synchronized(this) {
            runCatching {
                cache?.keys?.toList()?.forEach { key -> cache?.removeResource(key) }
            }
        }
    }
}

/**
 * In-process bridge to the live MusePlaybackService dual-track audio engine.
 * Running both the backing ExoPlayer and vocal ExoPlayer on the SAME Looper with
 * zero IPC jitter, separate HTTP streams (zero SimpleCache lock contention), and
 * smooth PLL playback-speed nudging eliminates vocal stuttering completely.
 */
object DualTrackBridge {
    @Volatile
    internal var service: MusePlaybackService? = null

    fun startDualMkv(
        mediaId: String,
        mkvUrl: String,
        metadata: MediaMetadata,
        startPositionMs: Long,
        accompanyTrackIndex: Int,
        vocalTrackIndex: Int,
        vocalRatio: Float,
        pureVocalOnly: Boolean,
        sleepFactor: Float,
        autoPlay: Boolean
    ): Boolean {
        val svc = service ?: return false
        svc.startDualMkvInternal(
            mediaId = mediaId,
            mkvUrl = mkvUrl,
            metadata = metadata,
            startPositionMs = startPositionMs,
            accompanyTrackIndex = accompanyTrackIndex,
            vocalTrackIndex = vocalTrackIndex,
            vocalRatio = vocalRatio,
            pureVocalOnly = pureVocalOnly,
            sleepFactor = sleepFactor,
            autoPlay = autoPlay
        )
        return true
    }

    fun updateMix(vocalRatio: Float, pureVocalOnly: Boolean, sleepFactor: Float) {
        service?.updateDualMixInternal(vocalRatio, pureVocalOnly, sleepFactor)
    }

    fun stopDual() {
        service?.stopDualMkvInternal()
    }
}

@OptIn(UnstableApi::class)
class MusePlaybackService : MediaSessionService() {

    private var mediaSession: MediaSession? = null
    private var exoPlayer: ExoPlayer? = null
    private var vocalPlayer: ExoPlayer? = null

    private val mainHandler = Handler(Looper.getMainLooper())
    private var dualActive = false
    private var dualAutoPlayPending = false
    private var dualAccompanyIdx = 0
    private var dualVocalIdx = 1
    private var dualMainTrackPinned = false
    private var dualVocalTrackPinned = false
    private var dualVocalRatio = 0.25f
    private var dualPureVocalOnly = false
    private var dualSleepFactor = 1f
    private var lastHardSyncMs = 0L

    private val pllSyncRunnable = object : Runnable {
        override fun run() {
            if (!dualActive) return
            syncVocalPll()
            mainHandler.postDelayed(this, 250L)
        }
    }

    override fun onCreate() {
        super.onCreate()
        DualTrackBridge.service = this

        val httpFactory = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(30_000)
            .setUserAgent("MuseCenter-Android/4.0")

        val upstreamFactory = DefaultDataSource.Factory(this, httpFactory)
        val cacheFactory = CacheDataSource.Factory()
            .setCache(AudioCacheHolder.get(this))
            .setUpstreamDataSourceFactory(upstreamFactory)
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)

        val vocalProcessor = VocalSuppressAudioProcessor()
        val fftProcessor = FftAudioProcessor()
        val renderersFactory = object : DefaultRenderersFactory(this) {
            override fun buildAudioSink(
                context: Context,
                enableFloatOutput: Boolean,
                enableAudioTrackPlaybackParams: Boolean
            ): AudioSink {
                return DefaultAudioSink.Builder(context)
                    .setAudioProcessors(arrayOf(vocalProcessor, fftProcessor))
                    .build()
            }
        }.setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER)

        val audioAttributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()

        val player = ExoPlayer.Builder(this, renderersFactory)
            .setMediaSourceFactory(DefaultMediaSourceFactory(cacheFactory))
            .setAudioAttributes(audioAttributes, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()

        player.addListener(object : Player.Listener {
            override fun onTracksChanged(tracks: Tracks) {
                if (dualActive && !dualMainTrackPinned) {
                    applyAudioTrackChoice(player, tracks, preferVocal = false, defaultIndex = dualAccompanyIdx)
                    dualMainTrackPinned = true
                    maybeStartDualTogether()
                }
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                if (!dualActive) return
                maybeStartDualTogether()
                val vp = vocalPlayer ?: return
                when (playbackState) {
                    Player.STATE_BUFFERING, Player.STATE_ENDED, Player.STATE_IDLE -> {
                        if (vp.playWhenReady) vp.pause()
                    }
                    Player.STATE_READY -> {
                        if (!dualAutoPlayPending && player.isPlaying && vp.playbackState == Player.STATE_READY) {
                            if (!vp.playWhenReady) vp.play()
                        }
                    }
                }
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (!dualActive || dualAutoPlayPending) return
                val vp = vocalPlayer ?: return
                if (isPlaying && player.playbackState == Player.STATE_READY) {
                    if (vp.playbackState == Player.STATE_READY) {
                        val drift = player.currentPosition - vp.currentPosition
                        if (abs(drift) > 120L) {
                            vp.seekTo(player.currentPosition.coerceAtLeast(0L))
                            vp.playbackParameters = PlaybackParameters.DEFAULT
                        }
                        if (!vp.playWhenReady) vp.play()
                    }
                } else {
                    if (vp.playWhenReady) vp.pause()
                }
            }

            override fun onPositionDiscontinuity(
                oldPosition: Player.PositionInfo,
                newPosition: Player.PositionInfo,
                reason: Int
            ) {
                if (!dualActive) return
                if (reason == Player.DISCONTINUITY_REASON_SEEK || reason == Player.DISCONTINUITY_REASON_SEEK_ADJUSTMENT) {
                    val vp = vocalPlayer ?: return
                    val pos = newPosition.positionMs.coerceAtLeast(0L)
                    vp.playbackParameters = PlaybackParameters.DEFAULT
                    vp.seekTo(pos)
                    lastHardSyncMs = System.currentTimeMillis()
                }
            }
        })

        val launchIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val sessionActivity = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        exoPlayer = player
        mediaSession = MediaSession.Builder(this, player)
            .setSessionActivity(sessionActivity)
            .build()
    }

    private fun ensureVocalPlayer(): ExoPlayer {
        vocalPlayer?.let { return it }
        // Direct HTTP DataSource (bypassing SimpleCache lock contention with the main player!)
        val vocalHttpFactory = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(30_000)
            .setUserAgent("MuseCenter-Android/4.0")
        val vocalAttrs = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()
        return ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(DefaultDataSource.Factory(this, vocalHttpFactory)))
            .setAudioAttributes(vocalAttrs, false) // Main player owns AudioFocus!
            .build()
            .also { vp ->
                vp.addListener(object : Player.Listener {
                    override fun onTracksChanged(tracks: Tracks) {
                        if (dualActive && !dualVocalTrackPinned) {
                            applyAudioTrackChoice(vp, tracks, preferVocal = true, defaultIndex = dualVocalIdx)
                            dualVocalTrackPinned = true
                            maybeStartDualTogether()
                        }
                    }

                    override fun onPlaybackStateChanged(playbackState: Int) {
                        if (!dualActive) return
                        maybeStartDualTogether()
                        val main = exoPlayer ?: return
                        if (playbackState == Player.STATE_READY && !dualAutoPlayPending && main.isPlaying && main.playbackState == Player.STATE_READY) {
                            val drift = main.currentPosition - vp.currentPosition
                            if (abs(drift) > 120L) {
                                vp.seekTo(main.currentPosition.coerceAtLeast(0L))
                            }
                            vp.playbackParameters = PlaybackParameters.DEFAULT
                            if (!vp.playWhenReady) vp.play()
                        }
                    }
                })
                vocalPlayer = vp
            }
    }

    private fun applyAudioTrackChoice(
        player: ExoPlayer,
        tracks: Tracks,
        preferVocal: Boolean,
        defaultIndex: Int
    ): Boolean {
        val audioGroups = tracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO && it.length > 0 }
        if (audioGroups.size < 2) return false
        val byLabel = audioGroups.firstOrNull { group ->
            val lbl = (group.getTrackFormat(0).label ?: "").lowercase()
            if (preferVocal) lbl.contains("人声") || lbl.contains("vocal")
            else lbl.contains("伴奏") || lbl.contains("accompan")
        }
        val target = byLabel ?: audioGroups.getOrNull(defaultIndex) ?: audioGroups.first()
        player.trackSelectionParameters = player.trackSelectionParameters
            .buildUpon()
            .clearOverridesOfType(C.TRACK_TYPE_AUDIO)
            .addOverride(TrackSelectionOverride(target.mediaTrackGroup, 0))
            .build()
        return true
    }

    internal fun startDualMkvInternal(
        mediaId: String,
        mkvUrl: String,
        metadata: MediaMetadata,
        startPositionMs: Long,
        accompanyTrackIndex: Int,
        vocalTrackIndex: Int,
        vocalRatio: Float,
        pureVocalOnly: Boolean,
        sleepFactor: Float,
        autoPlay: Boolean
    ) {
        mainHandler.post {
            val main = exoPlayer ?: return@post
            val vp = ensureVocalPlayer()
            mainHandler.removeCallbacks(pllSyncRunnable)

            dualActive = true
            dualAutoPlayPending = autoPlay
            dualAccompanyIdx = accompanyTrackIndex
            dualVocalIdx = vocalTrackIndex
            dualMainTrackPinned = false
            dualVocalTrackPinned = false
            dualVocalRatio = vocalRatio.coerceIn(0f, 1f)
            dualPureVocalOnly = pureVocalOnly
            dualSleepFactor = sleepFactor.coerceIn(0.02f, 1f)
            lastHardSyncMs = System.currentTimeMillis()

            // Clear stale overrides before loading the new MKV
            main.trackSelectionParameters = main.trackSelectionParameters.buildUpon().clearOverridesOfType(C.TRACK_TYPE_AUDIO).build()
            vp.trackSelectionParameters = vp.trackSelectionParameters.buildUpon().clearOverridesOfType(C.TRACK_TYPE_AUDIO).build()
            vp.playbackParameters = PlaybackParameters.DEFAULT

            val uri = Uri.parse(mkvUrl)
            val mainItem = MediaItem.Builder()
                .setMediaId("$mediaId:accompany")
                .setUri(uri)
                .setMediaMetadata(metadata)
                .build()
            val vocalItem = MediaItem.Builder()
                .setMediaId("$mediaId:vocal")
                .setUri(uri)
                .build()

            val pos = startPositionMs.coerceAtLeast(0L)
            main.playWhenReady = false
            vp.playWhenReady = false
            main.setMediaItem(mainItem, pos)
            vp.setMediaItem(vocalItem, pos)
            applyVolumesLocked()
            main.prepare()
            vp.prepare()

            mainHandler.postDelayed(pllSyncRunnable, 300L)
        }
    }

    private fun maybeStartDualTogether() {
        if (!dualActive || !dualAutoPlayPending) return
        val main = exoPlayer ?: return
        val vp = vocalPlayer ?: return
        if (dualMainTrackPinned && dualVocalTrackPinned &&
            main.playbackState == Player.STATE_READY &&
            vp.playbackState == Player.STATE_READY
        ) {
            dualAutoPlayPending = false
            val pos = main.currentPosition.coerceAtLeast(0L)
            if (abs(vp.currentPosition - pos) > 25L) {
                vp.seekTo(pos)
            }
            vp.playbackParameters = PlaybackParameters.DEFAULT
            applyVolumesLocked()
            main.play()
            vp.play()
            lastHardSyncMs = System.currentTimeMillis()
        }
    }

    /**
     * Smooth Phase-Locked Loop (PLL) sync on the SAME main thread:
     * - |drift| <= 45ms: exact 1.0x speed, zero artifacts
     * - 45ms < |drift| <= 380ms: gentle ±2.5% speed nudge (NO seekTo, ZERO stutter!)
     * - |drift| > 380ms (rare network stall, 3s cooldown): single clean seekTo
     */
    private fun syncVocalPll() {
        val main = exoPlayer ?: return
        val vp = vocalPlayer ?: return
        if (!dualActive || dualAutoPlayPending) return
        if (!main.isPlaying || main.playbackState != Player.STATE_READY || vp.playbackState != Player.STATE_READY) {
            if (vp.playbackParameters.speed != 1.0f) {
                vp.playbackParameters = PlaybackParameters.DEFAULT
            }
            return
        }

        val mainPos = main.currentPosition.coerceAtLeast(0L)
        val vocPos = vp.currentPosition.coerceAtLeast(0L)
        val drift = mainPos - vocPos // positive => vocal is behind main -> speed up slightly
        val absDrift = abs(drift)
        val now = System.currentTimeMillis()

        when {
            absDrift <= 45L -> {
                if (vp.playbackParameters.speed != 1.0f) {
                    vp.playbackParameters = PlaybackParameters.DEFAULT
                }
            }
            absDrift <= 380L -> {
                val targetSpeed = if (drift > 0L) 1.025f else 0.975f
                if (vp.playbackParameters.speed != targetSpeed) {
                    vp.playbackParameters = PlaybackParameters(targetSpeed, 1.0f)
                }
            }
            now - lastHardSyncMs > 3_000L -> {
                lastHardSyncMs = now
                vp.playbackParameters = PlaybackParameters.DEFAULT
                vp.seekTo(mainPos)
            }
        }
    }

    private fun applyVolumesLocked() {
        val main = exoPlayer ?: return
        val vp = vocalPlayer
        val factor = dualSleepFactor.coerceIn(0.02f, 1f)
        if (dualActive) {
            val backingVol = if (dualPureVocalOnly) 0.001f else 1f
            val vocalVol = if (dualPureVocalOnly) 1f else dualVocalRatio.coerceIn(0f, 1f)
            main.volume = (backingVol * factor).coerceIn(0.001f, 1f)
            vp?.volume = (vocalVol * factor).coerceIn(0f, 1f)
        } else {
            main.volume = factor
            vp?.volume = 0f
        }
    }

    internal fun updateDualMixInternal(vocalRatio: Float, pureVocalOnly: Boolean, sleepFactor: Float) {
        mainHandler.post {
            dualVocalRatio = vocalRatio.coerceIn(0f, 1f)
            dualPureVocalOnly = pureVocalOnly
            dualSleepFactor = sleepFactor.coerceIn(0.02f, 1f)
            applyVolumesLocked()
        }
    }

    internal fun stopDualMkvInternal() {
        mainHandler.post {
            dualActive = false
            dualAutoPlayPending = false
            dualMainTrackPinned = false
            dualVocalTrackPinned = false
            mainHandler.removeCallbacks(pllSyncRunnable)
            vocalPlayer?.let { vp ->
                vp.pause()
                vp.playbackParameters = PlaybackParameters.DEFAULT
                vp.clearMediaItems()
            }
            exoPlayer?.let { main ->
                main.trackSelectionParameters = main.trackSelectionParameters
                    .buildUpon()
                    .clearOverridesOfType(C.TRACK_TYPE_AUDIO)
                    .build()
                main.volume = dualSleepFactor.coerceIn(0.02f, 1f)
            }
        }
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = mediaSession

    override fun onTaskRemoved(rootIntent: Intent?) {
        val player = mediaSession?.player
        if (player == null || !player.playWhenReady || player.mediaItemCount == 0) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        DualTrackBridge.service = null
        mainHandler.removeCallbacks(pllSyncRunnable)
        vocalPlayer?.release()
        vocalPlayer = null
        mediaSession?.run {
            player.release()
            release()
        }
        mediaSession = null
        exoPlayer = null
        VisualizerBus.reset()
        VocalMixControl.reset()
        super.onDestroy()
    }
}
