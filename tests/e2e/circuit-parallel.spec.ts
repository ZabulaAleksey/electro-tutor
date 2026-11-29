import { expect, test, type Page } from "@playwright/test";

function serialDocument() {
  return JSON.stringify({ schemaVersion: 2, topology: { junctions: [], components: [
    { id: "R1", kind: "r", terminals: ["R1:a", "R1:b"], parameters: { ohm: 100, changeAtS: 0, nextOhm: 100 } },
    { id: "L1", kind: "l", terminals: ["L1:a", "L1:b"], parameters: { henry: .01, initial: 0 } },
    { id: "C1", kind: "c", terminals: ["C1:a", "C1:b"], parameters: { farad: .0001, initial: 0 } },
  ], wires: [{ id: "w1", from: "R1:b", to: "L1:a" }, { id: "w2", from: "L1:b", to: "C1:a" }] },
    geometry: { positions: { R1: { x: 120, y: 150, rotation: 0 }, L1: { x: 280, y: 150, rotation: 0 }, C1: { x: 440, y: 150, rotation: 0 } }, junctionPositions: {}, board: { width: 600, height: 360 } },
    metadata: { title: "Serial RLC" }, settings: { grid: 10, showGrid: false, zigzag: false, snap: true } });
}
const editor = (page: Page) => page.locator("[data-circuit-editor]").first();
const board = (page: Page) => editor(page).locator("[data-circuit-board]").first();
async function open(page: Page, lang = "ru") {
  await page.goto(`/${lang}/interactive/circuit-editor/`);
  await expect(editor(page)).toHaveAttribute("data-ready", "true");
  await editor(page).locator('input[type="file"]').setInputFiles({ name: "serial.json", mimeType: "application/json", buffer: Buffer.from(serialDocument()) });
  await expect(board(page).locator("[data-component-id]")).toHaveCount(3);
}
async function readNets(page: Page): Promise<string[][]> {
  return JSON.parse((await editor(page).locator("[data-circuit-nets]").first().getAttribute("data-circuit-nets"))!);
}
const terminal = (page: Page, id: string) => board(page).locator(`[data-circuit-point-terminal="${id}"]`);

for (const [label, a, b] of [
  ["R", "R1:a", "L1:a"], ["L", "L1:a", "C1:a"],
  ["R-L", "R1:a", "C1:a"], ["whole R-L-C", "R1:a", "C1:b"],
] as const) test(`parallel section ${label} previews, commits atomically and survives JSON reload`, async ({ page }) => {
  await open(page);
  const before = await readNets(page);
  await editor(page).locator('[data-circuit-tool="r"]').click();
  await terminal(page, a).click();
  await expect(terminal(page, a)).toHaveAttribute("aria-pressed", "true");
  await expect(terminal(page, b)).toHaveAttribute("data-circuit-point-available", "true");
  await expect(board(page).locator("[data-component-id]")).toHaveCount(3);
  expect(await readNets(page)).toEqual(before);
  await terminal(page, b).click();
  await expect(board(page).locator("[data-component-id]")).toHaveCount(label === "R" ? 3 : 4);
  const after = await readNets(page);
  if (label === "R") {
    expect(after).toEqual(before);
    await editor(page).getByLabel("Выбрать", { exact: true }).selectOption("R1");
    await expect(editor(page).getByRole("spinbutton", { name: "Номинал" })).toHaveValue("50");
  } else {
    expect(after.find(net => net.includes(a))).toContain("R2:a");
    expect(after.find(net => net.includes(b))).toContain("R2:b");
    for (const net of before) expect(after.some(candidate => net.every(id => candidate.includes(id)))).toBe(true);
  }
  const resistance = async (expected: string) => {
    if (label !== "R") return;
    await editor(page).getByLabel("Выбрать", { exact: true }).selectOption("R1");
    await expect(editor(page).getByRole("spinbutton", { name: "Номинал" })).toHaveValue(expected);
  };
  await editor(page).getByRole("button", { name: "Отменить", exact: true }).click();
  expect(await readNets(page)).toEqual(before);
  await expect(board(page).locator("[data-component-id]")).toHaveCount(3);
  await resistance("100");
  await editor(page).getByRole("button", { name: "Повторить", exact: true }).click();
  expect(await readNets(page)).toEqual(after);
  await resistance("50");
  const downloadPromise = page.waitForEvent("download");
  await editor(page).getByRole("button", { name: "Экспорт JSON", exact: true }).click();
  const file = await downloadPromise;
  const filePath = await file.path();
  expect(filePath).toBeTruthy();
  await editor(page).locator('input[type="file"]').setInputFiles(filePath!);
  expect(await readNets(page)).toEqual(after);
  await resistance("50");
});

