import { describe, expect, it } from "vitest";
import type { CircuitComponent, CircuitTopology } from "../circuit/topology";
import { newSteadyExperiment } from "./experiment-document";
import { solveSteadyExperiment } from "./experiment-solver";

const experiment = newSteadyExperiment();
const baseline = experiment.circuit.topology;
const settings = experiment.settings;
const baseSample = () => solveSteadyExperiment(baseline, settings).sample("TL1", 0);

function extend(component: CircuitComponent, ends?: readonly [string, string]): CircuitTopology {
  return { ...baseline, components: [...baseline.components, component], wires: [
    ...baseline.wires,
    ...(ends?.map((from, index) => ({ id: "fixtureWire" + index, from, to: component.terminals[index] })) ?? []),
  ] };
}

function diagnosticsFrom(action: () => void) {
  try {
    action();
  } catch (error) {
    expect(error).toHaveProperty("diagnostic");
    return (error as Error & { diagnostic: unknown }).diagnostic;
  }
  throw Error("Expected a diagnostic failure");
}

describe("frequency-domain physical diagnostics", () => {
  it("preserves the observed waves for equal parallel sources and diagnoses only current ambiguity", () => {
    const topology = extend({ id: "E2", kind: "voltage", terminals: ["E2:a", "E2:b"], parameters: { voltageV: 50 } },
      ["E1:a", "E1:b"]);
    const solved = solveSteadyExperiment(topology, settings);
    expect(solved.sample("TL1", 0)).toEqual(baseSample());
    expect(solved).toMatchObject({ diagnostics: [{
      code: "steady-nonunique-ideal-current", phase: "frequency", frequencyHz: settings.frequencyHz,
      severity: "warning", elementIds: ["E1", "E2"],
    }] });
  });

  it("reports incompatible source phasors with two devices and frequency", () => {
    const topology = extend({ id: "E2", kind: "voltage", terminals: ["E2:a", "E2:b"], parameters: { voltageV: 50 } },
      ["E1:a", "E1:b"]);
    expect(diagnosticsFrom(() => solveSteadyExperiment(topology, { ...settings, sourcePhases: { E1: 0, E2: 180 } })))
      .toMatchObject({
        code: "steady-ideal-voltage-conflict", category: "contradiction", phase: "frequency",
        frequencyHz: settings.frequencyHz, elementIds: ["E1", "E2"],
        measuredPhasor: { re: -50 }, expectedPhasor: { re: 50 }, unit: "V",
      });
  });

  it("uses a separate gauge for a floating passive island and rejects an incompatible ideal current cut", () => {
    const floating = extend({ id: "R2", kind: "r", terminals: ["R2:a", "R2:b"], parameters: { ohm: 125 } });
    expect(solveSteadyExperiment(floating, settings).sample("TL1", 0)).toEqual(baseSample());
    const cut = extend({ id: "J2", kind: "current", terminals: ["J2:a", "J2:b"], parameters: { currentA: 2 } });
    expect(diagnosticsFrom(() => solveSteadyExperiment(cut, settings))).toMatchObject({
      code: "steady-ideal-current-balance", category: "contradiction", unit: "A", expectedPhasor: { re: 0, im: 0 },
      elementIds: ["J2"], terminalIds: ["J2:a", "J2:b"], phase: "frequency",
    });
  });

  it("returns exact affected line terminals for invalid distributed parameters", () => {
    expect(diagnosticsFrom(() => solveSteadyExperiment(baseline, { ...settings,
      lineParameters: { TL1: { ...settings.lineParameters.TL1, lHenryM: Number.NaN } },
    }))).toMatchObject({
      code: "steady-invalid-line", category: "parameter", confidence: "identified",
      scope: "steady-line", elementIds: ["TL1"], terminalIds: ["TL1:a", "TL1:b"],
    });
  });

  it("distinguishes an observed pole from forced and unforced harmonic resonance", () => {
    const topology = { ...baseline,
      components: baseline.components.filter(part => part.id !== "R1").map(part =>
        part.kind === "line" ? { ...part, parameters: { ...part.parameters, lengthM: 50 } } : part),
      wires: baseline.wires.filter(wire => !wire.from.startsWith("R1:") && !wire.to.startsWith("R1:")),
    };
    const f = { ...settings, frequencyHz: 1e6 };
    const attenuated = { ...f, lineParameters: { TL1: { ...f.lineParameters.TL1, rOhmM: .2 } } };
    expect(solveSteadyExperiment(topology, attenuated).sample("TL1", 50))
      .toMatchObject({ impedanceOhm: null, impedanceState: "pole" });
    expect(diagnosticsFrom(() => solveSteadyExperiment(topology, f))).toMatchObject({
      code: "steady-harmonic-conflict", category: "contradiction", scope: "steady-line", confidence: "identified",
      frequencyHz: 1e6, phase: "frequency", unit: "V", elementIds: ["E1","TL1"],
      measuredPhasor: { re:50, im:0 }, expectedPhasor: { re:0, im:0 },
    });
    const zeroSource = (circuit:CircuitTopology) => ({ ...circuit,components:circuit.components.map(part => part.id === "E1"
      ? { ...part, parameters:{...part.parameters, voltageV:0} } : part) });
    expect(diagnosticsFrom(() => solveSteadyExperiment(zeroSource(topology), f))).toMatchObject({
      code: "steady-harmonic-nonunique",category:"nonunique",elementIds:["E1","TL1"],
    });
    const floating = { ...topology,components:[...topology.components,
      {id:"R2",kind:"r",terminals:["R2:a","R2:b"],parameters:{ohm:50}}] };
    expect(diagnosticsFrom(()=>solveSteadyExperiment(floating,f))).toMatchObject({
      code:"steady-harmonic-conflict",elementIds:["E1","TL1"],
    });
    expect(diagnosticsFrom(()=>solveSteadyExperiment(zeroSource(floating),f))).toMatchObject({
      code:"steady-harmonic-nonunique",elementIds:["E1","TL1"],
    });
    const bad = { ...f,lineParameters:{TL1:{...f.lineParameters.TL1,
      lHenryM:-f.lineParameters.TL1.lHenryM,cFaradM:-f.lineParameters.TL1.cFaradM}} };
    expect(diagnosticsFrom(()=>solveSteadyExperiment(topology,bad))).toMatchObject({code:"steady-invalid-line",elementIds:["TL1"]});
    const silent = solveSteadyExperiment(zeroSource(baseline),settings);
    expect(silent.sample("TL1",0)).toMatchObject({impedanceOhm:null,impedanceState:"unexcited"});
    expect(silent.poles("TL1")).toEqual([]);
  });

  it("localizes an invalid lumped value before matrix construction", () => {
    const invalid = extend({ id:"C1",kind:"c",terminals:["C1:a","C1:b"],parameters:{farad:-1e-6} });
    expect(diagnosticsFrom(()=>solveSteadyExperiment(invalid,settings))).toMatchObject({
      code:"steady-invalid-part",category:"parameter",elementIds:["C1"],terminalIds:["C1:a","C1:b"],
      measured:-1e-6,expected:0,unit:"F",frequencyHz:settings.frequencyHz,
    });
  });
});
