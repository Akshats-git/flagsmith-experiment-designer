import React from "react";
import { AbsoluteFill, Sequence, Html5Audio, staticFile, interpolate, spring, useCurrentFrame, Easing } from "remotion";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";
import { loadFont as loadSerif } from "@remotion/google-fonts/Fraunces";
import { loadFont as loadSans } from "@remotion/google-fonts/Inter";
import narration from "./narration.json";

const mono = loadMono("normal", { weights: ["400", "600"] }).fontFamily;
const serif = loadSerif("normal", { weights: ["500", "600"] }).fontFamily;
const sans = loadSans("normal", { weights: ["400", "500", "600"] }).fontFamily;

const BG = "#fbfaf6", INK = "#1a1a17", DIM = "#6f6b60", LINE = "#e4e0d4", CARD = "#ffffff", CODE = "#f4f2ea";
const GREEN = "#0f6b4f", GREENBG = "#e6f2ec", AMBER = "#b45309", AMBERBG = "#fdf0dd", RED = "#b42318", REDBG = "#fdeceb";
const FPS = 30, LEAD = 24, GAP = 13, TAIL = 26;
const fr = (s: number) => Math.round(s * FPS);

type Sent = { text: string; file: string; dur: number };
const scenes = (narration as Sent[][]).map((ss) => {
  let t = LEAD;
  const starts = ss.map((s) => { const a = t; t += fr(s.dur) + GAP; return a; });
  return { ss, starts, dur: t - GAP + TAIL };
});
const offsets = scenes.reduce<number[]>((a, s, i) => [...a, (a[i - 1] ?? 0) + (i ? scenes[i - 1].dur : 0)], []).map((_, i) => scenes.slice(0, i).reduce((x, s) => x + s.dur, 0));
export const TOTAL = scenes.reduce((a, s) => a + s.dur, 0);

const ease = Easing.out(Easing.cubic);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const Pop: React.FC<{ at: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ at, children, style }) => {
  const f = useCurrentFrame();
  const o = interpolate(f, [at, at + 10], [0, 1], { ...clamp, easing: ease });
  const y = interpolate(f, [at, at + 14], [18, 0], { ...clamp, easing: ease });
  return <div style={{ opacity: o, transform: `translateY(${y}px)`, ...style }}>{children}</div>;
};
const Type: React.FC<{ text: string; start: number; frames: number }> = ({ text, start, frames }) => {
  const f = useCurrentFrame();
  const n = Math.floor(interpolate(f, [start, start + frames], [0, text.length], clamp));
  return <>{text.slice(0, n)}<span style={{ opacity: Math.floor(f / 15) % 2 ? 0 : 1, color: GREEN }}>▍</span></>;
};
const Card: React.FC<{ children: React.ReactNode; tone?: "plain" | "good" | "warn" | "bad"; style?: React.CSSProperties }> = ({ children, tone = "plain", style }) => {
  const c = { plain: [LINE, CARD], good: ["#b7d9c9", GREENBG], warn: ["#efcf9f", AMBERBG], bad: ["#f1b9b3", REDBG] }[tone];
  return <div style={{ border: `1.5px solid ${c[0]}`, background: c[1], borderRadius: 18, padding: "26px 32px", boxShadow: "0 1px 0 rgba(0,0,0,.03), 0 10px 28px -16px rgba(40,30,10,.18)", ...style }}>{children}</div>;
};
const Mono: React.FC<{ children: React.ReactNode; size?: number; color?: string; style?: React.CSSProperties }> = ({ children, size = 28, color = INK, style }) => (
  <div style={{ fontFamily: mono, fontSize: size, lineHeight: 1.5, color, ...style }}>{children}</div>
);
const Tick: React.FC = () => <span style={{ color: GREEN, fontWeight: 600 }}>✓ </span>;
const Gate: React.FC<{ at: number; label: string }> = ({ at, label }) => {
  const f = useCurrentFrame();
  const s = spring({ frame: f - at, fps: FPS, config: { damping: 14, stiffness: 140 } });
  return <div style={{ display: "inline-flex", gap: 12, alignItems: "center", fontFamily: sans, fontWeight: 600, fontSize: 28, color: "#fff", background: GREEN, borderRadius: 999, padding: "14px 28px", transform: `scale(${interpolate(s, [0, 1], [0.6, 1])})`, opacity: Math.min(1, s * 2) }}>● {label}</div>;
};

