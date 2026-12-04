// Compare the live engine (stream.js) with the batch engine (sim.js) on settings without
// random variation, noise or events. Run with: node explainers/breathing-simulator/_parity/stream_check.mjs
// The lung and belt must match exactly. ECG is reported only: the live engine centres the
// ECG on a rolling 30 s volume floor because it cannot see the whole run in advance.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const BreathSim = require(join(here, "..", "sim.js"));
globalThis.BreathSim = BreathSim;
const LiveStream = require(join(here, "..", "stream.js"));

const presets = ["quiet_rest", "seated_rest", "mild_bronchoconstriction", "moderate_bronchoconstriction"];
const keys = [["flow", "flow"], ["volume", "vol"], ["pmus", "pmus"], ["rc", "rc"], ["ab", "ab"], ["pressure", "pres"], ["belt", "belt"], ["capno", "capno"], ["therm", "therm"]];
let worst = 0;
for (const preset of presets) {
  const batch = BreathSim.simulate({
    model: "mechanics", preset, duration_s: 40, fs: 100, rate_sd_bpm: 0, vt_cv: 0, noise_level: 0,
    mayer_amp_bpm: 0, belt_clip_quantile: null, seed: 0,
  });
  const live = new LiveStream(Object.assign({}, batch.params, { hold_len: 6, hold_phase: "peak" }));
  live.advanceTo(40);
  const n = 3500;
  const cells = [];
  for (const [bk, lk] of keys) {
    let err = 0, lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) {
      const b = batch[bk][i];
      err = Math.max(err, Math.abs(b - live[lk].get(i)));
      lo = Math.min(lo, b); hi = Math.max(hi, b);
    }
    const rel = err / Math.max(hi - lo, 1e-9);
    worst = Math.max(worst, rel);
    cells.push(bk + " " + rel.toExponential(1));
  }
  let eerr = 0, elo = Infinity, ehi = -Infinity;
  for (let i = 0; i < 17000; i++) {
    const b = batch.ecg[i];
    eerr = Math.max(eerr, Math.abs(b - live.ecg.get(i)));
    elo = Math.min(elo, b); ehi = Math.max(ehi, b);
  }
  const erel = eerr / (ehi - elo);
  cells.push("(ecg " + erel.toExponential(1) + ")");
  console.log(preset.padEnd(30), cells.join("  "));
}
console.log("Largest relative difference:", worst.toExponential(2));
process.exit(worst <= 1e-6 ? 0 : 1);

