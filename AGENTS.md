# HackKumbh 2026 · MED-02

Apply these rules from the participant handbook screenshots to this project. Track-specific exceptions are binding.

## Live computation and model use

- Process unseen judge inputs live within the allotted stage time. Compute answers at runtime. Never hardcode demos, recognize specific judge inputs, or ship answer maps or lookup tables keyed to judge inputs.
- Approved open weights, public embeddings and official APIs are generally permitted subject to track restrictions. MED-02 approves ESM2 and open evolutionary and structure models. Pretraining protein language models from scratch is out of scope.
- Generative AI narration is allowed only for non-scoring purposes. Escape ranking and ODE kinetics must use real computation.
- Cache models, weights, embeddings and reference datasets before the demo. Keep a local fallback ready. Third-party API failure does not entitle the team to a rerun. Judges may allow one short retry for a venue network fault.
- Receive judge inputs on stage only. Never request them in advance. For offline tracks, disable networking and never fetch inputs online.

## Evaluation and freeze

- Train and tune only on the track-designated development or historical split. Exclude blind and judge inputs from training, feature fitting, threshold tuning and model selection.
- Fix and log every applicable random seed, including initialization, sampling, acquisition and simulation. Average results over the track-required seed count. The template's example seed and run count are illustrative.
- At submission, tag the exact commit and record its SHA in EVAL_REPORT.md. Judges must be able to reproduce the headline result from that frozen commit. Any post-freeze code change voids the run unless judges explicitly readmit it.

## Required deliverables

Ship a public GitHub repository with complete source and reproducible install and run scripts, a live runnable application in the track-required format, and a one-page EVAL_REPORT.md committed at the repository root.

Use these six sections in EVAL_REPORT.md.

1. **Track and team** — track code and title, team and members, public repository URL, tagged freeze SHA, live app URL or run command.
2. **Dataset and split hygiene** — exact dataset versions, filenames and sizes, train/dev/blind boundaries, leakage prevention, logged seeds and run count, and verified confirmation that no blind or judge input was seen before the stage run.
3. **Quantitative comparison** — list the primary metric and every mandatory baseline. Include columns for metric, our result, mandatory baseline, delta and whether the target was met.
4. **Ablation and failure analysis** — evidence for the largest gain, known failure modes and inputs that break the system.
5. **Hardware and runtime** — CPU, GPU, RAM, peak memory, cold start, per-input latency and offline readiness with airplane-mode proof where required.
6. **Live demo reproducibility** — give one exact command to reproduce the stage result with the judge input. Keep it ready for judges to run on the frozen commit if the UI fails.

## PathoShield AI project context

- Team Gandiv. Dhruvil Prajapati (lead), Ansh Oza and Mihir Bhavsar. Keep personal contact details out of the public repo.
- MED-02 / Predictive pathogen escape, host-entry and in-body tropism simulator. The competition requires unseen prediction, temporal holdout comparisons, mechanistic kinetics and target identification. A descriptive prototype cannot satisfy the scoring gate.
- Maintain the distinction between local FASTA format checks, sourced historical observations, and illustrative curves. Never label them as predictions or validated scores.
- Use Next.js, React, Three.js and Anime.js. Work locally. Do not push without explicit permission.

- As each feature is completed, verify it, prepare a separate local commit and immediately tell the user what is ready. Give the exact command for that feature so they can push it in order. Never push without permission.