test("cancel preserves the source and two endpoints need no ambiguous region choice", async ({ page }) => {
  await open(page);
  const before = await readNets(page);
  await editor(page).locator('[data-circuit-tool="r"]').click();
  await terminal(page, "R1:a").click();
  await expect(terminal(page, "R1:a")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(board(page).locator('[data-circuit-point][aria-pressed="true"]')).toHaveCount(0);
  expect(await readNets(page)).toEqual(before);
  await expect(board(page).locator("[data-component-id]")).toHaveCount(3);

  const resistor = editor(page).locator('[data-circuit-tool="r"]');
  if (await resistor.getAttribute("aria-pressed") !== "true") await resistor.click();
  await terminal(page, "R1:a").click();
  await terminal(page, "C1:b").click();
  await expect(board(page).locator('[data-component-id="R2"]')).toBeVisible();

  await editor(page).locator('[data-circuit-tool="c"]').click();
  await terminal(page, "R1:a").click();
  await terminal(page, "C1:b").click();
  await expect(editor(page).locator("[data-parallel-controls]")).toHaveCount(0);
  await expect(board(page).locator("[data-component-id]")).toHaveCount(5);
  const after = await readNets(page);
  expect(after.find(net => net.includes("R1:a"))).toEqual(expect.arrayContaining(["R2:a", "C2:a"]));
  expect(after.find(net => net.includes("C1:b"))).toEqual(expect.arrayContaining(["R2:b", "C2:b"]));
});

test.describe("UK touch and keyboard use the same point selection", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("selects endpoints and cancels without overflow", async ({ page }) => {
    await open(page, "uk");
    const before = await readNets(page);
    const resistor = editor(page).locator('[data-circuit-tool="r"]');
    await resistor.tap();
    await terminal(page, "R1:a").tap();
    await expect(terminal(page, "R1:a")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    expect(await readNets(page)).toEqual(before);
    if (await resistor.getAttribute("aria-pressed") !== "true") await resistor.tap();
    await terminal(page, "L1:a").tap();
    await terminal(page, "C1:a").press("Enter");
    await expect(board(page).locator("[data-component-id]")).toHaveCount(4);
    const after = await readNets(page);
    expect(after.find(net => net.includes("L1:a"))).toContain("R2:a");
    expect(after.find(net => net.includes("C1:a"))).toContain("R2:b");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
});

test("equivalent model is explicit, reversible and preserves original editable components", async ({ page }) => {
  await open(page);
  const document = JSON.parse(serialDocument());
  document.topology.components[0].kind = "l";
  document.topology.components[0].parameters = { henry: .02, initial: 2 };
  document.topology.components[1].parameters = { henry: .01, initial: 3 };
  await editor(page).locator('input[type="file"]').setInputFiles({ name: "inductors.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(document)) });
  const before = await readNets(page);
  const math = editor(page).locator("[data-equivalent-circuit]").first();
  await math.locator("summary").click();
  await expect(math.locator("[data-equivalent-diagnostic]")).toContainText("несовместимо");
  await expect(page.locator('[data-circuit-editor][data-inspect-only]')).toHaveCount(0);
  await math.getByLabel("Модель расчёта", { exact: true }).selectOption("steady");
  await expect(page.locator('[data-circuit-editor][data-inspect-only]')).toHaveCount(1);
  await expect(math.locator("[data-equivalent-provenance]")).toContainText("R1");
  await expect(math.locator("[data-equivalent-provenance]")).toContainText("L1");
  await expect(board(page).locator("[data-component-id]")).toHaveCount(3);
  expect(await readNets(page)).toEqual(before);
  await math.getByLabel("Есть взаимная связь", { exact: true }).check();
  await expect(math.locator("[data-equivalent-diagnostic]")).toContainText("Взаимная связь");
  await expect(page.locator('[data-circuit-editor][data-inspect-only]')).toHaveCount(0);
  await math.locator("summary").click();
  await editor(page).getByLabel("Выбрать", { exact: true }).selectOption("R1");
  const nominal = editor(page).getByLabel("Индуктивность, H", { exact: true });
  await nominal.fill("0.04");
  await nominal.blur();
  await expect(nominal).toHaveValue("0.04");
  expect(await readNets(page)).toEqual(before);
  await expect(board(page).locator("[data-component-id]")).toHaveCount(3);
});
