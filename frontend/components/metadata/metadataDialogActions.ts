import type { SongMetadataEditorData } from '../../types';

export function createMetadataDialogActions(editor: {
    canSave: () => boolean;
    save: () => Promise<SongMetadataEditorData | null>;
    cancel: () => boolean;
}, onClose: () => void, onSaved: () => void) {
    // One UI submission, in addition to the controller's shared in-flight lock.
    let submitting = false;
    const close = () => { if (editor.cancel()) onClose(); };
    return { close, submit: async () => {
        if (submitting || !editor.canSave()) return;
        submitting = true;
        try {
            const saved = await editor.save();
            if (saved) { onSaved(); close(); }
        } finally { submitting = false; }
    } };
}
