import React, { useEffect, useRef } from 'react';
import { Check, Loader2, Music, RotateCcw, Save, Search, Trash2, X } from 'lucide-react';
import type { useLyricsSearch } from '../../hooks/useLyricsSearch';
import { formatDuration } from '../../utils/formatters';
import { kugouTrackKey } from '../../utils/kugouPlayback';
import { useToast } from '../../contexts/ToastContext';
import { LazyImage } from '../common/LazyImage';
import type { KugouTrack } from '../../webUpgradeTypes';

function lyricQualityBadge(track: KugouTrack): string | null {
    if (track.bestQualityLabel) return track.bestQualityLabel;
    if (track.bestQuality === 'flac') return '无损';
    if (track.bestQuality === '320' || track.bestQuality === 'high') return 'HQ';
    return null;
}

export interface NowPlayingLyricsSearchProps {
    isOpen: boolean;
    search: ReturnType<typeof useLyricsSearch>;
    isManualLyrics: boolean;
    onClose: () => void;
}

export const NowPlayingLyricsSearch: React.FC<NowPlayingLyricsSearchProps> = ({
    isOpen,
    search,
    isManualLyrics,
    onClose,
}) => {
    const { showToast } = useToast();
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (isOpen) {
            requestAnimationFrame(() => inputRef.current?.focus());
        }
    }, [isOpen]);

    if (!isOpen) return null;
    const { candidates, preview, loadingKey, saving, error, search: searchQuery } = search;
    const selectedTrack = preview?.track;
    const handleSearchSubmit = (event: React.FormEvent) => { event.preventDefault(); search.submit(); };
    const handleSaveToCloud = async () => {
        if (await search.save()) showToast('歌词已保存到云端', 'success');
    };
    const handleClearCloudLyrics = async () => {
        if (await search.remove()) showToast('已恢复自动匹配', 'info');
    };

    return (
        <aside
            role="dialog"
            aria-label="搜歌词"
            className="absolute top-20 right-4 bottom-28 z-[85] w-[320px] xl:w-[360px] max-w-[calc(100%-2rem)] rounded-2xl bg-slate-950/85 backdrop-blur-2xl border border-white/10 shadow-2xl flex flex-col overflow-hidden text-white animate-in slide-in-from-right-8 duration-200"
        >
            <header className="flex items-center justify-between px-4 py-3.5 border-b border-white/10 shrink-0">
                <div className="flex items-center gap-2 text-sm font-bold">
                    <Search size={15} className="text-sky-400" />
                    搜歌词
                </div>
                <button
                    type="button"
                    aria-label="关闭搜歌词"
                    onClick={onClose}
                    className="rounded-full p-1.5 text-white/60 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                >
                    <X size={17} />
                </button>
            </header>

            <form onSubmit={handleSearchSubmit} className="p-3 border-b border-white/10 flex gap-2 shrink-0">
                <input
                    ref={inputRef}
                    type="text"
                    value={search.input}
                    onChange={e => search.setInput(e.target.value)}
                    placeholder="输入歌名或歌手"
                    className="flex-1 min-w-0 rounded-xl bg-white/10 border border-white/10 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-sky-400 focus-visible:ring-2 focus-visible:ring-sky-400"
                />
                <button
                    type="submit"
                    className="rounded-xl bg-sky-500 hover:bg-sky-400 px-3.5 py-2 text-xs font-bold text-white shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                >
                    搜索
                </button>
            </form>

            {selectedTrack && (
                <div className="px-3.5 py-2.5 bg-sky-500/15 border-b border-sky-400/20 flex items-center justify-between gap-2.5 text-xs shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="w-8 h-8 rounded-lg overflow-hidden bg-white/10 shrink-0 border border-white/15 flex items-center justify-center">
                            {selectedTrack.coverUrl ? (
                                <LazyImage
                                    src={selectedTrack.coverUrl}
                                    alt={selectedTrack.title}
                                    className="w-full h-full object-cover"
                                    placeholderClassName="bg-white/10"
                                    fallback={<Music size={14} className="text-sky-200/70" />}
                                />
                            ) : (
                                <Music size={14} className="text-sky-200/70" />
                            )}
                        </div>
                        <span className="truncate text-sky-200 font-medium" title={`${selectedTrack.title} - ${selectedTrack.artist}`}>
                            预览中：{selectedTrack.title} - {selectedTrack.artist}
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={search.clear}
                        className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] text-white/80 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                    >
                        <RotateCcw size={11} /> 还原
                    </button>
                </div>
            )}

            {error && (
                <div role="alert" className="mx-3 mt-3 rounded-xl bg-rose-500/20 border border-rose-400/30 px-3 py-2 text-xs text-rose-200">
                    {error}
                </div>
            )}

            <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2 custom-scrollbar">
                {searchQuery.loading && candidates.length === 0 ? (
                    <div role="status" className="py-12 flex items-center justify-center gap-2 text-xs text-white/50">
                        <Loader2 size={15} className="animate-spin" /> 正在搜索候选歌词…
                    </div>
                ) : searchQuery.error ? (
                    <div role="alert" className="py-10 text-center text-xs text-rose-300 space-y-2">
                        <p>{String(searchQuery.error)}</p>
                        <button type="button" onClick={() => void searchQuery.refresh()} className="rounded-full bg-white/10 px-3 py-1 text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">
                            重试
                        </button>
                    </div>
                ) : candidates.length === 0 ? (
                    <div className="py-12 text-center text-xs text-white/45">未找到匹配候选</div>
                ) : (
                    candidates.map(track => {
                        const key = kugouTrackKey(track);
                        const isSelected = preview?.trackKey === key;
                        const isFetching = loadingKey === key;
                        const badge = lyricQualityBadge(track);
                        const albumInfo = track.album ? (track.year ? `${track.album} (${track.year})` : track.album) : (track.year || '');
                        const subtitle = albumInfo ? `${track.artist} · ${albumInfo}` : track.artist;
                        return (
                            <button
                                key={key}
                                type="button"
                                aria-pressed={isSelected}
                                disabled={isFetching || saving}
                                onClick={() => void search.select(track)}
                                className={`flex w-full items-center justify-between gap-3 rounded-xl border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                    isSelected
                                        ? 'border-sky-400/60 bg-sky-500/20'
                                        : 'border-white/5 bg-white/5 hover:bg-white/10'
                                }`}
                            >
                                <div className={`relative w-11 h-11 rounded-lg overflow-hidden shrink-0 bg-white/10 flex items-center justify-center border ${isSelected ? 'border-sky-300/60' : 'border-white/10'}`}>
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
                                        <span title={track.title} className="truncate text-xs font-bold text-white/95">{track.title}</span>
                                        {badge && (
                                            <span className="shrink-0 rounded border border-sky-400/35 bg-sky-400/15 px-1 py-[1px] text-[9px] font-bold text-sky-200 leading-none">
                                                {badge}
                                            </span>
                                        )}
                                        {track.duration > 0 && (
                                            <span className="ml-auto shrink-0 font-mono text-[10px] text-white/45 tabular-nums">
                                                {formatDuration(track.duration)}
                                            </span>
                                        )}
                                    </div>
                                    <div title={subtitle} className="mt-1 truncate text-[11px] text-white/55">
                                        {subtitle}
                                    </div>
                                </div>
                                {isFetching ? (
                                    <Loader2 size={14} className="animate-spin text-sky-300 shrink-0" />
                                ) : isSelected ? (
                                    <Check size={14} className="text-sky-300 shrink-0" />
                                ) : (
                                    <span className="text-[10px] text-white/40 shrink-0">试看</span>
                                )}
                            </button>
                        );
                    })
                )}
            </div>

            {search.canWrite && (
                <footer className="border-t border-white/10 px-3.5 py-3 flex items-center justify-between gap-2 shrink-0 bg-slate-950/60">
                    {isManualLyrics ? (
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleClearCloudLyrics()}
                            className="inline-flex items-center gap-1 rounded-xl border border-rose-400/30 bg-rose-500/15 px-3 py-1.5 text-xs font-bold text-rose-200 hover:bg-rose-500/25 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                        >
                            <Trash2 size={12} /> 恢复自动
                        </button>
                    ) : (
                        <span aria-hidden="true" />
                    )}
                    <button
                        type="button"
                        disabled={!preview || saving || !!loadingKey}
                        onClick={() => void handleSaveToCloud()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-sky-400 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                    >
                        {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                        保存到云端
                    </button>
                </footer>
            )}
        </aside>
    );
};
