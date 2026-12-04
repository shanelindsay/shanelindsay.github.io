/*
 * Breathing simulator engine.
 * JavaScript port of neuroresp's simulate_respiration: the analytic and
 * mechanics breathing engines and the coupled sensor layer.
 * Source: https://github.com/shanelindsay/neuroresp (MIT licence).
 * Python remains the reference; _parity/check.py compares the two.
 */
(function (root) {
  "use strict";

  var PRESETS = {
    quiet_rest: {
      resistance_cmh2o_s_l: 2.6, rohrer_k2: 1.5, compliance_l_cmh2o: 0.072,
      exp_resistance_ratio: 1.0, volume_resistance_slope: 0.0, glottic_braking: 5.4,
      braking_tau_s: 0.34, rc_fraction: 0.40, rc_ab_lag_s: -0.16, ar1_phi: 0.35,
      drift_amp_frac: 0.06, post_sigh_pause_s: 0.50, post_sigh_scale: 0.85
    },
    seated_rest: {
      resistance_cmh2o_s_l: 2.6, rohrer_k2: 1.5, compliance_l_cmh2o: 0.072,
      exp_resistance_ratio: 1.0, volume_resistance_slope: 0.0, glottic_braking: 5.4,
      braking_tau_s: 0.34, rc_fraction: 0.60, rc_ab_lag_s: 0.06, ar1_phi: 0.35,
      drift_amp_frac: 0.06, post_sigh_pause_s: 0.50, post_sigh_scale: 0.85
    },
    mild_bronchoconstriction: {
      resistance_cmh2o_s_l: 7.5, rohrer_k2: 2.5, compliance_l_cmh2o: 0.10,
      exp_resistance_ratio: 1.35, volume_resistance_slope: 1.10, glottic_braking: 1.0,
      braking_tau_s: 0.32, rc_fraction: 0.48, rc_ab_lag_s: -0.22, ar1_phi: 0.35,
      drift_amp_frac: 0.06, post_sigh_pause_s: 0.50, post_sigh_scale: 0.85
    },
    moderate_bronchoconstriction: {
      resistance_cmh2o_s_l: 10.5, rohrer_k2: 3.0, compliance_l_cmh2o: 0.10,
      exp_resistance_ratio: 1.45, volume_resistance_slope: 2.10, glottic_braking: 0.0,
      braking_tau_s: 0.23, rc_fraction: 0.55, rc_ab_lag_s: -0.28, ar1_phi: 0.35,
      drift_amp_frac: 0.06, post_sigh_pause_s: 0.50, post_sigh_scale: 0.85
    }
  };
  var MECH_KEYS = Object.keys(PRESETS.quiet_rest);

  // Python's round() rounds halves to the nearest even integer.
  function pyRound(x) {
    var f = Math.floor(x), d = x - f;
    if (d > 0.5) return f + 1;
    if (d < 0.5) return f;
    return f % 2 === 0 ? f : f + 1;
  }

  function makeRng(seed) {
    var s = (seed >>> 0) ^ 0x9e3779b9, spare = null;
    function uniform() {
      s = (s + 0x6d2b79f5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    function normal() {
      if (spare !== null) { var keep = spare; spare = null; return keep; }
      var u, v, r;
      do { u = uniform() * 2 - 1; v = uniform() * 2 - 1; r = u * u + v * v; } while (r >= 1 || r === 0);
      var m = Math.sqrt(-2 * Math.log(r) / r);
      spare = v * m;
      return u * m;
    }
    return { uniform: uniform, normal: normal };
  }

  function clockGrid(duration, rate) {
    var m = Math.ceil(duration * rate), out = [];
    for (var i = 0; i < m; i++) { var t = i / rate; if (t < duration) out.push(t); }
    return Float64Array.from(out);
  }

  // np.interp for ascending query points: clamps at both ends.
  function interp(xq, xp, fp) {
    var out = new Float64Array(xq.length), j = 0, last = xp.length - 1;
    for (var i = 0; i < xq.length; i++) {
      var x = xq[i];
      if (x <= xp[0]) { out[i] = fp[0]; continue; }
      if (x >= xp[last]) { out[i] = fp[last]; continue; }
      if (xp[j] > x) j = 0;
      while (j < last - 1 && xp[j + 1] <= x) j++;
      var x0 = xp[j], x1 = xp[j + 1];
      out[i] = x1 === x0 ? fp[j] : fp[j] + (fp[j + 1] - fp[j]) * (x - x0) / (x1 - x0);
    }
    return out;
  }

  function searchLeft(arr, v) {
    var lo = 0, hi = arr.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (arr[mid] < v) lo = mid + 1; else hi = mid; }
    return lo;
  }

  function quantile(arr, q) {
    var s = Float64Array.from(arr).sort(), pos = q * (s.length - 1), lo = Math.floor(pos);
    var hi = Math.min(lo + 1, s.length - 1);
    return s[lo] + (s[hi] - s[lo]) * (pos - lo);
  }

  function median(arr) {
    if (!arr.length) return NaN;
    var s = Float64Array.from(arr).sort(), m = s.length >> 1;
    return s.length % 2 ? s[m] : 0.5 * (s[m - 1] + s[m]);
  }

  function clip(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }

  function windows(intervals, duration, fs, name) {
    var tol = 1e-9, msg = name + " must contain non-overlapping (start, duration) pairs in the run";
    var iv = intervals.map(function (p) { return [Number(p[0]), Number(p[1])]; })
      .sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    iv.forEach(function (p) {
      if (!isFinite(p[0]) || !isFinite(p[1]) || p[0] < 0 || p[1] <= 0 || p[0] + p[1] > duration + tol) throw new Error(msg);
    });
    for (var i = 1; i < iv.length; i++) if (iv[i - 1][0] + iv[i - 1][1] > iv[i][0] + tol) throw new Error(msg);
    var w = [];
    iv.forEach(function (p) {
      var start = pyRound(p[0] * fs), end = pyRound((p[0] + p[1]) * fs);
      if (end <= start) throw new Error(name + " intervals must span at least one sample");
      if (w.length && start <= w[w.length - 1][1]) w[w.length - 1][1] = end; else w.push([start, end]);
    });
    return w;
  }

  // ---------------------------------------------------------------------
  // Lung and chest-wall mechanics (neuroresp/_mechanics.py)
  // ---------------------------------------------------------------------

  function effectiveResistance(dp, v, r1, er, vs, gb) {
    var rp = dp >= 0 ? r1 : r1 * er;
    if (vs === 0 && (dp >= 0 || gb === 0)) return rp;
    var vp = v > 0 ? v : 0, f = 1 + vs * Math.exp(-vp / 0.22);
    if (dp < 0 && gb > 0) { var v2 = vp * vp; f += gb * (v2 / (v2 + 0.24 * 0.24)); }
    return rp * f;
  }

  function flowFromState(pm, v, invC, r1, r2, er, vs, gb) {
    var dp = pm - v * invC;
    if (dp === 0) return 0;
    var re = effectiveResistance(dp, v, r1, er, vs, gb), a = Math.abs(dp);
    var mag = 2 * a / (re + Math.sqrt(re * re + 4 * r2 * a));
    return dp > 0 ? mag : -mag;
  }

  function inspiratoryShape(u) { return 0.5 * (1 - Math.cos(Math.PI * Math.pow(u, 0.68))); }

  function driveValue(elapsed, ti, te, pmax, btau) {
    if (elapsed <= 0 || elapsed >= ti + te || pmax <= 0) return 0;
    if (elapsed <= ti) return pmax * inspiratoryShape(elapsed / ti);
    if (btau <= 0 || te <= 0) return 0;
    var s = elapsed - ti, tb = Math.min(te, 2.5 * btau);
    if (s >= tb) return 0;
    return 0.5 * pmax * (1 + Math.cos(Math.PI * s / tb));
  }

  function splitChestWall(volume, flow, fs, rcf, lag) {
    var n = volume.length, rc = new Float64Array(n), ab = new Float64Array(n), i;
    if (lag === 0) {
      for (i = 0; i < n; i++) { rc[i] = rcf * volume[i]; ab[i] = (1 - rcf) * volume[i]; }
      return [rc, ab];
    }
    var gain = rcf * (1 - rcf) * lag, tau = Math.max(0.06, 0.5 * Math.abs(lag));
    var alpha = Math.exp(-(1 / fs) / tau), u = 0;
    rc[0] = rcf * volume[0]; ab[0] = (1 - rcf) * volume[0];
    for (i = 1; i < n; i++) {
      u = alpha * u + (1 - alpha) * gain * 0.5 * (flow[i - 1] + flow[i]);
      rc[i] = rcf * volume[i] + u;
      ab[i] = (1 - rcf) * volume[i] - u;
    }
    return [rc, ab];
  }

  function glotticConductance(closed, fs) {
    var n = closed.length, g = new Float64Array(n), rampN = pyRound(0.06 * fs), any = false, i, k;
    for (i = 0; i < n; i++) { g[i] = closed[i] ? 0 : 1; if (closed[i]) any = true; }
    if (rampN <= 1 || !any) return g;
    for (i = 0; i < n - 1; i++) {
      if (closed[i] && !closed[i + 1]) {
        var r = i + 1, hi = Math.min(n, r + rampN);
        for (k = r; k < hi; k++) {
          if (closed[k]) break;
          var u = (k - r + 0.5) / rampN;
          g[k] = Math.min(g[k], 0.5 * (1 - Math.cos(Math.PI * u)));
        }
      }
    }
    return g;
  }

  function solveLung(pmus, closed, fs, prm, v0) {
    var n = pmus.length, r1 = prm.resistance_cmh2o_s_l, r2 = prm.rohrer_k2, comp = prm.compliance_l_cmh2o;
    var er = prm.exp_resistance_ratio, vs = prm.volume_resistance_slope, gb = prm.glottic_braking;
    var invC = 1 / comp, minTau = Math.min(r1, r1 * er) * comp;
    var sub = Math.max(1, Math.ceil(Math.max(500, 20 / minTau) / fs)), h = (1 / fs) / sub;
    var g = glotticConductance(closed, fs), vol = new Float64Array(n), v = v0 || 0, i, s;
    vol[0] = v;
    for (i = 0; i < n - 1; i++) {
      var g0 = g[i], g1 = g[i + 1];
      if (g0 === 0 && g1 === 0) { vol[i + 1] = v; continue; }
      var p0 = pmus[i], dps = (pmus[i + 1] - p0) / sub, dgs = (g1 - g0) / sub;
      for (s = 0; s < sub; s++) {
        var pa = p0 + dps * s, pmid = pa + 0.5 * dps, pb = pa + dps;
        var ga = g0 + dgs * s, gm = ga + 0.5 * dgs, gbb = ga + dgs;
        var k1 = ga * flowFromState(pa, v, invC, r1, r2, er, vs, gb);
        var k2 = gm * flowFromState(pmid, v + 0.5 * h * k1, invC, r1, r2, er, vs, gb);
        var k3 = gm * flowFromState(pmid, v + 0.5 * h * k2, invC, r1, r2, er, vs, gb);
        var k4 = gbb * flowFromState(pb, v + h * k3, invC, r1, r2, er, vs, gb);
        v += (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
      }
      vol[i + 1] = v;
    }
    var flow = new Float64Array(n), alv = new Float64Array(n);
    for (i = 0; i < n; i++) {
      var dp = pmus[i] - vol[i] * invC;
      alv[i] = vol[i] * invC - pmus[i];
      if (closed[i] || dp === 0) { flow[i] = 0; continue; }
      var re = effectiveResistance(dp, vol[i], r1, er, vs, gb), a = Math.abs(dp);
      flow[i] = g[i] * (dp > 0 ? 1 : -1) * (2 * a / (re + Math.sqrt(re * re + 4 * r2 * a)));
    }
    var split = splitChestWall(vol, flow, fs, prm.rc_fraction, prm.rc_ab_lag_s);
    return { pmus: pmus, flow: flow, volume: vol, alveolar: alv, rc: split[0], ab: split[1] };
  }

  var calibrationCache = {};
  function calibratePeak(vt, period, duty, prm) {
    var key = [vt, period, duty, prm.resistance_cmh2o_s_l, prm.rohrer_k2, prm.compliance_l_cmh2o,
      prm.exp_resistance_ratio, prm.volume_resistance_slope, prm.glottic_braking, prm.braking_tau_s].join("|");
    if (calibrationCache[key] !== undefined) return calibrationCache[key];
    var calFs = 100, ti = period * duty, te = period - ti, cycles = 5;
    var nPer = Math.max(8, pyRound(period * calFs)), nTot = cycles * nPer + 1;
    var unit = new Float64Array(nTot), closed = new Uint8Array(nTot), j, c;
    for (c = 0; c < cycles; c++) for (j = 0; j < nPer; j++) unit[c * nPer + j] = driveValue(j / calFs, ti, te, 1, prm.braking_tau_s);
    var flat = Object.assign({}, prm, { rc_ab_lag_s: 0 });
    function delivered(pmax) {
      var p = new Float64Array(nTot);
      for (var i = 0; i < nTot; i++) p[i] = pmax * unit[i];
      var out = solveLung(p, closed, calFs, flat, 0), lo = Infinity, hi = -Infinity;
      for (i = (cycles - 1) * nPer; i < nTot; i++) { var v = out.volume[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      return hi - lo;
    }
    var lo = 0, hi = Math.max(vt / prm.compliance_l_cmh2o, 1);
    while (delivered(hi) < vt && hi < 500) hi *= 2;
    var result;
    if (delivered(hi) < vt) result = hi;
    else {
      for (var it = 0; it < 40 && hi - lo > 1e-7; it++) {
        var mid = 0.5 * (lo + hi);
        if (delivered(mid) < vt) lo = mid; else hi = mid;
      }
      result = 0.5 * (lo + hi);
    }
    calibrationCache[key] = result;
    return result;
  }

  function phaseAngle(rc, ab, lo, hi) {
    var n = hi - lo, i, mr = 0, ma = 0;
    if (n < 3) return 0;
    for (i = lo; i < hi; i++) { mr += rc[i]; ma += ab[i]; }
    mr /= n; ma /= n;
    var sr = 0, sa = 0, cov = 0, area = 0;
    for (i = lo; i < hi; i++) {
      var r = rc[i] - mr, a = ab[i] - ma;
      sr += r * r; sa += a * a; cov += r * a;
      if (i < hi - 1) area += r * ((ab[i + 1] - ma) - a) - a * ((rc[i + 1] - mr) - r);
    }
    sr = Math.sqrt(sr / n); sa = Math.sqrt(sa / n);
    if (sr <= 1e-12 || sa <= 1e-12) return 0;
    var ang = Math.acos(clip(cov / n / (sr * sa), -1, 1)) * 180 / Math.PI;
    return area >= 0 ? ang : -ang;
  }

  function extractMechanicsTruth(flow, volume, rc, ab, meta, fs, duration) {
    var n = flow.length, onsets = [], records = [], i, k;
    meta.forEach(function (m) {
      var s = m.drive_start, e = Math.min(n - 1, m.drive_end), on = s;
      for (k = s; k <= e; k++) if (flow[k] > 1e-6) { on = k; break; }
      onsets.push(on);
    });
    for (i = 0; i < meta.length; i++) {
      var m = meta[i], endIdx = i + 1 < meta.length ? onsets[i + 1] : m.drive_end;
      if (endIdx > pyRound(duration * fs) || endIdx >= n) continue;
      var startIdx = onsets[i];
      if (endIdx <= startIdx + 3) continue;
      var searchHi = Math.min(endIdx, m.hold_start !== null ? m.hold_start + 1 : endIdx);
      var peakRel = 0, peakQ = -Infinity;
      for (k = startIdx; k <= searchHi; k++) if (flow[k] > peakQ) { peakQ = flow[k]; peakRel = k - startIdx; }
      if (peakQ <= 1e-6) continue;
      var inspEnd, expStart;
      if (m.hold_start !== null) { inspEnd = m.hold_start; expStart = Math.min(endIdx, m.hold_end); }
      else {
        inspEnd = endIdx;
        for (k = startIdx + peakRel; k <= endIdx; k++) if (flow[k] <= 0) { inspEnd = k; break; }
        expStart = inspEnd;
      }
      var peakExp = -Infinity, tPef = 0;
      for (k = expStart; k <= endIdx; k++) if (-flow[k] > peakExp) { peakExp = -flow[k]; tPef = k - expStart; }
      var expEnd = expStart, tptef = NaN;
      if (peakExp > 1e-6) {
        var floor = Math.max(0.02, 0.05 * peakExp);
        for (k = endIdx; k >= expStart; k--) if (-flow[k] >= floor) { expEnd = k; break; }
        tptef = tPef / Math.max(1, endIdx - expStart);
      }
      var vt = 0;
      for (k = startIdx; k < inspEnd; k++) vt += 0.5 * (Math.max(flow[k], 0) + Math.max(flow[k + 1], 0)) / fs;
      records.push({
        start_s: startIdx / fs, insp_end_s: inspEnd / fs, exp_start_s: expStart / fs, exp_end_s: expEnd / fs,
        end_s: endIdx / fs, duration_s: (endIdx - startIdx) / fs, vt_l: vt, is_sigh: m.is_sigh,
        peak_pmus_cmh2o: m.peak_pmus, end_exp_volume_l: volume[endIdx], tptef_te: tptef,
        rc_ab_phase_deg: phaseAngle(rc, ab, startIdx, endIdx + 1)
      });
    }
    return records;
  }

  function mechanicsCore(p, n, holds, sighs, swallows, rng) {
    var fs = p.fs, duty = p.duty_cycle, basePmax;
    if (p.peak_pmus_cmh2o === null || p.peak_pmus_cmh2o === undefined) basePmax = calibratePeak(p.vt_l, 60 / p.rate_bpm, duty, p);
    else basePmax = p.peak_pmus_cmh2o;
    var minimum = Math.max(4, Math.ceil(2 / duty), Math.ceil(3 / (1 - duty)));
    if (60 * fs / p.rate_bpm < minimum) throw new Error("Breath period is too short for the duty cycle and sample rate");
    var pmus = new Float64Array(n + 1), closed = new Uint8Array(n + 1), sighWindows = [], meta = [];
    var queue = holds.map(function (h) { return h.slice(); });
    var start = 0, v0 = 0, sigma = Math.sqrt(Math.log1p(p.vt_cv * p.vt_cv));
    var innov = Math.sqrt(Math.max(0, 1 - p.ar1_phi * p.ar1_phi));
    var zRate = rng.normal(), zAmp = rng.normal(), dRate = rng.normal(), dAmp = rng.normal();
    var prevStart = 0, prevSigh = false, postPause = pyRound(p.post_sigh_pause_s * fs), idx;
    while (start < n) {
      if (start > 0) {
        zRate = p.ar1_phi * zRate + innov * rng.normal();
        zAmp = p.ar1_phi * zAmp + innov * rng.normal();
        var a = Math.exp(-((start / fs) - prevStart) / 50), sOu = Math.sqrt(Math.max(0, 1 - a * a));
        dRate = a * dRate + sOu * rng.normal();
        dAmp = a * dAmp + sOu * rng.normal();
      }
      prevStart = start / fs;
      var rateDrift = p.rate_sd_bpm > 0 ? 1 + 0.5 * p.drift_amp_frac * clip(dRate, -2.5, 2.5) : 1;
      var ampDrift = p.vt_cv > 0 ? 1 + p.drift_amp_frac * clip(dAmp, -2.5, 2.5) : 1;
      var rate = clip(p.rate_bpm * rateDrift + p.rate_sd_bpm * zRate, p.rate_bpm / 4, 60 * fs / minimum);
      var period = Math.max(pyRound(minimum), pyRound(60 * fs / rate));
      var ti = Math.min(period - 2, Math.max(2, pyRound(period * duty))), te = period - ti;
      var holdStart = null, holdEnd = null;
      if (queue.length) {
        var anchor = queue[0][0], stop = queue[0][1];
        if (anchor < start) throw new Error("Hold intervals are too close to fit the requested breath phase");
        var minTi = Math.max(2, pyRound(0.25 * ti), Math.min(ti, pyRound(0.25 * fs)));
        var minTe = Math.max(2, pyRound(0.25 * te), Math.min(te, pyRound(0.25 * fs)));
        if (p.hold_phase === "trough" && anchor <= start + 1.5 * period) {
          queue.shift();
          if (anchor === start && start === 0) { start = stop; continue; }
          var avail = anchor - start;
          if (avail < minTi + minTe) throw new Error("Trough hold is too close to fit inspiration and expiration");
          ti = Math.min(avail - minTe, Math.max(minTi, pyRound(avail * duty)));
          te = avail - ti + (stop - anchor);
        } else if (p.hold_phase === "peak" && anchor <= start + period + ti / 2) {
          queue.shift();
          if (queue.length) {
            var room = queue[0][0] - stop - minTi;
            if (room < minTe) throw new Error("Peak holds are too close to fit expiration and inspiration");
            te = Math.min(te, room);
          }
          if (anchor === start && start === 0) {
            v0 = p.vt_l;
            for (idx = 0; idx < Math.min(stop, n + 1); idx++) closed[idx] = 1;
            start = stop + te;
            continue;
          }
          ti = anchor - start;
          if (ti < minTi) throw new Error("Peak hold is too close to fit inspiration");
          holdStart = anchor; holdEnd = stop;
        }
      }
      var end = holdStart !== null ? holdEnd + te : start + ti + te, sigh = false;
      for (var q = 0; q < sighs.length; q++) if (sighs[q] >= start / fs && sighs[q] < end / fs) sigh = true;
      if (sigh) {
        if (holdStart === null && postPause > 0) {
          var maxExtra = queue.length ? queue[0][0] - end - ti : postPause;
          var extra = Math.max(0, Math.min(postPause, maxExtra));
          te += extra; end += extra;
        }
        sighWindows.push([start / fs, Math.min(end / fs, p.duration_s)]);
      }
      var recovery = prevSigh && !sigh ? p.post_sigh_scale : 1;
      var pmax = basePmax * ampDrift * Math.exp(-0.5 * sigma * sigma + sigma * zAmp) * (sigh ? p.sigh_scale : recovery);
      if (holdStart !== null) {
        for (idx = start; idx < Math.min(holdStart, n + 1); idx++) pmus[idx] = pmax * inspiratoryShape((idx - start) / ti);
        for (idx = holdStart; idx < Math.min(holdEnd, n + 1); idx++) closed[idx] = 1;
      } else {
        var tiS = ti / fs, teS = te / fs;
        for (idx = start; idx < Math.min(end + 1, n + 1); idx++) pmus[idx] = driveValue((idx - start) / fs, tiS, teS, pmax, p.braking_tau_s);
      }
      meta.push({ drive_start: start, drive_peak: start + ti, drive_end: end, hold_start: holdStart, hold_end: holdEnd, peak_pmus: pmax, is_sigh: sigh });
      prevSigh = sigh;
      start = end;
    }
    var swLen = Math.max(1, pyRound(0.6 * fs)), swallowWindows = [];
    swallows.forEach(function (t) {
      var lo = pyRound(t * fs), hi = Math.min(n + 1, lo + swLen);
      for (idx = lo; idx < hi; idx++) closed[idx] = 1;
      swallowWindows.push([lo / fs, hi / fs]);
    });
    var out = solveLung(pmus, closed, fs, p, v0);
    out.truth = extractMechanicsTruth(out.flow, out.volume, out.rc, out.ab, meta, fs, p.duration_s);
    out.closed = closed;
    out.sighWindows = sighWindows;
    out.swallowWindows = swallowWindows;
    out.basePmax = basePmax;
    return out;
  }

  // ---------------------------------------------------------------------
  // Analytic engine (simulate_respiration with model="analytic")
  // ---------------------------------------------------------------------

  function lobe(flow, start, end, depth, fs, skew) {
    var len = end - start + 1, shape = new Float64Array(len), i, area = 0;
    for (i = 0; i < len; i++) {
      var u = len === 1 ? 0 : i / (len - 1), s = Math.sin(Math.PI * u);
      shape[i] = s * s * (1 + skew * (1 - 2 * u));
    }
    shape[0] = 0; shape[len - 1] = 0;
    for (i = 0; i < len - 1; i++) area += 0.5 * (shape[i] + shape[i + 1]) / fs;
    var k = depth / area, stop = Math.min(end + 1, flow.length);
    for (i = 0; start + i < stop; i++) flow[start + i] += shape[i] * k;
  }

  function analyticCore(p, n, holds, sighs, rng) {
    var fs = p.fs, duty = p.duty_cycle, ip = pyRound(p.inh_pause_s * fs), ep = pyRound(p.exp_pause_s * fs);
    var minimum = Math.max(ip + ep + 4, 2 / duty, (ip + ep + 3) / (1 - duty));
    if (60 * fs / p.rate_bpm < minimum) throw new Error("Breath period is too short for the duty cycle, pauses and sample rate");
    var flow = new Float64Array(n + 1), records = [], sighWindows = [], queue = holds.map(function (h) { return h.slice(); });
    var start = 0, v0 = 0, sigma = Math.sqrt(Math.log1p(p.vt_cv * p.vt_cv));
    while (start < n) {
      var rate = clip(p.rate_bpm + p.rate_sd_bpm * rng.normal(), p.rate_bpm / 4, 60 * fs / minimum);
      var period = Math.max(pyRound(minimum), pyRound(60 * fs / rate));
      var ti = Math.min(period - ip - ep - 2, Math.max(2, pyRound(period * duty)));
      var te = period - ti - ip - ep, inh = ip, exp = ep;
      if (queue.length) {
        var anchor = queue[0][0], stop = queue[0][1];
        if (anchor < start) throw new Error("Hold intervals are too close to fit the requested breath phase");
        var minTi = Math.max(2, pyRound(0.25 * ti), Math.min(ti, pyRound(0.25 * fs)));
        var minTe = Math.max(2, pyRound(0.25 * te), Math.min(te, pyRound(0.25 * fs)));
        if (p.hold_phase === "trough" && anchor <= start + 1.5 * period) {
          queue.shift();
          if (anchor === start && start === 0) { start = stop; continue; }
          var avail = anchor - start, spare = avail - minTi - minTe;
          if (spare < 0) throw new Error("Trough hold is too close to fit inspiration and expiration");
          inh = Math.min(ip, spare);
          exp = Math.min(ep, spare - inh);
          ti = Math.min(avail - inh - exp - minTe, Math.max(minTi, pyRound(avail * duty)));
          te = avail - ti - inh - exp;
          exp += stop - anchor;
        } else if (p.hold_phase === "peak" && anchor <= start + period + ti / 2) {
          queue.shift();
          ti = anchor - start;
          if (queue.length) {
            var room = queue[0][0] - stop - minTi;
            if (room < minTe) throw new Error("Peak holds are too close to fit expiration and inspiration");
            inh = Math.min(ip, Math.max(0, room - te));
            te = Math.min(te, room - inh);
            exp = Math.min(ep, room - inh - te);
          }
          if (anchor === start && start === 0) {
            v0 = p.vt_l;
            lobe(flow, stop + inh, stop + inh + te, -v0, fs, 0.45);
            start = stop + inh + te + exp;
            continue;
          }
          if (ti < minTi) throw new Error("Peak hold is too close to fit inspiration");
          inh += stop - anchor;
        }
      }
      var inspEnd = start + ti, expStart = inspEnd + inh, expEnd = expStart + te, end = expEnd + exp, sigh = false;
      for (var q = 0; q < sighs.length; q++) if (sighs[q] >= start / fs && sighs[q] < end / fs) sigh = true;
      if (sigh) sighWindows.push([start / fs, Math.min(end / fs, p.duration_s)]);
      var depth = p.vt_l * Math.exp(-sigma * sigma / 2 + sigma * rng.normal()) * (sigh ? p.sigh_scale : 1);
      lobe(flow, start, inspEnd, depth, fs, -0.15);
      lobe(flow, expStart, expEnd, -depth, fs, 0.45);
      if (end <= p.duration_s * fs + 1e-12) records.push({ start: start, insp_end: inspEnd, exp_start: expStart, end: end, vt_l: depth, is_sigh: sigh });
      start = end;
    }
    var volume = new Float64Array(n + 1);
    volume[0] = v0;
    for (var i = 1; i <= n; i++) volume[i] = volume[i - 1] + 0.5 * (flow[i - 1] + flow[i]) / fs;
    return { flow: flow, volume: volume, records: records, sighWindows: sighWindows, swallowWindows: [] };
  }

  // ---------------------------------------------------------------------
  // Sensor layer (simulate.py _synthesize_sensors and helpers)
  // ---------------------------------------------------------------------

  function mayerWave(clock, rng) {
    var freqs = [], w = [], ss = 0, i, k;
    for (i = 0; i < 9; i++) { var f = 0.075 + i * 0.05 / 8; freqs.push(f); var wi = Math.exp(-0.5 * Math.pow((f - 0.10) / 0.014, 2)); w.push(wi); ss += wi * wi; }
    var norm = Math.sqrt(0.5 * ss), phases = [];
    for (i = 0; i < 9; i++) phases.push(rng.uniform() * 2 * Math.PI);
    var out = new Float64Array(clock.length);
    for (k = 0; k < clock.length; k++) {
      var s = 0;
      for (i = 0; i < 9; i++) s += (w[i] / norm) * Math.sin(2 * Math.PI * freqs[i] * clock[k] + phases[i]);
      out[k] = clip(s, -2.5, 2.5);
    }
    return out;
  }

  function gauss(t, c, w) { var z = (t - c) / w; return Math.exp(-0.5 * z * z); }

  function sensors(p, time, latent, flow, volume, beltSource, pmus, includePpg, rng) {
    var n = time.length, fs = p.fs, vt = p.vt_l, i;
    var pressure = new Float64Array(n), pScale = Math.pow(vt * p.rate_bpm / (60 * p.duty_cycle), 2);
    for (i = 0; i < n; i++) pressure[i] = Math.sign(flow[i]) * flow[i] * flow[i] + 0.1 + p.noise_level * pScale * rng.normal();
    var a = Math.exp(-2 * Math.PI * p.ac_highpass_hz / fs), belt = new Float64Array(n), prevX = 0, prevY = 0;
    for (i = 0; i < n; i++) {
      var y = a * beltSource[i] - a * prevX + a * prevY;
      prevX = beltSource[i]; prevY = y;
      belt[i] = y;
    }
    for (i = 0; i < n; i++) belt[i] += p.noise_level * vt * rng.normal();
    var rail = p.belt_clip_quantile === null || p.belt_clip_quantile === undefined ? null : quantile(belt, p.belt_clip_quantile);
    var clipped = new Uint8Array(n);
    if (rail !== null) for (i = 0; i < n; i++) if (belt[i] >= rail) { clipped[i] = 1; belt[i] = rail; }
    var loose = windows(p.loose_intervals_s || [], p.duration_s, fs, "loose_intervals_s");
    loose.forEach(function (w) {
      var hold = belt[Math.max(0, w[0] - 1)];
      for (var k = w[0]; k < Math.min(w[1], n); k++) { belt[k] = hold; clipped[k] = 0; }
    });
    var shotTime = clockGrid(p.duration_s, p.mri_shots_per_tr / p.mri_tr_s), volTime = [];
    for (i = 0; i < shotTime.length; i += p.mri_shots_per_tr) volTime.push(shotTime[i]);
    volTime = Float64Array.from(volTime);
    var pe = new Float64Array(volume.length);
    for (i = 0; i < volume.length; i++) pe[i] = volume[i] * p.mri_pe_scale_mm_per_l * p.mri_polarity;

    var ecgTime = clockGrid(p.duration_s, p.ecg_fs), vInterp = interp(ecgTime, latent, volume);
    var expansion = new Float64Array(ecgTime.length);
    for (i = 0; i < ecgTime.length; i++) expansion[i] = 2 * vInterp[i] / vt - 1;
    var mayer = p.mayer_amp_bpm > 0 ? mayerWave(ecgTime, rng) : new Float64Array(ecgTime.length);
    var cycles = new Float64Array(ecgTime.length), prevHr = 0;
    for (i = 0; i < ecgTime.length; i++) {
      var hr = Math.max(25, p.heart_rate_bpm + p.rsa_amp_bpm * clip(expansion[i], -1, 1) + p.mayer_amp_bpm * mayer[i]) / 60;
      cycles[i] = i === 0 ? 0 : cycles[i - 1] + 0.5 * (prevHr + hr) * (ecgTime[i] - ecgTime[i - 1]);
      prevHr = hr;
    }
    var half = [];
    for (var c = 0.5; c < cycles[cycles.length - 1]; c += 1) half.push(c);
    var beats = interp(Float64Array.from(half), cycles, ecgTime);
    var ampAtBeats = interp(beats, ecgTime, expansion), ecg = new Float64Array(ecgTime.length);
    for (i = 0; i < ecg.length; i++) ecg[i] = p.noise_level * rng.normal();
    var comps = [[-0.17, 0.028, 0.12, 0], [-0.025, 0.009, -0.17, 1], [0, 0.012, 1, 1], [0.028, 0.012, -0.25, 1], [0.24, 0.06, 0.30, 0]];
    for (var b = 0; b < beats.length; b++) {
      var beat = beats[b], amp = 1 + p.qrs_mod_depth * ampAtBeats[b];
      var lo = searchLeft(ecgTime, beat - 0.27), hi = searchLeft(ecgTime, beat + 0.48);
      for (var k = lo; k < hi; k++) {
        var t = ecgTime[k] - beat, sum = 0;
        for (var m = 0; m < comps.length; m++) sum += comps[m][2] * (comps[m][3] ? amp : 1) * gauss(t, comps[m][0], comps[m][1]);
        ecg[k] += sum;
      }
    }

    var out = {
      pressure: pressure, belt: belt, clipped: clipped, rail: rail, looseWindows: loose,
      mriVolTime: volTime, mriVol: interp(volTime, latent, pe), mriSubTime: shotTime, mriSub: interp(shotTime, latent, pe), pe: pe,
      ecgTime: ecgTime, ecg: ecg, beats: beats
    };
    if (includePpg) {
      var vMid = median(volume), vClock = interp(time, latent, volume), expP = new Float64Array(n);
      for (i = 0; i < n; i++) expP[i] = 2 * (vClock[i] - vMid) / vt;
      var expBeats = interp(beats, time, expP), mayerPpg = interp(time, ecgTime, mayer), mayerBeats = interp(beats, time, mayerPpg);
      var effort = pmus ? interp(beats, latent, pmus) : null, ppg = new Float64Array(n);
      for (i = 0; i < n; i++) ppg[i] = -0.15 * clip(expP[i], -1.5, 1.5) - 0.05 * p.mayer_amp_bpm * mayerPpg[i] + p.noise_level * rng.normal();
      for (b = 0; b < beats.length; b++) {
        var eb = clip(expBeats[b], -1.5, 1.5), riav, ptt;
        if (effort) { var ef = clip(effort[b] / 6, 0, 3); riav = 0.05 * eb + 0.12 * ef; ptt = 0.20 + 0.010 * ef - 0.006 * mayerBeats[b]; }
        else { riav = 0.12 * eb; ptt = 0.20 + 0.008 * eb - 0.006 * mayerBeats[b]; }
        var pa = clip(1 - riav, 0.30, 1.45), lo2 = searchLeft(time, beats[b] + 0.02), hi2 = searchLeft(time, beats[b] + 0.75);
        for (k = lo2; k < hi2; k++) {
          var tt = time[k] - beats[b];
          ppg[k] += pa * (gauss(tt, ptt, 0.065) + 0.38 * gauss(tt, ptt + 0.22, 0.10));
        }
      }
      out.ppg = ppg;
    }
    return out;
  }

  // ---------------------------------------------------------------------
  // Entry point
  // ---------------------------------------------------------------------

  function resolveMechanics(p) {
    var base = PRESETS[p.preset || "quiet_rest"];
    if (!base) throw new Error("Unknown mechanics preset " + p.preset);
    var out = {};
    MECH_KEYS.forEach(function (k) { out[k] = p[k] === null || p[k] === undefined ? base[k] : p[k]; });
    return out;
  }

  function simulate(input) {
    var p = Object.assign({
      duration_s: 180, fs: 100, rate_bpm: 14, rate_sd_bpm: 1, duty_cycle: 0.40, inh_pause_s: 0.15,
      exp_pause_s: 0.40, vt_l: 0.50, vt_cv: 0.08, sigh_times_s: [], sigh_scale: 2.2, hold_intervals_s: [],
      hold_phase: "trough", ac_highpass_hz: 0.05, belt_clip_quantile: null, loose_intervals_s: [],
      mri_tr_s: 1.5, mri_shots_per_tr: 8, mri_pe_scale_mm_per_l: 1.2, mri_polarity: 1, ecg_fs: 500,
      heart_rate_bpm: 68, rsa_amp_bpm: 6, qrs_mod_depth: 0.20, noise_level: 0.01, seed: 0,
      model: null, preset: null, peak_pmus_cmh2o: null, mayer_amp_bpm: null, swallow_times_s: []
    }, input);
    if (!p.model) p.model = p.preset ? "mechanics" : "analytic";
    if (p.mayer_amp_bpm === null || p.mayer_amp_bpm === undefined) p.mayer_amp_bpm = p.model === "mechanics" ? 2.5 : 0;
    if (!(p.duty_cycle > 0 && p.duty_cycle < 1)) throw new Error("Expected 0 < duty_cycle < 1");
    if (p.rsa_amp_bpm >= p.heart_rate_bpm) throw new Error("RSA amplitude must be below heart rate");
    if (p.model === "mechanics") Object.assign(p, resolveMechanics(p));
    var fs = p.fs, time = clockGrid(p.duration_s, fs), n = time.length, latent = new Float64Array(n + 1), i;
    for (i = 0; i <= n; i++) latent[i] = i / fs;
    var holds = windows(p.hold_intervals_s, p.duration_s, fs, "hold_intervals_s");
    [["sigh_times_s", p.sigh_times_s], ["swallow_times_s", p.swallow_times_s]].forEach(function (e) {
      e[1].forEach(function (t) { if (!isFinite(t) || t < 0 || t >= p.duration_s) throw new Error(e[0] + " must contain finite times within the run"); });
    });
    var rng = makeRng(p.seed), core, beltSource;
    if (p.model === "mechanics") {
      core = mechanicsCore(p, n, holds, p.sigh_times_s, p.swallow_times_s, rng);
      beltSource = new Float64Array(n);
      for (i = 0; i < n; i++) beltSource[i] = core.ab[i] / (1 - p.rc_fraction);
    } else {
      core = analyticCore(p, n, holds, p.sigh_times_s, rng);
      var split = splitChestWall(core.volume, core.flow, fs, p.rc_fraction === undefined ? 0.4 : p.rc_fraction, p.rc_ab_lag_s || 0);
      core.rc = split[0]; core.ab = split[1];
      beltSource = core.volume.subarray(0, n);
    }
    var sens = sensors(p, time, latent, core.flow, core.volume, beltSource, p.model === "mechanics" ? core.pmus : null, true, rng);
    return {
      params: p, time: time, latent: latent, fs: fs, n: n,
      flow: core.flow.subarray(0, n), volume: core.volume.subarray(0, n), volumeLatent: core.volume,
      pmus: core.pmus ? core.pmus.subarray(0, n) : null,
      rc: core.rc.subarray(0, n), ab: core.ab.subarray(0, n), beltSource: beltSource,
      truth: core.truth || null, records: core.records || null,
      sighWindows: core.sighWindows, swallowWindows: core.swallowWindows,
      holdWindows: holds.map(function (h) { return [h[0] / fs, h[1] / fs]; }),
      basePmax: core.basePmax || null,
      pressure: sens.pressure, belt: sens.belt, clipped: sens.clipped, rail: sens.rail,
      looseWindows: sens.looseWindows.map(function (w) { return [w[0] / fs, w[1] / fs]; }),
      mriVolTime: sens.mriVolTime, mriVol: sens.mriVol, mriSubTime: sens.mriSubTime, mriSub: sens.mriSub,
      pe: sens.pe.subarray(0, n), ecgTime: sens.ecgTime, ecg: sens.ecg, ppg: sens.ppg
    };
  }

  function breathSummary(sim) {
    var fs = sim.fs, rows = [];
    if (sim.truth) {
      rows = sim.truth.map(function (r) {
        return { start: r.start_s, end: r.end_s, duration: r.duration_s, vt: r.vt_l, sigh: r.is_sigh,
          tptef: r.tptef_te, vee: r.end_exp_volume_l, phase: r.rc_ab_phase_deg, pmus: r.peak_pmus_cmh2o };
      });
    } else if (sim.records) {
      rows = sim.records.map(function (r) {
        var peak = -Infinity, tp = 0, k;
        for (k = r.exp_start; k < Math.min(r.end, sim.n); k++) if (-sim.flow[k] > peak) { peak = -sim.flow[k]; tp = k - r.exp_start; }
        var end = Math.min(r.end, sim.n - 1);
        return { start: r.start / fs, end: r.end / fs, duration: (r.end - r.start) / fs, vt: r.vt_l, sigh: r.is_sigh,
          tptef: tp / Math.max(1, r.end - r.exp_start), vee: sim.volume[end], phase: phaseAngle(sim.rc, sim.ab, r.start, end + 1), pmus: null };
      });
    }
    var normal = rows.filter(function (r) { return !r.sigh; });
    function med(key) { return median(normal.map(function (r) { return r[key]; }).filter(function (v) { return v !== null && isFinite(v); })); }
    return {
      breaths: rows,
      rate: median(normal.map(function (r) { return 60 / r.duration; })),
      vt: med("vt"), tptef: med("tptef"), vee: med("vee"), phase: med("phase"), pmus: med("pmus")
    };
  }

  var api = { PRESETS: PRESETS, MECH_KEYS: MECH_KEYS, simulate: simulate, breathSummary: breathSummary, median: median };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.BreathSim = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

