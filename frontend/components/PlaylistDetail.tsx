
import React, { useState } from 'react';
import { Song, Playlist } from '../types';
import { Play, Edit3, Search, ChevronLeft, Music, ListMusic, Heart, MoreHorizontal, ArrowUpDown, X, Clock, HardDrive } from 'lucide-react';
import { LazyImage } from './common/LazyImage';
import { SongList } from './SongList';
import { SortMenu } from './SortMenu';
import { SortType, SortDirection } from '../hooks/useSongSort';
import { CreatePlaylistModal } from './CreatePlaylistModal';
import { PlaylistContextMenu } from './common/PlaylistContextMenu';

interface PlaylistDetailProps {
  playlist: Playlist | null | any;
  songs: Song[];
  currentSongId: string | null;
  isPlaying: boolean;
  onPlay: (song: Song, openPlayer?: boolean) => void;
  onContextMenu: (e: React.MouseEvent, song: Song) => void;
  currentSort: SortType;
  sortDirection: SortDirection;
  onSort: (type: SortType) => void;
  onUpdate: (id: string, name: string, description: string) => Promise<boolean>;
  onDelete?: (id: string) => void; // Added onDelete
  onToggleLike?: (song: Song) => Promise<boolean | null> | void;
  variant?: 'default' | 'simple';
  onBack?: () => void;
  onPlayNext?: (song: Song) => void;
}

