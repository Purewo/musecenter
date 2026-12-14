
import React, { useState, useRef, useLayoutEffect, useEffect } from 'react';
import {
  Play,
  SkipForward,
  Plus,
  Mic2,
  Download,
  Share2,
  Info,
  Trash2,
  List,
  Music,
  ChevronRight,
  MinusCircle,
  Heart,
  Edit3,
  ChevronLeft,
  X,
  Copy,
  LayoutGrid
} from 'lucide-react';
import { Song, Playlist } from '../types';
import { LazyImage } from './common/LazyImage';
import { useManualLyrics } from '../contexts/ManualLyricsContext';

interface SongContextMenuProps {
  x: number;
  y: number;
  song: Song;
  onClose: () => void;
  onDownload?: (song: Song) => void;
  onPlay?: (song: Song) => void;
  onPlayNext?: (song: Song) => void;
  playlists?: Playlist[];
  onAddToPlaylist?: (playlistId: string, song: Song) => void;
  onCreatePlaylist?: () => void;
  onRemoveFromPlaylist?: (song: Song) => void;
  onRemoveLocal?: (song: Song) => void;
  onToggleLike?: (song: Song) => void;
  onInfo?: (song: Song) => void;
  onShare?: (song: Song) => void;
  onEdit?: (song: Song) => void;
  theme?: 'light' | 'dark';
  isMobile?: boolean;
}

type CandyColor = 'pink' | 'purple' | 'blue' | 'cyan' | 'emerald' | 'orange' | 'indigo' | 'rose' | 'slate' | 'red';

// --- Theme Definition ---
const LIGHT_THEMES: Record<CandyColor, any> = {
    pink: { base: 'bg-pink-50 text-pink-500', hover: 'group-hover:bg-pink-500 group-hover:text-white', rowHover: 'hover:bg-pink-50', textHover: 'group-hover:text-pink-600', dot: 'bg-pink-400' },
    purple: { base: 'bg-blue-50 text-blue-500', hover: 'group-hover:bg-blue-500 group-hover:text-white', rowHover: 'hover:bg-blue-50', textHover: 'group-hover:text-blue-600', dot: 'bg-blue-400' },
    blue: { base: 'bg-sky-50 text-sky-500', hover: 'group-hover:bg-sky-500 group-hover:text-white', rowHover: 'hover:bg-sky-50', textHover: 'group-hover:text-sky-600', dot: 'bg-sky-400' },
    cyan: { base: 'bg-cyan-50 text-cyan-500', hover: 'group-hover:bg-cyan-500 group-hover:text-white', rowHover: 'hover:bg-cyan-50', textHover: 'group-hover:text-cyan-600', dot: 'bg-cyan-400' },
    emerald: { base: 'bg-emerald-50 text-emerald-500', hover: 'group-hover:bg-emerald-500 group-hover:text-white', rowHover: 'hover:bg-emerald-50', textHover: 'group-hover:text-emerald-600', dot: 'bg-emerald-400' },
    orange: { base: 'bg-orange-50 text-orange-500', hover: 'group-hover:bg-orange-500 group-hover:text-white', rowHover: 'hover:bg-orange-50', textHover: 'group-hover:text-orange-600', dot: 'bg-orange-400' },
    indigo: { base: 'bg-blue-50 text-blue-500', hover: 'group-hover:bg-blue-500 group-hover:text-white', rowHover: 'hover:bg-blue-50', textHover: 'group-hover:text-blue-600', dot: 'bg-blue-400' },
    rose: { base: 'bg-rose-50 text-rose-500', hover: 'group-hover:bg-rose-500 group-hover:text-white', rowHover: 'hover:bg-rose-50', textHover: 'group-hover:text-rose-600', dot: 'bg-rose-400' },
    slate: { base: 'bg-slate-100 text-slate-500', hover: 'group-hover:bg-slate-600 group-hover:text-white', rowHover: 'hover:bg-slate-100', textHover: 'group-hover:text-slate-800', dot: 'bg-slate-400' },
    red: { base: 'bg-red-50 text-red-500', hover: 'group-hover:bg-red-500 group-hover:text-white', rowHover: 'hover:bg-red-50', textHover: 'group-hover:text-red-600', dot: 'bg-red-500' },
};

