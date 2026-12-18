# PathoShield AI

Team Gandiv · HackKumbh 2026 · MED-02

Two parts live in one app.

- **Predictive workspace** at `/predict`. Upload a mutant FASTA and it detects the pathogen, ranks every substitution for escape (SARS-CoV-2 spike) or emergence (influenza A H3N2 hemagglutinin), and for SARS-CoV-2 also maps the mutations onto organ receptor profiles, integrates coupled within-host kinetics, and ranks conserved low-escape targets.
- **Educational workspace** at `/`. [Influenza](https://www.cdc.gov/flu/about/index.html) CDC summaries, a local FASTA format check and interactive anatomy. Its curves are illustrative and are not predictions.

What is measured, what beats a random baseline, and what does not, are in [the evaluation report](EVAL_REPORT.md). Read it before quoting any number: on influenza the trained models do not beat a simple recent-frequency rule.

![PathoShield workspace with highlighted lungs and illustrative response curves](docs/workspace.png)

## Run locally

Use Node.js 24 and npm from the project root.

```bash
npm ci
npm run demo
```

Open [the workspace](http://127.0.0.1:3001). After the first build, restart with `npm start -- -H 127.0.0.1 -p 3001`. For development, run `npm run dev` and follow the printed URL. All images, fonts and application logic are local. External references require internet access.

## Predictive workspace

Open <http://127.0.0.1:3001/predict> after `npm run demo`. The page has a SARS-CoV-2 worked example and an influenza retrospective replay, and refuses a file that is not a supported pathogen.

To score a file with no server, browser or network, which is the fallback if the UI fails:

```bash
npm run analyse -- path/to/input.fasta          # readable table
npm run analyse -- path/to/input.fasta --json   # machine-readable
```

The trained models, ESM2 outputs, structures and reference tables are committed under `cache/`, so the app runs without Python. To regenerate them, install `torch fair-esm biopython numpy scipy scikit-learn` and run:

```bash
# SARS-CoV-2 spike: pre-Omicron temporal holdout
py pipeline/fetch_data.py && py pipeline/build_features.py
py pipeline/esm_scan.py --mode wt
py pipeline/fit_and_eval.py && py pipeline/export_runtime.py

# Influenza A H3N2 HA: chronological 70/30 split of dataset/FASTA.fa
py pipeline/flu_split.py && py pipeline/flu_build.py
py pipeline/esm_scan.py --mode wt --fasta cache/flu/reference.fasta --out cache/flu
py pipeline/flu_eval.py && py pipeline/flu_export.py && py pipeline/flu_report.py

# measurements and the report
npm run build && npm run measure && npm run conserved
py pipeline/eval_report.py
```

`py pipeline/fetch_data.py` needs internet; nothing else does. Training and test data are in [`dataset/`](dataset/README.md), and the full influenza statistics are in [`docs/flu-statistics.md`](docs/flu-statistics.md).

## Optional plain-language history

On the local Next.js server, choose **Public health history → Simplify history** to ask [GPT-4o mini](https://developers.openai.com/api/docs/models/gpt-4o-mini) to rewrite one US vaccination history paragraph. Set `OPENAI_API_KEY` or `api_key` in the ignored `.env.local` file and restart the server. Keep the key server-side. This opt-in action can incur API charges.

The browser posts a topic ID without a request body to a loopback-only endpoint. The server sends fixed instructions and the corresponding bundled paragraph to the OpenAI Responses API with `store: false`. Uploads, counts, search terms, session reports and chart settings are excluded. A successful rewrite is reused in memory for that server process. Generated text can contain mistakes. **Show original** restores the cited text, which is also used in all exports. Missing keys, failed requests and changed dates leave the original visible. The offline ZIP omits this control and route.

## SQLite and Prisma

In **Evidence library → Dataset**, change the year to query SQLite. **Database details** shows the data source, the query driver, the date range, the number of weeks selected and the original CSV checksum. **Download full CSV** always gives the complete source CSV.

| Component | Role |
|---|---|
| `prisma/schema.prisma` | Defines a Dataset and its WeeklyReport rows, unique by dataset and reporting date |
| `prisma/migrations/` | Versioned SQL for creating tables and constraints |
| `prisma/pathoshield.db` | Local SQLite file generated from the committed [WHO data](dataset/README.md) |
| `prisma/import.ts` | Checks dates, missing values and cumulative totals before importing all rows in one transaction |
| `app/api/weekly/route.ts` | Reads the data through Prisma Client with a read-only SQLite adapter |

The development and production builds run database setup automatically. After `npm ci`, use `npm run db:setup` to apply migrations and reimport the managed WHO snapshot separately. Repeating setup replaces the rows of that snapshot without duplicating them. Use `npm run db:studio` to inspect the tables locally. The generated client and database are ignored by Git.

The Next.js app serves [all weeks](http://127.0.0.1:3001/api/weekly) or [one year](http://127.0.0.1:3001/api/weekly?year=2021). Requests can specify a single reporting year from 2020 through 2023. The API accepts no uploads or edits. FASTA contents, search text and report history stay outside the database.

The ZIP build creates a separate database with Prisma using only the public CSV and committed migrations. The portable launcher checks its checksum, then runs the same year queries with Node’s built-in read-only SQLite driver. Keep `pathoshield.db` and `weekly.ts` next to `start.mjs`. No Prisma installation is needed on the stage laptop.

## Export a historical summary

In **Evidence library → Dataset**, select a reporting year or all years, choose cases or deaths and set the scale. Select **Export summary**. The preview verifies the rows shown on the dashboard and all four comparison years against the local WHO CSV and its build checksum. If verification fails, downloads are withheld. Use **Refresh data** to reload SQLite and reopen the preview.

The one-page PDF contains the selected weekly trend, totals, the peak week for the chosen measure, a comparison across all four years, and source and build details. JSON adds the selected weekly rows. Both formats use the same verified snapshot. The log chart uses `log(1 + count)` to include zero weeks. Displayed counts stay in their original units. Uploads, workspace settings and device details are excluded. Historical summaries download directly and stay separate from saved workspace reports.

### Trace the dataset version

Open **Dataset → Database details → Dataset history**. The build includes up to eight recent CSV revisions on the Git first-parent history. Each entry shows the commit date, byte count and a link to the file at that commit. Dates in the list describe repository changes. The reporting period comes from the dates in the CSV.

**Current CSV** marks the newest included revision whose SHA-256 matches both the built file and the database metadata. The historical PDF and JSON record this revision separately from the application commit. If no revision matches, the checksum still identifies the data. Builds without Git show no history. Shallow checkouts may show only a partial history. The portable ZIP includes the same list offline. Following a GitHub link requires internet.

## Portable stage demo

Run `npm run portable` after installation to create `release/PathoShield-demo.zip`. Copy the ZIP to the stage laptop, extract it, and run `node start.mjs --open` inside the extracted folder. The launcher opens the local address in your browser and prints it in the terminal. It chooses a free port if 3001 is busy. Use `node start.mjs 3200` to request a fixed port, or `node start.mjs --check` to verify the archive contents without starting the server. Stop the server with Ctrl+C.

The portable version needs Node.js 24 and a modern browser. It checks each packaged site file at startup. No npm installation or external connection is needed on the stage laptop. Source links require internet. The generated ZIP is excluded from Git and should be rebuilt after changes.

To check the archive on a development machine with Playwright Chromium installed, run `npm run test:portable`. This extracts a fresh copy, starts the loopback server on a free port and runs the browser suite with external requests blocked. With installed Google Chrome on Linux, use `CHROME_CHANNEL=chrome npm run test:portable`.

## Check the stage laptop

Open **Demo check** in the top bar (the monitor icon on small screens). It runs five checks in parallel on the current device. It verifies the weekly database, decodes the illustrations, tests a WebGL 2 canvas, checks a synthetic FASTA sample and creates an in-memory PDF. A browser download still needs to be tried on the stage laptop. Use Atlas if WebGL is unavailable.

**Reproducibility** starts with the reporting year selected in **Evidence library → Dataset**. Change **Report period** to rerun the checks for all years or one year without changing the library. Weekly totals are sums by reporting date. The app compares every week and both counts against the CSV, checks its SHA-256 against the build and database, and independently verifies the selected year's query. A failed data check hides the totals. Use localhost or HTTPS for SHA-256 support. If the database is out of sync, run `npm run db:setup` or re-extract the ZIP, then choose **Run again**.

Expand the revision to see the full build commit, source file size, SHA-256 and build-time Node version. A modified checkout can include work outside that commit. A build made without Git displays an unavailable revision. A development server labels the checkout as development because live edits can change after startup. Only a separate submission tag establishes a freeze. Elapsed times are browser measurements rounded to milliseconds. Concurrent check times overlap.

### Download verification results

Once the five checks finish, choose **Download PDF** for a one-page summary or **Download JSON** for structured results. You can save both formats before running again. They share a UTC timestamp, selected period and measurements. If a check fails, the report identifies it and suggests a recovery step.

| Field | How to read it |
|---|---|
| Report period | Choose 2020, 2021, 2022, 2023 or all years. Both weekly measures are included. |
| Source | Local WHO India CSV, file size, build SHA-256, source and license links |
| Verified dataset | Driver, date range, weeks, total reported cases and deaths. A failed data check gives `null` in JSON. |
| Build | Application and Node build versions, Next.js or portable target, commit and working tree state |
| Local checks | Five pass or review results with observations, elapsed times in milliseconds and the run completion time in UTC |
| Repeat the check | Run command for that build and the period to select |

The verification report uses the bundled sample and public records only. It excludes your file, counts from your upload, workspace settings and session reports. It is separate from **Export report** in the workspace and from the competition evaluation in [EVAL_REPORT.md](EVAL_REPORT.md). Passing local checks gives no predictive score.

## Try the workspace

Follow **Upload FASTA → Try sample → Check format → Choose evidence**. Select **Influenza virus**. The history card includes two US public health milestones and links to their sources. Choose **Explore three concepts** for general definitions of host entry, immune escape and tropism, then **Open 3D anatomy → Export report → Download PDF**. You can also start without a file using **Public health history**. The check, public summaries and fictional curves are independent. **Anatomy only** marks regions outside the selected overview.

The separate COVID-19 archive in **Evidence library → Dataset** contains [209 weekly WHO reports from India](dataset/README.md). Filter by reporting year, switch between cases and deaths, inspect the table or download the complete local CSV.

The workspace starts in dark mode. The sun or moon in the header switches themes. Only this preference is saved in browser storage. Tap a label or the illustration to focus an organ in Atlas. Zoom stays centered on the selection, and the menu lets you change organs while zoomed in. The chart legend shows both illustrative values at the selected day.

1. Choose **3D** in Organ explorer or [open 3D directly](http://127.0.0.1:3001/#3d). Drag to turn and tilt, pinch or use the zoom buttons, then click an organ. The bone button hides or shows surrounding anatomy. Choose **Isolate organ** for a close-up. For the lungs, switch among **Lobes**, **Airways** and **Arteries**. Reset restores the whole view. The selector also works with a keyboard. Use Atlas on devices without WebGL.
2. Select **View evidence** for the cited observations and study limitations. Search the Evidence library for organs, sources and historical WHO variant classifications. Select **Compare** to review two organs side by side and download a one-page PDF with linked references. The library keeps searches and comparison choices in memory across tabs. The browser Back and Forward buttons revisit sections. Only section names appear in the URL. Opening sources leaves your workspace unchanged. Choose **Explore** to move to an organ or **Compare organs** to start a comparison from its sources.
3. Choose **Upload FASTA**. Select a text file up to 10 MiB, paste text or try the synthetic example. Each record needs a nonempty header starting with `>` and sequence lines containing letters, periods, hyphens or asterisks. The format check counts characters, including gaps. It does not identify variants or validate biological content.
4. Press play or scrub the response chart. Adjust timing in the sliders menu. Choose **Compare** to try a different response delay. Scrub the day slider to see differences, download both timelines as CSV or apply the adjusted settings. Both curves use a fictional scale independent of the file and selected organ.
5. Open **Export report** to pause the timeline. Review the selected day, signal peak, response delay, and any file counts and length range. The chart, preview, accessible slider text and one-page PDF use the same one-decimal percentages. JSON includes these as `illustration.selectedPercentages` and the full-precision daily fractions as `illustration.relativeSignals`. The **Reports** tab keeps workspace summaries in memory until reload. **Reopen** restores the topic, concept, atlas or 3D mode, organ, day, timing settings and file counts. **Undo** reverses the last reopen or removal while the message is visible. Downloaded files remain on your device and omit file names, headers and raw sequences. Comparison PDFs and CSVs download directly and stay separate from this list.

## Verify a committed demo

Run `npm run verify:demo` from the Git checkout with Node.js 24, npm and Chrome available. The command uses installed Google Chrome on Linux when available. Set `CHROME_CHANNEL=chrome` for another system with Chrome, or install Playwright Chromium with `npx playwright install chromium`.

The command checks out local HEAD in a temporary directory, installs the lockfile dependencies, checks TypeScript, runs unit tests, packages the app and tests the extracted ZIP with external browser traffic blocked. Installation needs a populated npm cache or connectivity. Uncommitted files are excluded. No judge input is read.

Each successful run creates a new directory under `release/verification/` with the tested ZIP, checksums for the ZIP and WHO CSV, the evaluation report, a Markdown summary and JSON measurements. The portable browser test compares the downloaded report’s commit with the tested checkout. Run `sha256sum -c SHA256SUMS` inside the result directory on Linux to check that the ZIP matches the one tested. Generated build identifiers, timestamps and runtime measurements can change between runs. This command never tags a commit or pushes to GitHub.

These checks establish software behavior only. A passing run does not establish eligibility for MED-02.

## Individual development checks

```bash
npm run check
npm test
npm run build
npx playwright install chromium
npm run e2e
```

Alternatively, run `CHROME_CHANNEL=chrome npm run e2e` with installed Google Chrome on Linux. Browser tests use port 3127. To run the format check alone, use `npm run inspect -- path/to/input.fasta`. Predictive tests are `tests/engine.test.mjs`, `kinetics.test.mjs`, `conserved.test.mjs`, `flu-engine.test.mjs`, `flu-split.test.mjs`, `cli.test.mjs` and `predict.spec.ts`.

## Project

Next.js and React provide the interface. Three.js renders a simplified [3D model adapted from BodyParts3D](docs/anatomy.md). BodyParts3D, © The Database Center for Life Science licensed under [CC Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/). Anime.js animates panel transitions. jsPDF generates local PDFs. The atlas and organ thumbnails are AI-generated educational illustrations. All views are unsuitable for clinical interpretation.

Team Gandiv members are Dhruvil Prajapati (lead), Ansh Oza and Mihir Bhavsar.
