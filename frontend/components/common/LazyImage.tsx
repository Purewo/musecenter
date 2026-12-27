
import React, { useRef, useState, useEffect } from 'react';
import { useKugouArtwork } from './KugouArtwork';
import { isKugouMediaPath } from '../../utils/kugouMediaPath';
import { Music } from 'lucide-react';
import { lazyImageLoader, type LazyImageState } from './lazyImageLoader';

interface LazyImageProps {
  src: string;
  alt?: string;
  className?: string;
  fallback?: React.ReactNode;
  placeholderClassName?: string;
}

function PrivateLazyImage(props: LazyImageProps) {
    const src = useKugouArtwork(props.src);
    return <ImageForSource key={src} {...props} src={src ?? ''} />;
}

export const LazyImage: React.FC<LazyImageProps> = props => isKugouMediaPath(props.src)
    ? <PrivateLazyImage {...props} />
    : <ImageForSource key={props.src} {...props} />;

const ImageForSource: React.FC<LazyImageProps> = ({
    src, 
    alt = "", 
    className = "",
    fallback,
    placeholderClassName = "bg-slate-200"
}) => {
  const [state, setState] = useState<LazyImageState>(() => lazyImageLoader.peek(src) ? { status: 'ready', src } : { status: 'loading', src: null });
  const [isVisible, setIsVisible] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const isLoaded = state.status === 'ready';
  const hasError = state.status === 'error';
  const currentSrc = state.src;
  useEffect(() => {
      if (!src || isLoaded || hasError || isVisible) return;
      if (typeof IntersectionObserver === 'undefined') { setIsVisible(true); return; }
      const observer = new IntersectionObserver(entries => {
          if (entries.some(entry => entry.isIntersecting)) {
              setIsVisible(true);
              observer.disconnect();
          }
      }, { rootMargin: '100px' });
      if (imgRef.current) observer.observe(imgRef.current);
      return () => observer.disconnect();
  }, [src, isLoaded, hasError, isVisible]);
  useEffect(() => {
      if (!isVisible || isLoaded || hasError || !src) return;
      // subscribe publishes a cache hit to THIS instance; it never silently returns.
      return lazyImageLoader.subscribe(src, setState);
  }, [isVisible, src, isLoaded, hasError]);

  // Render Fallback
  if (!src || hasError) {
      return (
          <div className={`${className} flex items-center justify-center ${placeholderClassName} text-slate-400 overflow-hidden`}>
              {fallback || <Music size={24} className="opacity-20" />}
          </div>
      );
  }

  return (
    <div className={`relative overflow-hidden ${className}`}>
        {/* Placeholder - Absolute overlay that fades out */}
        <div 
            className={`absolute inset-0 ${placeholderClassName} transition-opacity duration-500 z-10 ${isLoaded ? 'opacity-0 pointer-events-none' : 'opacity-100'}`} 
        />
        
        <img 
            ref={imgRef}
            src={currentSrc || "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"} 
            alt={alt} 
            className={`w-full h-full object-cover transition-transform duration-700 ${isLoaded ? 'scale-100' : 'scale-105'}`}
            onError={() => { if (currentSrc) { lazyImageLoader.invalidate(src); setState({status: 'error', src: null}); } }}
            decoding="async"
        />
    </div>
  );
};
