// DOM geometry is supplied by the mounted lyric viewport, never by sibling indices.
export function positionLyric(box: HTMLElement | null, wrapper: HTMLElement | null, index: number, instant: boolean) {
    const line = wrapper?.querySelector<HTMLElement>(`[data-lyric-index="${index}"]`);
    if (!box || !line || box.clientHeight <= 0 || line.getBoundingClientRect().height <= 0) return false;
    const rect = line.getBoundingClientRect();
    const top = box.scrollTop + rect.top - box.getBoundingClientRect().top + rect.height / 2 - box.clientHeight * .38;
    const target = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, top));
    // Explicit instant overrides CSS scroll-behavior:smooth, including an in-flight scroll.
    box.scrollTo({ top: target, behavior: instant ? 'instant' : 'smooth' });
    return true;
}

export function createLyricFollower(position: (instant: boolean) => boolean,
    schedule = (fn: () => void) => setTimeout(fn, 3000),
    cancel = (id: ReturnType<typeof setTimeout>) => clearTimeout(id)) {
    let initial = true;
    let browsing = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reset = () => {
        if (timer !== undefined) cancel(timer);
        timer = undefined;
        browsing = false;
        initial = true;
    };
    const layout = () => {
        if (browsing) return;
        initial = !position(initial);
    };
    return {
        reset, layout,
        interact() {
            browsing = true;
            if (timer !== undefined) cancel(timer);
            timer = schedule(() => { timer = undefined; browsing = false; layout(); });
        }
    };
}
