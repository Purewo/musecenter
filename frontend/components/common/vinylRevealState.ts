// Observe the shared media elements; never play, pause, load or change their source.
export function watchVinylReadiness(
    media: HTMLMediaElement[], enabled: boolean, publish: (ready: boolean) => void,
    frame = requestAnimationFrame, cancel = cancelAnimationFrame
) {
    let disposed = false;
    let pending: number | undefined;
    let revealed = false;
    const events = ['canplay', 'playing', 'pause', 'waiting', 'emptied', 'loadstart', 'error', 'ended'];
    const ready = () => enabled && media.some(audio =>
        !!audio.currentSrc && audio.readyState >= 3 && !audio.paused && !audio.ended && !audio.error);
    const stop = () => { if (pending !== undefined) cancel(pending); pending = undefined; };
    const update = () => {
        if (disposed) return;
        if (!ready()) { stop(); revealed = false; publish(false); return; }
        if (revealed || pending !== undefined) return;
        // Give the newly mounted sleeve a painted closed state. These frames
        // only stage the CSS transition; readiness is rechecked at reveal time.
        pending = frame(() => {
            pending = frame(() => {
                pending = undefined;
                if (disposed) return;
                revealed = ready(); publish(revealed);
            });
        });
    };
    publish(false);
    media.forEach(audio => events.forEach(event => audio.addEventListener(event, update)));
    update();
    return () => { disposed = true; stop(); media.forEach(audio => events.forEach(event => audio.removeEventListener(event, update))); };
}
