import { expect, test } from "@playwright/test";
import path from "node:path";

test("shows the local-first replay landing experience", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "RL REPLAY VIEWER" })).toBeVisible();
  await expect(page.getByText("RELIVE")).toBeVisible();
  await expect(page.getByText("No file ever leaves your device")).toBeVisible();
  await expect(page.getByRole("button", { name: "OPEN REPLAY" })).toBeVisible();
  await expect(page.getByLabel("Render quality", { exact: true })).toHaveValue("auto");
  await expect(page.locator('option[value="original"]')).toHaveCount(0);
});

test("keeps technical render controls out of the normal interface", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "SETTINGS" })).toHaveCount(0);
  await expect(page.getByText(/DPR/i)).toHaveCount(0);
});

test("persists the selected render quality", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Render quality", { exact: true }).selectOption("max");
  await page.reload();
  await expect(page.getByLabel("Render quality", { exact: true })).toHaveValue("max");
});

test("persists the extreme render quality", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Render quality", { exact: true }).selectOption("extreme");
  await page.reload();
  await expect(page.getByLabel("Render quality", { exact: true })).toHaveValue("extreme");
});

test("rejects a non-replay drop without changing the empty state", async ({
  page,
}) => {
  await page.goto("/");
  const input = page.locator('input[type="file"]');
  await input.setInputFiles({
    name: "not-a-replay.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("invalid"),
  });
  await expect(page.getByText("RELIVE")).toBeVisible();
});

const fixture = process.env.RL_REPLAY_FIXTURE;
const secondFixture = process.env.RL_REPLAY_FIXTURE_2;

test("keeps the latest replay selected during a rapid mount switch", async ({
  page,
}) => {
  test.skip(
    !fixture || !secondFixture,
    "Set RL_REPLAY_FIXTURE and RL_REPLAY_FIXTURE_2 to run this test.",
  );
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles([path.resolve(fixture!), path.resolve(secondFixture!)]);

  const secondName = path.basename(secondFixture!).replace(/\.replay$/i, "");
  await page
    .locator(".replay-list-item", { hasText: secondName })
    .locator(".replay-select")
    .click();

  await expect(page.locator(".three-viewport canvas")).toHaveCount(1, {
    timeout: 90_000,
  });
  await expect(
    page.locator(".replay-list-item.is-selected", { hasText: secondName }),
  ).toBeVisible();
  await expect(page.getByLabel("Replay details")).toBeVisible();
});

