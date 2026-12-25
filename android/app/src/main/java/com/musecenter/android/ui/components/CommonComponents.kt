package com.musecenter.android.ui.components

import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.QueueMusic
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.musecenter.android.data.model.*
import com.musecenter.android.ui.theme.LocalMuseColors
import com.musecenter.android.ui.theme.MonoNumberStyle
import kotlinx.coroutines.delay

/**
 * Tactile spring bounce click feedback matching MuseCenter's signature candy physics.
 */
fun Modifier.bouncyClickable(
    enabled: Boolean = true,
    pressedScale: Float = 0.96f,
    haptic: Boolean = false,
    onClick: () -> Unit
): Modifier = composed {
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed) pressedScale else 1f,
        animationSpec = spring(
            dampingRatio = Spring.DampingRatioMediumBouncy,
            stiffness = Spring.StiffnessMediumLow
        ),
        label = "bouncy_scale"
    )
    val haptics = LocalHapticFeedback.current
    this
        .scale(scale)
        .clickable(
            interactionSource = interactionSource,
            indication = null,
            enabled = enabled
        ) {
            if (haptic) haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
            onClick()
        }
}

/**
 * MuseCenter "净界" ambient sanctuary canvas with soft breathing mesh orbs.
 */
@Composable
fun SanctuaryCanvas(
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit
) {
    val colors = LocalMuseColors.current
    val transition = rememberInfiniteTransition(label = "sanctuary_orbs")
    val drift by transition.animateFloat(
        initialValue = -18f,
        targetValue = 18f,
        animationSpec = infiniteRepeatable(
            animation = tween(9000, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "orb_drift"
    )
    Box(
        modifier = modifier
            .fillMaxSize()
            .background(colors.canvas)
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val topCenter = Offset(size.width * 0.14f + drift, size.height * 0.08f - drift * 0.5f)
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(colors.orbTopLeft, Color.Transparent),
                    center = topCenter,
                    radius = size.width * 0.72f
                ),
                radius = size.width * 0.72f,
                center = topCenter
            )
            val botCenter = Offset(size.width * 0.88f - drift, size.height * 0.82f + drift * 0.6f)
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(colors.orbBottomRight, Color.Transparent),
                    center = botCenter,
                    radius = size.width * 0.78f
                ),
                radius = size.width * 0.78f,
                center = botCenter
            )
        }
        content()
    }
}

/**
 * Floating Candy Bubble Toast host respecting status bar insets.
 */
