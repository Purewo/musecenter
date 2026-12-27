// Pure Node tests for mobile sleep timer helpers and components: no browser, server, or timers are launched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.dirname(fileURLToPath(import.meta.url));
const source = name => readFileSync(path.join(root, name), 'utf8');

function compileModule(code, fileName, resolver) {
    const result = ts.transpileModule(code, {
        fileName,
        reportDiagnostics: true,
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            jsx: ts.JsxEmit.React,
            target: ts.ScriptTarget.ES2022,
            esModuleInterop: true,
        },
    });
    const errors = (result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error);
    assert.deepEqual(errors, [], `${fileName} transpile diagnostics`);
    const exports = {};
    new Function('require', 'exports', result.outputText)(resolver, exports);
    return exports;
}

const helpersMod = compileModule(source('mobileSleepTimer.ts'), 'mobileSleepTimer.ts', name => require(name));

const nodes = node => {
    if (!node || typeof node !== 'object') return [];
    const raw = node.props?.children;
    const list = Array.isArray(raw) ? raw : raw !== undefined ? [raw] : [];
    return [node, ...list.flat(Infinity).flatMap(nodes)];
};
const find = (tree, predicate) => nodes(tree).find(predicate);
const textOf = node => {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (!node || typeof node !== 'object') return '';
    const raw = node.props?.children;
    const list = Array.isArray(raw) ? raw : raw !== undefined ? [raw] : [];
    return list.flat(Infinity).map(textOf).join('');
};

const lucideStub = new Proxy({}, { get: (_, prop) => `icon-${String(prop)}` });

function createReactMock() {
    const states = [];
    const refs = [];
    let stateIdx = 0;
    let refIdx = 0;

    const resetRender = () => {
        stateIdx = 0;
        refIdx = 0;
    };

    const react = {
        createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
        Fragment: Symbol.for('react.fragment'),
        useEffect() {},
        useMemo: fn => fn(),
        useCallback: fn => fn,
        useRef(initial) {
            const idx = refIdx++;
            if (!(idx in refs)) refs[idx] = { current: initial };
            return refs[idx];
        },
        useState(initial) {
            const idx = stateIdx++;
            if (!(idx in states)) states[idx] = typeof initial === 'function' ? initial() : initial;
            return [
                states[idx],
                value => {
                    states[idx] = typeof value === 'function' ? value(states[idx]) : value;
                },
            ];
        },
    };
    return { react, resetRender, refs };
}

function createMobileNavBarHarness() {
    const { react, resetRender } = createReactMock();
    const mod = compileModule(source('MobileNavBar.tsx'), 'MobileNavBar.tsx', name => {
        if (name === 'react') return { ...react, default: react };
        if (name === 'lucide-react') return lucideStub;
        if (name === '../../types') return { View: { HOME: 'HOME', CLOUD_DISK: 'CLOUD_DISK', PLAYLISTS: 'PLAYLISTS', FAVORITES: 'FAVORITES', LOCAL_DOWNLOADS: 'LOCAL_DOWNLOADS', PROFILE: 'PROFILE' } };
        if (name === '../common/LazyImage') return { LazyImage: props => ({ type: 'LazyImage', props }) };
        if (name === '../../utils/generativeArt') return { generateCoverStyle: () => ({}) };
        if (name === './mobileSleepTimer') return helpersMod;
        return require(name);
    });
    return props => {
        resetRender();
        return mod.MobileNavBar({
            currentView: 'HOME',
            onNavigate() {},
            currentSong: { id: '1', title: '晴天', artist: '周杰伦' },
            isPlaying: true,
            onPlayPause() {},
            onExpandPlayer() {},
            ...props,
        });
    };
}

