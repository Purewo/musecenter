package com.musecenter.android.ui.screens

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.BuildConfig
import com.musecenter.android.data.model.ThemeMode
import com.musecenter.android.data.model.ToastStyle
import com.musecenter.android.data.model.TransportMode
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.player.PlaybackUiState
import com.musecenter.android.ui.components.MuseArtwork
import com.musecenter.android.ui.components.bouncyClickable
import com.musecenter.android.ui.theme.LocalMuseColors
import com.musecenter.android.ui.theme.MuseGradients
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import kotlin.math.min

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
    val summary by repo.collectionSummary.collectAsStateWithLifecycle()
    val favIds by repo.favoriteIds.collectAsStateWithLifecycle()
    val playlists by repo.playlists.collectAsStateWithLifecycle()
    val sources by repo.storageSources.collectAsStateWithLifecycle()
    val downloads by repo.downloads.tasks.collectAsStateWithLifecycle()

    val offlineCount = remember(downloads) { downloads.values.count { it.localPath != null } }
    var showEditProfile by remember { mutableStateOf(false) }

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

        // Authentic User Identity Card (displays only public nickname & avatar; login account hidden!)
        item {
            Surface(
                shape = RoundedCornerShape(28.dp),
                color = colors.surface,
                border = BorderStroke(1.dp, colors.borderSubtle),
                shadowElevation = 6.dp,
                modifier = Modifier
                    .fillMaxWidth()
                    .then(
                        if (user != null) {
                            Modifier.bouncyClickable(pressedScale = 0.99f) { showEditProfile = true }
                        } else Modifier
                    )
            ) {
                Row(
                    modifier = Modifier.padding(20.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    Box(modifier = Modifier.size(66.dp)) {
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
                        if (user != null) {
                            Box(
                                modifier = Modifier
                                    .align(Alignment.BottomEnd)
                                    .size(22.dp)
                                    .clip(CircleShape)
                                    .background(colors.accent)
                                    .border(2.dp, colors.surface, CircleShape),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    Icons.Rounded.CameraAlt,
                                    contentDescription = "更换头像",
                                    tint = Color.White,
                                    modifier = Modifier.size(12.dp)
                                )
                            }
                        }
                    }

                    Column(modifier = Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                text = user?.nickname ?: "访客听众",
                                style = MaterialTheme.typography.titleLarge,
                                color = colors.textPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f, fill = false)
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
                    }

                    if (user != null) {
                        FilledTonalIconButton(
                            onClick = { showEditProfile = true },
                            modifier = Modifier.size(36.dp)
                        ) {
                            Icon(Icons.Rounded.Edit, contentDescription = "编辑资料", modifier = Modifier.size(17.dp))
                        }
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

        // Quick Playback & Appearance Controls (clean, zero verbose clutter)
        item {
            val haptic = LocalHapticFeedback.current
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
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Box(
                                modifier = Modifier
                                    .size(34.dp)
                                    .clip(RoundedCornerShape(11.dp))
                                    .background(colors.accent.copy(alpha = 0.12f)),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(Icons.Rounded.SwapHoriz, contentDescription = null, tint = colors.accent, modifier = Modifier.size(19.dp))
                            }
                            Text("中转播放", style = MaterialTheme.typography.titleSmall, color = colors.textPrimary)
                        }
                        Switch(
                            checked = playback.transportMode == TransportMode.PROXY,
                            onCheckedChange = { useProxy ->
                                onToggleTransport(if (useProxy) TransportMode.PROXY else TransportMode.REDIRECT)
                            }
                        )
                    }

                    HorizontalDivider(color = colors.borderSubtle)

                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("外观主题", style = MaterialTheme.typography.titleSmall, color = colors.textPrimary)
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                            ThemeMode.entries.forEach { m ->
                                val selected = m == themeMode
                                ThemeVisualOptionCard(
                                    mode = m,
                                    selected = selected,
                                    onClick = {
                                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                        onSelectTheme(m)
                                    },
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
                            .padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Box(
                                modifier = Modifier
                                    .size(34.dp)
                                    .clip(RoundedCornerShape(11.dp))
                                    .background(colors.accent.copy(alpha = 0.12f)),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(Icons.Rounded.Tune, contentDescription = null, tint = colors.accent, modifier = Modifier.size(19.dp))
                            }
                            Text("更多设置", style = MaterialTheme.typography.titleSmall, color = colors.textPrimary)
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

    if (showEditProfile && user != null) {
        EditProfileModalSheet(
            repo = repo,
            currentNickname = user!!.nickname,
            currentAvatarUrl = repo.api.resolveUrl(user!!.avatarUrl),
            userSeed = user!!.id,
            onDismiss = { showEditProfile = false }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun EditProfileModalSheet(
    repo: MuseRepository,
    currentNickname: String,
    currentAvatarUrl: String?,
    userSeed: String,
    onDismiss: () -> Unit
) {
    val colors = LocalMuseColors.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var nickname by remember(currentNickname) { mutableStateOf(currentNickname) }
    var savingNickname by remember { mutableStateOf(false) }
    var uploadingAvatar by remember { mutableStateOf(false) }
    val liveUser by repo.currentUser.collectAsStateWithLifecycle()
    val liveAvatarUrl = repo.api.resolveUrl(liveUser?.avatarUrl) ?: currentAvatarUrl

    val photoPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            uploadingAvatar = true
            try {
                val compressed = withContext(Dispatchers.IO) {
                    compressAvatarUri(context, uri)
                }
                if (compressed == null) {
                    repo.emitToast("无法读取所选图片，请换一张试试", ToastStyle.ERROR)
                } else {
                    repo.uploadAvatar(compressed, "avatar.jpg", "image/jpeg")
                }
            } finally {
                uploadingAvatar = false
            }
        }
    }

    ModalBottomSheet(
        onDismissRequest = { if (!savingNickname && !uploadingAvatar) onDismiss() },
        containerColor = colors.surface,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 24.dp, vertical = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text("编辑个人资料", style = MaterialTheme.typography.titleLarge, color = colors.textPrimary)
            Spacer(Modifier.height(4.dp))
            Text(
                text = "仅对外展示此头像与昵称（分享页同步生效），登录账号已隐藏",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textSecondary
            )

            Spacer(Modifier.height(22.dp))

            // Tappable Large Avatar Picker
            Box(
                modifier = Modifier
                    .size(96.dp)
                    .bouncyClickable(pressedScale = 0.94f) {
                        if (!uploadingAvatar) {
                            photoPicker.launch(
                                PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                            )
                        }
                    },
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .size(92.dp)
                        .shadow(14.dp, CircleShape)
                        .clip(CircleShape)
                        .background(MuseGradients.BrandBlue),
                    contentAlignment = Alignment.Center
                ) {
                    if (!liveAvatarUrl.isNullOrBlank()) {
                        MuseArtwork(
                            url = liveAvatarUrl,
                            seed = userSeed,
                            contentDescription = "头像",
                            modifier = Modifier.fillMaxSize()
                        )
                    } else {
                        Text(
                            text = (nickname.firstOrNull() ?: '净').uppercase(),
                            color = Color.White,
                            fontSize = 34.sp,
                            fontWeight = FontWeight.Black
                        )
                    }
                    if (uploadingAvatar) {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(Color.Black.copy(alpha = 0.45f)),
                            contentAlignment = Alignment.Center
                        ) {
                            CircularProgressIndicator(color = Color.White, strokeWidth = 2.5.dp, modifier = Modifier.size(28.dp))
                        }
                    }
                }
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .size(30.dp)
                        .clip(CircleShape)
                        .background(colors.accent)
                        .border(2.5.dp, colors.surface, CircleShape),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Rounded.CameraAlt, contentDescription = "选择头像", tint = Color.White, modifier = Modifier.size(15.dp))
                }
            }

            Spacer(Modifier.height(8.dp))
            TextButton(
                enabled = !uploadingAvatar,
                onClick = {
                    photoPicker.launch(
                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                    )
                }
            ) {
                Text(if (uploadingAvatar) "正在上传头像..." else "从相册更换头像", fontWeight = FontWeight.SemiBold)
            }

            Spacer(Modifier.height(10.dp))

            OutlinedTextField(
                value = nickname,
                onValueChange = { if (it.length <= 32) nickname = it },
                label = { Text("公开昵称") },
                placeholder = { Text("输入你想展示的昵称") },
                singleLine = true,
                supportingText = {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("好友打开你分享的歌曲时会看到此昵称", fontSize = 11.sp)
                        Text("${nickname.trim().length}/32", fontSize = 11.sp)
                    }
                },
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth()
            )

            Spacer(Modifier.height(18.dp))

            val trimmed = nickname.trim()
            val canSave = trimmed.isNotEmpty() && !savingNickname && !uploadingAvatar
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                OutlinedButton(
                    onClick = onDismiss,
                    enabled = !savingNickname && !uploadingAvatar,
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.weight(1f).height(48.dp)
                ) {
                    Text("取消")
                }
                Button(
                    onClick = {
                        if (trimmed == currentNickname.trim()) {
                            onDismiss()
                            return@Button
                        }
                        scope.launch {
                            savingNickname = true
                            val result = repo.updateNickname(trimmed)
                            savingNickname = false
                            if (result.isSuccess) onDismiss()
                        }
                    },
                    enabled = canSave,
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.weight(1.4f).height(48.dp)
                ) {
                    if (savingNickname) {
                        CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                    } else {
                        Text("保存资料", fontWeight = FontWeight.Bold)
                    }
                }
            }
            Spacer(Modifier.height(22.dp))
        }
    }
}

