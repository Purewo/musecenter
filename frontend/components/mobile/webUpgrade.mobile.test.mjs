// Pure Node targeted interaction tests for MuseCenter Mobile Web Upgrade (Phase 1 & Phase 2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.dirname(fileURLToPath(import.meta.url));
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
    const errors = (result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error);
    assert.deepEqual(errors, [], `${fileName} transpile diagnostics`);
    const exports = {};
    new Function('require', 'exports', result.outputText)(resolver, exports);
    return exports;
}

const helpers = compileModule(source('mobileWebUpgradeHelpers.ts'), 'mobileWebUpgradeHelpers.ts', name => require(name));
const lucideStub = new Proxy({}, { get: (_, prop) => `icon-${String(prop)}` });

const nodes = node => {
    if (!node || typeof node !== 'object') return [];
    const raw = node.props?.children;
    const list = Array.isArray(raw) ? raw : raw !== undefined ? [raw] : [];
    return [node, ...list.flat(Infinity).flatMap(nodes)];
};
const find = (tree, predicate) => nodes(tree).find(predicate);
const findAll = (tree, predicate) => nodes(tree).filter(predicate);
const textOf = node => {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (!node || typeof node !== 'object') return '';
    const raw = node.props?.children;
    const list = Array.isArray(raw) ? raw : raw !== undefined ? [raw] : [];
    return list.flat(Infinity).map(textOf).join('');
};

function createReactMock() {
    const states = [];
    const refs = [];
    let stateIdx = 0;
    let refIdx = 0;
    const resetRender = () => {
        stateIdx = 0;
        refIdx = 0;
    };
    const react = {
        createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
        Fragment: Symbol.for('react.fragment'),
        useEffect() {},
        useMemo: fn => fn(),
        useCallback: fn => fn,
        useRef(initial) {
            const idx = refIdx++;
            if (!(idx in refs)) refs[idx] = { current: initial };
            return refs[idx];
        },
        useState(initial) {
            const idx = stateIdx++;
            if (!(idx in states)) states[idx] = typeof initial === 'function' ? initial() : initial;
            return [
                states[idx],
                value => {
                    states[idx] = typeof value === 'function' ? value(states[idx]) : value;
                },
            ];
        },
    };
    return { react, resetRender, states, refs };
}

test('helpers: permission, transfer reasons, accompaniment guard, profile validation and recovery banner', () => {
    assert.equal(helpers.isKugouPreviewSong({ id: 'kugou:1', source: 'kugou-preview', title: 'A', artist: 'B' }), true);
    assert.equal(helpers.isLibrarySongId({ id: 'kugou:1', source: 'kugou-preview', title: 'A', artist: 'B' }), false);
    assert.equal(helpers.isLibrarySongId({ id: '42', source: 'backend', title: 'A', artist: 'B' }), true);
    assert.equal(helpers.isAdminUser('admin'), true);
    assert.equal(helpers.isAdminUser('user', ['ADMIN']), true);
    assert.equal(helpers.isAdminUser('user', ['user']), false);

    assert.equal(helpers.canShowOnlineSearch({ bound: true, enabled: true }), true);
    assert.equal(helpers.canShowOnlineSearch({ bound: false, enabled: true }), false);
    assert.equal(helpers.canTransferFromStatus({ capabilities: { canTransfer: true } }), true);
    assert.equal(helpers.canTransferFromStatus({ capabilities: { canTransfer: false } }), false);
    assert.match(helpers.getTransferReasonText('ADMIN_REQUIRED'), /管理员/);
    assert.match(helpers.getTransferReasonText('TRACK_DOWNLOAD_NOT_AUTHORIZED'), /未授权|片段试听/);
    assert.ok(!helpers.ALLOWED_TRANSFER_QUALITIES.some(q => q.value === 'viper_tape'));

    assert.equal(helpers.canToggleAccompaniment({ id: '1', source: 'backend' }, null).allowed, true);
    assert.equal(helpers.canToggleAccompaniment({ id: 'k1', source: 'kugou-preview' }, null).allowed, false);
    assert.equal(helpers.canToggleAccompaniment({ id: 'k1', source: 'kugou-preview' }, { isTrial: true }).allowed, false);
    assert.equal(helpers.canToggleAccompaniment({ id: 'k1', source: 'kugou-preview' }, { isTrial: false }).allowed, true);

    assert.equal(helpers.validateProfileNickname('   ').valid, false);
    assert.equal(helpers.validateProfileNickname('a'.repeat(33)).valid, false);
    assert.deepEqual(helpers.validateProfileNickname('  小曲  '), { valid: true, nickname: '小曲' });

    assert.equal(helpers.validateAvatarFile({ type: 'image/gif', size: 1024 }).valid, false);
    assert.equal(helpers.validateAvatarFile({ type: 'image/png', size: 6 * 1024 * 1024 }).valid, false);
    assert.equal(helpers.validateAvatarFile({ type: 'image/webp', size: 1024 }).valid, true);

    assert.equal(helpers.getPlaybackRecoveryBanner({ autoplayBlocked: true, phase: 'idle', message: '' }).kind, 'autoplay');
    assert.equal(helpers.getPlaybackRecoveryBanner({ autoplayBlocked: false, phase: 'failed', message: '网络中断' }).kind, 'failed');
    assert.equal(helpers.getPlaybackRecoveryBanner({ autoplayBlocked: false, phase: 'ready', message: '' }), null);
    assert.equal(helpers.formatCommentCountBadge(12500, null), '1.3w');
    assert.equal(helpers.normalizeTargetPath('music/pop'), '/music/pop');
});

