import React, { useEffect, useRef, useState } from 'react';
import { Globe, HardDrive, Server, UploadCloud } from 'lucide-react';
import { StorageSource } from '../types';

export type UploadDestination =
  | { type: 'webdav'; name: string }
  | { type: 'backend'; name: string; sourceId: string };

interface UploadDestinationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onFilesSelected: (files: File[], destination: UploadDestination) => void;
  sources: StorageSource[];
  sourcesLoading?: boolean;
  webDavDestination: string;
  defaultDestination?: UploadDestination;
}

const destinationKey = (destination?: UploadDestination) => {
  if (destination?.type === 'backend') return `backend:${destination.sourceId}`;
  return 'webdav';
};

export const UploadDestinationModal: React.FC<UploadDestinationModalProps> = ({
  isOpen,
  onClose,
  onFilesSelected,
  sources,
  sourcesLoading = false,
  webDavDestination,
  defaultDestination,
}) => {
  const [selectedDestination, setSelectedDestination] = useState('webdav');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const preferred = destinationKey(defaultDestination);
    if (preferred === 'webdav' || sources.some(source => `backend:${source.id}` === preferred)) {
      setSelectedDestination(preferred);
    } else if (sources.length > 0) {
      setSelectedDestination(`backend:${sources[0].id}`);
    } else {
      setSelectedDestination('webdav');
    }
  }, [defaultDestination, isOpen, sources]);

  const handleConfirm = () => {
    onClose();
    fileInputRef.current?.click();
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    const sourceId = selectedDestination.startsWith('backend:')
      ? selectedDestination.slice('backend:'.length)
      : '';
    const source = sourceId ? sources.find(item => item.id === sourceId) : undefined;

    if (files.length > 0 && (selectedDestination === 'webdav' || source)) {
      const destination: UploadDestination = source
        ? { type: 'backend', name: `Backend - ${source.name}`, sourceId: source.id }
        : { type: 'webdav', name: `WebDAV - ${webDavDestination}` };
      onFilesSelected(files, destination);
    }

    event.target.value = '';
  };

  if (!isOpen) {
    return (
      <input
        type="file"
        multiple
        ref={fileInputRef}
        className="hidden"
        onChange={handleFileChange}
      />
    );
  }

  return (
    <>
      <input
        type="file"
        multiple
        ref={fileInputRef}
        className="hidden"
        onChange={handleFileChange}
      />
      <div className="absolute inset-0 z-50 bg-black/20 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="bg-white rounded-[32px] shadow-2xl p-8 w-full max-w-sm md:w-96 animate-in zoom-in-95 duration-200 border border-white/60">
          <h3 className="text-xl font-black text-slate-800 mb-6 flex items-center gap-3">
            <div className="p-2 bg-emerald-100 text-emerald-600 rounded-xl"><UploadCloud size={24} /></div>
            选择上传目标
          </h3>

          <div className="space-y-3 mb-8 max-h-[40vh] overflow-y-auto custom-scrollbar pr-2">
            {sourcesLoading ? (
              <div className="text-center py-4 text-sm text-slate-400">正在加载数据源...</div>
            ) : (
              sources.map(source => {
                const key = `backend:${source.id}`;
                const selected = selectedDestination === key;
                return (
                  <button
                    type="button"
                    key={source.id}
                    onClick={() => setSelectedDestination(key)}
                    className={`w-full p-4 border-2 rounded-2xl cursor-pointer flex items-center justify-between group transition-colors text-left ${
                      selected
                        ? 'border-blue-400 bg-gradient-to-r from-blue-50 to-white'
                        : 'border-slate-100 hover:border-slate-200 bg-white'
                    }`}
                  >
                    <span className="flex items-center gap-4">
                      <span className={`p-2 rounded-full shadow-sm ${selected ? 'bg-white text-blue-500' : 'bg-slate-50 text-slate-500'}`}>
                        <Server size={20} />
                      </span>
                      <span className="flex flex-col">
                        <span className="text-sm font-bold text-slate-700">{source.name}</span>
                        <span className="text-[10px] text-slate-400 font-mono truncate max-w-[150px] uppercase">API Server</span>
                      </span>
                    </span>
                    <span className={`w-5 h-5 rounded-full border-[3px] shadow-sm ${selected ? 'border-blue-500 bg-blue-500' : 'border-slate-300 bg-transparent'}`} />
                  </button>
                );
              })
            )}

            <button
              type="button"
              onClick={() => setSelectedDestination('webdav')}
              className={`w-full p-4 border-2 rounded-2xl cursor-pointer flex items-center justify-between group transition-colors text-left ${
                selectedDestination === 'webdav'
                  ? 'border-blue-400 bg-gradient-to-r from-blue-50 to-white'
                  : 'border-slate-100 hover:border-slate-200 bg-white'
              }`}
            >
              <span className="flex items-center gap-4">
                <span className={`p-2 rounded-full shadow-sm ${selectedDestination === 'webdav' ? 'bg-white text-blue-500' : 'bg-slate-50 text-slate-500'}`}>
                  <Globe size={20} />
                </span>
                <span className="flex flex-col">
                  <span className="text-sm font-bold text-slate-700">WebDAV 服务器</span>
                  <span className="text-[10px] text-slate-400 font-mono truncate max-w-[150px]">{webDavDestination}</span>
                </span>
              </span>
              <span className={`w-5 h-5 rounded-full border-[3px] shadow-sm ${selectedDestination === 'webdav' ? 'border-blue-500 bg-blue-500' : 'border-slate-300 bg-transparent'}`} />
            </button>

            <div className="p-4 border-2 border-slate-100 bg-slate-50 rounded-2xl opacity-60 flex items-center gap-4 grayscale">
              <div className="bg-white p-2 rounded-full shadow-sm text-slate-400"><HardDrive size={20} /></div>
              <span className="text-sm font-bold text-slate-500">本地缓存（不可用）</span>
            </div>
          </div>

          <div className="flex gap-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 rounded-xl text-slate-500 hover:bg-slate-100 font-bold text-sm transition-colors"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={sourcesLoading && sources.length === 0}
              className="flex-[2] py-3 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 hover:from-emerald-500 hover:to-teal-600 text-white font-bold text-sm shadow-lg shadow-emerald-200 transform hover:scale-[1.02] transition-transform disabled:opacity-50 disabled:cursor-not-allowed"
            >
              选择文件
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
