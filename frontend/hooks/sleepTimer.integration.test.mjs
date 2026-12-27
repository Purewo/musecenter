// Node-only hook runner and EventTarget audio doubles. No DOM, browser or listening server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const flush=async()=>{for(let i=0;i<50;i++)await Promise.resolve();};
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
class Audio extends EventTarget {
 src='';currentSrc='';currentTime=0;duration=209;readyState=0;paused=true;ended=false;seeking=false;error=null;volume=1;muted=false;playbackRate=1;loads=0;
 buffered={length:0};
 load(){this.loads++;this.currentSrc='';this.currentTime=0;this.readyState=0;this.ended=false;this.error=null;}
 removeAttribute(){this.src='';}pause(){this.paused=true;this.dispatchEvent(new Event('pause'));}
 async play(){this.paused=false;}
 ready(){this.currentSrc=this.src;this.readyState=1;this.dispatchEvent(new Event('loadedmetadata'));this.readyState=3;this.dispatchEvent(new Event('canplay'));if(!this.paused)this.dispatchEvent(new Event('playing'));}
}
const bundle=await build({entryPoints:[new URL('./usePlayer.ts',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')],bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'hook-fixtures',setup(b){
 b.onResolve({filter:/^(react)$|\/(apiClient|accountSession|useSongMetadataUpdates|songMetadataUpdates|profileEvents|audioPlayer)$/},args=>({path:args.path.split('/').at(-1),namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'js',contents:{
  react:`export default {};export const useState=(...a)=>globalThis.__retryHooks.state(...a),useRef=(...a)=>globalThis.__retryHooks.ref(...a),useEffect=(...a)=>globalThis.__retryHooks.effect(...a),useMemo=(...a)=>globalThis.__retryHooks.memo(...a),useCallback=(fn,deps)=>globalThis.__retryHooks.memo(()=>fn,deps);`,
  apiClient:`export const fetchKugouMedia=(...a)=>globalThis.__retryAPI.media(...a);export const TOKEN_KEY='fixture';export const getBackendBaseUrl=()=>'/api';export const resolveFileUrl=x=>'https://fixture.example'+x;export const apiClient={getPlaybackTransport:(...a)=>globalThis.__retryAPI.transport(...a),recordPlayEvent:(...a)=>globalThis.__retryAPI.record(...a),prefetchLyrics:(...a)=>globalThis.__retryAPI.lyrics(...a),resolveKugouPreview:(...a)=>globalThis.__retryAPI.preview(...a),resolveKugouAccompaniment:(...a)=>globalThis.__retryAPI.accompany(...a)};`,
  accountSession:`export const accountSession={getSnapshot:()=>({status:'ready',generation:globalThis.__retryAPI.generation,identity:{key:'fixture'}}),isCurrent:s=>s.generation===globalThis.__retryAPI.generation};`,
  useSongMetadataUpdates:`export const useSongMetadataUpdates=()=>({reconcile:x=>x});`,
  songMetadataUpdates:`export const songMetadataUpdates={reconcile:x=>x};`,
  profileEvents:`export const notifyCollectionsChanged=()=>{};`,
  audioPlayer:`export const resolveAudioUrl=x=>x;export const cleanupAudio=a=>{a.pause();a.removeAttribute('src');a.load();};`,
 }[path]}));
}}]});
const {usePlayer}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

