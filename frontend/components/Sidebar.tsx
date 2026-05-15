
import React, { useState, useRef } from 'react';
import { 
  Music, 
  Disc, 
  Heart, 
  Clock, 
  Plus, 
  ListMusic, 
  Radio, 
  FileAudio,
  Cloud,
  ArrowUpCircle,
  PlayCircle,
  GripVertical
} from 'lucide-react';
import { View, Playlist } from '../types';
import { PlaylistContextMenu } from './common/PlaylistContextMenu'; // Import Menu

interface SidebarProps {
  activeView: View;
  onNavigate: (view: View) => void;
  playlists: Playlist[];
  activePlaylistId: string | null;
  onNavigatePlaylist: (id: string) => void;
  onCreatePlaylist: () => void;
  // New props for Context Menu Actions passed from App
  onPlayPlaylist?: (id: string) => void;
  onPlayNext?: (id: string) => void; // New
  onAddToQueue?: (id: string) => void; // Added onAddToQueue
  onDeletePlaylist?: (id: string) => void;
  onRenamePlaylist?: (id: string) => void;
  showToast?: (msg: string, type?: any) => void; // Helper for UI-only actions
  // Playing state for Context Menu Play/Pause toggle
  playingPlaylistId?: string | null;
  isPlaying?: boolean;
  onReorderPlaylist?: (fromIndex: number, toIndex: number) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ 
    activeView, 
    onNavigate, 
    playlists, 
    activePlaylistId, 
    onNavigatePlaylist,
    onCreatePlaylist,
    onPlayPlaylist,
    onPlayNext, // Destructure new prop
    onAddToQueue, 
    onDeletePlaylist,
    onRenamePlaylist,
    showToast,
    playingPlaylistId,
    isPlaying,
    onReorderPlaylist
}) => {
  
  // State for Context Menu
  const [contextMenu, setContextMenu] = useState<{
      isOpen: boolean;
      x: number;
      y: number;
      playlist: Playlist | null;
  }>({
      isOpen: false,
      x: 0,
      y: 0,
      playlist: null
  });

  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  const handleContextMenu = (e: React.MouseEvent, playlist: Playlist) => {
      e.preventDefault();
      setContextMenu({
          isOpen: true,
          x: e.clientX,
          y: e.clientY,
          playlist
      });
  };

  const handleComingSoon = () => {
      if (showToast) showToast("该功能即将上线！", "info");
  };

  // DnD Handlers
  const handleDragStart = (e: React.DragEvent, index: number) => {
      setDraggedIndex(index);
      e.dataTransfer.effectAllowed = "move";
      // Optional: Set a drag image or ghost
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
      e.preventDefault();
      if (draggedIndex === null || draggedIndex === index) return;
      // You could add visual feedback here (e.g. setDropTargetIndex)
  };

  const handleDrop = (e: React.DragEvent, index: number) => {
      e.preventDefault();
      if (draggedIndex !== null && draggedIndex !== index) {
          if (onReorderPlaylist) {
              onReorderPlaylist(draggedIndex, index);
          }
      }
      setDraggedIndex(null);
  };

  return (
    <>
    {/* Optimization: Removed 'transition-all duration-300' to fix resize lag */}
    <div className="h-full bg-[#f8fafc] flex flex-col border-r border-slate-100 select-none overflow-y-auto custom-scrollbar shrink-0"
         style={{ width: '16vw', minWidth: '220px', maxWidth: '360px' }}>
      
      <div className="p-6 pb-4">
         <h1 
            className="flex items-center gap-3 text-xl font-black tracking-tight cursor-pointer group"
            onClick={() => onNavigate(View.HOME)}
         >
            <div className="w-9 h-9 bg-gradient-to-br from-blue-600 to-violet-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-blue-200 group-hover:rotate-3 transition-transform duration-300">
                <Music className="w-5 h-5 fill-current" />
            </div>
            <span className="bg-clip-text text-transparent bg-gradient-to-r from-slate-800 to-slate-600 text-2xl" style={{ fontSize: 'clamp(20px, 1.5vw, 28px)' }}>
                MuseCenter
            </span>
         </h1>
      </div>

      <nav className="flex-1 px-3 py-2 space-y-6">
        
        {/* Main Sections */}
        <div className="space-y-1.5">
          <SidebarItem 
            icon={<Music size={20} className="w-[1.2em] h-[1.2em]" />} 
            label="音乐" 
            active={activeView === View.HOME}
            onClick={() => onNavigate(View.HOME)} 
          />
          <SidebarItem icon={<Radio size={20} className="w-[1.2em] h-[1.2em]" />} label="播客" />
          <SidebarItem icon={<Disc size={20} className="w-[1.2em] h-[1.2em]" />} label="现场" />
        </div>

        {/* My Collection */}
        <div>
          <h3 className="px-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3" style={{ fontSize: 'clamp(10px, 0.7vw, 12px)' }}>
            音乐库
          </h3>
          <div className="space-y-1.5">
            <SidebarItem 
                icon={<Heart size={18} className="text-red-500 fill-red-500 w-[1.1em] h-[1.1em]" />} 
                label="我喜欢的音乐" 
                active={activeView === View.FAVORITES} 
                onClick={() => onNavigate(View.FAVORITES)}
            />
            <SidebarItem 
                icon={<Clock size={18} className="w-[1.1em] h-[1.1em]" />} 
                label="最近播放" 
                active={activeView === View.RECENTLY_PLAYED}
                onClick={() => onNavigate(View.RECENTLY_PLAYED)}
            />
            <SidebarItem 
                icon={<ArrowUpCircle size={18} className="w-[1.1em] h-[1.1em]" />} 
                label="本地与下载" 
                active={activeView === View.LOCAL_DOWNLOADS}
                onClick={() => onNavigate(View.LOCAL_DOWNLOADS)}
            />
            <SidebarItem 
                icon={<Cloud size={18} className="text-blue-500 w-[1.1em] h-[1.1em]" />} 
                label="云盘" 
                active={activeView === View.CLOUD_DISK}
                onClick={() => onNavigate(View.CLOUD_DISK)}
            />
          </div>
        </div>

        {/* Created Playlists */}
        <div>
          <div 
             className="flex items-center justify-between px-4 mb-3 group cursor-pointer"
             onClick={(e) => {
                 e.stopPropagation();
                 onCreatePlaylist();
             }}
             title="创建新歌单"
          >
             <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest group-hover:text-slate-600 transition-colors" style={{ fontSize: 'clamp(10px, 0.7vw, 12px)' }}>
              我的歌单
            </h3>
            <div className="p-1.5 rounded-md hover:bg-slate-200 text-slate-400 hover:text-blue-600 transition-colors">
                <Plus size={16} />
            </div>
          </div>
          
          <div className="space-y-2.5 pb-12">
            {playlists.map((pl, index) => (
                <PlaylistItem 
                    key={pl.id}
                    playlist={pl}
                    isActive={activeView === View.PLAYLIST_DETAIL && activePlaylistId === pl.id}
                    isPlaying={playingPlaylistId === pl.id && !!isPlaying}
                    onClick={() => onNavigatePlaylist(pl.id)}
                    onContextMenu={(e) => handleContextMenu(e, pl)}
                    // DnD Props
                    draggable={!!onReorderPlaylist} // Only if callback provided
                    onDragStart={(e) => handleDragStart(e, index)}
                    onDragOver={(e) => handleDragOver(e, index)}
                    onDrop={(e) => handleDrop(e, index)}
                />
            ))}
            {playlists.length === 0 && (
                <div className="px-4 py-5 bg-slate-50 border border-dashed border-slate-200 rounded-xl text-center">
                    <p className="text-xs text-slate-400 mb-2">暂无歌单</p>
                    <button onClick={onCreatePlaylist} className="text-xs font-bold text-blue-500 hover:underline">创建一个</button>
                </div>
            )}
          </div>
        </div>
        
      </nav>
    </div>

    {/* Context Menu Component */}
    {contextMenu.isOpen && contextMenu.playlist && (
        <PlaylistContextMenu 
            x={contextMenu.x}
            y={contextMenu.y}
            playlist={contextMenu.playlist}
            onClose={() => setContextMenu({ ...contextMenu, isOpen: false })}
            onPlay={() => onPlayPlaylist && onPlayPlaylist(contextMenu.playlist!.id)}
            onPlayNext={() => onPlayNext && onPlayNext(contextMenu.playlist!.id)}
            onAddToQueue={() => onAddToQueue && onAddToQueue(contextMenu.playlist!.id)} 
            onDelete={() => onDeletePlaylist && onDeletePlaylist(contextMenu.playlist!.id)}
            onRename={() => onRenamePlaylist && onRenamePlaylist(contextMenu.playlist!.id)}
            onCreateNew={onCreatePlaylist}
            onShare={handleComingSoon}
            onPrivacy={handleComingSoon}
            onImport={handleComingSoon}
            onRestore={handleComingSoon}
            // Pass playing state: true only if this specific playlist ID is playing
            isPlaying={playingPlaylistId === contextMenu.playlist.id && isPlaying}
        />
    )}
    </>
  );
};

