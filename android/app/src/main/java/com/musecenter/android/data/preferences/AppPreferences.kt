package com.musecenter.android.data.preferences

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.musecenter.android.data.model.BackgroundMode
import com.musecenter.android.data.model.PlayMode
import com.musecenter.android.data.model.ThemeMode
import com.musecenter.android.data.model.TransportMode
import com.musecenter.android.data.model.UserProfile
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import org.json.JSONArray
import org.json.JSONObject

private val Context.dataStore by preferencesDataStore(name = "musecenter_prefs")

class AppPreferences(private val context: Context) {

    private object Keys {
        val SERVER_URL = stringPreferencesKey("server_url")
        val SAVED_SERVERS = stringPreferencesKey("saved_servers")
        val AUTH_TOKEN = stringPreferencesKey("auth_token")
        val CACHED_USER = stringPreferencesKey("cached_user")
        val TRANSPORT_MODE = stringPreferencesKey("transport_mode")
        val BACKGROUND_MODE = stringPreferencesKey("background_mode")
        val THEME_MODE = stringPreferencesKey("theme_mode")
        val PLAY_MODE = stringPreferencesKey("play_mode")
        val SAVED_LYRIC_HASHES = stringPreferencesKey("saved_lyric_hashes")
        val VOCAL_RATIO = floatPreferencesKey("vocal_ratio")
    }

    val serverUrlFlow: Flow<String> = context.dataStore.data.map {
        it[Keys.SERVER_URL]?.takeIf { s -> s.isNotBlank() } ?: DEFAULT_SERVER_URL
    }

    val savedServersFlow: Flow<List<String>> = context.dataStore.data.map { prefs ->
        val raw = prefs[Keys.SAVED_SERVERS].orEmpty()
        if (raw.isBlank()) emptyList()
        else runCatching {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { i -> arr.optString(i).takeIf { it.isNotBlank() } }
        }.getOrDefault(emptyList())
    }

    val authTokenFlow: Flow<String?> = context.dataStore.data.map {
        it[Keys.AUTH_TOKEN]?.takeIf { t -> t.isNotBlank() }
    }

    val cachedUserFlow: Flow<UserProfile?> = context.dataStore.data.map { prefs ->
        val raw = prefs[Keys.CACHED_USER] ?: return@map null
        runCatching { UserProfile.fromJson(JSONObject(raw)) }.getOrNull()
    }

    val transportModeFlow: Flow<TransportMode> = context.dataStore.data.map { prefs ->
        if (prefs[Keys.TRANSPORT_MODE] == TransportMode.PROXY.apiValue) TransportMode.PROXY
        else TransportMode.REDIRECT
    }

    val backgroundModeFlow: Flow<BackgroundMode> = context.dataStore.data.map { prefs ->
        BackgroundMode.fromId(prefs[Keys.BACKGROUND_MODE])
    }

    val themeModeFlow: Flow<ThemeMode> = context.dataStore.data.map { prefs ->
        when (prefs[Keys.THEME_MODE]) {
            ThemeMode.LIGHT.name -> ThemeMode.LIGHT
            ThemeMode.DARK.name -> ThemeMode.DARK
            else -> ThemeMode.SYSTEM
        }
    }

    val playModeFlow: Flow<PlayMode> = context.dataStore.data.map { prefs ->
        when (prefs[Keys.PLAY_MODE]) {
            PlayMode.SHUFFLE.name -> PlayMode.SHUFFLE
            PlayMode.SINGLE_LOOP.name -> PlayMode.SINGLE_LOOP
            else -> PlayMode.SEQUENCE
        }
    }

    val savedLyricHashesFlow: Flow<Map<String, String>> = context.dataStore.data.map { prefs ->
        val raw = prefs[Keys.SAVED_LYRIC_HASHES].orEmpty()
        if (raw.isBlank()) emptyMap()
        else runCatching {
            val obj = JSONObject(raw)
            buildMap {
                obj.keys().forEach { k ->
                    val v = obj.optString(k)
                    if (v.isNotBlank()) put(k, v)
                }
            }
        }.getOrDefault(emptyMap())
    }

