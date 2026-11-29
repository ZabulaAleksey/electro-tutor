import { expect, it } from "vitest";
import { defaultCircuitSettings, parseCircuit, serializeCircuit } from "./document";
import { demoDrawing, emptyDrawing, placeComponent, placeLine } from "./drawing";
import { routeDrawing } from "./routing";
import { netlist } from "./topology";
import { parseTopologyLabDocument } from "./topology-session";

const terminal = (terminalId: string) => ({ kind: "terminal", terminalId } as const);

it("adds a geometric branch and inserts into exactly the selected terminal", async () => {
  const { connectDrawingPoints } = await import("./drawing-point-connection");
  const drawing = { ...demoDrawing(), extension: { adapter: "archive", data: { lines: ["TL9"] } } };
  const routing = routeDrawing(drawing);
  const before = serializeCircuit(drawing, defaultCircuitSettings);
  const from = terminal("R1:a"), to = terminal("R1:b");
  const parallel = connectDrawingPoints(drawing, routing, { first: from, second: to, kind: "l" });
  expect(parallel.routing.unrouted).toEqual([]);
  expect(parallel.drawing.extension).toBe(drawing.extension);
  const parallelNets = netlist(parallel.drawing.topology);
  expect(parallelNets.find(net => net.includes(from.terminalId))).toContain("L2:a");
  expect(parallelNets.find(net => net.includes(to.terminalId))).toContain("L2:b");
  expect(parallel.drawing.positions.R1).toBe(drawing.positions.R1);
  const series = connectDrawingPoints(drawing, routing, { first: to, second: to, kind: "c" });
  const seriesNets = netlist(series.drawing.topology);
  expect(series.routing.unrouted).toEqual([]);
  expect(seriesNets.find(net => net.includes("R1:b"))).toEqual(["C2:a", "R1:b"]);
  expect(seriesNets.find(net => net.includes("L1:a"))).toEqual(["C2:b", "L1:a"]);
  expect(serializeCircuit(drawing, defaultCircuitSettings)).toBe(before);
  expect(() => connectDrawingPoints(drawing, routing, {
    first: to, second: terminal("L1:a"), kind: "c",
  })).toThrow("same-net-branch");
});

it("projects a wire tap onto the conductor and connecting points already on one net is a no-op", async () => {
  const { connectDrawingPoints, listDrawingConnectionPoints } = await import("./drawing-point-connection");
  const drawing = placeComponent(demoDrawing(), "c", { x: 390, y: 260 });
  const routing = routeDrawing(drawing);
  const tap = listDrawingConnectionPoints(drawing, routing).find(point => point.id === "wire:W1")!;
  expect(tap).toBeDefined();
  const complete = connectDrawingPoints(drawing, routing, { first: tap.target, second: terminal("C2:a") });
  const junction = complete.drawing.topology.junctions[0];
  expect(complete.drawing.junctionPositions[junction]).toEqual(tap.anchor);
  expect(complete.drawing.topology.wires.find(({ id }) => id === "W1")).toMatchObject({ to: junction });
  expect(netlist(complete.drawing.topology).find(net => net.includes("C2:a"))).toEqual(
    ["C2:a", "R1:a", "V1:b", junction].sort(),
  );
  expect(connectDrawingPoints(complete.drawing, complete.routing, {
    first: terminal("C2:a"), second: terminal("R1:a"),
  }).drawing).toBe(complete.drawing);
});

