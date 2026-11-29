import { describe, expect, it } from "vitest";
import { type CircuitComponent, type CircuitTopology } from "../circuit/topology";
import { lineExperimentSimulationModel, newLineExperiment, readLineExperiment } from "./line-experiment";
import { graphNetworkFromTopology, GraphSimulationError, simulateGraphNetwork } from "./graph-network";
import { at, historyValue, simulateNetwork } from "./network";

const lossless = { lengthM: 1e6, velocityMS: 2e8, impedanceOhm: 50 };
const delay = lossless.lengthM / lossless.velocityMS;
const durationS = 0.014;
const launchVoltage = 10;
const parallelCapacitance = 5e-6;

function element(id: string, kind: string, parameters: CircuitComponent["parameters"]): CircuitComponent {
  return { id, kind, terminals: [id + ":a", id + ":b"], parameters };
}

function network(mixed: boolean, closeAt = 0): CircuitTopology {
  const components = [
    element("E1", "voltage", { voltageV: launchVoltage }),
    element("K1", "switch", { closed: false, closes: true, atS: closeAt }),
    element("R1", "r", { ohm: lossless.impedanceOhm }),
    { id: "TL1", kind: "line", terminals: ["TL1:in", "TL1:out", "TL1:return-in", "TL1:return-out"], parameters: lossless },
    element("C1", "c", { farad: parallelCapacitance }),
    element("C2", "c", { farad: parallelCapacitance }),
    ...(mixed ? [element("R2", "r", { ohm: 800 / 3 }), element("L1", "l", { henry: 2 / 15 })] : []),
  ];
  const pairs = [
    ["E1:a", "K1:a"], ["K1:b", "R1:a"], ["R1:b", "TL1:in"], ["E1:b", "TL1:return-in"],
    ["TL1:out", "C1:a"], ["TL1:return-out", "C1:b"], ["TL1:return-out", "C2:b"],
    ...(mixed ? [["TL1:out", "R2:a"], ["R2:b", "L1:a"], ["L1:b", "C2:a"]] : [["TL1:out", "C2:a"]]),
  ];
  return { components, junctions: [], wires: pairs.map(([from, to], index) => ({ id: "W" + (index + 1), from, to })) };
}

function runNetwork(topology: CircuitTopology, resolution: number) {
  const baseline = newLineExperiment();
  const model = lineExperimentSimulationModel({ ...baseline.circuit, topology }, durationS);
  if ("kind" in model) return simulateGraphNetwork(model, { reportDevices: true, resolution });
  return simulateNetwork(model, { reportDevices: true, resolution });
}

