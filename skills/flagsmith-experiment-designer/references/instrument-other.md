# Other SDKs (minimum versions with event support)
JS/React `@flagsmith/flagsmith` 12.4.0 | Python `flagsmith` 6.3.0 | Java `flagsmith-java-client` 8.2.0 | Go `flagsmith-go-client/v5` 5.3.0 | Flutter `flagsmith` 6.2.0.
No events-capable SDK for the stack: tell the human and stop.

| | init | exposure (evaluate + record) | conversion | flush |
|---|---|---|---|---|
| JS | `await flagsmith.init({environmentID, enableEvents:true}); await flagsmith.identify(id)` | `flagsmith.getExperimentFlag('flag')` | `flagsmith.trackEvent('name',{value})` | `await flagsmith.flushEvents()` |
| React | `<FlagsmithProvider options={{environmentID, identity, enableEvents:true}}>` | `useExperiment('flag')` (null until loaded) | `useFlagsmith().trackEvent(...)` | |
| Python | `Flagsmith(environment_key=..., enable_events=True)` | `get_experiment_flag("flag", identifier="u")` | `track_event("name", identifier="u", value=1)` | `EventProcessorConfig(max_buffer_items=1)` for short scripts |
| Go | `flagsmith.NewClient(key, flagsmith.WithEvents(ctx))` | `client.GetExperimentFlag(ctx,"flag",ec)` | `client.TrackEvent("name",&flagsmith.EventOptions{Identifier:"u",Value:1})` | `client.FlushEvents(ctx)` |
Self-hosted: point the SDK API and events URLs at your instance (JS `api` + `eventProcessorConfig.eventsApiUrl`; Python `api_url` + `EventProcessorConfig(events_api_url=...)`).
Evaluating in one place and displaying in another: read normally, then `trackExposureEvent('flag', {value: flag.variant})` at display, only if `flag.experiment.inExperiment`.
