import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import React from 'react';
import ts from 'typescript';

// Component wiring only: no DOM/browser, storage, player or network execution.
const source = fs.readFileSync(new URL('./MobileProfile.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
assert.equal(compiled.diagnostics?.length, 0);

function harness(enabled = true) {
    let mode = enabled, open = false, logoutCount = 0;
    const changes = [];
    const hooks = { ...React, useState: () => [null, () => {}], useEffect: () => {} };
    const exports = {};
    vm.runInNewContext(compiled.outputText, { exports, require(name) {
        if (name === 'react') return { ...hooks, default: hooks };
        if (name === 'lucide-react') return { Settings: 'settings-icon', Crown: 'crown-icon', ChevronRight: 'chevron-icon', LogOut: 'logout-icon' };
        if (name.endsWith('/ProfileCollectionGrid')) return { ProfileCollectionGrid: 'collection-grid' };
        if (name.endsWith('/apiClient')) return { apiClient: { logout() { logoutCount++; } } };
        if (name.endsWith('/SettingsNavigationContext')) return { useSettingsNavigation: () => ({ isSettingsOpen: open, onOpenSettings() { open = true; } }) };
        if (name.endsWith('/usePlaybackTransportMode')) return { usePlaybackTransportMode: () => ({ isProxyEnabled: mode, setProxyEnabled(value) { changes.push(value); mode = value; return { saved: true }; } }) };
        throw new Error(`Unexpected dependency: ${name}`);
    } });
    const render = () => exports.MobileProfile({ profileData: { session: { status: 'not_authenticated' }, collections: [], refresh() {}, retryIdentity() {} }, onProfileCollection() {} });
    return { render, changes, get logoutCount() { return logoutCount; } };
}
function nodes(tree) {
    if (!tree || typeof tree !== 'object') return [];
    return [tree, ...React.Children.toArray(tree.props?.children).flatMap(nodes)];
}

test('gear delegates to shared dialog navigation and exposes open state', () => {
    const h = harness();
    const gear = nodes(h.render()).find(n => n.props['aria-haspopup'] === 'dialog');
    assert.equal(gear.props.type, 'button');
    assert.equal(gear.props['aria-label'], '打开设置');
    assert.equal(gear.props['aria-expanded'], false);
    gear.props.onClick();
    assert.equal(nodes(h.render()).find(n => n.props['aria-haspopup'] === 'dialog').props['aria-expanded'], true);
    assert.ok(!source.includes('SettingsModal'));
});

test('switch reflects shared preference in both directions with linked accessible copy', () => {
    for (const initial of [true, false]) {
        const h = harness(initial);
        let all = nodes(h.render());
        const control = all.find(n => n.props.role === 'switch');
        assert.equal(control.props['aria-checked'], initial);
        assert.equal(control.props.type, 'button');
        assert.equal(all.find(n => n.props.id === control.props['aria-labelledby']).props.children, '中转播放模式');
        assert.equal(all.find(n => n.props.id === control.props['aria-describedby']).props.children, '播放不畅时可尝试开启');
        control.props.onClick();
        assert.deepEqual(h.changes, [!initial]);
        assert.equal(nodes(h.render()).find(n => n.props.role === 'switch').props['aria-checked'], !initial);
    }
});

test('mobile targets/safe-area declarations and existing collection/logout wiring remain', () => {
    const h = harness();
    const tree = h.render(), all = nodes(tree);
    assert.match(tree.props.className, /env\(safe-area-inset-top\)/);
    assert.match(tree.props.className, /env\(safe-area-inset-bottom\)/);
    for (const n of all.filter(n => n.props.role === 'switch' || n.props['aria-haspopup'] === 'dialog')) {
        assert.match(n.props.className, /min-h-11/);
        assert.match(n.props.className, /focus-visible:ring-2/);
    }
    assert.ok(all.some(n => n.type === 'collection-grid'));
    all.find(n => n.type === 'button' && React.Children.toArray(n.props.children).some(c => typeof c === 'string' && c.includes('退出登录'))).props.onClick();
    assert.equal(h.logoutCount, 1);
});