describe("characteristic graph load N01", () => {
  it("loads the old two-pin line archive and computes the same mixed RLC at its implicit return", () => {
    const original = network(true);
    const topology = { ...original,
      components: original.components.map(part => part.kind === "line" ? { ...part, terminals: part.terminals.slice(0,2) } : part),
      wires: original.wires.filter(wire => wire.to !== "TL1:return-in").map(wire =>
        wire.from === "TL1:return-out" ? { ...wire, from: "E1:b" } : wire),
    };
    const document = newLineExperiment();
    const loaded = readLineExperiment(JSON.stringify({ ...document, circuit: { ...document.circuit, topology } }));
    const legacy = lineExperimentSimulationModel(loaded.circuit,durationS);
    expect("kind" in legacy).toBe(true);
    if (!("kind" in legacy)) throw Error("Expected the characteristic graph");
    const result = at(simulateGraphNetwork(legacy,{resolution:260}),lossless.lengthM,.006);
    const y = Math.exp(-1);
    const voltage = launchVoltage * (1 - y + 3*y**2 - 3*y**3);
    expect(Math.abs(result.u-voltage)).toBeLessThan(.003);
    expect(Math.abs(result.i-(launchVoltage-voltage)/50)).toBeLessThan(.003/50);
  });

  it("charges the two parallel capacitors only after the one-way delay", () => {
    const run = runNetwork(network(false), 200);
    expect(at(run, lossless.lengthM, delay - 0.00005).u).toBeCloseTo(0, 10);
    for (const offset of [0.0005, 0.001, 0.002, 0.004]) {
      const u = launchVoltage * (1 - Math.exp(-offset / (lossless.impedanceOhm * 2 * parallelCapacitance)));
      const actual = at(run, lossless.lengthM, delay + offset);
      expect(Math.abs(actual.u - u)).toBeLessThan(0.003);
      expect(Math.abs(actual.i - (launchVoltage - u) / 50)).toBeLessThan(0.003 / 50);
    }
  });

  it("matches an independently integrated first-order RL termination in both terminal orientations", () => {
    const resistance=50,inductance=.025;
    for(const reversed of [false,true]){
      const baseline=network(false);
      const coil=element("L1","l",{henry:inductance});
      const [signal,reference]=reversed?[coil.terminals[1],coil.terminals[0]]:coil.terminals;
      const topology={...baseline,components:[...baseline.components.filter(part=>part.kind!=="c"),coil],
        wires:[...baseline.wires.filter(wire=>!wire.to.startsWith("C")),{id:"wireRL1",from:"TL1:out",to:signal},
          {id:"wireRL2",from:"TL1:return-out",to:reference}]};
      const run=simulateGraphNetwork(graphNetworkFromTopology(topology,durationS),{reportDevices:true,resolution:260});
      expect(at(run,lossless.lengthM,delay-1e-7).i).toBeCloseTo(0,12);
      for(const elapsed of [.0001,.0005,.001,.004]){
        const t=delay+elapsed,decay=Math.exp(-resistance*elapsed/inductance);
        const expectedI=launchVoltage/resistance*(1-decay),expectedU=launchVoltage*decay;
        const value=at(run,lossless.lengthM,t);
        expect(Math.abs(value.u-expectedU)).toBeLessThan(.002);
        expect(Math.abs(value.i-expectedI)).toBeLessThan(4e-5);
        expect(Math.abs(historyValue(run.deviceTraces!.L1.current,t,true)-(reversed?-1:1)*expectedI)).toBeLessThan(4e-5);
      }
      expect(run.maxResidual).toBeLessThan(1e-10);
    }
  });

  it("matches the independent C1 parallel R2–L1–C2 time solution after a delayed closure", () => {
    const closeAt = 0.00093;
    const arrival = closeAt + delay;
    const topology = network(true, closeAt);
    const coarse = runNetwork(topology, 130);
    const fine = runNetwork(topology, 260);
    expect(at(fine, lossless.lengthM, arrival - 0.00005).u).toBeCloseTo(0, 10);
    let coarseError = 0;
    let fineError = 0;
    for (const offset of [0.0005, 0.001, 0.002, 0.004]) {
      const time = arrival + offset;
      // In q=(t-arrival)/1 ms, the load ODE has poles -1, -2, -3.
      // With matched R1 the line end is precisely a 10 V Thevenin source
      // through 50 ohms. v2=(1-exp(-q))^3 and i=C2*dv2/dt.
      const y = Math.exp(-offset / 0.001);
      const v1 = launchVoltage * (1 - y + 3 * y ** 2 - 3 * y ** 3);
      const v2 = launchVoltage * (1 - y) ** 3;
      const branchI = launchVoltage / 50 * 0.75 * y * (1 - y) ** 2;
      const actual = at(fine, lossless.lengthM, time);
      coarseError += Math.abs(at(coarse, lossless.lengthM, time).u - v1);
      fineError += Math.abs(actual.u - v1);
      expect(Math.abs(actual.u - v1)).toBeLessThan(0.003);
      expect(Math.abs(actual.i - (launchVoltage - v1) / 50)).toBeLessThan(0.003 / 50);
      expect(Math.abs(historyValue(fine.deviceTraces!.C2.voltage, time, true) - v2)).toBeLessThan(0.003);
      expect(Math.abs(historyValue(fine.deviceTraces!.L1.current, time, true) - branchI)).toBeLessThan(1e-5);
    }
    expect(fineError).toBeLessThan(coarseError);
    expect(fine.maxResidual).toBeLessThan(1e-10);

    // From the independent Thevenin boundary, energy entering storage is
    // U1*(E-U1)/Z0 minus the power dissipated by R2. Midpoint products are
    // the discrete work terms consistent with trapezoidal C/L integration.
    const cap = fine.deviceTraces!.C1.voltage;
    const coil = fine.deviceTraces!.L1.current;
    let supplied = 0;
    for (let i = 1; i < cap.times.length; i++) {
      const h = cap.times[i] - cap.times[i - 1];
      if (cap.times[i] <= arrival || !h) continue;
      const u = (cap.values[i] + cap.values[i - 1]) / 2;
      const branchI = (coil.values[i] + coil.values[i - 1]) / 2;
      supplied += h * (u * (launchVoltage - u) / 50 - (800 / 3) * branchI ** 2);
    }
    expect(Math.abs(fine.deviceEnergy.values.at(-1)! - supplied)).toBeLessThan(1e-10);
  });
});


function floatingModel(components: CircuitComponent[], pairs: string[][]) {
  const line = {
    id: "TL1", kind: "line", terminals: ["TL1:in", "TL1:out", "TL1:return-in", "TL1:return-out"], parameters: lossless,
  };
  return graphNetworkFromTopology({
    components: [...components, line],
    junctions: [],
    wires: pairs.map(([from, to], index) => ({ id: "W" + (index + 1), from, to })),
  }, durationS);
}

function failure(run: () => unknown) {
  try {
    run();
  } catch (error) {
    if (error instanceof GraphSimulationError) return error;
    throw error;
  }
  throw Error("Expected a structured simulation failure");
}

it("reports a physical KCL residual and preserves the last good state near distinct events", () => {
  const first = .001, second = first + 1e-15;
  const model = floatingModel([
    element("E1", "voltage", { voltageV: 100 }),
    element("R1", "r", { ohm: 50, changeAtS: first, nextOhm: 70 }),
    element("R2", "r", { ohm: 50, changeAtS: second, nextOhm: 40 }),
    element("C1", "c", { farad: 5e-6 }),
  ], [["E1:a", "R1:a"], ["R1:b", "R2:a"], ["R2:b", "C1:a"], ["C1:b", "E1:b"]]);
  const problem = failure(() => simulateGraphNetwork(model));
  expect(problem.diagnostic).toMatchObject({ code: "graph-numerical-residual", category: "numerical",
    phase: "event", timeS: second, expected: 0, unit: "A" });
  expect(problem.diagnostic.elementIds).toContain("C1");
  expect(problem.diagnostic.measured).toBeGreaterThan(1e-10);
  expect(problem.partialRun?.completedS).toBe(first);
});

