package com.musecenter.android.ui.player

import android.graphics.Bitmap
import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.window.Dialog
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.request.crossfade
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.QueueMusic
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.data.model.*
import com.musecenter.android.data.network.MuseApiClient
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.player.AccompanimentState
import com.musecenter.android.player.PlaybackUiState
import com.musecenter.android.ui.components.*
import com.musecenter.android.ui.theme.LocalAdaptiveLayout
import com.musecenter.android.ui.theme.LocalMuseColors
import com.musecenter.android.ui.theme.MonoNumberStyle
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NowPlayingFullScreen(
    repo: MuseRepository,
    playback: PlaybackUiState,
    coverResolver: (String?) -> String?,
    isFavorite: Boolean,
    isAdmin: Boolean,
    onCollapse: () -> Unit,
    onTogglePlay: () -> Unit,
    onSeekTo: (Long) -> Unit,
    onNext: () -> Unit,
    onPrevious: () -> Unit,
    onCyclePlayMode: () -> Unit,
    onToggleFavorite: () -> Unit,
    onSelectBackgroundMode: (BackgroundMode) -> Unit,
    onOpenSongActions: (Song) -> Unit,
    onRetryLyrics: (String) -> Unit,
    onPreviewLyrics: (String, LyricsResult) -> Unit,
    onLyricsSaved: (String, String) -> Unit,
    onLyricsDeleted: (String) -> Unit,
    onPlayFromQueue: (Song) -> Unit,
    onRemoveFromQueue: (String) -> Unit,
    onClearQueue: () -> Unit,
    onSetSleepMinutes: (Int) -> Unit,
    onSetSleepEndOfTrack: () -> Unit,
    onCancelSleepTimer: () -> Unit,
    openAccompanimentSignal: Int = 0,
    openSleepTimerSignal: Int = 0,
    onEnableAccompaniment: (KugouSongItem?) -> Unit,
    onDisableAccompaniment: () -> Unit,
    onSetVocalRatio: (Float) -> Unit,
    onSetPureVocalOnly: (Boolean) -> Unit
) {
    val song = playback.currentSong ?: return
    val coverUrl = remember(song.coverUrl) { coverResolver(song.coverUrl) }
    val layout = LocalAdaptiveLayout.current
    val savedLyricHashes by repo.prefs.savedLyricHashesFlow.collectAsStateWithLifecycle(initialValue = emptyMap())
    val persistedSavedLyricHash = savedLyricHashes[song.id]
    val isSongLyricsManuallySaved = playback.lyrics?.source.equals("Manual", ignoreCase = true)

    var showLyrics by remember(song.id) { mutableStateOf(false) }
    var showModeSheet by remember { mutableStateOf(false) }
    var showQueueSheet by remember { mutableStateOf(false) }
    var showSleepSheet by remember { mutableStateOf(false) }
    var showAccompanimentSheet by remember { mutableStateOf(false) }
    var showCommentsSheet by remember(song.id) { mutableStateOf(false) }
    var showLyricSearchSidebar by remember(song.id) { mutableStateOf(false) }
    var showTransferDialog by remember(song.id) { mutableStateOf(false) }

    // Background-prefetch page 1 of hot comments so the count badge appears right away & opening the sheet is instant
    var prefetchedComments by remember(song.id) { mutableStateOf<MuseApiClient.SongCommentsPage?>(null) }
    LaunchedEffect(song.id) {
        prefetchedComments = null
        runCatching {
            repo.api.getSongComments(
                hash = song.kugouHash,
                albumAudioId = song.kugouAlbumAudioId,
                title = song.displayTitle,
                artist = song.displayArtist,
                sort = "hot",
                page = 1,
                pageSize = 20
            )
        }.onSuccess { page ->
            prefetchedComments = page
        }
    }
    val commentBadgeText = remember(prefetchedComments) {
        formatCommentCountBadge(prefetchedComments?.count ?: 0, prefetchedComments?.strCount)
    }

    LaunchedEffect(openAccompanimentSignal) {
        if (openAccompanimentSignal > 0) {
            showAccompanimentSheet = true
            if (!playback.accompaniment.enabled && !playback.accompaniment.isLoading) {
                onEnableAccompaniment(null)
            }
        }
    }

    LaunchedEffect(openSleepTimerSignal) {
        if (openSleepTimerSignal > 0) {
            showSleepSheet = true
        }
    }

    // Layered step-back: Queue -> Lyric Search -> Portrait Full Lyrics (back to Disc Stage) -> Collapse to previous page
    val canStepBackInsidePlayer = showQueueSheet || showLyricSearchSidebar || (!layout.useTheaterPlayer && showLyrics)
    fun handleStepBack() {
        when {
            showQueueSheet -> showQueueSheet = false
            showLyricSearchSidebar -> showLyricSearchSidebar = false
            !layout.useTheaterPlayer && showLyrics -> showLyrics = false
            else -> onCollapse()
        }
    }
    BackHandler(enabled = canStepBackInsidePlayer) {
        handleStepBack()
    }

    fun onSongCloudClick() {
        if (!song.isKugouOnline) {
            repo.emitToast("已在您的云盘曲库中", ToastStyle.INFO)
        } else if (!isAdmin) {
            repo.emitToast("需要管理员权限才能转存到云盘", ToastStyle.WARNING)
        } else {
            showTransferDialog = true
        }
    }

    var coverBitmap by remember(song.id) { mutableStateOf<Bitmap?>(null) }
    val envelopeTheme = remember(coverBitmap) { extractEnvelopeTheme(coverBitmap) }
    val dominantColor = remember(coverBitmap, song.id) {
        extractDominantAccent(coverBitmap, generativePaletteFor("${song.id}:${song.title}").start)
    }
    val vinylPigment = remember(coverBitmap, song.id) {
        extractVinylPigmentPalette(coverBitmap, "${song.id}:${song.title}")
    }

    var dragOffsetY by remember { mutableFloatStateOf(0f) }
    val animatedDragY by animateFloatAsState(
        targetValue = dragOffsetY,
        animationSpec = spring(stiffness = Spring.StiffnessMedium),
        label = "player_drag"
    )

    // Smooth seek slider dragging state
    var isSeeking by remember { mutableStateOf(false) }
    var seekFraction by remember { mutableFloatStateOf(0f) }
    val durationMs = playback.durationMs.coerceAtLeast(1L)
    val currentFraction = if (isSeeking) seekFraction else (playback.positionMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f)
    val displayPositionMs = if (isSeeking) (seekFraction * durationMs).toLong() else playback.positionMs

    val fadePulseAlpha = if (playback.sleepTimer.isFadingOut) {
        val pulse by rememberInfiniteTransition(label = "sleep_btn_pulse").animateFloat(
            initialValue = 0.5f, targetValue = 1f,
            animationSpec = infiniteRepeatable(tween(550), RepeatMode.Reverse),
            label = "sleep_alpha"
        )
        pulse
    } else 1f

    Box(
        modifier = Modifier
            .fillMaxSize()
            .offset { IntOffset(0, animatedDragY.roundToInt().coerceAtLeast(0)) }
    ) {
        PlayerAmbientBackdrop(
            song = song,
            coverFullUrl = coverUrl,
            mode = playback.backgroundMode,
            isPlaying = playback.isPlaying,
            dominantColor = dominantColor,
            onBitmapLoaded = { coverBitmap = it }
        )

        if (layout.useTheaterPlayer) {
            TheaterNowPlayingLayout(
                song = song,
                repo = repo,
                coverUrl = coverUrl,
                playback = playback,
                envelopeTheme = envelopeTheme,
                dominantColor = dominantColor,
                vinylPigment = vinylPigment,
                isFavorite = isFavorite,
                isAdmin = isAdmin,
                isSongLyricsManuallySaved = isSongLyricsManuallySaved,
                persistedSavedLyricHash = persistedSavedLyricHash,
                compact = layout.isCompactLandscape,
                showLyricSearch = showLyricSearchSidebar,
                onSetShowLyricSearch = { showLyricSearchSidebar = it },
                currentFraction = currentFraction,
                displayPositionMs = displayPositionMs,
                durationMs = durationMs,
                fadePulseAlpha = fadePulseAlpha,
                commentBadge = commentBadgeText,
                onOpenModeSheet = { showModeSheet = true },
                onSelectBackgroundMode = onSelectBackgroundMode,
                onOpenAccompanimentSheet = {
                    if (playback.accompaniment.enabled) {
                        showAccompanimentSheet = true
                    } else if (!playback.accompaniment.isLoading) {
                        onEnableAccompaniment(null)
                    }
                },
                onLongPressAccompaniment = { showAccompanimentSheet = true },
                onOpenCommentsSheet = { showCommentsSheet = true },
                onOpenSleepSheet = { showSleepSheet = true },
                onOpenSongActions = { onOpenSongActions(song) },
                onOpenQueue = { showQueueSheet = !showQueueSheet },
                onSongCloudClick = { onSongCloudClick() },
                onSeekFractionChange = {
                    isSeeking = true
                    seekFraction = it
                },
                onSeekFinished = {
                    onSeekTo((seekFraction * durationMs).toLong())
                    isSeeking = false
                },
                onSeekToMs = onSeekTo,
                onTogglePlay = onTogglePlay,
                onNext = onNext,
                onPrevious = onPrevious,
                onCyclePlayMode = onCyclePlayMode,
                onToggleFavorite = onToggleFavorite,
                onRetryLyrics = { onRetryLyrics(song.id) },
                onPreviewLyrics = { res -> onPreviewLyrics(song.id, res) },
                onLyricsSaved = { lrc -> onLyricsSaved(song.id, lrc) },
                onLyricsDeleted = { onLyricsDeleted(song.id) }
            )
        } else {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .statusBarsPadding()
                    .navigationBarsPadding()
                    .padding(bottom = 14.dp)
            ) {
            // Draggable Header Bar
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .pointerInput(Unit) {
                        detectVerticalDragGestures(
                            onDragEnd = {
                                if (dragOffsetY > 180f) onCollapse()
                                dragOffsetY = 0f
                            },
                            onDragCancel = { dragOffsetY = 0f },
                            onVerticalDrag = { _, delta ->
                                dragOffsetY = (dragOffsetY + delta).coerceAtLeast(0f)
                            }
                        )
                    }
            ) {
                Box(
                    modifier = Modifier
                        .align(Alignment.CenterHorizontally)
                        .padding(top = 8.dp, bottom = 6.dp)
                        .width(38.dp)
                        .height(4.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.28f))
                )
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 4.dp)
                ) {
                    // Top-left: Show Back arrow ONLY in Lyrics/Search subviews; when on disc view show active Sleep Timer pill if running, else keep clean!
                    Box(modifier = Modifier.align(Alignment.CenterStart)) {
                        when {
                            showLyrics || showLyricSearchSidebar -> {
                                IconButton(
                                    onClick = { handleStepBack() },
                                    modifier = Modifier
                                        .size(40.dp)
                                        .clip(CircleShape)
                                        .background(Color.White.copy(alpha = 0.1f))
                                ) {
                                    Icon(
                                        Icons.AutoMirrored.Rounded.ArrowBack,
                                        contentDescription = "返回上一层",
                                        tint = Color.White,
                                        modifier = Modifier.size(21.dp)
                                    )
                                }
                            }
                            playback.sleepTimer.isActive -> {
                                Row(
                                    modifier = Modifier
                                        .alpha(if (playback.sleepTimer.isFadingOut) fadePulseAlpha else 1f)
                                        .shadow(10.dp, CircleShape, spotColor = Color(0xFF3B82F6))
                                        .clip(CircleShape)
                                        .background(Brush.verticalGradient(listOf(Color(0xFF3B82F6), Color(0xFF1D4ED8))))
                                        .border(1.dp, Color.White.copy(alpha = 0.3f), CircleShape)
                                        .bouncyClickable(pressedScale = 0.93f) { showSleepSheet = true }
                                        .padding(horizontal = 10.dp, vertical = 7.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Icon(Icons.Rounded.Bedtime, contentDescription = "睡眠定时", tint = Color.White, modifier = Modifier.size(13.dp))
                                    Text(playback.sleepTimer.compactLabel(), style = MonoNumberStyle.copy(fontSize = 11.sp, color = Color.White))
                                }
                            }
                        }
                    }

                    // Center Top Pill: Minimal 8-Mode Stage Picker (no trailing chevron!) <-> "搜索匹配歌词" pill when viewing lyrics
                    Box(modifier = Modifier.align(Alignment.Center)) {
                        AnimatedContent(
                            targetState = showLyrics,
                            transitionSpec = { fadeIn(tween(220)) togetherWith fadeOut(tween(180)) },
                            label = "portrait_top_pill"
                        ) { inLyrics ->
                            if (inLyrics) {
                                Row(
                                    modifier = Modifier
                                        .clip(CircleShape)
                                        .background(Color.White.copy(alpha = 0.14f))
                                        .border(1.dp, Color.White.copy(alpha = 0.22f), CircleShape)
                                        .clickable { showLyricSearchSidebar = true }
                                        .padding(horizontal = 16.dp, vertical = 7.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Icon(Icons.Rounded.Search, contentDescription = null, tint = Color(0xFF93C5FD), modifier = Modifier.size(15.dp))
                                    Text(
                                        text = "搜索匹配歌词",
                                        color = Color.White,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            } else {
                                Row(
                                    modifier = Modifier
                                        .clip(CircleShape)
                                        .background(Color.White.copy(alpha = 0.12f))
                                        .border(1.dp, Color.White.copy(alpha = 0.18f), CircleShape)
                                        .clickable { showModeSheet = true }
                                        .padding(horizontal = 15.dp, vertical = 7.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = Color(0xFF93C5FD), modifier = Modifier.size(15.dp))
                                    Text(
                                        text = playback.backgroundMode.label,
                                        color = Color.White,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }
                        }
                    }

                    IconButton(
                        onClick = { onOpenSongActions(song) },
                        modifier = Modifier
                            .align(Alignment.CenterEnd)
                            .size(40.dp)
                    ) {
                        Icon(Icons.Rounded.MoreHoriz, contentDescription = "歌曲菜单", tint = Color.White, modifier = Modifier.size(24.dp))
                    }
                }
            }

            // Center Stage: Visual Mode <-> Full Lyrics
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
            ) {
                AnimatedContent(
                    targetState = showLyrics,
                    transitionSpec = { fadeIn(tween(280)) togetherWith fadeOut(tween(220)) },
                    label = "stage_or_lyrics"
                ) { lyricsMode ->
                    if (lyricsMode || showLyricSearchSidebar) {
                        FullLyricsView(
                            lyrics = playback.lyrics,
                            isLoading = playback.isLyricsLoading,
                            positionMs = playback.positionMs,
                            compact = showLyricSearchSidebar,
                            onSeekToMs = onSeekTo,
                            onRetry = { onRetryLyrics(song.id) },
                            onOpenLyricSearch = {
                                showLyrics = true
                                showLyricSearchSidebar = true
                            },
                            onTapBackground = {
                                if (showLyricSearchSidebar) showLyricSearchSidebar = false
                                else showLyrics = false
                            }
                        )
                    } else {
                        BoxWithConstraints(
                            modifier = Modifier
                                .fillMaxSize()
                                .clickable(
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null,
                                    onClick = { showLyrics = true }
                                )
                        ) {
                            val stageW = maxWidth
                            val stageH = maxHeight
                            val isPortraitTablet = layout.isTabletPortrait

                            // Dynamically size multi-line lyrics below the vinyl/stage from actual viewport height:
                            // - Compact phones: 1 line pill
                            // - Standard/tall phones: 3 lines
                            // - Portrait tablets: 3, 5, or 7 lines depending on screen height
                            val reservedStageH = if (isPortraitTablet) {
                                minOf(stageW * 0.56f, stageH * 0.50f).coerceIn(330.dp, 450.dp)
                            } else {
                                minOf(stageW * 0.88f, stageH * 0.70f).coerceIn(290.dp, 360.dp)
                            }
                            val freeForLyricsH = (stageH - reservedStageH - 12.dp).coerceAtLeast(44.dp)
                            val rowStepDp = if (isPortraitTablet) 38.dp else 30.dp
                            val rawRows = ((freeForLyricsH - 16.dp) / rowStepDp).toInt()
                            val visibleLyricLines = when {
                                isPortraitTablet && rawRows >= 7 -> 7
                                isPortraitTablet && rawRows >= 5 -> 5
                                rawRows >= 3 -> 3
                                else -> 1
                            }
                            val lyricsPreviewHeightDp = if (visibleLyricLines <= 1) {
                                44.dp
                            } else {
                                (rowStepDp * visibleLyricLines + 14.dp).coerceAtMost(freeForLyricsH)
                            }

                            Column(
                                modifier = Modifier.fillMaxSize(),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.Center
                            ) {
                                Box(
                                    modifier = Modifier
                                        .weight(1f)
                                        .fillMaxWidth()
                                        .pointerInput(Unit) {
                                            detectVerticalDragGestures(
                                                onDragEnd = {
                                                    if (dragOffsetY > 180f) onCollapse()
                                                    dragOffsetY = 0f
                                                },
                                                onDragCancel = { dragOffsetY = 0f },
                                                onVerticalDrag = { _, delta ->
                                                    dragOffsetY = (dragOffsetY + delta).coerceAtLeast(0f)
                                                }
                                            )
                                        },
                                    contentAlignment = Alignment.Center
                                ) {
                                    PlaybackModeStage(
                                        mode = playback.backgroundMode,
                                        song = song,
                                        coverFullUrl = coverUrl,
                                        isPlaying = playback.isPlaying,
                                        isAudiblyReady = playback.isAudiblyReady,
                                        envelopeTheme = envelopeTheme,
                                        dominantColor = dominantColor,
                                        vinylPigment = vinylPigment,
                                        onSelectMode = onSelectBackgroundMode
                                    )
                                }

                                AdaptiveStageLyricsPreview(
                                    lyrics = playback.lyrics,
                                    isLoading = playback.isLyricsLoading,
                                    positionMs = playback.positionMs,
                                    visibleLines = visibleLyricLines,
                                    containerHeight = lyricsPreviewHeightDp,
                                    isTablet = isPortraitTablet,
                                    onTapLyrics = { showLyrics = true },
                                    onTapSearchLyrics = {
                                        showLyrics = true
                                        showLyricSearchSidebar = true
                                    },
                                    modifier = Modifier.padding(bottom = if (visibleLyricLines > 1) 4.dp else 0.dp)
                                )
                            }
                        }
                    }
                }
            }

            // Bottom Section: Either Playback Controls OR Half-Screen Bottom Lyric Search Panel (top half keeps live centered lyrics!)
            if (showLyricSearchSidebar) {
                Box(
                    modifier = Modifier
                        .weight(1.22f)
                        .fillMaxWidth()
                        .padding(horizontal = 10.dp, vertical = 4.dp)
                ) {
                    LyricSearchSidebar(
                        song = song,
                        repo = repo,
                        isAdmin = isAdmin,
                        isSongLyricsManuallySaved = isSongLyricsManuallySaved,
                        persistedSavedHash = persistedSavedLyricHash,
                        currentLyricLine = null,
                        showPreviewStrip = false,
                        onSelectLyrics = { result ->
                            onPreviewLyrics(song.id, result)
                            showLyrics = true
                        },
                        onLyricsSaved = { lrc -> onLyricsSaved(song.id, lrc) },
                        onLyricsDeleted = { onLyricsDeleted(song.id) },
                        onClose = { showLyricSearchSidebar = false },
                        modifier = Modifier.fillMaxSize()
                    )
                }
            } else {
            // Song Metadata Row + Sleep Timer + Favorite + Lyrics Toggle (elegantly width-capped on Portrait Tablet)
            Column(
                modifier = Modifier
                    .align(Alignment.CenterHorizontally)
                    .then(if (layout.isTabletPortrait) Modifier.widthIn(max = 560.dp) else Modifier)
                    .fillMaxWidth()
            ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            text = song.displayTitle,
                            color = Color.White,
                            style = MaterialTheme.typography.headlineSmall,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false)
                        )
                        QualityPillBadge(song.qualityBadge, isLossless = song.isLossless, darkSurface = true)
                        SongCloudLibraryIcon(
                            inCloud = !song.isKugouOnline,
                            onClick = { onSongCloudClick() }
                        )
                    }
                    Spacer(Modifier.height(3.dp))
                    Text(
                        text = "${song.displayArtist} · ${song.displayAlbum}",
                        color = Color.White.copy(alpha = 0.65f),
                        style = MaterialTheme.typography.bodyMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                // Golden Trio beside Metadata: Comments (💬 + count) · Accompaniment Mic (🎤) · Favorite (❤️)
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    CommentCountGlassButton(
                        badgeText = commentBadgeText,
                        size = 38.dp,
                        onClick = { showCommentsSheet = true }
                    )

                    // Accompaniment / Karaoke Mode button: 1-tap starts directly with calm breathing blue aura!
                    // Tap again while active (or long-press anytime) to open ratio/search control sheet.
                    BreathingAccompanimentMicButton(
                        active = playback.accompaniment.enabled,
                        loading = playback.accompaniment.isLoading,
                        size = 38.dp,
                        onClick = {
                            if (playback.accompaniment.enabled) {
                                showAccompanimentSheet = true
                            } else if (!playback.accompaniment.isLoading) {
                                onEnableAccompaniment(null)
                            }
                        },
                        onLongClick = { showAccompanimentSheet = true }
                    )

                    // Favorite heart
                    SculptedGlassIconButton(
                        onClick = onToggleFavorite,
                        size = 38.dp,
                        highlighted = isFavorite,
                        highlightColor = Color(0xFFF43F5E)
                    ) {
                        Icon(
                            imageVector = if (isFavorite) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                            contentDescription = "喜欢",
                            tint = if (isFavorite) Color(0xFFFB7185) else Color.White.copy(alpha = 0.85f),
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }
            }

            // Sleek Sculpted 3D Progress Slider + Monospace Timestamps
            Column(modifier = Modifier.padding(horizontal = 24.dp)) {
                Slider(
                    value = currentFraction,
                    onValueChange = {
                        isSeeking = true
                        seekFraction = it
                    },
                    onValueChangeFinished = {
                        onSeekTo((seekFraction * durationMs).toLong())
                        isSeeking = false
                    },
                    thumb = {
                        Box(
                            modifier = Modifier
                                .size(16.dp)
                                .shadow(8.dp, CircleShape, spotColor = Color(0xFF60A5FA), ambientColor = Color.Black)
                                .clip(CircleShape)
                                .background(
                                    Brush.radialGradient(
                                        listOf(Color.White, Color(0xFFDBEAFE), Color(0xFF93C5FD))
                                    )
                                )
                                .border(1.dp, Color.White.copy(alpha = 0.9f), CircleShape)
                        )
                    },
                    track = { sliderState ->
                        val frac = sliderState.value.coerceIn(0f, 1f)
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(6.dp)
                                .clip(CircleShape)
                                .background(Color.White.copy(alpha = 0.14f))
                                .border(0.5.dp, Color.White.copy(alpha = 0.12f), CircleShape)
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxHeight()
                                    .fillMaxWidth(frac)
                                    .clip(CircleShape)
                                    .background(
                                        Brush.horizontalGradient(
                                            listOf(Color(0xFF3B82F6), Color(0xFF60A5FA), Color(0xFF93C5FD))
                                        )
                                    )
                            )
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                )
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .offset(y = (-6).dp)
                        .padding(horizontal = 2.dp),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = formatDurationMs(displayPositionMs),
                        style = MonoNumberStyle.copy(fontSize = 11.sp),
                        color = Color.White.copy(alpha = 0.68f)
                    )
                    Text(
                        text = formatDurationMs(durationMs),
                        style = MonoNumberStyle.copy(fontSize = 11.sp),
                        color = Color.White.copy(alpha = 0.68f)
                    )
                }
            }

            // Sculpted 3D Transport Controls Row
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 22.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                val playModeIcon = when (playback.playMode) {
                    PlayMode.SEQUENCE -> Icons.Rounded.Repeat
                    PlayMode.SHUFFLE -> Icons.Rounded.Shuffle
                    PlayMode.SINGLE_LOOP -> Icons.Rounded.RepeatOne
                }
                SculptedGlassIconButton(onClick = onCyclePlayMode, size = 44.dp) {
                    Icon(playModeIcon, contentDescription = playback.playMode.label, tint = Color.White.copy(alpha = 0.88f), modifier = Modifier.size(21.dp))
                }

                SculptedGlassIconButton(onClick = onPrevious, size = 54.dp, elevated = true) {
                    Icon(Icons.Rounded.SkipPrevious, contentDescription = "上一首", tint = Color.White, modifier = Modifier.size(30.dp))
                }

                // Sculpted 3D Glass-Dome Hero Play/Pause Button
                Box(
                    modifier = Modifier
                        .size(78.dp)
                        .shadow(24.dp, CircleShape, spotColor = Color(0xFF2563EB), ambientColor = Color(0xCC000000))
                        .clip(CircleShape)
                        .background(
                            Brush.verticalGradient(
                                listOf(Color(0xFF60A5FA), Color(0xFF3B82F6), Color(0xFF1D4ED8))
                            )
                        )
                        .border(
                            width = 1.6.dp,
                            brush = Brush.verticalGradient(
                                listOf(Color.White.copy(alpha = 0.62f), Color.White.copy(alpha = 0.14f), Color.Black.copy(alpha = 0.28f))
                            ),
                            shape = CircleShape
                        )
                        .bouncyClickable(pressedScale = 0.91f, haptic = true, onClick = onTogglePlay),
                    contentAlignment = Alignment.Center
                ) {
                    // Top dome specular crescent sheen for true 3D tactile volume
                    Box(
                        modifier = Modifier
                            .align(Alignment.TopCenter)
                            .padding(top = 4.dp)
                            .fillMaxWidth(0.68f)
                            .height(24.dp)
                            .clip(CircleShape)
                            .background(
                                Brush.verticalGradient(
                                    listOf(Color.White.copy(alpha = 0.36f), Color.Transparent)
                                )
                            )
                    )
                    if (playback.isBuffering) {
                        CircularProgressIndicator(color = Color.White, strokeWidth = 2.8.dp, modifier = Modifier.size(30.dp))
                    } else {
                        Icon(
                            imageVector = if (playback.isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                            contentDescription = "播放/暂停",
                            tint = Color.White,
                            modifier = Modifier.size(38.dp)
                        )
                    }
                }

                SculptedGlassIconButton(onClick = onNext, size = 54.dp, elevated = true) {
                    Icon(Icons.Rounded.SkipNext, contentDescription = "下一首", tint = Color.White, modifier = Modifier.size(30.dp))
                }

                SculptedGlassIconButton(onClick = { showQueueSheet = !showQueueSheet }, size = 44.dp) {
                    Icon(Icons.AutoMirrored.Rounded.QueueMusic, contentDescription = "播放队列", tint = Color.White.copy(alpha = 0.88f), modifier = Modifier.size(21.dp))
                }
            }
            }
            }
        }
        }

        // Web-Inspired Floating Frosted Obsidian Playback Queue Overlay
        AnimatedVisibility(
            visible = showQueueSheet,
            enter = fadeIn(tween(200)),
            exit = fadeOut(tween(160))
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = if (layout.useTheaterPlayer) 0.22f else 0.45f))
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = { showQueueSheet = false }
                    )
            )
        }
        AnimatedVisibility(
            visible = showQueueSheet,
            enter = slideInHorizontally(
                initialOffsetX = { it / 2 },
                animationSpec = spring(dampingRatio = 0.86f, stiffness = Spring.StiffnessMediumLow)
            ) + fadeIn(tween(220)),
            exit = slideOutHorizontally(targetOffsetX = { it / 2 }, animationSpec = tween(200)) + fadeOut(tween(160)),
            modifier = Modifier
                .align(if (layout.useTheaterPlayer) Alignment.BottomEnd else Alignment.BottomCenter)
                .navigationBarsPadding()
                .padding(
                    end = if (layout.useTheaterPlayer) 18.dp else 14.dp,
                    start = if (layout.useTheaterPlayer) 0.dp else 14.dp,
                    bottom = if (layout.useTheaterPlayer) (if (layout.isCompactLandscape) 12.dp else 22.dp) else 16.dp
                )
        ) {
            FloatingWebQueueCard(
                currentSong = song,
                queue = playback.queue,
                playNextIds = playback.playNextIds,
                playMode = playback.playMode,
                isPlaying = playback.isPlaying,
                coverResolver = coverResolver,
                isWide = layout.useTheaterPlayer,
                compactHeight = layout.isCompactLandscape,
                onPlay = onPlayFromQueue,
                onRemove = onRemoveFromQueue,
                onClear = onClearQueue,
                onCyclePlayMode = onCyclePlayMode,
                onClose = { showQueueSheet = false }
            )
        }
    }

    if (showTransferDialog && song.isKugouOnline) {
        KugouTransferDestinationDialog(
            song = song,
            repo = repo,
            onDismiss = { showTransferDialog = false },
            onQueued = { showTransferDialog = false }
        )
    }

    // --- 8-Mode Visual Stage Picker Bottom Sheet ---
    if (showModeSheet) {
        ModalBottomSheet(
            onDismissRequest = { showModeSheet = false },
            containerColor = Color(0xFF0F172A),
            contentColor = Color.White,
            shape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 8.dp)
            ) {
                Text("选择播放舞台氛围", style = MaterialTheme.typography.titleLarge, color = Color.White)
                Text("9 种净界专属视觉模式，支持左右滑动自然切换", style = MaterialTheme.typography.bodySmall, color = Color(0xFF94A3B8))
                Spacer(Modifier.height(16.dp))
                LazyVerticalGrid(
                    columns = GridCells.Fixed(2),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    contentPadding = PaddingValues(bottom = 12.dp),
                    modifier = Modifier.heightIn(max = 520.dp)
                ) {
                    items(BackgroundMode.entries) { m ->
                        val selected = m == playback.backgroundMode
                        Surface(
                            onClick = {
                                onSelectBackgroundMode(m)
                                showModeSheet = false
                            },
                            shape = RoundedCornerShape(20.dp),
                            color = if (selected) Color(0x382563EB) else Color(0xFF1E293B),
                            border = BorderStroke(
                                width = if (selected) 1.5.dp else 1.dp,
                                color = if (selected) Color(0xFF60A5FA) else Color.White.copy(alpha = 0.08f)
                            )
                        ) {
                            Column(modifier = Modifier.padding(14.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(m.label, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = Color.White)
                                    if (selected) {
                                        Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = Color(0xFF60A5FA), modifier = Modifier.size(18.dp))
                                    } else if (m.badge != null) {
                                        Box(
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .background(Color(0x40F472B6))
                                                .padding(horizontal = 6.dp, vertical = 2.dp)
                                        ) {
                                            Text(m.badge, color = Color(0xFFFBCFE8), fontSize = 9.sp, fontWeight = FontWeight.Bold)
                                        }
                                    }
                                }
                                Spacer(Modifier.height(4.dp))
                                Text(m.subtitle, fontSize = 11.sp, color = Color(0xFF94A3B8), maxLines = 2, lineHeight = 15.sp)
                            }
                        }
                    }
                }
                Spacer(Modifier.height(18.dp))
            }
        }
    }

    // --- Accompaniment / Karaoke Control Sheet (Dual-Track MKV + Keyword Search + Vocal Slider) ---
    if (showAccompanimentSheet) {
        AccompanimentControlSheet(
            song = song,
            repo = repo,
            accompaniment = playback.accompaniment,
            onEnable = { candidate -> onEnableAccompaniment(candidate) },
            onDisable = onDisableAccompaniment,
            onSetVocalRatio = onSetVocalRatio,
            onSetPureVocalOnly = onSetPureVocalOnly,
            onDismiss = { showAccompanimentSheet = false }
        )
    }

    // --- KuGou Song Comments Sheet (Hot / Top Liked / Newest + Floor Replies + Zero-Jank Scroll) ---
    if (showCommentsSheet) {
        val onHotPageLoadedStable = remember(song.id) { { page: MuseApiClient.SongCommentsPage -> prefetchedComments = page } }
        val onDismissCommentsStable = remember(song.id) { { showCommentsSheet = false } }
        val onCommentErrorToast = remember(repo) { { msg: String -> repo.emitToast(msg, ToastStyle.ERROR) } }
        SongCommentsSheet(
            songId = song.id,
            songTitle = song.displayTitle,
            songArtist = song.displayArtist,
            kugouHash = song.kugouHash,
            kugouAlbumAudioId = song.kugouAlbumAudioId,
            api = repo.api,
            initialHotPage = prefetchedComments,
            onHotPageLoaded = onHotPageLoadedStable,
            onErrorToast = onCommentErrorToast,
            onDismiss = onDismissCommentsStable
        )
    }

    // --- Sleep Timer Bottom Sheet ---
    if (showSleepSheet) {
        var customMinutes by remember { mutableStateOf("") }
        ModalBottomSheet(
            onDismissRequest = { showSleepSheet = false },
            containerColor = Color(0xFF0F172A),
            contentColor = Color.White,
            shape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .padding(horizontal = 22.dp, vertical = 8.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text("睡眠定时", style = MaterialTheme.typography.titleLarge, color = Color.White)
                        Text("到期前最后 5 秒音量柔和渐弱后暂停", style = MaterialTheme.typography.bodySmall, color = Color(0xFF94A3B8))
                    }
                    if (playback.sleepTimer.isActive) {
                        TextButton(onClick = {
                            onCancelSleepTimer()
                            showSleepSheet = false
                        }) {
                            Text("关闭定时", color = Color(0xFFFB7185), fontWeight = FontWeight.Bold)
                        }
                    }
                }
                Spacer(Modifier.height(16.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    listOf(15, 30, 45, 60).forEach { mins ->
                        Surface(
                            onClick = {
                                onSetSleepMinutes(mins)
                                showSleepSheet = false
                            },
                            shape = RoundedCornerShape(18.dp),
                            color = Color(0xFF1E293B),
                            border = BorderStroke(1.dp, Color.White.copy(alpha = 0.08f)),
                            modifier = Modifier.weight(1f)
                        ) {
                            Column(
                                modifier = Modifier.padding(vertical = 14.dp),
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                Text("$mins", style = MonoNumberStyle.copy(fontSize = 18.sp, fontWeight = FontWeight.Bold), color = Color.White)
                                Text("分钟", fontSize = 11.sp, color = Color(0xFF94A3B8))
                            }
                        }
                    }
                }
                Spacer(Modifier.height(12.dp))
                Surface(
                    onClick = {
                        onSetSleepEndOfTrack()
                        showSleepSheet = false
                    },
                    shape = RoundedCornerShape(18.dp),
                    color = Color(0xFF1E293B),
                    border = BorderStroke(1.dp, Color.White.copy(alpha = 0.08f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Icon(Icons.Rounded.MusicOff, contentDescription = null, tint = Color(0xFF60A5FA))
                            Text("播完当前曲目后暂停", color = Color.White, fontWeight = FontWeight.SemiBold)
                        }
                        if (playback.sleepTimer is SleepTimerState.EndOfTrack) {
                            Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = Color(0xFF60A5FA))
                        }
                    }
                }
                Spacer(Modifier.height(12.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = customMinutes,
                        onValueChange = { if (it.length <= 3 && it.all(Char::isDigit)) customMinutes = it },
                        placeholder = { Text("自定义 1–180 分钟", color = Color(0xFF64748B)) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedTextColor = Color.White,
                            unfocusedTextColor = Color.White,
                            focusedBorderColor = Color(0xFF60A5FA),
                            unfocusedBorderColor = Color(0xFF334155)
                        ),
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.weight(1f)
                    )
                    Button(
                        onClick = {
                            val parsed = customMinutes.toIntOrNull()
                            if (parsed != null && parsed in 1..180) {
                                onSetSleepMinutes(parsed)
                                showSleepSheet = false
                            }
                        },
                        enabled = (customMinutes.toIntOrNull() ?: 0) in 1..180,
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.height(52.dp)
                    ) {
                        Text("启动")
                    }
                }
                Spacer(Modifier.height(20.dp))
            }
        }
    }
}