test('MobileExternalSourcesSheet tests and binds loopback addresses only with editable fields', async () => {
    const tested = [];
    const saved = [];
    let unbound = false;
    let enabledForUser = false;
    let generation = 1;
    let finishProbe;
    let delayProbe = false;
    const { react, resetRender } = createReactMock();
    const address = compileModule(source('../../utils/kugouSourceAddress.ts'), 'kugouSourceAddress.ts', require);
    const mod = compileModule(source('MobileExternalSourcesSheet.tsx'), 'MobileExternalSourcesSheet.tsx', name => {
        if (name === 'react') return { ...react, default: react };
        if (name === 'lucide-react') return lucideStub;
        if (name === '../../utils/kugouSourceAddress') return address;
        if (name === '../../contexts/WebUpgradeContext') {
            return {
                useWebUpgrade: () => {
                    const current = generation;
                    return {
                        session: { generation: current },
                        isCurrent: () => current === generation,
                        busy: false,
                        testSource: async url => {
                            tested.push(url);
                            if (delayProbe) return new Promise(resolve => { finishProbe = resolve; });
                            if (url.endsWith(':13501')) throw new Error('服务地址未获准');
                            return { online: true, latencyMs: 32 };
                        },
                        saveSource: async url => {
                            saved.push(url);
                            if (url.endsWith(':13501')) throw new Error('服务地址未获准');
                        },
                        unbindSource: async () => { unbound = true; },
                    };
                },
                useExternalSources: () => ({
                    loading: false,
                    error: null,
                    refresh() {},
                    data: {
                        list: [{
                            provider: 'kugou',
                            name: '酷狗音乐',
                            subtitle: '在线服务',
                            bound: true,
                            enabled: true,
                            online: true,
                            latencyMs: 32,
                            hasSessionCookie: true,
                            ...(enabledForUser ? { defaultBaseUrl: 'http://127.0.0.1:13500' } : {}),
                        }],
                    },
                }),
                useKugouStatus: () => ({ loading: false, error: null, refresh() {}, data: { bound: true, online: true, latencyMs: 32 } }),
            };
        }
        return require(name);
    });

    const panel = () => mod.MobileExternalSourcesSheet({ isOpen: true, onClose() {} });
    const render = () => {
        resetRender();
        const element = panel();
        return element.type(element.props);
    };
    const userTree = render();
    assert.equal(find(userTree, n => n.type === 'input'), undefined);
    assert.equal(find(userTree, n => n.props?.['data-testid'] === 'external-source-save-btn'), undefined);
    assert.match(textOf(find(userTree, n => n.props?.['data-testid'] === 'external-source-status-badge')), /在线/);

    enabledForUser = true;
    const enter = value => find(render(), n => n.type === 'input').props.onChange({ target: { value } });
    const press = action => find(render(), n => n.props?.['data-testid'] === `external-source-${action}-btn`).props.onClick();
    for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
        const url = `http://${host}:13500`;
        enter(url);
        await press('test');
        assert.match(textOf(render()), /连接测试成功/);
        await press('save');
        assert.deepEqual(tested.splice(0), [url]);
        assert.deepEqual(saved.splice(0), [url]);
    }
    enter('http://user@localhost:13500');
    await press('test');
    await press('save');
    assert.match(textOf(render()), /请输入有效的/);
    assert.deepEqual(tested, []);
    assert.deepEqual(saved, []);

    enter('http://localhost:13501');
    await press('test');
    await press('save');
    assert.match(textOf(render()), /地址未获准/);

    press('unbind');
    await press('unbind-confirm');
    assert.equal(unbound, true);

    enter('http://localhost:13500');
    delayProbe = true;
    const pending = press('test');
    const ownerKey = panel().props.key;
    generation++;
    enabledForUser = false;
    assert.notEqual(panel().props.key, ownerKey);
    finishProbe({ online: true, latencyMs: 999 });
    await pending;
    assert.equal(find(render(), n => n.type === 'input'), undefined);
    assert.doesNotMatch(textOf(render()), /999|13500/);
});

