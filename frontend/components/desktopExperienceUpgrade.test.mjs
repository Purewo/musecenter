// Focused desktop UX tests for MuseCenter Web experience upgrade (Shots 1-4 & keyboard/focus).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { test } from 'node:test';
import React from 'react';
import ts from 'typescript';

const frontendRoot = path.resolve(import.meta.dirname, '..');

function transpile(relPath) {
  const fullPath = path.join(frontendRoot, relPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const compiled = ts.transpileModule(source, {
    fileName: fullPath,
    reportDiagnostics: true,
    compilerOptions: {
      jsx: ts.JsxEmit.React,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const errors = (compiled.diagnostics || []).filter(
    (d) => d.category === ts.DiagnosticCategory.Error,
  );
  assert.equal(errors.length, 0, `TS diagnostics in ${relPath}`);
  return { source, outputText: compiled.outputText };
}

function createIconProxy() {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        return function IconStub(props) {
          return React.createElement('svg', { 'data-icon': String(prop), ...props });
        };
      },
    },
  );
}

function createHooksHarness() {
  const states = [];
  const refs = [];
  const memos = [];
  const effectRecords = [];
  let stateIdx = 0;
  let refIdx = 0;
  let memoIdx = 0;
  let effectIdx = 0;
  let pendingEffects = [];

  const depsChanged = (prevDeps, nextDeps) =>
    !prevDeps || !nextDeps || prevDeps.length !== nextDeps.length || nextDeps.some((d, i) => !Object.is(d, prevDeps[i]));

  const hooks = {
    ...React,
    useState(init) {
      const idx = stateIdx++;
      if (!(idx in states)) states[idx] = typeof init === 'function' ? init() : init;
      return [
        states[idx],
        (next) => {
          states[idx] = typeof next === 'function' ? next(states[idx]) : next;
        },
      ];
    },
    useRef(init) {
      const idx = refIdx++;
      if (!(idx in refs)) refs[idx] = { current: init };
      return refs[idx];
    },
    useMemo(factory, deps) {
      const idx = memoIdx++;
      const prev = memos[idx];
      if (!prev || depsChanged(prev.deps, deps)) memos[idx] = { value: factory(), deps };
      return memos[idx].value;
    },
    useCallback(fn) {
      return fn;
    },
    useEffect(fn, deps) {
      const idx = effectIdx++;
      const prev = effectRecords[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        pendingEffects.push({ idx, fn, deps, prevCleanup: prev?.cleanup });
      }
    },
    useLayoutEffect(fn, deps) {
      const idx = effectIdx++;
      const prev = effectRecords[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        pendingEffects.push({ idx, fn, deps, prevCleanup: prev?.cleanup });
      }
    },
  };

  return {
    hooks,
    beginRender() {
      stateIdx = 0;
      refIdx = 0;
      memoIdx = 0;
      effectIdx = 0;
      pendingEffects = [];
    },
    flushEffects() {
      const toRun = pendingEffects;
      pendingEffects = [];
      for (const item of toRun) {
        if (typeof item.prevCleanup === 'function') item.prevCleanup();
        const cleanup = item.fn();
        effectRecords[item.idx] = { deps: item.deps, cleanup };
      }
    },
    unmount() {
      for (const effect of effectRecords) effect?.cleanup?.();
      states.length = refs.length = memos.length = effectRecords.length = 0;
    },
  };
}

function collect(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(collect);
  const children = React.Children.toArray(node.props?.children);
  if (typeof node.type === 'function') {
    return [node, ...collect(node.type(node.props))];
  }
  return [node, ...children.flatMap(collect)];
}

function textOf(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node || typeof node !== 'object') return '';
  if (Array.isArray(node)) return node.map(textOf).join('');
  return React.Children.toArray(node.props?.children).map(textOf).join('');
}

function createEventBus() {
  const listeners = [];
  return {
    addEventListener(type, fn, capture = false) {
      listeners.push({ type, fn, capture: Boolean(capture) });
    },
    removeEventListener(type, fn, capture = false) {
      const idx = listeners.findIndex(
        (l) => l.type === type && l.fn === fn && l.capture === Boolean(capture),
      );
      if (idx >= 0) listeners.splice(idx, 1);
    },
    dispatch(type, event, capture = false) {
      for (const l of [...listeners]) {
        if (l.type === type && l.capture === Boolean(capture)) {
          l.fn(event);
          if (event.stopped) break;
        }
      }
    },
  };
}