/**
 * Serene breathing sky-blue aura microphone button for Accompaniment Mode:
 * - 1-tap starts accompaniment directly without interrupting lyrics/disc view
 * - Active state emits a gentle breathing blue halo (calm, zero harsh red tension)
 * - Tap again while active (or long-press anytime) opens the ratio/search sheet
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun BreathingAccompanimentMicButton(
    active: Boolean,
    loading: Boolean,
    size: Dp,
    onClick: () -> Unit,
    onLongClick: () -> Unit
) {
    val glowing = active || loading
    val infinite = rememberInfiniteTransition(label = "acc_blue_breath")
    val breathScale by infinite.animateFloat(
        initialValue = 0.96f,
        targetValue = 1.28f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 2400, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "acc_halo_scale"
    )
    val breathAlpha by infinite.animateFloat(
        initialValue = 0.20f,
        targetValue = 0.56f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 2400, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "acc_halo_alpha"
    )

    Box(
        modifier = Modifier.size(size),
        contentAlignment = Alignment.Center
    ) {
        if (glowing) {
            // Soft outer breathing sky-blue ambient halo
            Box(
                modifier = Modifier
                    .matchParentSize()
                    .scale(breathScale)
                    .alpha(breathAlpha)
                    .clip(CircleShape)
                    .background(
                        Brush.radialGradient(
                            colors = listOf(
                                Color(0xFF60A5FA),
                                Color(0x8838BDF8),
                                Color.Transparent
                            )
                        )
                    )
            )
        }

        val topFill = if (glowing) Color(0x663B82F6) else Color.White.copy(alpha = 0.14f)
        val bottomFill = if (glowing) Color(0x382563EB) else Color.White.copy(alpha = 0.05f)
        val topBorder = if (glowing) Color(0xCC93C5FD) else Color.White.copy(alpha = 0.28f)

        Box(
            modifier = Modifier
                .size(size)
                .shadow(
                    elevation = if (glowing) 12.dp else 8.dp,
                    shape = CircleShape,
                    ambientColor = Color(0x99000000),
                    spotColor = if (glowing) Color(0xFF3B82F6) else Color(0xAA000000)
                )
                .clip(CircleShape)
                .background(Brush.verticalGradient(listOf(topFill, bottomFill)))
                .border(
                    width = 1.dp,
                    brush = Brush.verticalGradient(listOf(topBorder, Color.White.copy(alpha = 0.08f), Color.Black.copy(alpha = 0.20f))),
                    shape = CircleShape
                )
                .combinedClickable(
                    onClick = onClick,
                    onLongClick = onLongClick
                ),
            contentAlignment = Alignment.Center
        ) {
            if (loading) {
                CircularProgressIndicator(
                    color = Color(0xFFBAE6FD),
                    strokeWidth = 2.dp,
                    modifier = Modifier.size(16.dp)
                )
            } else {
                Icon(
                    imageVector = Icons.Rounded.MicExternalOn,
                    contentDescription = "伴奏模式",
                    tint = if (active) Color(0xFFE0F2FE) else Color.White.copy(alpha = 0.84f),
                    modifier = Modifier.size(if (size <= 34.dp) 17.dp else 19.dp)
                )
            }
        }
    }
}

/**
 * Tactile 3D sculpted frosted-glass circular button with top-rim specular bevel & soft drop shadow.
 */