export const PlaylistDetail: React.FC<PlaylistDetailProps> = ({
  playlist,
  songs,
  currentSongId,
  isPlaying,
  onPlay,
  onContextMenu,
  currentSort,
  sortDirection,
  onSort,
  onUpdate,
  onDelete,
  onToggleLike,
  variant = 'default',
  onBack,
  onPlayNext
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [localSearch, setLocalSearch] = useState('');
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [metaDisplay, setMetaDisplay] = useState<'duration' | 'size'>('duration');

  if (!playlist) {
      return (
          <div className="flex flex-col items-center justify-center h-full text-slate-400">
              <div className="animate-spin mb-4"><Music size={32} /></div>
              加载中...
          </div>
      );
  }

  const handleEditSubmit = async (name: string, description: string) => {
      const success = await onUpdate(playlist.id, name, description);
      if (success) setIsEditing(false);
      return success;
  };

  const displaySongs = localSearch 
    ? songs.filter(s => 
        (s.title || '').toLowerCase().includes(localSearch.toLowerCase()) || 
        (s.artist || '').toLowerCase().includes(localSearch.toLowerCase()) ||
        (s.album || '').toLowerCase().includes(localSearch.toLowerCase())
      )
    : songs;

  const handlePlayAll = () => {
    if (displaySongs.length > 0) {
        onPlay(displaySongs[0], true);
    }
  };

  const isFavorites = playlist.id === 'favorites';

  const toggleMetaDisplay = () => {
      setMetaDisplay(prev => prev === 'duration' ? 'size' : 'duration');
  };

  // --- MOBILE LAYOUT (Immersive Full-Width Hero) ---
  if (variant === 'simple') {
      return (
        <div className="flex flex-col h-full bg-[#f8fafc] relative">
            {/* Floating Glass Back Button (Fixed High Z-Index) */}
            {onBack && (
                <button 
                    onClick={onBack} 
                    className="absolute top-4 left-4 z-50 w-10 h-10 bg-black/10 hover:bg-black/20 backdrop-blur-lg border border-white/20 text-white rounded-full flex items-center justify-center active:scale-90 transition-all shadow-sm"
                >
                    <ChevronLeft size={24} strokeWidth={2.5} className="-ml-0.5"/>
                </button>
            )}

            {/* Scrollable Container */}
            <div className="flex-1 overflow-y-auto custom-scrollbar pb-32">
                
                {/* 1. Immersive Hero Section */}
                <div className="relative w-full h-[38vh] min-h-[280px] shrink-0 overflow-hidden">
                    {/* Background Layer */}
                    <div className="absolute inset-0 z-0 select-none pointer-events-none">
                        {isFavorites ? (
                            // Special Design for Favorites
                            <div className="w-full h-full bg-gradient-to-br from-rose-400 via-fuchsia-500 to-indigo-500 relative overflow-hidden">
                                {/* Ambient Orbs */}
                                <div className="absolute top-[-20%] right-[-10%] w-[80%] h-[80%] bg-white/20 rounded-full blur-[80px] mix-blend-overlay"></div>
                                <div className="absolute bottom-[-10%] left-[-20%] w-[60%] h-[60%] bg-indigo-600/30 rounded-full blur-[60px] mix-blend-multiply"></div>
                                
                                {/* Center Glass Heart */}
                                <div className="absolute inset-0 flex items-center justify-center pb-8">
                                    <div className="relative">
                                        <Heart size={140} className="text-white fill-white/10 opacity-90 drop-shadow-2xl" strokeWidth={1.5} />
                                        <div className="absolute inset-0 bg-white/10 blur-xl rounded-full scale-75 animate-pulse"></div>
                                    </div>
                                </div>
                            </div>
                        ) : playlist.coverUrl ? (
                            <LazyImage src={playlist.coverUrl} className="w-full h-full object-cover" />
                        ) : (
                            <div className="w-full h-full bg-gradient-to-br from-slate-200 to-slate-300 flex items-center justify-center">
                                <Music size={80} className="text-slate-400" />
                            </div>
                        )}
                        
                        {/* Top Gradient (Darker) for Back Button Visibility */}
                        <div className="absolute top-0 left-0 right-0 h-24 bg-gradient-to-b from-black/30 to-transparent pointer-events-none"></div>

                        {/* Bottom Gradient "Fog" (Transition to Page Background) */}
                        <div className="absolute bottom-0 left-0 right-0 h-3/4 bg-gradient-to-t from-[#f8fafc] via-[#f8fafc]/80 via-30% to-transparent pointer-events-none"></div>
                    </div>
                    
                    {/* Foreground Content (Sitting in the "Fog") */}
                    <div className="absolute bottom-0 left-0 right-0 p-5 pb-6 z-10 flex flex-col gap-1.5">
                        {/* Meta Tags */}
                        <div className="flex items-center gap-2 animate-in slide-in-from-bottom-4 fade-in duration-700 delay-100 fill-mode-forwards opacity-0">
                            {isFavorites ? (
                                <span className="px-2.5 py-0.5 bg-rose-500/20 backdrop-blur-md border border-rose-500/30 rounded-lg text-[10px] font-black uppercase tracking-widest text-rose-600 shadow-sm">
                                    个人
                                </span>
                            ) : (
                                <span className="px-2 py-0.5 bg-white/60 backdrop-blur-md border border-white/40 rounded-lg text-[9px] font-black uppercase tracking-widest text-slate-600 shadow-sm">
                                    播放列表
                                </span>
                            )}
                            
                            {playlist.trackCount > 0 && (
                                <span className="text-[10px] font-bold text-slate-500 font-mono tracking-tight">
                                    {playlist.trackCount} 首歌曲
                                </span>
                            )}
                        </div>

                        {/* Title - Compact */}
                        <h1 className="text-3xl font-black text-slate-900 leading-tight tracking-tight drop-shadow-sm animate-in slide-in-from-bottom-4 fade-in duration-700 delay-200 fill-mode-forwards opacity-0 line-clamp-2">
                            {playlist.name}
                        </h1>

                        {/* Description */}
                        {playlist.description && (
                            <p className="text-xs font-medium text-slate-500 line-clamp-1 leading-relaxed animate-in slide-in-from-bottom-4 fade-in duration-700 delay-300 fill-mode-forwards opacity-0 max-w-[95%]">
                                {playlist.description}
                            </p>
                        )}
                    </div>
                </div>

                {/* 2. Sticky Toolbar */}
                <div className="sticky top-0 z-40 bg-[#f8fafc]/95 backdrop-blur-xl border-b border-slate-100/50 px-5 py-3 flex items-center gap-3 shadow-sm min-h-[68px]">
                    {isSearchOpen ? (
                        <div className="flex-1 flex items-center bg-white rounded-full px-4 py-2 border border-slate-200 animate-in fade-in duration-200 shadow-sm">
                            <Search size={16} className="text-slate-400 mr-2 shrink-0" />
                            <input 
                                autoFocus
                                type="text"
                                placeholder="在播放列表中搜索..."
                                className="flex-1 bg-transparent text-sm outline-none text-slate-700 placeholder:text-slate-400 min-w-0"
                                value={localSearch}
                                onChange={(e) => setLocalSearch(e.target.value)}
                            />
                            <button onClick={() => { setIsSearchOpen(false); setLocalSearch(''); }} className="ml-2 text-slate-400 hover:text-slate-600">
                                <X size={16} />
                            </button>
                        </div>
                    ) : (
                        <>
                            <button 
                                onClick={handlePlayAll}
                                disabled={displaySongs.length === 0}
                                className={`flex-1 h-11 rounded-full font-bold shadow-lg active:scale-[0.98] transition-transform flex items-center justify-center gap-2 text-sm text-white ${isFavorites ? 'bg-gradient-to-r from-rose-500 to-pink-600 shadow-rose-200' : 'bg-blue-600 hover:bg-blue-700 shadow-blue-200'}`}
                            >
                                <Play size={18} fill="currentColor" /> 播放全部
                            </button>
                            
                            <div className="h-11 w-11 flex items-center justify-center bg-white border border-slate-100 rounded-full shadow-sm">
                                <SortMenu currentSort={currentSort} sortDirection={sortDirection} onSort={onSort} customTriggerClass="h-11 w-11 flex items-center justify-center rounded-full text-slate-500 active:scale-95 transition-transform" />
                            </div>

                            <button 
                                onClick={() => setIsSearchOpen(true)}
                                className="h-11 w-11 bg-white border border-slate-100 rounded-full flex items-center justify-center text-slate-500 shadow-sm active:scale-95 transition-transform"
                            >
                                <Search size={18} />
                            </button>
                            
                            {/* Only show 'More' for actual playlists (not favorites or system lists) */}
                            {!isFavorites && playlist.id !== 'fresh' && (
                                <button 
                                    onClick={() => setShowMobileMenu(true)}
                                    className="h-11 w-11 bg-white border border-slate-100 rounded-full flex items-center justify-center text-slate-500 shadow-sm active:scale-95 transition-transform"
                                >
                                    <MoreHorizontal size={18} />
                                </button>
                            )}
                        </>
                    )}
                </div>

                {/* 3. List */}
                <div className="px-2 min-h-[500px] bg-[#f8fafc]">
                    {displaySongs.length > 0 ? (
                        <SongList 
                            songs={displaySongs}
                            currentSongId={currentSongId}
                            isPlaying={isPlaying}
                            onPlay={onPlay}
                            onContextMenu={onContextMenu}
                            onToggleLike={onToggleLike}
                            onPlayNext={onPlayNext}
                            metaMode={metaDisplay}
                        />
                    ) : (
                        <div className="flex flex-col items-center justify-center h-40 text-slate-400">
                            <Music size={40} className="mb-2 opacity-20" />
                            <p className="font-medium">未找到歌曲</p>
                        </div>
                    )}
                </div>
            </div>

            {/* Mobile Bottom Context Menu */}
            {showMobileMenu && (
                <PlaylistContextMenu 
                    isMobile={true}
                    x={0} y={0} 
                    playlist={playlist} 
                    onClose={() => setShowMobileMenu(false)}
                    onPlay={handlePlayAll}
                    onPlayNext={() => {}} // Play Next Playlist
                    onAddToQueue={() => {}} // Add to Queue
                    onDelete={() => onDelete && onDelete(playlist.id)}
                    onRename={() => setIsEditing(true)}
                    isPlaying={false} 
                />
            )}

            {/* Edit Modal (Mobile Triggered) */}
            {isEditing && (
                <CreatePlaylistModal 
                    mode="edit"
                    initialName={playlist.name}
                    initialDescription={playlist.description}
                    onClose={() => setIsEditing(false)}
                    onSubmit={handleEditSubmit}
                />
            )}
        </div>
      );
  }

  // --- DESKTOP LAYOUT (Classic) ---
  return (
    <div className="flex flex-col h-full bg-slate-50 select-none animate-in fade-in slide-in-from-right-4 duration-300">
      
      {/* Elastic Header */}
      <div className="flex items-end w-full shrink-0"
           style={{ padding: '2.5vh 2vw 1.5vh 2vw', gap: '2vw' }}>
          
          {/* Cover Art */}
          <div className="rounded-2xl shadow-xl overflow-hidden shrink-0 bg-slate-200 relative group border border-slate-100 transition-shadow duration-300 aspect-square"
               style={{ width: '12.5vw', minWidth: '140px', height: '12.5vw', minHeight: '140px' }}>
              {playlist.id === 'favorites' ? (
                  <div className="w-full h-full bg-gradient-to-br from-pink-100 via-rose-100 to-pink-200 flex items-center justify-center relative overflow-hidden">
                      <div className="absolute top-0 right-0 w-[50%] h-[50%] bg-white/40 rounded-full blur-2xl -translate-y-10 translate-x-10"></div>
                      <div className="absolute bottom-0 left-0 w-[40%] h-[40%] bg-rose-300/20 rounded-full blur-xl translate-y-5 -translate-x-5"></div>
                      <div className="relative transform transition-transform duration-500 hover:scale-110 drop-shadow-xl filter w-[60%] h-[60%] flex items-center justify-center">
                          <Heart className="w-full h-full text-rose-500 fill-current" />
                      </div>
                  </div>
              ) : playlist.coverUrl ? (
                  <LazyImage src={playlist.coverUrl} className="w-full h-full object-cover" />
              ) : (
                  <div className="w-full h-full bg-gradient-to-br from-indigo-50 to-purple-50 flex items-center justify-center text-indigo-200">
                      <ListMusic className="w-[40%] h-[40%]" />
                  </div>
              )}
          </div>

          {/* Info Panel */}
          <div className="flex-1 min-w-0 flex flex-col justify-end" style={{ gap: '0.8vh', marginBottom: '0.5vh' }}>
              <div className="text-slate-500 uppercase tracking-widest font-bold flex items-center gap-2" style={{ fontSize: 'clamp(10px, 0.7vw, 14px)' }}>
                 {onBack && (
                     <button onClick={onBack} className="p-1 -ml-1 hover:bg-slate-200 rounded-full transition-colors mr-1">
                         <ChevronLeft size={16} />
                     </button>
                 )}
                 播放列表
              </div>
              
              <h1 className="font-black text-slate-800 tracking-tight line-clamp-2 leading-[1.1]" 
                  title={playlist.name}
                  style={{ fontSize: 'clamp(24px, 3vw, 70px)' }}>
                  {playlist.name}
              </h1>
              
              {playlist.description && (
                  <p className="text-slate-500 line-clamp-2 max-w-4xl font-medium leading-relaxed" 
                     style={{ fontSize: 'clamp(12px, 0.9vw, 18px)' }}>
                      {playlist.description}
                  </p>
              )}
              
              <div className="flex items-center gap-4 font-bold text-slate-400 mt-1" style={{ fontSize: 'clamp(10px, 0.7vw, 14px)' }}>
                  <span className="bg-slate-200 text-slate-500 px-2 py-0.5 rounded-md">
                      {playlist.trackCount || songs.length} 首歌曲
                  </span>
                  {playlist.updatedAt && <span className="hidden sm:inline">更新于 {new Date(playlist.updatedAt).toLocaleDateString()}</span>}
              </div>

              <div className="flex items-center gap-3 mt-2">
                 <button 
                    onClick={handlePlayAll}
                    disabled={displaySongs.length === 0}
                    className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-full font-bold transition-all shadow-lg shadow-blue-200 hover:shadow-xl hover:-translate-y-0.5"
                    style={{ padding: '0.6rem 2rem', fontSize: 'clamp(12px, 0.9vw, 16px)' }}
                 >
                    <Play className="fill-current w-[1.2em] h-[1.2em]" /> 播放全部
                 </button>
                 
                 <button 
                    onClick={() => setIsEditing(true)}
                    className="flex items-center gap-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-full font-bold transition-colors"
                    style={{ padding: '0.6rem 1.5rem', fontSize: 'clamp(12px, 0.9vw, 16px)' }}
                 >
                    <Edit3 className="w-[1.1em] h-[1.1em]" /> 编辑
                 </button>
              </div>
          </div>
      </div>

      {/* Toolbar (Redesigned) */}
      <div className="flex items-center justify-between bg-slate-50/95 backdrop-blur-sm z-20 shadow-sm border-b border-slate-100 shrink-0"
           style={{ padding: '0.8rem 2vw' }}>
          
          <div className="text-sm font-bold text-slate-400">
              {displaySongs.length} 首歌曲
          </div>
          
          <div className="flex items-center gap-3">
               {/* Meta Toggle */}
               <button
                    onClick={toggleMetaDisplay}
                    className="flex items-center gap-2 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 hover:border-slate-300 hover:shadow-md transition-all shadow-sm"
                >
                    {metaDisplay === 'duration' ? <Clock size={16} /> : <HardDrive size={16} />}
                    {metaDisplay === 'duration' ? '时长' : '大小'}
                </button>

               {/* Search Toggle */}
               {isSearchOpen ? (
                    <div className="flex items-center bg-white rounded-full px-4 py-2 border border-slate-200 shadow-sm animate-in fade-in zoom-in-95 duration-200">
                        <Search size={16} className="text-slate-400 mr-2 shrink-0" />
                        <input 
                            autoFocus
                            type="text"
                            placeholder="过滤..."
                            className="bg-transparent border-none outline-none text-xs w-32 text-slate-700 placeholder:text-slate-400"
                            value={localSearch}
                            onChange={(e) => setLocalSearch(e.target.value)}
                        />
                        <button onClick={() => { setIsSearchOpen(false); setLocalSearch(''); }} className="ml-1 p-0.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600">
                            <X size={14} />
                        </button>
                    </div>
               ) : (
                   <button 
                      onClick={() => setIsSearchOpen(true)}
                      className="w-10 h-10 flex items-center justify-center bg-white border border-slate-200 rounded-full text-slate-500 hover:text-blue-600 hover:border-blue-200 shadow-sm hover:shadow-md transition-all"
                   >
                      <Search size={18} />
                   </button>
               )}

               {/* Sort Button */}
               <div className="w-10 h-10 flex items-center justify-center bg-white border border-slate-200 rounded-full shadow-sm hover:shadow-md transition-all">
                    <SortMenu 
                        currentSort={currentSort} 
                        sortDirection={sortDirection} 
                        onSort={onSort} 
                        customTriggerClass="w-full h-full flex items-center justify-center text-slate-500 hover:text-blue-600 rounded-full"
                    />
               </div>
          </div>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto custom-scrollbar px-0 pb-32 bg-slate-50">
         {displaySongs.length > 0 ? (
             <SongList 
                songs={displaySongs}
                currentSongId={currentSongId}
                isPlaying={isPlaying}
                onPlay={onPlay}
                onContextMenu={onContextMenu}
                onToggleLike={onToggleLike}
                onPlayNext={onPlayNext}
                metaMode={metaDisplay}
             />
         ) : (
             <div className="flex flex-col items-center justify-center h-40 text-slate-400">
                 <Music size={40} className="mb-2 opacity-20" />
                 <p className="font-medium">此播放列表中没有歌曲</p>
                 <p className="text-xs mt-1">尝试从音乐库中添加一些歌曲</p>
             </div>
         )}
      </div>

      {/* Edit Modal */}
      {isEditing && (
          <CreatePlaylistModal 
            mode="edit"
            initialName={playlist.name}
            initialDescription={playlist.description}
            onClose={() => setIsEditing(false)}
            onSubmit={handleEditSubmit}
          />
      )}
    </div>
  );
};