function loadModule(relPath, customRequire, extraGlobals = {}) {
  const { outputText } = transpile(relPath);
  const harness = createHooksHarness();
  const exports = {};
  const iconProxy = createIconProxy();
  const winBus = createEventBus();
  const docBus = createEventBus();
  const fakeWindow = {
    addEventListener: winBus.addEventListener,
    removeEventListener: winBus.removeEventListener,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    location: { href: 'http://127.0.0.1/', origin: 'http://127.0.0.1' },
  };
  const fakeDocument = {
    activeElement: null,
    addEventListener: docBus.addEventListener,
    removeEventListener: docBus.removeEventListener,
    querySelector: () => null,
  };
  vm.runInNewContext(outputText, {
    exports,
    window: fakeWindow,
    document: fakeDocument,
    localStorage: { getItem: () => null, setItem() {} },
    requestAnimationFrame: (fn) => fn(),
    console,
    setTimeout,
    clearTimeout,
    ...extraGlobals,
    require(name) {
      if (name === 'react') return { ...harness.hooks, default: harness.hooks };
      if (name === 'lucide-react') return iconProxy;
      const resolved = customRequire(name);
      if (resolved !== undefined) return resolved;
      if (name === '../common/KugouArtwork' || name === './common/KugouArtwork') {
        return { KugouArtwork: (p) => React.createElement('img', p), useKugouArtwork: (u) => u };
      }
      if (name === '../common/LazyImage' || name === './common/LazyImage') {
        return { LazyImage: (p) => React.createElement('img', p) };
      }
      if (name.endsWith('formatters')) {
        return {
          formatDuration: (sec) => {
            const s = Math.max(0, Math.floor(Number(sec) || 0));
            return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
          },
        };
      }
      if (name.endsWith('apiErrors')) {
        return { ApiError: Error };
      }
      if (name.endsWith('kugouMediaPath')) {
        return { isKugouMediaPath: () => false };
      }
      if (name.endsWith('kugouPlayback')) {
        return loadModule('utils/kugouPlayback.ts', (sub) => {
          if (sub.endsWith('kugouMediaPath')) return { isKugouMediaPath: () => false };
          return undefined;
        }).exports;
      }
      if (name === '../types') {
        return {
          BackgroundMode: {
            SQUARE: 'square',
            PORTRAIT: 'portrait',
            RHYTHM: 'rhythm',
            STARRY: 'starry',
            LYRICS: 'lyrics',
            LIGHT_DISC: 'light_disc',
            VINYL: 'vinyl',
            AI_ART: 'ai_art',
          },
        };
      }
      throw new Error(`Unmocked import "${name}" in ${relPath}`);
    },
  });
  return { exports, harness, winBus, docBus, fakeDocument };
}

test('1. KugouOnlineTrackList uses focusable buttons, exact composite identity, and optional online badge', () => {
  const played = [];
  const nexted = [];
  const queued = [];
  const transferred = [];
  const tracks = [
    { hash: 'HASH1', albumId: 'A1', albumAudioId: 'AA1', title: '飞蛾扑火', artist: '歌手甲', album: '原版', duration: 240, coverUrl: '', bestQuality: 'flac', bestQualityLabel: '无损' },
    { hash: 'HASH1', albumId: 'A2', albumAudioId: 'AA2', title: '飞蛾扑火', artist: '歌手乙', album: '重制版', duration: 245, coverUrl: '', bestQuality: 'high', bestQualityLabel: null },
  ];

  const { exports, harness } = loadModule('components/kugou/KugouOnlineTrackList.tsx', () => undefined);
  const { kugouPreviewSong } = loadModule('utils/kugouPlayback.ts', (sub) => {
    if (sub.endsWith('kugouMediaPath')) return { isKugouMediaPath: () => false };
    return undefined;
  }).exports;
  const currentId = kugouPreviewSong(tracks[0]).id;

  harness.beginRender();
  const treeAll = exports.KugouOnlineTrackList({
    tracks,
    currentSongId: currentId,
    isPlaying: true,
    canTransfer: true,
    showOnlineBadge: true,
    onPlayTrack: (t) => played.push(t),
    onPlayNextTrack: (t) => nexted.push(t),
    onAddTrackToQueue: (t) => queued.push(t),
    onTransferTrack: (t) => transferred.push(t),
  });
  const nodesAll = collect(treeAll);
  const rows = nodesAll.filter((n) => n.props?.role === 'row');
  assert.equal(rows.length, 2);
  assert.ok(rows[0].props.className.includes('bg-blue-50/70'), 'First matching album version is highlighted');
  assert.ok(!rows[1].props.className.includes('bg-blue-50/70'), 'Same hash with different album version must not be highlighted');
  assert.ok(textOf(treeAll).includes('在线'), 'All-tab view shows online badge');

  const playButtons = nodesAll.filter((n) => n.type === 'button' && String(n.props?.['aria-label'] || '').startsWith('试听 '));
  assert.equal(playButtons.length, 2, 'Each row has a keyboard-focusable play button');
  playButtons[1].props.onClick();
  assert.equal(played.length, 1);
  assert.equal(played[0].albumId, 'A2');

  harness.beginRender();
  const treeOnlineOnly = exports.KugouOnlineTrackList({
    tracks,
    currentSongId: currentId,
    isPlaying: false,
    canTransfer: false,
    showOnlineBadge: false,
    onPlayTrack: () => {},
    onPlayNextTrack: () => {},
    onAddTrackToQueue: () => {},
  });
  assert.ok(!textOf(treeOnlineOnly).includes('在线'), 'Online-only tab omits redundant online badge');
});

