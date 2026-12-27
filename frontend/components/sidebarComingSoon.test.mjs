// Focused non-browser verification for desktop Sidebar "播客" / "现场" coming-soon toast feedback.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { test } from 'node:test';
import React from 'react';
import ts from 'typescript';

const frontendRoot = path.resolve(import.meta.dirname, '..');
const EXPECTED_MESSAGE = '正在努力开发中，敬请期待';

function transpileFile(relPath) {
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
  assert.equal(errors.length, 0, `Unexpected TS diagnostics in ${relPath}`);
  return { source, outputText: compiled.outputText };
}

function collectElements(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(collectElements);
  const children = React.Children.toArray(node.props?.children);
  if (typeof node.type === 'function') {
    return [node, ...collectElements(node.type(node.props))];
  }
  return [node, ...children.flatMap(collectElements)];
}

function textContent(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node || typeof node !== 'object') return '';
  if (Array.isArray(node)) return node.map(textContent).join('');
  return React.Children.toArray(node.props?.children).map(textContent).join('');
}

function loadSidebarModule({ useRealContextMenu = false } = {}) {
  const { outputText } = transpileFile('components/Sidebar.tsx');
  const states = [];
  let stateIdx = 0;

  const hooks = {
    ...React,
    useState(init) {
      const idx = stateIdx++;
      if (!(idx in states)) states[idx] = init;
      return [
        states[idx],
        (next) => {
          states[idx] = typeof next === 'function' ? next(states[idx]) : next;
        },
      ];
    },
  };

  const iconProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        return function IconStub(props) {
          return React.createElement('svg', { 'data-icon': String(prop), ...props });
        };
      },
    },
  );

  const ViewEnum = {
    HOME: 'HOME',
    FAVORITES: 'FAVORITES',
    RECENTLY_PLAYED: 'RECENTLY_PLAYED',
    LOCAL_DOWNLOADS: 'LOCAL_DOWNLOADS',
    CLOUD_DISK: 'CLOUD_DISK',
    PLAYLIST_DETAIL: 'PLAYLIST_DETAIL',
  };

  let PlaylistContextMenuModule = { PlaylistContextMenu: () => null };
  if (useRealContextMenu) {
    const { outputText: menuOutput } = transpileFile('components/common/PlaylistContextMenu.tsx');
    const menuHooks = {
      ...React,
      useState(init) {
        return [init, () => {}];
      },
      useRef(init) {
        return { current: init };
      },
      useEffect() {},
      useLayoutEffect() {},
    };
    const menuExports = {};
    vm.runInNewContext(menuOutput, {
      exports: menuExports,
      require(name) {
        if (name === 'react') return { ...menuHooks, default: menuHooks };
        if (name === 'lucide-react') return iconProxy;
        if (name === '../../types') return { View: ViewEnum };
        if (name === '../common/LazyImage') return { LazyImage: () => null };
        throw new Error(`Unexpected dependency in PlaylistContextMenu.tsx: ${name}`);
      },
    });
    PlaylistContextMenuModule = menuExports;
  }

  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    require(name) {
      if (name === 'react') return { ...hooks, default: hooks };
      if (name === 'lucide-react') return iconProxy;
      if (name === '../types') return { View: ViewEnum };
      if (name === '../contexts/TransferActivityContext') {
        return {
          useTransferActivity: () => ({
            activeCount: 0,
            download: { active: 0 },
            upload: { active: 0 },
          }),
        };
      }
      if (name === './transfer/transferIndicatorHelpers') {
        return {
          buildTransferAriaLabel: () => ({ ariaLabel: '传输', title: '传输' }),
          formatTransferCount: (n) => String(n),
          getTransferIconVisualSpec: () => ({
            showHalo: false,
            haloToneClass: '',
            haloMotionClass: '',
            iconMotionClass: '',
            iconColorClass: undefined,
            isWaitingOnly: false,
          }),
        };
      }
      if (name === './common/PlaylistContextMenu') {
        return PlaylistContextMenuModule;
      }
      if (name === './common/Toast') {
        return {};
      }
      throw new Error(`Unexpected dependency in Sidebar.tsx: ${name}`);
    },
  });

  return {
    Sidebar: exports.Sidebar,
    SIDEBAR_UNDEVELOPED_NAV_MESSAGE: exports.SIDEBAR_UNDEVELOPED_NAV_MESSAGE,
    View: ViewEnum,
    resetState: () => {
      stateIdx = 0;
    },
  };
}

