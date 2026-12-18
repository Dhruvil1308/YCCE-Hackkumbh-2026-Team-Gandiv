# PathoShield AI

Team Gandiv · HackKumbh 2026 · MED-02

Explore historical COVID-19 evidence, check FASTA file structure and visualize fictional response curves. This educational prototype does not predict pathogen behavior or meet the MED-02 scoring gate. See [the evaluation report](EVAL_REPORT.md).

![PathoShield workspace with highlighted lungs and illustrative response curves](docs/workspace.png)

## Run locally

Use Node.js 24 and npm from the project root.

```bash
npm ci
npm run demo
```

Open [the workspace](http://127.0.0.1:3001). After the first build, restart with `npm start -- -H 127.0.0.1 -p 3001`. For development, run `npm run dev` and follow the printed URL. All images, fonts and application logic are local. External references require internet access.

## Try the workspace

1. Choose **3D** in Organ explorer. Drag to turn and tilt, pinch or use the zoom buttons, then click an organ. Choose **Isolate organ** for a close-up. Reset returns to the whole body. The selector also works with a keyboard. Use Atlas on devices without WebGL.
2. Select **View evidence** for the cited observations and study limitations. Search the Evidence library for organs, sources and historical WHO variant classifications.
3. Choose **Upload FASTA**. Select a text file up to 10 MiB, paste text or try the synthetic example. Each record needs a nonempty header starting with `>` and sequence lines containing letters, periods, hyphens or asterisks. The format check counts characters, including gaps. It does not identify variants or validate biological content.
4. Press play or scrub the response chart. Adjust timing in the sliders menu. Choose **Compare** to try a different response delay. Scrub the day slider to see differences, download both timelines as CSV or apply the adjusted settings. Both curves use a fictional scale independent of the file and selected organ.
5. Export a one-page PDF or JSON with daily values. The Reports tab keeps summaries in memory until reload. File names, headers and raw sequences are excluded from downloads. Downloaded files remain on your device.

## Verify

```bash
npm run check
npm test
npm run build
npx playwright install chromium
npm run e2e
```

Alternatively, run `CHROME_CHANNEL=chrome npm run e2e` with installed Google Chrome on Linux. Browser tests use port 3127. To run the format check alone, use `npm run inspect -- path/to/input.fasta`.

## Project

Next.js and React provide the interface. Three.js renders the hand-built schematic. Anime.js animates panel transitions. jsPDF generates local PDFs. The atlas and organ thumbnails are AI-generated educational illustrations. They are unsuitable for clinical interpretation.

Team Gandiv members are Dhruvil Prajapati (lead), Ansh Oza and Mihir Bhavsar.
