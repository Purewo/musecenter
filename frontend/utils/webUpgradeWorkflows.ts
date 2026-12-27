import type {
    KugouBatchTransfer, KugouPreview, KugouStatus, KugouTrackRef, KugouTransferTask,
    ScrapeCandidate, ScrapeOptions, ScrapePreview, TransferItem, TransferTarget,
} from '../webUpgradeTypes';
import { ApiError } from './apiErrors';

export const isTransferActive = (task: KugouTransferTask) => task.status !== 'completed' && task.status !== 'failed';

interface TransferApi {
    getKugouStatus(signal?: AbortSignal): Promise<KugouStatus>;
    resolveKugouPreview(track: KugouTrackRef, signal?: AbortSignal): Promise<KugouPreview>;
    createKugouTransfers(items: TransferItem[], target: TransferTarget, signal?: AbortSignal): Promise<KugouBatchTransfer>;
}

export async function submitAuthorizedTransfers(
    api: TransferApi, selected: TransferItem[], target: TransferTarget, signal: AbortSignal,
    isCurrent: () => boolean,
): Promise<KugouBatchTransfer> {
    // Snapshot the explicit selection before opening any asynchronous checks.
    const items = selected.map(item => ({ ...item }));
    const destination = { ...target };
    const check = () => {
        signal.throwIfAborted();
        if (!isCurrent()) throw new ApiError('账号或服务已切换', 0, undefined, 'stale');
    };
    check();
    if (!items.length || !destination.sourceId || !destination.targetPath.startsWith('/')) {
        throw new ApiError('请选择要转存的歌曲及存储目录', 400, 40001);
    }
    const status = await api.getKugouStatus(signal);
    check();
    if (status.capabilities.canTransfer !== true) {
        throw new ApiError(status.capabilities.transferReason || '当前账号无法转存', 403, 41003);
    }
    if (!status.writableSources.some(source => source.id === destination.sourceId)) {
        throw new ApiError('所选存储源不可写入', 400, 40001);
    }

    const approved: TransferItem[] = [];
    const errors: KugouBatchTransfer['errors'] = [];
    for (const item of items) {
        try {
            const preview = await api.resolveKugouPreview(item, signal);
            check();
            if (preview.downloadAllowed === true && preview.isTrial === false &&
                Number.isFinite(preview.duration) && preview.duration > 0 && preview.quality) {
                approved.push({ ...item, quality: preview.quality });
            } else errors.push({ hash: item.hash, title: item.title, error: 'TRACK_DOWNLOAD_NOT_AUTHORIZED' });
        } catch (error) {
            if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.reason === 'stale')) throw error;
            check();
            errors.push({ hash: item.hash, title: item.title, error: error instanceof Error ? error.message : '试听权限检查失败' });
        }
    }
    check();
    if (!approved.length) return { tasks: [], errors };
    // The server rechecks every track and target. A transport error here can
    // leave a queued task, so the caller refreshes records before any retry.
    const batch = await api.createKugouTransfers(approved, destination);
    check();
    return { tasks: batch.tasks, errors: [...errors, ...batch.errors] };
}

export function confirmedScrapeCandidate(result: ScrapePreview, id: string): ScrapeCandidate {
    if (result.status !== 'preview' || result.songId !== id || !result.matched?.hash) {
        throw new ApiError('请先选择匹配项并预览将要写入的改动', 400, 40001);
    }
    return result.matched;
}

export type ScrapeSelection = { songId: string; options: ScrapeOptions; candidate?: ScrapeCandidate };