it("distinguishes an explicit opening at t=0 from a key that stays closed", () => {
  function fixture(initial: number, scheduled: boolean) {
    return floatingModel([
      element("L1","l",{henry:.01,initial}),
      element("K1","switch",{closed:true, closes:false, atS:0, scheduled}),
    ], [["L1:a","K1:a"],["L1:b","K1:b"]]);
  }
  expect(failure(()=>simulateGraphNetwork(fixture(2,true))).diagnostic).toMatchObject({
    code:"graph-inductor-current-impulse", phase:"t=0+", timeS:0, measured:2, expected:0,
    elementIds:expect.arrayContaining(["L1","K1"]),
  });
  expect(simulateGraphNetwork(fixture(0,true)).completedS).toBe(durationS);
  expect(simulateGraphNetwork(fixture(2,false)).completedS).toBe(durationS);
});

describe("instantaneous ideal graph constraints", () => {
  it("classifies incompatible retained capacitors through the experiment entry point", () => {
    const base = network(false);
    const topology: CircuitTopology = {
      ...base,
      components: base.components.filter(part => part.id !== "R1").map(part =>
        part.id === "C2" ? { ...part, parameters: { ...part.parameters, initial: 7 } } : part),
      wires: [
        ...base.wires.filter(wire => !wire.from.startsWith("R1:") && !wire.to.startsWith("R1:")),
        { id: "Wconnect", from: "K1:b", to: "TL1:in" },
      ],
    };
    expect(failure(() => runNetwork(topology, 200)).diagnostic).toMatchObject({
      code: "graph-capacitor-voltage-impulse",
      phase: "t=0-",
      elementIds: expect.arrayContaining(["C1", "C2"]),
    });
  });

  it("reports the signed capacitor charge impulse at closure and accepts matched storage voltage", () => {
    function circuit(initial: number) {
      return floatingModel([
        element("E1", "voltage", { voltageV: 10 }),
        element("K1", "switch", { closed: false, closes: true, atS: 0 }),
        element("C1", "c", { farad: 5e-6, initial }),
      ], [["E1:a", "K1:a"], ["K1:b", "C1:a"], ["C1:b", "E1:b"]]);
    }
    const error = failure(() => simulateGraphNetwork(circuit(-2)));
    expect(error.diagnostic).toMatchObject({
      code: "graph-capacitor-voltage-impulse", category: "impulse", phase: "t=0+",
      timeS: 0, unit: "V", measured: -2, expected: 10,
      elementIds: expect.arrayContaining(["E1", "K1", "C1"]),
      terminalIds: expect.arrayContaining(["C1:a", "C1:b"]),
      impulse: { unit: "C", value: expect.closeTo(60e-6, 11) },
    });
    const valid = simulateGraphNetwork(circuit(10), { reportDevices: true });
    expect(valid.diagnostics).toEqual([]);
    expect(valid.deviceTraces!.C1.voltage.values.at(-1)).toBe(10);
    expect(valid.deviceTraces!.C1.current.values.at(-1)).toBe(0);
  });

  it("retains the last pre-opening state unless an inductor has a free-current path", () => {
    const atS = 0.001;
    function circuit(initial: number, bypass: boolean) {
      return floatingModel([
        element("L1", "l", { henry: 0.01, initial }),
        element("K1", "switch", { closed: true, closes: false, atS }),
        ...(bypass ? [element("R1", "r", { ohm: 10 })] : []),
      ], [["L1:a", "K1:a"], ["L1:b", "K1:b"], ...(bypass ? [["L1:a", "R1:a"], ["L1:b", "R1:b"]] : [])]);
    }
    const error = failure(() => simulateGraphNetwork(circuit(2, false), { reportDevices: true }));
    expect(error.diagnostic).toMatchObject({
      code: "graph-inductor-current-impulse", category: "impulse", phase: "event", timeS: atS,
      unit: "A", measured: 2, expected: 0, elementIds: expect.arrayContaining(["K1", "L1"]),
      impulse: { unit: "V·s", value: -0.02 },
    });
    expect(error.partialRun?.completedS).toBe(atS);
    expect(error.partialRun?.deviceTraces!.L1.current.values.at(-1)).toBe(2);
    expect(simulateGraphNetwork(circuit(0, false)).diagnostics).toEqual([]);
    const valid = simulateGraphNetwork(circuit(2, true), { reportDevices: true, resolution: 250 });
    expect(valid.diagnostics).toEqual([]);
    expect(historyValue(valid.deviceTraces!.L1.current, atS + 0.001, true)).toBeCloseTo(2 / Math.E, 4);
    expect(historyValue(valid.deviceTraces!.L1.current, atS, true)).toBeCloseTo(2, 10);
  });

  it("distinguishes conflicting EMFs from nonunique current through equal sources", () => {
    function circuit(second: number) {
      return floatingModel([
        element("E1", "voltage", { voltageV: 10 }),
        element("E2", "voltage", { voltageV: second }),
        element("R1", "r", { ohm: 25 }),
      ], [["E1:a", "E2:a"], ["E1:b", "E2:b"], ["E1:a", "R1:a"], ["E1:b", "R1:b"]]);
    }
    expect(failure(() => simulateGraphNetwork(circuit(8))).diagnostic).toMatchObject({
      code: "graph-ideal-voltage-conflict", phase: "t=0+", measured: 8, expected: 10,
      elementIds: ["E1", "E2"],
    });
    const run = simulateGraphNetwork(circuit(10), { reportDevices: true });
    expect(run.deviceTraces!.R1.current.values.at(-1)).toBeCloseTo(0.4, 10);
    expect(run.deviceTraces!.E1).toBeUndefined();
    expect(run.deviceTraces!.E2).toBeUndefined();
    expect(run.diagnostics).toMatchObject([{
      code: "graph-nonunique-ideal-current", category: "nonunique", severity: "warning", elementIds: ["E1", "E2"],
    }]);
  });

  it("detects a current cut and keeps a shorted ideal current source observable", () => {
    const source = element("J1", "current", { currentA: 2 });
    const open = failure(() => simulateGraphNetwork(floatingModel([source], [])));
    expect(open.diagnostic).toMatchObject({
      code: "graph-ideal-current-balance", category: "contradiction", unit: "A", phase: "t=0+", elementIds: ["J1"],
    });
    expect(Math.abs(open.diagnostic.measured!)).toBe(2);
    const run = simulateGraphNetwork(floatingModel([source], [["J1:a", "J1:b"]]), { reportDevices: true });
    expect(run.deviceTraces!.J1.voltage.values.at(-1)).toBe(0);
    expect(run.deviceTraces!.J1.current.values.at(-1)).toBe(-2);
    expect(run.maxResidual).toBe(0);
  });

  it("uses a mathematical gauge for a floating loop with compatible stored current", () => {
    const parts = [
      element("L1", "l", { henry: 0.01, initial: 2 }),
      element("L2", "l", { henry: 0.02, initial: -2 }),
    ];
    const run = simulateGraphNetwork(floatingModel(parts, [["L1:a", "L2:a"], ["L1:b", "L2:b"]]), { reportDevices: true });
    expect(run.diagnostics).toEqual([]);
    expect(run.deviceTraces!.L1.current.values.at(-1)).toBeCloseTo(2, 10);
    expect(run.deviceTraces!.L2.current.values.at(-1)).toBeCloseTo(-2, 10);
    expect(run.deviceTraces!.L1.voltage.values.at(-1)).toBeCloseTo(0, 10);
    expect(run.deviceEnergy.values.at(-1)).toBeCloseTo((0.01 + 0.02) * 2 ** 2 / 2, 10);
  });
});


