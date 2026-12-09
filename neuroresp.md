---
layout: page
title: Neuroresp
nav_title: Neuroresp
permalink: /neuroresp/
published: true
---

[`neuroresp`](https://brain-body-cognition.github.io/neuroresp/) recovers breathing indirectly from fMRI, MEG, fNIRS and pulse recordings (PPG). Its denoising tools help remove respiratory artefacts from neuroimaging data. [`phrenic`](https://brain-body-cognition.github.io/phrenic/docs/) detects respiratory landmarks, pauses and events in direct sensor recordings and produces HTML quality reports. Its forward model shows how the same breath appears across sensors in the [interactive simulator](https://brain-body-cognition.github.io/phrenic/).

<p class="nr-actions">
  <a class="nr-btn nr-btn-primary" href="https://brain-body-cognition.github.io/phrenic/">Open the interactive simulator &rarr;</a>
  <a class="nr-btn" href="https://brain-body-cognition.github.io/phrenic/?view=reconstruct">Cross-sensor Reconstruct view</a>
  <a class="nr-btn" href="https://brain-body-cognition.github.io/neuroresp/">neuroresp documentation</a>
  <a class="nr-btn" href="https://github.com/brain-body-cognition/neuroresp">neuroresp on GitHub</a>
  <a class="nr-btn" href="https://github.com/brain-body-cognition/phrenic">phrenic on GitHub</a>
</p>

<figure class="nr-media">
  <a href="https://brain-body-cognition.github.io/phrenic/" aria-label="Open the interactive phrenic breathing simulator">
    <video autoplay loop muted playsinline preload="metadata" poster="{{ '/images/neuroresp/preview_split.png' | relative_url }}">
      <source src="{{ '/images/neuroresp/neuroresp-3d-split.mp4' | relative_url }}" type="video/mp4">
    </video>
  </a>
  <figcaption>Live interactive simulator: one physics-driven lung and chest-wall model driving 3D anatomy, airflow, paired chest and abdomen bands, a clipped pneumatic belt, ECG, and capnography simultaneously. <a href="https://brain-body-cognition.github.io/phrenic/">Try it live</a>.</figcaption>
</figure>

## What they do

- **Recover breathing from brain scans:** Extract breath-by-breath timing and phase directly from raw multiband or single-band fMRI slices (`neuroresp extract`), fast-TR motion logs (`neuroresp motion`), chest ECG in MEG/EEG, and continuous MEG head-position coils (`neuroresp meg`).
- **Remove respiratory artefacts from fMRI:** Build fast phase and slow vascular (`RV` + Birn RRF) regressors for `fMRIPrep`, `nilearn`, and post-`tedana` multi-echo pipelines using nearly BOLD-free Echo 1 (`neuroresp denoise`), and strip thoracic field shifts from framewise displacement before censoring.
- **Simulate coupled lung mechanics and sensors with `phrenic`:** Generate paired airflow, nasal pressure, capnography (square wave and two-unit shark-fin), sleep thermistors, dual-band RIP, clipped AC belts, thoracic impedance, ECG, finger PPG, MEG head coils, MRI shifts, and two-pool alveolar/venous CO₂ kinetics and delayed BOLD waves (`phrenic simulate`, `simulate_two_pool_co2`), or project one or two real recordings across unobserved sensors with 90% credible bands and optional age, sex, height, and BMI priors (`replay_sensor_array`).

<figure class="nr-media">
  <video autoplay loop muted playsinline preload="metadata" poster="{{ '/images/neuroresp/preview_sensors.png' | relative_url }}">
    <source src="{{ '/images/neuroresp/neuroresp-sensors.mp4' | relative_url }}" type="video/mp4">
  </video>
  <figcaption>A deep sigh hits the digital ceiling of a pneumatic scanner belt (flattening at the dashed rail) while airflow, chest and abdomen bands, ECG, and capnography continue tracking the full breath.</figcaption>
</figure>

<figure class="nr-media">
  <a href="https://brain-body-cognition.github.io/phrenic/?view=reconstruct" aria-label="Open the Reconstruct cross-sensor view">
    <img src="{{ '/images/neuroresp/preview_reconstruct.png' | relative_url }}" alt="Reconstruct view projecting unobserved breathing sensors with 90 percent credible bands and demographic priors from a real respiratory belt recording">
  </a>
  <figcaption>Reconstruct view: starting from a real respiratory belt recording, the model projects unobserved sensors with 90% credible bands, scores them against the held-out real ECG heart-rate wave, and tightens bands with lifespan demographic priors. <a href="https://brain-body-cognition.github.io/phrenic/?view=reconstruct">Try Reconstruct live</a>.</figcaption>
</figure>

## Install and documentation

Install `neuroresp`:

```sh
python -m pip install neuroresp
```

Install `python -m pip install "neuroresp[meg]"` for raw MEG and EEG readers.

- [neuroresp documentation](https://brain-body-cognition.github.io/neuroresp/) and [usage guide](https://brain-body-cognition.github.io/neuroresp/usage/)
- [phrenic documentation](https://brain-body-cognition.github.io/phrenic/docs/): [model and real-data calibration](https://brain-body-cognition.github.io/phrenic/docs/model/) and a [lung mechanics and sensors tutorial](https://brain-body-cognition.github.io/phrenic/docs/tutorials/lung-mechanics-and-sensors/)
- [Interactive breathing simulator](https://brain-body-cognition.github.io/phrenic/) (Live, Snapshot, and [Reconstruct](https://brain-body-cognition.github.io/phrenic/?view=reconstruct) views with 13 presets and real open-access snippets)

## Group resources

[Brain, Body & Cognition Group](https://brain-body-cognition.github.io/) · [Papers](https://brain-body-cognition.github.io/papers/) · [phrenic](https://brain-body-cognition.github.io/phrenic/) · [neuroresp](https://brain-body-cognition.github.io/neuroresp/) · [HARP](https://github.com/brain-body-cognition/harp) · [HERA](https://brain-body-cognition.github.io/#hera)

[Working Paper 2026-01](https://brain-body-cognition.github.io/papers/phrenic-detection-qc/) reports the benchmark for direct respiratory event detection.

## Citation

Lindsay, S. (2026). *neuroresp: Open-source Python toolkit for measuring and modelling human breathing in neuroimaging and physiology* [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.24832244 · [PyPI](https://pypi.org/project/neuroresp/) · [GitHub](https://github.com/brain-body-cognition/neuroresp)
