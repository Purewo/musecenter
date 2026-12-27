import type { SongContextHandler } from '../utils/playbackInteractions';
import { useSearchResultsNavigation, useSearchResultsScroll } from '../hooks/useSearchResultsNavigation';
import { useRankedSearch } from '../hooks/useRankedSearch';
import { SearchPagination } from './SearchPagination';
import type { SearchPage } from '../types';
import { useSongMetadataUpdates } from '../hooks/useSongMetadataUpdates';
import { songMetadataUpdates } from '../utils/songMetadataUpdates';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Song, View } from '../types';
import { SongList } from './SongList';
import { 
    Play, 
    User, 
    LayoutGrid, 
    Loader2, 
    AlertCircle, 
    RefreshCw, 
    ChevronRight, 
    Music, 
    Disc, 
    ListMusic, 
    Sparkles, 
    Zap,
    Heart,
    Search
} from 'lucide-react';
import { apiClient, mapApiSongToSong, resolveFileUrl } from '../utils/apiClient';
import { LazyImage } from './common/LazyImage';
import { Cloud, ChevronLeft } from 'lucide-react';
import { useKugouStatus, useWebUpgrade } from '../contexts/WebUpgradeContext';
import { useKugouSearch } from '../hooks/useWebUpgradeQueries';
import { useToast } from '../contexts/ToastContext';
import { KugouOnlineTrackList } from './kugou/KugouOnlineTrackList';
import { KugouTransferModal } from './kugou/KugouTransferModal';
import type { KugouTrack } from '../webUpgradeTypes';

interface SearchResultsProps {
  query: string;
  currentSongId: string | null;
  isPlaying: boolean;
  onPlay: (song: Song, openPlayer?: boolean, context?: Song[]) => void;
  onContextMenu: SongContextHandler;
  onToggleLike?: (song: Song) => Promise<boolean | null> | void;
  onNavigateTransfers?: () => void;
}

type Tab = 'all' | 'songs' | 'artists' | 'albums' | 'playlists' | 'online';

interface SearchData {
    songs: Song[];
    artists: any[];
    albums: any[];
    playlists: any[];
}

// --- Extracted Components (Stable References) ---

const CuteTab = ({ id, label, icon: Icon, activeTab, onClick }: { id: Tab, label: string, icon: any, activeTab: Tab, onClick: (id: Tab) => void }) => (
    <button
      type="button"
      role="tab"
      aria-selected={activeTab === id}
      onClick={() => onClick(id)}
      className={`
          relative flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-bold transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400
          ${activeTab === id 
              ? 'bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-lg shadow-pink-200 transform scale-105' 
              : 'bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700 shadow-sm border border-slate-100'
          }
      `}
    >
      <Icon size={16} className={activeTab === id ? 'fill-white/20' : ''} />
      {label}
    </button>
);

const SectionHeader = ({ title, moreAction }: { title: string, moreAction?: () => void }) => (
    <div className="flex items-center justify-between mb-4 mt-8 px-1">
        <h3 className="text-xl font-black text-slate-800 flex items-center gap-2">
            <span className="w-2 h-6 bg-rose-400 rounded-full inline-block"></span>
            {title}
        </h3>
        {moreAction && (
            <button onClick={moreAction} className="text-xs font-bold text-slate-400 hover:text-rose-500 flex items-center gap-1 transition-colors bg-white px-3 py-1.5 rounded-full shadow-sm border border-slate-100">
                更多 <ChevronRight size={12} />
            </button>
        )}
    </div>
);

const computeOnlinePageSize = (containerHeight: number) => {
    // Account for header, tabs, card chrome, and floating pagination dock below the card
    const overhead = 448;
    const rowHeight = 66;
    const rows = Math.floor((containerHeight - overhead) / rowHeight);
    return Math.max(5, Math.min(18, rows));
};

const buildPageNumbers = (current: number, total: number): Array<number | 'ellipsis'> => {
    if (total <= 7) {
        return Array.from({ length: total }, (_, i) => i + 1);
    }
    const pages: Array<number | 'ellipsis'> = [1];
    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);
    if (start > 2) pages.push('ellipsis');
    for (let p = start; p <= end; p++) pages.push(p);
    if (end < total - 1) pages.push('ellipsis');
    pages.push(total);
    return pages;
};

