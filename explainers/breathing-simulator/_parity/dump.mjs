// Run the JavaScript engine on parity cases read from stdin and print the outputs as JSON.
// Used by check.py; not part of the published page.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const BreathSim = createRequire(import.meta.url)(join(here, "..", "sim.js"));
const cases = JSON.parse(readFileSync(0, "utf8"));
const keys = ["flow", "volume", "pressure", "belt", "mriVol", "mriSub", "ecg", "pmus", "rc", "ab", "ppg",
  "capno", "therm", "imped", "megAp", "megPitch", "bold"];
const out = cases.map((c) => {
  const sim = BreathSim.simulate(c);
  const row = { rail: sim.rail, breaths: sim.truth ? sim.truth.length : sim.records.length };
  for (const k of keys) if (sim[k]) row[k] = Array.from(sim[k]);
  return row;
});
process.stdout.write(JSON.stringify(out));

