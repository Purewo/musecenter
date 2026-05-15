
import { useState, useRef, useCallback } from 'react';
import { Song, DownloadItem } from '../types';
import { getConfig, getAuthHeaders } from '../utils/webdav';
import { formatSize } from '../utils/formatters';
import { getBackendBaseUrl } from '../utils/apiClient';

interface PartialDownload {
    chunks: Uint8Array[];
    receivedLength: number;
    totalLength: number;
    contentType: string | null;
}

export const useDownloads = () => {
  const [downloadQueue, setDownloadQueue] = useState<DownloadItem[]>([]);
  const downloadControllers = useRef<Map<string, AbortController>>(new Map());
  // Store partial data for resumption: { [id]: { chunks, received, total } }
  const downloadBufferRef = useRef<Map<string, PartialDownload>>(new Map());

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
          document.body.removeChild(iframe);
      }, 60000); // 60s timeout
  };

  const executeDownload = useCallback(async (item: DownloadItem, resume: boolean = false) => {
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

      try {
          const response = await fetch(fetchUrl, {
              method: 'GET',
              headers: fetchHeaders,
              signal: controller.signal,
              referrerPolicy: 'no-referrer' // Critical for Cloud Storage hotlink protection
          });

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
          const blob = new Blob(finalBuffer.chunks, { type: finalBuffer.contentType || 'audio/mpeg' });
          const downloadUrl = window.URL.createObjectURL(blob);
          
          const a = document.createElement('a');
          a.href = downloadUrl;
          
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
          
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.URL.revokeObjectURL(downloadUrl);

          setDownloadQueue(prev => prev.map(d => {
              if (d.id === item.id) {
                  return {
                      ...d,
                      progress: 100,
                      status: 'completed',
                      currentSpeed: '',
                      downloadedSize: formatSize(finalBuffer.receivedLength),
                      totalSize: formatSize(finalBuffer.receivedLength)
                  };
              }
              return d;
          }));

          downloadControllers.current.delete(item.id);
          downloadBufferRef.current.delete(item.id); // Clear memory

      } catch (err: any) {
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

              // Mark as completed in UI (External handoff)
              setDownloadQueue(prev => prev.map(d => {
                  if (d.id === item.id) {
                      return {
                          ...d,
                          progress: 100,
                          status: 'completed',
                          currentSpeed: 'Browser',
                          downloadedSize: item.totalSize || '-',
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
  }, []);

  const handleStartDownload = (song: Song) => {
      const existing = downloadQueue.find(d => d.id === song.id);
      if (existing) {
          if (existing.status === 'paused' || existing.status === 'error') {
              // Attempt resume
              handleDownloadAction.resume(song.id);
          }
          return;
      }

      const newItem: DownloadItem = {
          id: song.id,
          song: song,
          progress: 0,
          status: 'downloading',
          currentSpeed: 'Waiting...',
          downloadedSize: '0.0 MB',
          totalSize: song.fileSize || 'Unknown'
      };

      setDownloadQueue(prev => [newItem, ...prev]);
      executeDownload(newItem, false);
  };

  const handleDownloadAction = {
      pause: (id: string) => {
          const controller = downloadControllers.current.get(id);
          if (controller) {
              controller.abort();
              downloadControllers.current.delete(id);
          }
          setDownloadQueue(prev => prev.map(d => d.id === id ? { ...d, status: 'paused', currentSpeed: '' } : d));
      },
      resume: (id: string) => {
          const item = downloadQueue.find(d => d.id === id);
          if (item) {
              setDownloadQueue(prev => prev.map(d => d.id === id ? { ...d, status: 'downloading', currentSpeed: 'Resuming...' } : d));
              executeDownload(item, true); // TRUE for resume
          }
      },
      remove: (id: string) => {
          const controller = downloadControllers.current.get(id);
          if (controller) {
              controller.abort();
              downloadControllers.current.delete(id);
          }
          downloadBufferRef.current.delete(id); // Clear data
          setDownloadQueue(prev => prev.filter(d => d.id !== id));
      },
      clearCompleted: () => {
          setDownloadQueue(prev => prev.filter(d => d.status !== 'completed'));
      }
  };

  return {
    downloadQueue,
    handleStartDownload,
    handleDownloadAction
  };
};
