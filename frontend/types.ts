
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
  VINYL = 'vinyl',
  COLOR_VINYL = 'color_vinyl'
}

// --- OpenAPI Schema Types (Backend Data Models) ---

// Generic wrapper for the standard response format
export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

// Fixed timestamps are server epoch seconds; clients never renew a grant.
export interface PublicSongShare {
  shareId: string;
  createdAt: number;
  expiresAt: number;
  sharer: { nickname: string | null; avatarUrl: string | null };
  song: { id: string; title: string; artist: string; duration: number; coverUrl: string | null };
}
export interface CreatedSongShare extends PublicSongShare {
  shareToken: string;
  pagePath: string;
}

export interface PaginationData {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
}

export type CollectionKey = 'favorites' | 'playlists' | 'history' | 'downloads' | 'cloud';
export type DataStatus = 'not_authenticated' | 'loading' | 'ready' | 'error' | 'unavailable';
export interface CollectionMetric {
  status: 'ready' | 'unavailable';
  count: number | null;
  scope: 'account' | 'account_device' | 'unattributed_shared_library';
  listEndpoint: string | null;
  reason: string | null;
}
export interface AccountCollectionSummary {
  userId: string;
  collections: Record<CollectionKey, CollectionMetric>;
}
export interface CollectionState {
  status: DataStatus;
  count: number | null;
  reason: string | null;
  error: string | null;
}
export interface AccountIdentity {
  userId: string;
  backendIdentity: string;
  key: string;
}
export interface ConfirmedDownloadRecord {
  recordId: string;
  userId: string;
  backendIdentity: string;
  songSnapshot: Pick<Song, 'id' | 'title' | 'artist' | 'coverUrl'>;
  fileName: string;
  byteLength: number;
  confirmedAt: string;
  confirmationMethod: 'file_system_access_close';
}

// Strictly matches OpenAPI "Song" schema
export interface ApiSong {
  id: string;
  title: string;
  artist: string;
  album: string;
  // Editable metadata may be absent on older backends or null when unset.
  genre?: string | null;
  year?: string | null;
  trackNumber?: number | null;
  duration: number; // Seconds
  coverUrl: string | null;
  coverSource?: string;
  coverState?: SongCoverMode;
  coverVersion?: number;
  // Optional technical details present in schema
  codec?: string | null;
  audioFormat?: string | null;
  audioFormatSource?: 'codec' | 'filename' | 'unknown';
  bitrate?: number;
  sampleRate?: number;
  size?: number;
  // Source info
  sourceId?: string;
  sourceType?: 'local' | 'smb' | 'ftp' | 'webdav';
  // Dynamic fields from interactions
  isFavorite?: boolean; 
  isAvailable?: boolean;
  // Direct playback URL (Optimization for WebDAV/Alist)
  playUrl?: string; 
}

export interface ApiAlbumInfo {
  collectionId?: string;
  collectionType?: 'artist' | 'album';
  id: string;
  title: string;
  artist: string;
  coverUrl?: string | null;
  songCount: number;
  description?: string;
}

