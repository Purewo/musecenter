import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Edit3, ImagePlus, Loader2, Music2, RotateCcw, Upload, X } from 'lucide-react';
import type { Playlist } from '../types';
import { usePlaylistEditor, type SavePlaylist } from '../hooks/usePlaylistEditor';

import { PlaylistCoverImage as CoverImage } from './common/PlaylistCoverImage';

interface PlaylistEditModalProps { playlist: Playlist; savePlaylist: SavePlaylist; onClose: () => void }

export const PlaylistEditModal: React.FC<PlaylistEditModalProps> = ({ playlist, savePlaylist, onClose }) => {
    const editor = usePlaylistEditor(playlist, savePlaylist);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [failedCovers, setFailedCovers] = useState<Set<string>>(() => new Set());
    const [previewFailure, setPreviewFailure] = useState({ src: editor.previewUrl, failed: false });
    const previewFailed = previewFailure.src === editor.previewUrl && previewFailure.failed;
    const setPreviewFailed = (failed: boolean) => setPreviewFailure({ src: editor.previewUrl, failed });
    const panel = useRef<HTMLDivElement>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const titleId = useId(), nameId = useId(), descriptionId = useId(), pickerId = useId(), errorId = useId();
    const closeRef = useRef(() => {});
    closeRef.current = () => { if (editor.cancel()) onClose(); };
    const editingDisabled = editor.isLoading || !!editor.loadError || editor.isSaving;
    const selectedSongId = editor.cover.source === 'song' ? editor.cover.songId : editor.cover.source === 'keep' && editor.savedCoverSource === 'song' ? editor.savedCoverSongId : null;
    const selectedBroken = editor.cover.source === 'song' && failedCovers.has(editor.cover.songId);
    const lengthValid = !!editor.name.trim() && [...editor.name].length <= 100 && [...editor.description].length <= 255;
    const saveDisabled = editingDisabled || editor.isValidating || !lengthValid || selectedBroken || (editor.cover.source === 'upload' && previewFailed);


    useEffect(() => {
        const previousFocus = document.activeElement as HTMLElement | null;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        panel.current?.focus();
        const keyboard = (event: KeyboardEvent) => {
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeRef.current(); }
            if (event.key === 'Tab') {
                const controls = [...(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]') ?? [])].filter(item => item.getClientRects().length > 0);
                if (!controls.length) { event.preventDefault(); panel.current?.focus(); return; }
                const first = controls[0], last = controls[controls.length - 1];
                if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
                else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel.current)) { event.preventDefault(); first.focus(); }
            }
        };
        document.addEventListener('keydown', keyboard, true);
        return () => { document.removeEventListener('keydown', keyboard, true); document.body.style.overflow = previousOverflow; if (previousFocus?.isConnected) previousFocus.focus(); };
    }, []);

    const onSave = async (event: React.FormEvent) => {
        event.preventDefault();
        if (saveDisabled) return;
        const saved = await editor.save();
        if (saved) onClose();
    };
    const configHint = editor.config ? `${editor.config.allowedExtensions.map(ext => ext.replace('.', '').toUpperCase()).join(' / ')} · 最大 ${Number((editor.config.maxBytes / 1024 / 1024).toFixed(1))} MB · ${editor.config.maxPixels.toLocaleString()} 像素` : '正在读取图片要求…';
    const choiceStatus = editor.cover.source === 'upload' ? '已选本地图片' : selectedSongId ? '已选歌曲封面' : '当前封面';

    return createPortal(<div className="fixed inset-0 z-[10000] flex items-center justify-center p-3 sm:p-6" onKeyDown={event => event.stopPropagation()}>
        <div className="absolute inset-0 bg-slate-950/30 backdrop-blur-sm" onClick={() => closeRef.current()} aria-hidden="true" />
        <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-busy={editor.isSaving} tabIndex={-1} className="relative flex flex-col w-full max-w-xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] bg-white rounded-[28px] shadow-[0_24px_90px_-24px_rgba(15,23,42,0.4)] border border-white/70 outline-none overflow-hidden">
            <header className="flex items-start gap-3 px-5 sm:px-7 pt-6 pb-5 shrink-0">
                <div className="h-11 w-11 shrink-0 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center"><Edit3 size={21} strokeWidth={1.7} /></div>
                <div className="flex-1 min-w-0"><h2 id={titleId} className="text-xl font-bold tracking-tight text-slate-800">编辑歌单</h2><p className="text-xs text-slate-400 mt-1">给喜欢的旋律，一个新的模样</p></div>
                <button type="button" onClick={() => closeRef.current()} disabled={editor.isSaving} aria-label="关闭编辑歌单" className="-mr-2 -mt-1 h-11 w-11 flex items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-blue-500"><X size={19} /></button>
            </header>
            <form onSubmit={onSave} className="flex flex-col min-h-0">
                <div className="overflow-y-auto overscroll-contain custom-scrollbar px-5 sm:px-7 pb-6 space-y-6 min-h-0">
                    {editor.isLoading && <div role="status" className="flex items-center gap-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" />正在读取歌单…</div>}
                    {editor.loadError && <div role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700"><p>{editor.loadError.message}</p><button type="button" onClick={() => editor.retryLoad()} className="mt-2 min-h-11 underline font-bold">重新加载歌单</button></div>}
                    <section aria-label="歌单封面" className="flex gap-4 sm:gap-5 items-center">
                        <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-[20px] shrink-0 overflow-hidden ring-1 ring-slate-200/70 shadow-sm"><CoverImage key={editor.previewUrl} src={editor.previewUrl} large onReady={() => { setPreviewFailed(false); if (selectedSongId) setFailedCovers(current => { const next = new Set(current); next.delete(selectedSongId); return next; }); }} onFailure={() => setPreviewFailed(true)} /></div>
                        <div className="flex-1 min-w-0 space-y-2">
                            <p className="text-xs font-semibold text-slate-500">{choiceStatus}<span className="ml-2 text-[10px] font-normal text-slate-400">方形预览</span></p>
                            <div className="flex flex-col sm:flex-row gap-2">
                                <button type="button" disabled={editingDisabled || editor.isValidating || !editor.config} onClick={() => fileInput.current?.click()} className="min-h-11 flex items-center justify-center gap-1.5 px-3 border border-blue-100 rounded-xl text-xs font-semibold text-blue-600 bg-blue-50/70 hover:bg-blue-100 disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-blue-500"><Upload size={15} />上传图片</button>
                                <button type="button" aria-expanded={pickerOpen} aria-controls={pickerId} disabled={editingDisabled} onClick={() => setPickerOpen(value => !value)} className="min-h-11 flex items-center justify-center gap-1.5 px-3 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-blue-500"><ImagePlus size={15} />从歌单选取<ChevronDown size={12} className={`transition-transform ${pickerOpen ? 'rotate-180' : ''}`} /></button>
                            </div>
                            <input ref={fileInput} type="file" tabIndex={-1} hidden accept={editor.config?.allowedExtensions.join(',') || '.jpg,.jpeg,.png'} onChange={async event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) await editor.selectFile(file); }} />
                            {editor.cover.source !== 'keep' && <button type="button" disabled={editingDisabled} onClick={() => editor.keepCover()} className="text-xs text-slate-500 hover:text-blue-600 min-h-8 flex items-center gap-1"><RotateCcw size={12} />撤销封面选择</button>}
                        </div>
                    </section>
                    <div className="!mt-3 text-[11px] leading-relaxed text-slate-400">
                        {editor.isValidating ? <p role="status" className="text-blue-600 flex items-center gap-2"><Loader2 size={13} className="animate-spin" />正在检查图片…</p> : <p>{editor.configError ? '暂时无法读取上传要求；仍可编辑文本或选取歌曲封面。' : configHint}</p>}
                        {previewFailed && <p role="status" className="text-amber-700 mt-1">封面暂时无法显示，请重新选择或稍后重试。</p>}
                        {editor.configError && <button type="button" disabled={editor.isSaving} onClick={() => editor.retryLoad()} className="underline text-blue-600 min-h-8">重新加载歌单与上传要求（将重置草稿）</button>}
                    </div>
                    {pickerOpen && <section id={pickerId} aria-label="选择歌曲封面" className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3">
                        <div className="flex justify-between items-center mb-3"><h3 className="text-xs font-semibold text-slate-600">从这些旋律中选一张</h3><span className="text-[10px] text-slate-400">{editor.choices.length} 张封面</span></div>
                        {editor.choices.length === 0 ? <div className="py-7 text-center text-xs leading-6 text-slate-400"><Music2 size={26} strokeWidth={1.4} className="mx-auto mb-2 text-slate-300" /><p>{editor.songs.length ? '歌曲还没有可用封面' : '歌单里还没有歌曲'}</p><p>可以先上传一张喜欢的图片</p></div> : <div className="max-h-52 overflow-y-auto overscroll-contain custom-scrollbar pr-1 space-y-1" role="group" aria-label="可用歌曲封面">
                            {editor.choices.map(song => { const id = song.song_id || song.id; const selected = selectedSongId === id; const failed = failedCovers.has(id); return <button key={id} type="button" aria-pressed={selected} disabled={editingDisabled} onClick={() => editor.selectSong(id)} className={`w-full min-h-16 flex items-center gap-3 p-2 text-left rounded-xl border transition-colors disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-blue-500 ${selected ? 'bg-white border-blue-300 shadow-sm' : 'border-transparent hover:bg-white'}`}>
                                <span className="w-11 h-11 shrink-0 rounded-lg overflow-hidden"><CoverImage src={song.coverUrl} onFailure={() => setFailedCovers(current => new Set(current).add(id))} /></span>
                                <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-slate-700">{song.title || '未命名歌曲'}</span><span className="block truncate text-[11px] text-slate-400 mt-1">{failed ? '封面加载失败' : song.artist || '未知歌手'}</span></span>
                                <span className={`w-5 h-5 shrink-0 rounded-full border flex items-center justify-center ${selected ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300'}`}>{selected && <Check size={12} strokeWidth={3} />}</span>
                            </button>; })}
                        </div>}
                    </section>}
                    <div className="space-y-2"><div className="flex justify-between text-xs"><label htmlFor={nameId} className="font-semibold text-slate-600">名称</label><span className="text-slate-400">{[...editor.name].length}/100</span></div><input id={nameId} value={editor.name} onChange={event => editor.setName(event.target.value)} disabled={editingDisabled} required aria-invalid={editor.error?.field === 'name' || [...editor.name].length > 100} aria-describedby={editor.error ? errorId : undefined} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-800 focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-50 outline-none transition-colors disabled:opacity-50" placeholder="我最爱的歌单" /></div>
                    <div className="space-y-2"><div className="flex justify-between text-xs"><label htmlFor={descriptionId} className="font-semibold text-slate-600">描述 <span className="font-normal text-slate-400">（可选）</span></label><span className="text-slate-400">{[...editor.description].length}/255</span></div><textarea id={descriptionId} value={editor.description} onChange={event => editor.setDescription(event.target.value)} disabled={editingDisabled} rows={3} aria-invalid={editor.error?.field === 'description' || [...editor.description].length > 255} className="w-full resize-none bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-50 outline-none transition-colors disabled:opacity-50" placeholder="写下这张歌单的小小心情…" /></div>
                    {editor.error && <p id={errorId} role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-xs leading-relaxed text-rose-700">{editor.error.message}（草稿已保留，可调整后重试）</p>}
                    {selectedBroken && <p role="alert" className="text-xs text-amber-700">所选歌曲封面加载失败，请选择其他图片或撤销选择。</p>}
                </div>
                <footer className="shrink-0 border-t border-slate-100 bg-white px-5 sm:px-7 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex flex-col gap-3">
                    <p role="status" className="text-[11px] text-slate-400">{editor.isSaving ? '正在保存图片与详情，请稍候…' : '所有更改将在保存后一起生效'}</p>
                    <div className="flex gap-3"><button type="button" onClick={() => closeRef.current()} disabled={editor.isSaving} className="flex-1 min-h-11 rounded-xl text-sm font-semibold text-slate-500 hover:bg-slate-50 disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-blue-500">取消</button><button type="submit" disabled={saveDisabled} className="flex-[1.4] min-h-11 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-lg shadow-blue-200/70 transition-colors disabled:bg-slate-100 disabled:text-slate-400 disabled:shadow-none flex items-center justify-center gap-2 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2">{editor.isSaving && <Loader2 size={16} className="animate-spin" />}{editor.isSaving ? '保存中…' : '保存更改'}</button></div>
                </footer>
            </form>
        </div>
    </div>, document.body);
};
