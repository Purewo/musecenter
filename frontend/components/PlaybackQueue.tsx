import { usePlayerQueue } from '../hooks/usePlayerSubscriptions';
import { KugouArtwork } from './common/KugouArtwork';

import React, { useEffect, useRef, useState, useMemo } from 'react';
import { Song, PlayMode } from '../types';
import { 
  Trash2, 
  Plus, 
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  ListPlus, 
  Search,
  ListMusic,
  X,
  Disc,
  Music,
  Clock,
  HardDrive
} from 'lucide-react';

interface PlaybackQueueProps {
  isOpen: boolean;
  onClose: () => void;
  songs: Song[];
  currentSong: Song | null;
  isPlaying: boolean;
  onPlay: (song: Song) => void;
  onRemove: (e: React.MouseEvent, songId: string) => void;
  onClear: () => void;
  playMode: PlayMode;
  onToggleMode: () => void;
  onPlayNext: (song: Song) => void; 
  theme?: 'light' | 'dark';
}

export const PlaybackQueue: React.FC<PlaybackQueueProps> = ({
  isOpen,
  onClose,
  songs,
  currentSong,
  isPlaying,
  onPlay,
  onRemove,
  onClear,
  playMode,
  onToggleMode,
  onPlayNext,
  theme = 'light'
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const activeItemRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  
  const [isSearching, setIsSearching] = useState(false);
  const [filterKeyword, setFilterKeyword] = useState('');
  
  // New state for display mode: 'duration' or 'size'
  const [displayMode, setDisplayMode] = useState<'duration' | 'size'>('duration');
  
  const isDark = theme === 'dark';

  // Handle Click Outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
        if (!isOpen) return;
        
        // Ignore Right Clicks (button 2)
        if (event.button === 2) return;

        // Check if click is inside the container
        if (containerRef.current && containerRef.current.contains(event.target as Node)) {
            return;
        }

        // Check if click is on the toggle button (to prevent conflict)
        // Assumes the toggle button has class 'queue-toggle-btn'
        if ((event.target as Element).closest('.queue-toggle-btn')) {
            return;
        }

        onClose();
    };

    if (isOpen) {
        document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
        document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen, onClose]);

  // Auto-scroll to current song when queue opens or song changes (only if not searching)
  useEffect(() => {
    if (isOpen && !isSearching && !filterKeyword) {
        const timer = setTimeout(() => {
            if (activeItemRef.current) {
                activeItemRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
            }
        }, 400);
        return () => clearTimeout(timer);
    }
  }, [isOpen, currentSong?.id, isSearching, filterKeyword]);

  // Focus input when search mode activates
  useEffect(() => {
      if (isSearching && searchInputRef.current) {
          // Small delay to ensure render
          setTimeout(() => searchInputRef.current?.focus(), 50);
      }
  }, [isSearching]);

  // Reset search when queue closes
  useEffect(() => {
      if (!isOpen) {
          setIsSearching(false);
          setFilterKeyword('');
      }
  }, [isOpen]);

  // Layered Escape: exit queue search first, then close queue
  useEffect(() => {
      if (!isOpen) return;
      const onKeyDown = (event: KeyboardEvent) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          if (isSearching) {
              setIsSearching(false);
              setFilterKeyword('');
          } else {
              onClose();
          }
      };
      document.addEventListener('keydown', onKeyDown, true);
      return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, isSearching, onClose]);

  // Filter Logic - Robust Check
  const filteredSongs = useMemo(() => {
      if (!filterKeyword.trim()) return songs;
      const lower = filterKeyword.toLowerCase();
      return songs.filter(s =>
          (s.title || '').toLowerCase().includes(lower) ||
          (s.artist || '').toLowerCase().includes(lower) ||
          (s.album && s.album.toLowerCase().includes(lower))
      );
  }, [songs, filterKeyword]);

  const toggleSearch = (e?: React.MouseEvent) => {
      if(e) e.stopPropagation();
      if (isSearching) {
          setIsSearching(false);
          setFilterKeyword('');
      } else {
          setIsSearching(true);
      }
  };

  const toggleDisplayMode = () => {
      setDisplayMode(prev => prev === 'duration' ? 'size' : 'duration');
  };

  if (!isOpen) return null;

  const getModeLabel = () => {
      switch (playMode) {
          case PlayMode.SINGLE_LOOP: return '单曲循环';
          case PlayMode.SHUFFLE: return '随机播放';
          case PlayMode.SEQUENCE: return '顺序播放';
          default: return '顺序播放';
      }
  };

  const getModeIcon = () => {
      const colorClass = isDark ? "text-blue-400" : "text-blue-600";
      const defaultColor = isDark ? "text-slate-400" : "text-slate-500";
      
      switch (playMode) {
          case PlayMode.SINGLE_LOOP: return <Repeat1 size={16} className={colorClass} />;
          case PlayMode.SHUFFLE: return <Shuffle size={16} className={colorClass} />;
          default: return <Repeat size={16} className={defaultColor} />;
      }
  };

  // Theme-based Styles - Enhanced Glass & Shadow
  const containerClasses = isDark 
    ? "bg-black/60 backdrop-blur-2xl border-white/10 text-slate-200 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.7)]" 
    : "bg-white/85 backdrop-blur-xl border-slate-200 text-slate-800 shadow-2xl";

  const headerClasses = isDark
    ? "border-white/5 bg-white/5"
    : "border-slate-100 bg-white/50";
  
  const headerTitleColor = isDark ? "text-white" : "text-slate-800";
  const headerSubtitleColor = isDark ? "text-slate-400" : "text-slate-400";
  
  const actionBarClasses = isDark
    ? "bg-white/5"
    : "bg-slate-50/50";
    
  const listBgClass = isDark ? "bg-transparent" : "bg-white/40";

  // Layout Logic:
  // Dark (Fullscreen): Fixed positioning to sit above the fixed immersive background (z-200) + fixed control bar (z-210)
  // Light (Normal): Absolute positioning relative to the content area
  const layoutClasses = isDark
    ? "fixed bottom-36 right-8 z-[220] h-[calc(100vh-180px)]"
    : "absolute bottom-28 right-4 z-[90] h-[calc(100vh-220px)]";

  return (
    <div 
        ref={containerRef}
        role="dialog"
        aria-label="播放队列"
        className={`${layoutClasses} w-[420px] max-w-[90vw] max-h-[600px] border flex flex-col animate-in slide-in-from-right-10 duration-300 select-none rounded-[24px] overflow-hidden font-sans ${containerClasses}`}
        onClick={(e) => e.stopPropagation()} 
    >
        
        {/* Header */}
        <div className={`px-5 py-5 border-b shrink-0 ${headerClasses}`}>
            <div className="flex items-center justify-between mb-2">
                <div className="flex items-end gap-2">
                     <h2 className={`text-xl font-bold ${headerTitleColor}`}>播放队列</h2>
                     <span className={`text-xs font-medium mb-1 ${headerSubtitleColor}`}>共 {songs.length} 首</span>
                </div>
                <div className={`flex items-center gap-4 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                     <button 
                        onClick={toggleDisplayMode}
                        className={`flex items-center gap-1 transition-colors ${isDark ? 'hover:text-white' : 'hover:text-blue-600'}`}
                        title={displayMode === 'duration' ? "切换显示文件大小" : "切换显示时长"}
                     >
                        {displayMode === 'duration' ? <Clock size={14} /> : <HardDrive size={14} />}
                        {displayMode === 'duration' ? '时长' : '大小'}
                     </button>
                     <span className={`w-[1px] h-3 ${isDark ? 'bg-white/10' : 'bg-slate-200'}`}></span>
                     <button 
                        onClick={onClear}
                        title="清空队列"
                        className={`flex items-center gap-1 transition-colors ${isDark ? 'hover:text-red-400' : 'hover:text-red-500'}`}
                     >
                        <Trash2 size={14} /> 清空
                     </button>
                </div>
            </div>
        </div>

        {/* Action Bar: Mode Switcher OR Search Input */}
        <div className={`px-2 py-2 flex items-center justify-between shrink-0 h-14 ${actionBarClasses}`}>
             {isSearching ? (
                 <div className="flex-1 flex items-center gap-2 px-2 animate-in fade-in duration-200" onClick={e => e.stopPropagation()}>
                     <Search size={16} className={`${isDark ? 'text-slate-500' : 'text-slate-400'} shrink-0`} />
                     <input 
                        ref={searchInputRef}
                        type="text" 
                        value={filterKeyword}
                        onChange={(e) => setFilterKeyword(e.target.value)}
                        placeholder="搜索播放队列..."
                        className={`flex-1 bg-transparent border-none outline-none text-sm ${isDark ? 'text-white placeholder:text-slate-500' : 'text-slate-800 placeholder:text-slate-400'}`}
                        autoFocus
                     />
                     <button 
                        onClick={toggleSearch}
                        className={`p-1 rounded-full transition-colors ${isDark ? 'hover:bg-white/10 text-slate-400' : 'hover:bg-slate-200 text-slate-500'}`}
                     >
                         <X size={16} />
                     </button>
                 </div>
             ) : (
                 <>
                    <button
                        type="button"
                        className={`flex items-center gap-2 cursor-pointer px-3 py-2 rounded-lg transition-colors ml-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${isDark ? 'hover:bg-white/10' : 'hover:bg-slate-100'}`}
                        onClick={onToggleMode}
                    >
                        {getModeIcon()}
                        <span className={`text-sm font-medium ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>{getModeLabel()}</span>
                    </button>
                    
                    <div className="flex items-center mr-3">
                        <button
                            type="button"
                            aria-label="搜索播放队列"
                            onClick={toggleSearch}
                            className={`transition-colors rounded-full p-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${isDark ? 'bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white' : 'hover:bg-slate-200 text-slate-400 hover:text-slate-700'}`}
                            title="搜索队列"
                        >
                            <Search size={14} />
                        </button>
                    </div>
                 </>
             )}
        </div>

        {/* List */}
        <div ref={listRef} className={`flex-1 overflow-y-auto custom-scrollbar ${listBgClass}`}>
            {songs.length === 0 ? (
                <div className={`h-full flex flex-col items-center justify-center gap-3 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                    <ListMusic size={40} className="opacity-20" />
                    <p className="text-sm">队列是空的，快去添加歌曲吧</p>
                </div>
            ) : filteredSongs.length === 0 ? (
                <div className={`h-full flex flex-col items-center justify-center gap-3 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                    <Search size={32} className="opacity-20" />
                    <p className="text-sm">没有找到匹配的歌曲</p>
                </div>
            ) : (
                filteredSongs.map((song, index) => {
                    const isActive = currentSong?.id === song.id;
                    
                    // Display Mode Logic: Toggle between Duration and File Size
                    const displayMeta = displayMode === 'duration' 
                        ? (song.duration && song.duration !== '00:00' && song.duration !== '0:00' ? song.duration : '--:--')
                        : (song.fileSize || '--');
                    
                    // --- DARK THEME ITEM ---
                    if (isDark) {
                        return (
                            <div 
                                key={song.id}
                                ref={isActive ? activeItemRef : null}
                                onDoubleClick={() => onPlay(song)}
                                className={`
                                    group flex items-center h-16 px-4 hover:bg-white/10 transition-colors cursor-default text-sm border-l-2
                                    ${isActive ? 'bg-white/10 border-blue-500' : 'border-transparent'}
                                `}
                            >
                                {/* Cover Art (Dark Mode Only) */}
                                <div className="relative w-10 h-10 shrink-0 rounded-md overflow-hidden bg-white/5 mr-3 shadow-sm border border-white/5 flex items-center justify-center">
                                    {song.coverUrl ? (
                                        <KugouArtwork src={song.coverUrl} alt="" className={`w-full h-full object-cover transition-opacity ${isActive ? 'opacity-100' : 'opacity-80 group-hover:opacity-100'}`} />
                                    ) : (
                                        <Music size={20} className="text-white/20" />
                                    )}
                                    {isActive && isPlaying && (
                                        <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                                             <div className="flex items-end gap-[2px] h-3">
                                                <div className="w-[2px] bg-blue-400 animate-[bounce_1s_infinite] h-2"></div>
                                                <div className="w-[2px] bg-blue-400 animate-[bounce_1.2s_infinite] h-3"></div>
                                                <div className="w-[2px] bg-blue-400 animate-[bounce_0.8s_infinite] h-1.5"></div>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Title Info */}
                                <div className="flex-1 min-w-0 pr-4 flex flex-col justify-center">
                                    <div className={`truncate text-sm ${isActive ? 'text-blue-400 font-medium' : 'text-slate-200'}`}>
                                        {song.title}
                                    </div>
                                    <div className={`truncate text-xs mt-0.5 ${isActive ? 'text-blue-400/60' : 'text-slate-500'}`}>
                                        {song.artist}
                                    </div>
                                </div>

                                {/* File Size / Duration */}
                                <div className="w-16 text-xs text-slate-500 font-mono text-right group-hover:hidden flex items-center justify-end gap-1">
                                    {displayMeta}
                                </div>

                                {/* Hover Actions */}
                                <div className="w-16 hidden group-hover:flex items-center justify-end gap-3">
                                    <button 
                                        className="text-slate-400 hover:text-white transition-colors"
                                        title="下一首播放"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onPlayNext(song);
                                        }}
                                    >
                                        <ListPlus size={14} />
                                    </button>
                                    <button 
                                        onClick={(e) => onRemove(e, song.id)}
                                        className="text-slate-400 hover:text-red-400 transition-colors"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                            </div>
                        );
                    }

                    // --- LIGHT THEME ITEM (Classic) ---
                    return (
                        <div 
                            key={song.id}
                            ref={isActive ? activeItemRef : null}
                            onDoubleClick={() => onPlay(song)}
                            className={`
                                group flex items-center h-14 px-4 hover:bg-slate-50 transition-colors cursor-default text-sm border-l-2
                                ${isActive ? 'bg-blue-50/50 border-blue-500' : 'border-transparent'}
                            `}
                        >
                             {/* Index / Indicator */}
                             <div className="w-10 shrink-0 flex items-center justify-center text-xs">
                                 {isActive ? (
                                     <div className="flex items-end gap-[2px] h-3">
                                        <div className={`w-[2px] bg-blue-500 h-2 ${isPlaying ? 'animate-[bounce_1s_infinite]' : ''}`}></div>
                                        <div className={`w-[2px] bg-blue-500 h-3 ${isPlaying ? 'animate-[bounce_1.2s_infinite]' : ''}`}></div>
                                        <div className={`w-[2px] bg-blue-500 h-1.5 ${isPlaying ? 'animate-[bounce_0.8s_infinite]' : ''}`}></div>
                                    </div>
                                 ) : (
                                     <span className="text-slate-400 font-mono group-hover:hidden">{(index + 1).toString().padStart(2, '0')}</span>
                                 )}
                                 <Play size={12} className={`hidden group-hover:block fill-slate-600 text-slate-600 opacity-80 ${isActive ? '!hidden' : ''}`} />
                             </div>

                             {/* Title */}
                             <div className="flex-1 min-w-0 pr-4 flex flex-col justify-center">
                                 <div className={`truncate text-sm ${isActive ? 'text-blue-600 font-medium' : 'text-slate-700'}`}>
                                     {song.title}
                                 </div>
                                 <div className={`truncate text-xs mt-0.5 ${isActive ? 'text-blue-400' : 'text-slate-400'}`}>
                                     {song.artist}
                                 </div>
                             </div>

                             {/* File Size / Duration */}
                             <div className="w-16 text-xs text-slate-400 font-mono text-right group-hover:hidden flex items-center justify-end gap-1">
                                 {displayMeta}
                             </div>

                             {/* Hover Actions */}
                             <div className="w-16 hidden group-hover:flex items-center justify-end gap-3">
                                <button 
                                    className="text-slate-400 hover:text-slate-700 transition-colors"
                                    title="下一首播放"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onPlayNext(song);
                                    }}
                                >
                                    <ListPlus size={14} />
                                </button>
                                <button 
                                    onClick={(e) => onRemove(e, song.id)}
                                    className="text-slate-400 hover:text-red-500 transition-colors"
                                >
                                    <Trash2 size={14} />
                                </button>
                             </div>
                        </div>
                    );
                })
            )}
        </div>

    </div>
  );
};

export const SubscribedPlaybackQueue: React.FC<Omit<PlaybackQueueProps, 'songs'>> = props => {
    const queue = usePlayerQueue();
    return <PlaybackQueue {...props} songs={queue.playQueue} />;
};
