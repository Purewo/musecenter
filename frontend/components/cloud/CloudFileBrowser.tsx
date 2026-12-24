import { songPresentation } from '../../utils/songPresentation';

import React, { useState, useRef, useEffect } from 'react';
import { 
    ChevronLeft, 
    FolderOpen, 
    ChevronRight, 
    Play, 
    Pause,
    UploadCloud, 
    RefreshCw, 
    Search, 
    X, 
    HardDrive, 
    Clock, 
    Loader2, 
    Heart, 
    MoreHorizontal 
} from 'lucide-react';
import { Song, BackendFile } from '../../types';
import { SortMenu } from '../SortMenu';
import { SortType, SortDirection } from '../../hooks/useSongSort';
import { LazyImage } from '../common/LazyImage';
import { formatSize } from '../../utils/formatters';
import { useVirtualList } from '../../hooks/useVirtualList';

// --- Types ---
interface CloudFileBrowserProps {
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
    uploadQueue?: import('../../types').UploadItem[];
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
}

// Constants for Virtual List (Card Style)
const ITEM_SIZE = 80;   // Height allocated per item in virtual list (includes gap)
const CARD_HEIGHT = 72; // Actual visual height of the card
// Zero-minimum text tracks keep long names from pushing the action column outside the card.
const GRID_TEMPLATE = "60px minmax(0, 4fr) minmax(0, 3fr) minmax(80px, 2fr) 100px";

const Breadcrumb = ({ path, onNavigate }: { path: string, onNavigate: (p: string) => void }) => {
    const cleanPath = path.startsWith('/') ? path.substring(1) : path;
    const parts = cleanPath.split('/').filter(Boolean);

    if (parts.length === 0) return null;

    return (
        <div className="flex items-center gap-1 text-xs font-medium text-slate-500 bg-white px-3 py-1.5 rounded-full border border-slate-200 max-w-full overflow-hidden shadow-sm">
            {parts.map((part, index) => {
                const segmentPath = '/' + parts.slice(0, index + 1).join('/');
                return (
                    <React.Fragment key={index}>
                        {index > 0 && <ChevronRight size={12} className="text-slate-300 shrink-0" />}
                        <button 
                            onClick={() => onNavigate(segmentPath)}
                            className="hover:text-blue-600 hover:bg-blue-50 px-1 rounded transition-colors truncate max-w-[100px]"
                            title={part}
                        >
                            {part}
                        </button>
                    </React.Fragment>
                );
            })}
        </div>
    );
};