test('2. SearchResults separates local/online counts, hides empty online card on global empty, and keeps online usable on local error', () => {
  let state = {
    ranked: { status: 'ready', resultQuery: '飞蛾扑火', page: 1, error: null, data: { songs: [], artists: [], albums: [], playlists: [], pagination: { songs: { total: 0 }, artists: { total: 0 } } }, query() {}, refresh() {}, target: '' },
    kugouStatus: { data: { bound: true, capabilities: { canTransfer: false } } },
    kugouSearch: {
      loading: false,
      error: null,
      data: {
        list: Array.from({ length: 5 }, (_, i) => ({ hash: `H${i}`, albumId: `A${i}`, albumAudioId: `AA${i}`, title: `飞蛾扑火 ${i}`, artist: '歌手', album: '', duration: 200 })),
        pagination: { page: 1, total: 24, hasNextPage: true },
      },
      refresh() {},
    },
    tab: 'all',
    onlinePage: 1,
    scrollToCalls: [],
  };

  let capturedTrackListProps = null;
  const { exports, harness } = loadModule('components/SearchResults.tsx', (name) => {
    if (name === '../hooks/useRankedSearch') return { useRankedSearch: () => state.ranked };
    if (name === '../hooks/useSearchResultsNavigation') {
      return {
        useSearchResultsNavigation: () => ({
          tab: state.tab,
          page: 1,
          onlinePage: state.onlinePage,
          scope: 's1',
          scrollRef: { current: { scrollTo: (opts) => state.scrollToCalls.push(opts) } },
          selectTab: (t) => { state.tab = t; },
          setPage() {},
          setOnlinePage: (p) => { state.onlinePage = p; },
        }),
        useSearchResultsScroll: () => () => {},
      };
    }
    if (name === './SearchPagination') return { SearchPagination: () => null };
    if (name === '../hooks/useSongMetadataUpdates') return { useSongMetadataUpdates: () => {} };
    if (name === '../utils/songMetadataUpdates') return { songMetadataUpdates: {} };
    if (name === './SongList') return { SongList: () => null };
    if (name === '../utils/apiClient') return { apiClient: {}, mapApiSongToSong: (x) => x, resolveFileUrl: (u) => u };
    if (name === '../contexts/WebUpgradeContext') {
      return {
        useKugouStatus: () => state.kugouStatus,
        useWebUpgrade: () => ({ playPreview: async () => {}, queuePreview: () => {} }),
      };
    }
    if (name === '../hooks/useWebUpgradeQueries') return { useKugouSearch: () => state.kugouSearch };
    if (name === '../contexts/ToastContext') return { useToast: () => ({ showToast: () => {} }) };
    if (name === './kugou/KugouOnlineTrackList') {
      return {
        KugouOnlineTrackList: (props) => {
          capturedTrackListProps = props;
          return React.createElement('div', { 'data-testid': 'online-list' }, `tracks:${props.tracks.length}`);
        },
      };
    }
    if (name === './kugou/KugouTransferModal') return { KugouTransferModal: () => null };
  });

  const render = () => {
    harness.beginRender();
    return exports.SearchResults({
      query: '飞蛾扑火',
      currentSongId: null,
      isPlaying: false,
      onPlay: () => {},
      onContextMenu: () => {},
    });
  };

  // Case A: local 0, online 24 -> direct pagination in 'all' tab (no '查看更多')
  let tree = render();
  collect(tree);
  let txt = textOf(tree);
  assert.ok(txt.includes('本地无匹配 · 在线 24 首'), `Expected separated counts, got: ${txt}`);
  assert.ok(!txt.includes('查看更多'), 'Replaces 查看更多 with direct inline pagination');
  assert.ok(txt.includes('下一页'), 'Shows direct pagination buttons below online results in All tab');
  assert.ok(!txt.includes('未找到匹配内容'), 'Must not show global empty state when online has hits');
  assert.equal(capturedTrackListProps.showOnlineBadge, true);

  // Case B: local 0, online 0 -> global empty only, hide empty online card
  state.kugouSearch = { loading: false, error: null, data: { list: [], pagination: { page: 1, total: 0, hasNextPage: false } }, refresh() {} };
  tree = render();
  collect(tree);
  txt = textOf(tree);
  assert.ok(txt.includes('本地无匹配 · 在线无匹配'));
  assert.ok(txt.includes('未找到匹配内容'));
  assert.ok(!txt.includes('暂无在线结果'), 'Empty online card hidden when global empty is shown');

  // Case C: local error, online still has results
  state.ranked = { ...state.ranked, error: '本地索引异常', data: null };
  state.kugouSearch = {
    loading: false,
    error: null,
    data: { list: [{ hash: 'H1', albumId: 'A1', albumAudioId: 'AA1', title: '曲目', artist: '歌手', duration: 180 }], pagination: { page: 1, total: 1, hasNextPage: false } },
    refresh() {},
  };
  tree = render();
  const nodesC = collect(tree);
  txt = textOf(tree);
  assert.ok(txt.includes('本地搜索失败 · 在线 1 首'));
  assert.ok(nodesC.some((n) => n.props?.['data-testid'] === 'online-list'), 'Online section remains usable when local search fails');

  // Case D: online tab omits online badge and scrolls top on page change
  state.tab = 'online';
  state.kugouSearch.data.pagination = { page: 1, total: 24, hasNextPage: true };
  tree = render();
  const nodesD = collect(tree);
  assert.equal(capturedTrackListProps.showOnlineBadge, false);
  const nextBtn = nodesD.find((n) => n.type === 'button' && textOf(n).includes('下一页'));
  nextBtn.props.onClick();
  assert.equal(state.onlinePage, 2);
  assert.equal(state.scrollToCalls.length, 1);
  assert.equal(state.scrollToCalls[0].top, 0);
});

