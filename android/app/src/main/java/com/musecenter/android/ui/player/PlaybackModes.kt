package com.musecenter.android.ui.player

import android.graphics.Bitmap
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.*
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Air
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.ChevronLeft
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Cloud
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.MusicNote
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.zIndex
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.data.model.BackgroundMode
import com.musecenter.android.data.model.Song
import com.musecenter.android.player.VisualizerBus
import com.musecenter.android.ui.components.*
import kotlinx.coroutines.delay
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

/**
 * Full-bleed atmospheric backdrop adapting to all 8 MuseCenter playback modes.
 */
@Composable
fun PlayerAmbientBackdrop(
    song: Song,
    coverFullUrl: String?,
    mode: BackgroundMode,
    isPlaying: Boolean,
    dominantColor: Color,
    onBitmapLoaded: (Bitmap) -> Unit,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .fillMaxSize()
            .background(if (mode == BackgroundMode.STARRY) Color(0xFF050510) else Color(0xFF0A0F1F))
    ) {
        // Blurred artwork wall
        MuseArtwork(
            url = coverFullUrl,
            seed = "${song.id}:${song.title}",
            contentDescription = null,
            onBitmapLoaded = onBitmapLoaded,
            modifier = Modifier
                .fillMaxSize()
                .scale(1.45f)
                .alpha(if (mode == BackgroundMode.STARRY) 0.22f else 0.52f)
                .blur(if (mode == BackgroundMode.STARRY) 56.dp else 44.dp)
        )

        // Color-tuned velvet scrim
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        colors = if (mode == BackgroundMode.STARRY) {
                            listOf(Color(0xB8050510), Color(0xCC060818), Color(0xEE04050D))
                        } else {
                            listOf(
                                Color(0x7A090E1A),
                                dominantColor.copy(alpha = 0.16f),
                                Color(0xCC070B16),
                                Color(0xF2060912)
                            )
                        }
                    )
                )
        )

        // Mode-specific ambient particles
        if (mode == BackgroundMode.STARRY) {
            StarryCosmosAmbient(isPlaying = isPlaying, modifier = Modifier.fillMaxSize())
        } else if (mode == BackgroundMode.LYRICS) {
            WindPetalsAmbient(isPlaying = isPlaying, modifier = Modifier.fillMaxSize())
        }
    }
}

/**
 * 50 twinkling stars + diagonal shooting meteor crossing every 12 seconds while playing.
 */
@Composable
private fun StarryCosmosAmbient(
    isPlaying: Boolean,
    modifier: Modifier = Modifier
) {
    val stars = remember {
        val rng = Random(2026)
        List(50) {
            Triple(rng.nextFloat(), rng.nextFloat(), 1f + rng.nextFloat() * 2.2f)
        }
    }
    val infinite = rememberInfiniteTransition(label = "starry")
    val twinkle by infinite.animateFloat(
        initialValue = 0f,
        targetValue = (2 * PI).toFloat(),
        animationSpec = infiniteRepeatable(tween(4200, easing = LinearEasing)),
        label = "twinkle"
    )
    val meteorCycle by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(12_000, easing = LinearEasing)),
        label = "meteor"
    )

    Canvas(modifier = modifier) {
        // Soft blue/indigo cosmic nebulae
        drawCircle(
            brush = Brush.radialGradient(
                listOf(Color(0x333B82F6), Color.Transparent),
                center = Offset(size.width * 0.2f, size.height * 0.25f),
                radius = size.width * 0.65f
            ),
            radius = size.width * 0.65f,
            center = Offset(size.width * 0.2f, size.height * 0.25f)
        )
        drawCircle(
            brush = Brush.radialGradient(
                listOf(Color(0x2E8B5CF6), Color.Transparent),
                center = Offset(size.width * 0.85f, size.height * 0.7f),
                radius = size.width * 0.65f
            ),
            radius = size.width * 0.65f,
            center = Offset(size.width * 0.85f, size.height * 0.7f)
        )

        // 50 twinkling stars
        stars.forEachIndexed { i, (nx, ny, radius) ->
            val alpha = (0.28f + 0.68f * ((sin(twinkle + i * 0.9f) + 1f) / 2f)).coerceIn(0.15f, 0.95f)
            drawCircle(
                color = Color.White.copy(alpha = alpha),
                radius = radius,
                center = Offset(size.width * nx, size.height * ny)
            )
        }

        // Signature shooting meteor crossing diagonally once every 12 seconds while playing
        if (isPlaying && meteorCycle < 0.14f) {
            val t = meteorCycle / 0.14f // 0..1 over ~1.68s
            val headX = size.width * (1.08f - t * 1.28f)
            val headY = size.height * (0.06f + t * 0.44f)
            val tailLen = 190.dp.toPx()
            val tailX = headX + tailLen * 0.86f
            val tailY = headY - tailLen * 0.48f
            val fade = sin(PI * t).toFloat().coerceIn(0f, 1f)
            drawLine(
                brush = Brush.linearGradient(
                    colors = listOf(Color.White.copy(alpha = 0.95f * fade), Color(0xFF93C5FD).copy(alpha = 0.45f * fade), Color.Transparent),
                    start = Offset(headX, headY),
                    end = Offset(tailX, tailY)
                ),
                start = Offset(headX, headY),
                end = Offset(tailX, tailY),
                strokeWidth = 2.6.dp.toPx(),
                cap = StrokeCap.Round
            )
            drawCircle(
                color = Color.White.copy(alpha = fade),
                radius = 3.5.dp.toPx(),
                center = Offset(headX, headY)
            )
        }
    }
}

/**
 * 20 drifting wind petals for "风中信笺" mode.
 */
@Composable
private fun WindPetalsAmbient(
    isPlaying: Boolean,
    modifier: Modifier = Modifier
) {
    val seeds = remember {
        val rng = Random(777)
        List(20) {
            FloatArray(4) { idx ->
                when (idx) {
                    0 -> rng.nextFloat() // phase offset
                    1 -> rng.nextFloat() // y base
                    2 -> 3f + rng.nextFloat() * 5f // size
                    else -> 0.6f + rng.nextFloat() * 0.8f // speed
                }
            }
        }
    }
    val infinite = rememberInfiniteTransition(label = "wind_petals")
    val progress by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(11_000, easing = LinearEasing)),
        label = "wind_t"
    )
    if (!isPlaying) return

    Canvas(modifier = modifier) {
        seeds.forEach { s ->
            val t = (progress * s[3] + s[0]) % 1f
            val x = size.width * (1.1f - t * 1.25f)
            val y = size.height * ((s[1] + t * 0.35f) % 1.05f) + sin(t * 6.28f) * 24f
            val alpha = sin(PI * t).toFloat().coerceIn(0f, 1f) * 0.42f
            drawCircle(
                color = Color(0xFFFFFBF0).copy(alpha = alpha),
                radius = s[2],
                center = Offset(x, y)
            )
        }
    }
}

/**
 * Renders the hero visual stage for all 8 MuseCenter playback background modes.
 * Supports natural bidirectional horizontal swipe across the stage to cycle effects
 * smoothly with rubber-band drag follow, haptic click, directional transition, and a
 * brief floating mode HUD indicator.
 */
