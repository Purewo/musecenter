package com.musecenter.android.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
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
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.data.model.Song
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.player.PlaybackUiState
import com.musecenter.android.ui.components.*
import com.musecenter.android.ui.theme.LocalAdaptiveLayout
import com.musecenter.android.ui.theme.LocalMuseColors
import com.musecenter.android.ui.theme.MuseGradients
import kotlinx.coroutines.launch
import java.util.Calendar
import kotlin.math.abs

@Composable
fun HomeScreen(
    repo: MuseRepository,
    playback: PlaybackUiState,
    onOpenSearch: () -> Unit,
    onOpenProfile: () -> Unit,
    onOpenFavorites: () -> Unit,
    onOpenPlaylists: () -> Unit,
    onOpenAlbums: () -> Unit,
    onOpenFreshArrivals: () -> Unit,
    onOpenAllSongs: () -> Unit,
    onPlaySong: (Song, List<Song>) -> Unit,
    onToggleFavorite: (Song) -> Unit,
    onOpenSongActions: (Song) -> Unit
) {
    val colors = LocalMuseColors.current
    val layout = LocalAdaptiveLayout.current
    val scope = rememberCoroutineScope()
    val home by repo.homeState.collectAsStateWithLifecycle()
    val user by repo.currentUser.collectAsStateWithLifecycle()
    val playlists by repo.playlists.collectAsStateWithLifecycle()
    val favIds by repo.favoriteIds.collectAsStateWithLifecycle()
    val downloadTasks by repo.downloads.tasks.collectAsStateWithLifecycle()

    LaunchedEffect(Unit) {
        if (home.newArrivals.isEmpty() && home.allPreviewSongs.isEmpty() && !home.isLoading) {
            repo.refreshHome()
        }
    }

    val greeting = remember {
        when (Calendar.getInstance().get(Calendar.HOUR_OF_DAY)) {
            in 0..4 -> "夜深了，注意休息哦"
            in 5..11 -> "早上好，愿音乐唤醒今天"
            in 12..17 -> "下午好，小憩听首歌吧"
            else -> "晚上好，欢迎回到净界"
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(top = 12.dp, bottom = layout.bottomContentPadding),
        verticalArrangement = Arrangement.spacedBy(if (layout.isCompactLandscape) 16.dp else 22.dp)
    ) {
        // Header Bar (clean editorial greeting when expanded tablet sidebar already shows Brand + Search)
        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .statusBarsPadding()
                    .padding(horizontal = layout.horizontalPadding),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                if (layout.useExpandedSidebar) {
                    Column {
                        Text(
                            text = greeting,
                            style = MaterialTheme.typography.headlineMedium.copy(fontWeight = FontWeight.Black),
                            color = colors.textPrimary
                        )
                        Text(
                            text = "探索你的专属无损云盘与在线音乐库",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary
                        )
                    }
                } else {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Box(
                            modifier = Modifier
                                .size(44.dp)
                                .shadow(12.dp, RoundedCornerShape(15.dp), spotColor = Color(0xFF2563EB))
                                .clip(RoundedCornerShape(15.dp))
                                .background(MuseGradients.BrandBlue),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Rounded.GraphicEq, contentDescription = null, tint = Color.White, modifier = Modifier.size(24.dp))
                        }
                        Column {
                            Text(
                                text = "MuseCenter",
                                style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Black),
                                color = colors.textPrimary
                            )
                            Text(
                                text = greeting,
                                style = MaterialTheme.typography.bodySmall,
                                color = colors.textSecondary
                            )
                        }
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (!layout.useExpandedSidebar) {
                        Surface(
                            onClick = onOpenSearch,
                            shape = CircleShape,
                            color = colors.surfaceGlass,
                            border = BorderStroke(1.dp, colors.borderSubtle),
                            shadowElevation = 4.dp,
                            modifier = Modifier.size(42.dp)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(Icons.Rounded.Search, contentDescription = "搜索", tint = colors.textPrimary, modifier = Modifier.size(20.dp))
                            }
                        }
                    }

                    // Real User Initials / Avatar (fixes hardcoded picsum mock bug!)
                    Box(
                        modifier = Modifier
                            .size(42.dp)
                            .shadow(6.dp, CircleShape)
                            .clip(CircleShape)
                            .background(MuseGradients.RoseActive)
                            .clickable(onClick = onOpenProfile),
                        contentAlignment = Alignment.Center
                    ) {
                        val avatarFull = repo.api.resolveUrl(user?.avatarUrl)
                        if (!avatarFull.isNullOrBlank()) {
                            MuseArtwork(url = avatarFull, seed = user?.id ?: "guest", contentDescription = "头像", modifier = Modifier.fillMaxSize())
                        } else {
                            Text(
                                text = (user?.nickname?.firstOrNull() ?: '净').uppercase(),
                                color = Color.White,
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 16.sp
                            )
                        }
                    }
                }
            }
        }

        // Signature Jelly Bento Grid (4-column horizontal row on Tablet/Landscape; asymmetric bento on Phone Portrait)
        item {
            if (layout.isWide) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = layout.horizontalPadding)
                        .height(if (layout.isCompactLandscape) 108.dp else 138.dp),
                    horizontalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    JellyBentoCard(
                        title = "收藏",
                        subtitle = if (favIds.isNotEmpty()) "${favIds.size} 首喜爱" else "我喜欢的音乐",
                        icon = Icons.Rounded.Favorite,
                        brush = MuseGradients.Favorites,
                        onClick = onOpenFavorites,
                        compact = layout.isCompactLandscape,
                        modifier = Modifier.weight(1f).fillMaxHeight()
                    )
                    JellyBentoCard(
                        title = "歌单",
                        subtitle = "${playlists.size} 个精选歌单",
                        icon = Icons.AutoMirrored.Rounded.QueueMusic,
                        brush = MuseGradients.Playlists,
                        onClick = onOpenPlaylists,
                        compact = layout.isCompactLandscape,
                        modifier = Modifier.weight(1f).fillMaxHeight()
                    )
                    JellyBentoCard(
                        title = "专辑",
                        subtitle = "唱片集",
                        icon = Icons.Rounded.Album,
                        brush = MuseGradients.Albums,
                        onClick = onOpenAlbums,
                        compact = layout.isCompactLandscape,
                        modifier = Modifier.weight(1f).fillMaxHeight()
                    )
                    JellyBentoCard(
                        title = "最新上架",
                        subtitle = "${home.newArrivals.size} 首新歌",
                        icon = Icons.Rounded.AutoAwesome,
                        brush = MuseGradients.Fresh,
                        onClick = onOpenFreshArrivals,
                        compact = layout.isCompactLandscape,
                        modifier = Modifier.weight(1f).fillMaxHeight()
                    )
                }
            } else {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 20.dp)
                        .height(216.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    // Left Full-Height Card: Favorites
                    JellyBentoCard(
                        title = "收藏",
                        subtitle = if (favIds.isNotEmpty()) "${favIds.size} 首喜爱" else "我喜欢的音乐",
                        icon = Icons.Rounded.Favorite,
                        brush = MuseGradients.Favorites,
                        onClick = onOpenFavorites,
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxHeight()
                    )

                    // Right Column: Playlists + Split (Albums / Fresh Arrivals)
                    Column(
                        modifier = Modifier
                            .weight(1.15f)
                            .fillMaxHeight(),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        JellyBentoCard(
                            title = "歌单",
                            subtitle = "${playlists.size} 个精选歌单",
                            icon = Icons.AutoMirrored.Rounded.QueueMusic,
                            brush = MuseGradients.Playlists,
                            onClick = onOpenPlaylists,
                            compact = true,
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f)
                        )
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f),
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            JellyBentoCard(
                                title = "专辑",
                                subtitle = "唱片集",
                                icon = Icons.Rounded.Album,
                                brush = MuseGradients.Albums,
                                onClick = onOpenAlbums,
                                compact = true,
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxHeight()
                            )
                            JellyBentoCard(
                                title = "最新上架",
                                subtitle = "${home.newArrivals.size} 首",
                                icon = Icons.Rounded.AutoAwesome,
                                brush = MuseGradients.Fresh,
                                onClick = onOpenFreshArrivals,
                                compact = true,
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxHeight()
                            )
                        }
                    }
                }
            }
        }

        // Continue Listening (Real Recent History)
        if (home.recentHistory.isNotEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    SectionHeader(
                        title = "继续听",
                        subtitle = "接续刚才的旋律",
                        actionText = "刷新",
                        onAction = { scope.launch { repo.refreshHome() } }
                    )
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 20.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        items(home.recentHistory.take(10), key = { "hist_${it.id}" }) { song ->
                            val isCur = playback.currentSong?.id == song.id
                            Surface(
                                shape = RoundedCornerShape(22.dp),
                                color = colors.surface,
                                border = BorderStroke(1.dp, if (isCur) colors.accent else colors.borderSubtle),
                                shadowElevation = 4.dp,
                                modifier = Modifier
                                    .width(214.dp)
                                    .bouncyClickable(pressedScale = 0.97f) {
                                        onPlaySong(song, home.recentHistory)
                                    }
                            ) {
                                Row(
                                    modifier = Modifier.padding(10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(50.dp)
                                            .clip(RoundedCornerShape(14.dp)),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        MuseArtwork(
                                            url = repo.api.resolveUrl(song.coverUrl),
                                            seed = "${song.id}:${song.title}",
                                            contentDescription = song.displayTitle,
                                            modifier = Modifier.fillMaxSize()
                                        )
                                        if (isCur) {
                                            Box(
                                                modifier = Modifier
                                                    .fillMaxSize()
                                                    .background(Color.Black.copy(alpha = 0.4f)),
                                                contentAlignment = Alignment.Center
                                            ) {
                                                MiniEqualizerBars(isPlaying = playback.isPlaying)
                                            }
                                        }
                                    }
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = song.displayTitle,
                                            style = MaterialTheme.typography.titleSmall,
                                            color = if (isCur) colors.accent else colors.textPrimary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Spacer(Modifier.height(2.dp))
                                        Text(
                                            text = song.displayArtist,
                                            style = MaterialTheme.typography.bodySmall,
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

        // Fresh Arrivals 3D Hardware-Accelerated Carousel (Solves web CSS 3D z-fighting!)
        if (home.newArrivals.isNotEmpty()) {
            item {
                val showcase = remember(home.newArrivals) { home.newArrivals.take(15) }
                val pagerState = rememberPagerState(pageCount = { showcase.size })

                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    SectionHeader(
                        title = "最新上架",
                        subtitle = "曲库新近收录 · 左右滑动赏析",
                        actionText = "全部",
                        onAction = onOpenFreshArrivals
                    )
                    HorizontalPager(
                        state = pagerState,
                        contentPadding = PaddingValues(horizontal = 56.dp),
                        pageSpacing = 14.dp,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(286.dp)
                    ) { page ->
                        val song = showcase[page]
                        val pageOffset = ((pagerState.currentPage - page) + pagerState.currentPageOffsetFraction).coerceIn(-1.5f, 1.5f)
                        val absOff = abs(pageOffset)
                        val cardScale = 1f - (absOff * 0.12f).coerceAtMost(0.18f)
                        val cardAlpha = 1f - (absOff * 0.36f).coerceAtMost(0.45f)

                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .graphicsLayer {
                                    scaleX = cardScale
                                    scaleY = cardScale
                                    alpha = cardAlpha
                                    rotationY = pageOffset * 14f
                                    cameraDistance = 14f * density
                                }
                                .shadow(18.dp, RoundedCornerShape(30.dp), ambientColor = Color(0x450F172A))
                                .clip(RoundedCornerShape(30.dp))
                                .clickable { onPlaySong(song, showcase) }
                        ) {
                            MuseArtwork(
                                url = repo.api.resolveUrl(song.coverUrl),
                                seed = "${song.id}:${song.title}",
                                contentDescription = song.displayTitle,
                                modifier = Modifier.fillMaxSize()
                            )
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(
                                        Brush.verticalGradient(
                                            listOf(Color.Transparent, Color.Transparent, Color(0xAA0B1120), Color(0xEB070B16))
                                        )
                                    )
                            )
                            // Top-left quality badge
                            Box(
                                modifier = Modifier
                                    .align(Alignment.TopStart)
                                    .padding(14.dp)
                                    .clip(CircleShape)
                                    .background(Color.Black.copy(alpha = 0.42f))
                                    .padding(horizontal = 10.dp, vertical = 4.dp)
                            ) {
                                Text(
                                    text = "${song.qualityBadge} · ${song.normalizedFormat}",
                                    color = Color.White,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                            // Play pill bottom-right + info bottom-left
                            Row(
                                modifier = Modifier
                                    .align(Alignment.BottomStart)
                                    .fillMaxWidth()
                                    .padding(18.dp),
                                verticalAlignment = Alignment.Bottom,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = song.displayTitle,
                                        color = Color.White,
                                        style = MaterialTheme.typography.titleLarge,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Spacer(Modifier.height(2.dp))
                                    Text(
                                        text = song.displayArtist,
                                        color = Color.White.copy(alpha = 0.78f),
                                        style = MaterialTheme.typography.bodySmall,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                Spacer(Modifier.width(10.dp))
                                Box(
                                    modifier = Modifier
                                        .size(44.dp)
                                        .clip(CircleShape)
                                        .background(Color.White.copy(alpha = 0.22f)),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(Icons.Rounded.PlayArrow, contentDescription = "播放", tint = Color.White, modifier = Modifier.size(26.dp))
                                }
                            }
                        }
                    }
                }
            }
        }

        // Library Quick Picks
        if (home.allPreviewSongs.isNotEmpty()) {
            item {
                SectionHeader(
                    title = "曲库一隅",
                    subtitle = "共收录 ${home.stats.libraryCount.coerceAtLeast(home.allPreviewSongs.size)} 首乐曲",
                    actionText = "查看全部",
                    onAction = onOpenAllSongs
                )
            }
            items(home.allPreviewSongs.take(10), key = { "pick_${it.id}" }) { song ->
                SongListRow(
                    song = song,
                    coverFullUrl = repo.api.resolveUrl(song.coverUrl),
                    isCurrent = playback.currentSong?.id == song.id,
                    isPlaying = playback.isPlaying,
                    isFavorite = song.id in favIds,
                    isDownloaded = downloadTasks[song.id]?.localPath != null,
                    onClick = { onPlaySong(song, home.allPreviewSongs) },
                    onToggleFavorite = { onToggleFavorite(song) },
                    onMoreClick = { onOpenSongActions(song) }
                )
            }
        } else if (home.isLoading) {
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(48.dp),
                    contentAlignment = Alignment.Center
                ) {
                    CircularProgressIndicator(color = colors.accent)
                }
            }
        } else {
            item {
                Surface(
                    shape = RoundedCornerShape(26.dp),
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
                        Icon(Icons.Rounded.LibraryMusic, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(40.dp))
                        Spacer(Modifier.height(10.dp))
                        Text(home.error ?: "曲库暂无歌曲", style = MaterialTheme.typography.titleMedium, color = colors.textPrimary)
                        Spacer(Modifier.height(4.dp))
                        Text("可前往「云盘」扫描媒体库或检查服务器连接", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                        Spacer(Modifier.height(14.dp))
                        FilledTonalButton(onClick = { scope.launch { repo.refreshHome() } }) {
                            Text("重新加载")
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun JellyBentoCard(
    title: String,
    subtitle: String,
    icon: ImageVector,
    brush: Brush,
    onClick: () -> Unit,
    compact: Boolean = false,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .shadow(12.dp, RoundedCornerShape(28.dp), ambientColor = Color(0x300F172A), spotColor = Color(0x300F172A))
            .clip(RoundedCornerShape(28.dp))
            .background(brush)
            .bouncyClickable(pressedScale = 0.96f, haptic = true, onClick = onClick)
    ) {
        // Glossy top-edge jelly highlight
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight(0.42f)
                .background(
                    Brush.verticalGradient(listOf(Color.White.copy(alpha = 0.34f), Color.Transparent))
                )
        )
        // Subtle background decorative icon watermark
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = Color.White.copy(alpha = 0.22f),
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .offset(x = 10.dp, y = 10.dp)
                .size(if (compact) 58.dp else 88.dp)
        )
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(if (compact) 12.dp else 18.dp),
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            Box(
                modifier = Modifier
                    .size(if (compact) 32.dp else 44.dp)
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.32f)),
                contentAlignment = Alignment.Center
            ) {
                Icon(icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(if (compact) 17.dp else 22.dp))
            }
            Column {
                Text(
                    text = title,
                    color = Color.White,
                    fontSize = if (compact) 14.sp else 22.sp,
                    fontWeight = FontWeight.Black,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = subtitle,
                    color = Color.White.copy(alpha = 0.9f),
                    fontSize = if (compact) 10.sp else 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
private fun SectionHeader(
    title: String,
    subtitle: String? = null,
    actionText: String? = null,
    onAction: (() -> Unit)? = null
) {
    val colors = LocalMuseColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.Bottom
    ) {
        Column {
            Text(title, style = MaterialTheme.typography.headlineSmall, color = colors.textPrimary)
            if (!subtitle.isNullOrBlank()) {
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
            }
        }
        if (actionText != null && onAction != null) {
            Text(
                text = actionText,
                style = MaterialTheme.typography.labelLarge,
                color = colors.accent,
                modifier = Modifier
                    .clip(CircleShape)
                    .clickable(onClick = onAction)
                    .padding(horizontal = 8.dp, vertical = 4.dp)
            )
        }
    }
}
