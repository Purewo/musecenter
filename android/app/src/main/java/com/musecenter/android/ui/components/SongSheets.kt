package com.musecenter.android.ui.components

import android.content.Intent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.PlaylistAdd
import androidx.compose.material.icons.automirrored.rounded.PlaylistPlay
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.data.model.*
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.ui.theme.LocalMuseColors
import kotlinx.coroutines.launch

private data class SongActionItem(
    val label: String,
    val icon: ImageVector,
    val tint: Color,
    val bg: Color,
    val onClick: () -> Unit
)

/**
 * Properly themed Song Action Bottom Sheet (solves legacy web dark-on-dark unreadable menu bug!).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SongActionBottomSheet(
    song: Song,
    playlistId: String?,
    repo: MuseRepository,
    isFavorite: Boolean,
    isDownloaded: Boolean,
    onDismiss: () -> Unit,
    onPlayNow: () -> Unit,
    onPlayNext: () -> Unit,
    onAddToQueue: () -> Unit,
    onToggleFavorite: () -> Unit,
    onOpenAccompaniment: () -> Unit,
    onOpenSleepTimer: (() -> Unit)? = null,
    onRemoveFromPlaylist: (() -> Unit)?,
    onSongMetadataUpdated: (Song) -> Unit,
    onLyricsUpdated: () -> Unit
) {
    val colors = LocalMuseColors.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val user by repo.currentUser.collectAsStateWithLifecycle()
    val isAdmin = user?.isAdmin == true

    var showAddToPlaylist by remember { mutableStateOf(false) }
    var showSongInfo by remember { mutableStateOf(false) }
    var showMetadataEditor by remember { mutableStateOf(false) }
    var showLyricsEditor by remember { mutableStateOf(false) }
    var showKugouTransferDialog by remember { mutableStateOf(false) }

    val actions = buildList {
        add(SongActionItem("立即播放", Icons.Rounded.PlayArrow, Color(0xFFEC4899), Color(0x24EC4899)) { onPlayNow(); onDismiss() })
        add(SongActionItem("下一首播放", Icons.Rounded.QueuePlayNext, Color(0xFF8B5CF6), Color(0x248B5CF6)) { onPlayNext(); onDismiss() })
        add(SongActionItem("加入队列", Icons.AutoMirrored.Rounded.PlaylistPlay, Color(0xFF0EA5E9), Color(0x240EA5E9)) { onAddToQueue(); onDismiss() })
        add(SongActionItem("伴奏模式", Icons.Rounded.MicExternalOn, Color(0xFF38BDF8), Color(0x2438BDF8)) { onOpenAccompaniment(); onDismiss() })
        if (onOpenSleepTimer != null) {
            add(SongActionItem("睡眠定时", Icons.Rounded.Bedtime, Color(0xFF60A5FA), Color(0x2460A5FA)) { onOpenSleepTimer(); onDismiss() })
        }
        if (song.isKugouOnline) {
            add(SongActionItem("转存到云盘", Icons.Rounded.CloudUpload, Color(0xFF2563EB), Color(0x242563EB)) {
                if (!isAdmin) {
                    repo.emitToast("需要管理员账号才能转存到云盘", ToastStyle.WARNING)
                } else {
                    showKugouTransferDialog = true
                }
            })
            add(SongActionItem("歌曲信息", Icons.Rounded.Info, Color(0xFF64748B), Color(0x2464748B)) { showSongInfo = true })
        } else {
            add(SongActionItem("加入歌单", Icons.AutoMirrored.Rounded.PlaylistAdd, Color(0xFF2563EB), Color(0x242563EB)) { showAddToPlaylist = true })
            add(
                SongActionItem(
                    label = if (isFavorite) "取消喜欢" else "喜欢",
                    icon = if (isFavorite) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                    tint = Color(0xFFF43F5E),
                    bg = Color(0x24F43F5E)
                ) { onToggleFavorite(); onDismiss() }
            )
            add(
                SongActionItem(
                    label = if (isDownloaded) "删除离线" else "离线下载",
                    icon = if (isDownloaded) Icons.Rounded.DeleteOutline else Icons.Rounded.DownloadForOffline,
                    tint = Color(0xFF10B981),
                    bg = Color(0x2410B981)
                ) {
                    if (isDownloaded) {
                        repo.downloads.deleteOfflineSong(song.id)
                        repo.emitToast("已删除本机离线文件", ToastStyle.INFO)
                    } else {
                        repo.emitToast("开始离线下载「${song.displayTitle}」", ToastStyle.DOWNLOAD)
                        repo.downloads.enqueueDownload(song) { ok, msg ->
                            repo.emitToast(msg, if (ok) ToastStyle.DOWNLOAD else ToastStyle.ERROR)
                        }
                    }
                    onDismiss()
                }
            )
            add(SongActionItem("分享歌曲", Icons.Rounded.Share, Color(0xFF6366F1), Color(0x246366F1)) {
                scope.launch {
                    if (user == null) {
                        repo.emitToast("请先登录账号以生成分享链接", ToastStyle.WARNING)
                        return@launch
                    }
                    runCatching { repo.api.createShare(song.id) }
                        .onSuccess { share ->
                            val sharerName = user?.nickname?.trim().orEmpty().ifBlank { "好友" }
                            val shareUrl = "${repo.api.baseUrl}/${share.pagePath.trimStart('/')}"
                            val intent = Intent(Intent.ACTION_SEND).apply {
                                type = "text/plain"
                                putExtra(Intent.EXTRA_SUBJECT, "${sharerName}分享：《${song.displayTitle}》- ${song.displayArtist}")
                                putExtra(Intent.EXTRA_TEXT, "${sharerName}分享：《${song.displayTitle}》- ${song.displayArtist}\n$shareUrl")
                            }
                            context.startActivity(Intent.createChooser(intent, "分享到"))
                            onDismiss()
                        }
                        .onFailure { repo.emitToast(it.message ?: "生成分享链接失败", ToastStyle.ERROR) }
                }
            })
            add(SongActionItem("歌曲信息", Icons.Rounded.Info, Color(0xFF64748B), Color(0x2464748B)) { showSongInfo = true })
            if (isAdmin) {
                add(SongActionItem("编辑元数据", Icons.Rounded.EditNote, Color(0xFF06B6D4), Color(0x2406B6D4)) { showMetadataEditor = true })
                add(SongActionItem("编辑歌词", Icons.Rounded.Lyrics, Color(0xFFF59E0B), Color(0x24F59E0B)) { showLyricsEditor = true })
            }
            if (playlistId != null && onRemoveFromPlaylist != null) {
                add(SongActionItem("移出歌单", Icons.Rounded.RemoveCircleOutline, Color(0xFFEF4444), Color(0x24EF4444)) {
                    onRemoveFromPlaylist()
                    onDismiss()
                })
            }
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
                .padding(horizontal = 20.dp, vertical = 6.dp)
        ) {
            // Song Header Preview
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.padding(bottom = 16.dp)
            ) {
                MuseArtwork(
                    url = repo.api.resolveUrl(song.coverUrl),
                    seed = "${song.id}:${song.title}",
                    contentDescription = song.displayTitle,
                    modifier = Modifier.size(52.dp).clip(RoundedCornerShape(14.dp))
                )
                Column(modifier = Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(song.displayTitle, style = MaterialTheme.typography.titleMedium, color = colors.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                        QualityPillBadge(song.qualityBadge, song.isLossless, darkSurface = colors.isDark)
                    }
                    Text("${song.displayArtist} · ${song.displayAlbum}", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }

            HorizontalDivider(color = colors.borderSubtle)
            Spacer(Modifier.height(14.dp))

            LazyVerticalGrid(
                columns = GridCells.Fixed(4),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
                modifier = Modifier.heightIn(max = 320.dp)
            ) {
                items(actions) { act ->
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        modifier = Modifier
                            .clip(RoundedCornerShape(16.dp))
                            .clickable(onClick = act.onClick)
                            .padding(vertical = 6.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(48.dp)
                                .clip(RoundedCornerShape(16.dp))
                                .background(act.bg),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(act.icon, contentDescription = act.label, tint = act.tint, modifier = Modifier.size(23.dp))
                        }
                        Spacer(Modifier.height(6.dp))
                        Text(act.label, fontSize = 11.sp, color = colors.textPrimary, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
            Spacer(Modifier.height(18.dp))
        }
    }

    if (showAddToPlaylist) {
        AddToPlaylistSheet(
            song = song,
            repo = repo,
            onDismiss = { showAddToPlaylist = false; onDismiss() }
        )
    }

    if (showSongInfo) {
        SongInfoDialog(song = song, onDismiss = { showSongInfo = false })
    }

    if (showMetadataEditor) {
        MetadataEditorDialog(
            song = song,
            repo = repo,
            onDismiss = { showMetadataEditor = false },
            onSaved = { updated, lyricsChanged ->
                onSongMetadataUpdated(updated)
                if (lyricsChanged) onLyricsUpdated()
                showMetadataEditor = false
                onDismiss()
            }
        )
    }

    if (showLyricsEditor) {
        LyricsEditorDialog(
            song = song,
            repo = repo,
            onDismiss = { showLyricsEditor = false },
            onSaved = {
                onLyricsUpdated()
                showLyricsEditor = false
                onDismiss()
            }
        )
    }

    if (showKugouTransferDialog && song.isKugouOnline) {
        KugouTransferDestinationDialog(
            song = song,
            repo = repo,
            onDismiss = { showKugouTransferDialog = false },
            onQueued = {
                showKugouTransferDialog = false
                onDismiss()
            }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddToPlaylistSheet(
    song: Song,
    repo: MuseRepository,
    onDismiss: () -> Unit
) {
    val colors = LocalMuseColors.current
    val scope = rememberCoroutineScope()
    val playlists by repo.playlists.collectAsStateWithLifecycle()

    LaunchedEffect(Unit) { repo.refreshPlaylists() }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.surface,
        contentColor = colors.textPrimary,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp, vertical = 8.dp)
        ) {
            Text("添加到歌单", style = MaterialTheme.typography.titleLarge, color = colors.textPrimary)
            Spacer(Modifier.height(12.dp))
            if (playlists.isEmpty()) {
                Text("暂无自建歌单，请先在「曲库」创建歌单", color = colors.textSecondary, modifier = Modifier.padding(vertical = 24.dp))
            } else {
                LazyColumn(modifier = Modifier.heightIn(max = 320.dp)) {
                    items(playlists, key = { it.id }) { pl ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(16.dp))
                                .clickable {
                                    scope.launch {
                                        repo.addSongToPlaylist(pl, song)
                                        onDismiss()
                                    }
                                }
                                .padding(vertical = 10.dp, horizontal = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            MuseArtwork(
                                url = repo.api.resolveUrl(pl.coverUrl),
                                seed = "pl:${pl.id}",
                                contentDescription = pl.name,
                                modifier = Modifier.size(46.dp).clip(RoundedCornerShape(12.dp))
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(pl.name, fontWeight = FontWeight.Bold, color = colors.textPrimary)
                                Text("${pl.trackCount} 首曲目", fontSize = 12.sp, color = colors.textSecondary)
                            }
                            Icon(Icons.Rounded.AddCircleOutline, contentDescription = null, tint = colors.accent)
                        }
                    }
                }
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}

@Composable
private fun SongInfoDialog(
    song: Song,
    onDismiss: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("歌曲详情", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                InfoLine("标题", song.displayTitle)
                InfoLine("歌手", song.displayArtist)
                InfoLine("专辑", song.displayAlbum)
                InfoLine("音频格式", "${song.normalizedFormat} (${song.qualityBadge})")
                InfoLine("码率", if (song.bitrate > 0) "${song.bitrate} kbps" else "--")
                InfoLine("采样率", if (song.sampleRate > 0) "${song.sampleRate / 1000.0} kHz" else "--")
                InfoLine("时长", formatDuration(song.duration))
                InfoLine("文件大小", formatFileSize(song.size))
                InfoLine("来源类型", song.sourceType.uppercase())
                song.year?.let { InfoLine("年份", it) }
                song.genre?.let { InfoLine("流派", it) }
            }
        },
        confirmButton = { Button(onClick = onDismiss) { Text("知道了") } }
    )
}

@Composable
private fun InfoLine(label: String, value: String) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, fontSize = 13.sp, color = LocalMuseColors.current.textSecondary)
        Text(value, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = LocalMuseColors.current.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun MetadataEditorDialog(
    song: Song,
    repo: MuseRepository,
    onDismiss: () -> Unit,
    onSaved: (Song, Boolean) -> Unit
) {
    val colors = LocalMuseColors.current
    val scope = rememberCoroutineScope()
    var title by remember { mutableStateOf(song.title) }
    var artist by remember { mutableStateOf(song.artist) }
    var album by remember { mutableStateOf(song.album) }
    var genre by remember { mutableStateOf(song.genre.orEmpty()) }
    var year by remember { mutableStateOf(song.year.orEmpty()) }
    var expectedVersion by remember { mutableIntStateOf(song.coverVersion) }
    var busy by remember { mutableStateOf(false) }

    // Integrated Smart Scrape state inside Edit Metadata!
    var showScrapePanel by remember { mutableStateOf(false) }
    var scrapeMode by remember { mutableStateOf("fill_missing") }
    var includeCover by remember { mutableStateOf(true) }
    var includeLyrics by remember { mutableStateOf(true) }
    var scrapePreview by remember { mutableStateOf<ScrapeSingleResult?>(null) }
    var scraping by remember { mutableStateOf(false) }
    var scrapeError by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(song.id) {
        runCatching { repo.api.getMetadataEditor(song.id) }.onSuccess { data ->
            title = data.song.title
            artist = data.song.artist
            album = data.song.album
            genre = data.song.genre.orEmpty()
            year = data.song.year.orEmpty()
            expectedVersion = data.version
        }
    }

    fun runScrapePreview() {
        scope.launch {
            scraping = true
            scrapeError = null
            runCatching {
                repo.api.scrapeSingleSong(
                    songId = song.id,
                    mode = scrapeMode,
                    dryRun = true,
                    includeCover = includeCover,
                    includeLyrics = includeLyrics
                )
            }.onSuccess { scrapePreview = it }
                .onFailure { scrapeError = it.message ?: "刮削匹配失败" }
            scraping = false
        }
    }

    AlertDialog(
        onDismissRequest = { if (!busy && !scraping) onDismiss() },
        title = {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("编辑元数据", fontWeight = FontWeight.Bold)
                FilledTonalButton(
                    onClick = {
                        showScrapePanel = !showScrapePanel
                        if (showScrapePanel && scrapePreview == null) runScrapePreview()
                    },
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                    modifier = Modifier.height(32.dp)
                ) {
                    Icon(Icons.Rounded.AutoFixHigh, contentDescription = null, modifier = Modifier.size(14.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("智能刮削", fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                }
            }
        },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (showScrapePanel) {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = colors.chipBackground.copy(alpha = 0.72f),
                        border = BorderStroke(1.dp, colors.accent.copy(alpha = 0.28f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                FilterChip(
                                    selected = scrapeMode == "fill_missing",
                                    onClick = { scrapeMode = "fill_missing"; runScrapePreview() },
                                    label = { Text("仅补全缺失", fontSize = 11.sp) }
                                )
                                FilterChip(
                                    selected = scrapeMode == "overwrite",
                                    onClick = { scrapeMode = "overwrite"; runScrapePreview() },
                                    label = { Text("覆盖填充", fontSize = 11.sp) }
                                )
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Checkbox(checked = includeCover, onCheckedChange = { includeCover = it })
                                    Text("封面", fontSize = 11.5.sp)
                                }
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Checkbox(checked = includeLyrics, onCheckedChange = { includeLyrics = it })
                                    Text("歌词", fontSize = 11.5.sp)
                                }
                            }
                            when {
                                scraping -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.size(16.dp))
                                    Text("正在从酷狗匹配...", fontSize = 12.sp, color = colors.textSecondary)
                                }
                                scrapeError != null -> Text(scrapeError!!, color = colors.danger, fontSize = 11.5.sp)
                                scrapePreview?.status == "not_found" -> Text("未找到高置信度匹配", color = colors.textSecondary, fontSize = 12.sp)
                                scrapePreview != null -> {
                                    val p = scrapePreview!!
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                        MuseArtwork(
                                            url = p.previewCoverUrl,
                                            seed = "scrape:${song.id}",
                                            contentDescription = null,
                                            modifier = Modifier.size(44.dp).clip(RoundedCornerShape(9.dp))
                                        )
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(p.matchedTitle ?: song.displayTitle, fontWeight = FontWeight.Bold, fontSize = 12.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text("${p.matchedArtist ?: "--"} · ${p.matchedAlbum ?: "--"}", fontSize = 11.sp, color = colors.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text("匹配度 ${p.matchScore.toInt()}%${if (p.matchedYear != null) " · ${p.matchedYear}" else ""}", fontSize = 10.5.sp, color = colors.accent, fontWeight = FontWeight.SemiBold)
                                        }
                                    }
                                    Button(
                                        enabled = !busy,
                                        onClick = {
                                            scope.launch {
                                                busy = true
                                                runCatching {
                                                    repo.api.scrapeSingleSong(
                                                        songId = song.id,
                                                        mode = scrapeMode,
                                                        dryRun = false,
                                                        includeCover = includeCover,
                                                        includeLyrics = includeLyrics
                                                    )
                                                }.onSuccess { res ->
                                                    val updated = res.song
                                                    if (updated != null) {
                                                        title = updated.title
                                                        artist = updated.artist
                                                        album = updated.album
                                                        genre = updated.genre.orEmpty()
                                                        year = updated.year.orEmpty()
                                                        expectedVersion = updated.coverVersion
                                                        repo.emitToast("智能刮削已应用", ToastStyle.SUCCESS)
                                                        onSaved(updated, includeLyrics || res.lyricsUpdated)
                                                    } else {
                                                        repo.emitToast("歌曲信息已是最新", ToastStyle.INFO)
                                                    }
                                                }.onFailure {
                                                    repo.emitToast(it.message ?: "应用刮削失败", ToastStyle.ERROR)
                                                }
                                                busy = false
                                            }
                                        },
                                        shape = RoundedCornerShape(12.dp),
                                        modifier = Modifier.fillMaxWidth().height(38.dp)
                                    ) {
                                        Text(if (busy) "正在应用..." else "一键应用刮削结果", fontSize = 12.5.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                        }
                    }
                }

                OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("歌曲名") }, singleLine = true)
                OutlinedTextField(value = artist, onValueChange = { artist = it }, label = { Text("歌手") }, singleLine = true)
                OutlinedTextField(value = album, onValueChange = { album = it }, label = { Text("专辑") }, singleLine = true)
                OutlinedTextField(value = genre, onValueChange = { genre = it }, label = { Text("流派") }, singleLine = true)
                OutlinedTextField(value = year, onValueChange = { if (it.length <= 4) year = it }, label = { Text("年份 (如 2024)") }, singleLine = true)
            }
        },
        confirmButton = {
            Button(
                enabled = !busy && title.isNotBlank(),
                onClick = {
                    scope.launch {
                        busy = true
                        runCatching {
                            repo.api.saveMetadataEditor(
                                songId = song.id,
                                expectedVersion = expectedVersion,
                                title = title,
                                artist = artist,
                                album = album,
                                genre = genre,
                                year = year.takeIf { it.length == 4 },
                                trackNumber = null
                            )
                        }.onSuccess { updated ->
                            repo.emitToast("元数据已保存", ToastStyle.SUCCESS)
                            onSaved(updated, false)
                        }.onFailure {
                            repo.emitToast(it.message ?: "保存失败", ToastStyle.ERROR)
                        }
                        busy = false
                    }
                }
            ) { Text("保存") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } }
    )
}

@Composable
private fun LyricsEditorDialog(
    song: Song,
    repo: MuseRepository,
    onDismiss: () -> Unit,
    onSaved: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var content by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    LaunchedEffect(song.id) {
        val fetched = repo.api.fetchLyrics(song.id)
        content = fetched.lrcContent.orEmpty()
    }

    val parsedCount = remember(content) { parseLrc(content).size }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("编辑 / 补充歌词", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = if (parsedCount > 0) "已识别 $parsedCount 行时间轴 LRC 歌词" else "支持标准 [mm:ss.xx] LRC 或纯文本歌词",
                    fontSize = 12.sp,
                    color = LocalMuseColors.current.accent
                )
                OutlinedTextField(
                    value = content,
                    onValueChange = { content = it },
                    placeholder = { Text("[00:12.34] 粘贴 LRC 或纯文本歌词...") },
                    minLines = 6,
                    maxLines = 10,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                enabled = !busy && content.isNotBlank(),
                onClick = {
                    scope.launch {
                        busy = true
                        runCatching { repo.api.saveManualLyrics(song.id, content) }
                            .onSuccess {
                                repo.emitToast("手动歌词已保存", ToastStyle.SUCCESS)
                                onSaved()
                            }
                            .onFailure { repo.emitToast(it.message ?: "保存歌词失败", ToastStyle.ERROR) }
                        busy = false
                    }
                }
            ) { Text("保存") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } }
    )
}

@Composable
private fun SingleSongScrapeDialog(
    song: Song,
    repo: MuseRepository,
    onDismiss: () -> Unit,
    onScraped: (Song?) -> Unit
) {
    val colors = LocalMuseColors.current
    val scope = rememberCoroutineScope()
    var mode by remember { mutableStateOf("fill_missing") }
    var includeCover by remember { mutableStateOf(true) }
    var includeLyrics by remember { mutableStateOf(true) }
    var preview by remember { mutableStateOf<ScrapeSingleResult?>(null) }
    var loading by remember { mutableStateOf(true) }
    var applying by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(song.id, mode, includeCover) {
        loading = true
        errorMsg = null
        runCatching {
            repo.api.scrapeSingleSong(
                songId = song.id,
                mode = mode,
                dryRun = true,
                includeCover = includeCover,
                includeLyrics = includeLyrics
            )
        }.onSuccess { preview = it }
            .onFailure { errorMsg = it.message ?: "刮削预览失败" }
        loading = false
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("智能刮削元数据", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = mode == "fill_missing", onClick = { mode = "fill_missing" }, label = { Text("仅补全缺失", fontSize = 12.sp) })
                    FilterChip(selected = mode == "overwrite", onClick = { mode = "overwrite" }, label = { Text("覆盖更新", fontSize = 12.sp) })
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = includeCover, onCheckedChange = { includeCover = it })
                        Text("补全封面", fontSize = 12.sp)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = includeLyrics, onCheckedChange = { includeLyrics = it })
                        Text("同步歌词", fontSize = 12.sp)
                    }
                }
                when {
                    loading -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                        Text("正在从酷狗匹配最佳元数据...", fontSize = 13.sp, color = colors.textSecondary)
                    }
                    errorMsg != null -> Text(errorMsg!!, color = colors.danger, fontSize = 12.sp)
                    preview?.status == "not_found" -> Text("未找到高置信度匹配（关键词：${preview?.query}）", color = colors.textSecondary, fontSize = 13.sp)
                    preview != null -> {
                        val p = preview!!
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = colors.chipBackground,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                MuseArtwork(
                                    url = p.previewCoverUrl,
                                    seed = "scrape:${song.id}",
                                    contentDescription = null,
                                    modifier = Modifier.size(50.dp).clip(RoundedCornerShape(10.dp))
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("${p.matchedTitle ?: song.displayTitle}", fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text("${p.matchedArtist ?: "--"} · ${p.matchedAlbum ?: "--"}", fontSize = 11.sp, color = colors.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(
                                        text = "匹配度 ${p.matchScore.toInt()}%${if (p.matchedYear != null) " · ${p.matchedYear}" else ""}",
                                        fontSize = 11.sp,
                                        color = colors.accent,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                }
                            }
                        }
                        if (p.changedFields.isNotEmpty()) {
                            Text("将更新字段：${p.changedFields.joinToString(", ")}", fontSize = 11.sp, color = colors.textSecondary)
                        } else {
                            Text("当前文本标签已完整（仅检查封面/歌词）", fontSize = 11.sp, color = colors.textSecondary)
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !loading && !applying && preview != null && preview?.status != "not_found",
                onClick = {
                    scope.launch {
                        applying = true
                        runCatching {
                            repo.api.scrapeSingleSong(
                                songId = song.id,
                                mode = mode,
                                dryRun = false,
                                includeCover = includeCover,
                                includeLyrics = includeLyrics
                            )
                        }.onSuccess { res ->
                            repo.emitToast(
                                if (res.status == "updated") "元数据刮削已应用" else "歌曲信息已是最新",
                                ToastStyle.SUCCESS
                            )
                            onScraped(res.song)
                        }.onFailure {
                            repo.emitToast(it.message ?: "应用刮削失败", ToastStyle.ERROR)
                        }
                        applying = false
                    }
                }
            ) { Text(if (applying) "应用中..." else "应用刮削") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } }
    )
}

/**
 * Unified destination picker for transferring a Kugou song to an existing cloud source (same model as upload).
 */
