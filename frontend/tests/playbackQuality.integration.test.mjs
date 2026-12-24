import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';
// Actual production component callbacks and SSR with seeded search/provider leaves.
// Background effects use explicit fixtures, never DOM, browser or native media.
const checks = [], A = { id: 'A', title: 'A', artist: 'artist' }, B = { id: 'B', title: 'B', artist: 'artist' };
const data = { songs: [B, A], artists: [], albums: [], playlists: [] };
let elements = [], list, tab = 'all', playing = true;
globalThis.__pq = {
  react: { ...React, createElement(type, props, ...children) { elements.push({ type, props }); return React.createElement(type, props, ...children); },
    useState(value) { return React.useState(value?.songs ? data : value === 'all' ? tab : value); } },
  player: () => ({ currentSong: A, isPlaying: playing }),
  capture: p => { list = p; return null; }, leaves: {},
};
const iconNames = 'Play User LayoutGrid Loader2 AlertCircle RefreshCw ChevronRight Music Disc ListMusic Sparkles Zap Heart Search MoreHorizontal Disc3 Stamp Cloud Wind Star Aperture Paintbrush Plus Globe HardDrive FolderOpen Network Trash2 ChevronLeft ScanSearch Shuffle'.split(' ');
async function load(entry, background = false) {
  const result = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm', loader: { '.css': 'empty' }, tsconfigRaw: { compilerOptions: { jsx: 'react' } }, plugins: [{ name: 'offline-quality-boundary', setup(b) {
    b.onResolve({ filter: /^react$|^lucide-react$|^framer-motion$|\/(useRankedSearch|useSongMetadataUpdates|usePlayerSubscriptions|apiClient|songMetadataUpdates|SongList|LazyImage|SearchPagination|AudioVisualizer|generativeArt|VinylDisc|useBackend|useStorageSources|ToastContext|webdav|MobileNavBar|MobileHome|MobileLibrary|MobileCloudBrowser|MobileSearch|MobileProfile|MobilePlayer|MobileLyricsEditor|PlaylistDetail|AddSourceModal|LocalDownloads|UploadDestinationModal|ProfileSongCollection|AccountCollectionStatus)$/ }, a => ({ path: a.path.split('/').at(-1), namespace: 'pq' }));
    b.onLoad({ filter: /.*/, namespace: 'pq' }, ({ path }) => ({ loader: 'js', contents: {
      react: 'const R=globalThis.__pq.react;export default R;export const {useState,useEffect,useMemo,useRef}=R;',
      'lucide-react': iconNames.map(n => `export const ${n}=()=>null;`).join(''),
      useRankedSearch: 'export const useRankedSearch=()=>({target:"fixture",status:"ready",query(){},refresh(){}});',
      useSongMetadataUpdates: 'export const useSongMetadataUpdates=()=>{};',
      usePlayerSubscriptions: background ? 'export const usePlayerBackground=()=>globalThis.__pq.background;export const usePlayerReader=()=>globalThis.__pq.reader;' : 'export const usePlayerState=()=>globalThis.__pq.player();export const usePlayerShell=usePlayerState;export const usePlayerReader=()=>({});',
      'framer-motion': 'const R=globalThis.__pq.react;export const motion={div:p=>R.createElement("div",null,p.children)};export const AnimatePresence=p=>p.children;',
      useBackend: 'export const useBackend=()=>({songs:[],files:[]});',
      useStorageSources: 'export const useStorageSources=()=>({sources:[]});',
      ToastContext: 'export const useToast=()=>({showToast(){}});',
      webdav: 'export const getConfig=()=>({baseUrl:"fixture"});',
      MobilePlayer: 'export const SubscribedMobilePlayer=()=>null;',
      apiClient: 'export const apiClient={};export const mapApiSongToSong=x=>x;export const resolveFileUrl=x=>x;',
      songMetadataUpdates: 'export const songMetadataUpdates={};',
      SongList: 'export const SongList=p=>globalThis.__pq.capture(p);',
      LazyImage: 'export const LazyImage=()=>null;', SearchPagination: 'export const SearchPagination=()=>null;',
      AudioVisualizer: 'export const AudioVisualizer=()=>null;export const VisualizerMode={};',
      generativeArt: 'export const generateCoverStyle=()=>({});', VinylDisc: 'export const VinylDisc=()=>null;',
    }[path] || `export const ${path}=p=>{globalThis.__pq.leaves['${path}']=p;return null;};` }));
  } }] });
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
}
const savedFrames = [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame];
try {
  const { SearchResults } = await load('components/SearchResults.tsx');
  for (tab of ['all', 'songs']) {
    let ordinary, menu;
    renderToStaticMarkup(React.createElement(SearchResults, { query: 'A', currentSongId: 'A', isPlaying: true, onPlay: (...args) => { ordinary = args; }, onContextMenu: (...args) => { menu = args; } }));
    list.onPlay(B, false); list.onContextMenu({}, B);
    assert.equal(ordinary[2], data.songs); assert.equal(menu[2], data.songs);
    // Source order delivered to the unchanged engine is B then A, not library order.
    assert.equal(ordinary[2][ordinary[2].findIndex(s => s.id === B.id) + 1], A);
  }
  checks.push('actual desktop search all/songs callbacks preserve identical ordered source for ordinary and menu play');
  const { MobileSearchResults } = await load('components/mobile/MobileSearchResults.tsx');
  for (playing of [true, false]) {
    let ordinary, menu, stopped = false; elements = [];
    const markup = renderToStaticMarkup(React.createElement(MobileSearchResults, { query: 'A', onPlay: (...args) => { ordinary = args; }, onContextMenu: (...args) => { menu = args; } }));
    assert.match(markup, new RegExp(`aria-current="true" data-playback="${playing ? 'playing' : 'paused'}"`));
    assert.equal((markup.match(/aria-current="true"/g) || []).length, 1);
    elements.find(e => e.props?.['aria-current'] === true).props.onClick();
    elements.filter(e => e.type === 'button' && e.props?.className?.includes('p-2 text-slate-300')).at(-1).props.onClick({ stopPropagation() { stopped = true; } });
    assert.equal(ordinary[0], A); assert.equal(ordinary[1], data.songs); assert.equal(menu[1], A); assert.equal(menu[2], data.songs); assert.ok(stopped);
  }
  checks.push('actual mobile SSR marks only current row playing/paused; row/menu callbacks retain source and stop propagation');
  const { MobileLayout } = await load('components/mobile/MobileLayout.tsx');
  for (const view of ['PLAYLIST_DETAIL', 'CLOUD_DISK']) {
    let ordinary, menu;
    const files = [B, { id: 'directory', type: 'directory' }, A];
    renderToStaticMarkup(React.createElement(MobileLayout, {currentView:view,activeCloudSource:'webdav',webDavLibrary:{songs:files},sortedSongs:data.songs,activePlaylistId:'p',playlists:[{id:'p',name:'p'}],handlePlaySong:(...args)=>ordinary=args,handleContextMenu:(...args)=>menu=args}));
    const leaf = globalThis.__pq.leaves[view === 'PLAYLIST_DETAIL' ? 'PlaylistDetail' : 'MobileCloudBrowser'];
    leaf.onPlay(B, false); leaf.onContextMenu({}, B);
    assert.deepEqual(ordinary[2], data.songs); assert.deepEqual(menu[2], data.songs);
    assert.equal(menu[2][1], A);
  }
  checks.push('actual mobile playlist/cloud callbacks preserve matching sorted/file-filtered source for ordinary and menu play');
  let effects = [], updates = [], frames = new Map(), frameId = 0;
  globalThis.requestAnimationFrame = fn => { frames.set(++frameId, fn); return frameId; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  const flush = () => { const jobs = [...frames.values()]; frames.clear(); jobs.forEach(fn => fn()); };
  class AudioFixture extends EventTarget {
    currentSrc = 'fixture'; readyState = 4; paused = false; ended = false; error = null; listeners = 0;
    addEventListener(...args) { this.listeners++; super.addEventListener(...args); }
    removeEventListener(...args) { this.listeners--; super.removeEventListener(...args); }
  }
  const reader = { audioRefA: { current: null }, audioRefB: { current: null } };
  globalThis.__pq.react = { createElement: (...args) => args, useState: value => [value, update => updates.push(update)], useEffect: fn => effects.push(fn), useMemo: fn => fn(), useRef: value => ({ current: value }) };
  globalThis.__pq.reader = reader; globalThis.__pq.background = { currentSong: A, analyser: null, bufferState: { phase: 'playing' } };
  const { BackgroundRenderer } = await load('components/NowPlayingBackgrounds.tsx', true);
  const { BackgroundMode } = await (async () => { const r = await build({entryPoints:['types.ts'],bundle:true,write:false,platform:'node',format:'esm'}); return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64')); })();
  BackgroundRenderer({ song: A, isPlaying: true, isBuffering: false, bgMode: BackgroundMode.VINYL, children: null });
  // Refs attach after render, before effects, just as provider audio refs do.
  const audioA = new AudioFixture(), audioB = new AudioFixture(); reader.audioRefA.current = audioA; reader.audioRefB.current = audioB;
  const cleanup = effects[0](); assert.equal(audioA.listeners, 8); assert.equal(audioB.listeners, 8);
  flush(); flush(); assert.equal(updates.at(-1).ready, true);
  audioA.paused = audioB.paused = true; audioA.dispatchEvent(new Event('pause')); assert.equal(updates.at(-1).ready, false);
  audioB.paused = false; audioB.dispatchEvent(new Event('playing')); flush(); flush(); assert.equal(updates.at(-1).ready, true);
  cleanup(); assert.equal(audioA.listeners, 0); assert.equal(audioB.listeners, 0); assert.equal(frames.size, 0);
  const count = updates.length; audioB.dispatchEvent(new Event('playing')); assert.equal(updates.length, count);
  checks.push('actual background readiness effect reads attached dual refs at effect time, follows either media, and cleans listeners/frames');
  console.log(JSON.stringify({ passed: checks.length, checks, browser_started: false, scope: 'Real React search SSR/callbacks with seeded data/provider; background effect fixture executes production readiness observer. No mounted React/DOM/media/render count claim.' }));
} finally {
  delete globalThis.__pq; [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame] = savedFrames;
}
