
import React, { useEffect, useState } from 'react';
import { 
    Database, 
    Plus, 
    Globe, 
    HardDrive, 
    Network, 
    FolderOpen, 
    ScanSearch, 
    Loader2, 
    Trash2, 
    Settings,
    ChevronRight,
    Music,
    RefreshCw,
    Save,
    X,
    Server
} from 'lucide-react';
import { StorageSource, Song } from '../../types';
import { apiClient, mapApiSongToSong } from '../../utils/apiClient';
import { LazyImage } from '../common/LazyImage';

const SOURCE_THEMES = [
    { bg: 'bg-gradient-to-br from-pink-400 to-rose-500', shadow: 'shadow-rose-200/50', border: 'border-rose-200/30', text: 'text-white', sub: 'text-rose-100', iconBg: 'bg-white/20 text-white' },
    { bg: 'bg-gradient-to-br from-violet-500 to-purple-600', shadow: 'shadow-purple-200/50', border: 'border-purple-200/30', text: 'text-white', sub: 'text-purple-100', iconBg: 'bg-white/20 text-white' },
    { bg: 'bg-gradient-to-br from-cyan-400 to-blue-500', shadow: 'shadow-blue-200/50', border: 'border-blue-200/30', text: 'text-white', sub: 'text-blue-100', iconBg: 'bg-white/20 text-white' },
    { bg: 'bg-gradient-to-br from-amber-400 to-orange-500', shadow: 'shadow-orange-200/50', border: 'border-orange-200/30', text: 'text-white', sub: 'text-orange-100', iconBg: 'bg-white/20 text-white' },
    { bg: 'bg-gradient-to-br from-emerald-400 to-teal-500', shadow: 'shadow-emerald-200/50', border: 'border-emerald-200/30', text: 'text-white', sub: 'text-emerald-100', iconBg: 'bg-white/20 text-white' },
    { bg: 'bg-gradient-to-br from-indigo-400 to-indigo-600', shadow: 'shadow-indigo-200/50', border: 'border-indigo-200/30', text: 'text-white', sub: 'text-indigo-100', iconBg: 'bg-white/20 text-white' },
];

// Global cache to store previews across component mounts
// Key: Source ID, Value: Array of Songs (max 3) with valid covers
const sourcePreviewCache = new Map<string, Song[]>();

interface SourceCardProps {
    source: StorageSource;
    index: number;
    onSelect: (id: string) => void;
    onDelete: (id: string, e: React.MouseEvent) => void;
    onScan: (id: string) => void;
    isScanning: boolean;
    scanProgress: { count: number; current: string; sourceId: string };
    deletingId: string | null;
}

