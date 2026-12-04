---
layout: page
title: Neuroresp
nav_title: Neuroresp
permalink: /neuroresp/
published: true
---

`neuroresp` is an open-source Python toolkit and interactive browser simulator for measuring, cleaning, and modelling human breathing across physiology and brain imaging. Every method runs on signal physics and respiratory mechanics in pure NumPy and SciPy, with zero training data and one shared BIDS-style output format.

<p class="nr-actions">
  <a class="nr-btn nr-btn-primary" href="{{ '/explainers/breathing-simulator/' | relative_url }}">Open the interactive simulator &rarr;</a>
  <a class="nr-btn" href="{{ '/explainers/breathing-simulator/?view=reconstruct' | relative_url }}">Cross-sensor Reconstruct view</a>
  <a class="nr-btn" href="https://pypi.org/project/neuroresp/">PyPI</a>
  <a class="nr-btn" href="https://github.com/shanelindsay/neuroresp">GitHub repository &amp; docs</a>
</p>

<figure class="nr-media">
  <a href="{{ '/explainers/breathing-simulator/' | relative_url }}" aria-label="Open the interactive Neuroresp breathing simulator">
    <video autoplay loop muted playsinline preload="metadata" poster="{{ '/images/neuroresp/preview_split.png' | relative_url }}">
      <source src="{{ '/images/neuroresp/neuroresp-3d-split.mp4' | relative_url }}" type="video/mp4">
    </video>
  </a>
  <figcaption>Live interactive simulator: one physics-driven lung and chest-wall model driving 3D anatomy, airflow, paired chest and abdomen bands, a clipped pneumatic belt, ECG, and capnography simultaneously. <a href="{{ '/explainers/breathing-simulator/' | relative_url }}">Try it live</a>.</figcaption>
</figure>

## What it does

- **Recover breathing from brain scans:** Extract breath-by-breath timing and phase directly from raw multiband or single-band fMRI slices (`neuroresp extract`), fast-TR motion logs (`neuroresp motion`), chest ECG in MEG/EEG, and continuous MEG head-position coils (`neuroresp meg`).
- **Remove respiratory artefacts from fMRI:** Build fast phase and slow vascular (`RV` + Birn RRF) regressors for `fMRIPrep`, `nilearn`, and post-`tedana` multi-echo pipelines using nearly BOLD-free Echo 1 (`neuroresp denoise`), and strip thoracic field shifts from framewise displacement before censoring.
- **Clean peripheral belts and direct airflow:** Separate rail clipping from loose straps, rescue clipped stretches continuously by fusing belt, MRI B0, and ECG traces (`neuroresp fuse` / `fuse_waveforms`), segment four chest-wall movement states on calibrated DC RIP (`neuroresp belt`), and extract relative pauses and calibrated ventilation from spirometry and nasal cannulas (`neuroresp airflow`).
- **Simulate coupled lung mechanics and sensors:** Generate paired airflow, nasal pressure, capnography (square wave and two-unit shark-fin), sleep thermistors, dual-band RIP, clipped AC belts, thoracic impedance, ECG, finger PPG, MEG head coils, MRI shifts, and two-pool alveolar/venous CO₂ kinetics and delayed BOLD waves (`neuroresp simulate`, `simulate_two_pool_co2`), or project one or two real recordings across unobserved sensors with 90% credible bands and optional age, sex, height, and BMI priors (`replay_sensor_array`).

<figure class="nr-media">
  <video autoplay loop muted playsinline preload="metadata" poster="{{ '/images/neuroresp/preview_sensors.png' | relative_url }}">
    <source src="{{ '/images/neuroresp/neuroresp-sensors.mp4' | relative_url }}" type="video/mp4">
  </video>
  <figcaption>A deep sigh hits the digital ceiling of a pneumatic scanner belt (flattening at the dashed rail) while airflow, chest and abdomen bands, ECG, and capnography continue tracking the full breath.</figcaption>
</figure>

<figure class="nr-media">
  <a href="{{ '/explainers/breathing-simulator/?view=reconstruct' | relative_url }}" aria-label="Open the Reconstruct cross-sensor view">
    <img src="{{ '/images/neuroresp/preview_reconstruct.png' | relative_url }}" alt="Reconstruct view projecting unobserved breathing sensors with 90 percent credible bands and demographic priors from a real respiratory belt recording">
  </a>
  <figcaption>Reconstruct view: starting from a real respiratory belt recording, the model projects unobserved sensors with 90% credible bands, scores them against the held-out real ECG heart-rate wave, and tightens bands with lifespan demographic priors. <a href="{{ '/explainers/breathing-simulator/?view=reconstruct' | relative_url }}">Try Reconstruct live</a>.</figcaption>
</figure>

## Install and documentation

Install in Python 3.11 or newer:

```sh
python -m pip install neuroresp
```

Install `python -m pip install "neuroresp[meg]"` for raw MEG and EEG readers.

- [Interactive breathing simulator]({{ '/explainers/breathing-simulator/' | relative_url }}) (Live, Snapshot, and [Reconstruct]({{ '/explainers/breathing-simulator/?view=reconstruct' | relative_url }}) views with 13 presets and real open-access snippets)
- [Six worked tutorials](https://github.com/shanelindsay/neuroresp/blob/main/docs/tutorials/index.md) (belts and airflow, fMRI extraction and denoising, MEG/ECG, lung mechanics, and cross-sensor replay and fusion)
- [Simulation model and real-data comparison](https://github.com/shanelindsay/neuroresp/blob/main/docs/simulation.md)
- [Scientific approach and validation limits](https://github.com/shanelindsay/neuroresp/blob/main/docs/approach.md)
- [CLI usage and Python API](https://github.com/shanelindsay/neuroresp/blob/main/docs/usage.md)

## Citation

Lindsay, S. (2026). *neuroresp: Open-source Python toolkit for measuring and modelling human breathing in neuroimaging and physiology* (Version 0.1.1) [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.24832244 · [PyPI](https://pypi.org/project/neuroresp/) · [GitHub](https://github.com/shanelindsay/neuroresp)
