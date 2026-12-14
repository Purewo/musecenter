export interface ProgressiveOptions { audio: HTMLAudioElement; maxBytes: number; aheadSeconds?: number }
export interface ProgressiveAudio {
    url: string; append(data: Uint8Array): Promise<void>; finish(): void; dispose(): void;
    retainedBytes?(): number; contains?(time: number): boolean;
}
/** Coded-byte ledger: credit removed bytes only after remove/updateend.
 * Decoder/UA overhead remains outside JavaScript control. */
export function progressiveAudio(type: string, signal: AbortSignal, options?: ProgressiveOptions): ProgressiveAudio | null {
    if (!options || typeof MediaSource === 'undefined' || !MediaSource.isTypeSupported(type)) return null;
    const { audio } = options, budget = options.maxBytes, ahead = options.aheadSeconds ?? 30;
    const media = new MediaSource(), url = URL.createObjectURL(media), lifetime = new AbortController();
    let buffer: SourceBuffer | undefined, disposed = false, busy = false, finished = false;
    let ledger: { end: number; bytes: number }[] = [], retained = 0;
    const interrupted = () => new DOMException('Progressive media interrupted', 'AbortError');
    const wait = (target: EventTarget, event: string, timeout = true) => new Promise<void>((resolve, reject) => {
        const clean = () => { if (timer !== undefined) clearTimeout(timer); target.removeEventListener(event, ok); target.removeEventListener('error', bad); lifetime.signal.removeEventListener('abort', bad); };
        const ok = () => { clean(); resolve(); }, bad = () => { clean(); reject(interrupted()); };
        const timer = timeout ? setTimeout(bad, 15000) : undefined;
        target.addEventListener(event, ok, { once: true }); target.addEventListener('error', bad, { once: true }); lifetime.signal.addEventListener('abort', bad, { once: true });
        if (lifetime.signal.aborted) bad();
    });
    const opened = wait(media, 'sourceopen').then(() => { buffer = media.addSourceBuffer(type); });
    void opened.catch(() => {});
    const end = () => buffer?.buffered.length ? buffer.buffered.end(buffer.buffered.length - 1) : 0;
    const trim = async () => {
        if (!buffer || buffer.updating || media.readyState === 'closed') return;
        const cutoff = audio.currentTime >= end() ? audio.currentTime : Math.max(0, audio.currentTime - 2);
        const releasable = ledger.filter(item => item.end <= cutoff);
        if (!releasable.length || cutoff <= 0) return;
        const done = wait(buffer, 'updateend'); void done.catch(() => {});
        buffer.remove(0, cutoff); await done;
        ledger = ledger.filter(item => item.end > cutoff);
        retained -= releasable.reduce((sum, item) => sum + item.bytes, 0);
        if (finished && media.readyState === 'open') media.endOfStream();
    };
    const onTime = () => { if (!busy && !disposed) { busy = true; void trim().catch(() => {}).finally(() => { busy = false; }); } };
    const dispose = () => {
        if (disposed) return; disposed = true; lifetime.abort(); signal.removeEventListener('abort', dispose); audio.removeEventListener('timeupdate', onTime);
        try { if (buffer?.updating) buffer.abort(); if (buffer && media.readyState === 'open') media.removeSourceBuffer(buffer); } catch {}
        ledger = []; retained = 0; URL.revokeObjectURL(url);
    };
    signal.addEventListener('abort', dispose, { once: true }); audio.addEventListener('timeupdate', onTime);
    if (signal.aborted) dispose();
    return {
        url, retainedBytes: () => retained,
        contains: time => { if (!buffer) return false; for (let i = 0; i < buffer.buffered.length; i++) if (time >= buffer.buffered.start(i) && time < buffer.buffered.end(i)) return true; return false; },
        append: async data => {
            await opened;
            if (disposed) throw interrupted();
            if (data.byteLength > budget) throw new DOMException('Input chunk exceeds window', 'QuotaExceededError');
            if (buffer!.updating) await wait(buffer!, 'updateend');
            busy = true;
            try {
                for (;;) {
                    if (disposed) throw interrupted();
                    await trim();
                    if (retained + data.byteLength <= budget && end() - audio.currentTime < ahead) break;
                    // Deliberate read backpressure has no network timeout.
                    await wait(audio, 'timeupdate', false);
                }
                const done = wait(buffer!, 'updateend'); void done.catch(() => {});
                buffer!.appendBuffer(data as Uint8Array<ArrayBuffer>); await done;
                retained += data.byteLength;
                const until = end(), last = ledger[ledger.length - 1];
                // Coalesce parser fragments into second buckets rather than
                // retaining a JS record for every tiny transport fragment.
                if (last && Math.floor(last.end) === Math.floor(until)) { last.end = until; last.bytes += data.byteLength; }
                else ledger.push({ end: until, bytes: data.byteLength });
            } finally { busy = false; }
        },
        finish: () => { finished = true; if (media.readyState === 'open' && !buffer?.updating) media.endOfStream(); }, dispose,
    };
}