@Composable
fun PlaybackModeStage(
    mode: BackgroundMode,
    song: Song,
    coverFullUrl: String?,
    isPlaying: Boolean,
    isAudiblyReady: Boolean,
    envelopeTheme: EnvelopeTheme,
    dominantColor: Color,
    vinylPigment: VinylPigmentPalette? = null,
    onSelectMode: ((BackgroundMode) -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val entries = BackgroundMode.entries
    val currentModeState = rememberUpdatedState(mode)
    val onSelectModeState = rememberUpdatedState(onSelectMode)
    val haptic = LocalHapticFeedback.current
    val density = LocalDensity.current
    val thresholdPx = with(density) { 62.dp.toPx() }
    val previewStartPx = with(density) { 18.dp.toPx() }
    val maxFollowPx = with(density) { 96.dp.toPx() }

    var isDragging by remember { mutableStateOf(false) }
    var rawDragX by remember { mutableFloatStateOf(0f) }
    var crossedThreshold by remember { mutableStateOf(false) }
    // +1 = swiped left (next), -1 = swiped right (previous), 0 = picker fade
    var transitionDir by remember { mutableIntStateOf(0) }
    var swipeHudTick by remember { mutableIntStateOf(0) }
    var showSwipeConfirmHud by remember { mutableStateOf(false) }

    LaunchedEffect(swipeHudTick) {
        if (swipeHudTick > 0) {
            showSwipeConfirmHud = true
            delay(1500L)
            showSwipeConfirmHud = false
        }
    }

    LaunchedEffect(mode) {
        if (transitionDir != 0) {
            delay(380L)
            transitionDir = 0
        }
    }

    val animatedFollowX by animateFloatAsState(
        targetValue = if (isDragging) (rawDragX * 0.48f).coerceIn(-maxFollowPx, maxFollowPx) else 0f,
        animationSpec = if (isDragging) snap() else spring(dampingRatio = 0.78f, stiffness = Spring.StiffnessMedium),
        label = "stage_swipe_x"
    )
    val dragProgress = (abs(rawDragX) / thresholdPx).coerceIn(0f, 1.3f)
    val dragScale = if (isDragging) (1f - dragProgress * 0.045f).coerceAtLeast(0.93f) else 1f
    val dragAlpha = if (isDragging) (1f - dragProgress * 0.22f).coerceAtLeast(0.72f) else 1f

    val currentIdx = entries.indexOf(mode).coerceAtLeast(0)
    val previewDelta = when {
        isDragging && rawDragX <= -previewStartPx -> +1
        isDragging && rawDragX >= previewStartPx -> -1
        else -> 0
    }
    val previewMode = if (previewDelta != 0) {
        entries[(currentIdx + previewDelta + entries.size) % entries.size]
    } else null
    val isReadyToCommit = isDragging && abs(rawDragX) >= thresholdPx

    Box(
        modifier = modifier
            .fillMaxSize()
            .then(
                if (onSelectMode != null) {
                    Modifier.pointerInput(Unit) {
                        detectHorizontalDragGestures(
                            onDragStart = {
                                isDragging = true
                                rawDragX = 0f
                                crossedThreshold = false
                            },
                            onHorizontalDrag = { change, dragAmount ->
                                change.consume()
                                rawDragX += dragAmount
                                val nowCrossed = abs(rawDragX) >= thresholdPx
                                if (nowCrossed && !crossedThreshold) {
                                    crossedThreshold = true
                                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                } else if (!nowCrossed && crossedThreshold) {
                                    crossedThreshold = false
                                }
                            },
                            onDragEnd = {
                                val delta = when {
                                    rawDragX <= -thresholdPx -> +1
                                    rawDragX >= thresholdPx -> -1
                                    else -> 0
                                }
                                if (delta != 0) {
                                    val idx = entries.indexOf(currentModeState.value).coerceAtLeast(0)
                                    val next = entries[(idx + delta + entries.size) % entries.size]
                                    transitionDir = delta
                                    swipeHudTick += 1
                                    onSelectModeState.value?.invoke(next)
                                }
                                isDragging = false
                                rawDragX = 0f
                                crossedThreshold = false
                            },
                            onDragCancel = {
                                isDragging = false
                                rawDragX = 0f
                                crossedThreshold = false
                            }
                        )
                    }
                } else Modifier
            ),
        contentAlignment = Alignment.Center
    ) {
        AnimatedContent(
            targetState = mode,
            transitionSpec = {
                val dir = transitionDir
                if (dir > 0) {
                    (slideInHorizontally(animationSpec = tween(340, easing = FastOutSlowInEasing)) { it / 3 } +
                        fadeIn(tween(300)) +
                        scaleIn(initialScale = 0.94f, animationSpec = tween(320))) togetherWith
                        (slideOutHorizontally(animationSpec = tween(260, easing = FastOutSlowInEasing)) { -it / 3 } +
                            fadeOut(tween(220)) +
                            scaleOut(targetScale = 0.94f, animationSpec = tween(240)))
                } else if (dir < 0) {
                    (slideInHorizontally(animationSpec = tween(340, easing = FastOutSlowInEasing)) { -it / 3 } +
                        fadeIn(tween(300)) +
                        scaleIn(initialScale = 0.94f, animationSpec = tween(320))) togetherWith
                        (slideOutHorizontally(animationSpec = tween(260, easing = FastOutSlowInEasing)) { it / 3 } +
                            fadeOut(tween(220)) +
                            scaleOut(targetScale = 0.94f, animationSpec = tween(240)))
                } else {
                    fadeIn(tween(350)) togetherWith fadeOut(tween(260))
                }
            },
            label = "mode_stage",
            modifier = Modifier
                .fillMaxSize()
                .graphicsLayer {
                    translationX = animatedFollowX
                    scaleX = dragScale
                    scaleY = dragScale
                    alpha = dragAlpha
                }
        ) { target ->
            BoxWithConstraints(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center
            ) {
                val minDim = minOf(maxWidth, maxHeight)
                val stageScale = when {
                    minDim < 320.dp -> (minDim / 320.dp).coerceIn(0.56f, 1f)
                    minDim > 420.dp -> (minDim / 390.dp).coerceAtMost(1.14f)
                    else -> 1f
                }
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier.graphicsLayer {
                        scaleX = stageScale
                        scaleY = stageScale
                    }
                ) {
                    when (target) {
                        BackgroundMode.SQUARE -> SquareModeStage(song, coverFullUrl, isPlaying, dominantColor)
                        BackgroundMode.PORTRAIT -> PortraitModeStage(song, coverFullUrl, isPlaying, isAiArt = false)
                        BackgroundMode.RHYTHM -> RhythmModeStage(song, coverFullUrl, isPlaying)
                        BackgroundMode.STARRY -> StarryPlanetModeStage(song, coverFullUrl, isPlaying)
                        BackgroundMode.AI_ART -> PortraitModeStage(song, coverFullUrl, isPlaying, isAiArt = true)
                        BackgroundMode.LYRICS -> WindLetterModeStage(song, coverFullUrl, isPlaying, isAudiblyReady, envelopeTheme)
                        BackgroundMode.LIGHT_DISC -> LightDiscModeStage(song, coverFullUrl, isPlaying)
                        BackgroundMode.VINYL -> VinylSleeveModeStage(song, coverFullUrl, isPlaying, isAudiblyReady)
                        BackgroundMode.COLOR_VINYL -> ColorSplatterVinylModeStage(
                            song = song,
                            coverFullUrl = coverFullUrl,
                            isPlaying = isPlaying,
                            isAudiblyReady = isAudiblyReady,
                            pigment = vinylPigment ?: extractVinylPigmentPalette(null, "${song.id}:${song.title}")
                        )
                    }
                }
            }
        }

        // Floating Swipe Mode Preview / Confirmation HUD Pill (auto-fades cleanly after 1.5s)
        AnimatedVisibility(
            visible = previewMode != null || showSwipeConfirmHud,
            enter = fadeIn(tween(180)) + scaleIn(initialScale = 0.92f, animationSpec = tween(180)),
            exit = fadeOut(tween(260)) + scaleOut(targetScale = 0.94f, animationSpec = tween(240)),
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(bottom = 8.dp)
        ) {
            if (previewMode != null) {
                // Live swipe preview pill while finger is dragging
                Row(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(
                            if (isReadyToCommit) Color(0xCC1E3A8A) else Color(0xB80F172A)
                        )
                        .border(
                            width = 1.dp,
                            color = if (isReadyToCommit) Color(0xFF93C5FD) else Color.White.copy(alpha = 0.22f),
                            shape = CircleShape
                        )
                        .padding(horizontal = 14.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp)
                ) {
                    if (previewDelta < 0) {
                        Icon(
                            Icons.Rounded.ChevronLeft,
                            contentDescription = null,
                            tint = if (isReadyToCommit) Color(0xFF93C5FD) else Color.White.copy(alpha = 0.72f),
                            modifier = Modifier.size(16.dp)
                        )
                    }
                    Text(
                        text = if (isReadyToCommit) "松手切换 · ${previewMode.label}" else previewMode.label,
                        color = Color.White,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    if (previewDelta > 0) {
                        Icon(
                            Icons.Rounded.ChevronRight,
                            contentDescription = null,
                            tint = if (isReadyToCommit) Color(0xFF93C5FD) else Color.White.copy(alpha = 0.72f),
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }
            } else {
                // Brief post-swipe confirmation pill with 8-dot indicator
                Column(
                    modifier = Modifier
                        .clip(RoundedCornerShape(18.dp))
                        .background(Color(0xB80F172A))
                        .border(1.dp, Color.White.copy(alpha = 0.18f), RoundedCornerShape(18.dp))
                        .padding(horizontal = 14.dp, vertical = 7.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(5.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(5.dp)
                    ) {
                        Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = Color(0xFF93C5FD), modifier = Modifier.size(13.dp))
                        Text(
                            text = mode.label,
                            color = Color.White,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        entries.forEachIndexed { idx, _ ->
                            val active = idx == currentIdx
                            Box(
                                modifier = Modifier
                                    .width(if (active) 14.dp else 4.dp)
                                    .height(4.dp)
                                    .clip(CircleShape)
                                    .background(
                                        if (active) Color(0xFF93C5FD) else Color.White.copy(alpha = 0.28f)
                                    )
                            )
                        }
                    }
                }
            }
        }
    }
}

// 1. 方形封面 (Square + Spectrum)
@Composable
private fun SquareModeStage(
    song: Song,
    coverFullUrl: String?,
    isPlaying: Boolean,
    dominantColor: Color
) {
    val scale by animateFloatAsState(
        targetValue = if (isPlaying) 1f else 0.93f,
        animationSpec = spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessLow),
        label = "square_scale"
    )
    BoxWithConstraints(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center
    ) {
        val coverSize = minOf(maxWidth * 0.78f, (maxHeight - 74.dp).coerceAtLeast(160.dp), 330.dp)
            .coerceAtLeast(160.dp)
        Column(
            modifier = Modifier.fillMaxSize(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Box(
                modifier = Modifier
                    .size(coverSize)
                    .scale(scale)
                    .shadow(28.dp, RoundedCornerShape(30.dp), ambientColor = Color.Black, spotColor = dominantColor)
                    .clip(RoundedCornerShape(30.dp))
                    .border(1.dp, Color.White.copy(alpha = 0.22f), RoundedCornerShape(30.dp))
            ) {
                MuseArtwork(
                    url = coverFullUrl,
                    seed = "${song.id}:${song.title}",
                    contentDescription = song.displayTitle,
                    modifier = Modifier.fillMaxSize()
                )
                // Subtle top-left glass sheen
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.linearGradient(
                                colors = listOf(Color.White.copy(alpha = 0.14f), Color.Transparent, Color.Transparent),
                                start = Offset.Zero,
                                end = Offset(500f, 500f)
                            )
                        )
                )
            }
            Spacer(Modifier.height(20.dp))
            SpectrumVisualizer(
                isPlaying = isPlaying,
                accentColor = dominantColor,
                modifier = Modifier
                    .width(coverSize * 0.96f)
                    .height(34.dp)
            )
        }
    }
}

// 2 & 5. 歌手写真 & AI 画报 (2:3 Editorial Poster + Wave)
@Composable
private fun PortraitModeStage(
    song: Song,
    coverFullUrl: String?,
    isPlaying: Boolean,
    isAiArt: Boolean
) {
    val palette = remember(song.id) { generativePaletteFor("${song.id}:${song.title}") }
    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center
    ) {
        Box(
            modifier = Modifier
                .fillMaxHeight(0.92f)
                .aspectRatio(2f / 3f)
                .shadow(30.dp, RoundedCornerShape(30.dp))
                .clip(RoundedCornerShape(30.dp))
                .background(
                    if (isAiArt) Brush.linearGradient(listOf(palette.start, palette.end))
                    else Brush.verticalGradient(listOf(Color(0xFF1E293B), Color(0xFF0F172A)))
                )
                .border(
                    width = if (isAiArt) 2.dp else 1.dp,
                    brush = Brush.linearGradient(listOf(Color.White.copy(alpha = 0.45f), Color.White.copy(alpha = 0.1f))),
                    shape = RoundedCornerShape(30.dp)
                )
        ) {
            MuseArtwork(
                url = coverFullUrl,
                seed = "${song.id}:${song.title}",
                contentDescription = song.displayTitle,
                modifier = Modifier
                    .fillMaxSize()
                    .padding(if (isAiArt) 10.dp else 0.dp)
                    .clip(RoundedCornerShape(if (isAiArt) 22.dp else 30.dp))
            )
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(Color.Transparent, Color.Transparent, Color(0x99060912), Color(0xE6050810))
                        )
                    )
            )
            if (isAiArt) {
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(18.dp)
                        .clip(CircleShape)
                        .background(Color.Black.copy(alpha = 0.45f))
                        .border(1.dp, Color.White.copy(alpha = 0.25f), CircleShape)
                        .padding(horizontal = 10.dp, vertical = 4.dp)
                ) {
                    Text("MUSE GALLERY", color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.4.sp)
                }
            }
            Column(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .padding(18.dp)
            ) {
                Box(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(Color(0xFF3B82F6).copy(alpha = 0.85f))
                        .padding(horizontal = 10.dp, vertical = 3.dp)
                ) {
                    Text(
                        text = if (isAiArt) "净界画报 · ${song.normalizedFormat}" else song.displayArtist,
                        color = Color.White,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                Spacer(Modifier.height(6.dp))
                Text(
                    text = song.displayTitle,
                    color = Color.White,
                    style = MaterialTheme.typography.titleLarge,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Spacer(Modifier.height(10.dp))
                WaveVisualizer(
                    isPlaying = isPlaying,
                    color = Color.White,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(28.dp)
                )
            }
        }
    }
}

