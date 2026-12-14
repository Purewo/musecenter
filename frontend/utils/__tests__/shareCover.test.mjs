import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { Server } from 'node:net';
import { writeFile, readFile } from 'node:fs/promises';
const listen=Server.prototype.listen; Server.prototype.listen=()=>{throw Error('unit listener forbidden');};
const loader=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,entries:[]}});
const checks=[],samples=[],check=async(name,fn)=>{await fn();checks.push({name,status:'passed'});};
const flush=async()=>{for(let i=0;i<50;i++)await Promise.resolve();};
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
globalThis.localStorage={getItem(){assert.fail('public artwork cannot read login');}};
globalThis.window={dispatchEvent(){assert.fail('public artwork cannot initialize private App');}};
try {
 const {createShareCover,connectShareCover,decodeShareCover}=await loader.ssrLoadModule('/utils/shareCover.ts');
 const {createSharePlayback}=await loader.ssrLoadModule('/utils/sharePlayback.ts');
 const {createShareLyrics,connectShareLyrics}=await loader.ssrLoadModule('/utils/shareLyrics.ts');
 const {createSongShareClient,SongShareError,SHARE_COVER_MAX_BYTES}=await loader.ssrLoadModule('/utils/shareClient.ts');
 const {getShareLocation}=await loader.ssrLoadModule('/utils/shareUrls.ts');
 const info={shareId:'a'.repeat(32),createdAt:100,expiresAt:86500,song:{id:'1',title:'Synthetic',artist:'Fixture',duration:179,coverUrl:'/api/shares/public/cover'},sharer:{nickname:'Fixture',avatarUrl:null}};
 const fixture=(overrides={},resources={})=>{
  let now=200000,seq=0,urls=0,calls=0,probes=0; const timers=new Map(),revoked=[],signals=[],terminal=[];
  const clock={now:()=>now,setTimer:(fn,ms)=>{timers.set(++seq,{fn,at:now+ms});return seq;},clearTimer:id=>timers.delete(id)};
  const client={cover:async(t,id,signal)=>{calls++;signals.push(signal);return new Blob(['image'],{type:'image/png'});},coverProbe:async()=>{probes++;return true;},...overrides};
  const cover=createShareCover(client,error=>terminal.push(error),clock,{create:()=>`blob:fixture-${++urls}`,revoke:url=>revoked.push(url),decode:async()=>{},...resources});
  const sync=(data=info,token='public')=>cover.syncPlayback({token,data,error:null,currentTime:61});
  const advance=async ms=>{const until=now+ms;for(;;){const next=[...timers].filter(([,v])=>v.at<=until).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;now=next[1].at;timers.delete(next[0]);next[1].fn();await flush();}now=until;await flush();};
  return {cover,clock,timers,revoked,signals,terminal,sync,advance,setNow:n=>{now=n;},get calls(){return calls;},get probes(){return probes;}};
 };
 await check('detail_ready_starts_cover_before_lyrics_and_blocked_media_without_extra_player',async()=>{
  const media=deferred(),lyricsResponse=deferred(),events=[];let player;
  const f=fixture({cover:async()=>{events.push('cover-start');return new Blob(['image']);}});
  const audio=new(class extends EventTarget {src='';paused=true;volume=1;currentTime=0;duration=179;load(){if(this.src)events.push('media-load');}removeAttribute(){this.src='';}pause(){this.paused=true;}play(){events.push('media-play');return media.promise;}})();
  const client={get:async()=>info,streamUrl:()=>'/api/shares/public/stream',lyrics:()=>{events.push('lyrics-start');return lyricsResponse.promise;}};
  player=createSharePlayback(audio,'public',client,f.clock);
  const lyric=createShareLyrics(client,error=>player.rejectGrant(error),f.clock);
  const u=connectShareCover(player,f.cover,()=>{}),v=connectShareLyrics(player,lyric,()=>{});
  const loading=player.load();await flush();
  assert.equal(f.cover.getSnapshot().status,'ready');assert.equal(lyric.getSnapshot().status,'loading');
  assert.deepEqual(events.slice(0,4),['cover-start','lyrics-start','media-load','media-play']);
  assert.equal(player.getSnapshot().data.song.id,'1');
  media.resolve();await loading;u();v();lyric.dispose();f.cover.dispose();player.dispose();assert.equal(f.timers.size,0);
 });
 await check('controlled_fetch_decode_timings_publish_immediately_no_animation_gate',async()=>{
  const response=deferred(),decode=deferred();const f=fixture({cover:()=>response.promise},{decode:()=>decode.promise});
  f.sync();assert.equal(f.cover.getSnapshot().phase,'fetching');
  f.setNow(200040);response.resolve(new Blob(['image']));await flush();assert.equal(f.cover.getSnapshot().phase,'decoding');
  f.setNow(200047);decode.resolve();await flush();
  const s=f.cover.getSnapshot();assert.equal(s.status,'ready');assert.equal(s.startedAt,200000);assert.equal(s.receivedAt,200040);assert.equal(s.readyAt,200047);
  samples.push({fixture:'controlled clock, not browser decode',fetch_ms:40,decode_ms:7,detail_ready_to_ready_ms:47});f.cover.dispose();assert.equal(f.timers.size,0);
 });
 await check('same_detail_recovery_events_dedupe_and_replace_refresh_revokes_one_object_URL',async()=>{
  const f=fixture();f.sync();await flush();const first=f.cover.getSnapshot().url;
  for(let i=0;i<20;i++)f.sync({...info});await flush();assert.equal(f.calls,1);
  await f.cover.refresh();assert.equal(f.calls,2);assert.notEqual(f.cover.getSnapshot().url,first);assert.ok(f.revoked.includes(first));
  f.cover.dispose();assert.equal(f.revoked.length,2);assert.equal(f.timers.size,0);
 });
 await check('route_song_change_and_dispose_ignore_stale_response_and_decode_completion',async()=>{
  const old=deferred(),decode=deferred();let calls=0;
  const f=fixture({cover:(t,id,signal)=>{f.signals.push(signal);return ++calls===1?old.promise:Promise.resolve(new Blob(['new']));}}, {decode:()=>decode.promise});
  f.sync();const signal=f.signals[0];f.sync({...info,shareId:'b'.repeat(32),song:{...info.song,id:'2'}},'other');await flush();assert.equal(signal.aborted,true);
  old.resolve(new Blob(['old']));await flush();assert.equal(f.cover.getSnapshot().trackId,'2');
  f.cover.dispose();decode.resolve();await flush();assert.equal(f.revoked.length,1);assert.equal(f.timers.size,0);assert.equal(f.cover.getSnapshot().url,null);
 });
 await check('null_empty_error_decode_retry_and_fixed_timeout_are_distinct_and_bounded',async()=>{
  const f=fixture();f.sync({...info,song:{...info.song,coverUrl:null}});assert.equal(f.cover.getSnapshot().status,'empty');assert.equal(f.calls,0);
  await f.cover.retry();assert.equal(f.calls,1);f.cover.displayFailed();assert.equal(f.cover.getSnapshot().status,'error');assert.equal(f.cover.getSnapshot().url,null);
  await f.cover.retry();assert.equal(f.cover.getSnapshot().status,'ready');f.cover.dispose();
  const d=fixture({}, {decode:async()=>{throw Error('bad image');}});d.sync();await flush();assert.equal(d.cover.getSnapshot().status,'error');assert.equal(d.revoked.length,1);d.cover.dispose();
  const wait=deferred();const slow=fixture({cover:()=>wait.promise});slow.sync();await slow.advance(10000);assert.equal(slow.cover.getSnapshot().status,'error');
  await slow.advance(120000);assert.equal(slow.probes,0);wait.resolve(new Blob());await flush();assert.equal(slow.cover.getSnapshot().url,null);slow.cover.dispose();
 });
 await check('expiry_and_revocation_clear_image_and_terminal_grant_without_offline_reuse',async()=>{
  const f=fixture();f.sync();await flush();await f.advance(30000);assert.equal(f.probes,1);
  f.setNow(info.expiresAt*1000);await f.cover.revalidate();assert.equal(f.cover.getSnapshot().error.kind,'expired');
  const calls=f.calls;await f.cover.refresh();assert.equal(f.calls,calls);assert.equal(f.revoked.length,1);assert.equal(f.terminal.length,1);f.cover.dispose();
  const revoked=fixture({coverProbe:async()=>{throw new SongShareError('not_found','分享不存在',404);}});revoked.sync();await flush();await revoked.advance(30000);
  assert.equal(revoked.cover.getSnapshot().url,null);assert.equal(revoked.terminal.length,1);assert.equal(revoked.timers.size,0);revoked.cover.dispose();
  const offline=fixture({coverProbe:async()=>{throw new SongShareError('network','封面暂不可用');}});offline.sync();await flush();await offline.advance(30000);
  assert.equal(offline.cover.getSnapshot().url,null);assert.equal(offline.cover.getSnapshot().status,'error');offline.cover.dispose();
 });
 const client=createSongShareClient(getShareLocation({origin:'https://fixture.example:9443',basePath:'/music/'}));
 await check('production_cover_fetch_scoped_prefix_omit_credentials_no_cachebuster_and_single_body',async()=>{
  let calls=0;globalThis.fetch=async(url,options)=>{calls++;const u=new URL(url);assert.equal(u.href,'https://fixture.example:9443/music/api/shares/public/cover?songId=1');assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');assert.equal(options.redirect,'error');assert.equal(options.referrerPolicy,'no-referrer');return new Response(options.method==='HEAD'?null:new Uint8Array([1,2]),{headers:{'Content-Type':'image/png','Content-Length':'2'}});};
  assert.equal((await client.cover('public','1')).size,2);assert.equal(await client.coverProbe('public','1'),true);assert.equal(calls,2);
 });
 await check('body_size_unknown_length_truncation_MIME_partial_and_corruption_fail_not_ready',async()=>{
  for(const response of [new Response('x',{headers:{'Content-Type':'text/html'}}),new Response('x',{status:206,headers:{'Content-Type':'image/png'}}),new Response('x',{headers:{'Content-Type':'image/png','Content-Length':'2'}}),new Response('x',{headers:{'Content-Type':'image/png','Content-Length':String(SHARE_COVER_MAX_BYTES+1)}}),new Response(new Uint8Array(SHARE_COVER_MAX_BYTES+1),{headers:{'Content-Type':'image/png'}}),new Response(new ReadableStream({start(c){c.error(Error('truncated'));}}),{headers:{'Content-Type':'image/png'}})]) {
   globalThis.fetch=async()=>response;await assert.rejects(client.cover('public','1'));
  }
  globalThis.fetch=async()=>new Response('ok',{headers:{'Content-Type':'text/html'}});await assert.rejects(client.coverProbe('public','1'));
 });
 await check('404_image_absence_rechecks_grant_and_deleted_grant_is_terminal',async()=>{
  let paths=[];globalThis.fetch=async url=>{paths.push(url);return url.includes('/cover')?new Response(JSON.stringify({code:40400,data:null}),{status:404}):new Response(JSON.stringify({code:20000,data:info}));};
  assert.equal(await client.cover('public','1'),null);assert.equal(paths.length,2);assert.ok(!paths.some(path=>path.includes('/library/')));
  globalThis.fetch=async()=>new Response(JSON.stringify({code:40400,data:null}),{status:404});await assert.rejects(client.cover('public','1'),e=>e.terminal);
  globalThis.fetch=async()=>new Response('',{status:410});await assert.rejects(client.cover('public','1'),e=>e.kind==='expired');
 });
 await check('native_Image_adapter_decode_abort_pixel_limit_and_hook_wiring_no_browser',async()=>{
  const images=[];globalThis.Image=class {naturalWidth=16;naturalHeight=16;decode=async()=>{};set src(v){this.value=v;}constructor(){images.push(this);}};
  const c=new AbortController(),pending=decodeShareCover('blob:fixture',c.signal);assert.equal(images[0].fetchPriority,'high');assert.equal(images[0].loading,'eager');images[0].onload();await pending;
  const a=new AbortController(),aborted=decodeShareCover('blob:other',a.signal);a.abort();await assert.rejects(aborted,e=>e.name==='AbortError');assert.equal(images[1].value,'');
  const huge=decodeShareCover('blob:huge',new AbortController().signal);images[2].naturalWidth=25000001;images[2].onload();await assert.rejects(huge);
  const hook=await readFile('hooks/useSongSharePlayback.ts','utf8');assert.ok(hook.indexOf('connectShareCover(player')<hook.indexOf('connectShareLyrics(player'));assert.ok(hook.includes('cover.dispose()'));
  const page=await readFile('components/share/PublicSharePage.tsx','utf8');assert.ok(page.includes('cover={player.cover}')&&page.includes('onRetryCover={player.refreshCover}'));
 });
 const report={suite:'production_share_cover_state_and_client',passed:checks.length,checks,samples,browser_started:false,listener_started:false,native_decode_simulated:true,real_browser_decode_unmeasured:true};
 await writeFile(process.env.SHARE_COVER_REPORT,JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await loader.close();Server.prototype.listen=listen;}
