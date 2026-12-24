import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build } from 'esbuild';

const bundled = await build({
    stdin: {
        contents: [
            "export { useBackend } from './hooks/useBackend';",
            "export { filterCloudRows } from './utils/cloudSearch';",
            "export { CloudFileBrowser } from './components/cloud/CloudFileBrowser';",
            "export { MobileCloudBrowser } from './components/mobile/MobileCloudBrowser';"
        ].join('\n'),
        resolveDir: fileURLToPath(new URL('../', import.meta.url))
    },
    bundle: true, write: false, format: 'cjs', platform: 'node',
    tsconfigRaw: { compilerOptions: { jsx: 'react' } },
    plugins: [{
        name: 'cloud-search-fixture',
        setup(builder) {
            const modules = {
                react: `export const useState = (...args) => globalThis.cloudFixture.hooks.useState(...args);
                    export const useEffect = (...args) => globalThis.cloudFixture.hooks.useEffect(...args);
                    export const useRef = (...args) => globalThis.cloudFixture.hooks.useRef(...args);
                    export const useMemo = fn => fn();
                    export const useCallback = (...args) => globalThis.cloudFixture.hooks.useCallback(...args);
                    export default { createElement: (...args) => args };`,
                'lucide-react': 'ChevronLeft FolderOpen ChevronRight Play Pause UploadCloud RefreshCw Search X HardDrive Clock Loader2 Heart MoreHorizontal FileAudio ArrowLeft Cloud ScanSearch ListOrdered'
                    .split(' ').map(name => `export const ${name} = () => null;`).join('\n'),
                useVirtualList: `export function useVirtualList(files) {
                    globalThis.cloudFixture.visible = files;
                    return { virtualItems: [], isNearEnd: true, totalHeight: 0, translateY: 0 };
                }`,
                SortMenu: 'export const SortMenu = () => null;',
                LazyImage: 'export const LazyImage = () => null;'
            };
            builder.onResolve({ filter: /^react$|^lucide-react$|\/(useVirtualList|SortMenu|LazyImage)$/ }, ({ path }) =>
                ({ path: path.split('/').at(-1), namespace: 'cloud-fixture' }));
            builder.onLoad({ filter: /.*/, namespace: 'cloud-fixture' }, ({ path }) =>
                ({ contents: modules[path], loader: 'js' }));
        }
    }]
});
const fixtureModule = { exports: {} };
vm.compileFunction(bundled.outputFiles[0].text, ['module'], { filename: 'cloud-search-fixture.cjs' })(fixtureModule);
const { useBackend, filterCloudRows, CloudFileBrowser, MobileCloudBrowser } = fixtureModule.exports;

const simplified = Object.freeze({ id: 'studio', title: '野蔷薇', artist: '戴佩妮', size: 3774874, duration: 215,
    fileName: 'studio.mp3', url: '/studio', playUrl: '/studio' });
const traditional = Object.freeze({ id: 'live', title: '野薔薇 (2019 Live Concert)', artist: '戴佩妮',
    size: 36175872, duration: 251, fileName: 'Live recording.FLAC', url: '/live', playUrl: '/live' });
const versions = [simplified, traditional];
const ids = rows => rows.map(row => row.id);

test('local search keeps both versions and matches original, displayed and filename forms', () => {
    for (const query of ['  野蔷薇  ', '野薔薇', '野', '戴佩妮']) {
        assert.deepEqual(filterCloudRows(versions, query), versions);
    }
    assert.deepEqual(filterCloudRows(versions, 'LIVE RECORDING.flac'), [traditional]);
    assert.deepEqual(filterCloudRows(versions, '2019 live concert'), [traditional]);
    assert.equal(filterCloudRows(versions, '  '), versions);
    assert.deepEqual(filterCloudRows(versions, '%_'), []);
    const fallback = { id: '3', title: null, artist: undefined, fileName: '鄉間小路.mp3' };
    assert.deepEqual(filterCloudRows([fallback], '乡间小路'), [fallback]);
    const folder = { id: '4', name: '資料夾', type: 'directory' };
    assert.deepEqual(filterCloudRows([folder, { ...folder, name: null }], '资料'), [folder]);
});

function createHarness(renderHook, seedSearch = '') {
    let index = 0;
    const slots = [];
    let effects = [];
    globalThis.cloudFixture = { hooks: {
        useState(initial) {
            const slot = index++;
            if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? initial() : initial;
            return [slots[slot], value => { slots[slot] = typeof value === 'function' ? value(slots[slot]) : value; }];
        },
        useRef(value) {
            const slot = index++;
            slots[slot] ??= { current: value };
            return slots[slot];
        },
        useCallback(callback, deps) {
            const slot = index++;
            if (!slots[slot] || deps.some((dep, i) => !Object.is(dep, slots[slot].deps[i]))) {
                slots[slot] = { callback, deps };
            }
            return slots[slot].callback;
        },
        useEffect(effect, deps) {
            const slot = index++;
            if (deps.every((dep, i) => Object.is(dep, slots[slot]?.deps[i])) && slots[slot]) return;
            effects.push(() => {
                slots[slot]?.cleanup?.();
                slots[slot] = { deps, cleanup: effect() };
            });
        }
    }};
    return {
        render(query = seedSearch) {
            index = 0;
            effects = [];
            return renderHook(query);
        },
        commit() { effects.forEach(effect => effect()); },
        unmount() { slots.forEach(slot => slot?.cleanup?.()); delete globalThis.cloudFixture; }
    };
}