test('MobileSearchResults: hides online tab when unbound; separates local/online counts, empty states & gates transfer when bound', async () => {
    let statusData = { bound: false, enabled: true, capabilities: { canTransfer: false, transferReason: 'ADMIN_REQUIRED' } };
    let onlineList = [{ hash: 'h1', albumId: 'a1', albumAudioId: 'aa1', title: '飞蛾扑火', artist: '歌手A', album: '专辑A', duration: 223, bestQuality: 'flac', bestQualityLabel: '', availableQualities: ['flac'], privilege: 0 }];
    let onlineTotal = 24;
    let onlineHasNext = true;
    let currentTab = 'all';
    let playedTrack = null;
    const { react, resetRender } = createReactMock();
    const mod = compileModule(source('MobileSearchResults.tsx'), 'MobileSearchResults.tsx', name => {
        if (name === 'react') return { ...react, default: react };
        if (name === 'lucide-react') return lucideStub;
        if (name === '../../hooks/usePlayerSubscriptions') return { usePlayerState: () => ({ currentSong: null, isPlaying: false }) };
        if (name === '../../utils/kugouPlayback') return {
            kugouTrackKey: t => `${t.hash}:${t.albumId || ''}:${t.albumAudioId || ''}`,
            isKugouTrackPlaying: () => false,
        };
        if (name === '../../hooks/useSearchResultsNavigation') return {
            useSearchResultsNavigation: () => ({
                scope: 's1', tab: currentTab, page: 1, onlinePage: 1,
                selectTab: t => { currentTab = t; }, setPage() {}, setOnlinePage() {},
                scrollRef: { current: { scrollTo() {} } }, scrollKey: 'k1', scroll: new Map(),
            }),
            useSearchResultsScroll: () => () => {},
        };
        if (name === '../../hooks/useSongMetadataUpdates') return { useSongMetadataUpdates() {} };
        if (name === '../../hooks/useRankedSearch') return { useRankedSearch: () => ({ status: 'ready', resultQuery: '飞蛾扑火', page: 1, target: null, data: { songs: [], artists: [], albums: [], playlists: [], pagination: { songs: { total: 0 } } }, error: null, query() {}, refresh() {} }) };
        if (name === '../SearchPagination') return { SearchPagination: () => null };
        if (name === '../../contexts/WebUpgradeContext') {
            return {
                useWebUpgrade: () => ({
                    playPreview: async t => { playedTrack = t; },
                    queuePreview() {},
                }),
                useKugouStatus: () => ({ data: statusData }),
            };
        }
        if (name === '../../hooks/useWebUpgradeQueries') {
            return {
                useKugouSearch: () => ({
                    loading: false,
                    error: null,
                    refresh() {},
                    data: {
                        list: onlineList,
                        pagination: { page: 1, pageSize: 20, total: onlineTotal, hasNextPage: onlineHasNext },
                    },
                }),
            };
        }
        if (name === '../../contexts/ToastContext') return { useToast: () => ({ showToast() {} }) };
        if (name === './MobileTransferSheet') return { MobileTransferSheet: props => ({ type: 'MobileTransferSheet', props }) };
        if (name === './mobileWebUpgradeHelpers') return helpers;
        if (name === '../../utils/apiClient') return { mapApiSongToSong: s => s, resolveFileUrl: u => u };
        if (name === '../common/LazyImage') return { LazyImage: () => null };
        return require(name);
    });

    // Unbound: no online section, shows global empty state
    resetRender();
    let tree = mod.MobileSearchResults({ query: '飞蛾扑火', onPlay() {} });
    assert.equal(find(tree, n => n.props?.['data-testid'] === 'mobile-all-online-section'), undefined);
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'mobile-search-global-empty'));

    // Bound with local=0, online=24: separated summary, NO global empty, quality fallback 无损, 在线 badge in all tab
    statusData = { bound: true, enabled: true, capabilities: { canTransfer: false, transferReason: 'ADMIN_REQUIRED' } };
    resetRender();
    tree = mod.MobileSearchResults({ query: '飞蛾扑火', onPlay() {} });
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'mobile-all-online-section'));
    assert.equal(find(tree, n => n.props?.['data-testid'] === 'mobile-search-global-empty'), undefined);
    assert.equal(textOf(find(tree, n => n.props?.['data-testid'] === 'mobile-search-summary')), '本地无匹配 · 在线 24 首');
    const row = find(tree, n => n.props?.['data-testid'] === 'mobile-online-track-h1');
    assert.match(textOf(row), /无损/);
    assert.match(textOf(row), /在线/);
    assert.equal(find(tree, n => n.props?.['data-testid'] === 'mobile-online-transfer-h1'), undefined);
    await row.props.onClick();
    assert.equal(playedTrack.hash, 'h1');

    // Bound with transfer permission: shows transfer button
    statusData = { bound: true, enabled: true, capabilities: { canTransfer: true, transferReason: null } };
    resetRender();
    tree = mod.MobileSearchResults({ query: '飞蛾扑火', onPlay() {} });
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'mobile-online-transfer-h1'));

    // Online tab omits duplicate 在线 badge
    currentTab = 'online';
    resetRender();
    tree = mod.MobileSearchResults({ query: '飞蛾扑火', onPlay() {} });
    assert.doesNotMatch(textOf(find(tree, n => n.props?.['data-testid'] === 'mobile-online-track-h1')), /在线/);

    // Both local=0 and online=0: single global empty state, hides empty online section
    currentTab = 'all';
    onlineList = [];
    onlineTotal = 0;
    onlineHasNext = false;
    resetRender();
    tree = mod.MobileSearchResults({ query: '飞蛾扑火', onPlay() {} });
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'mobile-search-global-empty'));
    assert.equal(find(tree, n => n.props?.['data-testid'] === 'mobile-all-online-section'), undefined);
});

