---
layout: default
title: Shane Lindsay
published: true
redirect_from:
  - /about/
---

<h1 class="sr-only">Shane Lindsay</h1>

<section class="home-composition" aria-label="About my work">
  <div class="home-introduction">
    <img class="intro-note" src="{{ '/images/collage/introduction-note.png' | relative_url }}" alt="I am a Lecturer in Psychology at the University of Hull. I study how breathing shapes human cognition, memory, language, and health." width="1448" height="1086" />
  </div>
  <img class="home-brain" src="{{ '/images/collage/brain-language.png' | relative_url }}" alt="A cut-paper and vintage engraving collage of a brain, lungs, eye, physiological waveform, and the words breathing, cognition, memory, health, and open science." width="1536" height="1024" fetchpriority="high" />
</section>


<section class="home-neuroresp" aria-label="Neuroresp software and interactive simulator">
  <a class="home-nr-media" href="{{ '/explainers/breathing-simulator/' | relative_url }}" aria-label="Open the interactive breathing simulator">
    <video autoplay loop muted playsinline preload="metadata" poster="{{ '/images/neuroresp/preview_home3d.png' | relative_url }}">
      <source src="{{ '/images/neuroresp/neuroresp-home-3d.mp4' | relative_url }}" type="video/mp4">
    </video>
  </a>
  <div class="home-nr-copy">
    <h2><a href="{{ '/neuroresp/' | relative_url }}">Neuroresp</a></h2>
    <p>An open-source Python toolkit and interactive browser simulator for measuring and modelling human breathing across airflow, belts, capnography, ECG, MEG, and fMRI.</p>
    <p class="home-nr-links">
      <a href="{{ '/explainers/breathing-simulator/' | relative_url }}">Try the live simulator &rarr;</a>
      <span aria-hidden="true">&middot;</span>
      <a href="{{ '/neuroresp/' | relative_url }}">Overview</a>
      <span aria-hidden="true">&middot;</span>
      <a href="https://github.com/shanelindsay/neuroresp">GitHub</a>
    </p>
  </div>
</section>

<div class="home-contact" markdown="1">

[Email](mailto:{{ site.email }}) · [University profile]({{ site.university_profile_url }}) · [ORCID](https://orcid.org/0000-0002-0068-3468) · [Google Scholar]({{ site.google_scholar_url }}) · [Worktribe]({{ site.worktribe_url }})

</div>
