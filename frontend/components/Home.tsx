import { songMetadataUpdates } from '../utils/songMetadataUpdates';
import { useSongMetadataUpdates } from '../hooks/useSongMetadataUpdates';
import { collectionIdentity, type AlbumNavigate } from '../utils/albumCover';

import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { Play, Clock, HardDrive, Zap, Disc, Sparkles, Music, ChevronRight, ChevronLeft, RefreshCw, AudioWaveform } from 'lucide-react';
import { Song, View, Album } from '../types';
import { apiClient, mapApiSongToSong, resolveFileUrl } from '../utils/apiClient';
import { LazyImage } from './common/LazyImage';
import { generateCoverStyle, getClayShadow } from '../utils/generativeArt';
import { getConfig } from '../utils/webdav';
import { useStorageSources } from '../hooks/useStorageSources';

// --- Types ---
type SongTier = 'Lo-Fi' | 'Standard' | 'Master';

interface HomeProps {
    onNavigate: (view: View) => void;
    onPlayAlbum: AlbumNavigate;
    // New props for lifted state
    historySongs: Song[];
    historyLoading: boolean;
    isLibrarySyncing: boolean;
}

// --- Helper: Determine Tier ---
const getSongTier = (song: Song): SongTier => {
    if (song.quality?.includes('Hi-Res') || song.quality?.includes('Master') || song.isVip) return 'Master';
    if (!song.coverUrl) return 'Lo-Fi';
    return 'Standard';
};

// --- Extracted Components ---

const DashboardStat = ({ icon: Icon, label, value, color }: any) => (
    // Removed hover:-translate-y-1
    <div className={`flex flex-col items-center justify-center p-4 rounded-[24px] bg-white/60 backdrop-blur-sm border border-white/60 shadow-sm min-w-[90px] flex-1 transform transition-shadow duration-300 hover:shadow-md`}>
        <div className={`p-2 rounded-2xl mb-2 ${color} bg-opacity-10 text-slate-700`}>
            <Icon size={18} className={color.replace('bg-', 'text-')} />
        </div>
        <div className="text-lg font-black text-slate-800">{value}</div>
        <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">{label}</div>
    </div>
);

// --- Component: Tiered Music Card ---
interface MusicCardProps {
    song: Song;
    onClick: () => void;
    tier?: SongTier;
    className?: string;
}

const MusicCard: React.FC<MusicCardProps> = ({ song, onClick, tier = 'Standard', className = '' }) => {
    const isMaster = tier === 'Master';
    const isLoFi = tier === 'Lo-Fi';
    
    // Generative Cover if needed
    const genStyle = useMemo(() => !song.coverUrl ? generateCoverStyle(song.id, song.title) : {}, [song.id, song.title]);

    return (
        <div 
            onClick={onClick}
            // Removed hover:scale-105 and hover:-translate-y-2
            // Added hover:brightness-105 for visual feedback without layout shift
            className={`
                group relative cursor-pointer flex-shrink-0 snap-start transition-all duration-300 hover:brightness-[1.03]
                ${className}
            `}
            style={{ width: 'clamp(140px, 12vw, 240px)' }}
        >
            {isMaster && (
                <div className="absolute -top-2 -right-2 z-20 px-2 py-0.5 rounded-full text-[9px] font-black text-white shadow-lg holo-badge transform rotate-6 border border-white/50">
                    MASTER
                </div>
            )}

            <div className={`
                relative aspect-square overflow-hidden
                ${isLoFi ? 'rounded-lg bg-slate-100 border-4 border-white shadow-md' : 'rounded-[24px] lg:rounded-[28px]'}
                ${isMaster ? 'holo-card shadow-[0_15px_35px_-5px_rgba(0,0,0,0.3)]' : getClayShadow('md')}
                bg-white
            `}>
                {song.coverUrl ? (
                    <LazyImage 
                        src={song.coverUrl} 
                        className={`w-full h-full object-cover transition-transform duration-700 ${isMaster ? 'group-hover:scale-110' : 'group-hover:scale-105'}`} 
                    />
                ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-4 relative overflow-hidden" style={genStyle}>
                        {isLoFi && (
                            <>
                                <div className="w-full h-8 bg-white/30 absolute top-4 backdrop-blur-md rounded-sm"></div>
                                <div className="absolute bottom-4 flex gap-2">
                                    <div className="w-2 h-2 rounded-full bg-black/20"></div>
                                    <div className="w-2 h-2 rounded-full bg-black/20"></div>
                                </div>
                            </>
                        )}
                        <span className="font-bold text-white text-lg drop-shadow-md text-center line-clamp-2 z-10 opacity-90">{song.title}</span>
                    </div>
                )}

                <div className="absolute inset-0 bg-black/10 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center backdrop-blur-[2px]">
                    <div className={`
                        w-12 h-12 rounded-full flex items-center justify-center shadow-xl transform scale-50 group-hover:scale-100 transition-all duration-300
                        ${isMaster ? 'bg-gradient-to-br from-blue-500 to-blue-600 text-white' : 'bg-white/90 text-slate-800'}
                    `}>
                        <Play size={isMaster ? 24 : 20} className="fill-current ml-1" />
                    </div>
                </div>
            </div>

            <div className="mt-3 px-1 text-center">
                <h3 className="font-bold text-slate-700 truncate text-sm">{song.title}</h3>
                <p className="text-xs text-slate-400 font-medium truncate mt-0.5">{song.artist}</p>
            </div>
        </div>
    );
};

