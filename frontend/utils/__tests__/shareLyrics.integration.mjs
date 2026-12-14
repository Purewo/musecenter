import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { Server } from 'node:net';

// Actual serialized production Flask WSGI requests over stdio; media is a
// generated179s WAV and providers are mocked. No browser or network listener.
assert.ok(process.env.SHARE_PYTHON&&process.env.SHARE_PY_ENV&&process.env.SHARE_BACKEND_SOURCE);
const child=spawn(process.env.SHARE_PYTHON,[fileURLToPath(new URL('./share_lyrics_fixture.py',import.meta.url))],{env:{...process.env,...JSON.parse(process.env.SHARE_PY_ENV)},stdio:['pipe','pipe','pipe']});
let readyResolve,readyReject,stderr='';const ready=new Promise((a,b)=>{readyResolve=a;readyReject=b;}),pending=[];
child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-12000);});
createInterface({input:child.stdout}).on('line',line=>{try{const row=JSON.parse(line);if(row.ready)readyResolve(row);else pending.shift()?.resolve(row);}catch(error){readyReject(error);}});
const exit=new Promise(resolve=>child.on('exit',code=>{const error=Error('fixture exit '+code+': '+stderr);readyReject(error);pending.splice(0).forEach(x=>x.reject(error));resolve(code);}));
const exchange=item=>new Promise((resolve,reject)=>{pending.push({resolve,reject});child.stdin.write(JSON.stringify(item)+'\n');});
const guard=setTimeout(()=>child.kill(),30000),listen=Server.prototype.listen;Server.prototype.listen=()=>{throw Error('listener forbidden');};
const loader=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,entries:[]}});
const checks=[],requests=[],check=async(name,fn)=>{await fn();checks.push({name,status:'passed'});};
const until=async(fn)=>{for(let i=0;i<200;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}throw Error('fixture condition timeout');};
let player,lyrics,disconnect;
try{
 const fixture=await ready;
 globalThis.localStorage={getItem(){assert.fail('anonymous account read');}};
 globalThis.window={dispatchEvent(){assert.fail('anonymous auth mutation');}};
 globalThis.fetch=async(url,options={})=>{
  const parsed=new URL(url);assert.equal(parsed.origin,'https://fixture.example:9443');assert.ok(parsed.pathname.startsWith('/music/api/shares/'));assert.equal(options.credentials,'omit');assert.equal(options.headers?.Authorization,undefined);
  const reply=await exchange({path:parsed.pathname.slice('/music'.length)+parsed.search,method:options.method??'GET',headers:Object.fromEntries(new Headers(options.headers))});
  const bytes=Buffer.from(reply.body,'base64');let body;try{body=JSON.parse(bytes);}catch{}
  requests.push({kind:parsed.pathname.endsWith('/lyrics')?'lyrics':parsed.pathname.endsWith('/stream')?'stream':'info',status:reply.status,code:body?.code,data:body?.data});
  return new Response(bytes,{status:reply.status,headers:reply.headers});
 };
 const {createSongShareClient}=await loader.ssrLoadModule('/utils/shareClient.ts');
 const {getShareLocation}=await loader.ssrLoadModule('/utils/shareUrls.ts');
 const {createSharePlayback}=await loader.ssrLoadModule('/utils/sharePlayback.ts');
 const {createShareLyrics,connectShareLyrics}=await loader.ssrLoadModule('/utils/shareLyrics.ts');
 const client=createSongShareClient(getShareLocation({origin:'https://fixture.example:9443',basePath:'/music/'}));
 const clock={now:()=>fixture.epoch*1000,setTimer:(fn,ms)=>setTimeout(fn,ms),clearTimer:id=>clearTimeout(id)};
 class AudioDouble extends EventTarget{
  src='';paused=true;currentTime=0;duration=179;volume=1;load(){}removeAttribute(){this.src='';}pause(){this.paused=true;this.dispatchEvent(new Event('pause'));}
  async play(){const response=await fetch(this.src,{credentials:'omit',headers:{Range:'bytes=0-3'}});assert.equal(response.status,206);assert.equal(Buffer.from(await response.arrayBuffer()).toString(),'RIFF');this.paused=false;this.dispatchEvent(new Event('playing'));}
 }
 const audio=new AudioDouble();player=createSharePlayback(audio,fixture.token,client,clock);lyrics=createShareLyrics(client,error=>player.rejectGrant(error),clock);disconnect=connectShareLyrics(player,lyrics,()=>{});
 await check('real_scoped_client_metadata_and_LRC_with_same_native_player_61_91_second_seek',async()=>{
  await player.load();await until(()=>lyrics.getSnapshot().status==='ready');assert.equal(lyrics.getSnapshot().source,'Manual');assert.equal(player.getSnapshot().data.sharer.nickname,'真实合成分享人');
  player.seek(61);assert.equal(lyrics.getSnapshot().activeLineIndex,1);player.pause();player.seek(91);assert.equal(lyrics.getSnapshot().activeLineIndex,2);assert.equal(lyrics.getSnapshot().currentTime,91);
  assert.equal(requests.filter(x=>x.kind==='lyrics').length,1);
 });
 await check('real_plain_text_and_absence_keep_playback_ready_and_no_invented_timestamps',async()=>{
  await exchange({control:'mode',value:'text'});await lyrics.retry();assert.equal(lyrics.getSnapshot().format,'text');assert.equal(lyrics.getSnapshot().text,'<b>真实原文</b>\n第二句');assert.equal(lyrics.getSnapshot().lines.length,0);
  await exchange({control:'mode',value:'none'});await lyrics.retry();assert.equal(lyrics.getSnapshot().status,'empty');assert.equal(player.getSnapshot().status,'ready');
 });
 await check('real_sanitized_502_lyric_failure_does_not_block_valid_Range_playback',async()=>{
  await exchange({control:'mode',value:'failure'});await lyrics.retry();assert.equal(lyrics.getSnapshot().status,'error');assert.equal(lyrics.getSnapshot().error.code,50201);assert.equal(player.getSnapshot().error,null);
  const reply=requests.at(-1);assert.equal(reply.status,502);assert.equal(reply.data,null);assert.ok(!JSON.stringify(reply).includes('private/raw'));
  await player.play();assert.equal(player.getSnapshot().isPlaying,true);assert.equal(requests.at(-1).status,206);
 });
 await check('real_forged_and_wrong_song_lyrics_are_rejected_without_login',async()=>{
  await assert.rejects(client.lyrics(fixture.token+'tampered',fixture.songId),error=>error.kind==='invalid');
  await assert.rejects(client.lyrics(fixture.token,String(BigInt(fixture.songId)+1n)),error=>error.kind==='invalid');
 });
 await check('server_410_lyrics_rejection_clears_state_stops_media_and_never_renews_grant',async()=>{
  await exchange({control:'expire'});await lyrics.retry();assert.equal(player.getSnapshot().error.kind,'expired');assert.equal(audio.src,'');assert.equal(lyrics.getSnapshot().text,'');
  const count=requests.length;await lyrics.retry();await player.retry();assert.equal(requests.length,count);
  const rows=await exchange({control:'rows'});assert.equal(rows.count,1);assert.equal(rows.expiresAt,fixture.expiresAt);
 });
 const report={suite:'share_lyrics_production_WSGI_binding',backend_revision:process.env.SHARE_BACKEND_REVISION,passed:checks.length,checks,requests,browser_started:false,listener_started:false,external_network_forbidden:true,synthetic_only:true,logical_progress_seconds:[61,91],native_audio_double:true};
 await writeFile(process.env.SHARE_LYRICS_INTEGRATION_REPORT,JSON.stringify(report,null,2));console.log(JSON.stringify({passed:checks.length,backend_revision:report.backend_revision,browser_started:false}));
}finally{disconnect?.();lyrics?.dispose();player?.dispose();child.stdin.end(JSON.stringify({control:'close'})+'\n');await exit;clearTimeout(guard);await loader.close();Server.prototype.listen=listen;}
