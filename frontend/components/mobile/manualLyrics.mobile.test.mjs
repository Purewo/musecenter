import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(root, '../..');
const readFrontend = rel => readFileSync(path.join(frontendRoot, rel), 'utf8');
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
    assert.equal(result.diagnostics.length, 0, `${fileName} transpile diagnostics`);
    const exports = {};
    new Function('require', 'exports', result.outputText)(resolver, exports);
    return exports;
}

const lyricsMod = compileModule(readFrontend('utils/lyrics.ts'), 'lyrics.ts', name => require(name));
const lyricsStateMod = compileModule(readFrontend('utils/lyricsState.ts'), 'lyricsState.ts', name => require(name));
const helpersMod = compileModule(source('mobileLyricsHelpers.ts'), 'mobileLyricsHelpers.ts', name => {
    if (name === '../../utils/lyrics') return lyricsMod;
    if (name === '../../utils/lyricsState') return lyricsStateMod;
    return require(name);
});

const iconStub = name => () => ({ type: `icon-${name}`, props: {} });
const lucideStub = {
    CheckCircle2: iconStub('check'),
    FileText: iconStub('file'),
    Loader2: iconStub('loader'),
    Music: iconStub('music'),
    Trash2: iconStub('trash'),
    Upload: iconStub('upload'),
    X: iconStub('x'),
};

function createHarness({ editor, reader, tab = 'edit' }) {
    let currentTab = tab;
    let currentDragging = false;
    let currentCoverFailed = false;
    let songLyricsArg = undefined;
    let stateSlot = 0;

    const fakeReact = {
        createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
        Fragment: Symbol.for('react.fragment'),
        useEffect() {},
        useMemo: fn => fn(),
        useRef: () => ({ current: null }),
        useState(initial) {
            const idx = stateSlot++;
            if (idx === 0) return [currentTab, v => { currentTab = typeof v === 'function' ? v(currentTab) : v; }];
            if (idx === 1) return [currentDragging, v => { currentDragging = typeof v === 'function' ? v(currentDragging) : v; }];
            if (idx === 2) return [currentCoverFailed, v => { currentCoverFailed = typeof v === 'function' ? v(currentCoverFailed) : v; }];
            return [initial, () => {}];
        },
    };

    const mod = compileModule(source('MobileLyricsEditor.tsx'), 'MobileLyricsEditor.tsx', name => {
        if (name === 'react') return { ...fakeReact, default: fakeReact };
        if (name === 'react-dom') return { createPortal: child => child };
        if (name === 'lucide-react') return lucideStub;
        if (name === '../../contexts/ManualLyricsContext') return { useManualLyrics: () => editor };
        if (name === '../../hooks/useSongLyrics') return { useSongLyrics: song => { songLyricsArg = song; return reader; } };
        if (name === '../../utils/apiClient') return { resolveFileUrl: url => (url ? `/resolved${url.startsWith('/') ? url : `/${url}`}` : '') };
        if (name === '../../utils/generativeArt') return { generateCoverStyle: () => ({ background: 'linear-gradient(135deg,#60a5fa,#818cf8)' }) };
        if (name === './mobileLyricsHelpers') return helpersMod;
        return require(name);
    });

    globalThis.document = { body: {} };
    const render = () => {
        stateSlot = 0;
        return mod.MobileLyricsEditor();
    };
    return {
        render,
        getTab: () => currentTab,
        getSongLyricsArg: () => songLyricsArg,
    };
}

const nodes = node => {
    if (!node || typeof node !== 'object') return [];
    const raw = node.props?.children;
    const list = Array.isArray(raw) ? raw : raw !== undefined ? [raw] : [];
    return [node, ...list.flat(Infinity).flatMap(nodes)];
};
const find = (tree, predicate) => nodes(tree).find(predicate);
const findAll = (tree, predicate) => nodes(tree).filter(predicate);
const serialize = tree => JSON.stringify(tree);
const textOf = node => {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (!node || typeof node !== 'object') return '';
    const raw = node.props?.children;
    const list = Array.isArray(raw) ? raw : raw !== undefined ? [raw] : [];
    return list.flat(Infinity).map(textOf).join('');
};

function makeEditor(overrides = {}) {
    return {
        canEdit: true,
        target: { id: '12', song_id: '12', title: '夜曲', artist: '周杰伦', coverUrl: '/covers/12.jpg' },
        text: '[00:01.00]一群嗜血的蚂蚁',
        file: null,
        phase: 'editing',
        error: null,
        close() {},
        save() {},
        setText() {},
        selectFile() {},
        ...overrides,
    };
}

function makeReader(overrides = {}) {
    return {
        data: { status: 'not_found', lrcContent: null, source: null, format: 'none' },
        lines: [],
        plainText: '',
        loading: false,
        error: null,
        isSynced: false,
        refresh() {},
        ...overrides,
    };
}

