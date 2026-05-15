
import React, { useState, useRef, useEffect } from 'react';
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

type TabType = 'downloading' | 'downloaded' | 'uploading' | 'uploaded';

interface LocalDownloadsProps {
  downloads: DownloadItem[];
  uploads: UploadItem[];
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRemoveDownload: (id: string) => void;
  onPlay: (song: Song) => void;
  onClearCompletedDownloads: () => void;
  onStartUpload: (file: File, destType: 'webdav' | 'backend', destName: string, sourceId?: string, backendPath?: string, onComplete?: () => void) => void;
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
  const [activeTab, setActiveTab] = useState<TabType>('downloading');
  const [showDestinationModal, setShowDestinationModal] = useState(false);
  const [selectedDestination, setSelectedDestination] = useState<string>('webdav');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { sources: storageSources, loading: sourcesLoading } = useStorageSources();
  const { history: backendUploadHistory, fetchHistory: fetchBackendHistory, loading: historyLoading } = useUploadHistory();

  const downloadingItems = downloads.filter(d => d.status !== 'completed');
  const completedDownloads = downloads.filter(d => d.status === 'completed');
  
  const uploadingItems = uploads.filter(u => u.status !== 'completed');
  const completedUploads = uploads.filter(u => u.status === 'completed');

  const activeCount = downloadingItems.length + uploadingItems.length;

  const config = getConfig();
  const webDavDestination = config.baseUrl;

  useEffect(() => {
      if (activeTab === 'uploaded') {
          fetchBackendHistory();
      }
  }, [activeTab, fetchBackendHistory]);

  const handleUploadClick = () => {
      // Set default to first available backend source if available, otherwise webdav
      if (storageSources && storageSources.length > 0 && selectedDestination === 'webdav') {
          setSelectedDestination(`backend:${storageSources[0].id}`);
      }
      setShowDestinationModal(true);
  };

  const handleDestinationConfirm = () => {
      setShowDestinationModal(false);
      fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files.length > 0) {
          const files = Array.from(e.target.files);
          if (showToast) showToast(`已将 ${files.length} 个文件加入上传队列`, 'info');
          
          if (selectedDestination === 'webdav') {
              onStartUpload(files, 'webdav', `WebDAV - ${webDavDestination}`);
          } else if (selectedDestination.startsWith('backend:')) {
              const sourceId = selectedDestination.split(':')[1];
              const source = storageSources.find(s => s.id === sourceId);
              onStartUpload(files, 'backend', `Backend - ${source?.name || sourceId}`, sourceId, '/', () => {
                  if (showToast) showToast(`上传成功: ${files.length}个文件`, 'success');
              });
          }
      }
      if (e.target.value) e.target.value = '';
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
      
      <input type="file" multiple ref={fileInputRef} className="hidden" onChange={handleFileChange} />

