import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const root = new URL('../', import.meta.url);
function load(file, mocks = {}, globals = {}) {
    const result = ts.transpileModule(fs.readFileSync(new URL(file, root), 'utf8'), {
        fileName: file, reportDiagnostics: true,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    });
    assert.equal(result.diagnostics.filter(d => d.category === 1).length, 0, file);
    const module = { exports: {} };
    vm.runInNewContext(result.outputText, { module, exports: module.exports, require: id => {
        assert.ok(id in mocks, id); return mocks[id];
    }, URL, Blob, Uint8Array, AbortController, console: { log(){}, error(){}, warn(){} }, setTimeout(){}, ...globals });
    return module.exports;
}
const naming = load('utils/downloadFilename.ts');
const song = { id: '1', title: 'Track', artist: 'Artist', url: '/player/stream?id=1' };
const name = (extra = {}, response) => naming.downloadFilename({ ...song, ...extra }, response);
test('extensionless FLAC, MP3 and M4A use existing library information before generic MIME', () => {
    for (const format of ['FLAC', 'MP3', 'M4A']) {
        assert.equal(name({ audioFormat: format, audioFormatSource: 'codec' }), `Track - Artist.${format.toLowerCase()}`);
        assert.equal(name({ audioFormat: format, audioFormatSource: 'codec' }, { contentType: 'audio/mpeg' }), `Track - Artist.${format.toLowerCase()}`);
    }
    assert.equal(name({ codec: 'flac' }), 'Track - Artist.flac');
    assert.equal(name({ audioFormat: 'M4A', audioFormatSource: 'filename', codec: 'alac' }), 'Track - Artist.m4a');
});
test('real URL path suffixes survive query/fragment and cannot be inferred from signed query or IDs', () => {
    assert.equal(name({ url: 'https://cdn.example/a.FLAC?download=track.mp3#x', codec: 'mp3' }), 'Track - Artist.flac');
    assert.equal(name({ url: '/a%20b.m4a?sig=x', codec: 'aac' }), 'Track - Artist.m4a');
    assert.equal(name({ url: '/player/stream?id=track.mp3' }), 'Track - Artist');
    assert.equal(name({ url: 'https://cdn.example/?file=a.flac' }), 'Track - Artist');
});
test('codec alone does not establish container; response can resolve AAC/ALAC/Opus', () => {
    for (const codec of ['aac', 'alac', 'opus']) assert.equal(name({ codec, audioFormat: codec.toUpperCase(), audioFormatSource: 'codec' }), 'Track - Artist');
    assert.equal(name({ codec: 'alac' }, { contentType: 'audio/mp4; codecs=alac' }), 'Track - Artist.m4a');
    assert.equal(name({ codec: 'aac' }, { contentType: 'audio/aac' }), 'Track - Artist.aac');
    assert.equal(name({ codec: 'opus' }, { contentType: 'audio/ogg' }), 'Track - Artist.ogg');
});
test('exposed response filenames, UTF-8 filename*, redirect path and MIME supply suffix only', () => {
    assert.equal(name({}, { contentDisposition: 'attachment; filename="unsafe/track.flac"' }), 'Track - Artist.flac');
    assert.equal(name({}, { contentDisposition: "attachment; filename=fallback.mp3; filename*=UTF-8''%E6%AD%8C.m4a" }), 'Track - Artist.m4a');
    assert.equal(name({}, { contentDisposition: "attachment; filename*=UTF-8''%ZZ.flac; filename=track.wav" }), 'Track - Artist.wav');
    assert.equal(name({}, { url: 'https://cdn.example/track.ogg?sig=x' }), 'Track - Artist.ogg');
    assert.equal(name({}, { contentType: 'audio/flac' }), 'Track - Artist.flac');
});
test('unknown/null/hostile labels do not claim MP3; safe generated names', () => {
    for (const extra of [{}, { audioFormat: null, codec: 'mp3' }, { audioFormat: 'constructor' }, { audioFormatSource: 'unknown', codec: 'mp3' }]) {
        assert.equal(name(extra, { contentType: 'application/octet-stream' }), 'Track - Artist');
    }
    assert.equal(name({ title: 'A/B:*\u0000', artist: 'C?<>', codec: 'flac' }), 'A_B___ - C___.flac');
});
const flush = async () => { for (let i=0; i<60; i++) await Promise.resolve(); };
function fixture({ picker = false, fail = false, headers = {}, extra = {} } = {}) {
    const session = { status: 'ready', generation: 1, identity: {} };
    const elements = [], requests = [], blobs = [], saved = [], picks = [];
    const bytes = new Uint8Array([102, 76, 97, 67, 0, 255]);
    const mocks = {
        react: { useState: value => [value, () => {}], useRef: value => ({ current: value }), useEffect: fn => fn(), useCallback: fn => fn },
        '../utils/downloadFilename': naming,
        '../utils/webdav': { getConfig: () => ({}), getAuthHeaders: () => [] },
        '../utils/formatters': { formatSize: String },
        '../utils/apiClient': { getBackendBaseUrl: () => 'https://app.example/api', TOKEN_KEY: 'token' },
        '../utils/accountSession': { accountSession: { getSnapshot: () => session, isCurrent: () => true } },
        './useAccountSession': { useAccountSession: () => session },
        './useConfirmedDownloads': { useConfirmedDownloads: () => ({ records: [], reportError(){} }) },
        '../utils/downloadLedger': { supportsConfirmedSave: () => picker, DownloadLedgerError: class extends Error {}, saveConfirmedDownload: async (...args) => saved.push(args) }
    };
    const hook = load('hooks/useDownloads.ts', mocks, {
        location: { origin: 'https://app.example' }, localStorage: { getItem: () => 'fixture-token' },
        fetch: async (url, options) => {
            requests.push({ url, options }); if (fail) throw new TypeError('synthetic CORS failure');
            return new Response(bytes, { headers });
        },
        window: {
            showSaveFilePicker: options => { picks.push(options); return Promise.resolve({ name: 'User choice.custom' }); },
            URL: { createObjectURL: blob => { blobs.push(blob); return 'blob:synthetic'; }, revokeObjectURL(){} }
        },
        document: { createElement: tag => { const node = { tag, style: {}, click(){}, remove(){} }; elements.push(node); return node; }, body: { appendChild(){}, removeChild(){} } }
    }).useDownloads();
    hook.handleStartDownload({ ...song, url: '/api/player/stream?id=1', audioFormat: 'FLAC', audioFormatSource: 'codec', ...extra });
    return { elements, requests, blobs, saved, picks, bytes };
}
test('Blob hook uses shared name, preserves exact bytes and backend auth', async () => {
    const f = fixture(); await flush();
    assert.equal(f.elements.find(e => e.tag === 'a').download, 'Track - Artist.flac');
    assert.deepEqual(new Uint8Array(await f.blobs[0].arrayBuffer()), f.bytes);
    assert.equal(f.blobs[0].type, 'application/octet-stream');
    assert.equal(f.requests[0].options.headers.Authorization, 'Bearer fixture-token');
});
test('picker stays in user action, suggests FLAC and preserves chosen filename', async () => {
    const f = fixture({ picker: true }); assert.equal(f.picks[0].suggestedName, 'Track - Artist.flac');
    await flush(); assert.equal(f.saved[0][2], 'User choice.custom');
    assert.deepEqual(new Uint8Array(await f.saved[0][3].arrayBuffer()), f.bytes);
});
test('signed direct links get no backend auth and response resolves Blob name', async () => {
    const f = fixture({ extra: { url: 'https://cdn.example/stream?sig=x', audioFormat: null, codec: 'alac' }, headers: { 'Content-Type': 'audio/mp4' } });
    await flush(); assert.equal(f.requests[0].options.headers.Authorization, undefined);
    assert.equal(f.elements.find(e => e.tag === 'a').download, 'Track - Artist.m4a');
});
test('native fallback preserves URL and cannot set filename on iframe', async () => {
    const f = fixture({ fail: true }); await flush();
    const iframe = f.elements.find(e => e.tag === 'iframe');
    assert.equal(iframe.src, 'https://app.example/api/player/stream?id=1');
    assert.equal(iframe.download, undefined); assert.equal(f.blobs.length, 0);
});
