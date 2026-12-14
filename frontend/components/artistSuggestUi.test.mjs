import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { Server } from 'node:net';
import fs from 'node:fs';
const listen=Server.prototype.listen;Server.prototype.listen=()=>{throw Error('listener forbidden')};
const loader=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,entries:[]}});
const checks=[];const check=(name,fn)=>{fn();checks.push({name,status:'passed'})};
try{
 const {SearchSuggestionRows,suggestionKey}=await loader.ssrLoadModule('/components/SearchSuggestionRows.tsx');
 const {suggestionTarget}=await loader.ssrLoadModule('/utils/searchSuggestions.ts');
 const items=[{key:'song:1',type:'song',label:'晨星',target:{kind:'search',q:'晨星'}},{key:'artist:晨星',type:'artist',label:'晨星',target:{kind:'artist',q:'晨星',artist:'晨星'}}];
 const selected=[];const select=item=>selected.push(suggestionTarget(item));
 check('same_label_song_artist_have_distinct_identity_type_and_mouse_target',()=>{
  const tree=SearchSuggestionRows({items,onSelect:select});const buttons=tree.props.children;
  assert.notEqual(buttons[0].key,buttons[1].key);buttons[0].props.onClick();buttons[1].props.onClick();
  assert.deepEqual(selected,[items[0].target,items[1].target]);
  const html=renderToStaticMarkup(React.createElement(SearchSuggestionRows,{items,onSelect:select}));
  assert.match(html,/歌曲：晨星/);assert.match(html,/歌手：晨星/);
 });
 const event=(key,extra={})=>({key,nativeEvent:{},preventDefault(){},...extra});let index=-1,submitted=0,closed=0;
 const key=e=>suggestionKey(e,items,index,i=>index=i,select,()=>submitted++,()=>closed++);
 check('keyboard_uses_same_full_target_enter_without_selection_submits_text',()=>{
  key(event('Enter'));assert.equal(submitted,1);key(event('ArrowDown'));assert.equal(index,0);key(event('ArrowDown'));assert.equal(index,1);key(event('Enter'));assert.deepEqual(selected.at(-1),items[1].target);key(event('Escape'));assert.equal(closed,1);
 });
 check('IME_and229_do_not_select_or_submit',()=>{const before=selected.length;key(event('Enter',{nativeEvent:{isComposing:true}}));key(event('Enter',{keyCode:229}));assert.equal(selected.length,before);assert.equal(submitted,1)});
 check('keyboard_wraps_and_empty_list_has_safe_fulltext_submit',()=>{key(event('ArrowDown'));assert.equal(index,0);key(event('ArrowUp'));assert.equal(index,1);suggestionKey(event('Enter'),[],-1,()=>assert.fail(),()=>assert.fail(),()=>submitted++,()=>{});assert.equal(submitted,2)});
 check('desktop_mobile_consume_same_structured_rows_and_key_handler',()=>{
  for(const p of ['Header.tsx','mobile/MobileSearch.tsx']){const s=fs.readFileSync('components/'+p,'utf8');assert.match(s,/suggestionKey\(/);assert.match(s,/ranked.selectSuggestion\(item\)/);assert.ok(!s.includes('keywords:string[]'))}
  const popup=fs.readFileSync('components/SearchPopup.tsx','utf8');assert.match(popup,/items=\{suggestions\}/);assert.match(popup,/onSelect=\{onSelectSuggestion\}/);
 });
 check('same_query_new_target_resets_page_and_category_both_layouts',()=>{
  for(const p of ['SearchResults.tsx','mobile/MobileSearchResults.tsx']){const s=fs.readFileSync('components/'+p,'utf8');assert.match(s,/paging.target === ranked.target/);assert.match(s,/\[query, ranked.target\]/);assert.match(s,/ranked.query\(query, page\)/)}
 });
 const report={passed:checks.length,checks,browser_started:false,listener_started:false,scope:'Static React, direct event callbacks, production suggestionTarget and wiring audit; no DOM or backend request'};fs.writeFileSync(process.env.ARTIST_UI_REPORT,JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await loader.close();Server.prototype.listen=listen}
