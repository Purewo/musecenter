import { songPresentation } from '../utils/songPresentation';

import React, { useRef, memo, useState, useEffect } from 'react';
import { Song } from '../types';
import { Play, Pause, Heart, MoreHorizontal, Loader2, Clock, HardDrive, ListPlus } from 'lucide-react';
import { LazyImage } from './common/LazyImage';
import { useVirtualList } from '../hooks/useVirtualList';

interface SongListProps {
  songs: Song[];
  currentSongId: string | null;
  isPlaying: boolean;
  onPlay: (song: Song, openPlayer?: boolean) => void;
  onContextMenu?: (e: React.MouseEvent, song: Song, context?: Song[]) => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
  isLoading?: boolean;
  onToggleLike?: (song: Song) => void;
  onPlayNext?: (song: Song) => void;
  metaMode?: 'duration' | 'size';
  stickyHeader?: boolean; // New prop to control sticky behavior
}

const ITEM_SIZE = 80; 
const CARD_HEIGHT = 72; 

interface SongListItemProps {
    song: Song;
    index: number;
    isActive: boolean;
    isPlaying: boolean;
    onPlay: (song: Song, openPlayer?: boolean) => void;
    onContextMenu?: (e: React.MouseEvent, song: Song, context?: Song[]) => void;
    onToggleLike?: (song: Song) => void;
    onPlayNext?: (song: Song) => void;
    context: Song[]; 
    metaMode: 'duration' | 'size';
}

