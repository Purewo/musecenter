import type { CollectionState } from '../types';
import { AccountCollectionStatus } from './profile/AccountCollectionStatus';
import { collectionCaption } from './profile/ProfileCollectionGrid';

import React, { useState, useEffect, useRef } from 'react';
import { Song, DownloadItem, UploadItem } from '../types';
import { 
  Play, 
  Pause, 
  Trash2, 
  CheckCircle2, 
  X, 
  HardDrive,
  UploadCloud,
  FileAudio,
  Globe,
  ArrowUp,
  Activity,
  Zap,
  CloudLightning,
  DownloadCloud,
  Server
} from 'lucide-react';
import { getConfig } from '../utils/webdav';
import { useStorageSources } from '../hooks/useStorageSources';
import { useUploadHistory } from '../hooks/useUploadHistory';
import { LazyImage } from './common/LazyImage';

import { UploadDestination, UploadDestinationModal } from './UploadDestinationModal';
import { useKugouStatus } from '../contexts/WebUpgradeContext';
import { useKugouTransferTasks } from '../hooks/useWebUpgradeQueries';
import { isTransferActive } from '../utils/webUpgradeWorkflows';
import { KugouTransferPanel } from './kugou/KugouTransferPanel';

type TabType = 'downloading' | 'downloaded' | 'uploading' | 'uploaded' | 'cloud_transfer';

interface LocalDownloadsProps {
  initialTab?: TabType;
  confirmedState: CollectionState;
  onRetryDownloads: () => void;

  downloads: DownloadItem[];
  uploads: UploadItem[];
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRemoveDownload: (id: string) => void;
  onPlay: (song: Song) => void;
  onClearCompletedDownloads: () => void;
  onStartUpload: (file: File | File[], destType: 'webdav' | 'backend', destName: string, sourceId?: string, backendPath?: string, onComplete?: () => void) => void;
  onRemoveUpload: (id: string) => void;
  onClearCompletedUploads: () => void;
  showToast?: (msg: string, type?: any) => void;
}

// 1. New Vibrant Stat Card Component
const StatCard = ({ title, value, subtext, icon: Icon, gradient, shadow }: any) => (
    // OPTIMIZATION: replaced transition-all with transition-transform
    <div className={`relative overflow-hidden rounded-[24px] p-5 text-white ${gradient} ${shadow} group hover:scale-[1.02] transition-transform duration-300 cursor-default`}>
        {/* Background Decor */}
        <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity transform group-hover:scale-110 duration-500">
            <Icon size={80} />
        </div>
        
        <div className="relative z-10 flex flex-col justify-between h-full">
            <div className="flex items-center gap-2 mb-1 opacity-90">
                <div className="p-1.5 bg-white/20 rounded-lg backdrop-blur-sm">
                    <Icon size={16} />
                </div>
                <span className="text-xs font-bold uppercase tracking-wider">{title}</span>
            </div>
            <div>
                <div className="text-3xl font-black tracking-tight">{value}</div>
                <div className="text-[10px] font-medium opacity-70 mt-1">{subtext}</div>
            </div>
        </div>
    </div>
);