// 3. 炫音律动 (Dual Neon Halo + CircleVisualizer + Counter-rotating dashed ring + Spinning disc)
@Composable
private fun RhythmModeStage(
    song: Song,
    coverFullUrl: String?,
    isPlaying: Boolean
) {
    val frame by VisualizerBus.frame.collectAsStateWithLifecycle()
    val infinite = rememberInfiniteTransition(label = "rhythm")
    val spinCw by infinite.animateFloat(
        initialValue = 0f, targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(20_000, easing = LinearEasing)), label = "r_cw"
    )
    val spinCcw by infinite.animateFloat(
        initialValue = 360f, targetValue = 0f,
        animationSpec = infiniteRepeatable(tween(18_000, easing = LinearEasing)), label = "r_ccw"
    )
    var frozenCw by remember { mutableFloatStateOf(0f) }
    val discAngle = if (isPlaying) { frozenCw = spinCw; spinCw } else frozenCw
    val pulseScale by animateFloatAsState(
        targetValue = if (isPlaying) 1f + frame.energy * 0.14f else 0.95f,
        animationSpec = tween(110),
        label = "r_pulse"
    )

    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        // Dual neon pulsing halos
        Canvas(
            modifier = Modifier
                .size(310.dp)
                .scale(pulseScale)
        ) {
            drawCircle(
                brush = Brush.radialGradient(
                    listOf(Color(0x55EC4899), Color.Transparent),
                    center = Offset(size.width * 0.42f, size.height * 0.45f),
                    radius = size.minDimension * 0.52f
                )
            )
            drawCircle(
                brush = Brush.radialGradient(
                    listOf(Color(0x552563EB), Color.Transparent),
                    center = Offset(size.width * 0.6f, size.height * 0.58f),
                    radius = size.minDimension * 0.52f
                )
            )
        }

        // 60-bar circular visualizer
        CircleVisualizer(
            isPlaying = isPlaying,
            innerRadiusFraction = 0.36f,
            maxBarLengthFraction = 0.14f,
            color = Color(0xFFF472B6),
            modifier = Modifier.size(320.dp)
        )

        // Counter-rotating dashed orbital ring
        Canvas(
            modifier = Modifier
                .size(226.dp)
                .rotate(if (isPlaying) spinCcw else 0f)
        ) {
            drawCircle(
                color = Color.White.copy(alpha = 0.28f),
                style = Stroke(
                    width = 2.dp.toPx(),
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 10f), 0f)
                )
            )
        }

        // Spinning circular cover with neon dark bezel
        Box(
            modifier = Modifier
                .size(196.dp)
                .rotate(discAngle)
                .shadow(24.dp, CircleShape, spotColor = Color(0xFFEC4899))
                .clip(CircleShape)
                .background(Color(0xFF0F172A))
                .border(5.dp, Color(0xFF1E293B), CircleShape)
                .border(1.5.dp, Color(0x99F472B6), CircleShape)
                .padding(7.dp)
                .clip(CircleShape)
        ) {
            MuseArtwork(
                url = coverFullUrl,
                seed = "${song.id}:${song.title}",
                contentDescription = song.displayTitle,
                modifier = Modifier.fillMaxSize()
            )
        }
    }
}

