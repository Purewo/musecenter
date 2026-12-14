import type { PlayEventResult } from '../types';
export const playThreshold = (duration: number) => duration > 0 && Number.isFinite(duration) ? Math.min(30, Math.max(1,duration*.8)) : 30;
/** Measures advancing media against monotonic wall time, never requested position.
 * No storage/queue or anonymous-share integration. Retry retains the same ID. */
export function createEffectivePlay(report: (id:string,event:string,seconds:number)=>Promise<PlayEventResult>, scope:()=>string|null,
    changed:()=>void, now=()=>performance.now(), uuid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')) {
    let session: { id:string; event:string; context:string; seconds:number; duration:number; done:boolean; pending:boolean; retryAt:number; threshold?:number }|null=null;
    let last: { wall:number; media:number }|null=null;
    const resetSample=()=>{last=null;};
    return {
        begin: (id:string,duration:number)=>{ const context=scope(); session=context && /^[1-9][0-9]*$/.test(id) ? {id,event:uuid(),context,seconds:0,duration,done:false,pending:false,retryAt:0} : null; resetSample(); },
        stop: resetSample,
        sample: (audio: Pick<HTMLAudioElement,'paused'|'muted'|'volume'|'seeking'|'readyState'|'currentTime'|'playbackRate'|'duration'>, playing:boolean)=>{
            const s=session, wall=now();
            if(!s || scope()!==s.context) {session=null;resetSample();return;}
            if(!playing || audio.paused || audio.muted || audio.volume<=0 || audio.seeking || audio.readyState<3) {resetSample();return;}
            if(audio.duration>0 && Number.isFinite(audio.duration)) s.duration=audio.duration;
            if(last) { const delta=audio.currentTime-last.media, elapsed=(wall-last.wall)/1000;
                if(delta>=0 && elapsed>=0) s.seconds+=Math.min(elapsed,delta/Math.max(.01,audio.playbackRate)); }
            last={wall,media:audio.currentTime};
            if(s.done || s.pending || s.seconds<(s.threshold ?? playThreshold(s.duration)) || wall<s.retryAt) return;
            s.pending=true;
            void report(s.id,s.event,Math.min(86400,s.seconds)).then(result=>{
                if(scope()!==s.context) return;
                if(typeof result?.counted!=='boolean' || typeof result?.duplicate!=='boolean' || !Number.isFinite(result?.thresholdSeconds)) throw Error('Invalid play event response');
                s.done=result.counted || result.duplicate;
                if(s.done) changed(); else s.threshold=result.thresholdSeconds;
            }).catch(()=>{s.retryAt=now()+5000;}).finally(()=>{s.pending=false;});
        },
    };
}