const SourceCard: React.FC<SourceCardProps> = ({
    source,
    index,
    onSelect,
    onDelete,
    onScan,
    isScanning,
    scanProgress,
    deletingId
}) => {
    const theme = SOURCE_THEMES[index % SOURCE_THEMES.length];
    const isScanningThis = isScanning && scanProgress.sourceId === source.id;
    
    // Initialize state from cache if available
    const [previews, setPreviews] = useState<Song[]>(() => {
        return sourcePreviewCache.get(source.id) || [];
    });

    useEffect(() => {
        let isMounted = true;

        // 1. Check if we already have cached data for this source
        if (sourcePreviewCache.has(source.id)) {
            const cached = sourcePreviewCache.get(source.id)!;
            if (previews.length !== cached.length) {
                setPreviews(cached);
            }
            return; // Skip fetch
        }

        // 2. Only fetch if connected and not cached
        if (source.status === 'connected') {
            // Fetch top 20 items to increase chances of finding covers
            apiClient.getLibrarySongs(1, 20, source.id)
                .then(data => {
                    if (isMounted && data.list) {
                        const allSongs = data.list.map(mapApiSongToSong);
                        
                        // Filter: Find first 3 songs that actually have a coverUrl
                        const validCovers = allSongs
                            .filter(s => s.coverUrl && s.coverUrl.trim().length > 0)
                            .slice(0, 3);

                        // Save to cache
                        sourcePreviewCache.set(source.id, validCovers);
                        setPreviews(validCovers);
                    }
                })
                .catch(err => {
                    // console.warn("Failed to fetch preview for source", source.name);
                    // On error, cache empty array to prevent infinite retry loops on navigation
                    if (isMounted) {
                        sourcePreviewCache.set(source.id, []);
                    }
                });
        }
        return () => { isMounted = false; };
    }, [source.id, source.status]); // Remove 'previews' dependency to avoid loops

    const renderCoverLayer = (layerIndex: number, previewIndex: number) => {
        const song = previews[previewIndex];
        const hasCover = song && song.coverUrl;

        // Fallback Icon logic
        const Icon = source.type === 'webdav' ? Globe : 
                     source.type === 'ftp' ? Network :
                     source.type === 'smb' ? FolderOpen : HardDrive;

        if (hasCover) {
            return (
                <LazyImage 
                    src={song.coverUrl!} 
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" 
                />
            );
        }

        // Only show big icon on top layer if no covers at all
        if (layerIndex === 0 && previews.length === 0) {
             return (
                <div className="w-full h-full flex items-center justify-center bg-white/20 backdrop-blur-md">
                    <Icon size={56} className="text-white drop-shadow-md opacity-80" />
                </div>
             );
        }

        // Colored placeholder for other layers
        return (
            <div className={`w-full h-full flex items-center justify-center ${layerIndex === 0 ? 'bg-white/20' : 'bg-white/10'} backdrop-blur-sm`}>
                <Music size={layerIndex === 0 ? 40 : 24} className="text-white opacity-40" />
            </div>
        );
    };

    return (
        <div 
            onClick={() => onSelect(source.id)}
            // OPTIMIZATION: Removed transition-all to prevent grid resize lag
            className={`h-[200px] rounded-[28px] shadow-xl transition-transform hover:scale-[1.02] group relative cursor-pointer overflow-hidden ${theme.bg} ${theme.shadow} ${theme.text}`}
        >
            {/* Action Buttons - High Z-Index */}
            <div 
                className="absolute top-4 right-4 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity z-[60]"
                onClick={(e) => e.stopPropagation()} 
            >
                <button 
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onScan(source.id); }} 
                    className="p-2 bg-white/20 hover:bg-white/40 text-white rounded-full transition-colors backdrop-blur-md hover:scale-110 active:scale-95 cursor-pointer" 
                    title="扫描数据源"
                >
                    <ScanSearch size={16} className={isScanningThis ? "animate-pulse" : ""}/>
                </button>
                <button 
                    type="button"
                    onClick={(e) => onDelete(source.id, e)} 
                    className="p-2 bg-white/20 hover:bg-red-500 text-white rounded-full transition-all backdrop-blur-md hover:scale-110 active:scale-95 shadow-sm cursor-pointer" 
                    title="移除数据源"
                    disabled={deletingId === source.id}
                >
                    {deletingId === source.id ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16}/>}
                </button>
            </div>
            
            {/* --- Dynamic Stacked Poster Effect (Right Side) --- */}
            <div className="absolute right-0 top-0 h-full w-1/2 pointer-events-none">
                <div className="relative w-full h-full flex items-center justify-center translate-x-4">
                    
                    {/* Layer 3 (Bottom) */}
                    <div className="absolute w-24 h-24 rounded-xl shadow-lg transform rotate-12 translate-x-12 transition-transform duration-700 ease-out group-hover:translate-x-16 group-hover:rotate-[25deg] overflow-hidden bg-black/10 border border-white/10">
                        {renderCoverLayer(2, 2)}
                    </div>
                    
                    {/* Layer 2 (Middle) */}
                    <div className="absolute w-28 h-28 rounded-2xl shadow-xl transform rotate-6 translate-x-6 transition-transform duration-500 ease-out group-hover:translate-x-8 group-hover:rotate-12 overflow-hidden bg-black/10 border border-white/20">
                        {renderCoverLayer(1, 1)}
                    </div>
                    
                    {/* Layer 1 (Top) */}
                    <div className="absolute w-32 h-32 rounded-[20px] shadow-2xl border border-white/40 flex items-center justify-center transform -rotate-3 transition-transform duration-300 ease-out group-hover:rotate-0 group-hover:scale-105 group-hover:-translate-x-2 overflow-hidden bg-white/10">
                        {renderCoverLayer(0, 0)}
                    </div>
                </div>
            </div>

            {/* --- Content (Left Side) --- */}
            <div className="flex flex-col h-full justify-between p-6 relative z-10 pointer-events-none w-2/3">
                <div>
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 backdrop-blur-md shadow-inner ${theme.iconBg}`}>
                        {isScanningThis ? (
                            <Loader2 size={20} className="animate-spin" />
                        ) : source.type === 'webdav' ? <Globe size={20} /> : 
                        source.type === 'ftp' ? <Network size={20} /> :
                        source.type === 'smb' ? <FolderOpen size={20} /> : <HardDrive size={20} />}
                    </div>
                    <h3 className="text-2xl font-black leading-tight line-clamp-2 pr-2 drop-shadow-sm">{source.name}</h3>
                    <div className="flex items-center gap-2 mt-2">
                        <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-white/20 backdrop-blur-md border border-white/10 ${theme.sub}`}>{source.type}</span>
                        {source.status === 'connected' && <span className="w-2 h-2 rounded-full bg-emerald-300 shadow-[0_0_8px_rgba(110,231,183,0.8)]"></span>}
                        {previews.length > 0 && <span className="text-[10px] font-bold bg-white/20 px-1.5 py-0.5 rounded text-white/90">{previews.length}+</span>}
                    </div>
                </div>
                
                {/* Status Bar - Improved for Chinese Characters (Vertical Centering + No Parent Truncate) */}
                <div className={`mt-4 bg-black/10 px-3 py-2 rounded-lg backdrop-blur-sm border ${theme.border} max-w-full relative z-20 flex items-center min-h-[32px]`}>
                    {isScanningThis ? (
                        <div className="flex items-center gap-2 text-xs text-white/90 w-full overflow-hidden">
                            <span className="font-bold shrink-0">{scanProgress.count}</span>
                            <span className="truncate font-medium">{scanProgress.current || '处理中...'}</span>
                        </div>
                    ) : (
                        <div className="flex flex-col w-full text-xs overflow-hidden">
                            <span className="font-medium text-white/90 truncate tracking-wide">
                                {source.config?.host || source.config?.path || '本地路径'}
                            </span>
                            {source.status === 'error' && source.last_error && (
                                <span className="text-red-200/90 mt-0.5 truncate font-medium text-[10px]" title={source.last_error}>
                                    {source.last_error}
                                </span>
                            )}
                            {source.last_check_at && source.status === 'connected' && (
                                <span className="text-white/60 mt-0.5 truncate text-[10px]">
                                    健康检测: {new Date(source.last_check_at).toLocaleString()}
                                </span>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

interface CloudSourceGridProps {
    storageSources: StorageSource[];
    onSelectSource: (id: string) => void;
    onAddSource: () => void;
    onDeleteSource: (id: string, e: React.MouseEvent) => void;
    onScanSource: (id: string) => void;
    isScanning: boolean;
    scanProgress: { count: number; current: string; sourceId: string };
    deletingId: string | null;
    // Legacy support
    onLegacyWebDavSelect: () => void;
    onLegacyWebDavConfig: () => void;
    legacyConfigUrl: string;
    // New Backend Config Props
    currentApiUrl?: string;
    onUpdateApiUrl?: (url: string) => void;
    onRefreshSources?: () => void;
    isRefreshingSources?: boolean;
}

export const CloudSourceGrid: React.FC<CloudSourceGridProps> = ({
    storageSources,
    onSelectSource,
    onAddSource,
    onDeleteSource,
    onScanSource,
    isScanning,
    scanProgress,
    deletingId,
    onLegacyWebDavSelect,
    onLegacyWebDavConfig,
    legacyConfigUrl,
    currentApiUrl,
    onUpdateApiUrl,
    onRefreshSources,
    isRefreshingSources
}) => {
    const [showBackendConfig, setShowBackendConfig] = useState(false);
    const [tempUrl, setTempUrl] = useState(currentApiUrl || 'https://pw.pioneer.fan:83');

    useEffect(() => {
        if (currentApiUrl) setTempUrl(currentApiUrl);
    }, [currentApiUrl]);

    const handleBackendSave = (e: React.FormEvent) => {
        e.preventDefault();
        // Remove trailing slash
        const cleanUrl = tempUrl.replace(/\/$/, '').replace(/\/api$/, '');
        // Append /api for consistency with how apiClient works (assuming it adds /api itself or expects base)
        // Actually, apiClient expects base including /api or not? 
        // Checking existing utils/apiClient.ts: let BACKEND_BASE_URL = '.../api';
        // So we should probably let user enter domain and we ensure format.
        // Let's assume user enters 'https://pw.pioneer.fan:83', we append /api.
        // Or if user enters '.../api', we keep it.
        
        let finalUrl = cleanUrl;
        if (!finalUrl.endsWith('/api')) {
            finalUrl += '/api';
        }
        
        if (onUpdateApiUrl) {
            onUpdateApiUrl(finalUrl);
        }
        setShowBackendConfig(false);
    };

    return (
        <div className="flex flex-col h-full bg-gradient-to-br from-indigo-50/50 via-white to-pink-50/30 select-none overflow-y-auto custom-scrollbar animate-in fade-in duration-500">
            
            <div className="px-10 pt-12 pb-8 flex items-end justify-between">
                <div>
                    <h1 className="text-4xl font-black text-slate-800 flex items-center gap-3 tracking-tight">
                        <Database size={36} className="text-indigo-600" />
                        云端资源
                    </h1>
                    <p className="text-slate-500 mt-2 text-base font-medium">从单一节点统管您的音乐宇宙。</p>
                </div>
                
                <div className="flex gap-2">
                    {onRefreshSources && (
                        <button 
                            onClick={onRefreshSources} 
                            className="p-2.5 bg-white border border-slate-200 text-slate-500 hover:text-blue-600 hover:border-blue-200 rounded-xl transition-all shadow-sm hover:shadow-md"
                            title="刷新数据源"
                        >
                            <RefreshCw size={20} className={isRefreshingSources ? "animate-spin" : ""} />
                        </button>
                    )}
                    <button 
                        onClick={() => setShowBackendConfig(true)} 
                        className="p-2.5 bg-white border border-slate-200 text-slate-500 hover:text-indigo-600 hover:border-indigo-200 rounded-xl transition-all shadow-sm hover:shadow-md"
                        title="后端设置"
                    >
                        <Settings size={20} />
                    </button>
                </div>
            </div>

            {/* --- Backend Mode Section (Recommended) --- */}
            <div className="px-10 mb-10">
                <div className="flex items-center justify-between mb-5">
                    <h2 className="text-lg font-bold text-slate-700 flex items-center gap-2">
                        <span className="w-2 h-6 bg-indigo-500 rounded-full"></span>
                        存储节点
                        <span className="text-[10px] bg-indigo-100 text-indigo-600 px-2 py-0.5 rounded-full font-extrabold uppercase tracking-wide">已连接</span>
                    </h2>
                    <button 
                        onClick={onAddSource}
                        className="flex items-center gap-2 px-4 py-2 bg-white border-2 border-indigo-100 hover:border-indigo-300 text-indigo-600 rounded-xl font-bold text-xs transition-all shadow-sm hover:shadow-md hover:-translate-y-0.5"
                    >
                        <Plus size={16} /> 添加数据源
                    </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                    {/* Dynamic Source Cards */}
                    {storageSources.length === 0 && (
                        <div className="col-span-full py-12 text-center text-slate-400 bg-slate-50/50 rounded-[32px] border border-dashed border-slate-200">
                            <p>未连接任何存储节点。</p>
                            <button onClick={onAddSource} className="text-blue-500 font-bold mt-2 hover:underline">立即连接</button>
                        </div>
                    )}

                    {storageSources.map((source, idx) => (
                        <SourceCard 
                            key={source.id}
                            source={source}
                            index={idx}
                            onSelect={onSelectSource}
                            onDelete={onDeleteSource}
                            onScan={onScanSource}
                            isScanning={isScanning}
                            scanProgress={scanProgress}
                            deletingId={deletingId}
                        />
                    ))}
                </div>
            </div>

            {/* --- Legacy Direct Mode Section --- */}
            <div className="px-10 pb-20">
                <h2 className="text-lg font-bold text-slate-700 flex items-center gap-2 mb-5">
                    <span className="w-2 h-6 bg-slate-300 rounded-full"></span>
                    遗留直连 (Legacy WebDAV)
                    <span className="text-[10px] bg-slate-200 text-slate-500 px-2 py-0.5 rounded-full font-bold uppercase tracking-wide">客户端</span>
                </h2>
                
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                    <div className="bg-white p-6 rounded-[28px] shadow-sm border-2 border-slate-100 hover:border-blue-200 cursor-pointer transition-all group relative overflow-hidden">
                        <button onClick={(e) => { e.stopPropagation(); onLegacyWebDavConfig(); }} className="absolute top-4 right-4 p-2 text-slate-300 hover:text-blue-600 hover:bg-blue-50 rounded-full z-20 transition-colors"><Settings size={18} /></button>
                        <div onClick={onLegacyWebDavSelect} className="h-full flex flex-col">
                            <div className="absolute top-0 right-0 p-3 opacity-5 group-hover:opacity-10 transition-opacity transform group-hover:scale-110 duration-500"><Globe size={120} className="text-blue-600" /></div>
                            <div className="flex items-center gap-4 mb-6 relative z-10">
                                <div className="w-14 h-14 bg-blue-50 rounded-2xl flex items-center justify-center text-blue-600 group-hover:bg-blue-600 group-hover:text-white transition-colors shadow-sm"><Globe size={28} /></div>
                                <div>
                                    <h3 className="text-lg font-bold text-slate-800 group-hover:text-blue-600 transition-colors">Legacy WebDAV</h3>
                                    <div className="flex items-center gap-1.5 mt-1">
                                        <span className="text-xs text-slate-400 font-medium">浏览器直连</span>
                                    </div>
                                </div>
                            </div>
                            <div className="space-y-3 relative z-10 mt-auto">
                                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden"><div className="h-full w-full bg-blue-500 rounded-full opacity-80"></div></div>
                                <div className="flex items-center justify-between text-xs text-slate-400"><span className="truncate max-w-[150px]">{legacyConfigUrl || '未配置'}</span><ChevronRight size={16} className="text-slate-300 group-hover:text-blue-500 transform group-hover:translate-x-1 transition-all" /></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Backend Config Modal */}
            {showBackendConfig && (
                <div className="fixed inset-0 z-[100] bg-black/30 backdrop-blur-md flex items-center justify-center p-4">
                     <div className="bg-white rounded-[28px] shadow-2xl w-full max-w-md p-6 animate-in zoom-in-95 duration-200 border border-white/50">
                         <div className="flex items-center justify-between mb-6">
                             <h2 className="text-xl font-black text-slate-800 flex items-center gap-2">
                                 <Server size={22} className="text-indigo-600" /> API 设置
                             </h2>
                             <button onClick={() => setShowBackendConfig(false)} className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-400 hover:text-slate-600">
                                 <X size={20} />
                             </button>
                         </div>
                         
                         <form onSubmit={handleBackendSave} className="space-y-4">
                             <div>
                                 <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 ml-1">后端 URL</label>
                                 <input 
                                    type="text" 
                                    value={tempUrl} 
                                    onChange={e => setTempUrl(e.target.value)} 
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl py-3 px-4 text-sm focus:border-indigo-500 outline-none font-mono text-slate-700" 
                                    placeholder="https://sonicmusic.ma1.gameuniverse.top"
                                 />
                                 <p className="text-[10px] text-slate-400 mt-2 ml-1 leading-relaxed">
                                     默认值: <span className="font-mono bg-slate-100 px-1 rounded">https://sonicmusic.ma1.gameuniverse.top</span><br/>
                                     指向您自托管的音乐后端实例。
                                 </p>
                             </div>
                             
                             <div className="pt-4 flex gap-3">
                                 <button type="button" onClick={() => setShowBackendConfig(false)} className="flex-1 py-3 text-slate-500 hover:bg-slate-100 rounded-xl font-bold text-sm transition-colors">取消</button>
                                 <button type="submit" className="flex-[1.5] py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-sm transition-all shadow-lg shadow-indigo-200 flex items-center justify-center gap-2">
                                     <Save size={16} /> 保存更改
                                 </button>
                             </div>
                         </form>
                     </div>
                </div>
            )}
        </div>
    );
};
