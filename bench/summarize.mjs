// Prints the benchmark table (medians) from bench/runs/*/row.json and writes bench/results.md
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.env.FX_BENCH_DIR || path.join(here, 'runs');
const SC = process.env.FX_SCENARIO || 'shop';
const rows = fs.readdirSync(dir).map((d) => { try { return JSON.parse(fs.readFileSync(path.join(dir, d, 'row.json'), 'utf8')); } catch { return null; } }).filter(Boolean).filter((r) => (r.scenario || 'shop') === SC);
const OF = rows.find((r) => r.of)?.of ?? 8;
const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const fmt = (x, d = 0) => (x == null ? 'n/a' : Number(x).toLocaleString('en', { maximumFractionDigits: d }));
let md = `Scenario: ${SC}\n\n| | runs | score /${OF} | turns | output tokens | total tokens processed | wall time (s) | cost (USD) |\n|---|---|---|---|---|---|---|---|\n`;
for (const mode of ['with', 'without']) {
  const r = rows.filter((x) => x.mode === mode).sort((a, b) => a.n - b.n);
  if (!r.length) continue;
  const total = (x) => (x.input || 0) + (x.cache_create || 0) + (x.cache_read || 0) + (x.output || 0);
  md += `| **${mode === 'with' ? 'with skill' : 'without skill'}** (median) | ${r.length} | ${fmt(med(r.map((x) => x.score)), 1)} | ${fmt(med(r.map((x) => x.turns)))} | ${fmt(med(r.map((x) => x.output)))} | ${fmt(med(r.map(total)))} | ${fmt(med(r.map((x) => x.secs)))} | ${fmt(med(r.map((x) => x.cost_usd)), 2)} |\n`;
}
md += '\nPer run:\n\n| mode | n | score | turns | output tok | total tok | secs | failed checks |\n|---|---|---|---|---|---|---|---|\n';
for (const x of rows.sort((a, b) => a.mode.localeCompare(b.mode) || a.n - b.n)) md += `| ${x.mode} | ${x.n} | ${x.score ?? 'n/a'} | ${x.turns} | ${fmt(x.output)} | ${fmt((x.input || 0) + (x.cache_create || 0) + (x.cache_read || 0) + (x.output || 0))} | ${x.secs} | ${(x.failed || []).join('; ') || '-'} |\n`;
fs.writeFileSync(path.join(here, SC === 'shop' ? 'results.md' : `results-${SC}.md`), md);
console.log(md);
