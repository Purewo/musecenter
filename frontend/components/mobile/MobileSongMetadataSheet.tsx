import React, { useRef, useState } from 'react';
import { Loader2, RefreshCw, RotateCcw, Sparkles, Trash2, Upload, X } from 'lucide-react';
import type { Song } from '../../types';
import { useSongMetadataEditor } from '../../hooks/useSongMetadataEditor';
import { MobileScrapeConfirmSheet } from './MobileScrapeConfirmSheet';

interface MobileSongMetadataSheetProps {
    song: Song;
    canScrape: boolean;
    onClose: () => void;
    onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const MobileSongMetadataSheet: React.FC<MobileSongMetadataSheetProps> = ({
    song,
    canScrape,
    onClose,
    onToast,
}) => {
    const editor = useSongMetadataEditor(song);
    const [scrapeOpen, setScrapeOpen] = useState(false);
    const [coverError, setCoverError] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        const saved = await editor.save();
        if (saved) {
            onToast?.('歌曲资料已保存', 'success');
            onClose();
        }
    };

    const handleCoverFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setCoverError(null);
        try {
            await editor.coverProps.onUpload(file);
        } catch (err: any) {
            setCoverError(err?.message || '封面校验或上传失败');
        }
    };

    return (
        <>
            <div
                className="fixed inset-0 z-[245] flex items-end justify-center bg-black/55 backdrop-blur-sm"
                onPointerDown={e => e.stopPropagation()}
                onClick={onClose}
            >
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="编辑音乐资料"
                    data-testid="mobile-song-metadata-sheet"
                    className="w-full max-w-lg rounded-t-[28px] bg-white text-slate-900 shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
                    onClick={e => e.stopPropagation()}
                >
                    <div className="flex justify-center pt-3 pb-1">
                        <div className="w-10 h-1 rounded-full bg-slate-200" />
                    </div>

                    <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
                        <h2 className="text-base font-black text-slate-800">编辑音乐资料</h2>
                        <button
                            type="button"
                            aria-label="关闭音乐资料编辑"
                            onClick={onClose}
                            className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-slate-400 active:bg-slate-100"
                        >
                            <X size={20} />
                        </button>
                    </div>

                    <form onSubmit={handleSave} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                        {canScrape && (
                            <div className="rounded-2xl bg-blue-50 border border-blue-100 p-3.5 flex items-center justify-between gap-3">
                                <div>
                                    <div className="text-xs font-bold text-blue-800">智能匹配</div>
                                    <div className="text-[11px] text-blue-600/80">自动检索候选元数据、封面与歌词，确认后再写入</div>
                                </div>
                                <button
                                    type="button"
                                    data-testid="metadata-open-scrape-btn"
                                    onClick={() => setScrapeOpen(true)}
                                    className="min-h-10 px-3.5 rounded-xl bg-blue-600 text-white text-xs font-bold shrink-0 inline-flex items-center gap-1"
                                >
                                    <Sparkles size={14} /> 智能匹配
                                </button>
                            </div>
                        )}

                        {editor.error && (
                            <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-600 flex items-center justify-between gap-2">
                                <span>{editor.error.message}</span>
                                {editor.needsReload && (
                                    <button
                                        type="button"
                                        onClick={() => { void editor.reload(); }}
                                        className="px-2.5 py-1 rounded-lg bg-white text-rose-600 font-bold inline-flex items-center gap-1 shrink-0"
                                    >
                                        <RefreshCw size={12} /> 重新加载
                                    </button>
                                )}
                            </div>
                        )}

                        {editor.isLoading ? (
                            <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
                                <Loader2 size={18} className="animate-spin" /> 读取歌曲资料中...
                            </div>
                        ) : (
                            <>
                                {/* Cover Section */}
                                <div className="flex items-center gap-4">
                                    <div className="w-20 h-20 rounded-2xl bg-slate-100 overflow-hidden border border-slate-200 shrink-0">
                                        {editor.coverProps.coverUrl ? (
                                            <img src={editor.coverProps.coverUrl} alt="" className="w-full h-full object-cover" />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">无封面</div>
                                        )}
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        <input
                                            ref={fileInputRef}
                                            type="file"
                                            accept="image/png,image/jpeg,image/webp"
                                            className="hidden"
                                            onChange={handleCoverFile}
                                        />
                                        <button
                                            type="button"
                                            disabled={editor.busy}
                                            onClick={() => fileInputRef.current?.click()}
                                            className="min-h-10 px-3 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                                        >
                                            <Upload size={14} /> 更换封面
                                        </button>
                                        {editor.coverProps.canRestore && (
                                            <button
                                                type="button"
                                                disabled={editor.busy}
                                                onClick={() => editor.coverProps.onRestore()}
                                                className="min-h-10 px-3 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                                            >
                                                <RotateCcw size={14} /> 恢复原图
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            disabled={editor.busy}
                                            onClick={() => editor.coverProps.onClear()}
                                            className="min-h-10 px-3 rounded-xl bg-rose-50 text-rose-600 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                                        >
                                            <Trash2 size={14} /> 清除
                                        </button>
                                    </div>
                                </div>
                                {coverError && <p role="alert" className="text-xs text-rose-600">{coverError}</p>}

                                {/* Metadata Fields */}
                                <div className="space-y-3">
                                    <div>
                                        <label htmlFor="mobile-meta-title" className="block text-xs font-bold text-slate-600 mb-1">歌曲名</label>
                                        <input
                                            id="mobile-meta-title"
                                            type="text"
                                            value={editor.form.title}
                                            onChange={e => editor.setField('title', e.target.value)}
                                            className="w-full min-h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="mobile-meta-artist" className="block text-xs font-bold text-slate-600 mb-1">歌手</label>
                                        <input
                                            id="mobile-meta-artist"
                                            type="text"
                                            value={editor.form.artist}
                                            onChange={e => editor.setField('artist', e.target.value)}
                                            className="w-full min-h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="mobile-meta-album" className="block text-xs font-bold text-slate-600 mb-1">专辑</label>
                                        <input
                                            id="mobile-meta-album"
                                            type="text"
                                            value={editor.form.album}
                                            onChange={e => editor.setField('album', e.target.value)}
                                            className="w-full min-h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                                        />
                                    </div>
                                    <div className="grid grid-cols-3 gap-2">
                                        <div>
                                            <label htmlFor="mobile-meta-genre" className="block text-xs font-bold text-slate-600 mb-1">流派</label>
                                            <input
                                                id="mobile-meta-genre"
                                                type="text"
                                                value={editor.form.genre}
                                                onChange={e => editor.setField('genre', e.target.value)}
                                                className="w-full min-h-11 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor="mobile-meta-year" className="block text-xs font-bold text-slate-600 mb-1">年份</label>
                                            <input
                                                id="mobile-meta-year"
                                                type="text"
                                                value={editor.form.year}
                                                onChange={e => editor.setField('year', e.target.value)}
                                                className="w-full min-h-11 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor="mobile-meta-track" className="block text-xs font-bold text-slate-600 mb-1">音轨</label>
                                            <input
                                                id="mobile-meta-track"
                                                type="text"
                                                inputMode="numeric"
                                                value={editor.form.trackNumber}
                                                onChange={e => editor.setField('trackNumber', e.target.value)}
                                                className="w-full min-h-11 px-3 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                                            />
                                        </div>
                                    </div>
                                </div>
                            </>
                        )}

                        <div className="pt-2 grid grid-cols-2 gap-3">
                            <button
                                type="button"
                                onClick={onClose}
                                className="min-h-12 rounded-2xl bg-slate-100 text-slate-700 text-sm font-bold"
                            >
                                取消
                            </button>
                            <button
                                type="submit"
                                data-testid="mobile-metadata-save-btn"
                                disabled={!editor.canSave || editor.isSaving}
                                className="min-h-12 rounded-2xl bg-blue-600 text-white text-sm font-bold disabled:opacity-50 flex items-center justify-center gap-1.5"
                            >
                                {editor.isSaving && <Loader2 size={16} className="animate-spin" />}
                                保存资料
                            </button>
                        </div>
                    </form>
                </div>
            </div>

            <MobileScrapeConfirmSheet
                isOpen={scrapeOpen}
                song={song}
                onClose={() => setScrapeOpen(false)}
                onApplied={() => { void editor.reload(); }}
                onToast={onToast}
            />
        </>
    );
};
