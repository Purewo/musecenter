import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
const root=path.resolve(import.meta.dirname,'..');
const flush=async()=>{for(let i=0;i<40;i++)await Promise.resolve();};
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};};
function load(file,mocks,globals={}) {
 const name=path.join(root,file),result=ts.transpileModule(fs.readFileSync(name,'utf8'),{fileName:name,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 assert.equal(result.diagnostics.filter(d=>d.category===1).length,0,file);
 const module={exports:{}};
 vm.runInNewContext(result.outputText,{module,exports:module.exports,require:id=>{if(!(id in mocks))throw Error('unexpected '+id);return mocks[id]},AbortController,DOMException,URL,Blob,Uint8Array,Map,Set,console:{log(){},error(){},warn(){}},setTimeout(){},...globals});
 return module.exports;
}
function fixture(kind,{picker=false}={}) {
 let session={status:'ready',generation:1},cursor=0,effects=[],slots=[],cleanups=[],result;
 const calls=[],choices=[],saves=[];let saved=0;
 const react={useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v}]},useRef(initial){const i=cursor++;return slots[i]??=( {current:initial})},useCallback:fn=>fn,useEffect(fn,deps){const i=cursor++;if(JSON.stringify(slots[i])!==JSON.stringify(deps)){slots[i]=deps;effects.push(()=>{cleanups[i]?.();cleanups[i]=fn()})}}};
 const sessionApi={getSnapshot:()=>session,isCurrent:s=>session.status==='ready'&&s.generation===session.generation};
 const request=(...args)=>{const d=deferred();calls.push({...d,args});return d.promise};
 const mocks={'../utils/downloadFilename':load('utils/downloadFilename.ts',{}),'../utils/uploadOutcome':load('utils/uploadOutcome.ts',{}),'react':react,'../utils/accountSession':{accountSession:sessionApi},'./useAccountSession':{useAccountSession:()=>session},'../utils/formatters':{formatSize:String},'../utils/apiClient':{apiClient:{uploadSongAudio:request},getBackendBaseUrl:()=> 'https://app.example/api',TOKEN_KEY:'token'},'../utils/webdav':{getConfig:()=>({baseUrl:'https://app.example/'}),getAuthHeaders:()=>[],uploadFileToWebDav:request},'./useConfirmedDownloads':{useConfirmedDownloads:()=>({records:[],reportError(){},clear(){},remove(){}})},'../utils/downloadLedger':{supportsConfirmedSave:()=>picker,DownloadLedgerError:class extends Error{},saveConfirmedDownload:async(...args)=>{const d=deferred();saves.push(d);await d.promise;if(args[5]())saved++;}}};
 const hook=load(`hooks/use${kind}.ts`,mocks,{fetch:request,location:{origin:'https://app.example'},localStorage:{getItem:()=>null},window:{showSaveFilePicker(){const d=deferred();choices.push(d);return d.promise},URL:{createObjectURL:()=> 'blob:fake',revokeObjectURL(){}}},document:{createElement:()=>({style:{},click(){},remove(){}}),body:{appendChild(){}}}})[`use${kind}`];
 function render(){cursor=0;result=hook();const run=effects;effects=[];run.forEach(fn=>fn());cursor=0;result=hook();return result;}
 return {render,calls,choices,saves,get saved(){return saved},switch(){session={status:'ready',generation:session.generation+1}},dispose(){cleanups.forEach(fn=>fn?.())}};
}
const song={id:'s',title:'Title',artist:'Artist',url:'https://app.example/audio.mp3'};
const file={name:'a.mp3',size:3};
const body=()=>({ok:true,status:200,headers:{get:()=>null},body:{getReader(){let done=false;return {async read(){if(done)return {done:true};done=true;return {done:false,value:new Uint8Array([1,2,3])}},async cancel(){}}}}});
test('counts only observable active tasks and distinguishes preparation/confirmation; IDs deduplicated',()=>{
 const {getTransferActivity}=load('utils/transferActivity.ts',{});
 const d=['downloading','paused','error','unverified','completed'].map((status,i)=>({id:String(i),status}));
 d.push({id:'choose',status:'downloading',phase:'selecting_save'},{id:'save',status:'downloading',phase:'saving'},d[0]);
 const a=getTransferActivity(d,[{id:'u',status:'uploading'},{id:'v',status:'uploading',phase:'awaiting_confirmation'},{id:'c',status:'completed'},{id:'e',status:'error'}]);
 assert.equal(a.activeCount,5);assert.equal(a.transferringCount,2);assert.equal(a.download.selectingSave,1);assert.equal(a.download.saving,1);assert.equal(a.upload.awaitingConfirmation,1);
});
test('same-tick download clicks, repeated resume, pause and remove keep one request and task',async()=>{
 const f=fixture('Downloads');let h=f.render();h.handleStartDownload(song);h.handleStartDownload(song);h=f.render();assert.equal(h.downloadQueue.length,1);assert.equal(f.calls.length,1);
 h.handleDownloadAction.pause('s');assert.equal(f.calls[0].args[1].signal.aborted,true);h=f.render();assert.equal(h.downloadQueue[0].status,'paused');h.handleDownloadAction.resume('s');h.handleDownloadAction.resume('s');assert.equal(f.calls.length,2);
 h=f.render();h.handleDownloadAction.remove('s');f.calls[0].resolve(body());f.calls[1].resolve(body());await flush();assert.equal(f.render().downloadQueue.length,0);f.dispose();
});
test('save picker cancellation, superseded picker and actual save phase do not imply completion',async()=>{
 const f=fixture('Downloads',{picker:true});let h=f.render();h.handleStartDownload(song);assert.equal(f.render().downloadQueue[0].phase,'selecting_save');assert.equal(f.calls.length,0);
 f.choices[0].reject(new DOMException('cancel','AbortError'));await flush();h=f.render();assert.equal(h.downloadQueue[0].status,'error');h.handleStartDownload(song);h=f.render();h.handleDownloadAction.remove('s');h=f.render();h.handleStartDownload(song);
 f.choices[1].resolve({name:'old'});await flush();assert.equal(f.calls.length,0);f.choices[2].resolve({name:'new'});await flush();assert.equal(f.calls.length,1);
 f.calls[0].resolve(body());await flush();assert.equal(f.render().downloadQueue[0].phase,'saving');assert.equal(f.saved,0);f.saves[0].resolve();await flush();assert.equal(f.saved,1);assert.equal(f.render().downloadQueue.length,0);f.dispose();
});
test('browser handoff and fallback are unverified, excluded from ongoing activity',async()=>{
 for(const fail of [false,true]){const f=fixture('Downloads');f.render().handleStartDownload(song);fail?f.calls[0].reject(Error('network')):f.calls[0].resolve(body());await flush();assert.equal(f.render().downloadQueue[0].status,'unverified');f.dispose();}
});
test('download session change and unmount abort requests; late results never reappear',async()=>{
 const f=fixture('Downloads');f.render().handleStartDownload(song);f.switch();assert.equal(f.render().downloadQueue.length,0);assert.ok(f.calls[0].args[1].signal.aborted);f.calls[0].resolve(body());await flush();assert.equal(f.render().downloadQueue.length,0);f.render().handleStartDownload(song);f.dispose();assert.ok(f.calls[1].args[1].signal.aborted);
});
test('parallel uploads get unique IDs; sent bytes wait for remote acknowledgement; failure/remove settle separately',async()=>{
 const f=fixture('Uploads');let done=0,h=f.render();h.startUpload(file,'backend','disk','1','/',()=>done++);h.startUpload(file,'backend','disk','1');h=f.render();assert.equal(new Set(h.uploadQueue.map(i=>i.id)).size,2);
 f.calls[0].args[3]({lengthComputable:true,loaded:3,total:3});h=f.render();assert.equal(h.uploadQueue.find(i=>i.id.endsWith('-1-0')).phase,'awaiting_confirmation');assert.equal(h.uploadQueue.find(i=>i.id.endsWith('-1-0')).progress,95);assert.equal(done,0);
 f.calls[0].resolve({});f.calls[1].reject(Error('remote rejected'));await flush();h=f.render();assert.equal(h.uploadQueue.filter(i=>i.status==='completed').length,1);assert.equal(h.uploadQueue.filter(i=>i.status==='error').length,1);assert.equal(done,1);
 h.startUpload(file,'webdav','disk');h=f.render();h.removeUpload(h.uploadQueue[0].id);assert.ok(f.calls[2].args[2].aborted);f.calls[2].resolve();await flush();assert.equal(f.render().uploadQueue.length,2);f.dispose();
});
test('upload session switch suppresses stale progress, result and callback; unmount aborts',async()=>{
 const f=fixture('Uploads');let done=0;f.render().startUpload(file,'backend','disk','1','/',()=>done++);f.switch();assert.equal(f.render().uploadQueue.length,0);assert.ok(f.calls[0].args[4].aborted);f.calls[0].args[3]({lengthComputable:true,loaded:3,total:3});f.calls[0].resolve({});await flush();assert.equal(done,0);assert.equal(f.render().uploadQueue.length,0);f.render().startUpload(file,'backend','disk','1');f.dispose();assert.ok(f.calls[1].args[4].aborted);
});

