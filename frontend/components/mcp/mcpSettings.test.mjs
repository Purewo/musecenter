import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import ts from 'typescript';

function compileTs(relativeUrl) {
    const source = fs.readFileSync(new URL(relativeUrl, import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, {
        reportDiagnostics: true,
        compilerOptions: {
            jsx: ts.JsxEmit.React,
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
    });
    assert.equal(compiled.diagnostics?.length ?? 0, 0, `Unexpected TS diagnostics in ${relativeUrl}`);
    return { source, outputText: compiled.outputText };
}

function loadUiModel() {
    const { outputText } = compileTs('./mcpUiModel.ts');
    const exports = {};
    const run = new Function('exports', 'require', outputText);
    run(exports, name => {
        throw new Error(`Unexpected runtime dependency in mcpUiModel: ${name}`);
    });
    return exports;
}

test('permissions: hides admin-only group for non-admin and strictly separates fill vs replace', () => {
    const model = loadUiModel();

    const nonAdminGroups = model.filterVisiblePermissionGroups([
        'library.read',
        'lyrics.read',
        'cover.read',
        'playlists.read',
        'favorites.read',
        'playlists.write',
        'favorites.write',
    ]);
    assert.deepEqual(
        nonAdminGroups.map(g => g.groupKey),
        ['read', 'personal_write'],
    );

    const adminGroups = model.filterVisiblePermissionGroups([
        'library.read',
        'lyrics.fill',
        'lyrics.replace',
        'cover.fill',
        'cover.replace',
        'metadata.write',
        'music.upload',
    ]);
    const adminGroup = adminGroups.find(g => g.groupKey === 'admin_only_write');
    assert.ok(adminGroup, 'admin_only_write group should appear when server grants admin permissions');

    const byCode = new Map(adminGroup.items.map(i => [i.code, i]));
    assert.equal(byCode.get('lyrics.fill').sensitive, undefined);
    assert.equal(byCode.get('lyrics.fill').hint, '仅无歌词时写入');
    assert.equal(byCode.get('lyrics.replace').sensitive, true);
    assert.equal(byCode.get('lyrics.replace').badge, '覆盖');
    assert.equal(byCode.get('lyrics.replace').hint, '可替换已有歌词');

    assert.equal(byCode.get('cover.fill').sensitive, undefined);
    assert.equal(byCode.get('cover.fill').hint, '仅无封面时写入');
    assert.equal(byCode.get('cover.replace').sensitive, true);
    assert.equal(byCode.get('cover.replace').badge, '覆盖');
    assert.equal(byCode.get('cover.replace').hint, '可替换已有封面');

    assert.equal(model.hasReplaceOrUploadPermissions(['library.read', 'lyrics.fill', 'cover.fill']), false);
    assert.equal(model.hasReplaceOrUploadPermissions(['lyrics.replace']), true);
    assert.equal(model.hasReplaceOrUploadPermissions(['cover.replace']), true);
    assert.equal(model.hasReplaceOrUploadPermissions(['music.upload']), true);
});

test('endpoint URL and scope path validation/normalization match contract', () => {
    const model = loadUiModel();

    assert.equal(model.formatMcpEndpointUrl('/mcp', 'https://music.example.com'), 'https://music.example.com/mcp');
    assert.equal(model.formatMcpEndpointUrl('https://other.example.com/mcp', 'https://music.example.com'), 'https://other.example.com/mcp');

    assert.deepEqual(model.validateAndNormalizeScopePath(''), { valid: true, normalized: '/', error: null });
    assert.deepEqual(model.validateAndNormalizeScopePath('  Pop/2025/  '), { valid: true, normalized: '/Pop/2025', error: null });
    assert.equal(model.validateAndNormalizeScopePath('../secret').valid, false);
    assert.equal(model.validateAndNormalizeScopePath('a/./b').valid, false);
    assert.equal(model.validateAndNormalizeScopePath('a\\b').valid, false);
    assert.equal(model.validateAndNormalizeScopePath('a%2Fb').valid, false);
    assert.equal(model.validateAndNormalizeScopePath('C:/music').valid, false);
});

test('name, expiry, token sorting, permission summary, audit formatting, and error mapping', () => {
    const model = loadUiModel();
    const now = Date.parse('2026-12-19T00:00:00Z');

    assert.equal(model.validateTokenName('   ').valid, false);
    assert.equal(model.validateTokenName('a'.repeat(81)).valid, false);
    assert.equal(model.validateTokenName('  桌面 AI 助手  ').valid, true);
    assert.equal(model.validateTokenName('  桌面 AI 助手  ').trimmed, '桌面 AI 助手');

    const preset30 = model.computePresetExpiryIso(30, now);
    assert.equal(model.validateExpiryIso(preset30, now).valid, true);
    assert.equal(model.validateExpiryIso('2026-12-18T00:00:00Z', now).valid, false);
    assert.equal(model.validateExpiryIso('2028-12-25T00:00:00Z', now).valid, false);

    const tokens = [
        { id: 'revoked-1', name: 'R', permissions: [], scopes: [], created_at: '2026-12-18T12:00:00Z', expires_at: '2027-01-18T00:00:00Z', revoked_at: '2026-12-18T13:00:00Z' },
        { id: 'active-old', name: 'A1', permissions: ['library.read', 'lyrics.read'], scopes: [], created_at: '2026-12-10T00:00:00Z', expires_at: '2027-01-18T00:00:00Z', revoked_at: null },
        { id: 'expired-1', name: 'E', permissions: [], scopes: [], created_at: '2026-12-18T15:00:00Z', expires_at: '2026-12-18T23:00:00Z', revoked_at: null },
        { id: 'active-new', name: 'A2', permissions: ['library.read', 'lyrics.replace'], scopes: [], created_at: '2026-12-18T10:00:00Z', expires_at: '2027-01-18T00:00:00Z', revoked_at: null },
    ];
    assert.deepEqual(
        model.sortTokens(tokens, now).map(t => t.id),
        ['active-new', 'active-old', 'expired-1', 'revoked-1'],
    );
    assert.equal(model.getTokenStatus(tokens[0], now), 'revoked');
    assert.equal(model.getTokenStatus(tokens[1], now), 'active');
    assert.equal(model.getTokenStatus(tokens[2], now), 'expired');

    const chips = model.summarizeTokenPermissions(['library.read', 'lyrics.read', 'playlists.write', 'favorites.write', 'lyrics.fill', 'lyrics.replace']);
    assert.deepEqual(
        chips.map(c => ({ label: c.label, sensitive: c.sensitive })),
        [
            { label: '读取(2)', sensitive: false },
            { label: '歌单/收藏写', sensitive: false },
            { label: '歌词补缺', sensitive: false },
            { label: '歌词覆盖', sensitive: true },
        ],
    );

    assert.equal(model.formatAuditOperation('library_search'), '曲库检索');
    assert.equal(model.formatAuditOperation('lyrics_fill'), '歌词补缺');
    assert.equal(model.formatAuditOperation('lyrics_replace'), '歌词覆盖');
    assert.equal(model.formatAuditOperation('music_upload_batch'), '音乐上传');
    assert.equal(model.formatAuditOperation('token_reveal'), '取回令牌');
    assert.equal(model.formatAuditOperation('token_backfill'), '补录令牌');
    assert.equal(model.formatAuditOperation('custom_future_op'), 'custom_future_op');

    assert.deepEqual(model.getAuditOutcomeMeta('ok'), { label: '成功', tone: 'success' });
    assert.deepEqual(model.getAuditOutcomeMeta('denied'), { label: '已拒绝', tone: 'danger' });
    assert.deepEqual(model.getAuditOutcomeMeta('error'), { label: '失败', tone: 'danger' });
    assert.deepEqual(model.getAuditOutcomeMeta('partial'), { label: 'partial', tone: 'neutral' });

    assert.equal(model.mapMcpError({ kind: 'validation', code: 'invalid_name', status: 400 }).target, 'name');
    assert.equal(model.mapMcpError({ kind: 'validation', code: 'invalid_expiry', status: 400 }).target, 'expiry');
    assert.equal(model.mapMcpError({ kind: 'validation', code: 'invalid_permissions', status: 400 }).target, 'permissions');
    assert.equal(model.mapMcpError({ kind: 'validation', code: 'invalid_path', status: 400 }).target, 'scopes');
    assert.equal(model.mapMcpError({ kind: 'not_found', code: 'source_not_found', status: 404 }).shouldRefreshSources, true);
    assert.equal(model.mapMcpError({ kind: 'not_found', code: 'token_not_found', status: 404 }).shouldRefreshList, true);
    assert.equal(model.mapMcpError({ kind: 'limit', code: 'token_limit', status: 409 }).target, 'form');
    assert.equal(model.mapMcpError({ kind: 'limit', code: 'rate_limited', status: 429 }).target, 'toast');
    assert.equal(model.mapMcpError({ kind: 'auth', code: 'authentication_required', status: 401 }).target, 'banner');
});

test('all MCP UI components and SettingsModal transpile cleanly and uphold layout/layering/security invariants', () => {
    const files = [
        '../SettingsModal.tsx',
        './McpConfirmDialog.tsx',
        './McpConnectionCard.tsx',
        './McpTokenList.tsx',
        './McpCreateTokenView.tsx',
        './McpSecretRevealView.tsx',
        './McpTokenSecretDialog.tsx',
        './McpAuditList.tsx',
        './McpSettingsPanel.tsx',
    ];
    const sources = {};
    for (const file of files) {
        sources[file] = compileTs(file).source;
    }

    // SettingsModal preserves general settings and uses unified desktop/narrow modal sizing (Issue #4)
    assert.match(sources['../SettingsModal.tsx'], /播放与网络/);
    assert.match(sources['../SettingsModal.tsx'], /修改密码/);
    assert.match(sources['../SettingsModal.tsx'], /AI 与 MCP/);
    assert.match(sources['../SettingsModal.tsx'], /sm:max-w-\[680px\]/);
    assert.match(sources['../SettingsModal.tsx'], /md:max-w-\[840px\]/);
    assert.match(sources['../SettingsModal.tsx'], /sm:h-\[min\(640px,85dvh\)\]/);
    assert.match(sources['../SettingsModal.tsx'], /md:flex-row/);
    assert.match(sources['../SettingsModal.tsx'], /md:w-\[200px\]/);
    assert.match(sources['../SettingsModal.tsx'], /overflow-hidden/);
    assert.match(sources['../SettingsModal.tsx'], /mobile-mcp-settings-dialog/);
    assert.match(sources['../SettingsModal.tsx'], /mobile-mcp-settings-header/);
    assert.match(sources['../SettingsModal.tsx'], /mobile-mcp-settings-body/);
    assert.match(sources['../SettingsModal.tsx'], /onViewChange=\{handleMcpViewChange\}/);
    assert.doesNotMatch(sources['../SettingsModal.tsx'], /sm:max-w-\[480px\]/);
    assert.doesNotMatch(sources['../SettingsModal.tsx'], /transition-\[max-width\]/);
    assert.match(sources['../SettingsModal.tsx'], /z-\[150\]/);
    assert.match(sources['../SettingsModal.tsx'], /handleEscape/);
    assert.match(sources['../SettingsModal.tsx'], /requestProtectedExit/);

    // Confirm and secret dialogs sit above SettingsModal (z-[160] > z-[150])
    assert.match(sources['./McpConfirmDialog.tsx'], /z-\[160\]/);
    assert.match(sources['./McpTokenSecretDialog.tsx'], /z-\[160\]/);

    // Secret view and secret dialog never persist secrets to storage; one-time copy restriction copy is removed
    assert.doesNotMatch(sources['./McpSecretRevealView.tsx'], /localStorage|sessionStorage/);
    assert.doesNotMatch(sources['./McpTokenSecretDialog.tsx'], /localStorage|sessionStorage/);
    assert.doesNotMatch(sources['./McpSecretRevealView.tsx'], /密钥仅显示一次|关闭后无法再次查看/);
    assert.doesNotMatch(sources['./McpSettingsPanel.tsx'], /关闭后将无法再次查看此密钥/);
    assert.match(sources['./McpSecretRevealView.tsx'], /复制密钥/);
    assert.match(sources['./McpSecretRevealView.tsx'], /验证当前账号密码/);

    // Token list exposes copy/backfill next to revoke for active tokens and explains legacy limitation
    assert.match(sources['./McpTokenList.tsx'], /复制令牌/);
    assert.match(sources['./McpTokenList.tsx'], /补录原文/);
    assert.match(sources['./McpTokenList.tsx'], /token\.secret_available/);
    assert.match(sources['./McpTokenList.tsx'], /旧令牌未保存原文/);

    // Secret dialog uses shared client reveal/backfill, abort/session/visibility cleanup, and manual copy fallback
    assert.match(sources['./McpTokenSecretDialog.tsx'], /mcpClient\.reveal\(/);
    assert.match(sources['./McpTokenSecretDialog.tsx'], /mcpClient\.backfill\(/);
    assert.match(sources['./McpTokenSecretDialog.tsx'], /new AbortController\(\)/);
    assert.match(sources['./McpTokenSecretDialog.tsx'], /SESSION_CHANGED/);
    assert.match(sources['./McpTokenSecretDialog.tsx'], /visibilitychange/);
    assert.match(sources['./McpTokenSecretDialog.tsx'], /copyTextWithFallback/);
    assert.match(sources['./McpTokenSecretDialog.tsx'], /selectElementContents/);
    assert.match(sources['./McpTokenSecretDialog.tsx'], /MCP_SECRET_REVEAL_TIMEOUT_MS/);

    // Panel uses shared useMcpManagement hook and labels retained data on error
    assert.match(sources['./McpSettingsPanel.tsx'], /useMcpManagement\(isOpen\)/);
    assert.match(sources['./McpSettingsPanel.tsx'], /以下为此前加载的数据/);

    // Permanent expiry UI invariants (desktop & mobile shared components)
    assert.match(sources['./McpCreateTokenView.tsx'], /useState<McpExpiryMode>\('30'\)/);
    assert.match(sources['./McpCreateTokenView.tsx'], /setExpiryMode\('permanent'\)/);
    assert.match(sources['./McpCreateTokenView.tsx'], /永久有效/);
    assert.match(sources['./McpCreateTokenView.tsx'], /可随时在列表中撤销/);
    assert.match(sources['./McpCreateTokenView.tsx'], /resolveCreateTokenExpiry\(expiryMode, customExpiry\)/);
    assert.match(sources['./McpCreateTokenView.tsx'], /grid-cols-2 sm:grid-cols-3/);
    assert.match(sources['./McpTokenList.tsx'], /formatTokenExpiryLabel\(token\.expires_at\)/);
    assert.match(sources['./McpSecretRevealView.tsx'], /token\.expires_at === null/);
    assert.match(sources['./McpSecretRevealView.tsx'], /有效期：永久有效/);

    // Library scope display invariants: default all-library on create, explicit scope_mode on list & reveal, no scope_mode sent on create
    assert.match(sources['./McpCreateTokenView.tsx'], /describeCreateScopeGuidance\(/);
    assert.match(sources['./McpCreateTokenView.tsx'], /默认全部账号可见曲库/);
    assert.doesNotMatch(sources['./McpCreateTokenView.tsx'], /scope_mode:/);
    assert.match(sources['./McpTokenList.tsx'], /resolveTokenScopeDisplay\(token\)/);
    assert.match(sources['./McpSecretRevealView.tsx'], /resolveTokenScopeDisplay\(token\)/);
});

test('permanent expiry: explicit selection, strict finite validation, status precedence, and labels', () => {
    const model = loadUiModel();
    const now = Date.parse('2026-12-19T00:00:00Z');

    // Only explicit 'permanent' yields expiresAt: null
    assert.deepEqual(model.resolveCreateTokenExpiry('permanent', '', now), {
        valid: true,
        expiresAt: null,
        error: null,
    });

    // Default 30d and other finite presets remain finite ISO8601 strings
    for (const preset of ['7', '30', '90', '365']) {
        const res = model.resolveCreateTokenExpiry(preset, '', now);
        assert.equal(res.valid, true, `preset ${preset} should be valid`);
        assert.equal(typeof res.expiresAt, 'string');
        assert.equal(res.error, null);
    }

    // Invalid or empty custom date must remain an error and NEVER coerce to permanent
    const emptyCustom = model.resolveCreateTokenExpiry('custom', '', now);
    assert.equal(emptyCustom.valid, false);
    assert.ok(emptyCustom.error);

    const pastCustom = model.resolveCreateTokenExpiry('custom', '2026-12-18T00:00', now);
    assert.equal(pastCustom.valid, false);
    assert.ok(pastCustom.error);

    const tooFarCustom = model.resolveCreateTokenExpiry('custom', '2028-12-25T00:00', now);
    assert.equal(tooFarCustom.valid, false);
    assert.ok(tooFarCustom.error);

    const validCustom = model.resolveCreateTokenExpiry('custom', '2027-01-10T12:00', now);
    assert.equal(validCustom.valid, true);
    assert.equal(typeof validCustom.expiresAt, 'string');
    assert.equal(validCustom.error, null);

    // Status precedence: revoked > permanent active > finite expired/active
    const permanentActive = {
        id: 'perm-active',
        name: 'Perm Active',
        permissions: ['library.read'],
        scopes: [],
        created_at: '2026-12-18T20:00:00Z',
        expires_at: null,
        revoked_at: null,
    };
    const permanentRevoked = {
        id: 'perm-revoked',
        name: 'Perm Revoked',
        permissions: ['library.read'],
        scopes: [],
        created_at: '2026-12-18T21:00:00Z',
        expires_at: null,
        revoked_at: '2026-12-18T22:00:00Z',
    };
    const finiteActive = {
        id: 'finite-active',
        name: 'Finite Active',
        permissions: ['library.read'],
        scopes: [],
        created_at: '2026-12-18T19:00:00Z',
        expires_at: '2027-01-18T00:00:00Z',
        revoked_at: null,
    };
    const finiteExpired = {
        id: 'finite-expired',
        name: 'Finite Expired',
        permissions: ['library.read'],
        scopes: [],
        created_at: '2026-12-18T23:00:00Z',
        expires_at: '2026-12-18T23:30:00Z',
        revoked_at: null,
    };

    assert.equal(model.getTokenStatus(permanentActive, now), 'active');
    assert.equal(model.getTokenStatus(permanentRevoked, now), 'revoked');
    assert.equal(model.getTokenStatus(finiteActive, now), 'active');
    assert.equal(model.getTokenStatus(finiteExpired, now), 'expired');

    assert.deepEqual(
        model.sortTokens([permanentRevoked, finiteExpired, finiteActive, permanentActive], now).map(t => t.id),
        ['perm-active', 'finite-active', 'finite-expired', 'perm-revoked'],
    );

    // Labels format null as 永久有效 without calling Date formatting on null
    assert.equal(model.formatTokenExpiryLabel(null), '永久有效');
    assert.equal(model.formatTokenExpiryValue(null), '永久有效');
    assert.match(model.formatTokenExpiryLabel('2027-01-18T00:00:00Z'), /^有效期至 \d{4}-\d{2}-\d{2}$/);
    assert.match(model.formatTokenExpiryValue('2027-01-18T00:00:00Z'), /^\d{4}-\d{2}-\d{2}$/);
});

test('token secret reveal & backfill: strict secret validation and error mapping', () => {
    const model = loadUiModel();

    assert.equal(model.MCP_SECRET_REVEAL_TIMEOUT_MS, 60000);

    // Backfill secret validation: strict mcpa_ format without silent trimming
    assert.deepEqual(model.validateAgentTokenSecretInput('mcpa_AbC_123-xyz'), { valid: true, error: null });
    assert.equal(model.validateAgentTokenSecretInput('').valid, false);
    assert.equal(model.validateAgentTokenSecretInput(' mcpa_AbC123').valid, false);
    assert.equal(model.validateAgentTokenSecretInput('mcpa_AbC123 ').valid, false);
    assert.equal(model.validateAgentTokenSecretInput('invalid_token').valid, false);
    assert.equal(model.validateAgentTokenSecretInput('mcpa_bad token!').valid, false);

    // Reveal & backfill error mapping
    assert.equal(
        model.mapSecretActionError({ kind: 'forbidden', code: 'password_verification_failed', status: 403 }).field,
        'password',
    );
    assert.equal(
        model.mapSecretActionError({ kind: 'validation', code: 'token_secret_mismatch', status: 400 }).field,
        'secret',
    );
    assert.equal(
        model.mapSecretActionError({ kind: 'limit', code: 'token_inactive', status: 409 }).shouldRefreshList,
        true,
    );

    const notStored = model.mapSecretActionError({ kind: 'limit', code: 'token_secret_not_stored', status: 409 });
    assert.equal(notStored.canOfferBackfill, true);
    assert.equal(notStored.shouldRefreshList, true);

    const alreadyStored = model.mapSecretActionError({ kind: 'limit', code: 'token_secret_already_stored', status: 409 });
    assert.equal(alreadyStored.canOfferBackfill, undefined);
    assert.equal(alreadyStored.shouldRefreshList, true);

    // 503 key/secret unavailable must NEVER offer backfill or overwrite
    const keyUnavailable = model.mapSecretActionError({ kind: 'server', code: 'token_key_unavailable', status: 503 });
    assert.equal(keyUnavailable.isServiceUnavailable, true);
    assert.equal(keyUnavailable.canOfferBackfill, undefined);

    const secretUnavailable = model.mapSecretActionError({ kind: 'server', code: 'token_secret_unavailable', status: 503 });
    assert.equal(secretUnavailable.isServiceUnavailable, true);
    assert.equal(secretUnavailable.canOfferBackfill, undefined);

    // 429 rate limit, 401 auth expired, stale response
    assert.match(
        model.mapSecretActionError({ kind: 'limit', code: 'http_429', status: 429 }).message,
        /频繁/,
    );
    assert.equal(
        model.mapSecretActionError({ kind: 'auth', code: 'authentication_required', status: 401 }).isAuthExpired,
        true,
    );
    assert.equal(
        model.mapSecretActionError({ kind: 'stale', code: 'stale', status: 0 }).isStale,
        true,
    );
});

test('library scope display: default all-library guidance, explicit restriction, legacy_empty, and old-server fallback', () => {
    const model = loadUiModel();

    // Create view guidance when server supports account_library default
    const defaultNoScopes = model.describeCreateScopeGuidance(
        { scope_default_mode: 'account_library' },
        0,
        ['library.read'],
    );
    assert.equal(defaultNoScopes.defaultAllLibrary, true);
    assert.match(defaultNoScopes.summary, /默认可读取当前账号可见的全部曲库/);
    assert.match(defaultNoScopes.writeNote, /歌曲写入.*音乐上传.*明确指定目标目录/);
    assert.equal(defaultNoScopes.highlightWriteNote, false);

    // Highlight write note when library write/upload permissions are selected with empty scopes
    const defaultWritePerms = model.describeCreateScopeGuidance(
        { scope_default_mode: 'account_library' },
        0,
        ['library.read', 'music.upload'],
    );
    assert.equal(defaultWritePerms.highlightWriteNote, true);

    // Explicit directory selection restricts scope
    const restrictedCreate = model.describeCreateScopeGuidance(
        { scope_default_mode: 'account_library' },
        2,
        ['library.read', 'music.upload'],
    );
    assert.equal(restrictedCreate.defaultAllLibrary, true);
    assert.match(restrictedCreate.summary, /已主动限制为以下 2 个目录/);
    assert.equal(restrictedCreate.highlightWriteNote, false);

    // Older server omitting scope_default_mode falls back conservatively
    const oldServerCreate = model.describeCreateScopeGuidance({}, 0, ['library.read']);
    assert.equal(oldServerCreate.defaultAllLibrary, false);
    assert.match(oldServerCreate.summary, /留空则不开放任何曲库目录/);
    assert.equal(oldServerCreate.writeNote, null);

    // Token scope display strictly honors server-declared scope_mode
    const accountLibToken = model.resolveTokenScopeDisplay({ scopes: [], scope_mode: 'account_library' });
    assert.equal(accountLibToken.kind, 'account_library');
    assert.equal(accountLibToken.summaryLabel, '全部账号可见曲库');
    assert.match(accountLibToken.detailHint, /写入\/上传需指定目录/);

    const legacyEmptyToken = model.resolveTokenScopeDisplay({ scopes: [], scope_mode: 'legacy_empty' });
    assert.equal(legacyEmptyToken.kind, 'legacy_empty');
    assert.match(legacyEmptyToken.summaryLabel, /历史空范围/);

    const restrictedToken = model.resolveTokenScopeDisplay({
        scopes: [{ source_id: 'src-1', path: '/Pop' }],
        scope_mode: 'restricted',
    });
    assert.equal(restrictedToken.kind, 'restricted');
    assert.match(restrictedToken.summaryLabel, /1 个目录/);

    const restrictedEmptyToken = model.resolveTokenScopeDisplay({ scopes: [], scope_mode: 'restricted' });
    assert.equal(restrictedEmptyToken.kind, 'restricted');
    assert.match(restrictedEmptyToken.summaryLabel, /无有效目录/);

    // Older server omitting scope_mode: empty scopes MUST NOT be treated as account_library
    const oldServerEmpty = model.resolveTokenScopeDisplay({ scopes: [] });
    assert.equal(oldServerEmpty.kind, 'unspecified_empty');
    assert.equal(oldServerEmpty.summaryLabel, '未授权目录');

    const oldServerRestricted = model.resolveTokenScopeDisplay({
        scopes: [{ source_id: 'src-1', path: '/' }],
    });
    assert.equal(oldServerRestricted.kind, 'restricted');
});

test('Issue #4: SettingsModal keeps stable shell size across tabs, single semantic nav, protected exit, and scroll reset', () => {
    const { outputText } = compileTs('../SettingsModal.tsx');

    const collectNodes = (node, out = []) => {
        if (!node || typeof node !== 'object') return out;
        if (Array.isArray(node)) {
            for (const item of node) collectNodes(item, out);
            return out;
        }
        out.push(node);
        if (node.props && 'children' in node.props) collectNodes(node.props.children, out);
        return out;
    };

    const renderModal = ({ activeTab = 'general', isDesktop = true, protectedExitCalls = [], setTabCalls = [], scrollTopLog = [] } = {}) => {
        const stateValues = [activeTab, isDesktop, '', '', false];
        let stateIdx = 0;
        let refIdx = 0;
        const scrollEl = {
            scrollTop: 120,
            scrollTo({ top }) {
                this.scrollTop = top;
                scrollTopLog.push(top);
            },
        };
        const mcpHandle = {
            handleEscape: () => false,
            requestProtectedExit(proceed) {
                protectedExitCalls.push(true);
                proceed();
            },
        };
        const refs = [
            { current: activeTab },
            { current: mcpHandle },
            { current: scrollEl },
            { current: { general: { focus() {} }, mcp: { focus() {} } } },
            { current: null },
            { current: () => {} },
        ];
        const ReactMock = {
            createElement(type, props, ...children) {
                return { type, props: { ...(props || {}), children: children.length <= 1 ? children[0] : children } };
            },
            useId: () => 'settings-id',
            useRef: init => refs[refIdx++] || { current: init },
            useEffect: () => {},
            useCallback: fn => fn,
            useState(init) {
                const idx = stateIdx++;
                const val = idx < stateValues.length ? stateValues[idx] : (typeof init === 'function' ? init() : init);
                return [val, next => {
                    if (idx === 0) setTabCalls.push(next);
                    stateValues[idx] = next;
                }];
            },
        };
        const exports = {};
        vm.runInNewContext(outputText, {
            exports,
            setTimeout: () => 0,
            require(name) {
                if (name === 'react') return { ...ReactMock, default: ReactMock };
                if (name === 'lucide-react') return { X: 'x-icon', Key: 'key-icon', Loader2: 'loader-icon' };
                if (name === '../hooks/usePlaybackTransportMode') return { usePlaybackTransportMode: () => ({ isProxyEnabled: false, setProxyEnabled() {} }) };
                if (name === '../utils/apiClient') return { apiClient: { async changePassword() {}, logout() {} } };
                if (name === '../contexts/ToastContext') return { useToast: () => ({ showToast() {} }) };
                if (name === './mcp/McpSettingsPanel') return { McpSettingsPanel: 'mcp-settings-panel' };
                throw new Error(`Unexpected dependency in SettingsModal: ${name}`);
            },
        });
        const tree = exports.SettingsModal({ onClose() {}, initialTab: activeTab });
        return { tree, nodes: collectNodes(tree), scrollEl };
    };

    const generalRender = renderModal({ activeTab: 'general', isDesktop: true });
    const mcpExitCalls = [];
    const mcpSetTabs = [];
    const mcpScrollLog = [];
    const mcpRender = renderModal({
        activeTab: 'mcp',
        isDesktop: true,
        protectedExitCalls: mcpExitCalls,
        setTabCalls: mcpSetTabs,
        scrollTopLog: mcpScrollLog,
    });

    const generalDialog = generalRender.nodes.find(n => n.props?.role === 'dialog');
    const mcpDialog = mcpRender.nodes.find(n => n.props?.role === 'dialog');
    assert.ok(generalDialog && mcpDialog);
    assert.equal(generalDialog.props.className, mcpDialog.props.className, 'Dialog sizing classes must stay identical across tabs');
    assert.match(generalDialog.props.className, /md:max-w-\[840px\]/);
    assert.match(generalDialog.props.className, /sm:max-w-\[680px\]/);
    assert.match(generalDialog.props.className, /sm:h-\[min\(640px,85dvh\)\]/);
    assert.match(generalDialog.props.className, /overflow-hidden/);

    // Single semantic heading and single tablist
    assert.equal(generalRender.nodes.filter(n => n.type === 'h2').length, 1);
    const tablists = generalRender.nodes.filter(n => n.props?.role === 'tablist');
    assert.equal(tablists.length, 1);
    assert.equal(tablists[0].props['aria-orientation'], 'vertical');

    // General panel limits reading width on desktop; MCP panel uses full width
    const generalPanel = generalRender.nodes.find(n => n.props?.id === 'settings-id-panel-general');
    const mcpPanel = mcpRender.nodes.find(n => n.props?.id === 'settings-id-panel-mcp');
    assert.match(generalPanel.props.className, /md:max-w-\[520px\]/);
    assert.equal(mcpPanel.props.className, undefined);

    // Desktop keyboard navigation (ArrowUp from MCP -> general) goes through requestProtectedExit
    const mcpTablist = mcpRender.nodes.find(n => n.props?.role === 'tablist');
    let prevented = false;
    mcpTablist.props.onKeyDown({ key: 'ArrowUp', preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(mcpExitCalls.length, 1);
    assert.deepEqual(mcpSetTabs, ['general']);

    // MCP sub-view change resets content scroll position to top
    const mcpComp = mcpRender.nodes.find(n => n.type === 'mcp-settings-panel');
    assert.equal(typeof mcpComp.props.onViewChange, 'function');
    mcpComp.props.onViewChange('create');
    assert.deepEqual(mcpScrollLog, [0]);
});
