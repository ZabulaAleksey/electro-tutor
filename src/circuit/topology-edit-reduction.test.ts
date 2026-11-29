import { describe, expect, it } from "vitest";
import { analyzeLcExperiment } from "./lc-experiment";
import { netlist, type CircuitComponent, type CircuitTopology } from "./topology";
import { TopologySession } from "./topology-session";

const port: CircuitComponent = { id: "P1", kind: "port", parameters: {}, terminals: ["P1:a", "P1:b"] };

const property = { r: "ohm", l: "henry", c: "farad" } as const;
type PassiveKind = keyof typeof property;

function part(id: string, kind: string, parameters: CircuitComponent["parameters"]): CircuitComponent {
  return { id, kind, parameters, terminals: [id + ":a", id + ":b"] };
}

function passive(id: string, kind: PassiveKind, value: number, initial = 0) {
  return part(id, kind, { [property[kind]]: value, ...(kind === "r" ? {} : { initial }) });
}

function fixture(components: readonly CircuitComponent[], observedEndpoints: readonly string[] = port.terminals) {
  const topology: CircuitTopology = {
    components: [port, ...components],
    wires: components.flatMap(({ terminals: [a, b] }, i) => [
      { id: "left" + i, from: "P1:a", to: a }, { id: "right" + i, from: b, to: "P1:b" },
    ]),
    junctions: [],
  };
  return new TopologySession(JSON.stringify({
    kind: "electrotutor-topology-lab", schemaVersion: 1, topology, observedEndpoints, attachmentSides: [],
  }));
}

const terminal = (terminalId: string) => ({ kind: "terminal", terminalId } as const);

function request(first: string, second: string, component?: CircuitComponent) {
  return { type: "connect-points", first: terminal(first), second: terminal(second), component } as const;
}