describe("multiport characteristic network", () => {
  it("propagates through a balanced unsimplifiable bridge and a separate second line", () => {
    const secondLine = { lengthM: 3e5, velocityMS: lossless.velocityMS, impedanceOhm: 50 };
    const components = [
      element("E1", "voltage", { voltageV: launchVoltage, resistanceOhm: 50 }),
      element("R1", "r", { ohm: 10 }), element("R2", "r", { ohm: 10 }),
      element("R3", "r", { ohm: 10 }), element("R4", "r", { ohm: 10 }),
      element("R5", "r", { ohm: 5 }), element("R6", "r", { ohm: 50 }),
      { id: "TL1", kind: "line", terminals: ["TL1:in", "TL1:out", "TL1:return-in", "TL1:return-out"], parameters: lossless },
      { id: "TL2", kind: "line", terminals: ["TL2:in", "TL2:out", "TL2:return-in", "TL2:return-out"], parameters: secondLine },
    ];
    const pairs = [
      ["E1:a", "TL1:in"], ["E1:b", "TL1:return-in"], ["TL1:return-out", "TL2:return-in"],
      ["TL1:out", "R1:a"], ["TL1:out", "R3:a"], ["R1:b", "R2:a"], ["R3:b", "R4:a"],
      ["R1:b", "R5:a"], ["R3:b", "R5:b"], ["R2:b", "TL2:in"], ["R4:b", "TL2:in"],
      ["TL2:out", "R6:a"], ["TL2:return-out", "R6:b"],
    ];
    const graph = { components, junctions: [], wires: pairs.map(([from, to], i) => ({ id: "W" + (i + 1), from, to })) };
    const run = runNetwork(graph, 100);
    const x = lossless.lengthM + secondLine.lengthM;
    const arrival = delay + secondLine.lengthM / secondLine.velocityMS;

    // Symmetry fixes the bridge midpoint voltages equal, so R5 carries zero
    // current even though the bridge cannot be reduced by series/parallel pairs.
    // Bridge resistance is (10+10) || (10+10) = 10 ohms.
    const expected = launchVoltage * 50 / (50 + 10 + 50);
    expect(run.method).toBe("exact-fronts");
    expect(at(run, x, arrival - 0.0001).u).toBe(0);
    expect(at(run, x, arrival + 0.0001).u).toBeCloseTo(expected, 10);
    expect(at(run, x, arrival + 0.0001).i).toBeCloseTo(expected / 50, 10);
    expect(historyValue(run.deviceTraces!.R5.current, arrival + 0.0001)).toBeCloseTo(0, 10);
  });

  it("passes current through a separate return-rail resistor without collapsing the four line pins", () => {
    const model = floatingModel([
      element("E1", "voltage", { voltageV: launchVoltage, resistanceOhm: 50 }),
      element("R1", "r", { ohm: 10 }),
      element("R2", "r", { ohm: 50 }),
    ], [
      ["E1:a", "TL1:in"], ["E1:b", "R1:b"], ["R1:a", "TL1:return-in"],
      ["TL1:out", "R2:a"], ["TL1:return-out", "R2:b"],
    ]);
    const run = simulateGraphNetwork(model, { reportDevices: true });
    const expectedI = launchVoltage / (50 + 10 + 50);
    expect(at(run, 0, 0.001).u).toBeCloseTo(expectedI * 50, 10);
    expect(at(run, lossless.lengthM, delay + 0.001).i).toBeCloseTo(expectedI, 10);
    expect(historyValue(run.deviceTraces!.R1.current, 0.001)).toBeCloseTo(expectedI, 10);
    expect(historyValue(run.deviceTraces!.R1.voltage, 0.001)).toBeCloseTo(expectedI * 10, 10);
  });

  it("reflects an open or a direct short using opposite signs and preserves the propagation delay", () => {
    for (const shorted of [false, true]) {
      const model = floatingModel([
        element("E1", "voltage", { voltageV: launchVoltage, resistanceOhm: 50 }),
      ], [["E1:a", "TL1:in"], ["E1:b", "TL1:return-in"],
        ...(shorted ? [["TL1:out", "TL1:return-out"]] : [])]);
      const run = simulateGraphNetwork(model);
      const before = at(run, 0, 2 * delay - 0.0001);
      const after = at(run, 0, 2 * delay + 0.0001);
      const end = at(run, lossless.lengthM, delay + 0.0001);
      expect(before.forward).toBeCloseTo(5, 13);
      expect(before.backward).toBe(0);
      expect(before.u).toBeCloseTo(5, 13);
      expect(before.i).toBeCloseTo(0.1, 13);
      expect(after.forward).toBeCloseTo(5, 10);
      expect(after.backward).toBeCloseTo(shorted ? -5 : 5, 10);
      expect(end.u).toBeCloseTo(shorted ? 0 : 10, 10);
      expect(end.i).toBeCloseTo(shorted ? 0.2 : 0, 10);
    }
  });
});


