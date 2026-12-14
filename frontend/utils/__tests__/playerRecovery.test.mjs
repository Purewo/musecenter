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
const bundle=await build({entryPoints:[new URL('../../hooks/usePlayer.ts',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')],bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'hook-fixtures',setup(b){
 b.onResolve({filter:/^(react)$|\/(apiClient|accountSession|useSongMetadataUpdates|songMetadataUpdates|profileEvents|audioPlayer)$/},args=>({path:args.path.split('/').at(-1),namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'js',contents:{
  react:`export default {};export const useState=(...a)=>globalThis.__retryHooks.state(...a),useRef=(...a)=>globalThis.__retryHooks.ref(...a),useEffect=(...a)=>globalThis.__retryHooks.effect(...a),useMemo=(...a)=>globalThis.__retryHooks.memo(...a),useCallback=(fn,deps)=>globalThis.__retryHooks.memo(()=>fn,deps);`,
  apiClient:`export const TOKEN_KEY='fixture';export const getBackendBaseUrl=()=>'/api';export const resolveFileUrl=x=>'https://fixture.example'+x;export const apiClient={getPlaybackTransport:(...a)=>globalThis.__retryAPI.transport(...a),recordPlayEvent:(...a)=>globalThis.__retryAPI.record(...a),prefetchLyrics:(...a)=>globalThis.__retryAPI.lyrics(...a)};`,
  accountSession:`export const accountSession={getSnapshot:()=>({status:'ready',generation:globalThis.__retryAPI.generation,identity:{key:'fixture'}})};`,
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
 const api={generation:1,resolve:async(id,n)=>({songId:id,playbackUrl:`/api/player/stream?id=${id}&mode=proxy&request=${n}`}),transport(id,signal){requests.push({id,signal});return api.resolve(id,requests.length);},record:async(...args)=>{posts.push(args);return{counted:true,duplicate:false,thresholdSeconds:30};},lyrics:id=>lyrics.push(id)};
 override('__retryAPI',api);override('localStorage',{getItem:()=> 'fixture-token'});const window=new EventTarget();window.location={href:'https://fixture.example/'};override('window',window);override('performance',{now:()=>wall});
 override('setTimeout',(fn,ms)=>{timers.set(++serial,{fn,ms});return serial;});override('clearTimeout',id=>timers.delete(id));override('setInterval',(fn,ms)=>{timers.set(++serial,{fn,ms,interval:true});return serial;});override('clearInterval',id=>timers.delete(id));
 const render=()=>{at=0;result=usePlayer();const next=jobs;jobs=[];next.forEach(fn=>fn());return result;};
 render();const audio=new Audio(),inactive=new Audio();result.audioRefA.current=audio;result.audioRefB.current=inactive;
 let remove=()=>{};
 return{audio,api,requests,posts,lyrics,timers,render,get player(){return result;},advance(ms){wall+=ms;for(const t of [...timers.values()])if(t.interval)t.fn();},
  bridge(){const mappings={timeupdate:'onTimeUpdate',durationchange:'onDurationChange',canplay:'onCanPlay',waiting:'onWaiting',playing:'onPlaying',pause:'onPause',seeking:'onSeeking',seeked:'onSeeked',ended:'onEnded',error:'onError'};const entries=Object.entries(mappings).map(([event,name])=>{const fn=()=>result.audioEventsA[name]?.({currentTarget:audio});audio.addEventListener(event,fn);return[event,fn];});remove=()=>entries.forEach(([event,fn])=>audio.removeEventListener(event,fn));},
  dispose(){remove();cells.forEach(c=>c?.cleanup?.());assert.equal(timers.size,0);for(const[key,descriptor]of saved){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}}
 };
}
const song=id=>({id:String(id),song_id:String(id),source:'backend',title:'Synthetic '+id,durationSec:209});

test('main hook preserves pause/seek through immediate recovery and automatic next/single loop',async()=>{
 const f=runner();try{
  await f.player.handlePlaySong(song(1),[song(1),song(2)]);await flush();f.render();f.bridge();f.audio.ready();f.render();assert.equal(f.player.isPlaying,true);assert.equal(f.audio.preload,'auto');f.player.handleSeek(65);const pending=deferred();f.api.resolve=()=>pending.promise;f.audio.error={code:2};f.audio.dispatchEvent(new Event('error'));assert.equal(f.requests.length,2);f.render();assert.equal(f.player.isPlaying,true);assert.equal(f.player.bufferState.phase,'retrying');
  f.player.setIsPlaying(false);f.render();assert.equal(f.requests[1].signal.aborted,true);assert.equal(f.player.isPlaying,false);f.player.handleSeek(91);pending.resolve({songId:'1',playbackUrl:'/api/player/stream?id=1&mode=proxy&request=late'});await flush();assert.ok(!f.audio.src.includes('request=late'));f.api.resolve=async(id,n)=>({songId:id,playbackUrl:`/api/player/stream?id=${id}&mode=proxy&request=${n}`});f.player.setIsPlaying(true);await flush();f.render();f.audio.ready();f.render();assert.equal(f.audio.currentTime,91);assert.equal(f.player.isPlaying,true);assert.equal(f.player.bufferState.message,'');
  f.audio.ended=true;f.audio.dispatchEvent(new Event('ended'));await flush();f.render();f.audio.ready();f.render();assert.equal(f.player.currentSong.id,'2');assert.equal(f.player.isPlaying,true);assert.equal(f.requests.at(-1).id,'2');const before=f.requests.length;f.player.togglePlayMode();f.render();f.player.togglePlayMode();f.render();f.audio.ended=true;f.audio.dispatchEvent(new Event('ended'));await flush();f.render();f.audio.ready();f.render();assert.equal(f.player.currentSong.id,'2');assert.equal(f.requests.length,before+1);assert.equal(f.audio.currentTime,0);
 }finally{f.dispose();}
});

test('main hook records valid progress once across retry, retains lyric prefetch, clears account resources',async()=>{
 const f=runner();try{
  await f.player.handlePlaySong(song(3),[song(3),song(4)]);await flush();f.render();f.bridge();f.audio.ready();f.render();for(let i=0;i<31;i++){f.advance(1000);f.audio.currentTime++;f.audio.dispatchEvent(new Event('timeupdate'));}await flush();assert.equal(f.posts.length,1);f.audio.error={code:2};f.audio.dispatchEvent(new Event('error'));assert.equal(f.requests.length,2);await flush();f.render();f.audio.ready();f.render();assert.equal(f.audio.currentTime,31);for(let i=0;i<35;i++){f.advance(1000);f.audio.currentTime++;f.audio.dispatchEvent(new Event('timeupdate'));}await flush();assert.equal(f.posts.length,1);f.player.handleSeek(201);f.audio.dispatchEvent(new Event('timeupdate'));f.audio.dispatchEvent(new Event('timeupdate'));assert.deepEqual(f.lyrics,['4']);f.api.generation++;window.dispatchEvent(new Event('profile:session-context-changed'));f.render();assert.equal(f.player.currentSong,null);assert.equal(f.audio.src,'');assert.equal(f.player.isPlaying,false);assert.equal(f.player.currentTime,0);
 }finally{f.dispose();}
});

test('synchronous permanent error on resume keeps UI stopped and preserves actionable Chinese failure',async()=>{
 const f=runner();try{
  await f.player.handlePlaySong(song(5));await flush();f.render();f.bridge();f.audio.ready();f.player.setIsPlaying(false);f.render();f.audio.error={code:4};f.audio.dispatchEvent(new Event('error'));assert.equal(f.requests.length,1);f.player.setIsPlaying(true);f.render();assert.equal(f.player.isPlaying,false);assert.equal(f.player.bufferState.phase,'failed');assert.match(f.player.bufferState.message,/无法播放此歌曲/);assert.equal(f.requests.length,1);
 }finally{f.dispose();}
});
