import { expect, it } from "vitest";
import { defaultCircuitSettings, parseCircuit, serializeCircuit } from "../circuit/document";
import { connectTopologyPoints } from "../circuit/topology-point-connection";
import { archivedAnchors, networkToCircuit } from "./circuit-archive";
import { simulateGraphNetwork } from "./graph-network";
import { projectEmbeddedLineGraph, readLineArchive } from "./line-archive-document";
import { at, DEFAULT_NETWORK, simulateNetwork } from "./network";

it("preserves archived common return and matched terminal waves in the mounted graph", () => {
  const model = { ...DEFAULT_NETWORK, source: { ...DEFAULT_NETWORK.source, resistanceOhm: 50 },
    load: { id: "R1", kind: "r" as const, value: 50 } };
  const drawing = networkToCircuit(model);
  const graph = projectEmbeddedLineGraph(serializeCircuit(drawing, defaultCircuitSettings), model.durationS, []);
  const reference = archivedAnchors(drawing)!.reference;
  expect(graph.portNets.every(port => graph.nets[port.b].includes(reference))).toBe(true);
  const run = simulateGraphNetwork(graph);
  const referenceRun = simulateNetwork(model);
  for (const position of [0, 200_000, 1_000_000]) for (const time of [.004, .0051, .014]) {
    const actual = at(run, position, time);
    const expected = at(referenceRun, position, time);
    expect(actual.u).toBeCloseTo(expected.u, 10);
    expect(actual.i).toBeCloseTo(expected.i, 10);
  }
  expect(run.maxResidual).toBeLessThan(1e-12);
});

it("round-trips the point-mounted v5 archive and computes a capacitive branch using the real return", () => {
  const model = { ...DEFAULT_NETWORK, source: { ...DEFAULT_NETWORK.source, resistanceOhm: 50 },
    load: { id: "R1", kind: "r" as const, value: 50 } };
  const drawing = networkToCircuit(model);
  const cap = { id: "C1", kind: "c", parameters: { farad: 5e-6, initial: 0 }, terminals: ["C1:a", "C1:b"] };
  const connection = connectTopologyPoints(drawing.topology, {
    first: { kind: "terminal", terminalId: "R1:a" }, second: { kind: "terminal", terminalId: "R1:b" }, component: cap,
  });
  const circuit = serializeCircuit({ ...drawing, topology: connection.topology,
    positions: { ...drawing.positions, C1: { x: 300, y: 280, rotation: 0 } },
  }, defaultCircuitSettings);
  const archive = readLineArchive(JSON.stringify({ schema: "electrotutor-line-v5", model, circuit, pointMounted: true }));
  expect(archive.pointMounted).toBe(true);
  expect(archive.model).toEqual(model);
  expect(parseCircuit(archive.circuit).drawing.extension).toEqual(drawing.extension);
  const run = simulateGraphNetwork(projectEmbeddedLineGraph(archive.circuit, model.durationS, []), { resolution: 1200 });
  expect(Math.abs(at(run, 1e6, .004).u)).toBeLessThan(8 * Number.EPSILON * model.source.voltageV);
  // Matched source absorbs reflections. R1 in parallel with the 50 Ω line gives τ = 25 Ω · 5 μF.
  const expected = 50 * (1 - Math.exp(-.0005 / (25 * 5e-6)));
  expect(Math.abs(at(run, 1e6, .0055).u - expected)).toBeLessThan(.025);
  expect(run.maxResidual).toBeLessThan(1e-10);
});

it("keeps repeated coincident and distinct events from an archived load after mounting", () => {
  const model = { ...DEFAULT_NETWORK, source: { ...DEFAULT_NETWORK.source, resistanceOhm: 50 },
    load: { id: "load", kind: "r" as const, value: 50 },
    events: [
      { id: "step1", kind: "resistance" as const, target: "load", atS: .008, value: 200 },
      { id: "step2", kind: "resistance" as const, target: "load", atS: .008, value: 100 },
      { id: "step3", kind: "resistance" as const, target: "load", atS: .013, value: 25 },
    ],
  };
  const drawing = networkToCircuit(model);
  const mounted = serializeCircuit(drawing, defaultCircuitSettings);
  const run = simulateGraphNetwork(projectEmbeddedLineGraph(mounted, model.durationS, []));
  const reference = simulateNetwork(model);
  for (const [t, expectedU] of [[.007, 50], [.009, 200 / 3], [.014, 100 / 3]]) {
    const sample = at(run, 1e6, t);
    expect(sample.u).toBeCloseTo(expectedU, 10);
    expect(sample.u).toBeCloseTo(at(reference, 1e6, t).u, 10);
    expect(sample.i).toBeCloseTo(at(reference, 1e6, t).i, 10);
  }
});

it.each([undefined,"{broken"])("rejects mounted archives with an absent or broken authoritative circuit", circuit => {
  const archive = {schema:"electrotutor-line-v5",model:DEFAULT_NETWORK,pointMounted:true,circuit};
  expect(()=>readLineArchive(JSON.stringify(archive))).toThrow("invalid-document");
  expect(()=>readLineArchive(JSON.stringify(archive),true)).toThrow("invalid-document");
  const legacy = readLineArchive(JSON.stringify({...archive,pointMounted:false}));
  expect(legacy.model).toEqual(DEFAULT_NETWORK);
});
