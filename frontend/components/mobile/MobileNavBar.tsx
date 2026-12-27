import React, { useMemo } from 'react';
import { Home, Compass, Library, User, Play, Pause, Disc, SkipBack, SkipForward, Moon } from 'lucide-react';
import { Song, View, type SleepTimerState } from '../../types';
import type { BufferState } from '../../utils/playbackBuffer';
import { LazyImage } from '../common/LazyImage';
import { generateCoverStyle } from '../../utils/generativeArt';
import { formatSleepTimerAriaLabel, formatSleepTimerCompactLabel, isSleepTimerFading } from './mobileSleepTimer';

interface MobileNavBarProps {
  currentView: View;
  onNavigate: (view: View) => void;
  currentSong: Song | null;
  isPlaying: boolean;
  onPlayPause: () => void;
  onExpandPlayer: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  sleepTimer?: SleepTimerState;
  bufferState?: BufferState;
  previewDetails?: { isTrial: boolean; qualityLabel?: string } | null;
}

export const MobileNavBar: React.FC<MobileNavBarProps> = ({
  currentView,
  onNavigate,
  currentSong,
  isPlaying,
  onPlayPause,
  onExpandPlayer,
  onNext,
  onPrev,
  sleepTimer,
  bufferState,
  previewDetails,
}) => {
  const sleepTimerLabel = formatSleepTimerCompactLabel(sleepTimer);
  const sleepTimerFading = isSleepTimerFading(sleepTimer);
  const isOnlinePreview = currentSong?.source === 'kugou-preview';
  const recoveryHint = bufferState?.autoplayBlocked
    ? '点击播放继续'
    : bufferState?.phase === 'failed'
      ? '加载失败，点击重试'
      : null;

  // Generative Style for missing cover
  const genStyle = useMemo(() =>
      (currentSong && !currentSong.coverUrl) ? generateCoverStyle(currentSong.id, currentSong.title) : {},
      [currentSong?.id, currentSong?.title]
  );

  return (
    <div className="fixed bottom-0 left-0 right-0 z-[100] px-4 pb-6 pt-2 pointer-events-none">
      <div className="pointer-events-auto flex flex-col gap-3">

        {/* 1. Mini Player Island (Floating above Nav) */}
        {currentSong && (
          <div
            onClick={onExpandPlayer}
            className="group relative overflow-hidden rounded-[24px] p-2 pr-3 flex items-center gap-3 shadow-[0_8px_32px_rgba(0,0,0,0.25)] border border-white/10 animate-in slide-in-from-bottom-10 duration-500 cursor-pointer"
          >
            {/* Dynamic Background Layer */}
            <div className="absolute inset-0 z-0">
                {currentSong.coverUrl ? (
                    <img
                        src={currentSong.coverUrl}
                        className="w-full h-full object-cover blur-2xl scale-150 opacity-60"
                        alt=""
                    />
                ) : (
                    <div className="w-full h-full opacity-90 scale-125" style={genStyle}></div>
                )}
                <div className="absolute inset-0 bg-black/20 backdrop-blur-xl"></div>
            </div>

            {/* Rotating Vinyl */}
            <div className={`relative z-10 w-10 h-10 shrink-0 rounded-full overflow-hidden border border-white/20 shadow-md ${isPlaying ? 'animate-[spin_4s_linear_infinite]' : ''}`}>
               {currentSong.coverUrl ? (
                   <LazyImage src={currentSong.coverUrl} className="w-full h-full object-cover" />
               ) : (
                   <div className="w-full h-full flex items-center justify-center" style={genStyle}>
                       <Disc size={16} className="text-white/60" />
                   </div>
               )}
               <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 bg-black/30 rounded-full border border-white/30"></div>
            </div>

            {/* Info */}
            <div className="flex-1 min-w-0 relative z-10 mr-1">
                <div className="flex items-center gap-1.5 min-w-0">
                    <div className="text-white font-bold text-sm truncate drop-shadow-sm">{currentSong.title}</div>
                    {isOnlinePreview && (
                        <span
                            data-testid="mobile-mini-preview-badge"
                            className="px-1.5 py-0.5 rounded bg-sky-500/30 text-sky-200 text-[10px] font-bold shrink-0"
                        >
                            {previewDetails?.isTrial ? '片段试听' : (previewDetails?.qualityLabel || '在线试听')}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-1.5 min-w-0">
                    <div className={`text-xs truncate font-medium min-w-0 ${recoveryHint ? 'text-amber-200' : 'text-white/60'}`}>
                        {recoveryHint || currentSong.artist}
                    </div>
                    {sleepTimerLabel && (
                        <span
                            data-testid="mobile-mini-sleep-timer"
                            aria-label={formatSleepTimerAriaLabel(sleepTimer)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-blue-500/30 text-blue-200 text-[10px] font-mono tabular-nums font-bold shrink-0"
                        >
                            <Moon size={10} className={sleepTimerFading ? 'motion-safe:animate-pulse shrink-0' : 'shrink-0'} />
                            <span>{sleepTimerLabel}</span>
                        </span>
                    )}
                </div>
            </div>

            {/* Controls */}
            <div className="flex items-center gap-1 relative z-10">
                <button
                    onClick={(e) => { e.stopPropagation(); onPrev && onPrev(); }}
                    className="p-2 text-white/80 hover:text-white active:scale-90 transition-transform"
                >
                    <SkipBack size={20} fill="currentColor" />
                </button>

                <button
                    onClick={(e) => { e.stopPropagation(); onPlayPause(); }}
                    className="w-9 h-9 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center shadow-lg active:scale-95 transition-all backdrop-blur-md border border-white/10"
                >
                    {isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" className="ml-0.5" />}
                </button>

                <button
                    onClick={(e) => { e.stopPropagation(); onNext && onNext(); }}
                    className="p-2 text-white/80 hover:text-white active:scale-90 transition-transform"
                >
                    <SkipForward size={20} fill="currentColor" />
                </button>
            </div>
          </div>
        )}

        {/* 2. Navigation Dock (Candy Buttons) */}
        <div className="bg-white/95 backdrop-blur-2xl rounded-[32px] h-20 flex items-center justify-around shadow-[0_20px_40px_-10px_rgba(0,0,0,0.1)] border border-white/60 pb-1">
            <NavItem
                icon={Home}
                label="发现"
                active={currentView === View.HOME}
                onClick={() => onNavigate(View.HOME)}
                colorClass="text-blue-500"
                bgClass="bg-blue-50"
                fillClass="fill-blue-100"
            />
            <NavItem
                icon={Compass}
                label="云盘"
                active={currentView === View.CLOUD_DISK}
                onClick={() => onNavigate(View.CLOUD_DISK)}
                colorClass="text-cyan-500"
                bgClass="bg-cyan-50"
                fillClass="fill-cyan-100"
            />
            <NavItem
                icon={Library}
                label="音乐库"
                active={currentView === View.PLAYLISTS || currentView === View.FAVORITES || currentView === View.LOCAL_DOWNLOADS}
                onClick={() => onNavigate(View.PLAYLISTS)}
                colorClass="text-blue-500"
                bgClass="bg-blue-50"
                fillClass="fill-blue-100"
            />
            <NavItem
                icon={User}
                label="我的"
                active={currentView === View.PROFILE}
                onClick={() => onNavigate(View.PROFILE)}
                colorClass="text-rose-500"
                bgClass="bg-rose-50"
                fillClass="fill-rose-100"
            />
        </div>
      </div>
    </div>
  );
};

const NavItem = ({ icon: Icon, label, active, onClick, colorClass, bgClass, fillClass }: any) => (
    <button
        type="button"
        aria-label={label}
        aria-current={active ? 'page' : undefined}
        onClick={onClick}
        className={`flex flex-col items-center justify-center w-16 h-full transition-all duration-300 group ${active ? colorClass : 'text-slate-300 hover:text-slate-500'}`}
    >
        <div className={`p-3 rounded-[20px] transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${active ? `${bgClass} -translate-y-2 scale-110 shadow-sm` : 'group-hover:bg-slate-50'}`}>
            <Icon size={26} strokeWidth={active ? 3 : 2.5} className={`transition-all duration-300 ${active ? fillClass : ''}`} />
        </div>
        {active && (
            <div className={`w-1.5 h-1.5 rounded-full -mt-1 ${colorClass.replace('text-', 'bg-')} animate-in fade-in zoom-in duration-300`}></div>
        )}
    </button>
);
