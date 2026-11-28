// The shop's existing analytics: one function, appends to a local log (stand-in for Segment/PostHog/GA).
import { appendFileSync } from 'node:fs';
import { flagsmith } from './flags.js';

export function track(event, props = {}) {
  // mirror to Flagsmith under the experiment identity (the anonymous id), whatever id the app logs with
  try { if (props.anonId) flagsmith.trackEvent(event, { identifier: props.anonId, value: props.amount }); } catch { /* never block the user */ }
  appendFileSync('analytics.log', JSON.stringify({ event, ...props, t: Date.now() }) + '\n');
}
