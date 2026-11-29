# Demo video source

A Remotion composition that replays the recorded output of the real interactive run (see `../docs/demo-run.md`). It is typeset from that output, not a screen capture. The voice is Piper (local neural TTS, voice en_US-lessac-high) reading `src/narration.json`; the per-sentence audio files are not committed.
Render: `npm i && npx remotion render Demo out/demo.mp4` (needs `public/audio/*.wav`, generated from `narration.json`).
