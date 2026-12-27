import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import React from 'react';
import ts from 'typescript';

// Focused non-browser verification for Issue #1 (SourcePosterGallery / CloudSourceGrid)
// and Issue #2 (SettingsModal password entry).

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

function collectNodes(tree, stopTypes = new Set()) {
    if (!tree || typeof tree !== 'object') return [];
    if (Array.isArray(tree)) return tree.flatMap(n => collectNodes(n, stopTypes));
    const props = tree.props || {};
    const extra = [];
    if (typeof tree.type === 'function' && !stopTypes.has(tree.type)) {
        extra.push(...collectNodes(tree.type(props), stopTypes));
    }
    if (props.fallback) extra.push(...collectNodes(props.fallback, stopTypes));
    return [tree, ...React.Children.toArray(props.children).flatMap(n => collectNodes(n, stopTypes)), ...extra];
}

function textContent(node) {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (!node || typeof node !== 'object') return '';
    if (Array.isArray(node)) return node.map(textContent).join('');
    return React.Children.toArray(node.props?.children).map(textContent).join('');
}

function loadSourcePosterGallery() {
    const { outputText } = compileTsx('./SourcePosterGallery.tsx');
    const exports = {};
    const LazyImageStub = props => React.createElement('lazy-image', props);
    const MusicIcon = props => React.createElement('music-icon', props);
    vm.runInNewContext(outputText, {
        exports,
        require(name) {
            if (name === 'react') return { ...React, default: React };
            if (name === 'lucide-react') return { Music: MusicIcon };
            if (name === '../common/LazyImage') return { LazyImage: LazyImageStub };
            throw new Error(`Unexpected dependency in SourcePosterGallery: ${name}`);
        },
    });
    return { ...exports, LazyImageStub, MusicIcon };
}

test('Issue #1: empty cover path renders stable colorful placeholder per sourceKey', () => {
    const { SourcePosterGallery, getSourcePosterPalette, SOURCE_POSTER_PALETTES, LazyImageStub, MusicIcon } = loadSourcePosterGallery();

    const paletteA1 = getSourcePosterPalette('src-alpha');
    const paletteA2 = getSourcePosterPalette('src-alpha');
    assert.deepEqual(paletteA1, paletteA2);

    // Reordering source list must not change assigned palette for any source
    const ids = ['src-alpha', 'src-beta', 'src-gamma', 'src-delta', 'src-epsilon', 'src-zeta', 'nas-home', 'webdav-1'];
    const forward = new Map(ids.map(id => [id, getSourcePosterPalette(id).id]));
    const reversed = new Map([...ids].reverse().map(id => [id, getSourcePosterPalette(id).id]));
    for (const id of ids) {
        assert.equal(forward.get(id), reversed.get(id));
    }
    // Multiple distinct sources should produce varied colors
    assert.ok(new Set(forward.values()).size >= 3, 'Expected varied palette colors across different sources');
    assert.ok(SOURCE_POSTER_PALETTES.length >= 6);

    const tree = SourcePosterGallery({ songs: [], sourceKey: 'src-alpha' });
    const all = collectNodes(tree, new Set([LazyImageStub, MusicIcon]));
    const face = all.find(n => n.props?.['data-poster-placeholder'] === paletteA1.id);
    assert.ok(face, 'Empty cover state should render colorful placeholder face');
    assert.ok(face.props.className.includes(paletteA1.surfaceClassName));
    assert.ok(!all.some(n => n.type === LazyImageStub), 'Empty cover state should not mount LazyImage');
});

test('Issue #1: valid covers preserve LazyImage and pass matching colorful fallback for load errors', () => {
    const { SourcePosterGallery, getSourcePosterPalette, LazyImageStub, MusicIcon } = loadSourcePosterGallery();
    const songs = [
        { id: '1', title: 'A', artist: 'X', coverUrl: 'https://example.com/1.jpg' },
        { id: '2', title: 'B', artist: 'Y', coverUrl: 'https://example.com/2.jpg' },
        { id: '3', title: 'C', artist: 'Z', coverUrl: 'https://example.com/1.jpg' }, // duplicate
    ];
    const palette = getSourcePosterPalette('src-with-covers');
    const tree = SourcePosterGallery({ songs, sourceKey: 'src-with-covers' });
    const all = collectNodes(tree, new Set([LazyImageStub, MusicIcon]));
    const lazyImages = all.filter(n => n.type === LazyImageStub);

    // 2 unique covers rendered directly in the fan (no clipped reflection duplicates)
    assert.equal(lazyImages.length, 2);
    assert.deepEqual(
        new Set(lazyImages.map(n => n.props.src)),
        new Set(['https://example.com/1.jpg', 'https://example.com/2.jpg']),
    );
    assert.ok(!all.some(n => typeof n.props?.className === 'string' && n.props.className.includes('-scale-y-100')));

    // Main image fallback renders PosterPlaceholderFace with the source's stable palette
    for (const img of lazyImages) {
        const fallbackRendered = typeof img.props.fallback?.type === 'function'
            ? img.props.fallback.type(img.props.fallback.props)
            : img.props.fallback;
        assert.equal(fallbackRendered.props['data-poster-placeholder'], palette.id);
        assert.ok(fallbackRendered.props.className.includes(palette.surfaceClassName));
    }
});

