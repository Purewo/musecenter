package com.musecenter.android.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Login
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.automirrored.rounded.QueueMusic
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
import com.musecenter.android.BuildConfig
import com.musecenter.android.data.model.ThemeMode
import com.musecenter.android.data.model.TransportMode
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.player.PlaybackUiState
import com.musecenter.android.ui.components.MuseArtwork
import com.musecenter.android.ui.components.bouncyClickable
import com.musecenter.android.ui.theme.LocalMuseColors
import com.musecenter.android.ui.theme.MuseGradients
import kotlinx.coroutines.launch

@Composable
fun ProfileScreen(
    repo: MuseRepository,
    playback: PlaybackUiState,
    themeMode: ThemeMode,
    onOpenSettings: () -> Unit,
    onOpenFavorites: () -> Unit,
    onOpenPlaylists: () -> Unit,
    onOpenHistory: () -> Unit,
    onOpenOffline: () -> Unit,
    onOpenCloud: () -> Unit,
    onToggleTransport: (TransportMode) -> Unit,
    onSelectTheme: (ThemeMode) -> Unit,
    onRequireLogin: () -> Unit
) {
    val colors = LocalMuseColors.current
    val scope = rememberCoroutineScope()
    val user by repo.currentUser.collectAsStateWithLifecycle()
    val serverUrl by repo.serverUrl.collectAsStateWithLifecycle()
    val summary by repo.collectionSummary.collectAsStateWithLifecycle()
    val favIds by repo.favoriteIds.collectAsStateWithLifecycle()
    val playlists by repo.playlists.collectAsStateWithLifecycle()
    val sources by repo.storageSources.collectAsStateWithLifecycle()
    val downloads by repo.downloads.tasks.collectAsStateWithLifecycle()

    val offlineCount = remember(downloads) { downloads.values.count { it.localPath != null } }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding(),
        contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 12.dp, bottom = 180.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        // Top Header
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("个人空间", style = MaterialTheme.typography.headlineMedium, color = colors.textPrimary)
                FilledTonalIconButton(onClick = onOpenSettings) {
                    Icon(Icons.Rounded.Settings, contentDescription = "设置")
                }
            }
        }

        // Authentic User Identity Card (zero fake social stats!)
        item {
            Surface(
                shape = RoundedCornerShape(28.dp),
                color = colors.surface,
                border = BorderStroke(1.dp, colors.borderSubtle),
                shadowElevation = 6.dp,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(20.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(64.dp)
                            .shadow(10.dp, CircleShape)
                            .clip(CircleShape)
                            .background(MuseGradients.BrandBlue),
                        contentAlignment = Alignment.Center
                    ) {
                        val avatar = repo.api.resolveUrl(user?.avatarUrl)
                        if (!avatar.isNullOrBlank()) {
                            MuseArtwork(url = avatar, seed = user?.id ?: "guest", contentDescription = "头像", modifier = Modifier.fillMaxSize())
                        } else {
                            Text(
                                text = (user?.nickname?.firstOrNull() ?: '净').uppercase(),
                                color = Color.White,
                                fontSize = 24.sp,
                                fontWeight = FontWeight.Black
                            )
                        }
                    }

                    Column(modifier = Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                text = user?.nickname ?: "访客听众",
                                style = MaterialTheme.typography.titleLarge,
                                color = colors.textPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Box(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(if (user?.isAdmin == true) Color(0x262563EB) else colors.chipBackground)
                                    .padding(horizontal = 8.dp, vertical = 2.dp)
                            ) {
                                Text(
                                    text = when {
                                        user == null -> "访客"
                                        user!!.isAdmin -> "管理员"
                                        else -> "成员"
                                    },
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (user?.isAdmin == true) colors.accent else colors.textSecondary
                                )
                            }
                        }
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = serverUrl.removePrefix("https://").removePrefix("http://").ifBlank { "未连接服务器" },
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }

        // Collection Summary Bento Grid
        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    ProfileCollectionTile(
                        title = "我的喜欢",
                        caption = if (user == null) "需登录" else "${summary.favorites?.count ?: favIds.size} 首",
                        icon = Icons.Rounded.Favorite,
                        brush = MuseGradients.Favorites,
                        onClick = onOpenFavorites,
                        modifier = Modifier.weight(1f)
                    )
                    ProfileCollectionTile(
                        title = "我的歌单",
                        caption = "${summary.playlists?.count ?: playlists.size} 个",
                        icon = Icons.AutoMirrored.Rounded.QueueMusic,
                        brush = MuseGradients.Playlists,
                        onClick = onOpenPlaylists,
                        modifier = Modifier.weight(1f)
                    )
                    ProfileCollectionTile(
                        title = "最近播放",
                        caption = if (user == null) "需登录" else "${summary.history?.count ?: "--"} 条",
                        icon = Icons.Rounded.History,
                        brush = MuseGradients.CyanDiscover,
                        onClick = onOpenHistory,
                        modifier = Modifier.weight(1f)
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    ProfileCollectionTile(
                        title = "本机离线",
                        caption = "$offlineCount 首已保存",
                        icon = Icons.Rounded.OfflinePin,
                        brush = MuseGradients.EmeraldCloud,
                        onClick = onOpenOffline,
                        modifier = Modifier.weight(1f)
                    )
                    ProfileCollectionTile(
                        title = "云盘存储",
                        caption = "${sources.size} 个源",
                        icon = Icons.Rounded.CloudQueue,
                        brush = MuseGradients.Albums,
                        onClick = onOpenCloud,
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }

        // Quick Playback & Appearance Controls
        item {
            Surface(
                shape = RoundedCornerShape(26.dp),
                color = colors.surface,
                border = BorderStroke(1.dp, colors.borderSubtle),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("中转播放模式", style = MaterialTheme.typography.titleSmall, color = colors.textPrimary)
                            Text(
                                text = playback.transportMode.subtitle,
                                style = MaterialTheme.typography.bodySmall,
                                color = colors.textSecondary
                            )
                        }
                        Switch(
                            checked = playback.transportMode == TransportMode.PROXY,
                            onCheckedChange = { useProxy ->
                                onToggleTransport(if (useProxy) TransportMode.PROXY else TransportMode.REDIRECT)
                            }
                        )
                    }

                    HorizontalDivider(color = colors.borderSubtle)

                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("外观主题", style = MaterialTheme.typography.titleSmall, color = colors.textPrimary)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            ThemeMode.entries.forEach { m ->
                                val selected = m == themeMode
                                FilterChip(
                                    selected = selected,
                                    onClick = { onSelectTheme(m) },
                                    label = { Text(m.label, fontSize = 12.sp) },
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }
                    }

                    HorizontalDivider(color = colors.borderSubtle)

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .clickable(onClick = onOpenSettings)
                            .padding(vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Icon(Icons.Rounded.Tune, contentDescription = null, tint = colors.accent)
                            Column {
                                Text("更多设置与缓存管理", style = MaterialTheme.typography.titleSmall, color = colors.textPrimary)
                                Text("服务器切换、音频缓存清理、密码修改", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                            }
                        }
                        Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = colors.textMuted)
                    }
                }
            }
        }

        // Account Action Button
        item {
            if (user == null) {
                Button(
                    onClick = onRequireLogin,
                    shape = RoundedCornerShape(20.dp),
                    modifier = Modifier.fillMaxWidth().height(52.dp)
                ) {
                    Icon(Icons.AutoMirrored.Rounded.Login, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text("登录 MuseCenter 账号", fontWeight = FontWeight.Bold)
                }
            } else {
                OutlinedButton(
                    onClick = {
                        scope.launch {
                            repo.logout()
                            onRequireLogin()
                        }
                    },
                    shape = RoundedCornerShape(20.dp),
                    border = BorderStroke(1.dp, colors.danger.copy(alpha = 0.4f)),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = colors.danger),
                    modifier = Modifier.fillMaxWidth().height(50.dp)
                ) {
                    Icon(Icons.AutoMirrored.Rounded.Logout, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("退出当前账号", fontWeight = FontWeight.Bold)
                }
            }
        }

        item {
            Text(
                text = "MuseCenter · 净界 Native Android v${BuildConfig.VERSION_NAME}",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textMuted,
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                textAlign = androidx.compose.ui.text.style.TextAlign.Center
            )
        }
    }
}

@Composable
private fun ProfileCollectionTile(
    title: String,
    caption: String,
    icon: ImageVector,
    brush: Brush,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalMuseColors.current
    Surface(
        shape = RoundedCornerShape(22.dp),
        color = colors.surface,
        border = BorderStroke(1.dp, colors.borderSubtle),
        shadowElevation = 3.dp,
        modifier = modifier.bouncyClickable(pressedScale = 0.96f, onClick = onClick)
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(brush),
                contentAlignment = Alignment.Center
            ) {
                Icon(icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(19.dp))
            }
            Column {
                Text(title, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = colors.textPrimary, maxLines = 1)
                Text(caption, fontSize = 11.sp, color = colors.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}
