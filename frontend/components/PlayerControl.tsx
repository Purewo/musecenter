import { usePlayerActions, usePlayerProgress, usePlayerState } from '../hooks/usePlayerSubscriptions';
import { ProgressSpectrum } from './common/ProgressSpectrum';
import { useKugouStatus } from '../contexts/WebUpgradeContext';
import { useToast } from '../contexts/ToastContext';
import { KugouTransferModal } from './kugou/KugouTransferModal';
import { Cloud, Loader2, RotateCcw } from 'lucide-react';

import React, { useRef, useState, useEffect, useMemo } from 'react';
import { Song, PlayMode } from '../types';
import type { SleepTimerState } from '../types';
import { SleepTimer } from './SleepTimer';
import { 
  Play, 
  Pause, 
  SkipBack, 
  SkipForward, 
  Repeat, 
  Repeat1, 
  Shuffle, 
  Volume2, 
  Volume1, // Added Volume1 for low volume state
  VolumeX, 
  ListMusic, 
  Maximize2, 
  Heart,
  Star,
  Minimize2,
  Mic2,
  Download,
  MessageSquareText, 
  MonitorPlay, 
  MoreHorizontal
} from 'lucide-react';
import { formatDuration } from '../utils/formatters';
import { LazyImage } from './common/LazyImage';

interface PlayerControlProps {
  currentSong: Song | null;
  isPlaying: boolean;
  onPlayPause: () => void;
  isFullScreen: boolean;
  isImmersive?: boolean;
  onToggleFullScreen: () => void;
  currentTime: number;
  duration: number;
  volume: number;
  onSeek: (time: number) => void;
  onVolumeChange: (volume: number) => void;
  playMode: PlayMode;
  onToggleMode: () => void;
  onNext: () => void;
  onPrev: () => void;
  isBuffering: boolean;
  onToggleQueue: (e: React.MouseEvent) => void;
  onToggleLike: (song: Song) => void;
  onDownload?: (song: Song) => void;
  onMoreOptions?: (e: React.MouseEvent, song: Song) => void;
  sleepTimer?: SleepTimerState;
  isSleepTimerOpen?: boolean;
  onToggleSleepTimer?: (e: React.MouseEvent) => void;
  onCloseSleepTimer?: () => void;
  onStartSleepTimer?: (minutes: number) => boolean;
  onStopAfterCurrentTrack?: () => void;
  onCancelSleepTimer?: () => void;
  onSleepTimerToast?: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const PlayerControl: React.FC<PlayerControlProps> = ({
  currentSong,
  isPlaying,
  onPlayPause,
  isFullScreen,
  isImmersive = false,
  onToggleFullScreen,
  currentTime,
  duration,
  volume,
  onSeek,
  onVolumeChange,
  playMode,
  onToggleMode,
  onNext,
  onPrev,
  isBuffering,
  onToggleQueue,
  onToggleLike,
  onDownload,
  onMoreOptions,
  sleepTimer = { mode: 'off' },
  isSleepTimerOpen = false,
  onToggleSleepTimer,
  onCloseSleepTimer,
  onStartSleepTimer,
  onStopAfterCurrentTrack,
  onCancelSleepTimer,
  onSleepTimerToast
}) => {
  const playerState = usePlayerState();
  const playerActions = usePlayerActions();
  const { showToast } = useToast();
  const isKugouPreview = currentSong?.source === 'kugou-preview';
  const kugouStatus = useKugouStatus(isKugouPreview);
  const canTransfer = isKugouPreview && kugouStatus.data?.capabilities.canTransfer === true;
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const lastAccompErrorRef = useRef<string | null>(null);
  const accomp = playerState.accompaniment;
  const previewDetails = isKugouPreview ? playerState.previewDetails : null;
  const bufferState = playerState.bufferState;

  useEffect(() => {
      if (accomp.error && accomp.error !== lastAccompErrorRef.current) {
          lastAccompErrorRef.current = accomp.error;
          const readable = /^\?+$/.test(accomp.error.trim())
              ? '当前曲目网页伴奏暂不可用，已保持原声播放'
              : accomp.error;
          showToast(readable, 'warning');
      } else if (!accomp.error) {
          lastAccompErrorRef.current = null;
      }
  }, [accomp.error, showToast]);

  const handleToggleAccompaniment = () => {
      if (!currentSong) return;
      if (accomp.pending) {
          playerActions.cancelAccompaniment();
          showToast('已取消伴奏切换', 'info');
          return;
      }
      void playerActions.setAccompanimentEnabled(accomp.mode === 'original');
  };
  const containerRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  
  // Progress Bar Dragging
  const [isDraggingProgress, setIsDraggingProgress] = useState(false);
  const [dragProgress, setDragProgress] = useState(0); 

  // Volume Dragging & Hover
  const volumeBarRef = useRef<HTMLDivElement>(null);
  const [isDraggingVolume, setIsDraggingVolume] = useState(false);
  const [isHoveringVolume, setIsHoveringVolume] = useState(false);

  // --- Auto-Hide Logic ---
  const isAutoHideActive = isImmersive;
  const [isVisible, setIsVisible] = useState(true);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const startHideTimer = () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      hideTimerRef.current = setTimeout(() => {
          setIsVisible(false);
      }, 3500);
  };

