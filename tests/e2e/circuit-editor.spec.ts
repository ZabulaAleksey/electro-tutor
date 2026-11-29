import { expect, test, type Page } from "@playwright/test";

const route = "/ru/interactive/circuit-editor/";
const editor = (page: Page) => page.locator("[data-circuit-editor]");
const board = (page: Page) => editor(page).locator("svg[data-circuit-board]");
const component = (page: Page) => board(page).locator("[data-component-id]");

test("places, moves, rotates, zooms and deletes a component in a blank workspace", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(route);
  await expect(page.getByRole("heading", { name: "Редактор схем" })).toBeVisible();
  await expect(editor(page)).toHaveAttribute("data-ready", "true");
  await page.getByRole("button", { name: "Резистор", exact: true }).click();
  await board(page).click({ position: { x: 160, y: 140 } });
  await expect(component(page)).toHaveCount(1);
  await expect(component(page)).toHaveAttribute("data-component-id", "R1");
  const initial = await component(page).getAttribute("transform");
  const box = await component(page).boundingBox();
  if (!box) throw Error("Missing component bounds");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 65, box.y + box.height / 2 + 40, { steps: 8 });
  await page.mouse.up();
  await expect(component(page)).not.toHaveAttribute("transform", initial!);
  await page.getByRole("button", { name: "Повернуть" }).click();
  await expect(component(page)).toHaveAttribute("data-rotation", "90");
  await page.getByRole("button", { name: "Увеличить" }).click();
  await expect(board(page)).toHaveAttribute("data-zoom", "1.25");
  await page.getByRole("button", { name: "Удалить" }).click();
  await expect(component(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test.describe("localized narrow touch workspace", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("places a capacitor with a tap without causing document overflow", async ({ page }) => {
    await page.goto("/uk/interactive/circuit-editor/");
    await expect(page.getByRole("heading", { name: "Редактор схем" })).toBeVisible();
    await expect(editor(page)).toHaveAttribute("data-ready", "true");
    await page.getByRole("button", { name: "Конденсатор", exact: true }).tap();
    await board(page).tap({ position: { x: 180, y: 140 } });
    await expect(component(page)).toHaveAttribute("data-component-id", "C1");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
});

test("connects named terminals and a junction without changing the net during rotation", async ({ page }) => {
  await page.goto(route);
  await expect(editor(page)).toHaveAttribute("data-ready", "true");
  const at = async (x: number, y: number) => {
    const bounds = await board(page).boundingBox();
    if (!bounds) throw Error("Missing workspace bounds");
    await board(page).click({ position: { x: bounds.width * x / 540, y: bounds.height * y / 360 } });
  };
  await page.getByRole("button", { name: "Резистор", exact: true }).click();
  await at(90, 120);
  await page.getByRole("button", { name: "Конденсатор", exact: true }).click();
  await at(450, 120);
  await page.getByRole("button", { name: "Узел", exact: true }).click();
  await at(270, 120);
  await editor(page).locator("[data-circuit-edit-points]").click();
  const pin = (id: string) => board(page).locator(`[data-circuit-point="${id}"]`);
  await pin("terminal:R1:b").click();
  await pin("junction:J1").click();
  await pin("junction:J1").click();
  await pin("terminal:C1:a").click();
  await expect(board(page).locator("polyline")).toHaveCount(2);
  const viewport = editor(page).locator("[data-circuit-nets]");
  const before = await viewport.getAttribute("data-circuit-nets");
  expect(JSON.parse(before!)).toContainEqual(["C1:a", "J1", "R1:b"]);
  await page.getByRole("button", { name: "Выбрать", exact: true }).click();
  await editor(page).getByLabel("Выбрать", { exact: true }).selectOption("R1");
  await page.getByRole("button", { name: "Повернуть" }).click();
  await expect(component(page).first()).toHaveAttribute("data-rotation", "90");
  await expect(viewport).toHaveAttribute("data-circuit-nets", before!);
  await expect(board(page).locator("polyline")).toHaveCount(2);
});

test("optimizes a real example and restores both geometry and topology after clearing", async ({ page }) => {
  await page.goto(route);
  await expect(editor(page)).toHaveAttribute("data-ready", "true");
  await page.getByRole("button", { name: "Пример RLC" }).click();
  const wires = board(page).locator("[data-circuit-wire]");
  await expect(wires).toHaveCount(4);
  const viewport = editor(page).locator("[data-circuit-nets]");
  const nets = await viewport.getAttribute("data-circuit-nets");
  await page.getByRole("button", { name: "Оптимизировать провода" }).click();
  await expect(viewport).toHaveAttribute("data-circuit-nets", nets!);
  const paths = await wires.evaluateAll(items => items.map(item => item.getAttribute("points")).sort());
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Очистить поле" }).click();
  await expect(wires).toHaveCount(0);
  await page.getByRole("button", { name: "Отменить", exact: true }).click();
  await expect(viewport).toHaveAttribute("data-circuit-nets", nets!);
  expect(await wires.evaluateAll(items => items.map(item => item.getAttribute("points")).sort())).toEqual(paths);
  await page.getByRole("button", { name: "Повторить", exact: true }).click();
  await expect(wires).toHaveCount(0);
});

test("inserts a diode into an RLC wire and changes a resistor value", async ({ page }) => {
  await page.goto(route);
  await expect(editor(page)).toHaveAttribute("data-ready", "true");
  await page.getByRole("button", { name: "Пример RLC" }).click();
  const viewport = editor(page).locator("[data-circuit-nets]");
  const original = await viewport.getAttribute("data-circuit-nets");
  await page.getByRole("button", { name: "Диод", exact: true }).click();
  const inputTerminal = board(page).locator('[data-circuit-point-terminal="L1:a"]');
  await inputTerminal.click();
  await inputTerminal.click();
  await expect(board(page).locator('[data-component-id="D1"]')).toBeVisible();
  const edited = await viewport.getAttribute("data-circuit-nets");
  expect(JSON.parse(edited!)).toContainEqual(["D1:b", "L1:a"]);
  await page.getByRole("button", { name: "Отменить", exact: true }).click();
  await expect(viewport).toHaveAttribute("data-circuit-nets", original!);
  await editor(page).getByLabel("Выбрать", { exact: true }).selectOption("R1");
  const input = page.getByRole("spinbutton", { name: "Номинал" });
  await input.fill("220");
  await input.press("Enter");
  await editor(page).getByLabel("Выбрать", { exact: true }).selectOption("L1");
  await editor(page).getByLabel("Выбрать", { exact: true }).selectOption("R1");
  await expect(input).toHaveValue("220");
});

test("saves across reload, exports JSON, and rejects malformed import atomically", async ({ page }, testInfo) => {
  await page.goto(route);
  await expect(editor(page)).toHaveAttribute("data-ready", "true");
  await page.getByRole("button", { name: "Пример RLC" }).click();
  const viewport = editor(page).locator("[data-circuit-nets]");
  const nets = await viewport.getAttribute("data-circuit-nets");
  await page.getByRole("button", { name: "Сохранить в браузере" }).click();
  await expect(page.getByRole("status")).toHaveText("Схема сохранена в браузере.");
  await page.reload();
  await expect(viewport).toHaveAttribute("data-circuit-nets", nets!);
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Экспорт JSON" }).click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toBe("circuit.json");
  const imported = editor(page).getByLabel("Импорт JSON");
  await imported.setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.getByRole("status")).toHaveText("Не удалось прочитать или сохранить схему.");
  await expect(viewport).toHaveAttribute("data-circuit-nets", nets!);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Очистить поле" }).click();
  await expect(component(page)).toHaveCount(0);
  const savedPath = testInfo.outputPath("circuit.json");
  await file.saveAs(savedPath);
  await imported.setInputFiles(savedPath);
  await expect(viewport).toHaveAttribute("data-circuit-nets", nets!);
});

test("exports a line diagram that the existing laboratory calculates", async ({ page }, testInfo) => {
  await page.goto(route);
  await expect(editor(page)).toHaveAttribute("data-ready", "true");
  await page.getByRole("button", { name: "Пример длинной линии" }).click();
  await expect(board(page).locator('[data-component-id="TL1"]')).toBeVisible();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Экспорт JSON" }).click();
  const file = await pending;
  await page.goto("/ru/interactive/transmission-line/");
  const lab = page.locator("[data-network-lab]");
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  const revision = await lab.getAttribute("data-model-revision");
  await page.getByRole("button", { name: "Ещё инструменты и справка" }).click();
  const savedPath = testInfo.outputPath("circuit.json");
  await file.saveAs(savedPath);
  await lab.locator('input[accept=".json,application/json"]').setInputFiles(savedPath);
  await expect(lab).not.toHaveAttribute("data-model-revision", revision!);
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  await expect(lab).toHaveAttribute("data-method", "exact-fronts");
  await expect(lab.locator("[data-line-section]")).toHaveCount(1);
});

test("keeps a fixed resistor in place during whole-diagram optimization", async ({ page }, info) => {
  await page.goto(route);
  await expect(editor(page)).toHaveAttribute("data-ready", "true");
  await page.getByRole("button", { name: "Пример RLC" }).click();
  await editor(page).getByLabel("Выбрать", { exact: true }).selectOption("R1");
  const resistor = board(page).locator('[data-component-id="R1"]');
  const initial = await resistor.getAttribute("transform");
  await page.getByRole("button", { name: "Зафиксировать положение" }).click();
  await page.getByRole("button", { name: "Оптимизировать схему", exact: true }).click();
  await expect(resistor).toHaveAttribute("transform", initial!);
  await expect(board(page).locator("polyline")).toHaveCount(4);
  await editor(page).screenshot({ path: info.outputPath("circuit-layout-desktop.png") });
});

test.describe("small touch viewport", () => {
  test.use({ viewport: { width: 320, height: 740 }, hasTouch: true, isMobile: true });
  test("places a transmission section with two taps and keeps controls within the viewport", async ({ page }, info) => {
    await page.goto(route);
    await expect(editor(page)).toHaveAttribute("data-ready", "true");
    await page.getByRole("button", { name: "Длинная линия", exact: true }).tap();
    await board(page).tap({ position: { x: 70, y: 90 } });
    await board(page).tap({ position: { x: 240, y: 90 } });
    await expect(board(page).locator('[data-component-id="TL1"]')).toBeVisible();
    await expect(page.getByRole("spinbutton", { name: "Длина, m" })).toHaveValue("500000");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await editor(page).screenshot({ path: info.outputPath("circuit-line-mobile.png") });
  });
});

test("undo and redo include settings and an imported document", async ({ page }) => {
  await page.goto(route);
  await expect(editor(page)).toHaveAttribute("data-ready", "true");
  const grid = page.getByLabel("Показать сетку");
  await grid.check();
  await page.getByRole("button", { name: "Отменить", exact: true }).click({ timeout: 2000 });
  await expect(grid).not.toBeChecked();
  await page.getByRole("button", { name: "Повторить", exact: true }).click();
  await expect(grid).toBeChecked();
  const payload = { schemaVersion: 1, topology: { components: [], junctions: [], wires: [] },
    geometry: { positions: {}, junctionPositions: {} }, metadata: { title: "Imported" },
    settings: { grid: 20, showGrid: false, zigzag: true } };
  await editor(page).getByLabel("Импорт JSON").setInputFiles({
    name: "settings.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(payload)),
  });
  await expect(grid).not.toBeChecked();
  await page.getByRole("button", { name: "Отменить", exact: true }).click();
  await expect(grid).toBeChecked();
  await expect(page.getByLabel("Шаг сетки")).toHaveValue("10");
  await page.getByRole("button", { name: "Повторить", exact: true }).click();
  await expect(page.getByLabel("Шаг сетки")).toHaveValue("20");
});

test("uses the integrated editor, shows live readings, and restores its calculated diagram", async ({ page }) => {
  await page.goto("/ru/interactive/transmission-line/");
  const lab = page.locator("[data-network-lab]");
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  const revision = await lab.getAttribute("data-model-revision");
  const panel = page.getByText("Универсальный редактор схем", { exact: true });
  await panel.click();
  await editor(page).getByRole("button", { name: "Пример длинной линии" }).click();
  await editor(page).getByRole("button", { name: "Рассчитать эту схему" }).click();
  await expect(lab).not.toHaveAttribute("data-model-revision", revision!);
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  const line = editor(page).locator('[data-circuit-reading="TL1"]');
  await expect(line).toContainText(/0\s+В/);
  const cursor = lab.getByRole("slider", { name: "Курсор времени", includeHidden: true });
  await cursor.evaluate((slider: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, "0.01");
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(line).toContainText("12");
  await editor(page).getByLabel("Выбрать", { exact: true }).selectOption("TL1");
  const length = editor(page).getByRole("spinbutton", { name: "Длина, m" });
  await length.fill("600000");
  await length.press("Enter");
  await expect(line).toHaveCount(0);
  await page.reload();
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  await panel.click();
  await expect(line).toBeVisible();
  await editor(page).getByLabel("Выбрать", { exact: true }).selectOption("TL1");
  await expect(length).toHaveValue("500000");
});

test.describe("mobile zoom gesture", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("pinches the canvas without placing an armed component", async ({ page }) => {
    await page.goto(route);
    await expect(editor(page)).toHaveAttribute("data-ready", "true");
    await page.getByRole("button", { name: "Резистор", exact: true }).tap();
    await board(page).scrollIntoViewIfNeeded();
    const box = (await board(page).boundingBox())!;
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const session = await page.context().newCDPSession(page);
    const point = (id: number, dx: number) => ({ id, x: center.x + dx, y: center.y });
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(1, -30), point(2, 30)] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(1, -55), point(2, 55)] });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(board(page)).not.toHaveAttribute("data-zoom", "1");
    await expect(component(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Отменить", exact: true })).toBeDisabled();
  });
});