function createMobilePlayerHarness() {
    const { react, resetRender, refs } = createReactMock();
    let dragStartCount = 0;
    const mod = compileModule(source('MobilePlayer.tsx'), 'MobilePlayer.tsx', name => {
        if (name === 'react') return { ...react, default: react };
        if (name === 'framer-motion') {
            return {
                motion: { div: 'motion-div' },
                AnimatePresence: ({ children }) => children,
                useAnimation: () => ({ start() {} }),
                useDragControls: () => ({ start: () => { dragStartCount++; } }),
            };
        }
        if (name === 'lucide-react') return lucideStub;
        if (name === '../../types') return { PlayMode: { SEQUENCE: 'sequence', SINGLE_LOOP: 'single_loop', SHUFFLE: 'shuffle' }, BackgroundMode: { SQUARE: 'SQUARE', PORTRAIT: 'PORTRAIT', RHYTHM: 'RHYTHM', STARRY: 'STARRY', LYRICS: 'LYRICS', LIGHT_DISC: 'LIGHT_DISC', VINYL: 'VINYL', AI_ART: 'AI_ART' } };
        if (name === '../../hooks/usePlayerSubscriptions') return { usePlayerProgress: () => ({ currentTime: 0, duration: 200 }), usePlayerQueue: () => ({ playQueue: [] }), usePlayerState: () => ({}), usePlayerActions: () => ({}) };
        if (name === '../common/ProgressSpectrum') return { ProgressSpectrum: () => null };
        if (name === './MobileAppearanceSheet') return { MobileAppearanceSheet: () => null };
        if (name === './MobileStageVisual') return { MobileStageVisual: props => ({ type: 'MobileStageVisual', props }) };
        if (name === '../NowPlayingBackgrounds') return { DynamicBackground: () => null };
        if (name === '../common/LazyImage') return { LazyImage: () => null };
        if (name === '../../utils/formatters') return { formatDuration: s => String(s) };
        if (name === '../../hooks/useSongLyrics') return { useSongLyrics: () => ({ lines: [], plainText: '', loading: false, data: null, error: null, refresh() {} }) };
        if (name === '../../contexts/ManualLyricsContext') return { useManualLyrics: () => ({ canEdit: false, open() {} }) };
        if (name === '../../utils/generativeArt') return { generateCoverStyle: () => ({}) };
        if (name === '../../utils/lyrics') return { activeLyricIndex: () => 0 };
        if (name === './mobileSleepTimer') return helpersMod;
        return require(name);
    });

    const render = props => {
        resetRender();
        return mod.MobilePlayer({
            song: { id: '1', title: '夜曲', artist: '周杰伦', isFavorite: false },
            isPlaying: true,
            onPlayPause() {},
            onNext() {},
            onPrev() {},
            onSeek() {},
            currentTime: 30,
            duration: 210,
            playMode: 'sequence',
            onToggleMode() {},
            onToggleLike() {},
            onClose() {},
            bgMode: 'SQUARE',
            playQueue: [],
            onPlay() {},
            onRemoveFromQueue() {},
            onClearQueue() {},
            ...props,
        });
    };
    return { render, refs, getDragStartCount: () => dragStartCount };
}

test('helpers: countdown formatting under/over 1 hour, track-end labels, aria labels, and fade window', () => {
    assert.equal(helpersMod.formatSleepTimerCountdown(5), '00:05');
    assert.equal(helpersMod.formatSleepTimerCountdown(892), '14:52');
    assert.equal(helpersMod.formatSleepTimerCountdown(3600), '1:00:00');
    assert.equal(helpersMod.formatSleepTimerCountdown(10800), '3:00:00');
    assert.equal(helpersMod.formatSleepTimerCompactLabel({ mode: 'off' }), null);
    assert.equal(helpersMod.formatSleepTimerCompactLabel({ mode: 'track-end' }), '播完本首');
    assert.equal(helpersMod.formatSleepTimerHeaderStatus({ mode: 'track-end' }), '播完当前曲目');
    assert.equal(
        helpersMod.formatSleepTimerHeaderStatus({ mode: 'countdown', deadline: 999999, remainingSeconds: 900 }),
        '剩余 15:00'
    );
    assert.equal(helpersMod.formatSleepTimerAriaLabel({ mode: 'off' }), '睡眠定时');
    assert.equal(
        helpersMod.formatSleepTimerAriaLabel({ mode: 'countdown', deadline: 999999, remainingSeconds: 892 }),
        '睡眠定时，剩余 14 分 52 秒'
    );
    assert.equal(helpersMod.isSleepTimerFading({ mode: 'countdown', deadline: 1000, remainingSeconds: 5 }), true);
    assert.equal(helpersMod.isSleepTimerFading({ mode: 'countdown', deadline: 1000, remainingSeconds: 6 }), false);
    assert.equal(helpersMod.isSleepTimerFading({ mode: 'track-end' }, 4.2), true);
    assert.equal(helpersMod.isSleepTimerFading({ mode: 'track-end' }, 12), false);
});

test('helpers: custom minute validation enforces integer 1..180 and exact error copy', () => {
    assert.deepEqual(helpersMod.validateCustomSleepMinutes(''), { valid: false, error: '请输入分钟数（1–180）' });
    assert.deepEqual(helpersMod.validateCustomSleepMinutes('   '), { valid: false, error: '请输入分钟数（1–180）' });
    for (const invalid of ['0', '-1', '1.5', '1e2', '181', 'abc', '15.0']) {
        assert.deepEqual(helpersMod.validateCustomSleepMinutes(invalid), {
            valid: false,
            error: '请输入 1–180 的整数分钟',
        });
    }
    assert.deepEqual(helpersMod.validateCustomSleepMinutes('1'), { valid: true, minutes: 1 });
    assert.deepEqual(helpersMod.validateCustomSleepMinutes(' 45 '), { valid: true, minutes: 45 });
    assert.deepEqual(helpersMod.validateCustomSleepMinutes('180'), { valid: true, minutes: 180 });
});

