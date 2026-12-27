import React, { useEffect, useId, useMemo, useRef } from 'react';
import type { Song } from '../types';
import { useToast } from '../contexts/ToastContext';
import { useSongMetadataEditor } from '../hooks/useSongMetadataEditor';
import { MetadataEditorDialog } from './metadata/MetadataEditorDialog';
import { createMetadataDialogActions } from './metadata/metadataDialogActions';

interface MetadataEditModalProps { song: Song; onClose: () => void; }

export const MetadataEditModal: React.FC<MetadataEditModalProps> = ({ song, onClose }) => {
    const editor = useSongMetadataEditor(song);
    const { showToast } = useToast();
    const current = useRef({ editor, onClose, showToast });
    current.current = { editor, onClose, showToast };
    const actions = useMemo(() => createMetadataDialogActions({
        canSave: () => current.current.editor.canSave,
        save: () => current.current.editor.save(),
        cancel: () => current.current.editor.cancel(),
    }, () => current.current.onClose(), () => current.current.showToast('元数据更新成功', 'success')), []);
    const dialogRef = useRef<HTMLDivElement>(null);
    const closeRef = useRef<HTMLButtonElement>(null);
    const formId = useId();
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        closeRef.current?.focus();
        return () => { if (previous?.isConnected) previous.focus(); };
    }, []);
    return <MetadataEditorDialog editor={editor} songId={String(song.song_id || song.id)} formId={formId} dialogRef={dialogRef} closeRef={closeRef} onClose={actions.close} onSubmit={actions.submit} />;
};
