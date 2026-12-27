// Focused component interaction tests for MuseCenter desktop Web upgrade (Phase 1 & Phase 2).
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
  let idCounter = 0;

  const depsChanged = (prevDeps, nextDeps) =>
    !prevDeps || !nextDeps || prevDeps.length !== nextDeps.length || nextDeps.some((d, i) => !Object.is(d, prevDeps[i]));

  const hooks = {
    ...React,
    useState(init) {
      const idx = stateIdx++;
      if (!(idx in states)) {
        states[idx] = typeof init === 'function' ? init() : init;
      }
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
    useId() {
      return `test-id-${++idCounter}`;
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
      for (const effect of effectRecords) effect.cleanup?.();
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

class FakeApiError extends Error {
  constructor(message, status = 0, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function loadModule(relPath, customRequire, extraGlobals = {}) {
  const { outputText } = transpile(relPath);
  const harness = createHooksHarness();
  const exports = {};
  const iconProxy = createIconProxy();
  const fakeWindow = {
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    location: { href: 'http://127.0.0.1/' },
  };
  const fakeDocument = {
    activeElement: null,
    addEventListener() {},
    removeEventListener() {},
  };
  vm.runInNewContext(outputText, {
    exports,
    window: fakeWindow,
    document: fakeDocument,
    localStorage: { getItem: () => null, setItem() {} },
    requestAnimationFrame: (fn) => fn(),
    CustomEvent: class CustomEvent {
      constructor(type, init) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    AbortController,
    URL,
    URLSearchParams,
    console,
    setTimeout,
    clearTimeout,
    ...extraGlobals,
    require(name) {
      if (name === 'react') return { ...harness.hooks, default: harness.hooks };
      if (name === 'lucide-react') return iconProxy;
      if (name.endsWith('apiErrors')) return { ApiError: FakeApiError };
      if (name.endsWith('kugouSourceAddress')) return loadModule('utils/kugouSourceAddress.ts', () => {}).exports;
      const resolved = customRequire(name);
      if (resolved !== undefined) return resolved;
        if (name === '../common/KugouArtwork') return { KugouArtwork: props => React.createElement('img', props) };
      throw new Error(`Unmocked import "${name}" in ${relPath}`);
    },
  });
  return { exports, harness };
}

test('1. SettingsModal preserves static change-password section and adds external sources tab', () => {
  let externalOpenProp = null;
  const { exports, harness } = loadModule('components/SettingsModal.tsx', (name) => {
    if (name === '../hooks/usePlaybackTransportMode') {
      return { usePlaybackTransportMode: () => ({ isProxyEnabled: false, setProxyEnabled: () => {} }) };
    }
    if (name === '../utils/apiClient') return { apiClient: { changePassword: async () => {}, logout: () => {} } };
    if (name === '../contexts/ToastContext') return { useToast: () => ({ showToast: () => {} }) };
    if (name === './mcp/McpSettingsPanel') return { McpSettingsPanel: () => React.createElement('div', null, 'MCP') };
    if (name === './settings/ExternalSourcesPanel') {
      return {
        ExternalSourcesPanel: ({ isOpen }) => {
          externalOpenProp = isOpen;
          return React.createElement('div', { 'data-panel': 'external' }, 'ExternalSourcesPanel');
        },
      };
    }
  });

  const render = () => {
    harness.beginRender();
    return exports.SettingsModal({ onClose: () => {} });
  };

  let tree = render();
  let nodes = collect(tree);
  assert.equal(nodes.filter((n) => n.type === 'details').length, 0, 'Change-password must remain static without <details>');
  assert.ok(nodes.some((n) => n.type === 'h3' && textOf(n).includes('修改密码')));

  const tabs = nodes.filter((n) => n.type === 'button' && n.props?.role === 'tab');
  assert.deepEqual(tabs.map((t) => textOf(t).trim()), ['常规', '外部源', 'AI 与 MCP']);

  const externalTab = tabs.find((t) => textOf(t).trim() === '外部源');
  externalTab.props.onClick();

  tree = render();
  nodes = collect(tree);
  assert.equal(externalOpenProp, true);
  assert.ok(nodes.some((n) => n.props?.['data-panel'] === 'external'));
});

test('2. ExternalSourcesPanel requires editable fields even for an administrator', () => {
  const { exports, harness } = loadModule('components/settings/ExternalSourcesPanel.tsx', (name) => {
    if (name === '../../contexts/WebUpgradeContext') {
      return {
        useWebUpgrade: () => ({
          session: { status: 'ready', generation: 1, identity: { userId: '2', role: 'admin' } },
          busy: false,
          testSource: async () => { throw new Error('forbidden'); },
          saveSource: async () => { throw new Error('forbidden'); },
          unbindSource: async () => { throw new Error('forbidden'); },
        }),
        useExternalSources: () => ({
          loading: false,
          error: null,
          refresh: async () => {},
          data: {
            list: [{
              provider: 'kugou', name: '酷狗音乐', subtitle: '在线音乐源',
              bound: true, enabled: true, online: false, latencyMs: null, hasSessionCookie: false,
            }],
          },
        }),
        useKugouStatus: () => ({
          loading: false,
          error: null,
          refresh: async () => {},
          data: { bound: true, enabled: true, online: true, latencyMs: 38 },
        }),
      };
    }
    if (name === '../../contexts/ToastContext') return { useToast: () => ({ showToast: () => {} }) };
    if (name === '../../utils/apiClient') return { apiClient: { refreshSongLyrics: () => {} } };
  });

  harness.beginRender();
  const panel = exports.ExternalSourcesPanel({ isOpen: true });
  const tree = panel.type(panel.props);
  const nodes = collect(tree);
  assert.equal(nodes.filter((n) => n.type === 'input').length, 0);
  const fullText = textOf(tree);
  assert.ok(fullText.includes('在线 · 38ms'), 'Non-admin should see online status from /api/kugou/status');
  assert.ok(!fullText.includes('测试连接') && !fullText.includes('解绑'));
});

test('3. ExternalSourcesPanel tests and binds authorized loopback addresses and clears state across accounts', async () => {
  const calls = [];
  const toasts = [];
  let generation = 1;
  let renderKey;
  let replyToProbe;
  let replyToSave;
  let configured = 'http://127.0.0.1:13500';
  const { exports, harness } = loadModule('components/settings/ExternalSourcesPanel.tsx', (name) => {
    if (name === '../../contexts/WebUpgradeContext') {
      return {
        useWebUpgrade: () => {
          const current = generation;
          return {
            session: { generation: current },
            isCurrent: () => current === generation,
            busy: false,
            testSource: async (url, signal) => {
              calls.push(['test', url]);
              if (replyToProbe) return replyToProbe(signal);
              return { online: true, latencyMs: 22 };
            },
            saveSource: async (url) => {
              calls.push(['save', url]);
              if (replyToSave) return replyToSave();
            },
            unbindSource: async () => { calls.push(['unbind']); },
          };
        },
        useExternalSources: () => ({
          loading: false,
          error: null,
          refresh: async () => {},
          data: {
            list: [{
              provider: 'kugou', name: '酷狗音乐', subtitle: '在线音乐源',
              bound: true, enabled: true, online: false, latencyMs: null, hasSessionCookie: true,
              baseUrl: configured, defaultBaseUrl: configured,
            }],
          },
        }),
        useKugouStatus: () => ({
          loading: false, error: null, refresh: async () => {},
          data: { bound: true, enabled: true, online: true, latencyMs: 22 },
        }),
      };
    }
    if (name === '../../contexts/ToastContext') return { useToast: () => ({ showToast: text => toasts.push(text) }) };
  });

  const render = () => {
    const panel = exports.ExternalSourcesPanel({ isOpen: true });
    if (renderKey !== panel.key) harness.unmount();
    renderKey = panel.key;
    harness.beginRender();
    const tree = panel.type(panel.props);
    harness.flushEffects();
    return tree;
  };

  const find = type => collect(render()).find(n => n.type === type);
  const press = label => collect(render()).find(n => n.type === 'button' && textOf(n).trim() === label).props.onClick();
  const enter = value => find('input').props.onChange({ target: { value } });
  const save = () => find('form').props.onSubmit({ preventDefault() {} });
  render();
  assert.equal(find('input').props.value, configured);
  assert.equal(find('form').props.noValidate, true);
  assert.match(textOf(render()), /在线 · 22ms/);

  for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
    const url = `http://${host}:13500`;
    enter(url);
    await press('测试连接');
    assert.match(textOf(render()), /连接正常/);
    await save();
    assert.deepEqual(calls.splice(0), [['test', url], ['save', url]]);
  }
  enter('ftp://localhost:13500');
  await press('测试连接');
  await save();
  assert.match(textOf(render()), /请输入有效的/);
  assert.deepEqual(calls, []);

  enter('http://localhost:13500');
  let finishProbe;
  let probeSignal;
  replyToProbe = signal => new Promise(resolve => { finishProbe = resolve; probeSignal = signal; });
  const probing = press('测试连接');
  press('解绑');
  generation++;
  configured = undefined;
  render();
  assert.equal(probeSignal.aborted, true);
  finishProbe({ online: true, latencyMs: 999 });
  await probing;
  assert.equal(find('input'), undefined);
  assert.doesNotMatch(textOf(render()), /连接正常|确认解绑|999/);

  generation++;
  configured = 'http://[::1]:13500';
  render();
  assert.equal(find('input').props.value, configured);
  let finishSave;
  replyToSave = () => new Promise(resolve => { finishSave = resolve; });
  const priorToastCount = toasts.length;
  const saving = save();
  generation++;
  render();
  finishSave();
  await saving;
  assert.equal(toasts.length, priorToastCount);
  press('解绑');
  await press('确认解绑');
  assert.deepEqual(calls, [['test', 'http://localhost:13500'], ['save', 'http://[::1]:13500'], ['unbind']]);
});

test('4. KugouOnlineTrackList respects canTransfer permission and dispatches preview/queue actions', () => {
  const { exports, harness } = loadModule('components/kugou/KugouOnlineTrackList.tsx', (name) => {
    if (name === '../../utils/formatters') return { formatDuration: () => '03:20' };
    if (name === '../../utils/kugouPlayback') {
      return {
        isKugouTrackPlaying: (id, t) => Boolean(id && id.includes(t.hash)),
        kugouTrackKey: (t) => `${t.hash}:${t.albumId ?? ''}:${t.albumAudioId ?? ''}`,
      };
    }
    if (name === '../common/LazyImage') return { LazyImage: () => React.createElement('img') };
  });

  const track = {
    hash: 'abc123', title: '夜曲', artist: '周杰伦', album: '十一月的萧邦',
    duration: 200, availableQualities: ['flac'], bestQuality: 'flac', bestQualityLabel: '无损', privilege: 0,
  };
  const actions = [];

  harness.beginRender();
  const treeNoTransfer = exports.KugouOnlineTrackList({
    tracks: [track], currentSongId: null, isPlaying: false, canTransfer: false,
    onPlayTrack: (t) => actions.push(['play', t.hash]),
    onPlayNextTrack: (t) => actions.push(['next', t.hash]),
    onAddTrackToQueue: (t) => actions.push(['queue', t.hash]),
    onTransferTrack: (t) => actions.push(['transfer', t.hash]),
  });
  assert.ok(!textOf(treeNoTransfer).includes('转存'), 'Transfer button must be hidden when canTransfer is false');

  harness.beginRender();
  const treeCanTransfer = exports.KugouOnlineTrackList({
    tracks: [track], currentSongId: null, isPlaying: false, canTransfer: true,
    onPlayTrack: (t) => actions.push(['play', t.hash]),
    onPlayNextTrack: (t) => actions.push(['next', t.hash]),
    onAddTrackToQueue: (t) => actions.push(['queue', t.hash]),
    onTransferTrack: (t) => actions.push(['transfer', t.hash]),
  });
  const nodes = collect(treeCanTransfer);
  const transferBtn = nodes.find((n) => n.type === 'button' && textOf(n).includes('转存'));
  assert.ok(transferBtn);
  transferBtn.props.onClick();
  const nextBtn = nodes.find((n) => n.type === 'button' && n.props?.title === '下一首播放');
  nextBtn.props.onClick();
  assert.deepEqual(actions, [['transfer', 'abc123'], ['next', 'abc123']]);
});

test('5. KugouTransferModal blocks unauthorized/no-writable-source and hides viper_tape', async () => {
  let submitted = null;
  const mockStatus = {
    bound: true, enabled: true, online: true, latencyMs: 10,
    defaultQuality: 'viper_clear',
    qualityFallback: ['viper_tape', 'viper_clear', 'flac', '320'],
    qualityLabels: { viper_clear: '蝰蛇清晰', flac: '无损', '320': 'HQ' },
    writableSources: [{ id: 'src-1', name: '本地库', type: 'local', status: 'connected' }],
    defaultTargetPath: '/',
    capabilities: { canPreview: true, canTransfer: true, transferReason: null },
  };
  const { exports, harness } = loadModule('components/kugou/KugouTransferModal.tsx', (name) => {
    if (name === '../../contexts/WebUpgradeContext') {
      return {
        useWebUpgrade: () => ({
          session: { status: 'ready', generation: 1 },
          busy: false,
          submitTransfers: async (items, target) => {
            submitted = { items, target };
            return { tasks: [], errors: [{ hash: 'h1', title: '测试歌', error: 'TRACK_DOWNLOAD_NOT_AUTHORIZED' }] };
          },
        }),
        useKugouStatus: () => ({ loading: false, error: null, data: mockStatus }),
      };
    }
    if (name === '../../hooks/useWebUpgradeQueries') {
      return { useBoundWebDavDirectories: () => ({ loading: false, error: null, data: [] }) };
    }
    if (name === '../../contexts/ToastContext') return { useToast: () => ({ showToast: () => {} }) };
    if (name === '../../utils/formatters') return { formatDuration: () => '04:00' };
  });

  const render = () => {
    harness.beginRender();
    const tree = exports.KugouTransferModal({
      isOpen: true,
      items: [{ hash: 'h1', title: '测试歌', artist: '歌手', album: '专辑', duration: 240 }],
      onClose: () => {},
    });
    harness.flushEffects();
    return tree;
  };

  render();
  let tree = render();
  let nodes = collect(tree);
  const options = nodes.filter((n) => n.type === 'option').map((o) => o.props.value);
  assert.ok(!options.includes('viper_tape'), 'viper_tape must never appear in quality options');

  const submitBtn = nodes.find((n) => n.type === 'button' && textOf(n).includes('开始转存'));
  assert.equal(submitBtn.props.disabled, false);
  await submitBtn.props.onClick({ preventDefault() {} });

  tree = render();
  assert.equal(submitted.target.sourceId, 'src-1');
  assert.ok(textOf(tree).includes('提供方未授权下载，当前仅支持在线试听'));
});

test('6. KugouTransferPanel disables delete for active tasks and plays completed library song', async () => {
  const played = [];
  const deleted = [];
  const tasks = [
    {
      id: 't-active', status: 'downloading', progress: 45, stageMessage: '下载中',
      hash: 'h1', title: '进行中歌曲', artist: 'A', songId: null, error: null,
      requestedQuality: 'flac', resolvedQuality: null, sourceId: 's1', sourceName: '本地', targetPath: '/', filename: null, createdAt: null, updatedAt: null,
    },
    {
      id: 't-done', status: 'completed', progress: 100, stageMessage: '已入库',
      hash: 'h2', title: '已完成歌曲', artist: 'B', songId: '88', error: null,
      requestedQuality: 'flac', resolvedQuality: 'flac', sourceId: 's1', sourceName: '本地', targetPath: '/', filename: 'b.flac', createdAt: null, updatedAt: null,
    },
  ];
  const { exports, harness } = loadModule('components/kugou/KugouTransferPanel.tsx', (name) => {
    if (name === '../../contexts/WebUpgradeContext') {
      return {
        useWebUpgrade: () => ({
          session: { status: 'ready', generation: 1 },
          getTransferredSong: async (task) => ({ id: task.songId, song_id: task.songId, title: task.title, artist: task.artist, source: 'backend' }),
          deleteTransfer: async (id) => { deleted.push(id); },
        }),
      };
    }
    if (name === '../../hooks/useWebUpgradeQueries') {
      return { useKugouTransferTasks: () => ({ loading: false, error: null, data: { list: tasks }, refresh: async () => {} }) };
    }
    if (name === '../../utils/webUpgradeWorkflows') {
      return { isTransferActive: (t) => t.status !== 'completed' && t.status !== 'failed' };
    }
    if (name === './KugouTransferModal') {
      return { KugouTransferModal: () => null, formatTransferError: (m) => m };
    }
    if (name === '../common/LazyImage') {
      return { LazyImage: (p) => React.createElement('img', p) };
    }
  });

  harness.beginRender();
  const tree = exports.KugouTransferPanel({
    isOpen: true, canTransfer: true, onPlay: (s) => played.push(s), showToast: () => {},
  });
  const nodes = collect(tree);

  const activeDelBtn = nodes.find((n) => n.type === 'button' && n.props?.['aria-label'] === '删除记录 进行中歌曲');
  assert.equal(activeDelBtn.props.disabled, true, 'Active task delete button must be disabled');

  const doneDelBtn = nodes.find((n) => n.type === 'button' && n.props?.['aria-label'] === '删除记录 已完成歌曲');
  assert.equal(doneDelBtn.props.disabled, false);
  await doneDelBtn.props.onClick();
  assert.deepEqual(deleted, ['t-done']);

  const playBtn = nodes.find((n) => n.type === 'button' && textOf(n).includes('立即播放'));
  playBtn.props.onClick();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(played.length, 1);
  assert.equal(played[0].song_id, '88');
});

test('7. MetadataScrapeSection previews and confirms match only for admin with bound source', async () => {
  const confirmedPreviews = [];
  let appliedCount = 0;
  const samplePreview = {
    status: 'preview',
    songId: '42',
    query: '稻香',
    matched: { hash: 'm1', title: '稻香', artist: '周杰伦', album: '魔杰座', duration: 220, matchScore: 98, availableQualities: [], bestQuality: 'flac', bestQualityLabel: '无损', privilege: 0 },
    candidates: [{ hash: 'm1', title: '稻香', artist: '周杰伦', album: '魔杰座', duration: 220, matchScore: 98, availableQualities: [], bestQuality: 'flac', bestQualityLabel: '无损', privilege: 0 }],
    previewPatch: { album: '魔杰座' },
    willUpdateCover: true,
    song: {},
  };

  const { exports, harness } = loadModule('components/metadata/MetadataScrapeSection.tsx', (name) => {
    if (name === '../../contexts/WebUpgradeContext') {
      return {
        useWebUpgrade: () => ({
          session: { status: 'ready', generation: 1, identity: { userId: '1', role: 'admin' } },
          busy: false,
          previewScrape: async () => samplePreview,
          confirmScrape: async (p) => { confirmedPreviews.push(p); return { status: 'updated' }; },
          discardScrapePreview: () => {},
        }),
        useKugouStatus: () => ({ data: { bound: true } }),
      };
    }
    if (name === '../../contexts/ToastContext') return { useToast: () => ({ showToast: () => {} }) };
    if (name === '../../utils/apiClient') return { apiClient: { refreshSongLyrics: () => {} } };
  });

  const render = () => {
    harness.beginRender();
    return exports.MetadataScrapeSection({
      songId: '42',
      currentValues: { title: '稻香', artist: '周杰伦', album: '', year: '' },
      onApplied: () => { appliedCount++; },
    });
  };

  let tree = render();
  let nodes = collect(tree);
  const triggerBtn = nodes.find((n) => n.type === 'button' && textOf(n).trim() === '开始刮削');
  triggerBtn.props.onClick();
  await new Promise((r) => setTimeout(r, 0));

  tree = render();
  nodes = collect(tree);
  assert.ok(textOf(tree).includes('魔杰座'), 'Preview diff must display matched album');
  const applyBtn = nodes.find((n) => n.type === 'button' && textOf(n).includes('应用所选匹配'));
  applyBtn.props.onClick();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(confirmedPreviews.length, 1);
  assert.equal(appliedCount, 1);
});

test('8. PlayerControl hides library-only buttons for kugou-preview and wires autoplay/accompaniment recovery', () => {
  const calls = [];
  const { exports, harness } = loadModule('components/PlayerControl.tsx', (name) => {
    if (name === '../hooks/usePlayerSubscriptions') {
      return {
        usePlayerProgress: () => ({ currentTime: 10, duration: 60 }),
        usePlayerState: () => ({
          accompaniment: { mode: 'original', pending: false, error: null },
          previewDetails: { isTrial: true, quality: '128', qualityLabel: '标准', downloadAllowed: false, duration: 60 },
          bufferState: { phase: 'paused', cache: 'none', bytes: 0, attempt: 0, message: '', autoplayBlocked: true },
        }),
        usePlayerActions: () => ({
          setAccompanimentEnabled: (v) => calls.push(['accomp', v]),
          cancelAccompaniment: () => calls.push(['cancelAccomp']),
          setIsPlaying: (v) => calls.push(['play', v]),
          handlePlaySong: (s) => calls.push(['retry', s.id]),
        }),
      };
    }
    if (name === '../contexts/WebUpgradeContext') {
      return { useKugouStatus: () => ({ data: { capabilities: { canTransfer: true } } }) };
    }
    if (name === '../contexts/ToastContext') return { useToast: () => ({ showToast: () => {} }) };
    if (name === './kugou/KugouTransferModal') return { KugouTransferModal: () => null };
    if (name === './SleepTimer') return { SleepTimer: () => null };
    if (name === './common/ProgressSpectrum') return { ProgressSpectrum: () => null };
    if (name === './common/LazyImage') return { LazyImage: () => React.createElement('img') };
    if (name === '../utils/formatters') return { formatDuration: (s) => `${s}s` };
    if (name === '../types') return { PlayMode: { SEQUENCE: 'SEQUENCE', SINGLE_LOOP: 'SINGLE_LOOP', SHUFFLE: 'SHUFFLE' } };
  });

  harness.beginRender();
  const tree = exports.PlayerControl({
    currentSong: {
      id: 'kugou:1', source: 'kugou-preview', title: '试听曲', artist: '歌手', album: '', duration: '01:00',
      kugouTrack: { hash: 'h1', duration: 60 },
    },
    isPlaying: false, onPlayPause: () => {}, isFullScreen: true, onToggleFullScreen: () => {},
    currentTime: 10, duration: 60, volume: 0.8, onSeek: () => {}, onVolumeChange: () => {},
    playMode: 'SEQUENCE', onToggleMode: () => {}, onNext: () => {}, onPrev: () => {},
    isBuffering: false, onToggleQueue: () => {}, onToggleLike: () => {},
  });
  const nodes = collect(tree);
  assert.ok(textOf(tree).includes('片段试听'));
  assert.equal(nodes.filter((n) => n.props?.['data-icon'] === 'Heart').length, 0, 'Preview track must hide favorite heart');
  assert.equal(nodes.filter((n) => n.props?.['data-icon'] === 'Download').length, 0, 'Preview track must hide library download');

  const resumeBtn = nodes.find((n) => n.type === 'button' && textOf(n).includes('点击继续'));
  assert.ok(resumeBtn);
  resumeBtn.props.onClick();

  // In full-screen NowPlaying, accompaniment lives in the top-right glass bar to avoid duplicate buttons.
  assert.equal(
    nodes.find((n) => n.type === 'button' && n.props?.['aria-label'] === '切换伴奏模式'),
    undefined,
    'Fullscreen bottom bar avoids duplicating top-right accompaniment button',
  );

  // Outside full-screen, the bottom bar exposes the accompaniment toggle.
  harness.beginRender();
  const miniTree = exports.PlayerControl({
    currentSong: {
      id: 'kugou:1', source: 'kugou-preview', title: '试听曲', artist: '歌手', album: '', duration: '01:00',
      kugouTrack: { hash: 'h1', duration: 60 },
    },
    isPlaying: false, onPlayPause: () => {}, isFullScreen: false, onToggleFullScreen: () => {},
    currentTime: 10, duration: 60, volume: 0.8, onSeek: () => {}, onVolumeChange: () => {},
    playMode: 'SEQUENCE', onToggleMode: () => {}, onNext: () => {}, onPrev: () => {},
    isBuffering: false, onToggleQueue: () => {}, onToggleLike: () => {},
  });
  const miniNodes = collect(miniTree);
  const accompBtn = miniNodes.find((n) => n.type === 'button' && n.props?.['aria-label'] === '切换伴奏模式');
  assert.ok(accompBtn);
  accompBtn.props.onClick();

  assert.deepEqual(calls, [['play', true], ['accomp', true]]);
});

test('9. KugouCommentsDrawer stays read-only and navigates into threaded replies', () => {
  let selectedComment = null;
  const comment = {
    id: 'c1', specialChildId: 'sc1', commentCode: 'code1',
    content: '很好听的旋律', userName: '听众甲', userAvatar: null,
    likeCount: 88, replyCount: 2, addTime: '2026-12-27', location: '上海',
    images: [], replyToUser: '', replyToContent: '',
  };
  const { exports, harness } = loadModule('components/player/KugouCommentsDrawer.tsx', (name) => {
    if (name === '../../hooks/useCommentThread') {
      return {
        useCommentThread: () => ({
          scope: '1:hot',
          get selectedComment() { return selectedComment; },
          openReplies(c) { selectedComment = c; },
          closeReplies() { selectedComment = null; },
          comments: {
            loading: false, error: null, refresh: async () => {}, loadMore: async () => {},
            data: { sort: 'hot', count: 12, strCount: '12', page: 1, hasMore: false, matched: { albumAudioId: 'aa-1' }, list: [comment] },
          },
          replies: {
            loading: false, error: null, refresh: async () => {}, loadMore: async () => {},
            data: {
              count: 1, page: 1, hasMore: false,
              list: [{
                id: 'r1', specialChildId: 'sc1', commentCode: 'code1',
                content: '同感！', userName: '听众乙', userAvatar: null,
                likeCount: 3, replyCount: 0, addTime: '2026-12-27', location: '北京',
                images: [], replyToUser: '听众甲', replyToContent: '很好听的旋律',
              }],
            },
          },
        }),
      };
    }
    if (name === '../../utils/kugouPlayback') {
      return { kugouReplyKey: (c, a) => ({ specialId: c.specialChildId, tid: c.id, albumAudioId: a }) };
    }
  });

  const render = () => {
    harness.beginRender();
    const tree = exports.KugouCommentsDrawer({
      isOpen: true,
      song: { id: '1', song_id: '1', title: '晴天', artist: '周杰伦', source: 'backend' },
      onClose: () => {},
    });
    harness.flushEffects();
    return tree;
  };

  render();
  let tree = render();
  let nodes = collect(tree);
  assert.equal(nodes.filter((n) => n.type === 'textarea' || n.type === 'input').length, 0, 'Comments drawer must be read-only');
  assert.ok(textOf(tree).includes('很好听的旋律'));

  const replyBtn = nodes.find((n) => n.type === 'button' && textOf(n).includes('2 条回复'));
  assert.ok(replyBtn);
  replyBtn.props.onClick();

  render();
  tree = render();
  assert.equal(selectedComment.id, 'c1');
  assert.ok(textOf(tree).includes('回复 @听众甲'));
  assert.ok(textOf(tree).includes('同感！'));
});

test('10. ProfileEditModal validates avatar MIME/size and saves trimmed nickname', async () => {
  const saved = [];
  const { exports, harness } = loadModule('components/profile/ProfileEditModal.tsx', (name) => {
    if (name === '../../contexts/WebUpgradeContext') {
      return {
        useWebUpgrade: () => ({
          busy: false,
          updateProfile: async (nick) => ({ id: 'u1', nickname: nick, role: 'user', roles: ['user'], vipLevel: 0, avatarUrl: '/api/user/avatars/a.png' }),
          uploadAvatar: async () => { throw new Error('should not upload invalid file'); },
        }),
      };
    }
    if (name === '../../contexts/ToastContext') return { useToast: () => ({ showToast: () => {} }) };
    if (name === '../../utils/apiClient') return { resolveFileUrl: (u) => u };
  });

  const render = () => {
    harness.beginRender();
    return exports.ProfileEditModal({
      isOpen: true,
      initialNickname: '旧昵称',
      initialAvatarUrl: null,
      onClose: () => {},
      onSaved: (p) => saved.push(p),
    });
  };

  let tree = render();
  let nodes = collect(tree);
  const fileInput = nodes.find((n) => n.type === 'input' && n.props.type === 'file');

  // Oversized file rejected before upload
  await fileInput.props.onChange({
    target: { files: [{ type: 'image/png', size: 6 * 1024 * 1024 }], value: 'big.png' },
  });
  tree = render();
  assert.ok(textOf(tree).includes('5 MB'));

  // Unsupported MIME rejected before upload
  await fileInput.props.onChange({
    target: { files: [{ type: 'image/gif', size: 1000 }], value: 'a.gif' },
  });
  tree = render();
  assert.ok(textOf(tree).includes('PNG、JPEG、WebP'));

  // Valid nickname save
  nodes = collect(tree);
  const nickInput = nodes.find((n) => n.type === 'input' && n.props.id === 'profile-nickname');
  nickInput.props.onChange({ target: { value: '  新昵称  ' } });
  tree = render();
  nodes = collect(tree);
  const form = nodes.find((n) => n.type === 'form');
  await form.props.onSubmit({ preventDefault() {} });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].nickname, '新昵称');
});

test('11. BatchScrapeModal starts directory scrape and stops running scrape', async () => {
  const started = [];
  let stopped = 0;
  let running = false;
  const { exports, harness } = loadModule('components/cloud/BatchScrapeModal.tsx', (name) => {
    if (name === '../../contexts/WebUpgradeContext') {
      return {
        useWebUpgrade: () => ({
          busy: false,
          startScrape: async (batch) => { started.push(batch); running = true; },
          stopScrape: async () => { stopped++; },
        }),
      };
    }
    if (name === '../../hooks/useWebUpgradeQueries') {
      return {
        useScrapeDirectories: () => ({
          loading: false, error: null,
          data: [{ sourceId: 'src-1', sourceName: '本地库', path: '/Pop', songCount: 20, missingMetaCount: 5 }],
        }),
        useScrapeProgress: () => ({
          loading: false, error: null, refresh: async () => {},
          data: running
            ? { isScraping: true, mode: 'fill_missing', sourceId: 'src-1', targetPath: '/Pop', currentSongId: '1', currentSongTitle: '晴天', totalCount: 20, processedCount: 5, updatedCount: 4, skippedCount: 1, failedCount: 0, stopRequested: false, errors: [], recentResults: [] }
            : { isScraping: false, mode: 'fill_missing', sourceId: null, targetPath: null, currentSongId: null, currentSongTitle: '', totalCount: 0, processedCount: 0, updatedCount: 0, skippedCount: 0, failedCount: 0, stopRequested: false, errors: [], recentResults: [] },
        }),
      };
    }
    if (name === '../../contexts/ToastContext') return { useToast: () => ({ showToast: () => {} }) };
    if (name === '../../utils/apiClient') return { apiClient: { refreshSongLyrics: () => {} } };
  });

  const render = () => {
    harness.beginRender();
    const tree = exports.BatchScrapeModal({ isOpen: true, onClose: () => {} });
    harness.flushEffects();
    return tree;
  };

  render();
  let tree = render();
  let nodes = collect(tree);
  const startBtn = nodes.find((n) => n.type === 'button' && textOf(n).includes('开始刮削'));
  assert.ok(startBtn);
  startBtn.props.onClick();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(started.length, 1);
  assert.equal(started[0].targetPath, '/Pop');

  tree = render();
  nodes = collect(tree);
  assert.ok(textOf(tree).includes('晴天'));
  const stopBtn = nodes.find((n) => n.type === 'button' && textOf(n).includes('停止刮削'));
  assert.ok(stopBtn);
  stopBtn.props.onClick();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(stopped, 1);
});

test('12. NowPlayingLyricsSearch previews candidate lyrics and allows admin cloud save/clear on library song only', async () => {
  const actions = [];
  const candidate = { hash: 'lh1', title: '七里香', artist: '周杰伦', album: '七里香', duration: 299 };
  let preview = null;
  const { exports, harness } = loadModule('components/player/NowPlayingLyricsSearch.tsx', (name) => {
    if (name === '../../utils/formatters') return { formatDuration: () => '04:59' };
    if (name === '../../utils/kugouPlayback') return { kugouTrackKey: (t) => t.hash };
    if (name === '../../contexts/ToastContext') return { useToast: () => ({ showToast: () => {} }) };
    if (name === '../common/LazyImage') return { LazyImage: (p) => React.createElement('img', p) };
  });

  const render = (canWrite) => {
    harness.beginRender();
    const tree = exports.NowPlayingLyricsSearch({
      isOpen: true,
      isManualLyrics: true,
      onClose: () => {},
      search: {
        input: '七里香',
        setInput: () => {},
        submit: () => {},
        clear: () => { preview = null; },
        select: async (t) => { preview = { track: t, trackKey: t.hash }; actions.push(['select', t.hash]); },
        save: async () => { actions.push(['save']); return true; },
        remove: async () => { actions.push(['remove']); return true; },
        canWrite,
        candidates: [candidate],
        preview,
        loadingKey: null,
        saving: false,
        error: null,
        search: { loading: false, error: null, refresh: async () => {} },
      },
    });
    harness.flushEffects();
    return tree;
  };

  let tree = render(true);
  let nodes = collect(tree);
  const candidateBtn = nodes.find((n) => n.type === 'button' && textOf(n).includes('七里香'));
  await candidateBtn.props.onClick();

  tree = render(true);
  nodes = collect(tree);
  const saveBtn = nodes.find((n) => n.type === 'button' && textOf(n).includes('保存到云端'));
  await saveBtn.props.onClick();

  const clearBtn = nodes.find((n) => n.type === 'button' && textOf(n).includes('恢复自动'));
  await clearBtn.props.onClick();
  assert.deepEqual(actions, [['select', 'lh1'], ['save'], ['remove']]);

  // Online preview song (canWrite=false) must not show cloud save footer
  const previewTree = render(false);
  assert.ok(!textOf(previewTree).includes('保存到云端'));
});
