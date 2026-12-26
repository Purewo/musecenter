package com.musecenter.android.ui.player

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.MusicNote
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.musecenter.android.data.model.LyricsResult
import com.musecenter.android.data.model.activeLyricIndex
import kotlinx.coroutines.delay
import kotlin.math.abs

/**
 * MuseCenter signature Lyrics view:
 * - 38% viewport focal alignment
 * - 3-second manual scroll pause before gently returning to the active line
 * - 0.25s anticipation & click-to-seek on any timed lyric line
 * - Gentle "纯音乐，请欣赏" instrumental empty state
 */
private fun isMatchedInstrumental(lyrics: LyricsResult?): Boolean {
    if (lyrics == null || lyrics.status != "found") return false
    val texts = if (lyrics.lines.isNotEmpty()) lyrics.lines.map { it.text } else lyrics.plainLines
    if (texts.isEmpty() || texts.size > 3) return false
    val combined = texts.joinToString(" ").lowercase()
    return listOf("纯音乐", "没有填词", "无歌词", "instrumental").any { it in combined }
}

/**
 * MuseCenter signature Lyrics view:
 * - Distraction-free (no source badge or floating edit button; edit lives inside the song action sheet)
 * - Distinguishes matched instrumental ("纯音乐，请欣赏") from match failure (shows "点击搜索歌词" CTA)
 * - 38% viewport focal alignment, 3-second manual scroll pause, click-to-seek
 */
@Composable
fun FullLyricsView(
    lyrics: LyricsResult?,
    isLoading: Boolean,
    positionMs: Long,
    onSeekToMs: (Long) -> Unit,
    onRetry: () -> Unit,
    onOpenLyricSearch: () -> Unit,
    onTapBackground: () -> Unit,
    compact: Boolean = false,
    modifier: Modifier = Modifier
) {
    val instrumental = remember(lyrics) { isMatchedInstrumental(lyrics) }
    val hasPlayableLines = (lyrics?.lines?.isNotEmpty() == true) || (lyrics?.plainLines?.isNotEmpty() == true)

    Box(
        modifier = modifier.fillMaxSize(),
        contentAlignment = Alignment.Center
    ) {
        when {
            isLoading -> {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    CircularProgressIndicator(color = Color.White.copy(alpha = 0.8f), strokeWidth = 2.dp, modifier = Modifier.size(28.dp))
                    Spacer(Modifier.height(12.dp))
                    Text("正在寻找歌词...", color = Color.White.copy(alpha = 0.6f), style = MaterialTheme.typography.bodyMedium)
                }
            }
            instrumental -> {
                // Matched genuine instrumental track (NOT a failure)
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = onTapBackground
                        )
                        .padding(32.dp)
                ) {
                    Icon(
                        Icons.Rounded.MusicNote,
                        contentDescription = null,
                        tint = Color.White.copy(alpha = 0.5f),
                        modifier = Modifier.size(36.dp)
                    )
                    Spacer(Modifier.height(12.dp))
                    Text(
                        text = "纯音乐，请欣赏",
                        color = Color.White.copy(alpha = 0.88f),
                        style = MaterialTheme.typography.titleMedium,
                        letterSpacing = 1.sp
                    )
                }
            }
            lyrics == null || lyrics.status == "error" || lyrics.status == "not_found" || !hasPlayableLines -> {
                // Automatic matching failed or found nothing -> invite user to open right-side lyric search sidebar
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = onTapBackground
                        )
                        .padding(28.dp)
                ) {
                    Icon(
                        Icons.Rounded.MusicNote,
                        contentDescription = null,
                        tint = Color.White.copy(alpha = 0.36f),
                        modifier = Modifier.size(34.dp)
                    )
                    Spacer(Modifier.height(10.dp))
                    Text(
                        text = lyrics?.errorMessage ?: "暂未自动匹配到歌词",
                        color = Color.White.copy(alpha = 0.72f),
                        style = MaterialTheme.typography.bodyMedium,
                        textAlign = TextAlign.Center
                    )
                    Spacer(Modifier.height(16.dp))
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Button(
                            onClick = onOpenLyricSearch,
                            shape = CircleShape,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = Color(0xFF3B82F6),
                                contentColor = Color.White
                            ),
                            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 10.dp)
                        ) {
                            Icon(Icons.Rounded.Search, contentDescription = null, modifier = Modifier.size(17.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("点击搜索歌词", fontWeight = FontWeight.Bold, fontSize = 13.5.sp)
                        }
                        OutlinedButton(
                            onClick = onRetry,
                            shape = CircleShape,
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White.copy(alpha = 0.85f)),
                            border = androidx.compose.foundation.BorderStroke(1.dp, Color.White.copy(alpha = 0.25f)),
                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp)
                        ) {
                            Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("重试", fontSize = 13.sp)
                        }
                    }
                }
            }
            lyrics.lines.isNotEmpty() -> {
                SyncedLyricsList(
                    lyrics = lyrics,
                    positionMs = positionMs,
                    compact = compact,
                    onSeekToMs = onSeekToMs,
                    onTapEmpty = onTapBackground
                )
            }
            else -> {
                PlainLyricsList(
                    lines = lyrics.plainLines,
                    onTapEmpty = onTapBackground
                )
            }
        }
    }
}

