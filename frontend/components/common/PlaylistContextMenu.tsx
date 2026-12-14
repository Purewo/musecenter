
import React, { useState, useRef, useLayoutEffect, useEffect } from 'react';
import { 
  Play, 
  Pause, 
  ListPlus, 
  Share2, 
  Trash2, 
  Lock, 
  Edit3, 
  Plus, 
  Import, 
  RotateCcw,
  Music,
  ListEnd,
  X
} from 'lucide-react';
import { Playlist } from '../../types';
import { LazyImage } from '../common/LazyImage';

interface PlaylistContextMenuProps {
  x: number;
  y: number;
  playlist: Playlist;
  onClose: () => void;
  onPlay: () => void;
  onPlayNext?: () => void;
  onAddToQueue: () => void;
  onDelete: () => void;
  onRename: () => void;
  onCreateNew?: () => void;
  onShare?: () => void;
  onPrivacy?: () => void;
  onImport?: () => void;
  onRestore?: () => void;
  isPlaying?: boolean;
  isMobile?: boolean; // New prop
}

// Helper for Mobile Grid Item
const MobileGridItem = ({ icon: Icon, label, onClick, color, redDot }: any) => {
    const colorClasses: Record<string, string> = {
        blue: 'bg-blue-50 text-blue-600',
        indigo: 'bg-blue-50 text-blue-600',
        purple: 'bg-blue-50 text-blue-600',
        pink: 'bg-pink-50 text-pink-500',
        red: 'bg-red-50 text-red-500',
        orange: 'bg-orange-50 text-orange-500',
        cyan: 'bg-cyan-50 text-cyan-600',
        emerald: 'bg-emerald-50 text-emerald-600',
    };
    const baseClass = colorClasses[color] || 'bg-slate-50 text-slate-600';

    return (
        <div 
            onClick={(e) => { e.stopPropagation(); onClick && onClick(); }}
            className="flex flex-col items-center gap-2.5 p-2 active:scale-95 transition-transform cursor-pointer group"
        >
            <div className={`w-14 h-14 rounded-[20px] flex items-center justify-center ${baseClass} shadow-sm relative`}>
                <Icon size={24} />
                {redDot && <div className="absolute top-3 right-3 w-2 h-2 bg-red-500 rounded-full"></div>}
            </div>
            <span className="text-xs font-bold text-center leading-tight text-slate-700">{label}</span>
        </div>
    );
};

const MenuItem = ({ 
  icon: Icon, 
  label, 
  onClick, 
  colorClass = "text-slate-600 group-hover:text-blue-500",
  bgHoverClass = "hover:bg-blue-50",
  danger = false
}: { 
  icon: any, 
  label: string, 
  onClick?: () => void,
  colorClass?: string,
  bgHoverClass?: string,
  danger?: boolean
}) => (
  <div 
    onClick={(e) => {
        e.stopPropagation();
        onClick && onClick();
    }}
    className={`
      flex items-center gap-3 px-4 py-2.5 cursor-pointer transition-all duration-200 group relative overflow-hidden
      ${danger ? 'hover:bg-red-50' : bgHoverClass}
    `}
  >
    <div className={`relative z-10 transition-transform duration-200 group-hover:scale-110 ${danger ? 'text-red-400 group-hover:text-red-500' : colorClass}`}>
        <Icon size={18} strokeWidth={2} />
    </div>
    <span className={`relative z-10 text-xs font-bold tracking-wide ${danger ? 'text-red-500' : 'text-slate-600 group-hover:text-slate-800'}`}>
        {label}
    </span>
    {!danger && <div className={`absolute right-3 w-1.5 h-1.5 rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-300 scale-0 group-hover:scale-100 ${colorClass.split(' ')[0].replace('text-', 'bg-')}`}></div>}
  </div>
);

const Divider = () => <div className="h-[1px] bg-slate-100 my-1 mx-3 rounded-full"></div>;