const STEPS = ["Problem", "Prompt", "Plan", "Build", "Rehearse", "Launch", "Numbers", "Repo"];
const Chrome: React.FC<{ i: number; eyebrow: string; title: string; children: React.ReactNode; left?: React.ReactNode }> = ({ i, eyebrow, title, children, left }) => {
  const sc = scenes[i]; const f = useCurrentFrame();
  const fade = interpolate(f, [0, 10, sc.dur - 10, sc.dur], [0, 1, 1, 0], clamp);

  return (
    <AbsoluteFill style={{ background: BG, opacity: fade }}>
      <div style={{ position: "absolute", top: 40, left: 90, right: 90, display: "flex", justifyContent: "space-between", alignItems: "center", fontFamily: sans }}>
        <div style={{ fontWeight: 600, fontSize: 24, color: INK }}>Flagsmith Experiment Designer</div>
        <div style={{ display: "flex", gap: 10 }}>
          {STEPS.map((s, k) => (
            <div key={s} style={{ fontSize: 18, fontWeight: 500, padding: "6px 14px", borderRadius: 999, color: k === i ? "#fff" : DIM, background: k === i ? INK : "transparent", border: `1px solid ${k === i ? INK : LINE}` }}>{s}</div>
          ))}
        </div>
      </div>
      <div style={{ position: "absolute", top: 130, left: 90, width: 640 }}>
        <div style={{ fontFamily: sans, fontWeight: 600, fontSize: 22, letterSpacing: 3, textTransform: "uppercase", color: GREEN }}>{eyebrow}</div>
        <div style={{ fontFamily: serif, fontWeight: 500, fontSize: 66, lineHeight: 1.08, color: INK, margin: "18px 0 28px" }}>{title}</div>
        {left}
      </div>
      <div style={{ position: "absolute", top: 130, left: 800, right: 90, display: "flex", flexDirection: "column", gap: 20 }}>{children}</div>
      <div style={{ position: "absolute", left: 90, right: 90, bottom: 56, minHeight: 130, background: CARD, border: `1.5px solid ${LINE}`, borderRadius: 20, padding: "26px 36px", display: "flex", alignItems: "center", boxShadow: "0 12px 30px -18px rgba(40,30,10,.25)" }}>
        {sc.ss.map((s, j) => {
          const a = sc.starts[j]; const b = a + fr(s.dur) + GAP;
          const o = interpolate(f, [a - 2, a + 6, b - 6, b], [0, 1, 1, 0], clamp);
          return <div key={j} style={{ position: "absolute", left: 36, right: 36, fontFamily: sans, fontWeight: 500, fontSize: 38, lineHeight: 1.3, color: INK, opacity: o }}>{s.text}</div>;
        })}
      </div>
      <div style={{ position: "absolute", bottom: 18, right: 90, fontFamily: sans, fontSize: 16, color: DIM }}>Replay typeset from the recorded run (docs/demo-run.md). Not a live screen capture.</div>
      
    </AbsoluteFill>
  );
};
const Hook: React.FC = () => { const st = scenes[0].starts; return (
  <Chrome i={0} eyebrow="The problem" title="Most A/B tests fail before the first visitor.">
    <Pop at={st[2]}><Card tone="bad">
      <div style={{ fontFamily: sans, fontWeight: 600, fontSize: 24, color: RED }}>REHEARSAL REFUSED · Flagsmith Cloud, scripted run</div>
      <div style={{ display: "flex", gap: 60, marginTop: 18 }}>
        <div><div style={{ fontFamily: serif, fontSize: 120, lineHeight: 1, color: INK }}>400</div><div style={{ fontFamily: sans, fontSize: 24, color: DIM }}>identities seen</div></div>
        <div><div style={{ fontFamily: serif, fontSize: 120, lineHeight: 1, color: INK }}>200</div><div style={{ fontFamily: sans, fontSize: 24, color: DIM }}>real visitors</div></div>
        <div><div style={{ fontFamily: serif, fontSize: 120, lineHeight: 1, color: RED }}>0</div><div style={{ fontFamily: sans, fontSize: 24, color: DIM }}>conversions joined</div></div>
      </div>
    </Card></Pop>
    <Pop at={st[3]}><Card tone="good"><div style={{ fontFamily: serif, fontSize: 54, color: GREEN }}>Measure twice, launch once.</div></Card></Pop>
  </Chrome>); };

