/* Interface for the breathing simulator page. Engines: sim.js (port of neuroresp) for the
   snapshot view and stream.js (the same equations run sample by sample) for the live view. */
(function () {
  "use strict";
  var S = window.BreathSim, Live = window.BreathLive;
  var INK = "#15212b", MUTED = "#5d605e", ACCENT = "#a63e2b", BLUE = "#205b90", LINE = "#d3d0c7", GRID = "#e6e1d5";
  var SANS = '"IBM Plex Sans", Helvetica, Arial, sans-serif';
  var AIRWAY = ["resistance_cmh2o_s_l", "rohrer_k2", "compliance_l_cmh2o", "exp_resistance_ratio",
    "volume_resistance_slope", "braking_tau_s", "ventilation_heterogeneity"];
  var PRESET_NARROWING = { quiet_rest: 0, seated_rest: 0, mild_bronchoconstriction: 0.5, moderate_bronchoconstriction: 1 };

  function $(id) { return document.getElementById(id); }
  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function fix(x, d) { return Number(x).toFixed(d); }

  var state = Object.assign({
    view: "live", paused: false,
    mode: "simple", names: "plain", model: "mechanics", preset: "quiet_rest", activePreset: "quiet_rest",
    asthma: false, narrowing: 0, narrowingPos: 0, effort_mode: "vt", peak_pmus_cmh2o: 6,
    duration_s: 30, fs: 100, seed: 1,
    rate_bpm: 14, rate_sd_bpm: 1, duty_cycle: 0.4, inh_pause_s: 0.15, exp_pause_s: 0.4, vt_l: 0.5, vt_cv: 0.08,
    sigh: true, sigh_scale: 2.2, hold: false, hold_len: 6, hold_phase: "peak", swallow: false, loose: false,
    ac_highpass_hz: 0.05, belt_clip: 0.92, noise_level: 0.01,
    mri_tr_s: 1.5, mri_shots_per_tr: 8, mri_pe_scale_mm_per_l: 1.2, mri_polarity: 1,
    heart_rate_bpm: 68, rsa_amp_bpm: 6, mayer_amp_bpm: 2.5, qrs_mod_depth: 0.2,
    overlay: true,
    order: ["flow", "pressure", "bands", "bandsum", "belt", "ecg", "ppg", "effort", "mri"],
    shown: { flow: true, pressure: true, bands: true, bandsum: false, belt: true, ecg: true, ppg: true, effort: false, mri: false }
  }, S.PRESETS.quiet_rest);

  // The live view always runs the lung model; the simple waveform exists only as a snapshot.
  function live() { return state.view === "live"; }
  function mech() { return live() || state.model === "mechanics"; }

  // ------------------------------------------------------------------
  // Control definitions. Every control edits the one shared state.
  // ------------------------------------------------------------------
  var GROUPS = [
    { id: "breathing", title: "Breathing", open: true },
    { id: "asthma", title: "Asthma", open: true },
    { id: "recording", title: "Recording problems", open: true },
    { id: "effort", title: "Breath timing and effort" },
    { id: "lungs", title: "Airways and lungs" },
    { id: "chest", title: "Chest and abdomen" },
    { id: "variability", title: "Variation between breaths" },
    { id: "events", title: "Sighs, holds and swallows" },
    { id: "heart", title: "Heart" },
    { id: "mri", title: "MRI" },
    { id: "run", title: "Model and length" }
  ];

  function lagText(v) { return fix(v, 2) + " s" + (v < 0 ? ", abdomen first" : v > 0 ? ", chest first" : ""); }
  function ratioText(v) { return "\u00d7" + fix(v, 2); }
  function asthmaDetail() { return mech() && state.asthma && state.mode === "simple"; }

  var CONTROLS = [
    { k: "rate_bpm", g: "breathing", simple: true, label: "Breathing rate", min: 6, max: 30, step: 0.5, fmt: function (v) { return fix(v, 1) + " /min"; } },
    { k: "vt_l", g: "breathing", simple: true, label: "Breath depth (tidal volume)", min: 0.2, max: 1.2, step: 0.01, fmt: function (v) { return fix(v, 2) + " L"; },
      show: function () { return !mech() || state.effort_mode === "vt"; } },
    { k: "peak_pmus_cmh2o", g: "breathing", simple: true, label: "Peak breathing muscle effort", min: 1, max: 30, step: 0.1, fmt: function (v) { return fix(v, 1) + " cmH\u2082O"; },
      show: function () { return mech() && state.effort_mode === "pmus"; } },
    { k: "resistance_cmh2o_s_l", g: "breathing", simple: true, mechOnly: true, airway: true, label: "Airway resistance", min: 1, max: 20, step: 0.1, fmt: function (v) { return fix(v, 1) + " cmH\u2082O\u00b7s/L"; } },
    { k: "rc_ab_lag_s", g: "breathing", simple: true, label: "Chest\u2013abdomen timing", min: -0.5, max: 0.5, step: 0.01, fmt: lagText },

    { k: "asthma", g: "asthma", simple: true, mechOnly: true, kind: "check", label: "Asthma: narrowed airways", plainOnly: true,
      tip: "Narrowed airways resist flow, most of all when breathing out. Breathing out slows, expiratory flow peaks earlier and air is left in the lungs at the end of each breath." },
    { k: "narrowing", g: "asthma", simple: true, mechOnly: true, kind: "narrowing", label: "How narrow the airways are", min: 0, max: 1, step: 0.01,
      plainOnly: true, tip: "Halfway matches the mild preset; the far end matches the moderate preset.", show: function () { return state.asthma; } },
    { k: "exp_resistance_ratio", g: "asthma", simple: true, mechOnly: true, airway: true, label: "Extra resistance when breathing out", min: 1, max: 2.5, step: 0.05, fmt: ratioText, show: asthmaDetail },
    { k: "volume_resistance_slope", g: "asthma", simple: true, mechOnly: true, airway: true, label: "Narrowing late in breathing out", min: 0, max: 4, step: 0.05, fmt: function (v) { return fix(v, 2); }, show: asthmaDetail },
    { k: "compliance_l_cmh2o", g: "asthma", simple: true, mechOnly: true, airway: true, label: "Lung and chest stretchiness (compliance)", min: 0.03, max: 0.2, step: 0.002, fmt: function (v) { return fix(v, 3) + " L/cmH\u2082O"; }, show: asthmaDetail },

    { k: "belt_clip", g: "recording", simple: true, label: "Belt clipping level", min: 0.8, max: 1, step: 0.01, param: "belt_clip_quantile",
      fmt: function (v) { return v >= 0.999 ? "off" : "top " + Math.round((1 - v) * 100) + "% clipped"; } },
    { k: "ac_highpass_hz", g: "recording", simple: true, label: "Belt drift back to baseline", min: 0, max: 0.3, step: 0.005, fmt: function (v) { return v === 0 ? "off" : fix(v, 3) + " Hz"; } },
    { k: "loose", g: "recording", simple: true, kind: "check", label: "Loose belt strap for a few seconds", param: "loose_intervals_s", show: function () { return !live(); } },
    { k: "noise_level", g: "recording", label: "Sensor noise", min: 0, max: 0.05, step: 0.001, fmt: function (v) { return fix(v, 3); } },
    { k: "fs", g: "recording", label: "Sampling rate", min: 50, max: 200, step: 10, fmt: function (v) { return v + " Hz"; } },

    { k: "effort_mode", g: "effort", mechOnly: true, kind: "radio", label: "Breath size is set by", param: "vt_l or peak_pmus_cmh2o",
      options: [["vt", "target depth"], ["pmus", "muscle effort"]] },
    { k: "duty_cycle", g: "effort", label: "Share of each breath spent breathing in", min: 0.25, max: 0.6, step: 0.01, fmt: function (v) { return fix(v, 2); } },
    { k: "braking_tau_s", g: "effort", mechOnly: true, airway: true, label: "Muscle relaxation after breathing in", min: 0, max: 0.8, step: 0.01, fmt: function (v) { return fix(v, 2) + " s"; } },
    { k: "inh_pause_s", g: "effort", label: "Pause after breathing in", min: 0, max: 1, step: 0.05, fmt: function (v) { return fix(v, 2) + " s"; }, show: function () { return !mech(); } },
    { k: "exp_pause_s", g: "effort", label: "Pause after breathing out", min: 0, max: 2, step: 0.05, fmt: function (v) { return fix(v, 2) + " s"; }, show: function () { return !mech(); } },

    { k: "rohrer_k2", g: "lungs", mechOnly: true, airway: true, label: "Extra resistance at high flow", min: 0, max: 6, step: 0.1, fmt: function (v) { return fix(v, 1) + " cmH\u2082O\u00b7s\u00b2/L\u00b2"; } },
    { k: "compliance_l_cmh2o", g: "lungs", mechOnly: true, airway: true, label: "Lung and chest stretchiness (compliance)", min: 0.03, max: 0.2, step: 0.002, fmt: function (v) { return fix(v, 3) + " L/cmH\u2082O"; } },
    { k: "exp_resistance_ratio", g: "lungs", mechOnly: true, airway: true, label: "Extra resistance when breathing out", min: 1, max: 2.5, step: 0.05, fmt: function (v) { return "\u00d7" + fix(v, 2); } },
    { k: "volume_resistance_slope", g: "lungs", mechOnly: true, airway: true, label: "Narrowing late in breathing out", min: 0, max: 4, step: 0.05, fmt: function (v) { return fix(v, 2); } },

    { k: "rc_fraction", g: "chest", label: "Chest share of each breath", min: 0.2, max: 0.8, step: 0.01, fmt: function (v) { return Math.round(v * 100) + "%"; } },

    { k: "rate_sd_bpm", g: "variability", label: "Variation in rate", min: 0, max: 3, step: 0.05, fmt: function (v) { return fix(v, 2) + " /min"; } },
    { k: "vt_cv", g: "variability", label: "Variation in depth", min: 0, max: 0.3, step: 0.01, fmt: function (v) { return Math.round(v * 100) + "%"; } },
    { k: "ar1_phi", g: "variability", mechOnly: true, label: "Similarity of neighbouring breaths", min: 0, max: 0.9, step: 0.01, fmt: function (v) { return fix(v, 2); } },
    { k: "drift_amp_frac", g: "variability", mechOnly: true, label: "Slow drift over a minute or so", min: 0, max: 0.2, step: 0.01, fmt: function (v) { return Math.round(v * 100) + "%"; } },
    { k: "seed", g: "variability", kind: "button", label: "New random breaths", param: "seed" },

    { k: "sigh_scale", g: "events", label: "Sigh depth", min: 1, max: 3.5, step: 0.05, fmt: function (v) { return "\u00d7" + fix(v, 2); } },
    { k: "post_sigh_pause_s", g: "events", mechOnly: true, label: "Extra pause after a sigh", min: 0, max: 2, step: 0.05, fmt: function (v) { return fix(v, 2) + " s"; } },
    { k: "post_sigh_scale", g: "events", mechOnly: true, label: "Depth of the breath after a sigh", min: 0.5, max: 1, step: 0.01, fmt: function (v) { return "\u00d7" + fix(v, 2); } },
    { k: "hold_len", g: "events", label: "Breath hold length", min: 2, max: 10, step: 0.5, param: "hold_intervals_s",
      fmt: function (v) { var used = live() ? v : eventTimes().holdLen; return fix(v, 1) + " s" + (used < v ? " (" + fix(used, 1) + " s fits)" : ""); } },
    { k: "hold_phase", g: "events", kind: "radio", label: "Hold the breath", options: [["peak", "after breathing in"], ["trough", "after breathing out"]] },

    { k: "heart_rate_bpm", g: "heart", label: "Heart rate", min: 45, max: 110, step: 1, fmt: function (v) { return v + " /min"; } },
    { k: "rsa_amp_bpm", g: "heart", label: "Heart rate swing with each breath", min: 0, max: 15, step: 0.5, fmt: function (v) { return fix(v, 1) + " /min"; } },
    { k: "mayer_amp_bpm", g: "heart", label: "Slow blood pressure waves (about 10 s)", min: 0, max: 6, step: 0.1, fmt: function (v) { return fix(v, 1) + " /min"; } },
    { k: "qrs_mod_depth", g: "heart", label: "Change in ECG beat height with breathing", min: 0, max: 0.5, step: 0.01, fmt: function (v) { return Math.round(v * 100) + "%"; } },

    { k: "mri_tr_s", g: "mri", label: "Time per brain volume (TR)", min: 0.5, max: 3, step: 0.05, fmt: function (v) { return fix(v, 2) + " s"; } },
    { k: "mri_shots_per_tr", g: "mri", label: "Samples within each volume", min: 1, max: 16, step: 1, fmt: function (v) { return String(v); } },
    { k: "mri_pe_scale_mm_per_l", g: "mri", label: "Head shift per litre of air", min: 0.2, max: 3, step: 0.05, fmt: function (v) { return fix(v, 2) + " mm/L"; } },
    { k: "mri_polarity", g: "mri", kind: "radio", label: "Sign of the shift", options: [[1, "positive"], [-1, "negative"]] },

    { k: "model", g: "run", kind: "radio", label: "Breathing engine", options: [["mechanics", "lung model"], ["analytic", "simple waveform"]], show: function () { return !live(); } },
    { k: "duration_s", g: "run", label: "Length shown", min: 15, max: 90, step: 5, fmt: function (v) { return v + " s"; } }
  ];

  // ------------------------------------------------------------------
  // State changes
  // ------------------------------------------------------------------
  function applyNarrowing(n) {
    var q = S.PRESETS.quiet_rest, m = S.PRESETS.mild_bronchoconstriction, o = S.PRESETS.moderate_bronchoconstriction;
    var a = n <= 0.5 ? q : m, b = n <= 0.5 ? m : o, f = n <= 0.5 ? n / 0.5 : (n - 0.5) / 0.5;
    AIRWAY.forEach(function (k) { state[k] = +(a[k] + (b[k] - a[k]) * f).toFixed(4); });
  }

  function setValue(c, v) {
    if (c.k === "asthma") {
      var n = v ? (state.narrowing > 0 ? state.narrowing : 0.5) : 0;
      state.asthma = v; state.narrowing = n; state.narrowingPos = n; applyNarrowing(n); state.activePreset = null;
    } else if (c.kind === "narrowing") {
      state.narrowing = v; state.narrowingPos = v; applyNarrowing(v); state.activePreset = null;
    } else {
      state[c.k] = v;
      if (c.airway) state.narrowing = null;
      if (S.MECH_KEYS.indexOf(c.k) >= 0) state.activePreset = null;
    }
    if (c.k === "effort_mode" && v === "pmus" && lastSim && lastSim.basePmax) state.peak_pmus_cmh2o = +lastSim.basePmax.toFixed(1);
    if (c.k === "model") renderStripList();
  }

  function choosePreset(name) {
    state.model = "mechanics"; state.preset = name; state.activePreset = name;
    Object.assign(state, S.PRESETS[name]);
    state.narrowing = PRESET_NARROWING[name]; state.narrowingPos = state.narrowing;
    state.asthma = state.narrowing > 0;
    renderControls(); renderStripList(); schedule();
  }

  // ------------------------------------------------------------------
  // Controls
  // ------------------------------------------------------------------
  var openGroups = {};
  GROUPS.forEach(function (g) { openGroups[g.id] = !!g.open; });
  var controlEls = [];

  function makeControl(c) {
    var div = document.createElement("div");
    div.className = "ctrl";
    // One name per control: the plain label or the neuroresp parameter, with the other on hover.
    var paramText = c.param || c.k, code = state.names === "code" && !c.plainOnly;
    var name = code ? '<span class="pname">' + paramText + '</span>' : c.label;
    var tip = ' title="' + (c.tip || (code ? c.label : paramText)) + '"';
    if (c.kind === "check") {
      div.innerHTML = '<label' + tip + '><input type="checkbox"> ' + name + '</label>';
      var cb = div.querySelector("input");
      cb.addEventListener("change", function () { setValue(c, cb.checked); refresh(); });
      controlEls.push({ c: c, div: div, input: cb });
    } else if (c.kind === "radio") {
      var name = "r_" + c.k, opts = c.options.map(function (o) {
        return '<label><input type="radio" name="' + name + '" value="' + o[0] + '"> ' + o[1] + '</label>';
      }).join("");
      div.innerHTML = '<div class="row"><span' + tip + '>' + name + '</span></div><div class="opts">' + opts + '</div>';
      var radios = div.querySelectorAll("input");
      radios.forEach(function (r) {
        r.addEventListener("change", function () {
          var v = typeof c.options[0][0] === "number" ? Number(r.value) : r.value;
          setValue(c, v); refresh();
        });
      });
      controlEls.push({ c: c, div: div, radios: radios });
    } else if (c.kind === "button") {
      div.innerHTML = '<button type="button" class="box"' + tip + '>' + c.label + '</button> <span class="small"></span>';
      var btn = div.querySelector("button");
      btn.addEventListener("click", function () { state.seed = state.seed % 9999 + 1; refresh(); });
      controlEls.push({ c: c, div: div, button: btn, span: div.querySelector("span") });
    } else {
      var id = "c_" + c.k;
      div.innerHTML = '<label class="row" for="' + id + '"' + tip + '><span>' + name + '</span><span class="val"></span></label>' +
        '<input type="range" id="' + id + '" min="' + c.min + '" max="' + c.max + '" step="' + c.step + '">';
      var input = div.querySelector("input");
      input.addEventListener("input", function () { setValue(c, Number(input.value)); refresh(); });
      controlEls.push({ c: c, div: div, input: input, val: div.querySelector(".val") });
    }
    return div;
  }

  function renderControls() {
    var box = $("controlGroups");
    box.innerHTML = "";
    controlEls = [];
    GROUPS.forEach(function (g) {
      var items = CONTROLS.filter(function (c) { return c.g === g.id && (state.mode === "advanced" || c.simple); });
      if (!items.length) return;
      var wrap = document.createElement("details");
      wrap.open = openGroups[g.id];
      wrap.innerHTML = "<summary>" + g.title + "</summary>";
      wrap.addEventListener("toggle", function () { openGroups[g.id] = wrap.open; });
      wrap.className = "group";
      wrap.dataset.group = g.id;
      if (g.id === "asthma") {
        var note = document.createElement("p");
        note.className = "note";
        note.id = "asthmaNote";
        wrap.appendChild(note);
      }
      items.forEach(function (c) { wrap.appendChild(makeControl(c)); });
      box.appendChild(wrap);
    });
    document.querySelectorAll("[data-mode]").forEach(function (b) { b.classList.toggle("active", b.dataset.mode === state.mode); });
    document.querySelectorAll("[data-names]").forEach(function (b) { b.classList.toggle("active", b.dataset.names === state.names); });
    syncControls();
  }

  function syncControls() {
    controlEls.forEach(function (e) {
      var c = e.c, visible = (!c.show || c.show()) && !(c.mechOnly && !mech());
      e.div.style.display = visible ? "" : "none";
      if (e.input && e.input.type === "checkbox") e.input.checked = !!state[c.k];
      else if (e.radios) e.radios.forEach(function (r) { r.checked = String(state[c.k]) === r.value; });
      else if (e.button) e.span.textContent = "";
      else if (c.kind === "narrowing") {
        e.input.value = state.narrowingPos;
        var n = state.narrowing;
        e.val.textContent = n === null ? "custom" : n === 0 ? "none" : n === 0.5 ? "mild" : n === 1 ? "moderate" : Math.round(n * 100) + "%";
      } else {
        e.input.value = state[c.k];
        e.val.textContent = c.fmt ? c.fmt(state[c.k]) : state[c.k];
      }
    });
    var note = $("asthmaNote");
    if (note) {
      note.textContent = mech() ? "" : "Needs the lung model (Advanced, Model and length).";
      note.style.display = mech() ? "none" : "";
    }
    document.querySelectorAll("[data-preset]").forEach(function (b) { b.classList.toggle("active", b.dataset.preset === state.activePreset && mech()); });
    syncEvents();
    $("overlay").checked = state.overlay;
  }

  function refresh() { syncControls(); schedule(); }

  // ------------------------------------------------------------------
  // View switch and event controls. In the snapshot each event sits at a fixed time;
  // in the live view the buttons add the event to the next breath.
  // ------------------------------------------------------------------
  function holdText() {
    var h = live() ? state.hold_len : eventTimes().holdLen;
    return fix(h, h % 1 ? 1 : 0) + " s breath hold";
  }

  function renderEvents() {
    var box = $("events");
    if (live()) {
      box.innerHTML = '<span class="lbl">Add now:</span>' +
        '<button type="button" class="box" data-ev="sigh">Sigh</button>' +
        '<button type="button" class="box" data-ev="hold" id="evHoldBtn"></button>' +
        '<button type="button" class="box" data-ev="swallow">Swallow</button>' +
        '<button type="button" class="box" data-ev="loose">Loose strap</button>';
      box.querySelectorAll("[data-ev]").forEach(function (b) {
        b.addEventListener("click", function () { if (stream) { stream.trigger(b.dataset.ev); if (state.paused) togglePause(); } });
      });
    } else {
      box.innerHTML = '<span class="lbl">Add:</span><label><input type="checkbox" id="evSigh"> Sigh</label>' +
        '<label><input type="checkbox" id="evHold"> <span id="evHoldLabel"></span></label>' +
        '<label><input type="checkbox" id="evSwallow"> Swallow</label>';
      $("evSigh").addEventListener("change", function (e) { state.sigh = e.target.checked; schedule(); });
      $("evHold").addEventListener("change", function (e) { state.hold = e.target.checked; schedule(); });
      $("evSwallow").addEventListener("change", function (e) { state.swallow = e.target.checked; schedule(); });
    }
    document.querySelectorAll("[data-view]").forEach(function (b) { b.classList.toggle("active", b.dataset.view === state.view); });
    $("pause").style.display = live() ? "" : "none";
    syncEvents();
  }

  function syncEvents() {
    if (live()) {
      var hb = $("evHoldBtn");
      if (hb) hb.textContent = holdText();
      $("pause").textContent = state.paused ? "Resume" : "Pause";
      return;
    }
    if (!$("evSigh")) return;
    $("evSigh").checked = state.sigh;
    $("evHold").checked = state.hold;
    $("evHoldLabel").textContent = holdText();
    $("evSwallow").checked = state.swallow && mech();
    $("evSwallow").disabled = !mech();
  }

  function setView(v) {
    if (v === state.view) return;
    state.view = v;
    liveRanges = {};
    if (live()) startLive(); else stopLive();
    renderEvents(); renderControls(); renderStripList(); schedule();
  }

  function togglePause() {
    state.paused = !state.paused;
    lastTs = null;
    syncEvents();
  }

  // ------------------------------------------------------------------
  // Recordings list
  // ------------------------------------------------------------------
  var STRIPS = {
    flow: { name: "Airflow", unit: "mouth, L/s" },
    pressure: { name: "Nasal pressure", unit: "cannula, a.u." },
    bands: { name: "Chest and abdomen bands", unit: "chest dark, abdomen blue, L" },
    bandsum: { name: "Sum of both bands", unit: "L" },
    belt: { name: "Pneumatic belt", unit: "a.u." },
    ecg: { name: "ECG", unit: "a.u." },
    ppg: { name: "Finger pulse (PPG)", unit: "a.u." },
    effort: { name: "Breathing muscle effort", unit: "cmH\u2082O" },
    mri: { name: "MRI head shift", unit: "mm, line within volumes, dots once per volume" }
  };
  function available(k) { return k !== "effort" || mech(); }

  function renderStripList() {
    var ul = $("stripList");
    ul.innerHTML = "";
    state.order.forEach(function (k, i) {
      var li = document.createElement("li");
      if (!available(k)) li.className = "na";
      li.innerHTML = '<label><input type="checkbox"> ' + STRIPS[k].name + (available(k) ? "" : " (lung model only)") + '</label>' +
        '<button type="button" aria-label="Move ' + STRIPS[k].name + ' up">\u2191</button>' +
        '<button type="button" aria-label="Move ' + STRIPS[k].name + ' down">\u2193</button>';
      var cb = li.querySelector("input"), up = li.querySelectorAll("button")[0], down = li.querySelectorAll("button")[1];
      cb.checked = !!state.shown[k];
      cb.disabled = !available(k);
      up.disabled = i === 0;
      down.disabled = i === state.order.length - 1;
      cb.addEventListener("change", function () { state.shown[k] = cb.checked; schedule(); });
      up.addEventListener("click", function () { move(i, -1); });
      down.addEventListener("click", function () { move(i, 1); });
      ul.appendChild(li);
    });
  }
  function move(i, d) {
    var j = i + d, o = state.order;
    if (j < 0 || j >= o.length) return;
    var t = o[i]; o[i] = o[j]; o[j] = t;
    renderStripList();
    var btn = $("stripList").children[j].querySelectorAll("button")[d < 0 ? 0 : 1];
    if (!btn.disabled) btn.focus();
    schedule();
  }

  // ------------------------------------------------------------------
  // Simulation parameters, event placement and the Python call
  // ------------------------------------------------------------------
  function r1(x) { return Math.round(x * 10) / 10; }
  function eventTimes() {
    var d = state.duration_s;
    return {
      sigh: r1(0.22 * d), holdStart: r1(0.45 * d), holdLen: Math.min(state.hold_len, r1(0.3 * d)),
      swallow: r1(0.86 * d), looseStart: r1(0.66 * d), looseLen: Math.min(3, r1(0.1 * d))
    };
  }

  // Settings for the live engine: the lung model with every current setting, and no
  // scheduled events (those are added with the buttons).
  function liveParams() {
    var s = state, p = {
      model: "mechanics", preset: s.preset || "quiet_rest", fs: s.fs, seed: s.seed,
      rate_bpm: s.rate_bpm, rate_sd_bpm: s.rate_sd_bpm, duty_cycle: s.duty_cycle, vt_l: s.vt_l, vt_cv: s.vt_cv,
      sigh_scale: s.sigh_scale, hold_len: s.hold_len, hold_phase: s.hold_phase,
      ac_highpass_hz: s.ac_highpass_hz, belt_clip_quantile: s.belt_clip >= 0.999 ? null : s.belt_clip,
      mri_tr_s: s.mri_tr_s, mri_shots_per_tr: s.mri_shots_per_tr, mri_pe_scale_mm_per_l: s.mri_pe_scale_mm_per_l,
      mri_polarity: s.mri_polarity, heart_rate_bpm: s.heart_rate_bpm, rsa_amp_bpm: s.rsa_amp_bpm,
      mayer_amp_bpm: s.mayer_amp_bpm, qrs_mod_depth: s.qrs_mod_depth, noise_level: s.noise_level,
      peak_pmus_cmh2o: s.effort_mode === "pmus" ? s.peak_pmus_cmh2o : null
    };
    S.MECH_KEYS.forEach(function (k) { p[k] = s[k]; });
    return p;
  }

  function simParams() {
    var s = state, ev = eventTimes(), p = {
      model: s.model, duration_s: s.duration_s, fs: s.fs, seed: s.seed,
      rate_bpm: s.rate_bpm, rate_sd_bpm: s.rate_sd_bpm, duty_cycle: s.duty_cycle, vt_l: s.vt_l, vt_cv: s.vt_cv,
      sigh_times_s: s.sigh ? [ev.sigh] : [], sigh_scale: s.sigh_scale,
      hold_intervals_s: s.hold ? [[ev.holdStart, ev.holdLen]] : [], hold_phase: s.hold_phase,
      ac_highpass_hz: s.ac_highpass_hz, belt_clip_quantile: s.belt_clip >= 0.999 ? null : s.belt_clip,
      loose_intervals_s: s.loose ? [[ev.looseStart, ev.looseLen]] : [],
      mri_tr_s: s.mri_tr_s, mri_shots_per_tr: s.mri_shots_per_tr, mri_pe_scale_mm_per_l: s.mri_pe_scale_mm_per_l,
      mri_polarity: s.mri_polarity, ecg_fs: 500, heart_rate_bpm: s.heart_rate_bpm, rsa_amp_bpm: s.rsa_amp_bpm,
      mayer_amp_bpm: s.mayer_amp_bpm, qrs_mod_depth: s.qrs_mod_depth, noise_level: s.noise_level,
      rc_fraction: s.rc_fraction, rc_ab_lag_s: s.rc_ab_lag_s
    };
    if (mech()) {
      p.preset = s.preset;
      S.MECH_KEYS.forEach(function (k) { p[k] = s[k]; });
      p.peak_pmus_cmh2o = s.effort_mode === "pmus" ? s.peak_pmus_cmh2o : null;
      p.swallow_times_s = s.swallow ? [ev.swallow] : [];
    } else {
      p.inh_pause_s = s.inh_pause_s; p.exp_pause_s = s.exp_pause_s; p.swallow_times_s = [];
    }
    return p;
  }

  function pyNum(v) { return String(+(+v).toFixed(4)); }
  function pyVal(v) {
    if (v === null) return "None";
    if (typeof v === "string") return '"' + v + '"';
    if (Array.isArray(v)) {
      if (!v.length) return "()";
      var inner = v.map(pyVal).join(", ");
      return "(" + inner + (v.length === 1 ? ",)" : ")");
    }
    return pyNum(v);
  }
  function pythonCall() {
    var p = simParams(), keys = ["model"];
    if (mech()) keys.push("preset");
    keys = keys.concat(["duration_s", "fs", "seed", "rate_bpm", "rate_sd_bpm", "duty_cycle"]);
    if (mech()) {
      keys.push(p.peak_pmus_cmh2o === null ? "vt_l" : "peak_pmus_cmh2o");
      keys = keys.concat(S.MECH_KEYS);
    } else keys = keys.concat(["vt_l", "inh_pause_s", "exp_pause_s"]);
    keys = keys.concat(["vt_cv", "sigh_times_s", "sigh_scale", "hold_intervals_s", "hold_phase"]);
    if (mech()) keys.push("swallow_times_s");
    keys = keys.concat(["belt_clip_quantile", "ac_highpass_hz", "loose_intervals_s", "noise_level",
      "heart_rate_bpm", "rsa_amp_bpm", "mayer_amp_bpm", "qrs_mod_depth",
      "mri_tr_s", "mri_shots_per_tr", "mri_pe_scale_mm_per_l", "mri_polarity"]);
    if (!mech()) keys = keys.filter(function (k) { return S.MECH_KEYS.indexOf(k) < 0; });
    var lines = keys.map(function (k) { return "    " + k + "=" + pyVal(p[k]) + ","; });
    return "from neuroresp import simulate_respiration\n\nsim = simulate_respiration(\n" + lines.join("\n") + "\n)\n";
  }

  // ------------------------------------------------------------------
  // Drawing
  // ------------------------------------------------------------------
  function setupCanvas(cv, w, h) {
    var dpr = window.devicePixelRatio || 1, wp = Math.round(w * dpr), hp = Math.round(h * dpr);
    if (cv.width !== wp || cv.height !== hp) {
      cv.style.width = w + "px"; cv.style.height = h + "px";
      cv.width = wp; cv.height = hp;
    }
    var ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return ctx;
  }

  function range(arrs) {
    var lo = Infinity, hi = -Infinity;
    arrs.forEach(function (a) { for (var i = 0; i < a.length; i++) { var v = a[i]; if (v < lo) lo = v; if (v > hi) hi = v; } });
    if (!isFinite(lo)) { lo = -1; hi = 1; }
    if (hi - lo < 1e-9) { lo -= 0.5; hi += 0.5; }
    return [lo, hi];
  }
  function rescale(a, lo, hi) {
    var r = range([a]), out = new Float64Array(a.length), k = (hi - lo) / (r[1] - r[0]);
    for (var i = 0; i < a.length; i++) out[i] = lo + (a[i] - r[0]) * k;
    return out;
  }

  function drawSeries(ctx, s, X, Y) {
    var t = s.t, y = s.y, n = t.length;
    if (!n) return;
    ctx.save();
    ctx.globalAlpha = s.alpha || 1;
    ctx.strokeStyle = ctx.fillStyle = s.color;
    ctx.lineWidth = s.width || 1.25;
    ctx.lineJoin = "round";
    ctx.setLineDash(s.dash || []);
    if (s.dots) {
      for (var d = 0; d < n; d++) { ctx.beginPath(); ctx.arc(X(t[d]), Y(y[d]), 2.6, 0, 2 * Math.PI); ctx.fill(); }
      ctx.restore();
      return;
    }
    ctx.beginPath();
    var spanPx = Math.abs(X(t[n - 1]) - X(t[0])) || 1;
    if (n <= spanPx * 2) {
      for (var i = 0; i < n; i++) { if (i) ctx.lineTo(X(t[i]), Y(y[i])); else ctx.moveTo(X(t[i]), Y(y[i])); }
    } else {
      var col = null, mn = 0, mx = 0, started = false;
      for (var j = 0; j <= n; j++) {
        var px = j < n ? Math.floor(X(t[j])) : null;
        if (px !== col) {
          if (col !== null) {
            if (!started) { ctx.moveTo(col + 0.5, Y(mn)); started = true; } else ctx.lineTo(col + 0.5, Y(mn));
            ctx.lineTo(col + 0.5, Y(mx));
          }
          if (j < n) { col = px; mn = mx = y[j]; }
        } else { if (y[j] < mn) mn = y[j]; if (y[j] > mx) mx = y[j]; }
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  function stripSeries(k, sim) {
    var T = sim.time, V = sim.volume, ov = { color: ACCENT, alpha: 0.6, width: 1.1 }, out = { main: [], overlay: [] };
    function o(t, y) { return Object.assign({ t: t, y: y }, ov); }
    if (k === "flow") out.main.push({ t: T, y: sim.flow, color: INK });
    else if (k === "pressure") {
      var r = range([sim.pressure]), half = Math.max(Math.abs(r[1] - 0.1), Math.abs(r[0] - 0.1)), fr = range([sim.flow]);
      var kf = half / Math.max(Math.abs(fr[0]), Math.abs(fr[1]), 1e-9), lin = new Float64Array(sim.n);
      for (var i = 0; i < sim.n; i++) lin[i] = 0.1 + sim.flow[i] * kf;
      out.main.push({ t: T, y: sim.pressure, color: INK });
      out.overlay.push(o(T, lin));
    } else if (k === "bands") {
      var rcf = sim.params.rc_fraction, tr = new Float64Array(sim.n), ta = new Float64Array(sim.n);
      for (var j = 0; j < sim.n; j++) { tr[j] = rcf * V[j]; ta[j] = (1 - rcf) * V[j]; }
      out.main.push({ t: T, y: sim.rc, color: INK }, { t: T, y: sim.ab, color: BLUE });
      out.overlay.push(o(T, tr), o(T, ta));
    } else if (k === "bandsum") {
      var sum = new Float64Array(sim.n);
      for (var m = 0; m < sim.n; m++) sum[m] = sim.rc[m] + sim.ab[m];
      out.main.push({ t: T, y: sum, color: INK });
      out.overlay.push(o(T, V));
    } else if (k === "belt") {
      var off = S.median(sim.belt) - S.median(sim.beltSource), src = new Float64Array(sim.n);
      for (var b = 0; b < sim.n; b++) src[b] = sim.beltSource[b] + off;
      out.main.push({ t: T, y: sim.belt, color: INK });
      out.overlay.push(o(T, src));
      out.rangeWithOverlay = true;
      if (sim.rail !== null) out.rail = sim.rail;
    } else if (k === "ecg") {
      var er = range([sim.ecg]);
      out.main.push({ t: sim.ecgTime, y: sim.ecg, color: INK, width: 1 });
      out.overlay.push(Object.assign(o(T, rescale(V, er[0] + 0.15 * (er[1] - er[0]), er[1] - 0.15 * (er[1] - er[0]))), { alpha: 0.45 }));
    } else if (k === "ppg") {
      var pr = range([sim.ppg]);
      out.main.push({ t: T, y: sim.ppg, color: INK });
      out.overlay.push(Object.assign(o(T, rescale(V, pr[0] + 0.15 * (pr[1] - pr[0]), pr[1] - 0.15 * (pr[1] - pr[0]))), { alpha: 0.45 }));
    } else if (k === "effort") out.main.push({ t: T, y: sim.pmus, color: INK });
    else if (k === "mri") {
      out.main.push({ t: sim.mriSubTime, y: sim.mriSub, color: INK });
      out.main.push({ t: sim.mriVolTime, y: sim.mriVol, color: BLUE, dash: [4, 3], width: 1.2 });
      out.main.push({ t: sim.mriVolTime, y: sim.mriVol, color: BLUE, dots: true });
      out.overlay.push(o(T, sim.pe));
      out.rangeWithOverlay = true;
    }
    return out;
  }

  function eventSpans(sim, beltShown) {
    var spans = [];
    sim.sighWindows.forEach(function (w) { spans.push({ a: w[0], b: w[1], fill: "rgba(166,62,43,0.07)", label: "Sigh", color: ACCENT }); });
    sim.holdWindows.forEach(function (w) { spans.push({ a: w[0], b: w[1], fill: "rgba(32,91,144,0.09)", label: "Breath hold", color: BLUE }); });
    sim.swallowWindows.forEach(function (w) { spans.push({ a: w[0], b: w[1], fill: "rgba(21,33,43,0.10)", label: "Swallow", color: INK }); });
    if (beltShown) {
      sim.looseWindows.forEach(function (w) { spans.push({ a: w[0], b: w[1], fill: "rgba(21,33,43,0.07)", label: "Loose strap", color: INK }); });
      var start = -1, labelled = false;
      for (var i = 0; i <= sim.n; i++) {
        var c = i < sim.n && sim.clipped[i];
        if (c && start < 0) start = i;
        if (!c && start >= 0) {
          spans.push({ a: start / sim.fs, b: i / sim.fs, fill: "rgba(166,62,43,0.16)", label: labelled ? null : "Belt clipped", color: ACCENT });
          labelled = true; start = -1;
        }
      }
    }
    return spans;
  }

  function wrapText(ctx, text, x, y, maxW, lh, maxY) {
    var words = text.split(" "), line = "", lines = 0;
    function put(s) { if (maxY === undefined || y + lines * lh <= maxY) ctx.fillText(s, x, y + lines * lh); lines++; }
    words.forEach(function (w) {
      var test = line ? line + " " + w : w;
      if (ctx.measureText(test).width > maxW && line) { put(line); line = w; } else line = test;
    });
    if (line) put(line);
    return lines;
  }

  function countLines(ctx, text, maxW) {
    var words = text.split(" "), line = "", lines = 0;
    words.forEach(function (w) {
      var test = line ? line + " " + w : w;
      if (ctx.measureText(test).width > maxW && line) { lines++; line = w; } else line = test;
    });
    return lines + (line ? 1 : 0);
  }

  function drawStrips(sim) {
    var cv = $("strips"), W = cv.parentElement.clientWidth, narrow = W < 700;
    var keys = state.order.filter(function (k) { return state.shown[k] && available(k); });
    var total = narrow ? 460 : 620, h = keys.length ? clamp(total / keys.length, 70, 250) : 0;
    var top = 22, axisH = 30, H = keys.length ? top + h * keys.length + axisH : 60;
    var ctx = setupCanvas(cv, W, H);
    if (!keys.length) {
      ctx.fillStyle = MUTED; ctx.font = "14px " + SANS; ctx.fillText("Tick a recording in the list to show it.", 0, 30);
      return;
    }
    var L = narrow ? 98 : 150, x0 = L, x1 = W - 6, dur = sim.params.duration_s, plotH = h * keys.length, off = sim.labelOffset || 0;
    function X(t) { return x0 + t / dur * (x1 - x0); }

    var spans = eventSpans(sim, keys.indexOf("belt") >= 0), lastRight = -Infinity;
    ctx.font = "12px " + SANS;
    spans.forEach(function (sp) {
      ctx.fillStyle = sp.fill;
      ctx.fillRect(X(sp.a), top, Math.max(1.5, X(sp.b) - X(sp.a)), plotH);
    });
    spans.slice().sort(function (p, q) { return p.a - q.a; }).forEach(function (sp) {
      if (!sp.label) return;
      var cx = X((sp.a + sp.b) / 2), w = ctx.measureText(sp.label).width, left = clamp(cx - w / 2, x0, x1 - w);
      if (left < lastRight + 8) return;
      ctx.fillStyle = sp.color; ctx.fillText(sp.label, left, 14);
      lastRight = left + w;
    });

    var step = dur > 60 ? 10 : 5;
    for (var s = Math.ceil(off - 1e-9); s <= off + dur + 1e-9; s += 1) {
      ctx.strokeStyle = s % step === 0 ? LINE : GRID;
      ctx.lineWidth = 1;
      var gx = Math.round(X(s - off)) + 0.5;
      ctx.beginPath(); ctx.moveTo(gx, top); ctx.lineTo(gx, top + plotH); ctx.stroke();
    }
    ctx.fillStyle = MUTED; ctx.font = "12px " + SANS; ctx.textAlign = "center";
    for (s = Math.ceil(off / step - 1e-9) * step; s <= off + dur + 1e-9; s += step) {
      var lx = X(s - off);
      if (lx > x0 + 8 || !off) ctx.fillText(String(s), lx, top + plotH + 16);
    }
    ctx.fillText("Time (s)", (x0 + x1) / 2, top + plotH + 29 > H ? H - 2 : top + plotH + 29);
    ctx.textAlign = "left";

    keys.forEach(function (k, idx) {
      var yTop = top + idx * h, yBot = yTop + h, ser = stripSeries(k, sim);
      ctx.strokeStyle = LINE; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, Math.round(yBot) + 0.5); ctx.lineTo(x1, Math.round(yBot) + 0.5); ctx.stroke();
      var arrs = ser.main.map(function (m) { return m.y; });
      if (ser.rangeWithOverlay && state.overlay) arrs = arrs.concat(ser.overlay.map(function (m) { return m.y; }));
      var r = range(arrs);
      if (sim.live) r = steadyRange(k, r);
      var pad = (r[1] - r[0]) * 0.08, lo = r[0] - pad, hi = r[1] + pad;
      function Y(v) { return yBot - 6 - (v - lo) / (hi - lo) * (h - 12); }
      ctx.save();
      ctx.beginPath(); ctx.rect(x0, yTop, x1 - x0, h); ctx.clip();
      if (state.overlay) ser.overlay.forEach(function (o) { drawSeries(ctx, o, X, Y); });
      if (ser.rail !== undefined) {
        ctx.strokeStyle = ACCENT; ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x0, Y(ser.rail)); ctx.lineTo(x1, Y(ser.rail)); ctx.stroke(); ctx.setLineDash([]);
      }
      ser.main.forEach(function (m) { drawSeries(ctx, m, X, Y); });
      ctx.restore();
      ctx.fillStyle = INK; ctx.font = "500 13.5px " + SANS;
      var used = wrapText(ctx, STRIPS[k].name, 0, yTop + 18, L - 12, 16, yBot - 4);
      ctx.fillStyle = MUTED; ctx.font = "11.5px " + SANS;
      var unitY = yTop + 18 + used * 16, unitLines = countLines(ctx, STRIPS[k].unit, L - 12);
      if (unitY + (unitLines - 1) * 14 <= yBot - 4) wrapText(ctx, STRIPS[k].unit, 0, unitY, L - 12, 14);
    });
  }

  function niceTicks(lo, hi, n) {
    var span = hi - lo, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw))), steps = [1, 2, 2.5, 5, 10], st = mag;
    for (var i = 0; i < steps.length; i++) if (raw <= steps[i] * mag) { st = steps[i] * mag; break; }
    var out = [];
    for (var v = Math.ceil(lo / st) * st; v <= hi + 1e-9; v += st) out.push(+v.toFixed(6));
    return out;
  }

  function drawLoop(cv, sim, summary, xs, ys, xLabel, yLabel, xFromZero, key) {
    var W = cv.parentElement.clientWidth, H = clamp(Math.round(W * 0.85), 190, 280), ctx = setupCanvas(cv, W, H);
    var box = { l: 46, r: W - 8, t: 8, b: H - 36 }, rows = summary.breaths;
    var segs = rows.map(function (rw) {
      return { lo: Math.round(rw.start * sim.fs), hi: Math.min(sim.n - 1, Math.round(rw.end * sim.fs)), sigh: rw.sigh };
    });
    // Live view: the breath in progress, drawn up to the newest sample.
    if (summary.current && summary.current[1] > summary.current[0]) segs.push({ lo: summary.current[0], hi: summary.current[1], current: true });
    if (!segs.length) { ctx.fillStyle = MUTED; ctx.font = "13px " + SANS; ctx.fillText("No complete breaths in view.", box.l, 30); return; }
    var xr = [Infinity, -Infinity], yr = [Infinity, -Infinity];
    segs.forEach(function (sg) {
      for (var i = sg.lo; i <= sg.hi; i++) {
        xr[0] = Math.min(xr[0], xs[i]); xr[1] = Math.max(xr[1], xs[i]); yr[0] = Math.min(yr[0], ys[i]); yr[1] = Math.max(yr[1], ys[i]);
      }
    });
    if (xFromZero) xr[0] = Math.min(0, xr[0]);
    if (sim.live && key) { xr = steadyRange(key + "x", xr); yr = steadyRange(key + "y", yr); }
    var xp = (xr[1] - xr[0]) * 0.06 || 0.1, yp = (yr[1] - yr[0]) * 0.08 || 0.1;
    if (!xFromZero) xr[0] -= xp;
    xr[1] += xp; yr[0] -= yp; yr[1] += yp;
    function X(v) { return box.l + (v - xr[0]) / (xr[1] - xr[0]) * (box.r - box.l); }
    function Y(v) { return box.b - (v - yr[0]) / (yr[1] - yr[0]) * (box.b - box.t); }
    ctx.font = "11.5px " + SANS; ctx.fillStyle = MUTED; ctx.strokeStyle = GRID; ctx.lineWidth = 1;
    niceTicks(xr[0], xr[1], 4).forEach(function (v) {
      ctx.beginPath(); ctx.moveTo(Math.round(X(v)) + 0.5, box.t); ctx.lineTo(Math.round(X(v)) + 0.5, box.b); ctx.stroke();
      ctx.textAlign = "center"; ctx.fillText(String(v), X(v), box.b + 14);
    });
    niceTicks(yr[0], yr[1], 4).forEach(function (v) {
      ctx.beginPath(); ctx.moveTo(box.l, Math.round(Y(v)) + 0.5); ctx.lineTo(box.r, Math.round(Y(v)) + 0.5); ctx.stroke();
      ctx.textAlign = "right"; ctx.fillText(String(v), box.l - 5, Y(v) + 4);
    });
    ctx.strokeStyle = LINE;
    ctx.beginPath(); ctx.moveTo(box.l, box.t); ctx.lineTo(box.l, box.b); ctx.lineTo(box.r, box.b); ctx.stroke();
    if (yr[0] < 0 && yr[1] > 0) {
      ctx.strokeStyle = "#b9b7af"; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(box.l, Y(0)); ctx.lineTo(box.r, Y(0)); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.textAlign = "center"; ctx.fillStyle = MUTED; ctx.fillText(xLabel, (box.l + box.r) / 2, H - 6);
    ctx.save(); ctx.translate(11, (box.t + box.b) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText(yLabel, 0, 0); ctx.restore();
    ctx.textAlign = "left";
    var lastNormal = -1, hasCurrent = segs.some(function (sg) { return sg.current; });
    if (!hasCurrent) segs.forEach(function (sg, i) { if (!sg.sigh) lastNormal = i; });
    ctx.save();
    ctx.beginPath(); ctx.rect(box.l, box.t, box.r - box.l, box.b - box.t); ctx.clip();
    segs.forEach(function (sg, i) {
      ctx.beginPath();
      for (var j = sg.lo; j <= sg.hi; j++) { if (j === sg.lo) ctx.moveTo(X(xs[j]), Y(ys[j])); else ctx.lineTo(X(xs[j]), Y(ys[j])); }
      var bold = sg.current || i === lastNormal;
      ctx.strokeStyle = sg.sigh ? ACCENT : INK;
      ctx.globalAlpha = bold ? 1 : sg.sigh ? 0.7 : 0.28;
      ctx.lineWidth = bold ? 1.8 : 1.1;
      ctx.stroke();
      if (sg.current) {
        ctx.fillStyle = ACCENT;
        ctx.beginPath(); ctx.arc(X(xs[sg.hi]), Y(ys[sg.hi]), 3.5, 0, 2 * Math.PI); ctx.fill();
      }
    });
    ctx.restore();
  }

  function drawNumbers(summary) {
    function v(x, d) { return isFinite(x) ? fix(x, d) : "\u2013"; }
    var rows = [
      [v(summary.rate, 1), "breaths per minute"],
      [v(summary.vt, 2), "litres per breath (tidal volume)"],
      [v(summary.tptef, 2), "tPTEF/Te: when expiratory flow peaks, as a share of breathing out"],
      [v(summary.vee, 2), "litres left in the lungs at the end of breathing out (Vee)"],
      [isFinite(summary.phase) ? fix(summary.phase, 0) + "\u00b0" : "\u2013", "chest\u2013abdomen phase (negative: abdomen first)"]
    ];
    if (mech() && isFinite(summary.pmus)) rows.push([v(summary.pmus, 1), "cmH\u2082O peak breathing muscle effort"]);
    $("numbers").innerHTML = rows.map(function (r) { return "<dt>" + r[0] + "</dt><dd>" + r[1] + "</dd>"; }).join("");
  }

  // ------------------------------------------------------------------
  // Main loop
  // ------------------------------------------------------------------
  var lastSim = null, pending = false;
  function schedule() {
    if (live()) { applyLiveSettings(); liveDirty = true; return; }
    if (pending) return;
    pending = true;
    requestAnimationFrame(function () { pending = false; render(); });
  }

  // Live view: the stream runs on the animation clock and the strips scroll. A hidden tab
  // pauses the clock, because each frame advances by at most 0.1 s.
  var stream = null, liveClock = 0, lastTs = null, liveRaf = null, liveDirty = true, lastLower = 0, liveRanges = {};

  function startLive() {
    var p = liveParams();
    stream = new Live(p);
    liveClock = 0;
    try { liveClock = Math.min(state.duration_s, 90) + 1; stream.advanceTo(liveClock); $("status").textContent = ""; }
    catch (err) { $("status").textContent = "These settings don\u2019t fit together: " + err.message + "."; }
    lastTs = null; liveDirty = true; liveRanges = {};
    if (liveRaf === null) liveRaf = requestAnimationFrame(tick);
  }

  function stopLive() {
    if (liveRaf !== null) cancelAnimationFrame(liveRaf);
    liveRaf = null; stream = null;
  }

  function applyLiveSettings() {
    if (!stream) return;
    var p = liveParams();
    if (p.fs !== stream.fs || p.seed !== stream.seed) { startLive(); return; }
    stream.p = p;
  }

  // Strip scales widen at once and narrow slowly, so the traces don't jump as they scroll.
  function steadyRange(k, r) {
    var old = liveRanges[k];
    if (!old) { liveRanges[k] = r.slice(); return r; }
    var lo = r[0] < old[0] ? r[0] : old[0] + (r[0] - old[0]) * 0.04;
    var hi = r[1] > old[1] ? r[1] : old[1] + (r[1] - old[1]) * 0.04;
    liveRanges[k] = [lo, hi];
    return [lo, hi];
  }

  function tick(ts) {
    liveRaf = requestAnimationFrame(tick);
    if (!stream) return;
    var dt = lastTs === null ? 0 : Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;
    try {
      if (!state.paused) { liveClock += dt; stream.advanceTo(liveClock); liveDirty = true; }
      if (!liveDirty) return;
      liveDirty = false;
      var win = stream.window(state.duration_s, 0.02);
      lastSim = win;
      drawStrips(win);
      var done = win.breaths.slice(-5), loops = {
        breaths: done.map(function (b) { return { start: b.lo / win.fs, end: b.hi / win.fs, sigh: b.sigh }; }),
        current: [done.length ? done[done.length - 1].hi : Math.max(0, win.n - 5 * win.fs), win.n - 1]
      };
      drawLoop($("fv"), win, loops, win.volume, win.flow, "Volume above resting level (L)", "Flow (L/s), breathing in up", true, "fv");
      drawLoop($("km"), win, loops, win.ab, win.rc, "Abdomen band (L)", "Chest band (L)", false, "km");
      if (ts - lastLower > 250 || state.paused) {
        lastLower = ts;
        drawNumbers(stream.summary());
        $("pyCode").textContent = pythonCall();
      }
      window.__simOK = true;
    } catch (err) {
      $("status").textContent = "These settings don\u2019t fit together: " + err.message + ".";
      state.paused = true; syncEvents();
    }
  }

  function render() {
    var sim;
    try {
      sim = S.simulate(simParams());
      $("status").textContent = "";
    } catch (err) {
      $("status").textContent = "These settings don\u2019t fit together: " + err.message + ". Try a shorter hold or a longer recording.";
      return;
    }
    lastSim = sim;
    var summary = S.breathSummary(sim);
    drawStrips(sim);
    drawLoop($("fv"), sim, summary, sim.volume, sim.flow, "Volume above resting level (L)", "Flow (L/s), breathing in up", true);
    drawLoop($("km"), sim, summary, sim.ab, sim.rc, "Abdomen band (L)", "Chest band (L)", false);
    drawNumbers(summary);
    $("pyCode").textContent = pythonCall();
    window.__simOK = true;
  }

  // ------------------------------------------------------------------
  // Wiring
  // ------------------------------------------------------------------
  document.querySelectorAll("[data-preset]").forEach(function (b) { b.addEventListener("click", function () { choosePreset(b.dataset.preset); }); });
  document.querySelectorAll("[data-mode]").forEach(function (b) {
    b.addEventListener("click", function () { state.mode = b.dataset.mode; renderControls(); });
  });
  document.querySelectorAll("[data-names]").forEach(function (b) {
    b.addEventListener("click", function () { state.names = b.dataset.names; renderControls(); });
  });
  document.querySelectorAll("[data-view]").forEach(function (b) { b.addEventListener("click", function () { setView(b.dataset.view); }); });
  $("pause").addEventListener("click", togglePause);
  $("overlay").addEventListener("change", function (e) { state.overlay = e.target.checked; schedule(); });
  $("copyPy").addEventListener("click", function () {
    var text = pythonCall(), status = $("copyStatus");
    function done(ok) { status.textContent = ok ? "Copied." : "Select the call below and copy it."; setTimeout(function () { status.textContent = ""; }, 2500); }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); });
    else {
      var ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(ta); done(ok);
    }
  });
  var resizeTimer = null;
  window.addEventListener("resize", function () { clearTimeout(resizeTimer); resizeTimer = setTimeout(schedule, 120); });

  if (/[?&]view=snapshot/.test(location.search)) state.view = "snapshot";
  renderEvents();
  renderControls();
  renderStripList();
  if (live()) startLive(); else render();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
})();

