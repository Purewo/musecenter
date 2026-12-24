import type { McpCapabilities, McpToken } from '../../types';
import type { ToastType } from '../common/Toast';

export type McpPermissionGroupKey = 'read' | 'personal_write' | 'admin_only_write';

export interface McpPermissionItemMeta {
    code: string;
    label: string;
    hint?: string;
    sensitive?: boolean;
    badge?: string;
}

export interface McpPermissionGroupMeta {
    groupKey: McpPermissionGroupKey;
    title: string;
    subtitle: string;
    items: McpPermissionItemMeta[];
}

export const MCP_PERMISSION_GROUPS: readonly McpPermissionGroupMeta[] = [
    {
        groupKey: 'read',
        title: '基础读取',
        subtitle: '默认开启',
        items: [
            { code: 'library.read', label: '曲库检索与浏览' },
            { code: 'lyrics.read', label: '读取歌词' },
            { code: 'cover.read', label: '读取封面' },
            { code: 'playlists.read', label: '查看歌单' },
            { code: 'favorites.read', label: '查看收藏' },
        ],
    },
    {
        groupKey: 'personal_write',
        title: '个人数据写入',
        subtitle: '仅限当前账号',
        items: [
            { code: 'playlists.write', label: '管理歌单' },
            { code: 'favorites.write', label: '管理收藏' },
        ],
    },
    {
        groupKey: 'admin_only_write',
        title: '曲库修改与上传',
        subtitle: '管理员权限',
        items: [
            { code: 'lyrics.fill', label: '歌词补缺', hint: '仅无歌词时写入' },
            { code: 'lyrics.replace', label: '歌词覆盖', hint: '可替换已有歌词', sensitive: true, badge: '覆盖' },
            { code: 'cover.fill', label: '封面补缺', hint: '仅无封面时写入' },
            { code: 'cover.replace', label: '封面覆盖', hint: '可替换已有封面', sensitive: true, badge: '覆盖' },
            { code: 'metadata.write', label: '编辑元数据', hint: '修改标题、歌手、专辑等', sensitive: true },
            { code: 'music.upload', label: '上传音乐', hint: '向已授权目录上传文件', sensitive: true, badge: '上传' },
        ],
    },
];

const PERMISSION_META_MAP: ReadonlyMap<string, McpPermissionItemMeta> = new Map(
    MCP_PERMISSION_GROUPS.flatMap(group => group.items.map(item => [item.code, item] as const)),
);

const REPLACE_OR_UPLOAD_PERMISSIONS = new Set(['lyrics.replace', 'cover.replace', 'music.upload']);
const LIBRARY_WRITE_OR_UPLOAD_PERMISSIONS = new Set([
    'lyrics.fill',
    'lyrics.replace',
    'cover.fill',
    'cover.replace',
    'metadata.write',
    'music.upload',
]);

export type McpExpiryMode = '7' | '30' | '90' | '365' | 'permanent' | 'custom';

export const MCP_EXPIRY_PRESETS = [
    { label: '7 天', days: 7 },
    { label: '30 天', days: 30, isDefault: true },
    { label: '90 天', days: 90 },
    { label: '365 天', days: 365 },
] as const;

export const MCP_MAX_SCOPES = 50;
export const MCP_MAX_NAME_LENGTH = 80;
export const MCP_MAX_EXPIRY_DAYS = 366;
export const MCP_SECRET_REVEAL_TIMEOUT_MS = 60000;

export function validateAgentTokenSecretInput(rawSecret: string): { valid: boolean; error: string | null } {
    if (!rawSecret) {
        return { valid: false, error: '请输入完整令牌原文' };
    }
    if (rawSecret !== rawSecret.trim()) {
        return { valid: false, error: '令牌原文不能包含首尾空格，请检查粘贴内容' };
    }
    if (!/^mcpa_[A-Za-z0-9_-]+$/.test(rawSecret)) {
        return { valid: false, error: '令牌原文格式无效，须以 mcpa_ 开头且仅包含字母、数字、下划线或连字符' };
    }
    return { valid: true, error: null };
}

export function getPermissionMeta(code: string): McpPermissionItemMeta {
    return PERMISSION_META_MAP.get(code) ?? { code, label: code };
}

