import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { KugouTrack, KugouTransferTask, ScrapeBatch, ScrapePreview, TransferItem, TransferTarget } from '../webUpgradeTypes';
import { useAccountSession } from '../hooks/useAccountSession';
import { usePlayerActions } from '../hooks/usePlayerSubscriptions';
import { useWebUpgradeQuery } from '../hooks/useWebUpgradeQueries';
import { accountSession } from '../utils/accountSession';
import { apiClient, mapApiSongToSong } from '../utils/apiClient';
import { ApiError } from '../utils/apiErrors';
import { kugouPreviewQueue, kugouPreviewSong } from '../utils/kugouPlayback';
import { confirmedScrapeCandidate, submitAuthorizedTransfers, type ScrapeSelection } from '../utils/webUpgradeWorkflows';

function useWebUpgradeActions() {
    const session = useAccountSession();
    const player = usePlayerActions();
    const [busyGeneration, setBusyGeneration] = useState<number | null>(null);
    const [sourceRevision, setSourceRevision] = useState(0);
    const writeInFlight = useRef<number | null>(null);
    const reads = useMemo(() => new Set<AbortController>(), [session.generation]);
    const confirmed = useMemo(() => new WeakMap<ScrapePreview, ScrapeSelection>(), [session.generation]);
    useEffect(() => () => reads.forEach(controller => controller.abort()), [reads]);

    const check = useCallback(() => {
        if (!accountSession.isCurrent(session)) throw new ApiError('请重新确认登录状态', 401, 41001);
    }, [session]);

    const read = useCallback(async <T,>(
        action: (signal: AbortSignal) => Promise<T>, externalSignal?: AbortSignal,
    ) => {
        check();
        externalSignal?.throwIfAborted();
        const controller = new AbortController();
        const abort = () => controller.abort();
        externalSignal?.addEventListener('abort', abort, { once: true });
        reads.add(controller);
        try {
            const result = await action(controller.signal);
            controller.signal.throwIfAborted();
            check();
            return result;
        } finally {
            externalSignal?.removeEventListener('abort', abort);
            reads.delete(controller);
        }
    }, [check, reads]);

    // Server writes may complete after a panel closes. Keep them single-flight
    // for this session and never automatically repeat a timed-out write.
    const write = useCallback(async <T,>(action: () => Promise<T>) => {
        check();
        const generation = session.generation;
        if (writeInFlight.current === generation) throw new ApiError('已有操作正在提交', 409);
        writeInFlight.current = generation;
        setBusyGeneration(generation);
        try {
            const result = await action();
            check();
            return result;
        } finally {
            if (writeInFlight.current === generation) {
                writeInFlight.current = null;
                setBusyGeneration(null);
            }
        }
    }, [check, session.generation]);

    return useMemo(() => ({
        session,
        isCurrent: () => accountSession.isCurrent(session),
        busy: busyGeneration === session.generation,
        sourceRevision,
        testSource: (baseUrl: string, signal?: AbortSignal) => read(s => apiClient.testKugouSource(baseUrl, s), signal),
        saveSource: (baseUrl: string) => write(async () => {
            try { return await apiClient.saveKugouSource(baseUrl); }
            finally { if (accountSession.isCurrent(session)) setSourceRevision(value => value + 1); }
        }),
        unbindSource: () => write(async () => {
            try { return await apiClient.unbindKugouSource(); }
            finally { if (accountSession.isCurrent(session)) setSourceRevision(value => value + 1); }
        }),
        playPreview: async (track: KugouTrack, quality?: string, context?: KugouTrack[]) => {
            check();
            const { song, queue } = kugouPreviewQueue(track, quality, context);
            await player.handlePlaySong(song, queue);
            check();
        },
        queuePreview: (track: KugouTrack, quality?: string, next = false) => {
            check();
            const song = kugouPreviewSong(track, quality);
            if (next) player.handlePlayNext(song);
            else player.handleAddToQueue([song]);
        },
        submitTransfers: (items: TransferItem[], target: TransferTarget, signal?: AbortSignal) =>
            write(() => submitAuthorizedTransfers(apiClient, items, target, signal ?? new AbortController().signal,
                () => accountSession.isCurrent(session))),
        deleteTransfer: (id: string) => write(() => apiClient.deleteKugouTransfer(id)),
        getTransferredSong: async (task: KugouTransferTask, signal?: AbortSignal) => {
            if (task.status !== 'completed' || !task.songId) throw new ApiError('此任务尚未生成可播放的曲库歌曲', 409);
            const song = mapApiSongToSong(await read(s => apiClient.getLibrarySong(task.songId!, s), signal));
            if (String(song.id) !== task.songId || song.isAvailable === false) throw new ApiError('入库歌曲当前不可用', 404);
            return song;
        },
        previewScrape: async (input: ScrapeSelection, signal?: AbortSignal) => {
            const selection = structuredClone(input);
            const result = await read(s => apiClient.previewSongScrape(selection.songId, selection.options, selection.candidate, s), signal);
            if (result.status === 'preview') {
                selection.candidate = structuredClone(confirmedScrapeCandidate(result, selection.songId));
                confirmed.set(result, selection);
            }
            return result;
        },
        confirmScrape: (preview: ScrapePreview) => write(() => {
            const selection = confirmed.get(preview);
            if (!selection?.candidate) throw new ApiError('请重新预览要确认的匹配项', 400, 40001);
            confirmed.delete(preview);
            return apiClient.applySongScrape(selection.songId, selection.options, selection.candidate);
        }),
        discardScrapePreview: (preview: ScrapePreview) => { confirmed.delete(preview); },
        startScrape: (batch: ScrapeBatch) => write(() => apiClient.startScrape(batch)),
        stopScrape: () => write(() => apiClient.stopScrape()),
        updateProfile: (nickname: string) => write(() => apiClient.updateUserProfile(nickname)),
        uploadAvatar: (file: File) => write(() => apiClient.uploadUserAvatar(file)),
    }), [session, busyGeneration, sourceRevision, check, read, write, confirmed, player]);
}

const WebUpgradeContext = createContext<ReturnType<typeof useWebUpgradeActions> | null>(null);
export function WebUpgradeProvider({ children }: { children: ReactNode }) {
    return <WebUpgradeContext.Provider value={useWebUpgradeActions()}>{children}</WebUpgradeContext.Provider>;
}
export function useWebUpgrade() {
    const context = useContext(WebUpgradeContext);
    if (!context) throw new Error('useWebUpgrade requires WebUpgradeProvider');
    return context;
}

export function useKugouStatus(enabled = true) {
    const { sourceRevision } = useWebUpgrade();
    return useWebUpgradeQuery(enabled ? 'kugou-status:' + sourceRevision : null, apiClient.getKugouStatus);
}
export function useExternalSources(enabled = true) {
    const { sourceRevision } = useWebUpgrade();
    return useWebUpgradeQuery(enabled ? 'external-sources:' + sourceRevision : null, signal => apiClient.listExternalSources(signal));
}
