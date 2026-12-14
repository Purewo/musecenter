import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { apiClient } from '../utils/apiClient';
import { lyricsState } from '../utils/lyricsState';
import { createManualLyricsEditor } from '../utils/manualLyricsEditor';
import { useAccountSession } from '../hooks/useAccountSession';
import { accountSession } from '../utils/accountSession';
function useController() {
    const auth = useAccountSession();
    const [adminGeneration, setAdminGeneration] = useState<number | null>(null);
    useEffect(() => {
        let active = true;
        if (auth.status === 'ready') void apiClient.getMe().then(data => {
            if (active && accountSession.isCurrent(auth) && data.user.role === 'admin') setAdminGeneration(auth.generation);
        }).catch(() => {});
        return () => { active = false; };
    }, [auth.status, auth.generation]);
    const canEdit = auth.status === 'ready' && adminGeneration === auth.generation;
    const permission = useRef(canEdit); permission.current = canEdit;
    const editor = useMemo(() => createManualLyricsEditor({
        canEdit: () => permission.current && accountSession.getSnapshot().generation === auth.generation,
        session: () => `${accountSession.getSnapshot().generation}:${lyricsState.session()}`,
        upload: apiClient.uploadSongLyrics,
    }), [auth.generation]);
    const state = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
    useEffect(() => () => editor.close(), [editor]);
    return { ...state, canEdit, open: editor.open, close: editor.close, setText: editor.setText, selectFile: editor.selectFile, save: editor.save };
}
const Context = createContext<ReturnType<typeof useController> | null>(null);
export function ManualLyricsProvider({ children }: { children: React.ReactNode }) {
    const value = useController();
    return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useManualLyrics() {
    const value = useContext(Context);
    if (!value) throw new Error('ManualLyricsProvider required');
    return value;
}
