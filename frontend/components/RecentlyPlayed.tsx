
import React, { useRef, useCallback, useState, useEffect } from 'react';
import { Song } from '../types';
import { Play, Pause, Search, Heart, MoreHorizontal, Clock, Loader2, RefreshCw, HardDrive, X } from 'lucide-react';
import { formatTimeAgo } from '../utils/formatters';
import { LazyImage } from './common/LazyImage';
import { SortType, SortDirection } from '../hooks/useSongSort';
import { SortMenu } from './SortMenu';

interface RecentlyPlayedProps {
  total?: number | null;
  songs: Song[];
  isLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  error: string | null;
  currentSongId: string | null;
  isPlaying: boolean;
  onPlay: (song: Song, openPlayer?: boolean, context?: Song[]) => void;
  onContextMenu?: (e: React.MouseEvent, song: Song, context?: Song[]) => void;
  onToggleLike?: (song: Song) => void;
  onLoadMore: () => void;
  onRefresh: () => void;
  onBack: () => void;
  // Added Sort Props
  currentSort?: SortType;
  sortDirection?: SortDirection;
  onSort?: (type: SortType) => void;
}

export const RecentlyPlayed: React.FC<RecentlyPlayedProps> = ({ 
    total,
    songs,
    isLoading,
    isLoadingMore,
    hasMore,
    error,
    currentSongId, 
    isPlaying, 
    onPlay, 
    onContextMenu,
    onToggleLike,
    onLoadMore,
    onRefresh,
    onBack,
    currentSort,
    sortDirection,
    onSort
}) => {
  const [metaDisplay, setMetaDisplay] = useState<'duration' | 'size'>('duration');
  const [isSearchActive, setIsSearchActive] = useState(false);
  const [localFilter, setLocalFilter] = useState('');

  // The shared collection manager owns initial loading and account refresh.

  // --- Infinite Scroll Observer ---
  const observer = useRef<IntersectionObserver | null>(null);
  const lastElementRef = useCallback((node: HTMLDivElement | null) => {
    if (isLoading || isLoadingMore) return;
    if (observer.current) observer.current.disconnect();
    
    if (node) {
      observer.current = new IntersectionObserver(entries => {
        if (entries[0].isIntersecting && hasMore) {
           onLoadMore(); 
        }
      });
      observer.current.observe(node);
    }
  }, [isLoading, isLoadingMore, hasMore, onLoadMore]);

  const handlePlay = (song: Song, openPlayer: boolean) => {
      // Use filtered songs if filter is active
      onPlay(song, openPlayer, displaySongs); 
  };

  const toggleMetaDisplay = () => {
      setMetaDisplay(prev => prev === 'duration' ? 'size' : 'duration');
  };

  const displaySongs = localFilter 
    ? songs.filter(s => s.title.toLowerCase().includes(localFilter.toLowerCase()) || s.artist.toLowerCase().includes(localFilter.toLowerCase()))
    : songs;

  return (
    <div className="flex flex-col h-full bg-slate-50 select-none animate-in fade-in duration-300">
      
      {/* Header Section (Desktop Optimized) */}
      <div className="px-8 pt-10 pb-6 shrink-0">
        <div className="flex items-end justify-between mb-8">
            <div className="flex flex-col">
                <h1 className="text-4xl font-black text-slate-800 flex items-center gap-3">
                    <Clock size={40} className="text-blue-600" />
                    最近播放
                </h1>
                <span className="text-sm font-bold text-slate-400 mt-2 ml-1">{total == null ? '数量读取中' : total + ' 首歌曲'}</span>
            </div>
            
            <button
                onClick={onRefresh}
                className="p-2.5 bg-white border border-slate-200 rounded-xl text-slate-500 hover:text-blue-600 hover:border-blue-200 transition-all shadow-sm hover:shadow-md"
                title="刷新列表"
            >
                <RefreshCw size={20} className={isLoading ? "animate-spin" : ""} />
            </button>
        </div>

        {/* Toolbar */}
        <div className="flex items-center justify-between bg-slate-50/95 p-1 rounded-2xl">
            <div className="flex items-center gap-4">
                <button
                    onClick={() => displaySongs.length > 0 && handlePlay(displaySongs[0], true)}
                    disabled={displaySongs.length === 0}
                    className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-xl text-sm font-bold transition-all shadow-lg shadow-blue-200 hover:shadow-xl hover:-translate-y-0.5 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none"
                >
                    <Play size={18} className="fill-current" /> 播放全部
                </button>
            </div>

            <div className="flex items-center gap-3">
                {/* Meta Toggle */}
                <button
                    onClick={toggleMetaDisplay}
                    className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 hover:border-slate-300 hover:shadow-md transition-all shadow-sm"
                >
                    {metaDisplay === 'duration' ? <Clock size={16} /> : <HardDrive size={16} />}
                    {metaDisplay === 'duration' ? '时长' : '大小'}
                </button>

                {/* Search Toggle */}
                {isSearchActive ? (
                    <div className="flex items-center bg-white rounded-full px-4 py-2 border border-slate-200 shadow-sm animate-in fade-in zoom-in-95 duration-200">
                        <Search size={16} className="text-slate-400 mr-2 shrink-0" />
                        <input 
                            autoFocus
                            type="text"
                            placeholder="过滤..."
                            className="bg-transparent border-none outline-none text-xs w-32 text-slate-700 placeholder:text-slate-400"
                            value={localFilter}
                            onChange={(e) => setLocalFilter(e.target.value)}
                        />
                        <button onClick={() => { setIsSearchActive(false); setLocalFilter(''); }} className="ml-1 p-0.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600">
                            <X size={14} />
                        </button>
                    </div>
                ) : (
                    <button 
                        onClick={() => setIsSearchActive(true)}
                        className="w-10 h-10 flex items-center justify-center bg-white border border-slate-200 rounded-full text-slate-500 hover:text-blue-600 hover:border-blue-200 shadow-sm hover:shadow-md transition-all"
                    >
                        <Search size={18} />
                    </button>
                )}

                {/* Sort Button */}
                {onSort && currentSort && sortDirection && (
                    <div className="w-10 h-10 flex items-center justify-center bg-white border border-slate-200 rounded-full shadow-sm hover:shadow-md transition-all">
                        <SortMenu 
                            currentSort={currentSort} 
                            sortDirection={sortDirection} 
                            onSort={onSort} 
                            customTriggerClass="w-full h-full flex items-center justify-center text-slate-500 hover:text-blue-600 rounded-full"
                        />
                    </div>
                )}
            </div>
        </div>
      </div>

      {/* List Content */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar pb-32 px-2">
        {isLoading && songs.length === 0 ? (
             <div className="flex items-center justify-center h-64 text-slate-400 gap-2">
                <Loader2 className="animate-spin" size={24} /> 加载历史记录...
            </div>
        ) : error ? (
            <div className="flex flex-col items-center justify-center h-64 text-slate-400">
                <p className="mb-2">{error}</p>
                <button onClick={onRefresh} className="text-blue-600 hover:underline text-sm font-bold">重试</button>
            </div>
        ) : displaySongs.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-slate-400 opacity-50">
                {localFilter ? <p>未找到匹配项</p> : (
                    <>
                        <Clock size={48} className="mb-4" />
                        <p className="font-medium">暂无收听历史记录</p>
                    </>
                )}
            </div>
        ) : (
            <div className="w-full">
                {/* Sticky List Header */}
                <div className="grid grid-cols-[60px_4fr_3fr_2fr_100px] gap-4 px-8 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider sticky top-0 bg-slate-50/95 backdrop-blur-sm z-10 border-b border-slate-100">
                    <div className="text-center">#</div>
                    <div>标题</div>
                    <div>专辑</div>
                    <div className="text-right">{metaDisplay === 'duration' ? '时长' : '大小'}</div>
                    <div className="text-right pr-4">操作</div>
                </div>
                
                <div className="px-4 space-y-2 mt-2">
                {displaySongs.map((song, index) => (
                    <SongRow 
                        key={song.id} 
                        song={song} 
                        index={index} 
                        isActive={currentSongId === song.id} 
                        isPlaying={isPlaying} 
                        onPlay={handlePlay} 
                        onToggleLike={onToggleLike} 
                        onContextMenu={onContextMenu}
                        metaMode={metaDisplay}
                    />
                ))}
                </div>
                {hasMore && (
                    <div ref={lastElementRef} className="h-16 flex items-center justify-center text-slate-400 w-full mt-4">
                        {isLoadingMore && (
                            <div className="flex items-center gap-2 px-4 py-2 bg-white rounded-full text-xs font-bold text-slate-500 border border-slate-100 shadow-sm">
                                <Loader2 className="animate-spin" size={16} /> 加载更多...
                            </div>
                        )}
                    </div>
                )}
            </div>
        )}
      </div>
    </div>
  );
};

