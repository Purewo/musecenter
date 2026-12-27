
import React, { useState } from 'react';
import { Playlist, Song, Album } from '../../types';
import { LazyImage } from '../common/LazyImage';
import { Search, Plus, ListMusic, ChevronRight, Disc, User } from 'lucide-react';

interface MobileLibraryProps {
    playlists: Playlist[];
    albums?: Album[];
    onNavigatePlaylist: (id: string) => void;
    onNavigateAlbum?: (id: string) => void;
    onCreatePlaylist?: () => void;
    onSearchClick?: () => void;
    currentTab?: 'playlists' | 'albums' | 'artists';
    onTabChange?: (tab: 'playlists' | 'albums' | 'artists') => void;
}

// Extracted Component to prevent re-mounting flicker
const TabButton = ({ id, label, icon: Icon, active, colorClass, shadowClass, onClick }: any) => (
    <button
        onClick={() => onClick(id)}
        // Fixed layout shift: Added 'border' to base class and 'border-transparent' to active state
        // to ensure the element size remains consistent (border width doesn't disappear).
        className={`
            flex-1 flex flex-col items-center justify-center py-4 rounded-[28px] transition-all duration-300 relative overflow-hidden group border
            ${active 
                ? `${colorClass} text-white shadow-lg ${shadowClass} scale-100 border-transparent` 
                : 'bg-white text-slate-400 shadow-sm border-slate-100 hover:bg-slate-50'
            }
        `}
    >
        {/* Active Background Pattern */}
        {active && (
            <div className="absolute top-0 right-0 w-16 h-16 bg-white/20 rounded-full blur-xl -translate-y-1/2 translate-x-1/2 pointer-events-none"></div>
        )}
        
        <div className={`p-2.5 rounded-full mb-1.5 transition-colors ${active ? 'bg-white/20 text-white' : 'bg-slate-50 group-hover:bg-slate-100'}`}>
            <Icon size={20} className={active ? 'fill-white/30' : 'text-slate-400'} />
        </div>
        <span className={`text-[11px] font-black uppercase tracking-wider ${active ? 'text-white drop-shadow-sm' : 'text-slate-500'}`}>{label}</span>
    </button>
);