describe("persisted equivalent topology", () => {
  it.each([
    { kind: "r", first: 10, second: 20, series: 30, parallel: 20 / 3 },
    { kind: "l", first: 2e-3, second: 3e-3, series: 5e-3, parallel: 1.2e-3 },
    { kind: "c", first: 2e-6, second: 3e-6, series: 1.2e-6, parallel: 5e-6 },
  ] as const)("combines $kind in series and reverse-oriented parallel", ({ kind, first, second, series, parallel }) => {
    const A = passive(kind.toUpperCase() + "1", kind, first);
    const B = passive(kind.toUpperCase() + "2", kind, second);
    for (const [index, connection] of (["series", "parallel"] as const).entries()) {
      const session = fixture([A]);
      const before = session.export();
      const raw = new TopologySession(before);
      const command = index === 0 ? request(A.terminals[1], A.terminals[1], B) : request("P1:b", "P1:a", B);
      raw.apply({ ...command, normalize: false });
      session.apply(command);
      const after = session.export();
      const document = session.document;
      expect(document.schemaVersion).toBe(3);
      const survivors = document.topology.components.filter(item => item.kind !== "port");
      expect(survivors.map(item => item.id)).toEqual([A.id]);
      expect(survivors[0].terminals).toEqual(A.terminals);
      expect(Number(survivors[0].parameters[property[kind]]) / (index === 0 ? series : parallel)).toBeCloseTo(1, 13);
      expect(netlist(document.topology)).toEqual([["P1:a", A.terminals[0]].sort(), ["P1:b", A.terminals[1]].sort()].sort());
      expect(document.equivalents?.[0].componentId).toBe(A.id);
      expect(document.equivalents?.[0].steps[0]).toMatchObject({ connection, members: [A, B] });
      if (kind !== "r") {
        const reduced = analyzeLcExperiment(document);
        const analytical = analyzeLcExperiment(raw.document);
        expect(reduced.kind).toBe("finite");
        expect(analytical.kind).toBe("finite");
        if (reduced.kind === "finite" && analytical.kind === "finite") expect(reduced.impedance).toEqual(analytical.impedance);
      }
      expect(session.undo()).toBe(true);
      expect(session.export()).toBe(before);
      expect(session.undo()).toBe(false);
      expect(session.redo()).toBe(true);
      expect(session.export()).toBe(after);
      expect(new TopologySession(after).export()).toBe(after);
      session.apply({ type: "normalize" });
      expect(session.export()).toBe(after);
      expect(session.undo()).toBe(true);
      expect(session.export()).toBe(before);
    }
  });

  it("reduces three resistors to a fixed point and preserves untouched conductor IDs", () => {
    const a = passive("R1", "r", 10);
    const b = passive("R2", "r", 20);
    const c = passive("R3", "r", 30);
    const session = fixture([a, b]);
    session.apply(request("P1:a", "P1:b", c));
    const result = session.document;
    expect(result.topology.components.find(({ id }) => id === "R1")?.parameters.ohm).toBeCloseTo(60 / 11, 13);
    expect(result.topology.wires.map(wire => wire.id)).toEqual(["left0", "right0"]);
    expect(result.equivalents?.[0].steps).toHaveLength(2);
    expect(result.equivalents?.[0].steps.flatMap(step => step.members.map(({ id }) => id))).toEqual(
      expect.arrayContaining(["R1", "R2", "R3"]),
    );
  });

  it("preserves polarity and refuses mismatched or hidden internal energy states", () => {
    const reversed = fixture([passive("C1", "c", 2e-6, 5)]);
    reversed.apply(request("P1:b", "P1:a", passive("C2", "c", 3e-6, -5)));
    expect(reversed.document.topology.components.find(({ id }) => id === "C1")?.parameters.initial).toBe(5);
    const conflict = fixture([passive("C1", "c", 2e-6, 5)]);
    conflict.apply(request("P1:a", "P1:b", passive("C2", "c", 3e-6, -5)));
    expect(conflict.document.topology.components.map(({ id }) => id)).toEqual(["C1", "C2", "P1"]);
    expect(conflict.document.equivalents).toBeUndefined();
    const internal = fixture([passive("L1", "l", 2e-3, 5)]);
    internal.apply(request("P1:a", "P1:b", passive("L2", "l", 3e-3, 5)));
    expect(internal.document.topology.components.map(({ id }) => id)).toEqual(["L1", "L2", "P1"]);
  });

  it("shunts unobserved R and zero-state LC while retaining charged C, current-carrying L and ideal E/J", () => {
    const session = fixture([
      passive("R1", "r", 10), passive("R2", "r", 20),
      passive("C1", "c", 1e-6, 5), passive("C2", "c", 1e-6),
      passive("L1", "l", 1e-3, 1), passive("L2", "l", 1e-3),
      part("E1", "voltage", { voltageV: 10 }), part("J1", "current", { currentA: 1 }),
    ], [...port.terminals, "R2:a"]);
    const before = session.export();
    session.apply(request("P1:a", "P1:b"));
    expect(session.document.topology.components.map(({ id }) => id)).toEqual(["C1", "E1", "J1", "L1", "P1", "R2"]);
    expect(netlist(session.document.topology).find(net => net.includes("P1:a"))).toContain("P1:b");
    expect(session.undo()).toBe(true);
    expect(session.export()).toBe(before);
  });

  it("rejects a v3 archive whose provenance references a deleted representative", () => {
    const session = fixture([passive("R1", "r", 10)]);
    session.apply(request("P1:a", "P1:b", passive("R2", "r", 20)));
    const before = session.export();
    const archive = JSON.parse(before);
    archive.topology.components = archive.topology.components.filter(({ id }: CircuitComponent) => id !== "R1");
    archive.topology.wires = [];
    expect(() => new TopologySession(JSON.stringify(archive))).toThrow("invalid-edit-equivalent-representative");
    expect(session.export()).toBe(before);
  });

  it("honors a separately supplied measurement reference when folding", () => {
    const session = fixture([passive("R1", "r", 10)]);
    session.apply({ ...request("P1:a", "P1:b", passive("R2", "r", 20)), protectedEndpoints: ["R1:b"] });
    expect(session.document.topology.components.map(({ id }) => id)).toEqual(["P1", "R1", "R2"]);
  });

  it("keeps an observed terminal at the internal series node and skips auto-fold for a constrained lab", () => {
    const a = passive("R1", "r", 10), b = passive("R2", "r", 20);
    const observed = fixture([a], [...port.terminals, "R1:b"]);
    observed.apply(request("R1:b", "R1:b", b));
    expect(observed.document.topology.components.map(({ id }) => id)).toEqual(["P1", "R1", "R2"]);
    const constrained = fixture([a]);
    constrained.apply({ ...request("P1:a", "P1:b", b), normalize: false });
    expect(constrained.document.topology.components.map(({ id }) => id)).toEqual(["P1", "R1", "R2"]);
  });
});

it("does not admit retired provenance IDs in two families or as unrelated live terminals", () => {
  const session = fixture([passive("R1", "r", 10)]);
  session.apply(request("P1:a", "P1:b", passive("R2", "r", 20)));
  const before = session.export();
  const reassigned = JSON.parse(before);
  const retired = reassigned.equivalents[0].steps[0].members[1];
  reassigned.topology.components.push(retired);
  expect(() => session.import(JSON.stringify(reassigned))).toThrow("invalid-edit-equivalent-id-owner");

  const shared = JSON.parse(before);
  const additional = passive("R3", "r", 30);
  shared.topology.components.push(additional);
  shared.equivalents.push({ componentId: "R3", steps: [{
    componentId: "R3", connection: "parallel", polarities: [1, 1], members: [additional, retired],
  }] });
  expect(() => session.import(JSON.stringify(shared))).toThrow("invalid-edit-equivalent-id-owner");
  expect(session.export()).toBe(before);
});
