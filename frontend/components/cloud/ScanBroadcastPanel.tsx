import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Radio, Check, WifiOff } from 'lucide-react';

export interface ScanSnapshot {
    isScanning: boolean; processedCount: number; currentFile: string; currentSourceId?: string;
    phase?: string; phaseDetail?: string; errors?: unknown[]; startedAt?: number;
}
export interface ScanBroadcastState {
    mode: 'idle' | 'starting' | 'active' | 'lost' | 'done' | 'failed' | 'stopped';
    snapshot?: ScanSnapshot;
    previousStartedAt?: number;
}
export function nextScanBroadcast(previous: ScanBroadcastState, snapshot?: ScanSnapshot): ScanBroadcastState {
    if (!snapshot) return { ...previous, mode: 'lost' };
    if (snapshot.isScanning) return { mode: 'active', snapshot };
    if (previous.mode === 'starting' && snapshot.startedAt !== undefined && snapshot.startedAt === previous.previousStartedAt) return previous;
    const wasActive = previous.snapshot?.isScanning || previous.mode === 'starting';
    if (!wasActive) return previous.mode === 'lost' || previous.mode === 'idle' ? { mode: 'idle', snapshot } : previous;
    return { mode: snapshot.phase === 'failed' || snapshot.errors?.length ? 'failed'
        : snapshot.phase === 'done' ? 'done' : 'stopped', snapshot };
}

// One request at a time, including manual wake-ups. A disposed generation never publishes.
export function createScanPoller(read: () => Promise<ScanSnapshot>, publish: (s?: ScanSnapshot) => void,
    schedule = (fn: () => void) => setTimeout(fn, 3000), cancel = (id: ReturnType<typeof setTimeout>) => clearTimeout(id)) {
    let disposed = false, busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
        if (disposed || busy) return;
        if (timer !== undefined) cancel(timer);
        busy = true;
        try { const snapshot = await read(); if (!disposed) publish(snapshot); }
        catch { if (!disposed) publish(); }
        finally { busy = false; if (!disposed) timer = schedule(() => { void poll(); }); }
    };
    return { poll, dispose() { disposed = true; if (timer !== undefined) cancel(timer); } };
}

export function ScanBroadcastPanel({ state, sourceName, playerVisible }: { state: ScanBroadcastState; sourceName?: string; playerVisible: boolean }) {
    const [hidden, setHidden] = useState(false);
    useEffect(() => {
        setHidden(false);
        if (!['done', 'failed', 'stopped'].includes(state.mode)) return;
        const timer = setTimeout(() => setHidden(true), 4500);
        return () => clearTimeout(timer);
    }, [state.mode, state.snapshot?.startedAt]);
    if (state.mode === 'idle' || hidden) return null;
    const title = { starting: '正在启动扫描', active: '扫描播报', lost: '扫描状态暂时失联', done: '扫描完成', failed: '扫描出现错误', stopped: '扫描已结束' }[state.mode];
    const file = state.snapshot?.currentFile;
    return createPortal(<aside className={`fixed right-3 sm:right-6 z-40 w-[min(320px,calc(100vw-24px))] pointer-events-none ${playerVisible ? 'bottom-[calc(11rem+env(safe-area-inset-bottom))] md:bottom-[calc(6.5rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(6rem+env(safe-area-inset-bottom))] md:bottom-[calc(1.5rem+env(safe-area-inset-bottom))]'}`} aria-label="扫描播报">
        <div className="pointer-events-auto rounded-2xl border border-blue-100/80 bg-white/95 p-4 shadow-[0_8px_32px_-10px_rgba(74,115,210,0.35)] backdrop-blur-md">
            <div role="status" aria-live="polite" className="flex items-center gap-2 text-sm font-bold text-blue-600">
                {state.mode === 'done' ? <Check size={17} /> : state.mode === 'lost' ? <WifiOff size={17} /> : <Radio size={17} className="motion-safe:animate-pulse" />}{title}
                {state.snapshot && <span className="ml-auto text-xs text-slate-500 tabular-nums">已处理 {state.snapshot.processedCount}</span>}
            </div>
            {file ? <details className="mt-2 text-sm text-slate-700"><summary title={file} className="truncate cursor-pointer rounded focus-visible:outline-blue-400">{file}</summary><p className="mt-2 max-h-32 overflow-auto break-all text-xs leading-relaxed">{file}</p></details>
                : <div className="mt-2 text-sm text-slate-500">{state.mode === 'active' ? '处理中…' : title}</div>}
            {sourceName && <div title={sourceName} className="mt-2 truncate text-xs font-medium text-slate-400">{sourceName}</div>}
            {state.snapshot?.phaseDetail && <div className="mt-1 truncate text-xs text-slate-400" title={state.snapshot.phaseDetail}>{state.snapshot.phaseDetail}</div>}
        </div>
    </aside>, document.body);
}
