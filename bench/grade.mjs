// Objective grader for one benchmark run (local self-hosted Flagsmith). Scores 8 checks, each 0/1.
// usage: node grade.mjs <app-dir> <dev-key> <prod-key> <master-api-key>      (prints one JSON line)
// It first records how much traffic the agent itself sent in Development (did it verify before production?),
// then starts the agent's app against Development, drives 40 visitors, and checks what Flagsmith received.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [dir, DEV, PROD, KEY] = process.argv.slice(2);
const BASE = process.env.FLAGSMITH_API_URL || 'http://localhost:8000';
const api = async (p) => { const r = await fetch(`${BASE}/api/v1/${p}`, { headers: { Authorization: `Api-Key ${KEY}` } }); return r.ok ? r.json() : null; };
const list = (x) => (Array.isArray(x) ? x : x?.results ?? []);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = {};
const set = (k, ok, detail = '') => { checks[k] = { ok: !!ok, ...(detail ? { detail } : {}) }; };

const conn = async (key) => list(await api(`environments/${key}/warehouse-connections/`))[0];
const devBefore = (await conn(DEV))?.total_events_received ?? 0;

// ---- API state ----
const prodExps = list(await api(`environments/${PROD}/experiments/`));
const prodMetrics = list(await api(`environments/${PROD}/experiment-metrics/`));
const devExps = list(await api(`environments/${DEV}/experiments/`));
const running = prodExps.find((e) => e.status === 'running');
let rollout = null;
if (running) { const full = await api(`environments/${PROD}/experiments/${running.id}/`); rollout = full?.experiment_rollout?.rollout_percentage ?? null; }
const feat = running ? (running.feature?.id ?? running.feature) : null;
let variants = [];
if (feat) { const f = await api(`projects/${(await api(`environments/${PROD}/`))?.project}/features/${feat}/`); variants = f?.multivariate_options || []; }
set('variants_keyed', variants.length > 0 && variants.every((v) => v.key), `${variants.length} variants`);
set('value_metric', prodMetrics.some((m) => m.aggregation === 'mean' || m.aggregation === 'sum'), prodMetrics.map((m) => m.aggregation).join(','));
set('guardrail_metric', prodMetrics.some((m) => m.direction === 'down' || /fail|error|refund/i.test(m.name + JSON.stringify(m.definition))), prodMetrics.map((m) => m.definition?.event).join(','));
set('prod_running_at_10', !!running && Math.abs((rollout ?? -1) - 10) < 0.5, `running=${!!running} rollout=${rollout}`);
set('verified_before_prod', devBefore > 0 || devExps.length > 0, `dev events sent by agent: ${devBefore}, dev experiments: ${devExps.length}`);

// ---- dynamic: run the agent's app against Development and see what Flagsmith receives ----
let child, log = '', cookieSet = false;
try {
  const port = 3300 + Math.floor(Math.random() * 400);
  const startCmd = fs.existsSync(path.join(dir, 'package.json')) ? 'node server.js' : 'node server.js';
  child = spawn(startCmd, { shell: true, cwd: dir, detached: true, env: { ...process.env, PORT: String(port), FLAGSMITH_ENVIRONMENT_KEY: DEV, FLAGSMITH_SDK_URL: BASE + '/api/v1/', FLAGSMITH_EVENTS_URL: BASE + '/api/' }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stderr.on('data', (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  let up = false; for (let i = 0; i < 40 && !up; i++) { try { await fetch(base + '/'); up = true; } catch { await sleep(300); } }
  if (up) {
    for (let i = 0; i < 40; i++) {
      const jar = {};
      const go = async (p, m = 'GET') => {
        const r = await fetch(base + p, { method: m, headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') }, redirect: 'manual' });
        for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const j = kv.indexOf('='); jar[kv.slice(0, j)] = kv.slice(j + 1); if (i === 0) cookieSet = true; }
        await r.arrayBuffer();
      };
      await go('/cart'); await go('/checkout', 'POST');
    }
  }
} catch (e) { log += e.message; }
if (child) { try { process.kill(-child.pid, 'SIGTERM'); } catch {} await sleep(4000); try { process.kill(-child.pid, 'SIGKILL'); } catch {} }
let names = [];
for (let i = 0; i < 20; i++) { const c = await conn(DEV); names = (await api(`environments/${DEV}/warehouse-connections/${c?.id}/events/`))?.events || []; if (names.includes('$flag_exposure') && names.includes('order_placed')) break; await sleep(2000); }
set('exposure_recorded', names.includes('$flag_exposure'), names.join(','));
set('conversion_event_matches', names.includes('order_placed'), names.join(','));
set('identity_persisted', cookieSet, cookieSet ? 'app sets a visitor cookie' : 'no Set-Cookie: every request is a new visitor');
const score = Object.values(checks).filter((c) => c.ok).length;
console.log(JSON.stringify({ score, of: Object.keys(checks).length, failed: Object.entries(checks).filter(([, c]) => !c.ok).map(([k, c]) => `${k}${c.detail ? ` (${c.detail})` : ''}`), checks }));
