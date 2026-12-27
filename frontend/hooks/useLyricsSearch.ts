import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import type { Song } from '../types';
import type { KugouTrack } from '../webUpgradeTypes';
import { accountSession } from '../utils/accountSession';
import { apiClient } from '../utils/apiClient';
import { kugouTrackKey } from '../utils/kugouPlayback';
import { parseLrc } from '../utils/lyrics';
import { defaultLyricsQuery, rankLyricsCandidates } from '../utils/lyricsCandidates';
import { useAccountSession } from './useAccountSession';
import { useKugouSearch } from './useWebUpgradeQueries';

const pendingWrites = new Set<string>();
const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

type LyricsPreview = {
    songId: string;
    track: KugouTrack;
    trackKey: string;
    label: string;
    rawContent: string;
    lines: ReturnType<typeof parseLrc>;
    plainText: string;
};

export function createLyricsSearch(
    song: Song | null, allowCloudWrite: boolean, session: ReturnType<typeof accountSession.getSnapshot>,
) {
    const songId = String(song?.song_id || song?.id || '');
    const query = song ? defaultLyricsQuery(song) : '';
    const canWrite = Boolean(allowCloudWrite && song && song.source !== 'kugou-preview' && /^[1-9]\d*$/.test(songId)
        && Number.isSafeInteger(Number(songId)));
    let state = {
        input: query, committed: query, loadingKey: null as string | null, preview: null as LyricsPreview | null,
        saving: false, error: null as string | null, manual: null as boolean | null,
    };
    const listeners = new Set<() => void>();
    let active = false;
    let request: AbortController | null = null;
    const current = () => active && accountSession.isCurrent(session);
    const emit = (patch: Partial<typeof state>) => {
        state = { ...state, ...patch };
        listeners.forEach(listener => listener());
    };
    const cancel = () => { request?.abort(); request = null; };
    const clear = () => { cancel(); emit({ preview: null, loadingKey: null, error: null }); };
    const write = async (operation: 'save' | 'delete') => {
        const preview = state.preview;
        if (!current() || !canWrite || (operation === 'save' && !preview)) return false;
        const key = JSON.stringify([session.generation, songId]);
        if (pendingWrites.has(key)) return false;
        pendingWrites.add(key);
        cancel();
        emit({ saving: true, loadingKey: null, error: null });
        try {
            if (operation === 'save') await apiClient.uploadSongLyrics(songId, preview!.rawContent);
            else await apiClient.deleteSongLyrics(songId);
            if (!current()) return false;
            emit({ preview: null, manual: operation === 'save' });
            return true;
        } catch (error) {
            if (accountSession.isCurrent(session)) apiClient.refreshSongLyrics(songId);
            if (current()) emit({ error: message(error, operation === 'save' ? '保存歌词失败' : '清除手动歌词失败') });
            return false;
        } finally {
            pendingWrites.delete(key);
            if (current()) emit({ saving: false });
        }
    };
    return {
        getSnapshot: () => state,
        subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        activate() { active = true; return () => { active = false; cancel(); }; },
        canWrite,
        setInput: (input: string) => emit({ input }),
        submit() {
            const committed = state.input.trim();
            if (!committed || state.saving) return;
            clear();
            emit({ committed });
        },
        clear,
        async select(track: KugouTrack) {
            if (!current() || state.saving) return;
            cancel();
            const controller = new AbortController();
            request = controller;
            const key = kugouTrackKey(track);
            const owns = () => current() && request === controller && !controller.signal.aborted;
            emit({ loadingKey: key, error: null });
            try {
                const data = await apiClient.getKugouLyrics(track, track.title, track.artist, controller.signal);
                if (!owns()) return;
                const rawContent = data.lrcContent || '';
                if (!rawContent.trim()) throw new Error('该候选曲目暂无可用歌词');
                const lines = data.format === 'text' ? [] : parseLrc(rawContent);
                emit({ preview: { songId, track, trackKey: key, label: [track.title, track.artist].filter(Boolean).join(' · '),
                    rawContent, lines, plainText: lines.length ? '' : rawContent } });
            } catch (error) {
                if (owns()) emit({ error: message(error, '读取候选歌词失败') });
            } finally {
                if (owns()) { request = null; emit({ loadingKey: null }); }
            }
        },
        save: () => write('save'),
        remove: () => write('delete'),
    };
}

export function useLyricsSearch(song: Song | null, open: boolean, allowCloudWrite: boolean) {
    const session = useAccountSession();
    const songId = song && String(song.song_id || song.id);
    const store = useMemo(() => createLyricsSearch(open ? song : null, allowCloudWrite, session),
        [open, songId, song?.source, song?.title, song?.artist, allowCloudWrite, session]);
    useLayoutEffect(store.activate, [store]);
    const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
    const search = useKugouSearch(state.committed, 1, open, songId ?? undefined);
    const candidates = useMemo(() => song ? rankLyricsCandidates(song, search.data?.list ?? []) : [],
        [song?.title, song?.artist, song?.durationSec, search.data]);
    return { ...state, canWrite: store.canWrite, candidates, search, setInput: store.setInput,
        submit: store.submit, select: store.select, clear: store.clear, save: store.save, remove: store.remove };
}