const DARK_THEMES: Record<CandyColor, any> = {
    pink: { base: 'bg-pink-500/20 text-pink-300', hover: 'group-hover:bg-pink-500 group-hover:text-white', rowHover: 'hover:bg-white/10', textHover: 'group-hover:text-white', dot: 'bg-pink-400' },
    purple: { base: 'bg-blue-500/20 text-blue-300', hover: 'group-hover:bg-blue-500 group-hover:text-white', rowHover: 'hover:bg-white/10', textHover: 'group-hover:text-white', dot: 'bg-blue-400' },
    blue: { base: 'bg-sky-500/20 text-sky-300', hover: 'group-hover:bg-sky-500 group-hover:text-white', rowHover: 'hover:bg-white/10', textHover: 'group-hover:text-white', dot: 'bg-sky-400' },
    cyan: { base: 'bg-cyan-500/20 text-cyan-300', hover: 'group-hover:bg-cyan-500 group-hover:text-white', rowHover: 'hover:bg-white/10', textHover: 'group-hover:text-white', dot: 'bg-cyan-400' },
    emerald: { base: 'bg-emerald-500/20 text-emerald-300', hover: 'group-hover:bg-emerald-500 group-hover:text-white', rowHover: 'hover:bg-white/10', textHover: 'group-hover:text-white', dot: 'bg-emerald-400' },
    orange: { base: 'bg-orange-500/20 text-orange-300', hover: 'group-hover:bg-orange-500 group-hover:text-white', rowHover: 'hover:bg-white/10', textHover: 'group-hover:text-white', dot: 'bg-orange-400' },
    indigo: { base: 'bg-blue-500/20 text-blue-300', hover: 'group-hover:bg-blue-500 group-hover:text-white', rowHover: 'hover:bg-white/10', textHover: 'group-hover:text-white', dot: 'bg-blue-400' },
    rose: { base: 'bg-rose-500/20 text-rose-300', hover: 'group-hover:bg-rose-500 group-hover:text-white', rowHover: 'hover:bg-white/10', textHover: 'group-hover:text-white', dot: 'bg-rose-400' },
    slate: { base: 'bg-white/10 text-slate-300', hover: 'group-hover:bg-white/20 group-hover:text-white', rowHover: 'hover:bg-white/10', textHover: 'group-hover:text-white', dot: 'bg-slate-400' },
    red: { base: 'bg-red-500/20 text-red-300', hover: 'group-hover:bg-red-500 group-hover:text-white', rowHover: 'hover:bg-red-500/20', textHover: 'group-hover:text-red-200', dot: 'bg-red-500' },
};

// --- Helper Components ---

interface MobileGridItemProps {
    icon: any;
    label: string;
    onClick?: () => void;
    color: CandyColor;
    themeMode?: 'light' | 'dark';
    redDot?: boolean;
}

const MobileGridItem: React.FC<MobileGridItemProps> = ({ icon: Icon, label, onClick, color, themeMode = 'light', redDot }) => {
    const themeSet = themeMode === 'dark' ? DARK_THEMES : LIGHT_THEMES;
    const theme = themeSet[color];
    const textColor = themeMode === 'dark' ? 'text-slate-300' : 'text-slate-600';

    return (
        <div
            onClick={(e) => { e.stopPropagation(); onClick && onClick(); }}
            className="flex flex-col items-center gap-2.5 p-2 active:scale-95 transition-transform cursor-pointer group"
        >
            <div className={`w-14 h-14 rounded-[20px] flex items-center justify-center ${theme.base} shadow-sm group-active:shadow-inner relative`}>
                <Icon size={24} />
                {redDot && <div className="absolute top-3 right-3 w-2 h-2 bg-red-500 rounded-full"></div>}
            </div>
            <span className={`text-xs font-bold text-center leading-tight ${textColor}`}>{label}</span>
        </div>
    );
};

interface MenuItemProps {
  icon: any;
  label: string;
  themeColor?: CandyColor;
  hasSubmenu?: boolean;
  submenuId?: string;
  danger?: boolean;
  redDot?: boolean;
  suffix?: React.ReactNode;
  onClick?: () => void;
  activeSubmenu: string | null;
  setActiveSubmenu: (id: string | null) => void;
  onClose: () => void;
  children?: React.ReactNode;
  themeMode?: 'light' | 'dark';
  isMobile?: boolean;
}

