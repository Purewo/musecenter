import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
const root = process.argv[2];
const { Client } = await import(pathToFileURL(path.join(root, 'dist/esm/client/index.js')));
const { StreamableHTTPClientTransport } = await import(pathToFileURL(path.join(root, 'dist/esm/client/streamableHttp.js')));
const frontend = new URL('../../../frontend/', import.meta.url);
const {createServer} = await import(new URL('node_modules/vite/dist/node/index.js', frontend));
process.env.MUSECENTER_BACKEND_URL = 'http://127.0.0.1:18761';
const vite = await createServer({root:frontend.pathname.replace(/^\/([A-Z]:)/i,'$1'),configFile:new URL('vite.config.ts',frontend).pathname.replace(/^\/([A-Z]:)/i,'$1'),server:{host:'127.0.0.1',port:18762,strictPort:true}});
await vite.listen();
const base = 'http://127.0.0.1:18762';
const authorization = 'Bearer mcpa_upload-test-owner';
const client = new Client({name:'musecenter-isolated-integration',version:'1.0'});
try {
  await client.connect(new StreamableHTTPClientTransport(new URL(base+'/mcp'), {requestInit:{headers:{Authorization:authorization,Origin:base}}}));
  const managed = await fetch(base+'/api/mcp/tokens',{method:'POST',headers:{Authorization:'Bearer '+process.env.MCP_TEST_JWT,Origin:base,'Content-Type':'application/json'},body:JSON.stringify({name:'proxy-test',expires_at:new Date(Date.now()+3600000).toISOString()})});
  assert.equal(managed.status,200);
  assert.equal(client.getServerVersion().name, 'MuseCenter');
  const tools = (await client.listTools()).tools.map(t=>t.name);
  assert(tools.includes('music_upload_prepare'));
  assert(!tools.includes('metadata_edit'));
  const call = async(name,args) => {
    const response = await client.callTool({name,arguments:args});
    assert(!response.isError, JSON.stringify(response));
    return JSON.parse(response.content[0].text);
  };
  const data = Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00synthetic');
  const files = ['sdk-a.mp3','sdk-b.mp3'].map(name=>({name,size:data.length,sha256:createHash('sha256').update(data).digest('hex')}));
  const args = {source_id:'mock',target_path:'/incoming'};
  const session = await call('music_upload_prepare',{...args,files});
  for (let index=0;index<2;index++) {
    const url = new URL(session.files[index].upload_url,base);
    assert.equal(url.origin,base);
    const response = await fetch(url,{method:'PUT',headers:{Authorization:authorization,'Content-Type':'application/octet-stream'},body:data});
    assert.equal(response.status,200);
    if(index===0) {
      const partial=await call('music_upload_commit',{...args,session_id:session.session_id});
      assert.equal(partial.state,'partial');
    }
  }
  assert.equal((await call('music_upload_commit',{...args,session_id:session.session_id})).state,'completed');
  assert.equal((await call('music_upload_commit',{...args,session_id:session.session_id})).replayed,true);
  assert.equal((await fetch(base+'/api/health')).status,200);
  console.log('SDK integration passed: initialize, discover, scoped denial, batch PUT, partial resume, commit replay, health');
} finally { await client.close(); await vite.close(); }
