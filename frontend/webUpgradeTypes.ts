import type { ApiSong, SongMetadataPatch, StorageSource } from './types';

export interface ExternalSource {
    provider: 'kugou';
    name: string;
    subtitle: string;
    bound: boolean;
    enabled: boolean;
    online: boolean;
    latencyMs: number | null;
    hasSessionCookie: boolean;
    error?: string | null;
    baseUrl?: string;
    defaultBaseUrl?: string;
}
export interface ProviderProbe {
    online: boolean;
    latencyMs: number | null;
    error?: string | null;
}
export interface KugouStatus extends ProviderProbe {
    enabled: boolean;
    bound: boolean;
    defaultQuality: string;
    qualityFallback: string[];
    qualityLabels: Record<string, string>;
    writableSources: Pick<StorageSource, 'id' | 'name' | 'type' | 'status'>[];
    defaultTargetPath: string;
    capabilities: {
        canPreview: boolean;
        canTransfer: boolean;
        transferReason: 'ADMIN_REQUIRED' | 'TRANSFER_DISABLED' | 'PROVIDER_UNBOUND' | 'NO_WRITABLE_SOURCE' | null;
    };
}
export interface KugouTrackRef {
    hash: string;
    albumId?: string | null;
    albumAudioId?: string | null;
    duration?: number;
    quality?: string;
}
export interface KugouTrack extends KugouTrackRef {
    title: string;
    artist: string;
    album: string;
    duration: number;
    year?: string | null;
    coverUrl?: string | null;
    coverUrlHd?: string | null;
    availableQualities: string[];
    bestQuality: string;
    bestQualityLabel: string;
    privilege: number;
}
export interface KugouSearchPage {
    list: KugouTrack[];
    pagination: { page: number; pageSize: number; total: number; hasNextPage: boolean };
}
export interface KugouPreview {
    url: string;
    backupUrls: string[];
    quality: string;
    qualityLabel: string;
    ext: string;
    fileSize: number;
    bitRate: number;
    duration: number;
    isTrial: boolean;
    downloadAllowed: boolean;
}
export type KugouLookup = Partial<KugouTrackRef> & { title?: string; artist?: string; q?: string };
export type KugouAccompaniment = { matched: KugouLookup | null; label: string; backupUrls: string[] } & (
    { mode: 'dsp_only'; url: null } |
    { mode: 'accompany_only'; url: string; duration: number } |
    { mode: 'dual_mkv'; url: string; duration: number; accompanyTrackIndex: number; vocalTrackIndex: number }
);
export interface KugouComment {
    id: string;
    specialChildId: string;
    commentCode: string;
    content: string;
    userName: string;
    userAvatar: string | null;
    likeCount: number;
    replyCount: number;
    addTime: string;
    location: string;
    images: string[];
    replyToUser: string;
    replyToContent: string;
}
export interface CommentPage {
    list: KugouComment[];
    count: number;
    page: number;
    hasMore: boolean;
}
export type CommentSort = 'hot' | 'topliked' | 'newest';
export interface KugouCommentPage extends CommentPage {
    sort: CommentSort;
    strCount: string | null;
    matched: KugouLookup | null;
}
export interface KugouReplyKey {
    specialId: string;
    tid: string;
    code?: string;
    albumAudioId?: string | null;
}
export interface TransferTarget {
    sourceId: string;
    targetPath: string;
    autoLyrics?: boolean;
}
export type TransferItem = KugouTrackRef & Pick<KugouTrack, 'title' | 'artist' | 'album' | 'year' | 'coverUrl'>;
export interface KugouTransferTask {
    id: string;
    status: 'queued' | 'downloading' | 'tagging' | 'uploading' | 'completed' | 'failed';
    progress: number;
    stageMessage: string;
    hash: string;
    title: string;
    artist: string;
    album?: string;
    duration?: number;
    coverUrl?: string | null;
    songId: string | null;
    error: string | null;
    requestedQuality: string;
    resolvedQuality: string | null;
    resolvedExt?: string | null;
    fileSize?: number;
    sourceId: string;
    sourceName: string;
    targetPath: string;
    filename: string | null;
    createdAt: string | null;
    updatedAt: string | null;
}
export interface KugouBatchTransfer {
    tasks: KugouTransferTask[];
    errors: { hash?: string; title?: string; error: string }[];
}
export type ScrapeCandidate = KugouTrack & { matchScore: number };
export interface ScrapeOptions {
    mode?: 'fill_missing' | 'overwrite';
    includeCover?: boolean;
    includeLyrics?: boolean;
    overwriteManualCover?: boolean;
}
export interface ScrapePreview {
    status: 'preview' | 'not_found';
    songId: string;
    query: string;
    matched: ScrapeCandidate | null;
    candidates: ScrapeCandidate[];
    previewPatch?: SongMetadataPatch;
    willUpdateCover?: boolean;
    previewCoverUrl?: string | null;
    song: ApiSong;
}
export interface ScrapeApplied {
    status: 'updated' | 'skipped' | 'not_found';
    songId: string;
    matched: ScrapeCandidate | null;
    changed: Record<string, { from: unknown; to: unknown }>;
    coverUpdated: boolean;
    lyricsUpdated: boolean;
    song: ApiSong;
    auditId?: number | null;
}
export interface ScrapeDirectory {
    sourceId: string;
    sourceName: string;
    path: string;
    songCount: number;
    missingMetaCount: number;
}
export interface ScrapeStatus {
    isScraping: boolean;
    mode: NonNullable<ScrapeOptions['mode']>;
    sourceId: string | null;
    targetPath: string | null;
    currentSongId: string | null;
    currentSongTitle: string;
    totalCount: number;
    processedCount: number;
    updatedCount: number;
    skippedCount: number;
    failedCount: number;
    stopRequested: boolean;
    errors: unknown[];
    recentResults: unknown[];
}
export type ScrapeBatch = Omit<ScrapeOptions, 'overwriteManualCover'> & { targetPath?: string } &
    ({ sourceId: string; songIds?: string[] } | { sourceId?: string; songIds: [string, ...string[]] });

export interface UserProfile {
    id: string;
    nickname: string;
    role: string;
    roles: string[];
    vipLevel: number;
    avatarUrl: string | null;
}
