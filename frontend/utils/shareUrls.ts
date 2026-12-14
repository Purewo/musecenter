export interface ShareLocationOptions {
    origin?: string;
    pathname?: string;
    basePath?: string;
    publicSiteUrl?: string;
    apiBase?: string;
}
export interface ShareLocation {
    appBase: string;
    publicBase: string;
    apiBase: string;
    origin: string;
}
export const validShareToken = (value: unknown): value is string => typeof value === 'string' && value !== '.' && value !== '..' && /^[A-Za-z0-9_.-]{1,1024}$/.test(value);
export const validShareSongId = (value: unknown): value is string => typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
const directory = (value: URL) => { value.pathname = value.pathname.replace(/\/*$/, '/'); return value.href; };
const checkedUrl = (value: string, relativeTo?: string): URL => {
    const url = new URL(value, relativeTo);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Invalid public site configuration');
    return url;
};

export function getShareLocation(options: ShareLocationOptions = {}): ShareLocation {
    const env = (import.meta as ImportMeta & { env?: { BASE_URL?: string; VITE_PUBLIC_SITE_URL?: string } }).env;
    const origin = options.origin ?? (typeof location !== 'undefined' ? location.origin : '');
    const access = checkedUrl(origin);
    if (access.pathname !== '/') throw new Error('Expected current origin');
    const base = options.basePath ?? env?.BASE_URL ?? '/';
    let app: URL;
    if (base === './' || base === '') {
        // Relative Vite bases need the original app directory on a direct deep link.
        const pathname = options.pathname ?? (typeof location !== 'undefined' ? location.pathname : '/');
        const marker = pathname.lastIndexOf('/share/');
        const prefix = marker >= 0 ? pathname.slice(0, marker + 1) : pathname.endsWith('/') ? pathname : pathname.slice(0, pathname.lastIndexOf('/') + 1);
        app = checkedUrl(prefix || '/', access.href);
    } else {
        app = checkedUrl(base, access.href);
        // BASE_URL can be an asset CDN URL; the fallback page stays on the site visited.
        if (app.origin !== access.origin) app = checkedUrl(app.pathname, access.href);
    }
    const appBase = directory(app);
    const explicit = (options.publicSiteUrl ?? env?.VITE_PUBLIC_SITE_URL ?? '').trim();
    const publicBase = explicit ? directory(checkedUrl(explicit)) : appBase;
    const api = checkedUrl(options.apiBase ?? 'api', appBase);
    return { appBase, publicBase, apiBase: api.href.replace(/\/$/, ''), origin: access.origin };
}

export function buildSharePageUrl(pagePath: string, token: string, config = getShareLocation()): string {
    if (!validShareToken(token) || pagePath !== `share/${token}`) throw new Error('Invalid share page path');
    return new URL(pagePath, config.publicBase).href;
}

export function shareApiUrl(token: string, config: ShareLocation, kind?: 'stream' | 'cover' | 'avatar' | 'lyrics', songId?: string): string {
    if (!validShareToken(token)) throw new Error('Invalid share credential');
    const url = new URL(`${config.apiBase}/shares/${encodeURIComponent(token)}${kind ? '/' + kind : ''}`);
    if (songId !== undefined) {
        if (!validShareSongId(songId)) throw new Error('Invalid song ID');
        url.searchParams.set('songId', songId);
    }
    return url.href;
}

export type ShareRoute = { kind: 'share'; token: string } | { kind: 'invalid_share' } | null;
export function parseShareRoute(pathname: string, config = getShareLocation()): ShareRoute {
    // A configured public address may expose a different path alias to the
    // same application. Accept its exact route as well as the accessed base.
    const prefixes = [...new Set([config.appBase, config.publicBase].map(base => new URL(base).pathname + 'share'))].sort((a, b) => b.length - a.length);
    const prefix = prefixes.find(value => pathname === value || pathname.startsWith(value + '/'));
    if (!prefix) return null;
    const rest = pathname.slice(prefix.length + 1).replace(/\/$/, '');
    // Only the exact URL-safe credential segment; encoded separators/extra paths fail.
    if (!validShareToken(rest)) return { kind: 'invalid_share' };
    return { kind: 'share', token: rest };
}

export function resolveShareArtwork(value: string | null, token: string, kind: 'cover' | 'avatar', config: ShareLocation): string | null {
    if (value === null) return null;
    if (value === `/api/shares/${token}/${kind}`) return shareApiUrl(token, config, kind);
    if (kind === 'avatar') {
        const url = checkedUrl(value);
        if (url.protocol === 'https:') return url.href; // Backend has already applied its explicit public-origin policy.
    }
    throw new Error('Unexpected share artwork path');
}

// Call before rendering public images; the HTML must also contain an early
// <meta name="referrer" content="no-referrer"> so initial assets cannot leak paths.
export function installShareReferrerPolicy(doc: Document = document) {
    let meta = doc.querySelector<HTMLMetaElement>('meta[name="referrer"]');
    if (!meta) { meta = doc.createElement('meta'); meta.name = 'referrer'; doc.head.prepend(meta); }
    meta.content = 'no-referrer';
}