describe("graph constraint counterexamples", () => {
  it("reports capacitor charge redistribution and a charged capacitor shunted by an ideal key", () => {
    const cap = element("C1", "c", { farad: 5e-6, initial: 7 });
    const key = element("K1", "switch", { closed: false, closes: true, atS: 0 });
    const short = floatingModel([cap, key], [["C1:a", "K1:a"], ["C1:b", "K1:b"]]);
    expect(failure(() => simulateGraphNetwork(short)).diagnostic).toMatchObject({
      code: "graph-capacitor-voltage-impulse", elementIds: ["K1", "C1"], measured: 7, expected: 0,
      impulse: { value: expect.closeTo(-35e-6, 11), unit: "C" },
    });
    const otherCap = element("C2", "c", { farad: 10e-6, initial: -2 });
    const parallel = floatingModel([cap, otherCap, key], [
      ["C1:a", "K1:a"], ["C2:a", "K1:b"], ["C1:b", "C2:b"],
    ]);
    expect(failure(() => simulateGraphNetwork(parallel)).diagnostic).toMatchObject({
      code: "graph-capacitor-voltage-impulse", phase: "t=0+", measured: -2, expected: 7,
      elementIds: expect.arrayContaining(["K1", "C1", "C2"]),
    });
  });

  it("rejects the direct short of a nonzero ideal EMF and checks orientation in a source loop", () => {
    const source = element("E1", "voltage", { voltageV: -10 });
    const short = floatingModel([source], [["E1:a", "E1:b"]]);
    expect(failure(() => simulateGraphNetwork(short)).diagnostic).toMatchObject({
      code: "graph-ideal-voltage-conflict", elementIds: ["E1"], measured: -10, expected: 0,
    });
    const oppositeSource = element("E2", "voltage", { voltageV: 10 });
    const compatible = floatingModel([source, oppositeSource], [["E1:a", "E2:b"], ["E1:b", "E2:a"]]);
    const run = simulateGraphNetwork(compatible);
    expect(run.diagnostics).toMatchObject([{ code: "graph-nonunique-ideal-current" }]);
  });

  it("checks the signed current in a serial ideal-source cut", () => {
    function series(second: number) {
      return floatingModel([
        element("J1", "current", { currentA: 2 }),
        element("J2", "current", { currentA: second }),
        element("R1", "r", { ohm: 5 }),
      ], [["J1:b", "J2:a"], ["J2:b", "R1:a"], ["R1:b", "J1:a"]]);
    }
    expect(failure(() => simulateGraphNetwork(series(3))).diagnostic).toMatchObject({
      code: "graph-ideal-current-balance", elementIds: expect.arrayContaining(["J1", "J2"]),
    });
    const run = simulateGraphNetwork(series(2), { reportDevices: true });
    expect(run.deviceTraces!.R1.current.values.at(-1)).toBeCloseTo(-2, 10);
    expect(run.deviceTraces!.R1.voltage.values.at(-1)).toBeCloseTo(-10, 10);
    expect(run.deviceTraces!.J2).toBeUndefined();
  });

  it("identifies invalid component and line values and distinguishes an invalid resolution", () => {
    for (const lengthM of [Infinity, 0, -1]) {
      const line = { id: "TL1", kind: "line", terminals: ["TL1:in", "TL1:out", "TL1:inR", "TL1:outR"],
        parameters: { ...lossless, lengthM } };
      const invalid = failure(() => graphNetworkFromTopology({ components: [line], junctions: [], wires: [] }, durationS));
      expect(invalid.diagnostic).toMatchObject({ code: "graph-invalid-parameter", category: "parameter", elementIds: ["TL1"] });
    }
    const invalid = failure(() => floatingModel([element("R1", "r", { ohm: NaN })], []));
    expect(invalid.diagnostic).toMatchObject({ code: "graph-invalid-parameter", elementIds: ["R1"], phase: "editing" });
    const model = floatingModel([], []);
    expect(failure(() => simulateGraphNetwork(model, { resolution: -1 })).diagnostic).toMatchObject({
      code: "graph-invalid-resolution", phase: "editing", category: "parameter",
    });
  });
});