test('MobileTransferTasksSheet: plays completed song, retries failed task, blocks delete while active', async () => {
    let playedSong = null;
    let retriedItem = null;
    let deletedId = null;
    const { react, resetRender } = createReactMock();
    const mod = compileModule(source('MobileTransferTasksSheet.tsx'), 'MobileTransferTasksSheet.tsx', name => {
        if (name === 'react') return { ...react, default: react };
        if (name === 'lucide-react') return lucideStub;
        if (name === '../../contexts/WebUpgradeContext') {
            return {
                useWebUpgrade: () => ({
                    busy: false,
                    getTransferredSong: async task => ({ id: task.songId, title: task.title, artist: task.artist, source: 'backend' }),
                    deleteTransfer: async id => { deletedId = id; },
                }),
            };
        }
        if (name === '../../hooks/useWebUpgradeQueries') {
            return {
                useKugouTransferTasks: () => ({
                    loading: false,
                    error: null,
                    refresh: async () => {},
                    data: {
                        list: [
                            { id: 't1', status: 'completed', progress: 100, stageMessage: '已入库', hash: 'h1', title: '晴天', artist: '周杰伦', songId: '99', error: null, requestedQuality: 'flac', resolvedQuality: 'flac', sourceId: 's1', sourceName: '本地', targetPath: '/', filename: 'a.flac', createdAt: null, updatedAt: null },
                            { id: 't2', status: 'failed', progress: 0, stageMessage: '失败', hash: 'h2', title: '受限曲', artist: '歌手', songId: null, error: 'TRACK_DOWNLOAD_NOT_AUTHORIZED', requestedQuality: 'flac', resolvedQuality: null, sourceId: 's1', sourceName: '本地', targetPath: '/', filename: null, createdAt: null, updatedAt: null },
                            { id: 't3', status: 'downloading', progress: 45, stageMessage: '下载中', hash: 'h3', title: '进行中', artist: '歌手', songId: null, error: null, requestedQuality: 'flac', resolvedQuality: null, sourceId: 's1', sourceName: '本地', targetPath: '/', filename: null, createdAt: null, updatedAt: null },
                        ],
                    },
                }),
            };
        }
        if (name === './mobileWebUpgradeHelpers') return helpers;
        if (name === '../common/LazyImage') return { LazyImage: p => react.createElement('img', p) };
        return require(name);
    });

    resetRender();
    const tree = mod.MobileTransferTasksSheet({
        isOpen: true,
        onClose() {},
        onPlayTransferred: s => { playedSong = s; },
        onRetryTask: item => { retriedItem = item; },
    });

    await find(tree, n => n.props?.['data-testid'] === 'transfer-play-t1').props.onClick();
    assert.equal(playedSong.id, '99');

    find(tree, n => n.props?.['data-testid'] === 'transfer-retry-t2').props.onClick();
    assert.equal(retriedItem.hash, 'h2');

    assert.equal(find(tree, n => n.props?.['data-testid'] === 'transfer-delete-t3').props.disabled, true);
    await find(tree, n => n.props?.['data-testid'] === 'transfer-delete-t1').props.onClick();
    assert.equal(deletedId, 't1');
});

test('MobileCommentsSheet: strictly read-only, removes redundant copy, preserves items on append error, and unwinds layers', () => {
    const { react, resetRender } = createReactMock();
    let selectedComment = null;
    let commentsError = null;
    let repliesError = null;
    const sampleComment = {
        id: 'c1', specialChildId: 'sc1', commentCode: 'cc1',
        content: '旋律太棒了', userName: '听众A', userAvatar: '/api/kugou/media?bad=1',
        likeCount: 88, replyCount: 3, addTime: '2026-12-26', location: '上海',
        images: ['/api/kugou/media?img=1'], replyToUser: '', replyToContent: '',
    };
    const sampleReply = {
        id: 'r1', specialChildId: 'sc1', commentCode: 'rc1',
        content: '同感', userName: '听众B', userAvatar: null,
        likeCount: 5, replyCount: 0, addTime: '2026-12-26', location: '北京',
        images: [], replyToUser: '听众A', replyToContent: '旋律太棒了',
    };
    const mod = compileModule(source('MobileCommentsSheet.tsx'), 'MobileCommentsSheet.tsx', name => {
        if (name === '../common/KugouArtwork') return { KugouArtwork: 'img' };
        if (name === 'react') return { ...react, default: react };
        if (name === 'lucide-react') return lucideStub;
        if (name === '../../hooks/useCommentThread') {
            return {
                useCommentThread: () => ({
                    scope: 'scope-1',
                    selectedComment,
                    comments: {
                        loading: false,
                        error: commentsError,
                        refresh() {},
                        loadMore() {},
                        data: { count: 2500, strCount: '2.5k', hasMore: true, matched: { albumAudioId: 'aa1' }, list: [sampleComment] },
                    },
                    replies: {
                        loading: false,
                        error: repliesError,
                        refresh() {},
                        loadMore() {},
                        data: selectedComment ? { list: [sampleReply], count: 1, page: 1, hasMore: true } : null,
                    },
                    openReplies: c => { selectedComment = c; },
                    closeReplies: () => { selectedComment = null; },
                }),
            };
        }
        if (name === '../../utils/kugouPlayback') {
            return { kugouReplyKey: (c, aa) => (c.specialChildId ? { specialId: c.specialChildId, tid: c.id, albumAudioId: aa } : null) };
        }
        if (name === './mobileWebUpgradeHelpers') return helpers;
        return require(name);
    });

    const song = { id: '1', title: '晴天', artist: '周杰伦' };
    resetRender();
    let tree = mod.MobileCommentsSheet({ isOpen: true, song, onClose() {} });
    // Read-only & no redundant copy
    assert.equal(find(tree, n => n.type === 'input' || n.type === 'textarea'), undefined);
    assert.doesNotMatch(textOf(tree), /只读浏览/);

    // Avatar onError falls back to nickname initial
    const avatarImg = find(tree, n => n.type === 'img' && n.props?.src === '/api/kugou/media?bad=1');
    assert.ok(avatarImg);
    avatarImg.props.onError();
    resetRender();
    tree = mod.MobileCommentsSheet({ isOpen: true, song, onClose() {} });
    assert.equal(find(tree, n => n.type === 'img' && n.props?.src === '/api/kugou/media?bad=1'), undefined);

    // Append error preserves loaded comments and renders bottom retry bar
    commentsError = '502 Bad Gateway';
    resetRender();
    tree = mod.MobileCommentsSheet({ isOpen: true, song, onClose() {} });
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'comment-item-c1'));
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'comments-append-error'));
    commentsError = null;

    // Open replies subview & test replies append error
    resetRender();
    tree = mod.MobileCommentsSheet({ isOpen: true, song, onClose() {} });
    find(tree, n => n.props?.['data-testid'] === 'comment-replies-btn-c1').props.onClick();
    repliesError = '502 Replies';
    resetRender();
    tree = mod.MobileCommentsSheet({ isOpen: true, song, onClose() {} });
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'comments-replies-view'));
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'replies-append-error'));

    // Back to main list
    globalThis.requestAnimationFrame = fn => fn();
    find(tree, n => n.props?.['data-testid'] === 'comments-back-to-list-btn').props.onClick();
    resetRender();
    tree = mod.MobileCommentsSheet({ isOpen: true, song, onClose() {} });
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'comments-main-list'));
});

