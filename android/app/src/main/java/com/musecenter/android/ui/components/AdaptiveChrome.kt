package com.musecenter.android.ui.components

import androidx.compose.animation.core.*
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import com.musecenter.android.data.model.PlayMode
import com.musecenter.android.data.model.Playlist
import com.musecenter.android.data.model.SleepTimerState
import com.musecenter.android.data.model.Song
import com.musecenter.android.data.model.formatDurationMs
import com.musecenter.android.ui.theme.LocalAdaptiveLayout
import com.musecenter.android.ui.theme.LocalMuseColors
import com.musecenter.android.ui.theme.MonoNumberStyle
import com.musecenter.android.ui.theme.MuseGradients

/**
 * Desktop-inspired frosted glass expanded sidebar for large tablets (width >= 840dp).
 * Features brand header, quick search trigger, primary nav tabs, quick library shortcuts, and top user playlists.
 */
@Composable
fun MuseExpandedSidebar(
    currentTab: MainTab,
    isSearchActive: Boolean,
    isSettingsActive: Boolean,
    activeShortcutKey: String?,
    playlists: List<Playlist>,
    coverResolver: (String?) -> String?,
    onSelectTab: (MainTab) -> Unit,
    onOpenFavorites: () -> Unit,
    onOpenHistory: () -> Unit,
    onOpenOffline: () -> Unit,
    onOpenPlaylist: (Playlist) -> Unit,
    onReorderPlaylists: (List<String>) -> Unit,
    onOpenSettings: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalMuseColors.current
    val haptics = LocalHapticFeedback.current
    val density = LocalDensity.current
    val rowStepPx = with(density) { 48.dp.toPx() }

    // Local mutable drag order synced with repository playlists
    val dragPlaylists = remember { mutableStateListOf<Playlist>() }
    var draggingPlaylistId by remember { mutableStateOf<String?>(null) }
    var dragOffsetY by remember { mutableFloatStateOf(0f) }

    LaunchedEffect(playlists) {
        if (draggingPlaylistId == null) {
            dragPlaylists.clear()
            dragPlaylists.addAll(playlists)
        }
    }

    Surface(
        modifier = modifier
            .width(238.dp)
            .fillMaxHeight(),
        color = colors.dockBackground,
        tonalElevation = 2.dp
    ) {
        Row(modifier = Modifier.fillMaxSize()) {
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .statusBarsPadding()
                    .navigationBarsPadding()
                    .displayCutoutPadding()
                    .padding(horizontal = 14.dp, vertical = 14.dp)
            ) {
                // Brand Mark
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(11.dp),
                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 4.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .shadow(10.dp, RoundedCornerShape(13.dp), spotColor = Color(0xFF2563EB))
                            .clip(RoundedCornerShape(13.dp))
                            .background(MuseGradients.BrandBlue),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(Icons.Rounded.GraphicEq, contentDescription = null, tint = Color.White, modifier = Modifier.size(22.dp))
                    }
                    Column {
                        Text(
                            text = "MuseCenter",
                            style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Black),
                            color = colors.textPrimary
                        )
                        Text(
                            text = "净界音乐 · 平板版",
                            fontSize = 11.sp,
                            color = colors.textMuted
                        )
                    }
                }

                Spacer(Modifier.height(16.dp))

                // Main Navigation + Quick Shortcuts + User Playlists
                LazyColumn(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                    contentPadding = PaddingValues(bottom = 12.dp)
                ) {
                    items(MainTab.entries) { tab ->
                        val selected = !isSearchActive && !isSettingsActive && activeShortcutKey == null && tab == currentTab
                        SidebarNavItem(
                            label = tab.label,
                            icon = tab.icon,
                            selected = selected,
                            activeColor = tab.activeColor,
                            activeSoft = tab.activeSoft,
                            onClick = {
                                haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                onSelectTab(tab)
                            }
                        )
                    }

                    item {
                        Spacer(Modifier.height(10.dp))
                        HorizontalDivider(color = colors.borderSubtle, modifier = Modifier.padding(horizontal = 6.dp))
                        Spacer(Modifier.height(10.dp))
                        Text(
                            text = "快捷收藏",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = colors.textMuted,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                        )
                    }

                    item {
                        SidebarNavItem(
                            label = "我喜欢的音乐",
                            icon = Icons.Rounded.Favorite,
                            selected = activeShortcutKey == "favorites",
                            activeColor = Color(0xFFF43F5E),
                            activeSoft = Color(0x20F43F5E),
                            iconTintOverride = Color(0xFFF43F5E),
                            onClick = onOpenFavorites
                        )
                    }
                    item {
                        SidebarNavItem(
                            label = "最近播放",
                            icon = Icons.Rounded.History,
                            selected = activeShortcutKey == "history",
                            activeColor = Color(0xFF0EA5E9),
                            activeSoft = Color(0x200EA5E9),
                            onClick = onOpenHistory
                        )
                    }
                    item {
                        SidebarNavItem(
                            label = "本机离线",
                            icon = Icons.Rounded.DownloadDone,
                            selected = activeShortcutKey == "offline",
                            activeColor = Color(0xFF10B981),
                            activeSoft = Color(0x2010B981),
                            onClick = onOpenOffline
                        )
                    }

                    if (dragPlaylists.isNotEmpty()) {
                        item {
                            Spacer(Modifier.height(8.dp))
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 10.dp, vertical = 4.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "我的歌单 (${dragPlaylists.size})",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = colors.textMuted
                                )
                                if (dragPlaylists.size > 1) {
                                    Text(
                                        text = "长按拖动",
                                        fontSize = 10.sp,
                                        color = colors.textMuted.copy(alpha = 0.7f)
                                    )
                                }
                            }
                        }
                        itemsIndexed(dragPlaylists, key = { _, it -> "sb_pl_${it.id}" }) { index, pl ->
                            val plSelected = activeShortcutKey == "pl:${pl.id}"
                            val isDragging = draggingPlaylistId == pl.id
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .zIndex(if (isDragging) 10f else 0f)
                                    .graphicsLayer {
                                        translationY = if (isDragging) dragOffsetY else 0f
                                        scaleX = if (isDragging) 1.03f else 1f
                                        scaleY = if (isDragging) 1.03f else 1f
                                    }
                                    .then(
                                        if (isDragging) Modifier.shadow(10.dp, RoundedCornerShape(13.dp))
                                        else Modifier
                                    )
                                    .clip(RoundedCornerShape(13.dp))
                                    .background(
                                        when {
                                            isDragging -> colors.surface
                                            plSelected -> Color(0x227C3AED)
                                            else -> Color.Transparent
                                        }
                                    )
                                    .then(
                                        if (isDragging) Modifier.border(1.dp, Color(0x887C3AED), RoundedCornerShape(13.dp))
                                        else Modifier
                                    )
                                    .pointerInput(pl.id) {
                                        detectDragGesturesAfterLongPress(
                                            onDragStart = {
                                                draggingPlaylistId = pl.id
                                                dragOffsetY = 0f
                                                haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                                            },
                                            onDragEnd = {
                                                val ids = dragPlaylists.map { it.id }
                                                draggingPlaylistId = null
                                                dragOffsetY = 0f
                                                onReorderPlaylists(ids)
                                            },
                                            onDragCancel = {
                                                draggingPlaylistId = null
                                                dragOffsetY = 0f
                                                dragPlaylists.clear()
                                                dragPlaylists.addAll(playlists)
                                            },
                                            onDrag = { change, dragAmount ->
                                                change.consume()
                                                dragOffsetY += dragAmount.y
                                                val curIdx = dragPlaylists.indexOfFirst { it.id == pl.id }
                                                if (curIdx >= 0) {
                                                    if (dragOffsetY > rowStepPx * 0.65f && curIdx < dragPlaylists.lastIndex) {
                                                        val item = dragPlaylists.removeAt(curIdx)
                                                        dragPlaylists.add(curIdx + 1, item)
                                                        dragOffsetY -= rowStepPx
                                                        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                                    } else if (dragOffsetY < -rowStepPx * 0.65f && curIdx > 0) {
                                                        val item = dragPlaylists.removeAt(curIdx)
                                                        dragPlaylists.add(curIdx - 1, item)
                                                        dragOffsetY += rowStepPx
                                                        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                                    }
                                                }
                                            }
                                        )
                                    }
                                    .clickable {
                                        if (draggingPlaylistId == null) onOpenPlaylist(pl)
                                    }
                                    .padding(horizontal = 8.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                MuseArtwork(
                                    url = coverResolver(pl.coverUrl),
                                    seed = "pl:${pl.id}",
                                    contentDescription = pl.name,
                                    modifier = Modifier.size(30.dp).clip(RoundedCornerShape(8.dp))
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = pl.name,
                                        fontSize = 12.sp,
                                        fontWeight = if (plSelected || isDragging) FontWeight.ExtraBold else FontWeight.SemiBold,
                                        color = if (plSelected || isDragging) Color(0xFF7C3AED) else colors.textPrimary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = "${pl.trackCount} 首",
                                        fontSize = 10.sp,
                                        color = colors.textMuted
                                    )
                                }
                                if (isDragging) {
                                    Icon(
                                        Icons.Rounded.DragIndicator,
                                        contentDescription = null,
                                        tint = Color(0xFF7C3AED),
                                        modifier = Modifier.size(16.dp)
                                    )
                                }
                            }
                        }
                    }
                }

                // Bottom Settings Entry
                HorizontalDivider(color = colors.borderSubtle, modifier = Modifier.padding(bottom = 8.dp))
                SidebarNavItem(
                    label = "系统设置",
                    icon = Icons.Rounded.Settings,
                    selected = isSettingsActive,
                    activeColor = colors.accent,
                    activeSoft = colors.accentSoft,
                    onClick = onOpenSettings
                )
            }
            // Right subtle hairline separator
            Box(
                modifier = Modifier
                    .fillMaxHeight()
                    .width(1.dp)
                    .background(colors.borderSubtle)
            )
        }
    }
}

