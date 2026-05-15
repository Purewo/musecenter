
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
            let lastUpdate = Date.now();
            let lastLoaded = 0;

            const progressCallback = (loaded: number, total: number) => {
                const now = Date.now();
                if (now - lastUpdate > 100 || loaded === total) {
                    const timeDiff = (now - lastUpdate) / 1000;
                    const bytesDiff = loaded - lastLoaded;
                    const speedBytes = bytesDiff / timeDiff;
                    const speedStr = formatSize(speedBytes) + '/S';
                    
                    const progress = (loaded / total) * 100;

                    setUploadQueue(prev => prev.map(u => {
                        if (u.id === item.id) {
                            return {
                                ...u,
                                progress,
                                currentSpeed: speedStr,
                                uploadedSize: formatSize(Math.min(loaded, item.file.size)),
                            };
                        }
                        return u;
                    }));

                    lastUpdate = now;
                    lastLoaded = loaded;
                }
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
                            uploadedSize: formatSize(item.file.size)
                        };
                    }
                    return u;
                }));
            } catch (e) {
                console.error("Upload failed for " + item.fileName, e);
                setUploadQueue(prev => prev.map(u => {
                    if (u.id === item.id) {
                        return { ...u, status: 'error', currentSpeed: 'Failed' };
                    }
                    return u;
                }));
            }
        };

        // Run concurrently, but browser constraints to 6 max
        Promise.allSettled(newItems.map(uploadTask)).then(() => {
            if (onComplete) {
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