@Composable
private fun SculptedGlassIconButton(
    onClick: () -> Unit,
    size: Dp,
    elevated: Boolean = false,
    highlighted: Boolean = false,
    highlightColor: Color = Color(0xFF3B82F6),
    content: @Composable BoxScope.() -> Unit
) {
    val topFill = when {
        highlighted -> highlightColor.copy(alpha = 0.34f)
        elevated -> Color.White.copy(alpha = 0.22f)
        else -> Color.White.copy(alpha = 0.14f)
    }
    val bottomFill = when {
        highlighted -> highlightColor.copy(alpha = 0.14f)
        elevated -> Color.White.copy(alpha = 0.08f)
        else -> Color.White.copy(alpha = 0.05f)
    }
    val topBorder = when {
        highlighted -> highlightColor.copy(alpha = 0.65f)
        elevated -> Color.White.copy(alpha = 0.42f)
        else -> Color.White.copy(alpha = 0.28f)
    }

        Box(
            modifier = Modifier
                .size(size)
                .shadow(
                    elevation = if (elevated) 14.dp else 8.dp,
                    shape = CircleShape,
                    ambientColor = Color(0x99000000),
                    spotColor = if (highlighted) highlightColor else Color(0xAA000000)
                )
                .clip(CircleShape)
                .background(Brush.verticalGradient(listOf(topFill, bottomFill)))
                .border(
                    width = 1.dp,
                    brush = Brush.verticalGradient(listOf(topBorder, Color.White.copy(alpha = 0.06f), Color.Black.copy(alpha = 0.22f))),
                    shape = CircleShape
                )
                .bouncyClickable(pressedScale = 0.90f, haptic = true, onClick = onClick),
            contentAlignment = Alignment.Center,
            content = content
        )
}