@Composable
fun CandyToastHost(
    toast: ToastMessage?,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier
) {
    LaunchedEffect(toast?.id) {
        if (toast != null) {
            delay(2400L)
            onDismiss()
        }
    }
    Box(
        modifier = modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(top = 12.dp, start = 20.dp, end = 20.dp),
        contentAlignment = Alignment.TopCenter
    ) {
        AnimatedVisibility(
            visible = toast != null,
            enter = slideInVertically(initialOffsetY = { -it }) + fadeIn() + scaleIn(initialScale = 0.9f),
            exit = slideOutVertically(targetOffsetY = { -it }) + fadeOut() + scaleOut(targetScale = 0.92f)
        ) {
            toast?.let { msg ->
                val (brush, icon) = when (msg.style) {
                    ToastStyle.SUCCESS -> Brush.horizontalGradient(listOf(Color(0xFF34D399), Color(0xFF14B8A6))) to Icons.Rounded.CheckCircle
                    ToastStyle.ERROR -> Brush.horizontalGradient(listOf(Color(0xFFEF4444), Color(0xFFE11D48))) to Icons.Rounded.ErrorOutline
                    ToastStyle.WARNING -> Brush.horizontalGradient(listOf(Color(0xFFF59E0B), Color(0xFFF97316))) to Icons.Rounded.WarningAmber
                    ToastStyle.LOVE -> Brush.horizontalGradient(listOf(Color(0xFFF472B6), Color(0xFFF43F5E))) to Icons.Rounded.Favorite
                    ToastStyle.PLAY_NEXT -> Brush.horizontalGradient(listOf(Color(0xFF3B82F6), Color(0xFF6366F1))) to Icons.AutoMirrored.Rounded.QueueMusic
                    ToastStyle.DOWNLOAD -> Brush.horizontalGradient(listOf(Color(0xFF10B981), Color(0xFF059669))) to Icons.Rounded.DownloadDone
                    ToastStyle.INFO -> Brush.horizontalGradient(listOf(Color(0xFF38BDF8), Color(0xFF2563EB))) to Icons.Rounded.AutoAwesome
                }
                Row(
                    modifier = Modifier
                        .shadow(14.dp, CircleShape, ambientColor = Color(0x40000000), spotColor = Color(0x40000000))
                        .clip(CircleShape)
                        .background(brush)
                        .padding(horizontal = 18.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
                    Text(
                        text = msg.text,
                        color = Color.White,
                        style = MaterialTheme.typography.labelLarge,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

/**
 * Animated 3-bar mini equalizer shown over currently playing track artwork.
 */
@Composable
fun MiniEqualizerBars(
    isPlaying: Boolean,
    color: Color = Color.White,
    modifier: Modifier = Modifier
) {
    val infinite = rememberInfiniteTransition(label = "eq")
    val h1 by infinite.animateFloat(
        initialValue = 0.25f, targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(420), RepeatMode.Reverse), label = "eq1"
    )
    val h2 by infinite.animateFloat(
        initialValue = 0.85f, targetValue = 0.2f,
        animationSpec = infiniteRepeatable(tween(520), RepeatMode.Reverse), label = "eq2"
    )
    val h3 by infinite.animateFloat(
        initialValue = 0.35f, targetValue = 0.95f,
        animationSpec = infiniteRepeatable(tween(360), RepeatMode.Reverse), label = "eq3"
    )
    Row(
        modifier = modifier.height(16.dp),
        horizontalArrangement = Arrangement.spacedBy(2.5.dp),
        verticalAlignment = Alignment.Bottom
    ) {
        listOf(if (isPlaying) h1 else 0.35f, if (isPlaying) h2 else 0.65f, if (isPlaying) h3 else 0.45f).forEach { frac ->
            Box(
                modifier = Modifier
                    .width(3.dp)
                    .fillMaxHeight(frac)
                    .clip(RoundedCornerShape(2.dp))
                    .background(color)
            )
        }
    }
}

/**
 * Native single-tap-anywhere song row (solves legacy web double-click bug!).
 */
@Composable
fun SongListRow(
    song: Song,
    coverFullUrl: String?,
    isCurrent: Boolean,
    isPlaying: Boolean,
    isFavorite: Boolean,
    isDownloaded: Boolean,
    indexLabel: Int? = null,
    onClick: () -> Unit,
    onToggleFavorite: () -> Unit,
    onMoreClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalMuseColors.current
    val containerColor = if (isCurrent) colors.accentSoft else Color.Transparent

    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 3.dp)
            .clip(RoundedCornerShape(20.dp))
            .background(containerColor)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (indexLabel != null) {
            Text(
                text = indexLabel.toString().padStart(2, '0'),
                style = MonoNumberStyle.copy(fontSize = 12.sp),
                color = if (isCurrent) colors.accent else colors.textMuted,
                modifier = Modifier.width(26.dp)
            )
        }

        // Artwork with playing equalizer overlay
        Box(
            modifier = Modifier
                .size(50.dp)
                .clip(RoundedCornerShape(14.dp)),
            contentAlignment = Alignment.Center
        ) {
            MuseArtwork(
                url = coverFullUrl,
                seed = "${song.id}:${song.title}",
                contentDescription = song.displayTitle,
                modifier = Modifier.fillMaxSize()
            )
            if (isCurrent) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(Color.Black.copy(alpha = 0.45f)),
                    contentAlignment = Alignment.Center
                ) {
                    MiniEqualizerBars(isPlaying = isPlaying, color = Color.White)
                }
            }
        }

        Spacer(Modifier.width(12.dp))

        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = song.displayTitle,
                    style = MaterialTheme.typography.titleSmall.copy(
                        fontWeight = if (isCurrent) FontWeight.Bold else FontWeight.SemiBold
                    ),
                    color = if (isCurrent) colors.accent else colors.textPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false)
                )
                QualityPillBadge(song.qualityBadge, isLossless = song.isLossless)
                if (isDownloaded) {
                    Icon(
                        Icons.Rounded.OfflinePin,
                        contentDescription = "已离线保存",
                        tint = colors.success,
                        modifier = Modifier.size(14.dp)
                    )
                }
            }
            Spacer(Modifier.height(3.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = "${song.displayArtist} · ${song.displayAlbum}",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false)
                )
                if (song.duration > 0) {
                    Text(
                        text = formatDuration(song.duration),
                        style = MonoNumberStyle.copy(fontSize = 11.sp),
                        color = colors.textMuted
                    )
                }
            }
        }

        IconButton(onClick = onToggleFavorite, modifier = Modifier.size(36.dp)) {
            Icon(
                imageVector = if (isFavorite) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                contentDescription = "喜欢",
                tint = if (isFavorite) colors.love else colors.textMuted,
                modifier = Modifier.size(19.dp)
            )
        }

        IconButton(onClick = onMoreClick, modifier = Modifier.size(36.dp)) {
            Icon(
                imageVector = Icons.Rounded.MoreVert,
                contentDescription = "更多",
                tint = colors.textMuted,
                modifier = Modifier.size(20.dp)
            )
        }
    }
}