// 4. 弥散星空 (Planetary Sphere + Dual Tilted Orbital Rings + Orbiting Moon + Tilted Visualizer)
@Composable
private fun StarryPlanetModeStage(
    song: Song,
    coverFullUrl: String?,
    isPlaying: Boolean
) {
    val infinite = rememberInfiniteTransition(label = "planet")
    val planetSpin by infinite.animateFloat(
        initialValue = 0f, targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(48_000, easing = LinearEasing)), label = "p_spin"
    )
    val moonOrbit by infinite.animateFloat(
        initialValue = 0f, targetValue = (2 * PI).toFloat(),
        animationSpec = infiniteRepeatable(tween(18_000, easing = LinearEasing)), label = "moon_orbit"
    )
    var savedSpin by remember { mutableFloatStateOf(0f) }
    val displaySpin = if (isPlaying) { savedSpin = planetSpin; planetSpin } else savedSpin

    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        // Tilted circular visualizer ring
        CircleVisualizer(
            isPlaying = isPlaying,
            innerRadiusFraction = 0.37f,
            maxBarLengthFraction = 0.11f,
            color = Color(0xFF93C5FD),
            modifier = Modifier
                .size(310.dp)
                .graphicsLayer {
                    rotationX = 64f
                    rotationZ = -12f
                    cameraDistance = 12f * density
                }
        )

        // Dual 3D tilted orbital rings + orbiting satellite moon
        Canvas(modifier = Modifier.size(300.dp)) {
            val cx = size.width / 2f
            val cy = size.height / 2f
            drawOval(
                color = Color(0x5593C5FD),
                topLeft = Offset(cx - 140.dp.toPx(), cy - 42.dp.toPx()),
                size = Size(280.dp.toPx(), 84.dp.toPx()),
                style = Stroke(width = 1.4.dp.toPx())
            )
            drawOval(
                color = Color(0x40C4B5FD),
                topLeft = Offset(cx - 122.dp.toPx(), cy - 52.dp.toPx()),
                size = Size(244.dp.toPx(), 104.dp.toPx()),
                style = Stroke(width = 1.dp.toPx())
            )
            // Orbiting moon
            val mx = cx + cos(moonOrbit) * 140.dp.toPx()
            val my = cy + sin(moonOrbit) * 42.dp.toPx()
            drawCircle(
                brush = Brush.radialGradient(
                    listOf(Color.White, Color(0xFFBAE6FD), Color.Transparent),
                    center = Offset(mx, my),
                    radius = 12.dp.toPx()
                ),
                radius = 12.dp.toPx(),
                center = Offset(mx, my)
            )
            drawCircle(color = Color.White, radius = 4.dp.toPx(), center = Offset(mx, my))
        }

        // Planetary spherical artwork with 3D sphere shading
        Box(
            modifier = Modifier
                .size(188.dp)
                .shadow(28.dp, CircleShape, spotColor = Color(0xFF60A5FA))
                .clip(CircleShape)
        ) {
            MuseArtwork(
                url = coverFullUrl,
                seed = "${song.id}:${song.title}",
                contentDescription = song.displayTitle,
                modifier = Modifier
                    .fillMaxSize()
                    .rotate(displaySpin)
            )
            // 3D planetary lighting & shadow curvature
            Canvas(modifier = Modifier.fillMaxSize()) {
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(
                            Color.White.copy(alpha = 0.22f),
                            Color.Transparent,
                            Color(0xCC020617)
                        ),
                        center = Offset(size.width * 0.30f, size.height * 0.28f),
                        radius = size.width * 0.78f
                    )
                )
            }
        }
    }
}

// 6. 风中信笺 (Mobile-Native Z-Depth Choreography: Recede-into-Distance -> Envelope Wraps & Seals <-> Unseal & Bloom Closer)
private enum class LetterPhase {
    INTRO,
    SEALED,
    OPENING_UNSEAL,
    OPENING_EMERGE,
    EXTRACTED,
    CLOSING_RECEDE,
    CLOSING_WRAP
}

private val SILK_EASE_OUT = CubicBezierEasing(0.25f, 0.85f, 0.35f, 1f)
private val SILK_EASE_IN_OUT = CubicBezierEasing(0.37f, 0f, 0.28f, 1f)