function runner(){
 const saved=new Map(),override=(key,value)=>{saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});};
 let wall=0,serial=0,at=0,jobs=[],result;const timers=new Map(),cells=[],requests=[],posts=[],lyrics=[];
 const same=(a,b)=>a&&b&&a.length===b.length&&a.every((x,i)=>Object.is(x,b[i]));
 const memo=(fn,deps)=>{const index=at++;if(!cells[index]||!same(cells[index].deps,deps))cells[index]={deps,value:fn()};return cells[index].value;};
 override('__retryHooks',{
  state(initial){const index=at++;if(!cells[index])cells[index]={value:typeof initial==='function'?initial():initial};return[cells[index].value,next=>{cells[index].value=typeof next==='function'?next(cells[index].value):next;}];},
  ref(initial){const index=at++;return cells[index]??(cells[index]={current:initial});},memo,
  effect(fn,deps){const index=at++;if(!cells[index]||!same(cells[index].deps,deps)){const old=cells[index];cells[index]={deps};jobs.push(()=>{old?.cleanup?.();cells[index].cleanup=fn();});}},
 });
 const api={generation:1,
  media:async path=>Object.assign(new Blob(['synthetic audio bytes']), { fixtureKey: path.split('/').at(-1) }),
  preview:async()=>({url:'/api/kugou/media/a',backupUrls:['/api/kugou/media/b'],isTrial:false,quality:'128',duration:209}),
  accompany:async()=>({mode:'accompany_only',url:'/api/kugou/media/instrumental',backupUrls:[]}),
  resolve:async(id,n)=>({songId:id,playbackUrl:`/api/player/stream?id=${id}&mode=proxy&request=${n}`}),transport(id,signal){requests.push({id,signal});return api.resolve(id,requests.length);},record:async(...args)=>{posts.push(args);return{counted:true,duplicate:false,thresholdSeconds:30};},lyrics:id=>lyrics.push(id)};
 override('URL', class extends URL {
  static createObjectURL(blob){return 'blob:https://fixture.example/'+blob.fixtureKey;}
  static revokeObjectURL(){}
 });
 override('document',new EventTarget()); override('Date',class extends Date { static now(){return wall;} }); override('__retryAPI',api);override('localStorage',{getItem:()=> 'fixture-token'});const window=new EventTarget();window.location={href:'https://fixture.example/'};override('window',window);override('performance',{now:()=>wall});
 override('setTimeout',(fn,ms)=>{timers.set(++serial,{fn,ms});return serial;});override('clearTimeout',id=>timers.delete(id));override('setInterval',(fn,ms)=>{timers.set(++serial,{fn,ms,interval:true});return serial;});override('clearInterval',id=>timers.delete(id));window.setTimeout=globalThis.setTimeout;window.clearTimeout=globalThis.clearTimeout;
 const render=()=>{at=0;result=usePlayer();const next=jobs;jobs=[];next.forEach(fn=>fn());return result;};
 render();const audio=new Audio(),inactive=new Audio();result.audioRefA.current=audio;result.audioRefB.current=inactive;
 let remove=()=>{};
 return{audio,inactive,api,requests,posts,lyrics,timers,render,get player(){return result;},advance(ms){wall+=ms;for(const t of [...timers.values()])if(t.interval)t.fn();},
  bridge(){const mappings={timeupdate:'onTimeUpdate',durationchange:'onDurationChange',canplay:'onCanPlay',waiting:'onWaiting',playing:'onPlaying',pause:'onPause',seeking:'onSeeking',seeked:'onSeeked',ended:'onEnded',error:'onError'};const entries=Object.entries(mappings).map(([event,name])=>{const fn=()=>result.audioEventsA[name]?.({currentTarget:audio});audio.addEventListener(event,fn);return[event,fn];});remove=()=>entries.forEach(([event,fn])=>audio.removeEventListener(event,fn));},
  dispose(){remove();cells.forEach(c=>c?.cleanup?.());assert.equal(timers.size,0);for(const[key,descriptor]of saved){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}}
 };
}
const song=id=>({id:String(id),song_id:String(id),source:'backend',title:'Synthetic '+id,durationSec:209});