const MenuItem: React.FC<MenuItemProps> = ({
  icon: Icon, label, themeColor = 'blue', hasSubmenu = false, submenuId = '', danger = false, redDot = false, suffix = null,
  onClick, activeSubmenu, setActiveSubmenu, onClose, children, themeMode = 'light', isMobile = false
}) => {
  const isHovered = !isMobile && activeSubmenu === submenuId;
  const themeSet = themeMode === 'dark' ? DARK_THEMES : LIGHT_THEMES;
  const theme = danger ? themeSet['red'] : themeSet[themeColor];
  const labelColor = themeMode === 'dark' ? (danger ? 'text-red-300' : 'text-slate-200') : 'text-slate-600';
  const subMenuBg = themeMode === 'dark' ? 'bg-black/90 backdrop-blur-2xl border border-white/10 ring-1 ring-white/5' : 'bg-white/95 backdrop-blur-2xl border border-white/60 ring-1 ring-slate-100/50';

  return (
    <div
      className={`relative flex items-center justify-between px-4 py-2 cursor-pointer transition-all duration-200 group mx-1 rounded-xl ${theme.rowHover}`}
      onMouseEnter={() => { if (!isMobile) { if (hasSubmenu) setActiveSubmenu(submenuId); else setActiveSubmenu(null); } }}
      onClick={(e) => { e.stopPropagation(); if (onClick) onClick(); onClose(); }}
    >
      <div className="flex items-center gap-3 relative z-10">
        <div className={`w-8 h-8 flex items-center justify-center rounded-full transition-all duration-300 shadow-sm group-hover:shadow-md group-hover:scale-105 ${theme.base} ${theme.hover}`}>
            <Icon size={16} />
        </div>
        <span className={`font-bold tracking-wide transition-colors text-xs ${labelColor} ${theme.textHover}`}>{label}</span>
        {redDot && <div className="w-1.5 h-1.5 bg-red-500 rounded-full ml-1 animate-pulse"></div>}
      </div>
      {hasSubmenu && <ChevronRight size={16} className="text-slate-300" />}
      {suffix && suffix}
      {!isMobile && hasSubmenu && isHovered && (
         <div className={`absolute left-[98%] top-[-12px] w-60 rounded-[24px] shadow-2xl py-2 z-50 animate-in fade-in slide-in-from-left-4 duration-300 origin-top-left ${subMenuBg}`}>
             {children}
         </div>
      )}
    </div>
  );
};

const SubMenuItem = ({ icon: Icon, label, onClick, color = 'slate', themeMode = 'light', isMobile }: any) => {
    const themeSet = themeMode === 'dark' ? DARK_THEMES : LIGHT_THEMES;
    const theme = themeSet[color];
    const textColor = themeMode === 'dark' ? 'text-slate-300' : 'text-slate-600';

    return (
        <div
            onClick={(e) => { e.stopPropagation(); onClick && onClick(); }}
            className={`flex items-center gap-3 px-4 py-3 ${isMobile ? 'active:bg-slate-100 rounded-xl' : theme.rowHover + ' rounded-lg'} cursor-pointer text-sm md:text-xs transition-all duration-200 group relative mx-1`}
        >
            <div className={`p-2 rounded-lg transition-all duration-300 ${theme.base} ${!isMobile && theme.hover} shadow-sm`}>
                <Icon size={isMobile ? 18 : 14} />
            </div>
            <span className={`font-medium ${textColor} ${!isMobile && theme.textHover} transition-colors`}>{label}</span>
        </div>
    );
};