it("does not mistake a contradictory larger source-only cut for an inductor impulse", () => {
  const model = floatingModel([
    element("J1", "current", { currentA: 2 }),
    element("L1", "l", { henry: 0.01, initial: 1 }),
    element("L2", "l", { henry: 0.01, initial: -1 }),
    element("L3", "l", { henry: 0.01, initial: 1 }),
    element("L4", "l", { henry: 0.01, initial: -1 }),
  ], [["J1:a", "L1:a"], ["L1:a", "L2:a"], ["L1:b", "L2:b"],
    ["J1:b", "L3:a"], ["L3:a", "L4:a"], ["L3:b", "L4:b"]]);
  const error = failure(() => simulateGraphNetwork(model));
  expect(error.diagnostic).toMatchObject({ code: "graph-ideal-current-balance", phase: "t=0+", elementIds: ["J1"] });
  expect(Math.abs(error.diagnostic.measured!)).toBe(2);
});

it("reports an inductor impulse when a new ideal current requires changing its zero stored current", () => {
  const model = floatingModel([
    element("J1", "current", { currentA: 2 }),
    element("L1", "l", { henry: 0.01, initial: 0 }),
  ], [["J1:a", "L1:a"], ["J1:b", "L1:b"]]);
  expect(failure(() => simulateGraphNetwork(model)).diagnostic).toMatchObject({
    code: "graph-inductor-current-impulse", phase: "t=0+", elementIds: ["J1", "L1"],
    measured: 0, expected: 2, impulse: { value: 0.02, unit: "V·s" },
  });
});

function distributedFixture(
  parameters: CircuitComponent["parameters"],
  components: CircuitComponent[] = [],
  wires: string[][] = [],
  duration = durationS,
) {
  const line = {
    id: "TL1", kind: "line", terminals: ["TL1:in", "TL1:out", "TL1:return-in", "TL1:return-out"],
    parameters: { ...lossless, ...parameters },
  };
  return graphNetworkFromTopology({
    components: [...components, line],
    junctions: [],
    wires: wires.map(([from, to], index) => ({ id: "W" + (index + 1), from, to })),
  }, duration);
}

