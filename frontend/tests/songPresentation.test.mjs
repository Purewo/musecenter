import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const root = new URL('../', import.meta.url);
function compile(file) {
  const result = ts.transpileModule(fs.readFileSync(new URL(file, root), 'utf8'), {
    fileName: file, reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }
  });
  assert.equal(result.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0, file);
  return result.outputText;
}
const module = { exports: {} };
vm.runInNewContext(compile('utils/songPresentation.ts'), { module, exports: module.exports });
const { songPresentation: present, metadataText, filenameTitle } = module.exports;
test('missing and complete sentinels are absent, including legacy typo and case', () => {
  for (const field of ['artist', 'album']) {
    for (const value of [null, undefined, '', '  ', `Unknown ${field}`, ` UNKOWN ${field.toUpperCase()} `]) {
      assert.equal(metadataText(value, field), '');
    }
  }
});
test('real names containing Unknown and wrong-field sentinels remain', () => {
  for (const value of ['Unknown Mortal Orchestra', 'The Unknown Album', 'Unknown Artist Live', 'unkown band']) {
    assert.equal(metadataText(value, 'artist'), value);
  }
  assert.equal(metadataText('Unknown Album', 'artist'), 'Unknown Album');
});
test('subtitle contains separators only between actual values', () => {
  assert.equal(present({ artist: 'Unknown Artist', album: 'Unknown Album' }).subtitle, '');
  assert.equal(present({ artist: 'Alice', album: 'Unknown Album' }).subtitle, 'Alice');
  assert.equal(present({ artist: null, album: 'Record' }).subtitle, 'Record');
  assert.equal(present({ artist: 'Alice', album: 'Record' }).subtitle, 'Alice · Record');
});
test('only actual filename fallback removes one supported suffix', () => {
  for (const filename of ['track.FLAC', 'track.mp3', 'track.m4a', 'track.wav']) {
    assert.equal(present({ title: '' }, filename).title, 'track');
  }
  assert.equal(filenameTitle('a.b - c.flac.mp3'), 'a.b - c.flac');
  for (const filename of ['.flac', 'track', 'track.ogg', 'track.']) assert.equal(filenameTitle(filename), filename);
});
test('stored titles are preserved even if equal to filename and metadata is missing', () => {
  const raw = Object.freeze({ title: 'Actual title.flac', artist: 'Unknown Artist', album: 'Unknown Album' });
  assert.equal(present(raw, raw.title).title, raw.title);
  assert.equal(present(raw).title, raw.title);
  assert.equal(raw.artist, 'Unknown Artist');
  assert.equal(present({ title: 'A.B.' }).title, 'A.B.');
});
test('changed shared rows transpile and omit empty subtitles rather than adding placeholders', () => {
  for (const file of ['components/SongList.tsx', 'components/cloud/CloudFileBrowser.tsx']) compile(file);
  const list = fs.readFileSync(new URL('components/SongList.tsx', root), 'utf8');
  const cloud = fs.readFileSync(new URL('components/cloud/CloudFileBrowser.tsx', root), 'utf8');
  assert.ok(list.includes('{display.artist && <span'));
  assert.ok(cloud.includes('!isFolder && artist &&'));
  assert.ok(list.includes('{display.album}'));
  assert.ok(cloud.includes("const albumDisplay = isFolder ? '' : display.album"));
});
