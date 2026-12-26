package com.musecenter.android.ui.screens

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.material.icons.automirrored.rounded.PlaylistAdd
import androidx.compose.material.icons.automirrored.rounded.Sort
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.data.model.*
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.player.PlaybackUiState
import com.musecenter.android.ui.components.CassetteRackSongsGallery
import com.musecenter.android.ui.components.CollectionDisplayMode
import com.musecenter.android.ui.components.CollectionDisplayModeSwitcher
import com.musecenter.android.ui.components.CoverFlowSongsGallery
import com.musecenter.android.ui.components.MuseArtwork
import com.musecenter.android.ui.components.SongListRow
import com.musecenter.android.ui.theme.LocalAdaptiveLayout
import com.musecenter.android.ui.theme.LocalMuseColors
import com.musecenter.android.ui.theme.MuseGradients
import kotlinx.coroutines.launch

sealed class CollectionRequest {
    data object Favorites : CollectionRequest()
    data object History : CollectionRequest()
    data object FreshArrivals : CollectionRequest()
    data object AllSongs : CollectionRequest()
    data object OfflineDownloads : CollectionRequest()
    data class PlaylistReq(val playlistId: String, val initialTitle: String = "") : CollectionRequest()
    data class AlbumOrArtist(val collectionId: String, val initialTitle: String = "", val type: String = "album") : CollectionRequest()
    data class CloudSource(val sourceId: String, val sourceName: String) : CollectionRequest()
}

private enum class SortOption(val label: String) {
    DEFAULT("默认顺序"),
    TITLE("按歌名 A-Z"),
    ARTIST("按歌手"),
    DURATION_DESC("按时长（长→短）"),
    SIZE_DESC("按体积（大→小）")
}