describe("distributed line initial state and RLGC", () => {
  const z = lossless.impedanceOhm;
  const length = lossless.lengthM;
  const l = z / lossless.velocityMS;
  const c = 1 / (z * lossless.velocityMS);

  it("propagates and attenuates both signs of an affine initial profile before any port echo", () => {
    const r = 25 / length;
    const model = distributedFixture({
      resistanceOhmM: r,
      initialVoltageLeftV: 10, initialVoltageRightV: 30,
      initialCurrentLeftA: 0.05, initialCurrentRightA: 0.25,
    }, [element("R1", "r", { ohm: z }), element("R2", "r", { ohm: z })], [
      ["R1:a", "TL1:in"], ["R1:b", "TL1:return-in"], ["R2:a", "TL1:out"], ["R2:b", "TL1:return-out"],
    ]);
    const run = simulateGraphNetwork(model, { resolution: 150 });
    const x = length / 2;
    expect(at(run, x, 0).u).toBeCloseTo(20, 11);
    expect(at(run, x, 0).i).toBeCloseTo(0.15, 11);
    const physicalDistance = length / 4;
    const factor = Math.exp(-(r / z) * physicalDistance);
    const f = (15 + z * 0.10) / 2 * factor;
    const b = (25 - z * 0.20) / 2 * factor;
    const before = at(run, x, delay / 4);
    expect(before.forward).toBeCloseTo(f, 11);
    expect(before.backward).toBeCloseTo(b, 11);
    expect(before.i).toBeCloseTo((f - b) / z, 11);
    const after = at(run, x, 3 * delay / 4);
    expect(after.u).toBeCloseTo(0, 11);
    expect(after.i).toBeCloseTo(0, 11);
  });

  it("agrees with independent DC telegrapher boundary relations when R/L differs from G/C", () => {
    const totalR = 25, totalG = 0.018;
    const sourceR = 50, loadR = 75;
    const model = distributedFixture({
      resistanceOhmM: totalR / length, conductanceSiemensM: totalG / length,
      inductanceHenryM: l, capacitanceFaradM: c,
    }, [element("E1", "voltage", { voltageV: 10, resistanceOhm: sourceR }), element("R1", "r", { ohm: loadR })], [
      ["E1:a", "TL1:in"], ["E1:b", "TL1:return-in"], ["R1:a", "TL1:out"], ["R1:b", "TL1:return-out"],
    ], 0.06);
    const run = simulateGraphNetwork(model, { resolution: 80 });
    const g = Math.sqrt(totalR * totalG);
    const A = Math.cosh(g), B = totalR / g * Math.sinh(g), C = totalG / g * Math.sinh(g);
    const expected = 10 / (A + B / loadR + sourceR * (C + A / loadR));
    const actual = at(run, length, model.durationS);
    expect(Math.abs(actual.u - expected)).toBeLessThan(0.01);
    expect(Math.abs(actual.i - expected / loadR)).toBeLessThan(0.01 / loadR);
    expect(run.maxResidual).toBeLessThan(1e-10);
  });

  it("matches signed modal frequency and decay of an isolated open non-Heaviside line", () => {
    const r = 25 / length, g = 0.018 / length;
    const model = distributedFixture({
      resistanceOhmM: r, conductanceSiemensM: g, inductanceHenryM: l, capacitanceFaradM: c,
      initialVoltageLeftV: 2, initialVoltageRightV: -2,
    }, [], [], 0.02);
    const coarse = simulateGraphNetwork(model, { resolution: 40 });
    const fine = simulateGraphNetwork(model, { resolution: 80 });
    const k = Math.PI / length;
    const a = r / l, b = g / c, decay = (a + b) / 2;
    const omega = Math.sqrt((k * lossless.velocityMS) ** 2 - ((a - b) / 2) ** 2);
    const amplitude = 16 / Math.PI ** 2;
    function error(run: typeof coarse) {
      let sum = 0;
      for (const t of [0.003, 0.007, 0.012]) {
        const scale = amplitude * Math.exp(-decay * t);
        const expectedU = scale * (Math.cos(omega * t) + (a - b) / (2 * omega) * Math.sin(omega * t));
        const expectedI = scale * k / (l * omega) * Math.sin(omega * t);
        let voltage = 0, current = 0;
        for (let j = 0; j < 400; j++) {
          const x = (j + 0.5) * length / 400;
          const actual = at(run, x, t);
          voltage += actual.u * Math.cos(k * x) / 200;
          current += actual.i * Math.sin(k * x) / 200;
        }
        sum += Math.abs(voltage - expectedU) + z * Math.abs(current - expectedI);
      }
      return sum;
    }
    expect(error(fine)).toBeLessThan(0.018);
    expect(error(fine)).toBeLessThan(error(coarse));
  });
});


it("preserves the far-port delay after an off-grid launch into non-Heaviside RLGC", () => {
  const { lengthM, velocityMS, impedanceOhm } = lossless;
  const closeAtS = 0.00093;
  const totalR = 25;
  const model = distributedFixture({
    resistanceOhmM: totalR / lengthM, conductanceSiemensM: 0,
  }, [
    element("E1", "voltage", { voltageV: 10, resistanceOhm: 50 }),
    element("K1", "switch", { closed: false, closes: true, atS: closeAtS }),
    element("R1", "r", { ohm: 75 }),
  ], [
    ["E1:a", "K1:a"], ["K1:b", "TL1:in"], ["E1:b", "TL1:return-in"],
    ["R1:a", "TL1:out"], ["R1:b", "TL1:return-out"],
  ]);
  const run = simulateGraphNetwork(model, { resolution: 60 });
  const arrival = closeAtS + lengthM / velocityMS;
  const before = at(run, lengthM, arrival - 1e-8);
  expect(before.u).toBeCloseTo(0, 11);
  expect(before.i).toBeCloseTo(0, 11);
  // The wavefront alone sees the high-frequency Z0, with exponential
  // front attenuation exp(-(R'/L'+G'/C')*length/(2v)).
  const expectedAtFront = 10 * impedanceOhm / (50 + impedanceOhm) *
    (2 * 75 / (75 + impedanceOhm)) * Math.exp(-totalR / (2 * impedanceOhm));
  const justArrived = at(run, lengthM, arrival);
  expect(Math.abs(justArrived.u - expectedAtFront) / expectedAtFront).toBeLessThan(0.012);
  expect(justArrived.i).toBeCloseTo(justArrived.u / 75, 11);
});

