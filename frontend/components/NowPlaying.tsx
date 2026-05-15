
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Maximize, Minimize, Settings, Check, Disc, Image as ImageIcon, Music, Aperture, Sparkles, Paintbrush, Send, Loader2 } from 'lucide-react';
import { Song, BackgroundMode } from '../types';
import { BackgroundRenderer, DynamicBackground } from './NowPlayingBackgrounds';
import { apiClient } from '../utils/apiClient';

interface NowPlayingProps {
  song: Song;
  playQueue: Song[];
  onPlay: (song: Song) => void;
  onClose: () => void;
  isPlaying: boolean;
  isBuffering?: boolean; 
  currentTime?: number;
  showToast?: (msg: string, type?: any) => void;
  onSeek?: (time: number) => void;
  isImmersive?: boolean;
  onToggleImmersive?: () => void;
}

const BG_OPTIONS = [
    { id: BackgroundMode.SQUARE, label: '方形封面', icon: <ImageIcon size={24} />, color: 'from-blue-400 to-blue-600' },
    { id: BackgroundMode.PORTRAIT, label: '歌手写真', icon: <Aperture size={24} />, color: 'from-purple-400 to-purple-600' },
    { id: BackgroundMode.RHYTHM, label: '炫音律动', icon: <Music size={24} />, color: 'from-pink-400 to-rose-600' },
    { id: BackgroundMode.STARRY, label: '弥散星空', icon: <Sparkles size={24} />, color: 'from-indigo-400 to-sky-600' },
    { id: BackgroundMode.AI_ART, label: 'AI画报', icon: <Paintbrush size={24} />, badge: '限免', color: 'from-emerald-400 to-teal-600' },
    { id: BackgroundMode.LYRICS, label: '风中信笺', icon: <Send size={24} />, badge: 'VIP', color: 'from-amber-400 to-orange-600' },
    { id: BackgroundMode.LIGHT_DISC, label: '光晕封面', icon: <Disc size={24} className="opacity-50" />, color: 'from-cyan-400 to-blue-500' },
    { id: BackgroundMode.VINYL, label: '炫胶唱片', icon: <Disc size={24} />, color: 'from-slate-500 to-slate-700' },
];

const STORAGE_KEY_BG = 'muse_now_playing_bg_mode';

interface LyricLine {
    time: number;
    text: string;
}

