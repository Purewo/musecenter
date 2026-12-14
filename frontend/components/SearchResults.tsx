import type { SongContextHandler } from '../utils/playbackInteractions';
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

interface SearchResultsProps {
  query: string;
  currentSongId: string | null;
  isPlaying: boolean;
  onPlay: (song: Song, openPlayer?: boolean, context?: Song[]) => void;
  onContextMenu: SongContextHandler;
  onToggleLike?: (song: Song) => Promise<boolean | null> | void;
}

type Tab = 'all' | 'songs' | 'artists' | 'albums' | 'playlists';

interface SearchData {
    songs: Song[];
    artists: any[];
    albums: any[];
    playlists: any[];
}

// --- Extracted Components (Stable References) ---

const CuteTab = ({ id, label, icon: Icon, activeTab, onClick }: { id: Tab, label: string, icon: any, activeTab: Tab, onClick: (id: Tab) => void }) => (
    <button
      onClick={() => onClick(id)}
      className={`
          relative flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-bold transition-colors duration-200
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

export const SearchResults: React.FC<SearchResultsProps> = ({
  query,
  currentSongId,
  isPlaying,
  onPlay,
  onContextMenu,
  onToggleLike
}) => {
  const [activeTab, setActiveTab] = useState<Tab>('all');
  const [data, setData] = useState<SearchData>({ songs: [], artists: [], albums: [], playlists: [] });

  const ranked = useRankedSearch('complete');
  const [paging, setPaging] = useState({ query, target: ranked.target, page: 1 });
  const page = paging.query === query && paging.target === ranked.target ? paging.page : 1;
  const setPage = (next: number) => setPaging({ query, target: ranked.target, page: next });
  const isLoading = ranked.status === 'loading';
  const loading = isLoading;
  const error = ranked.error;
  const pagination = (ranked.data as SearchPage|null)?.pagination;
  const selectTab = (tab: Tab) => { setActiveTab(tab); setPage(1); };
  useEffect(() => { setPage(1); setActiveTab('all'); }, [query, ranked.target]);
  useEffect(() => { ranked.query(query, page); }, [query, page, ranked.query]);
  useEffect(() => {
      const res = ranked.data as SearchPage|null;
      const normalize = (item: any) => ({ ...item, coverUrl: resolveFileUrl(item.coverUrl ?? item.cover ?? item.avatar ?? item.picUrl) });
      setData({ songs: (res?.songs || []).map(mapApiSongToSong), artists: (res?.artists || []).map(normalize), albums: (res?.albums || []).map(normalize), playlists: (res?.playlists || []).map(normalize) });
  }, [ranked.data]);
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

  const handleLocalLike = async (song: Song) => {
      if (!onToggleLike) return;
      const newStatus = await onToggleLike(song);
      if (newStatus !== null && newStatus !== undefined) {
          setData(prev => ({
              ...prev,
              songs: prev.songs.map(s => s.id === song.id ? { ...s, isFavorite: newStatus === true } : s)
          }));
      }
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
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden custom-scrollbar">
        <div className="p-6 md:p-8 max-w-7xl mx-auto w-full">
            
            {/* Header Title */}
            <div className="flex flex-col gap-1 mb-6">
                <div className="text-xs font-black text-slate-400 uppercase tracking-widest pl-1">搜索结果</div>
                <h1 className="text-4xl font-black text-slate-800 flex items-center gap-3 truncate">
                    "{query}"
                    {isLoading && <Loader2 size={28} className="animate-spin text-rose-400" />}
                </h1>
                {!isLoading && !error && (
                    <p className="text-sm font-medium text-slate-400 pl-1">找到 {pagination?.songs.total ?? data.songs.length} 首歌曲，{data.artists.length} 位歌手</p>
                )}
            </div>

            {/* Error State */}
            {error && (
                <div className="flex flex-col items-center justify-center h-64 bg-white rounded-[32px] shadow-sm border border-slate-100 mx-auto max-w-lg mt-8 p-8 text-center">
                    <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center text-red-400 mb-4 animate-bounce">
                        <AlertCircle size={32} />
                    </div>
                    <h3 className="text-xl font-black text-slate-800 mb-2">哎呀，出错了</h3>
                    <p className="text-slate-400 text-sm font-medium mb-6">{error}</p>
                    <button 
                        onClick={fetchResults}
                        className="flex items-center gap-2 bg-slate-800 hover:bg-black text-white px-6 py-3 rounded-xl font-bold transition-all shadow-lg active:scale-95"
                    >
                        <RefreshCw size={18} /> 再试一次
                    </button>
                </div>
            )}

            {/* Content */}
            {!error && !isLoading && (
                <>
                    {/* Tabs - Sticky Top */}
                    <div className="flex flex-wrap items-center gap-3 mb-8 sticky top-0 bg-[#f8fafc]/95 backdrop-blur-sm z-20 py-2 -mx-2 px-2">
                        <CuteTab id="all" label="全部" icon={LayoutGrid} activeTab={activeTab} onClick={selectTab} />
                        <CuteTab id="songs" label="单曲" icon={Music} activeTab={activeTab} onClick={selectTab} />
                        <CuteTab id="artists" label="歌手" icon={User} activeTab={activeTab} onClick={selectTab} />
                        <CuteTab id="albums" label="专辑" icon={Disc} activeTab={activeTab} onClick={selectTab} />
                        <CuteTab id="playlists" label="歌单" icon={ListMusic} activeTab={activeTab} onClick={selectTab} />
                    </div>

                    {/* All / Overview Tab */}
                    {activeTab === 'all' && (
                        <div className="space-y-2">
                            {renderBestMatch()}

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

                            {data.songs.length === 0 && data.artists.length === 0 && data.albums.length === 0 && (
                                <div className="py-20 text-center flex flex-col items-center">
                                    <div className="w-40 h-40 bg-slate-100 rounded-full flex items-center justify-center text-slate-300 mb-6">
                                        <Search size={64} className="opacity-50" />
                                    </div>
                                    <h3 className="text-xl font-bold text-slate-700 mb-2">什么都没找到...</h3>
                                    <p className="text-slate-400 text-sm">换个关键词试试看？</p>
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
                </>
            )}
        </div>
      </div>
      {error && <div role="alert" className="text-center text-red-500">{error}<button onClick={ranked.refresh}>重试</button></div>}
      <SearchPagination pagination={pagination} category={activeTab} busy={isLoading} onPage={setPage} />
    </div>
  );
};
