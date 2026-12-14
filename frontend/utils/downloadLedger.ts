import type { AccountIdentity, ConfirmedDownloadRecord, Song, DataStatus } from '../types';
import { notifyCollectionsChanged } from './profileEvents';

export interface SaveHandle {
    name?: string;
    createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void>; abort?(): Promise<void> }>;
}
export class DownloadLedgerError extends Error {}
export interface DownloadLedgerState {
    status: DataStatus;
    records: ConfirmedDownloadRecord[];
    count: number | null;
    reason: string | null;
    error: string | null;
}
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
export const downloadLedgerKey = (identity: AccountIdentity) => 'musecenter.confirmed-downloads.v1:' + encodeURIComponent(identity.key);

export function createDownloadLedger(storage: () => StoragePort, canConfirm: () => boolean) {
    const read = (identity: AccountIdentity): DownloadLedgerState => {
        try {
            const raw = storage().getItem(downloadLedgerKey(identity));
            const data = raw === null ? { version: 1, records: [] } : JSON.parse(raw);
            if (data.version !== 1 || !Array.isArray(data.records)) throw new Error('下载记录格式不受支持');
            const seen = new Set<string>();
            for (const item of data.records) {
                if (!item || item.userId !== identity.userId || item.backendIdentity !== identity.backendIdentity ||
                    typeof item.recordId !== 'string' || !item.recordId || seen.has(item.recordId) ||
                    typeof item.fileName !== 'string' || !item.fileName || !Number.isSafeInteger(item.byteLength) || item.byteLength <= 0 ||
                    typeof item.confirmedAt !== 'string' || !Number.isFinite(Date.parse(item.confirmedAt)) ||
                    item.confirmationMethod !== 'file_system_access_close' || typeof item.songSnapshot?.id !== 'string' ||
                    typeof item.songSnapshot?.title !== 'string' || typeof item.songSnapshot?.artist !== 'string') throw new Error('下载记录损坏或账号不匹配');
                seen.add(item.recordId);
            }
            if (!canConfirm() && !data.records.length) return { status: 'unavailable', count: null, records: [], reason: 'SAVE_CONFIRMATION_UNSUPPORTED', error: null };
            return { status: 'ready', count: data.records.length, records: data.records, reason: null, error: null };
        } catch (error) {
            return { status: 'error', count: null, records: [], reason: 'DOWNLOAD_LEDGER_UNREADABLE', error: error instanceof Error ? error.message : '无法读取下载记录' };
        }
    };
    const write = (identity: AccountIdentity, records: ConfirmedDownloadRecord[]) => {
        storage().setItem(downloadLedgerKey(identity), JSON.stringify({ version: 1, records }));
        notifyCollectionsChanged(['downloads']);
    };
    return {
        read,
        commit: (identity: AccountIdentity, record: ConfirmedDownloadRecord) => {
            const state = read(identity);
            if (state.status === 'error') throw new Error(state.error!);
            if (record.userId !== identity.userId || record.backendIdentity !== identity.backendIdentity || record.confirmationMethod !== 'file_system_access_close') throw new Error('Invalid save record identity');
            write(identity, [record, ...state.records.filter(item => item.recordId !== record.recordId)]);
        },
        remove: (identity: AccountIdentity, recordId: string) => {
            const state = read(identity);
            if (state.status === 'error') throw new Error(state.error!);
            write(identity, state.records.filter(item => item.recordId !== recordId));
        },
        clear: (identity: AccountIdentity) => {
            const state = read(identity);
            if (state.status === 'error') throw new Error(state.error!);
            write(identity, []);
        },
    };
}
export const supportsConfirmedSave = () => typeof window !== 'undefined' && typeof (window as any).showSaveFilePicker === 'function';
export const downloadLedger = createDownloadLedger(() => localStorage, supportsConfirmedSave);

// Only this function creates new completion records; never import legacy flags.
export async function saveConfirmedDownload(
    identity: AccountIdentity, song: Song, fileName: string, blob: Blob, handle: SaveHandle,
    isCurrent: () => boolean, ledger = downloadLedger,
): Promise<ConfirmedDownloadRecord> {
    if (!isCurrent() || !blob.size) throw new Error('下载已取消或账号已切换');
    const writer = await handle.createWritable();
    try {
        await writer.write(blob);
        if (!isCurrent()) throw new Error('账号已切换，取消保存');
        await writer.close(); // A fetch or a link click alone can never reach commit.
    } catch (error) {
        try { await writer.abort?.(); } catch { /* preserve original error */ }
        throw error;
    }
    if (!isCurrent()) throw new Error('账号已切换，未记录旧任务');
    // Keep only credential-free backend cache artwork, never private/signed URLs.
    let coverUrl: string | undefined;
    try {
        const image = new URL(song.coverUrl || '', identity.backendIdentity);
        if (image.origin === new URL(identity.backendIdentity).origin && !image.username && !image.password && !image.search &&
            /^\/api\/library\/covers\/[a-zA-Z0-9_-]+$/.test(image.pathname)) coverUrl = image.pathname;
    } catch { /* a missing/legacy cover gets the normal placeholder */ }
    const record: ConfirmedDownloadRecord = {
        recordId: crypto.randomUUID(), userId: identity.userId, backendIdentity: identity.backendIdentity,
        songSnapshot: { id: song.song_id || song.id, title: song.title, artist: song.artist, coverUrl },
        fileName, byteLength: blob.size, confirmedAt: new Date().toISOString(), confirmationMethod: 'file_system_access_close',
    };
    try { ledger.commit(identity, record); }
    catch (error) { throw new DownloadLedgerError(error instanceof Error ? error.message : '无法持久保存下载记录'); }
    return record;
}
