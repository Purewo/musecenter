import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {createInterface} from 'node:readline';import {writeFile} from 'node:fs/promises';import {Server} from 'node:net';import {createServer} from 'vite';
const listen=Server.prototype.listen;Server.prototype.listen=()=>{throw Error('listen forbidden');};
const loader=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,entries:[]}});
const child=spawn(process.env.SHARE_PYTHON,['utils/__tests__/share_api_fixture.py'],{env:{...process.env,...JSON.parse(process.env.SHARE_PY_ENV)},stdio:['pipe','pipe','pipe']});
let stderr='';child.stderr.on('data',x=>stderr+=x);const pending=[];let readyResolve,readyReject;
const ready=new Promise((r,j)=>{readyResolve=r;readyReject=j;});createInterface({input:child.stdout}).on('line',line=>{const x=JSON.parse(line);if(x.ready)readyResolve(x);else pending.shift()?.resolve(x);});
const exit=new Promise(r=>child.once('exit',code=>{readyReject(Error(stderr));pending.splice(0).forEach(x=>x.reject(Error(stderr)));r(code);}));
const exchange=x=>new Promise((resolve,reject)=>{pending.push({resolve,reject});child.stdin.write(JSON.stringify(x)+'\n');});
const watchdog=setTimeout(()=>child.kill(),30000), nativeCreate=URL.createObjectURL,nativeRevoke=URL.revokeObjectURL,nativeFetch=globalThis.fetch;
let player;const sources=new Map(),checks=[],requests=[];
try{
 const fixture=await ready;globalThis.localStorage={getItem:()=>fixture.login};globalThis.window=new EventTarget();
 class SourceBufferDouble extends EventTarget{updating=false;appendBuffer(data){assert.ok(data.byteLength>0);queueMicrotask(()=>this.dispatchEvent(new Event('updateend')));}abort(){}}
 class MediaSourceDouble extends EventTarget{readyState='closed';static isTypeSupported(type){return type==='audio/wav';}addSourceBuffer(){return new SourceBufferDouble();}endOfStream(){this.readyState='ended';}}
 globalThis.MediaSource=MediaSourceDouble;
 URL.createObjectURL=x=>{if(x instanceof MediaSourceDouble){const id='blob:mse-fixture-'+sources.size;sources.set(id,x);return id;}return nativeCreate(x);};URL.revokeObjectURL=x=>{sources.delete(x);nativeRevoke(x);};
 globalThis.fetch=async(input,opt={})=>{
  const url=new URL(input,'https://frontend.example');assert.equal(url.origin,'https://frontend.example');
  const reply=await exchange({path:url.pathname.replace('/prefix','')+url.search,method:opt.method??'GET',headers:Object.fromEntries(new Headers(opt.headers)),body:opt.body});
  const bytes=Buffer.from(reply.body,'base64');requests.push({path:url.pathname,status:reply.status,bytes:bytes.length});
  return new Response(opt.method==='HEAD'?null:bytes,{status:reply.status,headers:reply.headers});
 };
 const {setBackendBaseUrl}=await loader.ssrLoadModule('/utils/apiClient.ts');setBackendBaseUrl('https://frontend.example/prefix/api');
 const {libraryPlaybackBuffer}=await loader.ssrLoadModule('/utils/libraryPlaybackBuffer.ts');
 class AudioDouble extends EventTarget{
  src='';currentTime=0;duration=100;volume=.42;paused=true;ended=false;seeking=false;plays=0;
  load(){const source=sources.get(this.src);queueMicrotask(()=>{if(source){source.readyState='open';source.dispatchEvent(new Event('sourceopen'));}this.dispatchEvent(new Event('loadedmetadata'));});}
  pause(){this.paused=true;}removeAttribute(){this.src='';}async play(){this.paused=false;this.plays++;}
 }
 const audio=new AudioDouble();player=libraryPlaybackBuffer(audio);
 let done;const completed=new Promise(r=>done=r);player.subscribe(()=>{if(player.getSnapshot().cache==='complete')done();});player.select(fixture.songId);await completed;
 assert.equal(player.getSnapshot().cache,'complete');assert.equal(player.getSnapshot().bytes,300);assert.equal(requests.length,2);checks.push('production descriptor + complete fetch uses configured prefix and one media GET');
 const bytes=Buffer.from(await (await nativeFetch(audio.src)).arrayBuffer());assert.equal(bytes.length,300);assert.equal(bytes.subarray(0,4).toString(),'RIFF');checks.push('genuine generated WAV becomes native complete Blob after real MSE-adapter append lifecycle double');
 const count=requests.length;player.seek(55);player.intent(false);globalThis.fetch=async()=>{throw Error('original transport offline');};player.intent(true);await Promise.resolve();assert.equal(requests.length,count);assert.equal(audio.currentTime,55);assert.equal(audio.volume,.42);checks.push('complete Blob resume works after network disabled with original progress and volume');
 const rows=await exchange({control:'rows'});assert.equal(rows.count,0);assert.ok(requests.every(x=>!x.path.includes('play-events')&&!x.path.includes('interactions')));checks.push('prefetch/recovery sends no history event and creates no share grant');
 player.dispose();const report={passed:checks.length,checks,requests,backend_revision:'37ce188001f499fedfdceee2adaf2dbf69926ba9',browser_started:false,listener_started:false,transport:'production TS client/MSE adapter -> stdio -> real Flask WSGI; synthetic WAV/SQLite; MSE/HTMLAudio doubles, no decode assertion'};
 await writeFile(process.env.BUFFER_INTEGRATION_REPORT,JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{player?.dispose();clearTimeout(watchdog);child.stdin.end(JSON.stringify({control:'close'})+'\n');await exit;await loader.close();Server.prototype.listen=listen;URL.createObjectURL=nativeCreate;URL.revokeObjectURL=nativeRevoke;globalThis.fetch=nativeFetch;}
