import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Server } from 'node:net';
import { createServer } from 'vite';

// Pure React markup, callback and action tests; no DOM/browser or HTTP listener.
const originalListen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('listener forbidden'); };
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const checks = [];
const check = async (name, run) => { await run(); checks.push({ name, status: 'passed' }); };
try {
    const { MetadataEditorDialog } = await loader.ssrLoadModule('/components/metadata/MetadataEditorDialog.tsx');
    const { MetadataCoverEditor } = await loader.ssrLoadModule('/components/metadata/MetadataCoverEditor.tsx');
    const { createMetadataDialogActions } = await loader.ssrLoadModule('/components/metadata/metadataDialogActions.ts');
    const calls = [], coverProps = { coverUrl: 'blob:fixture-draft', canRestore: true, busy: false, onUpload: file => calls.push(file), onRestore: () => calls.push('restore'), onClear: () => calls.push('clear') };
    const editor = { busy: false, saved: { cover: { version: 1 } }, phase: 'ready', form: { title: '真实标题', artist: '真实艺术家', album: '真实专辑', genre: 'Pop', year: '2024', trackNumber: '0' }, coverProps, isLoading: false, isSaving: false, canSave: true, session: { status: 'ready' }, error: null, needsReload: false, setField: (name, value) => calls.push([name, value]), reload: () => calls.push('reload') };
    const props = { editor, formId: 'fixture-editor', dialogRef: { current: null }, closeRef: { current: null }, onClose: () => calls.push('close'), onSubmit: async () => calls.push('submit') };
    const nodes = node => node && typeof node === 'object' && node.props ? [node, ...React.Children.toArray(node.props.children).flatMap(nodes)] : [];
    const render = p => renderToStaticMarkup(React.createElement(MetadataEditorDialog, p));
    await check('all_six_controlled_fields_and_one_form_submission_are_preserved', () => {
        const tree = nodes(MetadataEditorDialog(props));
        const fields = tree.filter(n => n.type === 'input');
        assert.deepEqual(fields.map(n => n.props.name), ['title', 'artist', 'album', 'genre', 'year', 'trackNumber']);
        assert.equal(fields.at(-1).props.value, '0');
        fields[0].props.onChange({ target: { value: 'Changed' } });
        assert.deepEqual(calls.pop(), ['title', 'Changed']);
        const form = tree.find(n => n.type === 'form');
        assert.equal(form.props.id, props.formId);
        assert.equal(tree.find(n => n.props.type === 'submit').props.form, props.formId);
        assert.match(render(props), /真实标题/);
    });
    await check('cover_props_are_exact_parent_adapter_values_and_callbacks', () => {
        const cover = nodes(MetadataEditorDialog(props)).find(n => n.type === MetadataCoverEditor);
        for (const [key, value] of Object.entries(coverProps)) assert.equal(cover.props[key], value);
        assert.equal(cover.props.disabled, false);
        const loading = nodes(MetadataEditorDialog({ ...props, editor: { ...editor, saved: null, busy: true, phase: 'loading', isLoading: true, canSave: false } }));
        assert.equal(loading.find(n => n.type === MetadataCoverEditor).props.disabled, true);
        assert.equal(loading.find(n => n.type === MetadataCoverEditor).props.coverUrl, coverProps.coverUrl);
        assert.ok(loading.filter(n => n.type === 'input').every(n => n.props.disabled));
    });
    await check('explicit_clear_keeps_placeholder_and_restore_ability', () => {
        const html = render({ ...props, editor: { ...editor, coverProps: { ...coverProps, coverUrl: null } } });
        assert.match(html, /暂无海报/); assert.ok(!html.includes('blob:fixture-draft'));
        assert.match(html, /aria-label="还原海报"/);
        assert.ok(!/原始内嵌|首次成功上传|点击上传|功能介绍/.test(html));
    });
    await check('saving_disables_all_close_routes_and_save_until_controller_allows', () => {
        const tree = nodes(MetadataEditorDialog({ ...props, editor: { ...editor, busy: true, isSaving: true, canSave: false } }));
        assert.ok(tree.filter(n => n.type === 'button').every(n => n.props.disabled));
        let closed = 0;
        const action = createMetadataDialogActions({ canSave: () => false, save: async () => assert.fail(), cancel: () => false }, () => closed++, () => assert.fail());
        action.close(); assert.equal(closed, 0);
    });
    await check('footer_is_outside_scroll_form_and_all_other_buttons_are_non_submit', () => {
        const tree = nodes(MetadataEditorDialog(props));
        const form = tree.find(n => n.type === 'form'), footer = tree.find(n => n.type === 'footer');
        assert.ok(!nodes(form).includes(footer));
        assert.match(form.props.className, /overflow-y-auto/); assert.match(footer.props.className, /shrink-0/);
        assert.equal(tree.filter(n => n.type === 'button' && n.props.type === 'submit').length, 1);
        assert.ok(tree.filter(n => n.type === 'button' && n.props.type !== 'submit').every(n => n.props.type === 'button'));
    });
    await check('failure_and_conflict_show_short_status_and_preserve_draft_for_reload', () => {
        const p = { ...props, editor: { ...editor, error: { message: '版本已更新' }, needsReload: true, canSave: false } };
        const html = render(p);
        assert.match(html, /版本已更新/); assert.match(html, /重新加载/); assert.match(html, /真实标题/);
        const retry = nodes(MetadataEditorDialog(p)).find(n => n.type === 'button' && n.props.children?.includes?.('重新加载'));
        assert.ok(retry); retry.props.onClick(); assert.equal(calls.pop(), 'reload');
    });
    await check('save_failure_never_reports_success_or_closes_and_success_does', async () => {
        const events = [];
        const failure = createMetadataDialogActions({ canSave: () => true, save: async () => null, cancel: () => { events.push('cancel'); return true; } }, () => events.push('close'), () => events.push('success'));
        await failure.submit(); assert.deepEqual(events, []);
        const success = createMetadataDialogActions({ canSave: () => true, save: async () => ({}), cancel: () => { events.push('cancel'); return true; } }, () => events.push('close'), () => events.push('success'));
        await success.submit(); assert.deepEqual(events, ['success', 'cancel', 'close']);
    });
    await check('duplicate_submit_is_one_save_and_cancel_never_saves', async () => {
        let resolve, writes = 0, closes = 0;
        const pending = new Promise(done => { resolve = done; });
        const actions = createMetadataDialogActions({ canSave: () => true, save: () => { writes++; return pending; }, cancel: () => true }, () => closes++, () => {});
        const first = actions.submit(), second = actions.submit();
        assert.equal(writes, 1); resolve(null); await Promise.all([first, second]);
        actions.close(); assert.equal(writes, 1); assert.equal(closes, 1);
    });
    await check('escape_and_backdrop_use_the_same_cancellation_path', () => {
        calls.length = 0;
        const tree = nodes(MetadataEditorDialog(props));
        tree.find(n => n.props.role === 'dialog').props.onKeyDown({ key: 'Escape', stopPropagation() {} });
        tree.find(n => n.props['aria-hidden'] === 'true' && n.props.onClick).props.onClick();
        assert.deepEqual(calls, ['close', 'close']);
    });
    await check('source_audit_shared_hook_only_generation_keys_and_explicit_null_covers', async () => {
        const modal = await readFile('components/MetadataEditModal.tsx', 'utf8');
        assert.match(modal, /useSongMetadataEditor\(song\)/);
        assert.ok(!/updateSongMetadata|uploadSongCover|deleteSongCover|song-metadata-updated|apiClient/.test(modal));
        const app = await readFile('App.tsx', 'utf8');
        assert.equal((app.match(/<MetadataEditModal key=\{profileData.session.generation/g) || []).length, 2);
        assert.ok(!app.includes('s.trackNumber = idx + 1'));
        assert.match(app, /data.info.coverUrl === undefined/);
        const detail = await readFile('components/SongInfoModal.tsx', 'utf8');
        assert.match(detail, /details\?\.coverUrl === undefined/); assert.ok(!detail.includes('?v=${coverVersion}'));
        const search = await readFile('components/SearchResults.tsx', 'utf8');
        assert.match(search, /useSongMetadataUpdates/); assert.match(search, /sequence !== request.current/);
    });
    const evidence = { passed: checks.length, checks, browser_started: false, listener_started: false, scope: 'Static React output, pure dialog callbacks/action locks, and source-boundary audit; no DOM/visual/browser acceptance or HTTP' };
    if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(evidence, null, 2));
    console.log(JSON.stringify({ passed: checks.length, browser_started: false }));
} finally { await loader.close(); Server.prototype.listen = originalListen; }