export function filterVisiblePermissionGroups(availablePermissions: readonly string[]): McpPermissionGroupMeta[] {
    const allowed = new Set(availablePermissions);
    const groups: McpPermissionGroupMeta[] = [];

    for (const group of MCP_PERMISSION_GROUPS) {
        const items = group.items.filter(item => allowed.has(item.code));
        if (items.length > 0) {
            groups.push({ ...group, items });
        }
    }

    const knownCodes = new Set(PERMISSION_META_MAP.keys());
    const extraItems = availablePermissions
        .filter(code => !knownCodes.has(code))
        .map(code => ({ code, label: code }));
    if (extraItems.length > 0) {
        groups.push({
            groupKey: 'admin_only_write',
            title: '其他权限',
            subtitle: '服务端能力',
            items: extraItems,
        });
    }

    return groups;
}

export function hasReplaceOrUploadPermissions(permissions: readonly string[]): boolean {
    return permissions.some(code => REPLACE_OR_UPLOAD_PERMISSIONS.has(code));
}

export function hasLibraryWriteOrUploadPermissions(permissions: readonly string[]): boolean {
    return permissions.some(code => LIBRARY_WRITE_OR_UPLOAD_PERMISSIONS.has(code));
}

export interface CreateScopeGuidance {
    defaultAllLibrary: boolean;
    summary: string;
    writeNote: string | null;
    highlightWriteNote: boolean;
}

export function describeCreateScopeGuidance(
    capabilities: Pick<McpCapabilities, 'scope_default_mode'> | null,
    selectedScopesCount: number,
    selectedPermissions: readonly string[] = [],
): CreateScopeGuidance {
    const defaultAllLibrary = capabilities?.scope_default_mode === 'account_library';
    if (!defaultAllLibrary) {
        return {
            defaultAllLibrary: false,
            summary: '留空则不开放任何曲库目录',
            writeNote: null,
            highlightWriteNote: false,
        };
    }
    const highlightWriteNote = selectedScopesCount === 0 && hasLibraryWriteOrUploadPermissions(selectedPermissions);
    if (selectedScopesCount === 0) {
        return {
            defaultAllLibrary: true,
            summary: '未选择目录时，默认可读取当前账号可见的全部曲库，无需逐源选择；仅在主动添加目录后才限制访问范围。',
            writeNote: '歌曲写入（歌词、封面、元数据）及音乐上传仍需明确指定目标目录及对应权限。',
            highlightWriteNote,
        };
    }
    return {
        defaultAllLibrary: true,
        summary: `已主动限制为以下 ${selectedScopesCount} 个目录；移除全部目录可恢复为默认全部账号可见曲库。`,
        writeNote: '歌曲写入与上传仅限已指定的目标目录及对应权限。',
        highlightWriteNote: false,
    };
}

export type TokenScopeDisplayKind = 'account_library' | 'restricted' | 'legacy_empty' | 'unspecified_empty';

export interface TokenScopeDisplay {
    kind: TokenScopeDisplayKind;
    summaryLabel: string;
    detailHint: string | null;
}

/**
 * Resolves token library scope display strictly from server-declared `scope_mode`.
 * Older servers omitting `scope_mode` fall back conservatively: empty `scopes` is NEVER treated as all-library.
 */
export function resolveTokenScopeDisplay(token: Pick<McpToken, 'scopes' | 'scope_mode'>): TokenScopeDisplay {
    if (token.scope_mode === 'account_library') {
        return {
            kind: 'account_library',
            summaryLabel: '全部账号可见曲库',
            detailHint: '读范围，写入/上传需指定目录',
        };
    }
    if (token.scope_mode === 'legacy_empty') {
        return {
            kind: 'legacy_empty',
            summaryLabel: '历史空范围（无曲库读取范围）',
            detailHint: null,
        };
    }
    if (token.scope_mode === 'restricted' || token.scopes.length > 0) {
        return {
            kind: 'restricted',
            summaryLabel: token.scopes.length > 0 ? `已限制为 ${token.scopes.length} 个目录` : '已限制目录（无有效目录）',
            detailHint: null,
        };
    }
    return {
        kind: 'unspecified_empty',
        summaryLabel: '未授权目录',
        detailHint: null,
    };
}

export function isSensitivePermission(code: string): boolean {
    return Boolean(PERMISSION_META_MAP.get(code)?.sensitive);
}