test('MobilePlayer: preview restrictions, accompaniment guard, recovery banner, and overlay drag lock', () => {
    const { react, resetRender } = createReactMock();
    let dragStartCount = 0;
    let toggledAccomp = null;
    let resumed = false;
    let retried = false;
    const sleepMod = compileModule(source('mobileSleepTimer.ts'), 'mobileSleepTimer.ts', name => require(name));
    const mod = compileModule(source('MobilePlayer.tsx'), 'MobilePlayer.tsx', name => {
        if (name === 'react') return { ...react, default: react };
        if (name === 'framer-motion') {
            return {
                motion: { div: 'motion-div' },
                AnimatePresence: ({ children }) => children,
                useAnimation: () => ({ start() {} }),
                useDragControls: () => ({ start: () => { dragStartCount++; } }),
            };
        }
        if (name === 'lucide-react') return lucideStub;
        if (name === '../../types') return { PlayMode: { SEQUENCE: 'sequence', SINGLE_LOOP: 'single_loop', SHUFFLE: 'shuffle' }, BackgroundMode: { SQUARE: 'SQUARE', PORTRAIT: 'PORTRAIT', RHYTHM: 'RHYTHM', STARRY: 'STARRY', LYRICS: 'LYRICS', LIGHT_DISC: 'LIGHT_DISC', VINYL: 'VINYL', AI_ART: 'AI_ART' } };
        if (name === '../../hooks/usePlayerSubscriptions') return { usePlayerProgress: () => ({ currentTime: 0, duration: 200 }), usePlayerQueue: () => ({ playQueue: [] }), usePlayerState: () => ({}), usePlayerActions: () => ({}) };
        if (name === '../common/ProgressSpectrum') return { ProgressSpectrum: () => null };
        if (name === './MobileAppearanceSheet') return { MobileAppearanceSheet: props => ({ type: 'MobileAppearanceSheet', props }) };
        if (name === './MobileStageVisual') return { MobileStageVisual: props => ({ type: 'MobileStageVisual', props }) };
        if (name === '../NowPlayingBackgrounds') return { DynamicBackground: () => null };
        if (name === '../common/LazyImage') return { LazyImage: () => null };
        if (name === '../../utils/formatters') return { formatDuration: s => String(s) };
        if (name === '../../hooks/useSongLyrics') return { useSongLyrics: () => ({ lines: [], plainText: '', loading: false, data: null, error: null, refresh() {} }) };
        if (name === '../../contexts/ManualLyricsContext') return { useManualLyrics: () => ({ canEdit: true, open() {} }) };
        if (name === '../../utils/generativeArt') return { generateCoverStyle: () => ({}) };
        if (name === '../../utils/lyrics') return { activeLyricIndex: () => -1 };
        if (name === './mobileSleepTimer') return sleepMod;
        return require(name);
    });

    const baseProps = {
        isPlaying: false,
        onPlayPause: () => { resumed = true; },
        onNext() {},
        onPrev() {},
        onSeek() {},
        currentTime: 0,
        duration: 180,
        playMode: 'sequence',
        onToggleMode() {},
        onToggleLike() {},
        onClose() {},
        bgMode: 'SQUARE',
        playQueue: [],
        onPlay() {},
        onRemoveFromQueue() {},
        onClearQueue() {},
        kugouBound: true,
        canTransfer: true,
        canEditMetadata: true,
        onOpenComments() {},
        onOpenTransfer() {},
        onOpenMetadata() {},
        onToggleAccompaniment: v => { toggledAccomp = v; },
        onRetryPlayback: () => { retried = true; },
    };

    // 1. Online trial preview: hides favorite & metadata, shows transfer & trial badge, blocks accompaniment toggle
    resetRender();
    let tree = mod.MobilePlayer({
        ...baseProps,
        song: { id: 'kugou:1', source: 'kugou-preview', title: '在线曲', artist: '歌手', kugouTrack: { hash: 'h1' } },
        previewDetails: { isTrial: true, quality: '128', qualityLabel: '128k', downloadAllowed: false, duration: 60 },
        bufferState: { phase: 'idle', cache: 'none', bytes: 0, attempt: 0, message: '', autoplayBlocked: true },
    });
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'mobile-player-preview-badge'));
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'mobile-player-transfer-btn'));
    assert.equal(find(tree, n => n.props?.['data-testid'] === 'mobile-player-metadata-btn'), undefined);
    assert.equal(find(tree, n => n.props?.['aria-label'] === '喜欢歌曲'), undefined);

    // Autoplay recovery triggers onPlayPause
    find(tree, n => n.props?.['data-testid'] === 'mobile-player-recovery-action-autoplay').props.onClick();
    assert.equal(resumed, true);

    // Clicking accompaniment on trial preview opens sheet with restriction message instead of calling onToggleAccompaniment
    find(tree, n => n.props?.['data-testid'] === 'mobile-accompaniment-btn').props.onClick({ stopPropagation() {} });
    assert.equal(toggledAccomp, null);

    // 2. Failed buffer state triggers retry; library song allows accompaniment & metadata; external overlay locks drag
    resetRender();
    tree = mod.MobilePlayer({
        ...baseProps,
        song: { id: '12', source: 'backend', title: '曲库曲', artist: '歌手' },
        bufferState: { phase: 'failed', cache: 'none', bytes: 0, attempt: 2, message: '媒体地址失效', autoplayBlocked: false },
        hasExternalOverlay: true,
    });
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'mobile-player-metadata-btn'));
    find(tree, n => n.props?.['data-testid'] === 'mobile-player-recovery-action-failed').props.onClick();
    assert.equal(retried, true);
    find(tree, n => n.props?.['data-testid'] === 'mobile-accompaniment-btn').props.onClick({ stopPropagation() {} });
    assert.equal(toggledAccomp, true);

    // Drag is locked when external overlay is active
    const dragHandles = findAll(tree, n => typeof n.props?.onPointerDown === 'function');
    for (const h of dragHandles) h.props.onPointerDown({ stopPropagation() {} });
    assert.equal(dragStartCount, 0);
});

