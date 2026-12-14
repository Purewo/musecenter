import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const flush = async () => { for (let i=0;i<40;i++) await Promise.resolve(); };
function fixture(stored = null, broken = false) {
  const events = new Map(), timers = new Map(), calls = [], cache = new Map(); let serial=0;
  const storage = { getItem: key => { if(broken) throw Error('denied'); return key.includes('playback_transport') ? stored : null; }, setItem: (key,value) => { if(broken) throw Error('denied'); stored=value; } };
  const window = { addEventListener: (key,fn)=>events.set(key,fn), removeEventListener: key=>events.delete(key) };
  let resolver = async (id,signal,mode) => ({songId:id,requestedMode:mode,actualMode:null,fallbackMode:'proxy',playbackUrl:`/api/player/stream?id=${id}&mode=${mode}&request=${calls.length}`});
  const api = { TOKEN_KEY:'token',getBackendBaseUrl:()=>'/api',resolveFileUrl:v=>'https://app.example'+v, apiClient:{getPlaybackTransport:(...a)=>{calls.push(a);return resolver(...a);}} };
  function load(relative) {
    const filename=path.resolve(root,relative);if(cache.has(filename))return cache.get(filename);
    const output=ts.transpileModule(fs.readFileSync(filename,'utf8'),{fileName:filename,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
    assert.equal(output.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
    const module={exports:{}};cache.set(filename,module.exports);
    vm.runInNewContext(output.outputText,{module,exports:module.exports,require:id=>id==='./apiClient'?api:id==='./accountSession'?{accountSession:{getSnapshot:()=>({generation:1})}}:load(path.relative(root,path.resolve(path.dirname(filename),id+'.ts'))),localStorage:storage,window,URL,AbortController,DOMException,performance:{now:()=>0},setTimeout:(fn,ms)=>{timers.set(++serial,{fn,ms});return serial;},clearTimeout:id=>timers.delete(id)},{filename});
    return module.exports;
  }
  const preference=load('utils/playbackTransportPreference.ts');
  return {preference,load,calls,timers,events,storage,setResolver:fn=>resolver=fn,storageEvent:value=>events.get('storage')?.({key:preference.PLAYBACK_TRANSPORT_KEY,newValue:value,storageArea:storage})};
}
class Audio extends EventTarget {
  src='';currentSrc='';currentTime=17;duration=100;readyState=3;paused=false;ended=false;seeking=false;error=null;loads=0;pauses=0;
  buffered={length:0};load(){this.loads++;this.currentSrc=this.src;}pause(){this.pauses++;this.paused=true;}removeAttribute(){this.src='';}async play(){this.paused=false;}
}
test('missing, invalid and inaccessible storage keep proxy; explicit session preference survives failed save',()=>{
  for(const value of [null,'bad','false','proxy'])assert.equal(fixture(value).preference.getPlaybackTransportMode(),'proxy');
  assert.equal(fixture('redirect').preference.getPlaybackTransportMode(),'redirect');
  const f=fixture(null,true),p=f.preference;assert.equal(p.getPlaybackTransportMode(),'proxy');
  assert.equal(p.setPlaybackTransportMode('redirect').saved,false);assert.equal(p.getPlaybackTransportMode(),'redirect');
});
test('write, subscribe and other-tab change synchronize without auth scope changes',()=>{
  const f=fixture(),p=f.preference;let updates=0;const off=p.subscribePlaybackTransportMode(()=>updates++);
  const scope=f.load('utils/libraryPlaybackBuffer.ts').playbackScope();
  assert.equal(p.setPlaybackTransportMode('redirect').saved,true);assert.equal(updates,1);
  f.storageEvent('proxy');assert.equal(p.getPlaybackTransportMode(),'proxy');assert.equal(updates,2);
  assert.equal(f.load('utils/libraryPlaybackBuffer.ts').playbackScope(),scope);off();assert.equal(f.events.size,0);
});
test('installed audio is untouched on toggle; next selection and retry use fresh mode and URL',async()=>{
  const f=fixture(),p=f.preference,a=new Audio(),c=f.load('utils/libraryPlaybackBuffer.ts').libraryPlaybackBuffer(a);
  const off=p.subscribePlaybackTransportMode(()=>c.refreshPendingResolution());
  c.select('1');await flush();const before=[a.src,a.loads,a.pauses,a.currentTime];
  p.setPlaybackTransportMode('redirect');assert.deepEqual([a.src,a.loads,a.pauses,a.currentTime],before);
  assert.equal(f.calls.length,1);a.error={code:2};c.error();await flush();assert.equal(f.calls.at(-1)[2],'redirect');assert.match(a.src,/mode=redirect/);
  c.select('2');await flush();assert.equal(f.calls.at(-1)[0],'2');assert.equal(f.calls.at(-1)[2],'redirect');
  assert.equal(c.getSnapshot().cache,'none');off();c.dispose();assert.equal(f.timers.size,0);
});
test('old pending descriptor is aborted and late result never installs over new mode',async()=>{
  const f=fixture(),p=f.preference,a=new Audio();let old;
  f.setResolver((id,signal,mode)=>mode==='proxy'?new Promise(r=>old=r):Promise.resolve({songId:id,requestedMode:mode,playbackUrl:`/api/player/stream?id=${id}&mode=${mode}`}));
  const c=f.load('utils/libraryPlaybackBuffer.ts').libraryPlaybackBuffer(a),off=p.subscribePlaybackTransportMode(()=>c.refreshPendingResolution());
  c.select('1');p.setPlaybackTransportMode('redirect');assert.equal(f.calls[0][1].aborted,true);await flush();
  const before=[a.src,a.loads];old({songId:'1',requestedMode:'proxy',playbackUrl:'/api/player/stream?id=1&mode=proxy'});await flush();
  assert.deepEqual([a.src,a.loads],before);assert.match(a.src,/mode=redirect/);off();c.dispose();
});
test('contract mismatches fail, while legacy proxy response and non-library playback stay compatible',async()=>{
  for(const response of [{requestedMode:'proxy',playbackUrl:'/api/player/stream?id=1&mode=redirect'},{requestedMode:'redirect',playbackUrl:'/api/player/stream?id=1&mode=proxy'},{requestedMode:'redirect',playbackUrl:'https://unsafe.example/audio'},{requestedMode:'redirect',playbackUrl:'/api/player/stream?id=1&mode=redirect&complete=1'}]) {
    const f=fixture('redirect');f.setResolver(async()=>({songId:'1',...response}));const a=new Audio(),c=f.load('utils/libraryPlaybackBuffer.ts').libraryPlaybackBuffer(a);c.select('1');await flush();assert.equal(c.getSnapshot().phase,'failed');assert.equal(a.src,'');c.dispose();
  }
  const f=fixture();f.setResolver(async()=>({songId:'1',playbackUrl:'/api/player/stream?id=1&mode=proxy'}));const a=new Audio(),c=f.load('utils/libraryPlaybackBuffer.ts').libraryPlaybackBuffer(a);c.select('1');await flush();assert.match(a.src,/mode=proxy/);c.dispose();
  const legacy=f.load('utils/libraryPlaybackBuffer.ts').libraryPlaybackBuffer(a,'https://legacy.example/music');legacy.select('legacy');await flush();assert.equal(a.src,'https://legacy.example/music');assert.equal(f.calls.length,1);legacy.dispose();
});
test('changed App and hooks parse; preload identity contains mode without resetting shuffle selection',()=>{
  for(const file of ['App.tsx','hooks/usePlayer.ts','hooks/useAppOverlays.ts','hooks/usePlaybackTransportMode.ts','contexts/SettingsNavigationContext.ts','utils/apiClient.ts','utils/playbackBuffer.ts']){
    const s=fs.readFileSync(path.join(root,file),'utf8');const out=ts.transpileModule(s,{fileName:file,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}});assert.equal(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0,file);
  }
  const s=fs.readFileSync(path.join(root,'hooks/usePlayer.ts'),'utf8');assert.match(s,/JSON.stringify\(\[nextSong.id, getPlaybackTransportMode\(\)/);
  const change=s.split('subscribePlaybackTransportMode(() => {')[1].split('}), []);')[0];assert.match(change,/nextSongUrlRef.current = null/);assert.doesNotMatch(change,/cleanupAudio|dispose|nextSelection.clear|setCurrentSong/);
});
