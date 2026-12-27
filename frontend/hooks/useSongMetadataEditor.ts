import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { Song } from '../types';
import { createSongMetadataEditor } from '../utils/songMetadataEditor';
import { songMetadataUpdates } from '../utils/songMetadataUpdates';
import { useAccountSession } from './useAccountSession';
import { MetadataEditorError, metadataForm } from '../utils/metadataEditor';

/** One hook per OPEN dialog. Unmount on close; key the dialog by account+song.
 * MetadataCoverEditor is controlled by coverProps; layout stays with its owner. */
export function useSongMetadataEditor(song: Song) {
    const auth = useAccountSession();
    const context = songMetadataUpdates.getContext();
    const mountedContext = useRef(context);
    const sameContext = context === mountedContext.current;
    const editor = useMemo(() => createSongMetadataEditor(song), [song.song_id || song.id, context, auth.generation]);
    const state = useSyncExternalStore(editor.subscribe, editor.getSnapshot, editor.getSnapshot);
    useEffect(() => {
        if (auth.status === 'ready' && sameContext) void editor.load();
        return () => editor.dispose();
    }, [editor, auth.status, sameContext]);
    const busy = !sameContext || auth.status !== 'ready' || ['idle', 'loading', 'validating', 'saving'].includes(state.phase);
    const error = !sameContext ? new MetadataEditorError('账号已切换，请重新打开', 'auth') : auth.status === 'not_authenticated' ? new MetadataEditorError('请先登录', 'auth') :
        auth.status === 'error' ? new MetadataEditorError('无法验证账号，请重试', 'network') : state.error;
    return { ...state, ...(sameContext && auth.status === 'ready' ? {} : { form: metadataForm({}), saved: null, coverUrl: null }),
        error, busy, isLoading: sameContext && (auth.status === 'loading' || (auth.status === 'ready' && ['idle', 'loading'].includes(state.phase))), isValidating: state.phase === 'validating',
        isSaving: state.phase === 'saving', canSave: sameContext && auth.status === 'ready' && state.phase === 'ready' && !!state.saved && !state.needsReload, editor,
        setField: editor.setField, upload: editor.upload, restore: editor.restore, clear: editor.clear,
        save: editor.save, cancel: editor.cancel,
        reload: () => sameContext && auth.status === 'ready' ? editor.load(true) : Promise.resolve(),
        syncAfterExternalEdit: () => sameContext && auth.status === 'ready' ? editor.load(false, true) : Promise.resolve(),
        coverProps: {
            coverUrl: sameContext && auth.status === 'ready' ? state.coverUrl : null,
            canRestore: sameContext && auth.status === 'ready' && !!state.saved?.cover.canRestore,
            busy,
            onUpload: async (file: File): Promise<void> => { await editor.upload(file); },
            onRestore: editor.restore, onClear: editor.clear,
        },
        session: auth,
    };
}
