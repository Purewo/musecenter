import type { Song, SongMetadataEditorData, SongMetadataSave, SongCoverDraft } from '../types';
import { apiClient, resolveFileUrl } from './apiClient';
import { MetadataEditorError, metadataForm, metadataDirtyPatch, validateMetadataEditorData, validateMetadataImage, toMetadataEditorError } from './metadataEditor';
import type { MetadataForm } from './metadataEditor';
import { songMetadataUpdates } from './songMetadataUpdates';

export interface MetadataEditorState {
    phase: 'idle' | 'loading' | 'ready' | 'validating' | 'saving' | 'error' | 'closed';
    saved: SongMetadataEditorData | null;
    form: MetadataForm;
    cover: SongCoverDraft;
    coverUrl: string | null;
    error: MetadataEditorError | null;
    needsReload: boolean;
}
export interface MetadataEditorDependencies {
    read: (id: string, signal: AbortSignal) => Promise<SongMetadataEditorData>;
    save: (id: string, data: SongMetadataSave, signal: AbortSignal) => Promise<SongMetadataEditorData>;
    validateFile: (file: File) => Promise<void>;
    createObjectURL: (file: File) => string;
    revokeObjectURL: (url: string) => void;
    resolveUrl: (url: string | null) => string;
    getContext: () => string;
    publish: (data: SongMetadataEditorData, context: string) => void;
}
const defaultDependencies: MetadataEditorDependencies = {
    read: apiClient.getSongMetadataEditor, save: apiClient.saveSongMetadataEditor,
    validateFile: validateMetadataImage, createObjectURL: file => URL.createObjectURL(file), revokeObjectURL: url => URL.revokeObjectURL(url),
    resolveUrl: resolveFileUrl, getContext: songMetadataUpdates.getContext,
    publish: (data, context) => { songMetadataUpdates.publish(data.song, resolveFileUrl(data.cover.url), context); },
};

/** Local dialog draft. GET/selection/clear/restore/cancel never writes. Only
 * Save PUT can establish a server original/first-upload reference. */
