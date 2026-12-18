# PathoShield AI · Prototype evaluation

## 1. Track and team

MED-02 / Predictive pathogen escape, host-entry and in-body tropism simulator<br>
Team Gandiv · Dhruvil Prajapati (lead), Ansh Oza and Mihir Bhavsar<br>
[Repository](https://github.com/Dhruvil1308/YCCE-Hackkumbh-2026-Team-Gandiv) · Run `npm ci && npm run demo` · Submission freeze pending.

## 2. Data and split hygiene

The prototype bundles historical observations and WHO classification dates in [lib/evidence.ts](lib/evidence.ts) (v0.1.0, 3,738 bytes). Each entry links to its source. Tests use synthetic text only. No judge inputs were used in development here. There is no training, calibration, temporal split, blind evaluation or stochastic scoring. Browser checks retain aggregate lengths only.

## 3. Mandatory comparisons

| Metric | Result | Required comparison | Delta | Met |
|---|---|---|---|---|
| Temporal AUROC | Unmeasured | Beat random mutation baseline | N/A | No |
| Temporal recall | Unmeasured | Beat random mutation baseline | N/A | No |
| Organ kinetics | Illustrative curves | Mechanistic response check | N/A | No |
| Blind FASTA | Structure only | Separate threats from decoys | N/A | No |

## 4. Failure analysis

No predictive model or target identification is present, so no ablation gain can be reported. File structure cannot establish biological validity. Organ observations are historical. The timing controls change fictional curves only. **The MED-02 scoring gate remains unmet.**

## 5. Hardware and runtime

Ryzen 5 7520U, 14.4 GiB RAM, Node 24.23.0. One cold CLI format check on the built-in two-record sample took 0.08 s including startup, with peak RSS 66,696 KiB. No GPU was needed. All eight browser tests passed on the extracted portable demo with external browser requests blocked. Physical airplane mode was not tested. Citation links require connectivity.

## 6. Reproduce the format check

After installation, run `npm run inspect -- path/to/input.fasta`. This command returns record counts and lengths. It cannot reproduce a competition score.
