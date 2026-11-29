import React from "react";
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame, Easing } from "remotion";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";
import { loadFont as loadSerif } from "@remotion/google-fonts/Fraunces";

const mono = loadMono().fontFamily;
const serif = loadSerif().fontFamily;
const BG = "#14110d", INK = "#f1e9da", DIM = "#8f8574", AMBER = "#f2a33a", GREEN = "#7fc28a", RED = "#e8674f", PANEL = "#1d1912";
const S = (s: number) => Math.round(s * 30);

const scenes = [12, 10, 28, 22, 36, 26, 26, 8].map(S);
export const TOTAL = scenes.reduce((a, b) => a + b, 0);

const fadeIO = (f: number, d: number) =>
  interpolate(f, [0, 12, d - 10, d], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

const Type: React.FC<{ text: string; start?: number; cps?: number; color?: string }> = ({ text, start = 0, cps = 55, color = INK }) => {
  const f = useCurrentFrame();
  const n = Math.max(0, Math.min(text.length, Math.floor(((f - start) / 30) * cps)));
  return <span style={{ color }}>{text.slice(0, n)}</span>;
};
const Reveal: React.FC<{ at: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ at, children, style }) => {
  const f = useCurrentFrame();
  const o = interpolate(f, [at, at + 9], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  const y = interpolate(f, [at, at + 9], [14, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return <div style={{ opacity: o, transform: `translateY(${y}px)`, ...style }}>{children}</div>;
};
const Frame: React.FC<{ dur: number; tag: string; title: string; children: React.ReactNode }> = ({ dur, tag, title, children }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: BG, opacity: fadeIO(f, dur), padding: "70px 110px" }}>
      <div style={{ fontFamily: mono, color: AMBER, fontSize: 24, letterSpacing: 4, textTransform: "uppercase" }}>{tag}</div>
      <div style={{ fontFamily: serif, color: INK, fontSize: 66, lineHeight: 1.1, margin: "14px 0 34px", maxWidth: 1500 }}>{title}</div>
      {children}
    </AbsoluteFill>
  );
};
const Term: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <div style={{ background: PANEL, border: "1px solid #3a3326", borderRadius: 14, padding: "30px 38px", fontFamily: mono, fontSize: 30, lineHeight: 1.55, color: INK, whiteSpace: "pre-wrap", ...style }}>{children}</div>
);
const Ok: React.FC<{ children: React.ReactNode }> = ({ children }) => <span><span style={{ color: GREEN }}>✓ </span>{children}</span>;

const Hook: React.FC = () => (
  <Frame dur={scenes[0]} tag="Toggle Wars · Track 4 · Flagsmith Agent Skills" title="Most A/B tests fail before the first visitor. You find out a week later.">
    <Reveal at={S(2.5)}>
      <Term style={{ borderColor: RED }}>
        <div style={{ color: DIM, fontSize: 24 }}>Flagsmith Cloud, scripted run (Nov 28): a rehearsal on an app that loses the visitor id</div>
        <div><span style={{ color: RED }}>✗ </span>400 exposed identities for 200 visitors, 0 conversions joined</div>
      </Term>
    </Reveal>
    <Reveal at={S(6)} style={{ marginTop: 30, fontFamily: serif, fontSize: 46, color: AMBER }}>flagsmith-experiment-designer: measure twice, launch once.</Reveal>
  </Frame>
);

const Prompt: React.FC = () => (
  <Frame dur={scenes[1]} tag="One sentence" title="The prompt, typed exactly">
    <Term>
      <span style={{ color: AMBER }}>❯ </span>
      <Type text="A/B test the free-shipping progress bar in the cart: does showing shoppers how close they are to free shipping raise completed orders? Rehearse in Development, then launch to 10% of Production." cps={34} />
    </Term>
    <Reveal at={S(7)} style={{ marginTop: 26, color: DIM, fontFamily: mono, fontSize: 26 }}>Claude Code · Sonnet 5.5 · Flagsmith Cloud · 12:19 PM IST</Reveal>
  </Frame>
);

