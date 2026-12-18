import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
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
  await canvas.click({
    position: {
      x: bounds.width * 0.5 - bounds.height * 0.072,
      y: bounds.height * 0.49,
    },
  });
  await expect(page.getByLabel("Organ", { exact: true })).toHaveValue("lungs");
  await click("Zoom in");
  await click("Zoom out");
  await canvas.press("ArrowRight");
  await page.getByLabel("Organ", { exact: true }).selectOption("gut");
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
