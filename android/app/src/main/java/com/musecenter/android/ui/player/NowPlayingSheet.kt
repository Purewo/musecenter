package com.musecenter.android.ui.player

import android.graphics.Bitmap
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
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.QueueMusic
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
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
import com.musecenter.android.data.model.*
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.player.PlaybackUiState
import com.musecenter.android.ui.components.*
import com.musecenter.android.ui.theme.LocalAdaptiveLayout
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
    onPlayFromQueue: (Song) -> Unit,
    onRemoveFromQueue: (String) -> Unit,
    onClearQueue: () -> Unit,
    onSetSleepMinutes: (Int) -> Unit,
    onSetSleepEndOfTrack: () -> Unit,
    onCancelSleepTimer: () -> Unit
) {
    val song = playback.currentSong ?: return
    val coverUrl = remember(song.coverUrl) { coverResolver(song.coverUrl) }
    val layout = LocalAdaptiveLayout.current
    val scope = rememberCoroutineScope()

    var showLyrics by remember(song.id) { mutableStateOf(false) }
    var theaterRightTab by remember { mutableStateOf(0) } // 0 = Lyrics, 1 = Queue
    var showModeSheet by remember { mutableStateOf(false) }
    var showQueueSheet by remember { mutableStateOf(false) }
    var showSleepSheet by remember { mutableStateOf(false) }
    var showLyricSearchSidebar by remember(song.id) { mutableStateOf(false) }
    var isSavingLyrics by remember(song.id) { mutableStateOf(false) }

    val isLyricsSaved = playback.lyrics?.source.equals("Manual", ignoreCase = true)
    val currentLrcContent = playback.lyrics?.lrcContent?.takeIf { it.isNotBlank() }

    fun saveCurrentLyricsPermanently() {
        if (song.isKugouOnline) {
            repo.emitToast("请先转存到云盘后再保存歌词", ToastStyle.INFO)
            return
        }
        val content = currentLrcContent
        if (content.isNullOrBlank()) {
            showLyricSearchSidebar = true
            return
        }
        if (!isAdmin) {
            repo.emitToast("需要管理员权限才能永久保存歌词", ToastStyle.WARNING)
            return
        }
        if (isSavingLyrics) return
        scope.launch {
            isSavingLyrics = true
            runCatching { repo.api.saveManualLyrics(song.id, content) }
                .onSuccess {
                    onLyricsSaved(song.id, content)
                    repo.emitToast("歌词已永久保存到云端", ToastStyle.SUCCESS)
                }
                .onFailure {
                    repo.emitToast(it.message ?: "保存歌词失败", ToastStyle.ERROR)
                }
            isSavingLyrics = false
        }
    }

    fun onCloudIconClick() {
        when {
            song.isKugouOnline -> repo.emitToast("在线曲目暂不支持保存，请先转存到云盘", ToastStyle.INFO)
            isLyricsSaved -> repo.emitToast("歌词已永久保存（长按云朵可重新搜索匹配）", ToastStyle.INFO)
            currentLrcContent != null -> saveCurrentLyricsPermanently()
            else -> showLyricSearchSidebar = true
        }
    }

    var coverBitmap by remember(song.id) { mutableStateOf<Bitmap?>(null) }
    val envelopeTheme = remember(coverBitmap) { extractEnvelopeTheme(coverBitmap) }
    val dominantColor = remember(coverBitmap, song.id) {
        extractDominantAccent(coverBitmap, generativePaletteFor("${song.id}:${song.title}").start)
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

    val currentLyricLine = remember(playback.lyrics, playback.positionMs) {
        val lines = playback.lyrics?.lines.orEmpty()
        if (lines.isEmpty()) null
        else {
            val idx = activeLyricIndex(lines, playback.positionMs / 1000.0, 0.25)
            lines.getOrNull(idx)?.text
        }
    }

    val fadePulse = rememberInfiniteTransition(label = "sleep_btn_pulse").animateFloat(
        initialValue = 0.5f, targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(550), RepeatMode.Reverse),
        label = "sleep_alpha"
    )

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
                coverUrl = coverUrl,
                playback = playback,
                envelopeTheme = envelopeTheme,
                dominantColor = dominantColor,
                isFavorite = isFavorite,
                isLyricsSaved = isLyricsSaved,
                isSavingLyrics = isSavingLyrics,
                compact = layout.isCompactLandscape,
                rightTab = theaterRightTab,
                onSelectRightTab = { theaterRightTab = it },
                currentFraction = currentFraction,
                displayPositionMs = displayPositionMs,
                durationMs = durationMs,
                fadePulseAlpha = fadePulse.value,
                onCollapse = onCollapse,
                onOpenModeSheet = { showModeSheet = true },
                onOpenSleepSheet = { showSleepSheet = true },
                onOpenSongActions = { onOpenSongActions(song) },
                onCloudClick = { onCloudIconClick() },
                onOpenLyricSearch = { showLyricSearchSidebar = true },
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
                onPlayFromQueue = onPlayFromQueue,
                onRemoveFromQueue = onRemoveFromQueue,
                onClearQueue = onClearQueue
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
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    IconButton(
                        onClick = onCollapse,
                        modifier = Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.1f))
                    ) {
                        Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = "收起", tint = Color.White, modifier = Modifier.size(26.dp))
                    }

                    // 8-Mode Visual Stage Picker Pill (Fixes legacy mobile web bug #1!)
                    Row(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.12f))
                            .border(1.dp, Color.White.copy(alpha = 0.18f), CircleShape)
                            .clickable { showModeSheet = true }
                            .padding(horizontal = 14.dp, vertical = 7.dp),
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
                        Icon(Icons.Rounded.ExpandMore, contentDescription = null, tint = Color.White.copy(alpha = 0.7f), modifier = Modifier.size(15.dp))
                    }

                    IconButton(
                        onClick = { onOpenSongActions(song) },
                        modifier = Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.1f))
                    ) {
                        Icon(Icons.Rounded.MoreHoriz, contentDescription = "歌曲菜单", tint = Color.White, modifier = Modifier.size(22.dp))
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
                    if (lyricsMode) {
                        FullLyricsView(
                            lyrics = playback.lyrics,
                            isLoading = playback.isLyricsLoading,
                            positionMs = playback.positionMs,
                            onSeekToMs = onSeekTo,
                            onRetry = { onRetryLyrics(song.id) },
                            onOpenLyricSearch = { showLyricSearchSidebar = true },
                            onTapBackground = { showLyrics = false }
                        )
                    } else {
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .clickable(
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null,
                                    onClick = { showLyrics = true }
                                ),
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
                                    dominantColor = dominantColor
                                )
                            }

                            // Compact animated single-line lyrics preview pill
                            Box(
                                modifier = Modifier
                                    .padding(horizontal = 28.dp, vertical = 6.dp)
                                    .clip(CircleShape)
                                    .background(Color.White.copy(alpha = 0.08f))
                                    .border(1.dp, Color.White.copy(alpha = 0.1f), CircleShape)
                                    .clickable { showLyrics = true }
                                    .padding(horizontal = 16.dp, vertical = 8.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                val lyricText = when {
                                    playback.isLyricsLoading -> "正在寻找歌词..."
                                    !currentLyricLine.isNullOrBlank() -> currentLyricLine
                                    playback.lyrics?.plainLines?.isNotEmpty() == true -> playback.lyrics.plainLines.first()
                                    else -> "未匹配到歌词 · 轻触搜索歌词"
                                }
                                Text(
                                    text = lyricText,
                                    color = Color.White.copy(alpha = 0.86f),
                                    fontSize = 13.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                }
            }

            // Song Metadata Row + Sleep Timer + Favorite + Lyrics Toggle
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
                        if (!song.isKugouOnline) {
                            LyricsCloudSaveIcon(
                                isSaved = isLyricsSaved,
                                isSaving = isSavingLyrics,
                                onClick = { onCloudIconClick() },
                                onLongClick = { showLyricSearchSidebar = true }
                            )
                        }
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

                // Sleep Timer Pill / Tactile Glass Icon
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (playback.sleepTimer.isActive) {
                        Row(
                            modifier = Modifier
                                .alpha(if (playback.sleepTimer.isFadingOut) fadePulse.value else 1f)
                                .shadow(10.dp, CircleShape, spotColor = Color(0xFF3B82F6))
                                .clip(CircleShape)
                                .background(Brush.verticalGradient(listOf(Color(0xFF3B82F6), Color(0xFF1D4ED8))))
                                .border(1.dp, Color.White.copy(alpha = 0.3f), CircleShape)
                                .bouncyClickable(pressedScale = 0.93f) { showSleepSheet = true }
                                .padding(horizontal = 10.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Icon(Icons.Rounded.Bedtime, contentDescription = "睡眠定时", tint = Color.White, modifier = Modifier.size(14.dp))
                            Text(playback.sleepTimer.compactLabel(), style = MonoNumberStyle.copy(fontSize = 11.sp, color = Color.White))
                        }
                    } else {
                        SculptedGlassIconButton(
                            onClick = { showSleepSheet = true },
                            size = 38.dp
                        ) {
                            Icon(Icons.Rounded.Bedtime, contentDescription = "睡眠定时", tint = Color.White.copy(alpha = 0.8f), modifier = Modifier.size(19.dp))
                        }
                    }

                    // Lyrics toggle
                    SculptedGlassIconButton(
                        onClick = { showLyrics = !showLyrics },
                        size = 38.dp,
                        highlighted = showLyrics,
                        highlightColor = Color(0xFF3B82F6)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Lyrics,
                            contentDescription = "歌词",
                            tint = if (showLyrics) Color(0xFF93C5FD) else Color.White.copy(alpha = 0.8f),
                            modifier = Modifier.size(19.dp)
                        )
                    }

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

                SculptedGlassIconButton(onClick = { showQueueSheet = true }, size = 44.dp) {
                    Icon(Icons.AutoMirrored.Rounded.QueueMusic, contentDescription = "播放队列", tint = Color.White.copy(alpha = 0.88f), modifier = Modifier.size(21.dp))
                }
            }
        }
        }

        // Right-Side Lyric Search & Live Preview Sidebar
        AnimatedVisibility(
            visible = showLyricSearchSidebar,
            enter = fadeIn(tween(220)),
            exit = fadeOut(tween(180))
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = if (layout.isWide) 0.34f else 0.56f))
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = { showLyricSearchSidebar = false }
                    )
            )
        }
        AnimatedVisibility(
            visible = showLyricSearchSidebar,
            enter = slideInHorizontally(initialOffsetX = { it }, animationSpec = spring(dampingRatio = 0.88f, stiffness = Spring.StiffnessMediumLow)) + fadeIn(),
            exit = slideOutHorizontally(targetOffsetX = { it }, animationSpec = tween(220)) + fadeOut(),
            modifier = Modifier.align(Alignment.CenterEnd)
        ) {
            LyricSearchSidebar(
                song = song,
                repo = repo,
                currentLyricLine = currentLyricLine,
                isLyricsSaved = isLyricsSaved,
                isSavingLyrics = isSavingLyrics,
                hasLyricsContent = currentLrcContent != null,
                isWide = layout.isWide,
                onSelectLyrics = { result ->
                    onPreviewLyrics(song.id, result)
                    if (!layout.useTheaterPlayer) showLyrics = true
                },
                onSaveCurrentLyrics = { saveCurrentLyricsPermanently() },
                onClose = { showLyricSearchSidebar = false }
            )
        }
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
                Text("8 种净界专属视觉模式，支持实时音频频谱响应", style = MaterialTheme.typography.bodySmall, color = Color(0xFF94A3B8))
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

    // --- Play Queue Bottom Sheet ---
    if (showQueueSheet) {
        var filter by remember { mutableStateOf("") }
        val filteredQueue = remember(playback.queue, filter) {
            val q = filter.trim().lowercase()
            if (q.isEmpty()) playback.queue
            else playback.queue.filter {
                it.displayTitle.lowercase().contains(q) || it.displayArtist.lowercase().contains(q)
            }
        }
        ModalBottomSheet(
            onDismissRequest = { showQueueSheet = false },
            containerColor = Color(0xFF0F172A),
            contentColor = Color.White,
            shape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 520.dp)
                    .navigationBarsPadding()
                    .padding(horizontal = 18.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text("播放队列 (${playback.queue.size})", style = MaterialTheme.typography.titleLarge, color = Color.White)
                        Text(playback.playMode.label, style = MaterialTheme.typography.bodySmall, color = Color(0xFF94A3B8))
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        TextButton(onClick = onCyclePlayMode) {
                            Text("切换模式", color = Color(0xFF60A5FA))
                        }
                        TextButton(onClick = onClearQueue) {
                            Text("清空", color = Color(0xFFFB7185))
                        }
                    }
                }
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = filter,
                    onValueChange = { filter = it },
                    placeholder = { Text("在队列中筛选歌曲...", color = Color(0xFF64748B)) },
                    leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null, tint = Color(0xFF94A3B8)) },
                    singleLine = true,
                    shape = RoundedCornerShape(16.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedTextColor = Color.White,
                        unfocusedTextColor = Color.White,
                        focusedBorderColor = Color(0xFF60A5FA),
                        unfocusedBorderColor = Color(0xFF1E293B),
                        focusedContainerColor = Color(0xFF1E293B),
                        unfocusedContainerColor = Color(0xFF1E293B)
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(10.dp))
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                    contentPadding = PaddingValues(bottom = 20.dp)
                ) {
                    items(filteredQueue, key = { it.id }) { item ->
                        val isCur = item.id == song.id
                        val isUpNext = item.id in playback.playNextIds
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(16.dp))
                                .background(if (isCur) Color(0x332563EB) else Color.Transparent)
                                .clickable { onPlayFromQueue(item) }
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            if (isCur) {
                                MiniEqualizerBars(isPlaying = playback.isPlaying, color = Color(0xFF60A5FA))
                                Spacer(Modifier.width(10.dp))
                            }
                            Column(modifier = Modifier.weight(1f)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Text(
                                        text = item.displayTitle,
                                        color = if (isCur) Color(0xFF93C5FD) else Color.White,
                                        fontWeight = if (isCur) FontWeight.Bold else FontWeight.Medium,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f, fill = false)
                                    )
                                    if (isUpNext) {
                                        Box(
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(6.dp))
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
                                    fontSize = 12.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            IconButton(onClick = { onRemoveFromQueue(item.id) }, modifier = Modifier.size(34.dp)) {
                                Icon(Icons.Rounded.Close, contentDescription = "移除", tint = Color(0xFF64748B), modifier = Modifier.size(18.dp))
                            }
                        }
                    }
                }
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
 * Dual-pane Theater Now Playing layout for Tablet & Phone Landscape:
 * - Left pane: Vinyl / Halo / WindLetter visual stage (auto-scaled) + transport controls (on tablet)
 * - Right pane: Always-visible live scrolling lyrics / inline queue switcher (+ compact controls on short phone landscape)
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TheaterNowPlayingLayout(
    song: Song,
    coverUrl: String?,
    playback: PlaybackUiState,
    envelopeTheme: EnvelopeTheme,
    dominantColor: Color,
    isFavorite: Boolean,
    isLyricsSaved: Boolean,
    isSavingLyrics: Boolean,
    compact: Boolean,
    rightTab: Int,
    onSelectRightTab: (Int) -> Unit,
    currentFraction: Float,
    displayPositionMs: Long,
    durationMs: Long,
    fadePulseAlpha: Float,
    onCollapse: () -> Unit,
    onOpenModeSheet: () -> Unit,
    onOpenSleepSheet: () -> Unit,
    onOpenSongActions: () -> Unit,
    onCloudClick: () -> Unit,
    onOpenLyricSearch: () -> Unit,
    onSeekFractionChange: (Float) -> Unit,
    onSeekFinished: () -> Unit,
    onSeekToMs: (Long) -> Unit,
    onTogglePlay: () -> Unit,
    onNext: () -> Unit,
    onPrevious: () -> Unit,
    onCyclePlayMode: () -> Unit,
    onToggleFavorite: () -> Unit,
    onRetryLyrics: () -> Unit,
    onPlayFromQueue: (Song) -> Unit,
    onRemoveFromQueue: (String) -> Unit,
    onClearQueue: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding()
            .navigationBarsPadding()
            .displayCutoutPadding()
            .padding(horizontal = if (compact) 14.dp else 26.dp, vertical = if (compact) 6.dp else 12.dp)
    ) {
        // Top Header Bar: Collapse (left), Lyrics/Queue Capsule (dead-center!), Stage Mode + Sleep + More (top-right!)
        Box(
            modifier = Modifier.fillMaxWidth()
        ) {
            IconButton(
                onClick = onCollapse,
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .size(if (compact) 34.dp else 40.dp)
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.1f))
            ) {
                Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = "收起", tint = Color.White, modifier = Modifier.size(if (compact) 22.dp else 26.dp))
            }

            // Dead-center Lyrics / Queue Segmented Capsule
            Row(
                modifier = Modifier
                    .align(Alignment.Center)
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.12f))
                    .border(1.dp, Color.White.copy(alpha = 0.18f), CircleShape)
                    .padding(3.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                listOf("歌词", "队列 (${playback.queue.size})").forEachIndexed { idx, label ->
                    val sel = rightTab == idx
                    Box(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(if (sel) Color.White.copy(alpha = 0.24f) else Color.Transparent)
                            .clickable { onSelectRightTab(idx) }
                            .padding(horizontal = if (compact) 14.dp else 18.dp, vertical = if (compact) 5.dp else 6.dp)
                    ) {
                        Text(
                            text = label,
                            color = if (sel) Color.White else Color.White.copy(alpha = 0.68f),
                            fontSize = if (compact) 11.5.sp else 12.5.sp,
                            fontWeight = if (sel) FontWeight.Bold else FontWeight.Medium
                        )
                    }
                }
            }

            // Top-right: Icon-only Visual Stage Mode Picker + Sleep Timer + Song Menu
            Row(
                modifier = Modifier.align(Alignment.CenterEnd),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                SculptedGlassIconButton(onClick = onOpenModeSheet, size = if (compact) 34.dp else 38.dp) {
                    Icon(Icons.Rounded.AutoAwesome, contentDescription = "切换播放样式", tint = Color(0xFF93C5FD), modifier = Modifier.size(if (compact) 17.dp else 18.dp))
                }

                if (playback.sleepTimer.isActive) {
                    Row(
                        modifier = Modifier
                            .alpha(if (playback.sleepTimer.isFadingOut) fadePulseAlpha else 1f)
                            .clip(CircleShape)
                            .background(Color(0xFF2563EB))
                            .clickable(onClick = onOpenSleepSheet)
                            .padding(horizontal = 9.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(Icons.Rounded.Bedtime, contentDescription = "睡眠定时", tint = Color.White, modifier = Modifier.size(13.dp))
                        Text(playback.sleepTimer.compactLabel(), style = MonoNumberStyle.copy(fontSize = 10.sp, color = Color.White))
                    }
                } else {
                    SculptedGlassIconButton(onClick = onOpenSleepSheet, size = if (compact) 34.dp else 38.dp) {
                        Icon(Icons.Rounded.Bedtime, contentDescription = "睡眠定时", tint = Color.White.copy(alpha = 0.85f), modifier = Modifier.size(17.dp))
                    }
                }
                SculptedGlassIconButton(onClick = onOpenSongActions, size = if (compact) 34.dp else 38.dp) {
                    Icon(Icons.Rounded.MoreHoriz, contentDescription = "歌曲菜单", tint = Color.White, modifier = Modifier.size(19.dp))
                }
            }
        }

        Spacer(Modifier.height(if (compact) 4.dp else 10.dp))

        // Main Dual-Pane Theater Body
        Row(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(if (compact) 16.dp else 28.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            // LEFT PANE: Hero Visual Stage (+ Controls on Tablet)
            Column(
                modifier = Modifier
                    .weight(if (compact) 0.42f else 0.47f)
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
                        modifier = Modifier.fillMaxSize()
                    )
                }

                if (!compact) {
                    // Full Tablet Metadata + Sculpted 3D Controls directly below Artwork
                    Spacer(Modifier.height(10.dp))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 8.dp),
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
                                if (!song.isKugouOnline) {
                                    LyricsCloudSaveIcon(
                                        isSaved = isLyricsSaved,
                                        isSaving = isSavingLyrics,
                                        onClick = onCloudClick,
                                        onLongClick = onOpenLyricSearch
                                    )
                                }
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
                        onToggleQueue = { onSelectRightTab(if (rightTab == 1) 0 else 1) }
                    )
                }
            }

            // RIGHT PANE: Clean Airy Synced Lyrics / Inline Queue (+ Compact Controls on Phone Landscape)
            Column(
                modifier = Modifier
                    .weight(if (compact) 0.58f else 0.53f)
                    .fillMaxHeight()
            ) {
                if (rightTab == 1) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(bottom = 2.dp),
                        horizontalArrangement = Arrangement.End
                    ) {
                        TextButton(
                            onClick = onClearQueue,
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp)
                        ) {
                            Text("清空队列", color = Color(0xFFFB7185), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }

                // Live Lyrics OR Inline Queue Panel
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                ) {
                    if (rightTab == 0) {
                        FullLyricsView(
                            lyrics = playback.lyrics,
                            isLoading = playback.isLyricsLoading,
                            positionMs = playback.positionMs,
                            compact = compact,
                            onSeekToMs = onSeekToMs,
                            onRetry = onRetryLyrics,
                            onOpenLyricSearch = onOpenLyricSearch,
                            onTapBackground = {}
                        )
                    } else {
                        TheaterInlineQueue(
                            currentSong = song,
                            queue = playback.queue,
                            playNextIds = playback.playNextIds,
                            isPlaying = playback.isPlaying,
                            onPlay = onPlayFromQueue,
                            onRemove = onRemoveFromQueue
                        )
                    }
                }

                // Compact Phone Landscape Metadata + Seek + Controls anchored neatly at bottom of Right Pane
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
                                if (!song.isKugouOnline) {
                                    LyricsCloudSaveIcon(
                                        isSaved = isLyricsSaved,
                                        isSaving = isSavingLyrics,
                                        onClick = onCloudClick,
                                        onLongClick = onOpenLyricSearch
                                    )
                                }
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
                        onToggleQueue = { onSelectRightTab(if (rightTab == 1) 0 else 1) }
                    )
                }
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

