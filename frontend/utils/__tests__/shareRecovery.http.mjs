import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { Server } from 'node:net';

// Actual HTTP against an owned finite synthetic WSGI/ASGI chain. No browser.
assert.ok(process.env.SHARE_PYTHON && process.env.SHARE_PY_ENV && process.env.SHARE_BACKEND_SOURCE);
const child = spawn(process.env.SHARE_PYTHON,[fileURLToPath(new URL('./share_recovery_http_fixture.py',import.meta.url))],{ env:{...process.env,...JSON.parse(process.env.SHARE_PY_ENV)},stdio:['pipe','pipe','pipe'] });
const pending=[]; let readyResolve, readyReject, stopResult, stderr='';
const ready = new Promise((a,b) => { readyResolve=a; readyReject=b; });
child.stderr.on('data', chunk => { stderr=(stderr+chunk).slice(-16000); });
createInterface({input:child.stdout}).on('line', line => { try { const value=JSON.parse(line); if(value.ready)readyResolve(value); else if(value.stopped)stopResult=value; else pending.shift()?.resolve(value); } catch(error){readyReject(error);} });
const exited = new Promise(resolve => child.on('exit',code => {readyReject(Error('fixture exit '+code+': '+stderr)); pending.splice(0).forEach(x=>x.reject(Error('fixture exited'))); resolve(code);}));
const exchange = item => new Promise((resolve,reject) => {pending.push({resolve,reject}); child.stdin.write(JSON.stringify(item)+'\n');});
const guard = setTimeout(()=>child.kill(),65000);
const listen=Server.prototype.listen; Server.prototype.listen=()=>{throw Error('JS listener forbidden');};
const loader=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,entries:[]}});
const checks=[], transfers=[], metadata=[];
const check=async(name,run)=>{await run();checks.push({name,status:'passed'});};
const waitFor=async(fn)=>{for(let n=0;n<300;n++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error('condition timeout');};
let player, lyrics, disconnect;
try {
    const fixture=await ready;
    const {createSongShareClient}=await loader.ssrLoadModule('/utils/shareClient.ts');
    const {getShareLocation}=await loader.ssrLoadModule('/utils/shareUrls.ts');
    const {createSharePlayback}=await loader.ssrLoadModule('/utils/sharePlayback.ts');
    const {createShareLyrics,connectShareLyrics}=await loader.ssrLoadModule('/utils/shareLyrics.ts');
    let now=fixture.epoch*1000,serial=0;const timers=new Map();
    const clock={now:()=>now,setTimer(fn,ms){const id=++serial;timers.set(id,{fn,at:now+ms});return id;},clearTimer(id){timers.delete(id);}};
    const advance=async(ms)=>{const target=now+ms;for(;;){const next=[...timers].filter(([,v])=>v.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;now=next[1].at;timers.delete(next[0]);next[1].fn();for(let n=0;n<10;n++)await Promise.resolve();}now=target;};
    const nativeFetch=globalThis.fetch;
    globalThis.localStorage={getItem(){assert.fail('anonymous storage forbidden');}};
    globalThis.fetch=async(url,options={})=>{
        const parsed=new URL(url);assert.equal(parsed.origin,'http://127.0.0.1:24683');assert.ok(parsed.pathname.startsWith('/api/shares/'));assert.equal(options.credentials,'omit');assert.equal(options.headers,undefined);
        const response=await nativeFetch(url,options);
        metadata.push({status:response.status,method:options.method??'GET'});return response;
    };
    class HttpAudioDouble extends EventTarget {
        src='';paused=true;currentTime=0;duration=179;volume=1;readyState=0;seeking=false;request;playCalls=0;
        emit(name){this.dispatchEvent(new Event(name));}
        pause(){this.paused=true;this.emit('pause');}
        removeAttribute(){this.src='';}
        load(){this.request?.abort();this.currentTime=0;this.readyState=0;queueMicrotask(()=>{if(this.src){this.readyState=4;this.emit('loadedmetadata');}});}
        async play(){
            this.playCalls++;this.paused=false;this.emit('play');const request=new AbortController();this.request=request;
            const offset=44+Math.floor(this.currentTime)*8000, start=this.currentTime>0?offset:0;
            const response=await nativeFetch(this.src,{headers:{Range:`bytes=${start}-${start+131071}`},signal:request.signal});
            const record={status:response.status,logical_progress_seconds:this.currentTime,content_length:response.headers.get('content-length'),content_range:response.headers.get('content-range')};transfers.push(record);
            try {const body=await response.arrayBuffer();record.received_bytes=body.byteLength;assert.ok(response.ok);assert.equal(body.byteLength,Number(record.content_length));if(!request.signal.aborted)this.emit('playing');}
            catch(error){record.read_failed=true;throw error;}
        }
    }
    const client=createSongShareClient(getShareLocation({origin:'http://127.0.0.1:24683'}));
    const audio=new HttpAudioDouble();player=createSharePlayback(audio,fixture.token,client,clock);
    lyrics=createShareLyrics(client,error=>player.rejectGrant(error),clock);
    disconnect=connectShareLyrics(player,lyrics,()=>{});
    await check('production_anonymous_client_reads_real_metadata_and_206_body',async()=>{
        await player.load();assert.equal(player.getSnapshot().data.sharer.nickname,'真实合成分享人');assert.equal(player.getSnapshot().data.song.duration,179);
        assert.equal(transfers[0].status,206);assert.equal(transfers[0].received_bytes,131072);assert.equal(player.getSnapshot().status,'ready');
    });
    await check('real_HTTP_lyrics_production_parser_seek_plain_absence_failure_and_scoped_denial',async()=>{
        await waitFor(()=>lyrics.getSnapshot().status==='ready');
        assert.equal(lyrics.getSnapshot().source,'Manual');
        player.seek(61);assert.equal(lyrics.getSnapshot().activeLineIndex,1);
        player.pause();player.seek(91);assert.equal(lyrics.getSnapshot().activeLineIndex,2);
        await exchange({control:'lyrics_mode',value:'text'});await lyrics.retry();assert.equal(lyrics.getSnapshot().format,'text');assert.equal(lyrics.getSnapshot().lines.length,0);
        await exchange({control:'lyrics_mode',value:'none'});await lyrics.retry();assert.equal(lyrics.getSnapshot().status,'empty');
        await exchange({control:'lyrics_mode',value:'failure'});await lyrics.retry();assert.equal(lyrics.getSnapshot().error.code,50201);assert.equal(player.getSnapshot().status,'ready');
        await assert.rejects(client.lyrics(fixture.token+'tampered',fixture.songId),error=>error.kind==='invalid');
        await assert.rejects(client.lyrics(fixture.token,String(BigInt(fixture.songId)+1n)),error=>error.kind==='invalid');
        await exchange({control:'lyrics_mode',value:'lrc'});await lyrics.retry();
        player.seek(0);await player.play();
    });
    await check('61_second_waiting_short_206_is_read_failure_then_same_grant_recovery',async()=>{
        const start=transfers.length;
        audio.currentTime=61;audio.emit('timeupdate');player.setVolume(.42);await exchange({control:'mode',value:'short'});audio.emit('waiting');
        await advance(9000);await waitFor(()=>player.getSnapshot().recovery==='backoff'&&player.getSnapshot().recoveryAttempt===2);
        assert.equal(transfers[start].status,206);assert.equal(transfers[start].read_failed,true);assert.equal(transfers[start].content_range,'bytes 488044-619115/1432044');
        await exchange({control:'mode',value:'normal'});await advance(3000);await waitFor(()=>transfers.at(-1)?.received_bytes===131072&&player.getSnapshot().isPlaying);
        assert.equal(audio.currentTime,61);assert.equal(audio.volume,.42);assert.equal(player.getSnapshot().data.expiresAt,fixture.expiresAt);
        audio.currentTime=62;audio.emit('timeupdate');assert.equal(player.getSnapshot().isBuffering,false);
    });
    await check('real_upstream_timeout_then_recovery_at_latest_91_second_seek',async()=>{
        await player.retry();await waitFor(()=>transfers.at(-1)?.received_bytes===131072);audio.currentTime=91;audio.emit('timeupdate');
        await exchange({control:'mode',value:'timeout'});audio.emit('error');await advance(1000);
        await waitFor(()=>player.getSnapshot().recovery==='backoff'&&player.getSnapshot().recoveryAttempt===2);
        assert.equal(transfers.at(-1).read_failed,true);assert.equal(transfers.at(-1).logical_progress_seconds,91);
        await exchange({control:'mode',value:'normal'});await advance(3000);await waitFor(()=>transfers.at(-1).received_bytes===131072&&player.getSnapshot().isPlaying);
        assert.equal(audio.currentTime,91);
    });
    await check('ignored_Range_returns_full_200_without_partial_cache_claim',async()=>{
        await exchange({control:'mode',value:'ignore'});await player.retry();await waitFor(()=>transfers.at(-1)?.received_bytes===1432044);
        assert.equal(transfers.at(-1).status,200);assert.equal(transfers.at(-1).content_range,null);assert.equal(audio.currentTime,91);
    });
    await check('server_fixed_expiry_410_terminates_recovery_and_blocks_retry',async()=>{
        await exchange({control:'expire'});audio.emit('error');await advance(1000);await waitFor(()=>player.getSnapshot().error?.kind==='expired');
        assert.equal(metadata.at(-1).status,410);const count=metadata.length;await player.retry();assert.equal(metadata.length,count);assert.equal(audio.src,'');assert.equal(timers.size,0);
    });
    disconnect();lyrics.dispose();player.dispose();await loader.close();Server.prototype.listen=listen;
    child.stdin.end(JSON.stringify({control:'close'})+'\n');assert.equal(await exited,0);assert.equal(stopResult.servers_stopped,true);
    assert.equal(stopResult.strict_interruption_logged,true);assert.equal(stopResult.false_normal_end_logged,false);assert.ok(stopResult.upstream_closed>=stopResult.upstream_opened);
    const report={suite:'production_share_controller_real_HTTP',passed:checks.length,checks,transfers,metadata,service_logs:stopResult,original_authorization_duration_seconds:86400,browser_started:false,private_storage_accessed:false,anonymous_effective_play_events:0,media_double_limit:'HTTP body and logical time only; no native media decode or browser acceptance'};
    if(process.env.SHARE_RECOVERY_HTTP_REPORT)await writeFile(process.env.SHARE_RECOVERY_HTTP_REPORT,JSON.stringify(report,null,2));console.log(JSON.stringify(report));
} finally {disconnect?.();lyrics?.dispose();player?.dispose();await loader.close();Server.prototype.listen=listen;if(child.exitCode===null){child.stdin.end(JSON.stringify({control:'close'})+'\n');await exited;}clearTimeout(guard);}
