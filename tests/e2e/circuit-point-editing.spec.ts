import { expect, test, type Locator, type Page } from "@playwright/test";
import { parts, type PartKind } from "../../src/circuit/drawing";
import { netlist, type CircuitComponent, type CircuitTopology, type Parameter } from "../../src/circuit/topology";
import type { TopologyLabDocument } from "../../src/circuit/topology-session";
import { formatEngineeringValue } from "../../src/engineering/format";

const lineRoute = "/ru/interactive/transmission-line/experiment/";
const lcRoute = "/ru/interactive/reactive-two-port-graph/experiment/";
const lineArchive = "electrotutor:line-experiment:v1";
const editorSelector = "[data-line-experiment-editor]:not([inert])";
const legacyMarkers = "[data-line-series-slot],[data-line-direct-slot],[data-line-parallel-part],[data-line-parallel-side]";

function component(id: string, kind: PartKind, parameters: Record<string, Parameter> = {}, suffixes = ["a", "b"]): CircuitComponent {
  return { id, kind, parameters: { ...parts[kind].parameters, ...parameters }, terminals: suffixes.map(suffix => `${id}:${suffix}`) };
}

function topology(components: readonly CircuitComponent[], links: readonly [string, string][]): CircuitTopology {
  return { components, junctions: [], wires: links.map(([from, to], index) => ({ id: `W${index + 1}`, from, to })) };
}

function archive(graph: CircuitTopology, observedEndpoints: readonly string[] = []): TopologyLabDocument {
  return { kind: "electrotutor-topology-lab", schemaVersion: 1, topology: graph, observedEndpoints, attachmentSides: [] };
}

function lineFixture(load: "single" | "compound") {
  const components = [component("E1", "voltage", { voltageV: 10, resistanceOhm: 0, onS: 0, offS: 0 }),
    component("K1", "switch", { closed: true, atS: 0 }), component("R1", "r", { ohm: 10 }),
    component("TL1", "line", { lengthM: 1_000_000, impedanceOhm: 50, velocityMS: 2e8 }, ["a", "b", "return-in", "return-out"]),
    component("C1", "c", { farad: 2e-6, initial: 0 })];
  const links: [string, string][] = [["E1:a", "K1:a"], ["K1:b", "R1:a"], ["R1:b", "TL1:a"],
    ["TL1:b", "C1:a"], ["C1:b", "TL1:return-out"], ["E1:b", "TL1:return-in"]];
  if (load === "compound") {
    components.push(component("R2", "r", { ohm: 20 }), component("L1", "l", { henry: .008, initial: 0 }), component("C2", "c", { farad: 3e-6, initial: 0 }));
    links.push(["TL1:b", "R2:a"], ["R2:b", "L1:a"], ["L1:b", "C2:a"], ["C2:b", "TL1:return-out"]);
  }
  return { kind: "electrotutor-line-experiment", schemaVersion: 1,
    circuit: archive(topology(components, links)), durationS: .02, selectedSection: "TL1", observations: {} };
}

function brokenLcFixture() {
  return archive(topology([component("P1", "port"), component("L1", "l", { henry: .008, initial: 0 }),
    component("C2", "c", { farad: 3e-6, initial: 0 }), component("C1", "c", { farad: 2e-6, initial: 0 }),
    component("L3", "l", { henry: .003, initial: 0 })], [["P1:a", "L1:a"], ["P1:a", "C2:a"],
    ["L1:b", "C2:b"], ["L1:b", "C1:a"], ["P1:a", "L3:a"], ["L3:b", "P1:b"]]), ["P1:a", "P1:b"]);
}

function switchedCapacitorFixture(initial: number) {
  const experiment = lineFixture("single");
  const graph = experiment.circuit.topology;
  const components = graph.components.map(part => part.id === "K1"
    ? { ...part, parameters: { ...part.parameters, closed: false, closes: true, atS: 0 } } : part);
  return { ...experiment, circuit: archive({
    ...graph,
    components: [...components, component("C2", "c", { farad: 2e-6, initial })],
    wires: [...graph.wires, { id: "W7", from: "K1:b", to: "C2:a" }, { id: "W8", from: "C2:b", to: "E1:b" }],
  }) };
}

