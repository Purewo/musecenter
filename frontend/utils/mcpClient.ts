import { getBackendBaseUrl, TOKEN_KEY, setAuthToken } from './apiClient';
import type { McpCapabilities, McpToken, McpCreateToken, McpCreatedToken, McpAudits, McpAuditQuery, McpExamples, McpScope } from '../types';
import type { McpRevealToken, McpBackfillToken, McpRevealedToken } from '../types';

export class McpError extends Error {
    constructor(public kind: 'auth' | 'forbidden' | 'validation' | 'not_found' | 'limit' | 'network' | 'server' | 'contract' | 'stale', public status = 0, public code = kind as string) {
        super(code); this.name = 'McpError';
    }
}
const invalid = (): never => { throw new McpError('contract'); };
const object = (v: any): Record<string, any> => v && typeof v === 'object' && !Array.isArray(v) ? v : invalid();
const str = (v: any): string => typeof v === 'string' ? v : invalid();
const isAgentSecret = (v: string): boolean => /^mcpa_[A-Za-z0-9_-]+$/.test(v) && v === v.trim();
const strings = (v: any): string[] => Array.isArray(v) ? v.map(str) : invalid();
const date = (v: any): string => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : invalid();
const int = (v: any): number => Number.isSafeInteger(v) && v > 0 ? v : invalid();
const rows = <T>(v: any, parse: (x: any) => T): T[] => Array.isArray(v) ? v.map(parse) : invalid();
const scopes = (v: any): McpScope[] => rows(v, s => ({ source_id: str(object(s).source_id), path: str(s.path) }));
export const parseMcpToken = (v: any): McpToken => {
    const t = object(v);
    if (typeof t.secret_available !== 'boolean') invalid();
    // Project public fields only; an unexpected digest/secret must never enter lists.
    const token: McpToken = {
        id: str(t.id),
        name: str(t.name),
        permissions: strings(t.permissions),
        scopes: scopes(t.scopes),
        created_at: date(t.created_at),
        expires_at: t.expires_at === null ? null : date(t.expires_at),
        revoked_at: t.revoked_at === null ? null : date(t.revoked_at),
        secret_available: t.secret_available,
    };
    const mode: unknown = t.scope_mode;
    if (mode === 'account_library' || mode === 'restricted' || mode === 'legacy_empty') {
        token.scope_mode = mode;
    }
    return token;
};
export const parseMcpCapabilities = (v: any): McpCapabilities => {
    const c = object(v);
    if (c.endpoint !== '/mcp' || c.transport !== 'streamable-http') invalid();
    const capabilities: McpCapabilities = {
        endpoint: '/mcp',
        transport: 'streamable-http',
        protocol_version: str(c.protocol_version),
        permissions: strings(c.permissions),
        default_permissions: strings(c.default_permissions),
        sources: rows(c.sources, s => ({ source_id: str(object(s).source_id), name: str(s.name) })),
        scope_format: { source_id: str(object(c.scope_format).source_id), path: str(c.scope_format.path) },
        scope_default: scopes(c.scope_default),
        tools: rows(c.tools, t => ({ name: str(object(t).name), permission: str(t.permission), schema: object(t.schema) })),
    };
    if (c.scope_default_mode === 'account_library') {
        capabilities.scope_default_mode = c.scope_default_mode;
    }
    return capabilities;
};
export const parseMcpAudits = (v: any): McpAudits => {
    const a = object(v);
    return { items: rows(a.items, r => ({ id: int(object(r).id), token_id: str(r.token_id), operation: str(r.operation), outcome: str(r.outcome), created_at: date(r.created_at) })), next_before: a.next_before === null ? null : int(a.next_before) };
};
export const parseMcpExamples = (v: any): McpExamples => {
    const e = object(v);
    if (e.endpoint !== '/mcp') invalid();
    const headers = object(e.headers);
    return { endpoint: '/mcp', authorization: str(e.authorization), headers: Object.fromEntries(Object.entries(headers).map(([k, val]) => [k, str(val)])), initialize: object(e.initialize), call: object(e.call) };
};
export function mcpTokenBody(input: McpCreateToken): McpCreateToken {
    const name = input.name.trim();
    if (!name || [...name].length > 80) throw new McpError('validation', 400, 'invalid_name');
    // Do not coerce absent/undefined/empty/false values into permanent grants.
    if (!Object.prototype.hasOwnProperty.call(input, 'expires_at')) throw new McpError('validation', 400, 'invalid_expiry');
    if (input.expires_at !== null) {
        const value = input.expires_at;
        const expiry = typeof value === 'string' ? Date.parse(value) : NaN;
        const now = Date.now();
        if (typeof value !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(expiry) || expiry <= now || expiry > now + 366 * 86400000) throw new McpError('validation', 400, 'invalid_expiry');
    }
    const body: McpCreateToken = { name, expires_at: input.expires_at };
    if (input.permissions !== undefined) {
        if (!Array.isArray(input.permissions) || input.permissions.some(p => typeof p !== 'string')) throw new McpError('validation', 400, 'invalid_permissions');
        body.permissions = [...new Set(input.permissions)];
    }
    if (input.scopes !== undefined) {
        if (!Array.isArray(input.scopes) || input.scopes.length > 50) throw new McpError('validation', 400, 'invalid_scopes');
        body.scopes = input.scopes.map(s => {
            if (typeof s.source_id !== 'string' || !s.source_id || typeof s.path !== 'string' || s.path.length > 1024 || /[\\%:\x00-\x1f]/.test(s.path) || s.path.split('/').some(p => p === '.' || p === '..')) throw new McpError('validation', 400, 'invalid_path');
            return { source_id: s.source_id, path: '/' + s.path.split('/').filter(Boolean).join('/') };
        });
    }
    return body;
}

