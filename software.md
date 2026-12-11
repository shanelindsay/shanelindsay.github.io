---
layout: page
title: Software & Data
nav_title: Software
permalink: /software/
published: true
---

Our open-source tools and harmonised research archives are maintained under [Brain, Body & Cognition](https://brain-body-cognition.github.io/) at [github.com/brain-body-cognition](https://github.com/brain-body-cognition).

## Physiological measurement and modelling

<h3 style="display: inline-flex; align-items: center; gap: 0.55rem;"><img src="https://brain-body-cognition.github.io/assets/logos/phrenic-icon-light.svg" alt="" style="display: inline-block; width: auto; height: 26px; margin: 0;" /><span> phrenic</span></h3>

[`phrenic`](https://github.com/brain-body-cognition/phrenic) provides direct respiratory landmark, pause, and event detection with HTML quality reports, alongside mechanistic forward modelling of how breathing appears across physiological sensors and an interactive browser simulator installable as an offline web app (PWA).

[phrenic Lab](https://brain-body-cognition.github.io/phrenic/), [Documentation](https://brain-body-cognition.github.io/phrenic/docs/), [GitHub](https://github.com/brain-body-cognition/phrenic), [PyPI](https://pypi.org/project/phrenic/)


<p style="margin: 1rem 0 1.4rem;">
  <a href="https://brain-body-cognition.github.io/phrenic/#mode=explore&story=bedside&state=quiet&disp=monitors">
    <img src="https://raw.githubusercontent.com/brain-body-cognition/phrenic/main/docs/figures/readme_phrenic_web_bedside_monitors.png" alt="phrenic Lab Bedside and Anaesthesia view with translucent subject and live multiparameter monitor" style="width: 100%; height: auto; border-radius: 8px; border: 1px solid #d8d2c5;" loading="lazy" />
  </a>
</p>

<h3 style="display: inline-flex; align-items: center; gap: 0.55rem;"><img src="https://brain-body-cognition.github.io/assets/logos/neuroresp-icon-light.svg" alt="" style="display: inline-block; width: auto; height: 26px; margin: 0;" /><span> neuroresp</span></h3>

[`neuroresp`](https://github.com/brain-body-cognition/neuroresp) recovers breathing indirectly from brain scans and pulse sensors (fMRI, MEG, fNIRS, and PPG) and provides tools for removing respiratory artefacts from neuroimaging data.

[Documentation](https://brain-body-cognition.github.io/neuroresp/), [Respiratory Motion Explainer](https://brain-body-cognition.github.io/neuroresp/explainers/respiratory-motion/), [GitHub](https://github.com/brain-body-cognition/neuroresp), [PyPI](https://pypi.org/project/neuroresp/)

## Research infrastructure

HaRD, HERA, HARP and GenMA provide common foundations for organising experimental data and synthesising scientific evidence. [Overview](https://brain-body-cognition.github.io/#research-infrastructure).

<h3 style="display: inline-flex; align-items: center; gap: 0.55rem;"><img src="https://brain-body-cognition.github.io/assets/logos/hard-icon-light.svg" alt="" style="display: inline-block; width: auto; height: 26px; margin: 0;" /><span> HaRD</span></h3>

*Harmonised Research Data*: a specification and Python toolkit for representing research data, experimental designs and statistical results, from individual experiments to multi-study archives.

[Specification and tools](https://github.com/brain-body-cognition/hard)

<h3 style="display: inline-flex; align-items: center; gap: 0.55rem;"><img src="https://brain-body-cognition.github.io/assets/logos/hera-icon-light.svg" alt="" style="display: inline-block; width: auto; height: 26px; margin: 0;" /><span> HERA</span></h3>

*Harmonised Eye-tracking & Reading Archive*: reading corpora and experiments across languages, linking readers, text, fixations, linguistic characteristics and experimental outcomes.

[Public dataset](https://huggingface.co/datasets/brain-body-cognition/hera), [GitHub](https://github.com/brain-body-cognition/hera)

<h3 style="display: inline-flex; align-items: center; gap: 0.55rem;"><img src="https://brain-body-cognition.github.io/assets/logos/harp-icon-light.svg" alt="" style="display: inline-block; width: auto; height: 26px; margin: 0;" /><span> HARP</span></h3>

*Harmonised Archive of Respiratory Physiology*: human breathing recordings from physiological and cognitive studies, linking respiratory waveforms, breath cycles, experimental tasks and behavioural results.

[Public dataset](https://huggingface.co/datasets/brain-body-cognition/harp-public), [GitHub](https://github.com/brain-body-cognition/harp)

<h3 style="display: inline-flex; align-items: center; gap: 0.55rem;"><img src="https://brain-body-cognition.github.io/assets/logos/genma-icon-light.svg" alt="" style="display: inline-block; width: auto; height: 26px; margin: 0;" /><span> GenMA</span></h3>

*Generative Meta-Analysis* models how scientific effects generate the evidence reported across different experiments. The Python package synthesises study results while accounting for experimental design, measurement, statistical analysis and publication selection.

[GenMA Lab](https://brain-body-cognition.github.io/genma-lab/), [GitHub](https://github.com/brain-body-cognition/GenMA)

<figure style="margin: 1rem 0 1.4rem;">
  <a href="https://brain-body-cognition.github.io/genma-lab/">
    <img src="https://brain-body-cognition.github.io/assets/genma-lab.png" alt="GenMA Lab compares two funnel plots for the same simulated studies, using conventional and design-based standard errors" width="1440" height="1140" style="display: block; width: 100%; height: auto; border-radius: 8px; border: 1px solid #d8d2c5;" loading="lazy" />
  </a>
  <figcaption>GenMA Lab: the same simulated studies can produce very different funnel plots depending on how study precision is calculated.</figcaption>
</figure>
