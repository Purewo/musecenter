package com.musecenter.android

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.*
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.musecenter.android.data.model.*
import com.musecenter.android.player.PlayerController
import com.musecenter.android.ui.components.*
import com.musecenter.android.ui.player.NowPlayingFullScreen
import com.musecenter.android.ui.screens.*
import com.musecenter.android.ui.theme.LocalAdaptiveLayout
import com.musecenter.android.ui.theme.LocalMuseColors
import com.musecenter.android.ui.theme.MuseCenterTheme
import com.musecenter.android.ui.theme.ProvideAdaptiveLayout
import kotlinx.coroutines.launch

private sealed class AppOverlayRoute {
    data object None : AppOverlayRoute()
    data object Search : AppOverlayRoute()
    data object Settings : AppOverlayRoute()
    data class Collection(val req: CollectionRequest) : AppOverlayRoute()
}

class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)

        // Request POST_NOTIFICATIONS on Android 13+ for rich MediaSession playback notification
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1001)
            }
        }

        val app = application as MuseCenterApp

        setContent {
            val themeMode by app.preferences.themeModeFlow.collectAsStateWithLifecycle(initialValue = ThemeMode.SYSTEM)
            var isPlayerExpanded by remember { mutableStateOf(false) }

            val sysDark = isSystemInDarkTheme()
            val darkChrome = isPlayerExpanded || when (themeMode) {
                ThemeMode.DARK -> true
                ThemeMode.LIGHT -> false
                ThemeMode.SYSTEM -> sysDark
            }

            LaunchedEffect(darkChrome) {
                val style = if (darkChrome) {
                    SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
                } else {
                    SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT)
                }
                enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
            }

            MuseCenterTheme(themeMode = themeMode) {
                ProvideAdaptiveLayout {
                    MuseCenterRoot(
                        app = app,
                        themeMode = themeMode,
                        isPlayerExpanded = isPlayerExpanded,
                        onSetPlayerExpanded = { isPlayerExpanded = it }
                    )
                }
            }
        }
    }
}

