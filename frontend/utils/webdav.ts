
import { Song } from '../types';

// No implicit storage connection; users can still configure legacy WebDAV explicitly.
const DEFAULT_CONFIG = { baseUrl: '', username: '', password: '' };

// Storage key for WebDAV config (versioned to avoid conflicts)
const STORAGE_KEY = 'muse_webdav_config_v11_demo';

const getStoredConfig = () => {
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored) {
            const parsed = JSON.parse(stored);
            // Validate baseUrl
            if (parsed.baseUrl) {
                try {
                    new URL(parsed.baseUrl);
                    return parsed;
                } catch (e) {
                    console.warn("[WebDAV] Stored baseUrl is invalid, reverting to default.", parsed.baseUrl);
                }
            }
        }
        return DEFAULT_CONFIG;
    } catch (e) {
        return DEFAULT_CONFIG;
    }
};

let currentConfig = getStoredConfig();

export const saveConfig = (newConfig: { baseUrl?: string; username?: string; password?: string }) => {
    currentConfig = { ...currentConfig, ...newConfig };
    if (currentConfig.baseUrl && !currentConfig.baseUrl.endsWith('/')) {
        currentConfig.baseUrl += '/';
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(currentConfig));
};

export const resetConfig = () => {
    currentConfig = DEFAULT_CONFIG;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_CONFIG));
    return currentConfig;
};

export const getConfig = () => currentConfig;

export const getAuthHeaders = () => {
  const headers = new Headers();
  headers.set('Authorization', 'Basic ' + btoa(`${currentConfig.username}:${currentConfig.password}`));
  return headers;
};

export const uploadFileToWebDav = (
    file: File,
    onProgress: (loaded: number, total: number) => void,
    signal?: AbortSignal
): Promise<void> => {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const abort = () => { xhr.abort(); reject(new DOMException('Upload cancelled', 'AbortError')); };
        if (signal?.aborted) { abort(); return; }
        signal?.addEventListener('abort', abort, { once: true });
        xhr.onloadend = () => signal?.removeEventListener('abort', abort);
        xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
        xhr.ontimeout = () => reject(new Error('Upload timed out'));

        const uploadUrl = currentConfig.baseUrl + encodeURIComponent(file.name);

        xhr.open('PUT', uploadUrl, true);
        xhr.setRequestHeader('Authorization', 'Basic ' + btoa(`${currentConfig.username}:${currentConfig.password}`));

        xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
                onProgress(e.loaded, e.total);
            }
        };

        xhr.onload = () => {
            if (signal?.aborted) return;
            if (xhr.status >= 200 && xhr.status < 300) {
                resolve();
            } else {
                reject(new Error(`Upload failed: ${xhr.status} ${xhr.statusText}`));
            }
        };

        xhr.onerror = () => {
            reject(new Error("Network Error during upload"));
        };

        xhr.send(file);
    });
};

const getXmlText = (element: Element, tagName: string): string | null => {
    let node = element.getElementsByTagNameNS("DAV:", tagName)[0];
    if (!node) {
        const tags = element.getElementsByTagName(tagName);
        for(let i=0; i<tags.length; i++) {
            if (tags[i].parentNode === element || tags[i].parentNode?.parentNode === element) {
                node = tags[i];
                break;
            }
        }
    }
    return node ? node.textContent : null;
};

