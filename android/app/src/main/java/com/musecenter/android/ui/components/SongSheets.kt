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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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

    val actions = buildList {
        add(SongActionItem("立即播放", Icons.Rounded.PlayArrow, Color(0xFFEC4899), Color(0x24EC4899)) { onPlayNow(); onDismiss() })
        add(SongActionItem("下一首播放", Icons.Rounded.QueuePlayNext, Color(0xFF8B5CF6), Color(0x248B5CF6)) { onPlayNext(); onDismiss() })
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
        add(SongActionItem("加入队列", Icons.AutoMirrored.Rounded.PlaylistPlay, Color(0xFF0EA5E9), Color(0x240EA5E9)) { onAddToQueue(); onDismiss() })
        add(SongActionItem("分享歌曲", Icons.Rounded.Share, Color(0xFF6366F1), Color(0x246366F1)) {
            scope.launch {
                if (user == null) {
                    repo.emitToast("请先登录账号以生成分享链接", ToastStyle.WARNING)
                    return@launch
                }
                runCatching { repo.api.createShare(song.id) }
                    .onSuccess { share ->
                        val shareUrl = "${repo.api.baseUrl}/${share.pagePath.trimStart('/')}"
                        val intent = Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_SUBJECT, "${song.displayTitle} - ${song.displayArtist}")
                            putExtra(Intent.EXTRA_TEXT, "分享一首歌给你：《${song.displayTitle}》- ${song.displayArtist}\n$shareUrl")
                        }
                        context.startActivity(Intent.createChooser(intent, "分享到"))
                        onDismiss()
                    }
                    .onFailure { repo.emitToast(it.message ?: "生成分享链接失败", ToastStyle.ERROR) }
            }
        })
        add(SongActionItem("歌曲信息", Icons.Rounded.Info, Color(0xFF64748B), Color(0x2464748B)) { showSongInfo = true })
        if (isAdmin) {
            add(SongActionItem("修改元数据", Icons.Rounded.EditNote, Color(0xFF06B6D4), Color(0x2406B6D4)) { showMetadataEditor = true })
            add(SongActionItem("编辑歌词", Icons.Rounded.Lyrics, Color(0xFFF59E0B), Color(0x24F59E0B)) { showLyricsEditor = true })
        }
        if (playlistId != null && onRemoveFromPlaylist != null) {
            add(SongActionItem("移出歌单", Icons.Rounded.RemoveCircleOutline, Color(0xFFEF4444), Color(0x24EF4444)) {
                onRemoveFromPlaylist()
                onDismiss()
            })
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
            onSaved = { updated ->
                onSongMetadataUpdated(updated)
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
    onSaved: (Song) -> Unit
) {
    val scope = rememberCoroutineScope()
    var title by remember { mutableStateOf(song.title) }
    var artist by remember { mutableStateOf(song.artist) }
    var album by remember { mutableStateOf(song.album) }
    var genre by remember { mutableStateOf(song.genre.orEmpty()) }
    var year by remember { mutableStateOf(song.year.orEmpty()) }
    var expectedVersion by remember { mutableIntStateOf(song.coverVersion) }
    var busy by remember { mutableStateOf(false) }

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

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("修改元数据", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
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
                            onSaved(updated)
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