test('helpers: expiration detection distinguishes natural expiry, paused expiry, manual cancel, and session reset', () => {
    assert.equal(
        helpersMod.detectSleepTimerExpiration(
            { mode: 'countdown', deadline: 10000, remainingSeconds: 1 },
            { mode: 'off' },
            { wasPlaying: true, manualCancel: false, hasCurrentSong: true, now: 10050 }
        ),
        'expired_paused_playback'
    );
    assert.equal(
        helpersMod.detectSleepTimerExpiration(
            { mode: 'countdown', deadline: 10000, remainingSeconds: 1 },
            { mode: 'off' },
            { wasPlaying: false, manualCancel: false, hasCurrentSong: true, now: 10050 }
        ),
        'expired_already_paused'
    );
    assert.equal(
        helpersMod.detectSleepTimerExpiration(
            { mode: 'countdown', deadline: 10000, remainingSeconds: 1 },
            { mode: 'off' },
            { wasPlaying: true, manualCancel: true, hasCurrentSong: true, now: 10050 }
        ),
        null
    );
    assert.equal(
        helpersMod.detectSleepTimerExpiration(
            { mode: 'countdown', deadline: 90000, remainingSeconds: 80 },
            { mode: 'off' },
            { wasPlaying: true, manualCancel: false, hasCurrentSong: false, now: 10000 }
        ),
        null
    );
    assert.equal(
        helpersMod.detectSleepTimerExpiration(
            { mode: 'track-end' },
            { mode: 'off' },
            { wasPlaying: true, manualCancel: false, hasCurrentSong: true }
        ),
        'expired_paused_playback'
    );
    assert.equal(
        helpersMod.detectSleepTimerExpiration(
            { mode: 'track-end' },
            { mode: 'off' },
            { wasPlaying: true, manualCancel: false, hasCurrentSong: false }
        ),
        null
    );
});

test('MobileNavBar: renders sleep timer status chip only when active without adding extra buttons', () => {
    const renderNav = createMobileNavBarHarness();
    const offTree = renderNav({ sleepTimer: { mode: 'off' } });
    assert.equal(find(offTree, n => n.props?.['data-testid'] === 'mobile-mini-sleep-timer'), undefined);

    const countdownTree = renderNav({
        sleepTimer: { mode: 'countdown', deadline: 50000, remainingSeconds: 4 },
    });
    const chip = find(countdownTree, n => n.props?.['data-testid'] === 'mobile-mini-sleep-timer');
    assert.ok(chip);
    assert.equal(chip.type, 'span');
    assert.equal(textOf(chip), '00:04');
    const moon = find(chip, n => n.type === 'icon-Moon');
    assert.ok(moon.props.className.includes('motion-safe:animate-pulse'));

    const trackEndTree = renderNav({ sleepTimer: { mode: 'track-end' } });
    const trackChip = find(trackEndTree, n => n.props?.['data-testid'] === 'mobile-mini-sleep-timer');
    assert.equal(textOf(trackChip), '播完本首');
});

