import type { DownloadItem, UploadItem } from '../types';

/** Counts tasks in the existing session-scoped queues; never creates a second queue.
 * Active includes preparation/local save/remote confirmation, separately exposed below.
 * Transferring means an observable request, not a byte-speed or durable-save assertion.
 */
export function getTransferActivity(downloads: readonly DownloadItem[], uploads: readonly UploadItem[]) {
    const download = { active: 0, transferring: 0, selectingSave: 0, saving: 0 };
    const upload = { active: 0, transferring: 0, awaitingConfirmation: 0 };
    for (const item of new Map(downloads.map(item => [item.id, item])).values()) {
        if (item.status !== 'downloading') continue;
        download.active++;
        if (item.phase === 'selecting_save') download.selectingSave++;
        else if (item.phase === 'saving') download.saving++;
        else download.transferring++;
    }
    for (const item of new Map(uploads.map(item => [item.id, item])).values()) {
        if (item.status !== 'uploading') continue;
        upload.active++;
        if (item.phase === 'awaiting_confirmation') upload.awaitingConfirmation++;
        else upload.transferring++;
    }
    return { download, upload, activeCount: download.active + upload.active,
        transferringCount: download.transferring + upload.transferring };
}
export type TransferActivity = ReturnType<typeof getTransferActivity>;