@Composable
private fun WindLetterModeStage(
    song: Song,
    coverFullUrl: String?,
    isPlaying: Boolean,
    isAudiblyReady: Boolean,
    theme: EnvelopeTheme
) {
    var phase by remember(song.id) { mutableStateOf(LetterPhase.INTRO) }

    // Unhurried gentle entry into sealed state
    LaunchedEffect(song.id) {
        phase = LetterPhase.INTRO
        delay(850L)
        phase = LetterPhase.SEALED
    }

    // Slow, weightless, poetic paper-in-wind choreography
    LaunchedEffect(phase, isPlaying, isAudiblyReady) {
        when (phase) {
            LetterPhase.SEALED -> {
                if (isPlaying && isAudiblyReady) {
                    delay(420L)
                    phase = LetterPhase.OPENING_UNSEAL
                }
            }
            LetterPhase.OPENING_UNSEAL -> {
                delay(960L)
                phase = LetterPhase.OPENING_EMERGE
            }
            LetterPhase.OPENING_EMERGE -> {
                delay(1650L)
                phase = LetterPhase.EXTRACTED
            }
            LetterPhase.EXTRACTED -> {
                if (!isPlaying) {
                    phase = LetterPhase.CLOSING_RECEDE
                }
            }
            LetterPhase.CLOSING_RECEDE -> {
                delay(1450L)
                phase = LetterPhase.CLOSING_WRAP
            }
            LetterPhase.CLOSING_WRAP -> {
                delay(1400L)
                phase = LetterPhase.SEALED
            }
            LetterPhase.INTRO -> Unit
        }
    }

    // Ultra-calm sinusoidal wind breath (9s period)
    val infinite = rememberInfiniteTransition(label = "letter_silk_float")
    val floatTheta by infinite.animateFloat(
        initialValue = 0f,
        targetValue = (2 * PI).toFloat(),
        animationSpec = infiniteRepeatable(tween(9000, easing = LinearEasing)),
        label = "l_theta"
    )
    val sealPulse by infinite.animateFloat(
        initialValue = 0.96f,
        targetValue = 1.05f,
        animationSpec = infiniteRepeatable(tween(2200, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "seal_pulse"
    )

    val letterFloatY = if (phase == LetterPhase.EXTRACTED) (sin(floatTheta) * 5.5f) else 0f
    val letterFloatRot = if (phase == LetterPhase.EXTRACTED) (-0.6f + cos(floatTheta) * 1.0f) else 0f
    val sealedFloatY = if (phase == LetterPhase.SEALED) (sin(floatTheta) * 3.5f) else 0f

    // --- Letter Z-Depth & Spatial Choreography (slow, feather-light drift) ---
    val letterScale by animateFloatAsState(
        targetValue = when (phase) {
            LetterPhase.INTRO, LetterPhase.SEALED -> 0.48f
            LetterPhase.OPENING_UNSEAL -> 0.56f
            LetterPhase.OPENING_EMERGE, LetterPhase.EXTRACTED -> 1.0f
            LetterPhase.CLOSING_RECEDE -> 0.56f
            LetterPhase.CLOSING_WRAP -> 0.48f
        },
        animationSpec = tween(
            durationMillis = when (phase) {
                LetterPhase.OPENING_EMERGE -> 1650
                LetterPhase.CLOSING_RECEDE -> 1450
                else -> 950
            },
            easing = SILK_EASE_IN_OUT
        ),
        label = "let_scale"
    )
    val letterY by animateFloatAsState(
        targetValue = when (phase) {
            LetterPhase.INTRO, LetterPhase.SEALED -> 26f
            LetterPhase.OPENING_UNSEAL -> -10f
            LetterPhase.OPENING_EMERGE, LetterPhase.EXTRACTED -> 0f
            LetterPhase.CLOSING_RECEDE -> 6f
            LetterPhase.CLOSING_WRAP -> 26f
        },
        animationSpec = tween(
            durationMillis = when (phase) {
                LetterPhase.OPENING_EMERGE -> 1600
                LetterPhase.CLOSING_RECEDE -> 1400
                else -> 950
            },
            easing = SILK_EASE_IN_OUT
        ),
        label = "let_y"
    )
    val letterTiltX by animateFloatAsState(
        targetValue = when (phase) {
            LetterPhase.OPENING_UNSEAL -> 11f
            LetterPhase.OPENING_EMERGE, LetterPhase.EXTRACTED -> 0f
            LetterPhase.CLOSING_RECEDE -> 10f
            else -> 6f
        },
        animationSpec = tween(1450, easing = SILK_EASE_IN_OUT),
        label = "let_tilt_x"
    )
    val letterAlpha by animateFloatAsState(
        targetValue = when (phase) {
            LetterPhase.INTRO, LetterPhase.SEALED -> 0f
            LetterPhase.CLOSING_WRAP -> 0f
            else -> 1f
        },
        animationSpec = tween(
            durationMillis = if (phase == LetterPhase.CLOSING_WRAP) 780 else 720,
            easing = FastOutSlowInEasing
        ),
        label = "let_alpha"
    )

    // --- Envelope Depth Choreography (melts slowly away on open; gently arrives to cradle letter on close) ---
    val envScale by animateFloatAsState(
        targetValue = when (phase) {
            LetterPhase.INTRO -> 0.84f
            LetterPhase.SEALED, LetterPhase.OPENING_UNSEAL, LetterPhase.CLOSING_WRAP -> 0.94f
            LetterPhase.OPENING_EMERGE, LetterPhase.EXTRACTED -> 0.64f
            LetterPhase.CLOSING_RECEDE -> 0.92f
        },
        animationSpec = tween(
            durationMillis = when (phase) {
                LetterPhase.CLOSING_RECEDE -> 980
                LetterPhase.OPENING_EMERGE -> 1500
                else -> 880
            },
            delayMillis = if (phase == LetterPhase.CLOSING_RECEDE) 480 else 0,
            easing = SILK_EASE_IN_OUT
        ),
        label = "env_scale"
    )
    val envY by animateFloatAsState(
        targetValue = when (phase) {
            LetterPhase.INTRO -> 26f
            LetterPhase.SEALED, LetterPhase.OPENING_UNSEAL, LetterPhase.CLOSING_WRAP -> 16f
            LetterPhase.OPENING_EMERGE, LetterPhase.EXTRACTED -> 72f
            LetterPhase.CLOSING_RECEDE -> 20f
        },
        animationSpec = tween(
            durationMillis = 1400,
            delayMillis = if (phase == LetterPhase.CLOSING_RECEDE) 460 else 0,
            easing = SILK_EASE_IN_OUT
        ),
        label = "env_y"
    )
    val envAlpha by animateFloatAsState(
        targetValue = when (phase) {
            LetterPhase.INTRO -> 0f
            LetterPhase.OPENING_EMERGE, LetterPhase.EXTRACTED -> 0f
            else -> 1f
        },
        animationSpec = tween(
            durationMillis = if (phase == LetterPhase.CLOSING_RECEDE) 920 else 1180,
            delayMillis = if (phase == LetterPhase.CLOSING_RECEDE) 520 else 120,
            easing = FastOutSlowInEasing
        ),
        label = "env_alpha"
    )

    // --- True 3D Hinged Flap (gentle unhurried 950ms fold) ---
    val flapAngleX by animateFloatAsState(
        targetValue = when (phase) {
            LetterPhase.INTRO, LetterPhase.SEALED, LetterPhase.CLOSING_WRAP -> 0f
            LetterPhase.OPENING_UNSEAL, LetterPhase.OPENING_EMERGE, LetterPhase.EXTRACTED, LetterPhase.CLOSING_RECEDE -> 176f
        },
        animationSpec = tween(
            durationMillis = if (phase == LetterPhase.CLOSING_WRAP) 960 else 900,
            delayMillis = if (phase == LetterPhase.CLOSING_WRAP) 360 else 0,
            easing = SILK_EASE_IN_OUT
        ),
        label = "flap_3d"
    )
    val sealAlpha by animateFloatAsState(
        targetValue = if (phase == LetterPhase.SEALED) 1f else 0f,
        animationSpec = tween(durationMillis = 680, delayMillis = if (phase == LetterPhase.SEALED) 120 else 0, easing = FastOutSlowInEasing),
        label = "seal_alpha"
    )
    val sealScale by animateFloatAsState(
        targetValue = if (phase == LetterPhase.SEALED) 1f else 0.72f,
        animationSpec = tween(durationMillis = 720, easing = SILK_EASE_OUT),
        label = "seal_scale"
    )

    val envW = 264.dp
    val envH = 178.dp
    val letterW = 262.dp
    val letterH = 330.dp
    val flapInFront = flapAngleX < 90f
    // Letter rises in front of the envelope once emerging/extracted or while receding from foreground!
    val letterInFrontOfPocket = phase == LetterPhase.OPENING_EMERGE || phase == LetterPhase.EXTRACTED || phase == LetterPhase.CLOSING_RECEDE

    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center
    ) {
        // Layer 1: Envelope Back Wall (z = 1)
        if (envAlpha > 0.01f) {
            Box(
                modifier = Modifier
                    .zIndex(1f)
                    .size(envW, envH)
                    .graphicsLayer {
                        translationY = (envY + sealedFloatY).dp.toPx()
                        scaleX = envScale
                        scaleY = envScale
                        alpha = envAlpha
                    }
                    .shadow(22.dp, RoundedCornerShape(bottomStart = 24.dp, bottomEnd = 24.dp, topStart = 10.dp, topEnd = 10.dp))
                    .clip(RoundedCornerShape(bottomStart = 24.dp, bottomEnd = 24.dp, topStart = 10.dp, topEnd = 10.dp))
                    .background(Brush.linearGradient(listOf(theme.bodyStart, theme.bodyEnd)))
            )
        }

        // Layer 2: Cream Stationery Letter (moves smoothly from inside pocket z=2 to foreground z=5 as it blooms!)
        if (letterAlpha > 0.01f) {
            Box(
                modifier = Modifier
                    .zIndex(if (letterInFrontOfPocket) 5f else 2f)
                    .size(letterW, letterH)
                    .graphicsLayer {
                        translationY = (letterY + letterFloatY).dp.toPx()
                        scaleX = letterScale
                        scaleY = letterScale
                        rotationX = letterTiltX
                        rotationZ = letterFloatRot
                        cameraDistance = 16f * density
                        alpha = letterAlpha
                    }
                    .shadow(
                        elevation = (10f + 16f * letterScale).dp,
                        shape = RoundedCornerShape(16.dp),
                        ambientColor = Color(0x66000000),
                        spotColor = Color(0x88000000)
                    )
                    .clip(RoundedCornerShape(16.dp))
                    .background(Color(0xFFFFFBF0))
                    .border(1.dp, Color(0xFFF3EAD8), RoundedCornerShape(16.dp))
            ) {
                // Warm cream paper gradient & delicate top/bottom stationery rules
                Canvas(modifier = Modifier.fillMaxSize()) {
                    drawRect(
                        brush = Brush.verticalGradient(
                            listOf(Color(0xFFFFFDF7), Color(0xFFFFF9EA), Color(0xFFFCF4DF))
                        )
                    )
                    val padX = 22.dp.toPx()
                    drawLine(theme.lineColor, Offset(padX, 36.dp.toPx()), Offset(size.width - padX, 36.dp.toPx()), strokeWidth = 1.dp.toPx())
                    drawLine(theme.lineColor, Offset(padX, 48.dp.toPx()), Offset(size.width - padX, 48.dp.toPx()), strokeWidth = 1.dp.toPx())
                    drawLine(theme.lineColor, Offset(padX, size.height - 48.dp.toPx()), Offset(size.width - padX, size.height - 48.dp.toPx()), strokeWidth = 1.dp.toPx())
                    drawLine(theme.lineColor, Offset(padX, size.height - 34.dp.toPx()), Offset(size.width * 0.68f, size.height - 34.dp.toPx()), strokeWidth = 1.dp.toPx())
                }

                // Top-right "To: You ♥"
                Row(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(top = 13.dp, end = 22.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = "To: You",
                        color = theme.textMain,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 1.2.sp
                    )
                    Icon(Icons.Rounded.Favorite, contentDescription = null, tint = theme.textMain, modifier = Modifier.size(11.dp))
                }

                // Centered Polaroid Cover Stamp + Overlapping Circular Frosted Postmark
                Box(
                    modifier = Modifier
                        .align(Alignment.Center)
                        .offset(y = (-6).dp)
                        .size(192.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(180.dp)
                            .align(Alignment.Center)
                            .rotate(1.4f)
                            .shadow(10.dp, RoundedCornerShape(8.dp), ambientColor = Color(0x33000000))
                            .clip(RoundedCornerShape(8.dp))
                            .background(Color.White)
                            .padding(7.dp)
                    ) {
                        MuseArtwork(
                            url = coverFullUrl,
                            seed = "${song.id}:${song.title}",
                            contentDescription = song.displayTitle,
                            modifier = Modifier
                                .fillMaxSize()
                                .clip(RoundedCornerShape(5.dp))
                        )
                    }

                    // Overlapping circular frosted "WIND MAIL ♥" postmark stamp
                    Box(
                        modifier = Modifier
                            .align(Alignment.BottomEnd)
                            .offset(x = 8.dp, y = 10.dp)
                            .size(64.dp)
                            .rotate(-12f)
                            .shadow(4.dp, CircleShape, ambientColor = Color(0x26000000))
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.88f))
                            .border(1.5.dp, theme.lineColor, CircleShape),
                        contentAlignment = Alignment.Center
                    ) {
                        Canvas(modifier = Modifier.fillMaxSize().padding(4.dp)) {
                            drawCircle(
                                color = theme.textMain.copy(alpha = 0.55f),
                                style = Stroke(
                                    width = 1.dp.toPx(),
                                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(4f, 4f), 0f)
                                )
                            )
                        }
                        Text(
                            text = "WIND\nMAIL\n♥",
                            color = theme.textMain,
                            fontSize = 8.5.sp,
                            lineHeight = 10.sp,
                            fontWeight = FontWeight.ExtraBold,
                            textAlign = TextAlign.Center
                        )
                    }
                }

                // Bottom-right "Sending warm hugs..." + Cloud icon
                Row(
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(bottom = 13.dp, end = 22.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp)
                ) {
                    Text(
                        text = "Sending warm hugs...",
                        color = theme.textSub,
                        fontSize = 10.5.sp,
                        fontStyle = FontStyle.Italic,
                        fontWeight = FontWeight.Bold
                    )
                    Icon(Icons.Rounded.Cloud, contentDescription = null, tint = theme.textSub.copy(alpha = 0.6f), modifier = Modifier.size(13.dp))
                }
            }
        }

        // Layer 3: Front Envelope V-Cut Pocket (z = 3, wraps around letter cleanly during wrap/unseal!)
        if (envAlpha > 0.01f) {
            Box(
                modifier = Modifier
                    .zIndex(3f)
                    .size(envW, envH)
                    .graphicsLayer {
                        translationY = (envY + sealedFloatY).dp.toPx()
                        scaleX = envScale
                        scaleY = envScale
                        alpha = envAlpha
                    }
            ) {
                Canvas(modifier = Modifier.fillMaxSize()) {
                    val vPocket = Path().apply {
                        moveTo(0f, 0f)
                        lineTo(size.width / 2f, size.height * 0.34f)
                        lineTo(size.width, 0f)
                        lineTo(size.width, size.height - 24.dp.toPx())
                        quadraticTo(size.width, size.height, size.width - 24.dp.toPx(), size.height)
                        lineTo(24.dp.toPx(), size.height)
                        quadraticTo(0f, size.height, 0f, size.height - 24.dp.toPx())
                        close()
                    }
                    drawPath(
                        path = vPocket,
                        brush = Brush.linearGradient(listOf(theme.bodyStart, theme.bodyEnd))
                    )
                    val step = 18.dp.toPx()
                    var y = size.height * 0.36f
                    while (y < size.height - 10f) {
                        var x = 14.dp.toPx()
                        while (x < size.width - 10f) {
                            drawCircle(Color.White.copy(alpha = 0.24f), radius = 1.4.dp.toPx(), center = Offset(x, y))
                            x += step
                        }
                        y += step
                    }
                    drawLine(Color.White.copy(alpha = 0.45f), Offset(0f, 0f), Offset(size.width / 2f, size.height * 0.34f), strokeWidth = 1.2.dp.toPx())
                    drawLine(Color.White.copy(alpha = 0.45f), Offset(size.width, 0f), Offset(size.width / 2f, size.height * 0.34f), strokeWidth = 1.2.dp.toPx())
                }

                Column(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .padding(bottom = 24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(3.dp)
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Air, contentDescription = null, tint = theme.textMain, modifier = Modifier.size(15.dp))
                        Icon(Icons.Rounded.MusicNote, contentDescription = null, tint = theme.textMain, modifier = Modifier.size(13.dp))
                    }
                    Text(
                        text = "听风的声音",
                        color = theme.textMain,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 3.sp
                    )
                }
            }
        }

        // Layer 4: True 3D Hinged Triangular Envelope Flap + Wax Seal (z flips cleanly at 90°!)
        if (envAlpha > 0.01f) {
            Box(
                modifier = Modifier
                    .zIndex(if (flapInFront) 4f else 1.5f)
                    .size(envW, 110.dp)
                    .offset(y = (-34).dp)
                    .graphicsLayer {
                        translationY = (envY + sealedFloatY).dp.toPx()
                        scaleX = envScale
                        scaleY = envScale
                        rotationX = flapAngleX
                        transformOrigin = TransformOrigin(0.5f, 0f)
                        cameraDistance = 14f * density
                        alpha = envAlpha
                    },
                contentAlignment = Alignment.BottomCenter
            ) {
                Canvas(modifier = Modifier.fillMaxSize()) {
                    val flap = Path().apply {
                        moveTo(0f, 0f)
                        lineTo(size.width, 0f)
                        lineTo(size.width / 2f, size.height)
                        close()
                    }
                    drawPath(flap, theme.flapColor)
                    val step = 12.dp.toPx()
                    var row = 10.dp.toPx()
                    while (row < size.height * 0.85f) {
                        val frac = 1f - (row / size.height)
                        val span = size.width * frac * 0.85f
                        var x = (size.width - span) / 2f
                        while (x <= (size.width + span) / 2f) {
                            drawCircle(Color.White.copy(alpha = 0.28f), radius = 1.dp.toPx(), center = Offset(x, row))
                            x += step
                        }
                        row += step
                    }
                }

                if (flapInFront && sealAlpha > 0.01f) {
                    Box(
                        modifier = Modifier
                            .offset(y = (-12).dp)
                            .scale(sealPulse * sealScale)
                            .alpha(sealAlpha)
                            .size(40.dp)
                            .shadow(8.dp, CircleShape, ambientColor = Color(0x40000000))
                            .clip(CircleShape)
                            .background(theme.sealBg)
                            .border(2.dp, Color.White, CircleShape),
                        contentAlignment = Alignment.Center
                    ) {
                        val sealIcon = when (theme) {
                            EnvelopeTheme.SKY_BLUE -> Icons.Rounded.Favorite
                            EnvelopeTheme.WISTERIA -> Icons.Rounded.AutoAwesome
                            EnvelopeTheme.ROSE_PINK -> Icons.Rounded.Star
                        }
                        Icon(sealIcon, contentDescription = null, tint = theme.sealIcon, modifier = Modifier.size(19.dp))
                    }
                }
            }
        }
    }
}