// --- Sub Components ---

interface SidebarItemProps {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  onClick?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}

const SidebarItem: React.FC<SidebarItemProps> = ({ icon, label, active, onClick, onContextMenu }) => {
  return (
    <div 
      onClick={onClick}
      onContextMenu={onContextMenu}
      // OPTIMIZATION: replaced transition-all with specific properties
      className={`
      flex items-center gap-3 px-4 py-3 rounded-xl cursor-pointer transition-[background-color,color,box-shadow] duration-200 group mx-2
      ${active 
        ? 'bg-white shadow-sm text-slate-900 font-bold ring-1 ring-slate-100' 
        : 'text-slate-500 hover:bg-white hover:text-slate-800 hover:shadow-sm'}
    `}>
      <span className={`transition-colors duration-200 ${active ? 'text-blue-600' : 'text-slate-400 group-hover:text-blue-500'}`}>
        {icon}
      </span>
      <span className="truncate text-sm" style={{ fontSize: 'clamp(14px, 0.9vw, 18px)' }}>{label}</span>
    </div>
  );
};

interface PlaylistItemProps {
    playlist: Playlist;
    isActive: boolean;
    isPlaying: boolean;
    onClick: () => void;
    onContextMenu: (e: React.MouseEvent) => void;
    // DnD props
    draggable?: boolean;
    onDragStart?: (e: React.DragEvent) => void;
    onDragOver?: (e: React.DragEvent) => void;
    onDrop?: (e: React.DragEvent) => void;
}

