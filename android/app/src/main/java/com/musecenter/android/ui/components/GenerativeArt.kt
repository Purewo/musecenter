package com.musecenter.android.ui.components

import android.graphics.Bitmap
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import coil3.compose.SubcomposeAsyncImage
import coil3.request.ImageRequest
import coil3.request.allowHardware
import coil3.request.crossfade
import coil3.toBitmap
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Deterministic djb2 hash matching MuseCenter's exact 5 pastel generative art palettes.
 */
data class GenerativePalette(
    val start: Color,
    val end: Color,
    val bokeh1: Offset, // normalized 0..1
    val bokeh2: Offset
)

private val PASTEL_PAIRS = listOf(
    Color(0xFFFECACA) to Color(0xFFFDE047), // Coral -> Yellow
    Color(0xFFA7F3D0) to Color(0xFF67E8F9), // Mint -> Cyan
    Color(0xFFC4B5FD) to Color(0xFFF9A8D4), // Violet -> Pink
    Color(0xFF93C5FD) to Color(0xFFC4B5FD), // Sky -> Violet
    Color(0xFFFDBA74) to Color(0xFFFCD34D)  // Peach -> Amber
)

fun generativePaletteFor(seed: String): GenerativePalette {
    var hash = 5381L
    for (ch in seed) {
        hash = ((hash shl 5) + hash) + ch.code
    }
    val positive = abs(hash)
    val pair = PASTEL_PAIRS[(positive % PASTEL_PAIRS.size).toInt()]
    val x1 = ((positive shr 4) % 60 + 15) / 100f
    val y1 = ((positive shr 10) % 50 + 15) / 100f
    val x2 = ((positive shr 16) % 50 + 35) / 100f
    val y2 = ((positive shr 22) % 50 + 35) / 100f
    return GenerativePalette(pair.first, pair.second, Offset(x1, y1), Offset(x2, y2))
}

@Composable
fun GenerativeCoverArt(
    seed: String,
    modifier: Modifier = Modifier
) {
    val palette = remember(seed) { generativePaletteFor(seed) }
    Canvas(modifier = modifier) {
        drawRect(
            brush = Brush.linearGradient(
                colors = listOf(palette.start, palette.end),
                start = Offset.Zero,
                end = Offset(size.width, size.height)
            )
        )
        val r1 = size.minDimension * 0.48f
        val c1 = Offset(size.width * palette.bokeh1.x, size.height * palette.bokeh1.y)
        drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(Color.White.copy(alpha = 0.42f), Color.Transparent),
                center = c1,
                radius = r1
            ),
            radius = r1,
            center = c1
        )
        val r2 = size.minDimension * 0.42f
        val c2 = Offset(size.width * palette.bokeh2.x, size.height * palette.bokeh2.y)
        drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(Color.White.copy(alpha = 0.34f), Color.Transparent),
                center = c2,
                radius = r2
            ),
            radius = r2,
            center = c2
        )
    }
}

@Composable
fun MuseArtwork(
    url: String?,
    seed: String,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    contentScale: ContentScale = ContentScale.Crop,
    onBitmapLoaded: ((Bitmap) -> Unit)? = null
) {
    val context = LocalContext.current
    if (url.isNullOrBlank()) {
        GenerativeCoverArt(seed = seed, modifier = modifier)
        return
    }
    Box(modifier = modifier) {
        val request = remember(url, onBitmapLoaded != null) {
            ImageRequest.Builder(context)
                .data(url)
                .crossfade(true)
                .allowHardware(onBitmapLoaded == null)
                .build()
        }
        SubcomposeAsyncImage(
            model = request,
            contentDescription = contentDescription,
            contentScale = contentScale,
            modifier = Modifier.fillMaxSize(),
            loading = { GenerativeCoverArt(seed = seed, modifier = Modifier.fillMaxSize()) },
            error = { GenerativeCoverArt(seed = seed, modifier = Modifier.fillMaxSize()) },
            onSuccess = { state ->
                if (onBitmapLoaded != null) {
                    runCatching { state.result.image.toBitmap() }.onSuccess(onBitmapLoaded)
                }
            }
        )
    }
}

/**
 * MuseCenter signature HSL envelope theme extraction for "风中信笺" (Wind Letter):
 * Downsamples cover art to 1x1 pixel, converts RGB -> HSL, and chooses:
 * - SKY_BLUE ("晴空蓝")
 * - WISTERIA ("紫藤夜")
 * - ROSE_PINK ("玫瑰粉")
 */
