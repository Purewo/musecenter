package com.musecenter.android.data.download

import android.content.Context
import com.musecenter.android.data.model.DownloadStatus
import com.musecenter.android.data.model.OfflineDownloadTask
import com.musecenter.android.data.model.Song
import com.musecenter.android.data.model.TransportMode
import com.musecenter.android.data.network.MuseApiClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Native offline download manager solving web browser download verification fragility.
 * Downloads audio files via MuseCenter's verified completeUrl to app-managed storage
 * and serves local file URIs directly to ExoPlayer for true offline playback.
 */
class OfflineDownloadManager(
    context: Context,
    private val api: MuseApiClient
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val dir = File(context.filesDir, "offline_music").apply { mkdirs() }
    private val manifestFile = File(dir, "manifest.json")

    private val _tasks = MutableStateFlow<Map<String, OfflineDownloadTask>>(emptyMap())
    val tasks: StateFlow<Map<String, OfflineDownloadTask>> = _tasks.asStateFlow()

    init {
        loadManifest()
    }

    fun getLocalFile(songId: String): File? {
        val task = _tasks.value[songId] ?: return null
        if (task.status != DownloadStatus.COMPLETED) return null
        val path = task.localPath ?: return null
        val file = File(path)
        return file.takeIf { it.exists() && it.length() > 0L }
    }

    fun isDownloaded(songId: String): Boolean = getLocalFile(songId) != null

    fun completedSongs(): List<Song> =
        _tasks.value.values
            .filter { it.status == DownloadStatus.COMPLETED && it.localPath != null && File(it.localPath).exists() }
            .sortedByDescending { it.updatedAt }
            .map { it.song }

    fun totalOfflineBytes(): Long =
        _tasks.value.values
            .filter { it.status == DownloadStatus.COMPLETED }
            .sumOf { task -> task.localPath?.let { File(it).takeIf { f -> f.exists() }?.length() } ?: 0L }

    fun enqueueDownload(song: Song, onResult: ((Boolean, String) -> Unit)? = null) {
        if (isDownloaded(song.id)) {
            onResult?.invoke(true, "歌曲已离线保存在本机")
            return
        }
        val existing = _tasks.value[song.id]
        if (existing?.status == DownloadStatus.DOWNLOADING) {
            onResult?.invoke(true, "正在下载中")
            return
        }

        _tasks.update {
            it + (song.id to OfflineDownloadTask(
                song = song,
                status = DownloadStatus.DOWNLOADING,
                progress = 0f,
                totalBytes = song.size
            ))
        }

        scope.launch {
            val ext = song.normalizedFormat.lowercase().takeIf { it in setOf("flac", "mp3", "m4a", "wav", "ogg", "opus", "aac") } ?: "audio"
            val target = File(dir, "song_${song.id}.$ext")
            val temp = File(dir, "song_${song.id}.$ext.part")
            try {
                val transport = runCatching {
                    api.getPlaybackTransport(song.id, TransportMode.PROXY)
                }.getOrNull()
                val downloadUrl = transport?.completeUrl
                    ?: api.buildDirectStreamUrl(song.id, TransportMode.PROXY, complete = true)

                val req = Request.Builder().url(downloadUrl).get().build()
                api.okHttpClient.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) {
                        throw IllegalStateException("下载失败 (HTTP ${res.code})")
                    }
                    val body = res.body ?: throw IllegalStateException("空音频响应")
                    val total = body.contentLength().takeIf { it > 0L } ?: song.size
                    var readTotal = 0L
                    var lastEmit = 0L
                    body.byteStream().use { input ->
                        FileOutputStream(temp).use { output ->
                            val buf = ByteArray(16 * 1024)
                            while (true) {
                                val read = input.read(buf)
                                if (read == -1) break
                                output.write(buf, 0, read)
                                readTotal += read
                                val now = System.currentTimeMillis()
                                if (now - lastEmit >= 180L) {
                                    lastEmit = now
                                    val pct = if (total > 0L) (readTotal.toFloat() / total.toFloat()).coerceIn(0f, 0.99f) else 0f
                                    _tasks.update { map ->
                                        map + (song.id to OfflineDownloadTask(
                                            song = song,
                                            status = DownloadStatus.DOWNLOADING,
                                            progress = pct,
                                            bytesDownloaded = readTotal,
                                            totalBytes = total
                                        ))
                                    }
                                }
                            }
                        }
                    }
                    if (target.exists()) target.delete()
                    if (!temp.renameTo(target)) {
                        temp.copyTo(target, overwrite = true)
                        temp.delete()
                    }
                    _tasks.update { map ->
                        map + (song.id to OfflineDownloadTask(
                            song = song.copy(size = target.length()),
                            status = DownloadStatus.COMPLETED,
                            progress = 1f,
                            bytesDownloaded = target.length(),
                            totalBytes = target.length(),
                            localPath = target.absolutePath,
                            updatedAt = System.currentTimeMillis()
                        ))
                    }
                    saveManifest()
                    onResult?.invoke(true, "已离线保存「${song.displayTitle}」")
                }
            } catch (e: Exception) {
                temp.delete()
                _tasks.update { map ->
                    map + (song.id to OfflineDownloadTask(
                        song = song,
                        status = DownloadStatus.FAILED,
                        error = e.message ?: "下载失败",
                        updatedAt = System.currentTimeMillis()
                    ))
                }
                onResult?.invoke(false, e.message ?: "下载失败")
            }
        }
    }

    fun deleteOfflineSong(songId: String) {
        val task = _tasks.value[songId]
        task?.localPath?.let { File(it).delete() }
        _tasks.update { it - songId }
        scope.launch { saveManifest() }
    }

    fun clearAllOffline() {
        _tasks.value.values.forEach { it.localPath?.let { p -> File(p).delete() } }
        _tasks.value = emptyMap()
        scope.launch { saveManifest() }
    }

    private fun loadManifest() {
        if (!manifestFile.exists()) return
        runCatching {
            val arr = JSONArray(manifestFile.readText())
            val map = linkedMapOf<String, OfflineDownloadTask>()
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val song = Song.fromJson(o.getJSONObject("song"))
                val path = o.optString("localPath")
                val file = File(path)
                if (file.exists() && file.length() > 0L) {
                    map[song.id] = OfflineDownloadTask(
                        song = song,
                        status = DownloadStatus.COMPLETED,
                        progress = 1f,
                        bytesDownloaded = file.length(),
                        totalBytes = file.length(),
                        localPath = file.absolutePath,
                        updatedAt = o.optLong("updatedAt", file.lastModified())
                    )
                }
            }
            _tasks.value = map
        }
    }

    private fun saveManifest() {
        runCatching {
            val arr = JSONArray()
            _tasks.value.values
                .filter { it.status == DownloadStatus.COMPLETED && it.localPath != null }
                .forEach { task ->
                    arr.put(JSONObject().apply {
                        put("song", task.song.toJson())
                        put("localPath", task.localPath)
                        put("updatedAt", task.updatedAt)
                    })
                }
            manifestFile.writeText(arr.toString())
        }
    }
}
