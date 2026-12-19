# Test data for the conserved-target checks

| File | Rows | What it is |
| --- | --- | --- |
| `spike-holdout.csv` | 878 | Every spike substitution observed in the sequences, with its frequency before and after the 2021-11-01 cutoff and a `spread` flag (rare before, common after). 38 spread. Built from `cache/spike/frequencies.json`. |
| `variants-500.csv` | 500 | Synthetic spike variants, 1 to 30 random substitutions each, seed 1308. |

The influenza test strains are read in place from `dataset/test/test.csv` and `dataset/test/test.fa` (3,996 strains collected after 2017-10-25).

All of it is development data. None is a judge input. Rebuild the first two with `py pipeline/make_target_test_data.py`; the tests are in `tests/targets-data.test.mjs`.