enum class EnvelopeTheme(
    val label: String,
    val bodyStart: Color,
    val bodyEnd: Color,
    val flapColor: Color,
    val sealBg: Color,
    val sealIcon: Color,
    val textMain: Color,
    val textSub: Color,
    val lineColor: Color
) {
    SKY_BLUE(
        label = "晴空蓝",
        bodyStart = Color(0xFFBAE6FD),
        bodyEnd = Color(0xFFBFDBFE),
        flapColor = Color(0xFF7DD3FC),
        sealBg = Color(0xFFFB7185),
        sealIcon = Color.White,
        textMain = Color(0xFF60A5FA),
        textSub = Color(0xFF93C5FD),
        lineColor = Color(0xFFDBEAFE)
    ),
    WISTERIA(
        label = "紫藤夜",
        bodyStart = Color(0xFFDDD6FE),
        bodyEnd = Color(0xFFC4B5FD),
        flapColor = Color(0xFFA78BFA),
        sealBg = Color(0xFF34D399),
        sealIcon = Color.White,
        textMain = Color(0xFF8B5CF6),
        textSub = Color(0xFFA78BFA),
        lineColor = Color(0xFFEDE9FE)
    ),
    ROSE_PINK(
        label = "玫瑰粉",
        bodyStart = Color(0xFFFBCFE8),
        bodyEnd = Color(0xFFFECDD3),
        flapColor = Color(0xFFF9A8D4),
        sealBg = Color(0xFF38BDF8),
        sealIcon = Color.White,
        textMain = Color(0xFFFB7185),
        textSub = Color(0xFFFDA4AF),
        lineColor = Color(0xFFFFE4E6)
    )
}

fun extractEnvelopeTheme(bitmap: Bitmap?): EnvelopeTheme {
    if (bitmap == null) return EnvelopeTheme.SKY_BLUE
    return runCatching {
        val scaled = Bitmap.createScaledBitmap(bitmap, 1, 1, true)
        val pixel = scaled.getPixel(0, 0)
        if (scaled != bitmap) scaled.recycle()
        val r = ((pixel shr 16) and 0xFF) / 255f
        val g = ((pixel shr 8) and 0xFF) / 255f
        val b = (pixel and 0xFF) / 255f

        val maxC = max(r, max(g, b))
        val minC = min(r, min(g, b))
        val l = (maxC + minC) / 2f
        val d = maxC - minC
        val s = if (d == 0f) 0f else d / (1f - abs(2f * l - 1f))
        val h = when {
            d == 0f -> 0f
            maxC == r -> (((g - b) / d) % 6f) * 60f
            maxC == g -> (((b - r) / d) + 2f) * 60f
            else -> (((r - g) / d) + 4f) * 60f
        }.let { if (it < 0f) it + 360f else it }

        when {
            l < 0.45f -> EnvelopeTheme.WISTERIA
            s < 0.25f -> EnvelopeTheme.SKY_BLUE
            h in 240f..300f -> EnvelopeTheme.WISTERIA
            h > 300f || h <= 40f -> if (l < 0.65f) EnvelopeTheme.WISTERIA else EnvelopeTheme.ROSE_PINK
            else -> EnvelopeTheme.SKY_BLUE
        }
    }.getOrDefault(EnvelopeTheme.SKY_BLUE)
}

fun extractDominantAccent(bitmap: Bitmap?, fallback: Color): Color {
    if (bitmap == null) return fallback
    return runCatching {
        val scaled = Bitmap.createScaledBitmap(bitmap, 4, 4, true)
        var rSum = 0L
        var gSum = 0L
        var bSum = 0L
        var count = 0
        for (x in 0 until 4) {
            for (y in 0 until 4) {
                val px = scaled.getPixel(x, y)
                rSum += (px shr 16) and 0xFF
                gSum += (px shr 8) and 0xFF
                bSum += px and 0xFF
                count++
            }
        }
        if (scaled != bitmap) scaled.recycle()
        Color(
            red = (rSum / count).toInt().coerceIn(30, 235),
            green = (gSum / count).toInt().coerceIn(30, 235),
            blue = (bSum / count).toInt().coerceIn(30, 235)
        )
    }.getOrDefault(fallback)
}

/**
 * Multi-stop splatter pigment palette extracted from album artwork for "流彩彩胶" (Color Splatter Vinyl).
 */
data class VinylPigmentPalette(
    val base: Color,
    val vibrant: Color,
    val deep: Color,
    val highlight: Color
)

