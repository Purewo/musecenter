import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(root, '../..');
const require = createRequire(path.join(frontendRoot, 'package.json'));
const ts = require('typescript');
const { build } = require('esbuild');

async function loadTs(relativeToFrontend) {
    const result = await build({
        absWorkingDir: frontendRoot,
        entryPoints: [relativeToFrontend],
        bundle: true,
        platform: 'node',
        format: 'cjs',
        write: false,
    });
    const mod = { exports: {} };
    new Function('module', 'exports', result.outputFiles[0].text)(mod, mod.exports);
    return mod.exports;
}

const helpers = await loadTs('components/desktopLyrics/lyricsDialogHelpers.ts');
const {
    resolveExistingLyricsStatus,
    analyzeLyricsDraft,
    formatLyricsTimestamp,
    formatByteSize,
    getSaveActionLabel,
} = helpers;

// Compile DesktopLyricsDialog and DesktopLyricsPreview with isolated React/hook stubs (no browser/DOM).
function loadDialogModule() {
    const dialogSource = readFileSync(path.join(frontendRoot, 'components/DesktopLyricsDialog.tsx'), 'utf8');
    const previewSource = readFileSync(path.join(frontendRoot, 'components/desktopLyrics/DesktopLyricsPreview.tsx'), 'utf8');

    const compile = (src, fileName) =>
        ts.transpileModule(src, {
            fileName,
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                jsx: ts.JsxEmit.React,
                esModuleInterop: true,
                target: ts.ScriptTarget.ES2022,
            },
        }).outputText;

    const fakeReact = {
        createElement: (type, props, ...children) => ({ type, props: { ...(props || {}), children } }),
        Fragment: Symbol.for('react.fragment'),
        useEffect() {},
        useId: () => 'test-id',
        useMemo: fn => fn(),
        useRef: init => ({ current: init }),
        useState: init => {
            if (init === 'edit') return [globalThis.__desktopLyricsTab || 'edit', v => { globalThis.__desktopLyricsTab = v; }];
            if (init === false) return [globalThis.__desktopLyricsDragging || false, v => { globalThis.__desktopLyricsDragging = v; }];
            return [init, () => {}];
        },
    };

    const fakeIcons = new Proxy({}, {
        get: (_, name) => props => ({ type: `Icon:${String(name)}`, props }),
    });

    const previewMod = { exports: {} };
    new Function('require', 'exports', compile(previewSource, 'DesktopLyricsPreview.tsx'))(
        name => {
            if (name === 'react') return fakeReact;
            if (name === 'lucide-react') return fakeIcons;
            if (name === './lyricsDialogHelpers') return helpers;
            return require(name);
        },
        previewMod.exports,
    );

    const dialogMod = { exports: {} };
    new Function('require', 'exports', compile(dialogSource, 'DesktopLyricsDialog.tsx'))(
        name => {
            if (name === 'react') return fakeReact;
            if (name === 'react-dom') return { createPortal: child => child };
            if (name === 'lucide-react') return fakeIcons;
            if (name === '../contexts/ManualLyricsContext') return { useManualLyrics: () => globalThis.__desktopEditor };
            if (name === '../hooks/useSongLyrics') return { useSongLyrics: target => globalThis.__desktopSongLyrics(target) };
            if (name === '../utils/apiClient') return { resolveFileUrl: url => (url ? `resolved:${url}` : '') };
            if (name === './common/LazyImage') return { LazyImage: props => ({ type: 'LazyImage', props }) };
            if (name === './desktopLyrics/DesktopLyricsPreview') return previewMod.exports;
            if (name === './desktopLyrics/lyricsDialogHelpers') return helpers;
            return require(name);
        },
        dialogMod.exports,
    );

    return dialogMod.exports.DesktopLyricsDialog;
}

const DesktopLyricsDialog = loadDialogModule();
globalThis.document = { body: {}, activeElement: null };

function collectNodes(node) {
    if (!node || typeof node !== 'object') return [];
    if (Array.isArray(node)) return node.flatMap(collectNodes);
    const out = [node];
    if (typeof node.type === 'function') {
        out.push(...collectNodes(node.type(node.props || {})));
    }
    if (node.props?.children) {
        out.push(...collectNodes(node.props.children));
    }
    return out;
}

function makeEditor(overrides = {}) {
    return {
        canEdit: true,
        target: { id: '42', song_id: '42', title: '晴天', artist: '周杰伦', coverUrl: '/api/covers/42.jpg' },
        text: '[00:01.00]故事的小黄花',
        file: null,
        phase: 'editing',
        error: null,
        close() {},
        save: async () => true,
        setText() {},
        selectFile: async () => {},
        ...overrides,
    };
}

