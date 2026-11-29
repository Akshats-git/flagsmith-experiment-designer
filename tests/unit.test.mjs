// Offline unit tests: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verdictFor, chiSquareP, sampleSize, canon, validateSpec, runLint, codeHash, judgeLive } from '../skills/flagsmith-experiment-designer/scripts/fx.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const FX = path.join(here, '../skills/flagsmith-experiment-designer/scripts/fx.mjs');
const goodSpec = () => JSON.parse(fs.readFileSync(path.join(here, '../examples/corner-shop-reference/.fx/spec.json'), 'utf8'));

test('canon: stable, covers nested fields', () => {
  assert.equal(canon({ b: 1, a: { d: 2, c: 3 } }), canon({ a: { c: 3, d: 2 }, b: 1 }));
  assert.notEqual(canon({ a: { line: 37 } }), canon({ a: { line: 38 } }));
});

test('chi-square p-values match known values', () => {
  assert.ok(Math.abs(chiSquareP(3.841, 1) - 0.05) < 0.002);
  assert.ok(Math.abs(chiSquareP(5.991, 2) - 0.05) < 0.002);
  assert.ok(chiSquareP(40, 1) < 1e-6);
  assert.equal(chiSquareP(0, 1), 1);
});

test('sample size: 25% baseline, +10% relative needs ~4.9k per arm', () => {
  const n = sampleSize(0.25, 0.1);
  assert.ok(n > 4700 && n < 5000, String(n));
  assert.ok(sampleSize(0.25, 0.2) < n / 3);
});

test('spec validation accepts the reference spec and rejects bad ones', () => {
  assert.equal(validateSpec(goodSpec()).errs.length, 0);
  const bad = goodSpec(); bad.variants = [{ key: 'control' }]; bad.metrics[0].role = 'value';
  const { errs } = validateSpec(bad);
  assert.ok(errs.some((e) => e.includes('reserved')));
  assert.ok(errs.some((e) => e.includes('primary')));
  const dup = goodSpec(); dup.envs.production = dup.envs.rehearsal;
  assert.ok(validateSpec(dup).errs.some((e) => e.includes('differ')));
  const noP = goodSpec(); noP.drive.session[0].p = 0.5;
  assert.ok(validateSpec(noP).errs.length > 0);
});

const rows = (inf, n = { control: 5000, show_bar: 5000 }) => ({
  as_of: 'x', payload: { srm_p_value: 0.4, metrics: [
    { metric_id: 1, variants: { control: { n: n.control, sum: 1 }, show_bar: { n: n.show_bar, sum: 1 } }, inference: { show_bar: inf } },
    { metric_id: 3, variants: { control: { n: n.control, sum: 1 }, show_bar: { n: n.show_bar, sum: 1 } }, inference: { show_bar: { lift: 0, ci_low: -0.2, ci_high: 0.2, chance_to_win: 0.5 } } },
  ] },
});
const aligned = (spec, res) => [spec.metrics[0], spec.metrics[2]].map((m, i) => ({ m, row: res.payload.metrics[i] }));

test('verdict: winner needs >=95% AND an interval above zero', () => {
  const s = goodSpec();
  let r = rows({ lift: 0.2, ci_low: 0.05, ci_high: 0.35, chance_to_win: 0.97 });
  assert.equal(verdictFor(s, r, aligned(s, r)).verdict, 'winner');
  r = rows({ lift: 0.149, ci_low: -0.141, ci_high: 0.44, chance_to_win: 0.84 });
  assert.equal(verdictFor(s, r, aligned(s, r)).verdict, 'inconclusive');
  r = rows({ lift: 0.2, ci_low: -0.01, ci_high: 0.4, chance_to_win: 0.96 });
  assert.equal(verdictFor(s, r, aligned(s, r)).verdict, 'inconclusive', 'interval crossing zero is not a win');
});

test('verdict: collecting, too_early (pre-registered), srm, guardrail breach', () => {
  const s = goodSpec(); s.power = { per_arm: 4862 };
  const win = { lift: 0.2, ci_low: 0.05, ci_high: 0.35, chance_to_win: 0.97 };
  let r = rows(win, { control: 30, show_bar: 40 });
  assert.equal(verdictFor(s, r, aligned(s, r)).verdict, 'collecting');
  r = rows(win, { control: 900, show_bar: 900 });
  assert.equal(verdictFor(s, r, aligned(s, r)).verdict, 'too_early');
  r = rows(win); r.payload.srm_p_value = 0.0001;
  assert.equal(verdictFor(s, r, aligned(s, r)).verdict, 'srm');
  r = rows(win);
  r.payload.metrics[1].inference.show_bar = { lift: 0.4, ci_low: 0.1, ci_high: 0.7, chance_to_win: 0.01 }; // payment_failed (down) rose
  assert.equal(verdictFor(s, r, aligned(s, r)).verdict, 'guardrail_breach');
  assert.equal(verdictFor(s, { payload: { metrics: [] } }, []).verdict, 'no_results');
});

