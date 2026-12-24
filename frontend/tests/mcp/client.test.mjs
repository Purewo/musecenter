import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { Server } from 'node:net';
const listen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('No listening server allowed'); };
const storage = new Map();
globalThis.localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,v), removeItem: k => storage.delete(k) };
globalThis.CustomEvent ??= class extends Event { constructor(name, init) { super(name); this.detail = init?.detail; } };
globalThis.window = new EventTarget();
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const checks = [];
const check = async (name, fn) => { await fn(); checks.push(name); };
const deferred = () => { let resolve; const promise = new Promise(r => resolve=r); return { resolve, promise }; };
const tick = async () => { for (let i=0;i<20;i++) await Promise.resolve(); };
const token = { id: 'one', name: 'agent', permissions: ['library.read'], scopes: [], created_at: '2026-12-19T00:00:00Z', expires_at: '2027-01-01T00:00:00Z', revoked_at: null, secret_available: true };
const capabilities = { endpoint: '/mcp', transport: 'streamable-http', protocol_version: '2025-06-18', permissions: ['library.read'], default_permissions: ['library.read'], sources: [{ source_id: 'node', name: 'Music' }], scope_default: [], scope_format: { source_id: 'node-id', path: '/directory' }, tools: [{ name: 'library_search', permission: 'library.read', schema: {} }] };
const examples = { endpoint: '/mcp', authorization: 'Bearer <one-time agent secret>', headers: {}, initialize: {}, call: {} };
const body = { name: ' agent ', expires_at: new Date(Date.now()+86400000).toISOString(), permissions: ['library.read'], scopes: [{ source_id: 'node', path: 'music//pop/' }] };
const reply = (data, status=200, code=0) => new Response(JSON.stringify({ code, message: 'ignored', data }), { status });
let calls=[];
try {
    const { mcpClient, mcpTokenBody, parseMcpCapabilities, parseMcpToken } = await loader.ssrLoadModule('/utils/mcpClient.ts');
    const { createMcpManagement } = await loader.ssrLoadModule('/utils/mcpManagement.ts');
    const { TOKEN_KEY, setBackendBaseUrl } = await loader.ssrLoadModule('/utils/apiClient.ts');
    storage.set(TOKEN_KEY, 'account-a');
    await check('management uses JWT, no-store, code zero, exact routes and public projections', async () => {
        globalThis.fetch = async (url, options) => {
            calls.push({url,options});
            if (url.endsWith('/capabilities')) return reply(capabilities);
            if (url.endsWith('/examples')) return reply(examples);
            if (url.includes('/audits?')) return reply({items:[],next_before:null});
            if (options.method === 'POST') return reply({ token, secret: 'mcpa_test' });
            if (options.method === 'DELETE') return reply({...token,revoked_at:token.created_at});
            return reply({items:[{...token,secret:'must-strip',digest:'must-strip'}]});
        };
        assert.deepEqual(await mcpClient.capabilities(),capabilities);
        assert.deepEqual(await mcpClient.tokens(),[token]);
        assert.equal((await mcpClient.create(body)).secret,'mcpa_test');
        assert.equal((await mcpClient.revoke('one/encoded')).revoked_at,token.created_at);
        await mcpClient.audits({limit:10,before:20,token_id:'x&y'}); await mcpClient.examples();
        for (const c of calls) { assert.equal(c.options.headers.Authorization,'Bearer account-a'); assert.equal(c.options.cache,'no-store'); }
        assert.equal(calls[3].url,'/api/mcp/tokens/one%2Fencoded');
        assert.equal(calls[4].url,'/api/mcp/audits?limit=10&before=20&token_id=x%26y');
        const sent=JSON.parse(calls[2].options.body); assert.equal(sent.name,'agent'); assert.equal(sent.scopes[0].path,'/music/pop');
        assert.equal(parseMcpToken({...token,secret:'x'}).secret,undefined);
    });
    await check('management responses preserve explicit library scope modes', async () => {
        const all = { ...token, scope_mode: 'account_library' };
        const restricted = { ...token, id: 'two', scopes: [{ source_id: 'node', path: '/Music' }], scope_mode: 'restricted' };
        const legacy = { ...token, id: 'three', scope_mode: 'legacy_empty' };
        const revoked = { ...restricted, revoked_at: token.created_at };
        globalThis.fetch = async (url, options) => {
            if (url.endsWith('/capabilities')) return reply({ ...capabilities, scope_default_mode: 'account_library' });
            if (url.endsWith('/backfill')) return reply(all);
            if (options.method === 'DELETE') return reply(revoked);
            if (options.method === 'POST') return reply({ token: all, secret: 'mcpa_test' });
            return reply({ items: [all, restricted, legacy] });
        };
        assert.equal((await mcpClient.capabilities()).scope_default_mode, 'account_library');
        assert.deepEqual(await mcpClient.tokens(), [all, restricted, legacy]);
        assert.deepEqual((await mcpClient.create({ name: body.name, expires_at: body.expires_at })).token, all);
        assert.deepEqual(await mcpClient.revoke(restricted.id), revoked);
        assert.deepEqual(await mcpClient.backfill(all.id, { password: 'synthetic', secret: 'mcpa_test' }), all);
    });
    await check('absent and unrecognized modes keep the older scope representation', () => {
        assert.deepEqual(parseMcpToken(token), token);
        const scoped = { ...token, scopes: [{ source_id: 'node', path: '/Music' }] };
        assert.deepEqual(parseMcpToken(scoped), scoped);
        assert.deepEqual(parseMcpToken({ ...token, scope_mode: 'future_mode' }), token);
        assert.deepEqual(parseMcpCapabilities(capabilities), capabilities);
        assert.deepEqual(parseMcpCapabilities({ ...capabilities, scope_default_mode: 'future_mode' }), capabilities);
    });
    await check('create preserves omitted, empty and explicit scopes without serializing a mode', async () => {
        const input = { name: 'agent', expires_at: body.expires_at, scope_mode: 'account_library' };
        const sent = [];
        globalThis.fetch = async (_url, options) => {
            sent.push(JSON.parse(options.body));
            return reply({ token, secret: 'mcpa_test' });
        };
        await mcpClient.create(input);
        await mcpClient.create({ ...input, scopes: [] });
        await mcpClient.create({ ...input, scopes: body.scopes });
        const expected = { name: input.name, expires_at: input.expires_at };
        assert.deepEqual(sent, [
            expected,
            { ...expected, scopes: [] },
            { ...expected, scopes: [{ source_id: 'node', path: '/music/pop' }] },
        ]);
    });
    await check('safe validation rejects bad expiry, traversal, scopes and pagination', async () => {
        for (const v of [{...body,name:' '},{...body,expires_at:'2027-01-01'},{...body,expires_at:'1990-01-01T00:00:00Z'}, ...['../x','x/./y','%2e','C:/','a\\b'].map(path=>({...body,scopes:[{source_id:'node',path}]}))]) assert.throws(()=>mcpTokenBody(v));
        assert.deepEqual(mcpTokenBody({...body,permissions:[],scopes:[]}).permissions,[]);
        assert.throws(()=>mcpClient.audits({limit:101})); assert.throws(()=>mcpClient.audits({before:0}));
    });
    await check('HTTP and malformed failures remain distinct; messages cannot expose raw payload', async () => {
        for (const [status,kind] of [[400,'validation'],[403,'forbidden'],[404,'not_found'],[409,'limit'],[429,'limit'],[500,'server']]) {
            globalThis.fetch=async()=>reply(null,status,'permission_denied');
            await assert.rejects(mcpClient.tokens(),e=>e.kind===kind && e.status===status);
        }
        globalThis.fetch=async()=>reply({},200,20000); await assert.rejects(mcpClient.tokens(),e=>e.kind==='contract');
        globalThis.fetch=async()=>new Response('<html>proxy</html>'); await assert.rejects(mcpClient.tokens(),e=>e.kind==='contract');
        globalThis.fetch=async()=>{throw Error('secret in transport exception');}; await assert.rejects(mcpClient.tokens(),e=>e.kind==='network' && !e.message.includes('secret'));
    });
    await check('late 401 cannot clear replacement login; active 401 uses existing logout', async () => {
        const late=deferred(); globalThis.fetch=()=>late.promise;
        const p=mcpClient.tokens(); storage.set(TOKEN_KEY,'account-b'); late.resolve(reply(null,401,'authentication_required'));
        await assert.rejects(p,e=>e.kind==='stale'); assert.equal(storage.get(TOKEN_KEY),'account-b');
        globalThis.fetch=async()=>reply(null,401,'authentication_required');
        await assert.rejects(mcpClient.tokens(),e=>e.kind==='auth'); assert.equal(storage.has(TOKEN_KEY),false);
        let seen=0; globalThis.fetch=async()=>{seen++;}; await assert.rejects(mcpClient.tokens(),e=>e.kind==='auth'); assert.equal(seen,0);
        storage.set(TOKEN_KEY,'account-a');
    });
    await check('backend switch and abort suppress old management responses', async () => {
        for (const mode of ['backend','abort']) {
            const late=deferred(), controller=new AbortController(); globalThis.fetch=()=>late.promise;
            const p=mcpClient.tokens(controller.signal);
            if (mode==='backend') setBackendBaseUrl('/other-api'); else controller.abort();
            late.resolve(reply({items:[token]})); await assert.rejects(p,e=>e.kind==='stale');
        }
        setBackendBaseUrl('/api');
    });
    const fixture = (overrides={}, lifetime=60000) => {
        let scope='a';
        const api={capabilities:async()=>capabilities,tokens:async()=>[token],audits:async()=>({items:[],next_before:null}),examples:async()=>examples,create:async()=>({token,secret:'mcpa_test'}),revoke:async()=>({...token,revoked_at:token.created_at}),...overrides};
        const store=createMcpManagement(()=>scope,api,lifetime);
        return {store,setScope:s=>{scope=s;store.getSnapshot();}};
    };
    await check('refresh provides server capabilities, node catalog, tokens, examples and records', async () => {
        const {store}=fixture(); assert.equal(await store.refresh(),true);
        const s=store.getSnapshot(); assert.equal(s.status,'ready'); assert.deepEqual(s.capabilities,capabilities); assert.deepEqual(s.tokens,[token]); assert.deepEqual(s.examples,examples);
        await store.loadAudits({limit:10}); assert.deepEqual(store.getSnapshot().audits.items,[]);
    });
    await check('secret only in memory for sixty seconds or explicit dismiss; revoke clears it', async () => {
        const {store}=fixture({},10); await store.create(body); assert.equal(store.getSnapshot().secret,'mcpa_test');
        await new Promise(r=>setTimeout(r,30)); assert.equal(store.getSnapshot().secret,null);
        await store.create(body); store.dismissSecret(); assert.equal(store.getSnapshot().secret,null);
        await store.create(body); await store.revoke('one'); assert.equal(store.getSnapshot().secret,null); assert.ok(store.getSnapshot().tokens[0].revoked_at);
        assert.equal(storage.size,1);
    });
    await check('closing panel while create is pending suppresses late plaintext', async () => {
        const d=deferred(); const {store}=fixture({create:()=>d.promise});
        const pending=store.create(body); await tick(); store.dismissSecret(); d.resolve({token,secret:'mcpa_test'});
        await pending; assert.equal(store.getSnapshot().secret,null); assert.equal(store.getSnapshot().tokens.length,1);
    });
    await check('logout/switch clears all data, cancels pending and prevents queued writes inheriting identity', async () => {
        const d=deferred(); let revoked=0; const {store,setScope}=fixture({create:()=>d.promise,revoke:async()=>{revoked++;return token;}});
        await store.refresh(); const pending=store.create(body); const queued=store.revoke('one'); await tick(); setScope('b');
        assert.deepEqual(store.getSnapshot().tokens,[]); assert.equal(store.getSnapshot().capabilities,null);
        d.resolve({token,secret:'mcpa_test'}); assert.equal(await pending,false); assert.equal(await queued,false); assert.equal(revoked,0);
        setScope(null); assert.equal(store.getSnapshot().status,'not_authenticated'); assert.equal(await store.refresh(),false);
    });
    await check('failure is visible and creation is never automatically retried', async () => {
        let count=0; const {store}=fixture({create:async()=>{count++;throw Error('sensitive raw server message');}});
        assert.equal(await store.create(body),false); assert.equal(count,1); assert.deepEqual(store.getSnapshot().error,{kind:'network',code:'network',status:0}); assert.equal(store.getSnapshot().secret,null);
        assert.equal(await store.refresh(),true); assert.equal(count,1);
    });
    await check('audit append requires current filter and cursor, deduplicates and never mixes tokens', async () => {
        const row=id=>({id,token_id:'one',operation:'library_search',outcome:'success',created_at:token.created_at});
        let count=0; const {store}=fixture({audits:async()=>{count++;return count===1?{items:[row(3),row(2)],next_before:2}:{items:[row(2),row(1)],next_before:null};}});
        await store.loadAudits({token_id:'one'});
        assert.equal(await store.loadAudits({token_id:'two',before:2},true),false); assert.equal(count,1);
        assert.equal(await store.loadAudits({token_id:'one',before:1},true),false); assert.equal(count,1);
        assert.equal(await store.loadAudits({token_id:'one',before:2},true),true); assert.deepEqual(store.getSnapshot().audits.items.map(x=>x.id),[3,2,1]);
    });
    console.log(JSON.stringify({suite:'mcp_shared_client',passed:checks.length,checks,browser:false,private_storage:false}));
} finally { await loader.close(); Server.prototype.listen=listen; }
