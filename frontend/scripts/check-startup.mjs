import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { writeFile, readFile } from 'node:fs/promises';
import { createServer, resolveConfig } from 'vite';

// Only a module-loader instance; actual listening startup uses product Preview.
const loader = await createServer({
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: 'custom',
});
const checks = [];
const responses = [];
const storage = new Map();
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
};
const events = [];
globalThis.window = { dispatchEvent: event => { events.push(event.type); return true; } };
let backend;
let lines;
const check = (name, fn) => Promise.resolve().then(fn).then(() => checks.push({ name, status: 'passed' }));
try {
  const config = await resolveConfig({}, 'serve');
  assert.equal(config.server.proxy['/api'].target, process.env.MUSECENTER_BACKEND_URL || 'http://127.0.0.1:5003');
  assert.equal(config.server.proxy['/api'].changeOrigin, true);
  assert.equal(config.server.proxy['/api'].rewrite, undefined);
  assert.equal(config.preview.proxy['/api'].target, config.server.proxy['/api'].target);
  checks.push({ name: 'dev_and_preview_proxy_preserve_api_path', status: 'passed' });
  const { apiClient, TOKEN_KEY, getBackendBaseUrl } = await loader.ssrLoadModule('/utils/apiClient.ts');
  assert.equal(getBackendBaseUrl(), '/api');
  globalThis.fetch = async () => new Response('<!doctype html>', { status: 200 });
  await check('reject_spa_html_instead_of_silent_api_success', () => assert.rejects(apiClient.getMe(), /not JSON/));
  const webdav = await loader.ssrLoadModule('/utils/webdav.ts');
  await check('fresh_browser_has_no_legacy_storage_or_credentials', () => {
    assert.deepEqual(webdav.getConfig(), { baseUrl: '', username: '', password: '' });
    return assert.rejects(webdav.fetchWebDavSongs(), /NOT_CONFIGURED/);
  });

  assert.ok(process.env.MUSECENTER_CHECK_PYTHON, 'Use the exact managed Python executable');
  backend = spawn(process.env.MUSECENTER_CHECK_PYTHON, ['scripts/backend_contract_bridge.py'], {
    env: { ...process.env, ...JSON.parse(process.env.MUSECENTER_CHECK_PYTHON_ENV || '{}') },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let diagnostic = '';
  backend.stderr.on('data', data => { diagnostic = (diagnostic + data).slice(-6000); });
  const backendExit = once(backend, 'close');
  lines = createInterface({ input: backend.stdout })[Symbol.asyncIterator]();
  const request = async (path, options = {}) => {
    backend.stdin.write(JSON.stringify({ path, method: options.method, headers: options.headers, body: options.body }) + '\n');
    let timeout;
    const reply = await Promise.race([
      lines.next(),
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('WSGI response timeout')), 20000); }),
    ]).finally(() => clearTimeout(timeout));
    assert.equal(reply.done, false, 'WSGI bridge exited: ' + diagnostic);
    const response = JSON.parse(reply.value);
    const body = response.body ? JSON.parse(response.body) : {};
    responses.push({ method: options.method || 'GET', path, status: response.status, code: body.code ?? null });
    return response;
  };
  globalThis.fetch = async (path, options) => {
    assert.match(path, /^\/api\//, 'Only project API requests permitted');
    const response = await request(path, options);
    return new Response(response.body, { status: response.status, headers: response.headers });
  };
  await check('health_empty_library_and_storage', async () => {
    const health = await fetch('/api/health');
    assert.equal((await health.json()).data.status, 'online');
    assert.deepEqual((await apiClient.getLibrarySongs()).list, []);
    assert.deepEqual(await apiClient.getStorageSources(), []);
    assert.equal((await apiClient.getScanStatus()).isScanning, false);
    await apiClient.getHomeStats();
    await apiClient.getPlaylists();
  });
  await check('anonymous_me_rejected_and_expiry_event', async () => {
    await assert.rejects(apiClient.getMe(), /登录/);
    assert.ok(events.includes('auth:expired'));
  });
  const password = 'frontend-check-' + crypto.randomUUID();
  const username = 'front-' + crypto.randomUUID().slice(0, 8);
  let registered;
  await check('register_existing_contract_and_bearer_me', async () => {
    registered = await apiClient.register(username, password, 'Frontend check');
    assert.equal(registered.user.role, 'user');
    assert.ok(registered.token);
    localStorage.setItem(TOKEN_KEY, registered.token);
    assert.equal((await apiClient.getMe()).user.id, registered.user.id);
    assert.deepEqual((await apiClient.getFavorites()).list, []);
  });
  await check('wrong_password_preserves_current_token', async () => {
    await assert.rejects(apiClient.login(username, password + '-wrong'));
    assert.equal(localStorage.getItem(TOKEN_KEY), registered.token);
  });
  await check('ordinary_user_scan_forbidden_without_scan', async () => {
    await assert.rejects(apiClient.scanLibrary(), /权限/);
    assert.ok(events.includes('auth:forbidden'));
    assert.equal(localStorage.getItem(TOKEN_KEY), registered.token);
  });
  await check('password_change_matches_camel_case_backend_fields', async () => {
    await apiClient.changePassword(password, password + '-new');
    await assert.rejects(apiClient.login(username, password));
    const login = await apiClient.login(username, password + '-new');
    assert.equal(login.user.id, registered.user.id);
    localStorage.setItem(TOKEN_KEY, login.token);
  });
  await check('explicit_origin_bearer_preflight', async () => {
    const response = await request('/api/auth/me', { method: 'OPTIONS', headers: {
      Origin: 'https://frontend.example.test',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'Authorization, Content-Type',
    } });
    assert.equal(response.status, 200);
    assert.equal(response.headers['Access-Control-Allow-Origin'], 'https://frontend.example.test');
    assert.match(response.headers['Access-Control-Allow-Headers'], /Authorization/);
  });
  await check('invalid_token_cleared_and_logout_discards_token', async () => {
    localStorage.setItem(TOKEN_KEY, 'invalid-check-token');
    await assert.rejects(apiClient.getMe(), /登录/);
    assert.equal(localStorage.getItem(TOKEN_KEY), null);
    localStorage.setItem(TOKEN_KEY, registered.token);
    await apiClient.logout();
    assert.equal(localStorage.getItem(TOKEN_KEY), null);
  });
  backend.stdin.end();
  const [exitCode] = await backendExit;
  assert.equal(exitCode, 0, diagnostic);
  const lock = JSON.parse(await readFile('package-lock.json', 'utf8'));
  const versions = Object.fromEntries(['vite', 'typescript', 'react', 'react-dom', '@vitejs/plugin-react'].map(name => [name, lock.packages['node_modules/' + name].version]));
  const evidence = {
    node: process.version, versions, checks, responses,
    transport: 'frontend_apiClient_to_in_process_flask_wsgi_over_stdio_no_http_listener',
    vite_listener_started_by_this_check: false, browser_verified: false,
    empty_storage_and_media: true, real_scan_triggered: false, private_config_loaded: false,
    network_connect_and_dns_forbidden: true, credentials_and_tokens_recorded: false,
  };
  await writeFile('startup-contract-evidence.json', JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify({ checks: checks.length, responses: responses.length, status: 'passed', versions }));
} finally {
  if (backend && backend.exitCode === null) backend.kill();
  await loader.close();
}