const Plan: React.FC = () => (
  <Frame dur={scenes[2]} tag="It reads the code, then asks" title="Gate 1: the plan, before anything is created">
    <Reveal at={6}>
      <Term style={{ fontSize: 28 }}>
        <div style={{ color: AMBER }}>map: identity_risk · uid is a new random value on every request and is never saved</div>
        <div style={{ color: DIM }}>→ fixed: the server now persists a uid cookie</div>
      </Term>
    </Reveal>
    <Reveal at={S(5)} style={{ marginTop: 24 }}>
      <Term style={{ fontSize: 28 }}>
        <div><span style={{ color: AMBER }}>Plan acf8e8dc1cbd</span> · flag cart_progress_bar · control / show_bar · 50/50</div>
        <div>exposure: server.js:45, where the cart renders</div>
        <div>primary: order_placed (reused from the shop) · value: mean order amount · guardrail: payment_failed</div>
      </Term>
    </Reveal>
    <Reveal at={S(11)} style={{ marginTop: 24 }}>
      <Term style={{ fontSize: 28, borderColor: AMBER }}>
        <div>sample size 3,763 per arm → <span style={{ color: AMBER }}>~189 days at 10% rollout</span></div>
        <div style={{ color: DIM }}>"The 30% baseline is a guess. Give me the real figure if you have it."</div>
      </Term>
    </Reveal>
    <Reveal at={S(19)} style={{ marginTop: 26, fontFamily: mono, fontSize: 32 }}><span style={{ color: AMBER }}>❯ </span><Type text="1" start={S(19)} />  <span style={{ color: DIM }}>(human approves, plan unchanged)</span></Reveal>
  </Frame>
);

const Build: React.FC = () => (
  <Frame dur={scenes[3]} tag="Minimal and verified" title="Flag, keyed variants, metrics: created at 0%">
    <Reveal at={6}><Term>
      <div><Ok>preflight: Development and Production warehouses connected</Ok></div>
      <div><Ok>flag cart_progress_bar created, variant show_bar keyed</Ok></div>
      <div><Ok>experiment created at 0%, three metrics registered</Ok></div>
      <div><Ok>app instrumented: flags.js, server.js, one SDK</Ok></div>
      <div><Ok>lint passes</Ok></div>
    </Term></Reveal>
    <Reveal at={S(11)} style={{ marginTop: 28, fontFamily: serif, fontSize: 40, color: DIM }}>If the exposure line moves, the plan hash changes and it tells you.</Reveal>
  </Frame>
);

const Rehearse: React.FC = () => {
  const f = useCurrentFrame();
  const t = Math.min(88, Math.round((f / S(30)) * 88));
  const rows: [string, string][] = [
    ["app_errors", "0 failed of 596 requests"],
    ["events_received", "$flag_exposure, order_placed, payment_failed"],
    ["both_arms_exposed", "control 91 / show_bar 109 (split p=0.203)"],
    ["identity_stable", "200 exposed identities for 200 visitors, 0 seen in two variants"],
    ["exposure_precise", "0 of 50 visitors who only opened / were exposed"],
    ["conversions_join", "order_placed 87 · order value joined · guardrail payment_failed 9"],
  ];
  return (
    <Frame dur={scenes[4]} tag="fx rehearse · real app, Development, synthetic shoppers" title="Pass only if Flagsmith's own data shows it records">
      <Term style={{ fontSize: 27 }}>
        <div style={{ color: DIM }}>12:35 PM · elapsed {String(t).padStart(2, "0")} s of 88 s (waits shortened in this replay)</div>
        {rows.map(([k, v], i) => (
          <Reveal key={k} at={S(3 + i * 4)}><Ok><span style={{ color: AMBER }}>{k}</span> {v}</Ok></Reveal>
        ))}
        <Reveal at={S(29)}><span style={{ color: GREEN }}>receipt written for plan acf8e8dc1cbd</span></Reveal>
      </Term>
    </Frame>
  );
};