async function uploadJson(page: Page, selector: string, fixture: unknown) {
  await page.locator(selector).setInputFiles({ name: "point-editing-v1.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(fixture)) });
}

async function openLine(page: Page, load: "single" | "compound") {
  await page.goto(lineRoute);
  const editor = page.locator(editorSelector);
  await expect(editor.locator('[data-line-glyph="TL1"]')).toBeVisible();
  await uploadJson(page, "[data-line-a-import]", lineFixture(load));
  await expect(editor.locator('[data-line-glyph="R1"]')).toBeVisible();
  return editor;
}

function terminal(editor: Locator, id: string) {
  return editor.locator(`[data-line-connection-point][data-line-terminal="${id}"]`);
}

function sameNet(graph: CircuitTopology, ...terminals: string[]) {
  return netlist(graph).some(net => terminals.every(terminal => net.includes(terminal)));
}

async function savedLine(page: Page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key)!).circuit as TopologyLabDocument, lineArchive);
}

async function exportedLc(page: Page) {
  const [, download] = await Promise.all([page.locator("[data-lc-export]").click(), page.waitForEvent("download")]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as TopologyLabDocument;
}

test("N01 and S01: parallel capacitors on a line with an input resistor collapse in one user action and calculate", async ({ page }, info) => {
  const editor = await openLine(page, "single");
  const before = await savedLine(page);
  await editor.locator('[data-line-palette="c"]').click();
  await terminal(editor, "C1:a").click();
  await terminal(editor, "C1:b").click();

  await expect(editor.locator('[data-line-kind="c"]')).toHaveCount(1);
  const defaultFarad = Number(parts.c.parameters.farad);
  await expect.poll(async () => (await savedLine(page)).topology.components.find(part => part.kind === "c")?.parameters.farad)
    .toBeCloseTo(2e-6 + defaultFarad, 12);
  await expect(page.locator("[data-line-a-model-error]")).toHaveCount(0);
  await page.locator("[data-line-a-undo]").click();
  await expect.poll(() => savedLine(page)).toEqual(before);
  await page.locator("[data-line-a-redo]").click();
  await editor.screenshot({ path: info.outputPath("parallel-capacitors.png"), animations: "disabled" });
  await page.locator("[data-line-a-play]").click();
  await expect(page.locator("[data-line-a-results]")).toHaveAttribute("data-calculation-ready", "true");
});

test("G03, G04 and UI01: one pair of terminal clicks adds a parallel coil and Esc cancels an unfinished edit", async ({ page }, info) => {
  const editor = await openLine(page, "single");
  const before = await savedLine(page);
  await editor.locator('[data-line-palette="l"]').click();
  await expect(editor.locator(legacyMarkers)).toHaveCount(0);
  const first = terminal(editor, "R1:a");
  const second = terminal(editor, "R1:b");
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  expect(await first.getAttribute("data-line-net")).not.toBe(await second.getAttribute("data-line-net"));
  await first.click();
  await page.keyboard.press("Escape");
  await expect(editor.locator("[data-line-point-selected]")).toHaveCount(0);
  await expect.poll(() => savedLine(page)).toEqual(before);

  const palette = editor.locator('[data-line-palette="l"]');
  if (await palette.getAttribute("aria-pressed") !== "true") await palette.click();
  await first.click();
  await expect(first).toHaveAttribute("data-line-point-selected", /^(true)?$/);
  await editor.screenshot({ path: info.outputPath("point-selection.png"), animations: "disabled" });
  await second.press("Enter");
  await expect(editor.locator('[data-line-glyph="L1"]')).toBeVisible();
  const after = (await savedLine(page)).topology;
  const coil = after.components.find(part => part.id === "L1")!;
  const [a, b] = coil.terminals;
  expect(sameNet(after, a, "R1:a") && sameNet(after, b, "R1:b")).toBe(true);
  expect(sameNet(after, "R1:a", "R1:b")).toBe(false);
});

test("G01, G02 and N01: separate terminal buttons share the three-way net and insert only into the selected branch", async ({ page }, info) => {
  const editor = await openLine(page, "compound");
  await expect(page.locator("[data-line-a-model-error]")).toHaveCount(0);
  await expect(editor.locator('[data-line-glyph="C1"]')).toHaveAttribute("data-line-rotation", /^-?90$/);
  await editor.locator('[data-line-palette="c"]').click();
  const pins = [terminal(editor, "TL1:b"), terminal(editor, "R2:a"), terminal(editor, "C1:a")];
  const ids = await Promise.all(pins.map(pin => pin.getAttribute("data-line-connection-point")));
  expect(ids.every(Boolean)).toBe(true);
  expect(new Set(ids).size).toBe(3);
  const names = await Promise.all(pins.map(pin => pin.getAttribute("data-line-net")));
  expect(names.every(Boolean)).toBe(true);
  expect(new Set(names).size).toBe(1);
  const boxes = await Promise.all(pins.map(pin => pin.boundingBox()));
  expect(boxes.every(Boolean)).toBe(true);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i]!, b = boxes[j]!;
    expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
  }
  await editor.screenshot({ path: info.outputPath("compound-load.png"), animations: "disabled" });
  await pins[1].click();
  await pins[1].click();
  await expect(editor.locator('[data-line-glyph="C3"]')).toBeVisible();
  const graph = (await savedLine(page)).topology;
  expect(sameNet(graph, "TL1:b", "C1:a")).toBe(true);
  expect(sameNet(graph, "R2:a", "L1:a")).toBe(false);
  expect(sameNet(graph, "R2:b", "L1:a")).toBe(true);
  expect(sameNet(graph, "TL1:b", "R2:a")).toBe(false);
  const inserted = graph.components.find(part => part.id === "C3")!;
  expect(inserted.terminals.some(pin => sameNet(graph, pin, "TL1:b"))).toBe(true);
  expect(inserted.terminals.some(pin => sameNet(graph, pin, "R2:a"))).toBe(true);
});

