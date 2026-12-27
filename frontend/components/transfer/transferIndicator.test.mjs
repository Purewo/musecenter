import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

const frontendRoot = path.resolve(import.meta.dirname, '..', '..');

function loadTsModule(relativePath, mocks = {}) {
  const fullPath = path.join(frontendRoot, relativePath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: fullPath,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const errors = (transpiled.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `${relativePath} transpile errors: ${errors.map((e) => e.messageText).join('; ')}`);

  const module = { exports: {} };
  vm.runInNewContext(transpiled.outputText, {
    module,
    exports: module.exports,
    require: (id) => {
      if (!(id in mocks)) {
        throw new Error(`Unexpected import ${id} in ${relativePath}`);
      }
      return mocks[id];
    },
  });
  return module.exports;
}

const { getTransferActivity } = loadTsModule('utils/transferActivity.ts');
let mockSessionStatus = 'ready';
const helpers = loadTsModule('components/transfer/transferIndicatorHelpers.ts', {
  '../../utils/accountSession': {
    accountSession: {
      getSnapshot: () => ({ status: mockSessionStatus }),
    },
  },
});

test('formatTransferCount caps values above 99 at 99+', () => {
  assert.equal(helpers.formatTransferCount(1), '1');
  assert.equal(helpers.formatTransferCount(99), '99');
  assert.equal(helpers.formatTransferCount(100), '99+');
  assert.equal(helpers.formatTransferCount(128), '99+');
});

test('getTransferIconVisualSpec maps idle, transferring, dual, and waiting-only states', () => {
  const idle = getTransferActivity([], []);
  const idleInactive = helpers.getTransferIconVisualSpec(idle, false);
  assert.equal(idleInactive.motion, 'idle');
  assert.equal(idleInactive.showHalo, false);
  assert.equal(idleInactive.iconMotionClass, '');
  assert.match(idleInactive.iconColorClass, /text-slate-400/);

  const idleActive = helpers.getTransferIconVisualSpec(idle, true);
  assert.equal(idleActive.showHalo, false);
  assert.equal(idleActive.iconColorClass, 'text-blue-600');

  const downloadOnly = getTransferActivity([{ id: 'd1', status: 'downloading', phase: 'transferring' }], []);
  const dlSpec = helpers.getTransferIconVisualSpec(downloadOnly, false);
  assert.equal(dlSpec.motion, 'download');
  assert.equal(dlSpec.iconMotionClass, 'transfer-icon-bob-down');
  assert.equal(dlSpec.haloMotionClass, 'transfer-halo-pulse');
  assert.equal(dlSpec.iconColorClass, 'text-blue-600');

  const uploadOnly = getTransferActivity([], [{ id: 'u1', status: 'uploading', phase: 'transferring' }]);
  const ulSpec = helpers.getTransferIconVisualSpec(uploadOnly, false);
  assert.equal(ulSpec.motion, 'upload');
  assert.equal(ulSpec.iconMotionClass, 'transfer-icon-bob-up');
  assert.equal(ulSpec.haloMotionClass, 'transfer-halo-pulse');
  assert.equal(ulSpec.iconColorClass, 'text-emerald-600');

  const bothTransferring = getTransferActivity(
    [{ id: 'd1', status: 'downloading', phase: 'transferring' }],
    [{ id: 'u1', status: 'uploading', phase: 'transferring' }],
  );
  const bothSpec = helpers.getTransferIconVisualSpec(bothTransferring, false);
  assert.equal(bothSpec.motion, 'both');
  assert.equal(bothSpec.iconMotionClass, 'transfer-icon-bob-both');
  assert.equal(bothSpec.haloMotionClass, 'transfer-halo-pulse');

  const waitingOnly = getTransferActivity(
    [{ id: 'd1', status: 'downloading', phase: 'selecting_save' }],
    [{ id: 'u1', status: 'uploading', phase: 'awaiting_confirmation' }],
  );
  const waitSpec = helpers.getTransferIconVisualSpec(waitingOnly, false);
  assert.equal(waitSpec.motion, 'waiting_both');
  assert.equal(waitSpec.iconMotionClass, '');
  assert.equal(waitSpec.haloMotionClass, '');
  assert.equal(waitSpec.showHalo, true);
  assert.equal(waitSpec.isWaitingOnly, true);
});

test('buildTransferAriaLabel matches honest stage wording and exact counts', () => {
  const idleLabel = helpers.buildTransferAriaLabel(getTransferActivity([], []));
  assert.equal(idleLabel.ariaLabel, '传输');
  assert.equal(idleLabel.title, undefined);

  const dl2 = getTransferActivity(
    [
      { id: '1', status: 'downloading', phase: 'transferring' },
      { id: '2', status: 'downloading', phase: 'transferring' },
    ],
    [],
  );
  const dl2Label = helpers.buildTransferAriaLabel(dl2);
  assert.equal(dl2Label.ariaLabel, '传输，正在下载 2 项');
  assert.equal(dl2Label.title, '传输，正在下载 2 项');

  const selecting = getTransferActivity([{ id: '1', status: 'downloading', phase: 'selecting_save' }], []);
  assert.equal(
    helpers.buildTransferAriaLabel(selecting).ariaLabel,
    '传输，下载任务 1 项（等待选择保存位置 1）',
  );

  const both = getTransferActivity(
    [
      { id: 'd1', status: 'downloading' },
      { id: 'd2', status: 'downloading' },
    ],
    [
      { id: 'u1', status: 'uploading' },
      { id: 'u2', status: 'uploading' },
      { id: 'u3', status: 'uploading' },
    ],
  );
  assert.equal(
    helpers.buildTransferAriaLabel(both).ariaLabel,
    '传输，正在下载 2 项；正在上传 3 项',
  );

  const largeAndWaiting = {
    download: { active: 128, transferring: 127, selectingSave: 0, saving: 1 },
    upload: { active: 5, transferring: 3, awaitingConfirmation: 2 },
    activeCount: 133,
    transferringCount: 130,
  };
  assert.equal(
    helpers.buildTransferAriaLabel(largeAndWaiting).ariaLabel,
    '传输，下载任务 128 项（正在保存 1）；上传任务 5 项（等待远端确认 2）',
  );
});

test('startDesktopDownloadWithFeedback deduplicates active downloads and differentiates resume/new/unauthenticated', () => {
  const song = { id: 'song-1', title: 'Track', artist: 'Artist' };
  const calls = [];
  const toasts = [];
  const showToast = (message, type) => toasts.push({ message, type });

  mockSessionStatus = 'not_authenticated';
  assert.equal(
    helpers.startDesktopDownloadWithFeedback(
      song,
      { downloadQueue: [], handleStartDownload: (s) => calls.push(s.id) },
      showToast,
    ),
    'unauthenticated',
  );
  assert.equal(calls.length, 0);
  assert.equal(toasts.length, 0);

  mockSessionStatus = 'ready';
  assert.equal(
    helpers.startDesktopDownloadWithFeedback(
      song,
      { downloadQueue: [], handleStartDownload: (s) => calls.push(s.id) },
      showToast,
    ),
    'started',
  );
  assert.deepEqual(calls, ['song-1']);
  assert.deepEqual(toasts[0], { message: '已加入下载队列', type: 'download_start' });

  assert.equal(
    helpers.startDesktopDownloadWithFeedback(
      song,
      { downloadQueue: [{ id: 'song-1', status: 'downloading' }], handleStartDownload: (s) => calls.push(s.id) },
      showToast,
    ),
    'already_downloading',
  );
  assert.equal(calls.length, 1);
  assert.deepEqual(toasts[1], { message: '该歌曲已在下载中', type: 'info' });

  assert.equal(
    helpers.startDesktopDownloadWithFeedback(
      song,
      { downloadQueue: [{ id: 'song-1', status: 'paused' }], handleStartDownload: (s) => calls.push(s.id) },
      showToast,
    ),
    'resumed',
  );
  assert.equal(calls.length, 2);
  assert.deepEqual(toasts[2], { message: '已继续下载', type: 'download_start' });

  assert.equal(
    helpers.startDesktopDownloadWithFeedback(
      song,
      { downloadQueue: [{ id: 'song-1', status: 'completed' }], handleStartDownload: (s) => calls.push(s.id) },
      showToast,
    ),
    'ignored',
  );
  assert.equal(calls.length, 2);
  assert.equal(toasts.length, 3);
});

test('modified TSX/TS files transpile cleanly and preserve shared-state and reduced-motion contracts', () => {
  const files = [
    'components/transfer/transferIndicatorHelpers.ts',
    'components/Sidebar.tsx',
    'components/layout/MainLayout.tsx',
    'components/app/AppOverlays.tsx',
    'components/common/Toast.tsx',
  ];

  for (const rel of files) {
    const full = path.join(frontendRoot, rel);
    const result = ts.transpileModule(fs.readFileSync(full, 'utf8'), {
      fileName: full,
      reportDiagnostics: true,
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
      },
    });
    const errors = (result.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
    assert.equal(errors.length, 0, `${rel} had diagnostics`);
  }

  const sidebarSource = fs.readFileSync(path.join(frontendRoot, 'components/Sidebar.tsx'), 'utf8');
  assert.match(sidebarSource, /useTransferActivity\(/);
  assert.doesNotMatch(sidebarSource, /useDownloads\(|useUploads\(/);
  assert.match(sidebarSource, /label="传输"/);
  assert.doesNotMatch(sidebarSource, /label="本地与下载"/);
  assert.match(sidebarSource, /aria-current=\{active \? 'page' : undefined\}/);

  const cssSource = fs.readFileSync(path.join(frontendRoot, 'index.css'), 'utf8');
  assert.match(cssSource, /@keyframes transfer-icon-bob-down/);
  assert.match(cssSource, /@keyframes transfer-icon-bob-up/);
  assert.match(cssSource, /@keyframes transfer-icon-bob-both/);
  assert.match(cssSource, /@keyframes transfer-halo-pulse/);
  assert.match(cssSource, /@keyframes transfer-cloud-ripple/);
  assert.match(cssSource, /@keyframes transfer-nav-burst/);
  assert.match(cssSource, /@keyframes transfer-float-plus/);
  assert.match(cssSource, /@media \(prefers-reduced-motion: reduce\)/);
});

test('cloud transfer activity drives upward blue sidebar motion, count, and aria label', () => {
  const cloudOnly = getTransferActivity([], [], [
    { id: 'c1', status: 'uploading' },
    { id: 'c2', status: 'downloading' },
    { id: 'c3', status: 'completed' },
    { id: 'c4', status: 'failed' },
  ]);
  assert.equal(cloudOnly.cloud.active, 2);
  assert.equal(cloudOnly.cloud.transferring, 2);
  assert.equal(cloudOnly.activeCount, 2);
  assert.equal(cloudOnly.transferringCount, 2);

  const spec = helpers.getTransferIconVisualSpec(cloudOnly, false);
  assert.equal(spec.motion, 'upload');
  assert.equal(spec.iconMotionClass, 'transfer-icon-bob-up');
  assert.equal(spec.iconColorClass, 'text-blue-600');
  assert.equal(spec.showHalo, true);

  const label = helpers.buildTransferAriaLabel(cloudOnly);
  assert.equal(label.ariaLabel, '传输，云端转存 2 项');
});
