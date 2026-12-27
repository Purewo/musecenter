import type { Song } from '../types';
import type { KugouAccompaniment, KugouLookup, KugouReplyKey, KugouComment, KugouTrack, KugouTrackRef } from '../webUpgradeTypes';
import { formatDuration } from './formatters';
import { ApiError } from './apiErrors';
import { isKugouMediaPath } from './kugouMediaPath';

export function providerMediaUrls(primary: string, backups: readonly string[] = []): string[] {
    const urls = new Set([primary, ...backups].filter(isKugouMediaPath));
    if (!urls.size) throw new ApiError('提供方没有返回可用的媒体地址', 0, undefined, 'contract');
    return [...urls];
}

function trackIdentity(track: Pick<KugouTrackRef, 'hash' | 'albumId' | 'albumAudioId'>) {
    return [track.hash, track.albumId || null, track.albumAudioId || null];
}

export function kugouTrackKey(track: KugouTrackRef) {
    return JSON.stringify(trackIdentity(track));
}

export function isKugouTrackPlaying(songId: string | null | undefined, track: KugouTrackRef) {
    if (!songId?.startsWith('kugou:')) return false;
    try {
        const identity = JSON.parse(songId.slice('kugou:'.length));
        return Array.isArray(identity) && identity.length === 4 &&
            JSON.stringify(identity.slice(0, 3).map(value => value || null)) === kugouTrackKey(track);
    } catch { return false; }
}

export function kugouPreviewSong(track: KugouTrack, quality?: string): Song {
    const { hash, albumId, albumAudioId, duration, title, artist, album } = track;
    const id = 'kugou:' + JSON.stringify([...trackIdentity(track), quality ?? null]);
    const coverUrl = isKugouMediaPath(track.coverUrl) ? track.coverUrl : undefined;
    return { source: 'kugou-preview', id, title, artist, album, duration: formatDuration(duration), durationSec: duration,
        coverUrl,
        kugouTrack: { hash, albumId, albumAudioId, duration, quality } };
}

export function kugouPreviewQueue(track: KugouTrack, quality?: string, context: readonly KugouTrack[] = []) {
    const song = kugouPreviewSong(track, quality);
    const selectedKey = kugouTrackKey(track);
    const seen = new Set<string>();
    const queue = context.flatMap(item => {
        const key = kugouTrackKey(item);
        if (seen.has(key)) return [];
        seen.add(key);
        return [key === selectedKey ? song : kugouPreviewSong(item)];
    });
    if (!seen.has(selectedKey)) queue.unshift(song);
    return { song, queue };
}

export function kugouLookup(song: Song): KugouLookup {
    return { ...song.kugouTrack, title: song.title, artist: song.artist, duration: song.durationSec };
}

export function kugouReplyKey(comment: KugouComment, albumAudioId?: string | null): KugouReplyKey | null {
    if (!comment.specialChildId || !comment.id) return null;
    return { specialId: comment.specialChildId, tid: comment.id, code: comment.commentCode, albumAudioId };
}

export function accompanimentTrack(resource: KugouAccompaniment): number | undefined {
    if (resource.mode !== 'dual_mkv') return undefined;
    if (!Number.isSafeInteger(resource.accompanyTrackIndex) || resource.accompanyTrackIndex < 0 ||
        !Number.isSafeInteger(resource.vocalTrackIndex) || resource.vocalTrackIndex < 0 ||
        resource.accompanyTrackIndex === resource.vocalTrackIndex) {
        throw new ApiError('伴奏音轨信息无效', 0, undefined, 'contract');
    }
    return resource.accompanyTrackIndex;
}

type TrackList = ArrayLike<{ enabled: boolean }>;

export function selectBrowserAudioTrack(media: HTMLAudioElement, index: number) {
    const tracks = (media as HTMLAudioElement & { audioTracks?: TrackList }).audioTracks;
    if (!tracks || tracks.length < 2 || !tracks[index]) {
        throw new DOMException('浏览器无法选择此容器中的伴奏音轨', 'NotSupportedError');
    }
    for (let i = 0; i < tracks.length; i++) tracks[i].enabled = i === index;
    if (!tracks[index].enabled || Array.from(tracks).some((track, i) => i !== index && track.enabled)) {
        throw new DOMException('浏览器未能启用伴奏音轨', 'NotSupportedError');
    }
}

export function prepareAudioTrack(media: HTMLAudioElement, index: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        const cleanup = () => {
            media.removeEventListener('loadedmetadata', loaded);
            media.removeEventListener('error', failed);
            signal.removeEventListener('abort', abort);
        };
        const loaded = () => {
            if (media.currentSrc !== media.src || media.readyState < 1) return;
            cleanup();
            try { selectBrowserAudioTrack(media, index); resolve(); }
            catch (error) { reject(error); }
        };
        const failed = () => {
            cleanup();
            reject(new DOMException('浏览器无法加载此伴奏容器', media.error?.code === 4 ? 'NotSupportedError' : 'NetworkError'));
        };
        const abort = () => { cleanup(); reject(new DOMException('已取消伴奏加载', 'AbortError')); };
        if (signal.aborted) { abort(); return; }
        signal.addEventListener('abort', abort, { once: true });
        media.addEventListener('loadedmetadata', loaded);
        media.addEventListener('error', failed);
        media.load();
        loaded();
    });
}
