package com.musecenter.android.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.data.model.*
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.player.PlaybackUiState
import com.musecenter.android.ui.components.SongListRow
import com.musecenter.android.ui.theme.LocalMuseColors
import com.musecenter.android.ui.theme.MonoNumberStyle
import com.musecenter.android.ui.theme.MuseGradients
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

private enum class CloudSection(val label: String) {
    SOURCES("云盘存储源"),
    OFFLINE("本机离线与传输")
}

@Composable
fun CloudScreen(
    repo: MuseRepository,
    playback: PlaybackUiState,
    onOpenSource: (StorageSource) -> Unit,
    onPlaySong: (Song, List<Song>) -> Unit,
    onToggleFavorite: (Song) -> Unit,
    onOpenSongActions: (Song) -> Unit
) {
    val colors = LocalMuseColors.current
    val scope = rememberCoroutineScope()
    val user by repo.currentUser.collectAsStateWithLifecycle()
    val isAdmin = user?.isAdmin == true
    val sources by repo.storageSources.collectAsStateWithLifecycle()
    val scanStatus by repo.scanStatus.collectAsStateWithLifecycle()
    val downloadTasks by repo.downloads.tasks.collectAsStateWithLifecycle()
    val favIds by repo.favoriteIds.collectAsStateWithLifecycle()

    var section by remember { mutableStateOf(CloudSection.SOURCES) }
    var showAddSource by remember { mutableStateOf(false) }
    var uploadHistory by remember { mutableStateOf<List<UploadHistoryItem>>(emptyList()) }

    LaunchedEffect(Unit) {
        repo.refreshStorageSources()
        if (isAdmin) {
            uploadHistory = runCatching { repo.api.getUploadHistory(1, 20) }.getOrDefault(emptyList())
        }
    }

    // Poll scan status every 2 seconds while scanning
    LaunchedEffect(scanStatus.isScanning) {
        while (scanStatus.isScanning) {
            delay(2000L)
            repo.refreshStorageSources()
        }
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
                .padding(horizontal = 20.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text("云盘与离线", style = MaterialTheme.typography.headlineMedium, color = colors.textPrimary)
                Text("多源媒体库接入 · 原生本机离线曲库", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilledTonalIconButton(onClick = { scope.launch { repo.refreshStorageSources() } }) {
                    Icon(Icons.Rounded.Refresh, contentDescription = "刷新")
                }
                if (isAdmin && section == CloudSection.SOURCES) {
                    FilledTonalIconButton(onClick = { showAddSource = true }) {
                        Icon(Icons.Rounded.Add, contentDescription = "添加存储源")
                    }
                }
            }
        }

        // Segment switcher
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .clip(RoundedCornerShape(18.dp))
                .background(colors.surface)
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            CloudSection.entries.forEach { tab ->
                val selected = tab == section
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(14.dp))
                        .background(if (selected) MuseGradients.CyanDiscover else Brush.horizontalGradient(listOf(Color.Transparent, Color.Transparent)))
                        .clickable { section = tab }
                        .padding(vertical = 10.dp),
                    contentAlignment = Alignment.Center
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

        Spacer(Modifier.height(12.dp))

        if (section == CloudSection.SOURCES) {
            LazyColumn(
                contentPadding = PaddingValues(start = 20.dp, end = 20.dp, bottom = 180.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                // Live Scan Broadcast Banner
                if (scanStatus.isScanning) {
                    item {
                        Surface(
                            shape = RoundedCornerShape(22.dp),
                            color = colors.accentSoft,
                            border = BorderStroke(1.dp, colors.accent.copy(alpha = 0.3f))
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(14.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                CircularProgressIndicator(color = colors.accent, strokeWidth = 2.5.dp, modifier = Modifier.size(22.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = "正在扫描媒体库 · 已处理 ${scanStatus.processedCount} 首",
                                        style = MaterialTheme.typography.titleSmall,
                                        color = colors.accent
                                    )
                                    if (scanStatus.currentFile.isNotBlank()) {
                                        Text(
                                            text = scanStatus.currentFile,
                                            style = MaterialTheme.typography.bodySmall,
                                            color = colors.textSecondary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                                if (isAdmin) {
                                    TextButton(onClick = {
                                        scope.launch {
                                            runCatching { repo.api.stopScan() }
                                            repo.refreshStorageSources()
                                        }
                                    }) {
                                        Text("停止", color = colors.danger, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                        }
                    }
                }

                if (sources.isEmpty()) {
                    item {
                        Surface(
                            shape = RoundedCornerShape(24.dp),
                            color = colors.surface,
                            border = BorderStroke(1.dp, colors.borderSubtle),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(32.dp),
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                Icon(Icons.Rounded.CloudOff, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(42.dp))
                                Spacer(Modifier.height(10.dp))
                                Text("暂无配置的云盘存储源", style = MaterialTheme.typography.titleMedium, color = colors.textPrimary)
                                Text("支持本地目录、WebDAV、SMB、FTP、SFTP", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                            }
                        }
                    }
                } else {
                    items(sources, key = { it.id }) { source ->
                        StorageSourceCard(
                            source = source,
                            isAdmin = isAdmin,
                            isScanning = scanStatus.isScanning,
                            onOpen = { onOpenSource(source) },
                            onScan = {
                                scope.launch {
                                    runCatching { repo.api.triggerScan(source.id) }
                                        .onSuccess {
                                            repo.emitToast("已启动「${source.name}」扫描", ToastStyle.INFO)
                                            repo.refreshStorageSources()
                                        }
                                        .onFailure { repo.emitToast(it.message ?: "无法启动扫描", ToastStyle.ERROR) }
                                }
                            },
                            onDelete = {
                                scope.launch { repo.deleteStorageSource(source.id) }
                            }
                        )
                    }
                }
            }
        } else {
            // Native Offline Downloads & Transfer Center
            val allTasks = remember(downloadTasks) { downloadTasks.values.sortedByDescending { it.updatedAt } }
            val activeTasks = remember(allTasks) { allTasks.filter { it.status == DownloadStatus.DOWNLOADING } }
            val completedTasks = remember(allTasks) { allTasks.filter { it.status == DownloadStatus.COMPLETED } }
            val completedSongs = remember(completedTasks) { completedTasks.map { it.song } }

            LazyColumn(
                contentPadding = PaddingValues(bottom = 180.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                // Summary Stats Row
                item {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 20.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        OfflineStatTile(
                            label = "已离线保存",
                            value = "${completedTasks.size} 首",
                            brush = MuseGradients.EmeraldCloud,
                            modifier = Modifier.weight(1f)
                        )
                        OfflineStatTile(
                            label = "占用空间",
                            value = formatFileSize(repo.downloads.totalOfflineBytes()),
                            brush = MuseGradients.BrandBlue,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }

                if (activeTasks.isNotEmpty()) {
                    item {
                        Text(
                            "正在下载 (${activeTasks.size})",
                            style = MaterialTheme.typography.titleMedium,
                            color = colors.textPrimary,
                            modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp)
                        )
                    }
                    items(activeTasks, key = { "dl_${it.song.id}" }) { task ->
                        Surface(
                            shape = RoundedCornerShape(18.dp),
                            color = colors.surface,
                            border = BorderStroke(1.dp, colors.borderSubtle),
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 20.dp)
                        ) {
                            Column(modifier = Modifier.padding(14.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(task.song.displayTitle, fontWeight = FontWeight.Bold, color = colors.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                    Text("${(task.progress * 100).toInt()}%", style = MonoNumberStyle.copy(fontSize = 12.sp), color = colors.accent)
                                }
                                Spacer(Modifier.height(8.dp))
                                LinearProgressIndicator(
                                    progress = { task.progress.coerceIn(0f, 1f) },
                                    modifier = Modifier.fillMaxWidth().clip(CircleShape)
                                )
                            }
                        }
                    }
                }

                item {
                    Text(
                        "本机离线曲库 (${completedSongs.size})",
                        style = MaterialTheme.typography.titleMedium,
                        color = colors.textPrimary,
                        modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp)
                    )
                }

                if (completedSongs.isEmpty()) {
                    item {
                        Surface(
                            shape = RoundedCornerShape(22.dp),
                            color = colors.surface,
                            border = BorderStroke(1.dp, colors.borderSubtle),
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 20.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(28.dp),
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                Icon(Icons.Rounded.CloudDownload, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(38.dp))
                                Spacer(Modifier.height(8.dp))
                                Text("暂无离线歌曲", style = MaterialTheme.typography.titleSmall, color = colors.textPrimary)
                                Text("在任意歌曲右侧 ⋯ 菜单点击「离线下载」即可永久保存在本机", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                            }
                        }
                    }
                } else {
                    items(completedSongs, key = { "off_${it.id}" }) { song ->
                        SongListRow(
                            song = song,
                            coverFullUrl = repo.api.resolveUrl(song.coverUrl),
                            isCurrent = playback.currentSong?.id == song.id,
                            isPlaying = playback.isPlaying,
                            isFavorite = song.id in favIds,
                            isDownloaded = true,
                            onClick = { onPlaySong(song, completedSongs) },
                            onToggleFavorite = { onToggleFavorite(song) },
                            onMoreClick = { onOpenSongActions(song) }
                        )
                    }
                }

                if (isAdmin && uploadHistory.isNotEmpty()) {
                    item {
                        Text(
                            "服务端上传记录 (${uploadHistory.size})",
                            style = MaterialTheme.typography.titleMedium,
                            color = colors.textPrimary,
                            modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp)
                        )
                    }
                    items(uploadHistory.take(10), key = { "up_${it.id}" }) { item ->
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = colors.surface,
                            border = BorderStroke(1.dp, colors.borderSubtle),
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 20.dp)
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Icon(
                                    imageVector = if (item.status == "success") Icons.Rounded.CheckCircle else Icons.Rounded.ErrorOutline,
                                    contentDescription = null,
                                    tint = if (item.status == "success") colors.success else colors.danger,
                                    modifier = Modifier.size(20.dp)
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(item.filename, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, color = colors.textPrimary)
                                    Text(
                                        text = item.error ?: "${item.kind.uppercase()} · ${formatFileSize(item.fileSize)}",
                                        fontSize = 11.sp,
                                        color = colors.textSecondary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showAddSource) {
        AddStorageSourceDialog(
            repo = repo,
            onDismiss = { showAddSource = false }
        )
    }
}

@Composable
private fun StorageSourceCard(
    source: StorageSource,
    isAdmin: Boolean,
    isScanning: Boolean,
    onOpen: () -> Unit,
    onScan: () -> Unit,
    onDelete: () -> Unit
) {
    val colors = LocalMuseColors.current
    var showConfirmDelete by remember { mutableStateOf(false) }

    val statusColor = when (source.status.lowercase()) {
        "connected" -> colors.success
        "error" -> colors.danger
        else -> colors.textMuted
    }
    val typeIcon = when (source.type.lowercase()) {
        "webdav" -> Icons.Rounded.Cloud
        "smb" -> Icons.Rounded.Dns
        "ftp", "sftp" -> Icons.Rounded.Lan
        else -> Icons.Rounded.Folder
    }

    Surface(
        onClick = onOpen,
        shape = RoundedCornerShape(24.dp),
        color = colors.surface,
        border = BorderStroke(1.dp, colors.borderSubtle),
        shadowElevation = 4.dp,
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(
                    modifier = Modifier
                        .size(48.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .background(MuseGradients.CyanDiscover),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(typeIcon, contentDescription = null, tint = Color.White, modifier = Modifier.size(24.dp))
                }
                Column(modifier = Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(source.name, style = MaterialTheme.typography.titleMedium, color = colors.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Box(modifier = Modifier.size(8.dp).clip(CircleShape).background(statusColor))
                    }
                    Text(
                        text = "${source.type.uppercase()} ${if (source.hostOrPath.isNotBlank()) "· ${source.hostOrPath}" else ""}",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = colors.textMuted)
            }

            if (isAdmin) {
                Spacer(Modifier.height(10.dp))
                HorizontalDivider(color = colors.borderSubtle)
                Row(
                    modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                    horizontalArrangement = Arrangement.End,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    TextButton(onClick = onScan, enabled = !isScanning) {
                        Icon(Icons.Rounded.Radar, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("扫描曲库")
                    }
                    TextButton(onClick = { showConfirmDelete = true }) {
                        Icon(Icons.Rounded.DeleteOutline, contentDescription = null, tint = colors.danger, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("移除", color = colors.danger)
                    }
                }
            }
        }
    }

    if (showConfirmDelete) {
        AlertDialog(
            onDismissRequest = { showConfirmDelete = false },
            title = { Text("移除存储源？", fontWeight = FontWeight.Bold) },
            text = { Text("确定要移除「${source.name}」并清理关联索引吗？（不会删除远端原始文件）") },
            confirmButton = {
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = colors.danger),
                    onClick = {
                        showConfirmDelete = false
                        onDelete()
                    }
                ) { Text("确认移除") }
            },
            dismissButton = { TextButton(onClick = { showConfirmDelete = false }) { Text("取消") } }
        )
    }
}

@Composable
private fun OfflineStatTile(
    label: String,
    value: String,
    brush: Brush,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(22.dp))
            .background(brush)
            .padding(16.dp)
    ) {
        Column {
            Text(label, color = Color.White.copy(alpha = 0.85f), fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(4.dp))
            Text(value, color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Black)
        }
    }
}

@Composable
private fun AddStorageSourceDialog(
    repo: MuseRepository,
    onDismiss: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf("") }
    var type by remember { mutableStateOf("webdav") }
    var hostOrPath by remember { mutableStateOf("") }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var testResult by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun buildConfig(): JSONObject = if (type == "local") {
        JSONObject().put("path", hostOrPath.trim())
    } else {
        JSONObject().apply {
            put("host", hostOrPath.trim())
            if (username.isNotBlank()) put("username", username.trim())
            if (password.isNotBlank()) put("password", password)
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("添加存储源", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("webdav" to "WebDAV", "local" to "本地目录").forEach { (id, label) ->
                        FilterChip(selected = type == id, onClick = { type = id }, label = { Text(label) })
                    }
                }
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("名称") }, singleLine = true)
                OutlinedTextField(
                    value = hostOrPath,
                    onValueChange = { hostOrPath = it },
                    label = { Text(if (type == "local") "服务器本地路径" else "WebDAV URL") },
                    singleLine = true
                )
                if (type == "webdav") {
                    OutlinedTextField(value = username, onValueChange = { username = it }, label = { Text("用户名（可选）") }, singleLine = true)
                    OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("密码（可选）") }, singleLine = true)
                }
                testResult?.let { Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.primary) }
            }
        },
        confirmButton = {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                TextButton(
                    enabled = !busy && hostOrPath.isNotBlank(),
                    onClick = {
                        scope.launch {
                            busy = true
                            runCatching { repo.api.testStorageSource(type, buildConfig()) }
                                .onSuccess { (ok, msg) -> testResult = if (ok) "✓ $msg" else "✗ $msg" }
                                .onFailure { testResult = "✗ ${it.message}" }
                            busy = false
                        }
                    }
                ) { Text("测试") }
                Button(
                    enabled = !busy && name.isNotBlank() && hostOrPath.isNotBlank(),
                    onClick = {
                        scope.launch {
                            busy = true
                            val res = repo.addStorageSource(name, type, buildConfig())
                            busy = false
                            if (res.isSuccess) onDismiss()
                        }
                    }
                ) { Text("添加") }
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } }
    )
}