export const SongContextMenu: React.FC<SongContextMenuProps> = ({
    x, y, song, onClose, onDownload, onPlay, onPlayNext, playlists, onAddToPlaylist, onCreatePlaylist, onRemoveFromPlaylist,
    onRemoveLocal, onToggleLike, onInfo, onShare, onEdit, theme = 'light', isMobile = false
}) => {
  const lyricsEditor = useManualLyrics();
  const [activeSubmenu, setActiveSubmenu] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'main' | 'add_to'>('main');
  const menuRef = useRef<HTMLDivElement>(null);
  const isDark = theme === 'dark';

  const [layout, setLayout] = useState({ top: y, left: x, opacity: 0, origin: 'origin-top-left' });

  useEffect(() => {
      if (isMobile) {
          document.body.style.overflow = 'hidden';
          return () => { document.body.style.overflow = ''; };
      }
  }, [isMobile]);

  useLayoutEffect(() => {
      if (isMobile) {
          setLayout({ top: 0, left: 0, opacity: 1, origin: '' });
          return;
      }
      if (!menuRef.current) return;
      const { offsetWidth, offsetHeight } = menuRef.current;
      const { innerWidth, innerHeight } = window;
      let top = y;
      let left = x;
      let originY = 'top';
      let originX = 'left';

      if (y + offsetHeight + 20 > innerHeight) {
          top = y - offsetHeight;
          originY = 'bottom';
          if (top < 10) { top = innerHeight - offsetHeight - 10; originY = 'bottom'; }
      }
      if (x + offsetWidth + 20 > innerWidth) {
          left = x - offsetWidth;
          originX = 'right';
          if (left < 10) left = 10;
      }
      setLayout({ top, left, opacity: 1, origin: `origin-${originY}-${originX}` });
  }, [x, y, isMobile]);

  const menuProps = { activeSubmenu, setActiveSubmenu, onClose, themeMode: theme, isMobile };

  // --- RENDER: Mobile Bottom Sheet ---
  if (isMobile) {
      const bgColor = isDark ? 'bg-[#1e293b]' : 'bg-[#f8fafc]';
      const textColor = isDark ? 'text-slate-200' : 'text-slate-800';
      const subTextColor = isDark ? 'text-slate-400' : 'text-slate-500';

      return (
        <>
          <div className="fixed inset-0 bg-black/60 z-[9998] animate-in fade-in duration-300 backdrop-blur-sm" onClick={onClose}></div>
          <div
            className={`fixed bottom-0 left-0 right-0 z-[9999] rounded-t-[32px] pb-8 transition-transform duration-300 transform translate-y-0 ${bgColor} overflow-hidden flex flex-col max-h-[85vh]`}
          >
            {/*
               Header Section with Blurred Background
               Matches standard music app "sheet" aesthetic
            */}
            <div className="relative shrink-0 overflow-hidden">
                {/* Background Layer */}
                <div className="absolute inset-0">
                    <img
                        src={song.coverUrl}
                        alt=""
                        className="w-full h-full object-cover blur-2xl scale-110 opacity-60"
                    />
                    {/* Gradient Overlay for smooth transition to body color */}
                    <div className={`absolute inset-0 bg-gradient-to-b ${isDark ? 'from-black/60 via-black/40 to-[#1e293b]' : 'from-white/40 via-white/60 to-[#f8fafc]'}`}></div>
                </div>

                {/* Drag Handle (Visual Separator) */}
                <div className="absolute top-0 left-0 right-0 flex justify-center pt-3 pb-1 z-20" onClick={onClose}>
                    <div className={`w-10 h-1.5 rounded-full ${isDark ? 'bg-white/20' : 'bg-slate-500/30'}`}></div>
                </div>

                {/* Content Layer */}
                <div className={`relative z-10 px-6 pt-10 pb-6 flex items-center gap-5 ${mobileView === 'add_to' ? 'border-b border-white/10' : ''}`}>
                   {mobileView === 'add_to' ? (
                       <div className="flex items-center gap-3 animate-in fade-in slide-in-from-right-4 duration-200 w-full">
                            <button onClick={() => setMobileView('main')} className={`p-2 rounded-full ${isDark ? 'bg-white/10 text-white' : 'bg-white/50 text-slate-800'}`}>
                                <ChevronLeft size={24} />
                            </button>
                            <span className={`text-xl font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>添加到歌单</span>
                       </div>
                   ) : (
                       <div className="flex items-center gap-5 w-full animate-in fade-in duration-300">
                            <div className="w-24 h-24 rounded-2xl overflow-hidden shadow-lg border border-white/20 shrink-0 bg-slate-200/50">
                                {song.coverUrl ? (
                                    <LazyImage src={song.coverUrl} className="w-full h-full object-cover" />
                                ) : (
                                    <div className="w-full h-full flex items-center justify-center text-slate-400"><Music size={32} /></div>
                                )}
                            </div>
                            <div className="flex-1 min-w-0 flex flex-col justify-center gap-1">
                                <h3 className={`text-xl font-black truncate leading-tight ${isDark ? 'text-white' : 'text-slate-800'}`}>{song.title}</h3>
                                <p className={`text-sm font-medium truncate ${isDark ? 'text-white/60' : 'text-slate-600'}`}>{song.artist}</p>

                                {/* Badge Row */}
                                <div className="flex items-center gap-2 mt-1">
                                    {song.isVip && <span className="text-[10px] font-bold text-amber-700 bg-amber-400/80 px-1.5 py-0.5 rounded shadow-sm">VIP</span>}
                                    {song.quality && <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${isDark ? 'text-blue-200 border-blue-400/30' : 'text-blue-600 border-blue-200'}`}>{song.quality}</span>}
                                </div>
                            </div>

                            {/* Close Button Inside Header (Top Right style like image 2) */}
                            {/* Optional: could place X here, but keeping bottom for consistency with grid */}
                       </div>
                   )}
                </div>
            </div>

            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto custom-scrollbar px-4 pb-4 pt-4">

                {/* 1. Main Grid View */}
                {mobileView === 'main' && (
                    <div className="animate-in fade-in slide-in-from-left-4 duration-300">

                        <div className="grid grid-cols-4 gap-y-6 gap-x-2">
                            <MobileGridItem icon={Play} label="立即播放" color="pink" onClick={() => { onPlay && onPlay(song); onClose(); }} />
                            <MobileGridItem icon={SkipForward} label="下一首播放" color="purple" onClick={() => { onPlayNext && onPlayNext(song); onClose(); }} />
                            <MobileGridItem icon={Plus} label="添加到..." color="blue" onClick={() => setMobileView('add_to')} />
                            <MobileGridItem icon={Download} label="下载歌曲" color="emerald" onClick={() => { onDownload && onDownload(song); onClose(); }} />

                            <MobileGridItem icon={Heart} label="喜欢" color="red" onClick={() => { onToggleLike && onToggleLike(song); onClose(); }} />
                            <MobileGridItem icon={Share2} label="分享" color="indigo" onClick={() => { onShare && onShare(song); onClose(); }} />

                            {onRemoveFromPlaylist ? (
                                <MobileGridItem icon={MinusCircle} label="移除" color="orange" onClick={() => { onRemoveFromPlaylist(song); onClose(); }} />
                            ) : (
                                <MobileGridItem icon={Info} label="歌曲信息" color="slate" onClick={() => { onInfo && onInfo(song); onClose(); }} />
                            )}

                            <MobileGridItem icon={Edit3} label="修改元数据" color="cyan" onClick={() => { onEdit && onEdit(song); onClose(); }} />

                            <MobileGridItem icon={Mic2} label="伴奏模式" color="rose" onClick={() => onClose()} redDot />
                            {!onRemoveFromPlaylist && onRemoveLocal && (
                                <MobileGridItem icon={Trash2} label="删除" color="red" onClick={() => { onRemoveLocal(song); onClose(); }} />
                            )}
                        </div>

                        {/* Secondary Info Section */}
                        <div className="mt-8 pt-6 border-t border-slate-100 px-2">
                            <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4">相关信息</h4>
                            <div className="flex gap-4 overflow-x-auto hide-scrollbar pb-2">
                                <div className="flex items-center gap-3 p-3 bg-white rounded-xl shadow-sm border border-slate-100 min-w-[140px]">
                                    <div className="p-2 bg-slate-100 rounded-lg text-slate-500"><LayoutGrid size={16}/></div>
                                    <div className="flex flex-col">
                                        <span className="text-xs font-bold text-slate-700">版本</span>
                                        <span className="text-[10px] text-slate-400">2 个版本</span>
                                    </div>
                                </div>
                                <div className="flex items-center gap-3 p-3 bg-white rounded-xl shadow-sm border border-slate-100 min-w-[140px]">
                                    <div className="p-2 bg-slate-100 rounded-lg text-slate-500"><Music size={16}/></div>
                                    <div className="flex flex-col">
                                        <span className="text-xs font-bold text-slate-700">相似</span>
                                        <span className="text-[10px] text-slate-400">电台</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* 2. Playlist Selection View */}
                {mobileView === 'add_to' && (
                    <div className="animate-in fade-in slide-in-from-right-10 duration-200">
                        <PlaylistSubmenuContent
                            playlists={playlists}
                            onAddToPlaylist={onAddToPlaylist}
                            onCreatePlaylist={onCreatePlaylist}
                            onToggleLike={onToggleLike}
                            song={song}
                            onClose={onClose}
                            theme={theme}
                            isMobile={true}
                            isDark={isDark}
                            textColor={textColor}
                            subTextColor={subTextColor}
                            dividerColor={isDark ? 'bg-white/10' : 'bg-slate-100'}
                        />
                    </div>
                )}
            </div>

            {/* Fixed Close Button with Strong Divider */}
            <div className={`p-4 ${isDark ? 'bg-[#1e293b]' : 'bg-[#f8fafc]'} border-t ${isDark ? 'border-white/10' : 'border-slate-200'}`}>
                <button onClick={onClose} className={`w-full py-3.5 rounded-2xl font-bold text-sm ${isDark ? 'bg-white/10 text-white' : 'bg-white border border-slate-200 text-slate-600 shadow-sm'} active:scale-[0.98] transition-transform`}>
                    关闭
                </button>
            </div>
          </div>
        </>
      );
  }

  // --- RENDER: Desktop Popover (Unchanged) ---
  const containerClasses = `fixed w-64 rounded-[28px] py-2 z-[9999] animate-in zoom-in-95 duration-200 select-none ${layout.origin} ${isDark ? "bg-black/90 backdrop-blur-3xl border border-white/10 shadow-[0_40px_100px_rgba(0,0,0,0.8)]" : "bg-white/95 backdrop-blur-2xl border border-white/60 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.25)]"}`;
  const headerGradient = isDark ? "bg-gradient-to-br from-white/10 via-white/5 to-transparent border-white/10" : "bg-gradient-to-br from-blue-50/80 via-blue-50/60 to-pink-50/40 border-white/50";
  const textColor = isDark ? "text-slate-200" : "text-slate-800";
  const subTextColor = isDark ? "text-slate-400" : "text-slate-500";
  const dividerColor = isDark ? "bg-white/10" : "bg-slate-100/80";

  return (
    <>
      <div className="fixed inset-0 z-[9998]" onClick={onClose}></div>
      <div ref={menuRef} className={containerClasses} style={{ top: layout.top, left: layout.left, opacity: layout.opacity }}>
        <div className={`px-5 py-4 mb-2 relative overflow-hidden rounded-t-[20px] -mt-2 border-b ${headerGradient}`}>
            <div className={`absolute top-0 right-0 w-20 h-20 bg-gradient-to-bl from-blue-500/10 to-transparent rounded-bl-full pointer-events-none`}></div>
            <div className={`text-sm font-black truncate tracking-tight relative z-10 ${textColor}`}>{song.title}</div>
            <div className="flex items-center gap-1.5 mt-1 relative z-10">
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md truncate max-w-[140px] shadow-sm border ${isDark ? 'bg-white/10 text-slate-300 border-white/10' : 'bg-white/60 text-slate-500 border-white/50'}`}>{song.artist}</span>
                {song.isVip && <span className="text-[10px] font-bold text-amber-500 bg-amber-500/10 px-1.5 py-0.5 rounded-md border border-amber-500/20">VIP</span>}
            </div>
        </div>

        <div className="py-1 px-1 space-y-0.5">
            <MenuItem icon={Play} label="立即播放" themeColor="pink" onClick={() => onPlay && onPlay(song)} {...menuProps} />
            <MenuItem icon={SkipForward} label="下一首播放" themeColor="purple" onClick={() => onPlayNext && onPlayNext(song)} {...menuProps} />
            <MenuItem icon={Plus} label="添加到" themeColor="blue" hasSubmenu submenuId="add_to" {...menuProps}>
                <PlaylistSubmenuContent playlists={playlists} onAddToPlaylist={onAddToPlaylist} onCreatePlaylist={onCreatePlaylist} onToggleLike={onToggleLike} song={song} onClose={onClose} theme={theme} textColor={textColor} subTextColor={subTextColor} dividerColor={dividerColor} isDark={isDark} />
            </MenuItem>
            {onRemoveFromPlaylist && <MenuItem icon={MinusCircle} label="从歌单移除" danger onClick={() => onRemoveFromPlaylist(song)} {...menuProps} />}
            <div className={`my-2 h-[1px] mx-4 rounded-full ${dividerColor}`}></div>
            {lyricsEditor.canEdit && /^\d+$/.test(String(song.song_id || song.id)) && <button className="w-full text-left px-5 py-3 text-xs font-bold text-blue-500 rounded-xl hover:bg-blue-500/10" onClick={() => { lyricsEditor.open(song); onClose(); }}>上传 / 粘贴歌词</button>}
            <MenuItem icon={Mic2} label="伴奏模式" themeColor="rose" redDot {...menuProps} />
            <MenuItem icon={Download} label="下载歌曲" themeColor="emerald" onClick={() => onDownload && onDownload(song)} {...menuProps} />
            <MenuItem icon={Share2} label="分享" themeColor="indigo" onClick={() => onShare && onShare(song)} {...menuProps} />
            <div className={`my-2 h-[1px] mx-4 rounded-full ${dividerColor}`}></div>
            <MenuItem icon={Edit3} label="修改元数据" themeColor="cyan" onClick={() => onEdit && onEdit(song)} {...menuProps} />
            <MenuItem icon={Info} label="歌曲信息" themeColor="slate" onClick={() => onInfo && onInfo(song)} {...menuProps} />
            {!onRemoveFromPlaylist && (
                <>
                    <div className={`my-2 h-[1px] mx-4 rounded-full ${dividerColor}`}></div>
                    <MenuItem icon={Trash2} label="从列表删除" danger onClick={() => onRemoveLocal && onRemoveLocal(song)} {...menuProps} />
                </>
            )}
        </div>
      </div>
    </>
  );
};

const PlaylistSubmenuContent = ({ playlists, onAddToPlaylist, onCreatePlaylist, onToggleLike, song, onClose, theme, textColor, subTextColor, dividerColor, isDark, isMobile }: any) => {
    const subMenuHeader = isDark ? "bg-gradient-to-r from-white/10 to-transparent border-white/10" : "bg-gradient-to-r from-blue-50/80 via-blue-50/50 to-transparent border-slate-50";
    return (
        <>
            {!isMobile && (
                <div className={`px-5 py-3 border-b mb-2 rounded-t-[20px] ${subMenuHeader}`}>
                    <div className="flex items-center gap-2">
                        <div className={`p-1.5 rounded-lg shadow-sm ${isDark ? 'bg-white/10 text-blue-400' : 'bg-white text-blue-500'}`}><List size={14} /></div>
                        <span className={`text-xs font-black ${textColor}`}>添加到...</span>
                    </div>
                </div>
            )}
            <div className={`px-1 mb-2 pb-2 border-b ${isDark ? 'border-white/10' : 'border-slate-100'}`}>
                <SubMenuItem icon={Heart} label="我的收藏" color="red" themeMode={theme} isMobile={isMobile} onClick={() => { onToggleLike && onToggleLike(song); onClose(); }} />
            </div>
            <div className={`overflow-y-auto custom-scrollbar px-1 pb-1 ${isMobile ? 'max-h-[40vh]' : 'max-h-[220px]'}`}>
                <SubMenuItem icon={Plus} label="新建歌单" color="emerald" themeMode={theme} isMobile={isMobile} onClick={() => { onCreatePlaylist && onCreatePlaylist(); onClose(); }} />
                <div className={`h-[1px] my-1 mx-3 rounded-full ${dividerColor}`}></div>
                {playlists && playlists.map((pl: any, idx: number) => {
                    const colors: CandyColor[] = ['pink', 'purple', 'blue', 'cyan', 'orange', 'rose'];
                    const itemColor = colors[idx % colors.length];
                    return <SubMenuItem key={pl.id} icon={Music} label={pl.name} color={itemColor} themeMode={theme} isMobile={isMobile} onClick={() => { onAddToPlaylist && onAddToPlaylist(pl.id, song); onClose(); }} />;
                })}
                {(!playlists || playlists.length === 0) && (
                    <div className={`px-4 py-8 flex flex-col items-center gap-2 ${subTextColor}`}>
                        <Music size={24} className="opacity-50"/>
                        <span className="text-[10px] font-medium opacity-70">暂无歌单</span>
                    </div>
                )}
            </div>
        </>
    );
};
