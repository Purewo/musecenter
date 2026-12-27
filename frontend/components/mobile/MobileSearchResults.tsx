import { usePlayerState } from '../../hooks/usePlayerSubscriptions';
import { isKugouTrackPlaying, kugouTrackKey } from '../../utils/kugouPlayback';
import type { SongContextHandler } from '../../utils/playbackInteractions';
import { useSongMetadataUpdates } from '../../hooks/useSongMetadataUpdates';
import { useSearchResultsNavigation, useSearchResultsScroll } from '../../hooks/useSearchResultsNavigation';
import { useRankedSearch } from '../../hooks/useRankedSearch';
import { SearchPagination } from '../SearchPagination';
import type { SearchPage, Song } from '../../types';
import type { KugouTrack, TransferItem } from '../../webUpgradeTypes';
import { useKugouStatus, useWebUpgrade } from '../../contexts/WebUpgradeContext';
import { useKugouSearch } from '../../hooks/useWebUpgradeQueries';
import { useToast } from '../../contexts/ToastContext';
import { MobileTransferSheet } from './MobileTransferSheet';
import {
    buildTransferItemFromTrack,
    canShowOnlineSearch,
    canTransferFromStatus,
} from './mobileWebUpgradeHelpers';

import React, { useState, useEffect, useMemo } from 'react';
import { mapApiSongToSong, resolveFileUrl } from '../../utils/apiClient';
import { LazyImage } from '../common/LazyImage';
import {
    Play,
    User,
    Disc,
    Sparkles,
    ChevronRight,
    Music,
    MoreHorizontal,
    Search,
    Cloud,
    CloudDownload,
    ListPlus,
    Loader2,
    X,
} from 'lucide-react';

interface MobileSearchResultsProps {
    query: string;
    onPlay: (song: Song, context?: Song[]) => void;
    onContextMenu?: SongContextHandler;
    onSearchClick?: () => void;
    onOpenTransfers?: () => void;
}

type Tab = 'all' | 'songs' | 'online' | 'artists' | 'albums';

const getTrackQualityLabel = (track: KugouTrack): string | null => {
    if (track.bestQualityLabel) return track.bestQualityLabel;
    const raw = (track.bestQuality || '').toLowerCase();
    if (raw === 'flac' || raw === 'lossless') return '无损';
    if (raw === 'high' || raw === '320') return 'HQ';
    return null;
};

const JellyTab = ({ label, isActive, onClick }: { label: string; isActive: boolean; onClick: () => void }) => (
    <button
        type="button"
        onClick={onClick}
        className={`
            relative px-3.5 py-2 min-h-11 rounded-full text-xs font-bold transition-all duration-300 shrink-0
            ${isActive
                ? 'bg-gradient-to-r from-rose-400 to-pink-500 text-white shadow-lg shadow-rose-200 scale-105'
                : 'bg-transparent text-slate-500 hover:bg-white/50'
            }
        `}
    >
        {label}
    </button>
);

const SectionTitle = ({ title, onClickMore }: { title: string; onClickMore?: () => void }) => (
    <div className="flex items-center justify-between mb-3 px-1 mt-6 first:mt-0">
        <h3 className="text-base font-black text-slate-800 flex items-center gap-2">
            <span className="w-1.5 h-5 bg-rose-400 rounded-full"></span>
            {title}
        </h3>
        {onClickMore && (
            <button
                type="button"
                onClick={onClickMore}
                className="text-xs font-bold text-slate-400 flex items-center gap-1 active:text-rose-500 transition-colors min-h-9 px-1"
            >
                更多 <ChevronRight size={14} />
            </button>
        )}
    </div>
);