function renderDialog(editorOverrides = {}, lyricsState = { loading: false, error: null, data: { status: 'not_found', lrcContent: null, source: null, format: 'none' } }, opts = {}) {
    globalThis.__desktopLyricsTab = opts.tab || 'edit';
    globalThis.__desktopLyricsDragging = Boolean(opts.dragging);
    globalThis.__desktopEditor = makeEditor(editorOverrides);
    globalThis.__desktopSongLyrics = target => (target ? lyricsState : { loading: false, error: null, data: null });
    return DesktopLyricsDialog();
}

test('resolveExistingLyricsStatus distinguishes found, none, and unknown without fabricating state', () => {
    assert.equal(resolveExistingLyricsStatus({ loading: true, error: null, data: null }), 'unknown');
    assert.equal(resolveExistingLyricsStatus({ loading: false, error: 'network error', data: null }), 'unknown');
    assert.equal(resolveExistingLyricsStatus({ loading: false, error: null, data: null }), 'unknown');
    assert.equal(resolveExistingLyricsStatus({ loading: false, error: null, data: { status: 'not_found', lrcContent: null, source: null, format: 'none' } }), 'none');
    assert.equal(resolveExistingLyricsStatus({ loading: false, error: null, data: { status: 'found', lrcContent: '   ', source: 'Manual', format: 'text' } }), 'none');
    assert.equal(resolveExistingLyricsStatus({ loading: false, error: null, data: { status: 'found', lrcContent: '[00:01.00]hello', source: 'Manual', format: 'lrc' } }), 'has_lyrics');
});

test('analyzeLyricsDraft detects empty, synced LRC, plain text, and 500 KiB limit', () => {
    const empty = analyzeLyricsDraft('   \n ');
    assert.equal(empty.hasContent, false);
    assert.equal(empty.mode, 'empty');

    const synced = analyzeLyricsDraft('[00:10.50][00:02.00]Chorus\n[00:05.00]Verse');
    assert.equal(synced.mode, 'synced');
    assert.equal(synced.lineCount, 3);
    assert.deepEqual(synced.syncedLines.map(l => l.time), [2, 5, 10.5]);

    const plain = analyzeLyricsDraft('First line\n\nSecond line');
    assert.equal(plain.mode, 'plain');
    assert.equal(plain.lineCount, 2);

    const oversized = analyzeLyricsDraft('a'.repeat(500 * 1024 + 1));
    assert.equal(oversized.exceedsLimit, true);
    assert.equal(formatLyricsTimestamp(65.8), '01:05');
    assert.equal(formatByteSize(512), '512 B');
    assert.equal(formatByteSize(2048), '2.0 KiB');
});

test('getSaveActionLabel reflects phase and real existing-lyrics state', () => {
    assert.equal(getSaveActionLabel('reading', 'none'), '读取中…');
    assert.equal(getSaveActionLabel('saving', 'has_lyrics'), '保存中…');
    assert.equal(getSaveActionLabel('editing', 'has_lyrics'), '替换并保存');
    assert.equal(getSaveActionLabel('editing', 'none'), '保存歌词');
    assert.equal(getSaveActionLabel('editing', 'unknown'), '保存歌词');
});

test('DesktopLyricsDialog hides when non-admin, closed, or no target', () => {
    assert.equal(renderDialog({ canEdit: false }), null);
    assert.equal(renderDialog({ target: null }), null);
    assert.equal(renderDialog({ phase: 'closed' }), null);
});

test('DesktopLyricsDialog renders real song header, light-theme geometry, no checkbox, and direct save(true)', () => {
    let savedWith;
    const tree = renderDialog({ save: async confirmed => { savedWith = confirmed; return true; } });
    const all = collectNodes(tree);
    const serialized = JSON.stringify(tree);

    assert.match(serialized, /补充歌词/);
    assert.match(serialized, /晴天 · 周杰伦/);
    assert.match(serialized, /max-w-\[560px\]/);
    assert.match(serialized, /rounded-\[28px\]/);
    assert.match(serialized, /rounded-\[18px\]/);

    const cover = all.find(n => n.type === 'LazyImage');
    assert.equal(cover.props.src, 'resolved:/api/covers/42.jpg');

    // No mandatory confirmation checkbox
    const checkboxes = all.filter(n => n.type === 'input' && n.props?.type === 'checkbox');
    assert.equal(checkboxes.length, 0);

    // No false replacement banner when lyrics are not_found
    assert.doesNotMatch(serialized, /当前歌曲已有歌词/);

    const saveBtn = all.find(n => n.type === 'button' && JSON.stringify(n.props.children).includes('保存歌词'));
    assert.ok(saveBtn);
    assert.equal(saveBtn.props.disabled, false);
    saveBtn.props.onClick();
    assert.equal(savedWith, true);
});