@Composable
fun QualityPillBadge(
    badge: String,
    isLossless: Boolean,
    darkSurface: Boolean = false
) {
    val bg = when {
        badge == "HR" -> Color(0xFFF59E0B).copy(alpha = if (darkSurface) 0.25f else 0.16f)
        isLossless -> Color(0xFF2563EB).copy(alpha = if (darkSurface) 0.30f else 0.12f)
        else -> Color(0xFF64748B).copy(alpha = if (darkSurface) 0.25f else 0.12f)
    }
    val fg = when {
        badge == "HR" -> if (darkSurface) Color(0xFFFCD34D) else Color(0xFFD97706)
        isLossless -> if (darkSurface) Color(0xFF93C5FD) else Color(0xFF2563EB)
        else -> if (darkSurface) Color(0xFFCBD5E1) else Color(0xFF64748B)
    }
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(5.dp))
            .background(bg)
            .padding(horizontal = 5.dp, vertical = 1.5.dp)
    ) {
        Text(
            text = badge,
            color = fg,
            fontSize = 9.sp,
            fontWeight = FontWeight.ExtraBold,
            letterSpacing = 0.4.sp
        )
    }
}

/**
 * Floating Mini-Player Island stacked above the bottom navigation dock.
 * Supports tap to open full-screen player and horizontal swipe to skip track.
 */
@Composable
fun MiniPlayerIsland(
    song: Song,
    coverFullUrl: String?,
    isPlaying: Boolean,
    isBuffering: Boolean,
    progress: Float,
    sleepTimer: SleepTimerState,
    onOpenPlayer: () -> Unit,
    onTogglePlay: () -> Unit,
    onNext: () -> Unit,
    onPrev: () -> Unit,
    modifier: Modifier = Modifier
) {
    val infinite = rememberInfiniteTransition(label = "mini_vinyl")
    val spin by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(5500, easing = LinearEasing)),
        label = "mini_spin"
    )
    var savedAngle by remember { mutableFloatStateOf(0f) }
    val displayAngle = if (isPlaying) {
        savedAngle = spin; spin
    } else savedAngle

    val fadePulse by infinite.animateFloat(
        initialValue = 0.55f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(600), RepeatMode.Reverse),
        label = "sleep_pulse"
    )

    var dragAccum by remember { mutableFloatStateOf(0f) }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .height(66.dp)
            .shadow(18.dp, RoundedCornerShape(24.dp), ambientColor = Color(0x450F172A), spotColor = Color(0x450F172A))
            .clip(RoundedCornerShape(24.dp))
            .background(Color(0xFF111827))
            .pointerInput(song.id) {
                detectHorizontalDragGestures(
                    onDragEnd = {
                        if (dragAccum < -70f) onNext()
                        else if (dragAccum > 70f) onPrev()
                        dragAccum = 0f
                    },
                    onDragCancel = { dragAccum = 0f },
                    onHorizontalDrag = { _, amount -> dragAccum += amount }
                )
            }
            .clickable(onClick = onOpenPlayer)
    ) {
        // Blurred atmospheric cover backdrop
        MuseArtwork(
            url = coverFullUrl,
            seed = "${song.id}:${song.title}",
            contentDescription = null,
            modifier = Modifier
                .fillMaxSize()
                .alpha(0.45f)
                .blur(26.dp)
        )
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.horizontalGradient(
                        listOf(Color(0xCC0B1120), Color(0xA60F172A), Color(0xCC0B1120))
                    )
                )
                .border(1.dp, Color.White.copy(alpha = 0.14f), RoundedCornerShape(24.dp))
        )

        // Subtle bottom progress hairline
        Box(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .fillMaxWidth()
                .height(2.5.dp)
                .background(Color.White.copy(alpha = 0.1f))
        ) {
            Box(
                modifier = Modifier
                    .fillMaxHeight()
                    .fillMaxWidth(progress.coerceIn(0f, 1f))
                    .background(Brush.horizontalGradient(listOf(Color(0xFF60A5FA), Color(0xFFC084FC))))
            )
        }

        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            // Spinning miniature vinyl disc with spindle center
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .rotate(displayAngle)
                    .clip(CircleShape)
                    .background(Color(0xFF090D16))
                    .border(1.5.dp, Color.White.copy(alpha = 0.25f), CircleShape),
                contentAlignment = Alignment.Center
            ) {
                MuseArtwork(
                    url = coverFullUrl,
                    seed = "${song.id}:${song.title}",
                    contentDescription = song.displayTitle,
                    modifier = Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                )
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .clip(CircleShape)
                        .background(Color(0xFF0F172A))
                        .border(1.dp, Color.White.copy(alpha = 0.4f), CircleShape)
                )
            }

            Spacer(Modifier.width(12.dp))

            Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = song.displayTitle,
                        color = Color.White,
                        style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false)
                    )
                    if (sleepTimer.isActive) {
                        Row(
                            modifier = Modifier
                                .alpha(if (sleepTimer.isFadingOut) fadePulse else 1f)
                                .clip(CircleShape)
                                .background(Color(0xFF2563EB).copy(alpha = 0.65f))
                                .padding(horizontal = 6.dp, vertical = 2.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(3.dp)
                        ) {
                            Icon(Icons.Rounded.Bedtime, contentDescription = null, tint = Color.White, modifier = Modifier.size(10.dp))
                            Text(
                                text = sleepTimer.compactLabel(),
                                style = MonoNumberStyle.copy(fontSize = 9.sp, color = Color.White)
                            )
                        }
                    }
                }
                Text(
                    text = song.displayArtist,
                    color = Color.White.copy(alpha = 0.68f),
                    style = MaterialTheme.typography.bodySmall,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            Spacer(Modifier.width(6.dp))

            // Play/Pause glass circle
            Box(
                modifier = Modifier
                    .size(38.dp)
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.16f))
                    .border(1.dp, Color.White.copy(alpha = 0.22f), CircleShape)
                    .clickable(onClick = onTogglePlay),
                contentAlignment = Alignment.Center
            ) {
                if (isBuffering) {
                    CircularProgressIndicator(
                        color = Color.White,
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(18.dp)
                    )
                } else {
                    Icon(
                        imageVector = if (isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                        contentDescription = "播放/暂停",
                        tint = Color.White,
                        modifier = Modifier.size(22.dp)
                    )
                }
            }

            Spacer(Modifier.width(4.dp))

            IconButton(onClick = onNext, modifier = Modifier.size(36.dp)) {
                Icon(
                    imageVector = Icons.Rounded.SkipNext,
                    contentDescription = "下一首",
                    tint = Color.White.copy(alpha = 0.88f),
                    modifier = Modifier.size(22.dp)
                )
            }
        }
    }
}