it("writes folded provenance only when needed and preserves the legacy Drawing archive payload", async () => {
  const { connectDrawingPoints } = await import("./drawing-point-connection");
  const drawing = { ...demoDrawing(), extension: { adapter: "archive", data: { draft: [1, 2] } } };
  const result = connectDrawingPoints(drawing, routeDrawing(drawing), { first: terminal("C1:a"), second: terminal("C1:b"), kind: "c" });
  expect(result.drawing.topology.components.map(({ id }) => id)).toEqual(drawing.topology.components.map(({ id }) => id));
  expect(result.drawing.topology.components.find(({ id }) => id === "C1")?.parameters.farad).toBeCloseTo(.0002, 14);
  expect(result.drawing.positions).toEqual(drawing.positions);
  const serialized = serializeCircuit(result.drawing, defaultCircuitSettings);
  expect(JSON.parse(serialized).schemaVersion).toBe(3);
  const restored = parseCircuit(serialized);
  expect(restored.drawing.extension).toEqual(drawing.extension);
  expect(restored.drawing.equivalents?.[0].steps[0].members.map(({ id }) => id)).toEqual(["C1", "C2"]);
  expect(serializeCircuit(restored.drawing, restored.settings)).toBe(serialized);
});

it("accepts explicit positive RLGC and signed endpoint histories across both drawing formats", () => {
  const drawing = placeLine(emptyDrawing(), { x: 90, y: 100 }, { x: 220, y: 100 });
  const old = drawing.topology.components[0];
  expect(old.parameters).not.toHaveProperty("conductanceSiemensM");
  const parameters = {
    ...old.parameters, inductanceHenryM: .000001, capacitanceFaradM: .000000001, conductanceSiemensM: 0,
    initialVoltageLeftV: -3, initialVoltageRightV: 2, initialCurrentLeftA: -.2, initialCurrentRightA: 0,
  };
  const topology = { ...drawing.topology, components: [{ ...old, parameters }] };
  const text = serializeCircuit({ ...drawing, topology }, defaultCircuitSettings);
  expect(parseCircuit(text).drawing.topology.components[0].parameters).toEqual(parameters);
  const archive = { kind: "electrotutor-topology-lab", schemaVersion: 1, topology, observedEndpoints: [], attachmentSides: [] };
  expect(parseTopologyLabDocument(JSON.stringify(archive)).topology.components[0].parameters).toEqual(parameters);
  for (const bad of [{ inductanceHenryM: 0 }, { capacitanceFaradM: -1 }, { conductanceSiemensM: -1 }]) {
    const edited = { ...topology, components: [{ ...old, parameters: { ...parameters, ...bad } }] };
    expect(() => parseCircuit(serializeCircuit({ ...drawing, topology: edited }, defaultCircuitSettings))).toThrow("invalid-parameter");
  }
});

it("keeps a floating pair of branch attachment nets even when the new device could merge around the loop", async () => {
  const { connectDrawingPoints } = await import("./drawing-point-connection");
  const { wireDrawing } = await import("./drawing");
  let drawing = placeComponent(emptyDrawing(), "r", { x: 120, y: 150 });
  drawing = placeComponent(drawing, "l", { x: 280, y: 150 });
  drawing = placeComponent(drawing, "c", { x: 440, y: 150 });
  drawing = wireDrawing(wireDrawing(drawing, "R1:b", "L1:a"), "L1:b", "C1:a");
  const routing = routeDrawing(drawing);
  for (const end of ["C1:a", "C1:b"]) {
    const result = connectDrawingPoints(drawing, routing, { first: terminal("R1:a"), second: terminal(end), kind: "r" });
    expect(result.componentId).toBe("R2");
    expect(result.drawing.topology.wires).toEqual(expect.arrayContaining([...drawing.topology.wires]));
    const nets = netlist(result.drawing.topology);
    expect(nets.find(net => net.includes("R1:a"))).toContain("R2:a");
    expect(nets.find(net => net.includes(end))).toContain("R2:b");
    expect(result.routing.unrouted).toEqual([]);
  }
});

it("keeps distinct hit areas for the archived line terminal and junction beside it", async () => {
  const { listDrawingConnectionPoints } = await import("./drawing-point-connection");
  const { transientCircuitMode } = await import("../transient/circuit-mode");
  const { drawing, routing } = parseCircuit(transientCircuitMode.createDefaultDocument());
  const before = serializeCircuit(drawing, defaultCircuitSettings);
  const markers = listDrawingConnectionPoints(drawing, routing);
  const line = markers.find(marker => marker.id === "terminal:TL1:a")!;
  const junction = markers.find(marker => marker.id === "junction:junction5")!;
  expect(line).toBeDefined();
  expect(junction).toBeDefined();
  expect(Math.hypot(line.marker.x - junction.marker.x, line.marker.y - junction.marker.y)).toBeGreaterThanOrEqual(20);
  expect(junction.anchor).toEqual(drawing.junctionPositions.junction5);
  expect(serializeCircuit(drawing, defaultCircuitSettings)).toBe(before);
});