test('MobileTransferSheet: blocks unauthorized transfer and surfaces backend rejection', async () => {
    let status = {
        bound: true, enabled: true, online: true, latencyMs: 20,
        defaultQuality: 'viper_clear', qualityFallback: [], qualityLabels: {},
        writableSources: [], defaultTargetPath: '/',
        capabilities: { canPreview: true, canTransfer: false, transferReason: 'ADMIN_REQUIRED' },
    };
    const { react, resetRender } = createReactMock();
    const mod = compileModule(source('MobileTransferSheet.tsx'), 'MobileTransferSheet.tsx', name => {
        if (name === '../common/KugouArtwork') return { KugouArtwork: 'img' };
        if (name === 'react') return { ...react, default: react };
        if (name === 'lucide-react') return lucideStub;
        if (name === '../../contexts/WebUpgradeContext') {
            return {
                useWebUpgrade: () => ({
                    busy: false,
                    submitTransfers: async () => ({ tasks: [], errors: [{ hash: 'h1', error: 'TRACK_DOWNLOAD_NOT_AUTHORIZED' }] }),
                }),
                useKugouStatus: () => ({ loading: false, data: status }),
            };
        }
        if (name === '../../hooks/useWebUpgradeQueries') return { useBoundWebDavDirectories: () => ({ loading: false, data: [], error: null }) };
        if (name === './mobileWebUpgradeHelpers') return helpers;
        return require(name);
    });

    const item = { hash: 'h1', title: '曲目', artist: '歌手', album: '', duration: 200 };
    resetRender();
    let tree = mod.MobileTransferSheet({ isOpen: true, item, onClose() {} });
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'transfer-disabled-notice'));
    assert.equal(find(tree, n => n.props?.['data-testid'] === 'transfer-confirm-submit-btn').props.disabled, true);

    // Authorized with writable source: submit triggers error message when track is not authorized
    status = {
        ...status,
        writableSources: [{ id: 'src1', name: '本地库', type: 'local', status: 'connected' }],
        capabilities: { canPreview: true, canTransfer: true, transferReason: null },
    };
    resetRender();
    tree = mod.MobileTransferSheet({ isOpen: true, item, onClose() {} });
    find(tree, n => n.type === 'button' && textOf(n).includes('本地库')).props.onClick();
    resetRender();
    tree = mod.MobileTransferSheet({ isOpen: true, item, onClose() {} });
    await find(tree, n => n.props?.['data-testid'] === 'transfer-confirm-submit-btn').props.onClick();
    resetRender();
    tree = mod.MobileTransferSheet({ isOpen: true, item, onClose() {} });
    assert.match(textOf(find(tree, n => n.props?.['data-testid'] === 'transfer-submit-error')), /未授权|片段试听/);
});