@Composable
private fun TheaterInlineQueue(
    currentSong: Song,
    queue: List<Song>,
    playNextIds: List<String>,
    isPlaying: Boolean,
    onPlay: (Song) -> Unit,
    onRemove: (String) -> Unit
) {
    LazyColumn(
        contentPadding = PaddingValues(vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        items(queue, key = { "tq_${it.id}" }) { item ->
            val isCur = item.id == currentSong.id
            val isUpNext = item.id in playNextIds
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(if (isCur) Color(0x362563EB) else Color.White.copy(alpha = 0.04f))
                    .clickable { onPlay(item) }
                    .padding(horizontal = 12.dp, vertical = 9.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (isCur) {
                    MiniEqualizerBars(isPlaying = isPlaying, color = Color(0xFF60A5FA))
                    Spacer(Modifier.width(10.dp))
                }
                Column(modifier = Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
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
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(Color(0x383B82F6))
                                    .padding(horizontal = 5.dp, vertical = 1.dp)
                            ) {
                                Text("下一首", color = Color(0xFF93C5FD), fontSize = 9.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                    Text(
                        text = item.displayArtist,
                        color = Color.White.copy(alpha = 0.58f),
                        fontSize = 11.5.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                IconButton(onClick = { onRemove(item.id) }, modifier = Modifier.size(30.dp)) {
                    Icon(Icons.Rounded.Close, contentDescription = "移除", tint = Color.White.copy(alpha = 0.45f), modifier = Modifier.size(16.dp))
                }
            }
        }
    }
}

/**
 * Little Cloud Lyrics Save Icon placed beside the Song Title:
 * - Default (unsaved / previewing): white hollow cloud (CloudQueue)
 * - Saved permanently to server DB: filled solid emerald green cloud (Cloud)
 * - Tap saves current lyrics (or opens search if none); long-press always opens the right-side lyric search sidebar.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun LyricsCloudSaveIcon(
    isSaved: Boolean,
    isSaving: Boolean,
    onClick: () -> Unit,
    onLongClick: () -> Unit
) {
    Box(
        modifier = Modifier
            .size(28.dp)
            .clip(CircleShape)
            .combinedClickable(
                onClick = onClick,
                onLongClick = onLongClick
            ),
        contentAlignment = Alignment.Center
    ) {
        if (isSaving) {
            CircularProgressIndicator(
                color = Color(0xFF34D399),
                strokeWidth = 1.8.dp,
                modifier = Modifier.size(15.dp)
            )
        } else {
            Icon(
                imageVector = if (isSaved) Icons.Rounded.Cloud else Icons.Rounded.CloudQueue,
                contentDescription = if (isSaved) "歌词已永久保存" else "保存歌词到云端",
                tint = if (isSaved) Color(0xFF34D399) else Color.White.copy(alpha = 0.88f),
                modifier = Modifier.size(20.dp)
            )
        }
    }
}

/**
 * Right-side slide-over Lyric Search & Live Preview Sidebar.
 * Users can type any keyword, browse poster/title/artist candidates, tap one to immediately preview live synced lyrics,
 * and tap the green cloud save action (here or next to the song title) to save permanently.
 */
@Composable
private fun LyricSearchSidebar(
    song: Song,
    repo: MuseRepository,
    currentLyricLine: String?,
    isLyricsSaved: Boolean,
    isSavingLyrics: Boolean,
    hasLyricsContent: Boolean,
    isWide: Boolean,
    onSelectLyrics: (LyricsResult) -> Unit,
    onSaveCurrentLyrics: () -> Unit,
    onClose: () -> Unit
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
    var selectedHash by remember(song.id) { mutableStateOf<String?>(null) }
    var loadingHash by remember(song.id) { mutableStateOf<String?>(null) }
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

    Surface(
        modifier = Modifier
            .then(if (isWide) Modifier.width(380.dp) else Modifier.fillMaxWidth(0.90f))
            .fillMaxHeight(),
        color = Color(0xF20B1120),
        shape = RoundedCornerShape(topStart = 28.dp, bottomStart = 28.dp),
        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.14f)),
        shadowElevation = 24.dp
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 18.dp, vertical = 14.dp)
        ) {
            // Header Row
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column {
                    Text("搜索匹配歌词", color = Color.White, style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold))
                    Text("点击任意曲目即刻实时预览歌词", color = Color.White.copy(alpha = 0.55f), fontSize = 11.5.sp)
                }
                IconButton(
                    onClick = onClose,
                    modifier = Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.10f))
                ) {
                    Icon(Icons.Rounded.Close, contentDescription = "关闭", tint = Color.White, modifier = Modifier.size(18.dp))
                }
            }

            Spacer(Modifier.height(12.dp))

            // Keyword Search Field
            OutlinedTextField(
                value = keyword,
                onValueChange = { keyword = it },
                placeholder = { Text("输入歌名或歌手关键词...", color = Color.White.copy(alpha = 0.45f), fontSize = 13.sp) },
                leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null, tint = Color(0xFF93C5FD), modifier = Modifier.size(19.dp)) },
                trailingIcon = {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (keyword.isNotEmpty()) {
                            IconButton(onClick = { keyword = "" }, modifier = Modifier.size(32.dp)) {
                                Icon(Icons.Rounded.Close, contentDescription = "清空", tint = Color.White.copy(alpha = 0.55f), modifier = Modifier.size(16.dp))
                            }
                        }
                        TextButton(
                            onClick = { performSearch(keyword) },
                            contentPadding = PaddingValues(horizontal = 8.dp)
                        ) {
                            Text("搜索", color = Color(0xFF60A5FA), fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        }
                    }
                },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { performSearch(keyword) }),
                shape = RoundedCornerShape(16.dp),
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

            // Live Preview Strip & Save Action once a lyric is loaded/previewed
            if (hasLyricsContent && selectedHash != null) {
                Spacer(Modifier.height(10.dp))
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = Color(0x2434D399),
                    border = BorderStroke(1.dp, Color(0x5534D399)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = if (isLyricsSaved) "已永久保存到云端" else "正在实时预览歌词",
                                color = Color(0xFF6EE7B7),
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = currentLyricLine ?: "已加载歌词，可同步查看",
                                color = Color.White,
                                fontSize = 12.5.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        if (!song.isKugouOnline) {
                            Surface(
                                onClick = { if (!isLyricsSaved && !isSavingLyrics) onSaveCurrentLyrics() },
                                shape = CircleShape,
                                color = if (isLyricsSaved) Color(0xFF10B981) else Color.White.copy(alpha = 0.16f),
                                border = BorderStroke(1.dp, if (isLyricsSaved) Color(0xFF34D399) else Color.White.copy(alpha = 0.28f))
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Icon(
                                        imageVector = if (isLyricsSaved) Icons.Rounded.Cloud else Icons.Rounded.CloudQueue,
                                        contentDescription = null,
                                        tint = Color.White,
                                        modifier = Modifier.size(15.dp)
                                    )
                                    Text(
                                        text = when {
                                            isSavingLyrics -> "保存中"
                                            isLyricsSaved -> "已保存"
                                            else -> "保存歌词"
                                        },
                                        color = Color.White,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(10.dp))

            // Search Candidates List (Poster + Title + Artist + Album + Duration)
            Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                when {
                    isSearching -> {
                        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(color = Color(0xFF60A5FA), strokeWidth = 2.4.dp, modifier = Modifier.size(26.dp))
                        }
                    }
                    searchError != null -> {
                        Column(
                            modifier = Modifier.fillMaxSize(),
                            verticalArrangement = Arrangement.Center,
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text(searchError!!, color = Color(0xFFFB7185), fontSize = 12.5.sp)
                            Spacer(Modifier.height(8.dp))
                            TextButton(onClick = { performSearch(keyword) }) { Text("重试", color = Color(0xFF60A5FA)) }
                        }
                    }
                    candidates.isEmpty() -> {
                        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Text("没有找到相关歌曲，换个关键词试试", color = Color.White.copy(alpha = 0.55f), fontSize = 13.sp)
                        }
                    }
                    else -> {
                        LazyColumn(
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                            contentPadding = PaddingValues(bottom = 16.dp)
                        ) {
                            items(candidates, key = { "${it.hash}_${it.albumId}" }) { item ->
                                val isSel = selectedHash == item.hash
                                val isLoadingItem = loadingHash == item.hash
                                Surface(
                                    onClick = {
                                        if (loadingHash != null) return@Surface
                                        scope.launch {
                                            loadingHash = item.hash
                                            val fetched = repo.api.searchLyricsByName(
                                                trackName = item.title,
                                                artist = item.artist,
                                                hash = item.hash,
                                                duration = item.duration
                                            )
                                            loadingHash = null
                                            if (fetched.status == "found" && !fetched.lrcContent.isNullOrBlank()) {
                                                selectedHash = item.hash
                                                onSelectLyrics(fetched)
                                                repo.emitToast("已加载「${item.title}」歌词预览，点云朵可永久保存", ToastStyle.INFO)
                                            } else {
                                                repo.emitToast("该版本暂无可用歌词，请尝试其他结果", ToastStyle.WARNING)
                                            }
                                        }
                                    },
                                    shape = RoundedCornerShape(16.dp),
                                    color = if (isSel) Color(0x362563EB) else Color.White.copy(alpha = 0.06f),
                                    border = BorderStroke(
                                        1.dp,
                                        if (isSel) Color(0xFF60A5FA) else Color.White.copy(alpha = 0.08f)
                                    ),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Row(
                                        modifier = Modifier.padding(10.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(11.dp)
                                    ) {
                                        MuseArtwork(
                                            url = item.coverUrl,
                                            seed = "lrc_cand:${item.hash}",
                                            contentDescription = item.title,
                                            modifier = Modifier
                                                .size(50.dp)
                                                .clip(RoundedCornerShape(12.dp))
                                        )
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = item.title,
                                                color = if (isSel) Color(0xFF93C5FD) else Color.White,
                                                fontSize = 13.5.sp,
                                                fontWeight = FontWeight.Bold,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                            Spacer(Modifier.height(2.dp))
                                            Text(
                                                text = buildString {
                                                    append(item.artist)
                                                    if (item.album.isNotBlank()) append(" · ${item.album}")
                                                },
                                                color = Color.White.copy(alpha = 0.62f),
                                                fontSize = 11.5.sp,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                            if (item.duration > 0) {
                                                Spacer(Modifier.height(2.dp))
                                                Text(
                                                    text = formatDuration(item.duration),
                                                    style = MonoNumberStyle.copy(fontSize = 10.sp),
                                                    color = Color.White.copy(alpha = 0.44f)
                                                )
                                            }
                                        }
                                        if (isLoadingItem) {
                                            CircularProgressIndicator(
                                                color = Color(0xFF60A5FA),
                                                strokeWidth = 2.dp,
                                                modifier = Modifier.size(18.dp)
                                            )
                                        } else if (isSel) {
                                            Icon(
                                                Icons.Rounded.CheckCircle,
                                                contentDescription = "已选中预览",
                                                tint = Color(0xFF60A5FA),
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
