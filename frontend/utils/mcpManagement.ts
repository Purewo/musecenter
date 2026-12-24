import { mcpClient, McpError } from './mcpClient';
import { accountSession } from './accountSession';
import { getBackendBaseUrl, TOKEN_KEY } from './apiClient';
import { SESSION_CHANGED } from './profileEvents';
import type { McpCapabilities, McpToken, McpCreateToken, McpAudits, McpAuditQuery, McpExamples } from '../types';

export interface McpManagementSnapshot {
    status: 'idle' | 'loading' | 'ready' | 'error' | 'not_authenticated';
    error: { kind: string; code: string; status: number } | null;
    capabilities: McpCapabilities | null; tokens: McpToken[]; audits: McpAudits;
    examples: McpExamples | null;
    secret: string | null; secretTokenId: string | null; secretExpiresAt: number | null;
}
export function createMcpManagement(readScope: () => string | null, api: typeof mcpClient = mcpClient, secretLifetimeMs = 60000) {
    const empty = (): McpManagementSnapshot => ({ status: scope ? 'idle' : 'not_authenticated', error: null, capabilities: null, tokens: [], audits: { items: [], next_before: null }, examples: null, secret: null, secretTokenId: null, secretExpiresAt: null });
    let scope = readScope(), generation = 0, reveal = 0, auditFilter = '';
    let state = empty(), queue: Promise<unknown> = Promise.resolve();
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listeners = new Set<() => void>();
    const emit = () => listeners.forEach(fn => fn());
    const dismissSecret = () => {
        reveal++; clearTimeout(timer); timer = undefined;
        state = { ...state, secret: null, secretTokenId: null, secretExpiresAt: null }; emit();
    };
    const sync = () => {
        const next = readScope();
        if (next !== scope) {
            scope = next; generation++; reveal++; controller?.abort(); controller = null;
            clearTimeout(timer); timer = undefined; queue = Promise.resolve(); auditFilter = ''; state = empty();
            queueMicrotask(emit);
        }
        return state;
    };
    // Capture scope on invocation, not on execution. Never retry token creation:
    // a lost response may already have created a credential on the server.
    const run = (work: (signal: AbortSignal) => Promise<(previous: McpManagementSnapshot) => McpManagementSnapshot>) => {
        sync(); if (!scope) return Promise.resolve(false);
        const captured = generation;
        const current = () => { sync(); return captured === generation; };
        const result = queue.then(async () => {
            if (!current()) return false;
            const request = new AbortController(); controller = request;
            state = { ...state, status: 'loading', error: null }; emit();
            try {
                const apply = await work(request.signal);
                if (!current()) return false;
                state = { ...apply(state), status: 'ready', error: null }; emit(); return true;
            } catch (error) {
                if (current()) {
                    const e = error instanceof McpError ? error : new McpError('network');
                    state = { ...state, status: 'error', error: { kind: e.kind, code: e.code, status: e.status } }; emit();
                }
                return false;
            } finally { if (controller === request) controller = null; }
        });
        queue = result; return result;
    };
    return {
        getSnapshot: sync,
        subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
        dismissSecret,
        refresh: () => run(async signal => {
            const [capabilities, tokens, audits, examples] = await Promise.all([api.capabilities(signal), api.tokens(signal), api.audits({}, signal), api.examples(signal)]);
            return previous => { auditFilter = ''; return { ...previous, capabilities, tokens, audits, examples }; };
        }),
        create: (input: McpCreateToken) => {
            dismissSecret(); const capturedReveal = reveal;
            // Detach mutable form values before waiting in the operation queue.
            const body = { ...input, permissions: input.permissions?.slice(), scopes: input.scopes?.map(s => ({ ...s })) };
            return run(async signal => {
                const created = await api.create(body, signal);
                return previous => {
                    const show = capturedReveal === reveal;
                    if (show) {
                        timer = setTimeout(dismissSecret, secretLifetimeMs);
                    }
                    return { ...previous, tokens: [created.token, ...previous.tokens.filter(t => t.id !== created.token.id)], secret: show ? created.secret : null, secretTokenId: show ? created.token.id : null, secretExpiresAt: show ? Date.now() + secretLifetimeMs : null };
                };
            });
        },
        revoke: (id: string) => {
            sync(); if (state.secretTokenId === id) dismissSecret();
            return run(async signal => {
                const token = await api.revoke(id, signal);
                return previous => ({ ...previous, tokens: previous.tokens.map(t => t.id === token.id ? token : t) });
            });
        },
        loadAudits: (query: McpAuditQuery = {}, append = false) => {
            const q = { ...query };
            return run(async signal => {
                const filter = q.token_id ?? '';
                if (append && (filter !== auditFilter || q.before === undefined || q.before !== state.audits.next_before)) throw new McpError('validation', 400, 'invalid_pagination');
                const data = await api.audits(q, signal);
                return previous => { auditFilter = filter; return { ...previous, audits: { items: append ? [...new Map([...previous.audits.items, ...data.items].map(a => [a.id, a])).values()] : data.items, next_before: data.next_before } }; };
            });
        },
    };
}
export const mcpManagement = createMcpManagement(() => localStorage.getItem(TOKEN_KEY)
    ? JSON.stringify([accountSession.getSnapshot().generation, getBackendBaseUrl(), localStorage.getItem(TOKEN_KEY)]) : null);
if (typeof window !== 'undefined') {
    const sync = () => { mcpManagement.getSnapshot(); };
    window.addEventListener(SESSION_CHANGED, sync);
    window.addEventListener('auth:expired', sync);
    window.addEventListener('storage', sync);
}