const Prompt: React.FC = () => { const sc = scenes[1]; return (
  <Chrome i={1} eyebrow="One sentence" title="The whole ask">
    <Pop at={sc.starts[1] - 10}><Card style={{ background: CODE }}>
      <Mono size={34}><span style={{ color: GREEN }}>❯ </span><Type text="A/B test the free-shipping progress bar in the cart: does showing shoppers how close they are to free shipping raise completed orders? Rehearse in Development, then launch to 10% of Production." start={sc.starts[1]} frames={fr(sc.ss[1].dur) - 20} /></Mono>
    </Card></Pop>
    <Pop at={sc.starts[0]}><Mono size={24} color={DIM}>Claude Code · Sonnet 5.5 · Flagsmith Cloud</Mono></Pop>
  </Chrome>); };

const Plan: React.FC = () => { const st = scenes[2].starts; return (
  <Chrome i={2} eyebrow="Gate 1" title="It reads the code, then shows a plan" left={<Pop at={st[4]}><Gate at={st[4]} label="I approve the plan" /></Pop>}>
    <Pop at={st[1]}><Card tone="warn"><Mono size={26}><b>Bug found</b> · the visitor id is a new random value on every request and is never saved.</Mono><Mono size={26} color={GREEN}>→ fixed: the server now sets a uid cookie</Mono></Card></Pop>
    <Pop at={st[2]}><Card>
      <Mono size={26} color={GREEN} style={{ fontWeight: 600 }}>Plan acf8e8dc1cbd</Mono>
      <Mono size={26}>flag cart_progress_bar · control / show_bar · 50/50</Mono>
      <Mono size={26}>primary: order_placed (the shop's own event)</Mono>
      <Mono size={26}>value: mean order amount · guardrail: payment_failed</Mono>
    </Card></Pop>
    <Pop at={st[3]}><Card tone="warn"><Mono size={28}>3,763 visitors per arm → <b style={{ color: AMBER }}>about 189 days</b> at 10%</Mono><Mono size={24} color={DIM}>"The 30% baseline is a guess."</Mono></Card></Pop>
  </Chrome>); };

const Build: React.FC = () => { const st = scenes[3].starts; return (
  <Chrome i={3} eyebrow="Build" title="Flag, variants and experiment, at 0%">
    <Pop at={st[0]}><Card>
      {["preflight: Development and Production warehouses connected", "flag cart_progress_bar created, variant show_bar keyed", "experiment created at 0%, 3 metrics registered"].map((t, k) => (
        <Pop key={t} at={st[0] + k * 22}><Mono size={27}><Tick />{t}</Mono></Pop>))}
    </Card></Pop>
    <Pop at={st[1]}><Card>
      <Mono size={27}><Tick />app instrumented: flags.js and server.js</Mono>
      <Mono size={27}><Tick />lint passes</Mono>
    </Card></Pop>
  </Chrome>); };

const Rehearse: React.FC = () => { const st = scenes[4].starts; const f = useCurrentFrame();
  const t = Math.round(interpolate(f, [st[0], st[3] + 60], [0, 88], clamp));
  const rows: [string, string, number][] = [
    ["app_errors", "0 failed of 596 requests", 1], ["both_arms_exposed", "control 91 / show_bar 109", 1],
    ["identity_stable", "200 identities for 200 visitors", 2], ["exposure_precise", "0 of 50 bystanders exposed", 2],
    ["conversions_join", "order_placed 87, value, guardrail 9", 3]];
  return (
  <Chrome i={4} eyebrow="fx rehearse · Development" title="Pass only if Flagsmith's own data agrees">
    <Pop at={st[0]}><Card>
      <Mono size={22} color={DIM}>real app · synthetic shoppers · 12:35 PM · {String(t).padStart(2, "0")} s of 88 s (waits shortened)</Mono>
      <div style={{ height: 14 }} />
      {rows.map(([k, v, s], i) => (<Pop key={k} at={st[s] + (i % 2) * 18}><Mono size={27}><Tick /><span style={{ color: GREEN }}>{k}</span> {v}</Mono></Pop>))}
    </Card></Pop>
    <Pop at={st[3] + 70}><Card tone="good"><Mono size={28} color={GREEN} style={{ fontWeight: 600 }}>receipt written for plan acf8e8dc1cbd</Mono></Card></Pop>
  </Chrome>); };

const Launch: React.FC = () => { const st = scenes[5].starts; const f = useCurrentFrame();
  const w = interpolate(f, [st[2], st[2] + 60], [0, 11.7], { ...clamp, easing: ease });
  return (
  <Chrome i={5} eyebrow="Gate 2 · Production" title="No receipt, no launch" left={<Pop at={st[1]}><Gate at={st[1]} label="I approve launch at 10%" /></Pop>}>
    <Pop at={st[1] + 10}><Card><Mono size={26}><Tick />experiment 2241 running, rollout 10%</Mono></Card></Pop>
    <Pop at={st[2]}><Card tone="good">
      <Mono size={28}><Tick />live check: <b>34 of 290</b> probes enrolled (11.7%)</Mono>
      <div style={{ height: 18, background: "#d9e8e0", borderRadius: 9, margin: "14px 0 10px", overflow: "hidden" }}><div style={{ width: `${w * 6}%`, maxWidth: "100%", height: "100%", background: GREEN }} /></div>
      <Mono size={22} color={DIM}>control 18 / show_bar 16 · probes store no identities and send no exposures</Mono>
    </Card></Pop>
    <Pop at={st[3]}><Card style={{ background: CODE }}><Mono size={23} color={DIM}>rollback</Mono><Mono size={25}>fx finish --env production --decision control --approve acf8e8dc1cbd</Mono><Mono size={23} color={GREEN}>afterwards: 300 of 300 probes get control</Mono></Card></Pop>
  </Chrome>); };

const Count: React.FC<{ to: number; at: number }> = ({ to, at }) => { const f = useCurrentFrame();
  return <>{Math.round(interpolate(f, [at, at + 45], [0, to], { ...clamp, easing: ease })).toLocaleString("en-US")}</>; };
const Bars: React.FC<{ at: number }> = ({ at }) => { const f = useCurrentFrame();
  const rows: [string, number, number][] = [["Shop", 0.53, 2.76], ["Login", 0.59, 1.99]];
  return <div style={{ fontFamily: sans }}>
    {rows.map(([n, a, b], i) => { const g = interpolate(f, [at + i * 12, at + 40 + i * 12], [0, 1], { ...clamp, easing: ease }); return (
      <div key={n} style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 22, color: DIM, marginBottom: 6 }}>{n} scenario · total tokens (median of 3 runs)</div>
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 6 }}><div style={{ width: `${(a / 2.76) * 520 * g}px`, height: 26, background: GREEN, borderRadius: 6 }} /><span style={{ fontSize: 24, fontWeight: 600 }}>{a}M with skill</span></div>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}><div style={{ width: `${(b / 2.76) * 520 * g}px`, height: 26, background: "#c9c3b2", borderRadius: 6 }} /><span style={{ fontSize: 24, color: DIM }}>{b}M without</span></div>
      </div>); })}
  </div>; };
