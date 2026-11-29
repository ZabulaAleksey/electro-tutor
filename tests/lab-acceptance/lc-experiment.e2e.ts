import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { reactiveLcMode } from "../../src/circuit/reactive-lc-mode";
import { analyzeLcExperiment, newLcExperiment, readLcExperiment } from "../../src/circuit/lc-experiment";
import { netlist } from "../../src/circuit/topology";
import { reactance, type Circuit } from "../../src/models/reactive-two-port";

const prefix = (process.env.E2E_BASE_PATH ?? "/").replace(/\/$/, "");
const route = (language: "ru" | "uk") => `${prefix}/${language}/interactive/reactive-two-port-graph/experiment/`;
const editor = '[data-line-editor-variant="lc"]';
const lab = '[data-lc-experiment][data-ready="true"]';
const pin = (board: Locator, id: string) => board.locator('[data-line-connection-point][data-line-terminal="' + id + '"]');

async function connect(board: Locator, from: string, to: string, activation: "click" | "tap" | "keyboard" = "click") {
  for (const id of [from, to]) {
    if (activation === "keyboard") await pin(board, id).press("Enter");
    else await pin(board, id)[activation]();
  }
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== "running"));
  await page.screenshot({ path: testInfo.outputPath(name + ".png"), fullPage: true, animations: "disabled" });
}

async function downloaded(page: Page, testInfo: TestInfo, name: string) {
  const wait = page.waitForEvent("download");
  await page.locator("[data-lc-export]").click();
  const download = await wait;
  const path = testInfo.outputPath(name + ".json");
  await download.saveAs(path);
  return { path, document: JSON.parse(await readFile(path, "utf8")) };
}

