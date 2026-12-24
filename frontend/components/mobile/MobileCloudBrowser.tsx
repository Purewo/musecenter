
import React, { useRef, useCallback, useState, useEffect } from 'react';
import { 
    ChevronRight, FolderOpen, FileAudio, MoreHorizontal, ArrowLeft, Cloud, 
    Search, ChevronLeft, ScanSearch, Loader2, Play, Pause, Heart,
    UploadCloud, RefreshCw, X, HardDrive, Clock, ListOrdered
} from 'lucide-react';
import { Song, BackendFile } from '../../types';
import { formatSize } from '../../utils/formatters';
import { LazyImage } from '../common/LazyImage';
import { useVirtualList } from '../../hooks/useVirtualList';
import { SortMenu } from '../SortMenu';
import { SortType, SortDirection } from '../../hooks/useSongSort';

// --- Types ---
interface MobileCloudBrowserProps {
    activeSource: 'backend' | 'webdav';
    files: (Song | BackendFile)[];
    songsMap: Map<string, Song>;
    currentPath: string;
    onNavigate: (path: string) => void;
    onPlay: (song: Song, openPlayer?: boolean, context?: Song[]) => void;
    onBack: () => void;
    onExitSource?: () => void; 
    onRefresh: () => void;
    onUpload: () => void;
    onScan: () => void;
    isScanning: boolean;
    scanProgress: { count: number };
    isRefreshing: boolean;
    isLoading: boolean;
    hasMore: boolean;
    loadError?: boolean;
    isLoadingMore: boolean;
    onLoadMore: () => void;
    onContextMenu?: (e: React.MouseEvent, song: Song, context?: Song[]) => void;
    currentSongId: string | null;
    isPlaying: boolean;
    onSort: (type: SortType) => void;
    currentSort: SortType;
    sortDirection: SortDirection;
    searchQuery: string;
    setSearchQuery: (val: string) => void;
    onToggleLike?: (song: Song) => void;
    favoriteSet?: Set<string>;
    showToast?: (msg: string, type?: any) => void;
    sourceName?: string;
}

// Constants for Virtual List (Card Style)
const ITEM_SIZE = 80;   // Height allocated per item in virtual list (includes gap)
const CARD_HEIGHT = 72; // Actual visual height of the card

const Breadcrumb = ({ path, onNavigate }: { path: string, onNavigate: (p: string) => void }) => {
    const cleanPath = path.startsWith('/') ? path.substring(1) : path;
    const parts = cleanPath.split('/').filter(Boolean);

    if (parts.length === 0) return (
        <div className="px-1 text-sm font-bold text-slate-400">根目录</div>
    );

    return (
        <div className="flex items-center gap-1 text-xs font-medium text-slate-500 bg-slate-100/50 px-3 py-1.5 rounded-lg border border-slate-200/50 max-w-full overflow-x-auto hide-scrollbar whitespace-nowrap">
            <span 
                onClick={() => onNavigate('/')}
                className="hover:text-blue-600 cursor-pointer"
            >
                主页
            </span>
            {parts.map((part, index) => {
                const segmentPath = '/' + parts.slice(0, index + 1).join('/');
                const isLast = index === parts.length - 1;
                return (
                    <React.Fragment key={index}>
                        <ChevronRight size={10} className="text-slate-300 shrink-0" />
                        <span 
                            onClick={() => !isLast && onNavigate(segmentPath)}
                            className={`px-1 rounded transition-colors truncate max-w-[100px] ${isLast ? 'text-slate-800 font-bold' : 'cursor-pointer hover:text-blue-600'}`}
                        >
                            {part}
                        </span>
                    </React.Fragment>
                );
            })}
        </div>
    );
};