export const SearchResults: React.FC<SearchResultsProps> = ({
  query,
  currentSongId,
  isPlaying,
  onPlay,
  onContextMenu,
  onToggleLike,
  onNavigateTransfers
}) => {
  const ranked = useRankedSearch('complete');
  const navigation = useSearchResultsNavigation<Tab>('desktop', query, ranked.target);
  const { tab: activeTab, page, onlinePage, selectTab, setPage, setOnlinePage } = navigation;
  const [transferTrack, setTransferTrack] = useState<KugouTrack | null>(null);
  const [onlinePageSize, setOnlinePageSize] = useState<number>(() => {
      if (typeof window !== 'undefined' && typeof window.innerHeight === 'number') {
          return computeOnlinePageSize(Math.max(480, window.innerHeight - 144));
      }
      return 8;
  });
  const core = useWebUpgrade();
  const { showToast } = useToast();
  const kugouStatus = useKugouStatus(true);
  const isOnlineBound = kugouStatus.data?.bound === true;
  const canTransfer = kugouStatus.data?.capabilities.canTransfer === true;
  useEffect(() => {
      const measure = () => {
          const el = navigation.scrollRef.current as { clientHeight?: number } | null;
          const height = el && typeof el.clientHeight === 'number' && el.clientHeight > 0
              ? el.clientHeight
              : (typeof window !== 'undefined' && typeof window.innerHeight === 'number'
                  ? Math.max(480, window.innerHeight - 144)
                  : 760);
          const nextSize = computeOnlinePageSize(height);
          setOnlinePageSize(prev => (prev === nextSize ? prev : nextSize));
      };
      measure();
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('resize', measure);
      }
      let observer: ResizeObserver | null = null;
      const el = navigation.scrollRef.current;
      if (typeof ResizeObserver !== 'undefined' && typeof Element !== 'undefined' && el instanceof Element) {
          observer = new ResizeObserver(measure);
          observer.observe(el);
      }
      return () => {
          if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
              window.removeEventListener('resize', measure);
          }
          observer?.disconnect();
      };
  }, [navigation.scrollRef]);
  const kugouSearch = useKugouSearch(
      query,
      onlinePage,
      isOnlineBound && (activeTab === 'all' || activeTab === 'online'),
      navigation.scope,
      onlinePageSize,
  );
  const onlineTracks = kugouSearch.data?.list ?? [];
  const onlinePagination = kugouSearch.data?.pagination ?? null;
  useEffect(() => { if (kugouStatus.data?.bound === false && activeTab === 'online') selectTab('all'); }, [kugouStatus.data, activeTab]);
  const handlePlayOnlineTrack = async (track: KugouTrack) => {
      try { await core.playPreview(track, undefined, onlineTracks); }
      catch (err: any) { showToast(err?.message || '在线试听启动失败', 'error'); }
  };
  const handleQueueOnlineTrack = (track: KugouTrack, next: boolean) => {
      try { core.queuePreview(track, undefined, next); showToast(next ? '已添加到下一首播放' : '已加入播放队列', next ? 'play_next' : 'success'); }
      catch (err: any) { showToast(err?.message || '加入队列失败', 'error'); }
  };

  const current = ranked.resultQuery === query && ranked.page === page;
  const result = current ? ranked.data as SearchPage | null : null;
  const isLoading = ranked.status === 'loading' || !current;
  const error = current ? ranked.error : null;
  const pagination = result?.pagination;
  const saveScroll = useSearchResultsScroll(navigation,
      activeTab === 'online' ? !!kugouSearch.data : !!result && (activeTab !== 'all' || !isOnlineBound || !kugouSearch.loading));
  useEffect(() => { ranked.query(query, page); }, [query, page, ranked.query]);
  useEffect(() => { setTransferTrack(null); }, [navigation.scope]);
  const data = useMemo<SearchData>(() => {
      const normalize = (item: any) => ({ ...item, coverUrl: resolveFileUrl(item.coverUrl ?? item.cover ?? item.avatar ?? item.picUrl) });
      return { songs: (result?.songs || []).map(mapApiSongToSong), artists: (result?.artists || []).map(normalize),
          albums: (result?.albums || []).map(normalize), playlists: (result?.playlists || []).map(normalize) };
  }, [result]);
  const fetchResults = ranked.refresh;
  useSongMetadataUpdates(() => ranked.refresh());
  const bestMatch = useMemo(() => {
      if (data.artists.length > 0) {
          const exactArtist = data.artists.find(a => a.name.toLowerCase() === query.toLowerCase());
          if (exactArtist) return { type: 'artist', data: exactArtist };
          if (data.artists.length > 0) return { type: 'artist', data: data.artists[0] };
      }
      if (data.songs.length > 0) {
          return { type: 'song', data: data.songs[0] };
      }
      return null;
  }, [data, query]);

  const handleOnlinePageChange = (nextPage: number) => {
      setOnlinePage(nextPage);
      navigation.scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const localSongsTotal = pagination?.songs.total ?? data.songs.length;
  const localArtistsTotal = pagination?.artists.total ?? data.artists.length;
  const hasLocalHits = data.songs.length > 0 || data.artists.length > 0 || data.albums.length > 0 || data.playlists.length > 0;
  const isGlobalEmpty = !isLoading && !error && !hasLocalHits && !!result && !!kugouStatus.data && (!isOnlineBound || (!kugouSearch.loading && !kugouSearch.error && !!kugouSearch.data && onlineTracks.length === 0));
  const onlineTotalPages = onlinePagination
      ? Math.max(
            onlinePagination.totalPages ?? Math.ceil((onlinePagination.total || 0) / onlinePageSize),
            onlinePagination.hasNextPage ? onlinePage + 1 : onlinePage,
            1,
        )
      : 1;
  const showOnlinePagination = Boolean(onlinePagination && (onlineTotalPages > 1 || onlinePage > 1 || onlinePagination.hasNextPage));
  const onlineStartIndex = (onlinePage - 1) * onlinePageSize;

  const renderOnlinePagination = () => {
      if (!showOnlinePagination) return null;
      const pages = buildPageNumbers(onlinePage, onlineTotalPages);
      return (
          <nav aria-label="在线搜索分页" className="mt-5 mb-1 flex items-center justify-center">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/90 backdrop-blur-xl px-2.5 py-2 shadow-[0_12px_32px_-8px_rgba(37,99,235,0.18),0_2px_10px_rgba(15,23,42,0.06)] ring-1 ring-slate-200/80">
                  <button
                      type="button"
                      aria-label="上一页"
                      title="上一页"
                      disabled={onlinePage <= 1 || kugouSearch.loading}
                      onClick={() => handleOnlinePageChange(onlinePage - 1)}
                      className="group flex h-9 w-9 items-center justify-center rounded-full bg-slate-50 text-slate-600 ring-1 ring-slate-200/80 transition-all duration-200 hover:scale-105 hover:bg-blue-50 hover:text-blue-600 hover:ring-blue-300/80 hover:shadow-[0_4px_14px_-2px_rgba(59,130,246,0.35)] active:scale-95 disabled:pointer-events-none disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                  >
                      <ChevronLeft size={16} className="transition-transform duration-200 group-hover:-translate-x-0.5" />
                      <span className="sr-only">上一页</span>
                  </button>
                  <div className="flex items-center gap-1 px-1">
                      {pages.map((item, idx) =>
                          item === 'ellipsis' ? (
                              <span key={`e-${idx}`} className="flex h-9 w-6 items-center justify-center text-xs font-bold text-slate-300 select-none">•••</span>
                          ) : (
                              <button
                                  key={item}
                                  type="button"
                                  disabled={kugouSearch.loading || item === onlinePage}
                                  aria-current={item === onlinePage ? 'page' : undefined}
                                  onClick={() => handleOnlinePageChange(item)}
                                  className={`flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold tabular-nums transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                      item === onlinePage
                                          ? 'scale-105 bg-gradient-to-br from-blue-500 via-blue-600 to-indigo-600 text-white shadow-[0_6px_18px_-3px_rgba(37,99,235,0.6)] ring-2 ring-blue-200/90'
                                          : 'text-slate-500 ring-1 ring-transparent hover:scale-105 hover:bg-blue-50/90 hover:text-blue-600 hover:ring-blue-200/80 active:scale-95'
                                  }`}
                              >
                                  {item}
                              </button>
                          )
                      )}
                  </div>
                  <button
                      type="button"
                      aria-label="下一页"
                      title="下一页"
                      disabled={(!onlinePagination?.hasNextPage && onlinePage >= onlineTotalPages) || kugouSearch.loading}
                      onClick={() => handleOnlinePageChange(onlinePage + 1)}
                      className="group flex h-9 w-9 items-center justify-center rounded-full bg-slate-50 text-slate-600 ring-1 ring-slate-200/80 transition-all duration-200 hover:scale-105 hover:bg-blue-50 hover:text-blue-600 hover:ring-blue-300/80 hover:shadow-[0_4px_14px_-2px_rgba(59,130,246,0.35)] active:scale-95 disabled:pointer-events-none disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                  >
                      <ChevronRight size={16} className="transition-transform duration-200 group-hover:translate-x-0.5" />
                      <span className="sr-only">下一页</span>
                  </button>
              </div>
          </nav>
      );
  };
  const headerSummary = useMemo(() => {
      const parts: string[] = [];
      if (isLoading) parts.push('本地搜索中…');
      else if (error) parts.push('本地搜索失败');
      else if (localSongsTotal === 0 && localArtistsTotal === 0) parts.push('本地无匹配');
      else parts.push(`本地 ${localSongsTotal} 首歌曲 · ${localArtistsTotal} 位歌手`);

      if (isOnlineBound) {
          if (kugouSearch.loading && !kugouSearch.data) parts.push('在线搜索中…');
          else if (kugouSearch.error) parts.push('在线加载失败');
          else if (onlinePagination) parts.push(onlinePagination.total > 0 ? `在线 ${onlinePagination.total} 首` : '在线无匹配');
          else if (onlineTracks.length > 0) parts.push(`在线 ${onlineTracks.length} 首`);
      }
      return parts.join(' · ');
  }, [isLoading, error, localSongsTotal, localArtistsTotal, isOnlineBound, kugouSearch.loading, kugouSearch.data, kugouSearch.error, onlinePagination, onlineTracks.length]);

  const handleLocalLike = async (song: Song) => {
      if (!onToggleLike) return;
      const newStatus = await onToggleLike(song);
      if (newStatus !== null && newStatus !== undefined) ranked.refresh();
  };

  // --- Renderers ---

  const renderBestMatch = () => {
      if (!bestMatch) return null;
      const isArtist = bestMatch.type === 'artist';
      const item = bestMatch.data;
      const imgUrl = item.coverUrl;

      return (
          <div className="mb-8 animate-in slide-in-from-bottom-4 duration-500">
              <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-3 flex items-center gap-1.5">
                  <Sparkles size={14} className="text-yellow-400 fill-yellow-400" /> 最佳匹配
              </h3>
              <div 
                onClick={() => !isArtist && onPlay(item, true, data.songs)}
                // Removed hover:scale-[1.01], added hover:shadow-md
                className={`
                    relative overflow-hidden rounded-[32px] p-6 cursor-pointer group transition-shadow duration-300 hover:shadow-md
                    ${isArtist ? 'bg-gradient-to-br from-blue-100 to-blue-100' : 'bg-gradient-to-br from-blue-100 to-cyan-100'}
                `}
              >
                  {/* Decorative Blobs */}
                  <div className="absolute top-0 right-0 w-64 h-64 bg-white/40 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2"></div>
                  <div className="absolute bottom-0 left-0 w-48 h-48 bg-white/30 rounded-full blur-2xl translate-y-1/3 -translate-x-1/3"></div>

                  <div className="relative z-10 flex items-center gap-6">
                      <div className={`
                          w-24 h-24 shrink-0 shadow-lg border-4 border-white overflow-hidden bg-white
                          ${isArtist ? 'rounded-full' : 'rounded-2xl'}
                      `}>
                          {imgUrl ? (
                              <LazyImage src={imgUrl} className="w-full h-full object-cover" />
                          ) : (
                              <div className="w-full h-full flex items-center justify-center text-slate-300">
                                  {isArtist ? <User size={40} /> : <Music size={40} />}
                              </div>
                          )}
                      </div>
                      
                      <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-3 mb-1">
                              <span className={`text-[10px] font-black text-white px-2 py-0.5 rounded-full uppercase tracking-wider shadow-sm ${isArtist ? 'bg-blue-400' : 'bg-blue-400'}`}>
                                  {isArtist ? '歌手' : '歌曲'}
                              </span>
                          </div>
                          <h2 className="text-3xl font-black text-slate-800 truncate mb-1">
                              {item.name || item.title}
                          </h2>
                          <div className="text-slate-500 font-bold text-sm flex items-center gap-2">
                              {isArtist ? (
                                  <span>{item.songCount ? `${item.songCount} 首歌曲` : '热门歌手'}</span>
                              ) : (
                                  <>
                                    <span>{item.artist}</span>
                                    <span className="w-1 h-1 bg-slate-300 rounded-full"></span>
                                    <span>{item.album}</span>
                                  </>
                              )}
                          </div>
                      </div>

                      {!isArtist && (
                          <div className="w-12 h-12 bg-blue-600 rounded-full flex items-center justify-center text-white shadow-lg shadow-blue-300 group-hover:scale-110 transition-transform">
                              <Play size={20} className="fill-current ml-1" />
                          </div>
                      )}
                  </div>
              </div>
          </div>
      );
  };

  const renderArtists = (limit?: number) => {
      const list = limit ? data.artists.slice(0, limit) : data.artists;
      if (list.length === 0) return null;

      return (
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4 animate-in fade-in duration-500">
              {list.map((artist: any) => (
                  // Removed hover:-translate-y-1
                  <div key={artist.id} className="group flex flex-col items-center gap-3 p-4 bg-white rounded-[24px] shadow-sm hover:shadow-md transition-shadow cursor-pointer border border-slate-50">
                      <div className="w-24 h-24 rounded-full overflow-hidden shadow-md border-2 border-white group-hover:border-blue-200 transition-colors bg-blue-50">
                          {artist.coverUrl ? (
                              <LazyImage src={artist.coverUrl} className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" />
                          ) : (
                              <div className="w-full h-full flex items-center justify-center text-blue-300"><User size={32} /></div>
                          )}
                      </div>
                      <div className="text-center">
                          <div className="font-bold text-slate-800 text-sm truncate max-w-[120px]">{artist.name}</div>
                          {artist.songCount && <div className="text-xs text-slate-400 font-medium">{artist.songCount} 首歌曲</div>}
                      </div>
                  </div>
              ))}
          </div>
      );
  };

  const renderAlbums = (limit?: number) => {
      const list = limit ? data.albums.slice(0, limit) : data.albums;
      if (list.length === 0) return null;

      return (
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-6 animate-in fade-in duration-500">
              {list.map((album: any) => (
                  // Removed hover:-translate-y-1
                  <div key={album.id} className="group cursor-pointer">
                      <div className="aspect-square rounded-[24px] overflow-hidden shadow-lg mb-3 relative bg-slate-100 group-hover:shadow-xl transition-shadow duration-300">
                          {album.coverUrl ? (
                              <LazyImage src={album.coverUrl} className="w-full h-full object-cover" />
                          ) : (
                              <div className="w-full h-full bg-blue-50 flex items-center justify-center text-blue-200"><Disc size={40} /></div>
                          )}
                          <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center backdrop-blur-[1px]">
                              <div className="w-10 h-10 bg-white/90 rounded-full flex items-center justify-center shadow-sm transform scale-50 group-hover:scale-100 transition-transform">
                                  <ChevronRight size={20} className="text-slate-800" />
                              </div>
                          </div>
                      </div>
                      <h4 className="font-bold text-slate-800 text-sm truncate px-1 group-hover:text-blue-600 transition-colors">{album.name || album.title}</h4>
                      <p className="text-xs text-slate-400 font-medium truncate px-1">{album.artist}</p>
                  </div>
              ))}
          </div>
      );
  };

  const renderPlaylists = (limit?: number) => {
      const list = limit ? data.playlists.slice(0, limit) : data.playlists;
      if (list.length === 0) return null;

      return (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 animate-in fade-in duration-500">
              {list.map((pl: any) => (
                  <div key={pl.id} className="flex gap-3 p-3 bg-white rounded-2xl border border-slate-100 shadow-sm hover:shadow-md transition-shadow cursor-pointer group hover:border-pink-100">
                      <div className="w-14 h-14 rounded-xl overflow-hidden shrink-0 bg-slate-100 relative">
                          {pl.coverUrl ? (
                              <LazyImage src={pl.coverUrl} className="w-full h-full object-cover" />
                          ) : (
                              <div className="w-full h-full bg-pink-50 flex items-center justify-center text-pink-300"><ListMusic size={24} /></div>
                          )}
                      </div>
                      <div className="flex flex-col justify-center min-w-0">
                          <div className="font-bold text-slate-800 text-sm truncate group-hover:text-pink-500 transition-colors">{pl.name}</div>
                          <div className="text-xs text-slate-400 font-medium">{pl.trackCount} 首歌曲</div>
                      </div>
                  </div>
              ))}
          </div>
      );
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#f8fafc] overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-500">
      <KugouTransferModal isOpen={!!transferTrack} items={transferTrack ? [{ hash: transferTrack.hash, albumId: transferTrack.albumId, albumAudioId: transferTrack.albumAudioId, duration: transferTrack.duration, title: transferTrack.title, artist: transferTrack.artist, album: transferTrack.album, year: transferTrack.year, coverUrl: transferTrack.coverUrl }] : []} onClose={() => setTransferTrack(null)} onNavigateTransfers={onNavigateTransfers} />
      <div ref={navigation.scrollRef} onScroll={saveScroll} className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden custom-scrollbar">
        <div className="px-6 pt-5 pb-4 md:px-8 md:pt-6 md:pb-5 max-w-7xl mx-auto w-full">
            
            {/* Header Title */}
            <div className="flex flex-col gap-1 mb-4">
                <div className="text-xs font-black text-slate-400 uppercase tracking-widest pl-1">搜索结果</div>
                <h1 className="text-4xl font-black text-slate-800 flex items-center gap-3 truncate">
                    "{query}"
                    {isLoading && <Loader2 size={28} className="animate-spin text-rose-400" />}
                </h1>
                <p className="text-sm font-medium text-slate-400 pl-1">{headerSummary}</p>
            </div>

            {/* Standalone Local Error State */}
            {error && !isOnlineBound && (
                <div role="alert" className="flex flex-col items-center justify-center h-64 bg-white rounded-[32px] shadow-sm border border-slate-100 mx-auto max-w-lg mt-8 p-8 text-center">
                    <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center text-red-400 mb-4 animate-bounce">
                        <AlertCircle size={32} />
                    </div>
                    <h3 className="text-xl font-black text-slate-800 mb-2">本地搜索失败</h3>
                    <p className="text-slate-400 text-sm font-medium mb-6">{error}</p>
                    <button 
                        type="button"
                        onClick={fetchResults}
                        className="flex items-center gap-2 bg-slate-800 hover:bg-black text-white px-6 py-3 rounded-xl font-bold transition-all shadow-lg active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                    >
                        <RefreshCw size={18} /> 重试
                    </button>
                </div>
            )}

            {/* Content */}
            {((!error && !isLoading) || activeTab === 'online' || activeTab === 'all' && isOnlineBound) && (
                <>
                    {/* Tabs - Sticky Top */}
                    <div role="tablist" aria-label="搜索分类" className="flex flex-wrap items-center gap-3 mb-5 sticky top-0 bg-[#f8fafc]/95 backdrop-blur-sm z-20 py-2 -mx-2 px-2">
                        <CuteTab id="all" label="全部" icon={LayoutGrid} activeTab={activeTab} onClick={selectTab} />
                        <CuteTab id="songs" label="单曲" icon={Music} activeTab={activeTab} onClick={selectTab} />
                        <CuteTab id="artists" label="歌手" icon={User} activeTab={activeTab} onClick={selectTab} />
                        <CuteTab id="albums" label="专辑" icon={Disc} activeTab={activeTab} onClick={selectTab} />
                        <CuteTab id="playlists" label="歌单" icon={ListMusic} activeTab={activeTab} onClick={selectTab} />
                        {isOnlineBound && <CuteTab id="online" label="在线" icon={Cloud} activeTab={activeTab} onClick={selectTab} />}
                    </div>

                    {/* All / Overview Tab */}
                    {activeTab === 'all' && (
                        <div className="space-y-2">
                            {error && (
                                <div role="alert" className="mb-6 flex items-center justify-between gap-4 rounded-2xl border border-rose-100 bg-white px-5 py-4 shadow-sm">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <AlertCircle size={18} className="text-rose-500 shrink-0" />
                                        <span className="truncate text-sm font-medium text-slate-600">本地搜索失败：{error}</span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={fetchResults}
                                        className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-slate-800 px-4 py-1.5 text-xs font-bold text-white hover:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                                    >
                                        <RefreshCw size={12} /> 重试
                                    </button>
                                </div>
                            )}
                            {!error && renderBestMatch()}

                            {data.songs.length > 0 && (
                                <section className="bg-white rounded-[32px] p-2 shadow-sm border border-slate-100 overflow-hidden">
                                    <div className="px-6 pt-5 pb-2 flex justify-between items-center">
                                        <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                                            <Zap size={18} className="text-blue-500 fill-blue-500" /> 歌曲
                                        </h3>
                                        <button onClick={() => selectTab('songs')} className="text-xs font-bold text-slate-400 hover:text-blue-600 transition-colors">查看全部</button>
                                    </div>
                                    <SongList 
                                        songs={data.songs.slice(0, 5)} 
                                        currentSongId={currentSongId}
                                        isPlaying={isPlaying}
                                        onPlay={(s, o) => onPlay(s, o, data.songs)}
                                        onContextMenu={(event, song) => onContextMenu(event, song, data.songs)}
                                        onToggleLike={handleLocalLike}
                                        stickyHeader={false} // Disable internal sticky to avoid conflict
                                    />
                                </section>
                            )}

                            {data.artists.length > 0 && (
                                <section>
                                    <SectionHeader title="相关歌手" moreAction={() => selectTab('artists')} />
                                    {renderArtists(6)}
                                </section>
                            )}

                            {data.albums.length > 0 && (
                                <section>
                                    <SectionHeader title="相关专辑" moreAction={() => selectTab('albums')} />
                                    {renderAlbums(5)}
                                </section>
                            )}

                            {data.playlists.length > 0 && (
                                <section>
                                    <SectionHeader title="包含歌曲的歌单" moreAction={() => selectTab('playlists')} />
                                    {renderPlaylists(4)}
                                </section>
                            )}

                            {isOnlineBound && !isGlobalEmpty && (
                                <>
                                    <section className={`bg-white rounded-[32px] p-2 shadow-sm border border-slate-100 overflow-hidden ${hasLocalHits ? 'mt-6' : 'mt-1'}`}>
                                        <div className="px-6 pt-4 pb-2.5 flex justify-between items-center">
                                            <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                                                <Cloud size={18} className="text-blue-500" /> 在线曲库{onlinePagination ? `（${onlinePagination.total} 首）` : ''}
                                                {kugouSearch.loading && <Loader2 size={15} className="animate-spin text-blue-400" />}
                                            </h3>
                                            {onlinePagination && onlineTotalPages > 1 && (
                                                <span className="text-xs font-semibold text-slate-400 tabular-nums">
                                                    第 {onlinePage} / {onlineTotalPages} 页
                                                </span>
                                            )}
                                        </div>
                                        {kugouSearch.error ? (
                                            <div role="alert" className="px-6 pb-5 flex items-center justify-between text-xs text-rose-500"><span>在线搜索失败：{String(kugouSearch.error)}</span><button type="button" onClick={() => void kugouSearch.refresh()} className="font-bold text-blue-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded">重试</button></div>
                                        ) : kugouSearch.loading && onlineTracks.length === 0 ? (
                                            <div role="status" className="px-6 pb-6 text-xs text-slate-400 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> 正在搜索在线曲库…</div>
                                        ) : onlineTracks.length === 0 ? (
                                            <div className="px-6 pb-6 text-xs text-slate-400">暂无在线结果</div>
                                        ) : (
                                            <KugouOnlineTrackList tracks={onlineTracks} startIndex={onlineStartIndex} currentSongId={currentSongId} isPlaying={isPlaying} canTransfer={canTransfer} showOnlineBadge={true} onPlayTrack={handlePlayOnlineTrack} onPlayNextTrack={t => handleQueueOnlineTrack(t, true)} onAddTrackToQueue={t => handleQueueOnlineTrack(t, false)} onTransferTrack={t => setTransferTrack(t)} />
                                        )}
                                    </section>
                                    {onlineTracks.length > 0 && renderOnlinePagination()}
                                </>
                            )}

                            {isGlobalEmpty && (
                                <div className="py-20 text-center flex flex-col items-center">
                                    <div className="w-40 h-40 bg-slate-100 rounded-full flex items-center justify-center text-slate-300 mb-6">
                                        <Search size={64} className="opacity-50" />
                                    </div>
                                    <h3 className="text-xl font-bold text-slate-700 mb-2">未找到匹配内容</h3>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Specific Tabs */}
                    {activeTab === 'songs' && (
                        <div className="bg-white rounded-[32px] p-2 shadow-sm border border-slate-100 min-h-[50vh]">
                            <div className="px-6 py-4 flex items-center justify-between border-b border-slate-50">
                                <h3 className="font-bold text-slate-700">共 {pagination?.songs.total ?? data.songs.length} 首歌曲</h3>
                                <button 
                                    onClick={() => data.songs.length > 0 && onPlay(data.songs[0], true, data.songs)}
                                    className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs px-4 py-1.5 rounded-full font-bold transition-all shadow-blue-200 shadow-md active:scale-95"
                                >
                                    <Play size={12} fill="currentColor" /> 播放全部
                                </button>
                            </div>
                            <SongList 
                                songs={data.songs} 
                                currentSongId={currentSongId}
                                isPlaying={isPlaying}
                                onPlay={(s, o) => onPlay(s, o, data.songs)}
                                onContextMenu={(event, song) => onContextMenu(event, song, data.songs)}
                                onToggleLike={handleLocalLike}
                                stickyHeader={false} // Disable internal sticky
                            />
                        </div>
                    )}

                    {activeTab === 'artists' && (
                        <div className="min-h-[50vh]">
                            {data.artists.length === 0 ? <div className="text-center py-20 text-slate-400 font-bold">没有相关歌手</div> : renderArtists()}
                        </div>
                    )}

                    {activeTab === 'albums' && (
                        <div className="min-h-[50vh]">
                            {data.albums.length === 0 ? <div className="text-center py-20 text-slate-400 font-bold">没有相关专辑</div> : renderAlbums()}
                        </div>
                    )}

                    {activeTab === 'playlists' && (
                        <div className="min-h-[50vh]">
                            {data.playlists.length === 0 ? <div className="text-center py-20 text-slate-400 font-bold">没有相关歌单</div> : renderPlaylists()}
                        </div>
                    )}

                    {activeTab === 'online' && isOnlineBound && (
                        <>
                            <div className="bg-white rounded-[32px] p-2 shadow-sm border border-slate-100">
                                <div className="px-6 py-3.5 flex items-center justify-between border-b border-slate-50">
                                    <h3 className="font-bold text-slate-700 flex items-center gap-2"><Cloud size={16} className="text-blue-500" /> 在线曲库{onlinePagination ? <span className="text-xs font-medium text-slate-400">（共 {onlinePagination.total} 首）</span> : null}</h3>
                                    <div className="flex items-center gap-3">
                                        {onlinePagination && onlineTotalPages > 1 && (
                                            <span className="text-xs font-semibold text-slate-400 tabular-nums">第 {onlinePage} / {onlineTotalPages} 页</span>
                                        )}
                                        <button type="button" onClick={() => void kugouSearch.refresh()} disabled={kugouSearch.loading} className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-blue-600 disabled:opacity-50"><RefreshCw size={13} className={kugouSearch.loading ? 'animate-spin' : ''} /> 刷新</button>
                                    </div>
                                </div>
                                {kugouSearch.error ? (
                                    <div role="alert" className="py-16 text-center space-y-3"><p className="text-sm font-semibold text-rose-500">{String(kugouSearch.error)}</p><button type="button" onClick={() => void kugouSearch.refresh()} className="rounded-full bg-slate-800 px-5 py-2 text-xs font-bold text-white hover:bg-black">重试</button></div>
                                ) : kugouSearch.loading && onlineTracks.length === 0 ? (
                                    <div role="status" className="py-20 flex items-center justify-center gap-2 text-sm text-slate-400"><Loader2 size={18} className="animate-spin text-blue-500" /> 正在搜索在线曲库…</div>
                                ) : onlineTracks.length === 0 ? (
                                    <div className="py-20 text-center text-sm font-bold text-slate-400">暂无在线匹配结果</div>
                                ) : (
                                    <KugouOnlineTrackList tracks={onlineTracks} startIndex={onlineStartIndex} currentSongId={currentSongId} isPlaying={isPlaying} canTransfer={canTransfer} showOnlineBadge={false} onPlayTrack={handlePlayOnlineTrack} onPlayNextTrack={t => handleQueueOnlineTrack(t, true)} onAddTrackToQueue={t => handleQueueOnlineTrack(t, false)} onTransferTrack={t => setTransferTrack(t)} />
                                )}
                            </div>
                            {onlineTracks.length > 0 && renderOnlinePagination()}
                        </>
                    )}
                </>
            )}
        </div>
      </div>
      {activeTab !== 'online' && <SearchPagination pagination={pagination} category={activeTab} busy={isLoading} onPage={setPage} />}
    </div>
  );
};
