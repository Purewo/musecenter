package com.musecenter.android.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.data.model.*
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.player.PlaybackUiState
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

    if (layout.useSplitCollectionDetail) {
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

                                Box {
                                    FilledTonalIconButton(onClick = { showMoreMenu = true }, modifier = Modifier.size(40.dp)) {
                                        Icon(Icons.Rounded.MoreHoriz, contentDescription = "更多", modifier = Modifier.size(19.dp))
                                    }
                                    DropdownMenu(expanded = showMoreMenu, onDismissRequest = { showMoreMenu = false }) {
                                        DropdownMenuItem(
                                            text = { Text("下一首播放全部") },
                                            leadingIcon = { Icon(Icons.Rounded.QueuePlayNext, contentDescription = null) },
                                            onClick = { showMoreMenu = false; onEnqueueNextAll(displayedSongs) }
                                        )
                                        DropdownMenuItem(
                                            text = { Text("全部加入播放队列") },
                                            leadingIcon = { Icon(Icons.AutoMirrored.Rounded.PlaylistAdd, contentDescription = null) },
                                            onClick = { showMoreMenu = false; onAddAllToQueue(displayedSongs) }
                                        )
                                        DropdownMenuItem(
                                            text = { Text("刷新列表") },
                                            leadingIcon = { Icon(Icons.Rounded.Refresh, contentDescription = null) },
                                            onClick = { showMoreMenu = false; load(1, false) }
                                        )
                                        if (activePlaylistId != null) {
                                            HorizontalDivider()
                                            DropdownMenuItem(
                                                text = { Text("编辑歌单信息") },
                                                leadingIcon = { Icon(Icons.Rounded.Edit, contentDescription = null) },
                                                onClick = { showMoreMenu = false; showEditPlaylist = true }
                                            )
                                            DropdownMenuItem(
                                                text = { Text("删除歌单", color = colors.danger) },
                                                leadingIcon = { Icon(Icons.Rounded.DeleteOutline, contentDescription = null, tint = colors.danger) },
                                                onClick = { showMoreMenu = false; showDeleteConfirm = true }
                                            )
                                        }
                                    }
                                }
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

                    Box {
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
                        DropdownMenu(expanded = showMoreMenu, onDismissRequest = { showMoreMenu = false }) {
                            DropdownMenuItem(
                                text = { Text("下一首播放全部") },
                                leadingIcon = { Icon(Icons.Rounded.QueuePlayNext, contentDescription = null) },
                                onClick = {
                                    showMoreMenu = false
                                    onEnqueueNextAll(displayedSongs)
                                }
                            )
                            DropdownMenuItem(
                                text = { Text("全部加入播放队列") },
                                leadingIcon = { Icon(Icons.AutoMirrored.Rounded.PlaylistAdd, contentDescription = null) },
                                onClick = {
                                    showMoreMenu = false
                                    onAddAllToQueue(displayedSongs)
                                }
                            )
                            DropdownMenuItem(
                                text = { Text("刷新列表") },
                                leadingIcon = { Icon(Icons.Rounded.Refresh, contentDescription = null) },
                                onClick = {
                                    showMoreMenu = false
                                    load(1, false)
                                }
                            )
                            if (activePlaylistId != null) {
                                HorizontalDivider()
                                DropdownMenuItem(
                                    text = { Text("编辑歌单信息") },
                                    leadingIcon = { Icon(Icons.Rounded.Edit, contentDescription = null) },
                                    onClick = {
                                        showMoreMenu = false
                                        showEditPlaylist = true
                                    }
                                )
                                DropdownMenuItem(
                                    text = { Text("删除歌单", color = colors.danger) },
                                    leadingIcon = { Icon(Icons.Rounded.DeleteOutline, contentDescription = null, tint = colors.danger) },
                                    onClick = {
                                        showMoreMenu = false
                                        showDeleteConfirm = true
                                    }
                                )
                            }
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
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Button(
                        onClick = { if (displayedSongs.isNotEmpty()) onPlayAll(displayedSongs) },
                        enabled = displayedSongs.isNotEmpty(),
                        shape = CircleShape,
                        contentPadding = PaddingValues(horizontal = 22.dp, vertical = 12.dp)
                    ) {
                        Icon(Icons.Rounded.PlayArrow, contentDescription = null, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("播放全部 (${displayedSongs.size})", fontWeight = FontWeight.Bold)
                    }

                    Spacer(Modifier.weight(1f))

                    FilledTonalIconButton(onClick = { showSearch = !showSearch }) {
                        Icon(Icons.Rounded.Search, contentDescription = "筛选")
                    }

                    Box {
                        FilledTonalIconButton(onClick = { showSortMenu = true }) {
                            Icon(Icons.AutoMirrored.Rounded.Sort, contentDescription = "排序")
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

    // Edit Playlist Dialog
    if (showEditPlaylist && activePlaylistId != null) {
        var editName by remember { mutableStateOf(title) }
        var editDesc by remember { mutableStateOf(subtitle) }
        AlertDialog(
            onDismissRequest = { showEditPlaylist = false },
            title = { Text("编辑歌单", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(value = editName, onValueChange = { editName = it }, label = { Text("歌单名称") }, singleLine = true)
                    OutlinedTextField(value = editDesc, onValueChange = { editDesc = it }, label = { Text("歌单简介") }, maxLines = 3)
                }
            },
            confirmButton = {
                Button(onClick = {
                    scope.launch {
                        runCatching { repo.api.updatePlaylist(activePlaylistId, name = editName, description = editDesc) }
                            .onSuccess { updated ->
                                title = updated.name
                                subtitle = updated.description
                                repo.refreshPlaylists()
                                repo.emitToast("歌单已更新", ToastStyle.SUCCESS)
                            }
                            .onFailure { repo.emitToast(it.message ?: "更新失败", ToastStyle.ERROR) }
                        showEditPlaylist = false
                    }
                }) { Text("保存") }
            },
            dismissButton = { TextButton(onClick = { showEditPlaylist = false }) { Text("取消") } }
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
