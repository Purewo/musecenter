
import React, { useMemo, useState, useRef, useEffect } from 'react';
import { View, Song, Playlist, Album, BackgroundMode } from '../../types';
import { MobileNavBar } from './MobileNavBar';
import { MobileHome } from './MobileHome';
import { MobileLibrary } from './MobileLibrary'; 
import { MobileCloudBrowser } from './MobileCloudBrowser';
import { MobileSearch } from './MobileSearch';
import { MobileProfile } from './MobileProfile'; 
import { MobileSearchResults } from './MobileSearchResults'; 
import { PlaylistDetail } from '../PlaylistDetail'; 
import { usePlayerContext } from '../../contexts/PlayerContext';
import { MobilePlayer } from './MobilePlayer'; 
import { motion, AnimatePresence } from 'framer-motion';
import { useBackend } from '../../hooks/useBackend';
import { useStorageSources } from '../../hooks/useStorageSources';
import { AddSourceModal } from '../cloud/AddSourceModal';
import { LocalDownloads } from '../LocalDownloads'; 
import { UploadDestination, UploadDestinationModal } from '../UploadDestinationModal';
import { apiClient } from '../../utils/apiClient';
import { useToast } from '../../contexts/ToastContext';
import { getConfig } from '../../utils/webdav';
import { 
    Play, 
    Plus, 
    Globe, 
    HardDrive, 
    FolderOpen, 
    Network, 
    Trash2, 
    ChevronLeft, 
    ChevronRight,
    Cloud,
    ScanSearch,
    Loader2, 
    Shuffle,
    MoreHorizontal
} from 'lucide-react';

// Props passed from App.tsx
interface MobileLayoutProps {
    currentView: View;
    onNavigate: (view: View) => void;
    
    // Data
    historySongs: Song[];
    historyLoading?: boolean;
    historyHasMore?: boolean;
    onLoadHistory?: () => void;

    freshSongs: Song[];
    freshLoading?: boolean; 
    playlists: Playlist[];
    albums?: Album[]; 
    activePlaylistId?: string | null;
    activeAlbum?: { info: any, songs: Song[] } | null;
    sortedSongs?: Song[];
    
    // Actions
    handlePlaySong: (song: Song, openPlayer?: boolean, context?: Song[]) => void;
    onNavigatePlaylist?: (id: string) => void;
    onPlayAlbum?: (id: string) => void;
    handleToggleLike?: (song: Song) => Promise<boolean | null>;
    handleContextMenu: (e: React.MouseEvent, song: Song, context?: Song[], theme?: 'light' | 'dark') => void; 
    onCreatePlaylist?: () => void;
    onDeletePlaylist?: (id: string) => void;
    
    // Cloud Props
    webDavLibrary: any;
    activeCloudSource: any;
    setActiveCloudSource: any;
    downloads: any;
    uploads: any;
    toggleSort: any;
    sortType: any;
    sortDirection: any;

    // Search Props
    searchQuery?: string; // New Prop
    onSearch?: (query: string) => void; // New Prop
    favoriteSet?: Set<string>;
}