test("loads and controls a real replay", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  test.skip(!fixture, "Set RL_REPLAY_FIXTURE to run the real replay smoke test.");
  await page.goto("/");
  const input = page.locator('input[type="file"]');
  await input.setInputFiles(path.resolve(fixture!));

  await expect(page.locator(".three-viewport canvas")).toBeVisible({
    timeout: 90_000,
  });
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-baked-lighting",
    "sh-probe",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-baked-lighting-draw-calls",
    "0",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-car-pbr-materials",
    /[1-9]\d*/,
    { timeout: 15_000 },
  );
  expect(
    Number(
      await page
        .locator(".three-viewport")
        .getAttribute("data-car-models-exact"),
    ),
  ).toBeGreaterThan(0);
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-texture-compression",
    "ktx2-loader-ready",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-contact-shadows",
    "instanced",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-contact-shadow-draw-calls",
    "1",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-ball-material",
    "pbr-clearcoat",
    { timeout: 15_000 },
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-grass-material",
    "pbr-optimized",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-stadium-field-source",
    "rocket-league-mannfield-static",
    { timeout: 15_000 },
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-hidden-stock-field-details",
    /[1-9]\d*/,
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-replay-audio",
    "original-banks",
  );
  const wakeHud = () =>
    page.locator(".viewer-stage").dispatchEvent("pointermove");
  await expect(page.getByText("MATCH CLOCK")).toBeVisible();
  await page.getByLabel("Render quality", { exact: true }).focus();
  const focusedBeforeTab = await page.evaluate(
    () => document.activeElement?.getAttribute("aria-label"),
  );
  await page.keyboard.down("Tab");
  await expect(page.getByLabel("Match scoreboard")).toBeVisible();
  await expect(page.getByText("50 W-N-L").first()).toBeVisible();
  expect(
    await page.evaluate(
      () => document.activeElement?.getAttribute("aria-label"),
    ),
  ).toBe(focusedBeforeTab);
  await page.keyboard.up("Tab");
  await expect(page.getByLabel("Match scoreboard")).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Play", exact: true }),
  ).toBeVisible();
  const muteSound = page.getByRole("button", {
    name: "Mute replay sounds",
  });
  await expect(muteSound).toHaveAttribute("aria-pressed", "true");
  await muteSound.click();
  const enableSound = page.getByRole("button", {
    name: "Enable replay sounds",
  });
  await expect(enableSound).toHaveAttribute("aria-pressed", "false");
  await enableSound.click();
  const drawButton = page.getByRole("button", { name: "Draw on the replay" });
  await drawButton.click();
  const stopDrawingButton = page.getByRole("button", { name: "Stop drawing" });
  await expect(stopDrawingButton).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Drawing canvas over the replay")).toHaveCSS(
    "pointer-events",
    "auto",
  );
  await stopDrawingButton.click();
  await expect(drawButton).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByLabel("Replay details")).toBeVisible();
  await expect(page.getByLabel("Replay breakpoints")).toBeHidden();
  await page.getByRole("button", { name: "BREAKPOINTS" }).click();
  await expect(page.getByLabel("Replay breakpoints")).toBeVisible();
  await page.getByLabel("Breakpoint label").fill("First review");
  await page.getByRole("button", { name: "SAVE HERE" }).click();
  await expect(page.getByRole("button", { name: /Go to First review/ })).toHaveCount(2);
  await page.getByRole("button", { name: "Close sidebar" }).click();
  await expect(page.getByLabel("Replay breakpoints")).toBeHidden();
  await expect(page.locator(".app-shell")).toHaveClass(
    /is-library-collapsed/,
  );
  await expect(
    page.locator("#replay-library"),
  ).toHaveAttribute("aria-hidden", "true");
  await expect(
    page.getByRole("button", {
      name: "Show replay library",
    }),
  ).toBeVisible();
  const collapsedViewportWidth = await page
    .locator(".three-viewport")
    .evaluate((node) => node.getBoundingClientRect().width);
  await page.keyboard.press("Escape");
  await expect(page.locator(".app-shell")).not.toHaveClass(
    /is-library-collapsed/,
  );
  await expect(page.locator("#replay-library")).toHaveAttribute(
    "aria-hidden",
    "false",
  );
  expect(
    await page
      .locator(".three-viewport")
      .evaluate((node) => node.getBoundingClientRect().width),
  ).toBeLessThan(collapsedViewportWidth - 200);
  await page.screenshot({
    path: testInfo.outputPath("library-expanded.png"),
  });
  await page.keyboard.press("Escape");
  await expect(page.locator(".app-shell")).toHaveClass(
    /is-library-collapsed/,
  );
  await expect(page.locator("#replay-library")).toHaveAttribute(
    "aria-hidden",
    "true",
  );
  await expect(page.getByLabel("Replay analysis")).not.toBeVisible();
  await page.getByRole("button", { name: "ANALYSIS" }).click();
  await expect(page.getByLabel("Replay analysis")).toBeVisible();
  await page.getByRole("button", { name: "BREAKPOINTS" }).click();
  await expect(page.getByLabel("Replay analysis")).toBeHidden();
  await expect(page.getByLabel("Replay breakpoints")).toBeVisible();
  await page.keyboard.press("m");
  await expect(page.getByText("02 SAVED")).toBeVisible();
  await page.getByRole("button", { name: "ANALYSIS" }).click();
  await expect(page.getByLabel("Replay breakpoints")).toBeHidden();
  await expect(page.getByLabel("Replay analysis")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Players" })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("analysis-overview.png"),
  });
  await page.getByRole("tab", { name: "Team" }).click();
  await page.getByRole("tab", { name: "Boost" }).click();
  await expect(page.getByText("BOOST & PAD PATHING")).toBeVisible();
  await page.getByRole("tab", { name: "Tactical" }).click();
  await expect(page.getByRole("heading", { name: "Tactical map" })).toBeVisible();
  await expect(
    page.getByLabel("Synchronized 2D tactical map"),
  ).toBeVisible();
  await expect(page.getByLabel("Boost pads layer")).toBeVisible();
  await expect(page.getByLabel("Recent routes and live positions layer")).toBeVisible();
  await expect(page.getByLabel("Map focus")).toHaveValue("all");
  await expect(page.getByText("28 SMALL · 6 LARGE · 34 / 34 PADS")).toBeVisible();
  await expect(page.getByRole("button", { name: "CONTROL", exact: true })).toBeVisible();
  await page.getByLabel("Map focus").selectOption("blue");
  await page.getByRole("button", { name: "CONTROL", exact: true }).click();
  await expect(page.getByRole("button", { name: "CONTROL", exact: true })).toHaveClass(/is-active/);
  await expect(page.getByText(/REVIEW SIGNALS · \d+/)).toBeVisible();
  await page.getByRole("button", { name: "SHOW IN REPLAY" }).click();
  await expect(page.getByRole("button", { name: "VISIBLE IN REPLAY" })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("tactical-map.png"),
  });
  await page.getByRole("tab", { name: "Review", exact: true }).click();
  await expect(page.locator(".post-match-report")).toBeVisible();
  await expect(page.getByLabel(/Post-match heatmap/)).toBeVisible();
  await expect(page.getByText("PRIORITY PATTERNS")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("review-queue.png"),
  });
  await page.getByText(/Open all detected sequences/).click();
  await expect(page.getByText("FILE CONTACTS")).toBeVisible();
  await expect(page.getByText("ROTATIONAL ROLES")).toBeVisible();
  await expect(page.locator(".report-comparison article")).toHaveCount(7);
  await page
    .locator(".review-options")
    .getByRole("button", { name: "1×" })
    .click();
  const firstRotationReview = page
    .locator(".review-queue > section")
    .first()
    .locator("button")
    .first();
  await expect(firstRotationReview).toBeVisible();
  await firstRotationReview.click();
  await expect(page.getByLabel("Guided review active")).toBeVisible();
  await expect(page.getByText("REVIEW COMPLETE")).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("guided-review.png"),
  });
  await page.getByRole("button", { name: "STOP" }).click();
  await expect(page.getByLabel("Guided review active")).toBeHidden();
  await page.getByRole("button", { name: "Close sidebar" }).click();
  await expect(page.getByLabel("Replay analysis")).not.toBeVisible();
  await page.getByRole("button", { name: "Automatic director" }).click();
  await expect(
    page.getByRole("button", { name: "Automatic director" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Automatic director active")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("automatic-director.png"),
  });
  await page.getByLabel("Camera mode").selectOption("orbit");
  await expect(
    page.getByRole("button", { name: "Automatic director" }),
  ).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByLabel("Automatic director active")).toBeHidden();
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-quality",
    "auto",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-motion-format",
    "float32",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-motion-bytes",
    /\d+/,
  );
  expect(
    Number(
      await page
        .locator(".three-viewport")
        .getAttribute("data-camera-look-samples"),
    ),
  ).toBeGreaterThan(0);
  const motionStorage = await page.locator(".three-viewport").evaluate((node) => ({
    binaryBytes: Number((node as HTMLElement).dataset.motionBytes),
    sourceJsonBytes: Number((node as HTMLElement).dataset.motionSourceBytes),
    samples: Number((node as HTMLElement).dataset.motionSamples),
  }));
  expect(motionStorage.binaryBytes).toBeLessThan(
    motionStorage.sourceJsonBytes,
  );
  expect(motionStorage.samples).toBeGreaterThan(0);
  await testInfo.attach("binary-motion-stats", {
    body: JSON.stringify(motionStorage, null, 2),
    contentType: "application/json",
  });
  await expect(page.getByRole("button", { name: "SETTINGS" })).toHaveCount(0);
  await wakeHud();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-fps",
    /\d+/,
    { timeout: 5_000 },
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-car-texture-mode",
    /embedded-shared|ktx2-shared/,
    { timeout: 15_000 },
  );
  expect(
    Number(
      await page
        .locator(".three-viewport")
        .getAttribute("data-car-compressed-textures"),
    ),
  ).toBeGreaterThanOrEqual(0);
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-calibration",
    "ready",
    { timeout: 10_000 },
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-device-profile-dpr",
    /0\.\d+|1\.00/,
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-shader-cache",
    "ready",
    { timeout: 10_000 },
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-lod",
    /high|medium|low/,
  );
  await wakeHud();
  await page.getByRole("button", { name: "Pause", exact: true }).click();

  await page.getByLabel("Render quality", { exact: true }).selectOption("extreme");
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-quality",
    "extreme",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-lod",
    "extreme",
  );
  await page.getByLabel("Render quality", { exact: true }).selectOption("fluid");
  await page.getByLabel("Render quality", { exact: true }).selectOption("max");
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-quality",
    "max",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-shadows",
    /near|contact/,
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-stadium",
    "full",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-gpu-mode",
    /hardware|software|unknown/,
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-draw-calls",
    /\d+/,
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-material-lod",
    "high",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-boost-trails",
    "adaptive",
  );
  const maxRenderScale = Number(
    await page.locator(".three-viewport").getAttribute("data-render-scale"),
  );
  expect(maxRenderScale).toBeGreaterThan(0);
  expect(maxRenderScale).toBeLessThanOrEqual(2);
  await page.getByLabel("Render quality", { exact: true }).selectOption("fluid");

  await wakeHud();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-fps",
    /\d+/,
    { timeout: 5_000 },
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-cpu-ms",
    /\d/,
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-gpu-profiler",
    /supported|unsupported/,
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-bottleneck",
    /gpu|cpu|mixed|balanced|unknown/,
  );
  expect(await page.locator(".adaptive-name-tag").count()).toBeGreaterThan(0);
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-stadium-batches",
    /\d+/,
  );
  expect(
    Number(
      await page
        .locator(".three-viewport")
        .getAttribute("data-render-batched-meshes"),
    ),
  ).toBeGreaterThan(0);
  await page.screenshot({ path: testInfo.outputPath("replay-live.png") });
  await wakeHud();
  await page.getByRole("button", { name: "Pause", exact: true }).click();

  await page.getByLabel("Camera mode").selectOption("ballOrbit");
  await expect(page.getByLabel("Camera mode")).toHaveValue("ballOrbit");
  await expect(page.locator(".followed-boost-hud")).toBeHidden();
  // Camera mode and "follow this player" are merged into one select; the
  // first "Follow: <name>" option comes right after orbit/free/ballOrbit.
  await page.getByLabel("Camera mode").selectOption({ index: 3 });
  await expect(page.locator(".followed-boost-hud:not([hidden])")).toBeVisible();
  await expect(page.locator(".followed-boost-hud")).toContainText("BOOST");
  const boostGap = async () =>
    page.evaluate(() => {
      const viewport = document
        .querySelector(".three-viewport")!
        .getBoundingClientRect();
      const hud = document
        .querySelector(".followed-boost-hud")!
        .getBoundingClientRect();
      return Math.round(viewport.right - hud.right);
    });
  expect(await boostGap()).toBeGreaterThanOrEqual(8);
  await page.getByRole("button", { name: "ANALYSIS" }).click();
  await page.locator(".app-shell").evaluate((node) => {
    (node as HTMLElement).style.setProperty("--right-panel-width", "700px");
  });
  expect(await boostGap()).toBeGreaterThanOrEqual(8);
  expect(await boostGap()).toBeLessThanOrEqual(28);
  await page.getByRole("button", { name: "Close sidebar" }).click();
  await page.screenshot({ path: testInfo.outputPath("replay-render.png") });
});