const SongListItem = memo(({ 
    song, 
    index, 
    isActive, 
    isPlaying, 
    onPlay, 
    onContextMenu, 
    onToggleLike, 
    onPlayNext, 
    context,
    metaMode
}: SongListItemProps) => {
    // We keep state for hover, but we change HOW we render based on it.
    const [isHovered, setIsHovered] = useState(false);

    if (!song) return null;

    const display = songPresentation(song);
    const displayMeta = metaMode === 'duration' 
        ? (song.duration || '00:00') 
        : (song.fileSize || '--');

    const displayIndex = (index + 1).toString().padStart(2, '0');

    // Rendering Helper for the "Base Layer" (What you see when NOT hovering)
    const renderIndexLayer = () => {
        if (isActive && isPlaying) {
            return (
                <div className="flex items-end gap-[3px] h-4">
                    <div className="w-[3px] bg-blue-500 animate-[bounce_1s_infinite] h-2 rounded-full"></div>
                    <div className="w-[3px] bg-blue-500 animate-[bounce_1.2s_infinite] h-3 rounded-full"></div>
                    <div className="w-[3px] bg-blue-500 animate-[bounce_0.8s_infinite] h-1.5 rounded-full"></div>
                </div>
            );
        }
        return <span className="font-mono opacity-60 text-base">{displayIndex}</span>;
    };

    return (
        <div 
            className={`
                group w-full rounded-2xl transition-colors duration-200 border
                /* Base Layout (Mobile & Desktop) */
                flex items-center gap-3 px-3
                /* Desktop Override */
                md:grid md:grid-cols-[60px_4fr_3fr_2fr_100px] md:gap-4 md:px-4
                
                cursor-default
                ${isActive 
                    ? 'bg-blue-50 border-blue-200 shadow-md z-10' 
                    : 'bg-white border-transparent hover:border-slate-200 shadow-sm hover:shadow-md hover:bg-slate-50/30'
                }
            `}
            style={{ 
                height: `${CARD_HEIGHT}px`
            }}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            onDoubleClick={() => onPlay(song)}
            onContextMenu={(e) => onContextMenu && onContextMenu(e, song, context)}
        >
            {/* 1. Index / Play Button (Stable Layout) */}
            <div className="hidden md:flex justify-center items-center text-slate-400 text-xs font-medium shrink-0 relative h-full w-[60px]">
                
                {/* Layer A: Index Number OR Visualizer (Visible when NOT hovered) */}
                <div className={`absolute inset-0 flex items-center justify-center transition-opacity duration-200 ${isHovered ? 'opacity-0' : 'opacity-100'}`}>
                    {renderIndexLayer()}
                </div>

                {/* Layer B: Play/Pause Button (Visible when HOVERED) */}
                {/* We use pointer-events-none on the wrapper when hidden to prevent accidental clicks fading out */}
                <div className={`absolute inset-0 flex items-center justify-center transition-opacity duration-200 ${isHovered ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
                    <button 
                        onClick={(e) => { e.stopPropagation(); onPlay(song, false); }} 
                        className={`p-2 rounded-full hover:bg-slate-100 transition-colors ${isActive ? 'text-blue-600' : 'text-slate-500 hover:text-blue-600'}`}
                    >
                        {isActive && isPlaying ? <Pause size={20} className="fill-current" /> : <Play size={20} className="fill-current" />}
                    </button>
                </div>
            </div>

            {/* 2. Main Info */}
            <div className="flex items-center gap-3 overflow-hidden flex-1 min-w-0 md:col-start-2">
                <div 
                    onClick={(e) => {
                        e.stopPropagation();
                        onPlay(song, true);
                    }}
                    className="relative shrink-0 rounded-lg bg-slate-200 cursor-pointer overflow-hidden group/cover border border-slate-100 shadow-sm"
                    style={{ width: '48px', height: '48px' }}
                >
                    <LazyImage 
                        src={song.coverUrl || ''} 
                        className="w-full h-full object-cover" 
                    />
                    
                    {/* Overlay: Play/Pause on Cover (Fade transition) */}
                    <div className={`absolute inset-0 bg-black/10 transition-opacity duration-200 flex items-center justify-center backdrop-blur-[1px] ${isHovered || isActive ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
                         {isActive && isPlaying ? <Pause size={20} className="text-white fill-current" /> : <Play size={20} className="text-white fill-current" />}
                    </div>
                </div>
                
                <div className="flex flex-col justify-center min-w-0 gap-0.5">
                    <div className="flex items-center gap-2">
                        <span className={`truncate text-sm font-bold leading-tight ${isActive ? 'text-blue-600' : 'text-slate-800'}`}>
                            {display.title}
                        </span>
                        {song.isVip && (
                            <span className="text-[9px] px-1.5 py-0.5 bg-orange-50 text-orange-600 border border-orange-100 rounded-md font-bold leading-none shrink-0">VIP</span>
                        )}
                        {song.quality && (
                            <span className="text-[9px] px-1.5 py-0.5 bg-blue-50 text-blue-600 border border-blue-100 rounded-md font-bold leading-none shrink-0 hidden md:inline-block">{song.quality}</span>
                        )}
                    </div>
                    
                    {display.artist && <span className={`truncate text-xs ${isActive ? 'text-blue-500' : 'text-slate-500'}`}>
                        {display.artist}
                    </span>}
                </div>
            </div>

            {/* 3. Album */}
            <div className="hidden md:block text-slate-500 truncate text-sm font-medium px-2">
                {display.album}
            </div>

            {/* 4. Duration / Size */}
            <div className="hidden md:block text-right text-sm font-medium text-slate-500 font-mono">
                {displayMeta}
            </div>

            {/* 5. Actions */}
            <div className="flex items-center justify-end gap-1 md:gap-2 shrink-0 md:col-start-5">
                {/* Desktop Actions */}
                <div className={`hidden md:flex items-center justify-end gap-2 transition-opacity duration-200 ${isHovered ? 'opacity-100' : 'opacity-0'}`}>
                    <button 
                        className={`p-2.5 rounded-full transition-colors ${song.isFavorite ? 'text-red-500 bg-red-50 hover:bg-red-100' : 'text-slate-300 hover:text-red-500 hover:bg-red-50'}`}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (onToggleLike) onToggleLike(song);
                        }}
                    >
                        <Heart size={18} className={song.isFavorite ? "fill-current" : ""} />
                    </button>
                    <button 
                        className="p-2.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full transition-colors"
                        onClick={(e) => {
                            e.stopPropagation();
                            onContextMenu && onContextMenu(e, song, context);
                        }}
                    >
                        <MoreHorizontal size={18} />
                    </button>
                </div>

                {/* Mobile Actions */}
                <div className="flex md:hidden items-center gap-1">
                    <button 
                        className="p-2 text-slate-300 active:text-blue-600 active:bg-blue-50 rounded-full transition-colors"
                        onClick={(e) => {
                            e.stopPropagation();
                            if (onPlayNext) onPlayNext(song);
                        }}
                    >
                        <ListPlus size={20} />
                    </button>
                    <button 
                        className="p-2 text-slate-300 active:text-slate-600 active:bg-slate-100 rounded-full transition-colors"
                        onClick={(e) => {
                            e.stopPropagation();
                            onContextMenu && onContextMenu(e, song, context);
                        }}
                    >
                        <MoreHorizontal size={20} />
                    </button>
                </div>
            </div>
        </div>
    );
}, (prev, next) => {
    return (
        prev.song === next.song &&
        prev.song.isFavorite === next.song.isFavorite &&
        prev.isActive === next.isActive &&
        (prev.isActive ? prev.isPlaying === next.isPlaying : true) && 
        prev.index === next.index &&
        prev.metaMode === next.metaMode
    );
});

