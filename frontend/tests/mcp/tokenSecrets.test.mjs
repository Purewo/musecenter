import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { Server } from 'node:net';

// Offline module loading only. All credentials and responses are synthetic.
const listen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('Test must not listen'); };
const storage = new Map();
const writes = [];
globalThis.localStorage = {
    getItem: k => storage.get(k) ?? null,
    setItem: (k, v) => { writes.push([k, v]); storage.set(k, v); },
    removeItem: k => storage.delete(k),
};
globalThis.sessionStorage = { setItem() { assert.fail('No session persistence'); } };
globalThis.window = new EventTarget();
globalThis.CustomEvent ??= class extends Event {};
const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const token = { id: 'synthetic', name: 'AI', permissions: ['library.read'], scopes: [], created_at: '2026-12-19T00:00:00Z', expires_at: null, revoked_at: null, secret_available: true };
const password = ' synthetic password ';
const secret = 'mcpa_synthetic_test_only';
const reply = (data, status = 200, code = 0) => new Response(JSON.stringify({ code, message: password + secret, data }), { status });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const checks = [];
const check = async (name, fn) => { await fn(); checks.push(name); };
try {
    const { mcpClient, parseMcpToken } = await loader.ssrLoadModule('/utils/mcpClient.ts');
    const { TOKEN_KEY, setBackendBaseUrl } = await loader.ssrLoadModule('/utils/apiClient.ts');
    storage.set(TOKEN_KEY, 'synthetic-account-jwt');
    await check('availability is a strict public boolean; secrets never enter token rows', async () => {
        for (const available of [true, false]) {
            assert.deepEqual(parseMcpToken({ ...token, secret_available: available, secret, password, secret_ciphertext: 'discard', token_hash: 'discard' }), { ...token, secret_available: available });
        }
        const missing = { ...token }; delete missing.secret_available;
        for (const row of [missing, ...[null, 0, 'false', {}].map(secret_available => ({ ...token, secret_available }))]) assert.throws(() => parseMcpToken(row), e => e.kind === 'contract');
        globalThis.fetch = async () => reply({ items: [{ ...token, secret_available: false }] });
        assert.equal((await mcpClient.tokens())[0].secret_available, false);
    });
    await check('reveal and backfill POST exact projected bodies using account JWT and no-store', async () => {
        const calls = [];
        globalThis.fetch = async (url, options) => {
            calls.push({ url, options });
            return url.endsWith('/reveal') ? reply({ secret, password, unexpected: 'discard' }) : reply({ ...token, secret, password });
        };
        const controller = new AbortController();
        assert.deepEqual(await mcpClient.reveal('id/with?chars', { password, secret, unrelated: true }, controller.signal), { secret });
        assert.deepEqual(await mcpClient.backfill('id/with?chars', { password, secret, unrelated: true }, controller.signal), token);
        assert.deepEqual(calls.map(c => c.url), ['/api/mcp/tokens/id%2Fwith%3Fchars/reveal', '/api/mcp/tokens/id%2Fwith%3Fchars/backfill']);
        assert.deepEqual(JSON.parse(calls[0].options.body), { password });
        assert.deepEqual(JSON.parse(calls[1].options.body), { password, secret });
        for (const { options } of calls) {
            assert.equal(options.method, 'POST'); assert.equal(options.cache, 'no-store'); assert.equal(options.signal, controller.signal);
            assert.equal(options.credentials, 'same-origin'); assert.equal(options.headers.Authorization, 'Bearer synthetic-account-jwt');
        }
        assert.deepEqual(writes, []); assert.equal(storage.size, 1);
    });
    await check('invalid interaction data fails safely before network without trimming password', () => {
        let count = 0; globalThis.fetch = async () => { count++; assert.fail('Unexpected network'); };
        for (const input of [null, {}, { password: '' }, { password: 123 }]) {
            assert.throws(() => mcpClient.reveal('id', input), e => e.code === 'invalid_arguments');
            assert.throws(() => mcpClient.backfill('id', input), e => e.code === 'invalid_arguments');
        }
        for (const bad of [undefined, '', 'mcpa_', ' mcpa_test', 'mcpa_test\n', 123]) assert.throws(() => mcpClient.backfill('id', { password, secret: bad }), e => e.code === 'invalid_arguments');
        assert.throws(() => mcpClient.reveal('', { password }), e => e.code === 'invalid_arguments');
        assert.equal(count, 0);
    });
    await check('all contract error codes are retained with bounded messages and no automatic retry', async () => {
        const cases = [[400,'invalid_arguments'], [400,'token_secret_mismatch'], [403,'password_verification_failed'], [403,'origin_forbidden'], [404,'token_not_found'], [409,'token_inactive'], [409,'token_secret_not_stored'], [409,'token_secret_already_stored'], [503,'token_key_unavailable'], [503,'token_secret_unavailable']];
        for (const [status, code] of cases) {
            let count = 0; globalThis.fetch = async () => { count++; return reply(null, status, code); };
            for (const invoke of [() => mcpClient.reveal('id', { password }), () => mcpClient.backfill('id', { password, secret })]) {
                await assert.rejects(invoke(), e => e.code === code && e.status === status && e.message === code && !JSON.stringify(e).includes(secret));
            }
            assert.equal(count, 2);
        }
    });
    await check('HTML 429 and unknown or echoed sensitive error codes are safely normalized', async () => {
        for (const operation of ['reveal', 'backfill']) {
            globalThis.fetch = async () => new Response('<html>sensitive proxy text</html>', { status: 429 });
            await assert.rejects(mcpClient[operation]('id', { password, secret }), e => e.kind === 'limit' && e.code === 'http_429');
            globalThis.fetch = async () => reply(null, 503, secret);
            await assert.rejects(mcpClient[operation]('id', { password, secret }), e => e.kind === 'server' && e.code === 'http_503' && !JSON.stringify(e).includes(secret));
            globalThis.fetch = async () => { throw Error(password + secret); };
            await assert.rejects(mcpClient[operation]('id', { password, secret }), e => e.kind === 'network' && e.message === 'network');
        }
    });
    await check('malformed success data is rejected rather than exposing arbitrary payload', async () => {
        for (const data of [null, {}, { secret: '' }, { secret: 'not-a-token' }, { secret: 123 }]) {
            globalThis.fetch = async () => reply(data);
            await assert.rejects(mcpClient.reveal('id', { password }), e => e.kind === 'contract');
        }
        globalThis.fetch = async () => reply({ ...token, secret_available: 'true' });
        await assert.rejects(mcpClient.backfill('id', { password, secret }), e => e.kind === 'contract');
    });
    await check('account/backend changes or panel abort discard pending plaintext or backfill rows', async () => {
        for (const operation of ['reveal', 'backfill']) for (const mode of ['account', 'backend', 'abort']) {
            storage.set(TOKEN_KEY, 'synthetic-account-jwt'); setBackendBaseUrl('/api');
            const d = deferred(), controller = new AbortController();
            globalThis.fetch = () => d.promise;
            const pending = mcpClient[operation]('id', { password, secret }, controller.signal);
            if (mode === 'account') storage.set(TOKEN_KEY, 'synthetic-replacement');
            if (mode === 'backend') setBackendBaseUrl('/other-api');
            if (mode === 'abort') controller.abort();
            d.resolve(reply(operation === 'reveal' ? { secret } : token));
            await assert.rejects(pending, e => e.kind === 'stale');
        }
        storage.set(TOKEN_KEY, 'synthetic-account-jwt'); setBackendBaseUrl('/api');
    });
    await check('account change during response parsing also prevents plaintext delivery', async () => {
        const data = deferred(), entered = deferred();
        globalThis.fetch = async () => ({ ok: true, status: 200, json: () => { entered.resolve(); return data.promise; } });
        const pending = mcpClient.reveal('id', { password });
        await entered.promise; storage.set(TOKEN_KEY, 'synthetic-replacement'); data.resolve({ code: 0, data: { secret } });
        await assert.rejects(pending, e => e.kind === 'stale');
    });
    await check('current 401 expires login; missing login and pre-aborted requests never fetch', async () => {
        globalThis.fetch = async () => reply(null, 401, 'authentication_required');
        await assert.rejects(mcpClient.reveal('id', { password }), e => e.kind === 'auth');
        assert.equal(storage.has(TOKEN_KEY), false);
        let count = 0; globalThis.fetch = async () => { count++; };
        await assert.rejects(mcpClient.backfill('id', { password, secret }), e => e.kind === 'auth');
        storage.set(TOKEN_KEY, 'synthetic-account-jwt');
        const controller = new AbortController(); controller.abort();
        await assert.rejects(mcpClient.reveal('id', { password }, controller.signal), e => e.kind === 'stale');
        assert.equal(count, 0);
    });
    console.log(JSON.stringify({ suite: 'mcp_token_secrets_client', passed: checks.length, checks, browser: false, real_credentials: false }));
} finally { await loader.close(); Server.prototype.listen = listen; }
