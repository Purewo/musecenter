package com.musecenter.android.ui.theme

import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Three-tier adaptive layout classifier:
 * - PHONE_PORTRAIT: classic single-hand portrait mobile experience
 * - PHONE_LANDSCAPE: wide & short screens (height < 520dp, e.g., rotated phones / car displays)
 * - TABLET_MEDIUM: foldables & portrait tablets (600dp..839dp wide, height >= 520dp)
 * - TABLET_EXPANDED: full landscape tablets (>= 840dp wide, height >= 520dp) -> desktop-inspired sidebar + dual-pane
 */
enum class LayoutMode {
    PHONE_PORTRAIT,
    PHONE_LANDSCAPE,
    TABLET_MEDIUM,
    TABLET_EXPANDED
}

@Immutable
data class AdaptiveLayoutInfo(
    val mode: LayoutMode = LayoutMode.PHONE_PORTRAIT,
    val widthDp: Dp = 390.dp,
    val heightDp: Dp = 844.dp
) {
    val isPhonePortrait: Boolean get() = mode == LayoutMode.PHONE_PORTRAIT
    val isCompactLandscape: Boolean get() = mode == LayoutMode.PHONE_LANDSCAPE
    val isTablet: Boolean get() = mode == LayoutMode.TABLET_MEDIUM || mode == LayoutMode.TABLET_EXPANDED
    val isWide: Boolean get() = mode != LayoutMode.PHONE_PORTRAIT

    val useSideNavigation: Boolean get() = isWide
    val useExpandedSidebar: Boolean get() = mode == LayoutMode.TABLET_EXPANDED
    val useDesktopPlayerBar: Boolean get() = isWide
    val useSplitCollectionDetail: Boolean get() = isTablet
    val useTheaterPlayer: Boolean get() = isWide

    val gridColumns: Int
        get() = when {
            widthDp >= 1120.dp -> 5
            widthDp >= 840.dp -> 4
            widthDp >= 560.dp -> 3
            else -> 2
        }

    val horizontalPadding: Dp
        get() = when (mode) {
            LayoutMode.TABLET_EXPANDED -> 28.dp
            LayoutMode.TABLET_MEDIUM -> 24.dp
            LayoutMode.PHONE_LANDSCAPE -> 18.dp
            LayoutMode.PHONE_PORTRAIT -> 20.dp
        }

    val bottomContentPadding: Dp
        get() = when (mode) {
            LayoutMode.PHONE_PORTRAIT -> 180.dp
            LayoutMode.PHONE_LANDSCAPE -> 84.dp
            LayoutMode.TABLET_MEDIUM, LayoutMode.TABLET_EXPANDED -> 108.dp
        }
}

val LocalAdaptiveLayout = staticCompositionLocalOf { AdaptiveLayoutInfo() }

@Composable
fun ProvideAdaptiveLayout(
    content: @Composable () -> Unit
) {
    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val w = maxWidth
        val h = maxHeight
        val mode = when {
            w >= 840.dp && h >= 520.dp -> LayoutMode.TABLET_EXPANDED
            w >= 600.dp && h >= 520.dp -> LayoutMode.TABLET_MEDIUM
            w >= 560.dp && h < 520.dp -> LayoutMode.PHONE_LANDSCAPE
            else -> LayoutMode.PHONE_PORTRAIT
        }
        val info = AdaptiveLayoutInfo(mode = mode, widthDp = w, heightDp = h)
        CompositionLocalProvider(LocalAdaptiveLayout provides info) {
            content()
        }
    }
}
