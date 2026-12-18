<h1 align="center">Team Gandiv</h1>

<p align="center">
  <strong>Dhruvil Prajapati</strong> — Team Lead &nbsp;·&nbsp; <strong>Ansh Oza</strong> — Team Member
</p>

<h3 align="center">Predictive pathogen escape, host-entry and in-body tropism simulator</h3>

<p align="center">
  HackKumbh 2026 &nbsp;·&nbsp; MED-02 &nbsp;·&nbsp; Yeshwantrao Chavan College of Engineering, Nagpur
</p>

![PathoShield AI | Team Gandiv | HackKumbh 2026 · MED-02](docs/guide-cover.png)

<p align="center">
  <a href="#quick-start">Quick start</a> &nbsp;·&nbsp;
  <a href="#anatomy-gallery">Anatomy gallery</a> &nbsp;·&nbsp;
  <a href="#workspace-tour">Workspace tour</a> &nbsp;·&nbsp;
  <a href="#weekly-archive">Weekly archive</a> &nbsp;·&nbsp;
  <a href="#reports-and-privacy">Reports and privacy</a> &nbsp;·&nbsp;
  <a href="#offline-demo">Offline demo</a>
</p>

**PathoShield AI** lets you explore five anatomical regions, read cited public health summaries and compare four years of weekly reports. Start with the lungs. Rotate the model, then switch between lobes, airways and arteries to see how the same structures line up from one angle.

## Quick start