test("browser layout keeps the netlist and completes on a narrow viewport", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(route);
  await expect(editor(page)).toHaveAttribute("data-ready", "true");
  await page.getByRole("button", { name: "Пример RLC" }).click();
  const viewport = editor(page).locator("[data-circuit-nets]");
  const nets = await viewport.getAttribute("data-circuit-nets");
  const optimize = page.getByRole("button", { name: "Оптимизировать схему", exact: true });
  const elapsedMs = await optimize.evaluate(button => {
    const now = performance.now();
    (button as HTMLButtonElement).click();
    return performance.now() - now;
  });
  await info.attach("browser-layout-ms", { body: String(elapsedMs), contentType: "text/plain" });
  expect(elapsedMs).toBeLessThan(500);
  await expect(viewport).toHaveAttribute("data-circuit-nets", nets!);
  await expect(board(page).locator("[data-circuit-wire]")).toHaveCount(4);
});

test("does not replace a running model when the embedded circuit has no line", async ({ page }) => {
  await page.goto("/ru/interactive/transmission-line/");
  const lab = page.locator("[data-network-lab]");
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  const revision = await lab.getAttribute("data-model-revision");
  await page.getByText("Универсальный редактор схем", { exact: true }).click();
  await editor(page).getByRole("button", { name: "Пример RLC" }).click();
  await editor(page).getByRole("button", { name: "Рассчитать эту схему" }).click();
  await expect(lab.getByRole("alert")).toHaveText("Схема ещё не готова к расчёту.");
  await expect(lab).toHaveAttribute("data-model-revision", revision!);
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
});

