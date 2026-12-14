import { lyricsState, type LyricsData } from './lyricsState';
import { parseLrc } from './lyrics';
export function createSongLyricsReader(id: string, fetchLyrics: (id: string) => Promise<LyricsData>) {
    let sequence = 0;
    let state = { data: null as LyricsData | null, lines: [] as ReturnType<typeof parseLrc>, plainText: '', loading: false, error: null as string | null };
    const listeners = new Set<() => void>();
    const emit = (patch: Partial<typeof state>) => { state = { ...state, ...patch }; listeners.forEach(fn => fn()); };
    return {
        getSnapshot: () => state,
        subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
        cancel() { sequence++; },
        async refresh() {
            const seq = ++sequence, version = lyricsState.version(id);
            const current = () => seq === sequence && version === lyricsState.version(id);
            emit({ loading: true, error: null });
            try {
                const data = await fetchLyrics(id);
                if (!current()) return;
                const text = data.lrcContent || '';
                const lines = data.format === 'text' ? [] : parseLrc(text);
                emit({ data, lines, plainText: lines.length ? '' : text, loading: false });
            } catch (e) { if (current()) emit({ loading: false, error: (e as Error).message }); }
        },
    };
}
