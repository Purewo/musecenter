package com.musecenter.android.ui.player

import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.player.VisualizerBus
import kotlin.math.*

/**
 * 40-bar rounded spectrum visualizer driven by real-time ExoPlayer PCM FFT.
 * Gracefully decays to zero when paused.
 */
@Composable
fun SpectrumVisualizer(
    isPlaying: Boolean,
    accentColor: Color = Color(0xFF93C5FD),
    modifier: Modifier = Modifier
) {
    val frame by VisualizerBus.frame.collectAsStateWithLifecycle()
    val infinite = rememberInfiniteTransition(label = "spec_idle")
    val phase by infinite.animateFloat(
        initialValue = 0f,
        targetValue = (2 * PI).toFloat(),
        animationSpec = infiniteRepeatable(tween(2400, easing = LinearEasing)),
        label = "spec_phase"
    )
    val barsCount = 40
    val display = remember { FloatArray(barsCount) }

    Canvas(modifier = modifier) {
        val fresh = isPlaying && (System.currentTimeMillis() - frame.timestampMs < 600L)
        val gap = 3.dp.toPx()
        val barWidth = ((size.width - gap * (barsCount - 1)) / barsCount).coerceAtLeast(2f)
        for (i in 0 until barsCount) {
            val target = when {
                !isPlaying -> 0.04f
                fresh -> {
                    val srcIdx = (i * frame.spectrum.size / barsCount).coerceIn(0, frame.spectrum.lastIndex)
                    frame.spectrum[srcIdx].coerceIn(0.05f, 1f)
                }
                else -> {
                    // Subtle fallback shimmer only if codec bypasses PCM16
                    (0.18f + 0.25f * abs(sin(phase + i * 0.35f))).coerceIn(0.05f, 0.8f)
                }
            }
            display[i] = display[i] * 0.65f + target * 0.35f
            val h = (size.height * display[i]).coerceAtLeast(3.dp.toPx())
            val x = i * (barWidth + gap)
            val y = size.height - h
            drawRoundRect(
                brush = Brush.verticalGradient(
                    colors = listOf(Color.White.copy(alpha = 0.88f), accentColor.copy(alpha = 0.35f), Color.White.copy(alpha = 0.08f)),
                    startY = y,
                    endY = size.height
                ),
                topLeft = Offset(x, y),
                size = Size(barWidth, h),
                cornerRadius = CornerRadius(barWidth / 2f, barWidth / 2f)
            )
        }
    }
}

/**
 * Continuous smooth oscilloscope wave visualizer for Portrait & AI Art modes.
 */
@Composable
fun WaveVisualizer(
    isPlaying: Boolean,
    color: Color = Color.White,
    modifier: Modifier = Modifier
) {
    val frame by VisualizerBus.frame.collectAsStateWithLifecycle()
    val infinite = rememberInfiniteTransition(label = "wave_idle")
    val phase by infinite.animateFloat(
        initialValue = 0f,
        targetValue = (2 * PI).toFloat(),
        animationSpec = infiniteRepeatable(tween(2600, easing = LinearEasing)),
        label = "wave_phase"
    )

    Canvas(modifier = modifier) {
        val pts = frame.waveform
        val fresh = isPlaying && (System.currentTimeMillis() - frame.timestampMs < 600L)
        val count = pts.size
        val midY = size.height / 2f
        val stepX = size.width / (count - 1).coerceAtLeast(1)
        val path = Path()
        for (i in 0 until count) {
            val env = sin(PI * i / (count - 1)).toFloat()
            val amp = when {
                !isPlaying -> 0f
                fresh -> pts[i] * env
                else -> 0.25f * sin(phase + i * 0.28f) * env
            }
            val x = i * stepX
            val y = midY + amp * (size.height * 0.44f)
            if (i == 0) path.moveTo(x, y) else {
                val prevX = (i - 1) * stepX
                val ctrlX = (prevX + x) / 2f
                path.quadraticTo(ctrlX, y, x, y)
            }
        }
        drawPath(
            path = path,
            brush = Brush.horizontalGradient(
                listOf(color.copy(alpha = 0.1f), color.copy(alpha = 0.78f), color.copy(alpha = 0.1f))
            ),
            style = Stroke(width = 2.6.dp.toPx(), cap = StrokeCap.Round)
        )
    }
}

/**
 * 60-bar radial circular visualizer for Rhythm, Starry, Light Disc, and Vinyl modes.
 */
@Composable
fun CircleVisualizer(
    isPlaying: Boolean,
    innerRadiusFraction: Float = 0.36f,
    maxBarLengthFraction: Float = 0.13f,
    color: Color = Color.White,
    modifier: Modifier = Modifier
) {
    val frame by VisualizerBus.frame.collectAsStateWithLifecycle()
    val infinite = rememberInfiniteTransition(label = "circle_idle")
    val phase by infinite.animateFloat(
        initialValue = 0f,
        targetValue = (2 * PI).toFloat(),
        animationSpec = infiniteRepeatable(tween(3000, easing = LinearEasing)),
        label = "circle_phase"
    )
    val count = 60
    val smoothed = remember { FloatArray(count) }

    Canvas(modifier = modifier) {
        val fresh = isPlaying && (System.currentTimeMillis() - frame.timestampMs < 600L)
        val cx = size.width / 2f
        val cy = size.height / 2f
        val baseR = size.minDimension * innerRadiusFraction
        val maxLen = size.minDimension * maxBarLengthFraction
        val strokePx = 3.dp.toPx()

        for (i in 0 until count) {
            val target = when {
                !isPlaying -> 0.04f
                fresh -> frame.spectrum[i % frame.spectrum.size].coerceIn(0.05f, 1f)
                else -> (0.14f + 0.22f * abs(sin(phase + i * 0.25f))).coerceIn(0.05f, 0.7f)
            }
            smoothed[i] = smoothed[i] * 0.65f + target * 0.35f
            val angle = (2.0 * PI * i / count) - PI / 2.0
            val cosA = cos(angle).toFloat()
            val sinA = sin(angle).toFloat()
            val len = maxLen * smoothed[i]
            val start = Offset(cx + cosA * baseR, cy + sinA * baseR)
            val end = Offset(cx + cosA * (baseR + len), cy + sinA * (baseR + len))
            drawLine(
                color = color.copy(alpha = (0.28f + smoothed[i] * 0.62f).coerceIn(0.2f, 0.92f)),
                start = start,
                end = end,
                strokeWidth = strokePx,
                cap = StrokeCap.Round
            )
        }
    }
}