  useEffect(() => {
      if (!isAutoHideActive || isSleepTimerOpen) {
          setIsVisible(true);
          if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      } else {
          setIsVisible(true);
          startHideTimer();
      }
      return () => {
          if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      };
  }, [isAutoHideActive, isSleepTimerOpen]);

  const handleMouseEnter = () => {
      if (!isAutoHideActive) return;
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      setIsVisible(true);
  };

  const handleMouseLeave = () => {
      if (!isAutoHideActive || isDraggingProgress || isDraggingVolume || isSleepTimerOpen) return;
      startHideTimer();
  };

  // --- Audio Progress Drag Logic ---
  useEffect(() => {
    if (isDraggingProgress) {
      const handleMove = (e: MouseEvent) => {
        if (!progressBarRef.current) return;
        const rect = progressBarRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const percentage = Math.max(0, Math.min(100, (x / rect.width) * 100));
        setDragProgress(percentage);
      };

      const handleUp = (e: MouseEvent) => {
        if (!progressBarRef.current) return;
        const rect = progressBarRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const percentage = Math.max(0, Math.min(1, x / rect.width));
        if (duration > 0) onSeek(percentage * duration);
        setIsDraggingProgress(false);
      };

      window.addEventListener('mousemove', handleMove);
      window.addEventListener('mouseup', handleUp);
      return () => {
        window.removeEventListener('mousemove', handleMove);
        window.removeEventListener('mouseup', handleUp);
      };
    }
  }, [isDraggingProgress, duration, onSeek]);

  const handleSeekStart = (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (duration <= 0 || !progressBarRef.current) return;
      setIsDraggingProgress(true);
      handleMouseEnter();
      const rect = progressBarRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      setDragProgress(Math.max(0, Math.min(100, (x / rect.width) * 100)));
  };

  // --- Volume Logic (Logarithmic) ---
  
  // Convert Linear Audio Volume (0-1) to Perceived Slider Percentage (0-100)
  // Using Cubic Root: slider = volume^(1/3)
  const perceivedVolume = useMemo(() => {
      return Math.pow(volume, 1/3) * 100;
  }, [volume]);

  // Convert Perceived Slider Percentage (0-100) to Linear Audio Volume (0-1)
  // Using Cube: volume = (slider/100)^3
  const calculateVolumeFromEvent = (clientX: number) => {
      if (!volumeBarRef.current) return 0;
      const rect = volumeBarRef.current.getBoundingClientRect();
      const x = clientX - rect.left;
      // Clamp slider percentage 0-1
      const sliderPercent = Math.max(0, Math.min(1, x / rect.width));
      // Apply Cubic curve for audio
      const audioVol = Math.pow(sliderPercent, 3); 
      // Round to 2 decimals for cleanliness
      return Math.round(audioVol * 100) / 100;
  };