const Launch: React.FC = () => (
  <Frame dur={scenes[5]} tag="Gate 2 · production" title="No receipt, no launch. Then it checks what production really serves.">
    <Reveal at={6} style={{ fontFamily: mono, fontSize: 32, marginBottom: 22 }}><span style={{ color: AMBER }}>❯ </span><Type text="yes" start={6} cps={8} /> <span style={{ color: DIM }}>(human approves launch at 10%)</span></Reveal>
    <Reveal at={S(3.5)}>
      <Term style={{ fontSize: 27 }}>
        <div style={{ color: DIM }}>12:47 PM · fx launch</div>
        <div><Ok>production experiment 2241 running, rollout 10%</Ok></div>
        <div><Ok><span style={{ color: AMBER }}>34 of 290 probes enrolled (11.7%, planned 10%)</span>: control 18 / show_bar 16</Ok></div>
        <div style={{ color: DIM }}>transient flagsmith eval probes: no identities stored, no exposures sent</div>
        <div>rollback: <span style={{ color: AMBER }}>fx finish --env production --decision control --approve acf8e8dc1cbd</span></div>
      </Term>
    </Reveal>
    <Reveal at={S(14)} style={{ marginTop: 24, fontFamily: mono, fontSize: 26, color: DIM }}>Afterwards it rolled back as promised: 300 of 300 probes get control. The agent made no winner claim.</Reveal>
  </Frame>
);

const Numbers: React.FC = () => (
  <Frame dur={scenes[6]} tag="Numbers, from the real run" title="776,469 tokens, $0.28, 14 model calls">
    <Reveal at={6}>
      <Term style={{ fontSize: 27 }}>
        <div style={{ color: DIM }}>/cost: input 34 · output 5,854 · cache read 734,757 · cache write 35,824</div>
        <div style={{ color: DIM }}>one interactive session, 3 human messages, 1 min of model time</div>
      </Term>
    </Reveal>
    <Reveal at={S(6)} style={{ marginTop: 24 }}>
      <Term style={{ fontSize: 27 }}>
        <div style={{ color: AMBER }}>Benchmark: 12 headless runs, medians, 9 checks</div>
        <div>shop  with skill 9/9 · 0.53M tokens · $0.24   without 7/9 · 2.76M · $0.69</div>
        <div>login with skill 9/9 · 0.59M tokens · $0.26   without 6/9 · 1.99M · $0.53</div>
      </Term>
    </Reveal>
    <Reveal at={S(12)} style={{ marginTop: 22, fontFamily: serif, fontSize: 36, color: INK, maxWidth: 1500 }}>
      Honest caveat: the agent without the skill also fixed the visitor-id bug (6 of 6). The skill's edge is experiment quality (value metric, keyed variants, guardrail) and tokens. Small n, our grader.
    </Reveal>
  </Frame>
);

const Outro: React.FC = () => (
  <Frame dur={scenes[7]} tag="Built for the experimentation-skill slot" title="github.com/Akshats-git/flagsmith-experiment-designer">
    <Reveal at={6} style={{ fontFamily: mono, fontSize: 28, color: DIM }}>Verified on Flagsmith Cloud and self-hosted · 13 unit + 24 e2e checks in CI</Reveal>
  </Frame>
);

export const Demo: React.FC = () => {
  const comps = [Hook, Prompt, Plan, Build, Rehearse, Launch, Numbers, Outro];
  let at = 0;
  return (
    <AbsoluteFill style={{ background: BG }}>
      {comps.map((C, i) => {
        const from = at; at += scenes[i];
        return <Sequence key={i} from={from} durationInFrames={scenes[i]}><C /></Sequence>;
      })}
      <div style={{ position: "absolute", bottom: 26, left: 110, right: 110, fontFamily: mono, fontSize: 19, color: DIM }}>
        Replay: typeset from the recorded tool output of the real run (docs/demo-run.md). Not a live screen capture; waits shortened.
      </div>
    </AbsoluteFill>
  );
};
