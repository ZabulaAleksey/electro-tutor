import { expect, test, type Locator } from "@playwright/test";
import { netlist, type CircuitTopology } from "../../src/circuit/topology";

const editorSelector = "[data-line-experiment-editor]:not([inert])";
const lineArchiveKey = "electrotutor:line-experiment:v1";
const pin = (editor: Locator, id: string) => editor.locator('[data-line-terminal="' + id + '"]');

async function connect(editor: Locator, first: string, second: string) {
  await pin(editor, first).click();
  await pin(editor, second).click();
}

async function deleteWire(editor: Locator, id: string) {
  const show = editor.locator("[data-line-show-points]");
  if (await show.getAttribute("aria-pressed") === "false") await show.click();
  const marker = editor.locator('[data-line-connection-point="wire:' + id + '"]');
  await marker.click();
  await marker.press("Delete");
}

test("EVAL-03 A: sequence, explicit open and restore survive reloading; clear is undoable", async ({ page }, info) => {
  await page.goto("/ru/interactive/transmission-line/experiment/");
  const editor = page.locator(editorSelector);
  const line = editor.locator('[data-line-glyph="TL1"]');
  await expect(line).toBeVisible();
  const initial = await line.getAttribute("transform");
  await editor.locator('[data-line-palette="l"]').click();
  await connect(editor, "TL1:a", "TL1:a");
  await editor.locator('[data-line-component="L1"]').click();
  await editor.getByRole("dialog").press("Delete");
  await expect(editor.locator('[data-line-glyph="L1"]')).toHaveCount(0);
  const topology = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)!).circuit.topology as CircuitTopology, lineArchiveKey);
  expect(netlist(await topology()).some(net => net.includes("K1:b") && net.includes("TL1:a"))).toBe(false);
  await expect(line).toHaveAttribute("transform", initial!);
  await editor.screenshot({ path: info.outputPath("open-after-removal.png"), animations: "disabled" });

  await page.locator("[data-line-a-undo]").click();
  await page.locator("[data-line-a-undo]").click();
  const connection = { id: "W2", from: "K1:b", to: "TL1:a" };
  await deleteWire(editor, connection.id);
  expect((await topology()).wires).not.toContainEqual(connection);
  await page.reload();
  await expect(editor.locator('[data-line-glyph="TL1"]')).toBeVisible();
  expect((await topology()).wires).not.toContainEqual(connection);
  await connect(editor, connection.from, connection.to);
  expect((await topology()).wires).toContainEqual(connection);

  await editor.locator("[data-line-clear]").click();
  await editor.locator("[data-line-confirm-clear]").click();
  await expect(editor.locator("[data-line-glyph]")).toHaveCount(0);
  await page.locator("[data-line-a-undo]").click();
  await expect(line).toBeVisible();
});

test("EVAL-03 D: hidden series junctions and visible real branches", async ({ page }) => {
  await page.goto("/ru/interactive/reactive-two-port-graph/experiment/");
  const editor = page.locator(editorSelector);
  await expect(editor.locator('[data-line-glyph="L1"]')).toBeVisible();
  await expect(editor.locator(".line-experiment-dot")).toHaveCount(0);
  await editor.locator('[data-line-palette="c"]').click();
  await connect(editor, "L1:a", "L1:b");
  await expect(editor.locator('[data-line-glyph="C2"]')).toBeVisible();
  await expect(editor.locator(".line-experiment-dot").first()).toBeVisible();
});

test("EVAL-03 D: a deliberate port short is distinct from an open branch", async ({ page }) => {
  await page.goto("/ru/interactive/reactive-two-port-graph/experiment/");
  const editor = page.locator(editorSelector);
  const result = page.locator("[data-lc-experiment-result]");
  await expect(editor).toBeVisible();
  await page.locator("[data-lc-import]").setInputFiles({
    name: "sole-inductor.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({
      schema: "electrotutor-reactive-two-port-v1", circuit: { kind: "l", value: 10 },
    })),
  });
  await expect(result).toHaveAttribute("data-lc-experiment-result", "finite");
  await editor.locator('[data-line-component="L1"]').click();
  await editor.locator("[data-line-remove]").click();
  await editor.locator("[data-line-confirm-remove]").click();
  await expect(result).toHaveAttribute("data-lc-experiment-result", "open");
  await connect(editor, "P1:a", "P1:b");
  await expect(result).toHaveAttribute("data-lc-experiment-result", "short");
  await expect(editor.locator("[data-lc-port-terminal]")).toHaveCount(2);
  await expect(editor.locator("[data-line-empty]")).toHaveCount(0);
  await editor.locator("[data-line-clear]").click();
  await expect(editor.locator("[data-line-confirm-clear]")).toBeFocused();
  await editor.locator("[data-line-confirm-clear]").press("Escape");
  await expect(editor.locator("[data-line-clear]")).toBeFocused();
  await editor.locator("[data-line-clear]").click();
  await editor.locator("[data-line-confirm-clear]").click();
  await expect(editor.locator("[data-line-empty]")).toBeVisible();
  await page.locator("[data-lc-undo]").click();
  await expect(result).toHaveAttribute("data-lc-experiment-result", "short");
  await page.locator("[data-lc-undo]").click();
  await expect(result).toHaveAttribute("data-lc-experiment-result", "open");
  await page.locator("[data-lc-undo]").click();
  await expect(result).toHaveAttribute("data-lc-experiment-result", "finite");
});


