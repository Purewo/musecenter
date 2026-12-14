import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { Server } from 'node:net';
const nativeFetch=globalThis.fetch,listen=Server.prototype.listen;
Server.prototype.listen=()=>{throw Error('Node listener forbidden');};
const loader=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,entries:[]}});
const child=spawn(process.env.SHARE_PYTHON,['utils/__tests__/share_cover_http_fixture.py'],{env:{...process.env,...JSON.parse(process.env.SHARE_PY_ENV)},stdio:['pipe','pipe','pipe']});
let stderr='',readyResolve,readyReject;const pending=[],ready=new Promise((a,b)=>{readyResolve=a;readyReject=b;});
child.stderr.on('data',x=>{stderr+=x;});
createInterface({input:child.stdout}).on('line',line=>{try{const value=JSON.parse(line);if(value.ready)readyResolve(value);else pending.shift()?.resolve(value);}catch(e){readyReject(e);}});
const exit=new Promise(resolve=>child.on('exit',code=>{const error=Error('fixture exit '+code+': '+stderr);readyReject(error);pending.splice(0).forEach(x=>x.reject(error));resolve(code);}));
const exchange=data=>new Promise((resolve,reject)=>{pending.push({resolve,reject});child.stdin.write(JSON.stringify(data)+'\n');});
const guard=setTimeout(()=>child.kill(),30000),checks=[],requests=[],samples=[],covers=[];
const check=async(name,fn)=>{await fn();checks.push({name,status:'passed'});};
const until=async fn=>{for(let i=0;i<300;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}throw Error('cover condition timeout');};
let player,lyrics,disconnect,disconnectLyrics;
try {
 const fixture=await ready;
 globalThis.localStorage={getItem(){assert.fail('anonymous login read');}};
 globalThis.window={dispatchEvent(){assert.fail('anonymous private App');}};
 globalThis.fetch=async(url,options={})=>{
  const u=new URL(url);assert.equal(u.origin,'http://127.0.0.1:48773');assert.ok(u.pathname.startsWith('/music/api/shares/'));
  assert.equal(options.credentials,'omit');assert.equal(new Headers(options.headers).has('Authorization'),false);
  const path=u.pathname.slice('/music'.length)+u.search,start=performance.now();
  const reply=await nativeFetch(u.origin+path,options),raw=Buffer.from(await reply.clone().arrayBuffer());
  requests.push({path:path.replace(fixture.created.shareToken,'{token}'),method:options.method??'GET',status:reply.status,
   elapsed_ms:performance.now()-start,mime:reply.headers.get('Content-Type'),cache:reply.headers.get('Cache-Control'),
   wire_sha256:createHash('sha256').update(raw).digest('hex'),body:raw.length&&reply.headers.get('Content-Type')?.includes('json')?JSON.parse(raw):null});return reply;
 };
 const {createSongShareClient}=await loader.ssrLoadModule('/utils/shareClient.ts');
 const {getShareLocation}=await loader.ssrLoadModule('/utils/shareUrls.ts');
 const {createShareCover,connectShareCover}=await loader.ssrLoadModule('/utils/shareCover.ts');
 const {createSharePlayback}=await loader.ssrLoadModule('/utils/sharePlayback.ts');
 const {createShareLyrics,connectShareLyrics}=await loader.ssrLoadModule('/utils/shareLyrics.ts');
 const token=fixture.created.shareToken,id=fixture.created.song.id;
 const client=createSongShareClient(getShareLocation({origin:'http://127.0.0.1:48773',basePath:'/music/'}));
 const clock={now:()=>fixture.epoch*1000,setTimer:(fn,ms)=>setTimeout(fn,ms),clearTimer:x=>clearTimeout(x)};
 let n=0,hashes=[],revoked=[];
 const resources={create:blob=>{blob.arrayBuffer().then(x=>hashes.push(createHash('sha256').update(Buffer.from(x)).digest('hex')));return 'blob:synthetic-'+(++n);},revoke:url=>revoked.push(url),decode:async()=>{}};
 const make=onTerminal=>{const c=createShareCover(client,onTerminal??(()=>{}),clock,resources);covers.push(c);return c;};
 await check('real_ASGI_HTTP_cold_hot_current_image_bytes_and_fresh_same_URL_replacement',async()=>{
  for(const temperature of ['cold-controller','warm-backend','warm-backend']) {
   const start=performance.now(),data=await client.get(token);const detail=performance.now();
   const cover=make();cover.syncPlayback({token,data,error:null,currentTime:61});await until(()=>cover.getSnapshot().status==='ready');
   samples.push({temperature,detail_ms:detail-start,detail_to_cover_ready_ms:performance.now()-detail,total_ms:performance.now()-start});cover.dispose();
   assert.equal(hashes.at(-1),fixture.red_sha256);
  }
  const data=await client.get(token),cover=make();cover.syncPlayback({token,data,error:null,currentTime:61});await until(()=>cover.getSnapshot().status==='ready');const old=cover.getSnapshot().url;
  await exchange({control:'replace'});await cover.refresh();assert.equal(cover.getSnapshot().status,'ready');assert.notEqual(cover.getSnapshot().url,old);assert.ok(revoked.includes(old));assert.equal(hashes.at(-1),fixture.blue_sha256);
  await exchange({control:'clear'});await cover.refresh();assert.equal(cover.getSnapshot().status,'empty');assert.equal(cover.getSnapshot().url,null);
  cover.dispose();
 });
 await check('actual_artwork_lane_completes_while_lyrics_and_media_requests_are_held',async()=>{
  // Restore an effective image after explicit clear in the isolated DB only.
  await exchange({control:'replace'});
  for(const kind of ['lyrics','stream']) {
   await exchange({control:'hold',kind});
   const slow=fetch(client.config.apiBase+'/shares/'+token+'/'+kind+'?songId='+id,{credentials:'omit',headers:kind==='stream'?{Range:'bytes=0-3'}:undefined});
   await exchange({control:'entered'});
   const start=performance.now();const data=await client.get(token);const cover=make();cover.syncPlayback({token,data,error:null,currentTime:61});
   // Explicit refresh covers null->available transitions as well as stable URLs.
   if(cover.getSnapshot().status==='empty')await cover.refresh();
   await until(()=>cover.getSnapshot().status==='ready');
   samples.push({held_task:kind,cover_ready_while_task_held:true,cover_ready_ms:performance.now()-start,native_decode_simulated:true});
   await exchange({control:'release'});const response=await slow;assert.equal(response.status,kind==='stream'?206:200);await response.arrayBuffer();cover.dispose();
  }
 });
 await check('production_player_lyric_cover_binding_keeps_single_audio_and_does_not_gate_on_play',async()=>{
  const wait={};wait.promise=new Promise(resolve=>{wait.resolve=resolve;});let plays=0;
  const audio=new(class extends EventTarget{src='';paused=true;volume=.4;currentTime=61;duration=179;load(){}removeAttribute(){this.src='';}pause(){this.paused=true;}async play(){plays++;await wait.promise;this.paused=false;}})();
  player=createSharePlayback(audio,token,client,clock);const cover=make(error=>player.rejectGrant(error));lyrics=createShareLyrics(client,error=>player.rejectGrant(error),clock);
  disconnect=connectShareCover(player,cover,()=>{});disconnectLyrics=connectShareLyrics(player,lyrics,()=>{});
  const loading=player.load();await until(()=>cover.getSnapshot().status==='ready');assert.equal(plays,1);
  wait.resolve();await loading;await until(()=>lyrics.getSnapshot().status==='ready');player.seek(61);assert.equal(lyrics.getSnapshot().activeLineIndex,1);assert.equal(audio.volume,.4);
  disconnect();disconnectLyrics();lyrics.dispose();player.dispose();cover.dispose();
 });
 await check('controlled_image_delay_is_observed_without_a_fixed_client_delay',async()=>{
  await exchange({control:'delay',ms:80});const data=await client.get(token),cover=make();const start=performance.now();
  cover.syncPlayback({token,data,error:null,currentTime:61});if(cover.getSnapshot().status==='empty')void cover.refresh();await until(()=>cover.getSnapshot().status==='ready');
  samples.push({injected_cover_delay_ms:80,observed_cover_ready_ms:performance.now()-start});cover.dispose();await exchange({control:'delay',ms:0});
 });
 await check('held_blob_revalidation_observes_deleted_grant_and_no_new_share_or_private_fallback',async()=>{
  const data=await client.get(token),errors=[],cover=make(e=>errors.push(e));cover.syncPlayback({token,data,error:null,currentTime:61});if(cover.getSnapshot().status==='empty')await cover.refresh();await until(()=>cover.getSnapshot().status==='ready');
  assert.deepEqual(await exchange({control:'rows'}),{count:1,expiresAt:fixture.created.expiresAt});
  await exchange({control:'revoke'});await cover.revalidate();assert.equal(cover.getSnapshot().url,null);assert.equal(errors[0].kind,'not_found');
  const count=requests.length;await cover.retry();assert.equal(requests.length,count);cover.dispose();assert.equal((await exchange({control:'rows'})).count,0);
 });
 const report={suite:'production_share_cover_actual_HTTP_ASGI',backend_revision:process.env.SHARE_BACKEND_REVISION,passed:checks.length,checks,requests,samples,
  cold_definition:'new client cover/controller with no object URL; backend DB assets, OS/network/browser coldness not measured',
  native_decode_simulated:true,browser_started:false,synthetic_only:true,listener:'finite owned loopback test48773; stopped in finally',
  limits:'actual local HTTP and ASGI timing only; no user private songs or live preview; no external one-second SLA'};
 await writeFile(process.env.SHARE_COVER_HTTP_REPORT,JSON.stringify(report,null,2));console.log(JSON.stringify({passed:checks.length,http_requests:requests.length,samples}));
}finally{
 disconnect?.();disconnectLyrics?.();covers.forEach(x=>x.dispose());lyrics?.dispose();player?.dispose();
 child.stdin.end(JSON.stringify({control:'close'})+'\n');const code=await exit;clearTimeout(guard);await loader.close();Server.prototype.listen=listen;
 if(code!==0)throw Error(stderr);globalThis.fetch=nativeFetch;
}