test("calculates an edited resistance event through the integrated Worker", async ({ page }) => {
  await page.goto("/ru/interactive/transmission-line/");
  const lab = page.locator("[data-network-lab]");
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  const revision = await lab.getAttribute("data-model-revision");
  await page.getByText("Универсальный редактор схем", { exact: true }).click();
  await editor(page).getByRole("button", { name: "Пример длинной линии" }).click();
  await editor(page).getByLabel("Выбрать", { exact: true }).selectOption("R1");
  for (const [name, value] of [["tᵣ, s", "0.01"], ["R₂, Ω", "100"]]) {
    const input = editor(page).getByRole("spinbutton", { name });
    await input.fill(value);
    await input.press("Enter");
  }
  await editor(page).getByRole("button", { name: "Рассчитать эту схему" }).click();
  await expect(lab).not.toHaveAttribute("data-model-revision", revision!);
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  const reading = editor(page).locator('[data-circuit-reading="R1"]');
  const cursor = lab.getByRole("slider", { name: "Курсор времени", includeHidden: true });
  const seek = (time: string) => cursor.evaluate((slider: HTMLInputElement, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, value);
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  }, time);
  await seek("0.005");
  await expect(reading).toContainText(/12\s+В/);
  await seek("0.011");
  await expect(reading).toContainText(/16\s+В/);
});

