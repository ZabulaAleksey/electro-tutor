import { expect, it } from "vitest";
import { graphNetworkFromTopology, simulateGraphNetwork } from "./graph-network";
import { at, fullTimeTrace, spatial } from "./network";

it.each([0,.71e-9])("keeps an off-grid RLGC probe and its plots dark until the retarded front launched at %s", onS => {
  const lengthM = 2, velocityMS = 2e8;
  const model = graphNetworkFromTopology({
    components: [
      { id: "TL1", kind: "line", terminals: ["TL1:a", "TL1:b", "TL1:c", "TL1:d"],
        parameters: { lengthM, velocityMS, impedanceOhm: 50, conductanceSiemensM: .002 } },
      { id: "E1", kind: "voltage", terminals: ["E1:a", "E1:b"],
        parameters: { voltageV: 10, resistanceOhm: 50, onS } },
      { id: "R1", kind: "r", terminals: ["R1:a", "R1:b"], parameters: { ohm: 50 } },
    ],
    junctions: [], wires: [
      ["E1:a", "TL1:a"], ["E1:b", "TL1:c"], ["R1:a", "TL1:b"], ["R1:b", "TL1:d"],
    ].map(([from, to], i) => ({ id: "wire" + i, from, to })),
  }, 2e-8);
  const run = simulateGraphNetwork(model, { resolution: 40 });
  for (const x of [.025, .775]) {
    const arrival = onS + x / velocityMS;
    expect(Math.abs(at(run, x, arrival - 1e-11).u)).toBeLessThan(1e-12);
    expect(at(run, x, arrival + 1e-11).u).toBeGreaterThan(4);
    const trace = [...fullTimeTrace(run, x, "u")];
    expect(trace.filter(([t]) => t < arrival - 1e-14).every(([, u]) => Math.abs(u) < 1e-12)).toBe(true);
    expect(trace.find(([t, u]) => u > 1 && Math.abs(t - arrival) < 1e-14)).toBeDefined();
    const clipped = [...fullTimeTrace(run, x, "u",0,arrival)];
    expect(clipped.at(-2)?.[0]).toBe(arrival);
    expect(Math.abs(clipped.at(-2)![1])).toBeLessThan(1e-12);
    expect(clipped.at(-1)![1]).toBeGreaterThan(4);
  }
  for(const wavefront of [.025,.05]){
    const points = spatial(run, onS + wavefront / velocityMS, "u");
    const front = points.filter(([x]) => Math.abs(x - wavefront) < 1e-9);
    expect(front.some(([, u]) => u > 4)).toBe(true);
    expect(front.some(([, u]) => Math.abs(u) < 1e-12)).toBe(true);
  }
});