// Integration fixtures reuse the existing playerRecovery hook runner, with a
// fake document event target and wall clock. No browser or network is started.
test('countdown expires through native controller, restores both volumes and resumes explicitly', async()=>{
 const f=runner();try{
  await f.player.handlePlaySong(song(1),[song(1),song(2)]);await flush();f.render();f.bridge();f.audio.ready();f.render();
  f.player.handleVolumeChange(.6);f.render();f.player.startSleepTimer(1);f.render();f.advance(57500);f.render();
  assert.equal(f.audio.volume,.3);assert.equal(f.inactive.volume,.3);
  f.advance(2500);f.render();assert.equal(f.player.sleepTimer.mode,'off');assert.equal(f.player.isPlaying,false);
  assert.equal(f.audio.paused,true);assert.equal(f.inactive.paused,true);assert.equal(f.audio.volume,.6);assert.equal(f.inactive.volume,.6);
  const n=f.requests.length;f.audio.ended=true;f.audio.dispatchEvent(new Event('ended'));await flush();f.render();assert.equal(f.requests.length,n);assert.equal(f.player.currentSong.id,'1');
  f.player.setIsPlaying(true);await flush();f.render();assert.equal(f.audio.paused,false);assert.equal(f.audio.volume,.6);
 }finally{f.dispose();}
});
test('paused countdown keeps deadline, reset and cancellation restore gain without starting playback', async()=>{
 const f=runner();try{
  await f.player.handlePlaySong(song(1));await flush();f.render();f.audio.ready();f.player.setIsPlaying(false);f.render();
  f.player.handleVolumeChange(.4);f.render();f.player.startSleepTimer(1);f.advance(59000);f.render();assert.ok(Math.abs(f.audio.volume-.08)<1e-8);
  f.player.startSleepTimer(30);f.render();assert.equal(f.audio.volume,.4);f.advance(2000);f.render();assert.equal(f.player.sleepTimer.remainingSeconds,1798);
  f.player.cancelSleepTimer();f.advance(2000000);f.render();assert.equal(f.player.isPlaying,false);assert.equal(f.audio.paused,true);assert.equal(f.audio.volume,.4);
  f.player.startSleepTimer(1);f.advance(61000);f.render();assert.equal(f.player.sleepTimer.mode,'off');assert.equal(f.audio.paused,true);assert.equal(f.player.isPlaying,false);
 }finally{f.dispose();}
});
test('track-end follows manual next, suppresses lyric preload and stops single loop on native ended', async()=>{
 const f=runner();try{
  await f.player.handlePlaySong(song(1),[song(1),song(2)]);await flush();f.render();f.bridge();f.audio.ready();f.render();
  f.player.stopAfterCurrentTrack();f.player.handleNext();await flush();f.render();f.audio.ready();f.render();assert.equal(f.player.currentSong.id,'2');assert.equal(f.player.sleepTimer.mode,'track-end');
  f.player.togglePlayMode();f.render();f.player.togglePlayMode();f.render();f.audio.currentTime=207;f.audio.dispatchEvent(new Event('timeupdate'));f.render();assert.deepEqual(f.lyrics,[]);assert.equal(f.audio.volume,.4);
  const n=f.requests.length;f.audio.ended=true;f.audio.dispatchEvent(new Event('ended'));await flush();f.render();f.audio.dispatchEvent(new Event('ended'));f.render();assert.equal(f.requests.length,n);assert.equal(f.player.isPlaying,false);assert.equal(f.player.sleepTimer.mode,'off');assert.equal(f.audio.volume,1);
 }finally{f.dispose();}
});
test('pending address resolution cannot start playback after timer expiry',async()=>{
 const f=runner();try{
  const pending=deferred();f.api.resolve=()=>pending.promise;await f.player.handlePlaySong(song(1));f.render();f.player.startSleepTimer(1);f.advance(61000);f.render();assert.equal(f.requests[0].signal.aborted,true);
  pending.resolve({songId:'1',playbackUrl:'/api/player/stream?id=1&mode=proxy'});await flush();f.render();assert.equal(f.audio.paused,true);assert.equal(f.audio.src,'');assert.equal(f.player.isPlaying,false);
 }finally{f.dispose();}
});

const previewSong = { id: 'kugou:fixture', source: 'kugou-preview', title: 'Fixture', artist: 'Test',
    durationSec: 209, kugouTrack: { hash: 'fixture', duration: 209 } };

test('the normal player resolves preview on selection, retries a backup, and recovers after autoplay denial', async () => {
    const f = runner();
    try {
        let resolutions = 0;
        const resolve = f.api.preview;
        f.api.preview = (...args) => { resolutions++; return resolve(...args); };
        f.audio.play = async () => { throw new DOMException('gesture required', 'NotAllowedError'); };
        f.player.handleAddToQueue([previewSong]); f.render();
        assert.equal(resolutions, 0);
        await f.player.handlePlaySong(previewSong, [previewSong]); await flush(); f.render();
        assert.equal(f.player.bufferState.autoplayBlocked, true);
        assert.equal(f.player.previewDetails.isTrial, false);
        assert.equal(f.player.previewDetails.url, undefined);
        assert.equal(f.audio.src, 'blob:https://fixture.example/a');
        f.audio.play = async () => { f.audio.paused = false; };
        f.player.setIsPlaying(true); await flush(); f.audio.ready(); f.render();
        f.player.handleSeek(27);
        f.audio.error = { code: 2 };
        f.audio.dispatchEvent(new Event('error'));
        await flush(); f.audio.ready(); f.render();
        assert.equal(f.audio.src, 'blob:https://fixture.example/b');
        assert.equal(f.audio.currentTime, 27);
        assert.equal(resolutions, 1);
        assert.deepEqual(f.posts, []);
    } finally { f.dispose(); }
});