test("preloads the next replay and keeps the 3D engine alive", async ({
  page,
}) => {
  test.skip(
    !fixture || !secondFixture,
    "Set RL_REPLAY_FIXTURE and RL_REPLAY_FIXTURE_2 to run this test.",
  );
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles([path.resolve(fixture!), path.resolve(secondFixture!)]);

  const viewport = page.locator(".three-viewport");
  const canvas = viewport.locator("canvas");
  await expect(canvas).toBeVisible({ timeout: 90_000 });
  await canvas.evaluate((node) => {
    node.dataset.persistenceProbe = "original";
  });

  // Selecting the first replay intentionally collapses the library so the
  // viewport gets the full width. Reopen it before choosing the preloaded one.
  await page.getByRole("button", { name: "Show replay library" }).click();
  const readyReplay = page.locator(
    ".replay-list-item:has(.preload-state--ready) .replay-select",
  );
  await expect(readyReplay).toBeVisible({ timeout: 90_000 });
  const initialMetadata = await page
    .getByLabel("Replay details")
    .innerText();

  const switchedAt = Date.now();
  await readyReplay.click();
  await expect(page.getByLabel("Replay details")).not.toHaveText(
    initialMetadata,
    { timeout: 15_000 },
  );

  await expect(viewport.locator("canvas")).toHaveAttribute(
    "data-persistence-probe",
    "original",
  );
  expect(Date.now() - switchedAt).toBeLessThan(5_000);
});

