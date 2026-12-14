export class ApiError extends Error {
    constructor(message: string, public status = 0, public code?: number,
        public reason?: 'transport' | 'contract' | 'stale') {
        super(message);
        this.name = 'ApiError';
    }
}

export type PlaylistEditErrorKind = 'validation' | 'busy' | 'auth' | 'forbidden' |
    'not_found' | 'too_large' | 'server' | 'network' | 'contract';

export class PlaylistEditError extends Error {
    constructor(
        message: string,
        public kind: PlaylistEditErrorKind,
        public field?: 'name' | 'description' | 'cover',
        public status = 0,
        public code?: number,
    ) {
        super(message);
        this.name = 'PlaylistEditError';
    }
}

export const toPlaylistEditError = (error: unknown): PlaylistEditError => {
    if (error instanceof PlaylistEditError) return error;
    if (error instanceof ApiError) {
        const kind = error.status === 401 || error.code === 41001 ? 'auth' :
            error.status === 403 || error.code === 41003 ? 'forbidden' :
            error.status === 404 ? 'not_found' : error.status === 413 ? 'too_large' :
            error.status === 400 ? 'validation' : error.status >= 500 ? 'server' : 'network';
        return new PlaylistEditError(error.message, kind, kind === 'too_large' ? 'cover' : undefined,
            error.status, error.code);
    }
    return new PlaylistEditError(error instanceof Error ? error.message : '请求失败，请重试', 'network');
};