test("two parallel groups have distinct terminal nets and the entire LC circuit remains connectable", async ({ page }, testInfo) => {
  await page.goto(route("ru"));
  const board = page.locator(editor);
  const result = page.locator("[data-lc-experiment-result]");
  const frequencyPoints = [250, 600, 2200];
  const group = (coil: number, capacitor: number) => ({
    kind: "parallel", left: { kind: "l", value: coil }, right: { kind: "c", value: capacitor },
  });
  await page.locator("[data-lc-import]").setInputFiles({
    name: "two-parallel-groups.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ schema: "electrotutor-reactive-two-port-v1",
      circuit: { kind: "series", left: group(10, 100), right: group(20, 150) } })),
  });
  await expect(result).toHaveAttribute("data-lc-experiment-result", "finite");
  await expect(board.locator('[data-line-glyph="C2"]')).toBeVisible();
  await capture(page, testInfo, "lc-two-parallel-groups-before");
  const originalGlyphs = () => board.locator('[data-line-glyph="L1"], [data-line-glyph="C1"], [data-line-glyph="L2"], [data-line-glyph="C2"]')
    .evaluateAll(nodes => nodes.map(node => [node.getAttribute("data-line-glyph"), node.getAttribute("transform")]));
  const portPositions = () => board.locator("[data-lc-port-terminal]")
    .evaluateAll(nodes => nodes.map(node => [node.getAttribute("cx"), node.getAttribute("cy")]));
  const positions = await originalGlyphs();
  const ports = await portPositions();
  await board.locator('[data-line-palette="c"]').click();
  const targets = [["L1:a", "L1:b"], ["L2:a", "L2:b"], ["P1:a", "P1:b"]];
  const pairs = await Promise.all(targets.map(async pair =>
    Promise.all(pair.map(id => pin(board, id).getAttribute("data-line-net")))));
  expect(pairs.every(([a, b]) => a && b && a !== b)).toBe(true);
  expect(new Set(pairs.map(pair => [...pair].sort().join("|"))).size).toBe(3);
  await connect(board, "P1:a", "P1:b");
  await expect(board.locator('[data-line-glyph="C3"]')).toBeVisible();
  expect(await originalGlyphs()).toEqual(positions);
  expect(await portPositions()).toEqual(ports);
  await capture(page, testInfo, "lc-external-parallel-after");

  const saved = await downloaded(page, testInfo, "lc-external-parallel");
  const graph = readLcExperiment(JSON.stringify(saved.document));
  const cap = graph.topology.components.find(part => part.id === "C3")!;
  const analysis = analyzeLcExperiment(graph);
  expect(analysis.kind).toBe("finite");
  if (analysis.kind !== "finite") throw Error("Expected finite impedance.");
  for (const omega of frequencyPoints) {
    const first = omega * 100e-6 - 1 / (omega * .01);
    const second = omega * 150e-6 - 1 / (omega * .02);
    const oldReactance = -1 / first - 1 / second;
    const expectedSusceptance = -1 / oldReactance + omega * Number(cap.parameters.farad);
    expect(-1 / reactance(analysis.impedance, omega)).toBeCloseTo(expectedSusceptance, 10);
  }
  await page.locator("[data-lc-undo]").click();
  await expect(board.locator('[data-line-glyph="C3"]')).toHaveCount(0);
  await page.locator("[data-lc-redo]").click();
  await expect(board.locator('[data-line-glyph="C3"]')).toBeVisible();
  await page.locator("[data-lc-import]").setInputFiles(saved.path);
  await expect(result).toHaveAttribute("data-lc-experiment-result", "finite");
  expect(await portPositions()).toEqual(ports);

  await board.locator('[data-line-palette="l"]').click();
  await connect(board, "L1:a", "L1:b");
  const folded = (await downloaded(page, testInfo, "lc-local-parallel")).document;
  expect(folded.equivalents).toEqual(expect.arrayContaining([expect.objectContaining({
    componentId: "L1",
    steps: [expect.objectContaining({ connection: "parallel", members: [
      expect.objectContaining({ id: "L1" }), expect.objectContaining({ id: "L3" }),
    ] })],
  })]));

  // Imported pre-normalization drawings retain access to the educational
  // local equivalence step, even though point editing now folds immediately.
  const unfolded = { ...saved.document };
  delete unfolded.geometry;
  unfolded.topology = {
    ...unfolded.topology,
    components: [...unfolded.topology.components, {
      id: "L3", kind: "l", parameters: { henry: .01, initial: 0 }, terminals: ["L3:a", "L3:b"],
    }],
    wires: [...unfolded.topology.wires, { id: "extraA", from: "L1:a", to: "L3:a" },
      { id: "extraB", from: "L1:b", to: "L3:b" }],
  };
  await page.locator("[data-lc-import]").setInputFiles({
    name: "unfolded-local-equivalent.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(unfolded)),
  });
  const transformations = page.locator("[data-lc-transformations]");
  await transformations.locator("summary").click();
  await transformations.locator("[data-lc-apply-local]").click();
  await expect(result).toHaveAttribute("data-lc-experiment-result", "finite");
  const manuallyFolded = (await downloaded(page, testInfo, "lc-local-manual-fold")).document;
  const automatic = analyzeLcExperiment(readLcExperiment(JSON.stringify(folded)));
  const manual = analyzeLcExperiment(readLcExperiment(JSON.stringify(manuallyFolded)));
  expect(automatic.kind).toBe("finite");
  expect(manual.kind).toBe("finite");
  if (automatic.kind === "finite" && manual.kind === "finite") expect(manual.impedance).toEqual(automatic.impedance);
  const formula = result.locator("[data-lc-formula]");
  const beforeParallel = await formula.innerText();
  await board.locator('[data-line-palette="l"]').click();
  await connect(board, "P1:a", "P1:b");
  await expect(result).toHaveAttribute("data-lc-experiment-result", "finite");
  await expect(formula).not.toHaveText(beforeParallel);
});

test("the LC solver node limit still permits edits and archive round trips", async ({ page }, testInfo) => {
  await page.goto(route("ru"));
  const board = page.locator(editor);
  const coil: Circuit = { kind: "l", value: 10 };
  let chain: Circuit = coil;
  for (let i = 1; i < 11; i++) chain = { kind: "series", left: chain, right: coil };
  await page.locator("[data-lc-import]").setInputFiles({
    name: "twelve-nodes.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(newLcExperiment(chain))),
  });
  await expect(board.getByText(/Lэкв/)).toBeVisible();
  const result = page.locator("[data-lc-experiment-result]");
  await expect(result).toHaveAttribute("data-lc-experiment-result", "finite");
  await board.locator('[data-line-palette="c"]').click();
  await expect(board.locator('[data-line-glyph="L11"]')).toBeVisible();
  await connect(board, "L1:a", "L1:a", "keyboard");
  await expect(result).toHaveAttribute("data-lc-experiment-result", "limit");
  await expect(result.getByRole("status")).toContainText("12 связанных узлов");
  await expect(result.locator("[data-lc-formula]")).toHaveCount(0);
  const saved = await downloaded(page, testInfo, "lc-over-solver-limit");
  await page.locator("[data-lc-undo]").click();
  await expect(result).toHaveAttribute("data-lc-experiment-result", "finite");
  await page.locator("[data-lc-import]").setInputFiles(saved.path);
  await expect(result).toHaveAttribute("data-lc-experiment-result", "limit");
  await board.locator('[data-line-palette="l"]').click();
  await connect(board, "P1:a", "P1:b", "keyboard");
  await expect(board.locator('[data-line-glyph="L12"]')).toBeVisible();
});

