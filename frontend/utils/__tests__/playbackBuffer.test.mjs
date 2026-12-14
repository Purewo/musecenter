import assert from 'node:assert/strict';
import {createServer} from 'vite';import {Server} from 'node:net';import {writeFile} from 'node:fs/promises';
const listen=Server.prototype.listen;Server.prototype.listen=()=>{throw Error('listen forbidden');};
const loader=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,entries:[]}});
const checks=[];const check=async(name,fn)=>{await fn();checks.push({name,status:'passed'});};
const flush=async()=>{for(let i=0;i<60;i++)await Promise.resolve();};
class AudioDouble extends EventTarget {
 src='';currentTime=0;duration=302;volume=.37;paused=true;ended=false;seeking=false;plays=0;
 load(){} pause(){this.paused=true;}removeAttribute(){this.src='';}
 async play(){this.paused=false;this.plays++;}
 ready(){this.dispatchEvent(new Event('loadedmetadata'));}
}
try{
 const {createPlaybackBuffer}=await loader.ssrLoadModule('/utils/playbackBuffer.ts');
 const {createEffectivePlay}=await loader.ssrLoadModule('/utils/effectivePlay.ts');
 const fixture=(overrides={})=>{
  const audio=new AudioDouble(),timers=new Map(),revoked=[],calls=[];let clock=0,seq=0,context='A',descriptors=0,blobs=0;
  const d={descriptor:async(id,signal)=>{descriptors++;return {songId:id,completeUrl:'https://fixture.example/complete/'+id,playbackUrl:'https://fixture.example/stream/'+id,maxCacheBytes:1024,expiresAt:null,resolution:'per-request'};},
   fetch:async(url,signal)=>{calls.push({url,signal});return new Response(new Uint8Array([82,73,70,70]),{headers:{'Content-Length':'4','Content-Type':'audio/wav'}});},
   progressive:()=>({url:'blob:progressive',append:async()=>{},finish(){},dispose(){revoked.push('blob:progressive');}}),
   blob:parts=>{assert.equal(parts.reduce((n,x)=>n+x.length,0),4);return 'blob:complete-'+(++blobs);},revoke:url=>revoked.push(url),
   scope:()=>context,now:()=>clock,timer:(fn,ms)=>{timers.set(++seq,{fn,ms});return seq;},clear:id=>timers.delete(id),cap:1024,...overrides};
  const player=createPlaybackBuffer(audio,d);
  return {audio,player,timers,revoked,calls,d,get descriptors(){return descriptors;},setContext:x=>context=x,
   advance:ms=>{clock+=ms;},fire:ms=>{const found=[...timers].find(([,t])=>t.ms===ms);assert.ok(found,'expected timer '+ms);timers.delete(found[0]);found[1].fn();}};
 };
 await check('one_complete_transfer_progressive_start_and_verified_blob_independent_of_expired_URL',async()=>{
  const f=fixture();f.player.select('277');await flush();assert.equal(f.calls.length,1);assert.equal(f.player.getSnapshot().cache,'complete');assert.equal(f.audio.src,'blob:complete-1');
  f.audio.ready();await flush();assert.equal(f.audio.plays,1);assert.equal(f.audio.volume,.37);
  f.player.intent(false);f.player.intent(true);await flush();f.audio.ready();await flush();assert.equal(f.calls.length,1);assert.equal(f.descriptors,1);assert.ok(f.audio.src.startsWith('blob:complete'));
  f.player.dispose();assert.ok(f.revoked.includes('blob:complete-1'));assert.equal(f.timers.size,0);
 });
 await check('progressive_play_before_whole_file_and_seek_latest_value_on_blob_transition',async()=>{
  let finish;const body=new ReadableStream({start(c){c.enqueue(new Uint8Array([82,73]));finish=()=>{c.enqueue(new Uint8Array([70,70]));c.close();};}});
  const f=fixture({fetch:async()=>new Response(body,{headers:{'Content-Length':'4','Content-Type':'audio/wav'}})});
  f.player.select('277');await flush();assert.equal(f.player.getSnapshot().cache,'partial');f.audio.ready();await flush();assert.equal(f.audio.plays,1);
  f.player.seek(111);f.player.seek(140);finish();await flush();f.audio.ready();await flush();assert.equal(f.audio.currentTime,140);assert.equal(f.player.getSnapshot().cache,'complete');f.player.dispose();
 });
 await check('truncated_200_not_cached_refreshes_descriptor_and_restores_111_seconds',async()=>{
  let count=0;const f=fixture({fetch:async()=>++count===1?new Response(new Uint8Array([82,73]),{headers:{'Content-Length':'4','Content-Type':'audio/wav'}}):new Response(new Uint8Array([82,73,70,70]),{headers:{'Content-Length':'4','Content-Type':'audio/wav'}})});
  f.player.select('277');await flush();assert.equal(f.player.getSnapshot().phase,'retrying');assert.notEqual(f.player.getSnapshot().cache,'complete');
  f.player.seek(111);f.fire(1000);await flush();f.audio.ready();await flush();assert.equal(f.descriptors,2);assert.equal(f.audio.currentTime,111);assert.equal(f.audio.volume,.37);f.player.dispose();
 });
 await check('disconnect_502_retry_backoff_and_exhaustion_bounded_to_three_descriptors',async()=>{
  const f=fixture({fetch:async()=>{throw TypeError('synthetic disconnect');}});f.player.select('277');await flush();f.fire(1000);await flush();f.fire(3000);await flush();
  assert.equal(f.descriptors,3);assert.equal(f.player.getSnapshot().phase,'failed');f.advance(60000);f.player.tick();await flush();assert.equal(f.descriptors,3);f.player.dispose();
 });
 await check('manual_pause_cancels_old_recovery_and_never_resumes_until_user_action',async()=>{
  const f=fixture({fetch:async()=>new Response(null,{status:502})});f.player.select('277');await flush();assert.equal(f.player.getSnapshot().phase,'retrying');
  f.player.intent(false);assert.equal(f.timers.size,0);f.advance(60000);f.player.tick();await flush();assert.equal(f.audio.plays,0);assert.equal(f.descriptors,1);f.player.dispose();
 });
 await check('fast_switch_ignores_late_response_and_account_change_aborts_and_evicts',async()=>{
  let old;let n=0;const f=fixture({fetch:async()=>++n===1?await new Promise(r=>old=r):new Response(new Uint8Array([82,73,70,70]),{headers:{'Content-Length':'4','Content-Type':'audio/wav'}})});
  f.player.select('277');await flush();f.player.select('278');await flush();const src=f.audio.src;
  old(new Response(new Uint8Array([1,2,3,4]),{headers:{'Content-Length':'4','Content-Type':'audio/wav'}}));await flush();assert.equal(f.audio.src,src);assert.equal(f.descriptors,2);
  f.setContext('B');f.player.tick();assert.equal(f.audio.src,'');assert.equal(f.player.getSnapshot().cache,'none');assert.ok(f.revoked.includes(src));f.player.dispose();
 });
 await check('native_fallback_for_unsupported_codec_including_large_unknown_and_complete_rejection',async()=>{
  for(const response of [new Response(new Uint8Array(4)),new Response(null,{status:413}),new Response(null,{status:422}),new Response(new Uint8Array(4),{headers:{'Content-Length':'1025'}})]){
   let calls=0;const f=fixture({progressive:()=>null,fetch:async()=>++calls===1?response:new Response(new Uint8Array(4),{headers:{'Content-Length':'4'}})});f.player.select('277');await flush();assert.equal(f.player.getSnapshot().cache,'fallback');assert.ok(f.audio.src.includes('/stream/277'));f.player.dispose();
  }
  const f=fixture({progressive:()=>null});f.player.select('277');await flush();assert.equal(f.player.getSnapshot().cache,'fallback');f.player.dispose();
 });
 await check('long_body_over_declared_length_is_integrity_failure_not_complete',async()=>{
  const f=fixture({fetch:async()=>new Response(new Uint8Array(10),{headers:{'Content-Length':'4','Content-Type':'audio/wav'}})});f.player.select('277');await flush();assert.equal(f.player.getSnapshot().phase,'retrying');assert.notEqual(f.player.getSnapshot().cache,'complete');f.player.dispose();
 });
 await check('MSE_quota_failure_is_explicit_streaming_fallback_not_fake_complete',async()=>{
  const f=fixture({progressive:()=>({url:'blob:mse',append:async()=>{throw new DOMException('quota','QuotaExceededError');},dispose(){},finish(){}})});
  f.player.select('277');await flush();assert.equal(f.player.getSnapshot().cache,'fallback');assert.equal(f.player.getSnapshot().bytes,0);assert.ok(f.audio.src.includes('/stream/277'));f.player.dispose();
 });
 await check('one_waiting_interval_does_not_restart_but_15s_no_progress_does',async()=>{
  const f=fixture({progressive:()=>null});f.player.select('277');await flush();f.audio.ready();await flush();f.advance(1000);f.player.tick();assert.equal(f.descriptors,1);
  f.advance(15000);f.player.tick();assert.equal(f.player.getSnapshot().phase,'retrying');f.fire(1000);await flush();assert.equal(f.descriptors,2);f.player.dispose();
 });
 await check('autoplay_policy_keeps_cache_and_user_button_can_continue',async()=>{
  const f=fixture();f.audio.play=async()=>{throw new DOMException('policy','NotAllowedError');};f.player.select('277');await flush();f.audio.ready();await flush();
  assert.equal(f.player.getSnapshot().autoplayBlocked,true);assert.equal(f.player.getSnapshot().cache,'complete');f.advance(60000);f.player.tick();assert.equal(f.descriptors,1);
  f.audio.play=async()=>{f.audio.plays++;};f.player.intent(true);await flush();f.audio.ready();await flush();assert.equal(f.audio.plays,1);f.player.dispose();
 });
 await check('cache_and_recovery_preserve_one_qualified_event_identity',async()=>{
  const f=fixture();let posts=0,events=0;
  const effective=createEffectivePlay(async()=>{posts++;return {counted:true,duplicate:false,thresholdSeconds:30};},()=> 'A',()=>{},()=>f.d.now(),()=>{events++;return 'fixture-event-00001';});
  effective.begin('277',302);f.player.select('277');await flush();assert.equal(posts,0);f.audio.ready();await flush();
  f.audio.readyState=4;f.audio.muted=false;f.audio.playbackRate=1;effective.sample(f.audio,true);
  for(let i=0;i<30;i++){f.advance(1000);f.audio.currentTime++;effective.sample(f.audio,true);}await flush();assert.equal(posts,1);
  effective.stop();f.player.error();f.fire(1000);await flush();f.audio.ready();await flush();
  for(let i=0;i<35;i++){f.advance(1000);f.audio.currentTime++;effective.sample(f.audio,true);}await flush();assert.equal(posts,1);assert.equal(events,1);f.player.dispose();
 });
 await check('pause_during_pending_transfer_discards_late_completion_and_cancels_timeout',async()=>{
  let late;const f=fixture({fetch:async()=>await new Promise(r=>late=r)});f.player.select('277');await flush();f.player.intent(false);
  late(new Response(new Uint8Array([82,73,70,70]),{headers:{'Content-Length':'4','Content-Type':'audio/wav'}}));await flush();
  assert.equal(f.player.getSnapshot().phase,'paused');assert.notEqual(f.player.getSnapshot().cache,'complete');assert.equal(f.audio.plays,0);assert.equal(f.timers.size,0);f.player.dispose();
 });
 const result={suite:'playback_buffer',passed:checks.length,checks,browser_started:false,listener_started:false,synthetic_only:true,media:'EventTarget audio and MSE pipeline doubles; Fetch Response/ReadableStream synthetic RIFF bytes; no codec/real browser assertion'};
 await writeFile(process.env.BUFFER_REPORT,JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{await loader.close();Server.prototype.listen=listen;}
