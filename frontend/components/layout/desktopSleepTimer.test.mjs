import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import React from 'react';
import ts from 'typescript';

// Focused non-browser tests for desktop SleepTimer, PlayerControl, and MainLayout wiring.

function compileTsx(relativeUrl) {
    const source = fs.readFileSync(new URL(relativeUrl, import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, {
        reportDiagnostics: true,
        compilerOptions: {
            jsx: ts.JsxEmit.React,
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
    });
    assert.equal(compiled.diagnostics?.length ?? 0, 0, `Unexpected TS diagnostics in ${relativeUrl}`);
    return { source, outputText: compiled.outputText };
}

function collectNodes(tree) {
    if (!tree || typeof tree !== 'object') return [];
    if (Array.isArray(tree)) return tree.flatMap(collectNodes);
    return [tree, ...React.Children.toArray(tree.props?.children).flatMap(collectNodes)];
}

function textContent(node) {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (!node || typeof node !== 'object') return '';
    if (Array.isArray(node)) return node.map(textContent).join('');
    return React.Children.toArray(node.props?.children).map(textContent).join('');
}

function createSleepTimerHarness(initialProps = {}) {
    const { outputText } = compileTsx('../SleepTimer.tsx');
    const states = [];
    let stateIdx = 0;
    let idSeq = 0;
    const refs = [];
    let refIdx = 0;
    const listeners = new Map();
    const focused = [];

    const doc = {
        addEventListener(type, fn) {
            listeners.set(type, fn);
        },
        removeEventListener(type) {
            listeners.delete(type);
        },
    };

    const hooks = {
        ...React,
        useId: () => `sleep-id-${++idSeq}`,
        useRef(init) {
            const idx = refIdx++;
            if (!(idx in refs)) refs[idx] = { current: init };
            return refs[idx];
        },
        useState(init) {
            const idx = stateIdx++;
            if (!(idx in states)) states[idx] = init;
            return [
                states[idx],
                next => {
                    states[idx] = typeof next === 'function' ? next(states[idx]) : next;
                },
            ];
        },
        useEffect(fn) {
            fn();
        },
    };

    const exports = {};
    vm.runInNewContext(outputText, {
        exports,
        document: doc,
        require(name) {
            if (name === 'react') return { ...hooks, default: hooks };
            if (name === 'lucide-react') return { Moon: 'moon-icon', Check: 'check-icon' };
            throw new Error(`Unexpected dependency in SleepTimer: ${name}`);
        },
    });

    const started = [];
    let trackEndCalls = 0;
    let cancelCalls = 0;
    let closeCalls = 0;
    const toasts = [];

    const render = (override = {}) => {
        stateIdx = 0;
        idSeq = 0;
        refIdx = 0;
        const tree = exports.SleepTimer({
            sleepTimer: { mode: 'off' },
            isOpen: true,
            onToggle() {},
            onClose() {
                closeCalls++;
            },
            onStartMinutes(m) {
                started.push(m);
                return true;
            },
            onStopAfterCurrentTrack() {
                trackEndCalls++;
            },
            onCancel() {
                cancelCalls++;
            },
            onToast(msg, type) {
                toasts.push([msg, type]);
            },
            isDark: false,
            isImmersive: false,
            triggerClassName: 'btn-base',
            ...initialProps,
            ...override,
        });
        // Give trigger/input refs stub focus methods
        if (refs[1]) refs[1].current = { focus() { focused.push('trigger'); } };
        if (refs[3]) refs[3].current = { focus() { focused.push('input'); } };
        return tree;
    };

    return {
        exports,
        render,
        started,
        toasts,
        focused,
        listeners,
        get trackEndCalls() { return trackEndCalls; },
        get cancelCalls() { return cancelCalls; },
        get closeCalls() { return closeCalls; },
    };
}

test('formatSleepTimerRemaining and validateCustomSleepMinutes cover all modes and bounds', () => {
    const { exports } = createSleepTimerHarness();
    assert.equal(exports.formatSleepTimerRemaining(5), '00:05');
    assert.equal(exports.formatSleepTimerRemaining(892), '14:52');
    assert.equal(exports.formatSleepTimerRemaining(3600), '1:00:00');
    assert.equal(exports.formatSleepTimerRemaining(10800), '3:00:00');
    assert.equal(exports.formatSleepTimerRemaining(-3), '00:00');

    assert.deepEqual({ ...exports.validateCustomSleepMinutes('1') }, { ok: true, minutes: 1 });
    assert.deepEqual({ ...exports.validateCustomSleepMinutes(' 180 ') }, { ok: true, minutes: 180 });
    assert.equal(exports.validateCustomSleepMinutes('').ok, false);
    assert.equal(exports.validateCustomSleepMinutes('   ').error, '请输入分钟数（1–180）');
    for (const bad of ['0', '181', '-5', '1.5', '1e2', '15m', 'abc']) {
        const res = exports.validateCustomSleepMinutes(bad);
        assert.equal(res.ok, false, `Expected ${bad} to be rejected`);
        assert.equal(res.error, '请输入 1–180 的整数分钟');
    }

    assert.equal(exports.isSleepTimerFading({ mode: 'countdown', deadline: 0, remainingSeconds: 5 }), true);
    assert.equal(exports.isSleepTimerFading({ mode: 'countdown', deadline: 0, remainingSeconds: 6 }), false);
    assert.equal(exports.isSleepTimerFading({ mode: 'track-end' }), false);
    assert.equal(exports.getSleepTimerDisplay({ mode: 'track-end' }).compactLabel, '播完本首');
});

test('SleepTimer popover handles presets, end-of-track, custom validation, reset, cancel, and Escape', () => {
    const h = createSleepTimerHarness();

    // Idle state: no cancel footer, submit says 开启
    let tree = h.render({ sleepTimer: { mode: 'off' }, isOpen: true });
    let all = collectNodes(tree);
    assert.ok(!all.some(n => n.type === 'button' && textContent(n).includes('取消定时')));
    const submitBtn = all.find(n => n.type === 'button' && n.props.type === 'submit');
    assert.equal(textContent(submitBtn), '开启');

    // Preset click: 30 分钟
    const preset30 = all.find(n => n.type === 'button' && textContent(n).trim() === '30 分钟');
    assert.ok(preset30);
    preset30.props.onClick();
    assert.deepEqual(h.started, [30]);
    assert.deepEqual(h.toasts.at(-1), ['已开启：30 分钟后暂停', 'info']);
    assert.equal(h.closeCalls, 1);

    // Invalid custom submit keeps popover open and shows inline error
    tree = h.render({ sleepTimer: { mode: 'countdown', deadline: 1000, remainingSeconds: 1800 }, isOpen: true });
    all = collectNodes(tree);
    const input = all.find(n => n.type === 'input');
    const form = all.find(n => n.type === 'form');
    input.props.onChange({ target: { value: '181' } });
    tree = h.render({ sleepTimer: { mode: 'countdown', deadline: 1000, remainingSeconds: 1800 }, isOpen: true });
    collectNodes(tree).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
    assert.equal(h.closeCalls, 1, 'Invalid custom input must keep popover open');
    tree = h.render({ sleepTimer: { mode: 'countdown', deadline: 1000, remainingSeconds: 1800 }, isOpen: true });
    const alertNode = collectNodes(tree).find(n => n.props?.role === 'alert');
    assert.equal(textContent(alertNode), '请输入 1–180 的整数分钟');

    // Valid custom submit while active resets timer and closes popover
    collectNodes(tree).find(n => n.type === 'input').props.onChange({ target: { value: '25' } });
    tree = h.render({ sleepTimer: { mode: 'countdown', deadline: 1000, remainingSeconds: 1800 }, isOpen: true });
    collectNodes(tree).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
    assert.deepEqual(h.started, [30, 25]);
    assert.deepEqual(h.toasts.at(-1), ['已重设：25 分钟后暂停', 'info']);
    assert.equal(h.closeCalls, 2);

    // End-of-track reset & cancel button visibility in active state
    tree = h.render({ sleepTimer: { mode: 'countdown', deadline: 1000, remainingSeconds: 5 }, isOpen: true });
    all = collectNodes(tree);
    const moonIcon = all.find(n => n.type === 'moon-icon');
    assert.match(moonIcon.props.className || '', /motion-safe:animate-pulse/);
    const eotBtn = all.find(n => n.type === 'button' && textContent(n).includes('播完当前曲目'));
    eotBtn.props.onClick();
    assert.equal(h.trackEndCalls, 1);
    assert.deepEqual(h.toasts.at(-1), ['已重设为播完当前曲目后暂停', 'info']);

    tree = h.render({ sleepTimer: { mode: 'track-end' }, isOpen: true });
    const cancelBtn = collectNodes(tree).find(n => n.type === 'button' && textContent(n).trim() === '取消定时');
    assert.ok(cancelBtn);
    cancelBtn.props.onClick();
    assert.equal(h.cancelCalls, 1);
    assert.deepEqual(h.toasts.at(-1), ['已取消睡眠定时', 'info']);

    // Escape key closes popover and restores trigger focus
    let prevented = false, stopped = false;
    h.listeners.get('keydown')?.({
        key: 'Escape',
        preventDefault() { prevented = true; },
        stopPropagation() { stopped = true; },
    });
    assert.equal(prevented, true);
    assert.equal(stopped, true);
});

test('PlayerControl and MainLayout transpile cleanly and wire shared sleepTimer without duplicating timer logic', () => {
    const playerControl = compileTsx('../PlayerControl.tsx');
    assert.match(playerControl.source, /<SleepTimer/);
    assert.match(playerControl.source, /if \(!isAutoHideActive \|\| isSleepTimerOpen\)/);
    assert.match(playerControl.source, /isDraggingVolume \|\| isSleepTimerOpen/);

    const mainLayout = compileTsx('./MainLayout.tsx');
    assert.match(mainLayout.source, /sleepTimer=\{player\.sleepTimer\}/);
    assert.match(mainLayout.source, /onStartSleepTimer=\{player\.startSleepTimer\}/);
    assert.match(mainLayout.source, /onStopAfterCurrentTrack=\{player\.stopAfterCurrentTrack\}/);
    assert.match(mainLayout.source, /onCancelSleepTimer=\{handleCancelSleepTimer\}/);
    assert.ok(!mainLayout.source.includes('setInterval'), 'Desktop layout must not duplicate countdown intervals');
});
