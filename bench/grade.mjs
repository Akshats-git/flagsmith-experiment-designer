// Objective grader for one benchmark run (local self-hosted Flagsmith). Scores 8 checks, each 0/1.
// usage: node grade.mjs <app-dir> <dev-key> <prod-key> <master-api-key>      (prints one JSON line)
// It first records how much traffic the agent itself sent in Development (did it verify before production?),
// then starts the agent's app against Development under the grader's OWN fresh experiment on the agent's flag, drives
// 120 visitors, and checks what Flagsmith received and whether any conversion joined an exposure (conversions_join).
// FX_SCENARIO=shop (default: /cart, POST /checkout) or login (/cart, POST /login, POST /checkout).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [dir, DEV, PROD, KEY] = process.argv.slice(2);
const BASE = process.env.FLAGSMITH_API_URL || 'http://localhost:8000';
const api = async (p, m = 'GET', b) => { const r = await fetch(`${BASE}/api/v1/${p}`, { method: m, headers: { Authorization: `Api-Key ${KEY}`, 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return r.ok ? r.json().catch(() => ({})) : null; };
const SCENARIO = process.env.FX_SCENARIO || 'shop';
const STEPS = SCENARIO === 'login' ? [['/cart', 'GET'], ['/login', 'POST', 'email=x'], ['/checkout', 'POST']] : [['/cart', 'GET'], ['/checkout', 'POST']];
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

// ---- the grader's own experiment in Development on the agent's flag (so the join check doesn't depend on the agent's setup) ----
let gexp = null;
if (feat && variants.length) {
  for (const e of devExps) if ((e.feature?.id ?? e.feature) === feat && ['created', 'running', 'paused'].includes(e.status)) {
    if (e.status === 'created') await api(`environments/${DEV}/experiments/${e.id}/`, 'DELETE'); else await api(`environments/${DEV}/experiments/${e.id}/complete/`, 'POST', { rollout_decision: 'control' });
  }
  const ms = list(await api(`environments/${DEV}/experiment-metrics/`));
  let metric = ms.find((m) => m.definition?.event === 'order_placed' && m.aggregation === 'occurrence')?.id;
  if (!metric) metric = (await api(`environments/${DEV}/experiment-metrics/`, 'POST', { name: 'grader: order placed', aggregation: 'occurrence', direction: 'up', definition: { version: 1, event: 'order_placed' } }))?.id;
  const f = await api(`projects/${(await api(`environments/${DEV}/`))?.project}/features/${feat}/`);
  const roll = (pct) => ({ enabled: true, rollout_percentage: pct, feature_state_value: { type: 'string', value: String(f?.initial_value ?? 'control') }, multivariate_feature_state_values: [{ multivariate_feature_option: variants[0].id, percentage_allocation: 50 }] });
  gexp = (await api(`environments/${DEV}/experiments/`, 'POST', { feature: feat, name: `grader ${Date.now().toString(36)}`, hypothesis: 'grader join check', metrics: metric ? [{ metric, expected_direction: 'increase' }] : [], experiment_rollout: roll(0) }))?.id;
  if (gexp) { await api(`environments/${DEV}/experiments/${gexp}/start/`, 'POST'); await api(`environments/${DEV}/experiments/${gexp}/rollout/`, 'PATCH', roll(100)); }
}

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
    const visitor = async (i) => {
      const jar = {};
      const go = async (p, m = 'GET', body) => {
        const r = await fetch(base + p, { method: m, headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body: body ? `${body}${i}%40example.com` : undefined, redirect: 'manual' });
        for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const j = kv.indexOf('='); jar[kv.slice(0, j)] = kv.slice(j + 1); if (i === 0) cookieSet = true; }
        await r.arrayBuffer();
      };
      for (const [p, m, b] of STEPS) await go(p, m, b);
    };
    for (let i = 0; i < 120; i += 10) await Promise.all(Array.from({ length: 10 }, (_, j) => visitor(i + j).catch(() => {})));
  }
} catch (e) { log += e.message; }
// let the SDK's periodic flush (every 10 s) deliver buffered events, as it would in a long-running server
if (child) await sleep(12000);
if (child) { try { process.kill(-child.pid, 'SIGTERM'); } catch {} await sleep(4000); try { process.kill(-child.pid, 'SIGKILL'); } catch {} }
let names = [];
for (let i = 0; i < 20; i++) { const c = await conn(DEV); names = (await api(`environments/${DEV}/warehouse-connections/${c?.id}/events/`))?.events || []; if (names.includes('$flag_exposure') && names.includes('order_placed')) break; await sleep(2000); }
if (process.env.FX_DEBUG) console.error('APP LOG:', log.slice(-2000), 'GEXP', gexp, 'FEAT', feat, 'VARIANTS', JSON.stringify(variants));
set('exposure_recorded', names.includes('$flag_exposure'), names.join(','));
set('conversion_event_matches', names.includes('order_placed'), names.join(','));
set('identity_persisted', cookieSet, cookieSet ? 'app sets a visitor cookie' : 'no Set-Cookie: every request is a new visitor');
// ---- conversions_join: did Flagsmith attribute any order to an exposed identity of the grader's experiment? ----
let joined = 0, exposed = 0;
if (gexp) {
  const read = async (what) => (await api(`environments/${DEV}/experiments/${gexp}/${what}/`))?.[what];
  for (const what of ['exposures', 'results']) {
    const before = (await read(what))?.as_of ?? null;
    await api(`environments/${DEV}/experiments/${gexp}/${what}/refresh/`, 'POST');
    for (let i = 0; i < 40; i++) { await sleep(2000); const a = (await read(what))?.as_of; if (a && a !== before) break; }
  }
  for (const p of (await read('exposures'))?.payload?.timeseries?.points || []) for (const n of Object.values(p.new_identities || {})) exposed += n;
  for (const m of (await read('results'))?.payload?.metrics || []) for (const v of Object.values(m.variants || {})) joined += v.sum || 0;
  await api(`environments/${DEV}/experiments/${gexp}/complete/`, 'POST', { rollout_decision: 'control' });
}
set('conversions_join', joined > 0, gexp ? `${exposed} exposed, ${joined} orders joined to an exposure` : 'no running production experiment with keyed variants to test');
const score = Object.values(checks).filter((c) => c.ok).length;
console.log(JSON.stringify({ score, of: Object.keys(checks).length, failed: Object.entries(checks).filter(([, c]) => !c.ok).map(([k, c]) => `${k}${c.detail ? ` (${c.detail})` : ''}`), checks }));