const Numbers: React.FC = () => { const st = scenes[6].starts; return (
  <Chrome i={6} eyebrow="Numbers from the real run" title="Small run, small bill" left={<Pop at={st[2]}><div style={{ fontFamily: sans, fontSize: 26, color: DIM, lineHeight: 1.4 }}>Honest note: the agent without the skill also fixed the visitor id bug. The edge is the experiment's quality and the tokens. Small sample, our own grader.</div></Pop>}>
    <Pop at={st[0]}><Card>
      <div style={{ fontFamily: serif, fontSize: 130, lineHeight: 1, color: INK }}><Count to={776469} at={st[0]} /></div>
      <div style={{ fontFamily: sans, fontSize: 26, color: DIM, marginTop: 8 }}>tokens in the demo run · $0.28 · 14 model calls · output only 5,854</div>
    </Card></Pop>
    <Pop at={st[1]}><Card><Bars at={st[1]} /></Card></Pop>
  </Chrome>); };

const Outro: React.FC = () => { const st = scenes[7].starts; return (
  <Chrome i={7} eyebrow="Open source" title="Try it, read it, break it">
    <Pop at={st[0]}><Card tone="good"><div style={{ fontFamily: mono, fontSize: 32, color: GREEN, fontWeight: 600 }}>github.com/Akshats-git/flagsmith-experiment-designer</div>
      <div style={{ fontFamily: sans, fontSize: 26, color: DIM, marginTop: 14 }}>Verified on Flagsmith Cloud and self-hosted · 13 unit and 24 end-to-end checks in CI</div></Card></Pop>
  </Chrome>); };

export const Demo: React.FC = () => {
  const comps = [Hook, Prompt, Plan, Build, Rehearse, Launch, Numbers, Outro];
  return (
    <AbsoluteFill style={{ background: BG }}>
      {comps.map((C, i) => (
        <Sequence key={i} from={offsets[i]} durationInFrames={scenes[i].dur}>
          <C />
          {scenes[i].ss.map((s, j) => (<Sequence key={j} from={scenes[i].starts[j]}><Html5Audio src={staticFile(s.file)} /></Sequence>))}
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