function loadToastProviderHarness() {
  const { outputText: toastOutput } = transpileFile('components/common/Toast.tsx');
  const { outputText: contextOutput } = transpileFile('contexts/ToastContext.tsx');

  let providerState = null;
  let toastShouldRender = false;
  const refs = [];
  let refIdx = 0;
  let capturedContextValue = null;

  let nextTimerId = 1;
  const timers = new Map();
  let clearedTimerIds = [];

  const fakeSetTimeout = (fn, ms) => {
    const id = nextTimerId++;
    timers.set(id, { fn, ms });
    return id;
  };
  const fakeClearTimeout = (id) => {
    clearedTimerIds.push(id);
    timers.delete(id);
  };

  const iconProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        return function IconStub(props) {
          return React.createElement('svg', { 'data-icon': String(prop), ...props });
        };
      },
    },
  );

  let toastCleanup = null;
  const toastHooks = {
    ...React,
    useState(init) {
      if (toastShouldRender === undefined) toastShouldRender = init;
      return [
        toastShouldRender,
        (next) => {
          toastShouldRender = typeof next === 'function' ? next(toastShouldRender) : next;
        },
      ];
    },
    useEffect(fn) {
      if (typeof toastCleanup === 'function') {
        toastCleanup();
        toastCleanup = null;
      }
      const cleanup = fn();
      if (typeof cleanup === 'function') {
        toastCleanup = cleanup;
      }
    },
  };

  const toastExports = {};
  vm.runInNewContext(toastOutput, {
    exports: toastExports,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    require(name) {
      if (name === 'react') return { ...toastHooks, default: toastHooks };
      if (name === 'lucide-react') return iconProxy;
      throw new Error(`Unexpected dependency in Toast.tsx: ${name}`);
    },
  });

  const ctxHooks = {
    ...React,
    createContext: () => ({
      Provider: ({ value, children }) => {
        capturedContextValue = value;
        return React.createElement(React.Fragment, null, children);
      },
    }),
    useState(init) {
      if (providerState === null) providerState = init;
      return [
        providerState,
        (next) => {
          providerState = typeof next === 'function' ? next(providerState) : next;
        },
      ];
    },
    useCallback(fn) {
      return fn;
    },
    useRef(init) {
      const idx = refIdx++;
      if (!(idx in refs)) refs[idx] = { current: init };
      return refs[idx];
    },
  };

  const ctxExports = {};
  vm.runInNewContext(contextOutput, {
    exports: ctxExports,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    require(name) {
      if (name === 'react') return { ...ctxHooks, default: ctxHooks };
      if (name === '../components/common/Toast') return toastExports;
      throw new Error(`Unexpected dependency in ToastContext.tsx: ${name}`);
    },
  });

  const renderProvider = () => {
    let prevShouldRender;
    let tree;
    let nodes;
    for (let pass = 0; pass < 3; pass++) {
      prevShouldRender = toastShouldRender;
      refIdx = 0;
      tree = ctxExports.ToastProvider({ children: null });
      nodes = collectElements(tree);
      if (toastShouldRender === prevShouldRender) break;
    }
    return { tree, nodes, context: capturedContextValue };
  };

  return {
    renderProvider,
    timers,
    get clearedTimerIds() {
      return clearedTimerIds;
    },
    get state() {
      return providerState;
    },
  };
}