// 7. 光晕封面 (Pure Ethereal Frosted Glass-Porcelain Disc — No radial spectrum bars!)
@Composable
private fun LightDiscModeStage(
    song: Song,
    coverFullUrl: String?,
    isPlaying: Boolean
) {
    val infinite = rememberInfiniteTransition(label = "light_disc")
    val spin by infinite.animateFloat(
        initialValue = 0f, targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(24_000, easing = LinearEasing)), label = "ld_spin"
    )
    val auraPulse by infinite.animateFloat(
        initialValue = 0.88f, targetValue = 1.06f,
        animationSpec = infiniteRepeatable(tween(3600, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "ld_aura"
    )
    var saved by remember { mutableFloatStateOf(0f) }
    val displaySpin = if (isPlaying) { saved = spin; spin } else saved

    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        // Soft breathing emerald-mint / pearl ambient aura (no radial sticks!)
        Canvas(
            modifier = Modifier
                .size(320.dp)
                .scale(if (isPlaying) auraPulse else 0.94f)
        ) {
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(
                        Color(0x3DA7F3D0),
                        Color(0x26BAE6FD),
                        Color.Transparent
                    )
                )
            )
        }

        // Frosted porcelain-silver iridescent glass disc (matching web renderLightDiscMode)
        Box(
            modifier = Modifier
                .size(258.dp)
                .rotate(displaySpin)
                .shadow(28.dp, CircleShape, ambientColor = Color(0x66000000), spotColor = Color(0x55A7F3D0))
                .clip(CircleShape)
                .background(
                    Brush.linearGradient(
                        colors = listOf(Color(0xFFF8FAFC), Color(0xFFE0F2F1), Color(0xFFCBD5E1))
                    )
                )
                .border(1.5.dp, Color.White.copy(alpha = 0.72f), CircleShape),
            contentAlignment = Alignment.Center
        ) {
            // Soft conic silky light reflection + inset porcelain ring
            Canvas(modifier = Modifier.fillMaxSize()) {
                drawCircle(
                    brush = Brush.sweepGradient(
                        0.00f to Color.Transparent,
                        0.22f to Color.White.copy(alpha = 0.65f),
                        0.48f to Color.Transparent,
                        0.72f to Color(0x55CCFBF1),
                        1.00f to Color.Transparent
                    )
                )
                drawCircle(
                    color = Color.White.copy(alpha = 0.45f),
                    radius = size.minDimension / 2f - 10.dp.toPx(),
                    style = Stroke(width = 1.dp.toPx())
                )
            }

            // Frosted translucent inner cradle holding full unobstructed circular artwork
            Box(
                modifier = Modifier
                    .size(204.dp)
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.42f))
                    .border(1.dp, Color.White.copy(alpha = 0.55f), CircleShape)
                    .padding(7.dp),
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .shadow(16.dp, CircleShape)
                        .clip(CircleShape)
                        .border(2.5.dp, Color.White.copy(alpha = 0.35f), CircleShape)
                ) {
                    MuseArtwork(
                        url = coverFullUrl,
                        seed = "${song.id}:${song.title}",
                        contentDescription = song.displayTitle,
                        modifier = Modifier.fillMaxSize()
                    )
                    // Subtle diagonal glass highlight
                    Canvas(modifier = Modifier.fillMaxSize()) {
                        drawCircle(
                            brush = Brush.linearGradient(
                                colors = listOf(Color.White.copy(alpha = 0.28f), Color.Transparent),
                                start = Offset(0f, size.height),
                                end = Offset(size.width, 0f)
                            )
                        )
                    }
                }
            }
        }
    }
}

