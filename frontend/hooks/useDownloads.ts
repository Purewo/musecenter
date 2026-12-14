
import { useState, useRef, useCallback, useEffect } from 'react';
import { Song, DownloadItem } from '../types';
import { getConfig, getAuthHeaders } from '../utils/webdav';
import { formatSize } from '../utils/formatters';
import { getBackendBaseUrl, TOKEN_KEY } from '../utils/apiClient';
import { accountSession, SessionSnapshot } from '../utils/accountSession';
import { saveConfirmedDownload, supportsConfirmedSave, SaveHandle, DownloadLedgerError } from '../utils/downloadLedger';
import { useAccountSession } from './useAccountSession';
import { useConfirmedDownloads } from './useConfirmedDownloads';

interface PartialDownload {
    chunks: Uint8Array[];
    receivedLength: number;
    totalLength: number;
    contentType: string | null;
}

export const useDownloads = () => {
  const session = useAccountSession();
  const confirmed = useConfirmedDownloads();
  const taskSessions = useRef(new Map<string, SessionSnapshot>());
  const saveHandles = useRef(new Map<string, SaveHandle>());
  const starting = useRef(new Set<string>());
  const [queueGeneration, setQueueGeneration] = useState(-1);
  const [downloadQueue, setDownloadQueue] = useState<DownloadItem[]>([]);
  const downloadControllers = useRef<Map<string, AbortController>>(new Map());
  // Store partial data for resumption: { [id]: { chunks, received, total } }
  const downloadBufferRef = useRef<Map<string, PartialDownload>>(new Map());
  useEffect(() => {
      const clear = () => {
          downloadControllers.current.forEach(controller => controller.abort());
          downloadControllers.current.clear(); downloadBufferRef.current.clear();
          taskSessions.current.clear(); saveHandles.current.clear(); starting.current.clear();
      };
      clear(); setDownloadQueue([]); setQueueGeneration(session.generation);
      return clear;
  }, [session.generation]);

  // Helper for browser fallback
  const downloadViaBrowser = (url: string, filename: string) => {
      // V3.1.5 Optimization: Use hidden Iframe instead of _blank window
      // This triggers the browser's native download manager without disrupting the UI.
      const iframe = document.createElement('iframe');
      iframe.style.display = 'none';
      iframe.style.height = '0';
      iframe.style.width = '0';
      iframe.referrerPolicy = 'no-referrer'; // Critical for bypassing hotlink protection
      iframe.src = url;
      
      document.body.appendChild(iframe);
      
      // Cleanup the iframe after a delay to ensure the request has started
      setTimeout(() => {
          iframe.remove();
      }, 60000); // 60s timeout
  };

  const executeDownload = useCallback(async (item: DownloadItem, resume: boolean = false) => {
      if (downloadControllers.current.has(item.id)) return;
      const auth = taskSessions.current.get(item.id);
      if (!auth || !accountSession.isCurrent(auth)) return;
      const config = getConfig();
      const rawUrl = item.song.url || '';
      
      let fetchUrl = rawUrl;
      let fetchHeaders: HeadersInit = {};

      // --- URL & HEADER RESOLUTION LOGIC ---
      // V3.1 Fix: Strictly separate Legacy WebDAV (Frontend) vs Backend/Direct Links
      
      if (item.song.source === 'webdav') {
          // --- Case 1: Legacy WebDAV (Client-side Config) ---
          if (!fetchUrl.startsWith('http')) {
              try {
                  const baseObj = new URL(config.baseUrl);
                  if (fetchUrl.startsWith('/')) {
                      fetchUrl = new URL(fetchUrl, baseObj.origin).toString();
                  } else {
                      fetchUrl = new URL(fetchUrl, config.baseUrl).toString();
                  }
              } catch (e) {
                  console.error("Invalid URL for download", rawUrl);
                  setDownloadQueue(prev => prev.map(d => d.id === item.id ? { ...d, status: 'error' } : d));
                  return;
              }
          }
          // Only attach Basic Auth for Legacy WebDAV
          fetchHeaders = Object.fromEntries(getAuthHeaders());
      } else {
          // --- Case 2: Backend / Direct Cloud Link ---
          // If it's a relative path from backend (e.g. /api/player/stream), prepend base
          if (fetchUrl.startsWith('/')) {
              const backendBase = getBackendBaseUrl(); // e.g. https://pw.pioneer.fan:83/api
              
              if (rawUrl.startsWith('/api/') && backendBase.endsWith('/api')) {
                  fetchUrl = backendBase.replace('/api', '') + rawUrl;
              } else {
                  fetchUrl = `${backendBase}${rawUrl}`;
              }
          }
          
          // IMPORTANT: If it is a full HTTP URL (e.g. Alist direct link), we use it AS IS.
          // We do NOT attach headers because S3/OSS signed URLs will fail with extra headers.
      }

      // --- RESUME LOGIC ---
      let startByte = 0;
      const buffer = downloadBufferRef.current.get(item.id);
      
      if (resume && buffer) {
          startByte = buffer.receivedLength;
          if (startByte > 0) {
              fetchHeaders = { ...fetchHeaders, 'Range': `bytes=${startByte}-` };
              console.log(`[Download] Resuming ${item.song.title} from byte ${startByte}`);
          }
      } else {
          // Initialize buffer if fresh start
          downloadBufferRef.current.set(item.id, {
              chunks: [],
              receivedLength: 0,
              totalLength: 0,
              contentType: null
          });
      }

      const controller = new AbortController();
      downloadControllers.current.set(item.id, controller);
      const isCurrent = () => accountSession.isCurrent(auth) && !controller.signal.aborted && downloadControllers.current.get(item.id) === controller;
      setDownloadQueue(prev => prev.map(d => d.id === item.id ? { ...d, phase: 'transferring' } : d));
      try {
          // Attach the existing token only to this backend's API, never signed cloud URLs.
          if (item.song.source !== 'webdav') {
              const target = new URL(fetchUrl, location.origin);
              const backend = new URL(getBackendBaseUrl(), location.origin);
              const token = localStorage.getItem(TOKEN_KEY);
              if (token && target.origin === backend.origin && target.pathname.startsWith(backend.pathname.replace(/\/$/, '') + '/')) fetchHeaders = { ...fetchHeaders, Authorization: `Bearer ${token}` };
          }

          const response = await fetch(fetchUrl, {
              method: 'GET',
              headers: fetchHeaders,
              signal: controller.signal,
              referrerPolicy: 'no-referrer' // Critical for Cloud Storage hotlink protection
          });
          if (!isCurrent()) return;

          if (!response.ok && response.status !== 206) {
              throw new Error(`Download failed: ${response.status} ${response.statusText}`);
          }
          if (!response.body) throw new Error("No response body");

          // Check if server accepted range
          const isPartial = response.status === 206;
          
          // If we asked for resume but got 200, server reset the stream. Clear buffer.
          if (resume && startByte > 0 && !isPartial) {
              console.warn("[Download] Server ignored Range header, restarting download.");
              startByte = 0;
              downloadBufferRef.current.set(item.id, {
                  chunks: [],
                  receivedLength: 0,
                  totalLength: 0,
                  contentType: null
              });
          }

          // Length Handling
          const contentLengthHeader = response.headers.get('Content-Length');
          const currentContentLength = contentLengthHeader ? parseInt(contentLengthHeader, 10) : 0;
          
          let totalLength = 0;
          if (isPartial) {
              // Extract total from Content-Range: bytes 100-200/500
              const contentRange = response.headers.get('Content-Range');
              if (contentRange) {
                  const match = contentRange.match(/\/(\d+)$/);
                  if (match) {
                      totalLength = parseInt(match[1], 10);
                  }
              }
              // Fallback if Content-Range is missing but we have existing knowledge
              if (!totalLength && buffer?.totalLength) totalLength = buffer.totalLength;
          } else {
              totalLength = currentContentLength;
          }

          // Fallback to song metadata if header is missing
          if (!totalLength && item.song.sizeBytes) {
              totalLength = item.song.sizeBytes;
          }

          // Update Buffer Metadata
          const currentBuffer = downloadBufferRef.current.get(item.id)!;
          currentBuffer.totalLength = totalLength || currentBuffer.totalLength; // Update total if found
          currentBuffer.contentType = response.headers.get('Content-Type');

          const reader = response.body.getReader();
          let lastUpdate = Date.now();
          let bytesSinceLastUpdate = 0;

          // Reading loop
          while(true) {
              const { done, value } = await reader.read();
              if (!isCurrent()) { await reader.cancel(); return; }
              if (done) break;

              // Store chunk
              currentBuffer.chunks.push(value);
              currentBuffer.receivedLength += value.length;
              
              bytesSinceLastUpdate += value.length;

              const now = Date.now();
              if (now - lastUpdate > 800) {
                  const timeDiff = (now - lastUpdate) / 1000;
                  const speedBytes = bytesSinceLastUpdate / timeDiff;
                  const speedStr = formatSize(speedBytes) + '/S';
                  
                  // Calculate Total Progress
                  // If totalLength is unknown (0), we can't show accurate %
                  const progress = currentBuffer.totalLength 
                      ? Math.min(100, (currentBuffer.receivedLength / currentBuffer.totalLength) * 100) 
                      : 0;

                  setDownloadQueue(prev => prev.map(d => {
                      if (d.id === item.id) {
                          return {
                              ...d,
                              progress,
                              status: 'downloading',
                              currentSpeed: speedStr,
                              downloadedSize: formatSize(currentBuffer.receivedLength),
                              totalSize: formatSize(currentBuffer.totalLength) // Update total text
                          };
                      }
                      return d;
                  }));

                  lastUpdate = now;
                  bytesSinceLastUpdate = 0;
              }
          }

          // --- FINALIZE (JS Blob) ---
          
          // Re-assemble Blob from ALL chunks in buffer
          const finalBuffer = downloadBufferRef.current.get(item.id)!;
          if (!isCurrent()) return;
          if (finalBuffer.totalLength && finalBuffer.receivedLength !== finalBuffer.totalLength) throw new Error('Incomplete download body');
          const blob = new Blob(finalBuffer.chunks, { type: finalBuffer.contentType || 'audio/mpeg' });
          
          // Determine filename
          let filename = `${item.song.title} - ${item.song.artist}.mp3`;
          // Infer extension from URL if possible, otherwise default to mp3
          const extMatch = fetchUrl.match(/\.(flac|wav|m4a|ogg|mp3)(\?|$)/i);
          if (extMatch) {
              filename = `${item.song.title} - ${item.song.artist}.${extMatch[1]}`;
          } else if (rawUrl.match(/\.(flac|wav|m4a|ogg|mp3)(\?|$)/i)) {
               const ext = rawUrl.match(/\.(flac|wav|m4a|ogg|mp3)(\?|$)/i)![1];
               filename = `${item.song.title} - ${item.song.artist}.${ext}`;
          }
          
          const handle = saveHandles.current.get(item.id);
          if (handle) {
              setDownloadQueue(prev => prev.map(d => d.id === item.id ? { ...d, phase: 'saving', currentSpeed: '正在保存' } : d));
              await saveConfirmedDownload(auth.identity!, item.song, handle.name || filename, blob, handle, isCurrent);
              if (!isCurrent()) return;
              setDownloadQueue(prev => prev.filter(task => task.id !== item.id));
              downloadControllers.current.delete(item.id); downloadBufferRef.current.delete(item.id);
              taskSessions.current.delete(item.id); saveHandles.current.delete(item.id);
              return; // Durable ledger supplies both completed list and count.
          }
          const downloadUrl = window.URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = downloadUrl; a.download = filename;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => window.URL.revokeObjectURL(downloadUrl), 60000);

          setDownloadQueue(prev => prev.map(d => {
              if (d.id === item.id) {
                  return {
                      ...d,
                      progress: 0,
                      status: 'unverified',
                      confirmation: 'browser_handoff',
                      currentSpeed: '已交给浏览器，无法确认保存',
                      downloadedSize: formatSize(finalBuffer.receivedLength),
                      totalSize: formatSize(finalBuffer.receivedLength)
                  };
              }
              return d;
          }));

          downloadControllers.current.delete(item.id);
          downloadBufferRef.current.delete(item.id); // Clear memory

      } catch (err: any) {
          if (!isCurrent()) return;
          if (saveHandles.current.has(item.id)) {
              if (err instanceof DownloadLedgerError) confirmed.reportError(err.message);
              setDownloadQueue(prev => prev.map(task => task.id === item.id ? { ...task, status: 'error', currentSpeed: err.message || '保存或记录失败' } : task));
              downloadControllers.current.delete(item.id); downloadBufferRef.current.delete(item.id); saveHandles.current.delete(item.id);
              return;
          }
          if (err.name === 'AbortError') {
              console.log('[Download] Download paused/aborted');
              // Note: We DO NOT clear downloadBufferRef here, allowing resume.
          } else {
              console.error("[Download] Fetch error:", err);
              
              // --- FALLBACK: Browser Native Download ---
              // If CORS or Network fails, we hand off to the browser via Hidden Iframe.
              // This triggers the browser download manager without opening a new tab.
              
              console.log("[Download] Falling back to browser native download (Iframe)...");
              
              // Determine filename for fallback
              let filename = `${item.song.title} - ${item.song.artist}.mp3`;
              const extMatch = fetchUrl.match(/\.(flac|wav|m4a|ogg|mp3)(\?|$)/i);
              if (extMatch) {
                  filename = `${item.song.title} - ${item.song.artist}.${extMatch[1]}`;
              }

              downloadViaBrowser(fetchUrl, filename);

              // Native browser handoff has no observable save confirmation.
              setDownloadQueue(prev => prev.map(d => {
                  if (d.id === item.id) {
                      return {
                          ...d,
                          progress: 0,
                          status: 'unverified',
                          confirmation: 'browser_handoff',
                          currentSpeed: '浏览器接管，保存结果未知',
                          downloadedSize: '-',
                          totalSize: item.totalSize || '-'
                      };
                  }
                  return d;
              }));

              // Cleanup
              downloadControllers.current.delete(item.id);
              downloadBufferRef.current.delete(item.id);
          }
      }
  }, [confirmed.reportError]);

  const handleStartDownload = (song: Song) => {
      const auth = accountSession.getSnapshot();
      if (auth.status !== 'ready' || starting.current.has(song.id) || downloadControllers.current.has(song.id)) return;
      const existing = downloadQueue.find(d => d.id === song.id);
      if (existing) {
          if (existing.status === 'paused' && (saveHandles.current.has(song.id) || !supportsConfirmedSave())) {
              // Attempt resume
              handleDownloadAction.resume(song.id);
              return;
          }
          if (!['unverified', 'error', 'paused'].includes(existing.status)) return;
      }
      starting.current.add(song.id);
      const attempt = { ...auth };
      taskSessions.current.set(song.id, attempt);

      const newItem: DownloadItem = {
          id: song.id,
          song: song,
          progress: 0,
          status: 'downloading',
          phase: supportsConfirmedSave() ? 'selecting_save' : 'transferring',
          currentSpeed: supportsConfirmedSave() ? '请选择保存位置' : '正在开始下载',
          downloadedSize: '0.0 MB',
          totalSize: song.fileSize || 'Unknown'
      };

      setDownloadQueue(prev => [newItem, ...prev.filter(task => task.id !== song.id)]);
      if (supportsConfirmedSave()) {
          // Invoke the picker synchronously inside the user action, before fetching.
          const extension = song.url?.match(/\.(flac|wav|m4a|ogg|mp3)(\?|$)/i)?.[1] || 'mp3';
          const filename = (song.title + ' - ' + song.artist + '.' + extension).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
          let choice: Promise<SaveHandle>;
          try { choice = (window as any).showSaveFilePicker({ suggestedName: filename }); }
          catch (error) {
              starting.current.delete(song.id);
              setDownloadQueue(prev => prev.map(task => task.id === song.id ? { ...task, status: 'error', currentSpeed: error instanceof Error ? error.message : '无法打开保存位置' } : task));
              return;
          }
          choice.then((handle: SaveHandle) => {
              if (!accountSession.isCurrent(auth) || taskSessions.current.get(song.id) !== attempt) return;
              saveHandles.current.set(song.id, handle);
              void executeDownload(newItem, false);
          }).catch((error: Error) => {
              if (!accountSession.isCurrent(auth) || taskSessions.current.get(song.id) !== attempt) return;
              setDownloadQueue(prev => prev.map(task => task.id === song.id ? { ...task, status: 'error', currentSpeed: error.name === 'AbortError' ? '已取消保存' : error.message } : task));
          }).finally(() => { if (taskSessions.current.get(song.id) === attempt) starting.current.delete(song.id); });
      } else {
          starting.current.delete(song.id);
          void executeDownload(newItem, false);
      }
  };

  const handleDownloadAction = {
      pause: (id: string) => {
          if (downloadQueue.find(d => d.id === id)?.phase === 'saving') return;
          if (starting.current.has(id)) {
              taskSessions.current.delete(id); starting.current.delete(id);
              setDownloadQueue(prev => prev.map(task => task.id === id ? { ...task, status: 'error', currentSpeed: '已取消待选保存位置' } : task));
              return;
          }
          const controller = downloadControllers.current.get(id);
          if (controller) {
              controller.abort();
              downloadControllers.current.delete(id);
          }
          setDownloadQueue(prev => prev.map(d => d.id === id ? { ...d, status: 'paused', currentSpeed: '' } : d));
      },
      resume: (id: string) => {
          const item = downloadQueue.find(d => d.id === id);
          if (item?.status === 'paused' && !downloadControllers.current.has(id) && !starting.current.has(id)) {
              if (supportsConfirmedSave() && !saveHandles.current.has(id)) { handleStartDownload(item.song); return; }
              setDownloadQueue(prev => prev.map(d => d.id === id ? { ...d, status: 'downloading', currentSpeed: 'Resuming...' } : d));
              executeDownload(item, true); // TRUE for resume
          }
      },
      remove: (id: string) => {
          if (confirmed.records.some(record => record.recordId === id)) { confirmed.remove(id); return; }
          const controller = downloadControllers.current.get(id);
          if (controller) {
              controller.abort();
              downloadControllers.current.delete(id);
          }
          downloadBufferRef.current.delete(id); // Clear data
          taskSessions.current.delete(id); saveHandles.current.delete(id); starting.current.delete(id);
          setDownloadQueue(prev => prev.filter(d => d.id !== id));
      },
      clearCompleted: () => {
          confirmed.clear();
          setDownloadQueue(prev => prev.filter(d => d.status !== 'completed'));
      }
  };

  return {
    downloadQueue: session.status !== 'ready' ? [] : [
      ...confirmed.records.map(record => ({ id: record.recordId, song: record.songSnapshot, progress: 100, status: 'completed' as const, confirmation: 'file_system_access_close' as const, currentSpeed: '', downloadedSize: formatSize(record.byteLength), totalSize: formatSize(record.byteLength) })),
      ...(queueGeneration === session.generation ? downloadQueue : []),
    ],
    confirmedDownloads: confirmed,
    refresh: confirmed.refresh,
    handleStartDownload,
    handleDownloadAction
  };
};