test('Plan B: three unique covers fan out with upright front center and outward-tilted side covers', () => {
    const { SourcePosterGallery, LazyImageStub, MusicIcon } = loadSourcePosterGallery();
    const songs = [
        { id: '1', title: 'Center', artist: 'A', coverUrl: 'https://example.com/center.jpg' },
        { id: '2', title: 'Left', artist: 'B', coverUrl: 'https://example.com/left.jpg' },
        { id: '3', title: 'Right', artist: 'C', coverUrl: 'https://example.com/right.jpg' },
        { id: '4', title: 'Extra', artist: 'D', coverUrl: 'https://example.com/extra.jpg' },
    ];
    const tree = SourcePosterGallery({ songs, sourceKey: 'src-fan-3' });
    const all = collectNodes(tree, new Set([LazyImageStub, MusicIcon]));
    const left = all.find(n => n.props?.['data-poster-slot'] === 'left');
    const center = all.find(n => n.props?.['data-poster-slot'] === 'center');
    const right = all.find(n => n.props?.['data-poster-slot'] === 'right');

    assert.ok(left && center && right, 'Expected left, center, and right fan slots');
    assert.ok(center.props.className.includes('z-30') && center.props.className.includes('rotate-0'));
    assert.ok(left.props.className.includes('z-10') && left.props.className.includes('-rotate-'));
    assert.ok(right.props.className.includes('z-20') && right.props.className.includes('rotate-'));

    const centerImg = collectNodes(center, new Set([LazyImageStub])).find(n => n.type === LazyImageStub);
    assert.equal(centerImg?.props?.src, 'https://example.com/center.jpg');
});

