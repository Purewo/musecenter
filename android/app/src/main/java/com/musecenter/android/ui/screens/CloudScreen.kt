package com.musecenter.android.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.data.model.*
import com.musecenter.android.data.network.MuseApiClient
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.player.PlaybackUiState
import com.musecenter.android.ui.components.SongListRow
import com.musecenter.android.ui.theme.LocalAdaptiveLayout
import com.musecenter.android.ui.theme.LocalMuseColors
import com.musecenter.android.ui.theme.MonoNumberStyle
import com.musecenter.android.ui.theme.MuseGradients
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

private enum class CloudSection(val label: String) {
    SOURCES("云盘存储源"),
    OFFLINE("传输与本机离线")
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
    val layout = LocalAdaptiveLayout.current
    val scope = rememberCoroutineScope()
    val user by repo.currentUser.collectAsStateWithLifecycle()
    val isAdmin = user?.isAdmin == true
    val sources by repo.storageSources.collectAsStateWithLifecycle()
    val scanStatus by repo.scanStatus.collectAsStateWithLifecycle()
    val downloadTasks by repo.downloads.tasks.collectAsStateWithLifecycle()
    val favIds by repo.favoriteIds.collectAsStateWithLifecycle()

    var section by remember { mutableStateOf(CloudSection.SOURCES) }
    var showAddSource by remember { mutableStateOf(false) }
    var scrapeSourceTarget by remember { mutableStateOf<StorageSource?>(null) }
    var scrapeState by remember { mutableStateOf(ScrapeStateInfo()) }
    var kugouTransfers by remember { mutableStateOf<List<KugouTransferItem>>(emptyList()) }
    var uploadHistory by remember { mutableStateOf<List<UploadHistoryItem>>(emptyList()) }

    fun refreshExtras() {
        scope.launch {
            if (user != null) {
                scrapeState = runCatching { repo.api.getScrapeStatus() }.getOrDefault(ScrapeStateInfo())
                kugouTransfers = runCatching { repo.api.getKugouTransfers(30) }.getOrDefault(emptyList())
            }
            if (isAdmin) {
                uploadHistory = runCatching { repo.api.getUploadHistory(1, 20) }.getOrDefault(emptyList())
            }
        }
    }

    LaunchedEffect(Unit) {
        repo.refreshStorageSources()
        refreshExtras()
    }

    // Poll scan status every 2 seconds while scanning
    LaunchedEffect(scanStatus.isScanning) {
        while (scanStatus.isScanning) {
            delay(2000L)
            repo.refreshStorageSources()
        }
    }

    // Poll batch scrape status every 2 seconds while scraping
    LaunchedEffect(scrapeState.isScraping) {
        while (scrapeState.isScraping) {
            delay(2000L)
            scrapeState = runCatching { repo.api.getScrapeStatus() }.getOrDefault(scrapeState)
        }
    }