/**
 * Dual-pane / 3-pane Theater Now Playing layout for Tablet & Phone Landscape:
 * - Top bar: Collapse (left), centered "播放 | 歌词" pill, top-right icon trio (Stage ✨, Sleep 🌙, More ⋯)
 * - Clicking "歌词" smoothly shifts the live scrolling lyrics left and reveals the compact Lyric Search Sidebar
 *   right beside it with ZERO overlap so the user can compare lyrics live line-by-line!
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TheaterNowPlayingLayout(
    song: Song,
    repo: MuseRepository,
    coverUrl: String?,
    playback: PlaybackUiState,
    envelopeTheme: EnvelopeTheme,
    dominantColor: Color,
    vinylPigment: VinylPigmentPalette,
    isFavorite: Boolean,
    isAdmin: Boolean,
    isSongLyricsManuallySaved: Boolean,
    persistedSavedLyricHash: String?,
    compact: Boolean,
    showLyricSearch: Boolean,
    onSetShowLyricSearch: (Boolean) -> Unit,
    currentFraction: Float,
    displayPositionMs: Long,
    durationMs: Long,
    fadePulseAlpha: Float,
    commentBadge: String?,
    onOpenModeSheet: () -> Unit,
    onSelectBackgroundMode: (BackgroundMode) -> Unit,
    onOpenAccompanimentSheet: () -> Unit,
    onLongPressAccompaniment: () -> Unit,
    onOpenCommentsSheet: () -> Unit,
    onOpenSleepSheet: () -> Unit,
    onOpenSongActions: () -> Unit,
    onOpenQueue: () -> Unit,
    onSongCloudClick: () -> Unit,
    onSeekFractionChange: (Float) -> Unit,
    onSeekFinished: () -> Unit,
    onSeekToMs: (Long) -> Unit,
    onTogglePlay: () -> Unit,
    onNext: () -> Unit,
    onPrevious: () -> Unit,
    onCyclePlayMode: () -> Unit,
    onToggleFavorite: () -> Unit,
    onRetryLyrics: () -> Unit,
    onPreviewLyrics: (LyricsResult) -> Unit,
    onLyricsSaved: (String) -> Unit,
    onLyricsDeleted: () -> Unit
) {
    val leftWeight by animateFloatAsState(
        targetValue = if (showLyricSearch) 0.34f else 0.46f,
        animationSpec = spring(dampingRatio = 0.88f, stiffness = Spring.StiffnessMediumLow),
        label = "theater_left_w"
    )
    val lyricsWeight by animateFloatAsState(
        targetValue = if (showLyricSearch) 0.34f else 0.54f,
        animationSpec = spring(dampingRatio = 0.88f, stiffness = Spring.StiffnessMediumLow),
        label = "theater_mid_w"
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding()
            .navigationBarsPadding()
            .displayCutoutPadding()
            .padding(
                start = if (compact) 12.dp else 22.dp,
                end = if (showLyricSearch) 10.dp else (if (compact) 14.dp else 22.dp),
                top = if (compact) 6.dp else 12.dp,
                bottom = if (compact) 6.dp else 12.dp
            )
    ) {
        // Top Header Bar: Active Sleep Timer Pill (left, only when active), "播放 | 歌词" Capsule (dead-center!), Top-right Icons (💬 🎤 ✨ ⋯)
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(end = if (showLyricSearch) 8.dp else 0.dp)
        ) {
            if (playback.sleepTimer.isActive) {
                Row(
                    modifier = Modifier
                        .align(Alignment.CenterStart)
                        .alpha(if (playback.sleepTimer.isFadingOut) fadePulseAlpha else 1f)
                        .clip(CircleShape)
                        .background(Brush.verticalGradient(listOf(Color(0xFF3B82F6), Color(0xFF1D4ED8))))
                        .border(1.dp, Color.White.copy(alpha = 0.28f), CircleShape)
                        .clickable(onClick = onOpenSleepSheet)
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Icon(Icons.Rounded.Bedtime, contentDescription = "睡眠定时", tint = Color.White, modifier = Modifier.size(13.dp))
                    Text(playback.sleepTimer.compactLabel(), style = MonoNumberStyle.copy(fontSize = 10.5.sp, color = Color.White))
                }
            }

            // Dead-center "播放 | 歌词" Segmented Capsule (no count!)
            Row(
                modifier = Modifier
                    .align(Alignment.Center)
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.12f))
                    .border(1.dp, Color.White.copy(alpha = 0.18f), CircleShape)
                    .padding(3.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                listOf("播放" to false, "歌词" to true).forEach { (label, opensSearch) ->
                    val sel = showLyricSearch == opensSearch
                    Box(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(if (sel) Color.White.copy(alpha = 0.24f) else Color.Transparent)
                            .clickable { onSetShowLyricSearch(opensSearch) }
                            .padding(horizontal = if (compact) 16.dp else 22.dp, vertical = if (compact) 5.dp else 6.dp)
                    ) {
                        Text(
                            text = label,
                            color = if (sel) Color.White else Color.White.copy(alpha = 0.68f),
                            fontSize = if (compact) 12.sp else 13.sp,
                            fontWeight = if (sel) FontWeight.Bold else FontWeight.Medium
                        )
                    }
                }
            }

            // Top-right: Comments + Accompaniment Mic + Visual Stage Mode Picker + Song Menu (Sleep Timer lives in ⋯)
            Row(
                modifier = Modifier.align(Alignment.CenterEnd),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                CommentCountGlassButton(
                    badgeText = commentBadge,
                    size = if (compact) 34.dp else 38.dp,
                    onClick = onOpenCommentsSheet
                )

                BreathingAccompanimentMicButton(
                    active = playback.accompaniment.enabled,
                    loading = playback.accompaniment.isLoading,
                    size = if (compact) 34.dp else 38.dp,
                    onClick = onOpenAccompanimentSheet,
                    onLongClick = onLongPressAccompaniment
                )

                SculptedGlassIconButton(onClick = onOpenModeSheet, size = if (compact) 34.dp else 38.dp) {
                    Icon(Icons.Rounded.AutoAwesome, contentDescription = "切换播放样式", tint = Color(0xFF93C5FD), modifier = Modifier.size(if (compact) 17.dp else 18.dp))
                }

                IconButton(
                    onClick = onOpenSongActions,
                    modifier = Modifier.size(if (compact) 34.dp else 38.dp)
                ) {
                    Icon(Icons.Rounded.MoreHoriz, contentDescription = "歌曲菜单", tint = Color.White, modifier = Modifier.size(22.dp))
                }
            }
        }

        Spacer(Modifier.height(if (compact) 4.dp else 10.dp))

        // Main Adaptive Theater Body (smoothly shifts lyrics left & docks Lyric Search Sidebar on right with ZERO overlap!)
        Row(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(if (compact) 12.dp else (if (showLyricSearch) 14.dp else 24.dp)),
            verticalAlignment = Alignment.CenterVertically
        ) {
            // LEFT PANE: Hero Visual Stage (+ Controls on Tablet); collapses cleanly in narrow Phone Landscape when searching lyrics
            if (!(compact && showLyricSearch)) {
                Column(
                    modifier = Modifier
                        .weight(if (compact) 0.42f else leftWeight)
                        .fillMaxHeight(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxWidth(),
                        contentAlignment = Alignment.Center
                    ) {
                        PlaybackModeStage(
                            mode = playback.backgroundMode,
                            song = song,
                            coverFullUrl = coverUrl,
                            isPlaying = playback.isPlaying,
                            isAudiblyReady = playback.isAudiblyReady,
                            envelopeTheme = envelopeTheme,
                            dominantColor = dominantColor,
                            vinylPigment = vinylPigment,
                            onSelectMode = onSelectBackgroundMode,
                            modifier = Modifier.fillMaxSize()
                        )
                    }

                    if (!compact) {
                        Spacer(Modifier.height(10.dp))
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                                    Text(
                                        text = song.displayTitle,
                                        color = Color.White,
                                        style = MaterialTheme.typography.headlineSmall,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f, fill = false)
                                    )
                                    QualityPillBadge(song.qualityBadge, isLossless = song.isLossless, darkSurface = true)
                                    SongCloudLibraryIcon(
                                        inCloud = !song.isKugouOnline,
                                        onClick = onSongCloudClick
                                    )
                                }
                                Spacer(Modifier.height(2.dp))
                                Text(
                                    text = "${song.displayArtist} · ${song.displayAlbum}",
                                    color = Color.White.copy(alpha = 0.68f),
                                    style = MaterialTheme.typography.bodyMedium,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            SculptedGlassIconButton(
                                onClick = onToggleFavorite,
                                size = 40.dp,
                                highlighted = isFavorite,
                                highlightColor = Color(0xFFF43F5E)
                            ) {
                                Icon(
                                    if (isFavorite) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                                    contentDescription = "喜欢",
                                    tint = if (isFavorite) Color(0xFFFB7185) else Color.White.copy(alpha = 0.88f),
                                    modifier = Modifier.size(20.dp)
                                )
                            }
                        }

                        Spacer(Modifier.height(6.dp))
                        TheaterProgressSlider(
                            fraction = currentFraction,
                            displayPositionMs = displayPositionMs,
                            durationMs = durationMs,
                            compact = false,
                            onValueChange = onSeekFractionChange,
                            onValueChangeFinished = onSeekFinished
                        )

                        Spacer(Modifier.height(6.dp))
                        TheaterTransportControls(
                            playMode = playback.playMode,
                            isPlaying = playback.isPlaying,
                            isBuffering = playback.isBuffering,
                            compact = false,
                            onCyclePlayMode = onCyclePlayMode,
                            onPrevious = onPrevious,
                            onTogglePlay = onTogglePlay,
                            onNext = onNext,
                            onToggleQueue = onOpenQueue
                        )
                    }
                }
            }

            // MIDDLE/RIGHT PANE: Live Synced Lyrics (100% unobstructed even while Lyric Search Sidebar is open!)
            Column(
                modifier = Modifier
                    .weight(if (compact) (if (showLyricSearch) 0.48f else 0.58f) else lyricsWeight)
                    .fillMaxHeight()
            ) {
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                ) {
                    FullLyricsView(
                        lyrics = playback.lyrics,
                        isLoading = playback.isLyricsLoading,
                        positionMs = playback.positionMs,
                        compact = compact || showLyricSearch,
                        onSeekToMs = onSeekToMs,
                        onRetry = onRetryLyrics,
                        onOpenLyricSearch = { onSetShowLyricSearch(true) },
                        onTapBackground = {}
                    )
                }

                // Compact Phone Landscape Metadata + Seek + Controls anchored neatly below Lyrics
                if (compact) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(
                                    text = song.displayTitle,
                                    color = Color.White,
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.Bold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f, fill = false)
                                )
                                QualityPillBadge(song.qualityBadge, isLossless = song.isLossless, darkSurface = true)
                                SongCloudLibraryIcon(
                                    inCloud = !song.isKugouOnline,
                                    onClick = onSongCloudClick
                                )
                            }
                            Text(
                                text = song.displayArtist,
                                color = Color.White.copy(alpha = 0.65f),
                                fontSize = 11.5.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        SculptedGlassIconButton(
                            onClick = onToggleFavorite,
                            size = 34.dp,
                            highlighted = isFavorite,
                            highlightColor = Color(0xFFF43F5E)
                        ) {
                            Icon(
                                if (isFavorite) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                                contentDescription = "喜欢",
                                tint = if (isFavorite) Color(0xFFFB7185) else Color.White.copy(alpha = 0.85f),
                                modifier = Modifier.size(17.dp)
                            )
                        }
                    }

                    TheaterProgressSlider(
                        fraction = currentFraction,
                        displayPositionMs = displayPositionMs,
                        durationMs = durationMs,
                        compact = true,
                        onValueChange = onSeekFractionChange,
                        onValueChangeFinished = onSeekFinished
                    )

                    TheaterTransportControls(
                        playMode = playback.playMode,
                        isPlaying = playback.isPlaying,
                        isBuffering = playback.isBuffering,
                        compact = true,
                        onCyclePlayMode = onCyclePlayMode,
                        onPrevious = onPrevious,
                        onTogglePlay = onTogglePlay,
                        onNext = onNext,
                        onToggleQueue = onOpenQueue
                    )
                }
            }

            // RIGHT DOCKED PANE: Snug Lyric Search Sidebar beside unobstructed Lyrics (minimal right blank!)
            AnimatedVisibility(
                visible = showLyricSearch,
                enter = expandHorizontally(expandFrom = Alignment.End, animationSpec = spring(dampingRatio = 0.88f, stiffness = Spring.StiffnessMediumLow)) + fadeIn(tween(200)),
                exit = shrinkHorizontally(shrinkTowards = Alignment.End, animationSpec = tween(220)) + fadeOut(tween(160))
            ) {
                LyricSearchSidebar(
                    song = song,
                    repo = repo,
                    isAdmin = isAdmin,
                    isSongLyricsManuallySaved = isSongLyricsManuallySaved,
                    persistedSavedHash = persistedSavedLyricHash,
                    currentLyricLine = null,
                    showPreviewStrip = false,
                    onSelectLyrics = onPreviewLyrics,
                    onLyricsSaved = onLyricsSaved,
                    onLyricsDeleted = onLyricsDeleted,
                    onClose = { onSetShowLyricSearch(false) },
                    modifier = Modifier
                        .width(if (compact) 300.dp else 328.dp)
                        .fillMaxHeight()
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TheaterProgressSlider(
    fraction: Float,
    displayPositionMs: Long,
    durationMs: Long,
    compact: Boolean,
    onValueChange: (Float) -> Unit,
    onValueChangeFinished: () -> Unit
) {
    Column(modifier = Modifier.fillMaxWidth().padding(horizontal = if (compact) 0.dp else 6.dp)) {
        Slider(
            value = fraction,
            onValueChange = onValueChange,
            onValueChangeFinished = onValueChangeFinished,
            thumb = {
                Box(
                    modifier = Modifier
                        .size(if (compact) 13.dp else 15.dp)
                        .shadow(6.dp, CircleShape, spotColor = Color(0xFF60A5FA))
                        .clip(CircleShape)
                        .background(Brush.radialGradient(listOf(Color.White, Color(0xFFDBEAFE), Color(0xFF93C5FD))))
                        .border(1.dp, Color.White.copy(alpha = 0.9f), CircleShape)
                )
            },
            track = { sliderState ->
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(if (compact) 4.5.dp else 6.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.14f))
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxHeight()
                            .fillMaxWidth(sliderState.value.coerceIn(0f, 1f))
                            .clip(CircleShape)
                            .background(Brush.horizontalGradient(listOf(Color(0xFF3B82F6), Color(0xFF60A5FA), Color(0xFF93C5FD))))
                    )
                }
            },
            modifier = Modifier.fillMaxWidth().height(if (compact) 24.dp else 32.dp)
        )
        Row(
            modifier = Modifier.fillMaxWidth().offset(y = if (compact) (-4).dp else (-6).dp),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(formatDurationMs(displayPositionMs), style = MonoNumberStyle.copy(fontSize = 10.5.sp), color = Color.White.copy(alpha = 0.65f))
            Text(formatDurationMs(durationMs), style = MonoNumberStyle.copy(fontSize = 10.5.sp), color = Color.White.copy(alpha = 0.65f))
        }
    }
}

@Composable
private fun TheaterTransportControls(
    playMode: PlayMode,
    isPlaying: Boolean,
    isBuffering: Boolean,
    compact: Boolean,
    onCyclePlayMode: () -> Unit,
    onPrevious: () -> Unit,
    onTogglePlay: () -> Unit,
    onNext: () -> Unit,
    onToggleQueue: () -> Unit
) {
    val playModeIcon = when (playMode) {
        PlayMode.SEQUENCE -> Icons.Rounded.Repeat
        PlayMode.SHUFFLE -> Icons.Rounded.Shuffle
        PlayMode.SINGLE_LOOP -> Icons.Rounded.RepeatOne
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = if (compact) 4.dp else 10.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        SculptedGlassIconButton(onClick = onCyclePlayMode, size = if (compact) 36.dp else 42.dp) {
            Icon(playModeIcon, contentDescription = playMode.label, tint = Color.White.copy(alpha = 0.88f), modifier = Modifier.size(if (compact) 18.dp else 20.dp))
        }
        SculptedGlassIconButton(onClick = onPrevious, size = if (compact) 42.dp else 50.dp, elevated = true) {
            Icon(Icons.Rounded.SkipPrevious, contentDescription = "上一首", tint = Color.White, modifier = Modifier.size(if (compact) 24.dp else 28.dp))
        }
        Box(
            modifier = Modifier
                .size(if (compact) 52.dp else 68.dp)
                .shadow(18.dp, CircleShape, spotColor = Color(0xFF2563EB))
                .clip(CircleShape)
                .background(Brush.verticalGradient(listOf(Color(0xFF60A5FA), Color(0xFF3B82F6), Color(0xFF1D4ED8))))
                .border(
                    width = 1.4.dp,
                    brush = Brush.verticalGradient(listOf(Color.White.copy(alpha = 0.6f), Color.White.copy(alpha = 0.14f), Color.Black.copy(alpha = 0.25f))),
                    shape = CircleShape
                )
                .bouncyClickable(pressedScale = 0.91f, haptic = true, onClick = onTogglePlay),
            contentAlignment = Alignment.Center
        ) {
            Box(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 3.dp)
                    .fillMaxWidth(0.66f)
                    .height(if (compact) 15.dp else 20.dp)
                    .clip(CircleShape)
                    .background(Brush.verticalGradient(listOf(Color.White.copy(alpha = 0.35f), Color.Transparent)))
            )
            if (isBuffering) {
                CircularProgressIndicator(color = Color.White, strokeWidth = 2.4.dp, modifier = Modifier.size(if (compact) 22.dp else 28.dp))
            } else {
                Icon(
                    imageVector = if (isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                    contentDescription = "播放/暂停",
                    tint = Color.White,
                    modifier = Modifier.size(if (compact) 28.dp else 34.dp)
                )
            }
        }
        SculptedGlassIconButton(onClick = onNext, size = if (compact) 42.dp else 50.dp, elevated = true) {
            Icon(Icons.Rounded.SkipNext, contentDescription = "下一首", tint = Color.White, modifier = Modifier.size(if (compact) 24.dp else 28.dp))
        }
        SculptedGlassIconButton(onClick = onToggleQueue, size = if (compact) 36.dp else 42.dp) {
            Icon(Icons.AutoMirrored.Rounded.QueueMusic, contentDescription = "播放队列", tint = Color.White.copy(alpha = 0.88f), modifier = Modifier.size(if (compact) 18.dp else 20.dp))
        }
    }
}

/**
 * Cloud Library Presence Icon beside the Song Title:
 * - Already in user's cloud library: solid filled blue cloud (#60A5FA)
 * - Kugou online track not yet in cloud: white hollow cloud -> tap launches transfer-to-cloud dialog!
 */
