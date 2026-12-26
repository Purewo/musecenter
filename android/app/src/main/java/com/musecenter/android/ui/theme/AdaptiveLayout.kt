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
 * Orientation-aware adaptive layout classifier:
 * - PHONE_PORTRAIT: classic single-hand portrait mobile experience (w < 600dp)
 * - TABLET_PORTRAIT: portrait tablet (w >= 600dp && h > w) -> vertical ergonomic portrait flow + centered floating dock + 3-col grids
 * - PHONE_LANDSCAPE: wide & short landscape phone (w >= 560dp, h < 520dp, w >= h) -> slim icon rail + compact dual-pane theater
 * - TABLET_MEDIUM: landscape/square foldable or compact landscape tablet (600..839dp wide, h >= 520dp, w >= h)
 * - TABLET_EXPANDED: full landscape tablet (w >= 840dp, h >= 520dp, w >= h) -> expanded frosted sidebar + desktop player bar + dual-pane theater
 */
enum class LayoutMode {
    PHONE_PORTRAIT,
    TABLET_PORTRAIT,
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
    val isTabletPortrait: Boolean get() = mode == LayoutMode.TABLET_PORTRAIT
    val isCompactLandscape: Boolean get() = mode == LayoutMode.PHONE_LANDSCAPE
    val isTabletLandscape: Boolean get() = mode == LayoutMode.TABLET_MEDIUM || mode == LayoutMode.TABLET_EXPANDED
    val isTablet: Boolean get() = isTabletPortrait || isTabletLandscape
    val isLandscape: Boolean get() = widthDp >= heightDp

    /** Wide horizontal layouts (sidebar/rail, desktop bottom player bar, dual-pane theater) ONLY in landscape! */
    val isWide: Boolean get() = mode == LayoutMode.PHONE_LANDSCAPE || isTabletLandscape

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
            LayoutMode.TABLET_MEDIUM, LayoutMode.TABLET_PORTRAIT -> 24.dp
            LayoutMode.PHONE_LANDSCAPE -> 18.dp
            LayoutMode.PHONE_PORTRAIT -> 20.dp
        }

    val bottomContentPadding: Dp
        get() = when (mode) {
            LayoutMode.PHONE_PORTRAIT, LayoutMode.TABLET_PORTRAIT -> 180.dp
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
        val landscape = w >= h
        val mode = when {
            landscape && w >= 840.dp && h >= 520.dp -> LayoutMode.TABLET_EXPANDED
            landscape && w >= 600.dp && h >= 520.dp -> LayoutMode.TABLET_MEDIUM
            landscape && w >= 560.dp && h < 520.dp -> LayoutMode.PHONE_LANDSCAPE
            !landscape && w >= 600.dp -> LayoutMode.TABLET_PORTRAIT
            else -> LayoutMode.PHONE_PORTRAIT
        }
        val info = AdaptiveLayoutInfo(mode = mode, widthDp = w, heightDp = h)
        CompositionLocalProvider(LocalAdaptiveLayout provides info) {
            content()
        }
    }
}
