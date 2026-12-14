import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    AlertCircle,
    AlertTriangle,
    CheckCircle2,
    FileText,
    Loader2,
    Music,
    Trash2,
    Upload,
    X,
} from 'lucide-react';
import { useManualLyrics } from '../contexts/ManualLyricsContext';
import { useSongLyrics } from '../hooks/useSongLyrics';
import { resolveFileUrl } from '../utils/apiClient';
import { LazyImage } from './common/LazyImage';
import { DesktopLyricsPreview } from './desktopLyrics/DesktopLyricsPreview';
import {
    analyzeLyricsDraft,
    formatByteSize,
    getSaveActionLabel,
    resolveExistingLyricsStatus,
} from './desktopLyrics/lyricsDialogHelpers';

type EditorTab = 'edit' | 'preview';

const FOCUSABLE_SELECTOR =
    'button:not(:disabled), input:not(:disabled):not([hidden]):not([tabindex="-1"]), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export function DesktopLyricsDialog() {
    const editor = useManualLyrics();
    const visible = editor.canEdit && Boolean(editor.target) && editor.phase !== 'closed';
    const target = visible ? editor.target : null;
    const targetId = String(target?.song_id || target?.id || '');

    const existingLyrics = useSongLyrics(target);
    const existingStatus = useMemo(
        () =>
            resolveExistingLyricsStatus({
                loading: existingLyrics.loading,
                error: existingLyrics.error,
                data: existingLyrics.data,
            }),
        [existingLyrics.loading, existingLyrics.error, existingLyrics.data],
    );

    const draft = useMemo(() => analyzeLyricsDraft(editor.text), [editor.text]);

    const [activeTab, setActiveTab] = useState<EditorTab>('edit');
    const [isDragging, setIsDragging] = useState(false);

    const panelRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const dragDepthRef = useRef(0);

    const titleId = useId();
    const textareaId = useId();

    const busy = editor.phase === 'reading' || editor.phase === 'saving';
    const saved = editor.phase === 'saved';

    useEffect(() => {
        if (!visible) return;
        setActiveTab('edit');
        setIsDragging(false);
        dragDepthRef.current = 0;

        const previous = document.activeElement as HTMLElement | null;
        panelRef.current?.focus();
        return () => {
            if (previous?.isConnected) previous.focus();
        };
    }, [visible, targetId]);

    if (!visible || !target) return null;

    const coverSrc = resolveFileUrl(target.coverUrl);
    const songSubtitle = [target.title, target.artist].filter(Boolean).join(' · ');
    const saveLabel = getSaveActionLabel(editor.phase, existingStatus);
    const canClear = !busy && (editor.text.length > 0 || editor.file !== null);

    const handleFileSelect = (file?: File | null) => {
        if (!file || busy) return;
        void editor.selectFile(file);
    };

    const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        handleFileSelect(file);
        event.target.value = '';
    };

    const handleDragEnter = (event: React.DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
        if (busy) return;
        dragDepthRef.current += 1;
        setIsDragging(true);
    };

    const handleDragOver = (event: React.DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
    };

    const handleDragLeave = (event: React.DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDragging(false);
    };

    const handleDrop = (event: React.DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
        dragDepthRef.current = 0;
        setIsDragging(false);
        if (busy) return;
        const file = event.dataTransfer?.files?.[0];
        handleFileSelect(file);
    };

    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        event.stopPropagation();
        if (event.key === 'Escape' && !busy) {
            event.preventDefault();
            editor.close();
            return;
        }
        if (event.key === 'Tab') {
            const nodes = panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
            if (!nodes?.length) {
                event.preventDefault();
                return;
            }
            const first = nodes[0];
            const last = nodes[nodes.length - 1];
            if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panelRef.current)) {
                event.preventDefault();
                first.focus();
            }
        }
    };

    return createPortal(
        <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-6"
            onClick={event => event.stopPropagation()}
        >
            <div
                aria-hidden="true"
                className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
                onClick={() => {
                    if (!busy) editor.close();
                }}
            />
            <div
                ref={panelRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-busy={busy}
                onKeyDown={handleKeyDown}
                className="relative flex w-full max-w-[560px] max-h-[calc(100dvh-3rem)] flex-col overflow-hidden rounded-[28px] bg-white text-slate-800 shadow-[0_24px_80px_-24px_rgba(15,23,42,0.45)] outline-none"
            >
                <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-[14px] border border-slate-200/80 bg-slate-100 shadow-sm">
                            <LazyImage
                                src={coverSrc}
                                alt={target.title || '歌曲封面'}
                                className="h-full w-full"
                                placeholderClassName="bg-slate-100"
                                fallback={<Music size={18} aria-hidden="true" className="text-slate-400" />}
                            />
                        </div>
                        <div className="min-w-0 flex-1">
                            <h2 id={titleId} className="text-[17px] font-bold leading-snug text-slate-900">
                                补充歌词
                            </h2>
                            <p
                                className="mt-0.5 truncate text-xs text-slate-500"
                                title={songSubtitle}
                            >
                                {songSubtitle}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        aria-label="关闭补充歌词弹窗"
                        disabled={busy}
                        onClick={editor.close}
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40"
                    >
                        <X size={18} aria-hidden="true" />
                    </button>
                </header>

                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar px-6 py-5 space-y-4">
                    {saved ? (
                        <div
                            role="status"
                            className="flex flex-col items-center justify-center gap-3 rounded-[18px] border border-emerald-100 bg-emerald-50/70 px-6 py-10 text-center"
                        >
                            <div className="grid h-12 w-12 place-items-center rounded-full bg-emerald-100 text-emerald-600">
                                <CheckCircle2 size={24} aria-hidden="true" />
                            </div>
                            <div className="space-y-1">
                                <p className="text-base font-semibold text-slate-900">歌词已保存</p>
                                <p className="text-xs text-slate-500">播放器将自动刷新当前歌曲歌词。</p>
                            </div>
                        </div>
                    ) : (
                        <>
                            {existingStatus === 'has_lyrics' && (
                                <div
                                    role="note"
                                    className="flex items-start gap-2.5 rounded-[14px] border border-amber-200/80 bg-amber-50/80 px-3.5 py-2.5 text-xs leading-relaxed text-amber-800"
                                >
                                    <AlertTriangle size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-amber-600" />
                                    <span>当前歌曲已有歌词，保存后将替换现有内容。</span>
                                </div>
                            )}

                            <div>
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept=".lrc,.txt"
                                    disabled={busy}
                                    tabIndex={-1}
                                    hidden
                                    onChange={handleInputChange}
                                />
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => fileInputRef.current?.click()}
                                    onDragEnter={handleDragEnter}
                                    onDragOver={handleDragOver}
                                    onDragLeave={handleDragLeave}
                                    onDrop={handleDrop}
                                    className={`flex w-full items-center justify-between gap-4 rounded-[18px] border border-dashed px-4 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50 ${
                                        isDragging
                                            ? 'border-blue-500 bg-blue-50/80 ring-2 ring-blue-100'
                                            : 'border-slate-200 bg-slate-50/70 hover:border-blue-300 hover:bg-blue-50/40'
                                    }`}
                                >
                                    <div className="flex min-w-0 items-center gap-3">
                                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-blue-600 shadow-sm ring-1 ring-slate-200/70">
                                            <Upload size={17} aria-hidden="true" />
                                        </span>
                                        <div className="min-w-0">
                                            <p className="text-sm font-semibold text-slate-800">
                                                {isDragging ? '松开以导入歌词文件' : '拖入或选择 .lrc / .txt 文件'}
                                            </p>
                                            <p className="mt-0.5 text-xs text-slate-500">UTF-8 · 不超过 500 KiB</p>
                                        </div>
                                    </div>
                                    <span className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200/80">
                                        选择文件
                                    </span>
                                </button>
                            </div>

                            {editor.file && (
                                <div className="flex items-center justify-between gap-3 rounded-[14px] border border-slate-200/80 bg-slate-50 px-3.5 py-2.5">
                                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                        <FileText size={16} aria-hidden="true" className="shrink-0 text-blue-600" />
                                        <span
                                            className="min-w-0 truncate text-sm font-medium text-slate-800"
                                            title={editor.file.name}
                                        >
                                            {editor.file.name}
                                        </span>
                                        <span className="shrink-0 text-xs tabular-nums text-slate-400">
                                            {formatByteSize(editor.file.size)}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={busy}
                                        aria-label="移除已选文件"
                                        onClick={() => editor.setText('')}
                                        className="shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40"
                                    >
                                        移除
                                    </button>
                                </div>
                            )}

                            <div className="space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div
                                        role="tablist"
                                        aria-label="歌词编辑与预览模式"
                                        className="inline-flex items-center gap-0.5 rounded-xl bg-slate-100 p-1"
                                    >
                                        <button
                                            type="button"
                                            role="tab"
                                            aria-selected={activeTab === 'edit'}
                                            disabled={busy}
                                            onClick={() => setActiveTab('edit')}
                                            className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 ${
                                                activeTab === 'edit'
                                                    ? 'bg-white text-slate-900 shadow-sm'
                                                    : 'text-slate-500 hover:text-slate-700'
                                            }`}
                                        >
                                            编辑
                                        </button>
                                        <button
                                            type="button"
                                            role="tab"
                                            aria-selected={activeTab === 'preview'}
                                            disabled={busy}
                                            onClick={() => setActiveTab('preview')}
                                            className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 ${
                                                activeTab === 'preview'
                                                    ? 'bg-white text-slate-900 shadow-sm'
                                                    : 'text-slate-500 hover:text-slate-700'
                                            }`}
                                        >
                                            预览
                                        </button>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        {draft.hasContent && (
                                            <span
                                                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                                                    draft.exceedsLimit
                                                        ? 'bg-rose-50 text-rose-600'
                                                        : draft.mode === 'synced'
                                                            ? 'bg-blue-50 text-blue-600'
                                                            : 'bg-slate-100 text-slate-600'
                                                }`}
                                            >
                                                {draft.exceedsLimit
                                                    ? `超出限制 (${formatByteSize(draft.byteLength)})`
                                                    : draft.mode === 'synced'
                                                        ? `同步歌词 · ${draft.lineCount} 行`
                                                        : `纯文本 · ${draft.lineCount} 行`}
                                            </span>
                                        )}
                                        {canClear && (
                                            <button
                                                type="button"
                                                disabled={busy}
                                                onClick={() => editor.setText('')}
                                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40"
                                            >
                                                <Trash2 size={13} aria-hidden="true" />
                                                清空
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {activeTab === 'edit' ? (
                                    <textarea
                                        id={textareaId}
                                        aria-label="歌词内容"
                                        disabled={busy}
                                        value={editor.text}
                                        onChange={event => editor.setText(event.target.value)}
                                        rows={9}
                                        placeholder="[00:00.00] 在此粘贴或编辑歌词…"
                                        className="block h-[220px] w-full resize-none rounded-[18px] border border-slate-200/90 bg-slate-50/60 px-4 py-3.5 font-mono text-sm leading-relaxed text-slate-800 placeholder:text-slate-400 transition-colors focus:border-blue-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60 custom-scrollbar"
                                    />
                                ) : (
                                    <DesktopLyricsPreview summary={draft} rawText={editor.text} />
                                )}
                            </div>

                            {editor.error && (
                                <div
                                    role="alert"
                                    className="flex items-start gap-2 rounded-[14px] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs leading-relaxed text-rose-700 break-words"
                                >
                                    <AlertCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-rose-500" />
                                    <span className="min-w-0 flex-1">{editor.error}</span>
                                </div>
                            )}
                        </>
                    )}
                </div>

                <footer className="flex shrink-0 items-center justify-end gap-2.5 border-t border-slate-100 bg-white px-6 py-4">
                    {saved ? (
                        <button
                            type="button"
                            onClick={editor.close}
                            className="min-h-10 rounded-full bg-blue-600 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
                        >
                            完成
                        </button>
                    ) : (
                        <>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={editor.close}
                                className="min-h-10 rounded-full bg-slate-100 px-5 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:opacity-40"
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                disabled={busy || !draft.hasContent}
                                onClick={() => void editor.save(true)}
                                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-blue-600 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                                {busy && <Loader2 size={15} aria-hidden="true" className="animate-spin" />}
                                {saveLabel}
                            </button>
                        </>
                    )}
                </footer>
            </div>
        </div>,
        document.body,
    );
}
