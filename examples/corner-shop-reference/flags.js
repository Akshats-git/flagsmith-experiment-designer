import { Flagsmith } from '@flagsmith/nodejs';

const opts = { environmentKey: process.env.FLAGSMITH_ENVIRONMENT_KEY, enableEvents: true, defaultFlagHandler: () => ({ enabled: false, value: 'control', isDefault: true }) };
if (process.env.FLAGSMITH_API_URL) opts.apiUrl = process.env.FLAGSMITH_API_URL;
if (process.env.FLAGSMITH_EVENTS_URL) opts.eventProcessorConfig = { eventsApiUrl: process.env.FLAGSMITH_EVENTS_URL };

export const flagsmith = new Flagsmith(opts);

// events are buffered: flush them when the process is stopped
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { try { await flagsmith.close(); } finally { process.exit(0); } });
