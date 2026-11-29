import { expect, test } from "@playwright/test";

test("an explicitly chosen point survives hover, cancels without editing, and routes a branch orthogonally", async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 1050 });
  await page.goto("/ru/interactive/circuit-editor/");
  const editor = page.locator("[data-circuit-editor]").first();
  await expect(editor).toHaveAttribute("data-ready", "true");
  await editor.getByRole("button", { name: "Пример RLC", exact: true }).click();
  const board = editor.locator("[data-circuit-board]").first();
  const palette = editor.locator('[data-circuit-tool="c"]');
  const a = board.locator('[data-circuit-point-terminal="L1:a"]');
  const b = board.locator('[data-circuit-point-terminal="L1:b"]');
  const nets = editor.locator("[data-circuit-nets]");
  const before = (await nets.getAttribute("data-circuit-nets"))!;
  const wires = board.locator("[data-circuit-wire]");
  const originalWires = await wires.evaluateAll(items => items.map(item => item.getAttribute("data-circuit-wire")));
  await palette.click();
  await a.hover();
  await expect(a).not.toHaveAttribute("aria-pressed", "true");
  await a.click();
  await board.hover({ position: { x: 15, y: 15 } });
  await expect(a).toHaveAttribute("aria-pressed", "true");
  await expect(b).toHaveAttribute("data-circuit-point-available", "true");
  await expect(nets).toHaveAttribute("data-circuit-nets", before);
  await board.screenshot({ path: info.outputPath("point-selection-desktop.png") });
  await page.keyboard.press("Escape");
  await expect(board.locator('[data-circuit-point][aria-pressed="true"]')).toHaveCount(0);
  await expect(nets).toHaveAttribute("data-circuit-nets", before);
  await expect(board.locator("[data-component-id]")).toHaveCount(4);

  if (await palette.getAttribute("aria-pressed") !== "true") await palette.click();
  await a.click();
  await b.click();
  const paths = await wires.evaluateAll((items, original) => items.filter(item => !original.includes(item.getAttribute("data-circuit-wire")))
    .map(item => item.getAttribute("points")!), originalWires);
  expect(paths).toHaveLength(2);
  for (const path of paths) {
    const points = path.split(" ").map(point => point.split(",").map(Number));
    for (let i = 1; i < points.length; i++) expect(points[i][0] === points[i - 1][0] || points[i][1] === points[i - 1][1]).toBe(true);
  }
});

test.describe("point selection on a Ukrainian phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("shows distinct eligible terminals and keeps the workspace within the viewport", async ({ page }, info) => {
    await page.goto("/uk/interactive/circuit-editor/");
    const editor = page.locator("[data-circuit-editor]").first();
    await expect(editor).toHaveAttribute("data-ready", "true");
    await editor.getByRole("button", { name: "Приклад RLC", exact: true }).tap();
    await editor.locator('[data-circuit-tool="c"]').tap();
    const board = editor.locator("[data-circuit-board]").first();
    const a = board.locator('[data-circuit-point-terminal="L1:a"]');
    const b = board.locator('[data-circuit-point-terminal="L1:b"]');
    await a.tap();
    await expect(a).toHaveAttribute("aria-pressed", "true");
    await expect(b).toHaveAttribute("data-circuit-point-available", "true");
    expect(await a.getAttribute("data-circuit-point")).not.toBe(await b.getAttribute("data-circuit-point"));
    await board.screenshot({ path: info.outputPath("point-selection-phone.png") });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
});