export function createSongMetadataEditor(initialSong: Song, overrides: Partial<MetadataEditorDependencies> = {}) {
    const deps = { ...defaultDependencies, ...overrides };
    const id = initialSong.song_id || initialSong.id, context = deps.getContext();
    const listeners = new Set<() => void>();
    const initialForm = () => metadataForm({ title: initialSong.title, artist: initialSong.artist, album: initialSong.album,
        genre: initialSong.genre, year: initialSong.year, trackNumber: initialSong.trackNumber });
    let state: MetadataEditorState = { phase: 'idle', saved: null, form: initialForm(), cover: { action: 'keep' },
        coverUrl: initialSong.coverState === 'cleared' ? null : initialSong.coverUrl || null, error: null, needsReload: false };
    let sequence = 0, selection = 0;
    let request: AbortController | null = null;
    let objectURL: string | null = null;
    let saving: Promise<SongMetadataEditorData | null> | null = null;
    const emit = (patch: Partial<MetadataEditorState>) => { state = { ...state, ...patch }; listeners.forEach(listener => listener()); };
    const release = () => { if (objectURL) deps.revokeObjectURL(objectURL); objectURL = null; };
    const current = (value: number, signal?: AbortSignal) => value === sequence && !signal?.aborted && deps.getContext() === context && state.phase !== 'closed';
    const editable = () => deps.getContext() === context && !!state.saved && !['loading', 'saving', 'closed', 'error'].includes(state.phase);
    const preview = (data: SongMetadataEditorData, cover = state.cover): string | null => cover.action === 'clear' ? null :
        cover.action === 'upload' ? objectURL : deps.resolveUrl(cover.action === 'restore' ? data.cover.restoreUrl : data.cover.url) || null;
    const controller = {
        getSnapshot: () => state,
        subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        load: async (preserveDraft = false, publishUpdate = false) => {
            if (saving || deps.getContext() !== context) return;
            if (initialSong.source === 'webdav' || initialSong.source === 'local' || initialSong.source === 'kugou-preview') {
                emit({ phase: 'error', error: new MetadataEditorError('该歌曲暂不支持编辑', 'validation') }); return;
            }
            const previous = state.saved, draft = state.form;
            const dirty = preserveDraft && previous ? metadataDirtyPatch(draft, previous.song) : {};
            const keepDraft = preserveDraft && !!previous;
            const cover = keepDraft ? state.cover : { action: 'keep' as const };
            if (!keepDraft) release();
            ++selection; request?.abort(); request = new AbortController();
            const signal = request.signal, version = ++sequence;
            emit({ phase: 'loading', error: null, ...(keepDraft ? {} : { cover, saved: null, form: initialForm(),
                coverUrl: initialSong.coverState === 'cleared' ? null : initialSong.coverUrl || null }) });
            try {
                const data = validateMetadataEditorData(await deps.read(id, signal), id);
                if (!current(version, signal)) return;
                const form = metadataForm(data.song);
                for (const field of Object.keys(dirty) as (keyof MetadataForm)[]) form[field] = draft[field];
                emit({ phase: 'ready', saved: data, form, cover, coverUrl: preview(data, cover), error: null, needsReload: false });
                if (publishUpdate) deps.publish(data, context);
            } catch (error) {
                if (current(version, signal)) emit({ phase: keepDraft ? 'ready' : 'error', error: toMetadataEditorError(error), needsReload: keepDraft });
            }
        },
        setField: (field: keyof MetadataForm, value: string) => {
            if (editable() && state.phase !== 'validating' && Object.hasOwn(state.form, field)) emit({ form: { ...state.form, [field]: value }, error: null });
        },
        upload: async (file: File): Promise<boolean> => {
            if (!editable()) return false;
            const version = sequence, attempt = ++selection;
            emit({ phase: 'validating', error: null });
            try {
                await deps.validateFile(file);
                if (!current(version) || selection !== attempt) return false;
                const url = deps.createObjectURL(file); release(); objectURL = url;
                emit({ phase: 'ready', cover: { action: 'upload', file }, coverUrl: url, error: null });
                return true;
            } catch (error) {
                if (current(version) && selection === attempt) emit({ phase: 'ready', error: toMetadataEditorError(error) });
                return false;
            }
        },
        restore: () => {
            if (!editable() || state.phase === 'validating' || !state.saved!.cover.canRestore) return;
            ++selection; release(); const cover = { action: 'restore' as const };
            emit({ cover, coverUrl: preview(state.saved!, cover), error: null });
        },
        clear: () => {
            if (!editable() || state.phase === 'validating') return;
            ++selection; release(); emit({ cover: { action: 'clear' }, coverUrl: null, error: null });
        },
        save: (): Promise<SongMetadataEditorData | null> => {
            if (saving) return saving;
            if (!editable() || state.phase === 'validating' || state.needsReload) return Promise.resolve(null);
            const saved = state.saved!, cover = state.cover;
            if (cover.action === 'restore' && !saved.cover.canRestore) { emit({ error: new MetadataEditorError('没有可还原的海报', 'validation') }); return Promise.resolve(null); }
            const data: SongMetadataSave = { expectedVersion: saved.cover.version, patch: metadataDirtyPatch(state.form, saved.song), cover };
            request?.abort(); request = new AbortController();
            const signal = request.signal, version = ++sequence;
            emit({ phase: 'saving', error: null });
            saving = Promise.resolve().then(async () => {
                try {
                    const result = validateMetadataEditorData(await deps.save(id, data, signal), id);
                    if (!current(version, signal)) return null;
                    if (result.cover.version <= saved.cover.version) throw new MetadataEditorError('保存版本无效，请重新加载', 'contract');
                    release();
                    emit({ phase: 'ready', saved: result, form: metadataForm(result.song), cover: { action: 'keep' },
                        coverUrl: deps.resolveUrl(result.cover.url) || null, error: null, needsReload: false });
                    deps.publish(result, context);
                    return result;
                } catch (error) {
                    if (current(version, signal)) {
                        const failure = toMetadataEditorError(error);
                        emit({ phase: 'ready', error: failure, needsReload: ['conflict', 'network', 'server', 'contract'].includes(failure.kind) });
                    }
                    return null;
                } finally { if (version === sequence) saving = null; }
            });
            return saving;
        },
        cancel: (): boolean => {
            if (saving) return false; // Save is in flight; UI disables cancel/backdrop/escape.
            controller.dispose(); return true;
        },
        dispose: () => {
            ++sequence; ++selection; request?.abort(); saving = null; release();
            emit({ phase: 'closed', saved: null, cover: { action: 'keep' }, coverUrl: null, error: null, needsReload: false, form: metadataForm({}) });
        },
    };
    return controller;
}
export type SongMetadataEditor = ReturnType<typeof createSongMetadataEditor>;