test("LC branch removal preserves anchors and further edits after reopening", async ({ page }, testInfo) => {
  await page.goto(route("ru"));
  const board = page.locator(editor);
  const ports = () => board.locator("[data-lc-port-terminal]")
    .evaluateAll(nodes => nodes.map(node => [node.getAttribute("cx"), node.getAttribute("cy")]));
  const initialPort = await ports();
  await board.locator('[data-line-palette="c"]').click();
  await connect(board, "P1:a", "P1:b");
  await expect(board.locator('[data-line-glyph="C2"]')).toBeVisible();
  const positions = (await downloaded(page, testInfo, "lc-before-removal")).document.geometry.pins;
  await board.locator('[data-line-component="C2"]').click();
  await board.getByRole("dialog").press("Delete");
  await expect(board.locator('[data-line-glyph="C2"]')).toHaveCount(0);
  expect(await ports()).toEqual(initialPort);
  const saved = await downloaded(page, testInfo, "lc-after-removal");
  for (const [id, point] of Object.entries(saved.document.geometry.pins)) {
    expect(point).toEqual(positions[id]);
  }
  await page.locator("[data-lc-import]").setInputFiles(saved.path);
  await board.locator('[data-line-palette="l"]').click();
  await connect(board, "P1:a", "P1:b");
  await expect(board.locator('[data-line-glyph="L2"]')).toBeVisible();
  expect(await ports()).toEqual(initialPort);
});

