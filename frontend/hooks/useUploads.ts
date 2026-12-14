import { UploadOutcomeError } from '../utils/uploadOutcome';

import { useState, useRef, useEffect } from 'react';
import { UploadItem } from '../types';
import { uploadFileToWebDav } from '../utils/webdav';
import { formatSize } from '../utils/formatters';
import { apiClient } from '../utils/apiClient';

import { accountSession } from '../utils/accountSession';
import { useAccountSession } from './useAccountSession';

export const useUploads = () => {
  const session = useAccountSession();
  const controllers = useRef(new Map<string, AbortController>());
  const serial = useRef(0);
  const [queueGeneration, setQueueGeneration] = useState(-1);
  useEffect(() => {
      const clear = () => { controllers.current.forEach(c => c.abort()); controllers.current.clear(); };
      clear(); setUploadQueue([]); setQueueGeneration(session.generation);
      return clear;
  }, [session.generation]);
  const [uploadQueue, setUploadQueue] = useState<UploadItem[]>([]);

    const startUpload = async (fileOrFiles: File | File[], destinationType: 'webdav' | 'backend', destinationName: string, sourceId?: string, backendPath?: string, onComplete?: () => void) => {
        const auth = accountSession.getSnapshot();
        if (auth.status !== 'ready') return;
        const batchId = ++serial.current;
        const files = Array.isArray(fileOrFiles) ? fileOrFiles : [fileOrFiles];
        
        const newItems: UploadItem[] = files.map((f, i) => ({
            id: `up-${auth.generation}-${batchId}-${i}`,
            file: f,
            fileName: f.name,
            progress: 0,
            status: 'uploading',
            phase: 'transferring',
            currentSpeed: '等待中...',
            uploadedSize: '0 MB',
            totalSize: formatSize(f.size),
            destination: destinationName,
            sourceId,
            destinationType: destinationType
        }));

        newItems.forEach(item => controllers.current.set(item.id, new AbortController()));
        setUploadQueue(prev => [...newItems, ...prev]);

        const uploadTask = async (item: UploadItem) => {
            const controller = controllers.current.get(item.id)!;
            const isCurrent = () => accountSession.isCurrent(auth) && !controller.signal.aborted && controllers.current.get(item.id) === controller;
            const progressCallback = (loaded: number, total: number) => {
                if (!isCurrent()) return;
                // Browser progress only measures bytes sent to the local API.
                // Hold below 100% until the API confirms remote persistence.
                const progress = total > 0 ? Math.min(95, (loaded / total) * 95) : 0;
                setUploadQueue(prev => prev.map(u => u.id === item.id ? {
                    ...u,
                    progress,
                    phase: total > 0 && loaded >= total ? 'awaiting_confirmation' : 'transferring',
                    currentSpeed: total > 0 && loaded >= total ? '等待远端确认' : '发送中',
                    uploadedSize: formatSize(Math.min(loaded, item.file.size)),
                } : u));
            };

            try {
                let response: any;
                if (destinationType === 'webdav') {
                    await uploadFileToWebDav(item.file, progressCallback, controller.signal);
                } else if (destinationType === 'backend' && sourceId !== undefined) {
                    response = await apiClient.uploadSongAudio(item.file, sourceId, backendPath || '/', (e: ProgressEvent) => {
                        if (e.lengthComputable) {
                            progressCallback(e.loaded, e.total);
                        }
                    }, controller.signal);
                } else {
                    throw new Error("Invalid upload destination type");
                }

                if (!isCurrent()) return false;
                setUploadQueue(prev => prev.map(u => {
                    if (u.id === item.id) {
                        return {
                            ...u,
                            progress: 100,
                            status: 'completed',
                            currentSpeed: '',
                            uploadedSize: formatSize(item.file.size),
                            error: undefined,
                            outcome: undefined,
                            songId: response?.id == null ? undefined : String(response.id),
                        };
                    }
                    return u;
                }));
                return true;
            } catch (e) {
                if (!isCurrent()) return false;
                console.error("Upload failed for " + item.fileName, e);
                const message = e instanceof Error ? e.message : String(e || '上传失败');
                setUploadQueue(prev => prev.map(u => {
                    if (u.id === item.id) {
                        return { ...u, status: 'error', currentSpeed: '', error: message, outcome: e instanceof UploadOutcomeError ? e.outcome : 'unconfirmed' };
                    }
                    return u;
                }));
                return false;
            } finally {
                if (controllers.current.get(item.id) === controller) controllers.current.delete(item.id);
            }
        };

        // Reuse existing concurrent requests; the browser schedules connections.
        return Promise.all(newItems.map(uploadTask)).then(async results => {
            if (onComplete && accountSession.isCurrent(auth) && results.every(Boolean)) {
                try { await onComplete(); } catch (error) { console.error("Upload completion refresh failed", error); }
            }
        });
    };

  const removeUpload = (id: string) => {
      controllers.current.get(id)?.abort();
      controllers.current.delete(id);
      setUploadQueue(prev => prev.filter(u => u.id !== id));
  };

  const clearCompleted = () => {
      setUploadQueue(prev => prev.filter(u => u.status !== 'completed'));
  };

  return {
      uploadQueue: session.status === 'ready' && queueGeneration === session.generation ? uploadQueue : [],
      startUpload,
      removeUpload,
      clearCompleted
  };
};