@Composable
private fun SyncedLyricsList(
    lyrics: LyricsResult,
    positionMs: Long,
    compact: Boolean = false,
    onSeekToMs: (Long) -> Unit,
    onTapEmpty: () -> Unit
) {
    val listState = rememberLazyListState()
    var viewportHeightPx by remember { mutableIntStateOf(0) }
    var userScrollUntilMs by remember { mutableLongStateOf(0L) }
    var hasInitialPainted by remember(lyrics.trackId) { mutableStateOf(false) }

    val activeIdx = remember(lyrics.lines, positionMs) {
        activeLyricIndex(lyrics.lines, positionMs / 1000.0, anticipationSec = 0.25)
    }

    // Pause auto-scroll for 3000ms whenever the user manually scrolls
    val nestedScroll = remember {
        object : NestedScrollConnection {
            override fun onPreScroll(available: androidx.compose.ui.geometry.Offset, source: NestedScrollSource): androidx.compose.ui.geometry.Offset {
                if (source == NestedScrollSource.UserInput) {
                    userScrollUntilMs = System.currentTimeMillis() + 3000L
                }
                return androidx.compose.ui.geometry.Offset.Zero
            }
        }
    }

    val topPadDp = if (compact) 22.dp else 56.dp
    val bottomPadDp = if (compact) 48.dp else 180.dp
    val topPadPx = with(LocalDensity.current) { topPadDp.roundToPx() }

    // Gently return to active line at optical vertical center (~40% top -> ~45% center, always visible in half-screen!)
    LaunchedEffect(userScrollUntilMs, activeIdx, viewportHeightPx, topPadPx) {
        if (activeIdx < 0 || viewportHeightPx <= 0) return@LaunchedEffect
        val waitMs = userScrollUntilMs - System.currentTimeMillis()
        if (waitMs > 0L) {
            delay(waitMs)
        }
        val targetTopPx = (viewportHeightPx * (if (compact) 0.38f else 0.42f)).toInt()
        val focalOffset = -(targetTopPx - topPadPx).coerceAtLeast(0)
        if (!hasInitialPainted) {
            hasInitialPainted = true
            listState.scrollToItem(activeIdx, focalOffset)
        } else {
            listState.animateScrollToItem(activeIdx, focalOffset)
        }
    }

    LazyColumn(
        state = listState,
        contentPadding = PaddingValues(
            top = topPadDp,
            bottom = bottomPadDp,
            start = if (compact) 12.dp else 20.dp,
            end = if (compact) 12.dp else 20.dp
        ),
        verticalArrangement = Arrangement.spacedBy(if (compact) 11.dp else 18.dp),
        modifier = Modifier
            .fillMaxSize()
            .onSizeChanged { viewportHeightPx = it.height }
            .nestedScroll(nestedScroll)
            .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
            .drawWithContent {
                drawContent()
                drawRect(
                    brush = Brush.verticalGradient(
                        0.0f to Color.Transparent,
                        0.12f to Color.Black,
                        0.86f to Color.Black,
                        1.0f to Color.Transparent
                    ),
                    blendMode = BlendMode.DstIn
                )
            }
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onTapEmpty
            )
    ) {
        itemsIndexed(lyrics.lines) { idx, line ->
            val isActive = idx == activeIdx
            val dist = if (activeIdx >= 0) abs(idx - activeIdx) else 1
            val targetAlpha = when {
                isActive -> 1f
                dist <= 1 -> 0.56f
                dist <= 2 -> 0.38f
                else -> 0.24f
            }
            val animatedAlpha by animateFloatAsState(targetAlpha, tween(260), label = "l_alpha")
            val animatedScale by animateFloatAsState(if (isActive) 1.05f else 0.96f, tween(260), label = "l_scale")

            Text(
                text = line.text,
                color = Color.White,
                fontSize = if (compact) (if (isActive) 17.sp else 14.sp) else (if (isActive) 21.sp else 17.sp),
                lineHeight = if (compact) (if (isActive) 24.sp else 20.sp) else (if (isActive) 30.sp else 25.sp),
                fontWeight = if (isActive) FontWeight.Bold else FontWeight.Medium,
                textAlign = TextAlign.Center,
                modifier = Modifier
                    .fillMaxWidth()
                    .scale(animatedScale)
                    .alpha(animatedAlpha)
                    .clip(CircleShape)
                    .clickable {
                        userScrollUntilMs = 0L
                        onSeekToMs((line.timeSec * 1000.0).toLong())
                    }
                    .padding(vertical = if (compact) 2.dp else 4.dp, horizontal = 8.dp)
            )
        }
    }
}

