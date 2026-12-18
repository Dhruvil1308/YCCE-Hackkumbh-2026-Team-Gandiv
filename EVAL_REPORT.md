# PathoShield AI · Prototype evaluation

## 1. Track and team

MED-02 / Predictive pathogen escape, host-entry and in-body tropism simulator<br>
Team Gandiv · Dhruvil Prajapati (lead), Ansh Oza and Mihir Bhavsar<br>
[Repository](https://github.com/Dhruvil1308/YCCE-Hackkumbh-2026-Team-Gandiv) · Run `npm ci && npm run demo` · No submission tag or frozen SHA yet.

## 2. Data and split hygiene

The prototype bundles historical observations and WHO classification dates in `lib/evidence.ts` (v0.1.0, 4,807 bytes). Each entry links to its source. Prisma imports `dataset/india-weekly.csv` (WHO, India, 2020–2023, 209 weekly rows, 10,652 bytes) into SQLite for display only. FASTA tests use synthetic text. No judge inputs were used in development here. There is no training, calibration, temporal split, blind evaluation or stochastic scoring. Browser checks retain aggregate lengths only.

## 3. Mandatory comparisons

| Metric | Result | Required comparison | Delta | Met |
|---|---|---|---|---|
| Temporal AUROC | Unmeasured | Beat random mutation baseline | N/A | No |
| Temporal recall | Unmeasured | Beat random mutation baseline | N/A | No |
| Organ mapping | Historical illustrations | Predict tissue involvement | N/A | No |
| Organ kinetics | Illustrative curves | Mechanistic response check | N/A | No |
| Conserved sites | Unavailable | Identify constrained sites | N/A | No |
| Blind FASTA | Structure only | Separate threats from decoys | N/A | No |

## 4. Failure analysis

No predictive model or target identification is present, so no ablation gain can be reported. File structure cannot establish biological validity. Organ observations are historical. The timing controls change fictional curves only. **The MED-02 scoring gate remains unmet.**

## 5. Hardware and runtime

Ryzen 5 7520U, 14.4 GiB RAM, Node 24.23.0. One cold CLI format check on the built-in two-record sample took 0.09 s including startup, with peak RSS 66,780 KiB. No GPU was needed. All 21 unit tests and 21 browser tests passed. The browser suite ran on Next.js and on the extracted ZIP with external browser requests blocked for the ZIP.

**Demo check** measures the demo machine itself at run time rather than quoting these figures: browser and platform, logical cores, reported device memory, the WebGL renderer behind the 3D view, viewport and pixel ratio, page load time, bytes transferred, JavaScript heap where the browser exposes it, and per-check latency. Both exports carry those readings. It also counts how many loaded resources came from an origin other than the app's own; a run that reports zero shows the demo contacted no third party. That is an in-browser locality measurement, not a network-level test: physical airplane mode was not tested, and citation links still require connectivity.

## 6. Reproduce the format check

Run `npm run inspect -- path/to/input.fasta` for record counts and lengths. **Demo check** exports local check results, selected WHO totals, the build revision, the CSV byte count and checksum, and the runtime readings above as a one-page PDF and as JSON; it also prints the single command that repeats the run on this build. Run `npm run verify:demo` with Node 24 and Chrome to rebuild local HEAD, verify the portable ZIP and record the tested SHA, test totals and synthetic timing measurements. Neither command produces a competition score.
