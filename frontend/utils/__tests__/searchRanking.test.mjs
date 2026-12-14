import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {Server} from 'node:net';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {writeFile} from 'node:fs/promises';
const original=Server.prototype.listen;Server.prototype.listen=()=>{throw Error('listen forbidden');};
const loader=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,entries:[]}});
const checks=[];const check=async(name,fn)=>{await fn();checks.push({name,status:'passed'});};
const tick=()=>new Promise(r=>setTimeout(r,5));const flush=async()=>{for(let i=0;i<10;i++)await Promise.resolve();};
let child;
try {
 const {createSearchState}=await loader.ssrLoadModule('/utils/searchState.ts');
 const {createEffectivePlay,playThreshold}=await loader.ssrLoadModule('/utils/effectivePlay.ts');
 await check('IME_final_single_character_no_intermediate_or_demo_query',async()=>{
  const seen=[];const s=createSearchState(async q=>{seen.push(q);return {keywords:['小猫']};},()=> 'a',0);
  s.compositionStart();s.query('m');s.query('ma');await tick();assert.deepEqual(seen,[]);
  s.compositionEnd('猫');s.query('猫');await tick();assert.deepEqual(seen,['猫']);assert.equal(s.getSnapshot().status,'ready');s.dispose();
 });
 await check('late_response_abort_account_clear_and_failure_not_empty',async()=>{
  let context='a',resolve,signal;const s=createSearchState((q,p,x)=>{signal=x;return new Promise(r=>resolve=r);},()=>context,0);
  s.query('旧');await tick();const old=resolve;const oldSignal=signal;s.query('猫');await tick();assert.equal(oldSignal.aborted,true);
  resolve(['new']);await flush();old(['old']);await flush();assert.deepEqual(s.getSnapshot().data,['new']);
  s.query('猫');await tick();context='b';resolve(['a-private']);await flush();s.reset();assert.equal(s.getSnapshot().data,null);s.dispose();
  const failure=createSearchState(async()=>{throw Error('offline');},()=>context,0);failure.query('猫');await tick();assert.equal(failure.getSnapshot().status,'error');assert.equal(failure.getSnapshot().data,null);failure.dispose();
 });
 await check('audible_time_threshold_pause_seek_mute_retry_same_event_resume_no_duplicate',async()=>{
  let wall=0,scope='a',attempts=[],changed=0;
  const t=createEffectivePlay(async(...args)=>{attempts.push(args);if(attempts.length===1)throw Error('response lost');return {counted:false,duplicate:true,thresholdSeconds:8};},()=>scope,()=>changed++,()=>wall,()=> 'fixture-event-000001');
  const a={paused:false,muted:false,volume:1,seeking:false,readyState:4,currentTime:0,playbackRate:1,duration:10};
  t.begin('1',10);t.sample(a,false);wall+=1000;a.currentTime=90;t.sample(a,false);assert.equal(attempts.length,0);
  a.currentTime=0;t.sample(a,true);for(let i=0;i<8;i++){wall+=1000;a.currentTime++;t.sample(a,true);}await flush();assert.equal(attempts.length,1);
  t.stop();a.currentTime=200;wall+=5000;t.sample(a,true);wall+=1000;a.currentTime++;t.sample(a,true);await flush();assert.equal(attempts.length,2);assert.equal(attempts[0][1],attempts[1][1]);assert.equal(changed,1);
  for(let i=0;i<20;i++){wall+=1000;a.currentTime++;t.sample(a,true);}assert.equal(attempts.length,2);
  t.begin('2',100);a.muted=true;wall+=50000;a.currentTime+=50;t.sample(a,true);a.muted=false;t.sample(a,true);scope='b';wall+=50000;a.currentTime+=50;t.sample(a,true);assert.equal(attempts.length,2);
  assert.equal(playThreshold(0),30);assert.equal(playThreshold(10),8);assert.equal(playThreshold(.5),1);
 });
 const storage=new Map();globalThis.localStorage={getItem:k=>storage.get(k)??null,removeItem:k=>storage.delete(k)};globalThis.window=new EventTarget();
 child=spawn(process.env.SEARCH_PYTHON,['utils/__tests__/searchBridge.py'],{env:{...process.env,...JSON.parse(process.env.SEARCH_PY_ENV)},stdio:['pipe','pipe','pipe']});
 let stderr='';child.stderr.on('data',x=>stderr+=x);const queue=[];let readyResolve,readyReject;const ready=new Promise((r,j)=>{readyResolve=r;readyReject=j;});
 const lines=createInterface({input:child.stdout});lines.on('line',line=>{const data=JSON.parse(line);if(data.ready)readyResolve(data);else queue.shift()?.resolve(data);});
 const exit=new Promise(r=>child.once('exit',code=>{const e=Error(stderr);readyReject(e);queue.splice(0).forEach(x=>x.reject(e));r(code);}));
 const watchdog=setTimeout(()=>child.kill(),30000);
 try {
  const fixture=await ready;const exchange=x=>new Promise((resolve,reject)=>{queue.push({resolve,reject});child.stdin.write(JSON.stringify(x)+'\n');});
  const {apiClient,TOKEN_KEY}=await loader.ssrLoadModule('/utils/apiClient.ts');const requests=[];
  globalThis.fetch=async(url,opt={})=>{const reply=await exchange({path:url,method:opt.method??'GET',headers:Object.fromEntries(new Headers(opt.headers)),body:opt.body});requests.push({path:url,status:reply.status,body:JSON.parse(reply.body)});return new Response(reply.body,{status:reply.status});};
  storage.set(TOKEN_KEY,fixture.tokens.a);
  await check('WSGI_single_cat_parses_keywords_and_formal_pagination_keeps_server_order',async()=>{
   const suggestions=await apiClient.getSearchSuggestions('猫');assert.ok(suggestions.keywords.length>0&&suggestions.keywords.length<=8);
   const one=await apiClient.search('猫',1,2),two=await apiClient.search('猫',2,2);
   assert.equal(one.pagination.songs.total,4);assert.equal(one.songs[0].title,'猫');assert.equal(new Set([...one.songs,...two.songs].map(x=>x.id)).size,4);
   assert.ok(one.artists.some(a=>a.name==='狸猫歌手'));
  });
  await check('WSGI_effective_play_duplicate_frequency_tier_priority_and_account_isolation',async()=>{
   const event='fixture-real-event-0001',id=fixture.ids[1];
   assert.equal((await apiClient.recordPlayEvent(id,event,10)).counted,false);
   assert.equal((await apiClient.recordPlayEvent(id,event,30)).counted,true);
   assert.equal((await apiClient.recordPlayEvent(id,event,30)).duplicate,true);
   const a=await apiClient.search('猫',1,100);assert.equal(a.songs[0].title,'猫');assert.equal(a.songs[1].id,id);
   storage.set(TOKEN_KEY,fixture.tokens.b);const b=await apiClient.search('猫',1,100);assert.equal(b.songs[1].id,fixture.ids[0]);
   storage.delete(TOKEN_KEY);const anon=await apiClient.search('猫',1,100);assert.deepEqual(anon.songs.map(s=>s.id),b.songs.map(s=>s.id));
  });
  await check('WSGI_real_empty_vs_failure_and_scoped_errors',async()=>{
   assert.deepEqual((await apiClient.getSearchSuggestions('不存在')).keywords,[]);
   await assert.rejects(apiClient.search('猫',0,10));await assert.rejects(apiClient.recordPlayEvent(fixture.ids[0],'fixture-no-login-0001',30));
  });
  child.stdin.end();assert.equal(await exit,0);child=null;
  const report={passed:checks.length,checks,requests,backend_revision:process.env.SEARCH_BACKEND_REVISION??'unspecified',browser_started:false,listener_started:false,synthetic_only:true};
  await writeFile(process.env.SEARCH_REPORT,JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 } finally{clearTimeout(watchdog);}
} finally {if(child)child.kill();await loader.close();Server.prototype.listen=original;}
