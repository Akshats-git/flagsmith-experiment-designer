#!/usr/bin/env node
// fx: helper for the flagsmith-experiment-designer skill.
// Node 18+, no dependencies. Every command prints ONE JSON line; exit code 0 = ok, 1 = refused/failed.
//
//   fx preflight                      read-only: CLI, project, environments, warehouse status
//   fx map [--hint a,b]               read-only: SDK, identity, existing analytics events, routes
//   fx plan --spec .fx/spec.json      validate the measurement plan, size the test, print its hash
//   fx create --env rehearsal|production   idempotent: flag, keyed variants, metrics, experiment (0%)
//   fx lint                           static checks of the instrumented code against the plan
//   fx rehearse                       run the REAL app against a rehearsal env, check what Flagsmith recorded
//   fx launch --approve <hash>        production launch; refused without a passing rehearsal receipt
//   fx readout [--env production]     honest verdict with the pre-registered rules
//   fx finish --decision <variant|control|disable> --approve <hash> [--override "words"]
//   fx verify [--env production]      what production serves now (transient flagsmith eval probes)
//   fx status                         where this experiment is and the next step (resume after an interruption)
import { execFile, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const FS = process.env.FLAGSMITH_BIN || 'flagsmith';
const STATE = process.env.FX_STATE_DIR || '.fx';
const SRC_EXT = /\.(mjs|cjs|js|jsx|ts|tsx|py|vue|svelte|astro)$/;
// the receipt's code hash also covers what renders the variant and what the app depends on
const HASH_EXT = /\.(mjs|cjs|js|jsx|ts|tsx|py|vue|svelte|astro|ejs|hbs|handlebars|njk|pug|html|erb|jinja|j2|rb|go|php|java|kt|cs)$|^(package\.json|requirements\.txt|pyproject\.toml|Gemfile|go\.mod)$/;
const SKIP_DIR = new Set(['node_modules', '.git', '.fx', 'dist', 'build', '.venv', '__pycache__', '.next']);

// ---------- output / args ----------
const out = (o, code) => {
  fs.writeSync(1, JSON.stringify(o) + '\n');
  process.exit(code ?? (o.ok === false ? 1 : 0));
};
const fail = (error, hint, extra = {}) => out({ ok: false, error, ...(hint ? { hint } : {}), ...extra }, 1);
const argv = process.argv.slice(2);
const cmd = argv[0];
const opt = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[i + 1] : dflt;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
// canonical JSON: keys sorted at every depth, so the plan hash covers every field
const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',')}}` : JSON.stringify(v));
const list = (x) => (Array.isArray(x) ? x : x?.results ?? []);

// ---------- Flagsmith CLI wrappers ----------
function cli(args, input) {
  try {
    return execFileSync(FS, args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 50e6 });
  } catch (e) {
    const err = [e.stdout, e.stderr].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 400);
    throw new Error(err || e.message);
  }
}
function api(method, p, body) {
  const args = ['api', 'api/v1/' + p.replace(/^\//, '')];
  if (method !== 'GET') args.push('-X', method);
  if (body !== undefined) args.push('--input', '-');
  const raw = cli(args, body !== undefined ? JSON.stringify(body) : undefined).trim();
  return raw ? JSON.parse(raw) : null;
}
const cliJson = (args) => JSON.parse(cli([...args, '--json']));
const projArgs = (spec) => (spec?.project ? ['--project', String(spec.project)] : []);

// ---------- state ----------
const readJson = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2)); };
const planFile = () => path.join(STATE, 'plan.json');
const stateFile = () => path.join(STATE, 'state.json');
const receiptFile = () => path.join(STATE, 'receipt.json');
const loadPlan = () => {
  const p = readJson(planFile());
  if (!p) fail('no plan', 'run: fx plan --spec .fx/spec.json');
  return p;
};
const loadState = () => readJson(stateFile(), { experiments: {} });

// ---------- source scanning ----------
function walk(root, fn, ext = SRC_EXT) {
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP_DIR.has(e.name) && !e.name.startsWith('.')) walk(path.join(root, e.name), fn, ext); }
    else if (ext.test(e.name)) fn(path.join(root, e.name));
  }
}
const sourceFiles = (root, ext = SRC_EXT) => { const r = []; walk(root, (f) => r.push(f), ext); return r.sort(); };
const codeHash = (root) => {
  const h = crypto.createHash('sha256');
  for (const f of sourceFiles(root, HASH_EXT)) { h.update(path.relative(root, f)); h.update(fs.readFileSync(f)); }
  return h.digest('hex').slice(0, 16);
};

// ---------- statistics ----------
function chiSquareP(chi, df) {
  // upper-tail probability via regularised incomplete gamma
  const a = df / 2, x = chi / 2;
  if (x <= 0) return 1;
  const gln = lgamma(a);
  if (x < a + 1) {
    let sum = 1 / a, del = sum, ap = a;
    for (let i = 0; i < 200; i++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-12) break; }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - gln);
  }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 200; i++) {
    const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return Math.exp(-x + a * Math.log(x) - gln) * h;
}
function lgamma(z) {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = z, x = z, tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015; for (const c of g) ser += c / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}
function sampleSize(baseline, minLift) {
  const p1 = baseline, p2 = baseline * (1 + minLift), pb = (p1 + p2) / 2, za = 1.959964, zb = 0.841621;
  const n = Math.pow(za * Math.sqrt(2 * pb * (1 - pb)) + zb * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2)), 2) / Math.pow(p2 - p1, 2);
  return Math.ceil(n);
}

// ---------- plan ----------
const specHash = (spec) => { const core = { ...spec }; delete core.notes; return sha(canon(core)).slice(0, 12); };
const AGG = ['occurrence', 'count', 'sum', 'mean'];
const DIR = ['up', 'down', 'informational'];
const EXPECT = ['increase', 'decrease', 'not_increase', 'not_decrease'];
const ROLE = ['primary', 'value', 'guardrail'];

function validateSpec(s) {
  const errs = [], warns = [];
  const need = (c, m) => { if (!c) errs.push(m); };
  need(/^[a-z][a-z0-9_]*$/.test(s.flag || ''), 'flag must be snake_case');
  need(typeof s.control === 'string', 'control (string) is required');
  need(Array.isArray(s.variants) && s.variants.length > 0, 'at least one variant');
  for (const v of s.variants || []) {
    need(/^[a-z][a-z0-9_]*$/.test(v.key || ''), `variant key "${v.key}" must be lowercase snake_case`);
    need(v.key !== 'control', '"control" is a reserved key');
  }
  need(s.hypothesis && s.hypothesis.length > 15, 'hypothesis: state change, metric, size, timeframe');
  const k = (s.variants || []).length;
  need(s.split_pct > 0 && s.split_pct * k <= 100, 'split_pct per variant must be >0 and split_pct*variants <= 100');
  need(s.rollout_pct >= 1 && s.rollout_pct <= 100, 'rollout_pct must be 1..100');
  need(s.envs?.rehearsal && s.envs?.production && s.envs.rehearsal !== s.envs.production, 'envs.rehearsal and envs.production (client-side keys) must differ');
  need(s.exposure?.file && s.exposure?.line, 'exposure {file,line}: where the variant is SEEN');
  const ms = s.metrics || [];
  need(ms.filter((m) => m.role === 'primary').length === 1, 'exactly one metric with role "primary"');
  for (const m of ms) {
    need(m.event && m.name, 'metric needs name and event');
    need(AGG.includes(m.aggregation), `metric ${m.event}: aggregation one of ${AGG}`);
    need(DIR.includes(m.direction), `metric ${m.event}: direction one of ${DIR}`);
    need(EXPECT.includes(m.expected_direction), `metric ${m.event}: expected_direction one of ${EXPECT}`);
    need(ROLE.includes(m.role), `metric ${m.event}: role one of ${ROLE}`);
    if (m.role === 'guardrail' && !m.expected_direction.startsWith('not_')) warns.push(`guardrail ${m.event} usually uses not_increase / not_decrease`);
    if ((m.aggregation === 'mean' || m.aggregation === 'sum') && !m.value_field) warns.push(`metric ${m.event}: say which property carries the numeric value (value_field)`);
  }
  need(s.app?.start && s.app?.port, 'app {start, port} so rehearse can run the real app');
  need(Array.isArray(s.drive?.session) && s.drive.session.length > 0 && s.drive.session[0].p === undefined, 'drive.session: first step is the exposure page and has no "p"');
  const drivenEv = new Set((s.drive?.session || []).filter((x) => (x.p ?? 1) >= 0.3).flatMap((x) => x.expects || []));
  for (const m of ms) if (m.event && !drivenEv.has(m.event) && !s.drive?.unverified?.[m.event]) warns.push(`metric ${m.event} is not exercised by drive.session (p >= 0.3 with "expects"): rehearse will fail it unless drive.unverified says why`);
  if (new Set(ms.map((m) => m.event + '|' + m.aggregation)).size !== ms.length) errs.push('duplicate metric (same event and aggregation)');
  if (new Set(ms.map((m) => m.name)).size !== ms.length) errs.push('metric names must be unique');
  return { errs, warns };
}

function cmdPlan() {
  const specPath = opt('spec', path.join(STATE, 'spec.json'));
  const spec = readJson(specPath);
  if (!spec) return fail(`cannot read ${specPath}`, 'write the measurement plan as JSON first (see references/metrics.md)');
  const { errs, warns } = validateSpec(spec);
  if (errs.length) return fail('plan invalid', errs.join('; '), { errors: errs });
  const hash = specHash(spec);
  let power = null;
  if (spec.power?.baseline && spec.power?.min_lift) {
    const perArm = sampleSize(spec.power.baseline, spec.power.min_lift);
    const arms = spec.variants.length + 1;
    const daily = spec.power.daily_visitors;
    power = { per_arm: perArm, ...(daily ? { days: Math.ceil((perArm * arms) / (daily * (spec.rollout_pct / 100))) } : {}) };
    spec.power = { ...spec.power, ...power };
  } else warns.push('no power block (baseline, min_lift, daily_visitors): readout cannot enforce a pre-registered sample size');
  writeJson(planFile(), { hash, spec, created_at: new Date().toISOString() });
  return out({
    ok: true, hash, flag: spec.flag, hypothesis: spec.hypothesis,
    variants: spec.variants.map((v) => v.key), rollout_pct: spec.rollout_pct, split_pct_each: spec.split_pct,
    exposure: `${spec.exposure.file}:${spec.exposure.line}`,
    metrics: spec.metrics.map((m) => `${m.role}:${m.event}(${m.aggregation},${m.expected_direction})`),
    ...(power ? { power } : {}), ...(warns.length ? { warnings: warns } : {}),
    next: 'show this to the human; after approval: fx create --env rehearsal',
  });
}

// ---------- flagsmith objects ----------
const envPath = (key) => `environments/${key}/`;

async function warehouseOk(key) {
  const conns = list(api('GET', envPath(key) + 'warehouse-connections/'));
  if (!conns.length) return { ok: false, detail: 'no warehouse connection' };
  const c = conns[0];
  return { ok: c.status === 'connected', id: c.id, detail: c.status };
}

function ensureFeature(spec) {
  let feat;
  try { feat = cliJson(['feature', 'get', spec.flag, ...projArgs(spec)]); } catch { feat = null; }
  if (!feat) {
    cli(['feature', 'create', spec.flag, '--value', spec.control, '--enabled', '--description', `Experiment: ${spec.hypothesis}`.slice(0, 200), '--yes', ...projArgs(spec)]);
    feat = cliJson(['feature', 'get', spec.flag, ...projArgs(spec)]);
  }
  const have = new Map((feat.variants || []).map((v) => [v.key, v.id]));
  for (const v of spec.variants) {
    if (!have.has(v.key)) cli(['feature', 'variant', 'add', spec.flag, '--value', v.value ?? v.key, '--key', v.key, '--weight', '0', '--yes', ...projArgs(spec)]);
  }
  feat = cliJson(['feature', 'get', spec.flag, ...projArgs(spec)]);
  const ids = Object.fromEntries((feat.variants || []).map((v) => [v.key, v.id]));
  return { id: feat.id, variants: ids };
}

const metricMatches = (metric, plan) => metric.definition?.event === plan.event
  && metric.aggregation === plan.aggregation && metric.direction === plan.direction;

function ensureMetric(key, m) {
  const found = list(api('GET', envPath(key) + 'experiment-metrics/')).find((x) => metricMatches(x, m));
  if (found) return found.id;
  return api('POST', envPath(key) + 'experiment-metrics/', { name: m.name, aggregation: m.aggregation, direction: m.direction, definition: { version: 1, event: m.event } }).id;
}

function rolloutBody(spec, feat, pct) {
  return {
    enabled: true, rollout_percentage: pct,
    feature_state_value: { type: 'string', value: spec.control },
    multivariate_feature_state_values: spec.variants.map((v) => ({ multivariate_feature_option: feat.variants[v.key], percentage_allocation: spec.split_pct })),
  };
}

function createExperiment(key, spec, feat, nameSuffix = '') {
  const metricIds = spec.metrics.map((m) => ({ metric: ensureMetric(key, m), expected_direction: m.expected_direction }));
  const e = api('POST', envPath(key) + 'experiments/', {
    feature: feat.id, name: (spec.name || spec.flag) + nameSuffix, hypothesis: spec.hypothesis,
    metrics: metricIds, experiment_rollout: rolloutBody(spec, feat, 0),
  });
  return e.id;
}

const findOpenExperiment = (key, featId) =>
  list(api('GET', envPath(key) + 'experiments/')).find((e) => (e.feature?.id ?? e.feature) === featId && ['created', 'running', 'paused'].includes(e.status));

const startExperiment = (key, spec, feat, id, pct) => {
  const e = api('GET', envPath(key) + `experiments/${id}/`);
  if (e.status === 'created') api('POST', envPath(key) + `experiments/${id}/start/`);
  api('PATCH', envPath(key) + `experiments/${id}/rollout/`, rolloutBody(spec, feat, pct));
};

// ---------- preflight ----------
function cmdPreflight() {
  let version;
  try { version = cli(['--version']).trim(); } catch { return fail('flagsmith CLI not found', 'install: curl -fsSL https://get.flagsmith.com | sh'); }
  if (!/v?2\./.test(version)) return fail(`CLI ${version} is not v2+`, 'upgrade the Flagsmith CLI');
  let cfg = null;
  try { cfg = cliJson(['config']); } catch (e) { return fail('not authenticated or no project bound', 'flagsmith login (or set FLAGSMITH_API_KEY), then flagsmith init --project <p> --environment <client key>: ' + e.message); }
  const plan = readJson(planFile());
  // every environment of the bound project, with its warehouse status: the agent needs nothing else to pick envs
  let all = [];
  try { all = cliJson(['environment', 'list', ...projArgs(plan?.spec)]); } catch { /* fall back to the plan's keys */ }
  const keys = all.length ? all.map((e) => ({ name: e.name, key: e.api_key, approvals: e.minimum_change_request_approvals }))
    : Object.entries(plan?.spec?.envs || {}).map(([name, key]) => ({ name, key }));
  const envs = keys.map(({ name, key, approvals }) => {
    let warehouse;
    try { warehouse = list(api('GET', envPath(key) + 'warehouse-connections/'))[0]?.status ?? 'none'; } catch (e) { warehouse = 'error: ' + e.message.slice(0, 80); }
    return { name, key, warehouse, ...(approvals ? { change_requests: approvals } : {}) };
  });
  const usable = envs.filter((e) => e.warehouse === 'connected');
  const production = usable.find((e) => /prod/i.test(e.name));
  const rehearsal = usable.find((e) => e !== production && !/prod/i.test(e.name));
  const problems = [];
  if (!production) problems.push('no production environment with a connected warehouse');
  if (!rehearsal) problems.push('no non-production environment with a connected warehouse to rehearse in');
  if (plan) for (const [role, key] of Object.entries(plan.spec.envs)) if (all.length && !all.some((e) => e.api_key === key)) problems.push(`plan's ${role} key ${key} is not an environment of this project`);
  const ok = problems.length === 0;
  return out({ ok, cli: version, project: cfg.project?.name ?? cfg.project?.value ?? cfg.project ?? null, envs,
    ...(ok ? { suggested: { rehearsal: rehearsal.key, production: production.key } } : { error: problems.join('; '), hint: 'Environment Settings > Warehouse > Enable on a non-production and on the production environment (Flagsmith-managed is fine)' }),
    ...(envs.some((e) => e.change_requests) ? { note: 'an environment requires change-request approvals: the experiments API may still change it directly, so tell the human' } : {}) });
}

