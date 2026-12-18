# PathoShield AI · Educational prototype

## 1. Track and team

MED-02 / Predictive pathogen escape, host-entry and in-body tropism simulator<br>
Team Gandiv · Dhruvil Prajapati (lead), Ansh Oza and Mihir Bhavsar<br>
[Public repository](https://github.com/Dhruvil1308/YCCE-Hackkumbh-2026-Team-Gandiv) · Run `npm ci && npm run demo` in a compatible shell. No submission tag or freeze SHA.

## 2. Dataset and split hygiene

The prototype bundles historical observations and WHO classification dates in `lib/evidence.ts` (v0.1.0, 4,807 bytes). Each entry links to its source. Prisma imports `dataset/india-weekly.csv` (WHO, India, 2020–2023, 209 weekly rows, 10,652 bytes) into SQLite for historical display and exports. Each summary checks the CSV checksum and includes its matching Git revision when available. FASTA tests use synthetic text. No judge inputs were used in development here. There is no training, calibration, temporal split, blind evaluation or stochastic scoring. Browser checks retain aggregate lengths only.

## 3. Quantitative comparison

| Metric and rubric weight | Our result | Required comparison | Delta | Met |
|---|---|---|---|---|
| Temporal AUROC and recall · 30 | Unmeasured | Random mutation baseline | N/A | No |
| Organ mapping and kinetics · 25 | Fictional curves | Mechanistic response | N/A | No |
| Conserved sites · 20 | Unavailable | Validated target sites | N/A | No |
| Processing and split hygiene · 15 | Format only | Blind evaluation and split audit | N/A | No |
| Interactive 3D experience · 10 | Anatomy viewer | Protein to organ trajectory | N/A | Partial |

## 4. Ablation and failure analysis

**The MED-02 scoring gate remains unmet.** There is no predictive model, blind discrimination or measured ablation gain. Well-formed text can be biologically meaningless. Users choose a topic manually. File counts and organ selections cannot change the fictional signals. Optional GPT-4o mini rewrites of public history are excluded from exports and scoring.

## 5. Hardware and runtime

Measured on two team machines. **Machine A** Core i5-12450H, Intel UHD and RTX 3050 Laptop, 15.6 GiB RAM, Node 24.14.1: cold Node process 85.8 ms including startup, synthetic two-record format check 0.30 ms, peak process RSS 66,084 KiB. **Machine B** Ryzen 5 7520U, 14.4 GiB RAM, Node 24.23.0: cold CLI format check 0.09 s including startup, peak RSS 66,780 KiB, no GPU needed.

**Demo check** records the current browser, platform, available CPU, memory and graphics information, viewport, load time, bytes transferred and check timings, and counts external resources visible to the browser. Physical airplane mode was not tested. Citation links need internet.

## 6. Live demo reproducibility

Run `npm run inspect -- path/to/input.fasta` for record counts and lengths. **Demo check** exports the build commit, CSV checksum, WHO totals and software measurements. Run `npm run verify:demo` with Node 24 and Chrome to rebuild local HEAD and verify the portable ZIP. Neither command produces a competition score.
