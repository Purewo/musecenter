import type { PlaybackTransportMode } from './playbackTransportPreference';
import type { ProgressiveAudio, ProgressiveOptions } from './progressiveAudio';
export interface PlaybackTransport { requestedMode?: PlaybackTransportMode; actualMode?: PlaybackTransportMode | null; fallbackMode?: 'proxy'; songId: string; playbackUrl: string; completeUrl: string; maxCacheBytes: number; expiresAt: null; resolution: string }
export interface BufferState { phase:'idle'|'loading'|'streaming'|'cached'|'retrying'|'failed'|'paused'; cache:'none'|'partial'|'complete'|'fallback'; bytes:number; attempt:number; message:string; autoplayBlocked:boolean }
export interface BufferDependencies {
    descriptor(id:string,signal:AbortSignal):Promise<PlaybackTransport>;
    fetch(url:string,signal:AbortSignal):Promise<Response>;
    progressive(type:string,signal:AbortSignal,options:ProgressiveOptions):ProgressiveAudio|null;
    blob(parts:Uint8Array[],type:string):string; revoke(url:string):void;
    scope():string; now():number;
    timer(fn:()=>void,ms:number):ReturnType<typeof setTimeout>; clear(id:ReturnType<typeof setTimeout>):void;
    cap?:number;
}
class TransferError extends Error { constructor(public status:number, message='播放暂不可用'){super(message);} }
export function createPlaybackBuffer(audio: HTMLAudioElement, d:BufferDependencies) {
    const cap=Math.min(d.cap??64*1024*1024,64*1024*1024);
    let state:BufferState={phase:'idle',cache:'none',bytes:0,attempt:0,message:'',autoplayBlocked:false};
    const listeners=new Set<()=>void>();
    let id='', context='', generation=0, intent=false, position=0, attempts=0, lastProgress=d.now(), lastTime=0;
    let request:AbortController|undefined, retry:ReturnType<typeof setTimeout>|undefined;
    let pipeline:ProgressiveAudio|null=null, blob='', metadata:(()=>void)|undefined;
    let interrupted=false, changing=false, nativeUrl='', preferNative=false;
    const emit=(patch:Partial<BufferState>)=>{state={...state,...patch};listeners.forEach(fn=>fn());};
    const valid=(g:number)=>g===generation && context===d.scope() && !!id;
    const removeMetadata=()=>{if(metadata)audio.removeEventListener('loadedmetadata',metadata);metadata=undefined;};
    const invalidate=()=>{++generation;request?.abort();request=undefined;if(retry!==undefined)d.clear(retry);retry=undefined;removeMetadata();pipeline?.dispose();pipeline=null;};
    const safePlay=async(g:number)=>{if(!valid(g)||!intent)return;try{await audio.play();}catch(error){if(valid(g)&&intent){if((error as Error).name==='NotAllowedError')emit({autoplayBlocked:true});else if((error as Error).name!=='AbortError')recover();}}};
    const install=(url:string,g:number)=>{
        if(!valid(g))return;
        removeMetadata();changing=true;
        metadata=()=>{if(!valid(g))return;removeMetadata();changing=false;
            try{audio.currentTime=Number.isFinite(audio.duration)?Math.min(position,Math.max(0,audio.duration-.01)):position;}catch{}
            lastTime=audio.currentTime;lastProgress=d.now();if(intent)void safePlay(g);else audio.pause();};
        audio.addEventListener('loadedmetadata',metadata);audio.preload='auto';audio.src=url;audio.load();
    };
    const fail=(message='播放失败')=>{invalidate();interrupted=true;emit({phase:'failed',cache:blob?'complete':'none',message});};
    const recover=()=>{
        if(!id || !intent || retry!==undefined)return;
        if(context!==d.scope()){clear();return;}
        if(!changing && Number.isFinite(audio.currentTime))position=audio.currentTime;
        if(attempts>=2){fail();return;}
        if(pipeline)preferNative=true;
        invalidate();request=undefined;const g=generation;++attempts;
        emit({phase:'retrying',attempt:attempts,cache:blob?'complete':'none',message:'正在重试'});
        retry=d.timer(()=>{retry=undefined;if(valid(g)&&intent)void run();},attempts===1?1000:3000);
    };
    const run=async()=>{
        invalidate();const g=generation;if(!valid(g)||!intent)return;
        interrupted=false;lastProgress=d.now();
        if(blob){install(blob,g);emit({phase:'cached',cache:'complete',message:''});return;}
        request=new AbortController();const signal=request.signal;
        let timeout:ReturnType<typeof setTimeout>|undefined;
        const activeRequest=request;
        const disarm=()=>{if(timeout!==undefined)d.clear(timeout);timeout=undefined;};
        const arm=()=>{disarm();timeout=d.timer(()=>activeRequest.abort(),15000);};
        let reader:{read():Promise<ReadableStreamReadResult<Uint8Array>>;cancel():Promise<void>;releaseLock():void}|undefined;
        let fallbackUrl='';
        try{
            emit({phase:attempts?'retrying':'loading',cache:'none',bytes:0,message:attempts?'正在重试':'加载中',autoplayBlocked:false});arm();
            const transport=await d.descriptor(id,signal);if(!valid(g))return;if(signal.aborted)throw new TransferError(0);
            fallbackUrl=nativeUrl=transport.playbackUrl;
            if(preferNative){disarm();install(nativeUrl,g);emit({phase:'streaming',cache:'fallback',bytes:0,message:'流式播放'});return;}
            let response=await d.fetch(transport.completeUrl,signal);if(!valid(g)){await response.body?.cancel();return;}
            if(signal.aborted)throw new TransferError(0);
            if([413,422].includes(response.status)){
                await response.body?.cancel();arm();response=await d.fetch(transport.playbackUrl,signal);
                if(!valid(g)){await response.body?.cancel();return;}
                if(signal.aborted)throw new TransferError(0);
            }
            const length=Number(response.headers.get('Content-Length'));
            if(response.status!==200 || response.type==='opaque' || !response.body){await response.body?.cancel();throw new TransferError(response.status);}
            const type=response.headers.get('Content-Type')??'';
            // Reserve thirds for retained coded MSE bytes, JS full-file parts,
            // and the Blob copy at promotion. Unknown/large bodies retain no parts.
            const windowBytes=Math.max(1,Math.floor(cap/3));
            const completeLimit=Math.min(windowBytes,transport.maxCacheBytes);
            const known=Number.isSafeInteger(length)&&length>0;
            const accumulate=known&&length<=completeLimit;
            // BYOB bounds JS input allocation even when an upstream stream emits
            // a huge chunk. Without bounded reads, only a known small file can
            // enter MSE; large/unknown bodies stay native from the outset.
            try{
                const bounded=response.body.getReader({mode:'byob'});
                reader={read:()=>bounded.read(new Uint8Array(Math.min(windowBytes,1024*1024))) as Promise<ReadableStreamReadResult<Uint8Array>>,cancel:()=>bounded.cancel(),releaseLock:()=>bounded.releaseLock()};
            }catch{
                if(!accumulate){disarm();await response.body.cancel();install(nativeUrl,g);emit({phase:'streaming',cache:'fallback',bytes:0,message:'流式播放'});return;}
                reader=response.body.getReader();
            }
            pipeline=d.progressive(type,signal,{audio,maxBytes:windowBytes});disarm();
            if(!pipeline){await reader.cancel();install(transport.playbackUrl,g);emit({phase:'streaming',cache:'fallback',message:'流式播放'});return;}
            install(pipeline.url,g);emit({phase:'streaming',cache:'partial',message:'加载中'});
            const parts:Uint8Array[]=[];let bytes=0;
            const abortRead=()=>{void reader?.cancel().catch(()=>{});};signal.addEventListener('abort',abortRead,{once:true});
            try{while(true){if(!valid(g))return;if(signal.aborted)throw new TransferError(0);arm();const item=await reader.read();disarm();if(!valid(g))return;if(signal.aborted)throw new TransferError(0);if(item.done)break;
                bytes+=item.value.byteLength;if(known&&bytes>length)throw new TransferError(502);
                if(item.value.byteLength>windowBytes)throw new DOMException('Oversized transport chunk','QuotaExceededError');
                if(accumulate)parts.push(item.value.byteLength===item.value.buffer.byteLength?item.value:item.value.slice());
                await pipeline.append(item.value);
                emit({bytes:accumulate?bytes:pipeline.retainedBytes?.()??0});
            }}finally{signal.removeEventListener('abort',abortRead);}
            if(known&&bytes!==length)throw new TransferError(502);
            pipeline.finish();
            if(!accumulate){emit({phase:'streaming',cache:'partial',message:'流式播放',bytes:pipeline.retainedBytes?.()??0});return;}
            // Release MSE before the Blob copy so the EOF read allocation also
            // fits the reserved third; never keep all three plus a read buffer.
            if(!changing && Number.isFinite(audio.currentTime))position=audio.currentTime;
            pipeline.dispose();pipeline=null;
            const complete=d.blob(parts,type);parts.length=0;
            if(!valid(g)||signal.aborted){d.revoke(complete);return;}
            if(!changing && Number.isFinite(audio.currentTime))position=audio.currentTime;
            blob=complete;install(blob,g);
            emit({phase:'cached',cache:'complete',bytes,message:''});
        }catch(error){
            if(!valid(g))return;
            if(fallbackUrl && ['QuotaExceededError','NotSupportedError'].includes((error as Error).name)){
                if(!changing && Number.isFinite(audio.currentTime))position=audio.currentTime;
                changing=true;request?.abort();pipeline?.dispose();pipeline=null;install(fallbackUrl,g);
                emit({phase:'streaming',cache:'fallback',bytes:0,message:'流式播放'});return;
            }
            const status=(error as {status?:number}).status??0;
            if([400,401,403,404].includes(status))fail();else recover();
        }finally{disarm();try{await reader?.cancel();}catch{} reader?.releaseLock();}
    };
    const clear=()=>{intent=false;id='';invalidate();if(blob)d.revoke(blob);blob='';nativeUrl='';preferNative=false;changing=false;interrupted=false;audio.pause();audio.removeAttribute('src');audio.load();emit({phase:'idle',cache:'none',bytes:0,message:'',attempt:0,autoplayBlocked:false});};
    return {
        getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},
        select:(songId:string)=>{clear();id=songId;context=d.scope();attempts=0;position=0;lastTime=0;intent=true;void run();},
        owns:()=>!!id,
        intent:(play:boolean)=>{
            intent=play;if(!id)return;
            if(context!==d.scope()){clear();return;}
            if(!play){if(!changing&&Number.isFinite(audio.currentTime))position=audio.currentTime;interrupted=changing||state.cache==='partial'||state.phase==='retrying'||state.phase==='loading';if(pipeline)preferNative=true;invalidate();audio.pause();emit({phase:'paused',cache:blob?'complete':state.cache==='fallback'?'fallback':'none',bytes:blob?state.bytes:0});}
            else if(interrupted || state.phase==='failed' || (blob && audio.src!==blob)){attempts=0;void run();}else{lastProgress=d.now();emit({autoplayBlocked:false,phase:blob?'cached':'streaming'});void safePlay(generation);}
        },
        seek:(time:number)=>{if(!Number.isFinite(time))return;position=Math.max(0,time);lastTime=position;lastProgress=d.now();
            if(pipeline?.contains && !pipeline.contains(position) && nativeUrl){preferNative=true;invalidate();install(nativeUrl,generation);emit({phase:intent?'streaming':'paused',cache:'fallback',bytes:0,message:'流式播放'});}
            else try{audio.currentTime=position;}catch{}},
        tick:()=>{
            if(!id)return;if(context!==d.scope()){clear();return;}
            if(!intent || audio.ended || audio.seeking || state.autoplayBlocked || state.phase==='failed')return;
            if(!changing && Number.isFinite(audio.currentTime) && Math.abs(audio.currentTime-lastTime)>.05){position=audio.currentTime;lastTime=position;lastProgress=d.now();}
            else if(d.now()-lastProgress>=15000)recover();
        },
        error:()=>{if(!changing)recover();}, clear, dispose:()=>{clear();listeners.clear();},
    };
}
