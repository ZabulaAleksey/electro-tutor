import { describe, expect, it, vi } from "vitest";
import { netlist, type CircuitComponent, type CircuitTopology } from "./topology";
import { TopologySession } from "./topology-session";

const tl: CircuitComponent = {
  id: "TL1", kind: "line", terminals: ["TL1:a", "TL1:b", "TL1:return-in", "TL1:return-out"],
  parameters: { lengthM: 20, impedanceOhm: 50, velocityMS: 2e8 },
};

function part(id: string, kind: string, parameters: CircuitComponent["parameters"] = {}): CircuitComponent {
  return { id, kind, terminals: [id + ":a", id + ":b"], parameters };
}

const c1 = part("C1", "c", { farad: 2e-6, initial: 4 });
const r2 = part("R2", "r", { ohm: 20 });
const l1 = part("L1", "l", { henry: 3e-3, initial: 0.5 });
const c2 = part("C2", "c", { farad: 3e-6, initial: 4 });
const p1 = part("P1", "port");

const trident: CircuitTopology = {
  components: [tl, c1, r2, l1],
  junctions: [],
  wires: [
    { id: "W1", from: "TL1:b", to: "R2:a" },
    { id: "W2", from: "R2:a", to: "C1:a" },
    { id: "W3", from: "C1:b", to: "TL1:return-out" },
    { id: "W4", from: "R2:b", to: "L1:a" },
  ],
};

function sessionFor(topology = trident, extra: Record<string, unknown> = {}) {
  return new TopologySession(JSON.stringify({
    kind: "electrotutor-topology-lab", schemaVersion: 1, topology, observedEndpoints: [], attachmentSides: [], ...extra,
  }));
}

const terminal = (terminalId: string) => ({ kind: "terminal", terminalId } as const);
const junction = (junctionId: string) => ({ kind: "junction", junctionId } as const);
const wire = (wireId: string) => ({ kind: "wire", wireId } as const);

function members(session: TopologySession, terminalId: string) {
  return netlist(session.document.topology).find(net => net.includes(terminalId));
}