export const MobileSearchResults: React.FC<MobileSearchResultsProps> = ({
    query,
    onPlay,
    onContextMenu,
    onSearchClick,
    onOpenTransfers,
}) => {
    const { currentSong, isPlaying } = usePlayerState();
    const { showToast } = useToast();
    const core = useWebUpgrade();
    const kugouStatus = useKugouStatus(true);

    const ranked = useRankedSearch('complete');
    const navigation = useSearchResultsNavigation<Tab>('mobile', query, ranked.target);
    const { tab: activeTab, page, onlinePage, selectTab, setPage, setOnlinePage } = navigation;
    const [onlineActionTrack, setOnlineActionTrack] = useState<KugouTrack | null>(null);
    const [transferItem, setTransferItem] = useState<TransferItem | null>(null);
    const current = ranked.resultQuery === query && ranked.page === page;
    const result = current ? ranked.data as SearchPage | null : null;
    const isLoading = ranked.status === 'loading' || !current;
    const error = current ? ranked.error : null;
    const pagination = result?.pagination;

    const showOnline = canShowOnlineSearch(kugouStatus.data);
    const canTransfer = canTransferFromStatus(kugouStatus.data);
    const onlineEnabled = showOnline && Boolean(query.trim()) && (activeTab === 'all' || activeTab === 'online');
    const onlineSearch = useKugouSearch(query, activeTab === 'online' ? onlinePage : 1, onlineEnabled, navigation.scope);
    const onlineTracks = onlineSearch.data?.list ?? [];
    const onlinePagination = onlineSearch.data?.pagination;

    const saveScroll = useSearchResultsScroll(navigation,
        activeTab === 'online' ? !!onlineSearch.data : !!result && (activeTab !== 'all' || !showOnline || !onlineSearch.loading));
    useEffect(() => {
        if (kugouStatus.data?.bound === false && activeTab === 'online') selectTab('all');
    }, [kugouStatus.data, activeTab]);
    useEffect(() => { setOnlineActionTrack(null); setTransferItem(null); }, [navigation.scope]);
    useEffect(() => { ranked.query(query, page); }, [query, page, ranked.query]);
    const data = useMemo(() => {
        const normalize = (item: any) => ({ ...item, coverUrl: resolveFileUrl(item.coverUrl ?? item.cover ?? item.avatar ?? item.picUrl) });
        return { songs: (result?.songs || []).map(mapApiSongToSong), artists: (result?.artists || []).map(normalize),
            albums: (result?.albums || []).map(normalize), playlists: result?.playlists ?? [] };
    }, [result]);

    useSongMetadataUpdates(() => ranked.refresh());

    const handlePlayOnlineTrack = async (track: KugouTrack) => {
        try {
            await core.playPreview(track, track.bestQuality, onlineTracks);
        } catch (err: any) {
            showToast?.(err?.message || '在线试听解析失败', 'error');
        }
    };

    const handleQueueOnlineTrack = (track: KugouTrack, next: boolean) => {
        try {
            core.queuePreview(track, track.bestQuality, next);
            showToast?.(next ? '已设为下一首播放' : '已加入播放队列', 'success');
            setOnlineActionTrack(null);
        } catch (err: any) {
            showToast?.(err?.message || '加入队列失败', 'error');
        }
    };

    const bestMatch = useMemo(() => {
        if (data.artists.length > 0) {
            const exact = data.artists.find(a => a.name.toLowerCase() === query.toLowerCase());
            if (exact) return { type: 'artist', data: exact };
        }
        if (data.songs.length > 0) return { type: 'song', data: data.songs[0] };
        if (data.artists.length > 0) return { type: 'artist', data: data.artists[0] };
        return null;
    }, [data, query]);

    const renderBestMatch = () => {
        if (!bestMatch) return null;
        const item = bestMatch.data;
        const isArtist = bestMatch.type === 'artist';

        return (
            <div className="mb-6">
                <div className="flex items-center gap-2 mb-3 px-1">
                    <Sparkles size={16} className="text-amber-400 fill-amber-400 animate-pulse" />
                    <span className="text-xs font-black text-slate-400 uppercase tracking-wider">最佳匹配</span>
                </div>
                <div
                    onClick={() => !isArtist && onPlay(item, [item])}
                    className={`
                        relative overflow-hidden rounded-[28px] p-5 shadow-lg active:scale-[0.98] transition-transform duration-300
                        ${isArtist ? 'bg-gradient-to-br from-blue-100 to-blue-100 shadow-blue-100' : 'bg-gradient-to-br from-blue-100 to-cyan-100 shadow-blue-100'}
                    `}
                >
                    <div className="absolute top-0 right-0 w-32 h-32 bg-white/40 rounded-full blur-2xl -translate-y-10 translate-x-10 pointer-events-none"></div>
                    <div className="absolute bottom-0 left-0 w-24 h-24 bg-white/30 rounded-full blur-2xl translate-y-8 -translate-x-8 pointer-events-none"></div>

                    <div className="relative z-10 flex items-center gap-5">
                        <div className={`w-20 h-20 shrink-0 bg-white shadow-sm overflow-hidden border-2 border-white ${isArtist ? 'rounded-full' : 'rounded-2xl'}`}>
                            {item.coverUrl ? (
                                <LazyImage src={item.coverUrl} className="w-full h-full object-cover" />
                            ) : (
                                <div className="w-full h-full flex items-center justify-center"><Music size={24} className="text-slate-300" /></div>
                            )}
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider mb-2 text-white shadow-sm bg-blue-400">
                                {isArtist ? '歌手' : '歌曲'}
                            </div>
                            <h3 className="text-2xl font-black leading-tight truncate mb-1 text-slate-800">{item.name || item.title}</h3>
                            <p className="text-slate-500 text-xs font-bold truncate">
                                {isArtist ? '热门歌手' : `${item.artist} • ${item.album}`}
                            </p>
                        </div>
                        {!isArtist && (
                            <div className="w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-lg active:scale-90 transition-transform shadow-blue-300">
                                <Play size={18} fill="currentColor" className="ml-0.5" />
                            </div>
                        )}
                    </div>
                </div>
            </div>
        );
    };

    const renderSongList = (songs: Song[], limit?: number) => {
        const list = limit ? songs.slice(0, limit) : songs;
        return (
            <div className="space-y-3">
                {list.map((song) => (
                    <div
                        key={song.id}
                        aria-current={currentSong?.id === song.id ? true : undefined}
                        data-playback={currentSong?.id === song.id ? (isPlaying ? 'playing' : 'paused') : undefined}
                        onClick={() => onPlay(song, data.songs)}
                        className="flex items-center gap-3 p-2 rounded-2xl bg-white active:bg-slate-50 transition-colors border border-transparent active:border-slate-100"
                    >
                        <div className="w-14 h-14 rounded-xl bg-slate-100 overflow-hidden shrink-0 relative">
                            {song.coverUrl ? (
                                <LazyImage src={song.coverUrl} className="w-full h-full object-cover" />
                            ) : (
                                <div className="w-full h-full flex items-center justify-center text-slate-300"><Music size={20} /></div>
                            )}
                        </div>
                        <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5">
                            <h4 className="font-bold text-slate-800 text-sm truncate">{song.title}</h4>
                            <p className="text-xs text-slate-400 truncate">{song.artist}</p>
                        </div>
                        <button
                            type="button"
                            aria-label={`更多操作：${song.title}`}
                            onClick={(e) => { e.stopPropagation(); onContextMenu && onContextMenu(e, song, data.songs); }}
                            className="min-w-11 min-h-11 flex items-center justify-center text-slate-300 active:text-slate-600 rounded-full"
                        >
                            <MoreHorizontal size={20} />
                        </button>
                    </div>
                ))}
            </div>
        );
    };

    const renderOnlineTrackList = (tracks: KugouTrack[], limit?: number, showSourceBadge = false) => {
        const list = limit ? tracks.slice(0, limit) : tracks;
        if (onlineSearch.loading && list.length === 0) {
            return (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                    <Loader2 size={16} className="animate-spin" />
                    正在搜索在线曲库...
                </div>
            );
        }
        if (onlineSearch.error) {
            return (
                <div role="alert" className="rounded-2xl bg-rose-50 border border-rose-100 p-3 text-xs text-rose-600 flex items-center justify-between gap-2">
                    <span className="min-w-0 break-words">{String(onlineSearch.error)}</span>
                    <button
                        type="button"
                        onClick={() => { void onlineSearch.refresh(); }}
                        className="min-h-10 px-3 py-1.5 rounded-xl bg-white text-rose-600 font-bold shrink-0"
                    >
                        重试
                    </button>
                </div>
            );
        }
        if (list.length === 0) {
            return (
                <div className="py-6 text-center text-xs text-slate-400">
                    暂无在线结果
                </div>
            );
        }

        return (
            <div className="space-y-3" data-testid="mobile-online-results-list">
                {list.map((track) => {
                    const isActive = isKugouTrackPlaying(currentSong?.id, track);
                    const qualityLabel = getTrackQualityLabel(track);
                    return (
                        <div
                            key={kugouTrackKey(track)}
                            aria-current={isActive ? true : undefined}
                            data-testid={`mobile-online-track-${track.hash}`}
                            onClick={() => { void handlePlayOnlineTrack(track); }}
                            className={`flex items-center gap-3 p-2 rounded-2xl bg-white active:bg-slate-50 transition-colors border ${
                                isActive ? 'border-blue-200 bg-blue-50/40' : 'border-transparent'
                            }`}
                        >
                            <div className="w-14 h-14 rounded-xl bg-slate-100 overflow-hidden shrink-0 relative">
                                {track.coverUrl ? (
                                    <LazyImage
                                        src={track.coverUrl}
                                        className="w-full h-full object-cover"
                                        fallback={<Cloud size={20} className="text-slate-300" />}
                                    />
                                ) : (
                                    <div className="w-full h-full flex items-center justify-center text-slate-300"><Cloud size={20} /></div>
                                )}
                            </div>
                            <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5">
                                <div className="flex items-center gap-1.5 min-w-0">
                                    <h4 className="font-bold text-slate-800 text-sm truncate">{track.title}</h4>
                                    {qualityLabel && (
                                        <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-600 text-[10px] font-bold shrink-0">
                                            {qualityLabel}
                                        </span>
                                    )}
                                    {showSourceBadge && (
                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-semibold shrink-0">
                                            在线
                                        </span>
                                    )}
                                </div>
                                <p className="text-xs text-slate-400 truncate">
                                    {track.artist}{track.album ? ` · ${track.album}` : ''}
                                </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                                {canTransfer && (
                                    <button
                                        type="button"
                                        aria-label={`转存 ${track.title}`}
                                        data-testid={`mobile-online-transfer-${track.hash}`}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setTransferItem(buildTransferItemFromTrack(track));
                                        }}
                                        className="min-w-11 min-h-11 flex items-center justify-center text-blue-500 active:bg-blue-50 rounded-full"
                                    >
                                        <CloudDownload size={18} />
                                    </button>
                                )}
                                <button
                                    type="button"
                                    aria-label={`更多在线操作：${track.title}`}
                                    data-testid={`mobile-online-more-${track.hash}`}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setOnlineActionTrack(track);
                                    }}
                                    className="min-w-11 min-h-11 flex items-center justify-center text-slate-300 active:text-slate-600 rounded-full"
                                >
                                    <MoreHorizontal size={20} />
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>
        );
    };

    const renderArtists = () => (
        <div className="flex gap-4 overflow-x-auto hide-scrollbar -mx-5 px-5 pb-4">
            {data.artists.map((artist: any) => (
                <div key={artist.id} className="flex flex-col items-center gap-2 shrink-0 w-20">
                    <div className="w-16 h-16 rounded-full overflow-hidden shadow-md border-2 border-white bg-slate-100">
                        {artist.coverUrl ? (
                            <LazyImage src={artist.coverUrl} className="w-full h-full object-cover" />
                        ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-300"><User size={24} /></div>
                        )}
                    </div>
                    <span className="text-xs font-bold text-slate-600 text-center line-clamp-2 leading-tight">{artist.name}</span>
                </div>
            ))}
        </div>
    );

    const renderAlbums = () => (
        <div className="grid grid-cols-2 gap-4">
            {data.albums.map((album: any) => (
                <div key={album.id} className="group active:scale-95 transition-transform">
                    <div className="aspect-square rounded-[24px] bg-slate-100 overflow-hidden shadow-sm border border-slate-100 mb-2 relative">
                        {album.coverUrl ? (
                            <LazyImage src={album.coverUrl} className="w-full h-full object-cover" />
                        ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-300"><Disc size={32} /></div>
                        )}
                        <div className="absolute inset-0 bg-black/5"></div>
                    </div>
                    <div className="px-1">
                        <div className="font-bold text-slate-800 text-sm truncate">{album.name}</div>
                        <div className="text-[10px] font-bold text-slate-400 truncate">{album.artist}</div>
                    </div>
                </div>
            ))}
        </div>
    );

    const localHasAny = data.songs.length > 0 || data.artists.length > 0 || data.albums.length > 0 || data.playlists.length > 0;
    const localSongsTotal = pagination?.songs.total ?? data.songs.length;
    const allOnlineSettledEmpty = !showOnline || (Boolean(onlineSearch.data) && !onlineSearch.loading && !onlineSearch.error && onlineTracks.length === 0);
    const showGlobalEmpty = !isLoading && !error && Boolean(result) && !localHasAny && allOnlineSettledEmpty && (!showOnline || Boolean(kugouStatus.data));
    const canShowOnlineMore = Boolean(onlinePagination && (onlinePagination.total > 5 || onlinePagination.hasNextPage));

    const summaryParts: string[] = [];
    if (isLoading) summaryParts.push('本地搜索中…');
    else if (error) summaryParts.push('本地加载失败');
    else if (localHasAny || localSongsTotal > 0) summaryParts.push(`本地 ${localSongsTotal} 首`);
    else if (result) summaryParts.push('本地无匹配');

    if (showOnline) {
        if (onlineSearch.loading && !onlineSearch.data) summaryParts.push('在线搜索中…');
        else if (onlineSearch.error) summaryParts.push('在线加载失败');
        else if (onlinePagination && onlinePagination.total > 0) summaryParts.push(`在线 ${onlinePagination.total} 首`);
        else if (onlineSearch.data) summaryParts.push('在线无匹配');
    }

    const handleOnlinePageChange = (nextPage: number) => {
        setOnlinePage(nextPage);
        navigation.scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    };

    return (
        <div ref={navigation.scrollRef} onScroll={saveScroll} className="pt-[calc(1.5rem+env(safe-area-inset-top))] pb-32 px-5 h-full overflow-y-auto custom-scrollbar bg-[#f8fafc]">
            {/* Header */}
            <div className="flex items-center justify-between mb-3 gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 bg-gradient-to-tr from-blue-500 to-blue-500 rounded-xl flex items-center justify-center text-white shadow-lg shadow-blue-200/50 shrink-0">
                        <Music size={18} className="fill-white/20" />
                    </div>
                    <div className="min-w-0">
                        <span className="text-lg font-black text-slate-800 tracking-tight block leading-tight truncate">
                            {query.trim() ? `“${query.trim()}”` : '搜索结果'}
                        </span>
                        {summaryParts.length > 0 && (
                            <p
                                data-testid="mobile-search-summary"
                                className="text-xs font-semibold text-slate-500 truncate mt-0.5"
                            >
                                {summaryParts.join(' · ')}
                            </p>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        aria-label="重新搜索"
                        onClick={onSearchClick}
                        className="w-11 h-11 bg-white rounded-full flex items-center justify-center text-slate-400 shadow-sm border border-slate-100 active:scale-90 transition-transform active:bg-slate-50"
                    >
                        <Search size={20} />
                    </button>
                </div>
            </div>

            {/* Tabs */}
            <div className="sticky top-0 z-30 py-3 bg-[#f8fafc]/95 backdrop-blur-xl flex justify-center items-center gap-1.5 mb-4 -mx-5 px-5 overflow-x-auto hide-scrollbar">
                <div className="bg-slate-200/50 p-1 rounded-full flex items-center shrink-0">
                    <JellyTab label="全部" isActive={activeTab === 'all'} onClick={() => selectTab('all')} />
                    <JellyTab label="单曲" isActive={activeTab === 'songs'} onClick={() => selectTab('songs')} />
                    {showOnline && (
                        <JellyTab label="在线" isActive={activeTab === 'online'} onClick={() => selectTab('online')} />
                    )}
                    <JellyTab label="歌手" isActive={activeTab === 'artists'} onClick={() => selectTab('artists')} />
                    <JellyTab label="专辑" isActive={activeTab === 'albums'} onClick={() => selectTab('albums')} />
                </div>
            </div>

            {activeTab === 'online' ? (
                <div className="space-y-4">
                    {renderOnlineTrackList(onlineTracks, undefined, false)}
                    {onlinePagination && (onlinePage > 1 || onlinePagination.hasNextPage) && (
                        <div className="flex items-center justify-center gap-3 pt-2">
                            <button
                                type="button"
                                disabled={onlinePage <= 1 || onlineSearch.loading}
                                onClick={() => handleOnlinePageChange(onlinePage - 1)}
                                className="min-h-11 px-4 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 disabled:opacity-40"
                            >
                                上一页
                            </button>
                            <span className="text-xs font-mono text-slate-500 inline-flex items-center gap-1.5">
                                {onlineSearch.loading && <Loader2 size={12} className="animate-spin" />}
                                第 {onlinePage} 页
                            </span>
                            <button
                                type="button"
                                disabled={!onlinePagination.hasNextPage || onlineSearch.loading}
                                onClick={() => handleOnlinePageChange(onlinePage + 1)}
                                className="min-h-11 px-4 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 disabled:opacity-40"
                            >
                                下一页
                            </button>
                        </div>
                    )}
                </div>
            ) : isLoading && !(activeTab === 'all' && showOnline) ? (
                <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-3">
                    <div className="w-8 h-8 border-4 border-rose-200 border-t-rose-500 rounded-full animate-spin"></div>
                    <p className="text-xs font-bold animate-pulse">正在搜索...</p>
                </div>
            ) : (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                    {activeTab === 'all' && (
                        <>
                            {isLoading && (
                                <div className="mb-4 py-3 flex items-center justify-center gap-2 text-xs text-slate-400">
                                    <Loader2 size={14} className="animate-spin" />
                                    正在搜索本地曲库…
                                </div>
                            )}

                            {error && (
                                <div role="alert" className="mb-4 rounded-2xl bg-rose-50 border border-rose-100 p-3 text-xs text-rose-600 flex items-center justify-between gap-2">
                                    <span>{error}</span>
                                    <button type="button" onClick={ranked.refresh} className="min-h-10 px-3 rounded-xl bg-white text-rose-600 font-bold shrink-0">重试</button>
                                </div>
                            )}

                            {renderBestMatch()}

                            {data.songs.length > 0 && (
                                <section>
                                    <SectionTitle title="单曲" onClickMore={() => selectTab('songs')} />
                                    {renderSongList(data.songs, 5)}
                                </section>
                            )}

                            {showOnline && !showGlobalEmpty && (
                                <section className="mt-6 first:mt-0" data-testid="mobile-all-online-section">
                                    <SectionTitle
                                        title={`在线曲库${onlinePagination ? `（${onlinePagination.total} 首）` : ''}`}
                                        onClickMore={canShowOnlineMore ? () => selectTab('online') : undefined}
                                    />
                                    {renderOnlineTrackList(onlineTracks, 5, true)}
                                </section>
                            )}

                            {data.artists.length > 0 && (
                                <section className="mt-8">
                                    <SectionTitle title="歌手" />
                                    {renderArtists()}
                                </section>
                            )}

                            {data.albums.length > 0 && (
                                <section className="mt-8">
                                    <SectionTitle title="专辑" onClickMore={() => selectTab('albums')} />
                                    <div className="flex gap-4 overflow-x-auto hide-scrollbar -mx-5 px-5">
                                        {data.albums.slice(0, 6).map((album: any) => (
                                            <div key={album.id} className="w-32 shrink-0">
                                                <div className="aspect-square rounded-2xl bg-slate-200 mb-2 overflow-hidden relative">
                                                    <LazyImage src={album.coverUrl} className="w-full h-full object-cover" />
                                                </div>
                                                <div className="text-xs font-bold text-slate-700 truncate">{album.name}</div>
                                            </div>
                                        ))}
                                    </div>
                                </section>
                            )}

                            {showGlobalEmpty && (
                                <div data-testid="mobile-search-global-empty" className="py-20 text-center text-slate-400">
                                    <Search size={48} className="mx-auto mb-4 opacity-20" />
                                    <p className="font-bold">未找到匹配内容</p>
                                </div>
                            )}
                        </>
                    )}

                    {activeTab === 'songs' && renderSongList(data.songs)}

                    {activeTab === 'artists' && (
                        <div className="grid grid-cols-3 gap-4">
                            {data.artists.map((artist: any) => (
                                <div key={artist.id} className="flex flex-col items-center gap-2">
                                    <div className="w-20 h-20 rounded-full overflow-hidden border-2 border-white shadow-sm bg-slate-100">
                                        <LazyImage src={artist.coverUrl} className="w-full h-full object-cover" />
                                    </div>
                                    <span className="text-xs font-bold text-slate-600 text-center truncate w-full">{artist.name}</span>
                                </div>
                            ))}
                        </div>
                    )}

                    {activeTab === 'albums' && renderAlbums()}
                </div>
            )}

            {error && activeTab !== 'all' && (
                <div role="alert" className="text-center text-red-500 mt-4">
                    {error}
                    <button type="button" onClick={ranked.refresh} className="ml-2 underline">重试</button>
                </div>
            )}
            {activeTab !== 'online' && (
                <SearchPagination pagination={pagination} category={activeTab} busy={isLoading} onPage={setPage} />
            )}

            {/* Online Track Action Sheet (strictly preview-scoped actions, no library-only entries) */}
            {onlineActionTrack && (
                <div
                    className="fixed inset-0 z-[240] flex items-end justify-center bg-black/50 backdrop-blur-sm"
                    onClick={() => setOnlineActionTrack(null)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label="在线曲目操作"
                        data-testid="mobile-online-action-sheet"
                        className="w-full max-w-lg rounded-t-[28px] bg-white text-slate-900 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-2 shadow-2xl"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                            <div className="min-w-0 pr-3">
                                <div className="text-sm font-black text-slate-800 truncate">{onlineActionTrack.title}</div>
                                <div className="text-xs text-slate-500 truncate">{onlineActionTrack.artist} · 在线试听</div>
                            </div>
                            <button
                                type="button"
                                aria-label="关闭在线曲目操作"
                                onClick={() => setOnlineActionTrack(null)}
                                className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-slate-400"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={() => {
                                const target = onlineActionTrack;
                                setOnlineActionTrack(null);
                                void handlePlayOnlineTrack(target);
                            }}
                            className="w-full min-h-12 px-4 rounded-xl bg-slate-50 active:bg-slate-100 text-sm font-bold text-slate-800 flex items-center gap-3"
                        >
                            <Play size={16} /> 立即试听
                        </button>
                        <button
                            type="button"
                            onClick={() => handleQueueOnlineTrack(onlineActionTrack, true)}
                            className="w-full min-h-12 px-4 rounded-xl bg-slate-50 active:bg-slate-100 text-sm font-bold text-slate-800 flex items-center gap-3"
                        >
                            <ListPlus size={16} /> 下一首播放
                        </button>
                        <button
                            type="button"
                            onClick={() => handleQueueOnlineTrack(onlineActionTrack, false)}
                            className="w-full min-h-12 px-4 rounded-xl bg-slate-50 active:bg-slate-100 text-sm font-bold text-slate-800 flex items-center gap-3"
                        >
                            <ListPlus size={16} /> 加入播放队列
                        </button>
                        {canTransfer && (
                            <button
                                type="button"
                                onClick={() => {
                                    const item = buildTransferItemFromTrack(onlineActionTrack);
                                    setOnlineActionTrack(null);
                                    setTransferItem(item);
                                }}
                                className="w-full min-h-12 px-4 rounded-xl bg-blue-50 active:bg-blue-100 text-sm font-bold text-blue-700 flex items-center gap-3"
                            >
                                <CloudDownload size={16} /> 转存到个人库
                            </button>
                        )}
                    </div>
                </div>
            )}

            <MobileTransferSheet
                isOpen={Boolean(transferItem)}
                item={transferItem}
                onClose={() => setTransferItem(null)}
                onViewTasks={onOpenTransfers}
                onToast={showToast}
            />
        </div>
    );
};