test('helpers: existing lyrics status derives strictly from real data and never fabricates unknown state', () => {
    assert.equal(helpersMod.resolveExistingLyricsStatus(makeReader({ loading: true })), 'unknown');
    assert.equal(helpersMod.resolveExistingLyricsStatus(makeReader({ error: 'network error' })), 'unknown');
    assert.equal(helpersMod.resolveExistingLyricsStatus(makeReader({ data: null })), 'unknown');
    assert.equal(helpersMod.resolveExistingLyricsStatus(makeReader()), 'none');
    assert.equal(
        helpersMod.resolveExistingLyricsStatus(
            makeReader({
                data: { status: 'found', lrcContent: '[00:01.00]hello', source: 'manual', format: 'lrc' },
                lines: [{ time: 1, text: 'hello' }],
            }),
        ),
        'existing',
    );
    assert.equal(
        helpersMod.resolveExistingLyricsStatus(
            makeReader({
                data: { status: 'found', lrcContent: 'plain line', source: 'manual', format: 'text' },
                plainText: 'plain line',
            }),
        ),
        'existing',
    );
});

test('helpers: draft analysis classifies empty, synced LRC, plain text, and 500 KiB byte limit', () => {
    assert.equal(helpersMod.analyzeLyricsDraft('   ').mode, 'empty');
    const lrc = helpersMod.analyzeLyricsDraft('[00:12.50]Line A\n[01:02.00]Line B');
    assert.equal(lrc.mode, 'lrc');
    assert.equal(lrc.lineCount, 2);
    assert.equal(helpersMod.formatLyricTimestamp(lrc.lines[1].time), '01:02');

    const plain = helpersMod.analyzeLyricsDraft('First line\n\nSecond line');
    assert.equal(plain.mode, 'plain');
    assert.deepEqual(plain.plainLines, ['First line', 'Second line']);

    const huge = helpersMod.analyzeLyricsDraft('a'.repeat(500 * 1024 + 1));
    assert.equal(huge.overLimit, true);
});

test('permission and closed state hide editor and avoid fetching lyrics', () => {
    for (const patch of [{ canEdit: false }, { phase: 'closed' }, { target: null }]) {
        const h = createHarness({ editor: makeEditor(patch), reader: makeReader() });
        assert.equal(h.render(), null);
        assert.equal(h.getSongLyricsArg(), null);
    }
});

test('light drawer layout, real song header, no mandatory checkbox, and explicit save/replace copy', () => {
    const existingHarness = createHarness({
        editor: makeEditor(),
        reader: makeReader({
            data: { status: 'found', lrcContent: '[00:01.00]old', source: 'manual', format: 'lrc' },
            lines: [{ time: 1, text: 'old' }],
        }),
    });
    const tree = existingHarness.render();
    const dialog = find(tree, n => n.props?.role === 'dialog');
    assert.match(dialog.props.className, /bg-white/);
    assert.match(dialog.props.className, /sm:max-w-\[560px\]/);
    assert.match(dialog.props.className, /max-h-\[92dvh\]/);
    assert.match(dialog.props.className, /rounded-t-\[28px\]/);
    assert.match(dialog.props.className, /sm:rounded-\[28px\]/);
    const footer = find(tree, n => n.type === 'footer');
    assert.match(footer.props.style.paddingBottom, /env\(safe-area-inset-bottom\)/);
    assert.equal(find(tree, n => n.props?.type === 'checkbox'), undefined);

    const img = find(tree, n => n.type === 'img');
    assert.equal(img.props.src, '/resolved/covers/12.jpg');
    assert.match(serialize(tree), /夜曲/);
    assert.match(serialize(tree), /周杰伦/);
    assert.match(serialize(tree), /当前歌曲已有歌词，保存后将替换现有内容/);

    const saveBtn = findAll(tree, n => n.type === 'button').find(n => textOf(n) === '替换并保存');
    assert.ok(saveBtn);
    assert.equal(saveBtn.props.disabled, false);

    // Unknown state must not fabricate replacement warning
    const unknownTree = createHarness({
        editor: makeEditor(),
        reader: makeReader({ loading: true }),
    }).render();
    assert.doesNotMatch(serialize(unknownTree), /已有歌词/);
    assert.ok(findAll(unknownTree, n => n.type === 'button').find(n => textOf(n) === '保存'));
});

