package com.musecenter.android.ui.components

import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BrightnessAuto
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.musecenter.android.data.model.ThemeMode
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.random.Random

/**
 * Full-screen celestial visual transition when switching ThemeMode:
 * - LIGHT (晨光净界): Warm morning sunburst + rotating sunbeams + floating golden motes
 * - DARK (深夜净界): Starry midnight eclipse ripple + twinkling constellation + shooting star
 * - SYSTEM (跟随系统): Dual dawn-to-dusk aurora rings + iridescent prism crest
 *
 * Commits the actual theme change cleanly at the peak of the bloom (~38% progress) so the
 * palette switch feels seamless and cinematic.
 */
@Composable
fun ThemeTransitionOverlay(
    targetMode: ThemeMode?,
    triggerId: Int,
    onCommitTheme: (ThemeMode) -> Unit,
    onFinished: () -> Unit
) {
    if (targetMode == null || triggerId == 0) return

    val progress = remember { Animatable(0f) }
    val particles = remember(triggerId) {
        val rng = Random(triggerId * 997 + targetMode.ordinal * 31)
        List(28) {
            FloatArray(4) { i ->
                when (i) {
                    0 -> rng.nextFloat() // x norm
                    1 -> rng.nextFloat() // y norm
                    2 -> 1.8f + rng.nextFloat() * 3.2f // radius dp
                    else -> rng.nextFloat() * (2f * PI.toFloat()) // phase
                }
            }
        }
    }

    LaunchedEffect(triggerId, targetMode) {
        var committed = false
        progress.snapTo(0f)
        progress.animateTo(
            targetValue = 1f,
            animationSpec = tween(
                durationMillis = 1550,
                easing = CubicBezierEasing(0.32f, 0f, 0.20f, 1f)
            )
        ) {
            if (!committed && value >= 0.46f) {
                committed = true
                onCommitTheme(targetMode)
            }
        }
        if (!committed) {
            onCommitTheme(targetMode)
        }
        onFinished()
    }

    val p = progress.value
    // Serene unhurried veil: blooms 0..0.42, rests gracefully at peak 0.42..0.58, melts away 0.58..1.0
    val veilAlpha = when {
        p < 0.42f -> (p / 0.42f).coerceIn(0f, 1f)
        p < 0.58f -> 1f
        else -> (1f - (p - 0.58f) / 0.42f).coerceIn(0f, 1f)
    }
    val emblemScale = when {
        p < 0.44f -> 0.66f + (p / 0.44f) * 0.36f
        else -> 1.02f + ((p - 0.44f) / 0.56f) * 0.14f
    }
    val emblemAlpha = when {
        p < 0.28f -> (p / 0.28f).coerceIn(0f, 1f)
        p < 0.64f -> 1f
        else -> (1f - (p - 0.64f) / 0.36f).coerceIn(0f, 1f)
    }

    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val cx = size.width / 2f
            val cy = size.height / 2f
            val maxRadius = hypot(cx, cy) * 1.18f
            val bloomRadius = (maxRadius * (0.12f + p * 1.25f)).coerceAtLeast(1f)

            when (targetMode) {
                ThemeMode.LIGHT -> {
                    // Warm pearl-golden morning sunburst bloom
                    drawCircle(
                        brush = Brush.radialGradient(
                            colors = listOf(
                                Color(0xFFFFFBEB).copy(alpha = 0.96f * veilAlpha),
                                Color(0xFFFEF3C7).copy(alpha = 0.92f * veilAlpha),
                                Color(0xFFE0F2FE).copy(alpha = 0.86f * veilAlpha),
                                Color.Transparent
                            ),
                            center = Offset(cx, cy),
                            radius = bloomRadius
                        ),
                        radius = bloomRadius,
                        center = Offset(cx, cy)
                    )
                    // 12 gentle rotating sunbeams
                    val beamCount = 12
                    val baseAngle = p * 0.65f
                    val innerR = 64.dp.toPx()
                    val outerR = (155.dp.toPx() + p * 130.dp.toPx())
                    for (i in 0 until beamCount) {
                        val a = baseAngle + i * (2f * PI.toFloat() / beamCount)
                        val start = Offset(cx + cos(a) * innerR, cy + sin(a) * innerR)
                        val end = Offset(cx + cos(a) * outerR, cy + sin(a) * outerR)
                        drawLine(
                            brush = Brush.linearGradient(
                                listOf(Color(0xFFF59E0B).copy(alpha = 0.48f * emblemAlpha), Color.Transparent),
                                start = start,
                                end = end
                            ),
                            start = start,
                            end = end,
                            strokeWidth = 3.2.dp.toPx(),
                            cap = StrokeCap.Round
                        )
                    }
                    // Floating golden morning motes
                    particles.forEach { pt ->
                        val px = size.width * pt[0]
                        val py = size.height * pt[1] - p * 36.dp.toPx()
                        val twinkle = (0.4f + 0.6f * sin(p * 6f + pt[3])).coerceIn(0.15f, 1f)
                        drawCircle(
                            color = Color(0xFFF59E0B).copy(alpha = 0.36f * veilAlpha * twinkle),
                            radius = pt[2].dp.toPx(),
                            center = Offset(px, py)
                        )
                    }
                }

                ThemeMode.DARK -> {
                    // Velvet cosmic midnight bloom
                    drawCircle(
                        brush = Brush.radialGradient(
                            colors = listOf(
                                Color(0xFF0F172A).copy(alpha = 0.96f * veilAlpha),
                                Color(0xFF070B16).copy(alpha = 0.94f * veilAlpha),
                                Color(0xFF1E3A8A).copy(alpha = 0.65f * veilAlpha),
                                Color.Transparent
                            ),
                            center = Offset(cx, cy),
                            radius = bloomRadius
                        ),
                        radius = bloomRadius,
                        center = Offset(cx, cy)
                    )
                    // Expanding cosmic halo ring
                    drawCircle(
                        color = Color(0xFF60A5FA).copy(alpha = 0.42f * emblemAlpha),
                        radius = (72.dp.toPx() + p * 180.dp.toPx()),
                        center = Offset(cx, cy),
                        style = Stroke(width = 2.dp.toPx())
                    )
                    // 28 twinkling stars
                    particles.forEach { pt ->
                        val twinkle = (0.35f + 0.65f * sin(p * 7.5f + pt[3])).coerceIn(0.1f, 1f)
                        drawCircle(
                            color = Color.White.copy(alpha = 0.85f * veilAlpha * twinkle),
                            radius = (pt[2] * 0.72f).dp.toPx(),
                            center = Offset(size.width * pt[0], size.height * pt[1])
                        )
                    }
                    // Diagonal shooting meteor streaking gently across top-right to mid-left
                    val meteorT = ((p - 0.14f) / 0.68f).coerceIn(0f, 1f)
                    if (meteorT in 0.01f..0.99f) {
                        val headX = size.width * (0.95f - meteorT * 0.9f)
                        val headY = size.height * (0.14f + meteorT * 0.32f)
                        val tailLen = 110.dp.toPx()
                        val tailX = headX + tailLen * 0.86f
                        val tailY = headY - tailLen * 0.42f
                        val fade = sin(PI * meteorT).toFloat().coerceIn(0f, 1f)
                        drawLine(
                            brush = Brush.linearGradient(
                                listOf(Color.White.copy(alpha = 0.92f * fade), Color(0xFF93C5FD).copy(alpha = 0.4f * fade), Color.Transparent),
                                start = Offset(headX, headY),
                                end = Offset(tailX, tailY)
                            ),
                            start = Offset(headX, headY),
                            end = Offset(tailX, tailY),
                            strokeWidth = 2.6.dp.toPx(),
                            cap = StrokeCap.Round
                        )
                    }
                }

                ThemeMode.SYSTEM -> {
                    // Iridescent day-night aurora ripple
                    drawCircle(
                        brush = Brush.radialGradient(
                            colors = listOf(
                                Color(0xFF0F172A).copy(alpha = 0.88f * veilAlpha),
                                Color(0xFF1D4ED8).copy(alpha = 0.72f * veilAlpha),
                                Color(0xFF38BDF8).copy(alpha = 0.48f * veilAlpha),
                                Color.Transparent
                            ),
                            center = Offset(cx, cy),
                            radius = bloomRadius
                        ),
                        radius = bloomRadius,
                        center = Offset(cx, cy)
                    )
                    // Dual concentric dawn/dusk rings
                    drawCircle(
                        color = Color(0xFFFBBF24).copy(alpha = 0.45f * emblemAlpha),
                        radius = 66.dp.toPx() + p * 145.dp.toPx(),
                        center = Offset(cx, cy),
                        style = Stroke(width = 2.4.dp.toPx())
                    )
                    drawCircle(
                        color = Color(0xFF93C5FD).copy(alpha = 0.55f * emblemAlpha),
                        radius = 50.dp.toPx() + p * 190.dp.toPx(),
                        center = Offset(cx, cy),
                        style = Stroke(width = 1.6.dp.toPx())
                    )
                }
            }
        }

        // Center Celestial Emblem Crest
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp),
            modifier = Modifier
                .scale(emblemScale)
                .alpha(emblemAlpha)
        ) {
            val orbBrush = when (targetMode) {
                ThemeMode.LIGHT -> Brush.linearGradient(listOf(Color(0xFFFDE68A), Color(0xFFF59E0B)))
                ThemeMode.DARK -> Brush.linearGradient(listOf(Color(0xFF3B82F6), Color(0xFF0F172A)))
                ThemeMode.SYSTEM -> Brush.linearGradient(listOf(Color(0xFF38BDF8), Color(0xFF2563EB), Color(0xFFF59E0B)))
            }
            val icon = when (targetMode) {
                ThemeMode.LIGHT -> Icons.Rounded.WbSunny
                ThemeMode.DARK -> Icons.Rounded.DarkMode
                ThemeMode.SYSTEM -> Icons.Rounded.BrightnessAuto
            }
            val iconRot = when (targetMode) {
                ThemeMode.LIGHT -> p * 55f
                ThemeMode.DARK -> -14f + p * 22f
                ThemeMode.SYSTEM -> p * 180f
            }
            val textColor = if (targetMode == ThemeMode.LIGHT) Color(0xFF0F172A) else Color.White

            Box(
                modifier = Modifier
                    .size(86.dp)
                    .shadow(24.dp, CircleShape, spotColor = if (targetMode == ThemeMode.LIGHT) Color(0xFFF59E0B) else Color(0xFF3B82F6))
                    .clip(CircleShape)
                    .background(orbBrush)
                    .border(2.dp, Color.White.copy(alpha = 0.65f), CircleShape),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = Color.White,
                    modifier = Modifier
                        .size(40.dp)
                        .rotate(iconRot)
                )
            }

            Text(
                text = targetMode.label,
                color = textColor,
                fontSize = 16.sp,
                fontWeight = FontWeight.ExtraBold,
                letterSpacing = 1.2.sp
            )
        }
    }
}
