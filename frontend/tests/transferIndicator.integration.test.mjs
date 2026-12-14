// Node SSR contract checks only: no browser, network or task execution.
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
const root = path.resolve(import.meta.dirname, '..');
const result = await build({
  stdin: { contents: `
    import React from 'react';
    import { renderToStaticMarkup } from 'react-dom/server';
    import { Sidebar } from './components/Sidebar';
    import { TransferActivityContext } from './contexts/TransferActivityContext';
    import { getTransferActivity } from './utils/transferActivity';
    import { View } from './types';
    export function render(downloads, uploads) {
      return renderToStaticMarkup(<TransferActivityContext.Provider value={getTransferActivity(downloads, uploads)}>
        <Sidebar activeView={View.LOCAL_DOWNLOADS} onNavigate={()=>{}} playlists={[]}
          activePlaylistId={null} onNavigatePlaylist={()=>{}} onCreatePlaylist={()=>{}} />
      </TransferActivityContext.Provider>);
    }`, resolveDir: root, loader: 'tsx' },
  bundle: true, write: false, platform: 'node', format: 'cjs',
  external: ['react', 'react-dom/server'], logLevel: 'silent',
});
const module = { exports: {} };
new Function('require', 'module', 'exports', result.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
const { render } = module.exports;
const download = (id, status='downloading', phase='transferring') => ({ id, status, phase });
const upload = (id, phase='transferring') => ({ id, status:'uploading', phase });
const transferButton = html => html.match(/<button[^>]*aria-label="传输[\s\S]*?<\/button>/)?.[0];
const idle = transferButton(render([], []));
assert.ok(idle && idle.includes('aria-current="page"'));
assert.ok(!idle.includes('transfer-icon-bob-') && !idle.includes('tabular-nums'));
const both = transferButton(render([download('a'),download('a'),download('b')], [upload('u')]));
assert.ok(both.includes('正在下载 2 项') && both.includes('正在上传 1 项'));
assert.ok(both.includes('transfer-icon-bob-both') && both.includes('text-emerald-600'));
const waiting = transferButton(render([download('s','downloading','selecting_save'),download('w','downloading','saving')], [upload('c','awaiting_confirmation')]));
for(const text of ['等待选择保存位置 1','正在保存 1','等待远端确认 1']) assert.ok(waiting.includes(text));
assert.ok(!waiting.includes('transfer-icon-bob-') && !waiting.includes('transfer-halo-pulse'));
const terminal = transferButton(render(['paused','error','unverified','completed'].map((s,i)=>download(String(i),s)), [{id:'e',status:'error'}]));
assert.ok(!terminal.includes('tabular-nums') && !terminal.includes('transfer-icon-bob-'));
const capped = transferButton(render(Array.from({length:128},(_,i)=>download(String(i))), []));
assert.ok(capped.includes('正在下载 128 项') && capped.includes('99+'));
const app = fs.readFileSync(path.join(root,'App.tsx'),'utf8');
assert.equal((app.match(/<TransferActivityContext.Provider/g)||[]).length,2);
const sidebar = fs.readFileSync(path.join(root,'components/Sidebar.tsx'),'utf8');
assert.ok(sidebar.includes('onClick={() => onNavigate(View.LOCAL_DOWNLOADS)}'));
assert.ok(!/useDownloads\(|useUploads\(/.test(sidebar));
console.log('7 integration groups passed: idle, dual+dedupe, waiting, terminal/handoff, capped count, providers, navigation/shared source (Node SSR; no browser acceptance).');
