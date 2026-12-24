import assert from 'node:assert/strict';
import {pathToFileURL, fileURLToPath} from 'node:url';
import path from 'node:path';
const frontend = new URL('../../../frontend/', import.meta.url);
const {createServer} = await import(new URL('node_modules/vite/dist/node/index.js',frontend));
process.env.MUSECENTER_BACKEND_URL='http://127.0.0.1:18763';
const vite = await createServer({root:fileURLToPath(frontend),
  configFile:fileURLToPath(new URL('vite.config.ts',frontend)),
  server:{host:'127.0.0.1',port:18764,strictPort:true}});
const base='http://127.0.0.1:18764';
const values=new Map();
globalThis.localStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
globalThis.window=new EventTarget();
const originalFetch=globalThis.fetch;
globalThis.fetch=(url,options={})=>{
  const headers=new Headers(options.headers);
  headers.set('Origin',base);
  return originalFetch(url,{...options,headers});
};
let sdk;
try {
  await vite.listen();
  const api=await vite.ssrLoadModule('/utils/apiClient.ts');
  api.setBackendBaseUrl(base+'/api');
  api.setAuthToken(process.env.MCP_TEST_JWT);
  const {mcpClient}=await vite.ssrLoadModule('/utils/mcpClient.ts');
  const ui=await vite.ssrLoadModule('/components/mcp/mcpUiModel.ts');
  // Resolve the same explicit selection used by both UI layouts.
  const now=Date.now();
  const resolved=ui.resolveCreateTokenExpiry('permanent','',now);
  assert.equal(resolved.valid,true);
  const expiry=resolved.expiresAt;
  assert.equal(expiry,null);
  const input={name:'synthetic-permanent',expires_at:expiry,permissions:['library.read'],scopes:[]};
  const created=await mcpClient.create(input);
  assert.equal(created.token.expires_at,null);
  assert.equal(ui.formatTokenExpiryValue(created.token.expires_at),'永久有效');
  const list=await mcpClient.tokens();
  assert.equal(list.find(t=>t.id===created.token.id).expires_at,null);
  const root=process.argv[2];
  const {Client}=await import(pathToFileURL(path.join(root,'dist/esm/client/index.js')));
  const {StreamableHTTPClientTransport}=await import(pathToFileURL(path.join(root,'dist/esm/client/streamableHttp.js')));
  sdk=new Client({name:'synthetic-expiry',version:'1'});
  await sdk.connect(new StreamableHTTPClientTransport(new URL(base+'/mcp'),{
    requestInit:{headers:{Authorization:'Bearer '+created.secret,Origin:base}}}));
  await sdk.ping();
  const revoked=await mcpClient.revoke(created.token.id);
  assert.equal(revoked.expires_at,null);
  assert(revoked.revoked_at);
  await assert.rejects(()=>sdk.ping());
  const finite=new Date(now+30*86400000).toISOString();
  const dated=await mcpClient.create({...input,name:'synthetic-finite',expires_at:finite});
  assert.equal(Date.parse(dated.token.expires_at),Date.parse(finite));
  const rows=await mcpClient.tokens();
  assert.equal(Date.parse(rows.find(t=>t.id===dated.token.id).expires_at),Date.parse(finite));
  assert.equal((await fetch(base+'/api/health')).status,200);
  console.log('Expiry roundtrip passed: UI selection, shared client null/finite, same-origin proxy, SDK authentication, revoke, health');
} finally {
  if(sdk) await sdk.close();
  await vite.close();
  globalThis.fetch=originalFetch;
}