@Composable
private fun SongCloudLibraryIcon(
    inCloud: Boolean,
    onClick: () -> Unit
) {
    Box(
        modifier = Modifier
            .size(28.dp)
            .clip(CircleShape)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        Icon(
            imageVector = if (inCloud) Icons.Rounded.Cloud else Icons.Rounded.CloudQueue,
            contentDescription = if (inCloud) "已在云盘曲库" else "转存到云盘",
            tint = if (inCloud) Color(0xFF60A5FA) else Color.White.copy(alpha = 0.88f),
            modifier = Modifier.size(20.dp)
        )
    }
}

/**
 * Web-inspired Floating Frosted Obsidian Playback Queue Card (modeled on web PlaybackQueue.tsx):
 * - Floating glass card with rounded 24dp corners & deep shadow
 * - Header: "播放队列 · 共 N 首" + Duration/Size toggle + Clear
 * - Action bar: PlayMode toggle on left, expandable inline search on right
 * - Auto-scrolls smoothly to active track, shows cover thumbnail / equalizer + duration or file size
 */
@Composable
private fun FloatingWebQueueCard(
    currentSong: Song,
    queue: List<Song>,
    playNextIds: List<String>,
    playMode: PlayMode,
    isPlaying: Boolean,
    coverResolver: (String?) -> String?,
    isWide: Boolean,
    compactHeight: Boolean,
    onPlay: (Song) -> Unit,
    onRemove: (String) -> Unit,
    onClear: () -> Unit,
    onCyclePlayMode: () -> Unit,
    onClose: () -> Unit
) {
    var isSearching by remember { mutableStateOf(false) }
    var filterKeyword by remember { mutableStateOf("") }
    var showSize by remember { mutableStateOf(false) }
    val listState = rememberLazyListState()

    val filteredSongs = remember(queue, filterKeyword) {
        val q = filterKeyword.trim().lowercase()
        if (q.isEmpty()) queue
        else queue.filter {
            it.displayTitle.lowercase().contains(q) ||
                it.displayArtist.lowercase().contains(q) ||
                it.displayAlbum.lowercase().contains(q)
        }
    }

    // Auto-scroll gently to the active track on open
    LaunchedEffect(currentSong.id, isSearching) {
        if (!isSearching && filterKeyword.isBlank()) {
            val idx = filteredSongs.indexOfFirst { it.id == currentSong.id }
            if (idx > 0) {
                listState.animateScrollToItem((idx - 2).coerceAtLeast(0))
            }
        }
    }

    val playModeIcon = when (playMode) {
        PlayMode.SEQUENCE -> Icons.Rounded.Repeat
        PlayMode.SHUFFLE -> Icons.Rounded.Shuffle
        PlayMode.SINGLE_LOOP -> Icons.Rounded.RepeatOne
    }

    Surface(
        modifier = Modifier
            .then(if (isWide) Modifier.width(396.dp) else Modifier.fillMaxWidth())
            .heightIn(max = if (compactHeight) 320.dp else 560.dp),
        shape = RoundedCornerShape(24.dp),
        color = Color(0xE0090E1A),
        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.14f)),
        shadowElevation = 28.dp
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            // Header
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color.White.copy(alpha = 0.05f))
                    .padding(horizontal = 18.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.Bottom,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text("播放队列", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    Text("共 ${queue.size} 首", color = Color(0xFF94A3B8), fontSize = 12.sp, modifier = Modifier.padding(bottom = 1.dp))
                }
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { showSize = !showSize }
                            .padding(horizontal = 6.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = if (showSize) Icons.Rounded.Storage else Icons.Rounded.Schedule,
                            contentDescription = null,
                            tint = Color(0xFF94A3B8),
                            modifier = Modifier.size(14.dp)
                        )
                        Text(if (showSize) "大小" else "时长", color = Color(0xFFCBD5E1), fontSize = 12.sp)
                    }
                    Box(modifier = Modifier.width(1.dp).height(12.dp).background(Color.White.copy(alpha = 0.14f)))
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable(onClick = onClear)
                            .padding(horizontal = 6.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(Icons.Rounded.DeleteOutline, contentDescription = "清空", tint = Color(0xFFFB7185), modifier = Modifier.size(15.dp))
                        Text("清空", color = Color(0xFFFB7185), fontSize = 12.sp, fontWeight = FontWeight.Medium)
                    }
                    IconButton(onClick = onClose, modifier = Modifier.size(28.dp)) {
                        Icon(Icons.Rounded.Close, contentDescription = "关闭", tint = Color(0xFF94A3B8), modifier = Modifier.size(17.dp))
                    }
                }
            }

            HorizontalDivider(color = Color.White.copy(alpha = 0.08f))

            // Action Bar: PlayMode Toggle <-> Inline Search
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color.White.copy(alpha = 0.03f))
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                if (isSearching) {
                    OutlinedTextField(
                        value = filterKeyword,
                        onValueChange = { filterKeyword = it },
                        placeholder = { Text("搜索播放队列...", color = Color(0xFF64748B), fontSize = 13.sp) },
                        leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null, tint = Color(0xFF94A3B8), modifier = Modifier.size(18.dp)) },
                        trailingIcon = {
                            IconButton(onClick = { isSearching = false; filterKeyword = "" }, modifier = Modifier.size(30.dp)) {
                                Icon(Icons.Rounded.Close, contentDescription = "关闭搜索", tint = Color(0xFF94A3B8), modifier = Modifier.size(16.dp))
                            }
                        },
                        singleLine = true,
                        shape = RoundedCornerShape(14.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedTextColor = Color.White,
                            unfocusedTextColor = Color.White,
                            focusedContainerColor = Color.White.copy(alpha = 0.07f),
                            unfocusedContainerColor = Color.White.copy(alpha = 0.05f),
                            focusedBorderColor = Color(0xFF60A5FA),
                            unfocusedBorderColor = Color.Transparent,
                            cursorColor = Color(0xFF60A5FA)
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )
                } else {
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .clickable(onClick = onCyclePlayMode)
                            .padding(horizontal = 10.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(7.dp)
                    ) {
                        Icon(
                            playModeIcon,
                            contentDescription = playMode.label,
                            tint = if (playMode == PlayMode.SEQUENCE) Color(0xFF94A3B8) else Color(0xFF60A5FA),
                            modifier = Modifier.size(17.dp)
                        )
                        Text(playMode.label, color = Color(0xFFE2E8F0), fontSize = 13.sp, fontWeight = FontWeight.Medium)
                    }
                    IconButton(onClick = { isSearching = true }, modifier = Modifier.size(34.dp)) {
                        Icon(Icons.Rounded.Search, contentDescription = "搜索队列", tint = Color(0xFF94A3B8), modifier = Modifier.size(19.dp))
                    }
                }
            }

            HorizontalDivider(color = Color.White.copy(alpha = 0.06f))

            // Scrollable Track List
            if (filteredSongs.isEmpty()) {
                Box(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 48.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = if (filterKeyword.isNotBlank()) "队列中没有匹配的歌曲" else "播放队列为空",
                        color = Color(0xFF64748B),
                        fontSize = 13.sp
                    )
                }
            } else {
                LazyColumn(
                    state = listState,
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                    modifier = Modifier.weight(1f, fill = false)
                ) {
                    items(filteredSongs, key = { "wq_${it.id}" }) { item ->
                        val isCur = item.id == currentSong.id
                        val isUpNext = item.id in playNextIds
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(if (isCur) Color(0x302563EB) else Color.Transparent)
                                .clickable { onPlay(item) }
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            // Cover Thumbnail + Active Equalizer Overlay
                            Box(
                                modifier = Modifier
                                    .size(38.dp)
                                    .clip(RoundedCornerShape(10.dp)),
                                contentAlignment = Alignment.Center
                            ) {
                                MuseArtwork(
                                    url = coverResolver(item.coverUrl),
                                    seed = "${item.id}:${item.title}",
                                    contentDescription = item.displayTitle,
                                    modifier = Modifier.fillMaxSize()
                                )
                                if (isCur) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxSize()
                                            .background(Color.Black.copy(alpha = 0.50f)),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        MiniEqualizerBars(isPlaying = isPlaying, color = Color(0xFF60A5FA))
                                    }
                                }
                            }

                            Column(modifier = Modifier.weight(1f)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                    Text(
                                        text = item.displayTitle,
                                        color = if (isCur) Color(0xFF93C5FD) else Color.White,
                                        fontSize = 13.5.sp,
                                        fontWeight = if (isCur) FontWeight.Bold else FontWeight.Medium,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f, fill = false)
                                    )
                                    if (isUpNext) {
                                        Box(
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(5.dp))
                                                .background(Color(0x383B82F6))
                                                .padding(horizontal = 5.dp, vertical = 1.dp)
                                        ) {
                                            Text("下一首", color = Color(0xFF93C5FD), fontSize = 9.sp, fontWeight = FontWeight.Bold)
                                        }
                                    }
                                }
                                Text(
                                    text = item.displayArtist,
                                    color = Color(0xFF94A3B8),
                                    fontSize = 11.5.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }

                            Text(
                                text = if (showSize) formatFileSize(item.size) else formatDuration(item.duration),
                                style = MonoNumberStyle.copy(fontSize = 11.sp),
                                color = Color(0xFF64748B)
                            )

                            IconButton(onClick = { onRemove(item.id) }, modifier = Modifier.size(28.dp)) {
                                Icon(Icons.Rounded.Close, contentDescription = "移除", tint = Color(0xFF64748B), modifier = Modifier.size(15.dp))
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * Compact Right-Side Lyric Search & Live Preview Sidebar:
 * - Docked beside shifted unobstructed lyrics on Tablet/Landscape (zero overlap!)
 * - Each candidate row has a trailing Cloud Save/Delete Toggle Icon with optimistic instant UI:
 *   tap white hollow cloud -> immediately turns solid green & saves to server;
 *   tap green cloud again -> immediately turns hollow white & deletes saved lyrics from server!
 */
@Composable
private fun LyricSearchSidebar(
    song: Song,
    repo: MuseRepository,
    isAdmin: Boolean,
    isSongLyricsManuallySaved: Boolean,
    persistedSavedHash: String?,
    currentLyricLine: String?,
    showPreviewStrip: Boolean,
    onSelectLyrics: (LyricsResult) -> Unit,
    onLyricsSaved: (String) -> Unit,
    onLyricsDeleted: () -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier
) {
    val scope = rememberCoroutineScope()
    val defaultKeyword = remember(song.id) {
        val artistClean = song.artist.trim().takeUnless {
            it.lowercase() in setOf("", "unknown", "unknown artist", "未知歌手")
        }.orEmpty()
        listOf(song.displayTitle, artistClean).filter { it.isNotBlank() }.joinToString(" ")
    }
    var keyword by remember(song.id) { mutableStateOf(defaultKeyword) }
    var candidates by remember(song.id) { mutableStateOf<List<KugouSongItem>>(emptyList()) }
    var isSearching by remember(song.id) { mutableStateOf(false) }
    var selectedHash by remember(song.id) { mutableStateOf(if (isSongLyricsManuallySaved) persistedSavedHash else null) }
    var loadingHash by remember(song.id) { mutableStateOf<String?>(null) }
    var savedCandidateHash by remember(song.id, persistedSavedHash, isSongLyricsManuallySaved) {
        mutableStateOf(if (isSongLyricsManuallySaved) persistedSavedHash else null)
    }
    var optimisticHasSaved by remember(song.id, isSongLyricsManuallySaved) {
        mutableStateOf(isSongLyricsManuallySaved)
    }
    val lrcCacheByHash = remember(song.id) { mutableStateMapOf<String, LyricsResult>() }
    var searchError by remember(song.id) { mutableStateOf<String?>(null) }

    fun performSearch(q: String) {
        val trimmed = q.trim()
        if (trimmed.isEmpty()) return
        scope.launch {
            isSearching = true
            searchError = null
            runCatching { repo.api.searchKugou(trimmed, page = 1, pageSize = 18).list }
                .onSuccess { candidates = it }
                .onFailure { searchError = it.message ?: "搜索失败，请重试" }
            isSearching = false
        }
    }

    LaunchedEffect(song.id) {
        performSearch(defaultKeyword)
    }

    fun deleteSavedLyricsOptimistic() {
        if (song.isKugouOnline || !isAdmin) return
        val prevHash = savedCandidateHash
        val prevHas = optimisticHasSaved
        savedCandidateHash = null
        optimisticHasSaved = false
        scope.launch {
            runCatching { repo.api.deleteManualLyrics(song.id) }
                .onSuccess {
                    repo.prefs.setSavedLyricHash(song.id, null)
                    onLyricsDeleted()
                    repo.emitToast("已删除云端保存的歌词", ToastStyle.INFO)
                }
                .onFailure { err ->
                    savedCandidateHash = prevHash
                    optimisticHasSaved = prevHas
                    repo.emitToast(err.message ?: "删除歌词失败", ToastStyle.ERROR)
                }
        }
    }

    fun toggleOptimisticCloudSave(item: KugouSongItem) {
        if (song.isKugouOnline) {
            repo.emitToast("在线曲目请先点歌名旁云朵转存到云盘后再保存歌词", ToastStyle.INFO)
            return
        }
        if (!isAdmin) {
            repo.emitToast("需要管理员权限才能保存或删除歌词", ToastStyle.WARNING)
            return
        }
        val wasSaved = savedCandidateHash == item.hash
        val previousSaved = savedCandidateHash
        val previousHas = optimisticHasSaved

        if (wasSaved) {
            deleteSavedLyricsOptimistic()
        } else {
            // Optimistic save: immediately light up solid emerald green cloud!
            savedCandidateHash = item.hash
            optimisticHasSaved = true
            selectedHash = item.hash
            scope.launch {
                val cached = lrcCacheByHash[item.hash]
                val fetched = cached ?: repo.api.searchLyricsByName(
                    trackName = item.title,
                    artist = item.artist,
                    hash = item.hash,
                    duration = item.duration
                ).also { res ->
                    if (res.status == "found" && !res.lrcContent.isNullOrBlank()) {
                        lrcCacheByHash[item.hash] = res
                    }
                }
                val lrc = fetched.lrcContent
                if (fetched.status != "found" || lrc.isNullOrBlank()) {
                    savedCandidateHash = previousSaved
                    optimisticHasSaved = previousHas
                    repo.emitToast("该版本暂无可用歌词，无法保存", ToastStyle.WARNING)
                    return@launch
                }
                onSelectLyrics(fetched)
                runCatching { repo.api.saveManualLyrics(song.id, lrc) }
                    .onSuccess {
                        repo.prefs.setSavedLyricHash(song.id, item.hash)
                        onLyricsSaved(lrc)
                        repo.emitToast("歌词已永久保存到云端", ToastStyle.SUCCESS)
                    }
                    .onFailure { err ->
                        savedCandidateHash = previousSaved
                        optimisticHasSaved = previousHas
                        repo.emitToast(err.message ?: "保存歌词失败", ToastStyle.ERROR)
                    }
            }
        }
    }

    Surface(
        modifier = modifier,
        color = Color(0xE80B1120),
        shape = RoundedCornerShape(24.dp),
        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.14f)),
        shadowElevation = 20.dp
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .imePadding()
                .padding(horizontal = 12.dp, vertical = 12.dp)
        ) {
            // Compact Header Row
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("匹配歌词", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    Text("点曲目对比预览 · 点云朵保存/删除", color = Color.White.copy(alpha = 0.52f), fontSize = 11.sp)
                }
                IconButton(
                    onClick = onClose,
                    modifier = Modifier
                        .size(30.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.10f))
                ) {
                    Icon(Icons.Rounded.Close, contentDescription = "关闭", tint = Color.White, modifier = Modifier.size(16.dp))
                }
            }

            Spacer(Modifier.height(10.dp))

            // Compact Keyword Search Field
            OutlinedTextField(
                value = keyword,
                onValueChange = { keyword = it },
                placeholder = { Text("输入歌名或歌手...", color = Color.White.copy(alpha = 0.45f), fontSize = 12.5.sp) },
                leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null, tint = Color(0xFF93C5FD), modifier = Modifier.size(18.dp)) },
                trailingIcon = {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (keyword.isNotEmpty()) {
                            IconButton(onClick = { keyword = "" }, modifier = Modifier.size(28.dp)) {
                                Icon(Icons.Rounded.Close, contentDescription = "清空", tint = Color.White.copy(alpha = 0.55f), modifier = Modifier.size(15.dp))
                            }
                        }
                        TextButton(
                            onClick = { performSearch(keyword) },
                            contentPadding = PaddingValues(horizontal = 6.dp)
                        ) {
                            Text("搜索", color = Color(0xFF60A5FA), fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                        }
                    }
                },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { performSearch(keyword) }),
                shape = RoundedCornerShape(14.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedTextColor = Color.White,
                    unfocusedTextColor = Color.White,
                    focusedContainerColor = Color.White.copy(alpha = 0.08f),
                    unfocusedContainerColor = Color.White.copy(alpha = 0.06f),
                    focusedBorderColor = Color(0xFF60A5FA),
                    unfocusedBorderColor = Color.White.copy(alpha = 0.14f),
                    cursorColor = Color(0xFF60A5FA)
                ),
                modifier = Modifier.fillMaxWidth()
            )

            // Clear Saved Cloud Lyrics Status Strip (never misleads user after reopening or re-searching!)
            if (optimisticHasSaved && !song.isKugouOnline) {
                Spacer(Modifier.height(8.dp))
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = Color(0x2234D399),
                    border = BorderStroke(1.dp, Color(0x5534D399)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Icon(Icons.Rounded.Cloud, contentDescription = null, tint = Color(0xFF34D399), modifier = Modifier.size(16.dp))
                            Text(
                                text = "当前歌曲已保存云端歌词",
                                color = Color(0xFF6EE7B7),
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        if (isAdmin) {
                            Text(
                                text = "删除",
                                color = Color(0xFFFB7185),
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .clickable { deleteSavedLyricsOptimistic() }
                                    .padding(horizontal = 8.dp, vertical = 2.dp)
                            )
                        }
                    }
                }
            }

            // Live 1-line preview strip only on Phone Portrait (Tablet/Landscape shows full unobstructed lyrics right beside!)
            if (showPreviewStrip && selectedHash != null && !currentLyricLine.isNullOrBlank()) {
                Spacer(Modifier.height(8.dp))
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = Color(0x243B82F6),
                    border = BorderStroke(1.dp, Color(0x4460A5FA)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = currentLyricLine,
                        color = Color(0xFFBFDBFE),
                        fontSize = 12.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                    )
                }
            }

            Spacer(Modifier.height(8.dp))

            // Candidate List with Trailing Optimistic Cloud Save/Delete Icon
            Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                when {
                    isSearching -> {
                        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(color = Color(0xFF60A5FA), strokeWidth = 2.2.dp, modifier = Modifier.size(24.dp))
                        }
                    }
                    searchError != null -> {
                        Column(
                            modifier = Modifier.fillMaxSize(),
                            verticalArrangement = Arrangement.Center,
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text(searchError!!, color = Color(0xFFFB7185), fontSize = 12.sp)
                            Spacer(Modifier.height(6.dp))
                            TextButton(onClick = { performSearch(keyword) }) { Text("重试", color = Color(0xFF60A5FA)) }
                        }
                    }
                    candidates.isEmpty() -> {
                        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Text("没有找到相关歌曲，换个关键词试试", color = Color.White.copy(alpha = 0.55f), fontSize = 12.5.sp)
                        }
                    }
                    else -> {
                        LazyColumn(
                            verticalArrangement = Arrangement.spacedBy(7.dp),
                            contentPadding = PaddingValues(bottom = 8.dp)
                        ) {
                            items(candidates, key = { "${it.hash}_${it.albumId}" }) { item ->
                                val isSel = selectedHash == item.hash
                                val isLoadingItem = loadingHash == item.hash
                                val isSavedThis = savedCandidateHash == item.hash
                                Surface(
                                    onClick = {
                                        if (loadingHash != null) return@Surface
                                        scope.launch {
                                            loadingHash = item.hash
                                            val cached = lrcCacheByHash[item.hash]
                                            val fetched = cached ?: repo.api.searchLyricsByName(
                                                trackName = item.title,
                                                artist = item.artist,
                                                hash = item.hash,
                                                duration = item.duration
                                            )
                                            loadingHash = null
                                            if (fetched.status == "found" && !fetched.lrcContent.isNullOrBlank()) {
                                                lrcCacheByHash[item.hash] = fetched
                                                selectedHash = item.hash
                                                onSelectLyrics(fetched)
                                            } else {
                                                repo.emitToast("该版本暂无可用歌词，请尝试其他结果", ToastStyle.WARNING)
                                            }
                                        }
                                    },
                                    shape = RoundedCornerShape(14.dp),
                                    color = if (isSel) Color(0x362563EB) else Color.White.copy(alpha = 0.06f),
                                    border = BorderStroke(
                                        1.dp,
                                        if (isSel) Color(0xFF60A5FA) else Color.White.copy(alpha = 0.08f)
                                    ),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Row(
                                        modifier = Modifier.padding(start = 8.dp, top = 8.dp, bottom = 8.dp, end = 6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(9.dp)
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(44.dp)
                                                .clip(RoundedCornerShape(10.dp)),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            MuseArtwork(
                                                url = item.coverUrl,
                                                seed = "lrc_cand:${item.hash}",
                                                contentDescription = item.title,
                                                modifier = Modifier.fillMaxSize()
                                            )
                                            if (isLoadingItem) {
                                                Box(
                                                    modifier = Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.5f)),
                                                    contentAlignment = Alignment.Center
                                                ) {
                                                    CircularProgressIndicator(color = Color.White, strokeWidth = 1.8.dp, modifier = Modifier.size(16.dp))
                                                }
                                            }
                                        }
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = item.title,
                                                color = if (isSel) Color(0xFF93C5FD) else Color.White,
                                                fontSize = 13.sp,
                                                fontWeight = FontWeight.Bold,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                            Text(
                                                text = buildString {
                                                    append(item.artist)
                                                    if (item.album.isNotBlank()) append(" · ${item.album}")
                                                },
                                                color = Color.White.copy(alpha = 0.60f),
                                                fontSize = 11.sp,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                            if (item.duration > 0) {
                                                Text(
                                                    text = formatDuration(item.duration),
                                                    style = MonoNumberStyle.copy(fontSize = 10.sp),
                                                    color = Color.White.copy(alpha = 0.42f)
                                                )
                                            }
                                        }

                                        // Trailing Optimistic Cloud Save / Delete Toggle Icon
                                        IconButton(
                                            onClick = { toggleOptimisticCloudSave(item) },
                                            modifier = Modifier.size(34.dp)
                                        ) {
                                            Icon(
                                                imageVector = if (isSavedThis) Icons.Rounded.Cloud else Icons.Rounded.CloudQueue,
                                                contentDescription = if (isSavedThis) "再次点击删除已保存歌词" else "保存该歌词",
                                                tint = if (isSavedThis) Color(0xFF34D399) else Color.White.copy(alpha = 0.78f),
                                                modifier = Modifier.size(20.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * Accompaniment / Karaoke Control Bottom Sheet:
 * - Master toggle + engine badge (KuGou VIP Dual-Track MKV / Official Backing / Real-Time DSP)
 * - Continuous 0%–100% Vocal Ratio slider + quick presets (纯伴奏 / 轻伴唱 25% / 半原唱 50% / 原唱 / 纯清唱)
 * - Keyword search for alternate KuGou versions so users can swap accompaniment in 1 tap.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AccompanimentControlSheet(
    song: Song,
    repo: MuseRepository,
    accompaniment: AccompanimentState,
    onEnable: (KugouSongItem?) -> Unit,
    onDisable: () -> Unit,
    onSetVocalRatio: (Float) -> Unit,
    onSetPureVocalOnly: (Boolean) -> Unit,
    onDismiss: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var query by remember(song.id) { mutableStateOf("${song.displayTitle} ${song.displayArtist}".trim()) }
    var searching by remember { mutableStateOf(false) }
    var candidates by remember(song.id) { mutableStateOf<List<KugouSongItem>>(emptyList()) }
    var searchError by remember { mutableStateOf<String?>(null) }
    var showSearchBox by remember(song.id) { mutableStateOf(false) }

    fun runSearch(keyword: String) {
        val kw = keyword.trim()
        if (kw.isEmpty()) return
        scope.launch {
            searching = true
            searchError = null
            runCatching { repo.api.searchKugou(kw, page = 1, pageSize = 12) }
                .onSuccess { res -> candidates = res.list }
                .onFailure { err -> searchError = err.message ?: "搜索失败" }
            searching = false
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = Color(0xFF0F172A),
        contentColor = Color.White,
        shape = RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // Header + Master Toggle (clean, minimal, zero verbose sentences)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    Box(
                        modifier = Modifier
                            .size(38.dp)
                            .clip(CircleShape)
                            .background(
                                if (accompaniment.enabled) Color(0x333B82F6) else Color.White.copy(alpha = 0.08f)
                            ),
                        contentAlignment = Alignment.Center
                    ) {
                        if (accompaniment.isLoading) {
                            CircularProgressIndicator(color = Color(0xFF93C5FD), strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                        } else {
                            Icon(
                                Icons.Rounded.MicExternalOn,
                                contentDescription = null,
                                tint = if (accompaniment.enabled) Color(0xFF93C5FD) else Color.White.copy(alpha = 0.72f),
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("伴奏模式", style = MaterialTheme.typography.titleLarge, color = Color.White)
                        if (accompaniment.isLoading) {
                            Text("匹配中...", fontSize = 11.sp, color = Color(0xFF94A3B8))
                        } else if (accompaniment.enabled && accompaniment.engineLabel.isNotBlank()) {
                            val badgeBg = when (accompaniment.mode) {
                                "dual_mkv" -> Color(0x3310B981)
                                "accompany_only" -> Color(0x3338BDF8)
                                else -> Color(0x33F59E0B)
                            }
                            val badgeFg = when (accompaniment.mode) {
                                "dual_mkv" -> Color(0xFF6EE7B7)
                                "accompany_only" -> Color(0xFF7DD3FC)
                                else -> Color(0xFFFCD34D)
                            }
                            Box(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(badgeBg)
                                    .padding(horizontal = 8.dp, vertical = 2.dp)
                            ) {
                                Text(accompaniment.engineLabel, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = badgeFg)
                            }
                        }
                    }
                }
                Switch(
                    checked = accompaniment.enabled,
                    enabled = !accompaniment.isLoading,
                    onCheckedChange = { checked ->
                        if (checked) onEnable(null) else onDisable()
                    }
                )
            }

            // Vocal Ratio Slider + Quick Presets
            if (accompaniment.enabled && accompaniment.mode != "accompany_only") {
                Surface(
                    shape = RoundedCornerShape(22.dp),
                    color = Color(0xFF1E293B),
                    border = BorderStroke(1.dp, Color.White.copy(alpha = 0.08f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("人声", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Color.White)
                            val pct = (accompaniment.vocalRatio * 100).roundToInt()
                            Text(
                                text = if (accompaniment.pureVocalOnly) "纯清唱" else "$pct%",
                                style = MonoNumberStyle.copy(fontSize = 13.sp, fontWeight = FontWeight.Bold),
                                color = if (accompaniment.pureVocalOnly) Color(0xFF7DD3FC) else Color(0xFF93C5FD)
                            )
                        }

                        Slider(
                            value = accompaniment.vocalRatio,
                            onValueChange = { onSetVocalRatio(it) },
                            valueRange = 0f..1f,
                            colors = SliderDefaults.colors(
                                thumbColor = Color.White,
                                activeTrackColor = Color(0xFF60A5FA),
                                inactiveTrackColor = Color.White.copy(alpha = 0.18f)
                            ),
                            modifier = Modifier.fillMaxWidth()
                        )

                        // Quick Preset Pills
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            listOf(
                                "纯伴奏" to 0f,
                                "轻伴唱" to 0.25f,
                                "半原唱" to 0.50f,
                                "原唱" to 1f
                            ).forEach { (label, ratio) ->
                                val active = !accompaniment.pureVocalOnly && kotlin.math.abs(accompaniment.vocalRatio - ratio) < 0.04f
                                Box(
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(CircleShape)
                                        .background(if (active) Color(0xFF2563EB) else Color.White.copy(alpha = 0.08f))
                                        .border(
                                            1.dp,
                                            if (active) Color(0xFF93C5FD) else Color.White.copy(alpha = 0.1f),
                                            CircleShape
                                        )
                                        .clickable { onSetVocalRatio(ratio) }
                                        .padding(vertical = 7.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        text = label,
                                        color = if (active) Color.White else Color(0xFFCBD5E1),
                                        fontSize = 11.5.sp,
                                        fontWeight = if (active) FontWeight.Bold else FontWeight.Medium
                                    )
                                }
                            }
                            if (accompaniment.mode == "dual_mkv") {
                                val pure = accompaniment.pureVocalOnly
                                Box(
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(CircleShape)
                                        .background(if (pure) Color(0xFF0284C7) else Color(0x2238BDF8))
                                        .border(
                                            1.dp,
                                            if (pure) Color(0xFF7DD3FC) else Color(0x5538BDF8),
                                            CircleShape
                                        )
                                        .clickable { onSetPureVocalOnly(!pure) }
                                        .padding(vertical = 7.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        text = "纯清唱",
                                        color = if (pure) Color.White else Color(0xFF7DD3FC),
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Compact Keyword Search Toggle
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(Color.White.copy(alpha = 0.06f))
                    .clickable {
                        showSearchBox = !showSearchBox
                        if (showSearchBox && candidates.isEmpty()) runSearch(query)
                    }
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Rounded.Search, contentDescription = null, tint = Color(0xFF93C5FD), modifier = Modifier.size(18.dp))
                    Text("换伴奏", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
                }
                Icon(
                    if (showSearchBox) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                    contentDescription = null,
                    tint = Color(0xFF94A3B8)
                )
            }

            if (showSearchBox) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it },
                        placeholder = { Text("输入关键词搜索...", color = Color(0xFF64748B), fontSize = 13.sp) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        keyboardActions = KeyboardActions(onSearch = { runSearch(query) }),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedTextColor = Color.White,
                            unfocusedTextColor = Color.White,
                            focusedBorderColor = Color(0xFF60A5FA),
                            unfocusedBorderColor = Color(0xFF334155),
                            cursorColor = Color(0xFF93C5FD)
                        ),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.weight(1f)
                    )
                    Button(
                        enabled = !searching && query.isNotBlank(),
                        onClick = { runSearch(query) },
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.height(52.dp)
                    ) {
                        Text(if (searching) "..." else "搜索")
                    }
                }

                when {
                    searching -> Box(
                        modifier = Modifier.fillMaxWidth().height(90.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        CircularProgressIndicator(color = Color(0xFF93C5FD), strokeWidth = 2.dp, modifier = Modifier.size(22.dp))
                    }
                    searchError != null -> Text(searchError!!, color = Color(0xFFFB7185), fontSize = 12.sp)
                    candidates.isNotEmpty() -> {
                        LazyColumn(
                            modifier = Modifier.heightIn(max = 230.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            items(candidates, key = { it.hash }) { item ->
                                val isCurrent = !accompaniment.matchedHash.isNullOrBlank() &&
                                    accompaniment.matchedHash.equals(item.hash, ignoreCase = true)
                                Surface(
                                    onClick = { onEnable(item) },
                                    shape = RoundedCornerShape(14.dp),
                                    color = if (isCurrent) Color(0x2E2563EB) else Color(0xFF1E293B),
                                    border = BorderStroke(
                                        1.dp,
                                        if (isCurrent) Color(0xFF60A5FA) else Color.White.copy(alpha = 0.06f)
                                    ),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Row(
                                        modifier = Modifier.padding(10.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        MuseArtwork(
                                            url = item.coverUrl,
                                            seed = "acc:${item.hash}",
                                            contentDescription = item.title,
                                            modifier = Modifier.size(40.dp).clip(RoundedCornerShape(9.dp))
                                        )
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(item.title, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text(
                                                text = buildString {
                                                    append(item.artist)
                                                    if (item.album.isNotBlank()) append(" · ${item.album}")
                                                    if (item.duration > 0) append(" · ${formatDuration(item.duration)}")
                                                },
                                                color = Color(0xFF94A3B8),
                                                fontSize = 11.sp,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                        if (isCurrent) {
                                            Icon(Icons.Rounded.CheckCircle, contentDescription = "当前使用", tint = Color(0xFF34D399), modifier = Modifier.size(18.dp))
                                        } else {
                                            Icon(Icons.Rounded.MicExternalOn, contentDescription = "切换此伴奏", tint = Color(0xFF93C5FD), modifier = Modifier.size(18.dp))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(10.dp))
        }
    }
}

private fun formatCommentCountBadge(count: Int, rawStr: String?): String? {
    if (count <= 0) return null
    val cleaned = rawStr?.trim().orEmpty()
    if (cleaned.isNotEmpty() && cleaned != "0" && cleaned.length <= 5) return cleaned
    return when {
        count >= 10000 -> "${count / 10000}w"
        count >= 1000 -> "999+"
        else -> count.toString()
    }
}

private fun formatCommentLikeCount(likes: Int): String = when {
    likes >= 10000 -> String.format("%.1fw", likes / 10000f).replace(".0w", "w")
    likes >= 1000 -> String.format("%.1fk", likes / 1000f).replace(".0k", "k")
    else -> likes.toString()
}

/**
 * Tactile sculpted glass Comment button with an elegant floating count pill badge (e.g., "20w", "999+", "68").
 */
@Composable
private fun CommentCountGlassButton(
    badgeText: String?,
    size: Dp,
    onClick: () -> Unit
) {
    Box(
        modifier = Modifier.size(size),
        contentAlignment = Alignment.Center
    ) {
        SculptedGlassIconButton(
            onClick = onClick,
            size = size
        ) {
            Icon(
                imageVector = Icons.Rounded.ChatBubbleOutline,
                contentDescription = "歌曲评论",
                tint = Color.White.copy(alpha = 0.88f),
                modifier = Modifier.size(if (size <= 34.dp) 16.dp else 18.dp)
            )
        }
        if (!badgeText.isNullOrBlank()) {
            Box(
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .offset(x = 4.dp, y = (-4).dp)
                    .clip(CircleShape)
                    .background(Brush.horizontalGradient(listOf(Color(0xFF3B82F6), Color(0xFF2563EB))))
                    .border(0.8.dp, Color.White.copy(alpha = 0.45f), CircleShape)
                    .padding(horizontal = 4.5.dp, vertical = 1.dp),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = badgeText,
                    color = Color.White,
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    lineHeight = 9.5.sp,
                    maxLines = 1
                )
            }
        }
    }
}

/**
 * KuGou Song Comments Bottom Sheet:
 * - Sort tabs: 热评 (hot) / 赞最多 (topliked) / 最新 (newest)
 * - Rich comment cards with user avatars, timestamps, IP city, like & reply counts, inline photo thumbnails
 * - Full-screen photo zoom dialog + paginated "加载更多" footer
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SongCommentsSheet(
    songId: String,
    songTitle: String,
    songArtist: String,
    kugouHash: String?,
    kugouAlbumAudioId: String?,
    api: MuseApiClient,
    initialHotPage: MuseApiClient.SongCommentsPage?,
    onHotPageLoaded: (MuseApiClient.SongCommentsPage) -> Unit,
    onErrorToast: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val scope = rememberCoroutineScope()
    val colors = LocalMuseColors.current
    val isDark = colors.isDark
    val sheetBg = if (isDark) Color(0xFF0F172A) else colors.canvas
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var sort by remember(songId) { mutableStateOf("hot") }
    var comments by remember(songId) { mutableStateOf(initialHotPage?.list ?: emptyList()) }
    var totalCount by remember(songId) { mutableIntStateOf(initialHotPage?.count ?: 0) }
    var totalStr by remember(songId) { mutableStateOf(initialHotPage?.strCount ?: "0") }
    var page by remember(songId) { mutableIntStateOf(initialHotPage?.page ?: 1) }
    var hasMore by remember(songId) { mutableStateOf(initialHotPage?.hasMore ?: false) }
    var isLoading by remember(songId) { mutableStateOf(initialHotPage == null) }
    var isLoadingMore by remember(songId) { mutableStateOf(false) }
    var errorMsg by remember(songId) { mutableStateOf<String?>(null) }
    var previewImageUrl by remember { mutableStateOf<String?>(null) }
    var activeReplyParent by remember(songId) { mutableStateOf<MuseApiClient.SongCommentItem?>(null) }
    val commentsListState = remember(songId, sort) { androidx.compose.foundation.lazy.LazyListState() }

    val onTapImageStable = remember { { url: String -> previewImageUrl = url } }

    fun loadPage(targetSort: String, targetPage: Int, append: Boolean) {
        scope.launch {
            if (append) isLoadingMore = true else {
                isLoading = true
                errorMsg = null
            }
            runCatching {
                api.getSongComments(
                    hash = kugouHash,
                    albumAudioId = kugouAlbumAudioId,
                    title = songTitle,
                    artist = songArtist,
                    sort = targetSort,
                    page = targetPage,
                    pageSize = 20
                )
            }.onSuccess { res ->
                if (append) {
                    val existingIds = comments.map { it.id }.toHashSet()
                    comments = comments + res.list.filterNot { it.id in existingIds }
                } else {
                    comments = res.list
                    if (targetSort == "hot" && targetPage == 1) {
                        onHotPageLoaded(res)
                    }
                }
                if (res.count > 0 || !append) {
                    totalCount = res.count
                    totalStr = res.strCount
                }
                page = res.page
                hasMore = res.hasMore
            }.onFailure { err ->
                if (!append) errorMsg = err.message ?: "评论加载失败"
                else onErrorToast(err.message ?: "加载更多评论失败")
            }
            isLoading = false
            isLoadingMore = false
        }
    }

    LaunchedEffect(songId, sort) {
        if (sort == "hot" && initialHotPage != null && comments.isEmpty() && errorMsg == null) {
            comments = initialHotPage.list
            totalCount = initialHotPage.count
            totalStr = initialHotPage.strCount
            page = initialHotPage.page
            hasMore = initialHotPage.hasMore
            isLoading = false
        } else if (!(sort == "hot" && initialHotPage != null && comments === initialHotPage.list)) {
            loadPage(sort, 1, append = false)
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = sheetBg,
        contentColor = colors.textPrimary,
        shape = RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp)
    ) {
        AnimatedContent(
            targetState = activeReplyParent,
            transitionSpec = {
                if (targetState != null) {
                    (slideInHorizontally(tween(220)) { it / 3 } + fadeIn(tween(200))) togetherWith
                        (slideOutHorizontally(tween(180)) { -it / 4 } + fadeOut(tween(160)))
                } else {
                    (slideInHorizontally(tween(220)) { -it / 3 } + fadeIn(tween(200))) togetherWith
                        (slideOutHorizontally(tween(180)) { it / 3 } + fadeOut(tween(160)))
                }
            },
            label = "comments_vs_replies",
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight(0.80f)
                .navigationBarsPadding()
        ) { replyParent ->
            if (replyParent != null) {
                CommentRepliesThreadPane(
                    kugouAlbumAudioId = kugouAlbumAudioId,
                    parent = replyParent,
                    api = api,
                    onErrorToast = onErrorToast,
                    onBack = { activeReplyParent = null },
                    onTapImage = onTapImageStable
                )
            } else {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 18.dp)
                ) {
                    // Header Row: Title + Count Pill + Sort Segmented Switch
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text("评论", style = MaterialTheme.typography.titleLarge, color = colors.textPrimary)
                                if (totalCount > 0) {
                                    Box(
                                        modifier = Modifier
                                            .clip(CircleShape)
                                            .background(colors.accentSoft)
                                            .border(0.8.dp, colors.accent.copy(alpha = if (isDark) 0.35f else 0.25f), CircleShape)
                                            .padding(horizontal = 8.dp, vertical = 2.dp)
                                    ) {
                                        Text(
                                            text = totalStr.ifBlank { totalCount.toString() },
                                            color = colors.accent,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Bold
                                        )
                                    }
                                }
                            }
                            Spacer(Modifier.height(2.dp))
                            Text(
                                text = "$songTitle · $songArtist",
                                color = colors.textSecondary,
                                fontSize = 12.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }

                        // Compact 3-way Sort Pills: 热评 / 最赞 / 最新
                        Row(
                            modifier = Modifier
                                .clip(CircleShape)
                                .background(if (isDark) Color.White.copy(alpha = 0.07f) else colors.chipBackground)
                                .border(1.dp, if (isDark) Color.White.copy(alpha = 0.10f) else colors.borderSubtle, CircleShape)
                                .padding(3.dp),
                            horizontalArrangement = Arrangement.spacedBy(2.dp)
                        ) {
                            listOf("hot" to "热评", "topliked" to "最赞", "newest" to "最新").forEach { (key, label) ->
                                val selected = sort == key
                                Box(
                                    modifier = Modifier
                                        .clip(CircleShape)
                                        .background(if (selected) Color(0xFF2563EB) else Color.Transparent)
                                        .clickable {
                                            if (sort != key) {
                                                sort = key
                                                comments = emptyList()
                                            }
                                        }
                                        .padding(horizontal = 10.dp, vertical = 5.dp)
                                ) {
                                    Text(
                                        text = label,
                                        color = if (selected) Color.White else colors.textSecondary,
                                        fontSize = 11.5.sp,
                                        fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium
                                    )
                                }
                            }
                        }
                    }

                    Spacer(Modifier.height(14.dp))
                    HorizontalDivider(color = if (isDark) Color.White.copy(alpha = 0.08f) else colors.borderSubtle)

                    // Comment Feed Body
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxWidth()
                    ) {
                        when {
                            isLoading -> {
                                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                    CircularProgressIndicator(color = colors.accent, strokeWidth = 2.4.dp, modifier = Modifier.size(28.dp))
                                }
                            }
                            errorMsg != null -> {
                                Column(
                                    modifier = Modifier.fillMaxSize(),
                                    verticalArrangement = Arrangement.Center,
                                    horizontalAlignment = Alignment.CenterHorizontally
                                ) {
                                    Text(errorMsg!!, color = colors.danger, fontSize = 13.sp)
                                    Spacer(Modifier.height(8.dp))
                                    TextButton(onClick = { loadPage(sort, 1, append = false) }) {
                                        Text("重试", color = colors.accent, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                            comments.isEmpty() -> {
                                Column(
                                    modifier = Modifier.fillMaxSize(),
                                    verticalArrangement = Arrangement.Center,
                                    horizontalAlignment = Alignment.CenterHorizontally
                                ) {
                                    Icon(
                                        Icons.Rounded.ChatBubbleOutline,
                                        contentDescription = null,
                                        tint = colors.textMuted,
                                        modifier = Modifier.size(38.dp)
                                    )
                                    Spacer(Modifier.height(10.dp))
                                    Text("暂无歌曲评论", color = colors.textSecondary, fontSize = 13.5.sp)
                                }
                            }
                            else -> {
                                LazyColumn(
                                    state = commentsListState,
                                    contentPadding = PaddingValues(top = 12.dp, bottom = 22.dp),
                                    verticalArrangement = Arrangement.spacedBy(10.dp),
                                    modifier = Modifier.fillMaxSize()
                                ) {
                                    items(
                                        items = comments,
                                        key = { "${sort}_${it.id}" },
                                        contentType = { "comment_card" }
                                    ) { item ->
                                        SongCommentCard(
                                            item = item,
                                            onTapImage = onTapImageStable,
                                            onTapReplies = if (item.replyCount > 0 && item.specialChildId.isNotBlank()) {
                                                { activeReplyParent = item }
                                            } else null
                                        )
                                    }
                                    if (hasMore) {
                                        item(key = "load_more_$sort", contentType = "footer") {
                                            Box(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .padding(top = 4.dp),
                                                contentAlignment = Alignment.Center
                                            ) {
                                                Surface(
                                                    onClick = { if (!isLoadingMore) loadPage(sort, page + 1, append = true) },
                                                    shape = CircleShape,
                                                    color = if (isDark) Color.White.copy(alpha = 0.08f) else colors.surface,
                                                    border = BorderStroke(1.dp, if (isDark) Color.White.copy(alpha = 0.12f) else colors.borderSubtle)
                                                ) {
                                                    Row(
                                                        modifier = Modifier.padding(horizontal = 18.dp, vertical = 9.dp),
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                                    ) {
                                                        if (isLoadingMore) {
                                                            CircularProgressIndicator(
                                                                color = colors.accent,
                                                                strokeWidth = 2.dp,
                                                                modifier = Modifier.size(14.dp)
                                                            )
                                                        }
                                                        Text(
                                                            text = if (isLoadingMore) "加载中..." else "加载更多评论",
                                                            color = colors.textSecondary,
                                                            fontSize = 12.5.sp,
                                                            fontWeight = FontWeight.Medium
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (!previewImageUrl.isNullOrBlank()) {
        Dialog(onDismissRequest = { previewImageUrl = null }) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(20.dp))
                    .background(Color(0xFF020617))
                    .clickable { previewImageUrl = null }
            ) {
                AsyncImage(
                    model = previewImageUrl,
                    contentDescription = "评论配图",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 220.dp, max = 520.dp)
                )
            }
        }
    }
}

@Composable
private fun CommentRepliesThreadPane(
    kugouAlbumAudioId: String?,
    parent: MuseApiClient.SongCommentItem,
    api: MuseApiClient,
    onErrorToast: (String) -> Unit,
    onBack: () -> Unit,
    onTapImage: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    val colors = LocalMuseColors.current
    val isDark = colors.isDark
    var replies by remember(parent.id) { mutableStateOf<List<MuseApiClient.SongCommentItem>>(emptyList()) }
    var totalCount by remember(parent.id) { mutableIntStateOf(parent.replyCount) }
    var page by remember(parent.id) { mutableIntStateOf(1) }
    var hasMore by remember(parent.id) { mutableStateOf(false) }
    var isLoading by remember(parent.id) { mutableStateOf(true) }
    var isLoadingMore by remember(parent.id) { mutableStateOf(false) }
    var errorMsg by remember(parent.id) { mutableStateOf<String?>(null) }
    val repliesListState = remember(parent.id) { androidx.compose.foundation.lazy.LazyListState() }

    fun fetchReplies(targetPage: Int, append: Boolean) {
        scope.launch {
            if (append) isLoadingMore = true else {
                isLoading = true
                errorMsg = null
            }
            runCatching {
                api.getCommentReplies(
                    specialId = parent.specialChildId,
                    tid = parent.id,
                    albumAudioId = kugouAlbumAudioId,
                    code = parent.commentCode.ifBlank { null },
                    page = targetPage,
                    pageSize = 20
                )
            }.onSuccess { res ->
                if (append) {
                    val existing = replies.map { it.id }.toHashSet()
                    replies = replies + res.list.filterNot { it.id in existing }
                } else {
                    replies = res.list
                }
                if (res.count > 0) totalCount = res.count
                page = res.page
                hasMore = res.hasMore
            }.onFailure { err ->
                if (!append) errorMsg = err.message ?: "回复加载失败"
                else onErrorToast(err.message ?: "加载更多回复失败")
            }
            isLoading = false
            isLoadingMore = false
        }
    }

    LaunchedEffect(parent.id) {
        fetchReplies(1, append = false)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 18.dp)
    ) {
        // Header with Back button + Reply Count
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            IconButton(
                onClick = onBack,
                modifier = Modifier
                    .size(34.dp)
                    .clip(CircleShape)
                    .background(if (isDark) Color.White.copy(alpha = 0.09f) else colors.chipBackground)
            ) {
                Icon(
                    Icons.AutoMirrored.Rounded.ArrowBack,
                    contentDescription = "返回评论列表",
                    tint = colors.textPrimary,
                    modifier = Modifier.size(18.dp)
                )
            }
            Text(
                text = if (totalCount > 0) "回复 ($totalCount)" else "全部回复",
                style = MaterialTheme.typography.titleLarge,
                color = colors.textPrimary
            )
        }

        Spacer(Modifier.height(12.dp))
        HorizontalDivider(color = if (isDark) Color.White.copy(alpha = 0.08f) else colors.borderSubtle)

        LazyColumn(
            state = repliesListState,
            contentPadding = PaddingValues(top = 12.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) {
            // Pinned Parent Comment Card
            item(key = "parent_${parent.id}", contentType = "parent") {
                SongCommentCard(
                    item = parent,
                    onTapImage = onTapImage,
                    onTapReplies = null,
                    isPinnedParent = true
                )
            }

            item(key = "replies_divider", contentType = "divider") {
                Row(
                    modifier = Modifier.padding(top = 4.dp, bottom = 2.dp, start = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .width(3.dp)
                            .height(13.dp)
                            .clip(CircleShape)
                            .background(colors.accent)
                    )
                    Text(
                        text = "楼层回复",
                        color = colors.textSecondary,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }

            when {
                isLoading -> {
                    item(key = "replies_loading") {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 36.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            CircularProgressIndicator(color = colors.accent, strokeWidth = 2.2.dp, modifier = Modifier.size(24.dp))
                        }
                    }
                }
                errorMsg != null -> {
                    item(key = "replies_error") {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 28.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text(errorMsg!!, color = colors.danger, fontSize = 13.sp)
                            Spacer(Modifier.height(6.dp))
                            TextButton(onClick = { fetchReplies(1, append = false) }) {
                                Text("重试", color = colors.accent, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
                replies.isEmpty() -> {
                    item(key = "replies_empty") {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 32.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text("暂无楼层回复", color = colors.textMuted, fontSize = 13.sp)
                        }
                    }
                }
                else -> {
                    items(
                        items = replies,
                        key = { "rep_${it.id}" },
                        contentType = { "comment_card" }
                    ) { rep ->
                        SongCommentCard(
                            item = rep,
                            onTapImage = onTapImage,
                            onTapReplies = null
                        )
                    }
                    if (hasMore) {
                        item(key = "load_more_replies", contentType = "footer") {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(top = 4.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Surface(
                                    onClick = { if (!isLoadingMore) fetchReplies(page + 1, append = true) },
                                    shape = CircleShape,
                                    color = if (isDark) Color.White.copy(alpha = 0.08f) else colors.surface,
                                    border = BorderStroke(1.dp, if (isDark) Color.White.copy(alpha = 0.12f) else colors.borderSubtle)
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 18.dp, vertical = 9.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        if (isLoadingMore) {
                                            CircularProgressIndicator(
                                                color = colors.accent,
                                                strokeWidth = 2.dp,
                                                modifier = Modifier.size(14.dp)
                                            )
                                        }
                                        Text(
                                            text = if (isLoadingMore) "加载中..." else "加载更多回复",
                                            color = colors.textSecondary,
                                            fontSize = 12.5.sp,
                                            fontWeight = FontWeight.Medium
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SongCommentCard(
    item: MuseApiClient.SongCommentItem,
    onTapImage: (String) -> Unit,
    onTapReplies: (() -> Unit)? = null,
    isPinnedParent: Boolean = false
) {
    val context = LocalContext.current
    val colors = LocalMuseColors.current
    val isDark = colors.isDark
    val cardBg = when {
        isPinnedParent && isDark -> Color(0x283B82F6)
        isPinnedParent && !isDark -> colors.accentSoft
        isDark -> Color(0xFF1E293B).copy(alpha = 0.72f)
        else -> colors.surface
    }
    val cardBorder = when {
        isPinnedParent -> colors.accent.copy(alpha = if (isDark) 0.45f else 0.30f)
        isDark -> Color.White.copy(alpha = 0.06f)
        else -> colors.borderSubtle
    }
    val avatarReq = remember(item.userAvatar) {
        item.userAvatar?.takeIf { it.isNotBlank() }?.let { url ->
            ImageRequest.Builder(context)
                .data(url)
                .size(96, 96)
                .crossfade(false)
                .build()
        }
    }
    val metaText = remember(item.addTime, item.location) {
        val t = item.addTime.trim()
        val loc = item.location.trim()
        when {
            t.isNotEmpty() && loc.isNotEmpty() -> "$t · $loc"
            t.isNotEmpty() -> t
            else -> loc
        }
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(cardBg)
            .border(1.dp, cardBorder, RoundedCornerShape(18.dp))
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(colors.chipBackground),
                    contentAlignment = Alignment.Center
                ) {
                    if (avatarReq != null) {
                        AsyncImage(
                            model = avatarReq,
                            contentDescription = item.userName,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize()
                        )
                    } else {
                        Text(
                            text = item.userName.trim().take(1).ifEmpty { "乐" },
                            color = colors.accent,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = item.userName.ifBlank { "乐迷" },
                        color = colors.textPrimary,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (metaText.isNotEmpty()) {
                        Text(
                            text = metaText,
                            color = colors.textMuted,
                            fontSize = 10.5.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
                if (item.likeCount > 0) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            Icons.Rounded.ThumbUpOffAlt,
                            contentDescription = "点赞数",
                            tint = colors.textMuted,
                            modifier = Modifier.size(14.dp)
                        )
                        Text(
                            text = formatCommentLikeCount(item.likeCount),
                            style = MonoNumberStyle.copy(fontSize = 11.5.sp),
                            color = colors.textSecondary
                        )
                    }
                }
            }

            if (item.replyToUser.isNotBlank()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (isDark) Color.White.copy(alpha = 0.05f) else colors.chipBackground)
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        text = "回复 @${item.replyToUser}" + if (item.replyToContent.isNotBlank()) "：${item.replyToContent}" else "",
                        color = colors.textSecondary,
                        fontSize = 11.5.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            if (item.content.isNotBlank()) {
                Text(
                    text = item.content,
                    color = colors.textPrimary,
                    fontSize = 13.8.sp,
                    lineHeight = 20.5.sp
                )
            }

            if (item.images.isNotEmpty()) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    item.images.take(4).forEach { imgUrl ->
                        val thumbReq = remember(imgUrl) {
                            ImageRequest.Builder(context)
                                .data(imgUrl)
                                .size(228, 228)
                                .crossfade(false)
                                .build()
                        }
                        AsyncImage(
                            model = thumbReq,
                            contentDescription = "评论图片",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .size(74.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(colors.chipBackground)
                                .border(1.dp, cardBorder, RoundedCornerShape(12.dp))
                                .clickable { onTapImage(imgUrl) }
                        )
                    }
                }
            }

            if (item.replyCount > 0 && !isPinnedParent) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Row(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(colors.accentSoft)
                            .border(0.8.dp, colors.accent.copy(alpha = if (isDark) 0.35f else 0.22f), CircleShape)
                            .then(if (onTapReplies != null) Modifier.clickable(onClick = onTapReplies) else Modifier)
                            .padding(start = 10.dp, end = 6.dp, top = 4.dp, bottom = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        Text(
                            text = "${item.replyCount} 条回复",
                            color = colors.accent,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        if (onTapReplies != null) {
                            Icon(
                                Icons.Rounded.ChevronRight,
                                contentDescription = "展开回复",
                                tint = colors.accent,
                                modifier = Modifier.size(14.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}
