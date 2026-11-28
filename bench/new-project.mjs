// Create a throwaway project (Development + Production, warehouses connected) on a LOCAL self-hosted Flagsmith.
// usage: FX_BENCH_TOKEN=<django auth token> node new-project.mjs  ->  prints {"project","dev","prod"}
const API = process.env.FLAGSMITH_API_URL || 'http://localhost:8000';
const H = { Authorization: `Token ${process.env.FX_BENCH_TOKEN}`, 'content-type': 'application/json' };
const call = async (m, p, b) => { const r = await fetch(`${API}/api/v1/${p}`, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${m} ${p} ${r.status} ${JSON.stringify(j).slice(0, 200)}`); return j; };
const name = `bench-${Date.now().toString(36)}`;
// a free self-hosted organisation holds one project, so every run gets its own organisation
const org = (await call('POST', 'organisations/', { name })).id;
const proj = await call('POST', 'projects/', { name, organisation: org });
const keys = {};
for (const [k, n] of [['dev', 'Development'], ['prod', 'Production']]) {
  const e = await call('POST', 'environments/', { name: n, project: proj.id });
  await call('POST', `environments/${e.api_key}/warehouse-connections/`, { warehouse_type: 'postgres', config: { source: 'flagsmith_database' } });
  keys[k] = e.api_key;
}
const api_key = (await call('POST', `organisations/${org}/master-api-keys/`, { name: 'bench' })).key; // org-scoped CLI credential
console.log(JSON.stringify({ project: name, project_id: proj.id, org, api_key, ...keys }));