test('paginated server search forwards scoped keywords and rejects stale and duplicate pagination', async t => {
    const calls = [];
    t.mock.method(globalThis, 'fetch', (url, options) => new Promise(resolve => calls.push({
        url: new URL(url, 'https://synthetic.invalid'), signal: options.signal,
        respond: (list, hasNextPage = false) => resolve(new Response(JSON.stringify({
            code: 20000, data: { list, pagination: { page: Number(new URL(url, 'https://synthetic.invalid').searchParams.get('page')), hasNextPage } }
        })))
    })));
    const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } });
    const harness = createHarness(useBackend);
    t.after(() => {
        harness.unmount();
        if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
        else delete globalThis.localStorage;
    });
    function render(query) {
        const value = harness.render(query);
        harness.commit();
        return value;
    }
    const settled = () => new Promise(setImmediate);

    render().enterSource('source & one');
    render('  野蔷薇  ');
    const first = calls.at(-1);
    assert.equal(calls[0].signal.aborted, true);
    assert.deepEqual(Object.fromEntries(first.url.searchParams),
        { page: '1', pageSize: '50', sourceId: 'source & one', q: '野蔷薇' });
    first.respond([simplified], true);
    await settled();
    const firstPage = render('野蔷薇');
    assert.deepEqual(ids(firstPage.files), ['studio']);
    const paging = firstPage.loadMore();
    firstPage.loadMore();
    assert.equal(calls.length, 3);
    const next = calls.at(-1);
    assert.deepEqual(Object.fromEntries(next.url.searchParams),
        { page: '2', pageSize: '50', sourceId: 'source & one', q: '野蔷薇' });
    next.respond([simplified, traditional]);
    await paging;
    const combined = render('野蔷薇').songs;
    assert.deepEqual(combined.map(({ id, title, url, fileSize }) => [id, title, url, fileSize]), [
        ['studio', simplified.title, '/studio', '3.6 MB'], ['live', traditional.title, '/live', '34.5 MB']
    ]);

    assert.deepEqual(render('野薔薇').songs, []);
    const oldQuery = calls.at(-1);
    render('Live recording.FLAC');
    const latest = calls.at(-1);
    assert.equal(oldQuery.signal.aborted, true);
    assert.equal(latest.url.searchParams.get('q'), 'Live recording.FLAC');
    latest.respond([traditional], true);
    await settled();
    oldQuery.respond([simplified]);
    await settled();
    assert.deepEqual(ids(render('Live recording.FLAC').songs), ['live']);
    render('Live recording.FLAC').loadMore();
    const oldPage = calls.at(-1);
    render();
    const cleared = calls.at(-1);
    assert.equal(oldPage.signal.aborted, true);
    assert.deepEqual(Object.fromEntries(cleared.url.searchParams), { page: '1', pageSize: '50', sourceId: 'source & one' });
    render().enterSource('source two');
    render();
    const otherSource = calls.at(-1);
    assert.equal(cleared.signal.aborted, true);
    assert.deepEqual(Object.fromEntries(otherSource.url.searchParams), { page: '1', pageSize: '50', sourceId: 'source two' });
    otherSource.respond([]);
    cleared.respond([simplified]);
    oldPage.respond([traditional]);
    await settled();
    assert.deepEqual(render().songs, []);
});

test('desktop and mobile browsers paginate an active search and keep the same result rows', () => {
    for (const Browser of [CloudFileBrowser, MobileCloudBrowser]) {
        let calls = 0;
        const rows = [{ id: simplified.id, name: simplified.title, type: 'file' }];
        const harness = createHarness(() => Browser({
            files: rows, activeSource: 'backend', searchQuery: traditional.title, currentPath: '/',
            songsMap: new Map([[simplified.id, simplified]]), hasMore: true, onLoadMore: () => calls++
        }));
        try {
            harness.render();
            harness.commit();
            assert.equal(calls, 1);
            assert.equal(globalThis.cloudFixture.visible, rows);
        } finally {
            harness.unmount();
        }
    }
});

test('both parents use the same local filter and leave backend results intact', () => {
    const read = file => readFileSync(new URL('../components/' + file, import.meta.url), 'utf8');
    const desktop = read('CloudDisk.tsx');
    assert.match(desktop, /useBackend\(activeSource === 'backend' \? query : ''\)/);
    assert.match(desktop, /\? backendDisplayFiles\s*: filterCloudRows\(webDavSongs, query\)/);
    const mobile = read('mobile/MobileLayout.tsx');
    assert.match(mobile, /useBackend\(props.activeCloudSource === 'backend' \? cloudSearchQuery : ''\)/);
    assert.match(mobile, /filterCloudRows\(props.webDavLibrary.songs, cloudSearchQuery\)/);
    assert.match(mobile, /filesToShow = backend.files.map/);
    assert.match(mobile, /files=\{filesToShow\}/);
});
