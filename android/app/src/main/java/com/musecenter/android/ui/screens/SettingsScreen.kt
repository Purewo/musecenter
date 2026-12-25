package com.musecenter.android.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.BuildConfig
import com.musecenter.android.data.model.ThemeMode
import com.musecenter.android.data.model.ToastStyle
import com.musecenter.android.data.model.TransportMode
import com.musecenter.android.data.model.formatFileSize
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.player.AudioCacheHolder
import com.musecenter.android.player.PlaybackUiState
import com.musecenter.android.ui.theme.LocalMuseColors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun SettingsScreen(
    repo: MuseRepository,
    playback: PlaybackUiState,
    themeMode: ThemeMode,
    onBack: () -> Unit,
    onSelectTransport: (TransportMode) -> Unit,
    onSelectTheme: (ThemeMode) -> Unit,
    onLoggedOut: () -> Unit
) {
    val colors = LocalMuseColors.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val serverUrl by repo.serverUrl.collectAsStateWithLifecycle()
    val user by repo.currentUser.collectAsStateWithLifecycle()

    var cacheBytes by remember { mutableLongStateOf(0L) }
    var offlineBytes by remember { mutableLongStateOf(0L) }
    var showServerDialog by remember { mutableStateOf(false) }

    var oldPwd by remember { mutableStateOf("") }
    var newPwd by remember { mutableStateOf("") }
    var pwdBusy by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        cacheBytes = withContext(Dispatchers.IO) { AudioCacheHolder.cacheSizeBytes(context) }
        offlineBytes = withContext(Dispatchers.IO) { repo.downloads.totalOfflineBytes() }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding()
    ) {
        // Top AppBar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.Rounded.ArrowBackIosNew, contentDescription = "返回", tint = colors.textPrimary, modifier = Modifier.size(20.dp))
            }
            Text("设置", style = MaterialTheme.typography.headlineSmall, color = colors.textPrimary)
        }

        LazyColumn(
            contentPadding = PaddingValues(start = 20.dp, end = 20.dp, bottom = 180.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // Server Card
            item {
                SettingsSectionCard(title = "服务器连接") {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("当前后端地址", style = MaterialTheme.typography.titleSmall, color = colors.textPrimary)
                            Text(serverUrl.ifBlank { "未配置" }, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                        }
                        FilledTonalButton(onClick = { showServerDialog = true }) {
                            Text("更换")
                        }
                    }
                }
            }

            // Playback Transport Mode
            item {
                SettingsSectionCard(title = "播放与传输模式") {
                    TransportMode.entries.forEach { mode ->
                        val selected = mode == playback.transportMode
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            RadioButton(selected = selected, onClick = { onSelectTransport(mode) })
                            Column(modifier = Modifier.weight(1f)) {
                                Text(mode.label, style = MaterialTheme.typography.titleSmall, color = colors.textPrimary)
                                Text(mode.subtitle, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                            }
                        }
                    }
                }
            }

            // Theme
            item {
                SettingsSectionCard(title = "界面主题") {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        ThemeMode.entries.forEach { m ->
                            FilterChip(
                                selected = m == themeMode,
                                onClick = { onSelectTheme(m) },
                                label = { Text(m.label, fontSize = 12.sp) },
                                modifier = Modifier.weight(1f)
                            )
                        }
                    }
                }
            }

            // Storage & Cache
            item {
                SettingsSectionCard(title = "缓存与离线空间") {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("音频流式缓存 (ExoPlayer)", style = MaterialTheme.typography.titleSmall, color = colors.textPrimary)
                            Text("已用 ${formatFileSize(cacheBytes)}（上限 512 MB）", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                        }
                        TextButton(onClick = {
                            scope.launch {
                                withContext(Dispatchers.IO) { AudioCacheHolder.clearCache(context) }
                                cacheBytes = 0L
                                repo.emitToast("音频流式缓存已清理", ToastStyle.SUCCESS)
                            }
                        }) {
                            Text("清理")
                        }
                    }
                    HorizontalDivider(color = colors.borderSubtle, modifier = Modifier.padding(vertical = 6.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("本机离线歌曲", style = MaterialTheme.typography.titleSmall, color = colors.textPrimary)
                            Text("已用 ${formatFileSize(offlineBytes)}", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                        }
                        TextButton(onClick = {
                            repo.downloads.clearAllOffline()
                            offlineBytes = 0L
                            repo.emitToast("已清空所有离线歌曲", ToastStyle.INFO)
                        }) {
                            Text("清空", color = colors.danger)
                        }
                    }
                }
            }

            // Change Password (logged-in users)
            if (user != null) {
                item {
                    SettingsSectionCard(title = "修改密码") {
                        OutlinedTextField(
                            value = oldPwd,
                            onValueChange = { oldPwd = it },
                            label = { Text("当前密码") },
                            visualTransformation = PasswordVisualTransformation(),
                            singleLine = true,
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(Modifier.height(10.dp))
                        OutlinedTextField(
                            value = newPwd,
                            onValueChange = { newPwd = it },
                            label = { Text("新密码（6–128 位）") },
                            visualTransformation = PasswordVisualTransformation(),
                            singleLine = true,
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(Modifier.height(12.dp))
                        Button(
                            enabled = !pwdBusy && oldPwd.isNotBlank() && newPwd.length >= 6,
                            shape = RoundedCornerShape(14.dp),
                            onClick = {
                                scope.launch {
                                    pwdBusy = true
                                    runCatching { repo.api.changePassword(oldPwd, newPwd) }
                                        .onSuccess {
                                            repo.emitToast("密码已修改，请重新登录", ToastStyle.SUCCESS)
                                            repo.logout()
                                            onLoggedOut()
                                        }
                                        .onFailure { repo.emitToast(it.message ?: "修改失败", ToastStyle.ERROR) }
                                    pwdBusy = false
                                }
                            }
                        ) {
                            Text("确认修改密码")
                        }
                    }
                }
            }

            // About
            item {
                SettingsSectionCard(title = "关于净界") {
                    Text(
                        text = "MuseCenter Native Android v${BuildConfig.VERSION_NAME}",
                        style = MaterialTheme.typography.titleSmall,
                        color = colors.textPrimary
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = "「这不仅仅是一个播放器，更是心灵的归宿与冥想的净界。」\n采用 Kotlin + Jetpack Compose + Media3 原生重构，彻底告别网页套壳。",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textSecondary,
                        lineHeight = 19.sp
                    )
                }
            }
        }
    }

    if (showServerDialog) {
        var newUrl by remember { mutableStateOf(serverUrl) }
        var busy by remember { mutableStateOf(false) }
        var err by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { showServerDialog = false },
            title = { Text("更换 MuseCenter 服务器", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = newUrl,
                        onValueChange = { newUrl = it; err = null },
                        label = { Text("服务器地址") },
                        singleLine = true
                    )
                    err?.let { Text(it, color = colors.danger, fontSize = 12.sp) }
                }
            },
            confirmButton = {
                Button(
                    enabled = !busy && newUrl.isNotBlank(),
                    onClick = {
                        scope.launch {
                            busy = true
                            val res = repo.setServer(newUrl)
                            busy = false
                            res.onSuccess { ms ->
                                repo.emitToast("已连接新服务器 (${ms}ms)", ToastStyle.SUCCESS)
                                showServerDialog = false
                                onLoggedOut()
                            }.onFailure {
                                err = it.message ?: "连接失败"
                            }
                        }
                    }
                ) { Text("连接并切换") }
            },
            dismissButton = { TextButton(onClick = { showServerDialog = false }) { Text("取消") } }
        )
    }
}

@Composable
private fun SettingsSectionCard(
    title: String,
    content: @Composable ColumnScope.() -> Unit
) {
    val colors = LocalMuseColors.current
    Surface(
        shape = RoundedCornerShape(24.dp),
        color = colors.surface,
        border = BorderStroke(1.dp, colors.borderSubtle),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(18.dp)) {
            Text(title, style = MaterialTheme.typography.labelLarge, color = colors.accent)
            Spacer(Modifier.height(10.dp))
            content()
        }
    }
}