test('file pick, drag-drop, selected file bar edit/remove, clear, and explicit save(true)', () => {
    let selectedFile = null;
    let nextText = undefined;
    let savedConfirmed = undefined;
    let closed = false;

    const editor = makeEditor({
        file: { name: 'song.lrc', size: 1536 },
        selectFile: async f => { selectedFile = f; },
        setText: v => { nextText = v; },
        save: async c => { savedConfirmed = c; return true; },
        close: () => { closed = true; },
    });
    const h = createHarness({ editor, reader: makeReader() });
    const tree = h.render();

    const fileInput = find(tree, n => n.props?.type === 'file');
    assert.equal(fileInput.props.accept, '.lrc,.txt');
    const picked = { name: 'picked.lrc', size: 120 };
    const inputTarget = { files: [picked], value: 'picked.lrc' };
    fileInput.props.onChange({ currentTarget: inputTarget });
    assert.equal(selectedFile, picked);
    assert.equal(inputTarget.value, '');

    const dropzone = find(tree, n => typeof n.props?.onDrop === 'function');
    const dropped = { name: 'dropped.txt', size: 80 };
    dropzone.props.onDrop({
        preventDefault() {},
        stopPropagation() {},
        dataTransfer: { files: [dropped] },
    });
    assert.equal(selectedFile, dropped);

    const removeBtn = findAll(tree, n => n.type === 'button').find(n => textOf(n) === '移除');
    assert.ok(removeBtn);
    removeBtn.props.onClick();
    assert.equal(nextText, '');

    const clearBtn = findAll(tree, n => n.type === 'button').find(n => textOf(n).includes('清空'));
    assert.ok(clearBtn);
    nextText = 'sentinel';
    clearBtn.props.onClick();
    assert.equal(nextText, '');

    const saveBtn = findAll(tree, n => n.type === 'button').find(n => textOf(n) === '保存');
    saveBtn.props.onClick();
    assert.equal(savedConfirmed, true);

    const cancelBtn = findAll(tree, n => n.type === 'button').find(n => textOf(n) === '取消');
    cancelBtn.props.onClick();
    assert.equal(closed, true);
});

test('edit/preview toggle renders parsed LRC timestamps and plain text fallback', () => {
    const lrcTree = createHarness({
        editor: makeEditor({ text: '[00:05.00]第一句\n[01:02.00]第二句' }),
        reader: makeReader(),
        tab: 'preview',
    }).render();
    assert.match(serialize(lrcTree), /00:05/);
    assert.match(serialize(lrcTree), /01:02/);
    assert.match(serialize(lrcTree), /同步歌词/);

    const plainTree = createHarness({
        editor: makeEditor({ text: '第一行纯文本\n第二行纯文本' }),
        reader: makeReader(),
        tab: 'preview',
    }).render();
    assert.match(serialize(plainTree), /纯文本歌词，静态展示/);
    assert.match(serialize(plainTree), /第一行纯文本/);
});

test('error preserves draft and selected file; busy disables controls; saved renders completion state', () => {
    const errTree = createHarness({
        editor: makeEditor({ text: 'keep draft', file: { name: 'retry.txt', size: 256 }, error: '上传失败' }),
        reader: makeReader(),
    }).render();
    assert.equal(find(errTree, n => n.type === 'textarea').props.value, 'keep draft');
    assert.match(serialize(errTree), /retry\.txt/);
    assert.equal(textOf(find(errTree, n => n.props?.role === 'alert')), '上传失败');

    for (const phase of ['reading', 'saving']) {
        const busyTree = createHarness({ editor: makeEditor({ phase }), reader: makeReader() }).render();
        for (const el of findAll(busyTree, n => ['input', 'textarea', 'button'].includes(n.type))) {
            assert.equal(el.props.disabled, true);
        }
    }

    const savedTree = createHarness({ editor: makeEditor({ phase: 'saved' }), reader: makeReader() }).render();
    assert.ok(find(savedTree, n => n.props?.role === 'status'));
    assert.equal(find(savedTree, n => n.type === 'textarea'), undefined);
});

test('mobile files transpile cleanly; player and layout wiring remain intact', () => {
    for (const name of ['mobileLyricsHelpers.ts', 'MobileLyricsEditor.tsx', 'MobilePlayer.tsx', 'MobileLayout.tsx']) {
        const result = ts.transpileModule(source(name), {
            fileName: name,
            reportDiagnostics: true,
            compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
        });
        assert.equal(result.diagnostics.length, 0, name);
    }
    const player = source('MobilePlayer.tsx');
    assert.match(player, /useSongLyrics\(song\)/);
    assert.doesNotMatch(player, /apiClient\.getLyrics|parseLrc/);
    assert.match(player, /whitespace-pre-wrap/);
    assert.match(player, /不能同步滚动/);
    assert.match(player, /data-mobile-lyric-index=/);
    assert.equal((source('MobileLayout.tsx').match(/<MobileLyricsEditor \/>/g) || []).length, 1);
});