    val vocalRatioFlow: Flow<Float> = context.dataStore.data.map { prefs ->
        (prefs[Keys.VOCAL_RATIO] ?: 0.25f).coerceIn(0f, 1f)
    }

    suspend fun getServerUrl(): String = serverUrlFlow.first()
    suspend fun getAuthToken(): String? = authTokenFlow.first()
    suspend fun getTransportMode(): TransportMode = transportModeFlow.first()

    suspend fun setServerUrl(rawUrl: String) {
        val normalized = normalizeServerUrl(rawUrl)
        context.dataStore.edit { prefs ->
            prefs[Keys.SERVER_URL] = normalized
            val current = prefs[Keys.SAVED_SERVERS]?.let {
                runCatching {
                    val a = JSONArray(it)
                    (0 until a.length()).mapNotNull { i -> a.optString(i).takeIf { s -> s.isNotBlank() } }
                }.getOrDefault(emptyList())
            }.orEmpty()
            val updated = (listOf(normalized) + current.filterNot { it == normalized }).take(6)
            prefs[Keys.SAVED_SERVERS] = JSONArray(updated).toString()
        }
    }

    suspend fun setSession(token: String, user: UserProfile) {
        context.dataStore.edit { prefs ->
            prefs[Keys.AUTH_TOKEN] = token
            prefs[Keys.CACHED_USER] = user.toJson().toString()
        }
    }

    suspend fun updateCachedUser(user: UserProfile) {
        context.dataStore.edit { prefs ->
            prefs[Keys.CACHED_USER] = user.toJson().toString()
        }
    }

    suspend fun clearSession() {
        context.dataStore.edit { prefs ->
            prefs.remove(Keys.AUTH_TOKEN)
            prefs.remove(Keys.CACHED_USER)
        }
    }

    suspend fun setTransportMode(mode: TransportMode) {
        context.dataStore.edit { it[Keys.TRANSPORT_MODE] = mode.apiValue }
    }

    suspend fun setBackgroundMode(mode: BackgroundMode) {
        context.dataStore.edit { it[Keys.BACKGROUND_MODE] = mode.id }
    }

    suspend fun setThemeMode(mode: ThemeMode) {
        context.dataStore.edit { it[Keys.THEME_MODE] = mode.name }
    }

    suspend fun setPlayMode(mode: PlayMode) {
        context.dataStore.edit { it[Keys.PLAY_MODE] = mode.name }
    }

    suspend fun setVocalRatio(ratio: Float) {
        context.dataStore.edit { it[Keys.VOCAL_RATIO] = ratio.coerceIn(0f, 1f) }
    }

    suspend fun setSavedLyricHash(songId: String, hash: String?) {
        context.dataStore.edit { prefs ->
            val obj = runCatching { JSONObject(prefs[Keys.SAVED_LYRIC_HASHES].orEmpty()) }
                .getOrElse { JSONObject() }
            if (hash.isNullOrBlank()) {
                obj.remove(songId)
            } else {
                obj.put(songId, hash)
            }
            prefs[Keys.SAVED_LYRIC_HASHES] = obj.toString()
        }
    }

    companion object {
        const val DEFAULT_SERVER_URL = "https://musecenter.pioneer.fan"

        fun normalizeServerUrl(raw: String): String {
            var s = raw.trim()
            if (s.isEmpty()) return ""
            if (!s.startsWith("http://", ignoreCase = true) && !s.startsWith("https://", ignoreCase = true)) {
                s = "http://$s"
            }
            s = s.trimEnd('/')
            if (s.endsWith("/api", ignoreCase = true)) {
                s = s.dropLast(4).trimEnd('/')
            }
            return s
        }
    }
}