export const fetchWebDavSongs = async (): Promise<Song[]> => {
  if (!currentConfig.baseUrl) {
      throw new Error("NOT_CONFIGURED");
  }

  try {
    const url = currentConfig.baseUrl;
    console.log(`[WebDAV] Fetching: ${url}`);

    const xmlBody = `<?xml version="1.0" encoding="utf-8" ?>
    <D:propfind xmlns:D="DAV:">
      <D:prop>
        <D:displayname/>
        <D:getcontentlength/>
        <D:resourcetype/>
      </D:prop>
    </D:propfind>`;

    const response = await fetch(url, {
      method: 'PROPFIND',
      headers: {
        ...Object.fromEntries(getAuthHeaders()),
        'Content-Type': 'application/xml; charset=utf-8',
        'Depth': '1',
      },
      body: xmlBody
    });

    if (!response.ok) {
      if (response.status === 401) throw new Error("AUTH_ERROR");
      if (response.status === 404) throw new Error("NOT_FOUND");
      throw new Error(`WebDAV Error: ${response.status} ${response.statusText}`);
    }

    const text = await response.text();
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(text, "text/xml");

    let responses = xmlDoc.getElementsByTagNameNS("DAV:", "response");
    if (responses.length === 0) {
        responses = xmlDoc.getElementsByTagName("response");
    }

    const songs: Song[] = [];

    Array.from(responses).forEach((resp, index) => {
      const href = getXmlText(resp, "href");
      if (!href) return;

      let propstat = resp.getElementsByTagNameNS("DAV:", "propstat")[0];
      if (!propstat) propstat = resp.getElementsByTagName("propstat")[0];
      if (!propstat) return;

      const status = getXmlText(propstat, "status") || "";
      if (!status.includes("200 OK")) return;

      const prop = propstat.getElementsByTagNameNS("DAV:", "prop")[0] || propstat.getElementsByTagName("prop")[0];
      if (!prop) return;

      const resourcetype = prop.getElementsByTagNameNS("DAV:", "resourcetype")[0] || prop.getElementsByTagName("resourcetype")[0];
      const isCollection = resourcetype && (
          resourcetype.getElementsByTagNameNS("DAV:", "collection").length > 0 ||
          resourcetype.getElementsByTagName("collection").length > 0 ||
          resourcetype.getElementsByTagName("d:collection").length > 0
      );

      if (isCollection) return;

      const decodedHref = decodeURIComponent(href);
      const rawDisplayName = getXmlText(prop, "displayname");
      const displayName = rawDisplayName || decodedHref.split('/').pop() || '';
      const contentLength = getXmlText(prop, "getcontentlength");

      if (!displayName.match(/\.(mp3|flac|wav|m4a|ogg)$/i)) return;
      if (displayName.startsWith('.')) return;

      let title = displayName;
      let artist = 'Unknown Artist';
      const nameWithoutExt = displayName.replace(/\.[^/.]+$/, "");

      if (nameWithoutExt.includes('-')) {
        const parts = nameWithoutExt.split('-');
        artist = parts[0].trim();
        title = parts.slice(1).join('-').trim();
      } else {
        title = nameWithoutExt;
      }

      const sizeBytes = contentLength ? parseInt(contentLength, 10) : undefined;
      const sizeMb = sizeBytes ? (sizeBytes / (1024 * 1024)).toFixed(1) + 'M' : 'Unknown';

      // Ensure full URL for playback
      let fullUrl = href;
      try {
          // If href is relative (e.g. /dav/...), prepend origin
          if (href.startsWith('/')) {
              const baseObj = new URL(currentConfig.baseUrl);
              fullUrl = new URL(href, baseObj.origin).toString();
          } else if (!href.startsWith('http')) {
              // If completely relative, relative to base path
              fullUrl = new URL(href, currentConfig.baseUrl).toString();
          }
      } catch(e) {
          // Keep original if parsing fails
      }

      songs.push({
        id: `webdav-${index}`,
        song_id: '0', // Placeholder for legacy WebDAV items (string type)
        title: title,
        artist: artist,
        fileName: decodedHref.split('/').filter(Boolean).at(-1) || displayName,
        album: 'Cloud Disk',
        duration: '',
        coverUrl: '', // Removed picsum to prevent network spam
        isFavorite: false,
        quality: displayName.toLowerCase().endsWith('.flac') ? 'SQ' : 'HQ',
        fileSize: sizeMb,
        sizeBytes: sizeBytes,
        url: fullUrl,
        isVip: false,
        source: 'webdav'
      });
    });

    console.log(`[WebDAV] Parsed ${songs.length} songs.`);
    return songs;

  } catch (error: any) {
    console.error("[WebDAV] Fetch failed:", error);
    if (error.name === 'TypeError' && error.message === 'Failed to fetch') {
        throw new Error("NETWORK_CORS_ERROR");
    }
    throw error;
  }
};
