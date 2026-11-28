# Instrumenting a Node server (SDK `@flagsmith/nodejs` >= 9.1)
```js
// flags.js
import { Flagsmith } from '@flagsmith/nodejs';
const opts = { environmentKey: process.env.FLAGSMITH_ENVIRONMENT_KEY, enableEvents: true,
  defaultFlagHandler: () => ({ enabled: false, value: 'control', isDefault: true }) };
if (process.env.FLAGSMITH_API_URL) opts.apiUrl = process.env.FLAGSMITH_API_URL;                       // self-hosted only
if (process.env.FLAGSMITH_EVENTS_URL) opts.eventProcessorConfig = { eventsApiUrl: process.env.FLAGSMITH_EVENTS_URL };
export const flagsmith = new Flagsmith(opts);
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { try { await flagsmith.close(); } finally { process.exit(0); } }); // flush
```
```js
// where the variant is seen (records the exposure)
let show = false;
try { const f = await flagsmith.getExperimentFlag('<flag>', uid); show = f.variant === '<variant key>'; } catch { /* serve control */ }
```
```js
// mirror the app's existing analytics helper so conversions use the same identity
try { flagsmith.trackEvent(event, { identifier: props.uid, value: props.amount }); } catch {}
```
- Use the **client-side** environment key for remote evaluation. A server-side `ser.` key also works.
- Identify with the same `uid` for exposure and events. Persist the anonymous id (Set-Cookie).
- Branch on `flag.variant`, not `flag.value`.
- Short scripts: `await flagsmith.close()` before exit, or events are lost.
