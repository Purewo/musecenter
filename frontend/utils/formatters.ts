
/**
 * Formats a duration in seconds to MM:SS or HH:MM:SS format.
 * @param seconds - The duration in seconds.
 * @returns Formatted time string.
 */
export function normalizeAudioFormat(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const labels: Record<string, string> = { flac:'FLAC', mp3:'MP3', m4a:'M4A', mp4:'M4A',
        wav:'WAV', wave:'WAV', aac:'AAC', alac:'ALAC', ogg:'OGG', opus:'OPUS', aiff:'AIFF', aif:'AIFF', wma:'WMA' };
    const key = value.trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : null;
}
/** Explicit null is authoritative; only old payloads fall back to known codec. */
export function songAudioFormat(song: { audioFormat?: unknown; codec?: unknown }): string | null {
    return normalizeAudioFormat(song.audioFormat === undefined ? song.codec : song.audioFormat);
}

export const formatDuration = (seconds: number): string => {
    if (isNaN(seconds) || !isFinite(seconds)) return "00:00";
    
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);

    if (h > 0) {
        return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
};

/**
 * Formats file size in bytes to human readable string (B, KB, MB, GB).
 * @param bytes - Size in bytes.
 * @param decimals - Number of decimal places.
 * @returns Formatted size string.
 */
export const formatSize = (bytes: number, decimals: number = 1): string => {
    if (bytes === 0) return '0 B';

    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));

    return parseFloat((bytes / Math.pow(k, i)).toFixed(decimals)) + ' ' + sizes[i];
};

/**
 * Helper to determine what metadata string to display for a song.
 * Prioritizes Duration, falls back to File Size.
 */
export const getSongMetaDisplay = (duration?: string, fileSize?: string): string => {
    if (duration && duration !== '00:00' && duration !== '0:00') return duration;
    return fileSize || '--';
};

/**
 * Formats a date string into a relative time (e.g., "2 mins ago").
 */
export const formatTimeAgo = (dateString: string): string => {
    const date = new Date(dateString);
    const now = new Date();
    const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (seconds < 60) return 'Just now';
    
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} mins ago`;
    
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hours ago`;
    
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} days ago`;
    
    return date.toLocaleDateString();
};