test("captures the Auto, Fluid and Max visual profiles", async ({
  page,
}, testInfo) => {
  test.skip(!fixture, "Set RL_REPLAY_FIXTURE to capture visual profiles.");
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles(path.resolve(fixture!));
  await expect(page.locator(".three-viewport canvas")).toHaveCount(1, {
    timeout: 90_000,
  });

  for (const profile of ["auto", "fluid", "max"] as const) {
    await page.getByLabel("Render quality").selectOption(profile);
    await expect(page.locator(".three-viewport canvas")).toHaveCount(1, {
      timeout: 90_000,
    });
    await expect(page.locator(".three-viewport")).toHaveAttribute(
      "data-render-profile",
      "enhanced",
      { timeout: 90_000 },
    );
    await expect(page.locator(".three-viewport")).toHaveAttribute(
      "data-color-pipeline",
      "srgb-agx",
      { timeout: 30_000 },
    );
    await expect(page.locator(".three-viewport")).toHaveAttribute(
      "data-render-gpu-textures",
      /\d+/,
    );
    await expect(page.locator(".three-viewport")).toHaveAttribute(
      "data-render-gpu-geometries",
      /\d+/,
    );
    await page.screenshot({
      path: testInfo.outputPath(`visual-${profile}.png`),
      fullPage: true,
    });
  }
});