export interface ApiPlaylistInfo {
  id: string;
  name: string;
  description: string | null;
  trackCount: number;
  coverUrl: string | null;
  coverSource?: PlaylistCoverSource;
  coverSongId?: string | null;
  creator?: string | null;
  order?: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export type PlaylistCoverSource = 'auto' | 'upload' | 'song';

// An upload is a draft File, never a saved URL or a separate staging request.
export type PlaylistCoverSelection =
  | { source: 'keep' }
  | { source: 'auto' }
  | { source: 'song'; songId: string }
  | { source: 'upload'; file: File };

export interface PlaylistEdit {
  name?: string;
  description?: string;
  cover?: PlaylistCoverSelection;
}

export interface PlaylistCoverConfig {
  allowedExtensions: string[];
  allowedMimeTypes: string[];
  maxBytes: number;
  maxPixels: number;
}

export interface ApiPlaylistDetail {
  info: ApiPlaylistInfo;
  tracks: ApiSong[];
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
  codec?: string | null;
  audioFormat?: string | null;
  audioFormatSource?: 'codec' | 'filename' | 'unknown';
  id: string;
  song_id?: string; // Mapped from id for compatibility
  title: string;
  artist: string;
  album?: string;
  fileName?: string;
  coverUrl?: string;
  coverSource?: string;
  coverState?: SongCoverMode;
  coverVersion?: number;
  genre?: string | null;
  year?: string | null;
  duration?: string; // Formatted MM:SS
  durationSec?: number; // Raw seconds for seek
  url?: string;
  proxyUrl?: string; // Deprecated but kept for legacy webdav
  isFavorite?: boolean;
  isAvailable?: boolean;
  isVip?: boolean;
  quality?: string;
  fileSize?: string;
  sizeBytes?: number; // Raw size in bytes for download progress
  source?: 'backend' | 'webdav' | 'local' | 'kugou-preview';
  kugouTrack?: import('./webUpgradeTypes').KugouTrackRef;
  sourceId?: string;
  sourceType?: 'local' | 'smb' | 'ftp' | 'webdav';
  path?: string;
  metadataFetched?: boolean;
  playCount?: number;
  hasMv?: boolean;
  trackNumber?: number;
  playlistTrackId?: string | number;
}

export type SongCoverMode = 'legacy' | 'manual' | 'cleared' | 'original' | 'first_upload';
export interface SongCoverState {
  url: string | null;
  source: string;
  state: SongCoverMode;
  version: number;
  canRestore: boolean;
  restoreSource: 'embedded' | 'first_upload' | null;
  restoreUrl: string | null;
}
export type SongMetadataPatch = Partial<{
  title: string | null; artist: string | null; album: string | null; genre: string | null;
  year: string | number | null; trackNumber: string | number | null;
}>;
export interface SongMetadataEditorData {
  song: ApiSong;
  cover: SongCoverState;
  changed?: Record<string, { from: unknown; to: unknown }>;
  auditId?: number | null;
}
export type SongCoverDraft = { action: 'keep' | 'clear' | 'restore' } | { action: 'upload'; file: File };
export interface SongMetadataSave {
  expectedVersion: number;
  patch: SongMetadataPatch;
  cover: SongCoverDraft;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  coverUrl?: string;
  coverSource?: PlaylistCoverSource;
  coverSongId?: string | null;
  trackCount?: number;
  songs?: Song[];
  createdAt?: string;
  updatedAt?: string;
}

export interface Album {
    collectionId?: string;
    collectionType?: 'artist' | 'album';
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
  status: 'downloading' | 'completed' | 'paused' | 'error' | 'unverified';
  phase?: 'selecting_save' | 'transferring' | 'saving';
  confirmation?: 'file_system_access_close' | 'browser_handoff';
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
  phase?: 'transferring' | 'awaiting_confirmation';
  uploadedSize: string;
  totalSize: string;
  destination: string;
  destinationType: 'webdav' | 'backend';
  error?: string;
  outcome?: 'failed' | 'unconfirmed';
  songId?: string;
  sourceId?: string;
}
export interface SearchPage {
  songs: ApiSong[]; artists: any[]; albums: any[]; playlists: any[];
  pagination: Record<'songs'|'artists'|'albums'|'playlists', PaginationData>;
}
export interface PlayEventResult { counted: boolean; duplicate: boolean; thresholdSeconds: number }
export type SearchTarget = { kind: 'search'; q: string } | { kind: 'artist'; q: string; artist: string };
export type SearchSuggestion = { key: string; label: string } & ({ type: 'song'; target: { kind: 'search'; q: string } } | { type: 'artist'; target: { kind: 'artist'; q: string; artist: string } });
export interface SearchSuggestions { keywords: string[]; suggestions: SearchSuggestion[] }

export interface LyricLine { time: number; text: string }
export type PublicShareLyrics = {
  trackId: string;
  timeUnit: 'seconds';
} & ({ status: 'not_found'; format: 'none'; lrcContent: null; source: null }
  | { status: 'found'; format: 'lrc' | 'text'; lrcContent: string; source: 'Manual' | 'Aggregated' });

/** Resolved collection detail passed across the app/layout boundary. */
export interface PlaybackCollectionDetail {
    info: Album & { name?: string; coverCandidates?: string[] };
    songs: Song[];
}
/** Shared desktop/mobile sleep timer. Never persisted across page sessions. */
export type SleepTimerState =
  | { mode: 'off' }
  | { mode: 'countdown'; deadline: number; remainingSeconds: number }
  | { mode: 'track-end' };

// MCP management uses account JWT; remote /mcp uses an independent agent secret.
export interface McpScope { source_id: string; path: string }
export type McpScopeMode = 'account_library' | 'restricted' | 'legacy_empty';
export interface McpToken {
    id: string; name: string; permissions: string[]; scopes: McpScope[];
    // Older servers omit this field. Account-library scope requires an explicit mode.
    scope_mode?: McpScopeMode;
    created_at: string; expires_at: string | null; revoked_at: string | null;
    // Stored ciphertext exists; this does not guarantee the server key is available.
    secret_available: boolean;
}
// Required: only an explicit null selects permanent validity; omission is invalid.
export interface McpCreateToken { name: string; expires_at: string | null; permissions?: string[]; scopes?: McpScope[] }
export interface McpCreatedToken { token: McpToken; secret: string }
// Transient interaction values only: never persist, log, or put in a URL.
export interface McpRevealToken { password: string }
export interface McpBackfillToken extends McpRevealToken { secret: string }
export interface McpRevealedToken { secret: string }
export interface McpCapabilities {
    endpoint: '/mcp'; transport: 'streamable-http'; protocol_version: string;
    permissions: string[]; default_permissions: string[];
    sources: { source_id: string; name: string }[];
    scope_format: McpScope; scope_default: McpScope[];
    scope_default_mode?: 'account_library';
    tools: { name: string; permission: string; schema: Record<string, unknown> }[];
}
export interface McpAudit { id: number; token_id: string; operation: string; outcome: string; created_at: string }
export interface McpAudits { items: McpAudit[]; next_before: number | null }
export interface McpAuditQuery { limit?: number; before?: number; token_id?: string }
export interface McpExamples {
    endpoint: '/mcp'; authorization: string; headers: Record<string, string>;
    initialize: Record<string, unknown>; call: Record<string, unknown>;
}
