package com.musecenter.android.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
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
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private enum class SearchTab(val label: String) {
    ALL("全部"),
    SONGS("单曲"),
    ARTISTS("歌手"),
    ALBUMS("专辑"),
    PLAYLISTS("歌单")
}

/**
 * Unified Search Screen:
 * - Live dropdown search suggestions while typing
 * - Instant local library results first
 * - Seamless background Kugou online results appended below in identical SongListRow style
 *   (tap to play via Kugou direct link; tap "..." for unified menu with "转存到云盘")
 */
@Composable
fun SearchScreen(
    repo: MuseRepository,
    playback: PlaybackUiState,
    onBack: () -> Unit,
    onPlaySong: (Song, List<Song>) -> Unit,
    onToggleFavorite: (Song) -> Unit,
    onOpenSongActions: (Song) -> Unit,
    onOpenPlaylist: (String, String) -> Unit
) {
    val colors = LocalMuseColors.current
    val layout = LocalAdaptiveLayout.current
    val scope = rememberCoroutineScope()
    val user by repo.currentUser.collectAsStateWithLifecycle()
    val favIds by repo.favoriteIds.collectAsStateWithLifecycle()
    val downloadTasks by repo.downloads.tasks.collectAsStateWithLifecycle()

    var query by remember { mutableStateOf("") }
    var submittedQuery by remember { mutableStateOf("") }
    var artistFilter by remember { mutableStateOf<String?>(null) }
    var activeTab by remember { mutableStateOf(SearchTab.ALL) }

    var suggestions by remember { mutableStateOf<List<SearchSuggestion>>(emptyList()) }
    var history by remember { mutableStateOf<List<String>>(emptyList()) }
    var hotItems by remember { mutableStateOf<List<HotSearchItem>>(emptyList()) }
    var results by remember { mutableStateOf<SearchResponse?>(null) }
    var kugouSongs by remember { mutableStateOf<List<Song>>(emptyList()) }
    var isSearchingLocal by remember { mutableStateOf(false) }
    var isSearchingKugou by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        repo.songUpdated.collect { updated ->
            results = results?.let { r ->
                r.copy(songs = r.songs.map { if (it.id == updated.id) updated else it })
            }
        }
    }

    LaunchedEffect(Unit) {
        hotItems = runCatching { repo.api.getHotSearch() }.getOrDefault(emptyList())
        if (user != null) {
            history = runCatching { repo.api.getSearchHistory() }.getOrDefault(emptyList())
        }
    }

    // Live suggestions below search input (matching web UX)
    LaunchedEffect(query) {
        if (query.isBlank() || query == submittedQuery) {
            suggestions = emptyList()
            return@LaunchedEffect
        }
        delay(220L)
        suggestions = runCatching { repo.api.getSearchSuggestions(query) }.getOrDefault(emptyList())
    }

    fun executeSearch(q: String, artist: String? = null) {
        val trimmed = q.trim()
        if (trimmed.isEmpty()) return
        query = trimmed
        submittedQuery = trimmed
        artistFilter = artist
        suggestions = emptyList()
        kugouSongs = emptyList()

        // 1. Fast local library search
        scope.launch {
            isSearchingLocal = true
            runCatching { repo.api.search(trimmed, artist = artist, page = 1, pageSize = 40) }
                .onSuccess { results = it }
                .onFailure { repo.emitToast(it.message ?: "搜索失败", ToastStyle.ERROR) }
            isSearchingLocal = false
            if (user != null) {
                runCatching { repo.api.addSearchHistory(trimmed) }.onSuccess { history = it }
            }
        }

        // 2. Seamless background Kugou online search (automatically appended below!)
        scope.launch {
            isSearchingKugou = true
            val onlineQuery = if (!artist.isNullOrBlank() && artist != trimmed) "$trimmed $artist" else trimmed
            val list = runCatching { repo.api.searchKugou(onlineQuery, page = 1, pageSize = 20).list }
                .getOrDefault(emptyList())
                .map { it.toSong() }
            if (submittedQuery == trimmed) {
                kugouSongs = list
            }
            isSearchingKugou = false
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding()
    ) {
        // Unified Search Input Bar (clean full-width frosted pill, matching library search style)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedTextField(
                value = query,
                onValueChange = {
                    query = it
                    if (it.isBlank()) {
                        submittedQuery = ""
                        artistFilter = null
                        results = null
                        kugouSongs = emptyList()
                    }
                },
                placeholder = { Text("搜索歌曲、歌手、专辑...", fontSize = 14.sp, color = colors.textMuted) },
                leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null, tint = colors.textMuted) },
                trailingIcon = {
                    if (query.isNotEmpty()) {
                        IconButton(onClick = {
                            query = ""
                            submittedQuery = ""
                            artistFilter = null
                            results = null
                            kugouSongs = emptyList()
                            suggestions = emptyList()
                        }) {
                            Icon(Icons.Rounded.Close, contentDescription = "清空", tint = colors.textMuted)
                        }
                    }
                },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { executeSearch(query) }),
                shape = RoundedCornerShape(18.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = colors.surface,
                    unfocusedContainerColor = colors.surface,
                    focusedBorderColor = colors.borderSubtle,
                    unfocusedBorderColor = colors.borderSubtle,
                    focusedTextColor = colors.textPrimary,
                    unfocusedTextColor = colors.textPrimary,
                    cursorColor = colors.accent
                ),
                modifier = Modifier.fillMaxWidth()
            )
        }

        if (artistFilter != null) {
            Row(
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                InputChip(
                    selected = true,
                    onClick = { executeSearch(submittedQuery, artist = null) },
                    label = { Text("歌手筛选：$artistFilter") },
                    trailingIcon = { Icon(Icons.Rounded.Close, contentDescription = null, modifier = Modifier.size(16.dp)) }
                )
            }
        }

        when {
            // Live dropdown search suggestions while typing (always visible below search bar, matching web UX)
            query.isNotBlank() && submittedQuery != query -> {
                val trimmed = query.trim()
                LazyColumn(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 6.dp)) {
                    item {
                        Surface(
                            shape = RoundedCornerShape(22.dp),
                            color = colors.surface,
                            border = BorderStroke(1.dp, colors.borderSubtle),
                            shadowElevation = 4.dp,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(vertical = 6.dp)) {
                                // Instant direct search row (works even for songs not in local library yet)
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable { executeSearch(trimmed) }
                                        .padding(horizontal = 14.dp, vertical = 12.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Search,
                                        contentDescription = null,
                                        tint = colors.accent,
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Text(
                                        text = "搜索「$trimmed」",
                                        color = colors.accent,
                                        fontWeight = FontWeight.SemiBold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f)
                                    )
                                    Text("曲库 + 酷狗", fontSize = 11.sp, color = colors.textMuted)
                                }
                                if (suggestions.isNotEmpty()) {
                                    HorizontalDivider(color = colors.borderSubtle, modifier = Modifier.padding(horizontal = 14.dp))
                                    suggestions.forEach { sug ->
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clickable { executeSearch(sug.query, artist = sug.artist) }
                                                .padding(horizontal = 14.dp, vertical = 11.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                                        ) {
                                            Icon(
                                                imageVector = if (sug.type == "artist") Icons.Rounded.Person else Icons.Rounded.MusicNote,
                                                contentDescription = null,
                                                tint = colors.textSecondary,
                                                modifier = Modifier.size(18.dp)
                                            )
                                            Text(
                                                text = sug.label,
                                                color = colors.textPrimary,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                                modifier = Modifier.weight(1f)
                                            )
                                            Text(
                                                text = if (sug.type == "artist") "曲库歌手" else "曲库建议",
                                                fontSize = 11.sp,
                                                color = colors.textMuted
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            isSearchingLocal && results == null -> {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = colors.accent)
                }
            }
            submittedQuery.isNotBlank() && results != null -> {
                val res = results!!
                // Jelly Pill Tabs
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 20.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(SearchTab.entries) { tab ->
                        val selected = tab == activeTab
                        Box(
                            modifier = Modifier
                                .clip(CircleShape)
                                .background(if (selected) MuseGradients.RoseActive else Brush.horizontalGradient(listOf(colors.surface, colors.surface)))
                                .clickable { activeTab = tab }
                                .padding(horizontal = 18.dp, vertical = 8.dp)
                        ) {
                            Text(
                                text = tab.label,
                                color = if (selected) Color.White else colors.textSecondary,
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                fontSize = 13.sp
                            )
                        }
                    }
                }

                LazyColumn(
                    contentPadding = PaddingValues(top = 6.dp, bottom = layout.bottomContentPadding),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (activeTab == SearchTab.ALL) {
                        // Top Best Match Highlight Card (local library first, else first online match)
                        val best = res.songs.firstOrNull() ?: kugouSongs.firstOrNull()
                        best?.let { match ->
                            item {
                                Surface(
                                    shape = RoundedCornerShape(24.dp),
                                    color = colors.surface,
                                    border = BorderStroke(1.dp, colors.borderSubtle),
                                    shadowElevation = 6.dp,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 20.dp)
                                        .clickable {
                                            val queue = if (match.isKugouOnline) kugouSongs else res.songs
                                            onPlaySong(match, queue)
                                        }
                                ) {
                                    Row(
                                        modifier = Modifier.padding(14.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(14.dp)
                                    ) {
                                        MuseArtwork(
                                            url = repo.api.resolveUrl(match.coverUrl),
                                            seed = "${match.id}:${match.title}",
                                            contentDescription = match.displayTitle,
                                            modifier = Modifier.size(64.dp).clip(RoundedCornerShape(18.dp))
                                        )
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = if (match.isKugouOnline) "最佳匹配 · 在线直链" else "最佳匹配 · 曲库已有",
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = colors.accent
                                            )
                                            Text(match.displayTitle, style = MaterialTheme.typography.titleMedium, color = colors.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text("${match.displayArtist} · ${match.displayAlbum}", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        }
                                        Icon(Icons.Rounded.PlayCircleFilled, contentDescription = "播放", tint = colors.accent, modifier = Modifier.size(40.dp))
                                    }
                                }
                            }
                        }

                        if (res.artists.isNotEmpty()) {
                            item {
                                Text("歌手", style = MaterialTheme.typography.titleMedium, color = colors.textPrimary, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp))
                                LazyRow(contentPadding = PaddingValues(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    items(res.artists) { artist ->
                                        Surface(
                                            onClick = { executeSearch(artist.name, artist = artist.name) },
                                            shape = RoundedCornerShape(20.dp),
                                            color = colors.surface,
                                            border = BorderStroke(1.dp, colors.borderSubtle)
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                                            ) {
                                                MuseArtwork(
                                                    url = repo.api.resolveUrl(artist.coverUrl),
                                                    seed = "s_art:${artist.name}",
                                                    contentDescription = artist.name,
                                                    modifier = Modifier.size(42.dp).clip(CircleShape)
                                                )
                                                Column {
                                                    Text(artist.name, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = colors.textPrimary)
                                                    Text("${artist.songCount} 首", fontSize = 11.sp, color = colors.textSecondary)
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        if (res.albums.isNotEmpty()) {
                            item {
                                Text("专辑", style = MaterialTheme.typography.titleMedium, color = colors.textPrimary, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp))
                                LazyRow(contentPadding = PaddingValues(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    items(res.albums) { alb ->
                                        Surface(
                                            onClick = { executeSearch(alb.name) },
                                            shape = RoundedCornerShape(20.dp),
                                            color = colors.surface,
                                            border = BorderStroke(1.dp, colors.borderSubtle),
                                            modifier = Modifier.width(142.dp)
                                        ) {
                                            Column(modifier = Modifier.padding(10.dp)) {
                                                MuseArtwork(
                                                    url = repo.api.resolveUrl(alb.coverUrl),
                                                    seed = "s_alb:${alb.name}",
                                                    contentDescription = alb.name,
                                                    modifier = Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(14.dp))
                                                )
                                                Spacer(Modifier.height(6.dp))
                                                Text(alb.name, fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, color = colors.textPrimary)
                                                Text("${alb.songCount} 首", fontSize = 11.sp, color = colors.textSecondary)
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Local Library Songs Section
                    if (activeTab == SearchTab.ALL || activeTab == SearchTab.SONGS) {
                        if (res.songs.isNotEmpty()) {
                            item {
                                Text(
                                    text = "我的曲库 (${res.songs.size})",
                                    style = MaterialTheme.typography.titleMedium,
                                    color = colors.textPrimary,
                                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp)
                                )
                            }
                            items(res.songs, key = { "sr_${it.id}" }) { song ->
                                SongListRow(
                                    song = song,
                                    coverFullUrl = repo.api.resolveUrl(song.coverUrl),
                                    isCurrent = playback.currentSong?.id == song.id,
                                    isPlaying = playback.isPlaying,
                                    isFavorite = song.id in favIds,
                                    isDownloaded = downloadTasks[song.id]?.localPath != null,
                                    onClick = { onPlaySong(song, res.songs) },
                                    onToggleFavorite = { onToggleFavorite(song) },
                                    onMoreClick = { onOpenSongActions(song) }
                                )
                            }
                        }

                        // Seamless Background Kugou Online Section (identical SongListRow style!)
                        item {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 20.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text(
                                        text = "酷狗在线",
                                        style = MaterialTheme.typography.titleMedium,
                                        color = colors.textPrimary
                                    )
                                    Text(
                                        text = "直链试听 · 点 ⋯ 转存云盘",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = colors.textMuted
                                    )
                                }
                                if (isSearchingKugou) {
                                    CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.size(16.dp), color = colors.accent)
                                }
                            }
                        }

                        if (kugouSongs.isNotEmpty()) {
                            items(kugouSongs, key = { "kg_${it.id}_${it.kugouAlbumId}" }) { kgSong ->
                                SongListRow(
                                    song = kgSong,
                                    coverFullUrl = kgSong.coverUrl,
                                    isCurrent = playback.currentSong?.id == kgSong.id,
                                    isPlaying = playback.isPlaying,
                                    isFavorite = false,
                                    isDownloaded = false,
                                    onClick = { onPlaySong(kgSong, kugouSongs) },
                                    onToggleFavorite = {
                                        repo.emitToast("请先点右侧 ⋯ 转存到云盘后再收藏", ToastStyle.INFO)
                                    },
                                    onMoreClick = { onOpenSongActions(kgSong) }
                                )
                            }
                        } else if (!isSearchingKugou) {
                            item {
                                Text(
                                    text = "暂未搜到更多在线曲目",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = colors.textMuted,
                                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }

                    if (activeTab == SearchTab.ARTISTS) {
                        items(res.artists) { artist ->
                            ListItem(
                                headlineContent = { Text(artist.name, fontWeight = FontWeight.Bold) },
                                supportingContent = { Text("${artist.songCount} 首曲目") },
                                leadingContent = {
                                    MuseArtwork(
                                        url = repo.api.resolveUrl(artist.coverUrl),
                                        seed = "s_art:${artist.name}",
                                        contentDescription = artist.name,
                                        modifier = Modifier.size(48.dp).clip(CircleShape)
                                    )
                                },
                                modifier = Modifier.clickable { executeSearch(artist.name, artist = artist.name) }
                            )
                        }
                    }

                    if (activeTab == SearchTab.ALBUMS) {
                        items(res.albums) { alb ->
                            ListItem(
                                headlineContent = { Text(alb.name, fontWeight = FontWeight.Bold) },
                                supportingContent = { Text("${alb.artist} · ${alb.songCount} 首") },
                                leadingContent = {
                                    MuseArtwork(
                                        url = repo.api.resolveUrl(alb.coverUrl),
                                        seed = "s_alb:${alb.name}",
                                        contentDescription = alb.name,
                                        modifier = Modifier.size(48.dp).clip(RoundedCornerShape(12.dp))
                                    )
                                },
                                modifier = Modifier.clickable { executeSearch(alb.name) }
                            )
                        }
                    }

                    if (activeTab == SearchTab.PLAYLISTS) {
                        items(res.playlists) { pl ->
                            ListItem(
                                headlineContent = { Text(pl.name, fontWeight = FontWeight.Bold) },
                                supportingContent = { Text("${pl.trackCount} 首曲目") },
                                leadingContent = {
                                    MuseArtwork(
                                        url = repo.api.resolveUrl(pl.coverUrl),
                                        seed = "s_pl:${pl.id}",
                                        contentDescription = pl.name,
                                        modifier = Modifier.size(48.dp).clip(RoundedCornerShape(12.dp))
                                    )
                                },
                                modifier = Modifier.clickable { onOpenPlaylist(pl.id, pl.name) }
                            )
                        }
                    }
                }
            }
            else -> {
                // Default Discovery State: Account Search History + Hot Searches
                LazyColumn(
                    contentPadding = PaddingValues(
                        start = layout.horizontalPadding,
                        end = layout.horizontalPadding,
                        top = 12.dp,
                        bottom = layout.bottomContentPadding
                    ),
                    verticalArrangement = Arrangement.spacedBy(20.dp)
                ) {
                    if (history.isNotEmpty()) {
                        item {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("搜索历史", style = MaterialTheme.typography.titleMedium, color = colors.textPrimary)
                                TextButton(onClick = {
                                    scope.launch {
                                        runCatching { repo.api.clearSearchHistory() }
                                        history = emptyList()
                                    }
                                }) {
                                    Text("清空", color = colors.textMuted, fontSize = 12.sp)
                                }
                            }
                            Spacer(Modifier.height(6.dp))
                            @OptIn(ExperimentalLayoutApi::class)
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                history.forEach { kw ->
                                    AssistChip(
                                        onClick = { executeSearch(kw) },
                                        label = { Text(kw) }
                                    )
                                }
                            }
                        }
                    }

                    if (hotItems.isNotEmpty()) {
                        item {
                            Text("探索灵感", style = MaterialTheme.typography.titleMedium, color = colors.textPrimary)
                            Spacer(Modifier.height(10.dp))
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                hotItems.forEach { item ->
                                    Surface(
                                        onClick = { executeSearch(item.keyword) },
                                        shape = RoundedCornerShape(16.dp),
                                        color = colors.surface,
                                        border = BorderStroke(1.dp, colors.borderSubtle)
                                    ) {
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(horizontal = 14.dp, vertical = 12.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                                        ) {
                                            Text(
                                                text = item.rank.toString(),
                                                fontWeight = FontWeight.Black,
                                                color = if (item.rank <= 3) colors.love else colors.textMuted,
                                                modifier = Modifier.width(20.dp)
                                            )
                                            Text(item.keyword, color = colors.textPrimary, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                                            item.badge?.let { badge ->
                                                Box(
                                                    modifier = Modifier
                                                        .clip(CircleShape)
                                                        .background(if (badge == "hot") Color(0x26EF4444) else Color(0x262563EB))
                                                        .padding(horizontal = 8.dp, vertical = 2.dp)
                                                ) {
                                                    Text(
                                                        text = badge.uppercase(),
                                                        fontSize = 10.sp,
                                                        fontWeight = FontWeight.Bold,
                                                        color = if (badge == "hot") colors.danger else colors.accent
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
