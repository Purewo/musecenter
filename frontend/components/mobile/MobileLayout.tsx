import { MobileLyricsEditor } from './MobileLyricsEditor';
import { MobileExternalSourcesSheet } from './MobileExternalSourcesSheet';
import { MobileTransferSheet } from './MobileTransferSheet';
import { MobileTransferTasksSheet } from './MobileTransferTasksSheet';
import { MobileBatchScrapeSheet } from './MobileBatchScrapeSheet';
import { MobileCommentsSheet } from './MobileCommentsSheet';
import { usePlayerBackground } from '../../hooks/usePlayerAppearance';
import { useLyricsSearch } from '../../hooks/useLyricsSearch';
import { useSongLyrics } from '../../hooks/useSongLyrics';
import { MobileLyricsSearchSheet } from './MobileLyricsSearchSheet';
import { MobileSongMetadataSheet } from './MobileSongMetadataSheet';
import { MobileProfileEditSheet } from './MobileProfileEditSheet';
import {
    buildTransferItemFromSong,
    canShowOnlineSearch,
    canTransferFromStatus,
    isAdminUser,
} from './mobileWebUpgradeHelpers';
import { useKugouStatus, useWebUpgrade } from '../../contexts/WebUpgradeContext';
import { useKugouTransferTasks } from '../../hooks/useWebUpgradeQueries';
import type { TransferItem, UserProfile } from '../../webUpgradeTypes';
import './MobileMcpSettings.css';
import {
    OFF_SLEEP_TIMER_STATE,
    detectSleepTimerExpiration,
    getSleepTimerToastMessage,
    isSleepTimerPreset,
} from './mobileSleepTimer';
import type { PlaybackCollectionDetail } from '../../types';
import { collectionIdentity, type AlbumNavigate } from '../../utils/albumCover';
import type { useProfileCollections } from '../../hooks/useProfileCollections';
import type { CollectionKey } from '../../types';
import { ProfileSongCollection } from '../profile/ProfileSongCollection';
import { AccountCollectionStatus } from '../profile/AccountCollectionStatus';

import React, { useMemo, useState, useRef, useEffect } from 'react';
import { View, Song, Playlist, Album } from '../../types';
import { MobileNavBar } from './MobileNavBar';
import { MobileHome } from './MobileHome';
import { MobileLibrary } from './MobileLibrary'; 
import { MobileCloudBrowser } from './MobileCloudBrowser';
import { MobileSearch } from './MobileSearch';
import { MobileProfile } from './MobileProfile'; 
import { MobileSearchResults } from './MobileSearchResults'; 
import { PlaylistDetail } from '../PlaylistDetail'; 
import { usePlayerShell, usePlayerReader } from '../../hooks/usePlayerSubscriptions';