const PlaylistItem: React.FC<PlaylistItemProps> = ({ 
    playlist, 
    isActive, 
    isPlaying, 
    onClick, 
    onContextMenu,
    draggable,
    onDragStart,
    onDragOver,
    onDrop
}) => {
    const hasCover = !!playlist.coverUrl;
    const [canDrag, setCanDrag] = useState(false);

    return (
        <div 
            onClick={onClick}
            onContextMenu={onContextMenu}
            draggable={draggable && canDrag}
            onDragStart={onDragStart}
            onDragOver={onDragOver}
            onDrop={onDrop}
            // OPTIMIZATION: replaced transition-all with specific properties
            className={`
                group relative flex items-center gap-3 p-2.5 rounded-xl cursor-pointer transition-[background-color,box-shadow,transform] duration-300 mx-2
                ${isActive 
                    ? 'bg-white shadow-md shadow-blue-500/5 scale-100 ring-1 ring-blue-500/10' 
                    : 'hover:bg-white hover:shadow-sm hover:scale-[1.02] hover:ring-1 hover:ring-slate-100'}
            `}
        >
            <div className={`
                relative shrink-0 rounded-lg overflow-hidden shadow-sm transition-[ring,transform] duration-300 bg-slate-100 aspect-square w-10
                ${isActive ? 'ring-2 ring-blue-500 ring-offset-2' : ''}
            `}
            style={{ width: 'clamp(40px, 2.5vw, 60px)' }}>
                {hasCover ? (
                    <img src={playlist.coverUrl} alt={playlist.name} className="w-full h-full object-cover" />
                ) : (
                    <div className="w-full h-full bg-gradient-to-br from-indigo-100 via-purple-100 to-pink-100 flex items-center justify-center">
                        <ListMusic className="text-indigo-400/80 w-[50%] h-[50%]" />
                    </div>
                )}
                
                {isPlaying && (
                    <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px] flex items-center justify-center">
                        <div className="flex items-end gap-[2px] h-3">
                            <div className="w-[2px] bg-white animate-[bounce_1s_infinite] h-2"></div>
                            <div className="w-[2px] bg-white animate-[bounce_1.2s_infinite] h-3"></div>
                            <div className="w-[2px] bg-white animate-[bounce_0.8s_infinite] h-1.5"></div>
                        </div>
                    </div>
                )}
            </div>

            <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5">
                <span className={`font-semibold truncate transition-colors ${isActive ? 'text-slate-800' : 'text-slate-600 group-hover:text-slate-900'}`} style={{ fontSize: 'clamp(13px, 0.8vw, 16px)' }}>
                    {playlist.name}
                </span>
                <span className="text-[10px] text-slate-400 font-medium truncate">
                    {playlist.trackCount || 0} 首歌曲
                </span>
            </div>

            {draggable && (
                <div 
                    className="p-1.5 rounded-md hover:bg-slate-100 text-slate-300 hover:text-slate-600 opacity-0 group-hover:opacity-100 transition-all cursor-grab active:cursor-grabbing"
                    onMouseDown={() => setCanDrag(true)}
                    onMouseUp={() => setCanDrag(false)}
                    onMouseLeave={() => setCanDrag(false)}
                    onClick={(e) => e.stopPropagation()} 
                >
                    <GripVertical size={16} />
                </div>
            )}
        </div>
    );
};
