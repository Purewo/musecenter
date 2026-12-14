import { usePlayerState } from '../../hooks/usePlayerSubscriptions';
import type { SongContextHandler } from '../../utils/playbackInteractions';
import { useSongMetadataUpdates } from '../../hooks/useSongMetadataUpdates';
import { useRankedSearch } from '../../hooks/useRankedSearch';
import { SearchPagination } from '../SearchPagination';
import type { SearchPage } from '../../types';

import React, { useState, useEffect, useMemo } from 'react';
import { Song } from '../../types';
import { apiClient, mapApiSongToSong, resolveFileUrl } from '../../utils/apiClient';
import { LazyImage } from '../common/LazyImage';
import { 
    Play, 
    User, 
    Disc, 
    ListMusic, 
    Sparkles, 
    ChevronRight, 
    Music, 
    MoreHorizontal,
    LayoutGrid,
    Heart,
    Search
} from 'lucide-react';

interface MobileSearchResultsProps {
    query: string;
    onPlay: (song: Song, context?: Song[]) => void;
    onContextMenu?: SongContextHandler;
    onSearchClick?: () => void; // New Prop
}

type Tab = 'all' | 'songs' | 'artists' | 'albums';

const JellyTab = ({ label, isActive, onClick }: { label: string, isActive: boolean, onClick: () => void }) => (
    <button
        onClick={onClick}
        className={`
            relative px-4 py-2 rounded-full text-xs font-bold transition-all duration-300 shrink-0
            ${isActive 
                ? 'bg-gradient-to-r from-rose-400 to-pink-500 text-white shadow-lg shadow-rose-200 scale-105' 
                : 'bg-transparent text-slate-500 hover:bg-white/50'
            }
        `}
    >
        {label}
        {/* Active Indicator Dot */}
        {isActive && <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 bg-rose-400 rounded-full opacity-0"></div>}
    </button>
);

const SectionTitle = ({ title, icon: Icon, onClickMore }: any) => (
    <div className="flex items-center justify-between mb-3 px-1 mt-6 first:mt-0">
        <h3 className="text-base font-black text-slate-800 flex items-center gap-2">
            <span className="w-1.5 h-5 bg-rose-400 rounded-full"></span>
            {title}
        </h3>
        {onClickMore && (
            <button onClick={onClickMore} className="text-xs font-bold text-slate-400 flex items-center gap-1 active:text-rose-500 transition-colors">
                更多 <ChevronRight size={14} />
            </button>
        )}
    </div>
);

export const MobileSearchResults: React.FC<MobileSearchResultsProps> = ({ query, onPlay, onContextMenu, onSearchClick }) => {
    const { currentSong, isPlaying } = usePlayerState();
    const [activeTab, setActiveTab] = useState<Tab>('all');
    const [data, setData] = useState<{ songs: Song[], artists: any[], albums: any[], playlists: any[] }>({ 
        songs: [], artists: [], albums: [], playlists: [] 
    });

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
                    {/* Background Decor */}
                    <div className="absolute top-0 right-0 w-32 h-32 bg-white/40 rounded-full blur-2xl -translate-y-10 translate-x-10 pointer-events-none"></div>
                    <div className="absolute bottom-0 left-0 w-24 h-24 bg-white/30 rounded-full blur-2xl translate-y-8 -translate-x-8 pointer-events-none"></div>

                    <div className="relative z-10 flex items-center gap-5">
                        <div className={`w-20 h-20 shrink-0 bg-white shadow-sm overflow-hidden border-2 border-white ${isArtist ? 'rounded-full' : 'rounded-2xl'}`}>
                            {item.coverUrl ? (
                                <LazyImage src={item.coverUrl} className="w-full h-full object-cover" />
                            ) : (
                                <div className="w-full h-full flex items-center justify-center"><Music size={24} className="text-slate-300"/></div>
                            )}
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider mb-2 text-white shadow-sm ${isArtist ? 'bg-blue-400' : 'bg-blue-400'}`}>
                                {isArtist ? '歌手' : '歌曲'}
                            </div>
                            <h3 className="text-2xl font-black leading-tight truncate mb-1 text-slate-800">{item.name || item.title}</h3>
                            <p className="text-slate-500 text-xs font-bold truncate">
                                {isArtist ? `热门歌手` : `${item.artist} • ${item.album}`}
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
                {list.map((song, idx) => (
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
                            onClick={(e) => { e.stopPropagation(); onContextMenu && onContextMenu(e, song, data.songs); }}
                            className="p-2 text-slate-300 active:text-slate-600 rounded-full"
                        >
                            <MoreHorizontal size={20} />
                        </button>
                    </div>
                ))}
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

    // --- Main Render ---
    return (
        <div className="pt-6 pb-32 px-5 h-full overflow-y-auto custom-scrollbar bg-[#f8fafc]">
            
            {/* Header (Copied from MobileHome) */}
            <div className="flex items-center justify-between mb-6">
                <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 bg-gradient-to-tr from-blue-500 to-blue-500 rounded-xl flex items-center justify-center text-white shadow-lg shadow-blue-200/50">
                        <Music size={18} className="fill-white/20" />
                    </div>
                    <div>
                        <span className="text-xl font-black text-slate-800 tracking-tight block leading-none">MuseCenter</span>
                        <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block mt-0.5">私有云</span>
                    </div>
                </div>
                
                <div className="flex items-center gap-3">
                    <button 
                        onClick={onSearchClick} 
                        className="w-10 h-10 bg-white rounded-full flex items-center justify-center text-slate-400 shadow-sm border border-slate-100 active:scale-90 transition-transform active:bg-slate-50"
                    >
                        <Search size={20} />
                    </button>
                    <div className="w-10 h-10 rounded-full bg-slate-200 overflow-hidden border-2 border-white shadow-sm shrink-0">
                        <img src="https://picsum.photos/id/64/100/100" className="w-full h-full object-cover" loading="lazy" />
                    </div>
                </div>
            </div>
            
            {/* Tabs - Centered & Blended */}
            <div className="sticky top-0 z-30 py-3 bg-[#f8fafc]/95 backdrop-blur-xl flex justify-center items-center gap-1.5 mb-4 -mx-5 px-5">
                <div className="bg-slate-200/50 p-1 rounded-full flex items-center">
                    <JellyTab label="全部" isActive={activeTab === 'all'} onClick={() => selectTab('all')} />
                    <JellyTab label="单曲" isActive={activeTab === 'songs'} onClick={() => selectTab('songs')} />
                    <JellyTab label="歌手" isActive={activeTab === 'artists'} onClick={() => selectTab('artists')} />
                    <JellyTab label="专辑" isActive={activeTab === 'albums'} onClick={() => selectTab('albums')} />
                </div>
            </div>

            {loading ? (
                <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-3">
                    <div className="w-8 h-8 border-4 border-rose-200 border-t-rose-500 rounded-full animate-spin"></div>
                    <p className="text-xs font-bold animate-pulse">正在搜索...</p>
                </div>
            ) : (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                    
                    {activeTab === 'all' && (
                        <>
                            {renderBestMatch()}
                            
                            {data.songs.length > 0 && (
                                <section>
                                    <SectionTitle title="单曲" onClickMore={() => selectTab('songs')} />
                                    {renderSongList(data.songs, 5)}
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

                            {data.songs.length === 0 && data.artists.length === 0 && (
                                <div className="py-20 text-center text-slate-400">
                                    <Search size={48} className="mx-auto mb-4 opacity-20" />
                                    <p className="font-bold">未找到结果</p>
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
          {error && <div role="alert" className="text-center text-red-500">{error}<button onClick={ranked.refresh}>重试</button></div>}
      <SearchPagination pagination={pagination} category={activeTab} busy={isLoading} onPage={setPage} />
    </div>
    );
};
