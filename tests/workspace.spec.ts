import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

// The 3D view glides into its home angle; wait before picking a point on it.
const settle = (page: Page) => page.waitForTimeout(2400);
const selected = (page: Page) =>
  page.locator('.organ-rail button[aria-pressed="true"]');

test.beforeEach(async ({ page, baseURL }) => {
  if (process.env.LOCAL_ONLY) {
    const allowed = new URL(baseURL!).origin;
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === allowed || ["blob:", "data:"].includes(url.protocol))
        return route.continue();
      return route.abort("internetdisconnected");
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") throw Error(msg.text());
    });
  }
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
});
test("file format checks and report privacy", async ({ page }, info) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const requests: string[] = [];
  page.on("request", (r) =>
    requests.push(r.url() + " " + (r.postData() ?? "")),
  );
  await button("Upload FASTA").click();
  await page.locator("textarea").fill(">oops");
  await button("Check format").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "missing",
  );
  await page.locator("input[type=file]").setInputFiles({
    name: "confidential.fasta",
    mimeType: "text/plain",
    buffer: Buffer.from(">privateheader\nXYZZZXY\n>row2\nabc"),
  });
  await button("Check format").click();
  await expect(page.getByRole("dialog")).toContainText("Format check passed");
  await button("Done").click();
  await button("Liver").click();
  await button("Export report").click();
  const download = page.waitForEvent("download");
  await button("Download PDF").click();
  const pdf = await download;
  await pdf.saveAs(info.outputPath("report.pdf"));
  expect((await readFile(await pdf.path())).subarray(0, 4).toString()).toBe(
    "%PDF",
  );
  await page.locator("nav button").last().click();
  await button("Download").click();
  await page.getByText("JSON data", { exact: false }).click();
  const get = page.waitForEvent("download");
  await button("Download JSON").click();
  const json = await readFile(await (await get).path(), "utf8");
  const report = JSON.parse(json);
  expect(report.fastaFormatCheck).toEqual({
    records: 2,
    total: 10,
    longest: 7,
    shortest: 3,
    example: false,
  });
  expect(report.historicalEvidence.name).toBe("Liver");
  expect(report.illustration.relativeSignals).toHaveLength(29);
  expect(json + requests.join(" ")).not.toMatch(
    /XYZZZXY|privateheader|confidential/,
  );
  await button("Remove from list").click();
  await expect(page.getByText("No reports yet")).toBeVisible();
});
test("manual topic, concepts, 3D anatomy and report stay together", async ({
  page,
}) => {
  const dialog = page.getByRole("dialog");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const choose = (name: string) =>
    dialog.getByRole("button", { name, exact: true }).click();
  const signals = page.locator(".legend strong");
  const original = await signals.allTextContents();
  await click("Upload FASTA");
  await choose("Try sample");
  await choose("Check format");
  await choose("Choose evidence");
  await expect(dialog).toContainText("1945");
  await expect(dialog).not.toContainText("1982");
  await expect(dialog.getByRole("link")).toHaveCount(2);
  await choose("Explore three concepts");
  for (const name of ["Host entry", "Immune escape", "Tropism"]) {
    await choose(name);
    await expect(dialog.locator('[aria-pressed="true"]')).toHaveText(name);
  }
  await choose("Open 3D anatomy");
  await expect(page.locator("canvas")).toBeVisible();
  await expect(selected(page)).toHaveText("Lungs");
  await expect(signals).toHaveText(original);
  await click("Export report");
  const file = page.waitForEvent("download");
  await choose("Download PDF");
  const pdf = await readFile(await (await file).path(), "latin1");
  expect(pdf).toMatch(/^%PDF/);
  expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(1);
  for (const text of [
    "Influenza virus",
    "1945",
    "3D anatomy",
    "Tropism",
    "2 records",
    "28 characters",
  ])
    expect(pdf).toContain(text);
  // Both influenza sources are CDC pages: one on www.cdc.gov and one in the
  // CDC archive.
  expect(pdf.match(/https:\/\/(?:www|archive)\.cdc\.gov\//g)).toHaveLength(2);
  expect(pdf).not.toMatch(/ACGTACGT|illustration_one|COVID|SARS|Hepatitis/i);
  await expect(signals).toHaveText(original);
  await page.locator("nav button").last().click();
  await click("Reopen");
  await expect(selected(page)).toHaveText("Lungs");
  await expect(page.locator("canvas")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Influenza virus" }),
  ).toHaveAttribute("aria-pressed", "true");
  await click("Export report");
  await dialog.getByText("JSON data", { exact: false }).click();
  const data = page.waitForEvent("download");
  await choose("Download JSON");
  const report = JSON.parse(await readFile(await (await data).path(), "utf8"));
  expect(report.context).toBe("Influenza virus");
  expect(report.anatomy.view).toBe("3D");
  expect(report.concept.name).toBe("Tropism");
  expect(report.fastaFormatCheck.total).toBe(28);
});
test("public history is optional, private and available offline", async ({
  page,
}) => {
  const dialog = page.getByRole("dialog");
  const simplify = dialog.getByRole("button", { name: "Simplify history" });
  const requests: string[] = [];
  await page.route("**/api/history*", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).search;
    requests.push(path);
    expect(req.method()).toBe("POST");
    expect(req.headers()["x-pathoshield-history"]).toBe("1");
    expect(req.postData()).toBeNull();
    await route.fulfill({
      json: { source: "openai", summary: "Short example from 1945 and 2003." },
    });
  });
  await page.getByRole("button", { name: "Upload FASTA" }).click();
  await page.locator("textarea").fill(">privateheader\nXYZZZXY");
  await dialog.getByRole("button", { name: "Check format" }).click();
  await dialog.getByRole("button", { name: "Choose evidence" }).click();
  await expect(dialog).toContainText("civilian use");
  expect(requests).toHaveLength(0);
  if (process.env.LOCAL_ONLY) {
    await expect(simplify).toHaveCount(0);
    return;
  }
  await simplify.click();
  await expect(dialog).toContainText("Short example");
  await dialog.getByRole("button", { name: "Show original" }).click();
  await expect(dialog).toContainText("civilian use");
  // The rewrite is remembered, so showing it again makes no second request.
  await simplify.click();
  await expect(dialog).toContainText("Short example");
  expect(requests).toEqual(["?topic=flu"]);
});
test("a failed history rewrite keeps the reviewed paragraph", async ({
  page,
}) => {
  test.skip(!!process.env.LOCAL_ONLY, "the rewrite button is absent offline");
  const dialog = page.getByRole("dialog");
  const requests: string[] = [];
  await page.route("**/api/history*", (route) => {
    requests.push(new URL(route.request().url()).search);
    return route.abort("internetdisconnected");
  });
  await page.getByRole("button", { name: "Upload FASTA" }).click();
  await page.locator("textarea").fill(">privateheader\nXYZZZXY");
  await dialog.getByRole("button", { name: "Check format" }).click();
  await dialog.getByRole("button", { name: "Choose evidence" }).click();
  await dialog.getByRole("button", { name: "Simplify history" }).click();
  await expect(dialog).toContainText("Rewrite unavailable");
  await expect(dialog).toContainText("civilian use");
  await expect(dialog).not.toContainText("Short example");
  expect(requests).toEqual(["?topic=flu"]);
});
test("atlas, full screen, WebGL and evidence links", async ({ page }) => {
  const click = async (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Full screen");
  await click("Brain");
  await click("Zoom in");
  await click("Reset view");
  await page.keyboard.press("Escape");
  await click("3D");
  await expect(page.locator("canvas")).toBeVisible();
  const canvas = page.locator("canvas");
  const bounds = (await canvas.boundingBox())!;
  await settle(page);
  await canvas.click({
    position: {
      x: bounds.width * 0.5 - bounds.height * 0.072,
      y: bounds.height * 0.49,
    },
  });
  await expect(selected(page)).toHaveText("Lungs");
  await click("Zoom in");
  await click("Zoom out");
  await canvas.press("ArrowRight");
  await canvas.press("ArrowDown");
  await expect(selected(page)).toHaveText("Brain");
  await click("Gut");
  await click("View evidence");
  await expect(page.getByRole("dialog").getByRole("link")).toHaveCount(2);
  await click("Close");
  await click("Evidence library");
  await click("Variant timeline");
  await page.getByRole("searchbox").fill("Delta");
  await expect(page.getByRole("link")).toHaveCount(1);
  await expect(page.getByRole("link")).toContainText("11 May 2021");
});
test("timeline settings, scrub and playback", async ({ page }) => {
  await page.getByLabel("Simulation settings").click();
  await page.getByRole("dialog").getByRole("slider").last().press("End");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByLabel("Simulation day").press("Home");
  await page.getByLabel("Play simulation").click();
  await expect(page.locator(".counter")).not.toContainText("Day 0 ");
  await page.getByLabel("Pause").click();
  await page.getByLabel("Simulation day").press("End");
  await expect(page.locator(".counter")).toContainText("Day 28");
});
test("phone layout, sample and guide", async ({ page }) => {
  for (const width of [320, 375, 420, 768, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByText("Upload FASTA").click();
  await page.getByText("Try sample").click();
  await page.getByText("Check format").click();
  await expect(page.getByText(/Synthetic sample/)).toBeVisible();
  await page.getByText("Done").click();
  await page.getByLabel("Workspace guide").click();
  await expect(page.getByRole("dialog")).toContainText("Explore the atlas");
});
test("3D hover, isolation, pinch zoom and reset", async ({ page }) => {
  await page.getByRole("button", { name: "3D", exact: true }).click();
  const canvas = page.locator("canvas");
  await expect(canvas).toBeVisible();
  const b = (await canvas.boundingBox())!;
  const pt = { x: b.width * 0.5 - b.height * 0.072, y: b.height * 0.49 };
  await settle(page);
  await canvas.hover({ position: pt });
  await expect(page.locator(".part-tip")).toHaveText("Lungs");
  await page.getByRole("button", { name: "Isolate organ" }).click();
  await page.getByRole("button", { name: "Brain", exact: true }).click();
  await settle(page);
  await canvas.hover({
    position: { x: b.width * 0.5 - b.height * 0.06, y: b.height * 0.5 },
  });
  await expect(page.locator(".part-tip")).toHaveText("Brain");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 2,
  });
  const fingers = (d: number) =>
    [-1, 1].map((s, id) => ({
      x: b.x + b.width / 2 + s * d,
      y: b.y + b.height / 2,
      id,
    }));
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: fingers(30),
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: fingers(80),
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect(page.getByLabel("Zoom level")).toHaveText("200%");
  await expect(selected(page)).toHaveText("Brain");
  await page.getByLabel("Reset view").click();
  await expect(page.getByLabel("Zoom level")).toHaveText("100%");
  await expect(
    page.getByRole("button", { name: "Isolate organ" }),
  ).toHaveAttribute("aria-pressed", "false");
});
test("3D layers render on a small screen and reset with the model", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/#3d");
  const canvas = page.locator("canvas");
  await expect(canvas).toBeVisible();
  await button("Hide surrounding anatomy").click();
  await expect(button("Show surrounding anatomy")).toBeVisible();
  await button("Isolate organ").click();
  await expect(button("Airways")).toHaveAttribute("aria-pressed", "true");
  const center = async () => {
    // Sample only the model so a changed button cannot make this pass.
    const rect = (await canvas.boundingBox())!;
    return page.screenshot({
      clip: {
        x: rect.x + rect.width / 2 - 54,
        y: rect.y + rect.height / 2 - 52,
        width: 108,
        height: 104,
      },
    });
  };
  await canvas.scrollIntoViewIfNeeded();
  const airways = await center();
  await button("Arteries").click();
  await expect(button("Arteries")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await center()).equals(airways)).toBe(false);
  const arteries = await center();
  await button("Lobes").click();
  await expect.poll(async () => (await center()).equals(arteries)).toBe(false);
  for (const name of ["Brain", "Nasal cavity", "Liver", "Gut"]) {
    await button(name).click();
    await expect(selected(page)).toHaveText(name);
    await expect(page.getByRole("group", { name: "Lung detail" })).toHaveCount(
      0,
    );
  }
  await button("Reset view").click();
  await expect(button("Hide surrounding anatomy")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  expect(errors).toEqual([]);
});
test("an unreadable 3D model leaves Atlas available", async ({ page }) => {
  await page.route("**/anatomy.glb", (route) =>
    route.fulfill({ contentType: "model/gltf-binary", body: "invalid" }),
  );
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.locator(".fallback")).toContainText("Switch to Atlas");
  await page.getByRole("button", { name: "Atlas", exact: true }).click();
  await expect(page.locator(".diagram")).toBeVisible();
});
test("comparison can be cancelled, exported or applied", async ({ page }) => {
  const compare = page.getByRole("button", { name: "Compare timelines" });
  const dialog = page.getByRole("dialog");
  await compare.click();
  await dialog.getByLabel("Comparison day").press("Home");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Simulation day")).toHaveValue("7");
  await compare.click();
  await dialog.getByLabel("Comparison day").press("End");
  await dialog.getByLabel(/Response delay/).press("End");
  const downloaded = page.waitForEvent("download");
  await dialog.getByText("CSV").click();
  const csv = await readFile(await (await downloaded).path(), "utf8");
  expect(csv.split("\r\n")[1]).toContain(",7,9,");
  await page.setViewportSize({ width: 360, height: 768 });
  expect(await dialog.evaluate((d) => d.scrollWidth)).toBe(
    await dialog.evaluate((d) => d.clientWidth),
  );
  await dialog.getByText("Use adjusted").click();
  await expect(page.getByLabel("Simulation day")).toHaveValue("28");
  await page.getByLabel("Simulation settings").click();
  await expect(dialog.getByLabel(/Response delay/)).toHaveValue("9");
});
test("demo check exercises local tools without changing the session", async ({
  page,
}) => {
  await page.getByLabel("Simulation day").press("End");
  await page.getByRole("button", { name: "Demo check" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("status")).toContainText(
    "All local checks passed",
    { timeout: 15000 },
  );
  await dialog.getByText("Run again").click();
  await expect(dialog.getByRole("status")).toContainText("5 / 5", {
    timeout: 15000,
  });
  await dialog.getByLabel("Close").click();
  await expect(page.getByLabel("Simulation day")).toHaveValue("28");
  await page.getByRole("button", { name: "Reports", exact: true }).click();
  await expect(page.getByText("No reports yet")).toBeVisible();
});
test("demo check recommends Atlas when 3D graphics are unavailable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value: function (...args: unknown[]) {
        return args[0] === "webgl2"
          ? null
          : Reflect.apply(original, this, args);
      },
    });
  });
  await page.getByLabel("Demo check").click();
  await expect(page.getByRole("dialog").getByRole("status")).toContainText(
    "4 / 5",
    { timeout: 15000 },
  );
  await expect(page.getByText(/Use the illustrated Atlas/)).toBeVisible();
});
test("side-by-side evidence preserves the workspace and exports all ten pairs", async ({
  page,
}, info) => {
  await page.getByRole("button", { name: "Liver", exact: true }).click();
  await page.getByRole("button", { name: "Evidence library" }).click();
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  const first = page.getByLabel("First organ"),
    second = page.getByLabel("Second organ");
  await expect(first).toHaveValue("liver");
  await page.getByLabel("Swap organs").click();
  await expect(second).toHaveValue("liver");
  await first.selectOption("liver");
  await expect(second).toHaveValue("lungs");
  const keys = ["lungs", "nasal", "gut", "liver", "brain"];
  for (const [i, key] of keys.entries()) {
    await first.selectOption(key);
    for (const other of keys.slice(i + 1)) {
      await second.selectOption(other);
      const event = page.waitForEvent("download");
      await page.getByRole("button", { name: "Download PDF" }).click();
      const pdf = await event;
      expect(pdf.suggestedFilename()).toBe(
        "PathoShield-evidence-" + key + "-" + other + ".pdf",
      );
      await pdf.saveAs(info.outputPath(pdf.suggestedFilename()));
      const body = (await readFile(await pdf.path())).toString("latin1");
      expect(body.match(/\/Type \/Page\b/g)).toHaveLength(1);
      expect(body.match(/\/Subtype \/Link/g)).toHaveLength(
        await page.locator(".ref-list a").count(),
      );
    }
  }
  await first.selectOption("nasal");
  await second.selectOption("gut");
  await expect(page.locator(".ref-list li")).toHaveCount(2);
  for (const width of [320, 375, 768, 1080]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  await page.locator("nav").getByText("Workspace").click();
  await expect(
    page.getByRole("button", { name: "Liver", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("presentation themes, organ focus and touch-friendly signal readings", async ({
  page,
}) => {
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const art = page.locator(".body-art").first();
  await expect(art).toHaveCSS("background-image", /atlas-dark\.png/);
  await click("Switch to light theme");
  await page.reload({ waitUntil: "networkidle" });
  await expect(art).toHaveCSS("background-image", /atlas\.png/);
  await click("Switch to dark theme");
  await page.setViewportSize({ width: 375, height: 812 });
  const figure = page.locator(".figure");
  const box = (await figure.boundingBox())!;
  await figure.click({
    position: { x: box.width * 0.5, y: box.height * 0.65 },
  });
  await expect(
    page.getByRole("button", { name: "Liver", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  for (let i = 0; i < 4; i++) await click("Zoom in");
  await expect(page.getByLabel("Zoom level")).toHaveText("200%");
  await page.getByLabel("Organ", { exact: true }).selectOption("brain");
  await expect(page.locator(".callout .label")).toHaveText("Brain");
  await expect(page.locator(".callout .label")).toBeInViewport({ ratio: 1 });
  await click("Reset view");
  await expect(page.locator(".callout")).toHaveCount(5);
  const values = page.locator(".legend strong");
  await expect(values).toHaveCount(2);
  const original = await values.allTextContents();
  await page.getByLabel("Simulation day").press("End");
  await expect(values.first()).not.toHaveText(original[0]);
  await expect(values.last()).not.toHaveText(original[1]);
});

test("library remembers searches and comparisons without replacing the workspace", async ({
  page,
}) => {
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Liver");
  await click("Evidence library");
  await page.getByRole("searchbox").fill("brain");
  await expect(page.getByRole("status")).toHaveText("1 result");
  await page
    .getByRole("article", { name: "Brain" })
    .getByRole("button", { name: /source/ })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Compare organs" })
    .click();
  await expect(page.getByLabel("First organ")).toHaveValue("brain");
  await page.getByLabel("Second organ").selectOption("gut");
  await page.goBack();
  await expect(page.getByRole("searchbox")).toHaveValue("brain");
  await page.goForward();
  await expect(page.getByLabel("Second organ")).toHaveValue("gut");
  await page.locator("nav").getByText("Workspace").click();
  await expect(
    page.getByRole("button", { name: "Liver", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await click("Evidence library");
  await expect(page.getByLabel("Second organ")).toHaveValue("gut");
  await click("Variant timeline");
  await page.getByRole("searchbox").fill("Alpha");
  await expect(page.getByRole("link")).toHaveCount(1);
  await click("Organ evidence");
  await expect(page.getByRole("searchbox")).toHaveValue("brain");
  await expect(page).toHaveURL(/#evidence$/);
  await page.getByRole("searchbox").fill("QUERYSAMPLE");
  await click("Clear search");
  for (const panel of ["Organ evidence", "Variant timeline", "Compare"]) {
    await click(panel);
    for (const width of [320, 390, 700, 1024]) {
      await page.setViewportSize({ width, height: 810 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    }
  }
});

test("preview freezes the day and reports can be reopened, removed and recovered", async ({
  page,
}) => {
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const nav = (name: string) => page.locator("nav").getByText(name).click();
  await click("Brain");
  await click("Upload FASTA");
  await click("Try sample");
  await click("Check format");
  await click("Done");
  await click("Simulation settings");
  await page.getByRole("dialog").getByRole("slider").last().press("End");
  await click("Done");
  await click("Play simulation");
  await click("Export report");
  const preview = page.locator(".report-preview");
  const savedDay = await page.getByLabel("Simulation day").inputValue();
  await expect(preview).toContainText("Day " + savedDay);
  const readings = await preview.locator(".readings b").allTextContents();
  await expect(page.locator(".play")).toHaveAttribute(
    "aria-label",
    "Play simulation",
  );
  await page.getByText("JSON data").click();
  const event = page.waitForEvent("download");
  await click("Download JSON");
  const report = JSON.parse(await readFile(await (await event).path(), "utf8"));
  expect(report.illustration.selectedDay).toBe(+savedDay);
  expect(report.illustration.settings.delay).toBe(9);
  await click("Liver");
  await page.getByLabel("Simulation day").press("End");
  await click("Sample checked");
  await click("Remove result");
  await click("Close");
  await nav("Reports");
  const card = page.getByRole("article");
  await expect(card).toHaveCount(1);
  await expect(card.locator(".readings b")).toHaveText(readings);
  for (const width of [320, 375, 420, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  await click("Remove from list");
  await expect(page.getByText("No reports yet")).toBeVisible();
  await click("Undo");
  await click("Download");
  await expect(
    page.getByRole("button", { name: "Download JSON" }),
  ).toBeVisible();
  await click("Close");
  await click("Reopen");
  await expect(page.getByLabel("Simulation day")).toHaveValue(savedDay);
  await expect(page.getByText("Sample checked")).toBeVisible();
  await expect(page.locator(".insights h3")).toHaveText("Brain");
  await click("Undo");
  await expect(page.locator(".insights h3")).toHaveText("Liver");
  await expect(page.getByLabel("Simulation day")).toHaveValue("28");
  await expect(page.getByText("Upload FASTA")).toBeVisible();
  await nav("Reports");
  await page.reload();
  await expect(page.getByText("No reports yet")).toBeVisible();
});

test("local WHO dataset filters reports and downloads the original extract", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Evidence library" }).click();
  await page.getByRole("button", { name: "Dataset", exact: true }).click();
  const stats = page.locator(".weekly-stats strong");
  const caption = page.locator(".weekly-chart figcaption");
  await expect(stats).toHaveText(["209", "45,013,172", "533,361", "2,738,957"]);
  // Every year is summarised from the full set, whatever period is on screen.
  const years = page.locator(".year-table tbody tr");
  await expect(years).toHaveCount(4);
  await expect(years.nth(1)).toContainText("24,598,952");
  await expect(page.locator(".facets figure")).toHaveCount(4);
  await page.getByLabel("Reporting year").selectOption("2021");
  await expect(stats).toHaveText(["52", "24,598,952", "332,060", "2,738,957"]);
  await expect(years).toHaveCount(4);
  await expect(caption).toContainText("2,738,957");
  await expect(caption).toContainText("Linear scale");
  // WHO classification markers are drawn only inside the period on screen.
  await expect(page.locator(".trend .event")).toHaveCount(3);
  await expect(page.locator(".event-key")).toContainText("Delta 11 May 2021");
  await page.getByRole("button", { name: "Log scale" }).click();
  await expect(caption).toContainText("Log scale");
  await page.getByRole("button", { name: "Deaths", exact: true }).click();
  await expect(caption).toContainText("reported deaths");
  await expect(stats.last()).toHaveText("28,982");
  // The crosshair reads one week out of the database rows, on hover and by key.
  const tip = page.locator(".trend-tip");
  await expect(tip).toBeHidden();
  await page.locator(".scrubber").focus();
  await expect(tip).toContainText("28,982");
  await page.keyboard.press("Home");
  await expect(tip).toContainText("3 Jan 2021");
  await page.locator(".weekly summary").click();
  await expect(page.locator(".week-table tbody tr")).toHaveCount(52);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  const download = page.waitForEvent("download");
  await page.getByText("Download full CSV").click();
  expect(await readFile(await (await download).path())).toEqual(
    await readFile("dataset/india-weekly.csv"),
  );
});

test("database API serves the seeded weeks and rejects invalid filters", async ({
  page,
  request,
}) => {
  const source = await readFile("dataset/india-weekly.csv", "utf8");
  const all = source
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => {
      const [date, , , , cases, , deaths] = line.split(",");
      return { date, cases: Number(cases), deaths: Number(deaths) };
    });
  for (const year of ["", "2020", "2021", "2022", "2023"]) {
    const response = await request.get(
      "/api/weekly" + (year ? "?year=" + year : ""),
    );
    expect(response.status()).toBe(200);
    const data = await response.json();
    expect(data.driver).toBe(process.env.LOCAL_ONLY ? "Node SQLite" : "Prisma");
    expect(data.weeks).toEqual(all.filter((w) => w.date.startsWith(year)));
  }
  for (const bad of [
    "year=bogus",
    "year=2019",
    "year=2021&year=2022",
    "foo=2020",
  ]) {
    expect((await request.get("/api/weekly?" + bad)).status()).toBe(400);
  }
  expect((await request.get("/pathoshield.db")).status()).toBe(404);
  await page.goto("/#dataset");
  await page.getByLabel("Reporting year").selectOption("2021");
  await expect(page.locator(".weekly-stats strong").first()).toHaveText("52");
  await expect(page.locator(".year-table tbody tr")).toHaveCount(4);
  await page.getByRole("button", { name: "Database details" }).click();
  const details = page.getByRole("dialog");
  await expect(details).toContainText("209 total · 52 shown");
  await expect(details).toContainText("Prisma ORM");
  await expect(details.locator("code")).toHaveText(/^[a-f0-9]{64}$/);
});

test("demo check catches a single modified count and recovers after retry", async ({
  page,
}) => {
  await page.route("**/api/weekly", async (route) => {
    const response = await route.fetch();
    const changed = await response.json();
    changed.weeks[10].cases += 1;
    await route.fulfill({ response, json: changed });
  });
  await page.getByLabel("Demo check").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("status")).toContainText("4 / 5", {
    timeout: 15000,
  });
  await expect(dialog).toContainText("Database check failed");
  await page.unroute("**/api/weekly");
  await dialog.getByText("Run again").click();
  await expect(dialog.getByRole("status")).toContainText("5 / 5", {
    timeout: 15000,
  });
  await expect(dialog).toContainText("All weekly dates and counts match");
});

test("demo check uses the dataset period, validates filtered rows and isolates retries", async ({
  page,
}) => {
  await page.goto("/#dataset");
  await page.getByLabel("Reporting year").selectOption("2021");
  await page.getByLabel("Demo check").click();
  const dialog = page.getByRole("dialog");
  const source = dialog.getByLabel("Reproducibility");
  const period = dialog.getByLabel("Report period");
  await expect(period).toHaveValue("2021");
  await expect(source).toContainText("24,598,952", { timeout: 15000 });
  await expect(source).toContainText("332,060");
  await expect(source).toContainText("52 of 209");
  await expect(dialog.locator(".run-time")).toHaveCount(5);
  await source.locator("summary").click();
  await expect(source.locator("code").last()).toHaveText(/^[a-f0-9]{64}$/);
  for (const width of [320, 375, 768, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBeTruthy();
  }
  await page.route("**/api/weekly?year=2023", async (route) => {
    const response = await route.fetch();
    const changed = await response.json();
    changed.weeks[0].deaths++;
    await route.fulfill({ response, json: changed });
  });
  await period.selectOption("2023");
  await expect(dialog.getByRole("status")).toContainText("4 / 5", {
    timeout: 15000,
  });
  await expect(source).toContainText("Totals withheld");
  await expect(source).not.toContainText("24,598,952");
  await period.selectOption("");
  await expect(source).toContainText("45,013,172", { timeout: 15000 });
  await dialog.getByLabel("Close").click();
  await expect(page.getByLabel("Reporting year")).toHaveValue("2021");
});

test("PDF and JSON preserve one verification run without private workspace input", async ({
  page,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Upload FASTA").click();
  await page.locator("input[type=file]").setInputFiles({
    name: "private-file.fasta",
    mimeType: "text/plain",
    buffer: Buffer.from(">private-header\nXXYYYZZ"),
  });
  await button("Check format").click();
  await button("Done").click();
  await button("Demo check").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Report period").selectOption("2021");
  await expect(dialog).toContainText("52 of 209", { timeout: 15000 });
  const timestamp = await dialog.locator("time").getAttribute("datetime");
  const event = page.waitForEvent("download");
  await button("Download JSON").click();
  const json = await readFile(await (await event).path(), "utf8");
  const report = JSON.parse(json);
  const csv = await readFile("dataset/india-weekly.csv");
  const { createHash } = await import("node:crypto");
  expect(report.build.csvSha256).toEqual(
    createHash("sha256").update(csv).digest("hex"),
  );
  expect(report.build.csvBytes).toEqual(csv.byteLength);
  if (process.env.EXPECTED_BUILD_COMMIT) {
    expect(report.build.commit).toBe(process.env.EXPECTED_BUILD_COMMIT);
    expect(report.build.tree).toBe("clean");
  }
  expect(report.inputs.period).toBe("2021");
  expect(report.completedAt).toBe(timestamp);
  expect(report.results.status).toBe("passed");
  expect(report.results.checks).toHaveLength(5);
  expect(report.results.verifiedDataset).toMatchObject({
    weeks: 52,
    cases: 24598952,
    deaths: 332060,
  });
  expect(report.reproduce.command).toBe(
    process.env.LOCAL_ONLY ? "node start.mjs --open" : "npm ci && npm run demo",
  );
  // The machine the run happened on is measured, not described in prose.
  const runtime = report.runtime;
  expect(runtime.browser).toMatch(/\w+ \d+/);
  expect(runtime.cores).toBeGreaterThan(0);
  expect(runtime.coldStartMs).toBeGreaterThan(0);
  expect(runtime.requests.total).toBeGreaterThan(0);
  expect(runtime.requests.otherOrigins).toBe(0);
  expect(runtime.locality).toContain("No other origin was contacted");
  expect(runtime.summary).toContain(runtime.browser);
  await expect(dialog.getByLabel("Runtime")).toContainText(runtime.browser);
  await expect(dialog.getByLabel("Runtime")).toContainText(
    report.reproduce.command,
  );
  const file = page.waitForEvent("download");
  await button("Download PDF").click();
  const pdf = await readFile(await (await file).path(), "latin1");
  expect(pdf.startsWith("%PDF-")).toBeTruthy();
  expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(1);
  for (const s of [
    report.build.csvSha256,
    report.build.commit || "Unavailable",
    "24,598,952",
    "332,060",
    "52 of 209",
    report.reproduce.command,
    report.completedAt.replace("T", " ").replace("Z", " UTC"),
    report.elapsedMs + " ms elapsed",
    report.scope,
    runtime.summary,
    "No other origin was contacted",
  ])
    expect(pdf).toContain(s);
  expect(pdf + json).not.toMatch(
    /private-file|private-header|XXYYYZZ|fastaFormatCheck/,
  );
  await button("Close").click();
  await expect(button("FASTA checked")).toBeVisible();
});

test("a failed source check exports a review report without stale totals", async ({
  page,
}) => {
  await page.getByLabel("Demo check").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("45,013,172", { timeout: 15000 });
  await page.route("**/india-weekly.csv", async (route) => {
    const original = await readFile("dataset/india-weekly.csv", "utf8");
    await route.fulfill({ body: original.replace("SEARO", "XXXXX") });
  });
  await dialog.getByText("Run again").click();
  await expect(dialog).toContainText("Totals withheld", { timeout: 15000 });
  const event = page.waitForEvent("download");
  await dialog.getByText("Download JSON").click();
  const report = JSON.parse(await readFile(await (await event).path(), "utf8"));
  expect(report.results.status).toBe("review");
  expect(report.results.verifiedDataset).toBeNull();
  expect(report.results.passed).toBe(4);
  expect(report.reproduce.command).toBe(
    process.env.LOCAL_ONLY ? "node start.mjs --open" : "npm ci && npm run demo",
  );
  const file = page.waitForEvent("download");
  await dialog.getByText("Download PDF").click();
  const pdf = await readFile(await (await file).path(), "latin1");
  expect(pdf).toContain("Totals withheld");
  expect(pdf).toContain("Review needed");
  expect(pdf).not.toContain("45,013,172");
});

test("workspace preview and both exports match the day, settings and file summary", async ({
  page,
}) => {
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Upload FASTA");
  await page.locator("textarea").fill(">local-only\nXYZZYX");
  await click("Check format");
  await click("Done");
  await click("Simulation settings");
  const modal = page.getByRole("dialog");
  await modal.getByLabel("Infection signal peak").press("End");
  await modal.getByLabel("Response delay").press("Home");
  await modal.getByLabel("Response delay").press("ArrowRight");
  await click("Done");
  const readings = await page.locator(".legend strong").allTextContents();
  const day = page.getByLabel("Simulation day");
  for (const value of readings)
    await expect(day).toHaveAttribute(
      "aria-valuetext",
      new RegExp(value.replace(".", "\\.")),
    );
  await click("Export report");
  await expect(modal.locator(".readings b")).toHaveText(readings);
  const labels = [
    "Peak day 12",
    "Response delay 1 day",
    "Local input",
    "1 record",
    "6 characters",
    "Length range 6 to 6",
  ];
  for (const label of labels) await expect(modal).toContainText(label);
  await page.setViewportSize({ width: 320, height: 750 });
  expect(
    await modal.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  const file = page.waitForEvent("download");
  await click("Download PDF");
  const pdf = await readFile(await (await file).path(), "latin1");
  for (const label of [...labels, ...readings]) expect(pdf).toContain(label);
  expect(pdf).not.toMatch(/local-only|XYZZYX|1 records|1 days/);
  await page.locator("nav").getByText("Reports").click();
  await click("Download");
  await modal.getByText("JSON data").click();
  const event = page.waitForEvent("download");
  await click("Download JSON");
  const report = JSON.parse(await readFile(await (await event).path(), "utf8"));
  expect(report.illustration).toMatchObject({
    selectedDay: 7,
    settings: { peak: 12, delay: 1 },
    selectedPercentages: { infection: readings[0], response: readings[1] },
  });
  expect(report.fastaFormatCheck).toEqual({
    records: 1,
    total: 6,
    shortest: 6,
    longest: 6,
    example: false,
  });
});

test("reports are kept on the device only after consent, and erased on withdrawal", async ({
  page,
}) => {
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const stored = () =>
    page.evaluate(() => ({
      consent: localStorage.getItem("pathoshield.reports.consent"),
      reports: localStorage.getItem("pathoshield.reports"),
    }));
  await click("Brain");
  await click("Upload FASTA");
  await page.locator("textarea").fill(">private-name\nACGTACGT");
  await click("Check format");
  await click("Done");
  await click("Export report");
  const event = page.waitForEvent("download");
  await click("Download PDF");
  await event;
  await page.locator("nav").getByText("Reports").click();
  await expect(page.getByRole("article")).toHaveCount(1);

  // Nothing is written before the opt-in.
  await expect(
    page.getByText("This session only", { exact: true }),
  ).toBeVisible();
  expect(await stored()).toEqual({ consent: null, reports: null });
  await page.reload({ waitUntil: "networkidle" });
  await page.locator("nav").getByText("Reports").click();
  await expect(page.getByText("No reports yet")).toBeVisible();

  await click("Keep on this device");
  await expect(
    page.getByText("Kept on this device", { exact: true }),
  ).toBeVisible();
  // The reload cleared the session, so check a file again before saving one.
  await page.locator("nav").getByText("Workspace").click();
  await click("Upload FASTA");
  await page.locator("textarea").fill(">private-name\nACGTACGT");
  await click("Check format");
  await click("Done");
  await click("Export report");
  const second = page.waitForEvent("download");
  await click("Download PDF");
  await second;
  await page.locator("nav").getByText("Reports").click();
  const saved = await stored();
  expect(saved.consent).toBe("granted");
  const entries = JSON.parse(saved.reports!);
  expect(entries).toHaveLength(1);
  expect(entries[0].data.check).toEqual({
    records: 1,
    total: 8,
    shortest: 8,
    longest: 8,
    example: false,
  });
  // The stored copy carries counts only, never the text that was checked.
  expect(saved.reports).not.toMatch(/private-name|ACGTACGT/);

  await page.reload({ waitUntil: "networkidle" });
  await page.locator("nav").getByText("Reports").click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByText("1 of 24 reports saved")).toBeVisible();

  // A damaged entry is dropped rather than rendered.
  await page.evaluate(() =>
    localStorage.setItem(
      "pathoshield.reports",
      JSON.stringify([{ format: "PDF", data: { organ: "spleen", day: 99 } }]),
    ),
  );
  await page.reload({ waitUntil: "networkidle" });
  await page.locator("nav").getByText("Reports").click();
  await expect(page.getByText("No reports yet")).toBeVisible();
  await expect(
    page.getByText("Kept on this device", { exact: true }),
  ).toBeVisible();

  await click("Stop and erase");
  await expect(
    page.getByText("This session only", { exact: true }),
  ).toBeVisible();
  expect(await stored()).toEqual({ consent: null, reports: null });
});

test("every report can be cleared at once and brought back", async ({
  page,
}) => {
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  for (const organ of ["Brain", "Liver"]) {
    await page.locator("nav").getByText("Workspace").click();
    await click(organ);
    await click("Export report");
    const event = page.waitForEvent("download");
    await click("Download PDF");
    await event;
  }
  await page.locator("nav").getByText("Reports").click();
  await expect(page.getByRole("article")).toHaveCount(2);
  await expect(page.getByRole("heading", { name: "2 reports" })).toBeVisible();
  await click("Remove all");
  await expect(page.getByText("No reports yet")).toBeVisible();
  await click("Undo");
  await expect(page.getByRole("article")).toHaveCount(2);
});

test("historical summary carries the filtered trend, totals and comparison into both downloads", async ({
  page,
}) => {
  await page.goto("/#dataset");
  await page.getByLabel("Reporting year").selectOption("2021");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Deaths");
  await click("Log scale");
  await click("Export summary");
  const modal = page.getByRole("dialog", { name: "Historical summary" });
  await expect(modal).toContainText("209 weeks verified");
  await expect(modal).toContainText("28,982 · 23 May 2021");
  await expect(modal).toContainText("Log scale");
  await page.setViewportSize({ width: 320, height: 750 });
  expect(
    await modal.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  const event = page.waitForEvent("download");
  await click("Download JSON");
  const download = await event;
  expect(download.suggestedFilename()).toBe(
    "PathoShield-India-2021-deaths-log.json",
  );
  const report = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(report).toMatchObject({
    period: "2021",
    metric: "deaths",
    scale: "Log scale",
    summary: {
      cases: 24598952,
      deaths: 332060,
      weeks: 52,
      peak: { count: 28982, date: "2021-05-23" },
    },
  });
  expect(report.rows).toHaveLength(52);
  expect(report.comparison).toHaveLength(4);
  expect(report.comparison[1].peak).toEqual(report.summary.peak);
  const file = page.waitForEvent("download");
  await click("Download PDF");
  const pdf = await readFile(await (await file).path(), "latin1");
  for (const value of [
    "24,598,952",
    "332,060",
    "28,982",
    "23 May 2021",
    "Weekly reported deaths",
    "Log scale",
    report.source.sha256,
  ])
    expect(pdf).toContain(value);
  expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(1);
});
test("historical summary blocks mismatched data and recovers after refresh", async ({
  page,
}) => {
  await page.route("**/api/weekly", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.weeks[0].cases += 1;
    await route.fulfill({ response, json: data });
  });
  await page.goto("/#dataset");
  const open = page.getByRole("button", { name: "Export summary" });
  await open.click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByRole("alert")).toContainText("Could not verify");
  await expect(modal.getByText("Download PDF")).toHaveCount(0);
  await expect(modal.getByText("Download JSON")).toHaveCount(0);
  await page.unroute("**/api/weekly");
  await modal.getByText("Refresh data").click();
  await expect(page.locator(".weekly-stats")).toContainText("45,013,172");
  await open.click();
  await expect(modal).toContainText("209 weeks verified");
  await expect(modal).toContainText("45,013,172");
});

test("database details and historical downloads identify the same CSV revision", async ({
  page,
}) => {
  await page.goto("/#dataset");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Database details").click();
  const history = page.getByRole("region", { name: "Dataset history" });
  await expect(history).toBeVisible();
  const current = history.locator("li").filter({ hasText: "Current CSV" });
  if (process.env.EXPECTED_BUILD_COMMIT) await expect(current).toHaveCount(1);
  const href = (await current.count())
    ? await current.getByRole("link").getAttribute("href")
    : null;
  if (href)
    expect(href).toMatch(/\/blob\/[0-9a-f]{40}\/dataset\/india-weekly\.csv$/);
  await page.setViewportSize({ width: 320, height: 740 });
  expect(
    await page
      .getByRole("dialog")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  await button("Close").click();
  await button("Export summary").click();
  const file = page.waitForEvent("download");
  await button("Download JSON").click();
  const report = JSON.parse(await readFile(await (await file).path(), "utf8"));
  if (href) {
    expect(href).toContain("/blob/" + report.source.revision.commit + "/");
    expect(report.source.revision.sha256).toBe(report.source.sha256);
    expect(report.source.revision.bytes).toBe(report.source.bytes);
  } else expect(report.source.revision).toBeNull();
  const pdf = page.waitForEvent("download");
  await button("Download PDF").click();
  expect(await readFile(await (await pdf).path(), "latin1")).toContain(
    href ?? "No matching revision available",
  );
});