test("catalogue D: inspect starter LC, edit inductance, undo and reopen", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${prefix}/ru/interactive/`);
  await page.getByRole("link", { name: "LC-двухполюсник", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(route("ru") + "$"));
  await expect(page.locator(lab)).toBeVisible();
  const board = page.locator(editor);
  const result = page.locator("[data-lc-experiment-result]");
  const zero = result.locator('[data-lc-resonance="zero"]');
  await expect(board.locator("select")).toHaveCount(0);
  await expect(board.locator("[data-line-palette]")).toHaveCount(2);
  await expect(board.locator('[data-lc-port-terminal="P1:a"]')).toBeVisible();
  await expect(board.locator('[data-lc-port-terminal="P1:b"]')).toBeVisible();
  await expect(board.locator("[data-line-append], [data-line-component='P1']")).toHaveCount(0);

  const center = async (selector: string) => {
    const box = await board.locator(selector).boundingBox();
    if (!box) throw new Error(selector);
    return box.x + box.width / 2;
  };
  const positions = await Promise.all(['[data-lc-port-terminal="P1:a"]', '[data-line-glyph="L1"]',
    '[data-line-glyph="C1"]', '[data-lc-port-terminal="P1:b"]'].map(center));
  expect(positions[0]).toBeLessThan(positions[1]);
  expect(positions[1]).toBeLessThan(positions[2]);
  expect(positions[2]).toBeLessThan(positions[3]);
  await expect(zero).toHaveCount(1);
  expect(Number(await zero.getAttribute("data-omega")) / (2 * Math.PI)).toBeCloseTo(159.154943, 5);
  await zero.click();
  await expect(result.locator("[data-lc-cursor]")).toContainText("X = 0 Ω");
  await expect(result).toContainText("ω → 0: |Z| → ∞ · ω → ∞: |Z| → ∞");
  const before = await downloaded(page, testInfo, "lc-series-before");
  const formula = await result.locator("[data-lc-formula]").textContent();
  await board.locator('[data-line-component="L1"]').press("Enter");
  await expect(board.locator("[data-lc-nominal]")).toHaveValue("10");
  await expect(board.locator("[data-lc-move-start]")).toHaveCount(0);
  await board.locator("[data-lc-nominal]").fill("20");
  await board.locator("[data-lc-nominal]").press("Enter");
  await expect(result.locator("[data-lc-formula]")).not.toHaveText(formula!);
  const editedFormula = await result.locator("[data-lc-formula]").innerText();
  const moved = await downloaded(page, testInfo, "lc-edited");
  expect(moved.document.topology.wires).toEqual(before.document.topology.wires);
  expect(moved.document.observedEndpoints).toEqual(before.document.observedEndpoints);
  await capture(page, testInfo, "lc-series-desktop");
  await page.locator("[data-lc-undo]").click();
  expect((await downloaded(page, testInfo, "lc-series-undo")).document).toEqual(before.document);
  await page.locator("[data-lc-import]").setInputFiles(moved.path);
  await expect(result.locator("[data-lc-formula]")).toHaveText(editedFormula);
  await expect(page.locator("[data-lc-redo]")).toBeDisabled();
  expect((await downloaded(page, testInfo, "lc-series-reopened")).document).toEqual(moved.document);
  expect(errors).toEqual([]);
});

test("folds two series inductors atomically and preserves originals in the archive", async ({ page }, testInfo) => {
  await page.goto(route("ru"));
  const board = page.locator(editor);
  const result = page.locator("[data-lc-experiment-result]");
  const original = await downloaded(page, testInfo, "series-before-fold");
  await board.locator('[data-line-palette="l"]').click();
  await connect(board, "L1:a", "L1:a");
  const equivalent = board.getByRole("button", { name: /Lэкв/ });
  await expect(equivalent).toBeVisible();
  await expect(board.locator('[data-line-kind="l"]')).toHaveCount(1);
  const archive = await downloaded(page, testInfo, "series-originals");
  const graph = readLcExperiment(JSON.stringify(archive.document));
  expect(graph.schemaVersion).toBe(3);
  expect(graph.topology.components.map(part => part.id)).toEqual(["C1", "L1", "P1"]);
  expect(graph.topology.components.find(part => part.id === "L1")?.parameters.henry).toBeCloseTo(.02, 12);
  expect(graph.equivalents).toEqual([expect.objectContaining({
    componentId: "L1",
    steps: [expect.objectContaining({ connection: "series", members: [
      expect.objectContaining({ id: "L1", parameters: expect.objectContaining({ henry: .01 }) }),
      expect.objectContaining({ id: "L2", parameters: expect.objectContaining({ henry: .01 }) }),
    ] })],
  })]);
  await page.locator("[data-lc-undo]").click();
  expect((await downloaded(page, testInfo, "series-fold-undone")).document).toEqual(original.document);
  await page.locator("[data-lc-redo]").click();
  expect((await downloaded(page, testInfo, "series-fold-redone")).document).toEqual(archive.document);

  await equivalent.click();
  await board.locator("[data-line-remove]").click();
  await board.locator("[data-line-confirm-remove]").click();
  await expect(board.locator('[data-line-kind="l"]')).toHaveCount(0);
  await expect(result).toHaveAttribute("data-lc-experiment-result", "open");
  await page.locator("[data-lc-undo]").click();
  expect((await downloaded(page, testInfo, "restored-series")).document).toEqual(archive.document);

  await board.locator('[data-line-palette="c"]').click();
  await connect(board, "L1:a", "L1:a");
  await expect(board.locator('[data-line-glyph="C2"]')).toBeVisible();
  await page.locator("[data-lc-undo]").click();
  await page.locator("[data-lc-undo]").click();
  await expect(board.locator('[data-line-glyph="L1"]')).toBeVisible();
  await expect(board.locator('[data-line-glyph="L2"]')).toHaveCount(0);
  expect((await downloaded(page, testInfo, "unfolded-series")).document).toEqual(original.document);
});

test.describe("Ukrainian touch layout", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("puts C across L on the drawing and splits the reactance curve at its pole", async ({ page }, testInfo) => {
    await page.goto(route("uk"));
    await expect(page.locator(lab)).toBeVisible();
    const board = page.locator(editor);
    const result = page.locator("[data-lc-experiment-result]");
    await page.locator("[data-lc-import]").setInputFiles({
      name: "single-inductor.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ schema: "electrotutor-reactive-two-port-v1", circuit: { kind: "l", value: 10 } })),
    });
    await expect(board.locator('[data-line-glyph="C1"]')).toHaveCount(0);
    await board.locator('[data-line-palette="c"]').tap();
    await expect(board.locator('[data-line-component="P1"]')).toHaveCount(0);
    await connect(board, "L1:a", "L1:b", "tap");
    await expect(board.locator('[data-line-glyph="C1"]')).toBeVisible();
    const pole = result.locator('[data-lc-resonance="pole"]');
    await expect(pole).toHaveCount(1);
    expect(Number(await pole.getAttribute("data-omega")) / (2 * Math.PI)).toBeCloseTo(159.154943, 5);
    await pole.tap();
    await expect(result.locator("[data-lc-cursor]")).toContainText("|X| → ∞");
    await expect(result).toContainText("ω → 0: |Z| → 0 · ω → ∞: |Z| → 0");
    const plot = result.getByRole("img", { name: "X(ω)", exact: true });
    await expect(plot.locator("[data-plot-curve]")).toHaveCount(2);
    await expect(plot.locator("[data-plot-curve]").first()).toHaveAttribute("stroke", "var(--blue)");
    await expect(plot.locator("[data-plot-curve]").last()).toHaveAttribute("stroke", "var(--orange)");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await capture(page, testInfo, "lc-parallel-mobile");
    await page.locator("[data-lc-undo]").tap();
    await board.locator('[data-line-component="L1"]').tap();
    await board.locator("[data-line-remove]").tap();
    await board.locator("[data-line-confirm-remove]").tap();
    await expect(result).toHaveAttribute("data-lc-experiment-result", "open");
    await board.locator('[data-line-palette="c"]').tap();
    await connect(board, "P1:a", "P1:b", "tap");
    await expect(result).toHaveAttribute("data-lc-experiment-result", "finite");
    await expect(result).toContainText("ω → 0: |Z| → ∞ · ω → ∞: |Z| → 0");
  });

  test("chooses the intended terminal on an imported bridge with close parallel runs", async ({ page }, testInfo) => {
    await page.goto(route("uk"));
    await expect(page.locator(lab)).toBeVisible();
    await page.locator("[data-lc-import]").setInputFiles({
      name: "lc-bridge.json", mimeType: "application/json", buffer: Buffer.from(reactiveLcMode.createDefaultDocument()),
    });
    const board = page.locator(editor);
    await expect(board.locator('[data-line-glyph="L3"]')).toBeVisible();
    await board.locator('[data-line-palette="c"]').tap();
    const points = board.locator("[data-line-connection-point]");
    await expect(points.filter({ visible: true }).and(board.locator("[data-line-terminal]"))).toHaveCount(12);
    await expect(points.and(board.locator('[data-line-connection-point^="wire:"]'))).toHaveCount(12);
    const overlaps = await points.evaluateAll(elements => {
      const boxes = elements.map(element => element.getBoundingClientRect());
      return boxes.some((a, index) => boxes.slice(index + 1).some(b =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > .1 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > .1));
    });
    expect(overlaps).toBe(false);
    await capture(page, testInfo, "lc-bridge-targets-mobile");
    const before = readLcExperiment(reactiveLcMode.createDefaultDocument());
    await connect(board, "P1:a", "P1:a", "tap");
    const saved = readLcExperiment(JSON.stringify((await downloaded(page, testInfo, "lc-bridge-edited")).document));
    expect(saved.topology.wires.filter(wire => wire.id !== "W1" && before.topology.wires.some(prior => prior.id === wire.id)))
      .toEqual(before.topology.wires.filter(wire => wire.id !== "W1"));
    expect(saved.topology.wires).toEqual(expect.arrayContaining([
      { id: "W1", from: "C3:a", to: "J1" },
      expect.objectContaining({ from: "C3:b", to: "P1:a" }),
    ]));
    const nets = netlist(saved.topology);
    expect(nets.find(net => net.includes("P1:a"))).toContain("C3:b");
    expect(nets.find(net => net.includes("J1"))).toContain("C3:a");
    expect(nets.find(net => net.includes("P1:a"))).not.toContain("J1");
  });
});

test("imports a legacy LC tree, exposes all synthesis forms, and preserves it on invalid JSON", async ({ page }) => {
  await page.goto(route("ru"));
  await expect(page.locator(lab)).toBeVisible();
  const input = page.locator("[data-lc-import]");
  await input.setInputFiles({
    name: "legacy-lc.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ schema: "electrotutor-reactive-two-port-v1", circuit: {
      kind: "series", left: { kind: "l", value: 10 }, right: { kind: "c", value: 100 },
    } })),
  });
  const result = page.locator("[data-lc-experiment-result]");
  await expect(result.locator('[data-lc-resonance="zero"]')).toHaveCount(1);
  const before = await result.locator("[data-lc-formula]").textContent();
  for (const selector of ["[data-foster-i]", "[data-foster-ii]", "[data-cauer-i]", "[data-cauer-ii]", "[data-lc-simplification]"]) {
    await result.locator(`${selector} > summary`).click();
    await expect(result.locator(selector)).toHaveJSProperty("open", true);
  }
  await expect(result.locator("[data-foster-equivalence]")).toHaveCount(2);
  await expect(result.locator("[data-cauer-exact]")).toHaveCount(2);
  await input.setInputFiles({ name: "broken.json", mimeType: "application/json", buffer: Buffer.from('{"kind":"invalid"}') });
  await expect(page.locator('[data-lc-notice="error"]')).toContainText("Файл LC не открыт");
  await expect(result.locator("[data-lc-formula]")).toHaveText(before!);
});
