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
 const react={useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v}]},useRef(initial){const i=cursor++;return slots[i]??=( {current:initial})},useCallback(fn,deps){const i=cursor++;if(!slots[i] || JSON.stringify(slots[i].deps)!==JSON.stringify(deps))slots[i]={fn,deps};return slots[i].fn},useEffect(fn,deps){const i=cursor++;if(JSON.stringify(slots[i])!==JSON.stringify(deps)){slots[i]=deps;effects.push(()=>{cleanups[i]?.();cleanups[i]=fn()})}}};
 const sessionApi={getSnapshot:()=>session,isCurrent:s=>session.status==='ready'&&s.generation===session.generation};
 const request=(...args)=>{const d=deferred();calls.push({...d,args});return d.promise};
 const outcome=load('utils/uploadOutcome.ts',{});
 const mocks={'../utils/downloadFilename':load('utils/downloadFilename.ts',{}),'../utils/uploadOutcome':outcome,'react':react,'../utils/accountSession':{accountSession:sessionApi},'./useAccountSession':{useAccountSession:()=>session},'../utils/formatters':{formatSize:String},'../utils/apiClient':{apiClient:{uploadSongAudio:request,getUploadHistory:request},getBackendBaseUrl:()=> 'https://app.example/api',TOKEN_KEY:'token'},'../utils/webdav':{getConfig:()=>({baseUrl:'https://app.example/'}),getAuthHeaders:()=>[],uploadFileToWebDav:request},'./useConfirmedDownloads':{useConfirmedDownloads:()=>({records:[],reportError(){},clear(){},remove(){}})},'../utils/downloadLedger':{supportsConfirmedSave:()=>picker,DownloadLedgerError:class extends Error{},saveConfirmedDownload:async(...args)=>{const d=deferred();saves.push(d);await d.promise;if(args[5]())saved++;}}};
 const hook=load(`hooks/use${kind}.ts`,mocks,{fetch:request,location:{origin:'https://app.example'},localStorage:{getItem:()=>null},window:{showSaveFilePicker(){const d=deferred();choices.push(d);return d.promise},URL:{createObjectURL:()=> 'blob:fake',revokeObjectURL(){}}},document:{createElement:()=>({style:{},click(){},remove(){}}),body:{appendChild(){}}}})[`use${kind}`];
 function render(){cursor=0;result=hook();const run=effects;effects=[];run.forEach(fn=>fn());cursor=0;result=hook();return result;}
 return {render,calls,choices,saves,outcome,get saved(){return saved},switch(){session={status:'ready',generation:session.generation+1}},dispose(){cleanups.forEach(fn=>fn?.())}};
}

const file={name:'same.mp3',size:3};
test('confirmed success, genuine failure and reupload remain distinct; mixed settles independently',async()=>{
 const f=fixture('Uploads');let h=f.render();let completed=0;
 const batch=h.startUpload([file,file],'backend','source','s','/',()=>completed++);
 f.calls[0].resolve({id:7});await flush();h=f.render();assert.equal(h.uploadQueue[0].status,'completed');assert.equal(h.uploadQueue[0].error,undefined);assert.equal(h.uploadQueue[0].sourceId,'s');
 f.calls[1].reject(new f.outcome.UploadOutcomeError('write failed','failed'));await batch;h=f.render();assert.equal(h.uploadQueue[1].outcome,'failed');assert.equal(completed,0);
 const again=h.startUpload(file,'backend','source','s');f.calls[2].resolve({id:8});await again;h=f.render();assert.equal(h.uploadQueue.length,3);assert.equal(h.uploadQueue[2].status,'error');assert.equal(new Set(h.uploadQueue.map(x=>x.id)).size,3);f.dispose();
});
test('response loss is unconfirmed and callback refresh error cannot roll back confirmed success',async()=>{
 const f=fixture('Uploads');let h=f.render();const a=h.startUpload(file,'backend','source','s');f.calls[0].reject(new f.outcome.UploadOutcomeError('lost','unconfirmed'));await a;assert.equal(f.render().uploadQueue[0].outcome,'unconfirmed');
 const b=f.render().startUpload(file,'backend','source','s','/',()=>{throw Error('refresh')});f.calls[1].resolve({id:9});await b;assert.equal(f.render().uploadQueue[0].status,'completed');f.dispose();
});
test('late upload from prior account cannot publish or refresh',async()=>{
 const f=fixture('Uploads');let done=0;const a=f.render().startUpload(file,'backend','source','s','/',()=>done++);f.switch();f.render();f.calls[0].resolve({id:1});await a;assert.equal(f.render().uploadQueue.length,0);assert.equal(done,0);f.dispose();
});
test('history refresh retains last result on failure; latest request wins; account switch hides old data',async()=>{
 const f=fixture('UploadHistory');f.render();f.calls[0].resolve({items:[{id:'initial'}],total:1});await flush();let h=f.render();assert.equal(h.history[0].id,'initial');
 const a=h.fetchHistory();const b=h.fetchHistory();f.calls[2].resolve({items:[{id:'new'}],total:1});await b;f.calls[1].resolve({items:[{id:'old'}],total:2});await a;h=f.render();assert.equal(h.history[0].id,'new');
 const c=h.fetchHistory();f.calls[3].reject(Error('offline'));await c;h=f.render();assert.equal(h.history[0].id,'new');assert.ok(h.error);assert.equal(h.loading,false);
 const late=h.fetchHistory();f.switch();h=f.render();assert.equal(h.history.length,0);f.calls[4].resolve({items:[{id:'private'}],total:1});await late;assert.equal(f.render().history.length,0);f.dispose();
});
test('XHR client preserves strict business codes and distinguishes lost JSON/network from rejected writes',async()=>{
 const outcome=load('utils/uploadOutcome.ts',{});const instances=[];
 class XHR {upload={addEventListener(){}};status=200;responseText='';open(){}setRequestHeader(){}send(){}constructor(){instances.push(this)}}
 const mocks=new Proxy({}, {has:()=>true,get:(_,id)=>id==='./uploadOutcome'?outcome:id==='./playbackTransportPreference'?{getPlaybackTransportMode:()=> 'proxy'}:{}});
 const {apiClient}=load('utils/apiClient.ts',mocks,{XMLHttpRequest:XHR,localStorage:{getItem:()=>null},FormData:class{append(){}},window:{addEventListener(){},dispatchEvent(){}}});
 const run=async(status,body,expected)=>{const p=apiClient.uploadSongAudio(file,'s');const x=instances.at(-1);x.status=status;x.responseText=body;x.onload();if(expected)await assert.rejects(p,e=>e.outcome===expected);else assert.equal((await p).id,1)};
 await run(200,'{"code":20000,"data":{"id":1}}');await run(400,'{"code":50001,"message":"write failed"}','failed');await run(200,'{"code":50001}','failed');await run(200,'not json','unconfirmed');await run(200,'null','unconfirmed');await run(200,'{"code":"20000"}','unconfirmed');await run(500,'{"code":20000,"data":{}}','unconfirmed');
 const p=apiClient.uploadSongAudio(file,'s');instances.at(-1).onerror();await assert.rejects(p,e=>e.outcome==='unconfirmed');
});
test('changed UI and hook files parse without syntax diagnostics',()=>{
 for(const file of ['components/LocalDownloads.tsx','hooks/useUploads.ts','hooks/useUploadHistory.ts','utils/apiClient.ts','utils/uploadOutcome.ts','types.ts']) {
 const result=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{fileName:file,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}});assert.equal(result.diagnostics.filter(d=>d.category===1).length,0,file);
 }
});