You can [watch the model rotate](#anatomy-gallery) here on GitHub. If you already have an extracted ZIP, go straight to the [offline demo](#offline-demo).

To run the [educational edition](https://github.com/Dhruvil1308/YCCE-Hackkumbh-2026-Team-Gandiv/tree/education-3d) locally, use Node.js 24, npm and Git. Start in the folder where you want to create the project.

```sh
git clone --single-branch --branch education-3d https://github.com/Dhruvil1308/YCCE-Hackkumbh-2026-Team-Gandiv.git PathoShield-Education
cd PathoShield-Education
npm ci
npm run build
npm start -- -H 127.0.0.1 -p 3003
```

Keep the terminal open. Visit the [workspace](http://127.0.0.1:3003/) or the [3D studio](http://127.0.0.1:3003/predict). Press **Ctrl+C** to stop the server. After the first build, the last command starts it again.

<details>
<summary><strong>Which edition am I looking at?</strong></summary>

Both editions include a manual anatomy explorer, cited reading material, the format checker and a weekly archive. The screenshots here show the educational edition.

| Feature | `main` | `education-3d` |
| --- | --- | --- |
| Public health topics | Influenza | Influenza and hepatitis B |
| Anatomy | **Organ explorer → 3D** in the workspace | The same explorer plus a dedicated **3D studio** with animated labels |
| File summary | Record and character counts, shortest and longest lengths | Also shows the average and an animated length chart in the studio |
| Report storage | Session by default, with optional storage on this device | Session only |
| Historical data | Year comparison, source history, PDF and JSON summaries, full CSV | Weekly dashboard and full CSV |

The **3D studio** link above assumes the educational branch. On `main`, use the **Workspace** tab for this tour.

</details>

## Anatomy gallery

Choose **3D → Lungs → Isolate organ**. Select a layer to change what the model shows. Each image opens at full size.

| Lobes | Airways | Arteries |
| :---: | :---: | :---: |
| [![The outer surfaces of both lungs with lobe boundaries visible](docs/guide-lobes.png)](docs/guide-lobes.png) | [![The trachea and branching airways inside translucent lungs](docs/guide-airways.png)](docs/guide-airways.png) | [![The branching pulmonary arteries highlighted in coral](docs/guide-arteries.png)](docs/guide-arteries.png) |
| Compare the outer surfaces. | Follow the two main branches. | Trace the vessels in coral. |

<details>
<summary><strong>Watch the rotating lung model</strong></summary>

<p align="center">
  <img src="docs/guide-rotation.gif" width="458" alt="The isolated lung model turns from side to side, revealing the depth of the airway branches.">
</p>

The animation uses the app’s Three.js model. In the viewer, choose **Start turntable** for continuous rotation or drag to set the angle yourself.

</details>

<details>
<summary><strong>Mouse, keyboard and touch controls</strong></summary>

| Action | Control |
| --- | --- |
| Rotate or tilt | Drag across the model. With the canvas focused, use the left and right arrow keys to turn it. |
| Change the selection | Choose an organ from the menu, click the model, or use the up and down arrows on the canvas. |
| Change scale | Pinch or use the zoom buttons. |
| Inspect one structure | Select **Isolate organ**. Use **Show whole body** to restore the surrounding view. |
| Hide the skeleton | Use the bone button in the whole body view. |
| Restore the original angle and scale | Choose **Reset view**. |
| Present on a projector | Choose **Full screen**. Press **Esc** to return. |

The five regions are the lungs, brain, nasal cavity, liver and gut. The **Atlas** tab offers a flat illustration on devices without WebGL. In the educational studio, **Replay highlight** repeats the selection animation. Reduced motion keeps the label static.

</details>

## Workspace tour

![The workspace shows the organ explorer on the left, cited influenza notes on the right, and a fictional response timeline below the notes.](docs/guide-dashboard.png)

1. Open **Public health history** to read the CDC overview and vaccination milestones. **Explore three concepts** opens short definitions of host entry, immune escape and tropism.
2. Choose **Open 3D anatomy**, select a region and open **View evidence**. **Documented** refers to the selected public overview. **Anatomy only** marks a region shown for orientation.
3. Open **Evidence library → Compare** to view two regions together. The comparison PDF includes links to the sources.
4. In **Response timeline**, drag the day marker and watch the two readings change. Choose **Compare** to try a different timing setting.
5. Choose **Export report** to pause the timeline and review the selected day, anatomy view, sources and any file counts before downloading.

<details>
<summary><strong>Try the file check with a sample, a file or pasted text</strong></summary>

In **Workspace → Upload FASTA**, choose **Try sample → Check format**. You can also drop a text file up to 10 MiB into the dialog or paste text directly.

The synthetic sample contains two records of 12 and 16 characters. The overview shows **28 characters in total** and **14 per record on average**. In the educational edition, select **View counts in 3D studio** to see the bars scaled to the longest record.

<p align="center">
  <img src="docs/guide-file.png" width="420" alt="The educational studio shows the two sample records and the shortest, average and longest lengths.">
</p>

The check counts characters, including gaps, and flags structural errors such as a missing header or an empty record. It cannot establish variant identity or biological validity. Use **Remove result** in the workspace or **Clear** in the studio to start again.

</details>

<details>
<summary><strong>Read the comparison chart and export preview</strong></summary>

| Compare timelines | Export report |
| :---: | :---: |
| [![Dashed lines preserve the original timing while solid lines show the adjusted illustrative curves.](docs/guide-compare.png)](docs/guide-compare.png) | [![The preview includes the selected day, illustration settings, source context and PDF or JSON choices.](docs/guide-export.png)](docs/guide-export.png) |

In the example, the response delay changes from four to six days. At day seven the fictional response reads 22.1% on the original curve and 2.3% on the adjusted curve, a difference of 19.8 percentage points. The dashed lines preserve the original settings.

Choose **CSV** to save both timelines, **Reset** to discard the adjustment, or **Use adjusted** to bring the new settings into the workspace.

</details>

## Weekly archive

Open **Evidence library → Dataset** to explore **209 weekly COVID-19 reports for India** from 5 January 2020 through 31 December 2023. This archive uses WHO reporting dates. Changes in reporting practices affect the counts.

[![Four charts on a shared linear scale show the highest weekly reported case count in 2021. The table gives exact totals by year.](docs/guide-years.png)](docs/guide-years.png)

**Try the comparison.** Select 2021 in the year table. The case chart peaks in the week reported on 9 May. Switch to **Deaths** to see where its peak falls, then change from **Linear** to **Log scale** to see smaller weeks more clearly. The table retains the original counts.

<details>
<summary><strong>Where the counts come from</strong></summary>

The [local CSV](dataset/india-weekly.csv) contains the rows for India from the [WHO COVID-19 dashboard](https://data.who.int/dashboards/covid19/data). Each row represents a reporting week. The annual totals sum the weekly counts by reporting date. The log view plots `log(1 + count)` so a zero week remains visible.

| Stage | What happens |
| --- | --- |
| Import | Prisma checks the weekly records and loads them into a local SQLite database. |
| Display | The dashboard reads the selected period and places all four years on the same scale for comparison. |
| Verify | **Database details** shows the source, date range, row count and SHA-256 checksum. |
| Export on `main` | **Export summary** checks the displayed rows against the CSV before offering PDF and JSON. **Download full CSV** always gives the full archive. |

On `main`, **Database details → Dataset history** shows up to eight CSV revisions. Commit dates describe changes to the repository. Reporting dates come from the CSV. A shallow checkout can show fewer revisions.

Source extract SHA-256

```text
24c50ee66894cafb39732566f241f2f6eb629845686a17cef571c85a9191efff
```

</details>

## Reports and privacy

| To keep… | Choose | What the download contains |
| --- | --- | --- |
| A workspace view | **Export report** | A one-page PDF or JSON with the selected region, public sources, illustrative chart and optional format counts |
| Two regions | **Evidence library → Compare** | A PDF with both descriptions and linked sources |
| Two timing settings | **Response timeline → Compare → CSV** | Daily values for both illustrative curves |
| A reporting period on `main` | **Dataset → Export summary** | A PDF with the trend and four-year comparison, or JSON including weekly records |
| A device check | **Demo check** | PDF or JSON with the selected period, build revision, checksum, results and timings |

The workspace format check runs in the browser. The report includes counts and lengths. File names, headers and sequence text stay out of the report. **Reports → Reopen** restores the saved settings. **Undo** reverses a recent reopen or removal while the message is visible.

On `main`, **Reports → Keep on this device** lets the browser retain up to 24 workspace reports across reloads. **Stop and erase** deletes the stored copies. Files already downloaded stay on disk.

<details>
<summary><strong>Optional plain-language history</strong></summary>

On the local Next.js server, **Public health history → Simplify history** asks GPT-4o mini to rewrite a bundled vaccination history paragraph. The browser sends the topic ID to the local server. The server sends fixed instructions and the public paragraph to OpenAI. The request excludes uploaded text, counts and report settings.

To enable the option, set `OPENAI_API_KEY` or `api_key` in the ignored `.env.local` file and restart the server. API charges may apply. Use **Show original** to check the wording. The cited original appears in exports and stays available offline.

</details>

## Offline demo

From the educational checkout, run `npm run portable`. Copy `release/PathoShield-demo.zip` to the presentation computer and extract the entire archive. The computer needs Node.js 24 and a browser. The ZIP bundles the anatomy model, fonts, artwork, data and launcher.

Run these commands **inside the extracted folder**.

```sh
node start.mjs --check
node start.mjs 3004
```

Open the [offline workspace](http://127.0.0.1:3004/) or [offline 3D studio](http://127.0.0.1:3004/predict). If the port is busy, run `node start.mjs --open` and use the address printed in the terminal. External citations require internet access.

**Before presenting**, open **Demo check**. It checks SQLite, the illustrations, WebGL, a synthetic format sample and PDF generation. Select a report period, then download the verification PDF to confirm that the browser can save it.

<details>
<summary><strong>Troubleshooting and developer commands for the educational edition</strong></summary>

| Symptom | What to try |
| --- | --- |
| The 3D model cannot load | Switch to **Atlas**. For the ZIP, run `node start.mjs --check` to verify the packaged files. |
| Database verification fails | In the source checkout, run `npm run db:setup`. For the ZIP, extract a fresh copy with the database and launcher together. |
| Source verification is unavailable | Use the local address printed by the server so the browser can check the CSV checksum. |
| A report disappears after a reload | Download the PDF or JSON before reloading. On `main`, you can also enable **Keep on this device**. |

The following commands run in the `education-3d` checkout after `npm ci`.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server. |
| `npm run check` | Check TypeScript. |
| `npm test` | Run the unit suite. |
| `npm run build` | Build the local production app. |
| `npm run e2e` | Exercise the production app in Playwright. |
| `npm run test:portable` | Extract the built ZIP and run browser checks with external requests blocked. |
| `npm run verify:demo` | Rebuild the committed revision in a temporary checkout and save the verification files under `release/verification/`. |

For the browser checks, install Chromium with `npx playwright install chromium` or use installed Chrome. In PowerShell, select Chrome with `$env:CHROME_CHANNEL = "chrome"` in the current terminal. Rebuilding a checkout may require a network connection for dependencies.

</details>

## Project and credits

**Team Gandiv** · Dhruvil Prajapati (lead), Ansh Oza and Mihir Bhavsar · HackKumbh 2026 · MED-02

The MED-02 research brief covers escape classification, organ tropism, within-host dynamics and conserved sites. The project records its research results and limitations in `EVAL_REPORT.md`. The file counts, manual anatomy highlights and illustrative curves in this guide cannot establish biological predictions or a competition score.

Next.js and React provide the interface. Three.js renders the 3D anatomy, Anime.js animates the interface, Prisma manages the SQLite archive, and jsPDF creates reports in the browser.

- **Anatomy** · Adapted from BodyParts3D, © The Database Center for Life Science, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See the [model credits and modifications](docs/anatomy.md). The flat atlas and organ thumbnails are AI-generated illustrations.
- **Public health reading** · [CDC influenza overview](https://www.cdc.gov/flu/about/index.html) and [influenza history](https://archive.cdc.gov/www_cdc_gov/flu/pandemic-resources/pandemic-timeline-1930-and-beyond.htm). The educational edition also includes the [CDC hepatitis B overview](https://www.cdc.gov/hepatitis-b/about/index.html) and [vaccination history](https://www.cdc.gov/mmwr/preview/mmwrhtml/mm5125a3.htm).
- **Weekly archive** · [WHO COVID-19 dashboard](https://data.who.int/dashboards/covid19/data), © World Health Organization. The India extract retains the original reporting fields and values. See [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and the dashboard’s additional terms. WHO does not endorse this project.
