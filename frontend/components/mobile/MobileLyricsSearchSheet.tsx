import React from 'react';
import { Check, Loader2, Music, RotateCcw, Search, Trash2, UploadCloud, X } from 'lucide-react';
import type { useLyricsSearch } from '../../hooks/useLyricsSearch';
import { formatDuration } from '../../utils/formatters';
import { kugouTrackKey } from '../../utils/kugouPlayback';
import { LazyImage } from '../common/LazyImage';
import type { KugouTrack } from '../../webUpgradeTypes';

function lyricQualityBadge(track: KugouTrack): string | null {
    if (track.bestQualityLabel) return track.bestQualityLabel;
    if (track.bestQuality === 'flac') return '无损';
    if (track.bestQuality === '320' || track.bestQuality === 'high') return 'HQ';
    return null;
}

export type PreviewLyricsOverride = NonNullable<ReturnType<typeof useLyricsSearch>['preview']>;

interface MobileLyricsSearchSheetProps {
    isOpen: boolean;
    search: ReturnType<typeof useLyricsSearch>;
    hasManualLyrics: boolean;
    onClose: () => void;
    onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const MobileLyricsSearchSheet: React.FC<MobileLyricsSearchSheetProps> = ({
    isOpen,
    search,
    hasManualLyrics,
    onClose,
    onToast,
}) => {
    if (!isOpen) return null;
    const { preview: activePreview, loadingKey, saving, error, search: searchQuery, candidates: results } = search;
    const handleSearchSubmit = (event: React.FormEvent) => { event.preventDefault(); search.submit(); };
    const handleSaveToCloud = async () => {
        if (await search.save()) onToast?.('歌词已保存到云端', 'success');
    };
    const handleDeleteManual = async () => {
        if (await search.remove()) onToast?.('已恢复自动匹配', 'info');
    };

    return (
        <div
            role="dialog"
            aria-modal="false"
            aria-label="搜歌词"
            data-testid="mobile-lyrics-search-sheet"
            onPointerDown={e => e.stopPropagation()}
            className="fixed bottom-0 left-0 right-0 z-[230] h-[46dvh] [@media(max-height:660px)]:h-[42dvh] bg-slate-900/95 backdrop-blur-xl border-t border-white/15 rounded-t-[28px] text-white flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)] shadow-2xl"
        >
            <div className="px-4 pt-2.5 pb-2 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
                <div className="text-sm font-bold text-white flex items-center gap-2 min-w-0">
                    <Search size={15} className="text-sky-400 shrink-0" />
                    <span className="truncate">搜歌词</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    {activePreview && (
                        <button
                            type="button"
                            data-testid="lyrics-restore-btn"
                            onClick={search.clear}
                            className="min-h-11 px-3 rounded-xl bg-white/10 text-xs font-bold text-white/85 inline-flex items-center gap-1 active:bg-white/15"
                        >
                            <RotateCcw size={13} /> 还原
                        </button>
                    )}
                    <button
                        type="button"
                        aria-label="关闭搜歌词"
                        onClick={onClose}
                        className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-white/60 active:bg-white/10"
                    >
                        <X size={18} />
                    </button>
                </div>
            </div>

            <form onSubmit={handleSearchSubmit} className="px-4 py-2 flex items-center gap-2 border-b border-white/5 shrink-0">
                <input
                    type="text"
                    aria-label="歌词搜索关键词"
                    value={search.input}
                    onChange={e => search.setInput(e.target.value)}
                    placeholder="输入歌名或歌手搜索歌词"
                    className="flex-1 min-w-0 min-h-11 px-3 rounded-xl bg-white/10 border border-white/10 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-sky-400"
                />
                <button
                    type="submit"
                    className="min-h-11 px-4 rounded-xl bg-sky-500 text-white text-xs font-bold shrink-0 active:bg-sky-400"
                >
                    搜索
                </button>
            </form>

            <div className="flex-1 overflow-y-auto px-4 py-2.5 space-y-2">
                {(error || searchQuery.error) && (
                    <div role="alert" className="rounded-xl bg-rose-500/20 border border-rose-400/30 p-2.5 text-xs text-rose-200 flex items-center justify-between gap-2">
                        <span className="min-w-0 break-words">{error || String(searchQuery.error)}</span>
                        {Boolean(searchQuery.error) && (
                            <button type="button" onClick={() => void searchQuery.refresh()} className="min-h-9 px-2.5 rounded-lg bg-white/10 font-bold shrink-0">
                                重试
                            </button>
                        )}
                    </div>
                )}

                {searchQuery.loading ? (
                    <div className="py-8 flex items-center justify-center gap-2 text-xs text-white/50">
                        <Loader2 size={16} className="animate-spin" /> 搜索候选歌词中...
                    </div>
                ) : results.length === 0 ? (
                    <div className="py-8 text-center text-xs text-white/40">未找到匹配歌曲</div>
                ) : (
                    results.map(track => {
                        const key = kugouTrackKey(track);
                        const isPreviewing = activePreview?.trackKey === key;
                        const isBusy = loadingKey === key;
                        const badge = lyricQualityBadge(track);
                        const durationText = track.duration && track.duration > 0 ? formatDuration(track.duration) : null;
                        const subtitle = [track.artist, track.album].filter(Boolean).join(' · ');
                        return (
                            <button
                                key={key}
                                type="button"
                                data-testid={`lyrics-candidate-${track.hash}`}
                                data-candidate-key={key}
                                aria-pressed={isPreviewing}
                                disabled={isBusy || saving}
                                onClick={() => { void search.select(track); }}
                                className={`w-full min-h-12 p-2.5 rounded-xl border text-left flex items-center justify-between gap-2.5 transition-colors ${
                                    isPreviewing
                                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                                        : 'bg-white/5 border-transparent text-white/85 active:bg-white/10'
                                }`}
                            >
                                <div className={`w-11 h-11 rounded-lg overflow-hidden shrink-0 bg-white/10 flex items-center justify-center border ${isPreviewing ? 'border-sky-300/60' : 'border-white/10'}`}>
                                    {track.coverUrl ? (
                                        <LazyImage
                                            src={track.coverUrl}
                                            alt={track.title}
                                            className="w-full h-full object-cover"
                                            placeholderClassName="bg-white/10"
                                            fallback={<Music size={16} className="text-white/35" />}
                                        />
                                    ) : (
                                        <Music size={16} className="text-white/35" />
                                    )}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="text-xs font-bold truncate">{track.title}</span>
                                        {badge && (
                                            <span className="shrink-0 rounded border border-sky-400/35 bg-sky-400/15 px-1 py-[1px] text-[9px] font-bold text-sky-200 leading-none">
                                                {badge}
                                            </span>
                                        )}
                                        {durationText && (
                                            <span className="ml-auto text-[11px] font-mono tabular-nums text-white/45 shrink-0">
                                                {durationText}
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-[11px] text-white/55 line-clamp-2 leading-snug mt-0.5">
                                        {subtitle}
                                    </div>
                                </div>
                                {isBusy ? (
                                    <Loader2 size={15} className="animate-spin shrink-0" />
                                ) : isPreviewing ? (
                                    <Check size={15} className="text-sky-300 shrink-0" />
                                ) : (
                                    <span className="text-[11px] text-white/50 shrink-0">试看</span>
                                )}
                            </button>
                        );
                    })
                )}
            </div>

            {search.canWrite && (
                <div className="px-4 py-2.5 border-t border-white/10 flex items-center gap-2 shrink-0 bg-slate-900">
                    {hasManualLyrics && (
                        <button
                            type="button"
                            data-testid="lyrics-delete-cloud-btn"
                            disabled={saving}
                            onClick={() => { void handleDeleteManual(); }}
                            className="min-h-11 px-3 rounded-xl bg-white/10 text-rose-300 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                            <Trash2 size={14} /> 清除手动歌词
                        </button>
                    )}
                    <button
                        type="button"
                        data-testid="lyrics-save-cloud-btn"
                        disabled={!activePreview || saving || !!loadingKey}
                        onClick={() => { void handleSaveToCloud(); }}
                        className="flex-1 min-h-11 px-4 rounded-xl bg-sky-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
                    >
                        {saving ? <Loader2 size={14} className="animate-spin" /> : <UploadCloud size={14} />}
                        保存到云端
                    </button>
                </div>
            )}
        </div>
    );
};