test('MobilePlayer: presets, track-end, custom validation, reset, cancel, and drawer exclusivity', () => {
    const h = createMobilePlayerHarness();
    const started = [];
    let trackEndCalls = 0;
    let cancelCalls = 0;

    const baseProps = {
        sleepTimer: { mode: 'off' },
        activePresetMinutes: null,
        onStartSleepTimer: m => { started.push(m); return true; },
        onStopAfterCurrentTrack: () => { trackEndCalls++; },
        onCancelSleepTimer: () => { cancelCalls++; },
    };

    // Idle trigger renders Moon icon only
    let tree = h.render(baseProps);
    const trigger = find(tree, n => n.props?.['data-testid'] === 'mobile-sleep-timer-trigger');
    assert.ok(trigger);
    assert.equal(trigger.props['aria-label'], '睡眠定时');
    assert.equal(find(tree, n => n.props?.['data-testid'] === 'mobile-sleep-timer-sheet'), undefined);

    // Open sleep timer bottom sheet
    trigger.props.onClick({ stopPropagation() {} });
    tree = h.render(baseProps);
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'mobile-sleep-timer-sheet'));
    assert.equal(find(tree, n => n.props?.['data-testid'] === 'sleep-timer-cancel'), undefined);
    assert.equal(textOf(find(tree, n => n.props?.['data-testid'] === 'sleep-timer-custom-submit')), '开启');

    // Drag controls must not start when sheet is open
    const headerPull = find(tree, n => typeof n.props?.onPointerDown === 'function' && String(n.props?.className || '').includes('cursor-grab'));
    headerPull.props.onPointerDown({});
    assert.equal(h.getDragStartCount(), 0);

    // Invalid custom input keeps sheet open, shows alert, focuses input, and clears on edit
    let focused = false;
    const input = find(tree, n => n.type === 'input' && n.props?.['aria-label'] === '自定义定时分钟数');
    const inputRef = input.props.ref;
    inputRef.current = { focus: () => { focused = true; } };
    const form = find(tree, n => n.type === 'form');
    form.props.onSubmit({ preventDefault() {} });
    tree = h.render(baseProps);
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'mobile-sleep-timer-sheet'));
    assert.equal(focused, true);
    assert.equal(textOf(find(tree, n => n.props?.role === 'alert')), '请输入分钟数（1–180）');

    // Typing clears error; valid custom value submits and closes sheet
    const inputAfterError = find(tree, n => n.type === 'input' && n.props?.['aria-label'] === '自定义定时分钟数');
    inputAfterError.props.onChange({ target: { value: '25' } });
    tree = h.render(baseProps);
    assert.equal(find(tree, n => n.props?.role === 'alert'), undefined);
    find(tree, n => n.type === 'form').props.onSubmit({ preventDefault() {} });
    assert.deepEqual(started, [25]);
    tree = h.render(baseProps);
    assert.equal(find(tree, n => n.props?.['data-testid'] === 'mobile-sleep-timer-sheet'), undefined);

    // Active countdown state renders pill, "重设", and "取消定时"
    const activeProps = {
        ...baseProps,
        sleepTimer: { mode: 'countdown', deadline: 100000, remainingSeconds: 900 },
        activePresetMinutes: 15,
    };
    tree = h.render(activeProps);
    const activeTrigger = find(tree, n => n.props?.['data-testid'] === 'mobile-sleep-timer-trigger');
    assert.equal(textOf(activeTrigger), '15:00');
    activeTrigger.props.onClick({ stopPropagation() {} });
    tree = h.render(activeProps);
    assert.equal(textOf(find(tree, n => n.props?.['data-testid'] === 'mobile-sleep-timer-header-status')), '剩余 15:00');
    assert.equal(find(tree, n => n.props?.['data-testid'] === 'sleep-timer-preset-15').props['aria-pressed'], true);
    assert.equal(textOf(find(tree, n => n.props?.['data-testid'] === 'sleep-timer-custom-submit')), '重设');
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'sleep-timer-cancel'));

    // Select preset 30
    find(tree, n => n.props?.['data-testid'] === 'sleep-timer-preset-30').props.onClick();
    assert.deepEqual(started, [25, 30]);
    tree = h.render(activeProps);
    assert.equal(find(tree, n => n.props?.['data-testid'] === 'mobile-sleep-timer-sheet'), undefined);

    // Reopen and select end-of-track
    find(tree, n => n.props?.['data-testid'] === 'mobile-sleep-timer-trigger').props.onClick({ stopPropagation() {} });
    tree = h.render(activeProps);
    find(tree, n => n.props?.['data-testid'] === 'sleep-timer-track-end').props.onClick();
    assert.equal(trackEndCalls, 1);

    // Track-end state shows Check icon and cancels properly
    const trackEndProps = { ...baseProps, sleepTimer: { mode: 'track-end' } };
    tree = h.render(trackEndProps);
    assert.equal(textOf(find(tree, n => n.props?.['data-testid'] === 'mobile-sleep-timer-trigger')), '播完本首');
    find(tree, n => n.props?.['data-testid'] === 'mobile-sleep-timer-trigger').props.onClick({ stopPropagation() {} });
    tree = h.render(trackEndProps);
    const trackEndBtn = find(tree, n => n.props?.['data-testid'] === 'sleep-timer-track-end');
    assert.equal(trackEndBtn.props['aria-pressed'], true);
    assert.ok(find(trackEndBtn, n => n.type === 'icon-Check'));
    find(tree, n => n.props?.['data-testid'] === 'sleep-timer-cancel').props.onClick();
    assert.equal(cancelCalls, 1);
    tree = h.render(trackEndProps);
    assert.equal(find(tree, n => n.props?.['data-testid'] === 'mobile-sleep-timer-sheet'), undefined);
});

test('syntax: all changed mobile TypeScript modules transpile cleanly without errors', () => {
    for (const file of ['mobileSleepTimer.ts', 'MobilePlayer.tsx', 'MobileNavBar.tsx', 'MobileLayout.tsx']) {
        const result = ts.transpileModule(source(file), {
            fileName: file,
            reportDiagnostics: true,
            compilerOptions: {
                target: ts.ScriptTarget.ES2022,
                module: ts.ModuleKind.ESNext,
                jsx: ts.JsxEmit.ReactJSX,
            },
        });
        const errors = (result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error);
        assert.deepEqual(errors, [], `${file} syntax errors`);
    }
});
