import { expect, test } from "@playwright/test";
import path from "node:path";

test("shows the local-first replay landing experience", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "REPLAY//CAST" })).toBeVisible();
  await expect(page.getByText("VOLVÉ A VER")).toBeVisible();
  await expect(page.getByText("Ningún archivo sale de tu equipo")).toBeVisible();
  await expect(page.getByRole("button", { name: "Abrir replay" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Auto/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("persists advanced render settings", async ({ page }, testInfo) => {
  await page.goto("/");
  await page.getByRole("button", { name: "AJUSTES" }).click();
  await page.getByLabel("DPR MÁXIMO 1.00").fill("0.7");
  await page.getByLabel("SOMBRAS").selectOption("off");
  await page.getByLabel("ESTELAS BOOST").uncheck();
  await page.screenshot({ path: testInfo.outputPath("advanced-render.png") });
  await page.reload();
  await page.getByRole("button", { name: "AJUSTES" }).click();
  await expect(page.getByLabel(/DPR MÁXIMO/)).toHaveValue("0.7");
  await expect(page.getByLabel("SOMBRAS")).toHaveValue("off");
  await expect(page.getByLabel("ESTELAS BOOST")).not.toBeChecked();
});

test("persists the selected render quality", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Máxima/ }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: /Máxima/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("persists the extreme render quality", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Extremo/ }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: /Extremo/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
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
  await expect(page.getByText("VOLVÉ A VER")).toBeVisible();
});

const fixture = process.env.RL_REPLAY_FIXTURE;
const secondFixture = process.env.RL_REPLAY_FIXTURE_2;

test("loads and controls a real replay", async ({ page }, testInfo) => {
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
    "ktx2",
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
  const wakeHud = () =>
    page.locator(".viewer-stage").evaluate((stage) => {
      stage.classList.remove("is-hud-idle");
    });
  await expect(page.getByText("MATCH CLOCK")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reproducir" })).toBeVisible();
  await expect(page.getByLabel("Datos de la repetición")).toBeVisible();
  await expect(page.getByLabel("Diagnóstico de render")).toBeHidden();
  await page.getByRole("button", { name: "Abrir panel de render" }).click();
  await expect(page.getByLabel("Diagnóstico de render")).toBeVisible();
  expect(
    await page
      .getByLabel("Diagnóstico de render")
      .evaluate((node) => node.getBoundingClientRect().height),
  ).toBeGreaterThan(100);
  await page.getByRole("button", { name: "Ocultar sidebar de render" }).click();
  await expect(page.getByLabel("Diagnóstico de render")).toBeHidden();
  const initialViewportWidth = await page
    .locator(".three-viewport")
    .evaluate((node) => node.getBoundingClientRect().width);
  await page.keyboard.press("Escape");
  await expect(page.locator(".app-shell")).toHaveClass(
    /is-library-collapsed/,
  );
  await expect(
    page.locator("#replay-library"),
  ).toHaveAttribute("aria-hidden", "true");
  await expect(
    page.getByRole("button", {
      name: "Mostrar biblioteca de repeticiones",
    }),
  ).toBeVisible();
  expect(
    await page
      .locator(".three-viewport")
      .evaluate((node) => node.getBoundingClientRect().width),
  ).toBeGreaterThan(initialViewportWidth + 200);
  await page.screenshot({
    path: testInfo.outputPath("sidebar-collapsed.png"),
  });
  await page.keyboard.press("Escape");
  await expect(page.locator(".app-shell")).not.toHaveClass(
    /is-library-collapsed/,
  );
  await expect(
    page.locator("#replay-library"),
  ).toHaveAttribute("aria-hidden", "false");
  await expect(page.getByLabel("Análisis de la repetición")).not.toBeVisible();
  await page.getByRole("button", { name: "Abrir panel de análisis" }).click();
  await expect(page.getByLabel("Análisis de la repetición")).toBeVisible();
  await page.getByRole("button", { name: "Abrir panel de render" }).click();
  await expect(page.getByLabel("Análisis de la repetición")).toBeHidden();
  await expect(page.getByLabel("Diagnóstico de render")).toBeVisible();
  await page.getByRole("button", { name: "Abrir panel de análisis" }).click();
  await expect(page.getByLabel("Diagnóstico de render")).toBeHidden();
  await expect(page.getByLabel("Análisis de la repetición")).toBeVisible();
  await expect(page.getByRole("button", { name: "Estadísticas" })).toBeVisible();
  await page.getByRole("button", { name: "Mapa" }).click();
  await expect(
    page.getByLabel("Mapa táctico 2D sincronizado"),
  ).toBeVisible();
  await expect(page.getByText(/JUGADAS · \d+/)).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("tactical-map.png"),
  });
  await page.getByRole("button", { name: "Timeline" }).click();
  await expect(page.getByText(/JUGADAS COMPLETAS/)).toBeVisible();
  await expect(page.getByLabel("Posesión a lo largo del partido")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("tactical-timeline.png"),
  });
  await page.getByRole("button", { name: "Informe" }).click();
  await expect(page.getByText(/INFORME POSTPARTIDO/)).toBeVisible();
  await expect(page.getByLabel(/Heatmap postpartido/)).toBeVisible();
  await expect(page.getByText("INFORME POR JUGADOR")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("post-match-report.png"),
  });
  await page.getByRole("button", { name: "Revisión" }).click();
  await expect(page.getByText("CONTACTOS DEL ARCHIVO")).toBeVisible();
  await expect(page.getByText("ROLES ROTACIONALES")).toBeVisible();
  expect(
    Number(
      await page.locator(".contact-truth > div").first().locator("strong").innerText(),
    ),
  ).toBeGreaterThan(0);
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
  await expect(page.getByLabel("Revisión guiada activa")).toBeVisible();
  await expect(page.getByText("REVISIÓN COMPLETA")).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole("button", { name: "Reproducir" })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("guided-review.png"),
  });
  await page.getByRole("button", { name: "DETENER" }).click();
  await expect(page.getByLabel("Revisión guiada activa")).toBeHidden();
  await page.getByRole("button", { name: "Trazas" }).click();
  await page.getByRole("button", { name: "MOSTRAR EN ESTADIO" }).click();
  await expect(page.getByRole("button", { name: /CAPA VISIBLE/ })).toBeVisible();
  await page.getByRole("button", { name: "A/B" }).click();
  await expect(page.getByText("JUGADA A")).toBeVisible();
  await expect(page.getByText("JUGADA B")).toBeVisible();
  await page.getByRole("button", { name: "Cerrar panel de análisis" }).click();
  await expect(page.getByLabel("Análisis de la repetición")).not.toBeVisible();
  await page.getByRole("button", { name: "Director automático" }).click();
  await expect(
    page.getByRole("button", { name: "Director automático" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Director automático activo")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("automatic-director.png"),
  });
  await page.getByLabel("Modo de cámara").selectOption("orbit");
  await expect(
    page.getByRole("button", { name: "Director automático" }),
  ).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByLabel("Director automático activo")).toBeHidden();
  await page.getByRole("button", { name: "Abrir panel de análisis" }).click();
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
  await expect(page.getByLabel("Diagnóstico de render")).toContainText("BIN");
  await page.getByRole("button", { name: "AJUSTES" }).click();
  await page.getByLabel(/DPR MÁXIMO/).fill("0.65");
  await page.getByLabel("NAMETAGS").uncheck();
  await page.getByLabel("ESTELAS BOOST").uncheck();
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-name-tags",
    "off",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-boost-trails",
    "off",
  );
  await page.getByRole("button", { name: "RESTABLECER" }).click();
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-name-tags",
    "on",
  );
  await page.getByRole("button", { name: "Cerrar ajustes" }).click();
  await wakeHud();
  await page.getByRole("button", { name: "Reproducir" }).click();
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-fps",
    /\d+/,
    { timeout: 5_000 },
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-car-texture-mode",
    "ktx2-shared",
    { timeout: 15_000 },
  );
  expect(
    Number(
      await page
        .locator(".three-viewport")
        .getAttribute("data-car-compressed-textures"),
    ),
  ).toBeGreaterThan(0);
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
  await expect(page.getByLabel("Diagnóstico de render")).toContainText(
    "PERFIL LISTO",
  );
  await expect(page.getByLabel("Diagnóstico de render")).toContainText(
    "SHADERS CACHÉ LISTA",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-lod",
    /high|medium|low/,
  );
  await wakeHud();
  await page.getByRole("button", { name: "Pausar" }).click();

  await page.getByRole("button", { name: /Extremo/ }).click();
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-quality",
    "extreme",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-lod",
    "extreme",
  );
  await page.getByRole("button", { name: /Fluida/ }).click();
  await page.getByRole("button", { name: /Máxima/ }).click();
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
    "data-render-boost-culling",
    "adaptive",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-material-lod",
    "high",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-render-boost-trails",
    "culled-instanced",
  );
  await expect(page.getByLabel("Diagnóstico de render")).toContainText("/ 30");
  expect(
    Number(await page.locator(".three-viewport").getAttribute("data-render-scale")),
  ).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: /Fluida/ }).click();

  await wakeHud();
  await page.getByRole("button", { name: "Reproducir" }).click();
  await expect(page.getByRole("button", { name: "Pausar" })).toBeVisible();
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
  await page.getByRole("button", { name: "Pausar" }).click();

  await page.keyboard.press("c");
  await expect(page.locator(".app-shell")).toHaveClass(/is-cinema-mode/);
  await expect(page.locator(".scoreboard")).toBeVisible();
  await expect(page.locator(".playback-console")).toBeHidden();
  await page.keyboard.press("c");
  await expect(page.locator(".app-shell")).not.toHaveClass(/is-cinema-mode/);

  await page.getByRole("button", { name: "Eventos" }).click();
  await expect(page.getByLabel("Filtrar eventos")).toBeVisible();
  await expect(
    page.locator(".event-feed__item").first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Estadísticas" }).click();

  await page.getByLabel("Modo de cámara").selectOption("ballOrbit");
  await expect(page.getByText("BALLORBIT")).toBeVisible();
  await expect(page.locator(".followed-boost-hud")).toBeHidden();
  await page.getByLabel("Jugador seguido").selectOption({ index: 1 });
  await expect(page.getByText("FOLLOW")).toBeVisible();
  await expect(page.locator(".camera-readout")).toHaveAttribute(
    "data-camera-preset",
    "recorded",
  );
  await expect(page.locator(".camera-readout")).toContainText(
    /RECORDED · FOV \d+/,
  );
  await expect(page.locator(".followed-boost-hud:not([hidden])")).toBeVisible();
  await expect(page.locator(".followed-boost-hud")).toContainText("BOOST");
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-recorded-camera-input",
    "active",
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-recorded-camera-yaw",
    /-?\d+\.\d{3}/,
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-recorded-camera-pitch",
    /-?\d+\.\d{3}/,
  );
  await expect(page.locator(".three-viewport")).toHaveAttribute(
    "data-flick-camera-guard",
    /ready|correcting/,
  );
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

  const readyReplay = page.locator(
    ".replay-list-item:has(.preload-state--ready) .replay-select",
  );
  await expect(readyReplay).toBeVisible({ timeout: 90_000 });
  const initialMetadata = await page
    .getByLabel("Datos de la repetición")
    .innerText();

  const switchedAt = Date.now();
  await readyReplay.click();
  await expect(page.getByLabel("Datos de la repetición")).not.toHaveText(
    initialMetadata,
    { timeout: 15_000 },
  );

  await expect(viewport.locator("canvas")).toHaveAttribute(
    "data-persistence-probe",
    "original",
  );
  expect(Date.now() - switchedAt).toBeLessThan(5_000);
});