// 8. 炫胶唱片 (Web-faithful Translucent Cover-Tinted Vinyl + Sleeve Thumb Notch + Rebound Reveal)
private val VINYL_REBOUND_EASING = CubicBezierEasing(0.18f, 0.89f, 0.32f, 1.28f)

@Composable
private fun VinylSleeveModeStage(
    song: Song,
    coverFullUrl: String?,
    isPlaying: Boolean,
    isAudiblyReady: Boolean
) {
    // Readiness-gated reveal: stays tucked until playback is genuinely audible!
    var revealed by remember(song.id) { mutableStateOf(false) }
    LaunchedEffect(song.id, isPlaying, isAudiblyReady) {
        if (isPlaying && isAudiblyReady) {
            delay(60L)
            revealed = true
        } else {
            revealed = false
        }
    }

    val vinylOffsetX by animateDpAsState(
        targetValue = if (revealed) 68.dp else 10.dp,
        animationSpec = tween(durationMillis = 1000, easing = VINYL_REBOUND_EASING),
        label = "vinyl_slide"
    )
    val sleeveOffsetX by animateDpAsState(
        targetValue = if (revealed) (-36).dp else 0.dp,
        animationSpec = tween(durationMillis = 1000, easing = VINYL_REBOUND_EASING),
        label = "sleeve_shift"
    )

    val infinite = rememberInfiniteTransition(label = "vinyl_spin")
    val rawSpin by infinite.animateFloat(
        initialValue = 0f, targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(6000, easing = LinearEasing)), label = "v_angle"
    )
    var frozenAngle by remember { mutableFloatStateOf(0f) }
    val discAngle = if (isPlaying && isAudiblyReady) { frozenAngle = rawSpin; rawSpin } else frozenAngle

    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        // Web-faithful translucent cover-tinted vinyl disc (no radial visualizer bars!)
        Box(
            modifier = Modifier
                .size(214.dp)
                .offset(x = vinylOffsetX)
                .rotate(discAngle)
                .shadow(20.dp, CircleShape, ambientColor = Color(0x66000000), spotColor = Color(0x88000000))
                .clip(CircleShape)
                .background(Color(0xFF0F172A))
                .border(1.dp, Color.White.copy(alpha = 0.14f), CircleShape),
            contentAlignment = Alignment.Center
        ) {
            // 1. Blurred scaled album artwork tinting the vinyl surface (exact web VinylDisc feel!)
            MuseArtwork(
                url = coverFullUrl,
                seed = "${song.id}:${song.title}",
                contentDescription = null,
                modifier = Modifier
                    .fillMaxSize()
                    .scale(1.28f)
                    .alpha(0.84f)
                    .blur(18.dp)
            )
            // 2. Soft dark veil (20% tint, keeping rich translucent cover color instead of flat black)
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.22f))
            )
            // 3. Delicate concentric vinyl grooves + 45deg conic specular light reflection
            Canvas(modifier = Modifier.fillMaxSize()) {
                val r = size.minDimension / 2f
                val grooveCount = 24
                for (i in 1..grooveCount) {
                    val frac = 0.60f + (0.39f * i / grooveCount)
                    drawCircle(
                        color = if (i % 2 == 0) Color.Black.copy(alpha = 0.22f) else Color.White.copy(alpha = 0.10f),
                        radius = r * frac,
                        style = Stroke(width = 0.9.dp.toPx())
                    )
                }
                // Conic specular highlight matching web VinylDisc (from 45deg)
                drawCircle(
                    brush = Brush.sweepGradient(
                        0.00f to Color.Transparent,
                        0.16f to Color.White.copy(alpha = 0.26f),
                        0.36f to Color.Transparent,
                        0.66f to Color.White.copy(alpha = 0.24f),
                        0.86f to Color.Transparent,
                        1.00f to Color.Transparent
                    )
                )
            }
            // 4. Center 60% circular album cover label (clean, unobstructed like web VinylDisc!)
            Box(
                modifier = Modifier
                    .fillMaxSize(0.60f)
                    .shadow(14.dp, CircleShape)
                    .clip(CircleShape)
                    .border(3.dp, Color.Black.copy(alpha = 0.58f), CircleShape)
                    .border(1.dp, Color.White.copy(alpha = 0.18f), CircleShape)
            ) {
                MuseArtwork(
                    url = coverFullUrl,
                    seed = "${song.id}:${song.title}",
                    contentDescription = null,
                    modifier = Modifier.fillMaxSize()
                )
            }
        }

        // Physical album jacket sleeve with web-faithful subtle right-edge thumb notch & specular sheen
        Box(
            modifier = Modifier
                .size(226.dp)
                .offset(x = sleeveOffsetX)
                .shadow(26.dp, RoundedCornerShape(14.dp), ambientColor = Color(0x80000000), spotColor = Color(0x99000000))
                .clip(RoundedCornerShape(14.dp))
                .border(1.dp, Color.White.copy(alpha = 0.20f), RoundedCornerShape(14.dp))
        ) {
            MuseArtwork(
                url = coverFullUrl,
                seed = "${song.id}:${song.title}",
                contentDescription = song.displayTitle,
                modifier = Modifier.fillMaxSize()
            )
            // Subtle cardboard lighting + translucent notch accent
            Canvas(modifier = Modifier.fillMaxSize()) {
                // Soft diagonal glass sheen from top-left to bottom-right
                drawRect(
                    brush = Brush.linearGradient(
                        colors = listOf(Color.White.copy(alpha = 0.14f), Color.Transparent, Color.Black.copy(alpha = 0.18f)),
                        start = Offset.Zero,
                        end = Offset(size.width, size.height)
                    )
                )
                // Left cardboard spine highlight
                drawRect(
                    brush = Brush.horizontalGradient(
                        listOf(Color.White.copy(alpha = 0.18f), Color.Transparent),
                        startX = 0f,
                        endX = 12.dp.toPx()
                    ),
                    size = Size(12.dp.toPx(), size.height)
                )
                // Subtle translucent right-edge notch (matching web SleeveVinyl)
                val notchCenter = Offset(size.width, size.height / 2f)
                drawCircle(
                    color = Color.Black.copy(alpha = 0.28f),
                    radius = 10.dp.toPx(),
                    center = notchCenter
                )
                drawCircle(
                    color = Color.White.copy(alpha = 0.24f),
                    radius = 10.dp.toPx(),
                    center = notchCenter,
                    style = Stroke(width = 1.dp.toPx())
                )
            }
        }
    }
}