export const MobileLibrary: React.FC<MobileLibraryProps> = ({
    playlists,
    albums = [],
    onNavigatePlaylist,
    onNavigateAlbum,
    onCreatePlaylist,
    onSearchClick,
    currentTab,
    onTabChange
}) => {
    const [internalTab, setInternalTab] = useState<'playlists' | 'albums' | 'artists'>('playlists');
    
    // Controlled or Uncontrolled pattern
    const activeTab = currentTab || internalTab;
    
    const handleTabChange = (tab: 'playlists' | 'albums' | 'artists') => {
        if (onTabChange) {
            onTabChange(tab);
        } else {
            setInternalTab(tab);
        }
    };

    const renderContent = () => {
        if (activeTab === 'playlists') {
            return (
                <div className="grid grid-cols-2 gap-4">
                    {playlists.length === 0 && (
                        <div 
                            onClick={onCreatePlaylist}
                            className="aspect-square rounded-[24px] border-2 border-dashed border-slate-200 flex flex-col items-center justify-center gap-2 text-slate-400 active:bg-slate-50 transition-colors"
                        >
                            <Plus size={32} />
                            <span className="text-xs font-bold">新建歌单</span>
                        </div>
                    )}

                    {playlists.map((pl) => (
                        <div 
                            key={pl.id}
                            onClick={() => onNavigatePlaylist(pl.id)} 
                            className="group flex flex-col gap-2 active:scale-95 transition-transform"
                        >
                            <div className="aspect-square rounded-[24px] bg-slate-100 overflow-hidden shadow-md relative">
                                {pl.coverUrl ? (
                                    <LazyImage src={pl.coverUrl} className="w-full h-full object-cover" />
                                ) : (
                                    <div className="w-full h-full bg-gradient-to-br from-[#a18cd1]/20 to-[#fbc2eb]/20 flex items-center justify-center text-[#a18cd1]">
                                        <ListMusic size={32} />
                                    </div>
                                )}
                                <div className="absolute bottom-2 right-2 w-8 h-8 bg-white/90 backdrop-blur-md rounded-full flex items-center justify-center shadow-sm opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none group-hover:pointer-events-auto">
                                    <ChevronRight size={16} className="text-slate-800" />
                                </div>
                            </div>
                            <div className="text-center">
                                <div className="font-bold text-slate-800 text-sm truncate">{pl.name}</div>
                                <div className="text-xs text-slate-400 font-medium">{pl.trackCount} 首歌曲</div>
                            </div>
                        </div>
                    ))}
                </div>
            );
        }

        if (activeTab === 'albums') {
            return (
                <div className="grid grid-cols-2 gap-4">
                    {albums.length === 0 && (
                        <div className="col-span-2 py-20 text-center text-slate-400 flex flex-col items-center">
                            <Disc size={40} className="mb-2 opacity-30"/>
                            <p>未找到专辑</p>
                        </div>
                    )}
                    {albums.map((album) => (
                        <div 
                            key={album.id}
                            onClick={() => onNavigateAlbum && onNavigateAlbum(album.id)} 
                            className="group flex flex-col gap-2 active:scale-95 transition-transform"
                        >
                            <div className="aspect-square rounded-[24px] bg-slate-100 overflow-hidden shadow-md relative">
                                <LazyImage src={album.coverUrl} className="w-full h-full object-cover" />
                                <div className="absolute bottom-2 right-2 w-8 h-8 bg-white/90 backdrop-blur-md rounded-full flex items-center justify-center shadow-sm opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none group-hover:pointer-events-auto">
                                    <ChevronRight size={16} className="text-slate-800" />
                                </div>
                            </div>
                            <div className="text-center px-1">
                                <div className="font-bold text-slate-800 text-sm truncate">{album.title}</div>
                                <div className="text-xs text-slate-400 font-medium truncate">{album.artist}</div>
                            </div>
                        </div>
                    ))}
                </div>
            );
        }

        // Artists (Placeholder / Future)
        return (
            <div className="py-20 text-center text-slate-400 flex flex-col items-center">
                <User size={40} className="mb-2 opacity-20"/>
                <p>歌手视图即将推出</p>
            </div>
        );
    };

    return (
        <div className="pb-32 pt-14 px-5 bg-[#f8fafc] min-h-screen">
            
            <div className="flex items-center justify-between mb-6">
                <h1 className="text-3xl font-black text-slate-800 tracking-tight">我的音乐库</h1>
                <button
                    type="button"
                    aria-label="新建歌单"
                    onClick={onCreatePlaylist}
                    className="min-w-11 min-h-11 bg-white border border-slate-100 rounded-full flex items-center justify-center text-slate-400 hover:text-blue-600 active:scale-90 transition-all shadow-sm"
                >
                    <Plus size={20} />
                </button>
            </div>

            {/* Search Trigger */}
            <button
                type="button"
                onClick={onSearchClick}
                className="w-full min-h-12 bg-white p-3.5 rounded-[20px] shadow-sm border border-slate-100 flex items-center gap-3 mb-8 text-slate-400 active:bg-slate-50 transition-colors text-left"
            >
                <Search size={18} />
                <span className="text-sm font-medium">搜索歌单、歌曲...</span>
            </button>

            {/* New Centered Tabs (Replaces Pills) */}
            <div className="flex items-center gap-3 mb-8 animate-in slide-in-from-bottom-2 duration-500">
                <TabButton 
                    id="playlists" 
                    label="歌单" 
                    icon={ListMusic} 
                    active={activeTab === 'playlists'} 
                    onClick={handleTabChange}
                    colorClass="bg-gradient-to-br from-[#a18cd1] to-[#fbc2eb]"
                    shadowClass="shadow-[#a18cd1]/40"
                />
                <TabButton 
                    id="albums" 
                    label="专辑" 
                    icon={Disc} 
                    active={activeTab === 'albums'} 
                    onClick={handleTabChange}
                    colorClass="bg-gradient-to-br from-[#8fd3f4] to-[#84fab0]"
                    shadowClass="shadow-[#8fd3f4]/40"
                />
                <TabButton 
                    id="artists" 
                    label="歌手" 
                    icon={User} 
                    active={activeTab === 'artists'} 
                    onClick={handleTabChange}
                    colorClass="bg-gradient-to-br from-[#ff9a9e] to-[#fecfef]"
                    shadowClass="shadow-[#ff9a9e]/40"
                />
            </div>

            {/* Grid Content */}
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                {renderContent()}
            </div>
        </div>
    );
};