it("copies signed and scheduled parameters to an isolated draft then attaches the same Drawing part", async () => {
  const { connectDrawingPoints, copyDetachedDrawingComponent } = await import("./drawing-point-connection");
  const original = demoDrawing();
  const parameters = { ohm: 150, changeAtS: 0.002, nextOhm: 200 };
  const drawing = { ...original, topology: { ...original.topology, components: original.topology.components.map(part =>
    part.id === "R1" ? { ...part, parameters } : part) } };
  const copied = copyDetachedDrawingComponent(drawing, "R1", { x: 220, y: 260 });
  const loose = copied.topology.components.find(({ id }) => id === "R2")!;
  expect(loose.parameters).toEqual(parameters);
  expect(netlist(copied.topology).filter(net => net.some(id => loose.terminals.includes(id)))).toEqual([["R2:a"], ["R2:b"]]);
  const placed = connectDrawingPoints(copied, routeDrawing(copied), {
    first: terminal("L1:a"), second: terminal("L1:b"), detachedComponentId: loose.id,
  });
  expect(placed.componentId).toBe("R2");
  expect(placed.drawing.topology.components.find(({ id }) => id === "R2")).toEqual(loose);
  expect(placed.routing.unrouted).toEqual([]);
  const nets = netlist(placed.drawing.topology);
  expect(nets.find(net => net.includes("L1:a"))).toContain("R2:a");
  expect(nets.find(net => net.includes("L1:b"))).toContain("R2:b");
  expect(copied.topology.wires).toEqual(drawing.topology.wires);
});

it("routes a true same-terminal insertion when the old junction occupied the line pin's escape", async () => {
  const { connectDrawingPoints } = await import("./drawing-point-connection");
  const { transientCircuitMode } = await import("../transient/circuit-mode");
  const { drawing, routing } = parseCircuit(transientCircuitMode.createDefaultDocument());
  const point = terminal("TL1:a");
  const result = connectDrawingPoints(drawing, routing, { first: point, second: point, kind: "r" });
  expect(result.componentId).toBeDefined();
  expect(result.routing.unrouted).toEqual([]);
  const nets = netlist(result.drawing.topology);
  expect(nets.find(net => net.includes("TL1:a"))).toEqual([result.componentId + ":b", "TL1:a"].sort());
  expect(nets.find(net => net.includes("junction5"))).toEqual([result.componentId + ":a", "input:b", "junction5"].sort());
  for (const [id, position] of Object.entries(drawing.positions)) expect(result.drawing.positions[id]).toEqual(position);
});

it("does not fold a parallel resistor whose archive event explicitly observes the installed terminals", async () => {
  const { connectDrawingPoints } = await import("./drawing-point-connection");
  const drawing = demoDrawing();
  const routing = routeDrawing(drawing);
  const request = { first: terminal("R1:a"), second: terminal("R1:b"), kind: "r" as const };
  const folded = connectDrawingPoints(drawing, routing, request);
  expect(folded.drawing.equivalents?.[0].componentId).toBe("R1");
  const unchanged = connectDrawingPoints(drawing, routing, { ...request, observedEndpoints: ["R1:a", "R1:b"] });
  expect(unchanged.componentId).toBe("R2");
  expect(unchanged.drawing.topology.components.find(part => part.id === "R1")).toEqual(
    drawing.topology.components.find(part => part.id === "R1"),
  );
  expect(unchanged.drawing.equivalents).toBeUndefined();
  expect(unchanged.routing.unrouted).toEqual([]);
});
