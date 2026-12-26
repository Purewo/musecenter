package com.musecenter.android.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.data.model.CollectionCard
import com.musecenter.android.data.model.Playlist
import com.musecenter.android.data.model.Song
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.player.PlaybackUiState
import com.musecenter.android.ui.components.CassetteRackSongsGallery
import com.musecenter.android.ui.components.CollectionDisplayMode
import com.musecenter.android.ui.components.CollectionDisplayModeSwitcher
import com.musecenter.android.ui.components.CoverFlowSongsGallery
import com.musecenter.android.ui.components.MuseArtwork
import com.musecenter.android.ui.components.SongListRow
import com.musecenter.android.ui.components.bouncyClickable
import com.musecenter.android.ui.theme.LocalAdaptiveLayout
import com.musecenter.android.ui.theme.LocalMuseColors
import com.musecenter.android.ui.theme.MuseGradients
import kotlinx.coroutines.launch

enum class LibraryTab(val label: String) {
    PLAYLISTS("歌单"),
    ALBUMS("专辑"),
    ARTISTS("歌手"),
    SONGS("全部单曲")
}

@Composable
fun LibraryScreen(
    repo: MuseRepository,
    playback: PlaybackUiState,
    initialTab: LibraryTab = LibraryTab.PLAYLISTS,
    onOpenSearch: () -> Unit,
    onOpenPlaylist: (Playlist) -> Unit,
    onOpenCollection: (CollectionCard) -> Unit,
    onPlaySong: (Song, List<Song>) -> Unit,
    onToggleFavorite: (Song) -> Unit,
    onOpenSongActions: (Song) -> Unit
) {
    val colors = LocalMuseColors.current
    val layout = LocalAdaptiveLayout.current
    val scope = rememberCoroutineScope()
    var activeTab by remember(initialTab) { mutableStateOf(initialTab) }

    val playlists by repo.playlists.collectAsStateWithLifecycle()
    val favIds by repo.favoriteIds.collectAsStateWithLifecycle()
    val downloadTasks by repo.downloads.tasks.collectAsStateWithLifecycle()
    val user by repo.currentUser.collectAsStateWithLifecycle()

    var albums by remember { mutableStateOf<List<CollectionCard>>(emptyList()) }
    var artists by remember { mutableStateOf<List<CollectionCard>>(emptyList()) }
    var songs by remember { mutableStateOf<List<Song>>(emptyList()) }
    var songsPage by remember { mutableIntStateOf(1) }
    var songsHasNext by remember { mutableStateOf(false) }
    var isLoadingTab by remember { mutableStateOf(false) }

    var showCreatePlaylist by remember { mutableStateOf(false) }
    var isReorderingPlaylists by remember { mutableStateOf(false) }
    var songsDisplayMode by remember { mutableStateOf(CollectionDisplayMode.LIST) }
    val haptics = LocalHapticFeedback.current

    LaunchedEffect(Unit) {
        repo.songUpdated.collect { updated ->
            songs = songs.map { if (it.id == updated.id) updated else it }
        }
    }

    LaunchedEffect(activeTab) {
        isLoadingTab = true
        when (activeTab) {
            LibraryTab.PLAYLISTS -> repo.refreshPlaylists()
            LibraryTab.ALBUMS -> if (albums.isEmpty()) {
                albums = runCatching { repo.api.getAlbums(1, 60).list }.getOrDefault(emptyList())
            }
            LibraryTab.ARTISTS -> if (artists.isEmpty()) {
                artists = runCatching { repo.api.getArtists(1, 60).list }.getOrDefault(emptyList())
            }
            LibraryTab.SONGS -> if (songs.isEmpty()) {
                runCatching { repo.api.getSongs(1, 50) }.onSuccess {
                    songs = it.list
                    songsPage = 1
                    songsHasNext = it.pagination.hasNextPage
                }
            }
        }
        isLoadingTab = false
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding()
    ) {
        // Header
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = layout.horizontalPadding, vertical = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("我的曲库", style = MaterialTheme.typography.headlineMedium, color = colors.textPrimary)
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (activeTab == LibraryTab.SONGS) {
                    CollectionDisplayModeSwitcher(
                        mode = songsDisplayMode,
                        onModeChange = { songsDisplayMode = it }
                    )
                }
                if (activeTab == LibraryTab.PLAYLISTS && playlists.size > 1 && user != null) {
                    FilledTonalIconButton(
                        onClick = { isReorderingPlaylists = !isReorderingPlaylists },
                        colors = if (isReorderingPlaylists) {
                            IconButtonDefaults.filledTonalIconButtonColors(
                                containerColor = Color(0xFF7C3AED),
                                contentColor = Color.White
                            )
                        } else IconButtonDefaults.filledTonalIconButtonColors()
                    ) {
                        Icon(
                            imageVector = if (isReorderingPlaylists) Icons.Rounded.Check else Icons.Rounded.SwapVert,
                            contentDescription = if (isReorderingPlaylists) "完成排序" else "歌单排序"
                        )
                    }
                }
                if (layout.useExpandedSidebar) {
                    Surface(
                        onClick = onOpenSearch,
                        shape = CircleShape,
                        color = colors.surfaceGlass,
                        border = BorderStroke(1.dp, colors.borderSubtle),
                        shadowElevation = 4.dp,
                        modifier = Modifier.size(42.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(Icons.Rounded.Search, contentDescription = "搜索", tint = colors.textPrimary, modifier = Modifier.size(20.dp))
                        }
                    }
                }
                if (user != null) {
                    FilledTonalIconButton(onClick = { showCreatePlaylist = true }) {
                        Icon(Icons.Rounded.Add, contentDescription = "新建歌单")
                    }
                }
            }
        }

        // Real Working Search Pill (hidden when expanded tablet sidebar already provides Search pill)
        if (!layout.useExpandedSidebar) {
            Surface(
                onClick = onOpenSearch,
                shape = RoundedCornerShape(18.dp),
                color = colors.surface,
                border = BorderStroke(1.dp, colors.borderSubtle),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = layout.horizontalPadding)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Icon(Icons.Rounded.Search, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(20.dp))
                    Text("搜索歌曲、歌手、专辑或歌单...", color = colors.textMuted, style = MaterialTheme.typography.bodyMedium)
                }
            }

            Spacer(Modifier.height(14.dp))
        }

        // 4 Gradient Jelly Pill Tabs
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            LibraryTab.entries.forEach { tab ->
                val selected = tab == activeTab
                val activeBrush: Brush = when (tab) {
                    LibraryTab.PLAYLISTS -> MuseGradients.Playlists
                    LibraryTab.ALBUMS -> MuseGradients.Albums
                    LibraryTab.ARTISTS -> MuseGradients.RoseActive
                    LibraryTab.SONGS -> MuseGradients.BrandBlue
                }
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(16.dp))
                        .background(if (selected) activeBrush else Brush.horizontalGradient(listOf(colors.surface, colors.surface)))
                        .clickable { activeTab = tab }
                        .padding(vertical = 10.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = tab.label,
                        color = if (selected) Color.White else colors.textSecondary,
                        fontSize = 13.sp,
                        fontWeight = if (selected) FontWeight.ExtraBold else FontWeight.SemiBold,
                        maxLines = 1
                    )
                }
            }
        }

        Spacer(Modifier.height(14.dp))

        if (isLoadingTab) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = colors.accent)
            }
        } else {
            when (activeTab) {
                LibraryTab.PLAYLISTS -> {
                    if (playlists.isEmpty()) {
                        EmptyLibraryPlaceholder(
                            title = "还没有自建歌单",
                            subtitle = "点击右上角 + 创建你的第一个净界歌单",
                            actionLabel = if (user != null) "立即创建" else null,
                            onAction = { showCreatePlaylist = true }
                        )
                    } else if (isReorderingPlaylists) {
                        PlaylistReorderList(
                            playlists = playlists,
                            coverResolver = { repo.api.resolveUrl(it) },
                            horizontalPadding = layout.horizontalPadding,
                            bottomPadding = layout.bottomContentPadding,
                            onSaveOrder = { ids -> scope.launch { repo.reorderPlaylists(ids) } },
                            onDone = { isReorderingPlaylists = false }
                        )
                    } else {
                        LazyVerticalGrid(
                            columns = GridCells.Fixed(layout.gridColumns),
                            contentPadding = PaddingValues(start = layout.horizontalPadding, end = layout.horizontalPadding, bottom = layout.bottomContentPadding),
                            horizontalArrangement = Arrangement.spacedBy(14.dp),
                            verticalArrangement = Arrangement.spacedBy(16.dp)
                        ) {
                            items(playlists, key = { it.id }) { pl ->
                                CollectionGridCard(
                                    title = pl.name,
                                    subtitle = "${pl.trackCount} 首曲目",
                                    coverUrl = repo.api.resolveUrl(pl.coverUrl),
                                    seed = "pl:${pl.id}:${pl.name}",
                                    isCircle = false,
                                    onClick = { onOpenPlaylist(pl) },
                                    onLongClick = if (playlists.size > 1 && user != null) {
                                        {
                                            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                                            isReorderingPlaylists = true
                                        }
                                    } else null
                                )
                            }
                        }
                    }
                }
                LibraryTab.ALBUMS -> {
                    if (albums.isEmpty()) {
                        EmptyLibraryPlaceholder("暂无专辑", "扫描媒体库后专辑会自动归集于此")
                    } else {
                        LazyVerticalGrid(
                            columns = GridCells.Fixed(layout.gridColumns),
                            contentPadding = PaddingValues(start = layout.horizontalPadding, end = layout.horizontalPadding, bottom = layout.bottomContentPadding),
                            horizontalArrangement = Arrangement.spacedBy(14.dp),
                            verticalArrangement = Arrangement.spacedBy(16.dp)
                        ) {
                            items(albums, key = { it.collectionId }) { alb ->
                                CollectionGridCard(
                                    title = alb.title,
                                    subtitle = "${alb.artist.ifBlank { "未知歌手" }} · ${alb.songCount} 首",
                                    coverUrl = repo.api.resolveUrl(alb.coverUrl),
                                    seed = "alb:${alb.collectionId}:${alb.title}",
                                    isCircle = false,
                                    onClick = { onOpenCollection(alb) }
                                )
                            }
                        }
                    }
                }
                LibraryTab.ARTISTS -> {
                    if (artists.isEmpty()) {
                        EmptyLibraryPlaceholder("暂无歌手档案", "曲库导入后将按歌手自动分类")
                    } else {
                        LazyVerticalGrid(
                            columns = GridCells.Fixed(layout.gridColumns),
                            contentPadding = PaddingValues(start = layout.horizontalPadding, end = layout.horizontalPadding, bottom = layout.bottomContentPadding),
                            horizontalArrangement = Arrangement.spacedBy(14.dp),
                            verticalArrangement = Arrangement.spacedBy(16.dp)
                        ) {
                            items(artists, key = { it.collectionId }) { art ->
                                CollectionGridCard(
                                    title = art.title,
                                    subtitle = "${art.songCount} 首作品",
                                    coverUrl = repo.api.resolveUrl(art.coverUrl),
                                    seed = "art:${art.collectionId}:${art.title}",
                                    isCircle = true,
                                    onClick = { onOpenCollection(art) }
                                )
                            }
                        }
                    }
                }
                LibraryTab.SONGS -> {
                    when (songsDisplayMode) {
                        CollectionDisplayMode.COVER_FLOW -> CoverFlowSongsGallery(
                            songs = songs,
                            currentSongId = playback.currentSong?.id,
                            isPlaying = playback.isPlaying,
                            favoriteIds = favIds,
                            coverResolver = { repo.api.resolveUrl(it) },
                            bottomPadding = layout.bottomContentPadding,
                            onPlaySong = { song -> onPlaySong(song, songs) },
                            onToggleFavorite = onToggleFavorite,
                            onMoreClick = onOpenSongActions
                        )
                        CollectionDisplayMode.CASSETTE -> CassetteRackSongsGallery(
                            songs = songs,
                            currentSongId = playback.currentSong?.id,
                            isPlaying = playback.isPlaying,
                            favoriteIds = favIds,
                            coverResolver = { repo.api.resolveUrl(it) },
                            bottomPadding = layout.bottomContentPadding,
                            onPlaySong = { song -> onPlaySong(song, songs) },
                            onToggleFavorite = onToggleFavorite,
                            onMoreClick = onOpenSongActions
                        )
                        CollectionDisplayMode.LIST -> LazyColumn(contentPadding = PaddingValues(bottom = layout.bottomContentPadding)) {
                            items(songs, key = { it.id }) { song ->
                                SongListRow(
                                    song = song,
                                    coverFullUrl = repo.api.resolveUrl(song.coverUrl),
                                    isCurrent = playback.currentSong?.id == song.id,
                                    isPlaying = playback.isPlaying,
                                    isFavorite = song.id in favIds,
                                    isDownloaded = downloadTasks[song.id]?.localPath != null,
                                    onClick = { onPlaySong(song, songs) },
                                    onToggleFavorite = { onToggleFavorite(song) },
                                    onMoreClick = { onOpenSongActions(song) }
                                )
                            }
                            if (songsHasNext) {
                                item {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(16.dp),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        FilledTonalButton(onClick = {
                                            scope.launch {
                                                val next = songsPage + 1
                                                runCatching { repo.api.getSongs(next, 50) }.onSuccess {
                                                    songs = (songs + it.list).distinctBy { s -> s.id }
                                                    songsPage = next
                                                    songsHasNext = it.pagination.hasNextPage
                                                }
                                            }
                                        }) {
                                            Text("加载更多歌曲")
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

    if (showCreatePlaylist) {
        CreatePlaylistDialog(
            onDismiss = { showCreatePlaylist = false },
            onCreate = { name, desc ->
                scope.launch {
                    repo.createPlaylist(name, desc)
                    showCreatePlaylist = false
                }
            }
        )
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun CollectionGridCard(
    title: String,
    subtitle: String,
    coverUrl: String?,
    seed: String,
    isCircle: Boolean,
    onClick: () -> Unit,
    onLongClick: (() -> Unit)? = null
) {
    val colors = LocalMuseColors.current
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .then(
                if (onLongClick != null) {
                    Modifier.combinedClickable(onClick = onClick, onLongClick = onLongClick)
                } else {
                    Modifier.bouncyClickable(pressedScale = 0.96f, onClick = onClick)
                }
            ),
        horizontalAlignment = if (isCircle) Alignment.CenterHorizontally else Alignment.Start
    ) {
        val shape = if (isCircle) CircleShape else RoundedCornerShape(24.dp)
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(1f)
                .shadow(10.dp, shape, ambientColor = Color(0x280F172A))
                .clip(shape)
        ) {
            MuseArtwork(
                url = coverUrl,
                seed = seed,
                contentDescription = title,
                modifier = Modifier.fillMaxSize()
            )
        }
        Spacer(Modifier.height(8.dp))
        Text(
            text = title,
            style = MaterialTheme.typography.titleSmall,
            color = colors.textPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        Text(
            text = subtitle,
            style = MaterialTheme.typography.bodySmall,
            color = colors.textSecondary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun PlaylistReorderList(
    playlists: List<Playlist>,
    coverResolver: (String?) -> String?,
    horizontalPadding: androidx.compose.ui.unit.Dp,
    bottomPadding: androidx.compose.ui.unit.Dp,
    onSaveOrder: (List<String>) -> Unit,
    onDone: () -> Unit
) {
    val colors = LocalMuseColors.current
    val haptics = LocalHapticFeedback.current
    val density = LocalDensity.current
    val rowStepPx = with(density) { 78.dp.toPx() }

    val itemsList = remember { mutableStateListOf<Playlist>() }
    var draggingId by remember { mutableStateOf<String?>(null) }
    var dragOffsetY by remember { mutableFloatStateOf(0f) }

    LaunchedEffect(playlists) {
        if (draggingId == null) {
            itemsList.clear()
            itemsList.addAll(playlists)
        }
    }

    fun swapAndPersist(fromIdx: Int, toIdx: Int) {
        if (fromIdx !in itemsList.indices || toIdx !in itemsList.indices || fromIdx == toIdx) return
        val item = itemsList.removeAt(fromIdx)
        itemsList.add(toIdx, item)
        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        onSaveOrder(itemsList.map { it.id })
    }

    Column(modifier = Modifier.fillMaxSize()) {
        // Sleek reorder guidance bar
        Surface(
            shape = RoundedCornerShape(18.dp),
            color = Color(0x1E7C3AED),
            border = BorderStroke(1.dp, Color(0x447C3AED)),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = horizontalPadding, vertical = 4.dp)
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 14.dp, vertical = 9.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(Icons.Rounded.DragIndicator, contentDescription = null, tint = Color(0xFF7C3AED), modifier = Modifier.size(18.dp))
                    Text("按住右侧手柄或长按卡片拖动排序", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFF7C3AED))
                }
                TextButton(
                    onClick = onDone,
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp)
                ) {
                    Text("完成", fontWeight = FontWeight.ExtraBold, color = Color(0xFF7C3AED))
                }
            }
        }

        Spacer(Modifier.height(6.dp))

        LazyColumn(
            contentPadding = PaddingValues(start = horizontalPadding, end = horizontalPadding, top = 4.dp, bottom = bottomPadding),
            verticalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.weight(1f)
        ) {
            itemsIndexed(itemsList, key = { _, it -> "re_${it.id}" }) { index, pl ->
                val isDragging = draggingId == pl.id
                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = colors.surface,
                    border = BorderStroke(
                        width = if (isDragging) 1.5.dp else 1.dp,
                        color = if (isDragging) Color(0xFF7C3AED) else colors.borderSubtle
                    ),
                    shadowElevation = if (isDragging) 14.dp else 2.dp,
                    modifier = Modifier
                        .fillMaxWidth()
                        .zIndex(if (isDragging) 10f else 0f)
                        .graphicsLayer {
                            translationY = if (isDragging) dragOffsetY else 0f
                            scaleX = if (isDragging) 1.02f else 1f
                            scaleY = if (isDragging) 1.02f else 1f
                        }
                        .pointerInput(pl.id) {
                            detectDragGesturesAfterLongPress(
                                onDragStart = {
                                    draggingId = pl.id
                                    dragOffsetY = 0f
                                    haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                                },
                                onDragEnd = {
                                    val ids = itemsList.map { it.id }
                                    draggingId = null
                                    dragOffsetY = 0f
                                    onSaveOrder(ids)
                                },
                                onDragCancel = {
                                    draggingId = null
                                    dragOffsetY = 0f
                                    itemsList.clear()
                                    itemsList.addAll(playlists)
                                },
                                onDrag = { change, dragAmount ->
                                    change.consume()
                                    dragOffsetY += dragAmount.y
                                    val curIdx = itemsList.indexOfFirst { it.id == pl.id }
                                    if (curIdx >= 0) {
                                        if (dragOffsetY > rowStepPx * 0.6f && curIdx < itemsList.lastIndex) {
                                            val moved = itemsList.removeAt(curIdx)
                                            itemsList.add(curIdx + 1, moved)
                                            dragOffsetY -= rowStepPx
                                            haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                        } else if (dragOffsetY < -rowStepPx * 0.6f && curIdx > 0) {
                                            val moved = itemsList.removeAt(curIdx)
                                            itemsList.add(curIdx - 1, moved)
                                            dragOffsetY += rowStepPx
                                            haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                        }
                                    }
                                }
                            )
                        }
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        MuseArtwork(
                            url = coverResolver(pl.coverUrl),
                            seed = "pl:${pl.id}:${pl.name}",
                            contentDescription = pl.name,
                            modifier = Modifier.size(48.dp).clip(RoundedCornerShape(14.dp))
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Text(pl.name, fontWeight = FontWeight.Bold, color = colors.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text("${pl.trackCount} 首曲目", fontSize = 12.sp, color = colors.textSecondary)
                        }
                        IconButton(
                            onClick = { swapAndPersist(index, index - 1) },
                            enabled = index > 0,
                            modifier = Modifier.size(32.dp)
                        ) {
                            Icon(Icons.Rounded.KeyboardArrowUp, contentDescription = "上移", modifier = Modifier.size(20.dp))
                        }
                        IconButton(
                            onClick = { swapAndPersist(index, index + 1) },
                            enabled = index < itemsList.lastIndex,
                            modifier = Modifier.size(32.dp)
                        ) {
                            Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = "下移", modifier = Modifier.size(20.dp))
                        }
                        // Direct drag handle (starts immediately on drag without waiting for long-press!)
                        Box(
                            modifier = Modifier
                                .size(36.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (isDragging) Color(0x227C3AED) else Color.Transparent)
                                .pointerInput(pl.id) {
                                    detectDragGestures(
                                        onDragStart = {
                                            draggingId = pl.id
                                            dragOffsetY = 0f
                                            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                                        },
                                        onDragEnd = {
                                            val ids = itemsList.map { it.id }
                                            draggingId = null
                                            dragOffsetY = 0f
                                            onSaveOrder(ids)
                                        },
                                        onDragCancel = {
                                            draggingId = null
                                            dragOffsetY = 0f
                                            itemsList.clear()
                                            itemsList.addAll(playlists)
                                        },
                                        onDrag = { change, dragAmount ->
                                            change.consume()
                                            dragOffsetY += dragAmount.y
                                            val curIdx = itemsList.indexOfFirst { it.id == pl.id }
                                            if (curIdx >= 0) {
                                                if (dragOffsetY > rowStepPx * 0.6f && curIdx < itemsList.lastIndex) {
                                                    val moved = itemsList.removeAt(curIdx)
                                                    itemsList.add(curIdx + 1, moved)
                                                    dragOffsetY -= rowStepPx
                                                    haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                                } else if (dragOffsetY < -rowStepPx * 0.6f && curIdx > 0) {
                                                    val moved = itemsList.removeAt(curIdx)
                                                    itemsList.add(curIdx - 1, moved)
                                                    dragOffsetY += rowStepPx
                                                    haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                                }
                                            }
                                        }
                                    )
                                },
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                Icons.Rounded.DragHandle,
                                contentDescription = "拖动排序",
                                tint = if (isDragging) Color(0xFF7C3AED) else colors.textMuted,
                                modifier = Modifier.size(22.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun EmptyLibraryPlaceholder(
    title: String,
    subtitle: String,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null
) {
    val colors = LocalMuseColors.current
    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(32.dp)) {
            Icon(Icons.Rounded.Album, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(44.dp))
            Spacer(Modifier.height(10.dp))
            Text(title, style = MaterialTheme.typography.titleMedium, color = colors.textPrimary)
            Spacer(Modifier.height(4.dp))
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
            if (actionLabel != null && onAction != null) {
                Spacer(Modifier.height(14.dp))
                Button(onClick = onAction, shape = RoundedCornerShape(16.dp)) {
                    Text(actionLabel)
                }
            }
        }
    }
}

@Composable
fun CreatePlaylistDialog(
    onDismiss: () -> Unit,
    onCreate: (String, String) -> Unit
) {
    var name by remember { mutableStateOf("") }
    var desc by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("新建歌单", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { if (it.length <= 100) name = it },
                    label = { Text("歌单名称") },
                    singleLine = true,
                    shape = RoundedCornerShape(14.dp)
                )
                OutlinedTextField(
                    value = desc,
                    onValueChange = { if (it.length <= 255) desc = it },
                    label = { Text("简介（可选）") },
                    maxLines = 3,
                    shape = RoundedCornerShape(14.dp)
                )
            }
        },
        confirmButton = {
            Button(
                onClick = { if (name.isNotBlank()) onCreate(name.trim(), desc.trim()) },
                enabled = name.isNotBlank()
            ) { Text("创建") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("取消") }
        }
    )
}