    // Poll Kugou transfers while any task is active or when viewing the transfer tab
    val hasActiveTransfer = kugouTransfers.any { it.isActive }
    LaunchedEffect(section, hasActiveTransfer) {
        if (section == CloudSection.OFFLINE && user != null) {
            kugouTransfers = runCatching { repo.api.getKugouTransfers(30) }.getOrDefault(kugouTransfers)
        }
        while (hasActiveTransfer) {
            delay(2000L)
            kugouTransfers = runCatching { repo.api.getKugouTransfers(30) }.getOrDefault(kugouTransfers)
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
                FilledTonalIconButton(onClick = {
                    scope.launch { repo.refreshStorageSources() }
                    refreshExtras()
                }) {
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
                contentPadding = PaddingValues(start = layout.horizontalPadding, end = layout.horizontalPadding, bottom = layout.bottomContentPadding),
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

                // Live Batch Metadata Scrape Banner
                if (scrapeState.isScraping) {
                    item {
                        Surface(
                            shape = RoundedCornerShape(22.dp),
                            color = Color(0x1F8B5CF6),
                            border = BorderStroke(1.dp, Color(0x558B5CF6))
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(14.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                CircularProgressIndicator(color = Color(0xFF8B5CF6), strokeWidth = 2.5.dp, modifier = Modifier.size(22.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = "正在刮削元数据 · ${scrapeState.processedCount}/${scrapeState.totalCount}（已更新 ${scrapeState.updatedCount} 首）",
                                        style = MaterialTheme.typography.titleSmall,
                                        color = Color(0xFF7C3AED)
                                    )
                                    if (scrapeState.currentSongTitle.isNotBlank()) {
                                        Text(
                                            text = scrapeState.currentSongTitle,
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
                                            runCatching { repo.api.stopBatchScrape() }
                                            scrapeState = runCatching { repo.api.getScrapeStatus() }.getOrDefault(scrapeState)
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
                            onScrapeDir = { scrapeSourceTarget = source },
                            onDelete = {
                                scope.launch { repo.deleteStorageSource(source.id) }
                            }
                        )
                    }
                }
            }
        } else {
            // Unified Transfer Center (Cloud Upload/Transfer Tasks + Native Offline Library + Upload History)
            val allTasks = remember(downloadTasks) { downloadTasks.values.sortedByDescending { it.updatedAt } }
            val activeTasks = remember(allTasks) { allTasks.filter { it.status == DownloadStatus.DOWNLOADING } }
            val completedTasks = remember(allTasks) { allTasks.filter { it.status == DownloadStatus.COMPLETED } }
            val completedSongs = remember(completedTasks) { completedTasks.map { it.song } }

            LazyColumn(
                contentPadding = PaddingValues(bottom = 180.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                // Cloud Upload / Transfer Queue (merged cleanly into Transfer Center!)
                if (kugouTransfers.isNotEmpty()) {
                    item {
                        Text(
                            "云盘转存 / 上传进度 (${kugouTransfers.size})",
                            style = MaterialTheme.typography.titleMedium,
                            color = colors.textPrimary,
                            modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp)
                        )
                    }
                    items(kugouTransfers.take(12), key = { "tr_${it.id}" }) { task ->
                        Surface(
                            onClick = {
                                val sid = task.songId
                                if (task.status == "completed" && !sid.isNullOrBlank()) {
                                    scope.launch {
                                        runCatching { repo.api.getSong(sid) }
                                            .onSuccess { song -> onPlaySong(song, listOf(song)) }
                                    }
                                }
                            },
                            shape = RoundedCornerShape(18.dp),
                            color = colors.surface,
                            border = BorderStroke(1.dp, colors.borderSubtle),
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 20.dp)
                        ) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                    com.musecenter.android.ui.components.MuseArtwork(
                                        url = task.coverUrl,
                                        seed = "kt:${task.id}",
                                        contentDescription = task.title,
                                        modifier = Modifier.size(42.dp).clip(RoundedCornerShape(10.dp))
                                    )
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(task.title, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = colors.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text("${task.artist} → ${task.sourceName}${task.targetPath}", fontSize = 11.sp, color = colors.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                    val stColor = when (task.status) {
                                        "completed" -> colors.success
                                        "failed" -> colors.danger
                                        else -> colors.accent
                                    }
                                    Text(
                                        text = when (task.status) {
                                            "completed" -> "已入库"
                                            "failed" -> "失败"
                                            else -> "${task.progress}%"
                                        },
                                        style = MonoNumberStyle.copy(fontSize = 11.sp, fontWeight = FontWeight.Bold),
                                        color = stColor
                                    )
                                    if (isAdmin && !task.isActive) {
                                        IconButton(
                                            onClick = {
                                                scope.launch {
                                                    runCatching { repo.api.deleteKugouTransfer(task.id) }
                                                    kugouTransfers = kugouTransfers.filterNot { it.id == task.id }
                                                }
                                            },
                                            modifier = Modifier.size(26.dp)
                                        ) {
                                            Icon(Icons.Rounded.Close, contentDescription = "清除", tint = colors.textMuted, modifier = Modifier.size(15.dp))
                                        }
                                    }
                                }
                                if (task.isActive) {
                                    LinearProgressIndicator(
                                        progress = { (task.progress / 100f).coerceIn(0f, 1f) },
                                        modifier = Modifier.fillMaxWidth().clip(CircleShape)
                                    )
                                }
                                Text(
                                    text = task.error ?: buildString {
                                        append(task.stageMessage)
                                        if (!task.resolvedExt.isNullOrBlank()) append(" · ${task.resolvedExt.uppercase()}")
                                        if (task.fileSize > 0L) append(" · ${formatFileSize(task.fileSize)}")
                                    },
                                    fontSize = 11.sp,
                                    color = if (task.status == "failed") colors.danger else colors.textSecondary,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                }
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

    scrapeSourceTarget?.let { src ->
        DirectoryScrapeDialog(
            source = src,
            repo = repo,
            onDismiss = { scrapeSourceTarget = null },
            onStarted = { st ->
                scrapeState = st
                scrapeSourceTarget = null
            }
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
    onScrapeDir: () -> Unit,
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
                    TextButton(onClick = onScrapeDir) {
                        Icon(Icons.Rounded.AutoFixHigh, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("目录刮削")
                    }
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

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddStorageSourceDialog(
    repo: MuseRepository,
    onDismiss: () -> Unit
) {
    val colors = LocalMuseColors.current
    val scope = rememberCoroutineScope()

    val protocols = remember {
        listOf(
            Triple("webdav", "WebDAV", Icons.Rounded.Cloud),
            Triple("smb", "SMB", Icons.Rounded.Dns),
            Triple("sftp", "SFTP", Icons.Rounded.Security),
            Triple("ftp", "FTP", Icons.Rounded.Lan),
            Triple("local", "本地", Icons.Rounded.Folder)
        )
    }

    var name by remember { mutableStateOf("") }
    var type by remember { mutableStateOf("webdav") }
    var host by remember { mutableStateOf("") }
    var port by remember { mutableStateOf("5005") }
    var rootMount by remember { mutableStateOf("/dav") }
    var shareName by remember { mutableStateOf("") }
    var path by remember { mutableStateOf("/") }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var workgroup by remember { mutableStateOf("") }
    var useHttps by remember { mutableStateOf(false) }
    var skipCertVerify by remember { mutableStateOf(false) }
    var showAdvanced by remember { mutableStateOf(false) }
    var showBrowser by remember { mutableStateOf(false) }

    var testResult by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun selectProtocol(nextType: String) {
        if (nextType == type) return
        type = nextType
        testResult = null
        showAdvanced = false
        when (nextType) {
            "webdav" -> {
                port = if (useHttps) "443" else "5005"
                if (rootMount.isBlank()) rootMount = "/dav"
                if (path.isBlank()) path = "/"
            }
            "smb" -> {
                port = "445"
                if (path.isBlank()) path = "/"
            }
            "sftp" -> {
                port = "22"
                if (path.isBlank()) path = "/"
            }
            "ftp" -> {
                port = "21"
                if (path.isBlank()) path = "/"
            }
            "local" -> {
                if (path == "/") path = ""
            }
        }
    }

    fun buildConfig(): JSONObject {
        if (type == "local") {
            return JSONObject().put("path", path.trim())
        }
        // Gracefully parse if the user pasted a full URL (e.g. https://host:5244/dav) into host
        var cleanHost = host.trim()
        var effectiveHttps = useHttps
        var effectivePort = port.trim().toIntOrNull()
        var effectiveRoot = rootMount.trim()
        if (type == "webdav" && (cleanHost.startsWith("http://", true) || cleanHost.startsWith("https://", true))) {
            runCatching {
                val uri = java.net.URI(cleanHost)
                effectiveHttps = uri.scheme.equals("https", true)
                if (!uri.host.isNullOrBlank()) cleanHost = uri.host
                if (uri.port > 0) effectivePort = uri.port
                if (!uri.path.isNullOrBlank() && uri.path != "/") effectiveRoot = uri.path
            }
        } else {
            cleanHost = cleanHost.removePrefix("\\\\").removePrefix("//").trimEnd('/')
        }

        return JSONObject().apply {
            put("host", cleanHost)
            when (type) {
                "webdav" -> {
                    put("port", effectivePort ?: if (effectiveHttps) 443 else 5005)
                    put("secure", effectiveHttps)
                    put("skipCertVerify", skipCertVerify)
                    put("root", effectiveRoot.ifBlank { "/dav" })
                    put("path", path.trim().ifBlank { "/" })
                }
                "smb" -> {
                    put("port", effectivePort ?: 445)
                    if (shareName.isNotBlank()) put("share", shareName.trim())
                    put("path", path.trim().ifBlank { "/" })
                    if (workgroup.isNotBlank()) put("workgroup", workgroup.trim())
                }
                "sftp" -> {
                    put("port", effectivePort ?: 22)
                    put("path", path.trim().ifBlank { "/" })
                }
                "ftp" -> {
                    put("port", effectivePort ?: 21)
                    put("path", path.trim().ifBlank { "/" })
                }
            }
            if (username.isNotBlank()) put("username", username.trim())
            if (password.isNotBlank()) put("password", password)
        }
    }

    val canTest = !busy && when (type) {
        "local" -> path.isNotBlank()
        "smb" -> host.isNotBlank() && shareName.isNotBlank()
        else -> host.isNotBlank()
    }
    val canBrowse = !busy && when (type) {
        "local" -> true
        else -> host.isNotBlank()
    }
    val canSave = !busy && name.isNotBlank() && canTest

    ModalBottomSheet(
        onDismissRequest = { if (!busy) onDismiss() },
        containerColor = colors.surface,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("添加存储源", style = MaterialTheme.typography.titleLarge, color = colors.textPrimary)
                Text("支持 5 种协议", fontSize = 11.sp, color = colors.textSecondary)
            }

            // 5-protocol selector row
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                protocols.forEach { (id, label, icon) ->
                    val selected = type == id
                    Surface(
                        onClick = { selectProtocol(id) },
                        shape = RoundedCornerShape(14.dp),
                        color = if (selected) colors.accent.copy(alpha = 0.14f) else colors.chipBackground.copy(alpha = 0.7f),
                        border = BorderStroke(
                            width = if (selected) 1.5.dp else 1.dp,
                            color = if (selected) colors.accent else colors.borderSubtle
                        ),
                        modifier = Modifier.weight(1f)
                    ) {
                        Column(
                            modifier = Modifier.padding(vertical = 9.dp, horizontal = 2.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Icon(
                                icon,
                                contentDescription = label,
                                tint = if (selected) colors.accent else colors.textSecondary,
                                modifier = Modifier.size(18.dp)
                            )
                            Text(
                                text = label,
                                fontSize = 10.5.sp,
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                color = if (selected) colors.accent else colors.textSecondary,
                                maxLines = 1
                            )
                        }
                    }
                }
            }

            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                label = { Text("存储源名称") },
                placeholder = { Text("例如：家庭 NAS / Alist 云盘") },
                singleLine = true,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth()
            )

            if (type == "local") {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedTextField(
                        value = path,
                        onValueChange = { path = it },
                        label = { Text("服务器本地路径") },
                        placeholder = { Text("/var/media/music") },
                        singleLine = true,
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.weight(1f)
                    )
                    FilledTonalButton(
                        enabled = canBrowse,
                        onClick = { showBrowser = true },
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.height(54.dp)
                    ) {
                        Icon(Icons.Rounded.FolderOpen, contentDescription = null, modifier = Modifier.size(18.dp))
                    }
                }
            } else {
                // Host + Port row
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    OutlinedTextField(
                        value = host,
                        onValueChange = { host = it },
                        label = { Text("主机 / IP") },
                        placeholder = { Text(if (type == "smb") "192.168.1.100" else "example.com") },
                        singleLine = true,
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.weight(1.9f)
                    )
                    OutlinedTextField(
                        value = port,
                        onValueChange = { if (it.all(Char::isDigit) && it.length <= 5) port = it },
                        label = { Text("端口") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.weight(1f)
                    )
                }

                // Username + Password row
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    OutlinedTextField(
                        value = username,
                        onValueChange = { username = it },
                        label = { Text("用户名") },
                        singleLine = true,
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it },
                        label = { Text("密码") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.weight(1f)
                    )
                }

                if (type == "webdav") {
                    OutlinedTextField(
                        value = rootMount,
                        onValueChange = { rootMount = it },
                        label = { Text("挂载根路径") },
                        placeholder = { Text("/dav 或 /remote.php/webdav") },
                        singleLine = true,
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                if (type == "smb") {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedTextField(
                            value = shareName,
                            onValueChange = { shareName = it },
                            label = { Text("共享名 (Share)") },
                            placeholder = { Text("点右侧可自动发现共享") },
                            singleLine = true,
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.weight(1f)
                        )
                        FilledTonalButton(
                            enabled = canBrowse,
                            onClick = { showBrowser = true },
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.height(54.dp)
                        ) {
                            Icon(Icons.Rounded.TravelExplore, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("发现", fontSize = 12.sp)
                        }
                    }
                }

                // Remote Path + Browse button
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedTextField(
                        value = path,
                        onValueChange = { path = it },
                        label = { Text(if (type == "smb") "共享子路径" else "目录路径") },
                        placeholder = { Text("/") },
                        singleLine = true,
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.weight(1f)
                    )
                    FilledTonalButton(
                        enabled = canBrowse,
                        onClick = { showBrowser = true },
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.height(54.dp)
                    ) {
                        Icon(Icons.Rounded.FolderOpen, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("浏览", fontSize = 12.sp)
                    }
                }

                // Collapsible Advanced Options for WebDAV & SMB
                if (type == "webdav" || type == "smb") {
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .clickable { showAdvanced = !showAdvanced }
                            .padding(vertical = 4.dp, horizontal = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            if (showAdvanced) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                            contentDescription = null,
                            tint = colors.accent,
                            modifier = Modifier.size(18.dp)
                        )
                        Text("高级选项", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = colors.accent)
                    }

                    if (showAdvanced) {
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = colors.chipBackground.copy(alpha = 0.65f),
                            border = BorderStroke(1.dp, colors.borderSubtle),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (type == "webdav") {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text("使用 HTTPS 加密连接", fontSize = 13.sp, color = colors.textPrimary)
                                        Switch(
                                            checked = useHttps,
                                            onCheckedChange = { checked ->
                                                useHttps = checked
                                                if (checked && port == "5005") port = "443"
                                                else if (!checked && port == "443") port = "5005"
                                            }
                                        )
                                    }
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text("忽略自签名证书校验", fontSize = 13.sp, color = colors.textSecondary)
                                        Switch(checked = skipCertVerify, onCheckedChange = { skipCertVerify = it })
                                    }
                                } else if (type == "smb") {
                                    OutlinedTextField(
                                        value = workgroup,
                                        onValueChange = { workgroup = it },
                                        label = { Text("Workgroup / 域（可选）") },
                                        placeholder = { Text("WORKGROUP") },
                                        singleLine = true,
                                        shape = RoundedCornerShape(12.dp),
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                }
                            }
                        }
                    }
                }
            }

            testResult?.let { (ok, msg) ->
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = if (ok) colors.success.copy(alpha = 0.12f) else colors.danger.copy(alpha = 0.12f),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = if (ok) "✓ $msg" else "✗ $msg",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        color = if (ok) colors.success else colors.danger,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                    )
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                OutlinedButton(
                    enabled = canTest,
                    onClick = {
                        scope.launch {
                            busy = true
                            testResult = null
                            runCatching { repo.api.testStorageSource(type, buildConfig()) }
                                .onSuccess { (ok, msg) -> testResult = ok to msg }
                                .onFailure { testResult = false to (it.message ?: "连接失败") }
                            busy = false
                        }
                    },
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.weight(1f).height(48.dp)
                ) {
                    Text("测试连接", fontWeight = FontWeight.SemiBold)
                }
                Button(
                    enabled = canSave,
                    onClick = {
                        scope.launch {
                            busy = true
                            val res = repo.addStorageSource(name.trim(), type, buildConfig())
                            busy = false
                            if (res.isSuccess) onDismiss()
                        }
                    },
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.weight(1.3f).height(48.dp)
                ) {
                    if (busy) {
                        CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                    } else {
                        Text("添加存储源", fontWeight = FontWeight.Bold)
                    }
                }
            }
            Spacer(Modifier.height(14.dp))
        }
    }

    if (showBrowser) {
        RemoteStorageBrowseDialog(
            repo = repo,
            type = type,
            baseConfig = buildConfig(),
            initialShare = shareName,
            initialPath = path.ifBlank { "/" },
            onSelect = { pickedShare, pickedPath ->
                if (!pickedShare.isNullOrBlank()) shareName = pickedShare
                path = pickedPath
                showBrowser = false
            },
            onDismiss = { showBrowser = false }
        )
    }
}

@Composable
private fun RemoteStorageBrowseDialog(
    repo: MuseRepository,
    type: String,
    baseConfig: JSONObject,
    initialShare: String,
    initialPath: String,
    onSelect: (share: String?, path: String) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = LocalMuseColors.current
    val scope = rememberCoroutineScope()
    var currentShare by remember { mutableStateOf(initialShare) }
    var currentPath by remember { mutableStateOf(if (type == "smb" && initialShare.isBlank()) "/" else initialPath) }
    var entries by remember { mutableStateOf<List<MuseApiClient.RemoteBrowseEntry>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    fun loadDir(share: String, target: String) {
        scope.launch {
            loading = true
            errorMsg = null
            val cfg = JSONObject(baseConfig.toString()).apply {
                if (type == "smb") {
                    if (share.isBlank()) remove("share") else put("share", share)
                }
                put("path", "/")
            }
            runCatching { repo.api.browseStorage(type, cfg, target) }
                .onSuccess { list ->
                    entries = list.filter { it.type == "dir" || it.type == "share" }
                }
                .onFailure { err ->
                    entries = emptyList()
                    errorMsg = err.message ?: "无法读取远程目录"
                }
            loading = false
        }
    }

    LaunchedEffect(Unit) {
        loadDir(currentShare, currentPath)
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Column {
                Text(
                    text = if (type == "smb" && currentShare.isBlank()) "选择 SMB 共享" else "选择远程目录",
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = if (type == "smb" && currentShare.isNotBlank()) "共享: $currentShare · $currentPath" else currentPath,
                    fontSize = 11.sp,
                    color = colors.textSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                val canGoUp = currentPath != "/" || (type == "smb" && currentShare.isNotBlank())
                if (canGoUp) {
                    TextButton(
                        onClick = {
                            if (currentPath == "/" && type == "smb" && currentShare.isNotBlank()) {
                                currentShare = ""
                                loadDir("", "/")
                            } else {
                                val parent = currentPath.trimEnd('/').substringBeforeLast('/', "").ifBlank { "/" }
                                currentPath = parent
                                loadDir(currentShare, parent)
                            }
                        }
                    ) {
                        Icon(Icons.Rounded.ArrowUpward, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("返回上一级")
                    }
                }
                when {
                    loading -> Box(Modifier.fillMaxWidth().height(120.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.size(24.dp))
                    }
                    errorMsg != null -> Text(errorMsg!!, color = colors.danger, fontSize = 12.sp)
                    entries.isEmpty() -> Text("当前目录下没有子文件夹", color = colors.textSecondary, fontSize = 12.sp)
                    else -> LazyColumn(modifier = Modifier.heightIn(max = 260.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        items(entries, key = { "${it.type}:${it.path}:${it.name}" }) { item ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .clickable {
                                        if (item.type == "share") {
                                            currentShare = item.name
                                            currentPath = "/"
                                            loadDir(item.name, "/")
                                        } else {
                                            val next = if (type == "local") {
                                                item.path
                                            } else {
                                                val base = currentPath.trimEnd('/')
                                                "$base/${item.name}".replace("//", "/")
                                            }
                                            currentPath = next
                                            loadDir(currentShare, next)
                                        }
                                    }
                                    .padding(horizontal = 10.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Icon(
                                    if (item.type == "share") Icons.Rounded.Dns else Icons.Rounded.Folder,
                                    contentDescription = null,
                                    tint = colors.accent,
                                    modifier = Modifier.size(20.dp)
                                )
                                Text(item.name, fontSize = 13.5.sp, color = colors.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !(type == "smb" && currentShare.isBlank()),
                onClick = { onSelect(currentShare.ifBlank { null }, currentPath) }
            ) {
                Text("选择此目录")
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } }
    )
}

@Composable
private fun DirectoryScrapeDialog(
    source: StorageSource,
    repo: MuseRepository,
    onDismiss: () -> Unit,
    onStarted: (ScrapeStateInfo) -> Unit
) {
    val colors = LocalMuseColors.current
    val layout = LocalAdaptiveLayout.current
    val scope = rememberCoroutineScope()
    var dirs by remember { mutableStateOf<List<ScrapeDirectoryItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var selectedPath by remember { mutableStateOf("/") }
    var mode by remember { mutableStateOf("fill_missing") }
    var includeLyrics by remember { mutableStateOf(false) }
    var starting by remember { mutableStateOf(false) }

    LaunchedEffect(source.id) {
        loading = true
        dirs = runCatching { repo.api.getScrapeDirectories(source.id) }.getOrDefault(emptyList())
        loading = false
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("按目录批量刮削 · ${source.name}", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = mode == "fill_missing", onClick = { mode = "fill_missing" }, label = { Text("仅补全缺失", fontSize = 12.sp) })
                    FilterChip(selected = mode == "overwrite", onClick = { mode = "overwrite" }, label = { Text("覆盖更新", fontSize = 12.sp) })
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = includeLyrics, onCheckedChange = { includeLyrics = it })
                    Text("同时补全缺失歌词", fontSize = 12.sp)
                }
                Text("选择目标目录：", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = colors.accent)
                if (loading) {
                    CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
                } else {
                    LazyColumn(modifier = Modifier.heightIn(max = 220.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        item {
                            Row(
                                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable { selectedPath = "/" }.padding(vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                RadioButton(selected = selectedPath == "/", onClick = { selectedPath = "/" })
                                Column {
                                    Text("整个存储源（根目录 /）", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                    Text("共 ${dirs.sumOf { it.songCount }} 首 · 待补全 ${dirs.sumOf { it.missingMetaCount }} 首", fontSize = 11.sp, color = colors.textSecondary)
                                }
                            }
                        }
                        items(dirs, key = { it.path }) { d ->
                            Row(
                                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable { selectedPath = d.path }.padding(vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                RadioButton(selected = selectedPath == d.path, onClick = { selectedPath = d.path })
                                Column {
                                    Text(d.path, fontSize = 12.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text("${d.songCount} 首 · 待补全 ${d.missingMetaCount} 首", fontSize = 11.sp, color = colors.textSecondary)
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !starting,
                onClick = {
                    scope.launch {
                        starting = true
                        runCatching {
                            repo.api.startBatchScrape(
                                sourceId = source.id,
                                targetPath = selectedPath,
                                mode = mode,
                                includeCover = true,
                                includeLyrics = includeLyrics
                            )
                        }.onSuccess { st ->
                            repo.emitToast("已启动目录刮削（共 ${st.totalCount} 首）", ToastStyle.INFO)
                            onStarted(st)
                        }.onFailure {
                            repo.emitToast(it.message ?: "启动刮削失败", ToastStyle.ERROR)
                        }
                        starting = false
                    }
                }
            ) { Text(if (starting) "启动中..." else "开始刮削") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } }
    )
}
