import { usePlayerProgress, usePlayerQueue } from '../../hooks/usePlayerSubscriptions';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, useAnimation, AnimatePresence, useDragControls } from 'framer-motion';
import { 
    ChevronDown, 
    ChevronLeft,
    Heart, 
    MoreHorizontal, 
    Repeat, 
    Repeat1, 
    Shuffle, 
    SkipBack, 
    SkipForward, 
    Play, 
    Pause, 
    ListMusic, 
    Music2,
    Loader2,
    Trash2,
    X,
    Search,
    ListPlus,
    Clock,
    HardDrive,
    Music,
    Moon,
    Check
} from 'lucide-react';
import { Song, PlayMode, type SleepTimerState } from '../../types';
import { DynamicBackground } from '../NowPlayingBackgrounds';
import { LazyImage } from '../common/LazyImage';
import { formatDuration } from '../../utils/formatters';
import { useSongLyrics } from '../../hooks/useSongLyrics';
import { useManualLyrics } from '../../contexts/ManualLyricsContext';
import { generateCoverStyle } from '../../utils/generativeArt';
import { activeLyricIndex } from '../../utils/lyrics';
import {
    OFF_SLEEP_TIMER_STATE,
    SLEEP_TIMER_PRESETS,
    formatSleepTimerAriaLabel,
    formatSleepTimerCompactLabel,
    formatSleepTimerHeaderStatus,
    isSleepTimerActive,
    isSleepTimerFading,
    validateCustomSleepMinutes,
} from './mobileSleepTimer';

// Workaround for framer-motion type mismatch
const MotionDiv = motion.div as any;

interface MobilePlayerProps {
    song: Song;
    isPlaying: boolean;
    onPlayPause: () => void;
    onNext: () => void;
    onPrev: () => void;
    onSeek: (time: number) => void;
    currentTime: number;
    duration: number;
    playMode: PlayMode;
    onToggleMode: () => void;
    onToggleLike: (song: Song) => void;
    onClose: () => void;
    bgMode: any;
    onContextMenu?: (e: React.MouseEvent, song: Song) => void;
    // New Queue Props
    playQueue: Song[];
    onPlay: (song: Song) => void;
    onPlayNext?: (song: Song) => void; // Added for queue reordering
    onRemoveFromQueue: (e: React.MouseEvent, id: string) => void;
    onClearQueue: () => void;
    // Sleep Timer Props
    sleepTimer?: SleepTimerState;
    activePresetMinutes?: number | null;
    onStartSleepTimer?: (minutes: number) => boolean;
    onStopAfterCurrentTrack?: () => void;
    onCancelSleepTimer?: () => void;
}

