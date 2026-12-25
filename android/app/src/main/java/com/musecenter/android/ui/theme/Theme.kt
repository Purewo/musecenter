package com.musecenter.android.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.musecenter.android.data.model.ThemeMode

@Immutable
data class MuseColors(
    val isDark: Boolean,
    val canvas: Color,
    val surface: Color,
    val surfaceElevated: Color,
    val surfaceGlass: Color,
    val borderSubtle: Color,
    val textPrimary: Color,
    val textSecondary: Color,
    val textMuted: Color,
    val accent: Color,
    val accentSoft: Color,
    val orbTopLeft: Color,
    val orbBottomRight: Color,
    val dockBackground: Color,
    val dockBorder: Color,
    val chipBackground: Color,
    val danger: Color,
    val success: Color,
    val love: Color
)

private val SanctuaryLightColors = MuseColors(
    isDark = false,
    canvas = Color(0xFFF6F8FC),
    surface = Color(0xFFFFFFFF),
    surfaceElevated = Color(0xFFFFFFFF),
    surfaceGlass = Color(0xEBFFFFFF),
    borderSubtle = Color(0xFFE9EFF7),
    textPrimary = Color(0xFF0F172A),
    textSecondary = Color(0xFF52627A),
    textMuted = Color(0xFF94A3B8),
    accent = Color(0xFF2563EB),
    accentSoft = Color(0xFFEFF6FF),
    orbTopLeft = Color(0x4D93C5FD),
    orbBottomRight = Color(0x4DFBCFE8),
    dockBackground = Color(0xF2FFFFFF),
    dockBorder = Color(0xFFE2E8F0),
    chipBackground = Color(0xFFF1F5F9),
    danger = Color(0xFFEF4444),
    success = Color(0xFF10B981),
    love = Color(0xFFF43F5E)
)

private val SanctuaryDarkColors = MuseColors(
    isDark = true,
    canvas = Color(0xFF0A0F1E),
    surface = Color(0xFF131B2E),
    surfaceElevated = Color(0xFF1A243C),
    surfaceGlass = Color(0xD9151E33),
    borderSubtle = Color(0xFF23304C),
    textPrimary = Color(0xFFF8FAFC),
    textSecondary = Color(0xFF94A3B8),
    textMuted = Color(0xFF64748B),
    accent = Color(0xFF60A5FA),
    accentSoft = Color(0x293B82F6),
    orbTopLeft = Color(0x331D4ED8),
    orbBottomRight = Color(0x2E9D174D),
    dockBackground = Color(0xEB131B2E),
    dockBorder = Color(0xFF253252),
    chipBackground = Color(0xFF1C2742),
    danger = Color(0xFFF87171),
    success = Color(0xFF34D399),
    love = Color(0xFFFB7185)
)

object MuseGradients {
    val Favorites = Brush.linearGradient(listOf(Color(0xFFFF9A9E), Color(0xFFFECFEF)))
    val Playlists = Brush.linearGradient(listOf(Color(0xFFA18CD1), Color(0xFFFBC2EB)))
    val Albums = Brush.linearGradient(listOf(Color(0xFF8FD3F4), Color(0xFF84FAB0)))
    val Fresh = Brush.linearGradient(listOf(Color(0xFFF6D365), Color(0xFFFDA085)))
    val BrandBlue = Brush.linearGradient(listOf(Color(0xFF2563EB), Color(0xFF4F46E5)))
    val RoseActive = Brush.linearGradient(listOf(Color(0xFFFB7185), Color(0xFFEC4899)))
    val EmeraldCloud = Brush.linearGradient(listOf(Color(0xFF34D399), Color(0xFF0D9488)))
    val CyanDiscover = Brush.linearGradient(listOf(Color(0xFF38BDF8), Color(0xFF3B82F6)))
    val IndigoShare = Brush.linearGradient(listOf(Color(0xFF818CF8), Color(0xFF6366F1)))
}

val LocalMuseColors = staticCompositionLocalOf { SanctuaryLightColors }

val MonoNumberStyle = TextStyle(
    fontFamily = FontFamily.Monospace,
    fontWeight = FontWeight.Medium,
    fontFeatureSettings = "tnum"
)

private val MuseTypography = Typography(
    displaySmall = TextStyle(fontSize = 30.sp, lineHeight = 36.sp, fontWeight = FontWeight.Black, letterSpacing = (-0.6).sp),
    headlineMedium = TextStyle(fontSize = 24.sp, lineHeight = 30.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = (-0.4).sp),
    headlineSmall = TextStyle(fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.2).sp),
    titleLarge = TextStyle(fontSize = 18.sp, lineHeight = 24.sp, fontWeight = FontWeight.Bold),
    titleMedium = TextStyle(fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold),
    titleSmall = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold),
    bodyLarge = TextStyle(fontSize = 15.sp, lineHeight = 22.sp, fontWeight = FontWeight.Normal),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Normal),
    bodySmall = TextStyle(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Normal),
    labelLarge = TextStyle(fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Bold),
    labelMedium = TextStyle(fontSize = 11.sp, lineHeight = 14.sp, fontWeight = FontWeight.SemiBold),
    labelSmall = TextStyle(fontSize = 10.sp, lineHeight = 12.sp, fontWeight = FontWeight.Bold)
)

@Composable
fun MuseCenterTheme(
    themeMode: ThemeMode = ThemeMode.SYSTEM,
    content: @Composable () -> Unit
) {
    val dark = when (themeMode) {
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
        ThemeMode.LIGHT -> false
        ThemeMode.DARK -> true
    }
    val museColors = if (dark) SanctuaryDarkColors else SanctuaryLightColors
    val m3Scheme = if (dark) {
        darkColorScheme(
            primary = museColors.accent,
            onPrimary = Color.White,
            background = museColors.canvas,
            onBackground = museColors.textPrimary,
            surface = museColors.surface,
            onSurface = museColors.textPrimary,
            surfaceVariant = museColors.surfaceElevated,
            onSurfaceVariant = museColors.textSecondary,
            outline = museColors.borderSubtle,
            error = museColors.danger
        )
    } else {
        lightColorScheme(
            primary = museColors.accent,
            onPrimary = Color.White,
            background = museColors.canvas,
            onBackground = museColors.textPrimary,
            surface = museColors.surface,
            onSurface = museColors.textPrimary,
            surfaceVariant = museColors.chipBackground,
            onSurfaceVariant = museColors.textSecondary,
            outline = museColors.borderSubtle,
            error = museColors.danger
        )
    }

    CompositionLocalProvider(LocalMuseColors provides museColors) {
        MaterialTheme(
            colorScheme = m3Scheme,
            typography = MuseTypography,
            content = content
        )
    }
}
