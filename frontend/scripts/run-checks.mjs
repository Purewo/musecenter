// Explicit, opt-in non-browser checks. This is an orchestrator, not a sandbox.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(fs.readFileSync(new URL('./checks-manifest.json', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
const value = flag => { const i = args.indexOf(flag); if (i < 0) return undefined; if (!args[i + 1] || args[i + 1].startsWith('--')) throw Error(`Missing ${flag} value`); return args[i + 1]; };
try {
  const flags = new Set(['--list', '--validate', '--run', '--module', '--report', '--allow-fixtures']);
  for (let i = 0; i < args.length; i++) {
    if (!flags.has(args[i])) throw Error(`Unknown argument ${args[i]}`);
    if (['--run', '--module', '--report'].includes(args[i])) i++;
  }
  const ids = new Set();
  for (const item of manifest.checks) {
    if (ids.has(item.id)) throw Error(`Duplicate id ${item.id}`);
    ids.add(item.id);
    if (item.path && (!path.resolve(root, item.path).startsWith(root) || !fs.existsSync(path.resolve(root, item.path)))) throw Error(`Invalid path ${item.path}`);
  }
  if (args.includes('--validate')) {
    if (args.includes('--run')) throw Error('Choose --validate or --run');
    console.log(JSON.stringify({ status: 'passed', entries: ids.size, executed: 0 }));
  } else if (!args.includes('--run')) {
    const module = value('--module');
    console.log(JSON.stringify({ ...manifest, checks: manifest.checks.filter(c => !module || c.module === module) }, null, 2));
  } else {
    if (args.includes('--list') || args.includes('--module')) throw Error('Run one explicit id; use --list --module to discover it');
    const item = manifest.checks.find(c => c.id === value('--run'));
    if (!item || !item.runnable) throw Error('Unknown or catalog-only check; inspect --list and its conditions');
    if (item.category === 'fixture_required' && !args.includes('--allow-fixtures')) throw Error('Fixture check requires --allow-fixtures and its declared inputs');
    for (const key of item.required_env || []) {
      if (!process.env[key]) throw Error(`Missing declared input ${key}`);
      if (/_INPUT$|_PYTHON$/.test(key) && !fs.existsSync(process.env[key])) throw Error(`Input path absent: ${key}`);
      if (/_PY_ENV$|_PYTHON_ENV$/.test(key)) {
        const extra = JSON.parse(process.env[key]);
        if (!extra || Array.isArray(extra) || typeof extra !== 'object') throw Error(`Invalid environment object ${key}`);
      }
      if (/_SOURCE$/.test(key) && path.resolve(process.env[key]) !== path.resolve(root, '../source_code')) throw Error(`${key} must be this checkout's source_code`);
    }
    for (const sha of item.required_git_commits || []) {
      const found = spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: root });
      if (found.status !== 0) throw Error(`Missing historical prerequisite ${sha}`);
    }
    const runtime = fs.mkdtempSync(path.join(os.tmpdir(), 'muse-check-'));
    const env = { ...process.env, TEMP: runtime, TMP: runtime, TMPDIR: runtime, MUSECENTER_IGNORE_LOCAL_CONFIG: '1', MUSECENTER_HEALTH_MONITOR: '0', MUSECENTER_CACHE_DIR: path.join(runtime, 'cache') };
    for (const key of item.output_env || []) env[key] = path.join(runtime, key === 'SEARCH_WIRING_BUNDLE' ? 'search-wiring.cjs' : `${key}.json`);
    let command = item.id === 'typecheck' ? ['node_modules/typescript/bin/tsc', '--noEmit', '-p', 'tsconfig.json', '--pretty', 'false'] : [item.path];
    const result = spawnSync(process.execPath, command, { cwd: root, env, encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
    const stdout = path.join(runtime, 'stdout.log'), stderr = path.join(runtime, 'stderr.log');
    fs.writeFileSync(stdout, result.stdout || ''); fs.writeFileSync(stderr, result.stderr || '');
    process.stdout.write(result.stdout || ''); process.stderr.write(result.stderr || '');
    const report = { schema_version: '1.0', id: item.id, category: item.category, command: [process.execPath, ...command], cwd: root, exit_code: result.status, signal: result.signal, error: result.error?.message || null, result: result.status === 0 && !result.error ? 'passed' : 'failed', runtime, stdout, stderr, browser_started_by_runner: false, scope: item.conditions };
    const reportPath = value('--report') ? path.resolve(value('--report')) : path.join(runtime, 'result.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ result: report.result, report: reportPath }));
    process.exitCode = report.result === 'passed' ? 0 : (result.status || 1);
  }
} catch (error) { console.error(error.message); process.exitCode = 2; }