@Composable
private fun SidebarNavItem(
    label: String,
    icon: ImageVector,
    selected: Boolean,
    activeColor: Color,
    activeSoft: Color,
    iconTintOverride: Color? = null,
    onClick: () -> Unit
) {
    val colors = LocalMuseColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(if (selected) activeSoft else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(11.dp)
    ) {
        Icon(
            imageVector = icon,
            contentDescription = label,
            tint = when {
                selected -> activeColor
                iconTintOverride != null -> iconTintOverride
                else -> colors.textSecondary
            },
            modifier = Modifier.size(20.dp)
        )
        Text(
            text = label,
            fontSize = 13.5.sp,
            fontWeight = if (selected) FontWeight.ExtraBold else FontWeight.SemiBold,
            color = if (selected) activeColor else colors.textPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

/**
 * Compact frosted left NavigationRail for Phone Landscape (short height) & Medium Tablets / Foldables.
 */
@Composable
fun MuseNavigationRail(
    currentTab: MainTab,
    isSearchActive: Boolean,
    isSettingsActive: Boolean,
    compactHeight: Boolean,
    onSelectTab: (MainTab) -> Unit,
    onOpenSearch: () -> Unit,
    onOpenSettings: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalMuseColors.current
    val haptics = LocalHapticFeedback.current

    Surface(
        modifier = modifier
            .width(if (compactHeight) 66.dp else 80.dp)
            .fillMaxHeight(),
        color = colors.dockBackground,
        tonalElevation = 2.dp
    ) {
        Row(modifier = Modifier.fillMaxSize()) {
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .statusBarsPadding()
                    .navigationBarsPadding()
                    .displayCutoutPadding()
                    .padding(vertical = if (compactHeight) 8.dp else 14.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.SpaceBetween
            ) {
                // Top Brand + Search
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(if (compactHeight) 6.dp else 10.dp)
                ) {
                    if (!compactHeight) {
                        Box(
                            modifier = Modifier
                                .size(38.dp)
                                .shadow(8.dp, RoundedCornerShape(12.dp), spotColor = Color(0xFF2563EB))
                                .clip(RoundedCornerShape(12.dp))
                                .background(MuseGradients.BrandBlue),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Rounded.GraphicEq, contentDescription = null, tint = Color.White, modifier = Modifier.size(20.dp))
                        }
                    }

                    RailIconButton(
                        icon = Icons.Rounded.Search,
                        label = if (compactHeight) null else "搜索",
                        selected = isSearchActive,
                        activeColor = colors.accent,
                        activeSoft = colors.accentSoft,
                        compact = compactHeight,
                        onClick = {
                            haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onOpenSearch()
                        }
                    )
                }

                // Primary Tabs
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(if (compactHeight) 4.dp else 8.dp)
                ) {
                    MainTab.entries.forEach { tab ->
                        val selected = !isSearchActive && !isSettingsActive && tab == currentTab
                        RailIconButton(
                            icon = tab.icon,
                            label = if (compactHeight) null else tab.label,
                            selected = selected,
                            activeColor = tab.activeColor,
                            activeSoft = tab.activeSoft,
                            compact = compactHeight,
                            onClick = {
                                haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                onSelectTab(tab)
                            }
                        )
                    }
                }

                // Bottom Settings
                RailIconButton(
                    icon = Icons.Rounded.Settings,
                    label = if (compactHeight) null else "设置",
                    selected = isSettingsActive,
                    activeColor = colors.accent,
                    activeSoft = colors.accentSoft,
                    compact = compactHeight,
                    onClick = onOpenSettings
                )
            }
            Box(
                modifier = Modifier
                    .fillMaxHeight()
                    .width(1.dp)
                    .background(colors.borderSubtle)
            )
        }
    }
}

