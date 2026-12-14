// Component-level Node checks with synthetic hooks; no browser or real API.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('./MobileSearch.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  reportDiagnostics: true,
});
assert.equal(compiled.diagnostics.length, 0);
const element = (type, props, ...children) => ({ type, props: { ...props, children } });
function render(history, { query = '', isOpen = true } = {}) {
  const searches = [], visibility = [], calls = { clear: 0, refresh: 0 };
  const exports = {};
  const react = { createElement: element, useState: () => [query, () => {}], useEffect() {}, useRef: () => ({ current: false }) };
  runInNewContext(compiled.outputText, { exports, require(name) {
    if (name === 'react') return react;
    if (name === 'lucide-react') return { Search: 'Search', Trash2: 'Trash2' };
    if (name.endsWith('useSearchHistory')) return { useSearchHistory(open) {
      visibility.push(open);
      return { list: [], status: 'ready', ...history, clear: () => { calls.clear++; return Promise.resolve(true); }, refresh: () => { calls.refresh++; return Promise.resolve(true); } };
    } };
    if (name.endsWith('useRankedSearch')) return { useRankedSearch: () => ({ suggestions: [], query() {} }) };
    if (name.endsWith('SearchSuggestionRows')) return { SearchSuggestionRows: 'Suggestions', useSuggestionSelection: () => ({ index: -1 }), suggestionKey() {} };
    throw new Error(`Unexpected dependency: ${name}`);
  } });
  const tree = exports.MobileSearch({ isOpen, onClose() {}, onSearch: q => searches.push(q) });
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(n => nodes(n));
    if (!node || typeof node !== 'object') return [];
    return [node, ...nodes(node.props?.children)];
  }
  const all = nodes(tree);
  const text = JSON.stringify(tree);
  return { tree, all, text, searches, visibility, calls, clear: all.find(n => n.props['aria-label'] === '清空搜索历史') };
}

test('server-confirmed history chips repeat the search and clear calls shared store', () => {
  const ui = render({ list: ['夜曲', '<script>'] });
  const chip = ui.all.find(n => n.type === 'button' && n.props.children[0] === '夜曲');
  chip.props.onClick();
  assert.deepEqual(ui.searches, ['夜曲']);
  assert.equal(ui.clear.props.disabled, false);
  ui.clear.props.onClick();
  assert.equal(ui.calls.clear, 1);
  assert.ok(ui.text.includes('<script>')); // plain React text, no HTML injection
  assert.ok(!source.includes('dangerouslySetInnerHTML'));
});
test('ready empty state and loading are distinct; empty/loading clear disabled', () => {
  const empty = render({});
  assert.ok(empty.text.includes('暂无搜索历史'));
  assert.equal(empty.clear.props.disabled, true);
  const loading = render({ status: 'loading', list: ['夜曲'] });
  assert.ok(loading.text.includes('正在同步搜索历史'));
  assert.ok(!loading.text.includes('暂无搜索历史'));
  assert.equal(loading.clear.props.disabled, true);
});
test('error retains confirmed chips, exposes retry, never claims empty success', () => {
  const ui = render({ status: 'error', error: '网络失败', list: ['夜曲'] });
  assert.ok(ui.text.includes('网络失败') && ui.text.includes('夜曲'));
  assert.ok(!ui.text.includes('暂无搜索历史'));
  ui.all.find(n => n.type === 'button' && n.props.children[0] === '重试同步').props.onClick();
  assert.equal(ui.calls.refresh, 1);
});
test('signed-out and closed panel follow shared hook contract', () => {
  const ui = render({ status: 'not_authenticated' });
  assert.ok(ui.text.includes('登录后同步搜索历史'));
  assert.equal(ui.clear.props.disabled, true);
  const closed = render({}, { isOpen: false });
  assert.equal(closed.tree, null);
  assert.deepEqual(closed.visibility, [false]);
  assert.deepEqual(ui.visibility, [true]);
});
test('typed query submits through existing navigation and discovery stays available', () => {
  const ui = render({}, { query: '夜曲' });
  let prevented = false;
  ui.all.find(n => n.type === 'form').props.onSubmit({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(ui.searches, ['夜曲']);
  const idle = render({});
  assert.ok(idle.text.includes('发现心情') && idle.text.includes('放松'));
  assert.ok(!source.includes('Lo-Fi Mix') && !source.includes('localStorage'));
});