enum class MainTab(
    val label: String,
    val icon: ImageVector,
    val activeColor: Color,
    val activeSoft: Color
) {
    HOME("净界", Icons.Rounded.Home, Color(0xFF2563EB), Color(0x262563EB)),
    LIBRARY("曲库", Icons.Rounded.LibraryMusic, Color(0xFF7C3AED), Color(0x267C3AED)),
    CLOUD("云盘", Icons.Rounded.CloudQueue, Color(0xFF0891B2), Color(0x260891B2)),
    PROFILE("我的", Icons.Rounded.Person, Color(0xFFE11D48), Color(0x26E11D48))
}

/**
 * MuseCenter signature floating frosted pill navigation dock with candy spring lift.
 */
@Composable
fun FloatingNavDock(
    currentTab: MainTab,
    onSelectTab: (MainTab) -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalMuseColors.current
    val haptics = LocalHapticFeedback.current

    Surface(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 18.dp)
            .height(68.dp),
        shape = RoundedCornerShape(30.dp),
        color = colors.dockBackground,
        shadowElevation = 16.dp,
        border = BorderStroke(1.dp, colors.dockBorder)
    ) {
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 10.dp),
            horizontalArrangement = Arrangement.SpaceEvenly,
            verticalAlignment = Alignment.CenterVertically
        ) {
            MainTab.entries.forEach { tab ->
                val selected = tab == currentTab
                val lift by animateDpAsState(
                    targetValue = if (selected) (-3).dp else 0.dp,
                    animationSpec = spring(
                        dampingRatio = Spring.DampingRatioMediumBouncy,
                        stiffness = Spring.StiffnessMedium
                    ),
                    label = "tab_lift"
                )
                val iconScale by animateFloatAsState(
                    targetValue = if (selected) 1.12f else 1f,
                    animationSpec = spring(dampingRatio = Spring.DampingRatioMediumBouncy),
                    label = "tab_scale"
                )

                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .padding(vertical = 7.dp, horizontal = 4.dp)
                        .clip(RoundedCornerShape(22.dp))
                        .background(if (selected) tab.activeSoft else Color.Transparent)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null
                        ) {
                            haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onSelectTab(tab)
                        },
                    contentAlignment = Alignment.Center
                ) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                        modifier = Modifier.offset(y = lift)
                    ) {
                        Icon(
                            imageVector = tab.icon,
                            contentDescription = tab.label,
                            tint = if (selected) tab.activeColor else colors.textMuted,
                            modifier = Modifier
                                .size(23.dp)
                                .scale(iconScale)
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = tab.label,
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontWeight = if (selected) FontWeight.ExtraBold else FontWeight.Medium
                            ),
                            color = if (selected) tab.activeColor else colors.textMuted
                        )
                    }
                }
            }
        }
    }
}
