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