test("shows per-device measurements for a reactive parallel load from the Worker", async ({ page }, testInfo) => {
  await page.goto(route);
  await expect(editor(page)).toHaveAttribute("data-ready", "true");
  await editor(page).getByRole("button", { name: "Пример длинной линии" }).click();
  const pending = page.waitForEvent("download");
  await editor(page).getByRole("button", { name: "Экспорт JSON" }).click();
  const download = await pending;
  const fs = await import("node:fs/promises");
  const savedPath = testInfo.outputPath("circuit.json");
  await download.saveAs(savedPath);
  const document = JSON.parse(await fs.readFile(savedPath, "utf8"));
  document.topology.components.push({ id: "C1", kind: "c", terminals: ["C1:a", "C1:b"], parameters: { farad: 0.0001 } });
  document.topology.junctions.push("J1", "J2");
  document.topology.wires = [
    document.topology.wires[0], { id: "W2", from: "TL1:b", to: "J1" }, { id: "W3", from: "R1:b", to: "J2" },
    { id: "W4", from: "J1", to: "R1:a" }, { id: "W5", from: "J1", to: "C1:a" },
    { id: "W6", from: "C1:b", to: "J2" }, { id: "W7", from: "J2", to: "V1:b" },
  ];
  document.geometry.junctionPositions = { J1: { x: 350, y: 140 }, J2: { x: 170, y: 220 } };
  document.geometry.positions.C1 = { x: 410, y: 250, rotation: 0 };
  await page.goto("/ru/interactive/transmission-line/");
  const lab = page.locator("[data-network-lab]");
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  await page.getByText("Универсальный редактор схем", { exact: true }).click();
  await editor(page).getByLabel("Импорт JSON").setInputFiles({
    name: "reactive.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(document)),
  });
  await expect(component(page)).toHaveCount(4);
  await editor(page).getByRole("button", { name: "Рассчитать эту схему" }).click();
  await expect(lab).toHaveAttribute("data-method", "characteristics-trapezoid");
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  await expect(editor(page).locator('[data-circuit-reading="C1"]')).toContainText(/0\s+В/);
  await expect(editor(page).locator('[data-circuit-reading="R1"]')).toContainText(/0\s+В/);
  const cursor = lab.getByRole("slider", { name: "Курсор времени", includeHidden: true });
  await cursor.evaluate((slider: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, "0.01");
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const voltage = async (id: string) => (await editor(page).locator('[data-circuit-reading="' + id + '"]').textContent())?.trim().split(" · ")[0];
  await expect.poll(async () => Number((await voltage("C1"))?.split(/\s+/)[0].replace(",", "."))).toBeGreaterThan(0);
  expect(await voltage("C1")).toBe(await voltage("R1"));
});

test("optimizes larger transient wiring through the Worker without moving components or changing the netlist", async ({ page }) => {
  await page.goto("/ru/interactive/transmission-line/");
  const lab = page.locator("[data-network-lab]");
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  const sections = Array.from({ length: 6 }, (_, index) => ({
    id: "TL" + (index + 1), lengthM: 100_000, impedanceOhm: 50, velocityMS: 200_000_000,
  }));
  await page.locator('input[accept=".json,application/json"]').setInputFiles({
    name: "six-sections.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({
      schema: "electrotutor-line-v2", model: {
        sections, source: { voltageV: 100, resistanceOhm: 50, node: 0, onS: 0 },
        load: { id: "load", kind: "r", value: 50 }, shunts: [], events: [], durationS: .02,
      },
    })),
  });
  const circuit = editor(page);
  await expect(circuit.locator("[data-line-section]")).toHaveCount(6);
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  const netlist = circuit.locator("[data-circuit-nets]");
  const before = await netlist.getAttribute("data-circuit-nets");
  const revision = await lab.getAttribute("data-model-revision");
  const positions = () => circuit.locator("[data-component-id]").evaluateAll(parts => parts.map(part => part.getAttribute("transform")));
  const beforePositions = await positions();
  const worker = page.waitForEvent("worker", { predicate: item => /routing.worker/.test(item.url()) });
  const optimize = circuit.getByRole("button", { name: "Оптимизировать провода", exact: true });
  await optimize.click();
  await worker;
  await expect(optimize).toBeEnabled();
  await expect(netlist).toHaveAttribute("data-circuit-nets", before!);
  expect(await positions()).toEqual(beforePositions);
  await expect(lab).toHaveAttribute("data-model-revision", revision!);
});

