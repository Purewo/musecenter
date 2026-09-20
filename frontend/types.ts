
export enum View {
  HOME = 'HOME',
  RECENTLY_PLAYED = 'RECENTLY_PLAYED',
  FAVORITES = 'FAVORITES',
  FRESH_ARRIVALS = 'FRESH_ARRIVALS',
  PLAYLIST_DETAIL = 'PLAYLIST_DETAIL',
  CLOUD_DISK = 'CLOUD_DISK',
  LOCAL_DOWNLOADS = 'LOCAL_DOWNLOADS',
  SEARCH_RESULT = 'SEARCH_RESULT',
  PLAYLISTS = 'PLAYLISTS',
  PROFILE = 'PROFILE'
}

export type CloudSourceType = 'webdav' | 'backend' | 'smb' | 'ftp' | 'sftp' | null;

export enum PlayMode {
  SEQUENCE = 'sequence',
  SINGLE_LOOP = 'single_loop',
  SHUFFLE = 'shuffle'
}

export enum BackgroundMode {
  SQUARE = 'square',
  PORTRAIT = 'portrait',
  RHYTHM = 'rhythm',
  STARRY = 'starry',
  AI_ART = 'ai_art',
  LYRICS = 'lyrics',
  LIGHT_DISC = 'light_disc',
  VINYL = 'vinyl'
}

// --- OpenAPI Schema Types (Backend Data Models) ---

// Generic wrapper for the standard response format
export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

export interface PaginationData {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
}

// Strictly matches OpenAPI "Song" schema
export interface ApiSong {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number; // Seconds
  coverUrl: string;
  // Optional technical details present in schema
  codec?: string;
  bitrate?: number;
  sampleRate?: number;
  size?: number;
  // Source info
  sourceId?: string;
  sourceType?: 'local' | 'smb' | 'ftp' | 'webdav';
  // Dynamic fields from interactions
  isFavorite?: boolean; 
  // Direct playback URL (Optimization for WebDAV/Alist)
  playUrl?: string; 
}

export interface ApiAlbumInfo {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  songCount: number;
  description?: string;
}

export interface ApiPlaylistInfo {
  id: string;
  name: string;
  description: string;
  trackCount: number;
  coverUrl: string;
}

// --- Storage Sources (v3.5.7) ---

export interface StorageSourceConfig {
  path?: string;
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  share?: string;
  workgroup?: string;
  secure?: boolean;
  skipCertVerify?: boolean;
  root?: string; // WebDAV mount point
}

export interface StorageSource {
  id: string;
  name: string;
  type: 'local' | 'smb' | 'ftp' | 'sftp' | 'webdav';
  status: 'connected' | 'offline' | 'error';
  config: StorageSourceConfig;
  last_check_at?: string;
  last_error?: string;
}

export interface StorageSourceCreateRequest {
  name: string;
  type: 'local' | 'smb' | 'ftp' | 'sftp' | 'webdav';
  config: StorageSourceConfig;
}

// Browse Types (v3.5.7)
export interface StorageBrowseRequest {
  type: 'smb' | 'ftp' | 'sftp' | 'webdav';
  targetPath: string;
  config: StorageSourceConfig;
}

export interface StorageBrowseItem {
  name: string;
  type: 'dir' | 'file' | 'share';
  path: string;
  size?: number | null;
  lastModified?: string | null;
  extension?: string | null;
}

export interface StoragePreviewSignResponse {
    token: string;
    expiresIn: number;
    streamUrl: string;
}

// --- Frontend View Models ---

export interface Song {
  id: string;
  song_id?: string; // Mapped from id for compatibility
  title: string;
  artist: string;
  album?: string;
  coverUrl?: string;
  duration?: string; // Formatted MM:SS
  durationSec?: number; // Raw seconds for seek
  url?: string;
  proxyUrl?: string; // Deprecated but kept for legacy webdav
  isFavorite?: boolean;
  isVip?: boolean;
  quality?: string;
  fileSize?: string;
  sizeBytes?: number; // Raw size in bytes for download progress
  source?: 'backend' | 'webdav' | 'local';
  sourceId?: string;
  sourceType?: 'local' | 'smb' | 'ftp' | 'webdav';
  path?: string;
  metadataFetched?: boolean;
  playCount?: number;
  hasMv?: boolean;
  trackNumber?: number;
  playlistTrackId?: string | number;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  coverUrl?: string;
  trackCount?: number;
  songs?: Song[];
  createdAt?: string;
  updatedAt?: string;
}

export interface Album {
    id: string;
    title: string;
    artist: string;
    coverUrl: string;
    songCount?: number;
}

// --- Local / Legacy Types ---

export interface BackendFile {
  id: number | string;
  name: string;
  type: 'file' | 'directory';
  size?: number;
  path?: string;
}

export interface BackendSource {
  id: string;
  name: string;
  type: string;
}

export interface DownloadItem {
  id: string;
  song: Song;
  progress: number;
  status: 'downloading' | 'completed' | 'paused' | 'error';
  currentSpeed: string;
  downloadedSize: string;
  totalSize: string;
}

export interface UploadItem {
  id: string;
  file: File;
  fileName: string;
  progress: number;
  status: 'uploading' | 'completed' | 'error';
  currentSpeed: string;
  uploadedSize: string;
  totalSize: string;
  destination: string;
  destinationType: 'webdav' | 'backend';
  error?: string;
}