test('DesktopLyricsDialog shows replacement warning and label ONLY when real lyrics exist', () => {
    const unknownTree = renderDialog({}, { loading: true, error: null, data: null });
    assert.doesNotMatch(JSON.stringify(unknownTree), /当前歌曲已有歌词/);
    assert.match(JSON.stringify(unknownTree), /保存歌词/);

    const existingTree = renderDialog({}, {
        loading: false,
        error: null,
        data: { status: 'found', lrcContent: '[00:01.00]old', source: 'Manual', format: 'lrc' },
    });
    const text = JSON.stringify(existingTree);
    assert.match(text, /当前歌曲已有歌词，保存后将替换现有内容/);
    assert.match(text, /替换并保存/);
});

test('DesktopLyricsDialog wires file select, drag-drop, file strip remove, clear, preview, error, busy, and saved states', () => {
    let selectedFile = null;
    let setTextCalls = [];
    const mockFile = { name: '晴天.lrc', size: 1536 };

    const tree = renderDialog({
        file: mockFile,
        error: '上传失败，请重试',
        selectFile: async f => { selectedFile = f; },
        setText: v => setTextCalls.push(v),
    });
    const all = collectNodes(tree);

    // File input selection
    const fileInput = all.find(n => n.type === 'input' && n.props?.type === 'file');
    assert.equal(fileInput.props.accept, '.lrc,.txt');
    const fakeEventTarget = { files: [mockFile], value: 'C:\\fakepath\\晴天.lrc' };
    fileInput.props.onChange({ target: fakeEventTarget });
    assert.equal(selectedFile, mockFile);
    assert.equal(fakeEventTarget.value, '');

    // Drag-and-drop selection
    selectedFile = null;
    const dropzone = all.find(n => n.type === 'button' && typeof n.props?.onDrop === 'function');
    assert.ok(dropzone);
    dropzone.props.onDrop({
        preventDefault() {},
        stopPropagation() {},
        dataTransfer: { files: [mockFile] },
    });
    assert.equal(selectedFile, mockFile);

    // Selected file strip & remove
    assert.match(JSON.stringify(tree), /晴天\.lrc/);
    const removeBtn = all.find(n => n.type === 'button' && n.props?.['aria-label'] === '移除已选文件');
    assert.ok(removeBtn);
    removeBtn.props.onClick();
    assert.equal(setTextCalls.at(-1), '');

    // Clear button
    const clearBtn = all.find(n => n.type === 'button' && JSON.stringify(n.props.children).includes('清空'));
    assert.ok(clearBtn);
    clearBtn.props.onClick();
    assert.equal(setTextCalls.at(-1), '');

    // Error alert preserves textarea content
    assert.ok(all.find(n => n.props?.role === 'alert'));
    const textarea = all.find(n => n.type === 'textarea');
    assert.equal(textarea.props.value, '[00:01.00]故事的小黄花');

    // Preview tab renders parsed synced lyrics
    const previewTree = renderDialog({}, undefined, { tab: 'preview' });
    const previewText = JSON.stringify(previewTree);
    assert.match(previewText, /00:01/);
    assert.match(previewText, /故事的小黄花/);

    // Busy disables controls
    for (const phase of ['reading', 'saving']) {
        const busyNodes = collectNodes(renderDialog({ phase }));
        for (const control of busyNodes.filter(n => ['button', 'input', 'textarea'].includes(n.type))) {
            assert.equal(control.props.disabled, true, `expected disabled during ${phase}`);
        }
    }

    // Saved shows status and 完成 button
    const savedTree = renderDialog({ phase: 'saved' });
    const savedNodes = collectNodes(savedTree);
    assert.ok(savedNodes.find(n => n.props?.role === 'status'));
    assert.equal(savedNodes.find(n => n.type === 'textarea'), undefined);
    assert.ok(savedNodes.find(n => n.type === 'button' && JSON.stringify(n.props.children).includes('完成')));
});

test('desktop lyrics modules transpile with zero TypeScript syntax errors', () => {
    const files = [
        'components/DesktopLyricsDialog.tsx',
        'components/desktopLyrics/DesktopLyricsPreview.tsx',
        'components/desktopLyrics/lyricsDialogHelpers.ts',
    ];
    for (const file of files) {
        const result = ts.transpileModule(readFileSync(path.join(frontendRoot, file), 'utf8'), {
            fileName: file,
            reportDiagnostics: true,
            compilerOptions: {
                jsx: ts.JsxEmit.ReactJSX,
                target: ts.ScriptTarget.ES2022,
                module: ts.ModuleKind.ESNext,
            },
        });
        const errors = (result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error);
        assert.deepEqual(errors, [], `transpile errors in ${file}`);
    }
});