test("REG01 points splice a selected RLC terminal atomically in the standalone editor", async ({ page }) => {
  await page.goto(route);
  await expect(editor(page)).toHaveAttribute("data-ready", "true");
  await editor(page).getByRole("button", { name: "Пример RLC" }).click();
  const nets = editor(page).locator("[data-circuit-nets]");
  const before = (await nets.getAttribute("data-circuit-nets"))!;
  expect(JSON.parse(before)).toContainEqual(["L1:a", "R1:b"]);
  await editor(page).locator('[data-circuit-tool="c"]').click();
  const point = board(page).locator('[data-circuit-point-terminal="L1:a"]');
  await expect(point).toBeVisible();
  await point.click();
  await expect(nets).toHaveAttribute("data-circuit-nets", before);
  await expect(point).toHaveAttribute("aria-pressed", "true");
  await point.press("Enter");
  const after = JSON.parse((await nets.getAttribute("data-circuit-nets"))!);
  expect(after).toContainEqual(["C2:a", "R1:b"]);
  expect(after).toContainEqual(["C2:b", "L1:a"]);
  for (const original of JSON.parse(before) as string[][]) {
    if (!original.includes("L1:a")) expect(after).toContainEqual(original);
  }
  await editor(page).getByRole("button", { name: "Отменить", exact: true }).click();
  await expect(nets).toHaveAttribute("data-circuit-nets", before);
});

