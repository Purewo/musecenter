import React, { useLayoutEffect, useRef, useState } from 'react';
import { Loader2, Music2 } from 'lucide-react';
import { observeCoverImage, type CoverImageStatus } from './coverImageLoad';

interface Props { src: string; large?: boolean; onFailure?: () => void; onReady?: () => void }
// A new URL or explicit retry creates a distinct DOM image and attempt owner.
export const PlaylistCoverImage: React.FC<Props> = props => {
    const [attempt, setAttempt] = useState(0);
    return <Attempt key={`${props.src}\n${attempt}`} {...props} retry={() => setAttempt(value => value + 1)} />;
};
const Attempt: React.FC<Props & { retry: () => void }> = ({src, large, onFailure, onReady, retry}) => {
    const image = useRef<HTMLImageElement>(null);
    const callbacks = useRef({onFailure, onReady}); callbacks.current = {onFailure, onReady};
    const [state, setState] = useState<CoverImageStatus>('loading');
    useLayoutEffect(() => {
        if (!image.current || !src) return;
        return observeCoverImage(image.current, status => {
            setState(status);
            if (status === 'failed') callbacks.current.onFailure?.();
            if (status === 'ready') callbacks.current.onReady?.();
        });
    }, [src]);
    return <div className="relative h-full w-full bg-blue-50 flex items-center justify-center overflow-hidden">
        <Music2 size={large ? 36 : 20} strokeWidth={1.5} className="text-blue-300" aria-hidden="true" />
        {src && state !== 'failed' && <img ref={image} src={src} alt="" className={`absolute inset-0 h-full w-full object-cover transition-opacity ${state === 'ready' ? 'opacity-100' : 'opacity-0'}`} />}
        {src && state === 'loading' && <Loader2 size={16} className="absolute bottom-2 right-2 text-blue-500 animate-spin" aria-label="图片加载中" />}
        {src && state === 'failed' && (large ? <button type="button" onClick={retry} className="absolute inset-x-1 bottom-1 min-h-11 rounded-lg bg-white/95 text-xs text-blue-600 focus-visible:outline-blue-500">图片加载失败 · 重试</button> : <span className="absolute bottom-1 inset-x-0 text-center text-[10px] text-slate-500 bg-white/90">图片加载失败</span>)}
    </div>;
};