export const MobileLayout: React.FC<MobileLayoutProps> = (props) => {
    const player = usePlayerContext();
    const { showToast } = useToast();
    const [isPlayerOpen, setIsPlayerOpen] = useState(false);
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [showAddSource, setShowAddSource] = useState(false);
    const [cloudSearchQuery, setCloudSearchQuery] = useState('');
    const [showUploadDestinationModal, setShowUploadDestinationModal] = useState(false);
    
    // Library Tab State (Persisted for navigation)
    const [libraryTab, setLibraryTab] = useState<'playlists' | 'albums' | 'artists'>('playlists');

    // Scan State
    const [isScanning, setIsScanning] = useState(false);
    const [scanProgress, setScanProgress] = useState({ count: 0, current: '', sourceId: '' });
    const pollTimerRef = useRef<any>(null);

    // Cloud State
    const backend = useBackend();
    const { sources: storageSources, refresh: refreshSources, removeSource, loading: sourcesLoading } = useStorageSources();
    
    // Dynamic Greeting
    const greeting = useMemo(() => {
        const hour = new Date().getHours();
        if (hour < 5) return "夜深了，注意休息哦";
        if (hour < 12) return "早上好";
        if (hour < 18) return "下午好";
        return "晚上好";
    }, []);

    // --- Scan Logic ---
    useEffect(() => {
        return () => {
            if (pollTimerRef.current) clearInterval(pollTimerRef.current);
        };
    }, []);

    const checkScanStatus = async () => {
        try {
            const status = await apiClient.getScanStatus();
            if (status.isScanning) {
                setIsScanning(true);
                setScanProgress({
                    count: status.processedCount,
                    current: status.currentFile,
                    sourceId: status.currentSourceId || ''
                });
            } else {
                setIsScanning(false);
                if (pollTimerRef.current) clearInterval(pollTimerRef.current);
                pollTimerRef.current = null;
                // Scan finished, refresh data
                backend.refresh();
            }
        } catch (e) {
            console.warn("Scan status check failed", e);
        }
    };

    const startScan = async (sourceId?: string) => {
        if (isScanning) return;
        try {
            setIsScanning(true);
            if (sourceId) {
                await apiClient.scanSource(sourceId);
            } else {
                await apiClient.scanLibrary();
            }
            // Start polling
            pollTimerRef.current = setInterval(checkScanStatus, 2000);
        } catch (e) {
            console.error("Failed to start scan", e);
            setIsScanning(false);
        }
    };

    // Memoize backend song map for performance
    const backendSongMap = useMemo(() => {
        const map = new Map<string, Song>();
        if (props.activeCloudSource === 'backend') {
            backend.songs.forEach(s => map.set(s.id, s));
        }
        return map;
    }, [backend.songs, props.activeCloudSource]);

    // Compute active source name
    const activeSourceName = useMemo(() => {
        if (props.activeCloudSource === 'backend') {
            const source = storageSources.find(s => s.id === backend.currentSourceId);
            return source ? source.name : '云存储';
        }
        if (props.activeCloudSource === 'webdav') {
            return '旧版直连';
        }
        return '';
    }, [props.activeCloudSource, backend.currentSourceId, storageSources]);

    const getSourceIcon = (type: string) => {
        switch (type) {
            case 'webdav': return <Globe size={20} />;
            case 'ftp': return <Network size={20} />;
            case 'smb': return <FolderOpen size={20} />;
            default: return <HardDrive size={20} />;
        }
    };

    const getSourceColor = (type: string) => {
        switch (type) {
            case 'webdav': return 'bg-blue-50 text-blue-500';
            case 'ftp': return 'bg-indigo-50 text-indigo-500';
            case 'smb': return 'bg-amber-50 text-amber-600';
            default: return 'bg-slate-100 text-slate-500';
        }
    };

    const handleUploadClick = () => setShowUploadDestinationModal(true);

    const handleFilesSelected = (files: File[], destination: UploadDestination) => {
        if (destination.type === 'webdav') {
            props.uploads.startUpload(files, 'webdav', destination.name);
            return;
        }

        const path = destination.sourceId === backend.currentSourceId && props.activeCloudSource === 'backend'
            ? backend.currentPath || '/'
            : '/';
        props.uploads.startUpload(files, 'backend', destination.name, destination.sourceId, path, () => {
            backend.refresh();
            if (showToast) showToast(`上传完成: ${files.length}个文件`, 'success');
        });
    };

    // Handle Smart Navigation (Tap active tab to reset)
    const handleMobileNavigate = (view: View) => {
        if (view === View.CLOUD_DISK && props.currentView === View.CLOUD_DISK) {
            // Force reset to sources list if tapping Cloud tab while already on it
            props.setActiveCloudSource(null);
        }
        props.onNavigate(view);
    };

    const renderContent = () => {
        switch (props.currentView) {
            case View.HOME:
                return (
                    <MobileHome 
                        historySongs={props.historySongs}
                        historyLoading={props.historyLoading || false} 
                        freshSongs={props.freshSongs}
                        freshLoading={props.freshLoading || false} 
                        onPlay={(s, c) => props.handlePlaySong(s, true, c)}
                        greeting={greeting}
                        onSearchClick={() => setIsSearchOpen(true)}
                        // New Props for Bento Grid
                        playlists={props.playlists}
                        albums={props.albums || []}
                        onNavigate={props.onNavigate}
                        onNavigateToAlbums={() => {
                            setLibraryTab('albums');
                            props.onNavigate(View.PLAYLISTS);
                        }}
                        currentSong={player.currentSong}
                        isPlaying={player.isPlaying}
                    />
                );
            case View.CLOUD_DISK:
                if (!props.activeCloudSource) {
                    return (
                        <div className="pt-14 px-5 pb-32 animate-in fade-in duration-300">
                            {/* Minimalist Header */}
                            <div className="flex items-center justify-between mb-6">
                                <h1 className="text-3xl font-black text-slate-800">云存储</h1>
                                <button 
                                    onClick={() => setShowAddSource(true)} 
                                    className="p-2.5 bg-white border border-slate-100 rounded-full text-slate-600 shadow-sm hover:bg-slate-50 active:scale-95 transition-all"
                                >
                                    <Plus size={20} />
                                </button>
                            </div>

                            <div className="space-y-3">
                                {/* Sources List */}
                                {storageSources.map(source => {
                                    const isScanningThis = isScanning && scanProgress.sourceId === source.id;
                                    
                                    return (
                                        <div 
                                            key={source.id}
                                            onClick={() => {
                                                backend.enterSource(source.id);
                                                props.setActiveCloudSource('backend');
                                            }}
                                            className="bg-white p-4 rounded-[24px] shadow-sm border border-slate-100 flex items-center gap-3 active:scale-[0.98] transition-all relative overflow-hidden"
                                        >
                                            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${getSourceColor(source.type)}`}>
                                                {isScanningThis ? <Loader2 size={20} className="animate-spin"/> : getSourceIcon(source.type)}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="font-bold text-slate-800 truncate text-base">{source.name}</div>
                                                <div className="flex items-center gap-2 mt-0.5">
                                                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{source.type}</span>
                                                    {isScanningThis ? (
                                                        <span className="text-[10px] text-blue-500 font-bold animate-pulse">正在扫描 {scanProgress.count}...</span>
                                                    ) : source.status === 'connected' && (
                                                        <div className="flex items-center gap-1">
                                                            <div className="w-1.5 h-1.5 rounded-full bg-emerald-400"></div>
                                                            <span className="text-[10px] text-emerald-500 font-medium">在线</span>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                            
                                            {/* Actions */}
                                            <div className="flex items-center gap-1">
                                                <button 
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        startScan(source.id);
                                                    }}
                                                    className={`p-2.5 rounded-full transition-colors ${isScanningThis ? 'text-blue-500 bg-blue-50' : 'text-slate-300 hover:text-blue-500 hover:bg-slate-50'}`}
                                                    disabled={isScanning}
                                                >
                                                    <ScanSearch size={18} />
                                                </button>
                                                <button 
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        if(confirm('确认删除该存储源吗？')) removeSource(source.id);
                                                    }}
                                                    className="p-2.5 text-slate-300 hover:text-red-500 hover:bg-slate-50 rounded-full transition-colors"
                                                >
                                                    <Trash2 size={18} />
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}

                                {/* Legacy Direct Item */}
                                <div 
                                    onClick={() => props.setActiveCloudSource('webdav')}
                                    className="bg-white p-4 rounded-[24px] shadow-sm border border-slate-100 flex items-center gap-4 active:scale-[0.98] transition-all mt-4"
                                >
                                    <div className="w-12 h-12 bg-slate-100 rounded-2xl flex items-center justify-center text-slate-500 shrink-0">
                                        <Cloud size={20} />
                                    </div>
                                    <div className="flex-1">
                                        <div className="font-bold text-slate-800">旧版直连</div>
                                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mt-0.5">客户端</div>
                                    </div>
                                    <ChevronRight size={20} className="text-slate-300" />
                                </div>
                            </div>

                            <AddSourceModal 
                                isOpen={showAddSource}
                                onClose={() => setShowAddSource(false)}
                                onSuccess={refreshSources}
                            />
                        </div>
                    );
                }

                // DATA MERGE LOGIC
                let filesToShow: any[] = [];
                if (props.activeCloudSource === 'backend') {
                    filesToShow = backend.files.map(file => {
                        if (file.type === 'directory') return file;
                        const songMeta = backendSongMap.get(String(file.id));
                        return songMeta ? { ...file, ...songMeta } : file; 
                    });
                } else {
                    filesToShow = props.webDavLibrary.songs;
                }

                return (
                    <>
                    <UploadDestinationModal
                        isOpen={showUploadDestinationModal}
                        onClose={() => setShowUploadDestinationModal(false)}
                        onFilesSelected={handleFilesSelected}
                        sources={storageSources}
                        sourcesLoading={sourcesLoading}
                        webDavDestination={getConfig().baseUrl}
                        defaultDestination={props.activeCloudSource === 'backend' && backend.currentSourceId && backend.currentSourceId !== 'all'
                            ? { type: 'backend', name: activeSourceName, sourceId: backend.currentSourceId }
                            : storageSources[0]
                                ? { type: 'backend', name: storageSources[0].name, sourceId: storageSources[0].id }
                                : { type: 'webdav', name: getConfig().baseUrl }}
                    />
                    <MobileCloudBrowser 
                        files={filesToShow}
                        songsMap={backendSongMap}
                        currentPath={props.activeCloudSource === 'backend' ? backend.currentPath : '/'}
                        onNavigate={(path) => { 
                             // Backend nav logic stub
                        }}
                        onBack={() => {
                            if (props.activeCloudSource === 'backend') {
                                if (backend.currentPath === '/') props.setActiveCloudSource(null);
                                else backend.navigateUp();
                            } else {
                                props.setActiveCloudSource(null);
                            }
                        }}
                        onPlay={(s) => {
                            const context = filesToShow.filter(f => f.type !== 'directory' && (f.url || f.id));
                            props.handlePlaySong(s, true, context);
                        }}
                        activeSource={props.activeCloudSource}
                        isLoading={props.activeCloudSource === 'backend' ? backend.isLoading : props.webDavLibrary.isLoading}
                        onContextMenu={(e, s) => props.handleContextMenu(e, s)}
                        onScan={() => {
                            if (props.activeCloudSource === 'backend' && backend.currentSourceId) {
                                startScan(backend.currentSourceId);
                            }
                        }}
                        isScanning={isScanning}
                        scanProgress={{ count: scanProgress.count }}
                        hasMore={props.activeCloudSource === 'backend' ? backend.hasMore : false}
                        isLoadingMore={props.activeCloudSource === 'backend' ? backend.isLoadingMore : false}
                        onLoadMore={() => {
                            if (props.activeCloudSource === 'backend') backend.loadMore();
                        }}
                        onExitSource={() => props.setActiveCloudSource(null)}
                        onRefresh={() => {
                            if (props.activeCloudSource === 'backend') backend.refresh();
                            else props.webDavLibrary.loadData();
                        }}
                        onUpload={handleUploadClick}
                        isRefreshing={false}
                        currentSongId={player.currentSong?.id || null}
                        isPlaying={player.isPlaying}
                        onSort={props.toggleSort}
                        currentSort={props.sortType}
                        sortDirection={props.sortDirection}
                        searchQuery={cloudSearchQuery}
                        setSearchQuery={setCloudSearchQuery}
                        onToggleLike={(s) => props.handleToggleLike && props.handleToggleLike(s)}
                        favoriteSet={props.favoriteSet}
                        showToast={showToast}
                        sourceName={activeSourceName} // Pass derived source name
                    />
                    </>
                );
            case View.PLAYLISTS:
                return (
                    <MobileLibrary 
                        playlists={props.playlists}
                        albums={props.albums || []} 
                        currentTab={libraryTab}
                        onTabChange={setLibraryTab}
                        onNavigatePlaylist={(id) => {
                            setLibraryTab('playlists');
                            if (props.onNavigatePlaylist) props.onNavigatePlaylist(id);
                        }}
                        onNavigateAlbum={(id) => {
                            setLibraryTab('albums');
                            if (props.onPlayAlbum) props.onPlayAlbum(id);
                        }}
                        onCreatePlaylist={props.onCreatePlaylist}
                    />
                );
            case View.PROFILE:
                return (
                    <MobileProfile 
                        onNavigateDownloads={() => props.onNavigate(View.LOCAL_DOWNLOADS)}
                        onNavigateHistory={() => props.onNavigate(View.RECENTLY_PLAYED)}
                        onNavigateFavorites={() => props.onNavigate(View.FAVORITES)}
                    />
                );
            case View.LOCAL_DOWNLOADS:
                return (
                    <div className="h-full pb-20">
                        <LocalDownloads 
                            downloads={props.downloads.downloadQueue}
                            uploads={props.uploads.uploadQueue}
                            onPause={props.downloads.handleDownloadAction.pause}
                            onResume={props.downloads.handleDownloadAction.resume}
                            onRemoveDownload={props.downloads.handleDownloadAction.remove}
                            onPlay={(s) => props.handlePlaySong(s, true)}
                            onClearCompletedDownloads={props.downloads.handleDownloadAction.clearCompleted}
                            onStartUpload={props.uploads.startUpload}
                            onRemoveUpload={props.uploads.removeUpload}
                            onClearCompletedUploads={props.uploads.clearCompleted}
                            showToast={showToast}
                        />
                    </div>
                );
            case View.SEARCH_RESULT:
                return (
                    <div className="h-full overflow-hidden bg-[#f8fafc]">
                        {/* New Mobile Search Results Component */}
                        <MobileSearchResults 
                            query={props.searchQuery || ''}
                            onPlay={(s, ctx) => props.handlePlaySong(s, true, ctx)}
                            onContextMenu={props.handleContextMenu}
                            onSearchClick={() => setIsSearchOpen(true)}
                        />
                    </div>
                );
            case View.RECENTLY_PLAYED:
                return (
                    <div className="pt-6 px-4 pb-32 min-h-full">
                        <div className="flex items-center gap-2 mb-6">
                             <button 
                                onClick={() => props.onNavigate(View.PROFILE)} 
                                className="w-10 h-10 flex items-center justify-center rounded-full bg-white border border-slate-200 text-slate-500 hover:text-slate-800 hover:border-slate-300 transition-all shadow-sm active:scale-95"
                             >
                                 <ChevronLeft size={24} className="-ml-0.5"/>
                             </button>
                             <span className="text-sm font-bold text-slate-400 uppercase tracking-wider">我的历史</span>
                        </div>

                        <div className="mb-6 px-1">
                            <h1 className="text-3xl font-black text-slate-800 mb-1">最近播放</h1>
                            <p className="text-slate-400 text-sm font-bold">{props.historySongs.length} 首歌曲</p>
                        </div>

                        <div className="flex items-center gap-3 mb-6 px-1">
                             <button 
                                onClick={() => props.historySongs.length > 0 && props.handlePlaySong(props.historySongs[0], true, props.historySongs)}
                                disabled={props.historySongs.length === 0}
                                className="flex-1 bg-blue-600 text-white rounded-full py-3 px-6 font-bold text-sm shadow-lg shadow-blue-200 flex items-center justify-center gap-2 active:scale-95 transition-transform disabled:opacity-50 disabled:shadow-none"
                             >
                                 <Play size={18} fill="currentColor" /> 播放全部
                             </button>
                             <button 
                                className="w-12 h-12 flex items-center justify-center rounded-full bg-white border border-slate-200 text-slate-500 shadow-sm active:scale-95 transition-transform"
                                title="随机播放"
                             >
                                 <Shuffle size={20} />
                             </button>
                        </div>
                        
                        {/* Reusing existing SongList but it's safe now */}
                        <div className="px-2">
                            {props.historySongs.map((song, i) => (
                                <div 
                                    key={song.id}
                                    onClick={() => props.handlePlaySong(song, true, props.historySongs)}
                                    className="flex items-center gap-3 py-2 border-b border-slate-50 last:border-0"
                                >
                                    <span className="w-6 text-center text-xs font-bold text-slate-300">{i + 1}</span>
                                    <div className="flex-1 min-w-0">
                                        <div className="text-sm font-bold text-slate-800 truncate">{song.title}</div>
                                        <div className="text-xs text-slate-400 truncate">{song.artist}</div>
                                    </div>
                                    <button 
                                        onClick={(e) => props.handleContextMenu(e, song)} 
                                        className="p-2 text-slate-300 active:text-slate-600"
                                    >
                                        <MoreHorizontal size={18} />
                                    </button>
                                </div>
                            ))}
                        </div>
                    </div>
                );
            default:
                if (props.currentView === View.PLAYLIST_DETAIL || props.currentView === View.FAVORITES || props.currentView === View.FRESH_ARRIVALS) {
                    
                    let displayPlaylist: any = null;
                    const songsToRender = props.sortedSongs || [];

                    if (props.currentView === View.FAVORITES) {
                        displayPlaylist = { 
                            id: 'favorites', 
                            name: '我的收藏', 
                            trackCount: songsToRender.length, 
                            songs: songsToRender,
                            coverUrl: '' 
                        };
                    } else if (props.currentView === View.FRESH_ARRIVALS) {
                        displayPlaylist = { 
                            id: 'fresh', 
                            name: '最新上架', 
                            description: '最新片段',
                            trackCount: songsToRender.length, 
                            songs: songsToRender 
                        };
                    } else if (props.activeAlbum) {
                        displayPlaylist = {
                            id: props.activeAlbum.info.id,
                            name: props.activeAlbum.info.title || '未知专辑',
                            description: `${props.activeAlbum.info.artist} • ${props.activeAlbum.info.songCount} 首歌曲`,
                            coverUrl: props.activeAlbum.info.coverUrl,
                            trackCount: songsToRender.length,
                            songs: songsToRender
                        };
                    } else if (props.activePlaylistId) {
                        const found = props.playlists.find(p => p.id === props.activePlaylistId);
                        if (found) {
                            displayPlaylist = {
                                ...found,
                                songs: songsToRender
                            };
                        }
                    }

                    if (!displayPlaylist) {
                        return <div className="p-10 text-center text-slate-400 mt-20">加载列表中...</div>;
                    }

                    return (
                        <div className="pb-32 h-full overflow-y-auto">
                             <PlaylistDetail 
                                playlist={displayPlaylist}
                                songs={songsToRender} 
                                currentSongId={player.currentSong?.id || null}
                                isPlaying={player.isPlaying}
                                onPlay={(s, o) => props.handlePlaySong(s, o, songsToRender)}
                                onContextMenu={(e, s) => props.handleContextMenu(e, s)} 
                                currentSort={props.sortType}
                                sortDirection={props.sortDirection}
                                onSort={props.toggleSort}
                                onUpdate={async () => false}
                                onToggleLike={props.handleToggleLike}
                                variant="simple"
                                onBack={() => props.onNavigate(View.PLAYLISTS)}
                                onDelete={props.onDeletePlaylist}
                                onPlayNext={(s) => {
                                    player.handlePlayNext(s);
                                    showToast("下一首播放", "play_next");
                                }}
                             />
                        </div>
                    );
                }
                return <div className="p-10 text-center text-slate-400 mt-20">敬请期待</div>;
        }
    };

    return (
        <div className="h-screen w-full bg-[#f8fafc] text-slate-900 overflow-hidden relative">
            {/* Ambient Background Mesh */}
            <div className="absolute top-[-20%] left-[-20%] w-[80%] h-[50%] bg-blue-200/30 rounded-full blur-[80px] pointer-events-none"></div>
            <div className="absolute bottom-[-10%] right-[-10%] w-[60%] h-[40%] bg-pink-200/30 rounded-full blur-[80px] pointer-events-none"></div>

            {/* Main Scrollable Content */}
            <div className="h-full overflow-y-auto custom-scrollbar">
                <div className="min-h-full">
                    {/* TRANSITION WRAPPER START */}
                    <AnimatePresence mode="wait" initial={false}>
                        <motion.div
                            key={props.currentView + (props.activePlaylistId || '')}
                            initial={{ opacity: 0, y: 10, scale: 0.98 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -10, scale: 0.98 }}
                            transition={{ duration: 0.25, ease: "easeOut" }}
                            className="min-h-full"
                        >
                            {renderContent()}
                        </motion.div>
                    </AnimatePresence>
                    {/* TRANSITION WRAPPER END */}
                </div>
            </div>

            {/* Floating Dock */}
            {/* Hide Nav Bar when in search result or downloads to give more space? Keeping for now. */}
            <MobileNavBar 
                currentView={props.currentView}
                onNavigate={handleMobileNavigate}
                currentSong={player.currentSong}
                isPlaying={player.isPlaying}
                onPlayPause={() => player.setIsPlaying(!player.isPlaying)}
                onExpandPlayer={() => setIsPlayerOpen(true)}
                onNext={player.handleNext}
                onPrev={player.handlePrev}
            />

            {/* Search Overlay */}
            <MobileSearch 
                isOpen={isSearchOpen} 
                onClose={() => setIsSearchOpen(false)}
                onSearch={(q) => {
                    setIsSearchOpen(false);
                    // Trigger global search update
                    if (props.onSearch) props.onSearch(q);
                }}
            />

            {/* Full Screen Immersive Mobile Player */}
            <AnimatePresence>
            {isPlayerOpen && player.currentSong && (
                <MobilePlayer
                    key="mobile-player"
                    song={player.currentSong}
                    isPlaying={player.isPlaying}
                    onPlayPause={() => player.setIsPlaying(!player.isPlaying)}
                    onNext={player.handleNext}
                    onPrev={player.handlePrev}
                    onSeek={player.handleSeek}
                    currentTime={player.currentTime}
                    duration={player.duration}
                    playMode={player.playMode}
                    onToggleMode={player.togglePlayMode}
                    onToggleLike={(s) => props.handleToggleLike && props.handleToggleLike(s)}
                    onClose={() => setIsPlayerOpen(false)}
                    bgMode={BackgroundMode.SQUARE}
                    onContextMenu={(e, s) => props.handleContextMenu(e, s, undefined, 'dark')} 
                    playQueue={player.playQueue}
                    onPlay={(s) => props.handlePlaySong(s, false, player.playQueue)}
                    onPlayNext={(s) => {
                        player.handlePlayNext(s);
                        showToast("下一首播放", "play_next");
                    }} 
                    onRemoveFromQueue={player.handleRemoveFromQueue}
                    onClearQueue={player.handleClearQueue}
                />
            )}
            </AnimatePresence>
        </div>
    );
};
