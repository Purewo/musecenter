import { ScanBroadcastPanel, createScanPoller, nextScanBroadcast, type ScanBroadcastState } from './cloud/ScanBroadcastPanel';
import { usePlayerContext } from '../contexts/PlayerContext';

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { Song, BackendFile, UploadItem } from '../types';
import { SortType, SortDirection } from '../hooks/useSongSort';
import { getConfig } from '../utils/webdav';
import { useBackend } from '../hooks/useBackend';
import { apiClient } from '../utils/apiClient';
import { CloudSourceGrid } from './cloud/CloudSourceGrid';
import { CloudFileBrowser } from './cloud/CloudFileBrowser';
import { AddSourceModal } from './cloud/AddSourceModal';
import { ConfirmModal } from './common/ConfirmModal';
import { useStorageSources } from '../hooks/useStorageSources';
import { UploadDestination, UploadDestinationModal } from './UploadDestinationModal';

export type CloudSourceType = 'webdav' | 'backend' | 'smb' | 'ftp' | 'sftp' | null;

interface CloudDiskProps {
  songs: Song[]; 
  currentSongId: string | null;
  isPlaying: boolean;
  onPlay: (song: Song, openPlayer?: boolean, context?: Song[], onMetadataUpdate?: (s: Song) => void) => void;
  activeSource: CloudSourceType;
  onSourceChange: (source: CloudSourceType) => void;
  onContextMenu?: (e: React.MouseEvent, song: Song, context?: Song[]) => void;
  currentSort: SortType;
  sortDirection: SortDirection;
  onSort: (type: SortType) => void;
  onStartUpload: (file: File | File[], destType: 'webdav' | 'backend', destName: string, sourceId?: string, backendPath?: string, onComplete?: () => void) => void;
  uploadQueue?: UploadItem[];
  searchQuery?: string;
  onToggleLike?: (song: Song) => Promise<boolean | null> | void;
  favoriteSet?: Set<string>; 
  showToast?: (msg: string, type?: any) => void;
  onRefreshWebDav?: () => Promise<void> | void;
  onSaveWebDavConfig?: (config: any) => void;
  webDavLoading?: boolean;
}

// Helper for Duration Parsing (Used in sort logic)
const parseDuration = (timeStr: string | undefined): number => {
    if (!timeStr) return 0;
    if (!timeStr.includes(':')) {
        const num = parseFloat(timeStr);
        return isNaN(num) ? 0 : num;
    }
    const parts = timeStr.split(':').map(p => parseInt(p, 10));
    if (parts.some(isNaN)) return 0;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0];
};

