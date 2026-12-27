import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFile} from 'node:fs/promises';
const load=async name=>import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(await readFile(new URL(name,import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText).toString('base64'));
const {createNativeAudioPlayback}=await load('../nativeAudioPlayback.ts');
const {createEffectivePlay}=await load('../effectivePlay.ts');
const flush=async()=>{for(let i=0;i<40;i++)await Promise.resolve();};
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
class Audio extends EventTarget {
 src='';currentSrc='';currentTime=0;duration=209;readyState=0;paused=true;ended=false;seeking=false;error=null;volume=.5;muted=false;playbackRate=1;loads=0;plays=0;
 ranges=[];get buffered(){return{length:this.ranges.length,start:i=>this.ranges[i][0],end:i=>this.ranges[i][1]};}
 load(){this.loads++;this.readyState=0;this.currentSrc='';}removeAttribute(){this.src='';}pause(){this.paused=true;this.dispatchEvent(new Event('pause'));}
 async play(){this.plays++;this.paused=false;}
 ready(){this.currentSrc=this.src;this.readyState=1;this.dispatchEvent(new Event('loadedmetadata'));this.readyState=3;this.dispatchEvent(new Event('canplay'));}
}
function fixture(descriptor=async id=>({playbackUrl:'https://fixture.example/stream?id='+id})){
 const audio=new Audio(),timers=new Map(),signals=[];let serial=0,scope='A',calls=0,wall=0;
 const controller=createNativeAudioPlayback(audio,{descriptor:(id,signal)=>{calls++;signals.push(signal);return descriptor(id,signal);},scope:()=>scope,now:()=>wall,timer:(fn,ms)=>{timers.set(++serial,{fn,ms});return serial;},clear:id=>timers.delete(id)});
 return{audio,controller,timers,signals,get calls(){return calls;},setScope:x=>scope=x,advance:ms=>{wall+=ms;controller.tick();},fire(ms){const next=[...timers].find(([,v])=>v.ms===ms);assert.ok(next,'expected timer '+ms);timers.delete(next[0]);next[1].fn();},dispose(){controller.dispose();assert.equal(timers.size,0);}};
}
test('all file sizes and unknown sizes install native src immediately without media-byte fetch',async()=>{
 const oldFetch=globalThis.fetch;globalThis.fetch=()=>assert.fail('media fetch forbidden');
 try{for(const size of [4,96*1024*1024,null]){const f=fixture(async id=>({playbackUrl:'https://fixture.example/stream?id='+id,size,maxCacheBytes:1,completeUrl:'https://fixture.example/complete'}));f.controller.select('1');await flush();assert.ok(f.audio.src.endsWith('id=1'));assert.equal(f.audio.preload,'auto');assert.equal(f.audio.plays,1);assert.equal(f.controller.getSnapshot().cache,'none');assert.equal(f.controller.getSnapshot().bytes,0);assert.equal(f.calls,1);assert.equal(f.timers.size,0);assert.equal(f.controller.getSnapshot().phase,'loading');f.audio.ready();assert.equal(f.controller.getSnapshot().phase,'streaming');assert.equal(f.controller.getSnapshot().message,'');f.dispose();}}finally{globalThis.fetch=oldFetch;}
});
test('pause cancels address resolution; resume preserves pending seek and ignores late URL',async()=>{
 const wait=deferred();let count=0;const f=fixture(()=>++count===1?wait.promise:Promise.resolve({playbackUrl:'https://fixture.example/current'}));f.controller.select('1');f.controller.seek(15);f.controller.intent(false);assert.equal(f.signals[0].aborted,true);assert.equal(f.timers.size,0);wait.resolve({playbackUrl:'https://fixture.example/old'});await flush();assert.equal(f.audio.src,'');assert.equal(f.audio.plays,0);assert.equal(f.controller.getSnapshot().phase,'paused');f.controller.intent(true);await flush();f.audio.ready();assert.equal(f.audio.currentTime,15);assert.ok(f.audio.src.endsWith('/current'));f.dispose();
});
test('pause and drag keep src/load count; duplicate metadata cannot restore an old target',async()=>{
 const f=fixture();f.controller.select('1');await flush();f.audio.ready();const src=f.audio.src,loads=f.audio.loads;f.controller.intent(false);f.controller.seek(22);f.controller.seek(111);f.audio.dispatchEvent(new Event('loadedmetadata'));f.audio.dispatchEvent(new Event('canplay'));assert.equal(f.audio.currentTime,111);assert.equal(f.audio.paused,true);f.controller.intent(true);await flush();assert.equal(f.audio.src,src);assert.equal(f.audio.loads,loads);assert.equal(f.audio.currentTime,111);f.dispose();
});
test('latest seek before metadata wins and clamps only to actual known duration',async()=>{
 const f=fixture();f.controller.select('1');await flush();f.controller.seek(31);f.controller.seek(71);f.audio.ready();assert.equal(f.audio.currentTime,71);f.controller.seek(9999);assert.equal(f.audio.currentTime,209);f.controller.seek(NaN);assert.equal(f.audio.currentTime,209);f.dispose();
});
test('repeated waiting/stalled without elapsed time never reload or queue a retry',async()=>{
 const f=fixture();f.controller.select('1');await flush();f.audio.ready();f.audio.currentTime=51;const src=f.audio.src,loads=f.audio.loads;f.audio.readyState=2;
 for(let i=0;i<100;i++){f.audio.dispatchEvent(new Event('waiting'));f.audio.dispatchEvent(new Event('stalled'));f.controller.tick();}assert.equal(f.controller.getSnapshot().phase,'loading');assert.equal(f.audio.src,src);assert.equal(f.audio.loads,loads);assert.equal(f.audio.currentTime,51);assert.equal(f.calls,1);assert.equal(f.timers.size,0);f.audio.readyState=3;f.audio.dispatchEvent(new Event('playing'));assert.equal(f.controller.getSnapshot().phase,'streaming');f.dispose();
});
test('old descriptor and old play rejection do not overwrite a newly selected song',async()=>{
 const old=deferred(),play=deferred();const f=fixture(id=>id==='1'?old.promise:Promise.resolve({playbackUrl:'https://fixture.example/'+id}));f.controller.select('1');f.controller.select('2');await flush();const src=f.audio.src;old.resolve({playbackUrl:'https://fixture.example/old'});await flush();assert.equal(f.audio.src,src);assert.equal(f.signals[0].aborted,true);f.audio.play=()=>play.promise;f.controller.intent(true);f.audio.play=async()=>{f.audio.paused=false;};f.controller.select('3');await flush();play.reject(new DOMException('old policy','NotAllowedError'));await flush();assert.equal(f.controller.getSnapshot().autoplayBlocked,false);f.dispose();
});
test('queued events with old currentSrc are ignored until new resource metadata arrives',async()=>{
 const f=fixture();f.controller.select('1');await flush();f.audio.ready();const old=f.audio.currentSrc;f.controller.select('2');await flush();f.audio.currentSrc=old;f.audio.readyState=4;f.audio.dispatchEvent(new Event('canplay'));f.audio.dispatchEvent(new Event('playing'));assert.equal(f.controller.acceptsEvents(),false);assert.equal(f.controller.getSnapshot().phase,'loading');f.audio.ready();assert.equal(f.controller.acceptsEvents(),true);assert.equal(f.controller.getSnapshot().phase,'streaming');f.dispose();
});
test('late play fulfilment after user pause cannot leave audio playing',async()=>{
 const pending=deferred(),f=fixture();f.audio.play=()=>pending.promise.then(()=>f.audio.paused=false);f.controller.select('1');await flush();f.controller.intent(false);pending.resolve();await flush();assert.equal(f.audio.paused,true);assert.equal(f.controller.getSnapshot().phase,'paused');f.dispose();
});
test('autoplay policy is actionable, user retry does not reload or lose progress',async()=>{
 const f=fixture();f.audio.play=async()=>{throw new DOMException('policy','NotAllowedError');};f.controller.select('1');await flush();f.audio.ready();assert.equal(f.controller.getSnapshot().autoplayBlocked,true);f.controller.seek(15);const loads=f.audio.loads;f.audio.play=async()=>{f.audio.paused=false;};f.controller.intent(true);await flush();assert.equal(f.controller.getSnapshot().autoplayBlocked,false);assert.equal(f.audio.loads,loads);assert.equal(f.audio.currentTime,15);f.dispose();
});
test('first media error starts resolver synchronously; later failure backs off; events never refill budget; manual retry works',async()=>{
 const f=fixture();f.controller.select('1');await flush();f.audio.ready();f.audio.currentTime=71;f.audio.error={code:2};f.audio.dispatchEvent(new Event('error'));f.controller.error();assert.equal(f.calls,2,'no clock/timer/microtask advance before first retry');assert.equal(f.controller.getSnapshot().attempt,1);assert.deepEqual([...f.timers.values()].map(t=>t.ms),[15000],'only resolver deadline, no retry delay');await flush();f.audio.error=null;f.audio.ready();assert.equal(f.audio.currentTime,71);for(let i=0;i<10;i++){f.audio.dispatchEvent(new Event('canplay'));f.audio.dispatchEvent(new Event('playing'));}f.audio.error={code:2};f.audio.dispatchEvent(new Event('error'));assert.equal(f.calls,2);assert.equal(f.controller.getSnapshot().attempt,2);f.fire(3000);await flush();f.audio.error=null;f.audio.ready();f.audio.error={code:2};f.audio.dispatchEvent(new Event('error'));assert.equal(f.controller.getSnapshot().phase,'failed');assert.equal(f.calls,3);assert.match(f.controller.getSnapshot().message,/自动重试已用尽/);assert.equal(f.timers.size,0);f.controller.intent(true);assert.equal(f.calls,4);await flush();f.audio.error=null;f.audio.ready();assert.equal(f.audio.currentTime,71);assert.equal(f.controller.getSnapshot().attempt,0);f.dispose();
});
test('decode/unsupported errors fail immediately; aborted and empty errors do not retry',async()=>{
 for(const code of [0,1,3,4]){const f=fixture();f.controller.select('1');await flush();f.audio.ready();f.audio.error=code?{code}:null;f.audio.dispatchEvent(new Event('error'));assert.equal(f.controller.getSnapshot().phase,code>=3?'failed':'streaming');assert.equal(f.timers.size,0);assert.equal(f.calls,1);f.dispose();}
});
test('address timeout is bounded even when resolver ignores abort, late URL is ignored',async()=>{
 const wait=deferred(),next=deferred();let count=0;const f=fixture(()=>++count===1?wait.promise:next.promise);f.controller.select('1');f.fire(15000);await flush();assert.equal(f.calls,2);assert.equal(f.controller.getSnapshot().phase,'retrying');assert.equal(f.signals[0].aborted,true);wait.resolve({playbackUrl:'https://fixture.example/old'});await flush();assert.equal(f.audio.src,'');f.controller.intent(false);assert.equal(f.signals[1].aborted,true);assert.equal(f.timers.size,0);f.dispose();
});
test('permanent HTTP and envelope authorization/contract failures do not loop retries',async()=>{
 for(const failure of [...[400,401,403,404,405,410,416,422].map(status=>({status})),{status:200,code:41001},{status:200,code:41003},{status:200,reason:'contract'}]){const f=fixture(async()=>{throw Object.assign(Error('denied'),failure);});f.controller.select('1');await flush();assert.equal(f.controller.getSnapshot().phase,'failed');assert.equal(f.calls,1);assert.equal(f.timers.size,0);f.dispose();}
});
test('account change aborts pending descriptor and releases media without late overwrite',async()=>{
 const wait=deferred(),f=fixture(()=>wait.promise);f.controller.select('1');f.setScope('B');f.controller.tick();assert.equal(f.controller.getSnapshot().phase,'idle');assert.equal(f.signals[0].aborted,true);wait.resolve({playbackUrl:'https://fixture.example/old'});await flush();assert.equal(f.audio.src,'');f.dispose();
});
test('account changes release installed and late private media object URLs', async () => {
    const late = deferred();
    const released = [];
    const f = fixture(id => id === '1'
        ? Promise.resolve({ playbackUrl: 'blob:fixture-a', release: () => released.push('a') })
        : late.promise);
    f.controller.select('1');
    await flush();
    assert.equal(f.audio.src, 'blob:fixture-a');
    f.controller.select('2');
    assert.deepEqual(released, ['a']);
    f.setScope('B');
    f.controller.tick();
    late.resolve({ playbackUrl: 'blob:fixture-b', release: () => released.push('b') });
    await flush();
    assert.deepEqual(released, ['a', 'b']);
    assert.equal(f.audio.src, '');
    f.dispose();
});
test('dispose detaches media handlers and cancels recovery timers',async()=>{
 const f=fixture();f.controller.select('1');await flush();f.audio.ready();f.audio.error={code:2};f.audio.dispatchEvent(new Event('error'));assert.equal(f.timers.size,1);f.dispose();f.audio.dispatchEvent(new Event('canplay'));f.audio.dispatchEvent(new Event('playing'));assert.equal(f.controller.getSnapshot().phase,'idle');assert.equal(f.audio.src,'');assert.equal(f.audio.paused,true);
});
test('ended media is not restarted by tick, and next selection starts its own lifecycle',async()=>{
 const f=fixture();f.controller.select('1');await flush();f.audio.ready();f.audio.ended=true;f.audio.dispatchEvent(new Event('ended'));assert.equal(f.controller.getSnapshot().phase,'paused');f.controller.tick();assert.equal(f.calls,1);f.audio.ended=false;f.controller.select('2');await flush();f.audio.ready();assert.equal(f.calls,2);assert.ok(f.audio.src.endsWith('id=2'));f.dispose();
});
test('effective history records audible progress once across pause/seek and recovery',async()=>{
 let wall=0,posts=0,events=0;const f=fixture();const history=createEffectivePlay(async()=>{posts++;return{counted:true,duplicate:false,thresholdSeconds:30};},()=> 'A',()=>{},()=>wall,()=>{events++;return 'synthetic-event';});history.begin('1',209);f.controller.select('1');await flush();f.audio.ready();history.sample(f.audio,true);for(let i=0;i<30;i++){wall+=1000;f.audio.currentTime++;history.sample(f.audio,true);}await flush();assert.equal(posts,1);history.stop();f.controller.intent(false);f.controller.seek(100);wall+=100000;history.sample(f.audio,false);f.controller.intent(true);await flush();for(let i=0;i<35;i++){wall+=1000;f.audio.currentTime++;history.sample(f.audio,true);}await flush();assert.equal(posts,1);assert.equal(events,1);f.dispose();
});

test('explicit resolver failures and rejected play requests recover without an initial delay',async()=>{
 for(const failure of [...[408,425,429,502,503,504].map(status=>Object.assign(new Error('gateway'),{status})),new TypeError('network')]){
  let count=0;const f=fixture(async()=>{if(++count===1)throw failure;return{playbackUrl:'https://fixture.example/recovered'};});f.controller.select('1');await flush();assert.equal(f.calls,2);assert.equal(f.controller.getSnapshot().attempt,1);assert.equal(f.timers.size,0);assert.ok(f.audio.src.endsWith('/recovered'));f.dispose();
 }
 const rejected=deferred(),f=fixture();f.audio.play=()=>rejected.promise;f.controller.select('1');await flush();f.audio.ready();f.audio.currentTime=46;f.audio.play=async()=>{f.audio.paused=false;};rejected.reject(new DOMException('network','NetworkError'));await flush();assert.equal(f.calls,2);assert.equal(f.timers.size,0);f.audio.ready();assert.equal(f.audio.currentTime,46);f.dispose();
});

test('persistent descriptor failure stops after two recoveries; no canplay resets it',async()=>{
 const f=fixture(async()=>{throw new TypeError('network');});f.controller.select('1');await flush();assert.equal(f.calls,2);assert.equal(f.controller.getSnapshot().attempt,2);assert.deepEqual([...f.timers.values()].map(t=>t.ms),[3000]);f.audio.dispatchEvent(new Event('canplay'));f.audio.dispatchEvent(new Event('playing'));f.fire(3000);await flush();assert.equal(f.calls,3);assert.equal(f.controller.getSnapshot().phase,'failed');assert.equal(f.timers.size,0);f.advance(1000000);assert.equal(f.calls,3);f.dispose();
});

test('AbortError from resolver/play and aborted media are not network retries',async()=>{
 const f=fixture(async()=>{throw new DOMException('cancel','AbortError');});f.controller.select('1');await flush();assert.equal(f.calls,1);assert.equal(f.timers.size,0);assert.equal(f.controller.getSnapshot().phase,'paused');f.dispose();
 const p=fixture();p.audio.play=async()=>{throw new DOMException('cancel','AbortError');};p.controller.select('1');await flush();p.audio.ready();assert.equal(p.calls,1);assert.equal(p.timers.size,0);p.dispose();
});

test('last valid time survives media reset to HAVE_NOTHING/zero before error',async()=>{
 const f=fixture();f.controller.select('1');await flush();f.audio.ready();f.audio.currentTime=82;f.audio.dispatchEvent(new Event('timeupdate'));f.audio.currentTime=0;f.audio.readyState=0;f.audio.error={code:2};f.audio.dispatchEvent(new Event('error'));assert.equal(f.calls,2);await flush();f.audio.error=null;f.audio.ready();assert.equal(f.audio.currentTime,82);f.dispose();
});

test('silent waiting uses 30s actual no-progress, repeated events do not postpone it',async()=>{
 const f=fixture();f.controller.select('1');await flush();f.audio.ready();f.audio.currentTime=54;f.audio.readyState=2;f.audio.dispatchEvent(new Event('waiting'));const loads=f.audio.loads;
 for(let i=0;i<29;i++){f.advance(1000);f.audio.dispatchEvent(new Event('stalled'));f.audio.dispatchEvent(new Event('canplay'));}assert.equal(f.calls,1);assert.equal(f.audio.loads,loads);f.advance(1000);assert.equal(f.calls,2);assert.equal(f.controller.getSnapshot().attempt,1);await flush();f.audio.ready();assert.equal(f.audio.currentTime,54);f.dispose();
});

test('time and buffered progress, even in earlier disjoint ranges, postpone silent recovery',async()=>{
 for(const progress of ['time','buffer','earlier-range']){
  const f=fixture();f.controller.select('1');await flush();f.audio.ready();f.audio.currentTime=20;f.audio.ranges=progress==='earlier-range'?[[0,22],[100,110]]:[[0,22]];f.audio.dispatchEvent(new Event('stalled'));
  for(let i=0;i<8;i++){f.advance(29000);if(progress==='time')f.audio.currentTime+=0.1;else f.audio.ranges[0][1]+=0.1;f.audio.dispatchEvent(new Event(progress==='time'?'timeupdate':'progress'));}assert.equal(f.calls,1,progress);f.advance(29999);assert.equal(f.calls,1);f.advance(1);assert.equal(f.calls,2);f.dispose();
 }
});

test('buffer eviction is not progress, but subsequent growth is; short wait/seek grants a fresh window',async()=>{
 const f=fixture();f.controller.select('1');await flush();f.audio.ready();f.audio.currentTime=5;f.audio.ranges=[[0,20]];f.audio.dispatchEvent(new Event('waiting'));f.advance(15000);f.audio.ranges=[[5,20]];f.audio.dispatchEvent(new Event('progress'));f.advance(14999);assert.equal(f.calls,1);f.advance(1);assert.equal(f.calls,2);await flush();f.audio.ready();f.audio.ranges=[[0,10]];f.audio.dispatchEvent(new Event('waiting'));f.advance(29000);f.audio.ranges=[[0,11]];f.audio.dispatchEvent(new Event('progress'));f.advance(20000);assert.equal(f.calls,2);f.controller.seek(100);f.advance(29999);assert.equal(f.calls,2);f.audio.seeking=true;f.advance(10000);f.audio.seeking=false;f.audio.dispatchEvent(new Event('seeked'));f.advance(29999);assert.equal(f.calls,2);f.dispose();
});

test('no waiting/stalled signal never invents a silent failure; paused errors wait for explicit resume',async()=>{
 const f=fixture();f.controller.select('1');await flush();f.audio.ready();f.advance(100000);assert.equal(f.calls,1);f.audio.readyState=2;f.audio.dispatchEvent(new Event('waiting'));f.advance(10000);f.controller.intent(false);f.advance(100000);f.audio.error={code:2};f.audio.dispatchEvent(new Event('error'));assert.equal(f.calls,1);assert.equal(f.controller.getSnapshot().phase,'paused');f.controller.intent(true);assert.equal(f.calls,2);f.dispose();
});

test('pause during immediate recovery aborts request; seek wins on resume and budget is retained',async()=>{
 const wait=deferred();let count=0;const f=fixture(()=>++count===2?wait.promise:Promise.resolve({playbackUrl:'https://fixture.example/'+count}));f.controller.select('1');await flush();f.audio.ready();f.audio.currentTime=76;f.audio.error={code:2};f.audio.dispatchEvent(new Event('error'));assert.equal(f.calls,2);f.controller.intent(false);assert.equal(f.signals[1].aborted,true);assert.equal(f.timers.size,0);f.controller.seek(95);wait.resolve({playbackUrl:'https://fixture.example/late'});await flush();assert.ok(!f.audio.src.endsWith('/late'));f.audio.error=null;f.controller.intent(true);await flush();f.audio.ready();assert.equal(f.audio.currentTime,95);f.audio.error={code:2};f.audio.dispatchEvent(new Event('error'));assert.equal(f.calls,3);assert.equal(f.controller.getSnapshot().attempt,2);assert.deepEqual([...f.timers.values()].map(t=>t.ms),[3000]);f.controller.intent(false);assert.equal(f.timers.size,0);f.dispose();
});

test('switch/account/dispose/end cancel in-flight retry and late results cannot resurrect it',async()=>{
 for(const cancel of ['switch','account','dispose','end']){
  const wait=deferred();let count=0;const f=fixture(()=>++count===2?wait.promise:Promise.resolve({playbackUrl:'https://fixture.example/'+count}));f.controller.select('1');await flush();f.audio.ready();f.audio.error={code:2};f.audio.dispatchEvent(new Event('error'));assert.equal(f.calls,2);
  if(cancel==='switch')f.controller.select('2');else if(cancel==='account'){f.setScope('B');f.controller.tick();}else if(cancel==='dispose')f.controller.dispose();else{f.audio.ended=true;f.controller.tick();}assert.equal(f.signals[1].aborted,true);wait.resolve({playbackUrl:'https://fixture.example/late'});await flush();assert.ok(!f.audio.src.endsWith('/late'));assert.equal(f.timers.size,0);f.dispose();
 }
});

test('switch/account/end cancel later backoff, and stale timer callbacks stay inert',async()=>{
 for(const cancel of ['pause','switch','account','dispose','end']){
  const f=fixture();f.controller.select('1');await flush();f.audio.ready();for(let i=0;i<2;i++){f.audio.error={code:2};f.audio.dispatchEvent(new Event('error'));await flush();f.audio.error=null;if(i===0)f.audio.ready();}const timer=[...f.timers.values()].find(t=>t.ms===3000);assert.ok(timer);
  if(cancel==='pause')f.controller.intent(false);else if(cancel==='switch')f.controller.select('2');else if(cancel==='account'){f.setScope('B');f.controller.tick();}else if(cancel==='dispose')f.controller.dispose();else{f.audio.ended=true;f.controller.tick();}await flush();const calls=f.calls;timer.fn();await flush();assert.equal(f.calls,calls);assert.equal(f.timers.size,0);f.dispose();
 }
});

test('stale backoff callback cannot erase ownership of a new song recovery timer',async()=>{
 const f=fixture();const queueBackoff=async id=>{f.controller.select(id);await flush();f.audio.ready();for(let i=0;i<2;i++){f.audio.error={code:2};f.audio.dispatchEvent(new Event('error'));await flush();f.audio.error=null;if(i===0)f.audio.ready();}return [...f.timers.values()].find(t=>t.ms===3000);};const old=await queueBackoff('1');const current=await queueBackoff('2');assert.ok(old&&current);old.fn();assert.equal(f.timers.size,1);f.controller.intent(false);assert.equal(f.timers.size,0);f.dispose();
});

test('library adapter uses only authorized playbackUrl and ignores complete/cache fields',async()=>{
 const {build}=await import('esbuild');
 const result=await build({entryPoints:[new URL('../libraryPlaybackBuffer.ts',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')],bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'protocol-fixture',setup(b){b.onResolve({filter:/\/apiClient$/},()=>({path:'api',namespace:'fixture'}));b.onResolve({filter:/\/accountSession$/},()=>({path:'account',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:args.path==='api'?`export const TOKEN_KEY='test';export const apiClient={getPlaybackTransport:(...a)=>globalThis.__nativeTransport(...a)};export const getBackendBaseUrl=()=>'/api';export const resolveFileUrl=x=>'https://fixture.example'+x;`:`export const accountSession={getSnapshot:()=>({generation:globalThis.__nativeGeneration})};`,loader:'js'}));}}]});
 const {libraryPlaybackBuffer}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
 const oldStorage=globalThis.localStorage;globalThis.localStorage={getItem:()=> 'fixture-account'};globalThis.__nativeGeneration=1;let calls=0;
 try{globalThis.__nativeTransport=async id=>{calls++;return{songId:id,playbackUrl:'/api/player/stream?id='+id+'&mode=proxy&request=fixture',get completeUrl(){assert.fail('completeUrl must not be consumed');},get maxCacheBytes(){assert.fail('cache threshold must not be consumed');}};};
 const audio=new Audio(),p=libraryPlaybackBuffer(audio);p.select('1');await flush();audio.ready();assert.equal(calls,1);assert.ok(audio.src.includes('mode=proxy'));assert.equal(audio.preload,'auto');assert.equal(p.getSnapshot().cache,'none');globalThis.__nativeGeneration=2;p.tick();assert.equal(audio.src,'');p.dispose();
 const legacy=libraryPlaybackBuffer(audio,'https://fixture.example/existing.mp3');legacy.select('legacy');await flush();assert.equal(audio.src,'https://fixture.example/existing.mp3');assert.equal(calls,1);legacy.dispose();
 }finally{globalThis.localStorage=oldStorage;delete globalThis.__nativeTransport;delete globalThis.__nativeGeneration;}
});