test('Sidebar "播客" and "现场" trigger identical exact toast without changing nav or playback', () => {
  const { Sidebar, SIDEBAR_UNDEVELOPED_NAV_MESSAGE, View, resetState } = loadSidebarModule();
  assert.equal(SIDEBAR_UNDEVELOPED_NAV_MESSAGE, EXPECTED_MESSAGE);

  const navigatedViews = [];
  const navigatedPlaylists = [];
  const toasts = [];

  resetState();
  const tree = Sidebar({
    activeView: View.HOME,
    onNavigate: (view) => navigatedViews.push(view),
    playlists: [],
    activePlaylistId: null,
    onNavigatePlaylist: (id) => navigatedPlaylists.push(id),
    onCreatePlaylist: () => {},
    showUndevelopedNavToast: (msg, type) => toasts.push({ msg, type }),
    isPlaying: true,
  });

  const buttons = collectElements(tree).filter((el) => el.type === 'button');
  const musicBtn = buttons.find((b) => textContent(b).trim() === '音乐');
  const podcastBtn = buttons.find((b) => textContent(b).trim() === '播客');
  const liveBtn = buttons.find((b) => textContent(b).trim() === '现场');

  assert.ok(musicBtn, '音乐 button must exist');
  assert.ok(podcastBtn, '播客 button must exist');
  assert.ok(liveBtn, '现场 button must exist');

  assert.equal(musicBtn.props['aria-current'], 'page');
  assert.equal(podcastBtn.props['aria-current'], undefined);
  assert.equal(liveBtn.props['aria-current'], undefined);

  // Click 播客 and 现场 repeatedly
  podcastBtn.props.onClick();
  liveBtn.props.onClick();
  podcastBtn.props.onClick();

  assert.deepEqual(toasts, [
    { msg: EXPECTED_MESSAGE, type: 'info' },
    { msg: EXPECTED_MESSAGE, type: 'info' },
    { msg: EXPECTED_MESSAGE, type: 'info' },
  ]);
  assert.deepEqual(navigatedViews, [], 'Clicking 播客/现场 must not navigate');
  assert.deepEqual(navigatedPlaylists, [], 'Clicking 播客/现场 must not open playlists');

  // Music button still navigates normally without toast
  musicBtn.props.onClick();
  assert.deepEqual(navigatedViews, [View.HOME]);
  assert.equal(toasts.length, 3);
});

test('ToastProvider keeps a single non-stacking toast and refreshes timer on consecutive clicks', () => {
  const harness = loadToastProviderHarness();
  let { context } = harness.renderProvider();

  // First click
  context.showToast(EXPECTED_MESSAGE, 'info');
  let rendered = harness.renderProvider();
  assert.equal(harness.state.isVisible, true);
  assert.equal(harness.state.message, EXPECTED_MESSAGE);
  assert.equal(harness.state.type, 'info');
  assert.equal(harness.timers.size, 1);

  const visibleMessages = rendered.nodes
    .filter((n) => n.type === 'span' && textContent(n) === EXPECTED_MESSAGE);
  assert.equal(visibleMessages.length, 1, 'Exactly one toast message must be rendered');

  // Second consecutive click (e.g. clicking 现场 immediately after 播客)
  const firstTimerId = [...harness.timers.keys()][0];
  rendered.context.showToast(EXPECTED_MESSAGE, 'info');
  rendered = harness.renderProvider();

  assert.ok(
    harness.clearedTimerIds.includes(firstTimerId),
    'Previous auto-dismiss timer must be cleared on consecutive click',
  );
  assert.equal(harness.timers.size, 1, 'Only one active auto-dismiss timer should exist');
  const afterSecondMessages = rendered.nodes
    .filter((n) => n.type === 'span' && textContent(n) === EXPECTED_MESSAGE);
  assert.equal(afterSecondMessages.length, 1, 'Consecutive clicks must not stack multiple toasts');

  // Auto-dismiss fires
  const activeTimer = [...harness.timers.values()][0];
  activeTimer.fn();
  assert.equal(harness.state.isVisible, false);

  // Clicking again after dismiss shows toast again
  rendered.context.showToast(EXPECTED_MESSAGE, 'info');
  rendered = harness.renderProvider();
  assert.equal(harness.state.isVisible, true);
  assert.equal(harness.state.message, EXPECTED_MESSAGE);
});