export const NowPlaying: React.FC<NowPlayingProps> = ({ 
    song, 
    playQueue, 
    onPlay, 
    onClose, 
    isPlaying, 
    isBuffering = false, 
    currentTime = 0,
    showToast,
    onSeek,
    isImmersive = false,
    onToggleImmersive
}) => {
  const [bgMode, setBgMode] = useState<BackgroundMode>(() => {
      const stored = localStorage.getItem(STORAGE_KEY_BG);
      return (stored as BackgroundMode) || BackgroundMode.SQUARE;
  });

  const [showSettings, setShowSettings] = useState(false);
  const [activeTab, setActiveTab] = useState<'lyrics' | 'queue'>('lyrics');
  
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsError, setLyricsError] = useState(false);
  const [lyricsSource, setLyricsSource] = useState<string>('');
  const [activeLineIndex, setActiveLineIndex] = useState(0);
  
  const settingsRef = useRef<HTMLDivElement>(null);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);
  const activeQueueItemRef = useRef<HTMLDivElement>(null);
  const lyricsContainerRef = useRef<HTMLDivElement>(null);
  const lyricsScrollRef = useRef<HTMLDivElement>(null); 

  // --- Scroll Interaction State ---
  const isUserScrollingRef = useRef(false);
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeLineIndexRef = useRef(0); // Keep track of current index for the timeout callback

  useEffect(() => {
      localStorage.setItem(STORAGE_KEY_BG, bgMode);
  }, [bgMode]);

  useEffect(() => {
      if (!song.song_id && !song.id) return;
      const trackId = song.song_id || song.id; 

      setLyricsLoading(true);
      setLyricsError(false);
      setLyricsSource('');
      setLyrics([]);
      setActiveLineIndex(0);
      activeLineIndexRef.current = 0;

      apiClient.getLyrics(trackId)
        .then(data => {
            if (data.source) setLyricsSource(data.source);
            if (data.lrcContent) {
                const lines = data.lrcContent
                    .split('\n')
                    .map((line: string) => {
                        const match = line.match(/\[(\d{2}):(\d{2}(?:\.\d{2,3})?)\](.*)/);
                        if (match) {
                            const min = parseInt(match[1]);
                            const sec = parseFloat(match[2]);
                            const text = match[3].trim();
                            return {
                                time: min * 60 + sec,
                                text: text || '...' 
                            };
                        }
                        return null;
                    })
                    .filter((l: any) => l !== null) as LyricLine[];
                
                if (lines.length === 0) {
                    setLyrics([{ time: 0, text: "纯音乐，请欣赏" }]);
                } else {
                    lines.sort((a, b) => a.time - b.time);
                    setLyrics(lines);
                }
            } else {
                setLyrics([{ time: 0, text: "暂无歌词" }]);
            }
        })
        .catch((e) => {
            console.warn("Fetch lyrics failed", e);
            setLyricsError(true);
        })
        .finally(() => {
            setLyricsLoading(false);
        });

  }, [song.id, song.song_id]);

  // Sync Lyrics to Time
  useEffect(() => {
      if (lyrics.length === 0) return;
      
      const SYNC_OFFSET = 0.25; 

      let index = lyrics.findIndex(l => l.time > (currentTime + SYNC_OFFSET)) - 1;
      
      if (index === -2) {
          index = lyrics.length - 1;
      }
      if (index < 0) index = 0;

      if (index !== activeLineIndex) {
          setActiveLineIndex(index);
          activeLineIndexRef.current = index;
          
          // Only auto-scroll if user is NOT manually scrolling
          if (!isUserScrollingRef.current) {
              scrollToLine(index);
          }
      }
  }, [currentTime, lyrics]); 

  // Scroll to active line when tab changes to lyrics
  useEffect(() => {
      if (activeTab === 'lyrics' && lyrics.length > 0) {
          // Small timeout to ensure DOM is rendered
          setTimeout(() => {
              scrollToLine(activeLineIndex);
          }, 100);
      }
  }, [activeTab]); // Removed activeLineIndex dep to prevent redundant scrolls on highlight change if user is scrolling

  const scrollToLine = (index: number) => {
      if (lyricsContainerRef.current && lyricsScrollRef.current) {
          const scrollContainer = lyricsScrollRef.current;
          const lyricsWrapper = lyricsContainerRef.current;
          
          if (!lyricsWrapper.children[index]) return;
          
          const activeEl = lyricsWrapper.children[index] as HTMLElement;
          
          const scrollRect = scrollContainer.getBoundingClientRect();
          const activeRect = activeEl.getBoundingClientRect();
          
          const relativeTop = activeRect.top - scrollRect.top;
          const diff = (relativeTop + activeRect.height / 2) - (scrollRect.height / 2);
          
          scrollContainer.scrollTo({
              top: scrollContainer.scrollTop + diff,
              behavior: 'smooth'
          });
      }
  };

  // --- Handle User Interaction to Pause Auto-Scroll ---
  const handleUserInteraction = () => {
      // 1. Mark user as scrolling
      isUserScrollingRef.current = true;
      
      // 2. Clear existing timer
      if (scrollTimeoutRef.current) {
          clearTimeout(scrollTimeoutRef.current);
      }

      // 3. Set timer to resume auto-scroll after 3 seconds of inactivity
      scrollTimeoutRef.current = setTimeout(() => {
          isUserScrollingRef.current = false;
          // Snap back to the *current* active line when timeout finishes
          scrollToLine(activeLineIndexRef.current);
      }, 3000);
  };

  const handleSetBgMode = (mode: BackgroundMode, label: string) => {
      setBgMode(mode);
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        settingsRef.current && 
        !settingsRef.current.contains(event.target as Node) &&
        settingsBtnRef.current &&
        !settingsBtnRef.current.contains(event.target as Node)
      ) {
        setShowSettings(false);
      }
    };
    if (showSettings) {
        document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showSettings]);

  useEffect(() => {
    if (activeTab === 'queue' && activeQueueItemRef.current) {
        activeQueueItemRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [activeTab, song.id]);

  // Determine Container Classes based on Mode
  const containerClasses = isImmersive 
    ? 'fixed inset-0 z-[200] rounded-none' // Fullscreen: Cover Everything
    : 'absolute top-16 left-0 right-0 bottom-0 z-[70] rounded-tl-3xl rounded-tr-3xl shadow-[0_-10px_40px_rgba(0,0,0,0.3)] border-t border-white/5'; // Default: Overlay

  const renderSidePanel = () => {
    // Standard Mode Sizing
    let containerStyle = "flex flex-col h-full max-h-[60vh] md:max-h-[600px] justify-center relative z-20 text-center w-full max-w-xl mx-auto";
    let titleClass = "text-[32px] md:text-[40px] font-bold mb-2 tracking-tight text-white drop-shadow-md leading-tight line-clamp-2";
    let artistClass = "text-lg text-white/90 font-medium truncate";
    let qualityClass = "text-[10px] px-1.5 border border-white/30 text-white/60 rounded-[3px] font-medium tracking-wide";
    
    // Lyrics Sizing
    let activeLineClass = "text-3xl md:text-4xl font-black text-transparent bg-clip-text bg-gradient-to-br from-white via-white to-white/80 scale-110 drop-shadow-[0_0_15px_rgba(255,255,255,0.6)] py-4 origin-center";
    let inactiveLineClass = "text-lg text-white/40 hover:text-white/70 hover:blur-0 font-medium py-1";

    // Immersive Mode Upscaling
    if (isImmersive) {
        containerStyle = "flex flex-col h-full max-h-[85vh] justify-center relative z-20 text-center w-full max-w-5xl mx-auto gap-8";
        titleClass = "text-5xl md:text-7xl font-black mb-4 tracking-tight text-white drop-shadow-xl leading-tight line-clamp-2";
        artistClass = "text-2xl md:text-3xl text-white/90 font-bold truncate";
        qualityClass = "text-sm px-2 py-0.5 border border-white/30 text-white/60 rounded-[4px] font-bold tracking-wide";
        
        activeLineClass = "text-5xl md:text-6xl font-black text-transparent bg-clip-text bg-gradient-to-br from-white via-white to-white/80 scale-110 drop-shadow-[0_4px_20px_rgba(255,255,255,0.5)] py-6 origin-center";
        inactiveLineClass = "text-2xl md:text-3xl text-white/50 hover:text-white/80 hover:blur-0 font-bold py-2";
    }

    return (
    <div className={containerStyle}>
        <div className={`px-4 shrink-0 ${isImmersive ? 'mb-10' : 'mb-8'}`}>
            <h1 className={titleClass} title={song.title}>{song.title}</h1>
            <div className="flex items-center justify-center gap-3 text-white/60">
                <span className={artistClass}>{song.artist}</span>
                {song.quality && (
                    <span className={qualityClass}>{song.quality}</span>
                )}
            </div>
        </div>

        {activeTab === 'lyrics' ? (
            <div 
                ref={lyricsScrollRef}
                className="flex-1 overflow-y-auto overflow-x-hidden relative mask-image-gradient px-8 [&::-webkit-scrollbar]:hidden scroll-smooth" 
                style={{ 
                    maskImage: 'linear-gradient(to bottom, transparent, black 15%, black 85%, transparent)',
                    WebkitMaskImage: 'linear-gradient(to bottom, transparent, black 15%, black 85%, transparent)',
                    scrollbarWidth: 'none',
                    msOverflowStyle: 'none'
                }}
                // Capture all user interactions to pause auto-scroll
                onWheel={handleUserInteraction}
                onTouchMove={handleUserInteraction}
                onMouseDown={handleUserInteraction}
            >
                {lyricsLoading ? (
                    <div className="flex items-center justify-center h-full text-white/50 gap-2 text-lg">
                        <Loader2 className="animate-spin" /> 歌词加载中...
                    </div>
                ) : lyricsError ? (
                    <div className="flex flex-col items-center justify-center h-full text-white/50 gap-2 text-lg">
                        <p>暂无歌词</p>
                    </div>
                ) : lyrics.length > 0 ? (
                    <div ref={lyricsContainerRef} className={`space-y-6 text-center transition-all duration-300 w-full ${isImmersive ? 'py-[40%]' : 'py-[50%]'}`}>
                        {lyricsSource && (
                            <div className="text-[10px] text-white/20 font-medium tracking-widest mb-8 select-none">
                                {lyricsSource === 'manual' ? 'USER LYRICS' : 'AUTO LYRICS'}
                            </div>
                        )}
                        {lyrics.map((line, i) => {
                            const isActive = i === activeLineIndex;
                            const dist = Math.abs(i - activeLineIndex);
                            const blurClass = isActive ? 'blur-0' : dist > 2 ? 'blur-[2px]' : 'blur-[0.5px]';
                            
                            return (
                                <p 
                                    key={i} 
                                    onClick={() => onSeek && onSeek(line.time)}
                                    className={`
                                        transition-all duration-500 ease-out cursor-pointer select-none will-change-transform
                                        ${isActive ? activeLineClass : inactiveLineClass}
                                        ${blurClass}
                                    `}
                                >
                                    {line.text}
                                </p>
                            );
                        })}
                    </div>
                ) : (
                    <div className="flex items-center justify-center h-full text-white/30 italic text-lg">
                        纯音乐，请欣赏
                    </div>
                )}
            </div>
        ) : (
            <div className="flex-1 overflow-y-auto custom-scrollbar pr-2 pl-2 animate-in fade-in slide-in-from-right-10 duration-500 text-left">
                <div className="text-white/80 text-lg font-bold mb-4 px-2">接下来播放</div>
                {playQueue.map((s, i) => (
                    <div 
                        key={s.id} 
                        ref={s.id === song.id ? activeQueueItemRef : null}
                        className={`p-3 rounded-xl flex items-center gap-4 transition-all duration-200 ${s.id === song.id ? 'bg-white/10 shadow-lg border border-white/5' : 'hover:bg-white/5'} cursor-pointer group`} 
                        onClick={() => onPlay(s)}
                    >
                        <div className="relative w-12 h-12 rounded-lg bg-white/10 overflow-hidden shrink-0">
                            {s.coverUrl ? (
                                <img src={s.coverUrl} className={`w-full h-full object-cover ${s.id === song.id ? 'opacity-100' : 'opacity-70 group-hover:opacity-100'}`} />
                            ) : (
                                <div className="w-full h-full flex items-center justify-center"><Music size={16} className="text-white/30"/></div>
                            )}
                            {s.id === song.id && isPlaying && (
                                <div className="absolute inset-0 flex items-center justify-center bg-black/20 backdrop-blur-[1px]">
                                     <div className="flex items-end gap-[2px] h-3">
                                        <div className="w-[2px] bg-white animate-[bounce_1s_infinite] h-2"></div>
                                        <div className="w-[2px] bg-white animate-[bounce_1.2s_infinite] h-3"></div>
                                        <div className="w-[2px] bg-white animate-[bounce_0.8s_infinite] h-1.5"></div>
                                    </div>
                                </div>
                            )}
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className={`text-sm font-bold truncate ${s.id === song.id ? 'text-blue-300' : 'text-white/90 group-hover:text-white'}`}>{s.title}</div>
                            <div className="text-xs text-white/50 truncate">{s.artist}</div>
                        </div>
                        {s.isVip && <span className="text-[10px] bg-amber-500/80 text-white px-1.5 rounded">VIP</span>}
                    </div>
                ))}
            </div>
        )}
    </div>
  )};

  return (
    // OPTIMIZATION: replaced transition-all with specific property transitions to avoid width/height jank
    <div className={`flex flex-col bg-slate-900 text-white/90 overflow-hidden animate-in slide-in-from-bottom-12 duration-300 transition-[transform,opacity,border-radius] ${containerClasses}`}>
      
      <DynamicBackground song={song} bgMode={bgMode} isPlaying={isPlaying} />

      <div className="relative z-50 flex items-center justify-between px-6 py-4 h-20 shrink-0 select-none">
        <button 
          onClick={onClose}
          className="p-2 bg-black/10 hover:bg-black/30 backdrop-blur-md rounded-full transition-all text-white/70 hover:text-white border border-white/5 shadow-sm"
          title="关闭播放页面"
        >
          <ChevronDown size={28} />
        </button>

        <div className="flex bg-black/20 backdrop-blur-md rounded-full p-1 border border-white/10 shadow-lg">
           <button 
               onClick={() => setActiveTab('lyrics')}
               className={`px-8 py-1.5 rounded-full text-sm font-bold transition-all ${activeTab === 'lyrics' ? 'bg-white/20 text-white shadow-sm backdrop-blur-sm' : 'hover:bg-white/5 text-white/40 hover:text-white/60'}`}
           >
               歌词
           </button>
           <button 
               onClick={() => setActiveTab('queue')}
               className={`px-8 py-1.5 rounded-full text-sm font-bold transition-all ${activeTab === 'queue' ? 'bg-white/20 text-white shadow-sm backdrop-blur-sm' : 'hover:bg-white/5 text-white/40 hover:text-white/60'}`}
           >
               相关
           </button>
        </div>

        <div className="flex items-center gap-4 relative">
           <button 
                ref={settingsBtnRef}
                onClick={() => setShowSettings(!showSettings)}
                className={`flex items-center gap-2 text-xs font-medium px-3 py-1.5 rounded-full backdrop-blur-sm transition-all border border-white/5 ${showSettings ? 'bg-white/20 text-white' : 'bg-black/10 text-white/60 hover:text-white hover:bg-black/30'}`}
           >
              <Settings size={16} /> <span className="hidden sm:inline">背景设置</span>
           </button>
           
           <button 
                onClick={onToggleImmersive} 
                className="p-2 hover:bg-white/10 rounded-full text-white/50 hover:text-white transition-colors"
                title={isImmersive ? "退出全屏" : "全屏"}
           >
              {isImmersive ? <Minimize size={20} /> : <Maximize size={20} />}
           </button>

            {showSettings && (
                <div 
                    ref={settingsRef}
                    className="absolute top-12 right-0 w-[580px] bg-[#1e2124]/95 backdrop-blur-xl border border-white/10 rounded-xl shadow-2xl z-50 p-6 animate-in fade-in zoom-in-95 duration-200 origin-top-right text-left"
                >
                    <div className="flex items-center gap-6 mb-6 text-sm font-bold border-b border-white/5 pb-1">
                        <span className="text-white border-b-2 border-blue-500 pb-3 cursor-pointer">背景模式</span>
                        <span className="text-white/40 hover:text-white/80 pb-3 cursor-pointer transition-colors">进度条频谱</span>
                    </div>

                    <div className="grid grid-cols-4 gap-4">
                        {BG_OPTIONS.map((option) => (
                            <div 
                                key={option.id}
                                onClick={() => handleSetBgMode(option.id, option.label)}
                                className="group cursor-pointer hover:bg-white/5 rounded-lg p-1 transition-colors"
                            >
                                <div className={`relative aspect-video rounded-lg mb-2 overflow-hidden border-2 transition-all duration-200 ${bgMode === option.id ? 'border-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.3)]' : 'border-transparent group-hover:border-white/20'}`}>
                                    <div className={`w-full h-full bg-gradient-to-br ${option.color} flex items-center justify-center opacity-80 group-hover:opacity-100 transition-opacity`}>
                                        {bgMode === option.id ? (
                                            <div className="w-8 h-8 bg-blue-500 rounded-full flex items-center justify-center shadow-lg animate-in zoom-in duration-300">
                                                <Check size={16} className="text-white" />
                                            </div>
                                        ) : (
                                            <div className="text-white/80 transform group-hover:scale-110 transition-transform duration-300">
                                                {option.icon}
                                            </div>
                                        )}
                                    </div>
                                    
                                    {option.badge && (
                                        <div className={`absolute top-1 right-1 text-[8px] px-1 py-0.5 rounded font-bold text-white shadow-sm ${option.badge === 'VIP' ? 'bg-gradient-to-r from-amber-500 to-orange-600' : 'bg-blue-500'}`}>
                                            {option.badge}
                                        </div>
                                    )}
                                </div>
                                <div className={`text-center text-xs transition-colors ${bgMode === option.id ? 'text-blue-400 font-bold' : 'text-white/60 group-hover:text-white/90'}`}>
                                    {option.label}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
      </div>

      <div className="relative z-10 flex-1 flex items-center justify-center min-h-0 pb-20 overflow-hidden">
         <BackgroundRenderer 
            key={song.id} 
            song={song} 
            isPlaying={isPlaying} 
            isBuffering={isBuffering} 
            bgMode={bgMode} 
            noBackground={true}
            isImmersive={isImmersive} // Pass new prop
         >
             {renderSidePanel()}
         </BackgroundRenderer>
      </div>

    </div>
  );
};