test("EVAL-03 A: editing around an open return preserves its routed bends", async ({ page }) => {
  await page.goto("/ru/interactive/transmission-line/experiment/");
  const editor = page.locator(editorSelector);
  const wire = editor.locator('[data-line-wire="W4"]');
  await expect(wire).toBeAttached();
  const points = (value: string) => value.split(" ").map(point => point.split(",").map(Number));
  const original = points((await wire.getAttribute("points"))!);
  await deleteWire(editor, "W4");
  await expect(editor.locator("[data-line-show-points]")).toBeFocused();
  await editor.locator('[data-line-palette="r"]').click();
  await connect(editor, "K1:a", "K1:a");
  await expect(editor.locator('[data-line-glyph="R1"]')).toBeVisible();
  await connect(editor, "C1:b", "TL1:return-out");
  await expect(wire).toBeAttached();
  const restored = points((await wire.getAttribute("points"))!);
  expect(restored.map(point => point[1])).toEqual(original.map(point => point[1]));
});

test("EVAL-03 D: removes a full two-device parallel branch and resumes editing", async ({ page }, info) => {
  await page.goto("/uk/interactive/reactive-two-port-graph/experiment/");
  const editor = page.locator(editorSelector);
  await expect(editor).toBeVisible();
  await page.locator("[data-lc-import]").setInputFiles({
    name: "parallel-lc.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ schema: "electrotutor-reactive-two-port-v1", circuit: {
      kind: "parallel",
      left: { kind: "series", left: { kind: "l", value: 10 }, right: { kind: "c", value: 100 } },
      right: { kind: "l", value: 20 },
    } })),
  });
  await expect(editor.locator('[data-line-glyph="C1"]')).toBeVisible();
  await editor.screenshot({ path: info.outputPath("parallel.png"), animations: "disabled" });
  await editor.locator('[data-line-component="C1"]').click();
  await editor.locator("[data-line-remove]").click();
  const branch = editor.locator("[data-line-remove-branch]");
  await expect(branch).toContainText("C1 + L1");
  await branch.click();
  await expect(editor.locator('[data-line-glyph="C1"], [data-line-glyph="L1"]')).toHaveCount(0);
  await expect(editor.locator('[data-line-glyph="L2"]')).toBeVisible();
  await editor.screenshot({ path: info.outputPath("branch-removed.png"), animations: "disabled" });
  await editor.locator('[data-line-palette="c"]').click();
  await connect(editor, "L2:a", "L2:b");
  await expect(editor.locator('[data-line-glyph="C1"]')).toBeVisible();
});

test("EVAL-03 A: removal preserves an intentional cut and explicit bypass restores its exact edge", async ({ page }) => {
  await page.goto("/ru/interactive/transmission-line/experiment/");
  const editor = page.locator(editorSelector);
  const wire = { id: "W2", from: "K1:b", to: "TL1:a" };
  const readCircuit = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)!).circuit, lineArchiveKey);
  await deleteWire(editor, "W2");

  await editor.locator('[data-line-palette="l"]').click();
  await connect(editor, "K1:b", "TL1:a");
  await editor.locator('[data-line-component="L1"]').click();
  await editor.getByRole("dialog").press("Delete");
  await expect(editor.locator('[data-line-glyph="L1"]')).toHaveCount(0);
  const opened = await readCircuit();
  expect(opened.brokenWires).toEqual([wire]);
  expect(opened.topology.wires).not.toContainEqual(wire);

  await connect(editor, "K1:b", "TL1:a");
  await expect(editor.locator('[data-line-glyph="L1"]')).toHaveCount(0);
  const restored = await readCircuit();
  expect(restored.topology.wires).toContainEqual(wire);
  expect(restored.brokenWires).toBeUndefined();
});

test("EVAL-03 A: deleting a sole remaining link leaves an open circuit for two-point repair", async ({ page }) => {
  await page.goto("/ru/interactive/transmission-line/experiment/");
  const editor = page.locator(editorSelector);
  await editor.locator('[data-line-palette="l"]').click();
  await connect(editor, "C1:a", "C1:a");
  await editor.locator('[data-line-palette="r"]').click();
  await connect(editor, "L1:a", "L1:b");
  await editor.locator('[data-line-component="L1"]').click();
  await editor.getByRole("dialog").press("Delete");
  await expect(editor.locator('[data-line-glyph="L1"]')).toHaveCount(0);

  await editor.locator('[data-line-component="R1"]').click();
  await editor.getByRole("dialog").press("Delete");
  await expect(editor.locator('[data-line-glyph="R1"]')).toHaveCount(0);
  const attached = async () => netlist(await page.evaluate(key =>
    JSON.parse(localStorage.getItem(key)!).circuit.topology as CircuitTopology, lineArchiveKey))
    .some(net => net.includes("TL1:b") && net.includes("C1:a"));
  expect(await attached()).toBe(false);
  await connect(editor, "TL1:b", "C1:a");
  expect(await attached()).toBe(true);
});
