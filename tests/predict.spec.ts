import { expect, test } from "@playwright/test";

// The predictive workspace at /predict: upload, detect the pathogen, score.

const AA = "ACDEFGHIKLMNPQRSTVWY";

function randomProtein(length: number, seed = 7) {
  let s = seed;
  const next = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  return Array.from({ length }, () => AA[Math.floor(next() * 20)]).join("");
}

test.beforeEach(async ({ page }) => {
  await page.goto("/predict");
  await expect(page.getByRole("heading", { name: "Blind mutant FASTA" })).toBeVisible();
});

test("a SARS-CoV-2 example separates threats from decoys and draws every panel", async ({
  page,
}) => {
  await page.getByRole("button", { name: "SARS-CoV-2 example" }).click();
  await expect(
    page.getByRole("heading", { name: "Threats separated from decoys" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: /Organ tropism/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Within-host kinetics/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Conserved low-escape targets/ })).toBeVisible();

  // The two verdict chips both appear and carry counts.
  await expect(page.locator(".pr-chip.threat")).toContainText(/\d+ escape/);
  await expect(page.locator(".pr-chip.decoy")).toContainText(/\d+ neutral deco/);
  // Five organs are mapped.
  await expect(page.locator(".pr-organ")).toHaveCount(5);
});

test("moving a kinetics control re-integrates the curves", async ({ page }) => {
  await page.getByRole("button", { name: "SARS-CoV-2 example" }).click();
  await expect(page.getByRole("heading", { name: /Within-host kinetics/ })).toBeVisible();

  const before = await page.locator("svg.pr-chart path").evaluateAll((els) =>
    els.map((e) => e.getAttribute("d")),
  );
  const request = page.waitForResponse(
    (r) => r.url().includes("/api/analyse") && r.request().method() === "POST",
  );
  await page.locator("#aff").fill("3");
  await request;
  await expect(page.getByText("×3.00")).toBeVisible();
  const after = await page.locator("svg.pr-chart path").evaluateAll((els) =>
    els.map((e) => e.getAttribute("d")),
  );
  expect(after).not.toEqual(before);
});

test("an influenza replay is detected and shows the honest limits", async ({ page }) => {
  await page.getByRole("button", { name: "Influenza replay" }).click();
  await expect(page.getByRole("heading", { name: "Emergence ranking" })).toBeVisible();
  await expect(page.getByText(/Detected Influenza A \(H3N2\) hemagglutinin/)).toBeVisible();

  // Both verdict groups and the trust table are shown.
  await expect(page.locator(".pr-chip.threat")).toContainText(/\d+ flagged/);
  await expect(page.locator(".pr-chip.decoy")).toContainText(/\d+ not flagged/);
  await expect(page.getByRole("heading", { name: /How far to trust this/ })).toBeVisible();
  await expect(page.getByText(/matches or beats the trained model/)).toBeVisible();

  // The panels that do not apply are named, not silently dropped, and no
  // SARS-CoV-2 curves are drawn for an influenza upload.
  await expect(page.getByRole("heading", { name: /Not modelled for influenza/ })).toBeVisible();
  await expect(page.getByText(/Organ tropism: this build has no measured receptor data/)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Within-host kinetics/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /Conserved low-escape targets/ })).toHaveCount(0);
  await expect(page.locator(".pr-organ")).toHaveCount(0);
});

test("an unrelated protein is refused instead of being scored", async ({ page }) => {
  await page.getByLabel("FASTA input").fill(`>not_a_virus\n${randomProtein(600)}\n`);
  await page.getByRole("button", { name: "Analyse" }).click();
  await expect(page.locator(".pr-error[role=alert]")).toContainText(/do not match a supported pathogen/);
  await expect(page.getByRole("heading", { name: "Threats separated from decoys" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Emergence ranking" })).toHaveCount(0);
});

test("a file mixing both pathogens is refused", async ({ page, request }) => {
  const ex = await (await request.get("/api/analyse/example")).json();
  const fluEx = await (await request.get("/api/analyse/example?pathogen=influenza")).json();
  await page.getByLabel("FASTA input").fill(ex.fasta + fluEx.fasta);
  await page.getByRole("button", { name: "Analyse" }).click();
  await expect(page.locator(".pr-error[role=alert]")).toContainText(/mixes SARS-CoV-2 spike and influenza/);
});

test("a flagged row stays readable in both themes", async ({ page }) => {
  // Regression guard. The flagged row once had a fixed pale fill, which left
  // light text on a near-white background in the dark theme, so the single most
  // important row on the page could not be read.
  await page.getByRole("button", { name: "SARS-CoV-2 example" }).click();
  await expect(page.locator(".pr-mut.is-threat").first()).toBeVisible();

  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, theme);
    const ratio = await page.evaluate(() => {
      const row = document.querySelector(".pr-mut.is-threat") as HTMLElement;
      const paint = (c: string) => {
        const ctx = document.createElement("canvas").getContext("2d")!;
        ctx.fillStyle = c;
        ctx.fillRect(0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2]];
      };
      const lum = ([r, g, b]: number[]) => {
        const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const fg = lum(paint(getComputedStyle(row.querySelector("code")!).color));
      const bg = lum(paint(getComputedStyle(row).backgroundColor));
      const [hi, lo] = fg > bg ? [fg, bg] : [bg, fg];
      return (hi + 0.05) / (lo + 0.05);
    });
    expect(ratio, `${theme} theme contrast`).toBeGreaterThan(4.5);
  }
});

test("a diverged sequence is scored with a visible caution", async ({ page, request }) => {
  const ex = await (await request.get("/api/analyse/example")).json();
  const lines = (ex.fasta as string).split("\n");
  const seq = lines.slice(1).join("");
  // Random positions, as a real relative differs; a regular pattern would
  // destroy every 5-mer and be refused instead.
  let s = 11;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const diverged = seq
    .split("")
    .map((c) => (rnd() < 0.2 ? (c === "A" ? "G" : "A") : c))
    .join("");
  await page.getByLabel("FASTA input").fill(`>diverged\n${diverged}\n`);
  await page.getByRole("button", { name: "Analyse" }).click();
  const warning = page.locator(".pr-warning");
  await expect(warning).toBeVisible();
  await expect(warning).toContainText(/identical to the SARS-CoV-2 spike reference/);
  await expect(warning).toContainText(/unreliable/);

  // And a clean example shows no caution.
  await page.getByRole("button", { name: "SARS-CoV-2 example" }).click();
  await expect(page.getByRole("heading", { name: "Threats separated from decoys" })).toBeVisible();
  await expect(page.locator(".pr-warning")).toHaveCount(0);
});