test('existing upload adapters abort XHR and do not accept late acknowledgement',async()=>{
 for(const adapter of ['webdav','backend']) {
  const instances=[];
  class XHR { upload={addEventListener(){}};status=200;responseText='{"code":20000,"data":{}}';open(){}setRequestHeader(){}send(){this.sent=true}abort(){this.aborted=true;this.onabort?.();this.onloadend?.()}constructor(){instances.push(this)} }
  const mocks=new Proxy({}, {has:()=>true,get:(_,id)=>id==='./uploadOutcome'?load('utils/uploadOutcome.ts',{}):id==='./playbackTransportPreference'?{getPlaybackTransportMode:()=> 'proxy'}:{}});
  const mod=load(adapter==='webdav'?'utils/webdav.ts':'utils/apiClient.ts',mocks,{XMLHttpRequest:XHR,localStorage:{getItem:()=>null},FormData:class{append(){}},window:{addEventListener(){},dispatchEvent(){},location:{origin:'https://app.example'}},location:{origin:'https://app.example'},btoa:()=>''});
  const run=(signal)=>adapter==='webdav'?mod.uploadFileToWebDav(file,()=>{},signal):mod.apiClient.uploadSongAudio(file,'1','/',()=>{},signal);
  const c=new AbortController(),promise=run(c.signal);assert.ok(instances[0].sent);c.abort();await assert.rejects(promise,{name:'AbortError'});assert.ok(instances[0].aborted);instances[0].onload?.();
  const stopped=new AbortController();stopped.abort();await assert.rejects(run(stopped.signal),{name:'AbortError'});assert.ok(!instances[1].sent);
 }
});
test('directly changed TypeScript and App wiring parse without diagnostics',()=>{
 for(const file of ['types.ts','App.tsx','contexts/TransferActivityContext.tsx']) {
  const result=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{fileName:file,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}});
  assert.equal(result.diagnostics.filter(d=>d.category===1).length,0,file);
 }
 const app=fs.readFileSync(path.join(root,'App.tsx'),'utf8');assert.equal((app.match(/<TransferActivityContext.Provider/g)||[]).length,2);
});