describe("two-point topology editing", () => {
  it("distinguishes each terminal on the same net and keeps overlapping coordinates independent", () => {
    const session = sessionFor(trident, {
      geometry: { pins: { "R2:a": { x: 50, y: 50 }, "R2:b": { x: 50, y: 50 } }, bends: {} },
    });
    const entries = session.listConnectionPoints();
    const point = (target: ReturnType<typeof terminal> | ReturnType<typeof wire>) =>
      entries.find(entry => JSON.stringify(entry.target) === JSON.stringify(target))!;
    const trio = ["TL1:b", "R2:a", "C1:a"].map(id => point(terminal(id)));
    expect(new Set(trio.map(({ id }) => id)).size).toBe(3);
    expect(new Set(trio.map(({ netId }) => netId)).size).toBe(1);
    expect(point(wire("W2")).netId).toBe(trio[0].netId);
    expect(point(terminal("R2:b")).netId).not.toBe(trio[0].netId);
    expect(point(terminal("TL1:return-out")).netId).not.toBe(point(terminal("TL1:return-in")).netId);
  });

  it.each(["R2:a", "C1:a"])("repeating %s inserts only in that lead of a three-device junction", selected => {
    const session = sessionFor();
    const before = session.export();
    const point = terminal(selected);
    session.apply({ type: "connect-points", first: point, second: point, component: c2 });
    expect(members(session, selected)).toEqual([c2.terminals[1], selected].sort());
    expect(members(session, c2.terminals[0])).toEqual(
      ["TL1:b", "R2:a", "C1:a"].filter(id => id !== selected).concat(c2.terminals[0]).sort(),
    );
    expect(members(session, "R2:b")).toEqual(["L1:a", "R2:b"]);
    expect(session.document.topology.wires).toEqual(expect.arrayContaining(
      trident.wires.filter(({ from, to }) => from !== selected && to !== selected),
    ));
    expect(session.document.topology.wires.map(({ id }) => id)).toEqual(expect.arrayContaining(trident.wires.map(({ id }) => id)));
    const after = session.export();
    expect(session.undo()).toBe(true);
    expect(session.export()).toBe(before);
    expect(session.undo()).toBe(false);
    expect(session.redo()).toBe(true);
    expect(session.export()).toBe(after);
    expect(new TopologySession(after).export()).toBe(after);
  });

  it("creates a parallel branch in click order and joins independent free ends by wire", () => {
    const session = sessionFor();
    session.apply({ type: "connect-points", first: terminal("R2:b"), second: terminal("R2:a"), component: c2 });
    expect(members(session, "C2:a")).toEqual(members(session, "R2:b"));
    expect(members(session, "C2:b")).toEqual(members(session, "R2:a"));
    session.apply({ type: "connect-points", first: terminal("L1:b"), second: terminal("TL1:a") });
    expect(members(session, "L1:b")).toEqual(["L1:b", "TL1:a"]);
    expect(session.document.topology.components.find(({ id }) => id === "L1")).toEqual(l1);
  });

  it("taps only the selected conductor and leaves ambiguous or already connected targets unchanged", () => {
    const session = sessionFor();
    const before = session.export();
    session.apply({ type: "connect-points", first: terminal("R2:a"), second: terminal("R2:a") });
    session.apply({ type: "connect-points", first: wire("W2"), second: terminal("TL1:b") });
    expect(() => session.apply({
      type: "connect-points", first: wire("W2"), second: terminal("TL1:b"), component: c2,
    })).toThrow("same-net-branch");
    expect(() => session.apply({
      type: "connect-points", first: wire("W2"), second: wire("W2"), component: c2,
    })).toThrow("select-component-terminal");
    expect(() => session.apply({
      type: "connect-points", first: terminal("L1:b"), second: terminal("L1:b"), component: c2,
    })).toThrow("free-terminal-select-second");
    expect(session.export()).toBe(before);
    expect(session.canUndo).toBe(false);
    const geometry = vi.fn();
    session.apply({ type: "connect-points", first: wire("W2"), second: terminal("TL1:return-out"), geometry });
    const [result] = geometry.mock.calls[0];
    expect(geometry).toHaveBeenCalledTimes(1);
    expect(result.action).toBe("wire");
    expect(result.taps).toMatchObject([{ wireId: "W2" }]);
    expect(session.document.topology.wires.find(({ id }) => id === "W2"))
      .toEqual({ id: "W2", from: "R2:a", to: result.taps[0].junctionId });
    expect(members(session, "TL1:b")).toContain("TL1:return-out");
    expect(() => session.apply({
      type: "connect-points", first: junction(result.taps[0].junctionId), second: junction(result.taps[0].junctionId), component: c2,
    })).toThrow("select-component-terminal");
  });

  it("restores the original wire ID and drawing in one transaction when its two ends are selected", () => {
    const oldWire = { id: "W5", from: "L1:b", to: "TL1:a" };
    const geometry = { pins: { "TL1:a": { x: 80, y: 40 }, "L1:b": { x: 130, y: 80 } }, bends: { W5: [{ x: 80, y: 80 }] } };
    const session = sessionFor(trident, { schemaVersion: 2, brokenWires: [oldWire], geometry });
    const before = session.export();
    session.apply({ type: "connect-points", first: terminal(oldWire.to), second: terminal(oldWire.from) });
    expect(session.document.brokenWires).toBeUndefined();
    expect(session.document.topology.wires).toContainEqual(oldWire);
    expect(session.document.geometry).toEqual(geometry);
    expect(session.undo()).toBe(true);
    expect(session.export()).toBe(before);
  });

  it("does not commit topology if the geometry adapter rejects the same transaction", () => {
    const session = sessionFor();
    const before = session.export();
    expect(() => session.apply({
      type: "connect-points", first: terminal("L1:b"), second: terminal("TL1:a"),
      geometry: () => { throw Error("schematic-routes-unavailable"); },
    })).toThrow("schematic-routes-unavailable");
    expect(session.export()).toBe(before);
    expect(session.canUndo).toBe(false);
  });

  it("removes a device as an open circuit, stripping conductor stubs and retaining the branch's real components and ports", () => {
    const session = sessionFor({
      components: [p1, c1, l1, r2], junctions: ["J1", "J2", "J3"],
      wires: [
        { id: "W1", from: "P1:a", to: "R2:a" }, { id: "W2", from: "R2:b", to: "J1" },
        { id: "W3", from: "J1", to: "L1:a" }, { id: "W4", from: "L1:b", to: "P1:b" },
        { id: "W5", from: "J1", to: "J2" }, { id: "W6", from: "J2", to: "J3" },
        { id: "W7", from: "P1:a", to: "C1:a" }, { id: "W8", from: "C1:b", to: "P1:b" },
      ],
    }, { observedEndpoints: p1.terminals });
    const before = session.export();
    session.apply({ type: "remove", mode: "open", componentId: "R2" });
    expect(members(session, "P1:a")).toEqual(["C1:a", "P1:a"]);
    expect(members(session, "L1:a")).toEqual(["L1:a"]);
    expect(members(session, "P1:b")).toEqual(["C1:b", "L1:b", "P1:b"]);
    expect(session.document.topology.junctions).toEqual([]);
    expect(session.document.topology.components).toEqual([c1, l1, p1]);
    expect(session.document.observedEndpoints).toEqual(p1.terminals);
    session.apply({ type: "connect-points", first: terminal("P1:a"), second: terminal("L1:a") });
    expect(members(session, "L1:a")).toEqual(members(session, "P1:a"));
    session.undo();
    session.undo();
    expect(session.export()).toBe(before);
  });
});

it("imports a validated document as one undo step and rejects a broken archive without changing redo", () => {
  const session = sessionFor();
  const previous = session.export();
  const edited = sessionFor();
  edited.apply({ type: "connect-points", first: terminal("L1:b"), second: terminal("TL1:return-in") });
  const archived = edited.export();
  expect(session.import(archived)).toBe(true);
  expect(session.export()).toBe(archived);
  expect(session.undo()).toBe(true);
  expect(session.export()).toBe(previous);
  expect(() => session.import(archived.slice(0, -1))).toThrow();
  expect(session.export()).toBe(previous);
  expect(session.canRedo).toBe(true);
  expect(session.redo()).toBe(true);
  expect(session.export()).toBe(archived);
  expect(session.import(archived)).toBe(false);
  expect(session.undo()).toBe(true);
  expect(session.canUndo).toBe(false);
});