test('3. NowPlayingLyricsSearch removes redundant copy, shows duration, and exposes dialog role', () => {
  const { exports, harness } = loadModule('components/player/NowPlayingLyricsSearch.tsx', (name) => {
    if (name === '../../contexts/ToastContext') return { useToast: () => ({ showToast: () => {} }) };
  });

  harness.beginRender();
  const tree = exports.NowPlayingLyricsSearch({
    isOpen: true,
    isManualLyrics: false,
    onClose: () => {},
    search: {
      input: 'Diamond Heart Alan Walker',
      setInput: () => {},
      submit: () => {},
      clear: () => {},
      select: async () => {},
      save: async () => true,
      remove: async () => true,
      canWrite: true,
      candidates: [
        { hash: 'H1', albumId: 'A1', albumAudioId: 'AA1', title: 'Diamond Heart', artist: 'Alan Walker', album: 'Diamond Heart (Remix)', duration: 240 },
      ],
      preview: null,
      loadingKey: null,
      saving: false,
      error: null,
      search: { loading: false, error: null, refresh: async () => {} },
    },
  });

  const nodes = collect(tree);
  const txt = textOf(tree);
  assert.ok(nodes.some((n) => n.type === 'aside' && n.props?.role === 'dialog'));
  assert.ok(!txt.includes('实时对照'), 'Title must be simplified to 搜歌词');
  assert.ok(!txt.includes('试看满意后可保存'), 'Footer must not contain instructional filler copy');
  assert.ok(txt.includes('04:00'), 'Candidate row shows formatted duration');
});

