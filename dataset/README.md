# Weekly COVID-19 reports for India

[View the CSV](india-weekly.csv) or open **Evidence library → Dataset**. Prisma imports this snapshot into SQLite for offline use. The app queries the database when you select a year. It reads one row per reporting week and adds the weekly counts for the selected calendar year.

Source — World Health Organization, [WHO COVID-19 dashboard, weekly cases and deaths](https://data.who.int/dashboards/covid19/data), accessed 18 December 2026. [Original global CSV](https://srhdpeuwpubsa.blob.core.windows.net/whdh/COVID/WHO-COVID-19-global-data.csv). © World Health Organization, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) with the additional terms on the dashboard. WHO does not endorse this project.

Team Gandiv retained the header and rows with Country_code IN and Date_reported in 2020–2023. All eight columns and original values are preserved. There are 209 weekly rows from 5 January 2020 to 31 December 2023. No missing weekly values were filled. WHO may revise the online file, so use the committed CSV to reproduce this demo.

| Field | Meaning |
|---|---|
| Date_reported | Reporting date used for the year filter |
| Country_code, Country, WHO_region | Geographic identifiers |
| New_cases, New_deaths | Counts reported for that week |
| Cumulative_cases, Cumulative_deaths | Running totals through that week |

Reporting practices changed over time. The counts describe historical reporting only. They are separate from FASTA checks, model training, evaluation and illustrative charts.

The original global download had SHA-256 `69f1231d73201825a5759a170b4fe019f09659c75e9777c5bae558ee3cb8ff46`. The 10,652-byte India extract has SHA-256 `24c50ee66894cafb39732566f241f2f6eb629845686a17cef571c85a9191efff`.

---

# Influenza A (H3N2) hemagglutinin, NCBI

The files used to train and test the MED-02 escape model. The WHO India data above is a separate, display-only archive and is never used for training or scoring.

Source: [NCBI Influenza Virus Resource](https://www.ncbi.nlm.nih.gov/genomes/FLU/Database/nph-select.cgi), accessed 18 December 2026. NCBI places no restrictions on the use of GenBank data, though individual submitters may assert rights. Cite NCBI and the GenBank accessions in the CSV.

Query settings on the NCBI form: sequence type **Protein**, type **A**, host **Human**, protein **HA**, subtype **H3N2**, collection date **2015 to 2018**, **full-length only**, identical sequences **not** collapsed.

| File | Bytes | SHA-256 |
|---|---|---|
| `flu (1).csv` (metadata, 13,623 rows) | 1,732,376 | `91e9e22b2f2c86f18fe2f9b304bfcd78b4ef1f86f5008b7f12d66b45e368f263` |
| `FASTA.fa` (13,623 sequences, same accessions) | 8,442,493 | `87c6fa4bb27cd2216ef58c217782e8eee902c9306b1c52d3706e5a3bb1d81ec1` |

## Train and test folders

`py pipeline/flu_split.py` writes these from the two files above and `SPLIT.json` records the exact counts and checksums.

| Folder | Strains | Collected | Files |
|---|---|---|---|
| [`train/`](train) | 9,287 | 2015-01-01 to 2017-10-24 | `train.csv`, `train.fa` |
| [`test/`](test) | 3,996 | 2017-10-25 to 2018-12-31 | `test.csv`, `test.fa` |

The split is **chronological**, about 70% train and 30% test, with the boundary at **2017-10-25**. It is not random, because the track disqualifies training on strains from after the cutoff and a random split would put 2018 strains in training.

340 strains whose collection date is a year with no month or day are excluded from both folders. A year-only date sorts as 1 January, which would place a strain collected in late 2017 into training. `tests/flu-split.test.mjs` re-checks all of this from the files on disk: no shared accession, every training strain before the boundary, every test strain on or after it, no year-only dates.

Results from training and testing are in [`../docs/flu-statistics.md`](../docs/flu-statistics.md).
