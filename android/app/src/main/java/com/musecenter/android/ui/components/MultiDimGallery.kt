package com.musecenter.android.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.*
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.FormatListBulleted
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import com.musecenter.android.data.model.Song
import com.musecenter.android.data.model.formatDuration
import com.musecenter.android.ui.theme.LocalMuseColors
import com.musecenter.android.ui.theme.MonoNumberStyle
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

enum class CollectionDisplayMode(val label: String) {
    LIST("列表"),
    COVER_FLOW("封面流"),
    CASSETTE("磁带墙")
}

/**
 * Compact 3-mode Multi-Dimensional Collection Display switcher:
 * - LIST (经典列表)
 * - COVER_FLOW (3D 立体封面流)
 * - CASSETTE (半透立体磁带陈列墙)
 */
@Composable
fun CollectionDisplayModeSwitcher(
    mode: CollectionDisplayMode,
    onModeChange: (CollectionDisplayMode) -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalMuseColors.current
    val haptic = LocalHapticFeedback.current
    Row(
        modifier = modifier
            .clip(CircleShape)
            .background(if (colors.isDark) colors.chipBackground else colors.surface)
            .border(1.dp, colors.borderSubtle, CircleShape)
            .padding(3.dp),
        horizontalArrangement = Arrangement.spacedBy(2.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        CollectionDisplayMode.entries.forEach { item ->
            val selected = item == mode
            val bg by animateColorAsState(
                targetValue = if (selected) colors.accent else Color.Transparent,
                animationSpec = tween(200),
                label = "disp_mode_bg"
            )
            val tint by animateColorAsState(
                targetValue = if (selected) Color.White else colors.textSecondary,
                animationSpec = tween(200),
                label = "disp_mode_tint"
            )
            val icon = when (item) {
                CollectionDisplayMode.LIST -> Icons.AutoMirrored.Rounded.FormatListBulleted
                CollectionDisplayMode.COVER_FLOW -> Icons.Rounded.ViewCarousel
                CollectionDisplayMode.CASSETTE -> Icons.Rounded.Album
            }
            Box(
                modifier = Modifier
                    .clip(CircleShape)
                    .background(bg)
                    .clickable {
                        if (!selected) {
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onModeChange(item)
                        }
                    }
                    .padding(horizontal = 9.dp, vertical = 6.dp),
                contentAlignment = Alignment.Center
            ) {
                if (item == CollectionDisplayMode.CASSETTE) {
                    MiniCassetteIcon(tint = tint, modifier = Modifier.size(17.dp))
                } else {
                    Icon(
                        imageVector = icon,
                        contentDescription = item.label,
                        tint = tint,
                        modifier = Modifier.size(17.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun MiniCassetteIcon(tint: Color, modifier: Modifier = Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val top = h * 0.16f
        val rectH = h * 0.68f
        drawRoundRect(
            color = tint,
            topLeft = Offset(w * 0.08f, top),
            size = Size(w * 0.84f, rectH),
            cornerRadius = CornerRadius(w * 0.14f, w * 0.14f),
            style = Stroke(width = 1.6.dp.toPx())
        )
        // Left & right tape reels
        val reelY = top + rectH * 0.48f
        drawCircle(color = tint, radius = w * 0.10f, center = Offset(w * 0.34f, reelY), style = Stroke(width = 1.3.dp.toPx()))
        drawCircle(color = tint, radius = w * 0.10f, center = Offset(w * 0.66f, reelY), style = Stroke(width = 1.3.dp.toPx()))
        drawLine(
            color = tint,
            start = Offset(w * 0.36f, reelY + w * 0.09f),
            end = Offset(w * 0.64f, reelY + w * 0.09f),
            strokeWidth = 1.1.dp.toPx()
        )
    }
}

/**
 * 3D Cover Flow Showcase ("立体封面流") inspired by KuGou 22 multi-dimensional display:
 * - Full-bleed blurred artwork atmosphere synced to the centered cover
 * - Vertical 3D perspective carousel with smooth snap-to-center physics
 * - Active center album sleeve blooms with Play/Equalizer medallion + quick ❤️ / ⋯ controls
 */
@Composable
fun CoverFlowSongsGallery(
    songs: List<Song>,
    currentSongId: String?,
    isPlaying: Boolean,
    favoriteIds: Set<String>,
    coverResolver: (String?) -> String?,
    bottomPadding: Dp,
    onPlaySong: (Song) -> Unit,
    onToggleFavorite: (Song) -> Unit,
    onMoreClick: (Song) -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalMuseColors.current
    val scope = rememberCoroutineScope()
    val initialIndex = remember(songs.size, currentSongId) {
        songs.indexOfFirst { it.id == currentSongId }.coerceAtLeast(0)
    }
    val listState = rememberLazyListState(initialFirstVisibleItemIndex = initialIndex)
    val snapBehavior = rememberSnapFlingBehavior(lazyListState = listState)

    val focusedIndex by remember(songs.size) {
        derivedStateOf {
            val info = listState.layoutInfo
            val viewportCenter = (info.viewportStartOffset + info.viewportEndOffset) / 2
            info.visibleItemsInfo.minByOrNull { item ->
                abs((item.offset + item.size / 2) - viewportCenter)
            }?.index ?: 0
        }
    }
    val focusedSong = songs.getOrNull(focusedIndex) ?: songs.firstOrNull()
    val focusedCover = remember(focusedSong?.coverUrl) { coverResolver(focusedSong?.coverUrl) }

    BoxWithConstraints(modifier = modifier.fillMaxSize()) {
        val cardSize = minOf(maxWidth * 0.66f, 268.dp).coerceAtLeast(188.dp)
        val verticalCenterPad = ((maxHeight - cardSize - 110.dp) / 2f).coerceAtLeast(24.dp)

        // Subtle ambient cover atmosphere synced to the centered sleeve
        if (focusedSong != null) {
            MuseArtwork(
                url = focusedCover,
                seed = "${focusedSong.id}:${focusedSong.title}",
                contentDescription = null,
                modifier = Modifier
                    .fillMaxSize()
                    .alpha(if (colors.isDark) 0.24f else 0.16f)
                    .blur(46.dp)
            )
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            listOf(
                                colors.canvas.copy(alpha = 0.72f),
                                colors.canvas.copy(alpha = 0.22f),
                                colors.canvas.copy(alpha = 0.85f)
                            )
                        )
                    )
            )
        }

        LazyColumn(
            state = listState,
            flingBehavior = snapBehavior,
            contentPadding = PaddingValues(
                top = verticalCenterPad,
                bottom = verticalCenterPad + bottomPadding
            ),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.fillMaxSize()
        ) {
            itemsIndexed(songs, key = { idx, s -> "cf_${s.id}_$idx" }) { idx, song ->
                val itemCover = remember(song.coverUrl) { coverResolver(song.coverUrl) }
                val isCurrent = song.id == currentSongId
                val isFav = song.id in favoriteIds

                // Compute smooth continuous normalized distance from viewport center (-1..0..+1)
                val normOffset by remember {
                    derivedStateOf {
                        val info = listState.layoutInfo
                        val itemInfo = info.visibleItemsInfo.firstOrNull { it.index == idx }
                        if (itemInfo == null) {
                            if (idx < focusedIndex) -1f else 1f
                        } else {
                            val vpCenter = (info.viewportStartOffset + info.viewportEndOffset) / 2f
                            val itemCenter = itemInfo.offset + itemInfo.size / 2f
                            val halfSpan = (info.viewportEndOffset - info.viewportStartOffset).coerceAtLeast(1) * 0.48f
                            ((itemCenter - vpCenter) / halfSpan).coerceIn(-1.25f, 1.25f)
                        }
                    }
                }
                val focusFraction = (1f - abs(normOffset)).coerceIn(0f, 1f)
                val scale = 0.80f + 0.20f * focusFraction
                val rotX = (-normOffset * 18f).coerceIn(-22f, 22f)
                val itemAlpha = 0.44f + 0.56f * focusFraction

                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier
                        .fillMaxWidth()
                        .zIndex(focusFraction * 10f)
                        .graphicsLayer {
                            scaleX = scale
                            scaleY = scale
                            rotationX = rotX
                            alpha = itemAlpha
                            cameraDistance = 16f * density
                        }
                ) {
                    // 3D Album Cover Sleeve
                    Box(
                        modifier = Modifier
                            .size(cardSize)
                            .shadow(
                                elevation = (8 + 20 * focusFraction).dp,
                                shape = RoundedCornerShape(28.dp),
                                ambientColor = Color(0x55000000),
                                spotColor = if (isCurrent) colors.accent else Color(0x66000000)
                            )
                            .clip(RoundedCornerShape(28.dp))
                            .border(
                                width = if (isCurrent) 2.dp else 1.dp,
                                color = if (isCurrent) colors.accent else Color.White.copy(alpha = if (colors.isDark) 0.18f else 0.65f),
                                shape = RoundedCornerShape(28.dp)
                            )
                            .clickable {
                                if (idx != focusedIndex) {
                                    scope.launch { listState.animateScrollToItem(idx) }
                                }
                                onPlaySong(song)
                            }
                    ) {
                        MuseArtwork(
                            url = itemCover,
                            seed = "${song.id}:${song.title}",
                            contentDescription = song.displayTitle,
                            modifier = Modifier.fillMaxSize()
                        )
                        // Subtle top-left glass sleeve highlight
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(
                                    Brush.linearGradient(
                                        listOf(Color.White.copy(alpha = 0.18f), Color.Transparent, Color.Black.copy(alpha = 0.22f))
                                    )
                                )
                        )

                        // Bottom-right Floating Play / Live Equalizer Medallion
                        Box(
                            modifier = Modifier
                                .align(Alignment.BottomEnd)
                                .padding(14.dp)
                                .size(44.dp)
                                .shadow(12.dp, CircleShape, spotColor = Color(0xFF2563EB))
                                .clip(CircleShape)
                                .background(
                                    if (isCurrent) Brush.verticalGradient(listOf(Color(0xFF60A5FA), Color(0xFF2563EB)))
                                    else Brush.verticalGradient(listOf(Color(0xB80F172A), Color(0xCC0F172A)))
                                )
                                .border(1.dp, Color.White.copy(alpha = 0.35f), CircleShape),
                            contentAlignment = Alignment.Center
                        ) {
                            if (isCurrent && isPlaying) {
                                MiniEqualizerBars(isPlaying = true, color = Color.White)
                            } else {
                                Icon(
                                    Icons.Rounded.PlayArrow,
                                    contentDescription = "播放",
                                    tint = Color.White,
                                    modifier = Modifier.size(24.dp)
                                )
                            }
                        }

                        // Top-left track index & quality pill
                        Row(
                            modifier = Modifier
                                .align(Alignment.TopStart)
                                .padding(12.dp)
                                .clip(CircleShape)
                                .background(Color.Black.copy(alpha = 0.42f))
                                .padding(horizontal = 9.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            Text(
                                text = String.format("%02d", idx + 1),
                                style = MonoNumberStyle.copy(fontSize = 11.sp, fontWeight = FontWeight.Bold),
                                color = Color.White.copy(alpha = 0.9f)
                            )
                            if (song.isLossless) {
                                Text(
                                    text = song.qualityBadge,
                                    color = Color(0xFF93C5FD),
                                    fontSize = 9.5.sp,
                                    fontWeight = FontWeight.ExtraBold
                                )
                            }
                        }
                    }

                    // Metadata + Quick Action Row fading smoothly in for the focused card
                    Spacer(Modifier.height(10.dp))
                    Row(
                        modifier = Modifier
                            .width(cardSize + 24.dp)
                            .alpha((focusFraction * 1.4f - 0.25f).coerceIn(0f, 1f)),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = song.displayTitle,
                                color = if (isCurrent) colors.accent else colors.textPrimary,
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "${song.displayArtist} · ${song.displayAlbum}",
                                color = colors.textSecondary,
                                fontSize = 12.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            IconButton(onClick = { onToggleFavorite(song) }, modifier = Modifier.size(34.dp)) {
                                Icon(
                                    if (isFav) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                                    contentDescription = "喜欢",
                                    tint = if (isFav) colors.love else colors.textSecondary,
                                    modifier = Modifier.size(19.dp)
                                )
                            }
                            IconButton(onClick = { onMoreClick(song) }, modifier = Modifier.size(34.dp)) {
                                Icon(
                                    Icons.Rounded.MoreHoriz,
                                    contentDescription = "更多",
                                    tint = colors.textSecondary,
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

/**
 * 3D Translucent Cassette Tape Rack ("立体磁带墙") inspired by KuGou 22 frames 0:20-0:21:
 * - Unfocused songs stack as sleek 3D tinted translucent acrylic cassette spines
 * - Scrolling a song into the focal slot smoothly unfurls it flat into a full-size physical cassette
 *   with blurred cover-tinted acrylic shell, top printed label, transparent tape window,
 *   and dual spoked reels that actually spin while that song is playing!
 */
@Composable
fun CassetteRackSongsGallery(
    songs: List<Song>,
    currentSongId: String?,
    isPlaying: Boolean,
    favoriteIds: Set<String>,
    coverResolver: (String?) -> String?,
    bottomPadding: Dp,
    onPlaySong: (Song) -> Unit,
    onToggleFavorite: (Song) -> Unit,
    onMoreClick: (Song) -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalMuseColors.current
    val scope = rememberCoroutineScope()
    val haptic = LocalHapticFeedback.current
    val initialIndex = remember(songs.size, currentSongId) {
        songs.indexOfFirst { it.id == currentSongId }.coerceAtLeast(0)
    }
    val listState = rememberLazyListState(initialFirstVisibleItemIndex = initialIndex)
    val snapBehavior = rememberSnapFlingBehavior(lazyListState = listState)

    val focusedIndex by remember(songs.size) {
        derivedStateOf {
            val info = listState.layoutInfo
            val viewportCenter = (info.viewportStartOffset + info.viewportEndOffset) / 2
            info.visibleItemsInfo.minByOrNull { item ->
                abs((item.offset + item.size / 2) - viewportCenter)
            }?.index ?: 0
        }
    }
    val focusedSong = songs.getOrNull(focusedIndex) ?: songs.firstOrNull()
    val focusedCover = remember(focusedSong?.coverUrl) { coverResolver(focusedSong?.coverUrl) }

    // Continuous smooth tape-reel rotation shared by the currently playing cassette
    val infinite = rememberInfiniteTransition(label = "cassette_reels")
    val reelSpin by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(3800, easing = LinearEasing)),
        label = "reel_angle"
    )

    BoxWithConstraints(modifier = modifier.fillMaxSize()) {
        val cassetteWidth = minOf(maxWidth - 36.dp, 356.dp)
        val verticalCenterPad = ((maxHeight - 230.dp) / 2f).coerceAtLeast(24.dp)

        // Atmospheric cover glow matching the pulled-out center cassette
        if (focusedSong != null) {
            MuseArtwork(
                url = focusedCover,
                seed = "${focusedSong.id}:${focusedSong.title}",
                contentDescription = null,
                modifier = Modifier
                    .fillMaxSize()
                    .alpha(if (colors.isDark) 0.28f else 0.16f)
                    .blur(50.dp)
            )
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            listOf(
                                colors.canvas.copy(alpha = 0.78f),
                                colors.canvas.copy(alpha = 0.28f),
                                colors.canvas.copy(alpha = 0.86f)
                            )
                        )
                    )
            )
        }

        LazyColumn(
            state = listState,
            flingBehavior = snapBehavior,
            contentPadding = PaddingValues(
                top = verticalCenterPad,
                bottom = verticalCenterPad + bottomPadding
            ),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.fillMaxSize()
        ) {
            itemsIndexed(songs, key = { idx, s -> "cas_${s.id}_$idx" }) { idx, song ->
                val isFocused = idx == focusedIndex
                val isCurrent = song.id == currentSongId
                val isFav = song.id in favoriteIds
                val itemCover = remember(song.coverUrl) { coverResolver(song.coverUrl) }
                val palette = remember(song.id) { generativePaletteFor("${song.id}:${song.title}") }

                val expandProgress by animateFloatAsState(
                    targetValue = if (isFocused) 1f else 0f,
                    animationSpec = spring(dampingRatio = 0.80f, stiffness = Spring.StiffnessMediumLow),
                    label = "cas_expand_$idx"
                )
                val shellHeight = (62f + 142f * expandProgress).dp
                val tiltX by animateFloatAsState(
                    targetValue = when {
                        isFocused -> 0f
                        idx < focusedIndex -> 24f
                        else -> -24f
                    },
                    animationSpec = spring(dampingRatio = 0.82f, stiffness = Spring.StiffnessMediumLow),
                    label = "cas_tilt_$idx"
                )
                val shellScale = 0.90f + 0.10f * expandProgress

                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier
                        .fillMaxWidth()
                        .zIndex(if (isFocused) 10f else 1f)
                ) {
                    // Physical Translucent Acrylic Cassette Shell (Spine <-> Unfurled Full Cassette)
                    Box(
                        modifier = Modifier
                            .width(cassetteWidth)
                            .height(shellHeight)
                            .graphicsLayer {
                                scaleX = shellScale
                                scaleY = shellScale
                                rotationX = tiltX
                                cameraDistance = 16f * density
                            }
                            .shadow(
                                elevation = (6 + 20 * expandProgress).dp,
                                shape = RoundedCornerShape(16.dp),
                                ambientColor = Color(0x66000000),
                                spotColor = if (isCurrent) colors.accent else palette.start
                            )
                            .clip(RoundedCornerShape(16.dp))
                            .background(Color(0xFF0F172A))
                            .border(
                                width = if (isCurrent) 1.6.dp else 1.dp,
                                brush = Brush.verticalGradient(
                                    listOf(
                                        Color.White.copy(alpha = 0.45f),
                                        if (isCurrent) colors.accent.copy(alpha = 0.75f) else palette.start.copy(alpha = 0.35f),
                                        Color.White.copy(alpha = 0.16f)
                                    )
                                ),
                                shape = RoundedCornerShape(16.dp)
                            )
                            .clickable {
                                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                if (!isFocused) {
                                    scope.launch { listState.animateScrollToItem(idx) }
                                }
                                onPlaySong(song)
                            }
                    ) {
                        // Layer 1: Cover Artwork blurred softly inside the smoked translucent acrylic cassette casing
                        MuseArtwork(
                            url = itemCover,
                            seed = "${song.id}:${song.title}",
                            contentDescription = song.displayTitle,
                            modifier = Modifier
                                .fillMaxSize()
                                .alpha(0.62f + 0.24f * expandProgress)
                                .blur((10f - 5f * expandProgress).dp)
                        )
                        // Smoked acrylic sheen & depth veil
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(
                                    Brush.linearGradient(
                                        colors = listOf(
                                            Color.Black.copy(alpha = 0.34f),
                                            palette.start.copy(alpha = 0.18f),
                                            Color.Black.copy(alpha = 0.56f)
                                        )
                                    )
                                )
                        )

                        if (expandProgress < 0.35f) {
                            // COMPACT STACKED CASSETTE SPINE VIEW
                            Row(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(horizontal = 14.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                // Mini album thumbnail embedded on left spine
                                MuseArtwork(
                                    url = itemCover,
                                    seed = "${song.id}:${song.title}",
                                    contentDescription = null,
                                    modifier = Modifier
                                        .size(36.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .border(1.dp, Color.White.copy(alpha = 0.35f), RoundedCornerShape(8.dp))
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = song.displayTitle,
                                        color = Color.White,
                                        fontSize = 13.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = song.displayArtist,
                                        color = Color.White.copy(alpha = 0.70f),
                                        fontSize = 11.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                Text(
                                    text = String.format("A-%02d", idx + 1),
                                    style = MonoNumberStyle.copy(fontSize = 10.5.sp, fontWeight = FontWeight.Bold),
                                    color = Color.White.copy(alpha = 0.65f)
                                )
                            }
                        } else {
                            // UNFURLED FULL PHYSICAL TRANSLUCENT CASSETTE VIEW
                            val detailAlpha = ((expandProgress - 0.35f) / 0.65f).coerceIn(0f, 1f)
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .alpha(detailAlpha)
                            ) {
                                // Hardware chassis details: 4 corner screws + top frosted label frame + bottom tape bridge
                                CassetteHardwareCanvas(
                                    accent = if (isCurrent) Color(0xFF60A5FA) else palette.start,
                                    reelAngle = if (isCurrent && isPlaying) reelSpin else (idx * 27f) % 360f,
                                    modifier = Modifier.fillMaxSize()
                                )

                                // Top Printed Cassette Paper/Frosted Label Strip
                                Row(
                                    modifier = Modifier
                                        .align(Alignment.TopCenter)
                                        .fillMaxWidth()
                                        .padding(start = 18.dp, end = 18.dp, top = 14.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(Color.Black.copy(alpha = 0.42f))
                                        .border(0.8.dp, Color.White.copy(alpha = 0.24f), RoundedCornerShape(10.dp))
                                        .padding(horizontal = 12.dp, vertical = 8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
                                    MuseArtwork(
                                        url = itemCover,
                                        seed = "${song.id}:${song.title}",
                                        contentDescription = null,
                                        modifier = Modifier
                                            .size(34.dp)
                                            .clip(RoundedCornerShape(7.dp))
                                            .border(1.dp, Color.White.copy(alpha = 0.35f), RoundedCornerShape(7.dp))
                                    )
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = song.displayTitle,
                                            color = Color.White,
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.ExtraBold,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Text(
                                            text = song.displayArtist,
                                            color = Color.White.copy(alpha = 0.78f),
                                            fontSize = 11.sp,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                    Column(horizontalAlignment = Alignment.End) {
                                        Text(
                                            text = String.format("SIDE A · %02d", idx + 1),
                                            style = MonoNumberStyle.copy(fontSize = 9.sp, fontWeight = FontWeight.Bold),
                                            color = Color(0xFF93C5FD)
                                        )
                                        if (song.duration > 0) {
                                            Text(
                                                text = formatDuration(song.duration),
                                                style = MonoNumberStyle.copy(fontSize = 10.sp),
                                                color = Color.White.copy(alpha = 0.68f)
                                            )
                                        }
                                    }
                                }

                                // Live Playing Badge tucked cleanly on bottom bridge
                                Row(
                                    modifier = Modifier
                                        .align(Alignment.BottomCenter)
                                        .padding(bottom = 10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    if (isCurrent && isPlaying) {
                                        MiniEqualizerBars(isPlaying = true, color = Color(0xFF93C5FD))
                                        Text(
                                            text = "PLAYING",
                                            style = MonoNumberStyle.copy(fontSize = 9.5.sp, fontWeight = FontWeight.Bold),
                                            color = Color(0xFF93C5FD)
                                        )
                                    } else {
                                        Text(
                                            text = "MUSE HI-FI · CHROME",
                                            style = MonoNumberStyle.copy(fontSize = 9.sp, letterSpacing = 1.2.sp),
                                            color = Color.White.copy(alpha = 0.56f)
                                        )
                                    }
                                }
                            }
                        }

                        // Top-left diagonal glossy acrylic specular sheen across every cassette shell
                        Canvas(modifier = Modifier.fillMaxSize()) {
                            drawRect(
                                brush = Brush.linearGradient(
                                    colors = listOf(Color.White.copy(alpha = 0.16f), Color.Transparent, Color.Transparent),
                                    start = Offset.Zero,
                                    end = Offset(size.width * 0.55f, size.height * 0.65f)
                                )
                            )
                        }
                    }

                    // Quick Action Strip under the focused unfurled cassette
                    if (expandProgress > 0.55f) {
                        val barAlpha = ((expandProgress - 0.55f) / 0.45f).coerceIn(0f, 1f)
                        Row(
                            modifier = Modifier
                                .width(cassetteWidth)
                                .padding(top = 8.dp)
                                .alpha(barAlpha),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Surface(
                                onClick = { onPlaySong(song) },
                                shape = CircleShape,
                                color = colors.accent,
                                shadowElevation = 6.dp
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(5.dp)
                                ) {
                                    Icon(
                                        if (isCurrent && isPlaying) Icons.Rounded.GraphicEq else Icons.Rounded.PlayArrow,
                                        contentDescription = null,
                                        tint = Color.White,
                                        modifier = Modifier.size(15.dp)
                                    )
                                    Text(
                                        text = if (isCurrent && isPlaying) "正在播放" else "播放此盘磁带",
                                        color = Color.White,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }

                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                                IconButton(onClick = { onToggleFavorite(song) }, modifier = Modifier.size(34.dp)) {
                                    Icon(
                                        if (isFav) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                                        contentDescription = "喜欢",
                                        tint = if (isFav) colors.love else colors.textSecondary,
                                        modifier = Modifier.size(19.dp)
                                    )
                                }
                                IconButton(onClick = { onMoreClick(song) }, modifier = Modifier.size(34.dp)) {
                                    Icon(
                                        Icons.Rounded.MoreHoriz,
                                        contentDescription = "更多",
                                        tint = colors.textSecondary,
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

/**
 * Draws the realistic mechanical details of a collector's translucent cassette shell:
 * 4 corner screws, recessed transparent center window, dual spoked rotating reels,
 * magnetic tape spools, and classic bottom trapezoid head bridge.
 */
@Composable
private fun CassetteHardwareCanvas(
    accent: Color,
    reelAngle: Float,
    modifier: Modifier = Modifier
) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height

        // 1. 4 subtle metallic corner screws
        val screwInset = 10.dp.toPx()
        val screwR = 2.6.dp.toPx()
        listOf(
            Offset(screwInset, screwInset),
            Offset(w - screwInset, screwInset),
            Offset(screwInset, h - screwInset),
            Offset(w - screwInset, h - screwInset)
        ).forEach { pt ->
            drawCircle(color = Color.White.copy(alpha = 0.42f), radius = screwR, center = pt)
            drawCircle(color = Color.Black.copy(alpha = 0.45f), radius = screwR * 0.48f, center = pt)
        }

        // 2. Central Transparent Tape Window
        val winW = w * 0.66f
        val winH = h * 0.30f
        val winLeft = (w - winW) / 2f
        val winTop = h * 0.44f
        drawRoundRect(
            color = Color(0xB8050914),
            topLeft = Offset(winLeft, winTop),
            size = Size(winW, winH),
            cornerRadius = CornerRadius(winH / 2f, winH / 2f)
        )
        drawRoundRect(
            color = Color.White.copy(alpha = 0.28f),
            topLeft = Offset(winLeft, winTop),
            size = Size(winW, winH),
            cornerRadius = CornerRadius(winH / 2f, winH / 2f),
            style = Stroke(width = 1.dp.toPx())
        )

        // 3. Left & Right Spoked Tape Reels + Wound Magnetic Tape Ribbon
        val reelY = winTop + winH / 2f
        val leftReelX = winLeft + winW * 0.25f
        val rightReelX = winLeft + winW * 0.75f
        val tapeOuterR = winH * 0.44f
        val hubR = winH * 0.26f

        // Dark wound magnetic tape rings around both hubs
        drawCircle(
            color = Color(0xFF1E1B18),
            radius = tapeOuterR,
            center = Offset(leftReelX, reelY)
        )
        drawCircle(
            color = Color(0xFF1E1B18),
            radius = tapeOuterR * 0.86f,
            center = Offset(rightReelX, reelY)
        )
        // Connecting tape bridge between the two reels
        drawLine(
            color = Color(0x9938BDF8).copy(alpha = 0.28f),
            start = Offset(leftReelX, reelY + hubR * 0.7f),
            end = Offset(rightReelX, reelY + hubR * 0.7f),
            strokeWidth = 2.dp.toPx()
        )

        // Rotating spoked white/frosted hubs (6 gear teeth each!)
        val radOffset = (reelAngle * PI / 180.0).toFloat()
        listOf(leftReelX, rightReelX).forEach { rx ->
            drawCircle(
                color = Color.White.copy(alpha = 0.86f),
                radius = hubR,
                center = Offset(rx, reelY),
                style = Stroke(width = 2.4.dp.toPx())
            )
            drawCircle(
                color = Color(0xFF0A0F1E),
                radius = hubR * 0.76f,
                center = Offset(rx, reelY)
            )
            for (t in 0 until 6) {
                val a = radOffset + (t * PI / 3.0).toFloat()
                drawLine(
                    color = Color.White.copy(alpha = 0.90f),
                    start = Offset(rx + cos(a) * (hubR * 0.34f), reelY + sin(a) * (hubR * 0.34f)),
                    end = Offset(rx + cos(a) * (hubR * 0.86f), reelY + sin(a) * (hubR * 0.86f)),
                    strokeWidth = 2.dp.toPx()
                )
            }
            drawCircle(
                color = accent.copy(alpha = 0.55f),
                radius = hubR * 0.24f,
                center = Offset(rx, reelY)
            )
        }

        // 4. Classic Bottom Trapezoid Cassette Bridge + Alignment Pin Holes
        val bridgeTopY = h * 0.80f
        val bridgeBotY = h - 2.dp.toPx()
        val bridgePath = Path().apply {
            moveTo(w * 0.22f, bridgeBotY)
            lineTo(w * 0.27f, bridgeTopY)
            lineTo(w * 0.73f, bridgeTopY)
            lineTo(w * 0.78f, bridgeBotY)
            close()
        }
        drawPath(path = bridgePath, color = Color.Black.copy(alpha = 0.32f))
        drawPath(path = bridgePath, color = Color.White.copy(alpha = 0.20f), style = Stroke(width = 0.9.dp.toPx()))

        // Pin holes inside trapezoid bridge
        val holeY = (bridgeTopY + bridgeBotY) / 2f
        listOf(w * 0.31f, w * 0.69f).forEach { hx ->
            drawCircle(color = Color.Black.copy(alpha = 0.65f), radius = 3.2.dp.toPx(), center = Offset(hx, holeY))
            drawCircle(color = Color.White.copy(alpha = 0.28f), radius = 3.2.dp.toPx(), center = Offset(hx, holeY), style = Stroke(width = 0.8.dp.toPx()))
        }
    }
}