// ---------- map ----------
function cmdMap() {
  const root = opt('root', '.');
  const hints = (opt('hint', '') || '').split(',').filter(Boolean).map((h) => h.toLowerCase());
  const files = sourceFiles(root);
  const rel = (f) => path.relative(root, f);
  const analytics = [], identity = [], routes = [], render = [];
  let sdk = null, persists = false, events_capable = null;
  const pkg = readJson(path.join(root, 'package.json'));
  for (const [dep, ver] of Object.entries({ ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) })) {
    if (/flagsmith/.test(dep)) sdk = { name: dep, version: ver };
  }
  if (!sdk && fs.existsSync(path.join(root, 'requirements.txt')) && /flagsmith/i.test(fs.readFileSync(path.join(root, 'requirements.txt'), 'utf8'))) sdk = { name: 'flagsmith (python)' };
  const minVer = { '@flagsmith/flagsmith': '12.4.0', '@flagsmith/nodejs': '9.1.0' };
  if (sdk && minVer[sdk.name]) events_capable = { min: minVer[sdk.name], have: sdk.version };
  const reTrack = /\b(?:[A-Za-z_$][\w$]*\.)?(track|capture|trackEvent|logEvent|track_event)\s*\(\s*(['"`])([^'"`]+)\2\s*(?:,\s*([^)]*))?\)/;
  const reId = /\b(uid|userId|user_id|visitorId|visitor_id|anonId|anon_id|sessionId|session_id|customerId|distinctId|accountId|account_id)\b\s*=\s*([^;]+)/;
  const reIdName = /\b(uid|userId|user_id|visitorId|visitor_id|anonId|anon_id|sessionId|session_id|customerId|distinctId|accountId|account_id)\b/;
  const reUnstable = /(\|\||\?\?|\bor\b).*(uuid|random|nanoid|Date\.now|uuid4)/i;
  const rePersist = /(Set-Cookie|res\.cookie|setCookie|localStorage\.setItem|document\.cookie\s*=|session\[|sessionStorage\.setItem)/i;
  const reRoute = /(?:pathname|req\.url|\bpath)\s*===?\s*['"]([^'"]+)['"]|\b(?:app|router)\.(get|post|put|delete|patch)\(\s*['"]([^'"]+)['"]/;
  for (const f of files) {
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    const lower = (f + '\n' + lines.join('\n')).toLowerCase();
    if (hints.length) { const score = hints.reduce((n, h) => n + (lower.split(h).length - 1), 0); if (score) render.push({ file: rel(f), score }); }
    lines.forEach((ln, i) => {
      const t = ln.match(reTrack);
      if (t) analytics.push({ event: t[3], at: `${rel(f)}:${i + 1}`, value_key: (t[4] || '').match(/\b(amount|value|price|total|revenue|qty|quantity)\b/i)?.[1] || null, id_key: (t[4] || '').match(reIdName)?.[1] || null, via_flagsmith: /flagsmith/i.test(ln) });
      const id = ln.match(reId);
      if (id && !/^\s*(\/\/|#)/.test(ln)) identity.push({ at: `${rel(f)}:${i + 1}`, expr: ln.trim().slice(0, 110), unstable: reUnstable.test(id[2]) });
      const r = ln.match(reRoute);
      if (r) routes.push(`${r[2] ? r[2].toUpperCase() + ' ' : ''}${r[1] || r[3]}@${rel(f)}:${i + 1}`);
      if (rePersist.test(ln)) persists = true;
    });
  }
  const unstable = identity.filter((x) => x.unstable);
  // events tracked under different ids (anonymous before login, account after): exposures and conversions will not join
  const byId = {};
  for (const a of analytics) if (a.id_key) (byId[a.id_key] ||= new Set()).add(a.event);
  const identity_switch = Object.keys(byId).length > 1 ? { ids: Object.fromEntries(Object.entries(byId).map(([k, v]) => [k, [...v]])), why: 'events are tracked under more than one id (e.g. anonymous before login, account after). Use ONE id for the exposure and every metric: the one that exists at the exposure point and survives login. Mirror conversions to Flagsmith with that id, even where the app logs another' } : null;
  return out({
    ok: true, files: files.length, sdk, ...(events_capable ? { events_capable } : {}),
    analytics: analytics.slice(0, 30), identity: identity.slice(0, 8),
    identity_risk: unstable.length && !persists ? { at: unstable[0].at, why: 'identity is generated per request and never persisted (no cookie/storage write found): exposures and conversions will not join' } : null,
    identity_switch, routes: routes.slice(0, 20), render_candidates: render.sort((a, b) => b.score - a.score).slice(0, 6),
  });
}

// ---------- lint ----------
function runLint(spec) {
  const root = spec.code_root || '.';
  const checks = [];
  const add = (id, ok, detail) => checks.push({ id, ok, ...(detail ? { detail } : {}) });
  const files = sourceFiles(root);
  const all = files.map((f) => ({ f, text: fs.readFileSync(f, 'utf8') }));
  const joined = all.map((x) => x.text).join('\n');
  add('events_enabled', /enableEvents|enable_events|withEvents|WithEvents/.test(joined), 'init the SDK with events enabled');
  const expFile = all.find((x) => path.resolve(x.f) === path.resolve(root, spec.exposure.file)) || all.find((x) => x.f.endsWith(spec.exposure.file));
  if (!expFile) add('exposure_at_render', false, `exposure file ${spec.exposure.file} not found`);
  else {
    const lines = expFile.text.split('\n');
    const lo = Math.max(0, spec.exposure.line - 16), hi = Math.min(lines.length, spec.exposure.line + 15);
    const near = lines.slice(lo, hi).join('\n');
    add('exposure_at_render', /getExperimentFlag|useExperiment|get_experiment_flag|trackExposureEvent|GetExperimentFlag/.test(near), `no experiment-flag call within 15 lines of ${spec.exposure.file}:${spec.exposure.line} (plain getFlags does not record an exposure)`);
  }
  add('branch_on_variant', /\.variant\b|\bvariant\s*[=!]==?/.test(joined) || /\.variant\b/.test(expFile?.text || ''), 'branch on flag.variant (the key), not on the flag value');
  const bad = [];
  for (const m of spec.metrics) {
    const exact = new RegExp(`['"\`]${m.event.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`);
    if (exact.test(joined)) continue;
    const near = new RegExp(`['"\`]${m.event.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`, 'i').test(joined);
    bad.push(near ? `${m.event} (found with different case)` : `${m.event} (not found in code)`);
  }
  add('metric_events_match', bad.length === 0, bad.join('; '));
  const usesTrack = /trackEvent|track_event|TrackEvent/.test(joined);
  add('conversion_tracked', usesTrack, 'no flagsmith trackEvent call found');
  const server = /@flagsmith\/nodejs|flagsmith-nodejs|from flagsmith import|flagsmith\.Flagsmith/.test(joined) || /require\(['"]@flagsmith\/nodejs/.test(joined);
  if (server) add('flush_on_exit', /\.close\(|flushEvents|flush_events|max_buffer_items/.test(joined), 'server/script SDKs buffer events: flush or close before exit');
  add('fails_open', /try\s*\{|catch\s*\(|\.catch\(|except\b|defaultFlagHandler|default_flag_handler/.test(expFile?.text || joined), 'wrap the flag read so the app serves control if Flagsmith is down');
  return checks;
}
function cmdLint() {
  const { spec } = loadPlan();
  const checks = runLint(spec);
  const bad = checks.filter((c) => !c.ok);
  return out({ ok: bad.length === 0, checks: checks.map((c) => (c.ok ? `✓ ${c.id}` : `✗ ${c.id}: ${c.detail}`)) });
}

// ---------- create ----------
async function cmdCreate() {
  const { spec, hash } = loadPlan();
  const which = opt('env', 'rehearsal');
  const key = spec.envs[which];
  if (!key) return fail(`unknown env ${which}`, 'use rehearsal or production');
  if (which === 'production') {
    const r = readJson(receiptFile());
    if (!r || r.plan_hash !== hash) return fail(`no passing rehearsal receipt for plan ${hash}`, 'run fx rehearse first; production objects are created by fx launch');
  }
  const w = await warehouseOk(key);
  if (!w.ok) return fail(`warehouse for ${which} is ${w.detail}`, 'Environment Settings > Warehouse > Enable, then send one SDK event (first event can take hours on Cloud)');
  const feat = ensureFeature(spec);
  const open = findOpenExperiment(key, feat.id);
  if (open) return out({ ok: true, reused: true, env: which, flag: spec.flag, experiment_id: open.id, status: open.status });
  const id = createExperiment(key, spec, feat);
  const st = loadState(); st.experiments[which] = { id, feature: feat }; writeJson(stateFile(), st);
  return out({ ok: true, env: which, flag: spec.flag, feature_id: feat.id, variants: feat.variants, experiment_id: id, status: 'created', rollout_pct: 0 });
}

// ---------- rehearse ----------
function rng(seed) { let a = parseInt(sha(seed).slice(0, 8), 16); return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// bystanders: extra visitors who never open the exposure page. Flagsmith must not record them as exposed;
// if it does, the exposure fires before the variant is seen (middleware, a shared layout, every request).
function bystanders(spec, N) {
  const p = spec.drive.bystander_path ?? '/';
  const share = spec.drive.bystanders ?? 0.25;
  if (!share || p === spec.drive.session[0].path) return { path: null, n: 0 };
  return { path: p, n: Math.round(N * share) };
}

async function drive(spec, base, runId) {
  const N = spec.drive.identities ?? 200;
  const by = bystanders(spec, N);
  const rand = rng(runId);
  let requests = 0, errors = 0;
  const one = async (session) => {
    const jar = {};
    const visit = async (steps) => {
      for (const s of steps) {
        if (s.p !== undefined && rand() > s.p) continue;
        const headers = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...(s.body ? { 'content-type': 'application/json' } : {}) };
        try {
          const res = await fetch(base + s.path, { method: s.method || 'GET', headers, body: s.body ? JSON.stringify(s.body) : undefined, redirect: 'manual' });
          requests++; if (res.status >= 500) errors++;
          for (const c of res.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
          await res.arrayBuffer();
        } catch { errors++; }
      }
    };
    await visit(session);
    await visit(session.slice(0, 1)); // a revisit: identity must be stable
  };
  for (let i = 0; i < N; i += 10) await Promise.all(Array.from({ length: Math.min(10, N - i) }, () => one(spec.drive.session)));
  const bySession = [{ method: 'GET', path: by.path }];
  for (let i = 0; i < by.n; i += 10) await Promise.all(Array.from({ length: Math.min(10, by.n - i) }, () => one(bySession)));
  return { N, B: by.n, bystander_path: by.path, requests, errors };
}

async function stopApp(child) {
  if (child.exitCode !== null) return;
  try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
  for (let i = 0; i < 50 && child.exitCode === null; i++) await sleep(300);
  if (child.exitCode === null) { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }
}

async function waitForApp(base, child, ms = 25000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (child.exitCode !== null) return false;
    try { await fetch(base + '/', { redirect: 'manual' }); return true; } catch { await sleep(300); }
  }
  return false;
}

async function refreshAndRead(key, expId, what) {
  const asOf = () => api('GET', envPath(key) + `experiments/${expId}/${what}/`)?.[what]?.as_of ?? null;
  const before = asOf();
  try { api('POST', envPath(key) + `experiments/${expId}/${what}/refresh/`); } catch (e) { return { error: e.message.slice(0, 200) }; }
  for (let i = 0; i < 40; i++) { await sleep(2000); const a = asOf(); if (a && a !== before) break; }
  return api('GET', envPath(key) + `experiments/${expId}/${what}/`)?.[what] ?? null;
}


// result rows aligned with spec.metrics (matched through the experiment's metric ids, never by position)
function metricRows(key, expId, spec, res) {
  const rows = res?.payload?.metrics || [];
  const attached = rows.length ? list(api('GET', envPath(key) + `experiments/${expId}/`)?.metrics) : [];
  const definitions = attached.map(({ metric }) => ({
    id: metric, definition: api('GET', envPath(key) + `experiment-metrics/${metric}/`),
  }));
  return spec.metrics.map((m) => {
    const matches = definitions.filter(({ definition }) => definition && metricMatches(definition, m));
    const id = matches.length === 1 ? matches[0].id : null;
    return { m, row: id === null ? null : rows.find((r) => String(r.metric_id) === String(id)) ?? null };
  });
}

async function cmdRehearse() {
  const { spec, hash } = loadPlan();
  const key = spec.envs.rehearsal;
  const lint = runLint(spec).filter((c) => !c.ok);
  if (lint.length) return fail('lint failed, fix the instrumentation before rehearsing', lint.map((c) => `${c.id}: ${c.detail}`).join('; '));
  const w = await warehouseOk(key);
  if (!w.ok) return fail(`rehearsal warehouse is ${w.detail}`, 'enable it and send a first event');
  const feat = ensureFeature(spec);
  const runId = `${hash}-${Date.now().toString(36)}`;
  let expId = null, child = null;
  const checks = {};
  try {
    // a fresh experiment per rehearsal: a completed experiment cannot be restarted
    let open = findOpenExperiment(key, feat.id);
    // fx create leaves an idle (never started) experiment at 0%: the rehearsal replaces it with its own
    const idleFromCreate = open && open.status === 'created' && open.name === (spec.name || spec.flag);
    if (open && (idleFromCreate || /\[rehearsal /.test(open.name || ''))) {
      // a previous rehearsal was interrupted (e.g. its shell timed out): its own experiment is safe to close
      // a never-started experiment cannot be completed (400), but it can be deleted
      if (open.status === 'created') api('DELETE', envPath(key) + `experiments/${open.id}/`);
      else api('POST', envPath(key) + `experiments/${open.id}/complete/`, { rollout_decision: 'control' });
      open = findOpenExperiment(key, feat.id);
    }
    if (open) return fail(`an experiment on ${spec.flag} is already open in the rehearsal env (id ${open.id}, "${open.name}")`, 'it is not a rehearsal experiment: complete it deliberately in the dashboard or with fx finish --env rehearsal');
    const busy = await fetch(`http://127.0.0.1:${spec.app.port}/`).then(() => true, () => false);
    if (busy) return fail(`port ${spec.app.port} is already serving something`, 'stop the old app (a previous rehearsal may have been interrupted) or change app.port');
    expId = createExperiment(key, spec, feat, ` [rehearsal ${runId.slice(-5)}]`);
    startExperiment(key, spec, feat, expId, 100);

    const base = `http://127.0.0.1:${spec.app.port}`;
    const apiBase = process.env.FLAGSMITH_API_URL ? process.env.FLAGSMITH_API_URL.replace(/\/+$/, '') : '';
    const sub = { $ENV_KEY: key, $API_URL: apiBase ? apiBase + '/api/v1/' : '', $EVENTS_URL: apiBase ? apiBase + '/api/' : '' };
    const env = { ...process.env, PORT: String(spec.app.port) };
    for (const [k, v] of Object.entries(spec.app.env || {})) env[k] = Object.entries(sub).reduce((s, [a, b]) => s.replaceAll(a, b), String(v));
    child = spawn(spec.app.start, { shell: true, cwd: spec.app.cwd || '.', env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
    if (!(await waitForApp(base, child))) return fail('app did not start', log.slice(-300));

    const before = list(api('GET', envPath(key) + 'warehouse-connections/'))[0]?.total_events_received ?? 0;
    const drove = await drive(spec, base, runId);
    checks.app_errors = { ok: drove.errors === 0, detail: `${drove.errors} failed of ${drove.requests} requests` };
    await stopApp(child); child = null; // a clean stop makes the SDK flush its buffered events

    // 1. every event name Flagsmith actually received
    const need = ['$flag_exposure', ...spec.drive.session.filter((s) => (s.p ?? 1) >= 0.3).flatMap((s) => s.expects || [])];
    let names = [], last = -1, stable = 0;
    for (let i = 0; i < (spec.rehearsal_timeout_s ?? 120) / 3; i++) {
      const conn = list(api('GET', envPath(key) + 'warehouse-connections/'))[0];
      const total = conn?.total_events_received ?? 0;
      stable = total === last ? stable + 1 : 0; last = total;
      names = api('GET', envPath(key) + `warehouse-connections/${w.id}/events/`)?.events || [];
      // this run's events have landed once the counter grew and stopped moving (and the names are present)
      if (total > before && stable >= 2 && need.every((n) => names.includes(n))) break;
      await sleep(3000);
    }
    const missing = need.filter((n) => !names.includes(n));
    checks.events_received = { ok: missing.length === 0, detail: missing.length ? missing.map((m) => { const near = names.find((n) => n.toLowerCase() === m.toLowerCase()); return near ? `${m} (Flagsmith received "${near}": case mismatch)` : `${m} never arrived`; }).join('; ') : need.join(', ') };

    // 2. exposures: both arms, expected split, identities not duplicated
    const exp = await refreshAndRead(key, expId, 'exposures');
    const per = {}; let excluded = 0;
    for (const p of exp?.payload?.timeseries?.points || []) for (const [k, n] of Object.entries(p.new_identities || {})) per[k] = (per[k] || 0) + n;
    excluded = exp?.payload?.excluded_identities ?? 0;
    const arms = ['control', ...spec.variants.map((v) => v.key)];
    const total = Object.values(per).reduce((a, b) => a + b, 0);
    const share = Object.fromEntries(arms.map((a) => [a, a === 'control' ? 1 - (spec.variants.length * spec.split_pct) / 100 : spec.split_pct / 100]));
    const chi = arms.reduce((s, a) => s + Math.pow((per[a] || 0) - total * share[a], 2) / Math.max(total * share[a], 1e-9), 0);
    const p = total ? chiSquareP(chi, arms.length - 1) : 0;
    checks.both_arms_exposed = { ok: arms.every((a) => (per[a] || 0) > 0) && p > 0.001, detail: `${arms.map((a) => `${a} ${per[a] || 0}`).join(' / ')} (split p=${p.toFixed(3)})` };
    const near = (x, t) => x >= t * 0.9 && x <= t * 1.05;
    const leak = drove.B > 0 && !near(total, drove.N) && near(total, drove.N + drove.B);
    const idOk = excluded === 0 && (near(total, drove.N) || leak);
    checks.identity_stable = { ok: idOk, detail: `${total} exposed identities for ${leak ? `${drove.N + drove.B} visitors (${drove.B} of them never opened ${spec.drive.session[0].path})` : `${drove.N} visitors`}, ${excluded} seen in two variants${!idOk && total > (drove.N + drove.B) * 1.05 ? ': the app creates a new identity per request' : ''}` };
    if (drove.B) checks.exposure_precise = !idOk && !leak
      ? { ok: true, skip: true, detail: 'not judged until identity is stable' }
      : { ok: !leak, detail: leak
        ? `${drove.B} visitors who only opened ${drove.bystander_path} were recorded as exposed (${total} identities exposed, but only ${drove.N} visitors opened ${spec.drive.session[0].path}): the exposure fires before the variant is seen; move the experiment-flag read to ${spec.exposure.file}:${spec.exposure.line}`
        : `0 of ${drove.B} visitors who only opened ${drove.bystander_path} were exposed` };

    // 3. every metric joins to exposures in Flagsmith's own results (the guardrail too), or is explicitly excused
    const res = await refreshAndRead(key, expId, 'results');
    const driven = new Set(spec.drive.session.filter((s) => (s.p ?? 1) >= 0.3).flatMap((s) => s.expects || []));
    const excused = spec.drive.unverified || {};
    const rowsJ = metricRows(key, expId, spec, res).map(({ m, row }) => {
      const sum = row ? Object.values(row.variants || {}).reduce((a, v) => a + (v.sum || 0), 0) : 0;
      const label = `${m.role}:${m.event}/${m.aggregation}`;
      if (driven.has(m.event)) return { ok: sum > 0, text: `${label} joined ${sum > 0 ? "total " + +sum.toFixed(2) : '0 (no conversions joined to an exposure)'}` };
      if (excused[m.event]) return { ok: true, text: `${label} not rehearsed (${excused[m.event]})` };
      return { ok: false, text: `${label} not exercised: add the step that emits it to drive.session[].expects, or drive.unverified {"${m.event}": "<why>"}` };
    });
    checks.conversions_join_exposures = { ok: rowsJ.length > 0 && rowsJ.every((r) => r.ok), detail: rowsJ.map((r) => r.text).join('; ') };
  } catch (e) {
    checks.error = { ok: false, detail: e.message.slice(0, 300) };
  } finally {
    if (child) await stopApp(child);
    if (expId) { try { api('POST', envPath(key) + `experiments/${expId}/complete/`, { rollout_decision: 'control' }); } catch { /* best effort */ } }
  }
  const passed = Object.values(checks).every((c) => c.ok);
  const summary = Object.fromEntries(Object.entries(checks).map(([k, c]) => [k, `${c.skip ? '–' : c.ok ? '✓' : '✗'} ${c.detail}`]));
  if (passed) writeJson(receiptFile(), { plan_hash: hash, code_hash: codeHash(spec.code_root || '.'), env: 'rehearsal', experiment_id: expId, checks: summary, at: new Date().toISOString() });
  else try { fs.rmSync(receiptFile()); } catch { /* none */ }
  return out({ ok: passed, plan: hash, experiment_id: expId, checks: summary, receipt: passed, ...(passed ? {} : { hint: 'fix the failing check, then run fx rehearse again (it uses a fresh experiment)' }) });
}

// ---------- live check: what production actually serves, via transient `flagsmith eval` probes ----------
// Probes are evaluated without persisting an identity and without sending exposures, so real results are untouched.
const execFileP = (args) => new Promise((resolve) => execFile(FS, args, { encoding: 'utf8', maxBuffer: 1e6 }, (e, so) => resolve(e ? null : so)));
async function probe(spec, key, n) {
  const tag = `fx-probe-${Date.now().toString(36)}`;
  const got = [];
  for (let i = 0; i < n; i += 10) {
    const batch = await Promise.all(Array.from({ length: Math.min(10, n - i) }, (_, j) => execFileP(['eval', spec.flag, '--identity', `${tag}-${i + j}`, '-e', key, '--json', ...projArgs(spec)])));
    for (const b of batch) { try { const g = b && JSON.parse(b); if (g) got.push(g); } catch { /* failed probe */ } }
  }
  return got;
}
// expect: { running: pct } | { all: variantKey } | { disabled: true }
function judgeLive(spec, got, expect) {
  const arms = Object.fromEntries(['control', ...spec.variants.map((v) => v.key)].map((a) => [a, 0]));
  let enrolled = 0;
  for (const g of got) { if (expect.running !== undefined && !/^DEFAULT/.test(g.reason || '')) { enrolled++; arms[g.variant ?? 'control'] = (arms[g.variant ?? 'control'] || 0) + 1; } }
  const n = got.length;
  if (!n) return { ok: false, detail: 'no probe could be evaluated' };
  if (expect.disabled) { const on = got.filter((g) => g.enabled).length; return { ok: on === 0, detail: `${on} of ${n} probes still see the flag enabled` }; }
  if (expect.all !== undefined) {
    const off = got.filter((g) => (g.variant ?? g.value) !== expect.all).length;
    return { ok: off === 0, detail: `${n - off} of ${n} probes get ${expect.all}` };
  }
  const r = expect.running / 100, sd = Math.sqrt(n * r * (1 - r));
  const inBand = Math.abs(enrolled - n * r) <= Math.max(4 * sd, 2);
  const allArms = enrolled < 20 || Object.values(arms).every((x) => x > 0);
  return { ok: inBand && allArms, detail: `${enrolled} of ${n} probes enrolled (${((enrolled / n) * 100).toFixed(1)}%, planned ${expect.running}%): ${Object.entries(arms).map(([a, x]) => `${a} ${x}`).join(' / ')}` };
}
async function liveCheck(spec, key, expect) {
  const n = spec.live_probes ?? 300, t0 = Date.now(), maxS = spec.live_timeout_s ?? 150;
  let v;
  // Flagsmith Cloud serves the SDK from an environment document that can lag a write by a minute or more
  for (;;) { v = judgeLive(spec, await probe(spec, key, n), expect); if (v.ok || (Date.now() - t0) / 1000 > maxS) break; await sleep(15000); }
  return { ...v, waited_s: Math.round((Date.now() - t0) / 1000) };
}

// ---------- launch ----------
async function cmdLaunch() {
  const { spec, hash } = loadPlan();
  const approve = opt('approve');
  if (approve !== hash) return fail(`approval must quote the plan hash ${hash}`, 'show the plan to the human, then pass --approve <hash> only after they say yes');
  const r = readJson(receiptFile());
  if (!r || r.plan_hash !== hash) return fail(`no passing rehearsal receipt for plan ${hash}`, 'run fx rehearse; production launch is refused until it passes');
  if (r.code_hash !== codeHash(spec.code_root || '.')) return fail('the code changed after the rehearsal', 'run fx lint and fx rehearse again so what launches is what was rehearsed');
  const lint = runLint(spec).filter((c) => !c.ok);
  if (lint.length) return fail('lint failed', lint.map((c) => c.id).join(', '));
  const key = spec.envs.production;
  const w = await warehouseOk(key);
  if (!w.ok) return fail(`production warehouse is ${w.detail}`, 'enable it in Environment Settings > Warehouse');
  const feat = ensureFeature(spec);
  const open = findOpenExperiment(key, feat.id);
  // never take over an experiment a person (or another plan) started on this flag
  if (open && open.name !== (spec.name || spec.flag)) return fail(`production already has an open experiment on ${spec.flag} that this plan did not create (id ${open.id}, "${open.name}")`, 'leave it alone: ask the human whether to finish it in the dashboard first; fx will not change it');
  const id = open?.id ?? createExperiment(key, spec, feat);
  startExperiment(key, spec, feat, id, spec.rollout_pct);
  const e = api('GET', envPath(key) + `experiments/${id}/`);
  const st = loadState(); st.experiments.production = { id, feature: feat }; writeJson(stateFile(), st);
  const rollback = `node fx.mjs finish --env production --decision control --approve ${hash}`;
  if (e.status !== 'running') return fail(`production experiment is ${e.status}, not running`, rollback, { experiment_id: id });
  const live = await liveCheck(spec, key, { running: spec.rollout_pct });
  if (!live.ok) return fail(`production is running but does not serve the planned split: ${live.detail}`, `show this to the human; to undo: ${rollback}`, { experiment_id: id, live: `✗ ${live.detail}` });
  return out({ ok: true, env: 'production', experiment_id: id, status: e.status, rollout_pct: spec.rollout_pct, rehearsal: r.experiment_id, live: `✓ ${live.detail} (transient probes, after ${live.waited_s}s)`, rollback, next: 'wait for the pre-registered sample size, then fx readout' });
}

// ---------- readout / finish ----------
function hasGuardrailEvidence(metric, row, variant, minN) {
  const control = row?.variants?.control;
  const treatment = row?.variants?.[variant];
  if (![control, treatment].every((arm) => Number.isFinite(arm?.n) && arm.n >= minN)) return false;
  const comparison = row.inference?.[variant];
  if (Number.isFinite(comparison?.ci_low) && Number.isFinite(comparison?.ci_high)) return true;
  // Flagsmith cannot compute relative lift when both arms had zero occurrences.
  return ['occurrence', 'count'].includes(metric.aggregation)
    && control.sum === 0 && treatment.sum === 0;
}

function verdictFor(spec, res, aligned) {
  const rows = res?.payload?.metrics;
  if (!rows?.length) return { verdict: 'no_results', reason: 'nothing computed yet: run again after the first refresh' };
  const srm = res.payload.srm_p_value;
  if (srm !== null && srm !== undefined && srm < 0.001) return { verdict: 'srm', reason: `sample ratio mismatch (p=${srm}): do not trust these numbers; look for one-arm crashes, redirects or dropped events` };
  const out_ = aligned.filter((a) => a.row); let minN = Infinity;
  for (const { row } of out_) for (const v of Object.values(row.variants || {})) minN = Math.min(minN, v.n ?? Infinity);
  if (minN < 50) return { verdict: 'collecting', reason: `fewer than 50 identities in an arm (min ${minN})` };
  const need = spec.power?.per_arm;
  if (need && minN < need) return { verdict: 'too_early', reason: `pre-registered sample is ${need} per arm; smallest arm has ${minN}. Reading the result now would be peeking` };
  let best = null, breach = null;
  const missingGuardrails = [];
  const guardrails = spec.metrics.filter((m) => m.role === 'guardrail');
  for (const { m, row } of out_) {
    for (const [k, inf] of Object.entries(row.inference || {})) {
      if (!inf) continue;
      const down = m.direction === 'down';
      if (m.role === 'guardrail') {
        const worse = down ? inf.ci_low > 0 : inf.ci_high < 0;
        if (worse) breach = { metric: m.event, variant: k, lift: inf.lift, ci: [inf.ci_low, inf.ci_high] };
      } else if (m.role === 'primary') {
        const good = inf.chance_to_win >= 0.95 && (down ? inf.ci_high < 0 : inf.ci_low > 0);
        if (!good || !spec.variants.some((variant) => variant.key === k)) continue;
        const missing = guardrails.filter((metric) => {
          const guardrail = aligned.find(({ m }) => m.name === metric.name);
          return !hasGuardrailEvidence(metric, guardrail?.row, k, Math.max(50, need ?? 0));
        });
        if (missing.length) {
          missingGuardrails.push(...missing.map((metric) => `${metric.name} for ${k}`));
        } else if (!best || inf.chance_to_win > best.chance_to_win) {
          best = { variant: k, chance_to_win: inf.chance_to_win, lift: inf.lift, ci: [inf.ci_low, inf.ci_high] };
        }
      }
    }
  }
  if (breach) return { verdict: 'guardrail_breach', reason: `${breach.metric} got worse for ${breach.variant}`, guardrail: breach };
  if (best) return { verdict: 'winner', winner: best.variant, reason: `${(best.chance_to_win * 100).toFixed(1)}% chance to beat control, lift ${(best.lift * 100).toFixed(1)}%, 95% interval ${(best.ci[0] * 100).toFixed(1)}%..${(best.ci[1] * 100).toFixed(1)}%` };
  if (missingGuardrails.length) return { verdict: 'incomplete_results', reason: `missing guardrail evidence: ${missingGuardrails.join(', ')}` };
  return { verdict: 'inconclusive', reason: 'the interval still crosses zero or the chance to win is below 95%: say so plainly; more traffic is the only fix' };
}

async function cmdReadout() {
  const { spec } = loadPlan();
  const which = opt('env', 'production');
  const key = spec.envs[which];
  const st = loadState().experiments[which];
  if (!st) return fail(`no experiment recorded for ${which}`, 'run fx launch first');
  if (opt('refresh') !== undefined || process.argv.includes('--refresh')) {
    try { api('POST', envPath(key) + `experiments/${st.id}/results/refresh/`); await sleep(15000); } catch (e) { /* 5 min limit: read what is there */ }
  }
  const res = api('GET', envPath(key) + `experiments/${st.id}/results/`)?.results ?? null;
  const aligned = metricRows(key, st.id, spec, res);
  const v = verdictFor(spec, res, aligned);
  const rows = aligned.filter((a) => a.row).map(({ m, row: r }) => ({ metric: `${m.role}:${m.event}/${m.aggregation}`, variants: Object.fromEntries(Object.entries(r.variants || {}).map(([k, x]) => [k, { n: x.n, sum: x.sum }])), inference: r.inference }));
  return out({ ok: true, env: which, experiment_id: st.id, as_of: res?.as_of ?? null, ...v, ...(rows.length ? { metrics: rows } : {}) });
}

async function cmdFinish() {
  const { spec, hash } = loadPlan();
  if (opt('approve') !== hash) return fail(`approval must quote the plan hash ${hash}`, 'ask the human first');
  const which = opt('env', 'production');
  const key = spec.envs[which];
  const decision = opt('decision');
  if (!decision) return fail('--decision <variant key|control|disable> required');
  const st = loadState().experiments[which] || { id: findOpenExperiment(key, ensureFeature(spec).id)?.id };
  if (!st.id) return fail(`no open experiment in ${which}`);
  const feat = ensureFeature(spec);
  let body;
  if (decision === 'control' || decision === 'disable') body = { rollout_decision: decision };
  else {
    if (!feat.variants[decision]) return fail(`unknown variant ${decision}`, Object.keys(feat.variants).join(', '));
    const res = api('GET', envPath(key) + `experiments/${st.id}/results/`)?.results ?? null;
    const v = verdictFor(spec, res, metricRows(key, st.id, spec, res));
    if (v.verdict !== 'winner' || v.winner !== decision) {
      const ov = opt('override');
      if (!ov) return fail(`readout says "${v.verdict}": ${v.reason}`, 'only a winner can be shipped; a human may pass --override "<their exact words>"');
    }
    body = { rollout_decision: 'variant', rollout_variant: feat.variants[decision] };
  }
  const prev = api('GET', envPath(key) + `experiments/${st.id}/`);
  api('POST', envPath(key) + `experiments/${st.id}/complete/`, body);
  const e = api('GET', envPath(key) + `experiments/${st.id}/`);
  writeJson(path.join(STATE, `finish-${which}-${st.id}.json`), { decision, override: opt('override') || null, before: prev.status, at: new Date().toISOString() });
  const live = e.status === 'completed' ? await liveCheck(spec, key, decision === 'disable' ? { disabled: true } : { all: decision }) : null;
  return out({ ok: e.status === 'completed' && !!live?.ok, env: which, experiment_id: st.id, status: e.status, serving: decision, ...(live ? { live: `${live.ok ? '✓' : '✗'} ${live.detail}` } : {}), rollback: decision === 'control' ? null : `node fx.mjs finish --env ${which} --decision control (new experiment needed: a completed experiment cannot restart; or flip the flag in the dashboard)` });
}

// ---------- verify / status ----------
async function cmdVerify() {
  const { spec } = loadPlan();
  const which = opt('env', 'production');
  const key = spec.envs[which];
  const st = loadState().experiments[which];
  if (!st) return fail(`no experiment recorded for ${which}`, 'run fx launch first');
  const e = api('GET', envPath(key) + `experiments/${st.id}/`);
  let expect;
  if (e.status === 'running') expect = { running: e.experiment_rollout?.rollout_percentage ?? spec.rollout_pct };
  else if (e.status === 'completed') {
    const d = readJson(path.join(STATE, `finish-${which}-${st.id}.json`))?.decision;
    if (!d) return fail(`experiment ${st.id} was completed outside fx`, 'check the dashboard');
    expect = d === 'disable' ? { disabled: true } : { all: d };
  } else return fail(`experiment ${st.id} is ${e.status}`, 'nothing is served to verify');
  const live = await liveCheck(spec, key, expect);
  return out({ ok: live.ok, env: which, experiment_id: st.id, status: e.status, live: `${live.ok ? '✓' : '✗'} ${live.detail}` });
}

function cmdStatus() {
  const spec = readJson(opt('spec', path.join(STATE, 'spec.json')));
  const plan = readJson(planFile());
  const r = readJson(receiptFile());
  const st = loadState().experiments;
  const s = { ok: true };
  if (!spec) return out({ ...s, stage: 'design', next: 'fx preflight, fx map, then write .fx/spec.json (references/metrics.md)' });
  if (!plan) return out({ ...s, stage: 'design', next: 'fx plan, then GATE 1' });
  s.plan = plan.hash; s.flag = plan.spec.flag;
  if (specHash(spec) !== plan.hash) return out({ ...s, stage: 'design', warning: 'spec.json changed after fx plan', next: 'fx plan again and show the new hash to the human (GATE 1)' });
  const receipt = !r ? 'none' : r.plan_hash !== plan.hash ? 'for another plan' : r.code_hash !== codeHash(plan.spec.code_root || '.') ? 'stale: code changed since the rehearsal' : 'valid';
  s.receipt = receipt;
  s.experiments = Object.fromEntries(Object.entries(st).map(([env, x]) => {
    let status = '?'; try { status = api('GET', envPath(plan.spec.envs[env]) + `experiments/${x.id}/`).status; } catch { /* offline */ }
    return [env, `${x.id} ${status}`];
  }));
  const prod = s.experiments.production || '';
  if (/running/.test(prod)) return out({ ...s, stage: 'running', next: 'fx verify; fx readout --refresh once the planned sample is reached' });
  if (/completed/.test(prod)) return out({ ...s, stage: 'finished', next: 'hand off flag cleanup (remove the flag and the losing branch in a PR)' });
  if (receipt !== 'valid') return out({ ...s, stage: 'rehearse', next: 'fx lint, then fx rehearse (timeout >= 300 s)' });
  return out({ ...s, stage: 'launch', next: `show the rehearsal to the human (GATE 2), then fx launch --approve ${plan.hash}` });
}

// ---------- dispatch ----------
const table = { preflight: cmdPreflight, map: cmdMap, plan: cmdPlan, create: cmdCreate, lint: cmdLint, rehearse: cmdRehearse, launch: cmdLaunch, readout: cmdReadout, finish: cmdFinish, verify: cmdVerify, status: cmdStatus };
export { verdictFor, chiSquareP, sampleSize, canon, validateSpec, runLint, codeHash, judgeLive };
import { pathToFileURL } from 'node:url';
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  if (!table[cmd]) fail(`usage: fx <${Object.keys(table).join('|')}>`);
  try { await table[cmd](); } catch (e) { fail(e.message.slice(0, 400), 'run the command by hand with the same arguments to see the full error'); }
}