export const SongList: React.FC<SongListProps> = ({ 
    songs, 
    currentSongId, 
    isPlaying, 
    onPlay, 
    onContextMenu,
    onLoadMore,
    hasMore,
    isLoading,
    onToggleLike,
    onPlayNext,
    metaMode = 'duration',
    stickyHeader = true // Default to true
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  const { virtualItems, totalHeight, translateY, isNearEnd } = useVirtualList(songs || [], containerRef, { 
      itemHeight: ITEM_SIZE,
      overscan: 8 
  });

  useEffect(() => {
      if (isNearEnd && hasMore && !isLoading && onLoadMore) {
          onLoadMore();
      }
  }, [isNearEnd, hasMore, isLoading, onLoadMore]);

  if (isLoading && (!songs || songs.length === 0)) {
      return (
          <div className="w-full h-64 flex items-center justify-center gap-2 text-slate-400">
                <Loader2 className="animate-spin" size={24} /> 正在加载歌曲...
          </div>
      );
  }

  return (
    <div className="w-full relative px-4 md:px-8 pb-32" ref={containerRef}>
      
      {/* Table Header - Desktop Only */}
      <div className={`hidden md:grid gap-4 px-4 py-4 text-xs font-semibold text-slate-400 uppercase tracking-wider bg-slate-50/95 backdrop-blur-sm z-30 mb-2 border-b border-slate-100 grid-cols-[60px_4fr_3fr_2fr_100px] ${stickyHeader ? 'sticky top-0' : 'relative'}`}>
        <div className="text-center">#</div>
        <div>标题</div>
        <div>专辑</div>
        <div className="text-right flex items-center justify-end gap-1">
            {metaMode === 'duration' ? <Clock size={12} /> : <HardDrive size={12} />}
            <span>{metaMode === 'duration' ? '时长' : '大小'}</span>
        </div>
        <div className="text-right pr-4">操作</div>
      </div>

      <div className="md:hidden h-4"></div>

      {/* Virtual Scroll Container */}
      <div className="relative" style={{ height: totalHeight }}>
        <div 
            className="absolute top-0 left-0 w-full" 
            style={{ transform: `translateY(${translateY}px)` }}
        >
            {virtualItems.map(({ item: song, index }) => (
                <div key={`${song.id}-${index}`} className="absolute w-full" style={{ top: (index - virtualItems[0].index) * ITEM_SIZE, height: CARD_HEIGHT }}>
                    <SongListItem 
                        song={song}
                        index={index}
                        isActive={currentSongId === song.id}
                        isPlaying={isPlaying}
                        onPlay={onPlay}
                        onContextMenu={onContextMenu}
                        onToggleLike={onToggleLike}
                        onPlayNext={onPlayNext}
                        context={songs || []}
                        metaMode={metaMode}
                    />
                </div>
            ))}
        </div>
      </div>

      {/* Footer / Loading Indicator */}
      {hasMore && (
           <div className="h-16 flex items-center justify-center text-slate-400 w-full mt-4" style={{ transform: `translateY(${totalHeight > 0 ? 0 : 0}px)` }}>
                {isLoading && (
                    <div className="flex items-center gap-2 px-4 py-2 bg-white rounded-full text-xs font-medium text-slate-500 border border-slate-100 shadow-sm animate-in fade-in duration-200">
                        <Loader2 className="animate-spin" size={16} /> 正在加载更多...
                    </div>
                )}
           </div>
      )}
      
      {!hasMore && songs && songs.length > 0 && (
           <div className="h-24 flex items-center justify-center text-slate-300 text-xs w-full border-t border-transparent mt-8 italic">
                - 到底啦 -
           </div>
      )}
    </div>
  );
};
