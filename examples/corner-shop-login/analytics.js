// The shop's existing analytics: one function, appends to a local log (stand-in for Segment/PostHog/GA).
import { appendFileSync } from 'node:fs';

export function track(event, props = {}) {
  appendFileSync('analytics.log', JSON.stringify({ event, ...props, t: Date.now() }) + '\n');
}
