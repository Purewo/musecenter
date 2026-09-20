
import { useState, useCallback } from 'react';
import { UploadItem } from '../types';
import { uploadFileToWebDav, getConfig } from '../utils/webdav';
import { formatSize } from '../utils/formatters';
import { apiClient } from '../utils/apiClient';

export const useUploads = () => {
  const [uploadQueue, setUploadQueue] = useState<UploadItem[]>([]);

    const startUpload = async (fileOrFiles: File | File[], destinationType: 'webdav' | 'backend', destinationName: string, sourceId?: string, backendPath?: string, onComplete?: () => void) => {
        const files = Array.isArray(fileOrFiles) ? fileOrFiles : [fileOrFiles];
        
        const newItems: UploadItem[] = files.map((f, i) => ({
            id: `up-${Date.now()}-${i}-${f.name}`,
            file: f,
            fileName: f.name,
            progress: 0,
            status: 'uploading',
            currentSpeed: '等待中...',
            uploadedSize: '0 MB',
            totalSize: formatSize(f.size),
            destination: destinationName,
            destinationType: destinationType
        }));

        setUploadQueue(prev => [...newItems, ...prev]);

        const uploadTask = async (item: UploadItem) => {
            const progressCallback = (loaded: number, total: number) => {
                // Browser progress only measures bytes sent to the local API.
                // Hold below 100% until the API confirms remote persistence.
                const progress = total > 0 ? Math.min(95, (loaded / total) * 95) : 0;
                setUploadQueue(prev => prev.map(u => u.id === item.id ? {
                    ...u,
                    progress,
                    currentSpeed: '发送中',
                    uploadedSize: formatSize(Math.min(loaded, item.file.size)),
                } : u));
            };

            try {
                if (destinationType === 'webdav') {
                    await uploadFileToWebDav(item.file, progressCallback);
                } else if (destinationType === 'backend' && sourceId !== undefined) {
                    await apiClient.uploadSongAudio(item.file, sourceId, backendPath || '/', (e: ProgressEvent) => {
                        if (e.lengthComputable) {
                            progressCallback(e.loaded, e.total);
                        }
                    });
                } else {
                    throw new Error("Invalid upload destination type");
                }

                setUploadQueue(prev => prev.map(u => {
                    if (u.id === item.id) {
                        return {
                            ...u,
                            progress: 100,
                            status: 'completed',
                            currentSpeed: '',
                            uploadedSize: formatSize(item.file.size),
                            error: undefined,
                        };
                    }
                    return u;
                }));
                return true;
            } catch (e) {
                console.error("Upload failed for " + item.fileName, e);
                const message = e instanceof Error ? e.message : String(e || '上传失败');
                setUploadQueue(prev => prev.map(u => {
                    if (u.id === item.id) {
                        return { ...u, status: 'error', currentSpeed: '失败', error: message };
                    }
                    return u;
                }));
                return false;
            }
        };

        // Run concurrently, but browser constraints to 6 max
        Promise.all(newItems.map(uploadTask)).then(results => {
            if (onComplete && results.every(Boolean)) {
                onComplete();
            }
        });
    };

  const removeUpload = (id: string) => {
      setUploadQueue(prev => prev.filter(u => u.id !== id));
  };

  const clearCompleted = () => {
      setUploadQueue(prev => prev.filter(u => u.status !== 'completed'));
  };

  return {
      uploadQueue,
      startUpload,
      removeUpload,
      clearCompleted
  };
};
