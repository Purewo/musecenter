import React, { useEffect, useId, useRef } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';

export interface McpConfirmDialogProps {
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel?: string;
    isDanger?: boolean;
    isSubmitting?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

/**
 * High-priority confirmation layer (z-[160]) rendered above SettingsModal (z-[150]).
 * Avoids common/ConfirmModal (z-[100]) being hidden behind SettingsModal.
 */
export const McpConfirmDialog: React.FC<McpConfirmDialogProps> = ({
    isOpen,
    title,
    message,
    confirmLabel,
    cancelLabel = '取消',
    isDanger = false,
    isSubmitting = false,
    onConfirm,
    onCancel,
}) => {
    const titleId = useId();
    const descId = useId();
    const cancelRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!isOpen) return;
        cancelRef.current?.focus();
    }, [isOpen]);

    if (!isOpen) return null;

    return (
        <div
            className="fixed inset-0 z-[160] flex items-center justify-center p-4"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descId}
        >
            <div
                className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px]"
                onClick={() => {
                    if (!isSubmitting) onCancel();
                }}
            />
            <div className="relative w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-100">
                <div className="flex items-start gap-3">
                    <div
                        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                            isDanger ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600'
                        }`}
                    >
                        <AlertTriangle size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                        <h3 id={titleId} className="text-sm font-bold text-slate-800 break-words">
                            {title}
                        </h3>
                        <p id={descId} className="mt-1.5 text-xs leading-relaxed text-slate-500">
                            {message}
                        </p>
                    </div>
                </div>
                <div className="mt-5 flex items-center justify-end gap-2.5">
                    <button
                        ref={cancelRef}
                        type="button"
                        disabled={isSubmitting}
                        onClick={onCancel}
                        className="min-h-11 sm:min-h-9 px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
                    >
                        {cancelLabel}
                    </button>
                    <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={onConfirm}
                        className={`min-h-11 sm:min-h-9 px-4 py-2 rounded-xl text-xs font-semibold text-white transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-50 ${
                            isDanger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-blue-600 hover:bg-blue-700'
                        }`}
                    >
                        {isSubmitting ? <Loader2 size={14} className="animate-spin" /> : null}
                        {confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    );
};
