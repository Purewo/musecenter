import type { Song } from '../types';
import { readLyricsFile, validateLyricsText } from './lyricsState';
export interface ManualLyricsState {
    target: Song | null; text: string; file: File | null;
    phase: 'closed' | 'editing' | 'reading' | 'saving' | 'saved'; error: string | null;
}
/** One editor shared by both layouts. Target is captured at open, never inferred from playback. */
export function createManualLyricsEditor(deps: {
    canEdit: () => boolean; session: () => unknown;
    upload: (id: string, content: File | string) => Promise<unknown>;
}) {
    let state: ManualLyricsState = { target: null, text: '', file: null, phase: 'closed', error: null };
    let sequence = 0, session: unknown;
    const listeners = new Set<() => void>();
    const emit = (patch: Partial<ManualLyricsState>) => { state = { ...state, ...patch }; listeners.forEach(fn => fn()); };
    const current = (seq: number) => sequence === seq && session === deps.session();
    const editable = () => state.target && session === deps.session() && deps.canEdit() && !['saving', 'reading'].includes(state.phase);
    const close = () => { sequence++; emit({ target: null, text: '', file: null, phase: 'closed', error: null }); };
    return {
        getSnapshot: () => state,
        subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
        close,
        open(song: Song) {
            if (!deps.canEdit()) return false;
            const id = String(song.song_id || song.id || '');
            if (!/^\d+$/.test(id)) return false;
            sequence++; session = deps.session();
            emit({ target: { ...song, song_id: id }, text: '', file: null, phase: 'editing', error: null });
            return true;
        },
        setText(text: string) { if (editable()) emit({ text, file: null, phase: 'editing', error: null }); },
        async selectFile(file: File) {
            if (!editable()) return;
            const seq = ++sequence;
            emit({ phase: 'reading', file, error: null });
            try { const text = await readLyricsFile(file); if (current(seq)) emit({ text, phase: 'editing' }); }
            catch (e) { if (current(seq)) emit({ phase: 'editing', error: (e as Error).message }); }
        },
        async save(confirmed: boolean) {
            if (!editable()) return false;
            const seq = ++sequence;
            try {
                if (!confirmed) throw new Error('Confirm replacement before saving');
                validateLyricsText(state.text);
                emit({ phase: 'saving', error: null });
                // Read again to reject invalid selected files; retain multipart semantics and raw byte limit.
                if (state.file) await readLyricsFile(state.file);
                if (!current(seq)) return false;
                emit({ phase: 'saving', error: null });
                await deps.upload(String(state.target!.song_id || state.target!.id), state.file || state.text);
                if (!current(seq)) return false;
                emit({ phase: 'saved' }); return true;
            } catch (e) {
                if (current(seq)) emit({ phase: 'editing', error: (e as Error).message });
                return false;
            }
        },
    };
}