export const CloudDisk: React.FC<CloudDiskProps> = ({ 
  songs: webDavSongs, 
  currentSongId, 
  isPlaying, 
  onPlay, 
  activeSource, 
  onSourceChange, 
  onContextMenu, 
  currentSort, 
  sortDirection, 
  onSort, 
  onStartUpload, 
  searchQuery = '',
  onToggleLike,
  favoriteSet,
  showToast,
  onRefreshWebDav,
  onSaveWebDavConfig,
  webDavLoading = false
}) => {
  const [localSearchKeyword, setLocalSearchKeyword] = useState('');
  
  // Storage Management (Moved to hook)
  const { sources: storageSources, refresh: fetchStorageSources, removeSource, loading: storageLoading } = useStorageSources();
  
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [showAddSourceModal, setShowAddSourceModal] = useState(false);
  const [showWebDavConfig, setShowWebDavConfig] = useState(false); // Legacy WebDAV
  const [showUploadDestinationModal, setShowUploadDestinationModal] = useState(false);
  
  // Delete Confirmation State
  const [deleteConfirmState, setDeleteConfirmState] = useState<{ isOpen: boolean; id: string | null }>({ isOpen: false, id: null });
  const [uploadConfirmState, setUploadConfirmState] = useState<{ isOpen: boolean; files: File[], config: any, sourceId: string, path: string }>({ isOpen: false, files: [], config: null, sourceId: '', path: '' });

  // Legacy WebDAV
  const [tempWebDavConfig, setTempWebDavConfig] = useState(getConfig());
  
  // Scanning State
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState({ count: 0, current: '', sourceId: '' });
  
  // Local state for Backend Files (Unified Library view when backend active)
  const [backendDisplayFiles, setBackendDisplayFiles] = useState<BackendFile[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  
  const directConfig = getConfig();
  
  const backend = useBackend();
  // Ref for backend to keep polling effect dependency stable
  const backendRef = useRef(backend);
  backendRef.current = backend;

  // Unified Loading State
  const isSourceLoading = activeSource === 'backend' ? backend.isLoading : webDavLoading;

  // Auto-load WebDAV when entering view if list is empty
  useEffect(() => {
      if (activeSource === 'webdav' && webDavSongs.length === 0 && onRefreshWebDav) {
          onRefreshWebDav();
      }
  }, [activeSource, onRefreshWebDav]); 

  // Sync Backend Files -> Local Display (Append Only)
  useEffect(() => {
      const bFiles = backend.files;
      if (bFiles.length === 0) {
          setBackendDisplayFiles([]);
          return;
      }
      if (bFiles.length < backendDisplayFiles.length && backendDisplayFiles.length > 0) {
          setBackendDisplayFiles(bFiles);
          return;
      }
      if (bFiles.length > backendDisplayFiles.length) {
          const newItems = bFiles.slice(backendDisplayFiles.length);
          setBackendDisplayFiles(prev => [...prev, ...newItems]);
      } else if (bFiles.length === backendDisplayFiles.length && bFiles[0]?.id !== backendDisplayFiles[0]?.id) {
          setBackendDisplayFiles(bFiles);
      }
  }, [backend.files]);

  // Handle Sort for Backend Files Manually
  useEffect(() => {
      if (activeSource !== 'backend') return;

      if (currentSort === 'default') {
          setBackendDisplayFiles([...backend.files]);
          return;
      }

      setBackendDisplayFiles(prev => {
          const sorted = [...prev].sort((a: any, b: any) => {
               const aIsDir = a.type === 'directory';
               const bIsDir = b.type === 'directory';
               
               if (aIsDir && !bIsDir) return -1;
               if (!aIsDir && bIsDir) return 1;
               
               const songA = backend.songs.find(s => s.id === String(a.id));
               const songB = backend.songs.find(s => s.id === String(b.id));

               let valA: any, valB: any;
               const dir = sortDirection === 'asc' ? 1 : -1;

               switch (currentSort) {
                   case 'title':
                       valA = songA?.title || a.name || '';
                       valB = songB?.title || b.name || '';
                       return valA.localeCompare(valB, undefined, { numeric: true }) * dir;
                   case 'artist':
                       valA = songA?.artist || '';
                       valB = songB?.artist || '';
                       return valA.localeCompare(valB, undefined, { numeric: true }) * dir;
                   case 'duration':
                        const durA = parseDuration(songA?.duration);
                        const durB = parseDuration(songB?.duration);
                        return (durA - durB) * dir;
                   case 'size':
                        const sizeA = a.size || 0;
                        const sizeB = b.size || 0;
                        return (sizeA - sizeB) * dir;
                   case 'playCount':
                       return 0;
                   case 'random':
                       return Math.random() - 0.5;
                   default:
                       return 0; 
               }
          });
          return sorted;
      });

  }, [currentSort, sortDirection, activeSource]);

  // Handle Local Delete Event from App Context Menu
  useEffect(() => {
      const handleLocalDelete = (e: CustomEvent) => {
          if (activeSource === 'backend' && e.detail && e.detail.id) {
              backend.removeFile(e.detail.id);
          }
      };
      window.addEventListener('delete-local-song', handleLocalDelete as EventListener);
      return () => window.removeEventListener('delete-local-song', handleLocalDelete as EventListener);
  }, [activeSource, backend]);

  // Optimization: Map
  const backendSongMap = useMemo(() => {
      const map = new Map<string, Song>();
      backend.songs.forEach(s => map.set(s.id, s));
      return map;
  }, [backend.songs]);

  // Compute Final Display
  const displayFiles = useMemo(() => {
      const query = searchQuery || localSearchKeyword;
      const isSearching = !!query.trim();

      let filesToList = activeSource === 'backend' 
        ? backendDisplayFiles
        : webDavSongs; 

      // Filter
      if (isSearching) {
          const lower = query.toLowerCase();
          if (activeSource === 'backend') {
              filesToList = (filesToList as BackendFile[]).filter(f => {
                  const song = backendSongMap.get(String(f.id));
                  if (song) {
                      return song.title.toLowerCase().includes(lower) || 
                             song.artist.toLowerCase().includes(lower);
                  }
                  return f.name.toLowerCase().includes(lower);
              });
          } else {
             filesToList = (filesToList as any[]).filter(s => 
                 (s.title || s.name).toLowerCase().includes(lower) || 
                 (s.artist || '').toLowerCase().includes(lower)
             );
          }
      }

      return filesToList;
  }, [activeSource, backendDisplayFiles, webDavSongs, searchQuery, localSearchKeyword, backendSongMap]);

  const handleUploadClick = () => setShowUploadDestinationModal(true);

  const handleFilesSelected = async (files: File[], destination: UploadDestination) => {
      if (destination.type === 'webdav') {
          if (showToast) showToast(`开始上传 ${files.length} 个文件`, 'info');
          onStartUpload(files, 'webdav', destination.name);
          return;
      }

      const path = destination.sourceId === backend.currentSourceId && activeSource === 'backend'
          ? backend.currentPath || '/'
          : '/';

      try {
          const config = await apiClient.getUploadConfig();
          const softLimitMB = config.softLimitMB || 300;
          const softLimitBytes = softLimitMB * 1024 * 1024;
          const largeFiles = files.filter(file => file.size > softLimitBytes);

          if (largeFiles.length > 0) {
              setUploadConfirmState({ isOpen: true, files, config, sourceId: destination.sourceId, path });
          } else {
              executeUpload(files, destination.sourceId, path);
          }
      } catch (err: any) {
          if (showToast) showToast(`获取上传配置失败: ${err.message}`, 'error');
      }
  };
  
  const executeUpload = (files: File[], sourceId: string, path: string) => {
      if (showToast) showToast(`已将 ${files.length} 个文件加入上传队列，可在"本地与下载"查看进度`, 'info');
      onStartUpload(files, 'backend', `Backend - ${sourceId}`, sourceId, path, () => {
          handleRefresh();
          if (showToast) showToast(`上传成功: ${files.length}个文件`, 'success');
      });
  };

  // --- Source Management Handlers ---

  // Step 1: Request Delete (Opens Modal)
  const handleDeleteClick = (id: string, e: React.MouseEvent) => {
      if (e) {
          e.stopPropagation();
          e.preventDefault();
      }
      setDeleteConfirmState({ isOpen: true, id });
  };

  // Step 2: Execute Delete (Called by Modal)
  const executeDeleteSource = async () => {
      const id = deleteConfirmState.id;
      if (!id) return;

      setDeleteConfirmState({ isOpen: false, id: null }); // Close modal immediately
      setDeletingId(id); // Show spinner

      try {
          await apiClient.deleteStorageSource(id);
          if (showToast) showToast('存储源删除成功', 'success');
          
          // Optimistically remove from list using hook
          removeSource(id);
      } catch (err: any) {
          console.error("Delete failed", err);
          if (showToast) showToast(err.message || '存储源删除失败', 'error');
          // Re-fetch to sync state if failed
          fetchStorageSources();
      } finally {
          setDeletingId(null);
      }
  };

  // A single serial poller serves both cloud views and discovers existing scans.
  const [scanBroadcast, setScanBroadcast] = useState<ScanBroadcastState>({ mode: 'idle' });
  const scanBroadcastRef = useRef(scanBroadcast);
  const scanPoller = useRef<ReturnType<typeof createScanPoller> | null>(null);
  const scanStarting = useRef(false);
  const player = usePlayerContext();
  useEffect(() => {
      const poller = createScanPoller(apiClient.getScanStatus, snapshot => {
          if (scanStarting.current && !snapshot?.isScanning) return;
          const previous = scanBroadcastRef.current;
          const next = nextScanBroadcast(previous, snapshot);
          if (next.mode === 'starting') return;
          scanBroadcastRef.current = next;
          setScanBroadcast(next);
          if (snapshot) {
              setIsScanning(snapshot.isScanning);
              setScanProgress({ count: snapshot.processedCount, current: snapshot.currentFile, sourceId: snapshot.currentSourceId || '' });
              if (previous.snapshot?.isScanning && !snapshot.isScanning) void backendRef.current.refresh();
          }
      });
      scanPoller.current = poller;
      void poller.poll();
      return () => { scanPoller.current = null; poller.dispose(); };
  }, []);
  const startScan = async (sourceId?: string) => {
      if (isScanning || scanStarting.current) return;
      scanStarting.current = true;
      const starting: ScanBroadcastState = { mode: 'starting', previousStartedAt: scanBroadcastRef.current.snapshot?.startedAt };
      scanBroadcastRef.current = starting; setScanBroadcast(starting);
      setIsScanning(true);
      if (showToast) showToast(sourceId ? "正在扫描存储源..." : "库扫描已开始...", "info");

      try {
          if (sourceId) {
              await apiClient.scanSource(sourceId);
          } else {
              await apiClient.scanLibrary();
          }
          // Start polling immediately
          if (scanPoller.current) void scanPoller.current.poll();
      } catch (e) {
          if (!scanPoller.current) return;
          scanBroadcastRef.current = { mode: 'failed' }; setScanBroadcast(scanBroadcastRef.current);
          console.error("Scan failed to start", e);
          if (showToast) showToast("扫描启动失败", "error");
          setIsScanning(false);
      } finally { scanStarting.current = false; }
  };

  // --- Handlers ---

  const handleWebDavConfigSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      if (onSaveWebDavConfig) {
          onSaveWebDavConfig(tempWebDavConfig);
          setShowWebDavConfig(false);
          if (showToast) showToast("WebDAV配置已保存。正在刷新...", "success");
      }
  };

  const getPlayableContext = useCallback(() => {
      return activeSource === 'backend'
         ? displayFiles.map((f: any) => backendSongMap.get(String(f.id))).filter(Boolean) as Song[]
         : displayFiles as Song[];
  }, [activeSource, displayFiles, backendSongMap]);

  const handlePlayWrapper = (song: Song, openPlayer: boolean = false, context?: Song[]) => {
      onPlay(song, openPlayer, context || getPlayableContext(), (updatedSong) => {
          if (activeSource === 'backend') {
              backend.updateSong(updatedSong);
          }
      });
  };
  
  const handleLike = async (song: Song) => {
      if (!onToggleLike) return;
      const result = await onToggleLike(song);
      if (result !== null && result !== undefined && activeSource === 'backend') {
          backend.updateSong({ ...song, isFavorite: result === true });
      }
  };

  const handleBack = () => {
      if (activeSource === 'backend') {
          if (backend.currentPath === '/') {
              onSourceChange(null);
          } else {
              backend.navigateUp(); 
          }
      } else {
          onSourceChange(null);
          setLocalSearchKeyword('');
      }
  };

  // Explicit exit handler for breadcrumbs
  const handleExitSource = () => {
      onSourceChange(null);
      setLocalSearchKeyword('');
  };

  const handleRefresh = async () => {
      setIsRefreshing(true);
      try {
          if (activeSource === 'backend') {
              await backend.refresh();
          } else if (activeSource === 'webdav' && onRefreshWebDav) {
              await onRefreshWebDav();
          }
      } catch (e) {
          console.error("Refresh failed", e);
      } finally {
          setIsRefreshing(false);
      }
  };

  const handleNavigatePath = (path: string) => {
      if (activeSource === 'backend') {
          //backend.navigateToPath(path); 
          if (showToast) showToast(`导航至: ${path}`, 'info');
      } else {
          // For legacy webdav, maybe filter?
          if (showToast) showToast(`文件夹: ${path}`, 'info');
      }
  };

  // --- RENDER 1: Source Selection (The "Youthful" Dashboard) ---
  if (!activeSource) {
      return (
      <>
        <ScanBroadcastPanel state={scanBroadcast} sourceName={storageSources.find(source => String(source.id) === String(scanProgress.sourceId))?.name} playerVisible={!!player.currentSong} />
        <CloudSourceGrid 
            storageSources={storageSources}
            onSelectSource={(id) => {
                backend.enterSource(id);
                onSourceChange('backend');
            }}
            onAddSource={() => setShowAddSourceModal(true)}
            onDeleteSource={handleDeleteClick}
            onScanSource={startScan}
            isScanning={isScanning}
            scanProgress={scanProgress}
            deletingId={deletingId}
            onLegacyWebDavSelect={() => onSourceChange('webdav')}
            onLegacyWebDavConfig={() => setShowWebDavConfig(true)}
            legacyConfigUrl={directConfig.baseUrl}
            // Pass Backend Config Props
            currentApiUrl={backend.configUrl}
            onUpdateApiUrl={(url) => {
                backend.saveConfig(url);
                if (showToast) showToast("API地址已更新", "success");
            }}
            onRefreshSources={() => {
                if (showToast) showToast("正在刷新存储源...", "info");
                fetchStorageSources();
            }}
            isRefreshingSources={storageLoading}
        />

        <AddSourceModal 
            isOpen={showAddSourceModal} 
            onClose={() => setShowAddSourceModal(false)}
            onSuccess={fetchStorageSources} // Triggers hook refresh
            showToast={showToast}
        />

        {/* Legacy WebDAV Config Modal */}
        {showWebDavConfig && (
            <div className="fixed inset-0 z-[100] bg-black/30 backdrop-blur-md flex items-center justify-center p-4">
                 <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 animate-in zoom-in-95 duration-200">
                     <h2 className="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">WebDAV连接</h2>
                     <form onSubmit={handleWebDavConfigSubmit} className="space-y-4">
                         <div>
                             <label className="block text-xs font-bold text-slate-500 uppercase mb-1">服务器地址</label>
                             <input type="text" value={tempWebDavConfig.baseUrl} onChange={e => setTempWebDavConfig({...tempWebDavConfig, baseUrl: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2.5 px-3 text-sm" placeholder="https://dav.example.com/"/>
                         </div>
                         <div className="grid grid-cols-2 gap-4">
                             <div><label className="block text-xs font-bold text-slate-500 uppercase mb-1">用户名</label><input type="text" value={tempWebDavConfig.username} onChange={e => setTempWebDavConfig({...tempWebDavConfig, username: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2.5 px-3 text-sm"/></div>
                             <div><label className="block text-xs font-bold text-slate-500 uppercase mb-1">密码</label><input type="password" value={tempWebDavConfig.password} onChange={e => setTempWebDavConfig({...tempWebDavConfig, password: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2.5 px-3 text-sm"/></div>
                         </div>
                         <div className="flex gap-3 pt-2">
                             <button type="button" onClick={() => setShowWebDavConfig(false)} className="flex-1 py-2.5 text-slate-600 hover:bg-slate-100 rounded-lg font-medium">取消</button>
                             <button type="submit" className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium">保存</button>
                         </div>
                     </form>
                 </div>
            </div>
        )}

        <ConfirmModal 
            isOpen={deleteConfirmState.isOpen}
            onClose={() => setDeleteConfirmState({ isOpen: false, id: null })}
            onConfirm={executeDeleteSource}
            title="删除存储源？"
            message="确定要删除吗？这将从音乐库中移除关联的歌曲。"
            isDanger
            confirmText="删除源"
        />
      </>
    );
  }

  // --- RENDER 3: File List View ---
  return (
    <>
        <ScanBroadcastPanel state={scanBroadcast} sourceName={storageSources.find(source => String(source.id) === String(scanProgress.sourceId))?.name} playerVisible={!!player.currentSong} />
        <UploadDestinationModal
            isOpen={showUploadDestinationModal}
            onClose={() => setShowUploadDestinationModal(false)}
            onFilesSelected={handleFilesSelected}
            sources={storageSources}
            sourcesLoading={storageLoading}
            webDavDestination={directConfig.baseUrl}
            defaultDestination={activeSource === 'backend' && backend.currentSourceId && backend.currentSourceId !== 'all'
                ? { type: 'backend', name: `Backend - ${backend.currentSourceId}`, sourceId: backend.currentSourceId }
                : storageSources[0]
                    ? { type: 'backend', name: storageSources[0].name, sourceId: storageSources[0].id }
                    : { type: 'webdav', name: directConfig.baseUrl }}
        />
        <ConfirmModal 
            isOpen={uploadConfirmState.isOpen}
            onClose={() => setUploadConfirmState({ isOpen: false, files: [], config: null, sourceId: '', path: '' })}
            onConfirm={() => {
                executeUpload(uploadConfirmState.files, uploadConfirmState.sourceId, uploadConfirmState.path);
                setUploadConfirmState({ isOpen: false, files: [], config: null, sourceId: '', path: '' });
            }}
            title="文件较大"
            message={`选中文件中包含超过限制 (${uploadConfirmState.config?.softLimitMB || 300} MB) 的文件。确认要继续上传吗？`}
            confirmText="继续上传"
        />
        
        <CloudFileBrowser 
            activeSource={activeSource === 'backend' ? 'backend' : 'webdav'}
            files={displayFiles}
            songsMap={backendSongMap}
            currentPath={activeSource === 'backend' ? backend.currentPath : '/music/'}
            onNavigate={handleNavigatePath}
            onPlay={handlePlayWrapper}
            onBack={handleBack}
            onExitSource={handleExitSource} // New prop for breadcrumb home
            onRefresh={handleRefresh}
            onUpload={handleUploadClick}
            onScan={() => startScan()}
            isScanning={isScanning}
            scanProgress={scanProgress}
            isRefreshing={isRefreshing}
            isLoading={isSourceLoading}
            hasMore={activeSource === 'backend' && backend.hasMore}
            isLoadingMore={activeSource === 'backend' && backend.isLoadingMore}
            onLoadMore={backend.loadMore}
            onContextMenu={(e, s, ctx) => onContextMenu && onContextMenu(e, s, ctx)}
            currentSongId={currentSongId}
            isPlaying={isPlaying}
            onSort={onSort}
            currentSort={currentSort}
            sortDirection={sortDirection}
            searchQuery={localSearchKeyword}
            setSearchQuery={setLocalSearchKeyword}
            onToggleLike={handleLike}
            favoriteSet={favoriteSet}
            showToast={showToast}
        />
    </>
  );
};