export const PlaylistContextMenu: React.FC<PlaylistContextMenuProps> = ({ 
    x, y, playlist, onClose, 
    onPlay, onPlayNext, onAddToQueue, onDelete, onRename, onCreateNew,
    onShare, onPrivacy, onImport, onRestore,
    isPlaying = false,
    isMobile = false
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState({ top: y, left: x, opacity: 0, origin: 'origin-top-left' });

  // Mobile: Lock Body Scroll
  useEffect(() => {
      if (isMobile) {
          document.body.style.overflow = 'hidden';
          return () => { document.body.style.overflow = ''; };
      }
  }, [isMobile]);

  useLayoutEffect(() => {
      if (isMobile) return; // Skip calculation for mobile

      if (!menuRef.current) return;
      
      const { offsetWidth, offsetHeight } = menuRef.current;
      const { innerWidth, innerHeight } = window;
      
      let top = y;
      let left = x;
      let originY = 'top';
      let originX = 'left';

      if (y + offsetHeight + 10 > innerHeight) {
          top = innerHeight - offsetHeight - 10;
          originY = 'bottom';
          if (top < 10) top = 10;
      }

      if (x + offsetWidth + 10 > innerWidth) {
          left = x - offsetWidth;
          originX = 'right';
      }
      if (left < 10) left = 10;

      setLayout({
          top,
          left,
          opacity: 1,
          origin: `origin-${originY}-${originX}`
      });
  }, [x, y, isMobile]);

  // --- MOBILE RENDER ---
  if (isMobile) {
      return (
        <>
          <div className="fixed inset-0 bg-black/60 z-[9998] animate-in fade-in duration-300 backdrop-blur-sm" onClick={onClose}></div>
          <div className="fixed bottom-0 left-0 right-0 z-[9999] bg-[#f8fafc] rounded-t-[32px] pb-8 transition-transform duration-300 transform translate-y-0 overflow-hidden flex flex-col max-h-[85vh]">
              
              {/* Header */}
              <div className="relative shrink-0 overflow-hidden">
                  <div className="absolute inset-0">
                      {playlist.coverUrl && <img src={playlist.coverUrl} className="w-full h-full object-cover blur-2xl scale-110 opacity-40" alt="" />}
                      <div className="absolute inset-0 bg-gradient-to-b from-white/40 via-white/80 to-[#f8fafc]"></div>
                  </div>
                  <div className="absolute top-0 left-0 right-0 flex justify-center pt-3 pb-1 z-20" onClick={onClose}>
                      <div className="w-10 h-1.5 rounded-full bg-slate-400/30"></div>
                  </div>
                  <div className="relative z-10 px-6 pt-10 pb-6 flex items-center gap-5">
                      <div className="w-20 h-20 rounded-2xl overflow-hidden shadow-lg border border-white/40 shrink-0 bg-white">
                          {playlist.coverUrl ? (
                              <LazyImage src={playlist.coverUrl} className="w-full h-full object-cover" />
                          ) : (
                              <div className="w-full h-full flex items-center justify-center bg-blue-50 text-blue-300"><Music size={32} /></div>
                          )}
                      </div>
                      <div className="flex-1 min-w-0">
                          <h3 className="text-xl font-black text-slate-800 truncate leading-tight">{playlist.name}</h3>
                          <p className="text-sm font-medium text-slate-500 truncate mt-1">{playlist.trackCount || 0} 首歌曲</p>
                      </div>
                  </div>
              </div>

              {/* Grid Actions */}
              <div className="flex-1 overflow-y-auto px-4 pb-4 pt-2">
                  <div className="grid grid-cols-4 gap-y-6 gap-x-2">
                      <MobileGridItem icon={isPlaying ? Pause : Play} label={isPlaying ? "暂停播放" : "播放"} color="blue" onClick={() => { onPlay(); onClose(); }} />
                      {onPlayNext && <MobileGridItem icon={ListPlus} label="下一首播放" color="indigo" onClick={() => { onPlayNext(); onClose(); }} />}
                      <MobileGridItem icon={ListEnd} label="添加到队尾" color="purple" onClick={() => { onAddToQueue(); onClose(); }} />
                      <MobileGridItem icon={Share2} label="分享" color="pink" onClick={() => { onShare && onShare(); onClose(); }} />
                      
                      <MobileGridItem icon={Edit3} label="编辑歌单" color="cyan" onClick={() => { onRename(); onClose(); }} />
                      <MobileGridItem icon={Lock} label="设为隐私歌单" color="orange" onClick={() => { onPrivacy && onPrivacy(); onClose(); }} />
                      <MobileGridItem icon={RotateCcw} label="恢复歌单" color="emerald" onClick={() => { onRestore && onRestore(); onClose(); }} />
                      <MobileGridItem icon={Trash2} label="删除歌单" color="red" onClick={() => { onDelete(); onClose(); }} />
                  </div>
              </div>

              {/* Close Button */}
              <div className="p-4 bg-[#f8fafc] border-t border-slate-200">
                  <button onClick={onClose} className="w-full py-3.5 rounded-2xl font-bold text-sm bg-white border border-slate-200 text-slate-600 shadow-sm active:scale-[0.98] transition-transform">
                      关闭
                  </button>
              </div>
          </div>
        </>
      );
  }

  // --- DESKTOP RENDER ---
  return (
    <>
      <div className="fixed inset-0 z-[9998]" onClick={(e) => { e.stopPropagation(); onClose(); }}></div>
      <div 
        ref={menuRef}
        className={`fixed w-60 bg-white/95 backdrop-blur-xl rounded-[24px] shadow-[0_10px_40px_-10px_rgba(0,0,0,0.15)] border border-white/50 ring-1 ring-slate-100 z-[9999] animate-in zoom-in-95 duration-200 select-none overflow-hidden pb-2 ${layout.origin}`}
        style={{ top: layout.top, left: layout.left, opacity: layout.opacity }}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-blue-50 via-blue-50 to-white border-b border-slate-50 mb-1">
            <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-lg bg-white shadow-sm flex items-center justify-center text-blue-500">
                    <Music size={12} fill="currentColor" />
                </div>
                <span className="text-xs font-black text-slate-700 truncate max-w-[140px]">{playlist.name}</span>
            </div>
        </div>

        <div className="py-1">
            <MenuItem 
                icon={isPlaying ? Pause : Play} 
                label={isPlaying ? "暂停播放" : "播放"} 
                onClick={() => { onPlay(); onClose(); }}
                colorClass="text-blue-500"
                bgHoverClass="hover:bg-blue-50"
            />
            {onPlayNext && (
                <MenuItem 
                    icon={ListPlus} 
                    label="下一首播放" 
                    onClick={() => { onPlayNext(); onClose(); }}
                    colorClass="text-blue-500"
                    bgHoverClass="hover:bg-blue-50"
                />
            )}
            <MenuItem 
                icon={ListEnd} 
                label="添加到队尾" 
                onClick={() => { onAddToQueue(); onClose(); }}
                colorClass="text-blue-500"
                bgHoverClass="hover:bg-blue-50"
            />
            
            <Divider />
            
            <MenuItem 
                icon={Share2} 
                label="分享" 
                onClick={() => { onShare && onShare(); onClose(); }}
                colorClass="text-pink-400 group-hover:text-pink-500"
                bgHoverClass="hover:bg-pink-50"
            />
            
            <Divider />
            
            <MenuItem 
                icon={Trash2} 
                label="删除歌单" 
                danger 
                onClick={() => { onDelete(); onClose(); }} 
            />
            <MenuItem 
                icon={Lock} 
                label="设为隐私歌单" 
                onClick={() => { onPrivacy && onPrivacy(); onClose(); }}
                colorClass="text-orange-500"
                bgHoverClass="hover:bg-orange-50"
            />
            <MenuItem 
                icon={Edit3} 
                label="编辑歌单"
                onClick={() => { onRename(); onClose(); }}
                colorClass="text-cyan-500"
                bgHoverClass="hover:bg-cyan-50"
            />
            
            <Divider />
            
            {onCreateNew && (
                <MenuItem 
                    icon={Plus} 
                    label="新建歌单" 
                    onClick={() => { onCreateNew(); onClose(); }}
                    colorClass="text-emerald-500"
                    bgHoverClass="hover:bg-emerald-50"
                />
            )}
            <MenuItem 
                icon={Import} 
                label="导入歌单" 
                onClick={() => { onImport && onImport(); onClose(); }}
                colorClass="text-teal-500"
                bgHoverClass="hover:bg-teal-50"
            />
            <MenuItem 
                icon={RotateCcw} 
                label="恢复歌单" 
                onClick={() => { onRestore && onRestore(); onClose(); }}
                colorClass="text-sky-500"
                bgHoverClass="hover:bg-sky-50"
            />
        </div>
      </div>
    </>
  );
};
