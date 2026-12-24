import type { Song } from '../types';

type DownloadSong = Pick<Song, 'title' | 'artist' | 'url' | 'audioFormat' | 'audioFormatSource' | 'codec'>;
export interface DownloadResponseInfo {
    contentDisposition?: string | null;
    contentType?: string | null;
    url?: string;
}
const extensions = new Set(['flac', 'mp3', 'm4a', 'mp4', 'wav', 'wave', 'ogg', 'oga', 'opus', 'aac', 'aif', 'aiff', 'wma', 'webm']);
function suffix(filename: string): string | undefined {
    const ext = filename.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
    return ext && extensions.has(ext) ? ext : undefined;
}
function urlSuffix(url?: string): string | undefined {
    if (!url) return undefined;
    try {
        // Only the path basename is evidence; signed query values and stream IDs are not.
        const path = new URL(url, 'https://download.invalid').pathname;
        return suffix(decodeURIComponent(path.slice(path.lastIndexOf('/') + 1)));
    } catch { return undefined; }
}
function dispositionSuffix(header?: string | null): string | undefined {
    if (!header) return undefined;
    const encoded = header.match(/(?:^|;)\s*filename\*\s*=\s*UTF-8'[^']*'([^;]+)/i);
    if (encoded) {
        try { const ext = suffix(decodeURIComponent(encoded[1].trim())); if (ext) return ext; } catch { /* Try filename. */ }
    }
    const plain = header.match(/(?:^|;)\s*filename\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^;]*))/i);
    return plain ? suffix((plain[1]?.replace(/\\(.)/g, '$1') ?? plain[2]).trim()) : undefined;
}
function formatExtension(value?: string | null): string | undefined {
    const key = value?.trim().toLowerCase();
    if (!key) return undefined;
    // AAC/ALAC/Opus describe codecs, and do not prove ADTS/MP4/Ogg/WebM containers.
    const formats: Record<string, string> = { flac: 'flac', mp3: 'mp3', m4a: 'm4a', mp4: 'm4a', wav: 'wav', wave: 'wav', ogg: 'ogg', aiff: 'aiff', aif: 'aiff', wma: 'wma' };
    return Object.hasOwn(formats, key) ? formats[key] : undefined;
}
export function downloadExtension(song: DownloadSong, response: DownloadResponseInfo = {}): string | undefined {
    const filenameFormat = song.audioFormatSource === 'filename'
        ? song.audioFormat?.trim().toLowerCase() : undefined;
    const mime = response.contentType?.split(';')[0].trim().toLowerCase();
    const mimeExtensions: Record<string, string> = {
        'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3',
        'audio/mp4': 'm4a', 'video/mp4': 'mp4', 'audio/x-m4a': 'm4a',
        'audio/wav': 'wav', 'audio/wave': 'wav', 'audio/x-wav': 'wav',
        'audio/ogg': 'ogg', 'application/ogg': 'ogg', 'audio/webm': 'webm',
        'audio/aac': 'aac', 'audio/aiff': 'aiff', 'audio/x-aiff': 'aiff', 'audio/x-ms-wma': 'wma'
    };
    return urlSuffix(song.url)
        ?? (filenameFormat && extensions.has(filenameFormat) ? filenameFormat : undefined)
        ?? dispositionSuffix(response.contentDisposition)
        ?? urlSuffix(response.url)
        ?? (song.audioFormatSource !== 'unknown' ? formatExtension(song.audioFormat === undefined ? song.codec : song.audioFormat) : undefined)
        ?? (mime && Object.hasOwn(mimeExtensions, mime) ? mimeExtensions[mime] : undefined);
}
export function downloadFilename(song: DownloadSong, response: DownloadResponseInfo = {}): string {
    const ext = downloadExtension(song, response);
    const stem = `${song.title} - ${song.artist}`.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_').replace(/[. ]+$/, '');
    return `${stem || 'download'}${ext ? '.' + ext : ''}`;
}
