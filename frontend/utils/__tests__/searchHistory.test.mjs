import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { Server } from 'node:net';
const listen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('Test must not listen'); };
const values = new Map();
globalThis.localStorage = { getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k) };
globalThis.window = new EventTarget();
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const checks = [];
const check = async (name, fn) => { await fn(); checks.push(name); };
const flush = async () => { for (let i=0;i<20;i++) await Promise.resolve(); };
const deferred = () => { let resolve; const promise = new Promise(r => resolve=r); return { promise, resolve }; };
try {
    const { createSearchHistory, parseSearchHistory } = await loader.ssrLoadModule('/utils/searchHistory.ts');
    const { apiClient, TOKEN_KEY, setAuthToken } = await loader.ssrLoadModule('/utils/apiClient.ts');
    await check('blank and anonymous submissions do not write; trim only actual submissions', async () => {
        let scope = null; const seen=[];
        const s=createSearchHistory(()=>scope,{get:async()=>({list:[]}),submit:async q=>{seen.push(q);return {list:[q]};},clear:async()=>({list:[]})});
        await s.submit('private'); assert.equal(s.getSnapshot().status,'not_authenticated');
        scope='a'; await s.submit('  '); assert.deepEqual(seen,[]);
        await s.submit(' 猫 '); assert.deepEqual(seen,['猫']); assert.deepEqual(s.getSnapshot().list,['猫']);
        await s.submit('😀'.repeat(201)); assert.equal(seen.length,1); assert.equal(s.getSnapshot().status,'error');
    });
    await check('refresh/reopen reads latest remote data and clear is server authoritative', async () => {
        let remote=['电脑']; let reads=0;
        const s=createSearchHistory(()=>'a',{get:async()=>{reads++;return {list:remote};},submit:async q=>({list:remote=[q,...remote.filter(x=>x!==q)].slice(0,20)}),clear:async()=>({list:remote=[]})});
        await s.refresh(); assert.deepEqual(s.getSnapshot().list,['电脑']);
        remote=['手机','电脑']; await s.refresh(); assert.equal(reads,2); assert.deepEqual(s.getSnapshot().list,remote);
        await s.submit('电脑'); assert.deepEqual(s.getSnapshot().list,['电脑','手机']);
        await s.clear(); assert.deepEqual(remote,[]); await s.refresh(); assert.deepEqual(s.getSnapshot().list,[]);
    });
    await check('POST DELETE GET serialize despite delayed writes', async () => {
        const gate=deferred(); const seen=[];
        const s=createSearchHistory(()=>'a',{get:async()=>{seen.push('get');return {list:[]};},submit:async()=>{seen.push('post');return gate.promise;},clear:async()=>{seen.push('delete');return {list:[]};}});
        const p=s.submit('猫'),c=s.clear(),r=s.refresh(); await flush(); assert.deepEqual(seen,['post']);
        gate.resolve({list:['猫']}); await Promise.all([p,c,r]); assert.deepEqual(seen,['post','delete','get']); assert.deepEqual(s.getSnapshot().list,[]);
    });
    await check('account switch aborts active work, skips queued old writes and ignores late results', async () => {
        let scope='a', signal; const gate=deferred(); const seen=[];
        const s=createSearchHistory(()=>scope,{get:async x=>{signal=x;return scope==='a'?gate.promise:{list:['B']};},submit:async q=>{seen.push(q);return {list:[q]};},clear:async()=>({list:[]})});
        const old=s.refresh(),queued=s.submit('A-secret'); await flush(); scope='b';
        assert.deepEqual(s.getSnapshot().list,[]); assert.equal(signal.aborted,true);
        await s.refresh(); gate.resolve({list:['A-secret']}); await Promise.all([old,queued]);
        assert.deepEqual(s.getSnapshot().list,['B']); assert.deepEqual(seen,[]);
        scope=null; assert.equal(s.getSnapshot().status,'not_authenticated'); assert.deepEqual(s.getSnapshot().list,[]);
    });
    await check('failure and malformed response expose errors without demo or local fallback; retry works', async () => {
        let response=()=>{throw Error('offline');};
        const s=createSearchHistory(()=>'a',{get:async()=>response(),submit:async()=>({list:[]}),clear:async()=>{throw Error('clear failed');}});
        await s.refresh(); assert.equal(s.getSnapshot().error,'offline'); assert.deepEqual(s.getSnapshot().list,[]);
        response=()=>({list:['real']}); await s.refresh(); await s.clear(); assert.equal(s.getSnapshot().error,'clear failed'); assert.deepEqual(s.getSnapshot().list,['real']);
        response=()=>({list:['fake','fake']}); await s.refresh(); assert.equal(s.getSnapshot().status,'error');
        assert.throws(()=>parseSearchHistory({list:[1]})); assert.throws(()=>parseSearchHistory({keywords:['fake']}));
        response=()=>({list:[]}); await s.refresh(); assert.equal(s.getSnapshot().status,'ready');
    });
    await check('API methods use bearer envelope, no-store, exact paths and keyword body; stale auth does not expire new login', async () => {
        setAuthToken('token-a'); const requests=[];
        globalThis.fetch=async(url,options)=>{requests.push({url,options});return new Response(JSON.stringify({code:20000,message:'OK',data:{list:[]}}));};
        await apiClient.getSearchHistory(); await apiClient.submitSearchHistory('猫'); await apiClient.clearSearchHistory();
        assert.deepEqual(requests.map(x=>x.options.method??'GET'),['GET','POST','DELETE']);
        for(const x of requests){assert.equal(x.url,'/api/user/search-history');assert.equal(x.options.cache,'no-store');assert.equal(x.options.headers.get('Authorization'),'Bearer token-a');}
        assert.deepEqual(JSON.parse(requests[1].options.body),{keyword:'猫'});
        const late=deferred(); globalThis.fetch=()=>late.promise;
        const pending=apiClient.getSearchHistory(); setAuthToken('token-b');
        late.resolve(new Response(JSON.stringify({code:41001,message:'expired',data:null}))); await assert.rejects(pending,/stale/); assert.equal(localStorage.getItem(TOKEN_KEY),'token-b');
    });
    // Focused source checks cover integration points without running a browser.
    await check('single shared submit entry; hook refreshes on reopening and foreground', async () => {
        const { readFile }=await import('node:fs/promises');
        const nav=await readFile('hooks/useAppNavigation.ts','utf8');
        const hook=await readFile('hooks/useSearchHistory.ts','utf8');
        assert.equal(nav.split('searchHistory.submit(q)').length-1,1);
        assert.match(nav,/if \(q.trim\(\)\)/);
        assert.match(hook,/\[isOpen\]/); assert.match(hook,/visibilitychange/); assert.match(hook,/'focus'/);
        // Transform only the changed hooks; consolidated typecheck/build belongs to integration.
        assert.ok(await loader.transformRequest('/hooks/useSearchHistory.ts'));
        assert.ok(await loader.transformRequest('/hooks/useAppNavigation.ts'));
    });
    console.log(JSON.stringify({passed:checks.length,checks,browser_started:false,listener_started:false}));
} finally { await loader.close(); Server.prototype.listen=listen; }