import { SubscribedMobilePlayer as MobilePlayer } from './MobilePlayer';
import { motion, AnimatePresence } from 'framer-motion';
import { useBackend } from '../../hooks/useBackend';
import { filterCloudRows } from '../../utils/cloudSearch';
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
  profileData: ReturnType<typeof useProfileCollections>;
  onProfileCollection: (key: CollectionKey) => void;
  downloadEntry: {tab:'downloading'|'downloaded';sequence:number};
  onEditPlaylist?: (id: string) => void;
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
    activeAlbum?: PlaybackCollectionDetail | null;
    sortedSongs?: Song[];
    
    // Actions
    handlePlaySong: (song: Song, openPlayer?: boolean, context?: Song[]) => void;
    onNavigatePlaylist?: (id: string) => void;
    onPlayAlbum?: AlbumNavigate;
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
    const player = usePlayerShell();
    const [background] = usePlayerBackground();
  const playerReader = usePlayerReader();
    const { showToast } = useToast();
    const core = useWebUpgrade();
    const [isPlayerOpen, setIsPlayerOpen] = useState(false);
    const [activePresetMinutes, setActivePresetMinutes] = useState<number | null>(null);
    const manualCancelSleepTimerRef = useRef(false);
    const prevSleepTimerRef = useRef(player.sleepTimer ?? OFF_SLEEP_TIMER_STATE);
    const prevIsPlayingRef = useRef(player.isPlaying);
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [showAddSource, setShowAddSource] = useState(false);
    const [cloudSearchQuery, setCloudSearchQuery] = useState('');
    const [showUploadDestinationModal, setShowUploadDestinationModal] = useState(false);

    // Web Upgrade Mobile Overlays & Account State
    const [currentUser, setCurrentUser] = useState<{ nickname: string; role?: string; roles?: string[]; avatarUrl?: string | null } | null>(null);
    const [profileOverride, setProfileOverride] = useState<Partial<UserProfile> | null>(null);
    const [isExternalSourcesOpen, setIsExternalSourcesOpen] = useState(false);
    const [isProfileEditOpen, setIsProfileEditOpen] = useState(false);
    const [isTransferTasksOpen, setIsTransferTasksOpen] = useState(false);
    const [transferDraftItem, setTransferDraftItem] = useState<TransferItem | null>(null);
    const [isBatchScrapeOpen, setIsBatchScrapeOpen] = useState(false);
    const [isCommentsOpen, setIsCommentsOpen] = useState(false);
    const [isLyricsSearchOpen, setIsLyricsSearchOpen] = useState(false);
    const [metadataEditSong, setMetadataEditSong] = useState<Song | null>(null);
    const commentsCloseTopRef = useRef<(() => boolean) | null>(null);
    const playerCloseTopRef = useRef<(() => boolean) | null>(null);
    const overlayHistoryPushedRef = useRef(false);

    const isAdmin = isAdminUser(currentUser?.role, currentUser?.roles);
    const kugouStatusQuery = useKugouStatus(props.profileData.session.status === 'ready');
    const kugouBound = canShowOnlineSearch(kugouStatusQuery.data);
    const lyricsSearch = useLyricsSearch(player.currentSong, isLyricsSearchOpen && kugouBound, isAdmin);
    const songLyrics = useSongLyrics(isLyricsSearchOpen && isAdmin ? player.currentSong : null);
    const previewLyrics = lyricsSearch.preview;
    const canTransfer = canTransferFromStatus(kugouStatusQuery.data);
    const transferTasksOverview = useKugouTransferTasks(canTransfer && (props.currentView === View.PROFILE || props.currentView === View.LOCAL_DOWNLOADS));
    const activeTransferCount = (transferTasksOverview.data?.list ?? []).filter(t => t.status !== 'completed' && t.status !== 'failed').length;

    // Reset account-bound sheets on account switch/logout
    useEffect(() => {
        setProfileOverride(null);
        setIsExternalSourcesOpen(false);
        setIsProfileEditOpen(false);
        setIsTransferTasksOpen(false);
        setTransferDraftItem(null);
        setIsBatchScrapeOpen(false);
        setIsCommentsOpen(false);
        setIsLyricsSearchOpen(false);
        setMetadataEditSong(null);
        if (props.profileData.session.status !== 'ready') {
            setCurrentUser(null);
            return;
        }
        let active = true;
        apiClient.getMe()
            .then(res => {
                if (!active || !res?.user) return;
                setCurrentUser({
                    nickname: res.user.nickname || res.user.username || '音乐爱好者',
                    role: res.user.role,
                    roles: (res.user as any).roles,
                    avatarUrl: (res.user as any).avatarUrl ?? null,
                });
            })
            .catch(() => { /* Handled by MobileProfile */ });
        return () => { active = false; };
    }, [props.profileData.session.generation, props.profileData.session.status]);

    // Refresh kugou status when returning from background
    useEffect(() => {
        const handleVisibility = () => {
            if (!document.hidden && props.profileData.session.status === 'ready') {
                void kugouStatusQuery.refresh();
            }
        };
        document.addEventListener('visibilitychange', handleVisibility);
        return () => document.removeEventListener('visibilitychange', handleVisibility);
    }, [props.profileData.session.status, kugouStatusQuery.refresh]);

    // Top-down browser back (popstate) arbitration across mobile overlays
    const hasAnyOverlay =
        isCommentsOpen ||
        isLyricsSearchOpen ||
        Boolean(metadataEditSong) ||
        Boolean(transferDraftItem) ||
        isTransferTasksOpen ||
        isBatchScrapeOpen ||
        isExternalSourcesOpen ||
        isProfileEditOpen ||
        isPlayerOpen ||
        isSearchOpen;

    useEffect(() => {
        if (typeof window === 'undefined' || !window.history) return;
        if (hasAnyOverlay && !overlayHistoryPushedRef.current) {
            try {
                window.history.pushState({ ...(window.history.state || {}), __museMobileOverlay: true }, '');
                overlayHistoryPushedRef.current = true;
            } catch { /* ignore history restrictions */ }
        } else if (!hasAnyOverlay && overlayHistoryPushedRef.current) {
            overlayHistoryPushedRef.current = false;
        }
    }, [hasAnyOverlay]);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const onPopState = () => {
            if (!overlayHistoryPushedRef.current) return;
            let consumed = false;
            if (isCommentsOpen) {
                if (!commentsCloseTopRef.current?.()) setIsCommentsOpen(false);
                consumed = true;
            } else if (isLyricsSearchOpen) {
                lyricsSearch.clear();
                setIsLyricsSearchOpen(false);
                consumed = true;
            } else if (metadataEditSong) {
                setMetadataEditSong(null);
                consumed = true;
            } else if (transferDraftItem) {
                setTransferDraftItem(null);
                consumed = true;
            } else if (isTransferTasksOpen) {
                setIsTransferTasksOpen(false);
                consumed = true;
            } else if (isBatchScrapeOpen) {
                setIsBatchScrapeOpen(false);
                consumed = true;
            } else if (isExternalSourcesOpen) {
                setIsExternalSourcesOpen(false);
                consumed = true;
            } else if (isProfileEditOpen) {
                setIsProfileEditOpen(false);
                consumed = true;
            } else if (isPlayerOpen) {
                if (!playerCloseTopRef.current?.()) setIsPlayerOpen(false);
                consumed = true;
            } else if (isSearchOpen) {
                setIsSearchOpen(false);
                consumed = true;
            }
            overlayHistoryPushedRef.current = false;
            if (consumed) {
                // Re-arm if lower layers remain open on next tick
                const remaining =
                    (isCommentsOpen && Boolean(commentsCloseTopRef.current)) ||
                    (isPlayerOpen && (isCommentsOpen || isLyricsSearchOpen || Boolean(metadataEditSong) || Boolean(transferDraftItem)));
                if (remaining) {
                    try {
                        window.history.pushState({ ...(window.history.state || {}), __museMobileOverlay: true }, '');
                        overlayHistoryPushedRef.current = true;
                    } catch { /* ignore */ }
                }
            }
        };
        window.addEventListener('popstate', onPopState);
        return () => window.removeEventListener('popstate', onPopState);
    }, [
        isCommentsOpen,
        isLyricsSearchOpen,
        metadataEditSong,
        transferDraftItem,
        isTransferTasksOpen,
        isBatchScrapeOpen,
        isExternalSourcesOpen,
        isProfileEditOpen,
        isPlayerOpen,
        isSearchOpen,
        lyricsSearch,
    ]);
    
    // Library Tab State (Persisted for navigation)
    const [libraryTab, setLibraryTab] = useState<'playlists' | 'albums' | 'artists'>('playlists');

    // Scan State
    const [isScanning, setIsScanning] = useState(false);
    const [scanProgress, setScanProgress] = useState({ count: 0, current: '', sourceId: '' });
    const pollTimerRef = useRef<any>(null);

    // Cloud State
    const filteredWebDavSongs = useMemo(() => props.activeCloudSource === 'webdav'
        ? filterCloudRows(props.webDavLibrary.songs, cloudSearchQuery)
        : props.webDavLibrary.songs, [props.activeCloudSource, props.webDavLibrary.songs, cloudSearchQuery]);
    const backend = useBackend(props.activeCloudSource === 'backend' ? cloudSearchQuery : '');
    const { sources: storageSources, refresh: refreshSources, removeSource, loading: sourcesLoading } = useStorageSources();
    
    // Dynamic Greeting
    const greeting = useMemo(() => {
        const hour = new Date().getHours();
        if (hour < 5) return "夜深了，注意休息哦";
        if (hour < 12) return "早上好";
        if (hour < 18) return "下午好";
        return "晚上好";
    }, []);

    // --- Sleep Timer Sync & Expiration Toast ---
    useEffect(() => {
        const nextTimer = player.sleepTimer ?? OFF_SLEEP_TIMER_STATE;
        if (nextTimer.mode !== 'countdown') {
            setActivePresetMinutes(null);
        }
        const expiredEvent = detectSleepTimerExpiration(prevSleepTimerRef.current, nextTimer, {
            wasPlaying: prevIsPlayingRef.current,
            manualCancel: manualCancelSleepTimerRef.current,
            hasCurrentSong: Boolean(player.currentSong),
        });
        if (expiredEvent) {
            showToast(getSleepTimerToastMessage(expiredEvent), 'info');
        }
        if (nextTimer.mode === 'off') {
            manualCancelSleepTimerRef.current = false;
        }
        prevSleepTimerRef.current = nextTimer;
        prevIsPlayingRef.current = player.isPlaying;
    }, [player.sleepTimer, player.isPlaying, player.currentSong, showToast]);

    const handleStartSleepTimer = (minutes: number): boolean => {
        const currentTimer = player.sleepTimer ?? OFF_SLEEP_TIMER_STATE;
        const wasActive = currentTimer.mode !== 'off';
        const ok = player.startSleepTimer(minutes);
        if (ok) {
            manualCancelSleepTimerRef.current = false;
            setActivePresetMinutes(isSleepTimerPreset(minutes) ? minutes : null);
            showToast(getSleepTimerToastMessage(wasActive ? 'reset_minutes' : 'set_minutes', minutes), 'info');
        }
        return ok;
    };

    const handleStopAfterCurrentTrack = () => {
        const currentTimer = player.sleepTimer ?? OFF_SLEEP_TIMER_STATE;
        const wasActive = currentTimer.mode !== 'off';
        manualCancelSleepTimerRef.current = false;
        player.stopAfterCurrentTrack();
        setActivePresetMinutes(null);
        showToast(getSleepTimerToastMessage(wasActive ? 'reset_end_of_track' : 'set_end_of_track'), 'info');
    };

    const handleCancelSleepTimer = () => {
        manualCancelSleepTimerRef.current = true;
        player.cancelSleepTimer();
        setActivePresetMinutes(null);
        showToast(getSleepTimerToastMessage('cancelled'), 'info');
    };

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
            case 'ftp': return 'bg-blue-50 text-blue-500';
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
            setCloudSearchQuery('');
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
                        albums={(props.albums || []).map(album => ({ ...album, id: collectionIdentity(album) }))}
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
                                <div className="flex items-center gap-2">
                                    {isAdmin && kugouBound && (
                                        <button
                                            type="button"
                                            data-testid="mobile-cloud-batch-scrape-btn"
                                            onClick={() => setIsBatchScrapeOpen(true)}
                                            className="min-h-11 px-3.5 bg-blue-600 text-white rounded-full text-xs font-bold shadow-sm active:scale-95 transition-all"
                                        >
                                            批量刮削
                                        </button>
                                    )}
                                    <button
                                        onClick={() => setShowAddSource(true)}
                                        className="min-w-11 min-h-11 flex items-center justify-center bg-white border border-slate-100 rounded-full text-slate-600 shadow-sm hover:bg-slate-50 active:scale-95 transition-all"
                                    >
                                        <Plus size={20} />
                                    </button>
                                </div>
                            </div>

                            <div className="space-y-3">
                                {/* Sources List */}
                                {storageSources.map(source => {
                                    const isScanningThis = isScanning && scanProgress.sourceId === source.id;
                                    
                                    return (
                                        <div 
                                            key={source.id}
                                            onClick={() => {
                                                setCloudSearchQuery('');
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
                                    onClick={() => {
                                        setCloudSearchQuery('');
                                        props.setActiveCloudSource('webdav');
                                    }}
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
                    filesToShow = filteredWebDavSongs;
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
                        onNavigate={() => setCloudSearchQuery('')}
                        onBack={() => {
                            setCloudSearchQuery('');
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
                        loadError={props.activeCloudSource === 'backend' && !!backend.error}
                        onContextMenu={(e, s) => props.handleContextMenu(e, s, filesToShow.filter(f => f.type !== 'directory' && (f.url || f.id)))}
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
                        onExitSource={() => {
                            setCloudSearchQuery('');
                            props.setActiveCloudSource(null);
                        }}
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
                if (props.profileData.collections.playlists.status !== 'ready') return <AccountCollectionStatus state={props.profileData.collections.playlists} onRetry={() => { void (props.profileData.session.status === 'ready' ? props.profileData.refresh() : props.profileData.retryIdentity()); }} />;
                return (
                    <MobileLibrary 
                        playlists={props.playlists}
                        albums={(props.albums || []).map(album => ({ ...album, id: collectionIdentity(album) }))}
                        currentTab={libraryTab}
                        onTabChange={setLibraryTab}
                        onNavigatePlaylist={(id) => {
                            setLibraryTab('playlists');
                            if (props.onNavigatePlaylist) props.onNavigatePlaylist(id);
                        }}
                        onNavigateAlbum={(id) => {
                            setLibraryTab('albums');
                            if (props.onPlayAlbum) props.onPlayAlbum(id, props.albums?.find(album => collectionIdentity(album) === id));
                        }}
                        onCreatePlaylist={props.onCreatePlaylist}
                        onSearchClick={() => setIsSearchOpen(true)}
                    />
                );
            case View.PROFILE:
                return (
                    <MobileProfile
                        profileData={props.profileData}
                        onProfileCollection={props.onProfileCollection}
                        onNavigateDownloads={() => props.onNavigate(View.LOCAL_DOWNLOADS)}
                        onNavigateHistory={() => props.onNavigate(View.RECENTLY_PLAYED)}
                        onNavigateFavorites={() => props.onNavigate(View.FAVORITES)}
                        profileOverride={profileOverride}
                        onOpenProfileEdit={() => setIsProfileEditOpen(true)}
                        onOpenExternalSources={() => setIsExternalSourcesOpen(true)}
                        externalSourceStatus={{
                            bound: kugouBound,
                            online: Boolean(kugouStatusQuery.data?.online),
                            label: !kugouBound ? '未绑定' : kugouStatusQuery.data?.online ? '在线' : '离线',
                        }}
                        canTransfer={canTransfer}
                        activeTransferCount={activeTransferCount}
                        onOpenTransfers={() => setIsTransferTasksOpen(true)}
                        onUserLoaded={(u) => {
                            if (u) {
                                setCurrentUser({
                                    nickname: u.nickname,
                                    role: u.role,
                                    roles: u.roles,
                                    avatarUrl: u.avatarUrl,
                                });
                            }
                        }}
                    />
                );
            case View.LOCAL_DOWNLOADS:
                return (
                    <div className="h-full pb-20 flex flex-col">
                        {canTransfer && (
                            <div className="px-4 pt-4 pb-2 flex items-center justify-between bg-[#f8fafc] shrink-0">
                                <span className="text-xs font-bold text-slate-500">云端转存</span>
                                <button
                                    type="button"
                                    data-testid="mobile-downloads-open-transfers-btn"
                                    onClick={() => setIsTransferTasksOpen(true)}
                                    className="min-h-10 px-3.5 rounded-full bg-blue-600 text-white text-xs font-bold"
                                >
                                    查看云端转存{activeTransferCount > 0 ? ` (${activeTransferCount})` : ''}
                                </button>
                            </div>
                        )}
                        <div className="flex-1 min-h-0">
                            <LocalDownloads key={props.downloadEntry.sequence} initialTab={props.downloadEntry.tab} confirmedState={props.downloads.confirmedDownloads} onRetryDownloads={props.downloads.refresh}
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
                            onOpenTransfers={() => setIsTransferTasksOpen(true)}
                        />
                    </div>
                );
            case View.RECENTLY_PLAYED:
            case View.FAVORITES: {
                const kind = props.currentView === View.FAVORITES ? 'favorites' : 'history';
                return <ProfileSongCollection onPlayNext={player.handlePlayNext} currentSongId={player.currentSong?.id || null} isPlaying={player.isPlaying} onRetry={() => { void (props.profileData.session.status === 'ready' ? props.profileData.refresh() : props.profileData.retryIdentity()); }} kind={kind} state={props.profileData.collections[kind]} manager={props.profileData.lists[kind]} songs={props.sortedSongs} onPlay={props.handlePlaySong} onContextMenu={props.handleContextMenu} onToggleLike={props.handleToggleLike} onBack={() => props.onNavigate(View.PLAYLISTS)} currentSort={props.sortType} sortDirection={props.sortDirection} onSort={props.toggleSort} />;
            }
            default:
                if (props.currentView === View.PLAYLIST_DETAIL || props.currentView === View.FRESH_ARRIVALS) {
                    
                    let displayPlaylist: any = null;
                    const songsToRender = props.sortedSongs || [];

                    if (props.currentView === View.FRESH_ARRIVALS) {
                        displayPlaylist = { 
                            id: 'fresh', 
                            name: '最新上架', 
                            description: '最新片段',
                            trackCount: songsToRender.length, 
                            songs: songsToRender 
                        };
                    } else if (props.activeAlbum) {
                        displayPlaylist = {
                            id: collectionIdentity(props.activeAlbum.info),
                            name: props.activeAlbum.info.title || '未知专辑',
                            description: `${props.activeAlbum.info.artist} • ${props.activeAlbum.info.songCount} 首歌曲`,
                            coverUrl: props.activeAlbum.info.coverUrl, coverCandidates: props.activeAlbum.info.coverCandidates,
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
                                onEdit={!props.activeAlbum && props.playlists.some(p => p.id === displayPlaylist.id) ? props.onEditPlaylist : undefined}
                                songs={songsToRender} 
                                currentSongId={player.currentSong?.id || null}
                                isPlaying={player.isPlaying}
                                onPlay={(s, o) => props.handlePlaySong(s, o, songsToRender)}
                                onContextMenu={(e, s) => props.handleContextMenu(e, s, songsToRender)}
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
                sleepTimer={player.sleepTimer}
                bufferState={player.bufferState}
                previewDetails={player.previewDetails}
            />

            <MobileLyricsEditor />
            <MobileExternalSourcesSheet
                isOpen={isExternalSourcesOpen}
                onClose={() => setIsExternalSourcesOpen(false)}
                onToast={showToast}
            />
            <MobileProfileEditSheet
                isOpen={isProfileEditOpen}
                initialNickname={profileOverride?.nickname || currentUser?.nickname || ''}
                initialAvatarUrl={profileOverride?.avatarUrl ?? currentUser?.avatarUrl ?? null}
                onClose={() => setIsProfileEditOpen(false)}
                onUpdated={(updated) => {
                    setProfileOverride(updated);
                    setCurrentUser(prev => ({
                        ...(prev || {}),
                        nickname: updated.nickname,
                        role: updated.role,
                        roles: updated.roles,
                        avatarUrl: updated.avatarUrl,
                    }));
                }}
                onToast={showToast}
            />
            <MobileTransferTasksSheet
                isOpen={isTransferTasksOpen}
                onClose={() => setIsTransferTasksOpen(false)}
                onPlayTransferred={(song) => {
                    props.handlePlaySong(song, true, [song]);
                    backend.refresh();
                }}
                onQueueTransferred={(song) => {
                    player.handleAddToQueue([song]);
                }}
                onRetryTask={(item) => {
                    setIsTransferTasksOpen(false);
                    setTransferDraftItem(item);
                }}
                onToast={showToast}
            />
            <MobileTransferSheet
                isOpen={Boolean(transferDraftItem)}
                item={transferDraftItem}
                onClose={() => setTransferDraftItem(null)}
                onViewTasks={() => setIsTransferTasksOpen(true)}
                onToast={showToast}
            />
            <MobileBatchScrapeSheet
                isOpen={isBatchScrapeOpen}
                onClose={() => setIsBatchScrapeOpen(false)}
                onBatchFinished={() => backend.refresh()}
                onToast={showToast}
            />
            <MobileCommentsSheet
                isOpen={isCommentsOpen && kugouBound && Boolean(player.currentSong)}
                song={player.currentSong}
                closeTopRef={commentsCloseTopRef}
                onClose={() => setIsCommentsOpen(false)}
            />
            {player.currentSong && (
                <MobileLyricsSearchSheet
                    isOpen={isLyricsSearchOpen && kugouBound}
                    search={lyricsSearch}
                    hasManualLyrics={lyricsSearch.manual ?? songLyrics.data?.source?.toLowerCase() === 'manual'}
                    onClose={() => {
                        lyricsSearch.clear();
                        setIsLyricsSearchOpen(false);
                    }}
                    onToast={showToast}
                />
            )}
            {metadataEditSong && (
                <MobileSongMetadataSheet
                    key={`${core.session.generation}:${metadataEditSong.song_id || metadataEditSong.id}`}
                    song={metadataEditSong}
                    canScrape={isAdmin && kugouBound}
                    onClose={() => setMetadataEditSong(null)}
                    onToast={showToast}
                />
            )}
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
                    playMode={player.playMode}
                    onToggleMode={player.togglePlayMode}
                    onToggleLike={(s) => props.handleToggleLike && props.handleToggleLike(s)}
                    onClose={() => {
                        setIsCommentsOpen(false);
                        setIsLyricsSearchOpen(false);
                        setIsPlayerOpen(false);
                    }}
                    bgMode={background}
                    onContextMenu={(e, s) => props.handleContextMenu(e, s, undefined, 'dark')} 
                    onPlay={(s) => props.handlePlaySong(s, false, playerReader.playQueue)}
                    onPlayNext={(s) => {
                        player.handlePlayNext(s);
                        showToast("下一首播放", "play_next");
                    }} 
                    onRemoveFromQueue={player.handleRemoveFromQueue}
                    onClearQueue={player.handleClearQueue}
                    sleepTimer={player.sleepTimer}
                    activePresetMinutes={activePresetMinutes}
                    onStartSleepTimer={handleStartSleepTimer}
                    onStopAfterCurrentTrack={handleStopAfterCurrentTrack}
                    onCancelSleepTimer={handleCancelSleepTimer}
                    kugouBound={kugouBound}
                    canTransfer={canTransfer}
                    canEditMetadata={isAdmin}
                    hasExternalOverlay={isCommentsOpen || isLyricsSearchOpen || Boolean(metadataEditSong) || Boolean(transferDraftItem)}
                    isLyricsSearchOpen={isLyricsSearchOpen}
                    previewLyrics={previewLyrics}
                    onOpenComments={() => {
                        setIsLyricsSearchOpen(false);
                        setIsCommentsOpen(true);
                    }}
                    onOpenTransfer={() => {
                        const item = player.currentSong ? buildTransferItemFromSong(player.currentSong) : null;
                        if (item) setTransferDraftItem(item);
                    }}
                    onOpenMetadata={() => {
                        if (player.currentSong) setMetadataEditSong(player.currentSong);
                    }}
                    onOpenLyricsSearch={() => {
                        setIsCommentsOpen(false);
                        setIsLyricsSearchOpen(v => !v);
                    }}
                    onClearPreviewLyrics={lyricsSearch.clear}
                    closeTopRef={playerCloseTopRef}
                    onRetryPlayback={() => {
                        if (player.currentSong) props.handlePlaySong(player.currentSong, false, playerReader.playQueue);
                    }}
                />
            )}
            </AnimatePresence>
        </div>
    );
};
