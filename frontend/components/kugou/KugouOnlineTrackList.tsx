import React from 'react';
import { isKugouTrackPlaying, kugouTrackKey } from '../../utils/kugouPlayback';
import { Cloud, ListPlus, Music, Play, SkipForward } from 'lucide-react';
import { formatDuration } from '../../utils/formatters';
import { LazyImage } from '../common/LazyImage';
import type { KugouTrack } from '../../webUpgradeTypes';

export interface KugouOnlineTrackListProps {
    tracks: KugouTrack[];
    currentSongId: string | null;
    isPlaying: boolean;
    canTransfer: boolean;
    showOnlineBadge?: boolean;
    startIndex?: number;
    onPlayTrack: (track: KugouTrack) => void;
    onPlayNextTrack: (track: KugouTrack) => void;
    onAddTrackToQueue: (track: KugouTrack) => void;
    onTransferTrack?: (track: KugouTrack) => void;
}

function qualityBadgeText(track: KugouTrack): string | null {
    if (track.bestQualityLabel) return track.bestQualityLabel;
    if (track.bestQuality === 'flac') return '无损';
    if (track.bestQuality === '320' || track.bestQuality === 'high') return 'HQ';
    return null;
}

export const KugouOnlineTrackList: React.FC<KugouOnlineTrackListProps> = ({
    tracks,
    currentSongId,
    isPlaying,
    canTransfer,
    showOnlineBadge = true,
    startIndex = 0,
    onPlayTrack,
    onPlayNextTrack,
    onAddTrackToQueue,
    onTransferTrack,
}) => {
    if (tracks.length === 0) return null;

    return (
        <div role="table" aria-label="在线曲目列表" className="divide-y divide-slate-50 px-2 pb-2">
            {tracks.map((track, idx) => {
                const isCurrent = isKugouTrackPlaying(currentSongId, track);
                const badge = qualityBadgeText(track);
                return (
                    <div
                        key={kugouTrackKey(track)}
                        role="row"
                        className={`group flex items-center gap-3 rounded-2xl px-3 py-2 transition-colors ${
                            isCurrent ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        }`}
                    >
                        <button
                            type="button"
                            onClick={() => onPlayTrack(track)}
                            aria-label={`试听 ${track.title} - ${track.artist}`}
                            className="flex min-w-0 flex-1 items-center gap-4 rounded-xl px-1 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                        >
                            <div className="w-7 text-center text-xs font-bold text-slate-300 shrink-0 tabular-nums">
                                {isCurrent && isPlaying ? (
                                    <span className="inline-flex items-end gap-[2px] h-3">
                                        <span className="w-[2px] h-2 bg-blue-500 animate-bounce" />
                                        <span className="w-[2px] h-3 bg-blue-500 animate-bounce" />
                                        <span className="w-[2px] h-1.5 bg-blue-500 animate-bounce" />
                                    </span>
                                ) : (
                                    (startIndex + idx + 1).toString().padStart(2, '0')
                                )}
                            </div>

                            <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-slate-100 shadow-sm">
                                {track.coverUrl ? (
                                    <LazyImage src={track.coverUrl} className="h-full w-full object-cover" />
                                ) : (
                                    <div className="flex h-full w-full items-center justify-center text-slate-300">
                                        <Music size={18} />
                                    </div>
                                )}
                                <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                    <Play size={16} className="text-white fill-current ml-0.5" />
                                </div>
                            </div>

                            <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 min-w-0">
                                    <span
                                        title={track.title}
                                        className={`truncate text-sm font-bold ${isCurrent ? 'text-blue-600' : 'text-slate-800'}`}
                                    >
                                        {track.title}
                                    </span>
                                    {badge && (
                                        <span className="shrink-0 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-600">
                                            {badge}
                                        </span>
                                    )}
                                    {showOnlineBadge && (
                                        <span
                                            title="在线试听曲目（未入库）"
                                            className="shrink-0 inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500"
                                        >
                                            <Cloud size={11} />
                                            在线
                                        </span>
                                    )}
                                </div>
                                <div
                                    title={track.album ? `${track.artist} · ${track.album}` : track.artist}
                                    className="mt-0.5 flex items-center gap-2 truncate text-xs text-slate-400"
                                >
                                    <span className="truncate">{track.artist}</span>
                                    {track.album && (
                                        <>
                                            <span className="text-slate-300 shrink-0">·</span>
                                            <span className="truncate">{track.album}</span>
                                        </>
                                    )}
                                </div>
                            </div>

                            <div className="hidden sm:block w-14 text-right font-mono text-xs text-slate-400 shrink-0 tabular-nums">
                                {formatDuration(track.duration)}
                            </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                            <button
                                type="button"
                                aria-label={`下一首播放 ${track.title}`}
                                title="下一首播放"
                                onClick={() => onPlayNextTrack(track)}
                                className="rounded-full p-2 text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-blue-50 hover:text-blue-600 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                            >
                                <SkipForward size={15} />
                            </button>
                            <button
                                type="button"
                                aria-label={`加入队列 ${track.title}`}
                                title="加入队列"
                                onClick={() => onAddTrackToQueue(track)}
                                className="rounded-full p-2 text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-blue-50 hover:text-blue-600 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                            >
                                <ListPlus size={15} />
                            </button>
                            {canTransfer && onTransferTrack && (
                                <button
                                    type="button"
                                    aria-label={`转存到云盘 ${track.title}`}
                                    title="转存到个人库"
                                    onClick={() => onTransferTrack(track)}
                                    className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-600 hover:bg-blue-600 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                                >
                                    <Cloud size={13} />
                                    <span>转存</span>
                                </button>
                            )}
                        </div>
                    </div>
                );
            })}
        </div>
    );
};