/**
 * Unified native mobile Collection Detail screen.
 * Solves legacy bugs where Favorites and Recently Played rendered unadapted desktop layouts.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CollectionDetailScreen(
    request: CollectionRequest,
    repo: MuseRepository,
    playback: PlaybackUiState,
    onBack: () -> Unit,
    onPlaySong: (Song, List<Song>) -> Unit,
    onPlayAll: (List<Song>) -> Unit,
    onEnqueueNextAll: (List<Song>) -> Unit,
    onAddAllToQueue: (List<Song>) -> Unit,
    onToggleFavorite: (Song) -> Unit,
    onOpenSongActions: (Song, String?) -> Unit // second arg = playlistId if viewing a playlist
) {
    val colors = LocalMuseColors.current
    val layout = LocalAdaptiveLayout.current
    val scope = rememberCoroutineScope()
    val favIds by repo.favoriteIds.collectAsStateWithLifecycle()
    val downloadTasks by repo.downloads.tasks.collectAsStateWithLifecycle()

    var title by remember(request) {
        mutableStateOf(
            when (request) {
                CollectionRequest.Favorites -> "我喜欢的音乐"
                CollectionRequest.History -> "最近播放"
                CollectionRequest.FreshArrivals -> "最新上架"
                CollectionRequest.AllSongs -> "全部曲库"
                CollectionRequest.OfflineDownloads -> "本机离线音乐"
                is CollectionRequest.PlaylistReq -> request.initialTitle.ifBlank { "歌单" }
                is CollectionRequest.AlbumOrArtist -> request.initialTitle.ifBlank { "合集" }
                is CollectionRequest.CloudSource -> request.sourceName
            }
        )
    }
    var subtitle by remember(request) { mutableStateOf("") }
    var coverUrl by remember(request) { mutableStateOf<String?>(null) }
    var songs by remember(request) { mutableStateOf<List<Song>>(emptyList()) }
    var isLoading by remember(request) { mutableStateOf(true) }
    var errorMsg by remember(request) { mutableStateOf<String?>(null) }
    var page by remember(request) { mutableIntStateOf(1) }
    var hasNextPage by remember(request) { mutableStateOf(false) }

    var searchQuery by remember { mutableStateOf("") }
    var showSearch by remember { mutableStateOf(false) }
    var sortOption by remember { mutableStateOf(SortOption.DEFAULT) }
    var displayMode by remember(request) { mutableStateOf(CollectionDisplayMode.LIST) }
    var showSortMenu by remember { mutableStateOf(false) }
    var showMoreMenu by remember { mutableStateOf(false) }
    var showEditPlaylist by remember { mutableStateOf(false) }
    var showDeleteConfirm by remember { mutableStateOf(false) }

    fun load(targetPage: Int = 1, append: Boolean = false) {
        scope.launch {
            if (!append) isLoading = true
            errorMsg = null
            runCatching {
                when (request) {
                    CollectionRequest.Favorites -> {
                        val res = repo.api.getFavorites(targetPage, 100)
                        subtitle = "收藏的珍藏曲目 · 共 ${res.pagination.total} 首"
                        hasNextPage = res.pagination.hasNextPage
                        res.list
                    }
                    CollectionRequest.History -> {
                        val res = repo.api.getPlayHistory(targetPage, 60)
                        subtitle = "按播放时间倒序 · 共 ${res.pagination.total} 条记录"
                        hasNextPage = res.pagination.hasNextPage
                        res.list
                    }
                    CollectionRequest.FreshArrivals -> {
                        val res = repo.api.getNewArrivals(50)
                        subtitle = "最近收录的新鲜曲目"
                        coverUrl = res.firstOrNull()?.coverUrl
                        hasNextPage = false
                        res
                    }
                    CollectionRequest.AllSongs -> {
                        val res = repo.api.getSongs(targetPage, 60)
                        subtitle = "共 ${res.pagination.total} 首乐曲"
                        coverUrl = res.list.firstOrNull()?.coverUrl
                        hasNextPage = res.pagination.hasNextPage
                        res.list
                    }
                    CollectionRequest.OfflineDownloads -> {
                        val offline = repo.downloads.completedSongs()
                        subtitle = "无需网络即可播放 · 占用 ${formatFileSize(repo.downloads.totalOfflineBytes())}"
                        coverUrl = offline.firstOrNull()?.coverUrl
                        hasNextPage = false
                        offline
                    }
                    is CollectionRequest.PlaylistReq -> {
                        val detail = repo.api.getPlaylistDetail(request.playlistId)
                        title = detail.info.name
                        subtitle = detail.info.description.ifBlank { "${detail.tracks.size} 首曲目" }
                        coverUrl = detail.info.coverUrl ?: detail.tracks.firstOrNull()?.coverUrl
                        hasNextPage = false
                        detail.tracks
                    }
                    is CollectionRequest.AlbumOrArtist -> {
                        val detail = repo.api.getCollectionDetail(request.collectionId)
                        title = detail.info.title
                        subtitle = buildString {
                            if (detail.info.artist.isNotBlank()) append("${detail.info.artist} · ")
                            append("${detail.tracks.size} 首作品")
                        }
                        coverUrl = detail.info.coverUrl ?: detail.tracks.firstOrNull()?.coverUrl
                        hasNextPage = false
                        detail.tracks
                    }
                    is CollectionRequest.CloudSource -> {
                        val res = repo.api.getSongs(targetPage, 60, sourceId = request.sourceId)
                        subtitle = "云盘存储源 · 共 ${res.pagination.total} 首曲目"
                        coverUrl = res.list.firstOrNull()?.coverUrl
                        hasNextPage = res.pagination.hasNextPage
                        res.list
                    }
                }
            }.onSuccess { loaded ->
                songs = if (append) (songs + loaded).distinctBy { it.id } else loaded
                page = targetPage
            }.onFailure { e ->
                errorMsg = e.message ?: "加载失败"
            }
            isLoading = false
        }
    }

    LaunchedEffect(request, downloadTasks.size) {
        if (request == CollectionRequest.OfflineDownloads || songs.isEmpty()) {
            load(1, false)
        }
    }

    // Live reactive update when any song is scraped / metadata-edited (zero manual reload needed!)
    LaunchedEffect(Unit) {
        repo.songUpdated.collect { updated ->
            songs = songs.map { if (it.id == updated.id) updated else it }
            if (songs.firstOrNull()?.id == updated.id && !updated.coverUrl.isNullOrBlank()) {
                coverUrl = updated.coverUrl
            }
        }
    }

    LaunchedEffect(request) {
        val plId = (request as? CollectionRequest.PlaylistReq)?.playlistId ?: return@LaunchedEffect
        repo.playlistTrackRemoved.collect { (removedPl, removedSongId) ->
            if (removedPl == plId) {
                songs = songs.filterNot { it.id == removedSongId }
            }
        }
    }

    val displayedSongs = remember(songs, searchQuery, sortOption) {
        val q = searchQuery.trim().lowercase()
        val filtered = if (q.isEmpty()) songs else songs.filter {
            it.displayTitle.lowercase().contains(q) ||
                it.displayArtist.lowercase().contains(q) ||
                it.displayAlbum.lowercase().contains(q)
        }
        when (sortOption) {
            SortOption.DEFAULT -> filtered
            SortOption.TITLE -> filtered.sortedBy { it.displayTitle.lowercase() }
            SortOption.ARTIST -> filtered.sortedBy { it.displayArtist.lowercase() }
            SortOption.DURATION_DESC -> filtered.sortedByDescending { it.duration }
            SortOption.SIZE_DESC -> filtered.sortedByDescending { it.size }
        }
    }

    val activePlaylistId = (request as? CollectionRequest.PlaylistReq)?.playlistId
    val heroGradient = when (request) {
        CollectionRequest.Favorites -> MuseGradients.Favorites
        CollectionRequest.FreshArrivals -> MuseGradients.Fresh
        CollectionRequest.OfflineDownloads -> MuseGradients.EmeraldCloud
        CollectionRequest.History -> MuseGradients.CyanDiscover
        else -> MuseGradients.Playlists
    }
    val resolvedHeroCover = repo.api.resolveUrl(coverUrl)

    if (displayMode != CollectionDisplayMode.LIST) {
        // Full-Height Immersive Multi-Dimensional Gallery (3D Cover Flow / Translucent Cassette Rack)
        Column(modifier = Modifier.fillMaxSize()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .statusBarsPadding()
                    .padding(horizontal = layout.horizontalPadding, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Surface(
                    onClick = onBack,
                    shape = CircleShape,
                    color = if (colors.isDark) colors.chipBackground else colors.surface,
                    border = BorderStroke(1.dp, colors.borderSubtle),
                    modifier = Modifier.size(38.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(Icons.Rounded.ArrowBackIosNew, contentDescription = "返回", tint = colors.textPrimary, modifier = Modifier.size(16.dp))
                    }
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                        color = colors.textPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "${displayedSongs.size} 首 · ${displayMode.label}",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textSecondary,
                        maxLines = 1
                    )
                }
                CollectionDisplayModeSwitcher(
                    mode = displayMode,
                    onModeChange = { displayMode = it }
                )
            }

            Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                when {
                    isLoading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(color = colors.accent)
                    }
                    displayedSongs.isEmpty() -> Column(
                        modifier = Modifier.fillMaxSize(),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Icon(Icons.Rounded.MusicOff, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(40.dp))
                        Spacer(Modifier.height(8.dp))
                        Text("这里暂时空空的", color = colors.textSecondary)
                    }
                    else -> AnimatedContent(
                        targetState = displayMode,
                        transitionSpec = { fadeIn(tween(240)) togetherWith fadeOut(tween(180)) },
                        label = "col_gallery_mode"
                    ) { activeDisplay ->
                        if (activeDisplay == CollectionDisplayMode.COVER_FLOW) {
                            CoverFlowSongsGallery(
                                songs = displayedSongs,
                                currentSongId = playback.currentSong?.id,
                                isPlaying = playback.isPlaying,
                                favoriteIds = favIds,
                                coverResolver = { repo.api.resolveUrl(it) },
                                bottomPadding = layout.bottomContentPadding,
                                onPlaySong = { song -> onPlaySong(song, displayedSongs) },
                                onToggleFavorite = onToggleFavorite,
                                onMoreClick = { song -> onOpenSongActions(song, activePlaylistId) }
                            )
                        } else {
                            CassetteRackSongsGallery(
                                songs = displayedSongs,
                                currentSongId = playback.currentSong?.id,
                                isPlaying = playback.isPlaying,
                                favoriteIds = favIds,
                                coverResolver = { repo.api.resolveUrl(it) },
                                bottomPadding = layout.bottomContentPadding,
                                onPlaySong = { song -> onPlaySong(song, displayedSongs) },
                                onToggleFavorite = onToggleFavorite,
                                onMoreClick = { song -> onOpenSongActions(song, activePlaylistId) }
                            )
                        }
                    }
                }
            }
        }
    } else if (layout.useSplitCollectionDetail) {
        // Tablet Clean Full-Width Layout: Compact Horizontal Hero Strip on Top + Full-Width Spacious Song List Below
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = layout.bottomContentPadding)
        ) {
            item {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .statusBarsPadding()
                        .padding(horizontal = layout.horizontalPadding, vertical = 14.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    // Compact Horizontal Hero Banner (no bulky middle card!)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(18.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(104.dp)
                                .clip(RoundedCornerShape(24.dp))
                                .background(heroGradient),
                            contentAlignment = Alignment.Center
                        ) {
                            when (request) {
                                CollectionRequest.Favorites -> Icon(Icons.Rounded.Favorite, contentDescription = null, tint = Color.White, modifier = Modifier.size(48.dp))
                                CollectionRequest.OfflineDownloads -> Icon(Icons.Rounded.OfflinePin, contentDescription = null, tint = Color.White, modifier = Modifier.size(48.dp))
                                CollectionRequest.History -> Icon(Icons.Rounded.History, contentDescription = null, tint = Color.White, modifier = Modifier.size(48.dp))
                                else -> MuseArtwork(
                                    url = resolvedHeroCover,
                                    seed = "hero_thumb:$title",
                                    contentDescription = title,
                                    modifier = Modifier.fillMaxSize()
                                )
                            }
                        }

                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Text(
                                text = title,
                                style = MaterialTheme.typography.headlineMedium.copy(fontWeight = FontWeight.Black),
                                color = colors.textPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = subtitle.ifBlank { "${songs.size} 首曲目" },
                                style = MaterialTheme.typography.bodySmall,
                                color = colors.textSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Spacer(Modifier.height(2.dp))
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Button(
                                    onClick = { if (displayedSongs.isNotEmpty()) onPlayAll(displayedSongs) },
                                    enabled = displayedSongs.isNotEmpty(),
                                    shape = CircleShape,
                                    contentPadding = PaddingValues(horizontal = 20.dp, vertical = 10.dp)
                                ) {
                                    Icon(Icons.Rounded.PlayArrow, contentDescription = null, modifier = Modifier.size(19.dp))
                                    Spacer(Modifier.width(5.dp))
                                    Text("播放全部 (${displayedSongs.size})", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                }

                                FilledTonalIconButton(onClick = { showSearch = !showSearch }, modifier = Modifier.size(40.dp)) {
                                    Icon(Icons.Rounded.Search, contentDescription = "筛选", modifier = Modifier.size(19.dp))
                                }

                                Box {
                                    FilledTonalIconButton(onClick = { showSortMenu = true }, modifier = Modifier.size(40.dp)) {
                                        Icon(Icons.AutoMirrored.Rounded.Sort, contentDescription = "排序", modifier = Modifier.size(19.dp))
                                    }
                                    DropdownMenu(expanded = showSortMenu, onDismissRequest = { showSortMenu = false }) {
                                        SortOption.entries.forEach { opt ->
                                            DropdownMenuItem(
                                                text = { Text(opt.label, fontWeight = if (opt == sortOption) FontWeight.Bold else FontWeight.Normal) },
                                                trailingIcon = { if (opt == sortOption) Icon(Icons.Rounded.Check, contentDescription = null, tint = colors.accent) },
                                                onClick = { sortOption = opt; showSortMenu = false }
                                            )
                                        }
                                    }
                                }

                                FilledTonalIconButton(onClick = { showMoreMenu = true }, modifier = Modifier.size(40.dp)) {
                                    Icon(Icons.Rounded.MoreHoriz, contentDescription = "更多", modifier = Modifier.size(19.dp))
                                }

                                CollectionDisplayModeSwitcher(
                                    mode = displayMode,
                                    onModeChange = { displayMode = it }
                                )
                            }
                        }

                        // Subtle Back button aligned top-right for pushed sub-collections
                        FilledTonalIconButton(onClick = onBack, modifier = Modifier.size(38.dp).align(Alignment.Top)) {
                            Icon(Icons.Rounded.Close, contentDescription = "返回", modifier = Modifier.size(18.dp))
                        }
                    }

                    if (showSearch) {
                        OutlinedTextField(
                            value = searchQuery,
                            onValueChange = { searchQuery = it },
                            placeholder = { Text("在当前列表内筛选歌曲或歌手...", fontSize = 13.5.sp, color = colors.textMuted) },
                            leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(18.dp)) },
                            trailingIcon = {
                                if (searchQuery.isNotEmpty()) {
                                    IconButton(onClick = { searchQuery = "" }) {
                                        Icon(Icons.Rounded.Close, contentDescription = "清空", tint = colors.textMuted, modifier = Modifier.size(18.dp))
                                    }
                                }
                            },
                            singleLine = true,
                            shape = RoundedCornerShape(16.dp),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedContainerColor = colors.surface,
                                unfocusedContainerColor = colors.surface,
                                focusedBorderColor = colors.borderSubtle,
                                unfocusedBorderColor = colors.borderSubtle
                            ),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }

                    HorizontalDivider(color = colors.borderSubtle)
                }
            }

            when {
                isLoading -> item {
                    Box(modifier = Modifier.fillMaxWidth().padding(64.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(color = colors.accent)
                    }
                }
                errorMsg != null -> item {
                    Column(modifier = Modifier.fillMaxWidth().padding(40.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(errorMsg!!, color = colors.danger)
                        Spacer(Modifier.height(10.dp))
                        FilledTonalButton(onClick = { load(1, false) }) { Text("重试") }
                    }
                }
                displayedSongs.isEmpty() -> item {
                    Column(modifier = Modifier.fillMaxWidth().padding(64.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Rounded.MusicOff, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(40.dp))
                        Spacer(Modifier.height(8.dp))
                        Text("这里暂时空空的", color = colors.textSecondary)
                    }
                }
                else -> {
                    itemsIndexed(displayedSongs, key = { idx, s -> "sp_${s.id}_$idx" }) { idx, song ->
                        SongListRow(
                            song = song,
                            coverFullUrl = repo.api.resolveUrl(song.coverUrl),
                            isCurrent = playback.currentSong?.id == song.id,
                            isPlaying = playback.isPlaying,
                            isFavorite = song.id in favIds,
                            isDownloaded = downloadTasks[song.id]?.localPath != null,
                            indexLabel = idx + 1,
                            onClick = { onPlaySong(song, displayedSongs) },
                            onToggleFavorite = { onToggleFavorite(song) },
                            onMoreClick = { onOpenSongActions(song, activePlaylistId) },
                            modifier = Modifier.padding(horizontal = 8.dp)
                        )
                    }
                    if (hasNextPage) {
                        item {
                            Box(modifier = Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) {
                                FilledTonalButton(onClick = { load(page + 1, true) }) { Text("加载更多") }
                            }
                        }
                    }
                }
            }
        }
    } else {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = layout.bottomContentPadding)
    ) {
        // Immersive Atmospheric Hero Banner
        item {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(if (layout.isCompactLandscape) 204.dp else 276.dp)
            ) {
                if (!resolvedHeroCover.isNullOrBlank() && request != CollectionRequest.Favorites) {
                    MuseArtwork(
                        url = resolvedHeroCover,
                        seed = "hero:$title",
                        contentDescription = null,
                        modifier = Modifier
                            .fillMaxSize()
                            .alpha(0.55f)
                            .blur(28.dp)
                    )
                } else {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(heroGradient)
                            .alpha(0.85f)
                    )
                }

                // Bottom fog melting cleanly into canvas
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                listOf(Color(0x33000000), Color.Transparent, colors.canvas.copy(alpha = 0.85f), colors.canvas)
                            )
                        )
                )

                // Top floating Back + More controls
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .statusBarsPadding()
                        .padding(horizontal = 16.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Surface(
                        onClick = onBack,
                        shape = CircleShape,
                        color = Color.Black.copy(alpha = 0.28f),
                        modifier = Modifier.size(40.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(Icons.Rounded.ArrowBackIosNew, contentDescription = "返回", tint = Color.White, modifier = Modifier.size(18.dp))
                        }
                    }

                    Surface(
                        onClick = { showMoreMenu = true },
                        shape = CircleShape,
                        color = Color.Black.copy(alpha = 0.28f),
                        modifier = Modifier.size(40.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(Icons.Rounded.MoreHoriz, contentDescription = "更多", tint = Color.White, modifier = Modifier.size(20.dp))
                        }
                    }
                }

                // Hero Content Row
                Row(
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .fillMaxWidth()
                        .padding(horizontal = 20.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.Bottom,
                    horizontalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(116.dp)
                            .clip(RoundedCornerShape(26.dp))
                            .background(heroGradient),
                        contentAlignment = Alignment.Center
                    ) {
                        when (request) {
                            CollectionRequest.Favorites -> Icon(Icons.Rounded.Favorite, contentDescription = null, tint = Color.White, modifier = Modifier.size(54.dp))
                            CollectionRequest.OfflineDownloads -> Icon(Icons.Rounded.OfflinePin, contentDescription = null, tint = Color.White, modifier = Modifier.size(54.dp))
                            CollectionRequest.History -> Icon(Icons.Rounded.History, contentDescription = null, tint = Color.White, modifier = Modifier.size(54.dp))
                            else -> MuseArtwork(
                                url = resolvedHeroCover,
                                seed = "hero_thumb:$title",
                                contentDescription = title,
                                modifier = Modifier.fillMaxSize()
                            )
                        }
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = title,
                            style = MaterialTheme.typography.headlineMedium,
                            color = colors.textPrimary,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = subtitle.ifBlank { "${songs.size} 首曲目" },
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }

        // Action Bar: Play All + Filter + Sort
        item {
            Column(modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Button(
                        onClick = { if (displayedSongs.isNotEmpty()) onPlayAll(displayedSongs) },
                        enabled = displayedSongs.isNotEmpty(),
                        shape = CircleShape,
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp)
                    ) {
                        Icon(Icons.Rounded.PlayArrow, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("播放 (${displayedSongs.size})", fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1)
                    }

                    Spacer(Modifier.weight(1f))

                    CollectionDisplayModeSwitcher(
                        mode = displayMode,
                        onModeChange = { displayMode = it }
                    )

                    FilledTonalIconButton(onClick = { showSearch = !showSearch }, modifier = Modifier.size(36.dp)) {
                        Icon(Icons.Rounded.Search, contentDescription = "筛选", modifier = Modifier.size(18.dp))
                    }

                    Box {
                        FilledTonalIconButton(onClick = { showSortMenu = true }, modifier = Modifier.size(36.dp)) {
                            Icon(Icons.AutoMirrored.Rounded.Sort, contentDescription = "排序", modifier = Modifier.size(18.dp))
                        }
                        DropdownMenu(expanded = showSortMenu, onDismissRequest = { showSortMenu = false }) {
                            SortOption.entries.forEach { opt ->
                                DropdownMenuItem(
                                    text = { Text(opt.label, fontWeight = if (opt == sortOption) FontWeight.Bold else FontWeight.Normal) },
                                    trailingIcon = {
                                        if (opt == sortOption) Icon(Icons.Rounded.Check, contentDescription = null, tint = colors.accent)
                                    },
                                    onClick = {
                                        sortOption = opt
                                        showSortMenu = false
                                    }
                                )
                            }
                        }
                    }
                }

                if (showSearch) {
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(
                        value = searchQuery,
                        onValueChange = { searchQuery = it },
                        placeholder = { Text("在当前列表内筛选歌曲或歌手...") },
                        singleLine = true,
                        shape = RoundedCornerShape(16.dp),
                        trailingIcon = {
                            if (searchQuery.isNotEmpty()) {
                                IconButton(onClick = { searchQuery = "" }) {
                                    Icon(Icons.Rounded.Close, contentDescription = "清空")
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }
        }

        when {
            isLoading -> {
                item {
                    Box(modifier = Modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(color = colors.accent)
                    }
                }
            }
            errorMsg != null -> {
                item {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text(errorMsg!!, color = colors.danger)
                        Spacer(Modifier.height(10.dp))
                        FilledTonalButton(onClick = { load(1, false) }) { Text("重试") }
                    }
                }
            }
            displayedSongs.isEmpty() -> {
                item {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(48.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Icon(Icons.Rounded.MusicOff, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(40.dp))
                        Spacer(Modifier.height(8.dp))
                        Text("这里暂时空空的", color = colors.textSecondary)
                    }
                }
            }
            else -> {
                itemsIndexed(displayedSongs, key = { idx, s -> "${s.id}_$idx" }) { idx, song ->
                    SongListRow(
                        song = song,
                        coverFullUrl = repo.api.resolveUrl(song.coverUrl),
                        isCurrent = playback.currentSong?.id == song.id,
                        isPlaying = playback.isPlaying,
                        isFavorite = song.id in favIds,
                        isDownloaded = downloadTasks[song.id]?.localPath != null,
                        indexLabel = idx + 1,
                        onClick = { onPlaySong(song, displayedSongs) },
                        onToggleFavorite = { onToggleFavorite(song) },
                        onMoreClick = { onOpenSongActions(song, activePlaylistId) }
                    )
                }
                if (hasNextPage) {
                    item {
                        Box(modifier = Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) {
                            FilledTonalButton(onClick = { load(page + 1, append = true) }) {
                                Text("加载更多")
                            }
                        }
                    }
                }
            }
        }
    }
    }

    // Web-inspired Frosted Glass Playlist / Collection Action Sheet (replaces raw stock DropdownMenu!)
    if (showMoreMenu) {
        CollectionActionSheet(
            title = title,
            subtitle = subtitle.ifBlank { "${songs.size} 首曲目" },
            coverUrl = resolvedHeroCover,
            heroGradient = heroGradient,
            isPlaylist = activePlaylistId != null,
            hasSongs = displayedSongs.isNotEmpty(),
            onDismiss = { showMoreMenu = false },
            onPlayAll = {
                showMoreMenu = false
                if (displayedSongs.isNotEmpty()) onPlayAll(displayedSongs)
            },
            onPlayNextAll = {
                showMoreMenu = false
                onEnqueueNextAll(displayedSongs)
            },
            onAddToQueueAll = {
                showMoreMenu = false
                onAddAllToQueue(displayedSongs)
            },
            onRefresh = {
                showMoreMenu = false
                load(1, false)
            },
            onEditPlaylist = if (activePlaylistId != null) {
                {
                    showMoreMenu = false
                    showEditPlaylist = true
                }
            } else null,
            onDeletePlaylist = if (activePlaylistId != null) {
                {
                    showMoreMenu = false
                    showDeleteConfirm = true
                }
            } else null
        )
    }

    // Web-inspired Polished Edit Playlist Sheet (with song cover picker & character counters!)
    if (showEditPlaylist && activePlaylistId != null) {
        EditPlaylistSheet(
            initialName = title,
            initialDescription = subtitle,
            currentCoverUrl = resolvedHeroCover,
            songs = songs,
            coverResolver = { repo.api.resolveUrl(it) },
            onDismiss = { showEditPlaylist = false },
            onSave = { newName, newDesc, coverSource, coverSongId ->
                scope.launch {
                    runCatching {
                        repo.api.updatePlaylist(
                            playlistId = activePlaylistId,
                            name = newName,
                            description = newDesc,
                            coverSource = coverSource,
                            coverSongId = coverSongId
                        )
                    }.onSuccess { updated ->
                        title = updated.name
                        subtitle = updated.description.ifBlank { "${songs.size} 首曲目" }
                        coverUrl = updated.coverUrl
                        repo.refreshPlaylists()
                        repo.emitToast("歌单已更新", ToastStyle.SUCCESS)
                        showEditPlaylist = false
                    }.onFailure {
                        repo.emitToast(it.message ?: "更新失败", ToastStyle.ERROR)
                    }
                }
            }
        )
    }

    // Delete Playlist Confirm
    if (showDeleteConfirm && activePlaylistId != null) {
        AlertDialog(
            onDismissRequest = { showDeleteConfirm = false },
            title = { Text("删除歌单？", fontWeight = FontWeight.Bold) },
            text = { Text("确定要删除「$title」吗？歌单内的歌曲文件不会被删除。") },
            confirmButton = {
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = colors.danger),
                    onClick = {
                        scope.launch {
                            repo.deletePlaylist(activePlaylistId)
                            showDeleteConfirm = false
                            onBack()
                        }
                    }
                ) { Text("确认删除") }
            },
            dismissButton = { TextButton(onClick = { showDeleteConfirm = false }) { Text("取消") } }
        )
    }
}

private data class CollectionActionTile(
    val label: String,
    val icon: ImageVector,
    val tint: Color,
    val bg: Color,
    val onClick: () -> Unit
)

/**
 * Web-inspired Playlist / Collection Action Sheet (modeled on frontend/components/common/PlaylistContextMenu.tsx):
 * Atmospheric blurred cover header + 4-column pastel rounded-20dp icon tile grid + soft rounded Close button.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CollectionActionSheet(
    title: String,
    subtitle: String,
    coverUrl: String?,
    heroGradient: Brush,
    isPlaylist: Boolean,
    hasSongs: Boolean,
    onDismiss: () -> Unit,
    onPlayAll: () -> Unit,
    onPlayNextAll: () -> Unit,
    onAddToQueueAll: () -> Unit,
    onRefresh: () -> Unit,
    onEditPlaylist: (() -> Unit)?,
    onDeletePlaylist: (() -> Unit)?
) {
    val colors = LocalMuseColors.current

    val tiles = buildList {
        if (hasSongs) {
            add(CollectionActionTile("播放全部", Icons.Rounded.PlayArrow, Color(0xFF2563EB), Color(0x222563EB), onPlayAll))
            add(CollectionActionTile("下一首播放", Icons.Rounded.QueuePlayNext, Color(0xFF6366F1), Color(0x226366F1), onPlayNextAll))
            add(CollectionActionTile("添加到队尾", Icons.AutoMirrored.Rounded.PlaylistAdd, Color(0xFF8B5CF6), Color(0x228B5CF6), onAddToQueueAll))
        }
        add(CollectionActionTile("刷新列表", Icons.Rounded.Refresh, Color(0xFF10B981), Color(0x2210B981), onRefresh))
        if (isPlaylist && onEditPlaylist != null) {
            add(CollectionActionTile("编辑歌单", Icons.Rounded.Edit, Color(0xFF0891B2), Color(0x220891B2), onEditPlaylist))
        }
        if (isPlaylist && onDeletePlaylist != null) {
            add(CollectionActionTile("删除歌单", Icons.Rounded.DeleteOutline, Color(0xFFEF4444), Color(0x22EF4444), onDeletePlaylist))
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.surface,
        contentColor = colors.textPrimary,
        dragHandle = null,
        shape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
        ) {
            // Atmospheric Blurred Cover Header (matching web PlaylistContextMenu!)
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(132.dp)
            ) {
                if (!coverUrl.isNullOrBlank()) {
                    MuseArtwork(
                        url = coverUrl,
                        seed = "sheet_bg:$title",
                        contentDescription = null,
                        modifier = Modifier
                            .fillMaxSize()
                            .alpha(if (colors.isDark) 0.35f else 0.42f)
                            .blur(26.dp)
                    )
                } else {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(heroGradient)
                            .alpha(if (colors.isDark) 0.32f else 0.28f)
                    )
                }
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                listOf(
                                    colors.surface.copy(alpha = 0.25f),
                                    colors.surface.copy(alpha = 0.78f),
                                    colors.surface
                                )
                            )
                        )
                )

                // Soft drag handle pill
                Box(
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = 12.dp)
                        .width(40.dp)
                        .height(5.dp)
                        .clip(CircleShape)
                        .background(colors.textMuted.copy(alpha = 0.32f))
                )

                Row(
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .fillMaxWidth()
                        .padding(horizontal = 22.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(72.dp)
                            .shadow(12.dp, RoundedCornerShape(20.dp), ambientColor = Color(0x330F172A))
                            .clip(RoundedCornerShape(20.dp))
                            .background(heroGradient),
                        contentAlignment = Alignment.Center
                    ) {
                        if (!coverUrl.isNullOrBlank()) {
                            MuseArtwork(
                                url = coverUrl,
                                seed = "sheet_thumb:$title",
                                contentDescription = title,
                                modifier = Modifier.fillMaxSize()
                            )
                        } else {
                            Icon(Icons.Rounded.MusicNote, contentDescription = null, tint = Color.White, modifier = Modifier.size(32.dp))
                        }
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = title,
                            style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Black),
                            color = colors.textPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = subtitle,
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }

            // 4-Column Pastel Rounded-20dp Icon Tile Grid
            LazyVerticalGrid(
                columns = GridCells.Fixed(4),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
                contentPadding = PaddingValues(horizontal = 18.dp, vertical = 12.dp),
                modifier = Modifier.heightIn(max = 260.dp)
            ) {
                items(tiles) { tile ->
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        modifier = Modifier
                            .clip(RoundedCornerShape(18.dp))
                            .clickable(onClick = tile.onClick)
                            .padding(vertical = 6.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(54.dp)
                                .clip(RoundedCornerShape(20.dp))
                                .background(tile.bg),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(tile.icon, contentDescription = tile.label, tint = tile.tint, modifier = Modifier.size(25.dp))
                        }
                        Spacer(Modifier.height(7.dp))
                        Text(
                            text = tile.label,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold,
                            color = colors.textPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }

            // Soft Rounded Close Button
            HorizontalDivider(color = colors.borderSubtle)
            Box(modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp)) {
                Surface(
                    onClick = onDismiss,
                    shape = RoundedCornerShape(18.dp),
                    color = colors.chipBackground,
                    border = BorderStroke(1.dp, colors.borderSubtle),
                    modifier = Modifier.fillMaxWidth().height(48.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text("关闭", fontWeight = FontWeight.Bold, fontSize = 14.sp, color = colors.textSecondary)
                    }
                }
            }
        }
    }
}

/**
 * Web-inspired Polished Edit Playlist Sheet (modeled on frontend/components/PlaylistEditModal.tsx):
 * Supports editing name/description AND picking any track cover from the playlist (or resetting to auto cover).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun EditPlaylistSheet(
    initialName: String,
    initialDescription: String,
    currentCoverUrl: String?,
    songs: List<Song>,
    coverResolver: (String?) -> String?,
    onDismiss: () -> Unit,
    onSave: (name: String, description: String, coverSource: String?, coverSongId: String?) -> Unit
) {
    val colors = LocalMuseColors.current
    var name by remember { mutableStateOf(initialName) }
    var desc by remember { mutableStateOf(if (initialDescription.endsWith("首曲目")) "" else initialDescription) }
    var pickerOpen by remember { mutableStateOf(false) }
    var selectedCoverSource by remember { mutableStateOf<String?>(null) } // null=keep, "song", "auto"
    var selectedSongId by remember { mutableStateOf<String?>(null) }

    val coverSongs = remember(songs) { songs.filter { !it.coverUrl.isNullOrBlank() } }
    val previewCoverUrl = remember(selectedCoverSource, selectedSongId, currentCoverUrl, coverSongs) {
        when (selectedCoverSource) {
            "song" -> coverSongs.firstOrNull { it.id == selectedSongId }?.let { coverResolver(it.coverUrl) } ?: currentCoverUrl
            "auto" -> coverSongs.firstOrNull()?.let { coverResolver(it.coverUrl) }
            else -> currentCoverUrl
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.surface,
        contentColor = colors.textPrimary,
        shape = RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 22.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // Header
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(RoundedCornerShape(15.dp))
                        .background(Color(0x1E2563EB)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Rounded.Edit, contentDescription = null, tint = Color(0xFF2563EB), modifier = Modifier.size(21.dp))
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text("编辑歌单", style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Black), color = colors.textPrimary)
                    Text("给喜欢的旋律，一个新的模样", style = MaterialTheme.typography.bodySmall, color = colors.textMuted)
                }
            }

            // Cover Preview & Song Cover Picker Trigger
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(82.dp)
                        .shadow(8.dp, RoundedCornerShape(20.dp))
                        .clip(RoundedCornerShape(20.dp))
                        .background(MuseGradients.Playlists),
                    contentAlignment = Alignment.Center
                ) {
                    MuseArtwork(
                        url = previewCoverUrl,
                        seed = "edit_pl:$initialName",
                        contentDescription = null,
                        modifier = Modifier.fillMaxSize()
                    )
                }
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        text = when (selectedCoverSource) {
                            "song" -> "已选歌曲封面"
                            "auto" -> "已恢复自动封面"
                            else -> "当前歌单封面"
                        },
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = colors.textSecondary
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilledTonalButton(
                            onClick = { pickerOpen = !pickerOpen },
                            enabled = coverSongs.isNotEmpty(),
                            shape = RoundedCornerShape(12.dp),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                        ) {
                            Icon(Icons.Rounded.Image, contentDescription = null, modifier = Modifier.size(15.dp))
                            Spacer(Modifier.width(5.dp))
                            Text("从歌单选取", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                        if (selectedCoverSource != null) {
                            TextButton(onClick = { selectedCoverSource = null; selectedSongId = null }) {
                                Text("撤销", fontSize = 12.sp)
                            }
                        } else {
                            TextButton(onClick = { selectedCoverSource = "auto"; selectedSongId = null }) {
                                Text("自动", fontSize = 12.sp)
                            }
                        }
                    }
                }
            }

            // Expandable Song Cover Picker
            if (pickerOpen && coverSongs.isNotEmpty()) {
                Surface(
                    shape = RoundedCornerShape(18.dp),
                    color = colors.chipBackground,
                    border = BorderStroke(1.dp, colors.borderSubtle),
                    modifier = Modifier.fillMaxWidth().heightIn(max = 170.dp)
                ) {
                    LazyColumn(
                        contentPadding = PaddingValues(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        items(coverSongs, key = { "cov_${it.id}" }) { s ->
                            val isSel = selectedCoverSource == "song" && selectedSongId == s.id
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(if (isSel) colors.accentSoft else Color.Transparent)
                                    .clickable {
                                        selectedCoverSource = "song"
                                        selectedSongId = s.id
                                    }
                                    .padding(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                MuseArtwork(
                                    url = coverResolver(s.coverUrl),
                                    seed = "cov_t:${s.id}",
                                    contentDescription = s.displayTitle,
                                    modifier = Modifier.size(38.dp).clip(RoundedCornerShape(9.dp))
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(s.displayTitle, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, color = colors.textPrimary)
                                    Text(s.displayArtist, fontSize = 11.sp, color = colors.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                                if (isSel) {
                                    Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = colors.accent, modifier = Modifier.size(18.dp))
                                }
                            }
                        }
                    }
                }
            }

            // Name & Description Inputs
            OutlinedTextField(
                value = name,
                onValueChange = { if (it.length <= 100) name = it },
                label = { Text("歌单名称 (${name.length}/100)") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = desc,
                onValueChange = { if (it.length <= 255) desc = it },
                label = { Text("歌单描述（可选 ${desc.length}/255）") },
                placeholder = { Text("写下这张歌单的小小心情…") },
                maxLines = 3,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth()
            )

            // Action Buttons
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 14.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                OutlinedButton(
                    onClick = onDismiss,
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.weight(1f).height(48.dp)
                ) {
                    Text("取消", fontWeight = FontWeight.SemiBold)
                }
                Button(
                    onClick = { onSave(name.trim(), desc.trim(), selectedCoverSource, selectedSongId) },
                    enabled = name.isNotBlank(),
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.weight(1.4f).height(48.dp)
                ) {
                    Text("保存更改", fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}