fun extractVinylPigmentPalette(bitmap: Bitmap?, seed: String): VinylPigmentPalette {
    val gen = generativePaletteFor(seed)
    val fallback = VinylPigmentPalette(
        base = Color(
            red = (gen.start.red * 0.65f + 0.35f).coerceIn(0f, 1f),
            green = (gen.start.green * 0.65f + 0.35f).coerceIn(0f, 1f),
            blue = (gen.start.blue * 0.65f + 0.35f).coerceIn(0f, 1f)
        ),
        vibrant = gen.end,
        deep = Color(
            red = (gen.start.red * 0.42f).coerceIn(0f, 1f),
            green = (gen.start.green * 0.42f).coerceIn(0f, 1f),
            blue = (gen.start.blue * 0.48f).coerceIn(0f, 1f)
        ),
        highlight = Color(
            red = (gen.end.red * 0.5f + 0.5f).coerceIn(0f, 1f),
            green = (gen.end.green * 0.5f + 0.5f).coerceIn(0f, 1f),
            blue = (gen.end.blue * 0.5f + 0.5f).coerceIn(0f, 1f)
        )
    )
    if (bitmap == null) return fallback

    return runCatching {
        val grid = 10
        val scaled = Bitmap.createScaledBitmap(bitmap, grid, grid, true)
        var bestSatScore = -1f
        var vibrantColor = fallback.vibrant
        var bestLightScore = -1f
        var baseColor = fallback.base
        var bestDeepScore = -1f
        var deepColor = fallback.deep
        var rAvg = 0f
        var gAvg = 0f
        var bAvg = 0f
        val total = grid * grid

        for (x in 0 until grid) {
            for (y in 0 until grid) {
                val px = scaled.getPixel(x, y)
                val r = ((px shr 16) and 0xFF) / 255f
                val g = ((px shr 8) and 0xFF) / 255f
                val b = (px and 0xFF) / 255f
                rAvg += r
                gAvg += g
                bAvg += b

                val maxC = max(r, max(g, b))
                val minC = min(r, min(g, b))
                val l = (maxC + minC) / 2f
                val d = maxC - minC
                val s = if (d == 0f) 0f else d / (1f - abs(2f * l - 1f))

                // Vibrant mid-tone pigment for main splatter streaks
                val satScore = s * (1f - abs(l - 0.52f) * 1.35f)
                if (satScore > bestSatScore) {
                    bestSatScore = satScore
                    vibrantColor = Color(r, g, b)
                }

                // Bright luminous tint for translucent vinyl body
                val lightScore = l * 0.65f + s * 0.45f
                if (l in 0.42f..0.90f && lightScore > bestLightScore) {
                    bestLightScore = lightScore
                    baseColor = Color(
                        red = (r * 0.78f + 0.22f).coerceIn(0f, 1f),
                        green = (g * 0.78f + 0.22f).coerceIn(0f, 1f),
                        blue = (b * 0.78f + 0.22f).coerceIn(0f, 1f)
                    )
                }

                // Deep saturated shadow streak for marbling contrast
                val deepScore = s * 0.7f + (1f - l) * 0.55f
                if (l in 0.12f..0.48f && deepScore > bestDeepScore) {
                    bestDeepScore = deepScore
                    deepColor = Color(r, g, b)
                }
            }
        }
        if (scaled != bitmap) scaled.recycle()

        if (bestSatScore < 0.16f) {
            // Very monochrome cover -> boost with airy icy cyan/silver marble sheen
            val avgR = (rAvg / total).coerceIn(0.15f, 0.85f)
            val avgG = (gAvg / total).coerceIn(0.15f, 0.85f)
            val avgB = (bAvg / total).coerceIn(0.15f, 0.85f)
            return VinylPigmentPalette(
                base = Color((avgR + 0.35f).coerceAtMost(0.95f), (avgG + 0.38f).coerceAtMost(0.96f), (avgB + 0.44f).coerceAtMost(0.98f)),
                vibrant = Color((avgR * 0.65f + 0.20f).coerceIn(0f, 1f), (avgG * 0.78f + 0.22f).coerceIn(0f, 1f), (avgB * 0.95f + 0.25f).coerceIn(0f, 1f)),
                deep = Color((avgR * 0.35f).coerceIn(0.05f, 0.4f), (avgG * 0.38f).coerceIn(0.06f, 0.42f), (avgB * 0.48f).coerceIn(0.08f, 0.5f)),
                highlight = Color(0xFFE0F2FE)
            )
        }

        val highlight = Color(
            red = (baseColor.red * 0.55f + 0.45f).coerceIn(0f, 1f),
            green = (baseColor.green * 0.55f + 0.45f).coerceIn(0f, 1f),
            blue = (baseColor.blue * 0.55f + 0.45f).coerceIn(0f, 1f)
        )
        VinylPigmentPalette(
            base = baseColor,
            vibrant = vibrantColor,
            deep = deepColor,
            highlight = highlight
        )
    }.getOrDefault(fallback)
}