test('MobileLyricsSearchSheet: concise title, composite keys, duration/album info, restore & cloud save gating', () => {
    const { react, resetRender } = createReactMock();
    let cleared = 0;
    const mod = compileModule(source('MobileLyricsSearchSheet.tsx'), 'MobileLyricsSearchSheet.tsx', name => {
        if (name === 'react') return { ...react, default: react };
        if (name === 'lucide-react') return lucideStub;
        if (name === '../../utils/formatters') return { formatDuration: s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` };
        if (name === '../../utils/kugouPlayback') return { kugouTrackKey: t => `${t.hash}:${t.albumId || ''}:${t.albumAudioId || ''}` };
        if (name === '../common/LazyImage') return { LazyImage: p => react.createElement('img', p) };
        return require(name);
    });

    const candidates = [
        { hash: 'same', albumId: 'a1', albumAudioId: '1', title: 'Diamond Heart', artist: 'Alan Walker', album: 'Original', duration: 240 },
        { hash: 'same', albumId: 'a2', albumAudioId: '2', title: 'Diamond Heart', artist: 'Alan Walker', album: 'Remix', duration: 215 },
    ];
    const mkSearch = (canWrite, preview = null) => ({
        input: 'Diamond Heart', committed: 'Diamond Heart', loadingKey: null, preview, saving: false, error: null, manual: null,
        canWrite, candidates, search: { loading: false, error: null, refresh() {} },
        setInput() {}, submit() {}, select: async () => {}, clear: () => { cleared++; }, save: async () => true, remove: async () => true,
    });

    resetRender();
    const adminTree = mod.MobileLyricsSearchSheet({
        isOpen: true,
        search: mkSearch(true, { trackKey: 'same:a2:2', label: 'Remix', lines: [], plainText: '', rawContent: '', songId: '10', track: candidates[1] }),
        hasManualLyrics: true,
        onClose() {},
    });
    assert.ok(find(adminTree, n => n.props?.['data-testid'] === 'lyrics-save-cloud-btn'));
    assert.ok(find(adminTree, n => n.props?.['data-testid'] === 'lyrics-delete-cloud-btn'));
    assert.doesNotMatch(textOf(adminTree), /上方实时对照/);
    const candButtons = findAll(adminTree, n => n.props?.['data-testid'] === 'lyrics-candidate-same');
    assert.equal(candButtons.length, 2);
    assert.notEqual(candButtons[0].props['data-candidate-key'], candButtons[1].props['data-candidate-key']);
    assert.equal(candButtons[0].props['aria-pressed'], false);
    assert.equal(candButtons[1].props['aria-pressed'], true);
    assert.match(textOf(candButtons[0]), /4:00/);
    assert.match(textOf(candButtons[1]), /Remix/);
    find(adminTree, n => n.props?.['data-testid'] === 'lyrics-restore-btn').props.onClick();
    assert.equal(cleared, 1);

    resetRender();
    const regularTree = mod.MobileLyricsSearchSheet({ isOpen: true, search: mkSearch(false), hasManualLyrics: false, onClose() {} });
    assert.equal(find(regularTree, n => n.props?.['data-testid'] === 'lyrics-save-cloud-btn'), undefined);
});

test('MobileAppearanceSheet & MobileStageVisual: 7 valid modes without fake badges, real spectrum status & stage rendering', () => {
    const { react, resetRender } = createReactMock();
    let bgMode = 'SQUARE';
    let spectrum = false;
    const MODES = ['SQUARE', 'PORTRAIT', 'RHYTHM', 'STARRY', 'LYRICS', 'LIGHT_DISC', 'VINYL'];
    const BackgroundMode = { SQUARE: 'SQUARE', PORTRAIT: 'PORTRAIT', RHYTHM: 'RHYTHM', STARRY: 'STARRY', LYRICS: 'LYRICS', LIGHT_DISC: 'LIGHT_DISC', VINYL: 'VINYL', AI_ART: 'AI_ART' };

    const sheetMod = compileModule(source('MobileAppearanceSheet.tsx'), 'MobileAppearanceSheet.tsx', name => {
        if (name === 'react') return { ...react, default: react };
        if (name === 'lucide-react') return lucideStub;
        if (name === '../../types') return { BackgroundMode };
        if (name === '../../utils/playerAppearance') return { PLAYER_BACKGROUND_MODES: MODES };
        if (name === '../../hooks/usePlayerAppearance') return {
            usePlayerBackground: () => [bgMode, m => { bgMode = m; }],
            useProgressSpectrumPreference: () => [spectrum, v => { spectrum = v; }],
        };
        if (name === '../common/ProgressSpectrum') return { useSpectrumAvailability: () => false };
        return require(name);
    });

    resetRender();
    let tree = sheetMod.MobileAppearanceSheet({ isOpen: true, onClose() {} });
    assert.doesNotMatch(textOf(tree), /限免|VIP/);
    for (const m of MODES) {
        const btn = find(tree, n => n.props?.['data-testid'] === `mobile-bg-mode-${m}`);
        assert.ok(btn, `mode ${m} rendered`);
        assert.equal(btn.props['aria-checked'], m === 'SQUARE');
    }
    find(tree, n => n.props?.['data-testid'] === 'mobile-bg-mode-VINYL').props.onClick();
    assert.equal(bgMode, 'VINYL');

    // Switch to spectrum tab
    find(tree, n => n.props?.['data-testid'] === 'mobile-appearance-tab-spectrum').props.onClick();
    resetRender();
    tree = sheetMod.MobileAppearanceSheet({ isOpen: true, onClose() {} });
    assert.ok(find(tree, n => n.props?.['data-testid'] === 'mobile-spectrum-unavailable'));
    assert.equal(find(tree, n => n.props?.['data-testid'] === 'mobile-spectrum-on').props.disabled, true);

    // MobileStageVisual renders distinct stage for all 7 modes
    const stageMod = compileModule(source('MobileStageVisual.tsx'), 'MobileStageVisual.tsx', name => {
        if (name === 'react') return { ...react, default: react };
        if (name === 'lucide-react') return lucideStub;
        if (name === '../../types') return { BackgroundMode };
        if (name === '../common/LazyImage') return { LazyImage: 'img' };
        if (name === '../../utils/generativeArt') return { generateCoverStyle: () => ({}) };
        return require(name);
    });
    for (const m of MODES) {
        resetRender();
        const st = stageMod.MobileStageVisual({
            song: { id: '1', title: '夜曲', artist: '周杰伦', coverUrl: '/c.jpg' },
            bgMode: m,
            isPlaying: true,
            activeLyricText: '为你弹奏肖邦的夜曲',
            onOpenLyrics() {},
        });
        assert.equal(st.props['data-stage-mode'], m);
    }
});

test('MobileProfileEditSheet: validates empty nickname and saves valid profile update', async () => {
    let savedNickname = null;
    let updatedUser = null;
    const { react, resetRender } = createReactMock();
    const mod = compileModule(source('MobileProfileEditSheet.tsx'), 'MobileProfileEditSheet.tsx', name => {
        if (name === 'react') return { ...react, default: react };
        if (name === 'lucide-react') return lucideStub;
        if (name === '../../contexts/WebUpgradeContext') {
            return {
                useWebUpgrade: () => ({
                    busy: false,
                    updateProfile: async nick => { savedNickname = nick; return { user: { id: 'u1', nickname: nick, role: 'user', roles: ['user'], vipLevel: 0, avatarUrl: null } }; },
                    uploadAvatar: async () => ({ user: { id: 'u1', nickname: '新昵称', role: 'user', roles: ['user'], vipLevel: 0, avatarUrl: '/api/user/avatars/a.png' } }),
                }),
            };
        }
        if (name === '../../utils/apiClient') return { resolveFileUrl: u => u };
        if (name === './mobileWebUpgradeHelpers') return helpers;
        return require(name);
    });

    resetRender();
    let tree = mod.MobileProfileEditSheet({ isOpen: true, initialNickname: '   ', onClose() {}, onUpdated: u => { updatedUser = u; } });
    await find(tree, n => n.type === 'form').props.onSubmit({ preventDefault() {} });
    assert.equal(savedNickname, null);

    resetRender();
    tree = mod.MobileProfileEditSheet({ isOpen: true, initialNickname: '   ', onClose() {}, onUpdated: u => { updatedUser = u; } });
    assert.match(textOf(find(tree, n => n.props?.['data-testid'] === 'profile-edit-error')), /请输入昵称/);

    find(tree, n => n.type === 'input' && n.props?.id === 'mobile-profile-nickname').props.onChange({ target: { value: '  新昵称  ' } });
    resetRender();
    tree = mod.MobileProfileEditSheet({ isOpen: true, initialNickname: '   ', onClose() {}, onUpdated: u => { updatedUser = u; } });
    await find(tree, n => n.type === 'form').props.onSubmit({ preventDefault() {} });
    assert.equal(savedNickname, '新昵称');
    assert.equal(updatedUser.nickname, '新昵称');
});

test('syntax: all new and updated mobile upgrade modules transpile cleanly', () => {
    const files = [
        'mobileWebUpgradeHelpers.ts',
        'MobileExternalSourcesSheet.tsx',
        'MobileTransferSheet.tsx',
        'MobileTransferTasksSheet.tsx',
        'MobileScrapeConfirmSheet.tsx',
        'MobileBatchScrapeSheet.tsx',
        'MobileCommentsSheet.tsx',
        'MobileLyricsSearchSheet.tsx',
        'MobileSongMetadataSheet.tsx',
        'MobileProfileEditSheet.tsx',
        'MobileSearchResults.tsx',
        'MobileProfile.tsx',
        'MobileNavBar.tsx',
        'MobilePlayer.tsx',
        'MobileLayout.tsx',
    ];
    for (const file of files) {
        const result = ts.transpileModule(source(file), {
            fileName: file,
            reportDiagnostics: true,
            compilerOptions: {
                module: ts.ModuleKind.ESNext,
                jsx: ts.JsxEmit.ReactJSX,
                target: ts.ScriptTarget.ES2022,
            },
        });
        const errors = (result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error);
        assert.deepEqual(errors, [], `${file} should transpile without errors`);
    }
});
