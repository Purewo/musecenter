import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

const source = readFileSync(new URL('./SettingsModal.tsx', import.meta.url), 'utf8');
const { outputText, diagnostics } = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
assert.equal(diagnostics.length, 0);

// Render component elements with deterministic hooks and service doubles.
function renderSettings() {
    const exports = {};
    const changes = [];
    const toasts = [];
    const passwordChanges = [];
    const timers = [];
    let closeCount = 0;
    let logoutCount = 0;
    let proxyEnabled = false;
    let nextId = 0;
    let stateIndex = 0;
    const state = [];
    const hooks = {
        ...React,
        useId: () => 'setting-' + ++nextId,
        useRef: current => ({ current }),
        useEffect: () => {},
        useState(initial) {
            const index = stateIndex++;
            if (!(index in state)) state[index] = initial;
            return [state[index], value => { state[index] = value; }];
        },
    };
    vm.runInNewContext(outputText, {
        exports,
        setTimeout: (callback, delay) => timers.push({ callback, delay }),
        require(name) {
            if (name === 'react') return { ...hooks, default: hooks };
            if (name === 'lucide-react') return { X: 'x-icon', Key: 'key-icon', Loader2: 'loader-icon' };
            if (name.endsWith('/ToastContext')) return { useToast: () => ({ showToast: (...args) => toasts.push(args) }) };
            if (name.endsWith('/usePlaybackTransportMode')) {
                return { usePlaybackTransportMode: () => ({
                    isProxyEnabled: proxyEnabled,
                    setProxyEnabled(value) {
                        changes.push(value);
                        proxyEnabled = value;
                    },
                }) };
            }
            if (name.endsWith('/apiClient')) return { apiClient: {
                async changePassword(...args) { passwordChanges.push(args); },
                logout() { logoutCount++; },
            } };
            throw new Error('Unexpected dependency: ' + name);
        },
    });
    return {
        render() {
            nextId = 0;
            stateIndex = 0;
            return exports.SettingsModal({ onClose() { closeCount++; } });
        },
        changes,
        toasts,
        passwordChanges,
        timers,
        get closeCount() { return closeCount; },
        get logoutCount() { return logoutCount; },
    };
}

function nodes(element) {
    if (!React.isValidElement(element)) return [];
    return [element, ...React.Children.toArray(element.props.children).flatMap(nodes)];
}

test('settings uses one responsive dialog with a sidebar and a single scroll area', () => {
    const settings = renderSettings();
    const all = nodes(settings.render());
    const dialogs = all.filter(element => element.props.role === 'dialog');
    assert.equal(dialogs.length, 1);
    const dialog = dialogs[0];
    const title = all.find(element => element.type === 'h2');
    assert.equal(dialog.props['aria-labelledby'], title.props.id);
    assert.match(dialog.props.className, /sm:max-w-\[680px\].*md:max-w-\[840px\].*md:flex-row/);
    assert.match(dialog.props.className, /sm:h-\[min\(640px,85dvh\)\]/);
    assert.match(dialog.props.className, /max-h-\[90dvh\].*max-h-\[94dvh\]/);

    const [handle, sidebar, right] = React.Children.toArray(dialog.props.children);
    assert.match(handle.props.className, /sm:hidden/);
    assert.match(sidebar.props.className, /md:w-\[200px\]/);
    assert.equal(nodes(sidebar).find(element => element.type === 'span').props.children, '常规');
    const scrollAreas = all.filter(element => element.props.className?.includes('overflow-y-auto'));
    assert.equal(scrollAreas.length, 1);
    assert.ok(nodes(right).some(element => element.props === scrollAreas[0].props));
    assert.match(scrollAreas[0].props.className, /overscroll-contain.*env\(safe-area-inset-bottom\)/);
    assert.ok(nodes(scrollAreas[0]).some(element => element.type === 'details'));

    for (const [container, breakpoint] of [[sidebar, 'md:hidden'], [right, 'md:flex']]) {
        const button = nodes(container).find(element => element.props['aria-label'] === '关闭设置');
        assert.ok(nodes(container).some(element => element.props.className?.includes(breakpoint)
            && nodes(element).some(child => child.props === button.props)));
        assert.match(button.props.className, /min-h-11 min-w-11/);
        button.props.onClick();
    }
    assert.equal(settings.closeCount, 2);
});

test('settings keeps the existing playback toggle and password submission behavior', async () => {
    const settings = renderSettings();
    let all = nodes(settings.render());
    all.find(element => element.props.role === 'switch').props.onClick();
    assert.deepEqual(settings.changes, [true]);
    all = nodes(settings.render());
    assert.equal(all.find(element => element.props.role === 'switch').props['aria-checked'], true);
    assert.equal(all.find(element => element.type === 'summary').props.children, '账号与安全');
    const submit = () => nodes(settings.render()).find(element => element.type === 'form')
        .props.onSubmit({ preventDefault() {} });

    await submit();
    assert.equal(settings.toasts[0][1], 'warning');
    assert.deepEqual(settings.passwordChanges, []);
    all.find(element => element.props.autoComplete === 'current-password').props.onChange({ target: { value: 'fixture-old' } });
    all.find(element => element.props.autoComplete === 'new-password').props.onChange({ target: { value: 'fixture-new' } });
    await submit();
    assert.deepEqual(settings.passwordChanges, [['fixture-old', 'fixture-new']]);
    assert.equal(settings.toasts[1][1], 'success');
    assert.equal(settings.timers[0].delay, 1500);
    settings.timers[0].callback();
    assert.equal(settings.logoutCount, 1);
});