@Composable
private fun MuseCenterRoot(
    app: MuseCenterApp,
    themeMode: ThemeMode,
    isPlayerExpanded: Boolean,
    onSetPlayerExpanded: (Boolean) -> Unit
) {
    val repo = app.repository
    val player: PlayerController = app.playerController
    val scope = rememberCoroutineScope()

    val isBootstrapped by repo.isBootstrapped.collectAsStateWithLifecycle()
    val currentUser by repo.currentUser.collectAsStateWithLifecycle()
    val isGuest by repo.isGuestMode.collectAsStateWithLifecycle()
    val serverUrl by repo.serverUrl.collectAsStateWithLifecycle()
    val playback by player.state.collectAsStateWithLifecycle()
    val favIds by repo.favoriteIds.collectAsStateWithLifecycle()
    val downloads by repo.downloads.tasks.collectAsStateWithLifecycle()
    val playlists by repo.playlists.collectAsStateWithLifecycle()
    val layout = LocalAdaptiveLayout.current

    var currentToast by remember { mutableStateOf<ToastMessage?>(null) }
    LaunchedEffect(Unit) {
        repo.toasts.collect { msg -> currentToast = msg }
    }

    LaunchedEffect(Unit) {
        repo.bootstrap()
    }

    var currentTab by remember { mutableStateOf(MainTab.HOME) }
    var libraryInitialTab by remember { mutableStateOf(LibraryTab.PLAYLISTS) }
    var openAccompanimentSignal by remember { mutableIntStateOf(0) }
    var openSleepTimerSignal by remember { mutableIntStateOf(0) }
    var themeEffectTarget by remember { mutableStateOf<ThemeMode?>(null) }
    var themeEffectTick by remember { mutableIntStateOf(0) }
    fun selectThemeWithEffect(mode: ThemeMode) {
        themeEffectTarget = mode
        themeEffectTick += 1
    }
    val backStack = remember { mutableStateListOf<AppOverlayRoute>() }
    var forceShowAuth by remember { mutableStateOf(false) }

    var actionSheetTarget by remember { mutableStateOf<Pair<Song, String?>?>(null) }

    val topOverlay = backStack.lastOrNull() ?: AppOverlayRoute.None
    val isAuthenticatedOrGuest = serverUrl.isNotBlank() && (currentUser != null || isGuest) && !forceShowAuth

    // Handle system back gesture cleanly across Player -> Overlay stack -> Tab
    BackHandler(enabled = isPlayerExpanded || backStack.isNotEmpty() || currentTab != MainTab.HOME) {
        when {
            isPlayerExpanded -> onSetPlayerExpanded(false)
            backStack.isNotEmpty() -> backStack.removeAt(backStack.lastIndex)
            currentTab != MainTab.HOME -> currentTab = MainTab.HOME
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        when {
            !isBootstrapped -> {
                SanctuaryCanvas {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(color = LocalMuseColors.current.accent)
                    }
                }
            }
            !isAuthenticatedOrGuest -> {
                AuthScreen(
                    repo = repo,
                    onAuthenticated = {
                        forceShowAuth = false
                        backStack.clear()
                        currentTab = MainTab.HOME
                    }
                )
            }
            else -> {
                SanctuaryCanvas {
                    val contentBody: @Composable (Modifier) -> Unit = { contentModifier ->
                        Box(modifier = contentModifier) {
                            // Primary screen content or pushed overlay route
                            AnimatedContent(
                                targetState = topOverlay,
                                transitionSpec = { fadeIn() togetherWith fadeOut() },
                                label = "route_content"
                            ) { route ->
                                when (route) {
                                    AppOverlayRoute.None -> {
                                        when (currentTab) {
                                            MainTab.HOME -> HomeScreen(
                                                repo = repo,
                                                playback = playback,
                                                onOpenSearch = { backStack.add(AppOverlayRoute.Search) },
                                                onOpenProfile = { currentTab = MainTab.PROFILE },
                                                onOpenFavorites = { backStack.add(AppOverlayRoute.Collection(CollectionRequest.Favorites)) },
                                                onOpenPlaylists = {
                                                    libraryInitialTab = LibraryTab.PLAYLISTS
                                                    currentTab = MainTab.LIBRARY
                                                },
                                                onOpenAlbums = {
                                                    libraryInitialTab = LibraryTab.ALBUMS
                                                    currentTab = MainTab.LIBRARY
                                                },
                                                onOpenFreshArrivals = { backStack.add(AppOverlayRoute.Collection(CollectionRequest.FreshArrivals)) },
                                                onOpenAllSongs = { backStack.add(AppOverlayRoute.Collection(CollectionRequest.AllSongs)) },
                                                onPlaySong = { song, list -> player.playSong(song, list) },
                                                onToggleFavorite = { song -> scope.launch { repo.toggleFavorite(song) } },
                                                onOpenSongActions = { song -> actionSheetTarget = song to null }
                                            )
                                            MainTab.LIBRARY -> LibraryScreen(
                                                repo = repo,
                                                playback = playback,
                                                initialTab = libraryInitialTab,
                                                onOpenSearch = { backStack.add(AppOverlayRoute.Search) },
                                                onOpenPlaylist = { pl ->
                                                    backStack.add(AppOverlayRoute.Collection(CollectionRequest.PlaylistReq(pl.id, pl.name)))
                                                },
                                                onOpenCollection = { col ->
                                                    backStack.add(AppOverlayRoute.Collection(CollectionRequest.AlbumOrArtist(col.collectionId, col.title, col.collectionType)))
                                                },
                                                onPlaySong = { song, list -> player.playSong(song, list) },
                                                onToggleFavorite = { song -> scope.launch { repo.toggleFavorite(song) } },
                                                onOpenSongActions = { song -> actionSheetTarget = song to null }
                                            )
                                            MainTab.CLOUD -> CloudScreen(
                                                repo = repo,
                                                playback = playback,
                                                onOpenSource = { src ->
                                                    backStack.add(AppOverlayRoute.Collection(CollectionRequest.CloudSource(src.id, src.name)))
                                                },
                                                onPlaySong = { song, list -> player.playSong(song, list) },
                                                onToggleFavorite = { song -> scope.launch { repo.toggleFavorite(song) } },
                                                onOpenSongActions = { song -> actionSheetTarget = song to null }
                                            )
                                            MainTab.PROFILE -> ProfileScreen(
                                                repo = repo,
                                                playback = playback,
                                                themeMode = themeMode,
                                                onOpenSettings = { backStack.add(AppOverlayRoute.Settings) },
                                                onOpenFavorites = { backStack.add(AppOverlayRoute.Collection(CollectionRequest.Favorites)) },
                                                onOpenPlaylists = {
                                                    libraryInitialTab = LibraryTab.PLAYLISTS
                                                    currentTab = MainTab.LIBRARY
                                                },
                                                onOpenHistory = { backStack.add(AppOverlayRoute.Collection(CollectionRequest.History)) },
                                                onOpenOffline = { backStack.add(AppOverlayRoute.Collection(CollectionRequest.OfflineDownloads)) },
                                                onOpenCloud = { currentTab = MainTab.CLOUD },
                                                onToggleTransport = { player.setTransportMode(it) },
                                                onSelectTheme = { mode -> selectThemeWithEffect(mode) },
                                                onRequireLogin = { forceShowAuth = true }
                                            )
                                        }
                                    }
                                    AppOverlayRoute.Search -> SearchScreen(
                                        repo = repo,
                                        playback = playback,
                                        onBack = { if (backStack.isNotEmpty()) backStack.removeAt(backStack.lastIndex) },
                                        onPlaySong = { song, list -> player.playSong(song, list) },
                                        onToggleFavorite = { song -> scope.launch { repo.toggleFavorite(song) } },
                                        onOpenSongActions = { song -> actionSheetTarget = song to null },
                                        onOpenPlaylist = { id, name ->
                                            backStack.add(AppOverlayRoute.Collection(CollectionRequest.PlaylistReq(id, name)))
                                        }
                                    )
                                    AppOverlayRoute.Settings -> SettingsScreen(
                                        repo = repo,
                                        playback = playback,
                                        themeMode = themeMode,
                                        onBack = { if (backStack.isNotEmpty()) backStack.removeAt(backStack.lastIndex) },
                                        onSelectTransport = { player.setTransportMode(it) },
                                        onSelectTheme = { mode -> selectThemeWithEffect(mode) },
                                        onLoggedOut = {
                                            backStack.clear()
                                            forceShowAuth = true
                                        }
                                    )
                                    is AppOverlayRoute.Collection -> CollectionDetailScreen(
                                        request = route.req,
                                        repo = repo,
                                        playback = playback,
                                        onBack = { if (backStack.isNotEmpty()) backStack.removeAt(backStack.lastIndex) },
                                        onPlaySong = { song, list -> player.playSong(song, list) },
                                        onPlayAll = { list -> player.playAll(list) },
                                        onEnqueueNextAll = { list -> player.enqueueSongsNext(list) },
                                        onAddAllToQueue = { list -> player.addToQueue(list) },
                                        onToggleFavorite = { song -> scope.launch { repo.toggleFavorite(song) } },
                                        onOpenSongActions = { song, plId -> actionSheetTarget = song to plId }
                                    )
                                }
                            }

                            // Bottom Player Chrome: Desktop Player Bar on wide screens; Mini Island + Floating Dock on portrait phones
                            if (layout.useSideNavigation) {
                                val activeSong = playback.currentSong
                                AnimatedVisibility(
                                    visible = activeSong != null && !isPlayerExpanded,
                                    enter = slideInVertically(initialOffsetY = { it }) + fadeIn(),
                                    exit = slideOutVertically(targetOffsetY = { it }) + fadeOut(),
                                    modifier = Modifier
                                        .align(Alignment.BottomCenter)
                                        .fillMaxWidth()
                                        .navigationBarsPadding()
                                        .padding(bottom = if (layout.isCompactLandscape) 8.dp else 14.dp)
                                ) {
                                    activeSong?.let { song ->
                                        DesktopPlayerBar(
                                            song = song,
                                            coverFullUrl = repo.api.resolveUrl(song.coverUrl),
                                            isPlaying = playback.isPlaying,
                                            isBuffering = playback.isBuffering,
                                            positionMs = playback.positionMs,
                                            durationMs = playback.durationMs,
                                            playMode = playback.playMode,
                                            isFavorite = song.id in favIds,
                                            sleepTimer = playback.sleepTimer,
                                            onOpenPlayer = { onSetPlayerExpanded(true) },
                                            onTogglePlay = { player.togglePlayPause() },
                                            onSeekTo = { player.seekTo(it) },
                                            onNext = { player.playNextTrack(manual = true) },
                                            onPrev = { player.playPreviousTrack() },
                                            onCyclePlayMode = { player.cyclePlayMode() },
                                            onToggleFavorite = {
                                                if (song.isKugouOnline) {
                                                    repo.emitToast("请先转存到云盘后再收藏", ToastStyle.INFO)
                                                } else {
                                                    scope.launch { repo.toggleFavorite(song) }
                                                }
                                            }
                                        )
                                    }
                                }
                            } else {
                                Column(
                                    modifier = Modifier
                                        .align(Alignment.BottomCenter)
                                        .fillMaxWidth()
                                        .navigationBarsPadding()
                                        .padding(bottom = 12.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
                                    val activeSong = playback.currentSong
                                    AnimatedVisibility(
                                        visible = activeSong != null && !isPlayerExpanded,
                                        enter = slideInVertically(initialOffsetY = { it }) + fadeIn(),
                                        exit = slideOutVertically(targetOffsetY = { it }) + fadeOut()
                                    ) {
                                        activeSong?.let { song ->
                                            val prog = if (playback.durationMs > 0L) {
                                                playback.positionMs.toFloat() / playback.durationMs.toFloat()
                                            } else 0f
                                            MiniPlayerIsland(
                                                song = song,
                                                coverFullUrl = repo.api.resolveUrl(song.coverUrl),
                                                isPlaying = playback.isPlaying,
                                                isBuffering = playback.isBuffering,
                                                progress = prog,
                                                sleepTimer = playback.sleepTimer,
                                                onOpenPlayer = { onSetPlayerExpanded(true) },
                                                onTogglePlay = { player.togglePlayPause() },
                                                onNext = { player.playNextTrack(manual = true) },
                                                onPrev = { player.playPreviousTrack() },
                                                modifier = if (layout.isTabletPortrait) Modifier.widthIn(max = 620.dp) else Modifier
                                            )
                                        }
                                    }

                                    // Hide Nav Dock cleanly on full-screen sub-routes (Fixes legacy web bug #12!)
                                    AnimatedVisibility(
                                        visible = topOverlay == AppOverlayRoute.None && !isPlayerExpanded,
                                        enter = slideInVertically(initialOffsetY = { it }) + fadeIn(),
                                        exit = slideOutVertically(targetOffsetY = { it }) + fadeOut()
                                    ) {
                                        FloatingNavDock(
                                            currentTab = currentTab,
                                            onSelectTab = { tab -> currentTab = tab },
                                            modifier = if (layout.isTabletPortrait) Modifier.widthIn(max = 520.dp) else Modifier
                                        )
                                    }
                                }
                            }
                        }
                    }

                    if (layout.useSideNavigation) {
                        val activeShortcutKey = when (val r = topOverlay) {
                            is AppOverlayRoute.Collection -> when (val req = r.req) {
                                CollectionRequest.Favorites -> "favorites"
                                CollectionRequest.History -> "history"
                                CollectionRequest.OfflineDownloads -> "offline"
                                is CollectionRequest.PlaylistReq -> "pl:${req.playlistId}"
                                else -> null
                            }
                            else -> null
                        }
                        Row(modifier = Modifier.fillMaxSize()) {
                            if (layout.useExpandedSidebar) {
                                MuseExpandedSidebar(
                                    currentTab = currentTab,
                                    isSearchActive = topOverlay == AppOverlayRoute.Search,
                                    isSettingsActive = topOverlay == AppOverlayRoute.Settings,
                                    activeShortcutKey = activeShortcutKey,
                                    playlists = playlists,
                                    coverResolver = { repo.api.resolveUrl(it) },
                                    onSelectTab = { tab ->
                                        backStack.clear()
                                        currentTab = tab
                                    },
                                    onOpenFavorites = {
                                        backStack.clear()
                                        backStack.add(AppOverlayRoute.Collection(CollectionRequest.Favorites))
                                    },
                                    onOpenHistory = {
                                        backStack.clear()
                                        backStack.add(AppOverlayRoute.Collection(CollectionRequest.History))
                                    },
                                    onOpenOffline = {
                                        backStack.clear()
                                        backStack.add(AppOverlayRoute.Collection(CollectionRequest.OfflineDownloads))
                                    },
                                    onOpenPlaylist = { pl ->
                                        backStack.clear()
                                        backStack.add(AppOverlayRoute.Collection(CollectionRequest.PlaylistReq(pl.id, pl.name)))
                                    },
                                    onReorderPlaylists = { ids ->
                                        scope.launch { repo.reorderPlaylists(ids) }
                                    },
                                    onOpenSettings = {
                                        if (topOverlay != AppOverlayRoute.Settings) {
                                            backStack.clear()
                                            backStack.add(AppOverlayRoute.Settings)
                                        }
                                    }
                                )
                            } else {
                                MuseNavigationRail(
                                    currentTab = currentTab,
                                    isSearchActive = topOverlay == AppOverlayRoute.Search,
                                    isSettingsActive = topOverlay == AppOverlayRoute.Settings,
                                    compactHeight = layout.isCompactLandscape,
                                    onSelectTab = { tab ->
                                        backStack.clear()
                                        currentTab = tab
                                    },
                                    onOpenSearch = {
                                        if (topOverlay != AppOverlayRoute.Search) {
                                            backStack.clear()
                                            backStack.add(AppOverlayRoute.Search)
                                        }
                                    },
                                    onOpenSettings = {
                                        if (topOverlay != AppOverlayRoute.Settings) {
                                            backStack.clear()
                                            backStack.add(AppOverlayRoute.Settings)
                                        }
                                    }
                                )
                            }

                            contentBody(Modifier.weight(1f).fillMaxHeight())
                        }
                    } else {
                        contentBody(Modifier.fillMaxSize())
                    }
                }

                // Full-Screen Immersive Now Playing Overlay
                AnimatedVisibility(
                    visible = isPlayerExpanded && playback.currentSong != null,
                    enter = slideInVertically(
                        initialOffsetY = { it },
                        animationSpec = spring(dampingRatio = 0.86f, stiffness = Spring.StiffnessMediumLow)
                    ),
                    exit = slideOutVertically(
                        targetOffsetY = { it },
                        animationSpec = spring(dampingRatio = 0.9f, stiffness = Spring.StiffnessMedium)
                    )
                ) {
                    val cur = playback.currentSong
                    if (cur != null) {
                        NowPlayingFullScreen(
                            repo = repo,
                            playback = playback,
                            coverResolver = { repo.api.resolveUrl(it) },
                            isFavorite = cur.id in favIds,
                            isAdmin = currentUser?.isAdmin == true,
                            onCollapse = { onSetPlayerExpanded(false) },
                            onTogglePlay = { player.togglePlayPause() },
                            onSeekTo = { player.seekTo(it) },
                            onNext = { player.playNextTrack(manual = true) },
                            onPrevious = { player.playPreviousTrack() },
                            onCyclePlayMode = { player.cyclePlayMode() },
                            onToggleFavorite = {
                                if (cur.isKugouOnline) {
                                    repo.emitToast("请先点右上角 ⋯ 转存到云盘后再收藏", ToastStyle.INFO)
                                } else {
                                    scope.launch { repo.toggleFavorite(cur) }
                                }
                            },
                            onSelectBackgroundMode = { player.setBackgroundMode(it) },
                            onOpenSongActions = { song -> actionSheetTarget = song to null },
                            onRetryLyrics = { id -> player.loadLyricsForSong(id, forceRefresh = true) },
                            onPreviewLyrics = { id, res -> player.previewLyrics(id, res) },
                            onLyricsSaved = { id, lrc -> player.markLyricsSaved(id, lrc) },
                            onLyricsDeleted = { id -> player.markLyricsDeleted(id) },
                            onPlayFromQueue = { s -> player.playSong(s) },
                            onRemoveFromQueue = { id -> player.removeFromQueue(id) },
                            onClearQueue = { player.clearQueueKeepCurrent() },
                            onSetSleepMinutes = { m -> player.setSleepTimerMinutes(m) },
                            onSetSleepEndOfTrack = { player.setSleepTimerEndOfTrack() },
                            onCancelSleepTimer = { player.cancelSleepTimer() },
                            openAccompanimentSignal = openAccompanimentSignal,
                            openSleepTimerSignal = openSleepTimerSignal,
                            onEnableAccompaniment = { candidate -> player.enableAccompaniment(candidate) },
                            onDisableAccompaniment = { player.disableAccompaniment() },
                            onSetVocalRatio = { ratio -> player.setVocalRatio(ratio) },
                            onSetPureVocalOnly = { pure -> player.setPureVocalOnly(pure) }
                        )
                    }
                }
            }
        }

        // Full-screen celestial Theme Transition Overlay (sunburst / starry eclipse / dawn prism)
        ThemeTransitionOverlay(
            targetMode = themeEffectTarget,
            triggerId = themeEffectTick,
            onCommitTheme = { mode -> scope.launch { app.preferences.setThemeMode(mode) } },
            onFinished = { themeEffectTarget = null }
        )

        // Global Song Context Action Sheet
        actionSheetTarget?.let { (song, plId) ->
            SongActionBottomSheet(
                song = song,
                playlistId = plId,
                repo = repo,
                isFavorite = song.id in favIds,
                isDownloaded = downloads[song.id]?.localPath != null,
                onDismiss = { actionSheetTarget = null },
                onPlayNow = { player.playSong(song) },
                onPlayNext = { player.enqueuePlayNext(song) },
                onAddToQueue = { player.addToQueue(listOf(song)) },
                onToggleFavorite = { scope.launch { repo.toggleFavorite(song) } },
                onOpenAccompaniment = {
                    if (playback.currentSong?.id != song.id) {
                        player.playSong(song)
                    }
                    onSetPlayerExpanded(true)
                    openAccompanimentSignal += 1
                },
                onOpenSleepTimer = {
                    if (playback.currentSong != null) {
                        onSetPlayerExpanded(true)
                    }
                    openSleepTimerSignal += 1
                },
                onRemoveFromPlaylist = if (plId != null) {
                    {
                        scope.launch {
                            runCatching { repo.api.removeTracksFromPlaylist(plId, listOf(song.id)) }
                                .onSuccess {
                                    repo.notifyPlaylistTrackRemoved(plId, song.id)
                                    repo.refreshPlaylists()
                                    repo.emitToast("已从歌单移除", ToastStyle.INFO)
                                }
                                .onFailure { repo.emitToast(it.message ?: "移除失败", ToastStyle.ERROR) }
                        }
                    }
                } else null,
                onSongMetadataUpdated = { updated ->
                    player.updateCurrentSongMetadata(updated)
                    repo.notifySongUpdated(updated)
                    scope.launch { repo.refreshHome() }
                },
                onLyricsUpdated = {
                    player.loadLyricsForSong(song.id, forceRefresh = true)
                }
            )
        }

        // Signature Floating Candy Bubble Toast Host
        CandyToastHost(
            toast = currentToast,
            onDismiss = { currentToast = null },
            modifier = Modifier.align(Alignment.TopCenter)
        )
    }
}