      {/* Destination Modal */}
      {showDestinationModal && (
          <div className="absolute inset-0 z-50 bg-black/20 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="bg-white rounded-[32px] shadow-2xl p-8 w-full max-w-sm md:w-96 animate-in zoom-in-95 duration-200 border border-white/60">
                  <h3 className="text-xl font-black text-slate-800 mb-6 flex items-center gap-3">
                      <div className="p-2 bg-emerald-100 text-emerald-600 rounded-xl"><UploadCloud size={24} /></div>
                      选择目标位置
                  </h3>
                  
                  <div className="space-y-3 mb-8 max-h-[40vh] overflow-y-auto custom-scrollbar pr-2">
                       {/* Backend Sources */}
                       {sourcesLoading ? (
                           <div className="text-center py-4 text-sm text-slate-400">Loading sources...</div>
                       ) : (
                           storageSources.map(source => (
                               <div 
                                   key={source.id}
                                   onClick={() => setSelectedDestination(`backend:${source.id}`)}
                                   className={`p-4 border-2 rounded-2xl cursor-pointer flex items-center justify-between group transition-colors ${
                                       selectedDestination === `backend:${source.id}`
                                       ? 'border-blue-400 bg-gradient-to-r from-blue-50 to-white' 
                                       : 'border-slate-100 hover:border-slate-200 bg-white'
                                   }`}
                               >
                                   <div className="flex items-center gap-4">
                                       <div className={`p-2 rounded-full shadow-sm ${selectedDestination === `backend:${source.id}` ? 'bg-white text-blue-500' : 'bg-slate-50 text-slate-500'}`}>
                                           <Server size={20} />
                                       </div>
                                       <div className="flex flex-col">
                                           <span className="text-sm font-bold text-slate-700">{source.name}</span>
                                           <span className="text-[10px] text-slate-400 font-mono truncate max-w-[150px] uppercase">API Server</span>
                                       </div>
                                   </div>
                                   <div className={`w-5 h-5 rounded-full border-[3px] shadow-sm ${
                                       selectedDestination === `backend:${source.id}`
                                       ? 'border-blue-500 bg-blue-500' 
                                       : 'border-slate-300 bg-transparent'
                                   }`}></div>
                               </div>
                           ))
                       )}

                       {/* WebDAV Fallback */}
                       <div 
                           onClick={() => setSelectedDestination('webdav')}
                           className={`p-4 border-2 rounded-2xl cursor-pointer flex items-center justify-between group transition-colors ${
                               selectedDestination === 'webdav'
                               ? 'border-blue-400 bg-gradient-to-r from-blue-50 to-white' 
                               : 'border-slate-100 hover:border-slate-200 bg-white'
                           }`}
                       >
                           <div className="flex items-center gap-4">
                               <div className={`p-2 rounded-full shadow-sm ${selectedDestination === 'webdav' ? 'bg-white text-blue-500' : 'bg-slate-50 text-slate-500'}`}><Globe size={20} /></div>
                               <div className="flex flex-col">
                                   <span className="text-sm font-bold text-slate-700">WebDAV 服务器</span>
                                   <span className="text-[10px] text-slate-400 font-mono truncate max-w-[150px]">{webDavDestination}</span>
                               </div>
                           </div>
                           <div className={`w-5 h-5 rounded-full border-[3px] shadow-sm ${
                               selectedDestination === 'webdav'
                               ? 'border-blue-500 bg-blue-500' 
                               : 'border-slate-300 bg-transparent'
                           }`}></div>
                       </div>
                       
                       <div className="p-4 border-2 border-slate-100 bg-slate-50 rounded-2xl opacity-60 flex items-center gap-4 grayscale pointer-events-none">
                            <div className="bg-white p-2 rounded-full shadow-sm text-slate-400"><HardDrive size={20} /></div>
                            <span className="text-sm font-bold text-slate-500">本地缓存 (不可用)</span>
                       </div>
                  </div>

                  <div className="flex gap-4">
                      <button 
                        onClick={() => setShowDestinationModal(false)}
                        className="flex-1 py-3 rounded-xl text-slate-500 hover:bg-slate-100 font-bold text-sm transition-colors"
                      >
                          取消
                      </button>
                      <button 
                        onClick={handleDestinationConfirm}
                        className="flex-[2] py-3 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 hover:from-emerald-500 hover:to-teal-600 text-white font-bold text-sm shadow-lg shadow-emerald-200 transform hover:scale-[1.02] transition-transform"
                      >
                          确认
                      </button>
                  </div>
              </div>
          </div>
      )}

      {/* --- VIBRANT HEADER SECTION --- */}
      <div className="px-4 md:px-8 pt-4 md:pt-8 pb-2 shrink-0">
        <div className="flex items-center justify-between mb-6 md:mb-8">
            <h1 className="text-2xl md:text-3xl font-black text-slate-800 flex items-center gap-3">
                <span className="bg-clip-text text-transparent bg-gradient-to-r from-blue-600 to-violet-600">传输中心</span>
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
              value={completedDownloads.length} 
              subtext="本地存储的歌曲总数"
              icon={DownloadCloud}
              gradient="bg-gradient-to-br from-blue-400 to-indigo-500"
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
              gradient="bg-gradient-to-br from-violet-400 to-fuchsia-500"
              shadow="shadow-xl shadow-fuchsia-200"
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
                    colorClass="bg-indigo-500"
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
                