  useEffect(() => {
      if (isDraggingVolume) {
          const handleMove = (e: MouseEvent) => {
              const newVol = calculateVolumeFromEvent(e.clientX);
              onVolumeChange(newVol);
          };
          const handleUp = () => {
              setIsDraggingVolume(false);
          };
          window.addEventListener('mousemove', handleMove);
          window.addEventListener('mouseup', handleUp);
          return () => {
              window.removeEventListener('mousemove', handleMove);
              window.removeEventListener('mouseup', handleUp);
          };
      }
  }, [isDraggingVolume, onVolumeChange]);

  const handleVolumeMouseDown = (e: React.MouseEvent) => {
      e.preventDefault();
      setIsDraggingVolume(true);
      const newVol = calculateVolumeFromEvent(e.clientX);
      onVolumeChange(newVol);
  };

  // --- Render Helpers ---
  
  const progressPercent = isDraggingProgress 
      ? dragProgress 
      : (duration > 0 ? (currentTime / duration) * 100 : 0);
  
  const displayTime = isDraggingProgress 
      ? (dragProgress / 100) * duration 
      : currentTime;

  const isDark = isFullScreen;
  
  // Theme Styles
  const textPrimary = isDark ? "text-white" : "text-slate-900";
  const textSecondary = isDark ? "text-white/60" : "text-slate-500";
  const textTime = isDark ? "text-white/70" : "text-slate-500"; 
  const btnBase = `p-2 rounded-full transition-all ${isDark ? 'text-white/70 hover:text-white hover:bg-white/10' : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'}`;
  const btnControl = `p-2 rounded-full transition-all ${isDark ? 'text-white/70 hover:text-blue-400 hover:bg-white/10' : 'text-slate-500 hover:text-blue-600 hover:bg-blue-50'}`;
  const btnActive = isDark ? "text-blue-400" : "text-blue-600";
  
  const zIndexClass = isImmersive ? 'z-[210]' : 'z-[90]';
  const positionClass = isImmersive ? 'fixed bottom-0' : 'absolute bottom-0';
  const containerStyle = isDark 
    ? `bg-gradient-to-t from-black/90 via-[#0f172a]/90 to-transparent border-t-0 ${positionClass} h-32 pb-8 pt-10 items-end` 
    : `bg-white shadow-[0_-4px_20px_rgba(0,0,0,0.02)] ${positionClass} h-20 pb-2 pt-3`; 

  const showBar = !!currentSong && (!isAutoHideActive || isVisible);
  const visibilityClass = showBar ? "translate-y-0 opacity-100" : "translate-y-[120%] opacity-0";

  const getModeIcon = () => {
    switch (playMode) {
      case PlayMode.SINGLE_LOOP: return <Repeat1 size={20} className={btnActive} />;
      case PlayMode.SHUFFLE: return <Shuffle size={20} className={btnActive} />;
      default: return <Repeat size={20} />;
    }
  };

  const getVolumeIcon = () => {
      if (volume === 0) return <VolumeX size={20} />;
      // Use perceived volume for icon states to match user expectation
      if (perceivedVolume < 50) return <Volume1 size={20} />;
      return <Volume2 size={20} />;
  };

