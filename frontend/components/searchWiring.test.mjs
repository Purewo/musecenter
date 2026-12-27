import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
const target=process.env.SEARCH_WIRING_BUNDLE;
await build({entryPoints:['components/SearchPagination.tsx'],outfile:target,bundle:true,platform:'node',format:'cjs',jsx:'automatic'});
const {SearchPagination}=createRequire(import.meta.url)(target);
const pages={songs:{page:2,pageSize:2,total:7,totalPages:4,hasNextPage:true}};
let requested;
const tree=SearchPagination({pagination:pages,category:'songs',busy:false,onPage:p=>requested=p});
const [prev,label,next]=tree.props.children;
prev.props.onClick();assert.equal(requested,1);next.props.onClick();assert.equal(requested,3);
assert.deepEqual(label.props.children,[2,' / ',4,' · 共 ',7,' 项']);
assert.equal(SearchPagination({pagination:pages,category:'all',busy:false,onPage(){}}),null);
const busy=SearchPagination({pagination:pages,category:'songs',busy:true,onPage(){}});assert.ok(busy.props.children[0].props.disabled&&busy.props.children[2].props.disabled);
for(const f of ['components/SearchResults.tsx','components/mobile/MobileSearchResults.tsx']) {
 const s=await readFile(f,'utf8');assert.ok(s.includes("useRankedSearch('complete')")&&s.includes('ranked.query(query, page)')&&s.includes('onPage={setPage}')&&s.includes('useSearchResultsNavigation')&&s.includes('ranked.resultQuery === query')&&s.includes('useSearchResultsScroll'));
 assert.ok(!s.includes('apiClient.search(query)')&&!s.includes('.sort('));
}
for(const f of ['components/Header.tsx','components/mobile/MobileSearch.tsx']) {
 const s=await readFile(f,'utf8');assert.ok(s.includes('onCompositionStart=')&&s.includes('onCompositionEnd=')&&s.includes('suggestionKey('));
}
const keyboard=await readFile('components/SearchSuggestionRows.tsx','utf8');
assert.ok(keyboard.includes('nativeEvent.isComposing'));
const popup=await readFile('components/SearchPopup.tsx','utf8');assert.ok(!popup.includes('${query} Remix')&&popup.includes('ranked.error')&&popup.includes('ranked.suggestions'));
const report={passed:8,browser_started:false,checks:['pagination callbacks request actual previous/next page','total uses server metadata','overview delegates full category','busy disables navigation','desktop/mobile scoped page consumption and scroll restoration wiring','desktop/mobile IME lifecycle','no client sorting','suggest error has no fabricated fallback']};
await writeFile(process.env.SEARCH_WIRING_REPORT,JSON.stringify(report,null,2));console.log(JSON.stringify(report));