@Composable
fun KugouTransferDestinationDialog(
    song: Song,
    repo: MuseRepository,
    onDismiss: () -> Unit,
    onQueued: () -> Unit
) {
    val colors = LocalMuseColors.current
    val scope = rememberCoroutineScope()
    val sources by repo.storageSources.collectAsStateWithLifecycle()
    val writableSources = remember(sources) { sources.filter { it.type in setOf("webdav", "local") } }

    var selectedSourceId by remember(writableSources) { mutableStateOf(writableSources.firstOrNull()?.id) }
    var targetPath by remember { mutableStateOf("/") }
    var selectedQuality by remember { mutableStateOf("viper_clear") }
    var dirs by remember { mutableStateOf<List<ScrapeDirectoryItem>>(emptyList()) }
    var submitting by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        if (sources.isEmpty()) repo.refreshStorageSources()
    }
    LaunchedEffect(selectedSourceId) {
        val sid = selectedSourceId
        dirs = if (!sid.isNullOrBlank()) {
            runCatching { repo.api.getScrapeDirectories(sid) }.getOrDefault(emptyList())
        } else emptyList()
    }

    val qualityChoices = listOf(
        "viper_clear" to "蝰蛇超清（自动回退）",
        "high" to "Hi-Res 无损",
        "flac" to "FLAC 无损",
        "320" to "320k MP3"
    )

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("转存到云盘", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("${song.displayTitle} - ${song.displayArtist}", fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = colors.textPrimary)
                Text("服务器将下载音频、写入内嵌标签封面，并直接上传到所选存储源", fontSize = 11.sp, color = colors.textSecondary)

                Text("选择目标存储源", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = colors.accent)
                if (writableSources.isEmpty()) {
                    Text("未找到可写存储源", fontSize = 12.sp, color = colors.danger)
                } else {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        writableSources.forEach { src ->
                            FilterChip(
                                selected = selectedSourceId == src.id,
                                onClick = { selectedSourceId = src.id; targetPath = "/" },
                                label = { Text(src.name, fontSize = 12.sp) }
                            )
                        }
                    }
                }

                val subDirs = remember(dirs) { dirs.filter { it.path != "/" } }
                if (subDirs.isNotEmpty()) {
                    Text("选择上传目录（默认根目录 /）", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = colors.accent)
                    LazyColumn(modifier = Modifier.heightIn(max = 120.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        item {
                            Row(
                                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { targetPath = "/" }.padding(vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                RadioButton(selected = targetPath == "/", onClick = { targetPath = "/" })
                                Text("/（存储源根目录）", fontSize = 12.sp)
                            }
                        }
                        items(subDirs, key = { it.path }) { d ->
                            Row(
                                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { targetPath = d.path }.padding(vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                RadioButton(selected = targetPath == d.path, onClick = { targetPath = d.path })
                                Text(d.path, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }

                Text("音质偏好", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = colors.accent)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                    qualityChoices.take(2).forEach { (qVal, qLabel) ->
                        FilterChip(
                            selected = selectedQuality == qVal,
                            onClick = { selectedQuality = qVal },
                            label = { Text(qLabel, fontSize = 11.sp) },
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                    qualityChoices.drop(2).forEach { (qVal, qLabel) ->
                        FilterChip(
                            selected = selectedQuality == qVal,
                            onClick = { selectedQuality = qVal },
                            label = { Text(qLabel, fontSize = 11.sp) },
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !submitting && !selectedSourceId.isNullOrBlank(),
                onClick = {
                    scope.launch {
                        submitting = true
                        runCatching {
                            repo.api.enqueueKugouTransfer(
                                song = song,
                                quality = selectedQuality,
                                sourceId = selectedSourceId,
                                targetPath = targetPath
                            )
                        }.onSuccess {
                            repo.emitToast("已提交转存「${song.displayTitle}」，可在云盘传输页查看进度", ToastStyle.SUCCESS)
                            onQueued()
                        }.onFailure {
                            repo.emitToast(it.message ?: "提交转存失败", ToastStyle.ERROR)
                        }
                        submitting = false
                    }
                }
            ) { Text(if (submitting) "提交中..." else "确认转存") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } }
    )
}
