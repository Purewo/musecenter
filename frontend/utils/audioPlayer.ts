
import { getConfig } from './webdav';
import { getBackendBaseUrl } from './apiClient';

export const cleanupAudio = (audioEl: HTMLAudioElement) => {
    try {
        if (!audioEl.paused) {
            audioEl.pause();
        }
        audioEl.removeAttribute('src');
        try { audioEl.load(); } catch (e) {}
    } catch (e) {
        console.warn("Error cleaning up audio", e);
    }
};

/**
 * Resolves the song URL for playback.
 * 
 * V3.1 Logic:
 * Prioritizes direct URLs (HTTP) if available to bypass backend proxy overhead.
 * Fallbacks to /player/stream?id={id} for internal IDs.
 */
export const resolveAudioUrl = (url: string | undefined, songId?: string): string => {
    // 1. Prioritize Direct Link (if it's a valid absolute HTTP link and NOT our own proxy)
    // This allows backend to send 'playUrl' (mapped to song.url) pointing directly to Alist/S3.
    if (url && url.startsWith('http') && !url.includes('/player/stream')) {
        return url;
    }

    // 2. Standard ID-based Streaming (Proxy fallback)
    if (songId && songId !== '0') {
        const apiBase = getBackendBaseUrl(); // Returns e.g. "https://host/api"
        return `${apiBase}/player/stream?id=${songId}`;
    }

    if (!url) return '';

    // 3. Legacy WebDAV (Frontend Direct)
    const config = getConfig();
    try {
        // If it's a legacy frontend WebDAV item, we might need to attach credentials?
        // Note: Standard <audio> tag doesn't support headers.
        // If the URL is from legacy WebDAV fetch, it's already absolute or relative.
        
        if (url.startsWith('http')) {
             return url;
        }

        const baseObj = new URL(config.baseUrl);
        let finalUrl = url;
        if (url.startsWith('/')) {
            finalUrl = new URL(url, baseObj.origin).toString();
        } else {
            finalUrl = new URL(url, config.baseUrl).toString();
        }
        
        // Inject credentials into URL (only works if server supports Basic Auth via URL, which is deprecated/insecure but common for simple setups)
        // For Alist/Openlist, usually we rely on them being Public or having a token in the URL.
        const u = new URL(finalUrl);
        if (u.hostname === baseObj.hostname) {
            if (config.username && !u.username) {
                u.username = config.username;
                u.password = config.password;
            }
        }
        return u.toString();
    } catch(e) {
        return url;
    }
};
