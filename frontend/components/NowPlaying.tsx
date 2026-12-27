import { usePlayerActions, usePlayerProgress, usePlayerQueue, usePlayerState } from '../hooks/usePlayerSubscriptions';
import { useKugouStatus } from '../contexts/WebUpgradeContext';
import { KugouCommentsDrawer } from './player/KugouCommentsDrawer';
import { NowPlayingLyricsSearch } from './player/NowPlayingLyricsSearch';
import { KugouTransferModal } from './kugou/KugouTransferModal';
import type { LyricLine } from '../types';
import { Cloud, MessageSquareText, Mic2, Palette, Search } from 'lucide-react';
import { createLyricFollower, positionLyric } from './lyrics/follow';

import React, { useState, useRef, useEffect, useMemo, useLayoutEffect } from 'react';
import { ChevronDown, Maximize, Minimize, Settings, Check, Disc, Image as ImageIcon, Music, Aperture, Sparkles, Paintbrush, Send, Loader2 } from 'lucide-react';
import { Song, BackgroundMode } from '../types';
import { KugouArtwork, useKugouArtwork } from './common/KugouArtwork';
import { BackgroundRenderer, DynamicBackground } from './NowPlayingBackgrounds';
import { apiClient } from '../utils/apiClient';
import { activeLyricIndex } from '../utils/lyrics';
import { usePlayerBackground, useProgressSpectrumPreference } from '../hooks/usePlayerAppearance';
import { useSpectrumAvailability } from './common/ProgressSpectrum';
import { useLyricsSearch } from '../hooks/useLyricsSearch';
import { useSongLyrics } from '../hooks/useSongLyrics';
import { useManualLyrics } from '../contexts/ManualLyricsContext';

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
    { id: BackgroundMode.PORTRAIT, label: '歌手写真', icon: <Aperture size={24} />, color: 'from-blue-400 to-blue-600' },
    { id: BackgroundMode.RHYTHM, label: '炫音律动', icon: <Music size={24} />, color: 'from-pink-400 to-rose-600' },
    { id: BackgroundMode.STARRY, label: '弥散星空', icon: <Sparkles size={24} />, color: 'from-blue-400 to-sky-600' },
    { id: BackgroundMode.AI_ART, label: 'AI画报', icon: <Paintbrush size={24} />, color: 'from-emerald-400 to-teal-600' },
    { id: BackgroundMode.LYRICS, label: '风中信笺', icon: <Send size={24} />, color: 'from-amber-400 to-orange-600' },
    { id: BackgroundMode.LIGHT_DISC, label: '光晕封面', icon: <Disc size={24} className="opacity-50" />, color: 'from-cyan-400 to-blue-500' },
    { id: BackgroundMode.VINYL, label: '炫胶唱片', icon: <Disc size={24} />, color: 'from-slate-500 to-slate-700' },
    { id: BackgroundMode.COLOR_VINYL, label: '流彩彩胶', icon: <Palette size={24} />, color: 'from-cyan-400 via-sky-500 to-fuchsia-500' },
] as const;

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
  const coverUrl = useKugouArtwork(song.coverUrl);
  const artworkSong = coverUrl === song.coverUrl ? song : { ...song, coverUrl };
  const [bgMode, setBgMode] = usePlayerBackground();
  const [spectrum, setSpectrum] = useProgressSpectrumPreference();
  const spectrumAvailable = useSpectrumAvailability();

  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'background' | 'spectrum'>('background');
  const [activeTab, setActiveTab] = useState<'lyrics' | 'queue'>('lyrics');
  const [sideDrawer, setSideDrawer] = useState<'none' | 'comments' | 'lyrics_search'>('none');
  const [commentCountBadge, setCommentCountBadge] = useState<string | null>(null);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const prefersReducedMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;

  const playerState = usePlayerState();
  const playerActions = usePlayerActions();
  const kugouStatus = useKugouStatus(true);
  const isOnlineBound = kugouStatus.data?.bound === true;
  const isKugouPreview = song.source === 'kugou-preview';
  const canTransfer = isKugouPreview && kugouStatus.data?.capabilities.canTransfer === true;
  const previewDetails = isKugouPreview ? playerState.previewDetails : null;
  const accomp = playerState.accompaniment;

  useEffect(() => {
      setCommentCountBadge(null);
      setSideDrawer(prev => (prev === 'lyrics_search' ? 'none' : prev));
  }, [song.id, song.song_id]);

  const lyric = useSongLyrics(song);
  const editor = useManualLyrics();
  const lyricsSearch = useLyricsSearch(song, sideDrawer === 'lyrics_search' && isOnlineBound, editor.canEdit);
  const previewLyrics = lyricsSearch.preview;
  const lyrics = previewLyrics ? previewLyrics.lines : lyric.lines;
  const plainText = previewLyrics ? previewLyrics.plainText : lyric.plainText;
  const lyricsLoading = previewLyrics ? false : lyric.loading;
  const lyricsSource = previewLyrics ? 'preview' : (lyric.data?.source || '');
  const isLibrarySong = !isKugouPreview && /^\d+$/.test(String(song.song_id || song.id));
  const supplement = editor.canEdit && isLibrarySong ? <button className="rounded-full px-5 py-2 bg-white/10 hover:bg-white/20 text-white text-sm focus-visible:ring-2" onClick={() => editor.open(song)}>上传 / 粘贴歌词</button> : null;
  const activeLineIndex = activeLyricIndex(lyrics, currentTime);
  const isInstrumental = !lyricsLoading && lyrics.length === 0 && !!plainText && /纯音乐/.test(plainText);

  const settingsRef = useRef<HTMLDivElement>(null);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);
  const lyricsSearchBtnRef = useRef<HTMLButtonElement>(null);
  const commentsBtnRef = useRef<HTMLButtonElement>(null);
  const selectedBgOptionRef = useRef<HTMLButtonElement>(null);
  const settingsTabRefs = useRef<Record<'background' | 'spectrum', HTMLButtonElement | null>>({
      background: null,
      spectrum: null,
  });
  const activeQueueItemRef = useRef<HTMLDivElement>(null);
  const lyricsContainerRef = useRef<HTMLDivElement>(null);
  const lyricsScrollRef = useRef<HTMLDivElement>(null);

  const activeLineIndexRef = useRef(activeLineIndex);
  const follower = useMemo(() => createLyricFollower(instant =>
      positionLyric(lyricsScrollRef.current, lyricsContainerRef.current, activeLineIndexRef.current, instant)), []);

  // Each mounted page/tab/data session starts fresh, before paint. Cleanup also
  // cancels manual-browse timers on tab exit, track change and unmount.
  useLayoutEffect(() => {
      follower.reset();
      return follower.reset;
  }, [follower, song.id, song.song_id, activeTab, lyrics, lyricsLoading, isImmersive]);

  useLayoutEffect(() => {
      activeLineIndexRef.current = activeLineIndex;
      if (activeTab === 'lyrics' && !lyricsLoading) follower.layout();
  }, [follower, activeLineIndex, activeTab, lyricsLoading, lyrics, isImmersive]);

  useLayoutEffect(() => {
      const box = lyricsScrollRef.current;
      const wrapper = lyricsContainerRef.current;
      if (!box || !wrapper || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => follower.layout());
      observer.observe(box);
      observer.observe(wrapper);
      return () => observer.disconnect();
  }, [follower, activeTab, lyricsLoading, lyrics, isImmersive]);

  const handleUserInteraction = () => follower.interact();

  const closeSideDrawer = (restoreFocus = false) => {
      const closing = sideDrawer;
      setSideDrawer('none');
      if (restoreFocus) {
          requestAnimationFrame(() => {
              if (closing === 'lyrics_search') lyricsSearchBtnRef.current?.focus();
              else if (closing === 'comments') commentsBtnRef.current?.focus();
          });
      }
  };

  const closeSettingsPanel = (restoreFocus = false) => {
      setShowSettings(false);
      if (restoreFocus) {
          requestAnimationFrame(() => settingsBtnRef.current?.focus());
      }
  };

  useEffect(() => {
    if (showSettings && settingsTab === 'background') {
        requestAnimationFrame(() => selectedBgOptionRef.current?.focus());
    }
  }, [showSettings, settingsTab]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key !== 'Escape') return;
        if (sideDrawer !== 'none') {
            event.preventDefault();
            event.stopPropagation();
            closeSideDrawer(true);
            return;
        }
        if (showSettings) {
            event.preventDefault();
            event.stopPropagation();
            closeSettingsPanel(true);
        }
    };
    if (sideDrawer !== 'none' || showSettings) {
        document.addEventListener('keydown', handleKeyDown, true);
    }
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [sideDrawer, showSettings]);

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
            <div className="flex flex-wrap items-center justify-center gap-2.5 text-white/60">
                <span className={artistClass}>{song.artist}</span>
                {isKugouPreview ? (
                    <span className={qualityClass}>{previewDetails?.isTrial ? '片段试听' : (previewDetails?.qualityLabel || song.quality || '在线试听')}</span>
                ) : song.quality ? (
                    <span className={qualityClass}>{song.quality}</span>
                ) : null}
                {canTransfer && (
                    <button type="button" onClick={() => setTransferModalOpen(true)} title="转存到个人库" className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 px-2.5 py-0.5 text-xs font-bold text-sky-300 hover:bg-sky-500/30 transition-colors"><Cloud size={12} /> 转存</button>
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
                ) : isInstrumental ? (
                    <div className="flex flex-col gap-4 items-center justify-center h-full text-white/60 text-lg">
                        <p>纯音乐，请欣赏</p>
                        {supplement}
                    </div>
                ) : plainText ? (
                    <div className="py-16 text-center space-y-6">
                        <p className="text-white/50 text-sm">纯文本歌词 · 无时间轴，无法同步滚动</p>
                        <div className="whitespace-pre-wrap text-white/90 text-xl leading-loose">{plainText}</div>
                        {supplement}
                    </div>
                ) : lyrics.length > 0 ? (
                    <div ref={lyricsContainerRef} className={`space-y-6 text-center transition-all duration-300 w-full ${isImmersive ? 'py-[40%]' : 'py-[50%]'}`}>
                        {lyricsSource === 'preview' && (
                            <div className="inline-flex items-center rounded-full bg-sky-500/20 border border-sky-400/30 px-3 py-0.5 text-[11px] text-sky-200 font-semibold mb-6 select-none">
                                正在预览候选歌词
                            </div>
                        )}
                        {supplement}
                        {lyrics.map((line, i) => {
                            const isActive = i === activeLineIndex;
                            const dist = Math.abs(i - activeLineIndex);
                            const blurClass = isActive ? 'blur-0' : dist > 2 ? 'blur-[2px]' : 'blur-[0.5px]';

                            return (
                                <p
                                    key={i}
                                    data-lyric-index={i}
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
                    <div className="flex flex-col gap-4 items-center justify-center h-full text-white/50 text-lg">
                        <p>{lyric.error ? '歌词读取失败，可重试或补充' : '暂无歌词'}</p>
                        {lyric.error && <button onClick={() => void lyric.refresh()}>重试读取</button>}
                        {supplement}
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
                                <KugouArtwork src={s.coverUrl} className={`w-full h-full object-cover ${s.id === song.id ? 'opacity-100' : 'opacity-70 group-hover:opacity-100'}`} />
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

      <DynamicBackground song={artworkSong} bgMode={bgMode} isPlaying={isPlaying} />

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

        <div className="flex items-center gap-2 relative">
           {isOnlineBound && (
               <button
                   ref={commentsBtnRef}
                   type="button"
                   aria-label="评论"
                   aria-expanded={sideDrawer === 'comments'}
                   onClick={() => {
                       setShowSettings(false);
                       setSideDrawer(prev => (prev === 'comments' ? 'none' : 'comments'));
                   }}
                   title="歌曲评论"
                   className={`relative w-9 h-9 flex items-center justify-center rounded-full backdrop-blur-md transition-all border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${sideDrawer === 'comments' ? 'bg-white/25 text-white border-white/25' : 'bg-white/10 text-white/80 hover:text-white hover:bg-white/20 border-white/10'}`}
               >
                   <MessageSquareText size={16} />
                   {commentCountBadge && (
                       <span className="absolute -top-1 -right-1.5 rounded-full bg-gradient-to-r from-blue-500 to-sky-400 px-1.5 py-[1px] text-[9px] font-bold leading-tight text-white shadow ring-1 ring-white/40">
                           {commentCountBadge}
                       </span>
                   )}
               </button>
           )}
           {(song.source === 'backend' || isKugouPreview) && (
               <button
                   type="button"
                   aria-label={accomp.mode === 'accompaniment' ? '伴奏中' : '伴奏'}
                   onClick={() => {
                       if (accomp.pending) {
                           playerActions.cancelAccompaniment();
                           return;
                       }
                       void playerActions.setAccompanimentEnabled(accomp.mode === 'original');
                   }}
                   aria-pressed={accomp.mode === 'accompaniment'}
                   className={`w-9 h-9 flex items-center justify-center rounded-full backdrop-blur-md transition-all border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${accomp.mode === 'accompaniment' ? 'bg-sky-500/30 text-sky-200 border-sky-300/60 shadow-[0_0_18px_rgba(56,189,248,0.45)]' : 'bg-white/10 text-white/80 hover:text-white hover:bg-white/20 border-white/10'}`}
                   title={accomp.pending ? '正在切换伴奏（点击取消）' : (accomp.mode === 'accompaniment' ? '伴奏中（点击切回原唱）' : '伴奏模式')}
               >
                   {accomp.pending ? <Loader2 size={16} className="animate-spin text-sky-300" /> : <Mic2 size={16} />}
               </button>
           )}
           {isOnlineBound && (
               <button
                   ref={lyricsSearchBtnRef}
                   type="button"
                   aria-label="搜歌词"
                   aria-expanded={sideDrawer === 'lyrics_search'}
                   onClick={() => {
                       setShowSettings(false);
                       setSideDrawer(prev => (prev === 'lyrics_search' ? 'none' : 'lyrics_search'));
                   }}
                   title="搜索匹配歌词"
                   className={`w-9 h-9 flex items-center justify-center rounded-full backdrop-blur-md transition-all border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${sideDrawer === 'lyrics_search' ? 'bg-white/25 text-white border-white/25' : 'bg-white/10 text-white/80 hover:text-white hover:bg-white/20 border-white/10'}`}
               >
                   <Search size={16} />
               </button>
           )}
           <button
                ref={settingsBtnRef}
                type="button"
                aria-label="背景设置"
                aria-expanded={showSettings}
                onClick={() => {
                    setSideDrawer('none');
                    setShowSettings(prev => !prev);
                }}
                title="视觉舞台与频谱"
                className={`w-9 h-9 flex items-center justify-center rounded-full backdrop-blur-md transition-all border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${showSettings ? 'bg-white/25 text-sky-300 border-white/25' : 'bg-white/10 text-sky-300 hover:text-white hover:bg-white/20 border-white/10'}`}
           >
              <Sparkles size={16} />
           </button>

           <button
                type="button"
                onClick={onToggleImmersive}
                className="w-9 h-9 flex items-center justify-center hover:bg-white/10 rounded-full text-white/65 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                title={isImmersive ? "退出全屏" : "全屏"}
           >
              {isImmersive ? <Minimize size={18} /> : <Maximize size={18} />}
           </button>

            {showSettings && (
                <div
                    ref={settingsRef}
                    role="dialog"
                    aria-label="背景与频谱设置"
                    className="absolute top-12 right-0 w-[440px] max-w-[calc(100vw-2rem)] bg-slate-900/88 backdrop-blur-2xl border border-white/15 rounded-[24px] shadow-2xl z-[85] p-5 animate-in fade-in zoom-in-95 duration-200 origin-top-right text-left"
                >
                    <div role="tablist" aria-label="外观设置" className="flex items-center gap-6 mb-6 text-sm font-bold border-b border-white/10">
                        <button
                            ref={el => { settingsTabRefs.current.background = el; }}
                            type="button"
                            role="tab"
                            aria-selected={settingsTab === 'background'}
                            onClick={() => setSettingsTab('background')}
                            onKeyDown={e => {
                                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                                    e.preventDefault();
                                    setSettingsTab('spectrum');
                                    settingsTabRefs.current.spectrum?.focus();
                                }
                            }}
                            className={`pb-3 transition-colors border-b-2 -mb-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-t ${
                                settingsTab === 'background' ? 'text-white border-blue-500' : 'text-white/55 border-transparent hover:text-white/85'
                            }`}
                        >
                            背景模式
                        </button>
                        <button
                            ref={el => { settingsTabRefs.current.spectrum = el; }}
                            type="button"
                            role="tab"
                            aria-selected={settingsTab === 'spectrum'}
                            onClick={() => setSettingsTab('spectrum')}
                            onKeyDown={e => {
                                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                                    e.preventDefault();
                                    setSettingsTab('background');
                                    settingsTabRefs.current.background?.focus();
                                }
                            }}
                            className={`pb-3 transition-colors border-b-2 -mb-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-t ${
                                settingsTab === 'spectrum' ? 'text-white border-blue-500' : 'text-white/55 border-transparent hover:text-white/85'
                            }`}
                        >
                            进度条频谱
                        </button>
                    </div>

                    {settingsTab === 'background' ? (
                        <div role="radiogroup" aria-label="背景模式" className="grid grid-cols-3 gap-3.5">
                            {BG_OPTIONS.map((option) => {
                                const selected = bgMode === option.id;
                                return (
                                    <button
                                        ref={selected ? selectedBgOptionRef : undefined}
                                        type="button"
                                        role="radio"
                                        aria-checked={selected}
                                        key={option.id}
                                        onClick={() => setBgMode(option.id)}
                                        className="group cursor-pointer hover:bg-white/5 rounded-lg p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                                    >
                                        <div className={`relative aspect-video rounded-lg mb-2 overflow-hidden border-2 transition-all duration-200 ${selected ? 'border-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.3)]' : 'border-transparent group-hover:border-white/20'}`}>
                                            <div className={`w-full h-full bg-gradient-to-br ${option.color} flex items-center justify-center opacity-80 group-hover:opacity-100 transition-opacity`}>
                                                {selected ? (
                                                    <div className="w-8 h-8 bg-blue-500 rounded-full flex items-center justify-center shadow-lg animate-in zoom-in duration-300">
                                                        <Check size={16} className="text-white" />
                                                    </div>
                                                ) : (
                                                    <div className="text-white/80 transform group-hover:scale-110 transition-transform duration-300">
                                                        {option.icon}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                        <div className={`text-center text-xs transition-colors ${selected ? 'text-blue-400 font-bold' : 'text-white/60 group-hover:text-white/90'}`}>
                                            {option.label}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="space-y-4">
                            <div role="radiogroup" aria-label="进度条频谱" className="grid grid-cols-2 gap-3">
                                <button
                                    type="button"
                                    role="radio"
                                    aria-checked={!spectrum}
                                    onClick={() => setSpectrum(false)}
                                    className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                        !spectrum ? 'border-blue-500 bg-blue-500/15 text-blue-300' : 'border-white/10 bg-white/5 text-white/70 hover:bg-white/10'
                                    }`}
                                >
                                    <span>关闭</span>
                                    {!spectrum && <Check size={16} className="text-blue-400" />}
                                </button>
                                <button
                                    type="button"
                                    role="radio"
                                    aria-checked={spectrum}
                                    disabled={!spectrumAvailable && !spectrum}
                                    onClick={() => setSpectrum(true)}
                                    className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-bold transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                        spectrum ? 'border-blue-500 bg-blue-500/15 text-blue-300' : 'border-white/10 bg-white/5 text-white/70 hover:bg-white/10'
                                    }`}
                                >
                                    <span>开启</span>
                                    {spectrum && <Check size={16} className="text-blue-400" />}
                                </button>
                            </div>
                            {!spectrumAvailable && (
                                <p className="text-xs text-white/50">当前音源不支持实时频谱</p>
                            )}
                            {prefersReducedMotion && (
                                <p className="text-xs text-white/50">已开启系统减少动态效果</p>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
      </div>

      <div className="relative z-10 flex-1 flex items-center justify-center min-h-0 pb-20 overflow-hidden">
         <BackgroundRenderer
            key={song.id}
            song={artworkSong}
            isPlaying={isPlaying}
            isBuffering={isBuffering}
            bgMode={bgMode}
            noBackground={true}
            isImmersive={isImmersive} // Pass new prop
         >
             {renderSidePanel()}
         </BackgroundRenderer>
      </div>

      <KugouCommentsDrawer
          isOpen={sideDrawer === 'comments' && isOnlineBound}
          song={song}
          onClose={() => closeSideDrawer(true)}
          onCountChange={setCommentCountBadge}
      />
      <NowPlayingLyricsSearch
          isOpen={sideDrawer === 'lyrics_search' && isOnlineBound}
          search={lyricsSearch}
          isManualLyrics={lyricsSearch.manual ?? lyric.data?.source?.toLowerCase() === 'manual'}
          onClose={() => closeSideDrawer(true)}
      />
      {isKugouPreview && song.kugouTrack && (
          <KugouTransferModal
              isOpen={transferModalOpen}
              items={[{
                  hash: song.kugouTrack.hash,
                  albumId: song.kugouTrack.albumId,
                  albumAudioId: song.kugouTrack.albumAudioId,
                  duration: song.kugouTrack.duration ?? song.durationSec,
                  title: song.title,
                  artist: song.artist,
                  album: song.album,
                  coverUrl: song.coverUrl,
              }]}
              onClose={() => setTransferModalOpen(false)}
          />
      )}

    </div>
  );
};

export const SubscribedNowPlaying: React.FC<Omit<NowPlayingProps, 'currentTime' | 'playQueue'>> = props => {
    const progress = usePlayerProgress(); const queue = usePlayerQueue();
    return <NowPlaying {...props} {...progress} {...queue} />;
};