private fun compressAvatarUri(context: Context, uri: Uri): ByteArray? {
    return runCatching {
        val raw = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(raw, 0, raw.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

        var sample = 1
        while (bounds.outWidth / sample > 1024 && bounds.outHeight / sample > 1024) {
            sample *= 2
        }
        val decoded = BitmapFactory.decodeByteArray(
            raw,
            0,
            raw.size,
            BitmapFactory.Options().apply { inSampleSize = sample }
        ) ?: return null

        val side = min(decoded.width, decoded.height)
        val x = (decoded.width - side) / 2
        val y = (decoded.height - side) / 2
        val cropped = Bitmap.createBitmap(decoded, x, y, side, side)
        val finalBmp = if (side > 512) {
            Bitmap.createScaledBitmap(cropped, 512, 512, true)
        } else {
            cropped
        }
        val out = ByteArrayOutputStream()
        finalBmp.compress(Bitmap.CompressFormat.JPEG, 88, out)
        if (finalBmp !== cropped) finalBmp.recycle()
        if (cropped !== decoded) cropped.recycle()
        decoded.recycle()
        out.toByteArray()
    }.getOrNull()
}

@Composable
private fun ThemeVisualOptionCard(
    mode: ThemeMode,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalMuseColors.current
    val (icon, orbBrush, accentGlow) = when (mode) {
        ThemeMode.SYSTEM -> Triple(
            Icons.Rounded.BrightnessAuto,
            Brush.linearGradient(listOf(Color(0xFF38BDF8), Color(0xFF2563EB), Color(0xFFF59E0B))),
            Color(0xFF3B82F6)
        )
        ThemeMode.LIGHT -> Triple(
            Icons.Rounded.WbSunny,
            Brush.linearGradient(listOf(Color(0xFFFDE68A), Color(0xFFF59E0B))),
            Color(0xFFF59E0B)
        )
        ThemeMode.DARK -> Triple(
            Icons.Rounded.DarkMode,
            Brush.linearGradient(listOf(Color(0xFF3B82F6), Color(0xFF0F172A))),
            Color(0xFF3B82F6)
        )
    }

    val cardBg = if (selected) accentGlow.copy(alpha = if (colors.isDark) 0.18f else 0.10f) else colors.chipBackground.copy(alpha = 0.72f)
    val borderColor = if (selected) accentGlow.copy(alpha = 0.72f) else colors.borderSubtle

    Surface(
        shape = RoundedCornerShape(20.dp),
        color = cardBg,
        border = BorderStroke(if (selected) 1.6.dp else 1.dp, borderColor),
        shadowElevation = if (selected) 4.dp else 0.dp,
        modifier = modifier.bouncyClickable(pressedScale = 0.94f, haptic = true, onClick = onClick)
    ) {
        Box(modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp, horizontal = 6.dp)) {
            if (selected) {
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(end = 4.dp)
                        .size(7.dp)
                        .clip(CircleShape)
                        .background(accentGlow)
                )
            }
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .shadow(if (selected) 10.dp else 4.dp, CircleShape, spotColor = accentGlow)
                        .clip(CircleShape)
                        .background(orbBrush)
                        .border(1.2.dp, Color.White.copy(alpha = if (selected) 0.7f else 0.3f), CircleShape),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = icon,
                        contentDescription = mode.label,
                        tint = Color.White,
                        modifier = Modifier.size(20.dp)
                    )
                }
                Text(
                    text = mode.label,
                    fontSize = 12.sp,
                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                    color = if (selected) colors.textPrimary else colors.textSecondary,
                    maxLines = 1
                )
            }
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