// 2. New Jelly Tab Component
const JellyTab = ({ label, count, active, onClick, colorClass }: any) => (
    <button 
        onClick={onClick}
        // OPTIMIZATION: transition-all -> transition-[background-color,color,transform,box-shadow]
        className={`
            relative px-5 py-2.5 rounded-full text-sm font-bold transition-[background-color,color,transform,box-shadow] duration-300 flex items-center gap-2 whitespace-nowrap flex-shrink-0
            ${active 
                ? `${colorClass} text-white shadow-lg scale-105` 
                : 'bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700'
            }
        `}
    >
        {label}
        {count > 0 && (
            <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${active ? 'bg-white/30 text-white' : 'bg-slate-100 text-slate-400'}`}>
                {count}
            </span>
        )}
    </button>
);

export const LocalDownloads: React.FC<LocalDownloadsProps> = ({ 
  initialTab = 'downloading', confirmedState, onRetryDownloads,
  downloads, 
  uploads,
  onPause, 
  onResume, 
  onRemoveDownload,
  onPlay,
  onClearCompletedDownloads,
  onStartUpload,
  onRemoveUpload,
  onClearCompletedUploads,
  showToast
}) => {
  const [activeTab, setActiveTab] = useState<TabType>(initialTab);
  const [showDestinationModal, setShowDestinationModal] = useState(false);

  const { sources: storageSources, loading: sourcesLoading } = useStorageSources();
  const { history: backendUploadHistory, fetchHistory: fetchBackendHistory, loading: historyLoading, error: historyError } = useUploadHistory();
  const kugouStatus = useKugouStatus(true);
  const canTransfer = kugouStatus.data?.capabilities.canTransfer === true;
  const kugouTransfers = useKugouTransferTasks(canTransfer);
  const activeCloudTransferCount = (kugouTransfers.data?.list ?? []).filter(isTransferActive).length;
  const autoSwitchedCloudTabRef = useRef(false);

  const downloadingItems = downloads.filter(d => d.status !== 'completed');

  useEffect(() => {
      if (autoSwitchedCloudTabRef.current) return;
      if (initialTab === 'downloading' && activeTab === 'downloading' && downloadingItems.length === 0 && activeCloudTransferCount > 0) {
          autoSwitchedCloudTabRef.current = true;
          setActiveTab('cloud_transfer');
      }
  }, [initialTab, activeTab, downloadingItems.length, activeCloudTransferCount]);
  const completedDownloads = downloads.filter(d => d.status === 'completed' && d.confirmation === 'file_system_access_close');
  
  const uploadingItems = uploads.filter(u => u.status === 'uploading');
  const failedUploads = uploads.filter(u => u.status === 'error');
  const settledKey = uploads.filter(u => u.destinationType === 'backend' && u.status !== 'uploading').map(u => u.id + ':' + u.status).join('|');
  useEffect(() => { if (settledKey) void fetchBackendHistory(); }, [settledKey, fetchBackendHistory]);
  const completedUploads = uploads.filter(u => u.status === 'completed');

  const activeCount = downloadingItems.length + uploads.filter(u => u.status === 'uploading').length + activeCloudTransferCount;

  const config = getConfig();
  const webDavDestination = config.baseUrl;

  useEffect(() => {
      if (activeTab === 'uploaded') {
          fetchBackendHistory();
      }
  }, [activeTab, fetchBackendHistory]);

  const handleUploadClick = () => {
      setShowDestinationModal(true);
  };

  const handleFilesSelected = (files: File[], destination: UploadDestination) => {
      if (showToast) showToast(`已将 ${files.length} 个文件加入上传队列`, 'info');

      if (destination.type === 'webdav') {
          onStartUpload(files, 'webdav', destination.name);
          return;
      }

      onStartUpload(files, 'backend', destination.name, destination.sourceId, '/', () => {
          if (showToast) showToast(`上传成功: ${files.length}个文件`, 'success');
      });
  };

  // --- Bulk Actions ---
  const handleResumeAll = () => {
      let count = 0;
      downloadingItems.forEach(item => {
          if (item.status === 'paused' || item.status === 'error') {
              onResume(item.id);
              count++;
          }
      });
      if (count > 0 && showToast) showToast(`正在恢复 ${count} 个任务`, "success");
  };

  const handlePauseAll = () => {
      let count = 0;
      downloadingItems.forEach(item => {
          if (item.status === 'downloading') {
              onPause(item.id);
              count++;
          }
      });
      if (count > 0 && showToast) showToast(`已暂停 ${count} 个活跃任务`, "info");
  };

  return (
    <div className="flex flex-col h-full bg-slate-50/50 select-none overflow-hidden animate-in fade-in slide-in-from-right-4 duration-300 relative pt-12 md:pt-0">
      
      <UploadDestinationModal
        isOpen={showDestinationModal}
        onClose={() => setShowDestinationModal(false)}
        onFilesSelected={handleFilesSelected}
        sources={storageSources}
        sourcesLoading={sourcesLoading}
        webDavDestination={webDavDestination}
        defaultDestination={storageSources[0] ? {
          type: 'backend',
          name: storageSources[0].name,
          sourceId: storageSources[0].id,
        } : { type: 'webdav', name: webDavDestination }}
      />

      {/* --- VIBRANT HEADER SECTION --- */}
      <div className="px-4 md:px-8 pt-4 md:pt-8 pb-2 shrink-0">
        <div className="flex items-center justify-between mb-6 md:mb-8">
            <h1 className="text-2xl md:text-3xl font-black text-slate-800 flex items-center gap-3">
                <span className="bg-clip-text text-transparent bg-gradient-to-r from-blue-600 to-blue-600">传输中心</span>
            </h1>
            
            {/* Main Action Button */}
            {['uploading', 'uploaded'].includes(activeTab) && (
                <button 
                    onClick={handleUploadClick}
                    className="flex items-center gap-2 bg-gradient-to-r from-emerald-400 to-teal-500 hover:from-emerald-500 hover:to-teal-600 text-white px-4 md:px-6 py-2 md:py-2.5 rounded-full text-xs md:text-sm font-bold transition-all shadow-lg shadow-emerald-200 hover:shadow-xl hover:-translate-y-0.5"
                >
                    <UploadCloud size={18} className="fill-current" /> 
                    <span className="hidden md:inline">上传新文件</span>
                    <span className="md:hidden">上传</span>
                </button>
            )}
        </div>
        
        {/* Animated Stats Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6 mb-6 md:mb-8">
           <StatCard 
              title="已下载" 
              value={collectionCaption(confirmedState)}
              subtext="当前账号在此浏览器已确认保存的记录"
              icon={DownloadCloud}
              gradient="bg-gradient-to-br from-blue-400 to-blue-500"
              shadow="shadow-xl shadow-blue-200"
           />
           <StatCard 
              title="已上传" 
              value={completedUploads.length} 
              subtext="上传至云端的文件"
              icon={CloudLightning}
              gradient="bg-gradient-to-br from-emerald-400 to-teal-500"
              shadow="shadow-xl shadow-emerald-200"
           />
           <StatCard 
              title="活跃任务" 
              value={activeCount} 
              subtext="正在处理"
              icon={Zap}
              gradient="bg-gradient-to-br from-blue-400 to-blue-500"
              shadow="shadow-xl shadow-blue-200"
           />
        </div>

        {/* Jelly Tabs & Controls Row */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
            {/* Tabs Container */}
            <div className="p-1.5 bg-slate-200/60 rounded-full flex gap-1 backdrop-blur-sm overflow-x-auto hide-scrollbar scroll-smooth">
                <JellyTab 
                    label="下载中" 
                    count={downloadingItems.length} 
                    active={activeTab === 'downloading'} 
                    onClick={() => setActiveTab('downloading')} 
                    colorClass="bg-blue-500"
                />
                <JellyTab 
                    label="已完成" 
                    count={completedDownloads.length} 
                    active={activeTab === 'downloaded'} 
                    onClick={() => setActiveTab('downloaded')} 
                    colorClass="bg-blue-500"
                />
                <div className="w-[1px] h-6 bg-slate-300 mx-2 self-center opacity-50 flex-shrink-0"></div>
                <JellyTab 
                    label="上传中" 
                    count={uploadingItems.length} 
                    active={activeTab === 'uploading'} 
                    onClick={() => setActiveTab('uploading')} 
                    colorClass="bg-emerald-500"
                />
                <JellyTab 
                    label="历史上传记录" 
                    count={backendUploadHistory.length} 
                    active={activeTab === 'uploaded'} 
                    onClick={() => setActiveTab('uploaded')} 
                    colorClass="bg-teal-500"
                />
                {canTransfer && (
                    <>
                        <div className="w-[1px] h-6 bg-slate-300 mx-2 self-center opacity-50 flex-shrink-0"></div>
                        <JellyTab
                            label="云端转存"
                            count={activeCloudTransferCount}
                            active={activeTab === 'cloud_transfer'}
                            onClick={() => setActiveTab('cloud_transfer')}
                            colorClass="bg-indigo-500"
                        />
                    </>
                )}
            </div>

            {/* Contextual Actions */}
            <div className="flex items-center gap-3 justify-end">
                {activeTab === 'downloading' && (
                    <>
                        <button 
                            onClick={handleResumeAll}
                            className="p-2.5 rounded-full bg-white text-slate-500 hover:text-blue-600 hover:bg-blue-50 shadow-sm border border-slate-100 transition-colors" 
                            title="全部开始"
                        >
                            <Play size={18} className="fill-current" />
                        </button>
                        <button 
                            onClick={handlePauseAll}
                            className="p-2.5 rounded-full bg-white text-slate-500 hover:text-orange-500 hover:bg-orange-50 shadow-sm border border-slate-100 transition-colors" 
                            title="全部暂停"
                        >
                            <Pause size={18} className="fill-current" />
                        </button>
                    </>
                )}
                
                {activeTab !== 'cloud_transfer' && (
                <button 
                    onClick={() => {
                        if (activeTab === 'downloading') onRemoveDownload('all'); 
                        if (activeTab === 'downloaded') {
                            onClearCompletedDownloads();
                        }
                        if (activeTab === 'uploaded') { // We will just ignore this as backend handles history, but we can clear local stuff just in case
                            onClearCompletedUploads();
                        }
                    }}
                    className="flex items-center gap-2 text-slate-400 hover:text-red-500 px-3 py-2 rounded-full hover:bg-red-50 transition-colors text-xs font-bold"
                >
                    <Trash2 size={16} /> 
                    <span className="inline">清除</span>
                </button>
                )}
            </div>
        </div>
      </div>

      {/* File List Content */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar px-4 md:px-8 pb-32 mt-4">
        
        {/* --- DOWNLOADING VIEW --- */}
        {activeTab === 'downloading' && (
            <div className="space-y-3">
                {downloadingItems.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-64 text-slate-300">
                        <Activity size={64} className="mb-4 text-slate-200" />
                        <p className="font-medium">下载列表空空如也</p>
                    </div>
                ) : (
                    downloadingItems.map((item, index) => (
                        <div key={item.id} className="group relative flex flex-col md:flex-row items-stretch md:items-center h-auto md:h-24 p-3 md:px-6 md:py-0 bg-white hover:bg-blue-50/30 rounded-[24px] shadow-sm border border-slate-100 transition-[background-color,border-color,box-shadow,transform] duration-200 hover:shadow-md hover:border-blue-100">
                            
                            <div className="flex items-center w-full md:w-auto mb-2 md:mb-0">
                                <div className="w-8 text-slate-300 text-xs font-black mr-2 hidden md:block">{(index + 1).toString().padStart(2, '0')}</div>
                                <div className="relative w-12 h-12 md:w-16 md:h-16 rounded-xl md:rounded-2xl bg-slate-100 overflow-hidden mr-4 shrink-0 shadow-inner group-hover:scale-105 transition-transform">
                                    <LazyImage src={item.song.coverUrl} className="w-full h-full object-cover" />
                                </div>
                                
                                {/* Mobile Title Layout */}
                                <div className="flex-1 min-w-0 md:hidden">
                                    <span className="text-sm font-bold text-slate-800 truncate block">{item.song.title}</span>
                                    <span className="text-xs font-bold text-slate-400 block">{item.song.artist}</span>
                                </div>

                                {/* Mobile Actions (Top Right) */}
                                <div className="flex gap-2 md:hidden">
                                    {item.status === 'downloading' ? (
                                        <button onClick={() => onPause(item.id)} className="p-1.5 hover:bg-orange-100 text-slate-400 hover:text-orange-500 rounded-full"><Pause size={16} className="fill-current" /></button>
                                    ) : (
                                        <button disabled={item.status === 'unverified'} aria-label="继续下载" onClick={() => onResume(item.id)} className="p-1.5 hover:bg-blue-100 text-slate-400 hover:text-blue-600 rounded-full"><Play size={16} className="fill-current" /></button>
                                    )}
                                    <button onClick={() => onRemoveDownload(item.id)} className="p-1.5 hover:bg-red-100 text-slate-400 hover:text-red-500 rounded-full"><X size={16} /></button>
                                </div>
                            </div>

                            <div className="flex-1 min-w-0 md:mr-8 flex flex-col justify-center gap-2 md:gap-3">
                                <div className="flex items-center justify-between">
                                    <div className="hidden md:flex items-center gap-3 min-w-0 flex-1 mr-4">
                                        <span className="text-lg font-bold text-slate-800 truncate">{item.song.title}</span>
                                        <span className="text-xs font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-md truncate max-w-[150px]">{item.song.artist}</span>
                                    </div>
                                    <div className="flex items-center gap-4 text-xs font-mono w-full md:w-auto justify-between md:justify-end">
                                         {item.status === 'unverified' ? (
                                             <span className="text-amber-600 font-bold">已交给浏览器，保存未确认</span>
                                         ) : item.status === 'error' ? (
                                             <span className="text-red-500 font-bold">下载失败</span>
                                         ) : item.status === 'paused' ? (
                                             <span className="text-orange-400 font-bold bg-orange-50 px-2 py-1 rounded-md">已暂停</span>
                                         ) : (
                                             <>
                                                <span className="text-blue-500 font-bold">{item.currentSpeed}</span>
                                                <span className="text-slate-300">|</span>
                                                <span className="text-slate-500">{item.downloadedSize} / {item.totalSize}</span>
                                             </>
                                         )}
                                    </div>
                                </div>
                                {/* Progress Bar */}
                                <div className="relative h-1.5 md:h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                                    <div className={`absolute top-0 left-0 h-full rounded-full transition-all duration-300 ease-linear shadow-[0_0_10px_rgba(59,130,246,0.5)] ${item.status === 'paused' ? 'bg-orange-400' : 'bg-gradient-to-r from-blue-400 to-cyan-400'}`} style={{ width: `${item.progress}%` }}></div>
                                </div>
                            </div>

                            {/* Desktop Hover Actions */}
                            <div className="hidden md:flex flex-col gap-2 opacity-0 group-hover:opacity-100 transition-opacity translate-x-2 group-hover:translate-x-0 duration-300">
                                {item.status === 'downloading' ? (
                                    <button onClick={() => onPause(item.id)} className="p-2 hover:bg-orange-100 text-slate-400 hover:text-orange-500 rounded-full transition-colors"><Pause size={18} className="fill-current" /></button>
                                ) : (
                                    <button disabled={item.status === 'unverified'} aria-label="继续下载" onClick={() => onResume(item.id)} className="p-2 hover:bg-blue-100 text-slate-400 hover:text-blue-600 rounded-full transition-colors"><Play size={18} className="fill-current" /></button>
                                )}
                                <button onClick={() => onRemoveDownload(item.id)} className="p-2 hover:bg-red-100 text-slate-400 hover:text-red-500 rounded-full transition-colors"><X size={18} /></button>
                            </div>
                        </div>
                    ))
                )}
            </div>
        )}

        {/* --- DOWNLOADED VIEW --- */}
        {activeTab === 'downloaded' && (
            <div className="mt-2 space-y-2">
                 <AccountCollectionStatus state={confirmedState} onRetry={onRetryDownloads} />
                 {confirmedState.status === 'ready' && completedDownloads.length === 0 && (
                      <div className="flex flex-col items-center justify-center h-64 text-slate-300">
                        <HardDrive size={64} className="mb-4 text-slate-200" />
                        <p className="font-medium">暂无已确认保存记录</p>
                      </div>
                 )}
                 {(confirmedState.status === 'ready' ? completedDownloads : []).map((item, index) => (
                     <div 
                        key={item.id} 
                        className="group flex items-center h-16 md:h-20 px-3 md:px-6 bg-white hover:bg-white rounded-[20px] transition-transform duration-200 cursor-default border border-transparent hover:border-slate-100 hover:shadow-lg hover:-translate-y-0.5 active:bg-slate-50"
                     >
                         <div className="w-8 text-center text-xs text-slate-300 font-black shrink-0 hidden md:block">{(index + 1).toString().padStart(2, '0')}</div>
                         <div className="flex-1 flex items-center gap-4 md:gap-5 overflow-hidden pr-2 md:pr-4 min-w-0">
                            <div className="relative w-10 h-10 md:w-12 md:h-12 shrink-0 rounded-lg md:rounded-xl overflow-hidden bg-slate-100 shadow-sm group-hover:shadow-md transition-all">
                                <LazyImage src={item.song.coverUrl} className="w-full h-full object-cover" />
                            </div>
                            <div className="min-w-0 flex flex-col justify-center">
                                <div className="font-bold text-slate-800 text-sm truncate group-hover:text-blue-600 transition-colors">{item.song.title}</div>
                                <div className="text-xs text-slate-400 font-medium truncate mt-0.5">{item.song.artist}</div>
                            </div>
                         </div>
                         <div className="w-1/3 text-xs font-medium text-slate-400 truncate hidden md:block">{item.song.album}</div>
                         <div className="w-auto md:w-24 text-right text-[10px] md:text-xs font-mono text-slate-400 bg-slate-50 px-2 py-1 rounded-md">{item.totalSize}</div>
                         <div className="w-12 md:w-20 flex items-center justify-end pl-2 md:pl-4 opacity-100 md:opacity-0 group-hover:opacity-100 transition-opacity">
                            <button onClick={(e) => { e.stopPropagation(); onRemoveDownload(item.id); }} className="text-slate-300 hover:text-red-500 p-2 rounded-full hover:bg-red-50 transition-colors"><Trash2 size={18}/></button>
                         </div>
                     </div>
                 ))}
            </div>
        )}

        {/* --- UPLOADING VIEW --- */}
        {activeTab === 'uploading' && (
             <div className="space-y-3">
                {failedUploads.length > 0 && <div className="p-4 bg-red-50 text-red-600 rounded-2xl">{failedUploads.length} 项失败或结果未确认，请在历史上传记录中查看</div>}
                {uploadingItems.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-64 text-slate-300">
                        <CloudLightning size={64} className="mb-4 text-slate-200" />
                        <p className="font-medium">准备起飞 (就绪)</p>
                    </div>
                ) : (
                    uploadingItems.map((item, index) => (
                        <div key={item.id} className="group relative flex flex-col md:flex-row items-stretch md:items-center h-auto md:h-24 p-3 md:px-6 md:py-0 bg-white hover:bg-emerald-50/30 rounded-[24px] shadow-sm border border-slate-100 transition-[background-color,border-color,box-shadow,transform] duration-200 hover:shadow-md hover:border-emerald-100">
                             <div className="flex items-center mb-2 md:mb-0">
                                <div className="w-8 text-slate-300 text-xs font-black mr-2 hidden md:block">{(index + 1).toString().padStart(2, '0')}</div>
                                <div className="relative w-12 h-12 md:w-16 md:h-16 rounded-xl md:rounded-2xl bg-emerald-50 flex items-center justify-center mr-4 shrink-0 border border-emerald-100 text-emerald-500 shadow-sm group-hover:scale-105 transition-transform">
                                    <FileAudio size={24} />
                                </div>
                                <div className="flex-1 md:hidden min-w-0">
                                    <span className="text-sm font-bold text-slate-800 truncate block">{item.fileName}</span>
                                    <span className="text-[10px] text-slate-400 block">{item.destination}</span>
                                </div>
                                <button onClick={() => onRemoveUpload(item.id)} className="p-1.5 text-slate-300 hover:text-red-500 ml-2 rounded-full hover:bg-red-50 md:hidden"><X size={16} /></button>
                             </div>

                             <div className="flex-1 min-w-0 md:mr-8 flex flex-col justify-center gap-2 md:gap-3">
                                <div className="flex items-center justify-between">
                                    <div className="hidden md:flex flex-col max-w-[60%]">
                                        <span className="text-base font-bold text-slate-800 truncate">{item.fileName}</span>
                                        <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-bold bg-slate-50 px-2 py-0.5 rounded-md self-start mt-1">
                                            <Globe size={10} /> {item.destination}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-3 text-xs font-mono w-full md:w-auto justify-between md:justify-end">
                                         {item.status === 'error' ? (
                                             <span className="text-red-500 font-bold bg-red-50 px-2 py-1 rounded max-w-full truncate" title={item.error || '上传失败'}>
                                                 远端写入失败：{item.error || '上传失败'}
                                             </span>
                                         ) : (
                                             <><span className="text-emerald-500 font-bold">{item.currentSpeed}</span><span className="text-slate-300">|</span><span className="text-slate-500">{item.uploadedSize}/{item.totalSize}</span></>
                                         )}
                                    </div>
                                </div>
                                <div className="relative h-1.5 md:h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                                    <div className={`absolute top-0 left-0 h-full rounded-full transition-all duration-300 ease-linear shadow-[0_0_10px_rgba(16,185,129,0.5)] ${item.status === 'error' ? 'bg-red-500' : 'bg-gradient-to-r from-emerald-400 to-green-500'}`} style={{ width: `${item.progress}%` }}></div>
                                </div>
                             </div>
                             <button onClick={() => onRemoveUpload(item.id)} className="p-2 text-slate-300 hover:text-red-500 ml-4 rounded-full hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-all hidden md:block"><X size={20} /></button>
                        </div>
                    ))
                )}
             </div>
        )}

        {/* --- UPLOADED VIEW --- */}
        {activeTab === 'uploaded' && (
             <div className="mt-2 space-y-2">
                 <button className="text-sm text-emerald-600 px-3 py-2" onClick={() => void fetchBackendHistory()}>刷新历史记录</button>
                 {historyError && <p role="alert" className="text-sm text-red-500">{historyError}</p>}
                 {failedUploads.map(item => <div key={item.id} className="p-4 bg-red-50 text-red-600 rounded-2xl">
                     <b>{item.fileName}</b> · {item.outcome === 'unconfirmed' ? '结果未确认' : '上传失败'}
                     <p className="text-xs break-words">{item.error}</p>
                     <button onClick={() => onRemoveUpload(item.id)} className="text-xs mt-2">移除本地提示</button>
                 </div>)}
                 {historyLoading && backendUploadHistory.length === 0 && completedUploads.length === 0 ? (
                      <div className="flex justify-center items-center h-64 text-slate-400">Loading history...</div>
                 ) : backendUploadHistory.length === 0 && completedUploads.length === 0 && failedUploads.length === 0 ? (
                      <div className="flex flex-col items-center justify-center h-64 text-slate-300">
                        <CheckCircle2 size={64} className="mb-4 text-slate-200" />
                        <p className="font-medium">暂无上传记录</p>
                      </div>
                 ) : (
                     <div className="space-y-2">
                         {backendUploadHistory.map((item, index) => (
                             <div key={item.id} className="group flex items-center h-16 md:h-20 px-3 md:px-6 bg-white hover:bg-white rounded-[20px] transition-transform duration-200 cursor-default border border-transparent hover:border-slate-100 hover:shadow-lg hover:-translate-y-0.5">
                                 <div className="w-8 text-center text-xs text-slate-300 font-black shrink-0 hidden md:block">{(index + 1).toString().padStart(2, '0')}</div>
                                 <div className="flex-1 flex items-center gap-4 md:gap-5 overflow-hidden pr-2 md:pr-4 min-w-0">
                                    <div className={`relative w-10 h-10 md:w-12 md:h-12 shrink-0 rounded-lg md:rounded-xl flex items-center justify-center shadow-sm border ${item.status === 'success' ? 'bg-emerald-50 text-emerald-500 border-emerald-100' : 'bg-red-50 text-red-500 border-red-100'}`}>
                                        {item.status === 'success' ? <CheckCircle2 size={20} /> : <Activity size={20} />}
                                    </div>
                                    <div className="min-w-0 flex flex-col">
                                        <div className={`font-bold text-sm truncate transition-colors ${item.status === 'success' ? 'text-slate-800' : 'text-red-600'}`}>{item.filename || '未知文件'}</div>
                                        {item.error && <div className="text-[10px] text-red-400 truncate">{item.error}</div>}
                                    </div>
                                 </div>
                                 <div className="w-1/4 text-xs font-bold text-slate-400 bg-slate-50 px-2 py-1 rounded-md truncate hidden md:flex items-center gap-1 w-auto max-w-[150px]"><Globe size={12} className="text-slate-300"/> {item.kind === 'song' ? '歌曲' : '歌词'}</div>
                                 <div className="w-auto md:w-24 text-right text-[10px] md:text-xs font-mono text-slate-400">{item.fileSize ? (item.fileSize / 1024 / 1024).toFixed(2) + ' MB' : '-'}</div>
                             </div>
                         ))}
                         {completedUploads.filter(u => u.destinationType === 'webdav' || !backendUploadHistory.some(h => h.status === 'success' && h.songId != null && String(h.songId) === u.songId && h.sourceId != null && String(h.sourceId) === u.sourceId)).map((item, index) => (
                             <div key={item.id} className="group flex items-center h-16 md:h-20 px-3 md:px-6 bg-white hover:bg-white rounded-[20px] transition-transform duration-200 cursor-default border border-transparent hover:border-slate-100 hover:shadow-lg hover:-translate-y-0.5 opacity-60">
                                 <div className="w-8 text-center text-xs text-slate-300 font-black shrink-0 hidden md:block">-</div>
                                 <div className="flex-1 flex items-center gap-4 md:gap-5 overflow-hidden pr-2 md:pr-4 min-w-0">
                                    <div className="relative w-10 h-10 md:w-12 md:h-12 shrink-0 rounded-lg md:rounded-xl bg-slate-50 flex items-center justify-center text-slate-500 shadow-sm border border-slate-100"><CheckCircle2 size={20} /></div>
                                    <div className="min-w-0 font-bold text-slate-800 text-sm truncate transition-colors">{item.fileName}</div>
                                 </div>
                                 <div className="w-1/4 text-xs font-bold text-slate-400 bg-slate-50 px-2 py-1 rounded-md truncate hidden md:flex items-center gap-1 w-auto max-w-[150px]"><Globe size={12} className="text-slate-300"/> {item.destination} · 已确认成功</div>
                                 <div className="w-auto md:w-24 text-right text-[10px] md:text-xs font-mono text-slate-400">{item.totalSize}</div>
                                 <div className="w-12 md:w-20 flex items-center justify-end pl-2 md:pl-4 opacity-100 md:opacity-0 group-hover:opacity-100 transition-opacity">
                                    <button onClick={() => onRemoveUpload(item.id)} className="text-slate-300 hover:text-red-500 p-2 rounded-full hover:bg-red-50 transition-colors"><Trash2 size={18}/></button>
                                 </div>
                             </div>
                         ))}
                     </div>
                 )}
             </div>
        )}

        {/* --- CLOUD TRANSFER VIEW --- */}
        {activeTab === 'cloud_transfer' && (
            <KugouTransferPanel
                isOpen={activeTab === 'cloud_transfer'}
                canTransfer={canTransfer}
                onPlay={onPlay}
                showToast={showToast}
            />
        )}

      </div>
    </div>
  );
};