export function formatMcpEndpointUrl(endpoint: string, origin?: string): string {
    const trimmed = endpoint.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    const baseOrigin = origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
    if (!baseOrigin) return trimmed || '/mcp';
    const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return `${baseOrigin.replace(/\/+$/, '')}${normalizedPath}`;
}

export function validateTokenName(rawName: string): { valid: boolean; trimmed: string; error: string | null } {
    const trimmed = rawName.trim();
    const len = [...trimmed].length;
    if (len < 1 || len > MCP_MAX_NAME_LENGTH) {
        return { valid: false, trimmed, error: '名称长度需为 1–80 个字符' };
    }
    return { valid: true, trimmed, error: null };
}

export function formatDateWithLocalOffset(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    const year = date.getFullYear();
    const month = pad(date.getMonth() + 1);
    const day = pad(date.getDate());
    const hours = pad(date.getHours());
    const minutes = pad(date.getMinutes());
    const seconds = pad(date.getSeconds());
    const offsetMinutes = -date.getTimezoneOffset();
    const sign = offsetMinutes >= 0 ? '+' : '-';
    const absOffset = Math.abs(offsetMinutes);
    const offsetHours = pad(Math.floor(absOffset / 60));
    const offsetMins = pad(absOffset % 60);
    return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}${sign}${offsetHours}:${offsetMins}`;
}

export function computePresetExpiryIso(days: number, nowMs = Date.now()): string {
    return formatDateWithLocalOffset(new Date(nowMs + days * 86400000));
}

export function localDateTimeToIsoWithOffset(localValue: string): string | null {
    const trimmed = localValue.trim();
    if (!trimmed) return null;
    const parsed = new Date(trimmed);
    if (!Number.isFinite(parsed.getTime())) return null;
    return formatDateWithLocalOffset(parsed);
}

export function validateExpiryIso(iso: string | null, nowMs = Date.now()): { valid: boolean; error: string | null } {
    if (!iso || !/(Z|[+-]\d{2}:\d{2})$/.test(iso)) {
        return { valid: false, error: '请选择有效的过期时间' };
    }
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts) || ts <= nowMs || ts > nowMs + MCP_MAX_EXPIRY_DAYS * 86400000) {
        return { valid: false, error: '有效期须晚于当前时间且不超过 366 天' };
    }
    return { valid: true, error: null };
}

/**
 * Resolves token creation expiry strictly from explicit user intent.
 * Only `mode === 'permanent'` produces `expiresAt: null`; invalid custom dates never fall back to null.
 */
export function resolveCreateTokenExpiry(
    mode: McpExpiryMode,
    customExpiry: string,
    nowMs = Date.now(),
): { valid: boolean; expiresAt: string | null; error: string | null } {
    if (mode === 'permanent') {
        return { valid: true, expiresAt: null, error: null };
    }
    const iso =
        mode === 'custom'
            ? localDateTimeToIsoWithOffset(customExpiry)
            : computePresetExpiryIso(Number(mode), nowMs);
    const check = validateExpiryIso(iso, nowMs);
    if (!check.valid || !iso) {
        return { valid: false, expiresAt: null, error: check.error ?? '请选择有效的过期时间' };
    }
    return { valid: true, expiresAt: iso, error: null };
}

export function validateAndNormalizeScopePath(rawPath: string): { valid: boolean; normalized: string; error: string | null } {
    const trimmed = rawPath.trim();
    if (trimmed.length > 1024 || /[\\%:\x00-\x1f]/.test(trimmed)) {
        return { valid: false, normalized: '', error: '路径格式无效，请使用相对目录路径（如 Pop/2025）' };
    }
    const segments = trimmed.split('/');
    if (segments.some(seg => seg === '.' || seg === '..')) {
        return { valid: false, normalized: '', error: '路径格式无效，请使用相对目录路径（如 Pop/2025）' };
    }
    const normalized = '/' + segments.filter(Boolean).join('/');
    return { valid: true, normalized, error: null };
}

export type McpTokenStatus = 'active' | 'expired' | 'revoked';

export function getTokenStatus(token: McpToken, nowMs = Date.now()): McpTokenStatus {
    if (token.revoked_at) return 'revoked';
    if (token.expires_at === null) return 'active';
    const expiresTs = Date.parse(token.expires_at);
    if (Number.isFinite(expiresTs) && expiresTs <= nowMs) return 'expired';
    return 'active';
}

export function formatTokenExpiryLabel(expiresAt: string | null): string {
    if (expiresAt === null) return '永久有效';
    return `有效期至 ${formatLocalDate(expiresAt)}`;
}

export function formatTokenExpiryValue(expiresAt: string | null): string {
    if (expiresAt === null) return '永久有效';
    return formatLocalDate(expiresAt);
}

export function sortTokens(tokens: readonly McpToken[], nowMs = Date.now()): McpToken[] {
    const rank = (status: McpTokenStatus) => (status === 'active' ? 0 : 1);
    return [...tokens].sort((a, b) => {
        const diff = rank(getTokenStatus(a, nowMs)) - rank(getTokenStatus(b, nowMs));
        if (diff !== 0) return diff;
        return (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0);
    });
}

export interface PermissionSummaryChip {
    key: string;
    label: string;
    sensitive: boolean;
}

export function summarizeTokenPermissions(permissions: readonly string[]): PermissionSummaryChip[] {
    const set = new Set(permissions);
    const chips: PermissionSummaryChip[] = [];

    const readCodes = MCP_PERMISSION_GROUPS[0].items.map(i => i.code);
    const readCount = readCodes.filter(c => set.has(c)).length;
    if (readCount > 0) {
        chips.push({ key: 'read-group', label: `读取(${readCount})`, sensitive: false });
    }

    const hasPlaylistsWrite = set.has('playlists.write');
    const hasFavoritesWrite = set.has('favorites.write');
    if (hasPlaylistsWrite && hasFavoritesWrite) {
        chips.push({ key: 'personal-write', label: '歌单/收藏写', sensitive: false });
    } else if (hasPlaylistsWrite) {
        chips.push({ key: 'playlists.write', label: '管理歌单', sensitive: false });
    } else if (hasFavoritesWrite) {
        chips.push({ key: 'favorites.write', label: '管理收藏', sensitive: false });
    }

    const adminItems = MCP_PERMISSION_GROUPS[2].items;
    for (const item of adminItems) {
        if (set.has(item.code)) {
            chips.push({ key: item.code, label: item.label, sensitive: Boolean(item.sensitive) });
        }
    }

    const known = new Set(PERMISSION_META_MAP.keys());
    for (const code of permissions) {
        if (!known.has(code)) {
            chips.push({ key: code, label: code, sensitive: false });
        }
    }

    return chips;
}

const AUDIT_OPERATION_LABELS: Readonly<Record<string, string>> = {
    library_search: '曲库检索',
    song_get: '查看歌曲',
    lyrics_get: '读取歌词',
    lyrics_missing: '歌词查缺',
    lyrics_fill: '歌词补缺',
    lyrics_replace: '歌词覆盖',
    cover_get: '读取封面',
    cover_missing: '封面查缺',
    cover_fill: '封面补缺',
    cover_replace: '封面覆盖',
    metadata_edit: '编辑元数据',
    playlists_list: '查看歌单',
    playlist_create: '创建歌单',
    playlist_update: '更新歌单',
    playlist_delete: '删除歌单',
    playlist_add_songs: '歌单添加歌曲',
    playlist_remove_songs: '歌单移除歌曲',
    favorites_list: '查看收藏',
    favorites_add: '添加收藏',
    favorites_remove: '取消收藏',
    initialize: '初始化连接',
    'tools/list': '查询工具列表',
    ping: '连通性检测',
    token_reveal: '取回令牌',
    token_backfill: '补录令牌',
};

export function formatAuditOperation(operation: string): string {
    const trimmed = operation.trim();
    if (!trimmed) return '未知操作';
    if (AUDIT_OPERATION_LABELS[trimmed]) return AUDIT_OPERATION_LABELS[trimmed];
    if (trimmed.startsWith('music_upload') || trimmed.startsWith('upload_')) return '音乐上传';
    if (trimmed.startsWith('playlists') || trimmed.startsWith('playlist_')) return '歌单操作';
    if (trimmed.startsWith('favorites') || trimmed.startsWith('favorite_')) return '收藏操作';
    return trimmed;
}

export interface AuditOutcomeMeta {
    label: string;
    tone: 'success' | 'danger' | 'neutral';
}

export function getAuditOutcomeMeta(outcome: string): AuditOutcomeMeta {
    const lower = outcome.trim().toLowerCase();
    if (['ok', 'success', 'succeeded', 'allowed'].includes(lower)) {
        return { label: '成功', tone: 'success' };
    }
    if (['denied', 'forbidden', 'unauthorized', 'outside_scope', 'rejected'].includes(lower)) {
        return { label: '已拒绝', tone: 'danger' };
    }
    if (['error', 'failed', 'failure', 'rate_limited'].includes(lower)) {
        return { label: '失败', tone: 'danger' };
    }
    return { label: outcome || '未知', tone: 'neutral' };
}

export type McpErrorTarget = 'name' | 'expiry' | 'permissions' | 'scopes' | 'form' | 'banner' | 'toast';

export interface MappedMcpError {
    target: McpErrorTarget;
    message: string;
    toastType: ToastType;
    shouldRefreshSources?: boolean;
    shouldRefreshList?: boolean;
}

export function mapMcpError(error: { kind: string; code: string; status: number } | null): MappedMcpError | null {
    if (!error) return null;
    const { code, kind, status } = error;

    switch (code) {
        case 'invalid_name':
            return { target: 'name', message: '名称长度需为 1–80 个字符', toastType: 'error' };
        case 'invalid_expiry':
            return { target: 'expiry', message: '有效期须晚于当前时间且不超过 366 天', toastType: 'error' };
        case 'invalid_permissions':
            return { target: 'permissions', message: '所选权限无效或超出当前账号范围', toastType: 'error' };
        case 'invalid_scopes':
        case 'invalid_path':
            return { target: 'scopes', message: '目录范围无效，请检查来源及相对路径格式', toastType: 'error' };
        case 'source_not_found':
            return { target: 'scopes', message: '所选媒体来源不存在或已被移除', toastType: 'error', shouldRefreshSources: true };
        case 'invalid_pagination':
        case 'invalid_arguments':
            return { target: 'toast', message: '请求参数无效，请刷新后重试', toastType: 'error' };
        case 'authentication_required':
            return { target: 'banner', message: '登录状态已失效，请重新登录', toastType: 'warning' };
        case 'permission_denied':
        case 'origin_forbidden':
        case 'outside_scope':
            return { target: 'banner', message: '无权执行此操作，请确认当前账号权限', toastType: 'error' };
        case 'token_not_found':
            return { target: 'toast', message: '令牌不存在或已更新', toastType: 'warning', shouldRefreshList: true };
        case 'token_limit':
            return { target: 'form', message: '生效令牌已达上限（100 个），请先撤销不再使用的令牌', toastType: 'warning' };
        case 'rate_limited':
            return { target: 'toast', message: '操作过于频繁，请稍后再试', toastType: 'warning' };
        default:
            break;
    }

    if (status === 401 || kind === 'auth') {
        return { target: 'banner', message: '登录状态已失效，请重新登录', toastType: 'warning' };
    }
    if (status === 403 || kind === 'forbidden') {
        return { target: 'banner', message: '无权执行此操作，请确认当前账号权限', toastType: 'error' };
    }
    if (status === 429) {
        return { target: 'toast', message: '操作过于频繁，请稍后再试', toastType: 'warning' };
    }
    if (status === 409 || kind === 'limit') {
        return { target: 'form', message: '生效令牌已达上限（100 个），请先撤销不再使用的令牌', toastType: 'warning' };
    }
    if (kind === 'network') {
        return { target: 'banner', message: '网络连接失败，请检查网络后重试', toastType: 'error' };
    }
    if (kind === 'contract') {
        return { target: 'banner', message: '服务端响应格式异常，请稍后重试', toastType: 'error' };
    }
    if (kind === 'stale') {
        return { target: 'banner', message: '账号或服务状态已变更，请刷新后重试', toastType: 'warning' };
    }
    return { target: 'banner', message: '加载失败，请重试', toastType: 'error' };
}

export function formatLocalDate(iso: string): string {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return iso;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatLocalDateTime(iso: string, includeSeconds = false): string {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return iso;
    const pad = (n: number) => String(n).padStart(2, '0');
    const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return includeSeconds ? `${base}:${pad(d.getSeconds())}` : base;
}

export interface MappedSecretActionError {
    field: 'password' | 'secret' | 'form';
    message: string;
    shouldRefreshList?: boolean;
    canOfferBackfill?: boolean;
    isStale?: boolean;
    isAuthExpired?: boolean;
    isServiceUnavailable?: boolean;
}

export function mapSecretActionError(
    error: { kind: string; code: string; status: number } | null,
): MappedSecretActionError | null {
    if (!error) return null;
    const { kind, code, status } = error;

    if (kind === 'stale') {
        return { field: 'form', message: '', isStale: true };
    }

    switch (code) {
        case 'authentication_required':
            return { field: 'form', message: '登录状态已失效，请重新登录', isAuthExpired: true };
        case 'password_verification_failed':
            return { field: 'password', message: '当前账号密码验证失败，请重新输入' };
        case 'origin_forbidden':
            return { field: 'form', message: '当前请求来源不被允许，无法执行此操作' };
        case 'token_secret_mismatch':
            return { field: 'secret', message: '输入的令牌原文与当前令牌不匹配，请核对后重试' };
        case 'invalid_arguments':
            return { field: 'form', message: '输入参数无效，请检查密码或令牌原文格式' };
        case 'token_not_found':
            return { field: 'form', message: '该令牌不存在或已无权访问', shouldRefreshList: true };
        case 'token_inactive':
            return { field: 'form', message: '该令牌已过期或已撤销，无法复制或补录原文', shouldRefreshList: true };
        case 'token_secret_not_stored':
            return {
                field: 'form',
                message: '该旧令牌未保存原文，无法从摘要还原；若仍保留原令牌，可主动补录',
                shouldRefreshList: true,
                canOfferBackfill: true,
            };
        case 'token_secret_already_stored':
            return {
                field: 'form',
                message: '该令牌已存在密文记录，不可重复补录或覆盖',
                shouldRefreshList: true,
            };
        case 'token_key_unavailable':
            return {
                field: 'form',
                message: '服务端令牌加密密钥当前不可用，请稍后重试或联系管理员',
                isServiceUnavailable: true,
            };
        case 'token_secret_unavailable':
            return {
                field: 'form',
                message: '服务端暂时无法解密该令牌密文，请稍后重试或联系管理员',
                isServiceUnavailable: true,
            };
        case 'rate_limited':
        case 'http_429':
            return { field: 'form', message: '验证或补录操作过于频繁，请稍后再试' };
        default:
            break;
    }

    if (status === 401 || kind === 'auth') {
        return { field: 'form', message: '登录状态已失效，请重新登录', isAuthExpired: true };
    }
    if (status === 403 || kind === 'forbidden') {
        return { field: 'form', message: '无权执行此操作，请确认当前账号权限' };
    }
    if (status === 429) {
        return { field: 'form', message: '验证或补录操作过于频繁，请稍后再试' };
    }
    if (status === 404 || kind === 'not_found') {
        return { field: 'form', message: '该令牌不存在或已无权访问', shouldRefreshList: true };
    }
    if (status === 409 || kind === 'limit') {
        return { field: 'form', message: '当前令牌状态已变更，请刷新后重试', shouldRefreshList: true };
    }
    if (status === 503 || kind === 'server') {
        return {
            field: 'form',
            message: '服务端暂时不可用，请稍后重试或联系管理员',
            isServiceUnavailable: true,
        };
    }
    if (kind === 'network') {
        return { field: 'form', message: '网络连接失败，请检查网络后重试' };
    }
    if (kind === 'contract') {
        return { field: 'form', message: '服务端响应格式异常，请稍后重试' };
    }
    return { field: 'form', message: '操作失败，请稍后重试' };
}

export function selectElementContents(element?: HTMLElement | null): boolean {
    if (!element || typeof window === 'undefined' || typeof document === 'undefined') {
        return false;
    }
    try {
        const range = document.createRange();
        range.selectNodeContents(element);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        return true;
    } catch {
        return false;
    }
}

export async function copyTextWithFallback(text: string, fallbackElement?: HTMLElement | null): Promise<boolean> {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            // Fall through to manual selection fallback.
        }
    }
    selectElementContents(fallbackElement);
    return false;
}
