export type CoverImageStatus = 'loading' | 'ready' | 'failed';
/** One DOM image/attempt owns its events and deadline. Never reset after load. */
export function observeCoverImage(image: HTMLImageElement, publish: (status: CoverImageStatus) => void,
    clock = { set: (fn: () => void) => setTimeout(fn, 12000), clear: (id: ReturnType<typeof setTimeout>) => clearTimeout(id) }) {
    let current = true, settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (ok: boolean) => {
        if (!current || settled) return;
        settled = true;
        if (timer !== undefined) clock.clear(timer);
        publish(ok ? 'ready' : 'failed');
    };
    const loaded = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0);
    const failed = () => finish(false);
    image.addEventListener('load', loaded);
    image.addEventListener('error', failed);
    timer = clock.set(failed);
    // Cached images may have completed before the ref/effect installs listeners.
    if (image.complete) loaded();
    return () => {
        current = false;
        if (timer !== undefined) clock.clear(timer);
        image.removeEventListener('load', loaded);
        image.removeEventListener('error', failed);
    };
}