test('accompaniment uses the inactive element at the latest position and preserves pause and queue on return', async () => {
    const f = runner();
    try {
        const ready = deferred();
        f.api.accompany = () => ready.promise;
        await f.player.handlePlaySong(song(1), [song(1), song(2)]); await flush(); f.audio.ready(); f.render();
        const toggle = f.player.setAccompanimentEnabled(true);
        f.player.handleSeek(54);
        assert.equal(f.audio.paused, false);
        ready.resolve({ mode: 'accompany_only', url: '/api/kugou/media/instrumental', backupUrls: [] });
        await toggle; await flush(); f.inactive.ready(); f.render();
        assert.equal(f.audio.paused, true);
        assert.equal(f.inactive.paused, false);
        assert.equal(f.inactive.currentTime, 54);
        assert.equal(f.player.accompaniment.mode, 'accompaniment');
        assert.deepEqual(f.player.playQueue.map(item => item.id), ['1', '2']);
        f.player.handleSeek(72);
        f.player.setIsPlaying(false); f.render();
        await f.player.setAccompanimentEnabled(false); f.render();
        assert.equal(f.audio.paused, true);
        assert.equal(f.inactive.paused, true);
        assert.equal(f.player.accompaniment.mode, 'original');
        f.player.setIsPlaying(true); await flush(); f.audio.ready(); f.render();
        assert.equal(f.audio.currentTime, 72);
        assert.equal(f.audio.paused, false);
    } finally { f.dispose(); }
});

test('an unsupported dual-track container rolls back to the original at the saved position', async () => {
    const f = runner();
    try {
        await f.player.handlePlaySong(song(1)); await flush(); f.audio.ready(); f.render();
        f.player.handleSeek(32);
        f.api.accompany = async () => ({ mode: 'dual_mkv', url: '/api/kugou/media/tracks', backupUrls: [],
            accompanyTrackIndex: 0, vocalTrackIndex: 1 });
        await f.player.setAccompanimentEnabled(true); await flush();
        f.inactive.ready(); await flush(); f.audio.ready(); f.render();
        assert.equal(f.inactive.paused, true);
        assert.equal(f.audio.paused, false);
        assert.equal(f.audio.currentTime, 32);
        assert.equal(f.player.accompaniment.mode, 'original');
        assert.ok(f.player.accompaniment.error);
    } finally { f.dispose(); }
});

test('trial mode refuses accompaniment and a pending playback request dies with the old account', async () => {
    const f = runner();
    try {
        let accompanimentRequests = 0;
        f.api.accompany = async () => { accompanimentRequests++; };
        f.api.preview = async () => ({ url: '/api/kugou/media/trial', backupUrls: [], isTrial: true });
        await f.player.handlePlaySong(previewSong, [previewSong]); await flush(); f.audio.ready(); f.render();
        await f.player.setAccompanimentEnabled(true); f.render();
        assert.equal(accompanimentRequests, 0);
        assert.ok(f.player.accompaniment.error);

        const late = deferred();
        f.api.resolve = () => late.promise;
        await f.player.handlePlaySong(song(1), [song(1)]); f.render();
        f.api.generation++;
        window.dispatchEvent(new Event('profile:session-context-changed'));
        late.resolve({ songId: '1', playbackUrl: '/api/player/stream?id=1&mode=proxy' });
        await flush(); f.render();
        assert.equal(f.requests.at(-1).signal.aborted, true);
        assert.equal(f.player.currentSong, null);
        assert.deepEqual(f.player.playQueue, []);
        assert.equal(f.audio.src, '');
    } finally { f.dispose(); }
});
