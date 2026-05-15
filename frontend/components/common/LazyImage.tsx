
import React, { useRef, useState, useEffect, useLayoutEffect } from 'react';
import { Music } from 'lucide-react';

interface LazyImageProps {
  src: string;
  alt?: string;
  className?: string;
  fallback?: React.ReactNode;
  placeholderClassName?: string;
}

// Global Cache (In-memory)
const imageCache = new Map<string, string>();
const activeRequests = new Map<string, Promise<string>>();

const getCachedUrl = (src: string) => imageCache.get(src);

export const LazyImage: React.FC<LazyImageProps> = ({ 
    src, 
    alt = "", 
    className = "",
    fallback,
    placeholderClassName = "bg-slate-200"
}) => {
  // 1. Synchronous Cache Check
  // Initialize state based on whether we already have the image.
  // This prevents the "flash" of the placeholder if the user navigates back.
  const cachedUrl = getCachedUrl(src);
  
  const [currentSrc, setCurrentSrc] = useState<string | null>(cachedUrl || null);
  const [isLoaded, setIsLoaded] = useState<boolean>(!!cachedUrl);
  const [hasError, setHasError] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  
  const imgRef = useRef<HTMLImageElement>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);

  // 2. Handle Src Changes
  // If src prop changes, we need to reset, BUT only if it's actually different.
  useEffect(() => {
      // If we already have the right src loaded, do nothing.
      if (currentSrc === src && isLoaded) return;
      
      const cached = getCachedUrl(src);
      if (cached) {
          setCurrentSrc(cached);
          setIsLoaded(true);
          setHasError(false);
      } else {
          // New image, not cached. Show placeholder.
          setIsLoaded(false);
          setHasError(false);
          setCurrentSrc(null); // Reset current src so we don't show old image
      }
  }, [src]);

  // 3. Lazy Load Observer
  useEffect(() => {
      if (isLoaded || hasError) return; // Already done

      const observer = new IntersectionObserver((entries) => {
          if (entries[0].isIntersecting) {
              setIsVisible(true);
              observer.disconnect();
          }
      }, { rootMargin: '100px' });

      if (imgRef.current) {
          observer.observe(imgRef.current);
      }
      observerRef.current = observer;

      return () => observer.disconnect();
  }, [src, isLoaded, hasError]);

  // 4. Fetch Logic
  useEffect(() => {
      if (!isVisible || isLoaded || hasError || !src) return;
      if (getCachedUrl(src)) return; // Double check

      let isMounted = true;

      const loadImage = async () => {
          try {
              // Deduplicate requests
              let promise = activeRequests.get(src);
              if (!promise) {
                  promise = new Promise((resolve, reject) => {
                      const img = new Image();
                      img.src = src;
                      img.onload = () => resolve(src); // Just use src directly for browser cache
                      img.onerror = reject;
                  });
                  activeRequests.set(src, promise);
              }

              await promise;

              if (isMounted) {
                  imageCache.set(src, src);
                  setCurrentSrc(src);
                  setIsLoaded(true);
              }
          } catch (e) {
              if (isMounted) setHasError(true);
          } finally {
              activeRequests.delete(src);
          }
      };

      loadImage();

      return () => { isMounted = false; };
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
            decoding="async"
        />
    </div>
  );
};