// --- Extracted Row Component to handle Local Hover State ---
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
    favoriteSet 
}: any) => {
    const [isHovered, setIsHovered] = useState(false);

    // Cast to any to access union properties safely
    const itemAny = item as any;
    
    const isFolder = itemAny.type === 'directory';
    const isFile = !isFolder;
    
    const songMatch = isFile 
        ? (activeSource === 'backend' ? songsMap.get(String(item.id)) : item as Song) 
        : null;
        
    const id = item.id;
    const itemName = itemAny.name || (item as Song).title;
    const display = songPresentation(songMatch || { album: itemAny.album }, itemName);
    const title = isFolder ? itemName : display.title;
    const artist = isFolder ? '' : display.artist;
    const cover = songMatch?.coverUrl || itemAny.coverUrl;
    
    let displayMeta = '-';
    if (isFolder) {
        displayMeta = '-';
    } else if (metaDisplay === 'size') {
        const rawSize = itemAny.size || (item as Song).sizeBytes;
        displayMeta = songMatch?.fileSize || (rawSize ? formatSize(Number(rawSize)) : '-');
    } else {
        displayMeta = songMatch?.duration || (songMatch?.fileSize ? '音频' : '-');
    }

    const albumDisplay = isFolder ? '' : display.album;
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

    // Logic: Show button on hover, or if active but paused. Animation only if active, playing, and NOT hovered.
    const showButton = !isFolder && (isHovered || (isActive && !isPlaying));
    const showAnimation = !isFolder && isActive && isPlaying && !isHovered;

    return (
        <div 
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            onDoubleClick={() => isFolder ? onNavigate(itemName) : (songMatch && onPlayWrapper(songMatch))} 
            onContextMenu={(e) => isFile && songMatch && onContextMenu && onContextMenu(e, songMatch)} 
            className={`
                group grid gap-4 px-4 items-center rounded-2xl border transition-all duration-300 w-full cursor-default
                ${isActive 
                    ? 'bg-blue-50/60 border-blue-200 shadow-md z-10' 
                    : 'bg-white border-transparent hover:border-slate-200 shadow-sm hover:shadow-md hover:bg-slate-50/30'
                }
            `}
            style={{ 
                gridTemplateColumns: GRID_TEMPLATE,
                height: CARD_HEIGHT, 
                // Margin is handled by parent container via absolute positioning or spacing
            }} 
        >
            <div className="flex justify-center items-center text-slate-400 text-xs font-medium relative h-full w-[60px]">
                {showButton ? (
                    <button onClick={(e) => { e.stopPropagation(); songMatch && onPlayWrapper(songMatch); }} className={`p-2 rounded-full hover:bg-slate-100 transition-colors ${isActive ? 'text-blue-600' : 'text-slate-500 hover:text-blue-600'}`}>
                        {isActive && isPlaying ? <Pause size={18} className="fill-current" /> : <Play size={18} className="fill-current" />}
                    </button>
                ) : showAnimation ? (
                    <div className="flex items-end gap-[3px] h-4">
                        <div className="w-[3px] bg-blue-500 animate-[bounce_1s_infinite] h-2 rounded-full"></div>
                        <div className="w-[3px] bg-blue-500 animate-[bounce_1.2s_infinite] h-3 rounded-full"></div>
                        <div className="w-[3px] bg-blue-500 animate-[bounce_0.8s_infinite] h-1.5 rounded-full"></div>
                    </div>
                ) : isFolder ? (
                    <FolderOpen size={18} className="text-yellow-400 fill-yellow-100" />
                ) : (
                    <span className="font-mono opacity-60 text-base">{displayIndex}</span>
                )}
            </div>

            <div className="flex items-center gap-4 overflow-hidden">
                {!isFolder && (
                    <div 
                        onClick={(e) => { 
                            if (songMatch) { 
                                e.stopPropagation(); 
                                onPlayWrapper(songMatch, true); 
                            } 
                        }} 
                        className="relative w-12 h-12 shrink-0 rounded-lg bg-slate-200 cursor-pointer transition-all duration-300 hover:shadow-md hover:scale-105 overflow-hidden group/cover"
                    >
                        <LazyImage src={cover} className="w-full h-full object-cover" />
                        <div className={`absolute inset-0 bg-black/10 transition-opacity flex items-center justify-center backdrop-blur-[1px] ${isHovered || isActive ? 'opacity-100' : 'opacity-0'}`}>
                            {isActive && isPlaying ? <Pause size={20} className="text-white fill-current" /> : <Play size={20} className="text-white fill-current" />}
                        </div>
                    </div>
                )}
                <div className="flex flex-col justify-center min-w-0 gap-1" onClick={() => isFolder && onNavigate(itemName)}>
                    <div className="flex items-center gap-2">
                        <span className={`text-base font-bold truncate leading-tight ${isActive ? 'text-blue-600' : 'text-slate-800'} ${isFolder ? 'cursor-pointer hover:underline' : ''}`}>
                            {title}
                        </span>
                        {songMatch?.isVip && (<span className="text-[9px] px-1.5 py-0.5 bg-orange-50 text-orange-600 border border-orange-100 rounded-md font-bold leading-none shrink-0">VIP</span>)}
                        {songMatch?.quality && (<span className="text-[9px] px-1.5 py-0.5 bg-blue-50 text-blue-600 border border-blue-100 rounded-md font-bold leading-none shrink-0">{songMatch.quality}</span>)}
                    </div>
                    {!isFolder && artist && (<div className={`text-sm truncate ${isActive ? 'text-blue-500' : 'text-slate-500'}`}>{artist}</div>)}
                </div>
            </div>

            <div className="text-slate-500 truncate text-sm font-medium px-2 hidden md:block">
                {isFolder ? '文件夹' : albumDisplay}
            </div>

            <div className="text-right text-sm font-medium text-slate-500 font-mono">
                {displayMeta}
            </div>

            <div className={`flex items-center justify-end gap-2 pr-2`}>
                {!isFolder && (
                    <>
                        <button 
                            className={`p-2.5 rounded-full transition-colors ${isFavoriteDisplay ? 'text-red-500 bg-red-100' : 'text-slate-300 hover:text-red-500 hover:bg-red-50'}`} 
                            onClick={(e) => {
                                e.stopPropagation();
                                if (songMatch && onToggleLike) onToggleLike(songMatch);
                            }}
                        >
                            <Heart size={18} className={isFavoriteDisplay ? "fill-current" : ""} />
                        </button>
                        <button 
                            className="p-2.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full transition-colors" 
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

export const CloudFileBrowser: React.FC<CloudFileBrowserProps> = ({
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
    showToast
}) => {
    const [metaDisplay, setMetaDisplay] = useState<'size' | 'duration'>('size');
    const [isSearchActive, setIsSearchActive] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    // Virtualization
    const { virtualItems, totalHeight, translateY, isNearEnd } = useVirtualList(files, containerRef, {
        itemHeight: ITEM_SIZE,
        overscan: 6,
        resetKey: searchQuery.trim()
    });

    useEffect(() => {
        if ((isNearEnd || files.length === 0) && hasMore && !isLoadingMore) {
            onLoadMore();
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
        <div className="flex flex-col h-full min-h-0 min-w-0 bg-slate-50 select-none animate-in fade-in slide-in-from-right-4 duration-300">
            
            {/* Header */}
            <div className="px-8 pt-8 pb-4 shrink-0">
                <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                        <button onClick={onBack} className="p-2 -ml-2 hover:bg-white rounded-full text-slate-500 hover:text-slate-800 transition-colors shadow-sm"><ChevronLeft size={24} /></button>
                        <h1 className="text-3xl font-bold text-slate-800 flex items-baseline gap-2">
                            <button 
                                onClick={onExitSource} 
                                className="text-slate-500 hover:text-blue-600 transition-colors font-bold text-xl hover:bg-slate-100 px-2 py-1 rounded-lg -ml-2"
                                title="Return to Source List"
                            >
                                云端资源
                            </button>
                            <span className="text-slate-300 text-xl font-light">/</span>
                            <span>{activeSource === 'backend' ? '存储浏览器' : 'WebDAV 直连'}</span>
                        </h1>
                    </div>
                    
                    <Breadcrumb path={activeSource === 'backend' ? currentPath : '/music/'} onNavigate={(path) => {
                        if (activeSource === 'backend') {
                            if (showToast) showToast(`导航至 ${path}`, 'info');
                        } else {
                            if (showToast) showToast(`文件夹: ${path}`, 'info');
                        }
                    }} />
                </div>
                <div className="flex items-center gap-8 text-sm border-b border-transparent pl-2">
                    <div className="relative pb-2 cursor-pointer flex items-baseline gap-1.5 border-b-2 transition-colors border-blue-600 text-blue-600 font-bold">
                        <span className="text-sm">个文件</span>
                        <span className="text-xs opacity-70 font-medium">{files.length}</span>
                    </div>
                </div>
            </div>

            {/* Toolbar */}
            <div className="px-8 py-4 flex items-center justify-between relative z-10 shrink-0">
                <div className="flex items-center gap-3">
                    <button onClick={handlePlayAll} className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-1.5 rounded-full text-sm font-medium transition-colors shadow-blue-100 shadow-lg"><Play size={16} className="fill-current" /> 播放</button>
                    <button onClick={onUpload} className="flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 text-white px-6 py-1.5 rounded-full text-sm font-medium transition-colors shadow-emerald-100 shadow-lg"><UploadCloud size={16} /> 上传</button>
                    <button onClick={onRefresh} className="p-1.5 border border-slate-200 bg-white rounded-lg hover:bg-slate-50 text-slate-600 transition-colors shadow-sm" title="刷新">
                        <RefreshCw size={18} className={isRefreshing ? "animate-spin" : ""} />
                    </button>
                </div>
                <div className="flex items-center gap-3">
                    {isSearchActive ? (
                        <div className="flex items-center bg-white rounded-full px-4 py-1.5 animate-in fade-in zoom-in-95 duration-200 shadow-sm border border-slate-200">
                            <Search size={14} className="text-slate-400 mr-2 shrink-0" />
                            <input 
                                autoFocus 
                                className="bg-transparent border-none outline-none text-xs w-48 text-slate-700 placeholder:text-slate-400" 
                                placeholder="过滤文件..." 
                                value={searchQuery} 
                                onChange={e => setSearchQuery(e.target.value)} 
                            />
                            <button onClick={() => { setSearchQuery(''); setIsSearchActive(false); }} className="ml-1 p-0.5 rounded-full hover:bg-slate-200 text-slate-400 hover:text-slate-600 transition-colors"><X size={14} /></button>
                        </div>
                    ) : (
                        <>
                            <button 
                                onClick={() => setMetaDisplay(prev => prev === 'size' ? 'duration' : 'size')}
                                className="flex items-center gap-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 px-3 py-1.5 rounded-md text-xs font-medium transition-colors shadow-sm"
                            >
                                {metaDisplay === 'size' ? <HardDrive size={14} /> : <Clock size={14} />}
                                {metaDisplay === 'size' ? '大小' : '时长'}
                            </button>
                            <button onClick={() => setIsSearchActive(true)} className="p-2 hover:bg-white rounded-full text-slate-500 hover:text-blue-600 transition-colors shadow-sm" title="搜索"><Search size={18} /></button>
                        </>
                    )}
                    <SortMenu currentSort={currentSort} sortDirection={sortDirection} onSort={onSort} />
                </div>
            </div>

            {/* File List - Virtualized */}
            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden custom-scrollbar pb-32">
                <div ref={containerRef} className="w-full px-6 md:px-8 relative" style={{ height: files.length > 0 ? totalHeight + 56 + (hasMore || loadError ? 80 : 0) : 320 }}>
                    
                    {/* Header Row */}
                    <div className="grid gap-4 px-4 py-4 border border-transparent text-xs font-semibold text-slate-400 uppercase tracking-wider sticky top-0 bg-slate-50/95 backdrop-blur-sm z-30 mb-2"
                         style={{ gridTemplateColumns: GRID_TEMPLATE }}>
                        <div className="text-center">#</div>
                        <div>名称</div>
                        <div className="hidden md:block">专辑 / 文件夹</div>
                        <div className="text-right">{metaDisplay === 'size' ? '大小' : '时长'}</div>
                        <div className="text-right pr-4">操作</div>
                    </div>

                    {files.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-64 text-slate-400 absolute inset-0 top-16">
                            {(isLoading && !isRefreshing) ? (
                                <div className="flex flex-col items-center justify-center gap-6">
                                    <div className="flex items-center gap-3 h-10">
                                        {[0, 1, 2, 3].map((i) => (
                                            <div 
                                                key={i}
                                                className="w-4 h-4 rounded-full bg-gradient-to-br from-blue-400 to-blue-600 shadow-[1px_1px_2px_rgba(0,0,0,0.2),inset_-1px_-1px_2px_rgba(0,0,0,0.2),inset_1px_1px_2px_rgba(255,255,255,0.5)] animate-[bounce_1s_infinite]" 
                                                style={{ animationDelay: `${i * 0.1}s` }}
                                            ></div>
                                        ))}
                                    </div>
                                    <p className="text-sm font-medium text-slate-400 tracking-wide animate-pulse">正在加载内容...</p>
                                </div>
                            ) : (
                                <>
                                    <FolderOpen size={48} className="mb-4 opacity-50" />
                                    <p>{loadError ? '加载失败' : searchQuery.trim() ? '没有匹配结果' : '空文件夹'}</p>
                                </>
                            )}
                        </div>
                    ) : (
                        <div 
                            className="absolute top-14 inset-x-6 md:inset-x-8"
                            style={{ transform: `translateY(${translateY}px)` }}
                        >
                        {virtualItems.map(({ item, index }) => (
                            <div key={`${item.id}-${index}`} className="absolute inset-x-0" style={{ top: (index - virtualItems[0].index) * ITEM_SIZE, height: CARD_HEIGHT }}>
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
                        <div className="absolute inset-x-6 md:inset-x-8 h-20 flex items-center justify-center text-slate-400" style={{ top: totalHeight + 56 }}>
                            {isLoadingMore ? (
                                <div className="flex items-center gap-2 px-4 py-2 bg-white rounded-full text-xs font-medium text-slate-500 border border-slate-100 shadow-sm">
                                    <Loader2 className="animate-spin" size={16} /> 正在加载更多文件...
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