  return (
    <>
      {isKugouPreview && currentSong?.kugouTrack && (
          <KugouTransferModal
              isOpen={transferModalOpen}
              items={[{
                  hash: currentSong.kugouTrack.hash,
                  albumId: currentSong.kugouTrack.albumId,
                  albumAudioId: currentSong.kugouTrack.albumAudioId,
                  duration: currentSong.kugouTrack.duration ?? currentSong.durationSec,
                  title: currentSong.title,
                  artist: currentSong.artist,
                  album: currentSong.album,
                  coverUrl: currentSong.coverUrl,
              }]}
              onClose={() => setTransferModalOpen(false)}
          />
      )}
      {isImmersive && (
          <div className="fixed bottom-0 left-0 right-0 h-10 z-[205] bg-transparent" onMouseEnter={handleMouseEnter} />
      )}

      <div 
        ref={containerRef}
        className={`left-0 right-0 px-6 flex transition-[transform,opacity] duration-500 ease-in-out group/player select-none ${zIndexClass} ${containerStyle} ${visibilityClass}`}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        
        {(bufferState.autoplayBlocked || bufferState.phase === 'failed') && currentSong && (
          <div role="status" className="absolute -top-11 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-full bg-slate-900/90 px-4 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur-md border border-white/10">
              <span>{bufferState.autoplayBlocked ? '浏览器阻止了自动播放' : (bufferState.message || '音频播放失败')}</span>
              {bufferState.autoplayBlocked ? (
                  <button type="button" onClick={() => playerActions.setIsPlaying(true)} className="rounded-full bg-blue-500 px-3 py-0.5 text-[11px] font-bold text-white hover:bg-blue-400">点击继续</button>
              ) : (
                  <button type="button" onClick={() => void playerActions.handlePlaySong(currentSong)} className="inline-flex items-center gap-1 rounded-full bg-blue-500 px-3 py-0.5 text-[11px] font-bold text-white hover:bg-blue-400"><RotateCcw size={11} /> 重试</button>
              )}
          </div>
        )}

        {/* --- Top Progress Bar --- */}
        <div 
          ref={progressBarRef}
          className={`absolute left-0 right-0 cursor-pointer z-20 group/bar top-0 ${isFullScreen ? 'h-6' : 'h-4'}`}
          onMouseDown={handleSeekStart}
        >
           <ProgressSpectrum className={`pointer-events-none absolute left-0 w-full ${isDark ? 'bottom-1/2 h-5' : 'bottom-full h-4'}`} />
           <div className={`absolute left-0 right-0 transition-all duration-200 ${isDark ? 'top-1/2 -translate-y-1/2 h-[3px] group-hover/bar:h-[5px] bg-white/10' : 'top-0 h-[2px] group-hover/bar:h-[4px] bg-slate-200'}`}>
               <div className={`h-full relative bg-blue-500 ${isDraggingProgress ? 'transition-none' : 'transition-all duration-75 ease-linear'}`} style={{ width: `${progressPercent}%` }}>
                  <div className={`absolute right-0 translate-x-1/2 w-7 h-7 bg-white rounded-full shadow-[0_2px_6px_rgba(0,0,0,0.2)] border border-slate-100 flex items-center justify-center opacity-0 group-hover/player:opacity-100 transition-all duration-200 scale-90 hover:scale-110 z-30 cursor-grab active:cursor-grabbing ${isDraggingProgress ? 'opacity-100 scale-110' : ''} ${isDark ? 'top-1/2 -translate-y-1/2' : 'top-0 -translate-y-1/2'}`}>
                      <Star size={18} className={`text-blue-500 fill-blue-500 ${isPlaying ? 'animate-[spin_3s_linear_infinite]' : 'animate-[spin_12s_linear_infinite]'}`} strokeWidth={0}/>
                  </div>
               </div>
           </div>
        </div>

        <div className="relative flex items-center justify-between w-full mx-auto h-16">
          
          {/* --- LEFT: Info --- */}
          <div className="flex-1 flex items-center justify-start gap-4 min-w-0 pr-40">
             {currentSong ? (
                 <>
                 <div 
                    className={`relative w-12 h-12 rounded-lg overflow-hidden shadow-sm shrink-0 cursor-pointer group/cover ${isDark ? 'bg-white/5 ring-1 ring-white/10' : 'bg-slate-100 border border-slate-200'}`}
                    onClick={onToggleFullScreen}
                 >
                    <LazyImage src={currentSong.coverUrl} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/cover:opacity-100 transition-opacity flex items-center justify-center backdrop-blur-[1px]">
                        {isFullScreen ? <Minimize2 size={18} className="text-white" /> : <Maximize2 size={18} className="text-white" />}
                    </div>
                 </div>
                 <div className="flex flex-col justify-center gap-0.5 min-w-0 max-w-[180px]">
                    <div className="flex items-center gap-1.5">
                       <span className={`font-bold truncate text-sm cursor-pointer hover:underline ${textPrimary}`} onClick={onToggleFullScreen} title={currentSong.title}>{currentSong.title}</span>
                       {isKugouPreview && (
                           <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-500 font-bold leading-tight shrink-0">
                               {previewDetails?.isTrial ? '片段试听' : (previewDetails?.qualityLabel || '在线试听')}
                           </span>
                       )}
                       {!isKugouPreview && currentSong.isVip && <span className="text-[9px] px-1 bg-amber-400 text-black rounded font-bold leading-tight shrink-0">VIP</span>}
                    </div>
                    <span className={`text-xs truncate cursor-pointer hover:opacity-100 transition-opacity ${textSecondary}`} title={currentSong.artist}>{currentSong.artist}</span>
                 </div>
                 <div className="flex items-center gap-4 ml-1">
                     <div className="flex items-center gap-2">
                         {!isKugouPreview && (
                             <button className={`p-2 rounded-full transition-all hover:scale-110 ${currentSong.isFavorite ? 'text-red-500' : `${isDark ? 'text-white/50 hover:text-red-500' : 'text-slate-400 hover:text-red-500'}`}`} onClick={() => onToggleLike(currentSong)}>
                                 <Heart size={22} className={currentSong.isFavorite ? "fill-current" : ""} />
                             </button>
                         )}
                         {canTransfer && (
                             <button type="button" title="转存到个人库" aria-label="转存到个人库" onClick={() => setTransferModalOpen(true)} className={`${btnBase} text-sky-500`}><Cloud size={20} /></button>
                         )}
                         {isDark && !isKugouPreview && (
                             <>
                                 <button className={btnBase} onClick={() => onDownload && onDownload(currentSong)}><Download size={22} /></button>
                                 <button className={btnBase} onClick={(e) => onMoreOptions && onMoreOptions(e, currentSong)}><MoreHorizontal size={22} /></button>
                             </>
                         )}
                     </div>
                     <div className={`text-sm font-bold tracking-wider ${textTime} font-mono hidden xl:block whitespace-nowrap ml-2`}>
                         <span>{formatDuration(displayTime)}</span><span className="mx-1 opacity-50">/</span><span>{formatDuration(duration)}</span>
                     </div>
                 </div>
                 </>
             ) : (<div className="flex items-center gap-3 opacity-0"><div className="w-12 h-12 bg-slate-200 rounded-lg"></div></div>)}
          </div>

          {/* --- CENTER: Controls --- */}
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center gap-6 z-10">
             <button onClick={onToggleMode} className={btnBase} title="播放模式">{getModeIcon()}</button>
             <button onClick={onPrev} disabled={!currentSong} className={`${btnControl} disabled:opacity-30`}><SkipBack size={20} className="fill-current" /></button>
             <button onClick={onPlayPause} disabled={!currentSong} className="w-12 h-12 bg-blue-600 hover:bg-blue-50 text-white rounded-full flex items-center justify-center shadow-lg shadow-blue-500/40 hover:scale-105 active:scale-95 transition-all disabled:opacity-50 disabled:shadow-none">
                {isPlaying && isBuffering ? <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div> : isPlaying ? <Pause size={22} className="fill-current" /> : <Play size={22} className="fill-current ml-1" />}
             </button>
             <button onClick={onNext} disabled={!currentSong} className={`${btnControl} disabled:opacity-30`}><SkipForward size={20} className="fill-current" /></button>
          </div>

          {/* --- RIGHT: Volume & Queue --- */}
          <div className="flex-1 flex items-center justify-end gap-5 min-w-0 pl-40">
               {/* Logarithmic Volume Control */}
               <div 
                  className="flex items-center gap-2 group/vol relative"
                  onMouseEnter={() => setIsHoveringVolume(true)}
                  onMouseLeave={() => setIsHoveringVolume(false)}
               >
                   <button 
                      className={`${btnBase} ${volume === 0 ? 'text-slate-400' : ''}`}
                      onClick={() => onVolumeChange(volume === 0 ? 0.5 : 0)}
                   >
                      {getVolumeIcon()}
                   </button>
                   
                   {/* Custom Volume Bar Container */}
                   <div 
                        className="w-24 h-6 flex items-center cursor-pointer relative"
                        ref={volumeBarRef}
                        onMouseDown={handleVolumeMouseDown}
                   >
                        {/* Bubble Tooltip */}
                        <div 
                            className={`absolute -top-9 transform -translate-x-1/2 bg-slate-800 text-white text-[10px] font-bold py-1 px-2 rounded-md shadow-lg pointer-events-none transition-all duration-200 z-50 flex flex-col items-center
                                ${isDraggingVolume || isHoveringVolume ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-2 scale-90'}
                            `}
                            style={{ left: `${perceivedVolume}%` }}
                        >
                            {Math.round(perceivedVolume)}%
                            <div className="w-2 h-2 bg-slate-800 rotate-45 -mt-1 translate-y-1/2"></div>
                        </div>

                        {/* Track Background */}
                        <div className="w-full h-1 bg-slate-200/50 rounded-full overflow-hidden relative">
                            {/* Fill */}
                            <div 
                                className={`absolute left-0 top-0 bottom-0 bg-blue-500 rounded-full ${isDraggingVolume ? 'transition-none' : 'transition-all duration-300'}`} 
                                style={{ width: `${perceivedVolume}%` }}
                            ></div>
                        </div>
                        
                        {/* Handle */}
                        <div 
                            className={`absolute h-3 w-3 bg-white rounded-full shadow-md border border-slate-100 pointer-events-none transition-all duration-200
                                ${isDraggingVolume || isHoveringVolume ? 'scale-100 opacity-100' : 'scale-0 opacity-0'}
                            `}
                            style={{ left: `calc(${perceivedVolume}% - 6px)` }}
                        ></div>
                   </div>
               </div>
               
               <div className={`w-[1px] h-4 ${isDark ? 'bg-white/10' : 'bg-slate-300'}`}></div>
               {!isFullScreen && currentSong && (currentSong.source === 'backend' || isKugouPreview) && (
                   <button
                       type="button"
                       onClick={handleToggleAccompaniment}
                       title={accomp.pending ? '正在切换伴奏（点击取消）' : (accomp.mode === 'accompaniment' ? '切换回原唱' : '切换伴奏模式')}
                       aria-label={accomp.mode === 'accompaniment' ? '切换回原唱' : '切换伴奏模式'}
                       aria-pressed={accomp.mode === 'accompaniment'}
                       className={`p-2 rounded-full transition-all ${accomp.mode === 'accompaniment' ? 'text-sky-400 bg-sky-500/20' : btnBase}`}
                   >
                       {accomp.pending ? <Loader2 size={18} className="animate-spin text-sky-400" /> : <Mic2 size={18} />}
                   </button>
               )}
               {onToggleSleepTimer && onCloseSleepTimer && onStartSleepTimer && onStopAfterCurrentTrack && onCancelSleepTimer && (
                   <SleepTimer
                       sleepTimer={sleepTimer}
                       isOpen={isSleepTimerOpen}
                       onToggle={onToggleSleepTimer}
                       onClose={onCloseSleepTimer}
                       onStartMinutes={onStartSleepTimer}
                       onStopAfterCurrentTrack={onStopAfterCurrentTrack}
                       onCancel={onCancelSleepTimer}
                       onToast={onSleepTimerToast}
                       isDark={isDark}
                       isImmersive={isImmersive}
                       triggerClassName={btnBase}
                   />
               )}
               <button onClick={onToggleQueue} className={`${btnBase} relative queue-toggle-btn`} title="播放列表"><ListMusic size={20} /></button>
          </div>

        </div>
      </div>
    </>
  );
};

export const SubscribedPlayerControl: React.FC<Omit<PlayerControlProps, 'currentTime' | 'duration'>> = props => {
    const progress = usePlayerProgress();
    return <PlayerControl {...props} {...progress} />;
};
