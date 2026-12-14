import React from 'react';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MetadataCoverEditor, type MetadataCoverEditorProps } from './MetadataCoverEditor';

const initial: MetadataCoverEditorProps = {
    coverUrl: '/api/library/covers/existing?revision=2',
    canRestore: true,
    busy: false,
    onUpload: () => { assert.fail('render must not upload'); },
    onRestore: () => { assert.fail('render must not restore'); },
    onClear: () => { assert.fail('render must not clear'); },
};

const render = (props: Partial<MetadataCoverEditorProps> = {}) =>
    renderToStaticMarkup(<MetadataCoverEditor {...initial} {...props} />);
const buttons = (html: string) => [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map(match => match[0]);
const button = (html: string, name: string) => {
    const found = buttons(html).find(markup => markup.includes(name));
    assert.ok(found, `button ${name} exists`);
    return found;
};
const isDisabled = (markup: string) => /\sdisabled(?:=|\s|>)/.test(markup);

test('renders the supplied existing cover immediately without issuing callbacks', () => {
    const html = render();
    assert.match(html, /<img[^>]*src="\/api\/library\/covers\/existing\?revision=2"/);
    assert.match(html, /alt="歌曲海报"/);
    assert.doesNotMatch(html, /暂无海报/);
    assert.equal(isDisabled(button(html, '还原海报')), false);
    assert.equal(isDisabled(button(html, '清除')), false);
});

test('empty cover is explicit and clear is disabled without disabling upload', () => {
    const html = render({ coverUrl: null, canRestore: false });
    assert.match(html, /aria-label="暂无海报"/);
    assert.doesNotMatch(html, /<img\b/);
    assert.equal(isDisabled(button(html, '清除')), true);
    assert.equal(isDisabled(button(html, '还原海报')), true);
    assert.equal(isDisabled(button(html, '上传图片')), false);
});

test('canRestore remains authoritative even when the current cover is cleared', () => {
    const html = render({ coverUrl: null, canRestore: true });
    assert.equal(isDisabled(button(html, '还原海报')), false);
    assert.equal(isDisabled(button(html, '清除')), true);
});

test('a current cover never creates a restore baseline inside the component', () => {
    const html = render({ canRestore: false });
    assert.equal(isDisabled(button(html, '还原海报')), true);
    assert.equal(isDisabled(button(html, '清除')), false);
});

test('busy preserves the current image while disabling every action and the file input', () => {
    const html = render({ busy: true });
    assert.match(html, /aria-busy="true"/);
    assert.match(html, /<img\b/);
    assert.match(html, /处理中/);
    assert.ok(buttons(html).every(isDisabled));
    assert.match(html, /<input[^>]*disabled=""/);
});

test('disabled is independent of busy and never hides a valid image', () => {
    const html = render({ disabled: true });
    assert.match(html, /aria-busy="false"/);
    assert.match(html, /<img\b/);
    assert.ok(buttons(html).every(isDisabled));
});

test('all actions are non-submit controls safe to mount in an existing form', () => {
    const html = render();
    assert.equal(buttons(html).length, 3);
    assert.ok(buttons(html).every(markup => /type="button"/.test(markup)));
    assert.doesNotMatch(html, /<form\b|<p\b/);
    assert.match(html, /aria-label="选择歌曲海报图片"/);
});

test('blank input uses the empty visual and local draft URLs are passed through unchanged', () => {
    assert.doesNotMatch(render({ coverUrl: '  ' }), /<img\b/);
    assert.match(render({ coverUrl: 'blob:isolated-draft' }), /src="blob:isolated-draft"/);
});
