package com.musecenter.android.ui.screens

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.*
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.data.preferences.AppPreferences
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.ui.components.bouncyClickable
import com.musecenter.android.ui.theme.LocalAdaptiveLayout
import com.musecenter.android.ui.theme.LocalMuseColors
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

@Composable
fun AuthScreen(
    repo: MuseRepository,
    onAuthenticated: () -> Unit
) {
    val colors = LocalMuseColors.current
    val layout = LocalAdaptiveLayout.current
    val isDark = colors.isDark
    val scope = rememberCoroutineScope()
    val savedUrl by repo.serverUrl.collectAsStateWithLifecycle()

    var serverUrl by remember(savedUrl) {
        mutableStateOf(savedUrl.ifBlank { AppPreferences.DEFAULT_SERVER_URL })
    }
    var isLogin by remember { mutableStateOf(true) }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var nickname by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }

    var isSubmitting by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    // Playful living background animations (floating pastel blobs + gentle logo tilt)
    val infinite = rememberInfiniteTransition(label = "cute_auth")
    val blobPhase by infinite.animateFloat(
        initialValue = 0f,
        targetValue = (2 * PI).toFloat(),
        animationSpec = infiniteRepeatable(tween(11_000, easing = LinearEasing)),
        label = "blob_phase"
    )
    val logoTilt by infinite.animateFloat(
        initialValue = -7.5f,
        targetValue = -3.5f,
        animationSpec = infiniteRepeatable(tween(2600, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "logo_tilt"
    )
    val sparkScale by infinite.animateFloat(
        initialValue = 0.86f,
        targetValue = 1.15f,
        animationSpec = infiniteRepeatable(tween(1600, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "spark_scale"
    )

    val bgGradient = if (isDark) {
        Brush.linearGradient(listOf(Color(0xFF1A102B), Color(0xFF121833), Color(0xFF0E1B30)))
    } else {
        Brush.linearGradient(listOf(Color(0xFFFCE7F3), Color(0xFFE0F2FE), Color(0xFFDBEAFE)))
    }

    val cardFill = if (isDark) Color(0xD91A2238) else Color(0xD9FFFFFF)
    val cardBorderTop = if (isDark) Color.White.copy(alpha = 0.20f) else Color.White.copy(alpha = 0.92f)
    val cardBorderBot = if (isDark) Color(0x44F472B6) else Color(0x5593C5FD)
    val titlePrimary = if (isDark) Color(0xFFF8FAFC) else Color(0xFF1E293B)
    val subtitleColor = if (isDark) Color(0xFFCBD5E1) else Color(0xFF64748B)
    val candyPink = Color(0xFFEC4899)
    val candyBlue = Color(0xFF3B82F6)
    val ctaBrush = Brush.horizontalGradient(listOf(Color(0xFFF472B6), Color(0xFFA78BFA), Color(0xFF3B82F6)))

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(bgGradient)
    ) {
        // 3 Dreamy Pastel Cotton-Candy Blobs + Tiny Floating Sparkle Dots
        Canvas(modifier = Modifier.fillMaxSize()) {
            val pinkBlob = Offset(
                size.width * 0.16f + cos(blobPhase) * 26.dp.toPx(),
                size.height * 0.14f + sin(blobPhase) * 20.dp.toPx()
            )
            drawCircle(
                brush = Brush.radialGradient(
                    listOf(Color(0x88F9A8D4), Color.Transparent),
                    center = pinkBlob,
                    radius = size.width * 0.52f
                ),
                radius = size.width * 0.52f,
                center = pinkBlob
            )

            val skyBlob = Offset(
                size.width * 0.86f + sin(blobPhase * 0.9f) * 28.dp.toPx(),
                size.height * 0.22f + cos(blobPhase * 0.9f) * 22.dp.toPx()
            )
            drawCircle(
                brush = Brush.radialGradient(
                    listOf(Color(0x8893C5FD), Color.Transparent),
                    center = skyBlob,
                    radius = size.width * 0.56f
                ),
                radius = size.width * 0.56f,
                center = skyBlob
            )

            val mintVioletBlob = Offset(
                size.width * 0.52f + cos(blobPhase * 0.7f + 1.5f) * 34.dp.toPx(),
                size.height * 0.90f + sin(blobPhase * 0.7f) * 18.dp.toPx()
            )
            drawCircle(
                brush = Brush.radialGradient(
                    listOf(Color(0x77C4B5FD), Color(0x4467E8F9), Color.Transparent),
                    center = mintVioletBlob,
                    radius = size.width * 0.65f
                ),
                radius = size.width * 0.65f,
                center = mintVioletBlob
            )
        }

        // Cute floating ambient musical notes
        Icon(
            Icons.Rounded.MusicNote,
            contentDescription = null,
            tint = Color(0xFFF472B6).copy(alpha = if (isDark) 0.25f else 0.32f),
            modifier = Modifier
                .align(Alignment.TopStart)
                .statusBarsPadding()
                .padding(start = 30.dp, top = 44.dp)
                .offset(y = (sin(blobPhase) * 8f).dp)
                .rotate(-14f)
                .size(28.dp)
        )
        Icon(
            Icons.Rounded.AutoAwesome,
            contentDescription = null,
            tint = Color(0xFF60A5FA).copy(alpha = if (isDark) 0.30f else 0.42f),
            modifier = Modifier
                .align(Alignment.TopEnd)
                .statusBarsPadding()
                .padding(end = 34.dp, top = 66.dp)
                .offset(y = (cos(blobPhase) * 7f).dp)
                .scale(sparkScale)
                .size(24.dp)
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .displayCutoutPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = if (layout.isCompactLandscape) 12.dp else 28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            if (!layout.isWide) {
                Spacer(Modifier.height(44.dp))
            }

            // Plump Claymorphism Card (2-column on Landscape; centered vertical card on Phone & Portrait Tablet)
            Box(
                modifier = Modifier
                    .then(
                        when {
                            layout.isWide -> Modifier.widthIn(max = if (layout.isCompactLandscape) 660.dp else 780.dp).fillMaxWidth()
                            layout.isTabletPortrait -> Modifier.widthIn(max = 460.dp).fillMaxWidth()
                            else -> Modifier.fillMaxWidth()
                        }
                    )
                    .shadow(
                        elevation = 24.dp,
                        shape = RoundedCornerShape(36.dp),
                        ambientColor = Color(0x3D60A5FA),
                        spotColor = Color(0x4DF472B6)
                    )
                    .clip(RoundedCornerShape(36.dp))
                    .background(cardFill)
                    .border(
                        width = 1.6.dp,
                        brush = Brush.linearGradient(listOf(cardBorderTop, cardBorderBot)),
                        shape = RoundedCornerShape(36.dp)
                    )
                    .padding(
                        horizontal = if (layout.isWide) 32.dp else 24.dp,
                        vertical = if (layout.isCompactLandscape) 20.dp else 30.dp
                    )
            ) {
                val brandColumn: @Composable (Modifier) -> Unit = { colMod ->
                    Column(
                        modifier = colMod,
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        // Playful tilted candy jelly music badge with cute corner sparkle
                        Box(contentAlignment = Alignment.Center) {
                            Box(
                                modifier = Modifier
                                    .size(if (layout.isCompactLandscape) 64.dp else 74.dp)
                                    .rotate(logoTilt)
                                    .shadow(18.dp, RoundedCornerShape(24.dp), spotColor = Color(0xFFF472B6))
                                    .clip(RoundedCornerShape(24.dp))
                                    .background(
                                        Brush.linearGradient(
                                            listOf(Color(0xFFF472B6), Color(0xFFA78BFA), Color(0xFF3B82F6))
                                        )
                                    )
                                    .border(1.5.dp, Color.White.copy(alpha = 0.55f), RoundedCornerShape(24.dp)),
                                contentAlignment = Alignment.Center
                            ) {
                                Box(
                                    modifier = Modifier
                                        .align(Alignment.TopCenter)
                                        .fillMaxWidth(0.75f)
                                        .height(22.dp)
                                        .padding(top = 4.dp)
                                        .clip(CircleShape)
                                        .background(Brush.verticalGradient(listOf(Color.White.copy(alpha = 0.42f), Color.Transparent)))
                                )
                                Icon(
                                    imageVector = Icons.Rounded.MusicNote,
                                    contentDescription = "MuseCenter",
                                    tint = Color.White,
                                    modifier = Modifier.size(if (layout.isCompactLandscape) 32.dp else 38.dp)
                                )
                            }
                            Box(
                                modifier = Modifier
                                    .align(Alignment.TopEnd)
                                    .offset(x = 8.dp, y = (-6).dp)
                                    .scale(sparkScale)
                                    .size(24.dp)
                                    .shadow(6.dp, CircleShape, spotColor = Color(0xFFFBBF24))
                                    .clip(CircleShape)
                                    .background(Color(0xFFFDE047))
                                    .border(2.dp, Color.White, CircleShape),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = Color(0xFFD97706), modifier = Modifier.size(13.dp))
                            }
                        }

                        Spacer(Modifier.height(if (layout.isCompactLandscape) 12.dp else 16.dp))

                        Text(
                            text = buildAnnotatedString {
                                withStyle(SpanStyle(color = titlePrimary, fontWeight = FontWeight.Black)) {
                                    append("Muse")
                                }
                                withStyle(SpanStyle(color = candyPink, fontWeight = FontWeight.Black)) {
                                    append("Center")
                                }
                            },
                            fontSize = if (layout.isCompactLandscape) 26.sp else 30.sp,
                            letterSpacing = (-0.5).sp
                        )

                        Spacer(Modifier.height(6.dp))

                        AnimatedContent(
                            targetState = isLogin,
                            transitionSpec = { fadeIn(tween(240)) togetherWith fadeOut(tween(180)) },
                            label = "auth_subtitle"
                        ) { loginMode ->
                            Text(
                                text = if (loginMode) "欢迎回来，我的朋友 ♪" else "加入净界，开启音乐之旅 ✨",
                                style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium),
                                color = subtitleColor
                            )
                        }

                        if (layout.isWide) {
                            Spacer(Modifier.height(18.dp))
                            Surface(
                                onClick = {
                                    if (isSubmitting) return@Surface
                                    scope.launch {
                                        isSubmitting = true
                                        errorMsg = null
                                        val res = repo.enterGuestMode(serverUrl)
                                        isSubmitting = false
                                        res.onSuccess { onAuthenticated() }
                                            .onFailure { errorMsg = "无法连接服务器：${it.message}" }
                                    }
                                },
                                shape = CircleShape,
                                color = if (isDark) Color.White.copy(alpha = 0.08f) else Color.White.copy(alpha = 0.8f),
                                border = BorderStroke(1.dp, if (isDark) Color.White.copy(alpha = 0.16f) else Color(0x33EC4899))
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 9.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Icon(Icons.Rounded.Headphones, contentDescription = null, tint = candyPink, modifier = Modifier.size(16.dp))
                                    Text(
                                        text = "先随便逛逛曲库 ♪",
                                        color = if (isDark) Color(0xFFE2E8F0) else Color(0xFF475569),
                                        fontSize = 12.5.sp,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                }
                            }
                        }
                    }
                }

                val formColumn: @Composable (Modifier) -> Unit = { colMod ->
                    Column(
                        modifier = colMod,
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        CutePillInput(
                            value = username,
                            onValueChange = { username = it; errorMsg = null },
                            placeholder = "你的账号",
                            leadingIcon = Icons.Rounded.Person,
                            isDark = isDark,
                            enabled = !isSubmitting
                        )

                        AnimatedVisibility(visible = !isLogin) {
                            Column {
                                Spacer(Modifier.height(12.dp))
                                CutePillInput(
                                    value = nickname,
                                    onValueChange = { nickname = it; errorMsg = null },
                                    placeholder = "你想叫什么名字呢？",
                                    leadingIcon = Icons.Rounded.SentimentSatisfiedAlt,
                                    isDark = isDark,
                                    enabled = !isSubmitting
                                )
                            }
                        }

                        Spacer(Modifier.height(12.dp))

                        CutePillInput(
                            value = password,
                            onValueChange = { password = it; errorMsg = null },
                            placeholder = "你的密码",
                            leadingIcon = Icons.Rounded.Lock,
                            isDark = isDark,
                            enabled = !isSubmitting,
                            isPassword = true,
                            showPassword = showPassword,
                            onTogglePassword = { showPassword = !showPassword }
                        )

                        errorMsg?.let { err ->
                            Spacer(Modifier.height(10.dp))
                            Row(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(Color(0x1FF43F5E))
                                    .padding(horizontal = 14.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp)
                            ) {
                                Icon(Icons.Rounded.ErrorOutline, contentDescription = null, tint = candyPink, modifier = Modifier.size(15.dp))
                                Text(err, color = candyPink, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }

                        Spacer(Modifier.height(if (layout.isCompactLandscape) 16.dp else 22.dp))

                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(52.dp)
                                .shadow(16.dp, RoundedCornerShape(20.dp), spotColor = Color(0xFFEC4899), ambientColor = Color(0xFF3B82F6))
                                .clip(RoundedCornerShape(20.dp))
                                .background(ctaBrush)
                                .border(1.dp, Color.White.copy(alpha = 0.45f), RoundedCornerShape(20.dp))
                                .bouncyClickable(enabled = !isSubmitting, pressedScale = 0.96f, haptic = true) {
                                    if (username.isBlank() || password.isBlank()) {
                                        errorMsg = "请输入你的账号和密码哦"
                                        return@bouncyClickable
                                    }
                                    if (!isLogin && nickname.isBlank()) {
                                        errorMsg = "先给自己起个好听的昵称吧"
                                        return@bouncyClickable
                                    }
                                    scope.launch {
                                        isSubmitting = true
                                        errorMsg = null
                                        val res = if (isLogin) {
                                            repo.login(serverUrl, username, password)
                                        } else {
                                            repo.register(serverUrl, username, password, nickname)
                                        }
                                        isSubmitting = false
                                        res.onSuccess { onAuthenticated() }
                                            .onFailure { errorMsg = it.message ?: "操作失败，请重试" }
                                    }
                                },
                            contentAlignment = Alignment.Center
                        ) {
                            Box(
                                modifier = Modifier
                                    .align(Alignment.TopCenter)
                                    .fillMaxWidth()
                                    .fillMaxHeight(0.42f)
                                    .background(Brush.verticalGradient(listOf(Color.White.copy(alpha = 0.30f), Color.Transparent)))
                            )
                            if (isSubmitting) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    CircularProgressIndicator(color = Color.White, strokeWidth = 2.2.dp, modifier = Modifier.size(18.dp))
                                    Text("请稍候...", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                                }
                            } else {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Text(
                                        text = if (isLogin) "登录" else "开启旅程",
                                        color = Color.White,
                                        fontWeight = FontWeight.ExtraBold,
                                        fontSize = 16.sp,
                                        letterSpacing = 0.5.sp
                                    )
                                    Icon(
                                        imageVector = if (isLogin) Icons.AutoMirrored.Rounded.ArrowForward else Icons.Rounded.AutoAwesome,
                                        contentDescription = null,
                                        tint = Color.White,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }
                        }

                        Spacer(Modifier.height(if (layout.isCompactLandscape) 12.dp else 18.dp))

                        Row(
                            modifier = Modifier
                                .clip(CircleShape)
                                .clickable(
                                    interactionSource = remember { MutableInteractionSource() },
                                    indication = null
                                ) {
                                    isLogin = !isLogin
                                    errorMsg = null
                                }
                                .padding(horizontal = 12.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Text(
                                text = if (isLogin) "还没有账号？点我注册" else "已有账号？去登录",
                                color = if (isDark) Color(0xFF93C5FD) else candyBlue,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.5.sp
                            )
                            Icon(
                                Icons.AutoMirrored.Rounded.ArrowForward,
                                contentDescription = null,
                                tint = candyPink,
                                modifier = Modifier.size(15.dp)
                            )
                        }
                    }
                }

                if (layout.isWide) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(28.dp)
                    ) {
                        brandColumn(Modifier.weight(0.45f))
                        formColumn(Modifier.weight(0.55f))
                    }
                } else {
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        brandColumn(Modifier.fillMaxWidth())
                        Spacer(Modifier.height(26.dp))
                        formColumn(Modifier.fillMaxWidth())
                    }
                }
            }

            if (!layout.isWide) {
                Spacer(Modifier.height(18.dp))

                Surface(
                    onClick = {
                        if (isSubmitting) return@Surface
                        scope.launch {
                            isSubmitting = true
                            errorMsg = null
                            val res = repo.enterGuestMode(serverUrl)
                            isSubmitting = false
                            res.onSuccess { onAuthenticated() }
                                .onFailure { errorMsg = "无法连接服务器：${it.message}" }
                        }
                    },
                    shape = CircleShape,
                    color = if (isDark) Color.White.copy(alpha = 0.08f) else Color.White.copy(alpha = 0.65f),
                    border = BorderStroke(1.dp, if (isDark) Color.White.copy(alpha = 0.14f) else Color.White)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 18.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(Icons.Rounded.Headphones, contentDescription = null, tint = candyPink, modifier = Modifier.size(16.dp))
                        Text(
                            text = "先随便逛逛曲库 ♪",
                            color = if (isDark) Color(0xFFE2E8F0) else Color(0xFF475569),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun CutePillInput(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    leadingIcon: ImageVector,
    isDark: Boolean,
    enabled: Boolean,
    isPassword: Boolean = false,
    showPassword: Boolean = false,
    onTogglePassword: (() -> Unit)? = null
) {
    val containerUnfocused = if (isDark) Color(0xFF232D47) else Color(0xB8FFFFFF)
    val containerFocused = if (isDark) Color(0xFF2B3757) else Color.White
    val textColor = if (isDark) Color.White else Color(0xFF334155)
    val hintColor = if (isDark) Color(0xFF94A3B8) else Color(0xFF94A3B8)
    val focusRing = Color(0xFFF472B6)

    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        placeholder = { Text(placeholder, color = hintColor, fontSize = 14.sp) },
        leadingIcon = {
            Icon(leadingIcon, contentDescription = null, tint = Color(0xFFF472B6).copy(alpha = 0.85f), modifier = Modifier.size(20.dp))
        },
        trailingIcon = if (isPassword && onTogglePassword != null) {
            {
                IconButton(onClick = onTogglePassword) {
                    Icon(
                        imageVector = if (showPassword) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                        contentDescription = "切换密码可见",
                        tint = hintColor,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
        } else null,
        visualTransformation = if (isPassword && !showPassword) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = if (isPassword) KeyboardType.Password else KeyboardType.Text),
        singleLine = true,
        enabled = enabled,
        shape = RoundedCornerShape(20.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedTextColor = textColor,
            unfocusedTextColor = textColor,
            focusedContainerColor = containerFocused,
            unfocusedContainerColor = containerUnfocused,
            focusedBorderColor = focusRing,
            unfocusedBorderColor = if (isDark) Color.White.copy(alpha = 0.08f) else Color.White.copy(alpha = 0.9f),
            cursorColor = focusRing
        ),
        modifier = Modifier
            .fillMaxWidth()
            .shadow(6.dp, RoundedCornerShape(20.dp), ambientColor = Color(0x18EC4899), spotColor = Color(0x183B82F6))
    )
}