// Management is code=0, unlike legacy code=20000. Reuse the existing JWT and
// auth notifications, without changing the legacy client's envelope contract.
async function request<T>(path: string, parse: (v: any) => T, signal?: AbortSignal, method = 'GET', body?: unknown, sensitive = false): Promise<T> {
    if (signal?.aborted) throw new McpError('stale');
    const base = getBackendBaseUrl(), token = localStorage.getItem(TOKEN_KEY);
    if (!token) throw new McpError('auth', 401, 'authentication_required');
    let response: Response;
    try {
        response = await fetch(`${base}/mcp${path}`, { method, signal, cache: 'no-store', credentials: 'same-origin', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch { throw new McpError('network'); }
    const current = () => !signal?.aborted && base === getBackendBaseUrl() && token === localStorage.getItem(TOKEN_KEY);
    if (!current()) throw new McpError('stale');
    let envelope: any;
    try { envelope = await response.json(); } catch { envelope = null; }
    if (!current()) throw new McpError('stale');
    if (response.status === 401) {
        setAuthToken(null);
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('auth:expired'));
        throw new McpError('auth', 401, 'authentication_required');
    }
    if (!response.ok) {
        const code = typeof envelope?.code === 'string' && /^[a-z_]{1,64}$/.test(envelope.code) && (!sensitive || secretErrorCodes.has(envelope.code)) ? envelope.code : `http_${response.status}`;
        throw new McpError(response.status === 403 ? 'forbidden' : response.status === 404 ? 'not_found' : [409, 429].includes(response.status) ? 'limit' : response.status >= 500 ? 'server' : 'validation', response.status, code);
    }
    if (!envelope || envelope.code !== 0 || !('data' in envelope)) throw new McpError('contract', response.status);
    return parse(envelope.data);
}
// Never surface arbitrary server text (which could echo submitted credentials).
const secretErrorCodes = new Set(['invalid_arguments', 'token_secret_mismatch', 'authentication_required', 'password_verification_failed', 'origin_forbidden', 'token_not_found', 'token_inactive', 'token_secret_not_stored', 'token_secret_already_stored', 'token_key_unavailable', 'token_secret_unavailable']);
function secretRequestBody(id: string, input: McpRevealToken | McpBackfillToken, backfill = false): McpRevealToken | McpBackfillToken {
    if (typeof id !== 'string' || !id || !input || typeof input.password !== 'string' || !input.password) throw new McpError('validation', 400, 'invalid_arguments');
    if (!backfill) return { password: input.password };
    const secret = (input as McpBackfillToken).secret;
    if (typeof secret !== 'string' || !isAgentSecret(secret)) throw new McpError('validation', 400, 'invalid_arguments');
    return { password: input.password, secret };
}
export const mcpClient = {
    capabilities: (s?: AbortSignal) => request('/capabilities', parseMcpCapabilities, s),
    tokens: (s?: AbortSignal) => request('/tokens', v => rows(object(v).items, parseMcpToken), s),
    create: (input: McpCreateToken, s?: AbortSignal) => request<McpCreatedToken>('/tokens', v => {
        const token = parseMcpToken(object(v).token), secret = str(v.secret);
        if (!isAgentSecret(secret)) invalid();
        return { token, secret };
    }, s, 'POST', mcpTokenBody(input)),
    revoke: (id: string, s?: AbortSignal) => request(`/tokens/${encodeURIComponent(id)}`, parseMcpToken, s, 'DELETE'),
    // Call directly from the interaction, with an AbortSignal. No unlock ticket,
    // cache, shared-store retention or automatic retry is created here.
    reveal: (id: string, input: McpRevealToken, s?: AbortSignal) => {
        const body = secretRequestBody(id, input);
        return request<McpRevealedToken>(`/tokens/${encodeURIComponent(id)}/reveal`, v => {
            const secret = str(object(v).secret);
            if (!isAgentSecret(secret)) invalid();
            return { secret };
        }, s, 'POST', body, true);
    },
    backfill: (id: string, input: McpBackfillToken, s?: AbortSignal) => {
        const body = secretRequestBody(id, input, true);
        return request(`/tokens/${encodeURIComponent(id)}/backfill`, parseMcpToken, s, 'POST', body, true);
    },
    audits: (q: McpAuditQuery = {}, s?: AbortSignal) => {
        const params = new URLSearchParams();
        if (q.limit !== undefined) { if (!Number.isInteger(q.limit) || q.limit < 1 || q.limit > 100) throw new McpError('validation'); params.set('limit', String(q.limit)); }
        if (q.before !== undefined) { if (!Number.isSafeInteger(q.before) || q.before < 1) throw new McpError('validation'); params.set('before', String(q.before)); }
        if (q.token_id !== undefined) params.set('token_id', q.token_id);
        return request(`/audits?${params}`, parseMcpAudits, s);
    },
    examples: (s?: AbortSignal) => request('/examples', parseMcpExamples, s),
};