@Composable
private fun RailIconButton(
    icon: ImageVector,
    label: String?,
    selected: Boolean,
    activeColor: Color,
    activeSoft: Color,
    compact: Boolean,
    onClick: () -> Unit
) {
    val colors = LocalMuseColors.current
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier
            .clip(RoundedCornerShape(15.dp))
            .background(if (selected) activeSoft else Color.Transparent)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick
            )
            .padding(
                horizontal = if (compact) 11.dp else 14.dp,
                vertical = if (compact) 8.dp else 9.dp
            )
    ) {
        Icon(
            imageVector = icon,
            contentDescription = label,
            tint = if (selected) activeColor else colors.textMuted,
            modifier = Modifier.size(if (compact) 21.dp else 23.dp)
        )
        if (label != null) {
            Spacer(Modifier.height(2.dp))
            Text(
                text = label,
                fontSize = 10.sp,
                fontWeight = if (selected) FontWeight.ExtraBold else FontWeight.Medium,
                color = if (selected) activeColor else colors.textMuted,
                maxLines = 1
            )
        }
    }
}

/**
 * Wide desktop-style floating glass player bar for Tablet & Landscape screens.
 * Displays artwork + metadata on the left, full transport + seekable progress in the center, and quick actions on the right.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DesktopPlayerBar(
    song: Song,
    coverFullUrl: String?,
    isPlaying: Boolean,
    isBuffering: Boolean,
    positionMs: Long,
    durationMs: Long,
    playMode: PlayMode,
    isFavorite: Boolean,
    sleepTimer: SleepTimerState,
    onOpenPlayer: () -> Unit,
    onTogglePlay: () -> Unit,
    onSeekTo: (Long) -> Unit,
    onNext: () -> Unit,
    onPrev: () -> Unit,
    onCyclePlayMode: () -> Unit,
    onToggleFavorite: () -> Unit,
    modifier: Modifier = Modifier
) {
    val layout = LocalAdaptiveLayout.current
    val compact = layout.isCompactLandscape

    val infinite = rememberInfiniteTransition(label = "desk_vinyl")
    val spin by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(6000, easing = LinearEasing)),
        label = "desk_spin"
    )
    var savedAngle by remember { mutableFloatStateOf(0f) }
    val displayAngle = if (isPlaying) {
        savedAngle = spin; spin
    } else savedAngle

    val safeDur = durationMs.coerceAtLeast(1L)
    var isSeeking by remember { mutableStateOf(false) }
    var seekFraction by remember { mutableFloatStateOf(0f) }
    val fraction = if (isSeeking) seekFraction else (positionMs.toFloat() / safeDur.toFloat()).coerceIn(0f, 1f)

    Box(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = if (compact) 12.dp else 20.dp)
            .height(if (compact) 58.dp else 74.dp)
            .shadow(20.dp, RoundedCornerShape(24.dp), ambientColor = Color(0x450F172A), spotColor = Color(0x450F172A))
            .clip(RoundedCornerShape(24.dp))
            .background(Color(0xFF111827))
            .clickable(onClick = onOpenPlayer)
    ) {
        // Atmospheric blurred backdrop
        MuseArtwork(
            url = coverFullUrl,
            seed = "${song.id}:${song.title}",
            contentDescription = null,
            modifier = Modifier
                .fillMaxSize()
                .alpha(0.42f)
                .blur(26.dp)
        )
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.horizontalGradient(
                        listOf(Color(0xD60B1120), Color(0xBA0F172A), Color(0xD60B1120))
                    )
                )
                .border(1.dp, Color.White.copy(alpha = 0.14f), RoundedCornerShape(24.dp))
        )

        // Compact bottom progress line when in short phone landscape
        if (compact) {
            Box(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .height(2.5.dp)
                    .background(Color.White.copy(alpha = 0.1f))
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxHeight()
                        .fillMaxWidth(fraction)
                        .background(Brush.horizontalGradient(listOf(Color(0xFF60A5FA), Color(0xFFC084FC))))
                )
            }
        }

        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = if (compact) 12.dp else 16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Left: Vinyl + Metadata
            Row(
                modifier = Modifier.weight(if (compact) 1f else 0.34f),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(11.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(if (compact) 40.dp else 48.dp)
                        .rotate(displayAngle)
                        .clip(CircleShape)
                        .background(Color(0xFF090D16))
                        .border(1.5.dp, Color.White.copy(alpha = 0.25f), CircleShape),
                    contentAlignment = Alignment.Center
                ) {
                    MuseArtwork(
                        url = coverFullUrl,
                        seed = "${song.id}:${song.title}",
                        contentDescription = song.displayTitle,
                        modifier = Modifier.size(if (compact) 30.dp else 36.dp).clip(CircleShape)
                    )
                    Box(
                        modifier = Modifier
                            .size(7.dp)
                            .clip(CircleShape)
                            .background(Color(0xFF0F172A))
                            .border(1.dp, Color.White.copy(alpha = 0.4f), CircleShape)
                    )
                }

                Column(modifier = Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = song.displayTitle,
                            color = Color.White,
                            fontSize = if (compact) 13.sp else 14.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false)
                        )
                        if (!compact) {
                            QualityPillBadge(song.qualityBadge, isLossless = song.isLossless, darkSurface = true)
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
            }

            // Center: Transport + Interactive Seek Bar (full on tablet, compact controls on phone landscape)
            if (compact) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    IconButton(onClick = onPrev, modifier = Modifier.size(34.dp)) {
                        Icon(Icons.Rounded.SkipPrevious, contentDescription = "上一首", tint = Color.White.copy(alpha = 0.9f), modifier = Modifier.size(21.dp))
                    }
                    Box(
                        modifier = Modifier
                            .size(38.dp)
                            .clip(CircleShape)
                            .background(Brush.verticalGradient(listOf(Color(0xFF60A5FA), Color(0xFF2563EB))))
                            .border(1.dp, Color.White.copy(alpha = 0.35f), CircleShape)
                            .clickable(onClick = onTogglePlay),
                        contentAlignment = Alignment.Center
                    ) {
                        if (isBuffering) {
                            CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp, modifier = Modifier.size(16.dp))
                        } else {
                            Icon(
                                if (isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                                contentDescription = "播放/暂停",
                                tint = Color.White,
                                modifier = Modifier.size(22.dp)
                            )
                        }
                    }
                    IconButton(onClick = onNext, modifier = Modifier.size(34.dp)) {
                        Icon(Icons.Rounded.SkipNext, contentDescription = "下一首", tint = Color.White.copy(alpha = 0.9f), modifier = Modifier.size(21.dp))
                    }
                }
            } else {
                Column(
                    modifier = Modifier.weight(0.44f),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        val playModeIcon = when (playMode) {
                            PlayMode.SEQUENCE -> Icons.Rounded.Repeat
                            PlayMode.SHUFFLE -> Icons.Rounded.Shuffle
                            PlayMode.SINGLE_LOOP -> Icons.Rounded.RepeatOne
                        }
                        IconButton(onClick = onCyclePlayMode, modifier = Modifier.size(30.dp)) {
                            Icon(playModeIcon, contentDescription = playMode.label, tint = Color.White.copy(alpha = 0.72f), modifier = Modifier.size(17.dp))
                        }
                        IconButton(onClick = onPrev, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Rounded.SkipPrevious, contentDescription = "上一首", tint = Color.White, modifier = Modifier.size(22.dp))
                        }
                        Box(
                            modifier = Modifier
                                .size(38.dp)
                                .shadow(10.dp, CircleShape, spotColor = Color(0xFF3B82F6))
                                .clip(CircleShape)
                                .background(Brush.verticalGradient(listOf(Color(0xFF60A5FA), Color(0xFF2563EB))))
                                .border(1.dp, Color.White.copy(alpha = 0.42f), CircleShape)
                                .clickable(onClick = onTogglePlay),
                            contentAlignment = Alignment.Center
                        ) {
                            if (isBuffering) {
                                CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp, modifier = Modifier.size(17.dp))
                            } else {
                                Icon(
                                    if (isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                                    contentDescription = "播放/暂停",
                                    tint = Color.White,
                                    modifier = Modifier.size(22.dp)
                                )
                            }
                        }
                        IconButton(onClick = onNext, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Rounded.SkipNext, contentDescription = "下一首", tint = Color.White, modifier = Modifier.size(22.dp))
                        }
                        IconButton(onClick = onToggleFavorite, modifier = Modifier.size(30.dp)) {
                            Icon(
                                if (isFavorite) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                                contentDescription = "喜欢",
                                tint = if (isFavorite) Color(0xFFFB7185) else Color.White.copy(alpha = 0.72f),
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(20.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = formatDurationMs(if (isSeeking) (seekFraction * safeDur).toLong() else positionMs),
                            style = MonoNumberStyle.copy(fontSize = 10.sp),
                            color = Color.White.copy(alpha = 0.62f)
                        )
                        Slider(
                            value = fraction,
                            onValueChange = {
                                isSeeking = true
                                seekFraction = it
                            },
                            onValueChangeFinished = {
                                onSeekTo((seekFraction * safeDur).toLong())
                                isSeeking = false
                            },
                            thumb = {
                                Box(
                                    modifier = Modifier
                                        .size(11.dp)
                                        .clip(CircleShape)
                                        .background(Color.White)
                                )
                            },
                            track = { st ->
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(4.dp)
                                        .clip(CircleShape)
                                        .background(Color.White.copy(alpha = 0.16f))
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxHeight()
                                            .fillMaxWidth(st.value.coerceIn(0f, 1f))
                                            .clip(CircleShape)
                                            .background(Brush.horizontalGradient(listOf(Color(0xFF60A5FA), Color(0xFFC084FC))))
                                    )
                                }
                            },
                            modifier = Modifier.weight(1f)
                        )
                        Text(
                            text = formatDurationMs(safeDur),
                            style = MonoNumberStyle.copy(fontSize = 10.sp),
                            color = Color.White.copy(alpha = 0.62f)
                        )
                    }
                }
            }

            // Right: Sleep timer pill + Expand Theater Player button
            Row(
                modifier = if (compact) Modifier else Modifier.weight(0.22f),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (sleepTimer.isActive) {
                    Row(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(Color(0xFF2563EB).copy(alpha = 0.7f))
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(3.dp)
                    ) {
                        Icon(Icons.Rounded.Bedtime, contentDescription = null, tint = Color.White, modifier = Modifier.size(12.dp))
                        Text(sleepTimer.compactLabel(), style = MonoNumberStyle.copy(fontSize = 10.sp, color = Color.White))
                    }
                    Spacer(Modifier.width(6.dp))
                }
                if (compact) {
                    IconButton(onClick = onToggleFavorite, modifier = Modifier.size(34.dp)) {
                        Icon(
                            if (isFavorite) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                            contentDescription = "喜欢",
                            tint = if (isFavorite) Color(0xFFFB7185) else Color.White.copy(alpha = 0.78f),
                            modifier = Modifier.size(19.dp)
                        )
                    }
                }
                Box(
                    modifier = Modifier
                        .size(if (compact) 34.dp else 38.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.12f))
                        .border(1.dp, Color.White.copy(alpha = 0.18f), CircleShape)
                        .clickable(onClick = onOpenPlayer),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        Icons.Rounded.OpenInFull,
                        contentDescription = "展开全屏播放",
                        tint = Color.White,
                        modifier = Modifier.size(if (compact) 16.dp else 18.dp)
                    )
                }
            }
        }
    }
}
