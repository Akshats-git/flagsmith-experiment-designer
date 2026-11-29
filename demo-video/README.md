# Demo video source

A Remotion composition that replays the recorded output of the real interactive run (see `../docs/demo-run.md`). It is typeset from that output, not a screen capture. The voice is Kokoro-82M (local neural TTS, voice af_heart) reading `src/narration.json`; the per-sentence audio files are not committed.
Render: `npm i && npx remotion render Demo out/demo.mp4` (needs `public/audio/*.wav`, generated from `narration.json`).