// --- Sub-Components ---

const SongRow = React.memo(({ song, index, isActive, isPlaying, onPlay, onToggleLike, onContextMenu, metaMode }: {
    song: Song;
    index: number;
    isActive: boolean;
    isPlaying: boolean;
    onPlay: (song: Song, openPlayer: boolean) => void;
    onToggleLike?: (song: Song) => void;
    onContextMenu?: (e: React.MouseEvent, song: Song, context?: Song[]) => void;
    metaMode: 'duration' | 'size';
}) => {
    const [isHovered, setIsHovered] = useState(false);
    
    const displayIndex = (index + 1).toString().padStart(2, '0');
    const displayMeta = metaMode === 'duration' ? (song.duration || '00:00') : (song.fileSize || '--');

    // Use React state to toggle between animation and button
    const showButton = isHovered || (isActive && !isPlaying);
    const showAnimation = isActive && isPlaying && !isHovered;

    return (
        <div 
            onDoubleClick={() => onPlay(song, false)}
            onContextMenu={(e) => onContextMenu && onContextMenu(e, song)}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            className={`group grid grid-cols-[60px_4fr_3fr_2fr_100px] gap-4 px-4 py-3 items-center text-sm rounded-2xl transition-all duration-300 cursor-default border ${isActive ? 'bg-blue-50 border-blue-200 shadow-md' : 'bg-white border-transparent hover:border-slate-200 shadow-sm hover:shadow-md hover:bg-slate-50/30'}`}
        >
            
            <div className="flex justify-center items-center text-slate-400 text-xs font-medium relative h-full w-[60px]">
                {/* Logic: Button overrides animation if hovered */}
                {showButton ? (
                    <button onClick={() => onPlay(song, false)} className="text-slate-600 hover:text-blue-600 p-2 rounded-full hover:bg-slate-100">
                        {isActive && isPlaying ? <Pause size={20} className="fill-current" /> : <Play size={20} className="fill-current" />}
                    </button>
                ) : showAnimation ? (
                    <div className="flex items-end gap-[3px] h-4">
                        {[1, 1.5, 1.2].map((s, i) => <div key={i} className="w-[3px] bg-blue-500 rounded-full animate-bounce" style={{ animationDelay: `${i * 150}ms`, height: `${s}rem` }}/>)}
                    </div>
                ) : (
                    <span className="font-mono opacity-60 text-base">{displayIndex}</span>
                )}
            </div>

            <div className="flex items-center gap-4 overflow-hidden">
                <div onClick={() => onPlay(song, true)} className="relative shrink-0 w-12 h-12 rounded-xl bg-slate-200 cursor-pointer transition-all duration-300 hover:shadow-md hover:scale-105 overflow-hidden border border-slate-100 group/cover">
                    <LazyImage src={song.coverUrl} className="w-full h-full object-cover" />
                    {/* Image overlay - uses hover state */}
                    <div className={`absolute inset-0 bg-black/10 transition-opacity flex items-center justify-center backdrop-blur-[1px] ${isHovered || isActive ? 'opacity-100' : 'opacity-0'}`}>
                         {isActive && isPlaying ? <Pause size={20} className="text-white fill-current" /> : <Play size={20} className="text-white fill-current" />}
                    </div>
                </div>
                <div className="flex flex-col min-w-0 gap-1 justify-center">
                    <div className={`truncate text-base font-bold leading-tight ${isActive ? 'text-blue-600' : 'text-slate-800'}`}>{song.title}</div>
                    <div className={`text-sm truncate ${isActive ? 'text-blue-500' : 'text-slate-500'}`}>{song.artist}</div>
                </div>
            </div>

            <div className="text-slate-500 truncate text-sm font-medium px-2 hidden md:block">{song.album}</div>

            <div className="text-right text-sm font-medium text-slate-500 font-mono">{displayMeta}</div>

            <div className={`flex items-center justify-end gap-2 pr-2`}>
                <button 
                    className={`p-2.5 rounded-full transition-colors ${song.isFavorite ? 'text-red-500 bg-red-100' : 'text-slate-300 hover:text-red-500 hover:bg-red-50'}`}
                    onClick={(e) => { e.stopPropagation(); onToggleLike?.(song); }}>
                    <Heart size={18} className={song.isFavorite ? "fill-current" : ""} />
                </button>
                <button 
                    className="p-2.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full transition-colors"
                    onClick={(e) => { e.stopPropagation(); onContextMenu?.(e, song); }}>
                    <MoreHorizontal size={18} />
                </button>
            </div>
        </div>
    );
});
