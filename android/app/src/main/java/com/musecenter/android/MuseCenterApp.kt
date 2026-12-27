package com.musecenter.android

import android.app.Application
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.disk.DiskCache
import coil3.memory.MemoryCache
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade
import com.musecenter.android.data.download.OfflineDownloadManager
import com.musecenter.android.data.network.MuseApiClient
import com.musecenter.android.data.preferences.AppPreferences
import com.musecenter.android.data.repository.MuseRepository
import com.musecenter.android.player.PlayerController
import okio.Path.Companion.toOkioPath

class MuseCenterApp : Application(), SingletonImageLoader.Factory {

    lateinit var preferences: AppPreferences
        private set
    lateinit var apiClient: MuseApiClient
        private set
    lateinit var downloadManager: OfflineDownloadManager
        private set
    lateinit var repository: MuseRepository
        private set
    lateinit var playerController: PlayerController
        private set

    override fun onCreate() {
        super.onCreate()
        preferences = AppPreferences(this)
        apiClient = MuseApiClient()
        downloadManager = OfflineDownloadManager(this, apiClient)
        repository = MuseRepository(apiClient, preferences, downloadManager)
        playerController = PlayerController(this, repository)
    }

    override fun newImageLoader(context: PlatformContext): ImageLoader {
        return ImageLoader.Builder(context)
            .components {
                add(OkHttpNetworkFetcherFactory(callFactory = { apiClient.imageOkHttpClient }))
            }
            .memoryCache {
                MemoryCache.Builder()
                    .maxSizePercent(context, 0.25)
                    .build()
            }
            .diskCache {
                DiskCache.Builder()
                    .directory(cacheDir.resolve("coil_cover_cache").toOkioPath())
                    .maxSizeBytes(200L * 1024L * 1024L)
                    .build()
            }
            .crossfade(true)
            .build()
    }
}
