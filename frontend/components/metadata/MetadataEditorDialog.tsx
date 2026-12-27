import React from 'react';
import { X, Save, Loader2, Music, User, Disc, Tag, Calendar, ListOrdered, RotateCcw } from 'lucide-react';
import type { useSongMetadataEditor } from '../../hooks/useSongMetadataEditor';
import type { MetadataForm } from '../../utils/metadataEditor';
import { MetadataCoverEditor } from './MetadataCoverEditor';
import { MetadataScrapeSection } from './MetadataScrapeSection';

export interface MetadataEditorDialogProps {
    editor: ReturnType<typeof useSongMetadataEditor>;
    songId?: string;
    formId: string;
    dialogRef: React.Ref<HTMLDivElement>;
    closeRef: React.Ref<HTMLButtonElement>;
    onClose: () => void;
    onSubmit: () => Promise<void>;
}

const fields = [
    { name: 'title', label: '标题 (Title)', icon: Music },
    { name: 'artist', label: '艺术家 (Artist)', icon: User },
    { name: 'album', label: '专辑 (Album)', icon: Disc },
    { name: 'genre', label: '流派 (Genre)', icon: Tag },
    { name: 'year', label: '年份 (Year)', icon: Calendar },
    { name: 'trackNumber', label: '音轨号 (Track No.)', icon: ListOrdered },
] as const;

export const MetadataEditorDialog: React.FC<MetadataEditorDialogProps> = ({ editor, songId, formId, dialogRef, closeRef, onClose, onSubmit }) => {
    const disabled = editor.busy || !editor.saved || editor.phase === 'error';
    const field = ({ name, label, icon: Icon }: typeof fields[number]) => <div key={name} className="min-w-0">
        <label htmlFor={`${formId}-${name}`} className="text-xs font-bold text-slate-500 mb-1.5 flex items-center gap-1"><Icon size={12} aria-hidden="true" />{label}</label>
        <input id={`${formId}-${name}`} name={name} type={name === 'year' || name === 'trackNumber' ? 'number' : 'text'} value={editor.form[name]} disabled={disabled} required={name === 'title'} onChange={event => editor.setField(name as keyof MetadataForm, event.target.value)} className="w-full min-w-0 min-h-11 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed" />
    </div>;
    return <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5">
        <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
        <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={`${formId}-title`} aria-busy={editor.busy} onKeyDown={event => {
            if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
            if (event.key === 'Tab') {
                const nodes = (event.currentTarget as HTMLDivElement).querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([hidden])');
                const first = nodes[0], last = nodes[nodes.length - 1];
                if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
            }
        }} className="relative bg-white rounded-[28px] shadow-[0_24px_80px_-24px_rgba(15,23,42,0.45)] w-full max-w-xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] flex flex-col overflow-hidden">
            <header className="flex shrink-0 items-center justify-between px-5 sm:px-6 py-3 border-b border-slate-100">
                <h2 id={`${formId}-title`} className="text-lg font-bold text-slate-800 flex items-center gap-2"><Tag size={18} className="text-blue-500" />编辑元数据</h2>
                <button ref={closeRef} type="button" aria-label="关闭元数据编辑" disabled={editor.isSaving} onClick={onClose} className="min-w-11 min-h-11 grid place-items-center text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 focus-visible:outline-blue-500 disabled:opacity-40"><X size={20} /></button>
            </header>
            <form id={formId} onSubmit={event => { event.preventDefault(); void onSubmit(); }} className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar p-5 sm:p-6 space-y-5">
                <MetadataCoverEditor {...editor.coverProps} disabled={disabled} />
                {songId && (
                    <MetadataScrapeSection
                        songId={songId}
                        currentValues={{
                            title: editor.form.title,
                            artist: editor.form.artist,
                            album: editor.form.album,
                            year: editor.form.year,
                        }}
                        disabled={disabled}
                        onApplied={() => { void (editor.syncAfterExternalEdit ? editor.syncAfterExternalEdit() : editor.reload()); }}
                    />
                )}
                {editor.isLoading && <div role="status" className="text-xs text-blue-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" />加载中</div>}
                {editor.error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-xs text-rose-500">
                    <span>{editor.error.message}</span>
                    {editor.session.status === 'ready' && <button type="button" disabled={editor.busy} onClick={() => { void editor.reload(); }} className="min-h-11 px-3 rounded-xl text-blue-600 hover:bg-blue-50 disabled:opacity-40 flex items-center gap-1"><RotateCcw size={13} />{editor.needsReload ? '重新加载' : '重试'}</button>}
                </div>}
                <section className="space-y-3"><h3 className="text-xs font-bold text-slate-400">基本信息</h3><div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{fields.slice(0, 4).map(field)}</div></section>
                <section className="space-y-3 pt-4 border-t border-slate-100"><h3 className="text-xs font-bold text-slate-400">高级信息</h3><div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{fields.slice(4).map(field)}</div></section>
            </form>
            <footer className="shrink-0 px-5 sm:px-6 py-4 border-t border-slate-100 flex justify-end gap-3 bg-white">
                <button type="button" disabled={editor.isSaving} onClick={onClose} className="min-h-11 px-4 text-slate-500 hover:bg-slate-100 rounded-xl text-sm font-bold focus-visible:outline-blue-500 disabled:opacity-40">取消</button>
                <button form={formId} type="submit" disabled={!editor.canSave} className="min-h-11 px-6 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold shadow-sm transition-colors flex items-center gap-2 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 disabled:opacity-50">{editor.isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}保存</button>
            </footer>
        </div>
    </div>;
};