test("REG01 points connect a parallel reactive load and calculate it in the embedded Worker", async ({ page }) => {
  await page.goto("/ru/interactive/transmission-line/");
  const lab = page.locator("[data-network-lab]");
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  const revision = await lab.getAttribute("data-model-revision");
  await page.getByText("Универсальный редактор схем", { exact: true }).click();
  await editor(page).getByRole("button", { name: "Пример длинной линии" }).click();
  await editor(page).locator('[data-circuit-tool="c"]').click();
  const a = board(page).locator('[data-circuit-point-terminal="R1:a"]');
  const b = board(page).locator('[data-circuit-point-terminal="R1:b"]');
  await expect(a).toBeVisible();
  await a.click();
  await b.click();
  const graph = JSON.parse((await editor(page).locator("[data-circuit-nets]").getAttribute("data-circuit-nets"))!) as string[][];
  expect(graph.some(net => net.includes("R1:a") && net.includes("C1:a"))).toBe(true);
  expect(graph.some(net => net.includes("R1:b") && net.includes("C1:b"))).toBe(true);
  await editor(page).getByRole("button", { name: "Рассчитать эту схему", exact: true }).click();
  await expect(lab).not.toHaveAttribute("data-model-revision", revision!);
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  await expect(lab).toHaveAttribute("data-method", "characteristics-trapezoid");
  await expect(editor(page).locator('[data-circuit-reading="C1"]')).toBeVisible();
});

