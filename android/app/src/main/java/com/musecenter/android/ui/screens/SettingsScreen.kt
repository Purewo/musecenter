package com.musecenter.android.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.BuildConfig
import com.musecenter.android.data.model.ThemeMode
import com.musecenter.android.data.model.ToastStyle
import com.musecenter.android.data.model.TransportMode
import com.musecenter.android.data.model.formatFileSize
import com.musecenter.android.data.network.MuseApiClient
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.player.AudioCacheHolder
import com.musecenter.android.player.PlaybackUiState
import com.musecenter.android.ui.theme.LocalMuseColors
import com.musecenter.android.ui.theme.MuseGradients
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

    var externalSources by remember { mutableStateOf<List<MuseApiClient.ExternalSourceInfo>>(emptyList()) }
    var externalLoading by remember { mutableStateOf(true) }
    var editingExternalSource by remember { mutableStateOf<MuseApiClient.ExternalSourceInfo?>(null) }

    var oldPwd by remember { mutableStateOf("") }
    var newPwd by remember { mutableStateOf("") }
    var pwdBusy by remember { mutableStateOf(false) }

    fun refreshExternalSources() {
        scope.launch {
            externalLoading = true
            runCatching { repo.api.getExternalSources(probe = true) }
                .onSuccess { externalSources = it }
            externalLoading = false
        }
    }

    LaunchedEffect(Unit) {
        cacheBytes = withContext(Dispatchers.IO) { AudioCacheHolder.cacheSizeBytes(context) }
        offlineBytes = withContext(Dispatchers.IO) { repo.downloads.totalOfflineBytes() }
        refreshExternalSources()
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

            // External Music Sources (Optional pluggable providers such as KuGouMusicApi)
            item {
                SettingsSectionCard(title = "外部源") {
                    if (externalLoading && externalSources.isEmpty()) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            CircularProgressIndicator(strokeWidth = 2.dp, color = colors.accent, modifier = Modifier.size(18.dp))
                            Text("正在检测外部源状态...", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                        }
                    } else {
                        val listToShow = externalSources.ifEmpty {
                            listOf(
                                MuseApiClient.ExternalSourceInfo(
                                    provider = "kugou",
                                    name = "酷狗音乐",
                                    subtitle = "在线搜歌 · 评论 · 双轨伴奏 · 元数据刮削",
                                    bound = false,
                                    enabled = false,
                                    online = false,
                                    latencyMs = null,
                                    hasSessionCookie = false
                                )
                            )
                        }
                        listToShow.forEachIndexed { idx, src ->
                            if (idx > 0) {
                                HorizontalDivider(color = colors.borderSubtle, modifier = Modifier.padding(vertical = 10.dp))
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(42.dp)
                                        .clip(RoundedCornerShape(14.dp))
                                        .background(MuseGradients.CyanDiscover),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        Icons.Rounded.Hub,
                                        contentDescription = null,
                                        tint = Color.White,
                                        modifier = Modifier.size(21.dp)
                                    )
                                }
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        Text(
                                            text = src.name,
                                            style = MaterialTheme.typography.titleSmall,
                                            color = colors.textPrimary,
                                            fontWeight = FontWeight.Bold
                                        )
                                        val (pillText, pillFg, pillBg) = when {
                                            src.bound && src.online -> Triple(
                                                if (src.latencyMs != null) "已绑定 · ${src.latencyMs}ms" else "已绑定 · 在线",
                                                colors.success,
                                                colors.success.copy(alpha = 0.14f)
                                            )
                                            src.bound -> Triple(
                                                "已绑定 · 离线",
                                                Color(0xFFF59E0B),
                                                Color(0x24F59E0B)
                                            )
                                            else -> Triple(
                                                "未绑定",
                                                colors.textMuted,
                                                colors.chipBackground
                                            )
                                        }
                                        Box(
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .background(pillBg)
                                                .padding(horizontal = 7.dp, vertical = 2.dp)
                                        ) {
                                            Text(
                                                text = pillText,
                                                color = pillFg,
                                                fontSize = 10.sp,
                                                fontWeight = FontWeight.Bold
                                            )
                                        }
                                    }
                                    Text(
                                        text = if (src.bound && src.baseUrl.isNotBlank()) src.baseUrl else src.subtitle,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = colors.textSecondary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                if (user?.isAdmin == true) {
                                    if (src.bound) {
                                        FilledTonalButton(
                                            onClick = { editingExternalSource = src },
                                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp)
                                        ) {
                                            Text("管理", fontSize = 12.5.sp)
                                        }
                                    } else {
                                        Button(
                                            onClick = { editingExternalSource = src },
                                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp)
                                        ) {
                                            Text("绑定", fontSize = 12.5.sp)
                                        }
                                    }
                                }
                            }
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

    editingExternalSource?.let { target ->
        ExternalSourceBindDialog(
            source = target,
            repo = repo,
            onDismiss = { editingExternalSource = null },
            onUpdated = { updated ->
                externalSources = if (externalSources.any { it.provider == updated.provider }) {
                    externalSources.map { if (it.provider == updated.provider) updated else it }
                } else {
                    listOf(updated)
                }
                editingExternalSource = null
            }
        )
    }
}