test('4. KugouCommentsDrawer removes read-only badge, keeps items on append error, and consumes Esc by layer', () => {
  let selectedComment = null;
  let closeDrawerCount = 0;
  let closeRepliesCount = 0;
  const threadMock = {
    scope: 'song-1:hot',
    comments: {
      loading: false,
      error: '502 Bad Gateway',
      data: {
        strCount: '1w',
        count: 10000,
        hasMore: true,
        matched: { albumAudioId: 'AA1' },
        list: [
          { id: 'c1', specialChildId: 'sp1', commentCode: 'code1', userName: '幻宗', userAvatar: null, content: '长文评论', addTime: '2026-01-01', location: '唐山', likeCount: 3799, replyCount: 191, images: ['img1.jpg'] },
        ],
      },
      refresh: async () => {},
      loadMore: async () => {},
    },
    replies: { loading: false, error: null, data: { list: [], hasMore: false }, refresh: async () => {}, loadMore: async () => {} },
    get selectedComment() { return selectedComment; },
    openReplies(c) { selectedComment = c; },
    closeReplies() { selectedComment = null; closeRepliesCount++; },
  };

  const { exports, harness, winBus } = loadModule('components/player/KugouCommentsDrawer.tsx', (name) => {
    if (name === '../../hooks/useCommentThread') return { useCommentThread: () => threadMock };
  });

  const render = () => {
    harness.beginRender();
    const tree = exports.KugouCommentsDrawer({
      isOpen: true,
      song: { id: '1', title: 'Song', artist: 'Artist' },
      onClose: () => { closeDrawerCount++; },
    });
    harness.flushEffects();
    return tree;
  };

  let tree = render();
  const txt = textOf(tree);
  assert.ok(!txt.includes('只读浏览'), 'Must omit redundant read-only badge');
  assert.ok(txt.includes('长文评论'), 'Must retain loaded comments on append failure');
  assert.ok(txt.includes('评论加载失败'), 'Must show append failure retry bar');
  assert.ok(collect(tree).some((n) => n.props?.role === 'tablist'), 'Sort tabs use role=tablist');

  // Open replies and test Esc returns to main list instead of closing drawer
  const repliesBtn = collect(tree).find((n) => n.type === 'button' && textOf(n).includes('191 条回复'));
  repliesBtn.props.onClick();
  tree = render();
  let escPrevented = false;
  let escStopped = false;
  winBus.dispatch('keydown', {
    key: 'Escape',
    preventDefault() { escPrevented = true; },
    stopPropagation() { escStopped = true; this.stopped = true; },
  }, true);
  assert.equal(escPrevented, true);
  assert.equal(escStopped, true);
  assert.equal(closeRepliesCount, 1);
  assert.equal(closeDrawerCount, 0);
});