test('Issue #1 & Plan B: CloudSourceGrid renders light card, hover/focus action capsule, and preserves interactions', () => {
    const { source, outputText } = compileTsx('./CloudSourceGrid.tsx');
    assert.match(source, /<SourcePosterGallery\s+songs=\{previews\}\s+sourceKey=\{source\.id \|\| source\.name\}\s*\/>/);
    assert.ok(!source.includes('pt-14'), 'Large top padding should be removed');

    const iconStub = name => props => React.createElement(name, props);
    const posterStub = props => React.createElement('source-poster-gallery', props);
    const reactHooks = {
        ...React,
        useState(init) {
            return [typeof init === 'function' ? init() : init, () => {}];
        },
        useEffect() {},
    };
    const exports = {};
    vm.runInNewContext(outputText, {
        exports,
        require(name) {
            if (name === 'react') return { ...reactHooks, default: reactHooks };
            if (name === 'lucide-react') {
                return new Proxy({}, { get: (_, prop) => iconStub(`icon-${String(prop)}`) });
            }
            if (name === '../../utils/apiClient') {
                return { apiClient: { getLibrarySongs: async () => ({ list: [] }) }, mapApiSongToSong: x => x };
            }
            if (name === './SourcePosterGallery') {
                return { SourcePosterGallery: posterStub, uniqueSourcePosters: xs => xs.slice(0, 3) };
            }
            throw new Error(`Unexpected dependency in CloudSourceGrid: ${name}`);
        },
    });

    const selected = [];
    const scanned = [];
    const deleted = [];
    const longName = '家庭NAS无损音乐库-古典交响与爵士收藏合集-2026年度归档超长节点名称';
    const tree = exports.CloudSourceGrid({
        storageSources: [
            { id: 'src-1', name: longName, type: 'smb', status: 'connected', config: {} },
            { id: 'src-2', name: '故障节点', type: 'webdav', status: 'error', last_error: '连接超时', config: {} },
        ],
        onSelectSource: id => selected.push(id),
        onAddSource: () => {},
        onDeleteSource: (id, e) => deleted.push({ id, hasEvent: !!e }),
        onScanSource: id => scanned.push(id),
        isScanning: true,
        scanProgress: { count: 42, current: '01-Nocturne.flac', sourceId: 'src-1' },
        deletingId: 'src-2',
        onLegacyWebDavSelect: () => {},
        onLegacyWebDavConfig: () => {},
        legacyConfigUrl: '',
    });

    const all = collectNodes(tree, new Set([posterStub]));
    const sourceGrid = all.find(n => n.props?.['data-source-grid'] === 'true');
    assert.ok(sourceGrid, 'Expected storage source grid container');
    assert.ok(
        sourceGrid.props.className.includes('grid-cols-[repeat(auto-fill,minmax(min(100%,260px),288px))]')
            && sourceGrid.props.className.includes('gap-5'),
        'Storage source grid should cap card tracks to 288px and allow narrow shrinkage',
    );
    const card1 = all.find(n => n.props?.['data-source-card'] === 'src-1');
    const card2 = all.find(n => n.props?.['data-source-card'] === 'src-2');
    assert.ok(card1 && card2, 'Expected both storage source cards to render');
    assert.ok(
        card1.props.className.includes('bg-white/65')
            && card1.props.className.includes('backdrop-blur-sm')
            && card1.props.className.includes('w-full')
            && card1.props.className.includes('max-w-[288px]')
            && card1.props.className.includes('min-w-0'),
    );

    const card1Nodes = collectNodes(card1, new Set([posterStub]));
    const openBtn = card1Nodes.find(n => n.type === 'button' && n.props?.['aria-label'] === `打开存储节点 ${longName}`);
    const scanBtn = card1Nodes.find(n => n.type === 'button' && n.props?.title === '扫描数据源');
    const delBtn1 = card1Nodes.find(n => n.type === 'button' && n.props?.title === '移除数据源');
    const heading = card1Nodes.find(n => n.type === 'h3');
    const capsule1 = card1Nodes.find(n => n.props?.['data-source-actions-capsule'] === 'true');
    assert.ok(openBtn && scanBtn && delBtn1 && heading && capsule1);
    assert.ok(heading.props.className.includes('text-center') && heading.props.className.includes('line-clamp-2'));
    assert.equal(heading.props.title, longName);
    // Active scan keeps capsule visible and shows progress
    assert.ok(capsule1.props.className.includes('opacity-100'));
    assert.ok(textContent(card1).includes('42') && textContent(card1).includes('01-Nocturne.flac'));

    openBtn.props.onClick();
    let stopped = false;
    scanBtn.props.onClick({ stopPropagation() { stopped = true; } });
    delBtn1.props.onClick({ stopPropagation() {} });
    assert.deepEqual(selected, ['src-1']);
    assert.deepEqual(scanned, ['src-1']);
    assert.equal(stopped, true);
    assert.deepEqual(deleted, [{ id: 'src-1', hasEvent: true }]);

    // Card 2: deleting state disables delete button, error message preserved
    const card2Nodes = collectNodes(card2, new Set([posterStub]));
    const delBtn2 = card2Nodes.find(n => n.type === 'button' && n.props?.title === '移除数据源');
    assert.equal(delBtn2.props.disabled, true);
    assert.ok(textContent(card2).includes('连接超时'));

    // Idle card uses hover/focus-within reveal on hover-capable devices while staying usable on no-hover devices
    const idleTree = exports.CloudSourceGrid({
        storageSources: [{ id: 'src-idle', name: '普通节点', type: 'local', status: 'connected', config: {} }],
        onSelectSource: () => {},
        onAddSource: () => {},
        onDeleteSource: () => {},
        onScanSource: () => {},
        isScanning: false,
        scanProgress: { count: 0, current: '', sourceId: '' },
        deletingId: null,
        onLegacyWebDavSelect: () => {},
        onLegacyWebDavConfig: () => {},
        legacyConfigUrl: '',
    });
    const idleCapsule = collectNodes(idleTree, new Set([posterStub])).find(
        n => n.props?.['data-source-actions-capsule'] === 'true',
    );
    assert.ok(idleCapsule.props.className.includes('opacity-100'));
    assert.ok(idleCapsule.props.className.includes('[@media(hover:hover)]:opacity-0'));
    assert.ok(idleCapsule.props.className.includes('[@media(hover:hover)]:group-hover:opacity-100'));
    assert.ok(idleCapsule.props.className.includes('[@media(hover:hover)]:group-focus-within:opacity-100'));
});

