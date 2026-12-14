export type LazyImageState = { status: 'ready'; src: string } | { status: 'loading' | 'error'; src: null };

/** Cache/request ownership belongs to the loader, not an individual subscriber. */
export function createLazyImageLoader(createImage: () => HTMLImageElement = () => new Image()) {
    const cache = new Map<string, string>();
    const requests = new Map<string, Promise<string>>();
    const load = (src: string): Promise<string> => {
        const cached = cache.get(src);
        if (cached) return Promise.resolve(cached);
        const pending = requests.get(src);
        if (pending) return pending;
        let request: Promise<string>;
        request = (async () => {
            try {
                await new Promise<void>((resolve, reject) => {
                    const image = createImage();
                    const clear = () => { image.onload = null; image.onerror = null; };
                    const loaded = () => {
                        clear();
                        if (image.naturalWidth > 0 && image.naturalHeight > 0) resolve();
                        else reject(new Error('Invalid image'));
                    };
                    image.onload = loaded;
                    image.onerror = () => { clear(); reject(new Error('Image unavailable')); };
                    // Install handlers before assigning src, including synchronous cache hits.
                    image.src = src;
                    if (image.complete) loaded();
                });
                cache.set(src, src);
                return src;
            } finally {
                if (requests.get(src) === request) requests.delete(src);
            }
        })();
        requests.set(src, request);
        return request;
    };
    return {
        peek: (src: string) => cache.get(src),
        invalidate: (src: string) => cache.delete(src),
        load,
        subscribe(src: string, publish: (state: LazyImageState) => void) {
            let current = true;
            const cached = cache.get(src);
            if (cached) publish({status: 'ready', src: cached});
            else void load(src).then(url => { if (current) publish({status: 'ready', src: url}); }, () => { if (current) publish({status: 'error', src: null}); });
            return () => { current = false; };
        },
    };
}
export const lazyImageLoader = createLazyImageLoader();
