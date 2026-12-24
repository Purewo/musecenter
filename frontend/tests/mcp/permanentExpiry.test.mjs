import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { Server } from 'node:net';

// Module loading only: never listen, run a browser, or contact a real backend.
const listen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('Test must not listen'); };
const values = new Map();
globalThis.localStorage = { getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k) };
globalThis.window = new EventTarget();
const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const originalNow = Date.now;
const now = Date.parse('2026-12-19T00:00:00Z');
Date.now = () => now;
const finite = new Date(now + 30 * 86400000).toISOString();
const token = { id: 'synthetic', name: 'AI', permissions: ['library.read'], scopes: [{source_id:'synthetic-node',path:'/Music'}], created_at: new Date(now).toISOString(), expires_at: null, revoked_at: null, secret_available: true };
const input = { name:' AI ', expires_at:null, permissions:token.permissions, scopes:token.scopes };
const checks = [];
const check = async (name, fn) => { await fn(); checks.push(name); };
const reply = data => new Response(JSON.stringify({code:0,message:'ok',data}));
try {
    const { mcpClient, mcpTokenBody, parseMcpToken } = await loader.ssrLoadModule('/utils/mcpClient.ts');
    const { TOKEN_KEY } = await loader.ssrLoadModule('/utils/apiClient.ts');
    const { createMcpManagement } = await loader.ssrLoadModule('/utils/mcpManagement.ts');
    values.set(TOKEN_KEY,'synthetic-account-jwt');
    await check('explicit null serializes as a required JSON field and preserves permissions/scopes', () => {
        const sent = mcpTokenBody(input);
        assert.equal(sent.name,'AI'); assert.equal(sent.expires_at,null);
        assert.ok(Object.hasOwn(sent,'expires_at'));
        assert.equal(JSON.parse(JSON.stringify(sent)).expires_at,null);
        assert.deepEqual(sent.permissions,input.permissions); assert.deepEqual(sent.scopes,input.scopes);
        assert.equal(input.name,' AI ');
    });
    await check('missing and illegal expiry reject before fetch instead of becoming permanent', () => {
        let requests=0; globalThis.fetch=async()=>{requests++;throw Error('Unexpected fetch');};
        const missing={...input}; delete missing.expires_at;
        for (const v of [missing, ...[undefined,'',' ','not-a-date',0,false,true,[],{},finite.slice(0,-1),'2026-12-18T00:00:00Z','9999-01-01T00:00:00Z'].map(expires_at=>({...input,expires_at}))]) {
            assert.throws(()=>mcpClient.create(v),e=>e.kind==='validation' && e.code==='invalid_expiry');
        }
        assert.equal(requests,0);
    });
    await check('finite 30 days, offset and exact 366-day bounds retain existing behavior', () => {
        for (const value of [finite,'2027-01-18T08:00:00+08:00',new Date(now+366*86400000).toISOString()]) {
            const sent=mcpTokenBody({...input,expires_at:value}); assert.equal(sent.expires_at,value); assert.notEqual(sent.expires_at,null);
        }
        for (const value of [new Date(now).toISOString(),new Date(now+366*86400000+1).toISOString()]) assert.throws(()=>mcpTokenBody({...input,expires_at:value}),e=>e.code==='invalid_expiry');
    });
    await check('token parser accepts explicit null and finite dates without renewing existing rows', () => {
        assert.deepEqual(parseMcpToken({...token,secret:'discard',digest:'discard'}),token);
        const old={...token,expires_at:'2020-01-01T00:00:00Z'};
        assert.deepEqual(parseMcpToken(old),old);
        assert.equal(parseMcpToken({...token,expires_at:finite}).expires_at,finite);
        const missing={...token}; delete missing.expires_at;
        for (const v of [missing,...[undefined,'',0,false,{},'invalid'].map(expires_at=>({...token,expires_at}))]) assert.throws(()=>parseMcpToken(v),e=>e.kind==='contract');
    });
    await check('create/list/revoke round trips null through account JWT management endpoints', async () => {
        const calls=[];
        globalThis.fetch=async(url,options)=>{
            calls.push({url,options});
            if (options.method==='POST') return reply({token,secret:'mcpa_synthetic'});
            if (options.method==='DELETE') return reply({...token,revoked_at:token.created_at});
            return reply({items:[token,{...token,id:'finite',expires_at:finite}]});
        };
        const created=await mcpClient.create(input); assert.equal(created.token.expires_at,null);
        assert.equal(created.secret,'mcpa_synthetic');
        assert.deepEqual((await mcpClient.tokens()).map(t=>t.expires_at),[null,finite]);
        const revoked=await mcpClient.revoke(token.id); assert.equal(revoked.expires_at,null); assert.ok(revoked.revoked_at);
        assert.equal(calls[0].url,'/api/mcp/tokens'); assert.equal(calls[2].options.method,'DELETE');
        assert.equal(JSON.parse(calls[0].options.body).expires_at,null);
        for (const c of calls) { assert.equal(c.options.headers.Authorization,'Bearer synthetic-account-jwt'); assert.equal(c.options.cache,'no-store'); }
    });
    await check('malformed successful responses do not silently become permanent tokens', async () => {
        const malformed={...token}; delete malformed.expires_at;
        for (const result of [malformed,{...token,expires_at:''}]) {
            globalThis.fetch=async()=>reply({items:[result]}); await assert.rejects(mcpClient.tokens(),e=>e.kind==='contract');
            globalThis.fetch=async()=>reply({token:result,secret:'mcpa_synthetic'}); await assert.rejects(mcpClient.create(input),e=>e.kind==='contract');
            globalThis.fetch=async()=>reply(result); await assert.rejects(mcpClient.revoke(token.id),e=>e.kind==='contract');
        }
    });
    await check('permanent validity never bypasses unchanged permission and directory validation', () => {
        for (const v of [{...input,permissions:'library.read'},{...input,scopes:[{source_id:'synthetic-node',path:'../escape'}]}]) assert.throws(()=>mcpTokenBody(v),e=>e.kind==='validation');
        assert.deepEqual(mcpTokenBody({...input,permissions:[],scopes:[]}).scopes,[]);
    });
    await check('permanent store creation retains 60-second secret display and account cleanup', async () => {
        const set=globalThis.setTimeout,clear=globalThis.clearTimeout;
        let scope='a',expiryCallback,delay,cleared=0;
        globalThis.setTimeout=(fn,ms)=>{expiryCallback=fn;delay=ms;return 123;};
        globalThis.clearTimeout=id=>{if(id===123)cleared++;};
        try {
            let submitted;
            const store=createMcpManagement(()=>scope,{ create:async body=>{submitted=body;return {token,secret:'mcpa_synthetic'};} });
            assert.equal(await store.create(input),true); assert.equal(submitted.expires_at,null);
            assert.equal(store.getSnapshot().secret,'mcpa_synthetic'); assert.equal(delay,60000);
            assert.equal(store.getSnapshot().secretExpiresAt,now+60000);
            expiryCallback(); assert.equal(store.getSnapshot().secret,null); assert.ok(cleared);
            assert.equal(store.getSnapshot().tokens[0].expires_at,null);
            await store.create(input); scope=null;
            assert.equal(store.getSnapshot().secret,null); assert.deepEqual(store.getSnapshot().tokens,[]);
        } finally { globalThis.setTimeout=set;globalThis.clearTimeout=clear; }
    });
    console.log(JSON.stringify({suite:'mcp_permanent_expiry_client',passed:checks.length,checks,browser:false,real_tokens_issued:false}));
} finally { Date.now=originalNow;await loader.close();Server.prototype.listen=listen; }