test('Playlist context menu coming-soon actions stay silent and close menu under MainLayout wiring', () => {
  const { Sidebar, View, resetState } = loadSidebarModule({ useRealContextMenu: true });
  const toasts = [];
  const playlist = { id: 'pl-1', name: '我的最爱', trackCount: 5 };

  const renderSidebar = () => {
    resetState();
    return Sidebar({
      activeView: View.HOME,
      onNavigate: () => {},
      playlists: [playlist],
      activePlaylistId: null,
      onNavigatePlaylist: () => {},
      onCreatePlaylist: () => {},
      showUndevelopedNavToast: (msg, type) => toasts.push({ msg, type }),
      isPlaying: false,
    });
  };

  const silentMenuLabels = ['分享', '设为隐私歌单', '导入歌单', '恢复歌单'];

  for (const label of silentMenuLabels) {
    let tree = renderSidebar();
    let elements = collectElements(tree);

    const playlistItem = elements.find(
      (el) => el.type === 'div' && typeof el.props?.onContextMenu === 'function',
    );
    assert.ok(playlistItem, `Playlist item with onContextMenu must exist before testing "${label}"`);

    let defaultPrevented = false;
    playlistItem.props.onContextMenu({
      preventDefault() {
        defaultPrevented = true;
      },
      clientX: 120,
      clientY: 160,
    });
    assert.equal(defaultPrevented, true, 'Right-click on playlist must call preventDefault');

    // Re-render with context menu open
    tree = renderSidebar();
    elements = collectElements(tree);
    const menuItem = elements.find(
      (el) =>
        el.type === 'div' &&
        typeof el.props?.onClick === 'function' &&
        textContent(el).trim() === label,
    );
    assert.ok(menuItem, `PlaylistContextMenu item "${label}" must be rendered when menu is open`);

    let stopped = false;
    menuItem.props.onClick({
      stopPropagation() {
        stopped = true;
      },
    });
    assert.equal(stopped, true, `Clicking "${label}" must stopPropagation`);

    // Verify no toast was emitted (main baseline behavior: silent)
    assert.deepEqual(
      toasts,
      [],
      `Clicking playlist context menu "${label}" must not trigger toast when showToast is not wired`,
    );

    // Re-render and verify the context menu is closed
    tree = renderSidebar();
    elements = collectElements(tree);
    const closedMenuItem = elements.find(
      (el) =>
        el.type === 'div' &&
        typeof el.props?.onClick === 'function' &&
        textContent(el).trim() === label,
    );
    assert.equal(
      closedMenuItem,
      undefined,
      `Clicking playlist context menu "${label}" must close the context menu`,
    );
  }

  // Confirm 播客 / 现场 still trigger exact toast on the same Sidebar wiring
  const finalTree = renderSidebar();
  const buttons = collectElements(finalTree).filter((el) => el.type === 'button');
  const podcastBtn = buttons.find((b) => textContent(b).trim() === '播客');
  const liveBtn = buttons.find((b) => textContent(b).trim() === '现场');
  podcastBtn.props.onClick();
  liveBtn.props.onClick();
  assert.deepEqual(toasts, [
    { msg: EXPECTED_MESSAGE, type: 'info' },
    { msg: EXPECTED_MESSAGE, type: 'info' },
  ]);
});

test('MainLayout wires only showUndevelopedNavToast (not showToast) into Sidebar', () => {
  const { source } = transpileFile('components/layout/MainLayout.tsx');
  const sidebarMatch = source.match(/<Sidebar[\s\S]*?\/>/);
  assert.ok(sidebarMatch, 'MainLayout.tsx must render <Sidebar ... />');
  const sidebarJsx = sidebarMatch[0];
  assert.match(sidebarJsx, /\bshowUndevelopedNavToast=\{showToast\}/);
  assert.doesNotMatch(
    sidebarJsx,
    /\bshowToast=/,
    'MainLayout.tsx must not pass showToast to Sidebar to avoid enabling playlist context menu coming-soon toasts',
  );
});