test("G04–G06 and N02: an open LC branch retains its ports and only the wire action restores its contribution", async ({ page }, info) => {
  await page.goto(lcRoute);
  const editor = page.locator(editorSelector);
  await expect(page.locator('[data-lc-experiment][data-ready="true"]')).toBeVisible();
  await uploadJson(page, "[data-lc-import]", brokenLcFixture());
  const formula = page.locator("[data-lc-formula]");
  await expect(formula).toContainText("(3q) / (1)");
  const before = await exportedLc(page);
  expect(sameNet(before.topology, "C1:b", "P1:b")).toBe(false);
  await expect(editor.locator("[data-lc-port-terminal]")).toHaveCount(2);
  await editor.screenshot({ path: info.outputPath("lc-open-branch.png"), animations: "disabled" });

  const first = terminal(editor, "C1:b");
  const second = terminal(editor, "P1:b");
  await first.click();
  await second.click();
  await expect(formula).not.toContainText("(3q) / (1)");
  const after = await exportedLc(page);
  expect(sameNet(after.topology, "C1:b", "P1:b", "L3:b")).toBe(true);
  expect(after.topology.components).toEqual(before.topology.components);

  await page.locator("[data-lc-undo]").click();
  await expect(formula).toContainText("(3q) / (1)");
  expect(await exportedLc(page)).toEqual(before);
  await page.locator("[data-lc-redo]").click();
  expect(await exportedLc(page)).toEqual(after);
  await uploadJson(page, "[data-lc-import]", { kind: "electrotutor-topology-lab", schemaVersion: -1 });
  await expect(page.locator('[data-lc-notice="error"]')).toBeVisible();
  expect(await exportedLc(page)).toEqual(after);
});

test("D01: capacitor impulse names the affected components, locates the fault and clears for a compatible voltage", async ({ page }, info) => {
  await page.goto(lineRoute);
  const editor = page.locator(editorSelector);
  await expect(editor.locator('[data-line-glyph="TL1"]')).toBeVisible();
  await uploadJson(page, "[data-line-a-import]", switchedCapacitorFixture(-2));
  await expect(editor.locator('[data-line-glyph="C2"]')).toBeVisible();
  await page.locator("[data-line-a-play]").click();

  const diagnostic = page.locator('.line-a-calculation-error[data-circuit-diagnostic="graph-capacitor-voltage-impulse"]');
  for (const expected of ["K1", "E1", "C2", "(t=0+)", `t = ${formatEngineeringValue(0, "s", "ru")}`, "Добавьте последовательное сопротивление",
    formatEngineeringValue(-2, "V", "ru"), formatEngineeringValue(10, "V", "ru"), formatEngineeringValue(24e-6, "C", "ru")]) {
    await expect(diagnostic).toContainText(expected);
  }
  await diagnostic.getByRole("button").click();
  const highlighted = editor.locator('[data-circuit-diagnostic-element="true"]');
  await expect(highlighted).toHaveCount(3);
  const affected = await highlighted.evaluateAll(nodes => nodes.map(node => node.getAttribute("data-line-glyph")).sort());
  expect(affected).toEqual(["C2", "E1", "K1"]);
  await expect(editor.locator(':focus[data-line-component="C2"],:focus[data-line-component="E1"],:focus[data-line-component="K1"]')).toHaveCount(1);
  await editor.screenshot({ path: info.outputPath("capacitor-impulse-located.png"), animations: "disabled" });

  await uploadJson(page, "[data-line-a-import]", switchedCapacitorFixture(10));
  await expect(highlighted).toHaveCount(0);
  await page.locator("[data-line-a-play]").click();
  await expect(page.locator("[data-line-a-results]")).toHaveAttribute("data-calculation-ready", "true");
  await expect(diagnostic).toHaveCount(0);
});