                {activeTab === 'downloaded' && (
                     <button className="flex items-center gap-2 bg-white hover:bg-blue-50 text-slate-600 hover:text-blue-600 px-4 py-2 rounded-full text-xs font-bold transition-colors border border-slate-200 shadow-sm">
                        <Play size={14} className="fill-current" /> 播放全部
                    </button>
                )}
                
                <button 
                    onClick={() => {
                        if (activeTab === 'downloading') onRemoveDownload('all'); 
                        if (activeTab === 'downloaded') {
                            onClearCompletedDownloads();
                            if (showToast) showToast("下载历史记录已清除", "info");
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
                                        <button onClick={() => onResume(item.id)} className="p-1.5 hover:bg-blue-100 text-slate-400 hover:text-blue-600 rounded-full"><Play size={16} className="fill-current" /></button>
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
                                         {item.status === 'paused' ? (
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
                                    <button onClick={() => onResume(item.id)} className="p-2 hover:bg-blue-100 text-slate-400 hover:text-blue-600 rounded-full transition-colors"><Play size={18} className="fill-current" /></button>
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
                 {completedDownloads.length === 0 && (
                      <div className="flex flex-col items-center justify-center h-64 text-slate-300">
                        <HardDrive size={64} className="mb-4 text-slate-200" />
                        <p className="font-medium">库中为空</p>
                      </div>
                 )}
                 {completedDownloads.map((item, index) => (
                     <div 
                        key={item.id} 
                        onDoubleClick={() => onPlay(item.song)} 
                        onClick={() => onPlay(item.song)}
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
                                        {item.status === 'error' ? <span className="text-red-500 font-bold bg-red-50 px-2 py-1 rounded">失败</span> : <><span className="text-emerald-500 font-bold">{item.currentSpeed}</span><span className="text-slate-300">|</span><span className="text-slate-500">{item.uploadedSize}/{item.totalSize}</span></>}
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
                 {historyLoading && backendUploadHistory.length === 0 ? (
                      <div className="flex justify-center items-center h-64 text-slate-400">Loading history...</div>
                 ) : backendUploadHistory.length === 0 && completedUploads.length === 0 ? (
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
                         {completedUploads.filter(u => u.destinationType === 'webdav').map((item, index) => (
                             <div key={item.id} className="group flex items-center h-16 md:h-20 px-3 md:px-6 bg-white hover:bg-white rounded-[20px] transition-transform duration-200 cursor-default border border-transparent hover:border-slate-100 hover:shadow-lg hover:-translate-y-0.5 opacity-60">
                                 <div className="w-8 text-center text-xs text-slate-300 font-black shrink-0 hidden md:block">-</div>
                                 <div className="flex-1 flex items-center gap-4 md:gap-5 overflow-hidden pr-2 md:pr-4 min-w-0">
                                    <div className="relative w-10 h-10 md:w-12 md:h-12 shrink-0 rounded-lg md:rounded-xl bg-slate-50 flex items-center justify-center text-slate-500 shadow-sm border border-slate-100"><CheckCircle2 size={20} /></div>
                                    <div className="min-w-0 font-bold text-slate-800 text-sm truncate transition-colors">{item.fileName}</div>
                                 </div>
                                 <div className="w-1/4 text-xs font-bold text-slate-400 bg-slate-50 px-2 py-1 rounded-md truncate hidden md:flex items-center gap-1 w-auto max-w-[150px]"><Globe size={12} className="text-slate-300"/> {item.destination}</div>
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

      </div>
    </div>
  );
};