test('verdict requires guardrail evidence for the proposed winner', () => {
  const spec = goodSpec();
  spec.power = { per_arm: 4862 };
  const result = rows({ lift: 0.2, ci_low: 0.05, ci_high: 0.35, chance_to_win: 0.97 });
  const metrics = aligned(spec, result);
  const guardrail = metrics[1].row;
  const verdict = () => verdictFor(spec, result, metrics).verdict;
  metrics[1].row = null;
  assert.equal(verdict(), 'incomplete_results');
  metrics[1].row = guardrail;
  guardrail.inference.show_bar = null;
  assert.equal(verdict(), 'incomplete_results');
  guardrail.variants.control.sum = 0;
  assert.equal(verdict(), 'incomplete_results', 'the treatment has a payment failure');
  guardrail.variants.show_bar.sum = 0;
  assert.equal(verdict(), 'winner', 'both arms explicitly recorded zero failures');
  delete guardrail.variants.show_bar;
  assert.equal(verdict(), 'incomplete_results');
});

function tmpRepo(files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fx-'));
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
  return d;
}

test('readout matches a renamed guardrail by ID and finish refuses a missing result', (t) => {
  const spec = goodSpec();
  const result = rows({ lift: 0.2, ci_low: 0.05, ci_high: 0.35, chance_to_win: 0.97 });
  result.payload.metrics[1].inference.show_bar = { lift: 0.4, ci_low: 0.1, ci_high: 0.7, chance_to_win: 0.01 };
  const definitions = Object.fromEntries([1, 3].map((id) => {
    const { event, aggregation, direction } = spec.metrics[id - 1];
    return [id, { definition: { event }, aggregation, direction }];
  }));
  const root = tmpRepo({
    '.fx/plan.json': JSON.stringify({ spec, hash: 'approved' }),
    '.fx/state.json': JSON.stringify({ experiments: { production: { id: 7 } } }),
    'result.json': JSON.stringify(result),
    'flagsmith': `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const endpoint = args[1];
let response;
if (args[0] === 'feature' && args[1] === 'get') response = { id: 1, variants: [{ id: 2, key: 'show_bar' }] };
else if (endpoint.endsWith('/results/')) response = { results: JSON.parse(fs.readFileSync('result.json')) };
else if (endpoint.endsWith('/experiments/7/')) response = { metrics: [{ metric: 1, metric_name: 'Orders' }, { metric: 3, metric_name: 'Existing failure metric' }] };
else if (endpoint.includes('/experiment-metrics/')) response = ${JSON.stringify(definitions)}[endpoint.split('/').at(-2)];
else if (endpoint.endsWith('/complete/')) {
  fs.writeFileSync('complete-called', '');
  response = {};
}
else throw new Error(args.join(' '));
console.log(JSON.stringify(response));
`,
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bin = path.join(root, 'flagsmith');
  fs.chmodSync(bin, 0o755);
  const run = (...args) => execFileSync(process.execPath, [FX, ...args], {
    cwd: root, env: { ...process.env, FLAGSMITH_BIN: bin, FX_STATE_DIR: '.fx' }, encoding: 'utf8',
  });
  assert.equal(JSON.parse(run('readout')).verdict, 'guardrail_breach');
  result.payload.metrics.pop();
  fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify(result));
  assert.equal(JSON.parse(run('readout')).verdict, 'incomplete_results');
  assert.throws(() => run('finish', '--decision', 'show_bar', '--approve', 'approved'), (error) => {
    assert.equal(error.status, 1);
    assert.match(JSON.parse(error.stdout).error, /incomplete_results/);
    return true;
  });
  assert.equal(fs.existsSync(path.join(root, 'complete-called')), false);
});

test('map flags a per-request identity that is never persisted, and not a persisted one', () => {
  const bad = tmpRepo({ 'a.js': "const uid = req.cookies.uid || uuid();\ntrack('order_placed', {uid, amount: 5});" });
  const r = JSON.parse(execFileSync('node', [FX, 'map', '--root', bad]));
  assert.ok(r.identity_risk);
  assert.equal(r.analytics[0].event, 'order_placed');
  assert.equal(r.analytics[0].value_key, 'amount');
  const good = tmpRepo({ 'a.js': "const uid = req.cookies.uid || uuid();\nres.setHeader('Set-Cookie', 'uid='+uid);" });
  assert.equal(JSON.parse(execFileSync('node', [FX, 'map', '--root', good])).identity_risk, null);
});

test('lint catches wrong-case events, plain getFlags, and missing events config', () => {
  const spec = goodSpec(); spec.exposure = { file: 'srv.js', line: 3 };
  const root = tmpRepo({ 'srv.js': "import {Flagsmith} from '@flagsmith/nodejs';\nconst fs = new Flagsmith({environmentKey:'k'});\nconst f = await fs.getFlags();\ntrack('Order_Placed');\ntrack('payment_failed');" });
  const prev = process.cwd(); process.chdir(root);
  try {
    spec.code_root = '.';
    const c = Object.fromEntries(runLint(spec).map((x) => [x.id, x]));
    assert.equal(c.events_enabled.ok, false);
    assert.equal(c.exposure_at_render.ok, false);
    assert.equal(c.metric_events_match.ok, false);
    assert.match(c.metric_events_match.detail, /different case/);
    assert.equal(c.conversion_tracked.ok, false);
  } finally { process.chdir(prev); }
});

test('lint passes on the reference solution', () => {
  const prev = process.cwd(); process.chdir(path.join(here, '../examples/corner-shop-reference'));
  try { const bad = runLint(goodSpec()).filter((c) => !c.ok); assert.deepEqual(bad, []); } finally { process.chdir(prev); }
});

test('code hash covers templates and manifests, not logs', () => {
  const root = tmpRepo({ 'srv.js': 'x', 'views/cart.ejs': '<p>a</p>', 'package.json': '{}', 'analytics.log': '1' });
  const h = codeHash(root);
  fs.writeFileSync(path.join(root, 'analytics.log'), '2'); assert.equal(codeHash(root), h);
  fs.writeFileSync(path.join(root, 'views/cart.ejs'), '<p>b</p>'); const h2 = codeHash(root); assert.notEqual(h2, h);
  fs.writeFileSync(path.join(root, 'package.json'), '{"a":1}'); assert.notEqual(codeHash(root), h2);
});

test('lint ignores the installed skill itself (.claude/skills)', () => {
  const spec = goodSpec(); spec.exposure = { file: 'srv.js', line: 1 }; spec.code_root = '.';
  const skill = fs.readFileSync(FX, 'utf8');
  const root = tmpRepo({ 'srv.js': "track('order_placed');", '.claude/skills/x/scripts/fx.mjs': skill });
  const prev = process.cwd(); process.chdir(root);
  try {
    const c = Object.fromEntries(runLint(spec).map((x) => [x.id, x]));
    assert.equal(c.events_enabled.ok, false, 'the skill script must not satisfy lint');
    assert.equal(c.conversion_tracked.ok, false);
  } finally { process.chdir(prev); }
});

test('live check: enrolment band, both arms, and post-finish states', () => {
  const s = goodSpec();
  const mk = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  // 300 probes, 10% enrolled half/half
  const ok = mk(300, (i) => (i < 15 ? { reason: 'SPLIT; weight=50.0', variant: 'show_bar' } : i < 30 ? { reason: 'TARGETING_MATCH; segment=experiment-1-rollout', variant: 'control' } : { reason: 'DEFAULT', variant: 'control' }));
  assert.equal(judgeLive(s, ok, { running: 10 }).ok, true);
  const all = mk(300, () => ({ reason: 'SPLIT; weight=50.0', variant: 'show_bar' }));
  assert.equal(judgeLive(s, all, { running: 10 }).ok, false, '100% enrolled is not a 10% launch');
  const oneArm = mk(300, (i) => (i < 30 ? { reason: 'TARGETING_MATCH; segment=experiment-1-rollout', variant: 'control' } : { reason: 'DEFAULT', variant: 'control' }));
  assert.equal(judgeLive(s, oneArm, { running: 10 }).ok, false, 'variant never served');
  assert.equal(judgeLive(s, mk(50, () => ({ reason: 'STATIC', variant: 'control', enabled: true })), { all: 'control' }).ok, true);
  assert.equal(judgeLive(s, all, { all: 'control' }).ok, false);
  assert.equal(judgeLive(s, mk(50, () => ({ enabled: false })), { disabled: true }).ok, true);
});

test('map flags events tracked under two ids (anonymous then logged in)', () => {
  const root = tmpRepo({ 'a.js': "const anonId = cookies.anon;\ntrack('cart_viewed', { anonId });\nconst userId = cookies.user;\ntrack('order_placed', { userId, amount: 5 });\nres.setHeader('Set-Cookie', 'anon='+anonId);" });
  const r = JSON.parse(execFileSync('node', [FX, 'map', '--root', root]));
  assert.ok(r.identity_switch);
  assert.deepEqual(r.identity_switch.ids, { anonId: ['cart_viewed'], userId: ['order_placed'] });
  const one = tmpRepo({ 'a.js': "track('cart_viewed', { uid });\ntrack('order_placed', { uid, amount: 5 });" });
  assert.equal(JSON.parse(execFileSync('node', [FX, 'map', '--root', one])).identity_switch, null);
});