it("balances distributed field energy with the integral of physical R' and G' losses", () => {
  const { lengthM, velocityMS, impedanceOhm } = lossless;
  const L = impedanceOhm / velocityMS, C = 1 / (impedanceOhm * velocityMS);
  const R = 25 / lengthM, G = 0.018 / lengthM;
  const model = distributedFixture({
    resistanceOhmM: R, conductanceSiemensM: G,
    inductanceHenryM: L, capacitanceFaradM: C,
    initialVoltageLeftV: 2, initialVoltageRightV: -2,
  }, [], [], 0.02);
  const run = simulateGraphNetwork(model, { resolution: 80 });
  const spatialCells = 240, temporalSteps = 640;
  const dx = lengthM / spatialCells, dt = model.durationS / temporalSteps;
  function spatialIntegral(t: number, factorU: number, factorI: number) {
    let sum = 0;
    for (let j = 0; j < spatialCells; j++) {
      const { u, i } = at(run, (j + 0.5) * dx, t);
      sum += (factorU * u ** 2 + factorI * i ** 2) * dx;
    }
    return sum;
  }
  const initialEnergy = spatialIntegral(0, C / 2, L / 2);
  const endEnergy = spatialIntegral(model.durationS, C / 2, L / 2);
  let heat = 0;
  for (let j = 0; j < temporalSteps; j++) heat += spatialIntegral((j + 0.5) * dt, G, R) * dt;
  expect(initialEnergy).toBeCloseTo(C * 2 * lengthM / 3, 8);
  expect(endEnergy).toBeGreaterThan(0);
  expect(endEnergy).toBeLessThan(initialEnergy);
  expect(Math.abs(heat + endEnergy - initialEnergy) / initialEnergy).toBeLessThan(0.002);
  for (const t of [0, 0.003, 0.007, 0.016, 0.02]) {
    expect(at(run, 0, t).i).toBeCloseTo(0, 11);
    expect(at(run, lengthM, t).i).toBeCloseTo(0, 11);
  }
});


it("uses the legacy complementary coefficient when only L' or C' is overridden", () => {
  const { velocityMS, impedanceOhm } = lossless;
  const legacyL = impedanceOhm / velocityMS, legacyC = 1 / (impedanceOhm * velocityMS);
  const onlyL = distributedFixture({ inductanceHenryM: 4 * legacyL }).sections[0];
  const onlyC = distributedFixture({ capacitanceFaradM: 4 * legacyC }).sections[0];
  expect(onlyL.physical?.capacitanceFaradM).toBe(legacyC);
  expect(onlyC.physical?.inductanceHenryM).toBe(legacyL);
  expect(onlyL.velocityMS).toBeCloseTo(velocityMS / 2, 5);
  expect(onlyC.velocityMS).toBeCloseTo(velocityMS / 2, 5);
  expect(onlyL.impedanceOhm).toBeCloseTo(impedanceOhm * 2, 11);
  expect(onlyC.impedanceOhm).toBeCloseTo(impedanceOhm / 2, 11);
});


it("couples a distributed section to an independent lossless section at their actual four-pin junction", () => {
  const { lengthM, velocityMS } = lossless;
  const source = element("E1", "voltage", { voltageV: 10, resistanceOhm: 50 });
  const load = element("R1", "r", { ohm: 75 });
  const sections = ["TL1", "TL2"].map((id, index) => ({
    id, kind: "line", terminals: [id + ":in", id + ":out", id + ":inR", id + ":outR"],
    parameters: { ...lossless, ...(index ? { lengthM: lengthM / 2 } : {
      resistanceOhmM: 25 / lengthM, conductanceSiemensM: .018 / lengthM,
    }) },
  }));
  const pairs = [["E1:a", "TL1:in"], ["E1:b", "TL1:inR"], ["TL1:out", "TL2:in"],
    ["TL1:outR", "TL2:inR"], ["TL2:out", "R1:a"], ["TL2:outR", "R1:b"]];
  const model = graphNetworkFromTopology({
    components: [source, load, ...sections], junctions: [],
    wires: pairs.map(([from, to], index) => ({ id: "W" + (index + 1), from, to })),
  }, 0.065);
  const run = simulateGraphNetwork(model, { resolution: 60 });
  const g = Math.sqrt(25 * .018);
  const dcU = 10 / (Math.cosh(g) + 25 / (75 * g) * Math.sinh(g) +
    50 * (.018 / g * Math.sinh(g) + Math.cosh(g) / 75));
  const out = lengthM * 1.5;
  expect(at(run, out, out / velocityMS - 1e-7).u).toBeCloseTo(0, 10);
  expect(Math.abs(at(run, out, model.durationS).u - dcU)).toBeLessThan(.01);
  expect(at(run, out, model.durationS).i).toBeCloseTo(dcU / 75, 4);
  expect(run.distributedFields?.[0]?.cells).toBe(60);
  expect(run.distributedFields?.[1]).toBeNull();
  expect(run.maxResidual).toBeLessThan(1e-10);
});

it("separates invalid RLGC parameters from a physically valid model above the spatial budget", () => {
  const invalidParameters: CircuitComponent["parameters"][] = [{ conductanceSiemensM: -1e-9 }, { inductanceHenryM: 0 }];
  for (const parameters of invalidParameters) {
    const error = failure(() => distributedFixture(parameters));
    expect(error.diagnostic).toMatchObject({
      code: "graph-invalid-parameter", category: "parameter", phase: "editing", elementIds: ["TL1"],
    });
  }
  const model = distributedFixture({ conductanceSiemensM: 1e-4 });
  expect(failure(() => simulateGraphNetwork(model)).diagnostic).toMatchObject({
    code: "graph-resolution-limit", category: "unsupported", phase: "editing", elementIds: ["TL1"],
  });
});
