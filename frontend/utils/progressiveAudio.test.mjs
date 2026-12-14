import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('./progressiveAudio.ts',import.meta.url),'utf8');
const {progressiveAudio}=await import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText).toString('base64'));
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
function rig(budget=12,ahead=30){
 const original={MediaSource:globalThis.MediaSource,create:URL.createObjectURL,revoke:URL.revokeObjectURL};
 let media,removed=0,revoked=0,appended=0;
 class Source extends EventTarget{
  updating=false;start=0;end=0;
  get buffered(){const self=this;return {length:self.end>self.start?1:0,start:()=>self.start,end:()=>self.end};}
  appendBuffer(bytes){this.updating=true;appended+=bytes.length;queueMicrotask(()=>{this.end+=1;this.updating=false;this.dispatchEvent(new Event('updateend'));});}
  remove(start,end){this.updating=true;removed++;queueMicrotask(()=>{this.start=Math.min(end,this.end);this.updating=false;this.dispatchEvent(new Event('updateend'));});}
  abort(){this.updating=false;}
 }
 class Media extends EventTarget{
  static isTypeSupported(type){return type==='audio/mpeg';}
  readyState='closed';source=new Source();
  constructor(){super();media=this;}
  addSourceBuffer(){return this.source;}
  removeSourceBuffer(){removed++;}
  endOfStream(){this.readyState='ended';}
 }
 globalThis.MediaSource=Media;URL.createObjectURL=()=> 'blob:fixture';URL.revokeObjectURL=()=>revoked++;
 const audio=new EventTarget();audio.currentTime=0;
 const controller=new AbortController();const pipeline=progressiveAudio('audio/mpeg',controller.signal,{audio,maxBytes:budget,aheadSeconds:ahead});
 media.readyState='open';media.dispatchEvent(new Event('sourceopen'));
 const move=async(time)=>{audio.currentTime=time;audio.dispatchEvent(new Event('timeupdate'));await flush();};
 return {pipeline,audio,controller,move,get removed(){return removed;},get appended(){return appended;},get revoked(){return revoked;},restore(){pipeline.dispose();globalThis.MediaSource=original.MediaSource;URL.createObjectURL=original.create;URL.revokeObjectURL=original.revoke;}};
}
test('coded byte cap blocks append until played data removed, then continues beyond total budget',async()=>{
 const f=rig();try{
  for(let i=0;i<3;i++)await f.pipeline.append(new Uint8Array(4));
  assert.equal(f.pipeline.retainedBytes(),12);
  let done=false;const waiting=f.pipeline.append(new Uint8Array(4)).then(()=>done=true);await flush();assert.equal(done,false);
  await f.move(3);await waiting;assert.equal(done,true);assert.ok(f.removed>0);assert.ok(f.pipeline.retainedBytes()<=12);
  for(let i=0;i<30;i++){await f.move(i+4);await f.pipeline.append(new Uint8Array(4));assert.ok(f.pipeline.retainedBytes()<=12);}
  assert.equal(f.appended,136);f.pipeline.dispose();assert.equal(f.pipeline.retainedBytes(),0);assert.equal(f.revoked,1);
 }finally{f.restore();}
});
test('time window applies read backpressure independently of byte cap',async()=>{
 const f=rig(100,2);try{await f.pipeline.append(new Uint8Array(4));await f.pipeline.append(new Uint8Array(4));let done=false;const waiting=f.pipeline.append(new Uint8Array(4)).then(()=>done=true);await flush();assert.equal(done,false);await f.move(1);await waiting;assert.equal(done,true);}finally{f.restore();}
});
test('abort/dispose cancels deliberate wait and releases URL, listeners and ledger',async()=>{
 const f=rig(4);try{await f.pipeline.append(new Uint8Array(4));const waiting=f.pipeline.append(new Uint8Array(4));await flush();f.controller.abort();await assert.rejects(waiting,{name:'AbortError'});assert.equal(f.pipeline.retainedBytes(),0);assert.equal(f.revoked,1);await f.move(2);assert.equal(f.revoked,1);}finally{f.restore();}
});
test('EOF partial window remains seekable and trims on progress without disposal',async()=>{
 const f=rig();try{await f.pipeline.append(new Uint8Array(4));await f.pipeline.append(new Uint8Array(4));assert.equal(f.pipeline.contains(1),true);assert.equal(f.pipeline.contains(9),false);f.pipeline.finish();await f.move(3);assert.equal(f.pipeline.retainedBytes(),0);assert.equal(f.revoked,0);}finally{f.restore();}
});
test('unsupported MIME and missing MSE select native strategy',()=>{
 const original=globalThis.MediaSource;try{delete globalThis.MediaSource;assert.equal(progressiveAudio('audio/flac',new AbortController().signal,{audio:{},maxBytes:64}),null);}finally{globalThis.MediaSource=original;}
 const f=rig();try{assert.equal(progressiveAudio('audio/unsupported',f.controller.signal,{audio:f.audio,maxBytes:64}),null);}finally{f.restore();}
});

test('production buffer and rolling MSE together consume 96MiB with a 6MiB injected budget',async()=>{
 const {createPlaybackBuffer}=await import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(await readFile(new URL('./playbackBuffer.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText).toString('base64'));
 const chunk=1024*1024,total=96*chunk,f=rig(2*chunk);let read=0,blobs=0,loads=0,requests=0;
 Object.assign(f.audio,{src:'',duration:Infinity,paused:true,ended:false,seeking:false,load(){loads++;if(this.src)queueMicrotask(()=>this.dispatchEvent(new Event('loadedmetadata')));},removeAttribute(){this.src='';},pause(){this.paused=true;},async play(){this.paused=false;}});
 const player=createPlaybackBuffer(f.audio,{cap:6*chunk,descriptor:async()=>({songId:'1',completeUrl:'https://fixture.example/complete',playbackUrl:'https://fixture.example/stream',maxCacheBytes:64*chunk}),fetch:async()=>{requests++;return new Response(new ReadableStream({type:'bytes',pull(c){if(read===total){c.close();c.byobRequest?.respond(0);}else{read+=chunk;c.enqueue(new Uint8Array(chunk));}}},{highWaterMark:0}),{headers:{'Content-Length':String(total),'Content-Type':'audio/mpeg'}});},progressive:()=>f.pipeline,blob(){blobs++;return 'blob:unexpected';},revoke(){},scope:()=> 'fixture',now:()=>0,timer:(fn,ms)=>setTimeout(fn,ms),clear:id=>clearTimeout(id)});
 try{player.select('1');await flush();for(let i=0;i<220&&f.appended<total;i++){await f.move(i/2);assert.ok(f.pipeline.retainedBytes()<=2*chunk);assert.notEqual(player.getSnapshot().phase,'retrying');}await flush();assert.equal(f.appended,total);assert.equal(requests,1);assert.equal(blobs,0);assert.equal(loads,2);assert.equal(f.audio.src,'blob:fixture');assert.equal(player.getSnapshot().cache,'partial');assert.ok(f.removed>0);}finally{player.dispose();f.restore();}
});