test('Issue #2: SettingsModal renders static 修改密码 section without disclosure controls and keeps password form/API', async () => {
    const { source, outputText } = compileTsx('../SettingsModal.tsx');
    assert.ok(!source.includes('账号与安全'), 'Old 账号与安全 label should be removed');

    const changeCalls = [];
    const toasts = [];
    let stateValues = ['general', false, 'old-pass', 'new-pass-123', false];
    let stateIndex = 0;
    const hooks = {
        ...React,
        useId: () => 'settings-id',
        useRef: init => ({ current: init }),
        useEffect: () => {},
        useCallback: fn => fn,
        useState(init) {
            const idx = stateIndex++;
            const initial = typeof init === 'function' ? init() : init;
            const value = idx < stateValues.length ? stateValues[idx] : initial;
            return [value, v => { stateValues[idx] = v; }];
        },
    };
    const exports = {};
    vm.runInNewContext(outputText, {
        exports,
        setTimeout: () => 0,
        require(name) {
            if (name === 'react') return { ...hooks, default: hooks };
            if (name === 'lucide-react') return { X: 'x-icon', Key: 'key-icon', Loader2: 'loader-icon' };
            if (name === '../hooks/usePlaybackTransportMode') return { usePlaybackTransportMode: () => ({ isProxyEnabled: false, setProxyEnabled() {} }) };
            if (name === '../utils/apiClient') return { apiClient: { async changePassword(o, n) { changeCalls.push([o, n]); }, logout() {} } };
            if (name === '../contexts/ToastContext') return { useToast: () => ({ showToast(msg, type) { toasts.push([msg, type]); } }) };
            if (name === './mcp/McpSettingsPanel') return { McpSettingsPanel: 'mcp-settings-panel' };
            throw new Error(`Unexpected dependency in SettingsModal: ${name}`);
        },
    });

    const tree = exports.SettingsModal({ onClose() {} });
    const all = collectNodes(tree);
    assert.equal(all.some(n => n.type === 'details'), false, 'SettingsModal should not render <details>');
    assert.equal(all.some(n => n.type === 'summary'), false, 'SettingsModal should not render <summary>');

    const passwordSection = all.find(
        n => n.type === 'section' && n.props['aria-labelledby'] === 'settings-id-password-heading',
    );
    assert.ok(passwordSection, 'SettingsModal should render a static password <section>');

    const sectionNodes = collectNodes(passwordSection);
    const headingsInSection = sectionNodes.filter(n => n.type === 'h3');
    assert.equal(headingsInSection.length, 1, 'Password section should have a single <h3> heading');

    const heading = headingsInSection[0];
    assert.equal(heading.props.id, 'settings-id-password-heading');
    assert.equal(textContent(heading).trim(), '修改密码');
    assert.ok(collectNodes(heading).some(n => n.type === 'key-icon'), 'Heading should include Key icon');
    assert.ok(!String(heading.props.className || '').includes('cursor-pointer'), 'Heading should not look clickable');
    assert.equal(heading.props.onClick, undefined, 'Heading should not handle click toggle');
    assert.equal(heading.props.onKeyDown, undefined, 'Heading should not handle keyboard toggle');
    assert.equal(heading.props.tabIndex, undefined, 'Heading should not be keyboard focusable as a toggle');
    assert.equal(heading.props.role, undefined, 'Heading should keep native heading semantics');

    const sectionButtons = sectionNodes.filter(n => n.type === 'button');
    assert.equal(sectionButtons.length, 1, 'Password section should only contain the submit button');
    assert.equal(sectionButtons[0].props.type, 'submit');

    const passwordInputs = sectionNodes.filter(n => n.type === 'input');
    assert.equal(passwordInputs.length, 2, 'Password form should keep two password inputs');
    assert.deepEqual(
        passwordInputs.map(n => [n.props.type, n.props.autoComplete]),
        [['password', 'current-password'], ['password', 'new-password']],
    );

    const form = sectionNodes.find(n => n.type === 'form');
    assert.ok(form, 'Password form should be always rendered inside the password <section>');
    await form.props.onSubmit({ preventDefault() {} });
    assert.deepEqual(changeCalls, [['old-pass', 'new-pass-123']]);
    assert.equal(toasts[0]?.[1], 'success');
});
