"""Compare the browser engine (sim.js) with neuroresp.simulate_respiration.

Run from the website repository with neuroresp's environment, for example:

    uv run --project ~/github/neuroresp python explainers/breathing-simulator/_parity/check.py

The cases switch off random variation and sensor noise, because NumPy's random
generator cannot be reproduced in JavaScript. Every remaining output should match.
"""

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from neuroresp import simulate_respiration

HERE = Path(__file__).resolve().parent
TOLERANCE = 2e-3  # maximum absolute difference as a fraction of the channel's range

BASE = dict(
    duration_s=40.0, fs=100.0, rate_bpm=14.0, rate_sd_bpm=0.0, vt_cv=0.0, noise_level=0.0,
    mayer_amp_bpm=0.0, sigh_times_s=[8.0], hold_intervals_s=[[18.0, 6.0]], hold_phase="peak",
    swallow_times_s=[33.0], loose_intervals_s=[[27.0, 3.0]], belt_clip_quantile=0.92,
    mri_tr_s=2.0, seed=0,
)
CASES = [dict(BASE, model="mechanics", preset=name) for name in (
    "quiet_rest", "seated_rest", "mild_bronchoconstriction", "moderate_bronchoconstriction")]
CASES.append(dict(BASE, model="analytic", swallow_times_s=[]))
QUIET = dict(BASE, sigh_times_s=[], hold_intervals_s=[], swallow_times_s=[], loose_intervals_s=[])
for name in ("slow_deep", "fast_stressed", "healthy_ageing", "restrictive_stiff", "air_trapping", "nrem_sleep", "rem_sleep"):
    CASES.append(dict(QUIET, model="mechanics", preset=name, rate_bpm=None, vt_l=None, rsa_amp_bpm=None))
CASES.append(dict(QUIET, model="mechanics", preset="cheyne_stokes", duration_s=110.0, rate_bpm=None, vt_l=None, rsa_amp_bpm=None))
CASES.append(dict(QUIET, model="mechanics", preset="obstructive_apnoea", duration_s=90.0, rate_bpm=None, vt_l=None, rsa_amp_bpm=None))
CASES.append(dict(QUIET, model="mechanics", preset="quiet_rest", obstructive_intervals_s=[[12.0, 10.0]]))
CASES.append(dict(BASE, model="mechanics", preset="quiet_rest", peak_pmus_cmh2o=6.0, hold_phase="trough",
                  hold_intervals_s=[[18.0, 4.0]], rate_bpm=20.0, mri_tr_s=1.0))

PAIRS = {
    "flow": "flow_l_s", "volume": "rip_volume", "pressure": "nasal_pressure", "belt": "ac_belt",
    "mriVol": "mri_vol_pe_mm", "mriSub": "mri_subtr_pe_mm", "ecg": "ecg", "pmus": "pmus_cmh2o",
    "rc": "rip_chest_volume", "ab": "rip_abdomen_volume", "ppg": "ppg",
    "capno": "capnogram_mmhg", "therm": "thermistor", "imped": "thoracic_impedance",
    "megAp": "meg_chpi_ap_mm", "megPitch": "meg_chpi_pitch_deg", "bold": "bold_rv_rrf",
}


def to_python(case):
    kwargs = dict(case)
    for key in ("hold_intervals_s", "loose_intervals_s", "obstructive_intervals_s"):
        if key not in kwargs:
            continue
        kwargs[key] = tuple(tuple(pair) for pair in kwargs[key])
    for key in ("sigh_times_s", "swallow_times_s"):
        kwargs[key] = tuple(kwargs[key])
    if kwargs["model"] == "analytic":
        kwargs.pop("swallow_times_s")
    return kwargs


def main():
    js = json.loads(subprocess.run(
        ["node", str(HERE / "dump.mjs")], input=json.dumps(CASES), capture_output=True, text=True, check=True,
    ).stdout)
    worst = 0.0
    for case, out in zip(CASES, js):
        sim = simulate_respiration(**to_python(case))
        label = f"{case['model']}:{case.get('preset') or '-'}" + (" fixed-effort trough" if "peak_pmus_cmh2o" in case else "")
        cells = []
        for js_key, py_key in PAIRS.items():
            if js_key not in out or py_key not in sim:
                continue
            a, b = np.asarray(out[js_key]), np.asarray(sim[py_key])
            if a.shape != b.shape:
                print(f"{label}: {js_key} length {a.shape} vs {b.shape}")
                worst = np.inf
                continue
            err = float(np.max(np.abs(a - b)) / max(np.ptp(b), 1e-9))
            worst = max(worst, err)
            cells.append(f"{js_key} {err:.1e}")
        rail_py = sim["belt_upper_rail"]
        if (rail_py is None) != (out["rail"] is None):
            print(f"{label}: clipping rail present in one engine only")
            worst = np.inf
        print(f"{label:42s} " + "  ".join(cells))
    print(f"\nLargest relative difference: {worst:.2e} (tolerance {TOLERANCE:.0e})")
    sys.exit(0 if worst <= TOLERANCE else 1)


if __name__ == "__main__":
    main()

