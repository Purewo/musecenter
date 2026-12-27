import type { Song } from '../../types';
import type {
    KugouStatus,
    KugouTrack,
    KugouTransferTask,
    TransferItem,
} from '../../webUpgradeTypes';
import type { BufferState } from '../../utils/playbackBuffer';

export const ALLOWED_TRANSFER_QUALITIES = [
    { value: 'viper_clear', label: '蝰蛇全景 / 默认高品' },
    { value: 'flac', label: '无损 FLAC' },
    { value: 'high', label: '高品 320k' },
    { value: '320', label: '标准 320k' },
    { value: '128', label: '流畅 128k' },
] as const;

export const AVATAR_ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

export function isKugouPreviewSong(song: Song | null | undefined): boolean {
    return song?.source === 'kugou-preview';
}

export function isLibrarySongId(song: Song | null | undefined): boolean {
    if (!song || isKugouPreviewSong(song)) return false;
    return /^\d+$/.test(String(song.song_id || song.id || ''));
}

export function isAdminUser(role?: string | null, roles?: readonly string[] | null): boolean {
    if (String(role || '').toLowerCase() === 'admin') return true;
    return Boolean(roles?.some(r => String(r).toLowerCase() === 'admin'));
}

export function canShowOnlineSearch(status: KugouStatus | null | undefined): boolean {
    return Boolean(status?.bound && status?.enabled !== false);
}

export function canTransferFromStatus(status: KugouStatus | null | undefined): boolean {
    return status?.capabilities?.canTransfer === true;
}

export function getTransferReasonText(
    reason: KugouStatus['capabilities']['transferReason'] | string | null | undefined,
): string {
    switch (reason) {
        case 'ADMIN_REQUIRED':
            return '当前账号无转存权限，需管理员账号操作';
        case 'TRANSFER_DISABLED':
            return '服务端当前未开启云端转存功能';
        case 'PROVIDER_UNBOUND':
            return '尚未绑定外部音乐源，请先在外部源设置中绑定';
        case 'NO_WRITABLE_SOURCE':
            return '暂无可写存储源，请先在云存储中添加本地或 WebDAV 存储源';
        case 'TRACK_DOWNLOAD_NOT_AUTHORIZED':
            return '提供方未授权该曲目下载或当前仅支持片段试听，无法转存';
        default:
            return reason ? String(reason) : '当前暂不可转存';
    }
}

export function buildTransferItemFromTrack(track: KugouTrack, quality?: string): TransferItem {
    return {
        hash: track.hash,
        albumId: track.albumId ?? null,
        albumAudioId: track.albumAudioId ?? null,
        duration: track.duration,
        quality: quality || track.bestQuality || 'viper_clear',
        title: track.title,
        artist: track.artist,
        album: track.album || '',
        year: track.year ?? null,
        coverUrl: track.coverUrl ?? null,
    };
}

export function buildTransferItemFromSong(song: Song, quality?: string): TransferItem | null {
    const ref = song.kugouTrack;
    if (!ref?.hash) return null;
    return {
        hash: ref.hash,
        albumId: ref.albumId ?? null,
        albumAudioId: ref.albumAudioId ?? null,
        duration: ref.duration ?? song.durationSec ?? 0,
        quality: quality || ref.quality || 'viper_clear',
        title: song.title,
        artist: song.artist,
        album: song.album || '',
        year: song.year ?? null,
        coverUrl: song.coverUrl ?? null,
    };
}

export function buildTransferItemFromTask(task: KugouTransferTask): TransferItem {
    return {
        hash: task.hash,
        title: task.title,
        artist: task.artist,
        album: '',
        duration: 0,
        quality: task.requestedQuality || 'viper_clear',
    };
}

export function formatTransferStatusLabel(status: KugouTransferTask['status']): string {
    switch (status) {
        case 'queued':
            return '等待中';
        case 'downloading':
            return '下载中';
        case 'tagging':
            return '写入标签';
        case 'uploading':
            return '上传入库';
        case 'completed':
            return '已入库';
        case 'failed':
            return '转存失败';
        default:
            return status;
    }
}

export function isTransferTaskTerminal(task: KugouTransferTask): boolean {
    return task.status === 'completed' || task.status === 'failed';
}

export function canToggleAccompaniment(
    song: Song | null | undefined,
    previewDetails: { isTrial: boolean } | null | undefined,
): { allowed: boolean; reason: string | null } {
    if (!song) return { allowed: false, reason: '当前没有播放歌曲' };
    if (isKugouPreviewSong(song)) {
        if (!previewDetails) {
            return { allowed: false, reason: '正在确认完整试听版本，请稍候' };
        }
        if (previewDetails.isTrial) {
            return { allowed: false, reason: '当前为片段试听，暂不支持伴奏切换' };
        }
    }
    return { allowed: true, reason: null };
}

export function formatCommentCountBadge(count?: number | null, strCount?: string | null): string | null {
    if (strCount && strCount.trim()) return strCount.trim();
    if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) return null;
    if (count >= 10000) return `${(count / 10000).toFixed(1).replace(/\.0$/, '')}w`;
    if (count > 999) return '999+';
    return String(count);
}

export function validateProfileNickname(raw: string): { valid: true; nickname: string } | { valid: false; error: string } {
    const nickname = raw.trim();
    if (!nickname) return { valid: false, error: '请输入昵称' };
    if (nickname.length > 32) return { valid: false, error: '昵称长度不能超过 32 个字符' };
    return { valid: true, nickname };
}

export function validateAvatarFile(file: Pick<File, 'type' | 'size'> | null | undefined): { valid: true } | { valid: false; error: string } {
    if (!file) return { valid: false, error: '请选择图片文件' };
    if (!AVATAR_ALLOWED_TYPES.has(file.type)) {
        return { valid: false, error: '仅支持 PNG、JPEG 或 WebP 格式头像' };
    }
    if (!file.size || file.size > AVATAR_MAX_BYTES) {
        return { valid: false, error: '头像文件大小不能超过 5 MiB' };
    }
    return { valid: true };
}

export function getPlaybackRecoveryBanner(
    bufferState: BufferState | null | undefined,
): { kind: 'autoplay' | 'failed'; message: string } | null {
    if (!bufferState) return null;
    if (bufferState.autoplayBlocked) {
        return {
            kind: 'autoplay',
            message: bufferState.message || '浏览器阻止了自动播放，请点击继续播放',
        };
    }
    if (bufferState.phase === 'failed') {
        return {
            kind: 'failed',
            message: bufferState.message || '音频加载失败，请重试播放',
        };
    }
    return null;
}

export function normalizeTargetPath(path: string): string {
    const trimmed = path.trim();
    if (!trimmed) return '/';
    return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}