test('5. NowPlaying background settings has 2 real tabs, radio options without fake badges, and spectrum status', () => {
  let bgMode = 'square';
  let spectrum = false;
  const { exports, harness } = loadModule('components/NowPlaying.tsx', (name) => {
    if (name === '../hooks/usePlayerSubscriptions') {
      return {
        usePlayerState: () => ({ accompaniment: { mode: 'original', pending: false }, previewDetails: null }),
        usePlayerActions: () => ({ setAccompanimentEnabled: async () => {}, cancelAccompaniment: () => {} }),
        usePlayerProgress: () => ({ currentTime: 0 }),
        usePlayerQueue: () => ({ playQueue: [] }),
      };
    }
    if (name === '../contexts/WebUpgradeContext') return { useKugouStatus: () => ({ data: { bound: true, capabilities: { canTransfer: false } } }) };
    if (name === './player/KugouCommentsDrawer') return { KugouCommentsDrawer: () => null };
    if (name === './player/NowPlayingLyricsSearch') return { NowPlayingLyricsSearch: () => null };
    if (name === './kugou/KugouTransferModal') return { KugouTransferModal: () => null };
    if (name === './lyrics/follow') return { createLyricFollower: () => ({ reset() {}, layout() {}, interact() {} }), positionLyric: () => {} };
    if (name === './NowPlayingBackgrounds') return { BackgroundRenderer: ({ children }) => React.createElement('div', null, children), DynamicBackground: () => null };
    if (name === '../utils/apiClient') return { apiClient: {} };
    if (name === '../utils/lyrics') return { activeLyricIndex: () => -1 };
    if (name === '../hooks/usePlayerAppearance') {
      return {
        usePlayerBackground: () => [bgMode, (m) => { bgMode = m; }],
        useProgressSpectrumPreference: () => [spectrum, (v) => { spectrum = v; }],
      };
    }
    if (name === './common/ProgressSpectrum') return { useSpectrumAvailability: () => false };
    if (name === '../hooks/useLyricsSearch') return { useLyricsSearch: () => ({ preview: null, manual: null }) };
    if (name === '../hooks/useSongLyrics') return { useSongLyrics: () => ({ lines: [], plainText: '', loading: false, data: null, error: null, refresh: async () => {} }) };
    if (name === '../contexts/ManualLyricsContext') return { useManualLyrics: () => ({ canEdit: false, open: () => {} }) };
  });

  const render = () => {
    harness.beginRender();
    const tree = exports.NowPlaying({
      song: { id: '1', title: 'Test', artist: 'Artist', source: 'backend' },
      playQueue: [],
      onPlay: () => {},
      onClose: () => {},
      isPlaying: false,
    });
    harness.flushEffects();
    return tree;
  };

  let tree = render();
  const settingsBtn = collect(tree).find((n) => n.type === 'button' && (n.props?.['aria-label'] === '背景设置' || textOf(n).includes('背景设置')));
  settingsBtn.props.onClick();

  tree = render();
  let nodes = collect(tree);
  let txt = textOf(tree);
  const tabs = nodes.filter((n) => n.type === 'button' && n.props?.role === 'tab');
  assert.deepEqual(tabs.map((t) => textOf(t).trim()), ['背景模式', '进度条频谱']);
  assert.ok(!txt.includes('限免') && !txt.includes('VIP'), 'No fake VIP/限免 badges');
  const radios = nodes.filter((n) => n.type === 'button' && n.props?.role === 'radio');
  assert.equal(radios.length, 9, 'All 9 real background modes (including AI Art and Color Vinyl) are radio buttons');

  // Switch to spectrum tab
  tabs[1].props.onClick();
  tree = render();
  txt = textOf(tree);
  assert.ok(txt.includes('关闭') && txt.includes('开启'));
  assert.ok(txt.includes('当前音源不支持实时频谱'));
});

test('6. useKeyboardShortcuts blocks playback shortcuts when dialog is open or button/select is focused', () => {
  let toggleCount = 0;
  let escapeCount = 0;
  const { exports, harness, winBus, fakeDocument } = loadModule('hooks/useKeyboardShortcuts.ts', () => undefined);

  harness.beginRender();
  exports.useKeyboardShortcuts(
    { currentSong: { id: '1' }, isPlaying: false, duration: 100, currentTime: 10, volume: 0.5, handleNext() {}, handlePrev() {}, handleSeek() {}, handleVolumeChange() {} },
    {
      togglePlayPause: () => { toggleCount++; },
      toggleFullScreen: () => {},
      toggleImmersive: () => {},
      toggleLike: () => {},
      closeOverlays: () => { escapeCount++; return true; },
      showToast: () => {},
    },
  );
  harness.flushEffects();

  // Blocked when target is SELECT
  winBus.dispatch('keydown', { code: 'Space', target: { tagName: 'SELECT', closest: () => null }, preventDefault() {} }, false);
  assert.equal(toggleCount, 0);

  // Blocked when Space pressed on a focused button
  winBus.dispatch('keydown', { code: 'Space', target: { tagName: 'BUTTON', closest: () => ({}) }, preventDefault() {} }, false);
  assert.equal(toggleCount, 0);

  // Blocked when a dialog is open in document
  fakeDocument.querySelector = () => ({ role: 'dialog' });
  winBus.dispatch('keydown', { code: 'Space', target: { tagName: 'DIV', closest: () => null }, preventDefault() {} }, false);
  assert.equal(toggleCount, 0);

  // Escape still works when dialog is open
  winBus.dispatch('keydown', { code: 'Escape', target: { tagName: 'DIV', closest: () => null }, preventDefault() {} }, false);
  assert.equal(escapeCount, 1);

  // Works normally when no dialog and target is DIV
  fakeDocument.querySelector = () => null;
  winBus.dispatch('keydown', { code: 'Space', target: { tagName: 'DIV', closest: () => null }, preventDefault() {} }, false);
  assert.equal(toggleCount, 1);
});
