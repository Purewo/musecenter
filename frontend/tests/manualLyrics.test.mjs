import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
const load = async entry => {
 const result = await build({absWorkingDir:process.cwd(),entryPoints:[entry],bundle:true,platform:'node',format:'cjs',write:false});
 const module={exports:{}}; new Function('module','exports',result.outputFiles[0].text)(module,module.exports); return module.exports;
};
const {createManualLyricsEditor} = await load('utils/manualLyricsEditor.ts');
const bundle = await build({absWorkingDir:process.cwd(),stdin:{contents:"export * from './utils/songLyricsReader'; export * from './utils/lyricsState'; export * from './utils/lyrics';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const module={exports:{}};new Function('module','exports',bundle.outputFiles[0].text)(module,module.exports);
const {createSongLyricsReader,lyricsState,readLyricsFile,validateLyricsText,parseLrc,activeLyricIndex}=module.exports;
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};};
const data=text=>({status:'found',lrcContent:text,source:'Manual'});
test('editor confirms, retains failure input, binds target; cancelled/session late saves stay closed',async()=>{
 let session=1,request=deferred(),calls=[];
 const editor=createManualLyricsEditor({canEdit:()=>true,session:()=>session,upload:(id,text)=>{calls.push([id,text]);return request.promise;}});
 editor.open({id:'1',title:'one'});editor.setText('original');assert.equal(await editor.save(false),false);assert.equal(calls.length,0);
 let saving=editor.save(true);request.reject(new Error('save failed'));assert.equal(await saving,false);assert.equal(editor.getSnapshot().text,'original');
 request=deferred();saving=editor.save(true);assert.deepEqual(calls.at(-1),['1','original']);editor.close();editor.open({id:'2'});request.resolve({});assert.equal(await saving,false);assert.equal(editor.getSnapshot().target.id,'2');
 editor.setText('two');request=deferred();saving=editor.save(true);session++;request.resolve({});assert.equal(await saving,false);assert.notEqual(editor.getSnapshot().phase,'saved');
});
test('reader ignores old search after save invalidation, preserves lyrics on refresh failure; cancelled track/session cannot publish',async()=>{
 let request=deferred();const reader=createSongLyricsReader('1',()=>request.promise);
 let reading=reader.refresh();request.resolve(data('[00:01.00]old'));await reading;
 request=deferred();reading=reader.refresh();lyricsState.invalidate('1');request.resolve(data('stale'));await reading;assert.equal(reader.getSnapshot().lines[0].text,'old');
 request=deferred();reading=reader.refresh();request.resolve({...data('plain\ntext'),format:'text'});await reading;assert.equal(reader.getSnapshot().plainText,'plain\ntext');assert.equal(reader.getSnapshot().lines.length,0);
 request=deferred();reading=reader.refresh();request.reject(new Error('offline'));await reading;assert.equal(reader.getSnapshot().plainText,'plain\ntext');
 request=deferred();reading=reader.refresh();reader.cancel();request.resolve(data('other track'));await reading;assert.equal(reader.getSnapshot().plainText,'plain\ntext');
 request=deferred();reading=reader.refresh();lyricsState.reset();request.resolve(data('other session'));await reading;assert.equal(reader.getSnapshot().plainText,'plain\ntext');
});
test('UTF-8 file/text validation and existing multi-tag seek parser',async()=>{
 validateLyricsText('x'.repeat(512000));assert.throws(()=>validateLyricsText('x'.repeat(512001)));assert.throws(()=>validateLyricsText(' '));assert.throws(()=>validateLyricsText('\ud800'));
 assert.equal(await readLyricsFile(new File(['hello'],'song.TXT')),'hello');await assert.rejects(()=>readLyricsFile(new File([new Uint8Array([255])],'song.lrc')));await assert.rejects(()=>readLyricsFile(new File(['ok'],'song.exe')));
 const lines=parseLrc('[00:03.00][00:01.00]a\n[00:02.00]b');assert.deepEqual(lines.map(x=>x.time),[1,2,3]);assert.equal(activeLyricIndex(lines,2,0),1);assert.equal(activeLyricIndex(lines,1,0),0);
});
test('API success invalidates only target; old rejected promise cannot evict replacement cache; session isolates uploads',async()=>{
 let token='test-token';globalThis.localStorage={getItem:()=>token,setItem:(k,v)=>{token=v},removeItem:()=>{token=null}};
 globalThis.window={dispatchEvent(){},addEventListener(){}}; globalThis.CustomEvent=class {};
 const {apiClient,setAuthToken}=await load('utils/apiClient.ts');
 let requests=[];globalThis.fetch=(url,options)=>{const d=deferred();requests.push({url,options,...d});return d.promise;};
 const old=apiClient.getLyrics('1');const other=apiClient.getLyrics('2');
 const saved=apiClient.uploadSongLyrics('1','new');requests[2].resolve(new Response(JSON.stringify({code:20000,data:{lyricsSource:'manual',lyricsId:'x'}})));await saved;
 const fresh=apiClient.getLyrics('1');assert.notEqual(fresh,old);assert.equal(apiClient.getLyrics('2'),other);
 requests[0].reject(new Error('old'));await assert.rejects(old);assert.equal(apiClient.getLyrics('1'),fresh);
 requests[3].resolve(new Response(JSON.stringify({code:20000,data:data('new')})));await fresh;
 const failed=apiClient.uploadSongLyrics('1','bad');requests[4].resolve(new Response(JSON.stringify({code:50000,message:'failed'}),{status:500}));await assert.rejects(failed);assert.equal(apiClient.getLyrics('1'),fresh);
 requests[1].resolve(new Response(JSON.stringify({code:20000,data:data('other')})));await other;
 const lateSave=apiClient.uploadSongLyrics('1','late');setAuthToken('new-session');
 const newSession=apiClient.getLyrics('1');assert.notEqual(newSession,fresh);
 requests[5].resolve(new Response(JSON.stringify({code:20000,data:{lyricsSource:'manual',lyricsId:'late'}})));await assert.rejects(lateSave,/stale response/);
 assert.equal(apiClient.getLyrics('1'),newSession);
 requests[6].resolve(new Response(JSON.stringify({code:20000,data:data('new session')})));await newSession;
 delete globalThis.window;
});
test('changed hooks/context/App syntax transpiles; no browser or complete build',()=>{
 for(const file of ['App.tsx','contexts/ManualLyricsContext.tsx','hooks/useSongLyrics.ts']){
 const result=ts.transpileModule(readFileSync(file,'utf8'),{fileName:file,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});
 assert.deepEqual((result.diagnostics||[]).filter(x=>x.category===ts.DiagnosticCategory.Error),[]);
 }
});
