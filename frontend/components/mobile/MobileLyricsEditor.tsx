import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, FileText, Loader2, Music, Trash2, Upload, X } from 'lucide-react';
import { useManualLyrics } from '../../contexts/ManualLyricsContext';
import { useSongLyrics } from '../../hooks/useSongLyrics';
import { resolveFileUrl } from '../../utils/apiClient';
import { generateCoverStyle } from '../../utils/generativeArt';
import {
    analyzeLyricsDraft,
    formatLyricsByteSize,
    formatLyricTimestamp,
    resolveExistingLyricsStatus,
} from './mobileLyricsHelpers';

type EditorTab = 'edit' | 'preview';

export function MobileLyricsEditor() {
    const editor = useManualLyrics();
    const visible = editor.canEdit && !!editor.target && editor.phase !== 'closed';
    const reader = useSongLyrics(visible ? editor.target : null);
    const [activeTab, setActiveTab] = useState<EditorTab>('edit');
    const [isDragging, setIsDragging] = useState(false);
    const [coverFailed, setCoverFailed] = useState(false);

    const panelRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        setActiveTab('edit');
        setIsDragging(false);
        setCoverFailed(false);
    }, [editor.target]);

    useEffect(() => {
        if (!visible) return;
        const previous = document.activeElement as HTMLElement | null;
        panelRef.current?.focus();
        return () => {
            if (previous?.isConnected) previous.focus();
        };
    }, [visible]);

    const draft = useMemo(() => analyzeLyricsDraft(editor.text), [editor.text]);
    const existingStatus = useMemo(() => resolveExistingLyricsStatus(reader), [reader]);
    const fallbackCoverStyle = useMemo(
        () => (editor.target ? generateCoverStyle(editor.target.id, editor.target.title) : undefined),
        [editor.target],
    );

    if (!visible || !editor.target) return null;

    const target = editor.target;
    const busy = editor.phase === 'reading' || editor.phase === 'saving';
    const saved = editor.phase === 'saved';
    const isReplacing = existingStatus === 'existing';
    const coverSrc = target.coverState !== 'cleared' ? resolveFileUrl(target.coverUrl) : '';
    const hasDraftOrFile = editor.text.length > 0 || !!editor.file;
    const saveDisabled = busy || !draft.hasContent || draft.overLimit;

    const primaryLabel =
        editor.phase === 'reading'
            ? '读取中…'
            : editor.phase === 'saving'
              ? '保存中…'
              : isReplacing
                ? '替换并保存'
                : '保存';

    const handleClose = () => {
        if (!busy) editor.close();
    };

    const handleClear = () => {
        if (busy) return;
        editor.setText('');
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const handleEditFileText = () => {
        setActiveTab('edit');
        textareaRef.current?.focus();
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.currentTarget.files?.[0];
        if (file) void editor.selectFile(file);
        e.currentTarget.value = '';
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
        if (busy) return;
        const file = e.dataTransfer?.files?.[0];
        if (file) void editor.selectFile(file);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        e.stopPropagation();
        if (e.key === 'Escape' && !busy) {
            e.preventDefault();
            editor.close();
            return;
        }
        if (e.key === 'Tab') {
            const items = panelRef.current?.querySelectorAll<HTMLElement>(
                'button:not(:disabled), textarea:not(:disabled), input:not(:disabled):not([type="file"])',
            );
            if (!items?.length) {
                e.preventDefault();
                return;
            }
            const first = items[0];
            const last = items[items.length - 1];
            if (e.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && (document.activeElement === last || document.activeElement === panelRef.current)) {
                e.preventDefault();
                first.focus();
            }
        }
    };

    return createPortal(
        <div
            className="fixed inset-0 z-[400] bg-slate-900/50 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
            onClick={e => {
                e.stopPropagation();
                if (e.target === e.currentTarget) handleClose();
            }}
        >
            <div
                ref={panelRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-labelledby="mobile-lyrics-title"
                aria-busy={busy}
                onKeyDown={handleKeyDown}
                onClick={e => e.stopPropagation()}
                className="w-full sm:max-w-[560px] max-h-[92dvh] rounded-t-[28px] sm:rounded-[28px] bg-white text-slate-800 shadow-[0_24px_80px_-24px_rgba(15,23,42,0.35)] border border-slate-200/80 flex flex-col overflow-hidden outline-none"
            >
                <div aria-hidden="true" className="sm:hidden shrink-0 pt-2.5 pb-1 flex justify-center">
                    <span className="h-1 w-10 rounded-full bg-slate-200" />
                </div>

                <header className="shrink-0 flex items-center gap-3 px-5 pt-2.5 sm:pt-5 pb-3.5 border-b border-slate-100">
                    <div
                        className="h-11 w-11 shrink-0 rounded-xl overflow-hidden border border-slate-200/80 bg-slate-100 flex items-center justify-center"
                        style={!coverSrc || coverFailed ? fallbackCoverStyle : undefined}
                    >
                        {coverSrc && !coverFailed ? (
                            <img
                                src={coverSrc}
                                alt=""
                                className="h-full w-full object-cover"
                                onError={() => setCoverFailed(true)}
                            />
                        ) : (
                            <Music size={18} className="text-white/90" aria-hidden="true" />
                        )}
                    </div>

                    <div className="min-w-0 flex-1">
                        <h2 id="mobile-lyrics-title" className="text-base font-bold text-slate-900 leading-tight">
                            补充歌词
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500 truncate">
                            <span className="font-medium text-slate-700">{target.title}</span>
                            {target.artist ? ` · ${target.artist}` : ''}
                        </p>
                    </div>

                    <button
                        type="button"
                        aria-label="关闭补充歌词"
                        disabled={busy}
                        onClick={handleClose}
                        className="min-w-11 min-h-11 shrink-0 inline-flex items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:bg-slate-200/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40"
                    >
                        <X size={20} aria-hidden="true" />
                    </button>
                </header>

                <div
                    className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar px-5 py-4 space-y-4"
                    style={{ touchAction: 'pan-y' }}
                >
                    {saved ? (
                        <div
                            role="status"
                            className="py-10 px-4 flex flex-col items-center text-center space-y-2.5"
                        >
                            <div className="h-12 w-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                                <CheckCircle2 size={26} aria-hidden="true" />
                            </div>
                            <p className="text-base font-bold text-slate-900">歌词已保存</p>
                            <p className="text-sm text-slate-500">播放器已收到刷新通知。</p>
                        </div>
                    ) : (
                        <>
                            {isReplacing && (
                                <p
                                    role="note"
                                    className="rounded-2xl border border-amber-200/80 bg-amber-50 px-3.5 py-2.5 text-xs leading-5 text-amber-800"
                                >
                                    当前歌曲已有歌词，保存后将替换现有内容。
                                </p>
                            )}

                            <div
                                onDragEnter={e => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (!busy) setIsDragging(true);
                                }}
                                onDragOver={e => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (!busy) setIsDragging(true);
                                }}
                                onDragLeave={e => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setIsDragging(false);
                                }}
                                onDrop={handleDrop}
                                className={`rounded-[18px] border border-dashed transition-colors ${
                                    isDragging
                                        ? 'border-blue-500 bg-blue-50/70'
                                        : 'border-slate-300 bg-slate-50/80 hover:border-blue-400 hover:bg-blue-50/30'
                                }`}
                            >
                                <input
                                    ref={fileInputRef}
                                    id="mobile-lyrics-file"
                                    type="file"
                                    accept=".lrc,.txt"
                                    disabled={busy}
                                    className="sr-only"
                                    onChange={handleFileChange}
                                />
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => fileInputRef.current?.click()}
                                    className="w-full min-h-[76px] px-4 py-3.5 flex items-center justify-center gap-3 text-left rounded-[18px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"
                                >
                                    <span className="h-9 w-9 shrink-0 rounded-xl bg-white border border-slate-200/80 text-blue-600 flex items-center justify-center shadow-sm">
                                        <Upload size={17} aria-hidden="true" />
                                    </span>
                                    <span className="min-w-0">
                                        <span className="block text-sm font-semibold text-slate-800">
                                            拖入或选择 .lrc / .txt 文件
                                        </span>
                                        <span className="block text-xs text-slate-500 mt-0.5">
                                            UTF-8 编码，不超过 500 KiB
                                        </span>
                                    </span>
                                </button>
                            </div>

                            {editor.file && (
                                <div className="rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 flex items-center justify-between gap-2.5 shadow-sm">
                                    <div className="min-w-0 flex items-center gap-2.5">
                                        <FileText size={16} className="shrink-0 text-blue-600" aria-hidden="true" />
                                        <div className="min-w-0">
                                            <p className="text-sm font-medium text-slate-800 truncate">
                                                {editor.file.name}
                                            </p>
                                            <p className="text-xs text-slate-400">
                                                {formatLyricsByteSize(editor.file.size)}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="shrink-0 flex items-center gap-1">
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={handleEditFileText}
                                            className="min-h-9 px-2.5 rounded-xl text-xs font-semibold text-blue-600 hover:bg-blue-50 active:bg-blue-100/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40"
                                        >
                                            编辑
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={handleClear}
                                            className="min-h-9 px-2.5 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-rose-600 active:bg-slate-200/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40"
                                        >
                                            移除
                                        </button>
                                    </div>
                                </div>
                            )}

                            <section className="space-y-2.5">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div
                                        role="tablist"
                                        aria-label="歌词模式切换"
                                        className="inline-flex rounded-xl bg-slate-100 p-1"
                                    >
                                        <button
                                            type="button"
                                            role="tab"
                                            id="mobile-lyrics-tab-edit"
                                            aria-selected={activeTab === 'edit'}
                                            aria-controls="mobile-lyrics-panel-edit"
                                            disabled={busy}
                                            onClick={() => setActiveTab('edit')}
                                            className={`min-h-8 px-3 rounded-lg text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                                                activeTab === 'edit'
                                                    ? 'bg-white text-slate-900 shadow-sm'
                                                    : 'text-slate-500 hover:text-slate-800'
                                            }`}
                                        >
                                            编辑
                                        </button>
                                        <button
                                            type="button"
                                            role="tab"
                                            id="mobile-lyrics-tab-preview"
                                            aria-selected={activeTab === 'preview'}
                                            aria-controls="mobile-lyrics-panel-preview"
                                            disabled={busy}
                                            onClick={() => setActiveTab('preview')}
                                            className={`min-h-8 px-3 rounded-lg text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                                                activeTab === 'preview'
                                                    ? 'bg-white text-slate-900 shadow-sm'
                                                    : 'text-slate-500 hover:text-slate-800'
                                            }`}
                                        >
                                            预览
                                        </button>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        {draft.mode === 'lrc' && (
                                            <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700">
                                                同步歌词 · {draft.lineCount} 句
                                            </span>
                                        )}
                                        {draft.mode === 'plain' && (
                                            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                                                纯文本 · {draft.lineCount} 行
                                            </span>
                                        )}
                                        {hasDraftOrFile && (
                                            <button
                                                type="button"
                                                disabled={busy}
                                                onClick={handleClear}
                                                className="min-h-8 px-2 rounded-lg text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-rose-600 inline-flex items-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40"
                                            >
                                                <Trash2 size={13} aria-hidden="true" />
                                                清空
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {activeTab === 'edit' ? (
                                    <div
                                        id="mobile-lyrics-panel-edit"
                                        role="tabpanel"
                                        aria-labelledby="mobile-lyrics-tab-edit"
                                    >
                                        <textarea
                                            ref={textareaRef}
                                            id="mobile-lyrics-text"
                                            aria-label="歌词内容"
                                            value={editor.text}
                                            disabled={busy}
                                            onChange={e => editor.setText(e.target.value)}
                                            placeholder="[00:00.00] 粘贴或输入歌词"
                                            className="w-full min-h-[168px] max-h-[38dvh] rounded-[18px] border border-slate-200 bg-slate-50 px-4 py-3 text-base leading-6 text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-colors resize-y disabled:opacity-50"
                                        />
                                        {draft.overLimit && (
                                            <p role="alert" className="mt-1.5 text-xs text-rose-600">
                                                内容超出 500 KiB 限制（当前 {formatLyricsByteSize(draft.bytes)}）。
                                            </p>
                                        )}
                                    </div>
                                ) : (
                                    <div
                                        id="mobile-lyrics-panel-preview"
                                        role="tabpanel"
                                        aria-labelledby="mobile-lyrics-tab-preview"
                                        className="min-h-[168px] max-h-[38dvh] overflow-y-auto overscroll-contain custom-scrollbar rounded-[18px] border border-slate-200 bg-slate-50 p-4"
                                    >
                                        {draft.mode === 'empty' ? (
                                            <p className="py-10 text-center text-sm text-slate-400">暂无歌词可预览</p>
                                        ) : draft.mode === 'lrc' ? (
                                            <ul className="space-y-2">
                                                {draft.lines.map((line, index) => (
                                                    <li
                                                        key={`${line.time}-${index}`}
                                                        className="flex items-start gap-3 text-sm leading-6"
                                                    >
                                                        <span className="shrink-0 rounded-md bg-white border border-slate-200/80 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                                                            {formatLyricTimestamp(line.time)}
                                                        </span>
                                                        <span className="min-w-0 break-words text-slate-800">
                                                            {line.text || '…'}
                                                        </span>
                                                    </li>
                                                ))}
                                            </ul>
                                        ) : (
                                            <div className="space-y-2.5">
                                                <p className="text-xs text-slate-500">纯文本歌词，静态展示</p>
                                                <div className="space-y-1.5 text-sm leading-6 text-slate-800 whitespace-pre-wrap break-words">
                                                    {draft.plainLines.map((line, index) => (
                                                        <p key={index}>{line}</p>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </section>

                            {editor.error && (
                                <p
                                    role="alert"
                                    className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs leading-5 text-rose-700 break-words"
                                >
                                    {editor.error}
                                </p>
                            )}
                        </>
                    )}
                </div>

                <footer
                    className="shrink-0 border-t border-slate-100 bg-white px-5 pt-3 flex items-center gap-3"
                    style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}
                    aria-busy={busy}
                >
                    {saved ? (
                        <button
                            type="button"
                            onClick={handleClose}
                            className="w-full min-h-12 rounded-2xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-sm font-semibold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
                        >
                            完成
                        </button>
                    ) : (
                        <>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={handleClose}
                                className="flex-1 min-h-12 rounded-2xl bg-slate-100 hover:bg-slate-200/80 active:bg-slate-200 text-slate-700 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40"
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                disabled={saveDisabled}
                                onClick={() => {
                                    void editor.save(true);
                                }}
                                className="flex-1 min-h-12 rounded-2xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-sm font-semibold shadow-sm transition-colors inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:opacity-40"
                            >
                                {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                                {primaryLabel}
                            </button>
                        </>
                    )}
                </footer>
            </div>
        </div>,
        document.body,
    );
}