@Composable
private fun PlainLyricsList(
    lines: List<String>,
    onTapEmpty: () -> Unit
) {
    LazyColumn(
        contentPadding = PaddingValues(top = 24.dp, bottom = 100.dp, start = 24.dp, end = 24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
        modifier = Modifier
            .fillMaxSize()
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onTapEmpty
            )
    ) {
        item {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 8.dp),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = "纯文本歌词 · 无时间轴，可自由滑动阅读",
                    color = Color.White.copy(alpha = 0.5f),
                    fontSize = 11.sp,
                    modifier = Modifier
                        .clip(CircleShape)
                        .border(1.dp, Color.White.copy(alpha = 0.16f), CircleShape)
                        .padding(horizontal = 12.dp, vertical = 4.dp)
                )
            }
        }
        itemsIndexed(lines) { _, line ->
            Text(
                text = line,
                color = Color.White.copy(alpha = 0.85f),
                fontSize = 16.sp,
                lineHeight = 25.sp,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth()
            )
        }
    }
}

/**
 * Size-adaptive lyrics preview beneath the portrait playback stage:
 * - Compact phones (visibleLines <= 1): crisp single-line frosted pill
 * - Tall phones (3 lines) & Portrait tablets (3 / 5 / 7 lines): frameless atmospheric
 *   vertically-faded multi-line lyrics stream that smoothly glides the active line to center.
 */
