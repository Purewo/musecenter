import type { ApiSong, StorageBrowseItem } from '../types';
import type {
    CommentPage, CommentSort, ExternalSource, KugouAccompaniment, KugouBatchTransfer,
    KugouCommentPage, KugouLookup, KugouPreview, KugouReplyKey, KugouSearchPage, KugouStatus,
    KugouTrackRef, KugouTransferTask, ProviderProbe, ScrapeApplied, ScrapeBatch, ScrapeCandidate,
    ScrapeDirectory, ScrapeOptions, ScrapePreview, ScrapeStatus, TransferItem, TransferTarget, UserProfile,
} from '../webUpgradeTypes';
import { metadataSongId } from './metadataEditor';

type Query = Record<string, string | number | null | undefined>;
function query(values: Query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) {
        if (value != null && value !== '') params.set(key, String(value));
    }
    const search = params.toString();
    return search ? '?' + search : '';
}

function trackQuery(track: KugouLookup): Query {
    const { hash, title, artist, albumId, albumAudioId, quality, q, duration } = track;
    return { hash, title, artist, albumId, albumAudioId, quality, q, duration: Math.round(duration || 0) };
}

function transferTrack(item: TransferItem): TransferItem {
    const { hash, albumId, albumAudioId, duration, title, artist, album, year, coverUrl, quality } = item;
    return { hash, albumId, albumAudioId, duration: Math.round(duration || 0), title, artist, album, year, coverUrl, quality };
}

function transferTarget(target: TransferTarget): TransferTarget {
    const { sourceId, targetPath, autoLyrics } = target;
    return { sourceId, targetPath, autoLyrics };
}

export function createWebUpgradeApi(request: <T>(path: string, init: RequestInit) => Promise<T>) {
    const get = <T>(path: string, signal?: AbortSignal, values: Query = {}) =>
        request<T>(path + query(values), { signal, cache: 'no-store' });
    const write = <T>(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: object, signal?: AbortSignal) =>
        request<T>(path, { method, signal, cache: 'no-store', body: body === undefined ? undefined :
            body instanceof FormData ? body : JSON.stringify(body) });
    const scrapePath = (id: string) => '/library/songs/' + metadataSongId(id) + '/scrape';

    return {
        listExternalSources: (signal?: AbortSignal, probe = false) =>
            get<{ list: ExternalSource[] }>('/external-sources', signal, { probe: probe ? 1 : 0 }),
        testKugouSource: (baseUrl: string, signal?: AbortSignal) =>
            write<ProviderProbe>('/external-sources/kugou/test', 'POST', { baseUrl }, signal),
        saveKugouSource: (baseUrl: string, signal?: AbortSignal) =>
            write<ExternalSource>('/external-sources/kugou', 'PUT', { baseUrl, enabled: true }, signal),
        unbindKugouSource: (signal?: AbortSignal) =>
            write<ExternalSource>('/external-sources/kugou', 'DELETE', undefined, signal),
        getKugouStatus: (signal?: AbortSignal) => get<KugouStatus>('/kugou/status', signal),
        searchKugou: (q: string, page = 1, pageSize = 20, signal?: AbortSignal) =>
            get<KugouSearchPage>('/kugou/search', signal, { q: q.trim(), page, pageSize }),
        resolveKugouPreview: (track: KugouTrackRef, signal?: AbortSignal) =>
            get<KugouPreview>('/kugou/preview', signal, trackQuery(track)),
        resolveKugouAccompaniment: (track: KugouLookup, signal?: AbortSignal) =>
            get<KugouAccompaniment>('/kugou/accompany', signal, trackQuery(track)),
        getKugouComments: (track: KugouLookup, sort: CommentSort, page = 1, pageSize = 20, signal?: AbortSignal) =>
            get<KugouCommentPage>('/kugou/comments', signal, { ...trackQuery(track), sort, page, pageSize }),
        getKugouReplies: (key: KugouReplyKey, page = 1, pageSize = 20, signal?: AbortSignal) =>
            get<CommentPage>('/kugou/comments/replies', signal, { ...key, page, pageSize }),
        createKugouTransfer: (item: TransferItem, target: TransferTarget, signal?: AbortSignal) =>
            write<KugouTransferTask>('/kugou/transfer', 'POST', { ...transferTrack(item), ...transferTarget(target) }, signal),
        createKugouTransfers: (items: TransferItem[], target: TransferTarget, signal?: AbortSignal) =>
            write<KugouBatchTransfer>('/kugou/transfer', 'POST', { items: items.map(transferTrack), ...transferTarget(target) }, signal),
        listKugouTransfers: (signal?: AbortSignal) => get<{ list: KugouTransferTask[] }>('/kugou/transfers', signal, { limit: 100 }),
        deleteKugouTransfer: (id: string, signal?: AbortSignal) =>
            write<{ id: string }>('/kugou/transfers/' + encodeURIComponent(id), 'DELETE', undefined, signal),
        browseBoundWebDav: (sourceId: string, targetPath = '/', signal?: AbortSignal) =>
            write<StorageBrowseItem[]>('/storage/browse', 'POST', { sourceId, targetPath }, signal),
        getLibrarySong: (id: string, signal?: AbortSignal) =>
            get<ApiSong>('/library/songs/' + metadataSongId(id), signal),
        previewSongScrape: (id: string, options: ScrapeOptions, candidate?: ScrapeCandidate, signal?: AbortSignal) =>
            write<ScrapePreview>(scrapePath(id), 'POST', { ...options, candidate, dryRun: true }, signal),
        applySongScrape: (id: string, options: ScrapeOptions, candidate: ScrapeCandidate, signal?: AbortSignal) =>
            write<ScrapeApplied>(scrapePath(id), 'POST', { ...options, candidate, dryRun: false }, signal),
        getScrapeDirectories: (sourceId?: string, signal?: AbortSignal) =>
            get<{ list: ScrapeDirectory[] }>('/library/scrape/directories', signal, { sourceId }),
        getScrapeStatus: (signal?: AbortSignal) => get<ScrapeStatus>('/library/scrape/status', signal),
        startScrape: (batch: ScrapeBatch, signal?: AbortSignal) =>
            write<ScrapeStatus>('/library/actions/scrape', 'POST', batch, signal),
        stopScrape: (signal?: AbortSignal) => write<null>('/library/actions/scrape/stop', 'POST', undefined, signal),
        updateUserProfile: (nickname: string, signal?: AbortSignal) =>
            write<{ user: UserProfile }>('/user/profile', 'PUT', { nickname }, signal),
        uploadUserAvatar: (file: File, signal?: AbortSignal) => {
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
                throw new Error('请选择 5 MiB 以内的 PNG、JPEG 或 WebP 图片');
            }
            const form = new FormData();
            form.append('file', file);
            return write<{ user: UserProfile }>('/user/avatar', 'POST', form, signal);
        },
    };
}
