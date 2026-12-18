# PathoShield AI · Educational prototype

## 1. Track and team

MED-02 / Predictive pathogen escape, host-entry and in-body tropism simulator<br>
Team Gandiv · Dhruvil Prajapati (lead), Ansh Oza and Mihir Bhavsar<br>
[Public repository](https://github.com/Dhruvil1308/YCCE-Hackkumbh-2026-Team-Gandiv) · Run `npm ci && npm run demo` in a compatible shell. No submission tag or freeze SHA.

## 2. Dataset and split hygiene

Version `f98ef7f` bundles CDC influenza and hepatitis B summaries and separate WHO classification dates in `lib/evidence.ts` (5,290 bytes, linked sources). The display-only WHO India COVID-19 archive uses `dataset/india-weekly.csv` (2020–2023, 209 rows, 10,652 bytes). Tests used synthetic text. No blind or judge input was supplied for this check. Team-wide pre-stage access is unverified. There was no training, calibration, split, model selection or scored run. No scoring seeds apply.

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

Core i5-12450H, Intel UHD and RTX 3050 Laptop, 15.6 GiB RAM, Node 24.14.1. One cold Node process took 85.8 ms including startup. The synthetic two-record format check took 0.30 ms inside it, with 66,084 KiB peak process RSS. All 23 unit tests and 23 portable Chrome tests passed. The ZIP ran with external browser traffic blocked. Physical airplane mode was untested. Source links require internet.

## 6. Live demo reproducibility

Run `npm run inspect -- path/to/input.fasta` to reproduce local format counts. Run `npm run verify:demo` with Node 24 and Chrome for software checks on local HEAD. The app’s **Demo check** reports the build revision and WHO CSV checksum. No command produces a scored judge result.