export const MobilePlayer: React.FC<MobilePlayerProps> = ({
    song,
    isPlaying,
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    currentTime,
    duration,
    playMode,
    onToggleMode,
    onToggleLike,
    onClose,
    bgMode,
    onContextMenu,
    playQueue,
    onPlay,
    onPlayNext,
    onRemoveFromQueue,
    onClearQueue,
    sleepTimer = OFF_SLEEP_TIMER_STATE,
    activePresetMinutes = null,
    onStartSleepTimer,
    onStopAfterCurrentTrack,
    onCancelSleepTimer
}) => {
    const controls = useAnimation();
    const dragControls = useDragControls(); // Manually control drag gestures
    const [isLyricsMode, setIsLyricsMode] = useState(false);
    const [isQueueOpen, setIsQueueOpen] = useState(false);
    const [isSleepTimerOpen, setIsSleepTimerOpen] = useState(false);
    const [customMinutesInput, setCustomMinutesInput] = useState('');
    const [customMinutesError, setCustomMinutesError] = useState<string | null>(null);
    const reader = useSongLyrics(song);
    const { lines: lyrics, plainText, loading: isLoadingLyrics } = reader;
    const lyricsSource = reader.data?.source || '';
    const editor = useManualLyrics();
    const canEditLyrics = editor.canEdit && /^\d+$/.test(String(song.song_id || song.id || ''));
    const [activeLineIndex, setActiveLineIndex] = useState(0);
    const [isDraggingProgress, setIsDraggingProgress] = useState(false);
    const [dragTime, setDragTime] = useState(0);
    
    // Queue State
    const [isSearching, setIsSearching] = useState(false);
    const [queueSearchQuery, setQueueSearchQuery] = useState('');
    const [queueMetaDisplay, setQueueMetaDisplay] = useState<'duration' | 'size'>('duration');
    
    const lyricsContainerRef = useRef<HTMLDivElement>(null);
    const isUserScrollingRef = useRef(false);
    const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const queueListRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const customMinutesInputRef = useRef<HTMLInputElement>(null);

    const timerActive = isSleepTimerActive(sleepTimer);
    const timerCompactLabel = formatSleepTimerCompactLabel(sleepTimer);
    const timerHeaderStatus = formatSleepTimerHeaderStatus(sleepTimer);
    const timerAriaLabel = formatSleepTimerAriaLabel(sleepTimer);
    const remainingTrackSeconds = duration > 0 && Number.isFinite(duration) ? Math.max(0, duration - currentTime) : undefined;
    const timerFading = isSleepTimerFading(sleepTimer, remainingTrackSeconds);

    const closeSleepTimer = () => {
        setIsSleepTimerOpen(false);
        setCustomMinutesError(null);
    };

    const openSleepTimer = () => {
        setIsQueueOpen(false);
        setCustomMinutesError(null);
        setIsSleepTimerOpen(true);
    };

    const handleSelectPresetMinutes = (minutes: number) => {
        if (!onStartSleepTimer) return;
        if (onStartSleepTimer(minutes)) {
            setCustomMinutesError(null);
            setIsSleepTimerOpen(false);
        }
    };

    const handleSelectEndOfTrack = () => {
        if (!onStopAfterCurrentTrack) return;
        onStopAfterCurrentTrack();
        setCustomMinutesError(null);
        setIsSleepTimerOpen(false);
    };

    const handleCustomMinutesSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const result = validateCustomSleepMinutes(customMinutesInput);
        if (result.valid === false) {
            setCustomMinutesError(result.error);
            customMinutesInputRef.current?.focus();
            return;
        }
        if (!onStartSleepTimer) return;
        const ok = onStartSleepTimer(result.minutes);
        if (!ok) {
            setCustomMinutesError('请输入 1–180 的整数分钟');
            customMinutesInputRef.current?.focus();
            return;
        }
        setCustomMinutesInput('');
        setCustomMinutesError(null);
        setIsSleepTimerOpen(false);
    };

    const handleCancelSleepTimer = () => {
        if (!onCancelSleepTimer) return;
        onCancelSleepTimer();
        setCustomMinutesError(null);
        setIsSleepTimerOpen(false);
    };

    // Generative Style for missing cover
    const genStyle = useMemo(() => !song.coverUrl ? generateCoverStyle(song.id, song.title) : {}, [song.id, song.title]);

    useEffect(() => { setActiveLineIndex(0); }, [song.id, song.song_id]);

    // Scroll to current song in queue when opened
    useEffect(() => {
        if (isQueueOpen && queueListRef.current) {
            const activeEl = queueListRef.current.querySelector('[data-active="true"]');
            if (activeEl) {
                setTimeout(() => activeEl.scrollIntoView({ block: 'center', behavior: 'smooth' }), 200);
            }
        }
        if (!isQueueOpen) {
            setIsSearching(false);
            setQueueSearchQuery('');
        }
    }, [isQueueOpen, song.id]);

    useEffect(() => {
        if (isSearching && searchInputRef.current) {
            setTimeout(() => searchInputRef.current?.focus(), 100);
        }
    }, [isSearching]);

    // Queue Filter Logic
    const filteredQueue = useMemo(() => {
        if (!queueSearchQuery.trim()) return playQueue;
        const lower = queueSearchQuery.toLowerCase();
        return playQueue.filter(s => 
            (s.title || '').toLowerCase().includes(lower) || 
            (s.artist || '').toLowerCase().includes(lower)
        );
    }, [playQueue, queueSearchQuery]);

    // --- Manual Scroll Logic ---
    const scrollToActiveLine = (index: number, smooth: boolean = true) => {
        if (!lyricsContainerRef.current) return;
        
        const container = lyricsContainerRef.current;
        if (lyrics.length === 0) return;

        const lineEl = container.querySelector<HTMLElement>(`[data-mobile-lyric-index="${index}"]`);
        
        if (lineEl) {
            const containerHeight = container.clientHeight;
            const lineHeight = lineEl.clientHeight;
            const scrollTarget = lineEl.offsetTop - (containerHeight / 2) + (lineHeight / 2);
            
            container.scrollTo({
                top: scrollTarget,
                behavior: smooth ? 'smooth' : 'auto'
            });
        }
    };

    // --- Initial Scroll on Mode Switch ---
    useEffect(() => {
        if (isLyricsMode && lyrics.length > 0) {
            setTimeout(() => {
                scrollToActiveLine(activeLineIndex, false); 
            }, 50);
        }
    }, [isLyricsMode]);

    // --- Sync Time to Lyrics ---
    useEffect(() => {
        if (lyrics.length === 0) return;
        
        const activeIdx = Math.max(0, activeLyricIndex(lyrics, currentTime, 0));
        
        if (activeIdx !== activeLineIndex) {
            setActiveLineIndex(activeIdx);
            
            if (isLyricsMode && !isDraggingProgress && !isUserScrollingRef.current) {
                scrollToActiveLine(activeIdx, true);
            }
        }
    }, [currentTime, lyrics, isLyricsMode, isDraggingProgress]);

    const handleUserScroll = () => {
        isUserScrollingRef.current = true;
        if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
        scrollTimeoutRef.current = setTimeout(() => {
            isUserScrollingRef.current = false;
        }, 2000); 
    };

    // --- Gestures ---
    const handleDragEnd = (event: any, info: any) => {
        if (info.offset.y > 100 || info.velocity.y > 500) {
            onClose();
        } else {
            controls.start({ y: 0 });
        }
    };

    const handleProgressChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setDragTime(parseFloat(e.target.value));
    };

    const handleProgressCommit = () => {
        onSeek(dragTime);
        setIsDraggingProgress(false);
    };

    const displayTime = isDraggingProgress ? dragTime : currentTime;
    const progressPercent = duration > 0 ? (displayTime / duration) * 100 : 0;

    const getModeIcon = () => {
        switch(playMode) {
            case PlayMode.SINGLE_LOOP: return <Repeat1 size={20} className="text-blue-400" />;
            case PlayMode.SHUFFLE: return <Shuffle size={20} className="text-blue-400" />;
            default: return <Repeat size={20} className="text-white/60" />;
        }
    };

    const getModeText = () => {
        switch(playMode) {
            case PlayMode.SINGLE_LOOP: return "单曲循环";
            case PlayMode.SHUFFLE: return "随机播放";
            default: return "顺序播放";
        }
    };

    return (
        <MotionDiv 
            className="fixed inset-0 z-[200] flex flex-col bg-slate-900 text-white"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 200 }}
            drag="y"
            dragControls={dragControls}
            dragListener={false} 
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.2 }}
            onDragEnd={handleDragEnd}
            style={{ touchAction: 'pan-y' }}
        >
            <DynamicBackground song={song} bgMode={bgMode} isPlaying={isPlaying} />
            
            {/* Header (Pull Bar) */}
            <div 
                className="relative z-10 flex items-center justify-between px-4 pt-12 pb-4 shrink-0 cursor-grab active:cursor-grabbing"
                onPointerDown={(e) => { if (!isQueueOpen && !isSleepTimerOpen) dragControls.start(e); }}
            >
                <button 
                    onClick={isLyricsMode ? () => setIsLyricsMode(false) : onClose} 
                    className="p-2 text-white/70 hover:text-white transition-colors"
                >
                    {isLyricsMode ? <ChevronLeft size={28} /> : <ChevronDown size={28} />}
                </button>
                <div className="flex-1 text-center flex justify-center py-2">
                    <div className="w-12 h-1 bg-white/20 rounded-full"></div>
                </div>
                <button 
                    onClick={(e) => onContextMenu && onContextMenu(e, song)} 
                    className="p-2 text-white/70 hover:text-white transition-colors"
                >
                    <MoreHorizontal size={24} />
                </button>
            </div>

            {canEditLyrics && <button type="button" onClick={() => editor.open(song)} className="relative z-10 mx-6 mb-2 min-h-11 shrink-0 rounded-xl bg-white/10 px-4 py-3 text-sm font-semibold">补充 / 替换歌词</button>}
            {/* Middle Section: Flexible Area for Cover OR Lyrics */}
            <div className="relative z-10 flex-1 min-h-0 w-full flex flex-col items-center justify-center px-6">
                
                {isLyricsMode ? (
                    <div 
                        ref={lyricsContainerRef} 
                        className="w-full h-full overflow-y-auto no-scrollbar text-center relative cursor-pointer"
                        style={{ 
                            maskImage: 'linear-gradient(to bottom, transparent 0%, black 10%, black 90%, transparent 100%)',
                            WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 10%, black 90%, transparent 100%)',
                            touchAction: 'pan-y'
                        }}
                        onScroll={handleUserScroll}
                        onClick={(e) => {
                            if (e.target === e.currentTarget) {
                                setIsLyricsMode(false); 
                            }
                        }}
                    >
                        <div className="w-full h-[50%] pointer-events-none"></div>
                        
                        {isLoadingLyrics ? (
                            <div className="flex flex-col items-center justify-center py-20 opacity-50">
                                <Loader2 size={32} className="animate-spin mb-2" />
                                <p className="text-sm font-bold">加载歌词中...</p>
                            </div>
                        ) : lyrics.length > 0 ? (
                            <>
                                {lyricsSource && (
                                    <div className="text-[10px] text-white/30 font-medium tracking-widest mb-4 opacity-70">
                                        {lyricsSource.toLowerCase() === 'manual' ? 'USER LYRICS' : 'AUTO LYRICS'}
                                    </div>
                                )}
                                {lyrics.map((l, i) => (
                                    <p 
                                        key={i} data-mobile-lyric-index={i}
                                        onClick={(e) => {
                                            e.stopPropagation(); 
                                            onSeek(l.time);
                                        }}
                                        className={`
                                            text-xl font-bold transition-all duration-500 px-4 py-4 cursor-pointer active:scale-95 leading-snug
                                            ${i === activeLineIndex 
                                                ? 'text-white scale-110 drop-shadow-[0_0_15px_rgba(255,255,255,0.6)] opacity-100 blur-0' 
                                                : 'text-white/30 blur-[0.5px] hover:text-white/60 scale-100'
                                            }
                                        `}
                                    >
                                        {l.text}
                                    </p>
                                ))}
                            </>
                        ) : plainText ? (
                            <div className="px-4 py-6"><p className="mb-4 text-sm text-white/50">纯文本歌词 · 无时间轴，不能同步滚动</p><p className="whitespace-pre-wrap break-words text-lg leading-9">{plainText}</p></div>
                        ) : (
                            <div className="py-12 space-y-4">
                                <p className="text-white/60">{reader.error ? '歌词暂时无法读取' : '暂无歌词'}</p>
                                {reader.error && <button type="button" className="min-h-12 px-5 rounded-xl bg-white/10" onClick={() => { void reader.refresh(); }}>重试读取</button>}
                                {canEditLyrics && <button type="button" className="min-h-12 px-5 rounded-xl bg-blue-500" onClick={() => editor.open(song)}>上传或粘贴歌词</button>}
                            </div>
                        )}

                        <div className="w-full h-[50%] pointer-events-none"></div>
                    </div>
                ) : (
                    <div className="w-full max-w-[85vw] aspect-square relative flex items-center justify-center">
                        <div 
                            className="w-full h-full rounded-[32px] shadow-[0_20px_50px_-12px_rgba(0,0,0,0.6)] overflow-hidden border border-white/10 relative cursor-pointer group"
                            onClick={() => setIsLyricsMode(true)}
                            onPointerDown={(e) => { if (!isQueueOpen && !isSleepTimerOpen) dragControls.start(e); }}
                            style={!song.coverUrl ? genStyle : undefined}
                        >
                            {song.coverUrl ? (
                                <LazyImage src={song.coverUrl} className="w-full h-full object-cover transition-transform duration-700 group-active:scale-105" />
                            ) : (
                                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center relative">
                                    <div className="absolute inset-0 bg-black/10"></div>
                                    <Music size={80} className="text-white/60 mb-4 drop-shadow-sm relative z-10" />
                                    <h3 className="text-3xl font-black text-white drop-shadow-md line-clamp-3 opacity-95 relative z-10 leading-tight">{song.title}</h3>
                                    <p className="text-lg font-bold text-white/80 mt-2 relative z-10">{song.artist}</p>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* Bottom Controls Section */}
            <div className="relative z-10 w-full px-8 pb-12 pt-6 flex flex-col shrink-0 bg-gradient-to-t from-slate-900/80 to-transparent">
                
                {!isLyricsMode && (
                    <div 
                        className="w-full h-12 mb-6 flex items-center justify-center relative cursor-pointer group"
                        onClick={() => setIsLyricsMode(true)}
                    >
                        <AnimatePresence mode="wait">
                            <MotionDiv
                                key={activeLineIndex + (isLoadingLyrics ? 'loading' : 'loaded')}
                                initial={{ opacity: 0, y: 5 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -5 }}
                                transition={{ duration: 0.3 }}
                                className="absolute w-full flex justify-center"
                            >
                                <div className="px-5 py-2.5 rounded-full bg-white/5 backdrop-blur-md border border-white/5 shadow-sm max-w-full group-active:scale-95 transition-transform duration-200">
                                    <p className="text-white/90 font-bold text-sm truncate flex items-center gap-2">
                                        {isLoadingLyrics ? (
                                            <Loader2 size={12} className="animate-spin text-white/60" />
                                        ) : (
                                            <Music2 size={12} className="text-white/40 shrink-0" />
                                        )}
                                        {isLoadingLyrics ? "加载中..." : (lyrics[activeLineIndex]?.text || (plainText ? "纯文本歌词 · 点击查看" : reader.error ? "歌词读取失败 · 点击重试" : "暂无歌词 · 点击查看"))}
                                    </p>
                                </div>
                            </MotionDiv>
                        </AnimatePresence>
                    </div>
                )}

                <div className="w-full flex items-center justify-between mb-6 gap-2">
                    <div className="flex-1 min-w-0 pr-2">
                        <h2 className="text-2xl font-black text-white leading-tight truncate">{song.title}</h2>
                        <div className="flex items-center gap-2 mt-1">
                            <p className="text-lg font-medium text-white/60 truncate">{song.artist}</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            data-testid="mobile-sleep-timer-trigger"
                            aria-label={timerAriaLabel}
                            aria-expanded={isSleepTimerOpen}
                            aria-haspopup="dialog"
                            onClick={(e) => {
                                e.stopPropagation();
                                openSleepTimer();
                            }}
                            className={
                                timerActive
                                    ? 'h-11 px-3 rounded-full bg-blue-500/25 border border-blue-400/40 backdrop-blur-md text-blue-200 active:scale-95 transition-all inline-flex items-center gap-1.5 shrink-0'
                                    : 'w-11 h-11 rounded-full bg-white/10 backdrop-blur-md text-white/60 active:scale-90 transition-transform flex items-center justify-center shrink-0'
                            }
                        >
                            {timerActive ? (
                                <>
                                    <Moon size={16} className={timerFading ? 'motion-safe:animate-pulse shrink-0' : 'shrink-0'} />
                                    <span className="font-mono tabular-nums text-xs font-bold whitespace-nowrap">{timerCompactLabel}</span>
                                </>
                            ) : (
                                <Moon size={20} />
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onToggleLike(song); }}
                            className={`p-3 rounded-full bg-white/10 backdrop-blur-md transition-transform active:scale-90 ${song.isFavorite ? 'text-red-500' : 'text-white/40'}`}
                        >
                            <Heart size={24} className={song.isFavorite ? "fill-current" : ""} />
                        </button>
                    </div>
                </div>

                <div className="w-full mb-6 group">
                    <input 
                        type="range" 
                        min={0} 
                        max={duration || 100} 
                        value={displayTime} 
                        onChange={handleProgressChange}
                        onTouchStart={() => setIsDraggingProgress(true)}
                        onTouchEnd={handleProgressCommit}
                        onMouseDown={() => setIsDraggingProgress(true)}
                        onMouseUp={handleProgressCommit}
                        className="w-full h-1 bg-white/20 rounded-full appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:shadow-lg focus:outline-none transition-all"
                        style={{
                            background: `linear-gradient(to right, #3b82f6 ${progressPercent}%, rgba(255,255,255,0.2) ${progressPercent}%)`
                        }}
                    />
                    <div className="flex justify-between text-xs font-bold text-white/40 mt-2 font-mono">
                        <span>{formatDuration(displayTime)}</span>
                        <span>{formatDuration(duration)}</span>
                    </div>
                </div>

                <div className="w-full flex items-center justify-between mt-2">
                    <button onClick={onToggleMode} className="p-2 active:scale-90 transition-transform">
                        {getModeIcon()}
                    </button>
                    <button onClick={onPrev} className="p-2 text-white active:scale-90 transition-transform">
                        <SkipBack size={32} className="fill-current" />
                    </button>
                    <button 
                        onClick={onPlayPause} 
                        className="w-20 h-20 bg-blue-600 text-white rounded-full flex items-center justify-center shadow-xl shadow-blue-500/30 active:scale-95 transition-transform border border-blue-500"
                    >
                        {isPlaying ? <Pause size={32} fill="currentColor" /> : <Play size={32} fill="currentColor" className="ml-1" />}
                    </button>
                    <button onClick={onNext} className="p-2 text-white active:scale-90 transition-transform">
                        <SkipForward size={32} className="fill-current" />
                    </button>
                    <button 
                        onClick={() => { setIsSleepTimerOpen(false); setIsQueueOpen(true); }}
                        className="p-2 text-white/60 active:scale-90 transition-transform"
                    >
                        <ListMusic size={24} />
                    </button>
                </div>

            </div>

            {/* Queue Bottom Sheet (Re-designed to match PC PlaybackQueue logic) */}
            <AnimatePresence>
                {isQueueOpen && (
                    <>
                        <MotionDiv 
                            className="fixed inset-0 z-[210] bg-black/60 backdrop-blur-sm"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => setIsQueueOpen(false)}
                        />
                        <MotionDiv 
                            className="fixed bottom-0 left-0 right-0 z-[220] bg-slate-900 rounded-t-[32px] max-h-[70vh] flex flex-col overflow-hidden border-t border-white/10 shadow-2xl"
                            initial={{ y: "100%" }}
                            animate={{ y: 0 }}
                            exit={{ y: "100%" }}
                            transition={{ type: "spring", damping: 30, stiffness: 300 }}
                        >
                            {/* Drag Handle */}
                            <div className="w-full flex justify-center pt-3 pb-2" onClick={() => setIsQueueOpen(false)}>
                                <div className="w-12 h-1.5 bg-white/20 rounded-full"></div>
                            </div>

                            {/* Header */}
                            <div className="px-5 pt-2 pb-4 flex items-center justify-between border-b border-white/5 bg-slate-900">
                                <div className="flex items-end gap-2">
                                    <h2 className="text-xl font-bold text-white">播放队列</h2>
                                    <span className="text-xs text-white/40 font-medium mb-1">{playQueue.length} 首歌曲</span>
                                </div>
                                <div className="flex items-center gap-3 text-xs text-white/50">
                                    <button 
                                        onClick={() => setQueueMetaDisplay(prev => prev === 'duration' ? 'size' : 'duration')}
                                        className="flex items-center gap-1 active:text-white transition-colors"
                                    >
                                        {queueMetaDisplay === 'duration' ? <Clock size={14} /> : <HardDrive size={14} />}
                                        {queueMetaDisplay === 'duration' ? '时长' : '大小'}
                                    </button>
                                    <div className="w-[1px] h-3 bg-white/10"></div>
                                    <button onClick={onClearQueue} className="flex items-center gap-1 active:text-red-400 transition-colors">
                                        <Trash2 size={14} /> 清空
                                    </button>
                                </div>
                            </div>

                            {/* Action Bar: Mode or Search */}
                            <div className="px-3 py-2 bg-white/5 border-b border-white/5 flex items-center h-14 shrink-0">
                                {isSearching ? (
                                    <div className="flex-1 flex items-center gap-2 px-2 animate-in fade-in duration-200">
                                        <Search size={16} className="text-white/40" />
                                        <input 
                                            ref={searchInputRef}
                                            type="text" 
                                            value={queueSearchQuery}
                                            onChange={(e) => setQueueSearchQuery(e.target.value)}
                                            placeholder="搜索队列..."
                                            className="flex-1 bg-transparent border-none outline-none text-sm text-white placeholder:text-white/30"
                                        />
                                        <button 
                                            onClick={() => { setIsSearching(false); setQueueSearchQuery(''); }}
                                            className="p-1 rounded-full bg-white/10 text-white/50"
                                        >
                                            <X size={14} />
                                        </button>
                                    </div>
                                ) : (
                                    <div className="flex items-center justify-between w-full px-1">
                                        <button 
                                            onClick={onToggleMode}
                                            className="flex items-center gap-2 px-3 py-1.5 rounded-lg active:bg-white/10 transition-colors"
                                        >
                                            {getModeIcon()}
                                            <span className="text-sm font-medium text-white/70">{getModeText()}</span>
                                        </button>
                                        <button 
                                            onClick={() => setIsSearching(true)}
                                            className="p-2 rounded-full active:bg-white/10 text-white/50 transition-colors"
                                        >
                                            <Search size={18} />
                                        </button>
                                    </div>
                                )}
                            </div>

                            {/* List */}
                            <div ref={queueListRef} className="flex-1 overflow-y-auto px-0 pb-8 custom-scrollbar bg-slate-900/50">
                                {filteredQueue.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center h-40 text-white/30 gap-2 mt-10">
                                        <ListMusic size={32} />
                                        <span className="text-sm">队列为空</span>
                                    </div>
                                ) : (
                                    filteredQueue.map((item, i) => {
                                        const isActive = item.id === song.id;
                                        const meta = queueMetaDisplay === 'duration' 
                                            ? (item.duration && item.duration !== '00:00' ? item.duration : '--:--') 
                                            : (item.fileSize || '--');

                                        return (
                                            <div 
                                                key={`${item.id}-${i}`}
                                                data-active={isActive}
                                                className={`group flex items-center h-16 px-4 border-l-2 transition-all active:bg-white/5 ${isActive ? 'bg-white/10 border-blue-500' : 'border-transparent'}`}
                                                onClick={() => onPlay(item)}
                                            >
                                                {/* Left Indicator */}
                                                <div className="w-8 shrink-0 flex items-center justify-center mr-3">
                                                    {isActive && isPlaying ? (
                                                        <div className="flex items-end gap-[2px] h-3">
                                                            <div className="w-[2px] bg-blue-400 animate-[bounce_1s_infinite] h-2"></div>
                                                            <div className="w-[2px] bg-blue-400 animate-[bounce_1.2s_infinite] h-3"></div>
                                                            <div className="w-[2px] bg-blue-400 animate-[bounce_0.8s_infinite] h-1.5"></div>
                                                        </div>
                                                    ) : (
                                                        <span className={`text-xs font-mono ${isActive ? 'text-blue-400' : 'text-white/30'}`}>{i + 1}</span>
                                                    )}
                                                </div>

                                                {/* Cover & Info */}
                                                <div className="relative w-10 h-10 rounded-lg overflow-hidden bg-white/10 shrink-0 border border-white/5 mr-3">
                                                    {item.coverUrl ? <LazyImage src={item.coverUrl} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center"><Music size={16} className="text-white/20" /></div>}
                                                </div>

                                                <div className="flex-1 min-w-0 pr-2">
                                                    <div className={`text-sm font-bold truncate ${isActive ? 'text-blue-400' : 'text-white/90'}`}>{item.title}</div>
                                                    <div className={`text-xs truncate ${isActive ? 'text-blue-400/60' : 'text-white/40'}`}>{item.artist}</div>
                                                </div>

                                                {/* Meta / Actions */}
                                                <div className="flex items-center gap-3 pl-2">
                                                    <span className="text-xs font-mono text-white/30 w-10 text-right">{meta}</span>
                                                    
                                                    {/* Play Next Action (Only if supported) */}
                                                    {onPlayNext && (
                                                        <button 
                                                            onClick={(e) => { e.stopPropagation(); onPlayNext(item); }}
                                                            className="text-white/30 active:text-white p-1"
                                                        >
                                                            <ListPlus size={16} />
                                                        </button>
                                                    )}

                                                    <button 
                                                        onClick={(e) => onRemoveFromQueue(e, item.id)}
                                                        className="text-white/30 active:text-red-400 p-1"
                                                    >
                                                        <X size={16} />
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </MotionDiv>
                    </>
                )}
            </AnimatePresence>

            {/* Sleep Timer Bottom Sheet */}
            <AnimatePresence>
                {isSleepTimerOpen && (
                    <>
                        <MotionDiv
                            data-testid="mobile-sleep-timer-backdrop"
                            className="fixed inset-0 z-[210] bg-black/60 backdrop-blur-sm"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onPointerDown={(e: React.PointerEvent) => e.stopPropagation()}
                            onClick={closeSleepTimer}
                        />
                        <MotionDiv
                            role="dialog"
                            aria-modal="true"
                            aria-label="睡眠定时"
                            data-testid="mobile-sleep-timer-sheet"
                            className="fixed bottom-0 left-0 right-0 z-[220] bg-slate-900 rounded-t-[32px] max-h-[80vh] overflow-y-auto border-t border-white/10 shadow-2xl pb-[env(safe-area-inset-bottom)]"
                            initial={{ y: "100%" }}
                            animate={{ y: 0 }}
                            exit={{ y: "100%" }}
                            transition={{ type: "spring", damping: 30, stiffness: 300 }}
                            onPointerDown={(e: React.PointerEvent) => e.stopPropagation()}
                        >
                            {/* Drag Handle */}
                            <div
                                data-testid="mobile-sleep-timer-handle"
                                className="w-full flex justify-center pt-3 pb-2 cursor-pointer"
                                onClick={closeSleepTimer}
                            >
                                <div className="w-12 h-1.5 bg-white/20 rounded-full"></div>
                            </div>

                            {/* Header */}
                            <div className="px-5 pt-2 pb-4 flex items-center justify-between border-b border-white/5">
                                <h2 className="text-xl font-bold text-white">睡眠定时</h2>
                                {timerHeaderStatus && (
                                    <span
                                        data-testid="mobile-sleep-timer-header-status"
                                        className="text-xs font-mono tabular-nums text-blue-300"
                                    >
                                        {timerHeaderStatus}
                                    </span>
                                )}
                            </div>

                            {/* Presets Grid */}
                            <div className="grid grid-cols-2 gap-3 px-5 pt-4">
                                {SLEEP_TIMER_PRESETS.map((minutes) => {
                                    const isSelected = sleepTimer.mode === 'countdown' && activePresetMinutes === minutes;
                                    return (
                                        <button
                                            key={minutes}
                                            type="button"
                                            data-testid={`sleep-timer-preset-${minutes}`}
                                            aria-pressed={isSelected}
                                            onClick={() => handleSelectPresetMinutes(minutes)}
                                            className={`min-h-12 rounded-2xl text-sm font-bold transition-colors ${
                                                isSelected
                                                    ? 'bg-blue-500/20 border border-blue-400/50 text-blue-300'
                                                    : 'bg-white/5 border border-transparent text-white/80 active:bg-white/10'
                                            }`}
                                        >
                                            {minutes} 分钟
                                        </button>
                                    );
                                })}
                            </div>

                            {/* End of Track Option */}
                            <div className="px-5 mt-3">
                                <button
                                    type="button"
                                    data-testid="sleep-timer-track-end"
                                    aria-pressed={sleepTimer.mode === 'track-end'}
                                    onClick={handleSelectEndOfTrack}
                                    className={`w-full min-h-12 px-4 rounded-2xl flex items-center justify-between text-sm font-bold transition-colors ${
                                        sleepTimer.mode === 'track-end'
                                            ? 'bg-blue-500/20 border border-blue-400/50 text-blue-300'
                                            : 'bg-white/5 border border-transparent text-white/80 active:bg-white/10'
                                    }`}
                                >
                                    <span>播完当前曲目</span>
                                    {sleepTimer.mode === 'track-end' && <Check size={18} className="text-blue-400 shrink-0" />}
                                </button>
                            </div>

                            {/* Custom Minutes Form */}
                            <form
                                onSubmit={handleCustomMinutesSubmit}
                                className={`px-5 mt-4 ${timerActive ? '' : 'pb-6'}`}
                            >
                                <div className="flex items-center gap-2.5">
                                    <input
                                        ref={customMinutesInputRef}
                                        type="text"
                                        inputMode="numeric"
                                        pattern="[0-9]*"
                                        aria-label="自定义定时分钟数"
                                        aria-invalid={Boolean(customMinutesError)}
                                        placeholder="自定义 1–180 分钟"
                                        value={customMinutesInput}
                                        onChange={(e) => {
                                            setCustomMinutesInput(e.target.value);
                                            if (customMinutesError) setCustomMinutesError(null);
                                        }}
                                        className={`flex-1 min-w-0 min-h-12 px-4 rounded-2xl bg-white/10 border text-sm text-white font-mono placeholder:text-white/40 focus:outline-none transition-colors ${
                                            customMinutesError
                                                ? 'border-rose-400 focus:border-rose-400'
                                                : 'border-white/10 focus:border-blue-400/60'
                                        }`}
                                    />
                                    <button
                                        type="submit"
                                        data-testid="sleep-timer-custom-submit"
                                        className="min-h-12 px-5 rounded-2xl bg-blue-600 active:bg-blue-500 text-white text-sm font-bold shrink-0 transition-colors"
                                    >
                                        {timerActive ? '重设' : '开启'}
                                    </button>
                                </div>
                                {customMinutesError && (
                                    <p role="alert" className="mt-2 text-xs text-rose-400">
                                        {customMinutesError}
                                    </p>
                                )}
                            </form>

                            {/* Cancel Footer */}
                            {timerActive && (
                                <div className="px-5 pt-4 pb-6">
                                    <button
                                        type="button"
                                        data-testid="sleep-timer-cancel"
                                        onClick={handleCancelSleepTimer}
                                        className="w-full min-h-12 rounded-2xl bg-white/5 active:bg-rose-500/20 text-rose-300 text-sm font-bold transition-colors"
                                    >
                                        取消定时
                                    </button>
                                </div>
                            )}
                        </MotionDiv>
                    </>
                )}
            </AnimatePresence>
        </MotionDiv>
    );
};

export const SubscribedMobilePlayer: React.FC<Omit<MobilePlayerProps, 'currentTime' | 'duration' | 'playQueue'>> = props => {
    const progress = usePlayerProgress(); const queue = usePlayerQueue();
    return <MobilePlayer {...props} {...progress} {...queue} />;
};
