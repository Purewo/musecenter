
import React, { useState, useEffect, useRef } from 'react';
import { X, FolderOpen, Loader2, ChevronLeft, Folder, Database, Server, Share2, Play, Pause, Music, FileAudio } from 'lucide-react';
import { apiClient, getBackendBaseUrl } from '../../utils/apiClient';
import { StorageBrowseItem } from '../../types';
import { formatSize } from '../../utils/formatters';

interface FilePickerModalProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: (path: string, updatedConfig?: any) => void;
    sourceType: 'smb' | 'ftp' | 'sftp' | 'webdav' | 'local';
    config: any;
    initialPath?: string;
    showToast?: (msg: string, type?: any) => void;
}

export const FilePickerModal: React.FC<FilePickerModalProps> = ({
    isOpen,
    onClose,
    onConfirm,
    sourceType,
    config,
    initialPath = '/',
    showToast
}) => {
    const [currentConfig, setCurrentConfig] = useState(config);
    const [path, setPath] = useState(initialPath);
    const [items, setItems] = useState<StorageBrowseItem[]>([]);
    const [loading, setLoading] = useState(false);
    
    // Preview State
    const [playingFile, setPlayingFile] = useState<string | null>(null);
    const [audioSrc, setAudioSrc] = useState<string | null>(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const audioRef = useRef<HTMLAudioElement>(null);

    // Reset local config when modal opens or config props change
    useEffect(() => {
        if (isOpen) {
            setCurrentConfig(config);
            // If SMB and we don't have a share yet, ensure we are at root to trigger share listing
            if (sourceType === 'smb' && !config.share) {
                setPath('/');
            } else {
                setPath(initialPath);
            }
            // Stop playing if closed
            stopPreview();
        }
    }, [isOpen, config, sourceType, initialPath]);

    // Stop audio on unmount or path change
    useEffect(() => {
        stopPreview();
    }, [path]);

    useEffect(() => {
        // When the modal opens, currentConfig is reset from props in the
        // effect above. Wait for that state update before issuing a browse
        // request, otherwise the first request can contain an empty host
        // (for example https://None:443/).
        const configReady = sourceType === 'local' || Boolean(currentConfig?.host);
        if (isOpen && configReady) {
            loadItems(path, currentConfig);
        }
    }, [path, currentConfig, isOpen, sourceType]);

    const stopPreview = () => {
        if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.src = '';
        }
        setPlayingFile(null);
        setAudioSrc(null);
        setPreviewLoading(false);
    };

    const loadItems = async (targetPath: string, activeConfig: any) => {
        setLoading(true);
        try {
            let effectivePath = targetPath;
            // WebDAV Root Stripping Logic
            if (sourceType === 'webdav') {
                const rootRaw = activeConfig.root ?? '/dav';
                const root = (rootRaw.endsWith('/') && rootRaw.length > 1) ? rootRaw.slice(0, -1) : rootRaw;
                
                if (targetPath.startsWith(root)) {
                    effectivePath = targetPath.substring(root.length);
                    if (!effectivePath.startsWith('/')) effectivePath = '/' + effectivePath;
                }
            }

            const res = await apiClient.browseStorage({
                type: sourceType as any,
                targetPath: effectivePath,
                config: activeConfig
            });
            setItems(res);
        } catch (e) {
            console.error(e);
            if (showToast) showToast("获取目录列表失败", "error");
            setItems([]);
        } finally {
            setLoading(false);
        }
    };

    const handlePreview = async (e: React.MouseEvent, item: StorageBrowseItem) => {
        e.stopPropagation();
        
        if (playingFile === item.path) {
            stopPreview();
            return;
        }

        stopPreview();
        setPlayingFile(item.path);
        setPreviewLoading(true);

        try {
            // WebDAV path adjustment for signing (similar to browse)
            let effectivePath = item.path;
            if (sourceType === 'webdav') {
                const rootRaw = currentConfig.root ?? '/dav';
                const root = (rootRaw.endsWith('/') && rootRaw.length > 1) ? rootRaw.slice(0, -1) : rootRaw;
                if (effectivePath.startsWith(root)) {
                    effectivePath = effectivePath.substring(root.length);
                    if (!effectivePath.startsWith('/')) effectivePath = '/' + effectivePath;
                }
            }

            const res = await apiClient.signPreview({
                type: sourceType as any,
                config: currentConfig,
                targetPath: effectivePath
            });

            // Check if returned URL is absolute
            let fullUrl = res.streamUrl;
            if (!fullUrl.startsWith('http')) {
                // If relative, prepend backend base URL
                fullUrl = `${getBackendBaseUrl()}${res.streamUrl.startsWith('/') ? '' : '/'}${res.streamUrl}`;
            }
            
            setAudioSrc(fullUrl);
            // Audio element will autoplay due to autoPlay prop
        } catch (e) {
            console.error("Preview failed", e);
            if (showToast) showToast("预览文件失败", "error");
            stopPreview();
        } finally {
            setPreviewLoading(false);
        }
    };

    const handleNavigateUp = () => {
        // SMB Special Case: If at root of a Share, go up to Share Listing
        if (sourceType === 'smb' && path === '/' && currentConfig.share) {
            const newConfig = { ...currentConfig };
            delete newConfig.share; // Clear share to trigger host-level browsing
            setCurrentConfig(newConfig);
            setPath('/'); // Root of host
            return;
        }

        const parts = path.split('/').filter(Boolean);
        const parentPath = parts.length > 0 ? '/' + parts.slice(0, -1).join('/') : '/';
        setPath(parentPath || '/');
    };

    const handleItemClick = (item: StorageBrowseItem) => {
        if (item.type === 'share') {
            // SMB: Enter Share
            const newConfig = { ...currentConfig, share: item.name };
            setCurrentConfig(newConfig);
            setPath('/'); // Start at root of the new share
        } else if (item.type === 'dir') {
            // Normal Directory
            setPath(item.path);
        }
    };

    const handleConfirm = () => {
        let finalPath = path;
        
        // Strip root for WebDAV
        if (sourceType === 'webdav') {
            const rootRaw = currentConfig.root ?? '/dav';
            const root = (rootRaw.endsWith('/') && rootRaw.length > 1) ? rootRaw.slice(0, -1) : rootRaw;
            if (finalPath.startsWith(root)) {
                finalPath = finalPath.substring(root.length);
                if (!finalPath.startsWith('/')) finalPath = '/' + finalPath;
            }
        }

        onConfirm(finalPath, currentConfig);
        onClose();
    };

    const isAudioFile = (name: string) => /\.(mp3|flac|wav|m4a|ogg)$/i.test(name);

    if (!isOpen) return null;

    // Helper to display current location context
    const getBreadcrumb = () => {
        if (sourceType === 'smb') {
            if (!currentConfig.share) return "选择共享文件夹";
            return `SMB://${currentConfig.host}/${currentConfig.share}${path}`;
        }
        return path;
    };

    return (
        <div className="fixed inset-0 z-[110] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-[24px] shadow-2xl w-full max-w-2xl p-6 animate-in zoom-in-95 duration-200 flex flex-col h-[700px] border border-white/50">
                
                {/* Header */}
                <div className="flex items-center justify-between mb-4 border-b border-slate-100 pb-4">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-blue-50 rounded-xl text-blue-600">
                            {sourceType === 'smb' && !currentConfig.share ? <Server size={20} /> : <FolderOpen size={20} />}
                        </div>
                        <div>
                            <h3 className="font-black text-slate-800 text-lg leading-tight">
                                {sourceType === 'smb' && !currentConfig.share ? '选择共享' : '浏览文件'}
                            </h3>
                            <p className="text-xs text-slate-400 font-medium">{sourceType.toUpperCase()} 数据源</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-full transition-colors"><X size={20} className="text-slate-400" /></button>
                </div>
                
                {/* Path Bar */}
                <div className="bg-slate-50 px-3 py-2.5 rounded-xl text-xs font-mono text-slate-600 mb-2 truncate border border-slate-200 flex items-center gap-2 shadow-inner">
                    <span className="text-slate-400 select-none uppercase font-bold tracking-wider text-[10px]">Loc:</span> 
                    <span className="truncate">{getBreadcrumb()}</span>
                </div>

                {/* List Area */}
                <div className="flex-1 overflow-y-auto custom-scrollbar bg-white border border-slate-100 rounded-2xl p-2 space-y-1 relative shadow-sm">
                    {loading && (
                        <div className="absolute inset-0 bg-white/80 flex flex-col items-center justify-center z-10 gap-2 backdrop-blur-[1px]">
                            <Loader2 className="animate-spin text-blue-500" size={32} />
                            <span className="text-xs font-bold text-blue-400 animate-pulse">加载内容中...</span>
                        </div>
                    )}
                    
                    {/* Up Button */}
                    {(path !== '/' || (sourceType === 'smb' && currentConfig.share)) && (
                        <div 
                           onClick={handleNavigateUp}
                           className="flex items-center gap-3 p-3 hover:bg-slate-50 rounded-xl cursor-pointer text-slate-500 transition-colors border border-transparent hover:border-slate-100"
                        >
                            <ChevronLeft size={18} /> <span className="text-sm font-bold">返回</span>
                        </div>
                    )}

                    {/* Items */}
                    {items.map((item, idx) => {
                        const isDir = item.type === 'dir';
                        const isShare = item.type === 'share';
                        const isSelectable = isDir || isShare;
                        const isAudio = !isSelectable && isAudioFile(item.name);
                        const isPlaying = playingFile === item.path;

                        return (
                            <div 
                               key={idx}
                               onClick={() => isSelectable ? handleItemClick(item) : null}
                               className={`
                                   flex items-center gap-3 p-3 rounded-xl transition-all border border-transparent group
                                   ${isSelectable 
                                       ? 'hover:bg-blue-50/50 hover:border-blue-100 cursor-pointer text-slate-700 hover:shadow-sm'
                                       : 'text-slate-600 cursor-default hover:bg-slate-50'
                                   }
                                   ${isPlaying ? 'bg-blue-50 border-blue-100' : ''}
                               `}
                            >
                                <div className={`p-2 rounded-lg shrink-0 ${isShare ? 'bg-amber-100 text-amber-600' : (isDir ? 'bg-blue-100 text-blue-600' : 'bg-slate-100 text-slate-400')}`}>
                                    {isShare ? <Share2 size={16} /> : (isDir ? <Folder size={16} /> : <FileAudio size={16} />)}
                                </div>
                                
                                <div className="flex flex-col min-w-0 flex-1">
                                    <span className={`text-sm font-bold truncate ${isPlaying ? 'text-blue-600' : ''}`}>{item.name}</span>
                                    <div className="flex items-center gap-3 text-[10px] text-slate-400 mt-0.5">
                                        {isShare && <span className="uppercase tracking-wider font-bold text-amber-500">共享</span>}
                                        {item.size !== undefined && item.size !== null && <span>{formatSize(item.size)}</span>}
                                        {item.lastModified && <span>{new Date(item.lastModified).toLocaleDateString()}</span>}
                                    </div>
                                </div>

                                {/* Play Preview Button */}
                                {isAudio && (
                                    <button 
                                        onClick={(e) => handlePreview(e, item)}
                                        className={`
                                            p-2 rounded-full transition-all hover:scale-110 active:scale-95 shadow-sm shrink-0
                                            ${isPlaying 
                                                ? 'bg-blue-500 text-white shadow-blue-200'
                                                : 'bg-white text-slate-400 hover:text-blue-500 hover:bg-blue-50 border border-slate-100'
                                            }
                                        `}
                                    >
                                        {(isPlaying && previewLoading) ? (
                                            <Loader2 size={16} className="animate-spin" />
                                        ) : isPlaying ? (
                                            <Pause size={16} className="fill-current" />
                                        ) : (
                                            <Play size={16} className="fill-current ml-0.5" />
                                        )}
                                    </button>
                                )}
                            </div>
                        );
                    })}

                    {!loading && items.length === 0 && (
                        <div className="flex flex-col items-center justify-center h-40 text-slate-300">
                            <Folder size={40} className="mb-2 opacity-20" />
                            <span className="text-xs font-bold">空目录</span>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="pt-5 flex justify-between gap-3 items-center">
                    <div className="flex items-center gap-2 text-xs text-slate-400 pl-1">
                        {playingFile && (
                            <div className="flex items-center gap-2 bg-blue-50 text-blue-600 px-3 py-1.5 rounded-full animate-in fade-in slide-in-from-bottom-2 duration-300">
                                <Music size={12} className="animate-bounce" />
                                <span className="font-bold max-w-[150px] truncate">预览中...</span>
                                <audio 
                                    ref={audioRef} 
                                    src={audioSrc || ''} 
                                    autoPlay 
                                    onEnded={() => { setPlayingFile(null); setAudioSrc(null); }}
                                    onError={() => { 
                                        if (showToast) showToast("预览出错", "error"); 
                                        stopPreview(); 
                                    }}
                                />
                            </div>
                        )}
                    </div>
                    
                    <div className="flex gap-3">
                        <button 
                            onClick={onClose} 
                            className="px-5 py-2.5 text-sm font-bold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors"
                        >
                            取消
                        </button>
                        <button 
                            onClick={handleConfirm} 
                            disabled={sourceType === 'smb' && !currentConfig.share} // Prevent confirming without a share
                            className="px-8 py-2.5 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-lg shadow-blue-200 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                        >
                            <Check size={16} />
                            选择此文件夹
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

const Check = ({ size }: { size: number }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="20 6 9 17 4 12"></polyline>
    </svg>
);
