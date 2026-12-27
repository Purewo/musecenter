import { getPlaybackTransportMode } from './playbackTransportPreference';
import {apiClient,getBackendBaseUrl,TOKEN_KEY,resolveFileUrl} from './apiClient';
import {createNativeAudioPlayback} from './nativeAudioPlayback';
import {accountSession} from './accountSession';
import { prepareAudioTrack } from './kugouPlayback';
import type { NativePlaybackDependencies } from './nativeAudioPlayback';
const readToken=()=>{try{return localStorage.getItem(TOKEN_KEY);}catch{return null;}};
export const playbackScope=()=>JSON.stringify([getBackendBaseUrl(),readToken(),accountSession.getSnapshot().generation]);
export function libraryPlaybackBuffer(audio:HTMLAudioElement, resolvedUrl?:string | NativePlaybackDependencies['descriptor']) {
    return createNativeAudioPlayback(audio,{
        descriptor:async(id,signal)=>{
            if(typeof resolvedUrl === 'function') return resolvedUrl(id, signal);
            if(resolvedUrl!==undefined)return {playbackUrl:resolvedUrl};
            const mode=getPlaybackTransportMode();
            const result=await apiClient.getPlaybackTransport(id,signal,mode);
            if(result.requestedMode!==undefined && result.requestedMode!==mode)throw Object.assign(Error('Invalid transport'),{status:400});
            if(mode==='redirect' && result.requestedMode!=='redirect')throw Object.assign(Error('Invalid transport'),{status:400});
            if(result.songId!==id)throw Object.assign(Error('Invalid transport'),{status:400});
            for(const value of [result.playbackUrl]){
                if(typeof value!=='string')throw Object.assign(Error('Invalid transport'),{status:400});
                const url=new URL(value,'https://contract.invalid');
                if(!value.startsWith('/api/player/stream?') || url.origin!=='https://contract.invalid' || url.searchParams.get('id')!==id || url.searchParams.get('mode')!==mode || url.searchParams.getAll('mode').length!==1 || url.searchParams.getAll('id').length!==1 || url.searchParams.has('complete'))throw Object.assign(Error('Invalid transport'),{status:400});
            }
            return {playbackUrl:resolveFileUrl(result.playbackUrl)};
        },
        prepareTrack: (index, signal) => prepareAudioTrack(audio, index, signal),
        scope:playbackScope,timer:(fn,ms)=>setTimeout(fn,ms),clear:id=>clearTimeout(id),now:()=>performance.now(),
    });
}