// --- Component: Immersive Hero ---
const ImmersiveHero = ({ song, onPlay }: { song: Song, onPlay: () => void }) => {
    const genStyle = useMemo(() => !song.coverUrl ? generateCoverStyle(song.id, song.title) : {}, [song.id, song.title]);

    if (!song) return (
        <div className="w-full h-64 lg:h-72 rounded-[32px] bg-slate-100 flex items-center justify-center text-slate-300 clay-card">
            <Music size={48} />
        </div>
    );

    return (
        <div className="relative w-full rounded-[36px] overflow-hidden shadow-2xl group select-none"
             style={{ height: 'max(30vh, 280px)' }}>
            <div className="absolute inset-0">
                {song.coverUrl ? (
                    <img src={song.coverUrl} className="w-full h-full object-cover blur-2xl opacity-60 scale-110" />
                ) : (
                    <div className="w-full h-full blur-2xl opacity-60 scale-110" style={genStyle}></div>
                )}
                <div className="absolute inset-0 bg-gradient-to-r from-slate-100/90 via-slate-100/40 to-transparent"></div>
                <div className="absolute inset-0 bg-gradient-to-t from-white via-transparent to-transparent"></div>
            </div>

            <div className="absolute inset-0 p-8 lg:p-10 flex items-center gap-10 z-10">
                <div className="relative shrink-0 hidden md:block aspect-square" style={{ height: '70%' }}>
                    <div className="absolute inset-0 bg-black/20 blur-xl rounded-full transform translate-y-8 scale-90"></div>
                    
                    {song.coverUrl ? (
                        <img 
                            src={song.coverUrl} 
                            className="w-full h-full object-cover rounded-[20px] shadow-[0_20px_50px_-12px_rgba(0,0,0,0.5)] border-2 border-white/50 rotate-3 group-hover:rotate-0 transition-transform duration-500 ease-out" 
                        />
                    ) : (
                        <div 
                            className="w-full h-full rounded-[20px] shadow-[0_20px_50px_-12px_rgba(0,0,0,0.5)] border-2 border-white/50 rotate-3 group-hover:rotate-0 transition-transform duration-500 ease-out flex flex-col items-center justify-center p-4 relative overflow-hidden"
                            style={genStyle}
                        >
                             <div className="w-full h-8 bg-white/20 absolute top-6 backdrop-blur-md rounded-sm"></div>
                             <span className="font-bold text-white text-2xl drop-shadow-md text-center line-clamp-2 z-10 opacity-90 leading-tight">
                                {song.title}
                             </span>
                        </div>
                    )}

                    <div className="absolute -bottom-4 -right-4 w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-lg animate-bounce">
                        <Sparkles size={20} className="text-amber-400 fill-amber-400" />
                    </div>
                </div>

                <div className="flex-1 space-y-3 lg:space-y-4">
                    <h1 className="font-black text-slate-800 leading-tight tracking-tight drop-shadow-sm line-clamp-2"
                        style={{ fontSize: 'clamp(32px, 4vw, 72px)' }}>
                        {song.title}
                    </h1>
                    
                    <div className="flex items-center gap-3 text-slate-600 font-medium" style={{ fontSize: 'clamp(16px, 1.5vw, 24px)' }}>
                        <span>{song.artist}</span>
                        <span className="w-1.5 h-1.5 bg-slate-300 rounded-full"></span>
                        <span>{song.album || '未知专辑'}</span>
                    </div>

                    <div className="pt-4 flex items-center gap-4">
                        <button 
                            onClick={onPlay}
                            // Removed hover:scale-105, used brightness
                            className="flex items-center gap-2 bg-slate-900 hover:bg-black text-white px-8 py-3.5 rounded-2xl font-bold shadow-xl shadow-slate-300 transform hover:brightness-110 active:scale-95 transition-all text-sm"
                            style={{ fontSize: 'clamp(14px, 1vw, 20px)' }}
                        >
                            <Play size={20} className="fill-current" /> 立即播放
                        </button>
                        <button className="w-12 h-12 flex items-center justify-center rounded-2xl bg-white border border-slate-100 text-slate-500 shadow-lg hover:text-red-500 transition-colors">
                            <Music size={20} />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export const Home: React.FC<HomeProps> = ({ 
    onNavigate, 
    onPlayAlbum,
    historySongs,
    historyLoading,
    isLibrarySyncing
}) => {
  const [stats, setStats] = useState({ sources: 0, count: 0, formats: 'FLAC' });
  const [freshSongs, setFreshSongs] = useState<Song[]>([]);
  const [featuredAlbums, setFeaturedAlbums] = useState<Album[]>([]);
  
  const [loadingFresh, setLoadingFresh] = useState(true);
  const [loadingAlbums, setLoadingAlbums] = useState(true);
  
  const historyScrollRef = useRef<HTMLDivElement>(null);
  const featuredScrollRef = useRef<HTMLDivElement>(null);

  const { sources: backendSources } = useStorageSources();

  const greeting = useMemo(() => {
      const hour = new Date().getHours();
      if (hour < 5) return "夜深了，注意休息哦";
      if (hour < 12) return "早上好";
      if (hour < 18) return "下午好";
      return "晚上好";
  }, []);

  const fetchFreshArrivals = () => {
      const context = songMetadataUpdates.getContext(), revision = songMetadataUpdates.getRevision();
      const current = () => context === songMetadataUpdates.getContext() && revision === songMetadataUpdates.getRevision();
      setLoadingFresh(true);
      
      apiClient.getNewArrivals(12)
        .then(data => { if (!current()) return;
            const mapped = data.list.map(mapApiSongToSong);
            setFreshSongs(mapped);
        })
        .catch(err => console.warn(err))
        .finally(() => { if (current()) setLoadingFresh(false); });
  };

  const fetchAlbums = () => {
      const context = songMetadataUpdates.getContext(), revision = songMetadataUpdates.getRevision();
      const current = () => context === songMetadataUpdates.getContext() && revision === songMetadataUpdates.getRevision();
      setLoadingAlbums(true);
      
      apiClient.getFeaturedAlbums(1, 20)
        .then(data => { if (!current()) return;
            const mapped = data.list.map(album => ({
                id: album.id,
                collectionId: album.collectionId,
                collectionType: album.collectionType,
                title: album.title,
                artist: album.artist,
                coverUrl: resolveFileUrl(album.coverUrl),
                songCount: album.songCount
            }));
            
            setFeaturedAlbums(mapped);
        })
        .catch(err => console.warn(err))
        .finally(() => { if (current()) setLoadingAlbums(false); });
  };

  useEffect(() => {
      fetchFreshArrivals();
      fetchAlbums();
  }, []);

  useEffect(() => {
      const context = songMetadataUpdates.getContext();
      apiClient.getHomeStats().then(status => { if (context !== songMetadataUpdates.getContext()) return;
          if (status) {
              setStats(prev => ({ ...prev, count: status.libraryCount || 0 }));
          }
      }).catch(() => {});
  }, []);

  useEffect(() => {
      let count = 0;
      const legacyConfig = getConfig();
      if (legacyConfig.baseUrl) count += 1;
      if (backendSources) count += backendSources.length;

      setStats(prev => ({ ...prev, sources: count }));
  }, [backendSources]);

  useSongMetadataUpdates(() => {
      setFeaturedAlbums([]); setFreshSongs([]);
      fetchAlbums(); fetchFreshArrivals();
  });

  const heroSong = useMemo(() => {
      if (historySongs.length > 0) return historySongs[0];
      if (historyLoading) return null; 
      if (freshSongs.length > 0) return freshSongs[0];
      return null;
  }, [historySongs, historyLoading, freshSongs]);

  const scrollHistory = (direction: 'left' | 'right') => {
      if (historyScrollRef.current) {
          const scrollAmount = 600;
          historyScrollRef.current.scrollBy({
              left: direction === 'left' ? -scrollAmount : scrollAmount,
              behavior: 'smooth'
          });
      }
  };

  const scrollFeatured = (direction: 'left' | 'right') => {
      if (featuredScrollRef.current) {
          const scrollAmount = 300;
          featuredScrollRef.current.scrollBy({
              left: direction === 'left' ? -scrollAmount : scrollAmount,
              behavior: 'smooth'
          });
      }
  };

  const dispatchPlay = (song: Song, context: Song[]) => {
      window.dispatchEvent(new CustomEvent('play-song', { 
          detail: { song, context } 
      }));
  };

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden custom-scrollbar bg-[#f8fafc] px-6 lg:px-8 py-6 lg:py-8 space-y-8 lg:space-y-10">
      
      <div className="flex flex-col md:flex-row gap-6 items-start md:items-end">
          <div className="flex-1">
              <h2 className="text-4xl lg:text-5xl font-black text-slate-800 tracking-tight">{greeting}</h2>
              <p className="text-slate-500 mt-2 font-medium ml-1">
                  {isLibrarySyncing ? '正在同步音乐库...' : `已准备好 ${stats.count} 首歌曲。`}
              </p>
          </div>

          <div className="flex gap-3 w-full md:w-auto">
              <DashboardStat icon={HardDrive} label="来源" value={stats.sources} color="bg-blue-500" />
              <DashboardStat icon={AudioWaveform} label="格式" value={stats.formats} color="bg-rose-500" />
              <DashboardStat icon={Zap} label="状态" value="在线" color="bg-emerald-500" />
          </div>
      </div>

      {(heroSong || historyLoading) && (
          <section className="animate-in fade-in slide-in-from-bottom-4 duration-700">
              {heroSong ? (
                  <ImmersiveHero 
                    song={heroSong} 
                    onPlay={() => {
                        let context = historySongs.length > 0 ? historySongs : freshSongs;
                        dispatchPlay(heroSong, context);
                    }} 
                  />
              ) : (
                  <div className="w-full h-[280px] lg:h-[320px] rounded-[36px] bg-slate-200/50 animate-pulse flex items-center justify-center text-slate-300 border border-slate-300/30">
                      <Music size={48} className="opacity-20" />
                  </div>
              )}
          </section>
      )}

      {(historyLoading || historySongs.length > 0) && (
          <section>
              <div className="flex items-center justify-between mb-4 lg:mb-6 px-2">
                  <h3 className="text-lg lg:text-xl 2xl:text-2xl font-black text-slate-800 flex items-center gap-2">
                      <Clock size={24} className="text-blue-500" /> 继续收听
                  </h3>
                  
                  <div className="flex items-center gap-2">
                      <button onClick={() => scrollHistory('left')} className="p-2 rounded-full hover:bg-white text-slate-500 hover:text-slate-900 transition-colors shadow-sm"><ChevronLeft size={18} /></button>
                      <button onClick={() => scrollHistory('right')} className="p-2 rounded-full hover:bg-white text-slate-500 hover:text-slate-900 transition-colors shadow-sm"><ChevronRight size={18} /></button>
                  </div>
              </div>
              
              <div 
                ref={historyScrollRef} 
                className="flex gap-6 overflow-x-auto pb-4 px-2 snap-x hide-scrollbar scroll-smooth"
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
              >
                  {historyLoading && historySongs.length === 0 ? (
                      [1,2,3,4,5].map(i => <div key={i} className="aspect-square rounded-[28px] bg-slate-200 animate-pulse shadow-sm flex-shrink-0" style={{ width: 'clamp(140px, 12vw, 240px)' }}></div>)
                  ) : historySongs.length === 0 ? (
                      <div className="flex items-center justify-center h-44 w-full text-slate-400 italic text-sm border-2 border-dashed border-slate-100 rounded-3xl">暂无最近播放记录。播放一些喜欢的音乐吧！</div>
                  ) : (
                      historySongs.map((song) => (
                          <MusicCard key={song.id} song={song} tier="Lo-Fi" onClick={() => dispatchPlay(song, historySongs)} />
                      ))
                  )}
                  <div className="w-2 flex-shrink-0"></div>
              </div>
          </section>
      )}

      <section>
              <div className="flex items-center justify-between mb-4 lg:mb-6 px-2">
              <h3 className="text-lg lg:text-xl 2xl:text-2xl font-black text-slate-800 flex items-center gap-2">
                  <Sparkles size={24} className="text-amber-500" /> 最新上架
              </h3>
              <div className="flex gap-2">
                <button onClick={fetchFreshArrivals} className="p-2 rounded-full hover:bg-white text-slate-400 hover:text-blue-500 transition-colors shadow-sm"><RefreshCw size={18} className={loadingFresh ? "animate-spin" : ""} /></button>
                <button onClick={() => onNavigate(View.FRESH_ARRIVALS)} className="p-2 rounded-full hover:bg-white text-slate-400 hover:text-blue-600 transition-colors shadow-sm"><ChevronRight size={18} /></button>
              </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6 lg:gap-8 px-2 justify-items-center">
              {loadingFresh && freshSongs.length === 0 ? (
                  [1,2,3,4,5].map(i => <div key={i} className="aspect-square rounded-[28px] bg-white animate-pulse shadow-sm" style={{ width: 'clamp(140px, 12vw, 240px)' }}></div>)
              ) : freshSongs.map((song, index) => (
                  <MusicCard 
                    key={song.id} 
                    song={song} 
                    tier={getSongTier(song)}
                    onClick={() => dispatchPlay(song, freshSongs)} 
                  />
              ))}
              {!loadingFresh && freshSongs.length === 0 && (
                  <div className="col-span-full text-center text-slate-400 py-10">暂无最新上架音乐。</div>
              )}
          </div>
      </section>

      <section className="pb-10 relative">
           <div className="flex items-center justify-between mb-4 lg:mb-6 px-2">
               <div className="flex items-center gap-2 text-slate-800 font-black text-lg lg:text-xl 2xl:text-2xl">
                   <Disc size={24} className="text-rose-500" /> 推荐专辑
               </div>
               
               <div className="flex items-center gap-2">
                    <button onClick={() => scrollFeatured('left')} className="p-2 rounded-full bg-white hover:bg-slate-50 text-slate-400 hover:text-slate-800 shadow-sm transition-colors border border-slate-100"><ChevronLeft size={20} /></button>
                    <button onClick={() => scrollFeatured('right')} className="p-2 rounded-full bg-white hover:bg-slate-50 text-slate-400 hover:text-slate-800 shadow-sm transition-colors border border-slate-100"><ChevronRight size={20} /></button>
               </div>
           </div>
           
           <div 
                ref={featuredScrollRef}
                className="flex gap-14 overflow-x-auto pb-12 pt-4 px-8 -mx-4 hide-scrollbar snap-x snap-mandatory"
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
           >
               {loadingAlbums && featuredAlbums.length === 0 ? (
                   [1,2,3,4].map(i => <div key={i} className="w-64 h-64 bg-slate-200 rounded-[32px] animate-pulse flex-shrink-0"></div>)
               ) : featuredAlbums.length === 0 ? (
                   <div className="w-full text-center py-10 text-slate-400"><p>暂无推荐专辑</p></div>
               ) : (
                   featuredAlbums.map((album) => (
                       <div 
                            key={collectionIdentity(album)}
                            onClick={() => onPlayAlbum(collectionIdentity(album), album)}
                            // Removed group-hover:-translate-y-2
                            className="group relative flex-shrink-0 snap-start cursor-pointer perspective-1000"
                            style={{ width: 'clamp(200px, 15vw, 300px)' }}
                        >
                           {/* Vinyl Disc (Hidden behind cover, slides out on hover) */}
                           <div className="absolute top-2 right-2 aspect-square rounded-full bg-black shadow-xl z-0 transition-transform duration-700 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:translate-x-8 group-hover:rotate-[120deg] flex items-center justify-center"
                                style={{ width: '85%' }}>
                                <div className="absolute inset-0 rounded-full bg-[repeating-radial-gradient(#111_0,#111_2px,#222_3px)]"></div>
                                <div className="rounded-full overflow-hidden border-4 border-black relative z-10" style={{ width: '30%', height: '30%' }}>
                                    <LazyImage src={album.coverUrl} className="w-full h-full object-cover opacity-80" />
                                </div>
                           </div>

                           {/* Album Cover Container */}
                           {/* Removed group-hover:-translate-y-2 here too */}
                           <div className="relative aspect-square rounded-[28px] lg:rounded-[32px] shadow-[0_10px_40px_-10px_rgba(0,0,0,0.3)] z-10 transition-transform duration-500 bg-white overflow-hidden border-4 border-white w-full">
                               <LazyImage src={album.coverUrl} className="w-full h-full object-cover" />
                               
                               <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center justify-center backdrop-blur-[1px]">
                                    <div className="w-12 h-12 lg:w-14 lg:h-14 bg-white/90 rounded-full flex items-center justify-center shadow-lg transform scale-50 group-hover:scale-100 transition-all duration-300">
                                        <Play size={24} className="fill-slate-900 text-slate-900 ml-1" />
                                    </div>
                               </div>
                           </div>

                           {/* Metadata */}
                           <div className="mt-4 lg:mt-5 text-center px-2 relative z-20">
                               <h4 className="font-bold text-slate-800 text-base lg:text-lg truncate leading-tight mb-1 group-hover:text-rose-600 transition-colors">{album.title}</h4>
                               <div className="flex items-center justify-center gap-2 text-slate-500 text-xs lg:text-sm">
                                   <span className="truncate max-w-[120px]">{album.artist}</span>
                                   {album.songCount && (
                                       <>
                                        <span className="w-1 h-1 bg-slate-300 rounded-full"></span>
                                        <span className="text-xs font-bold bg-slate-100 px-2 py-0.5 rounded-full">{album.songCount} 首歌曲</span>
                                       </>
                                   )}
                               </div>
                           </div>
                       </div>
                   ))
               )}
               <div className="w-12 flex-shrink-0"></div>
           </div>
      </section>

    </div>
  );
};