// --- Extracted Row Component ---
const CloudFileRow = ({ 
    item, 
    index, 
    activeSource, 
    songsMap, 
    metaDisplay, 
    currentSongId, 
    isPlaying, 
    onNavigate, 
    onPlayWrapper, 
    onContextMenu, 
    onToggleLike, 
    favoriteSet,
    showIndex
}: any) => {
    const [isHovered, setIsHovered] = useState(false);

    const itemAny = item as any;
    const isFolder = itemAny.type === 'directory';
    const isFile = !isFolder;
    
    const songMatch = isFile 
        ? (activeSource === 'backend' ? songsMap.get(String(item.id)) : item as Song) 
        : null;
        
    const itemName = itemAny.name || (item as Song).title;
    const title = songMatch?.title || itemName;
    const artist = songMatch?.artist || (isFolder ? '-' : '未知歌手');
    const cover = songMatch?.coverUrl || itemAny.coverUrl;
    
    const isActive = songMatch && currentSongId === songMatch.id;
    const displayIndex = (index + 1).toString().padStart(2, '0');

    let isFavoriteDisplay = songMatch?.isFavorite || false;
    if (songMatch && favoriteSet) {
        if (songMatch.song_id && favoriteSet.has(songMatch.song_id.toString())) {
            isFavoriteDisplay = true;
        } else {
            const key = (songMatch.sourceId && songMatch.path) ? `${songMatch.sourceId}:${songMatch.path}` : songMatch.url;
            if (key && favoriteSet && favoriteSet.has(key || '')) isFavoriteDisplay = true;
        }
    }

    const renderLeftIcon = () => {
        if (isFolder) return <FolderOpen size={20} className="text-amber-400 fill-amber-100" />;
        
        if (isActive && isPlaying) {
            return (
                <div className="flex items-end gap-[3px] h-4">
                    <div className="w-[3px] bg-blue-500 animate-[bounce_1s_infinite] h-2 rounded-full"></div>
                    <div className="w-[3px] bg-blue-500 animate-[bounce_1.2s_infinite] h-3 rounded-full"></div>
                    <div className="w-[3px] bg-blue-500 animate-[bounce_0.8s_infinite] h-1.5 rounded-full"></div>
                </div>
            );
        }
        return <span className="font-mono opacity-40 text-sm font-bold">{displayIndex}</span>;
    };

    // Conditional visibility for the left column (Index/Icon)
    const showLeftColumn = showIndex || isFolder;

    return (
        <div 
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            onClick={() => isFolder ? onNavigate(itemName) : (songMatch && onPlayWrapper(songMatch))}
            onContextMenu={(e) => isFile && songMatch && onContextMenu && onContextMenu(e, songMatch)} 
            className={`
                group flex items-center gap-3 pr-5 rounded-2xl border transition-all duration-300 w-full cursor-default relative
                ${showLeftColumn ? 'pl-4' : 'pl-3'} 
                ${isActive 
                    ? 'bg-blue-50/80 border-blue-200 shadow-sm z-10' 
                    : 'bg-white border-transparent active:scale-[0.98] border-b-slate-50'
                }
            `}
            style={{ 
                height: CARD_HEIGHT, 
            }} 
        >
            {/* 1. Index / Icon */}
            {showLeftColumn && (
                <div className="w-8 shrink-0 flex justify-center items-center text-slate-400 relative h-full">
                    <div className={`absolute inset-0 flex items-center justify-center transition-opacity duration-200 ${!isFolder && isHovered ? 'opacity-0' : 'opacity-100'}`}>
                        {renderLeftIcon()}
                    </div>
                    {!isFolder && (
                        <div className={`absolute inset-0 flex items-center justify-center transition-opacity duration-200 ${isHovered ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
                            <button 
                                onClick={(e) => { e.stopPropagation(); songMatch && onPlayWrapper(songMatch); }} 
                                className={`p-1.5 rounded-full hover:bg-slate-100 transition-colors ${isActive ? 'text-blue-600' : 'text-slate-500 hover:text-blue-600'}`}
                            >
                                {isActive && isPlaying ? <Pause size={16} className="fill-current" /> : <Play size={16} className="fill-current" />}
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* 2. Cover */}
            {!isFolder ? (
                <div 
                    className="relative w-10 h-10 shrink-0 rounded-lg bg-slate-200 overflow-hidden shadow-sm border border-slate-100"
                >
                    <LazyImage src={cover} className="w-full h-full object-cover" />
                </div>
            ) : null}
            
            {/* 3. Title & Artist */}
            <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5">
                <div className="flex items-center gap-2">
                    <span className={`text-sm font-bold truncate leading-tight ${isActive ? 'text-blue-600' : 'text-slate-800'}`}>
                        {title}
                    </span>
                    {songMatch?.isVip && (<span className="text-[9px] px-1.5 py-0.5 bg-orange-50 text-orange-600 border border-orange-100 rounded-md font-bold leading-none shrink-0">VIP</span>)}
                    {songMatch?.quality && (<span className="text-[9px] px-1.5 py-0.5 bg-blue-50 text-blue-600 border border-blue-100 rounded-md font-bold leading-none shrink-0 hidden sm:inline-block">{songMatch.quality}</span>)}
                </div>
                {!isFolder && (<div className={`text-xs truncate ${isActive ? 'text-blue-500' : 'text-slate-400'}`}>{artist}</div>)}
            </div>

            {/* 4. Actions (Heart & More Only) */}
            <div className={`flex items-center justify-end gap-1 shrink-0`}>
                {!isFolder && (
                    <>
                        <button 
                            className={`p-2 rounded-full transition-colors ${isFavoriteDisplay ? 'text-red-500' : 'text-slate-300 active:text-red-500'}`} 
                            onClick={(e) => {
                                e.stopPropagation();
                                if (songMatch && onToggleLike) onToggleLike(songMatch);
                            }}
                        >
                            <Heart size={18} className={isFavoriteDisplay ? "fill-current" : ""} />
                        </button>
                        <button 
                            className="p-2 text-slate-300 active:text-slate-600 rounded-full transition-colors" 
                            onClick={(e) => { 
                                e.stopPropagation(); 
                                songMatch && onContextMenu && onContextMenu(e, songMatch); 
                            }}
                        >
                            <MoreHorizontal size={18} />
                        </button>
                    </>
                )}
                {isFolder && (<ChevronRight size={18} className="text-slate-300" />)}
            </div>
        </div>
    );
};

export const MobileCloudBrowser: React.FC<MobileCloudBrowserProps> = ({
    activeSource,
    files,
    songsMap,
    currentPath,
    onNavigate,
    onPlay,
    onBack,
    onExitSource,
    onRefresh,
    onUpload,
    onScan,
    isScanning,
    scanProgress,
    isRefreshing,
    isLoading,
    hasMore,
    loadError,
    isLoadingMore,
    onLoadMore,
    onContextMenu,
    currentSongId,
    isPlaying,
    onSort,
    currentSort,
    sortDirection,
    searchQuery,
    setSearchQuery,
    onToggleLike,
    favoriteSet,
    showToast,
    sourceName
}) => {
    const [isSearchActive, setIsSearchActive] = useState(false);
    const [metaDisplay, setMetaDisplay] = useState<'size' | 'duration'>('size');
    const [showIndex, setShowIndex] = useState(false); // Default: Hide Index
    const containerRef = useRef<HTMLDivElement>(null);

    // Virtualization
    const { virtualItems, totalHeight, translateY, isNearEnd } = useVirtualList(files, containerRef, {
        itemHeight: ITEM_SIZE,
        overscan: 6,
        resetKey: searchQuery.trim()
    });

    useEffect(() => {
        if ((isNearEnd || files.length === 0) && hasMore && !isLoadingMore) {
            onLoadMore && onLoadMore();
        }
    }, [isNearEnd, files.length, hasMore, isLoadingMore, onLoadMore]);

    const handlePlayWrapper = (song: Song, openPlayer = false) => {
        const context = activeSource === 'backend' 
            ? files.map((f: any) => songsMap.get(String(f.id))).filter(Boolean) as Song[] 
            : files as Song[];
        
        onPlay(song, openPlayer, context);
    };

    const handlePlayAll = () => {
        const context = activeSource === 'backend' 
            ? files.map((f: any) => songsMap.get(String(f.id))).filter(Boolean) as Song[] 
            : files as Song[];
        
        if (context.length > 0) {
            onPlay(context[0], true, context);
        } else {
            if (showToast) showToast("没有可播放的歌曲", "info");
        }
    };

    return (
        <div className="flex flex-col h-full bg-[#f8fafc] select-none animate-in fade-in slide-in-from-right-4 duration-300">
            
            {/* Header: Title & Upload */}
            <div className="px-5 pt-6 pb-2 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                    <button 
                        onClick={onBack} 
                        className="w-10 h-10 flex items-center justify-center bg-white rounded-full shadow-sm border border-slate-100 text-slate-600 active:scale-90 transition-transform"
                    >
                        <ChevronLeft size={22} />
                    </button>
                    <h1 className="text-2xl font-black text-slate-800 tracking-tight">
                        {sourceName || (activeSource === 'backend' ? '云存储' : '旧版直连')}
                    </h1>
                </div>
                <button 
                    onClick={onUpload} 
                    className="w-10 h-10 flex items-center justify-center bg-white text-emerald-600 rounded-full active:scale-90 transition-transform border border-slate-100 shadow-sm hover:shadow-md hover:text-emerald-700"
                    title="上传文件"
                >
                    <UploadCloud size={20} />
                </button>
            </div>

            {/* Breadcrumb Area */}
            <div className="px-6 mb-2 shrink-0">
                <Breadcrumb 
                    path={activeSource === 'backend' ? currentPath : '/music/'} 
                    onNavigate={(path) => {
                        if (activeSource === 'backend') {
                            if (showToast) showToast(`导航至 ${path}`, 'info');
                        } else {
                            if (showToast) showToast(`文件夹: ${path}`, 'info');
                        }
                    }} 
                />
            </div>

            {/* Toolbar */}
            <div className="px-5 py-3 flex items-center justify-between relative z-10 shrink-0 gap-3">
                <div className="flex-1">
                    <button 
                        onClick={handlePlayAll} 
                        className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl text-sm font-bold shadow-lg shadow-blue-200 active:scale-[0.98] transition-all"
                    >
                        <Play size={16} className="fill-current" /> 播放全部
                    </button>
                </div>
                
                <div className="flex items-center gap-2">
                    {isSearchActive ? (
                        <div className="absolute left-4 right-4 bg-white rounded-xl shadow-lg border border-slate-100 flex items-center px-3 py-2 animate-in fade-in zoom-in-95 duration-200 z-20">
                            <Search size={16} className="text-slate-400 mr-2 shrink-0" />
                            <input 
                                autoFocus 
                                className="bg-transparent border-none outline-none text-sm w-full text-slate-700 placeholder:text-slate-400" 
                                placeholder="搜索文件..." 
                                value={searchQuery} 
                                onChange={e => setSearchQuery(e.target.value)} 
                            />
                            <button onClick={() => { setSearchQuery(''); setIsSearchActive(false); }} className="ml-2 p-1 rounded-full bg-slate-100 text-slate-500">
                                <X size={14} />
                            </button>
                        </div>
                    ) : (
                        <>
                            <button onClick={onRefresh} className="w-10 h-10 flex items-center justify-center bg-white border border-slate-200 rounded-xl text-slate-500 shadow-sm active:bg-slate-50">
                                <RefreshCw size={18} className={isRefreshing ? "animate-spin" : ""} />
                            </button>
                            
                            <button 
                                onClick={() => setShowIndex(!showIndex)}
                                className={`w-10 h-10 flex items-center justify-center bg-white border border-slate-200 rounded-xl shadow-sm active:bg-slate-50 transition-colors ${showIndex ? 'text-blue-600 bg-blue-50 border-blue-200' : 'text-slate-500'}`}
                                title="切换序号显示"
                            >
                                <ListOrdered size={18} />
                            </button>

                            <button onClick={() => setIsSearchActive(true)} className="w-10 h-10 flex items-center justify-center bg-white border border-slate-200 rounded-xl text-slate-500 shadow-sm active:bg-slate-50">
                                <Search size={18} />
                            </button>
                            
                            <div className="w-10 h-10 flex items-center justify-center bg-white border border-slate-200 rounded-xl shadow-sm active:bg-slate-50">
                                <SortMenu 
                                    currentSort={currentSort} 
                                    sortDirection={sortDirection} 
                                    onSort={onSort} 
                                    customTriggerClass="w-full h-full flex items-center justify-center text-slate-500"
                                />
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* File List - Virtualized */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar pb-32">
                <div ref={containerRef} className="w-full relative" style={{ height: files.length ? totalHeight + (hasMore || loadError ? 80 : 0) : 320 }}>
                    
                    {files.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-64 text-slate-400 absolute inset-0 top-16 w-full">
                            {(isLoading && !isRefreshing) ? (
                                <div className="flex flex-col items-center justify-center gap-6">
                                    <div className="flex items-center gap-3 h-10">
                                        {[0, 1, 2, 3].map((i) => (
                                            <div 
                                                key={i}
                                                className="w-3 h-3 rounded-full bg-blue-500 animate-[bounce_1s_infinite]" 
                                                style={{ animationDelay: `${i * 0.1}s` }}
                                            ></div>
                                        ))}
                                    </div>
                                    <p className="text-xs font-bold text-slate-400 tracking-widest uppercase">加载中...</p>
                                </div>
                            ) : (
                                <>
                                    <FolderOpen size={48} className="mb-4 opacity-20" />
                                    <p className="text-sm font-medium">{loadError ? '加载失败' : searchQuery.trim() ? '没有匹配的结果' : '空文件夹'}</p>
                                </>
                            )}
                        </div>
                    ) : (
                        <div 
                            className="absolute top-2 left-0 w-full" 
                            style={{ transform: `translateY(${translateY}px)` }}
                        >
                        {virtualItems.map(({ item, index }) => (
                            <div key={`${item.id}-${index}`} className="absolute left-5 right-5" style={{ top: (index - virtualItems[0].index) * ITEM_SIZE, height: CARD_HEIGHT }}>
                                <CloudFileRow 
                                    item={item} 
                                    index={index}
                                    activeSource={activeSource}
                                    songsMap={songsMap}
                                    metaDisplay={metaDisplay}
                                    currentSongId={currentSongId}
                                    isPlaying={isPlaying}
                                    onNavigate={onNavigate}
                                    onPlayWrapper={handlePlayWrapper}
                                    onContextMenu={onContextMenu}
                                    onToggleLike={onToggleLike}
                                    favoriteSet={favoriteSet}
                                    showIndex={showIndex}
                                />
                            </div>
                        ))}
                        </div>
                    )}
                    
                    {loadError && (
                        <button type="button" onClick={onRefresh}
                            className="absolute left-1/2 -translate-x-1/2 rounded-full bg-white px-4 py-2 text-sm text-blue-600"
                            style={{ top: files.length ? totalHeight + 56 : 240 }}>
                            重新加载
                        </button>
                    )}
                    {activeSource === 'backend' && hasMore && (
                        <div className="absolute bottom-0 w-full h-20 flex items-center justify-center text-slate-400" style={{ top: totalHeight + 60 }}>
                            {isLoadingMore ? (
                                <div className="flex items-center gap-2 px-4 py-2 bg-white rounded-full text-xs font-medium text-slate-500 border border-slate-100 shadow-sm">
                                    <Loader2 className="animate-spin" size={14} /> 加载中...
                                </div>
                            ) : (
                                <div className="h-full w-full" />
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
