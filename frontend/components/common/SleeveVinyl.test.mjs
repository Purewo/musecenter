import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
// Finite effect/timer harness, no DOM, browser or network. Execute actual component.
let stored=null,pending,previous,cleanup,serial=0;const timers=new Map();
const hooks={...React,useState:()=>[stored,x=>stored=x],useEffect:(fn,deps)=>{if(!previous||deps.some((x,i)=>x!==previous[i])){cleanup?.();pending=fn;previous=deps}}};
const source=fs.readFileSync('components/common/SleeveVinyl.tsx','utf8');
const js=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const exports={};vm.runInNewContext(js,{exports,require:name=>name==='react'?{...hooks,default:hooks}:{VinylDisc:'disc-fixture'},setTimeout:fn=>{timers.set(++serial,fn);return serial},clearTimeout:id=>timers.delete(id)});
const render=props=>exports.SleeveVinyl(props);const effect=()=>{if(pending){cleanup=pending();pending=null}};const props={trackKey:'a',coverUrl:'blob:synthetic',alt:'Fixture',isPlaying:true,isBuffering:false};
let tree=render(props);let html=renderToStaticMarkup(tree);assert.match(html,/<img[^>]*src="blob:synthetic"/);assert.match(html,/data-record-active="false"/);effect();assert.equal(timers.size,1);
for(const [id,fn] of timers){timers.delete(id);fn()}tree=render(props);assert.equal(tree.props['data-record-active'],true);
tree=render({...props,isPlaying:false});assert.equal(tree.props['data-record-active'],false);
tree=render({...props,isBuffering:true});effect();assert.equal(tree.props['data-record-active'],false);assert.equal(timers.size,0);
tree=render({...props,trackKey:'b'});effect();assert.equal(tree.props['data-record-active'],false);assert.equal(timers.size,1);cleanup();assert.equal(timers.size,0);
const failed=()=>{};stored=null;tree=render({...props,coverUrl:null,onCoverError:failed});html=renderToStaticMarkup(tree);assert.ok(!html.includes('<img'));assert.match(html,/radial-gradient/);assert.match(html,/motion-reduce:transition-none/);
console.log(JSON.stringify({passed:3,checks:['artwork_immediate_entrance_delayed_only','play_pause_buffer_track_cleanup','empty_art_and_original_mask_reduce_motion'],browser_started:false,timers_remaining:timers.size}));