@Composable
fun AdaptiveStageLyricsPreview(
    lyrics: LyricsResult?,
    isLoading: Boolean,
    positionMs: Long,
    visibleLines: Int,
    containerHeight: Dp,
    isTablet: Boolean,
    onTapLyrics: () -> Unit,
    onTapSearchLyrics: () -> Unit,
    modifier: Modifier = Modifier
) {
    val instrumental = remember(lyrics) { isMatchedInstrumental(lyrics) }
    val syncedLines = lyrics?.lines.orEmpty()
    val plainLines = lyrics?.plainLines.orEmpty()
    val hasPlayableLines = syncedLines.isNotEmpty() || plainLines.isNotEmpty()
    val matchFailed = !isLoading && !instrumental && (lyrics == null || lyrics.status == "error" || lyrics.status == "not_found" || !hasPlayableLines)

    val activeIdx = remember(syncedLines, positionMs) {
        if (syncedLines.isEmpty()) -1
        else activeLyricIndex(syncedLines, positionMs / 1000.0, anticipationSec = 0.25)
    }

    // 1-line compact pill mode for smaller portrait screens
    if (visibleLines <= 1) {
        val singleText = when {
            isLoading -> "正在寻找歌词..."
            instrumental -> "纯音乐，请欣赏"
            syncedLines.isNotEmpty() -> syncedLines.getOrNull(activeIdx.coerceAtLeast(0))?.text ?: ""
            plainLines.isNotEmpty() -> plainLines.first()
            else -> "未匹配到歌词 · 轻触搜索歌词"
        }
        Box(
            modifier = modifier
                .padding(horizontal = 28.dp, vertical = 6.dp)
                .clip(CircleShape)
                .background(Color.White.copy(alpha = 0.08f))
                .border(1.dp, Color.White.copy(alpha = 0.1f), CircleShape)
                .clickable { if (matchFailed) onTapSearchLyrics() else onTapLyrics() }
                .padding(horizontal = 16.dp, vertical = 8.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = singleText,
                color = Color.White.copy(alpha = 0.86f),
                fontSize = 13.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        return
    }

    // Multi-line atmospheric preview (3 / 5 / 7 lines dynamically sized to viewport!)
    Box(
        modifier = modifier
            .then(if (isTablet) Modifier.widthIn(max = 580.dp) else Modifier)
            .fillMaxWidth()
            .height(containerHeight)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = { if (matchFailed) onTapSearchLyrics() else onTapLyrics() }
            ),
        contentAlignment = Alignment.Center
    ) {
        when {
            isLoading -> {
                Text(
                    text = "正在寻找歌词...",
                    color = Color.White.copy(alpha = 0.56f),
                    fontSize = if (isTablet) 15.sp else 13.5.sp
                )
            }
            instrumental -> {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Icon(
                        Icons.Rounded.MusicNote,
                        contentDescription = null,
                        tint = Color.White.copy(alpha = 0.52f),
                        modifier = Modifier.size(if (isTablet) 18.dp else 15.dp)
                    )
                    Text(
                        text = "纯音乐，请欣赏",
                        color = Color.White.copy(alpha = 0.82f),
                        fontSize = if (isTablet) 16.sp else 14.sp,
                        letterSpacing = 0.8.sp
                    )
                }
            }
            matchFailed -> {
                Row(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.10f))
                        .border(1.dp, Color.White.copy(alpha = 0.16f), CircleShape)
                        .clickable(onClick = onTapSearchLyrics)
                        .padding(horizontal = 16.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Icon(
                        Icons.Rounded.Search,
                        contentDescription = null,
                        tint = Color(0xFF93C5FD),
                        modifier = Modifier.size(15.dp)
                    )
                    Text(
                        text = "暂未匹配到歌词 · 轻触搜索歌词",
                        color = Color.White.copy(alpha = 0.88f),
                        fontSize = if (isTablet) 14.sp else 13.sp,
                        fontWeight = FontWeight.Medium
                    )
                }
            }
            syncedLines.isNotEmpty() -> {
                val listState = rememberLazyListState()
                var hasInitialPainted by remember(lyrics?.trackId, visibleLines) { mutableStateOf(false) }
                val targetIdx = activeIdx.coerceAtLeast(0)
                val activeFontSp = if (isTablet) 18.5.sp else 15.5.sp
                val inactiveFontSp = if (isTablet) 15.sp else 13.sp
                val activeLineHeightSp = if (isTablet) 26.sp else 21.sp
                val inactiveLineHeightSp = if (isTablet) 22.sp else 19.sp
                val spacingDp = if (isTablet) 12.dp else 7.dp
                val halfActiveDp = if (isTablet) 14.dp else 11.dp
                val verticalPadDp = (containerHeight / 2 - halfActiveDp).coerceAtLeast(10.dp)

                LaunchedEffect(lyrics?.trackId, targetIdx, containerHeight) {
                    if (!hasInitialPainted) {
                        hasInitialPainted = true
                        listState.scrollToItem(targetIdx, 0)
                    } else {
                        listState.animateScrollToItem(targetIdx, 0)
                    }
                }

                LazyColumn(
                    state = listState,
                    userScrollEnabled = false,
                    contentPadding = PaddingValues(
                        top = verticalPadDp,
                        bottom = verticalPadDp,
                        start = 24.dp,
                        end = 24.dp
                    ),
                    verticalArrangement = Arrangement.spacedBy(spacingDp),
                    modifier = Modifier
                        .fillMaxSize()
                        .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
                        .drawWithContent {
                            drawContent()
                            drawRect(
                                brush = Brush.verticalGradient(
                                    0.0f to Color.Transparent,
                                    0.20f to Color.Black,
                                    0.80f to Color.Black,
                                    1.0f to Color.Transparent
                                ),
                                blendMode = BlendMode.DstIn
                            )
                        }
                ) {
                    itemsIndexed(syncedLines) { idx, line ->
                        val isActive = idx == activeIdx
                        val dist = abs(idx - targetIdx)
                        val targetAlpha = when {
                            isActive -> 1f
                            activeIdx < 0 && idx == 0 -> 0.72f
                            dist == 1 -> 0.52f
                            dist == 2 -> 0.30f
                            else -> 0.16f
                        }
                        val animatedAlpha by animateFloatAsState(targetAlpha, tween(240), label = "prev_l_alpha")
                        val animatedScale by animateFloatAsState(if (isActive) 1.03f else 0.97f, tween(240), label = "prev_l_scale")

                        Text(
                            text = line.text,
                            color = Color.White,
                            fontSize = if (isActive) activeFontSp else inactiveFontSp,
                            lineHeight = if (isActive) activeLineHeightSp else inactiveLineHeightSp,
                            fontWeight = if (isActive) FontWeight.Bold else FontWeight.Medium,
                            textAlign = TextAlign.Center,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier
                                .fillMaxWidth()
                                .scale(animatedScale)
                                .alpha(animatedAlpha)
                        )
                    }
                }
            }
            else -> {
                // Plain unsynced lyrics preview: show first visibleLines centered with soft bottom fade
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 24.dp)
                        .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
                        .drawWithContent {
                            drawContent()
                            drawRect(
                                brush = Brush.verticalGradient(
                                    0.0f to Color.Black,
                                    0.72f to Color.Black,
                                    1.0f to Color.Transparent
                                ),
                                blendMode = BlendMode.DstIn
                            )
                        },
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(if (isTablet) 10.dp else 6.dp, Alignment.CenterVertically)
                ) {
                    plainLines.take(visibleLines).forEachIndexed { idx, text ->
                        Text(
                            text = text,
                            color = Color.White.copy(alpha = if (idx == 0) 0.90f else 0.55f),
                            fontSize = if (isTablet) 15.5.sp else 13.5.sp,
                            fontWeight = if (idx == 0) FontWeight.SemiBold else FontWeight.Normal,
                            textAlign = TextAlign.Center,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }
    }
}
