import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { Server } from 'node:net';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// SSR module loader/static markup only, no DOM, browser, socket or provider.
const listen=Server.prototype.listen;Server.prototype.listen=()=>{throw Error('listener forbidden');};
const loader=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,entries:[]}});
const checks=[],check=async(name,run)=>{await run();checks.push({name,status:'passed'});};
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
globalThis.localStorage={getItem(){assert.fail('anonymous account read');}};
globalThis.window={dispatchEvent(){assert.fail('anonymous auth event');}};
try{
 const {createSongShareClient,validateShareLyrics,SongShareError}=await loader.ssrLoadModule('/utils/shareClient.ts');
 const {getShareLocation}=await loader.ssrLoadModule('/utils/shareUrls.ts');
 const {createShareLyrics,connectShareLyrics}=await loader.ssrLoadModule('/utils/shareLyrics.ts');
 const {createSharePlayback}=await loader.ssrLoadModule('/utils/sharePlayback.ts');
 const {parseLrc,activeLyricIndex}=await loader.ssrLoadModule('/utils/lyrics.ts');
 const client=createSongShareClient(getShareLocation({origin:'https://fixture.example:9443',basePath:'/music/'}));
 const info={shareId:'a'.repeat(32),createdAt:100,expiresAt:86500,song:{id:'1',title:'真实歌曲',artist:'真实歌手',duration:179,coverUrl:null},sharer:{nickname:'真实分享人',avatarUrl:null}};
 const lrc={status:'found',trackId:'1',lrcContent:'[ar:真实歌手]\n[00:00.00]起点\n[01:01.00]一分钟\n[01:31.00]新位置',source:'Manual',format:'lrc',timeUnit:'seconds'};
 const fixture=(fetchLyrics=async()=>lrc)=>{
  let now=200000,serial=0,calls=0;const timers=new Map(),signals=[];
  const clock={now:()=>now,setTimer(fn,ms){const id=++serial;timers.set(id,{fn,at:now+ms});return id;},clearTimer(id){timers.delete(id);}};
  class AudioDouble extends EventTarget{src='';paused=true;volume=1;duration=179;currentTime=0;playCalls=0;load(){}removeAttribute(){this.src='';}pause(){this.paused=true;this.dispatchEvent(new Event('pause'));}async play(){this.paused=false;this.playCalls++;this.dispatchEvent(new Event('playing'));}}
  const audio=new AudioDouble(), mock={...client,get:async()=>info,lyrics:(...args)=>{calls++;signals.push(args[2]);return fetchLyrics(...args);}};
  const player=createSharePlayback(audio,'synthetic.share',mock,clock),lyrics=createShareLyrics(mock,error=>player.rejectGrant(error),clock);
  const disconnect=connectShareLyrics(player,lyrics,()=>{});
  const advance=async ms=>{const until=now+ms;for(;;){const item=[...timers].filter(([,v])=>v.at<=until).sort((a,b)=>a[1].at-b[1].at)[0];if(!item)break;now=item[1].at;timers.delete(item[0]);item[1].fn();await flush();}now=until;await flush();};
  const dispose=()=>{disconnect();lyrics.dispose();player.dispose();assert.equal(timers.size,0);};
  return{player,lyrics,audio,advance,signals,timers,dispose,get calls(){return calls;}};
 };
 await check('actual_backend_WSGI_wire_bodies_pass_production_scoped_lyrics_parser',async()=>{
  const input=JSON.parse(await readFile(process.env.SHARE_LYRICS_INPUT,'utf8'));let count=0;
  for(const row of input.actual_wsgi_examples.records.filter(x=>x.request.path.includes('/lyrics'))){
   const token=row.request.path.split('/api/shares/')[1].split('/lyrics')[0];
   globalThis.fetch=async(url,options)=>{assert.equal(url,`https://fixture.example:9443/music/api/shares/${token}/lyrics?songId=1`);assert.equal(options.credentials,'omit');assert.equal(options.headers,undefined);assert.equal(options.cache,'no-store');assert.equal(options.referrerPolicy,'no-referrer');assert.equal(options.redirect,'error');return new Response(row.wire_json_text,{status:row.http_status});};
   if(row.http_status===200&&row.response.code===20000)assert.deepEqual(await client.lyrics(token,'1'),row.response.data);
   else await assert.rejects(client.lyrics(token,'1'));
   count++;
  }assert.ok(count>=10);
 });
 await check('strict_format_status_identity_seconds_byte_limit_and_public_whitelist',async()=>{
  for(const patch of [{trackId:'2'},{timeUnit:'milliseconds'},{format:'none'},{source:'private/path'},{status:'not_found'},{lrcContent:''},{lrcContent:'猫'.repeat(349526)}])assert.throws(()=>validateShareLyrics({...lrc,...patch},'1'),e=>e.kind==='contract');
  const safe=validateShareLyrics({...lrc,path:'private',loginToken:'private'},'1');assert.equal(safe.path,undefined);assert.equal(safe.loginToken,undefined);
  globalThis.fetch=async()=>new Response(JSON.stringify({code:20000,data:lrc}),{status:201});await assert.rejects(client.lyrics('synthetic.share','1'),e=>e.kind==='contract');
  let called=false;globalThis.fetch=()=>{called=true;};await assert.rejects(client.lyrics('../bad','1'));assert.equal(called,false);
 });
 await check('shared_LRC_multi_tags_fraction_sort_and_same_audio_seek_boundaries',()=>{
  const rows=parseLrc('[ar:meta]\r\n[01:01.200][00:05.20]同一句\r[00:00.000]起点\nplain');
  assert.deepEqual(rows.map(x=>x.time),[0,5.2,61.2]);assert.equal(rows[1].text,'同一句');assert.equal(parseLrc('纯文本').length,0);
  assert.equal(activeLyricIndex(rows,61.2),2);assert.equal(activeLyricIndex(rows,0),0);assert.equal(activeLyricIndex([{time:10,text:'late'}],0),-1);assert.equal(activeLyricIndex(rows,170),2);assert.equal(activeLyricIndex(rows,NaN),-1);
 });
 await check('one_player_binding_tracks_pause_forward_backward_seek_without_more_reads',async()=>{
  const f=fixture();await f.player.load();await flush();assert.equal(f.lyrics.getSnapshot().status,'ready');
  f.player.seek(61);assert.equal(f.lyrics.getSnapshot().activeLineIndex,1);f.player.pause();f.player.seek(91);assert.equal(f.lyrics.getSnapshot().activeLineIndex,2);
  await f.advance(5000);assert.equal(f.lyrics.getSnapshot().currentTime,91);f.player.seek(0);assert.equal(f.lyrics.getSnapshot().activeLineIndex,0);assert.equal(f.calls,1);f.dispose();
 });
 await check('slow_lyrics_do_not_block_play_and_timeout_isolated_without_fake_empty',async()=>{
  const pending=deferred(),f=fixture(()=>pending.promise);await f.player.load();assert.equal(f.player.getSnapshot().isPlaying,true);assert.equal(f.lyrics.getSnapshot().status,'loading');
  f.player.pause();await f.advance(10000);assert.equal(f.lyrics.getSnapshot().status,'error');assert.equal(f.player.getSnapshot().status,'ready');assert.equal(f.signals[0].aborted,true);
  pending.resolve(lrc);await flush();assert.equal(f.lyrics.getSnapshot().status,'error');f.dispose();
 });
 await check('502_failure_retry_dedup_then_plain_text_has_no_fabricated_times',async()=>{
  const wait=deferred();let n=0;const f=fixture(async()=>{if(++n===1)throw new SongShareError('unavailable','歌词暂不可用',502,50201);return wait.promise;});
  await f.player.load();await flush();assert.equal(f.lyrics.getSnapshot().status,'error');assert.equal(f.player.getSnapshot().error,null);assert.equal(f.audio.paused,false);
  const retry=f.lyrics.retry();void f.lyrics.retry();assert.equal(f.calls,2);wait.resolve({...lrc,format:'text',lrcContent:'<b>真实原文</b>\n第二句'});await retry;
  assert.equal(f.lyrics.getSnapshot().format,'text');assert.deepEqual(f.lyrics.getSnapshot().lines,[]);assert.equal(f.lyrics.getSnapshot().activeLineIndex,-1);f.dispose();
 });
 await check('real_absence_is_empty_and_bad_timed_payload_is_error_not_instrumental',async()=>{
  for(const [data,status] of [[{status:'not_found',trackId:'1',format:'none',timeUnit:'seconds',lrcContent:null,source:null},'empty'],[{...lrc,lrcContent:'not actually timed'},'error']]){
   const f=fixture(async()=>data);await f.player.load();await flush();assert.equal(f.lyrics.getSnapshot().status,status);assert.equal(f.player.getSnapshot().status,'ready');f.dispose();
  }
 });
 await check('token_change_aborts_pending_and_late_response_cannot_repopulate_old_lyrics',async()=>{
  const wait=deferred();let n=0;const f=fixture(()=>++n===1?wait.promise:Promise.resolve({...lrc,lrcContent:'[00:00]新分享'}));await f.player.load();
  f.lyrics.syncPlayback({...f.player.getSnapshot(),token:'another.share',data:{...info,shareId:'b'.repeat(32)}});await flush();assert.equal(f.signals[0].aborted,true);
  wait.resolve(lrc);await flush();assert.equal(f.lyrics.getSnapshot().token,'another.share');assert.equal(f.lyrics.getSnapshot().text,'[00:00]新分享');f.dispose();
 });
 await check('paused_expiry_clears_lyrics_media_and_prevents_retry_or_renewal',async()=>{
  const f=fixture();await f.player.load();await flush();f.player.pause();await f.advance(info.expiresAt*1000-200000);
  assert.equal(f.lyrics.getSnapshot().text,'');assert.equal(f.audio.src,'');assert.equal(f.player.getSnapshot().error.kind,'expired');const calls=f.calls;await f.lyrics.retry();assert.equal(f.calls,calls);f.dispose();
 });
 await check('terminal_lyrics_403_410_stop_original_grant_but_502_does_not',async()=>{
  for(const kind of ['invalid','expired']){const f=fixture(async()=>{throw new SongShareError(kind,'分享已失效',kind==='invalid'?403:410);});await f.player.load();await flush();assert.equal(f.player.getSnapshot().error.kind,kind);assert.equal(f.audio.src,'');assert.equal(f.lyrics.getSnapshot().text,'');f.dispose();}
 });
 await check('disposal_aborts_request_and_leaves_no_timers_or_stale_observer_updates',async()=>{
  const wait=deferred(),f=fixture(()=>wait.promise);await f.player.load();f.dispose();assert.equal(f.signals[0].aborted,true);wait.resolve(lrc);await flush();assert.equal(f.lyrics.getSnapshot().status,'idle');
 });
 await check('shared_controlled_lyrics_markup_escapes_text_and_wires_seek_retry',async()=>{
  const {ShareLyrics}=await loader.ssrLoadModule('/components/share/ShareLyrics.tsx');const f=fixture();await f.player.load();await flush();
  const text={...f.lyrics.getSnapshot(),format:'text',text:'<script>alert(1)</script>'};const html=renderToStaticMarkup(React.createElement(ShareLyrics,{state:text}));assert.ok(html.includes('&lt;script&gt;'));assert.ok(!html.includes('<script>'));
  const row=ShareLyrics({state:f.lyrics.getSnapshot(),onSeek:x=>f.player.seek(x)}).props.children.props.children[1];row.props.children.props.onClick();assert.equal(f.audio.currentTime,61);
  const failure=renderToStaticMarkup(React.createElement(ShareLyrics,{state:{...text,status:'error',error:new SongShareError('unavailable','歌词暂不可用')},onRetry(){}}));assert.ok(failure.includes('歌词暂不可用'));assert.ok(failure.includes('重试'));f.dispose();
 });
 await check('vinyl_reuses_six_second_grooves_real_cover_and_pause_buffer_states_without_private_context',async()=>{
  const {VinylDisc}=await loader.ssrLoadModule('/components/common/VinylDisc.tsx');
  for(const [isPlaying,isBuffering,expected] of [[true,false,'running'],[false,false,'paused'],[true,true,'paused']]){
   const html=renderToStaticMarkup(React.createElement(VinylDisc,{coverUrl:'https://fixture.example/music/api/shares/public/cover',isPlaying,isBuffering}));
   assert.ok(html.includes('animation-play-state:'+expected));assert.ok(html.includes('spin_6s'));assert.ok(html.includes('repeating-radial-gradient'));assert.ok(html.includes('referrerPolicy="no-referrer"'));assert.ok(html.includes('/shares/public/cover'));
  }
  const missing=renderToStaticMarkup(React.createElement(VinylDisc,{coverUrl:null,isPlaying:false}));assert.ok(!missing.includes('<img'));
  const source=await readFile('components/common/VinylDisc.tsx','utf8');assert.ok(!/PlayerContext|apiClient|localStorage|new Audio/.test(source));
 });
 const report={suite:'share_lyrics_common',passed:checks.length,checks,browser_started:false,listener_started:false,media:'production player and lyric binding with deterministic native-media/clock doubles; static React markup only'};
 await writeFile(process.env.SHARE_LYRICS_REPORT,JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await loader.close();Server.prototype.listen=listen;}