@Composable
private fun ExternalSourceBindDialog(
    source: MuseApiClient.ExternalSourceInfo,
    repo: MuseRepository,
    onDismiss: () -> Unit,
    onUpdated: (MuseApiClient.ExternalSourceInfo) -> Unit
) {
    val colors = LocalMuseColors.current
    val scope = rememberCoroutineScope()
    var baseUrl by remember(source.provider) {
        mutableStateOf(source.baseUrl.ifBlank { source.defaultBaseUrl })
    }
    var cookiesFile by remember(source.provider) { mutableStateOf(source.cookiesFile) }
    var showAdvanced by remember(source.provider) { mutableStateOf(false) }
    var testing by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var testResult by remember { mutableStateOf<MuseApiClient.ExternalSourceTestResult?>(null) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = { if (!saving) onDismiss() },
        title = {
            Text(
                text = if (source.bound) "管理${source.name}外部源" else "绑定${source.name}外部源",
                fontWeight = FontWeight.Bold
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = baseUrl,
                    onValueChange = {
                        baseUrl = it
                        errorMsg = null
                        testResult = null
                    },
                    label = { Text("服务地址") },
                    placeholder = { Text("http://127.0.0.1:13500") },
                    singleLine = true,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth()
                )

                // Collapsible optional server cookie path so normal binding stays 1-field clean
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .clickable { showAdvanced = !showAdvanced }
                        .padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "高级选项（Cookie 路径）",
                        fontSize = 12.sp,
                        color = colors.textSecondary
                    )
                    Icon(
                        if (showAdvanced) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                        contentDescription = null,
                        tint = colors.textMuted,
                        modifier = Modifier.size(18.dp)
                    )
                }

                if (showAdvanced) {
                    OutlinedTextField(
                        value = cookiesFile,
                        onValueChange = { cookiesFile = it },
                        label = { Text("服务端 Cookie 文件路径（可选）") },
                        singleLine = true,
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                // Live test connection row
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    OutlinedButton(
                        enabled = !testing && !saving && baseUrl.isNotBlank(),
                        shape = RoundedCornerShape(12.dp),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                        onClick = {
                            scope.launch {
                                testing = true
                                errorMsg = null
                                runCatching {
                                    repo.api.testExternalSource(
                                        provider = source.provider,
                                        baseUrl = baseUrl,
                                        cookiesFile = cookiesFile.ifBlank { null }
                                    )
                                }.onSuccess { res ->
                                    testResult = res
                                    if (!res.online) errorMsg = res.error ?: "连接失败"
                                }.onFailure { err ->
                                    errorMsg = err.message ?: "测试失败"
                                }
                                testing = false
                            }
                        }
                    ) {
                        if (testing) {
                            CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.size(14.dp))
                            Spacer(Modifier.width(6.dp))
                        }
                        Text(if (testing) "测试中..." else "测试连接", fontSize = 12.5.sp)
                    }

                    if (source.bound) {
                        TextButton(
                            enabled = !saving && !testing,
                            onClick = {
                                scope.launch {
                                    saving = true
                                    runCatching { repo.api.unbindExternalSource(source.provider) }
                                        .onSuccess { updated ->
                                            repo.emitToast("已解除${source.name}外部源绑定", ToastStyle.INFO)
                                            onUpdated(updated)
                                        }
                                        .onFailure { err -> errorMsg = err.message ?: "解绑失败" }
                                    saving = false
                                }
                            }
                        ) {
                            Text("解除绑定", color = colors.danger, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }

                testResult?.let { res ->
                    if (res.online) {
                        val msText = res.latencyMs?.let { "${it}ms" } ?: "在线"
                        val cookieText = if (res.hasSessionCookie) " · 已识别 Cookie" else ""
                        Text(
                            text = "连接成功（$msText$cookieText）",
                            color = colors.success,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }

                errorMsg?.let { msg ->
                    Text(msg, color = colors.danger, fontSize = 12.sp)
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !saving && !testing && baseUrl.isNotBlank(),
                onClick = {
                    scope.launch {
                        saving = true
                        errorMsg = null
                        runCatching {
                            repo.api.saveExternalSource(
                                provider = source.provider,
                                baseUrl = baseUrl,
                                enabled = true,
                                cookiesFile = if (showAdvanced) cookiesFile else null
                            )
                        }.onSuccess { updated ->
                            repo.emitToast("${source.name}外部源已绑定", ToastStyle.SUCCESS)
                            onUpdated(updated)
                        }.onFailure { err ->
                            errorMsg = err.message ?: "保存失败"
                        }
                        saving = false
                    }
                }
            ) {
                Text(if (saving) "保存中..." else "保存绑定")
            }
        },
        dismissButton = {
            TextButton(enabled = !saving, onClick = onDismiss) { Text("取消") }
        }
    )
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