// 9. 流彩彩胶 (Cover-Reactive Translucent Splatter & Marble Collector's Colored Vinyl)
@Composable
private fun ColorSplatterVinylModeStage(
    song: Song,
    coverFullUrl: String?,
    isPlaying: Boolean,
    isAudiblyReady: Boolean,
    pigment: VinylPigmentPalette
) {
    var revealed by remember(song.id) { mutableStateOf(false) }
    LaunchedEffect(song.id, isPlaying, isAudiblyReady) {
        if (isPlaying && isAudiblyReady) {
            delay(60L)
            revealed = true
        } else {
            revealed = false
        }
    }

    val vinylOffsetX by animateDpAsState(
        targetValue = if (revealed) 56.dp else 10.dp,
        animationSpec = tween(durationMillis = 1050, easing = VINYL_REBOUND_EASING),
        label = "color_vinyl_slide"
    )
    val sleeveOffsetX by animateDpAsState(
        targetValue = if (revealed) (-48).dp else 0.dp,
        animationSpec = tween(durationMillis = 1050, easing = VINYL_REBOUND_EASING),
        label = "color_sleeve_shift"
    )

    val infinite = rememberInfiniteTransition(label = "color_vinyl_spin")
    val rawSpin by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(9000, easing = LinearEasing)),
        label = "cv_angle"
    )
    var frozenAngle by remember { mutableFloatStateOf(0f) }
    val discAngle = if (isPlaying && isAudiblyReady) {
        frozenAngle = rawSpin
        rawSpin
    } else frozenAngle

    // Deterministic organic splatter bursts unique to each song pressing
    val splatterRays = remember(song.id) {
        val rng = Random(song.id.hashCode() xor 0x51A77E)
        List(34) { idx ->
            val baseAngle = (idx.toFloat() / 34f) * (2f * PI.toFloat()) + (rng.nextFloat() - 0.5f) * 0.14f
            FloatArray(6) { f ->
                when (f) {
                    0 -> baseAngle                                   // angle rad
                    1 -> 0.24f + rng.nextFloat() * 0.22f             // inner radius fraction
                    2 -> 0.72f + rng.nextFloat() * 0.26f             // outer radius fraction
                    3 -> 0.045f + rng.nextFloat() * 0.11f            // angular spread width
                    4 -> rng.nextFloat()                             // color selector (0..1)
                    else -> 0.42f + rng.nextFloat() * 0.48f          // pigment alpha
                }
            }
        }
    }
    val rimBlotches = remember(song.id) {
        val rng = Random(song.id.hashCode() xor 0x2B9F11)
        List(16) {
            FloatArray(4) { f ->
                when (f) {
                    0 -> rng.nextFloat() * 2f * PI.toFloat()         // angle
                    1 -> 0.56f + rng.nextFloat() * 0.36f             // radial pos
                    2 -> 0.09f + rng.nextFloat() * 0.15f             // radius frac
                    else -> rng.nextFloat()                          // color pick
                }
            }
        }
    }

    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        // Soft colored ambient glow behind the translucent splatter disc
        Canvas(
            modifier = Modifier
                .size(280.dp)
                .offset(x = vinylOffsetX)
        ) {
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(
                        pigment.vibrant.copy(alpha = 0.34f),
                        pigment.base.copy(alpha = 0.14f),
                        Color.Transparent
                    )
                )
            )
        }

        // Physical album jacket sleeve behind the colored vinyl (tilted ever so subtly like an LP display)
        Box(
            modifier = Modifier
                .size(214.dp)
                .offset(x = sleeveOffsetX)
                .graphicsLayer {
                    rotationZ = if (revealed) -2.2f else 0f
                }
                .shadow(26.dp, RoundedCornerShape(14.dp), ambientColor = Color(0x88000000), spotColor = pigment.deep)
                .clip(RoundedCornerShape(14.dp))
                .border(1.dp, Color.White.copy(alpha = 0.24f), RoundedCornerShape(14.dp))
        ) {
            MuseArtwork(
                url = coverFullUrl,
                seed = "${song.id}:${song.title}",
                contentDescription = song.displayTitle,
                modifier = Modifier.fillMaxSize()
            )
            Canvas(modifier = Modifier.fillMaxSize()) {
                drawRect(
                    brush = Brush.linearGradient(
                        colors = listOf(Color.White.copy(alpha = 0.16f), Color.Transparent, Color.Black.copy(alpha = 0.22f)),
                        start = Offset.Zero,
                        end = Offset(size.width, size.height)
                    )
                )
                drawRect(
                    brush = Brush.horizontalGradient(
                        listOf(Color.White.copy(alpha = 0.22f), Color.Transparent),
                        startX = 0f,
                        endX = 11.dp.toPx()
                    ),
                    size = Size(11.dp.toPx(), size.height)
                )
            }
        }

        // Foreground Collector's Translucent Splatter Colored Vinyl Disc!
        Box(
            modifier = Modifier
                .size(228.dp)
                .offset(x = vinylOffsetX)
                .shadow(24.dp, CircleShape, ambientColor = Color(0x77000000), spotColor = pigment.vibrant)
                .clip(CircleShape),
            contentAlignment = Alignment.Center
        ) {
            // Rotating Layer: Translucent colored acrylic + organic splatter bursts + marble blotches + grooves + center artwork label
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .rotate(discAngle),
                contentAlignment = Alignment.Center
            ) {
                Canvas(modifier = Modifier.fillMaxSize()) {
                    val cx = size.width / 2f
                    val cy = size.height / 2f
                    val radius = size.minDimension / 2f

                    // 1. Luminous translucent colored vinyl acrylic base
                    drawCircle(
                        brush = Brush.radialGradient(
                            0.0f to pigment.highlight.copy(alpha = 0.96f),
                            0.46f to pigment.base.copy(alpha = 0.92f),
                            0.84f to pigment.base.copy(alpha = 0.86f),
                            1.0f to pigment.vibrant.copy(alpha = 0.92f),
                            center = Offset(cx, cy),
                            radius = radius
                        ),
                        radius = radius,
                        center = Offset(cx, cy)
                    )

                    // 2. Soft watercolor marble pools across the vinyl body
                    rimBlotches.forEach { b ->
                        val bx = cx + cos(b[0]) * radius * b[1]
                        val by = cy + sin(b[0]) * radius * b[1]
                        val br = radius * b[2]
                        val col = when {
                            b[3] < 0.45f -> pigment.vibrant
                            b[3] < 0.78f -> pigment.deep
                            else -> pigment.highlight
                        }
                        drawCircle(
                            brush = Brush.radialGradient(
                                colors = listOf(col.copy(alpha = 0.46f), col.copy(alpha = 0.14f), Color.Transparent),
                                center = Offset(bx, by),
                                radius = br * 1.65f
                            ),
                            radius = br * 1.65f,
                            center = Offset(bx, by)
                        )
                    }

                    // 3. Signature radial splatter streaks fanning outward from label toward rim
                    splatterRays.forEach { ray ->
                        val angle = ray[0]
                        val rInner = radius * ray[1]
                        val rOuter = radius * ray[2]
                        val spread = ray[3]
                        val col = when {
                            ray[4] < 0.42f -> pigment.deep
                            ray[4] < 0.82f -> pigment.vibrant
                            else -> pigment.highlight
                        }
                        val alpha = ray[5]
                        val p = Path().apply {
                            val a1 = angle - spread * 0.25f
                            val a2 = angle + spread * 0.25f
                            val aMid = angle + spread * 0.08f
                            val aOut1 = angle - spread * 0.65f
                            val aOut2 = angle + spread * 0.65f
                            moveTo(cx + cos(a1) * rInner, cy + sin(a1) * rInner)
                            quadraticTo(
                                cx + cos(aOut1) * (rInner + (rOuter - rInner) * 0.58f),
                                cy + sin(aOut1) * (rInner + (rOuter - rInner) * 0.58f),
                                cx + cos(aMid) * rOuter,
                                cy + sin(aMid) * rOuter
                            )
                            quadraticTo(
                                cx + cos(aOut2) * (rInner + (rOuter - rInner) * 0.55f),
                                cy + sin(aOut2) * (rInner + (rOuter - rInner) * 0.55f),
                                cx + cos(a2) * rInner,
                                cy + sin(a2) * rInner
                            )
                            close()
                        }
                        drawPath(
                            path = p,
                            brush = Brush.radialGradient(
                                colors = listOf(col.copy(alpha = alpha), col.copy(alpha = alpha * 0.72f), col.copy(alpha = alpha * 0.15f)),
                                center = Offset(cx, cy),
                                radius = rOuter
                            )
                        )
                    }

                    // 4. Delicate etched concentric LP micro-grooves
                    val grooves = 28
                    for (i in 1..grooves) {
                        val frac = 0.42f + (0.55f * i / grooves)
                        drawCircle(
                            color = if (i % 2 == 0) Color.Black.copy(alpha = 0.13f) else Color.White.copy(alpha = 0.14f),
                            radius = radius * frac,
                            center = Offset(cx, cy),
                            style = Stroke(width = 0.75.dp.toPx())
                        )
                    }
                }

                // 5. Compact 38% Center Album Art Label + Glossy Ring + Physical Spindle Hole
                Box(
                    modifier = Modifier
                        .fillMaxSize(0.38f)
                        .shadow(10.dp, CircleShape)
                        .clip(CircleShape)
                        .border(2.dp, Color.White.copy(alpha = 0.52f), CircleShape),
                    contentAlignment = Alignment.Center
                ) {
                    MuseArtwork(
                        url = coverFullUrl,
                        seed = "${song.id}:${song.title}",
                        contentDescription = null,
                        modifier = Modifier.fillMaxSize()
                    )
                    // Translucent inner acrylic spindle hole
                    Box(
                        modifier = Modifier
                            .size(15.dp)
                            .clip(CircleShape)
                            .background(Color(0xD90A0F1E))
                            .border(1.5.dp, Color.White.copy(alpha = 0.65f), CircleShape)
                    )
                }
            }

            // Non-Rotating Studio Specular Sheen & Translucent Acrylic Rim Bevel (stays fixed as disc spins!)
            Canvas(modifier = Modifier.fillMaxSize()) {
                val r = size.minDimension / 2f
                drawCircle(
                    brush = Brush.sweepGradient(
                        0.00f to Color.Transparent,
                        0.12f to Color.White.copy(alpha = 0.34f),
                        0.26f to Color.Transparent,
                        0.50f to Color.Transparent,
                        0.62f to Color.White.copy(alpha = 0.28f),
                        0.76f to Color.Transparent,
                        1.00f to Color.Transparent
                    )
                )
                // Crisp outer acrylic translucent edge highlight
                drawCircle(
                    color = Color.White.copy(alpha = 0.48f),
                    radius = r - 0.8.dp.toPx(),
                    style = Stroke(width = 1.6.dp.toPx())
                )
            }
        }
    }
}