test("REG01 mounts a graph-only series edit in the archived line and retains its V5 graph", async ({ page }, info) => {
  await page.goto("/ru/interactive/transmission-line/");
  const lab = page.locator("[data-network-lab]");
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  const canvas = lab.locator("[data-network-canvas]");
  const nets = lab.locator('[data-circuit-editor]:has([data-network-canvas]) [data-circuit-nets]');
  const before = (await nets.getAttribute("data-circuit-nets"))!;
  const inputNet = (JSON.parse(before) as string[][]).find(net => net.includes("TL1:a"));
  expect(inputNet?.length).toBeGreaterThan(1);
  const componentIds = await canvas.locator("[data-component-id]").evaluateAll(nodes => nodes.map(node => node.getAttribute("data-component-id")));
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("electrotutor-line-draft-v5") ?? "{}") as {
    pointMounted?: boolean; circuit?: string;
  });
  const revision = await lab.getAttribute("data-model-revision");
  await lab.locator('[data-circuit-tool="r"]:visible').click();
  const input = canvas.locator('[data-circuit-point-terminal="TL1:a"]');
  await input.click();
  await expect(nets).toHaveAttribute("data-circuit-nets", before);
  await input.click();
  await expect.poll(async () => (await stored()).pointMounted).toBe(true);
  await expect(lab).not.toHaveAttribute("data-model-revision", revision!);
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  const after = (await nets.getAttribute("data-circuit-nets"))!;
  const series = await canvas.locator('[data-component-id]').evaluateAll((nodes, existing) => nodes
    .map(node => node.getAttribute("data-component-id")).find(id => !existing.includes(id)), componentIds);
  expect(series).toBeTruthy();
  const joined = JSON.parse(after) as string[][];
  expect(joined).toContainEqual([`${series}:b`, "TL1:a"].sort());
  expect(joined).toContainEqual([...inputNet!.filter(id => id !== "TL1:a"), `${series}:a`].sort());

  await lab.getByRole("button", { name: "Отменить изменение", exact: true }).click();
  await expect(nets).toHaveAttribute("data-circuit-nets", before);
  await expect.poll(async () => (await stored()).pointMounted).toBeFalsy();
  await lab.getByRole("button", { name: "Повторить изменение", exact: true }).click();
  await expect(nets).toHaveAttribute("data-circuit-nets", after);
  await expect.poll(async () => (await stored()).pointMounted).toBe(true);
  const circuit = (await stored()).circuit;
  expect(circuit).toBeTruthy();
  await page.reload();
  await expect(lab).toHaveAttribute("data-calculation-ready", "true");
  await expect(nets).toHaveAttribute("data-circuit-nets", after);
  expect(await stored()).toMatchObject({ pointMounted: true, circuit });

  await lab.getByRole("button", { name: "Ещё инструменты и справка", exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent("download"),
    lab.getByRole("button", { name: "Сохранить схему", exact: true }).click()]);
  const downloadedPath = info.outputPath("mounted-graph-v5.json");
  await download.saveAs(downloadedPath);
  const { readFile } = await import("node:fs/promises");
  expect(JSON.parse(await readFile(downloadedPath, "utf8"))).toMatchObject({
    schema: "electrotutor-line-v5", pointMounted: true, circuit,
  });

  await test.step("keeps real sketch insertion and markup editable after mounting", async () => {
    await lab.getByRole("button", { name: "Ещё инструменты и справка", exact: true }).click();
    const draw = lab.getByRole("button", { name: "Рисовать схему", exact: true });
    const kind = lab.getByLabel("Распознанный элемент", { exact: true });
    const insert = lab.getByRole("button", { name: "Вставить", exact: true });
    const originalMarks = lab.locator("[data-line-ink-archive] polyline");
    const transform = async (points: number[][]) => {
      await canvas.scrollIntoViewIfNeeded();
      await canvas.evaluate(svg => window.scrollBy({ top: svg.getBoundingClientRect().top - 130, behavior: "instant" }));
      return canvas.locator(".network-schematic-drawing").evaluate((group, boardPoints) => {
        const matrix = (group as SVGGElement).getScreenCTM()!;
        return boardPoints.map(([x, y]) => {
          const point = new DOMPoint(x, y).matrixTransform(matrix);
          return { x: point.x, y: point.y };
        });
      }, points);
    };
    async function stroke(points: number[][]) {
      const [start, ...rest] = await transform(points);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      for (const point of rest) await page.mouse.move(point.x, point.y, { steps: 5 });
      await page.mouse.up();
    }

    const mountedRevision = await lab.getAttribute("data-model-revision");
    await draw.click();
    await stroke([[409, 249], [419, 239], [429, 259], [439, 239], [449, 259], [459, 239], [469, 259], [479, 249]]);
    await kind.selectOption("r");
    await insert.click();
    const sketched = canvas.locator('[data-detached="r"]');
    await expect(sketched).toBeVisible();
    await expect(lab).toHaveAttribute("data-model-revision", mountedRevision!);
    await lab.locator("[data-line-ink-archive-toggle]").check();
    await expect(originalMarks).toHaveCount(1);

    await draw.click();
    await stroke([[482, 300], [508, 304], [534, 304], [562, 300]]);
    await kind.selectOption("markup");
    await insert.click();
    await expect(originalMarks).toHaveCount(2);
    await lab.getByRole("button", { name: "Удалить штрих 2", exact: true }).click();
    await expect(originalMarks).toHaveCount(1);
    await expect(sketched).toBeVisible();
    await lab.getByRole("button", { name: "Отменить изменение", exact: true }).click();
    await expect(originalMarks).toHaveCount(2);
    await expect(sketched).toBeVisible();
    await expect(lab).toHaveAttribute("data-model-revision", mountedRevision!);
  });
});
